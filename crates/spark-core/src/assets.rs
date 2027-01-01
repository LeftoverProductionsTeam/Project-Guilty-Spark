//! Safe, source-only Wavefront OBJ ingestion for the Asset Workshop.
//!
//! Face position/texture/normal indices are independent in OBJ. To render
//! textured assets correctly each unique index tuple must become a separate
//! output vertex. No external materials, shaders or game tags are executed.
use crate::{invalid, maps::{MeshData, MeshPart}, Result, SparkError};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ObjImport {
    pub mesh: MeshData,
    #[serde(skip)]
    pub collision: Option<Box<ObjImport>>,
    #[serde(skip)]
    pub(crate) artwork_header: Option<[u8;128]>,
    #[serde(skip)]
    pub(crate) artwork_bytes: usize,
    #[serde(skip)]
    pub(crate) detail: Option<(String,[u8;128])>,
    pub has_uvs: bool,
    #[serde(default)]
    pub complete_uvs: bool,
    pub materials: Vec<String>,
    pub warnings: Vec<String>,
}

pub fn linked_images(text:&str)->Result<(String,Option<String>,Option<Vec<f32>>)>{
    let Some((body,base,_,_))=read_artwork(text)? else {return invalid("This model has no saved artwork.");};
    let (geometry,detail)=match read_detail(body)? {
        Some((rest,encoded,_,_))=>(rest,Some(encoded)),
        None=>(body,None),
    };
    let mapping=artwork_mapping(geometry)?;
    if detail.is_some() && mapping.as_ref().and_then(|v|v.get(4)).is_none(){
        return invalid("Restore the detail scale before copying.");
    }
    Ok((base,detail,mapping))
}

pub fn linked_artwork(text:&str)->Result<Option<(&str,String,&str)>> {
    let Some((body,encoded,digest,_))=read_artwork(text)? else {return Ok(None)};
    Ok(Some((read_detail(body)?.map_or(body,|row|row.0),encoded,digest)))
}

pub(crate) fn read_artwork(text:&str)->Result<Option<(&str,String,&str,Vec<u8>)>> {
    read_layer(text,"# spark-dds-v1 ")
}

pub(crate) fn read_detail(text:&str)->Result<Option<(&str,String,&str,Vec<u8>)>> {
    read_layer(text,"# spark-detail-v1 ")
}

fn read_layer<'a>(text:&'a str,marker:&str)->Result<Option<(&'a str,String,&'a str,Vec<u8>)>> {
    let Some(raw)=text.strip_prefix(marker) else {return Ok(None)};
    let Some((digest,tail))=raw.split_once('\n') else {return invalid("Missing model artwork")};
    let Some((block,rest))=tail.split_once("# end-spark-dds") else {return invalid("Incomplete model artwork")};
    let Some(visible)=rest.strip_prefix("\r\n").or_else(||rest.strip_prefix('\n')) else {return invalid("Malformed artwork boundary")};
    if !block.ends_with('\n') {return invalid("Incomplete model artwork line")}
    let mut encoded=String::new();
    for row in block.lines(){
        let Some(chunk)=row.strip_prefix("#:") else {return invalid("Malformed model artwork")};
        if chunk.len()>1024 || encoded.len()+chunk.len()>22_369_624 {return invalid("Model artwork exceeds its size limit")}
        encoded.push_str(chunk);
    }
    use base64::{engine::general_purpose::STANDARD, Engine};
    use sha2::{Digest,Sha256};
    let bytes=STANDARD.decode(&encoded).map_err(|_|SparkError::Invalid("Invalid model artwork encoding".into()))?;
    if bytes.len()<=128 || bytes.len()>16*1024*1024 || !bytes.starts_with(b"DDS ")
        || crate::hex_bytes(Sha256::digest(&bytes[128..]))!=digest.trim_end_matches('\r') {
        return invalid("The model texture changed. Copy the source model again.");
    }
    Ok(Some((visible,encoded,digest.trim_end_matches('\r'),bytes)))
}

// Only preserve Spark's three identity comments. Never copy arbitrary OBJ
// comments, local file names or material commands into an exchange file.
pub(crate) fn transfer_origin(body:&str)->Option<String> {
    let mut lines=body.lines();
    let map=lines.next()?.strip_prefix("# Halo 2 MCC map SHA-256 ")?;
    let (model,shader)=lines.next()?.strip_prefix("# Render model ")?.split_once(" shader ")?;
    let (bitmap,rest)=lines.next()?.strip_prefix("# Bitmap ")?.split_once(" image ")?;
    let (image,payload)=rest.split_once(" payload SHA-256 ")?;
    let hex=|s:&str| !s.is_empty() && s.bytes().all(|b|b.is_ascii_hexdigit());
    if ![map,payload].iter().all(|s|s.len()==64 && hex(s)) ||
        ![model,shader,bitmap].iter().all(|s|s.len()<=8 && hex(s)) ||
        image.len()>5 || !image.bytes().all(|b|b.is_ascii_digit()) || image.parse::<u16>().is_err() {
        return None;
    }
    Some(format!("# Halo 2 MCC map SHA-256 {map}\n# Render model {model} shader {shader}\n# Bitmap {bitmap} image {image} payload SHA-256 {payload}\n"))
}

pub(crate) const COLLISION_MARKER: &str = "\n# spark-collision-v1\n";
pub(crate) fn split_collision(text:&str)->Option<(&str,&str)> {
    let (visible,tail)=text.split_once("\n# spark-collision-v1")?;
    let hull=tail.strip_prefix("\r\n").or_else(||tail.strip_prefix('\n'))?;
    Some((visible,hull))
}
const MAX_VERTICES: usize = 1_000_000;
const MAX_INDICES: usize = 6_000_000;
const MAX_MATERIALS: usize = 256;
const MAX_PARTS: usize = 8192;

fn point(words: &mut std::str::SplitWhitespace<'_>, n: usize, line: usize) -> Result<Vec<f32>> {
    let mut coords = Vec::with_capacity(n);
    for _ in 0..n {
        let value = words.next().ok_or_else(|| {
            SparkError::Invalid(format!("Incomplete OBJ coordinate at line {}", line + 1))
        })?.parse::<f32>().map_err(|_| SparkError::Invalid(format!("Invalid OBJ coordinate at line {}", line + 1)))?;
        if !value.is_finite() || value.abs() > 1e7 {
            return invalid(format!("Non-finite or excessive OBJ coordinate at line {}", line + 1));
        }
        coords.push(value);
    }
    Ok(coords)
}

fn resolve_index(text: &str, count: usize, line: usize) -> Result<usize> {
    let parsed = text.parse::<i64>().map_err(|_| {
        SparkError::Invalid(format!("Invalid OBJ face index on line {}", line + 1))
    })?;
    let len = count as i64;
    let index = if parsed > 0 { parsed - 1 } else { len + parsed };
    if parsed == 0 || index < 0 || index >= len {
        return invalid(format!("OBJ face index is out of range on line {}", line + 1));
    }
    Ok(index as usize)
}

fn face_indices(text: &str, positions: usize, uvs: usize, normals: usize, line: usize)
    -> Result<(usize, Option<usize>, Option<usize>)>
{
    let mut parts = text.split('/');
    let vertex = resolve_index(parts.next().unwrap_or(""), positions, line)?;
    let texture = match parts.next() {
        Some(v) if !v.is_empty() => Some(resolve_index(v, uvs, line)?),
        _ => None,
    };
    let normal = match parts.next() {
        Some(v) if !v.is_empty() => Some(resolve_index(v, normals, line)?),
        _ => None,
    };
    if parts.next().is_some() {
        return invalid(format!("Too many OBJ face index components on line {}", line + 1));
    }
    Ok((vertex, texture, normal))
}

fn computed_normals(mesh: &mut MeshData, declared: &[bool]) {
    let vertex_count = mesh.positions.len() / 3;
    let mut sums = vec![[0.0f32; 3]; vertex_count];
    for triangle in mesh.indices.chunks_exact(3) {
        let [a, b, c] = [triangle[0] as usize, triangle[1] as usize, triangle[2] as usize];
        let position = |i: usize| [mesh.positions[i*3], mesh.positions[i*3+1], mesh.positions[i*3+2]];
        let pa = position(a); let pb = position(b); let pc = position(c);
        let ab = [pb[0]-pa[0], pb[1]-pa[1], pb[2]-pa[2]];
        let ac = [pc[0]-pa[0], pc[1]-pa[1], pc[2]-pa[2]];
        let normal = [ab[1]*ac[2]-ab[2]*ac[1], ab[2]*ac[0]-ab[0]*ac[2], ab[0]*ac[1]-ab[1]*ac[0]];
        for &i in &[a,b,c] {
            if !declared[i] {for j in 0..3 { sums[i][j] += normal[j]; }}
        }
    }
    for (i, v) in sums.iter().enumerate() {
        if declared[i] { continue; }
        let len = v.iter().map(|x| (*x)*(*x)).sum::<f32>().sqrt();
        let n = if len > 0.00001 { [v[0]/len,v[1]/len,v[2]/len] } else { [0.,0.,1.] };
        mesh.normals[i*3..i*3+3].copy_from_slice(&n);
    }
}

pub(crate) fn artwork_impact(body: &str) -> Option<String> {
    let mut header = body.lines();
    let first = header.next()?;
    let line = if first.starts_with("# Halo 2 MCC map SHA-256 ") {
        transfer_origin(body)?;
        header.nth(2)?
    } else {
        first
    };
    let value = line.strip_prefix("# CE impact ")?;
    crate::model_build::IMPACTS.contains(&value).then(|| value.to_owned())
}

// The exchange file may select existing material names, never arbitrary tag paths.
pub(crate) fn artwork_materials(body: &str, names: Option<&[String]>) -> Result<std::collections::BTreeMap<String,String>> {
    let mut selected = std::collections::BTreeMap::new();
    for line in body.lines().take_while(|s|s.starts_with('#')) {
        let Some(row) = line.strip_prefix("# CE texture ") else { continue };
        let Some((impact, name)) = row.split_once(' ') else {
            return invalid("Invalid saved texture assignment. Export the model from Asset Workshop again.");
        };
        if (impact != "-" && !crate::model_build::IMPACTS.contains(&impact))
            || name.is_empty() || name.len()>128 || name.contains(char::is_control) || name.contains('#')
            || selected.len()>=256 || names.is_some_and(|list| !list.iter().any(|n|n==name)) || selected.contains_key(name) {
            return invalid("A saved texture references an unknown or repeated material. Check the OBJ material names before importing.");
        }
        selected.insert(name.to_owned(), impact.to_owned());
    }
    Ok(selected)
}

#[test]
fn artwork_assignments_keep_exact_names() {
    let names = vec!["Hull A".to_owned(),"hull a".to_owned()];
    let result=artwork_materials("# CE texture glass Hull A\r\n# CE texture - hull a\nv 0 0 0",Some(&names)).unwrap();
    assert_eq!(result["Hull A"],"glass");
    assert_eq!(result["hull a"],"-");
    for bad in ["# CE texture glass Hull", "# CE texture bad Hull A", "# CE texture - Hull A\n# CE texture glass Hull A"] {
        assert!(artwork_materials(bad,Some(&names)).is_err());
    }
}

#[test]
fn artwork_impact_accepts_only_known_header_values() {
    let origin = format!("# Halo 2 MCC map SHA-256 {}\n# Render model ab shader cd\n# Bitmap ef image 0 payload SHA-256 {}\n", "a".repeat(64), "b".repeat(64));
    for impact in crate::model_build::IMPACTS {
        let text = format!("# CE impact {impact}\nv 0 0 0");
        assert_eq!(artwork_impact(&text).as_deref(), Some(impact));
        assert_eq!(artwork_impact(&format!("{origin}{text}")).as_deref(), Some(impact));
    }
    assert!(artwork_impact("# CE impact unknown").is_none());
    assert!(artwork_impact("v 0 0 0\n# CE impact glass").is_none());
}

/// Import actual OBJ texture coordinates, normals, and consecutive material groups.
/// This is a workshop mesh, not yet a Halo render/collision tag conversion.
// Apply after normal generation so a texture seam never changes shading.
// Source OBJ coordinates remain untouched when replacing a prior assignment.
fn artwork_mapping(text:&str)->Result<Option<Vec<f32>>> {
    let mut rows=text.lines().take_while(|line|line.starts_with('#'))
        .filter_map(|line|line.strip_prefix("# CE artwork UV "));
    let Some(row)=rows.next() else {return Ok(None);};
    let values=row.split_whitespace().take(6).map(str::parse::<f32>).collect::<std::result::Result<Vec<_>,_>>()
        .map_err(|_|SparkError::Invalid("Invalid saved texture scale or offset".into()))?;
    if rows.next().is_some() || !matches!(values.len(),4|5) || !values.iter().all(|v|v.is_finite()) {
        return invalid("Invalid saved texture scale or offset.");
    }
    if values.get(4).is_some_and(|&repeat|repeat<=0. || repeat>1024.) {
        return invalid("Choose a positive CE detail scale up to 1024.");
    }
    Ok(Some(values))
}

fn artwork_uvs(text:&str,mesh:&mut MeshData)->Result<()> {
    let Some(values)=artwork_mapping(text)? else {return Ok(());};
    if mesh.artwork_materials.is_empty() || mesh.uvs.len()/2!=mesh.positions.len()/3 {
        return invalid("Choose a mapped material with complete texture coordinates.");
    }
    mesh.artwork_detail_repeat=values.get(4).copied();
    let mut shared=HashSet::new();
    for part in &mesh.parts {
        if !mesh.artwork_materials.contains_key(&part.name) {
            shared.extend(mesh.indices[part.index_start..part.index_start+part.index_count].iter().copied());
        }
    }
    let mut mapped=HashMap::new();
    for part in &mesh.parts {
        if !mesh.artwork_materials.contains_key(&part.name){continue;}
        for index in &mut mesh.indices[part.index_start..part.index_start+part.index_count] {
            if let Some(&new)=mapped.get(index){*index=new;continue;}
            let i=*index as usize;
            let u=mesh.uvs[i*2]*values[0]+values[2];
            let v=1.-((1.-mesh.uvs[i*2+1])*values[1]+values[3]);
            if !u.is_finite() || !v.is_finite(){return invalid("Texture coordinates exceed the supported range.");}
            let next=if shared.contains(index) {
                let n=mesh.positions.len()/3;
                if n>=MAX_VERTICES {return invalid("Too many vertices to split this material seam.");}
                mesh.positions.extend_from_within(i*3..i*3+3);
                mesh.normals.extend_from_within(i*3..i*3+3);
                mesh.uvs.extend_from_slice(&[u,v]);
                n as u32
            }else{
                mesh.uvs[i*2..i*2+2].copy_from_slice(&[u,v]);
                *index
            };
            mapped.insert(*index,next);
            *index=next;
        }
    }
    Ok(())
}

pub fn parse_obj(text: &str) -> Result<ObjImport> {
    if text.len() > 64 * 1024 * 1024 { return invalid("OBJ limit is 64 MiB"); }
    let (text,artwork_sha256,artwork_header,artwork_bytes)=match read_artwork(text)? {
        Some((body,_,hash,bytes))=>(body,Some(hash.to_string()),Some(bytes[..128].try_into().unwrap()),bytes.len()),
        None=>(text,None,None,0),
    };
    let (text,detail,artwork_bytes)=match read_detail(text)? {
        Some((rest,_,hash,bytes))=>{
            if artwork_sha256.is_none() || rest.starts_with("# spark-detail-v1 ") {
                return invalid("A detail image needs one base texture.");
            }
            crate::native_operations::lightmap_page::scenery_bitmap(&bytes)?;
            (rest,Some((hash.to_string(),bytes[..128].try_into().unwrap())),artwork_bytes+bytes.len())
        }
        None=>(text,None,artwork_bytes)
    };
    // A single bounded comment block is part of the same hashed source.
    // Parsing each stream separately keeps all Wavefront indices local.
    if let Some((render, block)) = split_collision(text) {
        let mut body = String::new();
        for row in block.lines() {
            let line = row.strip_prefix("#|").ok_or_else(|| SparkError::Invalid("Incomplete embedded collision. Copy the model again.".into()))?;
            if line.contains("spark-collision-v1") {
                return invalid("Nested collision sources are unsupported");
            }
            body.push_str(line);
            body.push('\n');
        }
        let mut visible = parse_obj(render)?;
        let mut hull = parse_obj(&body)?;
        // Early Halo 2 exchanges used the preview group label for the one hull slot.
        if hull.materials.len()==1 && hull.materials[0]=="part_collision" {
            hull.materials[0]="collision".into();
            for part in &mut hull.mesh.parts {part.name="collision".into();}
        }
        if !hull.complete_uvs || hull.mesh.positions.len()!=hull.mesh.normals.len()
            || hull.mesh.indices.len()>4096*3 || hull.mesh.positions.len()>65535*3
            || hull.materials.is_empty() || hull.materials.len()>32
            || hull.materials.iter().any(|name|name!="collision" && (!name.strip_prefix("collision_").is_some_and(|id|crate::model_build::IMPACTS.contains(&id)))) {
            return invalid("Use complete collision geometry and a supported CE impact for each collision group.");
        }
        if visible.materials.len()!=1 && hull.materials.iter().any(|name|name=="collision") {
            return invalid("With multiple visible materials, give each collision group its own impact, such as collision_stone or collision_ice.");
        }
        if visible.mesh.artwork_sha256.is_some() || hull.mesh.artwork_sha256.is_some() {
            return invalid("Keep only one texture at the beginning of the model.");
        }
        visible.mesh.artwork_impact=artwork_sha256.as_ref().and_then(|_| artwork_impact(render));
        if artwork_sha256.is_some() {
            visible.mesh.artwork_materials=artwork_materials(render,Some(&visible.materials))?;
            artwork_uvs(render,&mut visible.mesh)?;
        }
        visible.mesh.artwork_sha256=artwork_sha256;
        visible.artwork_header=artwork_header;
        visible.artwork_bytes=artwork_bytes;
        if detail.is_some()&&visible.mesh.artwork_detail_repeat.is_none(){return invalid("Restore the detail scale before importing.");}
        visible.mesh.artwork_detail_sha256=detail.as_ref().map(|(hash,_)|hash.clone());
        visible.detail=detail;
        let mut bounds = [[f32::INFINITY; 3], [f32::NEG_INFINITY; 3]];
        for p in hull.mesh.positions.chunks_exact(3) {
            for axis in 0..3 {
                bounds[0][axis] = bounds[0][axis].min(p[axis]);
                bounds[1][axis] = bounds[1][axis].max(p[axis]);
            }
        }
        visible.mesh.linked_collision_bounds = Some(bounds);
        visible.collision=Some(Box::new(hull));
        return Ok(visible);
    }
    let mut mesh = MeshData {
        label: "Imported OBJ mesh".into(), source: "obj".into(), artwork_impact:artwork_sha256.as_ref().and_then(|_| artwork_impact(text)), artwork_sha256, transfer_origin:transfer_origin(text), ..Default::default()
    };
    let mut raw_positions: Vec<[f32;3]> = Vec::new();
    let mut raw_uvs: Vec<[f32;2]> = Vec::new();
    let mut raw_normals: Vec<[f32;3]> = Vec::new();
    let mut material_names: Vec<String> = Vec::new();
    let mut known_materials = HashSet::<String>::new();
    let mut vertex_map = HashMap::<(usize,Option<usize>,Option<usize>), u32>::new();
    let mut declared_normals = Vec::<bool>::new();
    let mut warnings = Vec::new();
    let mut active_material = "default".to_string();
    let mut active_part_start = 0usize;
    let mut polygons = false;
    let mut partial_uvs = false;
    let mut referenced_uvs = false;
    let mut has_external_material_library = false;
    let mut any_faces = false;

    for (line_no, line) in text.lines().enumerate() {
        let comment = line.trim_start();
        if comment.starts_with("# spark-dds-") || comment.starts_with("# end-spark-dds") {
            return invalid("The model has an incomplete or duplicate texture section. Copy the source model again.");
        }
        if comment.starts_with("# spark-collision-") || comment.starts_with("#|v ") || comment.starts_with("#|f ") {
            return invalid("The OBJ has incomplete or unsupported collision data. Export the model again with its full collision section.");
        }
        let mut words = line.split_whitespace();
        match words.next() {
            Some("v") => {
                let p = point(&mut words,3,line_no)?;
                raw_positions.push([p[0],p[1],p[2]]);
                if raw_positions.len() > MAX_VERTICES {return invalid("OBJ exceeds one million source vertices");}
            }
            Some("vt") => {
                let uv=point(&mut words,2,line_no)?;
                raw_uvs.push([uv[0],uv[1]]);
                if raw_uvs.len() > MAX_VERTICES {return invalid("OBJ exceeds one million UV coordinates");}
            }
            Some("vn") => {
                let n=point(&mut words,3,line_no)?;
                raw_normals.push([n[0],n[1],n[2]]);
                if raw_normals.len() > MAX_VERTICES {return invalid("OBJ exceeds one million normals");}
            }
            Some("mtllib") => has_external_material_library = true,
            Some("usemtl") => {
                // Material names in exported models may contain spaces. A second word
                // must not collapse two independently assigned shader slots.
                let name = line.trim_start()["usemtl".len()..].split('#').next().unwrap_or("").trim();
                let next = if name.is_empty() { "default" } else { name };
                if next.chars().any(char::is_control) {return invalid("Invalid character in OBJ material name");}
                if next.len()>128 {return invalid("OBJ material name exceeds 128 bytes");}
                if !known_materials.contains(next) {
                    if known_materials.len()>=MAX_MATERIALS{return invalid("OBJ exceeds 256 materials; consolidate unused material directives");}
                    known_materials.insert(next.to_string());material_names.push(next.to_string());
                }
                if next != active_material {
                    if mesh.indices.len() > active_part_start {
                        if mesh.parts.len()>=MAX_PARTS{return invalid("OBJ exceeds 8192 material groups; consolidate source groups");}
                        mesh.parts.push(MeshPart {name:active_material.clone(),index_start:active_part_start,index_count:mesh.indices.len()-active_part_start});
                    }
                    active_part_start=mesh.indices.len();active_material=next.to_string();
                }
            }
            Some("f") => {
                if !known_materials.contains(&active_material) {if known_materials.len()>=MAX_MATERIALS{return invalid("OBJ exceeds 256 materials");}known_materials.insert(active_material.clone());material_names.push(active_material.clone());}
                let mut indices = Vec::<u32>::new();
                for token in words {
                    if token.starts_with('#') { break; }
                    let tuple=face_indices(token,raw_positions.len(),raw_uvs.len(),raw_normals.len(),line_no)?;
                    let idx=if let Some(&existing)=vertex_map.get(&tuple) { existing } else {
                        if mesh.positions.len()/3 >= MAX_VERTICES {return invalid("OBJ exceeds one million unique render vertices");}
                        let next = (mesh.positions.len()/3) as u32;
                        mesh.positions.extend_from_slice(&raw_positions[tuple.0]);
                        let uv=tuple.1.map(|id|raw_uvs[id]).unwrap_or([0.,0.]);
                        mesh.uvs.extend_from_slice(&uv);
                        referenced_uvs |= tuple.1.is_some();
                        partial_uvs |= tuple.1.is_none();
                        let normal=tuple.2.map(|id|raw_normals[id]).unwrap_or([0.,0.,0.]);
                        mesh.normals.extend_from_slice(&normal);
                        declared_normals.push(tuple.2.is_some());
                        vertex_map.insert(tuple,next);
                        next
                    };
                    indices.push(idx);
                    if indices.len()>1024 {return invalid("OBJ face exceeds 1024 vertices");}
                }
                if indices.len()<3 {return invalid("OBJ face has fewer than three vertices");}
                any_faces = true;
                polygons |= indices.len()>3;
                for i in 1..indices.len()-1 {
                    if mesh.indices.len()+3 > MAX_INDICES {return invalid("OBJ exceeds two million triangles");}
                    let [a,b,c] = [indices[0],indices[i],indices[i+1]];
                    if a == b || b == c || c == a {
                        return invalid(format!("Degenerate face on line {}",line_no+1));
                    }
                    mesh.indices.extend_from_slice(&[a,b,c]);
                }
            }
            _ => {}
        }
    }
    if !any_faces || mesh.indices.is_empty() {return invalid("OBJ contains no usable mesh triangles");}
    if mesh.indices.len() > active_part_start {
        if mesh.parts.len()>=MAX_PARTS{return invalid("OBJ exceeds 8192 material groups");}
        mesh.parts.push(MeshPart {
            name: active_material.clone(),
            index_start: active_part_start,
            index_count: mesh.indices.len()-active_part_start,
        });
    }
    if mesh.artwork_sha256.is_some() {
        mesh.artwork_materials=artwork_materials(text,Some(&material_names))?;
    }
    computed_normals(&mut mesh,&declared_normals);
    if mesh.artwork_sha256.is_some(){artwork_uvs(text,&mut mesh)?;}
    if !referenced_uvs {mesh.uvs.clear();}
    if polygons {warnings.push("Polygon faces were fan-triangulated. Concave polygons should be triangulated in the source DCC tool.".into());}
    if referenced_uvs && partial_uvs {warnings.push("Some face corners lack UVs; untextured corners received (0, 0).".into());}
    if has_external_material_library {warnings.push("Material group names are preserved; external MTL/texture image files are not automatically loaded.".into());}
    warnings.push("OBJ source preserved. QuickForge/Workshop can compile closed static scenery with complete UVs and assigned Halo materials; animated assets and compiled-map additions need their native source workflows.".into());
    if detail.is_some()&&mesh.artwork_detail_repeat.is_none(){return invalid("Restore the detail scale before importing.");}
    mesh.artwork_detail_sha256=detail.as_ref().map(|(hash,_)|hash.clone());
    Ok(ObjImport {mesh,collision:None,artwork_header,artwork_bytes,detail,has_uvs:referenced_uvs,complete_uvs:referenced_uvs && !partial_uvs,materials:material_names,warnings})
}
