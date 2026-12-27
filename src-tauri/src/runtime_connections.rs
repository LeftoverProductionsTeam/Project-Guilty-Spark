//! Read-only, bounded detection of portable Halo client installations. Detection
//! does not register or launch them. Separate user actions register exact
//! executable identities and optionally query the advertised companion contract.
use super::*;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Detected {
    runtime_id: runtime::RuntimeId,
    pub(super) root: PathBuf,
    executable: PathBuf,
    data_root: PathBuf,
    executable_sha256: String,
    version: Option<String>,
    content_ready: bool,
    detail: String,
}

fn community_identity(hash: &str) -> Option<(runtime::RuntimeId, &'static str)> {
    // Exact binaries from the publisher-digest-verified releases recorded in
    // docs/fixtures/c41-installed-community-runtimes.json. Names alone never
    // identify halo.exe as OpenCE or Chupathingy.
    match hash {
        "788fb4095664b9417f64f9d40a5668e6d0775823407e9d5a7b517587536766a0" => Some((runtime::RuntimeId::OpenCe, "335")),
        // Publisher build343 ZIP SHA4804ccee… independently matched to this executable.
        "cd249f7ffd94c21b7f8bec1efc3e734753c48cf45d56d16f21a4ef53bcf07dd9" => Some((runtime::RuntimeId::OpenCe, "343")),
        // Owner-connected OpenH1 Windows build: data paths and packs only; VR is a separate Linux/OpenXR gate.
        "b9b69d43a6757961152cec070bfa3d59d96209d16f8018befd74c9896209b1ea" | "7aab23553625099ed156faa627d31c7bbc342e4b5d252a348f0d0ddf464ddb46" => Some((runtime::RuntimeId::OpenCe,"OpenH1-Windows")),
        "5c7368529b3ab0856f3987b1a03c62aa34c18e63ab833d35e385c8b61e2597e3" => Some((runtime::RuntimeId::OpenCe,"Faber-2.3.4")),
        // The owner-approved local Latest payload. Capability review remains separate.
        "eecbbd645b46986dc23b11383a2a8c54d5fc95efca74668a4fea83e4ca21a035" => Some((runtime::RuntimeId::OpenCe,"Forerunner")),
        "fa9997520ebb2d8406fbe31db7146e1354b75569da1172c6dbf7717b9ee2b86b" => Some((runtime::RuntimeId::ChupathingyCe, "0.9.0c")),
        "b2f8ea992ed4031461bc638f8af80c08ec8905c5f73c97c483e86f25273b18d4" => Some((runtime::RuntimeId::ChupathingyCe, "0.8.1d")),
        _ => None,
    }
}
fn forerunner_latest_root(root:&Path)->bool{
    let named=|name:Option<&std::ffi::OsStr>, expected:&str|name.is_some_and(|name|name.eq_ignore_ascii_case(expected));
    named(root.file_name(),"Latest") && root.parent().is_some_and(|parent|
        named(parent.file_name(),"Project Forerunner") || named(parent.file_name(),"Forerunner"))
}
fn candidate_names(root:&Path) -> &'static [&'static str] {
    if forerunner_latest_root(root) { &["forerunner.exe", "halo.exe", "chupathingy.exe"] }
    else { &["halo.exe", "chupathingy.exe"] }
}
fn community(root: &Path) -> Reply<Detected> {
    core::reject_links(root).map_err(error)?;
    let root = fs::canonicalize(root).map_err(error)?;
    // New Chupathingy packages keep halo.exe as a setup launcher. Identify
    // the actual engine independently; a familiar filename is never evidence.
    let (executable, hash, runtime_id, version, declared_forerunner) = candidate_names(&root).iter().copied().find_map(|name|{
        let (executable,hash,_)=dependency_install::pe_identity(&root.join(name)).ok()?;
        if let Some((runtime_id,version))=community_identity(&hash){
            return Some((executable,hash,runtime_id,version,false));
        }
        (matches!(name,"forerunner.exe"|"halo.exe") && forerunner_latest_root(&root) &&
            tool_ecosystem_native::declares_windows_product(&executable,"Forerunner"))
            .then_some((executable,hash,runtime::RuntimeId::OpenCe,"Forerunner",true))
    }).ok_or("Portable client is not a reviewed OpenCE/Chupathingy executable")?;
    let data_root = if root.join("data/maps").is_dir() { root.join("data") } else { root.clone() };
    core::reject_links(&data_root).map_err(error)?;
    let ui = data_root.join("maps/ui.map");
    let content_ready = core::reject_links(&ui).is_ok() && maps::inspect_header(&ui).is_ok_and(|header| header.version == 5);
    Ok(Detected { runtime_id, root, executable, data_root, executable_sha256: hash, version: Some(version.into()), content_ready,
        detail: if declared_forerunner && content_ready { "Forerunner Latest and its Xbox UI cache were detected. Connect to record the paths, then review this build in Runtime setup to enable companion features." } else if content_ready { "Reviewed client and Xbox UI cache found. Connection records paths only; game compatibility and live-link remain separate checks." } else { "Reviewed client found. Its original Xbox maps/ui.map is missing or incompatible; complete the owned-content setup first." }.into() })
}
/// Expand only known client folder names near explicitly linked/provenance roots.
/// No recursive drive crawl; an installed app need not share the games' cwd.
fn nearby_roots(anchors: impl IntoIterator<Item=PathBuf>) -> Vec<PathBuf> {
    let mut roots=Vec::new();let mut seen=std::collections::HashSet::new();
    for anchor in anchors {
        for parent in anchor.ancestors().take(6) {
            let names=["Halo Custom Edition","opencehalo-windows-release","chupathingyce-windows64-release","OpenCE","OpenCEFaber","OpenH1","OpenH1-Windows","ChupathingyCE","Chupathingy","Arena Evolved","ArenaEvolved"];
            let children=names.into_iter().map(|name|parent.join(name))
                .chain(names.into_iter().map(|name|parent.join("Runtimes").join(name)))
                .chain([parent.join("Project Forerunner/Latest"), parent.join("Forerunner/Latest")]);
            for candidate in std::iter::once(parent.to_path_buf()).chain(children) {
                if seen.insert(candidate.clone()) {roots.push(candidate);if roots.len()==256{return roots;}}
            }
        }
    }
    roots
}
pub(super) fn discover(state: &AppState) -> Reply<Vec<Detected>> {
    let mut found = Vec::new();
    if let Some(ce) = ce_setup::discover(state)? {
        let (executable, hash, _) = dependency_install::pe_identity(&ce.root.join("haloce.exe"))?;
        found.push(Detected { runtime_id: runtime::RuntimeId::HaloCustomEdition, executable, executable_sha256: hash,
            data_root: ce.root.clone(), root: ce.root.clone(), version: None, content_ready: ce_setup::require_startup(&ce.root).is_ok(),
            detail: "Custom Edition executable, native UI and resource indexes found. Connection does not launch the game or establish live-link.".into() });
    }
    let mut anchors:Vec<PathBuf>={
        let library=lock(&state.library)?;
        let linked:Vec<PathBuf>=library.setting("assetSourceFolders").map_err(error)?;
        let registered:Vec<runtime::RuntimeRegistration>=library.setting("runtimeRegistrations").map_err(error)?;
        let mut anchors:Vec<PathBuf>=linked.into_iter().take(16).chain(registered.into_iter().take(8).map(|item|item.root)).collect();
        for entry in library.list().map_err(error)?.into_iter().take(8) {
            if let Ok(project)=library.get(&entry.id) {if let Some(source)=project.source {if let Some(parent)=source.original_path.parent(){anchors.push(parent.to_path_buf());}}}
        }
        anchors
    };
    let local_anchors = [std::env::current_dir().ok(), std::env::current_exe().ok().and_then(|file| file.parent().map(Path::to_path_buf))];
    anchors.splice(0..0, local_anchors.into_iter().flatten());
    for root in nearby_roots(anchors) {
        if !found.iter().any(|item|item.runtime_id==runtime::RuntimeId::HaloCustomEdition)&&root.join("haloce.exe").is_file() {
            if let Ok(ce)=ce_setup::inspect_root(&root) {
                let (executable,hash,_)=dependency_install::pe_identity(&ce.root.join("haloce.exe"))?;
                found.push(Detected{runtime_id:runtime::RuntimeId::HaloCustomEdition,root:ce.root.clone(),data_root:ce.root.clone(),executable,executable_sha256:hash,version:None,content_ready:ce_setup::require_startup(&ce.root).is_ok(),detail:"Custom Edition found near a linked folder or preserved map source. Connection does not launch it or establish live-link.".into()});
            }
        }
        if candidate_names(&root).iter().any(|name|root.join(name).is_file()) {if let Ok(candidate)=community(&root) {
            if !found.iter().any(|old|old.runtime_id==candidate.runtime_id&&old.executable_sha256==candidate.executable_sha256){found.push(candidate);}
        }}
        if found.len()>=16 {break;}
    }
    Ok(found)
}
pub(super) fn map_source_label(id: runtime::RuntimeId, version: Option<&str>) -> &'static str {
    if id == runtime::RuntimeId::OpenCe {
        match version {
            Some("Forerunner") => return "Forerunner",
            Some(version) if version.starts_with("OpenH1-") => return "OpenH1",
            Some(version) if version.starts_with("Faber-") => return "Faber",
            _ => {}
        }
    }
    id.name()
}

pub(super) fn owned_map_roots(state:&AppState)->Reply<Vec<(PathBuf,String)>>{
    let mut roots=vec![];
    if let Some(mcc)=lock(&state.installation)?.mcc_path.clone(){roots.push((mcc.join("halo1/maps"),"MCC Halo 1".into()));}
    for item in discover(state)?{if item.content_ready{
        roots.extend(runtime::map_directories(item.runtime_id).iter().map(|(folder,_)|
            (item.data_root.join(folder),map_source_label(item.runtime_id,item.version.as_deref()).into())));
    }}
    Ok(roots)
}
/// Size reporting reuses connected/detected installations and linked content;
/// it never registers, launches or rewrites a runtime.
pub(super) fn storage_roots(state: &AppState) -> Reply<Vec<(PathBuf, String)>> {
    let mut roots = vec![];
    if let Some(root) = lock(&state.installation)?.mcc_path.clone() { roots.push((root, "MCC installation".into())); }
    let library = lock(&state.library)?;
    let registrations: Vec<runtime::RuntimeRegistration> = library.setting("runtimeRegistrations").map_err(error)?;
    let linked: Vec<PathBuf> = library.setting("assetSourceFolders").map_err(error)?;
    drop(library);
    for registration in registrations.into_iter().take(24) {
        roots.push((registration.root, registration.runtime_id.name().into()));
        if let Some(data) = registration.data_root { roots.push((data, format!("{} content", registration.runtime_id.name()))); }
    }
    for detected in discover(state)? {
        roots.push((detected.root, detected.runtime_id.name().into()));
        roots.push((detected.data_root, format!("{} content", detected.runtime_id.name())));
    }
    roots.extend(linked.into_iter().take(16).map(|path| {
        let name = format!("Linked Halo folder · {}", path.file_name().unwrap_or_default().to_string_lossy()); (path, name)
    }));
    if let Some(path) = lock(&state.settings)?.resource_directory.clone() { roots.push((path, "Connected Halo resources".into())); }
    Ok(roots)
}
/// Provenance uses original byte identity and installation roots, never the
/// selected hosting runtime. Missing/changed originals or ambiguous shared
/// roots leave provenance unknown; the preserved map remains inspectable.
fn canonical_local(path:&Path)->Option<PathBuf>{
    core::library::validate_local_input_path(path).ok()?;core::reject_links(path).ok()?;fs::canonicalize(path).ok()
}
fn original_in_maps(runtime_id:runtime::RuntimeId,root:&Path,original:&Path)->bool{
    runtime::map_directories(runtime_id).iter().any(|(folder,_)|
        canonical_local(&root.join(folder)).is_some_and(|maps|original.starts_with(maps)))
}
pub(super) fn source_installations(state:&AppState,source:&project::Source)->Reply<Vec<core::source_identity::RuntimeInstallation>>{
    let original=canonical_local(&source.original_path).filter(|path|path.is_file());
    let original=original.filter(|path|maps::hash_file(path).ok().as_deref()==Some(&source.sha256));
    let belongs=|runtime_id:runtime::RuntimeId,root:&Path| original.as_ref().is_some_and(|original|original_in_maps(runtime_id,root,original));
    let mut matches=vec![];
    if let Some(mcc)=lock(&state.installation)?.mcc_path.clone(){
        matches.push(core::source_identity::RuntimeInstallation{
            original_location:belongs(runtime::RuntimeId::MccSteam,&mcc),
            cache_family_matches:core::source_identity::runtime_family_matches(runtime::RuntimeId::MccSteam,source.cache_version),
            origin:core::source_identity::RuntimeOrigin{runtime_id:runtime::RuntimeId::MccSteam,root:mcc,executable_sha256:None}});
    }
    let registrations:Vec<runtime::RuntimeRegistration>=lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
    for registration in registrations.into_iter().take(24){
        if let Ok(installation)=runtime::inspect_registration(&registration){
            if installation.validation==runtime::TestStatus::Pass {
                if matches.iter().any(|entry|entry.origin.runtime_id==registration.runtime_id&&entry.origin.root==installation.root){continue;}
                matches.push(core::source_identity::RuntimeInstallation{
                    original_location:belongs(registration.runtime_id,&installation.data_root),
                    cache_family_matches:core::source_identity::runtime_family_matches(registration.runtime_id,source.cache_version),
                    origin:core::source_identity::RuntimeOrigin{runtime_id:registration.runtime_id,root:installation.root,executable_sha256:installation.executable_sha256}});
            }
        }
    }
    Ok(matches)
}
#[tauri::command]
pub(super) async fn discover_halo_connections(app: tauri::AppHandle) -> Reply<Vec<Detected>> {
    tauri::async_runtime::spawn_blocking(move || discover(&app.state::<AppState>())).await.map_err(error)?
}
#[tauri::command]
pub(super) async fn connect_detected_halo(app: tauri::AppHandle, runtime_id: runtime::RuntimeId, executable_sha256: String) -> Reply<Vec<runtime::RuntimeReport>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let selected = discover(&state)?.into_iter().find(|item| item.runtime_id == runtime_id && item.executable_sha256 == executable_sha256).ok_or("Detected runtime changed or is unavailable. Recheck connections before connecting.")?;
        if !selected.content_ready { return Err(selected.detail); }
        let registration = runtime::RuntimeRegistration {reviewed_companion:None, id: uuid::Uuid::new_v4().to_string(), runtime_id, root: selected.root,
            executable: selected.executable, data_root: Some(selected.data_root), version: selected.version, network_version: None };
        let checked = runtime::inspect_registration(&registration).map_err(error)?;
        if checked.executable_sha256.as_deref() != Some(executable_sha256.as_str()) { return Err("Runtime changed during connection; no registration was saved".into()); }
        let library = lock(&state.library)?;
        let mut registrations: Vec<runtime::RuntimeRegistration> = library.setting("runtimeRegistrations").map_err(error)?;
        // Connecting a detected candidate must not replace a user's custom root.
        if registrations.iter().any(|old| old.executable == registration.executable || old.runtime_id == runtime_id && runtime_id != runtime::RuntimeId::OpenCe) { return Err("This runtime already has a saved installation. Review it in runtime setup before changing it.".into()); }
        registrations.insert(0,registration);
        library.set_setting("runtimeRegistrations", &registrations).map_err(error)?;
        drop(library);
        let reports=runtime_reports(&state)?;
        let _=app.emit("spark:runtime-connections-changed",());
        Ok(reports)
    }).await.map_err(error)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn original_custom_map_membership_is_native_family_specific_and_not_a_sibling_prefix(){
        let root=tempfile::tempdir().unwrap();
        for folder in ["maps","custom_maps","maps_ce","maps_md","maps_pc","maps_other"]{
            fs::create_dir(root.path().join(folder)).unwrap();
            let file=root.path().join(folder).join("owned.map");fs::write(&file,b"path membership only").unwrap();
            let original=fs::canonicalize(file).unwrap();
            assert_eq!(original_in_maps(runtime::RuntimeId::OpenCe,root.path(),&original),matches!(folder,"maps"|"custom_maps"|"maps_ce"));
            assert_eq!(original_in_maps(runtime::RuntimeId::ChupathingyCe,root.path(),&original),folder!="maps_other");
            assert!(!original_in_maps(runtime::RuntimeId::MccSteam,root.path(),&original));
        }
        let other=tempfile::tempdir().unwrap();let file=other.path().join("outside.map");fs::write(&file,b"outside").unwrap();
        assert!(!original_in_maps(runtime::RuntimeId::OpenCe,root.path(),&fs::canonicalize(file).unwrap()));
    }
    #[test]
    fn linked_and_source_roots_discover_known_siblings_without_a_matching_process_directory(){
        let anchor=PathBuf::from("owned/maps/zombie/maps");let roots=nearby_roots([anchor.clone(),anchor]);
        for child in ["Halo Custom Edition","OpenCE","ChupathingyCE","opencehalo-windows-release","chupathingyce-windows64-release"] {assert!(roots.contains(&PathBuf::from("owned").join(child)));}
        for child in ["Halo Custom Edition","OpenCE","Chupathingy","OpenH1-Windows","OpenCEFaber"] {assert!(roots.contains(&PathBuf::from("owned/Runtimes").join(child)));}
        assert!(roots.contains(&PathBuf::from("owned/Project Forerunner/Latest")));
        assert!(forerunner_latest_root(Path::new("owned/PROJECT FORERUNNER/Latest")));
        assert!(!forerunner_latest_root(Path::new("owned/Project Forerunner/Previous")));
        assert!(!forerunner_latest_root(Path::new("owned/OpenCE/Latest")));
        assert_eq!(roots.iter().collect::<std::collections::HashSet<_>>().len(),roots.len());
        assert!(nearby_roots((0..100).map(|n|PathBuf::from(format!("owned-{n}/maps")))).len()<=256);
    }
    #[test]
    fn named_forerunner_prefers_current_release_and_still_requires_identity() {
        let dir=tempfile::tempdir().unwrap();
        let latest=dir.path().join("Project Forerunner/Latest");
        fs::create_dir_all(&latest).unwrap();
        assert_eq!(&candidate_names(&latest)[..2], &["forerunner.exe","halo.exe"]);
        assert!(!candidate_names(dir.path()).contains(&"forerunner.exe"));
        fs::write(latest.join("forerunner.exe"),b"MZnot a reviewed client").unwrap();
        assert!(community(&latest).is_err());
    }
    #[test]
    fn reviewed_community_flavors_retain_their_own_exact_identity() {
        assert_eq!(community_identity(core::runtime_packages::package("chupathingy").unwrap().executable_sha256),Some((runtime::RuntimeId::ChupathingyCe,"0.9.0c")));
        assert_eq!(community_identity("7aab23553625099ed156faa627d31c7bbc342e4b5d252a348f0d0ddf464ddb46"),Some((runtime::RuntimeId::OpenCe,"OpenH1-Windows")));
        assert_eq!(community_identity("5c7368529b3ab0856f3987b1a03c62aa34c18e63ab833d35e385c8b61e2597e3"),Some((runtime::RuntimeId::OpenCe,"Faber-2.3.4")));
        assert_eq!(community_identity("eecbbd645b46986dc23b11383a2a8c54d5fc95efca74668a4fea83e4ca21a035"),Some((runtime::RuntimeId::OpenCe,"Forerunner")));
    }
    #[test]
    fn unrelated_named_binaries_and_changed_identity_never_become_reviewed_clients() {
        assert!(community_identity(&"a".repeat(64)).is_none());
        let directory = tempfile::tempdir().unwrap();
        fs::write(directory.path().join("halo.exe"), b"MZnot a reviewed client").unwrap();
        let before = fs::read(directory.path().join("halo.exe")).unwrap();
        assert!(community(directory.path()).is_err());
        assert_eq!(before, fs::read(directory.path().join("halo.exe")).unwrap());
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 1);
    }
}

/// Reuse the connected CE source, or existing bounded discovery, without changing registrations.
pub(super) fn ce_resource_source(state:&AppState)->Reply<PathBuf>{
    let profiles:Vec<runtime::RuntimeRegistration>=lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
    if profiles.len()>24{return Err("Runtime profile limit exceeded".into());}
    if let Some(ce)=profiles.iter().find(|p|p.runtime_id==runtime::RuntimeId::HaloCustomEdition){
        return runtime::inspect_registration(ce).map(|i|i.data_root).map_err(error);
    }
    discover(state)?.into_iter().find(|p|p.runtime_id==runtime::RuntimeId::HaloCustomEdition&&p.content_ready).map(|p|p.data_root)
        .ok_or("Connect your owned Custom Edition installation in Games & tools. Xbox and MCC resources cannot substitute for its three CE banks.".into())
}

#[tauri::command]
pub(super) fn managed_runtime_packages()->Vec<core::runtime_packages::Package>{if core::runtime_packages::supported_host(){core::runtime_packages::catalog()}else{vec![]}}
fn engine_content_binding(state:&AppState,id:Option<&str>,dynamic:Option<&Path>)->Reply<(PathBuf,Option<String>,Option<PathBuf>)>{
 if let Some(id)=id{
  if dynamic.is_some(){return Err("Choose an existing content library or a Spark dynamic folder, not both.".into());}
  let profiles:Vec<runtime::RuntimeRegistration>=lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
  let profile=profiles.iter().find(|p|p.id==id).ok_or("Content library profile is no longer connected")?;
  let installed=runtime::inspect_registration(profile).map_err(error)?;
  if installed.validation!=runtime::TestStatus::Pass||runtime::registration_content_interface(&profile,installed.executable_sha256.as_deref().unwrap_or("")).map_err(error)?.is_none(){return Err("This engine has no verified shared-content interface. Keep MCC and stock CE in their native layouts.".into());}
  Ok((installed.data_root,installed.executable_sha256,None))
 }else{let plan=core::runtime_packages::dynamic_layout(dynamic.unwrap_or(&state.root.join("DynamicRuntime"))).map_err(error)?;Ok((plan.root.clone(),None,Some(plan.root)))}
}
#[tauri::command]
pub(super) async fn runtime_dynamic_layout(app:tauri::AppHandle,root:Option<PathBuf>)->Reply<core::runtime_packages::DynamicLayout>{
 tauri::async_runtime::spawn_blocking(move||core::runtime_packages::dynamic_layout(root.as_deref().unwrap_or(&app.state::<AppState>().root.join("DynamicRuntime"))).map_err(error)).await.map_err(error)?
}
#[tauri::command]
pub(super) async fn choose_dynamic_runtime_root()->Reply<Option<core::runtime_packages::DynamicLayout>>{
 let selected=rfd::AsyncFileDialog::new().set_title("Choose an empty folder or an existing Spark dynamic runtime").pick_folder().await;
 selected.map(|p|core::runtime_packages::dynamic_layout(p.path()).map_err(error)).transpose()
}
#[tauri::command]
pub(super) async fn prepare_runtime_engine_download(app:tauri::AppHandle,package_id:String,content_registration_id:Option<String>,dynamic_root:Option<PathBuf>)->Reply<map_download::DownloadStatus>{
 tauri::async_runtime::spawn_blocking(move||{
  let state=app.state::<AppState>();if !core::runtime_packages::supported_host(){return Err("Managed engine downloads are available only on Windows x64. Connect an existing native runtime on this platform.".into());}core::runtime_packages::package(&package_id).map_err(error)?;
  let(data_root,content_executable_sha256,dynamic_root)=engine_content_binding(&state,content_registration_id.as_deref(),dynamic_root.as_deref())?;
  state.map_downloads.prepare_engine(map_download::EngineBinding{dynamic_root,package_id,content_registration_id,data_root,content_executable_sha256}).map_err(error)
 }).await.map_err(error)?
}
#[tauri::command]
pub(super) async fn fetch_runtime_engine_download(app:tauri::AppHandle,id:String)->Reply<core::runtime_packages::Plan>{
 tauri::async_runtime::spawn_blocking(move||{
  let state=app.state::<AppState>();let binding=state.map_downloads.engine_binding(&id).map_err(error)?;
  let current=engine_content_binding(&state,binding.content_registration_id.as_deref(),binding.dynamic_root.as_deref())?;
  if current!=(binding.data_root,binding.content_executable_sha256,binding.dynamic_root){return Err("Shared content selection changed; recheck runtime setup.".into());}
  let receipt=state.map_downloads.download(&id,&state.root.join("Inbox/downloads")).map_err(error)?;
  core::runtime_packages::inspect(&receipt.path,&binding.package_id).map_err(error)
 }).await.map_err(error)?
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct EngineInstall {installed:core::runtime_packages::Installed,registration:runtime::RuntimeRegistration,content_ready:bool,player_mods_linked:bool}
#[tauri::command]
pub(super) async fn install_runtime_engine_download(app:tauri::AppHandle,id:String)->Reply<EngineInstall>{
 tauri::async_runtime::spawn_blocking(move||{
  let state=app.state::<AppState>();let binding=state.map_downloads.engine_binding(&id).map_err(error)?;
  let current=engine_content_binding(&state,binding.content_registration_id.as_deref(),binding.dynamic_root.as_deref())?;
  if current!=(binding.data_root.clone(),binding.content_executable_sha256,binding.dynamic_root.clone()){return Err("Shared content selection changed; no engine was installed.".into());}
  let package=core::runtime_packages::package(&binding.package_id).map_err(error)?;
  if package.id=="chupathingy-server"{return Err("Install this dedicated package from Online > Host; it is not an interactive runtime profile.".into());}
  let profile_id=format!("engine-{}-{}",package.id,package.version);
  {let lib=lock(&state.library)?;let profiles:Vec<runtime::RuntimeRegistration>=lib.setting("runtimeRegistrations").map_err(error)?;if profiles.len()>=24&&!profiles.iter().any(|p|p.id==profile_id){return Err("Keep at most 24 engine profiles; remove an unused profile before installation.".into());}}
  let status=state.map_downloads.status(&id).map_err(error)?;let download=status.receipt.ok_or("Engine download has not completed")?;
  state.map_downloads.mark_importing(&id).map_err(error)?;
  let result=(||{
   let engines=if let Some(root)=&binding.dynamic_root{core::runtime_packages::prepare_dynamic_layout(root).map_err(error)?.engines}else{state.root.join("Runtimes/engines")};
   let installed=core::runtime_packages::install(&download.path,&binding.package_id,&engines).map_err(error)?;
   core::reject_links(&binding.data_root).map_err(error)?;fs::create_dir_all(&binding.data_root).map_err(error)?;
   let registration=runtime::RuntimeRegistration{reviewed_companion:None,id:profile_id,runtime_id:package.runtime_id,root:installed.root.clone(),executable:installed.executable.clone(),data_root:Some(binding.data_root),version:Some(package.version.into()),network_version:None};
   let lib=lock(&state.library)?;let mut profiles:Vec<runtime::RuntimeRegistration>=lib.setting("runtimeRegistrations").map_err(error)?;
   runtime::remember_registration(&mut profiles,registration.clone()).map_err(error)?;lib.set_setting("runtimeRegistrations",&profiles).map_err(error)?;
   let mut player_mods_linked=false;if let Some(root)=&binding.dynamic_root{let player_mods=root.join("player_mods");let mut linked:Vec<PathBuf>=lib.setting("assetSourceFolders").map_err(error)?;if linked.contains(&player_mods){player_mods_linked=true;}else if linked.len()<16{linked.push(player_mods);lib.set_setting("assetSourceFolders",&linked).map_err(error)?;player_mods_linked=true;}}drop(lib);
   let content_ready=runtime::prepare_launch(&registration).is_ok();
   state.map_downloads.finish_pack_install(&id,&state.root.join("Inbox/downloads")).map_err(error)?;
   let _=app.emit("spark:runtime-connections-changed",());Ok(EngineInstall{installed,registration,content_ready,player_mods_linked})
  })();
  if result.is_err(){let _=state.map_downloads.mark_import_failed(&id);}result
 }).await.map_err(error)?
}


// Version 1 of Forerunner's existing SPARK_INTEGRATION_CONTRACT.md.
// This opt-in discovery query is separate from passive file inspection and
// never grants live-write, encounter-loading or multiplayer capabilities.
pub(super) type CompanionCapabilities=runtime::CompanionCapabilities;
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct CompanionDiscovery {
    registration_id: String,
    executable_sha256: String,
    capabilities: CompanionCapabilities,
    capabilities_sha256:String,
    dependency_sha256:Option<String>,
    review_issue:Option<String>,
    authoring:Option<serde_json::Value>,
    authoring_issue:Option<String>,
    #[serde(skip_serializing_if="Option::is_none")]
    coop_missions:Option<Vec<String>>,
    #[serde(skip_serializing_if="Option::is_none")]
    coop_mission_issue:Option<String>,
}
pub(super) fn companion_query(executable: &Path, arguments: &[&str]) -> Reply<Vec<u8>> {
    let mut command=steam::command(executable.to_string_lossy().as_ref());
    command.args(arguments).current_dir(executable.parent().ok_or("Runtime has no installation directory")?)
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    for (key,_) in std::env::vars_os() { if key.to_string_lossy().starts_with("HALO_") { command.env_remove(key); } }
    command.env("HALO_UPDATE_AUTO","false").env("HALO_NET_ONLINE","false").env("HALO_CRASH_REPORTS","no");
    let mut child=command.spawn().map_err(error)?;
    let stdout=child.stdout.take().ok_or("Runtime stdout is unavailable")?;
    let stderr=child.stderr.take().ok_or("Runtime stderr is unavailable")?;
    let (sender,receiver)=std::sync::mpsc::channel();
    // The separately advertised catalog contains hundreds of signatures.
    // Keep diagnostics, capability checks and map checks at their existing limit.
    let catalog = arguments == ["--spark-authoring", "1"];
    let read=|mut stream:Box<dyn Read+Send>,index:usize,sender:std::sync::mpsc::Sender<(usize,Reply<Vec<u8>>)>| {
        let limit=if catalog && index==0 {4*1024*1024}else{65536};
        std::thread::spawn(move || {
            let mut bytes=vec![];
            let result=stream.by_ref().take(limit as u64+1).read_to_end(&mut bytes).map_err(error)
                .and_then(|_|if bytes.len()>limit { Err(format!("Runtime discovery exceeded {} KiB",limit/1024)) }else{Ok(bytes)});
            let _=sender.send((index,result));
        });
    };
    read(Box::new(stdout),0,sender.clone());read(Box::new(stderr),1,sender);
    let deadline=Instant::now()+Duration::from_secs(15);
    let status=loop {
        match child.try_wait() {
            Ok(Some(status))=>break status,
            Ok(None) if Instant::now()<deadline=>std::thread::sleep(Duration::from_millis(20)),
            outcome=>{let _=child.kill();let _=child.wait();return Err(match outcome {Err(problem)=>error(problem),_=>"Runtime discovery timed out; only this query process was stopped".into()});}
        }
    };
    let mut output=[vec![],vec![]];
    for _ in 0..2 {
        let (index,bytes)=receiver.recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .map_err(|_|"Runtime discovery output did not close before its deadline".to_string())?;
        output[index]=bytes?;
    }
    if !status.success() {
        let operation = if matches!(arguments.first().copied(),Some("--spark-check-map"|"--halo2-check-map")) { "map check" } else { "discovery" };
        return Err(format!("Runtime rejected {operation} ({status}): {}",String::from_utf8_lossy(&output[1]).chars().take(512).collect::<String>()));}
    Ok(std::mem::take(&mut output[0]))
}
pub(super) fn query_companion_capabilities(executable:&Path,expected_sha256:&str)->Reply<CompanionCapabilities>{
    core::reject_links(executable).map_err(error)?;
    if maps::hash_file(executable).map_err(error)?!=expected_sha256{return Err("Runtime executable changed before capability discovery".into());}
        let help=companion_query(executable,&["--help"])?;
        if !String::from_utf8(help).map_err(error)?.contains("--spark-capabilities") {return Err("This engine does not advertise the Spark companion contract; no capability flag was sent".into());}
        let bytes=companion_query(executable,&["--spark-capabilities","1"])?;
        let capabilities:CompanionCapabilities=serde_json::from_slice(&bytes).map_err(|_|"Runtime returned invalid companion discovery JSON".to_string())?;
    capabilities.validate().map_err(error)?;
    if maps::hash_file(executable).map_err(error)?!=expected_sha256{return Err("Runtime executable changed during capability discovery".into());}
    Ok(capabilities)
}
pub(super) fn authoring_catalog(executable:&Path, caps:&CompanionCapabilities)->Reply<Option<serde_json::Value>> {
    if !caps.process_entrypoints.iter().any(|arg| arg=="--spark-authoring") { return Ok(None); }
    let bytes=companion_query(executable,&["--spark-authoring","1"])?;
    let data:serde_json::Value=serde_json::from_slice(&bytes).map_err(|_|"Forerunner returned an unreadable authoring catalog")?;
    if data["schema"]!="spark-forerunner.authoring" || data["contract_version"]!=1 ||
       data["commit"].as_str()!=Some(caps.build.commit.as_str()) {
        return Err("The authoring catalog does not match this build. Inspect the runtime again.".into());
    }
    for key in ["map_functions","runtime_settings","map_requirements"] {
        let rows=data[key].as_array().ok_or_else(||format!("Missing {key} in the runtime catalog"))?;
        let mut names=std::collections::HashSet::new();
        for row in rows {
            let name=row["name"].as_str().unwrap_or_default();
            let strings=|field:&str|row.get(field).is_none_or(|values|values.as_array().is_some_and(|list|list.iter().all(|v|v.is_string())));
            let valid=match key {
                "map_functions"=>row["returns"].is_string() && row["min_args"].is_u64()
                    && (row["max_args"].is_u64() || row.get("max_args").is_some_and(|v|v.is_null()))
                    && row["download_allowed"].is_boolean() && strings("parameters"),
                "runtime_settings"=>row["type"].is_string() && row["default_text"].is_string() && strings("choices"),
                _=>row["scope"].is_string(),
            };
            if !valid || name.is_empty() || !names.insert(name) || ["usage","help"].iter().any(|k|row.get(*k).is_some_and(|v|!v.is_string())) {
                return Err(format!("Invalid or duplicate entry in {key}. Refresh the runtime catalog."));
            }
        }
    }
    Ok(Some(data))
}

/// An explicit profile save is the approval boundary, not capability advertising.
pub(super) fn verify_companion_review(executable:&Path,review:&runtime::CompanionReview)->Reply<()>{
    review.validate(&maps::hash_file(executable).map_err(error)?).map_err(error)?;
    if runtime::companion_dependency_sha256(executable,&review.capabilities).map_err(error)?!=review.dependency_sha256{return Err("Forerunner library changed before contract review".into());}
    let actual=query_companion_capabilities(executable,&review.executable_sha256)?;
    if !actual.matches_reviewed(&review.capabilities)||runtime::companion_dependency_sha256(executable,&actual).map_err(error)?!=review.dependency_sha256{return Err("Forerunner contract or dependency changed during review; inspect and review this build again".into());}
    Ok(())
}
#[tauri::command]
pub(super) async fn inspect_companion_runtime(app:tauri::AppHandle,registration_id:String,expected_executable_sha256:String,require_reviewed:Option<bool>,include_coop_missions:Option<bool>)->Reply<CompanionDiscovery>{
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<AppState>();
        let registrations:Vec<runtime::RuntimeRegistration>=lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
        let missions=include_coop_missions==Some(true);
        if missions && (require_reviewed!=Some(true) || registrations.iter().filter(|r|r.id==registration_id).count()!=1) {
            return Err("Review one saved Forerunner build before checking campaign missions.".into());
        }
        let registration=registrations.into_iter().find(|row|row.id==registration_id).ok_or("Save the installed runtime registration before querying capabilities")?;
        if missions {
            for path in [&registration.root, &registration.executable, registration.data_root.as_ref().unwrap_or(&registration.root)] {
                core::library::validate_local_input_path(path).map_err(error)?;
            }
        }
        if registration.runtime_id!=runtime::RuntimeId::OpenCe {return Err("The companion discovery contract belongs to a separately registered OpenCE-family engine".into());}
        let installation=runtime::inspect_registration(&registration).map_err(error)?;
        if installation.validation!=runtime::TestStatus::Pass || installation.executable_sha256.as_deref()!=Some(expected_executable_sha256.as_str()) {
            return Err("Installed executable changed or inspection is incomplete; inspect the saved profile again".into());
        }
        let executable=installation.executable.as_ref().ok_or("Registered executable is unavailable")?;
        if require_reviewed==Some(true) {
            let review=registration.reviewed_companion.as_ref().ok_or("Review this installed Forerunner build first")?;
            review.validate(&expected_executable_sha256).map_err(error)?;
            if runtime::companion_dependency_sha256(executable,&review.capabilities).map_err(error)?!=review.dependency_sha256 {
                return Err("The runtime library changed. Review this installation again.".into());
            }
        }
        let capabilities=query_companion_capabilities(executable,&expected_executable_sha256)?;
        if require_reviewed==Some(true) && registration.reviewed_companion.as_ref().is_none_or(|review|!capabilities.matches_reviewed(&review.capabilities)) {
            return Err("Forerunner capabilities changed. Review the installation again.".into());
        }
        let (authoring,authoring_issue)=match authoring_catalog(executable,&capabilities) {
            Ok(data)=>(data,None),Err(issue)=>(None,Some(issue)),
        };
        // Only the co-op editor opts in. Reuse both identity checks around
        // the header scan instead of inspecting the installation a second time.
        let (coop_missions,coop_mission_issue) = if missions &&
            authoring.as_ref().is_some_and(|a|a["dedicated_coop_rotation"]["setting"]=="server.rotation") {
            match super::community_host_native::coop_missions(&installation.data_root) {
                Ok(rows)=>(Some(rows),None),
                Err(why)=>(Some(Vec::new()),Some(why)),
            }
        } else { (None,None) };
        // Same executable bytes are insufficient if the user replaced this saved
        // profile's paths or identity while the bounded query was running.
        let current_registrations:Vec<runtime::RuntimeRegistration>=lock(&state.library)?.setting("runtimeRegistrations").map_err(error)?;
        let current_registration=current_registrations.iter().find(|row|row.id==registration_id)
            .ok_or("Runtime profile was removed during discovery; response discarded")?;
        if serde_json::to_value(current_registration).map_err(error)?!=serde_json::to_value(&registration).map_err(error)? {
            return Err("Runtime profile changed during discovery; inspect and save the selected profile again".into());
        }
        let current=runtime::inspect_registration(current_registration).map_err(error)?;
        if missions && (current.validation!=runtime::TestStatus::Pass || current.data_root!=installation.data_root ||
            current.executable!=installation.executable || current_registrations.iter().filter(|r|r.id==registration_id).count()!=1) {
            return Err("The Forerunner folders changed. Review them and refresh missions.".into());
        }
        if current.executable_sha256!=installation.executable_sha256 {return Err("Runtime executable changed during capability discovery; response discarded".into());}
        let capabilities_sha256=capabilities.identity_sha256().map_err(error)?;
        let (dependency_sha256,review_issue)=match runtime::companion_dependency_sha256(executable,&capabilities){Ok(sha)=>(Some(sha),None),Err(issue)=>(None,Some(error(issue)))};
        if require_reviewed==Some(true) && registration.reviewed_companion.as_ref().is_none_or(|review|dependency_sha256.as_ref()!=Some(&review.dependency_sha256)) {
            return Err("Forerunner library changed during discovery. Review this installation again.".into());
        }
        if maps::hash_file(executable).map_err(error)?!=expected_executable_sha256{return Err("Forerunner executable changed during dependency inspection; response discarded".into());}
        Ok(CompanionDiscovery{registration_id,executable_sha256:expected_executable_sha256,capabilities,capabilities_sha256,dependency_sha256,review_issue,authoring,authoring_issue,coop_missions,coop_mission_issue})
    }).await.map_err(error)?
}

#[cfg(test)]
mod companion_contract_tests {
 use super::*;
 fn capabilities()->CompanionCapabilities{serde_json::from_value(serde_json::json!({"schema":"spark-forerunner.runtime-capabilities","contract_version":1,"engine":"Forerunner","build":{"upstream_version":"0.9.1-dev","commit":"native-contract-fixture","platform":"Windows","architecture":"x64"},"simulation_hz":30,"network":{"advertised_version":45,"native_layout_version":44},"operations":["runtime.discover"],"process_entrypoints":["--help"],"upstream_projects":["OpenCE"]})).unwrap()}
 #[test]fn optional_native_features_preserve_old_discovery_but_never_satisfy_new_map_requirements(){
  let mut old=capabilities();old.validate().unwrap();old.require_native_features(&[]).unwrap();let required=vec![core::creative::SQUAD_OBJECTIVES_FEATURE.into()];assert!(old.require_native_features(&required).unwrap_err().to_string().contains("does not advertise"));
  old.native_features=required.clone();old.validate().unwrap();old.require_native_features(&required).unwrap();old.native_features.push(required[0].clone());assert!(old.validate().is_err());
  for invalid in ["", "unsafe feature", "bad\nfield"]{old.native_features=vec![invalid.into()];assert!(old.validate().is_err());}
  old.native_features=required;old.contract_version=2;assert!(old.validate().is_err());
 }
 #[test]#[ignore="Owner-authorized installed Forerunner help/discovery only; no game launch"]
 fn installed_companion_query_requires_actual_native_feature_and_preserves_binary(){
  let executable=PathBuf::from(std::env::var_os("SPARK_NATIVE_FORERUNNER_EXE").expect("Explicit admitted runtime"));let before=maps::hash_file(&executable).unwrap();assert_eq!(before,runtime::FORERUNNER_WINDOWS_X64_CURRENT_SHA256);
  let read=query_companion_capabilities(&executable,&before).unwrap();read.require_native_features(&[core::creative::SQUAD_OBJECTIVES_FEATURE.into()]).unwrap();assert!(read.require_native_features(&["unimplemented.live_edit".into()]).is_err());assert_eq!(before,maps::hash_file(&executable).unwrap());
 }
}
