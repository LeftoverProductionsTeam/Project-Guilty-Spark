//! Reuse only a previously accepted build of this exact source/tool revision.
//! This avoids a new writable tag tree for an unchanged Build click. No cache
//! hit can be inferred from filenames, timestamps or a compiler exit code.
use crate::{
    forge_build::{ForgeToolchain, QuickForgeBuildReceipt},
    maps,
    project::{self, Project},
    reject_links, safe_relative, tool_transaction, Result,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
};
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Contract {
    schema_version: u32,
    source_root: PathBuf,
    kit_flavor: Option<String>,
    input_hashes: BTreeMap<String, String>,
    #[serde(default)]
    imported_hashes: BTreeMap<String, String>,
    compiled_tags: BTreeMap<String, String>,
    authored_data: BTreeMap<String, String>,
    project_sha256: String,
}
fn read_metadata(p: &Path) -> Result<Vec<u8>> {
    reject_links(p)?;
    let f = fs::File::open(p)?;
    if f.metadata()?.len() > 4 * 1024 * 1024 {
        return crate::invalid("Build reuse metadata exceeds its bound");
    }
    let mut bytes = vec![];
    f.take(4 * 1024 * 1024 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > 4 * 1024 * 1024 {
        return crate::invalid("Build reuse metadata changed or exceeds its bound");
    }
    Ok(bytes)
}
fn load<T: serde::de::DeserializeOwned>(p: &Path) -> Result<T> {
    Ok(serde_json::from_slice(&read_metadata(p)?)?)
}
pub(crate) fn record(
    job: &Path,
    source: &Path,
    tags: &Path,
    inputs: &BTreeMap<String, String>,
    imported_hashes: &BTreeMap<String, String>,
    tools: &ForgeToolchain,
) -> Result<String> {
    let compiled_tags = tool_transaction::inventory(tags)?;
    let workspace = job.join("workspace");
    let authored_data = tool_transaction::inventory(&workspace.join("data"))?;
    let project_sha256 = maps::hash_file(&workspace.join("project.gsproject"))?;
    let bytes = serde_json::to_vec(&Contract {
        schema_version: 3,
        source_root: source.to_owned(),
        kit_flavor: tools.hek_flavor.clone(),
        input_hashes: inputs.clone(),
        imported_hashes: imported_hashes.clone(),
        compiled_tags,
        authored_data,
        project_sha256,
    })?;
    project::atomic_write(&job.join("reuse-contract.json"), &bytes, false)?;
    Ok(crate::hex_bytes(Sha256::digest(&bytes)))
}

/// Compare edits against the inventory recorded at compile time. Unlike build
/// reuse, this path expects the current tags to differ. Never use it to admit
/// a cached build or to treat the current working tree as a trusted input.
fn recorded_tags(job: &Path, expected: &str) -> Result<BTreeMap<String, String>> {
    let bytes = read_metadata(&job.join("reuse-contract.json"))?;
    if crate::hex_bytes(Sha256::digest(&bytes)) != expected {
        return crate::invalid("The compiled tag inventory changed. Restore the original build before reviewing edits.");
    }
    let contract: Contract = serde_json::from_slice(&bytes)?;
    if contract.schema_version != 3 || contract.compiled_tags.is_empty() {
        return crate::invalid("The compiled tag inventory is missing or unsupported.");
    }
    crate::working_tag_changes::validate_baseline(&contract.compiled_tags)?;
    Ok(contract.compiled_tags)
}

/// Only the matching job's own editable tags may use this baseline. Managed
/// revisions, external handoff copies and older jobs retain their own checks.
pub fn workshop_edit_baseline(
    job: &Path,
    tags: &Path,
    project_id: &str,
    build: &crate::project::BuildRecord,
) -> Result<Option<BTreeMap<String, String>>> {
    let file = job.join("quickforge-receipt.json");
    if !file.is_file() || build.target != "mcc-cea" {
        return Ok(None);
    }
    reject_links(job)?;
    reject_links(tags)?;
    let workspace = job.join("workspace");
    let direct = workspace.join("tags");
    reject_links(&direct)?;
    if fs::canonicalize(tags)? != fs::canonicalize(&direct)? {
        return Ok(None);
    }
    let receipt: QuickForgeBuildReceipt = load(&file)?;
    let Some(pin) = receipt.reuse_contract_sha256 else {
        return Ok(None);
    };
    let output = build.output.as_ref().ok_or_else(|| crate::SparkError::Invalid("Missing compiled map".into()))?;
    reject_links(output)?;
    let source = receipt.sources.ok_or_else(|| crate::SparkError::Invalid("Missing Workshop source".into()))?;
    reject_links(&source.directory)?;
    if receipt.schema_version != 1
        || receipt.status != "validated"
        || build.status != "validated"
        || receipt.job_id != build.id
        || job.file_name().and_then(|n| n.to_str()) != Some(&build.id)
        || receipt.project_id != project_id
        || receipt.project_fingerprint != build.project_fingerprint
        || !receipt.build.as_ref().is_some_and(|r| crate::working_tags::same_record(r, build))
        || fs::canonicalize(&source.directory)? != fs::canonicalize(&workspace)?
        || output.parent().map(fs::canonicalize).transpose()? != Some(fs::canonicalize(job.join("output"))?)
        || Some(maps::hash_file(output)?) != build.sha256
    {
        return crate::invalid("The Workshop receipt and original map no longer match this build.");
    }
    recorded_tags(job, &pin).map(Some)
}
/// The build caller must first verify the map/build identity and owned source
/// context. Reuse the existing full compiled-source contract to admit only its
/// inputs, excluding generated BSP/scenario/lightmap files from a fresh build.
fn verified_contract(job: &Path, tags: &Path) -> Result<Contract> {
    let contract: Contract = load(&job.join("reuse-contract.json"))?;
    if contract.schema_version != 3
        || fs::canonicalize(tags)? != fs::canonicalize(job.join("workspace/tags"))?
        || tool_transaction::inventory(tags)? != contract.compiled_tags
        || tool_transaction::inventory(&job.join("workspace/data"))? != contract.authored_data
        || maps::hash_file(&job.join("workspace/project.gsproject"))? != contract.project_sha256 {
        return crate::invalid("Reconcile external native saves before admission. The retained tags or authored source differ from the validated build; no edits were discarded");
    }
    crate::working_tag_changes::validate_baseline(&contract.compiled_tags)?;
    Ok(contract)
}
/// The complete, independently rechecked parent source, including generated
/// tags. Never derive a baseline from the current edited revision.
pub(crate) fn compiled_inventory(job: &Path, tags: &Path) -> Result<BTreeMap<String,String>> {
    Ok(verified_contract(job,tags)?.compiled_tags)
}
pub(crate) fn admission_inputs(job: &Path, tags: &Path) -> Result<BTreeMap<String, String>> {
    let contract=verified_contract(job,tags)?;
    let mut selected = BTreeMap::new();
    for path in contract.input_hashes.keys().chain(contract.imported_hashes.keys()) {
        let hash = contract.compiled_tags.get(path).ok_or_else(||crate::SparkError::Invalid(format!("Validated build lost native input {path}")))?;
        selected.insert(path.clone(), hash.clone());
    }
    if selected.is_empty() {return crate::invalid("Validated build has no native input inventory");}
    crate::working_tag_changes::validate_baseline(&selected)?;
    Ok(selected)
}
pub(crate) fn find(
    project: &Project,
    tools: &ForgeToolchain,
    jobs: &Path,
    // The build plan includes both mission briefings and Logic / Events objectives.
    mission_hud: bool,
) -> Option<QuickForgeBuildReceipt> {
    // Shared semantic recipes retain their own reviewed preparation protocol.
    // Local imports are eligible only with fresh receipt and source hash checks.
    if project.quick_forge.as_ref()?.native.is_some() {
        return None;
    }
    let fingerprint = project.fingerprint().ok()?;
    for build in project
        .builds
        .iter()
        .rev()
        .take(32)
        .filter(|b| b.status == "validated" && b.project_fingerprint == fingerprint)
    {
        let attempt = (|| -> Result<QuickForgeBuildReceipt> {
            uuid::Uuid::parse_str(&build.id)
                .map_err(|_| crate::SparkError::Invalid("Invalid cached build identity".into()))?;
            let job = jobs.join(&build.id);
            reject_links(&job)?;
            let receipt: QuickForgeBuildReceipt = load(&job.join("quickforge-receipt.json"))?;
            if receipt.project_id != project.id
                || receipt.project_fingerprint != fingerprint
                || receipt.status != "validated"
                || receipt.job_id != build.id
            {
                return crate::invalid("Cached build belongs to another source revision");
            }
            let source = tools
                .hek_tags_directory
                .clone()
                .or_else(|| tools.hek_directory.as_ref().map(|p| p.join("tags")))
                .ok_or_else(|| crate::SparkError::Invalid("Missing source tags".into()))?;
            let contract: Contract = load(&job.join("reuse-contract.json"))?;
            reject_links(&source)?;
            if contract.schema_version != 3
                || contract.kit_flavor != tools.hek_flavor
                || fs::canonicalize(&source)? != fs::canonicalize(&contract.source_root)?
            {
                return crate::invalid("Native reuse source/kit identity changed");
            }
            let imported = crate::native_asset_imports::source_hashes(
                jobs.parent().ok_or_else(|| {
                    crate::SparkError::Invalid("Native jobs have no library owner".into())
                })?,
                project,
            )?;
            if contract.imported_hashes != imported {
                return crate::invalid("Imported native source changed since compilation");
            }
            let sources = receipt.sources.as_ref().ok_or_else(|| {
                crate::SparkError::Invalid("Missing cached native sources".into())
            })?;
            if fs::canonicalize(&sources.directory)? != fs::canonicalize(job.join("workspace"))? {
                return crate::invalid("Cached sources escaped their owned job");
            }
            let selected = crate::native_staging::inventory(
                &source,
                &std::sync::atomic::AtomicBool::new(false),
            )?;
            let document = project.quick_forge.as_ref().unwrap();
            let mut required = std::collections::BTreeSet::from([
                "haloTool",
                "invaderEdit",
                "invaderInfo",
                "invaderDependency",
            ]);
            if crate::native_logic::has_source(document) {
                required.insert("invaderScript");
            }
            if mission_hud || (document.game_mode!="campaign" && project.firefight.as_ref().is_some_and(|config|config.native_hud_messages==Some(true))){
                required.insert("invaderString");
            }
            if document.runtime_id != crate::runtime::RuntimeId::MccSteam {
                required.insert("invaderBuild");
            }
            if document.runtime_id!=crate::runtime::RuntimeId::MccSteam&&imported.keys().any(|path|path.ends_with(".model")) {
                required.extend(["invaderConvert","invaderRefactor"]);
            }
            if receipt
                .tool_identities
                .keys()
                .map(String::as_str)
                .collect::<std::collections::BTreeSet<_>>()
                != required
            {
                return crate::invalid("Native reuse lacks the complete compiler identity set");
            }
            if !crate::forge_build::audit_material_bindings(
                document,
                selected
                    .files
                    .iter()
                    .map(|f| &f.path)
                    .chain(imported.keys()),
            )?
            .is_empty()
            {
                return crate::invalid("Material namespace changed since compilation");
            }
            for (relative, expected) in &contract.input_hashes {
                if maps::hash_file(&source.join(safe_relative(relative)?))? != *expected {
                    return crate::invalid("Native source changed since compilation");
                }
            }
            for (name, expected) in &receipt.tool_identities {
                let file = if name == "haloTool" {
                    tools
                        .hek_directory
                        .as_ref()
                        .map(|p| p.join(if cfg!(windows) { "tool.exe" } else { "tool" }))
                } else {
                    let tool = match name.as_str() {
                        "invaderEdit" => "invader-edit",
                        "invaderInfo" => "invader-info",
                        "invaderBuild" => "invader-build",
                        "invaderScript" => "invader-script",
                        "invaderString" => "invader-string",
                        "invaderDependency" => "invader-dependency",
                        "invaderConvert" => "invader-convert",
                        "invaderRefactor" => "invader-refactor",
                        _ => return crate::invalid("Unknown cached native tool"),
                    };
                    tools.invader_directory.as_ref().map(|p| {
                        p.join(format!("{tool}{}", if cfg!(windows) { ".exe" } else { "" }))
                    })
                }
                .ok_or_else(|| crate::SparkError::Invalid("Native tool unavailable".into()))?;
                reject_links(&file)?;
                if maps::hash_file(&file)? != *expected {
                    return crate::invalid("Native compiler/tool revision changed");
                }
            }
            if tool_transaction::inventory(&sources.directory.join("tags"))?
                != contract.compiled_tags
            {
                return crate::invalid("Accepted native tags changed since compilation");
            }
            if tool_transaction::inventory(&sources.directory.join("data"))?
                != contract.authored_data
                || maps::hash_file(&sources.directory.join("project.gsproject"))?
                    != contract.project_sha256
            {
                return crate::invalid("Editable native source data changed since compilation");
            }
            let output = build
                .output
                .as_ref()
                .ok_or_else(|| crate::SparkError::Invalid("Missing cached output".into()))?;
            reject_links(output)?;
            if fs::canonicalize(output.parent().unwrap())? != fs::canonicalize(job.join("output"))?
                || Some(maps::hash_file(output)?) != build.sha256
            {
                return crate::invalid("Accepted map output changed");
            }
            let cached = receipt.build.as_ref().ok_or_else(|| {
                crate::SparkError::Invalid("Missing cached native receipt".into())
            })?;
            if cached.id != build.id
                || cached.sha256 != build.sha256
                || cached.output != build.output
                || cached.project_fingerprint != fingerprint
            {
                return crate::invalid("Cached receipt disagrees with accepted project history");
            }
            Ok(receipt)
        })();
        if let Ok(mut receipt) = attempt {
            receipt.warnings.push("Reused this exact validated native build after fresh source, tool, compiled-tag and output hash checks; no new SDK copy or compiler run was needed.".into());
            return Some(receipt);
        }
    }
    None
}

#[cfg(test)]
mod admission_tests {
    use super::*;
    #[test]
    fn working_inventory_is_bound_to_the_exact_job_and_map() {
        let root = tempfile::tempdir().unwrap();
        let job = root.path().join("job");
        let workspace = job.join("workspace");
        let doc = crate::quickforge::create_arena("Tag check", "smallIndoorArena").unwrap();
        fs::create_dir(&job).unwrap();
        let source = crate::quickforge::export_sources(&doc, &workspace).unwrap();
        let tags = workspace.join("tags");
        fs::create_dir_all(&tags).unwrap();
        fs::write(workspace.join("project.gsproject"), b"saved project").unwrap();
        fs::write(tags.join("level.scenario"), b"compiled").unwrap();
        let files = tool_transaction::inventory(&tags).unwrap();
        let pin = record(&job, &tags, &tags, &files, &BTreeMap::new(), &ForgeToolchain::default()).unwrap();
        let output = job.join("output/level.map");
        fs::create_dir(job.join("output")).unwrap();
        fs::write(&output, b"original").unwrap();
        let build = crate::project::BuildRecord {
            id: "job".into(), timestamp: String::new(), status: "validated".into(),
            target: "mcc-cea".into(), sha256: Some(maps::hash_file(&output).unwrap()),
            output: Some(output.clone()), message: String::new(), project_fingerprint: "saved".into(),
        };
        let mut receipt = QuickForgeBuildReceipt {
            schema_version: 1, job_id: build.id.clone(), project_id: "project".into(),
            project_fingerprint: build.project_fingerprint.clone(), status: build.status.clone(),
            retained_build_id: None, structure_wrl: None, source_document_sha256: None,
            current: None, duration_ms: 0, blockers: vec![], warnings: vec![],
            sources: Some(source), build: Some(build.clone()), tool_identities: BTreeMap::new(),
            reuse_contract_sha256: None,
        };
        let save = |r: &QuickForgeBuildReceipt| {
            fs::write(job.join("quickforge-receipt.json"), serde_json::to_vec(r).unwrap()).unwrap();
        };
        save(&receipt);
        let baseline = || workshop_edit_baseline(&job, &tags, "project", &build);
        assert!(baseline().unwrap().is_none());
        receipt.reuse_contract_sha256 = Some(pin);
        save(&receipt);
        fs::write(tags.join("level.scenario"), b"edited").unwrap();
        assert_eq!(baseline().unwrap().unwrap(), files);
        assert!(workshop_edit_baseline(&job, &tags, "other", &build).is_err());
        assert!(workshop_edit_baseline(&job, root.path(), "project", &build).unwrap().is_none());
        fs::write(&output, b"changed").unwrap();
        assert!(baseline().is_err());
    }

    #[test]
    fn input_admission_excludes_generated_geometry_and_rejects_unreviewed_external_saves() {
        let root=tempfile::tempdir().unwrap();let job=root.path().join("job");let workspace=job.join("workspace");let tags=workspace.join("tags");
        fs::create_dir_all(&tags).unwrap();fs::create_dir(workspace.join("data")).unwrap();
        fs::write(tags.join("input.weapon"),b"native source").unwrap();fs::write(tags.join("import.scenery"),b"validated import").unwrap();
        fs::write(tags.join("generated.scenario_structure_bsp"),b"compiled geometry").unwrap();
        fs::write(workspace.join("data/level.jms"),b"source geometry").unwrap();fs::write(workspace.join("project.gsproject"),b"saved project").unwrap();
        let files=tool_transaction::inventory(&tags).unwrap();let inputs=BTreeMap::from([("input.weapon".into(),files["input.weapon"].clone())]);let imports=BTreeMap::from([("import.scenery".into(),files["import.scenery"].clone())]);
        let pin=record(&job,&tags,&tags,&inputs,&imports,&ForgeToolchain::default()).unwrap();
        let compiled=compiled_inventory(&job,&tags).unwrap();assert!(compiled.contains_key("generated.scenario_structure_bsp"));
        let selected=admission_inputs(&job,&tags).unwrap();assert_eq!(selected.len(),2);assert!(!selected.contains_key("generated.scenario_structure_bsp"));
        fs::write(tags.join("generated.scenario_structure_bsp"),b"unreviewed collision edit").unwrap();assert!(admission_inputs(&job,&tags).is_err());assert!(compiled_inventory(&job,&tags).is_err());
        assert_eq!(recorded_tags(&job,&pin).unwrap(),compiled);
        assert_ne!(tool_transaction::inventory(&tags).unwrap(),compiled);
        assert!(recorded_tags(&job,&"0".repeat(64)).is_err());
        fs::write(tags.join("generated.scenario_structure_bsp"),b"compiled geometry").unwrap();assert_eq!(admission_inputs(&job,&tags).unwrap(),selected);
        fs::write(workspace.join("data/level.jms"),b"unreviewed source edit").unwrap();assert!(admission_inputs(&job,&tags).is_err());
        fs::write(workspace.join("data/level.jms"),b"source geometry").unwrap();
        fs::write(workspace.join("project.gsproject"),b"different saved source").unwrap();assert!(admission_inputs(&job,&tags).is_err());
        let contract=job.join("reuse-contract.json");
        let mut bytes=fs::read(&contract).unwrap();
        bytes.push(b' ');
        fs::write(&contract,bytes).unwrap();
        assert!(recorded_tags(&job,&pin).is_err());
    }
}
