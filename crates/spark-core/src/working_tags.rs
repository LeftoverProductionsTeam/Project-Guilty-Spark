//! Compile the current job-owned editable tags without re-extracting source.
//!
//! Native callers must inspect the selected H1A Tool or reviewed CE Invader build
//! and bind paths to the user's project before calling this module. This module
//! pins/rechecks the files, validates the parent native receipt/cache, copies tags
//! into a fresh owned job, and retains provenance. It never writes source tags,
//! SDK masters, installed maps, or an existing output job.

use crate::{
    build::{JobEvent, Runner},
    forge_build, invalid, maps,
    project::{self, BuildRecord, Project},
    safe_relative, Result, SparkError,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest,Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

const MAX_RECEIPT_BYTES: u64 = 4 * 1024 * 1024;

/// One reviewed source-derived append, applied only inside a complete native build.
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct EncounterAppendRequest {
    pub operation:crate::native_operations::Operation,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub hud:Option<HudAppendReview>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub existing_controller:Option<ScriptAttachmentIdentity>,
    pub fields_sha256:String,pub scripts_sha256:String,pub writer_sha256:String,pub project_fingerprint:String,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub player_profile:Option<crate::native_operations::PlayerProfileAppend>,
}
pub fn encounter_fields_identity(fields:&str)->String {crate::hex_bytes(Sha256::digest(fields.replace("\r\n","\n").as_bytes()))}

/// One reviewed source module; replacement requires the exact original hash.
/// Writes occur only inside the new owned native build candidate.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct ScriptAttachment { pub filename:String, pub content:String, pub sha256:String,
    #[serde(default,skip_serializing_if="Option::is_none")] pub replaces_sha256:Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct ScriptAttachmentIdentity { pub filename:String, pub sha256:String }
/// Optional authoring provenance, never a native tag or permission to replace
/// handwritten source. The exact last-generated module must still be present.
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct GeneratedFirefightSource {
    pub operation:crate::native_operations::Operation,
    pub controller:ScriptAttachmentIdentity,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub hud:Option<GeneratedHudSource>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub encounter_fields_sha256:Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub player_profile:Option<crate::native_operations::PlayerProfileAppend>,
}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct HudAppendReview {
    pub input_reference:Option<String>,pub input_tag_sha256:Option<String>,
    pub source_sha256:String,pub messages_sha256:String,pub output_tag_path:String,pub string_tool_sha256:String,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct GeneratedHudSource {
    pub tag_path:String,pub tag_sha256:String,pub messages:Vec<maps::NativeHudMessage>,pub owned_names:Vec<String>,
}
#[derive(Clone,Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct HudAppendPlan {pub review:HudAppendReview,pub original_count:usize,pub input_messages:Vec<maps::NativeHudMessage>,pub messages:Vec<maps::NativeHudMessage>,#[serde(skip)]pub source:Vec<u8>}
/// Use the already-read native scenario listing; do not guess a HUD by filename.
fn scenario_hud_reference(fields:&str)->Result<Option<String>> {
    let rows=fields.lines().filter_map(|line|line.strip_prefix("hud_messages").filter(|tail|tail.is_empty()||tail.starts_with(char::is_whitespace))).collect::<Vec<_>>();
    if rows.len()!=1{return invalid("Native scenario HUD reference is unavailable or ambiguous");}
    // Invader right-pads the type and omits it for long paths; retain the value.
    let tail=rows[0].trim();let tail=tail.strip_suffix("dependency").unwrap_or(tail).trim();
    if tail.is_empty(){return Ok(None);}
    let value=tail.strip_prefix('(').and_then(|line|line.strip_suffix(')')).ok_or_else(||SparkError::Invalid("Unsupported native HUD dependency listing".into()))?;
    let path=value.replace('\\',"/");safe_relative(&path)?;
    if path.len()>240||path.starts_with('-')||!path.ends_with(".hud_message_text"){return invalid("Native HUD reference needs a safe hud_message_text path");}
    Ok(Some(path))
}
fn same_hud_path(a:&str,b:&str)->bool {a.replace('\\',"/").eq_ignore_ascii_case(&b.replace('\\',"/"))}
/// Pure preparation from bounded current loose source. The caller pins the full
/// native inventory and displays this plan before any writer is allowed.
pub fn prepare_hud_append(config:&crate::firefight::FirefightConfig,tags:&Path,fields:&str,previous:Option<&GeneratedHudSource>,string_tool_sha256:&str)->Result<Option<HudAppendPlan>> {
    if config.native_hud_messages!=Some(true){return Ok(None);}
    prepare_native_hud_append(crate::firefight::native_hud_messages(config)?,tags,fields,previous,string_tool_sha256)
}
pub fn prepare_mission_hud_append(project:&Project,tags:&Path,fields:&str,previous:Option<&GeneratedHudSource>,string_tool_sha256:&str)->Result<Option<HudAppendPlan>> {
    let messages=crate::creative::mission_hud_messages(project.studio.as_ref().map_or(&[][..],|studio|studio.missions.as_slice()))?;
    if messages.is_empty(){return Ok(None);}
    prepare_native_hud_append(messages,tags,fields,previous,string_tool_sha256)
}
fn prepare_native_hud_append(messages:Vec<crate::firefight::NativeRoundHudMessage>,tags:&Path,fields:&str,previous:Option<&GeneratedHudSource>,string_tool_sha256:&str)->Result<Option<HudAppendPlan>> {
    if messages.is_empty(){return Ok(None);}
    if !valid_hash(string_tool_sha256){return invalid("HUD string tool identity is missing");}
    let root=checked_directory(tags)?;let input_reference=scenario_hud_reference(fields)?;
    let original=input_reference.as_ref().map(|relative|->Result<maps::HudSourceTag>{
        let file=checked_file(&root.join(safe_relative(relative)?))?;if !file.starts_with(&root){return invalid("HUD dependency escaped the owned native tags");}maps::read_hud_source_tag(&file)
    }).transpose()?;
    let planned=if let Some(previous)=previous {
        let original=original.as_ref().ok_or_else(||SparkError::Invalid("Recorded generated HUD reference was removed".into()))?;
        if !input_reference.as_deref().is_some_and(|path|same_hud_path(path,&format!("{}.hud_message_text",previous.tag_path)))||original.sha256!=previous.tag_sha256||original.messages!=previous.messages{return invalid("Recorded generated HUD changed; preserve/reconcile handwritten edits before revision");}
        crate::firefight::format_native_hud_append(messages,Some(original),&previous.owned_names)?
    }else{crate::firefight::format_native_hud_append(messages,original.as_ref(),&[])?}.ok_or_else(||SparkError::Invalid("Native HUD plan is empty".into()))?;
    let output_tag_path=format!("gs_hud/{}",planned.source_sha256);
    let output=root.join(format!("{output_tag_path}.hud_message_text"));crate::reject_links(&output)?;
    if output.try_exists()?&&!previous.is_some_and(|previous|same_hud_path(&previous.tag_path,&output_tag_path)&&original.as_ref().is_some_and(|tag|tag.sha256==previous.tag_sha256)&&planned.messages==previous.messages){return invalid("Derived HUD tag path is already occupied; no tag will be replaced");}
    Ok(Some(HudAppendPlan{review:HudAppendReview{input_reference,input_tag_sha256:planned.original_tag_sha256,source_sha256:planned.source_sha256,messages_sha256:crate::hex_bytes(Sha256::digest(serde_json::to_vec(&planned.messages)?)),output_tag_path,string_tool_sha256:string_tool_sha256.into()},original_count:planned.original_count,input_messages:original.map_or_else(Vec::new,|tag|tag.messages),messages:planned.messages,source:planned.source}))
}
fn sync_hud_reference(owner:&mut GeneratedHudSource,current:&GeneratedHudSource) {
    owner.tag_path=current.tag_path.clone();owner.tag_sha256=current.tag_sha256.clone();owner.messages=current.messages.clone();
}
fn verify_generated_hud(expected:&GeneratedHudSource,cache:&Path,map:&maps::MapInspection)->Result<()> {
    let actual=maps::scenario_hud_messages(cache,map)?.ok_or_else(||SparkError::Invalid("Compiled generated HUD scenario reference is missing".into()))?;
    if !same_hud_path(&actual.tag_path,&expected.tag_path)||actual.messages!=expected.messages{return invalid("Compiled generated HUD reference/messages differ from retained native source");}Ok(())
}
fn parse_controller_binding(content:&str)->Result<Option<crate::firefight::NativeControllerBinding>> {
        let line=content.lines().next().unwrap_or("").trim_start_matches('\u{feff}');
        let Some(json)=line.strip_prefix("; Spark source encounter bindings: ") else{return Ok(None);};
        let binding:crate::firefight::NativeControllerBinding=serde_json::from_str(json)?;binding.validate()?;Ok(Some(binding))
}
fn recorded_transport_names(source: &str) -> Result<std::collections::BTreeSet<String>> {
    let mut lines = source.lines();
    if lines.next() != Some("; Spark native transport controller v1") {
        return Ok(Default::default());
    }
    let binding = lines.next().and_then(|line| line.strip_prefix("; configuration: "))
        .ok_or_else(|| SparkError::Invalid("Generated transport source lost its configuration".into()))?;
    #[derive(Deserialize)]
    struct Clip { landing: String, hover: Option<String> }
    #[derive(Deserialize)]
    struct Transport { #[serde(default)] recordings: BTreeMap<String, Clip> }
    let transport: Transport = serde_json::from_str(binding)?;
    let mut names = std::collections::BTreeSet::new();
    for clip in transport.recordings.into_values() {
        names.insert(clip.landing);
        names.extend(clip.hover);
    }
    Ok(names)
}

fn verify_recorded_streams(
    parent: &[maps::NativeScenarioRecording],
    result: &[maps::NativeScenarioRecording],
    required: &std::collections::BTreeSet<String>,
) -> Result<()> {
    if !result.starts_with(parent) {
        return invalid("Working-tag compilation changed or removed an existing native recording; the previous cache was retained");
    }
    // A creator can record and rebuild before generating the transport script.
    // New recordings must have unique names and real input even at that step.
    let mut names: std::collections::HashSet<_> =
        parent.iter().map(|row| row.name.to_ascii_lowercase()).collect();
    for row in &result[parent.len()..] {
        if row.name.trim().is_empty()
            || !names.insert(row.name.to_ascii_lowercase())
            || row.stream_bytes == 0
            || row.stream_sha256.is_none()
        {
            return invalid(format!(
                "New native recording {:?} needs a unique name and a nonempty event stream; the previous cache was retained",
                row.name
            ));
        }
    }
    for name in required {
        let mut matches = result.iter().filter(|row| row.name.eq_ignore_ascii_case(name));
        let usable = matches.next().is_some_and(|row| {
            row.name == *name && (1..=4).contains(&row.version)
                && (1..=i16::MAX as u16).contains(&row.ticks) && row.stream_sha256.is_some()
        });
        if !usable || matches.next().is_some() {
            return invalid(format!("Compiled transport recording {name} has no unique nonempty native stream; the previous cache was retained"));
        }
    }
    Ok(())
}

impl ScriptAttachment {
    fn controller_binding(&self)->Result<Option<crate::firefight::NativeControllerBinding>> {parse_controller_binding(&self.content)}
    fn relative_path(&self,scenario:&str)->Result<PathBuf> {
        if self.replaces_sha256.as_ref().is_some_and(|hash|!valid_hash(hash)||hash==&self.sha256) {
            return invalid("A script revision needs the exact original SHA256 and changed source bytes");
        }
        let stem=self.filename.strip_suffix(".hsc").ok_or_else(||SparkError::Invalid("Attach a canonical .hsc module".into()))?;
        if stem.is_empty()||stem.len()>31||stem.eq_ignore_ascii_case("global_scripts")||!stem.bytes().all(|c|c.is_ascii_alphanumeric()||b"_-".contains(&c)) {
            return invalid("New script module needs a safe unique name of 1–31ASCII letters, digits, underscores or hyphens; global_scripts cannot be attached");
        }
        if self.content.trim().is_empty()||self.content.len()>1024*1024||self.content.chars().any(|c|c.is_control()&&!matches!(c,'\r'|'\n'|'\t'))||!valid_hash(&self.sha256)||crate::hex_bytes(Sha256::digest(self.content.as_bytes()))!=self.sha256 {
            return invalid("New script source must be reviewed UTF8 text within 1 MiB and match its SHA256");
        }
        Ok(Path::new(scenario).parent().unwrap_or(Path::new("")).join("scripts").join(&self.filename))
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkingTagsInput {
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub mission_hud:Option<HudAppendReview>,
    #[serde(default,skip_serializing_if="Vec::is_empty")]
    pub hud_readback_targets:Vec<crate::native_operations::HudSourceTarget>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub scenario_squad_readback:Option<crate::native_operations::ScenarioSquadReadback>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub encounter_append:Option<EncounterAppendRequest>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub script_attachment:Option<ScriptAttachment>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub expected_encounter:Option<crate::native_operations::Operation>,
    /// Explicit source compilation; the default rebuild keeps existing compiled scripts.
    #[serde(default)]
    pub compile_scripts:bool,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub expected_tag_identity:Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub bsp_audio: Option<crate::bsp_audio::Request>,
    pub parent_build: BuildRecord,
    pub tags_directory: PathBuf,
    pub scenario_path: String,
    pub scenario_type: u16,
    /// Exact parent-pinned H1A Tool (mcc-cea) or Invader build (gbx-custom).
    /// Callers must admit the corresponding native source/profile first.
    pub tool: PathBuf,
    pub invader_info: PathBuf,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkingTagsReceipt {
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub mission_readback:Option<crate::creative::NativeMissionBinding>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub generated_mission_hud:Option<GeneratedHudSource>,
    #[serde(default,skip_serializing_if="Vec::is_empty")]
    pub hud_readback_targets:Vec<crate::native_operations::HudSourceTarget>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub scenario_squad_readback:Option<crate::native_operations::ScenarioSquadReadback>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub generated_firefight:Option<GeneratedFirefightSource>,
    #[serde(default,skip_serializing_if="Vec::is_empty")]
    pub encounter_expectations:Vec<crate::native_operations::Operation>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub attached_script:Option<ScriptAttachmentIdentity>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub replaced_script:Option<ScriptAttachmentIdentity>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub controller_binding:Option<crate::firefight::NativeControllerBinding>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub expected_encounter:Option<crate::native_operations::Operation>,
    #[serde(default,skip_serializing_if="Vec::is_empty")]
    pub compiled_script_modules:Vec<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub reviewed_tag_identity:Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub reviewed_script_identity:Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub bsp_audio: Option<crate::bsp_audio::Request>,
    pub schema_version: u32,
    pub job_id: String,
    pub project_id: String,
    pub project_fingerprint: String,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub source_parent_fingerprint:Option<String>,
    pub parent_build_id: String,
    pub parent_output_sha256: String,
    pub scenario_path: String,
    pub scenario_type: u16,
    pub workspace: PathBuf,
    pub tags_directory: PathBuf,
    pub input_tag_hashes: Option<TagHashManifest>,
    pub final_tag_hashes: Option<TagHashManifest>,
    #[serde(default)]
    pub input_script_hashes: Option<TagHashManifest>,
    pub tool_identities: BTreeMap<String, String>,
    pub status: String,
    pub build: Option<BuildRecord>,
}

/// Large inventories live beside the compact context receipt. The receipt pins
/// their bytes without loading two full tag trees just to reopen a native tool.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagHashManifest {
    pub relative_path: String,
    pub sha256: String,
    pub file_count: usize,
}

pub(crate) fn save_hash_manifest(
    directory: &Path,
    name: &str,
    hashes: &BTreeMap<String, String>,
) -> Result<TagHashManifest> {
    let relative = safe_relative(name)?;
    if relative.components().count() != 1 {
        return invalid("Inventory manifest must be a single filename");
    }
    let path = directory.join(relative);
    project::atomic_write(&path, &serde_json::to_vec_pretty(hashes)?, false)?;
    Ok(TagHashManifest {
        relative_path: name.into(),
        sha256: maps::hash_file(&path)?,
        file_count: hashes.len(),
    })
}

fn verify_hash_manifest(parent: &Path, manifest: &Option<TagHashManifest>) -> Result<()> {
    let manifest = manifest.as_ref().ok_or_else(|| {
        SparkError::Invalid("Validated working-tag parent has no hash inventory".into())
    })?;
    let relative = safe_relative(&manifest.relative_path)?;
    if relative.components().count() != 1
        || manifest.file_count > 200000
        || !valid_hash(&manifest.sha256)
    {
        return invalid("Parent working-tag inventory identity is invalid");
    }
    let path = checked_file(&parent.join(relative))?;
    if maps::hash_file(&path)? != manifest.sha256 {
        return invalid("Parent working-tag hash inventory changed");
    }
    Ok(())
}

struct Prepared {
    radio_imports:Vec<crate::native_asset_imports::Binding>,
    radio_hashes:BTreeMap<String,String>,
    tags: PathBuf,
    source_data: Option<PathBuf>,
    parent_controller_binding:Option<crate::firefight::NativeControllerBinding>,
    parent_generated_firefight:Option<GeneratedFirefightSource>,
    parent_generated_mission_hud:Option<GeneratedHudSource>,
    parent_mission_readback:Option<crate::creative::NativeMissionBinding>,
    hud_readback_targets:Vec<crate::native_operations::HudSourceTarget>,
    scenario_squad_readback:Option<crate::native_operations::ScenarioSquadReadback>,
    encounter_expectations:Vec<crate::native_operations::Operation>,
    source_project:Project,
    parent_output: PathBuf,
    parent_inspection: maps::MapInspection,
    tools: BTreeMap<String, String>,
}

fn checked_directory(path: &Path) -> Result<PathBuf> {
    crate::reject_links(path)?;
    if !path.is_dir() {
        return invalid("Working-tag directory is missing");
    }
    Ok(fs::canonicalize(path)?)
}

fn checked_file(path: &Path) -> Result<PathBuf> {
    crate::reject_links(path)?;
    if !path.is_file() {
        return invalid("Required working-tag input is not a regular file");
    }
    Ok(fs::canonicalize(path)?)
}

fn read_receipt<T: serde::de::DeserializeOwned>(path: &Path) -> Result<T> {
    let path = checked_file(path)?;
    if fs::metadata(&path)?.len() > MAX_RECEIPT_BYTES {
        return invalid("Build receipt exceeds 4 MiB");
    }
    Ok(serde_json::from_slice(&fs::read(path)?)?)
}

fn normalize_scenario(value: &str) -> Result<String> {
    let normalized = safe_relative(value)?.to_string_lossy().replace('\\', "/");
    if normalized.to_ascii_lowercase().ends_with(".scenario") {
        return invalid("Scenario path must not contain its tag extension");
    }
    Ok(normalized)
}

// The parent receipt/cache, never the selected hosting runtime, chooses the
// native compiler contract. Keep the existing H1A default and standard CE route.
fn native_profile(target: &str) -> Result<(&'static str, u32, &'static str)> {
    match target {
        "mcc-cea" => Ok(("mcc-cea", 13, "haloTool")),
        "gbx-custom" => Ok(("gbx-custom", 609, "invaderBuild")),
        _ => invalid("Working-tag builds require a validated H1A or standard Custom Edition native parent"),
    }
}

pub(crate) fn native_arguments(scenario: &str) -> Result<Vec<String>> {
    // H1A's tag index rejects '/' even when Windows accepts that spelling for
    // filesystem paths. Keep normalized identities separate from native tags.
    let tag = normalize_scenario(scenario)?.replace('/', "\\");
    Ok(vec![
        "-data_dir".into(),
        "data".into(),
        "-tags_dir".into(),
        "tags".into(),
        "-game_root_dir".into(),
        ".".into(),
        "build-cache-file".into(),
        tag,
        "classic".into(),
        "none".into(),
    ])
}

pub(crate) fn same_record(a: &BuildRecord, b: &BuildRecord) -> bool {
    a.id == b.id
        && a.status == b.status
        && a.target == b.target
        && a.sha256 == b.sha256
        && a.project_fingerprint == b.project_fingerprint
        && a.output == b.output
}

// Only a paired mission sound may enter/leave recovered authoring metadata.
// Existing identities/order cannot change; every new closure is receipt/hash
// checked and staged separately before compilation, never into the parent.
fn mission_radio_import_delta(parent:&Project,current:&Project)->Result<Vec<crate::native_asset_imports::Binding>> {
    let before=&parent.native_asset_imports;let after=&current.native_asset_imports;
    if before==after{return Ok(vec![]);}
    let common_before=before.iter().filter(|old|after.iter().any(|new|new.id==old.id)).collect::<Vec<_>>();
    let common_after=after.iter().filter(|new|before.iter().any(|old|old.id==new.id)).collect::<Vec<_>>();
    if common_before!=common_after{return invalid("Existing native import identities or order changed; retained source was not reused");}
    for old in before.iter().filter(|old|!after.iter().any(|new|new.id==old.id)){if !crate::native_asset_imports::mission_sound_used(parent,old){return invalid("Only a reviewed mission sound can be removed from authoring metadata; source tags remain protected");}}
    let added=after.iter().filter(|new|!before.iter().any(|old|old.id==new.id)).cloned().collect::<Vec<_>>();
    if added.iter().any(|new|!crate::native_asset_imports::mission_sound_used(current,new)){return invalid("New assets need their normal native source workflow; only exact included mission sounds may use this rebuild");}
    Ok(added)
}
fn verify_staged_radio(tags:&Path,hashes:&BTreeMap<String,String>)->Result<()> {
    for(path,expected)in hashes{let file=checked_file(&tags.join(safe_relative(path)?))?;if maps::hash_file(&file)?!=*expected{return invalid("Staged mission sound differs from its reviewed immutable input; output was not accepted");}}Ok(())
}
fn radio_import_project(project:&Project,bindings:&[crate::native_asset_imports::Binding])->Project {let mut selected=project.clone();selected.native_asset_imports=bindings.to_vec();selected}

/// Resolve an immutable native input snapshot without declaring its cache
/// compiled for newer authoring rules. Recovered authoring metadata and narrowly
/// reviewed mission-sound imports may differ; native inputs are staged separately.
pub fn source_parent_project(project: &Project, build: &BuildRecord, jobs_root: &Path) -> Result<Project> {
    project.validate()?;
    let _ = native_profile(&build.target)?;
    if build.status != "validated"
        || !project.builds.iter().any(|record| same_record(record, build))
    {
        return invalid("Native source parent is not in this project's validated history");
    }
    if build.project_fingerprint == project.fingerprint()? {
        return Ok(project.clone());
    }
    if project.source.is_none() || project.quick_forge.is_some() {
        return invalid("Only recovered source can retain a native parent across campaign/Firefight authoring edits; editable geometry must use its normal build");
    }
    uuid::Uuid::parse_str(&build.id)
        .map_err(|_| SparkError::Invalid("Native source parent ID is invalid".into()))?;
    let root = checked_directory(jobs_root)?;
    let directory = checked_directory(&root.join(&build.id))?;
    if directory == root || !directory.starts_with(&root) {
        return invalid("Native parent escaped its owned job root");
    }
    let snapshot = checked_file(&directory.join("project.gsproject"))?;
    if !snapshot.starts_with(&directory) {
        return invalid("Native project snapshot escaped its job");
    }
    let mut parent = project::load_project(&snapshot)?;
    if parent.id != project.id || parent.fingerprint()? != build.project_fingerprint {
        return invalid("Native project snapshot does not match its original compiled revision");
    }
    // Studio also holds applied recording inputs. They still require their
    // existing native camera/source build, never authoring-only parent reuse.
    let camera_inputs=|value:&Project| -> Result<serde_json::Value> {
        let inputs = value.studio.as_ref().map(crate::creative::CreatorStudio::enabled_engine_camera).transpose()?.flatten();
        Ok(serde_json::to_value(inputs)?)
    };
    if camera_inputs(&parent)?!=camera_inputs(project)?{return invalid("Native recording inputs changed; use the existing camera/source build before reusing this parent");}
    if crate::native_audio::fingerprint_inputs(&parent)!=crate::native_audio::fingerprint_inputs(project){return invalid("Native sound placements changed; use their normal source build before reusing this parent");}
    mission_radio_import_delta(&parent,project)?;
    let mut before = serde_json::to_value(&parent)?;
    let mut after = serde_json::to_value(project)?;
    for key in ["firefight", "studio", "history", "builds", "modifiedAt", "scenarioScriptDraft", "nativeAssetImports", "audioPreview"] {
        // Project's serialized representation is a struct/object. Only these
        // authoring and bookkeeping fields may differ, including on Undo.
        before.as_object_mut().ok_or_else(|| SparkError::Invalid("Invalid native project snapshot".into()))?.remove(key);
        after.as_object_mut().ok_or_else(|| SparkError::Invalid("Invalid current project snapshot".into()))?.remove(key);
    }
    if before != after {
        return invalid("Geometry, tags, assets, paths or other source inputs changed; Authoring-only parent reuse was refused");
    }
    parent.builds = project.builds.clone();
    Ok(parent)
}

fn valid_hash(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|c| c.is_ascii_hexdigit())
}

fn retain_hud_targets(values:&mut Vec<crate::native_operations::HudSourceTarget>,targets:impl IntoIterator<Item=crate::native_operations::HudSourceTarget>)->Result<()> {
    for target in targets {
        target.validate()?;
        if values.iter().any(|existing|existing.class==target.class&&existing.tag.replace('\\',"/").eq_ignore_ascii_case(&target.tag.replace('\\',"/"))){continue;}
        if values.len()>=64{return invalid("One working-tag build supports at most 64 reviewed HUD source tags");}
        values.push(target);
    }
    Ok(())
}

fn parent_native_identity(
    project: &Project,
    input: &WorkingTagsInput,
    parent: &Path,
    tool_hash: &str,
) -> Result<(Option<PathBuf>,Option<crate::firefight::NativeControllerBinding>,Vec<crate::native_operations::Operation>,Option<GeneratedFirefightSource>,Vec<crate::native_operations::HudSourceTarget>,Option<crate::native_operations::ScenarioSquadReadback>,Option<GeneratedHudSource>,Option<crate::creative::NativeMissionBinding>)> {
    let (_, _, compiler_key) = native_profile(&input.parent_build.target)?;
    let mut mission_readback=None;let mut controller_binding=None;let mut encounter_expectations=vec![];let mut generated_firefight=None;let mut generated_mission_hud=None;let mut hud_readback_targets=vec![];let mut scenario_squad_readback=None;
    let working_receipt = parent.join("working-tags-receipt.json");
    let forge_receipt = parent.join("quickforge-receipt.json");
    let conversion_receipt = parent.join("conversion-manifest.json");
    let workspace = if working_receipt.exists() {
        let receipt: WorkingTagsReceipt = read_receipt(&working_receipt)?;
        if receipt.schema_version != 1
            || receipt.job_id != input.parent_build.id
            || receipt.project_id != project.id
            || receipt.project_fingerprint != project.fingerprint()?
            || receipt.status != "validated"
            || receipt
                .build
                .as_ref()
                .is_none_or(|b| !same_record(b, &input.parent_build))
            || receipt.tool_identities.get(compiler_key).map(String::as_str) != Some(tool_hash)
        {
            return invalid("Parent working-tag native identity/receipt no longer matches");
        }
        verify_hash_manifest(parent, &receipt.input_tag_hashes)?;
        verify_hash_manifest(parent, &receipt.final_tag_hashes)?;
        if receipt.input_script_hashes.is_some() {
            verify_hash_manifest(parent, &receipt.input_script_hashes)?;
        }
        retain_hud_targets(&mut hud_readback_targets,receipt.hud_readback_targets)?;
        scenario_squad_readback=receipt.scenario_squad_readback;
        controller_binding=receipt.controller_binding;
        generated_firefight=receipt.generated_firefight;generated_mission_hud=receipt.generated_mission_hud;mission_readback=receipt.mission_readback;
        for expectation in receipt.encounter_expectations.into_iter().chain(receipt.expected_encounter){retain_encounter_expectation(&mut encounter_expectations,expectation)?;}
        receipt.workspace
    } else if forge_receipt.exists() {
        let receipt: forge_build::QuickForgeBuildReceipt = read_receipt(&forge_receipt)?;
        if receipt.schema_version != 1
            || receipt.job_id != input.parent_build.id
            || receipt.project_id != project.id
            || receipt.project_fingerprint != project.fingerprint()?
            || receipt.status != "validated"
            || receipt
                .build
                .as_ref()
                .is_none_or(|b| !same_record(b, &input.parent_build))
            || receipt.tool_identities.get(compiler_key).map(String::as_str) != Some(tool_hash)
        {
            return invalid("Parent QuickForge native identity/receipt no longer matches");
        }
        receipt
            .sources
            .ok_or_else(|| SparkError::Invalid("Parent native source workspace is missing".into()))?
            .directory
    } else if conversion_receipt.exists() {
        let receipt: serde_json::Value = read_receipt(&conversion_receipt)?;
        let source = project.source.as_ref().ok_or_else(|| {
            SparkError::Invalid("Native conversion parent has no preserved source".into())
        })?;
        crate::build::verify_native_source_provenance(&receipt,&input.parent_build.target,&source.sha256,tool_hash)?;
        if input.parent_build.target=="gbx-custom"&&receipt.get("inputTagsSha256").and_then(|v|v.as_str())!=Some(maps::hash_file(&checked_file(&parent.join("input-tags.json"))?)?.as_str()){return invalid("Native CE input source manifest changed after compilation");}
        parent.to_path_buf()
    } else {
        return invalid("Parent has no matching validated native compiler provenance; a target label alone is insufficient");
    };
    let workspace = checked_directory(&workspace)?;
    if !workspace.starts_with(parent) {
        return invalid("Parent native source workspace escaped its job");
    }
    let data = workspace.join("data");
    if data.exists() {
        let data = checked_directory(&data)?;
        if !data.starts_with(parent) {
            return invalid("Parent native script source escaped its job");
        }
        Ok((Some(data),controller_binding,encounter_expectations,generated_firefight,hud_readback_targets,scenario_squad_readback,generated_mission_hud,mission_readback))
    } else {
        Ok((None,controller_binding,encounter_expectations,generated_firefight,hud_readback_targets,scenario_squad_readback,generated_mission_hud,mission_readback))
    }
}

fn preserved_source(project: &Project) -> Result<()> {
    if let Some(source) = &project.source {
        if maps::hash_file(&checked_file(&source.preserved_path)?)? != source.sha256 {
            return invalid("Preserved original changed; working-tag build refused");
        }
    }
    Ok(())
}

fn prepare(
    project: &Project,
    input: &WorkingTagsInput,
    jobs_root: &Path,
    job_id: &str,
) -> Result<Prepared> {
    project.validate()?;
    for id in [job_id, input.parent_build.id.as_str()] {
        uuid::Uuid::parse_str(id)
            .map_err(|_| SparkError::Invalid("Working-tag job ID is not a UUID".into()))?;
    }
    if job_id == input.parent_build.id {
        return invalid("Working-tag build needs a fresh job");
    }
    let (_, cache_version, compiler_key) = native_profile(&input.parent_build.target)?;
    let source_project=source_parent_project(project,&input.parent_build,jobs_root)?;
    let radio_imports=mission_radio_import_delta(&source_project,project)?;
    if !radio_imports.is_empty()&&(input.scenario_type!=0||!input.compile_scripts){return invalid("Included mission sounds require an explicitly compiled solo source revision");}
    let radio_project=radio_import_project(project,&radio_imports);
    let radio_hashes=if radio_imports.is_empty(){BTreeMap::new()}else{crate::native_asset_imports::source_hashes(jobs_root.parent().ok_or_else(||SparkError::Invalid("Native import root is missing".into()))?,&radio_project)?};
    let authoring_pending=source_project.fingerprint()?!=project.fingerprint()?;
    if authoring_pending&&!input.compile_scripts{return invalid("Campaign or Firefight authoring changed. Attach/review the matching source and explicitly compile scripts; a tag-only rebuild cannot apply them");}
    if input.parent_build.status != "validated"
        || input.parent_build.project_fingerprint != source_project.fingerprint()?
        || !project
            .builds
            .iter()
            .any(|b| same_record(b, &input.parent_build))
    {
        return invalid(
            "Working-tag parent does not belong to the current validated project revision",
        );
    }
    if input.scenario_type > 2 {
        return invalid("Unknown scenario type; campaign, multiplayer and UI remain distinct");
    }
    let scenario = normalize_scenario(&input.scenario_path)?;
    if let Some(attachment)=&input.script_attachment {
        if !input.compile_scripts{return invalid("Attaching source requires explicit script compilation; a tag-only rebuild cannot attach it");}
        let _=attachment.relative_path(&scenario)?;
        if attachment.replaces_sha256.is_some()&&input.encounter_append.is_some(){return invalid("Manual script revision cannot be combined with generated encounter/controller replacement");}
        if attachment.controller_binding()?.and_then(|binding|binding.rules).is_some_and(|rules|rules.native_hud_messages==Some(true))&&input.encounter_append.as_ref().and_then(|request|request.hud.as_ref()).is_none(){return invalid("HUD-enabled bound source requires the reviewed groups/controller/HUD transaction");}
    }
    if !scenario.eq_ignore_ascii_case(&normalize_scenario(&project.scenario_path()?)?) {
        return invalid("Working-tag scenario differs from the current project");
    }
    let root = checked_directory(jobs_root)?;
    let parent = checked_directory(&root.join(&input.parent_build.id))?;
    if !parent.starts_with(&root) || parent == root {
        return invalid("Parent job escaped the owned job root");
    }
    let tags = checked_directory(&input.tags_directory)?;
    if !tags.starts_with(&parent) || tags == parent {
        return invalid("Working tags must remain inside their own validated parent job; SDK masters are not inputs");
    }
    if let Some(expected)=&input.expected_encounter {
        expected.validate("scnr",&format!("{scenario}.scenario"))?;
        if !expected.is_encounter_append()&&!expected.is_scenario_ai_edit(){return invalid("Working-tag encounter expectation is not a reviewed native encounter edit");}
    }
    let scenario_file = checked_file(&tags.join(safe_relative(&format!("{scenario}.scenario"))?))?;
    let globals = checked_file(&tags.join("globals/globals.globals"))?;
    if !scenario_file.starts_with(&tags)
        || !globals.starts_with(&tags)
        || fs::metadata(&scenario_file)?.len() < 64
        || fs::metadata(&globals)?.len() < 64
    {
        return invalid("Complete editable scenario/globals source tags are required");
    }
    let parent_output =
        checked_file(
            input.parent_build.output.as_ref().ok_or_else(|| {
                SparkError::Invalid("Parent has no validated output cache".into())
            })?,
        )?;
    let output_root = checked_directory(&parent.join("output"))?;
    if !parent_output.starts_with(output_root) {
        return invalid("Parent cache escaped its owned output directory");
    }
    let expected = input
        .parent_build
        .sha256
        .as_deref()
        .filter(|s| valid_hash(s))
        .ok_or_else(|| SparkError::Invalid("Parent cache hash is missing or invalid".into()))?;
    let parent_inspection = maps::inspect_map(&parent_output, None)?;
    if parent_inspection.sha256 != expected
        || parent_inspection.header.version != cache_version
        || parent_inspection.header.scenario_type != input.scenario_type
        || parent_inspection.header.extended
        || parent_inspection
            .header
            .build
            .contains("synthetic parser fixture")
        || !normalize_scenario(&parent_inspection.scenario_path)?.eq_ignore_ascii_case(&scenario)
    {
        return invalid(
            "Parent cache snapshot, engine, scenario or type no longer matches its native build",
        );
    }
    let record: BuildRecord = read_receipt(&parent.join("receipt.json"))?;
    if !same_record(&record, &input.parent_build) {
        return invalid("Parent cache receipt differs from the selected project build");
    }
    let mut tools = BTreeMap::new();
    for (key, file) in [
        (compiler_key, &input.tool),
        ("invaderInfo", &input.invader_info),
    ] {
        let path = checked_file(file)?;
        if fs::metadata(&path)?.len() > 256 * 1024 * 1024 {
            return invalid("Selected build tool exceeds the identity-check limit");
        }
        tools.insert(key.into(), maps::hash_file(&path)?);
    }
    if let Some(request) = &input.bsp_audio {
        let metadata = crate::bsp_audio::inspect(&parent_output, expected)?;
        crate::bsp_audio::validate(request, &input.parent_build.id, &metadata, &tags)?;
        let edit = checked_file(&input.invader_info.with_file_name(if cfg!(windows) {"invader-edit.exe"} else {"invader-edit"}))?;
        tools.insert("invaderEdit".into(), maps::hash_file(&edit)?);
    }
    if input.mission_hud.is_some()&&(input.scenario_type!=0||input.encounter_append.is_some()) {
        return invalid("Campaign HUD requires a solo target; prepare Firefight messages in a separate revision");
    }
    let (source_data,parent_controller_binding,mut encounter_expectations,parent_generated_firefight,mut hud_readback_targets,parent_squad_readback,parent_generated_mission_hud,parent_mission_readback) = parent_native_identity(&source_project, input, &parent, &tools[compiler_key])?;
    retain_hud_targets(&mut hud_readback_targets,input.hud_readback_targets.clone())?;
    if !hud_readback_targets.is_empty(){
        for (key,name) in [("invaderEdit","invader-edit"),("invaderExtract","invader-extract")] {
            let path=checked_file(&input.invader_info.with_file_name(if cfg!(windows){format!("{name}.exe")}else{name.into()}))?;
            if fs::metadata(&path)?.len()>256*1024*1024{return invalid("Native HUD readback tool exceeds its identity limit");}
            tools.insert(key.into(),maps::hash_file(&path)?);
        }
    }
    if parent_mission_readback.as_ref().map(crate::creative::native_mission_hud).transpose()?.flatten().is_some()&&parent_generated_mission_hud.is_none(){
        let edit=checked_file(&input.invader_info.with_file_name(if cfg!(windows){"invader-edit.exe"}else{"invader-edit"}))?;
        if fs::metadata(&edit)?.len()>256*1024*1024{return invalid("Native mission HUD reader exceeds its identity limit");}
        tools.insert("invaderEdit".into(),maps::hash_file(&edit)?);
    }
    if let Some(binding)=&parent_controller_binding{binding.verify_map(&parent_inspection)?;}
    for expectation in &encounter_expectations{expectation.verify_compiled_encounter(&parent_inspection)?;}
    if let Some(hud)=&parent_generated_mission_hud{verify_generated_hud(hud,&parent_output,&parent_inspection)?;}
    if let Some(generated)=&parent_generated_firefight{generated.operation.verify_compiled_encounter(&parent_inspection)?;if let Some(profile)=&generated.player_profile{profile.verify_map(&parent_inspection)?;}if let Some(hud)=&generated.hud{verify_generated_hud(hud,&parent_output,&parent_inspection)?;}}
    if let Some(snapshot)=&parent_squad_readback{snapshot.verify_cache(&parent_output,&parent_inspection)?;}
    if let Some(snapshot)=&input.scenario_squad_readback{
        snapshot.validate()?;
        // Parent expectations were verified above. Current source supersedes
        // only scalar count targets, never append/controller/actor safeguards.
        encounter_expectations.retain(|expected|!expected.is_squad_count_edit()&&!(snapshot.include_starts&&expected.is_squad_start_edit())&&!snapshot.combat.iter().any(|op|op.combat_target_key()==expected.combat_target_key()&&op.combat_target_key().is_some()));
    }
    let scenario_squad_readback=input.scenario_squad_readback.clone().or(parent_squad_readback);
    if scenario_squad_readback.is_some(){
        let edit=checked_file(&input.invader_info.with_file_name(if cfg!(windows){"invader-edit.exe"}else{"invader-edit"}))?;
        if fs::metadata(&edit)?.len()>256*1024*1024{return invalid("Native squad reader exceeds its identity limit");}
        tools.insert("invaderEdit".into(),maps::hash_file(&edit)?);
    }
    if scenario_squad_readback.as_ref().is_some_and(|s|s.faction_kits.as_ref().is_some_and(|s|!s.is_empty())||s.extraction_squads.as_ref().is_some_and(|s|!s.is_empty())||!s.machine_settings.is_empty()||s.devices.iter().flatten().any(|row|crate::native_operations::needs_faction_control_readback(&row.name, parent_inspection.header.version == 13))) {
        let extract=checked_file(&input.invader_info.with_file_name(if cfg!(windows){"invader-extract.exe"}else{"invader-extract"}))?;
        if fs::metadata(&extract)?.len()>256*1024*1024{return invalid("Native device extractor exceeds its identity limit");}
        tools.insert("invaderExtract".into(),maps::hash_file(&extract)?);
    }
    if let Some(expected)=&input.expected_encounter{retain_reviewed_encounter_revision(&mut encounter_expectations,expected.clone(),parent_generated_firefight.as_ref())?;}
    if input.script_attachment.as_ref().is_some_and(|attachment|attachment.replaces_sha256.is_some()&&parent_generated_firefight.as_ref().is_some_and(|generated|generated.controller.filename.eq_ignore_ascii_case(&attachment.filename))) {
        return invalid("This module is an owned generated Firefight controller. Use its existing reviewed controller-revision workflow instead of manual replacement");
    }
    if let Some(append)=&input.encounter_append {
        if input.scenario_type!=0||!input.compile_scripts||input.script_attachment.is_none()||input.bsp_audio.is_some()||input.expected_tag_identity.is_none(){return invalid("New Firefight groups require a solo source, reviewed new controller, explicit script compilation and exact source inventory; audio editing is separate");}
        if append.project_fingerprint!=project.fingerprint()?||!valid_hash(&append.fields_sha256)||!valid_hash(&append.scripts_sha256)||!valid_hash(&append.writer_sha256){return invalid("The reviewed Firefight source plan no longer matches this saved revision");}
        let crate::native_operations::Operation::AppendEncounters{source_rules:Some(rules),..}=&append.operation else{return invalid("Atomic Firefight source preparation requires saved-rule encounter groups");};
        if Some(rules)!=project.firefight.as_ref(){return invalid("The reviewed groups were prepared for different Firefight rules");}
        if (rules.native_hud_messages==Some(true))!=append.hud.is_some(){return invalid("HUD-enabled generated source needs its matching reviewed native HUD append");}
        append.operation.validate("scnr",&format!("{scenario}.scenario"))?;
        if let Some(previous)=&append.existing_controller {
            let generated=parent_generated_firefight.as_ref().ok_or_else(||SparkError::Invalid("This build has no owned generated controller; preserve/review its source manually".into()))?;
            let attachment=input.script_attachment.as_ref().unwrap();
            if previous!=&generated.controller||attachment.filename!=previous.filename {
                return invalid("Generated source revision must retain the exact recorded controller module identity");
            }
            crate::native_operations::validate_owned_encounter_revision(&generated.operation,&append.operation)?;
            if append.operation.encounter_appends()?!=generated.operation.encounter_appends()? {
                let mut removed=0usize;let old=generated.operation.encounter_appends()?;
                encounter_expectations.retain(|value|{let same=value.encounter_appends().is_ok_and(|entries|entries==old);if same{removed+=1;}!same});
                if removed!=1{return invalid("Owned encounter readback history needs explicit reconciliation; unrelated checks were not removed");}
            }
            let relative=attachment.relative_path(&scenario)?.to_string_lossy().replace(char::from(92u8),"/");
            if script_hashes(source_data.as_deref(),&AtomicBool::new(false))?.get(&relative)!=Some(&previous.sha256){return invalid("Generated controller was changed or removed; handwritten source is never replaced automatically");}
        }
        retain_encounter_expectation(&mut encounter_expectations,append.operation.clone())?;
    }
    if input.compile_scripts {
        if source_data.is_none()&&input.script_attachment.is_none(){return invalid("This working source has no recovered HaloScript directory. Recover/review the original source modules first; compiled script bytecode is retained");}
        for (key,name) in [("invaderEdit","invader-edit"),("invaderScript","invader-script")] {
            let path=checked_file(&input.invader_info.with_file_name(if cfg!(windows){format!("{name}.exe")}else{name.into()}))?;
            if fs::metadata(&path)?.len()>256*1024*1024{return invalid("Native script tool exceeds its identity-check limit");}
            tools.insert(key.into(),maps::hash_file(&path)?);
        }
    }
    if let Some(review)=input.mission_hud.as_ref().or_else(||input.encounter_append.as_ref().and_then(|request|request.hud.as_ref())) {
        let edit=checked_file(&input.invader_info.with_file_name(if cfg!(windows){"invader-edit.exe"}else{"invader-edit"}))?;
        if fs::metadata(&edit)?.len()>256*1024*1024{return invalid("Native HUD reference writer exceeds its identity limit");}
        tools.insert("invaderEdit".into(),maps::hash_file(&edit)?);
        let string=checked_file(&input.invader_info.with_file_name(if cfg!(windows){"invader-string.exe"}else{"invader-string"}))?;
        if fs::metadata(&string)?.len()>256*1024*1024{return invalid("Native HUD string tool exceeds its identity limit");}
        let sha=maps::hash_file(&string)?;if sha!=review.string_tool_sha256{return invalid("Native HUD string tool changed after review");}tools.insert("invaderString".into(),sha);
    }
    if let Some(append)=&input.encounter_append {if tools.get("invaderEdit")!=Some(&append.writer_sha256){return invalid("The native encounter writer changed after source review");}}
    preserved_source(project)?;
    Ok(Prepared {
        radio_imports,radio_hashes,
        tags,
        source_data,
        parent_controller_binding,
        parent_generated_firefight,
        parent_generated_mission_hud,
        parent_mission_readback,
        hud_readback_targets,
        scenario_squad_readback,
        encounter_expectations,
        source_project,
        parent_output,
        parent_inspection,
        tools,
    })
}

/// Bind the reviewed original source modules, including an empty inventory.
/// Uses the same bounded, link-rejecting scan as native script staging.
pub fn script_source_identity(root:Option<&Path>,cancel:&AtomicBool)->Result<String> {
    Ok(script_source_inventory(root,cancel)?.1)
}
/// Read-only editor selection uses exactly the native staging inventory/bounds.
pub fn script_source_inventory(root:Option<&Path>,cancel:&AtomicBool)->Result<(BTreeMap<String,String>,String)> {
    let files=script_hashes(root,cancel)?;
    let identity=inventory_identity(&files)?;
    Ok((files,identity))
}

/// Only engine script sources are carried forward. Original JMS/textures and
/// unrelated data are not copied merely to rebuild already-compiled BSP tags.
fn script_hashes(root: Option<&Path>, cancel: &AtomicBool) -> Result<BTreeMap<String, String>> {
    let Some(root) = root else {
        return Ok(BTreeMap::new());
    };
    let root = checked_directory(root)?;
    let mut stack = vec![(root.clone(), 0usize)];
    let mut hashes = BTreeMap::new();
    let mut bytes = 0u64;
    let mut entries = 0usize;
    while let Some((directory, depth)) = stack.pop() {
        if depth > 32 {
            return invalid("Native script source exceeds 32 directories");
        }
        for entry in fs::read_dir(directory)? {
            if cancel.load(Ordering::Relaxed) {
                return invalid("Build cancelled");
            }
            entries += 1;
            if entries > 200000 {
                return invalid("Native script source scan exceeds 200000 entries");
            }
            let entry = entry?;
            let path = entry.path();
            crate::reject_links(&path)?;
            let metadata = entry.metadata()?;
            if metadata.is_dir() {
                stack.push((path, depth + 1));
                continue;
            }
            if !metadata.is_file() {
                return invalid("Native script source contains a nonregular file");
            }
            if !path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("hsc"))
            {
                continue;
            }
            bytes = bytes
                .checked_add(metadata.len())
                .ok_or_else(|| SparkError::Invalid("Native script size overflow".into()))?;
            if metadata.len() > 8 * 1024 * 1024 || bytes > 64 * 1024 * 1024 || hashes.len() >= 4096
            {
                return invalid("Native scripts exceed 8 MiB/file, 64 MiB total or 4096 sources");
            }
            let relative = path
                .strip_prefix(&root)
                .map_err(|_| SparkError::Invalid("Native script escaped its root".into()))?
                .to_string_lossy()
                .replace('\\', "/");
            safe_relative(&relative)?;
            hashes.insert(relative, maps::hash_file(&path)?);
        }
    }
    Ok(hashes)
}

/// Compile only this scenario's reviewed modules, preserving its original native
/// script/global names. This does not execute game scripts or claim semantic parity.
fn compile_script_sources(
    input:&WorkingTagsInput, prepared:&Prepared, tags:&Path, workspace:&Path,
    sources:&BTreeMap<String,String>, runner:&Runner<'_>,
    invoke:&impl Fn(&Runner<'_>,&Path,&[String],&Path,&str,u8)->Result<String>,
)->Result<Vec<String>> {
    let scenario=normalize_scenario(&input.scenario_path)?;
    let tag=format!("{scenario}.scenario");
    let edit=input.invader_info.with_file_name(if cfg!(windows){"invader-edit.exe"}else{"invader-edit"});
    let compiler=input.invader_info.with_file_name(if cfg!(windows){"invader-script.exe"}else{"invader-script"});
    let read_names=|field:&str,limit:usize|->Result<Vec<String>> {
        recheck_tools(input,&prepared.tools)?;
        let count=invoke(runner,&edit,&["-t".into(),tags.to_string_lossy().into_owned(),"-C".into(),field.into(),tag.clone()],workspace,"script-readback",42)?
            .trim().parse::<usize>().map_err(|_|SparkError::Invalid(format!("Native {field} count unavailable")))?;
        if count>limit{return invalid(format!("Native {field} exceeds the selected scenario capacity"));}
        if count==0{return Ok(vec![]);}
        let output=invoke(runner,&edit,&["-t".into(),tags.to_string_lossy().into_owned(),"-G".into(),format!("{field}[*].name"),tag.clone()],workspace,"script-readback",42)?;
        let names=output.lines().map(str::to_owned).collect::<Vec<_>>();
        if names.len()!=count||names.iter().any(|name|name.is_empty()||name.chars().any(char::is_control)) {return invalid(format!("Native {field} names do not match their source array"));}
        Ok(names)
    };
    let scripts=read_names("scripts",1024)?;
    let globals=read_names("globals",512)?;
    let original_modules=read_names("source_files",16)?;
    if (!scripts.is_empty()||!globals.is_empty())&&original_modules.is_empty(){return invalid("Original script/global bytecode has no recovered module inventory; attaching source cannot replace it");}
    crate::source_recovery::validate_output_names(&original_modules.join("\n"))?;
    let mut original_keys=std::collections::BTreeSet::new();
    if original_modules.iter().any(|name|!original_keys.insert(name.to_ascii_lowercase())) {return invalid("Original HaloScript module names collide; recover/reconcile them before compilation");}
    // Preserve native script signatures as well as names in the final cache check.
    let mut original_names=scripts.clone();original_names.sort();
    let mut cache_names=prepared.parent_inspection.scripts.iter().map(|script|script.name.clone()).collect::<Vec<_>>();cache_names.sort();
    if original_names!=cache_names{return invalid("Working scenario script names differ from its accepted parent cache; reconcile the native source before recompiling HaloScript");}
    let directory=Path::new(&scenario).parent().unwrap_or(Path::new("")).join("scripts");
    let prefix=format!("{}/",directory.to_string_lossy().replace('\\',"/"));
    let mut modules=vec![];
    let mut module_keys=std::collections::BTreeSet::new();
    for path in sources.keys().filter(|path|path.starts_with(&prefix)) {
        let relative=path.strip_prefix(&prefix).unwrap();
        if relative.contains('/') {return invalid("Scenario HaloScript modules must be direct files in its scripts directory");}
        let Some(name)=relative.strip_suffix(".hsc") else {return invalid("Use canonical .hsc filenames before compiling scenario scripts");};
        crate::source_recovery::validate_output_names(name)?;
        if name.len()>31 || !name.is_ascii() || name.chars().any(char::is_control) || name.eq_ignore_ascii_case("global_scripts") || !module_keys.insert(name.to_ascii_lowercase()) {
            return invalid("Scenario script module names must be unique safe ASCII names of at most31bytes; global_scripts belongs at the data root");
        }
        modules.push(name.to_owned());
    }
    let mut ordered=original_modules.iter().filter(|name|name.as_str()!="global_scripts").filter(|name|modules.contains(name)).cloned().collect::<Vec<_>>();
    for name in &modules{if !ordered.contains(name){ordered.push(name.clone());}}modules=ordered;
    let has_global=original_modules.iter().any(|name|name=="global_scripts");
    if has_global&&!sources.contains_key("global_scripts.hsc") {return invalid("Original global_scripts.hsc is missing; no script compilation was attempted");}
    for name in original_modules.iter().filter(|name|name.as_str()!="global_scripts") {
        if !modules.contains(name){return invalid(format!("Original script module {name}.hsc is missing; recover/review it before recompiling"));}
    }
    if modules.is_empty() || modules.len()+usize::from(has_global)>16 {return invalid("Script compilation needs1–16complete source modules within the native scenario limit");}
    let mut args=vec!["-g".into(),native_profile(&input.parent_build.target)?.0.into(),"-t".into(),tags.to_string_lossy().into_owned(),"-d".into(),workspace.join("data").to_string_lossy().into_owned()];
    // Never adopt an unrelated global_scripts.hsc implicitly.
    if !has_global{args.push("-E".into());}
    for name in &modules {args.extend(["-x".into(),name.clone()]);}
    args.push(scenario);
    recheck_tools(input,&prepared.tools)?;
    let output=invoke(runner,&compiler,&args,workspace,"scripts",46)?;
    if output.lines().any(|line|line.trim().to_ascii_lowercase().starts_with("error:")){return invalid("Native HaloScript compiler reported errors; the candidate and previous-good cache remain separate");}
    recheck_tools(input,&prepared.tools)?;
    let final_scripts=read_names("scripts",1024)?;
    let final_globals=read_names("globals",512)?;
    let mut expected_modules=modules.clone();if has_global{expected_modules.push("global_scripts".into());}
    let mut final_modules=read_names("source_files",16)?;expected_modules.sort();final_modules.sort();
    let retained=|before:&[String],after:&[String]|after.starts_with(before);
    if expected_modules!=final_modules || !retained(&scripts,&final_scripts) || !retained(&globals,&final_globals) {
        return invalid("Script compilation lost original native scripts/globals, shifted their indices or changed the selected module inventory. Keep original declarations in order and append new ones, or use reviewed in-module composition; no new cache was adopted");
    }
    if script_hashes(Some(&workspace.join("data")),runner.cancel)?!=*sources {return invalid("Staged HaloScript sources changed during compilation");}
    Ok(expected_modules)
}

/// Rehash the whole bounded tree, so additions/removals during staging/compile
/// are rejected as well as changes to files that happened to be enumerated first.
pub(crate) fn tree_hashes(root: &Path, cancel: &AtomicBool) -> Result<BTreeMap<String, String>> {
    let root = checked_directory(root)?;
    let mut stack = vec![(root.clone(), 0usize)];
    let mut hashes = BTreeMap::new();
    let mut bytes = 0u64;
    while let Some((directory, depth)) = stack.pop() {
        if depth > 32 {
            return invalid("Working tag tree exceeds 32 directories");
        }
        for entry in fs::read_dir(directory)? {
            if cancel.load(Ordering::Relaxed) {
                return invalid("Build cancelled");
            }
            let entry = entry?;
            let path = entry.path();
            crate::reject_links(&path)?;
            let meta = entry.metadata()?;
            if meta.is_dir() {
                stack.push((path, depth + 1));
                continue;
            }
            if !meta.is_file() {
                return invalid("Only regular files are accepted in editable tags");
            }
            bytes = bytes
                .checked_add(meta.len())
                .ok_or_else(|| SparkError::Invalid("Working tag size overflow".into()))?;
            if meta.len() > 2 * 1024 * 1024 * 1024
                || bytes > 16 * 1024 * 1024 * 1024
                || hashes.len() >= 200000
            {
                return invalid(
                    "Working tag inventory exceeds 2 GiB/file, 16 GiB total or 200000 files",
                );
            }
            let relative = path
                .strip_prefix(&root)
                .map_err(|_| SparkError::Invalid("Working tag escaped its root".into()))?
                .to_string_lossy()
                .replace('\\', "/");
            safe_relative(&relative)?;
            hashes.insert(relative, maps::hash_file(&path)?);
        }
    }
    Ok(hashes)
}

fn apply_hud_append(project:&Project,input:&WorkingTagsInput,prepared:&Prepared,review:&HudAppendReview,mission:bool,tags:&Path,workspace:&Path,runner:&Runner<'_>,invoke:&impl Fn(&Runner<'_>,&Path,&[String],&Path,&str,u8)->Result<String>)->Result<GeneratedHudSource> {
    let scenario=normalize_scenario(&input.scenario_path)?;let native_scenario=format!("{scenario}.scenario");
    let edit=input.invader_info.with_file_name(if cfg!(windows){"invader-edit.exe"}else{"invader-edit"});
    recheck_tools(input,&prepared.tools)?;
    let fields=invoke(runner,&edit,&["-t".into(),tags.to_string_lossy().into_owned(),"-L".into(),native_scenario.clone()],workspace,"hud-review",44)?;
    if fields.len()>1024*1024{return invalid("Native HUD scenario review exceeds1MiB");}
    let previous=if mission{prepared.parent_generated_mission_hud.as_ref()}else{prepared.parent_generated_firefight.as_ref().and_then(|generated|generated.hud.as_ref())};
    let (plan,messages)=if mission {
        (prepare_mission_hud_append(project,tags,&fields,previous,&review.string_tool_sha256)?,crate::creative::mission_hud_messages(project.studio.as_ref().map_or(&[][..],|studio|studio.missions.as_slice()))?)
    } else {
        let rules=project.firefight.as_ref().ok_or_else(||SparkError::Invalid("Reviewed HUD rules disappeared".into()))?;
        (prepare_hud_append(rules,tags,&fields,previous,&review.string_tool_sha256)?,crate::firefight::native_hud_messages(rules)?)
    };
    let plan=plan.ok_or_else(||SparkError::Invalid("Reviewed native HUD is no longer enabled".into()))?;
    if &plan.review!=review{return invalid("Native HUD source/rules/tool changed after review; no HUD writer ran");}
    let target=tags.join(format!("{}.hud_message_text",review.output_tag_path));crate::reject_links(&target)?;
    if !target.try_exists()? {
        let data=workspace.join("data");let source=data.join(format!("{}.hmt",review.output_tag_path));crate::reject_links(&source)?;
        if source.try_exists()?{return invalid("Derived HUD authoring path is occupied; no source was replaced");}
        project::atomic_write(&source,&plan.source,false)?;
        if maps::hash_file(&source)?!=review.source_sha256{return invalid("Derived HUD authoring source changed before native generation");}
        let string=input.invader_info.with_file_name(if cfg!(windows){"invader-string.exe"}else{"invader-string"});recheck_tools(input,&prepared.tools)?;
        invoke(runner,&string,&["-t".into(),tags.to_string_lossy().into_owned(),"-d".into(),data.to_string_lossy().into_owned(),"-T".into(),"hud_message_text".into(),review.output_tag_path.replace('/',std::path::MAIN_SEPARATOR_STR)],workspace,"hud-generate",45)?;
        if maps::hash_file(&source)?!=review.source_sha256{return invalid("Derived HUD authoring source changed during native generation");}
    }
    let generated=maps::read_hud_source_tag(&target)?;
    if generated.messages!=plan.messages{return invalid("Generated native HUD failed exact original/appended message readback");}
    let desired=format!("{}.hud_message_text",review.output_tag_path);
    if !scenario_hud_reference(&fields)?.as_deref().is_some_and(|path|same_hud_path(path,&desired)) {
        recheck_tools(input,&prepared.tools)?;
        invoke(runner,&edit,&["-t".into(),tags.to_string_lossy().into_owned(),"-S".into(),"hud_messages".into(),desired.clone(),native_scenario.clone()],workspace,"hud-reference",46)?;
        let after=invoke(runner,&edit,&["-t".into(),tags.to_string_lossy().into_owned(),"-L".into(),native_scenario],workspace,"hud-readback",46)?;
        if after.len()>1024*1024||!scenario_hud_reference(&after)?.as_deref().is_some_and(|path|same_hud_path(path,&desired)){return invalid("Native scenario HUD reference differs from its reviewed derived tag");}
        let original_lines=fields.lines().filter(|line|!line.starts_with("hud_messages ")).collect::<Vec<_>>();
        let after_lines=after.lines().filter(|line|!line.starts_with("hud_messages ")).collect::<Vec<_>>();
        if original_lines!=after_lines{return invalid("Native HUD reference edit changed unrelated scenario fields");}
    }
    if let Some(original)=&review.input_reference {
        if maps::read_hud_source_tag(&tags.join(safe_relative(original)?))?.sha256!=review.input_tag_sha256.clone().ok_or_else(||SparkError::Invalid("Original HUD source identity disappeared".into()))?{return invalid("Original HUD tag changed during derived generation");}
    }
    recheck_tools(input,&prepared.tools)?;
    let mut owned_names=previous.map_or_else(Vec::new,|previous|previous.owned_names.clone());
    for message in messages{if !owned_names.contains(&message.name){owned_names.push(message.name);}}
    Ok(GeneratedHudSource{tag_path:review.output_tag_path.clone(),tag_sha256:generated.sha256,messages:generated.messages,owned_names})
}

struct HudSourceSnapshot {
    target:crate::native_operations::HudSourceTarget,
    source_sha256:String,
    fields:String,
}
fn read_hud_fields(input:&WorkingTagsInput,prepared:&Prepared,tags:&Path,tag:&str,workspace:&Path,runner:&Runner<'_>,
    invoke:&impl Fn(&Runner<'_>,&Path,&[String],&Path,&str,u8)->Result<String>,progress:u8)->Result<String> {
    recheck_tools(input,&prepared.tools)?;
    let edit=input.invader_info.with_file_name(if cfg!(windows){"invader-edit.exe"}else{"invader-edit"});
    // Reuse the existing native alias/readback phase, including Windows paths.
    let fields=invoke(runner,&edit,&["-t".into(),tags.to_string_lossy().into_owned(),"-L".into(),tag.into()],workspace,"asset-native-readback",progress)?;
    if fields.len()>1024*1024||fields.lines().any(|line|line.trim_start().to_ascii_lowercase().starts_with("error:")) {
        return invalid("Native HUD fields are incomplete or exceed the 1 MiB readback bound");
    }
    recheck_tools(input,&prepared.tools)?;Ok(fields)
}
fn snapshot_hud_sources(input:&WorkingTagsInput,prepared:&Prepared,tags:&Path,workspace:&Path,runner:&Runner<'_>,
    invoke:&impl Fn(&Runner<'_>,&Path,&[String],&Path,&str,u8)->Result<String>)->Result<Vec<HudSourceSnapshot>> {
    let root=checked_directory(tags)?;let mut snapshots=vec![];let mut bytes=0u64;let mut field_bytes=0usize;
    for target in &prepared.hud_readback_targets {
        target.validate()?;
        let file=checked_file(&root.join(safe_relative(&target.tag)?))?;
        if !file.starts_with(&root){return invalid("HUD source escaped staged working tags");}
        bytes=bytes.checked_add(fs::metadata(&file)?.len()).ok_or_else(||SparkError::Invalid("HUD source size overflow".into()))?;
        if bytes>32*1024*1024{return invalid("Reviewed HUD source exceeds the 32 MiB native readback bound");}
        let hash=maps::hash_file(&file)?;
        let fields=read_hud_fields(input,prepared,&root,&target.tag,workspace,runner,invoke,48)?;
        // Also require a complete, bounded source inventory before the compiler.
        let _=crate::native_operations::compare_hud_arrays(&target.class,&fields,&fields)?;
        field_bytes=field_bytes.saturating_add(fields.len());
        if field_bytes>8*1024*1024{return invalid("Combined HUD native field inventory exceeds 8 MiB");}
        if maps::hash_file(&file)?!=hash{return invalid("Staged HUD changed during source readback; no compiler ran");}
        snapshots.push(HudSourceSnapshot{target:target.clone(),source_sha256:hash,fields});
    }
    Ok(snapshots)
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct HudCompiledReadback {
    target:crate::native_operations::HudSourceTarget,
    source_tag_sha256:String,
    recovered_tag_sha256:String,
    arrays:Vec<crate::native_operations::HudArrayReadback>,
}
fn verify_hud_native_output(input:&WorkingTagsInput,prepared:&Prepared,snapshots:&[HudSourceSnapshot],tags:&Path,workspace:&Path,
    output:&Path,inspection:&maps::MapInspection,runner:&Runner<'_>,
    invoke:&impl Fn(&Runner<'_>,&Path,&[String],&Path,&str,u8)->Result<String>)->Result<Vec<HudCompiledReadback>> {
    if snapshots.is_empty(){return Ok(vec![]);}
    recheck_tools(input,&prepared.tools)?;
    let recovered=workspace.join("hud-readback-tags");crate::reject_links(&recovered)?;
    if recovered.try_exists()?{return invalid("HUD readback output is already occupied; no files were replaced");}
    fs::create_dir(&recovered)?;
    let mut args=vec!["--tags".into(),recovered.to_string_lossy().into_owned(),"--maps".into(),
        output.parent().ok_or_else(||SparkError::Invalid("Compiled HUD cache directory is missing".into()))?.to_string_lossy().into_owned()];
    for snapshot in snapshots {
        snapshot.target.validate()?;
        let suffix=format!(".{}",crate::tag_exchange::extension(&snapshot.target.class)?);
        let path=snapshot.target.tag.strip_suffix(&suffix).ok_or_else(||SparkError::Invalid("HUD tag extension changed".into()))?.replace('\\',"/");
        let indexed=inspection.tags.iter().filter(|tag|tag.class==snapshot.target.class&&tag.path.replace('\\',"/").eq_ignore_ascii_case(&path)).collect::<Vec<_>>();
        if indexed.len()!=1 {
            return invalid(format!("Compiled map does not contain the source HUD tag {}. Bind it through the matching native scenario/player/weapon HUD before rebuilding.",snapshot.target.tag));
        }
        args.extend(["--search".into(),format!("{}{}",indexed[0].path,suffix)]);
    }
    args.push(output.to_string_lossy().into_owned());
    // Exact selectors only, no recursive dependency extraction or SDK staging.
    let extract=input.invader_info.with_file_name(if cfg!(windows){"invader-extract.exe"}else{"invader-extract"});
    let log=invoke(runner,&extract,&args,workspace,"extract",80)?;
    if log.lines().any(|line|line.trim_start().to_ascii_lowercase().starts_with("error:")) {return invalid("Compiled HUD extraction reported incomplete output");}
    recheck_tools(input,&prepared.tools)?;
    let inventory=crate::tool_transaction::inventory(&recovered)?;
    if inventory.len()!=snapshots.len(){return invalid("Compiled HUD extraction did not emit exactly the reviewed tag set");}
    let mut bytes=0u64;let mut readback=vec![];
    for snapshot in snapshots {
        let source=checked_file(&tags.join(safe_relative(&snapshot.target.tag)?))?;
        if maps::hash_file(&source)?!=snapshot.source_sha256{return invalid("Staged HUD changed during native compilation; output was not adopted");}
        let names=inventory.keys().filter(|name|name.replace('\\',"/").eq_ignore_ascii_case(&snapshot.target.tag.replace('\\',"/"))).collect::<Vec<_>>();
        if names.len()!=1{return invalid("Recovered HUD class/path is missing or ambiguous");}
        let recovered_name=names[0];
        let file=checked_file(&recovered.join(safe_relative(recovered_name)?))?;
        bytes=bytes.checked_add(fs::metadata(&file)?.len()).ok_or_else(||SparkError::Invalid("Compiled HUD size overflow".into()))?;
        if bytes>64*1024*1024{return invalid("Compiled HUD readback exceeds 64 MiB");}
        let hash=maps::hash_file(&file)?;
        let fields=read_hud_fields(input,prepared,&recovered,recovered_name,workspace,runner,invoke,82)?;
        let arrays=crate::native_operations::compare_hud_arrays(&snapshot.target.class,&snapshot.fields,&fields)?;
        if maps::hash_file(&file)?!=hash{return invalid("Recovered native HUD changed during field readback");}
        readback.push(HudCompiledReadback{target:snapshot.target.clone(),source_tag_sha256:snapshot.source_sha256.clone(),recovered_tag_sha256:hash,arrays});
    }
    if maps::hash_file(output)?!=inspection.sha256{return invalid("Compiled map changed during HUD readback");}
    Ok(readback)
}

// Reuse exact-selector Invader extraction and the existing bounded runner. No
// recursive dependency copy; a cache with wrong interaction flags is not adopted.
fn verify_device_native_output(input:&WorkingTagsInput,prepared:&Prepared,snapshot:&crate::native_operations::ScenarioSquadReadback,
    output:&Path,inspection:&maps::MapInspection,workspace:&Path,runner:&Runner<'_>,
    invoke:&impl Fn(&Runner<'_>,&Path,&[String],&Path,&str,u8)->Result<String>)
    -> Result<(Vec<serde_json::Value>,Vec<serde_json::Value>)> {
    let kits=snapshot.faction_kits.as_deref().unwrap_or(&[]);let squads=snapshot.extraction_squads.as_deref().unwrap_or(&[]);
    let services=snapshot.devices.iter().flatten().filter(|row|row.class=="ctrl" && crate::native_operations::needs_faction_control_readback(&row.name, inspection.header.version == 13));
    let controls=kits.iter().map(|row|(row.kit.name(),row.kit.control_tag_path.clone(),row.control_index))
        .chain(squads.iter().map(|row|(row.terminal.name(),row.terminal.control_tag_path.clone(),row.control_index)))
        .chain(services.map(|row|(row.name.clone(),row.tag_path.clone(),row.index))).collect::<Vec<_>>();
    if controls.is_empty()&&snapshot.machine_settings.is_empty(){return Ok((vec![],vec![]));}
    snapshot.validate()?;recheck_tools(input,&prepared.tools)?;
    let recovered=workspace.join("faction-readback-tags");crate::reject_links(&recovered)?;
    if recovered.try_exists()?{return invalid("Faction readback output is occupied; no files were replaced");}fs::create_dir(&recovered)?;
    let scenario=format!("{}.scenario",normalize_scenario(&inspection.scenario_path)?);
    let mut selected=std::collections::BTreeSet::new();
    if !controls.is_empty() { selected.insert(scenario.clone()); }
    selected.extend(snapshot.machine_settings.keys().map(|tag| tag.replace('\\', "/")));
    for (_,path,_) in &controls{selected.insert(format!("{}.device_control",path.replace('\\',"/")));}
    let mut args=vec!["-t".into(),recovered.to_string_lossy().into_owned()];
    for tag in &selected{args.extend(["-s".into(),tag.clone()]);}args.push(output.to_string_lossy().into_owned());
    let extractor=input.invader_info.with_file_name(if cfg!(windows){"invader-extract.exe"}else{"invader-extract"});
    let log=invoke(runner,&extractor,&args,workspace,"extract",81)?;
    if log.lines().any(|s|s.trim_start().to_ascii_lowercase().starts_with("error:")){return invalid("Compiled device extraction reported incomplete output");}
    let inventory=crate::tool_transaction::inventory(&recovered)?;
    if inventory.len()!=selected.len()||inventory.keys().any(|key|!selected.iter().any(|tag|key.replace('\\',"/").eq_ignore_ascii_case(tag))){return invalid("Compiled device extraction emitted an unexpected tag set");}
    let edit=input.invader_info.with_file_name(if cfg!(windows){"invader-edit.exe"}else{"invader-edit"});let mut evidence=vec![];
    for (name,path,index) in controls {
        let tag=format!("{}.device_control",path.replace('\\',"/"));
        let read=|tag:&str,key:&str|invoke(runner,&edit,&["-t".into(),recovered.to_string_lossy().into_owned(),"-G".into(),key.into(),tag.into()],workspace,"asset-native-readback",82);
        let trigger=read(&tag,"triggers_when")?;let off=read(&scenario,&format!("controls[{index}].device_flags.initially_off"))?;
        crate::native_operations::verify_native_faction_control_values(&trigger,&off)?;
        evidence.push(serde_json::json!({"name":name,"controlIndex":index,"controlTag":tag,"triggersWhen":trigger.trim(),"initiallyOff":off.trim()}));
    }
    let mut machines = vec![];
    for (tag, expected) in &snapshot.machine_settings {
        let tag = tag.replace('\\', "/");
        let actual_tag = inventory.keys().find(|name| name.replace('\\', "/").eq_ignore_ascii_case(&tag))
            .ok_or_else(|| SparkError::Invalid(format!("Compiled machine {tag} is missing")))?;
        let listing = invoke(runner, &edit, &["-t".into(), recovered.to_string_lossy().into_owned(),
            "-L".into(), actual_tag.clone()], workspace, "asset-native-readback", 82)?;
        let actual = crate::native_operations::native_machine_settings(&listing)?;
        if !expected.close(&actual) {
            return invalid(format!("Compiled machine {tag} differs from reviewed type or timings"));
        }
        machines.push(serde_json::json!({"tag": tag, "compiledSettings": actual}));
    }
    recheck_tools(input,&prepared.tools)?;
    if crate::tool_transaction::inventory(&recovered)?!=inventory||maps::hash_file(output)?!=inspection.sha256{return invalid("Compiled device data changed during independent readback");}
    Ok((evidence,machines))
}

fn recheck_tools(input: &WorkingTagsInput, expected: &BTreeMap<String, String>) -> Result<()> {
    let (_, _, compiler_key) = native_profile(&input.parent_build.target)?;
    for (key, path) in [
        (compiler_key, &input.tool),
        ("invaderInfo", &input.invader_info),
    ] {
        if expected.get(key) != Some(&maps::hash_file(&checked_file(path)?)?) {
            return invalid("Selected tool executable changed during the working-tag build");
        }
    }
    for (key,name) in [("invaderEdit","invader-edit"),("invaderScript","invader-script"),("invaderString","invader-string"),("invaderExtract","invader-extract")] {
        if let Some(hash)=expected.get(key) {
            let path=input.invader_info.with_file_name(if cfg!(windows){format!("{name}.exe")}else{name.into()});
            if hash!=&maps::hash_file(&checked_file(&path)?)?{return invalid("Selected native readback/script/audio tool changed during the working-tag build");}
        }
    }
    Ok(())
}

// Keep native expectations through later tag/script builds. A conflicting
// definition is a source-review failure, never permission to drop an old check.
// Only the currently accepted native operation reaches this path. The parent
// cache/expectations were verified before it. An explicit Restore + reappend
// can revise a manually authored spawn pose, without discarding actor/count,
// wave-controller or other-group checks. Ordinary receipt merges stay strict.
fn retain_reviewed_encounter_revision(values:&mut Vec<crate::native_operations::Operation>,value:crate::native_operations::Operation,generated:Option<&GeneratedFirefightSource>)->Result<()> {
    use crate::native_operations::Operation;
    if !value.is_encounter_append(){return retain_encounter_expectation(values,value);}
    value.validate("scnr","review.scenario")?;
    let incoming=value.encounter_appends()?;let owned=generated.map(|g|g.operation.encounter_appends()).transpose()?.unwrap_or_default();
    let mut revised=values.clone();
    for original in &mut revised {
        if !original.is_encounter_append(){continue;}
        let mut entries=original.encounter_appends()?;let mut changed=false;
        for old in &mut entries {
            let Some(next)=incoming.iter().find(|entry|entry.name.eq_ignore_ascii_case(&old.name)) else{continue;};
            if old==next{continue;}
            if owned.iter().any(|entry|entry.name.eq_ignore_ascii_case(&old.name))||matches!(original,Operation::AppendEncounters{source_rules:Some(_),..}){return invalid("Generated encounter poses remain owned by their existing controller; use its source revision workflow");}
            let mut proposed=old.clone();proposed.position=next.position;proposed.starts=next.starts.clone();
            if &proposed!=next{return invalid("A reviewed append pose revision cannot change actor identity, population, rules, behavior, patrol or combat data");}
            *old=proposed;changed=true;
        }
        if changed{*original=Operation::AppendEncounters{encounters:entries,source_rules:None};}
    }
    retain_encounter_expectation(&mut revised,value)?;*values=revised;Ok(())
}
fn retain_encounter_expectation(values:&mut Vec<crate::native_operations::Operation>,value:crate::native_operations::Operation)->Result<()> {
    value.validate("scnr","review.scenario")?;
    if let Some(key)=value.combat_target_key(){
        if let Some(index)=values.iter().position(|old|old.combat_target_key()==Some(key)){values[index]=value;return Ok(());}
        if values.len()>=32{return invalid("Native encounter expectation history exceeds32reviewed operations");}values.push(value);return Ok(());
    }
    if let crate::native_operations::Operation::EncounterStartPosition{encounter,squad,start,..}=&value{
        if let Some(index)=values.iter().position(|old|matches!(old,crate::native_operations::Operation::EncounterStartPosition{encounter:e,squad:s,start:p,..} if e==encounter&&s==squad&&p==start)){
            values[index]=value;return Ok(());
        }
        if values.len()>=32{return invalid("Native encounter expectation history exceeds32reviewed operations");}
        values.push(value);return Ok(());
    }
    if matches!(value,crate::native_operations::Operation::EncounterSquadCountsBatch{..}){
        if values.iter().any(|old|old==&value){return Ok(());}
        if values.len()>=32{return invalid("Native encounter expectation history exceeds32reviewed operations");}
        values.push(value);return Ok(());
    }
    if let crate::native_operations::Operation::EncounterSquadCounts{encounter,squad,..}=&value {
        if let Some(index)=values.iter().position(|old|matches!(old,crate::native_operations::Operation::EncounterSquadCounts{encounter:e,squad:s,..} if e==encounter&&s==squad)) {
            values[index]=value;return Ok(());
        }
        if values.len()>=32{return invalid("Native encounter expectation history exceeds32reviewed operations");}
        values.push(value);return Ok(());
    }
    if !value.is_encounter_append(){return invalid("Only reviewed native encounter operations can supply encounter readback expectations");}
    let entries=value.encounter_appends()?;let mut unseen=false;
    for entry in &entries {
        let mut found=false;
        for prior in values.iter(){for old in prior.encounter_appends()?{if old.name.eq_ignore_ascii_case(&entry.name){if &old!=entry{return invalid("Conflicting native encounter expectations need source reconciliation");}found=true;}}}
        unseen|=!found;
    }
    if unseen {if values.len()>=32{return invalid("Native encounter expectation history exceeds32reviewed operations");}values.push(value);}
    Ok(())
}
fn apply_encounter_append(
    project:&Project,input:&WorkingTagsInput,prepared:&Prepared,request:&EncounterAppendRequest,
    tags:&Path,workspace:&Path,runner:&Runner<'_>,invoke:&impl Fn(&Runner<'_>,&Path,&[String],&Path,&str,u8)->Result<String>,
)->Result<()> {
    let scenario=normalize_scenario(&input.scenario_path)?;let tag=format!("{scenario}.scenario");
    let edit=input.invader_info.with_file_name(if cfg!(windows){"invader-edit.exe"}else{"invader-edit"});
    let read=||->Result<String>{recheck_tools(input,&prepared.tools)?;let fields=invoke(runner,&edit,&["-t".into(),tags.to_string_lossy().into_owned(),"-L".into(),tag.clone()],workspace,"encounter-readback",41)?;if fields.len()>1024*1024{return invalid("Native scenario fields exceed the reviewed1MiB bound");}Ok(fields.replace("\r\n","\n"))};
    let mut before=read()?;
    if encounter_fields_identity(&before)!=request.fields_sha256{return invalid("Native scenario fields changed after group review; no writer ran");}
    let parent_sha=input.parent_build.sha256.as_deref().ok_or_else(||SparkError::Invalid("Native parent has no cache hash".into()))?;
    let planned=if request.existing_controller.is_some() {
        let generated=prepared.parent_generated_firefight.as_ref().ok_or_else(||SparkError::Invalid("Generated controller ownership is unavailable".into()))?;
        crate::native_operations::saved_firefight_controller_groups(project,parent_sha,&before,&generated.operation,generated.encounter_fields_sha256.as_deref())?
    }else{crate::native_operations::saved_firefight_encounters(project,parent_sha,&before)?};
    if planned!=request.operation{return invalid("Staged Firefight source no longer matches the reviewed saved-rule plan");}
    let mut written=0usize;
    if request.existing_controller.is_some() {
        let generated=prepared.parent_generated_firefight.as_ref().unwrap();
        if planned.encounter_appends()?==generated.operation.encounter_appends()?{return Ok(());}
        let (expected_base,indices)=crate::native_operations::encounter_revision_base(&before,&generated.operation,generated.encounter_fields_sha256.as_deref().ok_or_else(||SparkError::Invalid("Generated native fields have no ownership identity".into()))?)?;
        let mut args=vec!["-t".into(),tags.to_string_lossy().into_owned()];
        for index in indices.into_iter().rev(){args.extend(["-E".into(),format!("encounters[{index}]")]);}args.push(tag.clone());
        for args in planned.argument_batches(args,false)? {
            recheck_tools(input,&prepared.tools)?;
            let output=invoke(runner,&edit,&args,workspace,"encounter-revision",42)?;written=written.saturating_add(output.len());
            if written>1024*1024||output.lines().any(|line|line.trim().to_ascii_lowercase().starts_with("error:")){return invalid("Native generated-group removal failed; no candidate was adopted");}
        }
        before=read()?;crate::native_operations::verify_encounter_revision_base(&expected_base,&before)?;
    }
    for args in planned.argument_batches(planned.arguments_with_fields(tags,"scnr",&tag,&before)?,false)? {
        recheck_tools(input,&prepared.tools)?;
        let output=invoke(runner,&edit,&args,workspace,"encounter-append",42)?;
        written=written.saturating_add(output.len());
        if written>1024*1024||output.lines().any(|line|line.trim().to_ascii_lowercase().starts_with("error:")){return invalid("Native encounter writer returned an error or exceeded its aggregate output bound; no output was adopted");}
    }
    let args=planned.readback_arguments(tags,"scnr",&tag,&before)?.ok_or_else(||SparkError::Invalid("Native encounter scalar readback is unavailable".into()))?;
    let mut scalars=String::new();
    for args in planned.argument_batches(args,true)? {
        recheck_tools(input,&prepared.tools)?;
        let output=invoke(runner,&edit,&args,workspace,"encounter-readback",43)?;
        if output.len().saturating_add(1)>1024*1024-scalars.len(){return invalid("Native encounter scalar readback exceeded1MiB");}
        scalars.push_str(output.trim_end_matches(&['\r','\n'][..]));scalars.push('\n');
    }
    planned.verify_readback(tags,"scnr",&tag,&before,&scalars)?;
    crate::native_operations::reviewed_difference(&before,&read()?,&planned)?;
    recheck_tools(input,&prepared.tools)?;
    Ok(())
}

fn apply_player_profile(project:&Project,input:&WorkingTagsInput,prepared:&Prepared,request:&crate::native_operations::PlayerProfileAppend,
    tags:&Path,workspace:&Path,runner:&Runner<'_>,invoke:&impl Fn(&Runner<'_>,&Path,&[String],&Path,&str,u8)->Result<String>)->Result<crate::native_operations::PlayerProfileAppend> {
    let profile=project.firefight.as_ref().and_then(|rules|rules.native_player_profile.as_ref()).ok_or_else(||SparkError::Invalid("Review a native player loadout before applying it to recovered source".into()))?;
    let root=checked_directory(tags)?;
    for weapon in std::iter::once(&profile.primary_weapon).chain(profile.secondary_weapon.iter()) {
        let path=checked_file(&root.join(safe_relative(&format!("{weapon}.weapon"))?))?;
        if !path.starts_with(&root){return invalid("Player weapon dependency escaped staged tags");}
    }
    let tag=format!("{}.scenario",normalize_scenario(&input.scenario_path)?);
    let edit=input.invader_info.with_file_name(if cfg!(windows){"invader-edit.exe"}else{"invader-edit"});
    let read=||->Result<String>{
        recheck_tools(input,&prepared.tools)?;
        let fields=invoke(runner,&edit,&["-t".into(),tags.to_string_lossy().into_owned(),"-L".into(),tag.clone()],workspace,"encounter-readback",44)?;
        if fields.len()>1024*1024||fields.lines().any(|line|line.trim_start().to_ascii_lowercase().starts_with("error:")){return invalid("Native profile fields are incomplete or exceed 1 MiB");}
        Ok(fields.replace("\r\n","\n"))
    };
    let before=read()?;
    let planned=crate::native_operations::prepare_player_profile(&before,profile,prepared.parent_generated_firefight.as_ref().and_then(|previous|previous.player_profile.as_ref()))?;
    if &planned!=request{return invalid("Player loadout/source changed after review; no profile writer ran");}
    if !planned.reuse {
        let mut args=vec!["-t".into(),tags.to_string_lossy().into_owned()];
        args.extend(crate::firefight::native_player_profile_arguments(profile,planned.index,&planned.name)?);args.push(tag.clone());
        recheck_tools(input,&prepared.tools)?;
        let log=invoke(runner,&edit,&args,workspace,"encounter-append",45)?;
        if log.len()>1024*1024||log.lines().any(|line|line.trim_start().to_ascii_lowercase().starts_with("error:")){return invalid("Native player-profile writer reported incomplete output");}
    }
    let result=crate::native_operations::review_player_profile(&before,&read()?,&planned)?;
    recheck_tools(input,&prepared.tools)?;Ok(result)
}

fn run_with(
    project: &Project,
    input: &WorkingTagsInput,
    jobs_root: &Path,
    job_id: &str,
    cancel: Arc<AtomicBool>,
    on_event: impl Fn(JobEvent) + Send + Sync,
    invoke: impl Fn(&Runner<'_>, &Path, &[String], &Path, &str, u8) -> Result<String>,
) -> Result<BuildRecord> {
    if cancel.load(Ordering::Relaxed) {
        return invalid("Build cancelled");
    }
    let prepared = prepare(project, input, jobs_root, job_id)?;
    let directory = checked_directory(jobs_root)?.join(job_id);
    let staging=crate::native_staging::inventory(&prepared.tags,&cancel)?;
    let import_root=jobs_root.parent().ok_or_else(||SparkError::Invalid("Native import root is missing".into()))?;
    let radio_project=radio_import_project(project,&prepared.radio_imports);
    let radio_staging=if prepared.radio_imports.is_empty(){None}else{Some(crate::native_asset_imports::staging_inventory(import_root,&radio_project)?)};
    let extra_bytes=radio_staging.as_ref().map_or(0,|i|crate::storage::estimate_copy(i.files.len(),i.bytes));
    let estimate=extra_bytes.saturating_add(crate::storage::estimate_copy(staging.files.len(),staging.bytes)).saturating_add(1024*1024*1024);
    let storage_lease=crate::storage::Store::for_output(&directory)?.reserve(&directory,Some(&prepared.tags),estimate,crate::storage::Category::Staging,"Reviewed native working-tag rebuild; isolated full-source fallback")?;
    crate::reject_links(&directory)?;
    fs::create_dir(&directory)?; // exclusive: existing jobs are never reused
    storage_lease.mark_owned()?;
    // Use the same depth as initial H1A conversion. An extra workspace
    // component puts stock player profile UI tags beyond Tool's path limit.
    // The job directory is already exclusively created and leased above.
    let workspace = if input.parent_build.target == "mcc-cea" {
        directory.clone()
    } else {
        let child = directory.join("workspace");
        fs::create_dir(&child)?;
        child
    };
    for folder in ["data", "maps"] {
        fs::create_dir(workspace.join(folder))?;
    }
    let tags = workspace.join("tags");
    let output_dir = directory.join("output");
    fs::create_dir(&output_dir)?;
    let fingerprint = project.fingerprint()?;
    let runner = Runner {
        id: job_id,
        project: &project.id,
        cancel: &cancel,
        event: &on_event,
    };
    let mut receipt = WorkingTagsReceipt {
        mission_readback:prepared.parent_mission_readback.clone(),
        generated_firefight:prepared.parent_generated_firefight.clone(),
        generated_mission_hud:prepared.parent_generated_mission_hud.clone(),
        hud_readback_targets:prepared.hud_readback_targets.clone(),
        scenario_squad_readback:prepared.scenario_squad_readback.clone(),
        encounter_expectations:prepared.encounter_expectations.clone(),
        attached_script:None,
        replaced_script:None,
        controller_binding:prepared.parent_controller_binding.clone(),
        expected_encounter:input.expected_encounter.clone(),
        compiled_script_modules:vec![],
        reviewed_tag_identity:input.expected_tag_identity.clone(),
        reviewed_script_identity:input.encounter_append.as_ref().map(|request|request.scripts_sha256.clone()),
        bsp_audio: input.bsp_audio.clone(),
        schema_version: 1,
        job_id: job_id.into(),
        project_id: project.id.clone(),
        project_fingerprint: fingerprint.clone(),
        source_parent_fingerprint:if prepared.source_project.fingerprint()?!=fingerprint{Some(prepared.source_project.fingerprint()?)}else{None},
        parent_build_id: input.parent_build.id.clone(),
        parent_output_sha256: prepared.parent_inspection.sha256.clone(),
        scenario_path: normalize_scenario(&input.scenario_path)?,
        scenario_type: input.scenario_type,
        workspace: workspace.clone(),
        tags_directory: tags.clone(),
        input_tag_hashes: None,
        final_tag_hashes: None,
        input_script_hashes: None,
        tool_identities: prepared.tools.clone(),
        status: "failed".into(),
        build: None,
    };
    project::save_project(&directory.join("project.gsproject"), project)?;
    let mut input_hashes = BTreeMap::new();
    let input_scripts = script_hashes(prepared.source_data.as_deref(), &cancel)?;
    let mut staged_scripts=input_scripts.clone();
    let result = (|| -> Result<(PathBuf,String)> {
        if let Some(append)=&input.encounter_append {
            if inventory_identity(&input_scripts)?!=append.scripts_sha256{return invalid("Original script sources changed after Firefight review; prepare the groups and controller again. No native writer or compiler ran");}
        }
        runner.emit("working-tags", "Copying current editable job tags; no source extraction/regeneration will overwrite native tool edits", 5, "info");
        input_hashes = forge_build::stage_tags(
            &prepared.tags,
            &tags,
            &cancel,
            |done, total, bytes, total_bytes| {
                runner.emit(
                    "tag-staging",
                    format!(
                        "Prepared {done}/{total} working tags · {}/{} MiB",
                        bytes / (1024 * 1024),
                        total_bytes / (1024 * 1024)
                    ),
                    (5 + done * 30 / total.max(1)) as u8,
                    "info",
                );
            },
        )?;
        if let Some(expected)=&input.expected_tag_identity {
            if &inventory_identity(&input_hashes)?!=expected{return invalid("Native working tags no longer match the reviewed edit plan; no compiler ran. Review the new source revision before building");}
        }
        if tree_hashes(&prepared.tags, &cancel)? != input_hashes {
            return invalid(
                "Working tags changed during staging; close/save the native editor and try again",
            );
        }
        if let Some(snapshot)=&input.scenario_squad_readback{
            let staged_scenario=tags.join(safe_relative(&format!("{}.scenario",receipt.scenario_path))?);
            if !maps::hash_file(&staged_scenario)?.eq_ignore_ascii_case(&snapshot.source_sha256){
                return invalid("Native scenario changed after squad review; no compiler ran. Review the current source before rebuilding");
            }
        }
        receipt.input_tag_hashes = Some(save_hash_manifest(
            &directory,
            "working-tags-input.json",
            &input_hashes,
        )?);
        if !prepared.radio_imports.is_empty(){
            if crate::native_asset_imports::stage_working(import_root,&radio_project,&tags)?!=prepared.radio_hashes{return invalid("Included mission sound inputs changed during staging; no compiler ran");}
            verify_staged_radio(&tags,&prepared.radio_hashes)?;
        }
        fs::create_dir_all(workspace.join("data"))?;
        for (relative, expected) in &input_scripts {
            let source = prepared
                .source_data
                .as_ref()
                .unwrap()
                .join(safe_relative(relative)?);
            let target = workspace.join("data").join(safe_relative(relative)?);
            fs::create_dir_all(target.parent().unwrap())?;
            crate::native_staging::copy_file(&source,&target,fs::metadata(&source)?.len(),Some(expected),&cancel)?;
        }
        if script_hashes(prepared.source_data.as_deref(), &cancel)? != input_scripts {
            return invalid("Native script sources changed during staging");
        }
        if let Some(attachment)=&input.script_attachment {
            let relative=attachment.relative_path(&receipt.scenario_path)?;
            let key=relative.to_string_lossy().replace('\\',"/");
            let previous=input.encounter_append.as_ref().and_then(|request|request.existing_controller.as_ref());
            let generated_replacing=previous.is_some_and(|previous|previous.filename==attachment.filename&&staged_scripts.get(&key)==Some(&previous.sha256));
            let manual_replacing=attachment.replaces_sha256.as_ref().is_some_and(|expected|staged_scripts.get(&key)==Some(expected));
            if attachment.replaces_sha256.is_some()&&!manual_replacing{return invalid("The reviewed original script is missing or changed in the selected source; no existing module was replaced");}
            let replacing=generated_replacing||manual_replacing;
            if staged_scripts.keys().any(|path|path.eq_ignore_ascii_case(&key))&&!replacing {
                return invalid("A source module with this name already exists. Review its exact original SHA256 for a script revision, or choose a new module name; existing source is preserved");
            }
            if previous.is_some()&&!replacing{return invalid("Reviewed generated controller changed during source staging; no module was replaced");}
            let target=workspace.join("data").join(&relative);
            crate::reject_links(&target)?;
            if target.exists()&&!replacing{return invalid("Script attachment would replace an existing staged file");}
            fs::create_dir_all(target.parent().unwrap())?;
            project::atomic_write(&target,attachment.content.as_bytes(),false)?;
            if maps::hash_file(&target)?!=attachment.sha256{return invalid("Attached script bytes differ from the reviewed source");}
            staged_scripts.insert(key,attachment.sha256.clone());
            // The complete selected-scenario source set is reconciled below.
            receipt.attached_script=Some(ScriptAttachmentIdentity{filename:attachment.filename.clone(),sha256:attachment.sha256.clone()});
            if manual_replacing {receipt.replaced_script=Some(ScriptAttachmentIdentity{filename:attachment.filename.clone(),sha256:attachment.replaces_sha256.clone().unwrap()});}
        }
        if script_hashes(Some(&workspace.join("data")),&cancel)?!=staged_scripts{return invalid("Staged script inventory differs from the original modules and reviewed attachment");}
        if input.compile_scripts {
            let script_directory=Path::new(&receipt.scenario_path).parent().unwrap_or(Path::new("")).join("scripts");
            let prefix=format!("{}/",script_directory.to_string_lossy().replace('\\',"/"));
            let mut controller=None;let mut mission=None;
            for (relative,hash) in staged_scripts.iter().filter(|(path,_)|path.starts_with(&prefix)&&!path[prefix.len()..].contains('/')) {
                let path=checked_file(&workspace.join("data").join(safe_relative(relative)?))?;
                let mut bytes=vec![];fs::File::open(path)?.take(8*1024*1024+1).read_to_end(&mut bytes)?;
                if bytes.len()>8*1024*1024{return invalid("Controller source exceeded the existing script-file bound");}
                let beginning=bytes.strip_prefix(&[0xef,0xbb,0xbf]).unwrap_or(&bytes);
                if beginning.starts_with(crate::creative::RECOVERED_MISSION_PREFIX.as_bytes()) {
                    if mission.is_some(){return invalid("Recovered mission module was duplicated; no compiler ran");}
                    if input.scenario_type!=0{return invalid("Recovered mission source requires a native solo scenario");}
                    if crate::hex_bytes(Sha256::digest(&bytes))!=*hash{return invalid("Recovered mission source changed after staging");}
                    let source=std::str::from_utf8(beginning).map_err(|_|SparkError::Invalid("Recovered mission metadata needs valid UTF8 source".into()))?;
                    let reviewed_source=input.script_attachment.as_ref().filter(|attachment|attachment.filename==relative[prefix.len()..]).map(|attachment|attachment.replaces_sha256.as_deref().unwrap_or(""));
                    mission=crate::creative::recovered_mission_binding_for_module(project,source,&relative[prefix.len()..],reviewed_source)?;
                }
                if !beginning.starts_with(b"; Spark source encounter bindings: "){continue;}
                if crate::hex_bytes(Sha256::digest(&bytes))!=*hash{return invalid("Controller module changed after staging");}
                let source=std::str::from_utf8(&bytes).map_err(|_|SparkError::Invalid("Bound controller metadata needs valid UTF8 source".into()))?;
                let binding=parse_controller_binding(source)?.ok_or_else(||SparkError::Invalid("Controller metadata disappeared".into()))?;
                let known_parent=prepared.parent_controller_binding.as_ref().is_some_and(|parent|parent.source_sha256==binding.source_sha256);
                if input.scenario_type!=0||(!known_parent&&!project.source.as_ref().is_some_and(|source|source.sha256==binding.source_sha256)&&input.parent_build.sha256.as_deref()!=Some(binding.source_sha256.as_str())) {
                    return invalid("Controller source identity differs from the reviewed map/native lineage; no compiler ran");
                }
                if controller.is_some(){return invalid("Multiple bound controller modules need explicit source reconciliation; no compiler ran");}
                controller=Some(binding);
            }
            // A tag-only rebuild, or a removed authoring comment, cannot silently
            // drop an accepted native actor/count readback requirement.
            if controller.is_some(){receipt.controller_binding=controller;}
            if mission.is_some(){receipt.mission_readback=mission;}
        }
        if prepared.source_project.firefight!=project.firefight {
            let binding=receipt.controller_binding.as_ref().ok_or_else(||SparkError::Invalid("Changed Firefight authoring needs a reviewed bound controller; no compiler ran".into()))?;
            if binding.rules.as_ref()!=project.firefight.as_ref()||binding.rules.is_none(){return invalid("Controller source was generated for different Firefight rules. Export/review the current controller before compiling");}
        }
        if prepared.source_project.studio.as_ref().map(|studio|studio.missions.as_slice()).unwrap_or(&[])!=project.studio.as_ref().map(|studio|studio.missions.as_slice()).unwrap_or(&[]) && receipt.mission_readback.is_none(){return invalid("Changed campaign authoring needs reviewed recovered mission source; no compiler ran");}
        if let Some(binding)=&receipt.mission_readback {crate::creative::validate_working_mission(project,binding)?;}
        if !staged_scripts.is_empty() {
            receipt.input_script_hashes = Some(save_hash_manifest(
                &directory,
                "working-scripts-input.json",
                &staged_scripts,
            )?);
        }
        recheck_tools(input, &prepared.tools)?;
        project::atomic_write(
            &directory.join("working-tags-receipt.json"),
            &serde_json::to_vec_pretty(&receipt)?,
            false,
        )?;
        if let Some(request) = &input.bsp_audio {
            let metadata = crate::bsp_audio::inspect(&prepared.parent_output, &receipt.parent_output_sha256)?;
            let edit = input.invader_info.with_file_name(if cfg!(windows) {"invader-edit.exe"} else {"invader-edit"});
            if maps::hash_file(&edit)? != prepared.tools["invaderEdit"] { return invalid("Invader edit changed after audio inspection"); }
            crate::bsp_audio::apply(request, &metadata, &tags, &edit, &runner, &workspace)?;
            if maps::hash_file(&edit)? != prepared.tools["invaderEdit"] { return invalid("Invader edit changed during audio editing"); }
        }
        if let Some(append)=&input.encounter_append {
            let binding=receipt.controller_binding.as_ref().ok_or_else(||SparkError::Invalid("New Firefight groups require their reviewed bound controller".into()))?;
            let entries=append.operation.encounter_appends()?;
            if binding.rules.as_ref()!=project.firefight.as_ref()||binding.groups.len()!=entries.len()||binding.groups.iter().zip(&entries).any(|(group,entry)|group.name!=entry.name||group.count!=entry.count||!group.actor_variant_path.replace('\\',"/").eq_ignore_ascii_case(&entry.actor_path.replace('\\',"/"))){return invalid("Reviewed controller and newly prepared native groups differ");}
            if let Some(profile)=&append.player_profile {
                if binding.loadout!="authored-profile"||binding.player_profile_name.as_deref()!=Some(profile.name.as_str()){return invalid("Controller and reviewed native loadout disagree");}
            }else if binding.loadout!="scenario"||binding.player_profile_name.is_some(){return invalid("Controller applies a player profile without source review");}
            apply_encounter_append(project,input,&prepared,append,&tags,&workspace,&runner,&invoke)?;
            let player_profile=if let Some(profile)=&append.player_profile {Some(apply_player_profile(project,input,&prepared,profile,&tags,&workspace,&runner,&invoke)?)}else{prepared.parent_generated_firefight.as_ref().and_then(|previous|previous.player_profile.clone())};
            let unchanged=prepared.parent_generated_firefight.as_ref().filter(|previous|append.existing_controller.is_some()&&previous.operation.encounter_appends().ok()==append.operation.encounter_appends().ok());
            let encounter_fields_sha256=unchanged.and_then(|previous|previous.encounter_fields_sha256.clone());
            receipt.generated_firefight=Some(GeneratedFirefightSource{player_profile,hud:prepared.parent_generated_firefight.as_ref().and_then(|previous|previous.hud.clone()),operation:append.operation.clone(),controller:receipt.attached_script.clone().ok_or_else(||SparkError::Invalid("Generated controller source identity disappeared".into()))?,encounter_fields_sha256});
        }
        if let Some(review)=input.encounter_append.as_ref().and_then(|request|request.hud.as_ref()) {
            let hud=apply_hud_append(project,input,&prepared,review,false,&tags,&workspace,&runner,&invoke)?;
            receipt.generated_firefight.as_mut().ok_or_else(||SparkError::Invalid("HUD append requires generated controller ownership".into()))?.hud=Some(hud);
        }
        if let Some(review)=&input.mission_hud {
            let hud=apply_hud_append(project,input,&prepared,review,true,&tags,&workspace,&runner,&invoke)?;
            if let Some(other)=receipt.generated_firefight.as_mut().and_then(|generated|generated.hud.as_mut()){sync_hud_reference(other,&hud);}
            receipt.generated_mission_hud=Some(hud);
        } else if let (Some(mission),Some(hud))=(receipt.generated_mission_hud.as_mut(),receipt.generated_firefight.as_ref().and_then(|generated|generated.hud.as_ref())) {
            sync_hud_reference(mission,hud);
        }
        if input.compile_scripts {
            receipt.compiled_script_modules=compile_script_sources(input,&prepared,&tags,&workspace,&staged_scripts,&runner,&invoke)?;
            project::atomic_write(&directory.join("working-tags-receipt.json"),&serde_json::to_vec_pretty(&receipt)?,false)?;
        }
        let (engine, cache_version, _) = native_profile(&input.parent_build.target)?;
        let args = if cache_version == 13 {
            native_arguments(&receipt.scenario_path)?
        } else {
            // Same CE compiler interface as QuickForge. All resources are
            // embedded from reviewed native tags; no shared-bank guessing.
            vec!["-g".into(),engine.into(),"-t".into(),tags.to_string_lossy().into_owned(),
                "-m".into(),output_dir.to_string_lossy().into_owned(),"--resource-usage".into(),
                "none".into(),receipt.scenario_path.clone()]
        };
        // Use Runner's existing protected write phase: cancellation/timeout is
        // observed after native Tool exits, never by forcefully killing it.
        // A recovered native mission may already reference an author-owned HUD
        // at any native path. Snapshot that exact table without claiming its
        // names as generated/editable ownership or replacing the source tag.
        let retained_mission_hud=if receipt.generated_mission_hud.is_none()&&receipt.mission_readback.as_ref().map(crate::creative::native_mission_hud).transpose()?.flatten().is_some(){
            let fields=read_hud_fields(input,&prepared,&tags,&format!("{}.scenario",receipt.scenario_path),&workspace,&runner,&invoke,48)?;
            let reference=scenario_hud_reference(&fields)?.ok_or_else(||SparkError::Invalid("Authored mission HUD needs the scenario's native message reference; prepare/review its messages first".into()))?;
            let path=reference.strip_suffix(".hud_message_text").unwrap().to_owned();
            let source=maps::read_hud_source_tag(&checked_file(&tags.join(safe_relative(&reference)?))?)?;
            Some((path,source))
        }else{None};
        let hud_sources=snapshot_hud_sources(input,&prepared,&tags,&workspace,&runner,&invoke)?;
        if prepared.scenario_squad_readback.is_some(){
            let native_scenario=format!("{}.scenario",receipt.scenario_path);
            let source=tags.join(safe_relative(&native_scenario)?);
            let source_sha256=maps::hash_file(&source)?;
            let edit=input.invader_info.with_file_name(if cfg!(windows){"invader-edit.exe"}else{"invader-edit"});
            recheck_tools(input,&prepared.tools)?;
            let fields=invoke(&runner,&edit,&["-t".into(),tags.to_string_lossy().into_owned(),"-L".into(),native_scenario],&workspace,"squad-readback",49)?;
            recheck_tools(input,&prepared.tools)?;
            if fields.len()>crate::native_operations::MAX_SCENARIO_REVIEW_BYTES||maps::hash_file(&source)?!=source_sha256{return invalid("Staged native squad source changed or exceeded its review bound");}
            let include_starts=prepared.scenario_squad_readback.as_ref().is_some_and(|snapshot|snapshot.include_starts);
            let squads=if include_starts{crate::native_operations::scenario_squad_start_choices(&fields)?}else{crate::native_operations::scenario_squad_choices(&fields)?};
            let combat=crate::native_operations::current_combat_targets(&fields,&source_sha256,&prepared.scenario_squad_readback.as_ref().unwrap().combat)?;
            let named_objects=if prepared.scenario_squad_readback.as_ref().is_some_and(|s|s.named_objects.is_some()){Some(crate::native_operations::native_guidance_objects(&fields)?)}else{None};
            let cutscene_flags=if prepared.scenario_squad_readback.as_ref().is_some_and(|s|s.cutscene_flags.is_some()){Some(crate::native_operations::scenario_flag_choices(&fields)?)}else{None};
            let cameras=if prepared.scenario_squad_readback.as_ref().is_some_and(|s|s.cameras.is_some()){Some(crate::native_operations::scenario_camera_choices(&fields)?)}else{None};
            let volumes=if prepared.scenario_squad_readback.as_ref().is_some_and(|s|s.volumes.is_some()){Some(crate::native_operations::scenario_volume_choices(&fields)?)}else{None};
            let device_groups = if let Some(expected) = prepared.scenario_squad_readback.as_ref().and_then(|s| s.device_groups.as_ref()) {
                let groups = crate::native_operations::scenario_device_group_choices(&fields)?;
                if !groups.starts_with(expected) {
                    return invalid("Staged native device groups changed after source review; no compiler ran");
                }
                Some(groups)
            } else { None };
            let devices=if prepared.scenario_squad_readback.as_ref().is_some_and(|s|s.devices.is_some()){Some(crate::native_operations::scenario_device_choices(&fields)?)}else{None};
            let command_lists=if prepared.scenario_squad_readback.as_ref().is_some_and(|s|s.command_lists.is_some()){Some(crate::native_operations::native_command_source(&fields)?.lists)}else{None};
            let transports=if let Some(selected)=prepared.scenario_squad_readback.as_ref().and_then(|s|s.transports.as_ref()) {Some({let mut rows=crate::native_operations::scenario_transport_snapshots(&fields,&selected.iter().map(|row|row.transport.name.clone()).collect::<Vec<_>>())?;for row in &mut rows{let before=selected.iter().find(|old|old.transport.name==row.transport.name&&old.transport.tag_path.replace('\\',"/").eq_ignore_ascii_case(&row.transport.tag_path.replace('\\',"/"))).ok_or_else(||SparkError::Invalid("Staged transport flight binding changed".into()))?;row.flight=before.flight.clone();}rows})}else{None};
            let extraction_squads=if let Some(expected)=prepared.scenario_squad_readback.as_ref().and_then(|s|s.extraction_squads.as_ref()){
                let actual=crate::native_operations::native_squad_terminal_snapshots(&fields)?;if serde_json::to_value(expected)?!=serde_json::to_value(&actual)?{return invalid("Staged squad terminal groups changed after source review; no compiler ran");}Some(actual)
            }else{None};
            let faction_kits=if let Some(expected)=prepared.scenario_squad_readback.as_ref().and_then(|s|s.faction_kits.as_ref()){
                let actual=crate::native_operations::native_faction_snapshots(&fields)?;
                if serde_json::to_value(expected)?!=serde_json::to_value(&actual)?{return invalid("Staged faction controls/profiles changed after source review; no compiler ran");}Some(actual)
            }else{None};
            let machine_settings = prepared.scenario_squad_readback.as_ref().unwrap().machine_settings.clone();
            for (tag, expected) in &machine_settings {
                let listing = invoke(&runner, &edit, &["-t".into(), tags.to_string_lossy().into_owned(),
                    "-L".into(), tag.clone()], &workspace, "asset-native-readback", 49)?;
                if !expected.close(&crate::native_operations::native_machine_settings(&listing)?) {
                    return invalid(format!("Staged machine {tag} changed after source review; no compiler ran"));
                }
            }
            recheck_tools(input,&prepared.tools)?;
            let airlifts=prepared.scenario_squad_readback.as_ref().unwrap().airlifts.clone();
            let snapshot=crate::native_operations::ScenarioSquadReadback{airlifts,machine_settings,named_objects,cutscene_flags,extraction_squads,faction_kits,transports,command_lists,source_sha256,squads,include_starts,combat,cameras,volumes,devices,device_groups};
            snapshot.validate()?;
            receipt.scenario_squad_readback=Some(snapshot);
        }
        let log = invoke(&runner, &input.tool, &args, &workspace, "scenario", 50)?;
        if cache_version == 13 && !crate::conversion::native_compile_succeeded(&log) {
            return invalid(crate::conversion::native_compile_failure(&log));
        }
        if cache_version == 609 && log.lines().any(|line| {
            let line=line.trim_start().to_ascii_lowercase();
            line.starts_with("error:") || line.starts_with("error ") || line.contains("### error") || line.contains("exception halt")
        }) {
            return invalid("CE native compiler reported an error; no output was adopted");
        }
        if cancel.load(Ordering::Relaxed) {
            return invalid("Build cancelled after native Tool completed");
        }
        recheck_tools(input, &prepared.tools)?;
        let name = crate::mcc::package_map_name(&receipt.scenario_path)?;
        let compiled = checked_file(&if cache_version == 13 { workspace.join("maps").join(&name) } else { output_dir.join(&name) })?;
        let compiled_hash = maps::hash_file(&compiled)?;
        let output = output_dir.join(&name);
        if cache_version == 13 { fs::copy(&compiled, &output)?; }
        let inspected = maps::inspect_map(&output, None)?;
        let staged_scenario = tags.join(crate::safe_relative(&format!("{}.scenario", receipt.scenario_path))?);
        crate::native_operations::verify_compiled_vehicle_bsp_masks(&staged_scenario, &output, &inspected)?;
        let sound_classes=crate::audio_rules::verify(&output,&inspected)?;
        if !prepared.radio_imports.is_empty(){crate::native_asset_imports::verify_compiled(&radio_project,&inspected)?;}
        project::atomic_write(&workspace.join("native-sound-classes.json"),&serde_json::to_vec_pretty(&sound_classes)?,false)?;
        if inspected.sha256 != compiled_hash
            || inspected.header.version != cache_version
            || inspected.header.extended
            || inspected.header.scenario_type != input.scenario_type
            || !normalize_scenario(&inspected.scenario_path)?
                .eq_ignore_ascii_case(&receipt.scenario_path)
            || (!prepared.parent_inspection.mesh.indices.is_empty()
                && inspected.mesh.indices.is_empty())
        {
            return invalid("Working-tag output has changed bytes, wrong engine/scenario/type or lost parent BSP collision");
        }
        if prepared
            .parent_inspection
            .scripts
            .iter()
            .any(|script| !inspected.scripts.iter().any(|s| s.name == script.name))
        {
            return invalid("Working-tag compilation lost an original scenario script; this output was not accepted");
        }
        let reviewed_recordings = input.script_attachment.as_ref()
            .map(|attachment| recorded_transport_names(&attachment.content))
            .transpose()?.unwrap_or_default();
        let parent_recordings = maps::scenario_recording_readback(&prepared.parent_output, &prepared.parent_inspection)?;
        let compiled_recordings = maps::scenario_recording_readback(&output, &inspected)?;
        verify_recorded_streams(&parent_recordings, &compiled_recordings, &reviewed_recordings)?;
        if let Some(snapshot)=&receipt.scenario_squad_readback {
            crate::native_operations::verify_airlifts(&snapshot.airlifts,&output,&inspected,&compiled_recordings)?;
        }
        if let Some(binding)=&receipt.mission_readback {
            let retained=receipt.generated_mission_hud.as_ref().map(|hud|(hud.tag_path.as_str(),hud.messages.as_slice()))
                .or_else(||retained_mission_hud.as_ref().map(|(path,source)|(path.as_str(),source.messages.as_slice())));
            crate::creative::verify_native_mission_with_hud(binding,&inspected,&output,retained)?;
            if let Some((path,source))=&retained_mission_hud{if maps::read_hud_source_tag(&tags.join(safe_relative(&format!("{path}.hud_message_text"))?))?.sha256!=source.sha256{return invalid("Retained mission HUD changed during compilation; no output was accepted");}}
            if binding.missions.iter().any(|beat|beat.trigger=="forerunnerExtractionSettled")&&!crate::creative::compiled_extraction_mode(&output,&inspected)? {return invalid("Compiled Forerunner Extraction callback is missing");}
        }
        for expected in &receipt.encounter_expectations{expected.verify_compiled_encounter(&inspected)?;}
        if let Some(snapshot)=&receipt.scenario_squad_readback{
            snapshot.verify_cache(&output,&inspected)?;
            let (faction_controls,machines)=verify_device_native_output(input,&prepared,snapshot,&output,&inspected,&workspace,&runner,&invoke)?;
            let faction_hubs=crate::native_operations::megaworld_hub_starts(&output,&inspected)?;
            project::atomic_write(&directory.join("native-squad-readback.json"),&serde_json::to_vec_pretty(&serde_json::json!({
                "reviewedSourceSha256":snapshot.source_sha256,"outputSha256":inspected.sha256,"squads":snapshot.squads,"includeStarts":snapshot.include_starts,"combat":snapshot.combat,"cameras":snapshot.cameras,"volumes":snapshot.volumes,"devices":snapshot.devices,"commandLists":snapshot.command_lists,
                "firefightAirlifts":snapshot.airlifts,"extractionSquads":snapshot.extraction_squads,"factionKits":snapshot.faction_kits,"factionControls":faction_controls,"factionHubs":faction_hubs,"machines":machines,
                "scope":"All reviewed native squad identities/counts and starting coordinates where includeStarts is true. Optional native command lists/actions/parameters/references/points, device identity/pose, trigger bounds and camera inventory/pose/lens are read from the compiled cache. This is not AI/cinematic/gameplay acceptance."
            }))?,false)?;
        }
        if let Some(profile)=receipt.generated_firefight.as_ref().and_then(|generated|generated.player_profile.as_ref()){profile.verify_map(&inspected)?;}
        let hud_readback=verify_hud_native_output(input,&prepared,&hud_sources,&tags,&workspace,&output,&inspected,&runner,&invoke)?;
        if !hud_readback.is_empty(){
            project::atomic_write(&directory.join("native-hud-readback.json"),&serde_json::to_vec_pretty(&serde_json::json!({"sourceParentSha256":receipt.parent_output_sha256,"outputSha256":inspected.sha256,"tags":hud_readback,"scope":"Current staged HUD root reflexive inventories and exposed descendants, independently recovered from compiled output. Root scalars, opaque cells and gameplay are not certified."}))?,false)?;
        }
        if let Some(binding)=&receipt.controller_binding{binding.verify_map(&inspected)?;}
        if let Some(hud)=&receipt.generated_mission_hud {
            verify_generated_hud(hud,&output,&inspected)?;
            if maps::read_hud_source_tag(&tags.join(safe_relative(&format!("{}.hud_message_text",hud.tag_path))?))?.sha256!=hud.tag_sha256{return invalid("Generated campaign HUD source changed during native compilation");}
        }
        if let Some(hud)=receipt.generated_firefight.as_ref().and_then(|generated|generated.hud.as_ref()){
            verify_generated_hud(hud,&output,&inspected)?;
            if maps::read_hud_source_tag(&tags.join(safe_relative(&format!("{}.hud_message_text",hud.tag_path))?))?.sha256!=hud.tag_sha256{return invalid("Generated HUD source changed during native compilation");}
        }
        if let Some(review)=input.encounter_append.as_ref().and_then(|request|request.hud.as_ref()) {
            let source=workspace.join("data").join(safe_relative(&format!("{}.hmt",review.output_tag_path))?);crate::reject_links(&source)?;
            if source.try_exists()?&&maps::hash_file(&source)?!=review.source_sha256{return invalid("Reviewed HUD authoring source changed before adoption");}
        }
        if input.compile_scripts {
            for script in &prepared.parent_inspection.scripts {
                let expected=prepared.parent_inspection.scripts.iter().filter(|other|other.name==script.name&&other.script_type==script.script_type&&other.return_type==script.return_type).count();
                let actual=inspected.scripts.iter().filter(|other|other.name==script.name&&other.script_type==script.script_type&&other.return_type==script.return_type).count();
                if actual<expected{return invalid(format!("Compiled cache lost an original HaloScript signature: {}",script.name));}
            }
            if script_hashes(Some(&workspace.join("data")),&cancel)?!=staged_scripts{return invalid("Staged HaloScript source changed before cache adoption");}
        }
        if let Some(request) = &input.bsp_audio {
            let before = crate::bsp_audio::inspect(&prepared.parent_output, &receipt.parent_output_sha256)?;
            let after = crate::bsp_audio::inspect(&output, &inspected.sha256)?;
            crate::bsp_audio::verify_output(&before, &after, request)?;
            if inspected.mesh.positions != prepared.parent_inspection.mesh.positions || inspected.mesh.indices != prepared.parent_inspection.mesh.indices { return invalid("BSP audio rebuild changed collision geometry"); }
            project::atomic_write(&directory.join("bsp-audio-verification.json"), &serde_json::to_vec_pretty(&serde_json::json!({"source":before,"output":after,"collisionUnchanged":true,"gameplayAccepted":false}))?, false)?;
        }
        for check in ["crc32_mismatched", "is_protected", "stub_count"] {
            recheck_tools(input, &prepared.tools)?;
            let value = invoke(
                &runner,
                &input.invader_info,
                &[
                    "-T".into(),
                    check.into(),
                    output.to_string_lossy().into_owned(),
                ],
                &workspace,
                "verify",
                85,
            )?;
            if !["false", "0"].contains(&value.trim().to_ascii_lowercase().as_str()) {
                return invalid(format!(
                    "Working-tag output {check} verification failed: {value}"
                ));
            }
        }
        if tree_hashes(&prepared.tags, &cancel)? != input_hashes {
            return invalid("Working tags changed during compilation; no source edit was overwritten and the output was not accepted");
        }
        if maps::hash_file(&prepared.parent_output)? != receipt.parent_output_sha256 {
            return invalid("Parent cache changed during the working-tag build");
        }
        if maps::hash_file(&output)? != inspected.sha256 {
            return invalid("Compiled cache changed during validation");
        }
        if !prepared.radio_imports.is_empty()&&crate::native_asset_imports::source_hashes(import_root,&radio_project)?!=prepared.radio_hashes{return invalid("Included mission sound changed during compilation; previous source/output remain protected");}
        preserved_source(project)?;
        if script_hashes(prepared.source_data.as_deref(), &cancel)? != input_scripts {
            return invalid(
                "Native script sources changed during compilation; output not accepted",
            );
        }
        recheck_tools(input, &prepared.tools)?;
        if let Some(request)=&input.encounter_append {
            let changed=prepared.parent_generated_firefight.as_ref().is_none_or(|previous|request.existing_controller.is_none()||previous.operation.encounter_appends().ok()!=request.operation.encounter_appends().ok());
            if changed {
                let edit=input.invader_info.with_file_name(if cfg!(windows){"invader-edit.exe"}else{"invader-edit"});
                let fields=invoke(&runner,&edit,&["-t".into(),tags.to_string_lossy().into_owned(),"-L".into(),format!("{}.scenario",receipt.scenario_path)],&workspace,"encounter-readback",92)?;
                if fields.len()>1024*1024{return invalid("Generated encounter field ownership exceeds the native1MiB review bound");}
                let identity=crate::native_operations::owned_encounter_identity(&fields,&request.operation)?;
                receipt.generated_firefight.as_mut().ok_or_else(||SparkError::Invalid("Generated source provenance disappeared".into()))?.encounter_fields_sha256=Some(identity);
                recheck_tools(input,&prepared.tools)?;
            }
        }
        verify_staged_radio(&tags,&prepared.radio_hashes)?;
        let final_hashes = tree_hashes(&tags, &cancel)?;
        receipt.final_tag_hashes = Some(save_hash_manifest(
            &directory,
            "working-tags-final.json",
            &final_hashes,
        )?);
        if maps::hash_file(&output)?!=inspected.sha256{return invalid("Compiled cache changed after native readback; no output was adopted");}
        Ok((output,inspected.sha256))
    })();
    let record = match result {
        Ok((output,verified_sha256)) => BuildRecord {
            id: job_id.into(), timestamp: chrono::Utc::now().to_rfc3339(), status: "validated".into(), target: input.parent_build.target.clone(),
            sha256: Some(verified_sha256), output: Some(output), project_fingerprint: fingerprint,
            message: if let Some(attachment)=&receipt.attached_script {
                format!("{} reviewed module {} (SHA256 {}) in separate native source; parent source, other modules and original script signatures retained. Native compilation/readback passed, gameplay remains untested.",if receipt.replaced_script.is_some(){"Revised exact reviewed"}else if input.encounter_append.as_ref().is_some_and(|request|request.existing_controller.is_some()){"Revised exact generated"}else{"Added"},attachment.filename,attachment.sha256)
            } else if input.compile_scripts {
                "Reviewed scenario HaloScript and current working tags compiled in separate staging; source/tool identities, original script signatures and native cache checks passed. Game behavior and peers remain untested.".into()
            } else {
                "Current working tags compiled without re-extraction; source identities and native cache checks passed. Existing compiled scripts are retained; edited .hsc files require Compile scripts & build. Gameplay and peers remain untested.".into()
            },
        },
        Err(e) => BuildRecord {
            id: job_id.into(), timestamp: chrono::Utc::now().to_rfc3339(), status: if cancel.load(Ordering::Relaxed) { "cancelled" } else { "failed" }.into(), target: input.parent_build.target.clone(),
            sha256: None, output: None, project_fingerprint: fingerprint, message: e.to_string(),
        },
    };
    receipt.status = record.status.clone();
    receipt.build = Some(record.clone());
    project::atomic_write(
        &directory.join("working-tags-receipt.json"),
        &serde_json::to_vec_pretty(&receipt)?,
        false,
    )?;
    project::atomic_write(
        &directory.join("receipt.json"),
        &serde_json::to_vec_pretty(&record)?,
        false,
    )?;
    runner.emit(
        &record.status,
        &record.message,
        100,
        if record.status == "validated" {
            "success"
        } else {
            "error"
        },
    );
    if record.status=="validated"{storage_lease.finish(true,Some(record.project_fingerprint.clone()))?;}else{drop(storage_lease);}
    Ok(record)
}

/// Explicit native build. Tool files must already have passed the native
/// generation/installation checks; this function never downloads or selects one.
pub fn run_build_from_tags(
    project: &Project,
    input: &WorkingTagsInput,
    jobs_root: &Path,
    job_id: &str,
    cancel: Arc<AtomicBool>,
    on_event: impl Fn(JobEvent) + Send + Sync,
) -> Result<BuildRecord> {
    run_with(
        project,
        input,
        jobs_root,
        job_id,
        cancel,
        on_event,
        |runner, executable, args, cwd, phase, progress| {
            runner.run(executable, args, cwd, phase, progress)
        },
    )
}

pub use run_build_from_tags as run;

fn inventory_identity(hashes:&BTreeMap<String,String>)->Result<String> {
    Ok(crate::hex_bytes(Sha256::digest(serde_json::to_vec(hashes)?)))
}
/// Content identity of the same complete, bounded native tree staged by the
/// compiler. This is application provenance, not a new native tag format.
pub fn source_identity(root:&Path,cancel:&AtomicBool)->Result<String> {
    inventory_identity(&tree_hashes(root,cancel)?)
}

#[cfg(test)]
#[path = "../tests/common/mod.rs"]
mod test_fixture;

#[cfg(test)]
mod tests {
    #[test]
    fn existing_recorded_streams_cannot_be_replaced_by_empty_or_different_bytes() {
        let make = |index, name: &str, hash: Option<&str>| maps::NativeScenarioRecording {
            index, name: name.into(), version: 4, raw_animation_data: 0, control_version: 0, ticks: 100,
            stream_bytes: if hash.is_some() { 80 } else { 0 }, stream_sha256: hash.map(str::to_owned),
        };
        let original = make(0, "stock", Some("original"));
        let source = "; Spark native transport controller v1\n; configuration: {\"recordings\":{\"inbound\":{\"landing\":\"land\"}}}";
        let required = recorded_transport_names(source).unwrap();
        let valid = make(1, "land", Some("new"));
        assert!(verify_recorded_streams(std::slice::from_ref(&original), &[original.clone(), valid.clone()], &required).is_ok());
        assert!(verify_recorded_streams(std::slice::from_ref(&original), &[original.clone(), make(1, "land", None)], &required).is_err());
        assert!(verify_recorded_streams(std::slice::from_ref(&original), &[make(0, "stock", Some("changed")), valid.clone()], &required).is_err());
        assert!(verify_recorded_streams(std::slice::from_ref(&original), &[original.clone(), valid, make(2, "LAND", Some("other"))], &required).is_err());

        let without_controller = Default::default();
        assert!(verify_recorded_streams(&[], &[make(0, "new_clip", Some("capture"))], &without_controller).is_ok());
        assert!(verify_recorded_streams(&[], &[make(0, "new_clip", None)], &without_controller).is_err());
        assert!(verify_recorded_streams(&[], &[make(0, "new_clip", Some("capture")), make(1, "NEW_CLIP", Some("other"))], &without_controller).is_err());
        let mut changed_format = original.clone();
        changed_format.raw_animation_data = 1;
        assert!(verify_recorded_streams(&[original], &[changed_format], &without_controller).is_err());
    }

    #[test]
    fn reviewed_append_pose_revision_keeps_other_groups_and_rejects_unowned_changes(){
        use crate::native_operations::Operation;
        let append=|name:&str,z:f32|->Operation{serde_json::from_value(serde_json::json!({"kind":"appendEncounter","name":name,"actorPath":"actors/pilot","position":[1,2,z],"startActive":false,"count":1,"spacing":0.75})).unwrap()};
        let original=append("spirit_pilot",0.1);let next=append("spirit_pilot",1.25);let other=append("other",2.);
        let mut retained=vec![original.clone(),other.clone()];assert!(retain_encounter_expectation(&mut retained,next.clone()).is_err());
        retain_reviewed_encounter_revision(&mut retained,next.clone(),None).unwrap();assert_eq!(retained[0].encounter_appends().unwrap(),next.encounter_appends().unwrap());assert_eq!(retained[1],other);
        let saved=retained.clone();let mut wrong=append("spirit_pilot",3.);if let Operation::AppendEncounter{actor_path,..}=&mut wrong{*actor_path="actors/other".into();}assert!(retain_reviewed_encounter_revision(&mut retained,wrong,None).is_err());assert_eq!(retained,saved);
        let generated=GeneratedFirefightSource{operation:original.clone(),controller:ScriptAttachmentIdentity{filename:"waves.hsc".into(),sha256:"a".repeat(64)},hud:None,encounter_fields_sha256:None,player_profile:None};let mut protected=vec![original];assert!(retain_reviewed_encounter_revision(&mut protected,next,Some(&generated)).is_err());
        // Restart/parent merging must accept the revised identity consistently.
        let mut restarted=vec![];for value in retained.clone(){retain_encounter_expectation(&mut restarted,value).unwrap();}assert_eq!(retained,restarted);
    }
    #[test]
    fn reviewed_combat_expectations_keep_distinct_targets_and_replace_only_the_same_source_field(){
        use crate::native_operations::Operation;let point=|e,p,x|Operation::EncounterFiringPosition{encounter:e,point:p,encounter_name:format!("encounter_{e}"),position:[x,0.,0.],group:"z".into(),source_sha256:"a".repeat(64)};let mut values=vec![];retain_encounter_expectation(&mut values,point(0,0,1.)).unwrap();retain_encounter_expectation(&mut values,point(0,1,2.)).unwrap();retain_encounter_expectation(&mut values,point(0,0,3.)).unwrap();assert_eq!(values.len(),2);assert_eq!(values[0],point(0,0,3.));let groups=serde_json::from_value(serde_json::json!({"attacking":["z"],"attackingSearch":[],"attackingGuard":[],"defending":[],"defendingSearch":[],"defendingGuard":[]})).unwrap();let op=Operation::EncounterSquadFiringGroups{encounter:0,squad:0,encounter_name:"encounter_0".into(),squad_name:"guards".into(),groups,source_sha256:"a".repeat(64)};retain_encounter_expectation(&mut values,op.clone()).unwrap();assert_eq!(values.len(),3);retain_encounter_expectation(&mut values,op).unwrap();assert_eq!(values.len(),3);assert!(retain_encounter_expectation(&mut values,Operation::BoundingRadius{value:1.}).is_err());let mut invalid=point(0,0,4.);if let Operation::EncounterFiringPosition{source_sha256,..}=&mut invalid{*source_sha256="bad".into();}assert!(retain_encounter_expectation(&mut values,invalid).is_err());
    }

    use super::*;
    fn mission_project(text:&str)->Project {
        let mut project=Project::new("Campaign HUD fixture");
        project.studio=Some(serde_json::from_value(serde_json::json!({"schemaVersion":1,"missions":[{"id":"tech","title":"Technology","objective":"Recover technology","trigger":"manual","encounterName":"","hudObjective":true,"hudText":text}],"shots":[],"playtests":[],"server":{"name":"Private","runtime":"haloCustomEdition","maxPlayers":1,"publicListing":false,"rotation":[],"gameTypes":[]}})).unwrap());project
    }
    #[test]
    fn mission_message_review_refuses_unpreservable_text_and_pins_current_intent() {
        let root=tempfile::tempdir().unwrap();let fields="hud_messages dependency";let tool="a".repeat(64);
        let project=mission_project("Recover the technology.");let plan=prepare_mission_hud_append(&project,root.path(),fields,None,&tool).unwrap().unwrap();
        assert_eq!(plan.original_count,0);assert_eq!(plan.messages[0].name,"gs_mission_obj_1");assert!(root.path().read_dir().unwrap().next().is_none(),"Preparation never writes native source");
        let revised=prepare_mission_hud_append(&mission_project("Return to the hub."),root.path(),fields,None,&tool).unwrap().unwrap();assert_ne!(plan.review.messages_sha256,revised.review.messages_sha256);assert_ne!(plan.review.source_sha256,revised.review.source_sha256);
        for text in ["".to_string(),"100% complete".into(),"bad\nline".into(),"x".repeat(255)]{assert!(prepare_mission_hud_append(&mission_project(&text),root.path(),fields,None,&tool).is_err());}
        assert!(prepare_mission_hud_append(&project,root.path(),fields,None,"bad tool identity").is_err());
        assert!(prepare_mission_hud_append(&project,root.path(),"hud_messages (../outside.hud_message_text) dependency",None,&tool).is_err());
    }
    #[test]
    #[ignore="Requires explicitly configured installed Invader string tool; owned native HMT output only"]
    fn installed_campaign_hud_preserves_original_indices_icons_and_both_message_owners() {
        let tool=PathBuf::from(std::env::var_os("SPARK_NATIVE_INVADER_STRING").expect("Explicit installed string tool"));
        let tool_sha=std::env::var("SPARK_NATIVE_INVADER_STRING_SHA256").expect("Reviewed string-tool identity");assert_eq!(maps::hash_file(&tool).unwrap(),tool_sha);
        let root=tempfile::tempdir().unwrap();let canonical=fs::canonicalize(root.path()).unwrap();let tags=canonical.join("tags");let data=canonical.join("data");fs::create_dir(&tags).unwrap();fs::create_dir(&data).unwrap();
        let write=|name:&str,source:&[u8]|{
            let input=data.join(format!("{name}.hmt"));fs::create_dir_all(input.parent().unwrap()).unwrap();fs::write(&input,source).unwrap();
            let result=std::process::Command::new(&tool).args(["-t",tags.to_str().unwrap(),"-d",data.to_str().unwrap(),"-T","hud_message_text",&name.replace('/',std::path::MAIN_SEPARATOR_STR)]).output().unwrap();assert!(result.status.success(),"{}",String::from_utf8_lossy(&result.stderr));maps::read_hud_source_tag(&tags.join(format!("{name}.hud_message_text"))).unwrap()
        };
        let original=maps::HudSourceTag{sha256:"a".repeat(64),messages:vec![maps::NativeHudMessage{name:"original_prompt".into(),panels:vec![maps::NativeHudPanel::Text("Use ".into()),maps::NativeHudPanel::Button(9),maps::NativeHudPanel::Text(" to deploy.".into())]}]};
        let original_plan=crate::firefight::format_native_hud_append(vec![],Some(&original),&[]).unwrap().unwrap();let original=write("original",&original_plan.source);
        let mut squad=mission_project("Recover the technology.");
        let beat=&mut squad.studio.as_mut().unwrap().missions[0];
        beat.squad_number=Some(2);
        beat.squad_briefing=Some(true);
        beat.hud_objective=None;
        let briefing=prepare_mission_hud_append(&squad,&tags,"hud_messages (original.hud_message_text) dependency",None,&tool_sha).unwrap().unwrap();
        let native=write("squad_briefing",&briefing.source);
        assert_eq!(native.messages,briefing.messages);
        assert_eq!(native.messages[0],original.messages[0]);
        assert_eq!(native.messages[1].name,"sq02_title");
        assert_eq!(native.messages[2].name,"sq02_brief");
        assert_eq!(native.messages[2].panels,vec![maps::NativeHudPanel::Text("Recover technology".into())]);
        let fields="hud_messages (original.hud_message_text) dependency";let mut project=mission_project("Recover the technology.");let plan=prepare_mission_hud_append(&project,&tags,fields,None,&tool_sha).unwrap().unwrap();let mission=write(&plan.review.output_tag_path,&plan.source);assert_eq!(mission.messages,plan.messages);assert_eq!(mission.messages[0],original.messages[0]);
        let mut owner=GeneratedHudSource{tag_path:plan.review.output_tag_path.clone(),tag_sha256:mission.sha256,messages:mission.messages,owned_names:vec!["gs_mission_obj_1".into()]};
        let fields=format!("hud_messages ({}.hud_message_text) dependency",owner.tag_path);project.studio.as_mut().unwrap().missions[0].hud_text=Some("Return with the technology.".into());
        let revision=prepare_mission_hud_append(&project,&tags,&fields,Some(&owner),&tool_sha).unwrap().unwrap();assert_eq!(revision.messages.len(),2);let revised=write(&revision.review.output_tag_path,&revision.source);assert_eq!(revised.messages[0],original.messages[0]);
        owner=GeneratedHudSource{tag_path:revision.review.output_tag_path,tag_sha256:revised.sha256,messages:revised.messages,owned_names:owner.owned_names};
        let ff_message=crate::firefight::NativeRoundHudMessage{name:"gs_ff_ready".into(),text:"Defend the generator.".into()};let fields=format!("hud_messages ({}.hud_message_text) dependency",owner.tag_path);let ff=prepare_native_hud_append(vec![ff_message],&tags,&fields,None,&tool_sha).unwrap().unwrap();let ff_tag=write(&ff.review.output_tag_path,&ff.source);
        let ff_owner=GeneratedHudSource{tag_path:ff.review.output_tag_path,tag_sha256:ff_tag.sha256,messages:ff_tag.messages,owned_names:vec!["gs_ff_ready".into()]};sync_hud_reference(&mut owner,&ff_owner);assert_eq!(owner.owned_names,vec!["gs_mission_obj_1"]);
        let fields=format!("hud_messages ({}.hud_message_text) dependency",owner.tag_path);project.studio.as_mut().unwrap().missions[0].hud_text=Some("Extract safely.".into());let mixed=prepare_mission_hud_append(&project,&tags,&fields,Some(&owner),&tool_sha).unwrap().unwrap();let final_tag=write(&mixed.review.output_tag_path,&mixed.source);
        assert_eq!(final_tag.messages[0],original.messages[0]);assert_eq!(final_tag.messages[1].name,"gs_mission_obj_1");assert_eq!(final_tag.messages[2],ff_owner.messages[2]);
        assert_eq!(maps::read_hud_source_tag(&tags.join("original.hud_message_text")).unwrap().sha256,original.sha256);assert_eq!(maps::hash_file(&tool).unwrap(),tool_sha);
        println!("Native HMT creation/campaign revision/mixed-owner preservation PASS; {} messages. No cache compile or game display acceptance",final_tag.messages.len());
    }
    struct Case {
        _root: tempfile::TempDir,
        jobs: PathBuf,
        project: Project,
        input: WorkingTagsInput,
        bytes: Vec<u8>,
    }
    fn case() -> Case {
        let root = tempfile::tempdir().unwrap();
        let jobs = root.path().join("jobs");
        fs::create_dir(&jobs).unwrap();
        let parent_id = uuid::Uuid::new_v4().to_string();
        let parent = jobs.join(&parent_id);
        fs::create_dir(&parent).unwrap();
        let output = parent.join("output");
        fs::create_dir(&output).unwrap();
        let tags = parent.join("tags");
        fs::create_dir(&tags).unwrap();
        fs::create_dir_all(tags.join("levels/fixture")).unwrap();
        fs::create_dir(tags.join("globals")).unwrap();
        fs::write(tags.join("levels/fixture/fixture.scenario"), vec![0u8; 128]).unwrap();
        fs::write(tags.join("globals/globals.globals"), vec![0u8; 128]).unwrap();
        fs::write(
            tags.join("edited.weapon"),
            b"current authored native tag edit",
        )
        .unwrap();
        let mut bytes = test_fixture::fixture(13);
        bytes[0x40..0x60].fill(0);
        test_fixture::text(&mut bytes, 0x40, "unit structural fixture");
        test_fixture::put_u16(&mut bytes, 0x60, 2); // UI fixture need not contain gameplay collision
        let preserved = root.path().join("preserved.map");
        fs::write(&preserved, &bytes).unwrap();
        let cache = output.join("fixture.map");
        fs::write(&cache, &bytes).unwrap();
        let mut project = Project::new("Working tags regression");
        project.source = Some(project::Source {
            original_path: preserved.clone(),
            preserved_path: preserved.clone(),
            sha256: maps::hash_file(&preserved).unwrap(),
            cache_version: 13,
            engine: "mcc-cea".into(),
            scenario_path: "levels/fixture/fixture".into(),
            archive: None,
            resource_directory: None,
            resource_sha256: BTreeMap::new(),
            audio_resources: None,
        });
        let record = BuildRecord {
            id: parent_id,
            timestamp: chrono::Utc::now().to_rfc3339(),
            status: "validated".into(),
            target: "mcc-cea".into(),
            output: Some(cache),
            sha256: Some(maps::hash_file(&preserved).unwrap()),
            message: "Synthetic unit receipt; not gameplay proof".into(),
            project_fingerprint: project.fingerprint().unwrap(),
        };
        project.builds.push(record.clone());
        fs::write(
            parent.join("receipt.json"),
            serde_json::to_vec(&record).unwrap(),
        )
        .unwrap();
        let tool = root.path().join("tool.exe");
        let info = root.path().join("invader-info.exe");
        fs::write(&tool, b"test identity only; never executed").unwrap();
        fs::write(&info, b"test verifier identity only; never executed").unwrap();
        fs::write(parent.join("conversion-manifest.json"), serde_json::to_vec(&serde_json::json!({"schemaVersion":1,"compilerSha256":maps::hash_file(&tool).unwrap(),"sourceSha256":project.source.as_ref().unwrap().sha256,"sourcePreserved":true})).unwrap()).unwrap();
        let input = WorkingTagsInput {
            mission_hud:None,
            hud_readback_targets:vec![],
            scenario_squad_readback:None,
            encounter_append:None,
            script_attachment:None,
            expected_encounter:None,
            compile_scripts:false,
            expected_tag_identity:None,
            bsp_audio: None,
            parent_build: record,
            tags_directory: tags,
            scenario_path: "levels/fixture/fixture".into(),
            scenario_type: 2,
            tool,
            invader_info: info,
        };
        Case {
            _root: root,
            jobs,
            project,
            input,
            bytes,
        }
    }
    fn fake_compile(case: &Case, args: &[String], cwd: &Path, phase: &str) -> Result<String> {
        if phase == "scenario" {
            assert_eq!(args[6], "build-cache-file");
            assert_eq!(args[7], "levels\\fixture\\fixture");
            assert_eq!(
                fs::read(cwd.join("tags/edited.weapon"))?,
                b"current authored native tag edit"
            );
            fs::write(cwd.join("maps/fixture.map"), &case.bytes)?;
            Ok("successfully built cache file.\n".into())
        } else {
            assert_eq!(phase, "verify");
            Ok("0\n".into())
        }
    }
    #[test]
    fn changed_reviewed_native_tree_never_reaches_the_compiler() {
        let mut c=case();c.input.expected_tag_identity=Some(source_identity(&c.input.tags_directory,&AtomicBool::new(false)).unwrap());
        fs::write(c.input.tags_directory.join("edited.weapon"),b"different source after review").unwrap();
        let id=uuid::Uuid::new_v4().to_string();
        let record=run_with(&c.project,&c.input,&c.jobs,&id,Arc::new(AtomicBool::new(false)),|_|{},|_,_,_,_,_,_|panic!("changed reviewed source ran a compiler")).unwrap();
        // Post-staging refusals produce a durable failed job, just like the
        // other build failures. They must never publish an output or success.
        assert_eq!(record.status,"failed");
        assert!(record.output.is_none());
        assert!(record.sha256.is_none());
        assert!(record.message.contains("reviewed edit plan"));
        let receipt:WorkingTagsReceipt=serde_json::from_slice(&fs::read(c.jobs.join(&id).join("working-tags-receipt.json")).unwrap()).unwrap();
        assert_eq!(receipt.status,"failed");
        assert_eq!(receipt.reviewed_tag_identity,c.input.expected_tag_identity);
        assert_eq!(fs::read(c.input.tags_directory.join("edited.weapon")).unwrap(),b"different source after review");
    }
    #[test]
    fn stale_bsp_audio_request_is_refused_before_staging_or_tool_execution() {
        let mut c=case();let id=uuid::Uuid::new_v4().to_string();
        c.input.bsp_audio=Some(crate::bsp_audio::Request{parent_build_id:"other-parent".into(),source_sha256:"a".repeat(64),bsp_index:0,bsp_tag:"levels/fixture/fixture.scenario_structure_bsp".into(),bsp_tag_sha256:"b".repeat(64),changes:vec![]});
        let result=run_with(&c.project,&c.input,&c.jobs,&id,Arc::new(AtomicBool::new(false)),|_|{},|_,_,_,_,_,_|panic!("stale audio request ran a tool"));
        assert!(result.is_err());assert!(!c.jobs.join(&id).exists());
    }
    #[test]
    fn staged_working_edits_survive_without_source_extraction_and_chain_provenance() {
        let mut c = case();
        let before = tree_hashes(&c.input.tags_directory, &AtomicBool::new(false)).unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let record = run_with(
            &c.project,
            &c.input,
            &c.jobs,
            &id,
            Arc::new(AtomicBool::new(false)),
            |_| {},
            |_, _, args, cwd, phase, _| fake_compile(&c, args, cwd, phase),
        )
        .unwrap();
        assert_eq!(record.status, "validated");
        assert_eq!(record.target, "mcc-cea");
        assert_ne!(record.output, c.input.parent_build.output);
        assert_eq!(
            tree_hashes(&c.input.tags_directory, &AtomicBool::new(false)).unwrap(),
            before
        );
        let receipt: WorkingTagsReceipt =
            read_receipt(&c.jobs.join(&id).join("working-tags-receipt.json")).unwrap();
        let input: BTreeMap<String, String> = read_receipt(
            &c.jobs
                .join(&id)
                .join(&receipt.input_tag_hashes.as_ref().unwrap().relative_path),
        )
        .unwrap();
        let final_tags: BTreeMap<String, String> = read_receipt(
            &c.jobs
                .join(&id)
                .join(&receipt.final_tag_hashes.as_ref().unwrap().relative_path),
        )
        .unwrap();
        assert_eq!(input, before);
        assert_eq!(final_tags, before);
        assert_eq!(receipt.workspace, c.jobs.join(&id).canonicalize().unwrap());
        assert_eq!(receipt.tags_directory, receipt.workspace.join("tags"));
        assert_eq!(receipt.parent_build_id, c.input.parent_build.id);
        assert_eq!(receipt.scenario_type, 2);
        c.project.builds.push(record.clone());
        c.input.parent_build = record;
        c.input.tags_directory = receipt.tags_directory;
        let next = uuid::Uuid::new_v4().to_string();
        assert!(
            prepare(&c.project, &c.input, &c.jobs, &next).is_ok(),
            "A derived working-tag job is a valid next native editing parent"
        );
        fs::write(
            c.jobs
                .join(&id)
                .join(&receipt.input_tag_hashes.as_ref().unwrap().relative_path),
            b"tampered inventory",
        )
        .unwrap();
        assert!(prepare(&c.project, &c.input, &c.jobs, &next).is_err());
    }
    #[test]
    fn native_tool_arguments_use_backslashes_without_weakening_path_validation() {
        let args = native_arguments("levels/fixture/fixture").unwrap();
        assert_eq!(args[7], "levels\\fixture\\fixture");
        assert!(!args[7].contains('/'));
        for invalid in [
            "../outside",
            "levels//fixture",
            "C:/installed/game",
            "levels/fixture.SCENARIO",
        ] {
            assert!(native_arguments(invalid).is_err());
        }
    }
    #[test]
    fn additions_or_changes_during_compile_fail_without_overwriting_source() {
        for addition in [false, true] {
            let c = case();
            let id = uuid::Uuid::new_v4().to_string();
            let record = run_with(
                &c.project,
                &c.input,
                &c.jobs,
                &id,
                Arc::new(AtomicBool::new(false)),
                |_| {},
                |_, _, args, cwd, phase, _| {
                    let result = fake_compile(&c, args, cwd, phase)?;
                    if phase == "scenario" {
                        fs::write(
                            c.input.tags_directory.join(if addition {
                                "new.weapon"
                            } else {
                                "edited.weapon"
                            }),
                            b"new concurrent author edit",
                        )?;
                    }
                    Ok(result)
                },
            )
            .unwrap();
            assert_eq!(record.status, "failed");
            assert!(record.output.is_none());
            assert!(record
                .message
                .contains("Working tags changed during compilation"));
            assert_eq!(
                fs::read(c.input.tags_directory.join(if addition {
                    "new.weapon"
                } else {
                    "edited.weapon"
                }))
                .unwrap(),
                b"new concurrent author edit"
            );
        }
    }
    #[test]
    fn source_changes_after_staging_are_detected_before_any_compiler_runs() {
        let c = case();
        let id = uuid::Uuid::new_v4().to_string();
        let changed = AtomicBool::new(false);
        let record = run_with(
            &c.project,
            &c.input,
            &c.jobs,
            &id,
            Arc::new(AtomicBool::new(false)),
            |event| {
                if event.phase == "tag-staging"
                    && event.progress == 35
                    && !changed.swap(true, Ordering::Relaxed)
                {
                    fs::write(
                        c.input.tags_directory.join("edited.weapon"),
                        b"saved while staging",
                    )
                    .unwrap();
                }
            },
            |_, _, _, _, _, _| panic!("Source conflict must stop before native execution"),
        )
        .unwrap();
        assert_eq!(record.status, "failed");
        assert!(record.message.contains("changed during staging"));
        assert_eq!(
            fs::read(c.input.tags_directory.join("edited.weapon")).unwrap(),
            b"saved while staging"
        );
    }
    #[test]
    fn campaign_metadata_keeps_immutable_parent_but_never_admits_changed_assets_or_tag_only_builds() {
        let mut c=case();let parent=c.jobs.join(&c.input.parent_build.id);
        project::save_project(&parent.join("project.gsproject"),&c.project).unwrap();
        let old_fp=c.project.fingerprint().unwrap();c.project.studio=mission_project("Reach the pad.").studio;
        assert_eq!(c.project.fingerprint().unwrap(),old_fp,"Studio drafts are authoring, not applied native input");
        c.project.firefight=Some(crate::firefight::default_config());
        assert_ne!(c.project.fingerprint().unwrap(),old_fp);
        let snapshot=source_parent_project(&c.project,&c.input.parent_build,&c.jobs).unwrap();assert_eq!(snapshot.fingerprint().unwrap(),old_fp);assert!(snapshot.studio.is_none());
        assert!(prepare(&c.project,&c.input,&c.jobs,&uuid::Uuid::new_v4().to_string()).err().unwrap().to_string().contains("explicitly compile scripts"));
        let studio=c.project.studio.as_mut().unwrap();studio.shots.push(serde_json::from_value(serde_json::json!({"id":"camera","name":"Intro","durationMs":1000,"cameraPosition":[0.,0.,2.],"lookAt":[1.,0.,2.],"fov":70.,"subtitle":""})).unwrap());studio.engine_machinima=Some(crate::creative::EngineMachinima{enabled:true,playback:"sequence".into(),camera_id:None,take_id:None,auto_start:false});
        assert!(source_parent_project(&c.project,&c.input.parent_build,&c.jobs).unwrap_err().to_string().contains("Native recording inputs changed"));c.project.studio=mission_project("Reach the pad.").studio;
        c.project.title="Changed source identity".into();assert!(source_parent_project(&c.project,&c.input.parent_build,&c.jobs).unwrap_err().to_string().contains("other source inputs changed"));
        assert_eq!(project::load_project(&parent.join("project.gsproject")).unwrap().fingerprint().unwrap(),old_fp);
    }
    #[test]
    fn recovered_radio_admits_only_paired_sound_deltas_and_preserves_parent_inputs(){
        let mut c=case();let parent=c.jobs.join(&c.input.parent_build.id);project::save_project(&parent.join("project.gsproject"),&c.project).unwrap();
        let id=uuid::Uuid::new_v4().to_string();let binding=crate::native_asset_imports::Binding{id:id.clone(),source_project_id:uuid::Uuid::new_v4().to_string(),source_sha256:"a".repeat(64),tag_id:42,tag_class:"snd!".into(),tag_path:"sound/radio".into(),native_path:format!("gs_assets_{}/sound/radio",id.replace('-',"")),receipt_sha256:"b".repeat(64),file_count:1};
        c.project.studio=mission_project("Hear the briefing.").studio;c.project.studio.as_mut().unwrap().missions[0].sound_cue=Some(crate::creative::MissionSoundCue{stop_with_scene:None,import_id:binding.id.clone(),sound_path:binding.native_path.clone(),phase:"start".into(),gain:0.75,delay_ms:0,caption:"Briefing.".into()});c.project.native_asset_imports.push(binding.clone());
        let original=source_parent_project(&c.project,&c.input.parent_build,&c.jobs).unwrap();assert!(original.native_asset_imports.is_empty());assert_eq!(mission_radio_import_delta(&original,&c.project).unwrap(),vec![binding.clone()]);
        let mut wrong=c.project.clone();wrong.native_asset_imports[0].tag_class="weap".into();assert!(source_parent_project(&wrong,&c.input.parent_build,&c.jobs).is_err());wrong=c.project.clone();wrong.studio.as_mut().unwrap().missions[0].sound_cue=None;assert!(source_parent_project(&wrong,&c.input.parent_build,&c.jobs).is_err());
        let mut prior=c.project.clone();prior.native_asset_imports[0].receipt_sha256="c".repeat(64);assert!(mission_radio_import_delta(&prior,&c.project).is_err());assert!(mission_radio_import_delta(&c.project,&original).unwrap().is_empty());
        assert!(prepare(&c.project,&c.input,&c.jobs,&uuid::Uuid::new_v4().to_string()).err().unwrap().to_string().contains("compiled solo"));
        // Rehearsal edits are metadata; native emitter inputs still require the
        // established geometry/source build and cannot enter this exception.
        let buses=["ambience","music","effects","dialogue"].map(|key|(key.into(),crate::audio_preview::Bus{gain:1.,muted:false,solo:false})).into_iter().collect();
        c.project.audio_preview=Some(crate::audio_preview::SoundScene{schema_version:1,master:0.5,muted:false,max_voices:24,buses,emitters:vec![]});source_parent_project(&c.project,&c.input.parent_build,&c.jobs).unwrap();
        let emitter:crate::audio_preview::Emitter=serde_json::from_value(serde_json::json!({"id":uuid::Uuid::new_v4().to_string(),"name":"Original loop","tagId":42,"sourceProjectId":binding.source_project_id,"sourceSha256":binding.source_sha256,"pitchRange":0,"permutation":0,"event":"ambient","bus":"ambience","position":[0,0,0],"gain":1,"pitch":1,"loop":true,"enabled":true,"minDistance":1,"maxDistance":30,"rolloff":1,"priority":1,"cooldownMs":0,"spatial":true,"loopingSource":{"tagId":42,"track":0},"nativePlacement":true})).unwrap();c.project.audio_preview.as_mut().unwrap().emitters.push(emitter);assert!(source_parent_project(&c.project,&c.input.parent_build,&c.jobs).unwrap_err().to_string().contains("Native sound placements changed"));
        let staged=c._root.path().join("radio-staging");fs::create_dir(&staged).unwrap();fs::write(staged.join("radio.sound"),b"reviewed native sound").unwrap();let hashes=BTreeMap::from([("radio.sound".into(),maps::hash_file(&staged.join("radio.sound")).unwrap())]);verify_staged_radio(&staged,&hashes).unwrap();fs::write(staged.join("radio.sound"),b"unexpected compiler edit").unwrap();assert!(verify_staged_radio(&staged,&hashes).is_err());
        assert!(project::load_project(&parent.join("project.gsproject")).unwrap().native_asset_imports.is_empty());
    }

    #[test]
    fn parent_job_hsc_sources_are_preserved_but_geometry_data_is_not_recopied() {
        let c = case();
        let parent = c.jobs.join(&c.input.parent_build.id);
        let data = parent.join("data");
        fs::create_dir_all(data.join("levels/fixture/scripts")).unwrap();
        fs::write(
            data.join("global_scripts.hsc"),
            b"(global short qa_counter 0)",
        )
        .unwrap();
        fs::write(
            data.join("levels/fixture/scripts/mission.hsc"),
            b"(script dormant qa_mission (sleep 1))",
        )
        .unwrap();
        fs::write(
            data.join("geometry.jms"),
            b"source geometry is not needed for cache build",
        )
        .unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let record = run_with(
            &c.project,
            &c.input,
            &c.jobs,
            &id,
            Arc::new(AtomicBool::new(false)),
            |_| {},
            |_, _, args, cwd, phase, _| {
                if phase == "scenario" {
                    assert_eq!(
                        fs::read(cwd.join("data/global_scripts.hsc"))?,
                        b"(global short qa_counter 0)"
                    );
                    assert!(cwd
                        .join("data/levels/fixture/scripts/mission.hsc")
                        .is_file());
                    assert!(!cwd.join("data/geometry.jms").exists());
                }
                fake_compile(&c, args, cwd, phase)
            },
        )
        .unwrap();
        assert_eq!(record.status, "validated");
        let receipt: WorkingTagsReceipt =
            read_receipt(&c.jobs.join(&id).join("working-tags-receipt.json")).unwrap();
        assert_eq!(receipt.input_script_hashes.unwrap().file_count, 2);
    }
    #[test]
    fn concurrent_hsc_changes_reject_output_without_restoring_old_source() {
        let c = case();
        let data = c.jobs.join(&c.input.parent_build.id).join("data");
        fs::create_dir(&data).unwrap();
        let script = data.join("global_scripts.hsc");
        fs::write(&script, b"(global short qa_counter 0)").unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let record = run_with(
            &c.project,
            &c.input,
            &c.jobs,
            &id,
            Arc::new(AtomicBool::new(false)),
            |_| {},
            |_, _, args, cwd, phase, _| {
                let result = fake_compile(&c, args, cwd, phase)?;
                if phase == "scenario" {
                    fs::write(&script, b"(global short qa_counter 1)")?;
                }
                Ok(result)
            },
        )
        .unwrap();
        assert_eq!(record.status, "failed");
        assert!(record.message.contains("script sources changed"));
        assert_eq!(fs::read(script).unwrap(), b"(global short qa_counter 1)");
    }
    #[test]
    fn changed_tool_identity_during_native_phase_invalidates_the_output() {
        let c = case();
        let id = uuid::Uuid::new_v4().to_string();
        let record = run_with(
            &c.project,
            &c.input,
            &c.jobs,
            &id,
            Arc::new(AtomicBool::new(false)),
            |_| {},
            |_, _, args, cwd, phase, _| {
                let result = fake_compile(&c, args, cwd, phase)?;
                if phase == "scenario" {
                    fs::write(&c.input.tool, b"tool changed while building")?;
                }
                Ok(result)
            },
        )
        .unwrap();
        assert_eq!(record.status, "failed");
        assert!(record.output.is_none());
        assert!(record.message.contains("tool executable changed"));
    }
    #[test]
    fn wrong_scenario_type_or_failed_crc_never_produces_a_validated_receipt() {
        for wrong_type in [false, true] {
            let mut c = case();
            if wrong_type {
                test_fixture::put_u16(&mut c.bytes, 0x60, 1);
            }
            let id = uuid::Uuid::new_v4().to_string();
            let record = run_with(
                &c.project,
                &c.input,
                &c.jobs,
                &id,
                Arc::new(AtomicBool::new(false)),
                |_| {},
                |_, _, args, cwd, phase, _| {
                    if !wrong_type && phase == "verify" && args[1] == "crc32_mismatched" {
                        Ok("true".into())
                    } else {
                        fake_compile(&c, args, cwd, phase)
                    }
                },
            )
            .unwrap();
            assert_eq!(record.status, "failed");
            assert!(record.sha256.is_none());
        }
    }
    #[test]
    fn stale_project_parent_or_external_sdk_tags_are_refused_before_tools() {
        let mut c = case();
        let id = uuid::Uuid::new_v4().to_string();
        c.input.parent_build.project_fingerprint = "stale".into();
        assert!(prepare(&c.project, &c.input, &c.jobs, &id).is_err());
        c.input.parent_build = c.project.builds[0].clone();
        c.input.tags_directory = c._root.path().to_path_buf();
        assert!(prepare(&c.project, &c.input, &c.jobs, &id).is_err());
    }
    #[test]
    fn native_compiler_receipt_and_parent_cache_hash_cannot_be_replaced_by_labels() {
        let c = case();
        let id = uuid::Uuid::new_v4().to_string();
        fs::write(
            c.jobs
                .join(&c.input.parent_build.id)
                .join("conversion-manifest.json"),
            br#"{"schemaVersion":1,"compilerSha256":"wrong","sourcePreserved":true}"#,
        )
        .unwrap();
        assert!(prepare(&c.project, &c.input, &c.jobs, &id).is_err());
        assert!(prepare(&c.project, &c.input, &c.jobs, &c.input.parent_build.id).is_err());
    }
    #[test]
    fn cancellation_and_existing_output_jobs_never_launch_or_replace_anything() {
        let c = case();
        let id = uuid::Uuid::new_v4().to_string();
        assert!(run_with(
            &c.project,
            &c.input,
            &c.jobs,
            &id,
            Arc::new(AtomicBool::new(true)),
            |_| {},
            |_, _, _, _, _, _| panic!("No tool may run")
        )
        .is_err());
        assert!(!c.jobs.join(&id).exists());
        fs::create_dir(c.jobs.join(&id)).unwrap();
        fs::write(c.jobs.join(&id).join("keep"), b"known-good").unwrap();
        assert!(run_with(
            &c.project,
            &c.input,
            &c.jobs,
            &id,
            Arc::new(AtomicBool::new(false)),
            |_| {},
            |_, _, _, _, _, _| panic!("No tool may run")
        )
        .is_err());
        assert_eq!(
            fs::read(c.jobs.join(&id).join("keep")).unwrap(),
            b"known-good"
        );
    }
}
