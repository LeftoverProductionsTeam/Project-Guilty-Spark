//! External editors save an original/working map; Spark imports a new immutable
//! revision after a stable-save check. No executable is launched by this module.
use super::*;
use spark_core::external_changes as changes;

pub(super) struct ExternalChangesState {
    started: Instant,
    watches: HashMap<String, Watch>,
    bindings: HashMap<(String, String), PathBuf>,
}
impl Default for ExternalChangesState {
    fn default() -> Self {
        Self {
            started: Instant::now(),
            watches: HashMap::new(),
            bindings: HashMap::new(),
        }
    }
}
struct Watch {
    owner: String,
    project_id: String,
    resources: Option<PathBuf>,
    monitor: changes::MapChangeMonitor,
    _events: Option<notify::RecommendedWatcher>,
    written: Arc<AtomicBool>,
    touched: Instant,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ExternalWatchReport {
    watch_id: String,
    project_id: String,
    path: PathBuf,
    status: String,
    candidate: Option<changes::ExternalCandidate>,
    message: String,
}
fn report(id: &str, watch: &Watch) -> ExternalWatchReport {
    let value = watch.monitor.report();
    ExternalWatchReport {
        watch_id: id.into(),
        project_id: watch.project_id.clone(),
        path: value.path,
        status: value.status,
        candidate: value.candidate,
        message: value.message,
    }
}
fn prune(state: &mut ExternalChangesState) {
    state
        .watches
        .retain(|_, watch| watch.touched.elapsed() < Duration::from_secs(90));
    let active: std::collections::HashSet<_> = state
        .watches
        .values()
        .map(|w| (w.owner.clone(), w.project_id.clone()))
        .collect();
    if state.bindings.len() > changes::MAX_WATCHES * 2 {
        state.bindings.retain(|key, _| active.contains(key));
    }
}

#[tauri::command]
pub(super) async fn external_map_working_copy(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: String,
) -> Reply<Option<PathBuf>> {
    let owner = window.label().to_owned();
    let source = {
        let state = app.state::<AppState>();
        check_document_owner(&state, &project_id, &owner)?;
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        project.source.ok_or("Open a map first")?
    };
    let ext = if source.original_path.extension().is_some_and(|e| e.eq_ignore_ascii_case("yelo")) {
        "yelo"
    } else {
        "map"
    };
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_title("Create a new working map for external edits")
        .add_filter("Working map", &[ext])
        .set_file_name(format!("working.{ext}"))
        .save_file().await else { return Ok(None) };
    let output = file.path().to_owned();
    if !output.extension().is_some_and(|e| e.eq_ignore_ascii_case(ext)) {
        return Err(format!("Choose a new .{ext} file"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        check_document_owner(&state, &project_id, &owner)?;
        let current = lock(&state.library)?.get(&project_id).map_err(error)?;
        if !current.source.is_some_and(|s| s.sha256 == source.sha256 && s.preserved_path == source.preserved_path) {
            return Err("The map changed. Open it again before creating a copy.".into());
        }
        changes::create_working_copy(&source.preserved_path, &source.sha256, &output)
            .map_err(|e| format!("Choose a new local filename. No existing map was replaced. {e}"))?;
        lock(&state.external_changes)?.bindings.insert((owner, project_id), output.clone());
        Ok(Some(output))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn external_map_watch_start(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: String,
) -> Reply<ExternalWatchReport> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        check_document_owner(&state, &project_id, &owner)?;
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let source = project
            .source
            .as_ref()
            .ok_or("This workspace has no external map source to watch")?;
        let mut watches = lock(&state.external_changes)?;
        prune(&mut watches);
        if let Some((id, watch)) = watches
            .watches
            .iter_mut()
            .find(|(_, w)| w.owner == owner && w.project_id == project_id)
        {
            watch.touched = Instant::now();
            return Ok(report(id, watch));
        }
        if watches.watches.len() >= changes::MAX_WATCHES {
            return Err("External map monitoring is limited to 32 open maps".into());
        }
        let path = watches
            .bindings
            .get(&(owner.clone(), project_id.clone()))
            .cloned()
            .unwrap_or_else(|| source.original_path.clone());
        core::reject_links(&path).map_err(error)?;
        if path == source.preserved_path {
            return Ok(ExternalWatchReport {
                watch_id: String::new(), project_id, path,
                status: "protected".into(), candidate: None,
                message: "Create a working copy to monitor external edits.".into(),
            });
        }
        let clock = watches.started.elapsed().as_millis().min(u64::MAX as u128) as u64;
        let monitor = changes::MapChangeMonitor::new(
            &path,
            &source.sha256,
            source.cache_version,
            &source.scenario_path,
            clock,
        )
        .map_err(error)?;
        let resources = source
            .resource_directory
            .clone()
            .or_else(|| path.parent().map(Path::to_path_buf));
        // Watch the parent so replace-by-rename saves are observed too.
        // Notifications only wake the existing stable-save validator.
        let written = Arc::new(AtomicBool::new(false));
        let events = path.parent().and_then(|parent| {
            let signal = Arc::clone(&written);
            let target = path.file_name()?.to_owned();
            let id = project_id.clone();
            let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
                if let Ok(event) = result {
                    if !event.kind.is_access() && event.paths.iter().any(|p| {
                        p.file_name().is_some_and(|name| name.eq_ignore_ascii_case(&target))
                    }) {
                        if !signal.swap(true, Ordering::AcqRel) {
                            let _ = window.emit_to(window.label(), "spark:external-map-write", &id);
                        }
                    }
                }
            }).ok()?;
            watcher.watch(parent, notify::RecursiveMode::NonRecursive).ok()?;
            Some(watcher)
        });
        let watch = Watch {
            _events: events,
            written,
            owner,
            project_id,
            resources,
            monitor,
            touched: Instant::now(),
        };
        let id = uuid::Uuid::new_v4().to_string();
        let view = report(&id, &watch);
        watches.watches.insert(id, watch);
        Ok(view)
    })
    .await
    .map_err(error)?
}

#[tauri::command]
pub(super) async fn external_map_watch_poll(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    watch_id: String,
    force_metadata: Option<bool>,
) -> Reply<ExternalWatchReport> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut watches = lock(&state.external_changes)?;
        let clock = watches.started.elapsed().as_millis().min(u64::MAX as u128) as u64;
        let watch = watches
            .watches
            .get_mut(&watch_id)
            .ok_or("External map monitor closed; reopen its map to watch again")?;
        if watch.owner != owner {
            return Err("External map monitor belongs to another window".into());
        }
        watch.touched = Instant::now();
        if watch.written.swap(false, Ordering::AcqRel) {
            watch.monitor.observe_write();
        }
        if force_metadata.unwrap_or(false) {
            watch.monitor.scan_now(clock, watch.resources.as_deref());
        } else {
            watch.monitor.poll(clock, watch.resources.as_deref());
        }
        Ok(report(&watch_id, watch))
    })
    .await
    .map_err(error)?
}

/// Call from a spawn_blocking task on native WindowEvent::Destroyed as well as
/// normal JS cleanup, so a crashed WebView cannot keep file monitors alive.
pub(super) fn release_window(state: &AppState, label: &str) {
    if let Ok(mut state) = state.external_changes.lock() {
        state.watches.retain(|_, watch| watch.owner != label);
        state.bindings.retain(|(owner, _), _| owner != label);
    }
}

#[tauri::command]
pub(super) async fn external_map_watch_stop(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    watch_id: String,
) -> Reply<()> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut watches = lock(&state.external_changes)?;
        if let Some(watch) = watches.watches.get(&watch_id) {
            if watch.owner != owner {
                return Err("External map monitor belongs to another window".into());
            }
        }
        if let Some(watch) = watches.watches.remove(&watch_id) {
            watches.bindings.remove(&(watch.owner, watch.project_id));
        }
        Ok(())
    })
    .await
    .map_err(error)?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ExternalRevision {
    previous_project_id: String,
    watched_path: PathBuf,
    opened: OpenProject,
    deduplicated: bool,
}

struct Staging {
    directory: PathBuf,
    file: PathBuf,
}
impl Drop for Staging {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.file);
        let _ = fs::remove_dir(&self.directory);
    }
}

#[tauri::command]
pub(super) async fn external_map_change_import(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    watch_id: String,
    candidate_sha256: String,
) -> Reply<ExternalRevision> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut watches = lock(&state.external_changes)?;
        let watch = watches
            .watches
            .get_mut(&watch_id)
            .ok_or("External save candidate expired; reopen the map")?;
        if watch.owner != owner {
            return Err("External map monitor belongs to another window".into());
        }
        check_document_owner(&state, &watch.project_id, &owner)?;
        let previous = lock(&state.library)?
            .get(&watch.project_id)
            .map_err(error)?;
        if previous.source.as_ref().map(|s| s.sha256.as_str())
            != Some(watch.monitor.source_sha256())
        {
            return Err("The source project identity changed; reopen its monitor".into());
        }
        let staging_root = state.root.join("external-change-staging");
        core::reject_links(&staging_root).map_err(error)?;
        fs::create_dir_all(&staging_root).map_err(error)?;
        let directory = staging_root.join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&directory).map_err(error)?;
        let staging = Staging {
            file: directory.join(
                if watch
                    .monitor
                    .path()
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case("yelo"))
                {
                    "revision.yelo"
                } else {
                    "revision.map"
                },
            ),
            directory,
        };
        watch
            .monitor
            .snapshot_candidate(&candidate_sha256, &staging.file, watch.resources.as_deref())
            .map_err(error)?;
        let library = lock(&state.library)?;
        let deduplicated = library
            .list()
            .map_err(error)?
            .iter()
            .any(|e| e.sha256.as_deref() == Some(&candidate_sha256));
        let (project, inspection) = library
            .import_external_snapshot(
                &staging.file, watch.resources.as_deref(), watch.monitor.path(),
                &candidate_sha256, &previous,
            )
            .map_err(error)?;
        if inspection.sha256 != candidate_sha256 {
            return Err(
                "Imported external revision has a different identity; no tab was replaced".into(),
            );
        }
        let watched_path = watch.monitor.path().to_path_buf();
        let previous_project_id = watch.project_id.clone();
        watch
            .monitor
            .acknowledge(&candidate_sha256)
            .map_err(error)?;
        watches
            .bindings
            .insert((owner, project.id.clone()), watched_path.clone());
        let inspection = Arc::new(inspection);
        lock(&state.inspections)?.insert(project.id.clone(), Arc::clone(&inspection));
        Ok(ExternalRevision {
            previous_project_id,
            watched_path,
            opened: OpenProject {
                project,
                inspection: Some(inspection),
            },
            deduplicated,
        })
    })
    .await
    .map_err(error)?
}
