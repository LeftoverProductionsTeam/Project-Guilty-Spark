use notify::Watcher;
use sha2::Digest;
#[path="texture_resources_native.rs"] mod texture_resources_native;
#[path="workspace_windows.rs"] mod workspace_windows;
#[path="workspace_history_native.rs"] mod workspace_history_native;
#[path="megaworld_native.rs"] mod megaworld_native;
#[path="batch_edit_native.rs"] mod batch_edit_native;
#[path="inspection_cache.rs"] mod inspection_cache;
use serde::{Deserialize, Serialize};
use spark_core::{
    self as core, archive, assets, audio, quickforge, forge_build, firefight, tag_exchange,
    build::{self, JobEvent, Toolchain},
    library::{Library, LibraryEntry, ProjectBuildHistory},
    maps::{self, MapInspection, MeshData},
    mcc::{self, ManagedRoot},
    multiplayer,
    project::{self, Asset, BuildRecord, Project},
    runtime,
    steam::{self, Installation},
};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
    io::Read,
    process::Stdio,
};
use tauri::{Emitter, Manager, State};
#[path="shared_editing.rs"] mod shared_editing;
#[path="external_browser.rs"] mod external_browser;
#[path="studio_native_source.rs"] mod studio_native_source;
#[path="runtime_workbench.rs"] mod runtime_workbench;
#[path="external_changes_native.rs"] mod external_changes_native;
#[path="invitations_native.rs"] mod invitations_native;
#[path="community_host_native.rs"] mod community_host_native;
#[path="map_download.rs"] mod map_download;
#[path="director_native.rs"] mod director_native;
#[path="director_recording.rs"]mod director_recording;
#[path="working_tag_changes_native.rs"]mod working_tag_changes_native;
#[path="conversion_resources_native.rs"]mod conversion_resources_native;
#[path="ce_source_recovery_native.rs"]mod ce_source_recovery_native;
#[path="startup_native.rs"]mod startup_native;
#[path="storage_native.rs"]mod storage_native;
#[path="native_resources_native.rs"]mod native_resources_native;
#[path="source_recovery_native.rs"]mod source_recovery_native;
#[path="home_voice_native.rs"]mod home_voice_native;
#[path="asset_sources_native.rs"] mod asset_sources_native;
#[path="asset_import_native.rs"] mod asset_import_native;
#[path="default_materials_native.rs"] mod default_materials_native;
#[path="portability_native.rs"]mod portability_native;
#[path="dependency_install.rs"] mod dependency_install;
#[path="ce_setup.rs"] mod ce_setup;
#[path="runtime_connections.rs"] mod runtime_connections;
#[path="runtime_mods_native.rs"] mod runtime_mods_native;
#[path="ce_host_native.rs"] mod ce_host_native;
#[path="baboon_native.rs"] mod baboon_native;
#[path="native_tag_parser.rs"] mod native_tag_parser;
#[path="native_source_revisions.rs"] mod native_source_revisions;
#[path="native_operations_native.rs"] mod native_operations_native;
#[path="tool_ecosystem_native.rs"] mod tool_ecosystem_native;
#[path="external_companions_native.rs"] mod external_companions_native;
#[path="native_save_evidence.rs"] mod native_save_evidence;
#[path="smart_edit_native.rs"] mod smart_edit_native;
type Reply<T> = std::result::Result<T, String>;
fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    mod_directory:Option<PathBuf>,
    runtime_export_directories:std::collections::BTreeMap<String,PathBuf>,
    native_camera_shortcut:core::live_adapter::camera::Shortcut,
    steam_directory: Option<PathBuf>,
    mcc_directory: Option<PathBuf>,
    invader_directory: Option<PathBuf>,
    resource_directory: Option<PathBuf>,
    metadata_template_directory: Option<PathBuf>,
    native_executable: Option<PathBuf>,
    steam_bridge_directory: Option<PathBuf>,
    steam_bridge_manifest_sha256: Option<String>,
    hek_directory: Option<PathBuf>,
    /// Explicit family selector prevents invoking classic HEK against MCC tags.
    hek_flavor: Option<String>,
    hek_tags_directory: Option<PathBuf>,
    auto_build: bool,
    // Existing preference documents retain their previously enabled shared
    // Inbox. A fresh library opts in explicitly and never imports another
    // profile's MCC Inbox merely because the game was discovered.
    #[serde(default="existing_shared_inbox")]
    watch_shared_mcc_inbox: bool,
    preferred_halo:Option<runtime::RuntimeId>,
    onboarding_completed:bool,
    snapshot_interval_minutes:u32,
    snapshot_retention:usize,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            mod_directory:None,
            runtime_export_directories:Default::default(),
            native_camera_shortcut:Default::default(),
            steam_directory: None,
            mcc_directory: None,
            invader_directory: None,
            resource_directory: None,
            metadata_template_directory: None,
            native_executable: None,
            steam_bridge_directory: None,
            steam_bridge_manifest_sha256: None,
            hek_directory: None,
            hek_flavor: None,
            hek_tags_directory: None,
            auto_build: true,
            watch_shared_mcc_inbox: false,
            preferred_halo:None,
            onboarding_completed:false,
            snapshot_interval_minutes:10,
            snapshot_retention:project::DEFAULT_AUTOMATIC_BACKUP_RETENTION,
        }
    }
}
fn existing_shared_inbox()->bool{true}
impl Settings {
    fn preserve_live_preferences(&mut self,previous:&Self) {
        self.native_camera_shortcut=previous.native_camera_shortcut.clone();
        self.mod_directory=previous.mod_directory.clone();
        self.runtime_export_directories=previous.runtime_export_directories.clone();
    }
    fn tools(&self) -> Toolchain {
        Toolchain {
            invader_directory: self.invader_directory.clone(),
            resource_directory: self.resource_directory.clone(),
            h1a_directory:if self.hek_flavor.as_deref()==Some("h1aEk"){self.hek_directory.clone()}else{None},
            base_tags_directory:if self.hek_flavor.as_deref()==Some("h1aEk"){self.hek_tags_directory.clone().or_else(||self.hek_directory.as_ref().map(|p|p.join("tags")))}else{None},
        }
    }
}
#[cfg(test)]
mod preference_tests {
    use super::Settings;
    #[test]
    fn stale_settings_form_preserves_folder_choices_owned_by_live_commands() {
        let mut current=Settings::default();current.mod_directory=Some(std::path::PathBuf::from("selected-mod-folder"));
        current.runtime_export_directories.insert("openCe".into(),"selected-export-folder".into());
        let mut stale=Settings::default();stale.snapshot_retention=5;stale.preserve_live_preferences(&current);
        assert_eq!(stale.mod_directory,current.mod_directory);assert_eq!(stale.runtime_export_directories,current.runtime_export_directories);assert_eq!(stale.snapshot_retention,5);
        assert_eq!(Settings::default().snapshot_retention,0);
    }
}
struct AppState {
    root: PathBuf,
    library: Mutex<Library>,
    settings: Mutex<Settings>,
    settings_write:Mutex<()>,
    installation: Mutex<Installation>,
    managed: Mutex<Option<ManagedRoot>>,
    watcher: Mutex<Option<notify::RecommendedWatcher>>,
    inspections: Mutex<inspection_cache::InspectionCache>,
    jobs: Mutex<HashMap<String, Arc<AtomicBool>>>,
    logs: Mutex<Vec<JobEvent>>,
    diagnostics: Mutex<Vec<String>>,
    live_mcc: Mutex<Option<crate::live_mcc::Session>>,
    forge_session: Mutex<Option<shared_editing::Session>>,
    forge_live: Mutex<Option<ForgeLiveSession>>,
    document_owners: Mutex<HashMap<String,String>>,
    workspace_windows: Mutex<workspace_windows::WindowState>,
    window_history: Mutex<core::workspace_history::Session>,
    runtime_workbench: Mutex<runtime_workbench::WorkbenchState>,
    external_changes: Mutex<external_changes_native::ExternalChangesState>,
    invitations: Mutex<invitations_native::InvitationsState>,
    community_hosts: Mutex<community_host_native::CommunityHostState>,
    ce_hosts: Mutex<ce_host_native::HostRegistry>,
    map_downloads: map_download::DownloadRegistry,
    dependency_install: Mutex<dependency_install::DependencyInstallState>,
    director:Mutex<director_native::DirectorState>,
    recordings:Mutex<director_recording::RecordingState>,
    working_tag_changes:Mutex<working_tag_changes_native::WorkingTagChangesState>,
    conversion_repairs:Mutex<conversion_resources_native::RepairState>,
    ce_recovery:Mutex<ce_source_recovery_native::RecoveryState>,
    startup:startup_native::Startup,
    asset_sources:Mutex<asset_sources_native::Catalog>,
    home_voice:Mutex<home_voice_native::LaunchState>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Bootstrap {
    api_version: u32,
    discovering_installations: bool,
    memory_first: bool,
    application_version: &'static str,
    installation: Installation,
    managed: Option<ManagedRoot>,
    settings: Settings,
    entries: Vec<LibraryEntry>,
    data_directory: PathBuf,
    inbox_directory: PathBuf,
    diagnostics: Vec<String>,
    logs: Vec<JobEvent>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenProject {
    project: Project,
    inspection: Option<Arc<MapInspection>>,
}
impl OpenProject {
    // Automatic sound and MCC pack discovery update project bindings only.
    // Callers without this exact inspection still receive the complete map.
    fn resource_update(project: Project, inspection: Arc<MapInspection>, known: Option<&str>) -> Self {
        let unchanged = known == Some(inspection.sha256.as_str());
        Self { project, inspection: (!unchanged).then_some(inspection) }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportFailure {
    path: PathBuf,
    message: String,
}
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportReport {
    projects: Vec<OpenProject>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    library_project_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    campaign_title: Option<String>,
    failures: Vec<ImportFailure>,
}
// Existing native integrations retain their array/error interface. The studio
// requests the structured result so one rejected item cannot hide valid maps.
#[derive(Serialize)]
#[serde(untagged)]
enum ImportResponse {
    Report(ImportReport),
    Projects(Vec<OpenProject>),
}
fn collect_imports(
    paths: Vec<PathBuf>,
    library_only: bool,
    mut import: impl FnMut(&Path) -> Reply<Vec<OpenProject>>,
) -> ImportReport {
    let mut report = ImportReport::default();
    let mut seen = std::collections::HashSet::new();
    for path in paths {
        match import(&path) {
            Ok(projects) if library_only => report.library_project_ids.extend(
                projects.into_iter().map(|open| open.project.id).filter(|id| seen.insert(id.clone())),
            ),
            Ok(projects) => report.projects.extend(projects),
            Err(message) => report.failures.push(ImportFailure { path, message }),
        }
    }
    report
}
fn import_response(report: ImportReport, include_report: bool) -> Reply<ImportResponse> {
    if include_report { return Ok(ImportResponse::Report(report)); }
    if !report.failures.is_empty() {
        return Err(format!("Imported {} project(s); {} file(s) were rejected. Successfully imported projects are preserved in the library.\n{}",
            report.projects.len(), report.failures.len(), report.failures.iter().map(|failure|format!("{}: {}",failure.path.display(),failure.message)).collect::<Vec<_>>().join("\n")));
    }
    Ok(ImportResponse::Projects(report.projects))
}
#[cfg(test)]
mod import_batch_tests {
    use super::*;
    #[test]
    fn native_batch_returns_valid_documents_and_each_rejection_independently() {
        let root=tempfile::tempdir().unwrap();let library=Library::open(&root.path().join("library")).unwrap();
        let good=root.path().join("valid.gsproject");let bad=root.path().join("broken.gsproject");
        project::save_project(&good,&Project::new("Batch source")).unwrap();fs::write(&bad,b"invalid descriptor").unwrap();
        let paths=vec![bad.clone(),good.clone(),root.path().join("missing.gsproject")];
        let report=collect_imports(paths,false,|path|library.import_project(path).map(|project|vec![OpenProject{project,inspection:None}]).map_err(error));
        assert_eq!(report.projects.len(),1);assert_eq!(report.projects[0].project.title,"Batch source");
        assert_eq!(report.failures.len(),2);assert_eq!(report.failures[0].path,bad);
        assert!(report.failures.iter().all(|failure|!failure.message.is_empty()));
        assert_eq!(library.list().unwrap().len(),1);assert_eq!(fs::read(&bad).unwrap(),b"invalid descriptor");
        let json=serde_json::to_value(import_response(report,true).unwrap()).unwrap();
        assert_eq!(json["projects"].as_array().unwrap().len(),1);assert_eq!(json["failures"].as_array().unwrap().len(),2);
        assert_eq!(project::load_project(&good).unwrap().title,"Batch source");
    }
    #[test]
    fn large_batches_retain_library_ids_and_individual_rejections() {
        let root = tempfile::tempdir().unwrap();
        let library = Library::open(&root.path().join("library")).unwrap();
        let mut paths = Vec::new();
        for index in 0..24 {
            let title = format!("Source {index}");
            let path = root.path().join(format!("{title}.gsproject"));
            project::save_project(&path, &Project::new(&title)).unwrap();
            paths.push(path);
        }
        let rejected = root.path().join("bad.gsproject");
        paths.insert(4, rejected.clone());
        let report = collect_imports(paths, true, |path| {
            library.import_project(path).map(|project| vec![OpenProject { project, inspection: None }]).map_err(error)
        });
        assert!(report.projects.is_empty());
        assert_eq!(report.library_project_ids.len(), 24);
        assert_eq!(library.list().unwrap().len(), 24);
        assert_eq!(report.failures.len(), 1);
        assert_eq!(report.failures[0].path, rejected);
    }
    #[test]
    fn rejected_and_cancelled_batches_and_existing_array_interface_are_unambiguous() {
        let report=collect_imports(vec![PathBuf::from("missing.map")],false,|_|Err("Missing original".into()));
        let json=serde_json::to_value(import_response(report,true).unwrap()).unwrap();
        assert!(json["projects"].as_array().unwrap().is_empty());assert_eq!(json["failures"][0]["message"],"Missing original");
        let rejected=collect_imports(vec![PathBuf::from("missing.map")],false,|_|Err("Missing original".into()));
        assert!(import_response(rejected,false).is_err());
        assert_eq!(serde_json::to_value(import_response(ImportReport::default(),false).unwrap()).unwrap(),serde_json::json!([]));
        let cancelled=serde_json::to_value(import_response(ImportReport::default(),true).unwrap()).unwrap();
        assert_eq!(cancelled,serde_json::json!({"projects":[],"failures":[]}));
    }
}
fn lock<T>(m: &Mutex<T>) -> Reply<std::sync::MutexGuard<'_, T>> {
    m.lock()
        .map_err(|_| "Application state lock was interrupted; restart Guilty Spark".into())
}
fn editing_tools(state: &AppState, project: &Project) -> Reply<Toolchain> {
    let mut tools = lock(&state.settings)?.tools();
    if tools.invader_directory.is_none(){tools.invader_directory=find_local_invader(state);}
    if let Some(id)=&project.active_build_target{
        let target=project.build_targets.iter().find(|t|&t.id==id).ok_or("Selected conversion target is missing")?;
        tools.h1a_directory=if target.hek_flavor.as_deref()==Some("h1aEk"){target.hek_directory.clone()}else{None};tools.base_tags_directory=target.tags_directory.clone();
        tools.invader_directory=target.invader_directory.clone().or(tools.invader_directory);
    }
    if let Some(resources) = project
        .source
        .as_ref()
        .and_then(|s| s.resource_directory.clone())
    {
        tools.resource_directory = Some(resources);
    }
    Ok(tools)
}
/// Find an already installed suite in nearby, fixed tool folders. Discovery
/// never downloads or runs anything and never replaces a user's chosen suite.
/// Native extraction still validates executable/source identities per job.
fn find_local_invader(state:&AppState)->Option<PathBuf>{
    let mut anchors=vec![state.root.clone()];
    if let Ok(library)=state.library.lock(){if let Ok(registrations)=library.setting::<Vec<runtime::RuntimeRegistration>>("runtimeRegistrations"){anchors.extend(registrations.into_iter().map(|r|r.root));}}
    if let Ok(directory)=std::env::current_dir(){anchors.push(directory);}
    if let Ok(executable)=std::env::current_exe(){if let Some(directory)=executable.parent(){anchors.push(directory.to_path_buf());}}
    let mut seen=std::collections::HashSet::new();
    for anchor in anchors {for parent in anchor.ancestors().take(10).filter(|p|p.parent().is_some()) {
        for suffix in ["tools/invader", "tools/invader-expanded-sky"] {
            let candidate=parent.join(suffix);
            if !seen.insert(candidate.clone())||!candidate.is_dir()||core::reject_links(&candidate).is_err(){continue;}
            let names=if cfg!(windows){["invader-extract.exe","invader-info.exe","invader-build.exe"]}else{["invader-extract","invader-info","invader-build"]};
            let valid=names.iter().all(|name|{
                let binary=candidate.join(name);
                dependency_install::invader_tool_identity(&binary).is_ok()
            });
            if valid{return Some(candidate);}
        }
    }}None
}
fn project_tools(state:&AppState,project:&Project)->Reply<Toolchain>{
    if core::megaworld_build::selected(project)||build::selected_ce_source(project){return editing_tools(state,project);}
    if let Some(target)=project.active_build_target.as_ref().and_then(|id|project.build_targets.iter().find(|t|&t.id==id)){if target.runtime_id!=runtime::RuntimeId::MccSteam||target.builder!="h1a-tool"||target.hek_flavor.as_deref()!=Some("h1aEk"){return Err("Imported map conversion currently targets MCC using H1A Tool. CE source authoring has its own QuickForge target.".into());}}
    editing_tools(state,project)
}
fn bounded_read(path: &Path, limit: u64) -> Reply<Vec<u8>> {
    use std::io::Read;
    core::reject_links(path).map_err(error)?;
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(error)?
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(error)?;
    if bytes.len() as u64 > limit {
        return Err("File exceeds the supported read limit".into());
    }
    Ok(bytes)
}
fn verified_build(state: &AppState, project: &Project, id: &str) -> Reply<BuildRecord> {
    verify_build_for_revision(state,project,id,&project.fingerprint().map_err(error)?)
}
fn verify_build_for_revision(state:&AppState,project:&Project,id:&str,fingerprint:&str)->Reply<BuildRecord>{
    uuid::Uuid::parse_str(id).map_err(error)?;
    if !project
        .builds
        .iter()
        .any(|b| b.id == id && b.status == "validated")
    {
        return Err("Build does not belong to this project's validated history".into());
    }
    let dir = state.root.join("jobs").join(id);
    let record: BuildRecord =
        serde_json::from_slice(&bounded_read(&dir.join("receipt.json"), 1024 * 1024)?)
            .map_err(error)?;
    if record.id != id
        || record.status != "validated"
        || record.project_fingerprint != fingerprint
    {
        return Err(
            "Build is stale or its receipt is invalid; rebuild the current saved project".into(),
        );
    }
    let output = record.output.as_ref().ok_or("Build has no output")?;
    core::reject_links(output).map_err(error)?;
    if output.parent().map(fs::canonicalize).transpose().map_err(error)?
        != Some(fs::canonicalize(dir.join("output")).map_err(error)?)
        || Some(maps::hash_file(output).map_err(error)?) != record.sha256
    {
        return Err("Build output integrity failed".into());
    }
    Ok(record)
}
#[tauri::command]
async fn open_built_map(app:tauri::AppHandle,project_id:String,build_id:String)->Reply<OpenProject>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        let mut source=lock(&state.library)?.get(&project_id).map_err(error)?;
        let build=match verified_build(&state,&source,&build_id){Ok(build)=>build,Err(original)=>{
            if source.builds.iter().any(|b|b.id==build_id&&core::smart_edit::is_direct_target(&b.target)) {
                source=smart_edit_native::output_snapshot(&state,&source,&build_id)?;
            }else{
                if !state.root.join("jobs").join(&build_id).join("studio-binding.json").is_file(){return Err(original);}
                source=shared_editing::build_snapshot(&state,&source,&build_id)?;
            }
            verified_build(&state,&source,&build_id)?
        }};
        let inherited_tools=project_tools(&state,&source).ok();
        // Native revisions consult library settings. Resolve before taking the
        // import lock so opening a compiled map cannot recursively lock it.
        let connected_tags = if matches!(build.target.as_str(), "gbx-custom" | "mcc-cea") && source.bsp_assembly.is_some() {
            core::megaworld_build::extension_tags(&state.root.join("jobs").join(&build.id), &build).map_err(error)?
        } else { None };
        let inherited_tags = if build.target == "mcc-cea" {
            connected_tags.clone().or_else(|| runtime_workbench::compiled_tags(&state, &source, &build).ok())
        } else { None };
        let inherited_ce_target = if build.target == "gbx-custom" {
            connected_tags.clone().and_then(|tags| {
                let mut target = source.build_targets.iter()
                    .find(|target| Some(&target.id) == source.active_build_target.as_ref())?.clone();
                target.id = uuid::Uuid::new_v4().to_string();
                target.name = "Compiled CE world".into();
                target.tags_directory = Some(tags);
                Some(target)
            })
        } else { None };
        let direct_copy=core::smart_edit::is_direct_target(&build.target);
        let spatial_copy=build.target=="ce-spatial";
        let direct_resources=if direct_copy||spatial_copy{source.source.as_ref().and_then(|native|native.resource_directory.clone())}else{None};
        let library=lock(&state.library)?;
        let entries=library.list().map_err(error)?;
        let existed=entries.iter().any(|e|e.sha256.as_deref()==build.sha256.as_deref());
        let(mut project,inspection)=library.import_map(build.output.as_ref().ok_or("Build output is missing")?,direct_resources.as_deref()).map_err(error)?;
        if !existed{
            if direct_copy||spatial_copy{core::smart_edit::bind_copy_resources(&source,&mut project,&inspection).map_err(error)?;}
            let label=|value:&str|value.chars().filter(|c|c.is_alphanumeric()).flat_map(char::to_lowercase).collect::<String>();
            let mut base=if let Some(assembly)=&source.bsp_assembly{
                if label(&source.title).contains(&label(&assembly.donor_title)){format!("{} · compiled",source.title)}else{format!("{} + {} · compiled",source.title,assembly.donor_title)}
            }else{format!("{} · {}",source.title,if spatial_copy{"spatial copy"}else if direct_copy{"edited copy"}else{"compiled"})};
            while base.len()>180{base.pop();}
            let mut title=base.clone();let mut ordinal=2;
            while entries.iter().any(|e|e.title==title){title=format!("{base} ({ordinal})");ordinal+=1;}
            project.title=title;
        }
        let mut bound_mcc_source = false;
        if build.target == "mcc-cea" && inspection.header.version == 13 {
            if let Some(tags) = inherited_tags {
                let scenario = core::safe_relative(&format!("{}.scenario", inspection.scenario_path)).map_err(error)?;
                if tags.is_dir() && tags.join(scenario).is_file() {
                    core::reject_links(&tags).map_err(error)?;
                    if let Some(tools) = inherited_tools {
                        if let Some(kit) = tools.h1a_directory {
                            bound_mcc_source = project.bind_compiled_mcc_tags(kit, tags, tools.invader_directory).map_err(error)?;
                        }
                    }
                }
            }
        }
        let inherited_routes = (build.target == "gbx-custom" || (build.target == "mcc-cea" && connected_tags.is_some()))
            && project.inherited_bsp_connections.is_empty()
            && source.bsp_assembly.is_some();
        if inherited_routes {
            project.inherited_bsp_connections.clone_from(&source.inherited_bsp_connections);
            if let Some(mut plan) = source.bsp_assembly.clone() {
                if project.inherited_bsp_connections.is_empty() && plan.atlas_origin.is_none() {
                    if let (Some(parent), Some(layout)) = (&source.source, &source.megaworld_layout) {
                        plan.atlas_origin = core::bsp_assembly::legacy_atlas_origin(parent, layout, &plan);
                    }
                }
                if plan.rebuild_native_connector {
                    let matches = project.inherited_bsp_connections.iter_mut().filter(|prior| plan.matches_inherited_connector(prior)).collect::<Vec<_>>();
                    let [prior] = matches.try_into().map_err(|_| "The rebuilt route must replace exactly one inherited connector")?;
                    plan.rebuild_native_connector = false;
                    *prior = plan;
                } else {
                    project.inherited_bsp_connections.push(plan);
                }
            }
            if project.megaworld_layout.is_none() {
                project.megaworld_layout.clone_from(&source.megaworld_layout);
            }
        }
        let mut bound_ce_source = false;
        if project.build_targets.is_empty() && project.active_build_target.is_none() {
            if let Some(target) = inherited_ce_target {
                project.active_build_target = Some(target.id.clone());
                project.build_targets.push(target);
                bound_ce_source = true;
            }
        }
        if !existed || inherited_routes || bound_ce_source || bound_mcc_source {
            library.save(&project,Some(&inspection)).map_err(error)?;
        }
        // Every open-built-map entrypoint publishes the new library identity,
        // including Smart Edit in tag/object drawers. Release the library lock
        // before listeners request the refreshed source list.
        drop(library);
        if !existed { let _=app.emit("spark:library-changed",()); }
        Ok(OpenProject{project,inspection:Some(Arc::new(inspection))})
    }).await.map_err(error)?
}
fn current_build(state: &AppState, project: &Project) -> Reply<BuildRecord> {
    current_build_matching(state,project,None)
}
fn current_native_build(state:&AppState,project:&Project)->Reply<BuildRecord> {
    current_build_matching(state,project,Some("mcc-cea"))
}
fn current_build_matching(state:&AppState,project:&Project,target:Option<&str>)->Reply<BuildRecord> {
    let mut message = "No validated build of the current saved project is available".to_string();
    for build in project
        .builds
        .iter()
        .rev()
        .filter(|b| b.status == "validated" && target.is_none_or(|t|b.target==t))
    {
        match verified_build(state, project, &build.id) {
            Ok(record) => return Ok(record),
            Err(e) => message = e,
        }
    }
    Err(message)
}
fn inspect(state: &AppState, p: &Project) -> Reply<Arc<MapInspection>> {
    if let Some(i) = lock(&state.inspections)?.get(&p.id) {
        let source=p.source.as_ref().ok_or("This is an asset workspace without a Halo map")?;
        core::source_identity::validate(source,&i).map_err(error)?;
        return Ok(i.clone());
    }
    let source = p
        .source
        .as_ref()
        .ok_or("This is an asset workspace without a Halo map")?;
    let settings = lock(&state.settings)?.clone();
    let resources = source
        .resource_directory
        .as_deref()
        .or(settings.resource_directory.as_deref())
        .or(source.original_path.parent());
    let mut inspected = maps::inspect_map(&source.preserved_path, resources).map_err(error)?;
    inspected.header.extended |= source
        .original_path
        .extension()
        .is_some_and(|x| x.eq_ignore_ascii_case("yelo"));
    let i = Arc::new(inspected);
    if i.sha256 != source.sha256 {
        return Err(
            "Preserved source checksum changed. Restore the original map before continuing.".into(),
        );
    }
    core::source_identity::validate(source,&i).map_err(error)?;
    lock(&state.inspections)?.insert(p.id.clone(), i.clone());
    Ok(i)
}
#[tauri::command]
async fn hrec_map_identity(app: tauri::AppHandle, project_id: String, expected_sha: String) -> Reply<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let p = lock(&state.library)?.get(&project_id).map_err(error)?;
        let source = p.source.as_ref().ok_or("Open a preserved Halo map first.")?;
        if source.sha256 != expected_sha {
            return Err("The open map changed. Reopen the take on the matching map.".into());
        }
        core::hrec::recording_hash(&source.preserved_path, &source.sha256).map_err(error)
    }).await.map_err(error)?
}

/// Extract only a selected internal bitmap's top mip from a preserved cache.
/// The source SHA is checked against the inspection and a fresh read; source
/// maps and resource maps are never written to or silently read elsewhere.
#[tauri::command]
async fn inspect_source_appearance(app:tauri::AppHandle,project_id:String,bsp_index:Option<usize>,cluster_index:Option<usize>)->Reply<core::appearance::SourceAppearance>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let p=lock(&state.library)?.get(&project_id).map_err(error)?;
        let source=p.source.as_ref().ok_or("Project has no preserved Halo source")?;let inspection=inspect(&state,&p)?;
        core::appearance::inspect_bsp_cluster(&source.preserved_path,&source.sha256,&inspection,bsp_index,cluster_index).map_err(error)
    }).await.map_err(error)?
}

#[tauri::command]
async fn bsp_assembly_options(app:tauri::AppHandle,project_id:String,assembly_project_id:Option<String>)->Reply<Vec<serde_json::Value>>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        let referenced=if let Some(id)=assembly_project_id {let owner=lock(&state.library)?.get(&id).map_err(error)?;core::bsp_assembly::referenced_donor(&owner,&project_id).map_err(error)?}else{None};
        let p=if let Some(donor)=referenced{donor}else{lock(&state.library)?.get(&project_id).map_err(error)?};
        let i=inspect(&state,&p)?;Ok(i.mesh.parts.iter().enumerate().map(|(index,p)|serde_json::json!({"index":index,"name":p.name,"triangles":p.index_count/3})).collect())
    }).await.map_err(error)?
}
#[tauri::command]
async fn plan_bsp_assembly(app:tauri::AppHandle,project_id:String,donor_project_id:String,donor_bsp_index:usize,terrain_seam:Option<bool>,edges:Option<[core::bsp_assembly::SeamEdge;2]>,direction_degrees:Option<f64>,base_bsp_index:Option<usize>,regional_preset:Option<core::bsp_assembly::RegionalConnectionPreset>,atlas_connection:Option<[String;2]>,atlas_passage:Option<core::bsp_assembly::AtlasPassage>,fit_neighbor:Option<bool>)->Reply<core::bsp_assembly::BspAssembly>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let base=lock(&state.library)?.get(&project_id).map_err(error)?;let donor=if let Some(donor)=core::bsp_assembly::referenced_donor(&base,&donor_project_id).map_err(error)?{donor}else{lock(&state.library)?.get(&donor_project_id).map_err(error)?};
        // Planning uses the original compiled geometry. Build preflight still
        // requires the matching editable dependencies for a native rebuild.
        let tags = base.bsp_assembly.as_ref()
            // An empty saved path explicitly selects recovery from the original donor.
            .filter(|plan|plan.donor_project_id==donor_project_id)
            .map(|plan|plan.donor_tags_directory.clone())
            .or(editing_tools(&state,&donor)?.base_tags_directory)
            .unwrap_or_default();
        let i=inspect(&state,&base)?;let j=inspect(&state,&donor)?;if let Some(edges)=edges {
            let plan=base.bsp_assembly.as_ref().filter(|p|p.donor_project_id==donor_project_id&&p.donor_bsp_index==donor_bsp_index).ok_or("Apply the current donor connection before adding edge-selected sections")?;
            return core::bsp_assembly::append_edge_section(&base.source.as_ref().ok_or("Original destination source unavailable")?.preserved_path,&i,plan,edges).map_err(error);
        }
        if let Some([from, to]) = atlas_connection {
            let layout = base.megaworld_layout.as_ref().ok_or("Save the Atlas layout first")?;
            let (from, to) = layout.connection(&from, &to).map_err(error)?;
            if to.bsp_index != donor_bsp_index || regional_preset.is_some() {
                return Err("Choose the native source BSP and connection type from Atlas".into());
            }
            if let Some((surface, interior, access)) = core::megaworld::surface_access_for(from, to) {
                let cover = megaworld_native::review_atlas_sources(&state, surface, interior, access.roof_clearance)?;
                if cover.cover_z.is_none() || cover.suggested_translation_z.is_some() {
                    return Err("The saved surface link needs full native roof cover. Review terrain cover again or move the underground region.".into());
                }
            }
            return core::bsp_assembly::plan_atlas_passage(
                &base, &i, &donor, &j, from, to, tags, terrain_seam.unwrap_or(false), atlas_passage, fit_neighbor.unwrap_or(false),
            ).map_err(error);
        }
        if atlas_passage.is_some() { return Err("Select both source regions in Atlas before choosing a passage shape".into()); }
        if terrain_seam.unwrap_or(false) {
            if regional_preset.is_some() {return Err("Choose adjacent terrain or a separate native connector".into());}
            return core::bsp_assembly::plan_terrain(&base,&i,&donor,&j,donor_bsp_index,tags).map_err(error);
        }
        core::bsp_assembly::plan_from_bsp(&base,&i,&donor,&j,base_bsp_index.unwrap_or(0),donor_bsp_index,tags,direction_degrees.unwrap_or(0.),regional_preset).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn create_megaworld_project(app:tauri::AppHandle,title:String,base_project_id:String,donor_project_id:String,donor_bsp_index:usize,terrain_seam:Option<bool>)->Reply<OpenProject>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        if base_project_id==donor_project_id{return Err("Choose two different source regions".into());}
        let (base,donor)={let library=lock(&state.library)?;(library.get(&base_project_id).map_err(error)?,library.get(&donor_project_id).map_err(error)?)};
        let i=inspect(&state,&base)?;let j=inspect(&state,&donor)?;
        let mut project=core::bsp_assembly::source_project(&title,&base,&i).map_err(error)?;
        let source=donor.source.as_ref().ok_or("The donor has no native source map")?;
        core::library::validate_local_input_path(&source.preserved_path).map_err(error)?;core::reject_links(&source.preserved_path).map_err(error)?;
        if ![6,7,13,609].contains(&source.cache_version)||j.header.scenario_type!=1{return Err("Choose a supported multiplayer donor source".into());}
        if maps::hash_file(&source.preserved_path).map_err(error)?!=source.sha256{return Err("The donor source changed; no world was created".into());}
        let tags=editing_tools(&state,&donor)?.base_tags_directory.unwrap_or_default();
        let plan = if terrain_seam.unwrap_or(false) {
            core::bsp_assembly::plan_terrain(&project, &i, &donor, &j, donor_bsp_index, tags)
        } else {
            core::bsp_assembly::plan(&project, &i, &donor, &j, donor_bsp_index, tags)
        };
        project.bsp_assembly = Some(plan.map_err(error)?);
        // The session library owns this new identity. No donor edit, source copy,
        // permanent descriptor or compiler workspace is created by New.
        lock(&state.library)?.save(&project,Some(&i)).map_err(error)?;
        lock(&state.inspections)?.insert(project.id.clone(),i.clone());
        Ok(OpenProject{project,inspection:Some(i)})
    }).await.map_err(error)?
}
#[tauri::command]
async fn open_bsp_assembly_donor(
    app:tauri::AppHandle, project_id:String, donor_project_id:String, donor_source_sha256:String,
)->Reply<OpenProject>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        let owner=lock(&state.library)?.get(&project_id).map_err(error)?;
        if owner.source.is_none() || owner.id==donor_project_id {
            return Err("Choose a different donor for this native source map".into());
        }
        let donor=match core::bsp_assembly::referenced_donor(&owner,&donor_project_id).map_err(error)? {
            Some(donor) => donor,
            None => lock(&state.library)?.get(&donor_project_id).map_err(error)?,
        };
        let source=donor.source.as_ref().ok_or("Donor has no compiled map source")?;
        if source.sha256!=donor_source_sha256 {
            return Err("The selected donor source changed. Review the connection again.".into());
        }
        // Existing preview documents are RAM-only and use their own identity.
        // Never adopt the saved donor UUID or overwrite its editable document.
        let (preview,inspection)=lock(&state.library)?.preview_source(source).map_err(error)?;
        if inspection.sha256!=source.sha256{return Err("Donor source changed during preview admission".into());}
        let inspection = Arc::new(inspection);
        lock(&state.inspections)?.insert(preview.id.clone(), Arc::clone(&inspection));
        Ok(OpenProject{project:preview,inspection:Some(inspection)})
    }).await.map_err(error)?
}
#[tauri::command]
async fn inspect_native_bsp_transitions(
    app: tauri::AppHandle, project_id: String, source_sha256: String,
) -> Reply<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let source = project.source.as_ref().ok_or("Open a compiled CE609 or MCC13 source map")?;
        if source.sha256 != source_sha256 {
            return Err("The source map changed. Reopen its native BSP transition report.".into());
        }
        let map = inspect(&state, &project)?;
        let transitions = maps::scenario_bsp_transitions(&source.preserved_path, &map).map_err(error)?;
        let mut report = serde_json::to_value(transitions).map_err(error)?;
        match core::native_operations::megaworld_hub_starts(&source.preserved_path, &map) {
            Ok(Some(hubs)) => { report["extractionHubStarts"] = serde_json::to_value(hubs).map_err(error)?; },
            Err(problem) => { report["extractionHubIssue"] = serde_json::json!(problem.to_string()); },
            Ok(None) => {},
        }
        Ok(report)
    }).await.map_err(error)?
}

#[tauri::command]
async fn review_regional_transfer_log(
    app: tauri::AppHandle, project_id: String, source_sha256: String,
) -> Reply<Option<maps::RegionalTransferReport>> {
    let Some(cache) = rfd::AsyncFileDialog::new().set_title("Choose the exact staged MCC map")
        .add_filter("Halo map", &["map"]).pick_file().await else { return Ok(None); };
    let Some(log) = rfd::AsyncFileDialog::new().set_title("Choose the paired Forerunner debug log")
        .add_filter("Forerunner log", &["txt", "log"]).pick_file().await else { return Ok(None); };
    let (cache, log) = (cache.path().to_owned(), log.path().to_owned());
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let source = project.source.as_ref().ok_or("Open a compiled MCC13 source map")?;
        if source.sha256 != source_sha256 { return Err("The selected map changed during log review.".into()); }
        let map = inspect(&state, &project)?;
        maps::review_regional_transfer_log(&source.preserved_path, &map, &cache, &log).map(Some).map_err(error)
    }).await.map_err(error)?
}

#[tauri::command]
async fn inspect_native_bsp_placements(
    app: tauri::AppHandle, project_id: String, source_sha256: String,
) -> Reply<maps::NativeBspPlacements> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let source = project.source.as_ref().ok_or("Open a compiled CE609 or MCC13 source map")?;
        if source.sha256 != source_sha256 {
            return Err("The source changed before regional placements could be read".into());
        }
        let map = inspect(&state, &project)?;
        maps::native_bsp_placements(&source.preserved_path, &map).map_err(error)
    }).await.map_err(error)?
}

#[tauri::command]
async fn preview_bsp_assembly(app:tauri::AppHandle,project_id:String,include_geometry:Option<bool>,draft:Option<core::bsp_assembly::BspAssembly>,native_bsp_index:Option<usize>,intact_connector:Option<bool>)->Reply<serde_json::Value>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let mut p=lock(&state.library)?.get(&project_id).map_err(error)?;
        if let Some(draft) = draft {
            draft.validate().map_err(error)?;
            if p.id == draft.donor_project_id {
                return Err("Choose a different donor for this native source map".into());
            }
            let donor = match core::bsp_assembly::referenced_donor(&p, &draft.donor_project_id).map_err(error)? {
                Some(donor) => donor,
                None => lock(&state.library)?.get(&draft.donor_project_id).map_err(error)?,
            };
            let source = donor.source.as_ref().ok_or("Donor has no compiled map source")?;
            if serde_json::to_value(source).map_err(error)? != serde_json::to_value(&draft.donor_source).map_err(error)? {
                return Err("The selected donor source changed. Plan the connection again.".into());
            }
            // The geometry preview reads the verified cache. It never opens
            // the draft's native build tag directory or writes the project.
            p.bsp_assembly = Some(draft);
        }
        let i=inspect(&state,&p)?;
        let cancel = AtomicBool::new(false);
        let preserve_donor = intact_connector.unwrap_or(false) || p.bsp_assembly.as_ref().is_some_and(|plan| plan.preserve_donor_bsp);
        let mut intact_switches = None;
        let mut replacement_slot = None;
        let mut other_native_bsp_issue = None;
        let (geometry, partition_report) = if preserve_donor {
            let connector = core::bsp_assembly::generate_editor_connector(&p, &i, &cancel).map_err(error)?;
            replacement_slot = connector.replacement_slots.map(|slots| slots[0]);
            intact_switches = Some(connector.switches.map(|transition| transition.name));
            (connector.geometry, None)
        } else if p.bsp_assembly.as_ref().is_some_and(|plan| plan.separate_native_bsps) {
            let selected = native_bsp_index.unwrap_or(0);
            if selected > 1 { return Err("Choose native BSP 0 or 1".into()); }
            let parts = core::bsp_assembly::generate_partitioned_project(&p, &i, &cancel).map_err(error)?;
            let retaining = parts.base.is_none();
            let selected_slot = if retaining { i.mesh.parts.len() } else { selected };
            let report = serde_json::json!({"selected": selected_slot, "overlapSamples": parts.overlap_samples, "maxFloorDelta": parts.max_floor_delta});
            let other = if retaining { None } else if selected == 1 { parts.base.as_ref() } else { Some(&parts.donor) };
            if let Some(other) = other {
                let check = other.source_preflight().map_err(error)?;
                if check.blocked_faces != 0 || check.overlap_check_incomplete {
                    other_native_bsp_issue = Some(format!(
                        "Native BSP {} has blocked faces or an incomplete overlap check. Switch the preview to that BSP to review it.", 1 - selected
                    ));
                }
            }
            let geometry = if retaining || selected == 1 { parts.donor } else { parts.base.ok_or("The retained BSP is already visible in the source map")? };
            (geometry, Some(report))
        } else {
            (core::bsp_assembly::generate_project(&p, &i, &cancel).map_err(error)?, None)
        };
        let mut result=serde_json::to_value(&geometry.report).map_err(error)?;
        result["sourcePreflight"] = serde_json::to_value(geometry.source_preflight().map_err(error)?).map_err(error)?;
        if let Some(issue) = other_native_bsp_issue {
            result["otherNativeBspIssue"] = issue.into();
        }
        if let Some(report) = partition_report { result["nativePartitions"] = report; }
        if let Some(switches) = intact_switches { result["intactSwitches"] = serde_json::json!(switches); }
        if include_geometry==Some(true){let plan=p.bsp_assembly.as_ref().ok_or("No BSP connection to preview")?;
            let donor=maps::inspect_map(&plan.donor_source.preserved_path,plan.donor_source.resource_directory.as_deref()).map_err(error)?;
            if donor.sha256 != plan.donor_source.sha256 {
                return Err("Donor map bytes changed while preparing the preview".into());
            }
            if let Some(source) = &p.source {
                let standard_multiplayer = [&i, &donor].into_iter().all(|map| {
                    matches!(map.header.version, 609 | 13) && !map.header.extended && map.header.scenario_type == 1
                });
                if standard_multiplayer {
                    let starts = core::bsp_assembly::preview_terrain_start_issues(&p, &i, &donor, &geometry).map_err(error)?;
                    if !starts.is_empty() { result["terrainStartIssues"] = serde_json::to_value(starts).map_err(error)?; }
                    let scenery = core::bsp_assembly::preview_terrain_scenery_issues(&p, &i, &donor, &geometry).map_err(error)?;
                    if !scenery.is_empty() { result["terrainSceneryIssues"] = serde_json::to_value(scenery).map_err(error)?; }
                    match maps::scenario_gameplay_merge_budget(&source.preserved_path, &i, &plan.donor_source.preserved_path, &donor) {
                        Ok(budget) => result["nativeGameplayBudget"] = serde_json::to_value(budget).map_err(error)?,
                        Err(e) => result["nativeGameplayBudgetError"] = serde_json::json!(e.to_string()),
                    }
                }
            }
            result["viewport"]=serde_json::json!({"projectId":project_id,"sourceSha256":i.sha256,"donorSha256":donor.sha256,"assembly":plan,"retainsBase":plan.separate_native_bsps && i.mesh.parts.len() > 1,"retainsDonor":preserve_donor && replacement_slot.is_none(),"sourcePreflight":result["sourcePreflight"].clone(),"terrainStartIssues":result.get("terrainStartIssues"),"terrainSceneryIssues":result.get("terrainSceneryIssues"),"surfaces":core::bsp_assembly::viewport_surfaces(&geometry,&i,&donor).map_err(error)?});
        }
        if let (Some(slot), Some(viewport)) = (replacement_slot, result.get_mut("viewport")) {
            viewport["replacementSlot"] = slot.into();
        }
        Ok(result)
    }).await.map_err(error)?
}
#[tauri::command]
async fn check_bsp_assembly_structure(
    app: tauri::AppHandle, project_id: String, draft: core::bsp_assembly::BspAssembly,
) -> Reply<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        if !draft.separate_native_bsps
            || serde_json::to_value(&project.bsp_assembly).map_err(error)? != serde_json::to_value(&draft).map_err(error)?
        {
            return Err("Apply and save the separate native BSP connection before checking it in Halo Tool.".into());
        }
        let inspection = inspect(&state, &project)?;
        let messages = std::sync::Mutex::new(Vec::<String>::new());
        let witnesses = std::sync::Mutex::new(Vec::<serde_json::Value>::new());
        let result = core::megaworld_build::check_partition_structure(
            &project, &inspection, &state.root.join("jobs"), Arc::new(AtomicBool::new(false)), |event| {
                if event.phase == "bsp-structure-witness" {
                    if let (Ok(witness), Ok(mut witnesses)) = (serde_json::from_str(&event.message), witnesses.lock()) {
                        witnesses.push(witness);
                    }
                    return;
                }
                if event.phase != "bsp-structure" { return; }
                let line = event.message.to_ascii_lowercase();
                if !["error", "warning", "exception", "failed", "open (red)"].iter().any(|marker| line.contains(marker)) {
                    return;
                }
                if let Ok(mut messages) = messages.lock() {
                    let line: String = event.message.trim().chars().take(512).collect();
                    if !messages.contains(&line) && messages.len() < 64 { messages.push(line); }
                }
            },
        );
        Ok(serde_json::json!({
            "passed": result.is_ok(),
            "issue": result.err().map(|reason| reason.to_string()),
            "messages": messages.into_inner().map_err(error)?,
            "witnesses": witnesses.into_inner().map_err(error)?,
        }))
    }).await.map_err(error)?
}

fn preview_project_bitmap_batch(
    state: &AppState,
    project: &Project,
    requests: &[core::bitmap_preview::OwnedBitmapRequest],
    include_mips: bool,
) -> Reply<core::bitmap_preview::OwnedBitmapBatch> {
    use core::bitmap_preview as bitmap;
    let source = project.source.as_ref().ok_or("Project has no preserved Halo map")?;
    let inspection = inspect(state, project)?;
    if inspection.header.version == 13 && source.resource_sha256.contains_key("mcc-textures") {
        let preview = if include_mips { bitmap::preview_mcc_bitmap_chains } else { bitmap::preview_mcc_bitmap_batch };
        let folder = source.resource_directory.as_deref().ok_or("MCC texture directory is missing")?;
        return preview(&source.preserved_path, &source.sha256, &inspection, requests, folder, &source.resource_sha256).map_err(error);
    }
    // External pixels still require this project's exact resource-map pin.
    let pinned = source.resource_directory.as_ref().and_then(|folder| {
        source.resource_sha256.get("bitmaps.map").map(|hash| (folder.join("bitmaps.map"), hash.as_str()))
    });
    let resource = pinned.as_ref().map(|(path, hash)| (path.as_path(), *hash));
    bitmap::preview_owned_bitmap_batch_with_palette(
        &source.preserved_path, &source.sha256, &inspection, requests, resource, include_mips,
        || {
            let target = project.active_build_target.as_ref()
                .and_then(|id| project.build_targets.iter().find(|target| &target.id == id))
                .and_then(|target| target.hek_directory.clone());
            let configured = lock(&state.settings).ok().and_then(|settings| settings.hek_directory.clone());
            let detected = lock(&state.installation).ok().and_then(|installation| installation.editing_tools.clone());
            [target, configured, detected].into_iter().flatten()
                .find_map(|root| bitmap::HaloBumpPalette::read_guerilla(&root.join("guerilla.exe")).ok())
        },
    ).map_err(error)
}

#[tauri::command]
async fn preview_owned_cache_bitmap(
    app: tauri::AppHandle,
    project_id: String,
    bitmap_tag_id: u32,
    image_index: usize,
    mip_level: Option<usize>,
) -> Reply<core::bitmap_preview::OwnedBitmapPreview> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let request = core::bitmap_preview::OwnedBitmapRequest {
            bitmap_tag_id, image_index, mip_level: mip_level.unwrap_or(0),
        };
        let batch = preview_project_bitmap_batch(&state, &project, &[request], false)?;
        let item = batch.items.into_iter().next().ok_or("Bitmap response missing")?;
        item.preview.ok_or_else(|| item.error.unwrap_or_else(|| "Bitmap preview refused".into()))
    }).await.map_err(error)?
}
/// Optional native sequence metadata for HUD/bitmap inspection. Ordinary model
/// and material previews never request or serialize these atlas inventories.
#[tauri::command]
async fn inspect_owned_cache_bitmap_layout(app:tauri::AppHandle,project_id:String,bitmap_tag_id:u32)->Reply<core::bitmap_preview::OwnedBitmapLayout>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        let source=project.source.as_ref().ok_or("Project has no preserved Halo map")?;
        let inspection=inspect(&state,&project)?;
        let pinned=source.resource_directory.as_ref().and_then(|folder|source.resource_sha256.get("bitmaps.map").map(|hash|(folder.join("bitmaps.map"),hash.as_str())));
        core::bitmap_preview::owned_bitmap_layout(&source.preserved_path,&source.sha256,&inspection,bitmap_tag_id,
            pinned.as_ref().map(|(path,hash)|(path.as_path(),*hash))).map_err(error)
    }).await.map_err(error)?
}

/// Read glyph coverage from the same owned cache used by HUD artwork.
#[tauri::command]
async fn preview_owned_cache_font(app: tauri::AppHandle, project_id: String, font_tag_id: u32, sample: String) -> Reply<maps::OwnedFontPreview> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let source = project.source.as_ref().ok_or("Project has no preserved Halo map")?;
        let inspection = inspect(&state, &project)?;
        let pinned = source.resource_directory.as_ref().and_then(|folder|
            source.resource_sha256.get("loc.map").map(|hash| (folder.join("loc.map"), hash.as_str())));
        maps::owned_font_preview(&source.preserved_path, &inspection, font_tag_id, &sample,
            pinned.as_ref().map(|(path, hash)| (path.as_path(), *hash))).map_err(error)
    }).await.map_err(error)?
}

/// Resource alternatives attached to an independently preserved copy of the
/// exact same map. This is viewer recovery, never a new compiler binding.
#[tauri::command]
async fn original_bitmap_preview_sources(app:tauri::AppHandle,project_id:String,source_sha256:String)->Reply<Vec<serde_json::Value>>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let library=lock(&state.library)?;
        let project=library.get(&project_id).map_err(error)?;
        let source=project.source.as_ref().ok_or("No preserved bitmap source")?;
        if source.sha256!=source_sha256{return Err("Bitmap recovery source identity changed".into());}
        let mut found=vec![];let mut seen=std::collections::HashSet::new();
        for entry in library.list().map_err(error)?.into_iter().filter(|entry|entry.id!=project_id&&entry.sha256.as_deref()==Some(source_sha256.as_str())){
            let other=library.get(&entry.id).map_err(error)?;let Some(candidate)=other.source else{continue};
            if candidate.cache_version!=source.cache_version||candidate.sha256!=source_sha256{continue;}
            let Some(hash)=candidate.resource_sha256.get("bitmaps.map")else{continue};
            if source.resource_sha256.get("bitmaps.map")==Some(hash)||!seen.insert(hash.clone()){continue;}
            found.push(serde_json::json!({"projectId":entry.id,"sourceSha256":source_sha256,"resourceSha256":hash}));
            if found.len()==6{break;}
        }Ok(found)
    }).await.map_err(error)?
}

/// Bounded, read-only material batch. The native reader hashes one immutable
/// cache snapshot and at most one exact per-project bitmaps.map resource file.
/// It does not write maps or follow arbitrary client-supplied file paths.
#[tauri::command]
async fn preview_owned_cache_bitmap_batch(
    app: tauri::AppHandle,
    project_id: String,
    requests: Vec<core::bitmap_preview::OwnedBitmapRequest>,
    workshop_build_id: Option<String>,
    include_mips: Option<bool>,
) -> Reply<core::bitmap_preview::OwnedBitmapBatch> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        if let Some(id) = workshop_build_id {
            let (path, map) = native_operations_native::workshop_snapshot(&state, &project_id, &id)?;
            // Only embedded pixels from the verified output can contribute to this bake.
            return core::bitmap_preview::preview_owned_bitmap_batch_with_resources(
                &path, &map.sha256, &map, &requests, None,
            ).map_err(error);
        }
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        preview_project_bitmap_batch(&state, &project, &requests, include_mips.unwrap_or(false))
    }).await.map_err(error)?
}

/// Audit only the selected, SHA-pinned classic bitmap resource INDEX. The
/// response contains counts and hashes, not game pixels or local file paths.
#[tauri::command]
async fn audit_owned_bitmap_resources(
    app: tauri::AppHandle,
    project_id: String,
) -> Reply<core::resource_map::ResourceMapAudit> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let source = project.source.as_ref().ok_or("Project has no preserved Halo map")?;
        if !matches!(source.cache_version, 6 | 7 | 609) {
            return Err("MCC ipaks need a separate reader; use supported local editing-kit source images".into());
        }
        let folder = source.resource_directory.as_ref().ok_or("Choose source resources for this project in Build first")?;
        let sha = source.resource_sha256.get("bitmaps.map")
            .ok_or("bitmaps.map was not SHA-256 pinned when source resources were selected")?;
        let inspected = inspect(&state, &project)?;
        let names: Vec<String> = inspected.tags.iter().filter(|tag| tag.class == "bitm")
            .map(|tag| if source.cache_version == 609 {format!("{}__pixels",tag.path)} else {format!("{}_0",tag.path)}).collect();
        core::resource_map::audit(&folder.join("bitmaps.map"), sha, &names).map_err(error)
    }).await.map_err(error)?
}

#[tauri::command]
async fn bootstrap(app:tauri::AppHandle) -> Reply<Bootstrap> {
    tauri::async_runtime::spawn_blocking(move || bootstrap_state(&app.state::<AppState>())).await.map_err(error)?
}
#[tauri::command]
fn startup_status(state:State<AppState>)->Reply<startup_native::Status>{state.startup.snapshot()}
fn bootstrap_state(state:&AppState)->Reply<Bootstrap> {
    // Read readiness first so a snapshot taken during discovery still asks
    // the UI to refresh, even if discovery finishes while collecting it.
    let discovering_installations = !state.startup.snapshot()?.ready;
    // Drop each guard before acquiring another: background discovery/imports
    // must not create a lock-order cycle with this UI snapshot.
    let installation=lock(&state.installation)?.clone();
    let managed=lock(&state.managed)?.clone();
    let settings=lock(&state.settings)?.clone();
    let entries=lock(&state.library)?.list().map_err(error)?;
    let diagnostics=lock(&state.diagnostics)?.clone();
    let logs=lock(&state.logs)?.clone();
    Ok(Bootstrap {
        api_version: 1,
        discovering_installations,
        memory_first: lock(&state.library)?.is_memory_first(),
        application_version: env!("CARGO_PKG_VERSION"),
        installation,
        managed,
        settings,
        entries,
        data_directory: state.root.clone(),
        inbox_directory: state.root.join("Inbox"),
        diagnostics,
        logs,
    })
}
#[tauri::command]
async fn open_project(app: tauri::AppHandle, id: String) -> Reply<OpenProject> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut p = lock(&state.library)?.get(&id).map_err(error)?;
        let i = if p.source.is_some() {
            Some(inspect(&state, &p)?)
        } else {
            None
        };
        if p.source_scene_version==0 {
            if let Some(inspection)=&i {
                snapshot_project_state(&state,&p,"before-upgrade")?;
                p.upgrade_source_scene(&inspection.objects);
                lock(&state.library)?.save(&p,Some(inspection)).map_err(error)?;
            }
        }
        Ok(OpenProject {
            project: p,
            inspection: i,
        })
    })
    .await
    .map_err(error)?
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ForgeLayoutTag {
    id: u32,
    class: String,
    path: String,
    external: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ForgeLayoutBase {
    sha256: String,
    header: maps::MapHeader,
    scenario_path: String,
    tags: Vec<ForgeLayoutTag>,
}

/// Read the exact owned tag inventory without upgrading a project or sending
/// its scene/meshes to a different editor window.
#[tauri::command]
async fn inspect_forge_layout_base(
    app: tauri::AppHandle,
    project_id: String,
    source_sha256: String,
) -> Reply<ForgeLayoutBase> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let source = project.source.as_ref().ok_or("Missing preserved Forge base map")?;
        if source.sha256 != source_sha256 {
            return Err("The preserved Forge base map identity differs from the shared placement source.".into());
        }
        let inspection = inspect(&state, &project)?;
        if maps::hash_file(&source.preserved_path).map_err(error)? != source_sha256 {
            return Err("The preserved Forge base map changed before export.".into());
        }
        let tags = inspection.tags.iter()
            .filter(|tag| !tag.external && matches!(tag.class.as_str(), "scen" | "vehi" | "weap" | "eqip" | "mach" | "ctrl"))
            .map(|tag| ForgeLayoutTag {
                id: tag.id,
                class: tag.class.clone(),
                path: tag.path.clone(),
                external: tag.external,
            })
            .collect();
        Ok(ForgeLayoutBase {
            sha256: inspection.sha256.clone(),
            header: inspection.header.clone(),
            scenario_path: inspection.scenario_path.clone(),
            tags,
        })
    }).await.map_err(error)?
}

fn project_build_history_state(state:&AppState,id:&str)->Reply<ProjectBuildHistory> {
    let p=lock(&state.library)?.get(id).map_err(error)?;
    // Keep exactly the preserved-source admission used by open_project. Borrow
    // its verified Arc; do not clone/serialize geometry for a status notification.
    if p.source.is_some(){let _=inspect(state,&p)?;}
    lock(&state.library)?.build_history(id).map_err(error)
}
#[tauri::command]
async fn project_build_history(app:tauri::AppHandle,id:String)->Reply<ProjectBuildHistory>{
    tauri::async_runtime::spawn_blocking(move||project_build_history_state(&app.state::<AppState>(),&id)).await.map_err(error)?
}
#[tauri::command]
async fn connect_mcc_texture_resources(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,known_inspection_sha256:Option<String>)->Reply<OpenProject>{
    let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();check_document_owner(&state,&project_id,&owner)?;let mut p=lock(&state.library)?.get(&project_id).map_err(error)?;let i=inspect(&state,&p)?;
        if i.header.version!=13{return Err("MCC texture packs require an MCC Halo 1 cache".into());}
        let source=p.source.as_ref().ok_or("Missing preserved map source")?;
        if !core::bitmap_preview::mcc_uses_external_bitmaps(&source.preserved_path,&source.sha256,&i).map_err(error)?{return Ok(OpenProject::resource_update(p,i,known_inspection_sha256.as_deref()));}
        let root=lock(&state.installation)?.mcc_path.clone().ok_or("Locate your MCC installation before connecting its texture packs")?;let directory=root.join("halo1/prebuild/paks");
        let hashes=core::mcc_textures::pin(&directory,&i.header.name).map_err(error)?;
        let library=lock(&state.library)?;p=library.get(&project_id).map_err(error)?;check_document_owner(&state,&project_id,&owner)?;
        let source=p.source.as_mut().ok_or("Missing preserved map source")?;if source.sha256!=i.sha256{return Err("Map source changed while connecting texture packs".into());}source.resource_directory=Some(directory);source.resource_sha256=hashes;library.save(&p,None).map_err(error)?;
        Ok(OpenProject::resource_update(p,i,known_inspection_sha256.as_deref()))
    }).await.map_err(error)?
}
#[tauri::command]
fn create_quickforge_project(state: State<AppState>, title: String, template: String, target: Option<runtime::RuntimeId>) -> Reply<OpenProject> {
    let mut document = quickforge::create_arena(&title, &template).map_err(error)?;
    if let Some(target) = target { document.runtime_id = target; }
    let mut project = Project::new(&title);
    project.provenance.description = "Original geometry authored in Guilty Spark QuickForge. Base-game assets are not bundled.".into();
    project.quick_forge = Some(document);
    lock(&state.library)?.save(&project, None).map_err(error)?;
    Ok(OpenProject { project, inspection: None })
}
#[tauri::command]
async fn forge_review_draft(app: tauri::AppHandle, raw: String) -> Reply<quickforge::QuickForgeDocument> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        if lock(&state.forge_session)?.is_some() {
            return Err("Leave the live session before restoring a local draft.".into());
        }
        let sources = lock(&state.library)?.list().map_err(error)?.into_iter()
            .filter_map(|entry| entry.sha256.map(|sha| (sha, entry.id))).collect();
        quickforge::read_sparklink_draft(&raw, &sources).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn quickforge_validate(document: quickforge::QuickForgeDocument) -> Reply<quickforge::GeometryReport> {
    tauri::async_runtime::spawn_blocking(move || quickforge::validate(&document).map_err(error)).await.map_err(error)?
}
#[tauri::command]
async fn quickforge_preview(document: quickforge::QuickForgeDocument) -> Reply<quickforge::ForgeMesh> {
    tauri::async_runtime::spawn_blocking(move || quickforge::preview_mesh(&document).map_err(error)).await.map_err(error)?
}
fn forge_provenance_blockers(state: &AppState, project: &Project) -> Vec<String> {
    let mut blockers = vec![];
    let Some(document) = project.quick_forge.as_ref() else {return vec!["No QuickForge document".into()]};
    if let Err(reason)=asset_import_native::guard_import_sources(state,project){blockers.push(reason);}
    for placement in &document.placements {
        let Some(source_id) = placement.source_project_id.as_ref() else {continue};
        let result=(||->Reply<()> {
            let source_project = lock(&state.library)?.get(source_id).map_err(error)?;
            let source=source_project.source.as_ref().ok_or("Asset provenance must reference an imported map")?;
            if placement.source_sha256.as_ref()!=Some(&source.sha256) || maps::hash_file(&source.preserved_path).map_err(error)?!=source.sha256 {return Err("Referenced asset source changed or has no matching SHA-256".into());}
            let inspected=inspect(state,&source_project)?;
            if !inspected.tags.iter().any(|tag|Some(tag.id)==placement.tag_id && tag.class==placement.tag_class && tag.path.replace('\\',"/").eq_ignore_ascii_case(&document.native.as_ref().filter(|_|placement.published_asset_id.is_some()).map(|n|n.source.preview_tag_path.clone()).unwrap_or_else(||placement.tag_path.clone()).replace('\\',"/"))){return Err(format!("Asset reference {} does not match the preserved source tag",placement.name));}
            Ok(())
        })();
        if let Err(e)=result {blockers.push(e);}
    }
    blockers.sort();blockers.dedup();blockers
}
fn forge_tools(state: &AppState) -> Reply<forge_build::ForgeToolchain> {
    let settings=lock(&state.settings)?.clone();
    Ok(forge_build::ForgeToolchain{hek_directory:settings.hek_directory.or(lock(&state.installation)?.editing_tools.clone()),hek_tags_directory:settings.hek_tags_directory,invader_directory:settings.invader_directory,hek_flavor:settings.hek_flavor})
}
fn verify_compiler_location(state:&AppState, tools:&forge_build::ForgeToolchain)->Reply<()> {
    // A user-selected compiler may not come from an imported mod archive or Inbox.
    for directory in [&tools.hek_directory,&tools.invader_directory].into_iter().flatten() {
        core::reject_links(directory).map_err(error)?;
        let candidate=directory.canonicalize().map_err(error)?;
        let mut protected=vec![state.root.join("Inbox"),state.root.join("archives"),state.root.join("projects")];
        let lib=lock(&state.library)?;
        for entry in lib.list().map_err(error)? {
            if let Some(source)=lib.get(&entry.id).map_err(error)?.source {
                if let Some(parent)=source.original_path.parent(){protected.push(parent.into());}
                if let Some(parent)=source.original_path.parent().filter(|p|p.file_name().is_some_and(|n|n.eq_ignore_ascii_case("maps"))) {if let Some(package)=parent.parent(){protected.push(package.into());}}
                if let Some(archive)=source.archive {if let Some(parent)=archive.original_path.parent(){protected.push(parent.into());}}
            }
        }
        for path in protected {if path.exists() && candidate.starts_with(path.canonicalize().map_err(error)?){return Err("Compilers must be separately installed tools, outside imported archives, source maps and Inbox folders".into());}}
    }
    Ok(())
}
fn save_forge_receipt(state:&AppState, receipt:&forge_build::QuickForgeBuildReceipt)->Reply<()> {
    let lib=lock(&state.library)?;
    if let Some(record)=&receipt.build {
        lib.record_build(&receipt.project_id,record).map_err(error)?;
    } else if let Ok(Some(previous))=lib.quickforge_receipt(&receipt.project_id) {
        // Older releases restored a build solely from the last Workshop receipt.
        // Preserve it before replacing that receipt with a source-only attempt.
        if previous.status=="validated" && previous.project_id==receipt.project_id {
            let project=lib.get(&receipt.project_id).map_err(error)?;
            if let Some(record)=project.builds.iter().find(|b|b.id==previous.job_id && b.status=="validated") {
                lib.record_build(&receipt.project_id,record).map_err(error)?;
            }
        }
    }
    lib.set_setting(&format!("quickforge.receipt.{}",receipt.project_id),receipt).map_err(error)?;
    Ok(())
}
#[tauri::command]
async fn quickforge_export(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,expected_project:Option<Project>)->Reply<forge_build::QuickForgeBuildReceipt> {
    let owner=window.label().to_string();
    tauri::async_runtime::spawn_blocking(move||{
        let _source_guard=native_operations_native::source_guard()?;
        let state=app.state::<AppState>();check_document_owner(&state,&project_id,&owner)?;
        let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        if let Some(expected)=expected_project {
            expected.validate().map_err(error)?;
            if expected.id!=project_id||expected.fingerprint().map_err(error)?!=project.fingerprint().map_err(error)? {
                return Err("The saved source changed before export. Save the intended revision and export again; no source job was created.".into());
            }
        }
        baboon_native::guard_regeneration(&state,&project)?;
        let receipt=forge_build::run_job(&project,&forge_build::tools_for_target(&project,forge_tools(&state)?).map_err(error)?,&state.root.join("jobs"),&uuid::Uuid::new_v4().to_string(),true,forge_provenance_blockers(&state,&project),Arc::new(AtomicBool::new(false)),|e|event(&app,e)).map_err(error)?;
        save_forge_receipt(&state,&receipt)?;
        let mut receipt=receipt;
        attach_retained_build(&state,&project,&mut receipt,&project.fingerprint().map_err(error)?)?;
        Ok(receipt)
    }).await.map_err(error)?
}
#[tauri::command]
fn quickforge_build(app:tauri::AppHandle,project_id:String)->Reply<String> {
    let _source_guard=native_operations_native::source_guard()?;
    let state=app.state::<AppState>();
    let project=lock(&state.library)?.get(&project_id).map_err(error)?;
    let shared_binding=shared_editing::build_binding(&state,&project)?;
    baboon_native::guard_regeneration(&state,&project)?;
    snapshot_project_state(&state,&project,"before-build")?;
    let tools=forge_build::tools_for_target(&project,forge_tools(&state)?).map_err(error)?;verify_compiler_location(&state,&tools)?;
    let blockers=forge_provenance_blockers(&state,&project);
    let job_id=uuid::Uuid::new_v4().to_string();let cancel=Arc::new(AtomicBool::new(false));
    let mut jobs=lock(&state.jobs)?;if !jobs.is_empty(){return Err("Another build is already running".into());}
    let build_activity = shared_binding.as_ref().map(|binding|shared_editing::begin_build(&state,binding)).transpose()?;
    jobs.insert(job_id.clone(),cancel.clone());drop(jobs);
    let jobs_root=state.root.join("jobs");let returned=job_id.clone();
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        let started=std::time::Instant::now();
        let attempt=(||{
            let mut tools=tools;
            let prepared=studio_native_source::prepare_build(&state,&project,&mut tools,cancel.clone())?;
            forge_build::run_prepared_job(&project,&tools,&jobs_root,&job_id,false,blockers,cancel.clone(),prepared.as_ref(),|e|event(&app,e)).map_err(error)
        })();
        let result:Reply<()>=(||{
            match attempt {
                Ok(receipt)=>{
                    if let Some(binding)=&shared_binding {
                        project::atomic_write(&jobs_root.join(&job_id).join("studio-binding.json"),&serde_json::to_vec_pretty(binding).map_err(error)?,false).map_err(error)?;
                    }
                    save_forge_receipt(&state,&receipt)?;
                    // An admitted reuse retains the original build ID. It must never
                    // add a duplicate output or assign a new path to the old build.
                    if receipt.job_id != job_id && receipt.status == "validated" {
                        let record = receipt.build.as_ref()
                            .filter(|b| b.id == receipt.job_id && b.status == "validated")
                            .ok_or("The reused map has no matching build record. Rebuild this map.")?;
                        app.emit("spark:forge-reused", serde_json::json!({
                            "projectId": project.id, "jobId": job_id, "buildId": record.id,
                            "sha256": record.sha256
                        })).map_err(error)?;
                    }
                    Ok(())
                }
                Err(message)=>{
                    // Dependency planning can fail before there is a staging directory.
                    // Record the attempt in the library only, without claiming an output.
                    let failure=forge_build::QuickForgeBuildReceipt{reuse_contract_sha256:None,
                        schema_version:1,job_id:job_id.clone(),project_id:project.id.clone(),
                        project_fingerprint:project.fingerprint().map_err(|e|format!("{message} ({e})"))?,
                        status:if cancel.load(std::sync::atomic::Ordering::Relaxed){"cancelled"}else{"failed"}.into(),
                        duration_ms:started.elapsed().as_millis() as u64,blockers:vec![message.clone()],
                        source_document_sha256:None,structure_wrl:None,retained_build_id:None,current:None,
                        sources:None,build:None,warnings:vec![],tool_identities:Default::default(),
                    };
                    save_forge_receipt(&state,&failure).map_err(|e|format!("{message} Could not save the build report: {e}"))?;
                    Err(message)
                }
            }
        })();
        drop(build_activity);
        if let Err(message)=result {event(&app,JobEvent{job_id:job_id.clone(),project_id:project_id.clone(),phase:"failed".into(),severity:"error".into(),message,progress:100,timestamp:chrono::Utc::now().to_rfc3339()});}
        if let Ok(mut jobs)=state.jobs.lock(){jobs.remove(&job_id);}
        let _=app.emit("spark:library-changed",());
    });Ok(returned)
}
// A source export or failed attempt has its own status and diagnostics.
// Keep a matching playable map available independently of that status.
fn attach_retained_build(state:&AppState,project:&Project,r:&mut forge_build::QuickForgeBuildReceipt,fingerprint:&str) -> Reply<()> {
    r.retained_build_id=None;
    if r.schema_version!=1 || r.project_id!=project.id {return Ok(());}
    let Some(doc)=project.quick_forge.as_ref() else{return Ok(())};
    let Ok((target,_))=forge_build::target(doc.runtime_id) else{return Ok(())};
    let Some(build)=project.builds.iter().rev().find(|b|b.status=="validated" && b.target==target && b.project_fingerprint==fingerprint) else{return Ok(())};
    // Keep the geometry receipt intact. Native working-tag rebuilds have
    // their own receipts and must take precedence for export and editing.
    if r.status=="validated" && build.id==r.job_id {return Ok(());}
    match verify_build_for_revision(state,project,&build.id,fingerprint) {
        Ok(actual) if actual.target==target && actual.sha256==build.sha256 && actual.output==build.output => r.retained_build_id=Some(actual.id),
        _ if r.status=="validated"=>return Err("The newest map revision is missing or changed. Rebuild working tags before exporting or playing.".into()),
        _=>r.warnings.push("The previous map is missing or changed. Build again before exporting or playing.".into()),
    }
    Ok(())
}
fn quickforge_report(state:&AppState,project:&Project)->Reply<Option<forge_build::QuickForgeBuildReceipt>> {
    let mut receipt=lock(&state.library)?.quickforge_receipt(&project.id).map_err(error)?;
    if receipt.is_none(){return Ok(None);}
    let fingerprint=project.fingerprint().map_err(error)?;
    if let Some(r)=receipt.as_mut(){attach_retained_build(state,project,r,&fingerprint)?;}
    Ok(receipt.map(|mut r|{
        let identity=r.schema_version==1&&r.project_id==project.id&&r.project_fingerprint==fingerprint;
        let reviewed=if !identity {Err("This receipt belongs to another source revision or unsupported schema".into())}
            else if r.status=="validated" {
                r.build.as_ref().ok_or_else(||"The validated receipt has no native output".to_owned()).and_then(|build|{
                    if r.job_id!=build.id||build.project_fingerprint!=fingerprint||build.status!="validated" {return Err("Native build and receipt identities differ".into());}
                    let actual=verify_build_for_revision(state,project,&build.id,&fingerprint)?;
                    if actual.output!=build.output||actual.sha256!=build.sha256||actual.target!=build.target {return Err("Native output and optional receipt disagree".into());}
                    Ok(())
                })
            }else if r.status=="exported" {Ok(())} // Current source export is never a compiled build.
            else{Err("The last native build did not pass validation".into())};
        r.current=Some(reviewed.is_ok());
        if let (Err(reason),None)=(reviewed,&r.retained_build_id) {
            r.warnings.push(format!("{reason}. Rebuild the current source; previous receipts and editable content were retained."));
        }
        r
    }))
}
#[tauri::command]
async fn quickforge_build_report(app:tauri::AppHandle,project_id:String)->Reply<Option<forge_build::QuickForgeBuildReceipt>> {
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        quickforge_report(&state,&project)
    }).await.map_err(error)?
}
#[tauri::command]
fn create_project(state: State<AppState>, title: String) -> Reply<OpenProject> {
    let p = lock(&state.library)?.create(&title).map_err(error)?;
    Ok(OpenProject {
        project: p,
        inspection: None,
    })
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct FirefightCatalog {
    source_scenario_type:u16,
    encounters:Vec<firefight::NativeEncounterCandidate>,
    default_config:firefight::FirefightConfig,
    enemies:Vec<firefight::EnemyType>,
    weapons:Vec<String>,
    equipment:Vec<String>,
    presets:Vec<firefight::FirefightPreset>,
}
#[tauri::command]
async fn firefight_catalog(app:tauri::AppHandle,source_project_id:String)->Reply<FirefightCatalog> {
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let p=lock(&state.library)?.get(&source_project_id).map_err(error)?;let i=inspect(&state,&p)?;
        let source=p.source.as_ref().ok_or("Choose a preserved source map")?;
        if maps::hash_file(&source.preserved_path).map_err(error)?!=source.sha256{return Err("Preserved source changed".into());}
        let mut defaults=firefight::default_config();defaults.source_sha256=Some(i.sha256.clone());
        Ok(FirefightCatalog{source_scenario_type:i.header.scenario_type,encounters:firefight::native_encounter_candidates(&i),default_config:defaults,enemies:firefight::available_enemies(&i),weapons:firefight::available_weapons(&i),equipment:firefight::available_equipment(&i),presets:firefight::presets(&i)})
    }).await.map_err(error)?
}
#[tauri::command]
fn firefight_review_rules(config: firefight::FirefightConfig) -> Reply<firefight::FirefightConfig> {
    firefight::validate_document(&config).map_err(error)?;
    Ok(config)
}
#[tauri::command]
async fn firefight_validate(app:tauri::AppHandle,config:firefight::FirefightConfig,source_project_id:Option<String>)->Reply<firefight::ValidationReport> {
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        let source=if let Some(id)=source_project_id{Some(id)}else{lock(&state.library)?.list().map_err(error)?.into_iter().find(|entry|entry.sha256.is_some()&&entry.sha256==config.source_sha256).map(|e|e.id)};
        if let Some(id)=source {let p=lock(&state.library)?.get(&id).map_err(error)?;let i=inspect(&state,&p)?;
            if let Some(source)=&p.source{if maps::hash_file(&source.preserved_path).map_err(error)?!=source.sha256{return Err("Preserved source changed".into());}}
            Ok(firefight::validate_assets(&config,&i))
        } else {
            Ok(firefight::ValidationReport{valid:false,source_matches:false,missing_actor_variants:config.enemies.iter().map(|e|e.actor_variant_path.clone()).collect(),missing_equipment:config.starting_equipment.clone(),runtime_integrated:false,diagnostics:vec!["Select an imported source map with matching SHA-256 to verify actual actor variants. A configuration preview cannot verify game behavior.".into()]})
        }
    }).await.map_err(error)?
}
#[tauri::command]
async fn firefight_preview(config:firefight::FirefightConfig,completed_waves:u16)->Reply<firefight::SimulationReport> {
    tauri::async_runtime::spawn_blocking(move||firefight::preview(&config,completed_waves).map_err(error)).await.map_err(error)?
}
fn import_one(state: &AppState, path: &Path, open_in_editor: bool) -> Reply<OpenProject> {
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    let settings = lock(&state.settings)?.clone();
    let (p, i) = if ext == "gsproject" {
        let mcc=lock(&state.installation)?.mcc_path.clone();
        let p = lock(&state.library)?.import_project_with_mcc(path,mcc.as_deref()).map_err(error)?;
        let i = if open_in_editor && p.source.is_some() {
            Some(inspect(state, &p)?)
        } else {
            None
        };
        (p, i)
    } else if ext == "map" || ext == "yelo" {
        let resources = settings.resource_directory.as_deref();
        if open_in_editor {
            let (p, i) = lock(&state.library)?.import_map(path, resources).map_err(error)?;
            let i = Arc::new(i);
            lock(&state.inspections)?.insert(p.id.clone(), Arc::clone(&i));
            (p, Some(i))
        } else {
            let library = lock(&state.library)?;
            let (p, i) = library.import_asset_source(path, resources).map_err(error)?;
            library.save_asset_source_reference(&p, &i).map_err(error)?;
            (p, None)
        }
    } else {
        return Err("Choose a .map, .yelo or .gsproject file. OBJ meshes are imported from the Asset Workshop.".into());
    };
    Ok(OpenProject {
        project: p,
        inspection: i,
    })
}
fn import_file(state: &AppState, path: &Path) -> Reply<Vec<OpenProject>> {
    import_file_for_library(state, path, true, &mut None)
}
fn import_file_for_library(state: &AppState, path: &Path, open_in_editor: bool, campaign_title: &mut Option<String>) -> Reply<Vec<OpenProject>> {
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
    {
        return import_one(state, path, open_in_editor).map(|p| vec![p]);
    }
    let mut imported = archive::import_archive(path, &state.root).map_err(error)?;
    *campaign_title = imported.campaign_title.clone();
    let mut opened = vec![];
    let mut diagnostics = imported.inventory.diagnostics.clone();
    for entry in &imported.inventory.entries {
        for message in &entry.diagnostics {
            diagnostics.push(format!("{}: {message}", entry.name));
        }
    }
    for candidate in &imported.maps {
        let settings = lock(&state.settings)?.clone();
        let resources = candidate
            .resource_directory
            .as_deref()
            .or(settings.resource_directory.as_deref());
        let result = lock(&state.library)?.import_map(&candidate.path, resources);
        match result {
            Ok((mut p, i)) => {
                if let Some(source) = p.source.as_mut() {
                    if source.archive.is_none() {
                        source.archive = Some(project::ArchiveOrigin {
                            original_path: imported.original_path.clone(),
                            sha256: imported.sha256.clone(),
                            entry_path: candidate.entry_path.clone(),
                        });
                    }
                }
                lock(&state.library)?.save(&p, Some(&i)).map_err(error)?;
                let inspection = open_in_editor.then(|| Arc::new(i));
                if let Some(item) = &inspection {
                    lock(&state.inspections)?.insert(p.id.clone(), Arc::clone(item));
                }
                opened.push(OpenProject {
                    project: p,
                    inspection,
                });
            }
            Err(e) => diagnostics.push(format!("{}: {e}", candidate.entry_path)),
        }
    }
    diagnostics.push(format!("ZIP preserved: {} entries inventoried; {} supported scenario(s) imported. Executables and DLLs were not extracted or run.", imported.inventory.entries.len(), opened.len()));
    imported.inventory.diagnostics = diagnostics.clone();
    lock(&state.library)?
        .set_setting(&format!("archive:{}", imported.sha256), &imported)
        .map_err(error)?;
    let report = serde_json::json!({"schemaVersion":1,"archiveSha256":imported.sha256,"projects":opened.iter().map(|o|&o.project.id).collect::<Vec<_>>(),"diagnostics":diagnostics});
    project::atomic_write(
        &imported.root.join("import-report.json"),
        &serde_json::to_vec_pretty(&report).map_err(error)?,
        false,
    )
    .map_err(error)?;
    lock(&state.diagnostics)?.extend(diagnostics.clone());
    if opened.is_empty() {
        return Err(format!(
            "ZIP preserved at {} but no supported scenarios could be imported. {}",
            imported.root.display(),
            diagnostics.join("\n")
        ));
    }
    if campaign_title.is_some() && opened.len() != imported.maps.len() {
        return Err("Some chapters could not be imported. Review the library before installing this campaign.".into());
    }
    Ok(opened)
}
#[tauri::command]
async fn import_paths(app: tauri::AppHandle, paths: Vec<PathBuf>, include_report: Option<bool>, library_only: Option<bool>) -> Reply<ImportResponse> {
    let include_report = include_report.unwrap_or(false);
    // Large selections fill the library without loading every layout into an editor tab.
    let library_only = include_report && (library_only == Some(true) || paths.len() > 4);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let single = paths.len() == 1;
        let mut title = None;
        let mut report = collect_imports(paths, library_only, |path| {
            title = None;
            import_file_for_library(&state, path, !library_only, &mut title)
        });
        if single && report.failures.is_empty() { report.campaign_title = title; }
        import_response(report, include_report)
    })
    .await
    .map_err(error)?
}
#[tauri::command]
fn prepare_map_download(state:State<AppState>,url:String)->Reply<map_download::DownloadStatus>{state.map_downloads.prepare(&url).map_err(error)}
#[tauri::command]
fn map_download_status(state:State<AppState>,id:String)->Reply<map_download::DownloadStatus>{state.map_downloads.status(&id).map_err(error)}
#[tauri::command]
fn cancel_map_download(state:State<AppState>,id:String)->Reply<bool>{state.map_downloads.cancel(&id).map_err(error)}
#[tauri::command]
async fn download_and_import_maps(app:tauri::AppHandle,id:String)->Reply<Vec<OpenProject>>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let receipt=state.map_downloads.download(&id,&state.root.join("Inbox/downloads")).map_err(error)?;
        state.map_downloads.mark_importing(&id).map_err(error)?;
        match import_file(&state,&receipt.path){
            Ok(opened)=>{state.map_downloads.mark_imported(&id,opened.iter().map(|p|p.project.id.clone()).collect()).map_err(error)?;let _=app.emit("spark:library-changed",());Ok(opened)},
            Err(reason)=>{let _=state.map_downloads.mark_import_failed(&id);Err(reason)}
        }
    }).await.map_err(error)?
}
/// Import source-only library entries for in-place creator workflows.
#[tauri::command]
async fn import_map_sources(app: tauri::AppHandle, paths: Option<Vec<PathBuf>>, single: bool) -> Reply<serde_json::Value> {
    let paths = if let Some(paths) = paths {
        paths
    } else {
        let dialog = rfd::AsyncFileDialog::new()
            .set_title(if single { "Choose a donor map" } else { "Add maps to the batch" })
            .add_filter("Halo map files", &["map", "yelo"]);
        if single {
            dialog.pick_file().await.into_iter().map(|file| file.path().to_owned()).collect()
        } else {
            dialog.pick_files().await.unwrap_or_default().into_iter().map(|file| file.path().to_owned()).collect()
        }
    };
    if paths.is_empty() {
        return Ok(serde_json::json!({"entries": [], "failures": []}));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let settings = lock(&state.settings)?.clone();
        let mut imported = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let mut failures = Vec::new();
        for path in paths {
            let result = (|| {
                if !path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("map") || ext.eq_ignore_ascii_case("yelo")) {
                    return Err("Choose a Halo .map or .yelo file".into());
                }
                let library = lock(&state.library)?;
                let (project, inspection) = library.import_asset_source(&path, settings.resource_directory.as_deref()).map_err(error)?;
                library.save_asset_source_reference(&project, &inspection).map_err(error)?;
                if seen.insert(project.id.clone()) {
                    imported.push(project.id);
                }
                Ok(())
            })();
            if let Err(message) = result {
                failures.push(ImportFailure { path, message });
            }
        }
        let mut by_id: std::collections::HashMap<_, _> = lock(&state.library)?.list().map_err(error)?
            .into_iter().map(|entry| (entry.id.clone(), entry)).collect();
        let entries: Vec<_> = imported.into_iter().filter_map(|id| by_id.remove(&id)).collect();
        if !entries.is_empty() { let _ = app.emit("spark:library-changed", ()); }
        Ok(serde_json::json!({"entries": entries, "failures": failures}))
    }).await.map_err(error)?
}
#[tauri::command]
async fn edition_installed_maps(state:State<'_,AppState>) -> Reply<Vec<(&'static str, Vec<PathBuf>)>> {
    let Some(root)=lock(&state.installation)?.mcc_path.clone() else {return Ok(Vec::new())};
    tauri::async_runtime::spawn_blocking(move || core::edition_maps::installed_maps(&root).map_err(error)).await.map_err(error)?
}
#[tauri::command]
async fn edition_map_open(source: Option<core::edition_maps::Source>, edit_placements:Option<bool>, material:Option<(usize,String)>, texture_datum:Option<u32>, references:Option<core::edition_gen3::ReferenceQuery>) -> Reply<Option<serde_json::Value>> {
    let source = if let Some(source) = source {source} else {
        let Some(file)=rfd::AsyncFileDialog::new().set_title("Open Halo or Stubbs map")
            .add_filter("Game map or Xbox disc image", &["map","iso","xiso"]).pick_file().await else {return Ok(None)};
        core::edition_maps::Source{path:file.path().to_owned(),member:None}
    };
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(query)=references {
            if edit_placements==Some(true) || material.is_some() || texture_datum.is_some(){
                return Err("Choose one map for reference inspection.".into());
            }
            let hits=if matches!(query.game.as_str(),"Halo 2 · MCC"|"Halo 2 · Xbox"){
                // One decompressed Halo 2 source at a time, including disc members.
                let _guard=native_operations_native::source_guard()?;
                core::edition_maps::references(source,&query)
            }else{
                if source.member.is_some(){return Err("Choose a standalone MCC map.".into());}
                core::edition_gen3::references(&source.path,&query)
            }.map_err(error)?;
            return Ok(Some(serde_json::json!(hits)));
        }
        if let Some((index,name))=material {
            if source.member.is_some() || edit_placements==Some(true) {return Err("Choose a local Halo 3 map.".into());}
            if let Some(datum)=texture_datum {
                let texture=core::edition_gen3::material_texture(&source.path,index,&name,datum).map_err(error)?;
                return Ok(Some(serde_json::json!(texture)));
            }
            let slots=core::edition_gen3::material(&source.path,index,&name).map_err(error)?;
            return Ok(Some(serde_json::json!({"slots":slots})));
        }
        if edit_placements == Some(true) {
            let map=core::edition_gen3::edit_layout(source).map_err(error)?;
            return Ok(Some(serde_json::json!({"map":map})));
        }
        if source.member.is_none() && source.path.extension().is_some_and(|x|x.eq_ignore_ascii_case("iso")||x.eq_ignore_ascii_case("xiso")){
            let members=core::edition_maps::disc(&source.path).map_err(error)?;
            return Ok(Some(serde_json::json!({"source":source,"members":members})))
        }
        if source.member.is_none() {
            if let Some(catalog)=core::edition_gen3::inspect(&source.path).map_err(error)? {
                return Ok(Some(serde_json::json!({"catalog":catalog,"source":source})))
            }
        }
        let map=core::edition_maps::inspect(source).map_err(error)?;
        Ok(Some(serde_json::json!({"map":map})))
    }).await.map_err(error)?
}

#[tauri::command]
async fn edition_map_bitmap(source: core::edition_maps::Source, sha: String, index: usize, image: usize) -> Reply<core::edition_maps::EditionBitmap> {
    tauri::async_runtime::spawn_blocking(move || core::edition_maps::edition_bitmap(source, &sha, index, image).map_err(error))
        .await.map_err(error)?
}

#[tauri::command]
async fn edition_ce_bitmap(request: tauri::ipc::Request<'_>) -> Reply<tauri::ipc::Response> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Reload the image before exporting its bitmap tag.".into());
    };
    if !(129..=16*1024*1024).contains(&bytes.len()) {
        return Err("Choose a flat DDS up to 16 MiB.".into());
    }
    let payload = request.headers().get("x-spark-payload").and_then(|v|v.to_str().ok())
        .filter(|s| s.len()==64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or_else(||"Reload the image to verify its original mip levels.".to_string())?.to_owned();
    let dds = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || core::edition_maps::ce_bitmap_bytes(&dds, &payload)
        .map(tauri::ipc::Response::new).map_err(error))
        .await.map_err(error)?
}

#[tauri::command]
async fn edition_map_collision(source: core::edition_maps::Source, sha: String, index: usize) -> Reply<core::edition_maps::RigidCollision> {
    tauri::async_runtime::spawn_blocking(move || core::edition_maps::rigid_collision(source, &sha, index).map_err(error))
        .await.map_err(error)?
}

#[tauri::command]
async fn edition_map_model(source: core::edition_maps::Source, sha: String, index: usize) -> Reply<core::edition_maps::RigidSection> {
    tauri::async_runtime::spawn_blocking(move || core::edition_maps::rigid_section(source, &sha, index).map_err(error))
        .await.map_err(error)?
}

#[derive(Deserialize)]
#[serde(rename_all="camelCase")]
struct EditionProfile {
    id:String,
    executable:PathBuf,
    executable_sha256:String,
    dependency_sha256:String,
}

fn edition_runtime(state:&AppState,profile:Option<&EditionProfile>,halo2:bool)->Reply<runtime::RuntimeRegistration>{
    let profiles:Vec<runtime::RuntimeRegistration>=lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
    let mut choices=profiles.into_iter().filter(|r|r.runtime_id==runtime::RuntimeId::OpenCe &&
        profile.is_none_or(|selected|r.id==selected.id) &&
        r.reviewed_companion.as_ref().is_some_and(|review|!halo2||review.capabilities.supports_halo2_check()));
    let reg=choices.next().ok_or("Connect Forerunner and review its capabilities in Games & tools, then reopen the map editor.")?;
    if choices.next().is_some(){return Err("Choose one reviewed Forerunner installation in the map editor.".into());}
    if let Some(selected)=profile{
        if reg.executable!=selected.executable || !reg.reviewed_companion.as_ref().is_some_and(|review|
            review.executable_sha256==selected.executable_sha256 && review.dependency_sha256==selected.dependency_sha256){
            return Err("The selected installation changed. Reopen the map editor to choose the current installation.".into());
        }
    }
    Ok(reg)
}

#[tauri::command]
async fn edition_map_play(app:tauri::AppHandle,halo2:Option<bool>,source:core::edition_maps::Source,sha:String,profile:Option<EditionProfile>,local_variant:Option<String>)->Reply<String>{
    tauri::async_runtime::spawn_blocking(move || {
        static SESSION: Mutex<()> = Mutex::new(());
        let _session=SESSION.try_lock().map_err(|_|"Close the current map preview first.")?;
        let state=app.state::<AppState>();
        let mcc=lock(&state.installation)?.mcc_path.clone().ok_or("Connect MCC in Start here first.")?;
        let reg=edition_runtime(&state,profile.as_ref(),false)?;
        let review=reg.reviewed_companion.as_ref().ok_or("Review Forerunner in Games & tools first.")?;
        runtime_connections::verify_companion_review(&reg.executable,review)?;
        let ark=reg.executable.parent().ok_or("Missing Forerunner folder.")?.join("Ark");
        if !ark.join("chupathingy.exe").is_file(){
            return Err("Ark is missing from this Forerunner installation. Select another installation or restore Ark in Forerunner.".into());
        }
        core::reject_links(&source.path).map_err(error)?;
        if !source.path.is_absolute() || !source.path.extension().is_some_and(|s|s.eq_ignore_ascii_case("map")){
            return Err("Save a standalone map first.".into());
        }
        let h2=halo2==Some(true);
        let layout=if h2{core::edition_maps::inspect(source)}else{core::edition_gen3::edit_layout(source)}.map_err(error)?;
        if layout.sha!=sha{return Err("The map changed. Reopen it before playing.".into());}
        let (title,mode,prefix)=match layout.game.as_str(){
            "Halo 2 · MCC"=>("halo2","halo2_mcc","scenarios\\solo\\"),
            "Halo 3 · MCC"=>("halo3","halo3_mcc","levels\\solo\\"),
            "Halo 3: ODST · MCC"=>("halo3odst","halo3odst","levels\\atlas\\"),
            _=>return Err("Choose a Halo 2, Halo 3 or ODST campaign map from MCC.".into()),
        };
        let scenario=layout.scenario.to_ascii_lowercase();
        let multiplayer=if h2 {"scenarios\\multi\\"} else {"levels\\multi\\"};
        let slayer=matches!(title,"halo2"|"halo3") && scenario.starts_with(multiplayer);
        // ChupathingyCE 245c9bff3c network_test.c and game_engine.c. Never
        // forward arbitrary playlist names, file references or extra settings.
        let variant=match local_variant.as_deref() {
            None | Some("slayer") => "slayer",
            Some("team_slayer") if slayer && !h2 => "team_slayer",
            Some("ctf") if slayer && !h2 => "ctf",
            _ => return Err("Choose a supported local mode for this map.".into()),
        };
        let prefix=if slayer {multiplayer} else {prefix};
        let (mission,leaf)=scenario.strip_prefix(prefix).and_then(|p|p.split_once('\\'))
            .filter(|(a,b)|a==b&&!a.is_empty()&&a.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'_'))
            .ok_or("Choose a campaign mission or a Halo 2 or Halo 3 multiplayer map.")?;
        let maps=mcc.join(title).join(if h2{"h2_maps_win64_dx11"}else{"maps"});
        let original=maps.join(format!("{leaf}.map"));
        core::reject_links(&original).map_err(error)?;
        if !original.is_file(){return Err(format!("Install the {mission} map files in MCC first."));}
        let dir=state.root.join(format!("ark-{}",uuid::Uuid::new_v4()));
        let level=dir.join(format!("maps_{mode}"));
        // Installed ChupathingyCE/chupathingyce 245c9bff3c, same release and notices as the campaign acceptance pair.
        let mut files=vec![
            (ark.join("chupathingy.exe"),dir.join("forerunner-odst.exe"),"08797a0e33c3978993d28b1aa401026998ca6c014c05eb082882473497657b0e"),
            (ark.join("SDL3.dll"),dir.join("SDL3.dll"),"1f98969319302a100931f4385e5918a0bd53ab07773040682d22e7edb54858c0"),
            (ark.join("THIRD-PARTY-NOTICES.txt"),dir.join("THIRD-PARTY-NOTICES.txt"),"fbf98ef567a7e1aa791dd15db7631f5b69b90ff3424352cdcb0750797f0d6a0c"),
            (ark.join("assets_halo/maps/bloodgulch.map"),dir.join("assets_halo/maps/bloodgulch.map"),"50fe52406f075d975e24100a65b26ff696458023dd3509878953052ab0ef858f"),
            (layout.source.path,level.join(format!("{mission}.map")),sha.as_str()),
        ];
        if h2{
            for name in ["shared.map","single_player_shared.map","mainmenu.map","textures.dat"]{
                files.push((maps.join(name),level.join(name),""));
            }
            let fonts=mcc.join(title).join("h2_fonts");
            let table=fonts.join("font_table.txt");
            core::reject_links(&table).map_err(error)?;
            let names=fs::read_to_string(&table).map_err(|_|"Restore the Halo 2 font table through MCC.")?;
            files.push((table,dir.join("h2_fonts/font_table.txt"),""));
            for name in names.lines().collect::<std::collections::BTreeSet<_>>(){
                if !name.rsplit_once('-').is_some_and(|(font,size)|!font.is_empty()&&!size.is_empty()&&
                    font.bytes().all(|c|c.is_ascii_alphanumeric()||matches!(c,b'_'|b'-'))&&size.bytes().all(|c|c.is_ascii_digit())){
                    return Err("Unexpected Halo 2 font entry. Verify MCC files.".into());
                }
                files.push((fonts.join(name),dir.join("h2_fonts").join(name),""));
            }
        }else{
        for name in ["shared.map","campaign.map","info/halo3.campaign",&format!("info/{mission}.mapinfo")]{
            files.push((maps.join(name),level.join(name),""));
        }
        }
        let mut bytes=0u64;
        for (path,_,_) in &files{
            core::reject_links(path).map_err(error)?;
            let size=fs::metadata(path).map_err(|e|format!("Check {} ({e})",path.display()))?.len();
            bytes=bytes.checked_add(size).ok_or("Campaign files are too large.")?;
        }
        let store=core::storage::Store::for_output(&dir).map_err(error)?;
        let lease=store.reserve(&dir,None,core::storage::estimate_copy(files.len(),bytes),
            core::storage::Category::Staging,"Offline map preview").map_err(error)?;
        fs::create_dir(&dir).map_err(error)?;
        lease.mark_owned().map_err(error)?;
        let result=(||->Reply<String>{
            for path in ["logs","cache","saves","assets_halo/maps"]{fs::create_dir_all(dir.join(path)).map_err(error)?;}
            if h2{fs::create_dir(dir.join("h2_fonts")).map_err(error)?;fs::create_dir(&level).map_err(error)?;}
            else{fs::create_dir_all(level.join("info")).map_err(error)?;}
            for (src,dst,pin) in files{
                let expected=if pin.is_empty(){maps::hash_file(&src).map_err(error)?}else{pin.to_owned()};
                fs::copy(&src,&dst).map_err(error)?;
                if maps::hash_file(&dst).map_err(error)?!=expected{
                    return Err(format!("{} changed or does not match the supported Ark release. Check your installation.",src.display()));
                }
            }
            let mut cmd=std::process::Command::new(dir.join("forerunner-odst.exe"));
            for (key,_) in std::env::vars_os(){
                if key.to_string_lossy().to_ascii_uppercase().starts_with("HALO_"){cmd.env_remove(key);}
            }
            for key in ["UPDATE_AUTO","NET_ONLINE","NET_LIST_GAMES","NET_PUBLIC_LOBBY","NET_REPORT_HOSTED","NET_REPORT_GAMES","NET_REPORT_EVENTS","NET_ALLOW_UPNP","MAP_TORRENTS","WORKSHOP_MAPS","USAGE_STATS","NET_MAP_SHARE","NET_MAP_SEED","NET_MAP_DOWNLOAD"]{
                cmd.env(format!("HALO_{key}"),"false");
            }
            if title=="halo3"{cmd.env("HALO_H3_MENUS","mcc");}
            cmd.current_dir(&dir).arg(format!("--mode={mode}"))
                .env("HALO_DATA_ROOT",&dir).env("HALO_RENDERER","bgfx")
                .env("HALO_CACHE_ROOT",dir.join("cache")).env("HALO_SAVE_ROOT",dir.join("saves"))
                .env("HALO_LOG_ROOT",dir.join("logs")).env("HALO_CONFIG_PATH",dir.join("config.toml"))
                .env("HALO_CONFIG_FILE",dir.join("config.toml")).env("HALO_H3_START_MISSION",mission)
                .env("HALO_NET_JOIN_FROM_CLIPBOARD","never").env("HALO_PACK_MENUS",mode);
            if slayer {
                // Ark network_test.c local mode starts a split-screen game without a network host.
                cmd.env_remove("HALO_H3_START_MISSION")
                    .env("HALO_NETWORK_TEST",format!("local:{mission}:{variant}"))
                    .env("HALO_NETWORK_TEST_LOCAL_PLAYERS",if variant=="slayer"{"1"}else{"2"})
                    .env("HALO_NET_HOST_PUBLIC","false");
            }
            if h2 && slayer {
                cmd.env("HALO_H2_FONTS",dir.join("h2_fonts"));
            } else if h2 {
                // ChupathingyCE/chupathingyce 245c9bff3c h2_menu.c and h2_progress.c.
                // A fresh profile has no Select Level. Bootstrap only this private save root.
                cmd.env_remove("HALO_H3_START_MISSION").env("HALO_H2_FONTS",dir.join("h2_fonts"))
                    .env("HALO_H2_MENU","1").env("HALO_H2_START_SCREEN","0").env("HALO_H2_CAMPAIGN","1")
                    .env("HALO_H2_BETA_MENU","0").env("HALO_TEST_FRONT_END","1")
                    .env("HALO_H2_MENU_PATH","campaign").env("HALO_EXIT_AFTER","12")
                    .env("HALO_HIDDEN_WINDOW","1").env("HALO_NO_AUDIO","1").env("HALO_MAX_FPS","30")
                    .env("HALO_DISPLAY_MODE","windowed").env("HALO_WINDOW_SIZE","640x480");
                {
                    let mut setup=ce_host_native::OwnedProcess::spawn(&mut cmd)?;
                    let start=Instant::now();
                    loop{
                        if let Some(status)=setup.child.try_wait().map_err(error)?{
                            if !status.success(){return Err("Ark could not prepare a temporary Halo 2 player.".into());}
                            break;
                        }
                        if start.elapsed()>Duration::from_secs(45){return Err("Ark timed out preparing the Halo 2 player.".into());}
                        std::thread::sleep(Duration::from_millis(250));
                    }
                }
                let profiles=dir.join("saves/u/UDATA");
                core::reject_links(&profiles).map_err(error)?;
                let mut players=fs::read_dir(profiles).map_err(error)?.filter_map(Result::ok).filter(|p|{
                    let name=p.file_name();let name=name.to_string_lossy();
                    name.len()==12&&name.bytes().all(|b|b.is_ascii_hexdigit())
                });
                let player=players.next().ok_or("Ark did not create a Halo 2 player.")?.path();
                core::reject_links(&player).map_err(error)?;
                if players.next().is_some()||!player.join("blam.sav").is_file(){return Err("Unexpected temporary player data.".into());}
                let mut progress=fs::File::create_new(player.join("campaign_h2.txt")).map_err(error)?;
                std::io::Write::write_all(&mut progress,b"completed ffff\ndifficulty 1\nlast 3\n").map_err(error)?;
                for key in ["EXIT_AFTER","HIDDEN_WINDOW","NO_AUDIO","MAX_FPS","DISPLAY_MODE","WINDOW_SIZE"]{
                    cmd.env_remove(format!("HALO_{key}"));
                }
                cmd.env("HALO_H2_MENU_PATH",format!("campaign,restart_solo_campaign,{scenario},!"));
            }
            // Only the disposable desktop suite may request a bounded capture.
            // Never pass caller-selected arguments, output paths or commands to Ark.
            if std::env::var("SPARK_QA_ARK_BUTTON").as_deref()==Ok("1"){
                if !std::env::var_os("SPARK_GENERATED_ROOT").is_some_and(|p|PathBuf::from(p).join("acceptance/library")==state.root)
                    || !(matches!(mission,"010_jungle"|"sc100"|"03a_oldmombasa") || (slayer && matches!(mission,"guardian"|"lockout"|"zanzibar"))){
                    return Err("Campaign capture requires the guarded desktop workspace.".into());
                }
                let logs=state.root.join(format!("preview-{mission}"));
                fs::create_dir(&logs).map_err(error)?;
                if slayer && h2 {cmd.env("HALO_NETWORK_TEST_ITEMS","1");}
                if slayer && h2 && mission=="zanzibar" {
                    cmd.env("HALO_NETWORK_TEST_VEHICLE","2").env("HALO_NETWORK_TEST_VEHICLE_NAME","ghost")
                        .env("HALO_TEST_INPUT","bot:7");
                }
                if slayer && !h2 {
                    cmd.env("HALO_H3_SPEC_LOG","1")
                        .env("HALO_STATE_TRACE",logs.join("players.csv"))
                        .env("HALO_STATE_TRACE_EVERY","1");
                    if variant!="slayer" {
                        cmd.env("HALO_TEST_INPUT",format!("menu:{}",["wait,wait,y,wait,wait";20].join(",")));
                    }
                }
                if h2 && !slayer {cmd.env("HALO_TEST_COMMANDS_FRONT_END","1").env("HALO_TEST_COMMANDS","L90:@skip;L195:@skip");}
                cmd.env("HALO_EXIT_AFTER",if h2{"68"}else{"58"}).env("HALO_CONSOLE_LOG","all")
                    .env("HALO_DISPLAY_MODE","windowed").env("HALO_WINDOW_SIZE","640x480")
                    .env("HALO_HIDDEN_WINDOW","1").env("HALO_NO_AUDIO","1").env("HALO_MAX_FPS","30")
                    .env("HALO_SCREENSHOT_DIR",&logs).env("HALO_SCREENSHOT_EVERY","300")
                    .env("HALO_SCREENSHOT_LIMIT","7").env("HALO_SCREENSHOT_WINDOW","1")
                    .stdout(fs::File::create_new(logs.join("stdout.log")).map_err(error)?)
                    .stderr(fs::File::create_new(logs.join("stderr.log")).map_err(error)?);
            }
            let current=edition_runtime(&state,profile.as_ref(),false)?;
            if current.id!=reg.id || current.executable!=reg.executable || current.reviewed_companion.as_ref().map(|r|&r.executable_sha256)!=Some(&review.executable_sha256)
                || lock(&state.installation)?.mcc_path.as_ref()!=Some(&mcc){
                return Err("Game settings changed during preparation. Reopen the map and play again.".into());
            }
            runtime_connections::verify_companion_review(&current.executable,review)?;
            let mut game=ce_host_native::OwnedProcess::spawn(&mut cmd)?;
            let status=game.child.wait().map_err(error)?;
            if maps::hash_file(&level.join(format!("{mission}.map"))).map_err(error)?!=sha{
                return Err("The preview map changed during play. Reopen the saved copy.".into());
            }
            if !status.success(){return Err(format!("Ark exited unexpectedly ({status}). Check MCC shared files and Forerunner."));}
            Ok(format!("Closed {mission} preview. Your map is unchanged."))
        })();
        let cleanup=lease.finish_disposable().map_err(error);
        let message=result?;
        cleanup?;
        Ok(message)
    }).await.map_err(error)?
}

#[tauri::command]
async fn edition_map_check(app:tauri::AppHandle,source:core::edition_maps::Source,sha:String,profile:Option<EditionProfile>)->Reply<String>{
    tauri::async_runtime::spawn_blocking(move || {
        if source.member.is_some() || !source.path.is_absolute() ||
            !source.path.extension().is_some_and(|ext|ext.eq_ignore_ascii_case("map")) {
            return Err("Save a standalone Halo 2 map copy before checking it.".into());
        }
        let state=app.state::<AppState>();
        let reg=edition_runtime(&state,profile.as_ref(),true)?;
        let review=reg.reviewed_companion.as_ref().filter(|r|r.capabilities.supports_halo2_check())
            .ok_or("In Games & tools, read and save a Forerunner build with Halo 2 inspection support.")?;
        runtime_connections::verify_companion_review(&reg.executable,review)?;
        core::reject_links(&source.path).map_err(error)?;
        let layout=core::edition_maps::inspect(source).map_err(error)?;
        if layout.sha!=sha{return Err("The map changed. Reopen it before checking.".into());}
        let prefix=match layout.game.as_str(){
            "Halo 2 · MCC"=>"Halo 2 MCC | ",
            "Halo 2 · Xbox"=>"Halo 2 Xbox | ",
            _=>return Err("This check requires a Halo 2 Xbox or MCC map.".into()),
        };
        let path=layout.source.path;
        let file=path.to_str().ok_or("Choose a Unicode map path.")?;
        let current=edition_runtime(&state,profile.as_ref(),true)?;
        if current.id!=reg.id || current.executable!=reg.executable {
            return Err("Forerunner changed while reading the map. Reopen the editor and select the installation again.".into());
        }
        runtime_connections::verify_companion_review(&current.executable,review)?;
        let bytes=runtime_connections::companion_query(&reg.executable,&["--halo2-check-map",file])?;
        edition_runtime(&state,profile.as_ref(),true)?;
        if maps::hash_file(&path).map_err(error)?!=sha ||
            maps::hash_file(&reg.executable).map_err(error)?!=review.executable_sha256{
            return Err("The map or Forerunner changed during inspection. Reopen the map and review the runtime.".into());
        }
        let output=String::from_utf8_lossy(&bytes);
        let header=output.lines().find_map(|line|line.strip_prefix(prefix))
            .ok_or("Forerunner did not confirm the expected Halo 2 edition.")?;
        let sections:Vec<_>=output.lines().filter_map(|line|line.strip_prefix("BSP ")).collect();
        if sections.is_empty() || sections.iter().enumerate().any(|(i,line)|
            !line.starts_with(&format!("{}/{} structure ",i+1,sections.len()))){
            return Err("Forerunner did not confirm every BSP. Check the map and nearby shared files.".into());
        }
        Ok(format!("Forerunner checked {} and {} BSP(s) · {} · Inspection only",header.split(" | ").next().unwrap_or("scenario"),sections.len(),&layout.sha[..12]))
    }).await.map_err(error)?
}

#[tauri::command]
async fn edition_map_save(app:tauri::AppHandle,library_copy:bool,source:core::edition_maps::Source,sha:String,changes:Vec<core::edition_maps::Change>, gen3:Option<bool>) -> Reply<Option<core::edition_maps::Layout>> {
    let output=if library_copy {
        let folder=app.state::<AppState>().root.join("exports");
        core::reject_links(&folder).map_err(error)?;
        fs::create_dir_all(&folder).map_err(error)?;
        let base=source.member.as_deref().map(Path::new).unwrap_or(&source.path)
            .file_stem().and_then(|s|s.to_str()).unwrap_or("level");
        let stem=base.chars().filter(|ch| ch.is_ascii_alphanumeric() || *ch=='_').take(48).collect::<String>();
        folder.join(format!("{}-{}.map",stem,uuid::Uuid::new_v4()))
    }else{
        let Some(file)=rfd::AsyncFileDialog::new().set_title("Save a new map copy").add_filter("Game map",&["map"]).save_file().await else {return Ok(None)};
        file.path().to_owned()
    };
    tauri::async_runtime::spawn_blocking(move || {
        let save=if gen3==Some(true){core::edition_gen3::save}else{core::edition_maps::save};
        save(source,&sha,&changes,&output).map(Some).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn import_dialog(app: tauri::AppHandle, include_report: Option<bool>, library_only: Option<bool>) -> Reply<ImportResponse> {
    let files = rfd::AsyncFileDialog::new()
        .set_title("Import Halo maps or Guilty Spark projects")
        .add_filter(
            "Halo maps / Guilty Spark projects",
            &["map", "yelo", "gsproject", "zip"],
        )
        .pick_files()
        .await;
    if let Some(files) = files {
        let paths = files.into_iter().map(|f| f.path().into()).collect();
        import_paths(app, paths, include_report, library_only).await
    } else {
        import_response(ImportReport::default(), include_report.unwrap_or(false))
    }
}
#[tauri::command]
fn list_project_snapshots(state:State<AppState>,project_id:String)->Reply<Vec<core::snapshots::SnapshotInfo>> {
    let lib=lock(&state.library)?;let _=lib.get(&project_id).map_err(error)?;
    core::snapshots::list(&lib.project_dir(&project_id).map_err(error)?).map_err(error)
}
fn snapshot_project_state(state:&AppState,p:&Project,reason:&str)->Reply<Option<core::snapshots::SnapshotInfo>> {
    let retention=lock(&state.settings)?.snapshot_retention;
    if p.effective_automatic_backup_retention(retention).map_err(error)?==0&&matches!(reason,"periodic"|"before-build"|"before-upgrade"){return Ok(None);}
    let dir=lock(&state.library)?.project_dir(&p.id).map_err(error)?;
    if reason=="periodic"{core::snapshots::create_automatic(&dir,p,retention).map_err(error)}
    else{core::snapshots::create(&dir,p,reason,retention.max(1)).map(Some).map_err(error)}
}
#[tauri::command]
fn create_project_snapshot(state:State<AppState>,project_id:String,reason:String)->Reply<Option<core::snapshots::SnapshotInfo>> {
    let p=lock(&state.library)?.get(&project_id).map_err(error)?;
    snapshot_project_state(&state,&p,&reason)
}
#[tauri::command]
fn project_backup_overview(state:State<AppState>,project_id:String)->Reply<core::snapshots::Overview> {
    let retention=lock(&state.settings)?.snapshot_retention;
    let (project,directory)={let library=lock(&state.library)?;(library.get(&project_id).map_err(error)?,library.project_dir(&project_id).map_err(error)?)};
    core::snapshots::overview(&directory,&project,retention).map_err(error)
}
#[tauri::command]
fn cleanup_project_backups(state:State<AppState>,window:tauri::WebviewWindow,project_id:String,plan:core::snapshots::CleanupPlan,confirmed:bool)->Reply<core::snapshots::CleanupResult> {
    let _history_guard=lock(&state.window_history)?;
    check_document_owner(&state,&project_id,window.label())?;
    let retention=lock(&state.settings)?.snapshot_retention;
    let (project,directory)={let library=lock(&state.library)?;(library.get(&project_id).map_err(error)?,library.project_dir(&project_id).map_err(error)?)};
    core::snapshots::cleanup(&directory,&project,retention,&plan,confirmed).map_err(error)
}
#[tauri::command]
fn preview_project_snapshot(state:State<AppState>,project_id:String,snapshot_id:String,sha256:String)->Reply<Project> {
    let lib=lock(&state.library)?;let p=lib.get(&project_id).map_err(error)?;
    core::snapshots::preview(&lib.project_dir(&project_id).map_err(error)?,&p,&snapshot_id,&sha256).map_err(error)
}
#[tauri::command]
async fn prepare_project_snapshot_restore(
    app: tauri::AppHandle, window: tauri::WebviewWindow, project_id: String, snapshot_id: String,
    sha256: String, confirmed: bool, expected_revision: u64,
) -> Reply<Project> {
    if !confirmed { return Err("Preview and confirm the project snapshot before restoring".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let (directory, current) = {
            let mut history = lock(&state.window_history)?;
            check_document_owner(&state, &project_id, window.label())?;
            if runtime_workbench::has_running(&state, &project_id)? {
                return Err("Close the active native tool before restoring this project".into());
            }
            if lock(&state.forge_session)?.as_ref().is_some_and(|session| session.project_id == project_id) {
                return Err("Leave the shared editing session before restoring this project".into());
            }
            let library = lock(&state.library)?;
            let registered = library.get(&project_id).map_err(error)?;
            let directory = library.project_dir(&project_id).map_err(error)?;
            let (revision, mut current) = history.current_project(&directory.join("window-history"), &registered)
                .map_err(error)?.ok_or("The project has no acknowledged working revision. Reopen its editing window and review the snapshot again.")?;
            if revision != expected_revision {
                return Err("Project edits changed after restore began. Review the snapshot again.".into());
            }
            current.source = registered.source;
            current.assets = registered.assets;
            current.builds = registered.builds;
            current.created_at = registered.created_at;
            (directory, current)
        };
        // Inspect the backup and preserved source off the UI thread and
        // outside the shared library lock. Publication uses normal Save.
        let mut restored = core::snapshots::preview(&directory, &current, &snapshot_id, &sha256).map_err(error)?;
        restored.source = current.source.clone();
        restored.assets = current.assets.clone();
        restored.builds = current.builds.clone();
        restored.created_at = current.created_at.clone();
        restored.history = current.history.clone();
        restored.validate().map_err(error)?;
        check_document_owner(&state, &project_id, window.label())?;
        let retention = lock(&state.settings)?.snapshot_retention.max(1);
        core::snapshots::create(&directory, &current, "before-restore", retention).map_err(error)?;
        Ok(restored)
    }).await.map_err(error)?
}

#[tauri::command]
async fn save_project(app:tauri::AppHandle, window:tauri::WebviewWindow, project: Project) -> Reply<LibraryEntry> {
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();update_project_document(&state,&window,project,true)}).await.map_err(error)?
}
#[tauri::command]
async fn update_project(app:tauri::AppHandle, window:tauri::WebviewWindow, project: Project) -> Reply<LibraryEntry> {
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();update_project_document(&state,&window,project,false)}).await.map_err(error)?
}
fn update_project_document(state:&AppState,window:&tauri::WebviewWindow,mut project:Project,persist:bool)->Reply<LibraryEntry>{
    let mut history_guard=lock(&state.window_history)?;
    check_document_owner(&state,&project.id,window.label())?;
    let library=lock(&state.library)?;
    if library.is_preview(&project.id).map_err(error)?{return Err("This is a read-only background preview. Open the source map before editing or saving a project.".into());}
    // Keep map inspection outside the library lock. An asset import or build
    // may finish while the map is being inspected, even in the same window.
    let existing=library.get(&project.id).map_err(error)?;
    if project.source.as_ref().map(|s|&s.sha256)!=existing.source.as_ref().map(|s|&s.sha256) {
        return Err("The source map changed. Reopen it before saving these edits.".into());
    }
    let (library,existing)=if existing.source.is_some() {
        drop(library);
        project.source=existing.source;
        project.assets=existing.assets;
        project.builds=existing.builds;
        let inspection=inspect(state,&project)?;
        project::validate_edits(&project,&inspection).map_err(error)?;
        check_document_owner(state,&project.id,window.label())?;
        let library=lock(&state.library)?;
        if library.is_preview(&project.id).map_err(error)?{return Err("Open this map for editing before saving it.".into());}
        let current=library.get(&project.id).map_err(error)?;
        let source=current.source.as_ref().ok_or("The source map changed. Reopen it before saving these edits.")?;
        core::source_identity::validate(source,&inspection).map_err(error)?;
        (library,current)
    }else{(library,existing)};
    project.source=existing.source;
    project.assets=existing.assets;
    project.builds=existing.builds;
    project.created_at=existing.created_at;
    project.modified_at = chrono::Utc::now().to_rfc3339();
    let entry=if persist{
        library.save_with_history(&mut history_guard,&project).map_err(error)?
    }else{library.save(&project,None).map_err(error)?};
    drop(library);
    // Disk/history work must finish before dispatching back to a WebView.
    // Never hold the journal lock across a UI-thread callback.
    drop(history_guard);
    if persist{
        let _=window.app_handle().emit("spark:project-saved",&project.id);
        let _=window.app_handle().emit("spark:window-history",serde_json::json!({"projectId":project.id,"owner":window.label()}));
    }
    Ok(entry)
}
#[tauri::command]
async fn export_project(app: tauri::AppHandle, id: String) -> Reply<Option<PathBuf>> {
    let (root, p) = {
        let state = app.state::<AppState>();
        let library = lock(&state.library)?;
        (library.root.clone(), library.get(&id).map_err(error)?)
    };
    let mut dependencies=Vec::new();
    if p.bsp_assembly.is_some() || !p.inherited_bsp_connections.is_empty() {
        dependencies.push("BSP assemblies and connections need their original projects.");
    }
    if !p.native_asset_imports.is_empty() {
        dependencies.push("Import cross-map tags again from their source maps.");
    }
    if !p.animations.is_empty() || !p.animation_assignments.is_empty() {
        dependencies.push("Import and assign animation clips again.");
    }
    if p.build_targets.iter().any(|t|t.hek_directory.is_some() || t.invader_directory.is_some()
        || t.tags_directory.is_some() || t.ce_compatible_tagset) {
        dependencies.push("Reconnect tools and tags in Build targets and check tag compatibility.");
    }
    if !dependencies.is_empty() {
        let answer=rfd::AsyncMessageDialog::new()
            .set_title("Export a project with local dependencies?")
            .set_description(format!("Keep the original project. Opening this file requires the original maps and assets.\n\n{}",dependencies.join("\n")))
            .set_buttons(rfd::MessageButtons::OkCancel).show().await;
        if !matches!(answer,rfd::MessageDialogResult::Ok){return Ok(None);}
    }
    let chosen = rfd::AsyncFileDialog::new()
        .set_title("Export project descriptor")
        .set_file_name(format!(
            "{}.gsproject",
            p.title.replace(['\\', '/', ':'], "_")
        ))
        .add_filter("Guilty Spark project", &["gsproject"])
        .save_file()
        .await;
    if let Some(file) = chosen {
        let path = file.path().to_path_buf();
        if path.extension().is_none_or(|x| x != "gsproject") {
            return Err("Project descriptors must end in .gsproject".into());
        }
        if path.exists() {
            let previous = project::load_project(&path).map_err(|_| {
                "The selected file is not a Guilty Spark project; it will not be overwritten"
            })?;
            if previous.id != p.id {
                return Err(
                    "That descriptor belongs to a different project. Choose a new filename.".into(),
                );
            }
        }
        core::library::export_descriptor(&root, &path, p).map_err(error)?;
        Ok(Some(path))
    } else {
        Ok(None)
    }
}
#[tauri::command]
async fn validate_setting_path(key:String,path:PathBuf)->Reply<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(move || {
        if !path.is_absolute() || !path.is_dir(){return Err("Choose an existing absolute folder path".into());}
        core::reject_links(&path).map_err(error)?;
        if key=="hekTagsDirectory" {
            let (has_globals,message)=core::connections::check_tag_folder(&path).map_err(error)?;
            return Ok(serde_json::json!({"hasGlobals":has_globals,"message":message}));
        }
        let inspect=|| -> Reply<String> { match key.as_str() {
            "hekDirectory"=>{
                let report=core::connections::inspect_kit(&path,"unconfirmed",None).map_err(error)?;
                let tool=report.tools.iter().find(|t|t.name=="tool.exe").ok_or("Tool check unavailable")?;
                Ok(format!("Map Builder: {}. Select its generation and check the full kit in Start here.",tool.state))
            },
            "resourceDirectory"=>{
                let file=path.join("bitmaps.map");
                if !file.is_file(){return Ok("No classic bitmaps.map found. MCC ipak resources require a separate reader; supported source images can be matched in World.".into());}
                let hash=maps::hash_file(&file).map_err(error)?;
                let (_,index)=core::resource_map::open_verified(&file,&hash).map_err(error)?;
                Ok(format!("Classic resource index checked: {} entries. Connect it to an open map to verify image compatibility.",index.entries().len()))
            },
            "steamDirectory"=>{let libs=steam::libraries(&path).map_err(error)?;
                if !path.join("steamapps").is_dir(){return Err("This folder has no Steam steamapps directory".into());}
                Ok(format!("Steam folder structure checked; {} library roots read",libs.len()))},
            "mccDirectory"=>if path.join("halo1/maps").is_dir(){Ok("Halo 1 map folder found. Game installation and runtime tests remain separate.".into())}else{Err("This folder does not contain halo1/maps".into())},
            "invaderDirectory"=>if path.join(if cfg!(windows){"invader-build.exe"}else{"invader-build"}).is_file(){Ok("Invader builder file found. Check SHA/version in Runtimes & friends; it has not been run by this folder check.".into())}else{Err("No invader-build executable found in this folder".into())},
            "metadataTemplateDirectory"=>Ok("Folder available. Build preflight checks its Excession scenario/package metadata before use.".into()),
            _=>Err("Unknown path preference".into()),
        }};
        inspect().map(serde_json::Value::String)
    }).await.map_err(error)?
}

#[tauri::command]
async fn choose_setting_path(key: String) -> Reply<Option<PathBuf>> {
    if key=="hekSdkArchive" {
        let chosen=rfd::AsyncFileDialog::new().set_title("Choose your installed Halo SDK archive").add_filter("Halo SDK archive",&["7z"]).pick_file().await;
        return chosen.map(|file|{core::connections::validate_sdk_archive(file.path()).map_err(error)?;Ok(file.path().to_path_buf())}).transpose();
    }
    if key == "nativeExecutable" {
        return Ok(rfd::AsyncFileDialog::new()
            .set_title("Choose a separately installed native Halo runtime executable")
            .pick_file()
            .await
            .map(|f| f.path().into()));
    }
    if ![
        "steamDirectory",
        "mccDirectory",
        "invaderDirectory",
        "resourceDirectory",
        "metadataTemplateDirectory",
        "hekDirectory",
        "hekTagsDirectory",
        "baboonDirectory",
    ]
    .contains(&key.as_str())
    {
        return Err("Unknown path preference".into());
    }
    Ok(rfd::AsyncFileDialog::new()
        .set_title("Choose folder")
        .pick_folder()
        .await
        .map(|f| f.path().into()))
}
#[tauri::command]
async fn halo_setup_report(app:tauri::AppHandle)->Reply<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>();
        let settings=lock(&state.settings)?.clone();
        let installation=steam::discover(settings.steam_directory.as_deref(),settings.mcc_directory.as_deref());
        let registrations:Vec<runtime::RuntimeRegistration>=lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
        let runtimes=runtime::report(&installation,&registrations).map_err(error)?;
        let mut kits=vec![];
        if let Some(root)=settings.hek_directory.as_ref() {
            kits.push(core::connections::inspect_kit(root,settings.hek_flavor.as_deref().unwrap_or("unconfirmed"),settings.hek_tags_directory.as_deref()).map_err(error)?);
        }
        if let Some(root)=installation.editing_tools.as_ref().filter(|r|settings.hek_directory.as_ref()!=Some(*r)) {
            kits.push(core::connections::inspect_kit(root,"h1aEk (discovered; select to configure)",None).map_err(error)?);
        }
        Ok(serde_json::json!({"schemaVersion":1,"platform":std::env::consts::OS,"runtimes":runtimes,"kits":kits,
            "editingKitSteamAppId":"1532190","mccInstalled":installation.mcc_path.is_some(),
            "invaderConfigured":settings.invader_directory.is_some()}))
    }).await.map_err(error)?
}

#[tauri::command]
async fn bitmap_resource_candidates(app:tauri::AppHandle,project_id:String)->Reply<Vec<texture_resources_native::Candidate>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>();
        let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        texture_resources_native::candidates(&state,&project)
    }).await.map_err(error)?
}

#[tauri::command]
async fn connect_halo_textures(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,mode:String,path:String)->Reply<Option<OpenProject>> {
    let owner=window.label().to_owned();check_document_owner(&app.state::<AppState>(),&project_id,&owner)?;
    let chosen=match mode.as_str() {
        "file"=>rfd::AsyncFileDialog::new().set_title("Locate Halo Textures — original bitmaps.map")
            .add_filter("Halo bitmap resources",&["map"]).pick_file().await.map(|f|f.path().to_path_buf()),
        "folder"=>rfd::AsyncFileDialog::new().set_title("Choose the original Halo resources folder")
            .pick_folder().await.map(|f|f.path().to_path_buf()),
        "path"=>Some(PathBuf::from(path)),
        _=>return Err("Unknown Halo Textures selection mode".into()),
    };
    let Some(chosen)=chosen else{return Ok(None)};
    tauri::async_runtime::spawn_blocking(move || {
        core::library::validate_local_input_path(&chosen).map_err(error)?;
        core::reject_links(&chosen).map_err(error)?;
        let file=if chosen.is_dir(){chosen.join("bitmaps.map")}else{chosen};
        core::reject_links(&file).map_err(error)?;
        let file=fs::canonicalize(file).map_err(error)?;
        let folder=file.parent().ok_or("Resource folder unavailable")?.to_path_buf();
        let state=app.state::<AppState>();
        check_document_owner(&state,&project_id,&owner)?;
        let mut p=lock(&state.library)?.get(&project_id).map_err(error)?;
        let before=serde_json::to_vec(&p).map_err(error)?;
        let source=p.source.as_ref().ok_or("Open a Halo map before connecting its shared textures")?;
        let inspected=inspect(&state,&p)?;
        let hash=maps::hash_file(&file).map_err(error)?;
        core::bitmap_preview::verify_resource_for_source(&source.preserved_path,&source.sha256,&inspected,&file,&hash).map_err(error)?;
        let hashes=project::resource_hashes(&folder).map_err(error)?;
        if hashes.get("bitmaps.map")!=Some(&hash){return Err("Resource changed during verification; try again".into());}
        let source=p.source.as_mut().ok_or("Source disappeared")?;
        source.resource_directory=Some(folder);source.resource_sha256=hashes;
        p.modified_at=chrono::Utc::now().to_rfc3339();
        texture_resources_native::save_binding(&app,&owner,&before,p).map(Some)
    }).await.map_err(error)?
}
#[tauri::command]
async fn auto_connect_sound_resources(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,known_inspection_sha256:Option<String>)->Reply<Option<OpenProject>> {
    let owner=window.label().to_string();
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();check_document_owner(&state,&project_id,&owner)?;
        let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        let source=project.source.as_ref().ok_or("No preserved sound source")?;
        let inspected=inspect(&state,&project)?;
        if source.audio_resources.is_some(){return Ok(Some(OpenProject::resource_update(project,inspected,known_inspection_sha256.as_deref())));}
        // Self-contained caches need no shared-bank search. Check all native
        // descriptors against the preserved SHA rather than guessing from the
        // first few tags, or caching a stale negative discovery result.
        if ![5,6,7,609,13].contains(&source.cache_version) { return Ok(None); }
        let classic = [6,7,609].contains(&source.cache_version);
        let witnesses = audio::external_sample_sources(&source.preserved_path, &source.sha256, if classic { 16 } else { 1 }).map_err(error)?;
        if witnesses.is_empty() { return Ok(None); }
        let mcc=lock(&state.installation)?.mcc_path.clone();
        let binding=if source.cache_version==13 {
            let Some(root)=mcc else{return Ok(None)};
            let directory=root.join("halo1/sound/pc");
            if !directory.join("sounds_adpcm.fsb").is_file()||!directory.join("lst/sounds_adpcm.lst.bin").is_file(){return Ok(None);}
            Some(core::mcc_audio::pin_mcc(&directory).map_err(error)?)
        }else if [6,7,609].contains(&source.cache_version) {
            let roots=texture_resources_native::resource_roots(&state,&project)?;
            let mut found=None;
            for (root,_) in roots.into_iter().filter(|(root,_)|root.join("sounds.map").is_file()).take(12) {
                let Ok(binding)=core::mcc_audio::pin_classic(&root) else{continue};
                if source.resource_directory.as_ref()==Some(&root)&&source.resource_sha256.get("sounds.map").is_some_and(|hash|Some(hash)!=binding.sha256.get("sounds.map")){continue;}
                let matching=witnesses.iter().any(|&id|audio::inspect_sound_with_bindings(&source.preserved_path,&source.sha256,id,None,Some(&binding)).is_ok_and(|report|report.permutations.iter().any(|p|!p.embedded&&p.available)));
                if matching{found=Some(binding);break;}
            }
            found
        }else{None};
        let Some(binding)=binding else{return Ok(None)};
        let library=lock(&state.library)?;let mut latest=library.get(&project_id).map_err(error)?;
        check_document_owner(&state,&project_id,&owner)?;
        let latest_source=latest.source.as_mut().ok_or("Sound source disappeared")?;
        if latest_source.sha256!=source.sha256{return Err("Sound source changed during automatic resource discovery".into());}
        if latest_source.audio_resources.is_some(){return Ok(Some(OpenProject::resource_update(latest,inspected,known_inspection_sha256.as_deref())));}
        latest_source.audio_resources=Some(binding);library.save(&latest,None).map_err(error)?;
        Ok(Some(OpenProject::resource_update(latest,inspected,known_inspection_sha256.as_deref())))
    }).await.map_err(error)?
}
#[tauri::command]
async fn auto_connect_classic_textures(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String)->Reply<Option<OpenProject>>{
    texture_resources_native::auto_connect(app,window,project_id).await
}

#[tauri::command]
async fn choose_project_resources(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: String,
) -> Reply<Option<OpenProject>> {
    let owner = window.label().to_owned();
    let state = app.state::<AppState>();
    check_document_owner(&state, &project_id, &owner)?;
    let project = lock(&state.library)?.get(&project_id).map_err(error)?;
    let source = project.source.as_ref().ok_or("Project has no preserved source map")?;
    let title = format!("Choose the original map or runtime folder for {}", project.title);
    let mut dialog = rfd::AsyncFileDialog::new().set_title(&title);
    if let Some(parent) = source.original_path.parent() {
        if parent.is_dir() { dialog = dialog.set_directory(parent); }
    }
    let Some(chosen) = dialog.pick_folder().await else { return Ok(None); };
    let folder = chosen.path().to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        core::library::validate_local_input_path(&folder).map_err(error)?;
        core::reject_links(&folder).map_err(error)?;
        let state = app.state::<AppState>();
        check_document_owner(&state, &project_id, &owner)?;
        let before = serde_json::to_vec(&project).map_err(error)?;
        let inspection = inspect(&state, &project)?;
        let mut next = project;
        let source = next.source.as_mut().ok_or("Source disappeared")?;
        let sound_candidates = [
            folder.clone(), folder.join("sound/pc"), folder.join("halo1/sound/pc"),
            folder.parent().unwrap_or(&folder).join("sound/pc"),
        ];
        if source.cache_version == 13 && source.audio_resources.is_none() {
            source.audio_resources = sound_candidates.iter().find_map(|path| core::mcc_audio::pin_mcc(path).ok());
        }
        let map_candidates = [folder.clone(), folder.join("maps"), folder.join("maps_ce"), folder.join("halo1/maps")];
        let mut reason = "Choose a map or runtime folder with the preserved source map's original resources.".to_owned();
        for directory in map_candidates {
            if !directory.is_dir() || core::reject_links(&directory).is_err() { continue; }
            let hashes = project::resource_hashes(&directory).map_err(error)?;
            if hashes.is_empty() { continue; }
            let mut candidate = source.clone();
            candidate.resource_directory = Some(directory.clone());
            candidate.resource_sha256 = hashes;
            if ["bitmaps.map","sounds.map","loc.map"].into_iter().any(|name|
                source.resource_sha256.get(name).is_some_and(|expected| candidate.resource_sha256.get(name) != Some(expected))) {
                reason = "A resource file differs from the preserved source's recorded checksum.".into();
                continue;
            }
            if [6, 7, 609].contains(&source.cache_version) {
                if let Err(error) = core::native_resources::review(&candidate, &inspection, &directory) {
                    reason = error.to_string();
                    continue;
                }
            } else if inspection.resources.iter().any(|resource| resource.required &&
                !candidate.resource_sha256.contains_key(&resource.name) &&
                !(resource.name == "sounds.map" && source.cache_version == 13 && candidate.audio_resources.is_some())) {
                reason = "The selected folder does not contain the source map's required native resource files.".into();
                continue;
            }
            *source = candidate;
            next.modified_at = chrono::Utc::now().to_rfc3339();
            return texture_resources_native::save_binding(&app, &owner, &before, next).map(Some);
        }
        Err(reason)
    }).await.map_err(error)?
}
fn configure(app: &tauri::AppHandle, state: &AppState, mut settings: Settings) -> Reply<()> {
    if settings.invader_directory.is_none(){settings.invader_directory=find_local_invader(state);}
    let _update=lock(&state.settings_write)?;
    let previous=lock(&state.settings)?.clone();
    // This preference has its own live command. An older Settings form must
    // not overwrite a shortcut changed while that form was open.
    settings.preserve_live_preferences(&previous);
    let discovery_changed=previous.steam_directory!=settings.steam_directory||previous.mcc_directory!=settings.mcc_directory||lock(&state.watcher)?.is_none();
    let inbox_changed=previous.watch_shared_mcc_inbox!=settings.watch_shared_mcc_inbox;
    if !(1..=1440).contains(&settings.snapshot_interval_minutes) || settings.snapshot_retention>project::MAX_AUTOMATIC_BACKUP_RETENTION {
        return Err("Snapshot interval must be 1–1440 minutes and automatic retention None (0) or 1–100".into());
    }
    if settings.hek_flavor.as_deref().is_some_and(|v| !matches!(v, "legacyHek" | "h1aEk")) {
        return Err("Select a known official Halo 1 Editing Kit family".into());
    }
    if settings.runtime_export_directories.len()>4 || settings.runtime_export_directories.keys().any(|key|!matches!(key.as_str(),"mccSteam"|"haloCustomEdition"|"openCe"|"chupathingyCe")) {
        return Err("Export folders require one of the four supported Halo runtime identities".into());
    }
    if previous.mod_directory!=settings.mod_directory {
        if let Some(folder)=&settings.mod_directory {
            if !folder.is_absolute()||!folder.is_dir(){return Err("Choose an existing absolute mod folder".into());}
            core::reject_links(folder).map_err(error)?;
        }
    }
    for (runtime,folder) in &settings.runtime_export_directories {
        if previous.runtime_export_directories.get(runtime)==Some(folder){continue;}
        if !folder.is_absolute()||!folder.is_dir(){return Err("Choose an existing absolute runtime export folder".into());}
        core::reject_links(folder).map_err(error)?;
    }
    for (before,next) in [
        (&previous.steam_directory,&settings.steam_directory),
        (&previous.mcc_directory,&settings.mcc_directory),
        (&previous.invader_directory,&settings.invader_directory),
        (&previous.resource_directory,&settings.resource_directory),
        (&previous.metadata_template_directory,&settings.metadata_template_directory),
        (&previous.hek_directory,&settings.hek_directory),
        (&previous.hek_tags_directory,&settings.hek_tags_directory),
    ]
    {
        if before==next{continue;}let Some(p)=next else{continue};
        if !p.is_absolute() || !p.is_dir() {
            return Err(format!("Folder is unavailable: {}", p.display()));
        }
    }
    lock(&state.library)?
        .set_setting("preferences", &settings)
        .map_err(error)?;
    *lock(&state.settings)? = settings.clone();
    if previous.resource_directory!=settings.resource_directory{lock(&state.inspections)?.clear();}
    // Choosing a Halo or changing editor preferences does not require dropping
    // native watchers and rediscovering all game installations.
    if !discovery_changed{if inbox_changed{start_watcher(app,state)?;}return Ok(());}
    let installation = steam::discover(
        settings.steam_directory.as_deref(),
        settings.mcc_directory.as_deref(),
    );
    let root =
        installation
            .mcc_path
            .as_ref()
            .and_then(|path| match mcc::inspect_managed_root(path) {
                Ok(root) => root,
                Err(e) => {
                    if let Ok(mut d) = state.diagnostics.lock() {
                        d.push(e.to_string());
                    }
                    None
                }
            });
    *lock(&state.installation)? = installation;
    *lock(&state.managed)? = root;
    state.startup.progress(2,"Connecting your maps and tools");
    start_watcher(app, state)?;
    Ok(())
}
#[tauri::command]
async fn save_settings(
    app: tauri::AppHandle,
    settings: Settings,
) -> Reply<Bootstrap> {
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();configure(&app,&state,settings)?;bootstrap_state(&state)
    }).await.map_err(error)?
}
#[tauri::command]
async fn extract_selected_tag_tree(app: tauri::AppHandle, project_id: String, tag_id: u32, target_class: Option<String>) -> Reply<tag_exchange::TagExtractReceipt> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let inspection = inspect(&state, &project)?;
        let project=native_resources_native::for_extraction(&state,&project,&inspection)?;
        let tools = editing_tools(&state, &project)?;
        let job_id = uuid::Uuid::new_v4().to_string();
        let cancel = Arc::new(AtomicBool::new(false));
        {
            let mut jobs = lock(&state.jobs)?;
            if !jobs.is_empty() { return Err("A build or extraction is already running".into()); }
            jobs.insert(job_id.clone(),cancel.clone());
        }
        let result = tag_exchange::extract_tag_as(
            &project, &inspection, &tools, &state.root, &job_id, tag_id, target_class.as_deref(), cancel,
            |e| event(&app,e),
        ).map_err(error);
        if let Ok(mut jobs) = state.jobs.lock() { jobs.remove(&job_id); }
        event(&app,JobEvent{job_id,project_id:project.id,phase:if result.is_ok(){"extracted"}else{"extraction-failed"}.into(),severity:if result.is_ok(){"success"}else{"warning"}.into(),message:match &result {Ok(_)=>"Native extraction completed. Tag validation, compilation and gameplay remain separate.".into(),Err(problem)=>problem.chars().take(4096).collect()},progress:100,timestamp:chrono::Utc::now().to_rfc3339()});
        result
    }).await.map_err(error)?
}
#[tauri::command]
async fn archive_selected_tag_tree(app:tauri::AppHandle,project_id:String,source_job_id:Option<String>,
    working:Option<(String,Option<u32>,String)>)->Reply<PathBuf>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        let _guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&state)?;
        let revision=match (&source_job_id,working){
            (Some(_),None)=>None,
            (None,Some((build,tag_id,hash)))=>{
                let (tags,tag)=native_operations_native::archive_source(&state,&project_id,&build,tag_id,&hash)?;
                Some((tags,tag,hash))
            }
            _=>return Err("Select a single working or extracted tag to export.".into())
        };
        let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        let tools=editing_tools(&state,&project)?;
        let job_id=uuid::Uuid::new_v4().to_string();
        let cancel=Arc::new(AtomicBool::new(false));
        {
            let mut jobs=lock(&state.jobs)?;
            if !jobs.is_empty(){return Err("Wait for the current build or extraction to finish.".into());}
            jobs.insert(job_id.clone(),cancel.clone());
        }
        let result=match revision{
            Some((tags,tag,hash))=>tag_exchange::archive_working(&state.root,&project,&tags,&tag,&hash,&tools,&job_id,&cancel,|e|event(&app,e)),
            None=>tag_exchange::archive_selected(&state.root,&project,source_job_id.as_deref().unwrap(),&tools,&job_id,&cancel,|e|event(&app,e)),
        }.map_err(error);
        lock(&state.jobs)?.remove(&job_id);
        event(&app,JobEvent{job_id,project_id,phase:"archive-tags".into(),progress:100,
            severity:if result.is_ok(){"success"}else{"warning"}.into(),timestamp:chrono::Utc::now().to_rfc3339(),
            message:match &result{Ok(_)=>"Verified editable tag ZIP.".into(),Err(e)=>e.clone()}});
        result
    }).await.map_err(error)?
}
#[tauri::command]
async fn list_tag_exchanges(app: tauri::AppHandle) -> Reply<Vec<tag_exchange::TagExchangeSummary>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>();
        tag_exchange::list_exchanges(&state.root).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn stage_tag_exchange_into_project(app: tauri::AppHandle, project_id: String, source_job_id: String) -> Reply<tag_exchange::TagImportReceipt> {
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>();
        let target=lock(&state.library)?.get(&project_id).map_err(error)?;
        let job_id=uuid::Uuid::new_v4().to_string();
        let busy=Arc::new(AtomicBool::new(false));
        {
            let mut jobs=lock(&state.jobs)?;
            if !jobs.is_empty() {return Err("A build, extraction or staging job is already running".into());}
            jobs.insert(job_id.clone(),busy);
        }
        let result=tag_exchange::stage_into_project(&target,&state.root,&source_job_id,&job_id).map_err(error);
        if let Ok(mut jobs)=state.jobs.lock() {jobs.remove(&job_id);}
        result
    }).await.map_err(error)?
}
#[tauri::command]
async fn cache_invader_installation(app: tauri::AppHandle, source_directory: String) -> Reply<String> {
    // Keep hashing and copying off the UI thread. No tools are launched.
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let target = crate::tool_cache::cache_invader(Path::new(&source_directory), &state.root)?;
        Ok(target.to_string_lossy().into_owned())
    }).await.map_err(error)?
}
#[tauri::command]
fn refresh_installation(app: tauri::AppHandle, state: State<AppState>) -> Reply<Bootstrap> {
    let settings = lock(&state.settings)?.clone();
    configure(&app, &state, settings)?;
    bootstrap_state(&state)
}
fn megaworld_runtime_review(state: &AppState, project: &project::Project) -> Reply<Option<runtime::CompanionReview>> {
    if !core::megaworld_build::needs_runtime_review(project) { return Ok(None); }
    let requested = project.megaworld_runtime_registration_id.as_deref();
    let registrations: Vec<runtime::RuntimeRegistration> = lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
    let registration = registrations.into_iter().find(|row| Some(row.id.as_str()) == requested)
        .ok_or_else(|| "Reconnect the Forerunner profile selected for this MegaWorld project.".to_string())?;
    let review = registration.reviewed_companion.ok_or_else(|| "Review the selected Forerunner executable in Games & tools.".to_string())?;
    runtime_connections::verify_companion_review(&registration.executable, &review)?;
    core::megaworld_build::GameplayLimits::for_review(&review).map_err(error)?;
    Ok(Some(review))
}

fn vehicle_attachment_tools(state:&AppState, project:&Project, inspection:&MapInspection, tools:&Toolchain)->Reply<core::vehicle_attachment::Tools>{
    let program_files=PathBuf::from(std::env::var_os("ProgramFiles").ok_or("Vehicle attachment builds require installed Windows tools")?);
    let packaged=program_files.join("WindowsApps");
    let standard=program_files.join("nodejs").join("node.exe");
    let node=std::iter::once(standard).chain(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .filter(|path|path.starts_with(&packaged)).map(|path|path.join("node.exe")))
        .find_map(|path|dependency_install::pe_identity(&path).ok().map(|identity|identity.0))
        .ok_or("Install Node.js 24 or newer from its official installer to build mounted vehicle parts")?;
    let blender=tool_ecosystem_native::vehicle_blender(state)?;
    core::vehicle_attachment::prepare(project,inspection,tools,&node,&blender).map_err(error)
}

#[tauri::command]
async fn compatibility(app:tauri::AppHandle, id: String) -> Reply<build::CompatibilityReport> {
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();
        let p = lock(&state.library)?.get(&id).map_err(error)?;
        let i = inspect(&state, &p)?;
        let origin_issue=asset_import_native::guard_import_sources(&state,&p).err();
        if core::megaworld_build::selected(&p) {
            let mut report = core::megaworld_build::compatibility(&p, &i);
            if let Err(reason) = megaworld_runtime_review(&state, &p) {
                report.blockers.push(reason);
                report.ready = false;
            }
            if let Some(reason) = origin_issue {
                report.blockers.push(reason);
                report.ready = false;
            }
            return Ok(report);
        }
        let tools=project_tools(&state,&p)?;
        if core::vehicle_attachment::selected(&p) {
            let issue=vehicle_attachment_tools(&state,&p,&i,&tools).err().or(origin_issue);
            return Ok(build::CompatibilityReport{target:"mcc-cea".into(),pipeline:"Build and verify the reviewed mesh attachment".into(),ready:issue.is_none(),blockers:issue.into_iter().collect(),warnings:vec![],bitmap_dependencies:None});
        }
        let resolved=native_resources_native::for_project(&state,&p,&i).unwrap_or_else(|_|p.clone());
        let mut report=build::compatibility(&resolved, &i, &tools);
        if let Some(reason)=origin_issue{report.blockers.push(reason);report.ready=false;}
        Ok(report)
    }).await.map_err(error)?
}
#[tauri::command]
pub(super) async fn prepare_mcc_conversion_tools(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:Option<String>,sdk_archive:Option<PathBuf>,profile_id:Option<String>)->Reply<serde_json::Value>{
    let scoped=profile_id.is_some();
    let (kit,tags)=prepare_mcc_tags(app,window,project_id,sdk_archive,profile_id).await?;
    Ok(if scoped {serde_json::json!({"hekDirectory":kit,"tagsDirectory":tags})} else {serde_json::json!(tags)})
}
async fn prepare_mcc_tags(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:Option<String>,sdk_archive:Option<PathBuf>,profile_id:Option<String>)->Reply<(PathBuf,PathBuf)>{
    if !cfg!(windows){return Err("Installed MCC SDK preparation requires its Windows toolchain. Choose native editable tags or open the official setup guide on this platform".into());}
    let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();if let Some(project)=&project_id{check_document_owner(&state,project,&owner)?;}
        let settings=if let Some(id)=&profile_id {
            let p=lock(&state.library)?.get(project_id.as_deref().ok_or("Open a map before preparing a profile")?).map_err(error)?;
            if p.active_build_target.as_ref()!=Some(id)||!p.build_targets.iter().any(|t|&t.id==id&&t.runtime_id==runtime::RuntimeId::MccSteam){
                return Err("Select the MCC build target again before preparing its tools".into());
            }
            dependency_install::selected_settings(&state,Some(&p))?
        }else{lock(&state.settings)?.clone()};
        if let Some(archive)=&sdk_archive{core::connections::validate_sdk_archive(archive).map_err(error)?;}
        let existing=settings.hek_tags_directory.clone().filter(|p|sdk_archive.is_none()&&settings.hek_flavor.as_deref()==Some("h1aEk")&&p.join("globals/globals.globals").is_file());
        if let (Some(_),Some(root),Some(tags))=(&profile_id,&settings.hek_directory,&existing) {
            if root.join("tool.exe").is_file(){return Ok((root.clone(),tags.clone()));}
        }
        if profile_id.is_some() && settings.hek_directory.as_ref().is_some_and(|p|!p.join("tool.exe").is_file()||!p.join("bin/x64/7zr.exe").is_file()||sdk_archive.is_none()&&!p.join("HCEEK.7z").is_file()){
            return Err("Choose the MCC tools folder containing tool.exe and bin/x64/7zr.exe. If HCEEK.7z is separate, choose it in Dependencies.".into());
        }
        let kit=settings.hek_directory.clone().filter(|p|p.join("HCEEK.7z").is_file()||sdk_archive.is_some()&&(profile_id.is_some()||settings.hek_flavor.as_deref()==Some("h1aEk"))&&p.join("bin/x64/7zr.exe").is_file()).or_else(||sdk_archive.as_ref().and_then(|archive|archive.parent()).filter(|root|root.join("tool.exe").is_file()&&root.join("bin/x64/7zr.exe").is_file()).map(Path::to_path_buf)).or(lock(&state.installation)?.editing_tools.clone()).ok_or("Install Halo: CE Mod Tools - MCC using Steam Library → Tools, then refresh discovery")?;
        let tags=if let Some(tags)=existing{tags}else{let id=uuid::Uuid::new_v4().to_string();let project=project_id.as_deref().unwrap_or("setup");let archive=sdk_archive.clone().unwrap_or_else(||kit.join("HCEEK.7z"));match core::conversion::prepare_sdk_tags_from_archive(&kit,&archive,&state.root.join("sdk-cache").join(&id),project,&id,|e|event(&app,e)){
            Ok(tags)=>tags,Err(failure)=>{event(&app,JobEvent{job_id:id,project_id:project.into(),phase:"sdk-failed".into(),message:failure.to_string(),progress:100,severity:"error".into(),timestamp:chrono::Utc::now().to_rfc3339()});return Err(error(failure));}
        }};
        // The dependency picker commits to the selected profile after checking
        // its identity again. Never publish that profile's tags as global defaults.
        if profile_id.is_some(){return Ok((kit,tags));}
        // Retain newer unrelated preferences after long-running preparation.
        let mut current=lock(&state.settings)?.clone();
        if current.hek_directory!=settings.hek_directory||current.hek_flavor!=settings.hek_flavor||current.hek_tags_directory!=settings.hek_tags_directory {
            return Err("Editing tool choices changed during SDK preparation. Prepared tags were retained; review the new paths before connecting them".into());
        }
        current.hek_directory=Some(kit.clone());current.hek_flavor=Some("h1aEk".into());current.hek_tags_directory=Some(tags.clone());
        configure(&app,&state,current)?;Ok((kit,tags))
    }).await.map_err(error)?
}
fn event(app: &tauri::AppHandle, e: JobEvent) {
    let state = app.state::<AppState>();
    if let Ok(mut logs) = state.logs.lock() {
        logs.push(e.clone());
        if logs.len() > 2000 {
            logs.drain(0..500);
        }
    }
    let _ = app.emit("spark:job", &e);
    let logs = state.root.join("logs");
    if let Ok(mut line)=serde_json::to_vec(&e){line.push(b'\n');if let Err(problem)=core::storage::append_diagnostic(&logs,&format!("{}.jsonl",e.job_id),&line){eprintln!("Job log retained without further growth: {problem}");}}
}
fn begin_build(app: tauri::AppHandle, id: String) -> Reply<String> {
    let _source_guard=native_operations_native::source_guard()?;
    let state = app.state::<AppState>();
    let project = lock(&state.library)?.get(&id).map_err(error)?;
    baboon_native::guard_regeneration(&state,&project)?;
    asset_import_native::guard_import_sources(&state,&project)?;
    snapshot_project_state(&state,&project,"before-build")?;
    let inspection = inspect(&state, &project)?;
    let tools = project_tools(&state, &project)?;
    let project=if project.source.as_ref().is_some_and(|s|[6,7].contains(&s.cache_version)){
        native_resources_native::for_project(&state,&project,&inspection)?
    }else{project};
    let attachment=if core::vehicle_attachment::selected(&project){Some(vehicle_attachment_tools(&state,&project,&inspection,&tools)?)}else{None};
    if attachment.is_none() {
        if core::megaworld_build::selected(&project) { core::megaworld_build::preflight(&project,&inspection).map_err(error)?; }
        else {
            let report = build::compatibility(&project, &inspection, &tools);
            if !report.ready {return Err(report.blockers.join("\n"));}
        }
    }
    let megaworld_review = megaworld_runtime_review(&state, &project)?;
    let job_id = uuid::Uuid::new_v4().to_string();
    let cancel = Arc::new(AtomicBool::new(false));
    let mut running = lock(&state.jobs)?;
    if !running.is_empty() {
        return Err(
            "One conversion job is already running. Cancel it or wait for completion.".into(),
        );
    }
    running.insert(job_id.clone(), cancel.clone());
    drop(running);
    let jobs = state.root.join("jobs");
    let returned = job_id.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let record = if let Some(attachment) = &attachment {
            core::vehicle_attachment::run(&project, &inspection, attachment, &jobs, &job_id, &cancel, &|e| event(&app, e))
        } else if core::megaworld_build::selected(&project) {
            core::megaworld_build::run_with_reviewed_runtime(&project, &inspection, &jobs, &job_id, cancel, |mut e| {
                if e.phase == "bsp-structure-witness" {
                    let Ok(mut witness) = serde_json::from_str::<serde_json::Value>(&e.message) else { return };
                    witness["sourceSha256"] = serde_json::json!(&inspection.sha256);
                    witness["assembly"] = serde_json::json!(&project.bsp_assembly);
                    e.message = witness.to_string();
                    // The viewport uses this transient geometry. Keep compiler text in job history.
                    let _ = app.emit("spark:job", &e);
                } else {
                    event(&app, e);
                }
            }, megaworld_review.as_ref())
        } else {
            build::run_build(&project, &inspection, &tools, &jobs, &job_id, cancel, |e| event(&app, e))
        };
        let state = app.state::<AppState>();
        match record {

            Ok(mut record) => {
                if record.status == "validated" && project.megaworld_layout.as_ref().is_some_and(core::megaworld::Layout::has_authored_loot) {
                    let checked = (|| -> Reply<()> {
                        let output = record.output.as_ref().ok_or("Missing compiled Extraction map")?;
                        let compiled = maps::inspect_map(output, None).map_err(error)?;
                        let atlas = megaworld_native::cached(&state)?;
                        let pools = core::megaworld::compiled_extraction_pools(&project, output, &compiled, |region|
                            megaworld_native::region_source(&state, atlas.as_ref(), region).map_err(core::SparkError::Invalid)
                        ).map_err(error)?;
                        project::atomic_write(&jobs.join(&job_id).join("extraction-loot-readback.json"),
                            &serde_json::to_vec_pretty(&pools).map_err(error)?, false).map_err(error)?;
                        Ok(())
                    })();
                    if let Err(problem) = checked {
                        record.status = "failed".into();
                        record.message = format!("Extraction loot verification failed during build: {problem}");
                        record.sha256 = None;
                        record.output = None;
                        event(&app,JobEvent{job_id:job_id.clone(),project_id:id.clone(),phase:"failed".into(),severity:"error".into(),message:record.message.clone(),progress:100,timestamp:chrono::Utc::now().to_rfc3339()});
                        if let Err(problem) = serde_json::to_vec_pretty(&record).map_err(error).and_then(|bytes|
                            project::atomic_write(&jobs.join(&job_id).join("receipt.json"), &bytes, false).map_err(error)) {
                            event(&app,JobEvent{job_id:job_id.clone(),project_id:id.clone(),phase:"failed".into(),severity:"error".into(),message:problem,progress:100,timestamp:chrono::Utc::now().to_rfc3339()});
                        }
                    }
                }
                let recorded=lock(&state.library).and_then(|library|library.record_build(&id,&record).map_err(error));
                if recorded.is_ok() {
                    if let Err(problem) = baboon_native::record_ce_project_field_build(&state, &project, &record) {
                        eprintln!("Native output verified, but external review status could not be updated: {problem}");
                    }
                }
                if let Err(problem)=recorded {event(&app,JobEvent{job_id:job_id.clone(),project_id:id.clone(),phase:"failed".into(),severity:"error".into(),message:format!("Native output retained, but build history could not be recorded: {problem}"),progress:100,timestamp:chrono::Utc::now().to_rfc3339()});}
            }
            Err(e) => event(
                &app,
                JobEvent {
                    job_id: job_id.clone(),
                    project_id: id.clone(),
                    phase: "failed".into(),
                    severity: "error".into(),
                    message: e.to_string(),
                    progress: 100,
                    timestamp: chrono::Utc::now().to_rfc3339(),
                },
            ),
        }
        if let Ok(mut jobs) = state.jobs.lock() {
            jobs.remove(&job_id);
        }
        let _ = app.emit("spark:library-changed", ());
    });
    Ok(returned)
}
#[tauri::command]
fn start_build(app: tauri::AppHandle, id: String) -> Reply<String> {
    begin_build(app, id)
}
#[tauri::command]
async fn validate_existing(app: tauri::AppHandle, window:tauri::WebviewWindow, id: String, spatial_edit: Option<bool>, play_revision:Option<String>) -> Reply<String> {
    let owner=window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _source_guard=if play_revision.is_some() {
            check_document_owner(&state,&id,&owner)?;
            Some(native_operations_native::source_guard()?)
        } else {None};
        let p = {
            let library = lock(&state.library)?;
            if spatial_edit == Some(true) { library.saved_project(&id) } else { library.get(&id) }.map_err(error)?
        };
        let i = inspect(&state, &p)?;
        if let Some(revision)=play_revision.as_deref() {
            if spatial_edit==Some(true) || p.fingerprint().map_err(error)?!=revision ||
                !core::build::can_play_unchanged_ce(&p,&i) || baboon_native::has_accepted_source(&state,&id)? ||
                p.builds.iter().any(|b|b.status=="validated" && b.project_fingerprint==revision) {
                return Err("The saved map or its build changed. Choose Play again.".into());
            }
            core::reject_links(&p.source.as_ref().ok_or("Open a CE map first.")?.preserved_path).map_err(error)?;
            asset_import_native::guard_import_sources(&state,&p)?;
            snapshot_project_state(&state,&p,"before-build")?;
        }
        let tools = if i.header.version == 609 {
            Toolchain::default()
        } else {
            project_tools(&state, &p)?
        };
        let job_id = uuid::Uuid::new_v4().to_string();
        let cancel = Arc::new(AtomicBool::new(false));
        let mut running = lock(&state.jobs)?;
        if !running.is_empty() {
            return Err("Wait for the active conversion job".into());
        }
        running.insert(job_id.clone(), cancel.clone());
        drop(running);
        let operation = if spatial_edit == Some(true) { build::validate_spatial_cache } else { build::validate_existing_cache };
        let result = operation(
            &p,
            &i,
            &tools,
            &state.root.join("jobs"),
            &job_id,
            cancel,
            |e| event(&app, e),
        );
        lock(&state.jobs)?.remove(&job_id);
        match result {
            Ok(r) => {
                let lib = lock(&state.library)?;
                lib.record_build(&id,&r).map_err(error)?;
                drop(lib);
                let _ = app.emit("spark:library-changed", ());
                Ok(if play_revision.is_some() {r.id} else {r.message})
            }
            Err(e) => {
                let message = e.to_string();
                event(
                    &app,
                    JobEvent {
                        job_id,
                        project_id: id,
                        phase: "failed".into(),
                        severity: "error".into(),
                        message: message.clone(),
                        progress: 100,
                        timestamp: chrono::Utc::now().to_rfc3339(),
                    },
                );
                Err(message)
            }
        }
    })
    .await
    .map_err(error)?
}
#[tauri::command]
fn cancel_build(state: State<AppState>, job_id: String) -> Reply<()> {
    let jobs = lock(&state.jobs)?;
    let cancel = jobs.get(&job_id).ok_or("Build is no longer active")?;
    cancel.store(true, Ordering::Relaxed);
    Ok(())
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AssetResult {
    project: Project,
    asset: Asset,
    mesh: MeshData,
    warnings: Vec<String>,
}
#[tauri::command]
async fn reduce_ce_obj(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    id: String,
    asset_id: String,
    expected_sha256: String,
    indices: Vec<u32>,
    part_counts: Vec<usize>,
) -> Reply<AssetResult> {
    let owner = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        check_document_owner(&state, &id, &owner)?;
        let lib = lock(&state.library)?;
        let (project, asset, imported) = core::asset_reduction::reduce_obj(
            &lib, &id, &asset_id, &expected_sha256, indices, part_counts,
        ).map_err(error)?;
        Ok(AssetResult { project, asset, mesh: imported.mesh, warnings: imported.warnings })
    }).await.map_err(error)?
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CopiedAssetResult {
    #[serde(flatten)]
    placed: AssetResult,
    #[serde(skip_serializing_if = "Option::is_none")]
    near_asset: Option<Asset>,
}

#[tauri::command]
async fn copy_project_asset(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    source_id: String,
    asset_id: String,
    target_id: String,
    expected_sha256: Option<String>,
    detail: Option<project::SceneryLod>,
) -> Reply<CopiedAssetResult> {
    let owner = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        check_document_owner(&state, &target_id, &owner)?;
        let lib = lock(&state.library)?;
        let (project, asset, imported, near_asset) = core::asset_transfer::copy_obj_with_detail(
            &lib, &source_id, &asset_id, &target_id, expected_sha256.as_deref(), detail.as_ref(),
        ).map_err(error)?;
        Ok(CopiedAssetResult {
            placed: AssetResult { project, asset, mesh: imported.mesh, warnings: imported.warnings },
            near_asset,
        })
    }).await.map_err(error)?
}
#[tauri::command]
async fn import_asset(app: tauri::AppHandle, window: tauri::WebviewWindow, id: String, path: Option<PathBuf>, expected_sha256: Option<String>, library_only: Option<bool>, copied: Option<core::asset_sources::CopiedModel>, artwork:Option<(String,String,Option<String>,String)>, artwork_slots:Option<Vec<(String,String)>>, artwork_uv:Option<Vec<f32>>, artwork_detail:Option<String>) -> Reply<Option<AssetResult>> {
    let owner=window.label().to_string();
    if let Some((asset_id,asset_sha,source_sha,encoded))=artwork {
        if path.is_some() || copied.is_some() || expected_sha256.is_some() || library_only!=Some(true) {
            return Err("Choose a single texture revision for the Asset Library.".into());
        }
        return tauri::async_runtime::spawn_blocking(move||{
            let state=app.state::<AppState>();
            check_document_owner(&state,&id,&owner)?;
            let original={
                let lib=lock(&state.library)?;
                owned_obj_preview_path(&lib,&id,&asset_id,&asset_sha,source_sha.as_deref())?
            };
            let model=core::asset_sources::revise_artwork_mapping(&original,&asset_sha,&encoded,artwork_slots.as_deref(),artwork_uv.as_deref(),artwork_detail.as_deref()).map_err(error)?;
            check_document_owner(&state,&id,&owner)?;
            let lib=lock(&state.library)?;
            if owned_obj_preview_path(&lib,&id,&asset_id,&asset_sha,source_sha.as_deref())?!=original {
                return Err("Model changed during texture import. Select it again.".into());
            }
            let (project,asset,imported)=core::asset_sources::register(&lib,&id,model,true).map_err(error)?;
            Ok(Some(AssetResult{project,asset,mesh:imported.mesh,warnings:imported.warnings}))
        }).await.map_err(error)?;
    }
    if let Some(copy) = copied {
        if path.is_some() || expected_sha256.is_some() {
            return Err("Choose either a file or a copied model.".into());
        }
        return tauri::async_runtime::spawn_blocking(move || {
            let state = app.state::<AppState>();
            check_document_owner(&state,&id,&owner)?;
            let model=core::asset_sources::prepare_copy(copy).map_err(error)?;
            check_document_owner(&state,&id,&owner)?;
            let lib=lock(&state.library)?;
            let (project,asset,imported)=core::asset_sources::register(&lib,&id,model,true).map_err(error)?;
            Ok(Some(AssetResult{project,asset,mesh:imported.mesh,warnings:imported.warnings}))
        }).await.map_err(error)?;
    }
    let path=if let Some(path)=path{path}else{let file = rfd::AsyncFileDialog::new()
        .set_title("Import a static model")
        .add_filter("Static models", &["obj","glb","gltf","jms","fbx"])
        .pick_file()
        .await;
    let Some(file) = file else { return Ok(None) };
    file.path().to_path_buf()};
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        check_document_owner(&state,&id,&owner)?;
        let tools=if path.extension().is_some_and(|ext|ext.eq_ignore_ascii_case("fbx")) {
            let project=lock(&state.library)?.get(&id).map_err(error)?;
            editing_tools(&state,&project)?
        }else{Toolchain::default()};
        // Parsing and external conversion must not hold the editor library lock.
        let workspace=lock(&state.library)?.root.clone();
        let model=core::asset_sources::prepare(&workspace,&path,expected_sha256.as_deref(),&tools,&id,|e|event(&app,e)).map_err(error)?;
        check_document_owner(&state,&id,&owner)?;
        let lib=lock(&state.library)?;
        let (project,asset,imported)=core::asset_sources::register(&lib,&id,model,library_only==Some(true)).map_err(error)?;
        Ok(Some(AssetResult{project,asset,mesh:imported.mesh,warnings:imported.warnings}))
    })
    .await
    .map_err(error)?
}
#[tauri::command]
async fn import_custom_sound(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,path:Option<PathBuf>,native_replacement:Option<bool>)->Reply<Option<serde_json::Value>>{
    let native_replacement=native_replacement.unwrap_or(false);
    let path=if let Some(path)=path { path } else {
        let picker=rfd::AsyncFileDialog::new().set_title("Import a custom sound into this map");
        let picker=if native_replacement {picker.add_filter("WAVE audio",&["wav"])}
            else {picker.add_filter("WAVE or Vorbis audio",&["wav","ogg"])};
        let Some(file)=picker.pick_file().await else{return Ok(None)};
        file.path().to_path_buf()
    };
    if native_replacement && !path.extension().and_then(|ext|ext.to_str()).is_some_and(|ext|ext.eq_ignore_ascii_case("wav")){
        return Err("Choose a WAV file for native sound replacement.".into());
    }
    let owner=window.label().to_string();
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();check_document_owner(&state,&project_id,&owner)?;let lib=lock(&state.library)?;let(project,asset)=core::custom_sounds::import(&lib,&project_id,&path).map_err(error)?;Ok(Some(serde_json::json!({"project":project,"asset":asset})))}).await.map_err(error)?
}
#[tauri::command]
async fn preview_custom_sound(app:tauri::AppHandle,project_id:String,asset_id:String,sha256:String)->Reply<core::custom_sounds::Preview>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let lib=lock(&state.library)?;core::custom_sounds::preview(&lib,&project_id,&asset_id,&sha256).map_err(error)}).await.map_err(error)?
}
#[tauri::command]
async fn inspect_map_ambience(app:tauri::AppHandle,project_id:String,bsp_index:Option<usize>)->Reply<core::bsp_audio::Inspection>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let project=lock(&state.library)?.get(&project_id).map_err(error)?;let source=project.source.as_ref().ok_or("Choose a preserved map to inspect its ambience")?;core::bsp_audio::inspect_ambience_for_bsp(&source.preserved_path,&source.sha256,bsp_index).map_err(error)}).await.map_err(error)?
}
#[tauri::command]
async fn import_animation_sources(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,paths:Option<Vec<PathBuf>>)->Reply<Vec<core::animations::AnimationAsset>>{
    let paths=if let Some(paths)=paths{paths}else{let Some(files)=rfd::AsyncFileDialog::new().set_title("Import Halo animations or an FBX animation").add_filter("Halo animations",&["jma","jmm","jmo","jmr","jmt","jmz","fbx","model_animations"]).pick_files().await else{return Ok(vec![])};files.into_iter().map(|f|f.path().to_path_buf()).collect()};
    if paths.is_empty()||paths.len()>16{return Err("Import between 1 and 16 animation files at a time".into());}let owner=window.label().to_string();
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();check_document_owner(&state,&project_id,&owner)?;let (project,root)={let lib=lock(&state.library)?;(lib.get(&project_id).map_err(error)?,lib.project_dir(&project_id).map_err(error)?)};
        if project.animations.len()+paths.len()>128{return Err("This project's animation library is full (128 assets)".into());}let tools=editing_tools(&state,&project)?;let mut imported=vec![];
        for path in paths{imported.push(core::animations::import_owned(&root,&path,&tools,&project_id,|e|event(&app,e)).map_err(error)?);}Ok(imported)
    }).await.map_err(error)?
}
#[tauri::command]
async fn trim_animation_clip(
    app: tauri::AppHandle, window: tauri::WebviewWindow, project_id: String,
    asset: core::animations::AnimationAsset, name: String, first: usize, last: usize,
) -> Reply<core::animations::AnimationAsset> {
    let owner = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        check_document_owner(&state, &project_id, &owner)?;
        let root = lock(&state.library)?.project_dir(&project_id).map_err(error)?;
        core::animations::trim_owned_clip(&root, &asset, &name, first, last).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn preview_animation_clip(app:tauri::AppHandle,project_id:String,asset:core::animations::AnimationAsset)->Reply<core::animations::AnimationClip>{
    tauri::async_runtime::spawn_blocking(move||{asset.validate().map_err(error)?;let state=app.state::<AppState>();let root=lock(&state.library)?.project_dir(&project_id).map_err(error)?;let folder=fs::canonicalize(root.join("animations").join(&asset.id)).map_err(error)?;let data=fs::canonicalize(&asset.data_path).map_err(error)?;
        if data.parent()!=Some(folder.as_path()){return Err("Animation preview must belong to this project's imported library".into());}core::animations::verified_clip(&asset).map_err(error)
    }).await.map_err(error)?
}
fn owned_obj_preview_path(
    library: &Library,
    project_id: &str,
    asset_id: &str,
    asset_sha256: &str,
    source_sha256: Option<&str>,
) -> Reply<PathBuf> {
    uuid::Uuid::parse_str(asset_id).map_err(error)?;
    let project = library.get(project_id).map_err(error)?;
    if project.source.as_ref().map(|source| source.sha256.as_str()) != source_sha256 {
        return Err("Map source changed before the model preview could load".into());
    }
    let asset = project.assets.iter().find(|asset| asset.id == asset_id && asset.kind == "obj")
        .ok_or("OBJ asset does not belong to this project")?;
    if asset.sha256 != asset_sha256 {
        return Err("Model revision changed before its preview could load".into());
    }
    if library.is_memory_first() {
        core::library::validate_local_input_path(&asset.path).map_err(error)?;
        Ok(asset.path.clone())
    } else {
        Ok(library.project_dir(project_id).map_err(error)?.join("assets").join(format!("{asset_id}.obj")))
    }
}

fn read_owned_obj_preview(path: &Path, asset_sha256: &str) -> Reply<MeshData> {
    Ok(read_owned_model(path,asset_sha256)?.mesh)
}

fn read_owned_model(path: &Path, asset_sha256: &str) -> Reply<assets::ObjImport> {
    // Legacy mesh JSON has no identity binding. Decode the admitted raw OBJ
    // and let the document reuse that exact geometry for its current revision.
    let bytes = bounded_read(path, 64 * 1024 * 1024)?;
    if core::hex_bytes(sha2::Sha256::digest(&bytes)) != asset_sha256 {
        return Err("Model source changed outside Spark; review and reimport it before previewing".into());
    }
    assets::parse_obj(std::str::from_utf8(&bytes).map_err(error)?)
        .map_err(error)
}

// Export only parsed geometry. Never send arbitrary OBJ comments, mtllib
// locations or private paths through the interchange export.
#[tauri::command]
async fn asset_linked_artwork(
    app: tauri::AppHandle, id: String, asset_id: String,
    asset_sha256: String, source_sha256: Option<String>, include_detail:Option<bool>,
) -> Reply<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let path = {
            let library = lock(&state.library)?;
            owned_obj_preview_path(&library,&id,&asset_id,&asset_sha256,source_sha256.as_deref())?
        };
        let bytes=bounded_read(&path,64*1024*1024)?;
        if core::hex_bytes(sha2::Sha256::digest(&bytes))!=asset_sha256 {
            return Err("Model source changed. Reopen the original model before loading its texture.".into());
        }
        let (base,detail,mapping)=assets::linked_images(std::str::from_utf8(&bytes).map_err(error)?).map_err(error)?;
        Ok(if include_detail==Some(true) {
            serde_json::Value::Array(vec![base.into(),detail.into(),mapping.into()])
        } else {serde_json::Value::String(base)})
    }).await.map_err(error)?
}

#[tauri::command]
async fn asset_linked_collision(
    app: tauri::AppHandle, id: String, asset_id: String,
    asset_sha256: String, source_sha256: Option<String>,
) -> Reply<Option<MeshData>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let path = {
            let library = lock(&state.library)?;
            owned_obj_preview_path(&library,&id,&asset_id,&asset_sha256,source_sha256.as_deref())?
        };
        Ok(read_owned_model(&path,&asset_sha256)?.collision.map(|shape|shape.mesh))
    }).await.map_err(error)?
}

#[tauri::command]
async fn asset_mesh(
    app: tauri::AppHandle,
    id: String,
    asset_id: String,
    asset_sha256: String,
    source_sha256: Option<String>,
) -> Reply<MeshData> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let path = {
            let library = lock(&state.library)?;
            owned_obj_preview_path(&library, &id, &asset_id, &asset_sha256, source_sha256.as_deref())?
        };
        read_owned_obj_preview(&path, &asset_sha256)
    }).await.map_err(error)?
}

#[cfg(test)]
mod obj_preview_tests {
    use super::*;

    #[test]
    fn preview_rejects_changed_registration_and_bytes_even_with_legacy_mesh_cache() {
        let root = tempfile::tempdir().unwrap();
        let library = Library::open(root.path()).unwrap();
        let mut project = library.create("OBJ preview").unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let folder = library.project_dir(&project.id).unwrap().join("assets");
        fs::create_dir_all(&folder).unwrap();
        let path = folder.join(format!("{id}.obj"));
        let original = b"v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";
        fs::write(&path, original).unwrap();
        fs::write(folder.join(format!("{id}.mesh.json")), "stale derived cache bytes").unwrap();
        let hash = core::hex_bytes(sha2::Sha256::digest(original));
        project.assets.push(Asset {
            id: id.clone(),
            name: "preview.obj".into(),
            kind: "obj".into(),
            sha256: hash.clone(),
            path: path.clone(),
            vertices: 3,
            triangles: 1,
            has_uvs: false,
            materials: vec![],
        });
        library.save(&project, None).unwrap();
        assert!(owned_obj_preview_path(&library, &project.id, &id, "stale", None).is_err());
        assert!(owned_obj_preview_path(&library, &project.id, &id, &hash, Some(&hash)).is_err());
        let admitted = owned_obj_preview_path(&library, &project.id, &id, &hash, None).unwrap();
        assert_eq!(admitted, path);
        let mesh = read_owned_obj_preview(&admitted, &hash).unwrap();
        assert_eq!(mesh.indices, [0, 1, 2]);

        let replacement = b"v 0 0 0\nv 2 0 0\nv 0 1 0\nf 1 2 3\n";
        assert_eq!(replacement.len(), original.len());
        fs::write(&path, replacement).unwrap();
        assert!(read_owned_obj_preview(&admitted, &hash).unwrap_err().contains("changed outside Spark"));
    }
}

#[tauri::command]
async fn preview_imported_collision(app:tauri::AppHandle,project_id:String,asset_id:String,source_sha256:String,scale:[f32;3],rotation:[f32;3])->Reply<core::model_build::SourceCollision>{
    uuid::Uuid::parse_str(&asset_id).map_err(error)?;
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();
        let (project,expected,memory_first)={let lib=lock(&state.library)?;(lib.get(&project_id).map_err(error)?,lib.project_dir(&project_id).map_err(error)?.join("assets").join(format!("{asset_id}.obj")),lib.is_memory_first())};
        if !project.assets.iter().any(|a|a.id==asset_id&&(memory_first||a.path==expected)){return Err("Import this model into the current project before checking its source collision".into());}
        core::model_build::source_collision(&project,&asset_id,&source_sha256,scale,rotation).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
fn inspect_template(state: State<AppState>, id: String) -> Reply<mcc::TemplateReport> {
    let p = lock(&state.library)?.get(&id).map_err(error)?;
    let (scenario,scenario_type) = if p.quick_forge.is_some() {(p.scenario_path().map_err(error)?,1)} else {let i=inspect(&state,&p)?;(i.scenario_path.clone(),i.header.scenario_type)};
    let template = lock(&state.settings)?
        .metadata_template_directory
        .clone()
        .ok_or("Choose an unpublished Excession metadata template folder in Settings")?;
    mcc::inspect_template(&template, &scenario, scenario_type).map_err(error)
}
#[tauri::command]
fn install_package(state: State<AppState>, id: String, build_id: String, update: Option<bool>) -> Reply<PathBuf> {
    uuid::Uuid::parse_str(&build_id).map_err(error)?;
    let lib = lock(&state.library)?;
    let p = lib.get(&id).map_err(error)?;
    let receipt = verified_build(&state, &p, &build_id)?;
    if !p.builds.iter().any(|b| b.id == build_id)
        || receipt.status != "validated"
        || receipt.project_fingerprint != p.fingerprint().map_err(error)?
    {
        return Err("Select a validated build of the current saved project".into());
    }
    let output = receipt.output.ok_or("Validated build has no map output")?;
    let expected = state.root.join("jobs").join(&build_id).join("output");
    if output.parent() != Some(expected.as_path())
        || Some(maps::hash_file(&output).map_err(error)?) != receipt.sha256
    {
        return Err("Build output integrity failed".into());
    }
    let root = lock(&state.managed)?
        .clone()
        .ok_or("MCC's managed mod root is unavailable")?;
    let template = lock(&state.settings)?
        .metadata_template_directory
        .clone()
        .ok_or("Choose an Excession metadata template in Settings")?;
    let manifest = lock(&state.installation)?
        .manifest_path
        .clone()
        .ok_or("MCC manifest registration is available on Windows")?;
    if update==Some(true) {
        return mcc::update_package(&root,&template,&output,&p,&build_id,&manifest).map_err(error);
    }
    let package = mcc::package(&root, &template, &output, &p, &build_id).map_err(error)?;
    if let Err(e) = mcc::register_root(&manifest, &root.mods) {
        if let Err(cleanup)=mcc::remove_package(&root,&p) {
            return Err(format!("Registration failed: {e}. Could not remove the new package at {}: {cleanup}",package.display()));
        }
        return Err(format!(
            "Registration failed and the new owned package was rolled back: {e}"
        ));
    }
    Ok(package)
}
#[tauri::command]
fn set_mcc_mod_registration(state: State<AppState>, id: String, register: bool) -> Reply<()> {
    let library = lock(&state.library)?;
    let project = library.get(&id).map_err(error)?;
    let root = lock(&state.managed)?.clone().ok_or("No managed mod root")?;
    let manifest = lock(&state.installation)?.manifest_path.clone().ok_or("MCC registration requires Windows")?;
    if register {
        if steam::is_mcc_running() { return Err("Close MCC before reconnecting mods".into()); }
        mcc::verify_package(&root,&project).map_err(error)?;
        mcc::register_root(&manifest,&root.mods).map_err(error)?;
    } else {
        mcc::unregister_empty_root(&manifest,&root).map_err(error)?;
    }
    Ok(())
}
#[tauri::command]
fn remove_package(state: State<AppState>, id: String) -> Reply<()> {
    let library = lock(&state.library)?;
    let p = library.get(&id).map_err(error)?;
    let root = lock(&state.managed)?.clone().ok_or("No managed mod root")?;
    mcc::remove_package(&root, &p).map_err(error)
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Readiness {
    mcc_found: bool,
    halo1_installed: bool,
    steam_available: bool,
    package_valid: bool,
    package_removable: bool,
    mods_empty: bool,
    package_problem: Option<String>,
    registered: bool,
    running: bool,
    launch_ready: bool,
    message: String,
    current_validated_build_id: Option<String>,
    current_spatial_build_id: Option<String>,
    current_export_build_id: Option<String>,
    current_build_message: String,
}
#[tauri::command]
async fn launch_readiness(app:tauri::AppHandle,id:String)->Reply<Readiness> {
    tauri::async_runtime::spawn_blocking(move||launch_readiness_state(&app.state::<AppState>(),&id)).await.map_err(error)?
}
fn launch_readiness_state(state:&AppState,id:&str)->Reply<Readiness> {
    let p = lock(&state.library)?.get(id).map_err(error)?;
    let install = lock(&state.installation)?.clone();
    let root = lock(&state.managed)?.clone();
    let package_valid = root
        .as_ref()
        .is_some_and(|r| mcc::verify_package(r, &p).is_ok());
    let (package_removable,package_problem)=match root.as_ref(){
        Some(r) if !package_valid && r.mods.join(&p.id).try_exists().unwrap_or(true) =>
            match mcc::check_package_removal(r,&p){
                Ok(())=>(true,None),
                Err(e)=>(false,Some(e.to_string())),
            },
        _=>(package_valid,None),
    };
    let registered = match (root.as_ref(), install.manifest_path.as_ref()) {
        (Some(r), Some(m)) => mcc::manifest_contains(m, &r.mods).unwrap_or(false),
        _ => false,
    };
    let mods_empty = registered && root.as_ref().is_some_and(|r|
        std::fs::read_dir(&r.mods).is_ok_and(|mut entries| entries.next().is_none()));
    let ready = install.halo1_installed
        && install.steam_executable.is_some()
        && package_valid
        && registered;
    let ce=p.active_build_target.as_ref().and_then(|id|p.build_targets.iter().find(|t|&t.id==id))
        .is_some_and(|t|t.builder=="invader-ce"&&matches!(t.runtime_id,runtime::RuntimeId::HaloCustomEdition|runtime::RuntimeId::ChupathingyCe));
    let current = current_build(&state, &p);
    let current_spatial_build_id = current.as_ref().ok().filter(|build| build.target=="ce-spatial").map(|build|build.id.clone());
    let current_export_build_id = current.as_ref().ok().map(|build| build.id.clone());
    let current = current.and_then(|record|{
        let header=maps::inspect_header(record.output.as_ref().ok_or("Validated output is missing")?).map_err(error)?;
        let expected=if ce{609}else{13};
        if header.version!=expected||header.extended {
            return Err(format!("Current validated output is cache {}. This {} workflow requires standard cache {}; use the matching runtime/export controls or compile the selected target.",header.version,if ce{"CE"}else{"MCC"},expected));
        }
        Ok(record)
    });
    let current_build_message = match &current {
        Ok(_) => {
            "Current saved project has an intact validated build; gameplay remains untested.".into()
        }
        Err(e) => e.clone(),
    };
    Ok(Readiness{mcc_found:install.mcc_path.is_some(),halo1_installed:install.halo1_installed,steam_available:install.steam_executable.is_some(),package_valid,package_removable,mods_empty,package_problem,registered,running:steam::is_mcc_running(),launch_ready:ready,current_validated_build_id:current.ok().map(|b|b.id),current_spatial_build_id,current_export_build_id,current_build_message,message:if ready{"Choose ‘Play Halo: MCC Anti-Cheat Disabled (Mods and Limited Services)’ in Steam. Launch mode and in-game load remain unverified."}else{"Build and install a validated local package before launching this project. Settings → Dependencies & setup explains missing tools and source data. Existing-object live edits use a separate exact-build adapter; arbitrary spawning, live BSP replacement and multiplayer AI replication remain unavailable for MCC."}.into()})
}
#[tauri::command]
fn launch_mcc(state: State<AppState>, id: String) -> Reply<String> {
    let ready = launch_readiness_state(&state, &id)?;
    if !ready.launch_ready {
        return Err(ready.message);
    }
    if ready.running {
        return Err(
            "MCC is already running. Close it and launch again so it enumerates new mods.".into(),
        );
    }
    steam::launch_steam(&*lock(&state.installation)?).map_err(error)?;
    Ok(ready.message)
}
#[tauri::command]
fn launch_native(state: State<AppState>) -> Reply<String> {
    let _ = state;
    Err("Register and inspect a separately installed runtime in Runtimes before opening it. The legacy executable preference is no longer executed.".into())
}
#[tauri::command]
fn launch_engine_take(state:State<AppState>,window:tauri::WebviewWindow,project_id:String,build_id:String,resolution:String)->Reply<String>{
    check_document_owner(&state,&project_id,window.label())?;let p=lock(&state.library)?.get(&project_id).map_err(error)?;let build=verified_build(&state,&p,&build_id)?;
    let tags=runtime_workbench::compiled_tags(&state,&p,&build)?;
    let workspace=tags.parent().ok_or("Native camera source workspace is unavailable")?;
    let metadata:serde_json::Value=serde_json::from_slice(&bounded_read(&workspace.join("engine-machinima.json"),1024*1024)?).map_err(error)?;
    if metadata.get("schemaVersion").and_then(|v|v.as_u64())!=Some(2){return Err("Rebuild this take with the current recording controls before launching; older diagnostic scripts can display console text".into());}
    let scenario=p.scenario_path().map_err(error)?;if metadata.get("scenario").and_then(|v|v.as_str())!=Some(scenario.as_str())||metadata.get("projectFingerprint").and_then(|v|v.as_str())!=Some(p.fingerprint().map_err(error)?.as_str()){return Err("This build does not contain the current native camera take. Save and rebuild it first".into());}
    let scenario_file=tags.join(core::safe_relative(&format!("{scenario}.scenario")).map_err(error)?);core::reject_links(&scenario_file).map_err(error)?;
    if metadata.get("scenarioSha256").and_then(|v|v.as_str())!=Some(maps::hash_file(&scenario_file).map_err(error)?.as_str()){return Err("The take's scenario tags changed after compilation. Rebuild before launching".into());}
    let tools=project_tools(&state,&p)?;let kit=tools.h1a_directory.ok_or("Select Halo: CE Mod Tools - MCC before launching a native take")?;let exe=kit.join("halo_tag_test.exe");core::reject_links(&exe).map_err(error)?;if !exe.is_file(){return Err("MCC Standalone (halo_tag_test.exe) is missing from the selected editing kit".into());}
    let size=match resolution.as_str(){"1080p"=>(1920,1080),"1440p"=>(2560,1440),"4k"=>(3840,2160),"desktop"=>{let monitor=window.current_monitor().map_err(error)?.ok_or("Monitor resolution unavailable; choose a capture resolution")?;(monitor.size().width,monitor.size().height)},_=>return Err("Choose desktop, 1080p, 1440p or 4k capture resolution".into())};
    if size.0<640||size.1<480||size.0>7680||size.1>4320{return Err("Native capture resolution must be between 640×480 and 7680×4320".into());}
    let init=workspace.join("spark-engine-take-init.txt");let variant=if p.source.as_ref().is_some_and(|s|s.cache_version>0){"game_variant slayer\r\n"}else{""};project::atomic_write(&init,format!("; Spark native take. Flashlight toggles camera and HUD.\r\n{variant}map_name \"{scenario}\"\r\n").as_bytes(),false).map_err(error)?;
    let mut command=std::process::Command::new(&exe);command.current_dir(&kit).args(["-window","-vidmode",&format!("{},{}",size.0,size.1),"-tags_dir"]).arg(&tags).arg("-data_dir").arg(workspace.join("data")).arg("-exec").arg(&init).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]{use std::os::windows::process::CommandExt;command.creation_flags(0x08000000);}
    let child=command.spawn().map_err(error)?;Ok(format!("MCC Standalone take launched at {}×{} (process {}). Toggle your flashlight for camera/HUD controls; record the game window with OBS. Retail MCC load and actor movement still require acceptance.",size.0,size.1,child.id()))
}
#[tauri::command]
fn reveal_folder(state: State<AppState>, kind: String, id: Option<String>) -> Reply<()> {
    let path = match kind.as_str() {
        "inbox" => state.root.join("Inbox"),
        "data" => state.root.clone(),
        "buildOutput" => {
            let ids=id.ok_or("Missing map and output IDs")?;
            let(project_id,build_id)=ids.split_once(':').ok_or("Expected map and output IDs")?;
            let project=lock(&state.library)?.get(project_id).map_err(error)?;
            let record=verified_build(&state,&project,build_id).or_else(|_|smart_edit_native::output_snapshot(&state,&project,build_id).and_then(|snapshot|verified_build(&state,&snapshot,build_id)))?;
            record.output.and_then(|p|p.parent().map(Path::to_path_buf)).ok_or("Validated map has no output folder")?
        },
        "project" => lock(&state.library)?
            .project_dir(&id.ok_or("Missing project ID")?)
            .map_err(error)?,
        "workingScripts" => {
            let ids=id.ok_or("Missing source project and native build IDs")?;
            let(project_id,build_id)=ids.split_once(':').ok_or("Expected source project and native build IDs")?;
            uuid::Uuid::parse_str(project_id).map_err(error)?;uuid::Uuid::parse_str(build_id).map_err(error)?;
            runtime_workbench::script_source_directory(&state,project_id,build_id)?
        },
        "quickforgeSources" => {
            let ids=id.ok_or("Missing source project and export job IDs")?;
            let (project_id,job_id)=ids.split_once(':').ok_or("Expected source project and export job IDs")?;
            uuid::Uuid::parse_str(project_id).map_err(error)?;uuid::Uuid::parse_str(job_id).map_err(error)?;
            let receipt=lock(&state.library)?.quickforge_receipt(project_id).map_err(error)?.ok_or("No retained source export for this project")?;
            let sources=receipt.sources.ok_or("This job has no source export")?;
            let expected=state.root.join("jobs").join(job_id).join("workspace");
            if receipt.project_id!=project_id||receipt.job_id!=job_id {
                return Err("This source export was superseded or its job identity differs; export again to open the current folder".into());
            }
            core::reject_links(&expected).map_err(error)?;core::reject_links(&sources.directory).map_err(error)?;
            let expected=fs::canonicalize(expected).map_err(error)?;
            if fs::canonicalize(&sources.directory).map_err(error)?!=expected {
                return Err("Source export path differs from its owned job folder".into());
            }
            expected
        },
        "mapBatch" => {
            let batch_id = id.ok_or("Missing batch ID")?;
            if uuid::Uuid::parse_str(&batch_id).map_err(error)?.to_string() != batch_id {
                return Err("Invalid batch ID".into());
            }
            let path = state.root.join("map-batches").join(&batch_id);
            let receipt: serde_json::Value = serde_json::from_slice(&bounded_read(&path.join("receipt.json"), 1024 * 1024)?).map_err(error)?;
            if receipt["batchId"].as_str() != Some(&batch_id) {
                return Err("Batch receipt does not match this output".into());
            }
            path
        },
        "tagArchive" => {
            let path=state.root.join("tag-exchanges");
            core::reject_links(&path).map_err(error)?;
            path
        },
        "tagExchange" => {
            let job_id = id.ok_or("Missing tag extraction ID")?;
            uuid::Uuid::parse_str(&job_id).map_err(error)?;
            let path=state.root.join("tag-exchanges").join(job_id).join("tags");
            core::reject_links(&path).map_err(error)?;
            path
        },
        "recoveredProject" => {
            let recovery_id=id.ok_or("Missing recovered project ID")?;
            core::source_recovery::directory(&state.root,&recovery_id).map_err(error)?
        },
        "tagImport" => {
            let ids=id.ok_or("Missing staged tag import IDs")?;
            let (project_id,job_id)=ids.split_once(':').ok_or("Expected target project and import job IDs")?;
            uuid::Uuid::parse_str(project_id).map_err(error)?;
            uuid::Uuid::parse_str(job_id).map_err(error)?;
            let path=state.root.join("tag-imports").join(project_id).join(job_id).join("tags");
            core::reject_links(&path).map_err(error)?;
            path
        },
        _ => return Err("Unknown folder shortcut".into()),
    };
    if !path.is_dir() {
        return Err("Folder does not exist".into());
    }
    #[cfg(windows)]
    {
        steam::command("explorer.exe")
            .arg(&path)
            .spawn()
            .map_err(error)?;
    }
    #[cfg(target_os = "macos")]
    {
        steam::command("open").arg(&path).spawn().map_err(error)?;
    }
    #[cfg(target_os = "linux")]
    {
        steam::command("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(error)?;
    }
    Ok(())
}
fn start_watcher(app: &tauri::AppHandle, state: &AppState) -> Reply<()> {
    *lock(&state.watcher)? = None;
    let local = state.root.join("Inbox");
    core::reject_links(&local).map_err(error)?;
    fs::create_dir_all(&local).map_err(error)?;
    let mut inboxes = vec![local.clone()];
    if lock(&state.settings)?.watch_shared_mcc_inbox {
        if let Some(root) = lock(&state.managed)?.clone() {inboxes.push(root.inbox);}
    }
    let (tx, rx) = std::sync::mpsc::channel();
    let mut watcher = notify::recommended_watcher(move |event| {
        let _ = tx.send(event);
    })
    .map_err(error)?;
    for inbox in &inboxes {
        watcher
            .watch(inbox, notify::RecursiveMode::NonRecursive)
            .map_err(error)?;
    }
    *lock(&state.watcher)? = Some(watcher);
    let app = app.clone();
    std::thread::spawn(move || {
        let mut observed: HashMap<PathBuf, (u64, std::time::SystemTime)> = HashMap::new();
        loop {
            match rx.recv_timeout(Duration::from_secs(2)) {
                Ok(_) => {}
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
                Err(_) => break,
            }
            let shared_enabled=app.state::<AppState>().settings.lock().map(|settings|settings.watch_shared_mcc_inbox).unwrap_or(false);
            let entries = inboxes
                .iter()
                .filter(|folder|*folder==&local||shared_enabled)
                .filter_map(|root| fs::read_dir(root).ok())
                .flatten();
            let mut present = std::collections::HashSet::new();
            for entry in entries.flatten() {
                let path = entry.path();
                present.insert(path.clone());
                let Some(ext) = path.extension() else {
                    continue;
                };
                if !ext.eq_ignore_ascii_case("map")
                    && !ext.eq_ignore_ascii_case("yelo")
                    && !ext.eq_ignore_ascii_case("zip")
                {
                    continue;
                }
                let Ok(meta) = entry.metadata() else { continue };
                if !meta.is_file() {
                    continue;
                }
                let stamp = (meta.len(), meta.modified().unwrap_or(std::time::UNIX_EPOCH));
                if observed.get(&path) != Some(&stamp) {
                    observed.insert(path.clone(), stamp);
                    continue;
                }
                let state = app.state::<AppState>();
                let key = format!("inbox:{}:{}:{:?}", path.display(), stamp.0, stamp.1);
                let already = state
                    .library
                    .lock()
                    .ok()
                    .and_then(|lib| lib.setting::<bool>(&key).ok())
                    .unwrap_or(false);
                if already {
                    continue;
                }
                let result = import_file(&state, &path);
                if let Ok(lib) = state.library.lock() {
                    let _ = lib.set_setting(&key, &true);
                }
                match result {
                    Ok(opened) => {
                        for open in opened {
                            let _ = app.emit("spark:imported", &open.project.id);
                            let _ = app.emit("spark:library-changed", ());
                            let auto = state.settings.lock().map(|s| s.auto_build).unwrap_or(false);
                            if auto {
                                if let Err(e) = begin_build(app.clone(), open.project.id.clone()) {
                                    event(&app,JobEvent{job_id:uuid::Uuid::new_v4().to_string(),project_id:open.project.id,phase:"blocked".into(),severity:"warning".into(),message:format!("Inbox import succeeded; automatic conversion blocked: {e}"),progress:0,timestamp:chrono::Utc::now().to_rfc3339()});
                                }
                            }
                        }
                    }
                    Err(e) => {
                        event(
                            &app,
                            JobEvent {
                                job_id: uuid::Uuid::new_v4().to_string(),
                                project_id: String::new(),
                                phase: "import".into(),
                                severity: "error".into(),
                                message: format!("{}: {e}", path.display()),
                                progress: 0,
                                timestamp: chrono::Utc::now().to_rfc3339(),
                            },
                        );
                    }
                }
            }
            observed.retain(|p, _| present.contains(p));
        }
    });
    Ok(())
}
fn check_document_owner(state:&AppState,id:&str,label:&str)->Reply<()> {
    if lock(&state.document_owners)?.get(id).is_some_and(|owner|owner!=label){return Err("This map is being edited in another Spark window. Close it there before editing it here.".into());}Ok(())
}
#[tauri::command]
fn initialize_mcc_inbox(app: tauri::AppHandle, state: State<AppState>) -> Reply<Bootstrap> {
    if steam::is_mcc_running() {
        return Err("Close MCC before initializing its managed mod folders".into());
    }
    let path = lock(&state.installation)?
        .mcc_path
        .clone()
        .ok_or("MCC installation is not available")?;
    *lock(&state.managed)? = Some(mcc::initialize(&path).map_err(error)?);
    let mut settings=lock(&state.settings)?.clone();settings.watch_shared_mcc_inbox=true;
    configure(&app,&state,settings)?;
    start_watcher(&app,&state)?;
    bootstrap_state(&state)
}
// Only exact, known tool executable filenames are eligible; no shell, arbitrary
// arguments or user-provided executable path can be launched via this API.
#[derive(Clone, Copy)]
struct ToolChoice { id: &'static str, filename: &'static str, group: &'static str, gui: bool }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ToolchainTool {
    id: String,
    available: bool,
    executable: Option<PathBuf>,
    launch_mode: String,
    detail: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ToolchainProbe {
    tool_id: String,
    sha256: String,
    byte_size: u64,
    mode: String,
    executed: bool,
    exit_code: Option<i32>,
    output: String,
    message: String,
}
fn probe_pipe<R: Read + Send + 'static>(mut stream: R) -> std::thread::JoinHandle<String> {
    std::thread::spawn(move || {
        // Drain even if output is long so a child cannot deadlock on a full pipe.
        // Only retain the first 12 KiB for UI display.
        let mut stored = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            match stream.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let room = 12_288usize.saturating_sub(stored.len());
                    stored.extend_from_slice(&chunk[..n.min(room)]);
                }
            }
        }
        String::from_utf8_lossy(&stored).to_string()
    })
}
#[cfg(all(windows, test))]
pub(crate) fn verify_cached_invader_info(target: &Path) {
    let settings = Settings { invader_directory: Some(target.to_owned()), ..Settings::default() };
    let choice = allowed_toolchain("haloCustomEdition", Some("legacyHek")).into_iter()
        .find(|tool| tool.filename.eq_ignore_ascii_case("invader-info.exe")).unwrap();
    let file = known_tool_file(&settings, choice).unwrap().unwrap();
    assert_eq!(maps::hash_file(&file).unwrap(), "e53229f0d65c0ec0df5ce70f77ab690776fc9e2eb720ba0c221dd4470f8deef4");
    let (status, output) = bounded_invader_info(&file).unwrap();
    assert_eq!(status, Some(0), "{output}");
    assert!(output.to_ascii_lowercase().contains("invader"));
    println!("Cached Invader version probe: {output}");
}

fn bounded_invader_info(file: &Path) -> Reply<(Option<i32>, String)> {
    // -i is Invader's documented read-only information/version operation.
    // There are no arbitrary user arguments, flags, paths or shell invocations.
    let mut child = std::process::Command::new(file)
        .arg("-i")
        .current_dir(file.parent().ok_or("Missing tool directory")?)
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().map_err(error)?;
    let stdout = probe_pipe(child.stdout.take().ok_or("Missing tool stdout")?);
    let stderr = probe_pipe(child.stderr.take().ok_or("Missing tool stderr")?);
    let start = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(error)? { break status; }
        if start.elapsed() >= Duration::from_secs(5) {
            let _ = child.kill();
            let _ = child.wait();
            // Join draining readers after termination so no background process remains.
            let _ = stdout.join(); let _ = stderr.join();
            return Err("Invader -i timed out; the diagnostic process was terminated".into());
        }
        std::thread::sleep(Duration::from_millis(30));
    };
    let stdout = stdout.join().map_err(|_| "Info output thread failed")?;
    let stderr = stderr.join().map_err(|_| "Info error thread failed")?;
    Ok((status.code(),format!("{}\n{}",stdout,stderr).trim().to_owned()))
}
/// Read-only file identity for every configured tool; for the Invader CLI only,
/// optionally run the documented -i information switch in a bounded console.
/// GUI editors remain native separate processes, never silently re-parented.
#[tauri::command]
async fn probe_toolchain_tool(app: tauri::AppHandle, runtime_id: String, tool_id: String, run_info: bool) -> Reply<ToolchainProbe> {
    // Hashing a 256 MiB executable or waiting for `-i` may take seconds. Run
    // outside the Tauri UI thread; preserve the exact same allowlist and limits.
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        probe_toolchain_tool_blocking(state, runtime_id, tool_id, run_info)
    }).await.map_err(error)?
}
fn probe_toolchain_tool_blocking(state: State<AppState>, runtime_id: String, tool_id: String, run_info: bool) -> Reply<ToolchainProbe> {
    if !cfg!(target_os="windows") {return Err("Native tool inspection requires the Windows desktop build".into());}
    let settings=lock(&state.settings)?.clone();
    let choice=allowed_toolchain(&runtime_id,settings.hek_flavor.as_deref()).into_iter()
        .find(|choice|choice.id==tool_id).ok_or("Tool is not allowed for this selected runtime/profile")?;
    let file=known_tool_file(&settings,choice)?.ok_or("Executable not found in configured tool folder")?;
    let size=fs::metadata(&file).map_err(error)?.len();
    if size>256*1024*1024 {return Err("Executable larger than supported 256 MiB audit limit".into());}
    let hash=maps::hash_file(&file).map_err(error)?;
    let can_info=!choice.gui && choice.group=="invader";
    if run_info && !can_info {return Err("Only compatible Invader CLI -i probes can execute in the embedded console".into());}
    let (exit_code,output,executed)=if run_info {
        let (code,text)=bounded_invader_info(&file)?;(code,text,true)
    }else{(None,String::new(),false)};
    Ok(ToolchainProbe{tool_id,sha256:hash,byte_size:size,
        mode:if choice.gui{"externalGui".into()}else{"integratedCli".into()},
        executed,exit_code,output,
        message:if executed{"Only Invader -i was executed. No content-build, tag-modification or map command ran. Tool version and target compatibility still require validation.".into()}
            else{"Read-only executable hash and size. No tool process executed.".into()}})
}
fn allowed_toolchain(runtime_id: &str, flavor: Option<&str>) -> Vec<ToolChoice> {
    core::tool_ecosystem::legacy_tools(runtime_id,flavor).unwrap_or_default().into_iter()
        .filter(|tool|tool.location!="baboon")
        .filter_map(|tool|tool.filename.as_deref().map(|filename|ToolChoice{
            id:&tool.id,filename,group:&tool.group,gui:tool.mode=="externalGui"
        })).collect()
}
fn known_tool_file(settings:&Settings, choice:ToolChoice)->Reply<Option<PathBuf>> {
    let root = if choice.group=="official" { settings.hek_directory.as_ref() }
        else { settings.invader_directory.as_ref() };
    let Some(root)=root else {return Ok(None)};
    // Refuse symlinked directories, reparse points, junctions or executable aliases.
    core::reject_links(root).map_err(error)?;
    let file=root.join(choice.filename);
    if !file.is_file() {return Ok(None)};
    core::reject_links(&file).map_err(error)?;
    let canonical_root=fs::canonicalize(root).map_err(error)?;
    if file.parent()!=Some(root.as_path()) {return Err("Tool is not located in configured tool directory".into());}
    let canonical_file=fs::canonicalize(&file).map_err(error)?;
    if canonical_file.parent()!=Some(canonical_root.as_path()) {return Err("Tool escaped configured tool directory".into());}
    if fs::metadata(&file).map_err(error)?.len()==0 {return Err("Tool executable is empty".into());}
    Ok(Some(canonical_file))
}
#[tauri::command]
fn toolchain_inventory(state:State<AppState>,runtime_id:String)->Reply<Vec<ToolchainTool>> {
    let settings=lock(&state.settings)?.clone();
    let mut tools:Vec<ToolchainTool>=allowed_toolchain(&runtime_id,settings.hek_flavor.as_deref()).into_iter().map(|choice|{
        let (file,detail)=match known_tool_file(&settings,choice) {
            Ok(Some(path)) => (Some(path),"Exact installed executable found. Version/runtime compatibility still requires owner testing.".to_string()),
            Ok(None) => (None,"Executable not found in configured tool folder.".to_string()),
            Err(reason) => (None,format!("Executable rejected: {reason}")),
        };
        Ok(ToolchainTool { id:choice.id.into(), available:cfg!(target_os="windows") && file.is_some(),executable:file,
            launch_mode:if choice.gui {"externalGui".into()} else {"integratedCli".into()},detail })
    }).collect::<Reply<_>>()?;
    if runtime_id=="mccSteam"&&settings.hek_flavor.as_deref()==Some("h1aEk") {
        let (executable,detail)=match baboon_native::installation(&state){Ok(i)=>(Some(i.executable),format!("Verified Baboon {} and matching Halo 1 definitions. Open a validated map's native tag handoff.",i.version)),Err(e)=>(None,e)};
        tools.push(ToolchainTool{id:"baboon".into(),available:cfg!(windows)&&executable.is_some(),executable,launch_mode:"sourceHandoff".into(),detail});
    }
    Ok(tools)
}
#[tauri::command]
fn launch_toolchain_tool(state:State<AppState>,runtime_id:String,tool_id:String,confirm_source_mutation:bool)->Reply<String> {
    if !cfg!(target_os="windows") {return Err("External Halo tool launching is currently supported only on Windows".into());}
    if !confirm_source_mutation {return Err("Confirm that the selected tool may write to its configured working tag directory".into());}
    let settings=lock(&state.settings)?.clone();
    let choice=allowed_toolchain(&runtime_id,settings.hek_flavor.as_deref()).into_iter()
        .find(|choice|choice.id==tool_id).ok_or("Tool is not enabled for this runtime/profile")?;
    if !choice.gui {return Err("CLI tools must run through an audited Guilty Spark workflow, not a bare terminal".into());}
    let file=known_tool_file(&settings,choice)?.ok_or("Executable is not installed in the configured tool directory")?;
    let dir=file.parent().ok_or("No working directory for tool")?;
    // This explicitly launches a separately installed GUI. It is not an embedded
    // game/editor bridge, does not alter a running Halo process, and never uses a shell.
    let child=std::process::Command::new(&file).current_dir(dir).spawn().map_err(error)?;
    Ok(format!("Launched {} beside Guilty Spark (PID {}). No scenario opened or game process modified.",choice.id,child.id()))
}

fn runtime_reports(state: &AppState) -> Reply<Vec<runtime::RuntimeReport>> {
    let registrations: Vec<runtime::RuntimeRegistration> = lock(&state.library)?
        .setting("runtimeRegistrations")
        .map_err(error)?;
    // Runtime verification reads/hashes files. Keep discovery available to
    // other UI requests while checking this consistent installation snapshot.
    let installation=lock(&state.installation)?.clone();
    runtime::report(&installation, &registrations).map_err(error)
}
#[tauri::command]
async fn runtime_report(app: tauri::AppHandle) -> Reply<Vec<runtime::RuntimeReport>> {
    tauri::async_runtime::spawn_blocking(move || runtime_reports(&app.state::<AppState>()))
        .await
        .map_err(error)?
}
#[tauri::command]
async fn runtime_hosting_plan(app:tauri::AppHandle,runtime_id:runtime::RuntimeId,action:runtime::HostingAction,project_id:Option<String>)->Reply<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let project=project_id.map(|id|lock(&state.library)?.get(&id).map_err(error)).transpose()?;
        let scenario_type=if let Some(project)=&project{if project.quick_forge.is_some(){Some(1)}else if project.source.is_some(){Some(inspect(&state,project)?.header.scenario_type)}else{None}}else{None};
        let plan=runtime::hosting_plan_for(runtime_id,action,scenario_type);
        Ok(serde_json::json!({"plan":plan,"mapTitle":project.as_ref().map(|p|&p.title),"scenarioType":scenario_type,"cacheVersion":project.as_ref().and_then(|p|p.source.as_ref().map(|s|s.cache_version))}))
    }).await.map_err(error)?
}
#[tauri::command]
async fn inspect_runtime_registration(
    registration: runtime::RuntimeRegistration,
) -> Reply<runtime::RuntimeInstallation> {
    tauri::async_runtime::spawn_blocking(move || {
        runtime::inspect_registration(&registration).map_err(error)
    })
    .await
    .map_err(error)?
}
#[tauri::command]
async fn inspect_runtime_launch(registration:runtime::RuntimeRegistration)->Reply<runtime::LaunchPlan>{
    tauri::async_runtime::spawn_blocking(move||runtime::prepare_launch(&registration).map_err(error)).await.map_err(error)?
}
#[tauri::command]
async fn register_runtime(
    app: tauri::AppHandle,
    registration: runtime::RuntimeRegistration,
) -> Reply<Vec<runtime::RuntimeReport>> {
    tauri::async_runtime::spawn_blocking(move || {
        runtime::inspect_registration(&registration).map_err(error)?;
        let state = app.state::<AppState>();
        let before:Vec<runtime::RuntimeRegistration>=lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
        if let Some(review)=&registration.reviewed_companion{runtime_connections::verify_companion_review(&registration.executable,review)?;}
        let lib = lock(&state.library)?;
        let mut registrations: Vec<runtime::RuntimeRegistration> =
            lib.setting("runtimeRegistrations").map_err(error)?;
        if registration.reviewed_companion.is_some()&&serde_json::to_value(&registrations).map_err(error)?!=serde_json::to_value(&before).map_err(error)?{return Err("Runtime profiles changed during review; no registration was overwritten. Inspect the selected profile again.".into());}
        runtime::remember_registration(&mut registrations, registration).map_err(error)?;
        lib.set_setting("runtimeRegistrations", &registrations)
            .map_err(error)?;
        drop(lib);
        let reports=runtime_reports(&state)?;
        let _=app.emit("spark:runtime-connections-changed",());
        Ok(reports)
    })
    .await
    .map_err(error)?
}
#[tauri::command]
async fn prepare_runtime_ce_resources(app: tauri::AppHandle, registration_id: String, expected_data_root: PathBuf) -> Reply<core::runtime_content::PreparedCeResources> {
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>();
        let profiles: Vec<runtime::RuntimeRegistration>=lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
        if profiles.len()>24 {return Err("Runtime profile limit exceeded".into());}
        let selected=profiles.iter().find(|item|item.id==registration_id).ok_or("Runtime profile is no longer registered")?;
        if !selected.runtime_id.is_native(){return Err("CE resource setup is for connected OpenCE/Chupathingy content libraries".into());}
        let installed=runtime::inspect_registration(selected).map_err(error)?;
        core::reject_links(&expected_data_root).map_err(error)?;
        if fs::canonicalize(&expected_data_root).map_err(error)?!=installed.data_root {return Err("Save the changed content folder before setting up CE resources".into());}
        let source=runtime_connections::ce_resource_source(&state)?;
        let result=core::runtime_content::prepare_ce_resources(&installed.data_root,&source).map_err(error)?;
        let _=app.emit("spark:runtime-connections-changed",());Ok(result)
    }).await.map_err(error)?
}
#[tauri::command]
fn list_runtime_registrations(state: State<'_, AppState>) -> Reply<Vec<runtime::RuntimeRegistration>> {
    let profiles: Vec<runtime::RuntimeRegistration> = lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
    if profiles.len() > 24 { return Err("Runtime profile limit exceeded".into()); }
    Ok(profiles)
}
#[tauri::command]
async fn activate_runtime_registration(app: tauri::AppHandle, registration_id: String) -> Reply<Vec<runtime::RuntimeReport>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>(); let library=lock(&state.library)?;
        let mut profiles: Vec<runtime::RuntimeRegistration> = library.setting("runtimeRegistrations").map_err(error)?;
        runtime::activate_registration(&mut profiles,&registration_id).map_err(error)?;
        library.set_setting("runtimeRegistrations",&profiles).map_err(error)?; drop(library);
        let reports=runtime_reports(&state)?; let _=app.emit("spark:runtime-connections-changed",()); Ok(reports)
    }).await.map_err(error)?
}
fn runtime_registration(
    state: &AppState,
    id: runtime::RuntimeId,
) -> Reply<runtime::RuntimeRegistration> {
    let registrations: Vec<runtime::RuntimeRegistration> = lock(&state.library)?
        .setting("runtimeRegistrations")
        .map_err(error)?;
    registrations
        .into_iter()
        .find(|r| r.runtime_id == id)
        .ok_or("Register a separately installed runtime first".into())
}
#[tauri::command]
async fn runtime_inventory(
    app: tauri::AppHandle,
    runtime_id: runtime::RuntimeId,
    map_names: Option<Vec<String>>,
) -> Reply<runtime::RuntimeInventory> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        if let Some(names) = map_names {
            if runtime_id != runtime::RuntimeId::HaloCustomEdition {
                return Err("Rotation checks require Halo Custom Edition".into());
            }
            runtime::inventory_ce_rotation(&runtime_registration(&state, runtime_id)?, &names).map_err(error)
        } else if runtime_id == runtime::RuntimeId::MccSteam {
            runtime::inventory_mcc(&*lock(&state.installation)?).map_err(error)
        } else {
            runtime::inventory_maps(&runtime_registration(&state, runtime_id)?).map_err(error)
        }
    })
    .await
    .map_err(error)?
}
#[tauri::command]
async fn choose_runtime_path(kind: String) -> Reply<Option<PathBuf>> {
    let dialog =
        rfd::AsyncFileDialog::new().set_title("Choose a separately installed Halo runtime path");
    match kind.as_str() {
        "executable" => Ok(dialog.pick_file().await.map(|f| f.path().into())),
        "root" | "dataRoot" => Ok(dialog.pick_folder().await.map(|f| f.path().into())),
        _ => Err("Unknown runtime path kind".into()),
    }
}
fn registered_runtime_command(state:&AppState,registration:&runtime::RuntimeRegistration,plan:&runtime::LaunchPlan)->Reply<std::process::Command>{
    registered_runtime_command_at(state,registration,plan,None)
}
fn registered_runtime_command_at(state:&AppState,registration:&runtime::RuntimeRegistration,plan:&runtime::LaunchPlan,owned_profile:Option<&Path>)->Reply<std::process::Command>{
    let executable=runtime::process_path(&plan.executable).map_err(error)?;
    if plan.runtime_id != registration.runtime_id || maps::hash_file(&executable).map_err(error)? != plan.executable_sha256 {
        return Err("Runtime executable changed after inspection; prepare the launch again".into());
    }
    let forerunner = plan.profile_interface.as_deref()==Some("forerunner");
    if let Some(review)=&registration.reviewed_companion{runtime_connections::verify_companion_review(&executable,review)?;}
    let mut command=steam::command(executable.to_string_lossy().as_ref());
    if forerunner {
        // Only this exact reviewed engine implements the private config/path contract.
        // Do not inherit another engine's config, test, hosting or startup overrides.
        for (key, _) in std::env::vars_os().filter(|(key,_)|key.to_string_lossy().to_ascii_uppercase().starts_with("HALO_")) {
            command.env_remove(key);
        }
    }
    command.current_dir(runtime::process_path(&plan.cwd).map_err(error)?).args(&plan.args).envs(&plan.environment);
    if forerunner || plan.environment.get("HALO_DATA_ROOT").is_some_and(|data|fs::canonicalize(&registration.root).ok()!=fs::canonicalize(data).ok()) {
        // Shared content never implies shared writable profile state.
        core::safe_relative(&registration.id).map_err(error)?;
        if std::path::Path::new(&registration.id).components().count()!=1 { return Err("Invalid runtime profile identifier".into()); }
        let private=owned_profile.map(Path::to_path_buf).unwrap_or_else(||state.root.join("runtime-state").join(&registration.id));
        core::reject_links(&private).map_err(error)?;
        for (key,folder) in [("HALO_SAVE_ROOT","saves"),("HALO_LOG_ROOT","logs"),("HALO_CACHE_ROOT","cache")] {
            let directory=private.join(folder); core::reject_links(&directory).map_err(error)?;
            fs::create_dir_all(&directory).map_err(error)?;
            command.env(key,runtime::process_path(&directory).map_err(error)?);
        }
        if forerunner {
            let config=private.join("config.toml");
            core::reject_links(&config).map_err(error)?;
            match fs::OpenOptions::new().write(true).create_new(true).open(&config) {
                Ok(mut file) => {
                    // Existing engine settings are never replaced on a later launch.
                    std::io::Write::write_all(&mut file,b"# Forerunner settings for this Spark runtime profile.\n").map_err(error)?;
                    file.sync_all().map_err(error)?;
                }
                Err(problem) if problem.kind()==std::io::ErrorKind::AlreadyExists => {}
                Err(problem) => return Err(error(problem)),
            }
            core::reject_links(&config).map_err(error)?;
            let metadata=fs::metadata(&config).map_err(error)?;
            if !metadata.is_file() || metadata.len()>1024*1024 {
                return Err("Forerunner profile settings must be a regular file no larger than 1 MiB".into());
            }
            command.arg("--config").arg(runtime::process_path(&config).map_err(error)?);
            command.env("HALO_MOVE_OLD_MAP_FOLDERS","no")
                .env("HALO_NET_MAP_DOWNLOADS","never")
                .env("HALO_UPDATE_AUTO","false");
            // Do not enable the newer, unbuilt game.start_map interface or a wave director.
        }
    }
    if maps::hash_file(&executable).map_err(error)? != plan.executable_sha256 {
        return Err("Runtime executable changed while preparing its profile; no launch was attempted".into());
    }
    Ok(command)
}
#[tauri::command]
async fn launch_registered_runtime(
    app: tauri::AppHandle,
    runtime_id: runtime::RuntimeId,
    expected_registration_id: Option<String>,
) -> Reply<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        if runtime_id == runtime::RuntimeId::MccSteam {
            let installation = lock(&state.installation)?.clone();
            if steam::is_mcc_running() { return Err("MCC is already running".into()); }
            steam::launch_steam(&installation).map_err(error)?;
            return Ok("Opened MCC's Steam launch workflow. Choose Play Halo: MCC Anti-Cheat Disabled (Mods and Limited Services). No map was deployed or selected; game loading remains unverified.".into());
        }
        let registration = runtime_registration(&state, runtime_id)?;
        if expected_registration_id.as_ref().is_some_and(|id| id!=&registration.id) {
            return Err("The active game profile changed. Send the layout to the new profile first.".into());
        }
        let plan = runtime::prepare_launch(&registration).map_err(error)?;
        let canonical_data = fs::canonicalize(&state.root).map_err(error)?;
        if plan.executable.starts_with(canonical_data.join("archives")) || plan.executable.starts_with(canonical_data.join("Inbox")) {
            return Err("Archived or Inbox executables cannot be launched. Use a separately installed runtime.".into());
        }
        let pack_root=runtime_mods_native::apply_for_launch(&state,&registration)?;
        let mut command=registered_runtime_command(&state,&registration,&plan)?;
        if let Some(root)=pack_root{command.env("HALO_DATA_ROOT",runtime::process_path(&root).map_err(error)?);}
        command.spawn().map_err(error)?;
        Ok(plan.warnings.join(" "))
    }).await.map_err(error)?
}
const FORGE_LIVE_SCENERY: &str = "forge.hmv_live_fixed_scenery.v1";
const FORGE_LIVE_NETWORK_OBJECTS: &str = "forge.hmv_live_fixed_network_objects.v1";
const FORGE_LIVE_CAMPAIGN_SCENERY: &str = "forge.hmv_live_campaign_scenery.v1";

struct CampaignLiveTarget {
    map: String,
    name: String,
    tag: String,
    checksum: u32,
}

struct ForgeLiveSession {
    child: std::process::Child,
    _profile: tempfile::TempDir,
    project_id: String,
    capability: &'static str,
    campaign: Option<CampaignLiveTarget>,
    request: PathBuf,
    snapshot: PathBuf,
}

impl Drop for ForgeLiveSession {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn forge_live_header(bytes: &[u8]) -> Reply<(&str, &'static str, usize)> {
    if !(64..=65536).contains(&bytes.len()) || bytes.get(..4) != Some(b"HFRG")
        || bytes[4..12] != [7, 0, 64, 0, 0, 0, 0, 0]
        || bytes[48..54] != [0, 0, 1, 0, 1, 0]
    {
        return Err("Live Link needs an HMV with one placement and one base tag.".into());
    }
    let name_size = bytes[12..44].iter().position(|byte| *byte == 0).unwrap_or(32);
    let name = std::str::from_utf8(&bytes[12..12 + name_size]).map_err(error)?;
    if name.is_empty() || name.len() > 31 || !name.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_') {
        return Err("The HMV needs a valid base map name.".into());
    }
    let capability = match bytes.get(64..68) {
        Some(b"necs") => FORGE_LIVE_SCENERY,
        Some(b"ihev" | b"paew" | b"piqe") => FORGE_LIVE_NETWORK_OBJECTS,
        _ => return Err("Live Link supports fixed scenery, vehicles, weapons and equipment.".into()),
    };
    // The one tag path follows the header. Its length locates the placement.
    let path_size = usize::from(*bytes.get(68).ok_or("Missing Live Link tag path.")?);
    let start = 69 + path_size;
    let record = bytes.get(start..start + 48).ok_or("Missing Live Link placement.")?;
    let meta_size = usize::from(u16::from_le_bytes([bytes[54], bytes[55]]));
    if !(1..=127).contains(&path_size) || start + 48 + meta_size != bytes.len()
        || record[..3] != [0, 0, 0] || record[28..35] != [0, 0, 1, 0, 0, 0, 0x11]
        || record[35..].iter().any(|&value| value != 0)
    {
        return Err("Live Link needs a single fixed placement at start with no custom respawn.".into());
    }
    Ok((name, capability, start + 4))
}

#[cfg(test)]
#[test]
fn live_forge_admits_only_fixed_scenery_and_network_placement_groups() {
    const PATH: &[u8] = b"test";
    let record = 69 + PATH.len();
    let mut hmv = vec![0; record + 48 + 4];
    hmv[..12].copy_from_slice(b"HFRG\x07\0\x40\0\0\0\0\0");
    hmv[12..22].copy_from_slice(b"bloodgulch");
    hmv[48..56].copy_from_slice(&[0, 0, 1, 0, 1, 0, 4, 0]);
    hmv[68] = PATH.len() as u8;
    hmv[69..record].copy_from_slice(PATH);
    hmv[record + 30] = 1;
    hmv[record + 34] = 0x11;
    for (group, feature) in [
        (b"necs", FORGE_LIVE_SCENERY),
        (b"ihev", FORGE_LIVE_NETWORK_OBJECTS),
        (b"paew", FORGE_LIVE_NETWORK_OBJECTS),
        (b"piqe", FORGE_LIVE_NETWORK_OBJECTS),
    ] {
        hmv[64..68].copy_from_slice(group);
        assert_eq!(forge_live_header(&hmv).unwrap().1, feature);
    }
    hmv[64..68].copy_from_slice(b"hcam");
    assert!(forge_live_header(&hmv).is_err());
    hmv[64..68].copy_from_slice(b"ihev");
    hmv[record + 34] = 0x21;
    assert!(forge_live_header(&hmv).is_err());
}

/// Exchange HMV files only with the private profile used by a normal Spark
/// launch. Live Link owns a separate temporary profile and its own protocol.
#[tauri::command]
async fn exchange_forge_layout(
    app: tauri::AppHandle, project_id: String, registration_id: String,
    expected_sha256: String, action: String, layout: Option<Vec<u8>>, review: Option<String>,
) -> Reply<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Read;
        let state = app.state::<AppState>();
        let library = lock(&state.library)?;
        let project = library.get(&project_id).map_err(error)?;
        let registrations: Vec<runtime::RuntimeRegistration> = library.setting("runtimeRegistrations").map_err(error)?;
        drop(library);
        let source = project.source.as_ref().ok_or("Open an original Xbox multiplayer map.")?;
        let header = maps::inspect_header(&source.preserved_path).map_err(error)?;
        let name = header.name.to_ascii_lowercase();
        if source.sha256 != expected_sha256 || header.version != 5 || header.scenario_type != 1 ||
            name.is_empty() || name.len() > 31 || !name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_') {
            return Err("Reopen the matching original Xbox multiplayer map.".into());
        }
        let profile = registrations.into_iter().find(|r| r.runtime_id==runtime::RuntimeId::OpenCe).filter(|r|r.id==registration_id)
            .ok_or("Connect Forerunner in Games & tools first.")?;
        let plan = runtime::prepare_launch(&profile).map_err(error)?;
        if plan.profile_interface.as_deref()!=Some("forerunner") || Path::new(&profile.id).components().count()!=1 {
            return Err("Review a Forerunner profile in Games & tools.".into());
        }
        core::safe_relative(&profile.id).map_err(error)?;
        let companion = profile.reviewed_companion.as_ref().ok_or("Review Forerunner first.")?;
        companion.capabilities.require_native_features(&["forge.hmv_base_placements.v1".into()]).map_err(error)?;
        let root = plan.environment.get("HALO_DATA_ROOT").map(PathBuf::from).unwrap_or(profile.root);
        let cache = root.join("maps").join(format!("{name}.map"));
        core::reject_links(&cache).map_err(error)?;
        if maps::hash_file(&cache).map_err(error)? != source.sha256 {
            return Err("Open this profile’s matching map. The installed copy differs from your project.".into());
        }
        let folder = state.root.join("runtime-state").join(&profile.id).join("saves").join("forge").join(&name);
        core::reject_links(&folder).map_err(error)?;
        if action == "receive" {
            let path = folder.join("forerunner.hmv");
            core::reject_links(&path).map_err(error)?;
            let file = fs::File::open(&path).map_err(|e| if e.kind()==std::io::ErrorKind::NotFound {
                format!("Launch Forerunner from Spark, open {name} and choose Forge Tools → Save Layout (.HMV) first.")
            } else { error(e) })?;
            if !file.metadata().map_err(error)?.is_file() {return Err("Select a regular Forge save.".into());}
            let mut bytes = Vec::new();
            file.take(65537).read_to_end(&mut bytes).map_err(error)?;
            project::check_forge_exchange(&bytes, &name, header.crc32).map_err(error)?;
            return Ok(serde_json::json!({"layout":bytes}));
        }
        let bytes=layout.ok_or("Choose a Forge layout first.")?;
        project::check_forge_exchange(&bytes, &name, header.crc32).map_err(error)?;
        let revision=project::forge_import_revision(&folder).map_err(error)?;
        // Preserve 64-bit file identities across the WebView boundary.
        let token=serde_json::to_string(&(&profile.id,&expected_sha256,&revision,core::hex_bytes(sha2::Sha256::digest(&bytes)))).map_err(error)?;
        let exists=folder.join("import.hmv").try_exists().map_err(error)?;
        if action=="review" {return Ok(serde_json::json!({"review":token,"exists":exists}));}
        if action!="send" || review.as_deref()!=Some(&token) {
            return Err("The Forge import changed. Review the layout again before sending.".into());
        }
        fs::create_dir_all(&folder).map_err(error)?;
        let backup=project::send_forge_import(&folder, &bytes, &name, header.crc32, &revision).map_err(error)?;
        Ok(serde_json::json!({"backup":backup}))
    }).await.map_err(error)?
}

#[tauri::command]
async fn start_forge_live(
    app: tauri::AppHandle, window: tauri::WebviewWindow, project_id: String,
    registration_id: String, layout: Vec<u8>, campaign_object_id: Option<String>,
) -> Reply<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        check_document_owner(&state, &project_id, window.label())?;
        let mut live = lock(&state.forge_live)?;
        if let Some(session) = live.as_mut() {
            if session.child.try_wait().map_err(error)?.is_none() {
                return Err("Stop the current Forerunner Live Link session first.".into());
            }
        }
        live.take();
        let library = lock(&state.library)?;
        let project = library.get(&project_id).map_err(error)?;
        let registrations: Vec<runtime::RuntimeRegistration> = library.setting("runtimeRegistrations").map_err(error)?;
        drop(library);
        let source = project.source.as_ref().ok_or("Open a preserved stock Xbox map.")?;
        let header = maps::inspect_header(&source.preserved_path).map_err(error)?;
        let campaign = if let Some(id) = campaign_object_id {
            if !layout.is_empty() || source.cache_version != 5 || header.scenario_type != 0 || project.quick_forge.is_some() {
                return Err("Campaign Live Link requires an original Xbox campaign placement.".into());
            }
            let map = maps::inspect_map(&source.preserved_path, None).map_err(error)?;
            if map.sha256 != source.sha256 {
                return Err("The campaign source changed after import.".into());
            }
            let original = map.objects.iter().find(|object| object.id == id && object.kind == "Scenery")
                .ok_or("Select original named campaign scenery.")?;
            let selected = project.scene.iter().find(|object| object.id == id)
                .ok_or("The selected scenery is missing from this project.")?;
            if selected.source_model.is_some() || selected.source_offset != original.source_offset ||
                selected.tag_id != original.tag_id || original.source_offset.is_none() {
                return Err("The selected scenery no longer uses its original campaign placement.".into());
            }
            let name = map.authored_object_names.get(&id).filter(|name| !name.is_empty() && name.len() <= 31 &&
                name.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_'))
                .ok_or("This scenery has no supported native campaign name.")?;
            let tag = map.tags.iter().find(|tag| Some(tag.id) == original.tag_id && tag.class == "scen")
                .ok_or("This scenery has no matching native tag.")?;
            let short = map.scenario_path.rsplit(['/', '\\']).next().unwrap_or_default().to_ascii_lowercase();
            if short.is_empty() || short.len() > 31 || !short.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_') {
                return Err("The campaign has no supported scenario name.".into());
            }
            Some(CampaignLiveTarget {
                map: short, name: name.clone(), tag: tag.path.replace('/', "\\").to_ascii_lowercase(), checksum: header.crc32,
            })
        } else {
            None
        };
        let (name, capability) = if let Some(target) = &campaign {
            (target.map.as_str(), FORGE_LIVE_CAMPAIGN_SCENERY)
        } else {
            let (name, capability, _) = forge_live_header(&layout)?;
            if source.cache_version != 5 || header.scenario_type != 1 ||
                header.crc32.to_le_bytes() != layout[44..48] {
                return Err("Live Link currently needs the matching stock Xbox multiplayer cache.".into());
            }
            (name, capability)
        };
        let registration = registrations.into_iter().find(|item| item.id == registration_id)
            .ok_or("Choose a reviewed Forerunner runtime.")?;
        let plan = runtime::prepare_launch(&registration).map_err(error)?;
        if plan.profile_interface.as_deref() != Some("forerunner") {
            return Err("Live Link requires a reviewed Forerunner runtime profile.".into());
        }
        let canonical_data = fs::canonicalize(&state.root).map_err(error)?;
        if plan.executable.starts_with(canonical_data.join("archives")) || plan.executable.starts_with(canonical_data.join("Inbox")) {
            return Err("Archived or Inbox executables cannot be launched. Use a separately installed runtime.".into());
        }
        let review = registration.reviewed_companion.as_ref().ok_or("Review the Forerunner runtime first.")?;
        review.capabilities.require_native_features(&[capability.into()]).map_err(error)?;
        let root = plan.environment.get("HALO_DATA_ROOT").map(PathBuf::from).unwrap_or(registration.root.clone());
        let cache = root.join("maps").join(format!("{name}.map"));
        core::reject_links(&cache).map_err(error)?;
        if maps::hash_file(&cache).map_err(error)? != source.sha256 {
            return Err("Forerunner's installed stock map differs from the opened map.".into());
        }
        let profiles = state.root.join("runtime-state");
        core::reject_links(&profiles).map_err(error)?;
        fs::create_dir_all(&profiles).map_err(error)?;
        let profile = tempfile::Builder::new().prefix("forge-live-").tempdir_in(profiles).map_err(error)?;
        let mut command = registered_runtime_command_at(&state, &registration, &plan, Some(profile.path()))?;
        let forge = profile.path().join("saves").join("forge").join(name);
        fs::create_dir_all(&forge).map_err(error)?;
        if let Some(target) = &campaign {
            command.env("HALO_SPARK_CAMPAIGN_SCENERY", &target.name);
        } else {
            core::project::atomic_write(&forge.join("import.hmv"), &layout, false).map_err(error)?;
        }
        let token = uuid::Uuid::new_v4().simple().to_string();
        command.env("HALO_SPARK_FORGE_LIVE", &token)
            .env("HALO_NET_ONLINE", "false").env("HALO_NET_PUBLIC_LOBBY", "false")
            .env("HALO_NET_HOST_PUBLIC", "false").env("HALO_NET_COOP_PUBLIC", "false")
            .env("HALO_NET_LIST_GAMES", "false").env("HALO_NET_REPORT_HOSTED", "false")
            .env("HALO_NET_ALLOW_UPNP", "false").env("HALO_NET_JOIN_FROM_CLIPBOARD", "never");
        let child = command.spawn().map_err(error)?;
        *live = Some(ForgeLiveSession {
            child, _profile: profile, project_id, capability, campaign,
            request: forge.join(format!("spark-{token}-in.hmv")),
            snapshot: forge.join(format!("spark-{token}-out.hmv")),
        });
        Ok(())
    }).await.map_err(error)?
}

#[tauri::command]
fn exchange_forge_live(
    app: tauri::AppHandle, window: tauri::WebviewWindow, project_id: String,
    expected: Option<Vec<u8>>, layout: Option<Vec<u8>>, stop: Option<bool>,
) -> Reply<Option<Vec<u8>>> {
    use std::io::Read;
    let state = app.state::<AppState>();
    check_document_owner(&state, &project_id, window.label())?;
    let mut live = lock(&state.forge_live)?;
    if stop.unwrap_or(false) && live.as_ref().is_none_or(|session| session.project_id == project_id) {
        live.take();
        return Ok(None);
    }
    let session = live.as_mut().filter(|item| item.project_id == project_id)
        .ok_or("This project has no active Forerunner Live Link session.")?;
    if session.child.try_wait().map_err(error)?.is_some() {
        live.take();
        return Err("The linked Forerunner session has ended.".into());
    }
    core::reject_links(&session.snapshot).map_err(error)?;
    let file = match fs::File::open(&session.snapshot) {
        Ok(file) => file,
        Err(problem) if problem.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(problem) => return Err(error(problem)),
    };
    let mut observed = Vec::new();
    file.take(65537).read_to_end(&mut observed).map_err(error)?;
    let (map, capability, position) = forge_live_header(&observed)?;
    if let Some(target) = &session.campaign {
        if capability != FORGE_LIVE_SCENERY || map != target.map ||
            observed[44..48] != target.checksum.to_le_bytes() ||
            !observed[69..position - 4].eq_ignore_ascii_case(target.tag.as_bytes()) {
            return Err("The running campaign map or scenery differs from this Live Link target.".into());
        }
    } else if capability != session.capability {
        return Err("The game's placement differs from the Live Link session type.".into());
    }
    if let Some(layout) = layout {
        if expected.as_ref() != Some(&observed) {
            return Err("Forerunner's placement changed. Read the game position before retrying.".into());
        }
        if forge_live_header(&layout)? != (map, capability, position)
            || observed[..60] != layout[..60] || observed[64..position] != layout[64..position]
            || observed[position + 12..] != layout[position + 12..] {
            return Err("Live Link can change only the linked placement's position.".into());
        }
        core::reject_links(&session.request).map_err(error)?;
        core::project::atomic_write(&session.request, &layout, false).map_err(error)?;
    }
    Ok(Some(observed))
}
// User-owned legacy programs stay outside Spark's map/tag build pipeline.
// The private library records exact executable hashes and canonical paths;
// the frontend sees only names and compatibility *candidates*.
#[tauri::command]
async fn legacy_companion_dashboard(app: tauri::AppHandle) -> Reply<crate::legacy_companions::Dashboard> {
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>();
        let regs:Vec<crate::legacy_companions::Registration>=lock(&state.library)?.setting("legacyCompanions").map_err(error)?;
        Ok(crate::legacy_companions::dashboard(&regs,&state.root))
    }).await.map_err(error)?
}
#[tauri::command]
async fn choose_legacy_companion_path(format: String) -> Reply<Option<PathBuf>> {
    let dialog=rfd::AsyncFileDialog::new().set_title("Choose an already installed historical Halo tool (never your game .map)");
    match format.as_str() {
        "windows-pe" => Ok(dialog.add_filter("Windows application", &["exe"]).pick_file().await.map(|file|file.path().to_path_buf())),
        "mac-app" => Ok(dialog.pick_folder().await.map(|folder|folder.path().to_path_buf())),
        _ => Err("Choose a supported companion application format".into()),
    }
}
#[tauri::command]
async fn register_legacy_companion(app: tauri::AppHandle, tool_id: String, format: String, path: PathBuf) -> Reply<crate::legacy_companions::Dashboard> {
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>();
        let library=lock(&state.library)?;
        let mut regs:Vec<crate::legacy_companions::Registration>=library.setting("legacyCompanions").map_err(error)?;
        crate::legacy_companions::register(&tool_id,&format,path,&state.root,&mut regs)?;
        library.set_setting("legacyCompanions",&regs).map_err(error)?;
        Ok(crate::legacy_companions::dashboard(&regs,&state.root))
    }).await.map_err(error)?
}
#[tauri::command]
async fn unregister_legacy_companion(app: tauri::AppHandle, registration_id: String) -> Reply<crate::legacy_companions::Dashboard> {
    uuid::Uuid::parse_str(&registration_id).map_err(error)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>();
        let library=lock(&state.library)?;
        let mut regs:Vec<crate::legacy_companions::Registration>=library.setting("legacyCompanions").map_err(error)?;
        let before=regs.len();
        regs.retain(|r|r.id!=registration_id);
        if regs.len()==before {return Err("Companion registration was not found".into());}
        library.set_setting("legacyCompanions",&regs).map_err(error)?;
        Ok(crate::legacy_companions::dashboard(&regs,&state.root))
    }).await.map_err(error)?
}
#[tauri::command]
async fn launch_legacy_companion(app: tauri::AppHandle, registration_id: String, confirm_external_launch: bool) -> Reply<String> {
    if !confirm_external_launch {return Err("External launch requires a separate confirmation".into());}
    uuid::Uuid::parse_str(&registration_id).map_err(error)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>();
        let regs:Vec<crate::legacy_companions::Registration>=lock(&state.library)?.setting("legacyCompanions").map_err(error)?;
        let reg=regs.iter().find(|r|r.id==registration_id).ok_or("Registered companion not found")?;
        crate::legacy_companions::launch(reg,&state.root,confirm_external_launch)
    }).await.map_err(error)?
}

#[tauri::command]
async fn inspect_looping_sound(app: tauri::AppHandle, project_id: String, tag_id: u32) -> Reply<core::looping_audio::Inspection> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let source = project.source.ok_or("Project has no source map")?;
        core::looping_audio::inspect(&source.preserved_path, &source.sha256, tag_id).map_err(error)
    }).await.map_err(error)?
}
fn audition_audio_binding(state:&AppState,source:&project::Source)->Reply<Option<core::mcc_audio::Binding>>{
    if let Some(binding)=source.audio_resources.as_ref(){return Ok(Some(binding.clone()));}
    // Keep the recorded resource identity authoritative. The sample reader
    // verifies this existing pin; discovery must never re-pin a changed file.
    if [6,7,609].contains(&source.cache_version)&&source.resource_sha256.contains_key("sounds.map") {return Ok(None);}
    static PREVIEW:std::sync::OnceLock<Mutex<HashMap<PathBuf,core::mcc_audio::Binding>>>=std::sync::OnceLock::new();
    let (directory,mcc)=if source.cache_version==13{
        let Some(root)=lock(&state.installation)?.mcc_path.clone()else{return Ok(None)};
        if !root.join("halo1/sound/pc/sounds_adpcm.fsb").is_file()||!root.join("halo1/sound/pc/lst/sounds_adpcm.lst.bin").is_file(){return Ok(None);}
        (root.join("halo1/sound/pc"),true)
    }else if [6,7,609].contains(&source.cache_version){
        let Some(directory)=source.resource_directory.as_ref().filter(|root|root.join("sounds.map").is_file()).cloned().or_else(||source.original_path.parent().filter(|root|root.join("sounds.map").is_file()).map(Path::to_path_buf))else{return Ok(None)};
        (directory,false)
    }else{return Ok(None)};
    let cache=PREVIEW.get_or_init(||Mutex::new(HashMap::new()));
    if let Some(binding)=lock(cache)?.get(&directory).cloned(){return Ok(Some(binding));}
    let binding=if mcc{core::mcc_audio::pin_mcc(&directory)}else{core::mcc_audio::pin_classic(&directory)}.map_err(error)?;
    let mut cache=lock(cache)?;if cache.len()>=16{cache.clear();}cache.insert(directory,binding.clone());
    // Preview-only pins. The actual sample reader re-verifies the bank/index;
    // this never changes native extraction/build resource bindings.
    Ok(Some(binding))
}
#[tauri::command]
async fn inspect_sound(
    app: tauri::AppHandle,
    project_id: String,
    tag_id: u32,
) -> Reply<audio::SoundInspection> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let p = lock(&state.library)?.get(&project_id).map_err(error)?;
        let s = p.source.ok_or("Project has no source map")?;
        let resource=s.resource_directory.as_ref().map(|p|p.join("sounds.map"));
        let pinned=resource.as_ref().zip(s.resource_sha256.get("sounds.map")).map(|(p,h)|(p.as_path(),h.as_str()));
        let binding=audition_audio_binding(&state,&s)?;
        audio::inspect_sound_with_bindings(&s.preserved_path, &s.sha256, tag_id,pinned,binding.as_ref()).map_err(error)
    })
    .await
    .map_err(error)?
}

#[tauri::command]
async fn preview_owned_reflection_cube(app:tauri::AppHandle,project_id:String,bitmap_tag_id:u32,source_sha256:String,include_mips:Option<bool>)->Reply<core::bitmap_preview::OwnedCubePreview>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let project=lock(&state.library)?.get(&project_id).map_err(error)?;let source=project.source.as_ref().ok_or("Reflection source map is unavailable")?;
        if source.sha256!=source_sha256{return Err("Reflection source hash differs from its shader".into());}
        let inspection=inspect(&state,&project)?;
        let resource=if source.resource_sha256.contains_key("mcc-textures"){
            source.resource_directory.as_ref().and_then(|p|p.parent()).and_then(Path::parent).map(|p|p.join("maps/bitmaps.map")).zip(source.resource_sha256.get("mcc-shared-bitmaps.map"))
        }else{source.resource_directory.as_ref().map(|p|p.join("bitmaps.map")).zip(source.resource_sha256.get("bitmaps.map"))};
        core::bitmap_preview::preview_owned_cube_with_mips(&source.preserved_path,&source.sha256,&inspection,bitmap_tag_id,resource.as_ref().map(|(p,h)|(p.as_path(),h.as_str())),include_mips.unwrap_or(false)).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn preview_owned_reflection_cube_batch(app:tauri::AppHandle,project_id:String,bitmap_tag_ids:Vec<u32>,source_sha256:String,include_mips:Option<bool>)->Reply<core::bitmap_preview::OwnedCubeBatch>{
    // Bound the request before loading project metadata or reading a map.
    if bitmap_tag_ids.is_empty() || bitmap_tag_ids.len()>core::bitmap_preview::MAX_CUBE_BATCH_REQUESTS {
        return Err("Reflection batch requires 1 to 4 distinct bitmap IDs".into());
    }
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let project=lock(&state.library)?.get(&project_id).map_err(error)?;let source=project.source.as_ref().ok_or("Reflection source map is unavailable")?;
        if source.sha256!=source_sha256{return Err("Reflection source hash differs from its shader".into());}
        let inspection=inspect(&state,&project)?;
        let resource=if source.resource_sha256.contains_key("mcc-textures"){
            source.resource_directory.as_ref().and_then(|p|p.parent()).and_then(Path::parent).map(|p|p.join("maps/bitmaps.map")).zip(source.resource_sha256.get("mcc-shared-bitmaps.map"))
        }else{source.resource_directory.as_ref().map(|p|p.join("bitmaps.map")).zip(source.resource_sha256.get("bitmaps.map"))};
        core::bitmap_preview::preview_owned_cube_batch_with_mips(&source.preserved_path,&source.sha256,&inspection,&bitmap_tag_ids,resource.as_ref().map(|(p,h)|(p.as_path(),h.as_str())),include_mips.unwrap_or(false)).map_err(error)
    }).await.map_err(error)?
}
#[derive(serde::Serialize)]
#[serde(rename_all="camelCase")]
struct OwnedModelPreview {
    source_sha256:String,resource_sha256:Option<String>,object_tag_id:u32,model_tag_id:u32,
    mesh:maps::MeshData,tags:Vec<maps::Tag>,resource_hashes:std::collections::BTreeMap<String,String>,
}
#[tauri::command]
async fn preview_owned_object_model(app:tauri::AppHandle,project_id:String,tag_id:u32,source_sha256:String,model_variant:Option<String>)->Reply<OwnedModelPreview>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        let source=project.source.as_ref().ok_or("Model source has no preserved map")?;
        if source.sha256!=source_sha256{return Err("Model reference source SHA-256 differs from the project".into());}
        let inspection=inspect(&state,&project)?;
        let (model_id,mesh)=if let Some(variant)=model_variant{core::render::preview_owned_object_variant(&source.preserved_path,&source.sha256,&inspection,tag_id,&variant)}else{core::render::preview_owned_object_model(&source.preserved_path,&source.sha256,&inspection,tag_id)}.map_err(error)?;
        let mut ids:std::collections::HashSet<u32>=mesh.material_ranges.iter().map(|r|r.shader_tag_id).collect();
        for shader in inspection.tags.iter().filter(|t|ids.contains(&t.id)).collect::<Vec<_>>(){for reference in &shader.references{ids.insert(reference.target_id);}}
        let tags=inspection.tags.iter().filter(|t|ids.contains(&t.id)).cloned().collect();
        Ok(OwnedModelPreview{source_sha256:source.sha256.clone(),resource_sha256:source.resource_sha256.get("mcc-textures").or_else(||source.resource_sha256.get("bitmaps.map")).cloned(),object_tag_id:tag_id,model_tag_id:model_id,mesh,tags,resource_hashes:source.resource_sha256.clone()})
    }).await.map_err(error)?
}
#[tauri::command]
async fn owned_character_variants(app:tauri::AppHandle,project_id:String,tag_id:u32,source_sha256:String)->Reply<Vec<String>>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let project=lock(&state.library)?.get(&project_id).map_err(error)?;let source=project.source.as_ref().ok_or("Character source map is unavailable")?;
        if source.sha256!=source_sha256{return Err("Character source identity differs".into());}let inspection=inspect(&state,&project)?;
        core::render::owned_model_variants(&source.preserved_path,&source.sha256,&inspection,tag_id).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn preview_owned_object_animations(app:tauri::AppHandle,project_id:String,tag_id:u32,source_sha256:String,first_person_model_id:Option<u32>)->Reply<serde_json::Value>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        let source=project.source.as_ref().ok_or("Animation source has no preserved map")?;
        if source.sha256!=source_sha256{return Err("Animation reference source SHA-256 differs from the project".into());}
        let inspection=inspect(&state,&project)?;
        let animations=core::render::preview_owned_object_animations(&source.preserved_path,&source.sha256,&inspection,tag_id,first_person_model_id).map_err(error)?;
        Ok(serde_json::json!({"sourceSha256":source.sha256,"animations":animations}))
    }).await.map_err(error)?
}
#[tauri::command]
async fn preview_owned_object_collision(app:tauri::AppHandle,project_id:String,tag_id:u32,source_sha256:String)->Reply<Option<maps::MeshData>>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        let source=project.source.as_ref().ok_or("Collision source has no preserved map")?;
        if source.sha256!=source_sha256{return Err("Collision source identity differs from this project".into());}
        let inspection=inspect(&state,&project)?;
        core::render::preview_owned_object_collision(&source.preserved_path,&source.sha256,&inspection,tag_id).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn preview_linked_sound(
    app: tauri::AppHandle, project_id: String, tag_id: u32, pitch_range: usize, permutation: usize,
) -> Reply<Vec<audio::LinkedPreview>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let s = project.source.ok_or("Project has no source map")?;
        let resource = s.resource_directory.as_ref().map(|p| p.join("sounds.map"));
        let pinned = resource.as_ref().zip(s.resource_sha256.get("sounds.map"))
            .map(|(p,h)| (p.as_path(),h.as_str()));
        let binding = audition_audio_binding(&state, &s)?;
        audio::preview_linked_sound(&s.preserved_path, &s.sha256, tag_id, pitch_range,
            permutation, pinned, binding.as_ref()).map_err(error)
    }).await.map_err(error)?
}

#[tauri::command]
async fn preview_sound(
    app: tauri::AppHandle,
    project_id: String,
    tag_id: u32,
    pitch_range: usize,
    permutation: usize,
) -> Reply<audio::AudioPreview> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let p = lock(&state.library)?.get(&project_id).map_err(error)?;
        let s = p.source.ok_or("Project has no source map")?;
        let resource=s.resource_directory.as_ref().map(|p|p.join("sounds.map"));
        let pinned=resource.as_ref().zip(s.resource_sha256.get("sounds.map")).map(|(p,h)|(p.as_path(),h.as_str()));
        let binding=audition_audio_binding(&state,&s)?;
        audio::preview_sound_with_bindings(
            &s.preserved_path,
            &s.sha256,
            tag_id,
            pitch_range,
            permutation,
            pinned,
            binding.as_ref(),
        )
        .map_err(error)
    })
    .await
    .map_err(error)?
}
#[tauri::command]
fn compare_peer_manifest(
    local: multiplayer::PeerManifest,
    peer: multiplayer::PeerManifest,
) -> Reply<multiplayer::PeerPreflight> {
    multiplayer::compare(&local, &peer).map_err(error)
}
#[tauri::command]
async fn choose_peer_manifest() -> Reply<Option<multiplayer::PeerManifest>> {
    let file = rfd::AsyncFileDialog::new()
        .set_title("Choose a friend's compatibility manifest")
        .add_filter("Compatibility manifest", &["json"])
        .pick_file()
        .await;
    file.map(|f| {
        let bytes = bounded_read(f.path(), multiplayer::MAX_MANIFEST_BYTES as u64)?;
        let text = std::str::from_utf8(&bytes).map_err(error)?;
        multiplayer::parse_manifest(text).map_err(error)
    })
    .transpose()
}
#[tauri::command]
async fn export_peer_manifest(manifest: multiplayer::PeerManifest) -> Reply<Option<PathBuf>> {
    let text = multiplayer::export_manifest(&manifest).map_err(error)?;
    let file = rfd::AsyncFileDialog::new()
        .set_title("Export compatibility manifest (no paths or accounts)")
        .set_file_name("guilty-spark-compatibility.json")
        .add_filter("JSON", &["json"])
        .save_file()
        .await;
    if let Some(file) = file {
        // An existing file must itself be a compatibility manifest before replacement.
        if file.path().exists() {
            let bytes = bounded_read(file.path(), multiplayer::MAX_MANIFEST_BYTES as u64)?;
            multiplayer::parse_manifest(std::str::from_utf8(&bytes).map_err(error)?)
                .map_err(error)?;
        }
        project::atomic_write(file.path(), text.as_bytes(), true).map_err(error)?;
        Ok(Some(file.path().into()))
    } else {
        Ok(None)
    }
}
#[tauri::command]
async fn create_peer_manifest(
    app: tauri::AppHandle,
    project_id: String,
    runtime_id: runtime::RuntimeId,
    mode: multiplayer::SessionMode,
    anti_cheat_disabled: Option<bool>,
) -> Reply<multiplayer::PeerManifest> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let p = lock(&state.library)?.get(&project_id).map_err(error)?;
        let source = p.source.as_ref();
        let reports = runtime_reports(&state)?;
        let installed = reports
            .into_iter()
            .find(|r| r.id == runtime_id)
            .and_then(|r| r.installation);
        let build = if runtime_id == runtime::RuntimeId::MccSteam || p.quick_forge.is_some() {
            current_build(&state, &p).ok()
        } else {
            None
        };
        let inspection = if let Some(record) = &build {
            maps::inspect_map(record.output.as_ref().unwrap(), None).map_err(error)?
        } else {
            if source.is_none() {return Err("Build this QuickForge project successfully before creating a map manifest".into());}
            (*inspect(&state, &p)?).clone()
        };
        let resources = project_tools(&state, &p)?
            .resource_directory
            .or_else(|| source.and_then(|s|s.original_path.parent().map(Path::to_path_buf)));
        let resource_ids = if build.is_some() && inspection.resources.iter().all(|r| !r.required) {
            ["bitmaps.map", "sounds.map", "loc.map"]
                .into_iter()
                .map(|name| multiplayer::PeerResourceIdentity {
                    name: name.into(),
                    sha256: None,
                    required: false,
                })
                .collect()
        } else {
            multiplayer::resource_identities(
                &inspection,
                resources.as_deref().unwrap_or(&state.root),
            )
            .map_err(error)?
        };
        let mut package_sha256 = None;
        if runtime_id == runtime::RuntimeId::MccSteam {
            if let Some(root) = lock(&state.managed)?.clone() {
                if let Ok(receipt) = mcc::verify_package(&root, &p) {
                    let manifest = lock(&state.installation)?.manifest_path.clone();
                    if manifest
                        .is_some_and(|m| mcc::manifest_contains(&m, &root.mods).unwrap_or(false))
                    {
                        use sha2::{Digest, Sha256};
                        package_sha256 = Some(spark_core::hex_bytes(Sha256::digest(serde_json::to_vec(&receipt.files).map_err(error)?)));
                    }
                }
            }
        }
        let context = multiplayer::ManifestContext {
            runtime_id,
            platform: std::env::consts::OS.into(),
            runtime_build: installed.as_ref().and_then(|i| i.version.clone()),
            network_version: installed.as_ref().and_then(|i| i.network_version.clone()),
            executable_sha256: installed.and_then(|i| i.executable_sha256),
            mode,
            anti_cheat_disabled: if runtime_id == runtime::RuntimeId::MccSteam {
                anti_cheat_disabled
            } else {
                None
            },
            package_sha256,
            source_sha256: source.map(|s|s.sha256.clone()),
            build_tool_version: None,
            build_verified: build.is_some(),
            resource_set_verified: build.is_some()
                && inspection.resources.iter().all(|r| !r.required),
        };
        let mut manifest=multiplayer::create_manifest(&inspection, context, resource_ids).map_err(error)?;
        if let Some(document)=&p.quick_forge {
            use sha2::{Digest,Sha256};
            manifest.gameplay=Some(multiplayer::PeerGameplay{game_mode:document.game_mode.clone(),expected_players:p.firefight.as_ref().map_or(4,|f|f.player_count),configuration_sha256:p.firefight.as_ref().map(|f|serde_json::to_vec(f).map(|bytes|spark_core::hex_bytes(Sha256::digest(bytes)))).transpose().map_err(error)?});
            multiplayer::validate_manifest(&manifest).map_err(error)?;
        }
        Ok(manifest)
    })
    .await
    .map_err(error)?
}
#[tauri::command]
async fn live_mcc_connect(app:tauri::AppHandle,mods_mode:bool)->Reply<crate::live_mcc::Status>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let root=lock(&state.installation)?.mcc_path.clone().ok_or("Connect the Steam MCC installation in Start here first")?;
        let mut slot=lock(&state.live_mcc)?;if let Some(existing)=slot.as_ref(){if let Ok(status)=crate::live_mcc::sample(existing){return Ok(status);}crate::live_mcc::disconnect(existing).map_err(error)?;}
        let session=crate::live_mcc::connect(&root,mods_mode).map_err(error)?;
        let shortcut=lock(&state.settings)?.native_camera_shortcut.clone();
        crate::live_mcc::camera_shortcut(&session,shortcut).map_err(error)?;
        let status=crate::live_mcc::sample(&session).map_err(error);*slot=Some(session);
        let _=app.emit("spark:live-session-changed",());status
    }).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_sample(app:tauri::AppHandle)->Reply<crate::live_mcc::Status>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Live adapter is disconnected")?;
        // Keep the owning session until explicit disconnect/reconnect can stop
        // its controllers and restore their journals. A transient read failure
        // must not orphan a keeper that is about to apply an edit.
        crate::live_mcc::sample(&session).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_gameplay_inventory(app:tauri::AppHandle)->Reply<core::live_adapter::GameplayInventory>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Connect the running Halo 1 map in Level editor → Live mode first")?;crate::live_mcc::gameplay_inventory(&session).map_err(error)}).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_sprint_status(app:tauri::AppHandle)->Reply<crate::live_mcc::NativeSprintStatus>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Connect MCC in Level editor → Live mode first")?;crate::live_mcc::sprint_status(&session).map_err(error)}).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_sprint_configure(app:tauri::AppHandle,enabled:bool,config:core::live_adapter::sprint::Config)->Reply<crate::live_mcc::NativeSprintStatus>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Connect MCC in Level editor → Live mode first")?;crate::live_mcc::sprint_configure(&session,enabled,config).map_err(error)}).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_camera_status(app:tauri::AppHandle)->Reply<crate::live_mcc::NativeCameraStatus>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Connect MCC in Level editor → Live mode first")?;crate::live_mcc::camera_status(&session).map_err(error)}).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_camera_configure(app:tauri::AppHandle,enabled:bool,config:core::live_adapter::camera::Config)->Reply<crate::live_mcc::NativeCameraStatus>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Connect MCC in Level editor → Live mode first")?;crate::live_mcc::camera_configure(&session,enabled,config).map_err(error)}).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_camera_shortcut(app:tauri::AppHandle,shortcut:core::live_adapter::camera::Shortcut)->Reply<crate::live_mcc::NativeCameraStatus>{
    shortcut.function_key().map_err(error)?;
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Connect MCC in Level editor → Live mode first")?;
        {let _update=lock(&state.settings_write)?;let mut settings=lock(&state.settings)?.clone();
            settings.native_camera_shortcut=shortcut.clone();lock(&state.library)?.set_setting("preferences",&settings).map_err(error)?;
            *lock(&state.settings)?=settings;}
        crate::live_mcc::camera_shortcut(&session,shortcut).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_camera_toggle(app:tauri::AppHandle,config:Option<core::live_adapter::camera::Config>)->Reply<crate::live_mcc::NativeCameraStatus>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Connect MCC in Level editor → Live mode first")?;crate::live_mcc::camera_toggle(&session,config).map_err(error)}).await.map_err(error)?
}
#[derive(Clone,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct LiveBinding {placement_id:String,datum:u32,tag_datum:u32,expected_position:[f32;3]}
fn live_moves_for(state:&AppState,project_id:&str,document:&quickforge::QuickForgeDocument,bindings:&[LiveBinding],expected_session:&str)->Reply<(crate::live_mcc::Session,Vec<core::live_adapter::MoveObject>)>{
    let p=lock(&state.library)?.get(project_id).map_err(error)?;
    if p.quick_forge.is_none()||document.runtime_id!=runtime::RuntimeId::MccSteam{return Err("Choose an MCC QuickForge project for live updates".into());}
    quickforge::validate_document(document).map_err(error)?;
    if bindings.is_empty()||bindings.len()>64{return Err("A live move plan requires 1–64 explicitly bound existing objects.".into());}
    let session=lock(&state.live_mcc)?.clone().ok_or("Live adapter is disconnected")?;
    crate::live_mcc::check_session_token(Some(&session),Some(expected_session)).map_err(error)?;
    if !session.identity.scenario.eq_ignore_ascii_case(&quickforge::scenario_path(document).map_err(error)?.replace('\\',"/")){return Err("Loaded Halo scenario does not match this QuickForge map. Build and load this project's map before binding live objects.".into());}
    let snapshot=crate::live_mcc::sample(&session).map_err(error)?;
    let mut moves=vec![];
    for binding in bindings {
        if moves.iter().any(|m:&core::live_adapter::MoveObject|m.datum==binding.datum){return Err("A live object may occur only once in a move plan.".into());}
        let placement=document.placements.iter().find(|p|p.id==binding.placement_id).ok_or("Bound placement was removed")?;
        let object=snapshot.snapshot.objects.iter().find(|o|o.datum==binding.datum&&o.tag_datum==binding.tag_datum).ok_or("Bound live object disappeared or respawned")?;
        let class=match object.kind{0=>"bipd",1=>"vehi",2=>"weap",3=>"eqip",6=>"scen",_=>""};
        if !object.tag_path.eq_ignore_ascii_case(&placement.tag_path.replace('\\',"/"))||placement.tag_class!=class{return Err("Live object tag/class does not match this placement; item collections must bind their actual spawned weapon separately".into());}
        if binding.expected_position.iter().any(|v|!v.is_finite()) || object.position.iter().zip(binding.expected_position).any(|(a,b)|(*a-b).abs()>0.005){return Err("Bound object moved after the captured revision. Refresh the live sample and bind again.".into());}
        moves.push(core::live_adapter::MoveObject{datum:object.datum,tag_datum:object.tag_datum,expected_position:binding.expected_position,position:placement.position});
    }
    Ok((session,moves))
}
async fn live_mcc_apply(app:tauri::AppHandle,project_id:String,document:quickforge::QuickForgeDocument,bindings:Vec<LiveBinding>,expected_session:String)->Reply<Vec<core::live_adapter::MoveReceipt>>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let(session,moves)=live_moves_for(&state,&project_id,&document,&bindings,&expected_session)?;
        crate::live_mcc::moves(&session,&moves).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_cleanup_status(app: tauri::AppHandle) -> Reply<crate::live_mcc::CleanupStatus> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = lock(&state.live_mcc)?;
        crate::live_mcc::cleanup_status(session.as_ref()).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_disconnect(app:tauri::AppHandle, expected_session:Option<String>)->Reply<crate::live_mcc::DisconnectReport>{
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let mut slot=lock(&state.live_mcc)?;
        crate::live_mcc::check_session_token(slot.as_ref(),expected_session.as_deref()).map_err(error)?;
        let report=if let Some(session)=slot.as_ref(){crate::live_mcc::disconnect(session).map_err(error)?}
            else { crate::live_mcc::DisconnectReport::already_disconnected() };
        *slot=None;let _=app.emit("spark:live-session-changed",());Ok(report)
    }).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_move_object(app:tauri::AppHandle,operation:core::live_adapter::MoveObject,expected_session:String)->Reply<Vec<core::live_adapter::MoveReceipt>>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Connect the live Halo adapter first")?;
        crate::live_mcc::check_session_token(Some(&session),Some(&expected_session)).map_err(error)?;
        crate::live_mcc::moves(&session,&[operation]).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_scale_info(app:tauri::AppHandle,datum:u32)->Reply<core::live_adapter::scaling::ScaleInfo>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Connect the live Halo adapter first")?;crate::live_mcc::scale_info(&session,datum).map_err(error)}).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_scale_object(app:tauri::AppHandle,operation:core::live_adapter::scaling::ScaleOperation,expected_session:String)->Reply<core::live_adapter::scaling::ScaleReceipt>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Connect the live Halo adapter first")?;crate::live_mcc::check_session_token(Some(&session),Some(&expected_session)).map_err(error)?;crate::live_mcc::scale(&session,&operation).map_err(error)}).await.map_err(error)?
}
#[tauri::command]
async fn live_mcc_import_map(app:tauri::AppHandle)->Reply<OpenProject>{
    tauri::async_runtime::spawn_blocking(move||{let state=app.state::<AppState>();let session=lock(&state.live_mcc)?.clone().ok_or("Connect the live Halo adapter first")?;let sample=crate::live_mcc::sample(&session).map_err(error)?;let name=sample.snapshot.identity.scenario.rsplit('/').next().ok_or("Live scenario has no map name")?;
        if name.is_empty()||name.len()>64||!name.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'_'||c==b'-'){return Err("Live map name is not supported for automatic lookup".into());}let path=session.root.join("halo1/maps").join(format!("{name}.map"));
        let mut opened=import_file(&state,&path)?;if opened.len()!=1{return Err("Expected one preserved live map".into());}let result=opened.remove(0);let identity=&sample.snapshot.identity;
        if result.inspection.as_ref().is_none_or(|i|i.tag_checksum!=Some(identity.checksum)||i.tags.len()!=identity.tag_count as usize||i.scenario_path.replace('\\',"/")!=identity.scenario){return Err("The preserved cache does not match the live tag checksum, tag count and scenario. Import the exact loaded map manually before enabling live gizmos.".into());}
        if crate::live_mcc::sample(&session).map_err(error)?.snapshot.identity!=sample.snapshot.identity{return Err("Map changed during preservation; reconnect before editing".into());}Ok(result)
    }).await.map_err(error)?
}

#[tauri::command]
async fn forge_session_networks()->Reply<Vec<crate::studio_network::Interface>> {
    tauri::async_runtime::spawn_blocking(crate::studio_network::interfaces).await.map_err(error)?
}
#[tauri::command]
async fn forge_session_preview(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,session_id:String,revision:u64,brush:Option<core::studio_workshop::BrushTransform>)->Reply<core::forge_session::View>{
    let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::preview(&app.state::<AppState>(),&owner,&project_id,&session_id,revision,brush)).await.map_err(error)?
}
#[tauri::command]
async fn forge_session_host(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,document:quickforge::QuickForgeDocument,lan:bool,transport:Option<core::session_invite::Transport>,link_game:Option<bool>,studio:Option<bool>,display_name:Option<String>,bind_address:Option<String>)->Reply<shared_editing::Info>{
    let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::host(&app.state::<AppState>(),&owner,project_id,document,lan,transport.unwrap_or(core::session_invite::Transport::Lan),link_game.unwrap_or(false),studio.unwrap_or(false),display_name.unwrap_or_else(||"Host".into()),bind_address)).await.map_err(error)?
}
#[tauri::command]
async fn forge_session_status(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String)->Reply<Option<shared_editing::Info>>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::status(&app.state::<AppState>(),&owner,&project_id)).await.map_err(error)?}
#[tauri::command]
async fn forge_session_join(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,endpoint:String,key:String,transport:Option<core::session_invite::Transport>,invite:Option<String>,display_name:Option<String>)->Reply<core::forge_session::View>{
    let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::join(&app.state::<AppState>(),&owner,project_id,endpoint,key,transport.unwrap_or(core::session_invite::Transport::Lan),invite,display_name.unwrap_or_else(||"Editor".into()))).await.map_err(error)?
}
#[tauri::command]
async fn forge_session_poll(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,session_id:Option<String>,selection:Option<Vec<String>>,camera:Option<core::studio_session::StudioCamera>)->Reply<core::forge_session::View>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::poll(&app.state::<AppState>(),&owner,&project_id,session_id.as_deref(),false,selection,camera)).await.map_err(error)?}
#[tauri::command]
async fn forge_session_resume(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,session_id:String)->Reply<core::forge_session::View>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::poll(&app.state::<AppState>(),&owner,&project_id,Some(&session_id),true,None,None)).await.map_err(error)?}
#[tauri::command]
async fn forge_session_update(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,session_id:String,revision:u64,document:quickforge::QuickForgeDocument,operation_id:Option<String>)->Reply<core::forge_session::View>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::update(&app.state::<AppState>(),&owner,&project_id,&session_id,revision,document,operation_id)).await.map_err(error)?}
#[tauri::command]
async fn forge_session_leave(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,session_id:String)->Reply<()>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::leave(&app.state::<AppState>(),&owner,&project_id,&session_id)).await.map_err(error)?}
#[tauri::command]
async fn forge_session_invite(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,session_id:String,address:Option<String>,viewer:Option<bool>)->Reply<String>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::invite(&app.state::<AppState>(),&owner,&project_id,&session_id,address,viewer.unwrap_or(false))).await.map_err(error)?}
#[tauri::command]
async fn forge_session_reverse(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,session_id:String,operation_id:String,redo:bool)->Reply<core::forge_session::View>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::reverse(&app.state::<AppState>(),&owner,&project_id,&session_id,&operation_id,redo)).await.map_err(error)?}
#[tauri::command]
async fn forge_session_role(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,session_id:String,participant_id:String,role:core::studio_journal::Role,revoke:bool)->Reply<core::forge_session::View>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::role(&app.state::<AppState>(),&owner,&project_id,&session_id,&participant_id,role,revoke)).await.map_err(error)?}
#[tauri::command]
async fn forge_studio_history(app:tauri::AppHandle,project_id:String)->Reply<Vec<shared_editing::StudioRecord>>{tauri::async_runtime::spawn_blocking(move||shared_editing::history(&app.state::<AppState>(),&project_id)).await.map_err(error)?}
#[tauri::command]
async fn forge_studio_recover(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,directory_id:String,address:String,display_name:String,transport:Option<core::session_invite::Transport>)->Reply<shared_editing::Info>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::recover(&app.state::<AppState>(),&owner,project_id,directory_id,address,display_name,transport.unwrap_or(core::session_invite::Transport::Lan))).await.map_err(error)?}
#[tauri::command]
async fn forge_studio_pending(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String)->Reply<Option<shared_editing::Pending>>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::pending(&app.state::<AppState>(),&owner,&project_id)).await.map_err(error)?}
#[tauri::command]
async fn forge_studio_save_pending(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,pending:shared_editing::Pending)->Reply<shared_editing::Pending>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::save_pending(&app.state::<AppState>(),&owner,&project_id,pending)).await.map_err(error)?}
#[tauri::command]
async fn forge_studio_clear_pending(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,operation_id:String)->Reply<()>{let owner=window.label().to_string();tauri::async_runtime::spawn_blocking(move||shared_editing::clear_pending(&app.state::<AppState>(),&owner,&project_id,&operation_id)).await.map_err(error)?}
#[tauri::command]
fn forge_session_parse_invite(text:String)->Reply<core::session_invite::Invite>{core::session_invite::Invite::decode(&text).map_err(error)}
#[tauri::command]
fn steam_module_status(state:State<AppState>)->serde_json::Value {
    if !crate::steam_bridge::research_enabled(){return serde_json::json!({"configured":false,"appId":null,"testMode":false,"researchAvailable":false,"detail":"Steam editor invitations require an authorized Spark application integration. Use private LAN/VPN invitations in this release."});}
    let result=(||->Reply<bool>{let settings=lock(&state.settings)?.clone();if let(Some(folder),Some(hash))=(settings.steam_bridge_directory,settings.steam_bridge_manifest_sha256){crate::steam_bridge::validate(&folder,Some(&hash))?;Ok(true)}else{Ok(false)}})();
    match result{Ok(configured)=>serde_json::json!({"configured":configured,"appId":480,"testMode":true,"detail":if configured{"Optional Spacewar module verified; connect explicitly to test Steam"}else{"Choose the optional Steam test module folder to enable Spacewar"}}),Err(detail)=>serde_json::json!({"configured":false,"appId":480,"testMode":true,"detail":detail})}
}
#[tauri::command]
async fn forge_session_rollover(app:tauri::AppHandle,window:tauri::WebviewWindow,project_id:String,session_id:String,revision:u64,display_name:String)->Reply<shared_editing::Info> {
    let owner=window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move||shared_editing::rollover(&app.state::<AppState>(),&owner,project_id,session_id,revision,display_name)).await.map_err(error)?
}
#[tauri::command]
async fn choose_steam_module(app:tauri::AppHandle,path:Option<PathBuf>)->Reply<serde_json::Value>{
    crate::steam_bridge::require_research()?;
    let path=if let Some(path)=path{path}else{let Some(folder)=rfd::AsyncFileDialog::new().set_title("Choose the optional Spark Spacewar module folder").pick_folder().await else{return Ok(serde_json::json!({"cancelled":true}));};folder.path().to_path_buf()};
    tauri::async_runtime::spawn_blocking(move||{let(folder,hash)=crate::steam_bridge::validate(&path,None)?;let state=app.state::<AppState>();let mut settings=lock(&state.settings)?.clone();settings.steam_bridge_directory=Some(folder);settings.steam_bridge_manifest_sha256=Some(hash);configure(&app,&state,settings)?;Ok(steam_module_status(state))}).await.map_err(error)?
}
#[tauri::command]
async fn steam_session_probe(app:tauri::AppHandle)->Reply<crate::steam_bridge::Ready>{tauri::async_runtime::spawn_blocking(move||{
    let state=app.state::<AppState>();let settings=lock(&state.settings)?.clone();let folder=settings.steam_bridge_directory.ok_or("Choose the optional Spacewar module first")?;let hash=settings.steam_bridge_manifest_sha256.ok_or("Review the selected Steam module first")?;
    let bridge=crate::steam_bridge::Bridge::start(&folder,&hash,&["--probe".into()])?;Ok(bridge.ready.clone())
}).await.map_err(error)?}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let root = match std::env::var_os("GUILTY_SPARK_DATA_DIR") {
                Some(directory) => PathBuf::from(directory),
                None => app.path().app_local_data_dir()?,
            };
            let library = Library::workspace(&root)?;
            let settings: Settings = library.setting("preferences")?;
            let installation = steam::Installation::default();
            app.manage(AppState {
                root,
                library: Mutex::new(library),
                settings: Mutex::new(settings.clone()),
                settings_write:Mutex::new(()),
                installation: Mutex::new(installation),
                managed: Mutex::new(None),
                watcher: Mutex::new(None),
                inspections: Mutex::new(inspection_cache::InspectionCache::default()),
                jobs: Mutex::new(HashMap::new()),
                logs: Mutex::new(vec![]),
                diagnostics: Mutex::new(vec![]),
                live_mcc: Mutex::new(None),
                forge_session: Mutex::new(None),
                forge_live: Mutex::new(None),
                document_owners: Mutex::new(HashMap::new()),
                workspace_windows: Mutex::new(workspace_windows::WindowState::default()),
                window_history: Mutex::new(Default::default()),
                runtime_workbench: Mutex::new(Default::default()),
                external_changes: Mutex::new(Default::default()),
                invitations: Mutex::new(Default::default()),
                community_hosts: Mutex::new(Default::default()),
                ce_hosts: Mutex::new(Default::default()),
                map_downloads: Default::default(),
                dependency_install: Mutex::new(Default::default()),
                director:Mutex::new(Default::default()),
                recordings:Mutex::new(Default::default()),
            working_tag_changes:Mutex::new(Default::default()),
            conversion_repairs:Mutex::new(Default::default()),
            ce_recovery:Mutex::new(Default::default()),
            startup:Default::default(),
            asset_sources:Default::default(),
            home_voice:Default::default(),
            });
            let worker=app.handle().clone();
            tauri::async_runtime::spawn_blocking(move||{
                let state=worker.state::<AppState>();
                state.startup.progress(1,"Finding your Halo installations");
                let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||configure(&worker,&state,settings)));
                let issue=match result {Ok(Ok(()))=>None,Ok(Err(message))=>Some(message),Err(_)=>Some("Local setup could not finish. Check your Halo and tool folders in Settings.".into())};
                if let Some(issue)=issue {
                    if let Ok(mut d)=state.diagnostics.lock(){d.push(issue);}
                    if let Err(e)=start_watcher(&worker,&state){if let Ok(mut d)=state.diagnostics.lock(){d.push(e);}}
                }
                state.startup.finish();
            });
            Ok(())
        })
        .on_window_event(|window,event|{director_native::window_event(window.app_handle(),window,event);if matches!(event,tauri::WindowEvent::Destroyed){
            if let Some(state)=window.app_handle().try_state::<AppState>(){runtime_workbench::release_window(&state,window.label());}
            let app=window.app_handle().clone();let label=window.label().to_owned();
            // Creating the next native window can hold the history lock while
            // dispatching to this event thread. Never wait for that lock here.
            tauri::async_runtime::spawn_blocking(move||{workspace_windows::release_window(&app,&label);if let Some(state)=app.try_state::<AppState>(){if let Ok(mut owners)=state.document_owners.lock(){owners.retain(|_,owner|owner!=&label);}shared_editing::release_window(&state,&label);external_changes_native::release_window(&state,&label);invitations_native::release_window(&state,&label);community_host_native::release_window(&state,&label);ce_host_native::release_window(&state,&label);dependency_install::release_window(&state,&label);ce_setup::release_window(&state,&label);director_recording::release_window(&state,&label);working_tag_changes_native::release_window(&state,&label);conversion_resources_native::release_window(&state,&label);ce_source_recovery_native::release_window(&state,&label);}});
        }})
        .invoke_handler({
            let timing=cfg!(debug_assertions)&&std::env::var_os("SPARK_DIAGNOSTICS_IPC_TIMING").is_some_and(|value|value=="1");
            let handler:fn(tauri::ipc::Invoke<tauri::Wry>)->bool=tauri::generate_handler![
            home_voice_native::prepare_launch_voice,
            home_voice_native::play_launch_voice,
            home_voice_native::stop_launch_voice,
            home_voice_native::launch_voice_status,
            owned_character_variants,
            external_browser::open_external_url,
            prepare_map_download,
            download_and_import_maps,
            map_download_status,
            cancel_map_download,
            dependency_install::dependency_report,
            ce_setup::custom_edition_setup,
            ce_setup::install_custom_edition,
            ce_setup::cancel_custom_edition_setup,
            ce_setup::connect_custom_edition,
            dependency_install::prepare_dependency_action,
            director_native::director_session,
            director_native::director_update,
            director_native::director_popout,
            director_native::director_displays,
            director_native::director_window,
            director_recording::director_record_open,
            director_recording::director_record_append,
            director_recording::director_record_finish,
            working_tag_changes_native::working_tag_watch_start,
            working_tag_changes_native::working_tag_watch_poll,
            working_tag_changes_native::working_tag_watch_stop,
            ce_source_recovery_native::prepare_ce_source_recovery,
            ce_source_recovery_native::create_ce_source_recovery,
            ce_source_recovery_native::ce_source_recovery_status,
            ce_source_recovery_native::check_ce_source_recovery,
            conversion_resources_native::prepare_bitmap_tagset_repair,
            conversion_resources_native::create_bitmap_tagset_repair,
            conversion_resources_native::bitmap_tagset_repair_status,
            dependency_install::run_dependency_action,
            dependency_install::discard_dependency_action,
            dependency_install::choose_dependency_path,
            community_host_native::community_host_plan,
            community_host_native::private_server::community_server_installation,
            community_host_native::private_server::community_server_install,
            community_host_native::private_server::community_server_locate,
            community_host_native::private_server::community_server_start,
            community_host_native::private_server::community_server_status,
            community_host_native::private_server::community_server_action,
            ce_host_native::ce_host_catalog,
            ce_host_native::ce_host_start,
            ce_host_native::ce_host_status,
            ce_host_native::ce_host_stop,
            ce_host_native::ce_host_client_action,
            community_host_native::community_host_save,
            community_host_native::community_control_connect,
            community_host_native::community_control_poll,
            community_host_native::community_control_disconnect,
            invitations_native::invitation_prepare,
            invitations_native::invitation_handoff,
            external_changes_native::external_map_working_copy,
            external_changes_native::external_map_watch_start,
            external_changes_native::external_map_watch_poll,
            external_changes_native::external_map_watch_stop,
            external_changes_native::external_map_change_import,
            runtime_workbench::runtime_workbench_report,
            runtime_workbench::compiled_source_project,
            runtime_workbench::prepare_runtime_tool,
            runtime_workbench::launch_runtime_tool,
            runtime_workbench::rebuild::runtime_rebuild_start,
            runtime_workbench::rebuild::runtime_rebuild_check_vr,
            runtime_workbench::rebuild::runtime_rebuild_begin,
            runtime_workbench::rebuild::runtime_rebuild_status,
            runtime_workbench::rebuild::runtime_rebuild_stop,
            runtime_workbench::prepare_mission_hud,
            runtime_workbench::prepare_firefight_source,
            runtime_workbench::build_working_tags,
            runtime_workbench::working_script_sources,
            runtime_workbench::working_script_source,
            baboon_native::edition_loose_dependencies,
            baboon_native::edition_source_schemas,
            baboon_native::edition_import_jms,
            baboon_native::edition_embedded_sources,
            baboon_native::edition_source_geometry,
            baboon_native::edition_source_animations,
            baboon_native::edition_export_source_bitmap,
            baboon_native::edition_export_source_data,
            baboon_native::edition_source_review,
            baboon_native::edition_pick_reference,
            baboon_native::edition_source_options,
            baboon_native::edition_save_block,
            baboon_native::edition_check_sources,
            baboon_native::baboon_report,
            baboon_native::baboon_register,
            baboon_native::baboon_prepare,
            baboon_native::baboon_launch,
            baboon_native::baboon_poll,
            baboon_native::baboon_review_project_fields,
            baboon_native::baboon_reconcile,
            baboon_native::baboon_restore_start,
            native_operations_native::workshop_lighting_source,
            native_operations_native::native_tag_context,
            native_operations_native::native_scenario_geometry,
            native_operations_native::native_reference_inventory,
            native_operations_native::native_tag_inventory,
            native_operations_native::native_dependency_check,
            native_operations_native::native_operation_preview,
            studio_native_source::studio_native_admit,
            studio_native_source::studio_native_import,
            studio_native_source::studio_external_prepare,
            studio_native_source::studio_external_status,
            studio_native_source::studio_external_review,
            studio_native_source::studio_native_recover_source,
            native_operations_native::native_operation_accept,
            tool_ecosystem_native::tool_ecosystem_report,
            tool_ecosystem_native::launch_discovered_tool,
            tool_ecosystem_native::choose_tool_launcher,
            smart_edit_native::smart_edit_plan,
            smart_edit_native::smart_edit_live_plan,
            smart_edit_native::smart_edit_execute,
            external_companions_native::choose_external_companion_path,
            external_companions_native::register_external_companion,
            external_companions_native::forget_external_companion,
            external_companions_native::launch_external_companion,
            runtime_workbench::inspect_bsp_audio_workspace,
            runtime_workbench::runtime_tool_processes,
            runtime_workbench::community_listing,
            runtime_workbench::community_join_preflight,
            runtime_workbench::community_join,
            runtime_workbench::install_downloaded_community_map,
            runtime_workbench::installed_campaign_levels,
            runtime_workbench::shared_map_choices,
            runtime_workbench::install_ordered_campaign,
            runtime_workbench::check_shared_multiplayer_map,
            runtime_workbench::install_shared_multiplayer_map,
            runtime_workbench::mcc_owned_content_probe,
            bsp_assembly_options,
            plan_bsp_assembly,
            create_megaworld_project,
            preview_bsp_assembly,
            check_bsp_assembly_structure,
            inspect_native_bsp_transitions,
            review_regional_transfer_log,
            inspect_native_bsp_placements,
            open_bsp_assembly_donor,
            workspace_windows::claim_project_document,
            workspace_history_native::read_workspace_history,
            workspace_history_native::commit_workspace_history,
            workspace_history_native::take_project_document,
            workspace_history_native::retain_workspace_draft,
            workspace_history_native::inspection_cache_status,
            workspace_history_native::set_inspection_cache_budget,
            megaworld_native::megaworld_atlas,
            megaworld_native::review_atlas_burial,
            megaworld_native::review_atlas_extraction_points,
            megaworld_native::review_extraction_supply,
            megaworld_native::review_passenger_aircraft,
            megaworld_native::import_megaworld_region,
            workspace_windows::release_project_document,
            workspace_windows::discard_project_changes,
            workspace_windows::open_project_window,
            workspace_windows::return_project_to_main,
            workspace_windows::open_workspace_window,
            workspace_windows::update_workspace_view,
            workspace_windows::workspace_window_inventory,
            workspace_windows::focus_workspace_window,
            workspace_windows::save_workspace_layout,
            workspace_windows::read_workspace_layout,
            workspace_windows::workspace_restore_context,
            workspace_windows::workspace_layout_names,
            workspace_windows::show_spark_companion,
            workspace_windows::remember_spark_companion,
            workspace_windows::open_spark_command_hub,
            workspace_windows::restore_workspace_placement,
            workspace_windows::recover_workspace_window,
            workspace_windows::return_workspace_panel,
            live_mcc_connect,
            live_mcc_sample,
            live_mcc_gameplay_inventory,
            live_mcc_sprint_status,
            live_mcc_sprint_configure,
            live_mcc_camera_status,
            live_mcc_camera_configure,
            live_mcc_camera_shortcut,
            live_mcc_camera_toggle,
            live_mcc_cleanup_status,
            live_mcc_disconnect,
            live_mcc_move_object,
            live_mcc_scale_info,
            live_mcc_scale_object,
            live_mcc_import_map,
            forge_session_status,
            forge_session_resume,
            forge_session_invite,
            forge_session_parse_invite,
            forge_session_reverse,
            forge_session_role,
            forge_studio_history,
            forge_studio_recover,
            forge_studio_pending,
            forge_studio_save_pending,
            forge_studio_clear_pending,
            steam_module_status,
            choose_steam_module,
            steam_session_probe,
            forge_session_host,
            forge_session_rollover,
            forge_session_networks,
            forge_session_preview,
            forge_session_join,
            forge_session_poll,
            forge_session_update,
            forge_session_leave,
            preview_owned_cache_bitmap,
            preview_owned_cache_font,
            inspect_owned_cache_bitmap_layout,
            original_bitmap_preview_sources,
            inspect_source_appearance,
            hrec_map_identity,
            preview_owned_cache_bitmap_batch,
            audit_owned_bitmap_resources,
            cache_invader_installation,
            extract_selected_tag_tree,
            archive_selected_tag_tree,
            source_recovery_native::review_project_recovery,
            source_recovery_native::recover_halo_project,
            source_recovery_native::inspect_project_recovery,
            list_tag_exchanges,
            stage_tag_exchange_into_project,
            bootstrap,
            startup_status,
            asset_sources_native::discover_asset_sources,
            asset_sources_native::editing_kit_assets,
            asset_sources_native::campaign_vehicle_seats,
            asset_sources_native::preview_kit_object_model,
            asset_sources_native::read_asset_source_index,
            asset_sources_native::search_asset_source_indexes,
            asset_sources_native::read_local_texture_preview,
            asset_sources_native::link_asset_source_folder,
            asset_sources_native::open_asset_source,
            asset_import_native::prepare_native_asset_import,
            default_materials_native::prepare_default_halo_materials,
            default_materials_native::runtime_texture_source,
            default_materials_native::map_texture_source,
            default_materials_native::inspect_map_source,
            default_materials_native::compatible_bitmap_targets,
            open_project,
            inspect_forge_layout_base,
            project_build_history,
            connect_mcc_texture_resources,
            create_project,
            create_quickforge_project,
            forge_review_draft,
            quickforge_validate,
            quickforge_preview,
            quickforge_export,
            quickforge_build,
            quickforge_build_report,
            storage_native::storage_overview,
            storage_native::storage_measure_folder,
            storage_native::storage_measure_halos,
            storage_native::storage_set_limits,
            storage_native::storage_cleanup,
            storage_native::storage_recover_accounting,
            storage_native::storage_mod_locations,
            storage_native::storage_read_package_credits,
            storage_native::storage_map_export_options,
            storage_native::storage_export_draft,
            storage_native::storage_share_campaign,
            storage_native::storage_export_map,
            storage_native::storage_choose_mod_location,
            storage_native::storage_open_mod_location,
            firefight_catalog,
            firefight_review_rules,
            firefight_validate,
            firefight_preview,
            import_paths,
            edition_installed_maps,
            edition_map_open,
            edition_map_save,
            edition_map_check,
            edition_map_play,
            edition_map_model,
            edition_map_collision,
            edition_map_bitmap,
            edition_ce_bitmap,
            open_built_map,
            import_dialog,
            import_map_sources,
            save_project,
            update_project,
            list_project_snapshots,
            create_project_snapshot,
            project_backup_overview,
            cleanup_project_backups,
            preview_project_snapshot,
            prepare_project_snapshot_restore,
            export_project,
            choose_setting_path,
            validate_setting_path,
            choose_project_resources,
            bitmap_resource_candidates,
            texture_resources_native::review_bitmap_resource_candidates,
            halo_setup_report,
            connect_halo_textures,
            auto_connect_classic_textures,
            auto_connect_sound_resources,
            save_settings,
            refresh_installation,
            compatibility,
            portability_native::portability_profiles,
            portability_native::inspect_portability,
            portability_native::verify_native_preservation,
            portability_native::compare_portability,
            portability_native::save_portability_report,
            start_build,
            prepare_mcc_conversion_tools,
            validate_existing,
            cancel_build,
            import_asset,
            reduce_ce_obj,
            tool_ecosystem_native::prepare_geometry_handoff,
            tool_ecosystem_native::review_geometry_handoff,
            tool_ecosystem_native::pin_geometry_handoff,
            tool_ecosystem_native::geometry_handoff_status,
            tool_ecosystem_native::launch_geometry_tool,
            import_custom_sound,
            preview_custom_sound,
            inspect_map_ambience,
            import_animation_sources,
            preview_animation_clip,
            trim_animation_clip,
            copy_project_asset,
            asset_mesh,
            asset_linked_collision,
            asset_linked_artwork,
            preview_imported_collision,
            inspect_template,
            install_package,
            set_mcc_mod_registration,
            remove_package,
            launch_readiness,
            launch_mcc,
            launch_native,
            launch_engine_take,
            workspace_windows::close_application,
            initialize_mcc_inbox,
            runtime_report,
            runtime_connections::discover_halo_connections,
            runtime_connections::managed_runtime_packages,
            runtime_connections::runtime_dynamic_layout,
            runtime_connections::choose_dynamic_runtime_root,
            runtime_connections::prepare_runtime_engine_download,
            runtime_connections::fetch_runtime_engine_download,
            runtime_connections::install_runtime_engine_download,
            runtime_connections::connect_detected_halo,
            legacy_companion_dashboard,
            choose_legacy_companion_path,
            register_legacy_companion,
            unregister_legacy_companion,
            launch_legacy_companion,
            toolchain_inventory,
            probe_toolchain_tool,
            launch_toolchain_tool,
            runtime_hosting_plan,
            inspect_runtime_registration,
            runtime_connections::inspect_companion_runtime,
            inspect_runtime_launch,
            register_runtime,
            prepare_runtime_ce_resources,
            list_runtime_registrations,
            activate_runtime_registration,
            runtime_inventory,
            choose_runtime_path,
            launch_registered_runtime,
            exchange_forge_layout,
            start_forge_live,
            exchange_forge_live,
            runtime_mods_native::runtime_mod_packs,
            runtime_mods_native::save_runtime_mod_packs,
            runtime_mods_native::choose_runtime_pack_zip,
            runtime_mods_native::inspect_runtime_pack_archive,
            runtime_mods_native::install_runtime_pack_archive,
            runtime_mods_native::prepare_runtime_pack_download,
            runtime_mods_native::fetch_runtime_pack_download,
            runtime_mods_native::discard_runtime_pack_download,
            runtime_mods_native::install_runtime_pack_download,
            inspect_sound,
            inspect_looping_sound,
            preview_owned_object_model,
            preview_owned_object_animations,
            preview_owned_reflection_cube,
            preview_owned_reflection_cube_batch,
            preview_owned_object_collision,
            preview_sound,
            preview_linked_sound,
            compare_peer_manifest,
            choose_peer_manifest,
            export_peer_manifest,
            create_peer_manifest,
            batch_edit_native::search_batch_fields,
            batch_edit_native::preview_numeric_batch,
            batch_edit_native::build_numeric_batch,
            reveal_folder
        ];
            move |invoke:tauri::ipc::Invoke<tauri::Wry>| {
                // Opt-in development diagnostics record command names only.
                // Never print arguments, resource paths or authored content.
                let command=if timing{Some(invoke.message.command().to_owned())}else{None};
                let began=std::time::Instant::now();
                if let Some(command)=&command{eprintln!("SPARK_IPC_START {command}");}
                let handled=handler(invoke);
                if let Some(command)=command{eprintln!("SPARK_IPC_RETURN {command} {}",began.elapsed().as_millis());}
                handled
            }
        })
        .run(tauri::generate_context!())
        .expect("Guilty Spark could not start");
}

#[cfg(test)]
#[path = "../../crates/spark-core/tests/common/mod.rs"]
mod readiness_fixture;
#[cfg(test)]
mod readiness_tests {
    #[test]
    fn fresh_libraries_require_shared_inbox_opt_in_and_existing_preferences_keep_their_behavior(){
        let fresh=Settings::default();assert!(!fresh.watch_shared_mcc_inbox);
        let old:Settings=serde_json::from_value(serde_json::json!({"autoBuild":false})).unwrap();assert!(old.watch_shared_mcc_inbox);
        let explicit:Settings=serde_json::from_value(serde_json::json!({"watchSharedMccInbox":false})).unwrap();assert!(!explicit.watch_shared_mcc_inbox);
        assert_eq!(serde_json::to_value(fresh).unwrap()["watchSharedMccInbox"],false);
    }
    use super::*;
    pub(super) fn fixture() -> (tempfile::TempDir, AppState, Project, BuildRecord) {
        let temp = tempfile::tempdir().unwrap();
        let library = Library::open(temp.path()).unwrap();
        let mut p = library.create("Synthetic readiness fixture").unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let dir = temp.path().join("jobs").join(&id);
        fs::create_dir_all(dir.join("output")).unwrap();
        let output = dir.join("output/fixture.map");
        fs::write(
            &output,
            b"synthetic artifact integrity fixture; never a playable map",
        )
        .unwrap();
        let record = BuildRecord {
            id,
            timestamp: String::new(),
            status: "validated".into(),
            target: "test-only".into(),
            output: Some(output.clone()),
            sha256: Some(maps::hash_file(&output).unwrap()),
            message: String::new(),
            project_fingerprint: p.fingerprint().unwrap(),
        };
        fs::write(
            dir.join("receipt.json"),
            serde_json::to_vec(&record).unwrap(),
        )
        .unwrap();
        p.builds.push(record.clone());
        let state = AppState {
            root: temp.path().into(),
            library: Mutex::new(library),
            settings: Mutex::new(Settings::default()),
            settings_write:Mutex::new(()),
            installation: Mutex::new(Installation::default()),
            managed: Mutex::new(None),
            watcher: Mutex::new(None),
            inspections: Mutex::new(inspection_cache::InspectionCache::default()),
            jobs: Mutex::new(HashMap::new()),
            logs: Mutex::new(vec![]),
            diagnostics: Mutex::new(vec![]),
            live_mcc: Mutex::new(None),
            forge_session: Mutex::new(None),
                forge_live: Mutex::new(None),
            document_owners:Mutex::new(HashMap::new()),
            workspace_windows:Mutex::new(workspace_windows::WindowState::default()),
            window_history:Mutex::new(Default::default()),
            runtime_workbench:Mutex::new(Default::default()),
            external_changes:Mutex::new(Default::default()),
            invitations:Mutex::new(Default::default()),
            community_hosts:Mutex::new(Default::default()),
            ce_hosts:Mutex::new(Default::default()),
            map_downloads:Default::default(),
            dependency_install:Mutex::new(Default::default()),
            director:Mutex::new(Default::default()),
            recordings:Mutex::new(Default::default()),
            working_tag_changes:Mutex::new(Default::default()),
            conversion_repairs:Mutex::new(Default::default()),
            ce_recovery:Mutex::new(Default::default()),
            startup:Default::default(),
            asset_sources:Default::default(),
            home_voice:Default::default(),
        };
        (temp, state, p, record)
    }
    #[test]
    fn build_history_projection_is_read_only_and_does_not_serialize_authored_content() {
        let(_temp,state,p,record)=fixture();
        lock(&state.library).unwrap().save(&p,None).unwrap();
        let file=lock(&state.library).unwrap().get(&p.id).unwrap();
        let before=serde_json::to_vec(&file).unwrap();
        let receipt=project_build_history_state(&state,&p.id).unwrap();
        assert_eq!(receipt.project_id,p.id);assert_eq!(receipt.source_sha256,None);
        assert_eq!(receipt.builds.len(),1);assert_eq!(receipt.builds[0].id,record.id);
        let json=serde_json::to_value(&receipt).unwrap();
        assert_eq!(json.as_object().unwrap().len(),3);
        assert!(json.get("scene").is_none()&&json.get("inspection").is_none());
        assert_eq!(before,serde_json::to_vec(&lock(&state.library).unwrap().get(&p.id).unwrap()).unwrap());
        assert!(project_build_history_state(&state,"../../outside").is_err());
    }
    #[test]
    fn build_history_projection_preserves_native_source_admission_without_migration() {
        let(_temp,state,mut p,_)=fixture();
        let inspection:MapInspection=serde_json::from_value(serde_json::json!({
            "header":{"version":609,"engine":"synthetic","name":"metadata fixture","build":"","scenarioType":1,"fileSize":2048,"declaredSize":2048,"tagOffset":2048,"tagSize":0,"crc32":0,"flags":0,"demoLayout":false,"compressed":false,"extended":false,"legacyTagSizeRepair":false},
            "sha256":"a".repeat(64),"scenarioPath":"levels/test/fixture","tags":[],"objects":[],"mesh":{"positions":[0,0,0,1,0,0,0,1,0],"indices":[0,1,2],"label":"synthetic","source":"synthetic"},"encounters":[],"scripts":[],"resources":[],"diagnostics":[]
        })).unwrap();
        p.source=Some(serde_json::from_value(serde_json::json!({"originalPath":state.root.join("synthetic.map"),"preservedPath":state.root.join("synthetic.map"),"sha256":"a".repeat(64),"cacheVersion":609,"engine":"synthetic","scenarioPath":"levels/test/fixture","archive":null,"resourceDirectory":null,"resourceSha256":{}})).unwrap());
        p.source_scene_version=0;
        let path=state.root.join("projects").join(&p.id).join("project.gsproject");
        core::project::save_project(&path,&p).unwrap();
        lock(&state.inspections).unwrap().insert(p.id.clone(),Arc::new(inspection));
        let before=fs::read(&path).unwrap();
        assert_eq!(project_build_history_state(&state,&p.id).unwrap().source_sha256,Some("a".repeat(64)));
        assert_eq!(fs::read(&path).unwrap(),before);
        p.source.as_mut().unwrap().cache_version=13;core::project::save_project(&path,&p).unwrap();
        assert!(project_build_history_state(&state,&p.id).unwrap_err().contains("identity"));
    }
    #[test]
    fn direct_outputs_do_not_hide_a_current_native_source_build() {
        let(_temp,state,mut p,mut native)=fixture();
        native.target="mcc-cea".into();p.builds[0]=native.clone();
        fs::write(state.root.join("jobs").join(&native.id).join("receipt.json"),serde_json::to_vec(&native).unwrap()).unwrap();
        let mut direct=native.clone();direct.id=uuid::Uuid::new_v4().to_string();direct.target="mcc-direct".into();
        let dir=state.root.join("jobs").join(&direct.id);fs::create_dir_all(dir.join("output")).unwrap();
        let output=dir.join("output/fixture.map");fs::copy(native.output.as_ref().unwrap(),&output).unwrap();direct.output=Some(output);
        fs::write(dir.join("receipt.json"),serde_json::to_vec(&direct).unwrap()).unwrap();p.builds.push(direct.clone());
        assert_eq!(current_build(&state,&p).unwrap().id,direct.id);
        assert_eq!(current_native_build(&state,&p).unwrap().id,native.id);
        fs::write(native.output.unwrap(),b"tampered").unwrap();assert!(current_native_build(&state,&p).is_err());
    }
    fn record_quickforge_receipt(state:&AppState,p:&Project,record:&BuildRecord)->forge_build::QuickForgeBuildReceipt {
        let receipt=forge_build::QuickForgeBuildReceipt{reuse_contract_sha256:None,retained_build_id:None,structure_wrl:None,schema_version:1,job_id:record.id.clone(),project_id:p.id.clone(),project_fingerprint:p.fingerprint().unwrap(),source_document_sha256:None,current:None,status:"validated".into(),duration_ms:0,sources:None,blockers:vec![],warnings:vec![],build:Some(record.clone()),tool_identities:Default::default()};
        lock(&state.library).unwrap().set_setting(&format!("quickforge.receipt.{}",p.id),&receipt).unwrap();receipt
    }
    #[test]
    fn workshop_exports_and_failures_preserve_only_a_matching_verified_build(){
        let (_temp,state,mut p,mut build)=fixture();
        p.quick_forge=Some(core::quickforge::create_arena("History","smallIndoorArena").unwrap());
        build.target="mcc-cea".into();
        build.project_fingerprint=p.fingerprint().unwrap();
        p.builds[0]=build.clone();
        fs::write(state.root.join("jobs").join(&build.id).join("receipt.json"),serde_json::to_vec(&build).unwrap()).unwrap();
        let mut attempt=record_quickforge_receipt(&state,&p,&build);
        attempt.build=None;
        attempt.job_id=uuid::Uuid::new_v4().to_string();
        for status in ["exported","failed","cancelled"]{
            attempt.status=status.into();
            save_forge_receipt(&state,&attempt).unwrap();
            let report=quickforge_report(&state,&p).unwrap().unwrap();
            assert_eq!(report.retained_build_id.as_ref(),Some(&build.id));
            assert_eq!(report.status,status);
            assert!(report.build.is_none());
            assert_eq!(report.current,Some(status=="exported"));
        }
        let mut changed=p.clone();
        changed.quick_forge.as_mut().unwrap().sky_path=Some("levels/test/bloodgulch/bloodgulch".into());
        assert!(quickforge_report(&state,&changed).unwrap().unwrap().retained_build_id.is_none());
        fs::write(build.output.unwrap(),b"changed output").unwrap();
        assert!(quickforge_report(&state,&p).unwrap().unwrap().retained_build_id.is_none());
    }
    #[test]
    fn quickforge_current_report_requires_actual_owned_output_integrity() {
        let(_temp,state,p,record)=fixture();record_quickforge_receipt(&state,&p,&record);
        assert_eq!(quickforge_report(&state,&p).unwrap().unwrap().current,Some(true));
        let output=record.output.as_ref().unwrap();let original=fs::read(output).unwrap();
        fs::write(output,b"changed disposable output").unwrap();
        let changed=quickforge_report(&state,&p).unwrap().unwrap();assert_eq!(changed.current,Some(false));assert!(!changed.warnings.is_empty());
        fs::write(output,&original).unwrap();fs::remove_file(output).unwrap();assert_eq!(quickforge_report(&state,&p).unwrap().unwrap().current,Some(false));
        fs::write(output,&original).unwrap();assert_eq!(quickforge_report(&state,&p).unwrap().unwrap().current,Some(true));
        let file=state.root.join("jobs").join(&record.id).join("receipt.json");fs::write(&file,b"{corrupt receipt").unwrap();assert_eq!(quickforge_report(&state,&p).unwrap().unwrap().current,Some(false));
        fs::write(&file,serde_json::to_vec(&record).unwrap()).unwrap();assert_eq!(quickforge_report(&state,&p).unwrap().unwrap().current,Some(true));
    }
    #[test]
    fn quickforge_current_report_refuses_foreign_or_inconsistent_optional_identity() {
        let(_temp,state,p,record)=fixture();let good=record_quickforge_receipt(&state,&p,&record);
        for variant in ["project","schema","job","fingerprint","record","status","no-build"] {
            let mut receipt=good.clone();match variant {
                "project"=>receipt.project_id=uuid::Uuid::new_v4().to_string(),"schema"=>receipt.schema_version=2,
                "job"=>receipt.job_id=uuid::Uuid::new_v4().to_string(),"fingerprint"=>receipt.project_fingerprint="f".repeat(64),
                "record"=>receipt.build.as_mut().unwrap().sha256=Some("e".repeat(64)),"status"=>receipt.status="failed".into(),_=>receipt.build=None,
            }
            lock(&state.library).unwrap().set_setting(&format!("quickforge.receipt.{}",p.id),&receipt).unwrap();
            assert_eq!(quickforge_report(&state,&p).unwrap().unwrap().current,Some(false),"{variant}");
        }
    }
    #[test]
    fn readiness_requires_the_selected_native_cache_format_not_just_a_validated_receipt() {
        for (version,ce,accepted) in [(609,false,false),(13,false,true),(609,true,true),(13,true,false)] {
            let (_temp,state,mut p,mut record)=fixture();
            if ce {
                let id=uuid::Uuid::new_v4().to_string();p.active_build_target=Some(id.clone());
                p.build_targets.push(project::EngineBuildTarget{id,name:"CE test target".into(),runtime_id:runtime::RuntimeId::ChupathingyCe,builder:"invader-ce".into(),hek_directory:None,hek_flavor:None,tags_directory:None,invader_directory:None,ce_compatible_tagset:true,open_sauce:false});
            }
            fs::write(record.output.as_ref().unwrap(),super::readiness_fixture::fixture(version)).unwrap();
            record.sha256=Some(maps::hash_file(record.output.as_ref().unwrap()).unwrap());record.project_fingerprint=p.fingerprint().unwrap();record.target=if version==609{"ce-existing"}else{"mcc-existing"}.into();
            fs::write(state.root.join("jobs").join(&record.id).join("receipt.json"),serde_json::to_vec(&record).unwrap()).unwrap();
            p.builds=vec![record.clone()];lock(&state.library).unwrap().save(&p,None).unwrap();
            let report=launch_readiness_state(&state,&p.id).unwrap();assert_eq!(report.current_validated_build_id.is_some(),accepted,"version={version},ce={ce}");
            assert_eq!(report.current_export_build_id.as_deref(), Some(record.id.as_str()));
            if !accepted{assert!(report.current_build_message.contains("requires standard cache"));}
        }
    }
    #[test]
    fn readiness_rejects_stale_current_content_and_tampered_artifact() {
        let (_temp, state, mut p, record) = fixture();
        assert_eq!(current_build(&state, &p).unwrap().id, record.id);
        p.tag_edits.push(project::TagEdit {
            tag_id: 1,
            field_key: "fixture".into(),
            value: serde_json::json!(2),
        });
        assert!(current_build(&state, &p).is_err());
        p.tag_edits.clear();
        fs::write(record.output.unwrap(), b"external replacement").unwrap();
        assert!(current_build(&state, &p).is_err());
    }
    #[test]
    fn readiness_rejects_receipt_id_mismatch_and_unowned_builds() {
        let (_temp, state, p, mut record) = fixture();
        let original_id = record.id.clone();
        record.id = uuid::Uuid::new_v4().to_string();
        fs::write(
            state
                .root
                .join("jobs")
                .join(&original_id)
                .join("receipt.json"),
            serde_json::to_vec(&record).unwrap(),
        )
        .unwrap();
        assert!(current_build(&state, &p).is_err());
        assert!(verified_build(&state, &p, &record.id).is_err());
    }
    #[test]
    fn readiness_accepts_canonical_owned_output_and_rejects_other_directory() {
        let (_temp, state, p, mut record) = fixture();
        record.output = Some(fs::canonicalize(record.output.as_ref().unwrap()).unwrap());
        let receipt=state.root.join("jobs").join(&record.id).join("receipt.json");
        fs::write(&receipt,serde_json::to_vec(&record).unwrap()).unwrap();
        assert_eq!(current_build(&state,&p).unwrap().id,record.id);
        let elsewhere=state.root.join("same-content.map");
        fs::copy(record.output.as_ref().unwrap(),&elsewhere).unwrap();
        record.output=Some(elsewhere);
        fs::write(&receipt,serde_json::to_vec(&record).unwrap()).unwrap();
        assert!(current_build(&state,&p).is_err());
    }
}
