//! Copy-only scenario layouts. Never pass these caches to the Halo 1 editor.
//! Format references: Reclaimer 36224d7a, Blam/Halo2 CacheFile, TagAddressTranslator
//! and MccCompressedCacheStream. XboxChaos Assembly eecb8299 Halo2/scnr.xml.
//! Stubbs PC offsets checked against the installed retail campaign.
use crate::{binary::Reader, invalid, Result, SparkError};
use flate2::{read::ZlibDecoder, write::ZlibEncoder, Compression};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
};
const MAX: usize = 512 << 20;
fn bad() -> SparkError {
    SparkError::Invalid(
        "Unexpected map layout. Use a complete retail scenario map, not a shared resource file."
            .into(),
    )
}
fn hash(bytes: &[u8]) -> String {
    crate::hex_bytes(Sha256::digest(bytes))
}
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Source {
    pub path: PathBuf,
    pub member: Option<String>,
}
#[derive(Serialize, Debug)]
pub struct Layout {
    pub source: Source,
    pub game: String,
    pub scenario: String,
    pub sha: String,
    pub tags: Vec<String>,
    pub objects: Vec<Placement>,
    pub palettes: std::collections::BTreeMap<String, Vec<(u16, String)>>,
}
#[derive(Serialize, Debug)]
pub struct Placement {
    pub kind: String,
    pub label: String,
    pub pose: Vec<f32>,
    #[serde(skip)]
    offset: usize,
}
#[derive(Deserialize, Debug)]
pub struct Change {
    pub index: usize,
    pub pose: Vec<f32>,
}
struct Chunk {
    physical: std::ops::Range<usize>,
    logical: std::ops::Range<usize>,
    compressed: bool,
}
fn unpack(bytes: Vec<u8>) -> Result<(Vec<u8>, Vec<Chunk>)> {
    let r = Reader(&bytes);
    if r.bytes(0, 4)? != b"daeh" {
        return Err(bad());
    }
    if r.u32(4)? != 13 || r.bytes(892, 4)? != b"toof" {
        return Ok((bytes, vec![]));
    }
    let size = r.u32(8)? as usize;
    let block = r.u32(776)? as usize;
    let table = r.u32(784)? as usize;
    let count = r.u32(788)? as usize;
    if !(896..=MAX).contains(&size)
        || block == 0
        || block > 4 << 20
        || count == 0
        || count > 8192
        || table < 896
    {
        return Err(bad());
    }
    r.bytes(table, count * 8)?;
    let mut out = bytes[..896].to_vec();
    let mut chunks = vec![];
    let mut end = 896;
    for i in 0..count {
        let entry = table + i * 8;
        let n = r.u32(entry)? as i32;
        let a = r.u32(entry + 4)? as usize;
        let b = a + n.unsigned_abs() as usize;
        if a < end || b > table || n == 0 {
            return Err(bad());
        }
        let start = out.len();
        let slice = r.bytes(a, b - a)?;
        if n < 0 {
            out.extend_from_slice(slice)
        } else {
            let mut z = ZlibDecoder::new(slice);
            (&mut z).take(block as u64 + 1).read_to_end(&mut out)?;
            if z.total_in() as usize != slice.len() {
                return Err(bad());
            }
        }
        if out.len() <= start || out.len() - start > block || out.len() > size {
            return Err(bad());
        }
        end = b;
        chunks.push(Chunk {
            physical: a..b,
            logical: start..out.len(),
            compressed: n > 0,
        });
    }
    if out.len() != size {
        return Err(bad());
    }
    Ok((out, chunks))
}
fn repack(bytes: &[u8], chunks: &[Chunk], edited: &[usize], original: &[u8]) -> Result<Vec<u8>> {
    let mut result = bytes[..896].to_vec();
    let mut table = Vec::new();
    for c in chunks {
        let offset = result.len() as u32;
        let data = &bytes[c.logical.clone()];
        if !edited.iter().any(|p| c.logical.contains(p)) {
            result.extend_from_slice(&original[c.physical.clone()]);
        } else if c.compressed {
            let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
            enc.write_all(data)?;
            result.extend(enc.finish()?);
        } else {
            result.extend_from_slice(data);
        }
        let len = (result.len() - offset as usize) as i32;
        table.extend_from_slice(&(if c.compressed { len } else { -len }).to_le_bytes());
        table.extend_from_slice(&offset.to_le_bytes());
        result.resize(result.len().next_multiple_of(128), 0);
    }
    let offset = result.len() as u32;
    result[784..788].copy_from_slice(&offset.to_le_bytes());
    result.extend(table);
    result.resize(result.len().next_multiple_of(128), 0);
    Ok(result)
}
fn parse(source: Source, sha: String, bytes: &[u8]) -> Result<Layout> {
    let r = Reader(bytes);
    let u = |o| r.u32(o).map(|x| x as usize);
    let t = u(16)?;
    let stubbs = u(4)? == 5 && r.bytes(t, 4)? == 0x40440028u32.to_le_bytes();
    let mcc = u(4)? == 13 && r.bytes(892, 4)? == b"toof";
    let xbox = u(4)? == 8 && r.bytes(2044, 4)? == b"toof" && r.string(288, 32)?.starts_with("02.");
    if !stubbs && !mcc && !xbox {
        return invalid("Choose a Stubbs PC, Halo 2 MCC or original Xbox Halo 2 map. For Halo 1 use Import map or archive.");
    }
    if t < 896 || u(8)? != bytes.len() {
        return Err(bad());
    }
    let mut tags = vec![];
    let mut identities = std::collections::HashMap::new();
    let mut palettes = std::collections::BTreeMap::new();
    let mut objects = vec![];
    let (game, scenario, base, addr, end) = if stubbs {
        if r.bytes(t + 36, 8)? != b"sgatrncs" || r.bytes(2044, 4)? != b"toof" {
            return Err(bad());
        }
        let ptr = |i| -> Result<usize> { Ok(t + u(i)?.checked_sub(0x40440000).ok_or_else(bad)?) };
        let n = u(t + 12)?;
        if n == 0 || n > 65536 {
            return Err(bad());
        }
        for j in 0..n {
            let e = t + 40 + j * 32;
            let name = r.string(ptr(e + 16)?, 256)?;
            identities.insert(r.u32(e + 12)?, (r.fourcc(e)?, name.clone()));
            tags.push(format!("{} · {}", r.fourcc(e)?, name));
        }
        let p = ptr(t + 60)?;
        (
            "Stubbs the Zombie · PC",
            r.string(32, 32)?,
            p,
            0x40440000 + p - t,
            t + u(20)?,
        )
    } else {
        if r.bytes(t + 28, 4)? != b"sgat" {
            return Err(bad());
        }
        let n = u(t + 24)?;
        let a = t + 32 + 12 * u(t + 4)?;
        if n == 0 || n > 65536 || u(t + 8)?.wrapping_sub(u(t)?) != 12 * u(t + 4)? {
            return Err(bad());
        }
        let names = if mcc { 32 } else { 704 };
        let table = u(names + 4)?;
        let len = u(names + 8)?;
        let indices = u(names + 12)?;
        r.bytes(table, len)?;
        let mut scenario = None;
        for j in 0..n {
            let e = a + j * 16;
            if r.u16(e + 4)? == 0xffff {
                continue;
            }
            if r.bytes(e, 4)? == b"rncs" && u(e + 8)? != 0 && r.u32(e + 4)? == r.u32(t + 12)? {
                scenario = Some(e);
            }
            if j >= u(names)? {
                continue;
            }
            let at = u(indices + 4 * j)?;
            if at >= len {
                continue;
            }
            let name = r.string(table + at, (len - at).min(512))?;
            identities.insert(r.u32(e + 4)?, (r.fourcc(e)?, name.clone()));
            tags.push(format!("{} · {}", r.fourcc(e)?, name));
        }
        let e = scenario.ok_or_else(bad)?;
        let address = u(e + 8)?;
        let p = if mcc {
            t + address.checked_sub(u(720)?).ok_or_else(bad)?
        } else {
            t + u(20)? + address.checked_sub(u(a + 8)?).ok_or_else(bad)?
        };
        if p < a + n * 16 || u(e + 12)? < 992 {
            return Err(bad());
        }
        (
            if mcc {
                "Halo 2 · MCC"
            } else {
                "Halo 2 · Xbox"
            },
            r.string(if mcc { 208 } else { 444 }, 256)?,
            p,
            address,
            p + u(e + 12)?,
        )
    };
    if end > bytes.len() || base >= end {
        return Err(bad());
    }
    let groups: &[(&str, usize, usize, usize, usize)] = if stubbs {
        &[
            ("Player start", 852, 52, 0, 4),
            ("Scenery", 528, 72, 8, 6),
            ("Character", 552, 120, 8, 6),
            ("Vehicle", 576, 120, 8, 6),
            ("Equipment", 600, 40, 8, 6),
            ("Weapon", 624, 92, 8, 6),
            ("Machine", 660, 64, 8, 6),
            ("Sound", 732, 40, 8, 6),
            ("Switch", 684, 64, 8, 6),
            ("Light", 708, 88, 8, 6),
            ("Trigger", 864, 96, 72, 3),
            ("Cutscene flag", 1252, 92, 36, 5),
            ("Camera", 1264, 104, 40, 6),
        ]
    } else {
        &[
            ("Player start", 256, 52, 0, 4),
            ("Scenery", 80, 92, 8, 6),
            ("Character", 96, 84, 8, 6),
            ("Vehicle", 112, 84, 8, 6),
            ("Equipment", 128, 56, 8, 6),
            ("Weapon", 144, 84, 8, 6),
            ("Sound", 216, 80, 8, 6),
            ("Machine", 168, 72, 8, 6),
            ("Switch", 184, 68, 8, 6),
            ("Light", 200, 84, 8, 6),
            ("Light volume", 232, 108, 8, 6),
            ("Trigger", 264, 68, 36, 3),
            ("Decal", 312, 16, 4, 3),
            ("Cutscene flag", 480, 56, 36, 5),
            ("Camera", 488, 64, 40, 6),
            ("Crate", 808, 76, 8, 6),
            ("Objective", 280, 32, 0, 4),
            ("Pickup", 288, 144, 64, 6),
        ]
    };
    let mut spans = vec![];
    for &(kind, field, stride, skip, width) in groups {
        let count = u(base + field)?;
        if count == 0 {
            continue;
        }
        let first = base + u(base + field + 4)?.checked_sub(addr).ok_or_else(bad)?;
        let last = first + count * stride;
        if count > 65536
            || first < base + if stubbs { 1456 } else { 992 }
            || last > end
            || spans.iter().any(|&(a, b)| first < b && last > a)
        {
            return Err(bad());
        }
        spans.push((first, last));
        let mut choices = vec![];
        if skip == 8 {
            let palette = base + field + if stubbs { 12 } else { 8 };
            let n = u(palette)?;
            let stride = if stubbs { 48 } else { 40 };
            let expected = match kind {
                "Vehicle" => "vehi",
                "Scenery" => "scen",
                "Character" => "bipd",
                "Equipment" => "eqip",
                "Weapon" => "weap",
                "Sound" => "ssce",
                "Machine" => "mach",
                "Switch" => "ctrl",
                "Light" => "lifi",
                "Light volume" => "ligh",
                "Crate" => "bloc",
                _ => return Err(bad()),
            };
            if n > 0 && n < 32768 {
                let at = base + u(palette + 4)?.checked_sub(addr).ok_or_else(bad)?;
                if at < base + if stubbs { 1456 } else { 992 } || at + n * stride > end {
                    return Err(bad());
                }
                for i in 0..n {
                    let p = at + i * stride;
                    if let Some((class, path)) =
                        identities.get(&r.u32(p + if stubbs { 12 } else { 4 })?)
                    {
                        if class == expected && r.fourcc(p)? == expected {
                            choices.push((i as u16, path.clone()));
                        }
                    }
                }
            }
        }
        for j in 0..count {
            let offset = first + j * stride + skip;
            let mut pose = (0..width)
                .map(|i| r.f32(offset + i * 4))
                .collect::<Result<Vec<_>>>()?;
            // The optional seventh control is a local palette slot, never a raw pointer.
            let mut label = format!("{} {}", kind, j + 1);
            if matches!(kind, "Camera" | "Cutscene flag") || (stubbs && kind == "Trigger") {
                if let Ok(name) = r.string(first + j * stride + 4, 32) {
                    if !name.trim().is_empty() {
                        label.push_str(" · ");
                        label.push_str(&name);
                    }
                }
            }
            if !choices.is_empty() {
                let slot = r.u16(offset - 8)?;
                if let Some((_, name)) = choices.iter().find(|(i, _)| *i == slot) {
                    pose.push(slot as f32);
                    label.push_str(" · ");
                    label.push_str(name.rsplit(['/', '\\']).next().unwrap_or(name));
                }
            }
            objects.push(Placement {
                kind: kind.into(),
                label,
                pose,
                offset,
            });
        }
        if !choices.is_empty() {
            palettes.insert(kind.to_string(), choices);
        }
    }
    Ok(Layout {
        palettes,
        source,
        sha,
        game: game.into(),
        scenario,
        tags,
        objects,
    })
}
fn iso_entries(
    file: &mut std::fs::File,
) -> Result<std::collections::BTreeMap<String, (u64, usize)>> {
    use std::io::{Seek, SeekFrom};
    let size = file.metadata()?.len();
    let mut read = |at: u64, len: usize| -> Result<Vec<u8>> {
        if len > 4 << 20 || at + len as u64 > size {
            return Err(bad());
        }
        file.seek(SeekFrom::Start(at))?;
        let mut bytes = vec![0; len];
        file.read_exact(&mut bytes)?;
        Ok(bytes)
    };
    let mut maps = std::collections::BTreeMap::new();
    for partition in [0u64, 0x18300000, 0xfd90000, 0x2080000] {
        if partition + 0x10800 > size {
            continue;
        }
        let volume = read(partition + 65536, 2048)?;
        if !volume.starts_with(b"MICROSOFT*XBOX*MEDIA")
            || !volume.ends_with(b"MICROSOFT*XBOX*MEDIA")
        {
            continue;
        }
        let root = Reader(&volume);
        let mut dir = (
            partition + root.u32(20)? as u64 * 2048,
            root.u32(24)? as usize,
        );
        for depth in 0..2 {
            let table = read(dir.0, dir.1)?;
            let r = Reader(&table);
            let mut stack = vec![0usize];
            let mut seen = std::collections::BTreeSet::new();
            let mut next = None;
            while let Some(i) = stack.pop() {
                if !seen.insert(i) || seen.len() > 8192 {
                    return Err(bad());
                }
                for key in [i, i + 2] {
                    let p = r.u16(key)? as usize;
                    if p != 0 {
                        stack.push(p * 4)
                    }
                }
                let at = partition + r.u32(i + 4)? as u64 * 2048;
                let len = r.u32(i + 8)? as usize;
                let flags = r.bytes(i + 12, 2)?;
                let name = String::from_utf8_lossy(r.bytes(i + 14, flags[1] as usize)?);
                if flags[0] & 16 != 0 {
                    if depth == 0 && name.eq_ignore_ascii_case("maps") {
                        next = Some((at, len))
                    }
                } else if depth == 1
                    && name.to_ascii_lowercase().ends_with(".map")
                    && len <= MAX
                    && at + len as u64 <= size
                    && !name.contains(['\\', '/', ':'])
                {
                    maps.insert(name.into_owned(), (at, len));
                }
            }
            if depth == 0 {
                dir = next.ok_or_else(bad)?
            }
        }
        break;
    }
    if maps.is_empty() {
        return invalid("No readable Xbox maps directory. Use a complete Xbox game ISO or an extracted .map file.");
    }
    Ok(maps)
}
pub fn disc(path: &Path) -> Result<Vec<String>> {
    crate::reject_links(path)?;
    Ok(iso_entries(&mut std::fs::File::open(path)?)?
        .into_keys()
        .collect())
}
fn load(source: &Source) -> Result<Vec<u8>> {
    use std::io::{Seek, SeekFrom};
    crate::reject_links(&source.path)?;
    let mut file = std::fs::File::open(&source.path)?;
    if !file.metadata()?.is_file() {
        return Err(bad());
    }
    let (offset, len) = if let Some(name) = &source.member {
        *iso_entries(&mut file)?.get(name).ok_or_else(bad)?
    } else {
        (
            0,
            usize::try_from(file.metadata()?.len()).map_err(|_| bad())?,
        )
    };
    if !(896..=MAX).contains(&len) {
        return Err(bad());
    }
    file.seek(SeekFrom::Start(offset))?;
    let mut bytes = vec![0; len];
    file.read_exact(&mut bytes)?;
    Ok(bytes)
}
pub fn inspect(source: Source) -> Result<Layout> {
    let bytes = load(&source)?;
    let sha = hash(&bytes);
    let (decoded, _) = unpack(bytes)?;
    parse(source, sha, &decoded)
}
pub fn save(source: Source, sha: &str, changes: &[Change], dest: &Path) -> Result<Layout> {
    if !dest
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("map"))
        || dest.try_exists()?
    {
        return invalid("Choose a new .map filename. Existing files cannot be replaced.");
    }
    let raw = load(&source)?;
    if hash(&raw) != sha {
        return invalid("The original map changed. Reopen it before saving a copy.");
    }
    let compressed = raw.get(892..896) == Some(b"toof") && Reader(&raw).u32(4)? == 13;
    let original = if compressed { raw.clone() } else { vec![] };
    let (mut decoded, chunks) = unpack(raw)?;
    let doc = parse(source.clone(), sha.to_string(), &decoded)?;
    let mut edits = vec![];
    let mut seen = std::collections::BTreeSet::new();
    for change in changes {
        let item = doc.objects.get(change.index).ok_or_else(bad)?;
        if item.pose.len() != change.pose.len() || !seen.insert(change.index) {
            return Err(bad());
        }
        for (i, &v) in change.pose.iter().enumerate() {
            if v == item.pose[i] {
                continue;
            }
            if i == 6 {
                if !doc
                    .palettes
                    .get(&item.kind)
                    .is_some_and(|options| options.iter().any(|(id, _)| *id as f32 == v))
                {
                    return invalid("Choose a compatible asset from this map.");
                }
                let slot = item.offset - 8;
                decoded[slot..slot + 2].copy_from_slice(&(v as u16).to_le_bytes());
                edits.extend(slot..slot + 2);
                continue;
            }
            if !v.is_finite()
                || v.abs()
                    > if i < 3 {
                        32768.0
                    } else {
                        std::f32::consts::TAU * 2.0
                    }
            {
                return invalid("Use finite world coordinates and angles within two rotations.");
            }
            let offset = item.offset + i * 4;
            decoded[offset..offset + 4].copy_from_slice(&v.to_le_bytes());
            edits.extend(offset..offset + 4);
        }
    }
    if edits.is_empty() {
        return invalid("Move or rotate a placement before saving a copy.");
    }
    let output = if chunks.is_empty() {
        decoded
    } else {
        let packed = repack(&decoded, &chunks, &edits, &original)?;
        drop(original);
        let (check, _) = unpack(packed.clone())?;
        if check[896..] != decoded[896..] {
            return invalid("Repacked map did not match the edited data. No file was saved.");
        }
        packed
    };
    let digest = hash(&output);
    crate::project::atomic_write_checked(
        dest,
        &output,
        false,
        Some(&crate::project::FileRevision::default()),
    )?;
    drop(output);
    let saved = inspect(Source {
        path: dest.to_owned(),
        member: None,
    })?;
    if saved.sha != digest
        || changes
            .iter()
            .any(|c| saved.objects.get(c.index).is_none_or(|o| o.pose != c.pose))
    {
        return invalid("The written map did not pass readback. Keep the original and inspect the separate copy.");
    }
    Ok(saved)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires locally installed retail maps"]
    fn installed_map_edits() {
        if let Ok(path) = std::env::var("SPARK_LAYOUT_DISC") {
            let maps = disc(Path::new(&path)).unwrap();
            assert!(maps.iter().any(|s| s.eq_ignore_ascii_case("lockout.map")
                || s.eq_ignore_ascii_case("bloodgulch.map")));
            println!("{} Xbox disc entries", maps.len());
            if let Some(name) = maps.iter().find(|s| s.eq_ignore_ascii_case("lockout.map")) {
                let mut errors = vec![];
                for entry in &maps {
                    if matches!(
                        entry.to_ascii_lowercase().as_str(),
                        "mainmenu.map" | "shared.map" | "single_player_shared.map"
                    ) {
                        continue;
                    }
                    match inspect(Source {
                        path: path.clone().into(),
                        member: Some(entry.clone()),
                    }) {
                        Ok(d) => println!(
                            "Xbox {entry} {} tags {} placements",
                            d.tags.len(),
                            d.objects.len()
                        ),
                        Err(e) => errors.push(format!("{entry} {e}")),
                    }
                }
                assert!(errors.is_empty(), "{errors:?}");
                let source = Source {
                    path: path.into(),
                    member: Some(name.clone()),
                };
                let layout = inspect(source.clone()).unwrap();
                let mut pose = layout.objects[0].pose.clone();
                pose[0] += 0.25;
                let out = tempfile::tempdir().unwrap();
                let revised = save(
                    source,
                    &layout.sha,
                    &[Change { index: 0, pose }],
                    &out.path().join("xbox.map"),
                )
                .unwrap();
                assert_eq!(revised.tags, layout.tags);
            }
        }
        if let Ok(roots) = std::env::var("SPARK_LAYOUT_ROOTS") {
            let mut errors = vec![];
            for root in roots.split('|') {
                for entry in std::fs::read_dir(root).unwrap() {
                    let path = entry.unwrap().path();
                    if !path.extension().is_some_and(|s| s == "map")
                        || matches!(
                            path.file_stem().and_then(|s| s.to_str()),
                            Some("shared" | "single_player_shared" | "mainmenu" | "ui")
                        )
                    {
                        continue;
                    }
                    match inspect(Source {
                        path: path.clone(),
                        member: None,
                    }) {
                        Ok(d) => println!(
                            "{} {} placements, {} palettes",
                            path.file_name().unwrap().to_string_lossy(),
                            d.objects.len(),
                            d.palettes.len()
                        ),
                        Err(e) => errors.push(format!("{} {e}", path.display())),
                    }
                }
            }
            assert!(errors.is_empty(), "{errors:?}");
        }
        let Ok(files) = std::env::var("SPARK_LAYOUT_MAPS") else {
            assert!(std::env::var_os("SPARK_LAYOUT_DISC").is_some());
            return;
        };
        let tmp = tempfile::tempdir().unwrap();
        for (i, p) in files.split('|').enumerate() {
            let source = Source {
                path: p.into(),
                member: None,
            };
            let doc = inspect(source.clone()).unwrap_or_else(|e| panic!("{p}: {e}"));
            println!(
                "{} {} tags={} objects={}",
                doc.game,
                doc.scenario,
                doc.tags.len(),
                doc.objects.len()
            );
            assert!(!doc.tags.is_empty());
            let dest = tmp.path().join(format!("edit{i}.map"));
            let changes: Vec<_> = doc
                .objects
                .iter()
                .enumerate()
                .filter(|(i, item)| {
                    *i < 5
                        || doc.objects[..*i]
                            .iter()
                            .all(|other| other.kind != item.kind)
                })
                .map(|(index, row)| {
                    let mut pose = row.pose.clone();
                    pose[0] += 0.25;
                    if pose.len() >= 4 {
                        pose[3] = 0.25;
                    }
                    if pose.len() == 7 {
                        let options = &doc.palettes[&row.kind];
                        if let Some((slot, _)) =
                            options.iter().find(|(slot, _)| *slot as f32 != pose[6])
                        {
                            pose[6] = *slot as f32;
                        }
                    }
                    Change { index, pose }
                })
                .collect();
            assert!(!changes.is_empty());
            let result = save(source.clone(), &doc.sha, &changes, &dest).unwrap();
            assert_ne!(result.sha, doc.sha);
            assert_eq!(doc.tags, result.tags);
            assert_eq!(doc.sha, crate::maps::hash_file(&source.path).unwrap());
            assert!(save(source, &doc.sha, &changes, &dest).is_err());
        }
    }
}
