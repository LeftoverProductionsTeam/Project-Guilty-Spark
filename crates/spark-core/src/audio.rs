//! Read-only classic sound playback from preserved maps and exact, pinned
//! sounds.map entries. Vorbis remains original; PCM/ADPCM converts to WAV.
use crate::{binary::Reader, invalid, maps, Result, SparkError};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;

pub const MAX_PREVIEW_BYTES: usize = 16 * 1024 * 1024;

pub(crate) fn native_sound_sample_external(version: u32, flags: u32) -> Result<bool> {
    match flags {
        0 => Ok(false),
        1 => Ok(true),
        // CE609 caches such as Alpine use this value on some embedded samples.
        // Invader reads the low bit for resource-map selection. Keep all other
        // unreviewed flag values outside the supported layout.
        0x0100_0000 if version == 609 => Ok(false),
        _ => invalid("Unsupported sound raw-data flags"),
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundPermutation {
    pub pitch_range: usize,
    pub permutation: usize,
    pub name: String,
    /// Some sounds are split into linked chunks. Indices are local to a pitch range.
    pub next_permutation: Option<usize>,
    pub chain_start: bool,
    pub format: String,
    pub channels: u8,
    pub sample_rate: u32,
    pub byte_length: usize,
    pub embedded: bool,
    pub available: bool,
    pub sha256: Option<String>,
    pub duration_seconds: Option<f64>,
    pub reason: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundInspection {
    pub tag_id: u32,
    pub tag_path: String,
    pub source_sha256: String,
    pub permutations: Vec<SoundPermutation>,
    pub warnings: Vec<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioPreview {
    pub name: String,
    pub mime: String,
    pub sha256: String,
    pub bytes: Vec<u8>,
    pub source_sha256:String,
    pub source_sample_sha256:String,
}

struct SoundData {
    report: SoundInspection,
    bytes: std::sync::Arc<Vec<u8>>,
    ranges: Vec<(usize, usize)>,
    external:std::collections::BTreeMap<usize,Vec<u8>>,
    descriptors: Vec<Option<usize>>,
}

/// Inspect every native sound descriptor in one verified cache snapshot. This
/// answers only whether resource discovery is necessary; it does not certify
/// sample playback, decode audio, or cache an absence after the source changes.
pub fn requires_external_samples(path: &Path, expected_sha256: &str) -> Result<bool> {
    Ok(!external_sample_sources(path, expected_sha256, 1)?.is_empty())
}

/// Select actual external sample descriptors to test against candidate resource banks.
pub fn external_sample_sources(path: &Path, expected_sha256: &str, count_limit: usize) -> Result<Vec<u32>> {
    if !(1..=32).contains(&count_limit) { return invalid("Sound resource search needs 1–32 witnesses"); }
    let (header, bytes, hash) = maps::read_cache_snapshot_shared(path)?;
    if hash != expected_sha256 {
        return invalid("Sound resource discovery source checksum changed");
    }
    if ![5, 6, 7, 609, 13].contains(&header.version) || header.extended {
        return invalid("Sound resource discovery requires a supported native cache");
    }
    let r = Reader(&bytes);
    let start = header.tag_offset as usize;
    let end = start + header.tag_size as usize;
    let base = match header.version {
        5 => 0x803a6000,
        6 => 0x4bf10000,
        13 => r.u32(start)?.checked_sub(0x28).ok_or_else(|| SparkError::Invalid("Invalid MCC sound index".into()))?,
        _ => 0x40440000,
    };
    let pointer = |value: u32, size: usize| -> Result<usize> {
        let offset = value.checked_sub(base).and_then(|v| start.checked_add(v as usize))
            .ok_or_else(|| SparkError::Invalid("Sound resource pointer overflow".into()))?;
        if offset.checked_add(size).is_none_or(|last| last > end) {
            return invalid("Sound resource descriptor exceeds the tag region");
        }
        Ok(offset)
    };
    if r.u32(start + if header.version==5 {32}else{36})? != 0x74616773 { return invalid("Invalid sound resource tag index"); }
    let count = r.u32(start + 12)? as usize;
    if count > maps::MAX_TAGS { return invalid("Sound resource tag count exceeds limit"); }
    let table = pointer(r.u32(start)?, count * 32)?;
    let mut total = 0usize;
    let mut external = Vec::new();
    'tags: for index in 0..count {
        let tag = table + index * 32;
        if r.fourcc(tag)? != "snd!" { continue; }
        // Indexed metadata itself needs its original resource cache.
        let id = r.u32(tag + 12)?;
        if r.u32(tag + 24)? != 0 {
            external.push(id);
            if external.len() == count_limit { break; }
            continue;
        }
        let at = pointer(r.u32(tag + 20)?, 164)?;
        let pitches = r.u32(at + 152)? as usize;
        if pitches > 8 { return invalid("Sound exceeds eight pitch ranges"); }
        if pitches == 0 { continue; }
        let pitch_table = pointer(r.u32(at + 156)?, pitches * 72)?;
        for pitch in 0..pitches {
            let at = pitch_table + pitch * 72;
            let permutations = r.u32(at + 60)? as usize;
            if permutations > 256 || r.u16(at + 44)? as usize > permutations {
                return invalid("Invalid sound permutation count");
            }
            total += permutations;
            if total > 1_048_576 { return invalid("Sound resource descriptor budget exceeded"); }
            if permutations == 0 { continue; }
            let table = pointer(r.u32(at + 64)?, permutations * 124)?;
            for permutation in 0..permutations {
                if native_sound_sample_external(header.version, r.u32(table + permutation * 124 + 68)?)? {
                    external.push(id);
                    if external.len() == count_limit { break 'tags; }
                    continue 'tags;
                }
            }
        }
    }
    Ok(external)
}

fn sound_data(path: &Path, expected_sha256: &str, tag_id: u32,resources:Option<(&Path,&str)>,audio:Option<&crate::mcc_audio::Binding>) -> Result<SoundData> {
    let (header, bytes, sha256) = maps::read_cache_snapshot_shared(path)?;
    if sha256 != expected_sha256 {
        return invalid("Audio source checksum differs from the preserved project source");
    }
    sound_data_snapshot(header,bytes,sha256,tag_id,resources,audio)
}
fn sound_data_snapshot(header:maps::MapHeader,bytes:std::sync::Arc<Vec<u8>>,sha256:String,tag_id:u32,resources:Option<(&Path,&str)>,audio:Option<&crate::mcc_audio::Binding>)->Result<SoundData>{
    let mut bank=None;
    let data=read_sound_with_bank(header,bytes,sha256,tag_id,resources,audio,&mut bank)?;
    if let Some(Ok(bank))=&mut bank {bank.verify()?;}
    Ok(data)
}
fn read_sound_with_bank(header:maps::MapHeader,bytes:std::sync::Arc<Vec<u8>>,sha256:String,tag_id:u32,resources:Option<(&Path,&str)>,audio:Option<&crate::mcc_audio::Binding>,mcc_bank:&mut Option<Result<crate::mcc_audio::Bank>>)->Result<SoundData>{
    if ![5,6, 7, 609,13].contains(&header.version) || header.extended {
        return invalid("Audio preview requires an unextended classic or MCC Halo 1 cache with supported sound metadata");
    }
    if let Some(binding)=audio { binding.validate(header.version)?; }
    let classic_path=audio.filter(|binding|binding.kind=="classic").map(|binding|binding.directory.join("sounds.map"));
    let resources=classic_path.as_ref().zip(audio.and_then(|binding|binding.sha256.get("sounds.map"))).map(|(path,hash)|(path.as_path(),hash.as_str())).or(resources);
    let r = Reader(&bytes);
    let start = header.tag_offset as usize;
    let end = start + header.tag_size as usize;
    let base = match header.version {5=>0x803a6000,6=>0x4bf10000,13=>r.u32(start)?.checked_sub(0x28).ok_or_else(||SparkError::Invalid("Invalid MCC sound tag index".into()))?,_=>0x40440000};
    let pointer = |value: u32, size: usize| -> Result<usize> {
        let offset =
            start
                .checked_add(value.checked_sub(base).ok_or_else(|| {
                    SparkError::Invalid("Audio pointer precedes tag region".into())
                })? as usize)
                .ok_or_else(|| SparkError::Invalid("Audio pointer overflow".into()))?;
        if offset.checked_add(size).is_none_or(|last| last > end) {
            return invalid("Audio structure exceeds tag region");
        }
        Ok(offset)
    };
    if r.u32(start + if header.version==5{32}else{36})? != 0x74616773 {
        return invalid("Invalid tag index for audio inspection");
    }
    let count = r.u32(start + 12)? as usize;
    if count > maps::MAX_TAGS {
        return invalid("Audio tag count exceeds limit");
    }
    let table = pointer(r.u32(start)?, count * 32)?;
    let mut selected = None;
    for index in 0..count {
        let at = table + index * 32;
        if r.u32(at + 12)? == tag_id {
            if selected.is_some() {
                return invalid("Duplicate audio tag identifier");
            }
            selected = Some(at);
        }
    }
    let tag = selected
        .ok_or_else(|| SparkError::Invalid("Sound tag is not in the source cache".into()))?;
    if r.fourcc(tag)? != "snd!" {
        return invalid("Selected tag is not a sound");
    }
    let name_at = pointer(r.u32(tag + 16)?, 1)?;
    let mut report = SoundInspection {
        tag_id,
        tag_path: r.string(name_at, (end - name_at).min(1024))?,
        source_sha256: sha256,
        permutations: vec![],
        warnings: vec![],
    };
    let indexed = r.u32(tag + 24)? != 0;
    if indexed && (header.version!=609 || r.u32(tag+24)?!=1) {
        report.warnings.push("Sound metadata is indexed in an external resource cache; embedded preview is unavailable".into());
        return Ok(SoundData {
            report,
            bytes,
            ranges: vec![],
            external:Default::default(),
            descriptors: vec![],
        });
    }
    let at = pointer(r.u32(tag + 20)?, 164)?;
    let mut resource=resources.map(|(p,h)|crate::resource_map::open_verified_sound(p,h)).transpose();
    let indexed_metadata=if indexed{
        let pair=resource.as_mut().map_err(|_|SparkError::Invalid("Pinned sounds.map could not be verified".into()))?
            .as_mut().ok_or_else(||SparkError::Invalid("Indexed CE sound needs its original pinned sounds.map".into()))?;
        Some(crate::resource_map::read_indexed_sound_metadata(&mut pair.0,&pair.1,&report.tag_path)?)
    }else{None};
    let structures=Reader(indexed_metadata.as_deref().unwrap_or(&bytes));
    let body=if indexed{0}else{at};
    // A CE cache header leaves rate/encoding zero. Read them from the exact
    // resource header, while its runtime pointer words are never trusted.
    let channels = match structures.u16(body + 108)? {
        0 => 1,
        1 => 2,
        _ => return invalid("Unsupported sound channel enum"),
    };
    let sample_rate = match structures.u16(body + 6)? {
        0 => 22050,
        1 => 44100,
        _ => return invalid("Unsupported sound sample-rate enum"),
    };
    let pitch_count = r.u32(at + 152)? as usize;
    if indexed&&structures.u32(152)? as usize!=pitch_count{return invalid("CE cache and sound resource disagree about pitch ranges");}
    if pitch_count > 8 {
        return invalid("Sound exceeds eight pitch ranges");
    }
    let structure_pointer=|value:u32,size:usize|->Result<usize>{
        if let Some(metadata)=&indexed_metadata{
            let offset=164usize.checked_add(value as usize).ok_or_else(||SparkError::Invalid("CE sound metadata pointer overflow".into()))?;
            if offset.checked_add(size).is_none_or(|end|end>metadata.len()){return invalid("CE sound structure escapes its exact resource entry");}
            Ok(offset)
        }else{pointer(value,size)}
    };
    let pitches = if pitch_count == 0 {
        0
    } else {
        structure_pointer(r.u32(at + 156)?, pitch_count * 72)?
    };
    let mut ranges = vec![];
    let mut descriptors = vec![];
    let mut external=std::collections::BTreeMap::new();
    let mut inspected_sample_bytes = 0usize;
    for pitch_range in 0..pitch_count {
        let pitch = pitches + pitch_range * 72;
        let pitch_name=structures.string(pitch,32)?;
        let count = structures.u32(pitch + 60)? as usize;
        if count > 256 {
            return invalid("Sound exceeds 256 permutations per pitch range");
        }
        let permutations = if count == 0 {
            0
        } else {
            structure_pointer(structures.u32(pitch + 64)?, count * 124)?
        };
        let actual_count = structures.u16(pitch + 44)? as usize;
        if actual_count > count {
            return invalid("Sound's root permutation count exceeds its pitch range");
        }
        for permutation in 0..count {
            let perm = permutations + permutation * 124;
            let codec = structures.u16(perm + 40)?;
            let next = structures.u16(perm + 42)?;
            let length = structures.u32(perm + 64)? as usize;
            let external_sample = native_sound_sample_external(header.version, structures.u32(perm + 68)?);
            let offset = structures.u32(perm + 72)? as usize;
            let mut item = SoundPermutation {
                pitch_range,
                permutation,
                name: structures.string(perm, 32)?,
                next_permutation: (next != u16::MAX).then_some(next as usize),
                chain_start: actual_count == 0 || permutation < actual_count,
                format: match codec {
                    0 => "PCM",
                    1 => "Xbox ADPCM",
                    2 => "IMA ADPCM",
                    3 => "Ogg Vorbis",
                    _ => "Unknown",
                }
                .into(),
                channels,
                sample_rate,
                byte_length: length,
                embedded: external_sample.as_ref().is_ok_and(|value| !*value),
                available: false,
                sha256: None,
                duration_seconds: None,
                reason: None,
            };
            let validation = (|| -> Result<(String, f64)> {
                let external_sample = external_sample?;
                if indexed&&!external_sample{return invalid("Indexed CE sample must belong to its exact shared sample entry");}
                if length == 0 || length > MAX_PREVIEW_BYTES {
                    return invalid("Audio preview must be between 1 byte and 16 MiB");
                }
                inspected_sample_bytes += length;
                if inspected_sample_bytes > 64 * 1024 * 1024 {
                    return invalid(
                        "This sound exceeds the 64 MiB aggregate preview inspection budget",
                    );
                }
                if !external_sample&&offset < 2048 {
                    return invalid("Audio sample range overlaps the cache header");
                }
                let owned;
                let samples=if external_sample {
                    if header.version==13&&audio.is_some_and(|binding|binding.kind=="mccClassicAdpcm") {
                        if codec!=1{return invalid("This MCC bank binding supports classic Xbox ADPCM; other bank codecs require a separate decoder");}
                        let bank=mcc_bank.get_or_insert_with(||crate::mcc_audio::Bank::open(audio.unwrap())).as_mut().map_err(|reason|SparkError::Invalid(format!("Pinned MCC sound bank: {reason}")))?;
                        owned=bank.read_sample(&report.tag_path,&pitch_name,pitch_range,&item.name,permutation,length,channels,sample_rate)?;
                    }else{
                    let pair=resource.as_mut().map_err(|_|SparkError::Invalid("Pinned sounds.map could not be verified".into()))?
                        .as_mut().ok_or_else(||SparkError::Invalid("Samples need an external resource: connect the original sounds.map in the project's resources folder".into()))?;
                    owned=crate::resource_map::read_external_sound_from_verified(&mut pair.0,&pair.1,&report.tag_path,pitch_range,permutation,header.version,offset as u64,length)?;
                    }
                    owned.as_slice()
                }else{r.bytes(offset,length)?};
                let duration=if codec==3 {
                    let (actual_channels,actual_rate,duration)=validate_vorbis(samples)?;
                    if actual_channels!=channels||actual_rate!=sample_rate{return invalid("Vorbis identification disagrees with the sound tag's rate or channels");}duration
                }else{crate::audio_pcm::frame_count(samples,codec,channels)? as f64/sample_rate as f64};
                if external_sample{external.insert(ranges.len(),samples.to_vec());}
                Ok((crate::hex_bytes(Sha256::digest(samples)), duration))
            })();
            match validation {
                Ok((hash, duration)) => {
                    item.available = true;
                    item.sha256 = Some(hash);
                    item.duration_seconds = Some(duration);
                }
                Err(e) => item.reason = Some(e.to_string()),
            }
            ranges.push((offset, length));
            // Resource-relative descriptors must never be used as cache writes.
            descriptors.push((!indexed).then_some(perm + 64));
            report.permutations.push(item);
        }
    }
    if let Ok(Some((file,_)))=&mut resource {crate::resource_map::verify_open_handle_hash(file,resources.unwrap().1)?;}
    if audio.is_some_and(|binding|binding.kind=="mccClassicAdpcm") {report.warnings.push("Installed MCC classic ADPCM bank/index are hash-pinned; source tag, pitch, permutation, rate, channels and encoded length must match. CELT music/dialogue and native sound functions remain separate.".into());}
    report.warnings.push("Source samples are SHA-256 checked. Shared samples require an exact sounds.map permutation span. Individual sample playback does not apply native sound classes, scripts, acoustic clusters or looping-track transitions. The spatial mixer can follow linked sample segments.".into());
    Ok(SoundData {
        report,
        bytes,
        ranges,
        external,
        descriptors,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ExtractionSamples {
    pub source_sha256: String,
    pub input_sha256: String,
    pub sound_count: usize,
    pub sample_count: usize,
    pub encoded_bytes: usize,
    pub sample_sha256: Vec<String>,
    pub bank_sha256: std::collections::BTreeMap<String,String>,
    pub notice: String,
}
/// Materialize exact bank samples in a *derived extraction input*, without changing
/// native sound metadata or authoring a new loose-tag serialization format.
/// Invader then performs its normal native .sound/.sound_looping extraction.
pub(crate) fn mcc_extraction_input(source:&crate::project::Source, inspection:&maps::MapInspection, root:u32)
    -> Result<Option<(Vec<u8>,ExtractionSamples)>> {
    let root_tag=inspection.tags.iter().find(|t|t.id==root).ok_or_else(||SparkError::Invalid("Missing audio extraction root".into()))?;
    if !matches!(root_tag.class.as_str(), "lsnd" | "snd!") { return Ok(None); }
    mcc_extraction_input_for_roots(source, inspection, &[root])
}

pub(crate) fn mcc_extraction_input_for_roots(
    source: &crate::project::Source, inspection: &maps::MapInspection, roots: &[u32],
) -> Result<Option<(Vec<u8>, ExtractionSamples)>> {
    if source.cache_version != 13 || roots.is_empty() { return Ok(None); }
    let Some(bank)=source.audio_resources.as_ref().filter(|b|b.kind=="mccClassicAdpcm") else {return Ok(None)};
    bank.validate(13)?;
    if std::fs::metadata(&source.preserved_path)?.len()>128*1024*1024 {return invalid("Native bank materialization currently supports source caches up to 128 MiB");}
    // Actor dialogue contributes many independent sounds. Bound the whole batch by
    // the native asset file limit and retain the small single-loop guard.
    let limit=if roots.len()>1 {crate::tag_exchange::MAX_FILES} else {64};
    let mut todo=roots.to_vec();let mut seen=std::collections::BTreeSet::new();let mut sounds=vec![];
    while let Some(id)=todo.pop() {
        if !seen.insert(id){continue;}
        if seen.len()>limit{return invalid(format!("Native sound extraction exceeds {limit} distinct sound dependencies"));}
        let tag=inspection.tags.iter().find(|t|t.id==id).ok_or_else(||SparkError::Invalid("Missing native sound dependency identity".into()))?;
        if !matches!(tag.class.as_str(),"lsnd"|"snd!"){return invalid("This sound dependency class needs a separate native extraction path");}
        if tag.class=="snd!"{sounds.push(id);}
        todo.extend(tag.references.iter().map(|r|r.target_id));
    }
    let (header,snapshot,hash)=maps::read_cache_snapshot_shared(&source.preserved_path)?;
    if hash!=source.sha256 || hash!=inspection.sha256 || header.legacy_tag_size_repair || header.extended {
        return invalid("Native sound extraction source identity or layout changed");
    }
    let mut bytes=snapshot.as_ref().clone();
    let mut shared_bank=None;
    let original_len=bytes.len();let mut descriptors=vec![];let mut sample_hashes=vec![];let mut encoded=0usize;
    for id in &sounds {
        let data=read_sound_with_bank(header.clone(),snapshot.clone(),hash.clone(),*id,None,Some(bank),&mut shared_bank)?;
        if data.report.permutations.is_empty() || data.report.permutations.iter().any(|p|!p.available) {
            return invalid(format!("{}: all original sound permutations must be recoverable from the pinned bank; CELT and unsupported codecs remain blocked",data.report.tag_path));
        }
        for (index,sample) in &data.external {
            let descriptor=data.descriptors[*index].ok_or_else(||SparkError::Invalid("Resource-relative sound descriptors cannot be materialized as cache offsets".into()))?;
            if data.report.permutations[*index].format!="Xbox ADPCM" || descriptor+20>original_len {
                return invalid("Only exact MCC classic ADPCM sample descriptors can be materialized");
            }
            encoded=encoded.checked_add(sample.len()).ok_or_else(||SparkError::Invalid("Native audio byte count overflow".into()))?;
            if encoded>64*1024*1024 || sample_hashes.len()>=limit*8 {return invalid(format!("Native sound extraction exceeds 64 MiB or {} bank samples",limit*8));}
            while bytes.len()%4!=0{bytes.push(0);}
            let offset=u32::try_from(bytes.len()).map_err(|_|SparkError::Invalid("Native sound file offset overflow".into()))?;
            bytes.extend_from_slice(sample);
            if bytes.len() as u64>maps::MAX_CACHE_BYTES{return invalid("Native sound extraction input exceeds the bounded cache reader");}
            // Keep encoded length, codec, all sound fields, pitch ranges and chains unchanged.
            bytes[descriptor+4..descriptor+8].copy_from_slice(&0u32.to_le_bytes());
            bytes[descriptor+8..descriptor+12].copy_from_slice(&offset.to_le_bytes());
            descriptors.push(descriptor);
            sample_hashes.push(crate::hex_bytes(Sha256::digest(sample)));
        }
    }
    if let Some(Ok(reader))=&mut shared_bank { reader.verify()?; }
    drop(snapshot);
    let size=u32::try_from(bytes.len()).map_err(|_|SparkError::Invalid("Native sound extraction size overflow".into()))?;
    bytes[8..12].copy_from_slice(&size.to_le_bytes());
    let (_,original,current_hash)=maps::read_cache_snapshot(&source.preserved_path)?;
    if current_hash!=source.sha256 || original.len()!=original_len {return invalid("Original source changed during bank materialization");}
    if bytes[..original_len].iter().zip(&original).enumerate().any(|(offset,(a,b))|a!=b &&
        !(8..12).contains(&offset) && !descriptors.iter().any(|d|(*d+4..*d+12).contains(&offset))) {
        return invalid("Native sound extraction changed bytes outside its reviewed sample-location footprint");
    }
    crate::mcc_audio::Bank::open(bank)?.verify()?;
    let report=ExtractionSamples{source_sha256:source.sha256.clone(),input_sha256:crate::hex_bytes(Sha256::digest(&bytes)),
        sound_count:sounds.len(),sample_count:sample_hashes.len(),encoded_bytes:encoded,sample_sha256:sample_hashes,bank_sha256:bank.sha256.clone(),
        notice:"Extraction input only: exact pinned MCC classic ADPCM bytes embedded locally for native Invader serialization. Only raw-sample flags/offsets and declared length differ; original metadata/source remains intact. This input is not a playable map or a shared patch.".into()};
    Ok(Some((bytes,report)))
}

pub fn inspect_sound(path: &Path, expected_sha256: &str, tag_id: u32) -> Result<SoundInspection> {
    inspect_sound_with_resources(path,expected_sha256,tag_id,None)
}
pub fn inspect_sound_with_resources(path:&Path,expected_sha256:&str,tag_id:u32,resources:Option<(&Path,&str)>)->Result<SoundInspection>{
    inspect_sound_with_bindings(path,expected_sha256,tag_id,resources,None)
}
pub fn inspect_sound_with_bindings(path:&Path,expected_sha256:&str,tag_id:u32,resources:Option<(&Path,&str)>,audio:Option<&crate::mcc_audio::Binding>)->Result<SoundInspection>{
    Ok(sound_data(path,expected_sha256,tag_id,resources,audio)?.report)
}
/// A dialogue catalog reads and hashes the original cache once. Each tag still
/// runs the normal bounded metadata, sample and chain validation against that
/// immutable snapshot. No audio bytes are retained in the returned catalog.
pub fn inspect_sound_batch(path:&Path,expected_sha256:&str,tag_ids:&[u32],resources:Option<(&Path,&str)>)->Result<Vec<SoundInspection>>{
    if tag_ids.is_empty()||tag_ids.len()>512||tag_ids.iter().collect::<std::collections::HashSet<_>>().len()!=tag_ids.len(){return invalid("Sound catalog requires 1 to 512 distinct tag IDs");}
    let (header,bytes,actual)=maps::read_cache_snapshot_shared(path)?;
    if actual!=expected_sha256{return invalid("Sound catalog source checksum differs");}
    tag_ids.iter().map(|id|sound_data_snapshot(header.clone(),std::sync::Arc::clone(&bytes),actual.clone(),*id,resources,None).map(|data|data.report)).collect()
}
pub fn preview_sound(
    path: &Path,
    expected_sha256: &str,
    tag_id: u32,
    pitch_range: usize,
    permutation: usize,
) -> Result<AudioPreview> {
    preview_sound_with_resources(path,expected_sha256,tag_id,pitch_range,permutation,None)
}
pub fn preview_sound_with_resources(path:&Path,expected_sha256:&str,tag_id:u32,pitch_range:usize,permutation:usize,resources:Option<(&Path,&str)>)->Result<AudioPreview>{
    preview_sound_with_bindings(path,expected_sha256,tag_id,pitch_range,permutation,resources,None)
}
pub fn preview_sound_with_bindings(path:&Path,expected_sha256:&str,tag_id:u32,pitch_range:usize,permutation:usize,resources:Option<(&Path,&str)>,audio:Option<&crate::mcc_audio::Binding>)->Result<AudioPreview>{
    let data = sound_data(path, expected_sha256, tag_id,resources,audio)?;
    preview_from_data(&data, pitch_range, permutation)
}

/// Export selected chunks from one verified cache snapshot instead of reading
/// and hashing that cache again for every linked permutation. This does not
/// join chunks, resample audio, alter native classes or substitute missing data.
pub fn preview_sound_batch(
    path: &Path,
    expected_sha256: &str,
    tag_id: u32,
    requests: &[(usize, usize)],
) -> Result<Vec<AudioPreview>> {
    if requests.is_empty() || requests.len() > 256 {
        return invalid("An audio batch requires 1 to 256 explicit permutations");
    }
    let data = sound_data(path, expected_sha256, tag_id, None, None)?;
    preview_batch_from_data(&data, requests)
}

/// Keep shared sample bytes and the inspection together only for this operation.
/// Selection can check the exact source identity before allocating decoded WAVs.
pub fn preview_selected_sound(
    path: &Path,
    expected_sha256: &str,
    tag_id: u32,
    resources: Option<(&Path, &str)>,
    select: impl FnOnce(&SoundInspection) -> Result<Vec<(usize, usize)>>,
) -> Result<(SoundInspection, Vec<AudioPreview>)> {
    let data = sound_data(path, expected_sha256, tag_id, resources, None)?;
    let requests = select(&data.report)?;
    let previews = preview_batch_from_data(&data, &requests)?;
    Ok((data.report, previews))
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub struct LinkedPreview {
    pub mime: String,
    pub sha256: String,
    pub source_sample_sha256: String,
    pub source_sha256: String,
    pub base64: String,
}

pub fn preview_linked_sound(
    path: &Path, expected_sha256: &str, tag_id: u32, pitch: usize, first: usize,
    resources: Option<(&Path, &str)>, binding: Option<&crate::mcc_audio::Binding>,
) -> Result<Vec<LinkedPreview>> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let data = sound_data(path, expected_sha256, tag_id, resources, binding)?;
    let mut requests = Vec::new();
    let mut next = Some(first);
    while let Some(index) = next {
        if requests.len() >= 64 || requests.contains(&(pitch,index)) {
            return invalid("Sound links repeat or exceed 64 segments. Preview individual segments instead.");
        }
        let item = data.report.permutations.iter()
            .find(|p| p.pitch_range == pitch && p.permutation == index)
            .ok_or_else(|| SparkError::Invalid("Missing linked sound segment".into()))?;
        requests.push((pitch,index));
        next = item.next_permutation;
    }
    let clips = preview_batch_from_data(&data, &requests)?;
    drop(data);
    Ok(clips.into_iter().map(|clip| LinkedPreview {
        mime:clip.mime, sha256:clip.sha256, source_sample_sha256:clip.source_sample_sha256,
        source_sha256:clip.source_sha256, base64:STANDARD.encode(clip.bytes),
    }).collect())
}

fn preview_batch_from_data(data: &SoundData, requests: &[(usize, usize)]) -> Result<Vec<AudioPreview>> {
    if requests.is_empty() || requests.len() > 256 {
        return invalid("An audio batch requires 1 to 256 explicit permutations");
    }
    let unique: std::collections::BTreeSet<_> = requests.iter().copied().collect();
    if unique.len() != requests.len() {
        return invalid("Duplicate audio batch permutation");
    }
    let mut total = 0usize;
    let mut previews = Vec::with_capacity(requests.len());
    for &(pitch, permutation) in requests {
        let preview = preview_from_data(data, pitch, permutation)?;
        total = total.checked_add(preview.bytes.len())
            .ok_or_else(|| SparkError::Invalid("Audio batch size overflow".into()))?;
        if total > 64 * 1024 * 1024 {
            return invalid("Audio batch exceeds 64 MiB of decoded output");
        }
        previews.push(preview);
    }
    Ok(previews)
}

fn preview_from_data(data: &SoundData, pitch_range: usize, permutation: usize) -> Result<AudioPreview> {
    let index = data
        .report
        .permutations
        .iter()
        .position(|p| p.pitch_range == pitch_range && p.permutation == permutation)
        .ok_or_else(|| SparkError::Invalid("Audio permutation is not in the source tag".into()))?;
    let item = &data.report.permutations[index];
    if !item.available {
        return invalid(item.reason.as_deref().unwrap_or("Audio is unavailable"));
    }
    let (offset, length) = data.ranges[index];
    let samples=if item.embedded {Reader(&data.bytes).bytes(offset,length)?}else{
        data.external.get(&index).ok_or_else(||SparkError::Invalid("Verified external sound data unavailable".into()))?.as_slice()};
    let (mime,bytes)=if item.format=="Ogg Vorbis" {("audio/ogg",samples.to_vec())}else{
        ("audio/wav",crate::audio_pcm::wave(samples,if item.format=="PCM"{0}else{1},item.channels,item.sample_rate)?)};
    Ok(AudioPreview {
        name: item.name.clone(),
        mime: mime.into(),
        sha256:crate::hex_bytes(Sha256::digest(&bytes)),bytes,
        source_sha256:data.report.source_sha256.clone(),source_sample_sha256:item.sha256.clone().unwrap(),
    })
}

fn ogg_crc(page: &[u8]) -> u32 {
    static TABLE: std::sync::OnceLock<[u32; 256]> = std::sync::OnceLock::new();
    let table = TABLE.get_or_init(|| {
        let mut table = [0u32; 256];
        for (i, entry) in table.iter_mut().enumerate() {
            let mut value = (i as u32) << 24;
            for _ in 0..8 {
                value = if value & 0x8000_0000 != 0 {
                    (value << 1) ^ 0x04c1_1db7
                } else {
                    value << 1
                };
            }
            *entry = value;
        }
        table
    });
    let mut crc = 0u32;
    for (i, byte) in page.iter().enumerate() {
        let byte = if (22..26).contains(&i) { 0 } else { *byte };
        crc = (crc << 8) ^ table[((crc >> 24) as u8 ^ byte) as usize];
    }
    crc
}

/// A complete single logical Vorbis stream, with bounded headers and duration.
/// This does not claim the compressed audio packets have been decoded.
pub(crate) fn validate_vorbis(data: &[u8]) -> Result<(u8, u32, f64)> {
    if data.len() > MAX_PREVIEW_BYTES {
        return invalid("Vorbis exceeds preview size limit");
    }
    let r = Reader(data);
    let mut at = 0;
    let mut serial = None;
    let mut sequence = 0u32;
    let mut continued = false;
    let mut headers: Vec<Vec<u8>> = vec![];
    let mut packet = vec![];
    let mut granule = None;
    let mut eos = false;
    while at < data.len() {
        if sequence >= 65536 {
            return invalid("Ogg stream exceeds page count limit");
        }
        let fixed = r.bytes(at, 27)?;
        let flags = fixed[5];
        if &fixed[..4] != b"OggS"
            || fixed[4] != 0
            || flags & !7 != 0
            || (flags & 1 != 0) != continued
            || (at == 0) != (flags & 2 != 0)
        {
            return invalid("Invalid Ogg page signature, version or continuation flags");
        }
        let this_serial = r.u32(at + 14)?;
        let this_sequence = r.u32(at + 18)?;
        if serial.is_some_and(|s| s != this_serial) || this_sequence != sequence {
            return invalid("Ogg serial or page sequence is discontinuous");
        }
        serial = Some(this_serial);
        sequence = sequence
            .checked_add(1)
            .ok_or_else(|| SparkError::Invalid("Ogg page sequence overflow".into()))?;
        let segments = r.bytes(at + 27, fixed[26] as usize)?;
        let page_size = 27 + segments.len() + segments.iter().map(|n| *n as usize).sum::<usize>();
        let page = r.bytes(at, page_size)?;
        if ogg_crc(page) != r.u32(at + 22)? {
            return invalid("Ogg page checksum failed");
        }
        let mut cursor = at + 27 + segments.len();
        for length in segments {
            let length = *length as usize;
            if headers.len() < 3 {
                if packet.len() + length > 1024 * 1024 {
                    return invalid("Vorbis header packet exceeds 1 MiB");
                }
                packet.extend_from_slice(r.bytes(cursor, length)?);
                if length < 255 {
                    headers.push(std::mem::take(&mut packet));
                }
            }
            cursor += length;
            continued = length == 255;
        }
        let raw_granule = u64::from_le_bytes(r.bytes(at + 6, 8)?.try_into().unwrap());
        if raw_granule != u64::MAX {
            granule = Some(raw_granule);
        }
        at += page_size;
        if flags & 4 != 0 {
            if at != data.len() || continued || raw_granule == u64::MAX {
                return invalid("Ogg EOS does not end a complete single stream");
            }
            eos = true;
        } else if eos {
            return invalid("Data follows Ogg end-of-stream");
        }
    }
    if !eos || headers.len() != 3 {
        return invalid("Ogg stream is incomplete or has no Vorbis headers");
    }
    for (header, kind) in headers.iter().zip([1, 3, 5]) {
        if header.len() < 7 || header[0] != kind || &header[1..7] != b"vorbis" {
            return invalid("Invalid Vorbis identification/comment/setup header");
        }
    }
    let identification = Reader(&headers[0]);
    if headers[0].len() != 30 || identification.u32(7)? != 0 || headers[0][29] != 1 {
        return invalid("Unsupported Vorbis identification header");
    }
    let channels = headers[0][11];
    let rate = identification.u32(12)?;
    let blocks = headers[0][28];
    if ![1, 2].contains(&channels)
        || ![22050, 44100].contains(&rate)
        || !(6..=13).contains(&(blocks & 15))
        || !(6..=13).contains(&(blocks >> 4))
        || blocks & 15 > blocks >> 4
    {
        return invalid("Unsupported Vorbis channels, rate or block sizes");
    }
    let duration = granule
        .ok_or_else(|| SparkError::Invalid("Vorbis final sample position is missing".into()))?
        as f64
        / rate as f64;
    if duration <= 0.0 || duration > 3600.0 {
        return invalid("Vorbis duration exceeds preview bounds");
    }
    Ok((channels, rate, duration))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn stream() -> Vec<u8> {
        let mut id = vec![1];
        id.extend_from_slice(b"vorbis");
        id.extend_from_slice(&0u32.to_le_bytes());
        id.push(2);
        id.extend_from_slice(&44100u32.to_le_bytes());
        id.extend_from_slice(&[0; 12]);
        id.extend_from_slice(&[0xb8, 1]);
        let comment = b"\x03vorbis\0\0\0\0\0\0\0\0\x01";
        let setup = b"\x05vorbis\x01";
        let mut bytes = b"OggS\0\x06".to_vec();
        bytes.extend_from_slice(&44100u64.to_le_bytes());
        bytes.extend_from_slice(&1u32.to_le_bytes());
        bytes.extend_from_slice(&0u32.to_le_bytes());
        bytes.extend_from_slice(&[0; 4]);
        bytes.push(3);
        bytes.extend_from_slice(&[id.len() as u8, comment.len() as u8, setup.len() as u8]);
        bytes.extend(id);
        bytes.extend(comment);
        bytes.extend(setup);
        let crc = ogg_crc(&bytes);
        bytes[22..26].copy_from_slice(&crc.to_le_bytes());
        bytes
    }
    #[test]
    fn checks_entire_container_and_rejects_corruption_truncation_and_chaining() {
        let bytes = stream();
        assert_eq!(validate_vorbis(&bytes).unwrap(), (2, 44100, 1.0));
        let mut corrupt = bytes.clone();
        *corrupt.last_mut().unwrap() ^= 1;
        assert!(validate_vorbis(&corrupt).is_err());
        assert!(validate_vorbis(&bytes[..bytes.len() - 1]).is_err());
        let mut chained = bytes.clone();
        chained.extend(&bytes);
        assert!(validate_vorbis(&chained).is_err());
    }
    fn sound_fixture(external:bool)->Vec<u8>{
        let mut bytes=vec![0u8;0x2000];
        let set=|b:&mut[u8],at:usize,n:u32|b[at..at+4].copy_from_slice(&n.to_le_bytes());
        bytes[..4].copy_from_slice(b"daeh");bytes[0x7fc..0x800].copy_from_slice(b"toof");
        set(&mut bytes,4,7);set(&mut bytes,8,0x2000);set(&mut bytes,16,0x800);set(&mut bytes,20,0x800);
        bytes[0x20..0x26].copy_from_slice(b"sound\0");bytes[0x40..0x4a].copy_from_slice(b"synthetic\0");
        set(&mut bytes,0x800,0x40440080);set(&mut bytes,0x80c,1);set(&mut bytes,0x824,0x74616773);
        bytes[0x880..0x884].copy_from_slice(b"!dns");set(&mut bytes,0x88c,0x1234);
        set(&mut bytes,0x890,0x40440100);set(&mut bytes,0x894,0x40440180);
        bytes[0x900..0x90b].copy_from_slice(b"test\\sound\0");
        set(&mut bytes,0x980+152,1);set(&mut bytes,0x980+156,0x40440300);
        set(&mut bytes,0xb00+60,1);set(&mut bytes,0xb00+64,0x40440380);
        bytes[0xb80..0xb85].copy_from_slice(b"clip\0");bytes[0xb80+40..0xb80+42].copy_from_slice(&1u16.to_le_bytes());
        set(&mut bytes,0xb80+64,36);set(&mut bytes,0xb80+68,u32::from(external));
        set(&mut bytes,0xb80+72,if external{0x300}else{0x1100});
        bytes[0x1100..0x1102].copy_from_slice(&1000i16.to_le_bytes());bytes
    }
    #[test]
    fn mcc_bank_extraction_embeds_exact_bytes_and_preserves_every_other_source_byte() {
        let (bank_root,bank_bytes,_)=crate::mcc_audio::tests::fixture();
        let bank=crate::mcc_audio::pin_mcc(bank_root.path()).unwrap();
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("owned-test.map");
        let mut bytes=sound_fixture(true);
        let tag=bytes[0x880..0x8a0].to_vec();bytes[0x828..0x848].copy_from_slice(&tag);
        bytes[4..8].copy_from_slice(&13u32.to_le_bytes());bytes[0x800..0x804].copy_from_slice(&0x40440028u32.to_le_bytes());
        bytes[0x900..0x920].fill(0);bytes[0x900..0x90f].copy_from_slice(b"sound\\sfx\\test\0");
        bytes[0xb00..0xb20].fill(0);bytes[0xb00..0xb08].copy_from_slice(b"pitch_a\0");
        bytes[0xb80..0xba0].fill(0);bytes[0xb80..0xb84].copy_from_slice(b"one\0");
        std::fs::write(&path,&bytes).unwrap();let hash=crate::hex_bytes(Sha256::digest(&bytes));
        let source=crate::project::Source{original_path:path.clone(),preserved_path:path.clone(),sha256:hash.clone(),cache_version:13,engine:"Halo MCC — Halo 1".into(),scenario_path:"test".into(),archive:None,resource_directory:None,resource_sha256:Default::default(),audio_resources:Some(bank)};
        let inspection=maps::MapInspection{authored_object_names:Default::default(),trigger_volumes:vec![],header:maps::parse_header(&bytes,bytes.len()as u64).unwrap(),tag_checksum:None,sha256:hash.clone(),
            tags:vec![maps::Tag{id:0x1234,index:0,class:"snd!".into(),path:"sound/sfx/test".into(),data_offset:Some(0x980),external:false,fields:vec![],references:vec![],primary_bitmap_status:None,shader_preview:None}],
            objects:vec![],decals:vec![],mesh:Default::default(),render_mesh:None,model_meshes:Default::default(),player_starting_profiles:None,encounters:vec![],scripts:vec![],resources:vec![],diagnostics:vec![],scenario_path:"test".into()};
        let (input,report)=mcc_extraction_input(&source,&inspection,0x1234).unwrap().unwrap();
        assert_eq!((report.sound_count,report.sample_count,report.encoded_bytes),(1,1,36));
        for at in 0..bytes.len(){if !(8..12).contains(&at)&&!(0xb80+68..0xb80+76).contains(&at){assert_eq!(input[at],bytes[at],"unexpected offset {at}");}}
        let output=dir.path().join("input-only.map");std::fs::write(&output,&input).unwrap();
        let output_hash=maps::hash_file(&output).unwrap();assert_eq!(output_hash,report.input_sha256);
        let decoded=inspect_sound(&output,&output_hash,0x1234).unwrap();
        assert!(decoded.permutations[0].available&&decoded.permutations[0].embedded);
        assert_eq!(decoded.permutations[0].sha256.as_ref(),report.sample_sha256.first());
        assert_eq!(std::fs::read(&path).unwrap(),bytes);
        let mut damaged=bank_bytes;*damaged.last_mut().unwrap()^=1;
        std::fs::write(bank_root.path().join("sounds_adpcm.fsb"),damaged).unwrap();
        assert!(mcc_extraction_input(&source,&inspection,0x1234).is_err());
        assert_eq!(std::fs::read(&path).unwrap(),bytes);
    }
    #[test]fn embedded_xbox_sample_converts_without_changing_source(){
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("source.map");let bytes=sound_fixture(false);std::fs::write(&path,&bytes).unwrap();
        let hash=crate::hex_bytes(Sha256::digest(&bytes));let report=inspect_sound(&path,&hash,0x1234).unwrap();
        assert!(report.permutations[0].available);let preview=preview_sound(&path,&hash,0x1234,0,0).unwrap();
        assert_eq!(preview.mime,"audio/wav");assert_eq!(preview.bytes.len(),172);assert_eq!(preview.source_sha256,hash);
        assert_eq!(&preview.bytes[44..46],&1000i16.to_le_bytes());assert_eq!(std::fs::read(&path).unwrap(),bytes);
        assert!(preview_sound(&path,&"f".repeat(64),0x1234,0,0).is_err());
    }
    #[test]
    fn ce_embedded_high_flag_preserves_sample_bytes_and_resource_classification() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("source.map");
        let mut bytes = sound_fixture(false);
        bytes[4..8].copy_from_slice(&609u32.to_le_bytes());
        bytes[0xbc4..0xbc8].copy_from_slice(&0x0100_0000u32.to_le_bytes());
        std::fs::write(&path, &bytes).unwrap();
        let hash = maps::hash_file(&path).unwrap();
        assert!(!requires_external_samples(&path, &hash).unwrap());
        let preview = preview_sound(&path, &hash, 0x1234, 0, 0).unwrap();
        assert_eq!(&preview.bytes[44..46], &1000i16.to_le_bytes());
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
        assert!(native_sound_sample_external(7, 0x0100_0000).is_err());
        assert!(native_sound_sample_external(609, 0x0100_0001).is_err());
        assert!(native_sound_sample_external(609, 1).unwrap());
    }
    #[test]fn dialogue_batch_preserves_exact_permutation_data_and_rejects_stale_or_duplicate_requests(){
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("source.map");let bytes=sound_fixture(false);std::fs::write(&path,&bytes).unwrap();let hash=maps::hash_file(&path).unwrap();
        let batch=inspect_sound_batch(&path,&hash,&[0x1234],None).unwrap();let single=inspect_sound(&path,&hash,0x1234).unwrap();
        assert_eq!(serde_json::to_value(&batch[0]).unwrap(),serde_json::to_value(single).unwrap());
        assert!(inspect_sound_batch(&path,&hash,&[0x1234,0x1234],None).is_err());assert!(inspect_sound_batch(&path,&hash,&[],None).is_err());
        let mut changed=bytes.clone();changed[0xc00]^=1;std::fs::write(&path,changed).unwrap();assert!(inspect_sound_batch(&path,&hash,&[0x1234],None).is_err());
    }
    #[test]fn linked_permutation_metadata_keeps_roots_and_chunks_distinct(){
        let mut bytes=sound_fixture(false);
        bytes[0xb00+44..0xb00+46].copy_from_slice(&1u16.to_le_bytes());
        bytes[0xb00+60..0xb00+64].copy_from_slice(&2u32.to_le_bytes());
        let second=bytes[0xb80..0xb80+124].to_vec();
        bytes[0xb80+124..0xb80+248].copy_from_slice(&second);
        bytes[0xb80+42..0xb80+44].copy_from_slice(&1u16.to_le_bytes());
        bytes[0xb80+124+42..0xb80+124+44].copy_from_slice(&u16::MAX.to_le_bytes());
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("linked.map");std::fs::write(&path,&bytes).unwrap();
        let hash=crate::hex_bytes(Sha256::digest(&bytes));let report=inspect_sound(&path,&hash,0x1234).unwrap();
        assert!(report.permutations.iter().all(|p|p.available));
        assert!(report.permutations[0].chain_start);assert_eq!(report.permutations[0].next_permutation,Some(1));
        assert!(!report.permutations[1].chain_start);assert_eq!(report.permutations[1].next_permutation,None);
        assert_eq!(std::fs::read(&path).unwrap(),bytes);
        bytes[0xb00+44..0xb00+46].copy_from_slice(&3u16.to_le_bytes());std::fs::write(&path,&bytes).unwrap();
        let hash=crate::hex_bytes(Sha256::digest(&bytes));assert!(inspect_sound(&path,&hash,0x1234).is_err());
    }
    #[test]fn mcc_audio_uses_the_map_specific_tag_base_and_preserves_verified_samples(){
        let mut bytes=sound_fixture(false);let set=|b:&mut[u8],at:usize,n:u32|b[at..at+4].copy_from_slice(&n.to_le_bytes());let base=0x52000000;
        let entry=bytes[0x880..0x8a0].to_vec();bytes[0x828..0x848].copy_from_slice(&entry);set(&mut bytes,4,13);set(&mut bytes,0x800,base+0x28);set(&mut bytes,0x838,base+0x100);set(&mut bytes,0x83c,base+0x180);set(&mut bytes,0x980+156,base+0x300);set(&mut bytes,0xb00+64,base+0x380);
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("mcc.map");std::fs::write(&path,&bytes).unwrap();let hash=crate::hex_bytes(Sha256::digest(&bytes));let sound=inspect_sound(&path,&hash,0x1234).unwrap();assert!(sound.permutations[0].available);let clip=preview_sound(&path,&hash,0x1234,0,0).unwrap();assert_eq!(&clip.bytes[44..46],&1000i16.to_le_bytes());assert_eq!(std::fs::read(&path).unwrap(),bytes);
        set(&mut bytes,0x980+156,0x40440300);std::fs::write(&path,&bytes).unwrap();let hash=crate::hex_bytes(Sha256::digest(&bytes));assert!(inspect_sound(&path,&hash,0x1234).is_err());
    }
    #[test]
    fn ce_indexed_sound_uses_split_metadata_exact_samples_and_resource_encoding(){
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("ce.map");let resource=dir.path().join("sounds.map");
        let set=|b:&mut[u8],at:usize,n:u32|b[at..at+4].copy_from_slice(&n.to_le_bytes());
        let mut cache=sound_fixture(true);set(&mut cache,4,609);set(&mut cache,0x898,1);set(&mut cache,0x980+156,0);
        std::fs::write(&path,&cache).unwrap();let hash=crate::hex_bytes(Sha256::digest(&cache));
        let mut raw=vec![0u8;0x800];set(&mut raw,0,2);set(&mut raw,4,0x100);set(&mut raw,8,0x40);set(&mut raw,12,2);
        raw[0x100..0x114].copy_from_slice(b"test\\sound__samples\0");raw[0x114..0x11f].copy_from_slice(b"test\\sound\0");
        set(&mut raw,0x44,72);set(&mut raw,0x48,0x700);set(&mut raw,0x4c,20);set(&mut raw,0x50,360);set(&mut raw,0x54,0x300);
        raw[0x300..0x3a4].copy_from_slice(&cache[0x980..0xa24]);raw[0x306..0x308].copy_from_slice(&1u16.to_le_bytes());raw[0x36c..0x36e].copy_from_slice(&1u16.to_le_bytes());
        raw[0x3a4..0x3ec].copy_from_slice(&cache[0xb00..0xb48]);set(&mut raw,0x3a4+64,72);
        raw[0x3ec..0x468].copy_from_slice(&cache[0xb80..0xbfc]);set(&mut raw,0x3ec+64,72);set(&mut raw,0x3ec+72,0x700);
        raw[0x700..0x702].copy_from_slice(&1000i16.to_le_bytes());raw[0x704..0x706].copy_from_slice(&2000i16.to_le_bytes());
        std::fs::write(&resource,&raw).unwrap();let pinned=crate::hex_bytes(Sha256::digest(&raw));
        assert!(inspect_sound(&path,&hash,0x1234).is_err());
        let report=inspect_sound_with_resources(&path,&hash,0x1234,Some((&resource,&pinned))).unwrap();
        assert_eq!(report.permutations.len(),1);let item=&report.permutations[0];assert!(item.available);assert!(!item.embedded);assert_eq!(item.channels,2);assert_eq!(item.sample_rate,44100);
        let preview=preview_sound_with_resources(&path,&hash,0x1234,0,0,Some((&resource,&pinned))).unwrap();assert_eq!(&preview.bytes[44..48],&[0xe8,3,0xd0,7]);
        for (offset,value) in [(0x3a4+64,u32::MAX),(0x300+152,2),(0x3ec+72,0x6ff),(0,1)]{
            let mut corrupt=raw.clone();set(&mut corrupt,offset,value);std::fs::write(&resource,&corrupt).unwrap();let changed=crate::hex_bytes(Sha256::digest(&corrupt));
            assert!(preview_sound_with_resources(&path,&hash,0x1234,0,0,Some((&resource,&changed))).is_err());
        }
        let mut wrong_path=raw.clone();wrong_path[0x114]=b'x';std::fs::write(&resource,&wrong_path).unwrap();let changed=crate::hex_bytes(Sha256::digest(&wrong_path));
        assert!(inspect_sound_with_resources(&path,&hash,0x1234,Some((&resource,&changed))).is_err());
        std::fs::write(&resource,&raw).unwrap();assert!(preview_sound_with_resources(&path,&hash,0x1234,0,0,Some((&resource,&"0".repeat(64)))).is_err());
        assert_eq!(std::fs::read(&path).unwrap(),cache);assert_eq!(std::fs::read(&resource).unwrap(),raw);
    }
    #[test]fn shared_samples_require_kind_hash_and_exact_permutation_span(){
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("source.map");let bytes=sound_fixture(true);std::fs::write(&path,&bytes).unwrap();
        let hash=crate::hex_bytes(Sha256::digest(&bytes));
        assert_eq!(external_sample_sources(&path,&hash,16).unwrap(), [0x1234]);
        assert!(external_sample_sources(&path,&"0".repeat(64),16).is_err());
        let resource=dir.path().join("sounds.map");let mut raw=vec![0u8;0x400];
        let set=|b:&mut[u8],at:usize,n:u32|b[at..at+4].copy_from_slice(&n.to_le_bytes());
        set(&mut raw,0,2);set(&mut raw,4,0x100);set(&mut raw,8,0x40);set(&mut raw,12,1);set(&mut raw,0x44,36);set(&mut raw,0x48,0x300);
        raw[0x100..0x111].copy_from_slice(b"test\\sound__0__0\0");std::fs::write(&resource,&raw).unwrap();
        let pinned=crate::hex_bytes(Sha256::digest(&raw));assert!(!inspect_sound(&path,&hash,0x1234).unwrap().permutations[0].available);
        let preview=preview_sound_with_resources(&path,&hash,0x1234,0,0,Some((&resource,&pinned))).unwrap();assert_eq!(preview.bytes.len(),172);
        assert!(preview_sound_with_resources(&path,&hash,0x1234,0,0,Some((&resource,&"0".repeat(64)))).is_err());
        let (report, chunks) = preview_selected_sound(&path,&hash,0x1234,Some((&resource,&pinned)),|report|{
            assert_eq!(report.permutations[0].sha256.as_ref(),Some(&preview.source_sample_sha256));
            Ok(vec![(0,0)])
        }).unwrap();
        assert_eq!(report.source_sha256, hash);
        assert_eq!(chunks[0].bytes, preview.bytes);
        assert!(preview_selected_sound(&path,&hash,0x1234,Some((&resource,&pinned)),|_|Ok(vec![(0,0),(0,0)])).is_err());
        raw[0x10e]=b'1';std::fs::write(&resource,&raw).unwrap();let changed=crate::hex_bytes(Sha256::digest(&raw));
        assert!(preview_sound_with_resources(&path,&hash,0x1234,0,0,Some((&resource,&changed))).is_err());
    }
}
