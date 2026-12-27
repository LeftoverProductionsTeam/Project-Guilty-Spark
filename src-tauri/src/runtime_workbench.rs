//! Native orchestration for the runtime dock. Reports are not execution permits.
//! Every launch consumes a short-lived, window-bound native plan and rechecks it.
use super::*;
use spark_core as core;
use spark_core::{
    community_servers as servers, mcc_content_probe as content, runtime_adapters as adapters,
};
use std::process::{Child, Command};
use sha2::Digest;
const WORKING_TAG_SNAPSHOT_REASON:&str="before-build";
#[path = "runtime_rebuild.rs"]
pub(super) mod rebuild;

#[derive(Default)]
pub(super) struct WorkbenchState {
    listing: Option<servers::CommunityListing>,
    listing_gate: servers::ListingRefreshGate,
    fetching: bool,
    fetch_error: Option<String>,
    plans: HashMap<String, PendingTool>,
    joins: HashMap<String, PendingJoin>,
    processes: Vec<ToolProcess>,
    rebuilds: HashMap<String, Arc<rebuild::Session>>,
}

struct PendingJoin {
    owner: String,
    runtime_id: runtime::RuntimeId,
    registration_id: String,
    server_id: String,
    executable_sha256: String,
    content_identity: String,
    data_root: PathBuf,
    expires_at_unix: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct JoinPreview {
    #[serde(flatten)]
    assessment: servers::JoinAssessment,
    preflight_id: Option<String>,
    executable_sha256: String,
    data_root: Option<PathBuf>,
    expires_at_unix: u64,
}

struct PendingTool {
    view: ToolLaunchPlan,
    owner: String,
    fingerprint: String,
    scenario_sha256: String,
    startup_script: Option<String>,
    created: Instant,
}

#[derive(Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct ToolResource {
    relative_path: String,
    sha256: String,
    bytes: u64,
    #[serde(skip)]
    source: PathBuf,
}

// Sapien's renderer loads these marker tags outside the scenario graph.
const SAPIEN_EDITOR_TAGS: &[&str] = &[
    "ui/editor/markers/fire/fire.gbxmodel",
    "ui/editor/markers/fire/fire.placeholder",
    "ui/editor/markers/move/move.gbxmodel",
    "ui/editor/markers/move/move.placeholder",
    "ui/editor/markers/normal/normal.gbxmodel",
    "ui/editor/markers/normal/normal.placeholder",
    "ui/editor/markers/normal/bitmaps/marker color.bitmap",
    "ui/editor/markers/normal/shaders/cyan.shader_model",
    "ui/editor/markers/normal/shaders/magenta.shader_model",
    "ui/editor/markers/normal/shaders/selection ball.shader_model",
    "ui/editor/markers/normal/shaders/x.shader_model",
    "ui/editor/markers/normal/shaders/y.shader_model",
    "ui/editor/markers/normal/shaders/yellow.shader_model",
    "ui/editor/markers/normal/shaders/z.shader_model",
];

fn sapien_sdk_tags(action: &str, settings: &Settings, kit: &Path) -> Option<PathBuf> {
    (action == "editLevel").then(|| {
        settings.hek_tags_directory.clone().unwrap_or_else(|| kit.join("tags"))
    })
}

fn tool_resources(kit: &Path, workspace: &Path, editor_tags: Option<&Path>) -> Reply<Vec<ToolResource>> {
    let mut files = vec!["shaders/fx.bin", "shaders/psh.bin", "shaders/vsh.bin"];
    // Use the publisher's Steam tool identity, resolved relative to cwd.
    let app_id = kit.join("steam_appid.txt");
    core::reject_links(&app_id).map_err(error)?;
    if app_id.try_exists().map_err(error)? {
        let bytes = bounded_read(&app_id, 64)?;
        if std::str::from_utf8(&bytes).map_err(error)?.trim() != "1532190" {
            return Err("The selected H1A kit has an unexpected Steam tool identity. Verify its official installation.".into());
        }
        files.push("steam_appid.txt");
    }
    let mut paths: Vec<(String, PathBuf)> = files.into_iter()
        .map(|name| (name.into(), kit.join(name))).collect();
    if let Some(sdk) = editor_tags {
        for name in SAPIEN_EDITOR_TAGS {
            let relative = format!("tags/{name}");
            let working = workspace.join(&relative);
            core::reject_links(&working).map_err(error)?;
            let source = if working.try_exists().map_err(error)? { working } else { sdk.join(name) };
            paths.push((relative, source));
        }
    }
    paths.into_iter().map(|(relative_path, source)| {
        core::reject_links(&source).map_err(error)?;
        let metadata = fs::metadata(&source).map_err(|cause| {
            format!("H1A resource {relative_path} could not be read. Verify the selected H1A kit and SDK tags. {cause}")
        })?;
        if !metadata.is_file() || !(1..=16 * 1024 * 1024).contains(&metadata.len()) {
            return Err(format!("H1A resource {relative_path} is not a regular file within 16 MiB."));
        }
        if relative_path.starts_with("tags/") {
            use std::io::Read;
            let mut header = [0u8; 64];
            fs::File::open(&source).and_then(|mut file| file.read_exact(&mut header)).map_err(error)?;
            let class = std::str::from_utf8(&header[36..40]).map_err(error)?;
            let expected = Path::new(&relative_path).extension().and_then(|part| part.to_str());
            if &header[60..64] != b"blam" || core::tag_exchange::extension(class).ok() != expected {
                return Err(format!("Sapien resource {relative_path} has the wrong native tag class."));
            }
        }
        Ok(ToolResource { relative_path, sha256: maps::hash_file(&source).map_err(error)?, bytes: metadata.len(), source })
    }).collect()
}

fn stage_tool_resources(kit: &Path, workspace: &Path, editor_tags: Option<&Path>, pins: &[ToolResource]) -> Reply<()> {
    // Recheck the whole reviewed set before writing a missing resource.
    if tool_resources(kit, workspace, editor_tags)? != pins {
        return Err("H1A resources changed after launch review. Prepare a fresh launch.".into());
    }
    for pin in pins {
        let target = workspace.join(&pin.relative_path);
        core::reject_links(&target).map_err(error)?;
        if target.try_exists().map_err(error)? && (!target.is_file() || maps::hash_file(&target).map_err(error)? != pin.sha256) {
            return Err(format!("The working copy of {} differs from the launch review.", pin.relative_path));
        }
    }
    for pin in pins {
        let target = workspace.join(&pin.relative_path);
        if !target.try_exists().map_err(error)? {
            use std::io::Write;
            let bytes = bounded_read(&pin.source, 16 * 1024 * 1024)?;
            if bytes.len() as u64 != pin.bytes || core::hex_bytes(sha2::Sha256::digest(&bytes)) != pin.sha256 {
                return Err(format!("H1A resource {} changed during staging.", pin.relative_path));
            }
            let parent = target.parent().ok_or("Tool resource has no parent")?;
            fs::create_dir_all(parent).map_err(error)?;
            core::reject_links(&target).map_err(error)?;
            let mut temporary = tempfile::NamedTempFile::new_in(parent).map_err(error)?;
            temporary.write_all(&bytes).map_err(error)?;
            temporary.as_file().sync_all().map_err(error)?;
            temporary.persist_noclobber(&target).map_err(error)?;
        }
        if maps::hash_file(&target).map_err(error)? != pin.sha256 {
            return Err(format!("Staged resource {} did not match its reviewed hash.", pin.relative_path));
        }
    }
    Ok(())
}

struct ToolProcess {
    child: Child,
    view: ToolProcessView,
    owner:String,
}
impl Drop for ToolProcess {
    fn drop(&mut self) {
        // Stop the owned Standalone preview. External editors retain their
        // independent lifetime and editable source ownership.
        #[cfg(windows)]
        if self.view.action_id == "testScene"&&self.child.try_wait().ok().flatten().is_none(){let _=self.child.kill();let _=self.child.wait();}
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ToolProcessView {
    id: String,
    action_id: String,
    project_id: String,
    process_id: u32,
    status: String,
    exit_code: Option<i32>,
    detail: String,
    executable: PathBuf,
    executable_sha256: String,
    tags_directory: PathBuf,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ToolLaunchPlan {
    id: String,
    runtime_id: runtime::RuntimeId,
    action_id: String,
    project_id: String,
    build_id: String,
    executable: PathBuf,
    executable_sha256: String,
    executable_architecture: String,
    working_directory: PathBuf,
    tags_directory: PathBuf,
    scenario_file: PathBuf,
    arguments: Vec<String>,
    startup_script: Option<String>,
    resources: Vec<ToolResource>,
    expires_at_unix: u64,
    detail: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct WorkbenchReport {
    report: adapters::RuntimeCapabilityReport,
    profiles: Vec<adapters::RuntimeAdapterProfile>,
    actions: Vec<adapters::RuntimeDockAction>,
    source_issue: Option<String>,
    tools_issue: Option<String>,
    processes: Vec<ToolProcessView>,
    working_build: Option<BuildRecord>,
    working_source: Option<WorkingSource>,
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct WorkingSource { target:String, build_id:String, tags_directory:PathBuf, authoring_pending:bool, source_project_fingerprint:String, project_fingerprint:String }

#[derive(Clone)]
struct SourceContext {
    source_project: Project,
    generated_firefight:Option<core::working_tags::GeneratedFirefightSource>,
    generated_mission_hud:Option<core::working_tags::GeneratedHudSource>,
    authoring_pending: bool,
    build: BuildRecord,
    workspace: PathBuf,
    tags: PathBuf,
    scenario: PathBuf,
    scenario_path: String,
    scenario_sha256: String,
}

fn now() -> u64 {
    chrono::Utc::now().timestamp().max(0) as u64
}

pub(super) fn community_data_environment(
    command: &mut Command,
    id: runtime::RuntimeId,
    data_root: &Path,
) {
    command.env("HALO_DATA_ROOT", data_root);
    if id == runtime::RuntimeId::OpenCe {
        command.env("HALO_CUSTOM_MAPS_ROOT", data_root.join("custom_maps"));
    }
}

pub(super) fn release_window(state: &AppState, label: &str) {
    if let Ok(mut workbench) = state.runtime_workbench.lock() {
        if let Some(session) = workbench.rebuilds.remove(label) { session.stop(); }
        workbench.plans.retain(|_, p| p.owner != label);
        workbench.joins.retain(|_, p| p.owner != label);
        workbench.processes.retain(|p|p.owner!=label||p.view.action_id!="testScene");
    }
}

fn canonical_directory(path: &Path) -> Reply<PathBuf> {
    core::reject_links(path).map_err(error)?;
    if !path.is_dir() {
        return Err("Required working directory is missing".into());
    }
    fs::canonicalize(path).map_err(error)
}

fn owned_child(root: &Path, candidate: &Path) -> Reply<PathBuf> {
    let root = canonical_directory(root)?;
    core::reject_links(candidate).map_err(error)?;
    let candidate = fs::canonicalize(candidate).map_err(error)?;
    if !candidate.starts_with(&root) || candidate == root {
        return Err("Editable source must stay inside its own build job".into());
    }
    Ok(candidate)
}

fn source_scenario_type(state:&AppState,project:&Project)->Reply<u16> {
    if let Some(document)=&project.quick_forge {Ok(core::quickforge::native_scenario_type(document))}
    else{Ok(inspect(state,project)?.header.scenario_type)}
}

// Source edition is selected explicitly by the project, not a hosting profile.
fn working_target(project:&Project)->Reply<&'static str> {
    let Some(id)=&project.active_build_target else{return Ok("mcc-cea");};
    let target=project.build_targets.iter().find(|target|&target.id==id).ok_or("Selected native build target is missing")?;
    match target.runtime_id {
        runtime::RuntimeId::MccSteam=>Ok("mcc-cea"),
        runtime::RuntimeId::HaloCustomEdition|runtime::RuntimeId::ChupathingyCe=>{
            // Reuse the current CE builder/profile review, including OpenSauce
            // refusal and explicit CE-compatible source confirmation.
            forge_build::tools_for_target(project,Default::default()).map_err(error)?;
            Ok("gbx-custom")
        },
        _=>Err("Choose an explicit supported CE/Chupathingy or MCC source build target. Hosting/runtime selection does not convert native source.".into()),
    }
}
fn working_source_context(state:&AppState,project:&Project,build:BuildRecord)->Reply<SourceContext> {
    if build.target!=working_target(project)?{return Err("Native parent and selected source build target differ; rebuild/review that source before editing".into());}
    if build.target=="mcc-cea"{return source_context_for_build(state,project,build);}
    let job=state.root.join("jobs").join(&build.id);
    if !job.join("quickforge-receipt.json").is_file()&&!job.join("working-tags-receipt.json").is_file(){
        let receipt:serde_json::Value=serde_json::from_slice(&bounded_read(&job.join("conversion-manifest.json"),4*1024*1024)?).map_err(error)?;
        let source=project.source.as_ref().ok_or("CE native source original is missing")?;
        let tool=build::tool_path(&editing_tools(state,project)?,"invader-build").ok_or("CE compiler is missing")?;
        core::build::verify_native_source_provenance(&receipt,"gbx-custom",&source.sha256,&maps::hash_file(&tool).map_err(error)?).map_err(error)?;
        if receipt.get("inputTagsSha256").and_then(|v|v.as_str())!=Some(maps::hash_file(&job.join("input-tags.json")).map_err(error)?.as_str()){return Err("CE native source manifest changed after compilation".into());}
    }
    let output=build.output.as_ref().ok_or("Validated CE output is missing")?;
    let header=maps::inspect_header(output).map_err(error)?;
    if header.version!=609||header.extended{return Err("This native source route requires a standard CE609 parent cache, not MCC, Xbox or extended content".into());}
    owned_source_context(state,project,build)
}
// Editing an installed runtime's loose tags requires a current build of the
// explicitly selected source target. Never revive a previous revision here.
pub(super) fn current_editor_source(state: &AppState, project: &Project) -> Reply<(BuildRecord, PathBuf)> {
    let build = current_build_matching(state, project, Some(working_target(project)?))?;
    let context = working_source_context(state, project, build)?;
    if context.authoring_pending {
        return Err("Build the current saved source before opening an external editor".into());
    }
    Ok((context.build, context.tags))
}

fn source_context(state: &AppState, project: &Project) -> Reply<SourceContext> {
    let target=working_target(project)?;
    match current_build_matching(state, project, Some(target)) {
        Ok(build) => working_source_context(state, project, build),
        Err(current_issue) => {
            // Source access for an explicit controller rebuild only. The old
            // cache never becomes a current compiled/playable revision.
            // Never skip a missing/changed latest source to silently revive an
            // older native tree that could discard later external tag edits.
            let build=project.builds.iter().rev().find(|build|build.status=="validated"&&build.target==target).ok_or(current_issue)?;
            let parent=core::working_tags::source_parent_project(project,build,&state.root.join("jobs"))
                .map_err(|issue|format!("Retained Firefight source is unavailable: {issue}. Use the normal source build for other edits; do not replace the saved native source."))?;
            let verified=verified_build(state,&parent,&build.id)?;
            let mut context=working_source_context(state,&parent,verified)?;
            context.authoring_pending=build.project_fingerprint!=project.fingerprint().map_err(error)?;
            Ok(context)
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct CompiledSourceProject {
    project_id:String, title:String, build_id:String, output_sha256:String,
    target:String, authoring_changed:bool,
}
/// Resolve a navigation hint through the actual source history and owned job.
/// This never transfers receipts, edits, authority or tag files to the map copy.
#[tauri::command]
pub(super) async fn compiled_source_project(
    app:tauri::AppHandle, compiled_project_id:String, source_project_id:String, build_id:String,
)->Reply<CompiledSourceProject> {
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        uuid::Uuid::parse_str(&build_id).map_err(error)?;
        if compiled_project_id==source_project_id{return Err("This document is already the source project".into());}
        let (compiled,source)={let library=lock(&state.library)?;(library.get(&compiled_project_id).map_err(error)?,library.get(&source_project_id).map_err(error)?)};
        let input=compiled.source.as_ref().ok_or("This document is not a compiled map result")?;
        let _=inspect(&state,&compiled)?;
        let candidate=source.builds.iter().find(|build|build.id==build_id&&build.status=="validated"&&build.sha256.as_deref()==Some(input.sha256.as_str())&&matches!(build.target.as_str(),"mcc-cea"|"gbx-custom"))
            .ok_or("This source project's retained build history does not match the compiled map; no source was opened")?;
        let mut baseline=source.clone();
        if baseline.fingerprint().map_err(error)?!=candidate.project_fingerprint {
            let snapshot=state.root.join("jobs").join(&build_id).join("project.gsproject");
            core::reject_links(&snapshot).map_err(error)?;
            baseline=serde_json::from_slice(&bounded_read(&snapshot,32*1024*1024)?).map_err(error)?;
            baseline.validate().map_err(error)?;
            if baseline.id!=source.id||baseline.fingerprint().map_err(error)?!=candidate.project_fingerprint{return Err("The retained source snapshot does not match this build; no source identity was reassigned".into());}
            baseline.builds=source.builds.clone();
        }
        let build=verified_build(&state,&baseline,&build_id)?;
        if build.target!=candidate.target||build.sha256!=candidate.sha256||build.output!=candidate.output{return Err("The compiled result's native receipt differs from its source history".into());}
        let header=maps::inspect_header(build.output.as_ref().ok_or("Native output is unavailable")?).map_err(error)?;
        let expected=if build.target=="gbx-custom"{609}else{13};
        if header.version!=expected||input.cache_version!=expected||header.extended{return Err("Compiled result and native source receipt use different cache editions".into());}
        let _=working_source_context(&state,&baseline,build.clone())?;
        Ok(CompiledSourceProject{project_id:source.id.clone(),title:source.title.clone(),build_id:build.id,
            output_sha256:input.sha256.clone(),target:build.target,
            authoring_changed:source.fingerprint().map_err(error)?!=candidate.project_fingerprint})
    }).await.map_err(error)?
}

/// Native operations share the reviewed CE source route; they do not broaden
/// the existing H1A tool launch or generic compiled-tag interfaces.
pub(super) fn native_operation_source(state:&AppState,project:&Project)->Reply<(BuildRecord,PathBuf)> {
    let context=source_context(state,project)?;
    if context.authoring_pending{return Err("Compile the current Firefight controller before editing native tags for that revision".into());}
    Ok((context.build,context.tags))
}

/// Existing folder shortcut, bound to the current accepted build rather than a
/// caller-supplied filesystem path. Revealing it does not write or recover files.
pub(super) fn script_source_directory(state:&AppState, project_id:&str, build_id:&str)->Reply<PathBuf> {
    let project=lock(&state.library)?.get(project_id).map_err(error)?;
    let context=source_context(state,&project)?;
    if context.build.id!=build_id{return Err("The native source build changed; refresh the dock before opening its scripts".into());}
    script_data_directory(&context)
}
fn script_data_directory(context:&SourceContext)->Reply<PathBuf> {
    let data=context.workspace.join("data");
    core::reject_links(&data).map_err(error)?;
    if !data.is_dir(){return Err("This build has no recovered script source folder. Recover/review native source first; original compiled scripts remain intact".into());}
    owned_child(&context.workspace,&data)
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct WorkingScriptModule {filename:String,sha256:String,bytes:u64,unavailable:Option<String>}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct WorkingScriptSources {
    project_id:String,build_id:String,tags_directory:PathBuf,project_fingerprint:String,
    source_sha256:String,modules:Vec<WorkingScriptModule>,
    #[serde(skip_serializing_if="Option::is_none")] camera_review:Option<WorkingCameraReview>,
    #[serde(skip_serializing_if="Option::is_none")] transport_review:Option<core::native_operations::NativeTransportChoices>,
    #[serde(skip_serializing_if="Option::is_none")] transport_recordings:Option<Vec<core::native_operations::NativeFlightRecording>>,
    #[serde(skip_serializing_if="Option::is_none")] mission_review:Option<WorkingMissionReview>,
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct WorkingMissionReview {#[serde(skip_serializing_if="Vec::is_empty")] collector_advisories:Vec<String>,objects:Option<Vec<core::maps::NativeNamedObject>>,object_issue:Option<String>,flags:Vec<core::maps::NativeCutsceneFlag>,extraction_squads:Vec<core::native_operations::NativeSquadTerminalSnapshot>,weapons:Vec<core::native_operations::NativeMissionWeapon>,encounters:Vec<core::native_operations::NativeMissionEncounter>,squads:Vec<core::native_operations::ScenarioSquadChoice>,devices:Vec<core::native_operations::NativeDevicePlacement>,protected_encounters:Vec<String>,escort_routes:Option<Vec<core::native_operations::NativeMovementRoute>>}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct WorkingCameraReview {tag_identity:String,cameras:Vec<maps::NativeCameraPoint>,script_names:Vec<String>,trigger_volumes:Vec<String>,scenario_type:u16}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct WorkingScriptSource {selection:WorkingScriptSources,script:core::working_tags::ScriptAttachment}

/// Parameters are expected identities only, never caller-selected read paths.
fn working_script_inventory(state:&AppState,project_id:&str,build_id:&str,tags:&Path,fingerprint:&str)->Reply<(WorkingScriptSources,PathBuf)> {
    let project=lock(&state.library)?.get(project_id).map_err(error)?;
    if project.fingerprint().map_err(error)?!=fingerprint{return Err("Saved authoring changed; refresh the script source selection".into());}
    let context=source_context(state,&project)?;
    if context.build.id!=build_id||context.tags.as_path()!=tags{return Err("Native source selection changed; no script was opened".into());}
    let data=script_data_directory(&context)?;
    let (files,identity)=core::working_tags::script_source_inventory(Some(&data),&AtomicBool::new(false)).map_err(error)?;
    let scenario=core::safe_relative(&context.scenario_path).map_err(error)?;
    let prefix=format!("{}/",scenario.parent().unwrap_or(Path::new("")).join("scripts").to_string_lossy().replace('\\',"/"));
    let mut modules=Vec::new();let mut names=std::collections::BTreeSet::new();
    for (relative,sha256) in files {
        let filename=if relative=="global_scripts.hsc"{relative.as_str()}
            else if let Some(name)=relative.strip_prefix(&prefix).filter(|name|!name.contains('/')){name}else{continue};
        if !names.insert(filename.to_ascii_lowercase()){return Err("Recovered module filenames collide; reconcile the native source before editing".into());}
        let file=owned_child(&data,&data.join(core::safe_relative(&relative).map_err(error)?))?;
        let bytes=fs::metadata(&file).map_err(error)?.len();
        let stem=filename.strip_suffix(".hsc").unwrap_or("");
        let unavailable=if relative=="global_scripts.hsc"{Some("Global source is retained and is currently read-only in this editor".into())}
            else if stem.is_empty()||stem.len()>31||stem.eq_ignore_ascii_case("global_scripts")||!stem.bytes().all(|c|c.is_ascii_alphanumeric()||b"_-".contains(&c)){Some("This module needs a canonical scenario .hsc filename before revision".into())}
            else if bytes>1024*1024{Some("This source exceeds the current 1 MiB script editor limit".into())}
            else if context.generated_firefight.as_ref().is_some_and(|generated|generated.controller.filename.eq_ignore_ascii_case(filename)){
                Some("Use Firefight groups & controller to revise this owned generated module".into())}
            else{None};
        modules.push(WorkingScriptModule{filename:filename.into(),sha256,bytes,unavailable});
    }
    Ok((WorkingScriptSources{project_id:project.id,build_id:context.build.id,tags_directory:context.tags,
        project_fingerprint:fingerprint.into(),source_sha256:identity,modules,camera_review:None,transport_review:None,transport_recordings:None,mission_review:None},data.join(scenario.parent().unwrap_or(Path::new(""))).join("scripts")))
}
fn collector_advisories(state:&AppState,project:&Project,tags:&std::path::Path,scenario:&str)->Vec<String>{
    let Some(studio)=&project.studio else{return vec![];};
    let weapons:std::collections::BTreeSet<_>=studio.missions.iter().filter(|beat|beat.trigger=="weaponOwned")
        .filter_map(|beat|beat.weapon_path.as_deref()).collect();
    if weapons.is_empty(){return vec![];}
    let Ok(factions)=core::native_operations::native_faction_snapshots(scenario) else{return vec![];};
    let bodies=factions.iter().filter_map(|entry|{
        let body=entry.body.as_ref()?;
        let biped=format!("{}.biped",body.biped_tag_path);
        let source=native_operations_native::fields(state,project,tags,&biped).ok()?;
        let graph=core::native_operations::native_biped_animation_graph(&source).ok()??;
        let labels=native_operations_native::standing_weapon_labels(state,project,tags,&format!("{graph}.model_animations")).ok()?;
        Some((&entry.kit.faction,&body.biped_tag_path,labels))
    }).collect::<Vec<_>>();
    if bodies.is_empty(){return vec![];}
    let mut issues=vec![];
    for weapon in weapons{
        let Ok(label)=native_operations_native::weapon_animation_label(state,project,tags,&format!("{weapon}.weapon")) else{continue;};
        for (faction,body,labels) in &bodies{
            if !labels.iter().any(|known|known.eq_ignore_ascii_case(&label)){
                issues.push(format!("{weapon} uses animation label {label}. The {faction} body {body} has no matching standing weapon animation."));
            }
        }
    }
    issues
}

#[tauri::command]
pub(super) async fn working_script_sources(app:tauri::AppHandle,project_id:String,expected_build_id:String,
    expected_source_directory:PathBuf,expected_project_fingerprint:String,include_cameras:Option<bool>,include_transport:Option<bool>,include_mission:Option<bool>)->Reply<WorkingScriptSources> {
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        let(mut view,_)=working_script_inventory(&state,&project_id,&expected_build_id,&expected_source_directory,&expected_project_fingerprint)?;
        if include_cameras==Some(true)||include_transport==Some(true)||include_mission==Some(true){
            let project=lock(&state.library)?.get(&project_id).map_err(error)?;let context=source_context(&state,&project)?;
            if context.build.id!=expected_build_id||context.tags!=expected_source_directory||project.fingerprint().map_err(error)?!=expected_project_fingerprint{return Err("Native camera source selection changed; read it again".into());}
            let identity=core::working_tags::source_identity(&context.tags,&AtomicBool::new(false)).map_err(error)?;
            let values=native_operations_native::fields(&state,&project,&context.tags,&format!("{}.scenario",context.scenario_path))?;
            let cameras=core::native_operations::scenario_camera_choices(&values).map_err(error)?;let script_names=core::native_operations::scenario_script_names(&values).map_err(error)?;
            let trigger_volumes=core::native_operations::scenario_trigger_volume_names(&values).map_err(error)?;let scenario_type=source_scenario_type(&state,&project)?;
            if include_mission==Some(true){
                let mission=core::native_operations::native_mission_source(&values).map_err(error)?;
                let regional_squads=context.build.target=="mcc-cea" && scenario_type==1 &&
                    ["extraction_unsc_hub","extraction_covenant_hub"].iter().all(|name|
                        trigger_volumes.iter().filter(|volume| volume.as_str()==*name).count()==1);
                let(objects,object_issue)=match core::native_operations::native_guidance_objects(&values){Ok(rows)=>(Some(rows),None),Err(issue)=>(None,Some(error(issue)))};
                view.mission_review=Some(WorkingMissionReview{collector_advisories:collector_advisories(&state,&project,&context.tags,&values),objects,object_issue,flags:core::native_operations::scenario_flag_choices(&values).map_err(error)?,extraction_squads:if context.build.target=="gbx-custom"||regional_squads{core::native_operations::native_squad_terminal_snapshots(&values).map_err(error)?}else{vec![]},weapons:mission.weapons,encounters:mission.encounters,squads:core::native_operations::scenario_squad_choices(&values).map_err(error)?,devices:core::native_operations::scenario_device_choices(&values).map_err(error)?,protected_encounters:native_operations_native::protected_mission_encounters(&state,&project,&context.build)?.into_iter().collect(),escort_routes:core::native_operations::native_escort_routes(&values).ok()});
            }
            if include_transport==Some(true){
                let mut choices=core::native_operations::scenario_transport_choices(&values).map_err(error)?;
                for vehicle in &mut choices.vehicles{let tag=format!("{}.vehicle",vehicle.tag_path);let listing=native_operations_native::fields(&state,&project,&context.tags,&tag)?;vehicle.seats=core::native_operations::native_vehicle_seats(&listing).map_err(error)?;
                    vehicle.pilot_seats=core::native_operations::native_vehicle_pilot_seats(&listing).map_err(error)?;
                    match core::native_operations::native_vehicle_flight(&listing){
                        Ok(flight)=>{vehicle.flight_issue=flight.validate().err().map(error);vehicle.flight=Some(flight);},
                        Err(issue)=>vehicle.flight_issue=Some(error(issue)),
                    }}
                choices.pilot_bindings=core::native_operations::native_transport_pilot_bindings(&values,&choices,|tag|native_operations_native::fields(&state,&project,&context.tags,tag).map_err(core::SparkError::Invalid),|tag|native_operations_native::animation_seats(&state,&project,&context.tags,tag).map_err(core::SparkError::Invalid)).map_err(error)?;
                choices.protected_groups=native_operations_native::protected_transport_groups(&state,&project,&context.build)?.into_iter().collect();
                choices.flight_routes=Some(core::native_operations::native_transport_routes(&values).map_err(error)?);
                view.transport_recordings=core::native_operations::scenario_flight_recordings(&values).ok();
                view.transport_review=Some(choices);
            }
            let latest=lock(&state.library)?.get(&project_id).map_err(error)?;if latest.fingerprint().map_err(error)?!=expected_project_fingerprint{return Err("Saved authoring changed during camera review".into());}let current=source_context(&state,&latest)?;
            if current.build.id!=context.build.id||current.tags!=context.tags||core::working_tags::source_identity(&context.tags,&AtomicBool::new(false)).map_err(error)?!=identity{return Err("Native camera/tag source changed during review; no source was prepared".into());}
            view.camera_review=Some(WorkingCameraReview{tag_identity:identity,cameras,script_names,trigger_volumes,scenario_type});
        }
        Ok(view)
    }).await.map_err(error)?
}
#[tauri::command]
pub(super) async fn working_script_source(app:tauri::AppHandle,project_id:String,expected_build_id:String,
    expected_source_directory:PathBuf,expected_project_fingerprint:String,expected_sources_sha256:String,
    filename:String,expected_sha256:String)->Reply<WorkingScriptSource> {
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        let (selection,directory)=working_script_inventory(&state,&project_id,&expected_build_id,&expected_source_directory,&expected_project_fingerprint)?;
        if selection.source_sha256!=expected_sources_sha256{return Err("Script source changed since listing; refresh before opening a module".into());}
        let module=selection.modules.iter().find(|module|module.filename==filename&&module.sha256==expected_sha256)
            .ok_or("Selected script is missing or changed; the project draft was retained")?;
        if let Some(reason)=&module.unavailable{return Err(reason.clone());}
        let file=owned_child(&directory,&directory.join(core::safe_relative(&filename).map_err(error)?))?;
        let bytes=bounded_read(&file,1024*1024)?;
        if core::hex_bytes(sha2::Sha256::digest(&bytes))!=expected_sha256{return Err("Selected script changed while reading; the project draft was retained".into());}
        let content=String::from_utf8(bytes).map_err(|_|"This script is not UTF8 source; preserve it and recover a compatible editable module".to_owned())?;
        if content.trim().is_empty()||content.chars().any(|c|c.is_control()&&!matches!(c,'\r'|'\n'|'\t')){
            return Err("Selected source is empty or contains binary controls; the project draft was retained".into());
        }
        let (current,_)=working_script_inventory(&state,&project_id,&expected_build_id,&expected_source_directory,&expected_project_fingerprint)?;
        if current.source_sha256!=selection.source_sha256{return Err("Native script inventory changed during reading; refresh before editing".into());}
        Ok(WorkingScriptSource{selection:current,script:core::working_tags::ScriptAttachment{
            filename,content,sha256:expected_sha256.clone(),replaces_sha256:Some(expected_sha256)}})
    }).await.map_err(error)?
}

pub(super) fn compiled_tags(
    state: &AppState,
    project: &Project,
    build: &BuildRecord,
) -> Reply<PathBuf> {
    source_context_for_build(state, project, build.clone()).map(|context|context.tags)
}

fn source_context_for_build(
    state: &AppState,
    project: &Project,
    build: BuildRecord,
) -> Reply<SourceContext> {
    if build.target != "mcc-cea" {
        return Err("This tool route requires an MCC Halo 1 build; use the selected runtime's build workflow".into());
    }
    owned_source_context(state, project, build)
}
/// Shared source admission has its own reviewed native edition contract. It
/// does not enable H1A scene tools or Live Link operations on CE runtimes.
pub(super) fn collaboration_tags(state: &AppState, project: &Project, build: &BuildRecord) -> Reply<PathBuf> {
    let document=project.quick_forge.as_ref().ok_or("Native collaboration requires QuickForge source")?;
    let version=core::studio_native::target_cache_version(document.runtime_id).map_err(error)?;
    let expected=if version==13 {"mcc-cea"}else{"gbx-custom"};
    if build.target!=expected {return Err("The validated build uses another native cache edition; select and build the matching target before admission".into());}
    let output=build.output.as_ref().ok_or("Validated map output is unavailable")?;
    if maps::inspect_header(output).map_err(error)?.version!=version {return Err("Validated output cache edition differs from the shared source target".into());}
    owned_source_context(state, project, build.clone()).map(|context|context.tags)
}
fn owned_source_context(state: &AppState, project: &Project, build: BuildRecord) -> Reply<SourceContext> {
    let job = state.root.join("jobs").join(&build.id);
    let mut generated_firefight=None;let mut generated_mission_hud=None;
    let workspace = if job.join("working-tags-receipt.json").is_file() {
        let receipt: core::working_tags::WorkingTagsReceipt = serde_json::from_slice(
            &bounded_read(&job.join("working-tags-receipt.json"), 4 * 1024 * 1024)?,
        )
        .map_err(error)?;
        if receipt.schema_version != 1
            || receipt.job_id != build.id
            || receipt.project_id != project.id
            || receipt.project_fingerprint != project.fingerprint().map_err(error)?
            || receipt.status != "validated"
            || !scenario_paths_match(
                &receipt.scenario_path,
                &project.scenario_path().map_err(error)?,
            )
            || receipt
                .build
                .as_ref()
                .is_none_or(|b| b.id != build.id || b.sha256 != build.sha256)
        {
            return Err("Working-tag source receipt does not match this map build".into());
        }
        // New H1A builds use the job root like initial conversions. Legacy
        // receipts point to a nested workspace. Tags must always be a child.
        let workspace = canonical_directory(&receipt.workspace)?;
        if !workspace.starts_with(canonical_directory(&job)?)
            || owned_child(&job, &receipt.tags_directory)?
                != owned_child(&workspace, &workspace.join("tags"))?
        {
            return Err("Working-tag source folder changed".into());
        }
        generated_firefight=receipt.generated_firefight;generated_mission_hud=receipt.generated_mission_hud;
        workspace
    } else if project.quick_forge.is_some() {
        let receipt: forge_build::QuickForgeBuildReceipt = serde_json::from_slice(&bounded_read(
            &job.join("quickforge-receipt.json"),
            4 * 1024 * 1024,
        )?)
        .map_err(error)?;
        if receipt.project_id != project.id
            || receipt.job_id != build.id
            || receipt.project_fingerprint != project.fingerprint().map_err(error)?
            || receipt.status != "validated"
        {
            return Err("QuickForge source receipt does not match this saved map revision".into());
        }
        owned_child(
            &job,
            &receipt
                .sources
                .ok_or("Build has no editable source workspace")?
                .directory,
        )?
    } else {
        canonical_directory(&job)?
    };
    let default_tags = workspace.join("tags");
    let selected = baboon_native::working_source(state, project, &build.id, &default_tags)?;
    let tags = if selected == default_tags {
        owned_child(&job, &default_tags)?
    } else {
        canonical_directory(&selected)?
    };
    let scenario_path = project.scenario_path().map_err(error)?;
    let scenario = owned_child(
        &tags,
        &tags.join(core::safe_relative(&format!("{scenario_path}.scenario")).map_err(error)?),
    )?;
    let globals = owned_child(&tags, &tags.join("globals/globals.globals"))?;
    if !scenario.is_file()
        || !globals.is_file()
        || fs::metadata(&scenario).map_err(error)?.len() < 64
    {
        return Err(
            "Build the current scenario and its complete matching editable tag tree first".into(),
        );
    }
    let scenario_sha256 = maps::hash_file(&scenario).map_err(error)?;
    Ok(SourceContext {
        source_project: project.clone(),
        generated_firefight,
        generated_mission_hud,
        authoring_pending: false,
        build,
        workspace,
        tags,
        scenario,
        scenario_path,
        scenario_sha256,
    })
}

/// Verify the selected generation against Steam's installed H1A kit, rather than
/// inferring it from a folder named HCEEK or an executable named sapien.exe.
fn official_h1a_kit(state: &AppState, settings: &Settings) -> Reply<PathBuf> {
    if !cfg!(windows) || settings.hek_flavor.as_deref() != Some("h1aEk") {
        return Err("Choose Halo: CE Mod Tools - MCC in this map's tool settings".into());
    }
    let selected = canonical_directory(
        settings
            .hek_directory
            .as_deref()
            .ok_or("Select the installed H1A editing kit")?,
    )?;
    let installation = lock(&state.installation)?.clone();
    for library in installation.libraries {
        let manifest = library.join("steamapps/appmanifest_1532190.acf");
        if !manifest.is_file() {
            continue;
        }
        let bytes = bounded_read(&manifest, 1024 * 1024)?;
        let parsed =
            steam::parse_vdf(std::str::from_utf8(&bytes).map_err(error)?).map_err(error)?;
        let Some(app) = parsed.get("AppState") else {
            continue;
        };
        if app.get("appid").and_then(|v| v.text()) != Some("1532190") {
            continue;
        }
        let Some(folder) = app.get("installdir").and_then(|v| v.text()) else {
            continue;
        };
        let relative = core::safe_relative(folder).map_err(error)?;
        let expected = library.join("steamapps/common").join(relative);
        if expected.is_dir() && canonical_directory(&expected)? == selected {
            return Ok(selected);
        }
    }
    Err("The selected folder is not the installed Steam H1A kit (app 1532190). Set up the matching kit; other tool generations remain separate.".into())
}

fn tool_settings(state: &AppState, project: Option<&Project>) -> Reply<Settings> {
    let mut settings = lock(&state.settings)?.clone();
    if let Some(project) = project {
        if let Some(target) = project
            .active_build_target
            .as_ref()
            .and_then(|id| project.build_targets.iter().find(|t| &t.id == id))
        {
            if target.runtime_id != runtime::RuntimeId::MccSteam {
                return Err("This map's selected build target is a different runtime; change it explicitly in Map tools".into());
            }
            settings.hek_directory = target.hek_directory.clone();
            settings.hek_flavor = target.hek_flavor.clone();
            settings.hek_tags_directory = target.tags_directory.clone();
            settings.invader_directory = target
                .invader_directory
                .clone()
                .or(settings.invader_directory);
        }
    }
    Ok(settings)
}
// This selects a cache compiler, not a scene/test tool. CE uses its reviewed
// Invader profile; only the H1A branch may inspect/launch official H1A tools.
fn working_compiler(state:&AppState,project:&Project,build:&BuildRecord)->Reply<(Settings,PathBuf,PathBuf)> {
    let target=working_target(project)?;
    if target!=build.target{return Err("Selected compiler target differs from the native source parent".into());}
    let (settings,compiler)=if target=="mcc-cea" {
        let settings=tool_settings(state,Some(project))?;official_h1a_kit(state,&settings)?;
        let (compiler,_,_)=inspect_tool_file(&settings,"haloTool")?;
        (settings,compiler)
    }else{
        let mut settings=lock(&state.settings)?.clone();
        settings.invader_directory=Some(native_tag_parser::invader_directory(state,project)?);
        let tools=build::Toolchain{invader_directory:settings.invader_directory.clone(),..Default::default()};
        let compiler=build::tool_path(&tools,"invader-build").ok_or("Configure Invader build for this CE source target")?;
        (settings,compiler)
    };
    let tools=build::Toolchain{invader_directory:settings.invader_directory.clone(),..Default::default()};
    let info=build::tool_path(&tools,"invader-info").ok_or("Configure Invader info before verifying a working-tag build")?;
    for file in [&compiler,&info] {
        core::reject_links(file).map_err(error)?;
        let metadata=fs::metadata(file).map_err(error)?;
        if !metadata.is_file()||metadata.len()==0||metadata.len()>256*1024*1024{return Err("Selected native compiler/reader is missing or exceeds its identity-check bound".into());}
    }
    Ok((settings,compiler,info))
}
pub(super) fn has_running(state:&AppState,project:&str)->Reply<bool>{Ok(processes(state)?.iter().any(|p|p.project_id==project&&p.status=="running"))}

fn inspect_tool_file(settings: &Settings, tool_id: &str) -> Reply<(PathBuf, String, String)> {
    let choice = allowed_toolchain("mccSteam", Some("h1aEk"))
        .into_iter()
        .find(|c| c.id == tool_id)
        .ok_or("Unknown H1A tool")?;
    let file = known_tool_file(settings, choice)?
        .ok_or("The required executable is missing from the selected editing kit")?;
    let size = fs::metadata(&file).map_err(error)?.len();
    if !(64..=256 * 1024 * 1024).contains(&size) {
        return Err("Tool executable is outside the supported inspection size".into());
    }
    let mut handle = fs::File::open(&file).map_err(error)?;
    let mut header = [0u8; 64];
    handle.read_exact(&mut header).map_err(error)?;
    if &header[..2] != b"MZ" {
        return Err("Selected tool is not a Windows executable".into());
    }
    let offset = u32::from_le_bytes(header[60..64].try_into().unwrap()) as u64;
    if offset > size.saturating_sub(6) || offset > 4 * 1024 * 1024 {
        return Err("Invalid Windows executable header".into());
    }
    use std::io::{Seek, SeekFrom};
    handle.seek(SeekFrom::Start(offset)).map_err(error)?;
    let mut pe = [0u8; 6];
    handle.read_exact(&mut pe).map_err(error)?;
    if &pe[..4] != b"PE\0\0" || !supported_tool_machine(u16::from_le_bytes([pe[4], pe[5]])) {
        return Err(
            "The selected editing tool has an unsupported Windows executable architecture".into(),
        );
    }
    Ok((
        file.clone(),
        maps::hash_file(&file).map_err(error)?,
        if u16::from_le_bytes([pe[4], pe[5]]) == 0x014c {
            "x86"
        } else {
            "x86_64"
        }
        .into(),
    ))
}

fn supported_tool_machine(machine: u16) -> bool {
    matches!(machine, 0x014c | 0x8664)
}

fn processes(state: &AppState) -> Reply<Vec<ToolProcessView>> {
    let mut workbench = lock(&state.runtime_workbench)?;
    for process in &mut workbench.processes {
        if process.view.status == "running" {
            match process.child.try_wait() {
                Ok(Some(exit)) => {
                    process.view.status = "exited".into();
                    process.view.exit_code = exit.code();
                    process.view.detail = "Process exited. Exit status alone does not establish scene loading, connection or gameplay acceptance.".into();
                }
                Ok(None) => {}
                Err(_) => {
                    process.view.status = "unknown".into();
                    process.view.detail="Process observation unavailable; no connection or gameplay result inferred.".into();
                }
            }
        }
    }
    Ok(workbench.processes.iter().map(|p| p.view.clone()).collect())
}
pub(super) fn source_editor_context(state:&AppState,project_id:&str)->Reply<String>{
    let candidates:Vec<_>=processes(state)?.into_iter().filter(|p|p.project_id==project_id&&p.status=="running"&&matches!(p.action_id.as_str(),"editTags"|"editLevel")).map(|p|format!("{} PID {}",if p.action_id=="editTags"{"Guerilla"}else{"Sapien"},p.process_id)).collect();
    Ok(if candidates.is_empty(){"Writer unknown: no Spark-launched source editor is running. Filesystem events do not identify the writing process.".into()}else{format!("Open tool context: {}. Actual writer unconfirmed; filesystem events do not identify the writing process.",candidates.join(", "))})
}
pub(super) fn source_editor_associations(state: &AppState, project_id: &str, tags: &Path) -> Reply<Vec<native_save_evidence::ToolAssociation>> {
    Ok(processes(state)?.into_iter().filter(|process| process.project_id == project_id && process.status == "running" && process.tags_directory == tags && matches!(process.action_id.as_str(), "editTags" | "editLevel"))
        .map(|process| native_save_evidence::ToolAssociation {
            tool: if process.action_id == "editTags" { "Guerilla" } else { "Sapien" }.into(),
            version: "Selected editing-kit executable; product version not independently queried".into(),
            executable: process.executable, executable_sha256: process.executable_sha256,
            process_id: Some(process.process_id), basis: "Spark-observed launch for this map/source folder; actual writer unconfirmed".into(),
        }).collect())
}

#[tauri::command]
pub(super) async fn runtime_tool_processes(app: tauri::AppHandle) -> Reply<Vec<ToolProcessView>> {
    processes(&app.state::<AppState>())
}

#[tauri::command]
pub(super) async fn runtime_workbench_report(
    app: tauri::AppHandle,
    runtime_id: runtime::RuntimeId,
    project_id: Option<String>,
) -> Reply<WorkbenchReport> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let reports = runtime_reports(&state)?;
        let base = reports
            .iter()
            .find(|r| r.id == runtime_id)
            .ok_or("Runtime profile is unavailable")?;
        let mut observation = adapters::RuntimeObservation::from_report(base);
        observation.game_running =
            runtime_id == runtime::RuntimeId::MccSteam && steam::is_mcc_running();
        let project = project_id
            .map(|id| lock(&state.library)?.get(&id).map_err(error))
            .transpose()?;
        if let Some(project) = &project {
            observation.project.scenario_type = if project.quick_forge.is_some() {
                Some(source_scenario_type(&state,project)?)
            } else if project.source.is_some() {
                Some(inspect(&state, project)?.header.scenario_type)
            } else {
                None
            };
            observation.project.cache_version = project
                .source
                .as_ref()
                .map(|s| s.cache_version)
                .or_else(|| {
                    project.quick_forge.as_ref().map(|_| {
                        if runtime_id == runtime::RuntimeId::MccSteam {
                            13
                        } else {
                            609
                        }
                    })
                });
            observation.project.content_identity =
                project.source.as_ref().map(|s| s.sha256.clone());
            observation.project.built_output_verified = current_build(&state, project).is_ok();
            observation.project.contains_new_scenario_objects = if project.quick_forge.is_some(){false}
                else if project.source.is_some(){core::build::has_unsupported_world_edits(project,&*inspect(&state,project)?)}
                else{!project.scene.is_empty()};
        }
        let context = project
            .as_ref()
            .map(|p| source_context(&state, p))
            .transpose();
        let source_issue = match &context {
            Ok(Some(_)) => None,
            Ok(None) => {
                Some("Open a map, then build its editable source in Build & playtest.".into())
            }
            Err(e) => Some(e.clone()),
        };
        let tools = match (&project,&context) {
            (Some(project),Ok(Some(context)))=>working_compiler(&state,project,&context.build).map(|value|value.0),
            (Some(project),_) if working_target(project).ok()==Some("gbx-custom")=>Err("Build/admit this project's owned CE native source before using its working-tag compiler. Configure Invader in the reviewed CE source target; H1A scene tools are separate.".into()),
            _=>tool_settings(&state, project.as_ref()).and_then(|settings|{official_h1a_kit(&state,&settings)?;Ok(settings)}),
        };
        let tools_issue = tools.as_ref().err().cloned();
        if runtime_id == runtime::RuntimeId::MccSteam {
            if let (Ok(Some(context)), Ok(settings)) = (&context, &tools) {
                if context.build.target=="mcc-cea" {
                let mut kinds = vec![];
                let mut architectures = std::collections::BTreeSet::new();
                for (id, kind) in [
                    ("sapien", adapters::ToolKind::Sapien),
                    ("guerilla", adapters::ToolKind::Guerilla),
                    ("haloTool", adapters::ToolKind::Tool),
                    ("tagTest", adapters::ToolKind::Standalone),
                ] {
                    if let Ok((_, _, architecture)) = inspect_tool_file(settings, id) {
                        kinds.push(kind);
                        architectures.insert(architecture);
                    }
                }
                observation.project.source_complete = !context.authoring_pending;
                if baboon_native::installation(&state).is_ok() {kinds.push(adapters::ToolKind::Baboon);}
                observation.toolchains.push(adapters::ToolchainEvidence {
                    generation: "h1a-ek".into(),
                    architecture: Some(architectures.into_iter().collect::<Vec<_>>().join(" / ")),
                    validated: true,
                    tools: kinds,
                    content_identity: Some(context.scenario_sha256.clone()),
                });
                }
            }
        }
        let mut report = adapters::capability_report(&observation);
        if runtime_id==runtime::RuntimeId::MccSteam {
            if let (Some(project),Ok(Some(context)))=(&project,&context) {
                if context.build.target=="mcc-cea" {
                if let Err(issue)=source_scenario_type(&state,project).and_then(|kind|core::forge_build::h1a_scene_preflight(&context.tags,kind).map_err(error)) {
                    if let Some(capability)=report.capabilities.iter_mut().find(|c|c.operation==adapters::RuntimeOperation::TestScene) {
                        capability.availability=adapters::ActionAvailability::SetupRequired;
                        capability.detail=issue;capability.next_action="Choose the matching H1A SDK tag source and rebuild. Source/cache editing remains available; no game acceptance is inferred.".into();
                    }
                }
                }
            }
        }
        if let Some(context)=context.as_ref().ok().and_then(|context|context.as_ref()).filter(|context|context.authoring_pending||context.build.target!="mcc-cea") {
            for capability in &mut report.capabilities {
                if matches!(capability.operation,adapters::RuntimeOperation::TestScene|adapters::RuntimeOperation::EditLevel|adapters::RuntimeOperation::EditTags) {
                    if context.build.target=="gbx-custom" {
                        capability.availability=adapters::ActionAvailability::Unavailable;
                        capability.detail="This toolbar action launches H1A scene/tag tools, which cannot use this CE native source route.".into();
                        capability.next_action="Use dock details for reviewed CE native operations, scripts and Invader rebuilds. Launch the resulting CE cache through its compatible runtime workflow.".into();
                    }else{
                        capability.availability=adapters::ActionAvailability::SetupRequired;
                        capability.detail="Firefight rules changed after this source cache was compiled. The retained source is available only for a reviewed controller rebuild.".into();
                        capability.next_action="Save the rules, export/review their bound controller, then use dock details to attach or compile the matching source. Native tools resume after successful build/readback.".into();
                    }
                }
            }
        }
        let mut actions = adapters::dock_actions(&report);
        let observed = processes(&state)?;
        for action in &mut actions {
            if observed.iter().any(|p| {
                p.action_id == action.id
                    && p.status == "running"
                    && project
                        .as_ref()
                        .is_some_and(|project| project.id == p.project_id)
            }) {
                action.availability = adapters::ActionAvailability::Running;
            }
        }
        let working_build = context
            .as_ref()
            .ok()
            .and_then(|context| context.as_ref())
            .filter(|context| {
                !context.authoring_pending && state
                    .root
                    .join("jobs")
                    .join(&context.build.id)
                    .join("working-tags-receipt.json")
                    .is_file()
            })
            .map(|context| context.build.clone());
        let working_source=match context.as_ref().ok().and_then(|context|context.as_ref()) {
            Some(context)=>Some(WorkingSource{target:context.build.target.clone(),build_id:context.build.id.clone(),tags_directory:context.tags.clone(),authoring_pending:context.authoring_pending,source_project_fingerprint:context.build.project_fingerprint.clone(),project_fingerprint:project.as_ref().ok_or("Source project is unavailable")?.fingerprint().map_err(error)?}),
            None=>None,
        };
        Ok(WorkbenchReport {
            report,
            profiles: adapters::registry(),
            actions,
            source_issue,
            tools_issue,
            processes: observed,
            working_build,
            working_source,
        })
    })
    .await
    .map_err(error)?
}

fn scenario_paths_match(a: &str, b: &str) -> bool {
    console_scenario(a)
        .ok()
        .zip(console_scenario(b).ok())
        .is_some_and(|(a, b)| a.eq_ignore_ascii_case(&b))
}

fn console_scenario(path: &str) -> Reply<String> {
    core::safe_relative(path).map_err(error)?;
    if !path
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || "_-/\\.".contains(c))
    {
        return Err(
            "This scenario name cannot be passed safely to the engine startup script".into(),
        );
    }
    Ok(path.replace('/', "\\"))
}

#[tauri::command]
pub(super) async fn prepare_runtime_tool(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    runtime_id: runtime::RuntimeId,
    project_id: String,
    action_id: String,
) -> Reply<ToolLaunchPlan> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>(); check_document_owner(&state,&project_id,&owner)?;
        if runtime_id!=runtime::RuntimeId::MccSteam {return Err("This source-aware tool route currently implements the H1A kit. Other runtimes retain their separate setup/build workflows.".into());}
        let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        let context=source_context(&state,&project)?;
        if context.build.target!="mcc-cea"||context.authoring_pending{return Err("This action requires current MCC source for H1A tools. CE source uses the Invader working-tag controls; pending Firefight rules require explicit controller compilation".into());}
        let settings=tool_settings(&state,Some(&project))?;let kit=official_h1a_kit(&state,&settings)?;
        let tool_id=match action_id.as_str(){"editLevel"=>"sapien","editTags"=>"guerilla","testScene"=>"tagTest",_=>return Err("Choose an integrated scene or tag editor action".into())};
        let (executable,executable_sha256,executable_architecture)=inspect_tool_file(&settings,tool_id)?;
        let id=uuid::Uuid::new_v4().to_string();
        // Paths are relative to the reviewed derived workspace. Old Halo tools
        // have short path buffers and do not consistently accept Win32 \\?\ paths.
        let mut arguments=vec!["-tags_dir".into(),"tags".into()];
        let startup_script=if action_id=="testScene" {
            let kind=source_scenario_type(&state,&project)?;
            core::forge_build::h1a_scene_preflight(&context.tags,kind).map_err(error)?;
            let scenario=console_scenario(&context.scenario_path)?;
            let multiplayer=kind==1;
            let contents=format!("; Spark scene test, owned derived source\r\n{}map_name \"{scenario}\"\r\n",if multiplayer{"game_variant slayer\r\n"}else{""});
            arguments.extend(["-window".into(),"-data_dir".into(),"data".into(),"-exec".into(),format!("spark-scene-{id}.txt")]);
            Some(contents)
        }else {
            if action_id=="editLevel"{arguments.extend(["-multipleinstance".into(),"-data_dir".into(),"data".into()]);}
            arguments.push(format!("tags\\{}.scenario",context.scenario_path.replace('/',"\\")));None
        };
        let editor_tags = sapien_sdk_tags(&action_id, &settings, &kit);
        let resources = if action_id == "editTags" { vec![] } else {
            tool_resources(&kit, &context.workspace, editor_tags.as_deref())?
        };
        let view=ToolLaunchPlan{id:id.clone(),runtime_id,action_id,project_id,build_id:context.build.id,executable,executable_sha256,executable_architecture,working_directory:context.workspace,tags_directory:context.tags,scenario_file:context.scenario,arguments,startup_script:startup_script.clone(),resources,expires_at_unix:now()+90,
            detail:"Uses this map's derived build-job tags. External tools can edit those working files; source caches and SDK master tags are not selected. Close the tools, use Build working tag edits in dock details, then open that compiled map to bring changes into Spark. The ordinary source build regenerates its own tags. Standalone scene tests do not certify retail MCC or multiplayer.".into()};
        let mut workbench=lock(&state.runtime_workbench)?;
        if app.get_webview_window(&owner).is_none(){return Err("The requesting window closed during tool inspection".into());}
        workbench.plans.retain(|_,p|p.created.elapsed()<Duration::from_secs(90));
        if workbench.plans.len()>=16{return Err("Close an old launch preview before preparing another".into());}
        workbench.plans.insert(id,PendingTool{view:view.clone(),owner,fingerprint:project.fingerprint().map_err(error)?,scenario_sha256:context.scenario_sha256,startup_script,created:Instant::now()});
        Ok(view)
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn launch_runtime_tool(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    plan_id: String,
    confirmed: bool,
) -> Reply<ToolProcessView> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        if !confirmed{return Err("Review the exact executable and working tag folder before launching this external tool".into());}
        let state=app.state::<AppState>();
        let plan={let mut workbench=lock(&state.runtime_workbench)?;if workbench.plans.get(&plan_id).is_some_and(|plan|plan.owner!=owner){return Err("This launch preview belongs to another window".into());}workbench.plans.remove(&plan_id).ok_or("Launch preview expired or was already used; prepare it again")?};
        if plan.owner!=owner || plan.created.elapsed()>=Duration::from_secs(90){return Err("This launch preview belongs to another window or has expired".into());}
        check_document_owner(&state,&plan.view.project_id,&owner)?;
        let project=lock(&state.library)?.get(&plan.view.project_id).map_err(error)?;
        let context=source_context(&state,&project)?;
        if context.build.target!="mcc-cea"||context.authoring_pending{return Err("The source edition or Firefight rules changed after the launch preview. H1A tools require a current MCC source build".into());}
        let settings=tool_settings(&state,Some(&project))?;let kit=official_h1a_kit(&state,&settings)?;
        let tool_id=match plan.view.action_id.as_str(){"editLevel"=>"sapien","editTags"=>"guerilla","testScene"=>"tagTest",_=>return Err("Unknown tool launch plan".into())};
        let (executable,hash,_)=inspect_tool_file(&settings,tool_id)?;
        if project.fingerprint().map_err(error)?!=plan.fingerprint || context.build.id!=plan.view.build_id || context.tags!=plan.view.tags_directory || context.workspace!=plan.view.working_directory || context.scenario!=plan.view.scenario_file || context.scenario_sha256!=plan.scenario_sha256 || executable!=plan.view.executable || hash!=plan.view.executable_sha256 {
            return Err("The map, build source or tool changed since preview. Prepare a fresh launch preview".into());
        }
        let _=processes(&state)?;
        {
            let mut workbench=lock(&state.runtime_workbench)?;
            if workbench.processes.iter().any(|p|p.view.status=="running" && p.view.project_id==project.id && p.view.action_id==plan.view.action_id){return Err("This tool is already running for this map".into());}
            workbench.processes.retain(|p|p.view.status=="running");
            if workbench.processes.len()>=16{return Err("Close an existing tool before opening another (16 running tool limit)".into());}
        }
        if plan.view.action_id=="testScene"{core::forge_build::h1a_scene_preflight(&context.tags,source_scenario_type(&state,&project)?).map_err(error)?;}
        if !plan.view.resources.is_empty() {
            let editor_tags = sapien_sdk_tags(&plan.view.action_id, &settings, &kit);
            stage_tool_resources(&kit, &context.workspace, editor_tags.as_deref(), &plan.view.resources)?;
        }
        if let Some(contents)=&plan.startup_script {
            let script=context.workspace.join(format!("spark-scene-{}.txt",plan.view.id));
            project::atomic_write(&script,contents.as_bytes(),false).map_err(error)?;
        }
        if plan.view.action_id!="editTags"{let data=context.workspace.join("data");core::reject_links(&data).map_err(error)?;fs::create_dir_all(data).map_err(error)?;}
        let mut command=Command::new(&executable);command.current_dir(&context.workspace).args(&plan.view.arguments).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        #[cfg(windows)]{use std::os::windows::process::CommandExt;command.creation_flags(0x08000000);}
        let child=command.spawn().map_err(error)?;
        let detail=if plan.view.action_id=="testScene"{"Standalone preview launched with owned source and native path support. It stops when Spark closes. Scene loading and gameplay await acceptance."}else{"Process launch observed. Scene loading and gameplay await acceptance. Save and close this tool, then choose Build working tag edits in dock details."};
        let view=ToolProcessView{id:plan.view.id,action_id:plan.view.action_id,project_id:project.id,process_id:child.id(),status:"running".into(),exit_code:None,detail:detail.into(),executable:plan.view.executable,executable_sha256:plan.view.executable_sha256,tags_directory:context.tags};
        lock(&state.runtime_workbench)?.processes.push(ToolProcess{child,view:view.clone(),owner});
        Ok(view)
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn inspect_bsp_audio_workspace(app:tauri::AppHandle,project_id:String)->Reply<core::bsp_audio::Workspace>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        let context=source_context(&state,&project)?;
        if context.build.target!="mcc-cea"||context.authoring_pending{return Err("This BSP audio editor requires current MCC source; compile its matching controller first".into());}
        let cache=context.build.output.as_ref().ok_or("Validated parent cache is missing")?;
        let sha=context.build.sha256.as_deref().ok_or("Validated parent cache identity is missing")?;
        core::bsp_audio::inspect_workspace(&context.build.id,cache,sha,&context.tags).map_err(error)
    }).await.map_err(error)?
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct MissionHudSourcePlan {
    project_id:String,build_id:String,tags_directory:PathBuf,project_fingerprint:String,
    hud:core::working_tags::HudAppendPlan,
}
#[tauri::command]
pub(super) async fn prepare_mission_hud(app:tauri::AppHandle,project_id:String)->Reply<MissionHudSourcePlan> {
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        let context=source_context(&state,&project)?;
        if source_scenario_type(&state,&project)?!=0||context.authoring_pending{return Err("Campaign HUD requires current solo source; finish any pending Firefight controller first".into());}
        let identity=core::working_tags::source_identity(&context.tags,&AtomicBool::new(false)).map_err(error)?;
        let fields=native_operations_native::fields(&state,&project,&context.tags,&format!("{}.scenario",context.scenario_path))?;
        if fields.len()>1024*1024{return Err("Native HUD scenario listing exceeds1MiB".into());}
        let writer=native_operations_native::executable(&state,&project,"invaderNative")?;
        let string=writer.with_file_name(if cfg!(windows){"invader-string.exe"}else{"invader-string"});core::reject_links(&string).map_err(error)?;
        if fs::metadata(&string).map_err(error)?.len()>256*1024*1024{return Err("Native HUD string tool exceeds its identity limit".into());}
        let hud=core::working_tags::prepare_mission_hud_append(&project,&context.tags,&fields,context.generated_mission_hud.as_ref(),&maps::hash_file(&string).map_err(error)?).map_err(error)?.ok_or("Enable objective HUD text in Creator Studio first")?;
        if core::working_tags::source_identity(&context.tags,&AtomicBool::new(false)).map_err(error)?!=identity{return Err("Native source changed during HUD review; prepare again".into());}
        Ok(MissionHudSourcePlan{project_id,build_id:context.build.id,tags_directory:context.tags,project_fingerprint:project.fingerprint().map_err(error)?,hud})
    }).await.map_err(error)?
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct FirefightSourcePlan {
    project_id:String,build_id:String,tags_directory:PathBuf,tag_identity:String,
    request:core::working_tags::EncounterAppendRequest,
    groups:Vec<core::firefight::NativeRoundEncounter>,
    previous_controller:Option<core::working_tags::ScriptAttachment>,
    previous_groups:Vec<core::firefight::NativeRoundEncounter>,
    hud:Option<core::working_tags::HudAppendPlan>,
}
fn firefight_source_plan(state:&AppState,project:&Project,context:&SourceContext,apply_player_loadout:bool)->Reply<FirefightSourcePlan> {
    if source_scenario_type(state,project)?!=0{return Err("New Firefight groups require a native singleplayer source".into());}
    let cancel=AtomicBool::new(false);
    let identity=core::working_tags::source_identity(&context.tags,&cancel).map_err(error)?;
    let data=context.workspace.join("data");
    core::reject_links(&data).map_err(error)?;
    let data=if data.exists(){Some(owned_child(&context.workspace,&data)?)}else{None};
    let scripts_sha256=core::working_tags::script_source_identity(data.as_deref(),&cancel).map_err(error)?;
    let fields=native_operations_native::fields(state,project,&context.tags,&format!("{}.scenario",context.scenario_path))?;
    if fields.len()>1024*1024{return Err("Native scenario fields exceed the reviewed1MiB bound; use a separately reviewed native editor".into());}
    let parent_sha=context.build.sha256.as_deref().ok_or("Native parent output has no identity")?;
    let (operation,previous_controller)=if let Some(generated)=&context.generated_firefight {
        let operation=core::native_operations::saved_firefight_controller_groups(project,parent_sha,&fields,&generated.operation,generated.encounter_fields_sha256.as_deref()).map_err(error)?;
        let data=data.as_ref().ok_or("Generated controller source is unavailable; preserve/reconcile its original module manually")?;
        let relative=core::safe_relative(&context.scenario_path).map_err(error)?;
        let script=data.join(relative.parent().unwrap_or(Path::new(""))).join("scripts").join(core::safe_relative(&generated.controller.filename).map_err(error)?);
        let script=owned_child(data,&script)?;
        let bytes=bounded_read(&script,1024*1024)?;
        if core::hex_bytes(sha2::Sha256::digest(&bytes))!=generated.controller.sha256{return Err("Generated controller was edited or removed. Preserve/reconcile handwritten changes; automatic replacement was refused".into());}
        let content=String::from_utf8(bytes).map_err(error)?;
        (operation,Some(core::working_tags::ScriptAttachment{filename:generated.controller.filename.clone(),sha256:generated.controller.sha256.clone(),content,replaces_sha256:None}))
    }else{(core::native_operations::saved_firefight_encounters(project,parent_sha,&fields).map_err(error)?,None)};
    let writer=native_operations_native::executable(state,project,"invaderNative")?;
    let writer_sha256=maps::hash_file(&writer).map_err(error)?;
    native_operations_native::review_encounter_dependencies(state,project,&context.build,&context.tags,&operation)?;
    let hud=if project.firefight.as_ref().is_some_and(|rules|rules.native_hud_messages==Some(true)) {
        let string=writer.with_file_name(if cfg!(windows){"invader-string.exe"}else{"invader-string"});core::reject_links(&string).map_err(error)?;
        if fs::metadata(&string).map_err(error)?.len()>256*1024*1024{return Err("Native HUD string tool exceeds its identity limit".into());}
        let sha=maps::hash_file(&string).map_err(error)?;
        core::working_tags::prepare_hud_append(project.firefight.as_ref().unwrap(),&context.tags,&fields,context.generated_firefight.as_ref().and_then(|generated|generated.hud.as_ref()),&sha).map_err(error)?
    }else{None};
    let summarize_groups = |operation: &core::native_operations::Operation| -> core::Result<Vec<_>> {
        operation.encounter_appends()?.into_iter().map(|entry| {
            let positions = entry.positions()?;
            let facing_radians = entry.grid.and_then(|grid| grid.facing_radians).unwrap_or_default();
            Ok(core::firefight::NativeRoundEncounter {
                name: entry.name, actor_path: entry.actor_path, positions, facing_radians,
            })
        }).collect()
    };
    let groups = summarize_groups(&operation).map_err(error)?;
    let previous_groups = context.generated_firefight.as_ref()
        .map(|previous| summarize_groups(&previous.operation)).transpose().map_err(error)?.unwrap_or_default();
    let player_profile=if apply_player_loadout {
        let profile=project.firefight.as_ref().and_then(|rules|rules.native_player_profile.as_ref()).ok_or("Configure and save Player loadout in Firefight before applying it")?;
        for weapon in std::iter::once(&profile.primary_weapon).chain(profile.secondary_weapon.iter()) {
            let path=context.tags.join(core::safe_relative(&format!("{weapon}.weapon")).map_err(error)?);
            if !path.is_file(){return Err(format!("Player weapon source is missing: {weapon}.weapon. Recover its matching native dependencies before building"));}
            let _=owned_child(&context.tags,&path)?;
        }
        Some(core::native_operations::prepare_player_profile(&fields,profile,context.generated_firefight.as_ref().and_then(|previous|previous.player_profile.as_ref())).map_err(error)?)
    }else{None};
    if core::working_tags::source_identity(&context.tags,&cancel).map_err(error)?!=identity||core::working_tags::script_source_identity(data.as_deref(),&cancel).map_err(error)?!=scripts_sha256{return Err("Native tags or original scripts changed while preparing Firefight groups; review them again".into());}
    let hud_review=hud.as_ref().map(|plan|plan.review.clone());
    Ok(FirefightSourcePlan{groups,previous_controller,previous_groups,hud,project_id:project.id.clone(),build_id:context.build.id.clone(),tags_directory:context.tags.clone(),tag_identity:identity,
        request:core::working_tags::EncounterAppendRequest{player_profile,operation,hud:hud_review,existing_controller:context.generated_firefight.as_ref().map(|generated|generated.controller.clone()),fields_sha256:core::working_tags::encounter_fields_identity(&fields),scripts_sha256,writer_sha256,project_fingerprint:project.fingerprint().map_err(error)?}})
}
#[tauri::command]
pub(super) async fn prepare_firefight_source(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,apply_player_loadout:Option<bool>)->Reply<FirefightSourcePlan> {
    let owner=window.label().to_string();
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;let state=app.state::<AppState>();
        native_operations_native::require_idle(&state)?;check_document_owner(&state,&project_id,&owner)?;studio_native_source::require_unshared(&state,&project_id)?;
        if processes(&state)?.iter().any(|p|p.project_id==project_id&&p.status=="running")||baboon_native::has_running(&project_id)?{return Err("Save and close this map's native editor/test processes before reviewing Firefight source".into());}
        let project=lock(&state.library)?.get(&project_id).map_err(error)?;let context=source_context(&state,&project)?;
        firefight_source_plan(&state,&project,&context,apply_player_loadout.unwrap_or(false))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn build_working_tags(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: String,
    bsp_audio: Option<core::bsp_audio::Request>,
    mission_hud:Option<core::working_tags::HudAppendReview>,
    expected_tag_identity:Option<String>,
    compile_scripts:Option<bool>,
    script_attachment:Option<core::working_tags::ScriptAttachment>,
    expected_build_id:Option<String>,
    expected_source_directory:Option<PathBuf>,
    encounter_append:Option<core::working_tags::EncounterAppendRequest>,
) -> Reply<String> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let _source_guard=native_operations_native::source_guard()?;
        let state=app.state::<AppState>();check_document_owner(&state,&project_id,&owner)?;studio_native_source::require_unshared(&state,&project_id)?;
        let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        let context=source_context(&state,&project)?;
        if context.build.target=="gbx-custom"&&(expected_build_id.as_deref()!=Some(context.build.id.as_str())||expected_source_directory.as_ref()!=Some(&context.tags)) {
            return Err("The reviewed CE source/build selection changed. Refresh dock details before rebuilding; no job was started.".into());
        }
        if context.authoring_pending&&(!compile_scripts.unwrap_or(false)||expected_build_id.as_deref()!=Some(context.build.id.as_str())||expected_source_directory.as_ref()!=Some(&context.tags)) {
            return Err("Changed Firefight rules require an explicit script build against the reviewed retained source. Refresh/review its source and controller; no build was started.".into());
        }
        if (script_attachment.is_some()||mission_hud.is_some())&&(expected_build_id.as_deref()!=Some(context.build.id.as_str())||expected_source_directory.as_ref()!=Some(&context.tags)) {
            return Err("The native build/source selection changed after script or HUD review. Prepare and review against the current source; no build was started.".into());
        }
        if processes(&state)?.iter().any(|p|p.project_id==project_id && p.status=="running") || baboon_native::has_running(&project_id)? {return Err("Save and close this map's native editing/test tools, including Baboon, before compiling its working tags".into());}
        if let Some(append)=&encounter_append {
            if !compile_scripts.unwrap_or(false)||script_attachment.is_none()||bsp_audio.is_some()||expected_build_id.as_deref()!=Some(context.build.id.as_str())||expected_source_directory.as_ref()!=Some(&context.tags){return Err("Review new Firefight groups and their controller together against the selected native source; no job was started".into());}
            let reviewed=firefight_source_plan(&state,&project,&context,append.player_profile.is_some())?;
            if &reviewed.request!=append||expected_tag_identity.as_deref()!=Some(reviewed.tag_identity.as_str()){return Err("Firefight source, rules, writer or inventory changed after review; prepare again before building".into());}
        }
        let (settings,tool,invader_info)=working_compiler(&state,&project,&context.build)?;
        if context.build.target=="mcc-cea" {
            verify_compiler_location(&state,&forge_build::ForgeToolchain{hek_directory:settings.hek_directory.clone(),hek_flavor:settings.hek_flavor.clone(),invader_directory:settings.invader_directory.clone(),hek_tags_directory:Some(context.tags.clone())})?;
        }
        let scenario_type=source_scenario_type(&state,&project)?;
        let expected_encounter=native_operations_native::encounter_expectation(&state,&context.source_project,&context.build)?;
        let hud_readback_targets=native_operations_native::hud_readback_targets(&state,&context.source_project,&context.build)?;
        let scenario_squad_readback=native_operations_native::squad_readback_targets(&state,&context.source_project,&context.build,&context.tags,expected_tag_identity.is_some()&&compile_scripts.unwrap_or(false))?;
        let source_project=context.source_project;
        asset_import_native::guard_import_sources(&state,&project)?;
        let mut input=core::working_tags::WorkingTagsInput{mission_hud,hud_readback_targets,scenario_squad_readback,encounter_append,script_attachment,expected_encounter,compile_scripts:compile_scripts.unwrap_or(false),expected_tag_identity,bsp_audio,parent_build:context.build,tags_directory:context.tags,scenario_path:context.scenario_path,scenario_type,tool,invader_info};
        snapshot_project_state(&state,&project,WORKING_TAG_SNAPSHOT_REASON)?;
        let job_id=uuid::Uuid::new_v4().to_string();let cancel=Arc::new(AtomicBool::new(false));
        let mut jobs=lock(&state.jobs)?;if !jobs.is_empty(){return Err("Another build is running; wait for completion or cancel it first".into());}jobs.insert(job_id.clone(),cancel.clone());drop(jobs);
        let jobs_root=state.root.join("jobs");let returned=job_id.clone();let worker_app=app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let state=worker_app.state::<AppState>();
            let cancelled=cancel.clone();
            let result=baboon_native::compilation_source(&state,&source_project,&input.parent_build,&input.tags_directory,cancel.clone()).and_then(|tags|{
                input.tags_directory=tags;
                core::working_tags::run_build_from_tags(&project,&input,&jobs_root,&job_id,cancel,|e|event(&worker_app,e)).map_err(error)
            });
            let result=result.and_then(|record|{
                let library=lock(&state.library)?;let current=library.get(&project_id).map_err(error)?;
                if input.mission_hud.is_some() {
                    // Studio intent is not normally a native fingerprint input.
                    // A HUD transaction must not adopt older text after a user
                    // edits objectives while the background compiler is running.
                    let messages=|value:&Project|->Reply<serde_json::Value>{let messages=core::creative::mission_hud_messages(value.studio.as_ref().map_or(&[][..],|studio|studio.missions.as_slice())).map_err(error)?;serde_json::to_value(messages).map_err(error)};
                    if messages(&current)?!=messages(&project)?{return Err("Mission HUD text changed during compilation. The candidate was not adopted; previous-good source and builds remain intact. Save and prepare a new HUD review.".into());}
                }
                if input.script_attachment.as_ref().is_some_and(|script|script.content.starts_with("; Spark existing-camera cinematic\r\n")) {
                    let take=|value:&Project|->Reply<serde_json::Value>{serde_json::to_value(value.studio.as_ref().map(|studio|(&studio.shots,&studio.cinematic_trigger_volume))).map_err(error)};
                    if take(&current)?!=take(&project)?{return Err("Cinematic take or trigger changed during compilation. The candidate was not adopted; previous-good source and builds remain intact. Save and prepare a new review.".into());}
                }
                library.record_build(&project_id,&record).map_err(error)
            });
            if let Err(mut message)=result{
                // Source/integrity admission may fail before core creates a job
                // receipt. Keep that real outcome in the existing build history;
                // no failed candidate gains an output, hash or launch authority.
                let status=if cancelled.load(std::sync::atomic::Ordering::Relaxed){"cancelled"}else{"failed"};
                let saved=(||->Reply<()>{
                    let record=BuildRecord{id:job_id.clone(),timestamp:chrono::Utc::now().to_rfc3339(),status:status.into(),target:input.parent_build.target.clone(),output:None,sha256:None,message:message.clone(),project_fingerprint:project.fingerprint().map_err(error)?};
                    let library=lock(&state.library)?;let current=library.get(&project_id).map_err(error)?;
                    if !current.builds.iter().any(|known|known.id==job_id){library.record_build(&project_id,&record).map_err(error)?;}
                    Ok(())
                })();
                if let Err(issue)=saved{message.push_str(&format!(" Failed to record this outcome in build history: {issue}"));}
                event(&worker_app,JobEvent{job_id:job_id.clone(),project_id,phase:status.into(),severity:if status=="cancelled"{"warning"}else{"error"}.into(),message,progress:100,timestamp:chrono::Utc::now().to_rfc3339()});
            }
            if let Ok(mut jobs)=state.jobs.lock(){jobs.remove(&job_id);}
            let _=worker_app.emit("spark:library-changed",());
        });
        Ok(returned)
    }).await.map_err(error)?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ListingView {
    listing: Option<servers::CommunityListing>,
    stale: bool,
    refresh_after_unix: u64,
    fetching: bool,
    error: Option<String>,
}

fn listing_view(state: &AppState) -> Reply<ListingView> {
    let workbench = lock(&state.runtime_workbench)?;
    let time = now();
    Ok(ListingView {
        stale: workbench
            .listing
            .as_ref()
            .is_none_or(|l| time >= l.expires_at_unix),
        listing: workbench.listing.clone(),
        refresh_after_unix: time + workbench.listing_gate.seconds_until_refresh(time),
        fetching: workbench.fetching,
        error: workbench.fetch_error.clone(),
    })
}

fn fetch_listing() -> Reply<servers::CommunityListing> {
    let client = reqwest::blocking::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(servers::REQUEST_TIMEOUT_SECONDS))
        .user_agent("Project-Guilty-Spark/0.4 C34 read-only server browser")
        .build()
        .map_err(error)?;
    let response = client
        .get(servers::DELTA_LIST_URL)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .map_err(|_| {
            "Community listing is unavailable. Check the connection and try again after 30 seconds."
                .to_string()
        })?;
    if !response.status().is_success() {
        return Err(format!(
            "Community provider returned HTTP {}. No game server was contacted.",
            response.status().as_u16()
        ));
    }
    if !response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|h| h.to_str().ok())
        .is_some_and(|v| {
            v.split(';')
                .next()
                .is_some_and(|media| media.trim().eq_ignore_ascii_case("application/json"))
        })
    {
        return Err("Community provider returned an unexpected content type; expected JSON".into());
    }
    if response
        .content_length()
        .is_some_and(|size| size > servers::MAX_LISTING_BYTES as u64)
    {
        return Err("Community listing exceeds 1 MiB".into());
    }
    let mut bytes = vec![];
    response
        .take((servers::MAX_LISTING_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(error)?;
    servers::parse_delta_listing(&bytes, now()).map_err(error)
}

#[tauri::command]
pub(super) async fn community_listing(app: tauri::AppHandle, refresh: bool) -> Reply<ListingView> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        if refresh {
            let allowed = {
                let mut workbench = lock(&state.runtime_workbench)?;
                if workbench.fetching || workbench.listing_gate.seconds_until_refresh(now()) > 0 {
                    false
                } else {
                    workbench.listing_gate.begin_refresh(now()).map_err(error)?;
                    workbench.fetching = true;
                    true
                }
            };
            if allowed {
                let result = fetch_listing();
                let mut workbench = lock(&state.runtime_workbench)?;
                workbench.fetching = false;
                match result {
                    Ok(listing) => {
                        workbench.listing = Some(listing);
                        workbench.fetch_error = None;
                    }
                    Err(e) => workbench.fetch_error = Some(e),
                }
            }
        }
        listing_view(&state)
    })
    .await
    .map_err(error)?
}

fn selected_server(state: &AppState, server_id: &str) -> Reply<servers::CommunityServer> {
    let workbench = lock(&state.runtime_workbench)?;
    let listing = workbench
        .listing
        .as_ref()
        .ok_or("Refresh the provider listing before selecting a game")?;
    if now() >= listing.expires_at_unix {
        return Err("This listing expired; refresh before joining".into());
    }
    listing
        .servers
        .iter()
        .find(|s| s.id == server_id)
        .cloned()
        .ok_or("This game is no longer in the current provider listing".into())
}

pub(super) fn client_profile(
    state: &AppState,
    id: runtime::RuntimeId,
) -> Reply<(
    runtime::RuntimeRegistration,
    servers::CommunityClientProfile,
    String,
    String,
    PathBuf,
)> {
    let registration = runtime_registration(state, id)?;
    let installation = runtime::inspect_registration(&registration).map_err(error)?;
    let inventory = runtime::inventory_maps(&registration).map_err(error)?;
    let profile = servers::profile_from_inventory(&registration, &installation, &inventory);
    let executable_sha256 = installation
        .executable_sha256
        .ok_or("The registered executable identity could not be inspected")?;
    use sha2::Digest;
    let mut identities = std::collections::BTreeMap::new();
    for file in &inventory.maps {
        identities.insert(format!("map:{}", file.relative_path), file.sha256.clone());
    }
    for file in &inventory.resources {
        identities.insert(
            format!("resource:{}", file.relative_path),
            file.sha256.clone(),
        );
    }
    identities.insert(
        "registration".into(),
        Some(serde_json::to_string(&registration).map_err(error)?),
    );
    let content_identity = spark_core::hex_bytes(sha2::Sha256::digest(serde_json::to_vec(&identities).map_err(error)?));
    Ok((
        registration,
        profile,
        executable_sha256,
        content_identity,
        installation.data_root,
    ))
}

#[tauri::command]
pub(super) async fn community_join_preflight(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    server_id: String,
    runtime_id: runtime::RuntimeId,
) -> Reply<JoinPreview> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>();let server=selected_server(&state,&server_id)?;
        if !runtime_id.is_native() {
            return Ok(JoinPreview{assessment:servers::JoinAssessment{readiness:servers::JoinReadiness::Blocked,runtime_id,registration_id:String::new(),issues:vec![servers::JoinIssue{code:"wrongRuntime".into(),summary:"Choose a ChupathingyCE or OpenCE installation for this provider. MCC and classic CE clients use different session protocols.".into(),setup_route:"runtimeSetup".into()}],limitations:vec!["The active map/runtime was not switched. Choose its matching provider or explicitly select a community runtime.".into()],connection_outcome:"notObserved".into()},preflight_id:None,executable_sha256:String::new(),data_root:None,expires_at_unix:server.fetched_at_unix+servers::LISTING_TTL_SECONDS});
        }
        let (_,profile,executable_sha256,content_identity,data_root)=client_profile(&state,runtime_id)?;
        let assessment=servers::assess_join(&server,&profile);
        let expires_at_unix=server.fetched_at_unix+servers::LISTING_TTL_SECONDS;
        if now()>=expires_at_unix{return Err("The listing expired during local content inspection; refresh and check again".into());}
        let preflight_id=if assessment.readiness==servers::JoinReadiness::ReadyForRuntimeCheck {
            let id=uuid::Uuid::new_v4().to_string();let mut workbench=lock(&state.runtime_workbench)?;
            if app.get_webview_window(&owner).is_none(){return Err("The requesting window closed during inspection".into());}
            workbench.joins.retain(|_,p|p.expires_at_unix>now() && !(p.owner==owner && p.server_id==server_id));
            if workbench.joins.len()>=32{return Err("Too many pending join previews; wait for an old preview to expire".into());}
            workbench.joins.insert(id.clone(),PendingJoin{owner,runtime_id,registration_id:profile.registration_id.clone(),server_id,executable_sha256:executable_sha256.clone(),content_identity,data_root:data_root.clone(),expires_at_unix});Some(id)
        }else{None};
        Ok(JoinPreview{assessment,preflight_id,executable_sha256,data_root:Some(data_root),expires_at_unix})
    }).await.map_err(error)?
}

fn validate_join_preview(
    preview: &PendingJoin,
    owner: &str,
    server_id: &str,
    runtime_id: runtime::RuntimeId,
    registration_id: &str,
    exe_hash: &str,
    content_identity: &str,
    time: u64,
) -> Reply<()> {
    if preview.owner != owner
        || preview.server_id != server_id
        || preview.runtime_id != runtime_id
        || preview.registration_id != registration_id
        || time >= preview.expires_at_unix
    {
        return Err("Join preview expired or no longer belongs to this window/runtime/game; check requirements again".into());
    }
    if preview.executable_sha256 != exe_hash || preview.content_identity != content_identity {
        return Err("The inspected runtime or content changed after your join preview; check requirements again".into());
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct JoinHandoff {
    process_id: u32,
    status: String,
    detail: String,
}

pub(super) fn campaign_links(project: &Project) -> Vec<String> {
    let mut levels = Vec::new();
    let Some(doc) = project.quick_forge.as_ref().filter(|doc| doc.game_mode == "campaign") else { return levels };
    for action in doc.logic.iter().flat_map(|d| &d.rules).filter(|r| r.enabled).flat_map(|r| &r.actions) {
        if let core::native_logic::Action::FinishMission { next_level: Some(level) } = action {
            if !levels.contains(level) { levels.push(level.clone()); }
        }
    }
    levels
}

fn campaign_output(state: &AppState, project: &Project) -> Reply<(PathBuf, maps::MapHeader, String)> {
    if project.source.is_some() || !project.quick_forge.as_ref().is_some_and(|doc| doc.game_mode == "campaign") {
        return Err("Choose a campaign project.".into());
    }
    let build = current_build(state, project)?;
    let path = build.output.ok_or("Build output missing")?;
    let header = shared_map_header(&path)?;
    if header.scenario_type != 0 { return Err("Rebuild this map as a campaign.".into()); }
    Ok((path, header, build.sha256.ok_or("Build checksum missing")?))
}

pub(super) fn shared_map_source(state: &AppState, project_id: &str, expected_sha256: &str) -> Reply<(PathBuf, maps::MapHeader, Project)> {
    let project = lock(&state.library)?.get(project_id).map_err(error)?;
    let (path, header, sha) = if let Some(source) = &project.source {
        (source.preserved_path.clone(), shared_map_header(&source.preserved_path)?, source.sha256.clone())
    } else {
        campaign_output(state, &project)?
    };
    if sha != expected_sha256 { return Err("The selected map changed. Choose the chapters again.".into()); }
    Ok((path, header, project))
}

fn shared_map_header(path: &std::path::Path) -> Reply<maps::MapHeader> {
    let header = maps::inspect_header(path).map_err(error)?;
    if header.extended || !matches!((header.version, header.scenario_type), (5 | 13 | 609, 1) | (13 | 609, 0)) {
        return Err("Choose an MCC or Custom Edition campaign or an Xbox, Custom Edition or MCC multiplayer map.".into());
    }
    Ok(header)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SharedMapChoice {
    id: String,
    name: String,
    sha256: String,
    version: u32,
    campaign: bool,
    archived: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    destinations: Option<Vec<String>>,
}

#[derive(Default, Serialize)]
pub(super) struct SharedMapChoices {
    title: Option<String>,
    maps: Vec<SharedMapChoice>,
    errors: Vec<String>,
}

/// List preserved inputs or explicitly requested, revision-checked campaign builds. Opening every project in a
/// campaign just to select a chapter would retain all of their tag tables.
#[tauri::command]
pub(super) async fn shared_map_choices(
    app: tauri::AppHandle, ids: Option<Vec<String>>, builds: Option<bool>,
) -> Reply<SharedMapChoices> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut result = SharedMapChoices::default();
        let builds = builds.unwrap_or(false);
        let from_library = ids.is_none() && !builds;
        let mut origins = Vec::new();
        let ids = match ids {
            Some(ids) => ids,
            None => lock(&state.library)?.list().map_err(error)?.into_iter()
                .filter(|e| (builds && e.sha256.is_none()) || (e.scenario_type == Some(0) && matches!(e.version, Some(13 | 609)) && e.sha256.is_some()))
                .map(|e| e.id).collect(),
        };
        let mut seen = std::collections::HashSet::new();
        for id in ids {
            let project = match lock(&state.library)?.get(&id) {
                Ok(project) => project,
                Err(reason) => { result.errors.push(error(reason)); continue; }
            };
            if builds && project.source.is_none() {
                if !project.quick_forge.as_ref().is_some_and(|doc| doc.game_mode == "campaign") { continue; }
                match campaign_output(&state, &project) {
                    Ok((_, header, sha256)) if seen.insert(sha256.clone()) => {
                        let destinations = campaign_links(&project);
                        result.maps.push(SharedMapChoice {
                            id, name: header.name, sha256, version: header.version, campaign: true, archived: false, destinations: Some(destinations),
                        });
                    }
                    Ok(_) => {}
                    Err(reason) => result.errors.push(format!("{}: {reason}", project.title)),
                }
                continue;
            }
            let Some(source) = project.source else {
                result.errors.push(format!("{} needs a compiled map first.", project.title));
                continue;
            };
            if seen.contains(&source.sha256) { continue; }
            match shared_map_header(&source.preserved_path) {
                Ok(header) => {
                    seen.insert(source.sha256.clone());
                    if let Some(origin) = source.archive.clone() { origins.push(origin); }
                    result.maps.push(SharedMapChoice {
                        id, name: header.name, sha256: source.sha256, version: header.version,
                        campaign: header.scenario_type == 0, archived: source.archive.is_some(), destinations: None,
                    });
                }
                Err(reason) => result.errors.push(format!("{}: {reason}",project.title)),
            }
        }
        // Only restore a complete package. Never mix chapters from different archives.
        if from_library && result.errors.is_empty() && origins.len() == result.maps.len() && origins.len() >= 2 {
            let sha = &origins[0].sha256;
            if origins.iter().all(|origin| &origin.sha256 == sha) {
                let archive = lock(&state.library)?.setting::<Option<core::archive::ImportedArchive>>(
                    &format!("archive:{sha}")).map_err(error)?;
                if let Some(package) = archive.filter(|a| a.campaign_title.is_some() && a.maps.len() == origins.len() && &a.sha256 == sha) {
                    let index = |name: &str| package.maps.iter().position(|m| m.entry_path == name);
                    if origins.iter().zip(&result.maps).all(|(origin, map)| {
                        index(&origin.entry_path).is_some() && package.inventory.entries.iter().any(|entry|
                            entry.name == origin.entry_path && entry.sha256.as_ref() == Some(&map.sha256))
                    }) {
                        let order: std::collections::HashMap<_,_> = result.maps.iter().zip(&origins)
                            .map(|(m,o)| (m.id.clone(), index(&o.entry_path))).collect();
                        result.maps.sort_by_key(|m| order[&m.id]);
                        result.title = package.campaign_title;
                    }
                }
            }
        }
        Ok(result)
    }).await.map_err(error)?
}

fn shared_map_client(state: &AppState, runtime_id: runtime::RuntimeId, header: &maps::MapHeader)
    -> Reply<(runtime::RuntimeRegistration, runtime::LaunchPlan, runtime::RuntimeInstallation, Option<PathBuf>)>
{
    if !runtime_id.is_native() { return Err("Select a connected ChupathingyCE, OpenCE or Forerunner client.".into()); }
    let version = header.version;
    let mcc_incompatible = || "This MCC map requires a reviewed Forerunner profile. Choose OpenCE / Forerunner and review the installed game in Games & tools.".to_string();
    if version == 13 && runtime_id != runtime::RuntimeId::OpenCe { return Err(mcc_incompatible()); }
    let registration = runtime_registration(state, runtime_id)?;
    let plan = runtime::prepare_launch(&registration).map_err(error)?;
    if header.scenario_type == 0 {
        if runtime_id != runtime::RuntimeId::OpenCe || plan.profile_interface.as_deref() != Some("forerunner") {
            return Err("Select OpenCE / Forerunner and review your Forerunner installation in Games & tools to play this campaign.".into());
        }
        if version == 609 && runtime::forerunner_registration_startup_selector(&registration, &plan.executable_sha256, &header.name).map_err(error)?.is_none() {
            return Err("This Forerunner version cannot start a shared campaign directly. Update and review it in Games & tools.".into());
        }
    }
    let supports_cache = if version == 13 {
        plan.profile_interface.as_deref() == Some("forerunner")
    } else {
        runtime::supports_map_version(runtime_id, version)
    };
    if !supports_cache {
        return Err(if version == 13 { mcc_incompatible() } else { "This map needs a compatible native multiplayer client.".into() });
    }
    let installed = runtime::inspect_registration(&registration).map_err(error)?;
    let root = fs::canonicalize(&state.root).map_err(error)?;
    if plan.executable.starts_with(root.join("archives")) || plan.executable.starts_with(root.join("Inbox")) {
        return Err("Register a separately installed game. Archived executables are never launched.".into());
    }
    let ce = if version == 609 { Some(runtime_connections::ce_resource_source(state)?) } else { None };
    Ok((registration, plan, installed, ce))
}

#[derive(Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct SharedMapDestination {
    registration_id: String,
    executable_sha256: String,
    data_root: PathBuf,
    mcc_folder: Option<String>,
}

impl SharedMapDestination {
    fn from_launch(registration: &runtime::RuntimeRegistration, plan: &runtime::LaunchPlan, installed: &runtime::RuntimeInstallation, version: u32) -> Self {
        Self { mcc_folder: (version == 13).then(|| core::runtime_content::mcc_map_folder(&installed.data_root).into()),
            registration_id: registration.id.clone(), executable_sha256: plan.executable_sha256.clone(),
            data_root: installed.data_root.clone() }
    }
}

#[tauri::command]
pub(super) async fn installed_campaign_levels(app: tauri::AppHandle, version:u32) -> Reply<Vec<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let registration = runtime_registration(&state, runtime::RuntimeId::OpenCe)
            .map_err(|_| "Connect Forerunner in Games & tools or enter the next map name.".to_owned())?;
        let plan = runtime::prepare_launch(&registration).map_err(error)?;
        if plan.profile_interface.as_deref() != Some("forerunner") {
            return Err("Review Forerunner in Games & tools or enter the next map name.".into());
        }
        let root = registration.data_root.as_deref().unwrap_or(&registration.root);
        core::runtime_content::campaign_destinations(root, version).map_err(error)
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn install_ordered_campaign(
    app: tauri::AppHandle, title: String, chapters: Vec<(String, String)>,
    expected_destination: SharedMapDestination,
) -> Reply<String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !(2..=64).contains(&chapters.len()) { return Err("Select 2–64 campaign maps.".into()); }
        let state = app.state::<AppState>();
        let mut inputs = Vec::new();
        let mut features = Vec::new();
        let (registration, plan, installed, _) = shared_map_client(
            &state, runtime::RuntimeId::OpenCe, &shared_map_source(&state, &chapters[0].0, &chapters[0].1)?.1,
        )?;
        if expected_destination != SharedMapDestination::from_launch(&registration, &plan, &installed, 13) {
            return Err("Forerunner changed. Check the campaign destination again.".into());
        }
        for (id, sha) in chapters {
            let (source, header, _) = shared_map_source(&state, &id, &sha)?;
            if header.version != 13 || header.scenario_type != 0 {
                return Err("Choose MCC campaign maps only.".into());
            }
            let inspection = maps::inspect_map(&source, None).map_err(error)?;
            if inspection.sha256 != sha { return Err(format!("{} changed. Reopen the map.", header.name)); }
            if let Some(required) = core::creative::compiled_extraction_requirements(&source, &inspection).map_err(error)? {
                features.push(required);
            }
            inputs.push((header.name, source, sha));
        }
        if !features.is_empty() {
            let caps = runtime_connections::query_companion_capabilities(&registration.executable, &plan.executable_sha256)?;
            for required in features { caps.require_native_features(&required).map_err(error)?; }
        }
        let folder = core::runtime_content::install_campaign_set(&installed.data_root, &title, &inputs).map_err(error)?;
        let _ = app.emit("spark:runtime-connections-changed", ());
        Ok(folder)
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn check_shared_multiplayer_map(
    app: tauri::AppHandle, runtime_id: runtime::RuntimeId, project_id: String, expected_sha256: String, ordered: Option<bool>,
) -> Reply<SharedMapDestination> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let (_, header, _) = shared_map_source(&state, &project_id, &expected_sha256)?;
        let (registration, plan, installed, _) = shared_map_client(&state, runtime_id, &header)?;
        if header.scenario_type == 0 && ordered != Some(true) {
            core::runtime_content::check_campaign_target(
                &installed.data_root, &header.name, header.version, &expected_sha256,
            ).map_err(error)?;
        }
        Ok(SharedMapDestination::from_launch(&registration, &plan, &installed, header.version))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn install_shared_multiplayer_map(
    app: tauri::AppHandle, runtime_id: runtime::RuntimeId, project_id: String,
    expected_sha256: String, launch: bool, expected_destination: Option<SharedMapDestination>,
) -> Reply<core::runtime_content::PreparedMap> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let (source, header, _) = shared_map_source(&state, &project_id, &expected_sha256)?;
        let (registration, plan, installed, ce) = shared_map_client(&state, runtime_id, &header)?;
        if header.scenario_type == 0 && expected_destination.is_none() {
            return Err("Check the campaign destination before installation.".into());
        }
        if expected_destination.is_some_and(|expected| expected != SharedMapDestination::from_launch(&registration, &plan, &installed, header.version)) {
            return Err("The selected game or content folder changed. Check the shared map again before setup.".into());
        }
        let mut command = registered_runtime_command(&state, &registration, &plan)?;
        if plan.environment.is_empty() { community_data_environment(&mut command, runtime_id, &installed.data_root); }
        // Derive campaign settings from the verified cache, never ZIP-supplied launch options.
        let result = if header.scenario_type == 0 {
            let inspection = maps::inspect_map(&source, None).map_err(error)?;
            if inspection.sha256 != expected_sha256 { return Err("The shared campaign changed. Reopen the package.".into()); }
            let requirements = core::creative::compiled_extraction_requirements(&source, &inspection).map_err(error)?;
            if let Some(features) = &requirements {
                runtime_connections::query_companion_capabilities(&registration.executable, &plan.executable_sha256)?
                    .require_native_features(features).map_err(error)?;
            }
            if header.version == 13 {
                // HALO_START_MAP accepts CE only. Open the MCC chooser through the normal menus.
                command.env_remove("HALO_START_MAP").env("HALO_MENUS", "chupathingy")
                    .env("HALO_EXTRACTION", "false").env("HALO_NET_ONLINE", "false")
                    .env("HALO_NET_JOIN_FROM_CLIPBOARD", "never").env("HALO_NET_FIREFIGHT_ENCOUNTER", "false");
                core::runtime_content::install_mcc_campaign(
                    &installed.data_root, &source, &expected_sha256, &header.name,
                )
            } else {
                let selector = runtime::forerunner_registration_startup_selector(&registration, &plan.executable_sha256, &header.name)
                    .map_err(error)?.ok_or("Review the updated Forerunner installation before playing")?;
                command.env("HALO_START_MAP", selector)
                    .env("HALO_EXTRACTION", if requirements.is_some() { "true" } else { "false" })
                    .env("HALO_NET_ONLINE", "false").env("HALO_NET_JOIN_FROM_CLIPBOARD", "never")
                    .env("HALO_NET_FIREFIGHT_ENCOUNTER", "false").env("HALO_CUSTOM_EDITION", "true");
                core::runtime_content::install_ce_campaign(
                    &installed.data_root, &source, &expected_sha256, &header.name,
                    ce.as_deref().ok_or("Connect Custom Edition for campaign resources")?,
                )
            }
        } else {
            core::runtime_content::install_map_with_resources(
                &installed.data_root, &source, &expected_sha256, &header.name, header.version, ce.as_deref(),
            )
        }.map_err(error)?;
        let _ = app.emit("spark:runtime-connections-changed", ());
        if launch {
            command.spawn().map_err(|reason| format!("The verified map is ready, but the client could not open: {reason}"))?;
        }
        Ok(result)
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn install_downloaded_community_map(app:tauri::AppHandle,server_id:String,runtime_id:runtime::RuntimeId,project_id:String,expected_registration_id:String,expected_data_root:PathBuf,expected_executable_sha256:String)->Reply<core::runtime_content::PreparedMap>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let server=selected_server(&state,&server_id)?;
        if !runtime_id.is_native()||server.map.pack.is_some(){return Err("This engine or map pack needs its own installation workflow".into());}
        let version=match server.map.family{servers::CommunityMapFamily::Xbox=>5,servers::CommunityMapFamily::CustomEdition=>609,_=>return Err("This native map family needs a separately validated conversion".into())};
        let registration=runtime_registration(&state,runtime_id)?;
        let installed=runtime::inspect_registration(&registration).map_err(error)?;
        // Pin setup to the profile inspected before download; switching engines must never redirect a write.
        if registration.id!=expected_registration_id
            || installed.data_root!=fs::canonicalize(&expected_data_root).map_err(error)?
            || installed.executable_sha256.as_deref()!=Some(expected_executable_sha256.as_str()) {
            return Err("The selected engine or content folder changed; check this game's requirements again before installing the map".into());
        }
        let source=lock(&state.library)?.get(&project_id).map_err(error)?.source.ok_or("The selected project has no imported native map")?;
        let ce = if version == 609 { Some(runtime_connections::ce_resource_source(&state)?) } else { None };
        let result=core::runtime_content::install_map_with_resources(&installed.data_root,&source.preserved_path,&source.sha256,&server.map.name,version,ce.as_deref()).map_err(error)?;
        let _=app.emit("spark:runtime-connections-changed",());Ok(result)
    }).await.map_err(error)?
}
#[tauri::command]
pub(super) async fn community_join(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    server_id: String,
    runtime_id: runtime::RuntimeId,
    preflight_id: String,
    confirmed: bool,
) -> Reply<JoinHandoff> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        if !confirmed{return Err("Confirm the selected runtime and game before handing off the invitation".into());}
        let state=app.state::<AppState>();let server=selected_server(&state,&server_id)?;
        let preview={let mut workbench=lock(&state.runtime_workbench)?;if workbench.joins.get(&preflight_id).is_some_and(|preview|preview.owner!=owner){return Err("This join preview belongs to another window".into());}workbench.joins.remove(&preflight_id).ok_or("This join preview expired or was already used; check requirements again")?};
        let (registration,profile,expected_hash,content_identity,data_root)=client_profile(&state,runtime_id)?;
        validate_join_preview(&preview,&owner,&server_id,runtime_id,&registration.id,&expected_hash,&content_identity,now())?;
        if preview.data_root!=data_root{return Err("The selected runtime data folder changed after preview".into());}
        let target=servers::prepare_join(&server,&profile,now()).map_err(error)?;
        let plan=runtime::prepare_launch(&registration).map_err(error)?;
        if maps::hash_file(&plan.executable).map_err(error)?!=expected_hash{return Err("The runtime executable changed during the join check; inspect it again before launching".into());}
        let protected=fs::canonicalize(&state.root).map_err(error)?;
        if plan.executable.starts_with(protected.join("archives")) || plan.executable.starts_with(protected.join("Inbox")){return Err("Imported executables cannot be launched; register a separately installed runtime".into());}
        let mut command=registered_runtime_command(&state,&registration,&plan)?;
        if plan.environment.is_empty(){community_data_environment(&mut command,runtime_id,&data_root);}
        let child=command.current_dir(&plan.cwd).arg(target.argument()).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|_|"The registered game could not start; no connection outcome is available".to_string())?;
        Ok(JoinHandoff{process_id:child.id(),status:"handedOffUnobserved".into(),detail:"The documented invitation was handed to the inspected game. The game must verify the protocol and map, and may require a password in its own UI. Spark has no authenticated game connection observer yet; this is not a successful-join receipt.".into()})
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn mcc_owned_content_probe(
    app: tauri::AppHandle,
    target: content::ProbeTarget,
) -> Reply<content::ContentProbe> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let root = lock(&state.installation)?
            .mcc_path
            .clone()
            .ok_or("Select your owned MCC installation in Settings & tools")?;
        content::probe_installation(&root, target).map_err(error)
    })
    .await
    .map_err(error)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn working_tag_build_snapshot_uses_the_supported_persistence_contract() {
        let directory=tempfile::tempdir().unwrap();
        let project=Project::new("Saved tool edits");
        let snapshot=core::snapshots::create(directory.path(),&project,WORKING_TAG_SNAPSHOT_REASON,10).unwrap();
        let restored=core::snapshots::preview(directory.path(),&project,&snapshot.id,&snapshot.sha256).unwrap();
        assert_eq!(restored.fingerprint().unwrap(),project.fingerprint().unwrap());
        assert_eq!(snapshot.reason,"before-build");
    }
    #[test]
    fn working_receipts_match_native_quickforge_scenario_spelling() {
        assert!(scenario_paths_match(
            "levels/quickforge/c33_collision_acceptance/c33_collision_acceptance",
            "levels\\quickforge\\c33_collision_acceptance\\c33_collision_acceptance"
        ));
        assert!(scenario_paths_match("levels/Test/A", "levels\\test\\a"));
        assert!(!scenario_paths_match("levels/a", "levels/b"));
        assert!(!scenario_paths_match("levels/../a", "levels/a"));
    }
    #[test]
    fn community_launch_binds_the_reviewed_data_and_custom_map_tree() {
        let mut command = Command::new("never-executed");
        let root = Path::new("reviewed-data");
        community_data_environment(&mut command, runtime::RuntimeId::OpenCe, root);
        let environment: std::collections::BTreeMap<_, _> = command
            .get_envs()
            .map(|(key, value)| {
                (
                    key.to_string_lossy().into_owned(),
                    value.map(|v| v.to_string_lossy().into_owned()),
                )
            })
            .collect();
        assert_eq!(
            environment.get("HALO_DATA_ROOT"),
            Some(&Some(root.to_string_lossy().into_owned()))
        );
        assert_eq!(
            environment.get("HALO_CUSTOM_MAPS_ROOT"),
            Some(&Some(
                root.join("custom_maps").to_string_lossy().into_owned()
            ))
        );
    }
    #[test]
    fn startup_scenarios_cannot_inject_engine_commands() {
        assert_eq!(
            console_scenario("levels/test/bloodgulch/bloodgulch").unwrap(),
            "levels\\test\\bloodgulch\\bloodgulch"
        );
        for value in [
            "../escape",
            "levels/a\"\r\nquit",
            "levels/foo;quit",
            "levels/with space/x",
            "C:/game/map",
        ] {
            assert!(console_scenario(value).is_err(), "{value:?}");
        }
    }
    #[test]
    fn native_tool_resources_stage_sapien_markers_without_replacing_working_tags() {
        let temp = tempfile::tempdir().unwrap();
        let kit = temp.path().join("kit");
        let sdk = temp.path().join("sdk");
        let job = temp.path().join("job");
        fs::create_dir_all(kit.join("shaders")).unwrap();
        fs::create_dir(&job).unwrap();
        for name in ["fx.bin", "psh.bin", "vsh.bin"] {
            fs::write(kit.join("shaders").join(name), name.as_bytes()).unwrap();
        }
        for name in SAPIEN_EDITOR_TAGS {
            let path = sdk.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            let class = match path.extension().unwrap().to_str().unwrap() {
                "gbxmodel" => b"mod2",
                "placeholder" => b"plac",
                "bitmap" => b"bitm",
                "shader_model" => b"soso",
                other => panic!("Unexpected native fixture class {other}"),
            };
            let mut tag = [0u8; 65];
            tag[36..40].copy_from_slice(class);
            tag[60..64].copy_from_slice(b"blam");
            fs::write(path, tag).unwrap();
        }
        let custom = SAPIEN_EDITOR_TAGS[0];
        let custom_working = job.join("tags").join(custom);
        fs::create_dir_all(custom_working.parent().unwrap()).unwrap();
        let mut original = fs::read(sdk.join(custom)).unwrap();
        original[64] = 1;
        fs::write(&custom_working, &original).unwrap();
        assert_eq!(tool_resources(&kit, &job, None).unwrap().len(), 3);
        let pins = tool_resources(&kit, &job, Some(&sdk)).unwrap();
        let changed = sdk.join(SAPIEN_EDITOR_TAGS[1]);
        let mut publisher = fs::read(&changed).unwrap();
        publisher[64] = 2;
        fs::write(&changed, &publisher).unwrap();
        assert!(stage_tool_resources(&kit, &job, Some(&sdk), &pins).is_err());
        assert!(!job.join("shaders").exists());

        let refreshed = tool_resources(&kit, &job, Some(&sdk)).unwrap();
        stage_tool_resources(&kit, &job, Some(&sdk), &refreshed).unwrap();
        assert_eq!(fs::read(custom_working).unwrap(), original);
        assert_eq!(fs::read(job.join("tags").join(SAPIEN_EDITOR_TAGS[1])).unwrap(), publisher);
        assert_eq!(fs::read(&changed).unwrap(), publisher);
    }

    #[test]
    fn native_shader_staging_rechecks_kit_and_never_overwrites_other_working_files() {
        let temp=tempfile::tempdir().unwrap();let kit=temp.path().join("kit");let job=temp.path().join("job");
        fs::create_dir_all(kit.join("shaders")).unwrap();fs::create_dir(&job).unwrap();
        for name in ["fx.bin","psh.bin","vsh.bin"]{fs::write(kit.join("shaders").join(name),name.as_bytes()).unwrap();}
        fs::write(kit.join("shaders/unrelated.exe"),b"never copy").unwrap();
        fs::write(kit.join("steam_appid.txt"),b"1532190\r\n").unwrap();
        let pins=tool_resources(&kit,&job,None).unwrap();assert_eq!(pins.len(),4);
        fs::write(kit.join("steam_appid.txt"),b"480").unwrap();
        assert!(stage_tool_resources(&kit,&job,None,&pins).is_err());assert!(!job.join("steam_appid.txt").exists());
        fs::write(kit.join("steam_appid.txt"),b"1532190\r\n").unwrap();
        fs::write(kit.join("shaders/vsh.bin"),b"changed").unwrap();
        assert!(stage_tool_resources(&kit,&job,None,&pins).is_err());assert!(!job.join("shaders").exists());
        fs::write(kit.join("shaders/vsh.bin"),b"vsh.bin").unwrap();
        fs::create_dir(job.join("shaders")).unwrap();fs::write(job.join("shaders/vsh.bin"),b"user data").unwrap();
        assert!(stage_tool_resources(&kit,&job,None,&pins).is_err());
        assert_eq!(fs::read(job.join("shaders/vsh.bin")).unwrap(),b"user data");assert!(!job.join("shaders/fx.bin").exists());
        let clean=temp.path().join("clean-job");fs::create_dir(&clean).unwrap();
        stage_tool_resources(&kit,&clean,None,&pins).unwrap();stage_tool_resources(&kit,&clean,None,&pins).unwrap();
        assert_eq!(fs::read_dir(clean.join("shaders")).unwrap().count(),3);
        for pin in pins{assert_eq!(maps::hash_file(&clean.join(&pin.relative_path)).unwrap(),pin.sha256);assert_eq!(maps::hash_file(&kit.join(&pin.relative_path)).unwrap(),pin.sha256);}
    }
    #[test]
    fn sdk_architecture_is_not_inferred_from_the_mcc_game_process() {
        // The installed official H1A kit is x86; the reviewed MCC game is x64.
        assert!(supported_tool_machine(0x014c));
        assert!(supported_tool_machine(0x8664));
        assert!(!supported_tool_machine(0xaa64));
        assert!(!supported_tool_machine(0));
    }
    #[test]
    fn source_context_cannot_escape_its_job() {
        let temp = tempfile::tempdir().unwrap();
        let inside = temp.path().join("job");
        let other = temp.path().join("other");
        fs::create_dir(&inside).unwrap();
        fs::create_dir(&other).unwrap();
        assert!(owned_child(&inside, &other).is_err());
        assert!(owned_child(&inside, &inside).is_err());
        let file = inside.join("working.scenario");
        fs::write(&file, b"source").unwrap();
        assert_eq!(
            owned_child(&inside, &file).unwrap(),
            fs::canonicalize(file).unwrap()
        );
    }
    #[test]
    fn invitation_consent_is_bound_to_window_runtime_game_and_inspected_content() {
        let preview = PendingJoin {
            owner: "main".into(),
            runtime_id: runtime::RuntimeId::OpenCe,
            registration_id: "registered".into(),
            server_id: "server".into(),
            executable_sha256: "exeA".into(),
            content_identity: "mapsA".into(),
            data_root: PathBuf::from("reviewed-content"),
            expires_at_unix: 130,
        };
        let check = |owner, server, runtime, registration, exe, maps, time| {
            validate_join_preview(
                &preview,
                owner,
                server,
                runtime,
                registration,
                exe,
                maps,
                time,
            )
        };
        assert!(check(
            "main",
            "server",
            runtime::RuntimeId::OpenCe,
            "registered",
            "exeA",
            "mapsA",
            129
        )
        .is_ok());
        assert!(check(
            "main",
            "server",
            runtime::RuntimeId::OpenCe,
            "registered",
            "exeB",
            "mapsA",
            129
        )
        .is_err());
        assert!(check(
            "main",
            "server",
            runtime::RuntimeId::OpenCe,
            "registered",
            "exeA",
            "mapsB",
            129
        )
        .is_err());
        assert!(check(
            "other",
            "server",
            runtime::RuntimeId::OpenCe,
            "registered",
            "exeA",
            "mapsA",
            129
        )
        .is_err());
        assert!(check(
            "main",
            "other",
            runtime::RuntimeId::OpenCe,
            "registered",
            "exeA",
            "mapsA",
            129
        )
        .is_err());
        assert!(check(
            "main",
            "server",
            runtime::RuntimeId::MccSteam,
            "registered",
            "exeA",
            "mapsA",
            129
        )
        .is_err());
        assert!(check(
            "main",
            "server",
            runtime::RuntimeId::OpenCe,
            "changed",
            "exeA",
            "mapsA",
            129
        )
        .is_err());
        assert!(check(
            "main",
            "server",
            runtime::RuntimeId::OpenCe,
            "registered",
            "exeA",
            "mapsA",
            130
        )
        .is_err());
    }
    #[test]
    #[ignore = "Explicit read-only HTTPS provider check; requires internet, never joins a game"]
    fn native_community_https_listing_is_bounded_and_redacted() {
        let listing = fetch_listing().unwrap();
        assert!(listing.servers.len() <= servers::MAX_LISTING_ROWS);
        let encoded = serde_json::to_string(&listing).unwrap();
        assert!(!encoded.contains("\"invite\":"));
        assert!(!encoded.contains("halo://join/"));
        println!(
            "Native HTTPS provider: {} accepted rows, {} rejected; no game contact or join",
            listing.servers.len(),
            listing.rejected_rows
        );
    }
}
