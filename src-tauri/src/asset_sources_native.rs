//! Bounded map discovery and persistent search over native tag directories.
use super::*;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Candidate {
    id: String,
    name: String,
    location: String,
    cache_version: Option<u32>,
    engine: String,
    archive: bool,
    bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    project_id: Option<String>,
    #[serde(skip)]
    path: PathBuf,
    #[serde(skip)]
    modified: Option<std::time::SystemTime>,
}
#[derive(Default)]
pub(super) struct Catalog {
    rows: BTreeMap<String, Candidate>,
    indexed: BTreeMap<String, bool>,
    pending: Vec<String>,
    indexing: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Inventory {
    maps: Vec<Candidate>,
    notices: Vec<String>,
    elapsed_ms: u64,
}

impl Candidate {
    fn index_revision(&self) -> String {
        format!("2:{}:{:?}:{:?}", self.bytes, self.modified, self.cache_version)
    }

    fn same_file(&self, other: &Self) -> bool {
        self.path == other.path && self.bytes == other.bytes && self.modified == other.modified
            && self.cache_version == other.cache_version
    }
}
fn scan(roots: &[(PathBuf, String, usize)]) -> Inventory {
    let began = Instant::now();
    let mut result = Inventory {
        maps: vec![],
        notices: vec![],
        elapsed_ms: 0,
    };
    let mut seen = BTreeSet::new();
    let mut visited = 0usize;
    let mut entries = 0usize;
    'roots: for (root, label, depth) in roots {
        if !root.is_dir() {
            continue;
        }
        let mut pending = vec![(root.clone(), 0usize)];
        while let Some((folder, level)) = pending.pop() {
            if core::reject_links(&folder).is_err() {
                continue;
            }
            let Ok(canonical) = fs::canonicalize(&folder) else {
                continue;
            };
            if !seen.insert(canonical.to_string_lossy().to_ascii_lowercase()) {
                continue;
            }
            visited += 1;
            if visited > 2048
                || entries > 20000
                || result.maps.len() >= 1024
                || began.elapsed() > Duration::from_secs(12)
            {
                result.notices.push("Discovery reached its bounded scan limit. Link a more specific folder to see additional maps.".into());
                break 'roots;
            }
            let Ok(children) = fs::read_dir(&folder) else {
                continue;
            };
            for entry in children.flatten() {
                entries += 1;
                if entries > 20000 || result.maps.len() >= 1024 || began.elapsed() > Duration::from_secs(12) {
                    result.notices.push("Discovery reached its bounded scan limit. Link a more specific folder to see additional maps.".into());
                    break 'roots;
                }
                let Ok(kind) = entry.file_type() else { continue; };
                let path = entry.path();
                if kind.is_dir() {
                    if entry.file_name().to_string_lossy().eq_ignore_ascii_case("maps_quarantine") { continue; }
                    if level < *depth && pending.len() < 2048 && core::reject_links(&path).is_ok() {
                        pending.push((path, level + 1));
                    }
                    continue;
                }
                if !kind.is_file() { continue; }
                let ext = path
                    .extension()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_ascii_lowercase();
                if !["map", "yelo", "zip"].contains(&ext.as_str()) {
                    continue;
                }
                if core::reject_links(&path).is_err() { continue; }
                let Ok(meta) = entry.metadata() else { continue; };
                if meta.len() > 2 * 1024 * 1024 * 1024 { continue; }
                let archive = ext == "zip";
                let header = if archive {
                    None
                } else {
                    match maps::inspect_header(&path) {
                        Ok(h) if !h.name.is_empty() => Some(h),
                        _ => continue,
                    }
                };
                let Ok(canonical) = fs::canonicalize(&path) else {
                    continue;
                };
                let id = spark_core::hex_bytes(Sha256::digest(canonical.to_string_lossy().to_ascii_lowercase().as_bytes()));
                result.maps.push(Candidate {
                    id,
                    name: path
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned(),
                    location: label.clone(),
                    cache_version: header.as_ref().map(|h| h.version),
                    engine: header
                        .map(|h| h.engine)
                        .unwrap_or_else(|| "ZIP archive".into()),
                    archive,
                    bytes: meta.len(),
                    project_id: None,
                    path: canonical,
                    modified: meta.modified().ok(),
                });
            }
        }
    }
    result
        .maps
        .sort_by(|a, b| (&a.location, &a.name).cmp(&(&b.location, &b.name)));
    result.maps.dedup_by(|a, b| a.id == b.id);
    result.elapsed_ms = began.elapsed().as_millis() as u64;
    result
}
// Portable map folders are content sources only. Do not trust or register
// an executable just because it lives beside a readable map.
fn portable_map_roots(anchors: &[PathBuf]) -> Vec<(PathBuf, String, usize)> {
    let mut found = Vec::new();
    let mut visited = BTreeSet::new();
    for anchor in anchors {
        for parent in anchor.ancestors().take(8) {
            if parent.parent().is_none() || !visited.insert(parent) { continue; }
            if visited.len() > 256 || found.len() >= 64 { return found; }
            let folder = parent.join("Runtimes");
            if !folder.is_dir() || core::reject_links(&folder).is_err() { continue; }
            let Ok(entries) = fs::read_dir(folder) else { continue; };
            for entry in entries.take(128).flatten() {
                if !entry.file_type().is_ok_and(|kind| kind.is_dir()) { continue; }
                for sub in ["maps", "maps_ce", "maps_pc", "maps_md", "mcc_maps", "custom_maps", "data/maps", "halo1/maps"] {
                    let path = entry.path().join(sub);
                    if path.is_dir() && core::reject_links(&path).is_ok() {
                        found.push((path, format!("{} · {sub}",entry.file_name().to_string_lossy()), 3));
                        if found.len() == 64 { return found; }
                    }
                }
            }
        }
    }
    found
}

// Prefer explicit content directories before any broad installation scan.
// Companion builds can keep an independent data root and named map packs.
fn runtime_folders(root:&Path, runtime_id:runtime::RuntimeId, label:&str) -> Vec<(PathBuf,String,usize)> {
    let mut folders=runtime::map_directories(runtime_id).iter()
        .map(|(folder,_)|(*folder).to_owned()).collect::<BTreeSet<_>>();
    if root.parent().is_some() && core::reject_links(root).is_ok() {
        folders.extend(["maps","mcc_maps","custom_maps","data/maps","halo1/maps"].map(str::to_owned));
        if let Ok(entries)=fs::read_dir(root) {
            for entry in entries.take(512).flatten(){
                let name=entry.file_name().to_string_lossy().into_owned();
                if !name.eq_ignore_ascii_case("maps_quarantine") && name.to_ascii_lowercase().starts_with("maps_") && entry.file_type().is_ok_and(|ty|ty.is_dir()){
                    folders.insert(name);
                }
            }
        }
    }
    folders.into_iter().map(|name|(root.join(&name),format!("{label} · {name}"),3)).collect()
}

fn roots(state: &AppState) -> Reply<Vec<(PathBuf, String, usize)>> {
    let installation = lock(&state.installation)?.clone();
    let detected = runtime_connections::owned_map_roots(state)?;
    let library = lock(&state.library)?;
    let registrations: Vec<runtime::RuntimeRegistration> =
        library.setting("runtimeRegistrations").map_err(error)?;
    let linked: Vec<PathBuf> = library.setting("assetSourceFolders").map_err(error)?;
    drop(library);
    let mut roots = Vec::new();
    if let Some(mcc) = installation.mcc_path {
        roots.push((mcc.join("halo1/maps"), "MCC Halo 1".into(), 3));
    }
    let mut fallbacks = Vec::new();
    for registration in registrations {
        let data = registration.data_root.as_ref().unwrap_or(&registration.root);
        let version = if registration.reviewed_companion.is_some() { Some("Forerunner") } else { registration.version.as_deref() };
        let label = runtime_connections::map_source_label(registration.runtime_id, version);
        roots.extend(runtime_folders(data,registration.runtime_id,label));
        if data != &registration.root {
            roots.extend(runtime_folders(&registration.root,registration.runtime_id,label));
        }
        fallbacks.push((
            registration.data_root.unwrap_or(registration.root),
            label.into(),
            3,
        ));
    }
    roots.extend(detected.into_iter().map(|(path,label)|(path,label,3)));
    roots.push((state.root.join("inbox"), "Spark downloads".into(), 3));
    for folder in linked.into_iter().take(16) {
        roots.push((
            folder.clone(),
            format!(
                "Linked · {}",
                folder.file_name().unwrap_or_default().to_string_lossy()
            ),
            3,
        ));
    }
    let mut anchors: Vec<_> = roots.iter().map(|(path,_,_)|path.clone()).collect();
    let mut linked_parents = BTreeSet::new();
    if let Some(profile) = std::env::var_os("USERPROFILE") {
        fallbacks.push((
            PathBuf::from(profile).join("Downloads"),
            "Downloads".into(),
            3,
        ));
    }
    let library=lock(&state.library)?;
    for entry in library.list().map_err(error)? {
        if let Ok(project) = library.get(&entry.id) {
            if let Some(source) = project.source {
                if let Some(parent) = source.original_path.parent() {
                    linked_parents.insert(parent.to_path_buf());
                }
            }
        }
    }
    drop(library);
    // Portable installations next to Spark are common; never recursively scan the drive.
    for start in [
        std::env::current_dir().ok(),
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf)),
    ]
    .into_iter()
    .flatten()
    {
        anchors.push(start.clone());
        for parent in start.ancestors().take(8) {
            let ce = parent.join("Halo Custom Edition");
            if ce.join("haloce.exe").is_file() {
                roots.push((ce.join("maps"), "Halo Custom Edition".into(), 1));
            }
        }
    }
    anchors.extend(linked_parents.iter().cloned());
    roots.extend(portable_map_roots(&anchors));
    roots.extend(linked_parents.into_iter().map(|path|(path, "Linked map folder".into(), 0)));
    // Prioritize map folders over broader installation and download scans.
    roots.extend(fallbacks);
    Ok(roots)
}
fn discover(state: &AppState) -> Reply<Inventory> {
    let mut found = scan(&roots(state)?);
    let library = lock(&state.library)?;
    for entry in library.list().map_err(error)? {
        if entry.session_only || entry.sha256.is_none() { continue; }
        let Ok(project) = library.get(&entry.id) else { continue; };
        let Some(source) = project.source else { continue; };
        if core::reject_links(&source.preserved_path).is_err() { continue; }
        let Ok(meta) = fs::metadata(&source.preserved_path) else { continue; };
        if !meta.is_file() { continue; }
        found.maps.push(Candidate {
            id: format!("saved:{}", entry.id),
            name: entry.title,
            location: "Saved maps".into(),
            cache_version: entry.version,
            engine: entry.engine,
            archive: false,
            bytes: meta.len(),
            project_id: Some(entry.id),
            path: source.preserved_path,
            modified: meta.modified().ok(),
        });
    }
    Ok(found)
}

fn current_candidate(state: &AppState, source_id: &str) -> Reply<Candidate> {
    let candidate = lock(&state.asset_sources)?.rows.get(source_id).cloned()
        .ok_or("Refresh asset sources before opening this map")?;
    core::reject_links(&candidate.path).map_err(error)?;
    let meta = fs::metadata(&candidate.path).map_err(error)?;
    if meta.len() != candidate.bytes || meta.modified().ok() != candidate.modified {
        return Err("The discovered file changed. Refresh asset sources before using it.".into());
    }
    Ok(candidate)
}

fn index_candidate(state: &AppState, candidate: &Candidate) -> Reply<()> {
    if !candidate.same_file(&current_candidate(state, &candidate.id)?) {
        return Err("Asset source changed during indexing".into());
    }
    let revision = candidate.index_revision();
    if lock(&state.library)?.has_asset_source_index(&candidate.id, &revision).map_err(error)? {
        return Ok(());
    }
    let entries = maps::inspect_asset_index(&candidate.path).map_err(error)?;
    if !candidate.same_file(&current_candidate(state, &candidate.id)?) {
        return Err("Asset source changed during indexing".into());
    }
    lock(&state.library)?.save_asset_source_index(&candidate.id, &revision, &entries).map_err(error)
}

fn update_catalog(app: &tauri::AppHandle, state: &AppState, inventory: &Inventory) -> Reply<()> {
    let mut catalog = lock(&state.asset_sources)?;
    let rows: BTreeMap<_, _> = inventory.maps.iter().map(|row| (row.id.clone(), row.clone())).collect();
    let unchanged: BTreeSet<_> = rows.iter().filter_map(|(id, row)|
        catalog.rows.get(id).filter(|old| row.same_file(old)).map(|_| id.clone())).collect();
    catalog.indexed.retain(|id, ok| *ok && unchanged.contains(id));
    // Sort once per refresh, cheapest saved maps first. A refresh may
    // include the worker's in-flight row, so skip completed IDs on pop.
    let mut pending: Vec<_> = rows.values()
        .filter(|row| !row.archive && !catalog.indexed.contains_key(&row.id))
        .collect();
    pending.sort_unstable_by_key(|&row| std::cmp::Reverse((
        row.project_id.is_none(), row.bytes, &row.name, &row.id,
    )));
    catalog.pending = pending.into_iter().map(|row| row.id.clone()).collect();
    catalog.rows = rows;
    if catalog.indexing { return Ok(()); }
    catalog.indexing = true;
    drop(catalog);
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        loop {
            let candidate = {
                let Ok(mut catalog) = state.asset_sources.lock() else { return; };
                let Some(id) = catalog.pending.pop() else { catalog.indexing = false; return; };
                if catalog.indexed.contains_key(&id) { continue; }
                let Some(row) = catalog.rows.get(&id) else { continue; };
                row.clone()
            };
            let result = index_candidate(&state, &candidate).is_ok();
            let Ok(mut catalog) = state.asset_sources.lock() else { return; };
            if catalog.rows.get(&candidate.id).is_some_and(|row| row.same_file(&candidate)) {
                catalog.indexed.insert(candidate.id, result);
            }
        }
    });
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct IndexSearch {
    hits: Vec<maps::AssetIndexHit>,
    remaining: usize,
    unavailable: usize,
}

#[tauri::command]
pub(super) async fn search_asset_source_indexes(app: tauri::AppHandle, source_ids: Vec<String>, term: String, kind: String, offset: Option<u32>) -> Reply<IndexSearch> {
    if source_ids.len() > 5120 || term.len() > 240 ||
        !["all","tags","models","sounds","doors","scen","weap","vehi","eqip","bipd","ctrl","itmc"].contains(&kind.as_str()) && core::library::Library::asset_tag_classes(&kind).is_none() {
        return Err("Asset Library search exceeds its supported filters or bounds".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut result = IndexSearch { hits: vec![], remaining: 0, unavailable: 0 };
        let mut ready = Vec::new();
        {
            let catalog = lock(&state.asset_sources)?;
            let mut unique = BTreeSet::new();
            for id in source_ids {
                let Some(row) = catalog.rows.get(&id).filter(|row| !row.archive) else { continue; };
                if !unique.insert(id.clone()) { continue; }
                match catalog.indexed.get(&id) {
                    Some(true) => ready.push((id, row.index_revision())),
                    Some(false) => result.unavailable += 1,
                    None => result.remaining += 1,
                }
            }
        }
        let library = lock(&state.library)?;
        result.unavailable += library.missing_asset_indexes(&ready).map_err(error)?;
        result.hits = library.search_asset_source_indexes(&ready, &term.to_ascii_lowercase(), &kind, offset.unwrap_or_default()).map_err(error)?;
        Ok(result)
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn read_asset_source_index(app: tauri::AppHandle, source_id: String) -> Reply<Vec<maps::AssetIndexEntry>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let candidate = current_candidate(&state, &source_id)?;
        if candidate.archive { return Err("Open the archive to search its maps.".into()); }
        let entries = maps::inspect_asset_index(&candidate.path).map_err(error)?;
        current_candidate(&state, &source_id)?;
        Ok(entries)
    }).await.map_err(error)?
}

/// One installed copy per stock campaign, preferring recoverable embedded
/// Xbox audio. No drive-wide search, download, game launch or original writes.
pub(super) fn home_voice_sources(state:&AppState)->Reply<Vec<PathBuf>>{
    let mut rows=scan(&roots(state)?).maps;
    rows.retain(|row|!row.archive&&["a10.map","a30.map","a50.map","b30.map","b40.map","c10.map","c20.map","c40.map","d20.map","d40.map"].contains(&row.name.to_ascii_lowercase().as_str()));
    rows.sort_by_key(|row|(if row.cache_version==Some(5){0}else if row.cache_version==Some(13){2}else{1},row.name.clone(),row.id.clone()));
    let mut names=BTreeSet::new();
    Ok(rows.into_iter().filter(|row|names.insert(row.name.to_ascii_lowercase())).map(|row|row.path).collect())
}
#[tauri::command]
pub(super) async fn discover_asset_sources(app: tauri::AppHandle) -> Reply<Inventory> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        state.startup.wait()?;
        let found = discover(&state)?;
        update_catalog(&app, &state, &found)?;
        Ok(found)
    })
    .await
    .map_err(error)?
}
#[tauri::command]
pub(super) async fn link_asset_source_folder(app: tauri::AppHandle) -> Reply<Option<Inventory>> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(folder) = rfd::FileDialog::new()
            .set_title("Link a Halo maps or downloads folder")
            .pick_folder()
        else {
            return Ok(None);
        };
        core::reject_links(&folder).map_err(error)?;
        let state = app.state::<AppState>();
        {
            let library = lock(&state.library)?;
            let mut linked: Vec<PathBuf> = library.setting("assetSourceFolders").map_err(error)?;
            if !linked.contains(&folder) {
                if linked.len() >= 16 {
                    return Err("The linked folder limit is 16".into());
                }
                linked.push(folder);
            }
            library
                .set_setting("assetSourceFolders", &linked)
                .map_err(error)?;
        }
        let found = discover(&state)?;
        update_catalog(&app, &state, &found)?;
        Ok(Some(found))
    })
    .await
    .map_err(error)?
}
#[tauri::command]
pub(super) async fn open_asset_source(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    source_id: String,
    prepare_preview_resources: Option<bool>,
    preview_only: Option<bool>,
) -> Reply<Vec<OpenProject>> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let candidate = current_candidate(&state, &source_id)?;
        if let Some(id) = candidate.project_id {
            let project = lock(&state.library)?.get(&id).map_err(error)?;
            let inspection = inspect(&state, &project)?;
            return Ok(vec![OpenProject { project, inspection: Some(inspection) }]);
        }
        if candidate.archive {
            if preview_only==Some(true){return Err("Choose and import an archive before previewing its maps; background previews never extract archives".into());}
            return import_file(&state, &candidate.path);
        }
        // Home can overlap independent pack hashing with source inspection/copy.
        // This is opt-in and only binds a NEW source, never an existing map's
        // selected resources. Every later pixel read still validates its pins.
        let preview = if prepare_preview_resources == Some(true) && candidate.cache_version == Some(13) {
            maps::inspect_header(&candidate.path).ok().filter(|h| h.version == 13)
                .zip(lock(&state.installation)?.mcc_path.clone())
                .map(|(header, root)| (header.name, root.join("halo1/prebuild/paks")))
        } else { None };
        let (imported, prepared) = std::thread::scope(|scope| {
            let worker = preview.map(|(name, directory)| scope.spawn(move || {
                core::mcc_textures::pin(&directory, &name).map(|pins| (name, directory, pins))
            }));
            let imported = (|| -> Reply<_> {
                let library = lock(&state.library)?;
                let existing = library.list().map_err(error)?;
                // Adjacent original resources keep their normal precedence.
                let (project, inspection) = if preview_only==Some(true){library.preview_map(&candidate.path,candidate.path.parent())}else{library.import_asset_source(&candidate.path, candidate.path.parent())}.map_err(error)?;
                let fresh = !existing.iter().any(|row| row.id == project.id);
                Ok((project, inspection, fresh))
            })();
            let prepared = worker.and_then(|thread| thread.join().ok()).and_then(Result::ok);
            (imported, prepared)
        });
        let (mut project, inspection, fresh) = imported?;
        if let Some((_, directory, hashes)) = prepared.filter(|(name, _, _)|
            fresh && inspection.header.version == 13 && *name == inspection.header.name) {
            if core::bitmap_preview::mcc_uses_external_bitmaps(
                &project.source.as_ref().ok_or("Missing imported source")?.preserved_path,
                &inspection.sha256, &inspection).map_err(error)? {
                let library = lock(&state.library)?;
                let mut latest = library.get(&project.id).map_err(error)?;
                // Retain current edits; a new resource/source choice wins.
                if preview_binding_unchanged(&project, &latest, &inspection.sha256)
                    && check_document_owner(&state, &project.id, &owner).is_ok() {
                    let source = latest.source.as_mut().ok_or("Missing imported source")?;
                    source.resource_directory = Some(directory);
                    source.resource_sha256 = hashes;
                    library.save(&latest, None).map_err(error)?;
                }
                project = latest;
            }
        }
        let inspection = Arc::new(inspection);
        lock(&state.inspections)?.insert(project.id.clone(), Arc::clone(&inspection));
        Ok(vec![OpenProject {
            project,
            inspection: Some(inspection),
        }])
    })
    .await
    .map_err(error)?
}
fn preview_binding_unchanged(imported: &Project, latest: &Project, sha256: &str) -> bool {
    imported.id == latest.id && imported.source.as_ref().zip(latest.source.as_ref()).is_some_and(|(old, new)|
        old.cache_version == 13 && new.cache_version == 13 && old.sha256 == sha256 && new.sha256 == sha256
        && old.preserved_path == new.preserved_path && old.resource_directory == new.resource_directory
        && old.resource_sha256 == new.resource_sha256)
}
#[tauri::command]
pub(super) async fn read_local_texture_preview(path: PathBuf) -> Reply<tauri::ipc::Response> {
    tauri::async_runtime::spawn_blocking(move || {
        core::library::validate_local_input_path(&path).map_err(error)?;
        core::reject_links(&path).map_err(error)?;
        let extension = path.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
        if !matches!(extension.as_str(), "dds" | "png" | "jpg" | "jpeg" | "webp") {
            return Err("Choose a DDS, PNG, JPEG or WebP image.".into());
        }
        const LIMIT: u64 = 96 * 1024 * 1024;
        let meta = fs::metadata(&path).map_err(error)?;
        if !meta.is_file() || meta.len() == 0 || meta.len() > LIMIT {
            return Err("Image size exceeds the local preview limit.".into());
        }
        let mut bytes = Vec::new();
        fs::File::open(&path).map_err(error)?.take(LIMIT + 1).read_to_end(&mut bytes).map_err(error)?;
        let valid = match extension.as_str() {
            "dds" => bytes.starts_with(b"DDS "),
            "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
            "jpg" | "jpeg" => bytes.starts_with(b"\xff\xd8\xff"),
            "webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
            _ => false,
        };
        if !valid || bytes.len() as u64 > LIMIT {
            return Err("The file is not a supported image or exceeded the preview limit.".into());
        }
        Ok(tauri::ipc::Response::new(bytes))
    }).await.map_err(error)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn connected_map_packs_include_nested_content_without_browsing_unrelated_folders() {
        let root=tempfile::tempdir().unwrap();
        for folder in ["maps_ce","maps_custom","mcc_maps","maps_quarantine","unrelated"] {
            let dir=root.path().join(folder).join("package/maps");
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join("fixture.zip"),b"index only").unwrap();
        }
        let found=scan(&runtime_folders(root.path(),runtime::RuntimeId::ChupathingyCe,"Companion"));
        assert_eq!(found.maps.len(),3);
        assert!(found.maps.iter().all(|m|m.location.starts_with("Companion · ")));
    }
    #[test]
    fn automatic_preview_binding_preserves_newer_resource_choices_and_map_edits() {
        let mut imported = Project::new("original");
        imported.source = Some(core::project::Source {
            original_path: "original.map".into(), preserved_path: "owned/source.map".into(),
            sha256: "a".repeat(64), cache_version: 13, engine: "MCC".into(),
            scenario_path: "levels/test/map".into(), archive: None, audio_resources: None,
            resource_directory: Some("original-resources".into()), resource_sha256: BTreeMap::new(),
        });
        let mut latest = imported.clone();
        latest.title = "newer user edit".into();
        assert!(preview_binding_unchanged(&imported, &latest, &"a".repeat(64)));
        assert_eq!(latest.title, "newer user edit");
        latest.source.as_mut().unwrap().resource_directory = Some("chosen-resources".into());
        assert!(!preview_binding_unchanged(&imported, &latest, &"a".repeat(64)));
        latest = imported.clone();
        latest.source.as_mut().unwrap().resource_sha256.insert("bitmaps.map".into(), "b".repeat(64));
        assert!(!preview_binding_unchanged(&imported, &latest, &"a".repeat(64)));
        latest = imported.clone();
        latest.source.as_mut().unwrap().preserved_path = "different/source.map".into();
        assert!(!preview_binding_unchanged(&imported, &latest, &"a".repeat(64)));
        assert!(!preview_binding_unchanged(&imported, &imported, &"b".repeat(64)));
    }
    #[test]
    fn discovery_is_header_only_bounded_and_excludes_shared_resources_and_executables() {
        let folder = tempfile::tempdir().unwrap();
        fs::write(folder.path().join("setup.exe"), b"MZ").unwrap();
        fs::write(folder.path().join("broken.map"), b"not a cache").unwrap();
        fs::write(folder.path().join("mod.zip"), b"not opened until selected").unwrap();
        let found = scan(&[(folder.path().to_path_buf(), "Selected".into(), 0)]);
        assert_eq!(found.maps.len(), 1);
        assert!(found.maps[0].archive);
        assert_eq!(found.maps[0].location, "Selected");
    }
}

pub(super) fn default_material_map(
    state: &AppState,
    runtime: runtime::RuntimeId,
) -> Reply<PathBuf> {
    if !matches!(runtime,runtime::RuntimeId::MccSteam|runtime::RuntimeId::HaloCustomEdition|runtime::RuntimeId::HaloPc){
        return Err("Default native source materials need a compatible MCC, CE or PC source map. Link the matching runtime's map folder.".into());
    }
    default_material_map_for(state,&[runtime]).map(|(_,path)|path)
}
/// One bounded catalogue scan for a source-derived preview order. The chosen
/// ID is returned with the actual map, rather than copied from a UI preference.
pub(super) fn default_material_map_for(state:&AppState,runtimes:&[runtime::RuntimeId])->Reply<(runtime::RuntimeId,PathBuf)> {
    if runtimes.is_empty()||runtimes.len()>4{return Err("No compatible native material source was requested".into());}
    let found = scan(&roots(state)?);
    for runtime in runtimes {
        let version=match runtime {runtime::RuntimeId::MccSteam=>13,runtime::RuntimeId::HaloCustomEdition=>609,runtime::RuntimeId::HaloPc=>7,
            runtime::RuntimeId::ChupathingyCe|runtime::RuntimeId::OpenCe|runtime::RuntimeId::HaloXbox=>5,_=>continue};
        if let Some(candidate)=found.maps.iter().find(|c|c.cache_version==Some(version)&&c.name.eq_ignore_ascii_case("bloodgulch.map")) {
            return Ok((*runtime,candidate.path.clone()));
        }
    }
    Err("Link an owned matching Blood Gulch map to supply its exact grass and metal shaders".into())
}

// No caller-supplied filesystem paths. Scan only on explicit shelf demand.
#[tauri::command]
pub(super) async fn editing_kit_assets(app:tauri::AppHandle, project_id:Option<String>) -> Reply<Vec<(String,tag_exchange::KitListing)>> {
    static SCAN: std::sync::Mutex<()> = std::sync::Mutex::new(());
    tauri::async_runtime::spawn_blocking(move || {
        let _scan=SCAN.try_lock().map_err(|_|"Another window is reading the editing kit. Try again shortly.")?;
        let state=app.state::<AppState>();
        let settings=lock(&state.settings)?.clone();
        // Resolve project overrides from the library. The webview never supplies a scan path.
        let mut roots=Vec::new();
        if let Some(id)=project_id {
            let project=lock(&state.library)?.get(&id).map_err(error)?;
            if let Some(target)=project.build_targets.iter().find(|target|
                Some(&target.id)==project.active_build_target.as_ref()) {
                if let Some(tags)=target.tags_directory.clone().or_else(||
                    target.hek_directory.as_ref().map(|kit|kit.join("tags"))) {
                    roots.push(tags);
                }
            }
        }
        if let Some(tags)=settings.hek_tags_directory.or_else(||settings.hek_directory.map(|p|p.join("tags"))) {
            roots.push(tags);
        }
        if let Some(root)=lock(&state.installation)?.editing_tools.as_ref(){
            let tags=root.join("tags");
            if tags.is_dir()&&!roots.contains(&tags){roots.push(tags);}
        }
        let mut lists=vec![];
        let mut scanned=BTreeSet::new();
        for root in roots {
            let name=root.display().to_string();
            let normalized=name.replace('\\',"/");
            let identity=normalized.trim_start_matches("//?/").trim_end_matches('/');
            if !scanned.insert(if cfg!(windows){identity.to_lowercase()}else{identity.to_owned()}){continue;}
            let listing=tag_exchange::list_kit_tags(&root).unwrap_or_else(|_|tag_exchange::KitListing{skipped:1,..Default::default()});
            lists.push((name,listing));
        }
        Ok(lists)
    }).await.map_err(error)?
}

fn saved_kit_root(state: &AppState, project: &Project) -> Reply<PathBuf> {
    if let Some(target) = project.build_targets.iter()
        .find(|t| Some(&t.id) == project.active_build_target.as_ref()) {
        target.tags_directory.clone().or_else(|| target.hek_directory.as_ref().map(|dir| dir.join("tags")))
    } else {
        let settings = lock(&state.settings)?;
        settings.hek_tags_directory.clone().or_else(|| settings.hek_directory.as_ref().map(|dir| dir.join("tags")))
    }.ok_or_else(|| "Select a build tags folder and save the project.".into())
}

/// Resolve the vehicle from the saved campaign. No caller-supplied filesystem path.
#[tauri::command]
pub(super) async fn campaign_vehicle_seats(
    app: tauri::AppHandle, project_id: String, placement_id: String, expected_tag: String,
) -> Reply<(Vec<String>, Option<Vec<String>>)> {
    static READING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = READING.try_lock().map_err(|_| "Another seat check is running. Try again shortly.")?;
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let doc = project.quick_forge.as_ref()
            .filter(|d| d.game_mode == "campaign" && d.native.is_none())
            .ok_or("Save the editable campaign first.")?;
        let vehicle = doc.placements.iter()
            .find(|p| p.id == placement_id && p.tag_class == "vehi" && p.tag_path == expected_tag)
            .ok_or("Save this vehicle in the campaign before reading its seats.")?;
        let root = saved_kit_root(&state, &project)?;
        let tag = format!("{}.vehicle", vehicle.tag_path);
        let file = root.join(core::safe_relative(&tag).map_err(error)?);
        core::reject_links(&file).map_err(error)?;
        let metadata = fs::metadata(&file).map_err(|_| "Vehicle not found in the saved build tags. Check the kit or prepare the imported vehicle first.")?;
        if !metadata.is_file() || !(64..=64*1024*1024).contains(&metadata.len()) {
            return Err("Choose a vehicle tag between 64 bytes and 64 MiB.".into());
        }
        let listing = native_operations_native::fields(&state, &project, &root, &tag)?;
        let labels = core::native_operations::native_vehicle_seats(&listing).map_err(error)?;
        let drivers = core::native_operations::native_vehicle_pilot_seats(&listing).ok();
        Ok((labels, drivers))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn preview_kit_object_model(
    app: tauri::AppHandle, project_id: String, expected_root: String,
    tag_class: String, tag_path: String,
) -> Reply<core::render::KitModelPreview> {
    static PREVIEW: std::sync::Mutex<()> = std::sync::Mutex::new(());
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = PREVIEW.lock().map_err(error)?;
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let root = saved_kit_root(&state, &project)?;
        // Only the saved project or application settings can authorize the root.
        let identity = |path: &str| {
            let path = path.replace('\\', "/");
            let path = path.trim_start_matches("//?/").trim_end_matches('/');
            if cfg!(windows) { path.to_lowercase() } else { path.to_owned() }
        };
        if identity(&root.to_string_lossy()) != identity(&expected_root) {
            return Err("Save the build tags folder and reload this project to preview its models.".into());
        }
        core::render::preview_kit_object_model(&root, &tag_class, &tag_path).map_err(error)
    }).await.map_err(error)?
}
