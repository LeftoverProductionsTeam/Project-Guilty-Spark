//! Local storage accounting/cleanup. Source data, legacy jobs and accepted
//! releases never gain cache status from a pathname. No remote tool actions.
use super::*;
use sha2::Digest;
use spark_core::storage::{self, CleanupPlan, Limits, Overview};
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Folder {
    id: String,
    label: String,
    group: &'static str,
    path: PathBuf,
    measurement: Option<storage::Measurement>,
    policy: &'static str,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Report {
    managed: Overview,
    folders: Vec<Folder>,
    cleanup: CleanupPlan,
    note: &'static str,
}
fn store(state: &AppState) -> Reply<storage::Store> {
    storage::Store::for_output(&state.root.join("jobs").join("storage-inspection")).map_err(error)
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ModLocations {
    mod_directory: PathBuf,
    default_directory: PathBuf,
    runtime_export_directories: std::collections::BTreeMap<String, PathBuf>,
    exists: bool,
    projects_directory: PathBuf,
    projects_free_bytes: Option<u64>,
    mods_free_bytes: Option<u64>,
    note: &'static str,
}
// Missing built-in folders can use the known parent volume. Missing custom
// destinations must stay unavailable until the user reconnects them.
fn destination_free_bytes(path: &std::path::Path, use_parent_if_missing: bool) -> Option<u64> {
    core::reject_links(path).ok()?;
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_dir() => storage::free_bytes(path),
        Err(reason) if use_parent_if_missing && reason.kind() == std::io::ErrorKind::NotFound => {
            storage::free_bytes(path.parent()?)
        }
        _ => None,
    }
}

fn locations(state: &AppState) -> Reply<ModLocations> {
    let settings = lock(&state.settings)?;
    let default_directory = state.root.join("Mods");
    let mod_directory = settings.mod_directory.clone().unwrap_or_else(|| default_directory.clone());
    let using_default = settings.mod_directory.is_none();
    let runtime_export_directories = settings.runtime_export_directories.clone();
    drop(settings);
    let projects_directory = state.root.join("projects");
    let projects_free_bytes = destination_free_bytes(&projects_directory, true);
    let mods_free_bytes = destination_free_bytes(&mod_directory, using_default);
    Ok(ModLocations {
        exists: mod_directory.is_dir(),
        mod_directory,
        default_directory,
        runtime_export_directories,
        projects_directory,
        projects_free_bytes,
        mods_free_bytes,
        note: "These are optional destinations for your mods and exports. Connecting a folder does not copy installed maps. Native builds remain in their validated job until you deliberately export them.",
    })
}
const MAP_EXPORT_RUNTIMES: [runtime::RuntimeId; 4] = [
    runtime::RuntimeId::MccSteam,
    runtime::RuntimeId::HaloCustomEdition,
    runtime::RuntimeId::OpenCe,
    runtime::RuntimeId::ChupathingyCe,
];
fn export_runtime_key(runtime: runtime::RuntimeId) -> Reply<String> {
    if !MAP_EXPORT_RUNTIMES.contains(&runtime) {
        return Err("Choose MCC, Custom Edition, OpenCE or Chupathingy for a runtime export folder".into());
    }
    serde_json::to_value(runtime).map_err(error)?.as_str().map(str::to_owned)
        .ok_or("Runtime identifier could not be saved".into())
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CreditedMapExport {
    #[serde(flatten)]
    map: build::MapExport,
    credits: PathBuf,
    mode_metadata: PathBuf,
    gameplay_mode: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    forerunner_check: Option<Reply<()>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    share_zip: Option<PathBuf>,
}

fn append_provenance(lines: &mut Vec<String>, provenance: &core::project::Provenance) {
    let label = |title: &str, value: &str| format!("{title}: {}", if value.trim().is_empty() { "Not recorded" } else { value.trim() });
    lines.push(label("Creator", &provenance.creator));
    if !provenance.community.trim().is_empty() {
        lines.push(label("Community", &provenance.community));
    }
    if let Some(year) = provenance.release_year {
        lines.push(format!("Release year: {year}"));
    }
    let source = reqwest::Url::parse(provenance.source_url.trim()).ok().filter(|url| {
        matches!(url.scheme(), "http" | "https") && url.username().is_empty() && url.password().is_none()
    });
    lines.push(label("Source", source.as_ref().map_or("", reqwest::Url::as_str)));
    lines.push(label("Recorded permissions", &provenance.permissions));
}

fn complete_credits(state: &AppState, mut credit_text: String, source_packages: Vec<core::project::Source>, output: &std::path::Path) -> Reply<String> {
    let mut seen = std::collections::BTreeSet::new();
    for source in &source_packages {
        let Some(origin) = &source.archive else { continue; };
        if !seen.insert((&origin.sha256, &origin.entry_path)) { continue; }
        let inherited = preserved_package_credits(state, source).map_err(|reason| {
            format!("Map {}. Source package credits could not be verified: {reason}", output.display())
        })?;
        if let Some(inherited) = inherited {
            const HEADING: &str = "\nAttribution from the preserved source ZIP\n";
            if credit_text.len().saturating_add(HEADING.len()).saturating_add(inherited.len()) > archive::SHARED_MAP_CREDITS_LIMIT {
                return Err(format!("Map {}. Combined attribution exceeds the Share ZIP credit limit.", output.display()));
            }
            credit_text.push_str(HEADING);
            credit_text.push_str(&inherited);
        }
    }
    Ok(credit_text)
}

fn map_export_credits(library: &Library, project: &Project, output: &std::path::Path, sha: &str) -> (String, Vec<core::project::Source>) {
    let mut packages = Vec::new();
    let mut lines = vec![
        format!("Credits for {}", output.file_name().unwrap_or_default().to_string_lossy()),
        format!("Map SHA-256: {}", sha),
        "Use the original authors’ terms when sharing. Credit and local export do not grant redistribution rights.".into(),
        String::new(),
        format!("Project: {}", project.title),
    ];
    append_provenance(&mut lines, &project.provenance);
    if let Some(source) = &project.source {
        lines.push(format!("Source map SHA-256: {}", source.sha256));
        if source.archive.is_some() { packages.push(source.clone()); }
    }
    let mut donors = std::collections::BTreeMap::<_, Vec<_>>::new();
    for asset in &project.native_asset_imports {
        donors.entry((&asset.source_project_id, &asset.source_sha256)).or_default().push(asset);
    }
    for ((source_id, sha256), assets) in donors {
        lines.push(String::new());
        lines.push(format!("Imported source SHA-256: {sha256}"));
        match library.get(source_id).ok().filter(|donor| donor.source.as_ref().is_some_and(|source| source.sha256 == *sha256)) {
            Some(donor) => {
                append_provenance(&mut lines, &donor.provenance);
                if let Some(source) = donor.source.filter(|source| source.archive.is_some()) {
                    packages.push(source);
                }
            }
            None => lines.push("Creator and permissions: No matching source record available".into()),
        }
        for asset in assets {
            lines.push(format!("Tag: {}.{}", asset.tag_path, asset.tag_class));
        }
    }
    if !project.assets.is_empty() {
        lines.push(String::new());
        lines.push("Project assets (see the project’s recorded permissions and the original asset notices)".into());
        for asset in &project.assets {
            lines.push(format!("{} — SHA-256 {}", asset.name, asset.sha256));
        }
    }
    lines.push(String::new());
    (lines.join("\n"), packages)
}

fn preserved_package_credits(state: &AppState, source: &core::project::Source) -> Reply<Option<String>> {
    let Some(origin) = &source.archive else { return Ok(None); };
    let imported: archive::ImportedArchive = lock(&state.library)?
        .setting::<Option<archive::ImportedArchive>>(&format!("archive:{}", origin.sha256)).map_err(error)?
        .ok_or("The preserved ZIP record is unavailable")?;
    core::reject_links(&imported.preserved_path).map_err(error)?;
    let path = fs::canonicalize(&imported.preserved_path).map_err(error)?;
    let root = fs::canonicalize(state.root.join("archives")).map_err(error)?;
    if !path.starts_with(root) || imported.sha256 != origin.sha256
        || !imported.inventory.entries.iter().any(|entry| entry.name == origin.entry_path
            && entry.sha256.as_deref() == Some(source.sha256.as_str())) {
        return Err("The preserved ZIP does not match this map".into());
    }
    archive::shared_map_credits(&path, &origin.sha256, &origin.entry_path, &source.sha256).map_err(error)
}

#[tauri::command]
pub(super) async fn storage_read_package_credits(
    app: tauri::AppHandle, project_id: String, expected_sha256: String,
) -> Reply<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let source = lock(&state.library)?.get(&project_id).map_err(error)?
            .source.ok_or("Open the imported map first")?;
        if source.sha256 != expected_sha256 { return Err("The selected map changed after review".into()); }
        preserved_package_credits(&state, &source)
    }).await.map_err(error)?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MapExportOptions {
    forerunner_sha256: Option<String>,
    cache_version: u32,
    runtimes: Vec<runtime::RuntimeId>,
}

#[tauri::command]
pub(super) async fn storage_map_export_options(
    app: tauri::AppHandle, project_id: String, build_id: String,
) -> Reply<MapExportOptions> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let record = verified_build(&state, &project, &build_id)?;
        let header = maps::inspect_header(record.output.as_ref().ok_or("Map output is missing")?).map_err(error)?;
        let runtimes = MAP_EXPORT_RUNTIMES.into_iter().filter(|&id|
            !header.extended && runtime::supports_map_version(id, header.version)
        ).collect();
        let forerunner_sha256 = runtime_registration(&state, runtime::RuntimeId::OpenCe).ok()
            .and_then(|reg| reg.reviewed_companion)
            .filter(|review| review.capabilities.process_entrypoints.iter().any(|p| p == "--spark-check-map"))
            .map(|review| review.executable_sha256);
        Ok(MapExportOptions { cache_version: header.version, runtimes, forerunner_sha256 })
    }).await.map_err(error)?
}

// Only the export writer supplies the native path. Recheck the saved review
// and current registration before asking that exact build about the new pair.
fn check_exported_pair(state: &AppState, expected: &str, map: &build::MapExport,
    mode: &str, scenario_type: u16) -> Reply<()> {
    let reg = runtime_registration(state, runtime::RuntimeId::OpenCe)?;
    let review = reg.reviewed_companion.as_ref()
        .ok_or("Review the Forerunner profile in Games & tools before checking exports.")?;
    if review.executable_sha256 != expected || !review.capabilities.process_entrypoints.iter().any(|p| p == "--spark-check-map") {
        return Err("Forerunner changed or lacks map checks. Review it again and reopen Export map or share.".into());
    }
    runtime_connections::verify_companion_review(&reg.executable, review)?;
    let file = map.output.to_str().ok_or("Forerunner needs a Unicode export path.")?;
    let bytes = runtime_connections::companion_query(&reg.executable, &["--spark-check-map", file])?;
    let accepted: serde_json::Value = serde_json::from_slice(&bytes)
        .map_err(|_| "Forerunner returned an unreadable map check. Check the registered version.")?;
    if accepted["mode"] != mode || accepted["cacheVersion"] != map.cache_version ||
        accepted["scenarioType"] != scenario_type || maps::hash_file(&reg.executable).map_err(error)? != expected {
        return Err("Forerunner's result does not match the exported mode, cache or reviewed build. Review the profile and export again.".into());
    }
    Ok(())
}

fn checked_export_directory(state: &AppState, key: String) -> Reply<PathBuf> {
    let settings = lock(&state.settings)?.clone();
    let default = state.root.join("Mods");
    let base = settings.runtime_export_directories.get(&key).cloned()
        .or(settings.mod_directory.clone()).unwrap_or_else(|| default.clone());
    if !base.is_absolute() { return Err("Choose an absolute export folder in Storage.".into()); }
    core::reject_links(&base).map_err(error)?;
    let mut protected: Vec<PathBuf> = ["projects", "jobs", "tag-exchanges", "archives", "storage-v1"]
        .into_iter().map(|name| state.root.join(name)).collect();
    let installation = lock(&state.installation)?.clone();
    protected.extend([installation.mcc_path, installation.editing_tools].into_iter().flatten());
    protected.extend(runtime_connections::discover(state)?.into_iter().map(|item|item.root));
    let registrations: Vec<runtime::RuntimeRegistration> = lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
    for registration in registrations {
        protected.push(registration.root);
        protected.extend(registration.data_root);
    }
    protected.extend([settings.hek_directory, settings.hek_tags_directory, settings.invader_directory].into_iter().flatten());
    for root in protected.into_iter().filter(|p|p.exists()) {
        core::reject_links(&root).map_err(error)?;
        let root = fs::canonicalize(root).map_err(error)?;
        // Selecting an ancestor is safe: only a fresh UUID child is ever
        // created. Writing inside an installation/source tree is refused.
        let resolved = if base.exists() { fs::canonicalize(&base).map_err(error)? }
            else { fs::canonicalize(base.parent().ok_or("Export folder has no parent")?).map_err(error)?.join(base.file_name().ok_or("Export folder has no name")?) };
        if resolved.starts_with(root) { return Err("Choose a mod/export folder outside original Halo installations, source tags and managed project/build storage.".into()); }
    }
    if !base.is_dir() {
        if base!=default || settings.mod_directory.is_some() || settings.runtime_export_directories.contains_key(&key) {
            return Err("Your export folder is unavailable. Choose its new location in Storage.".into());
        }
        fs::create_dir(&base).map_err(error)?;
    }
    Ok(base)
}

#[tauri::command]
pub(super) async fn storage_export_draft(
    app: tauri::AppHandle, document: quickforge::QuickForgeDocument,
) -> Reply<PathBuf> {
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Write;
        let state = app.state::<AppState>();
        quickforge::validate_portable_document(&document).map_err(error)?;
        let base = checked_export_directory(&state, String::new())?;
        let bytes = serde_json::to_vec(&serde_json::json!({
            "kind": "guilty-spark-quickforge-draft", "document": document
        })).map_err(error)?;
        if bytes.len() > 32 * 1024 * 1024 {
            return Err("This draft exceeds the 32 MiB recovery limit. Save the project before leaving.".into());
        }
        let hash = core::hex_bytes(sha2::Sha256::digest(&bytes));
        let path = base.join(format!("sparklink-draft-{}.json", &hash[..24]));
        core::reject_links(&path).map_err(error)?;
        if path.exists() {
            if maps::hash_file(&path).map_err(error)? == hash { return Ok(path); }
            return Err("A different file occupies this draft location. Choose another export folder in Storage.".into());
        }
        let lease = store(&state)?.reserve(&path, None, bytes.len() as u64, storage::Category::Staging,
            "Export local SparkLink draft").map_err(error)?;
        let mut file = tempfile::NamedTempFile::new_in(&base).map_err(error)?;
        file.write_all(&bytes).map_err(error)?;
        file.as_file().sync_all().map_err(error)?;
        if maps::hash_file(file.path()).map_err(error)? != hash {
            return Err("Draft changed during export. Your map is unchanged.".into());
        }
        file.persist_noclobber(&path).map_err(error)?;
        lease.finish(true, Some(hash)).map_err(error)?;
        Ok(path)
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn storage_share_campaign(
    app: tauri::AppHandle, title: String, chapters: Vec<(String, String)>,
) -> Reply<PathBuf> {
    tauri::async_runtime::spawn_blocking(move || {
        if !(2..=64).contains(&chapters.len()) { return Err("Choose 2–64 campaign chapters.".into()); }
        let state = app.state::<AppState>();
        let base = checked_export_directory(&state, export_runtime_key(runtime::RuntimeId::OpenCe)?)?;
        let mut maps = Vec::new();
        let mut credits = Vec::new();
        for (id, sha) in chapters {
            let (path, header, project) = runtime_workbench::shared_map_source(&state, &id, &sha)?;
            if header.version != 13 || header.scenario_type != 0 { return Err("Choose MCC campaign maps only.".into()); }
            credits.push(if let Some(source) = &project.source {
                preserved_package_credits(&state, source)?
            } else {
                let (text, packages) = {
                    let library = lock(&state.library)?;
                    map_export_credits(&library, &project, &path, &sha)
                };
                Some(complete_credits(&state, text, packages, &path)?)
            });
            maps.push((header.name, path, sha));
        }
        archive::write_campaign_zip(&store(&state)?, &base, &title, &maps, &credits).map_err(error)
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn storage_export_map(
    app: tauri::AppHandle, project_id: String, build_id: String, runtime_id: runtime::RuntimeId, share: Option<bool>,
    check_forerunner_sha256: Option<String>,
) -> Reply<CreditedMapExport> {
    let key = export_runtime_key(runtime_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let record = verified_build(&state, &project, &build_id)?;
        let header = maps::inspect_header(record.output.as_ref().ok_or("Map output is missing")?).map_err(error)?;
        if header.extended || !runtime::supports_map_version(runtime_id, header.version) {
            return Err("This build has a different native cache format. Build a compatible conversion before exporting for this Halo.".into());
        }
        let base = checked_export_directory(&state, key)?;
        let result = build::export_map_copy_with_authoring(&store(&state)?, &project_id, &record, runtime_id,
            &base, project.megaworld_layout.as_ref(), &project.extraction_supply, &project.extraction_passenger_fares).map_err(error)?;
        // An edit in another window cannot make a completed export appear to
        // describe a newer revision. Its receipt retains the exact old hash.
        let (credit_text, source_packages) = {
            let library = lock(&state.library)?;
            let current = library.get(&project_id).map_err(error)?;
            if current.fingerprint().map_err(error)? != record.project_fingerprint
                || current.megaworld_layout != project.megaworld_layout
                || current.extraction_supply != project.extraction_supply
                || current.extraction_passenger_fares != project.extraction_passenger_fares {

                return Err(format!("The map changed during export. The verified earlier revision is retained at {}; rebuild before exporting the current edits.", result.output.display()));
            }
            map_export_credits(&library, &current, &result.output, &result.sha256)
        };
        let credit_text = complete_credits(&state, credit_text, source_packages, &result.output)?;
        let credits = build::write_map_export_credits(&result, &credit_text).map_err(|reason| {
            format!("Map exported to {}. Its credit file could not be saved: {reason}", result.output.display())
        })?;
        let mut atlas = None;
        let (mode_metadata, gameplay_mode) = build::write_map_export_mode_with_atlas_sources(&result, &project, |region| {
            if atlas.is_none() {
                atlas = Some(megaworld_native::cached(&state).map_err(spark_core::SparkError::Invalid)?);
            }
            megaworld_native::region_source(&state, atlas.as_ref().and_then(Option::as_ref), region)
                .map_err(spark_core::SparkError::Invalid)
        }).map_err(|reason| {
            format!("Map exported to {}. Mode metadata could not be saved: {reason}", result.output.display())
        })?;
        let share_zip = if share.unwrap_or(false) {
            Some(core::archive::write_share_zip(&store(&state)?, &result, &credits, &mode_metadata).map_err(error)?)
        } else { None };
        let forerunner_check = check_forerunner_sha256.as_deref().map(|sha|
            check_exported_pair(&state, sha, &result, gameplay_mode, header.scenario_type));
        Ok(CreditedMapExport { map: result, credits, mode_metadata, gameplay_mode, share_zip, forerunner_check })
    }).await.map_err(error)?
}
#[tauri::command]
pub(super) fn storage_mod_locations(state: State<AppState>) -> Reply<ModLocations> { locations(&state) }
#[tauri::command]
pub(super) async fn storage_choose_mod_location(
    app: tauri::AppHandle, runtime_id: Option<runtime::RuntimeId>, reset: bool,
) -> Reply<ModLocations> {
    let runtime_key = runtime_id.map(export_runtime_key).transpose()?;
    let selected = if reset { None } else {
        let choice = rfd::AsyncFileDialog::new().set_title(if runtime_key.is_some() {
            "Choose this Halo's mod export folder"
        } else { "Choose your Halo mods folder" }).pick_folder().await;
        let Some(choice) = choice else { return locations(&app.state::<AppState>()); };
        let path = choice.path().to_path_buf();
        if !path.is_absolute() || !path.is_dir() { return Err("Choose an existing folder for your mods".into()); }
        core::reject_links(&path).map_err(error)?;
        Some(fs::canonicalize(path).map_err(error)?)
    };
    let state = app.state::<AppState>();
    // Update only these preference fields, after the chooser closes. Another
    // window's newer tool/runtime/backup choices must not be overwritten.
    let _write = lock(&state.settings_write)?;
    let mut settings = lock(&state.settings)?.clone();
    if let Some(key) = runtime_key {
        if let Some(path) = selected { settings.runtime_export_directories.insert(key, path); }
        else { settings.runtime_export_directories.remove(&key); }
    } else { settings.mod_directory = selected; }
    lock(&state.library)?.set_setting("preferences", &settings).map_err(error)?;
    *lock(&state.settings)? = settings;
    locations(&state)
}
#[tauri::command]
pub(super) fn storage_open_mod_location(
    state: State<AppState>, runtime_id: Option<runtime::RuntimeId>,
) -> Reply<()> {
    let settings = lock(&state.settings)?.clone();
    let fallback = settings.mod_directory.clone().unwrap_or_else(|| state.root.join("Mods"));
    let path = if let Some(runtime) = runtime_id {
        settings.runtime_export_directories.get(&export_runtime_key(runtime)?).cloned().unwrap_or(fallback)
    } else { fallback };
    core::reject_links(&path).map_err(error)?;
    if !path.is_dir() {
        // Only the application-specific default may be created by this
        // deliberate Open action. Missing selected folders are never rebuilt.
        if path != state.root.join("Mods") || settings.mod_directory.is_some() {
            return Err("The selected mods folder is unavailable. Choose its new location in Storage.".into());
        }
        fs::create_dir(&path).map_err(error)?;
    }
    #[cfg(windows)] { steam::command("explorer.exe").arg(&path).spawn().map_err(error)?; }
    #[cfg(target_os = "macos")] { steam::command("open").arg(&path).spawn().map_err(error)?; }
    #[cfg(target_os = "linux")] { steam::command("xdg-open").arg(&path).spawn().map_err(error)?; }
    Ok(())
}
fn folders(state: &AppState, manager: &storage::Store) -> Reply<Vec<Folder>> {
    let mut candidates = vec![
        ("Projects & preserved originals", state.root.join("projects"), "Permanent source; never automatic cleanup"),
        ("Existing native jobs", state.root.join("jobs"), "Mixed accepted source, builds and temporary data; only explicitly owned ledger entries are eligible"),
        ("Recovered/imported tags", state.root.join("tag-exchanges"), "Recovered source dependencies; retained"),
        ("Imported archives", state.root.join("archives"), "Original archives; retained"),
    ];
    if let Some(tags) = lock(&state.settings)?.hek_tags_directory.clone() {
        candidates.push(("Shared SDK tags", tags, "Shared original input; retained"));
    }
    if let Some(root) = manager
        .root()
        .parent()
        .and_then(Path::parent)
        .filter(|root| root.join("Cargo.toml").is_file())
    {
        candidates.push((
            "Preserved source, recovery data & archives",
            root.join("preserved"),
            "Verified unique source, recovery records and previous-good data; never disposable cache",
        ));
        candidates.push((
            "Shared Rust compiler output",
            root.join("target"),
            "Compiler intermediates and accepted applications; no blanket deletion",
        ));
    }
    let mut listed: Vec<(String, PathBuf, &'static str, &'static str)> = candidates
        .into_iter()
        .map(|(label, path, policy)| (label.into(), path, policy, "spark"))
        .collect();
    let mod_locations = locations(state)?;
    listed.push(("Mods & exports".into(), mod_locations.mod_directory,
        "User mod/export destination; never disposable cache", "spark"));
    for (key, path) in mod_locations.runtime_export_directories {
        let label = serde_json::from_value::<runtime::RuntimeId>(serde_json::Value::String(key))
            .map(|runtime| format!("{} exports", runtime.name())).map_err(error)?;
        listed.push((label, path, "User-selected runtime exports; protected from cleanup", "spark"));
    }
    listed.extend(
        runtime_connections::storage_roots(state)?
            .into_iter()
            .map(|(path, label)| {
                (
                    label,
                    path,
                    "Installed/linked Halo files; protected from Spark cleanup",
                    "halo",
                )
            }),
    );
    let mut result: Vec<Folder> = vec![];
    for (label, path, policy, group) in listed {
        if !path.is_dir() || core::reject_links(&path).is_err() {
            continue;
        }
        let path = fs::canonicalize(path).map_err(error)?;
        if let Some(existing) = result.iter_mut().find(|folder| folder.path == path) {
            if !existing.label.contains(&label) {
                existing.label.push_str(" · ");
                existing.label.push_str(&label);
            }
            if group == "halo" {
                existing.group = group;
            }
            continue;
        }
        let id = core::hex_bytes(sha2::Sha256::digest(path.to_string_lossy().as_bytes()));
        result.push(Folder {
            id,
            label,
            group,
            path,
            policy,
            measurement: None,
        });
    }
    Ok(result)
}
fn measurement_guard() -> Reply<std::sync::MutexGuard<'static, ()>> {
    static MEASUREMENT: std::sync::OnceLock<Mutex<()>> = std::sync::OnceLock::new();
    MEASUREMENT
        .get_or_init(|| Mutex::new(()))
        .try_lock()
        .map_err(|_| "Another folder is being measured. Wait for it to finish.".into())
}
fn require_no_external_writers() -> Reply<()> {
    // A compiler/editor may outlive an interrupted Spark process. Recovery is
    // accounting only, but it must not certify a moving tree for later cleanup.
    #[cfg(windows)]
    {
        let output = core::steam::command("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", "@(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'tool' -or $_.ProcessName -eq 'Baboon' -or $_.ProcessName -like 'invader-*' }).Count"])
            .output().map_err(error)?;
        if !output.status.success() || String::from_utf8_lossy(&output.stdout).trim() != "0" {
            return Err("Close native compiler/editor processes before reviewing interrupted jobs or cleaning temporary native files".into());
        }
    }
    Ok(())
}
#[tauri::command]
pub(super) async fn storage_overview(app: tauri::AppHandle) -> Reply<Report> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let manager = store(&state)?;
        Ok(Report {
            managed: manager.overview().map_err(error)?,
            folders: folders(&state, &manager)?,
            cleanup: manager.cleanup_plan().map_err(error)?,
            note: "Open a folder for measured totals. Folder totals overlap managed entries; do not add them. Allocation counts file data, not filesystem/MFT overhead. Historical/source data is preserved. GPU memory is separate from disk budgets.",
        })
    }).await.map_err(error)?
}
#[tauri::command]
pub(super) async fn storage_measure_folder(
    app: tauri::AppHandle,
    folder_id: String,
) -> Reply<Folder> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = measurement_guard()?;
        let state = app.state::<AppState>();
        let manager = store(&state)?;
        let mut folder = folders(&state, &manager)?.into_iter().find(|folder| folder.id == folder_id)
            .ok_or("Choose a current folder from Storage & Cache; arbitrary paths cannot be inspected here")?;
        folder.measurement = Some(storage::measure(&folder.path).map_err(error)?);
        Ok(folder)
    }).await.map_err(error)?
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct HaloUsage {
    folders: Vec<Folder>,
    total: storage::Measurement,
    skipped_links: usize,
    measured_at: String,
}
#[tauri::command]
pub(super) async fn storage_measure_halos(app: tauri::AppHandle) -> Reply<HaloUsage> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = measurement_guard()?;
        let state = app.state::<AppState>();
        let manager = store(&state)?;
        let mut folders: Vec<_> = folders(&state, &manager)?
            .into_iter()
            .filter(|folder| folder.group == "halo")
            .collect();
        let measurement = storage::measure_folders(
            &folders
                .iter()
                .map(|folder| folder.path.clone())
                .collect::<Vec<_>>(),
        )
        .map_err(error)?;
        for folder in &mut folders {
            folder.measurement = measurement
                .folders
                .iter()
                .find(|(path, _)| *path == folder.path)
                .map(|(_, value)| value.clone());
        }
        Ok(HaloUsage {
            folders,
            total: measurement.total,
            skipped_links: measurement.skipped_links,
            measured_at: chrono::Utc::now().to_rfc3339(),
        })
    })
    .await
    .map_err(error)?
}
#[tauri::command]
pub(super) async fn storage_set_limits(app: tauri::AppHandle, limits: Limits) -> Reply<Overview> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let manager = store(&state)?;
        manager.set_limits(&limits).map_err(error)?;
        manager.overview().map_err(error)
    })
    .await
    .map_err(error)?
}
#[tauri::command]
pub(super) async fn storage_cleanup(
    app: tauri::AppHandle,
    plan: CleanupPlan,
    ids: Vec<String>,
    confirmed: bool,
) -> Reply<u64> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _source = native_operations_native::source_guard()?;
        native_operations_native::require_idle(&state)?;
        require_no_external_writers()?;
        let manager = store(&state)?;
        let actual = manager.cleanup_plan().map_err(error)?;
        if actual.token != plan.token {
            return Err("Storage changed after review. Inspect it again before cleanup.".into());
        }
        let settings = serde_json::to_value(lock(&state.settings)?.clone()).map_err(error)?;
        let library = lock(&state.library)?;
        let projects = library.list().map_err(error)?.into_iter().map(|entry| {
            serde_json::to_value(library.get(&entry.id).map_err(error)?).map_err(error)
        }).collect::<Reply<Vec<_>>>()?;
        for entry in actual.eligible.iter().filter(|e| ids.contains(&e.id)) {
            if storage::document_references_path(&settings, &entry.path)
                || library.settings_reference_path(&entry.path).map_err(error)?
                || projects.iter().any(|project| storage::document_references_path(project, &entry.path))
            {
                return Err("A saved project or tool/runtime setting still references this generated folder. Its data was retained.".into());
            }
        }
        // Hold the library lock through removal so this process cannot save a
        // new reference between the final review and the ownership checks.
        manager.cleanup(&plan, &ids, confirmed).map_err(error)
    }).await.map_err(error)?
}
#[tauri::command]
pub(super) async fn storage_recover_accounting(app: tauri::AppHandle) -> Reply<Overview> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _source = native_operations_native::source_guard()?;
        native_operations_native::require_idle(&state)?;
        require_no_external_writers()?;
        let manager = store(&state)?;
        manager.refresh_inactive().map_err(error)?;
        manager.overview().map_err(error)
    })
    .await
    .map_err(error)?
}
