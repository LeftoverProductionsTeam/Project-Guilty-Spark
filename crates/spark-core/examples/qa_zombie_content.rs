//! Read-only content acceptance metadata for an owned historical cache.
//! Uses the existing bounded readers; emits no game pixels or sound bytes.
use spark_core::{audio, library::Library, maps, project::TagEdit, smart_edit};
use std::{collections::BTreeMap, path::Path};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if let [mode, source, root, invader] = args.as_slice() {
        if mode == "--verify-actor-edits" {
            return verify_actor_edits(Path::new(source), Path::new(root), Path::new(invader));
        }
    }
    if let [mode, source, root, invader, bank] = args.as_slice() {
        if matches!(mode.as_str(), "--verify-pistol-extraction" | "--verify-pistol-import") {
            return verify_pistol_extraction(Path::new(source), Path::new(root), Path::new(invader), Path::new(bank), mode == "--verify-pistol-import");
        }
    }
    let path = Path::new(
        args.first()
            .ok_or("qa_zombie_content <map> [original-resources]")?,
    );
    let resources = args.get(1).map(Path::new);
    let i = maps::inspect_map(path, resources)?;
    let resource_path = resources
        .map(|p| p.join("sounds.map"))
        .filter(|p| p.is_file());
    let resource_hash = resource_path
        .as_ref()
        .map(|p| maps::hash_file(p))
        .transpose()?;
    let mut classes = BTreeMap::<String, usize>::new();
    for tag in &i.tags {
        *classes.entry(tag.class.clone()).or_default() += 1;
    }
    let sounds: Vec<_> = i.tags.iter().filter(|tag| tag.class == "snd!" &&
        ["sound/dialog/multiplayer1/scorpion", "sound/dialog/multiplayer1/hill_occupied"]
        .contains(&tag.path.to_ascii_lowercase().replace('\\', "/").as_str()))
        .map(|tag| serde_json::json!({"id":tag.id,"path":tag.path,"inspection":
            audio::inspect_sound_with_resources(path,&i.sha256,tag.id,resource_path.as_deref().zip(resource_hash.as_deref())).map_err(|e|e.to_string())})).collect();
    let mechanics: Vec<_> = i.tags.iter().filter(|tag|
        ["weap", "vehi", "bipd", "actv"].contains(&tag.class.as_str()) &&
        (tag.path.to_ascii_lowercase().contains("zombie") || tag.path.to_ascii_lowercase().contains("spawner")))
        .map(|tag|serde_json::json!({"id":tag.id,"class":tag.class,"path":tag.path,"dataOffset":tag.data_offset,"fields":tag.fields,"references":tag.references})).collect();
    let result = serde_json::json!({"schemaVersion":1,"sourceSha256":i.sha256,"header":i.header,
        "scenarioPath":i.scenario_path,"classes":classes,"scripts":i.scripts,"encounters":i.encounters,
        "objects":i.objects,"decals":i.decals,"resources":i.resources,"diagnostics":i.diagnostics,
        "bsp":i.render_mesh.as_ref().map(|m|serde_json::json!({"vertices":m.positions.len()/3,"triangles":m.indices.len()/3,"materials":m.material_ranges,"parts":m.parts})),
        "collisionTriangles":i.mesh.indices.len()/3,"modelTypes":i.model_meshes.len(),"mechanics":mechanics,"challengedSounds":sounds});
    if maps::hash_file(path)? != i.sha256 {
        return Err("Source changed during content inspection".into());
    }
    if let Some((resource, expected)) = resource_path.as_deref().zip(resource_hash.as_deref()) {
        if maps::hash_file(resource)? != expected {
            return Err("Sound bank changed during content inspection".into());
        }
    }
    println!("{}", serde_json::to_string_pretty(&result)?);
    Ok(())
}

fn verify_actor_edits(source: &Path, root: &Path, invader: &Path) -> Result<(), Box<dyn std::error::Error>> {
    use std::{fs, process::Command};
    let root = root.canonicalize()?;
    let library = Library::open(&root.join("actor-edit-library"))?;
    let (mut project, inspection) = library.import_map(source, None)?;
    let variant = inspection.tags.iter()
        .find(|tag| tag.class == "actv" && tag.path.ends_with("zombies\\zombie"))
        .ok_or("The original Standard Zombie variant is missing")?;
    let unit_id = variant.references.iter().find(|reference| reference.label == "Actor unit")
        .ok_or("The Standard Zombie unit link is missing")?.target_id;
    let unit = inspection.tags.iter().find(|tag| tag.id == unit_id).ok_or("Unit tag is missing")?;
    let team = unit.fields.iter().find(|field| field.key == "unit-default-team").ok_or("Native unit team is missing")?;
    let distance = variant.fields.iter().find(|field| field.key == "actor-variant-firing-distance")
        .ok_or("Native actor firing distance is missing")?;
    project.tag_edits = vec![
        TagEdit { tag_id: unit_id, field_key: team.key.clone(), value: serde_json::json!(if team.value == 4 { 2 } else { 4 }) },
        TagEdit { tag_id: variant.id, field_key: distance.key.clone(), value: serde_json::json!(if distance.value == 24 { 25 } else { 24 }) },
    ];
    library.save_explicit(&project, Some(&inspection))?;
    let reopened = Library::open(&root.join("actor-edit-library"))?.saved_project(&project.id)?;
    assert_eq!(reopened.tag_edits, project.tag_edits);
    let analysis = smart_edit::analyze(&reopened, &inspection)?;
    assert!(analysis.direct_blockers.is_empty(), "{:?}", analysis.direct_blockers);
    assert_eq!(analysis.cells.len(), 2);
    let bytes = smart_edit::read_direct_source(&reopened)?;
    let candidate = root.join("zombie_actor_edit.map");
    use std::io::Write;
    fs::OpenOptions::new().write(true).create_new(true).open(&candidate)?
        .write_all(&smart_edit::apply(&bytes, &analysis.cells)?)?;

    let tool = |name: &str| invader.join(format!("{name}{}", std::env::consts::EXE_SUFFIX));
    assert!(Command::new(tool("invader-crc")).arg("--fix-header").arg(&candidate).status()?.success());
    let crc = Command::new(tool("invader-info")).args(["-T", "crc32_mismatched"]).arg(&candidate).output()?;
    assert!(crc.status.success() && matches!(String::from_utf8(crc.stdout)?.trim(), "0" | "false"));
    smart_edit::verify_footprint(&bytes, &fs::read(&candidate)?, &analysis.cells)?;
    let built = maps::inspect_map(&candidate, None)?;
    for edit in &reopened.tag_edits {
        let written = built.tags.iter().find(|tag| tag.id == edit.tag_id)
            .and_then(|tag| tag.fields.iter().find(|field| field.key == edit.field_key))
            .ok_or("Edited native field did not reopen")?;
        assert_eq!(written.value.as_f64(), edit.value.as_f64());
    }
    assert_eq!(inspection.sha256, maps::hash_file(source)?);
    println!("{}", serde_json::json!({"cache":candidate,"sha256":built.sha256,"variant":variant.path,
        "unit":unit.path,"originalTeam":team.value,"originalFiringDistance":distance.value,"edits":reopened.tag_edits}));
    Ok(())
}

fn verify_pistol_extraction(source: &Path, root: &Path, invader: &Path, bank: &Path, import: bool) -> Result<(), Box<dyn std::error::Error>> {
    use spark_core::{build::Toolchain, tag_exchange};
    use std::sync::{Arc, atomic::AtomicBool};
    let root = root.canonicalize()?;
    let library = Library::open(&root)?;
    let (mut original, inspection) = library.import_map(source, None)?;
    original.source.as_mut().ok_or("Missing preserved source")?.audio_resources =
        Some(spark_core::mcc_audio::pin_mcc(&bank.canonicalize()?)?);
    let pistol = inspection.tags.iter().find(|tag| {
        tag.class == "weap" && tag.path.replace('\\', "/").eq_ignore_ascii_case("mgm/fonzie/sparky/tags/weapons/pistol")
    }).ok_or("The source has no original Zombie Apocalypse pistol")?;
    let tools = Toolchain { invader_directory: Some(invader.canonicalize()?), resource_directory: None,
        h1a_directory: None, base_tags_directory: None };
    let cancelled = Arc::new(AtomicBool::new(false));
    let extraction = tag_exchange::extract_selected_tag(&original, &inspection, &tools, &root,
        &uuid::Uuid::new_v4().to_string(), pistol.id, cancelled.clone(), |_| {})?;
    let melee = extraction.files.iter().find(|entry| entry.path == "weapons/pistol/melee.damage_effect")
        .ok_or("Extracted pistol closure is missing the original melee effect")?;
    assert_eq!(maps::hash_file(source)?, inspection.sha256);
    println!("{}", serde_json::json!({"sourceSha256":inspection.sha256,"weapon":pistol.path,
        "meleeSha256":melee.sha256,"tags":extraction.files.len(),"nativeExtractionVerified":true,"receipt":extraction.receipt_path}));
    if import {
        let target = spark_core::project::Project::new("Enhanced Zombie Apocalypse cross-map reuse");
        let binding = spark_core::native_asset_imports::prepare_with_legacy_pistol_sound(&target, &original, &inspection, &extraction, &tools,
            &root, &uuid::Uuid::new_v4().to_string(), pistol.id, &cancelled, true, |event| {
                if event.severity == "error" || event.message.starts_with("Error") { eprintln!("{}: {}", event.phase, event.message); }
            })?;
        assert_eq!(binding.file_count, extraction.files.len());
        assert_eq!(maps::hash_file(source)?, inspection.sha256);
        println!("{}", serde_json::to_string(&binding)?);
    }
    Ok(())
}
