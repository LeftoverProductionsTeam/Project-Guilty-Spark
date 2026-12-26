//! Real recursive extraction and isolated import-staging acceptance helper.
//! Reads owner-installed tools/maps; never writes the original map/tagset.
use spark_core::{maps,project::{self,Project,Source},tag_exchange,build::Toolchain};
use std::{path::Path,sync::{Arc,atomic::AtomicBool}};
fn main()->Result<(),Box<dyn std::error::Error>>{
    let args:Vec<_>=std::env::args().collect();if !matches!(args.len(), 6 | 7 | 10){return Err("Usage: verify_tag_exchange <owned map> <resources> <installed invader> <fresh managed root> <weapon tag path> [MCC classic audio bank directory [owned target map H1A kit SDK tags]]".into());}
    let map=Path::new(&args[1]);let resources=Path::new(&args[2]);let root=Path::new(&args[4]);
    if root.exists(){return Err("Choose a fresh managed acceptance folder".into());}std::fs::create_dir_all(root)?;
    let inspection=maps::inspect_map(map,Some(resources))?;
    let tag=inspection.tags.iter().find(|t|t.class=="weap"&&t.path.replace('\\',"/").eq_ignore_ascii_case(&args[5].replace('\\',"/"))).ok_or("Exact source weapon tag unavailable")?;
    let audio_resources = args.get(6).map(|bank| spark_core::mcc_audio::pin_mcc(Path::new(bank))).transpose()?;
    let mut project=Project::new("Recursive source acceptance");project.source=Some(Source{audio_resources,original_path:map.into(),preserved_path:map.into(),sha256:inspection.sha256.clone(),
        cache_version:inspection.header.version,engine:inspection.header.engine.clone(),scenario_path:inspection.scenario_path.clone(),archive:None,
        resource_directory:Some(resources.into()),resource_sha256:project::resource_hashes(resources)?});project.scene=inspection.objects.clone();
    let tools=Toolchain{invader_directory:Some((&args[3]).into()),resource_directory:Some(resources.into()),..Toolchain::default()};let job=uuid::Uuid::new_v4().to_string();
    let extraction=tag_exchange::extract_selected_tag(&project,&inspection,&tools,root,&job,tag.id,Arc::new(AtomicBool::new(false)),|_|{})?;
    let mut target=project.clone();target.id=uuid::Uuid::new_v4().to_string();target.title="Isolated import acceptance".into();
    let target_inspection = args.get(7).map(|path| {
        let input = Path::new(path);
        let resources = input.parent().unwrap_or_else(|| Path::new("."));
        let inspection = maps::inspect_map(input, Some(resources))?;
        target.source = Some(Source {
            audio_resources: None, original_path: input.into(), preserved_path: input.into(),
            sha256: inspection.sha256.clone(), cache_version: inspection.header.version,
            engine: inspection.header.engine.clone(), scenario_path: inspection.scenario_path.clone(),
            archive: None, resource_directory: Some(resources.into()), resource_sha256: project::resource_hashes(resources)?,
        });
        target.scene = inspection.objects.clone();
        Ok::<_, spark_core::SparkError>(inspection)
    }).transpose()?;
    let staged = if target_inspection.is_none() {
        Some(tag_exchange::stage_into_project(&target,root,&job,&uuid::Uuid::new_v4().to_string())?)
    } else { None };
    let native = spark_core::native_asset_imports::prepare(
        &target, &project, &inspection, &extraction, &tools, root,
        &uuid::Uuid::new_v4().to_string(), tag.id, &AtomicBool::new(false), |_| {},
    )?;
    if let Some(target_inspection) = target_inspection {
        let start = target_inspection.objects.iter().find(|object| object.kind == "Player spawn")
            .ok_or("Target needs a player start")?;
        let position = [start.position[0] + 0.4, start.position[1], start.position[2] + 0.2];
        target.scene.push(maps::SceneObject {
            id: uuid::Uuid::new_v4().to_string(), name: "Transferred assault rifle".into(),
            kind: "Source model".into(), tag_id: None, position,
            rotation: [std::f32::consts::FRAC_PI_2, 0., 0.], scale: [1.; 3], visible: true,
            source_offset: None, rotation_offset: None, asset_id: None,
            source_model: Some(maps::SourceModelReference {
                pickup: None,
                project_id: project.id.clone(), source_sha256: inspection.sha256.clone(),
                tag_id: tag.id, path: tag.path.clone(), class: tag.class.clone(),
            }),
        });
        target.native_asset_imports.push(native.clone());
        let target_path = root.join("weapon-transfer.gsproject");
        project::save_project(&target_path, &target)?;
        let target = project::load_project(&target_path)?;
        let tools = Toolchain {
            h1a_directory: Some((&args[8]).into()), base_tags_directory: Some((&args[9]).into()),
            invader_directory: tools.invader_directory, resource_directory: None,
        };
        let built = spark_core::build::run_build(
            &target, &target_inspection, &tools, &root.join("jobs"), &uuid::Uuid::new_v4().to_string(),
            Arc::new(AtomicBool::new(false)), |event| {
                if event.severity == "error" || event.phase == "validated" {
                    eprintln!("{}: {}", event.phase, event.message);
                }
            },
        )?;
        if built.status != "validated" { return Err(built.message.into()); }
        if maps::hash_file(Path::new(&args[7]))? != target_inspection.sha256 {
            return Err("Original target changed".into());
        }
        println!("{}", serde_json::json!({"built": built.output, "cacheSha256":built.sha256, "weapon":native.native_path, "position":position, "yawDegrees":90}));
    }
    if maps::hash_file(map)?!=inspection.sha256{return Err("Original source changed".into());}
    println!("{}",serde_json::to_string_pretty(&serde_json::json!({"sourceSha256":inspection.sha256,"requestedTag":extraction.requested_tag,"extractedFiles":extraction.files.len(),
        "importedFiles":staged.as_ref().map_or(native.file_count, |record| record.file_count),"namespacedFiles":native.file_count,"totalBytes":extraction.total_bytes,"status":staged.as_ref().map_or("native-build-verified", |record| record.status.as_str()),"sourceUnchanged":true,"engineLoadVerified":false}))?);Ok(())
}
