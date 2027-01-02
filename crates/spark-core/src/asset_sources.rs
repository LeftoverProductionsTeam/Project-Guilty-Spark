//! Convert a static model once. All downstream editor, preview and CE build
//! operations use the same versioned OBJ used for a native Wavefront import.
use crate::{
    assets::{self, ObjImport},
    build::{JobEvent, Runner, Toolchain},
    invalid,
    library::{validate_local_input_path, Library},
    maps,
    project::{self, Asset, FileRevision, Project},
    Result, SparkError,
};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};

const BYTE_LIMIT: u64 = 64 * 1024 * 1024;

pub struct ModelSource {
    name: String,
    original: Option<PathBuf>,
    bytes: Vec<u8>,
    imported: ObjImport,
}

// Derive the path only from the selected source, never from a buffer URI.
pub(crate) fn matching_bin(path: &Path, uri: &str, size: u64) -> Result<PathBuf> {
    let bin = path.with_extension("bin");
    let expected = bin.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if expected.is_empty()
        || (uri != expected && uri != expected.replace(' ', "%20"))
        || uri.contains(['/', '\\', ':'])
        || size == 0
    {
        return invalid("Keep a matching .bin beside the .gltf, or export a GLB with embedded data.");
    }
    crate::reject_links(&bin)?;
    if fs::metadata(&bin).map_or(true, |m| !m.is_file() || m.len() != size) {
        return invalid("The companion .bin is missing or its size has changed. Export both files together or choose GLB.");
    }
    Ok(bin)
}

fn read_local(path: &Path) -> Result<Vec<u8>> {
    validate_local_input_path(path)?;
    crate::reject_links(path)?;
    let input = fs::File::open(path)?;
    let meta = input.metadata()?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > BYTE_LIMIT {
        return invalid("Choose a nonempty model file up to 64 MiB");
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    input.take(BYTE_LIMIT + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 != meta.len() {
        return invalid(
            "The model changed while Spark was reading it. Finish saving and try again.",
        );
    }
    Ok(bytes)
}

fn convert_fbx(
    workspace: &Path,
    bytes: &[u8],
    tools: &Toolchain,
    project_id: &str,
    on_event: impl Fn(JobEvent) + Send + Sync,
) -> Result<String> {
    let tool=crate::conversion::native_tool(tools).ok_or_else(||SparkError::Invalid(
        "To import static FBX geometry, choose Halo CE Mod Tools (H1A) in Engine build targets, or export a static GLB or OBJ.".into()))?;
    crate::reject_links(workspace)?;
    let dir = tempfile::Builder::new()
        .prefix("Spark-FBX-")
        .tempdir_in(workspace)?;
    fs::create_dir(dir.path().join("tags"))?;
    fs::create_dir(dir.path().join("data"))?;
    let original = dir.path().join("source.fbx");
    let output = dir.path().join("static.jms");
    project::atomic_write(&original, bytes, false)?;
    let cancel = AtomicBool::new(false);
    let job_id = uuid::Uuid::new_v4().to_string();
    let runner = Runner {
        id: &job_id,
        project: project_id,
        cancel: &cancel,
        event: &on_event,
    };
    let result = (|| {
        runner.run(
            &tool,
            &[
                "fbx-to-jms".into(),
                original.to_string_lossy().into_owned(),
                output.to_string_lossy().into_owned(),
            ],
            dir.path(),
            "static-fbx",
            25,
        )?;
        if !output.is_file() {
            return invalid("Halo Tool needs one parent named frame with static meshes underneath it. Check the UVs and materials, or export a static GLB.");
        }
        crate::asset_jms::converted_fbx_to_obj(&read_local(&output)?)
    })();
    match &result {
        Ok(_) => runner.emit("model-ready", "Static FBX converted", 100, "success"),
        Err(e) => runner.emit("model-failed", e.to_string(), 100, "error"),
    }
    result
}

pub fn prepare(
    workspace: &Path,
    path: &Path,
    expected_sha256: Option<&str>,
    tools: &Toolchain,
    project_id: &str,
    on_event: impl Fn(JobEvent) + Send + Sync,
) -> Result<ModelSource> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(ext.as_str(), "obj" | "jms" | "glb" | "gltf" | "fbx") {
        return invalid("Choose an OBJ, static CE JMS, embedded GLB or glTF, or static FBX");
    }
    let input = read_local(path)?;
    if let Some(expected) = expected_sha256 {
        if ext != "obj" || expected != crate::hex_bytes(Sha256::digest(&input)) {
            return invalid("External geometry changed after review. Review the completed save again before importing. No asset was added.");
        }
    }
    let name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let original = (ext == "obj").then(|| fs::canonicalize(path)).transpose()?;
    let bytes = if original.is_some() {
        input
    } else {
        let mut companion = None;
        let obj = match ext.as_str() {
            "fbx" => convert_fbx(workspace, &input, tools, project_id, on_event)?,
            "jms" => crate::asset_jms::static_jms_to_obj(&input)?,
            _ => crate::asset_gltf::static_gltf_with_buffer(&input, |uri, size| {
                // Blender's "glTF Separate" writes the adjacent .bin. The URI
                // is never used to construct a path, even after decoding.
                if companion.is_some()
                    || ext != "gltf"
                    || input.len().saturating_add(size) > BYTE_LIMIT as usize
                {
                    return invalid("Keep one matching .bin beside the .gltf (64 MiB total), or export a GLB with embedded data.");
                }
                let bin = matching_bin(path, uri, size as u64)?;
                let bytes = read_local(&bin)?;
                companion = Some(crate::hex_bytes(Sha256::digest(&bytes)));
                Ok(bytes)
            })?,
        };
        if obj.len() as u64 > BYTE_LIMIT {
            return invalid("Converted model exceeds the 64 MiB OBJ limit. Split the model into smaller pieces.");
        }
        // Retain source provenance in the normalized copy, with no machine-local path.
        let mut data = format!(
            "# Spark static {ext} source SHA-256 {}\n",
            crate::hex_bytes(Sha256::digest(&input))
        )
        .into_bytes();
        if let Some(hash) = companion {
            data.extend_from_slice(format!("# Companion buffer SHA-256 {hash}\n").as_bytes());
        }
        if data.len().saturating_add(obj.len()) as u64 > BYTE_LIMIT {
            return invalid("Converted model exceeds 64 MiB");
        }
        data.extend_from_slice(obj.as_bytes());
        data
    };
    let mut imported = assets::parse_obj(
        std::str::from_utf8(&bytes)
            .map_err(|_| SparkError::Invalid("OBJ must be UTF-8 text".into()))?,
    )?;
    if original.is_none() {
        imported
            .warnings
            .retain(|s| !s.starts_with("OBJ source preserved."));
        imported.warnings.push("Saved a separate OBJ with material slots. Images and animation stay in the original file.".into());
    }
    Ok(ModelSource {
        name,
        original,
        bytes,
        imported,
    })
}

/// Register generated geometry through the same parser as a file import.
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CopiedModel {
    name: String,
    obj: String,
}

/// Keep original geometry, provenance and collision. Callers without a slot
/// selection retain the original assignment comments as well.
pub fn revise_artwork(path:&Path,expected:&str,encoded:&str)->Result<ModelSource>{
    revise_artwork_slots(path,expected,encoded,None)
}

pub fn revise_artwork_slots(path:&Path,expected:&str,encoded:&str,slots:Option<&[(String,String)]>)->Result<ModelSource>{
    revise_artwork_mapping(path,expected,encoded,slots,None,None)
}

pub fn revise_artwork_mapping(path:&Path,expected:&str,encoded:&str,slots:Option<&[(String,String)]>,mapping:Option<&[f32]>,detail:Option<&str>)->Result<ModelSource>{
    if encoded.len()>22_369_624 {return invalid("Choose a saved DDS up to 16 MiB");}
    let bytes=read_local(path)?;
    if crate::hex_bytes(Sha256::digest(&bytes))!=expected {
        return invalid("The model changed. Reopen the placement before replacing its texture");
    }
    let source=std::str::from_utf8(&bytes).map_err(|_|crate::SparkError::Invalid("Expected a UTF-8 OBJ".into()))?;
    with_mapped_artwork(source,encoded,slots,mapping,detail)
}

fn append_artwork_body(text:&mut String,body:&str,slots:&[(String,String)],mapping:Option<&[f32]>)->Result<()>{
    if slots.is_empty() || slots.len()>256 {return invalid("Choose the materials using the new texture");}
    let mut rest=body;
    if assets::transfer_origin(body).is_some(){
        let split=body.match_indices('\n').nth(2).map(|(i,_)|i+1)
            .ok_or_else(||crate::SparkError::Invalid("Incomplete model source header".into()))?;
        text.push_str(&body[..split]);
        rest=&body[split..];
    }
    if let Some(values)=mapping {
        if !matches!(values.len(),4|5){return invalid("Choose an image scale and offset again.");}
        text.push_str("# CE artwork UV");
        for v in values {text.push_str(&format!(" {v}"));}
        text.push('\n');
    }
    for (name,id) in slots {
        if name.is_empty() || name.len()>128 || name.contains(char::is_control) || name.contains('#')
            || (id!="-" && !crate::model_build::IMPACTS.contains(&id.as_str())) {
            return invalid("Choose an existing material and a supported CE impact.");
        }
        text.push_str(&format!("# CE texture {id} {name}\n"));
    }
    for line in rest.split_inclusive('\n').take_while(|s|s.starts_with('#')){
        if !line.starts_with("# CE artwork UV ") && !line.starts_with("# CE texture ") && !line.starts_with("# CE impact "){text.push_str(line);}
        rest=&rest[line.len()..];
    }
    text.push_str(rest);
    Ok(())
}

#[cfg(test)]
fn with_revised_artwork(source:&str,encoded:&str,slots:Option<&[(String,String)]>)->Result<ModelSource>{
    with_mapped_artwork(source,encoded,slots,None,None)
}

fn with_mapped_artwork(source:&str,encoded:&str,slots:Option<&[(String,String)]>,mapping:Option<&[f32]>,detail:Option<&str>)->Result<ModelSource>{
    use base64::{engine::general_purpose::STANDARD,Engine};
    let (body,prior)=match assets::linked_artwork(source)? {
        Some((body,prior,_))=>(body,Some(prior)),
        None=>(source,None),
    };
    let mut dds=STANDARD.decode(encoded).map_err(|_|crate::SparkError::Invalid("Copy the DDS image again".into()))?;
    let normalized;
    let encoded=if crate::native_operations::lightmap_page::normalize_scenery_dds(&mut dds)? {
        normalized=STANDARD.encode(&dds);
        normalized.as_str()
    }else{encoded};
    if prior.as_deref()==Some(encoded) && slots.is_none(){
        return invalid("This model already contains this texture. Choose Use saved texture in CE build");
    }
    drop(prior);

    let hash=crate::hex_bytes(Sha256::digest(&dds[128..]));
    let mut text=format!("# spark-dds-v1 {hash}\n");
    for chunk in encoded.as_bytes().chunks(1024){
        text.push_str("#:");
        text.push_str(std::str::from_utf8(chunk).unwrap());
        text.push('\n');
    }
    text.push_str("# end-spark-dds\n");
    if let Some(layer)=detail {
        if layer.len()>22_369_624 || mapping.map(<[f32]>::len)!=Some(5) || slots.is_none(){
            return invalid("Choose a compatible detail image and repeat scale.");
        }
        let bytes=STANDARD.decode(layer).map_err(|_|crate::SparkError::Invalid("Invalid detail image".into()))?;
        if bytes.len()<=128 || bytes.len()>16*1024*1024 {return invalid("Choose a detail DDS up to 16 MiB.");}
        let digest=crate::hex_bytes(Sha256::digest(&bytes[128..]));
        text.push_str(&format!("# spark-detail-v1 {digest}\n"));
        for chunk in layer.as_bytes().chunks(1024){
            text.push_str("#:");
            text.push_str(std::str::from_utf8(chunk).unwrap());
            text.push('\n');
        }
        text.push_str("# end-spark-dds\n");
    }
    if text.len()+body.len()>BYTE_LIMIT as usize {return invalid("Choose a smaller texture. The combined model exceeds 64 MiB");}
    if let Some(selected)=slots {append_artwork_body(&mut text,body,selected,mapping)?;}
    else {text.push_str(body);}
    if text==source{return invalid("This texture and mapping are already applied.");}
    let imported=assets::parse_obj(&text)?;
    if !imported.complete_uvs || imported.materials.is_empty() {
        return invalid("Choose a model with a material and complete texture coordinates");
    }
    Ok(ModelSource{name:format!("texture_{}.obj",&hash[..12]),original:None,bytes:text.into_bytes(),imported})
}

pub fn prepare_copy(copy: CopiedModel) -> Result<ModelSource> {
    if !copy.name.starts_with("h2_") || copy.name.len() > 80
        || !copy.name.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        || copy.obj.len() as u64 > BYTE_LIMIT {
        return invalid("Copy the model again from the Halo 2 preview.");
    }
    if copy.name.ends_with("_dds")!=copy.obj.starts_with("# spark-dds-v1 "){
        return invalid("The copied texture and model do not match. Copy them together again.");
    }
    let mut imported = assets::parse_obj(&copy.obj)?;
    if !imported.complete_uvs || imported.mesh.normals.len() != imported.mesh.positions.len()
        || imported.materials.len() != 1 {
        return invalid("Choose a rigid model with one material, complete normals and texture coordinates.");
    }
    if let Some(hull)=imported.collision.as_deref() {
        crate::model_build::checked_shape(hull,[1.;3],[0.;3],&copy.name)?;
        imported.warnings.push("Linked collision included.".into());
    } else {
        imported.warnings.push("Only visible geometry was copied. Collision is generated from closed geometry.".into());
    }
    Ok(ModelSource {
        name: format!("{}.obj", copy.name),
        original: None,
        bytes: copy.obj.into_bytes(),
        imported,
    })
}

pub fn register(
    lib: &Library,
    project_id: &str,
    source: ModelSource,
    library_only: bool,
) -> Result<(Project, Asset, ObjImport)> {
    let p = lib.get(project_id)?;
    let ModelSource {
        name,
        original,
        bytes,
        imported,
    } = source;
    let existing = original.filter(|_| lib.is_memory_first());
    store_obj(lib, p, name, &bytes, imported, existing, library_only)
}

pub(crate) fn store_obj(
    lib: &Library,
    mut p: Project,
    name: String,
    bytes: &[u8],
    imported: ObjImport,
    existing: Option<PathBuf>,
    library_only: bool,
) -> Result<(Project, Asset, ObjImport)> {
    let id = uuid::Uuid::new_v4().to_string();
    let dir = lib.project_dir(&p.id)?.join("assets");
    let preserve_copy = existing.is_none();
    let asset = Asset {
        name,
        kind: "obj".into(),
        path: existing.unwrap_or_else(|| dir.join(format!("{id}.obj"))),
        id,
        sha256: crate::hex_bytes(Sha256::digest(bytes)),
        vertices: imported.mesh.positions.len() / 3,
        triangles: imported.mesh.indices.len() / 3,
        has_uvs: imported.has_uvs,
        materials: imported.materials.clone(),
    };
    if !preserve_copy && maps::hash_file(&asset.path)? != asset.sha256 {
        return invalid("Model changed during import. Finish saving and try again.");
    }
    if !library_only {
        p.scene.push(maps::SceneObject {
            id: format!("asset-{}", uuid::Uuid::new_v4()),
            name: asset.name.clone(),
            kind: "Workshop mesh".into(),
            tag_id: None,
            position: [0.; 3],
            rotation: [0.; 3],
            scale: [1.; 3],
            visible: true,
            source_offset: None,
            rotation_offset: None,
            asset_id: Some(asset.id.clone()),
            source_model: None,
        });
    }
    // Explicit Save re-admits all referenced inputs, including the original.
    let mut total = bytes.len() as u64;
    for input in &p.assets {
        crate::library::validate_local_input_path(&input.path)?;
        crate::reject_links(&input.path)?;
        total = total.saturating_add(fs::metadata(&input.path)?.len());
        if total > 128 * 1024 * 1024 {
            return invalid("This model would exceed the project's 128 MiB asset budget");
        }
    }
    p.assets.push(asset.clone());
    p.modified_at = chrono::Utc::now().to_rfc3339();
    p.validate()?;
    if preserve_copy {
        crate::reject_links(&dir)?;
        fs::create_dir_all(&dir)?;
        crate::reject_links(&dir)?;
    }
    let mut created = Vec::new();
    let publish = (|| -> Result<()> {
        // A generated OBJ needs durable backing even in a memory-first workspace.
        if preserve_copy {
            preserve(&asset.path, bytes, &mut created)?;
        }
        if !lib.is_memory_first() {
            preserve(
                &dir.join(format!("{}.mesh.json", asset.id)),
                &serde_json::to_vec(&imported.mesh)?,
                &mut created,
            )?;
        }
        lib.save(&p, None)?;
        Ok(())
    })();
    if let Err(error) = publish {
        // A descriptor may have reached disk before an index commit failed.
        if lib
            .get(&p.id)
            .is_ok_and(|current| !current.assets.iter().any(|a| a.id == asset.id))
        {
            for (path, revision) in created {
                revision.verify(&path)?;
                fs::remove_file(path)?;
            }
        }
        return Err(error);
    }
    Ok((p, asset, imported))
}

// Only roll back files created by this call and still matching identity and bytes.
fn preserve(path: &Path, bytes: &[u8], created: &mut Vec<(PathBuf, FileRevision)>) -> Result<()> {
    project::atomic_write_checked(path, bytes, false, Some(&FileRevision::default()))?;
    let revision = FileRevision::capture(path)?;
    if revision.sha256 != Some(crate::hex_bytes(Sha256::digest(bytes))) {
        return invalid("Model failed SHA-256 readback; changed file retained");
    }
    created.push((path.to_owned(), revision));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model_build;

    #[test]
    #[ignore = "requires the editor's Node runtime"]
    fn workshop_layered_obj_roundtrip() -> Result<()> {
        use std::process::{Command, Stdio};
        let base=crate::bitmap_preview::base64(&crate::bitmap_preview::dds_top_mip(4,4,"DXT1",&[1;8])?);
        let detail=crate::bitmap_preview::base64(&crate::bitmap_preview::dds_top_mip(4,4,"DXT5",&[3;16])?);
        let slots=[("example_tutorial_metal_floor".to_owned(),"glass".to_owned())];
        let model=with_mapped_artwork(include_str!("../tests/fixtures/static_wedge.obj"),&base,
            Some(&slots),Some(&[3.,2.,0.25,-0.5,6.]),Some(&detail))?;
        let images=assets::linked_images(std::str::from_utf8(&model.bytes).unwrap())?;
        let mesh=&model.imported.mesh;
        let mut child=Command::new("node")
            .current_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."))
            .args(["--experimental-strip-types","--input-type=module","-e",r#"
                import {readFileSync} from 'node:fs';
                import {exportMeshObj} from './src/haloObj.ts';
                import {workshopModelExport} from './src/modelImport.ts';
                const [mesh,layers]=JSON.parse(readFileSync(0,'utf8'));
                const obj=exportMeshObj(mesh,'wedge',undefined,mesh.artworkMaterials).text;
                const result=await workshopModelExport({name:'wedge',obj},mesh.artworkSha256,
                    async()=>layers,mesh.artworkDetailSha256);
                process.stdout.write(result.obj);
            "#]).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn()?;
        serde_json::to_writer(child.stdin.take().unwrap(),&(mesh,images))?;
        let output=child.wait_with_output()?;
        assert!(output.status.success());
        let text=std::str::from_utf8(&output.stdout).unwrap();
        let restored=assets::parse_obj(text)?.mesh;
        assert_eq!(restored.artwork_materials,mesh.artwork_materials);
        assert_eq!(restored.artwork_detail_repeat,Some(6.));
        assert_eq!(assets::linked_images(text)?,(base,Some(detail),Some(vec![1.,1.,0.,0.,6.])));
        assert_eq!(restored.uvs,mesh.uvs);
        assert_eq!(restored.positions,mesh.positions);
        assert_eq!(restored.indices,mesh.indices);
        Ok(())
    }

    #[test]
    fn artwork_revision_keeps_original_geometry_and_rejects_stale_input() -> Result<()> {
        let path=Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/static_wedge.obj");
        let original=fs::read(&path)?;
        let hash=crate::hex_bytes(Sha256::digest(&original));
        let dds=crate::bitmap_preview::dds_top_mip(4,4,"DXT1",&[1;8])?;
        let encoded=crate::bitmap_preview::base64(&dds);
        let changed=revise_artwork(&path,&hash,&encoded)?;
        let (body,art,_)=assets::linked_artwork(std::str::from_utf8(&changed.bytes).unwrap())?.unwrap();
        assert_eq!(body.as_bytes(),original);
        assert_eq!(art,encoded);
        let mut explicit=dds.clone();
        explicit[28]=1;
        let same=revise_artwork(&path,&hash,&crate::bitmap_preview::base64(&explicit))?;
        assert_eq!(same.bytes,changed.bytes);
        let source=std::str::from_utf8(&original).unwrap().replace("f 1/1 5/2","usemtl sides\nf 1/1 5/2");
        let revised=with_revised_artwork(&source,&encoded,None)?;
        let old=format!("# CE impact glass\n# CE texture - example_tutorial_metal_floor\n{source}");
        let slots=[("sides".to_owned(),"glass".to_owned())];
        let updated=with_revised_artwork(&old,&encoded,Some(&slots))?;
        assert_eq!(updated.imported.mesh.artwork_materials.get("sides").unwrap(),"glass");
        assert_eq!(updated.imported.mesh.artwork_materials.len(),1);
        let mapped=with_mapped_artwork(std::str::from_utf8(&updated.bytes).unwrap(),&encoded,Some(&slots),Some(&[5.,2.5,0.25,-0.25,2.]),None)?;
        let mesh=&mapped.imported.mesh;
        assert_eq!(mesh.artwork_detail_repeat,Some(2.));
        assert!(with_mapped_artwork(&source,&encoded,Some(&slots),Some(&[1.,1.,0.,0.,-2.]),None).is_err());
        let layer=crate::bitmap_preview::base64(&crate::bitmap_preview::dds_top_mip(4,4,"DXT5",&[3;16])?);
        let pair=with_mapped_artwork(&source,&encoded,Some(&slots),Some(&[1.,1.,0.,0.,6.]),Some(&layer))?;
        assert_eq!(pair.imported.artwork_bytes,280);
        assert_eq!(pair.imported.detail.as_ref().unwrap().0,crate::hex_bytes(Sha256::digest([3u8;16])));
        let saved=std::str::from_utf8(&pair.bytes).unwrap();
        assert_eq!(assets::linked_images(saved)?,(encoded.clone(),Some(layer.clone()),Some(vec![1.,1.,0.,0.,6.])));
        assert_eq!(pair.imported.mesh.artwork_detail_sha256.as_ref(),Some(&pair.imported.detail.as_ref().unwrap().0));
        assert!(assets::parse_obj(&saved.replace("# spark-detail-v1 ","# spark-detail-v1 0")).is_err());
        assert_eq!(with_revised_artwork(saved,&encoded,Some(&slots))?.bytes,updated.bytes);
        let base=&updated.imported.mesh;
        for part in &mesh.parts {
            for j in part.index_start..part.index_start+part.index_count {
                let a=base.indices[j] as usize;
                let b=mesh.indices[j] as usize;
                assert_eq!(&base.positions[a*3..a*3+3],&mesh.positions[b*3..b*3+3]);
                assert_eq!(&base.normals[a*3..a*3+3],&mesh.normals[b*3..b*3+3]);
                let (u,v)=(base.uvs[a*2],base.uvs[a*2+1]);
                let expected=if part.name=="sides"{[u*5.+0.25,1.-((1.-v)*2.5-0.25)]}else{[u,v]};
                assert_eq!(&mesh.uvs[b*2..b*2+2],&expected);
            }
        }
        let restored=with_revised_artwork(std::str::from_utf8(&mapped.bytes).unwrap(),&encoded,Some(&slots))?;
        assert_eq!(restored.bytes,updated.bytes);
        assert!(updated.imported.mesh.artwork_impact.is_none());
        assert!(with_revised_artwork(&old,&encoded,Some(&[("bad\nline".into(),"-".into())])).is_err());
        assert_eq!(revised.imported.materials.len(),2);
        assert_eq!(revised.imported.materials[1],"sides");
        assert_eq!(assets::linked_artwork(std::str::from_utf8(&revised.bytes).unwrap())?.unwrap().0,source);
        assert!(revise_artwork(&path,"stale",&encoded).is_err());
        assert!(revise_artwork(&path,&hash,"AAAA").is_err());
        assert_eq!(fs::read(&path)?,original);
        Ok(())
    }

    #[test]
    fn copied_model_uses_obj_validation() -> Result<()> {
        let obj = "v 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nvn 0 0 1\nusemtl shader_abc\nf 1/1/1 2/2/1 3/3/1\n";
        let make = |name:&str, text:&str| prepare_copy(CopiedModel{name:name.into(),obj:text.into()});
        let model = make("h2_sign", obj)?;
        assert!(model.original.is_none());
        assert_eq!(model.bytes, obj.as_bytes());
        assert_eq!(model.imported.materials, ["shader_abc"]);
        assert!(make("h2_../sign", obj).is_err());
        assert!(make("h2_sign", &obj.replace("1/1/1","1//1")).is_err());
        Ok(())
    }

    #[test]
    fn multiword_slots_save_reopen_and_keep_source_separate() -> Result<()> {
        const PLANE:&str="8200\n0\n1\nframe\n-1\n-1\n0 0 0 1\n0 0 0\n2\nblue steel\n<none>\nblue stone\n<none>\n0\n1\nbase\n4\n0 0 0 0 0 0 1 -1 0 0 0 0\n0 100 0 0 0 0 1 -1 0 1 0 0\n0 100 100 0 0 0 1 -1 0 1 1 0\n0 0 100 0 0 0 1 -1 0 0 1 0\n2\n0 0 0 1 2\n0 1 0 2 3\n";
        for ephemeral in [true, false] {
            let temp = tempfile::tempdir()?;
            let root = temp.path().join("lib");
            let lib = if ephemeral {
                Library::workspace(&root)?
            } else {
                Library::open(&root)?
            };
            let id = lib.create("Materials")?.id;
            let path = temp.path().join("Blue.JMS");
            fs::write(&path, PLANE)?;
            let parse = |sha| prepare(&root, &path, sha, &Toolchain::default(), &id, |_| {});
            assert!(parse(Some("stale")).is_err());
            let (p, asset, imported) = register(&lib, &id, parse(None)?, true)?;
            assert!(p.scene.is_empty());
            assert!(asset.path.ends_with(format!("{}.obj", asset.id)));
            assert_eq!(asset.materials, ["blue steel", "blue stone"]);
            assert!(imported.complete_uvs);
            assert_eq!(imported.mesh.parts.len(), 2);
            assert!(fs::read_to_string(&asset.path)?.contains(&maps::hash_file(&path)?));
            assert_eq!(fs::read_to_string(&path)?, PLANE);
            if ephemeral {
                lib.save_explicit(&p, None)?;
            }
            drop(lib);
            fs::rename(path, temp.path().join("offline.jms"))?;
            let p = Library::workspace(&root)?.get(&id)?;
            let restored = model_build::read_source(&p.assets[0])?;
            assert_eq!(restored.mesh.indices, imported.mesh.indices);
            assert_eq!(restored.mesh.positions, imported.mesh.positions);
            assert_eq!(restored.materials, asset.materials);
        }
        Ok(())
    }
}
