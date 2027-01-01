//! Duplicate editable tags in an isolated compiler job, never cache pointers.
use crate::{
    build::{self, Runner, Toolchain},
    invalid,
    maps::{self, MapInspection, Tag},
    project::{self, Project},
    reject_links, safe_relative, Result, SparkError,
};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, fs, path::Path};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TagDuplicate {
    pub id: String,
    pub source_tag_id: u32,
    pub owner_tag_id: u32,
    /// A tag path without an extension; the source determines its class.
    pub path: String,
}
fn normalized(path: &str) -> String {
    path.replace('\\', "/").to_ascii_lowercase()
}
pub fn validate(plans: &[TagDuplicate]) -> Result<()> {
    if plans.len() > 128 {
        return invalid("At most 128 tag duplicates may be queued per build");
    }
    let (mut ids, mut paths, mut bindings) = (HashSet::new(), HashSet::new(), HashSet::new());
    for p in plans {
        uuid::Uuid::parse_str(&p.id)
            .map_err(|_| SparkError::Invalid("Invalid duplicate tag identity".into()))?;
        safe_relative(&p.path)?;
        if p.path.len() > 240
            || p.path.ends_with(['/', '\\'])
            || p.path
                .bytes()
                .any(|c| !c.is_ascii() || c.is_ascii_control() || b"*?[]".contains(&c))
            || p.source_tag_id == p.owner_tag_id
            || plans
                .iter()
                .any(|other| other.owner_tag_id == p.source_tag_id)
            || !ids.insert(&p.id)
            || !paths.insert(normalized(&p.path))
            || !bindings.insert((p.owner_tag_id, p.source_tag_id))
        {
            return invalid("Duplicate tags need unique paths and owner/source bindings; self-references are not a duplication target");
        }
    }
    Ok(())
}
fn find(inspection: &MapInspection, id: u32) -> Result<&Tag> {
    inspection.tags.iter().find(|t| t.id == id).ok_or_else(|| {
        SparkError::Invalid("Duplicate tag source or owner is no longer indexed".into())
    })
}
fn file(tag: &Tag) -> Result<String> {
    let extension = crate::tag_exchange::extension(&tag.class)?;
    safe_relative(&format!("{}.{extension}", tag.path))?;
    Ok(format!("{}.{extension}", tag.path))
}
pub fn validate_source(project: &Project, inspection: &MapInspection) -> Result<()> {
    validate(&project.tag_duplicates)?;
    if inspection.tags.len() + project.tag_duplicates.len() > maps::MAX_TAGS {
        return invalid("Tag duplication would exceed the cache's supported tag limit");
    }
    for p in &project.tag_duplicates {
        let source = find(inspection, p.source_tag_id)?;
        let owner = find(inspection, p.owner_tag_id)?;
        for tag in [source, owner] {
            if inspection
                .tags
                .iter()
                .filter(|t| t.class == tag.class && normalized(&t.path) == normalized(&tag.path))
                .count()
                != 1
            {
                return invalid("Source/owner tag path is ambiguous in this cache; use a matching editable tagset instead of duplicating ambiguous entries");
            }
        }
        if matches!(source.class.as_str(), "scnr" | "sbsp" | "matg") {
            return invalid("Scenario, BSP and globals roots require their dedicated rebuild workflow; they cannot be copied as ordinary dependencies");
        }
        file(source)?;
        file(owner)?;
        if inspection
            .tags
            .iter()
            .any(|t| t.class == source.class && normalized(&t.path) == normalized(&p.path))
        {
            return invalid("A tag of this class already uses the duplicate's path");
        }
    }
    Ok(())
}
/// Reserve copies and catch destinations outside the staged dependency tree.
pub(crate) fn ce_copy_bytes(
    project: &Project,
    inspection: &MapInspection,
    inventory: &crate::native_staging::Inventory,
) -> Result<u64> {
    if project.tag_duplicates.is_empty() {
        return Ok(0);
    }
    let files: std::collections::HashMap<_, _> = inventory.files.iter()
        .map(|entry| (normalized(&entry.path), entry.bytes)).collect();
    let mut bytes = 0u64;
    for plan in &project.tag_duplicates {
        let source = find(inspection, plan.source_tag_id)?;
        let original = normalized(&file(source)?);
        let target = normalized(&format!("{}.{}", plan.path, crate::tag_exchange::extension(&source.class)?));
        if files.contains_key(&target) {
            return invalid(format!("The selected CE tag folder already contains {target}. Choose a new path."));
        }
        let size = files.get(&original).ok_or_else(|| SparkError::Invalid(format!(
            "The selected CE tag folder is missing {original}. Choose the matching source tags."
        )))?;
        bytes = bytes.saturating_add(*size);
    }
    Ok(crate::storage::estimate_copy(project.tag_duplicates.len(), bytes))
}
fn run(
    exe: &Path,
    args: Vec<String>,
    tags: &Path,
    workspace: &Path,
    runner: &Runner,
) -> Result<String> {
    let mut args = [vec!["-t".into(), tags.to_string_lossy().into_owned()], args].concat();
    #[cfg(windows)]
    for arg in &mut args {
        *arg = arg.replace('/', "\\");
    }
    runner.run(exe, &args, workspace, "tag-duplication", 48)
}
fn dependencies(
    exe: &Path,
    tag: &str,
    tags: &Path,
    workspace: &Path,
    runner: &Runner,
) -> Result<HashSet<String>> {
    Ok(run(exe, vec![tag.into()], tags, workspace, runner)?
        .lines()
        .map(|s| normalized(s.trim()))
        .collect())
}
fn check_file(tags: &Path, relative: &str) -> Result<std::path::PathBuf> {
    let path = tags.join(safe_relative(relative)?);
    reject_links(&path)?;
    if !path.is_file() || !(64..=64 * 1024 * 1024).contains(&fs::metadata(&path)?.len()) {
        return invalid(format!(
            "Editable tag is missing, truncated or exceeds 64 MiB: {relative}"
        ));
    }
    Ok(path)
}
/// All operations take place after extraction into the job's own writable tag tree.
pub(crate) fn prepare(
    project: &Project,
    inspection: &MapInspection,
    tools: &Toolchain,
    workspace: &Path,
    tags: &Path,
    runner: &Runner,
) -> Result<()> {
    if project.tag_duplicates.is_empty() {
        return Ok(());
    }
    validate_source(project, inspection)?;
    let refactor = build::tool_path(tools, "invader-refactor")
        .ok_or_else(|| SparkError::Invalid("Tag duplication requires invader-refactor".into()))?;
    let dependency = build::tool_path(tools, "invader-dependency")
        .ok_or_else(|| SparkError::Invalid("Tag duplication requires invader-dependency".into()))?;
    let mut prepared = vec![];
    // Resolve all requests before creating a file or changing a dependency.
    for p in &project.tag_duplicates {
        let source = find(inspection, p.source_tag_id)?;
        let owner = find(inspection, p.owner_tag_id)?;
        let original = file(source)?;
        let owner = file(owner)?;
        let target = format!(
            "{}.{}",
            p.path,
            crate::tag_exchange::extension(&source.class)?
        );
        let from = check_file(tags, &original)?;
        let _ = check_file(tags, &owner)?;
        let to = tags.join(safe_relative(&target)?);
        reject_links(&to)?;
        if to.exists() {
            return invalid(format!("Duplicate destination already exists: {target}"));
        }
        if !dependencies(&dependency, &owner, tags, workspace, runner)?
            .contains(&normalized(&original))
        {
            return invalid(format!("{owner} has no direct dependency on {original}; choose a tag that actually references the source"));
        }
        prepared.push((p, original, owner, target, from, to));
    }
    let mut receipts = vec![];
    for (p, original, owner, target, from, to) in prepared {
        let original_hash = maps::hash_file(&from)?;
        fs::create_dir_all(to.parent().unwrap())?;
        // create_new prevents a concurrent request from overwriting an existing tag.
        let mut input = fs::File::open(&from)?;
        let mut output = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&to)?;
        std::io::copy(&mut input, &mut output)?;
        output.sync_all()?;
        drop(output);
        if maps::hash_file(&to)? != original_hash {
            return invalid("Duplicate tag copy failed checksum verification");
        }
        let before = maps::hash_file(&check_file(tags, &owner)?)?;
        run(
            &refactor,
            vec![
                "-M".into(),
                "no-move".into(),
                "-s".into(),
                owner.clone(),
                "-T".into(),
                original.clone(),
                target.clone(),
            ],
            tags,
            workspace,
            runner,
        )?;
        let refs = dependencies(&dependency, &owner, tags, workspace, runner)?;
        if !refs.contains(&normalized(&target))
            || refs.contains(&normalized(&original))
            || maps::hash_file(&from)? != original_hash
        {
            return invalid("Tag duplicate dependency readback failed or its original was changed");
        }
        receipts.push(serde_json::json!({"id":p.id,"original":original,"duplicate":target,"owner":owner,
            "originalSha256":original_hash,"ownerBeforeSha256":before,"ownerAfterSha256":maps::hash_file(&check_file(tags,&owner)?)?,
            "dependencies":"shared; only the selected owner is redirected"}));
    }
    project::atomic_write(
        &workspace.join("tag-duplicates.json"),
        &serde_json::to_vec_pretty(&receipts)?,
        false,
    )?;
    Ok(())
}
// IDs and file offsets change during compilation. Compare the named slots
// exposed by the native reader, including repeated slots with the same label.
fn verify_redirect(
    owner: &Tag,
    original: &Tag,
    compiled_owner: &Tag,
    duplicate: &Tag,
) -> Result<()> {
    let mut expected = std::collections::HashMap::new();
    for reference in &owner.references {
        if reference.target_id == original.id {
            *expected.entry(reference.label.as_str()).or_insert(0usize) += 1;
        }
    }
    let mut found = false;
    for reference in &compiled_owner.references {
        if reference.target_id == duplicate.id && reference.class == duplicate.class {
            found = true;
            if let Some(count) = expected.get_mut(reference.label.as_str()) {
                *count = count.saturating_sub(1);
            }
        }
    }
    if let Some((field, _)) = expected.iter().find(|(_, count)| **count != 0) {
        return invalid(format!(
            "Compiled {} did not link {field} to {}. Check the selected owner and any other edits to that field, then rebuild.",
            owner.path, duplicate.path
        ));
    }
    // Some classes expose no reference slots. Keep their existing editable
    // dependency verification in prepare without claiming field readback.
    if !found && !compiled_owner.references.is_empty() {
        return invalid(format!("Compiled {} does not reference its copy {}", owner.path, duplicate.path));
    }
    Ok(())
}

fn compiled_tag<'a>(tags: &'a [Tag], class: &str, path: &str) -> Result<&'a Tag> {
    let key = normalized(path);
    let mut matches = tags.iter().filter(|t| t.class == class && normalized(&t.path) == key);
    let tag = matches.next().ok_or_else(|| SparkError::Invalid(format!(
        "Compiler did not include {path} ({class}). Check the duplicate and its owner."
    )))?;
    if matches.next().is_some() {
        return invalid(format!("More than one compiled {class} uses {path}. Choose a unique path and rebuild."));
    }
    Ok(tag)
}

pub(crate) fn verify_compiled(
    project: &Project,
    source: &MapInspection,
    compiled: &MapInspection,
) -> Result<()> {
    for p in &project.tag_duplicates {
        let original = find(source, p.source_tag_id)?;
        let owner = find(source, p.owner_tag_id)?;
        let duplicate = compiled_tag(&compiled.tags, &original.class, &p.path)?;
        let compiled_owner = compiled_tag(&compiled.tags, &owner.class, &owner.path)?;
        verify_redirect(owner, original, compiled_owner, duplicate)?;
        if duplicate.data_offset.is_some()
            && compiled.tags.iter().any(|t| {
                t.class == original.class
                    && normalized(&t.path) == normalized(&original.path)
                    && t.data_offset == duplicate.data_offset
            })
        {
            return invalid("Compiler aliased original and duplicate root data; independent editing is not safe");
        }
    }
    if compiled.header.scenario_type != source.header.scenario_type {
        return invalid(
            "Compiler changed campaign/UI/multiplayer scenario type; output not accepted",
        );
    }
    Ok(())
}

#[cfg(test)]
mod owned_sdk_tests {
    use super::*;
    use std::sync::{atomic::AtomicBool, Arc};
    #[test]
    fn duplicate_readback_requires_the_selected_slots_and_unique_paths() {
        let tag = |id, class: &str, path: &str| Tag {
            id, index: 0, class: class.into(), path: path.into(), data_offset: Some(32),
            external: false, fields: vec![], references: vec![], primary_bitmap_status: None,
            shader_preview: None,
        };
        let slot = |target_id, label: &str, offset| maps::TagReference {
            target_id, label: label.into(), class: "mod2".into(), offset,
        };
        let original = tag(1, "mod2", "pistol");
        let copy = tag(9, "mod2", "spark/copy");
        let mut owner = tag(2, "weap", "pistol");
        owner.references.push(slot(1, "Model", 100));
        let mut built = tag(8, "weap", "pistol");
        assert!(verify_redirect(&owner, &original, &built, &copy).is_err());
        built.references.push(slot(9, "First-person model", 400));
        assert!(verify_redirect(&owner, &original, &built, &copy).is_err());
        built.references.push(slot(9, "Model", 200));
        verify_redirect(&owner, &original, &built, &copy).unwrap();
        owner.references.push(slot(1, "Model", 300));
        assert!(verify_redirect(&owner, &original, &built, &copy).is_err());
        built.references.push(slot(9, "Model", 500));
        verify_redirect(&owner, &original, &built, &copy).unwrap();
        let tags = [copy, tag(10, "mod2", r"SPARK\COPY")];
        assert!(compiled_tag(&tags, "mod2", "spark/copy").is_err());
    }

    #[test]
    #[ignore = "Reads an owned campaign map. Mutates only the in-memory inspection."]
    fn duplicate_readback_campaign_model_slots() {
        let path = std::path::PathBuf::from(std::env::var("SPARK_CAMPAIGN_MAP").unwrap());
        let source = maps::inspect_map(&path, path.parent()).unwrap();
        let pistol = "weapons/pistol/pistol";
        let model = compiled_tag(&source.tags, "mod2", pistol).unwrap();
        let weapon = compiled_tag(&source.tags, "weap", pistol).unwrap();
        assert!(weapon.references.iter().any(|r| r.label == "Model" && r.target_id == model.id));
        let mut project = Project::new("Campaign model readback");
        project.tag_duplicates.push(TagDuplicate {
            id: uuid::Uuid::new_v4().to_string(),
            source_tag_id: model.id,
            owner_tag_id: weapon.id,
            path: "spark/acceptance/pistol_campaign_model".into(),
        });
        validate_source(&project, &source).unwrap();
        let mut altered = source.clone();
        let mut copy = model.clone();
        copy.id = 0x12345678;
        assert!(altered.tags.iter().all(|tag| tag.id != copy.id));
        copy.path = project.tag_duplicates[0].path.clone();
        copy.data_offset = Some(model.data_offset.unwrap()+1);
        altered.tags.push(copy.clone());
        assert!(verify_compiled(&project, &source, &altered).is_err());
        let owner_index = altered.tags.iter().position(|t| t.id == weapon.id).unwrap();
        for reference in &mut altered.tags[owner_index].references {
            if reference.target_id == model.id { reference.target_id = copy.id; }
        }
        verify_compiled(&project, &source, &altered).unwrap();
        altered.tags[owner_index].references.clear();
        assert!(verify_compiled(&project, &source, &altered).is_err());
        assert_eq!(maps::hash_file(&path).unwrap(), source.sha256);
        println!("Campaign {} model {:08x} owner {:08x}", source.sha256, model.id, weapon.id);
    }

    #[test]
    #[ignore = "Requires the owner's installed MCC maps, SDK tags and Invader; writes an isolated local job"]
    fn owned_campaign_tag_duplicate_and_ui_cache_compile() {
        let env = |name: &str| {
            std::path::PathBuf::from(
                std::env::var(name).unwrap_or_else(|_| panic!("Set {name} to owned local input")),
            )
        };
        let (source_tags, kit, invader, campaign_path, ui_path) = (
            std::env::var_os("SPARK_MAP_TAGS").map(std::path::PathBuf::from),
            env("SPARK_MAP_KIT"),
            env("SPARK_MAP_INVADER"),
            env("SPARK_CAMPAIGN_MAP"),
            env("SPARK_UI_MAP"),
        );
        let campaign = maps::inspect_map(&campaign_path, campaign_path.parent()).unwrap();
        let ui = maps::inspect_map(&ui_path, ui_path.parent()).unwrap();
        assert_eq!(campaign.header.scenario_type, 0);
        assert_eq!(ui.header.scenario_type, 2);
        let source = campaign
            .tags
            .iter()
            .find(|t| t.class == "mod2" && normalized(&t.path) == "weapons/pistol/pistol")
            .unwrap();
        let owner = campaign
            .tags
            .iter()
            .find(|t| t.class == "weap" && normalized(&t.path) == "weapons/pistol/pistol")
            .unwrap();
        let mut project = Project::new("Owned campaign tag duplication acceptance");
        project.tag_duplicates.push(TagDuplicate {
            id: uuid::Uuid::new_v4().to_string(),
            source_tag_id: source.id,
            owner_tag_id: owner.id,
            path: "spark/acceptance/pistol_campaign_model".into(),
        });
        let id = uuid::Uuid::new_v4().to_string();
        let root = env("SPARK_GENERATED_ROOT");
        let scratch = tempfile::Builder::new()
            .prefix("campaign-duplicate-")
            .tempdir_in(&root)
            .unwrap();
        let workspace = scratch.path().to_path_buf();
        let tags = workspace.join("tags");
        let cancel = Arc::new(AtomicBool::new(false));
        // A fresh scratch root has no sibling SDK caches to reuse. Never
        // modify a retained preparation or stage two copies of the archive.
        let archive = kit.join("HCEEK.7z");
        let mut archive_digest = None;
        let inventory = if let Some(source) = &source_tags {
            Some(crate::forge_build::stage_tags(source, &tags, &cancel, |_, _, _, _| {}).unwrap())
        } else {
            let prepared = workspace.join("prepared");
            let input = crate::conversion::prepare_sdk_tags(
                &kit, &prepared, &project.id, &id, |_| {},
            ).unwrap();
            assert_eq!(input, prepared.join("tags"));
            let meta: serde_json::Value = serde_json::from_slice(
                &fs::read(prepared.join("sdk-provenance.json")).unwrap(),
            ).unwrap();
            archive_digest = Some(meta["sourceSha256"].as_str().unwrap().to_owned());
            fs::rename(input, &tags).unwrap();
            None
        };
        let tools = Toolchain {
            h1a_directory: Some(kit.clone()),
            base_tags_directory: Some(source_tags.clone().unwrap_or_else(|| tags.clone())),
            invader_directory: Some(invader),
            ..Default::default()
        };
        let events = std::sync::Mutex::new(Vec::new());
        let event = |e: build::JobEvent| {
            events.lock().unwrap().push(e);
        };
        let runner = Runner {
            id: &id,
            project: &project.id,
            cancel: &cancel,
            event: &event,
        };
        let output = workspace.join("output");
        fs::create_dir(&output).unwrap();
        // Match the product rebuild: keep SDK resource tags, but recover the
        // campaign's actual local tags and scripts. SDK-only campaign scripts
        // can differ from the installed retail revision and must not substitute.
        let extract = build::tool_path(&tools, "invader-extract").unwrap();
        let mut args = vec![
            "-t".into(),
            tags.to_string_lossy().into_owned(),
            "-m".into(),
            campaign_path
                .parent()
                .unwrap()
                .to_string_lossy()
                .into_owned(),
            "-O".into(),
            "-e".into(),
            "*.bitmap".into(),
            "-e".into(),
            "*.sound".into(),
            "-G".into(),
            campaign_path.to_string_lossy().into_owned(),
        ];
        #[cfg(windows)]
        for arg in &mut args {
            *arg = arg.replace('/', "\\");
        }
        runner
            .run(&extract, &args, &workspace, "extract-campaign", 25)
            .unwrap();
        crate::conversion::compile_native(
            &project, &campaign, &tools, &runner, &workspace, &tags, &output,
        )
        .unwrap();
        let name = crate::mcc::package_map_name(&campaign.scenario_path).unwrap();
        let campaign_output = output.join(&name);
        let compiled = maps::inspect_map(&campaign_output, None).unwrap();
        verify_compiled(&project, &campaign, &compiled).unwrap();
        assert!(!campaign.scripts.is_empty(), "Expected a scripted campaign");
        build::verify_original_scripts(&campaign.scripts, &compiled.scripts).unwrap();
        let tool = crate::conversion::native_tool(&tools).unwrap();
        let ui_log = runner
            .run(
                &tool,
                &[
                    "-data_dir".into(),
                    "data".into(),
                    "-tags_dir".into(),
                    "tags".into(),
                    "-game_root_dir".into(),
                    ".".into(),
                    "build-cache-file".into(),
                    ui.scenario_path.replace('/', "\\"),
                    "classic".into(),
                    "none".into(),
                ],
                &workspace,
                "compile-ui",
                90,
            )
            .unwrap();
        assert!(crate::conversion::native_compile_succeeded(&ui_log));
        let ui_output = workspace
            .join("maps")
            .join(crate::mcc::package_map_name(&ui.scenario_path).unwrap());
        let compiled_ui = maps::inspect_map(&ui_output, None).unwrap();
        assert_eq!(compiled_ui.header.scenario_type, 2);
        let info = build::tool_path(&tools, "invader-info").unwrap();
        for path in [&campaign_output, &ui_output] {
            for kind in ["is_protected", "stub_count", "crc32_mismatched"] {
                let observed = runner
                    .run(
                        &info,
                        &[
                            "-T".into(),
                            kind.into(),
                            path.to_string_lossy().into_owned(),
                        ],
                        &workspace,
                        "verify",
                        95,
                    )
                    .unwrap();
                assert!(
                    ["0", "false"].contains(&observed.trim()),
                    "{kind}: {observed}"
                );
            }
        }
        if let (Some(source_tags), Some(inventory)) = (source_tags, inventory) {
            for relative in [file(source).unwrap(), file(owner).unwrap()] {
                assert_eq!(
                    maps::hash_file(&source_tags.join(safe_relative(&relative).unwrap())).unwrap(),
                    inventory.get(&relative.replace('\\', "/")).cloned().unwrap()
                );
            }
        } else {
            assert_eq!(maps::hash_file(&archive).unwrap(), archive_digest.unwrap());
        }
        assert_eq!(maps::hash_file(&campaign_path).unwrap(), campaign.sha256);
        assert_eq!(maps::hash_file(&ui_path).unwrap(), ui.sha256);
        let receipt = serde_json::json!({"campaignSourceSha256":campaign.sha256,"uiSourceSha256":ui.sha256,
            "campaignOutputSha256":compiled.sha256,"uiOutputSha256":compiled_ui.sha256,
            "campaignType":compiled.header.scenario_type,"uiType":compiled_ui.header.scenario_type,
            "campaignScriptsPreserved":true,"tagDuplicateVerified":true,"sourceAndSdkPreserved":true,
            "pistolDefinition":compiled_tag(&compiled.tags, "weap", &owner.path).unwrap().id,
            "campaignTags":compiled.tags.len(),"uiTags":compiled_ui.tags.len(),"engineLoadPending":true});
        project::atomic_write(
            &workspace.join("native-map-tag-acceptance.json"),
            &serde_json::to_vec_pretty(&receipt).unwrap(),
            false,
        )
        .unwrap();
        project::atomic_write(
            &workspace.join("native-map-tag-events.json"),
            &serde_json::to_vec_pretty(&events.into_inner().unwrap()).unwrap(),
            false,
        )
        .unwrap();
        if std::env::var("SPARK_A10_PLAY").as_deref() == Ok("1") {
            let guarded = env("SPARK_BUILD_WORKSPACE");
            assert_eq!(root, guarded.join("output"));
            // The allocation meter traverses the staged tags during play.
            // Let the enclosing guard dispose them after its final sample.
            let _owned_by_guard = scratch.keep();
            let target = root.join("converted/mcc_maps");
            fs::create_dir(root.join("converted")).unwrap();
            fs::create_dir(&target).unwrap();
            assert_eq!(name, "a10.map");
            fs::rename(&campaign_output, target.join(name)).unwrap();
            fs::write(root.join("a10.json"), serde_json::to_vec(&receipt).unwrap()).unwrap();
        }
        println!("Native campaign duplicate and UI cache readback: {receipt}");
    }
}
