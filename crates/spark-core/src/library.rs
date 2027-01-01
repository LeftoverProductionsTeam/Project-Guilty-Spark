use crate::{
    invalid, maps,
    project::{self, Project, Source},
    Result,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
};

fn disconnect_local_tools(project: &mut Project) {
    for target in &mut project.build_targets {
        target.hek_directory = None;
        target.tags_directory = None;
        target.invader_directory = None;
        target.ce_compatible_tagset = false;
    }
}

/// Consume a detached snapshot. Managed saves retain their local connections.
pub fn export_descriptor(root: &Path, path: &Path, mut snapshot: Project) -> Result<()> {
    crate::reject_links(path)?;
    let Some(parent) = path.parent() else { return invalid("Choose a file outside the project library"); };
    let destination = fs::canonicalize(parent)?;
    let projects = fs::canonicalize(root)?.join("projects");
    if destination.starts_with(&projects) || (cfg!(windows) &&
        Path::new(&destination.to_string_lossy().to_lowercase()).starts_with(projects.to_string_lossy().to_lowercase())) {
        return invalid("Export outside the project library to keep your local build settings.");
    }
    disconnect_local_tools(&mut snapshot);
    project::save_project(path, &snapshot)
}

// Try adjacent originals first. Only a missing MCC map can use the local installation.
// Existing hash and format checks still run before any project is admitted.
fn resolve_missing_input(descriptor:&Path, input:&mut PathBuf, mcc:Option<&Path>)->Result<()> {
    match fs::symlink_metadata(&*input) {
        Ok(_) => return Ok(()),
        Err(e) if e.kind()==std::io::ErrorKind::NotFound => (),
        Err(e) => return Err(e.into()),
    }
    let Some(name)=input.file_name() else{return invalid("Missing project input filename");};
    let adjacent=descriptor.with_file_name(name);
    validate_local_input_path(&adjacent)?;
    crate::reject_links(&adjacent)?;
    if matches!(fs::symlink_metadata(&adjacent),Err(e) if e.kind()==std::io::ErrorKind::NotFound)
        && input.extension().is_some_and(|ext|ext.eq_ignore_ascii_case("map")) {
        if let Some(root)=mcc {
            let installed=root.join("maps").join(name);
            validate_local_input_path(&installed)?;
            crate::reject_links(&installed)?;
            if installed.is_file() {
                *input=installed;
                return Ok(());
            }
        }
    }
    if !adjacent.is_file() {
        return invalid(format!("Place the original {} beside the .gsproject file and open the project again.",name.to_string_lossy()));
    }
    *input=adjacent;
    Ok(())
}

// Never mix files from two installations. A missing folder can be replaced
// only as a unit, with the descriptor's original resource hashes intact.
fn reconnect_descriptor_resources(descriptor:&Path, source:&mut Source, mcc:Option<&Path>)->Result<()> {
    let replacement=|directory:&Path, folder:&str|->Result<Option<PathBuf>>{
        match fs::symlink_metadata(directory) {
            Ok(_) => Ok(None),
            Err(e) if e.kind()==std::io::ErrorKind::NotFound => {
                if let Some(root)=mcc {
                    let installed=root.join(folder);
                    validate_local_input_path(&installed)?;
                    crate::reject_links(&installed)?;
                    if installed.is_dir(){return Ok(Some(fs::canonicalize(installed)?));}
                }
                let Some(parent)=descriptor.parent() else{return invalid("Open the project from a local folder");};
                validate_local_input_path(parent)?;
                crate::reject_links(parent)?;
                Ok(Some(fs::canonicalize(parent)?))
            }
            Err(e) => Err(e.into()),
        }
    };
    if !source.resource_sha256.is_empty() {
        if let Some(directory)=&mut source.resource_directory {
            // import_project_admitted checks the full set before importing.
            let folder=if source.resource_sha256.contains_key("mcc-textures"){"prebuild/paks"}else{"maps"};
            if let Some(local)=replacement(directory,folder)? {*directory=local;}
        }
    }
    if let Some(audio)=&mut source.audio_resources {
        if let Some(local)=replacement(&audio.directory,"sound/pc")? {
            audio.validate(source.cache_version)?;
            let actual=if audio.kind=="classic" {
                crate::mcc_audio::pin_classic(&local)
            } else {
                crate::mcc_audio::pin_mcc(&local)
            }.map_err(|e|crate::SparkError::Invalid(format!(
                "Check the matching sound files in {} and try again. {e}",local.display()
            )))?;
            if actual.sha256!=audio.sha256 {
                return invalid("The selected sound files differ from the originals. Use the same game edition and version.");
            }
            *audio=actual;
        }
    }
    Ok(())
}

pub fn validate_local_input_path(path:&Path)->Result<()> {
    let text=path.to_string_lossy();
    let normalized=text.replace('/',"\\");
    let bytes=normalized.as_bytes();
    let local_verbatim=normalized.starts_with("\\\\?\\") && bytes.len()>=7 && bytes[4].is_ascii_alphabetic() && bytes[5]==b':' && bytes[6]==b'\\';
    let device_component=normalized.split('\\').any(|part| {
        let part=part.trim_end_matches(['.',' ']);let stem=part.split('.').next().unwrap_or("").to_ascii_uppercase();
        ["CON","PRN","AUX","NUL","COM1","COM2","COM3","COM4","COM5","COM6","COM7","COM8","COM9","LPT1","LPT2","LPT3","LPT4","LPT5","LPT6","LPT7","LPT8","LPT9"].contains(&stem.as_str()) || (part.contains(':')&&!(part.len()==2&&part.as_bytes()[0].is_ascii_alphabetic()&&part.as_bytes()[1]==b':'))
    });
    if !path.is_absolute() || text.len()>32767 || device_component || text.contains("://") ||
        (normalized.starts_with("\\\\")&&!local_verbatim) ||
        normalized.starts_with("\\??\\") || normalized.to_ascii_lowercase().starts_with("\\device\\") {
        return invalid("Project descriptor references a network, device or relative location. No referenced input was opened. Rebind the source, resources and assets to reviewed local absolute paths, then import again");
    }
    #[cfg(windows)]
    {
        #[link(name="kernel32")] unsafe extern "system" {fn GetDriveTypeW(root:*const u16)->u32;}
        let drive=if local_verbatim {bytes[4]}else{bytes[0]};
        let root=[drive as u16,b':' as u16,b'\\' as u16,0];
        if unsafe{GetDriveTypeW(root.as_ptr())}==4 {return invalid("Project descriptor references a mapped network drive. Rebind inputs to reviewed local files before importing");}
    }
    Ok(())
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryEntry {
    pub id: String,
    pub title: String,
    pub engine: String,
    pub version: Option<u32>,
    pub sha256: Option<String>,
    pub modified_at: String,
    pub creator: String,
    pub tag_count: usize,
    pub object_count: usize,
    pub status: String,
    pub project_path: PathBuf,
    pub scenario_type: Option<u16>,
    #[serde(default,skip_serializing_if="std::ops::Not::not")]
    pub session_only: bool,
}
#[derive(Clone, Copy, PartialEq, Eq)]
enum MapReuse { Never, EditableProject, NativeAssetSource }
// A runtime-map picker identifies raw content, not an arbitrary edited project
// sharing its original cache hash. Reuse the existing native-input fingerprint
// so geometry, tag and placement drafts never shadow the selected donor.
fn matches_native_asset_source(project:&Project,inspection:&maps::MapInspection,path:&Path)->Result<bool>{
    let Some(source)=&project.source else{return Ok(false)};
    if source.sha256!=inspection.sha256||source.original_path!=fs::canonicalize(path)?{return Ok(false);}
    let mut original=Project::new(&project.title);original.source=project.source.clone();original.scene=inspection.objects.clone();
    Ok(project.fingerprint()?==original.fingerprint()?)
}
/// The existing build-history response is also the bounded compiler metadata
/// retained by the production RAM-first workspace. It is not an authored Save.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all="camelCase")]
pub struct ProjectBuildHistory {
    pub project_id:String,
    pub source_sha256:Option<String>,
    pub builds:Vec<crate::project::BuildRecord>,
}
pub struct Library {
    pub root: PathBuf,
    db: Connection,
    session_only: bool,
    /// The production workbench keeps editable documents in the existing RAM
    /// backend. The outer connection retains settings and explicitly saved
    /// projects; it is never used as an implicit autosave destination.
    session: Option<Box<Library>>,
}
impl Library {
    pub fn open(root: &Path) -> Result<Self> {
        crate::reject_links(root)?;
        crate::storage::reject_obsolete_repository_output(root)?;
        fs::create_dir_all(root)?;
        let db = Connection::open(root.join("library.sqlite3"))?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.execute_batch("CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, summary TEXT NOT NULL); CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL); PRAGMA user_version=1;")?;
        db.execute_batch("CREATE TABLE IF NOT EXISTS asset_source_indexes(
            id TEXT PRIMARY KEY, revision TEXT NOT NULL, entries TEXT NOT NULL,
            bytes INTEGER NOT NULL, updated INTEGER NOT NULL
        )")?;
        Self::prepare_previews(&db)?;
        Ok(Self {
            root: root.into(),
            db,
            session_only: false,
            session: None,
        })
    }
    /// Opt-in session backend. Not the application default until explicit-save
    /// and shared Undo acceptance pass. Existing persistent libraries are never
    /// migrated or removed by opening this independent memory connection.
    pub fn memory(root:&Path)->Result<Self>{
        crate::reject_links(root)?;
        let db=Connection::open_in_memory()?;
        db.execute_batch("CREATE TABLE projects(id TEXT PRIMARY KEY, summary TEXT NOT NULL); CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE documents(id TEXT PRIMARY KEY,value TEXT NOT NULL);")?;
        Self::prepare_previews(&db)?;
        Ok(Self{root:root.into(),db,session_only:true,session:None})
    }
    pub fn is_session_only(&self)->bool{self.session_only}
    pub fn workspace(root:&Path)->Result<Self>{
        let mut library=Self::open(root)?;
        library.session=Some(Box::new(Self::memory(root)?));
        library.recover_interrupted_saves()?;
        Ok(library)
    }
    /// Reindex only a complete, hash-bound explicit Save left by an interrupted
    /// SQLite commit. Legacy/unknown/partial imports remain untouched.
    fn recover_interrupted_saves(&self)->Result<()> {
        let root=self.root.join("projects");crate::reject_links(&root)?;
        let entries=match fs::read_dir(&root){Ok(entries)=>entries,Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(()),Err(e)=>return Err(e.into())};
        let mut scanned=0usize;let mut bytes=0u64;
        for entry in entries {
            let entry=entry?;scanned+=1;
            if scanned>4096{return invalid("Project discovery exceeds 4096 directories; saved content retained for manual review");}
            let path=entry.path();let id=entry.file_name().to_string_lossy().into_owned();
            if uuid::Uuid::parse_str(&id).is_err()||self.is_saved(&id)?||crate::reject_links(&path).is_err(){continue;}
            let file=path.join("project.gsproject");let head=path.join("window-history/head.json");
            if !file.is_file()||!head.is_file(){continue;}
            bytes=bytes.saturating_add(fs::metadata(&file)?.len());
            if bytes>128*1024*1024{return invalid("Interrupted Save discovery exceeds its 128 MiB metadata budget; content retained");}
            let Ok(project)=project::load_project(&file) else{continue};
            if project.id!=id||!matches!(crate::workspace_history::recoverable_save(&path.join("window-history"),&project),Ok(true)){continue;}
            let Ok(_owner)=crate::storage::lock(&path.join("save.lock")) else{continue};
            // Reload under the existing Save lock: another completing first
            // Save may have changed the descriptor while discovery waited.
            let expected=project::FileRevision::capture(&file)?;
            let project=project::load_project(&file)?;expected.verify(&file)?;
            if project.id!=id||!crate::workspace_history::recoverable_save(&path.join("window-history"),&project)?{continue;}
            // Same descriptor bytes; retain that identity across an index wait.
            // No map, dependency tree or historical archive is copied.
            self.save_internal_checked(&project,None,false,Some(&expected),None)?;
        }
        Ok(())
    }
    pub fn is_memory_first(&self)->bool{self.session_only||self.session.is_some()}
    pub fn is_saved(&self,id:&str)->Result<bool>{
        if self.session_only{return Ok(false);}
        Ok(self.db.query_row("SELECT EXISTS(SELECT 1 FROM projects WHERE id=?1)",[id],|r|r.get(0))?)
    }
    pub fn saved_project(&self,id:&str)->Result<Project>{
        if !self.is_saved(id)?{return invalid("This document has not been explicitly saved");}
        self.load_saved_descriptor(id).map(|(project, _)| project)
    }
    fn load_saved_descriptor(&self, id: &str) -> Result<(Project, project::FileRevision)> {
        let directory = self.project_dir(id)?;
        let file = directory.join("project.gsproject");
        #[cfg(windows)]
        if matches!(fs::symlink_metadata(&file), Err(error) if error.kind() == std::io::ErrorKind::NotFound)
            && project::project_recovery_path(&file)?.is_file()
        {
            let _owner = crate::storage::lock(&directory.join("save.lock"))?;
            project::recover_managed_previous(&file, id)?;
        }
        let (project, revision) = project::load_project_revision(&file)?;
        if project.id != id {
            return invalid("Saved descriptor belongs to a different project; file retained");
        }
        Ok((project, revision))
    }
    /// Drop only an editable RAM document. An explicitly saved descriptor,
    /// previous-good recovery and all source assets remain untouched.
    pub fn discard_session(&self,id:&str)->Result<()> {
        uuid::Uuid::parse_str(id).map_err(|_|crate::SparkError::Invalid("Invalid project UUID".into()))?;
        if let Some(session)=&self.session{return session.discard_session(id);}
        if self.session_only{
            let transaction=self.db.unchecked_transaction()?;
            self.db.execute("DELETE FROM documents WHERE id=?1",[id])?;
            self.db.execute("DELETE FROM projects WHERE id=?1",[id])?;
            for key in [format!("savedBaseline.{id}"),format!("mapResourceOrigins.{id}")]{
                self.db.execute("DELETE FROM settings WHERE key=?1",[key])?;
            }
            transaction.commit()?;
        }
        Ok(())
    }
    fn prepare_previews(db:&Connection)->Result<()> {
        // One connection, no preview database or map copies. SQLite TEMP data
        // stays in RAM and disappears when this library session ends.
        db.pragma_update(None,"temp_store","MEMORY")?;
        db.execute_batch("CREATE TEMP TABLE preview_documents(id TEXT PRIMARY KEY,value TEXT NOT NULL);")?;
        Ok(())
    }
    fn preview(&self,id:&str)->Result<Option<Project>> {
        match self.db.query_row("SELECT value FROM preview_documents WHERE id=?1",[id],|row|row.get::<_,String>(0)) {
            Ok(text)=>Ok(Some(serde_json::from_str(&text)?)),
            Err(rusqlite::Error::QueryReturnedNoRows)=>Ok(None),
            Err(reason)=>Err(reason.into()),
        }
    }
    pub fn is_preview(&self,id:&str)->Result<bool>{Ok(self.preview(id)?.is_some())}
    pub fn project_dir(&self, id: &str) -> Result<PathBuf> {
        uuid::Uuid::parse_str(id)
            .map_err(|_| crate::SparkError::Invalid("Invalid project UUID".into()))?;
        Ok(self.root.join("projects").join(id))
    }
    pub fn list(&self) -> Result<Vec<LibraryEntry>> {
        let mut s = self.db.prepare(
            "SELECT summary FROM projects ORDER BY json_extract(summary,'$.modifiedAt') DESC",
        )?;
        let rows = s.query_map([], |r| r.get::<_, String>(0))?;
        let mut out:Vec<LibraryEntry> = vec![];
        for row in rows {
            out.push(serde_json::from_str(&row?)?);
        }
        if let Some(session)=&self.session{
            for mut entry in session.list()?{entry.session_only=!self.is_saved(&entry.id)?;out.retain(|saved|saved.id!=entry.id);out.push(entry);}
            out.sort_by(|a,b|b.modified_at.cmp(&a.modified_at));
        }
        Ok(out)
    }
    pub fn get(&self, id: &str) -> Result<Project> {
        if let Some(preview)=self.preview(id)?{return Ok(preview);}
        if let Some(session)=&self.session{
            let exists:bool=session.db.query_row("SELECT EXISTS(SELECT 1 FROM documents WHERE id=?1)",[id],|r|r.get(0))?;
            if exists{let mut project=session.get(id)?;self.restore_build_history(&mut project)?;return Ok(project);}
        }
        if self.session_only{
            let text:String=self.db.query_row("SELECT value FROM documents WHERE id=?1",[id],|row|row.get(0))?;
            return Ok(serde_json::from_str(&text)?);
        }
        let (mut project, revision) = self.load_saved_descriptor(id)?;
        if let Some(session)=&self.session{
            // Compiler completion owns metadata, not an implicit authored Save.
            // Its existing persistent receipt can restore the current build on
            // reopen without rewriting source or scanning historical job trees.
            if project.quick_forge.is_some() {
                // The native build receipt is optional recovery metadata. A
                // damaged record stays intact and is reported by the build UI;
                // it must not make the independent editable source inaccessible.
                let receipt=match self.quickforge_receipt(id) {
                    Ok(receipt)=>receipt,
                    Err(crate::SparkError::Invalid(_))=>None,
                    Err(error)=>return Err(error),
                };
                if let Some(receipt)=receipt {
                    if receipt.schema_version==1&&receipt.project_id==project.id&&receipt.status=="validated"&&receipt.project_fingerprint==project.fingerprint()? {
                        if let Some(build)=receipt.build {
                            if build.status=="validated"&&build.id==receipt.job_id&&build.project_fingerprint==receipt.project_fingerprint&&!project.builds.iter().any(|old|old.id==build.id) {project.builds.push(build);}
                        }
                    }
                }
            }
            self.restore_build_history(&mut project)?;
            // Actual native operations still validate the owned job/output,
            // source fingerprint and byte hashes through verified_build.
            #[cfg(test)]
            save_session_tests::run_before_reopen_baseline();
            let transaction = session.db.unchecked_transaction()?;
            session.save(&project, None)?;
            session.set_setting(&format!("savedBaseline.{id}"), &revision)?;
            transaction.commit()?;
        }
        Ok(project)
    }
    fn retained_build_history(&self,project:&Project)->Result<Option<ProjectBuildHistory>> {
        self.project_dir(&project.id)?;
        let encoded=match self.db.query_row("SELECT CASE WHEN length(CAST(value AS BLOB))<=4194304 THEN value ELSE NULL END FROM settings WHERE key=?1",[format!("buildHistory.{}",project.id)],|row|row.get::<_,Option<String>>(0)) {
            Ok(Some(value))=>value,
            Ok(None)=>return invalid("Build history exceeds4MiB; metadata retained. Editable source is intact."),
            Err(rusqlite::Error::QueryReturnedNoRows)=>return Ok(None),
            Err(error)=>return Err(error.into()),
        };
        let history:ProjectBuildHistory=serde_json::from_str(&encoded).map_err(|_|crate::SparkError::Invalid("Build history is damaged; metadata retained. Editable source is intact.".into()))?;
        let mut ids=std::collections::BTreeSet::new();
        if history.project_id!=project.id||history.source_sha256!=project.source.as_ref().map(|source|source.sha256.clone())||history.builds.len()>1000||history.builds.iter().any(|build|build.id.is_empty()||!ids.insert(&build.id)) {return invalid("Build history identity/count differs; retained for review, not applied to this source");}
        Ok(Some(history))
    }
    fn restore_build_history(&self,project:&mut Project)->Result<()> {
        // Damaged optional metadata must not prevent opening editable source.
        // The build-history action reports the exact error separately.
        match self.retained_build_history(project) {
            Ok(Some(history))=>for build in history.builds {if !project.builds.iter().any(|known|known.id==build.id)&&project.builds.len()<1000{project.builds.push(build);}},
            Ok(None)|Err(crate::SparkError::Invalid(_))=>{},
            Err(problem)=>return Err(problem),
        }
        Ok(())
    }
    pub fn build_history(&self,id:&str)->Result<ProjectBuildHistory> {
        let project=self.get(id)?;let _=self.retained_build_history(&project)?;
        Ok(ProjectBuildHistory{project_id:project.id,source_sha256:project.source.map(|source|source.sha256),builds:project.builds})
    }
    /// Only compiler completion calls this. Preserve its receipts separately
    /// from current unsaved authoring and the explicitly saved descriptor.
    pub fn record_build(&self,id:&str,record:&crate::project::BuildRecord)->Result<LibraryEntry> {
        let mut project=self.get(id)?;
        let _=self.retained_build_history(&project)?;
        if let Some(known)=project.builds.iter().find(|known|known.id==record.id) {
            if serde_json::to_value(known)?!=serde_json::to_value(record)?{return invalid("This build identity already records another result; previous metadata retained");}
        }else{project.builds.push(record.clone());}
        project.validate()?;
        if self.session.is_some()&&!self.is_preview(id)?&&self.is_saved(id)? {
            let history=ProjectBuildHistory{project_id:project.id.clone(),source_sha256:project.source.as_ref().map(|source|source.sha256.clone()),builds:project.builds.clone()};
            if serde_json::to_vec(&history)?.len()>4*1024*1024{return invalid("Build history exceeds4MiB; previous metadata retained");}
            self.set_setting(&format!("buildHistory.{id}"),&history)?;
        }
        self.save(&project,None)
    }
    /// Read only bounded optional native build metadata. Retain malformed bytes
    /// for review; callers may still open source and separately show this error.
    pub fn quickforge_receipt(&self,id:&str)->Result<Option<crate::forge_build::QuickForgeBuildReceipt>> {
        self.project_dir(id)?;
        let encoded=match self.db.query_row("SELECT CASE WHEN length(CAST(value AS BLOB))<=4194304 THEN value ELSE NULL END FROM settings WHERE key=?1",[format!("quickforge.receipt.{id}")],|row|row.get::<_,Option<String>>(0)) {
            Ok(Some(value))=>value,
            Ok(None)=>return invalid("Saved native build metadata exceeds 4 MiB. Your editable source is intact; rebuild to replace the damaged receipt."),
            Err(rusqlite::Error::QueryReturnedNoRows)=>return Ok(None),
            Err(error)=>return Err(error.into()),
        };
        serde_json::from_str(&encoded).map_err(|_|crate::SparkError::Invalid("Saved native build metadata is damaged. Your editable source and Undo are intact; rebuild to replace the receipt.".into()))
    }
    pub fn setting<T: serde::de::DeserializeOwned + Default>(&self, key: &str) -> Result<T> {
        if let Some(session)=&self.session{
            if key.starts_with("mapResourceOrigins."){return session.setting(key);}
        }
        match self
            .db
            .query_row("SELECT value FROM settings WHERE key=?1", [key], |r| {
                r.get::<_, String>(0)
            }) {
            Ok(s) => Ok(serde_json::from_str(&s)?),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(T::default()),
            Err(e) => Err(e.into()),
        }
    }
    pub fn set_setting(&self, key: &str, value: &impl Serialize) -> Result<()> {
        if let Some(session)=&self.session{
            if key.starts_with("mapResourceOrigins."){return session.set_setting(key,value);}
        }
        self.db.execute("INSERT INTO settings(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",params![key,serde_json::to_string(value)?])?;
        Ok(())
    }

    pub fn has_asset_source_index(&self, id: &str, revision: &str) -> Result<bool> {
        Ok(self.db.query_row(
            "SELECT EXISTS(SELECT 1 FROM asset_source_indexes WHERE id=?1 AND revision=?2)",
            params![id, revision],
            |row| row.get(0),
        )?)
    }

    pub fn save_asset_source_index(&self, id: &str, revision: &str, entries: &[maps::AssetIndexEntry]) -> Result<()> {
        let json = serde_json::to_string(entries)?;
        if json.len() > 2 * 1024 * 1024 {
            return invalid("Map exceeds the persistent Asset Library index budget");
        }
        let transaction = self.db.unchecked_transaction()?;
        transaction.execute(
            "INSERT INTO asset_source_indexes(id,revision,entries,bytes,updated)
             VALUES(?1,?2,?3,?4,?5) ON CONFLICT(id) DO UPDATE SET
             revision=excluded.revision, entries=excluded.entries, bytes=excluded.bytes, updated=excluded.updated",
            params![id, revision, json, json.len() as i64, chrono::Utc::now().timestamp_micros()],
        )?;
        transaction.execute(
            "DELETE FROM asset_source_indexes WHERE id IN (
                SELECT id FROM (
                    SELECT id, sum(bytes) OVER (ORDER BY updated DESC,id) AS total FROM asset_source_indexes
                ) WHERE total>?1
            )", [64 * 1024 * 1024],
        )?;
        transaction.commit()?;
        Ok(())
    }

    pub fn missing_asset_indexes(&self, sources: &[(String, String)]) -> Result<usize> {
        // The bounded disk cache can evict a map after discovery has finished.
        let missing: i64 = self.db.query_row(
            "SELECT count(*) FROM json_each(?1) AS wanted
             LEFT JOIN asset_source_indexes AS source
               ON source.id=json_extract(wanted.value,'$[0]')
               AND source.revision=json_extract(wanted.value,'$[1]')
             WHERE source.id IS NULL",
            [serde_json::to_string(sources)?], |row| row.get(0),
        )?;
        Ok(missing as usize)
    }

    pub fn asset_tag_classes(kind: &str) -> Option<&'static serde_json::Value> {
        static GROUPS: std::sync::OnceLock<serde_json::Value> = std::sync::OnceLock::new();
        let groups = GROUPS.get_or_init(|| serde_json::from_str(include_str!("../../../src/assetTagGroups.json")).expect("asset categories"));
        groups.get(kind)?.get("classes")
    }

    pub fn search_asset_source_indexes(&self, sources: &[(String, String)], term: &str, kind: &str, offset: u32) -> Result<Vec<maps::AssetIndexHit>> {
        // The caller supplies the currently discovered source/revision pairs in
        // display order. Stale and disconnected entries cannot match.
        // Skip whole maps before json_each expands their rows. Match the same
        // escaping used by save_asset_source_index (including path separators).
        // A hit in a key or class still has to pass the exact path filter.
        // Match both Halo and filesystem separators without rewriting persisted
        // paths. Pre-filter JSON on the longest literal segment before expansion.
        let term = term.replace('\\', "/");
        let segment = term.split('/').max_by_key(|part| part.len()).unwrap_or_default();
        let quoted = serde_json::to_string(segment)?;
        let needle = &quoted[1..quoted.len() - 1];
        let mut statement = self.db.prepare_cached(
            "SELECT source.id, json_extract(entry.value,'$.id'),
                    json_extract(entry.value,'$.class') AS asset_class,
                    json_extract(entry.value,'$.path') AS asset_path
             FROM json_each(?1) AS wanted
             CROSS JOIN asset_source_indexes AS source
                ON source.id=json_extract(wanted.value,'$[0]') AND source.revision=json_extract(wanted.value,'$[1]')
             CROSS JOIN json_each(source.entries) AS entry
             WHERE (?2='' OR instr(lower(source.entries),?4)>0)
               AND (?2='' OR (instr(lower(entry.value),?4)>0 AND
                    (instr(replace(lower(asset_path),char(92),'/'),?2)>0 OR ((?3='tags' OR ?6 IS NOT NULL) AND instr(lower(asset_class),?2)>0)))) AND (
                 ?3='tags' OR ?3=asset_class OR asset_class IN (SELECT value FROM json_each(?6))
                 OR (?3 IN ('all','sounds') AND asset_class IN ('snd!','lsnd'))
                 OR (?3 IN ('all','models') AND asset_class IN ('scen','weap','eqip','vehi','bipd','itmc','mach','ctrl'))
                 OR (?3='doors' AND asset_class IN ('mach','ctrl'))
             )
             LIMIT 61 OFFSET ?5",
        )?;
        let entries = statement.query_map(params![serde_json::to_string(sources)?, term, kind, needle, offset, Self::asset_tag_classes(kind).map(ToString::to_string)], |row| {
            Ok(maps::AssetIndexHit {
                source_id: row.get(0)?,
                tag: maps::AssetIndexEntry { id: row.get(1)?, class: row.get(2)?, path: row.get(3)? },
            })
        })?;
        Ok(entries.collect::<std::result::Result<_, _>>()?)
    }
    /// Cleanup must also preserve paths selected as SDKs, tools, resources or
    /// runtime content. Stream existing settings, including future keys.
    pub fn settings_reference_path(&self, path: &Path) -> Result<bool> {
        if let Some(session)=&self.session{
            for entry in session.list()?{
                let p=session.get(&entry.id)?;
                if crate::storage::document_references_path(&serde_json::to_value(p)?,path){return Ok(true);}
            }
        }
        let mut statement = self.db.prepare("SELECT length(CAST(value AS BLOB)), value FROM settings UNION ALL SELECT length(CAST(value AS BLOB)), value FROM preview_documents")?;
        let mut rows = statement.query([])?;
        let mut bytes = 0u64;
        let mut count = 0usize;
        while let Some(row) = rows.next()? {
            bytes = bytes.saturating_add(row.get::<_, i64>(0)?.max(0) as u64);
            count += 1;
            if bytes > 16 * 1024 * 1024 || count > 4096 {
                return invalid("Saved settings and active source previews exceed cleanup's reference-review budget; no files were removed");
            }
            let value: serde_json::Value = serde_json::from_str(&row.get::<_, String>(1)?)?;
            if crate::storage::document_references_path(&value, path) { return Ok(true); }
        }
        Ok(false)
    }
    pub fn save(
        &self,
        project: &Project,
        inspection: Option<&maps::MapInspection>,
    ) -> Result<LibraryEntry> {
        if !self.is_preview(&project.id)? {
            if let Some(session)=&self.session{let mut entry=session.save(project,inspection)?;entry.session_only=!self.is_saved(&project.id)?;return Ok(entry);}
        }
        self.save_internal(project,inspection,self.is_preview(&project.id)?)
    }
    /// Only the explicit Save command adopts a workbench document on disk.
    /// Source maps remain referenced in place and must still match their hash.
    pub fn save_with_history(&self,history:&mut crate::workspace_history::Session,project:&Project)->Result<LibraryEntry>{
        let expected = self.validate_explicit_save(project)?;
        let dir=self.project_dir(&project.id)?;fs::create_dir_all(&dir)?;
        let _save_owner=crate::storage::lock(&dir.join("save.lock"))?;
        // Saving identical content should keep the prior-good descriptor.
        // Take the durable index timestamp only when the resulting bytes
        // match the verified saved file.
        let mut unchanged = None;
        if let Some(sha256) = expected.sha256.as_deref() {
            let timestamp = self.db.query_row(
                "SELECT json_extract(summary, '$.modifiedAt') FROM projects WHERE id=?1",
                [&project.id], |row| row.get::<_, Option<String>>(0),
            ).optional()?.flatten();
            if let Some(timestamp) = timestamp.filter(|stamp| stamp != &project.modified_at) {
                let mut candidate = project.clone();
                candidate.modified_at = timestamp;
                let bytes = project::encoded_project(&dir.join("project.gsproject"), &candidate)?;
                if crate::hex_bytes(Sha256::digest(bytes)) == sha256 {
                    unchanged = Some(candidate);
                }
            }
        }
        let project = unchanged.as_ref().unwrap_or(project);
        // The publisher rechecks inputs under this lock, after the recovery
        // checkpoint. Reading them again immediately before it adds a full
        // map/asset scan without protecting descriptor publication.
        history.save_with(&dir.join("window-history"),project,||self.save_explicit_unlocked(project,None))
    }
    pub fn save_explicit(&self,project:&Project,inspection:Option<&maps::MapInspection>)->Result<LibraryEntry>{
        self.validate_explicit_save(project)?;
        let dir=self.project_dir(&project.id)?;fs::create_dir_all(&dir)?;
        let _save_owner=crate::storage::lock(&dir.join("save.lock"))?;
        self.save_explicit_unlocked(project,inspection)
    }
    fn validate_explicit_save(&self,project:&Project)->Result<project::FileRevision> {
        if self.is_preview(&project.id)?{return invalid("Open the source map before saving a background preview");}
        // Referenced OBJ/audio inputs are re-admitted before publishing a
        // descriptor. A changed external asset cannot become a valid Save.
        let _checked_assets=prepare_project_assets(project)?;
        if let Some(source)=&project.source{
            validate_local_input_path(&source.preserved_path)?;crate::reject_links(&source.preserved_path)?;
            if maps::hash_file(&source.preserved_path)?!=source.sha256{return invalid("The source map changed outside Spark; re-open and review it before saving. No descriptor was replaced");}
        }
        if self.session_only{return invalid("This standalone memory library has no persistent Save destination");}
        let file=self.project_dir(&project.id)?.join("project.gsproject");
        let actual=project::FileRevision::capture(&file)?;
        if let Some(session)=&self.session{
            let expected:Option<project::FileRevision>=session.setting(&format!("savedBaseline.{}",project.id))?;
            match (expected,actual.sha256.is_some()){
                (Some(expected),true) if expected==actual=>{},
                (None,false)=>{},
                _=>return invalid("The saved project changed outside this session. Review the external revision before saving; the existing file was retained"),
            }
        }
        Ok(actual)
    }
    fn save_explicit_unlocked(&self,project:&Project,inspection:Option<&maps::MapInspection>)->Result<LibraryEntry>{
        let expected=self.validate_explicit_save(project)?;
        self.save_internal_checked(project, inspection, false, Some(&expected), self.session.as_deref())
    }
    fn save_internal(&self,project:&Project,inspection:Option<&maps::MapInspection>,preview:bool)->Result<LibraryEntry> {
        self.save_internal_checked(project, inspection, preview, None, None)
    }
    fn save_internal_checked(
        &self,
        project: &Project,
        inspection: Option<&maps::MapInspection>,
        preview: bool,
        expected: Option<&project::FileRevision>,
        save_session: Option<&Self>,
    ) -> Result<LibraryEntry> {
        project.validate()?;
        let dir = self.project_dir(&project.id)?;
        let file = dir.join("project.gsproject");
        let previous = self.list()?.into_iter().find(|e| e.id == project.id);
        if if preview{self.is_preview(&project.id)?}else if self.session_only{previous.is_some()}else{file.exists()} {
            let existing = self.get(&project.id)?;
            if existing
                .source
                .as_ref()
                .map(|s| (&s.sha256, &s.preserved_path))
                != project
                    .source
                    .as_ref()
                    .map(|s| (&s.sha256, &s.preserved_path))
            {
                return invalid(
                    "Source identity is immutable; reimport the map to change its source",
                );
            }
        }
        if let Some(source) = &project.source { if !self.session_only && self.session.is_none() && !preview {
            crate::reject_links(&source.preserved_path)?;crate::reject_links(&dir.join("source.map"))?;
            if fs::canonicalize(&source.preserved_path)? != fs::canonicalize(dir.join("source.map"))? {
                return invalid("Source must be the managed preserved copy");
            }
        } }
        let entry = LibraryEntry {
            id: project.id.clone(),
            title: project.title.clone(),
            engine: project
                .source
                .as_ref()
                .map(|s| s.engine.clone())
                .unwrap_or_else(|| if project.quick_forge.is_some() { "QuickForge".into() } else { "Asset workshop".into() }),
            version: project.source.as_ref().map(|s| s.cache_version),
            sha256: project.source.as_ref().map(|s| s.sha256.clone()),
            modified_at: project.modified_at.clone(),
            creator: project.provenance.creator.clone(),
            tag_count: inspection
                .map(|i| i.tags.len())
                .or(previous.as_ref().map(|p| p.tag_count))
                .unwrap_or(0),
            object_count: project.quick_forge.as_ref().map_or(project.scene.len(), |q| q.geometry.len() + q.placements.len() + q.spawns.len() + q.objectives.len()),
            status: project
                .builds
                .last()
                .map(|b| b.status.clone())
                .unwrap_or_else(|| {
                    if project.source.is_some() {
                        "inspected".into()
                    } else {
                        "workspace".into()
                    }
                }),
            project_path: file.clone(),
            scenario_type: inspection
                .map(|i| i.header.scenario_type)
                .or(previous.and_then(|p| p.scenario_type)),
            session_only: self.session_only,
        };
        if preview {
            let text=serde_json::to_string(project)?;
            let(count,total):(i64,i64)=self.db.query_row("SELECT COUNT(*),COALESCE(SUM(length(CAST(value AS BLOB))),0) FROM preview_documents WHERE id<>?1",[&project.id],|row|Ok((row.get(0)?,row.get(1)?)))?;
            if count>=32 || total.saturating_add(text.len() as i64)>128*1024*1024{return invalid("Background source previews reached their 32-map/128 MiB budget. Existing previews and edits were retained; no map was copied");}
            self.db.execute("INSERT INTO preview_documents(id,value) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET value=excluded.value",params![project.id,text])?;
            return Ok(entry);
        }else if self.session_only{
            let text=serde_json::to_string(project)?;
            let total:i64=self.db.query_row("SELECT COALESCE(SUM(length(CAST(value AS BLOB))),0) FROM documents WHERE id<>?1",[&project.id],|r|r.get(0))?;
            if total.saturating_add(text.len() as i64)>128*1024*1024{return invalid("Open document data reached the 128 MiB memory budget; save and close an unused map. No existing edits were discarded");}
            self.db.execute("INSERT INTO documents(id,value) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET value=excluded.value",params![project.id,text])?;
        }else{
            // Check index publication before changing the descriptor. If an
            // OS/SQLite commit fails afterwards, the bound journal permits
            // deterministic first-Save reindexing on the next open.
            let transaction=if self.db.is_autocommit(){Some(self.db.unchecked_transaction()?)}else{None};
            self.db.execute("INSERT INTO projects(id,summary) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET summary=excluded.summary",params![project.id,serde_json::to_string(&entry)?])?;
            // The index can wait on another writer. Keep the pre-wait source
            // revision through publication rather than adopting changed bytes.
            let session_transaction = if let Some(session) = save_session {
                let transaction = session.db.unchecked_transaction()?;
                session.save(project, inspection)?;
                Some(transaction)
            } else {
                None
            };
            if let Some(expected) = expected {
                project::save_managed_project_prepared(&file, project, expected, |revision| {
                    if let Some(session) = save_session {
                        // Stage the exact identity of the descriptor about to be
                        // published. A refused session write leaves both files intact.
                        session.set_setting(&format!("savedBaseline.{}", project.id), revision)?;
                    }
                    Ok(())
                })?;
            } else {
                project::save_managed_project(&file, project)?;
            }
            if let Some(transaction) = transaction {
                transaction.commit()?;
            }
            if let Some(transaction) = session_transaction {
                transaction.commit()?;
            }
            return Ok(entry);
        }
        self.db.execute("INSERT INTO projects(id,summary) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET summary=excluded.summary",params![project.id,serde_json::to_string(&entry)?])?;
        Ok(entry)
    }
    pub fn create(&self, title: &str) -> Result<Project> {
        let p = Project::new(title);
        self.save(&p, None)?;
        Ok(p)
    }
    pub fn import_map(
        &self,
        path: &Path,
        resources: Option<&Path>,
    ) -> Result<(Project, maps::MapInspection)> {
        self.import_map_reusing(path,resources,MapReuse::EditableProject)
    }
    /// Asset discovery must not reopen a derived world merely because it has
    /// the same source hash. Use the existing importer and RAM/preservation
    /// policy, with raw-source-only reuse; ordinary project reopening is unchanged.
    pub fn import_asset_source(&self,path:&Path,resources:Option<&Path>)->Result<(Project,maps::MapInspection)>{
        self.import_map_reusing(path,resources,MapReuse::NativeAssetSource)
    }
    /// A successful asset import needs a durable origin after restart. Retain
    /// only a pristine source descriptor through the existing explicit-save
    /// path; memory-first workspaces keep the original map referenced in place.
    /// Existing saved projects and authored drafts are never overwritten here.
    pub fn save_asset_source_reference(&self,source:&Project,inspection:&maps::MapInspection)->Result<bool>{
        if self.is_saved(&source.id)?{return Ok(false);}
        let path=&source.source.as_ref().ok_or_else(||crate::SparkError::Invalid("Asset source has no native origin".into()))?.original_path;
        if !matches_native_asset_source(source,inspection,path)?{return invalid("Save the edited source separately before importing its native asset; no source draft was saved automatically");}
        self.save_explicit(source,Some(inspection))?;
        Ok(true)
    }
    fn import_map_reusing(&self,path:&Path,resources:Option<&Path>,reuse:MapReuse)->Result<(Project,maps::MapInspection)>{
        if let Some(session)=&self.session{
            let saved_count:i64=self.db.query_row("SELECT COUNT(*) FROM projects",[],|r|r.get(0))?;
            if saved_count==0{return session.import_map_reusing(path,resources,reuse);}
            // Reopen a deliberately saved project instead of creating a second
            // document for the same native source. New maps stay in RAM.
            let inspection=maps::inspect_map(path,resources)?;
            let mut statement=self.db.prepare("SELECT summary FROM projects")?;
            for row in statement.query_map([],|row|row.get::<_,String>(0))?{
                let entry:LibraryEntry=serde_json::from_str(&row?)?;
                if entry.sha256.as_deref()==Some(&inspection.sha256){
                    let project=self.get(&entry.id)?;
                    if reuse==MapReuse::NativeAssetSource&&!matches_native_asset_source(&project,&inspection,path)?{continue;}
                    let source=project.source.as_ref().ok_or_else(||crate::SparkError::Invalid("Saved map has no native source".into()))?;
                    let verified=maps::inspect_map(&source.preserved_path,source.resource_directory.as_deref().or(resources))?;
                    if verified.sha256!=source.sha256{return invalid("Saved source checksum changed");}
                    return Ok((project,verified));
                }
            }
            return session.import_map_reusing(path,resources,reuse);
        }
        self.import_snapshot(path,resources,reuse,None)
    }
    /// A watched save is staged briefly. Never bind a memory-first document
    /// to that temporary path. Reuse the normal transactional source copy.
    pub fn import_external_snapshot(&self,path:&Path,resources:Option<&Path>,working:&Path,expected:&str,previous:&Project)->Result<(Project,maps::MapInspection)>{
        if self.session_only{return invalid("External revisions require a persistent project library");}
        validate_local_input_path(working)?;
        crate::reject_links(working)?;
        self.import_snapshot(path,resources,MapReuse::EditableProject,Some((working,expected,previous)))
    }
    fn import_snapshot(&self,path:&Path,resources:Option<&Path>,reuse:MapReuse,external:Option<(&Path,&str,&Project)>)->Result<(Project,maps::MapInspection)>{
        let transaction=self.db.unchecked_transaction()?;
        let (project,inspection,mut files)=self.import_map_internal(path,resources,reuse,false,None,external)?;
        if let Err(reason)=transaction.commit(){return Err(abort_import(&mut files,reason.into()));}
        if let Some(files)=&mut files{files.accepted=true;}
        Ok((project,inspection))
    }
    /// A background model/resource preview is not an editable imported map.
    /// Retain its verified source identity in RAM for the existing decoders.
    pub fn preview_map(&self,path:&Path,resources:Option<&Path>)->Result<(Project,maps::MapInspection)> {
        validate_local_input_path(path)?;crate::reject_links(path)?;
        let (project,inspection,_)=self.import_map_internal(path,resources,MapReuse::Never,true,None,None)?;
        Ok((project,inspection))
    }
    /// Reuse the ordinary RAM preview path while retaining an already admitted
    /// source's exact resource pins. Hosting preferences never select its banks.
    pub fn preview_source(&self,source:&Source)->Result<(Project,maps::MapInspection)> {
        for path in [&source.original_path,&source.preserved_path].into_iter().chain(source.resource_directory.iter()).chain(source.audio_resources.iter().map(|a|&a.directory)) {validate_local_input_path(path)?;crate::reject_links(path)?;}
        let (project,inspection,_)=self.import_map_internal(&source.preserved_path,source.resource_directory.as_deref(),MapReuse::Never,true,Some(source),None)?;
        Ok((project,inspection))
    }
    fn import_map_internal(&self,path:&Path,resources:Option<&Path>,reuse:MapReuse,preview:bool,bound_source:Option<&Source>,external:Option<(&Path,&str,&Project)>)->Result<(Project,maps::MapInspection,Option<ImportFiles>)> {
        // Persist the location now, so later app working directories cannot
        // reinterpret a relative map/resource selection. Missing resources are
        // still allowed; their absolute location remains explicit.
        let resource_directory=std::path::absolute(resources.or(path.parent()).filter(|p|!p.as_os_str().is_empty()).unwrap_or(Path::new(".")))?;
        let resource_directory=if resource_directory.is_dir(){fs::canonicalize(resource_directory)?}else{resource_directory};
        let inspection = maps::inspect_map(path, Some(&resource_directory))?;
        if external.is_some_and(|(_,expected,_)|inspection.sha256!=expected){
            return invalid("The staged map changed before import. Scan again.");
        }
        if let Some(source)=bound_source {
            if !preview||source.sha256!=inspection.sha256||source.cache_version!=inspection.header.version||source.scenario_path!=inspection.scenario_path{return invalid("The source preview does not match its admitted native identity");}
        }
        if preview {
            let expected=bound_source.map(serde_json::to_value).transpose()?;
            let original=fs::canonicalize(path)?;
            let mut rows=self.db.prepare("SELECT value FROM preview_documents")?;
            for text in rows.query_map([],|row|row.get::<_,String>(0))?{
                let project:Project=serde_json::from_str(&text?)?;
                let matches=if let Some(expected)=&expected {project.source.as_ref().map(serde_json::to_value).transpose()?.as_ref()==Some(expected)}else{project.source.as_ref().is_some_and(|source|source.sha256==inspection.sha256&&source.original_path==original)};
                if matches{return Ok((project,inspection,None));}
            }
        }
        for entry in self.list()?.into_iter().filter(|e|reuse!=MapReuse::Never&&e.sha256.as_deref()==Some(&inspection.sha256)) {
            let project = self.get(&entry.id)?;
            if reuse==MapReuse::NativeAssetSource&&!matches_native_asset_source(&project,&inspection,path)?{continue;}
            let source = project.source.as_ref().ok_or_else(|| {
                crate::SparkError::Invalid("Indexed map has no preserved source".into())
            })?;
            let mut inspection = maps::inspect_map(
                &source.preserved_path,
                source.resource_directory.as_deref().or(resources),
            )?;
            inspection.header.extended |= source
                .original_path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("yelo"));
            if inspection.sha256 != source.sha256 {
                return invalid("Preserved source checksum changed");
            }
            // Deduplication keeps the original project but also remembers
            // resources beside another explicitly imported identical map.
            // These are candidates, not admitted resource pins.
            if [6,7,609].contains(&source.cache_version) {
                validate_local_input_path(path)?;crate::reject_links(path)?;
                let canonical=fs::canonicalize(path)?;
                if let Some(folder)=canonical.parent() {
                    let key=format!("mapResourceOrigins.{}",project.id);
                    let mut origins:Vec<PathBuf>=self.setting(&key)?;
                    origins.retain(|value|value!=folder);origins.insert(0,folder.to_owned());origins.truncate(8);
                    self.set_setting(&key,&origins)?;
                }
            }
            return Ok((project, inspection,None));
        }
        let resource_sha256=project::resource_hashes(&resource_directory)?;
        let mut p = Project::new(&inspection.header.name.replace('_', " "));
        let dir = self.project_dir(&p.id)?;
        crate::reject_links(&dir)?;
        let mut files=if self.session_only||preview{None}else{Some(ImportFiles::new(&dir)?)};
        let result=(||->Result<(Project,maps::MapInspection)>{
        let copy=if self.session_only || preview{
            validate_local_input_path(path)?;crate::reject_links(path)?;fs::canonicalize(path)?
        }else{
        fs::create_dir_all(&dir)?;
        let copy = dir.join("source.map");
        files.as_mut().unwrap().expect_hash("source.map",inspection.sha256.clone());
        let mut input = fs::File::open(path)?;
        let mut output = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&copy)?;
        // Bound a concurrently growing source as well as the parser's initial snapshot.
        use std::io::Read;
        std::io::copy(&mut input.by_ref().take(768 * 1024 * 1024 + 1), &mut output)?;
        output.sync_all()?;
        drop(output);
        if maps::hash_file(&copy)? != inspection.sha256 {
            return invalid(
                "Source changed while being imported; retry after the copy is complete",
            );
        }
        files.as_mut().unwrap().record_created("source.map")?;
        let mut permissions = fs::metadata(&copy)?.permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&copy, permissions)?;
        copy};
        p.source = Some(Source {
            original_path: fs::canonicalize(path)?,
            preserved_path: copy,
            sha256: inspection.sha256.clone(),
            cache_version: inspection.header.version,
            engine: inspection.header.engine.clone(),
            scenario_path: inspection.scenario_path.clone(),
            archive: None,
            resource_directory: Some(resource_directory.clone()),
            audio_resources: None,
            resource_sha256,
        });
        if let Some(source)=bound_source{p.source=Some(source.clone());}
        if let Some((working,_,previous))=external{
            if let Some(source)=p.source.as_mut(){source.original_path=working.to_owned();}
            p.provenance=previous.provenance.clone();
            let mut title=previous.title.clone();
            while title.len()>170{title.pop();}
            p.title=format!("{title} · external revision");
        }
        p.scene = inspection.objects.clone();
        if let Some(files)=&mut files{files.expect_project(&p)?;}
        let saved=self.save_internal(&p, Some(&inspection),preview);
        if let Some(files)=&mut files{files.record_project()?;}
        saved?;
        Ok((p,inspection))
        })();
        match result{Ok((project,inspection))=>Ok((project,inspection,files)),Err(reason)=>Err(abort_import(&mut files,reason))}
    }
    pub fn import_project(&self, path: &Path) -> Result<Project> {
        self.import_project_with_mcc(path,None)
    }
    pub fn import_project_with_mcc(&self,path:&Path,mcc_root:Option<&Path>)->Result<Project>{
        if let Some(session)=&self.session{return session.import_project_with_mcc(path,mcc_root);}
        let mut incoming = project::load_project(path)?;
        // A descriptor is data, not approval to contact a file server/device.
        // Admit every referenced input before metadata/hash/open can touch one.
        let mut references = incoming.assets.iter().map(|a|a.path.as_path()).collect::<Vec<_>>();
        if let Some(source)=&incoming.source {
            references.push(&source.original_path);
            if let Some(directory)=&source.resource_directory {references.push(directory);}
            if let Some(audio)=&source.audio_resources {references.push(&audio.directory);}
        }
        for reference in &references {validate_local_input_path(reference)?;}
        for reference in references {crate::reject_links(reference)?;}
        if let Some(src)=&mut incoming.source {
            let mcc=mcc_root.filter(|_|src.cache_version==13).map(|root|root.join("halo1"));
            resolve_missing_input(path,&mut src.original_path,mcc.as_deref())?;
            reconnect_descriptor_resources(path,src,mcc.as_deref())?;
        }
        for asset in &mut incoming.assets {
            resolve_missing_input(path,&mut asset.path,None)?;
        }
        let transaction=self.db.unchecked_transaction()?;
        let (project,mut files)=self.import_project_admitted(incoming)?;
        if let Err(reason)=transaction.commit(){return Err(abort_import(&mut files,reason.into()));}
        if let Some(files)=&mut files{files.accepted=true;}
        Ok(project)
    }
    fn import_project_admitted(&self,incoming:Project)->Result<(Project,Option<ImportFiles>)> {
        // Validate the entire payload before creating a managed project. A bad
        // later asset must not leave the earlier map/OBJ copy behind. The exact
        // checked bytes and parsed mesh are reused below, not read/decoded twice.
        let prepared=prepare_project_assets(&incoming)?;
        let (mut p,mut files) = if let Some(src) = &incoming.source {
            if maps::hash_file(&src.original_path)? != src.sha256 {
                return invalid("The project source file is missing or changed; restore the original file before opening this project");
            }
            if let Some(directory) = &src.resource_directory {
                let actual = if src.cache_version==13&&src.resource_sha256.contains_key("mcc-textures") {
                    let header=maps::inspect_header(&src.original_path)?;crate::mcc_textures::pin(directory,&header.name)?
                }else{project::resource_hashes(directory)?};
                for (name,hash) in &src.resource_sha256 {
                    if actual.get(name)!=Some(hash) {
                        return invalid(format!("Missing or changed resource {name}. Restore the original files in {} and open the project again.",directory.display()));
                    }
                }
            }
            let (mut imported,_,files)=self.import_map_internal(&src.original_path, src.resource_directory.as_deref(),MapReuse::Never,false,None,None)?;
            if let Some(source)=imported.source.as_mut(){source.resource_sha256=src.resource_sha256.clone();source.resource_directory=src.resource_directory.clone();source.audio_resources=src.audio_resources.clone();}(imported,files)
        } else {
            let p=Project::new(&incoming.title);
            let files=if self.session_only{None}else{Some(ImportFiles::new(&self.project_dir(&p.id)?)?)};
            (p,files)
        };
        let result=(||->Result<Project>{
        p.title = incoming.title;
        p.provenance = incoming.provenance;
        let native_scene=std::mem::replace(&mut p.scene,incoming.scene);
        p.source_scene_version=incoming.source_scene_version;
        p.upgrade_source_scene(&native_scene);
        drop(native_scene);
        p.forge_sidecar=incoming.forge_sidecar;
        // A descriptor can describe the intended runtime, never select local
        // executables or attest to the recipient's replacement tag set.
        p.build_targets=incoming.build_targets;
        p.active_build_target=incoming.active_build_target;
        disconnect_local_tools(&mut p);
        p.tag_edits = incoming.tag_edits;
        p.tag_duplicates=incoming.tag_duplicates;
        p.tag_renames=incoming.tag_renames;
        p.scenario_script_draft=incoming.scenario_script_draft;
        p.extraction_passenger_fares=incoming.extraction_passenger_fares;
        p.extraction_supply=incoming.extraction_supply;
        p.native_lighting=incoming.native_lighting;
        p.sound_replacements=incoming.sound_replacements;
        p.bsp_surface_draft = incoming.bsp_surface_draft;
        p.ce_world_translation = incoming.ce_world_translation;
        p.quick_forge = incoming.quick_forge;
        p.firefight = incoming.firefight;
        p.history = incoming.history;
        p.audio_preview = incoming.audio_preview;
        p.studio=incoming.studio;
        p.shape_draft=incoming.shape_draft;
        p.megaworld_layout=incoming.megaworld_layout;
        p.world_environment=incoming.world_environment;
        p.render_features=incoming.render_features;
        p.powerups=incoming.powerups;
        p.gameplay_controls=incoming.gameplay_controls;
        p.conversion_profile=incoming.conversion_profile;
        for object in &mut p.scene {if let Some(reference)=&mut object.source_model {if reference.project_id==incoming.id&&p.source.as_ref().is_some_and(|source|source.sha256==reference.source_sha256){reference.project_id=p.id.clone();}}}
        if let Some(scene)=&mut p.audio_preview {for emitter in &mut scene.emitters {if emitter.custom_sound.is_some()&&emitter.source_project_id.as_deref()==Some(incoming.id.as_str()){emitter.source_project_id=Some(p.id.clone());}}}
        // Re-ingest referenced OBJ files with integrity checks; never trust a descriptor's compiled mesh or receipt paths.
        p.assets.clear();
        let mut models=std::collections::BTreeMap::new();
        let mut sounds=std::collections::BTreeMap::new();
        let dir = self.project_dir(&p.id)?.join("assets");
        for (mut asset,bytes,parsed) in prepared {
            let original_id=asset.id.clone();let new_id=uuid::Uuid::new_v4().to_string();
            let extension=if parsed.is_some(){"obj".to_owned()}else{asset.path.extension().and_then(|value|value.to_str()).unwrap_or("").to_ascii_lowercase()};
            let raw=if self.session_only{
                // The admitted source file is immutable input. Inspecting a
                // descriptor must not allocate a copied OBJ/audio library.
                validate_local_input_path(&asset.path)?;crate::reject_links(&asset.path)?;fs::canonicalize(&asset.path)?
            }else{
            crate::reject_links(&dir)?;fs::create_dir_all(&dir)?;crate::reject_links(&dir)?;
            let raw=dir.join(format!("{new_id}.{extension}"));
            if let Some(files)=&mut files{files.expect_bytes(&format!("assets/{new_id}.{extension}"),&bytes);}
            project::atomic_write(&raw,&bytes,false)?;
            if let Some(files)=&mut files{files.record_created(&format!("assets/{new_id}.{extension}"))?;}
            raw};
            if let Some(parsed)=parsed {
                let mesh=serde_json::to_vec(&parsed.mesh)?;
                if !self.session_only{
                if let Some(files)=&mut files{files.expect_bytes(&format!("assets/{new_id}.mesh.json"),&mesh);}
                project::atomic_write(&dir.join(format!("{new_id}.mesh.json")),&mesh,false)?;
                if let Some(files)=&mut files{files.record_created(&format!("assets/{new_id}.mesh.json"))?;}
                }
                models.insert(original_id,new_id.clone());
                asset.vertices=parsed.mesh.positions.len()/3;asset.triangles=parsed.mesh.indices.len()/3;
                asset.has_uvs=parsed.has_uvs;asset.materials=parsed.materials;
            }else{
                sounds.insert(original_id,new_id.clone());
                asset.vertices=0;asset.triangles=0;asset.has_uvs=false;asset.materials.clear();
            }
            asset.id=new_id;asset.path=raw;p.assets.push(asset);
        }
        p.ce_scenery_materials=incoming.ce_scenery_materials;
        p.ce_scenery_lods=incoming.ce_scenery_lods;
        rebind_imported_models(&mut p,&models)?;
        rebind_imported_sounds(&mut p,&sounds)?;
        if let Some(files)=&mut files{files.expect_project(&p)?;}
        let saved=self.save(&p, None);
        if let Some(files)=&mut files{files.record_project()?;}
        saved?;
        Ok(p)
        })();
        match result{Ok(project)=>Ok((project,files)),Err(reason)=>Err(abort_import(&mut files,reason))}
    }
}

fn rebind_imported_sounds(p:&mut Project, sounds:&std::collections::BTreeMap<String,String>)->Result<()> {
    let resolve=|id:&str|sounds.get(id).cloned().ok_or_else(||crate::SparkError::Invalid(
        "A sound clip is missing from the exported library. Reconnect it before exporting again.".into()));
    for replacement in &mut p.sound_replacements {
        for id in &mut replacement.asset_ids { *id=resolve(id)?; }
    }
    if let Some(scene)=&mut p.audio_preview {
        for emitter in &mut scene.emitters {
            if emitter.source_project_id.as_deref()==Some(p.id.as_str()) {
                if let Some(sound)=&mut emitter.custom_sound {sound.asset_id=resolve(&sound.asset_id)?;}
            }
        }
    }
    crate::native_audio::validate_replacements(p)
}

// Only verified OBJ files get replacement IDs. Shared near models must resolve
// through the same table even when they have no individual scene placement.
fn rebind_imported_models(p:&mut Project, models:&std::collections::BTreeMap<String,String>)->Result<()> {
    let resolve=|id:&str|models.get(id).cloned().ok_or_else(||crate::SparkError::Invalid(
        "A scene mesh is missing its asset metadata. Check the OBJ files and detail pairs before exporting again.".into()));
    for object in &mut p.scene {
        if let Some(id)=&mut object.asset_id { *id=resolve(id)?; }
    }
    for (id,materials) in std::mem::take(&mut p.ce_scenery_materials) {
        p.ce_scenery_materials.insert(resolve(&id)?,materials);
    }
    for (far,mut pair) in std::mem::take(&mut p.ce_scenery_lods) {
        pair.near_asset_id=resolve(&pair.near_asset_id)?;
        p.ce_scenery_lods.insert(resolve(&far)?,pair);
    }
    p.validate_scenery_lods()
}

/// Descriptor import preflight uses one bounded in-memory payload, never a new
/// archive, temporary SDK or staging database. ImportFiles couples the owned
/// filesystem output to the existing SQLite transaction's publication.
fn prepare_project_assets(incoming:&Project)->Result<Vec<(project::Asset,Vec<u8>,Option<crate::assets::ObjImport>)>> {
    use sha2::{Digest,Sha256};
    let mut prepared=vec![];let mut total=0u64;let mut ids=std::collections::BTreeSet::new();
    for asset in &incoming.assets {
        if !ids.insert(asset.id.as_str()){return invalid("Referenced asset identities must be unique");}
        if !matches!(asset.kind.as_str(),"obj"|"custom-sound"){return invalid("Referenced asset is not a supported OBJ or custom sound");}
        let size=fs::metadata(&asset.path)?.len();
        let maximum=if asset.kind=="custom-sound"{16*1024*1024}else{64*1024*1024};
        if size>maximum{return invalid(if asset.kind=="custom-sound"{"Custom audio exceeds 16 MiB"}else{"Referenced asset exceeds 64 MiB"});}
        total=total.checked_add(size).ok_or_else(||crate::SparkError::Invalid("Descriptor import payload size overflow".into()))?;
        if total>128*1024*1024{return invalid("Descriptor import asset payload exceeds its 128 MiB memory budget; no project was created");}
        let mut bytes=Vec::new();
        std::io::Read::read_to_end(&mut std::io::Read::take(fs::File::open(&asset.path)?,size+1),&mut bytes)?;
        if bytes.len() as u64!=size||crate::hex_bytes(Sha256::digest(&bytes))!=asset.sha256{return invalid(format!("Referenced asset checksum changed or exceeds its admitted size: {}",asset.name));}
        let parsed=if asset.kind=="obj" {
            Some(crate::assets::parse_obj(std::str::from_utf8(&bytes).map_err(|_|crate::SparkError::Invalid("Referenced OBJ must be UTF-8".into()))?)?)
        }else{
            let extension=asset.path.extension().and_then(|value|value.to_str()).unwrap_or("").to_ascii_lowercase();
            crate::custom_sounds::inspect(&bytes,&extension)?;None
        };
        prepared.push((asset.clone(),bytes,parsed));
    }
    let models:std::collections::BTreeSet<_>=prepared.iter()
        .filter(|(_,_,mesh)|mesh.is_some()).map(|(asset,_,_)|asset.id.as_str()).collect();
    if incoming.scene.iter().any(|object|object.asset_id.as_ref().is_some_and(|id|!models.contains(id.as_str()))){return invalid("A scene mesh is missing its asset metadata");}
    Ok(prepared)
}


/// One unpublished project directory, not another cache or storage catalog.
/// Only paths created by this import, with their expected bytes and native file
/// identities, may roll back. Unknown/changed/linked content is retained.
struct ImportFiles {
    directory:PathBuf,
    identity:(u64,u64),
    parent_identity:(u64,u64),
    expected:std::collections::BTreeMap<String,std::collections::BTreeSet<String>>,
    identities:std::collections::BTreeMap<String,(u64,u64)>,
    accepted:bool,
}
impl ImportFiles {
    fn new(directory:&Path)->Result<Self> {
        use sha2::Digest;
        crate::reject_links(directory)?;
        let parent=directory.parent().ok_or_else(||crate::SparkError::Invalid("Import has no project parent".into()))?;
        fs::create_dir_all(parent)?;crate::reject_links(parent)?;
        let parent_identity=crate::storage::file_identity(parent).ok_or_else(||crate::SparkError::Invalid("Cannot verify import parent identity".into()))?;
        fs::create_dir(directory)?;
        let identity=crate::storage::file_identity(directory).ok_or_else(||crate::SparkError::Invalid("Cannot verify new import identity; empty directory retained".into()))?;
        let mut result=Self{directory:fs::canonicalize(directory)?,identity,parent_identity,expected:Default::default(),identities:Default::default(),accepted:false};
        let owner=uuid::Uuid::new_v4().to_string().into_bytes();result.expect_hash(".spark-import-owner",crate::hex_bytes(sha2::Sha256::digest(&owner)));
        project::atomic_write(&directory.join(".spark-import-owner"),&owner,false)?;
        result.record_created(".spark-import-owner")?;
        Ok(result)
    }
    fn expect_hash(&mut self,relative:&str,hash:String){self.expected.entry(relative.to_owned()).or_default().insert(hash);}
    fn expect_bytes(&mut self,relative:&str,bytes:&[u8]){use sha2::Digest;self.expect_hash(relative,crate::hex_bytes(sha2::Sha256::digest(bytes)));}
    fn record_created(&mut self,relative:&str)->Result<()> {
        let path=self.directory.join(crate::safe_relative(relative)?);crate::reject_links(&path)?;
        let identity=crate::storage::unique_file_identity(&path).ok_or_else(||crate::SparkError::Invalid("Unpublished import file has an alias or unknown identity; retained".into()))?;
        if !self.expected.get(relative).is_some_and(|hashes|maps::hash_file(&path).is_ok_and(|hash|hashes.contains(&hash))){return invalid("Unpublished import bytes differ from their admitted payload; retained");}
        self.identities.insert(relative.to_owned(),identity);Ok(())
    }
    fn record_project(&mut self)->Result<()> {
        for relative in ["project.gsproject","project.gsproject.bak"]{if self.directory.join(relative).is_file(){self.record_created(relative)?;}}
        Ok(())
    }
    fn expect_project(&mut self,p:&Project)->Result<()> {
        let file=self.directory.join("project.gsproject");
        if file.is_file(){
            let hash=maps::hash_file(&file)?;
            if !self.expected.get("project.gsproject").is_some_and(|known|known.contains(&hash)){return invalid("Unpublished project changed outside its import; it was retained");}
            self.expect_hash("project.gsproject.bak",hash);
        }
        self.expect_bytes("project.gsproject",&serde_json::to_vec_pretty(p)?);Ok(())
    }
    fn rollback(&self)->Result<()> {
        crate::reject_links(&self.directory)?;
        let parent=self.directory.parent().ok_or_else(||crate::SparkError::Invalid("Import parent missing".into()))?;
        if crate::storage::file_identity(&self.directory)!=Some(self.identity)||crate::storage::file_identity(parent)!=Some(self.parent_identity){return invalid("Import directory identity changed; rollback refused");}
        let owner=self.directory.join(".spark-import-owner");
        if !owner.is_file()||!self.expected.get(".spark-import-owner").is_some_and(|hashes|maps::hash_file(&owner).is_ok_and(|hash|hashes.contains(&hash))){return invalid("Import owner nonce changed or disappeared; rollback refused");}
        let snapshot=crate::storage::measure(&self.directory)?;
        if snapshot.logical_bytes>1024*1024*1024{return invalid("Unpublished import exceeds rollback's 1 GiB bound; retained");}
        let mut pending=vec![self.directory.clone()];let mut files=vec![];let mut directories=vec![];
        while let Some(dir)=pending.pop(){for entry in fs::read_dir(&dir)?{
            let path=entry?.path();crate::reject_links(&path)?;let meta=fs::symlink_metadata(&path)?;
            let relative=path.strip_prefix(&self.directory).map_err(|_|crate::SparkError::Invalid("Import path escaped".into()))?.to_string_lossy().replace('\\',"/");
            if meta.is_dir(){if relative!="assets"{return invalid("Unknown import directory retained");}directories.push(path.clone());pending.push(path);continue;}
            if !meta.is_file()||files.len()>=4096{return invalid("Unknown or excessive import files retained");}
            let expected=self.expected.get(&relative).ok_or_else(||crate::SparkError::Invalid("Unknown import file retained".into()))?;
            if !expected.contains(&maps::hash_file(&path)?){return invalid("Import file contents changed; rollback refused");}
            let id=crate::storage::unique_file_identity(&path).ok_or_else(||crate::SparkError::Invalid("Import file has an alias or unavailable identity; retained".into()))?;
            if self.identities.get(&relative)!=Some(&id){return invalid("Import file identity changed since creation; rollback refused");}
            files.push((path,id));
        }}
        if crate::storage::measure(&self.directory)?.fingerprint!=snapshot.fingerprint{return invalid("Import changed during rollback verification; retained");}
        // Keep ownership evidence until all known payload has been retired.
        files.sort_by_key(|(path,_)|path.file_name().is_some_and(|name|name==".spark-import-owner"));
        for (path,id) in files {
            crate::reject_links(&path)?;
            if crate::storage::unique_file_identity(&path)!=Some(id){return invalid("Import file identity or link ownership changed before rollback; retained");}
            #[cfg(windows)]{let mut permissions=fs::metadata(&path)?.permissions();if permissions.readonly(){#[allow(clippy::permissions_set_readonly_false)] permissions.set_readonly(false);fs::set_permissions(&path,permissions)?;}}
            fs::remove_file(path)?;
        }
        for path in directories{fs::remove_dir(path)?;}
        fs::remove_dir(&self.directory)?;Ok(())
    }
}
fn abort_import(files:&mut Option<ImportFiles>,reason:crate::SparkError)->crate::SparkError {
    let Some(files)=files else{return reason;};
    // This disarms the local guard after an explicit failure decision, not a
    // successful publication. A refusal retains its nonce and exact files.
    files.accepted=true;
    match files.rollback(){Ok(())=>reason,Err(retained)=>crate::SparkError::Invalid(format!("{reason} Unpublished files were retained at {} because rollback could not prove ownership/content: {retained}",files.directory.display()))}
}
impl Drop for ImportFiles {
    fn drop(&mut self){if !self.accepted{if let Err(reason)=self.rollback(){eprintln!("Unpublished import retained at {}: {reason}",self.directory.display());}}}
}


#[cfg(test)]
mod asset_source_index_tests {
    use super::*;

    #[test]
    fn search_keeps_revision_order_filters_and_escaped_paths() {
        let root = tempfile::tempdir().unwrap();
        let library = Library::open(&root.path().join("library")).unwrap();
        let entries = [
            maps::AssetIndexEntry { id: 1, class: "scen".into(), path: r#"Trees\Snow "Pine""#.into() },
            maps::AssetIndexEntry { id: 2, class: "snd!".into(), path: "wind/pine".into() },
            maps::AssetIndexEntry { id: 3, class: "bitm".into(), path: "textures/pine".into() },
        ];
        for id in ["a","b","c"] {
            library.save_asset_source_index(id,"current",&entries).unwrap();
        }
        let sources = [("c".into(),"current".into()),("a".into(),"stale".into()),("b".into(),"current".into())];
        assert_eq!(library.missing_asset_indexes(&sources).unwrap(), 1);
        let search = |term,kind| library.search_asset_source_indexes(&sources,term,kind,0).unwrap();
        let all = search("", "all");
        assert!(all.len()>1);
        let rest = library.search_asset_source_indexes(&sources,"","all",1).unwrap();
        assert_eq!(rest.len(), all.len()-1);
        assert_eq!(rest[0].tag.id,all[1].tag.id);
        assert_eq!(rest[0].source_id,all[1].source_id);
        let hits = search(r#"s\snow "p"#,"models");
        assert_eq!(hits.iter().map(|h|h.source_id.as_str()).collect::<Vec<_>>(),["c","b"]);
        assert_eq!(hits[0].tag.id,1);
        assert_eq!(search(r#"s/snow "p"#,"models").len(),2);
        assert_eq!(search(r"textures\pine","tags").len(),2);
        assert!(search(r"wrong\pine","tags").is_empty());
        assert_eq!(search("pine","all").len(),4);
        assert_eq!(search("pine","tags").len(),6);
        assert_eq!(search("bitm","tags").len(),2);
        assert_eq!(search("bitm","bitmaps").len(),2);
        assert_eq!(search("pine","bitmaps")[0].tag.id,3);
        assert!(search("pine","shaders").is_empty());
        assert_eq!(search("pine","models").len(),2);
        assert_eq!(search("pine","sounds").len(),2);
        assert!(search("scen","all").is_empty());
        assert!(search("missing","all").is_empty());
    }
}

#[cfg(test)]
mod import_ownership_tests {
    use super::*;
    #[test]
    fn imported_sound_permutations_keep_order_and_reject_missing_clips() -> Result<()> {
        let mut p=Project::new("Replacement audio");
        p.source=Some(serde_json::from_value(serde_json::json!({"originalPath":"fixture.map",
            "preservedPath":"fixture.map","sha256":"a".repeat(64),"cacheVersion":609,
            "engine":"Halo Custom Edition","scenarioPath":"levels/test/fixture"}))?);
        for id in ["first","second"] {
            p.assets.push(project::Asset{id:id.into(),name:id.into(),kind:"custom-sound".into(),
                sha256:"b".repeat(64),path:format!("{id}.wav").into(),vertices:0,triangles:0,
                has_uvs:false,materials:vec![]});
        }
        p.sound_replacements.push(crate::native_audio::SoundReplacement{
            tag_id:12,asset_ids:vec!["b".into(),"a".into()]});
        assert!(rebind_imported_sounds(&mut p,&Default::default()).is_err());
        rebind_imported_sounds(&mut p,&[("a".into(),"first".into()),("b".into(),"second".into())].into())?;
        assert_eq!(p.sound_replacements[0].asset_ids,["second","first"]);
        Ok(())
    }
    #[test]
    fn descriptor_finds_only_missing_local_assets_and_rejects_wrong_bytes()->Result<()> {
        let root=tempfile::tempdir()?;
        let recipient=Library::open(&root.path().join("recipient"))?;
        let mut p=Project::new("Moved assets");
        let descriptor=root.path().join("shared.gsproject");
        let adjacent=root.path().join("wedge.obj");
        fs::write(&adjacent,include_bytes!("../tests/fixtures/static_wedge.obj"))?;
        let original=root.path().join("sender").join("wedge.obj");
        p.assets.push(project::Asset{id:"wedge".into(),name:"wedge".into(),kind:"obj".into(),
            path:original.clone(),sha256:maps::hash_file(&adjacent)?,vertices:0,triangles:0,has_uvs:false,materials:vec![]});
        project::save_project(&descriptor,&p)?;
        fs::create_dir(original.parent().unwrap())?;
        fs::write(&original,b"changed")?;
        assert!(recipient.import_project(&descriptor).is_err());
        fs::remove_file(&original)?;
        fs::write(&adjacent,b"wrong file")?;
        assert!(recipient.import_project(&descriptor).is_err());
        assert!(recipient.list()?.is_empty());
        fs::write(&adjacent,include_bytes!("../tests/fixtures/static_wedge.obj"))?;
        let imported=recipient.import_project(&descriptor)?;
        assert_eq!(imported.assets.len(),1);
        assert_eq!(maps::hash_file(&imported.assets[0].path)?,p.assets[0].sha256);
        assert_eq!(project::load_project(&descriptor)?.assets[0].path,original);
        Ok(())
    }
    #[test]
    #[ignore="requires the local Custom Edition map"]
    fn relocated_ce_descriptor_reopens()->Result<()> {
        let map=PathBuf::from(std::env::var_os("SPARK_PASSAGE_BLOODGULCH").unwrap());
        let root=tempfile::tempdir()?;
        let sender=Library::open(&root.path().join("sender"))?;
        let (mut p,_)=sender.import_map(&map,None)?;
        let adjacent=root.path().join("bloodgulch.map");
        let descriptor=root.path().join("shared.gsproject");
        let expected=maps::hash_file(&map)?;
        let missing=root.path().join("missing");
        let source=p.source.as_mut().unwrap();
        source.original_path=missing.join("bloodgulch.map");
        source.resource_directory=Some(missing.clone());
        let resources=source.resource_sha256.clone();
        assert_eq!(resources.len(),3);
        let original_dir=map.parent().unwrap();
        export_descriptor(&sender.root,&descriptor,p)?;
        let folder=root.path().join("recipient");
        let library=Library::open(&folder)?;
        assert!(library.import_project(&descriptor).unwrap_err().to_string().contains("beside"));
        fs::write(&adjacent,b"wrong edition")?;
        assert!(library.import_project(&descriptor).is_err());
        assert!(library.list()?.is_empty());
        fs::copy(&map,&adjacent)?;
        assert!(library.import_project(&descriptor).unwrap_err().to_string().contains("bitmaps.map"));
        for name in resources.keys(){fs::copy(original_dir.join(name),root.path().join(name))?;}
        let mut p=project::load_project(&descriptor)?;
        let mut audio=crate::mcc_audio::pin_classic(original_dir)?;
        audio.directory=missing;
        let mut changed=audio.clone();
        changed.sha256.insert("sounds.map".into(),"0".repeat(64));
        p.source.as_mut().unwrap().audio_resources=Some(changed);
        export_descriptor(&sender.root,&descriptor,p.clone())?;
        assert!(library.import_project(&descriptor).unwrap_err().to_string().contains("differ"));
        assert!(library.list()?.is_empty());
        p.source.as_mut().unwrap().audio_resources=Some(audio);
        export_descriptor(&sender.root,&descriptor,p)?;
        let imported=library.import_project(&descriptor)?;
        drop(library);
        let reopened=Library::open(&folder)?.get(&imported.id)?;
        let source=reopened.source.unwrap();
        assert_eq!(source.original_path,fs::canonicalize(&adjacent)?);
        let local=fs::canonicalize(root.path())?;
        assert_eq!(source.resource_directory.as_ref(),Some(&local));
        assert_eq!(source.resource_sha256,resources);
        assert_eq!(source.audio_resources,Some(crate::mcc_audio::pin_classic(&local)?));
        assert_eq!(maps::hash_file(&source.preserved_path)?,expected);
        assert_eq!(maps::hash_file(&map)?,expected);
        Ok(())
    }
    #[test]
    #[ignore="requires local MCC Halo 1"]
    fn relocated_mcc_descriptor_recovers_installed_map_packs_and_audio()->Result<()> {
        let install=PathBuf::from(std::env::var_os("SPARK_RECIPIENT_MCC").unwrap());
        let h1=install.join("halo1");
        let map=h1.join("maps/bloodgulch.map");
        let packs=h1.join("prebuild/paks");
        let sound=h1.join("sound/pc");
        let root=tempfile::tempdir()?;
        let sender=Library::open(&root.path().join("sender"))?;
        let (mut p,_)=sender.import_map(&map,None)?;
        let src=p.source.as_mut().unwrap();
        assert_eq!(src.cache_version,13);
        let missing=root.path().join("absent");
        src.original_path=missing.join("bloodgulch.map");
        src.resource_directory=Some(missing.join("paks"));
        let pins=crate::mcc_textures::pin(&packs,"bloodgulch")?;
        src.resource_sha256=pins.clone();
        let audio=crate::mcc_audio::pin_mcc(&sound)?;
        src.audio_resources=Some(crate::mcc_audio::Binding{directory:missing.join("pc"),..audio.clone()});
        let descriptor=root.path().join("shared.gsproject");
        export_descriptor(&sender.root,&descriptor,p)?;
        let folder=root.path().join("recipient");
        let library=Library::open(&folder)?;
        assert!(library.import_project(&descriptor).is_err());
        let local=library.import_project_with_mcc(&descriptor,Some(&install))?;
        drop(library);
        let reopened=Library::open(&folder)?.get(&local.id)?.source.unwrap();
        assert_eq!(reopened.original_path,fs::canonicalize(&map)?);
        assert_eq!(maps::hash_file(&reopened.preserved_path)?,maps::hash_file(&map)?);
        assert_eq!(reopened.resource_sha256,pins);
        assert_eq!(reopened.resource_directory,Some(fs::canonicalize(&packs)?));
        let rebound=reopened.audio_resources.unwrap();
        assert_eq!(rebound.directory,fs::canonicalize(&sound)?);
        assert_eq!(rebound.sha256,audio.sha256);
        Ok(())
    }
    #[test]
    fn descriptor_reopens_with_rebound_materials_and_detail_models() -> Result<()> {
        let root=tempfile::tempdir()?;
        let library=Library::open(&root.path().join("library"))?;
        let mut incoming=Project::new("Paired scenery");
        let wedge=include_str!("../tests/fixtures/static_wedge.obj");
        let detailed=wedge.replace("f 1/1 4/4 3/3",
            "v 0.6666667 0.6666667 0\nvt 0.3333333 0.6666667\nf 1/1 4/4 7/5\nf 4/4 3/3 7/5\nf 3/3 1/1 7/5");
        for (id,text) in [("near",detailed),("far",wedge.to_string())] {
            let path=root.path().join(format!("{id}.obj"));
            fs::write(&path,&text)?;
            let parsed=crate::assets::parse_obj(&text)?;
            incoming.assets.push(project::Asset{id:id.into(),name:id.into(),kind:"obj".into(),
                sha256:maps::hash_file(&path)?,path,vertices:parsed.mesh.positions.len()/3,
                triangles:parsed.mesh.indices.len()/3,has_uvs:parsed.has_uvs,materials:parsed.materials});
        }
        let material=incoming.assets[1].materials[0].clone();
        incoming.ce_scenery_materials.insert("far".into(),[(material.clone(),"props/steel".into())].into());
        incoming.ce_scenery_lods.insert("far".into(),project::SceneryLod{near_asset_id:"near".into(),
            near_sha256:incoming.assets[0].sha256.clone(),far_sha256:incoming.assets[1].sha256.clone(),switch_pixels:352});
        incoming.extraction_passenger_fares=serde_json::from_str(r#"[{"faction":"unsc","destination":"Beach","price":37}]"#)?;
        incoming.scenario_script_draft=Some(project::ScenarioScriptDraft{
            source_key:"fixture".into(),filename:"mission.hsc".into(),content:"(global short points 37)".into(),
            file_sha256:"a".repeat(64),replace_existing:false});
        assert!(incoming.bind_compiled_mcc_tags("synthetic/sdk".into(),"synthetic/job/tags".into(),Some("synthetic/invader".into()))?);
        incoming.build_targets[0].ce_compatible_tagset=true;
        let portable = root.path().join("shared.gsproject");
        export_descriptor(&library.root, &portable, incoming.clone())?;
        let shared = project::load_project(&portable)?;
        assert_eq!(shared.active_build_target, incoming.active_build_target);
        let target = &shared.build_targets[0];
        assert_eq!(target.runtime_id, incoming.build_targets[0].runtime_id);
        assert!(target.hek_directory.is_none() && target.invader_directory.is_none()
            && target.tags_directory.is_none() && !target.ce_compatible_tagset);
        assert!(incoming.build_targets[0].hek_directory.is_some());
        // The recipient reconnects their own tools, saves, restarts and shares again.
        let recipient_root = root.path().join("recipient");
        let recipient = Library::workspace(&recipient_root)?;
        let mut local = recipient.import_project(&portable)?;
        let kit = root.path().join("local-kit");
        let tags = root.path().join("local-tags");
        let invader = root.path().join("local-invader");
        let target = &mut local.build_targets[0];
        target.hek_directory = Some(kit.clone());
        target.tags_directory = Some(tags.clone());
        target.invader_directory = Some(invader.clone());
        recipient.save_explicit(&local, None)?;
        drop(recipient);
        let recipient = Library::workspace(&recipient_root)?;
        let reopened = recipient.get(&local.id)?;
        assert_eq!(reopened.active_build_target, incoming.active_build_target);
        let target = &reopened.build_targets[0];
        assert_eq!(target.hek_directory.as_ref(), Some(&kit));
        assert_eq!(target.tags_directory.as_ref(), Some(&tags));
        assert_eq!(target.invader_directory.as_ref(), Some(&invader));
        reopened.validate_scenery_lods()?;
        let onward = root.path().join("onward.gsproject");
        export_descriptor(&recipient.root, &onward, reopened)?;
        let onward = project::load_project(&onward)?;
        assert_eq!(onward.active_build_target, incoming.active_build_target);
        let target = &onward.build_targets[0];
        assert!(target.hek_directory.is_none() && target.tags_directory.is_none()
            && target.invader_directory.is_none() && !target.ce_compatible_tagset);
        assert_eq!(recipient.get(&local.id)?.build_targets[0].tags_directory.as_ref(), Some(&tags));
        // Older descriptors may still contain paths, so exercise import separately.
        let file=root.path().join("paired.gsproject");
        project::save_project(&file,&incoming)?;
        let imported=library.import_project(&file)?;
        let managed = library.project_dir(&imported.id)?.join("project.gsproject");
        let before = fs::read(&managed)?;
        assert!(export_descriptor(&library.root, &managed, imported.clone()).is_err());
        assert_eq!(fs::read(&managed)?, before);
        let saved=project::load_project(&managed)?;
        let target=&saved.build_targets[0];
        assert_eq!(saved.active_build_target,incoming.active_build_target);
        assert_eq!(target.name,incoming.build_targets[0].name);
        assert_eq!(target.runtime_id,incoming.build_targets[0].runtime_id);
        assert_eq!(target.builder,"h1a-tool");
        assert!(target.hek_directory.is_none() && target.tags_directory.is_none()
            && target.invader_directory.is_none() && !target.ce_compatible_tagset);
        assert_eq!(saved.extraction_passenger_fares[0].price,37);
        assert_eq!(saved.scenario_script_draft.as_ref().unwrap().content,"(global short points 37)");
        let far=&saved.assets[1].id;
        assert_ne!(far,"far");
        assert_ne!(saved.assets[0].id,"near");
        assert_eq!(saved.ce_scenery_materials[far][&material],"props/steel");
        let pair=&saved.ce_scenery_lods[far];
        assert_eq!(pair.near_asset_id,saved.assets[0].id);
        assert_eq!(pair.switch_pixels,352);
        saved.validate_scenery_lods()
    }
    #[test]
    fn deferred_database_commit_failure_rolls_back_only_the_new_owned_project() {
        let root=tempfile::tempdir().unwrap();let library=Library::open(&root.path().join("library")).unwrap();
        let existing=library.create("Previously saved").unwrap();let file=library.project_dir(&existing.id).unwrap().join("project.gsproject");let before=fs::read(&file).unwrap();
        library.db.pragma_update(None,"foreign_keys",true).unwrap();
        library.db.execute_batch("CREATE TABLE import_parent(id INTEGER PRIMARY KEY); CREATE TABLE import_child(parent INTEGER REFERENCES import_parent(id) DEFERRABLE INITIALLY DEFERRED); CREATE TRIGGER fail_import_commit AFTER INSERT ON projects BEGIN INSERT INTO import_child VALUES(123); END;").unwrap();
        let descriptor=root.path().join("incoming.gsproject");project::save_project(&descriptor,&Project::new("Commit must fail")).unwrap();
        for _ in 0..10{assert!(library.import_project(&descriptor).is_err());assert_eq!(library.list().unwrap().len(),1);assert_eq!(fs::read_dir(library.root.join("projects")).unwrap().count(),1);assert_eq!(fs::read(&file).unwrap(),before);}
        assert_eq!(library.db.query_row("SELECT COUNT(*) FROM import_child",[],|row|row.get::<_,i64>(0)).unwrap(),0);
    }
    #[test]
    fn rollback_refuses_changed_unknown_owner_and_replaced_directory_content() {
        let root=tempfile::tempdir().unwrap();
        for mode in ["contents","unknown","owner","directory"] {
            let dir=root.path().join(uuid::Uuid::new_v4().to_string());let mut guard=ImportFiles::new(&dir).unwrap();
            let file=dir.join("owned.bin");guard.expect_bytes("owned.bin",b"owned generated bytes");fs::write(&file,b"owned generated bytes").unwrap();guard.record_created("owned.bin").unwrap();
            match mode {
                "contents"=>fs::write(&file,b"independent changed data").unwrap(),
                "unknown"=>fs::write(dir.join("unregistered.bin"),b"unknown data").unwrap(),
                "owner"=>fs::write(dir.join(".spark-import-owner"),b"changed nonce").unwrap(),
                _=>{fs::rename(&dir,root.path().join("original-generated")).unwrap();fs::create_dir(&dir).unwrap();fs::write(dir.join("unique.txt"),b"replacement directory").unwrap();}
            }
            assert!(guard.rollback().is_err(),"{mode}");assert!(dir.exists());
            if mode!="directory"{assert!(file.exists(),"no partial deletion on failed preflight");}
            guard.accepted=true; // Keep the deliberately changed evidence until tempfile's test-only owner ends.
        }
    }
}

#[cfg(test)]
mod import_alias_tests {
    use super::*;
    #[test]
    fn unchanged_bytes_replaced_by_a_hardlink_never_change_or_delete_the_original() {
        let root=tempfile::tempdir().unwrap();let directory=root.path().join(uuid::Uuid::new_v4().to_string());let mut guard=ImportFiles::new(&directory).unwrap();
        let original=root.path().join("original.bin");fs::write(&original,b"same bytes").unwrap();
        let owned=directory.join("copy.bin");guard.expect_bytes("copy.bin",b"same bytes");fs::write(&owned,b"same bytes").unwrap();guard.record_created("copy.bin").unwrap();
        fs::remove_file(&owned).unwrap();fs::hard_link(&original,&owned).unwrap();
        let before=fs::metadata(&original).unwrap().permissions().readonly();
        assert!(guard.rollback().is_err());assert!(original.is_file());assert!(owned.is_file());
        assert_eq!(fs::read(&original).unwrap(),b"same bytes");assert_eq!(fs::metadata(&original).unwrap().permissions().readonly(),before);
        guard.accepted=true;
    }
}

#[cfg(test)]
mod import_retention_report_tests {
    use super::*;
    #[test]
    fn failed_import_reports_the_exact_retained_folder_in_the_returned_error() {
        let root=tempfile::tempdir().unwrap();let directory=root.path().join(uuid::Uuid::new_v4().to_string());
        let guard=ImportFiles::new(&directory).unwrap();fs::write(directory.join("independent.txt"),b"must remain").unwrap();
        let mut files=Some(guard);let message=abort_import(&mut files,crate::SparkError::Invalid("Original import failure".into())).to_string();
        assert!(message.contains("Original import failure"));assert!(message.contains(&fs::canonicalize(&directory).unwrap().display().to_string()));
        assert!(message.contains("retained"));drop(files);assert_eq!(fs::read(directory.join("independent.txt")).unwrap(),b"must remain");
        assert!(directory.join(".spark-import-owner").is_file());
    }
}

#[cfg(test)]
mod save_session_tests {
    use super::*;
    use crate::workspace_history::{Head, Session, Snapshot};

    thread_local! {
        static BEFORE_REOPEN_BASELINE: std::cell::RefCell<Option<Box<dyn FnOnce()>>> =
            std::cell::RefCell::new(None);
    }

    pub(super) fn run_before_reopen_baseline() {
        let hook = BEFORE_REOPEN_BASELINE.with(|slot| slot.borrow_mut().take());
        if let Some(hook) = hook { hook(); }
    }

    #[test]
    fn reopened_draft_cannot_adopt_an_external_replacement_as_its_baseline() {
        let root = tempfile::tempdir().unwrap();
        let library = Library::workspace(root.path()).unwrap();
        let original = library.create("Spark saved source").unwrap();
        library.save_explicit(&original, None).unwrap();
        let descriptor = library.project_dir(&original.id).unwrap().join("project.gsproject");
        let mut other_editor = original.clone();
        other_editor.title = "External edit during reopen".into();
        let destination = descriptor.clone();
        drop(library);

        let reopened = Library::workspace(root.path()).unwrap();
        BEFORE_REOPEN_BASELINE.with(|slot| *slot.borrow_mut() = Some(Box::new(move || {
            project::save_project(&destination, &other_editor).unwrap();
        })));
        let mut draft = reopened.get(&original.id).unwrap();
        assert_eq!(draft.title, original.title);
        let external = project::FileRevision::capture(&descriptor).unwrap();
        draft.title = "Edit based on the old source".into();
        let error = reopened.save_explicit(&draft, None).unwrap_err();
        assert!(error.to_string().contains("changed outside this session"));
        assert_eq!(project::FileRevision::capture(&descriptor).unwrap(), external);
        assert_eq!(reopened.saved_project(&original.id).unwrap().title, "External edit during reopen");
    }

    #[test]
    fn repeat_save_preserves_the_prior_good_descriptor() {
        let root = tempfile::tempdir().unwrap();
        let library = Library::workspace(root.path()).unwrap();
        let mut project = library.create("First saved version").unwrap();
        let dir = library.project_dir(&project.id).unwrap();
        let descriptor = dir.join("project.gsproject");
        let recovery = project::project_recovery_path(&descriptor).unwrap();
        let journal = dir.join("window-history");
        let mut history = Session::default();
        let first = uuid::Uuid::new_v4().to_string();
        history.commit(&journal, &project, 0,
            Head { current: first.clone(), past: vec![], future: vec![], dirty: true, limit: 8,saved_key:None },
            vec![Snapshot { key: first.clone(), project: project.clone() }],
        ).unwrap();
        library.save_with_history(&mut history, &project).unwrap();

        project.title = "Second saved version".into();
        project.modified_at = "2026-11-18T12:00:00Z".into();
        let current = uuid::Uuid::new_v4().to_string();
        history.commit(&journal, &project, 1,
            Head { current: current.clone(), past: vec![first.clone()], future: vec![], dirty: true, limit: 8,saved_key:None },
            vec![Snapshot { key: current.clone(), project: project.clone() }],
        ).unwrap();
        library.save_with_history(&mut history, &project).unwrap();

        assert_eq!(project::load_project(&recovery).unwrap().title, "First saved version");
        let saved = project::FileRevision::capture(&descriptor).unwrap();
        let saved_recovery = project::FileRevision::capture(&recovery).unwrap();

        // The desktop command supplies a fresh timestamp on every explicit Save.
        let durable_timestamp = project.modified_at.clone();
        project.modified_at = "2026-11-18T12:01:00Z".into();
        let receipt = library.save_with_history(&mut history, &project).unwrap();

        assert_eq!(project::FileRevision::capture(&recovery).unwrap(), saved_recovery);
        assert_eq!(project::FileRevision::capture(&descriptor).unwrap(), saved);
        assert_eq!(receipt.modified_at, durable_timestamp);
        assert_eq!(library.get(&project.id).unwrap().modified_at, durable_timestamp);

        drop(library);
        let library = Library::workspace(root.path()).unwrap();
        let reopened = library.get(&project.id).unwrap();
        let view = Session::default().read(&journal, &reopened).unwrap().unwrap();
        assert_eq!(reopened.title, "Second saved version");
        assert_eq!(view.head.current, current);
        assert_eq!(view.head.past, [first.clone()]);
        assert!(!view.head.dirty);
        assert_eq!(view.head.saved_key.as_deref(), Some(current.as_str()));

        let mut reopened_history=Session::default();
        let undo=Head { current: first.clone(), past: vec![], future: vec![current.clone()], dirty: false, limit: 8, saved_key: Some(first.clone()) };
        let revision=reopened_history.commit(&journal,&reopened,view.revision,undo,vec![]).unwrap();
        let undone=reopened_history.read(&journal,&reopened).unwrap().unwrap();
        // The renderer may have queued this Undo before the second Save was acknowledged.
        assert!(undone.head.dirty);
        assert_eq!(undone.head.saved_key.as_deref(), Some(current.as_str()));
        let redo=Head { current: current.clone(), past: vec![first], future: vec![], dirty: true, limit: 8, saved_key: None };
        reopened_history.commit(&journal,&reopened,revision,redo,vec![]).unwrap();
        reopened_history.checkpoint(&journal,&reopened).unwrap();
        let restored=Session::default().read(&journal,&reopened).unwrap().unwrap();
        assert!(!restored.head.dirty);
        assert_eq!(restored.head.current,current);
        assert_eq!(project::FileRevision::capture(&descriptor).unwrap(), saved);
        assert_eq!(project::FileRevision::capture(&recovery).unwrap(), saved_recovery);
    }

    #[test]
    fn session_write_failures_leave_the_saved_descriptor_and_undo_selection_intact() {
        for (table, trigger_predicate) in [
            ("documents", "1"),
            ("settings", "NEW.key LIKE 'savedBaseline.%'"),
        ] {
            let root = tempfile::tempdir().unwrap();
            let library = Library::workspace(root.path()).unwrap();
            let mut project = library.create("Saved source").unwrap();
            let dir = library.project_dir(&project.id).unwrap();
            let descriptor = dir.join("project.gsproject");
            let recovery = project::project_recovery_path(&descriptor).unwrap();
            let journal = dir.join("window-history");
            let mut history = Session::default();
            let previous_key = uuid::Uuid::new_v4().to_string();
            history.commit(&journal, &project, 0,
                Head { current: previous_key.clone(), past: vec![], future: vec![], dirty: true, limit: 8,saved_key:None },
                vec![Snapshot { key: previous_key.clone(), project: project.clone() }],
            ).unwrap();
            library.save_with_history(&mut history, &project).unwrap();
            let saved = project::FileRevision::capture(&descriptor).unwrap();
            let saved_recovery = project::FileRevision::capture(&recovery).unwrap();

            project.title = "Acknowledged draft".into();
            let draft_key = uuid::Uuid::new_v4().to_string();
            history.commit(&journal, &project, 1,
                Head { current: draft_key.clone(), past: vec![previous_key.clone()], future: vec![], dirty: true, limit: 8,saved_key:None },
                vec![Snapshot { key: draft_key.clone(), project: project.clone() }],
            ).unwrap();
            let session = library.session.as_ref().unwrap();
            session.db.execute_batch(&format!(
                "CREATE TRIGGER refuse_session_save BEFORE INSERT ON {table}
                 WHEN {trigger_predicate} BEGIN SELECT RAISE(ABORT, 'session write refused'); END;",
            )).unwrap();

            let reason = library.save_with_history(&mut history, &project).unwrap_err();
            assert!(reason.to_string().contains("session write refused"));
            assert_eq!(project::FileRevision::capture(&descriptor).unwrap(), saved, "{table}");
            assert_eq!(project::FileRevision::capture(&recovery).unwrap(), saved_recovery, "{table}");
            assert_eq!(library.saved_project(&project.id).unwrap().title, "Saved source");
            assert_eq!(library.get(&project.id).unwrap().title, "Saved source");
            let pending = history.read(&journal, &project).unwrap().unwrap();
            assert!(pending.head.dirty);
            assert_eq!(pending.head.current, draft_key);
            let recovered = Session::default().read(&journal, &project).unwrap().unwrap();
            assert!(!recovered.head.dirty);
            assert_eq!(recovered.head.current, previous_key);

            session.db.execute_batch("DROP TRIGGER refuse_session_save").unwrap();
            library.save_with_history(&mut history, &project).unwrap();
            drop(library);
            let library = Library::workspace(root.path()).unwrap();
            let reopened = library.get(&project.id).unwrap();
            let view = Session::default().read(&journal, &reopened).unwrap().unwrap();
            assert_eq!(reopened.title, "Acknowledged draft");
            assert!(!view.head.dirty);
            assert_eq!(view.head.current, draft_key);
            assert_eq!(view.head.past, vec![previous_key]);
        }
    }
}
