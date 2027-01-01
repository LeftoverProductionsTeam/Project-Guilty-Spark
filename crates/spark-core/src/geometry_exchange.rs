//! A bounded external OBJ fork. Native tags, source assets and history remain
//! under their existing owners; adopting a review uses the ordinary OBJ import.
use crate::{assets, invalid, library::Library, project, reject_links, Result, SparkError};
use serde::{Deserialize, Serialize};
use std::{fs, io::Read, path::{Path, PathBuf}};
use sha2::{Digest, Sha256};
const MAX_BYTES: u64 = 64 * 1024 * 1024;
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
pub struct Handoff {
    pub schema_version: u32, pub id: String, pub project_id: String,
    pub asset_id: String, pub baseline_sha256: String, pub source_sha256: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub struct Prepared { pub handoff: Handoff, pub working_path: PathBuf }
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub struct Review {
    pub handoff: Handoff, pub working_path: PathBuf, pub sha256: String,
    pub changed: bool, pub vertices: usize, pub triangles: usize, pub complete_uvs: bool,
    pub materials: Vec<String>, pub warnings: Vec<String>,
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub struct Stamp { pub bytes:u64, pub modified_nanos:String }
pub fn stamp(lib:&Library,project_id:&str,id:&str)->Result<Stamp>{
    lib.get(project_id)?;let path=folder(lib,project_id,id)?.join("working.obj");reject_links(&path)?;
    let meta=fs::metadata(path)?;if !meta.is_file()||meta.len()>MAX_BYTES{return invalid("Geometry working file exceeds its bounds");}
    Ok(Stamp{bytes:meta.len(),modified_nanos:meta.modified()?.duration_since(std::time::UNIX_EPOCH).map_err(|_|SparkError::Invalid("Invalid source timestamp".into()))?.as_nanos().to_string()})
}
fn bounded(path:&Path, max:u64)->Result<Vec<u8>>{
    reject_links(path)?;
    let meta=fs::metadata(path)?;
    if !meta.is_file()||meta.len()>max{return invalid("Geometry source exceeds its ordinary-file/size bound");}
    let mut bytes=vec![];fs::File::open(path)?.take(max+1).read_to_end(&mut bytes)?;
    if bytes.len() as u64>max{return invalid("Geometry source grew beyond its size bound");}Ok(bytes)
}
fn digest(bytes:&[u8])->String{crate::hex_bytes(Sha256::digest(bytes))}
fn folder(lib:&Library,project_id:&str,id:&str)->Result<PathBuf>{
    uuid::Uuid::parse_str(id).map_err(|_|SparkError::Invalid("Invalid geometry handoff identity".into()))?;
    let root=lib.project_dir(project_id)?.join("geometry-handoffs").join(id);reject_links(&root)?;Ok(root)
}
fn source(lib:&Library,p:&project::Project,asset_id:&str)->Result<(Vec<u8>,String)>{
    let a=p.assets.iter().find(|a|a.id==asset_id&&a.kind=="obj").ok_or_else(||SparkError::Invalid("Select an imported OBJ in this project's Asset workshop".into()))?;
    uuid::Uuid::parse_str(asset_id).map_err(|_|SparkError::Invalid("Invalid source asset identity".into()))?;
    let expected=if lib.is_memory_first(){
        // Active workspaces keep admitted assets as verified references. The
        // handoff below still creates private baseline/working copies; never
        // give an external editor the original referenced asset to overwrite.
        crate::library::validate_local_input_path(&a.path)?;a.path.clone()
    }else{lib.project_dir(&p.id)?.join("assets").join(format!("{asset_id}.obj"))};
    reject_links(&a.path)?;reject_links(&expected)?;
    if fs::canonicalize(&a.path)?!=fs::canonicalize(expected)?{return invalid("Geometry does not belong to this project");}
    let bytes=bounded(&a.path,MAX_BYTES)?;
    if digest(&bytes)!=a.sha256{return invalid("Original geometry source changed; preserve and reimport it before handoff");}
    assets::parse_obj(std::str::from_utf8(&bytes).map_err(|_|SparkError::Invalid("OBJ source must be UTF-8".into()))?)?;
    Ok((bytes,a.sha256.clone()))
}
pub fn prepare(lib:&Library,project_id:&str,asset_id:&str)->Result<Prepared>{
    let p=lib.get(project_id)?;let(bytes,sha)=source(lib,&p,asset_id)?;
    let parent=lib.project_dir(project_id)?.join("geometry-handoffs");reject_links(&parent)?;
    if parent.exists()&&fs::read_dir(&parent)?.count()>=16{return invalid("Sixteen geometry forks are retained for this project. Reuse a saved handoff; no source was removed");}
    let id=uuid::Uuid::new_v4().to_string();let root=folder(lib,project_id,&id)?;fs::create_dir_all(&root)?;
    let handoff=Handoff{schema_version:1,id,project_id:project_id.into(),asset_id:asset_id.into(),baseline_sha256:sha,source_sha256:p.source.map(|s|s.sha256)};
    project::atomic_write(&root.join("baseline.obj"),&bytes,false)?;
    project::atomic_write(&root.join("working.obj"),&bytes,false)?;
    project::atomic_write(&root.join("handoff.json"),&serde_json::to_vec_pretty(&handoff)?,false)?;
    Ok(Prepared{handoff,working_path:root.join("working.obj")})
}
pub fn prepared(lib:&Library,project_id:&str,id:&str)->Result<Prepared>{
    Ok(checked_fork(lib,project_id,id)?.0)
}

fn checked_fork(lib:&Library,project_id:&str,id:&str)->Result<(Prepared,Vec<u8>)>{
    let root=folder(lib,project_id,id)?;
    let handoff:Handoff=serde_json::from_slice(&bounded(&root.join("handoff.json"),16*1024)?)?;
    if handoff.schema_version!=1||handoff.id!=id||handoff.project_id!=project_id{return invalid("Geometry handoff belongs to another project or version");}
    let p=lib.get(project_id)?;let(_,original)=source(lib,&p,&handoff.asset_id)?;
    let baseline=bounded(&root.join("baseline.obj"),MAX_BYTES)?;
    if original!=handoff.baseline_sha256||p.source.as_ref().map(|s|&s.sha256)!=handoff.source_sha256.as_ref()
        ||digest(&baseline)!=handoff.baseline_sha256{
        return invalid("Geometry baseline or map source changed; keep this fork for recovery and prepare the correct source");
    }
    Ok((Prepared{handoff,working_path:root.join("working.obj")},baseline))
}

// Build the exact candidate twice, once for review and again on Apply. Never
// modify Blender's file or let a stripped OBJ comment silently change physics.
fn candidate(lib:&Library,project_id:&str,id:&str)->Result<(Prepared,Vec<u8>,bool)>{
    let (ready,baseline)=checked_fork(lib,project_id,id)?;
    let mut bytes=bounded(&ready.working_path,MAX_BYTES)?;
    restore_artwork(&baseline,&mut bytes)?;
    let restored=restore_collision(&baseline,&mut bytes)?;
    Ok((ready,bytes,restored))
}
fn restore_artwork(baseline:&[u8],edited:&mut Vec<u8>)->Result<()>{
    let utf8=|_|SparkError::Invalid("Geometry must be UTF-8".into());
    let original=std::str::from_utf8(baseline).map_err(utf8)?;
    let (visible,expected)=match assets::linked_artwork(original)? {
        Some((body,art,_))=>(body,Some(art)),
        None=>(original,None),
    };
    let origin=assets::transfer_origin(visible);
    if expected.is_none() && origin.is_none(){return Ok(())}
    let text=std::str::from_utf8(edited).map_err(utf8)?;
    let body=if let Some((body,saved,_))=assets::linked_artwork(text)? {
        if expected.as_ref()!=Some(&saved) || original[..original.len()-visible.len()].replace("\r\n","\n")!=text[..text.len()-body.len()].replace("\r\n","\n"){return invalid("Model artwork changed outside Spark. Export the visible geometry without comments to retain the saved texture.")}
        body
    }else{
        if text.lines().any(|line|line.starts_with("#:")||line.starts_with("# end-spark-dds")){
            return invalid("The external editor kept only part of the texture. Export without comments to retain the saved texture.")
        }
        text
    };
    let existing=assets::transfer_origin(body);
    if existing.is_some() && existing!=origin {
        return invalid("The source map or tag changed. Export without comments to keep the original transfer record.");
    }
    let header=&baseline[..baseline.len()-visible.len()];
    let impact=expected.as_ref().and_then(|_|assets::artwork_impact(visible));
    let current=assets::artwork_impact(body);
    if expected.is_some() && current.is_some() && current!=impact {
        return invalid("The CE impact material changed outside Spark. Export geometry without comments, then choose the material in Details.");
    }
    let missing=if existing.is_none(){origin.as_deref().unwrap_or("")}else{""};
    let insert=impact.filter(|_|current.is_none());
    let mut material=insert.map(|value|format!("# CE impact {value}\n")).unwrap_or_default();
    if expected.is_some() {
        let uv=|source:&str|source.lines().take_while(|line|line.starts_with('#')).find(|line|line.starts_with("# CE artwork UV ")).map(str::to_owned);
        match (uv(visible),uv(body)){
            (Some(line),None)=>material.push_str(&format!("{line}\n")),
            (a,b) if a!=b=>return invalid("Texture mapping changed outside Spark. Export without comments to keep the original mapping."),
            _=>{}
        }
        let saved=assets::artwork_materials(visible,None)?;
        let retained=assets::artwork_materials(body,None)?;
        if !retained.is_empty() && retained!=saved {
            return invalid("Texture assignments changed outside Spark. Export without comments to keep the original assignments.");
        }
        if retained.is_empty() {
            for (name,id) in saved {material.push_str(&format!("# CE texture {id} {name}\n"));}
        }
    }
    if missing.is_empty() && material.is_empty() && text.len()-body.len()==header.len(){return Ok(())}
    // Keep the three original identity lines ahead of the material even when
    // an editor retained only those lines, including Windows line endings.
    let split=if !material.is_empty() && existing.is_some() {
        body.match_indices('\n').nth(2).map(|(i,_)|i+1)
            .ok_or_else(||SparkError::Invalid("Incomplete model source header".into()))?
    }else{0};
    let size=header.len()+missing.len()+material.len()+body.len();
    if size>MAX_BYTES as usize{return invalid("Geometry and saved texture exceed 64 MiB.")}
    let mut restored=Vec::with_capacity(size);
    restored.extend_from_slice(header);
    restored.extend_from_slice(missing.as_bytes());
    restored.extend_from_slice(&body.as_bytes()[..split]);
    restored.extend_from_slice(material.as_bytes());
    restored.extend_from_slice(&body.as_bytes()[split..]);
    *edited=restored;
    Ok(())
}
fn restore_collision(baseline:&[u8],edited:&mut Vec<u8>)->Result<bool>{
    let utf8=|_|SparkError::Invalid("Geometry must be UTF-8".into());
    let original=std::str::from_utf8(baseline).map_err(utf8)?;
    let Some((_,hull))=assets::split_collision(original) else {return Ok(false)};
    let text=std::str::from_utf8(edited).map_err(utf8)?;
    if let Some((_, saved))=assets::split_collision(text) {
        // Some editors retain the marker but discard a tail of comment rows.
        // Even a partial hull can still parse as a valid triangle mesh.
        if !saved.lines().eq(hull.lines()) {
            return invalid("The saved copy changed or lost part of its collision. Export the visible model without comments to reuse the original collision.");
        }
        return Ok(false)
    }
    if text.contains("spark-collision-v1") || text.lines().any(|row|row.starts_with("#|")){
        return invalid("Collision is incomplete. Export the visible model without comments to keep the original collision.");
    }
    if edited.len()+assets::COLLISION_MARKER.len()+hull.len()>MAX_BYTES as usize {
        return invalid("The edited mesh and its original collision exceed 64 MiB.");
    }
    edited.extend_from_slice(assets::COLLISION_MARKER.as_bytes());
    edited.extend_from_slice(hull.as_bytes());
    Ok(true)
}
pub fn review(lib:&Library,project_id:&str,id:&str)->Result<Review>{
    let (ready,bytes,restored)=candidate(lib,project_id,id)?;
    let mut parsed=assets::parse_obj(std::str::from_utf8(&bytes).map_err(|_|SparkError::Invalid("Edited OBJ must be UTF-8".into()))?)?;
    if restored {
        parsed.warnings.insert(0,"The editor removed collision. Applying this revision keeps the original collision shape. Check its fit if you moved or resized the model.".into());
    }
    let sha=digest(&bytes);
    Ok(Review{changed:sha!=ready.handoff.baseline_sha256,handoff:ready.handoff,working_path:ready.working_path,sha256:sha,
        vertices:parsed.mesh.positions.len()/3,triangles:parsed.mesh.indices.len()/3,complete_uvs:parsed.complete_uvs,
        materials:parsed.materials,warnings:parsed.warnings})
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Accepted {
    pub path: PathBuf,
    pub asset_id: String,
}

/// Admit the exact reviewed bytes to the project's retained asset sources.
/// Blender can keep writing its working file without changing accepted edits.
pub fn pin_review(lib: &Library, project_id: &str, id: &str, sha256: &str) -> Result<Accepted> {
    let (ready,bytes,_)=candidate(lib,project_id,id)?;
    let actual = digest(&bytes);
    if actual != sha256 {
        return invalid("Geometry changed since review. Review the new Blender save first.");
    }
    if actual == ready.handoff.baseline_sha256 {
        return invalid("The working geometry still matches the original.");
    }
    let text = std::str::from_utf8(&bytes)
        .map_err(|_| SparkError::Invalid("Edited OBJ must be UTF-8".into()))?;
    assets::parse_obj(text)?;

    let root = lib.project_dir(project_id)?.join("geometry-revisions");
    reject_links(&root)?;
    fs::create_dir_all(&root)?;
    let path = root.join(format!("{actual}.obj"));
    reject_links(&path)?;
    if !path.exists() {
        let mut total = 0;
        for (index, entry) in fs::read_dir(&root)?.enumerate() {
            let entry = entry?;
            let metadata = fs::symlink_metadata(entry.path())?;
            if index >= 32 || !metadata.is_file() {
                return invalid("The retained geometry revision directory needs review before accepting more geometry.");
            }
            total += metadata.len();
            if total + bytes.len() as u64 > 128 * 1024 * 1024 {
                return invalid("This project has reached its retained geometry revision limit.");
            }
        }
        project::atomic_write_checked(&path, &bytes, false, Some(&project::FileRevision::default()))?;
    }
    if digest(&bounded(&path, MAX_BYTES)?) != actual {
        return invalid("A retained geometry revision was changed. The working file remains available.");
    }
    Ok(Accepted { path, asset_id: ready.handoff.asset_id })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::Asset;

    #[test]
    fn external_save_preserves_pinned_artwork() -> Result<()> {
        let visual=include_str!("../tests/fixtures/static_wedge.obj");
        let pixels=[0u8;8];
        let dds=crate::bitmap_preview::dds_top_mip(4,4,"DXT1",&pixels)?;
        let encoded=crate::bitmap_preview::base64(&dds);
        let hash=digest(&pixels);
        let original=format!("# spark-dds-v1 {hash}\n#:{encoded}\n# end-spark-dds\n{visual}");
        let mut stripped=visual.as_bytes().to_vec();
        restore_artwork(original.as_bytes(),&mut stripped)?;
        assert_eq!(stripped,original.as_bytes());
        let origin=format!("# Halo 2 MCC map SHA-256 {hash}\n# Render model e2de00c8 shader e2df00c9\n# Bitmap e2e000ca image 1 payload SHA-256 {hash}\n");
        for prefix in ["",&original[..original.len()-visual.len()]] {
            let pinned=format!("{prefix}{origin}{visual}");
            let mut edited=visual.as_bytes().to_vec();
            restore_artwork(pinned.as_bytes(),&mut edited)?;
            restore_artwork(pinned.as_bytes(),&mut edited)?;
            assert_eq!(edited,pinned.as_bytes());
            let parsed=assets::parse_obj(&pinned)?;
            assert_eq!(parsed.mesh.transfer_origin.as_ref(),Some(&origin));
            let mut altered=pinned.replace("image 1","image 2").into_bytes();
            assert!(restore_artwork(pinned.as_bytes(),&mut altered).is_err());
        }
        let prefix=&original[..original.len()-visual.len()];
        let slots=format!("{prefix}{origin}# CE texture glass Hull A\n# CE texture - Hull B\n{visual}");
        let mut external=format!("{origin}{visual}").into_bytes();
        restore_artwork(slots.as_bytes(),&mut external)?;
        restore_artwork(slots.as_bytes(),&mut external)?;
        assert_eq!(external,slots.as_bytes());
        let mut partial=slots.replace("# CE texture - Hull B\n","").into_bytes();
        assert!(restore_artwork(slots.as_bytes(),&mut partial).is_err());
        let pinned=format!("{prefix}{origin}# CE impact glass\n{visual}");
        for retained in [String::new(),origin.clone(),origin.replace('\n',"\r\n")] {
            let mut edited=format!("{retained}{visual}").into_bytes();
            restore_artwork(pinned.as_bytes(),&mut edited)?;
            let once=edited.clone();
            restore_artwork(pinned.as_bytes(),&mut edited)?;
            assert_eq!(edited,once);
            let parsed=assets::parse_obj(std::str::from_utf8(&edited).unwrap())?;
            assert_eq!(parsed.mesh.artwork_impact.as_deref(),Some("glass"));
            assert_eq!(parsed.mesh.transfer_origin.as_ref(),Some(&origin));
        }
        let mut changed=pinned.replace("# CE impact glass","# CE impact dirt").into_bytes();
        assert!(restore_artwork(pinned.as_bytes(),&mut changed).is_err());
        assert_eq!(assets::linked_artwork(&original)?.unwrap().1,encoded);
        let parsed=assets::parse_obj(&original)?;
        assert_eq!(parsed.mesh.artwork_sha256.as_deref(),Some(hash.as_str()));
        assert_eq!(parsed.artwork_header.unwrap().as_slice(),&dds[..128]);
        assert!(assets::parse_obj(&original.replace(&hash,"invalid")).is_err());
        assert_eq!(assets::parse_obj(&original)?.mesh.indices,assets::parse_obj(visual)?.mesh.indices);
        Ok(())
    }

    #[test]
    fn external_save_restores_only_missing_collision() -> Result<()> {
        let visual=include_str!("../tests/fixtures/static_wedge.obj");
        let body=visual.replace("example_tutorial_metal_floor","collision").lines()
            .map(|row|format!("#|{row}\r\n")).collect::<String>();
        let baseline=format!("{visual}\r\n# spark-collision-v1\r\n{body}");
        let mut retained=baseline.as_bytes().to_vec();
        assert!(!restore_collision(baseline.as_bytes(),&mut retained)?);
        assert_eq!(retained,baseline.as_bytes());
        assert!(assets::parse_obj(&baseline)?.collision.is_some());
        let mut unix=baseline.replace("\r\n","\n").into_bytes();
        assert!(!restore_collision(baseline.as_bytes(),&mut unix)?);
        let partial_text=&baseline[..baseline.rfind("#|f ").unwrap()];
        assert!(assets::parse_obj(partial_text)?.collision.is_some());
        let mut partial=partial_text.as_bytes().to_vec();
        assert!(assets::parse_obj(&baseline.replace("# spark-collision-v1","")).is_err());
        assert!(assets::parse_obj(&format!("{visual}\n# spark-collision-v1")).is_err());
        assert!(restore_collision(baseline.as_bytes(),&mut partial).is_err());
        let mut stripped=visual.as_bytes().to_vec();
        assert!(restore_collision(baseline.as_bytes(),&mut stripped)?);
        let candidate=String::from_utf8(stripped).unwrap();
        assert_eq!(assets::split_collision(&candidate).unwrap().1,body);
        assert!(assets::parse_obj(&candidate)?.collision.is_some());
        assert!(restore_collision(baseline.as_bytes(),&mut b"#|v 0 0 0".to_vec()).is_err());
        Ok(())
    }

    #[test]
    fn accepted_geometry_remains_pinned_while_blender_saves_again() -> Result<()> {
        let temporary = tempfile::tempdir()?;
        let library = Library::open(&temporary.path().join("library"))?;
        let mut project = library.create("Geometry review")?;
        let id = uuid::Uuid::new_v4().to_string();
        let path = library.project_dir(&project.id)?.join("assets").join(format!("{id}.obj"));
        let original = "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";
        project::atomic_write(&path, original.as_bytes(), false)?;
        project.assets.push(Asset {
            id: id.clone(),
            name: "source.obj".into(),
            kind: "obj".into(),
            path: path.clone(),
            sha256: digest(original.as_bytes()),
            vertices: 3,
            triangles: 1,
            has_uvs: false,
            materials: Vec::new(),
        });
        library.save(&project, None)?;
        let fork = prepare(&library, &project.id, &id)?;
        assert!(pin_review(&library, &project.id, &fork.handoff.id, &fork.handoff.baseline_sha256).is_err());

        let edited = original.replace("v 1 0 0", "v 2 0 0");
        fs::write(&fork.working_path, &edited)?;
        let receipt = review(&library, &project.id, &fork.handoff.id)?;
        let accepted = pin_review(&library, &project.id, &fork.handoff.id, &receipt.sha256)?;
        assert_eq!(accepted.asset_id, id);
        assert_eq!(pin_review(&library, &project.id, &fork.handoff.id, &receipt.sha256)?.path, accepted.path);

        fs::write(&fork.working_path, original.replace("v 1 0 0", "v 3 0 0"))?;
        assert!(pin_review(&library, &project.id, &fork.handoff.id, &receipt.sha256).is_err());
        assert_eq!(fs::read_to_string(&accepted.path)?, edited);
        assert_eq!(fs::read_to_string(path)?, original);
        Ok(())
    }
}
