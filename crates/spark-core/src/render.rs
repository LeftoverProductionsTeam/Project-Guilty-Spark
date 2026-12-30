//! Bounded, read-only preview geometry for classic Halo CE PC-family caches.
//!
//! The layout is independently implemented from published tag structure and
//! cache documentation (see docs/LIVING_RENDER_ENGINEERING.md). This is not a
//! general tag converter. It never mutates original maps, never fabricates
//! surfaces, and deliberately rejects unsupported layouts.
use crate::{
    binary::Reader,
    invalid,
    maps::{MapHeader, MeshData, MeshPart, MeshMaterialRange, SceneObject, Tag},
    Result,
};
use std::collections::{HashMap, HashSet};
#[path = "render_animation.rs"]
mod animation;
#[path = "render_kit.rs"]
mod kit;
pub use kit::{preview_kit_object_model, KitModelPreview};
pub use animation::{object_animation_clips, NativeAnimations};

// The complete nine-BSP Xbox a10 contains 603,012 rendered vertices. Keep a
// bounded aggregate budget without silently dropping later campaign BSPs.
const MAX_BSP_VERTICES: usize = 1_000_000;
const MAX_MODEL_VERTICES: usize = 350_000;
const MAX_PREVIEW_INDICES: usize = 1_500_000;
const MAX_MODEL_TYPES: usize = 128;

// Memory addressing for a compiled tag region or loaded BSP. Never accept a
// pointer simply because it is numerically within the whole file.
#[derive(Clone, Copy)]
struct Region {
    begin: usize,
    end: usize,
    address: u32,
}
impl Region {
    fn pointer(self, raw: u32, len: usize) -> Result<usize> {
        let delta = raw.checked_sub(self.address).ok_or_else(|| {
            crate::SparkError::Invalid(format!("Pointer 0x{raw:08X} precedes its region"))
        })? as usize;
        let at = self.begin.checked_add(delta).ok_or_else(|| {
            crate::SparkError::Invalid("Pointer offset overflow".into())
        })?;
        if at.checked_add(len).is_none_or(|end| end > self.end) {
            return invalid(format!("Pointer 0x{raw:08X} escapes bounded region"));
        }
        Ok(at)
    }
    fn block(self, r: &Reader, at: usize, stride: usize, limit: usize) -> Result<(usize, usize)> {
        let count = r.u32(at)? as usize;
        if count > limit { return invalid("Reflexive count exceeds preview safety bound"); }
        if count == 0 { return Ok((0, 0)); }
        let size = count.checked_mul(stride).ok_or_else(|| {
            crate::SparkError::Invalid("Reflexive byte count overflow".into())
        })?;
        let start = self.pointer(r.u32(at+4)?, size)?;
        r.bytes(start, size)?;
        Ok((start,count))
    }
}

fn tag_space(r: &Reader, header: &MapHeader) -> Result<Region> {
    let begin = header.tag_offset as usize;
    let end = begin.checked_add(header.tag_size as usize).ok_or_else(|| {
        crate::SparkError::Invalid("Tag region overflow".into())
    })?;
    r.bytes(begin, header.tag_size as usize)?;
    let address = match header.version {
        6 => 0x4bf1_0000,
        7 | 609 => 0x4044_0000,
        13 => r.u32(begin)?.checked_sub(0x28).ok_or_else(|| {
            crate::SparkError::Invalid("Invalid MCC tag base".into())
        })?,
        5 => 0x803a_6000,
        _ => return invalid("Unsupported tag address mapping"),
    };
    Ok(Region {begin,end,address})
}

fn scene_bsps(r: &Reader, tag_region: Region, scenario_at: usize) -> Result<Vec<(Region, String, usize)>> {
    let (array,count) = tag_region.block(r, scenario_at + 0x5a4, 32, 16)?;
    let mut found = Vec::new();
    for i in 0..count {
        let row = array + i*32;
        let begin = r.u32(row)? as usize;
        let size = r.u32(row+4)? as usize;
        let address = r.u32(row+8)?;
        if size < 24 || size > 128*1024*1024 { return invalid("Invalid BSP region length"); }
        r.bytes(begin,size)?;
        let end = begin.checked_add(size).ok_or_else(|| crate::SparkError::Invalid("BSP end overflow".into()))?;
        let region = Region {begin,end,address};
        let base = region.pointer(r.u32(begin)?,648)?;
        found.push((region,format!("BSP {}",i+1),base));
    }
    Ok(found)
}

pub(crate) fn verify_mcc_subcluster_surfaces(bytes: &[u8], header: &MapHeader, scenario_at: usize,
    slots: &[usize], tags: &[Tag]) -> Result<()> {
    if header.version != 13 || slots.is_empty() {
        return Ok(());
    }
    let reader = Reader(bytes);
    let bsps = scene_bsps(&reader, tag_space(&reader, header)?, scenario_at)?;
    let environment: HashSet<_> = tags.iter().filter(|tag| tag.class == "senv").map(|tag| tag.id).collect();
    for &slot in slots {
        let (region, _, root) = bsps.get(slot).ok_or_else(|| {
            crate::SparkError::Invalid(format!("Missing compiled render BSP {slot}"))
        })?;
        verify_environment_surface_membership(&reader, *region, *root, slot, &environment)?;
    }
    Ok(())
}

fn verify_environment_surface_membership(r: &Reader, region: Region, root: usize, slot: usize,
    environment: &HashSet<u32>) -> Result<()> {
    let (_, face_count) = region.block(r, root + 0xf8, 6, 500_000)?;
    let (clusters, cluster_count) = region.block(r, root + 0x134, 104, 8192)?;
    let mut visible = vec![false; face_count];
    let mut remaining_lists = 131_072usize;
    for cluster in 0..cluster_count {
        let (subclusters, count) = region.block(r, clusters + cluster * 104 + 52, 36, 4096)?;
        remaining_lists = remaining_lists.checked_sub(count)
            .ok_or_else(|| crate::SparkError::Invalid("BSP render subcluster limit exceeded".into()))?;
        for cell in 0..count {
            let (list, entries) = region.block(r, subclusters + cell * 36 + 24, 4, 128)?;
            for i in 0..entries {
                let surface = r.u32(list + i * 4)? as usize;
                let reference = visible.get_mut(surface).ok_or_else(|| {
                    crate::SparkError::Invalid(format!("Compiled BSP {slot} subcluster references missing render surface {surface}"))
                })?;
                *reference = true;
            }
        }
    }
    let (lightmaps, page_count) = region.block(r, root + 0x104, 32, 256)?;
    for page in 0..page_count {
        let (materials, material_count) = region.block(r, lightmaps + page * 32 + 20, 256, 2048)?;
        for i in 0..material_count {
            let material = materials + i * 256;
            if !environment.contains(&r.u32(material + 12)?) {
                continue;
            }
            let first = r.u32(material + 20)? as usize;
            let count = r.u32(material + 24)? as usize;
            let membership = first.checked_add(count).and_then(|end| visible.get(first..end))
                .ok_or_else(|| crate::SparkError::Invalid("Environment material render range exceeds its BSP".into()))?;
            let mut missing = membership.iter().enumerate().filter(|(_, present)| !**present);
            if let Some((index, _)) = missing.next() {
                return invalid(format!(
                    "Compiled BSP {slot} has {} environment render surfaces without visibility references for one material, starting at surface {}. Review the entrance render partition before playtesting.",
                    1 + missing.count(), first + index
                ));
            }
        }
    }
    Ok(())
}

/// Render triangles from material vertex streams, independent of collision BSP.
/// Limited to uncompressed rendered vertices of PC-derived caches. This is
/// actual geometry, but the accompanying Halo shaders/bitmaps still need a
/// separate material pipeline. Never label the result game-textured.
pub fn bsp_render_geometry(bytes: &[u8], header: &MapHeader, scenario_at: usize) -> Result<MeshData> {
    bsp_render_geometry_selected(bytes,header,scenario_at,None)
}
pub(crate) fn bsp_render_geometry_selected(bytes:&[u8],header:&MapHeader,scenario_at:usize,selected:Option<usize>)->Result<MeshData>{
    if !matches!(header.version,5|6|7|13|609) {return invalid("Render BSP preview requires a supported Halo 1 cache layout");}
    let r = Reader(bytes);
    let tags = tag_space(&r,header)?;
    let bsps = scene_bsps(&r,tags,scenario_at)?;
    let mut mesh = MeshData {label:"Imported BSP render surfaces (materials pending)".into(), source:"halo-render-untextured".into(),..Default::default()};
    for (bsp_index,(region,name,bsp)) in bsps.into_iter().enumerate() {
        if selected.is_some_and(|wanted|wanted!=bsp_index){continue;}
        let first_index=mesh.indices.len();
        // The H1 sbsp body begins with a 16-byte TagDependency whose datum
        // is at +12. Preserve only a structurally valid *candidate* ID;
        // the client independently checks the exact source tag table for
        // class=bitm before treating it as a texture. Never infer a tag ID
        // from the lightmap page number or from a neighbouring BSP.
        let lightmap_bitmap_tag_id = if r.fourcc(bsp)? == "bitm" {
            let id = r.u32(bsp + 12)?;
            (id != u32::MAX).then_some(id)
        } else { None };
        // scenario_structure_bsp.surfaces and .lightmaps
        let (surfaces, surface_count)=region.block(&r,bsp+0xf8,6,500_000)?;
        let (lightmaps, lightmap_count)=region.block(&r,bsp+0x104,32,256)?;
        for l in 0..lightmap_count {
            let lightmap=lightmaps + l*32;
            // Halo 1 BSP lightmap page is a signed 16-bit index; -1 is unlit.
            let lightmap_page=(r.u16(lightmap)? as i16) as i32;
            let (materials,material_count)=region.block(&r,lightmap+20,256,2048)?;
            for m in 0..material_count {
                let material=materials + m*256;
                // TagDependency.datum at +12. Reference is immutable provenance.
                let shader_tag_id=r.u32(material+12)?;
                let shader_permutation=r.u16(material+16)?;
                let material_index_start=mesh.indices.len();
                // Material surface_start/count are signed, but the valid range is nonnegative.
                let start=r.u32(material+20)? as usize;
                let count=r.u32(material+24)? as usize;
                let vertex_type=r.u16(material+176)?;
                let vertices=r.u32(material+180)? as usize;
                if count == 0 || vertices == 0 {continue;}
                let compressed = header.version == 5 && vertex_type == 1;
                if vertex_type != 0 && !compressed {return invalid("BSP material uses an unsupported render vertex type");}
                let vertex_stride = if compressed {32}else{56};
                let lightmap_stride = if compressed {8}else{20};
                if start.checked_add(count).is_none_or(|end|end>surface_count) {
                    return invalid("BSP material references surfaces outside the BSP surface block");
                }
                if vertices > 100_000 || mesh.positions.len()/3+vertices>MAX_BSP_VERTICES {
                    return invalid("BSP render vertex safety limit exceeded");
                }
                // TagDataOffset: size, external, file offset, cached pointer data.
                let required=vertices.checked_mul(vertex_stride).ok_or_else(||crate::SparkError::Invalid("Vertex byte count overflow".into()))?;
                let (vertex_at,lightmap_at)=if compressed {
                    let length=r.u32(material+236)? as usize;
                    let pointer=r.u32(material+248)?;
                    if length < required {return invalid("Compressed BSP vertices exceed their declared stream");}
                    let at=region.pointer(pointer,length)?;
                    let lm_count=r.u32(material+200)? as usize;
                    let lm=if lm_count==vertices && required.checked_add(vertices*8).is_some_and(|end|end<=length) {Some(at+required)} else {None};
                    (at,lm)
                }else if header.version==13 {
                    // MCC separates the uncompressed vertex pool from BSP metadata.
                    // Its BSP header stores pool byte length +4 and file offset +8;
                    // material +184/+204 are offsets into that one bounded pool.
                    let pool_length=r.u32(region.begin+4)? as usize;
                    let pool_offset=r.u32(region.begin+8)? as usize;
                    if pool_length>128*1024*1024||pool_offset<2048||pool_offset.checked_add(pool_length).is_none_or(|end|end>region.begin){return invalid("MCC BSP vertex pool escapes its separate raw-data region");}
                    r.bytes(pool_offset,pool_length)?;
                    let offset=r.u32(material+184)? as usize;
                    if offset.checked_add(required).is_none_or(|end|end>pool_length){return invalid("MCC BSP vertices escape the declared raw pool");}
                    let lm_count=r.u32(material+200)? as usize;let lm_offset=r.u32(material+204)? as usize;
                    let lm=if lm_count==vertices&&lm_offset.checked_add(vertices*20).is_some_and(|end|end<=pool_length){Some(pool_offset+lm_offset)}else{None};
                    (pool_offset+offset,lm)
                }else{
                    let data_length=r.u32(material+216)? as usize;
                    if data_length < required {return invalid("Uncompressed BSP vertex data is shorter than the declared vertex array");}
                // In Gearbox PC-family compiled BSPs, TagDataOffset.file_offset
                // is NOT a directly readable byte offset into the map.  The
                // adjacent cached vertex pointer identifies a location inside
                // this BSP's own bounded memory-addressed region. Reading the
                // untrusted file_offset produced triangle/index bytes as
                // absurd float positions in the prior implementation.
                //
                // Verified on the user's original Demo Blood Gulch: all 79
                // material streams validate with this region-mapped pointer,
                // totaling 5,762 vertices and 5,503 rendered triangles.
                    let vertex_pointer=r.u32(material+228)?;let at=region.pointer(vertex_pointer,required)?;
                    let lm=vertices.checked_mul(20).and_then(|extra|required.checked_add(extra)).filter(|total|*total<=data_length).and_then(|total|region.pointer(vertex_pointer,total).ok()).map(|at|at+required);
                    (at,lm)
                };
                let data=r.bytes(vertex_at,required)?;
                let raw=Reader(data);
                // Published H1 BSP material layout: uncompressed render vertices
                // (56 bytes each), followed by lightmap vertices (20 bytes each).
                // A lightmap vertex contains an incident-radiosity vector and
                // two f32 UVs at byte offsets +12/+16. Only trust this stream
                // when the material declares enough raw bytes and its *BSP-
                // relative* pointer bounds-checks. Unavailable or malformed
                // secondary UVs are never represented as actual lightmap data.
                // Decode directly into the final streams. Roll back only the
                // current material if a late vertex fails validation.
                let uv_start=mesh.lightmap_uvs.len();
                let incident_start=mesh.incident_radiosity.len();
                let has_lightmap_uvs = if lightmap_page >= 0 {
                    lightmap_at.and_then(|at|r.bytes(at,vertices*lightmap_stride).ok())
                        .and_then(|bytes| {
                            let lm=Reader(bytes);
                            mesh.lightmap_uvs.reserve(vertices*2);
                            for vertex in 0..vertices {
                                let at=vertex*lightmap_stride;
                                let u=if compressed {crate::xbox_cache::signed_fraction(lm.u16(at+4).ok()? as u32,16)}else{lm.f32(at+12).ok()?};
                                let v=if compressed {crate::xbox_cache::signed_fraction(lm.u16(at+6).ok()? as u32,16)}else{lm.f32(at+16).ok()?};
                                if !u.is_finite() || !v.is_finite() || u.abs()>32.0 || v.abs()>32.0 {return None;}
                                mesh.lightmap_uvs.extend_from_slice(&[u,v]);
                            }
                            Some(())
                        }).is_some()
                } else { false };
                if !has_lightmap_uvs {
                    mesh.lightmap_uvs.truncate(uv_start);
                    mesh.lightmap_uvs.resize(uv_start+vertices*2,0.);
                }
                // The same native secondary vertex stream begins with incident
                // radiosity. Its magnitude is confidence, so never normalize it
                // or substitute the geometric surface normal. Invalid lighting
                // data does not discard otherwise valid geometry/texture UVs.
                let incident_values=if has_lightmap_uvs {lightmap_at.and_then(|at|r.bytes(at,vertices*lightmap_stride).ok()).and_then(|bytes|{
                    let lm=Reader(bytes);mesh.incident_radiosity.reserve(vertices*3);
                    for vertex in 0..vertices {let at=vertex*lightmap_stride;
                        let vector=if compressed {crate::xbox_cache::normal(lm.u32(at).ok()?)}else{[lm.f32(at).ok()?,lm.f32(at+4).ok()?,lm.f32(at+8).ok()?]};
                        if vector.iter().any(|v|!v.is_finite())||vector.iter().map(|v|v*v).sum::<f32>()>1.05{return None;}
                        mesh.incident_radiosity.extend_from_slice(&vector);
                    }Some(())
                })}else{None};
                let has_incident_radiosity=incident_values.is_some();
                if !has_incident_radiosity {
                    mesh.incident_radiosity.truncate(incident_start);
                    mesh.incident_radiosity.resize(incident_start+vertices*3,0.);
                }
                let base=(mesh.positions.len()/3) as u32;
                for v in 0..vertices {
                    let p = v * vertex_stride;
                    let position = [raw.f32(p)?, raw.f32(p + 4)?, raw.f32(p + 8)?];
                    let normal = if compressed {crate::xbox_cache::normal(raw.u32(p+12)?)}else{[raw.f32(p + 12)?, raw.f32(p + 16)?, raw.f32(p + 20)?]};
                    let uv_at=if compressed {24}else{48};
                    let uv = [raw.f32(p + uv_at)?, raw.f32(p + uv_at+4)?];
                    // A map's raw-data pointer may be unsupported even when it
                    // happens to fall inside the file. Checking only finite
                    // floats would mistake index strips for rendered vertices.
                    let normal_length_sq = normal.iter().map(|x| (*x) * (*x)).sum::<f32>();
                    if position.iter().any(|x| x.abs() > 5000.0)
                        || !(0.5..=1.5).contains(&normal_length_sq)
                        // Xbox and MCC a10 both carry four U values near
                        // -2.1 million. Both use finite f32 base UVs. Keep
                        // lightmap coordinates and other layouts strict.
                        || uv.iter().any(|x| x.abs() > if compressed || header.version==13 {16_777_216.0}else{10_000.0})
                    {
                        return invalid("BSP render vertex stream is not validated for this cache; refusing to display potentially corrupted geometry");
                    }
                    mesh.positions.extend_from_slice(&position);
                    mesh.normals.extend_from_slice(&normal);
                    mesh.uvs.extend_from_slice(&uv);
                }
                for index in start..start+count {
                    let face=surfaces+index*6;
                    let triangle=[r.u16(face)? as usize,r.u16(face+2)? as usize,r.u16(face+4)? as usize];
                    if triangle.iter().any(|v| *v>=vertices) {
                        return invalid("BSP render surface contains a vertex index outside its material vertex array");
                    }
                    mesh.indices.extend_from_slice(&[base+triangle[0] as u32,base+triangle[1] as u32,base+triangle[2] as u32]);
                    if mesh.indices.len()>MAX_PREVIEW_INDICES {return invalid("BSP preview index safety limit exceeded");}
                }
                if mesh.indices.len() > material_index_start {
                    mesh.material_ranges.push(MeshMaterialRange {
                        shader_tag_id, shader_permutation, bsp_index, lightmap_index:l,lightmap_page,has_lightmap_uvs,has_incident_radiosity,
                        lightmap_bitmap_tag_id,
                        index_start:material_index_start,
                        index_count:mesh.indices.len()-material_index_start,
                    });
                }
            }
        }
        mesh.parts.push(MeshPart{name,index_start:first_index,index_count:mesh.indices.len()-first_index});
    }
    if mesh.indices.is_empty() {return invalid("No supported BSP render triangles in this cache; collision preview remains available");}
    Ok(mesh)
}

/// Reject unsafe coordinates/NaNs before handing cached model bytes to WebGL.
fn finite_model_float(r:&Reader, at:usize) -> Result<f32> {
    let value=r.f32(at)?;
    if !value.is_finite() || value.abs()>1_000_000.0 {
        return invalid("Cached model contains non-finite or unreasonable vertex data");
    }
    Ok(value)
}

// PC/Demo Gearbox model geometry is in a separate raw vertex/index region.
// Model geometry is displayed in cached bind-pose coordinates. A multi-node
// preview is diagnostic only; bone transforms/animations are NOT reconstructed.
#[derive(Clone, Copy)]
enum ModelSelection<'a> {
    Preview(Option<&'a str>),
    SuperHigh,
    High,
}

fn gbxmodel_static_mesh(r: &Reader, region: Region, model_at: usize, raw_start:usize, raw_vertex_size:usize, raw_model_size:usize, xbox:bool) -> Result<MeshData> {
    gbxmodel_variant_mesh(r,region,model_at,raw_start,raw_vertex_size,raw_model_size,xbox,ModelSelection::Preview(None))
}
fn gbxmodel_variant_mesh(r:&Reader,region:Region,model_at:usize,raw_start:usize,raw_vertex_size:usize,raw_model_size:usize,xbox:bool,selection:ModelSelection<'_>)->Result<MeshData>{
    r.bytes(model_at,232)?;
    // Cached model vertices normalize UVs independently of each shader's
    // texture scale. Restore the source model factor before every shared
    // viewport/preview consumes this mesh (PC floats and Xbox compressed UVs).
    let uv_scale=[finite_model_float(r,model_at+48)?,finite_model_float(r,model_at+52)?]
        .map(|value|if value==0.{1.}else{value});
    let (nodes,node_count)=region.block(r,model_at+184,156,64)?;
    let (geometries,n_geometries)=region.block(r,model_at+208,48,256)?;
    let (shaders,n_shaders)=region.block(r,model_at+220,32,32)?;
    if n_geometries==0 {return invalid("Model contains no geometry");}
    let (regions,n_regions)=region.block(r,model_at+196,76,32)?;
    let variant = match selection {
        ModelSelection::Preview(variant) => variant,
        _ if n_regions != 1 => return invalid("Expected one region in the generated CE LOD model"),
        _ => None,
    };
    let mut selected=HashSet::new();let mut matched=variant.is_none();
    for i in 0..n_regions {
        let (perms,n)=region.block(r,regions+i*76+64,88,32)?;
        // Generated scenery uses one permutation. Never let the preview's
        // best-available geometry or geometry-zero fallback attest a missing LOD.
        if !matches!(selection, ModelSelection::Preview(_)) {
            if n != 1 {
                return invalid("Expected one permutation in the generated CE LOD model");
            }
            let super_high = r.u16(perms + 72)? as usize;
            let high = r.u16(perms + 70)? as usize;
            if super_high >= n_geometries || high >= n_geometries || super_high == high {
                return invalid("Expected distinct valid superhigh and high CE geometry indices");
            }
            for offset in [68, 66, 64] {
                if r.u16(perms + offset)? as usize != high {
                    return invalid("CE medium, low and superlow must reference the high geometry");
                }
            }
            selected.insert(if matches!(selection, ModelSelection::SuperHigh) { super_high } else { high });
            continue;
        }
        if n==0 {continue;}
        let mut perm=perms;
        if let Some(variant)=variant{for p in 0..n{let at=perms+p*88;if r.string(at,32)?.eq_ignore_ascii_case(variant){perm=at;matched=true;break;}}}
        // Offsets 64..72 are superlow, low, medium, high, superhigh.
        for off in [72,70,68,66,64] {
            let idx=r.u16(perm+off)? as usize;
            if idx<n_geometries { selected.insert(idx); break; }
        }
    }
    if !matched{return invalid("Requested character variation does not exist in this source model");}
    if selected.is_empty() {selected.insert(0);}
    let label = if node_count>1 {"Halo CE gbxmodel bind-pose (skeletal animation not applied)"} else {"Halo CE gbxmodel static preview"};
    let mut mesh=MeshData{label:label.into(),source:"halo-model-untextured".into(),..Default::default()};
    let mut rig=(||->Result<crate::maps::ModelRig>{let mut bones=vec![];
        for i in 0..node_count{let at=nodes+i*156;let parent=r.u16(at+36)? as i16;if parent< -1||parent as isize>=node_count as isize||parent==i as i16{return invalid("Model skeleton parent is invalid");}
            let position=[r.f32(at+40)?,r.f32(at+44)?,r.f32(at+48)?];let rotation=[r.f32(at+52)?,r.f32(at+56)?,r.f32(at+60)?,r.f32(at+64)?];let length=rotation.iter().map(|v|v*v).sum::<f32>();if !(0.9..=1.1).contains(&length){return invalid("Model skeleton rotation is invalid");}
            // Halo stores the inverse quaternion convention. Convert once at
            // the native boundary, including bind poses used by collision.
            let norm=length.sqrt();let rotation=[-rotation[0]/norm,-rotation[1]/norm,-rotation[2]/norm,rotation[3]/norm];
            bones.push(crate::maps::ModelBone{name:r.string(at,32)?,parent,position,rotation});
        }if bones.is_empty(){return invalid("Model skeleton unavailable");}
        for bone in &bones{let mut p=bone.parent;for depth in 0..=node_count{if p<0{break;}if depth==node_count{return invalid("Model skeleton contains a cycle");}p=bones[p as usize].parent;}}
        Ok(crate::maps::ModelRig{checksum:r.u32(model_at+4)?,nodes:bones,indices:vec![],weights:vec![]})})().ok();
    let local_nodes=r.u32(model_at)?&2!=0;
    let mut geometry_ids=selected.into_iter().collect::<Vec<_>>(); geometry_ids.sort_unstable();
    for idx in geometry_ids {
        let g=geometries+idx*48;
        let part_stride=if xbox {104}else{132};
        let (parts,n_parts)=region.block(r,g+36,part_stride,32)?;
        for p in 0..n_parts {
            let part=parts+p*part_stride;
            let triangle_count=r.u32(part+72)? as usize;
            let triangle_offset=r.u32(part+76)? as usize;
            let vertex_count=r.u32(part+88)? as usize;
            // The PC cache part stores a transient vertex *pointer* at +96 and
            // a file-relative vertex *offset* at +100. Using the pointer as
            // an offset silently hid every real scenery model behind a diamond.
            // Confirmed against the user-supplied Halo Demo Blood Gulch cache:
            // 30 of 35 scenery tag models have bounded single-node meshes.
            let vertex_offset=r.u32(part+100)? as usize;
            if triangle_count==0 || vertex_count==0 {continue;}
            if vertex_count>65_535 || triangle_count>131_072 || mesh.positions.len()/3+vertex_count>MAX_MODEL_VERTICES {
                return invalid("GBX model exceeds bounded preview geometry limits");
            }
            let vertex_stride=if xbox {32}else{68};
            let vertex_bytes=vertex_count.checked_mul(vertex_stride).ok_or_else(||crate::SparkError::Invalid("Model vertex byte count overflow".into()))?;
            let vertex_end=vertex_offset.checked_add(vertex_bytes).ok_or_else(||crate::SparkError::Invalid("Model vertex offset overflow".into()))?;
            if !xbox && vertex_end>raw_vertex_size {return invalid("Model part vertices escape the cache model vertex region");}
            let at=if xbox {
                if r.u16(part+84)?!=5 {return invalid("Xbox model does not declare compressed model vertices");}
                let descriptor=region.pointer(vertex_offset as u32,12)?;
                region.pointer(r.u32(descriptor+4)?,vertex_bytes)?
            }else{raw_start.checked_add(vertex_offset).ok_or_else(||crate::SparkError::Invalid("Model vertex file offset overflow".into()))?};
            let verts=Reader(r.bytes(at,vertex_bytes)?);
            let base=(mesh.positions.len()/3) as u32;
            for i in 0..vertex_count {
                let v=i*vertex_stride;
                for off in [0,4,8] {mesh.positions.push(finite_model_float(&verts,v+off)?);}
                let uv=if xbox {
                    mesh.normals.extend(crate::xbox_cache::normal(verts.u32(v+12)?));
                    [24,26].map(|off|verts.u16(v+off).map(|value|crate::xbox_cache::signed_fraction(value as u32,16)))
                }else{
                    for off in [12,16,20]{mesh.normals.push(finite_model_float(&verts,v+off)?);}
                    [48,52].map(|off|finite_model_float(&verts,v+off))
                };
                for (coordinate,scale) in uv.into_iter().zip(uv_scale){
                    let coordinate=coordinate?*scale;
                    if !coordinate.is_finite()||coordinate.abs()>100_000.{return invalid("Model texture coordinate exceeds preview safety bounds");}
                    mesh.uvs.push(coordinate);
                }
                if let Some(skeleton)=rig.as_mut(){let mut ids=if xbox {let indices=verts.bytes(v+28,2)?;[indices[0],indices[1]].map(|node|if node<128&&node%3==0{u16::from(node/3)}else{u16::MAX})}else{[verts.u16(v+56)?,verts.u16(v+58)?]};let mut weights=if xbox {let weight=crate::xbox_cache::signed_fraction(verts.u16(v+30)? as u32,16);[weight,1.-weight]}else{[verts.f32(v+60).unwrap_or(-1.),verts.f32(v+64).unwrap_or(-1.)]};
                    if local_nodes&&!xbox{let count=r.bytes(part+107,1)?[0]as usize;for id in &mut ids{if *id!=u16::MAX{*id=if (*id as usize)<count&&count<=22{r.bytes(part+108+*id as usize,1)?[0]as u16}else{u16::MAX};}}}
                    for j in 0..2{if ids[j]==u16::MAX&&weights[j].abs()<0.001{ids[j]=0;weights[j]=0.;}}
                    let sum=weights[0]+weights[1];if ids.iter().any(|id|*id as usize>=node_count)||weights.iter().any(|w|!w.is_finite()||*w<0.||*w>1.001)||!(0.99..=1.01).contains(&sum){rig=None;}else{skeleton.indices.extend(ids);skeleton.weights.extend(weights.map(|w|w/sum));}
                }
            }
            // The cache stores triangle strips. Indices start after the model
            // vertex region and may include degenerate triangles and 0xFFFF.
            let count=triangle_count.checked_add(2).ok_or_else(||crate::SparkError::Invalid("Model index count overflow".into()))?;
            let index_bytes=count.checked_mul(2).ok_or_else(||crate::SparkError::Invalid("Model strip byte count overflow".into()))?;
            let index_start=if xbox {region.pointer(triangle_offset as u32,index_bytes)?}else{raw_start.checked_add(raw_vertex_size).and_then(|v|v.checked_add(triangle_offset)).ok_or_else(||crate::SparkError::Invalid("Model triangle offset overflow".into()))?};
            if !xbox && raw_vertex_size.checked_add(triangle_offset).and_then(|v|v.checked_add(index_bytes)).is_none_or(|end|end>raw_model_size) {
                return invalid("Model indices escape the bounded cache model data region");
            }
            let raw=Reader(r.bytes(index_start,index_bytes)?);
            let first_index = mesh.indices.len();
            // A PC gbxmodel part stores a triangle strip. Degenerate triangles
            // stitch neighboring strips; 0xFFFF explicitly restarts one. Do
            // not connect triangles across a restart or carry winding parity.
            let mut previous: [u16; 2] = [0, 0];
            let mut valid_previous = 0usize;
            let mut parity = 0usize;
            for i in 0..count {
                let c = raw.u16(i * 2)?;
                if c == u16::MAX {
                    valid_previous = 0;
                    parity = 0;
                    continue;
                }
                if c as usize >= vertex_count {
                    return invalid("Model triangle references an out-of-range vertex");
                }
                if valid_previous == 2 {
                    let [a, b] = previous;
                    if a != b && b != c && a != c {
                        let tri = if parity % 2 == 0 { [a, b, c] } else { [b, a, c] };
                        mesh.indices.extend_from_slice(&[
                            base + tri[0] as u32,
                            base + tri[1] as u32,
                            base + tri[2] as u32,
                        ]);
                        if mesh.indices.len() > MAX_PREVIEW_INDICES {
                            return invalid("Model preview exceeds index safety limit");
                        }
                    }
                    parity += 1;
                } else {
                    valid_previous += 1;
                }
                previous = [previous[1], c];
            }
            if mesh.indices.len() > first_index {
                // GBX ModelGeometryPart shader_index (+4) indexes 32-byte
                // ModelShaderReference entries. Preserve per-part identity.
                let shader_index=r.u16(part+4)? as usize;
                if shader_index<n_shaders {
                    let reference=shaders+shader_index*32;
                    let class=r.fourcc(reference)?;
                    let datum=r.u32(reference+12)?;
                    if datum!=u32::MAX && matches!(class.as_str(),"senv"|"soso"|"schi"|"scex"|"sotr"|"sgla"|"swat"|"spla"|"smet") {
                        mesh.material_ranges.push(MeshMaterialRange{shader_permutation:0,shader_tag_id:datum,bsp_index:0,
                            lightmap_index:0,lightmap_page:-1,has_lightmap_uvs:false,has_incident_radiosity:false,lightmap_bitmap_tag_id:None,
                            index_start:first_index,index_count:mesh.indices.len()-first_index});
                    }
                }
                mesh.parts.push(MeshPart {
                    name: format!("Geometry {} / part {}", idx + 1, p + 1),
                    index_start: first_index,
                    index_count: mesh.indices.len() - first_index,
                });
            }
        }
    }
    if mesh.indices.is_empty() {return invalid("No supported static GBX model triangles");}
    mesh.rig=rig;
    Ok(mesh)
}

// Scenario blocks append scenery before dynamic placements. Keep that order when
// everything fits. Above the existing limit, give each placed model category
// a turn and prefer the models used by the most placements in that category.
fn placed_preview_model_ids(objects: &[SceneObject]) -> Vec<u32> {
    let mut placements = HashMap::new();
    for (index, object) in objects.iter().enumerate() {
        let category = match object.kind.as_str() {
            "Scenery" => 0,
            "Vehicle" => 1,
            "Equipment" | "Weapon" | "Netgame item" => 2,
            "Biped" => 3,
            _ => continue,
        };
        if let Some(id) = object.tag_id {
            let (_, _, count) = placements.entry(id).or_insert((index, category, 0usize));
            *count += 1;
        }
    }
    if placements.len() <= MAX_MODEL_TYPES {
        let mut order: Vec<_> = placements.into_iter().collect();
        order.sort_unstable_by_key(|(_, (index, _, _))| *index);
        return order.into_iter().map(|(id, _)| id).collect();
    }

    let mut groups: [Vec<_>; 4] = Default::default();
    for (id, (index, category, count)) in placements {
        groups[category].push((id, index, count));
    }
    for group in &mut groups {
        group.sort_unstable_by_key(|(_, index, count)| (std::cmp::Reverse(*count), *index));
    }
    let depth = groups.iter().map(Vec::len).max().unwrap_or(0);
    (0..depth)
        .flat_map(|row| groups.iter().filter_map(move |group| group.get(row).map(|entry| entry.0)))
        .take(MAX_MODEL_TYPES + 1) // Retain the existing cap diagnostic.
        .collect()
}
/// Returns successful unique static scenery/vehicle models keyed by the
/// placement's object tag ID, and diagnostic detail for unsupported models.
pub fn static_object_models(bytes: &[u8], header: &MapHeader, tags: &[Tag], objects: &[SceneObject]) -> (HashMap<u32,MeshData>,Vec<String>) {
    if !matches!(header.version,5|6|7|13|609) {
        return (HashMap::new(),vec!["Static object preview requires a supported PC-derived cache; unsupported models are not drawn".into()]);
    }
    let r=Reader(bytes);
    let _region=match tag_space(&r,header){Ok(r)=>r,Err(e)=>return (HashMap::new(),vec![e.to_string()])};
    let mut models=HashMap::new();
    let mut notes=Vec::new();
    let mut processed=HashSet::new();
    let mut tag_lookup=HashMap::new();
    for t in tags {tag_lookup.insert(t.id,t);}
    let map_start=header.tag_offset as usize;
    let raw_start=match r.u32(map_start+20) {Ok(v)=>v as usize,Err(e)=>return (models,vec![e.to_string()])};
    let raw_vertex_size=match r.u32(map_start+28) {Ok(v)=>v as usize,Err(e)=>return (models,vec![e.to_string()])};
    let raw_model_size=match r.u32(map_start+32) {Ok(v)=>v as usize,Err(e)=>return (models,vec![e.to_string()])};
    if header.version!=5 && (raw_vertex_size>raw_model_size || raw_start.checked_add(raw_model_size).is_none_or(|end|end>bytes.len())) {
        return (models,vec!["Model vertex/index data is outside the bounded cache region".into()]);
    }
    let requested=placed_preview_model_ids(objects).into_iter()
        .chain(tags.iter().filter(|t|matches!(t.class.as_str(),"scen"|"vehi"|"weap"|"eqip"|"bipd"|"mach"|"ctrl")).map(|t|t.id));
    for object_id in requested {
        if !processed.insert(object_id) {continue;}
        if processed.len()>MAX_MODEL_TYPES {notes.push("Model preview capped at 128 distinct object types".into());break;}
        // Startup and interactive previews use the same exact object reader:
        // native change colours, bounds and type must not disappear in World.
        match object_model_mesh(bytes,header,tags,object_id,0) {
            Ok((_,mut mesh))=>{mesh.material_ranges.retain(|m|tag_lookup.get(&m.shader_tag_id)
                .is_some_and(|t|matches!(t.class.as_str(),"senv"|"soso"|"schi"|"scex"|"sotr"|"sgla"|"swat"|"spla"|"smet")));
                models.insert(object_id,mesh);},
            Err(e)=>{if notes.len()<32 {notes.push(format!("Object #{object_id}: {e}"));}},
        }
    }
    if models.len()<MAX_MODEL_TYPES {
        for object in tags.iter().filter(|t|t.class=="bipd"&&!t.external) {
            let spartan=object.references.iter().any(|reference|reference.label=="Model"&&tags.iter().any(|model|model.id==reference.target_id&&matches!(model.class.as_str(),"mod2"|"mode")&&
                matches!(model.path.replace('\\',"/").to_ascii_lowercase().as_str(),"characters/cyborg/cyborg"|"characters/cyborg_mp/cyborg_mp")));
            if spartan&&!models.contains_key(&object.id){match object_model_mesh(bytes,header,tags,object.id,0){Ok((_,mesh))=>{models.insert(object.id,mesh);},Err(error)=>notes.push(format!("Spartan model: {error}"))}break;}
        }
    }
    (models,notes)
}

/// The same bounded model reader for a source-authored sky model reference.
pub fn cached_model_mesh(bytes:&[u8],header:&MapHeader,tags:&[Tag],model_id:u32)->Result<MeshData>{
    cached_model_variant_mesh(bytes,header,tags,model_id,None)
}
fn cached_model_variant_mesh(bytes:&[u8],header:&MapHeader,tags:&[Tag],model_id:u32,variant:Option<&str>)->Result<MeshData>{
    cached_model_selection(bytes, header, tags, model_id, ModelSelection::Preview(variant))
}

/// Read the two authored meshes in (superhigh, high) order from generated CE
/// scenery. The caller verifies each mesh against its own source and shaders.
pub(crate) fn gbxmodel_lod_pair(
    bytes: &[u8], header: &MapHeader, tags: &[Tag], scenery_id: u32, switch_pixels: u16,
) -> Result<(MeshData, MeshData)> {
    if header.version != 609 || switch_pixels == 0 {
        return invalid("Generated scenery LOD verification requires CE 609 and a positive pixel cutoff");
    }
    let r = Reader(bytes);
    let region = tag_space(&r, header)?;
    let internal = |id: u32, class: &str, size: usize| {
        let mut matches = tags.iter().filter(|t| t.id == id);
        let tag = matches.next().ok_or_else(|| crate::SparkError::Invalid("Missing CE LOD tag".into()))?;
        if id == u32::MAX || matches.next().is_some() || tag.external || tag.class != class {
            return invalid("Expected a unique internal scenery and model link for CE LOD verification");
        }
        let at = tag.data_offset.ok_or_else(|| crate::SparkError::Invalid("Missing CE LOD tag body".into()))?;
        if at < region.begin || at.checked_add(size).is_none_or(|end| end > region.end) {
            return invalid("CE LOD tag body escapes the cache tag region");
        }
        Ok(at)
    };
    let scenery = internal(scenery_id, "scen", 56)?;
    if r.fourcc(scenery + 40)? != "mod2" {
        return invalid("CE LOD scenery does not reference a GBX model");
    }
    let model_id = r.u32(scenery + 52)?;
    let model = internal(model_id, "mod2", 232)?;
    // CE reverses the source tag's five detail cutoffs in the compiled cache.
    for (i, expected) in [0., 0., 0., 0., f32::from(switch_pixels)].into_iter().enumerate() {
        if r.f32(model + 8 + i * 4)? != expected {
            return invalid("Compiled CE model detail cutoffs differ from the authored pixel switch");
        }
    }
    let read = |level| cached_model_selection(bytes, header, tags, model_id, level);
    Ok((read(ModelSelection::SuperHigh)?, read(ModelSelection::High)?))
}

fn cached_model_selection(bytes:&[u8],header:&MapHeader,tags:&[Tag],model_id:u32,selection:ModelSelection<'_>)->Result<MeshData>{
    if !matches!(header.version,5|6|7|13|609){return invalid("Model preview requires a supported Halo 1 cache");}
    let r=Reader(bytes);let region=tag_space(&r,header)?;
    let tag=tags.iter().find(|t|t.id==model_id&&t.class==if header.version==5{"mode"}else{"mod2"}&&!t.external)
        .ok_or_else(||crate::SparkError::Invalid("Model reference is not an internal model for this cache layout".into()))?;
    let at=tag.data_offset.ok_or_else(||crate::SparkError::Invalid("Sky model body unavailable".into()))?;
    let start=header.tag_offset as usize;
    let raw_start=r.u32(start+20)? as usize;let vertex_size=r.u32(start+28)? as usize;let total=r.u32(start+32)? as usize;
    if header.version!=5 && (vertex_size>total||raw_start.checked_add(total).is_none_or(|end|end>bytes.len())){return invalid("Sky model raw region escapes cache");}
    let mut mesh=if matches!(selection,ModelSelection::Preview(None)){gbxmodel_static_mesh(&r,region,at,raw_start,vertex_size,total,header.version==5)?}else{gbxmodel_variant_mesh(&r,region,at,raw_start,vertex_size,total,header.version==5,selection)?};
    mesh.material_ranges.retain(|m|tags.iter().any(|t|t.id==m.shader_tag_id&&matches!(t.class.as_str(),"senv"|"soso"|"schi"|"scex"|"sotr"|"sgla"|"swat"|"spla"|"smet")));
    Ok(mesh)
}

/// Height from the lowest referenced render vertex to the upright model origin.
pub fn upright_model_base_offset(mesh: &MeshData) -> Result<f32> {
    let mut lowest = f32::INFINITY;
    for &index in &mesh.indices {
        let index = index as usize;
        let point = mesh.positions.get(index.saturating_mul(3)..index.saturating_mul(3).saturating_add(3))
            .ok_or_else(|| crate::SparkError::Invalid("Native model has an invalid vertex reference".into()))?;
        if !point.iter().all(|axis| axis.is_finite()) {
            return invalid("Native model contains a nonfinite position");
        }
        lowest = lowest.min(point[2]);
    }
    if !lowest.is_finite() || lowest.abs() > 64.0 {
        return invalid("Model base is outside the supported ground offset range");
    }
    Ok(-lowest)
}

/// Resolve an exact object datum (or a selected item-collection permutation)
/// to its world model. First-person weapon models are a different dependency.
pub fn object_model_mesh(bytes:&[u8],header:&MapHeader,tags:&[Tag],object_id:u32,permutation:usize)->Result<(u32,MeshData)>{
    let r=Reader(bytes);let region=tag_space(&r,header)?;
    let mut object=tags.iter().find(|t|t.id==object_id&&!t.external)
        .ok_or_else(||crate::SparkError::Invalid("Object tag is missing or external".into()))?;
    if matches!(object.class.as_str(),"mod2"|"mode") {return Ok((object.id,cached_model_mesh(bytes,header,tags,object.id)?));}
    if object.class=="itmc" {
        let at=object.data_offset.ok_or_else(||crate::SparkError::Invalid("Item collection body unavailable".into()))?;
        if at<region.begin||at.checked_add(12).is_none_or(|end|end>region.end){return invalid("Item collection body escapes tag region");}
        let (table,count)=region.block(&r,at,84,32)?;
        if permutation>=count{return invalid("Item collection permutation unavailable");}
        let dependency=table+permutation*84+36;let id=r.u32(dependency+12)?;let class=r.fourcc(dependency)?;
        object=tags.iter().find(|t|t.id==id&&t.class==class&&!t.external)
            .ok_or_else(||crate::SparkError::Invalid("Item collection dependency is not an exact internal object".into()))?;
    }
    if !matches!(object.class.as_str(),"weap"|"eqip"|"scen"|"vehi"|"bipd"|"garb"|"proj"|"mach"|"ctrl"|"lifi"|"ssce"){
        return invalid("Selected tag class has no supported world model dependency");
    }
    let at=object.data_offset.ok_or_else(||crate::SparkError::Invalid("Object body unavailable".into()))?;
    if at<region.begin||at.checked_add(56).is_none_or(|end|end>region.end){return invalid("Object model dependency escapes tag region");}
    if r.fourcc(at+40)?!=if header.version==5{"mode"}else{"mod2"} {return invalid("Object does not reference a supported native world model");}
    let model_id=r.u32(at+52)?;let mut mesh=cached_model_mesh(bytes,header,tags,model_id)?;
    mesh.change_colors=object_colors(&r,region,at)?;
    mesh.stationary_function_values=Some(stationary_object_functions(&r,region,at,object.class=="vehi").unwrap_or([None;4]));
    // Optional illumination metadata cannot invalidate otherwise sound geometry.
    let radius=f32::from_bits(r.u32(at+4)?);let offset=[f32::from_bits(r.u32(at+8)?),f32::from_bits(r.u32(at+12)?),f32::from_bits(r.u32(at+16)?)];
    if radius.is_finite()&&(0.0..=1000.0).contains(&radius)&&offset.iter().all(|v|v.is_finite()&&v.abs()<=1000.0){
        mesh.object_lighting=Some(crate::maps::ObjectLighting{tag_class:object.class.clone(),offset,radius,brighten:r.u16(at+2)?&4!=0,casts_shadow:Some(r.u16(at+2)?&1==0)});
    }
    Ok((model_id,mesh))
}
/// Conservative static preview, not a game simulator. Evaluate only constant,
/// non-accumulating native functions with known stationary speed inputs. Time,
/// random, light state, animation/physics state and forward dependencies stay unknown.
fn stationary_object_functions(r:&Reader,region:Region,at:usize,vehicle:bool)->Result<[Option<f32>;4]>{
    if at<region.begin||at.checked_add(if vehicle{804}else{380}).is_none_or(|end|end>region.end){return Ok([None;4]);}
    let mut incoming=[None;4];
    // A pristine preview has no recent body or shield damage. Other live
    // inputs remain unknown, including health and shield capacity.
    for (i,input) in incoming.iter_mut().enumerate(){
        if !vehicle && matches!(r.u16(at+0x108+i*2)?,3|4){*input=Some(0.);}
    }
    if vehicle {
        let forward=r.f32(at+760)?.abs();let reverse=r.f32(at+764)?.abs();let maximum=forward.max(reverse);
        for (i,input) in incoming.iter_mut().enumerate(){
            let mode=r.u16(at+796+i*2)?;
            // Speed blend (35) combines velocity and forward speed. Both are
            // zero in this explicit stationary preview regardless of airborne blend.
            if (mode==1||mode==35&&forward.is_finite()&&forward>0.)&&forward.is_finite()&&reverse.is_finite()&&maximum>0. {*input=Some(0.);}
        }
    }
    let(table,count)=region.block(r,at+344,360,4)?;let mut outputs=[None;4];
    for i in 0..count{let p=table+i*360;
        let flags=r.u32(p)?;let wave=r.u16(p+10)?;
        if flags&!5!=0||wave>1||r.f32(p+20)?!=0.||r.f32(p+24)?!=0.||r.u16(p+28)?>1||r.u16(p+30)?>5||r.u16(p+32)?!=0||r.u16(p+34)?!=0||r.u16(p+36)?!=0{continue;}
        let mut value=if wave==0{1.}else{0.};
        let selected=r.u16(p+12)?;
        if selected!=0{let input=if selected<=4{incoming[(selected-1)as usize]}else if selected<=8{outputs[(selected-5)as usize]}else{None};let Some(input)=input else{continue;};value*=input;}
        // Native early/late/cosine curves retain both endpoints. Do not
        // approximate between endpoints in the static resolver.
        if r.u16(p+30)?!=0 && value!=0. && value!=1. {continue;}
        if flags&1!=0{value=1.-value;}
        let scale=r.f32(p+56)?;let lo=r.f32(p+40)?;let hi=r.f32(p+44)?;let mode=r.u16(p+38)?;
        if !scale.is_finite()||!lo.is_finite()||!hi.is_finite()||lo>hi||mode>2{continue;}
        if scale>0.{value*=scale;}
        value=if mode==2{lo+value*(hi-lo)}else{let clipped=value.clamp(lo,hi);if mode==1{if hi<=lo{continue;} (clipped-lo)/(hi-lo)}else{clipped}};
        if value.is_finite()&&(0.0..=1.0).contains(&value){outputs[i]=Some(value);}
    }Ok(outputs)
}
fn object_colors(r:&Reader,region:Region,at:usize)->Result<Option<Vec<[f32;3]>>>{
    if at.checked_add(380).is_none_or(|end|end>region.end){return Ok(None);}
    let (table,count)=region.block(r,at+356,44,4)?;if count==0{return Ok(None);}
    let mut colors=vec![];
    for i in 0..count{let p=table+i*44;let (perms,n)=region.block(r,p+32,28,8)?;
        // A deterministic authored permutation, never an invented team tint.
        for j in 0..n{let weight=r.f32(perms+j*28)?;if !weight.is_finite()||!(0.0..=1.0).contains(&weight){return invalid("Object change color weight is invalid");}}
        let selected=(0..n).find(|j|r.f32(perms+j*28).is_ok_and(|weight|weight>0.));
        let color=selected.map_or(p+8,|j|perms+j*28+4);
        let rgb=[r.f32(color)?,r.f32(color+4)?,r.f32(color+8)?];if rgb.iter().any(|v|!v.is_finite()||!(0.0..=1.0).contains(v)){return invalid("Object change color is invalid");}colors.push(rgb);
    }Ok(Some(colors))
}
pub fn preview_owned_object_model(path:&std::path::Path,expected:&str,inspection:&crate::maps::MapInspection,object_id:u32)->Result<(u32,MeshData)>{
    let (header,bytes,actual)=crate::maps::read_cache_snapshot_shared(path)?;
    if actual!=expected||actual!=inspection.sha256{return invalid("Model source changed during inspection");}
    object_model_mesh(&bytes,&header,&inspection.tags,object_id,0)
}
/// Preview-only, exact native region/permutation names; game tags are unchanged.
pub fn preview_owned_object_variant(path:&std::path::Path,expected:&str,inspection:&crate::maps::MapInspection,object_id:u32,variant:&str)->Result<(u32,MeshData)>{
    if variant.is_empty()||variant.len()>32||variant.chars().any(char::is_control){return invalid("Invalid character variation name");}
    let (header,bytes,actual)=crate::maps::read_cache_snapshot_shared(path)?;
    if actual!=expected||actual!=inspection.sha256{return invalid("Character variation source changed");}
    let (id,original)=object_model_mesh(&bytes,&header,&inspection.tags,object_id,0)?;
    let mut mesh=cached_model_variant_mesh(&bytes,&header,&inspection.tags,id,Some(variant))?;mesh.change_colors=original.change_colors;mesh.object_lighting=original.object_lighting;mesh.stationary_function_values=original.stationary_function_values;Ok((id,mesh))
}
pub fn owned_model_variants(path:&std::path::Path,expected:&str,inspection:&crate::maps::MapInspection,object_id:u32)->Result<Vec<String>>{
    let (header,bytes,actual)=crate::maps::read_cache_snapshot_shared(path)?;
    if actual!=expected||actual!=inspection.sha256{return invalid("Character variation source changed");}
    let (id,_)=object_model_mesh(&bytes,&header,&inspection.tags,object_id,0)?;
    let model=inspection.tags.iter().find(|tag|tag.id==id).and_then(|tag|tag.data_offset).ok_or_else(||crate::SparkError::Invalid("Character model body unavailable".into()))?;
    let r=Reader(&bytes);let region=tag_space(&r,&header)?;let (regions,count)=region.block(&r,model+196,76,32)?;
    let mut names=std::collections::BTreeSet::new();
    for i in 0..count{let (perms,n)=region.block(&r,regions+i*76+64,88,32)?;for p in 0..n{let name=r.string(perms+p*88,32)?;if !name.is_empty(){names.insert(name);}}}
    Ok(names.into_iter().collect())
}
pub fn preview_owned_object_animations(path:&std::path::Path,expected:&str,inspection:&crate::maps::MapInspection,object_id:u32,first_person_model_id:Option<u32>)->Result<NativeAnimations>{
    let (header,bytes,actual)=crate::maps::read_cache_snapshot_shared(path)?;
    if actual!=expected||actual!=inspection.sha256{return invalid("Animation source changed during inspection");}
    object_animation_clips(&bytes,&header,&inspection.tags,object_id,first_person_model_id)
}

/// Read the actual first-permutation collision BSPs in the model's default
/// pose. Render triangles are never substituted for missing collision data.
pub fn object_collision_mesh(bytes:&[u8],header:&MapHeader,tags:&[Tag],object_id:u32)->Result<Option<MeshData>> {
    checked_object_collision_mesh(bytes,header,tags,object_id,None)
}

// Collision material layout: SnowyMouse/Invader, Aerocatia, 696830ff80af227e84e7237c2ef26eb2301ed110,
// src/tag/hek/definition/model_collision_geometry.json.
pub(crate) fn checked_object_collision_mesh(bytes:&[u8],header:&MapHeader,tags:&[Tag],object_id:u32,impact:Option<u16>)->Result<Option<MeshData>> {
    collision_with_impacts(bytes,header,tags,object_id,impact,None)
}

#[derive(Default)]
pub(crate) struct CollisionImpacts {
    pub triangles: Vec<u16>,
    // Native surface numbers restart in each node and partition.
    pub partitions: Vec<ImpactPartition>,
}

#[derive(serde::Serialize)]
pub(crate) struct ImpactPartition {
    node: usize,
    partition: usize,
    materials: Vec<u16>,
}

pub(crate) fn collision_with_impacts(bytes:&[u8],header:&MapHeader,tags:&[Tag],object_id:u32,
    impact:Option<u16>,mut impacts:Option<&mut CollisionImpacts>)->Result<Option<MeshData>> {
    let r=Reader(bytes);let region=tag_space(&r,header)?;
    let mut object=tags.iter().find(|t|t.id==object_id&&!t.external).ok_or_else(||crate::SparkError::Invalid("Collision object is unavailable".into()))?;
    if object.class=="itmc" {
        let at=object.data_offset.ok_or_else(||crate::SparkError::Invalid("Item collection body unavailable".into()))?;
        if at<region.begin||at.checked_add(12).is_none_or(|end|end>region.end){return invalid("Item collection escapes its region");}
        let (items,n)=region.block(&r,at,84,32)?;if n==0{return Ok(None);}
        let id=r.u32(items+48)?;object=tags.iter().find(|t|t.id==id&&!t.external).ok_or_else(||crate::SparkError::Invalid("Collision item dependency is unavailable".into()))?;
    }
    if !matches!(object.class.as_str(),"weap"|"eqip"|"scen"|"vehi"|"bipd"|"garb"|"mach"|"ctrl"|"lifi"|"ssce"){return invalid("Unsupported collision object class");}
    let at=object.data_offset.ok_or_else(||crate::SparkError::Invalid("Collision object body unavailable".into()))?;
    if at<region.begin||at.checked_add(128).is_none_or(|end|end>region.end){return invalid("Object collision reference escapes tag region");}
    let id=r.u32(at+0x7c)?;if id==u32::MAX{return Ok(None);}
    if r.fourcc(at+0x70)?!="coll"{return invalid("Object collision reference has the wrong class");}
    let tag=tags.iter().find(|t|t.id==id&&t.class=="coll"&&!t.external).ok_or_else(||crate::SparkError::Invalid("Exact collision tag is unavailable".into()))?;
    let at=tag.data_offset.ok_or_else(||crate::SparkError::Invalid("Collision tag body unavailable".into()))?;
    if at<region.begin||at.checked_add(664).is_none_or(|end|end>region.end){return invalid("Collision tag escapes its region");}
    let mixed=if impacts.is_some(){Some(region.block(&r,at+564,72,32)?)}else{None};
    let materials=if let Some(expected)=impact {
        let (start,count)=region.block(&r,at+564,72,32)?;
        Some((start,count,expected))
    }else{None};
    let (nodes,n)=region.block(&r,at+652,64,64)?;if n==0{return Ok(None);}
    let (_,model)=object_model_mesh(bytes,header,tags,object.id,0)?;
    let rig=model.rig.ok_or_else(||crate::SparkError::Invalid("Collision default-pose hierarchy unavailable".into()))?;
    fn rotate(v:[f32;3],q:[f32;4])->[f32;3]{let t=[2.*(q[1]*v[2]-q[2]*v[1]),2.*(q[2]*v[0]-q[0]*v[2]),2.*(q[0]*v[1]-q[1]*v[0])];[v[0]+q[3]*t[0]+q[1]*t[2]-q[2]*t[1],v[1]+q[3]*t[1]+q[2]*t[0]-q[0]*t[2],v[2]+q[3]*t[2]+q[0]*t[1]-q[1]*t[0]]}
    fn pose(rig:&crate::maps::ModelRig,index:usize,depth:usize)->Result<([f32;3],[f32;4])>{
        if depth>=64||index>=rig.nodes.len(){return invalid("Collision pose hierarchy is invalid");}let bone=&rig.nodes[index];
        if !bone.position.iter().chain(bone.rotation.iter()).all(|v|v.is_finite()){return invalid("Collision pose is non-finite");}
        if bone.parent<0{return Ok((bone.position,bone.rotation));}
        let (p,a)=pose(rig,bone.parent as usize,depth+1)?;let b=bone.rotation;let t=rotate(bone.position,a);
        Ok(([p[0]+t[0],p[1]+t[1],p[2]+t[2]],[a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]]))
    }
    let mut mesh=MeshData{label:format!("{} · actual default-pose collision",object.path),source:"halo-model-collision".into(),..Default::default()};
    for i in 0..n {
        let node=nodes+i*64;let name=r.string(node,32)?;
        let bone=rig.nodes.iter().position(|b|b.name==name).ok_or_else(||crate::SparkError::Invalid(format!("Collision bone {name} is not in the exact model")))?;
        let (position,rotation)=pose(&rig,bone,0)?;let (bsps,count)=region.block(&r,node+52,96,32)?;if count==0{continue;}
        if let Some((start,len,expected))=materials {
            for part in 0..count {
                let (faces,total)=region.block(&r,bsps+part*96+60,12,131072)?;
                for face in 0..total {
                    let index=r.u16(faces+face*12+10)? as usize;
                    if index>=len || r.u16(start+index*72+36)?!=expected {
                        return invalid(format!("Collision surface {} on {name} lost its CE impact material. Check the scenery material in the Inspector and rebuild.",face+1));
                    }
                }
            }
        }
        // Preview the default permutation as before. Mixed-material build checks
        // must account for every compiled collision partition.
        for partition in 0..if mixed.is_some(){count}else{1} {
        let bsps=bsps+partition*96;
        if let Some(out)=impacts.as_deref_mut(){
            out.partitions.push(ImpactPartition{node:i,partition,materials:Vec::new()});
        }
        let (surfaces,sn)=region.block(&r,bsps+60,12,131072)?;let (edges,en)=region.block(&r,bsps+72,24,262144)?;let (vertices,vn)=region.block(&r,bsps+84,16,131072)?;
        if mesh.positions.len()/3+vn>MAX_MODEL_VERTICES{return invalid("Object collision exceeds vertex budget");}let base=(mesh.positions.len()/3)as u32;
        for v in 0..vn {let at=vertices+v*16;let p=rotate([finite_model_float(&r,at)?,finite_model_float(&r,at+4)?,finite_model_float(&r,at+8)?],rotation);mesh.positions.extend_from_slice(&[p[0]+position[0],p[1]+position[1],p[2]+position[2]]);}
        for s in 0..sn {
            let first=r.u32(surfaces+s*12+4)?as usize;let mut edge=first;let mut polygon=vec![];
            for _ in 0..128 {
                if edge>=en{return invalid("Object collision edge escapes its array");}let at=edges+edge*24;let left=r.u32(at+16)?as usize==s;
                if !left&&r.u32(at+20)?as usize!=s{return invalid("Object collision edge has no matching surface");}
                let vertex=r.u32(at+if left{0}else{4})?;if vertex as usize>=vn{return invalid("Object collision vertex escapes its array");}polygon.push(base+vertex);
                edge=r.u32(at+if left{8}else{12})?as usize;if edge==first{break;}
            }
            if edge!=first{return invalid("Object collision polygon is not closed");}
            let triangles=crate::maps::source_polygon_triangles(&polygon,&mesh.positions)?;
            if let (Some((start,len)),Some(out))=(mixed,impacts.as_deref_mut()){
                let slot=r.u16(surfaces+s*12+10)? as usize;
                if slot>=len{return invalid("A compiled collision surface has no valid material. Review the scenery shaders and rebuild.");}
                let material=r.u16(start+slot*72+36)?;
                out.partitions.last_mut().unwrap().materials.push(material);
                out.triangles.resize(out.triangles.len()+triangles.len(),material);
            }
            for triangle in triangles{mesh.indices.extend_from_slice(&triangle);}
            if mesh.indices.len()>MAX_PREVIEW_INDICES{return invalid("Object collision exceeds triangle budget");}
        }
        }
    }
    if mesh.indices.is_empty(){return Ok(None);}Ok(Some(mesh))
}
pub fn preview_owned_object_collision(path:&std::path::Path,expected:&str,inspection:&crate::maps::MapInspection,object_id:u32)->Result<Option<MeshData>>{
    let (header,bytes,actual)=crate::maps::read_cache_snapshot_shared(path)?;
    if actual!=expected||actual!=inspection.sha256{return invalid("Collision source changed during inspection");}
    object_collision_mesh(&bytes,&header,&inspection.tags,object_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dense_preview_keeps_dynamic_placements_inside_the_shared_budget() {
        let placement = |id, kind: &str| SceneObject {
            id: format!("{kind}-{id}"),
            name: kind.to_owned(),
            kind: kind.to_owned(),
            tag_id: Some(id),
            position: [0.; 3],
            rotation: [0.; 3],
            scale: [1.; 3],
            visible: true,
            source_offset: None,
            rotation_offset: None,
            asset_id: None,
            source_model: None,
        };
        let mut objects: Vec<_> = (0..128).map(|id| placement(id, "Scenery")).collect();
        objects.extend([
            placement(128, "Vehicle"),
            placement(129, "Netgame item"),
            placement(130, "Biped"),
            placement(131, "Vehicle"),
            placement(131, "Vehicle"),
        ]);
        assert_eq!(placed_preview_model_ids(&objects[..3]), [0, 1, 2]);
        let ids = placed_preview_model_ids(&objects);
        assert_eq!(ids.len(), MAX_MODEL_TYPES + 1);
        assert_eq!(&ids[..6], &[0, 131, 129, 130, 1, 128]);
        assert_eq!(ids.iter().copied().collect::<HashSet<_>>().len(), ids.len());
    }

    #[test]
    fn region_rejects_before_or_after_and_accepts_exact_end() {
        let region=Region{begin:10,end:30,address:100};
        assert!(region.pointer(99,1).is_err());
        assert!(region.pointer(121,1).is_err());
        assert_eq!(region.pointer(100,20).unwrap(),10);
        assert_eq!(region.pointer(120,0).unwrap(),30);
    }
    #[test]
    fn untrusted_reflexive_counts_are_bounded() {
        let mut b=[0u8;32]; b[0..4].copy_from_slice(&100u32.to_le_bytes());
        assert!(Region{begin:0,end:32,address:0}.block(&Reader(&b),0,48,32).is_err());
    }
}

#[cfg(test)]
mod geometry_tests {
    use std::path::PathBuf;

    #[test]
    #[ignore = "requires the exact owner-supplied Black Echo cache"]
    fn native_control_mount_uses_the_compiled_terminal_model() {
        let source = PathBuf::from(std::env::var_os("SPARK_QA_EXTRACTION_CACHE").unwrap());
        let map = crate::maps::inspect_map(&source, None).unwrap();
        assert_eq!(map.sha256, "d113e9dbec1bae9554e7d4df3843ecc2bb6d40b4ee2c7cdf5f81831fc7b29b09");
        let terminal = map.tags.iter().find(|tag| tag.class == "ctrl"
            && tag.path.to_ascii_lowercase().ends_with("b40_holo control")).unwrap();
        let (_, mesh) = preview_owned_object_model(&source, &map.sha256, &map, terminal.id).unwrap();
        let offset = upright_model_base_offset(&mesh).unwrap();
        assert!((offset - 0.0995).abs() < 0.001, "measured native base: {offset}");
        assert_eq!(crate::maps::hash_file(&source).unwrap(), map.sha256);
    }
    use super::*;
    fn put32(b:&mut [u8],at:usize,v:u32){b[at..at+4].copy_from_slice(&v.to_le_bytes());}
    fn put16(b:&mut [u8],at:usize,v:u16){b[at..at+2].copy_from_slice(&v.to_le_bytes());}
    fn putf(b:&mut [u8],at:usize,v:f32){b[at..at+4].copy_from_slice(&v.to_le_bytes());}
    #[test]
    fn stationary_functions_preserve_unknowns_and_only_resolve_source_provable_values(){
        let mut b=vec![0u8;2600];let base=0x4044_0000;let region=Region{begin:0,end:b.len(),address:base};
        put32(&mut b,344,4);put32(&mut b,348,base+900);putf(&mut b,760,0.255);putf(&mut b,764,0.1);put16(&mut b,800,35);
        for i in 0..4{let p=900+i*360;put16(&mut b,p+12,(i+1)as u16);putf(&mut b,p+44,1.);}
        let original=b.clone();let values=stationary_object_functions(&Reader(&b),region,0,true).unwrap();assert_eq!(values,[None,None,Some(0.),None]);assert_eq!(b,original);
        assert_eq!(stationary_object_functions(&Reader(&b),region,0,false).unwrap(),[None;4]);
        put16(&mut b,0x108,4);put16(&mut b,900+30,2);
        assert_eq!(stationary_object_functions(&Reader(&b),region,0,false).unwrap()[0],Some(0.));
        put16(&mut b,900+30,6);
        assert_eq!(stationary_object_functions(&Reader(&b),region,0,false).unwrap()[0],None);
        put16(&mut b,0x108,0);put16(&mut b,900+30,0);
        put16(&mut b,800,1);assert_eq!(stationary_object_functions(&Reader(&b),region,0,true).unwrap()[2],Some(0.));
        put32(&mut b,900+720,1);assert_eq!(stationary_object_functions(&Reader(&b),region,0,true).unwrap()[2],Some(1.));
        put32(&mut b,900+720,2);assert_eq!(stationary_object_functions(&Reader(&b),region,0,true).unwrap()[2],None);
        put32(&mut b,900+720,0);put16(&mut b,900+720+12,8);assert_eq!(stationary_object_functions(&Reader(&b),region,0,true).unwrap()[2],None);
        put32(&mut b,348,base+2500);assert!(stationary_object_functions(&Reader(&b),region,0,true).is_err());
        put32(&mut b,344,5);assert!(stationary_object_functions(&Reader(&b),region,0,true).is_err());
    }
    #[test]
    fn authored_change_colors_use_positive_permutations_and_reject_corrupt_source() {
        let mut b=vec![0u8;1024];let base=0x4044_0000;let region=Region{begin:0,end:b.len(),address:base};
        assert!(object_colors(&Reader(&b),region,0).unwrap().is_none());
        put32(&mut b,356,1);put32(&mut b,360,base+400);put32(&mut b,432,2);put32(&mut b,436,base+500);
        putf(&mut b,528,1.);for(i,v)in [0.341176,0.403922,0.145098].iter().enumerate(){putf(&mut b,532+i*4,*v);}
        let original=b.clone();assert_eq!(object_colors(&Reader(&b),region,0).unwrap(),Some(vec![[0.341176,0.403922,0.145098]]));assert_eq!(b,original);
        putf(&mut b,528,f32::NAN);assert!(object_colors(&Reader(&b),region,0).is_err());putf(&mut b,528,1.);
        putf(&mut b,532,f32::INFINITY);assert!(object_colors(&Reader(&b),region,0).is_err());putf(&mut b,532,0.3);
        put32(&mut b,436,base+1020);assert!(object_colors(&Reader(&b),region,0).is_err());
    }
    #[test]
    fn compiled_environment_faces_need_bounded_subcluster_membership() {
        let mut bytes = vec![0; 0x1000];
        let base = 0x5000_0000;
        let region = Region { begin: 0, end: bytes.len(), address: base };
        let root = 0;
        put32(&mut bytes, root + 0xf8, 2);
        put32(&mut bytes, root + 0xfc, base + 0x300);
        put32(&mut bytes, root + 0x134, 1);
        put32(&mut bytes, root + 0x138, base + 0x400);
        put32(&mut bytes, 0x400 + 52, 1);
        put32(&mut bytes, 0x400 + 56, base + 0x480);
        put32(&mut bytes, 0x480 + 24, 1);
        put32(&mut bytes, 0x480 + 28, base + 0x520);
        put32(&mut bytes, root + 0x104, 1);
        put32(&mut bytes, root + 0x108, base + 0x600);
        put32(&mut bytes, 0x600 + 20, 1);
        put32(&mut bytes, 0x600 + 24, base + 0x640);
        put32(&mut bytes, 0x640 + 12, 7);
        put32(&mut bytes, 0x640 + 24, 2);
        let environment = HashSet::from([7]);
        let check = |bytes: &[u8]| verify_environment_surface_membership(
            &Reader(bytes), region, root, 11, &environment
        );
        assert!(check(&bytes).unwrap_err().to_string().contains("starting at surface 1"));
        put32(&mut bytes, 0x480 + 24, 2);
        put32(&mut bytes, 0x524, 1);
        check(&bytes).unwrap();
        put32(&mut bytes, 0x524, 2);
        assert!(check(&bytes).unwrap_err().to_string().contains("missing render surface 2"));
    }

    #[test]
    fn uncompressed_render_bsp_reads_real_surfaces_not_collision_edges() {
        let mut b=vec![0u8;0x5000];
        let tag=0x1000usize;
        let scenario=0x1800usize;
        let base=0x4044_0000u32;
        // Scenario structure BSP array.
        put32(&mut b,scenario+0x5a4,1);
        put32(&mut b,scenario+0x5a8,base+0xe00);
        let row=0x1e00;
        put32(&mut b,row,0x800);
        put32(&mut b,row+4,0x4800);
        put32(&mut b,row+8,0x5000_0000);
        put32(&mut b,0x800,0x5000_0020);
        let bsp=0x820;
        // Source sbsp lightmap tag dependency is stored at offset zero.
        b[bsp..bsp+4].copy_from_slice(b"mtib");
        put32(&mut b,bsp+12,0x0000_8899);
        put32(&mut b,bsp+0xf8,1);
        put32(&mut b,bsp+0xfc,0x5000_0360);
        put32(&mut b,bsp+0x104,1);
        put32(&mut b,bsp+0x108,0x5000_0380);
        // Triangle surface at BSP-space + 0x360.
        put16(&mut b,0xb60,0);put16(&mut b,0xb62,1);put16(&mut b,0xb64,2);
        // Lightmap material reflexive.
        put32(&mut b,0xb80+20,1);put32(&mut b,0xb80+24,0x5000_0400);
        let mat=0xc00;
        put32(&mut b,mat+12,0x0000_4321);
        put32(&mut b,mat+20,0);put32(&mut b,mat+24,1);
        put16(&mut b,mat+176,0);
        put32(&mut b,mat+180,3);
        put32(&mut b,mat+216,3*56);
        // Store an intentionally unusable raw-data file offset to ensure the
        // decoder uses the bounded BSP address pointer instead.
        put32(&mut b,mat+224,0xffff_ff00);
        put32(&mut b,mat+228,0x5000_3800);
        for (i,pos) in [[0.0,0.0,0.0],[1.0,0.0,0.0],[0.0,1.0,0.0]].iter().enumerate(){
            let v=0x4000+i*56;
            for k in 0..3{putf(&mut b,v+k*4,pos[k]);}
            putf(&mut b,v+20,1.0);
            putf(&mut b,v+48,pos[0]);putf(&mut b,v+52,pos[1]);
        }
        let header=MapHeader{version:7,engine:"Halo PC".into(),name:"fixture".into(),build:"test".into(),scenario_type:1,file_size:b.len() as u64,declared_size:b.len() as u32,tag_offset:tag as u32,tag_size:0x2000,crc32:0,flags:0,demo_layout:false,compressed:false,extended:false,legacy_tag_size_repair:false};
        let mesh=bsp_render_geometry(&b,&header,scenario).unwrap();
        assert_eq!(mesh.indices,[0,1,2]);
        assert_eq!(mesh.positions.len(),9);
        assert_eq!(mesh.normals.len(),9);
        assert_eq!(mesh.uvs.len(),6);
        assert_eq!(mesh.parts.len(),1);
        assert_eq!(mesh.material_ranges.len(),1);
        assert_eq!(mesh.material_ranges[0].shader_tag_id,0x4321);
        assert_eq!(mesh.material_ranges[0].lightmap_bitmap_tag_id,Some(0x8899));
        assert_eq!(mesh.material_ranges[0].index_count,3);
        assert_eq!(mesh.lightmap_uvs,vec![0.0;6]);
        let mut mcc=b.clone();
        let mut mcc_header=header.clone();
        mcc_header.version=13;
        put32(&mut mcc,tag,base+0x28);
        put32(&mut mcc,0x800+4,3*56);
        put32(&mut mcc,0x800+8,0x800);
        // Move metadata after the separate MCC raw vertex pool.
        mcc.copy_within(0x800..0xd00,0x3000);
        put32(&mut mcc,row,0x3000);
        put32(&mut mcc,row+4,0x500);
        mcc.copy_within(0x4000..0x4000+3*56,0x800);
        putf(&mut mcc,0x800+48,-2_098_191.5);
        assert_eq!(bsp_render_geometry(&mcc,&mcc_header,scenario).unwrap().uvs[0],-2_098_191.5);
        for invalid in [f32::NAN,17_000_000.] {
            putf(&mut mcc,0x800+48,invalid);
            assert!(bsp_render_geometry(&mcc,&mcc_header,scenario).is_err());
        }
        // The original Xbox uses the same faces, with packed normals and
        // secondary UVs in its separately bounded compressed material stream.
        let mut xbox=b.clone();let mut xbox_header=header.clone();xbox_header.version=5;
        put32(&mut xbox,scenario+0x5a8,0x803a_6e00);
        put16(&mut xbox,mat+176,1);put32(&mut xbox,mat+200,3);
        put32(&mut xbox,mat+236,120);put32(&mut xbox,mat+248,0x5000_3800);
        for (i,pos) in [[0.,0.,0.],[1.,0.,0.],[0.,1.,0.]].iter().enumerate(){
            let at=0x4000+i*32;for axis in 0..3{putf(&mut xbox,at+axis*4,pos[axis]);}
            put32(&mut xbox,at+12,511<<22);putf(&mut xbox,at+24,pos[0]);putf(&mut xbox,at+28,pos[1]);
            put16(&mut xbox,0x4000+96+i*8+4,if i==1{32767}else{0});put16(&mut xbox,0x4000+96+i*8+6,if i==2{32767}else{0});
        }
        put16(&mut xbox,0xb80,0);
        let recovered=bsp_render_geometry(&xbox,&xbox_header,scenario).unwrap();
        assert_eq!(recovered.indices,[0,1,2]);assert_eq!(recovered.normals,[0.,0.,1.,0.,0.,1.,0.,0.,1.]);assert_eq!(recovered.lightmap_uvs,[0.,0.,1.,0.,0.,1.]);
        put32(&mut xbox,mat+248,0x5000_47ff);assert!(bsp_render_geometry(&xbox,&xbox_header,scenario).is_err());
        assert!(!mesh.material_ranges[0].has_lightmap_uvs);
        // Inject a genuine bounded secondary stream and a valid lightmap page.
        put16(&mut b,0xb80,2);
        put32(&mut b,mat+216,3*(56+20));
        for i in 0..3 {
            let at=0x4000+3*56+i*20;
            putf(&mut b,at+12,i as f32*0.25);
            putf(&mut b,at+16,i as f32*0.5);
        }
        let lit=bsp_render_geometry(&b,&header,scenario).unwrap();
        assert_eq!(lit.lightmap_uvs,vec![0.,0.,0.25,0.5,0.5,1.0]);
        assert_eq!(lit.material_ranges[0].lightmap_page,2);
        assert!(lit.material_ranges[0].has_lightmap_uvs);
        for i in 0..3 {let at=0x4000+3*56+i*20;putf(&mut b,at,0.25);putf(&mut b,at+4,-0.5);putf(&mut b,at+8,0.125);}
        let radiosity=bsp_render_geometry(&b,&header,scenario).unwrap();
        assert!(radiosity.material_ranges[0].has_incident_radiosity);
        assert_eq!(radiosity.incident_radiosity,[0.25,-0.5,0.125].repeat(3));
        assert_ne!(radiosity.incident_radiosity,radiosity.normals);
        putf(&mut b,0x4000+3*56+2*20,f32::NAN);
        let invalid_radiosity=bsp_render_geometry(&b,&header,scenario).unwrap();
        assert!(!invalid_radiosity.material_ranges[0].has_incident_radiosity);
        assert_eq!(invalid_radiosity.incident_radiosity,vec![0.;9]);
        assert!(invalid_radiosity.material_ranges[0].has_lightmap_uvs);
        assert_eq!(invalid_radiosity.lightmap_uvs,lit.lightmap_uvs);
        putf(&mut b,0x4000+3*56+2*20+12,f32::INFINITY);
        let corrupt=bsp_render_geometry(&b,&header,scenario).unwrap();
        assert!(!corrupt.material_ranges[0].has_lightmap_uvs);
        assert_eq!(corrupt.lightmap_uvs,vec![0.;6]);
        // A non-bitmap dependency must never be published as a usable
        // lightmap source, regardless of its numerically plausible datum.
        b[bsp..bsp+4].copy_from_slice(b"dnos");
        let unbound=bsp_render_geometry(&b,&header,scenario).unwrap();
        assert!(unbound.material_ranges[0].lightmap_bitmap_tag_id.is_none());
        b[bsp..bsp+4].copy_from_slice(b"mtib");
        put32(&mut b,bsp+12,u32::MAX);
        let nulled=bsp_render_geometry(&b,&header,scenario).unwrap();
        assert!(nulled.material_ranges[0].lightmap_bitmap_tag_id.is_none());
        put32(&mut b,bsp+12,0x0000_8899);
        // A bad BSP pointer must never be treated as a valid file offset.
        put32(&mut b,mat+228,0xffff_ffff);
        assert!(bsp_render_geometry(&b,&header,scenario).is_err());
        put32(&mut b,mat+228,0x5000_3800);
        // Malformed triangles are rejected, not clamped into fake geometry.
        put16(&mut b,0xb60,9);
        assert!(bsp_render_geometry(&b,&header,scenario).is_err());
    }
    #[test]
    fn gbxmodel_lod_pair_requires_exact_levels_link_and_cache_cutoffs() {
        let mut b = vec![0u8; 0x1200];
        let header = MapHeader { version:609, engine:"CE".into(), name:"fixture".into(), build:"test".into(),
            scenario_type:1, file_size:b.len() as u64, declared_size:b.len() as u32, tag_offset:0, tag_size:0x1000,
            crc32:0, flags:0, demo_layout:false, compressed:false, extended:false, legacy_tag_size_repair:false };
        let tag = |id, class: &str, at| Tag { id, index:id as usize, class:class.into(), path:"pad".into(),
            data_offset:Some(at), external:false, fields:vec![], references:vec![], primary_bitmap_status:None, shader_preview:None };
        let tags = [tag(1, "scen", 0x100), tag(2, "mod2", 0x200)];
        b[0x128..0x12c].copy_from_slice(b"2dom");
        put32(&mut b, 0x134, 2);
        putf(&mut b, 0x218, 128.);
        let base = 0x4044_0000;
        for (at, count, ptr) in [
            (0x200 + 196, 1, 0x300), (0x300 + 64, 1, 0x400),
            (0x200 + 208, 2, 0x500), (0x500 + 36, 1, 0x600), (0x530 + 36, 1, 0x700),
        ] {
            put32(&mut b, at, count);
            put32(&mut b, at + 4, base + ptr);
        }
        // Geometry order is independent of LOD order. Index 1 is superhigh.
        put16(&mut b, 0x400 + 72, 1);
        put32(&mut b, 20, 0x1000);
        put32(&mut b, 28, 4 * 68);
        put32(&mut b, 32, 4 * 68 + 8);
        for (part, vertices) in [(0x600, 3), (0x700, 4)] {
            put32(&mut b, part + 72, vertices - 2);
            put32(&mut b, part + 88, vertices);
        }
        for i in 0..4 {
            putf(&mut b, 0x1000 + i * 68, (i % 2) as f32);
            putf(&mut b, 0x1000 + i * 68 + 4, (i / 2) as f32);
            put16(&mut b, 0x1000 + 4 * 68 + i * 2, i as u16);
        }
        let read = |bytes: &[u8]| gbxmodel_lod_pair(bytes, &header, &tags, 1, 128);
        let (near, far) = read(&b).unwrap();
        assert_eq!(near.indices, [0, 1, 2, 2, 1, 3]);
        assert_eq!(far.indices, [0, 1, 2]);
        for (off, value) in [(72, 0), (72, u16::MAX), (70, 1), (70, 2), (68, 1), (66, 1), (64, 1)] {
            let mut damaged = b.clone();
            put16(&mut damaged, 0x400 + off, value);
            assert!(read(&damaged).is_err());
            assert!(cached_model_mesh(&damaged, &header, &tags, 2).is_ok());
        }
        for off in [8, 12, 16, 20, 24] {
            let mut damaged = b.clone();
            putf(&mut damaged, 0x200 + off, 64.);
            assert!(read(&damaged).is_err());
        }
        put32(&mut b, 0x134, 3);
        assert!(read(&b).is_err());
    }

    #[test]
    fn static_model_reads_bounded_geometry_and_rejects_bad_indices() {
        let mut b=vec![0u8;0x1800];
        let base=0x4044_0000u32;
        let model=0x100;
        put32(&mut b,model+208,1);
        put32(&mut b,model+212,base+0x300);
        put32(&mut b,0x300+36,1);
        put32(&mut b,0x300+40,base+0x400);
        let p=0x400;
        put32(&mut b,p+72,1);put32(&mut b,p+76,0);
        // The cache-only transient vertex pointer is not a file offset.
        put32(&mut b,p+88,3);put32(&mut b,p+96,0xC945_0000);put32(&mut b,p+100,0);
        let raw=0x600;
        for (i,pos) in [[0.0,0.0,0.0],[1.0,0.0,0.0],[0.0,1.0,0.0]].iter().enumerate(){
            for k in 0..3{putf(&mut b,raw+i*68+k*4,pos[k]);}
            putf(&mut b,raw+i*68+20,1.0);
            putf(&mut b,raw+i*68+48,if i==1{1.}else{0.});
            putf(&mut b,raw+i*68+52,if i==2{1.}else{0.});
        }
        let indices=raw+3*68;
        put16(&mut b,indices,0);put16(&mut b,indices+2,1);put16(&mut b,indices+4,2);
        let region=Region{begin:0,end:0x1800,address:base};
        let mesh=gbxmodel_static_mesh(&Reader(&b),region,model,raw,3*68,3*68+6,false).unwrap();
        assert_eq!(mesh.indices,[0,1,2]);
        assert_eq!(mesh.positions.len(),9);
        assert_eq!(mesh.parts.len(),1);
        assert_eq!(mesh.uvs,[0.,0.,1.,0.,0.,1.],"native zero UV factors mean unit scale");
        putf(&mut b,model+48,2.);putf(&mut b,model+52,3.);
        let tiled=gbxmodel_static_mesh(&Reader(&b),region,model,raw,3*68,3*68+6,false).unwrap();
        assert_eq!(tiled.uvs,[0.,0.,2.,0.,0.,3.]);
        assert_eq!(tiled.positions,mesh.positions);assert_eq!(tiled.normals,mesh.normals);assert_eq!(tiled.indices,mesh.indices);
        for invalid_scale in [f32::NAN,f32::INFINITY,100_001.]{
            putf(&mut b,model+48,invalid_scale);
            assert!(gbxmodel_static_mesh(&Reader(&b),region,model,raw,3*68,3*68+6,false).is_err());
        }
        putf(&mut b,model+48,2.);
        let mut xbox=b.clone();put16(&mut xbox,p+84,5);put32(&mut xbox,p+100,base+0x500);put32(&mut xbox,0x504,base+0x600);put32(&mut xbox,p+76,base+0x900);
        for (i,pos) in [[0.,0.,0.],[1.,0.,0.],[0.,1.,0.]].iter().enumerate(){let at=0x600+i*32;for axis in 0..3{putf(&mut xbox,at+axis*4,pos[axis]);}put32(&mut xbox,at+12,511<<22);put16(&mut xbox,at+24,if i==1{32767}else{0});put16(&mut xbox,at+26,if i==2{32767}else{0});}
        for(i,index)in [0,1,2].into_iter().enumerate(){put16(&mut xbox,0x900+i*2,index);}
        let recovered=gbxmodel_static_mesh(&Reader(&xbox),region,model,0,0,0,true).unwrap();
        assert_eq!(recovered.indices,[0,1,2]);assert_eq!(recovered.uvs,[0.,0.,2.,0.,0.,3.]);
        put32(&mut xbox,0x504,base+0x17f0);assert!(gbxmodel_static_mesh(&Reader(&xbox),region,model,0,0,0,true).is_err());
        put16(&mut b,indices+4,4);
        assert!(gbxmodel_static_mesh(&Reader(&b),region,model,raw,3*68,3*68+6,false).is_err());
        // Bind pose remains available for multi-node static preview only.
        put16(&mut b,indices+4,2);
        put32(&mut b,model+184,3);
        put32(&mut b,model+188,base+0xa00);
        let pose=gbxmodel_static_mesh(&Reader(&b),region,model,raw,3*68,3*68+6,false).unwrap();
        assert!(pose.label.contains("bind-pose"));
        assert_eq!(pose.indices,[0,1,2]);
        // Reject a plausible in-file index location if outside model region.
        assert!(gbxmodel_static_mesh(&Reader(&b),region,model,raw,3*68,3*68+4,false).is_err());
    }
    #[test]
    fn object_collision_uses_exact_bone_pose_and_rejects_escaped_or_broken_edges() {
        let mut b=vec![0u8;0x4000];let address=0x4044_0000;
        let tag=|id,class:&str,at|Tag{id,index:id as usize,class:class.into(),path:format!("fixture/{id}"),data_offset:Some(at),external:false,fields:vec![],references:vec![],primary_bitmap_status:None,shader_preview:None};
        let tags=vec![tag(1,"scen",0x100),tag(2,"mod2",0x400),tag(3,"coll",0x1000)];
        let header=MapHeader{version:7,engine:"Halo PC".into(),name:"fixture".into(),build:"test".into(),scenario_type:1,file_size:b.len()as u64,declared_size:b.len()as u32,tag_offset:0,tag_size:b.len()as u32,crc32:0,flags:0,demo_layout:false,compressed:false,extended:false,legacy_tag_size_repair:false};
        b[0x128..0x12c].copy_from_slice(b"2dom");put32(&mut b,0x134,2);b[0x170..0x174].copy_from_slice(b"lloc");put32(&mut b,0x17c,3);
        put32(&mut b,20,0x3000);put32(&mut b,28,3*68);put32(&mut b,32,3*68+6);
        put32(&mut b,0x400+184,1);put32(&mut b,0x400+188,address+0x600);
        b[0x600..0x604].copy_from_slice(b"root");put16(&mut b,0x600+36,u16::MAX);putf(&mut b,0x600+40,2.);putf(&mut b,0x600+44,3.);putf(&mut b,0x600+48,4.);putf(&mut b,0x600+64,1.);
        put32(&mut b,0x400+208,1);put32(&mut b,0x400+212,address+0x800);put32(&mut b,0x800+36,1);put32(&mut b,0x800+40,address+0x900);
        put32(&mut b,0x900+72,1);put32(&mut b,0x900+88,3);
        for(i,p)in [[0.,0.,0.],[1.,0.,0.],[0.,1.,0.]].iter().enumerate(){for axis in 0..3{putf(&mut b,0x3000+i*68+axis*4,p[axis]);putf(&mut b,0x1800+i*16+axis*4,p[axis]);}put16(&mut b,0x3000+i*68+58,u16::MAX);putf(&mut b,0x3000+i*68+60,1.);}
        put16(&mut b,0x3000+3*68,0);put16(&mut b,0x3000+3*68+2,1);put16(&mut b,0x3000+3*68+4,2);
        put32(&mut b,0x1000+652,1);put32(&mut b,0x1000+656,address+0x1400);b[0x1400..0x1404].copy_from_slice(b"root");put32(&mut b,0x1400+52,1);put32(&mut b,0x1400+56,address+0x1500);
        for(offset,count,at)in [(60,1,0x1600),(72,3,0x1700),(84,3,0x1800)]{put32(&mut b,0x1500+offset,count);put32(&mut b,0x1500+offset+4,address+at);}
        for i in 0..3{let at=0x1700+i*24;put32(&mut b,at,i as u32);put32(&mut b,at+4,((i+1)%3)as u32);put32(&mut b,at+8,((i+1)%3)as u32);put32(&mut b,at+20,u32::MAX);}
        let mesh=object_collision_mesh(&b,&header,&tags,1).unwrap().unwrap();assert_eq!(mesh.positions,[2.,3.,4.,3.,3.,4.,2.,4.,4.]);assert_eq!(mesh.indices,[0,1,2]);
        putf(&mut b,0x600+60,std::f32::consts::FRAC_1_SQRT_2);putf(&mut b,0x600+64,std::f32::consts::FRAC_1_SQRT_2);
        put16(&mut b,0x102,4);putf(&mut b,0x104,2.75);putf(&mut b,0x108,1.);putf(&mut b,0x10c,2.);putf(&mut b,0x110,3.);
        let (_,model)=object_model_mesh(&b,&header,&tags,1,0).unwrap();assert!(model.rig.unwrap().nodes[0].rotation[2]<0.);
        let lighting=model.object_lighting.unwrap();assert_eq!(lighting.tag_class,"scen");
        let (startup,notes)=static_object_models(&b,&header,&tags,&[]);assert!(notes.is_empty(),"{notes:?}");let startup_lighting=startup.get(&1).unwrap().object_lighting.as_ref().unwrap();assert_eq!(startup_lighting.offset,lighting.offset);assert_eq!(startup_lighting.radius,lighting.radius);assert_eq!(startup_lighting.tag_class,"scen");
        assert_eq!(lighting.offset,[1.,2.,3.]);assert_eq!(lighting.radius,2.75);assert!(lighting.brighten);assert_eq!(lighting.casts_shadow,Some(true));
        put16(&mut b,0x102,5);assert_eq!(object_model_mesh(&b,&header,&tags,1,0).unwrap().1.object_lighting.unwrap().casts_shadow,Some(false));
        for bad in [f32::NAN,f32::INFINITY,-1.,1001.]{putf(&mut b,0x104,bad);assert!(object_model_mesh(&b,&header,&tags,1,0).unwrap().1.object_lighting.is_none());}
        putf(&mut b,0x104,2.75);putf(&mut b,0x108,f32::NAN);assert!(object_model_mesh(&b,&header,&tags,1,0).unwrap().1.object_lighting.is_none());
        put32(&mut b,0x1000+564,1);put32(&mut b,0x1000+568,address+0x1900);
        put16(&mut b,0x1900+36,6);
        assert!(checked_object_collision_mesh(&b,&header,&tags,1,Some(6)).unwrap().is_some());
        assert!(checked_object_collision_mesh(&b,&header,&tags,1,Some(7)).is_err());
        let mut impacts=CollisionImpacts::default();
        let surface=collision_with_impacts(&b,&header,&tags,1,None,Some(&mut impacts)).unwrap().unwrap();
        assert_eq!(impacts.triangles,vec![6;surface.indices.len()/3]);
        assert_eq!(serde_json::to_value(impacts.partitions).unwrap(),
            serde_json::json!([{"node":0,"partition":0,"materials":[6]}]));
        put16(&mut b,0x1600+10,1);
        assert!(checked_object_collision_mesh(&b,&header,&tags,1,Some(6)).is_err());
        put16(&mut b,0x1600+10,0);
        let rotated=object_collision_mesh(&b,&header,&tags,1).unwrap().unwrap();
        for(actual,expected)in rotated.positions.iter().zip([2.,3.,4.,2.,2.,4.,3.,3.,4.]){assert!((actual-expected).abs()<0.00001);}
        putf(&mut b,0x600+60,0.);putf(&mut b,0x600+64,1.);
        put32(&mut b,0x1700+8,99);assert!(object_collision_mesh(&b,&header,&tags,1).is_err());put32(&mut b,0x1700+8,1);
        put32(&mut b,0x1500+88,address+0x3fff);assert!(object_collision_mesh(&b,&header,&tags,1).is_err());
        put32(&mut b,0x17c,u32::MAX);assert!(object_collision_mesh(&b,&header,&tags,1).unwrap().is_none());
    }
}
