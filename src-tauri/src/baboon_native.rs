//! Project-bound Baboon handoffs. All edits and reconciled results stay in fresh
//! job-owned tag trees; installed SDKs, preserved maps and old builds are inputs.
use super::*;
use spark_core::{
    baboon, tool_transaction as transaction,
    working_tag_changes::{TagChangeMonitor, TagChanges},
};
use std::{
    collections::BTreeSet,
    process::{Child, Command},
    sync::OnceLock,
};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Session {
    schema_version: u32,
    id: String,
    owner: String,
    project_id: String,
    fingerprint: String,
    parent_build_id: String,
    selected_tag: String,
    baseline: transaction::Inventory,
    #[serde(default)]
    initial_baseline: transaction::Inventory,
    revisions: Vec<String>,
    executable_sha256: String,
    definitions_sha256: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    project_field_admission: Option<ProjectFieldAdmission>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    invader_executable: Option<PathBuf>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectFieldAdmission {
    candidate_sha256: String,
    tag_id: u32,
    fields: Vec<ProjectFieldValue>,
    #[serde(default)]
    built: bool,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ActiveSource {
    project_id: String,
    session_id: String,
    revision_id: String,
    fingerprint: String,
    parent_build_id: String,
}
struct Watched {
    project_id: String,
    monitor: TagChangeMonitor,
    _watcher: notify::RecommendedWatcher,
    dirty: Arc<AtomicBool>,
    resync: Arc<AtomicBool>,
    paths: Arc<Mutex<BTreeSet<String>>>,
    started: Instant,
    touched: Instant,
    integrity: core::native_tag_integrity::Cache,
    parser: native_tag_parser::Cache,
    child: Option<Child>,
}
fn registry() -> &'static Mutex<HashMap<String, Arc<Mutex<Watched>>>> {
    static WATCHES: OnceLock<Mutex<HashMap<String, Arc<Mutex<Watched>>>>> = OnceLock::new();
    WATCHES.get_or_init(|| Mutex::new(HashMap::new()))
}
fn root(state: &AppState, id: &str) -> Reply<PathBuf> {
    uuid::Uuid::parse_str(id).map_err(error)?;
    let root = state.root.join("jobs").join(format!("baboon-{id}"));
    core::reject_links(&root).map_err(error)?;
    Ok(root)
}
fn load(state: &AppState, id: &str, owner: &str, project_id: &str) -> Reply<Session> {
    let file = root(state, id)?.join("handoff.json");
    core::reject_links(&file).map_err(error)?;
    let session: Session =
        serde_json::from_slice(&bounded_read(&file, 16 * 1024 * 1024)?).map_err(error)?;
    if session.schema_version != 1
        || session.id != id
        || session.owner != owner
        || session.project_id != project_id
        || session.revisions.len() > 100
    {
        return Err(
            "This Baboon handoff belongs to another map/window or has an unsupported receipt"
                .into(),
        );
    }
    core::working_tag_changes::validate_baseline(&session.baseline).map_err(error)?;
    core::working_tag_changes::validate_baseline(&session.initial_baseline).map_err(error)?;
    Ok(session)
}
fn save(state: &AppState, session: &Session) -> Reply<()> {
    project::atomic_write(
        &root(state, &session.id)?.join("handoff.json"),
        &serde_json::to_vec_pretty(session).map_err(error)?,
        false,
    )
    .map(|_| ())
    .map_err(error)
}
// Hold one native picker selection, never arbitrary executable paths from the webview.
#[derive(Clone)]
struct LooseSelection {
    owner:String,game:String,token:String,exe:PathBuf,root:PathBuf,
}
static SELECTION:OnceLock<Mutex<Option<LooseSelection>>>=OnceLock::new();
fn unassigned_links(reader:&baboon::SourceReader,exe:&Path,scope:&str,links:&[baboon::SourceLink])->Reply<Vec<baboon::SourceLink>>{
    let args=reader.inspect_arguments(scope).map_err(error)?;
    let(ok,json,err)=native_operations_native::run(exe,&args)?;
    if !ok{return Err(format!("Cannot inspect the selected fields. {}",err.chars().take(500).collect::<String>()));}
    let fields:Vec<serde_json::Value>=serde_json::from_str(&json).map_err(error)?;
    reader.empty_references(exe,scope,&fields,links).map_err(error)
}

async fn choose_source_kit(owner:String,game:String,session:Option<String>,from_file:bool)->Reply<Option<LooseSelection>>{
    let selection=SELECTION.get_or_init(||Mutex::new(None));
    let picked=if let Some(token)=session {
        lock(selection)?.as_ref().filter(|s|s.owner==owner&&s.game==game&&s.token==token)
            .cloned().ok_or("The source selection expired. Choose the editing kit again.")?
    }else{
        let Some(tool)=rfd::AsyncFileDialog::new()
            .set_title("Choose Blam Tag Shell dc74b7d for source tags")
            .add_filter("Blam Tag Shell",&["exe"]).pick_file().await else {return Ok(None);};
        let root=if from_file{PathBuf::new()}else{
            let Some(folder)=rfd::AsyncFileDialog::new()
                .set_title("Choose the matching MCC editing kit tags folder").pick_folder().await else {return Ok(None);};
            folder.path().to_owned()
        };
        LooseSelection{owner,game:game.clone(),token:uuid::Uuid::new_v4().to_string(),
            root,exe:tool.path().to_owned()}
    };
    Ok(Some(picked))
}
#[tauri::command]
pub(super) async fn edition_loose_dependencies(
    app:tauri::AppHandle,window:tauri::WebviewWindow,game:String,group:String,name:String,
    session:Option<String>,field:Option<String>,scope:Option<String>,expected:Option<String>,trace:Option<bool>,
)->Reply<Option<serde_json::Value>> {
    let selection=SELECTION.get_or_init(||Mutex::new(None));
    let owner=window.label().to_owned();
    let file=if group.is_empty() {
        let Some(tag)=rfd::AsyncFileDialog::new()
            .set_title("Open a loose source file inside the editing kit tags folder").pick_file().await else {return Ok(None);};
        Some(tag.path().to_owned())
    }else{None};
    let Some(mut picked)=choose_source_kit(owner,game.clone(),session.clone(),file.is_some()).await? else{return Ok(None)};
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        let (reader,group,name)=if let Some(input)=file {
            let (reader,root,class,path)=baboon::SourceReader::from_file(&picked.exe,&game,&input).map_err(error)?;
            if root!=picked.root {picked.token=uuid::Uuid::new_v4().to_string();}
            picked.root=root;
            (reader,class,path)
        }else{
            (baboon::SourceReader::prepare(&picked.exe,&picked.root,&game,&group,&name).map_err(error)?,group,name)
        };
        let sha=if field.is_some()||expected.is_some(){Some(core::maps::hash_file(reader.input()).map_err(error)?)}else{None};
        if expected.is_some()&&expected!=sha{return Err("The selected tag changed. Reopen it before tracing dependencies.".into());}
        let args=match field.as_deref(){
            Some(path)=>reader.inspect_arguments(path).map_err(error)?,
            None=>reader.arguments.clone()
        };
        let (ok,stdout,stderr)=native_operations_native::run(&picked.exe,&args)?;
        if !ok {
            let failure=format!("Blam Tag Shell could not read the selected source. {}",stderr.chars().take(500).collect::<String>());
            if trace==Some(true)&&field.is_none()&&session.is_some(){
                return Ok(Some(serde_json::json!({"session":picked.token,"failure":failure})));
            }
            return Err(failure);
        }
        let result=if field.is_some() {
            let fields:Vec<serde_json::Value>=serde_json::from_str(&stdout).map_err(error)?;
            serde_json::json!({"session":picked.token,"fields":fields,"group":group,"name":name,"sha":sha})
        }else{
            let links=reader.resolve(&stdout).map_err(error)?;
            let slots=scope.map(|path|unassigned_links(&reader,&picked.exe,&path,&links)).transpose();
            let (slots,warning)=match slots{
                Ok(rows)=>(rows.unwrap_or_default(),None),
                Err(message)=>(Vec::new(),Some(format!("Only existing links are shown. {message}"))),
            };
            serde_json::json!({"session":picked.token,"links":links,"slots":slots,"slotError":warning})
        };
        if let Some(hash)=sha{
            if core::maps::hash_file(reader.input()).map_err(error)?!=hash{
                return Err("The tag changed while it was being read. Reopen it and try again.".into());
            }
        }
        let mut current=lock(selection)?;
        if session.as_ref().is_some_and(|token|current.as_ref().map(|s|&s.token)!=Some(token)){
            return Err("The editing kit selection changed. Reopen the source in this window.".into());
        }
        *current=Some(picked);
        Ok(Some(result))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn edition_source_schemas(
    app:tauri::AppHandle,window:tauri::WebviewWindow,game:String,session:Option<String>,
)->Reply<Option<serde_json::Value>>{
    let Some(picked)=choose_source_kit(window.label().to_owned(),game,session,false).await? else{return Ok(None)};
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        let schemas=baboon::SourceReader::available_schemas(&picked.exe,&picked.root,&picked.game).map_err(error)?;
        if schemas.is_empty(){return Err("Restore the matching definitions beside Blam Tag Shell.".into());}
        let result=serde_json::json!({"session":picked.token,"schemas":schemas});
        *lock(SELECTION.get_or_init(||Mutex::new(None)))?=Some(picked);
        Ok(Some(result))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn edition_import_jms(
    app:tauri::AppHandle,window:tauri::WebviewWindow,game:String,session:Option<String>,group:String,
    schema:Option<String>,instances:Option<bool>,
)->Reply<Option<serde_json::Value>>{
    let ext=match schema.as_deref(){
        Some(name) if baboon::schema_name(name)=>name,
        Some(_)=>return Err("Choose an installed tag definition.".into()),
        None if group=="sbsp"=>"scenario_structure_bsp",
        None=>baboon::jms_kind(&group).map_err(error)?.1,
    }.to_owned();
    let input=if schema.is_some(){None}else{
        let formats:&[&str]=match group.as_str(){"sbsp"=>&["ass"],"mode"=>&["jms","glb","gltf"],_=>&["jms"]};
        let Some(file)=rfd::AsyncFileDialog::new().set_title(format!("Choose geometry for {ext}"))
            .add_filter("Geometry",formats).pick_file().await else{return Ok(None)};
        Some(file.path().to_owned())
    };
    let Some(picked)=choose_source_kit(window.label().to_owned(),game,session,false).await? else{return Ok(None)};
    let stem=input.as_deref().and_then(Path::file_stem).and_then(|v|v.to_str()).unwrap_or("new_tag");
    let Some(file)=rfd::AsyncFileDialog::new().set_title("Save a new tag inside the kit tags folder")
        .set_directory(&picked.root).set_file_name(format!("{stem}.{ext}"))
        .add_filter(&ext,&[ext.as_str()]).save_file().await else{return Ok(None)};
    let mut dest=file.path().to_owned();
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        if dest.extension().is_none(){dest.set_extension(&ext);}
        core::reject_links(&dest).map_err(error)?;
        let relative=dest.strip_prefix(&picked.root).map_err(|_|"Save inside the selected tags folder.")?;
        core::safe_relative(relative.to_str().ok_or("Choose a Unicode path.")?).map_err(error)?;
        let name=relative.with_extension("").to_str().ok_or("Choose a Unicode filename.")?.to_owned();
        core::safe_relative(&name).map_err(error)?;
        if dest.extension().and_then(|s|s.to_str())!=Some(ext.as_str())||dest.try_exists().map_err(error)?{
            return Err(format!("Choose a new .{ext} file. Existing tags are never replaced."));
        }
        let parent=dest.parent().ok_or("Choose an existing folder.")?;
        let scratch=tempfile::Builder::new().prefix("spark-source-").tempdir_in(parent).map_err(error)?;
        let stage=scratch.path().join(format!("candidate.{ext}"));
        let reader=baboon::SourceReader::creation_target(&picked.exe,&picked.root,&picked.game,&group,&stage).map_err(error)?;
        if let Some(file)=&input{core::reject_links(file).map_err(error)?;}
        let state=app.state::<AppState>();
        let limits=core::storage::Store::for_output(&state.root.join("jobs").join("storage-inspection")).map_err(error)?.limits().map_err(error)?;
        let space=|extra:u64|->Reply<()>{
            if core::storage::estimate_tree(scratch.path()).map_err(error)?.saturating_add(extra)>limits.per_operation_bytes
                ||core::storage::free_bytes(parent).unwrap_or(0)<limits.minimum_free_bytes.saturating_add(extra){
                return Err("Not enough space to stage this import. Check the storage limit and free space in the kit folder.".into());
            }
            Ok(())
        };
        let digest=||input.as_deref().map(|file|core::maps::hash_file(file).map_err(error)).transpose();
        let original=digest()?;
        let run=|args:&[String]|->Reply<(String,String)>{
            let(ok,out,err)=native_operations_native::run_checked(&picked.exe,args,||space(0))?;
            if !ok{return Err(format!("No tag saved. {}",err.chars().chain(out.chars()).take(900).collect::<String>()));}
            Ok((out,err))
        };
        let mut notes=String::new();
        let intermediate=scratch.path().join("converted.jms");
        let mut companion=None;
        let source=if let Some(file)=input.as_deref().filter(|p|group=="mode"&&p.extension().and_then(|e|e.to_str())
            .is_some_and(|e|e.eq_ignore_ascii_case("glb")||e.eq_ignore_ascii_case("gltf"))){
            let stage_file=|path:&Path,size:u64|->Reply<(PathBuf,String)>{
                space(size)?;
                let local=scratch.path().join(path.file_name().ok_or("Choose a model file.")?);
                let mut source=std::io::Read::take(std::fs::File::open(path).map_err(error)?,size);
                let copied=std::io::copy(&mut source,&mut std::fs::File::create_new(&local).map_err(error)?).map_err(error)?;
                if copied!=size{return Err("Geometry changed while copying. Export it again.".into());}
                let hash=core::maps::hash_file(&local).map_err(error)?;
                Ok((local,hash))
            };
            let (local,hash)=stage_file(file,file.metadata().map_err(error)?.len())?;
            if Some(hash)!=original{
                return Err("The model changed while copying. Choose it again.".into());
            }
            if let Some((bin,size))=baboon::gltf_companion(file,&local).map_err(error)?{
                let (_,hash)=stage_file(&bin,size)?;
                companion=Some((bin,hash));
            }
            let convert=baboon::gltf_arguments(&local,&intermediate).map_err(error)?;
            let (out,err)=run(&convert).map_err(|e|format!("{e} For glTF, embed the mesh buffers or export a single GLB."))?;
            notes.push_str(&format!("{out}\n{err}\n"));
            Some(intermediate.as_path())
        }else{input.as_deref()};
        let args=reader.creation_arguments(&group,source,instances.unwrap_or(true)).map_err(error)?;
        let (out,err)=run(&args)?;
        notes.push_str(&format!("{out}\n{err}"));
        reader.verify_staged_group(&stage,&group).map_err(error)?;
        let sha=core::maps::hash_file(&stage).map_err(error)?;
        if input.is_some()&&group=="coll"{
            let mut check=reader.arguments[..4].to_vec();
            check[2]="collision-bsp-test".into();
            let (report,warnings)=run(&check)?;
            if !baboon::collision_report_passed(&report){
                return Err("No usable collision surface comparison was reported. Check the JMS collision mesh.".into());
            }
            notes.push_str(&format!("\n{report}\n{warnings}"));
        }
        let (json,_)=run(&reader.inspect_arguments("").map_err(error)?)?;
        let fields:Vec<serde_json::Value>=serde_json::from_str(&json).map_err(error)?;
        if fields.is_empty(){return Err("No fields were found when reopening the new tag.".into());}
        let (json,_)=run(&reader.review_arguments(None).map_err(error)?)?;
        let issues=baboon::review_rows(&json,false).map_err(error)?;
        if !issues.is_empty(){return Err(format!("No tag saved. The generated tag failed validation. First issue: {:?}",issues[0]));}
        space(stage.metadata().map_err(error)?.len())?;
        let mut copy=tempfile::Builder::new().prefix(".spark-").tempfile_in(parent).map_err(error)?;
        std::io::copy(&mut std::fs::File::open(&stage).map_err(error)?,copy.as_file_mut()).map_err(error)?;
        copy.as_file().sync_all().map_err(error)?;
        scratch.close().map_err(error)?;
        core::reject_links(&dest).map_err(error)?;
        if let Some((bin,hash))=companion{
            core::reject_links(&bin).map_err(error)?;
            if core::maps::hash_file(&bin).map_err(error)?!=hash{
                return Err("The companion .bin changed during import. Export both files together and try again.".into());
            }
        }
        if digest()?!=original||core::maps::hash_file(copy.path()).map_err(error)?!=sha{
            return Err("Geometry changed during import. Try again with the current file.".into());
        }
        let mut selection=lock(SELECTION.get_or_init(||Mutex::new(None)))?;
        copy.persist_noclobber(&dest).map_err(|e|error(e.error))?;
        let result=serde_json::json!({"session":picked.token,"group":group,"name":name,"sha":sha,"fields":fields,"notes":notes});
        *selection=Some(picked);
        Ok(Some(result))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn edition_embedded_sources(
    app:tauri::AppHandle,window:tauri::WebviewWindow,session:String,group:String,name:String,sha:String,save:bool
)->Reply<Option<serde_json::Value>>{
    let picked=lock(SELECTION.get_or_init(||Mutex::new(None)))?.as_ref()
        .filter(|s|s.token==session&&s.owner==window.label()).cloned()
        .ok_or("Reopen the tag in the selected editing kit.")?;
    core::safe_relative(&name).map_err(error)?;
    let output=if save{
        let stem=Path::new(&name).file_name().and_then(|s|s.to_str()).ok_or("Select a source tag.")?;
        let Some(file)=rfd::AsyncFileDialog::new().set_title("Save embedded originals")
            .add_filter("Source archive",&["zip"]).set_file_name(format!("{stem}-sources.zip"))
            .save_file().await else{return Ok(None)};
        Some(file.path().to_owned())
    }else{None};
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        let state=app.state::<AppState>();
        native_operations_native::require_idle(&state)?;
        let reader=baboon::SourceReader::prepare(&picked.exe,&picked.root,&picked.game,&group,&name).map_err(error)?;
        let verify=||->Reply<()>{
            if core::maps::hash_file(reader.input()).map_err(error)?!=sha{return Err("The source changed. Reopen it before recovery.".into());}
            Ok(())
        };
        verify()?;
        let(ok,text,err)=native_operations_native::run(&picked.exe,&reader.import_info_arguments(None).map_err(error)?)?;
        if !ok{return Err(format!("Cannot list original files. {}",err.chars().take(400).collect::<String>()));}
        let sources=baboon::ImportSources::parse(&text).map_err(error)?;
        verify()?;
        let Some(mut dest)=output else{return Ok(Some(serde_json::json!({"sources":sources})))};
        if dest.extension().is_none(){dest.set_extension("zip");}
        core::reject_links(&dest).map_err(error)?;
        if !dest.extension().and_then(|s|s.to_str()).is_some_and(|v|v.eq_ignore_ascii_case("zip"))||dest.try_exists().map_err(error)?{
            return Err("Choose a new ZIP filename. Existing files are never replaced.".into());
        }
        let parent=dest.parent().ok_or("Choose an existing folder.")?;
        let limits=core::storage::Store::for_output(&state.root.join("jobs").join("storage-inspection")).map_err(error)?.limits().map_err(error)?;
        let budget=sources.budget();
        let needed=budget.saturating_mul(2);
        if needed>limits.per_operation_bytes||core::storage::free_bytes(parent).unwrap_or(0)<needed.saturating_add(limits.minimum_free_bytes){
            return Err(format!("Recovery needs room for the originals and ZIP ({needed} bytes). Check storage limits and destination space."));
        }
        let scratch=tempfile::Builder::new().prefix("spark-originals-").tempdir_in(parent).map_err(error)?;
        let args=reader.import_info_arguments(Some(scratch.path())).map_err(error)?;
        let(ok,report,err)=native_operations_native::run_checked(&picked.exe,&args,||{
            if core::storage::estimate_tree(scratch.path()).map_err(error)?>budget
                ||core::storage::free_bytes(parent).unwrap_or(0)<budget.saturating_add(limits.minimum_free_bytes){
                return Err("Recovery exceeded its storage allowance. No archive was saved.".into());
            }
            Ok(())
        })?;
        if !ok{return Err(format!("Recovery failed. {}",err.chars().take(400).collect::<String>()));}
        let mut stage=tempfile::Builder::new().prefix(".spark-").tempfile_in(parent).map_err(error)?;
        sources.write_zip(scratch.path(),&report,stage.as_file_mut()).map_err(error)?;
        stage.as_file().sync_all().map_err(error)?;
        scratch.close().map_err(error)?;
        verify()?;
        core::reject_links(&dest).map_err(error)?;
        stage.persist_noclobber(&dest).map_err(|e|error(e.error))?;
        Ok(Some(serde_json::json!({"sources":sources,"path":dest})))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn edition_source_geometry(
    app:tauri::AppHandle,window:tauri::WebviewWindow,session:String,group:String,name:String,sha:String,
)->Reply<Option<serde_json::Value>>{
    let picked=lock(SELECTION.get_or_init(||Mutex::new(None)))?.as_ref()
        .filter(|s|s.token==session&&s.owner==window.label()).cloned()
        .ok_or("Reopen the geometry in the selected editing kit.")?;
    core::safe_relative(&name).map_err(error)?;
    let stem=Path::new(&name).file_name().and_then(|s|s.to_str()).ok_or("Choose a source tag.")?;
    let Some(file)=rfd::AsyncFileDialog::new().set_title("Save geometry sources")
        .add_filter("Geometry archive",&["zip"]).set_file_name(format!("{stem}-geometry.zip"))
        .save_file().await else{return Ok(None)};
    let mut dest=file.path().to_owned();
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        let reader=baboon::SourceReader::prepare(&picked.exe,&picked.root,&picked.game,&group,&name).map_err(error)?;
        if dest.extension().is_none(){dest.set_extension("zip");}
        core::reject_links(&dest).map_err(error)?;
        if !dest.extension().and_then(|v|v.to_str()).is_some_and(|v|v.eq_ignore_ascii_case("zip"))
            ||dest.try_exists().map_err(error)?{
            return Err("Choose a new ZIP filename. Existing files are never replaced.".into());
        }
        let parent=dest.parent().ok_or("Choose an existing folder.")?;
        let scratch=tempfile::Builder::new().prefix("spark-geometry-").tempdir_in(parent).map_err(error)?;
        let args=reader.geometry_arguments(&group,scratch.path()).map_err(error)?;
        let verify=||->Reply<()>{
            if core::maps::hash_file(reader.input()).map_err(error)?!=sha{
                return Err("The geometry source changed. Reopen it before exporting.".into());
            }
            Ok(())
        };
        verify()?;
        let (expected,pins)=if matches!(group.as_str(),"hlmt"|"scnr"){
            let(ok,json,stderr)=native_operations_native::run(&picked.exe,&reader.arguments)?;
            if !ok{return Err(format!("Could not read geometry references. {}",stderr.chars().take(500).collect::<String>()));}
            reader.geometry_sources(&group,&json).map_err(error)?
        }else{(1,Default::default())};
        verify()?;
        let(ok,_,stderr)=native_operations_native::run(&picked.exe,&args)?;
        if !ok{return Err(format!("Geometry extraction failed. {}",stderr.chars().take(600).collect::<String>()));}
        let mut stage=tempfile::Builder::new().prefix(".spark-").tempfile_in(parent).map_err(error)?;
        let count=baboon::write_geometry(stage.as_file_mut(),scratch.path(),&group,expected).map_err(error)?;
        stage.as_file().sync_all().map_err(error)?;
        scratch.close().map_err(error)?;
        for (path,digest) in pins{
            core::reject_links(&path).map_err(error)?;
            if core::maps::hash_file(&path).map_err(error)?!=digest{
                return Err("A linked source changed during extraction. Reopen the tag and try again.".into());
            }
        }
        verify()?;
        core::reject_links(&dest).map_err(error)?;
        stage.persist_noclobber(&dest).map_err(|e|error(e.error))?;
        Ok(Some(serde_json::json!({"path":dest,"count":count,"warnings":stderr})))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn edition_source_animations(
    app:tauri::AppHandle,window:tauri::WebviewWindow,session:String,name:String,sha:String,
    export:bool,index:Option<usize>,
)->Reply<Option<serde_json::Value>>{
    let picked=lock(SELECTION.get_or_init(||Mutex::new(None)))?.as_ref()
        .filter(|s|s.token==session&&s.owner==window.label()).cloned()
        .ok_or("Reopen the animation graph in the selected editing kit.")?;
    core::safe_relative(&name).map_err(error)?;
    let output=if export{
        let stem=Path::new(&name).file_name().and_then(|s|s.to_str()).ok_or("Choose a graph.")?;
        let suffix=index.map(|i|format!("-{i}")).unwrap_or_default();
        let Some(file)=rfd::AsyncFileDialog::new().set_title("Save animations to a new archive")
            .add_filter("Animation archive",&["zip"]).set_file_name(format!("{stem}{suffix}.zip"))
            .save_file().await else{return Ok(None)};
        Some(file.path().to_owned())
    }else{None};
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        let reader=baboon::SourceReader::prepare(&picked.exe,&picked.root,&picked.game,"jmad",&name).map_err(error)?;
        let verify=||->Reply<()>{
            if core::maps::hash_file(reader.input()).map_err(error)?!=sha{
                return Err("The graph changed. Reopen it before reading animations.".into());
            }
            Ok(())
        };
        let run=|args:Vec<String>|->Reply<String>{
            verify()?;
            let(ok,stdout,stderr)=native_operations_native::run(&picked.exe,&args)?;
            if !ok{return Err(format!("Could not read animation data. {}",stderr.chars().take(500).collect::<String>()));}
            verify()?;
            Ok(stdout)
        };
        let listing=run(reader.animation_arguments(None).map_err(error)?)?;
        let catalog=baboon::AnimationCatalog::parse(&listing).map_err(error)?;
        let Some(mut dest)=output else{return Ok(Some(serde_json::json!({"catalog":catalog})))};
        let count=catalog.export_count(index).map_err(error)?;
        if dest.extension().is_none(){dest.set_extension("zip");}
        core::reject_links(&dest).map_err(error)?;
        if !dest.extension().and_then(|v|v.to_str()).is_some_and(|v|v.eq_ignore_ascii_case("zip"))
            ||dest.try_exists().map_err(error)?{
            return Err("Choose a new ZIP filename. Existing files are never replaced.".into());
        }
        let parent=dest.parent().ok_or("Choose an existing folder.")?;
        let scratch=tempfile::Builder::new().prefix("spark-clips-").tempdir_in(parent).map_err(error)?;
        run(reader.animation_arguments(Some((scratch.path(),index))).map_err(error)?)?;
        let mut stage=tempfile::Builder::new().prefix(".spark-").tempfile_in(parent).map_err(error)?;
        baboon::write_animations(stage.as_file_mut(),scratch.path(),reader.input(),count).map_err(error)?;
        stage.as_file().sync_all().map_err(error)?;
        scratch.close().map_err(error)?;
        verify()?;
        core::reject_links(&dest).map_err(error)?;
        stage.persist_noclobber(&dest).map_err(|e|error(e.error))?;
        Ok(Some(serde_json::json!({"path":dest,"count":count})))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn edition_export_source_data(
    app:tauri::AppHandle,window:tauri::WebviewWindow,session:String,group:String,name:String,sha:String,field:String,
)->Reply<Option<String>> {
    let picked=lock(SELECTION.get_or_init(||Mutex::new(None)))?.as_ref()
        .filter(|s|s.token==session&&s.owner==window.label()).cloned()
        .ok_or("Reopen the source tag in the selected editing kit.")?;
    core::safe_relative(&name).map_err(error)?;
    let stem=Path::new(&name).file_name().and_then(|s|s.to_str()).ok_or("Choose a source tag.")?;
    let Some(output)=rfd::AsyncFileDialog::new().set_title("Save raw tag data")
        .add_filter("Binary data",&["bin"]).set_file_name(format!("{stem}.bin")).save_file().await else{return Ok(None)};
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        let state=app.state::<AppState>();
        native_operations_native::require_idle(&state)?;
        let reader=baboon::SourceReader::prepare(&picked.exe,&picked.root,&picked.game,&group,&name).map_err(error)?;
        let mut dest=output.path().to_owned();
        if dest.extension().is_none(){dest.set_extension("bin");}
        core::reject_links(&dest).map_err(error)?;
        if !dest.extension().and_then(|s|s.to_str()).is_some_and(|s|s.eq_ignore_ascii_case("bin"))||dest.try_exists().map_err(error)?{
            return Err("Choose a new .bin file. Existing files are never replaced.".into());
        }
        let verify=||->Reply<()>{
            core::reject_links(reader.input()).map_err(error)?;
            if core::maps::hash_file(reader.input()).map_err(error)?!=sha{
                return Err("The source changed. Reopen it before extracting data.".into());
            }
            Ok(())
        };
        verify()?;
        let parent=dest.parent().ok_or("Choose an existing folder.")?;
        let stage=tempfile::Builder::new().prefix(".spark-").suffix(".bin").tempfile_in(parent).map_err(error)?.into_temp_path();
        let args=reader.data_arguments(&field,&stage).map_err(error)?;
        let limits=core::storage::Store::for_output(&state.root.join("jobs").join("storage-inspection")).map_err(error)?.limits().map_err(error)?;
        let check=||->Reply<()>{
            if stage.metadata().map_err(error)?.len()>limits.per_operation_bytes||
                core::storage::free_bytes(parent).unwrap_or(0)<limits.minimum_free_bytes{
                return Err("Not enough space for this field. Check storage limits and choose another destination.".into());
            }
            Ok(())
        };
        let(ok,report,err)=native_operations_native::run_checked(&picked.exe,&args,check)?;
        if !ok{return Err(format!("Could not extract {field}. {}",err.chars().take(500).collect::<String>()));}
        core::reject_links(&stage).map_err(error)?;
        check()?;
        let bytes=stage.metadata().map_err(error)?.len();
        if bytes==0{return Err("This field contains no embedded data.".into());}
        if !report.lines().any(|line|line.ends_with(&format!(": {bytes} bytes"))){
            return Err("The reported data size did not match the file. Nothing was saved.".into());
        }
        verify()?;
        core::reject_links(&dest).map_err(error)?;
        stage.persist_noclobber(&dest).map_err(|e|error(e.error))?;
        Ok(Some(dest.display().to_string()))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn edition_export_source_bitmap(
    app:tauri::AppHandle,window:tauri::WebviewWindow,session:String,name:String,sha:String,dds:bool,archive:bool,
)->Reply<Option<String>> {
    let picked=lock(SELECTION.get_or_init(||Mutex::new(None)))?.as_ref()
        .filter(|s|s.token==session&&s.owner==window.label()).cloned()
        .ok_or("Reopen the bitmap in the selected editing kit.")?;
    let ext=if archive{"zip"}else if dds{"dds"}else{"tif"};
    let stem=Path::new(&name).file_name().and_then(|s|s.to_str()).ok_or("Choose a bitmap.")?;
    core::safe_relative(&name).map_err(error)?;
    let Some(output)=rfd::AsyncFileDialog::new().set_title("Save artwork to a new file")
        .add_filter(if archive{"Image archive"}else if dds{"DDS texture"}else{"TIFF image"},&[ext])
        .set_file_name(format!("{stem}.{ext}")).save_file().await else{return Ok(None)};
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        let reader=baboon::SourceReader::prepare(&picked.exe,&picked.root,&picked.game,"bitm",&name).map_err(error)?;
        let mut dest=output.path().to_owned();
        if dest.extension().is_none(){dest.set_extension(ext);}
        core::reject_links(&dest).map_err(error)?;
        if !dest.extension().and_then(|v|v.to_str()).is_some_and(|v|v.eq_ignore_ascii_case(ext))||dest.try_exists().map_err(error)?{
            return Err(format!("Choose a new .{ext} file. Existing artwork is never replaced."));
        }
        let verify=||->Reply<()>{
            if core::maps::hash_file(reader.input()).map_err(error)?!=sha{
                return Err("The bitmap changed. Reopen it before exporting.".into());
            }
            Ok(())
        };
        verify()?;
        let stage=tempfile::Builder::new().prefix(".spark-").suffix(&format!(".{ext}"))
            .tempfile_in(dest.parent().ok_or("Choose an existing folder.")?).map_err(error)?.into_temp_path();
        let scratch=if archive{
            Some(tempfile::Builder::new().prefix("spark-images-")
                .tempdir_in(dest.parent().ok_or("Choose an existing folder.")?).map_err(error)?)
        }else{None};
        let target=match &scratch{Some(dir)=>dir.path(),None=>stage.as_ref()};
        let args=reader.bitmap_arguments(target,archive.then_some(dds)).map_err(error)?;
        let(ok,_,stderr)=native_operations_native::run(&picked.exe,&args)?;
        if !ok{
            if stderr.contains("single-image tags"){return Err("This bitmap contains multiple images. Select All images (ZIP) and export again.".into());}
            return Err(format!("Could not extract .{ext} artwork. {}",stderr.chars().take(500).collect::<String>()));
        }
        core::reject_links(&stage).map_err(error)?;
        if let Some(dir)=scratch{
            {
                let mut file=std::fs::OpenOptions::new().write(true).truncate(true).open(&stage).map_err(error)?;
                baboon::write_bitmap_archive(&mut file,dir.path(),reader.input(),dds).map_err(error)?;
                file.sync_all().map_err(error)?;
            }
            dir.close().map_err(error)?;
        }else{
            baboon::check_bitmap_export(&stage,dds).map_err(error)?;
        }
        verify()?;
        core::reject_links(&dest).map_err(error)?;
        stage.persist_noclobber(&dest).map_err(|e|error(e.error))?;
        Ok(Some(dest.display().to_string()))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn edition_source_review(
    app:tauri::AppHandle,window:tauri::WebviewWindow,session:String,group:String,name:String,
    sha:String,compare:bool,original:Option<(String,String)>,layout:Option<bool>,
)->Reply<Option<serde_json::Value>> {
    let picked=lock(SELECTION.get_or_init(||Mutex::new(None)))?.as_ref()
        .filter(|s|s.token==session&&s.owner==window.label()).cloned()
        .ok_or("Reopen the tag in the selected editing kit.")?;
    let layout=layout.unwrap_or(false);
    if layout&&(!compare||original.is_some()||!matches!(picked.game.as_str(),"Halo 3"|"Halo 3: ODST")){
        return Err("Open a Halo 3 or ODST tag to compare embedded layouts.".into());
    }
    let file=if compare&&original.is_none(){
        let Some(tag)=rfd::AsyncFileDialog::new().set_title(if layout{"Choose a Halo 3 or ODST tag of the same type"}else{"Choose an earlier tag of the same type"})
            .pick_file().await else{return Ok(None)};
        Some(tag.path().to_owned())
    }else{None};
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        let prepare=|path:&str|baboon::SourceReader::prepare(&picked.exe,&picked.root,&picked.game,&group,path).map_err(error);
        let reader=prepare(&name)?;
        let earlier=if let Some(input)=file{
            Some(baboon::SourceReader::from_file(&picked.exe,&picked.game,&input).map_err(error)?.0)
        }else if let Some((path,_))=&original{
            Some(prepare(path)?)
        }else{None};
        let args=if layout{
            reader.layout_arguments(earlier.as_ref().ok_or("Choose another tag.")?)
        }else{reader.review_arguments(earlier.as_ref())}.map_err(error)?;
        let digest=||earlier.as_ref().map(|tag|core::maps::hash_file(tag.input()).map_err(error)).transpose();
        let before=digest()?;
        if original.as_ref().is_some_and(|(_,expected)|Some(expected)!=before.as_ref()){
            return Err("The original changed since saving. Choose it again to compare its current contents.".into());
        }
        let verify=||->Reply<()>{
            if core::maps::hash_file(reader.input()).map_err(error)?!=sha||digest()?!=before{
                return Err("A source tag changed. Reopen the tag and try again.".into());
            }
            Ok(())
        };
        verify()?;
        let(ok,stdout,stderr)=native_operations_native::run(&picked.exe,&args)?;
        if !ok{return Err(format!("Blam Tag Shell could not review this tag. {}",stderr.chars().take(500).collect::<String>()));}
        verify()?;
        if layout{
            let tag=earlier.as_ref().ok_or("Choose another tag.")?;
            return Ok(Some(serde_json::json!({"layout":stdout,"baseline":tag.input().file_name().and_then(|s|s.to_str())})));
        }
        let rows=baboon::review_rows(&stdout,compare).map_err(error)?;
        let baseline=earlier.as_ref().and_then(|tag|tag.input().file_name()).map(|n|n.to_string_lossy());
        Ok(Some(serde_json::json!({"rows":rows,"baseline":baseline})))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn edition_pick_reference(
    app:tauri::AppHandle,window:tauri::WebviewWindow,session:String,field:String,group:String,
)->Reply<Option<baboon::SourceReplacement>>{
    let picked=lock(SELECTION.get_or_init(||Mutex::new(None)))?.as_ref()
        .filter(|s|s.token==session&&s.owner==window.label()).cloned()
        .ok_or("Reopen the source tag in the selected kit.")?;
    let Some(file)=rfd::AsyncFileDialog::new().set_title(format!("Choose a replacement for {field}"))
        .set_directory(&picked.root).pick_file().await else{return Ok(None)};
    let input=file.path().to_owned();
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        let(reader,root,class,path)=baboon::SourceReader::from_file(&picked.exe,&picked.game,&input).map_err(error)?;
        if root!=picked.root||class.trim_end()!=group{
            return Err("Choose a tag of the same type inside the current editing kit.".into());
        }
        let sha=core::maps::hash_file(reader.input()).map_err(error)?;
        Ok(Some(baboon::SourceReplacement{field,class:group,path,sha}))
    }).await.map_err(error)?
}

fn read_source_choices(exe:&Path,reader:&baboon::SourceReader,field:&str,stage:Option<&Path>)->Reply<baboon::KitOptions>{
    let mut args=reader.options_arguments(field).map_err(error)?;
    if let Some(path)=stage{args[3]=path.to_str().ok_or("Choose a Unicode filename.")?.into();}
    let(ok,json,err)=native_operations_native::run(exe,&args)?;
    if !ok{return Err(format!("Cannot load choices for {field}. {}",err.chars().take(400).collect::<String>()));}
    baboon::KitOptions::read(&json,field).map_err(error)
}

#[tauri::command]
pub(super) async fn edition_source_options(
    app:tauri::AppHandle,window:tauri::WebviewWindow,session:String,group:String,name:String,sha:String,field:String
)->Reply<baboon::KitOptions>{
    let picked=lock(SELECTION.get_or_init(||Mutex::new(None)))?.as_ref()
        .filter(|s|s.token==session&&s.owner==window.label()).cloned()
        .ok_or("Reopen the tag in the selected editing kit.")?;
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        let reader=baboon::SourceReader::prepare(&picked.exe,&picked.root,&picked.game,&group,&name).map_err(error)?;
        let choices=read_source_choices(&picked.exe,&reader,&field,None)?;
        if core::maps::hash_file(reader.input()).map_err(error)?!=sha{return Err("The source changed. Reopen it to refresh its choices.".into());}
        Ok(choices)
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn edition_save_block(
    app:tauri::AppHandle,window:tauri::WebviewWindow,session:String,group:String,name:String,
    sha:String,field:Option<String>,count:Option<usize>,changes:Option<Vec<baboon::BlockEdit>>,
    replacements:Option<Vec<baboon::SourceReplacement>>,choices:Option<Vec<baboon::ChoiceEdit>>,
)->Reply<Option<String>> {
    let picked=lock(SELECTION.get_or_init(||Mutex::new(None)))?.as_ref()
        .filter(|s|s.token==session&&s.owner==window.label()).cloned()
        .ok_or("Reopen the tag in the selected editing kit.")?;
    let changes=changes.unwrap_or_default();
    let replacements=replacements.unwrap_or_default();
    let choices=choices.unwrap_or_default();
    if [!changes.is_empty(),!replacements.is_empty(),!choices.is_empty()].into_iter().filter(|v|*v).count()!=1{
        return Err("Save one group of changes at a time.".into());
    }
    let Some(file)=rfd::AsyncFileDialog::new().set_title("Save a new source tag in this kit's tags folder")
        .set_directory(&picked.root).save_file().await else{return Ok(None);};
    let output=file.path().to_owned();
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        let reader=baboon::SourceReader::prepare(&picked.exe,&picked.root,&picked.game,&group,&name).map_err(error)?;
        let input=reader.input();
        let ext=input.extension().and_then(|v|v.to_str()).ok_or("Missing tag extension.")?;
        let mut dest=output;
        if dest.extension().is_none(){dest.set_extension(ext);}
        core::reject_links(&dest).map_err(error)?;
        let relative=dest.strip_prefix(&picked.root).map_err(|_|"Choose a file inside the selected tags folder.")?;
        let relative=relative.to_str().ok_or("Choose a Unicode filename.")?;
        core::safe_relative(relative).map_err(error)?;
        if dest.extension()!=input.extension() || dest.try_exists().map_err(error)? {
            return Err(format!("Choose a new .{ext} filename. Existing files are never replaced."));
        }
        let saved=Path::new(relative).with_extension("");
        let saved=saved.to_str().ok_or("Invalid tag name.")?.to_owned();
        core::safe_relative(&saved).map_err(error)?;
        let parent=dest.parent().ok_or("Missing destination folder.")?;
        let mut temp=tempfile::Builder::new().prefix(".spark-").suffix(&format!(".{ext}"))
            .tempfile_in(parent).map_err(error)?;
        std::io::copy(&mut std::fs::File::open(input).map_err(error)?,temp.as_file_mut()).map_err(error)?;
        temp.as_file().sync_all().map_err(error)?;
        let stage=temp.into_temp_path();
        if core::maps::hash_file(&stage).map_err(error)?!=sha {
            return Err("The source changed. Reopen it before editing.".into());
        }
        if !choices.is_empty(){
            let mut expected=std::collections::BTreeMap::new();
            for change in choices{
                let field=&change.field;
                if !expected.contains_key(field){
                    let current=read_source_choices(&picked.exe,&reader,field,Some(&stage))?;
                    expected.insert(field.clone(),current);
                }
                let operation=expected.get_mut(field).ok_or("Missing option list.")?.apply(&change).map_err(error)?;
                let mut args=reader.options_arguments(field).map_err(error)?;
                args.truncate(2);
                args.push(operation[0].clone());
                args.push(stage.to_str().ok_or("Choose a Unicode filename.")?.into());
                args.extend_from_slice(&operation[1..]);
                let(ok,_,err)=native_operations_native::run(&picked.exe,&args)?;
                if !ok{return Err(format!("Could not change {field}. {}",err.chars().take(400).collect::<String>()));}
            }
            reader.verify_staged_group(&stage,&group).map_err(error)?;
            for (field,wanted) in expected{
                if read_source_choices(&picked.exe,&reader,&field,Some(&stage))?!=wanted{
                    return Err(format!("The saved choices for {field} differed. No copy was created."));
                }
            }
        }else if !replacements.is_empty(){
            let links=||->Reply<Vec<baboon::SourceLink>>{
                let mut args=reader.arguments.clone();
                args[3]=stage.to_str().ok_or("Choose a Unicode filename.")?.to_owned();
                let(ok,json,err)=native_operations_native::run(&picked.exe,&args)?;
                if !ok{return Err(format!("Cannot verify the saved links. {}",err.chars().take(500).collect::<String>()));}
                reader.resolve(&json).map_err(error)
            };
            let mut before=links()?;
            if replacements.iter().any(|edit|!before.iter().any(|l|l.field==edit.field)){
                let scope=field.as_deref().unwrap_or("");
                let slots=unassigned_links(&reader,&picked.exe,scope,&before)?;
                before.extend(slots.into_iter().filter(|slot|replacements.iter().any(|edit|
                    slot.field==edit.field&&slot.class==edit.class)));
            }
            let mut pins=Vec::new();
            for edit in &replacements{
                let(args,path)=reader.reference_arguments(&stage,&before,edit).map_err(error)?;
                let(ok,_,err)=native_operations_native::run(&picked.exe,&args)?;
                if !ok{return Err(format!("Could not change {}. {}",edit.field,err.chars().take(500).collect::<String>()));}
                pins.push((path,&edit.sha));
            }
            reader.verify_staged_group(&stage,&group).map_err(error)?;
            baboon::verify_references(&before,&links()?,&replacements).map_err(error)?;
            for (path,expected) in pins{
                core::reject_links(&path).map_err(error)?;
                if &core::maps::hash_file(&path).map_err(error)?!=expected{return Err("A replacement changed while saving. Choose it again.".into());}
            }
        }else{
        let field=field.ok_or("Select a block.")?;
        let count=count.ok_or("Reopen the source block.")?;
        let run=|expected,edit:Option<&baboon::BlockEdit>| -> Reply<()> {
            let args=reader.block_arguments(&stage,&field,expected,edit).map_err(error)?;
            let (ok,stdout,stderr)=native_operations_native::run(&picked.exe,&args)?;
            if !ok{return Err(format!("Block operation failed. {}",stderr.chars().take(500).collect::<String>()));}
            if edit.is_none(){
                let report:serde_json::Value=serde_json::from_str(&stdout).map_err(error)?;
                if report["count"].as_u64()!=Some(expected as u64) || report["path"].as_str()!=Some(field.as_str()){
                    return Err("The reopened block did not match the requested path and count.".into());
                }
            }
            Ok(())
        };
        run(count,None)?;
        let mut expected=count;
        for edit in &changes {
            let next=edit.next_count(expected).map_err(error)?;
            run(expected,Some(edit))?;
            expected=next;
        }
        reader.verify_staged_group(&stage,&group).map_err(error)?;
        run(expected,None)?;
        }
        if core::maps::hash_file(input).map_err(error)?!=sha || core::maps::hash_file(&stage).map_err(error)?==sha {
            return Err("The source changed or the edits made no change. No copy was published.".into());
        }
        core::reject_links(&dest).map_err(error)?;
        stage.persist_noclobber(&dest).map_err(|e|error(e.error))?;
        Ok(Some(saved))
    }).await.map_err(error)?
}

#[tauri::command]
pub(super) async fn edition_check_sources(
    app:tauri::AppHandle,game:String,rows:Vec<(usize,String,String)>
)->Reply<Option<Vec<baboon::SourceMatch>>> {
    let kit=match game.as_str() {
        "Halo 2 · MCC"=>"H2EK","Halo 3"=>"H3EK","Halo 3: ODST"=>"H3ODSTEK",
        _=>return Err("Choose an MCC map for this source check.".into()),
    };
    if rows.is_empty() || rows.len()>65537 {return Err("Choose a tag or one dependency trace.".into());}
    let Some(folder)=rfd::AsyncFileDialog::new()
        .set_title(format!("Choose the {kit} tags folder")).pick_folder().await else {return Ok(None);};
    let root=folder.path().to_owned();
    tauri::async_runtime::spawn_blocking(move||{
        let _guard=native_operations_native::source_guard()?;
        let state=app.state::<AppState>();
        let installation=installation_for(&state,kit)?;
        baboon::check_sources(&installation,&root,rows).map(Some).map_err(error)
    }).await.map_err(error)?
}

pub(super) fn installation(state: &AppState) -> Reply<baboon::Installation> {
    installation_for(state,"HCEEK")
}
fn installation_for(state:&AppState,kit:&str)->Reply<baboon::Installation>{
    let selected: Option<PathBuf> = lock(&state.library)?
        .setting("baboonInstallation")
        .map_err(error)?;
    let mut candidates: Vec<PathBuf> = selected.into_iter().collect();
    for variable in ["LOCALAPPDATA", "PROGRAMFILES"] {
        if let Some(path) = std::env::var_os(variable) {
            let path = PathBuf::from(path);
            candidates.push(path.join("Baboon"));
            candidates.push(path.join("Programs/Baboon"));
        }
    }
    let mut last = None;
    for candidate in candidates {
        if candidate.join("Baboon.exe").is_file() {
            match baboon::inspect(&candidate, kit) {
                Ok(installation) => return Ok(installation),
                Err(e) => last = Some(e.to_string()),
            }
        }
    }
    Err(last.unwrap_or_else(||"Set up Baboon: choose the official Windows 0.3.2 portable folder containing Baboon.exe and its matching definitions folder".into()))
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Dashboard {
    installed: Option<baboon::Installation>,
    setup_issue: Option<String>,
    source_issue: Option<String>,
    compatible_kits: &'static [baboon::Kit],
    session_id: Option<String>,
    sessions: Vec<SessionSummary>,
    source_ready: bool,
    invader_qt_ready: bool,
    invader_source_ready: bool,
    invader_source_issue: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionSummary {
    id: String,
    tag: String,
    owner: String,
}
fn history_key(project: &str) -> String {
    format!("baboon-history-{project}")
}
fn latest_key(project: &str) -> String {
    format!("baboon-latest-{project}")
}
fn source_key(project: &str) -> String {
    format!("baboon-source-{project}")
}
pub(super) fn has_accepted_source(state: &AppState, project_id: &str) -> Reply<bool> {
    let active: Option<ActiveSource> = lock(&state.library)?.setting(&source_key(project_id)).map_err(error)?;
    Ok(active.is_some() || native_source_revisions::retained(state, project_id)?)
}
/// Procedural/cache rebuilds do not consume accepted native revisions. Refuse
/// that route before staging, rather than silently replacing authored tags.
pub(super) fn guard_regeneration(state: &AppState, project: &Project) -> Reply<()> {
    if native_source_revisions::retained(state,&project.id)? {
        return Err("This map retains native tool revisions. Use Build working tag edits; regenerating geometry would omit native edits and requires scenario/BSP preservation review.".into());
    }
    let active: Option<ActiveSource> = lock(&state.library)?
        .setting(&source_key(&project.id))
        .map_err(error)?;
    if active.is_some() {
        return Err("This map has retained native tag revisions. A regenerated build would omit those edits. Use Build working tag edits for the saved native source; geometry reimport requires native scenario/BSP review. Your source revisions and last compiled map are preserved.".into());
    }
    if has_running(&project.id)? {
        return Err("Close this map's Baboon editor before regenerating source. Keep or review its saved changes first.".into());
    }
    let history: Vec<SessionSummary> = lock(&state.library)?
        .setting(&history_key(&project.id))
        .map_err(error)?;
    if history.len() > 32 {
        return Err("Native handoff history exceeds its supported bound".into());
    }
    for item in history {
        let session = load(state, &item.id, &item.owner, &project.id)?;
        let external = root(state, &session.id)?.join("HCEEK/tags");
        let current = transaction::inventory(&external).map_err(error)?;
        if current != session.baseline && !matches_reviewed_project_fields(project, &session, &current) {
            return Err("An external tag editor has saved native changes that are not reconciled. Review or restore that handoff before regenerating this map. Existing source and compiled maps remain available.".into());
        }
    }
    Ok(())
}
// The exact external tag remains as recovery source. A normal build can
// consume the reviewed values only after all of them are saved in the project.
fn matches_reviewed_project_fields(project: &Project, session: &Session, current: &transaction::Inventory) -> bool {
    let Some(admission) = &session.project_field_admission else { return false; };
    current.get(&session.selected_tag) == Some(&admission.candidate_sha256)
        && current.len() == session.baseline.len()
        && session.baseline.iter().all(|(path, hash)|
            path == &session.selected_tag || current.get(path) == Some(hash))
        && !admission.fields.is_empty()
        && (admission.built || admission.fields.iter().all(|field| {
            let value = project.tag_edits.iter().find(|edit|
                edit.tag_id == admission.tag_id && edit.field_key == field.key);
            value.map_or(Some(field.original), |edit| edit.value.as_f64())
                .is_some_and(|value| value as f32 == field.after as f32)
        }))
}

// A successful CE build has consumed the exact reviewed save. Keep the private
// source for recovery without holding subsequent project edits or Undo open.
pub(super) fn record_ce_project_field_build(state: &AppState, project: &Project, build: &BuildRecord) -> Reply<()> {
    if build.status != "validated" || build.target != "gbx-custom"
        || build.project_fingerprint != project.fingerprint().map_err(error)?
    {
        return Ok(());
    }
    let history: Vec<SessionSummary> = lock(&state.library)?.setting(&history_key(&project.id)).map_err(error)?;
    for item in history {
        let mut session = load(state, &item.id, &item.owner, &project.id)?;
        if session.project_field_admission.as_ref().is_none_or(|admission| admission.built) {
            continue;
        }
        let external = root(state, &session.id)?.join("HCEEK/tags");
        let current = transaction::inventory(&external).map_err(error)?;
        if matches_reviewed_project_fields(project, &session, &current) {
            if let Some(admission) = &mut session.project_field_admission {
                admission.built = true;
            }
            save(state, &session)?;
        }
    }
    Ok(())
}

pub(super) fn working_source(
    state: &AppState,
    project: &Project,
    build_id: &str,
    default: &Path,
) -> Reply<PathBuf> {
    if let Some(selected)=native_source_revisions::selected(state,project,build_id)? {return Ok(selected);}
    let active: Option<ActiveSource> = lock(&state.library)?
        .setting(&source_key(&project.id))
        .map_err(error)?;
    let Some(active) = active else {
        return Ok(default.to_path_buf());
    };
    if active.project_id != project.id {
        return Err("Native source revision belongs to another map".into());
    }
    if active.fingerprint != project.fingerprint().map_err(error)?
        || active.parent_build_id != build_id
    {
        return Ok(default.to_path_buf());
    }
    uuid::Uuid::parse_str(&active.revision_id).map_err(error)?;
    let path = root(state, &active.session_id)?
        .join("revisions")
        .join(&active.revision_id)
        .join("tags");
    core::reject_links(&path).map_err(error)?;
    let marker = path.parent().unwrap().join("revision.json");
    core::reject_links(&marker).map_err(error)?;
    let stored: ActiveSource =
        serde_json::from_slice(&bounded_read(&marker, 16384)?).map_err(error)?;
    if stored.project_id != project.id
        || stored.revision_id != active.revision_id
        || stored.session_id != active.session_id
        || stored.fingerprint != active.fingerprint
        || stored.parent_build_id != build_id
        || !path.is_dir()
    {
        return Err("The accepted native working revision is unavailable. Its previous build is preserved; restore the handoff revision before rebuilding".into());
    }
    Ok(path)
}

/// QuickForge parents predate working-tags hash manifests. An accepted handoff
/// already owns a full immutable starting inventory; verify that exact copy
/// against the validated parent's tags before using changed-file validation.
/// Never turn the current edited tree into its own trusted baseline.
fn quickforge_compilation_baseline(
    state: &AppState,
    project: &Project,
    build: &BuildRecord,
    parent: &Path,
    source: &Path,
) -> Reply<Option<(transaction::Inventory, PathBuf)>> {
    let receipt_path = parent.join("quickforge-receipt.json");
    if !receipt_path.is_file() { return Ok(None); }
    let active: Option<ActiveSource> = lock(&state.library)?.setting(&source_key(&project.id)).map_err(error)?;
    if let Some(managed)=native_source_revisions::selected(state,project,&build.id)? {
        if fs::canonicalize(&managed).map_err(error)?!=source {
            return Err("Only the selected managed native revision may reuse its compiled parent inventory".into());
        }
        core::reject_links(&receipt_path).map_err(error)?;
        let receipt:core::forge_build::QuickForgeBuildReceipt=serde_json::from_slice(&bounded_read(&receipt_path,4*1024*1024)?).map_err(error)?;
        let fingerprint=project.fingerprint().map_err(error)?;
        if receipt.schema_version!=1||receipt.job_id!=build.id||receipt.project_id!=project.id||receipt.project_fingerprint!=fingerprint||receipt.status!="validated"||
            receipt.build.as_ref().is_none_or(|record|record.id!=build.id||record.sha256!=build.sha256||record.project_fingerprint!=fingerprint||record.status!="validated") {
            return Err("QuickForge parent receipt no longer proves the managed native revision's starting source".into());
        }
        let workspace=receipt.sources.ok_or("QuickForge parent source is unavailable")?.directory;
        core::reject_links(&workspace).map_err(error)?;let workspace=fs::canonicalize(workspace).map_err(error)?;
        if !workspace.starts_with(parent){return Err("QuickForge starting source escaped its validated job".into());}
        let starting=workspace.join("tags");
        let baseline=core::forge_build::verified_compiled_tags(parent,&starting).map_err(error)?;
        return Ok(Some((baseline,starting)));
    }
    let Some(active) = active else { return Ok(None); };
    let fingerprint = project.fingerprint().map_err(error)?;
    if active.project_id != project.id || active.parent_build_id != build.id || active.fingerprint != fingerprint {
        return Err("Accepted native source belongs to a different project revision".into());
    }
    let history: Vec<SessionSummary> = lock(&state.library)?.setting(&history_key(&project.id)).map_err(error)?;
    if history.len() > 32 { return Err("Native handoff history exceeds its supported bound".into()); }
    let known = history.iter().find(|item| item.id == active.session_id)
        .ok_or("Accepted native source has no recorded handoff ownership")?;
    let session = load(state, &active.session_id, &known.owner, &project.id)?;
    if session.parent_build_id != build.id || session.fingerprint != fingerprint || !session.revisions.contains(&active.revision_id) {
        return Err("Accepted native source does not match its starting handoff".into());
    }
    let selected = working_source(state, project, &build.id, &parent.join("workspace/tags"))?;
    if fs::canonicalize(selected).map_err(error)? != source {
        return Err("Only the selected accepted native revision may reuse its starting inventory".into());
    }
    core::reject_links(&receipt_path).map_err(error)?;
    let receipt: core::forge_build::QuickForgeBuildReceipt =
        serde_json::from_slice(&bounded_read(&receipt_path, 4 * 1024 * 1024)?).map_err(error)?;
    if receipt.schema_version != 1 || receipt.job_id != build.id || receipt.project_id != project.id
        || receipt.project_fingerprint != fingerprint || receipt.status != "validated"
        || receipt.build.as_ref().is_none_or(|record| record.id != build.id || record.sha256 != build.sha256
            || record.project_fingerprint != fingerprint || record.status != "validated") {
        return Err("QuickForge parent receipt no longer proves the starting native revision".into());
    }
    let workspace = receipt.sources.ok_or("QuickForge parent source is unavailable")?.directory;
    core::reject_links(&workspace).map_err(error)?;
    let workspace = fs::canonicalize(workspace).map_err(error)?;
    if !workspace.starts_with(parent) { return Err("QuickForge starting source escaped its validated job".into()); }
    let preserved = root(state, &session.id)?.join("baseline");
    let baseline = transaction::verified_starting_inventory(&preserved, &workspace.join("tags"), &session.initial_baseline).map_err(error)?;
    Ok(Some((baseline, preserved)))
}
/// Preserve the core compiler's parent-job containment boundary. Accepted
/// external revisions are copied into a fresh input below that validated job,
/// rather than making SDK or arbitrary cross-job folders compiler inputs.
pub(super) fn compilation_source(
    state: &AppState,
    project: &Project,
    build: &BuildRecord,
    tags: &Path,
    cancel: Arc<AtomicBool>,
) -> Reply<PathBuf> {
    uuid::Uuid::parse_str(&build.id).map_err(error)?;
    let parent = state.root.join("jobs").join(&build.id);
    core::reject_links(&parent).map_err(error)?;
    let parent = fs::canonicalize(&parent).map_err(error)?;
    core::reject_links(tags).map_err(error)?;
    let source = fs::canonicalize(tags).map_err(error)?;
    let recorded = working_tag_changes_native::source_baseline(&parent, &source, &project.id, build)?;
    let (baseline, starting) = if let Some(recorded) = recorded {
        (recorded, None)
    } else if let Some((verified, preserved)) = quickforge_compilation_baseline(state, project, build, &parent, &source)? {
        (verified, Some(preserved))
    } else { (Default::default(), None) };
    let current = transaction::inventory(&source).map_err(error)?;
    let mut health = core::native_tag_integrity::Cache::default()
        .scan(&source, &baseline, &current, u64::MAX)
        .map_err(error)?;
    native_tag_parser::Cache::default().scan(
        state,
        project,
        &source,
        starting.as_ref().map(|path| (path.as_path(), &baseline)),
        &baseline,
        &current,
        &mut health,
        usize::MAX,
    )?;
    if health.blocked() {
        return Err(format!("Native tag integrity check blocked compilation: {}. The last compiled map is preserved.",health.findings.iter().filter(|f|matches!(f.state.as_str(),"invalid"|"unverified"|"pending")).take(4).map(|f|format!("{}: {}",f.path,f.detail)).collect::<Vec<_>>().join("; ")));
    }
    if source.starts_with(&parent) {
        return Ok(source);
    }
    let selected = working_source(state, project, &build.id, &parent.join("workspace/tags"))?;
    if fs::canonicalize(selected).map_err(error)? != source {
        return Err("Only the accepted native revision may supply this compiler input".into());
    }
    let inputs = parent.join("native-inputs");
    core::reject_links(&inputs).map_err(error)?;
    fs::create_dir_all(&inputs).map_err(error)?;
    let output = inputs.join(uuid::Uuid::new_v4().to_string());
    transaction::fork(&source, &output, cancel).map_err(error)?;
    Ok(output)
}
fn handoff_source(state: &AppState, project: &Project, invader: bool) -> Reply<(BuildRecord, PathBuf)> {
    if invader {
        return runtime_workbench::current_editor_source(state, project);
    }
    let build = current_native_build(state, project)?;
    let tags = runtime_workbench::compiled_tags(state, project, &build)?;
    Ok((build, tags))
}

fn session_source(state: &AppState, project: &Project, session: &Session) -> Reply<(BuildRecord, PathBuf)> {
    let (build, tags) = handoff_source(state, project, session.invader_executable.is_some())?;
    if build.id != session.parent_build_id {
        return Err("The active source build changed. Prepare a fresh external editor copy.".into());
    }
    Ok((build, tags))
}

fn invader_qt(state: &AppState, project: &Project) -> Reply<(PathBuf, String)> {
    let directory = native_tag_parser::invader_directory(state, project)?;
    let (executable, hash, _) = dependency_install::pe_identity(&directory.join("invader-edit-qt.exe"))?;
    Ok((executable, hash))
}

#[tauri::command]
pub(super) async fn baboon_report(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: Option<String>,
) -> Reply<Dashboard> {
    let owner = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let (installed,setup_issue)=match installation(&state){Ok(i)=>(Some(i),None),Err(e)=>(None,Some(e))};
        let mut source_issue=None;let mut source_ready=false;let mut invader_qt_ready=false;let mut invader_source_ready=false;let mut invader_source_issue=None;let mut session_id=None;let mut sessions:Vec<SessionSummary>=vec![];
        if let Some(id)=project_id {
            check_document_owner(&state,&id,&owner)?;let p=lock(&state.library)?.get(&id).map_err(error)?;
            invader_qt_ready=invader_qt(&state,&p).is_ok();
            if invader_qt_ready {
                match handoff_source(&state, &p, true) {
                    Ok(_) => invader_source_ready = true,
                    Err(issue) => invader_source_issue = Some(issue),
                }
            }
            match current_native_build(&state,&p).and_then(|b|runtime_workbench::compiled_tags(&state,&p,&b)){Ok(_)=>source_ready=true,Err(e)=>source_issue=Some(format!("Baboon edits loose MCC H1 tags, not this preserved compiled cache. Build or convert this map to a validated MCC working tag tree first. {e}"))}
            let recent:Option<String>=lock(&state.library)?.setting(&latest_key(&id)).map_err(error)?;
            if let Some(id)=recent {if load(&state,&id,&owner,&p.id).is_ok(){session_id=Some(id);}}
            sessions=lock(&state.library)?.setting(&history_key(&p.id)).map_err(error)?;
            if sessions.len()>32{return Err("Native handoff history exceeds its supported bound".into());}
            sessions.retain(|s|s.owner==owner);
        }
        Ok(Dashboard{installed,setup_issue,source_issue,source_ready,invader_qt_ready,invader_source_ready,invader_source_issue,session_id,sessions,compatible_kits:baboon::KITS})
    }).await.map_err(error)?
}
#[tauri::command]
pub(super) async fn baboon_register(
    app: tauri::AppHandle,
    directory: PathBuf,
) -> Reply<baboon::Installation> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let installed = baboon::inspect(&directory, "HCEEK").map_err(error)?;
        lock(&state.library)?
            .set_setting("baboonInstallation", &Some(installed.directory.clone()))
            .map_err(error)?;
        Ok(installed)
    })
    .await
    .map_err(error)?
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Prepared {
    session_id: String,
    tag: String,
    files: usize,
    elapsed_ms: u128,
    detail: String,
}
#[tauri::command]
pub(super) async fn baboon_prepare(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: String,
    tag_id: Option<u32>,
    use_invader_qt: Option<bool>,
) -> Reply<Prepared> {
    let owner = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move||{
        let started=Instant::now();let state=app.state::<AppState>();check_document_owner(&state,&project_id,&owner)?;
        let p=lock(&state.library)?.get(&project_id).map_err(error)?;
        let use_invader_qt = use_invader_qt.unwrap_or(false);
        let (build, tags) = handoff_source(&state, &p, use_invader_qt)?;
        if use_invader_qt && tag_id.is_none() {
            return Err("Select the exact tag to edit in Invader Qt".into());
        }
        let invader = use_invader_qt.then(|| invader_qt(&state, &p)).transpose()?;
        let installed = (!use_invader_qt).then(|| installation(&state)).transpose()?;
        let fingerprint=p.fingerprint().map_err(error)?;
        let mut history:Vec<SessionSummary>=lock(&state.library)?.setting(&history_key(&project_id)).map_err(error)?;
        if history.len()>=32{return Err("This map retains 32 native handoffs. Select a previous handoff to review/recover it before preparing more; no source was deleted.".into());}
        let selected=if let Some(id)=tag_id {let inspection=if p.source.is_some(){inspect(&state,&p)?}else{Arc::new(maps::inspect_map(build.output.as_ref().ok_or("Validated build output is unavailable")?,None).map_err(error)?)};let tag=inspection.tags.iter().find(|t|t.id==id).ok_or("Selected tag is no longer in this map")?;format!("{}.{}",tag.path.replace('\\',"/"),core::tag_exchange::extension(&tag.class).map_err(error)?)}else{format!("{}.scenario",p.scenario_path().map_err(error)?)};
        let relative=core::safe_relative(&selected).map_err(error)?;
        baboon::launch_arguments("HCEEK",&tags,&tags.join(&relative)).map_err(error)?;
        let id=uuid::Uuid::new_v4().to_string();let directory=root(&state,&id)?;fs::create_dir(&directory).map_err(error)?;
        let cancel=Arc::new(AtomicBool::new(false));
        let baseline=transaction::fork(&tags,&directory.join("baseline"),cancel.clone()).map_err(error)?;
        let kit=directory.join("HCEEK");fs::create_dir(&kit).map_err(error)?;
        if transaction::fork(&directory.join("baseline"),&kit.join("tags"),cancel).map_err(error)?!=baseline {return Err("The native source fork did not preserve its baseline".into());}
        let (invader_executable, executable_sha256, definitions_sha256) = if let Some(installed) = installed {
            baboon::prepare_instance(&installed, &directory.join("editor"), &kit).map_err(error)?;
            (None, installed.executable_sha256, installed.definitions_sha256)
        } else {
            let (path, hash) = invader.ok_or("The selected editor is unavailable")?;
            (Some(path), hash, String::new())
        };
        if lock(&state.library)?.get(&project_id).map_err(error)?.fingerprint().map_err(error)?!=fingerprint {return Err("The map changed while preparing Baboon. Its source copies remain available; prepare the current saved revision again".into());}
        let session=Session{schema_version:1,id:id.clone(),owner,project_id:project_id.clone(),fingerprint,parent_build_id:build.id,selected_tag:selected.clone(),initial_baseline:baseline.clone(),baseline,revisions:vec![],executable_sha256,definitions_sha256,project_field_admission:None,invader_executable};
        save(&state,&session)?;
        history.push(SessionSummary{id:id.clone(),tag:selected.clone(),owner:session.owner.clone()});
        lock(&state.library)?.set_setting(&history_key(&project_id),&history).map_err(error)?;
        lock(&state.library)?.set_setting(&latest_key(&project_id),&Some(id.clone())).map_err(error)?;
        Ok(Prepared{session_id:id,tag:selected,files:session.baseline.len(),elapsed_ms:started.elapsed().as_millis(),detail:"Prepared a private edit tree and unchanged baseline. Save in the external editor, then review supported values or keep the complete working revision.".into()})
    }).await.map_err(error)?
}
fn watched(state: &AppState, session: &Session) -> Reply<Arc<Mutex<Watched>>> {
    if let Some(watch) = lock(registry())?.get(&session.id).cloned() {
        lock(&watch)?.touched = Instant::now();
        return Ok(watch);
    }
    let tags = root(state, &session.id)?.join("HCEEK/tags");
    let (watcher, dirty, resync, paths) = working_tag_changes_native::observe(&tags)?;
    let monitor = TagChangeMonitor::new(&tags, Some(session.baseline.clone())).map_err(error)?;
    let watch = Arc::new(Mutex::new(Watched {
        project_id: session.project_id.clone(),
        monitor,
        _watcher: watcher,
        dirty,
        resync,
        paths,
        started: Instant::now(),
        touched: Instant::now(),
        integrity: Default::default(),
        parser: Default::default(),
        child: None,
    }));
    let mut registry = lock(registry())?;
    registry.retain(|_, watched| {
        watched.lock().map_or(true, |mut w| {
            w.touched.elapsed() < Duration::from_secs(120)
                || w.child
                    .as_mut()
                    .is_some_and(|child| child.try_wait().map_or(true, |status| status.is_none()))
        })
    });
    if registry.len() >= 8 {
        return Err("Eight native editor handoffs are active. Close an unused editor and switch away from that handoff/map for two minutes before starting another. Hiding controls keeps the current handoff monitored. All source history is retained.".into());
    }
    Ok(registry.entry(session.id.clone()).or_insert(watch).clone())
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Poll {
    session_id: String,
    tag: String,
    running: bool,
    process_id: Option<u32>,
    changes: TagChanges,
    revisions: Vec<String>,
    integrity: core::native_tag_integrity::Report,
    writer_context: String,
    writer_evidence: native_save_evidence::SaveEvidence,
    editor_name: String,
}
fn poll(state: &AppState, session: &Session) -> Reply<Poll> {
    let watched = watched(state, session)?;
    let mut watch = lock(&watched)?;
    watch.monitor.audit_background().map_err(error)?;
    let changed = {
        let mut paths = lock(&watch.paths)?;
        std::mem::take(&mut *paths)
    };
    watch.monitor.mark_changed(changed).map_err(error)?;
    let dirty = watch.dirty.swap(false, Ordering::AcqRel);
    let rehash = watch.resync.swap(false, Ordering::AcqRel);
    if dirty || rehash || watch.monitor.report().status == "saving" {
        let now = watch.started.elapsed().as_millis().min(u64::MAX as u128) as u64;
        watch.monitor.scan(now, rehash).map_err(error)?;
    }
    let running = if let Some(child) = watch.child.as_mut() {
        child.try_wait().map_err(error)?.is_none()
    } else {
        false
    };
    let mut integrity = if watch.monitor.report().status == "saving" {
        core::native_tag_integrity::Report {
            pending_files: 1,
            ..Default::default()
        }
    } else {
        let Watched {
            integrity, monitor, ..
        } = &mut *watch;
        integrity
            .scan(
                monitor.root(),
                monitor.baseline_hashes(),
                monitor.accepted_hashes(),
                64 * 1024 * 1024,
            )
            .map_err(error)?
    };
    if watch.monitor.report().status != "saving" {
        let Watched {
            parser, monitor, ..
        } = &mut *watch;
        let starting = root(state, &session.id)?.join("baseline");
        let project = lock(&state.library)?
            .get(&session.project_id)
            .map_err(error)?;
        parser.scan(
            state,
            &project,
            monitor.root(),
            if session.initial_baseline.is_empty() {
                None
            } else {
                Some((&starting, &session.initial_baseline))
            },
            monitor.baseline_hashes(),
            monitor.accepted_hashes(),
            &mut integrity,
            2,
        )?;
    }
    let editor_name = if session.invader_executable.is_some() { "Invader Qt" } else { "Baboon" };
    let writer_context=format!("{editor_name} handoff{}; actual writer unconfirmed. Other programs can also write this folder. Filesystem notifications supply no writer PID.",watch.child.as_ref().map(|c|format!(" · last launched PID {}",c.id())).unwrap_or_default());
    Ok(Poll {
        session_id: session.id.clone(),
        tag: session.selected_tag.clone(),
        running,
        process_id: watch.child.as_ref().map(Child::id),
        changes: watch.monitor.report(),
        revisions: session.revisions.clone(),
        integrity,
        writer_context,
        editor_name: editor_name.into(),
        writer_evidence: native_save_evidence::collect(&watch.monitor, vec![native_save_evidence::ToolAssociation {
            tool: editor_name.into(),
            version: if session.invader_executable.is_some() { "Prepared binary fingerprint" } else { "0.3.2 (prepared reviewed binary)" }.into(),
            executable: session.invader_executable.clone().unwrap_or(root(state, &session.id)?.join("editor/Baboon.exe")),
            executable_sha256: session.executable_sha256.clone(),
            process_id: watch.child.as_ref().map(Child::id),
            basis: if watch.child.is_some() { "Associated prepared handoff and last Spark-launched process; actual writer unconfirmed" } else { "Prepared handoff only; no Spark-observed launch in this watch, actual writer unknown" }.into(),
        }]),
    })
}
#[tauri::command]
pub(super) async fn baboon_poll(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: String,
    session_id: String,
) -> Reply<Poll> {
    let owner = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        check_document_owner(&state, &project_id, &owner)?;
        let session = load(&state, &session_id, &owner, &project_id)?;
        poll(&state, &session)
    })
    .await
    .map_err(error)?
}
#[tauri::command]
pub(super) async fn baboon_launch(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: String,
    session_id: String,
) -> Reply<Poll> {
    let owner = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        if !cfg!(windows) {
            return Err("This verified Baboon launch route currently requires Windows".into());
        }
        let state = app.state::<AppState>();
        check_document_owner(&state, &project_id, &owner)?;
        let session = load(&state, &session_id, &owner, &project_id)?;
        let p = lock(&state.library)?.get(&project_id).map_err(error)?;
        if p.fingerprint().map_err(error)? != session.fingerprint {
            return Err(
                "Saved map changed; keep the previous handoff and prepare this revision again"
                    .into(),
            );
        }
        let _ = session_source(&state, &p, &session)?;
        let directory = root(&state, &session.id)?;
        let tags = directory.join("HCEEK/tags");
        let selected = core::safe_relative(&session.selected_tag).map_err(error)?;
        // Reuse the established path and class checks before launching either editor.
        let baboon_arguments = baboon::launch_arguments("HCEEK", &tags, &tags.join(&selected)).map_err(error)?;
        let mut command = if let Some(expected) = &session.invader_executable {
            let (executable, hash) = invader_qt(&state, &p)?;
            if &executable != expected || hash != session.executable_sha256 {
                return Err("Invader Qt changed since the working copy was prepared. Prepare it again.".into());
            }
            // Invader Qt resolves a filesystem tag against its working tree.
            // Its Windows launcher needs the ordinary spelling of both checked paths.
            let mut command = Command::new(core::runtime::process_path(&executable).map_err(error)?);
            command.current_dir(core::runtime::process_path(&directory).map_err(error)?)
                .args(["-t", "HCEEK/tags", "-P"])
                .arg(format!("HCEEK/tags/{}", session.selected_tag));
            command
        } else {
            let editor = baboon::inspect(&directory.join("editor"), "HCEEK").map_err(error)?;
            if editor.executable_sha256 != session.executable_sha256 ||
                editor.definitions_sha256 != session.definitions_sha256 {
                return Err("The prepared editor or definitions changed; prepare a new verified handoff".into());
            }
            let mut command = Command::new(editor.executable);
            command.current_dir(editor.directory).args(baboon_arguments);
            command
        };
        let watched = watched(&state, &session)?;
        let mut watch = lock(&watched)?;
        if watch
            .child
            .as_mut()
            .is_some_and(|c| c.try_wait().ok().flatten().is_none())
        {
            return Err("This handoff already has a running editor window".into());
        }
        watch.child = Some(command.stdin(std::process::Stdio::null()).spawn().map_err(error)?);
        drop(watch);
        poll(&state, &session)
    })
    .await
    .map_err(error)?
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Reconciled {
    accepted: bool,
    review: transaction::Review,
    source: Option<PathBuf>,
    reason: String,
}
#[tauri::command]
pub(super) async fn baboon_reconcile(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: String,
    session_id: String,
) -> Reply<Reconciled> {
    let owner = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move||{
        let _source_guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        studio_native_source::require_unshared(&app.state::<AppState>(),&project_id)?;
        let state=app.state::<AppState>();check_document_owner(&state,&project_id,&owner)?;let mut session=load(&state,&session_id,&owner,&project_id)?;
        let p=lock(&state.library)?.get(&project_id).map_err(error)?;if p.fingerprint().map_err(error)?!=session.fingerprint{return Err("The saved map revision changed. Both sources remain available; review against the current map before rebuilding".into());}
        let observed=poll(&state,&session)?;
        if observed.changes.status=="saving" {return Err("Baboon is still saving. Wait for the stable saved change before keeping a revision".into());}
        if observed.integrity.blocked(){return Err(format!("Native tag integrity check failed or is pending. Review the live warning and restore/re-save the affected file before keeping it. {}",observed.writer_context));}
        let (build, current)=session_source(&state,&p,&session)?;
        let directory=root(&state,&session.id)?;let external=directory.join("HCEEK/tags");let working=transaction::inventory(&current).map_err(error)?;let edited=transaction::inventory(&external).map_err(error)?;
        let watched=watched(&state,&session)?;if lock(&watched)?.monitor.accepted_hashes()!=&edited {return Err("The external source changed after its stable observation; scan it again before keeping the revision".into());}
        let review=transaction::compare(&session.baseline,&working,&edited);
        if review.conflicts>0 || review.protected_changes>0 {return Ok(Reconciled{accepted:false,review,source:None,reason:"Both revisions are preserved. Conflicting files and scenario/BSP/collision/script changes need native review; Spark has not applied or repaired them.".into()});}
        if review.changes.is_empty(){return Ok(Reconciled{accepted:false,review,source:None,reason:"No new external changes to keep.".into()});}
        if session.revisions.len()>=100{return Err("This handoff retains 100 revisions. Start a fresh handoff; all previous sources remain preserved".into());}
        let revision=uuid::Uuid::new_v4().to_string();let parent=directory.join("revisions");fs::create_dir_all(&parent).map_err(error)?;let revision_root=parent.join(&revision);fs::create_dir(&revision_root).map_err(error)?;let output=revision_root.join("tags");
        transaction::reconcile(&session.baseline,&current,&external,&output,&working,&edited,false,Arc::new(AtomicBool::new(false))).map_err(error)?;
        if lock(&state.library)?.get(&project_id).map_err(error)?.fingerprint().map_err(error)?!=session.fingerprint{return Err("Map changed during reconciliation. The new source fork is retained but has not replaced the working source".into());}
        let active=ActiveSource{project_id:project_id.clone(),session_id:session.id.clone(),revision_id:revision.clone(),fingerprint:session.fingerprint.clone(),parent_build_id:build.id};
        project::atomic_write(&revision_root.join("revision.json"),&serde_json::to_vec_pretty(&active).map_err(error)?,false).map_err(error)?;
        session.revisions.push(revision);session.baseline=edited;save(&state,&session)?;
        lock(&state.library)?.set_setting(&source_key(&project_id),&Some(active)).map_err(error)?;
        // Refresh this source's baseline without changing any native tag bytes.
        lock(&watched)?.monitor.keep_observed_baseline().map_err(error)?;
        Ok(Reconciled{accepted:true,review,source:Some(output),reason:"Kept a new native working revision. Existing placements, external files, source tags and the last compiled map are preserved. Close native editors, then Build working tag edits.".into()})
    }).await.map_err(error)?
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ProjectFieldReview {
    session_id: String,
    revision: u64,
    project_id: String,
    source_sha256: String,
    tag_id: u32,
    tag: String,
    fields: Vec<ProjectFieldValue>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectFieldValue {
    key: String,
    label: String,
    before: f64,
    after: f64,
    original: f64,
    unit: String,
}

fn reviewed_project_fields(
    project: &Project,
    tag: &maps::Tag,
    baseline: &str,
    candidate: &str,
) -> Reply<Vec<ProjectFieldValue>> {
    use spark_core::native_operations::number;

    let mut reviewed = Vec::new();
    for (key, native_key) in core::build::NATIVE_PROJECT_NUMBER_FIELDS {
        let Some(field) = tag.fields.iter().find(|field| field.key == key && field.kind == "f32") else {
            continue;
        };
        let before = number(baseline, native_key).map_err(error)?;
        let after = number(candidate, native_key).map_err(error)?;
        if before == after {
            continue;
        }
        let original = field.value.as_f64().ok_or("Spark source field is not numeric")?;
        let saved = project.tag_edits.iter().find(|value| value.tag_id == tag.id && value.field_key == key)
            .map_or(&field.value, |value| &value.value).as_f64().ok_or("Spark's saved field is not numeric")?;
        // The native field listing can round values. Match Float32 identity or
        // account for at most half of its six-decimal display step.
        if before as f32 != saved as f32 && (before - saved).abs() > 0.0000005 {
            return Err(format!("{} differs between the starting native source and the saved map. Review the loose tag separately.", field.label));
        }
        if after < field.min || after > field.max {
            return Err(format!("{} is outside Spark's supported range", field.label));
        }
        let after = f64::from(after as f32);
        if after as f32 != saved as f32 {
            reviewed.push(ProjectFieldValue {
                key: key.into(), label: field.label.clone(), before: saved, after, original, unit: field.unit.clone(),
            });
        }
    }
    Ok(reviewed)
}

#[cfg(test)]
mod project_field_tests {
    use super::*;

    #[test]
    fn project_build_admission_pins_the_reviewed_save_and_all_project_values() {
        let tag = "weapons/test.weapon".to_owned();
        let other = "weapons/other.weapon".to_owned();
        let baseline = transaction::Inventory::from([(tag.clone(), "starting".into()), (other.clone(), "unchanged".into())]);
        let mut session = Session {
            schema_version: 1, id: String::new(), owner: String::new(), project_id: String::new(),
            fingerprint: String::new(), parent_build_id: String::new(), selected_tag: tag.clone(),
            initial_baseline: baseline.clone(), baseline, revisions: vec![],
            executable_sha256: String::new(), definitions_sha256: String::new(), invader_executable: None,
            project_field_admission: Some(ProjectFieldAdmission {
                candidate_sha256: "reviewed".into(), tag_id: 1, built: false,
                fields: vec![ProjectFieldValue { key: "ready-time".into(), label: "Ready time".into(),
                    before: 0., after: 2., original: 0., unit: "seconds".into() }],
            }),
        };
        let mut current = session.baseline.clone();
        current.insert(tag, "reviewed".into());
        let mut project = Project::new("Loose tag fixture");
        assert!(!matches_reviewed_project_fields(&project, &session, &current));
        project.tag_edits.push(core::project::TagEdit { tag_id: 1, field_key: "ready-time".into(), value: 2.into() });
        assert!(matches_reviewed_project_fields(&project, &session, &current));
        session.project_field_admission.as_mut().unwrap().built = true;
        project.tag_edits.clear();
        assert!(matches_reviewed_project_fields(&project, &session, &current));
        let mut changed_again = current.clone();
        changed_again.insert(session.selected_tag.clone(), "new save".into());
        assert!(!matches_reviewed_project_fields(&project, &session, &changed_again));
        current.insert(other, "unreviewed".into());
        assert!(!matches_reviewed_project_fields(&project, &session, &current));
    }

    #[test]
    fn loose_tag_review_imports_only_supported_values_and_refuses_a_conflict() {
        let project = Project::new("Loose tag fixture");
        let tag: maps::Tag = serde_json::from_value(serde_json::json!({
            "id": 1, "index": 1, "class": "weap", "path": "weapons/test", "dataOffset": 256,
            "external": false, "references": [],
            "fields": [
                {"key":"bounding-radius","label":"Bounding radius","offset":260,"kind":"f32",
                    "value":0.6000000238418579,"min":0,"max":10000,"unit":"world units","targetClass":null},
                {"key":"ready-time","label":"Ready time","offset":1080,"kind":"f32",
                    "value":1.0,"min":0,"max":300,"unit":"seconds","targetClass":null}
            ]
        })).unwrap();
        let before = "bounding_radius (0.600000) float32\nready_time (1) float32\nother (7) uint32";
        let after = "bounding_radius (0.75) float32\nready_time (2) float32\nother (9) uint32";
        let reviewed = reviewed_project_fields(&project, &tag, before, after).unwrap();
        assert_eq!(reviewed.iter().map(|field| (field.key.as_str(), field.after)).collect::<Vec<_>>(),
            vec![("bounding-radius", 0.75), ("ready-time", 2.)]);
        assert!(reviewed_project_fields(&project, &tag, before, &after.replace("(2)", "(301)")).is_err());
        let mut conflicting = project;
        conflicting.tag_edits.push(core::project::TagEdit { tag_id: 1, field_key: "ready-time".into(), value: 3.into() });
        assert!(reviewed_project_fields(&conflicting, &tag, before, after).unwrap_err().contains("saved map"));
    }
}

#[tauri::command]
pub(super) async fn baboon_review_project_fields(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: String,
    session_id: String,
    tag_id: u32,
) -> Reply<ProjectFieldReview> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let _source = native_operations_native::source_guard()?;
        let state = app.state::<AppState>();
        native_operations_native::require_idle(&state)?;
        check_document_owner(&state, &project_id, &owner)?;
        studio_native_source::require_unshared(&state, &project_id)?;
        let mut session = load(&state, &session_id, &owner, &project_id)?;
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        if project.fingerprint().map_err(error)? != session.fingerprint {
            return Err("The saved project changed since preparing this handoff. Open a fresh working copy for project-field review.".into());
        }
        let inspection = inspect(&state, &project)?;
        let tag = inspection.tags.iter().find(|tag| tag.id == tag_id && !tag.external)
            .ok_or("Select the embedded tag that was sent to the editor")?;
        let relative = format!("{}.{}", tag.path.replace('\\', "/"), core::tag_exchange::extension(&tag.class).map_err(error)?);
        if !relative.eq_ignore_ascii_case(&session.selected_tag) {
            return Err("This handoff belongs to another tag. Select the exact tag sent to the editor.".into());
        }
        let observed = poll(&state, &session)?;
        if observed.changes.status == "saving" || observed.integrity.blocked() {
            return Err("Wait for the stable save and a completed integrity check before reviewing fields.".into());
        }
        let watch = watched(&state, &session)?;
        let accepted = lock(&watch)?.monitor.accepted_hashes().get(&session.selected_tag).cloned()
            .ok_or("The external tag is missing from the stable save")?;
        let initial = session.initial_baseline.get(&session.selected_tag)
            .ok_or("This handoff has no verified starting tag")?;
        let root = root(&state, &session_id)?;
        let baseline = root.join("baseline");
        let candidate = root.join("HCEEK/tags");
        let path = core::safe_relative(&session.selected_tag).map_err(error)?;
        let (_, current) = session_source(&state, &project, &session)?;
        let hash_at = |root: &Path| -> Reply<String> {
            let file = root.join(&path);
            core::reject_links(&file).map_err(error)?;
            maps::hash_file(&file).map_err(error)
        };
        if hash_at(&current)? != *initial || hash_at(&baseline)? != *initial {
            return Err("The native source has changed since this editor was prepared. Review both source revisions separately.".into());
        }
        if hash_at(&candidate)? != accepted {
            return Err("The external tag changed during review. Wait for the stable save.".into());
        }
        native_operations_native::verify_bytes(&candidate, &session.selected_tag, &accepted)?;
        let before = native_operations_native::fields(&state, &project, &baseline, &session.selected_tag)?;
        let after = native_operations_native::fields(&state, &project, &candidate, &session.selected_tag)?;
        let fields = reviewed_project_fields(&project, tag, &before, &after)?;
        if hash_at(&candidate)? != accepted || hash_at(&baseline)? != *initial || hash_at(&current)? != *initial ||
            lock(&state.library)?.get(&project_id).map_err(error)?.fingerprint().map_err(error)? != session.fingerprint {
            return Err("The working source or saved project changed during review. Review the latest save again.".into());
        }
        session.project_field_admission = (!fields.is_empty()).then(|| ProjectFieldAdmission {
            candidate_sha256: accepted, tag_id, fields: fields.clone(), built: false,
        });
        save(&state, &session)?;
        Ok(ProjectFieldReview {
            session_id,
            revision: observed.changes.revision,
            project_id,
            source_sha256: inspection.sha256.clone(),
            tag_id,
            tag: session.selected_tag,
            fields,
        })
    }).await.map_err(error)?
}

pub(super) fn has_running(project_id: &str) -> Reply<bool> {
    // Session membership is checked through receipts by callers; this prevents a
    // new compiler job while a handoff process is still saving its private fork.
    let watches: Vec<_> = lock(registry())?.values().cloned().collect();
    for watch in watches {
        let mut w = lock(&watch)?;
        if w.project_id != project_id {
            continue;
        }
        if let Some(child) = w.child.as_mut() {
            if child.try_wait().map_err(error)?.is_none() {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

#[tauri::command]
pub(super) async fn baboon_restore_start(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    project_id: String,
    session_id: String,
) -> Reply<String> {
    let owner = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move||{
        let _source_guard=native_operations_native::source_guard()?;
        native_operations_native::require_idle(&app.state::<AppState>())?;
        studio_native_source::require_unshared(&app.state::<AppState>(),&project_id)?;
        let state=app.state::<AppState>();check_document_owner(&state,&project_id,&owner)?;
        let mut session=load(&state,&session_id,&owner,&project_id)?;
        let p=lock(&state.library)?.get(&project_id).map_err(error)?;
        if p.fingerprint().map_err(error)?!=session.fingerprint{return Err("Open the matching saved project revision before restoring this native source. Both sources and old builds remain preserved.".into());}
        if session.revisions.len()>=100{return Err("Native revision history is full; previous sources remain available.".into());}
        let (build, _)=session_source(&state,&p,&session)?;
        let directory=root(&state,&session_id)?;
        let revision=uuid::Uuid::new_v4().to_string();let parent=directory.join("revisions");fs::create_dir_all(&parent).map_err(error)?;
        let revision_root=parent.join(&revision);fs::create_dir(&revision_root).map_err(error)?;
        if session.initial_baseline.is_empty()||transaction::inventory(&directory.join("baseline")).map_err(error)?!=session.initial_baseline{return Err("Starting source has no matching immutable hash inventory. It was not restored; preserve the files and prepare a new verified handoff.".into());}transaction::fork(&directory.join("baseline"),&revision_root.join("tags"),Arc::new(AtomicBool::new(false))).map_err(error)?;
        if lock(&state.library)?.get(&project_id).map_err(error)?.fingerprint().map_err(error)?!=session.fingerprint{return Err("Project changed while restoring. The restoration copy remains available but was not selected.".into());}
        let active=ActiveSource{project_id:project_id.clone(),session_id:session.id.clone(),revision_id:revision.clone(),fingerprint:session.fingerprint.clone(),parent_build_id:build.id};
        project::atomic_write(&revision_root.join("revision.json"),&serde_json::to_vec_pretty(&active).map_err(error)?,false).map_err(error)?;
        session.revisions.push(revision);save(&state,&session)?;
        lock(&state.library)?.set_setting(&source_key(&project_id),&Some(active)).map_err(error)?;
        Ok("Restored the starting native source into a new working revision. The later source revisions, Baboon edits and previous compiled map remain available.".into())
    }).await.map_err(error)?
}
