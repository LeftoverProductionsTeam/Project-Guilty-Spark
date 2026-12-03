//! Source-authored classic sky, lighting and atmospheric fog metadata.
use crate::{binary::Reader,maps::{self,MapInspection,MeshData},quickforge::EditorEnvironment,invalid,Result,SparkError};
use serde::{Serialize,Deserialize};
use std::path::Path;
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct SourceAppearance {
    pub source_sha256:String,pub sky_tag_id:Option<u32>,pub sky_path:Option<String>,pub sky_reference_count:usize,
    pub environment:Option<EditorEnvironment>,pub fog_maximum_density:f32,
    pub fog_start_distance:f32,pub fog_opaque_distance:f32,
    pub sky_mesh:Option<MeshData>,pub warnings:Vec<String>,
}
pub fn inspect(path:&Path,hash:&str,inspection:&MapInspection)->Result<SourceAppearance>{
    inspect_bsp(path, hash, inspection, None)
}

pub fn inspect_bsp(path: &Path, hash: &str, inspection: &MapInspection, bsp_index: Option<usize>) -> Result<SourceAppearance> {
    inspect_bsp_cluster(path, hash, inspection, bsp_index, None)
}

pub fn inspect_bsp_cluster(path: &Path, hash: &str, inspection: &MapInspection, bsp_index: Option<usize>, cluster_index: Option<usize>) -> Result<SourceAppearance> {
    if cluster_index.is_some() && bsp_index.is_none() {
        return invalid("A source sky cluster requires a BSP index");
    }
    let (header,bytes,actual)=maps::read_cache_snapshot_shared(path)?;
    if actual!=hash||actual!=inspection.sha256{return invalid("Source changed during appearance inspection");}
    let mut result=SourceAppearance{source_sha256:actual,sky_tag_id:None,sky_path:None,sky_reference_count:0,environment:None,
        fog_maximum_density:0.,fog_start_distance:0.,fog_opaque_distance:0.,sky_mesh:None,warnings:vec![]};
    if !matches!(header.version,5|6|7|13|609){result.warnings.push("This engine's authored sky/appearance reader is not implemented".into());return Ok(result);}
    let start=header.tag_offset as usize;let end=start.checked_add(header.tag_size as usize).ok_or_else(||SparkError::Invalid("Sky tag region overflow".into()))?;
    let r=Reader(&bytes);r.bytes(start,header.tag_size as usize)?;
    let bounded=|at:usize,size:usize|->Result<()> {if at<start||at.checked_add(size).is_none_or(|last|last>end){return invalid("Sky metadata escapes bounded tag region");}r.bytes(at,size)?;Ok(())};
    let base=match header.version{5=>0x803a_6000,6=>0x4bf1_0000,13=>r.u32(start)?.checked_sub(40).ok_or_else(||SparkError::Invalid("Invalid MCC tag base".into()))?,_=>0x4044_0000};
    let pointer=|value:u32,size:usize|->Result<usize>{
        let offset=value.checked_sub(base).ok_or_else(||SparkError::Invalid("Sky pointer precedes tag region".into()))? as usize;
        let at=start.checked_add(offset).ok_or_else(||SparkError::Invalid("Sky pointer overflow".into()))?;bounded(at,size)?;Ok(at)};
    let scenario=inspection.tags.iter().find(|t|t.class=="scnr"&&t.path==inspection.scenario_path)
        .and_then(|t|t.data_offset).ok_or_else(||SparkError::Invalid("Source scenario unavailable".into()))?;
    bounded(scenario,0x3c)?;let count=r.u32(scenario+0x30)? as usize;
    if count == 0 { return Ok(result); }
    let limit = if header.version == 13 && !header.extended { 16 } else { 8 };
    if count > limit { return invalid("Sky dependency count exceeds the source format's supported limit"); }
    result.sky_reference_count = count;
    let slot = if let Some(index) = bsp_index.filter(|_| matches!(header.version, 13 | 609) && !header.extended) {
        let regions = crate::bsp_audio::read(&header, &bytes, result.source_sha256.clone())?;
        let bsp = regions.bsps.get(index).ok_or_else(|| SparkError::Invalid("Source sky BSP is unavailable".into()))?;
        let slots = bsp.clusters.iter().filter_map(|cluster| usize::try_from(cluster.sky).ok())
            .collect::<std::collections::BTreeSet<_>>();
        if bsp.clusters.iter().any(|cluster| cluster.sky < -1) || slots.iter().any(|&slot| slot >= count) {
            return invalid("Source BSP uses a sky outside the native scenario block");
        }
        if let Some(cluster_index) = cluster_index {
            let cluster = bsp.clusters.get(cluster_index)
                .filter(|cluster| cluster.index == cluster_index)
                .ok_or_else(|| SparkError::Invalid("Source sky cluster is unavailable".into()))?;
            let Ok(slot) = usize::try_from(cluster.sky) else { return Ok(result); };
            slot
        } else {
            let Some(&slot) = slots.first() else { return Ok(result); };
            if slots.len() > 1 {
                result.warnings.push(format!("This BSP uses multiple skies. Previewing sky slot {slot}."));
            }
            slot
        }
    } else {
        if count > 1 { result.warnings.push("Previewing scenario sky slot 0".into()); }
        0
    };
    let sky_refs = pointer(r.u32(scenario + 0x34)?, count * 16)? + slot * 16;
    if r.fourcc(sky_refs)?!="sky "{return invalid("Scenario sky reference has the wrong class");}
    let id=r.u32(sky_refs+12)?;
    let sky=inspection.tags.iter().find(|t|t.id==id&&t.class=="sky "&&!t.external)
        .ok_or_else(||SparkError::Invalid("Scenario sky datum does not identify an internal sky tag".into()))?;
    let at=sky.data_offset.ok_or_else(||SparkError::Invalid("Sky body unavailable".into()))?;bounded(at,208)?;
    let rgb=|p:usize|->Result<[f32;3]>{let c=[r.f32(p)?,r.f32(p+4)?,r.f32(p+8)?];if c.iter().any(|x|!(0.0..=1.0).contains(x)){return invalid("Sky colour outside supported range");}Ok(c)};
    let fog=rgb(at+0x58)?;let density=r.f32(at+0x6c)?;let near=r.f32(at+0x70)?;let far=r.f32(at+0x74)?;
    if !(0.0..=1.0).contains(&density)||near<0.||far<near||far>20_000.{return invalid("Unsupported source atmospheric fog range");}
    let mut env=EditorEnvironment{sky_color:fog,ambient_color:rgb(at+0x48)?,ambient_intensity:r.f32(at+0x54)?.clamp(0.,5.),
        // A zero-width native range is not a one-unit wall of fog. In a10's
        // space sky both distances are zero; inventing a positive range hid
        // every model behind full black. Retain the authored density and
        // explicitly disable this unsupported distance approximation.
        fog_color:fog,fog_near:near,fog_far:far.max(near+1.),fog_enabled:density>0.&&far>near,..Default::default()};
    let lights=r.u32(at+0xc4)? as usize;
    if lights>32{return invalid("Source sky light count exceeds the bounded preview limit");}
    if lights > 0 {
        let start = pointer(r.u32(at+0xc8)?, lights*116)?;
        for index in 0..lights {
            let light = start + index*116;
            let mut azimuth = r.f32(light+0x68)?.to_degrees().rem_euclid(360.);
            if azimuth > 180. { azimuth -= 360.; }
            let elevation = r.f32(light+0x6c)?.to_degrees().clamp(-90.,90.);
            let color = rgb(light+0x50)?;
            let intensity = r.f32(light+0x5c)?.clamp(0.,10.);
            if index == 0 {
                env.sun_color = color; env.sun_intensity = intensity;
                env.sun_azimuth = azimuth; env.sun_elevation = elevation;
            } else if index < 8 {
                env.additional_lights.push(crate::quickforge::SkyLight { color, intensity, azimuth, elevation });
            }
        }
    } else { env.sun_intensity=0.; }
    result.sky_tag_id=Some(id);result.sky_path=Some(sky.path.clone());result.environment=Some(env);result.fog_maximum_density=density;result.fog_start_distance=near;result.fog_opaque_distance=far;
    if density>0.&&far==near{result.warnings.push("Atmospheric fog has no positive native distance range; the preview does not invent one".into());}
    if matches!(r.fourcc(at)?.as_str(),"mod2"|"mode") {
        match crate::render::cached_model_mesh(&bytes,&header,&inspection.tags,r.u32(at+12)?){Ok(mesh)=>result.sky_mesh=Some(mesh),Err(e)=>result.warnings.push(e.to_string())}
    }
    Ok(result)
}
