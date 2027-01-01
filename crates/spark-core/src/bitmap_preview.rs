//! Strictly read-only, bounded authored-mip previews for native Halo bitmap
//! data. The source map is hashed as one immutable snapshot; no tag or pixel
//! byte is ever modified. A narrowly verified bitmaps.map resource range can
//! supply external raw pixels if its index proves exact provenance. Native CE
//! indexed bodies and Xbox swizzle/cubes have separate bounded decoders; other
//! external metadata, 3D and protected formats fail closed. Supported
//! MCC texture packs use the separate hash-pinned MCC reader in this module.
//! See docs/CONTINUATION_20_ENGINEERING.md and c20 H1 bitmap/map field guides.
use crate::{binary::Reader, invalid, maps::{self, MapHeader, MapInspection}, Result, SparkError};
use serde::{Deserialize, Serialize};
use std::{cell::OnceCell, collections::HashSet, fs::File, io::{Read, Seek, SeekFrom}, path::Path};
#[path="bitmap_alias.rs"] mod bitmap_alias;
use bitmap_alias::BitmapAliases;
#[path="bitmap_layout.rs"] mod bitmap_layout;
pub use bitmap_layout::{owned_bitmap_layout,BitmapLayoutImage,BitmapLayoutSequence,BitmapLayoutSprite,OwnedBitmapLayout};

const MAX_IMAGE_EDGE: u16 = 4096;
const MAX_IMAGE_PIXELS: u32 = 16_777_216;
const MAX_TOP_MIP_BYTES: usize = 16 * 1024 * 1024;
const MAX_IMAGES_PER_TAG: usize = 2048;
const MAX_BATCH_REQUESTS: usize = 24;
const MAX_BATCH_RAW_BYTES: usize = 16 * 1024 * 1024;
const MAX_BATCH_RGBA_BYTES:usize=64*1024*1024;
const HALO_BUMP_PALETTE_SHA256: &str = "b58960eb51a53850a9145e1f7e8c1123af23a47c6e18bf6f723a40323dad1517";

/// The Halo-only 256-entry BGRA table is read from the user's editing kit.
pub struct HaloBumpPalette([u8; 1024]);
impl HaloBumpPalette {
    pub fn read_guerilla(path: &Path) -> Result<Self> {
        crate::library::validate_local_input_path(path)?;
        crate::reject_links(path)?;
        let mut file = File::open(path)?;
        let metadata = file.metadata()?;
        if !metadata.is_file() || !(64..=256 * 1024 * 1024).contains(&metadata.len()) {
            return invalid("Invalid local Halo Guerilla file size");
        }
        let mut signature = [0; 2];
        file.read_exact(&mut signature)?;
        if &signature != b"MZ" { return invalid("Expected the local Halo Guerilla executable"); }
        // MCC HCEEK and classic HEK respectively. Offsets alone do not
        // identify the palette: confirm the exact Xbox Halo BGRA fingerprint.
        for offset in [0x3b7ff0, 0x5b9a80] {
            let mut table = [0; 1024];
            if offset + table.len() as u64 > metadata.len() { continue; }
            file.seek(SeekFrom::Start(offset))?;
            file.read_exact(&mut table)?;
            use sha2::{Digest, Sha256};
            if crate::hex_bytes(Sha256::digest(table)) == HALO_BUMP_PALETTE_SHA256 {
                return Ok(Self(table));
            }
        }
        invalid("The local Halo Guerilla executable has no recognized Halo P8 bump palette")
    }
    fn expand_bgra(&self, indices: &[u8]) -> Vec<u8> {
        let mut pixels = Vec::with_capacity(indices.len() * 4);
        for &index in indices {
            let offset = usize::from(index) * 4;
            pixels.extend_from_slice(&self.0[offset..offset + 4]);
        }
        pixels
    }
}
fn check_chain_pixel_budget(width:usize,height:usize,spent:usize)->Result<()>{
    let bytes=width.checked_mul(height).and_then(|n|n.checked_mul(4)).and_then(|n|n.checked_add(spent)).ok_or_else(||SparkError::Invalid("Original chain pixel size overflow".into()))?;
    if bytes>MAX_BATCH_RGBA_BYTES{return invalid("Combined original mip pixels exceed 64 MiB");}Ok(())
}

/// Keep reader reasons, without exposing OS errors or host paths to a report.
fn bitmap_failure(error: &SparkError) -> (&'static str, String) {
    let SparkError::Invalid(reason) = error else {
        return ("resource-unavailable", "The selected file could not be read; check that it is still available".into());
    };
    if reason.contains("Symbolic links") || reason.contains("Reparse points") {
        return ("verification-failed", "Resource links or junctions are unsupported; select the original regular file".into());
    }
    let code = if reason.contains("pinned bitmaps.map") || reason.contains("Choose and hash") {
        "missing-resource"
    } else if reason.contains("P8 bump preview needs") { "missing-bump-palette"
    } else if reason.contains("pixel format") { "unsupported-format"
    } else if reason.contains("Swizzled") || reason.contains("dimensionality") || reason.contains("2D single") || reason.contains("external metadata") || reason.contains("tag-body provenance") {
        "unsupported-layout"
    } else if reason.contains("limit") || reason.contains("exceed") { "budget-exceeded"
    } else if reason.contains("exact bitmap") || reason.contains("Pixel range") || reason.contains("Multiple shared-resource") {
        "resource-mismatch"
    } else { "verification-failed" };
    (code, reason.chars().take(200).collect())
}
/// MCC top mips use the exact map-imeta entry and one identical pack entry.
/// Pack dimensions/encoding are authoritative; stock bitmap tag metadata can differ.
pub fn preview_mcc_bitmap_batch(path:&Path,expected:&str,inspection:&MapInspection,requests:&[OwnedBitmapRequest],directory:&Path,hashes:&std::collections::BTreeMap<String,String>)->Result<OwnedBitmapBatch>{
    preview_mcc_bitmap_batch_inner(path,expected,inspection,requests,directory,hashes,false)
}
pub fn preview_mcc_bitmap_chains(path:&Path,expected:&str,inspection:&MapInspection,requests:&[OwnedBitmapRequest],directory:&Path,hashes:&std::collections::BTreeMap<String,String>)->Result<OwnedBitmapBatch>{
    preview_mcc_bitmap_batch_inner(path,expected,inspection,requests,directory,hashes,true)
}
fn preview_mcc_bitmap_batch_inner(path:&Path,expected:&str,inspection:&MapInspection,requests:&[OwnedBitmapRequest],directory:&Path,hashes:&std::collections::BTreeMap<String,String>,include_mips:bool)->Result<OwnedBitmapBatch>{
    if include_mips&&requests.iter().any(|r|r.mip_level!=0){return invalid("Whole original chains require base image requests");}
    if requests.is_empty()||requests.len()>MAX_BATCH_REQUESTS{return invalid("MCC preview requires 1 to 24 bitmap requests");}
    let(header,bytes,actual)=maps::read_cache_snapshot_shared(path)?;if header.version!=13||actual!=expected||actual!=inspection.sha256{return invalid("MCC bitmap source snapshot changed");}
    let mut bundle:Option<crate::mcc_textures::TextureBundle>=None;
    let mut shared:Option<(File,crate::resource_map::ResourceIndex,String)>=None;
    let r=Reader(&bytes);let start=header.tag_offset as usize;let end=start+header.tag_size as usize;let base=r.u32(start)?.checked_sub(40).ok_or_else(||SparkError::Invalid("Invalid MCC tag base".into()))?;
    let mut seen=HashSet::new();let mut spent=0;let mut decoded_spent=0;let mut items=vec![];let mut mip_items=vec![];
    let mut pending=requests.to_vec();let mut cursor=0;
    while cursor<pending.len(){let request=pending[cursor];let extra=cursor>=requests.len();cursor+=1;if request.image_index>=MAX_IMAGES_PER_TAG||request.mip_level>16||!seen.insert((request.bitmap_tag_id,request.image_index,request.mip_level)){return invalid("MCC bitmap requests must be unique and bounded");}
        let attempt=(||->Result<OwnedBitmapPreview>{let tag=inspection.tags.iter().find(|t|t.id==request.bitmap_tag_id&&t.class=="bitm"&&!t.external).ok_or_else(||SparkError::Invalid("MCC bitmap tag identity is unavailable".into()))?;
            let at=tag.data_offset.ok_or_else(||SparkError::Invalid("MCC bitmap body unavailable".into()))?;if at<start||at.checked_add(108).is_none_or(|e|e>end){return invalid("MCC bitmap body escapes source tag region");}let count=r.u32(at+96)? as usize;if count>MAX_IMAGES_PER_TAG||request.image_index>=count{return invalid("MCC bitmap image index exceeds source collection");}
            let pointer=r.u32(at+100)?.checked_sub(base).ok_or_else(||SparkError::Invalid("Invalid MCC bitmap collection pointer".into()))? as usize;let table=start+pointer;if table.checked_add(count*48).is_none_or(|e|e>end){return invalid("MCC bitmap collection escapes its source region");}
            if r.u16(table+request.image_index*48+14)?&0x100==0 {
                let original=read_top_mip_metadata(&bytes,&header,at,request.image_index)?;let(meta,span)=select_mip(&original,request.mip_level)?;if include_mips{check_chain_pixel_budget(meta.width as usize,meta.height as usize,decoded_spent)?;}if spent+meta.size>MAX_BATCH_RAW_BYTES{return invalid("MCC bitmap batch exceeds 16 MiB");}if original.raw_offset<2048{return invalid("Bitmap offset overlaps the protected cache header");}Reader(&bytes).bytes(original.raw_offset,original.declared_size)?;let pixels=linear_top_mip(&meta,Reader(&bytes).bytes(meta.raw_offset,meta.size)?)?;spent+=meta.size;
                return Ok(OwnedBitmapPreview{bitmap_tag_id:tag.id,image_index:request.image_index,mip_level:request.mip_level,mip_levels:span.levels,native_mipmaps:Some(original.mipmaps),image_count:meta.image_count,shared_native_bitmap_path:None,width:meta.width,height:meta.height,format:meta.format.into(),source_sha256:actual.clone(),dds_base64:base64(&dds_top_mip(meta.width,meta.height,meta.format,&pixels)?),source_kind:"internal-cache".into(),resource_sha256:None});
            }
            let key=crate::mcc_textures::texture_key(&tag.path,request.image_index)?;
            if inspection.tags.iter().filter(|t|t.class=="bitm"&&t.id!=tag.id).any(|t|crate::mcc_textures::texture_key(&t.path,request.image_index).ok().as_deref()==Some(&key)){return invalid("MCC canonical bitmap key has a source tag collision");}
            if bundle.is_none(){bundle=Some(crate::mcc_textures::TextureBundle::open(directory,hashes,&header.name)?);}
            let bundle=bundle.as_mut().ok_or_else(||SparkError::Invalid("MCC texture bundle unavailable".into()))?;
            if bundle.contains_key(&key)? {
                let mip=bundle.mip(&key,request.mip_level)?;if include_mips{check_chain_pixel_budget(mip.width as usize,mip.height as usize,decoded_spent)?;}let next=spent+mip.pixels.len();if next>MAX_BATCH_RAW_BYTES{return invalid("MCC bitmap batch exceeds 16 MiB");}spent=next;
                let native_mipmaps=read_top_mip_metadata(&bytes,&header,at,request.image_index).ok()
                    .and_then(|original|mcc_pack_native_mipmaps(&original,&mip));
                return Ok(OwnedBitmapPreview{bitmap_tag_id:tag.id,image_index:request.image_index,mip_level:request.mip_level,mip_levels:mip.mip_levels,native_mipmaps,image_count:count,shared_native_bitmap_path:None,width:mip.width,height:mip.height,format:mip.format.into(),source_sha256:actual.clone(),dds_base64:base64(&dds_top_mip(mip.width,mip.height,mip.format,&mip.pixels)?),source_kind:"verified-resource".into(),resource_sha256:Some(bundle.sha256.clone())});
            }
            let hash=hashes.get("mcc-shared-bitmaps.map").ok_or_else(||SparkError::Invalid("Exact MCC texture key is missing; reconnect Halo Textures to verify MCC's shared bitmaps.map".into()))?;
            if shared.is_none() {
                let path=crate::mcc_textures::shared_bitmaps_path(directory).ok_or_else(||SparkError::Invalid("MCC shared bitmap location is unavailable".into()))?;
                let (file,index)=crate::resource_map::open_verified(&path,hash)?;
                shared=Some((file,index,hash.clone()));
            }
            let original=read_top_mip_metadata(&bytes,&header,at,request.image_index)?;let(meta,span)=select_mip(&original,request.mip_level)?;
            if include_mips{check_chain_pixel_budget(meta.width as usize,meta.height as usize,decoded_spent)?;}
            if spent+meta.size>MAX_BATCH_RAW_BYTES{return invalid("MCC bitmap batch exceeds 16 MiB");}
            let (file,index,_)=shared.as_mut().ok_or_else(||SparkError::Invalid("MCC shared bitmaps unavailable".into()))?;
            let pixels=crate::resource_map::read_external_mip_from_verified(file,index,&tag.path,original.raw_offset as u64,original.declared_size as u64,original.size,span.offset,span.size,13,request.image_index)?;
            spent+=pixels.len();
            Ok(OwnedBitmapPreview{bitmap_tag_id:tag.id,image_index:request.image_index,mip_level:request.mip_level,mip_levels:span.levels,native_mipmaps:Some(original.mipmaps),image_count:meta.image_count,shared_native_bitmap_path:None,width:meta.width,height:meta.height,format:meta.format.into(),source_sha256:actual.clone(),dds_base64:base64(&dds_top_mip(meta.width,meta.height,meta.format,&pixels)?),source_kind:"verified-resource".into(),resource_sha256:Some(bundle.sha256.clone())})
        })();
        if include_mips{if let Ok(preview)=&attempt{decoded_spent+=usize::from(preview.width)*usize::from(preview.height)*4;if !extra{enqueue_original_mips(&request,preview,&mut pending)?;}}}
        let(preview,error,error_code)=match attempt{Ok(p)=>(Some(p),None,None),Err(e)=>{let(code,reason)=bitmap_failure(&e);(None,Some(reason),Some(code.into()))}};let item=OwnedBitmapBatchItem{bitmap_tag_id:request.bitmap_tag_id,image_index:request.image_index,mip_level:request.mip_level,preview,error,error_code};if extra{mip_items.push(item)}else{items.push(item)};
    }
    if let Some((file,_,hash))=&mut shared { crate::resource_map::verify_open_handle_hash(file,hash)?; }
    Ok(OwnedBitmapBatch{source_sha256:actual,resource_sha256:bundle.map(|b|b.sha256),items,mip_items})
}

/// Self-contained H1A builds have embedded images and need no installed pack.
pub fn mcc_uses_external_bitmaps(path:&Path,expected:&str,inspection:&MapInspection)->Result<bool>{
    let(header,bytes,hash)=maps::read_cache_snapshot_shared(path)?;
    if header.version!=13||hash!=expected||hash!=inspection.sha256{return invalid("MCC bitmap source snapshot changed");}
    let region=TagRegion::from_header(&bytes,&header)?;let r=Reader(&bytes);
    for tag in inspection.tags.iter().filter(|t|t.class=="bitm"){
        if tag.external{return Ok(true);}
        let at=tag.data_offset.ok_or_else(||SparkError::Invalid("MCC bitmap body unavailable".into()))?;region.contains(at,108)?;
        let count=r.u32(at+96)? as usize;if count>MAX_IMAGES_PER_TAG{return invalid("MCC bitmap collection exceeds its limit");}
        if count==0{continue;}let table=region.pointer(r.u32(at+100)?,count*48)?;
        for n in 0..count{if r.u16(table+n*48+14)?&0x100!=0{return Ok(true);}}
    }Ok(false)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnedBitmapPreview {
    pub bitmap_tag_id: u32,
    pub image_index: usize,
    /// Classic native mip count below the base, including Xbox padded tails.
    /// MCC supplies this only from a matching native tag, never its pack count.
    #[serde(default,skip_serializing_if="Option::is_none")] pub native_mipmaps: Option<u16>,
    #[serde(default)] pub mip_level: usize,
    /// Usable authored levels including level zero; never generated display mips.
    #[serde(default="single_image")] pub mip_levels: usize,
    #[serde(default="single_image")] pub image_count: usize,
    #[serde(default,skip_serializing_if="Option::is_none")] pub shared_native_bitmap_path: Option<String>,
    pub width: u16,
    pub height: u16,
    pub format: String,
    /// The currently inspected source-cache SHA256; never a path or cache bytes.
    pub source_sha256: String,
    /// Exact selected authored-mipmap pixels framed in a standard 128-byte DDS header.
    /// No original tag or map data is included outside this selected mipmap.
    pub dds_base64: String,
    /// One of internal-cache or verified-resource; never an inferred resource.
    pub source_kind: String,
    /// Present only after a SHA-256-pinned resource-map read.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resource_sha256: Option<String>,
}

fn single_image()->usize{1}

/// A deliberately small list of exact bitmap ID/image-index pairs, never
/// shader path fragments, arbitrary file paths, or inferred map resources.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnedBitmapRequest {
    pub bitmap_tag_id: u32,
    pub image_index: usize,
    #[serde(default)] pub mip_level: usize,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all="camelCase")]
pub struct CompatibleBitmapTarget {
    pub source_bitmap_tag_id: u32,
    pub bitmap_tag_id: u32,
    pub image_index: usize,
    pub width:u16,
    pub height:u16,
    pub format:String,
}

/// Viewer-only substitutions, never extraction/build resources. Embedded
/// source pixels always win. Match exact unique native paths and flat image
/// layouts before allowing an independently pinned runtime's actual pixels.
pub fn compatible_runtime_targets(
    source_path:&Path, source:&MapInspection,
    runtime_path:&Path, runtime:&MapInspection,
    requests:&[OwnedBitmapRequest],
) -> Result<Vec<CompatibleBitmapTarget>> {
    if requests.is_empty() || requests.len()>MAX_BATCH_REQUESTS {return invalid("Compatibility preview requires 1 to 24 images");}
    if requests.iter().any(|r|r.mip_level!=0) {return invalid("Cross-runtime substitutions currently verify only original top mips");}
    let (a,bytes,hash)=maps::read_cache_snapshot_shared(source_path)?;
    let (b,target_bytes,target_hash)=maps::read_cache_snapshot_shared(runtime_path)?;
    if hash!=source.sha256 || target_hash!=runtime.sha256 {return invalid("Compatibility source snapshot changed");}
    if !matches!(a.version,6|7|609) || !matches!(b.version,6|7|609|13) || a.extended || a.compressed || b.extended || b.compressed {
        return invalid("Compatible runtime previews require reviewed classic sources and native PC-family image layouts");
    }
    let normalize=|p:&str|p.replace('\\',"/").to_lowercase();
    let mut seen=HashSet::new();let mut result=vec![];
    for request in requests {
        if !seen.insert((request.bitmap_tag_id,request.image_index)) || request.image_index>=MAX_IMAGES_PER_TAG {return invalid("Compatibility requests must be unique and bounded");}
        let Some(tag)=source.tags.iter().find(|t|t.id==request.bitmap_tag_id&&t.class=="bitm"&&!t.external) else {continue};
        let Some(offset)=tag.data_offset else {continue};
        let Ok(meta)=read_top_mip_metadata(&bytes,&a,offset,request.image_index) else {continue};
        if !meta.external {continue;}
        let key=normalize(&tag.path);
        if source.tags.iter().filter(|t|t.class=="bitm"&&normalize(&t.path)==key).count()!=1 {continue;}
        let matches:Vec<_>=runtime.tags.iter().filter(|t|t.class=="bitm"&&!t.external&&normalize(&t.path)==key).collect();
        if matches.len()!=1 {continue;}
        let target=matches[0];let Some(offset)=target.data_offset else {continue};
        let Ok(other)=read_top_mip_metadata(&target_bytes,&b,offset,request.image_index) else {continue};
        if (meta.width,meta.height,meta.format,meta.image_count)!=(other.width,other.height,other.format,other.image_count) {continue;}
        result.push(CompatibleBitmapTarget{source_bitmap_tag_id:tag.id,bitmap_tag_id:target.id,image_index:request.image_index,width:meta.width,height:meta.height,format:meta.format.into()});
    }
    Ok(result)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnedBitmapBatchItem {
    pub bitmap_tag_id: u32,
    pub image_index: usize,
    #[serde(default)] pub mip_level: usize,
    pub preview: Option<OwnedBitmapPreview>,
    pub error: Option<String>,
    /// Stable category for friendly summaries; the exact bounded reason is retained.
    pub error_code: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnedBitmapBatch {
    pub source_sha256: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resource_sha256: Option<String>,
    pub items: Vec<OwnedBitmapBatchItem>,
    /// Original lower levels, only for an explicitly requested bounded chain.
    #[serde(default,skip_serializing_if="Vec::is_empty")]
    pub mip_items: Vec<OwnedBitmapBatchItem>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BitmapResourceCompatibility {
    pub cache_generation: u32,
    pub resource_sha256: String,
    pub verified_images: usize,
    pub missing_or_mismatched_images: usize,
    pub unsupported_images: usize,
    pub internal_images: usize,
    /// Subset of verified_images, proved through a complete identical native
    /// image array in this same source map, never through a filename guess.
    #[serde(default)] pub shared_native_images: usize,
    #[serde(default)] pub cubemap_images: usize,
    #[serde(default)] pub volume_images: usize,
}

/// A resource has no embedded game-version number. Compatibility is proven
/// per image by the source's generation-specific index key AND exact byte span.
/// No pixels are read or retained while inspecting a resource candidate.
pub fn verify_resource_for_source(path: &Path, expected_sha256: &str, inspection: &MapInspection,
    resource: &Path, resource_sha256: &str) -> Result<BitmapResourceCompatibility> {
    let (header, bytes, hash) = maps::read_cache_snapshot_shared(path)?;
    if hash != expected_sha256 || hash != inspection.sha256 || !matches!(header.version,6|7|609) {
        return invalid("Source changed or uses a resource generation outside the classic bitmap reader");
    }
    let (mut file,index) = crate::resource_map::open_verified(resource,resource_sha256)?;
    let mut report = BitmapResourceCompatibility {cache_generation:header.version,
        resource_sha256:resource_sha256.into(),verified_images:0,missing_or_mismatched_images:0,
        unsupported_images:0,internal_images:0,shared_native_images:0,cubemap_images:0,volume_images:0};
    let mut checked = 0;
    let region = TagRegion::from_header(&bytes,&header)?;
    let mut aliases=BitmapAliases::default();
    let mut metadata_bytes=0usize;
    for tag in inspection.tags.iter().filter(|t| t.class == "bitm") {
        if tag.external {
            let body=match ce_indexed_body(&bytes,&header,tag,&mut file,&index,&mut metadata_bytes){Ok(body)=>body,Err(_)=>{report.missing_or_mismatched_images+=1;continue;}};
            let count=Reader(&body).u32(96)? as usize;
            if count==0||count>MAX_IMAGES_PER_TAG{report.unsupported_images+=1;continue;}
            checked+=count;if checked>16_384{return invalid("Bitmap resource verification exceeds the image-count limit");}
            for image in 0..count {
                let meta=ce_image_metadata_layout(&body,&header,image,None);
                match meta {
                    Ok(m)=>{
                        let required=m.size*if m.kind==2{6}else{1};
                        if crate::resource_map::prove_external_image_range(&index,&tag.path,m.raw_offset as u64,m.declared_size as u64,required,609,image).is_ok(){report.verified_images+=1;if m.kind==2{report.cubemap_images+=1;}if m.kind==1{report.volume_images+=1;}}
                        else{report.missing_or_mismatched_images+=1;}
                    },
                    Err(_)=>report.unsupported_images+=1,
                }
            }
            continue;
        }
        let Some(at) = tag.data_offset else {continue};
        if region.contains(at,108).is_err() {report.unsupported_images+=1;continue;}
        let count = Reader(&bytes).u32(at+0x60)? as usize;
        if count>MAX_IMAGES_PER_TAG {report.unsupported_images+=1;continue;}
        checked+=count;
        if checked>16_384 {return invalid("Bitmap resource verification exceeds the image-count limit");}
        for image_index in 0..count {
            match read_image_metadata_layout(&bytes,&header,at,image_index,None,region) {
                Ok(mut m) if m.external => {
                    if m.kind==2 { m.size*=6; }
                    if let Ok(path)=aliases.resolve(&bytes,&header,inspection,&index,tag,image_index,&m){
                        report.verified_images+=1;
                        if m.kind==2{report.cubemap_images+=1;}if m.kind==1{report.volume_images+=1;}
                        if path!=tag.path{report.shared_native_images+=1;}
                    }else{report.missing_or_mismatched_images+=1;}
                },
                Ok(_) => report.internal_images+=1,
                Err(_) => {
                    report.unsupported_images+=1;
                    if let Ok(table)=region.pointer(Reader(&bytes).u32(at+0x64)?,count*48){
                        match Reader(&bytes).u16(table+image_index*48+10)?{
                            1=>report.volume_images+=1,2=>report.cubemap_images+=1,_=>{},
                        }
                    }
                },
            }
        }
    }
    crate::resource_map::verify_open_handle_hash(&mut file,resource_sha256)?;
    if report.verified_images == 0 {
        return invalid("This resource file proves no external image ranges for the selected map. Choose that map's original bitmaps.map; self-contained maps do not need it");
    }
    Ok(report)
}

#[derive(Clone, Copy)]
struct TagRegion {
    start: usize,
    end: usize,
    memory_address: u32,
}
impl TagRegion {
    fn from_header(bytes: &[u8], h: &MapHeader) -> Result<Self> {
        let start = h.tag_offset as usize;
        let end = start.checked_add(h.tag_size as usize)
            .ok_or_else(|| SparkError::Invalid("Bitmap tag region length overflow".into()))?;
        Reader(bytes).bytes(start, h.tag_size as usize)?;
        let memory_address = match h.version {
            5 => 0x803a_6000,
            6 => 0x4bf1_0000,
            7 | 609 => 0x4044_0000,
            13 => Reader(bytes).u32(start)?.checked_sub(40).ok_or_else(||SparkError::Invalid("Invalid MCC bitmap tag base".into()))?,
            _ => return invalid("Automatic bitmap previews support only classic Demo/PC/CE caches"),
        };
        Ok(Self { start, end, memory_address })
    }
    fn pointer(&self, value: u32, length: usize) -> Result<usize> {
        let offset = value.checked_sub(self.memory_address).ok_or_else(||
            SparkError::Invalid("Bitmap pointer is before tag-region base".into()))? as usize;
        let at = self.start.checked_add(offset).ok_or_else(||
            SparkError::Invalid("Bitmap pointer overflow".into()))?;
        if at.checked_add(length).is_none_or(|end| end > self.end) {
            return invalid("Bitmap pointer escapes original bounded tag region");
        }
        Ok(at)
    }
    fn contains(&self, at: usize, length: usize) -> Result<()> {
        if at < self.start || at.checked_add(length).is_none_or(|end| end > self.end) {
            return invalid("Bitmap tag data escapes original bounded tag region");
        }
        Ok(())
    }
}

#[derive(Clone, Copy)]
struct TopMipMetadata {
    image_count: usize,
    kind: u16,
    width: u16,
    height: u16,
    format: &'static str,
    size: usize,
    raw_offset: usize,
    declared_size: usize,
    external: bool,
    swizzled: bool,
    texel_stride: usize,
    mipmaps: u16,
    xbox: bool,
}
/// A pack count includes its base; it is never the native sampler count.
/// Only matching native 2D dimensions/encoding can supply that separate count.
/// A bad optional native record must not discard a valid packed preview.
fn mcc_pack_native_mipmaps(original:&TopMipMetadata,packed:&crate::mcc_textures::TopMip)->Option<u16>{
    (original.kind==0&&!original.swizzled&&original.width==packed.base_width&&original.height==packed.base_height&&
        original.format==packed.format&&packed.mip_levels>0&&packed.mip_levels<=usize::from(original.mipmaps)+1)
        .then_some(original.mipmaps)
}
/// Bounded offsets inside one native 2D image, not a texture resampler.
/// Classic counts exclude the base; callers normalize the count before entry.
/// Xbox compressed sub-block levels are padding, unlike PC's valid tiny mips.
pub(crate) struct BitmapMipSpan {
    pub width: u16,
    pub height: u16,
    pub offset: usize,
    pub size: usize,
    pub levels: usize,
}
pub(crate) fn flat_mip_span(width:u16,height:u16,compressed:bool,stride:usize,
    levels:usize,level:usize,declared_size:usize,xbox:bool)->Result<BitmapMipSpan>{
    if width==0||height==0||width>MAX_IMAGE_EDGE||height>MAX_IMAGE_EDGE||
        !(1..=17).contains(&levels)||level>=levels||![1,2,4,8,16].contains(&stride){
        return invalid("Invalid native bitmap mip selection");
    }
    let(mut w,mut h,mut offset,mut usable)=(width,height,0usize,0usize);
    let mut selected=None;
    for n in 0..levels {
        if xbox&&compressed&&(w<4||h<4)&&n>0 {break;}
        let size=if compressed {usize::from(w).div_ceil(4)*usize::from(h).div_ceil(4)*stride}
            else {usize::from(w)*usize::from(h)*stride};
        let end=offset.checked_add(size).ok_or_else(||SparkError::Invalid("Bitmap mip span overflow".into()))?;
        if size>MAX_TOP_MIP_BYTES||end>declared_size {return invalid("Authored bitmap mip chain exceeds its declared image span");}
        if n==level {selected=Some((w,h,offset,size));}
        usable+=1;offset=end;
        if w==1&&h==1 {
            if n+1<levels {return invalid("Bitmap mip count exceeds its image dimensions");}
        }
        w=(w/2).max(1);h=(h/2).max(1);
    }
    let (width,height,offset,size)=selected.ok_or_else(||SparkError::Invalid("Selected Xbox compressed mip is padding, not authored image data".into()))?;
    Ok(BitmapMipSpan{width,height,offset,size,levels:usable})
}
fn select_mip(meta:&TopMipMetadata,level:usize)->Result<(TopMipMetadata,BitmapMipSpan)>{
    if meta.kind!=0 {return invalid("Authored mip selection requires a 2D single-slice image");}
    let span=flat_mip_span(meta.width,meta.height,matches!(meta.format,"DXT1"|"DXT3"|"DXT5"),
        meta.texel_stride,usize::from(meta.mipmaps)+1,level,meta.declared_size,meta.xbox)?;
    let mut selected=*meta;
    selected.width=span.width;selected.height=span.height;selected.size=span.size;
    selected.raw_offset=meta.raw_offset.checked_add(span.offset).ok_or_else(||SparkError::Invalid("Bitmap mip offset overflow".into()))?;
    Ok((selected,span))
}
fn read_top_mip_metadata(bytes: &[u8], header: &MapHeader, tag_data: usize, index: usize) -> Result<TopMipMetadata> {
    read_image_metadata(bytes,header,tag_data,index,false)
}
/// Newly baked lightmaps must have their own readable page in the output
/// cache. Preview fallbacks and external packs do not prove a successful bake.
pub(crate) fn validate_baked_page(bytes: &[u8], header: &MapHeader, tag_data: usize, page: usize) -> Result<()> {
    let meta = read_top_mip_metadata(bytes, header, tag_data, page)?;
    if meta.external || meta.raw_offset < 2048 {
        return invalid("The baked bitmap page has no embedded pixel payload");
    }
    select_mip(&meta, usize::from(meta.mipmaps))?;
    Reader(bytes).bytes(meta.raw_offset, meta.declared_size)?;
    Ok(())
}

pub(crate) fn validate_scenery_art(bytes:&[u8],header:&MapHeader,tag_data:usize,dds:&[u8;128],expected:&str)->Result<serde_json::Value> {
    use sha2::{Digest,Sha256};
    let meta=read_top_mip_metadata(bytes,header,tag_data,0)?;
    if meta.external || meta.raw_offset<2048 {
        return invalid("The compiled scenery needs an embedded texture");
    }
    let word=|offset:usize|u32::from_le_bytes(dds[offset..offset+4].try_into().unwrap());
    let format_matches=match meta.format {
        "BGRX8"=>word(80)==0x40 && word(84)==0,
        "BGRA8"=>word(80)==0x41 && word(84)==0,
        "DXT1"|"DXT3"|"DXT5"=>word(80)==4 && meta.format.as_bytes()==&dds[84..88],
        _=>false,
    };
    if meta.image_count!=1 || meta.swizzled || u32::from(meta.width)!=word(16) ||
        u32::from(meta.height)!=word(12) || u32::from(meta.mipmaps)+1!=word(28).max(1) ||
        !format_matches {
        return invalid("The compiled scenery texture changed size, format or mip count. The map was rejected.");
    }
    let (_,last)=select_mip(&meta,usize::from(meta.mipmaps))?;
    let pixels=Reader(bytes).bytes(meta.raw_offset,last.offset+last.size)?;
    let digest=crate::hex_bytes(Sha256::digest(pixels));
    if digest!=expected {
        return invalid("The compiled scenery texture or its mip levels changed. The map was rejected.");
    }
    Ok(serde_json::json!({"width":meta.width,"height":meta.height,"format":meta.format,
        "levels":last.levels,"pixelBytes":pixels.len(),"payloadSha256":digest}))
}

pub(crate) fn validate_shader_bitmap(bytes: &[u8], header: &MapHeader, tag_data: usize) -> Result<()> {
    read_image_metadata(bytes, header, tag_data, 0, false).map(|_| ())
}

fn read_image_metadata(bytes: &[u8], header: &MapHeader, tag_data: usize, index: usize, cube:bool) -> Result<TopMipMetadata> {
    let region = TagRegion::from_header(bytes, header)?;
    read_image_metadata_in_region(bytes,header,tag_data,index,cube,region)
}
fn read_image_metadata_in_region(bytes:&[u8],header:&MapHeader,tag_data:usize,index:usize,cube:bool,region:TagRegion)->Result<TopMipMetadata>{
    read_image_metadata_layout(bytes,header,tag_data,index,Some(if cube{2}else{0}),region)
}
// Admission validates native dimensions and complete raw spans independently
// of the viewport's 2D/cube decoders. None admits supported native 3D layouts;
// it does not create a 3D preview or relax any resource-slot/path/hash bounds.
fn read_image_metadata_layout(bytes:&[u8],header:&MapHeader,tag_data:usize,index:usize,expected_kind:Option<u16>,region:TagRegion)->Result<TopMipMetadata>{
    let r = Reader(bytes);
    region.contains(tag_data, 108)?;
    // In classic cache tag data, the 48-byte bitmap_data block is referenced
    // by the reflexive at bitm_body+0x60. All pointers are tag-memory pointers.
    let count = r.u32(tag_data + 0x60)? as usize;
    if count == 0 || count > MAX_IMAGES_PER_TAG || index >= count {
        return invalid("Bitmap image index or image count is outside the supported bounds");
    }
    let table_length = count.checked_mul(48).ok_or_else(||
        SparkError::Invalid("Bitmap array byte count overflow".into()))?;
    let table = region.pointer(r.u32(tag_data + 0x64)?, table_length)?;
    let image = table + index * 48;
    if r.fourcc(image)? != "bitm" { return invalid("Bitmap data record has invalid class signature"); }
    let width = r.u16(image + 4)?;
    let height = r.u16(image + 6)?;
    let depth = r.u16(image + 8)?;
    let kind = r.u16(image + 10)?;
    let encoding = r.u16(image + 12)?;
    let flags = r.u16(image + 14)?;
    if width == 0 || height == 0 || width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE ||
        u32::from(width) * u32::from(height) > MAX_IMAGE_PIXELS {
        return invalid("Bitmap preview dimensions are invalid or exceed the 16-Mpixel limit");
    }
    if kind>2 || expected_kind.is_some_and(|expected|kind!=expected) || depth==0 ||
        depth>MAX_IMAGE_EDGE || (kind!=1 && depth!=1) ||
        u64::from(width)*u64::from(height)*u64::from(depth)>u64::from(MAX_IMAGE_PIXELS) {
        return invalid("Bitmap image dimensionality is invalid or differs from the requested preview");
    }
    if kind==2 && (width!=height || width>1024) {return invalid("Reflection cubes must be square and no larger than 1024 pixels per face");}
    let swizzled = flags & 0x8 != 0;
    if swizzled && header.version != 5 { return invalid("Swizzled pixels require the Xbox bitmap layout"); }
    let (format,block,stride)=pixel_encoding(encoding,kind==0 && (matches!(header.version,6|7|609) || header.version==5 && matches!(header.build.as_str(),"01.10.12.2276"|"01.01.14.2342")))?;
    let size = if block {
        usize::from(width).div_ceil(4).checked_mul(usize::from(height).div_ceil(4))
            .and_then(|v| v.checked_mul(stride))
    } else {
        usize::from(width).checked_mul(usize::from(height))
            .and_then(|v| v.checked_mul(stride))
    }.and_then(|size|size.checked_mul(usize::from(depth))).ok_or_else(|| SparkError::Invalid("Bitmap decoded size overflow".into()))?;
    if size > MAX_TOP_MIP_BYTES { return invalid("Bitmap top mipmap is larger than the preview limit"); }
    if swizzled && (block || !width.is_power_of_two() || !height.is_power_of_two()) {
        return invalid("Xbox swizzle flags conflict with the bitmap format or dimensions");
    }
    let mipmaps=r.u16(image+20)?;
    if mipmaps>16 {return invalid("Bitmap mipmap count exceeds supported bounds");}
    // H1 classic bitmap_data stores a nonmagic (file-relative) offset for raw
    // pixel data. It is *not* a loaded tag pointer and must not be unmapped.
    let raw_offset = r.u32(image + 24)? as usize;
    let declared_size = r.u32(image + 28)? as usize;
    if declared_size < size { return invalid("Bitmap raw pixel metadata is shorter than the top mipmap"); }
    Ok(TopMipMetadata { image_count:count, kind, width, height, format, size, raw_offset, declared_size, external: flags & 0x100 != 0,swizzled,texel_stride:stride,mipmaps,xbox:header.version==5 })
}

fn ce_indexed_body(bytes:&[u8],header:&MapHeader,tag:&crate::maps::Tag,
    file:&mut File,resources:&crate::resource_map::ResourceIndex,spent:&mut usize)->Result<Vec<u8>> {
    if header.version!=609 || header.compressed || header.extended || !tag.external || tag.class!="bitm" {
        return invalid("Indexed bitmap tag bodies require the native nonextended CE layout");
    }
    let region=TagRegion::from_header(bytes,header)?;let r=Reader(bytes);let start=header.tag_offset as usize;
    if r.u32(start+36)?!=0x74616773 {return invalid("CE native tag-index signature changed");}
    let count=r.u32(start+12)? as usize;
    if count==0 || count>65_535 || tag.index>=count {return invalid("CE bitmap native tag slot is outside the source index");}
    let table=region.pointer(r.u32(start)?,count*32)?;let at=table+tag.index*32;
    if r.fourcc(at)?!="bitm" || r.u32(at+12)?!=tag.id || r.u32(at+24)?!=1 {return invalid("CE bitmap native tag identity or external flag changed");}
    let name=region.pointer(r.u32(at+16)?,1)?;
    if r.string(name,(region.end-name).min(1024))?!=tag.path {return invalid("CE bitmap native tag path changed");}
    crate::resource_map::read_indexed_bitmap_metadata(file,resources,&tag.path,r.u32(at+20)?,spent)
}
fn ce_image_metadata(body:&[u8],header:&MapHeader,image:usize,cube:bool)->Result<TopMipMetadata>{
    ce_image_metadata_layout(body,header,image,Some(if cube{2}else{0}))
}
fn ce_image_metadata_layout(body:&[u8],header:&MapHeader,image:usize,expected_kind:Option<u16>)->Result<TopMipMetadata>{
    if Reader(body).u32(100)?<108 {return invalid("CE bitmap image array overlaps its metadata header");}
    let meta=read_image_metadata_layout(body,header,0,image,expected_kind,TagRegion{start:0,end:body.len(),memory_address:0})?;
    if !meta.external {return invalid("Indexed CE bitmap raw pixels must be explicitly resource-backed");}
    Ok(meta)
}
fn prepare_bitmap_resource(
    header: &MapHeader, inspection: &MapInspection, resources: Option<(&Path, &str)>,
    ids: impl Iterator<Item = u32>,
) -> (Option<(File, crate::resource_map::ResourceIndex)>, Option<String>) {
    let mut resource_snapshot = None;
    let mut resource_failure = None;
    if header.version == 609 && !header.compressed && !header.extended {
        if let Some((resource_path, pinned)) = resources {
            let tags = ids.map(|id| inspection.tags.iter()
                .find(|tag| tag.id == id && tag.external && tag.class == "bitm")
                .map(|tag| tag.path.as_str()));
            match crate::resource_map::capture_ce_bitmaps(resource_path, pinned, tags) {
                Ok(snapshot) => resource_snapshot = snapshot,
                Err(e) => resource_failure = Some(bitmap_failure(&e).1),
            }
        }
    }
    (resource_snapshot, resource_failure)
}

fn ensure_bitmap_resource(resources:Option<(&Path,&str)>,snapshot:&mut Option<(File,crate::resource_map::ResourceIndex)>,failure:&mut Option<String>)->Result<()> {
    let (path,hash)=resources.ok_or_else(||SparkError::Invalid("Explicit project-pinned bitmaps.map required for external bitmap data".into()))?;
    if snapshot.is_none()&&failure.is_none(){match crate::resource_map::open_verified(path,hash){Ok(open)=>*snapshot=Some(open),Err(error)=>*failure=Some(bitmap_failure(&error).1)}}
    if snapshot.is_none(){return invalid(failure.clone().unwrap_or_else(||"Bitmap resource unavailable".into()));}Ok(())
}
fn linear_top_mip(meta:&TopMipMetadata,pixels:&[u8])->Result<Vec<u8>>{
    if pixels.len()!=meta.size {return invalid("Bitmap top mip length differs from its metadata");}
    if meta.swizzled {crate::xbox_cache::linear_texels(pixels,meta.width,meta.height,meta.texel_stride)}else{Ok(pixels.to_vec())}
}
fn xbox_cube_face_span(meta:&TopMipMetadata)->Result<usize>{
    let compressed=matches!(meta.format,"DXT1"|"DXT3"|"DXT5");
    let (mut width,mut height)=(meta.width as usize,meta.height as usize);
    let mut size=0usize;
    for level in 0..=meta.mipmaps {
        // Xbox's sub-4px compressed levels are padding rather than valid mips.
        if compressed&&(width<4||height<4) {break;}
        size+=if compressed {width.div_ceil(4)*height.div_ceil(4)*meta.texel_stride}else{width*height*meta.texel_stride};
        if width==1&&height==1&&level<meta.mipmaps {return invalid("Xbox cube mip count exceeds its dimensions");}
        width=(width/2).max(1);height=(height/2).max(1);
    }
    if size<meta.size {return invalid("Xbox cube cannot contain its declared top mip");}
    Ok(size.div_ceil(128)*128)
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub struct OwnedCubePreview {
    pub source_sha256:String,
    pub resource_sha256:Option<String>,
    pub bitmap_tag_id:u32,
    pub faces:Vec<OwnedBitmapPreview>,
    /// Level-major original lower faces, only on explicit chain requests.
    #[serde(skip_serializing_if="Vec::is_empty")]
    pub mip_faces:Vec<Vec<OwnedBitmapPreview>>,
}
pub const MAX_CUBE_BATCH_REQUESTS: usize = 4;
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnedCubeBatchItem {
    pub bitmap_tag_id: u32,
    pub preview: Option<OwnedCubePreview>,
    pub error: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnedCubeBatch {
    pub source_sha256: String,
    pub items: Vec<OwnedCubeBatchItem>,
}
/// Classic/H1A linear cube top faces are mip-major: the six level-zero faces
/// precede lower mipmaps. No face may escape the original declared image span.
pub fn preview_owned_cube(path:&Path,expected:&str,inspection:&MapInspection,bitmap_tag_id:u32,resources:Option<(&Path,&str)>)->Result<OwnedCubePreview>{
    preview_owned_cube_with_mips(path,expected,inspection,bitmap_tag_id,resources,false)
}
pub fn preview_owned_cube_with_mips(path:&Path,expected:&str,inspection:&MapInspection,bitmap_tag_id:u32,resources:Option<(&Path,&str)>,include_mips:bool)->Result<OwnedCubePreview>{
    let batch = preview_owned_cube_batch_with_mips(path, expected, inspection, &[bitmap_tag_id], resources,include_mips)?;
    let item = batch.items.into_iter().next().unwrap();
    item.preview.ok_or_else(|| SparkError::Invalid(item.error.unwrap()))
}
/// A short-lived read transaction, not a metadata-only resource cache. All
/// faces share one exact source snapshot and one indexed resource handle.
/// The resource is hashed before/after indexing AND after all range reads.
pub fn preview_owned_cube_batch(path: &Path, expected: &str, inspection: &MapInspection,
    ids: &[u32], resources: Option<(&Path, &str)>) -> Result<OwnedCubeBatch> {
    preview_owned_cube_batch_with_mips(path,expected,inspection,ids,resources,false)
}
pub fn preview_owned_cube_batch_with_mips(path:&Path,expected:&str,inspection:&MapInspection,ids:&[u32],resources:Option<(&Path,&str)>,include_mips:bool)->Result<OwnedCubeBatch>{
    if ids.is_empty() || ids.len() > MAX_CUBE_BATCH_REQUESTS ||
        ids.iter().copied().collect::<HashSet<_>>().len() != ids.len() {
        return invalid("Reflection batch requires 1 to 4 distinct bitmap IDs");
    }
    let (header,bytes,actual)=maps::read_cache_snapshot_shared(path)?;
    if actual!=expected||actual!=inspection.sha256||header.version!=inspection.header.version {
        return invalid("Reflection cube source identity changed");
    }
    let (mut resource_snapshot, mut resource_failure) = prepare_bitmap_resource(
        &header, inspection, resources, ids.iter().copied());
    let mut items = Vec::with_capacity(ids.len());
    let mut raw_bytes = 0usize;
    let mut rgba_bytes = 0usize;
    let mut metadata_bytes = 0usize;
    for &bitmap_tag_id in ids {
        let result = cube_from_snapshot(&header, &bytes, &actual, inspection, bitmap_tag_id,
            resources, &mut resource_snapshot, &mut resource_failure, &mut raw_bytes, &mut rgba_bytes, &mut metadata_bytes,include_mips);
        match result {
            Ok(preview) => items.push(OwnedCubeBatchItem { bitmap_tag_id, preview: Some(preview), error: None }),
            Err(error) => items.push(OwnedCubeBatchItem { bitmap_tag_id, preview: None,
                error: Some(bitmap_failure(&error).1) }),
        }
    }
    // A change during any face read rejects the whole transaction, including
    // earlier successful items. Never expose pixels from a failed final audit.
    if let Some((file, index)) = resource_snapshot.as_mut() {
        index.finish_bitmap_reads(file, resources.unwrap().1)?;
    }
    Ok(OwnedCubeBatch { source_sha256: actual, items })
}
#[allow(clippy::too_many_arguments)]
fn cube_from_snapshot(header: &MapHeader, bytes: &[u8], actual: &str, inspection: &MapInspection,
    bitmap_tag_id: u32, resources: Option<(&Path, &str)>,
    resource_snapshot: &mut Option<(File, crate::resource_map::ResourceIndex)>,
    resource_failure: &mut Option<String>, raw_bytes: &mut usize, rgba_bytes: &mut usize, metadata_bytes:&mut usize,include_mips:bool) -> Result<OwnedCubePreview> {
    let tag=inspection.tags.iter().find(|t|t.id==bitmap_tag_id&&t.class=="bitm").ok_or_else(||SparkError::Invalid("Reflection cube tag is unavailable in the preserved map".into()))?;
    let meta=if tag.external {
        ensure_bitmap_resource(resources,resource_snapshot,resource_failure)?;
        let (file,index)=resource_snapshot.as_mut().unwrap();let body=ce_indexed_body(bytes,header,tag,file,index,metadata_bytes)?;
        ce_image_metadata(&body,header,0,true)?
    }else{
        let at=tag.data_offset.ok_or_else(||SparkError::Invalid("Reflection cube tag has no bounded body".into()))?;
        read_image_metadata(bytes,header,at,0,true)?
    };
    let compressed=matches!(meta.format,"DXT1"|"DXT3"|"DXT5");
    let count=if include_mips{flat_mip_span(meta.width,meta.height,compressed,meta.texel_stride,usize::from(meta.mipmaps)+1,0,meta.declared_size,meta.xbox)?.levels}else{1};
    let spans:Vec<BitmapMipSpan>=(0..count).map(|level|{
        if include_mips{flat_mip_span(meta.width,meta.height,compressed,meta.texel_stride,usize::from(meta.mipmaps)+1,level,meta.declared_size,meta.xbox)}
        else{Ok(BitmapMipSpan{width:meta.width,height:meta.height,offset:0,size:meta.size,levels:1})}
    }).collect::<Result<_>>()?;
    let last=spans.last().ok_or_else(||SparkError::Invalid("Reflection cube has no valid image levels".into()))?;
    let face_span=if meta.xbox{xbox_cube_face_span(&meta)?}else{last.offset+last.size};
    let total=face_span.checked_mul(6).ok_or_else(||SparkError::Invalid("Cube face byte count overflow".into()))?;
    if total>MAX_BATCH_RAW_BYTES||total>meta.declared_size{return invalid("Reflection cube faces exceed the declared image span or 16 MiB budget");}
    let rgba=spans.iter().try_fold(0usize,|n,m|n.checked_add(usize::from(m.width)*usize::from(m.height)*4*6).ok_or_else(||SparkError::Invalid("Reflection cube pixel count overflow".into())))?;
    if rgba>16*1024*1024{return invalid("Reflection cube exceeds the 16 MiB decoded budget");}
    if total>64*1024*1024-*raw_bytes||rgba>64*1024*1024-*rgba_bytes{return invalid("Reflection batch exceeds the 64 MiB packed or decoded budget");}
    let mut resource_hash=None;
    let pixels=if meta.external {
        let (resource,hash)=resources.ok_or_else(||SparkError::Invalid("Reflection cube needs its exact original pinned bitmaps.map".into()))?;
        if resource_snapshot.is_none() && resource_failure.is_none() {
            match crate::resource_map::open_verified(resource, hash) {
                Ok(snapshot) => *resource_snapshot = Some(snapshot),
                Err(error) => *resource_failure = Some(bitmap_failure(&error).1),
            }
        }
        let (file, index) = resource_snapshot.as_mut().ok_or_else(|| SparkError::Invalid(
            resource_failure.clone().unwrap_or_else(|| "Reflection resource is unavailable".into())))?;
        let pixels=crate::resource_map::read_external_top_mip_from_verified(file,index,&tag.path,meta.raw_offset as u64,meta.declared_size as u64,total,header.version,0)?;
        resource_hash=Some(hash.to_owned());pixels
    }else{
        if meta.raw_offset<2048{return invalid("Reflection cube pixels overlap the cache header");}
        Reader(&bytes).bytes(meta.raw_offset,meta.declared_size)?;Reader(&bytes).bytes(meta.raw_offset,total)?.to_vec()
    };
    let mut levels=Vec::with_capacity(count);
    for (level,span) in spans.iter().enumerate(){
        let mut selected=meta;selected.width=span.width;selected.height=span.height;selected.size=span.size;
        let mut faces=Vec::with_capacity(6);
        for index in 0..6{
            let native_index=if meta.xbox{match index{1=>2,2=>1,_=>index}}else{index};
            let at=if meta.xbox{native_index*face_span+span.offset}else{span.offset*6+index*span.size};
            let face=linear_top_mip(&selected,Reader(&pixels).bytes(at,span.size)?)?;
            faces.push(OwnedBitmapPreview{bitmap_tag_id,image_index:0,mip_level:level,mip_levels:count,native_mipmaps:Some(meta.mipmaps),image_count:meta.image_count,shared_native_bitmap_path:None,width:span.width,height:span.height,format:meta.format.into(),source_sha256:actual.to_owned(),dds_base64:base64(&dds_top_mip(span.width,span.height,meta.format,&face)?),source_kind:if meta.external{"verified-resource"}else{"internal-cache"}.into(),resource_sha256:resource_hash.clone()});
        }
        levels.push(faces);
    }
    let faces=levels.remove(0);
    *raw_bytes+=total;*rgba_bytes+=rgba;
    Ok(OwnedCubePreview{source_sha256:actual.to_owned(),resource_sha256:resource_hash,bitmap_tag_id,faces,mip_faces:levels})
}
#[cfg(test)]
fn checked_top_mip(bytes: &[u8], header: &MapHeader, tag_data: usize, index: usize) -> Result<(u16, u16, &'static str, Vec<u8>)> {
    let m = read_top_mip_metadata(bytes, header, tag_data, index)?;
    if m.external { return invalid("External pixel data requires the exact pinned bitmaps.map resource and matching index entry"); }
    if m.raw_offset < 2048 { return invalid("Bitmap pixel offset overlaps the protected cache header"); }
    let pixels = Reader(bytes).bytes(m.raw_offset, m.size)?;
    Ok((m.width, m.height, m.format, linear_top_mip(&m,pixels)?))
}

pub(crate) fn pixel_encoding(encoding:u16,allow_p8:bool)->Result<(&'static str,bool,usize)>{
    let (format, block, stride) = match encoding {
        0 => ("A8",false,1usize),
        1 => ("Y8",false,1usize),
        3 => ("A8Y8",false,2usize),
        14 => ("DXT1", true, 8usize),
        15 => ("DXT3", true, 16usize),
        16 => ("DXT5", true, 16usize),
        // Stubbs shares the version 5 header but uses a different palette.
        17 if allow_p8 => ("P8_BUMP", false, 1usize),
        6 => ("R5G6B5", false, 2usize),
        8 => ("A1R5G5B5", false, 2usize),
        9 => ("A4R4G4B4", false, 2usize),
        10 => ("BGRX8", false, 4usize),
        11 => ("BGRA8", false, 4usize),
        _ => return invalid(format!("Bitmap pixel format {encoding} is not yet supported for automatic preview")),
    };
    Ok((format,block,stride))
}

pub(crate) fn dds_top_mip(width: u16, height: u16, format: &str, pixels: &[u8]) -> Result<Vec<u8>> {
    let mut dds = Vec::with_capacity(128 + pixels.len());
    dds.extend_from_slice(&dds_header(width,height,format,pixels.len())?);
    dds.extend_from_slice(pixels);
    Ok(dds)
}

pub(crate) fn dds_header(width:u16,height:u16,format:&str,top_bytes:usize)->Result<[u8;128]> {
    let mut dds = [0u8; 128];
    fn set(v: &mut [u8], at: usize, value: u32) { v[at..at+4].copy_from_slice(&value.to_le_bytes()); }
    dds[0..4].copy_from_slice(b"DDS ");
    set(&mut dds, 4, 124);
    let compressed = matches!(format, "DXT1" | "DXT3" | "DXT5" | "ATI2");
    set(&mut dds, 8, if compressed {0x81007} else {0x100f});
    set(&mut dds, 12, height.into());
    set(&mut dds, 16, width.into());
    let pixel_stride=match format {"A8"|"Y8"=>1,"R5G6B5"|"A1R5G5B5"|"A4R4G4B4"|"A8Y8"=>2,_=>4};
    set(&mut dds, 20, if compressed {top_bytes as u32} else {u32::from(width) * pixel_stride});
    set(&mut dds, 76, 32);
    if compressed {
        set(&mut dds, 80, 4);
        dds[84..88].copy_from_slice(format.as_bytes());
    } else if matches!(format,"A8"|"Y8"|"A8Y8") {
        set(&mut dds,80,match format {"A8"=>0x2,"Y8"=>0x20000,_=>0x20001});
        set(&mut dds,88,if format=="A8Y8"{16}else{8});
        set(&mut dds,92,if format=="A8"{0}else{0xff});
        set(&mut dds,104,match format {"A8"=>0xff,"A8Y8"=>0xff00,_=>0});
    } else if matches!(format,"R5G6B5"|"A1R5G5B5"|"A4R4G4B4") {
        set(&mut dds, 80, if format=="R5G6B5"{0x40}else{0x41});
        set(&mut dds, 88, 16);
        let (red,green,blue,alpha)=match format {"R5G6B5"=>(0xf800,0x07e0,0x001f,0),"A1R5G5B5"=>(0x7c00,0x03e0,0x001f,0x8000),_=>(0x0f00,0x00f0,0x000f,0xf000)};
        set(&mut dds, 92, red);set(&mut dds, 96, green);set(&mut dds, 100, blue);set(&mut dds, 104, alpha);
    } else if matches!(format, "BGRA8" | "BGRX8") {
        set(&mut dds, 80, 0x40 | if format == "BGRA8" {1} else {0});
        set(&mut dds, 88, 32);
        set(&mut dds, 92, 0x00ff0000);
        set(&mut dds, 96, 0x0000ff00);
        set(&mut dds, 100, 0x000000ff);
        set(&mut dds, 104, if format == "BGRA8" {0xff000000} else {0});
    } else { return invalid("Bitmap DDS serialization has unsupported pixel layout"); }
    set(&mut dds, 108, 0x1000);
    Ok(dds)
}

pub(crate) fn base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut encoded = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0]; let b1 = *chunk.get(1).unwrap_or(&0); let b2 = *chunk.get(2).unwrap_or(&0);
        encoded.push(TABLE[(b0 >> 2) as usize] as char);
        encoded.push(TABLE[(((b0 & 3) << 4) | (b1 >> 4)) as usize] as char);
        encoded.push(if chunk.len() > 1 {TABLE[(((b1 & 15) << 2) | (b2 >> 6)) as usize] as char} else {'='});
        encoded.push(if chunk.len() > 2 {TABLE[(b2 & 63) as usize] as char} else {'='});
    }
    encoded
}

/// Preview an internal bitmap from the *exact* preserved cache snapshot.
/// This compatibility wrapper deliberately has no external-resource access.
pub fn preview_owned_bitmap(path: &Path, expected_sha256: &str, inspection: &MapInspection, bitmap_tag_id: u32, image_index: usize) -> Result<OwnedBitmapPreview> {
    preview_owned_bitmap_with_resources(path, expected_sha256, inspection, bitmap_tag_id, image_index, None)
}

/// A selected resource is only considered when the internal bitmap metadata
/// explicitly marks its raw pixels external. An external *tag body* remains
/// unsupported because its in-memory pointers require a different loader.
/// Reads are bounded by both pixel metadata and a unique exact resource entry.
pub fn preview_owned_bitmap_with_resources(
    path: &Path, expected_sha256: &str, inspection: &MapInspection,
    bitmap_tag_id: u32, image_index: usize,
    resources: Option<(&Path, &str)>,
) -> Result<OwnedBitmapPreview> {
    preview_owned_bitmap_mip_with_resources(path,expected_sha256,inspection,bitmap_tag_id,image_index,0,resources)
}
/// Select a real original level while retaining the same source/resource transaction.
pub fn preview_owned_bitmap_mip_with_resources(
    path:&Path,expected_sha256:&str,inspection:&MapInspection,
    bitmap_tag_id:u32,image_index:usize,mip_level:usize,resources:Option<(&Path,&str)>,
)->Result<OwnedBitmapPreview>{
    let batch=preview_owned_bitmap_batch_with_resources(path,expected_sha256,inspection,
        &[OwnedBitmapRequest{bitmap_tag_id,image_index,mip_level}],resources)?;
    let item=batch.items.into_iter().next().ok_or_else(||SparkError::Invalid("Bitmap response missing".into()))?;
    item.preview.ok_or_else(||SparkError::Invalid(item.error.unwrap_or_else(||"Bitmap preview refused".into())))
}

/// Preview many exact classic bitmap images against ONE preserved cache
/// snapshot. External raw pixels, when requested, use one opened and pinned
/// bitmaps.map index, and a final same-handle SHA check *before* returning.
/// One unsupported image produces an explicit per-item refusal, not a guessed
/// pixel buffer; a broken source or changed opened resource fails the batch.
pub fn preview_owned_bitmap_batch_with_resources(path:&Path,expected_sha256:&str,inspection:&MapInspection,requests:&[OwnedBitmapRequest],resources:Option<(&Path,&str)>)->Result<OwnedBitmapBatch>{
    preview_owned_bitmap_batch_with_palette(path,expected_sha256,inspection,requests,resources,false,|| None)
}
pub fn preview_owned_bitmap_chains_with_resources(path:&Path,expected_sha256:&str,inspection:&MapInspection,requests:&[OwnedBitmapRequest],resources:Option<(&Path,&str)>)->Result<OwnedBitmapBatch>{
    preview_owned_bitmap_batch_with_palette(path,expected_sha256,inspection,requests,resources,true,|| None)
}
fn enqueue_original_mips(request:&OwnedBitmapRequest,preview:&OwnedBitmapPreview,pending:&mut Vec<OwnedBitmapRequest>)->Result<()>{
    if request.mip_level!=0||preview.mip_level!=0||!(1..=17).contains(&preview.mip_levels){return invalid("Invalid original mip chain metadata");}
    for mip_level in 1..preview.mip_levels{pending.push(OwnedBitmapRequest{mip_level,..*request});}
    if pending.len()>MAX_BATCH_REQUESTS*17{return invalid("Original chain request count exceeds its bound");}Ok(())
}
/// Decode Halo P8 using a verified local palette, loaded only for a P8 image.
pub fn preview_owned_bitmap_batch_with_palette(
    path:&Path,expected_sha256:&str,inspection:&MapInspection,requests:&[OwnedBitmapRequest],resources:Option<(&Path,&str)>,include_mips:bool,
    load_palette: impl Fn() -> Option<HaloBumpPalette>,
)->Result<OwnedBitmapBatch>{
    if include_mips&&requests.iter().any(|r|r.mip_level!=0){return invalid("Whole original chains require base image requests");}
    if requests.is_empty() || requests.len() > MAX_BATCH_REQUESTS {
        return invalid("Automatic preview batch requires 1 to 24 bitmap image requests");
    }
    if expected_sha256.len() != 64 || !expected_sha256.bytes().all(|b| b.is_ascii_hexdigit()) ||
        inspection.sha256 != expected_sha256 {
        return invalid("Source cache SHA-256 differs from the inspected project");
    }
    let mut seen = HashSet::new();
    for request in requests {
        if request.image_index >= MAX_IMAGES_PER_TAG || request.mip_level>16 || !seen.insert((request.bitmap_tag_id, request.image_index,request.mip_level)) {
            return invalid("Batch bitmap image indices must be bounded and unique");
        }
    }
    let (header, bytes, snapshot_hash) = maps::read_cache_snapshot_shared(path)?;
    if snapshot_hash != expected_sha256 || inspection.header.version != header.version ||
        inspection.header.tag_offset != header.tag_offset ||
        inspection.header.tag_size != header.tag_size || !matches!(header.version, 5 | 6 | 7 | 13 | 609) {
        return invalid("Original cache snapshot changed or is an unsupported engine version");
    }
    let mut spent = 0usize;let mut decoded_spent=0usize;
    let palette = OnceCell::new();
    // Mixed CE batches often pair shared textures with embedded lightmaps.
    // Exclude only proven inline pixels from the sparse resource capture.
    // An internal tag with external pixels still needs the alias-aware reader.
    let shared = requests.iter().filter_map(|request| {
        let id=request.bitmap_tag_id;
        if header.version==609 {
            if let Some(at)=inspection.tags.iter().find(|tag|tag.id==id && tag.class=="bitm" && !tag.external)
                .and_then(|tag|tag.data_offset) {
                if read_top_mip_metadata(&bytes,&header,at,request.image_index).is_ok_and(|meta|!meta.external) {
                    return None;
                }
            }
        }
        Some(id)
    });
    let (mut resource_snapshot, mut resource_failure) = prepare_bitmap_resource(
        &header, inspection, resources, shared);
    let mut aliases=BitmapAliases::default();
    let mut metadata_bytes=0usize;
    // Each image's verified tag and metadata are immutable for this snapshot.
    // Lower mip levels still validate their own spans, formats and budgets.
    let mut images=std::collections::HashMap::with_capacity(requests.len());
    let mut items = Vec::with_capacity(requests.len());let mut mip_items=Vec::new();
    let mut pending=requests.to_vec();let mut cursor=0;
    while cursor<pending.len(){let request=pending[cursor];let extra=cursor>=requests.len();cursor+=1;
        let attempt = (|| -> Result<OwnedBitmapPreview> {
            let key=(request.bitmap_tag_id,request.image_index);
            let (tag,meta)=if let Some(&image)=images.get(&key){image}else{
                let mut found = inspection.tags.iter().filter(|tag| tag.id == request.bitmap_tag_id);
                let tag = found.next().ok_or_else(|| SparkError::Invalid("Unrecognized source bitmap tag ID".into()))?;
                if found.next().is_some() || tag.class != "bitm" {
                    return invalid("Bitmap tag class or internal tag-body provenance is not verified");
                }
                let meta = if tag.external {
                    ensure_bitmap_resource(resources,&mut resource_snapshot,&mut resource_failure)?;
                    let (file,index)=resource_snapshot.as_mut().unwrap();
                    let body=ce_indexed_body(&bytes,&header,tag,file,index,&mut metadata_bytes)?;
                    ce_image_metadata(&body,&header,request.image_index,false)?
                }else{
                    let at=tag.data_offset.ok_or_else(||SparkError::Invalid("No internal bitmap metadata".into()))?;
                    read_top_mip_metadata(&bytes,&header,at,request.image_index)?
                };
                images.insert(key,(tag,meta));
                (tag,meta)
            };
            let (selected,span)=select_mip(&meta,request.mip_level)?;
            if include_mips{check_chain_pixel_budget(selected.width as usize,selected.height as usize,decoded_spent)?;}
            let preview_bytes = if meta.format == "P8_BUMP" { selected.size * 4 } else { selected.size };
            let next = spent.checked_add(preview_bytes).ok_or_else(|| SparkError::Invalid("Preview batch size overflow".into()))?;
            if next > MAX_BATCH_RAW_BYTES {
                return invalid("Combined decoded bitmap mips exceed the 16 MiB batch limit");
            }
            let (pixels, source_kind, resource_sha256,shared_native_bitmap_path) = if meta.external {
                let (resource_path, pinned) = resources.ok_or_else(|| SparkError::Invalid(
                    "Explicit project-pinned bitmaps.map required for external pixels".into()))?;
                if resource_snapshot.is_none() && resource_failure.is_none() {
                    match crate::resource_map::open_verified(resource_path, pinned) {
                        Ok(open) => resource_snapshot = Some(open),
                        Err(e) => resource_failure = Some(bitmap_failure(&e).1),
                    }
                }
                let (file, index) = resource_snapshot.as_mut().ok_or_else(|| SparkError::Invalid(
                    resource_failure.clone().unwrap_or_else(|| "Selected resource index could not be SHA-256 verified".into())))?;
                let resource_tag=if tag.external {tag.path.clone()}else{aliases.resolve(&bytes,&header,inspection,index,tag,request.image_index,&meta)?};
                let data = crate::resource_map::read_external_mip_from_verified(
                    file, index, &resource_tag, meta.raw_offset as u64,
                    meta.declared_size as u64,meta.size,span.offset,span.size,header.version,request.image_index,
                )?;
                (data, "verified-resource", Some(pinned.to_ascii_lowercase()),(resource_tag!=tag.path).then_some(resource_tag))
            } else {
                if meta.raw_offset < 2048 { return invalid("Bitmap offset overlaps the protected cache header"); }
                Reader(&bytes).bytes(meta.raw_offset,meta.declared_size)?;
                let data = Reader(&bytes).bytes(selected.raw_offset, selected.size)?.to_vec();
                (data, "internal-cache", None,None)
            };
            let pixels=linear_top_mip(&selected,&pixels)?;
            let (format, pixels) = if meta.format == "P8_BUMP" {
                let palette = palette.get_or_init(&load_palette).as_ref().ok_or_else(||
                    SparkError::Invalid("P8 bump preview needs a recognized Halo Tag editor (Guerilla). Connect your Halo editing kit in Settings & tools and retry the material preview.".into()))?;
                ("BGRA8", palette.expand_bgra(&pixels))
            } else { (meta.format, pixels) };
            let dds = dds_top_mip(selected.width, selected.height, format, &pixels)?;
            spent = next;
            Ok(OwnedBitmapPreview {
                bitmap_tag_id: request.bitmap_tag_id,
                image_index: request.image_index,
                mip_level:request.mip_level,mip_levels:span.levels,native_mipmaps:Some(meta.mipmaps),
                image_count:meta.image_count,shared_native_bitmap_path,
                width: selected.width,
                height: selected.height,
                format: format.into(),
                source_sha256: snapshot_hash.clone(),
                dds_base64: base64(&dds),
                source_kind: source_kind.into(),
                resource_sha256,
            })
        })();
        if include_mips{if let Ok(preview)=&attempt{decoded_spent+=usize::from(preview.width)*usize::from(preview.height)*4;if !extra{enqueue_original_mips(&request,preview,&mut pending)?;}}}
        let (preview, error, error_code) = match attempt {
            Ok(value) => (Some(value), None, None),
            Err(e) => { let (code, reason) = bitmap_failure(&e); (None, Some(reason), Some(code.into())) },
        };
        let item=OwnedBitmapBatchItem {
            bitmap_tag_id: request.bitmap_tag_id,
            image_index: request.image_index,
            mip_level:request.mip_level,
            preview,
            error,
            error_code,
        };if extra{mip_items.push(item)}else{items.push(item)};
    }
    if let Some((file, index)) = resource_snapshot.as_mut() {
        let (_, pinned) = resources.ok_or_else(|| SparkError::Invalid("Resource identity lost".into()))?;
        index.finish_bitmap_reads(file, pinned)?;
    }
    Ok(OwnedBitmapBatch {
        source_sha256: snapshot_hash,
        resource_sha256: if resource_snapshot.is_some() { resources.map(|(_, hash)| hash.to_ascii_lowercase()) } else {None},
        items,mip_items,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(format: u16, flags: u16) -> (Vec<u8>, MapHeader) {
        let mut bytes = vec![0u8; 0x2800];
        let set32=|b:&mut [u8],at:usize,v:u32|b[at..at+4].copy_from_slice(&v.to_le_bytes());
        let set16=|b:&mut [u8],at:usize,v:u16|b[at..at+2].copy_from_slice(&v.to_le_bytes());
        set32(&mut bytes,0x900+0x60,1);
        set32(&mut bytes,0x900+0x64,0x4044_0000+0x180);
        bytes[0x980..0x984].copy_from_slice(b"mtib");
        set16(&mut bytes,0x984,4);set16(&mut bytes,0x986,4);set16(&mut bytes,0x988,1);
        set16(&mut bytes,0x98a,0);set16(&mut bytes,0x98c,format);set16(&mut bytes,0x98e,flags);
        set32(&mut bytes,0x980+24,0x2000);set32(&mut bytes,0x980+28,16);
        bytes[0x2000..0x2010].copy_from_slice(&[1;16]);
        (bytes,MapHeader {version:7,engine:"Halo PC".into(),name:"fixture".into(),build:"synthetic".into(),scenario_type:1,file_size:0x2800,declared_size:0x2800,tag_offset:0x800,tag_size:0x400,crc32:0,flags:0,demo_layout:false,compressed:false,extended:false,legacy_tag_size_repair:false})
    }
    #[test]
    fn scenery_checks_format_and_dimensions_even_when_mip_bytes_match() -> Result<()> {
        use sha2::{Digest,Sha256};
        let (mut data,header)=fixture(14,3);
        let pixels=&data[0x2000..0x2008];
        let hash=crate::hex_bytes(Sha256::digest(pixels));
        let dds=dds_top_mip(4,4,"DXT1",pixels)?;
        let expected:&[u8;128]=dds[..128].try_into().unwrap();
        validate_scenery_art(&data,&header,0x900,expected,&hash)?;
        for (index,value) in [(12,2),(16,2),(28,2),(87,b'5')] {
            let mut changed=*expected;
            changed[index]=value;
            assert!(validate_scenery_art(&data,&header,0x900,&changed,&hash).is_err());
        }
        data[0x2007]^=1;
        assert!(validate_scenery_art(&data,&header,0x900,expected,&hash).is_err());
        Ok(())
    }

    #[test]
    fn baked_page_checks_actual_slot_and_complete_pixel_chain() {
        let (mut data,header)=fixture(14,0);
        validate_baked_page(&data,&header,0x900,0).unwrap();
        assert!(validate_baked_page(&data,&header,0x900,1).is_err());
        assert!(validate_baked_page(&data[..0x2007],&header,0x900,0).is_err());
        data[0x980+20]=2;
        assert!(validate_baked_page(&data,&header,0x900,0).is_err());
        data[0x980+20]=0;
        data[0x98f]=1;
        assert!(validate_baked_page(&data,&header,0x900,0).is_err());
    }
    #[test]
    fn mcc_sampler_count_requires_native_pack_agreement_without_relabelling_pixels(){
        let (bytes,header)=fixture(14,0);
        let mut native=read_top_mip_metadata(&bytes,&header,0x900,0).unwrap();native.mipmaps=2;
        let mut packed=crate::mcc_textures::TopMip{base_width:4,base_height:4,width:1,height:1,mip_levels:3,format:"DXT1",pixels:vec![7;8]};
        assert_eq!(mcc_pack_native_mipmaps(&native,&packed),Some(2));
        // Even identical 1px lower levels cannot hide different original sizes.
        packed.base_width=8;assert_eq!(mcc_pack_native_mipmaps(&native,&packed),None);packed.base_width=4;
        packed.base_height=8;assert_eq!(mcc_pack_native_mipmaps(&native,&packed),None);packed.base_height=4;
        packed.format="DXT5";assert_eq!(mcc_pack_native_mipmaps(&native,&packed),None);packed.format="DXT1";
        packed.mip_levels=4;assert_eq!(mcc_pack_native_mipmaps(&native,&packed),None);packed.mip_levels=0;assert_eq!(mcc_pack_native_mipmaps(&native,&packed),None);packed.mip_levels=3;
        native.kind=2;assert_eq!(mcc_pack_native_mipmaps(&native,&packed),None);native.kind=0;
        native.swizzled=true;assert_eq!(mcc_pack_native_mipmaps(&native,&packed),None);
        assert_eq!(packed.pixels,vec![7;8]);
    }
    #[test]
    fn authored_mip_offsets_preserve_distinct_bytes_and_reject_truncation(){
        let (source,mut inspection)=compatibility_fixture(7,0,0x1234);
        let mut bytes=std::fs::read(source.path()).unwrap();
        bytes[0x994..0x996].copy_from_slice(&2u16.to_le_bytes());
        bytes[0x99c..0x9a0].copy_from_slice(&48u32.to_le_bytes());
        bytes[0x2010..0x2020].fill(2);bytes[0x2020..0x2030].fill(3);
        std::fs::write(source.path(),&bytes).unwrap();inspection.sha256=maps::hash_file(source.path()).unwrap();
        let requests:Vec<_>=(0..3).map(|mip_level|OwnedBitmapRequest{bitmap_tag_id:0x1234,image_index:0,mip_level}).collect();
        let result=preview_owned_bitmap_batch_with_resources(source.path(),&inspection.sha256,&inspection,&requests,None).unwrap();
        for (n,item) in result.items.iter().enumerate(){
            let p=item.preview.as_ref().unwrap();let dimension=4>>n;
            assert_eq!((item.mip_level,p.mip_level,p.mip_levels,p.width,p.height),(n,n,3,dimension,dimension));assert_eq!(p.native_mipmaps,Some(2));
            assert_eq!(p.dds_base64,base64(&dds_top_mip(dimension,dimension,"DXT3",&[n as u8+1;16]).unwrap()));
        }
        assert!(preview_owned_bitmap_mip_with_resources(source.path(),&inspection.sha256,&inspection,0x1234,0,3,None).is_err());
        assert!(preview_owned_bitmap_batch_with_resources(source.path(),&inspection.sha256,&inspection,&[requests[1],requests[1]],None).is_err());
        bytes[0x99c..0x9a0].copy_from_slice(&47u32.to_le_bytes());
        std::fs::write(source.path(),&bytes).unwrap();inspection.sha256=maps::hash_file(source.path()).unwrap();
        assert!(preview_owned_bitmap_mip_with_resources(source.path(),&inspection.sha256,&inspection,0x1234,0,1,None).is_err());
        // Declaring enough metadata does not authorize a truncated source file.
        bytes[0x99c..0x9a0].copy_from_slice(&48u32.to_le_bytes());bytes.truncate(0x2020);
        std::fs::write(source.path(),bytes).unwrap();inspection.sha256=maps::hash_file(source.path()).unwrap();
        assert!(preview_owned_bitmap_mip_with_resources(source.path(),&inspection.sha256,&inspection,0x1234,0,0,None).is_err());
        // Xbox compressed 2px/1px tails are padding, PC tails are real blocks.
        assert_eq!(flat_mip_span(8,8,true,8,4,1,48,true).unwrap().levels,2);
        assert!(flat_mip_span(8,8,true,8,4,2,48,true).is_err());
        assert_eq!(flat_mip_span(8,8,true,8,4,3,56,false).unwrap().offset,48);
        assert!(flat_mip_span(4,4,false,4,4,0,1000,false).is_err());
        let old:OwnedBitmapRequest=serde_json::from_str(r#"{"bitmapTagId":1,"imageIndex":0}"#).unwrap();assert_eq!(old.mip_level,0);
    }
    #[test]
    fn p8_bump_matches_bgra_entries_for_ce_and_swizzled_xbox_mips() {
        let palette: [u8; 1024] = std::array::from_fn(|i| match i % 4 {
            0 => (i / 4) as u8, 1 => 0x91, 2 => 0x37, _ => 255 - (i / 4) as u8,
        });
        let bgra = |first: u8, count: u8| -> Vec<u8> {
            (first..first + count).flat_map(|index| [index, 0x91, 0x37, 255 - index]).collect()
        };
        for version in [609, 5] {
            let xbox = version == 5;
            let (source, mut inspection) = compatibility_fixture(version, if xbox { 8 } else { 0 }, 0x1234);
            let mut bytes = std::fs::read(source.path()).unwrap();
            if xbox {
                bytes[0x964..0x968].copy_from_slice(&0x803a_6180u32.to_le_bytes());
                bytes[0x40..0x60].fill(0);
                bytes[0x40..0x4d].copy_from_slice(b"01.10.12.2276");
            }
            bytes[0x98c..0x98e].copy_from_slice(&17u16.to_le_bytes());
            bytes[0x994..0x996].copy_from_slice(&2u16.to_le_bytes());
            bytes[0x99c..0x9a0].copy_from_slice(&21u32.to_le_bytes());
            let linear: [u8; 16] = std::array::from_fn(|i| i as u8);
            let swizzled = [0,1,4,5,2,3,6,7,8,9,12,13,10,11,14,15];
            bytes[0x2000..0x2010].copy_from_slice(if xbox { &swizzled } else { &linear });
            bytes[0x2010..0x2015].copy_from_slice(&[16,17,18,19,20]);
            std::fs::write(source.path(), &bytes).unwrap();
            inspection.sha256 = maps::hash_file(source.path()).unwrap();
            let requests = [OwnedBitmapRequest { bitmap_tag_id:0x1234, image_index:0, mip_level:0 }];
            let missing = preview_owned_bitmap_chains_with_resources(source.path(), &inspection.sha256, &inspection, &requests, None).unwrap();
            assert_eq!(missing.items[0].error_code.as_deref(), Some("missing-bump-palette"));
            assert!(missing.items[0].preview.is_none());
            let reads = std::cell::Cell::new(0);
            let chain = preview_owned_bitmap_batch_with_palette(source.path(), &inspection.sha256, &inspection, &requests, None, true, || {
                reads.set(reads.get() + 1);
                Some(HaloBumpPalette(palette))
            }).unwrap();
            assert_eq!(reads.get(), 1);
            assert_eq!(chain.items.len(), 1);
            assert_eq!(chain.mip_items.len(), 2);
            for (level, (item, (first,count))) in chain.items.iter().chain(&chain.mip_items).zip([(0,16),(16,4),(20,1)]).enumerate() {
                let preview = item.preview.as_ref().unwrap();
                let dimension = 4 >> level;
                assert_eq!((preview.width, preview.height, preview.mip_level, preview.mip_levels), (dimension, dimension, level, 3));
                assert_eq!(preview.format, "BGRA8");
                assert_eq!(preview.dds_base64, base64(&dds_top_mip(dimension, dimension, "BGRA8", &bgra(first,count)).unwrap()));
            }
            assert_eq!(std::fs::read(source.path()).unwrap(), bytes);
            if xbox {
                bytes[0x40..0x60].fill(0);
                std::fs::write(source.path(), &bytes).unwrap();
                inspection.sha256 = maps::hash_file(source.path()).unwrap();
                let unknown = preview_owned_bitmap_batch_with_palette(source.path(), &inspection.sha256, &inspection, &requests, None, true,
                    || panic!("unknown version 5 builds cannot use Halo's palette")).unwrap();
                assert_eq!(unknown.items[0].error_code.as_deref(), Some("unsupported-format"));
                assert!(unknown.items[0].preview.is_none());
            }
        }
    }
    #[test]
    fn p8_bump_does_not_accept_an_unverified_tool_table() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("guerilla.exe");
        let mut file = File::create(&path).unwrap();
        std::io::Write::write_all(&mut file, b"MZ").unwrap();
        file.set_len(0x3b7ff0 + 1024).unwrap();
        drop(file);
        assert!(HaloBumpPalette::read_guerilla(&path).err().unwrap().to_string().contains("no recognized"));
    }
    #[test]
    fn whole_original_chains_match_individual_reads_without_changing_legacy_protocol(){
        for version in [7,13]{
            let(source,mut inspection)=compatibility_fixture(version,0,0x1234);let mut bytes=std::fs::read(source.path()).unwrap();
            bytes[0x994..0x996].copy_from_slice(&2u16.to_le_bytes());bytes[0x99c..0x9a0].copy_from_slice(&48u32.to_le_bytes());bytes[0x2010..0x2020].fill(2);bytes[0x2020..0x2030].fill(3);
            std::fs::write(source.path(),&bytes).unwrap();inspection.sha256=maps::hash_file(source.path()).unwrap();
            let requests=[OwnedBitmapRequest{bitmap_tag_id:0x1234,image_index:0,mip_level:0}];
            let chain=if version==13{preview_mcc_bitmap_chains(source.path(),&inspection.sha256,&inspection,&requests,Path::new("no-packs"),&Default::default())}else{preview_owned_bitmap_chains_with_resources(source.path(),&inspection.sha256,&inspection,&requests,None)}.unwrap();
            assert_eq!(chain.items.len(),1);assert_eq!(chain.mip_items.len(),2);
            for(level,item)in chain.items.iter().chain(&chain.mip_items).enumerate(){let preview=item.preview.as_ref().unwrap();assert_eq!((item.mip_level,preview.mip_level,preview.mip_levels),(level,level,3));assert_eq!(preview.dds_base64,base64(&dds_top_mip(4>>level,4>>level,"DXT3",&[level as u8+1;16]).unwrap()));}
            let old=preview_owned_bitmap_batch_with_resources(source.path(),&inspection.sha256,&inspection,&requests,None).unwrap();assert!(old.mip_items.is_empty());assert!(serde_json::to_value(old).unwrap().get("mipItems").is_none());
            assert!(preview_owned_bitmap_chains_with_resources(source.path(),&inspection.sha256,&inspection,&[requests[0];25],None).is_err());
            assert!(preview_owned_bitmap_chains_with_resources(source.path(),&inspection.sha256,&inspection,&[requests[0];2],None).is_err());
            assert!(preview_owned_bitmap_chains_with_resources(source.path(),&inspection.sha256,&inspection,&[OwnedBitmapRequest{mip_level:1,..requests[0]}],None).is_err());
            assert!(preview_owned_bitmap_chains_with_resources(source.path(),&"0".repeat(64),&inspection,&requests,None).is_err());assert_eq!(std::fs::read(source.path()).unwrap(),bytes);
        }
        assert!(check_chain_pixel_budget(4096,4096,0).is_ok());assert!(check_chain_pixel_budget(4096,4096,1).is_err());assert!(check_chain_pixel_budget(usize::MAX,2,0).is_err());
    }
    #[test]
    fn indexed_ce_mips_keep_full_original_resource_identity(){
        let(source,inspection,directory,_)=ce_indexed_fixture();let resource=directory.path().join("bitmaps.map");
        let mut bytes=std::fs::read(&resource).unwrap();
        bytes[0x24..0x28].copy_from_slice(&48u32.to_le_bytes());
        bytes[0x140+108+20..0x140+108+22].copy_from_slice(&2u16.to_le_bytes());
        bytes[0x140+108+28..0x140+108+32].copy_from_slice(&48u32.to_le_bytes());
        bytes[0x110..0x120].fill(2);bytes[0x120..0x130].fill(3);
        std::fs::write(&resource,&bytes).unwrap();let pin=maps::hash_file(&resource).unwrap();
        let result=preview_owned_bitmap_mip_with_resources(source.path(),&inspection.sha256,&inspection,0x1234,0,2,Some((&resource,&pin))).unwrap();
        assert_eq!((result.mip_level,result.mip_levels,result.width,result.height),(2,3,1,1));
        assert_eq!(result.dds_base64,base64(&dds_top_mip(1,1,"DXT3",&[3;16]).unwrap()));
        let request=[OwnedBitmapRequest{bitmap_tag_id:0x1234,image_index:0,mip_level:0}];
        let chain=preview_owned_bitmap_chains_with_resources(source.path(),&inspection.sha256,&inspection,&request,Some((&resource,&pin))).unwrap();assert_eq!(chain.mip_items.len(),2);assert_eq!(chain.resource_sha256.as_deref(),Some(pin.as_str()));assert_eq!(chain.mip_items[1].preview.as_ref().unwrap().dds_base64,result.dds_base64);
        let wrong=preview_owned_bitmap_chains_with_resources(source.path(),&inspection.sha256,&inspection,&request,Some((&resource,&"0".repeat(64)))).unwrap();assert!(wrong.items[0].preview.is_none());assert!(wrong.mip_items.is_empty());
        // A valid selected mip must never authorize a forged original image span.
        bytes[0x24..0x28].copy_from_slice(&47u32.to_le_bytes());std::fs::write(&resource,bytes).unwrap();let pin=maps::hash_file(&resource).unwrap();
        assert!(preview_owned_bitmap_mip_with_resources(source.path(),&inspection.sha256,&inspection,0x1234,0,1,Some((&resource,&pin))).is_err());
    }
    #[test] fn bounded_internal_dxt3_and_dds_header() {
        let (bytes,header)=fixture(15,0);
        let (w,h,f,p)=checked_top_mip(&bytes,&header,0x900,0).unwrap();
        assert_eq!((w,h,f,p.len()),(4,4,"DXT3",16));
        let dds=dds_top_mip(w,h,f,&p).unwrap();
        assert_eq!(&dds[..4],b"DDS ");assert_eq!(&dds[84..88],b"DXT3");
        assert_eq!(dds.len(),144);
    }
    fn compatibility_fixture(version:u32,flags:u16,id:u32)->(tempfile::NamedTempFile,MapInspection){
        use crate::maps::{Tag,MeshData};
        let (mut bytes,mut header)=fixture(15,flags);header.version=version;
        let put=|b:&mut[u8],at:usize,v:u32|b[at..at+4].copy_from_slice(&v.to_le_bytes());
        bytes[..4].copy_from_slice(b"daeh");bytes[0x7fc..0x800].copy_from_slice(b"toof");
        put(&mut bytes,4,version);let size=bytes.len()as u32;put(&mut bytes,8,size);
        put(&mut bytes,0x10,0x800);put(&mut bytes,0x14,0x400);put(&mut bytes,0x800,0x40440028);
        bytes[0x20..0x28].copy_from_slice(b"fixture\0");bytes[0x40..0x4a].copy_from_slice(b"synthetic\0");bytes[0x60..0x62].copy_from_slice(&1u16.to_le_bytes());
        let file=tempfile::NamedTempFile::new().unwrap();std::fs::write(file.path(),bytes).unwrap();
        let sha=maps::hash_file(file.path()).unwrap();
        let inspection=MapInspection{authored_object_names:Default::default(),trigger_volumes:vec![],header,sha256:sha,tag_checksum:None,decals:vec![],tags:vec![Tag{id,index:0,class:"bitm".into(),path:"test/bitmap".into(),data_offset:Some(0x900),external:false,fields:vec![],references:vec![],primary_bitmap_status:None,shader_preview:None}],objects:vec![],mesh:MeshData::default(),render_mesh:None,model_meshes:Default::default(),player_starting_profiles:None,encounters:vec![],scripts:vec![],resources:vec![],diagnostics:vec![],scenario_path:"fixture".into()};
        (file,inspection)
    }
    fn ce_indexed_fixture()->(tempfile::NamedTempFile,MapInspection,tempfile::TempDir,String){
        let (source,mut inspection)=compatibility_fixture(609,0x100,0x1234);
        let mut bytes=std::fs::read(source.path()).unwrap();
        let put=|b:&mut[u8],at:usize,v:u32|b[at..at+4].copy_from_slice(&v.to_le_bytes());
        put(&mut bytes,0x80c,1);put(&mut bytes,0x824,0x74616773);
        bytes[0x828..0x82c].copy_from_slice(b"mtib");put(&mut bytes,0x834,0x1234);
        put(&mut bytes,0x838,0x40440200);put(&mut bytes,0x83c,1);put(&mut bytes,0x840,1);
        bytes[0xa00..0xa0c].copy_from_slice(b"test/bitmap\0");
        let mut resource=vec![0u8;1024];
        for(at,value)in[(0,1),(4,0x60),(8,0x20),(12,2),(0x20,0),(0x24,16),(0x28,0x100),(0x2c,20),(0x30,156),(0x34,0x140)]{put(&mut resource,at,value);}
        resource[0x60..0x74].copy_from_slice(b"test/bitmap__pixels\0");resource[0x74..0x80].copy_from_slice(b"test/bitmap\0");
        resource[0x100..0x110].fill(1);
        resource[0x140..0x140+108].copy_from_slice(&bytes[0x900..0x900+108]);
        put(&mut resource,0x140+100,108);
        resource[0x140+108..0x140+156].copy_from_slice(&bytes[0x980..0x980+48]);
        put(&mut resource,0x140+108+24,0x100);
        std::fs::write(source.path(),&bytes).unwrap();inspection.sha256=maps::hash_file(source.path()).unwrap();inspection.tags[0].external=true;inspection.tags[0].data_offset=None;
        let directory=tempfile::tempdir().unwrap();let path=directory.path().join("bitmaps.map");std::fs::write(&path,resource).unwrap();let hash=maps::hash_file(&path).unwrap();
        (source,inspection,directory,hash)
    }
    #[test]
    fn ce_indexed_bitmap_body_requires_native_slot_exact_path_and_pinned_ranges(){
        let (source,inspection,directory,hash)=ce_indexed_fixture();let resource=directory.path().join("bitmaps.map");let requests=[OwnedBitmapRequest {bitmap_tag_id:0x1234,image_index:0, mip_level:0}];
        let run=|inspected:&MapInspection,pin:&str|preview_owned_bitmap_batch_with_resources(source.path(),&inspected.sha256,inspected,&requests,Some((&resource,pin)));
        let batch=run(&inspection,&hash).unwrap();let preview=batch.items[0].preview.as_ref().expect("CE's indexed resource body must decode");
        assert_eq!((preview.width,preview.height,preview.format.as_str()),(4,4,"DXT3"));assert_eq!(preview.source_kind,"verified-resource");assert_eq!(preview.resource_sha256.as_deref(),Some(hash.as_str()));
        assert_eq!(preview.dds_base64,base64(&dds_top_mip(4,4,"DXT3",&[1;16]).unwrap()));
        let report=verify_resource_for_source(source.path(),&inspection.sha256,&inspection,&resource,&hash).unwrap();assert_eq!(report.verified_images,1);
        let wrong_pin=run(&inspection,&"0".repeat(64)).unwrap();assert!(wrong_pin.items[0].preview.is_none());assert!(wrong_pin.items[0].error.is_some());
        let mut forged=inspection.clone();forged.tags[0].index=1;assert!(run(&forged,&hash).unwrap().items[0].preview.is_none());
        let mut wrong=std::fs::read(&resource).unwrap();wrong[0x74..0x80].copy_from_slice(b"test/otherx\0");std::fs::write(&resource,&wrong).unwrap();let pin=maps::hash_file(&resource).unwrap();assert!(run(&inspection,&pin).unwrap().items[0].preview.is_none());
        let mut wrong=std::fs::read(&resource).unwrap();wrong[0x74..0x80].copy_from_slice(b"test/bitmap\0");wrong[0x140+100..0x140+104].copy_from_slice(&0xfffffff0u32.to_le_bytes());std::fs::write(&resource,&wrong).unwrap();let pin=maps::hash_file(&resource).unwrap();assert!(run(&inspection,&pin).unwrap().items[0].preview.is_none());
    }
    #[test]
    fn native_volume_resource_admission_is_independent_of_2d_preview_and_preserves_full_bounds(){
        let (source,inspection,directory,_)=ce_indexed_fixture();
        let path=directory.path().join("bitmaps.map");let original=std::fs::read(&path).unwrap();let mut bytes=original.clone();
        let put=|b:&mut[u8],at:usize,v:u32|b[at..at+4].copy_from_slice(&v.to_le_bytes());
        put(&mut bytes,0x24,32);put(&mut bytes,0x140+108+28,32);
        bytes[0x140+108+8..0x140+108+10].copy_from_slice(&2u16.to_le_bytes());
        bytes[0x140+108+10..0x140+108+12].copy_from_slice(&1u16.to_le_bytes());
        std::fs::write(&path,&bytes).unwrap();let pin=maps::hash_file(&path).unwrap();
        let coverage=verify_resource_for_source(source.path(),&inspection.sha256,&inspection,&path,&pin).unwrap();
        assert_eq!((coverage.verified_images,coverage.volume_images,coverage.unsupported_images,coverage.missing_or_mismatched_images),(1,1,0,0));
        let request=[OwnedBitmapRequest {bitmap_tag_id:0x1234,image_index:0, mip_level:0}];
        let batch=preview_owned_bitmap_batch_with_resources(source.path(),&inspection.sha256,&inspection,&request,Some((&path,&pin))).unwrap();
        assert!(batch.items[0].preview.is_none());assert!(batch.items[0].error.is_some());
        // A valid top slice cannot authorize missing volume slices, even with
        // an explicitly repinned resource hash or a malformed depth field.
        for (at,value) in [(0x24,16),(0x140+108+28,16),(0x140+108+24,0x120)] {
            let mut invalid=bytes.clone();put(&mut invalid,at,value);std::fs::write(&path,&invalid).unwrap();let changed=maps::hash_file(&path).unwrap();
            assert!(verify_resource_for_source(source.path(),&inspection.sha256,&inspection,&path,&changed).is_err());
        }
        let mut invalid=bytes.clone();invalid[0x140+108+8..0x140+108+10].copy_from_slice(&0u16.to_le_bytes());
        std::fs::write(&path,&invalid).unwrap();let changed=maps::hash_file(&path).unwrap();assert!(verify_resource_for_source(source.path(),&inspection.sha256,&inspection,&path,&changed).is_err());
        assert_eq!(maps::hash_file(source.path()).unwrap(),inspection.sha256);
    }
    #[test]
    fn ce_indexed_cube_preserves_distinct_faces_and_metadata_budgets(){
        let (source,inspection,directory,_)=ce_indexed_fixture();
        let resource=directory.path().join("bitmaps.map");let mut bytes=std::fs::read(&resource).unwrap();
        let put=|b:&mut[u8],at:usize,v:u32|b[at..at+4].copy_from_slice(&v.to_le_bytes());
        put(&mut bytes,0x24,96);put(&mut bytes,0x28,0x300);
        bytes[0x140+108+10..0x140+108+12].copy_from_slice(&2u16.to_le_bytes());
        put(&mut bytes,0x140+108+24,0x300);put(&mut bytes,0x140+108+28,96);
        for face in 0..6 {bytes[0x300+face*16..0x310+face*16].fill(face as u8);}
        std::fs::write(&resource,&bytes).unwrap();let pin=maps::hash_file(&resource).unwrap();
        let cube=preview_owned_cube(source.path(),&inspection.sha256,&inspection,0x1234,Some((&resource,&pin))).unwrap();
        for (face,image) in cube.faces.iter().enumerate(){assert_eq!(image.dds_base64,base64(&dds_top_mip(4,4,"DXT3",&[face as u8;16]).unwrap()));}
        let (mut file,index)=crate::resource_map::open_verified(&resource,&pin).unwrap();
        let mut spent=16*1024*1024-100;
        assert!(crate::resource_map::read_indexed_bitmap_metadata(&mut file,&index,"test/bitmap",1,&mut spent).is_err());
        let mut spent=0;assert!(crate::resource_map::read_indexed_bitmap_metadata(&mut file,&index,"test/bitmap",2,&mut spent).is_err());
        // A freshly pinned malformed body must still fail; a valid hash alone
        // never authorizes an oversized or truncated metadata interpretation.
        put(&mut bytes,0x140+96,MAX_IMAGES_PER_TAG as u32+1);
        std::fs::write(&resource,&bytes).unwrap();let changed=maps::hash_file(&resource).unwrap();
        assert!(preview_owned_cube(source.path(),&inspection.sha256,&inspection,0x1234,Some((&resource,&changed))).is_err());
        assert!(preview_owned_cube(source.path(),&inspection.sha256,&inspection,0x1234,Some((&resource,&pin))).is_err());
    }
    #[test] fn compatible_previews_require_unique_native_paths_layouts_and_unchanged_snapshots(){
        let (a,source)=compatibility_fixture(7,0x100,1);let(b,mut runtime)=compatibility_fixture(13,0,9);
        runtime.tags[0].path="TEST\\BITMAP".into();
        let request=OwnedBitmapRequest {bitmap_tag_id:1,image_index:0, mip_level:0};
        let matches=compatible_runtime_targets(a.path(),&source,b.path(),&runtime,&[request]).unwrap();
        assert_eq!(matches.len(),1);assert_eq!((matches[0].source_bitmap_tag_id,matches[0].bitmap_tag_id,matches[0].width,matches[0].format.as_str()),(1,9,4,"DXT3"));
        let mut duplicate=runtime.clone();let mut tag=duplicate.tags[0].clone();tag.id=10;duplicate.tags.push(tag);
        assert!(compatible_runtime_targets(a.path(),&source,b.path(),&duplicate,&[request]).unwrap().is_empty());
        let mut wrong=runtime.clone();wrong.tags[0].path="test/other".into();
        assert!(compatible_runtime_targets(a.path(),&source,b.path(),&wrong,&[request]).unwrap().is_empty());
        assert!(compatible_runtime_targets(a.path(),&source,b.path(),&runtime,&[request,request]).is_err());
        let mut bytes=std::fs::read(b.path()).unwrap();bytes[0x984..0x986].copy_from_slice(&8u16.to_le_bytes());std::fs::write(b.path(),&bytes).unwrap();
        assert!(compatible_runtime_targets(a.path(),&source,b.path(),&runtime,&[request]).is_err());
        runtime.sha256=maps::hash_file(b.path()).unwrap();
        assert!(compatible_runtime_targets(a.path(),&source,b.path(),&runtime,&[request]).unwrap().is_empty());
        assert_eq!(maps::hash_file(a.path()).unwrap(),source.sha256);
    }
    #[test] fn compatible_previews_never_replace_embedded_images_or_guess_unsupported_layouts(){
        let (a,source)=compatibility_fixture(7,0,1);let (b,runtime)=compatibility_fixture(13,0,9);
        let request=OwnedBitmapRequest {bitmap_tag_id:1,image_index:0, mip_level:0};
        assert!(compatible_runtime_targets(a.path(),&source,b.path(),&runtime,&[request]).unwrap().is_empty());
        let (a,mut source)=compatibility_fixture(7,0x100,1);let mut bytes=std::fs::read(a.path()).unwrap();
        bytes[0x98a..0x98c].copy_from_slice(&2u16.to_le_bytes());std::fs::write(a.path(),&bytes).unwrap();source.sha256=maps::hash_file(a.path()).unwrap();
        assert!(compatible_runtime_targets(a.path(),&source,b.path(),&runtime,&[request]).unwrap().is_empty());
    }
    #[test] fn self_contained_mcc_images_need_no_installed_pack(){
        use crate::maps::{MapInspection,Tag,MeshData};
        let(mut bytes,mut header)=fixture(15,0);header.version=13;
        let put=|b:&mut[u8],at:usize,v:u32|b[at..at+4].copy_from_slice(&v.to_le_bytes());
        bytes[..4].copy_from_slice(b"daeh");bytes[0x7fc..0x800].copy_from_slice(b"toof");put(&mut bytes,4,13);let size=bytes.len()as u32;put(&mut bytes,8,size);put(&mut bytes,0x10,0x800);put(&mut bytes,0x14,0x400);put(&mut bytes,0x800,0x40440028);bytes[0x20..0x28].copy_from_slice(b"fixture\0");bytes[0x40..0x4a].copy_from_slice(b"synthetic\0");bytes[0x60..0x62].copy_from_slice(&1u16.to_le_bytes());
        let file=tempfile::NamedTempFile::new().unwrap();std::fs::write(file.path(),bytes).unwrap();let sha=maps::hash_file(file.path()).unwrap();let i=MapInspection{authored_object_names:Default::default(),trigger_volumes:vec![],header,sha256:sha.clone(),tag_checksum:None,decals:vec![],tags:vec![Tag{id:0x1234,index:0,class:"bitm".into(),path:"test/bitmap".into(),data_offset:Some(0x900),external:false,fields:vec![],references:vec![],primary_bitmap_status:None,shader_preview:None}],objects:vec![],mesh:MeshData::default(),render_mesh:None,model_meshes:Default::default(),player_starting_profiles:None,encounters:vec![],scripts:vec![],resources:vec![],diagnostics:vec![],scenario_path:"fixture".into()};
        assert!(!mcc_uses_external_bitmaps(file.path(),&sha,&i).unwrap());let batch=preview_mcc_bitmap_batch(file.path(),&sha,&i,&[OwnedBitmapRequest {bitmap_tag_id:0x1234,image_index:0, mip_level:0}],Path::new("no-installed-packs"),&Default::default()).unwrap();assert_eq!(batch.resource_sha256,None);assert_eq!(batch.items[0].preview.as_ref().unwrap().source_kind,"internal-cache");
    }
    #[test] fn alpha_and_luminance_dds_preserve_channel_layout() {
        for (format,name,stride,flags,red,alpha) in [(0,"A8",1,2,0,0xff),(1,"Y8",1,0x20000,0xff,0),(3,"A8Y8",2,0x20001,0xff,0xff00)] {
            let (mut bytes,header)=fixture(format,0);
            bytes[0x980+28..0x980+32].copy_from_slice(&(16u32*stride).to_le_bytes());
            let (w,h,f,p)=checked_top_mip(&bytes,&header,0x900,0).unwrap();
            assert_eq!((w,h,f,p.len()),(4,4,name,16*stride as usize));
            let dds=dds_top_mip(w,h,f,&p).unwrap();
            let r=Reader(&dds);assert_eq!(r.u32(80).unwrap(),flags);assert_eq!(r.u32(92).unwrap(),red);assert_eq!(r.u32(104).unwrap(),alpha);
        }
    }
    #[test] fn bounded_bgra_top_mip_and_alpha_masks() {
        let (mut bytes, header) = fixture(11,0);
        bytes[0x980+28..0x980+32].copy_from_slice(&64u32.to_le_bytes());
        bytes[0x2000..0x2040].fill(42);
        let (w,h,f,p)=checked_top_mip(&bytes,&header,0x900,0).unwrap();
        assert_eq!((w,h,f,p.len()),(4,4,"BGRA8",64));
        let dds=dds_top_mip(w,h,f,&p).unwrap();
        assert_eq!(u32::from_le_bytes(dds[92..96].try_into().unwrap()),0x00ff0000);
        assert_eq!(u32::from_le_bytes(dds[104..108].try_into().unwrap()),0xff000000);
        assert_eq!(dds.len(),192);
        let (mut bytes, header) = fixture(10,0);
        bytes[0x980+28..0x980+32].copy_from_slice(&64u32.to_le_bytes());
        let (_,_,f,p)=checked_top_mip(&bytes,&header,0x900,0).unwrap();
        let dds=dds_top_mip(4,4,f,&p).unwrap();
        assert_eq!(f,"BGRX8");
        assert_eq!(u32::from_le_bytes(dds[104..108].try_into().unwrap()),0);
    }
    #[test] fn packed_color_headers_preserve_the_native_alpha_precision_and_reject_truncation(){
        for (format,name,red,green,blue,alpha)in[(8,"A1R5G5B5",0x7c00,0x03e0,0x001f,0x8000),(9,"A4R4G4B4",0x0f00,0x00f0,0x000f,0xf000)]{
            let (mut bytes,header)=fixture(format,0);
            bytes[0x980+28..0x980+32].copy_from_slice(&32u32.to_le_bytes());
            let (w,h,f,pixels)=checked_top_mip(&bytes,&header,0x900,0).unwrap();
            assert_eq!((w,h,f,pixels.len()),(4,4,name,32));
            let dds=dds_top_mip(w,h,f,&pixels).unwrap();let reader=Reader(&dds);
            for (at,expected)in[(20,8),(80,0x41),(88,16),(92,red),(96,green),(100,blue),(104,alpha)]{assert_eq!(reader.u32(at).unwrap(),expected);}
            bytes[0x980+28..0x980+32].copy_from_slice(&31u32.to_le_bytes());
            assert!(checked_top_mip(&bytes,&header,0x900,0).is_err());
        }
    }
    #[test] fn rejects_resource_swizzle_and_overflow() {
        let (b,h)=fixture(15,0x100);assert!(checked_top_mip(&b,&h,0x900,0).is_err());
        let (b,h)=fixture(15,0x8);assert!(checked_top_mip(&b,&h,0x900,0).is_err());
        let (mut b,h)=fixture(15,0);
        b[0x980+24..0x980+28].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(checked_top_mip(&b,&h,0x900,0).is_err());
    }
    #[test] fn preserved_cache_identity_is_required_even_for_valid_raw_pixels() {
        use crate::maps::{MapInspection, Tag, MeshData};
        use sha2::{Digest, Sha256};
        use std::io::Write;
        let (mut bytes, mut header) = fixture(15, 0);
        // A synthetic classic PC cache header. The unit test never uses an
        // installed map or any copyrighted source bytes.
        bytes[0..4].copy_from_slice(b"daeh");
        bytes[0x7fc..0x800].copy_from_slice(b"toof");
        bytes[4..8].copy_from_slice(&7u32.to_le_bytes());
        let full_len = bytes.len() as u32;
        bytes[8..12].copy_from_slice(&full_len.to_le_bytes());
        bytes[0x10..0x14].copy_from_slice(&0x800u32.to_le_bytes());
        bytes[0x14..0x18].copy_from_slice(&0x400u32.to_le_bytes());
        bytes[0x20..0x28].copy_from_slice(b"fixture\0");
        bytes[0x40..0x4a].copy_from_slice(b"synthetic\0");
        bytes[0x60..0x62].copy_from_slice(&1u16.to_le_bytes());
        header.name = "fixture".into();
        let expected = crate::hex_bytes(Sha256::digest(&bytes));
        let file = tempfile::NamedTempFile::new().unwrap();
        let mut writer = file.reopen().unwrap();
        writer.write_all(&bytes).unwrap();
        writer.sync_all().unwrap();
        let inspection = MapInspection { authored_object_names: Default::default(), trigger_volumes: vec![], tag_checksum:None, decals:vec![],
            header, sha256:expected.clone(),
            tags:vec![Tag{id:0x1234,index:0,class:"bitm".into(),path:"test/bitmap".into(),
                data_offset:Some(0x900),external:false,fields:vec![],references:vec![],primary_bitmap_status:None,shader_preview:None}],
            objects:vec![],mesh:MeshData::default(),render_mesh:None,model_meshes:Default::default(),
            player_starting_profiles:None,encounters:vec![],scripts:vec![],resources:vec![],diagnostics:vec![],scenario_path:"test".into(),
        };
        let good = preview_owned_bitmap(file.path(), &expected, &inspection, 0x1234, 0).unwrap();
        assert_eq!((good.width,good.height,good.format.as_str()),(4,4,"DXT3"));
        assert_eq!(good.source_sha256,expected);
        assert_eq!(good.dds_base64.len(),192);
        assert!(preview_owned_bitmap(file.path(), &expected, &inspection, 0x9999, 0).is_err());
        assert!(preview_owned_bitmap(file.path(), &"a".repeat(64), &inspection, 0x1234, 0).is_err());
        // Replacing the cache after the inspection refuses the preview.
        let mut changed = bytes;
        changed[0x2000] ^= 1;
        std::fs::write(file.path(), changed).unwrap();
        assert!(preview_owned_bitmap(file.path(), &expected, &inspection, 0x1234, 0).is_err());
    }
    #[test] fn external_raw_pixel_preview_requires_pinned_exact_index_entry() {
        use crate::maps::{MapInspection, Tag, MeshData};
        use sha2::{Digest, Sha256};
        use std::io::Write;
        let (mut cache, header) = fixture(15, 0x100);
        cache[0..4].copy_from_slice(b"daeh");
        cache[0x7fc..0x800].copy_from_slice(b"toof");
        cache[4..8].copy_from_slice(&7u32.to_le_bytes());
        let cache_len=cache.len() as u32;
        cache[8..12].copy_from_slice(&cache_len.to_le_bytes());
        cache[0x10..0x14].copy_from_slice(&0x800u32.to_le_bytes());
        cache[0x14..0x18].copy_from_slice(&0x400u32.to_le_bytes());
        cache[0x20..0x28].copy_from_slice(b"fixture\0");
        cache[0x40..0x4a].copy_from_slice(b"synthetic\0");
        cache[0x60..0x62].copy_from_slice(&1u16.to_le_bytes());
        // Synthetic external DXT3 pixels are known to occupy a unique indexed
        // span at 0x300 in the resource, NOT the map's original raw area.
        cache[0x980+24..0x980+28].copy_from_slice(&0x300u32.to_le_bytes());
        let expected=crate::hex_bytes(Sha256::digest(&cache));
        let cache_file=tempfile::NamedTempFile::new().unwrap();
        cache_file.reopen().unwrap().write_all(&cache).unwrap();
        let inspection = MapInspection { authored_object_names: Default::default(), trigger_volumes: vec![], tag_checksum:None, decals:vec![],
            header,sha256:expected.clone(),tags:vec![Tag {
                id:0x1234,index:0,class:"bitm".into(),path:"test/bitmap".into(),
                data_offset:Some(0x900),external:false,fields:vec![],references:vec![],primary_bitmap_status:None,shader_preview:None,
            }],objects:vec![],mesh:MeshData::default(),render_mesh:None,model_meshes:Default::default(),
            player_starting_profiles:None,encounters:vec![],scripts:vec![],resources:vec![],diagnostics:vec![],scenario_path:"fixture".into(),
        };
        let dir=tempfile::tempdir().unwrap();
        let resource_path=dir.path().join("bitmaps.map");
        let mut resource=vec![0u8;0x500];
        let set32=|bytes:&mut [u8],at:usize,v:u32|bytes[at..at+4].copy_from_slice(&v.to_le_bytes());
        set32(&mut resource,0,1);set32(&mut resource,4,0x100);
        set32(&mut resource,8,0x40);set32(&mut resource,12,1);
        set32(&mut resource,0x40,0);set32(&mut resource,0x44,64);
        set32(&mut resource,0x48,0x300);
        resource[0x100..0x10e].copy_from_slice(b"test\\bitmap_0\0");
        resource[0x300..0x310].fill(0x42);
        std::fs::write(&resource_path,&resource).unwrap();
        let resource_hash=crate::hex_bytes(Sha256::digest(&resource));
        assert!(preview_owned_bitmap(cache_file.path(),&expected,&inspection,0x1234,0).is_err());
        let result=preview_owned_bitmap_with_resources(cache_file.path(),&expected,&inspection,
            0x1234,0,Some((&resource_path,&resource_hash))).unwrap();
        assert_eq!(result.source_kind,"verified-resource");
        assert_eq!(result.resource_sha256,Some(resource_hash.clone()));
        assert!(preview_owned_bitmap_with_resources(cache_file.path(),&expected,&inspection,
            0x1234,0,Some((&resource_path,&"0".repeat(64)))).is_err());
        // A present-but-unrelated index path cannot be substituted.
        resource[0x100..0x10b].copy_from_slice(b"test\\other\0");
        std::fs::write(&resource_path,&resource).unwrap();
        let changed_hash=crate::hex_bytes(Sha256::digest(&resource));
        assert!(preview_owned_bitmap_with_resources(cache_file.path(),&expected,&inspection,
            0x1234,0,Some((&resource_path,&changed_hash))).is_err());
    }
    #[test] fn base64_known_vectors() {
        assert_eq!(base64(b"Man"),"TWFu");assert_eq!(base64(b"M"),"TQ==");
        assert_eq!(base64(b"Ma"),"TWE=");assert_eq!(base64(b""),"");
    }

    #[test]
    fn two_external_pages_use_exact_pinned_resource_and_refuse_tampering() {
        use crate::maps::{MapInspection, Tag, MeshData};
        use sha2::{Digest, Sha256};
        let (mut bytes, header) = fixture(15, 0x100);
        bytes[0..4].copy_from_slice(b"daeh");
        bytes[0x7fc..0x800].copy_from_slice(b"toof");
        bytes[4..8].copy_from_slice(&7u32.to_le_bytes());
        let fixture_length = bytes.len() as u32;
        bytes[8..12].copy_from_slice(&fixture_length.to_le_bytes());
        bytes[0x10..0x14].copy_from_slice(&0x800u32.to_le_bytes());
        bytes[0x14..0x18].copy_from_slice(&0x400u32.to_le_bytes());
        bytes[0x20..0x28].copy_from_slice(b"fixture\0");
        bytes[0x40..0x4a].copy_from_slice(b"synthetic\0");
        bytes[0x60..0x62].copy_from_slice(&1u16.to_le_bytes());
        bytes[0x900+0x60..0x900+0x64].copy_from_slice(&2u32.to_le_bytes());
        bytes[0x980+24..0x980+28].copy_from_slice(&0x300u32.to_le_bytes());
        bytes[0x9b0..0x9b4].copy_from_slice(b"mtib");
        bytes[0x9b4..0x9b6].copy_from_slice(&4u16.to_le_bytes());
        bytes[0x9b6..0x9b8].copy_from_slice(&4u16.to_le_bytes());
        bytes[0x9b8..0x9ba].copy_from_slice(&1u16.to_le_bytes());
        bytes[0x9bc..0x9be].copy_from_slice(&15u16.to_le_bytes());
        bytes[0x9be..0x9c0].copy_from_slice(&0x100u16.to_le_bytes());
        bytes[0x9b0+24..0x9b0+28].copy_from_slice(&0x310u32.to_le_bytes());
        bytes[0x9b0+28..0x9b0+32].copy_from_slice(&16u32.to_le_bytes());
        let expected=crate::hex_bytes(Sha256::digest(&bytes));
        let map=tempfile::NamedTempFile::new().unwrap();
        std::fs::write(map.path(),&bytes).unwrap();
        let inspected=MapInspection { authored_object_names: Default::default(), trigger_volumes: vec![], tag_checksum:None, decals:vec![],
            header,sha256:expected.clone(),tags:vec![Tag {
                id:0x1234,index:0,class:"bitm".into(),path:"test/bitmap".into(),
                data_offset:Some(0x900),external:false,fields:vec![],references:vec![],primary_bitmap_status:None,shader_preview:None,
            }],objects:vec![],mesh:MeshData::default(),render_mesh:None,model_meshes:Default::default(),
            player_starting_profiles:None,encounters:vec![],scripts:vec![],resources:vec![],diagnostics:vec![],scenario_path:"fixture".into(),
        };
        let dir=tempfile::tempdir().unwrap();
        let path=dir.path().join("bitmaps.map");
        let mut resource=vec![0u8;0x500];
        let put=|b:&mut [u8],at:usize,v:u32|b[at..at+4].copy_from_slice(&v.to_le_bytes());
        put(&mut resource,0,1);put(&mut resource,4,0x100);put(&mut resource,8,0x40);put(&mut resource,12,2);
        put(&mut resource,0x40,0);put(&mut resource,0x44,16);put(&mut resource,0x48,0x300);
        resource[0x100..0x10e].copy_from_slice(b"test\\bitmap_0\0");
        put(&mut resource,0x4c,14);put(&mut resource,0x50,16);put(&mut resource,0x54,0x310);
        resource[0x10e..0x11c].copy_from_slice(b"test\\bitmap_1\0");
        resource[0x300..0x310].fill(0x51);
        resource[0x310..0x320].fill(0x62);
        std::fs::write(&path,&resource).unwrap();
        let resource_hash=crate::hex_bytes(Sha256::digest(&resource));
        let requests=[OwnedBitmapRequest {bitmap_tag_id:0x1234,image_index:0, mip_level:0},
            OwnedBitmapRequest {bitmap_tag_id:0x1234,image_index:1, mip_level:0}];
        let report=preview_owned_bitmap_batch_with_resources(
            map.path(),&expected,&inspected,&requests,Some((&path,&resource_hash)),
        ).unwrap();
        assert_eq!(report.items.len(),2);
        assert!(report.items.iter().all(|item| item.preview.as_ref().is_some_and(|p|
            p.source_kind=="verified-resource" && p.resource_sha256.as_deref()==Some(resource_hash.as_str()))));
        assert_ne!(report.items[0].preview.as_ref().unwrap().dds_base64,
            report.items[1].preview.as_ref().unwrap().dds_base64);
        resource[0x310]^=1;
        std::fs::write(&path,&resource).unwrap();
        let changed=preview_owned_bitmap_batch_with_resources(
            map.path(),&expected,&inspected,&requests,Some((&path,&resource_hash)),
        ).unwrap();
        assert!(changed.items.iter().all(|item| item.preview.is_none()));
        assert_eq!(std::fs::read(map.path()).unwrap(),bytes);
    }

    #[test]
    fn single_snapshot_batch_is_bounded_ordered_and_read_only() {
        use crate::maps::{MapInspection, Tag, MeshData};
        use sha2::{Digest, Sha256};
        let (mut bytes, header) = fixture(15, 0);
        bytes[0..4].copy_from_slice(b"daeh");
        bytes[0x7fc..0x800].copy_from_slice(b"toof");
        bytes[4..8].copy_from_slice(&7u32.to_le_bytes());
        let fixture_length = bytes.len() as u32;
        bytes[8..12].copy_from_slice(&fixture_length.to_le_bytes());
        bytes[0x10..0x14].copy_from_slice(&0x800u32.to_le_bytes());
        bytes[0x14..0x18].copy_from_slice(&0x400u32.to_le_bytes());
        bytes[0x20..0x28].copy_from_slice(b"fixture\0");
        bytes[0x40..0x4a].copy_from_slice(b"synthetic\0");
        bytes[0x60..0x62].copy_from_slice(&1u16.to_le_bytes());
        let expected = crate::hex_bytes(Sha256::digest(&bytes));
        let file = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(file.path(), &bytes).unwrap();
        let inspected = MapInspection { authored_object_names: Default::default(), trigger_volumes: vec![], tag_checksum:None, decals:vec![],
            header, sha256: expected.clone(), tags: vec![Tag {
                id: 0x1234, index: 0, class: "bitm".into(), path: "test/bitmap".into(),
                data_offset: Some(0x900), external: false, fields: vec![], references: vec![],
                primary_bitmap_status:None,shader_preview:None,
            }], objects:vec![], mesh:MeshData::default(), render_mesh:None,
            model_meshes:Default::default(), player_starting_profiles:None,encounters:vec![], scripts:vec![],
            resources:vec![], diagnostics:vec![], scenario_path:"test".into(),
        };
        let req = [
            OwnedBitmapRequest { bitmap_tag_id:0x1234, image_index:0, mip_level:0},
            OwnedBitmapRequest { bitmap_tag_id:0x1234, image_index:1, mip_level:0},
            OwnedBitmapRequest { bitmap_tag_id:0x4567, image_index:0, mip_level:0},
        ];
        let batch = preview_owned_bitmap_batch_with_resources(
            file.path(), &expected, &inspected, &req, None,
        ).unwrap();
        assert_eq!(batch.items.len(), 3);
        assert_eq!(batch.items[0].preview.as_ref().unwrap().format, "DXT3");
        assert_eq!(batch.items[0].preview.as_ref().unwrap().source_sha256, expected);
        assert!(batch.items[1].preview.is_none());
        assert!(batch.items[2].preview.is_none());
        assert_eq!(std::fs::read(file.path()).unwrap(), bytes);
        assert!(preview_owned_bitmap_batch_with_resources(
            file.path(), &expected, &inspected, &[req[0],req[0]], None,
        ).is_err());
        assert!(preview_owned_bitmap_batch_with_resources(
            file.path(), &"0".repeat(64), &inspected, &req, None,
        ).is_err());
        assert!(preview_owned_bitmap_batch_with_resources(
            file.path(), &expected, &inspected, &[], None,
        ).is_err());
    }
    #[test]
    fn reflection_cube_reads_all_six_level_zero_faces_and_rejects_a_short_declared_span(){
        use crate::maps::{MapInspection,Tag,MeshData};
        let (mut bytes,mut header)=fixture(15,0);
        bytes.resize(0x2200,0);header.name="fixture".into();
        bytes[..4].copy_from_slice(b"daeh");bytes[0x7fc..0x800].copy_from_slice(b"toof");
        for (at,value)in [(4,7),(8,bytes.len()as u32),(0x10,0x800),(0x14,0x400)]{bytes[at..at+4].copy_from_slice(&value.to_le_bytes());}
        bytes[0x20..0x28].copy_from_slice(b"fixture\0");bytes[0x40..0x4a].copy_from_slice(b"synthetic\0");bytes[0x60..0x62].copy_from_slice(&1u16.to_le_bytes());
        bytes[0x98a..0x98c].copy_from_slice(&2u16.to_le_bytes());bytes[0x99c..0x9a0].copy_from_slice(&96u32.to_le_bytes());
        for face in 0..6 {bytes[0x2000+face*16..0x2010+face*16].fill(face as u8);}
        let file=tempfile::NamedTempFile::new().unwrap();std::fs::write(file.path(),&bytes).unwrap();let sha=maps::hash_file(file.path()).unwrap();
        let mut inspection=MapInspection{authored_object_names:Default::default(),trigger_volumes:vec![],header,sha256:sha.clone(),tag_checksum:None,decals:vec![],tags:vec![Tag{id:0x1234,index:0,class:"bitm".into(),path:"test/bitmap".into(),data_offset:Some(0x900),external:false,fields:vec![],references:vec![],primary_bitmap_status:None,shader_preview:None}],objects:vec![],mesh:MeshData::default(),render_mesh:None,model_meshes:Default::default(),player_starting_profiles:None,encounters:vec![],scripts:vec![],resources:vec![],diagnostics:vec![],scenario_path:"fixture".into()};
        let cube=preview_owned_cube(file.path(),&sha,&inspection,0x1234,None).unwrap();assert_eq!(cube.faces.len(),6);
        for (face,image)in cube.faces.iter().enumerate(){assert_eq!(image.dds_base64,base64(&dds_top_mip(4,4,"DXT3",&vec![face as u8;16]).unwrap()));}
        assert!(preview_owned_bitmap(file.path(),&sha,&inspection,0x1234,0).is_err());
        bytes[0x99c..0x9a0].copy_from_slice(&16u32.to_le_bytes());std::fs::write(file.path(),bytes).unwrap();let changed=maps::hash_file(file.path()).unwrap();inspection.sha256=changed.clone();
        assert!(preview_owned_cube(file.path(),&changed,&inspection,0x1234,None).is_err());assert!(preview_owned_cube(file.path(),&sha,&inspection,0x1234,None).is_err());
    }


    // Synthetic cache payloads deliberately give each face/level distinct
    // bytes. This checks native addressing independently of the DDS decoder.
    fn cube_chain_fixture(version:u32)->(tempfile::NamedTempFile,MapInspection) {
        let (file,mut inspection)=compatibility_fixture(version,0,17);
        let mut bytes=std::fs::read(file.path()).unwrap();
        if version==5{bytes[0x964..0x968].copy_from_slice(&0x803a6180u32.to_le_bytes());}
        bytes[0x984..0x986].copy_from_slice(&8u16.to_le_bytes());
        bytes[0x986..0x988].copy_from_slice(&8u16.to_le_bytes());
        bytes[0x98a..0x98c].copy_from_slice(&2u16.to_le_bytes());
        bytes[0x994..0x996].copy_from_slice(&3u16.to_le_bytes());
        bytes[0x99c..0x9a0].copy_from_slice(&(if version==5{768u32}else{672}).to_le_bytes());
        let spans=if version==5{vec![(0,64),(64,16)]}else{vec![(0,64),(64,16),(80,16),(96,16)]};
        for (level,(offset,size)) in spans.into_iter().enumerate() {for face in 0..6 {
            let at=0x2000+if version==5{face*128+offset}else{offset*6+face*size};
            bytes[at..at+size].fill((level*6+face+1)as u8);
        }}
        std::fs::write(file.path(),bytes).unwrap();inspection.sha256=maps::hash_file(file.path()).unwrap();
        (file,inspection)
    }
    #[test]
    fn original_cube_chains_preserve_pc_mip_major_and_xbox_padded_face_major_bytes() {
        for version in [7,13,5] {
            let (file,inspection)=cube_chain_fixture(version);
            let original=std::fs::read(file.path()).unwrap();
            let cube=preview_owned_cube_with_mips(file.path(),&inspection.sha256,&inspection,17,None,true).unwrap();
            let count=if version==5{2}else{4};
            assert_eq!(cube.mip_faces.len(),count-1);
            for (level,faces) in std::iter::once(&cube.faces).chain(&cube.mip_faces).enumerate(){
                assert_eq!(faces.len(),6);
                for (face,image)in faces.iter().enumerate(){
                    let native_face=if version==5{match face{1=>2,2=>1,_=>face}}else{face};
                    let edge=8u16>>level;let size=if level==0{64}else{16};
                    assert_eq!((image.width,image.height,image.mip_level,image.mip_levels),(edge,edge,level,count));
                    assert_eq!(image.native_mipmaps,Some(3));assert_eq!(image.image_count,1);
                    assert_eq!(image.source_sha256,inspection.sha256);
                    assert_eq!(image.dds_base64,base64(&dds_top_mip(edge,edge,"DXT3",&vec![(level*6+native_face+1)as u8;size]).unwrap()));
                }
            }
            let legacy=preview_owned_cube(file.path(),&inspection.sha256,&inspection,17,None).unwrap();
            assert!(legacy.mip_faces.is_empty());assert_eq!(legacy.faces[0].mip_levels,1);
            assert!(serde_json::to_value(&legacy).unwrap().get("mipFaces").is_none());
            for face in 0..6{assert_eq!(legacy.faces[face].dds_base64,cube.faces[face].dds_base64);}
            assert_eq!(std::fs::read(file.path()).unwrap(),original);
            for ids in [&[][..],&[17,17],&[17,18,19,20,21]]{assert!(preview_owned_cube_batch_with_mips(file.path(),&inspection.sha256,&inspection,ids,None,true).is_err());}
            assert!(preview_owned_cube_with_mips(file.path(),&"0".repeat(64),&inspection,17,None,true).is_err());
        }
    }
    #[test]
    fn original_xbox_cube_unswizzles_each_level_without_losing_rgb_under_zero_alpha() {
        let(file,mut inspection)=cube_chain_fixture(5);let mut bytes=std::fs::read(file.path()).unwrap();
        for at in [0x984,0x986]{bytes[at..at+2].copy_from_slice(&4u16.to_le_bytes());}
        bytes[0x98c..0x98e].copy_from_slice(&11u16.to_le_bytes());
        bytes[0x98e..0x990].copy_from_slice(&8u16.to_le_bytes());bytes[0x994..0x996].copy_from_slice(&2u16.to_le_bytes());
        let mut expected=vec![vec![Vec::new();6];3];
        for (level,edge,offset)in [(0usize,4usize,0usize),(1,2,64),(2,1,80)]{for face in 0..6 {for y in 0..edge{for x in 0..edge{
            let rgba=[(face*30+x)as u8,(level*50+y)as u8,(x+y)as u8,0];
            expected[level][face].extend_from_slice(&rgba);
            let morton=(x&1)|((y&1)<<1)|((x&2)<<1)|((y&2)<<2);
            let at=0x2000+face*128+offset+morton*4;bytes[at..at+4].copy_from_slice(&rgba);
        }}}}
        std::fs::write(file.path(),&bytes).unwrap();inspection.sha256=maps::hash_file(file.path()).unwrap();
        let cube=preview_owned_cube_with_mips(file.path(),&inspection.sha256,&inspection,17,None,true).unwrap();
        for(level,faces)in std::iter::once(&cube.faces).chain(&cube.mip_faces).enumerate(){for(face,image)in faces.iter().enumerate(){
            let native=match face{1=>2,2=>1,_=>face};let edge=4>>level;
            assert_eq!(image.dds_base64,base64(&dds_top_mip(edge,edge,"BGRA8",&expected[level][native]).unwrap()));
        }}
        assert_eq!(std::fs::read(file.path()).unwrap(),bytes);
    }
    #[test]
    fn original_cube_chain_refuses_truncated_lower_faces_and_excessive_decoded_budget() {
        let (file,mut inspection)=cube_chain_fixture(7);let original=std::fs::read(file.path()).unwrap();
        let mut bytes=original.clone();bytes[0x99c..0x9a0].copy_from_slice(&384u32.to_le_bytes());
        std::fs::write(file.path(),&bytes).unwrap();inspection.sha256=maps::hash_file(file.path()).unwrap();
        assert!(preview_owned_cube(file.path(),&inspection.sha256,&inspection,17,None).is_ok());
        assert!(preview_owned_cube_with_mips(file.path(),&inspection.sha256,&inspection,17,None,true).is_err());
        // A declared whole chain cannot read beyond the actual cache snapshot.
        let mut bytes=original.clone();bytes.truncate(0x2000+671);let size=bytes.len()as u32;bytes[8..12].copy_from_slice(&size.to_le_bytes());
        std::fs::write(file.path(),&bytes).unwrap();inspection.sha256=maps::hash_file(file.path()).unwrap();
        assert!(preview_owned_cube_with_mips(file.path(),&inspection.sha256,&inspection,17,None,true).is_err());
        let mut bytes=original;
        for at in [0x984,0x986]{bytes[at..at+2].copy_from_slice(&1024u16.to_le_bytes());}
        bytes[0x98c..0x98e].copy_from_slice(&14u16.to_le_bytes());bytes[0x994..0x996].fill(0);
        bytes[0x99c..0x9a0].copy_from_slice(&(6u32*1024*1024/2).to_le_bytes());
        std::fs::write(file.path(),&bytes).unwrap();inspection.sha256=maps::hash_file(file.path()).unwrap();
        let error=preview_owned_cube_with_mips(file.path(),&inspection.sha256,&inspection,17,None,true).err().unwrap().to_string();
        assert!(error.contains("16 MiB decoded budget"),"{error}");
    }
    #[test]
    fn original_indexed_ce_cube_chain_keeps_exact_body_pixels_and_resource_pin() {
        let(source,inspection,directory,_)=ce_indexed_fixture();let path=directory.path().join("bitmaps.map");
        let mut resource=std::fs::read(&path).unwrap();resource.resize(0x600,0);
        let put=|b:&mut[u8],at:usize,v:u32|b[at..at+4].copy_from_slice(&v.to_le_bytes());
        put(&mut resource,0x24,288);put(&mut resource,0x28,0x300);
        let record=0x140+108;
        resource[record+10..record+12].copy_from_slice(&2u16.to_le_bytes());
        resource[record+20..record+22].copy_from_slice(&2u16.to_le_bytes());
        put(&mut resource,record+24,0x300);put(&mut resource,record+28,288);
        for level in 0..3 {for face in 0..6{let at=0x300+level*96+face*16;resource[at..at+16].fill((level*6+face+1)as u8);}}
        std::fs::write(&path,&resource).unwrap();let hash=maps::hash_file(&path).unwrap();
        let original=std::fs::read(source.path()).unwrap();
        let cube=preview_owned_cube_with_mips(source.path(),&inspection.sha256,&inspection,0x1234,Some((&path,&hash)),true).unwrap();
        assert_eq!(cube.resource_sha256.as_deref(),Some(hash.as_str()));assert_eq!(cube.mip_faces.len(),2);
        for(level,faces)in std::iter::once(&cube.faces).chain(&cube.mip_faces).enumerate(){for(face,image)in faces.iter().enumerate(){
            assert_eq!(image.resource_sha256.as_deref(),Some(hash.as_str()));assert_eq!(image.source_kind,"verified-resource");
            assert_eq!(image.dds_base64,base64(&dds_top_mip(4>>level,4>>level,"DXT3",&[(level*6+face+1)as u8;16]).unwrap()));
        }}
        assert_eq!(std::fs::read(&path).unwrap(),resource);assert_eq!(std::fs::read(source.path()).unwrap(),original);
        // Corrupt only a final lower face, keeping length/index unchanged.
        resource[0x300+287]^=1;std::fs::write(&path,&resource).unwrap();
        assert!(preview_owned_cube_with_mips(source.path(),&inspection.sha256,&inspection,0x1234,Some((&path,&hash)),true).is_err());
        let pin=maps::hash_file(&path).unwrap();put(&mut resource,record+28,287);std::fs::write(&path,&resource).unwrap();
        assert!(preview_owned_cube_with_mips(source.path(),&inspection.sha256,&inspection,0x1234,Some((&path,&pin)),true).is_err());
        let short_pin=maps::hash_file(&path).unwrap();
        assert!(preview_owned_cube_with_mips(source.path(),&inspection.sha256,&inspection,0x1234,Some((&path,&short_pin)),true).is_err());
    }

    fn cube_batch_fixture(external: bool) -> (tempfile::NamedTempFile, MapInspection) {
        let (file, mut inspection) = compatibility_fixture(7, if external { 0x100 } else { 0 }, 1);
        let mut bytes = std::fs::read(file.path()).unwrap();
        bytes[0x98a..0x98c].copy_from_slice(&2u16.to_le_bytes());
        bytes[0x998..0x99c].copy_from_slice(&(if external { 0x300u32 } else { 0x2000 }).to_le_bytes());
        bytes[0x99c..0x9a0].copy_from_slice(&96u32.to_le_bytes());
        for face in 0..6 { bytes[0x2000 + face * 16..0x2010 + face * 16].fill(face as u8); }
        std::fs::write(file.path(), bytes).unwrap();
        inspection.sha256 = maps::hash_file(file.path()).unwrap();
        let mut second = inspection.tags[0].clone(); second.id = 2; second.index = 1;
        second.path = "test/second".into(); inspection.tags.push(second);
        (file, inspection)
    }
    #[test]
    fn cube_batch_preserves_order_exact_faces_and_explicit_refusals() {
        let (file, inspection) = cube_batch_fixture(false);
        let original = std::fs::read(file.path()).unwrap();
        let batch = preview_owned_cube_batch(file.path(), &inspection.sha256, &inspection, &[2, 99, 1], None).unwrap();
        assert_eq!(batch.source_sha256, inspection.sha256);
        assert_eq!(batch.items.iter().map(|item| item.bitmap_tag_id).collect::<Vec<_>>(), vec![2, 99, 1]);
        assert!(batch.items[1].preview.is_none());
        assert!(batch.items[1].error.as_ref().unwrap().contains("unavailable"));
        for item in [&batch.items[0], &batch.items[2]] {
            let single = preview_owned_cube(file.path(), &inspection.sha256, &inspection, item.bitmap_tag_id, None).unwrap();
            assert_eq!(serde_json::to_value(item.preview.as_ref().unwrap()).unwrap(), serde_json::to_value(single).unwrap());
            for (face, image) in item.preview.as_ref().unwrap().faces.iter().enumerate() {
                assert_eq!(image.dds_base64, base64(&dds_top_mip(4, 4, "DXT3", &[face as u8; 16]).unwrap()));
            }
        }
        assert_eq!(std::fs::read(file.path()).unwrap(), original);
        for ids in [&[][..], &[1, 1], &[1, 2, 3, 4, 5]] {
            assert!(preview_owned_cube_batch(file.path(), &inspection.sha256, &inspection, ids, None).is_err());
        }
        let mut corrupted = original; corrupted[0x2000] ^= 1;
        std::fs::write(file.path(), corrupted).unwrap();
        assert!(preview_owned_cube_batch(file.path(), &inspection.sha256, &inspection, &[1, 2], None).is_err());
    }
    #[test]
    fn cube_batch_requires_exact_shared_index_and_rechecks_current_resource_bytes() {
        let (file, inspection) = cube_batch_fixture(true);
        let dir = tempfile::tempdir().unwrap(); let path = dir.path().join("bitmaps.map");
        let mut resource = vec![0u8; 0x500];
        let set = |b: &mut [u8], at: usize, v: u32| b[at..at+4].copy_from_slice(&v.to_le_bytes());
        set(&mut resource, 0, 1); set(&mut resource, 4, 0x100);
        set(&mut resource, 8, 0x40); set(&mut resource, 12, 2);
        for (n, name) in ["test\\bitmap_0\0", "test\\second_0\0"].iter().enumerate() {
            let at = 0x40 + n * 12;
            set(&mut resource, at, (n * 32) as u32); set(&mut resource, at+4, 96); set(&mut resource, at+8, 0x300);
            resource[0x100+n*32..0x100+n*32+name.len()].copy_from_slice(name.as_bytes());
        }
        for face in 0..6 { resource[0x300+face*16..0x310+face*16].fill(face as u8); }
        std::fs::write(&path, &resource).unwrap(); let hash = maps::hash_file(&path).unwrap();
        let batch = preview_owned_cube_batch(file.path(), &inspection.sha256, &inspection, &[1, 2], Some((&path, &hash))).unwrap();
        assert!(batch.items.iter().all(|item| item.preview.as_ref().unwrap().resource_sha256.as_ref() == Some(&hash)));
        let first = batch.items[0].preview.as_ref().unwrap();
        assert_eq!(first.faces[5].dds_base64, base64(&dds_top_mip(4, 4, "DXT3", &[5; 16]).unwrap()));
        // A fresh request must reject same-size corruption, even with a valid old pin.
        resource[0x300] ^= 1; std::fs::write(&path, &resource).unwrap();
        let refused = preview_owned_cube_batch(file.path(), &inspection.sha256, &inspection, &[1, 2], Some((&path, &hash))).unwrap();
        assert!(refused.items.iter().all(|item| item.preview.is_none() && item.error.is_some()));
        // With a new exact pin, only the mismatched path fails; no fuzzy substitution.
        resource[0x120] = b'x'; std::fs::write(&path, &resource).unwrap(); let changed = maps::hash_file(&path).unwrap();
        let partial = preview_owned_cube_batch(file.path(), &inspection.sha256, &inspection, &[1, 2], Some((&path, &changed))).unwrap();
        assert!(partial.items[0].preview.is_some()); assert!(partial.items[1].preview.is_none());
        let missing = preview_owned_cube_batch(file.path(), &inspection.sha256, &inspection, &[1, 2], None).unwrap();
        assert!(missing.items.iter().all(|item| item.error.as_ref().unwrap().contains("pinned bitmaps.map")));
    }

}
