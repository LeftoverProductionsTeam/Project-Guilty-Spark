//! Window-owned, read-only watches for validated derived tool workspaces.
use super::*;
use notify::Watcher;
use spark_core::working_tag_changes::{Hashes, TagChangeMonitor, TagChanges};
use std::collections::BTreeSet;
const MAX_WATCHES: usize = 8;
#[derive(Default)]
pub(super) struct WorkingTagChangesState {
    watches: HashMap<String, Arc<Mutex<Watch>>>,
}
struct Watch {
    owner: String,
    project: String,
    build: String,
    fingerprint: String,
    monitor: TagChangeMonitor,
    _native: notify::RecommendedWatcher,
    dirty: Arc<AtomicBool>,
    resync: Arc<AtomicBool>,
    dirty_paths: Arc<Mutex<BTreeSet<String>>>,
    started: Instant,
    scanned: Instant,
    touched: Instant,
    integrity_cache: core::native_tag_integrity::Cache,
    parser: native_tag_parser::Cache,
    integrity: core::native_tag_integrity::Report,
    writer_context: String,
    tool_associations: Vec<native_save_evidence::ToolAssociation>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct WatchReport {
    watch_id: String,
    project_id: String,
    build_id: String,
    tags_directory: PathBuf,
    integrity: core::native_tag_integrity::Report,
    writer_context: String,
    #[serde(flatten)]
    changes: TagChanges,
    writer_evidence: native_save_evidence::SaveEvidence,
}
fn report(id: &str, watch: &Watch) -> WatchReport {
    WatchReport {
        watch_id: id.into(),
        project_id: watch.project.clone(),
        build_id: watch.build.clone(),
        tags_directory: watch.monitor.root().to_path_buf(),
        integrity: watch.integrity.clone(),
        writer_context: watch.writer_context.clone(),
        changes: watch.monitor.report(),
        writer_evidence: native_save_evidence::collect(&watch.monitor, watch.tool_associations.clone()),
    }
}
pub(super) fn source_baseline(job: &Path, tags: &Path, project_id: &str, build: &BuildRecord) -> Reply<Option<Hashes>> {
    if let Some(recorded) = baseline(job)? {
        return Ok(Some(recorded));
    }
    core::forge_build::workshop_edit_baseline(job, tags, project_id, build).map_err(error)
}

pub(super) fn baseline(job: &Path) -> Reply<Option<Hashes>> {
    let file = job.join("working-tags-receipt.json");
    core::reject_links(job).map_err(error)?;
    let manifest = if file.is_file() {
        let receipt: core::working_tags::WorkingTagsReceipt =
            serde_json::from_slice(&bounded_read(&file, 4 * 1024 * 1024)?).map_err(error)?;
        receipt.final_tag_hashes.ok_or("Working build has no final tag inventory")?
    } else {
        // Reuse only hash-pinned inputs of a completed native build, never
        // today's edited tree. CE and MCC retain distinct provenance formats.
        let conversion = job.join("conversion-manifest.json");
        let preservation = job.join("native-tag-preservation.json");
        if !conversion.is_file() { return Ok(None); }
        let conversion: serde_json::Value = serde_json::from_slice(&bounded_read(&conversion, 4 * 1024 * 1024)?).map_err(error)?;
        let record: BuildRecord = serde_json::from_slice(&bounded_read(&job.join("receipt.json"), 1024 * 1024)?).map_err(error)?;
        let ce = record.target == "gbx-custom";
        if !ce && !preservation.is_file() { return Ok(None); }
        if record.status != "validated" || !matches!(record.target.as_str(),"mcc-cea"|"gbx-custom")
            || job.file_name().and_then(|v|v.to_str()) != Some(record.id.as_str())
            || conversion["schemaVersion"] != 1 || conversion["sourcePreserved"] != true {
            return Err("Recovered source has no matching validated native preservation receipt".into());
        }
        let output = record.output.as_ref().ok_or("Recovered build output is missing")?;
        core::reject_links(output).map_err(error)?;
        if output.parent().map(fs::canonicalize).transpose().map_err(error)? != Some(fs::canonicalize(job.join("output")).map_err(error)?)
            || Some(maps::hash_file(output).map_err(error)?) != record.sha256 {
            return Err("Recovered source compiled output identity changed".into());
        }
        if ce {
            let saved: Project = serde_json::from_slice(&bounded_read(&job.join("project.gsproject"),4*1024*1024)?).map_err(error)?;
            let source=saved.source.as_ref().ok_or("CE source snapshot has no original map identity")?;
            let compiler=conversion["compilerSha256"].as_str().filter(|s|s.len()==64&&s.bytes().all(|b|b.is_ascii_hexdigit())).ok_or("CE compiler identity is missing")?;
            core::build::verify_native_source_provenance(&conversion,&record.target,&source.sha256,compiler).map_err(error)?;
            if saved.fingerprint().map_err(error)?!=record.project_fingerprint || source.cache_version!=609 {
                return Err("CE source snapshot no longer matches its compiled revision".into());
            }
            if let Some(compiled) = conversion.get("compiledTagHashes") {
                let manifest: core::working_tags::TagHashManifest =
                    serde_json::from_value(compiled.clone()).map_err(error)?;
                if manifest.relative_path != "compiled-tag-hashes.json" {
                    return Err("Compiled CE source inventory has an unexpected filename".into());
                }
                manifest
            } else {
                core::working_tags::TagHashManifest {
                relative_path:"input-tags.json".into(),
                sha256:conversion["inputTagsSha256"].as_str().ok_or("CE input inventory identity is missing")?.into(),
                file_count:conversion["selectedTagFiles"].as_u64().and_then(|n|usize::try_from(n).ok()).filter(|n|*n>0).ok_or("CE input inventory count is invalid")?,
                }
            }
        } else {
            let proof: serde_json::Value = serde_json::from_slice(&bounded_read(&preservation, 64 * 1024)?).map_err(error)?;
            if proof["schemaVersion"] != 1 || proof["status"] != "passed" || proof["allInputTagBytesUnchanged"] != true {
                return Err("Recovered source has no matching validated native preservation receipt".into());
            }
            core::working_tags::TagHashManifest {
                relative_path: "native-tag-input-hashes.json".into(),
                sha256: proof["inputManifestSha256"].as_str().ok_or("Recovered input inventory identity is missing")?.into(),
                file_count: proof["nativeFiles"].as_u64().and_then(|n|usize::try_from(n).ok()).filter(|n|*n>0).ok_or("Recovered input inventory count is invalid")?,
            }
        }
    };
    let relative = core::safe_relative(&manifest.relative_path).map_err(error)?;
    if relative.components().count() != 1
        || manifest.file_count > core::working_tag_changes::MAX_FILES
    {
        return Err("Working tag inventory is outside monitoring limits".into());
    }
    let path = job.join(relative);
    core::reject_links(&path).map_err(error)?;
    let bytes = bounded_read(&path, 4 * 1024 * 1024)?;
    use sha2::Digest;
    if spark_core::hex_bytes(sha2::Sha256::digest(&bytes)) != manifest.sha256 {
        return Err("Compiled working tag inventory was changed; restore its original receipt before monitoring".into());
    }
    let hashes: Hashes = serde_json::from_slice(&bytes).map_err(error)?;
    core::working_tag_changes::validate_baseline(&hashes).map_err(error)?;
    if hashes.len() != manifest.file_count {
        return Err("Compiled working tag inventory count changed".into());
    }
    Ok(Some(hashes))
}
pub(super) fn observe(root: &Path) -> Reply<(notify::RecommendedWatcher, Arc<AtomicBool>, Arc<AtomicBool>, Arc<Mutex<BTreeSet<String>>>)> {
    let dirty = Arc::new(AtomicBool::new(false));
    let resync = Arc::new(AtomicBool::new(false));
    let signal = dirty.clone();
    let lost = resync.clone();
    let dirty_paths = Arc::new(Mutex::new(BTreeSet::new()));
    let paths = dirty_paths.clone();
    let event_root = root.to_path_buf();
    let mut watcher =
        notify::recommended_watcher(move |event: notify::Result<notify::Event>| match event {
            Ok(event) if !event.kind.is_access() => {
                if let Ok(mut pending) = paths.lock() {
                    if event.paths.is_empty() { lost.store(true, Ordering::Release); }
                    for path in event.paths {
                        let relative = path.strip_prefix(&event_root).ok().map(|p|p.to_string_lossy().replace('\\', "/"));
                        if let Some(relative) = relative.filter(|p|!p.is_empty() && core::safe_relative(p).is_ok()) {
                            if pending.len() < 512 { pending.insert(relative); }
                            else { lost.store(true, Ordering::Release); }
                        } else { lost.store(true, Ordering::Release); }
                    }
                } else { lost.store(true, Ordering::Release); }
                signal.store(true, Ordering::Release);
            }
            Err(_) => {
                lost.store(true, Ordering::Release);
                signal.store(true, Ordering::Release);
            }
            _ => {}
        })
        .map_err(error)?;
    watcher
        .watch(root, notify::RecursiveMode::Recursive)
        .map_err(error)?;
    Ok((watcher, dirty, resync, dirty_paths))
}
fn get_watch(state: &AppState, id: &str, owner: &str) -> Reply<Arc<Mutex<Watch>>> {
    let watch = lock(&state.working_tag_changes)?
        .watches
        .get(id)
        .cloned()
        .ok_or("Working tag watch expired; reconnect it")?;
    if lock(&watch)?.owner != owner {
        return Err("Working tag watch belongs to another window".into());
    }
    Ok(watch)
}
pub(super) fn release_window(state: &AppState, owner: &str) {
    if let Ok(mut watches) = state.working_tag_changes.lock() {
        watches
            .watches
            .retain(|_, watch| watch.lock().is_ok_and(|w| w.owner != owner));
    }
}
#[tauri::command]
pub(super) async fn working_tag_watch_start(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: String,
) -> Reply<WatchReport> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        check_document_owner(&state, &project_id, &owner)?;
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let fingerprint = project.fingerprint().map_err(error)?;
        let (build, tags) = runtime_workbench::current_editor_source(&state, &project)?;
        {
            let mut registry = lock(&state.working_tag_changes)?;
            registry.watches.retain(|_, watch| {
                watch
                    .lock()
                    .is_ok_and(|w| w.touched.elapsed() < Duration::from_secs(120))
            });
            for (id, watch) in &registry.watches {
                let mut w = lock(watch)?;
                if w.owner == owner
                    && w.project == project_id
                    && w.build == build.id
                    && w.fingerprint == fingerprint
                    && w.monitor.root() == tags
                {
                    w.touched = Instant::now();
                    return Ok(report(id, &w));
                }
            }
            if registry.watches.len() >= MAX_WATCHES {
                return Err("Working tag monitoring supports eight active map windows".into());
            }
        }
        // Subscribe first: writes during the baseline read cause a stable-save retry.
        let (native, dirty, resync, dirty_paths) = observe(&tags)?;
        let monitor =
            TagChangeMonitor::new(&tags, source_baseline(&state.root.join("jobs").join(&build.id), &tags, &project_id, &build)?)
                .map_err(error)?;
        check_document_owner(&state, &project_id, &owner)?;
        if app.get_webview_window(&owner).is_none()
            || lock(&state.library)?
                .get(&project_id)
                .map_err(error)?
                .fingerprint()
                .map_err(error)?
                != fingerprint
        {
            return Err("Map changed while connecting tool-save monitoring; reconnect it".into());
        }
        let mut watch = Watch {
            owner,
            project: project_id,
            build: build.id,
            fingerprint,
            monitor,
            _native: native,
            dirty,
            resync,
            dirty_paths,
            started: Instant::now(),
            scanned: Instant::now(),
            touched: Instant::now(),
            integrity_cache: Default::default(),
            parser: Default::default(),
            integrity: Default::default(),
            writer_context: runtime_workbench::source_editor_context(&state,&project.id)?,
            tool_associations: runtime_workbench::source_editor_associations(&state, &project.id, &tags)?,
        };
        watch.integrity=watch.integrity_cache.scan(watch.monitor.root(),watch.monitor.baseline_hashes(),watch.monitor.accepted_hashes(),64*1024*1024).map_err(error)?;
        let id = uuid::Uuid::new_v4().to_string();
        let result = report(&id, &watch);
        let mut registry = lock(&state.working_tag_changes)?;
        // A second caller may have connected while this baseline was read.
        for (existing_id,existing) in &registry.watches {
            let mut connected=lock(existing)?;
            if connected.owner==watch.owner&&connected.project==watch.project&&connected.build==watch.build&&connected.fingerprint==watch.fingerprint&&connected.monitor.root()==watch.monitor.root() {
                connected.touched=Instant::now();return Ok(report(existing_id,&connected));
            }
        }
        if registry.watches.len() >= MAX_WATCHES {
            return Err("Working tag monitoring supports eight active map windows".into());
        }
        registry.watches.insert(id, Arc::new(Mutex::new(watch)));
        Ok(result)
    })
    .await
    .map_err(error)?
}
#[tauri::command]
pub(super) async fn working_tag_watch_poll(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    watch_id: String,
    force: bool,
) -> Reply<WatchReport> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let watched = get_watch(&state, &watch_id, &owner)?;
        // Do not hold the registry mutex over file I/O or hashing.
        let mut watch = lock(&watched)?;
        check_document_owner(&state, &watch.project, &owner)?;
        if lock(&state.library)?
            .get(&watch.project)
            .map_err(error)?
            .fingerprint()
            .map_err(error)?
            != watch.fingerprint
        {
            return Err(
                "Saved map changed; reconnect working tag monitoring to its current build".into(),
            );
        }
        watch.touched = Instant::now();
        watch.monitor.audit_background().map_err(error)?;
        let scan = force
            || watch.dirty.swap(false, Ordering::AcqRel)
            || watch.scanned.elapsed() > Duration::from_secs(30)
            || watch.monitor.report().status == "saving";
        if scan {
            let changed = { let mut paths=lock(&watch.dirty_paths)?; std::mem::take(&mut *paths) };
            watch.monitor.mark_changed(changed).map_err(error)?;
            let now = watch.started.elapsed().as_millis().min(u64::MAX as u128) as u64;
            let rehash = force || watch.resync.swap(false, Ordering::AcqRel);
            watch.monitor.scan(now, rehash).map_err(error)?;
            watch.scanned = Instant::now();
        }
        if watch.monitor.report().status!="saving" {
            let project=lock(&state.library)?.get(&watch.project).map_err(error)?;
            let Watch{integrity_cache,parser,monitor,integrity,..}=&mut *watch;
            *integrity=integrity_cache.scan(monitor.root(),monitor.baseline_hashes(),monitor.accepted_hashes(),64*1024*1024).map_err(error)?;
            parser.scan(&state,&project,monitor.root(),None,monitor.baseline_hashes(),monitor.accepted_hashes(),integrity,2)?;
        }
        watch.writer_context=runtime_workbench::source_editor_context(&state,&watch.project)?;
        watch.tool_associations=runtime_workbench::source_editor_associations(&state,&watch.project,watch.monitor.root())?;
        Ok(report(&watch_id, &watch))
    })
    .await
    .map_err(error)?
}
#[tauri::command]
pub(super) async fn working_tag_watch_stop(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    watch_id: String,
) -> Reply<()> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        get_watch(&state, &watch_id, &owner)?;
        lock(&state.working_tag_changes)?.watches.remove(&watch_id);
        Ok(())
    })
    .await
    .map_err(error)?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_notification_observes_an_actual_file_save() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.weapon");
        fs::write(&path, b"original").unwrap();
        let (_watch, dirty, _resync, _paths) = observe(dir.path()).unwrap();
        fs::write(path, b"saved-changed").unwrap();
        let deadline = Instant::now() + Duration::from_secs(4);
        while !dirty.load(Ordering::Acquire) && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(
            dirty.load(Ordering::Acquire),
            "native filesystem event was not observed"
        );
    }
    #[test]
    fn recovered_inventory_uses_only_validated_pinned_compiler_inputs() {
        let root = tempfile::tempdir().unwrap();let id=uuid::Uuid::new_v4().to_string();let job=root.path().join(&id);
        fs::create_dir_all(job.join("output")).unwrap();let output=job.join("output/fixture.map");
        fs::write(&output,b"Integrity fixture, not a native Halo cache").unwrap();
        let tags=Hashes::from([("test.weapon".into(),"a".repeat(64))]);let inventory=job.join("native-tag-input-hashes.json");
        let bytes=serde_json::to_vec(&tags).unwrap();fs::write(&inventory,&bytes).unwrap();
        let conversion=job.join("conversion-manifest.json");fs::write(&conversion,br#"{"schemaVersion":1,"sourcePreserved":true}"#).unwrap();
        let proof=serde_json::json!({"schemaVersion":1,"status":"passed","nativeFiles":1,"allInputTagBytesUnchanged":true,"inputManifestSha256":maps::hash_file(&inventory).unwrap()});
        let proof_path=job.join("native-tag-preservation.json");fs::write(&proof_path,serde_json::to_vec(&proof).unwrap()).unwrap();
        let mut receipt=serde_json::json!({"id":id,"timestamp":"fixture","status":"validated","target":"mcc-cea","output":output,"sha256":maps::hash_file(&output).unwrap(),"message":"fixture","projectFingerprint":"b".repeat(64)});
        let receipt_path=job.join("receipt.json");fs::write(&receipt_path,serde_json::to_vec(&receipt).unwrap()).unwrap();
        assert_eq!(baseline(&job).unwrap().unwrap(),tags);
        fs::write(&inventory,b"{}").unwrap();assert!(baseline(&job).is_err());fs::write(&inventory,&bytes).unwrap();
        for (field,value) in [("nativeFiles",serde_json::json!(2)),("status",serde_json::json!("failed")),("allInputTagBytesUnchanged",serde_json::json!(false))] {
            let mut invalid=proof.clone();invalid[field]=value;fs::write(&proof_path,serde_json::to_vec(&invalid).unwrap()).unwrap();assert!(baseline(&job).is_err());
        }
        fs::write(&proof_path,serde_json::to_vec(&proof).unwrap()).unwrap();
        receipt["status"]="failed".into();fs::write(&receipt_path,serde_json::to_vec(&receipt).unwrap()).unwrap();assert!(baseline(&job).is_err());
        receipt["status"]="validated".into();fs::write(&receipt_path,serde_json::to_vec(&receipt).unwrap()).unwrap();
        fs::write(&output,b"changed output").unwrap();assert!(baseline(&job).is_err());assert_eq!(fs::read(&output).unwrap(),b"changed output");
        fs::remove_file(conversion).unwrap();assert!(baseline(&job).unwrap().is_none());
    }
    #[test]
    fn ce_inventory_reuses_only_the_exact_completed_source_revision() {
        let root=tempfile::tempdir().unwrap();let id=uuid::Uuid::new_v4().to_string();let job=root.path().join(&id);
        fs::create_dir_all(job.join("output")).unwrap();let output=job.join("output/fixture.map");fs::write(&output,b"provenance unit fixture, not native cache acceptance").unwrap();
        let mut saved=Project::new("CE inventory fixture");
        saved.source=Some(project::Source{original_path:root.path().join("original.map"),preserved_path:root.path().join("original.map"),sha256:"c".repeat(64),cache_version:609,engine:"Halo Custom Edition".into(),scenario_path:"levels/test".into(),archive:None,resource_directory:None,resource_sha256:Default::default(),audio_resources:None});
        let snapshot=job.join("project.gsproject");fs::write(&snapshot,serde_json::to_vec(&saved).unwrap()).unwrap();
        let tags=Hashes::from([("test.weapon".into(),"a".repeat(64))]);let bytes=serde_json::to_vec(&tags).unwrap();let inventory=job.join("input-tags.json");fs::write(&inventory,&bytes).unwrap();
        let proof=serde_json::json!({"schemaVersion":1,"nativeTarget":"gbx-custom","sourcePreserved":true,"sourceSha256":"c".repeat(64),"compilerSha256":"d".repeat(64),"selectedEditableSource":true,"cacheVersion":609,"inputTagsSha256":maps::hash_file(&inventory).unwrap(),"selectedTagFiles":1});
        let proof_path=job.join("conversion-manifest.json");fs::write(&proof_path,serde_json::to_vec(&proof).unwrap()).unwrap();
        let record=BuildRecord{id:id.clone(),timestamp:"fixture".into(),status:"validated".into(),target:"gbx-custom".into(),output:Some(output.clone()),sha256:Some(maps::hash_file(&output).unwrap()),message:"fixture".into(),project_fingerprint:saved.fingerprint().unwrap()};
        let receipt=job.join("receipt.json");fs::write(&receipt,serde_json::to_vec(&record).unwrap()).unwrap();
        assert_eq!(baseline(&job).unwrap().unwrap(),tags);
        for(field,value)in[("sourceSha256",serde_json::json!("e".repeat(64))),("cacheVersion",serde_json::json!(13)),("selectedEditableSource",serde_json::json!(false)),("selectedTagFiles",serde_json::json!(2)),("inputTagsSha256",serde_json::json!("f".repeat(64)))] {
            let mut bad=proof.clone();bad[field]=value;fs::write(&proof_path,serde_json::to_vec(&bad).unwrap()).unwrap();assert!(baseline(&job).is_err(),"{field}");
        }
        fs::write(&proof_path,serde_json::to_vec(&proof).unwrap()).unwrap();
        fs::write(&inventory,b"{}").unwrap();assert!(baseline(&job).is_err());fs::write(&inventory,&bytes).unwrap();
        let original_snapshot=serde_json::to_vec(&saved).unwrap();
        saved.source.as_mut().unwrap().resource_directory=Some(root.path().join("other resources"));fs::write(&snapshot,serde_json::to_vec(&saved).unwrap()).unwrap();assert!(baseline(&job).is_err());fs::write(snapshot,original_snapshot).unwrap();
        fs::write(&output,b"changed previous-good output").unwrap();assert!(baseline(&job).is_err());fs::write(&output,b"provenance unit fixture, not native cache acceptance").unwrap();
        let mut failed=record;failed.status="failed".into();fs::write(receipt,serde_json::to_vec(&failed).unwrap()).unwrap();assert!(baseline(&job).is_err());
    }
    #[test]
    fn compiled_inventory_cannot_be_replaced_or_escape_its_job() {
        let dir = tempfile::tempdir().unwrap();
        assert!(baseline(dir.path()).unwrap().is_none());
        let tags = Hashes::from([("test.weapon".into(), "a".repeat(64))]);
        let bytes = serde_json::to_vec(&tags).unwrap();
        fs::write(dir.path().join("inventory.json"), &bytes).unwrap();
        let mut receipt = serde_json::json!({"schemaVersion":1,"jobId":"job","projectId":"map","projectFingerprint":"fingerprint","parentBuildId":"parent","parentOutputSha256":"a".repeat(64),"scenarioPath":"levels/test","scenarioType":1,"workspace":dir.path(),"tagsDirectory":dir.path(),"inputTagHashes":null,"finalTagHashes":{"relativePath":"inventory.json","sha256":maps::hash_file(&dir.path().join("inventory.json")).unwrap(),"fileCount":1},"toolIdentities":{},"status":"validated","build":null});
        let path = dir.path().join("working-tags-receipt.json");
        fs::write(&path, serde_json::to_vec(&receipt).unwrap()).unwrap();
        assert_eq!(baseline(dir.path()).unwrap().unwrap(), tags);
        fs::write(dir.path().join("inventory.json"), b"{}").unwrap();
        assert!(baseline(dir.path()).is_err());
        receipt["finalTagHashes"]["relativePath"] = "../inventory.json".into();
        fs::write(path, serde_json::to_vec(&receipt).unwrap()).unwrap();
        assert!(baseline(dir.path()).is_err());
    }
}
