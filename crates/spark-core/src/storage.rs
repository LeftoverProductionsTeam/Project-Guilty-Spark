//! One bounded ledger for newly generated native copies. Legacy sources and
//! accepted builds are never inferred disposable from their location or age.
use crate::{invalid, project, reject_links, Result, SparkError};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
const MIB: u64 = 1024 * 1024;
const MAX_RECORDS: usize = 2048;
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Limits {
    pub preview_bytes: u64,
    pub staging_bytes: u64,
    pub diagnostics_bytes: u64,
    pub compiler_bytes: u64,
    pub total_bytes: u64,
    pub per_operation_bytes: u64,
    pub minimum_free_bytes: u64,
    pub abandoned_days: u32,
}
impl Default for Limits {
    fn default() -> Self {
        Self {
            preview_bytes: 512 * MIB,
            staging_bytes: 16 * 1024 * MIB,
            diagnostics_bytes: 256 * MIB,
            compiler_bytes: 8 * 1024 * MIB,
            total_bytes: 24 * 1024 * MIB,
            per_operation_bytes: 8 * 1024 * MIB,
            minimum_free_bytes: 4 * 1024 * MIB,
            abandoned_days: 7,
        }
    }
}
impl Limits {
    pub fn validate(&self) -> Result<()> {
        if [
            self.preview_bytes,
            self.staging_bytes,
            self.diagnostics_bytes,
            self.compiler_bytes,
            self.total_bytes,
            self.per_operation_bytes,
        ]
        .iter()
        .any(|v| *v == 0 || *v > 4 * 1024 * 1024 * MIB)
            || self.abandoned_days > 3650
        {
            return invalid(
                "Storage limits must be positive, at most 4 TiB, and retention at most 3650 days",
            );
        }
        Ok(())
    }
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Category {
    Preview,
    Staging,
    Diagnostics,
    Compiler,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    pub category: Category,
    pub path: PathBuf,
    pub source: Option<PathBuf>,
    pub source_revision: Option<String>,
    pub state: String,
    pub reserved_bytes: u64,
    pub logical_bytes: u64,
    pub allocated_bytes: Option<u64>,
    pub modified: u64,
    pub protected: bool,
    pub description: String,
    #[serde(default)]
    pub parent_id: Option<String>,
    #[serde(default)]
    pub snapshot: String,
    /// Byte identity at completion. Old metadata-only records remain protected
    /// until their owner records a fresh, content-verified completion.
    #[serde(default)]
    pub content_snapshot: String,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub root: PathBuf,
    pub limits: Limits,
    pub entries: Vec<Entry>,
    pub accounted_bytes: u64,
    pub free_bytes: Option<u64>,
    pub legacy_note: &'static str,
}
#[derive(Clone)]
pub struct Store {
    root: PathBuf,
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn fail(text: impl Into<String>) -> SparkError {
    SparkError::Invalid(text.into())
}
fn read_json<T: serde::de::DeserializeOwned>(file: &Path) -> Result<T> {
    reject_links(file)?;
    let f = fs::File::open(file)?;
    if f.metadata()?.len() > 4 * MIB {
        return invalid("Storage metadata exceeds 4 MiB; retained data was not changed");
    }
    let mut bytes = vec![];
    f.take(4 * MIB + 1).read_to_end(&mut bytes)?;
    Ok(serde_json::from_slice(&bytes)?)
}
pub(crate) fn lock(file: &Path) -> Result<fs::File> {
    reject_links(file)?;
    let f = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(file)?;
    #[cfg(test)] tests::run_lock_open_hook();
    // Catalog updates serialize brief metadata work. A transient held handle
    // must not fail a completed producer on its first WouldBlock. Operation
    // leases remain immediate probes: waiting must never turn an active job
    // into eligible cleanup. I/O and identity failures are never retried.
    let catalog=file.file_name().is_some_and(|name|name=="catalog.lock");
    let identity=file_handle_ownership(&f).map(|(identity,_)|identity).ok_or_else(||fail("Storage lock identity is unavailable"))?;
    let deadline=std::time::Instant::now()+std::time::Duration::from_millis(if catalog{500}else{0});
    loop {
        reject_links(file)?;
        if file_identity(file)!=Some(identity){return invalid("Storage lock identity changed while waiting; retained");}
        match f.try_lock() {
            Ok(())=>{
                reject_links(file)?;
                if file_identity(file)!=Some(identity){return invalid("Storage lock name changed during admission; retained");}
                return Ok(f);
            },
            Err(fs::TryLockError::WouldBlock) if catalog&&std::time::Instant::now()<deadline=>{
                std::thread::sleep(std::time::Duration::from_millis(5).min(deadline.saturating_duration_since(std::time::Instant::now())));
            }
            Err(fs::TryLockError::WouldBlock)=>return invalid("Storage is in use by another operation; retry shortly"),
            Err(fs::TryLockError::Error(reason))=>return Err(reason.into()),
        }
    }
}
// Keep the original native lock until its own empty record is delete-pending.
// Reopen the actual object, not the mutable name; other owners remain untouched.
#[cfg(windows)]
fn retire_locked_lease(path: &Path, held: &fs::File) -> Result<()> {
    use std::os::windows::io::{AsRawHandle, FromRawHandle};
    if !held.metadata()?.is_file() || held.metadata()?.len() != 0 { return Ok(()); }
    let Some(identity) = unique_file_handle_identity(held) else { return Ok(()); };
    reject_links(path)?;
    if unique_file_identity(path) != Some(identity) { return Ok(()); }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn ReOpenFile(original: *mut std::ffi::c_void, access: u32, share: u32, flags: u32) -> *mut std::ffi::c_void;
    }
    // DELETE + FILE_READ_ATTRIBUTES, sharing the existing lock's read/write
    // access while denying new delete/rename handles. No privilege changes.
    let raw = unsafe { ReOpenFile(held.as_raw_handle(), 0x00010000 | 0x80, 1 | 2, 0x00200000) };
    if raw.is_null() || raw as isize == -1 { return Err(std::io::Error::last_os_error().into()); }
    let retirement = unsafe { fs::File::from_raw_handle(raw) };
    if unique_file_handle_identity(&retirement) != Some(identity)
        || retirement.metadata()?.len() != 0
        || unique_file_identity(path) != Some(identity) { return Ok(()); }
    project::dispose_verified_handle(&retirement)?;
    #[cfg(test)] tests::run_lease_disposition_hook();
    // The name retires only when its existing held lock closes. There is no
    // unlock -> pathname-unlink interval for a new owner to enter.
    Ok(())
}
fn write<T: Serialize>(file: &Path, value: &T) -> Result<()> {
    project::atomic_write(file, &serde_json::to_vec(value)?, false)?;
    Ok(())
}
/// Inspect actual JSON string values, not their escaped serialization. Both a
/// referenced tree and a referenced file inside it protect an owned candidate.
/// Windows drive/UNC and verbatim spellings must identify the same source.
pub fn document_references_path(document: &serde_json::Value, target: &Path) -> bool {
    fn key(value: &str) -> Option<String> {
        if value.len() > 32768 || value.chars().any(char::is_control) {
            return None;
        }
        let mut text = value.replace('\\', "/");
        if text
            .get(..8)
            .is_some_and(|p| p.eq_ignore_ascii_case("//?/UNC/"))
        {
            text = format!("//{}", &text[8..]);
        } else if text.starts_with("//?/") {
            text = text[4..].to_owned();
        }
        let drive = text.as_bytes().get(1) == Some(&b':')
            && text.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
            && text.as_bytes().get(2) == Some(&b'/');
        let unc = text.starts_with("//");
        if !drive && !text.starts_with('/') {
            return None;
        }
        let mut parts = Vec::new();
        for part in text.split('/') {
            match part {
                "" | "." => {}
                ".." => {
                    parts.pop();
                }
                _ => parts.push(part),
            }
        }
        let prefix = if drive {
            ""
        } else if unc {
            "//"
        } else {
            "/"
        };
        let text = format!("{prefix}{}", parts.join("/"));
        Some(if drive || unc || cfg!(windows) {
            text.to_lowercase()
        } else {
            text
        })
    }
    fn overlaps(a: &str, b: &str) -> bool {
        a == b
            || a.strip_prefix(b).is_some_and(|tail| tail.starts_with('/'))
            || b.strip_prefix(a).is_some_and(|tail| tail.starts_with('/'))
    }
    let canonical = fs::canonicalize(target).ok();
    let Some(target) = key(&canonical.as_deref().unwrap_or(target).to_string_lossy()) else {
        return true;
    };
    let mut pending = vec![document];
    while let Some(value) = pending.pop() {
        match value {
            serde_json::Value::String(value) => {
                if key(value).is_some_and(|path| overlaps(&path, &target)) {
                    return true;
                }
                // Resolve aliases/short paths if present, without creating or
                // changing anything. Lexical identity still works if missing.
                if let Ok(path) = fs::canonicalize(value) {
                    if key(&path.to_string_lossy()).is_some_and(|path| overlaps(&path, &target)) {
                        return true;
                    }
                }
            }
            serde_json::Value::Array(values) => pending.extend(values),
            serde_json::Value::Object(values) => pending.extend(values.values()),
            _ => {}
        }
    }
    false
}
/// Reject retired development roots before even creating a library/ledger.
/// A normal Linux ~/.local/share installation is outside a Spark source tree.
pub fn reject_obsolete_repository_output(output: &Path) -> Result<()> {
    let absolute = std::path::absolute(output)?;
    for component in absolute.ancestors() {
        if component.file_name().is_some_and(|name| name.eq_ignore_ascii_case(".local")) {
            if let Some(repo) = component.parent().filter(|repo| {
                repo.join("Cargo.toml").is_file() && repo.join("src-tauri/tauri.conf.json").is_file()
            }) {
                return invalid(format!("This launch/output points at the retired {} development folder. Use a normal project location; preserved recovery data remains under preserved/.", repo.join(".local").display()));
            }
        }
    }
    Ok(())
}
impl Store {
    /// Generated output must already belong to an external operation or the
    /// user's selected library. Never regenerate a ledger inside source.
    fn location(output: &Path) -> Result<PathBuf> {
        reject_links(output)?;
        reject_obsolete_repository_output(output)?;
        let absolute = crate::native_staging::canonical_destination(output)?;
        let parent = absolute
            .parent()
            .ok_or_else(|| fail("Generated output has no parent"))?;
        let repository = parent
            .ancestors()
            .find(|p| p.join("Cargo.toml").is_file() && p.join("AGENTS.md").is_file());
        let library = parent
            .ancestors()
            .find(|p| p.join("library.sqlite3").is_file());
        if repository.is_some() {
            return invalid("Source-only checkout: generated output requires an owned external disposable workspace or a selected user library");
        }
        let root = if let Some(library) = library {
            library.join("storage-v1")
        } else {
            parent.join(".spark-storage-v1")
        };
        Ok(root)
    }
    pub fn for_output(output: &Path) -> Result<Self> {
        Self::open(&Self::location(output)?)
    }
    pub fn existing_for_output(output: &Path) -> Result<Option<Self>> {
        let root = Self::location(output)?;
        if root.is_dir() {
            Ok(Some(Self {
                root: fs::canonicalize(root)?,
            }))
        } else {
            Ok(None)
        }
    }
    pub fn open(root: &Path) -> Result<Self> {
        reject_links(root)?;
        fs::create_dir_all(root)?;
        let store = Self {
            root: fs::canonicalize(root)?,
        };
        fs::create_dir_all(store.root.join("leases"))?;
        Ok(store)
    }
    pub fn root(&self) -> &Path {
        &self.root
    }
    pub fn tool_budget(&self, cwd: &Path) -> Result<Option<ToolBudget>> {
        let cwd = fs::canonicalize(cwd)?;
        let _guard = lock(&self.root.join("catalog.lock"))?;
        let row = self
            .entries()?
            .into_iter()
            .filter(|e| {
                e.state == "active"
                    && e.path.is_dir()
                    && fs::canonicalize(&e.path).is_ok_and(|root| cwd.starts_with(root))
            })
            .max_by_key(|e| e.path.components().count());
        Ok(row.map(|e| ToolBudget {
            path: e.path,
            bytes: e.reserved_bytes,
            minimum_free: self
                .limits()
                .map(|l| l.minimum_free_bytes)
                .unwrap_or(u64::MAX),
        }))
    }
    fn entries(&self) -> Result<Vec<Entry>> {
        let file = self.root.join("entries.json");
        if !file.exists() {
            return Ok(vec![]);
        }
        let rows: Vec<Entry> = read_json(&file)?;
        if rows.len() > MAX_RECORDS {
            return invalid("Storage ledger exceeds its supported bound; review completed entries");
        }
        for row in &rows {
            uuid::Uuid::parse_str(&row.id).map_err(|_| fail("Invalid storage entry identity"))?;
            reject_links(&row.path)?;
        }
        Ok(rows)
    }
    pub fn limits(&self) -> Result<Limits> {
        let file = self.root.join("limits.json");
        let value = if file.exists() {
            read_json(&file)?
        } else {
            Limits::default()
        };
        value.validate()?;
        Ok(value)
    }
    pub fn set_limits(&self, value: &Limits) -> Result<()> {
        value.validate()?;
        let _guard = lock(&self.root.join("catalog.lock"))?;
        write(&self.root.join("limits.json"), value)
    }
    pub fn overview(&self) -> Result<Overview> {
        let _guard = lock(&self.root.join("catalog.lock"))?;
        let entries = self.entries()?;
        let accounted_bytes = entries
            .iter()
            .filter(|e| e.parent_id.is_none())
            .map(cost)
            .sum();
        Ok(Overview{root:self.root.clone(),limits:self.limits()?,entries,accounted_bytes,free_bytes:free_bytes(&self.root),legacy_note:"This ledger bounds new managed operations. Historical jobs, original sources, research and accepted builds remain protected and require a separate inventory; absence from this list never authorizes deletion."})
    }
    pub fn reserve(
        &self,
        path: &Path,
        source: Option<&Path>,
        bytes: u64,
        category: Category,
        description: &str,
    ) -> Result<Lease> {
        reject_links(path)?;
        let path = crate::native_staging::canonical_destination(path)?;
        let source = source
            .map(|source| {
                reject_links(source)?;
                fs::canonicalize(source).map_err(SparkError::from)
            })
            .transpose()?;
        if source
            .as_ref()
            .is_some_and(|source| document_references_path(&serde_json::json!(source), &path))
        {
            return invalid("Generated output must not contain or be inside its source tree");
        }
        if path.exists() {
            return invalid("Storage reservations require a new owned output path");
        }
        let _guard = lock(&self.root.join("catalog.lock"))?;
        let mut entries = self.entries()?;
        let parent = entries
            .iter()
            .filter(|e| e.state == "active" && path.starts_with(&e.path))
            .max_by_key(|e| e.path.components().count())
            .cloned();
        self.check_reservation(&entries, parent.as_ref(), bytes, bytes, category)?;
        if entries.iter().any(|e| e.path == path) {
            return invalid("Generated output already has a storage owner");
        }
        let id = uuid::Uuid::new_v4().to_string();
        let held = lock(&self.root.join("leases").join(format!("{id}.lock")))?;
        entries.push(Entry {
            id: id.clone(),
            category,
            path: path.clone(),
            source,
            source_revision: None,
            state: "active".into(),
            reserved_bytes: bytes,
            logical_bytes: 0,
            allocated_bytes: None,
            modified: now(),
            protected: false,
            description: description.chars().take(240).collect(),
            parent_id: parent.map(|e| e.id),
            snapshot: String::new(),
            content_snapshot: String::new(),
        });
        write(&self.root.join("entries.json"), &entries)?;
        Ok(Lease {
            store: self.clone(),
            id,
            path,
            held: Some(held),
            finished: false,
        })
    }
    fn check_reservation(
        &self, entries: &[Entry], parent: Option<&Entry>, bytes: u64,
        additional_disk: u64, category: Category,
    ) -> Result<()> {
        let limits = self.limits()?;
        let total = entries
            .iter()
            .filter(|e| e.parent_id.is_none())
            .map(cost)
            .sum::<u64>();
        let category_bytes = entries
            .iter()
            .filter(|e| e.parent_id.is_none() && e.category == category)
            .map(cost)
            .sum::<u64>();
        let cap = match category {
            Category::Preview => limits.preview_bytes,
            Category::Staging => limits.staging_bytes,
            Category::Diagnostics => limits.diagnostics_bytes,
            Category::Compiler => limits.compiler_bytes,
        };
        let additional = if parent.is_some() { 0 } else { bytes };
        if let Some(parent) = parent {
            let claimed = entries
                .iter()
                .filter(|e| e.parent_id.as_deref() == Some(&parent.id))
                .map(|e| e.reserved_bytes)
                .sum::<u64>();
            if claimed.saturating_add(bytes) > parent.reserved_bytes {
                return invalid(
                    "Native child staging exceeds its parent job reservation; no files were copied",
                );
            }
        }
        if entries.len() >= MAX_RECORDS
            || bytes > limits.per_operation_bytes
            || total.saturating_add(additional) > limits.total_bytes
            || category_bytes.saturating_add(additional) > cap
        {
            return invalid(format!("Storage budget would be exceeded before copying. This operation reserves {} MiB; {} MiB is already accounted. Review Storage & Cache or raise its limit. Active sources and previous-good builds were not removed.",bytes/MIB,total/MIB));
        }
        if free_bytes(&self.root)
            .is_some_and(|free| free < additional_disk.saturating_add(limits.minimum_free_bytes))
        {
            return invalid(format!("Not enough free disk space: reserve {} MiB plus {} MiB safety space before native staging",additional_disk/MIB,limits.minimum_free_bytes/MIB));
        }
        Ok(())
    }
    /// Reopen a producer-certified checkpoint in place without making a second
    /// copy or granting ownership based on a path or receipt alone.
    pub fn resume_staging(&self, path: &Path, bytes: u64, revision: &str) -> Result<Lease> {
        reject_links(path)?;
        let path = fs::canonicalize(path)?;
        let _guard = lock(&self.root.join("catalog.lock"))?;
        let mut entries = self.entries()?;
        let index = entries.iter().position(|row| {
            row.path == path && row.category == Category::Staging
                && row.state == "recoverable" && !row.protected && row.parent_id.is_none()
                && row.source_revision.as_deref() == Some(revision)
        }).ok_or_else(|| fail("No completed staging checkpoint matches this review"))?;
        let mut row = entries.swap_remove(index);
        let held = lock(&self.root.join("leases").join(format!("{}.lock", row.id)))?;
        let owner: Owner = read_json(&marker(&path))?;
        if owner.id != row.id || owner.path != path || owner.store != self.root
            || row.snapshot.is_empty() || row.content_snapshot.is_empty()
            || measure(&path)?.fingerprint != row.snapshot
            || content_snapshot(&path, self.limits()?.per_operation_bytes)? != row.content_snapshot
            || measure(&path)?.fingerprint != row.snapshot
        {
            return invalid("Staging checkpoint ownership or bytes changed; retained");
        }
        let bytes = bytes.max(cost(&row));
        let retained_allocation = row.allocated_bytes.unwrap_or(0).min(row.logical_bytes);
        self.check_reservation(&entries, None, bytes, bytes.saturating_sub(retained_allocation), row.category)?;
        row.state = "active".into();
        row.reserved_bytes = bytes;
        row.modified = now();
        let id = row.id.clone();
        entries.push(row);
        write(&self.root.join("entries.json"), &entries)?;
        Ok(Lease { store: self.clone(), id, path, held: Some(held), finished: false })
    }
    fn update(
        &self,
        id: &str,
        state: &str,
        protected: bool,
        revision: Option<String>,
    ) -> Result<()> {
        let _guard = lock(&self.root.join("catalog.lock"))?;
        let mut entries = self.entries()?;
        let row = entries
            .iter_mut()
            .find(|e| e.id == id)
            .ok_or_else(|| fail("Storage reservation disappeared"))?;
        let measured = measure(&row.path)?;
        let content = if protected {
            String::new()
        } else {
            content_snapshot(&row.path, self.limits()?.per_operation_bytes)?
        };
        if !protected && measure(&row.path)?.fingerprint != measured.fingerprint {
            return invalid("Generated output changed during completion; retained for recovery");
        }
        row.logical_bytes = measured.logical_bytes;
        row.allocated_bytes = measured.allocated_bytes;
        row.snapshot = measured.fingerprint;
        row.content_snapshot = content;
        row.state = state.into();
        row.protected = protected;
        row.modified = now();
        row.source_revision = revision;
        // Keep the conservative reservation if an output grew beyond the estimate;
        // the next operation is refused. Callers also enforce their per-file bounds.
        if row.path.exists() {
            row.reserved_bytes = measured
                .allocated_bytes
                .unwrap_or(measured.logical_bytes)
                .max(measured.logical_bytes);
        }
        write(&self.root.join("entries.json"), &entries)
    }
    pub fn refresh_inactive(&self) -> Result<()> {
        let _guard = lock(&self.root.join("catalog.lock"))?;
        let mut rows = self.entries()?;
        for row in &mut rows {
            if row.state != "active" {
                continue;
            }
            let Ok(_lease) = lock(&self.root.join("leases").join(format!("{}.lock", row.id)))
            else {
                continue;
            };
            // Only the caller's own native operation can certify adoption. A stopped
            // process leaves a failed, reviewable output; it never becomes accepted.
            let m = measure(&row.path)?;
            let content = content_snapshot(&row.path, self.limits()?.per_operation_bytes)?;
            if measure(&row.path)?.fingerprint != m.fingerprint {
                return invalid("Interrupted output is still changing; retained for recovery");
            }
            row.logical_bytes = m.logical_bytes;
            row.allocated_bytes = m.allocated_bytes;
            row.snapshot = m.fingerprint;
            row.content_snapshot = content;
            row.state = "failed".into();
            row.modified = now();
            if row.path.exists() {
                row.reserved_bytes = m
                    .allocated_bytes
                    .unwrap_or(m.logical_bytes)
                    .max(m.logical_bytes);
            }
        }
        write(&self.root.join("entries.json"), &rows)
    }
    /// Preview only; every destructive UI operation must bind to this exact plan.
    pub fn cleanup_plan(&self) -> Result<CleanupPlan> {
        let guard = lock(&self.root.join("catalog.lock"))?;
        self.cleanup_plan_under_lock(&guard)
    }
    // The caller retains this catalog guard through the decision it protects.
    // Cleanup must not release it between fresh review and entry removal.
    fn cleanup_plan_under_lock(&self, _guard: &fs::File) -> Result<CleanupPlan> {
        let mut eligible = vec![];
        let mut protected = vec![];
        let age = self.limits()?.abandoned_days as u64 * 86400;
        let rows = self.entries()?;
        for row in &rows {
            let held = lock(&self.root.join("leases").join(format!("{}.lock", row.id)));
            let protected_parent = row.parent_id.as_ref().is_some_and(|id| {
                rows.iter()
                    .any(|p| &p.id == id && (p.protected || p.state == "active"))
            });
            let protected_child = rows
                .iter()
                .any(|child| child.parent_id.as_deref() == Some(&row.id) && child.protected);
            let referenced_source = rows.iter().any(|other| {
                other.id != row.id
                    && other.source.as_ref().is_some_and(|source| {
                        document_references_path(&serde_json::json!(source), &row.path)
                    })
            });
            let possible = held.is_ok()
                && !row.protected
                && !protected_parent
                && !protected_child
                && !referenced_source
                && (row.state == "failed"
                    || row.state == "active" && now().saturating_sub(row.modified) >= age
                    || row.category == Category::Preview && row.state == "ready"
                    || row.category == Category::Staging && row.state == "disposable"
                    || row.category == Category::Staging && row.state == "recoverable"
                        && now().saturating_sub(row.modified) >= age);
            // Accepted trees can contain thousands of files. Never walk protected
            // output merely to decide that it is protected.
            let can = possible
                && !row.snapshot.is_empty()
                && !row.content_snapshot.is_empty()
                && measure(&row.path).is_ok_and(|m| m.fingerprint == row.snapshot)
                && content_snapshot(&row.path, self.limits()?.per_operation_bytes)
                    .is_ok_and(|snapshot| snapshot == row.content_snapshot);
            if can {
                eligible.push(row.clone());
            } else {
                protected.push(row.id.clone());
            }
        }
        let parents = eligible
            .iter()
            .map(|e| e.id.clone())
            .collect::<std::collections::BTreeSet<_>>();
        eligible.retain(|e| !e.parent_id.as_ref().is_some_and(|id| parents.contains(id)));
        eligible.sort_by_key(|e| e.modified);
        let bytes = eligible.iter().map(cost).sum();
        let token = crate::hex_bytes(sha2::Sha256::digest(serde_json::to_vec(&eligible)?));
        Ok(CleanupPlan {
            token,
            eligible,
            protected,
            bytes,
        })
    }
    pub fn cleanup(&self, plan: &CleanupPlan, ids: &[String], confirmed: bool) -> Result<u64> {
        if !confirmed {
            return invalid("Preview and confirm the selected generated files before cleanup");
        }
        if ids.is_empty() {
            return Ok(0);
        }
        #[cfg(test)]
        tests::run_cleanup_review_hook();
        // An output can become accepted while the confirmation is open or
        // while waiting for another catalog writer. Revalidate under the same
        // guard retained for deletion, rather than trusting a pre-lock plan.
        let guard = lock(&self.root.join("catalog.lock"))?;
        let latest = self.cleanup_plan_under_lock(&guard)?;
        if latest.token != plan.token {
            return invalid("Storage changed after preview; inspect the new cleanup plan");
        }
        let mut entries = self.entries()?;
        let mut removed = 0u64;
        for id in ids {
            let row = latest
                .eligible
                .iter()
                .find(|e| &e.id == id)
                .ok_or_else(|| {
                    fail("Selected entry is protected or was not in the cleanup preview")
                })?;
            if entries.iter().any(|other| {
                other.id != *id
                    && (((other.path.starts_with(&row.path) || row.path.starts_with(&other.path))
                        && (other.protected || other.state == "active"))
                        || other.source.as_ref().is_some_and(|source| {
                            document_references_path(&serde_json::json!(source), &row.path)
                        }))
            }) {
                return invalid("An accepted/active output or source dependency now references this temporary folder; cleanup refused");
            }
            // A completed parent must not sweep a still-held child lease, even
            // during the brief completion/release transition in another process.
            let lease_files = entries
                .iter()
                .filter(|entry| entry.path.starts_with(&row.path))
                .map(|entry| self.root.join("leases").join(format!("{}.lock", entry.id)))
                .collect::<Vec<_>>();
            let leases = lease_files
                .iter()
                .map(|path| lock(path))
                .collect::<Result<Vec<_>>>()?;
            reject_links(&row.path)?;
            // Only outputs created under a successful reserve() are admitted. The
            // marker binds the absolute path; unknown/legacy directories have no marker.
            let marker = marker(&row.path);
            #[cfg(windows)]
            let pinned = CleanupPins::capture(&row.path, &marker)?;
            let owner: Owner = read_json(&marker)?;
            if owner.id != *id || owner.path != row.path || owner.store != self.root {
                return invalid("Generated output ownership changed; cleanup refused");
            }
            let measured = measure(&row.path)?;
            if measured.logical_bytes != row.logical_bytes
                || measured.fingerprint != row.snapshot
                || content_snapshot(&row.path, self.limits()?.per_operation_bytes)?
                    != row.content_snapshot
                || measure(&row.path)?.fingerprint != row.snapshot
            {
                return invalid("Generated output changed since preview; cleanup refused");
            }
            #[cfg(test)]
            tests::run_cleanup_deletion_hook();
            #[cfg(windows)]
            pinned.dispose()?;
            #[cfg(not(windows))] {
                if row.path.is_dir() {
                    fs::remove_dir_all(&row.path)?;
                } else if row.path.is_file() {
                    fs::remove_file(&row.path)?;
                }
                fs::remove_file(marker)?;
            }
            removed += measured.allocated_bytes.unwrap_or(measured.logical_bytes);
            entries.retain(|e| e.id != *id);
            entries.retain(|e| !e.path.starts_with(&row.path));
            write(&self.root.join("entries.json"), &entries)?;
            #[cfg(test)] tests::run_lease_retirement_hook();
            #[cfg(windows)]
            for (file, held) in lease_files.iter().zip(&leases) {
                retire_locked_lease(file, held).map_err(|error| fail(format!("Generated output was removed, but its synchronization record was retained: {error}")))?;
            }
            drop(leases);
            #[cfg(not(windows))]
            for file in lease_files {
                // Descriptor-relative lease retirement still needs independent
                // native acceptance on other platforms; preserve changed data.
                reject_links(&file)?;
                if fs::metadata(&file)?.len() == 0 {
                    fs::remove_file(file)?;
                }
            }
        }
        Ok(removed)
    }
    /// Dispose only an explicitly completed, unprotected staging entry. Call
    /// after its native consumer has finished; accepted outputs, live leases,
    /// changed bytes and other entries' source dependencies still refuse removal.
    pub fn dispose_completed(&self, path: &Path) -> Result<u64> {
        reject_links(path)?;
        let path = crate::native_staging::canonical_destination(path)?;
        let owned_path = {
            let _guard = lock(&self.root.join("catalog.lock"))?;
            let mut rows = self.entries()?;
            let row = rows
                .iter_mut()
                .find(|row| crate::native_staging::canonical_destination(&row.path).is_ok_and(|stored| stored == path))
                .filter(|row| {
                    row.category == Category::Staging
                        && !row.protected
                        && matches!(row.state.as_str(), "ready" | "disposable")
                })
                .ok_or_else(|| {
                    fail("Only completed, unprotected staging can be declared disposable")
                })?;
            // This records the consumer's explicit end-of-lifetime declaration,
            // never a new snapshot of potentially changed files.
            row.state = "disposable".into();
            // Existing ledgers/ownership markers keep their recorded spelling;
            // accepting an equivalent lookup must not rewrite their identity.
            let owned_path = row.path.clone();
            write(&self.root.join("entries.json"), &rows)?;
            owned_path
        };
        let plan = self.cleanup_plan()?;
        let row = plan
            .eligible
            .iter()
            .find(|row| {
                row.path == owned_path && row.category == Category::Staging && row.state == "disposable"
            })
            .ok_or_else(|| fail("Staging is active, protected, referenced or changed; retained"))?;
        self.cleanup(&plan, &[row.id.clone()], true)
    }
}
pub struct ToolBudget {
    path: PathBuf,
    bytes: u64,
    minimum_free: u64,
}
impl ToolBudget {
    pub fn check(&self) -> Result<()> {
        if estimate_tree(&self.path)? > self.bytes {
            return invalid("Native tool exceeded its owned job's disk reservation. The isolated writer was stopped, its output is rejected, and original sources/previous-good builds remain intact");
        }
        if free_bytes(&self.path).is_some_and(|free| free < self.minimum_free) {
            return invalid("Disk safety space was reached during native work. The isolated job is rejected; original source and accepted builds are retained");
        }
        Ok(())
    }
}
use sha2::Digest;
fn cost(row: &Entry) -> u64 {
    row.reserved_bytes
        .max(row.allocated_bytes.unwrap_or(row.logical_bytes))
        .max(row.logical_bytes)
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupPlan {
    pub token: String,
    pub eligible: Vec<Entry>,
    pub protected: Vec<String>,
    pub bytes: u64,
}
#[derive(Serialize, Deserialize)]
struct Owner {
    id: String,
    path: PathBuf,
    store: PathBuf,
}
fn marker(path: &Path) -> PathBuf {
    path.with_file_name(format!(
        ".spark-owned-{}.json",
        path.file_name().unwrap_or_default().to_string_lossy()
    ))
}
pub struct Lease {
    store: Store,
    id: String,
    path: PathBuf,
    held: Option<fs::File>,
    finished: bool,
}
impl Lease {
    /// Verify the caller still owns this active disposable staging root.
    /// This grants no cleanup authority for sources, accepted output or children
    /// that still have consumers; the operation must stop/join those first.
    pub fn owned_staging_root(&self) -> Result<PathBuf> {
        if self.finished || self.held.is_none() {
            return invalid("The staging lease has already ended");
        }
        reject_links(&self.path)?;
        reject_links(&marker(&self.path))?;
        let owner: Owner = read_json(&marker(&self.path))?;
        let _guard = lock(&self.store.root.join("catalog.lock"))?;
        let rows = self.store.entries()?;
        let row = rows.iter().find(|row| row.id == self.id)
            .ok_or_else(|| fail("The staging reservation disappeared"))?;
        self.check_staging_owner(row, &owner)?;
        Ok(fs::canonicalize(&self.path)?)
    }
    fn check_staging_owner(&self, row: &Entry, owner: &Owner) -> Result<()> {
        if row.category != Category::Staging || row.state != "active" || row.protected
            || row.path != self.path || owner.id != self.id
            || owner.path != self.path || owner.store != self.store.root {
            return invalid("The active staging ownership record changed");
        }
        Ok(())
    }
    pub fn mark_owned(&self) -> Result<()> {
        write(
            &marker(&self.path),
            &Owner {
                id: self.id.clone(),
                path: self.path.clone(),
                store: self.store.root.clone(),
            },
        )
    }
    pub fn finish(mut self, protected: bool, revision: Option<String>) -> Result<()> {
        self.mark_owned()?;
        self.store.update(&self.id, "ready", protected, revision)?;
        self.finished = true;
        self.held.take();
        Ok(())
    }
    /// Retain bounded, verified staging without making it visible as a build.
    pub fn finish_recoverable(mut self, revision: String) -> Result<()> {
        self.owned_staging_root()?;
        self.store.update(&self.id, "recoverable", false, Some(revision))?;
        self.finished = true;
        self.held.take();
        Ok(())
    }
    /// Use only for scratch staging whose final consumer has already finished.
    /// `finish(false, ..)` remains available while another native step needs it.
    pub fn finish_disposable(self) -> Result<u64> {
        let store = self.store.clone();
        let path = self.path.clone();
        self.finish(false, None)?;
        store.dispose_completed(&path)
    }
    pub fn adopt(&mut self, target: &Path) -> Result<()> {
        reject_links(target)?;
        let target = crate::native_staging::canonical_destination(target)?;
        if target.parent() != self.path.parent() {
            return invalid("Generated adoption requires a new sibling directory");
        }
        let old = marker(&self.path);
        let new_marker = marker(&target);
        let identity = file_identity(&self.path)
            .ok_or_else(|| fail("Cannot identify the prepared tag folder. Check access to the project folder."))?;
        // Windows may temporarily deny a directory rename while a reader has
        // a child open. Only wait for that move, never rerun the extractor or
        // repeat a successful move. Release the catalog between attempts.
        let mut waits = [20, 40, 80, 160, 320, 400].into_iter();
        loop {
            let guard = lock(&self.store.root.join("catalog.lock"))?;
            reject_links(&self.path)?;
            reject_links(&old)?;
            reject_links(&target)?;
            reject_links(&new_marker)?;
            if target.try_exists()? || new_marker.try_exists()? {
                return invalid("Generated adoption requires an unused folder and ownership record");
            }
            let mut rows = self.store.entries()?;
            let row = rows.iter_mut().find(|e| e.id == self.id)
                .ok_or_else(|| fail("Storage reservation disappeared"))?;
            let owner: Owner = read_json(&old)?;
            self.check_staging_owner(row, &owner)?;
            if file_identity(&self.path) != Some(identity) {
                return invalid("The prepared tag folder changed. No files were moved.");
            }
            if let Err(error) = fs::rename(&self.path, &target) {
                if cfg!(windows) && matches!(error.raw_os_error(), Some(5 | 32)) {
                    if let Some(ms) = waits.next() {
                        drop(guard);
                        std::thread::sleep(std::time::Duration::from_millis(ms));
                        continue;
                    }
                }
                return invalid(format!("Could not move the prepared tags into place. Check for open files or write restrictions in {} ({error})", self.path.display()));
            }
            self.path = target.clone();
            row.path = target;
            self.mark_owned().map_err(|error| fail(format!("Could not record ownership of the prepared tags: {error}")))?;
            write(&self.store.root.join("entries.json"), &rows)
                .map_err(|error| fail(format!("Could not register the prepared tags in Storage & Cache: {error}")))?;
            if old.try_exists()? {
                fs::remove_file(old).map_err(|error| fail(format!("Could not retire the previous tag ownership record: {error}")))?;
            }
            return Ok(());
        }
    }
}
impl Drop for Lease {
    fn drop(&mut self) {
        if !self.finished {
            let _ = self.mark_owned();
            let _ = self.store.update(&self.id, "failed", false, None);
        }
        self.held.take();
    }
}
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Measurement {
    pub logical_bytes: u64,
    pub allocated_bytes: Option<u64>,
    pub files: usize,
    pub fingerprint: String,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSizes {
    pub folders: Vec<(PathBuf, Measurement)>,
    pub total: Measurement,
    pub skipped_links: usize,
}
/// Read-only size snapshot for connected game directories. Walk overlapping
/// roots once and count each physical file once in the combined allocation.
/// These informational results deliberately have no cleanup fingerprint.
pub fn measure_folders(roots: &[PathBuf]) -> Result<FolderSizes> {
    if roots.len() > 64 {
        return invalid("Measure at most 64 connected Halo folders at once");
    }
    let mut roots = roots
        .iter()
        .map(|root| {
            reject_links(root)?;
            let root = fs::canonicalize(root)?;
            if !root.is_dir() {
                return invalid("Connected Halo storage must be a directory");
            }
            Ok(root)
        })
        .collect::<Result<Vec<_>>>()?;
    roots.sort();
    roots.dedup();
    let empty = || Measurement {
        allocated_bytes: Some(0),
        ..Default::default()
    };
    let mut result = FolderSizes {
        folders: roots.iter().cloned().map(|root| (root, empty())).collect(),
        total: empty(),
        skipped_links: 0,
    };
    let mut physical = vec![std::collections::BTreeSet::new(); roots.len()];
    let mut total_physical = std::collections::BTreeSet::new();
    let mut reference_count = 0usize;
    let mut seen_directories = std::collections::BTreeSet::new();
    let mut pending = roots
        .iter()
        .cloned()
        .map(|root| (root, 0usize))
        .collect::<Vec<_>>();
    while let Some((path, depth)) = pending.pop() {
        let meta = fs::symlink_metadata(&path)?;
        let mut linked = meta.file_type().is_symlink();
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            linked |= meta.file_attributes() & 0x400 != 0;
        }
        if linked {
            result.skipped_links += 1;
            continue;
        }
        if meta.is_dir() {
            if !seen_directories.insert(path.clone()) {
                continue;
            }
            if depth > 64 || seen_directories.len() > 200000 {
                return invalid("Halo folder scan exceeds its directory/depth bound");
            }
            for entry in fs::read_dir(path)? {
                if pending.len() >= 200000 {
                    return invalid("Halo folder scan exceeds its pending-entry bound");
                }
                pending.push((entry?.path(), depth + 1));
            }
        } else if meta.is_file() {
            result.total.files += 1;
            if result.total.files > 200000 {
                return invalid(
                    "Halo folder scan exceeds 200000 files; inspect its directories separately",
                );
            }
            result.total.logical_bytes = result
                .total
                .logical_bytes
                .checked_add(meta.len())
                .ok_or_else(|| fail("Halo storage size overflow"))?;
            let id = file_identity(&path);
            let allocation = allocated_bytes(&path);
            if let Some(id) = id {
                if total_physical.insert(id) {
                    result.total.allocated_bytes = result
                        .total
                        .allocated_bytes
                        .zip(allocation)
                        .map(|(a, b)| a.saturating_add(b));
                }
            } else {
                result.total.allocated_bytes = None;
            }
            for (index, (root, measured)) in result.folders.iter_mut().enumerate() {
                if !path.starts_with(root.as_path()) {
                    continue;
                }
                reference_count += 1;
                if reference_count > 1000000 {
                    return invalid("Halo folder overlap exceeds the bounded accounting budget; inspect fewer folders at once");
                }
                measured.files += 1;
                measured.logical_bytes = measured
                    .logical_bytes
                    .checked_add(meta.len())
                    .ok_or_else(|| fail("Halo folder size overflow"))?;
                if let Some(id) = id {
                    if physical[index].insert(id) {
                        measured.allocated_bytes = measured
                            .allocated_bytes
                            .zip(allocation)
                            .map(|(a, b)| a.saturating_add(b));
                    }
                } else {
                    measured.allocated_bytes = None;
                }
            }
        } else {
            return invalid(
                "Halo storage contains a non-regular file; no complete total was certified",
            );
        }
    }
    Ok(result)
}
pub fn measure(root: &Path) -> Result<Measurement> {
    reject_links(root)?;
    if !root.exists() {
        return Ok(Measurement::default());
    }
    let mut pending = vec![root.to_owned()];
    let mut out = Measurement {
        allocated_bytes: Some(0),
        ..Default::default()
    };
    let mut identities = vec![];
    let mut allocated_ids = std::collections::BTreeSet::new();
    let mut directories = 0usize;
    while let Some(p) = pending.pop() {
        reject_links(&p)?;
        let m = fs::metadata(&p)?;
        if m.is_dir() {
            directories += 1;
            if directories > 200000 {
                return invalid("Storage inventory exceeds directory budget");
            }
            for entry in fs::read_dir(p)? {
                pending.push(entry?.path());
            }
            if pending.len() > 200000 {
                return invalid("Storage inventory exceeds directory budget");
            }
        } else if m.is_file() {
            out.files += 1;
            if out.files > 200000 {
                return invalid("Storage inventory exceeds 200000 files");
            }
            out.logical_bytes = out
                .logical_bytes
                .checked_add(m.len())
                .ok_or_else(|| fail("Storage byte count overflow"))?;
            let id = file_identity(&p);
            match id {
                Some(id) => {
                    if allocated_ids.insert(id) {
                        out.allocated_bytes = out
                            .allocated_bytes
                            .zip(allocated_bytes(&p))
                            .map(|(a, b)| a.saturating_add(b));
                    }
                }
                None => out.allocated_bytes = None,
            }
            identities.push((
                p.strip_prefix(root)
                    .unwrap_or(&p)
                    .to_string_lossy()
                    .into_owned(),
                m.len(),
                m.modified()?
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_nanos()
                    .to_string(),
                id,
            ));
        } else {
            return invalid("Storage inventory contains a special file");
        }
    }
    identities.sort();
    out.fingerprint = crate::hex_bytes(sha2::Sha256::digest(serde_json::to_vec(&identities)?));
    Ok(out)
}
/// Content verification is reserved for unprotected generated output and
/// disposal. Read-only folder totals and accepted native sources keep their
/// metadata-only accounting; they are never hashed merely to permit cleanup.
fn content_snapshot(root: &Path, maximum_bytes: u64) -> Result<String> {
    reject_links(root)?;
    let mut pending = if root.exists() {
        vec![(root.to_owned(), 0usize)]
    } else {
        vec![]
    };
    let mut rows = vec![];
    let mut bytes = 0u64;
    while let Some((path, depth)) = pending.pop() {
        reject_links(&path)?;
        let metadata = fs::metadata(&path)?;
        if depth > 64 || rows.len() >= 200000 {
            return invalid("Generated content verification exceeds its bounded file/depth limit");
        }
        let relative = path.strip_prefix(root).unwrap_or(&path).to_path_buf();
        if metadata.is_dir() {
            let identity = file_identity(&path).ok_or_else(|| fail("Generated directory ownership is unavailable; retained for review"))?;
            rows.push((relative, format!("directory-v1:{:016x}:{:016x}", identity.0, identity.1)));
            for child in fs::read_dir(&path)? {
                if pending.len() >= 200000 {
                    return invalid(
                        "Generated content verification exceeds its pending-file limit",
                    );
                }
                pending.push((child?.path(), depth + 1));
            }
        } else if metadata.is_file() {
            bytes = bytes
                .checked_add(metadata.len())
                .ok_or_else(|| fail("Generated content size overflow"))?;
            if bytes > maximum_bytes {
                return invalid(
                    "Generated content exceeds its operation budget; retained for review",
                );
            }
            rows.push((relative, crate::maps::hash_file(&path)?));
        } else {
            return invalid("Generated content contains a special file; retained for review");
        }
    }
    rows.sort();
    Ok(crate::hex_bytes(sha2::Sha256::digest(serde_json::to_vec(
        &rows,
    )?)))
}
// A transient protection set for this confirmed cleanup, never a second ledger.
// All handles are acquired before final review and released on any refusal.
#[cfg(windows)]
struct CleanupPin { path: PathBuf, file: fs::File, identity: (u64, u64), directory: bool }
#[cfg(windows)]
struct CleanupPins { nodes: Vec<CleanupPin>, marker: CleanupPin }
#[cfg(windows)]
impl CleanupPins {
    fn open(path: &Path) -> Result<CleanupPin> {
        use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
        reject_links(path)?;
        let file = fs::OpenOptions::new().read(true).access_mode(0x80000000 | 0x00010000)
            .share_mode(1).custom_flags(0x02000000 | 0x00200000).open(path)?;
        let metadata = file.metadata()?;
        if metadata.file_attributes() & 0x400 != 0 || !(metadata.is_file() || metadata.is_dir()) {
            return invalid("Cleanup encountered a linked or special object; retained");
        }
        let (identity, links) = file_handle_ownership(&file)
            .ok_or_else(|| fail("Cleanup object identity is unavailable; retained"))?;
        if metadata.is_file() && links != 1 {
            return invalid("Cleanup file has shared aliases; original data retained");
        }
        Ok(CleanupPin { path: path.to_path_buf(), file, identity, directory: metadata.is_dir() })
    }
    fn capture(root: &Path, marker: &Path) -> Result<Self> {
        let marker = Self::open(marker)?;
        if marker.directory { return invalid("Cleanup marker is not a file; retained"); }
        let mut pending = vec![(root.to_path_buf(), 0usize)];
        let mut nodes = Vec::new();
        while let Some((path, depth)) = pending.pop() {
            if depth > 64 || nodes.len() >= 200000 {
                return invalid("Cleanup exceeds its existing file/depth budget; retained");
            }
            let pin = Self::open(&path)?;
            if pin.directory {
                for child in fs::read_dir(&path)? {
                    if pending.len() + nodes.len() >= 200000 {
                        return invalid("Cleanup exceeds its existing pending-file budget; retained");
                    }
                    pending.push((child?.path(), depth + 1));
                }
            }
            nodes.push(pin);
        }
        Ok(Self { nodes, marker })
    }
    fn validate_names(&self) -> Result<()> {
        let names = self.nodes.iter().map(|pin| &pin.path).collect::<std::collections::BTreeSet<_>>();
        for pin in self.nodes.iter().chain(std::iter::once(&self.marker)) {
            reject_links(&pin.path)?;
            if file_identity(&pin.path) != Some(pin.identity) {
                return invalid("Cleanup path changed ownership after review; all replacement objects retained");
            }
            if pin.directory {
                for child in fs::read_dir(&pin.path)? {
                    if !names.contains(&child?.path()) {
                        return invalid("Cleanup found a new child after review; inspect the new plan");
                    }
                }
            }
        }
        Ok(())
    }
    fn dispose(mut self) -> Result<()> {
        self.validate_names()?;
        #[cfg(test)] tests::run_cleanup_disposal_hook();
        // Children close before their parents. No recursive pathname sweep:
        // a later unknown child is never opened/deleted and keeps its parent
        // nonempty, causing a safe failure instead of sweeping new content.
        while let Some(pin) = self.nodes.pop() {
            project::dispose_verified_handle(&pin.file).map_err(|error| fail(format!("Verified cleanup stopped: {error}. Added, changed or in-use content was retained. Some confirmed generated files may already be removed; inspect Storage & Cache before retrying")))?;
            drop(pin);
        }
        project::dispose_verified_handle(&self.marker.file)?;
        drop(self.marker);
        Ok(())
    }
}
pub fn estimate_copy(files: usize, bytes: u64) -> u64 {
    bytes.saturating_add((files as u64).saturating_mul(65536))
}
/// Conservative metadata-only polling estimate; full allocation/fingerprint
/// inventories are reserved for adoption, recovery and explicit inspection.
pub fn estimate_tree(root: &Path) -> Result<u64> {
    reject_links(root)?;
    if !root.exists() {
        return Ok(0);
    }
    let mut pending = vec![(root.to_owned(), 0usize)];
    let (mut files, mut bytes, mut dirs) = (0usize, 0u64, 0usize);
    while let Some((path, depth)) = pending.pop() {
        let m = fs::symlink_metadata(&path)?;
        let mut link = m.file_type().is_symlink();
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            link |= m.file_attributes() & 0x400 != 0;
        }
        if link {
            return invalid("Native writer introduced a linked path; storage accounting refused");
        }
        if m.is_dir() {
            dirs += 1;
            if depth > 32 || dirs > 200000 {
                return invalid("Native writer exceeded directory/depth limits");
            }
            for item in fs::read_dir(path)? {
                if pending.len() >= 200000 {
                    return invalid("Native writer exceeded pending directory limits");
                }
                pending.push((item?.path(), depth + 1));
            }
        } else if m.is_file() {
            files += 1;
            if files > 200000 {
                return invalid("Native writer exceeded file limits");
            }
            bytes = bytes
                .checked_add(m.len())
                .ok_or_else(|| fail("Native writer byte count overflow"))?;
        } else {
            return invalid("Native writer introduced a non-regular file");
        }
    }
    Ok(estimate_copy(files, bytes))
}
/// Bounded append-only diagnostic output. Old logs are counted and retained,
/// never truncated or swept to make room. Validation still consumes the real
/// native process output independently of this presentation log.
pub fn append_diagnostic(root: &Path, name: &str, line: &[u8]) -> Result<()> {
    use std::io::Write;
    if !name.ends_with(".jsonl") || uuid::Uuid::parse_str(name.trim_end_matches(".jsonl")).is_err()
    {
        return invalid("Diagnostic filename must be a native job UUID");
    }
    reject_links(root)?;
    fs::create_dir_all(root)?;
    let store = Store::for_output(&root.join("budget-probe"))?;
    let limit = store.limits()?.diagnostics_bytes;
    let _guard = lock(&root.join(".append.lock"))?;
    let mut total = 0u64;
    let mut count = 0;
    for item in fs::read_dir(root)? {
        let path = item?.path();
        if path.extension().is_none_or(|ext| ext != "jsonl") {
            continue;
        }
        count += 1;
        if count > 20000 {
            return invalid("Diagnostic file count exceeds its budget; prior logs were retained");
        }
        reject_links(&path)?;
        total = total.saturating_add(fs::metadata(path)?.len());
    }
    let path = root.join(name);
    reject_links(&path)?;
    let prior = if path.exists() {
        fs::metadata(&path)?.len()
    } else {
        0
    };
    if line.len() > 65536
        || prior.saturating_add(line.len() as u64) > 4 * MIB
        || total.saturating_add(line.len() as u64) > limit
    {
        return invalid(
            "Diagnostic storage limit reached; no previous log was deleted or truncated",
        );
    }
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?
        .write_all(line)?;
    Ok(())
}
#[cfg(windows)]
fn wide(path: &Path) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    path.as_os_str().encode_wide().chain([0]).collect()
}
#[cfg(windows)]
pub fn free_bytes(path: &Path) -> Option<u64> {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetDiskFreeSpaceExW(
            path: *const u16,
            available: *mut u64,
            total: *mut u64,
            free: *mut u64,
        ) -> i32;
    }
    let mut free = 0;
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide(path).as_ptr(),
            &mut free,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    (ok != 0).then_some(free)
}
#[cfg(not(windows))]
pub fn free_bytes(_path: &Path) -> Option<u64> {
    None
}
#[cfg(windows)]
fn allocated_bytes(path: &Path) -> Option<u64> {
    use std::os::windows::io::AsRawHandle;
    #[repr(C)]
    struct Standard {
        allocation: i64,
        end: i64,
        links: u32,
        delete_pending: u8,
        directory: u8,
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetFileInformationByHandleEx(
            handle: *mut std::ffi::c_void,
            class: u32,
            info: *mut std::ffi::c_void,
            size: u32,
        ) -> i32;
    }
    let f = fs::File::open(path).ok()?;
    let mut info = Standard {
        allocation: 0,
        end: 0,
        links: 0,
        delete_pending: 0,
        directory: 0,
    };
    let ok = unsafe {
        GetFileInformationByHandleEx(
            f.as_raw_handle(),
            1,
            (&mut info as *mut Standard).cast(),
            std::mem::size_of::<Standard>() as u32,
        )
    };
    (ok != 0 && info.allocation >= 0).then_some(info.allocation as u64)
}
#[cfg(not(windows))]
fn allocated_bytes(path: &Path) -> Option<u64> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        fs::metadata(path).ok().map(|m| m.blocks() * 512)
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        None
    }
}
#[cfg(windows)]
fn file_ownership(path: &Path) -> Option<((u64, u64), u64)> {
    use std::os::windows::fs::OpenOptionsExt;
    let file=fs::OpenOptions::new().read(true).custom_flags(0x02000000).open(path).ok()?;
    file_handle_ownership(&file)
}
#[cfg(windows)]
fn file_handle_ownership(file: &fs::File) -> Option<((u64, u64), u64)> {
    use std::os::windows::io::AsRawHandle;
    #[repr(C)]
    struct Information {
        attributes: u32,
        creation: [u32; 2],
        access: [u32; 2],
        write: [u32; 2],
        volume: u32,
        size_high: u32,
        size_low: u32,
        links: u32,
        index_high: u32,
        index_low: u32,
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetFileInformationByHandle(
            handle: *mut std::ffi::c_void,
            information: *mut Information,
        ) -> i32;
    }
    // Inspect the actual opened handle, never a subsequently replaced path.
    let mut information = Information {
        attributes: 0,
        creation: [0; 2],
        access: [0; 2],
        write: [0; 2],
        volume: 0,
        size_high: 0,
        size_low: 0,
        links: 0,
        index_high: 0,
        index_low: 0,
    };
    let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut information) };
    (ok != 0).then_some(((
        information.volume as u64,
        (u64::from(information.index_high) << 32) | u64::from(information.index_low),
    ),u64::from(information.links)))
}
#[cfg(not(windows))]
fn file_ownership(path: &Path) -> Option<((u64, u64), u64)> {
    file_handle_ownership(&fs::File::open(path).ok()?)
}
#[cfg(not(windows))]
fn file_handle_ownership(file: &fs::File) -> Option<((u64, u64), u64)> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        file.metadata().ok().map(|m| ((m.dev(), m.ino()),m.nlink()))
    }
    #[cfg(not(unix))]
    {
        let _ = file;
        None
    }
}

pub(crate) fn file_identity(path:&Path)->Option<(u64,u64)> {file_ownership(path).map(|(identity,_)|identity)}
/// Compare a path against the original create-new handle during owned cleanup.
pub(crate) fn unique_file_handle_identity(file:&fs::File)->Option<(u64,u64)> {file_handle_ownership(file).filter(|(_,links)|*links==1).map(|(identity,_)|identity)}
/// A rollback may clear a generated file's Windows read-only bit. Require one
/// link so this cannot change the attributes of a user file through an alias.
pub fn unique_file_identity(path:&Path)->Option<(u64,u64)> {file_ownership(path).filter(|(_,links)|*links==1).map(|(identity,_)|identity)}

#[cfg(test)]
mod tests {
    #[test]
    fn recoverable_staging_reopens_only_unchanged_owned_bytes_for_that_revision() {
        let workspace = tempfile::tempdir().unwrap();
        let store_path = workspace.path().join("store");
        let stage = workspace.path().join("pending");
        let store = Store::open(&store_path).unwrap();
        store.set_limits(&Limits { minimum_free_bytes: 0, ..Limits::default() }).unwrap();
        let lease = store.reserve(&stage, None, MIB, Category::Staging, "batch fixture").unwrap();
        fs::create_dir(&stage).unwrap();
        lease.mark_owned().unwrap();
        let map = stage.join("a10.map");
        fs::write(&map, b"verified").unwrap();
        lease.finish_recoverable("reviewed".into()).unwrap();

        let reopened = Store::open(&store_path).unwrap();
        assert!(reopened.cleanup_plan().unwrap().eligible.is_empty());
        assert!(reopened.resume_staging(&stage, MIB, "stale review").is_err());
        let active = reopened.resume_staging(&stage, MIB, "reviewed").unwrap();
        assert!(reopened.resume_staging(&stage, MIB, "reviewed").is_err());
        assert_eq!(fs::read(&map).unwrap(), b"verified");
        active.finish_recoverable("reviewed".into()).unwrap();
        fs::write(&map, b"modified").unwrap();
        assert!(reopened.resume_staging(&stage, MIB, "reviewed").is_err());
        assert_eq!(fs::read(&map).unwrap(), b"modified");
        assert!(reopened.cleanup_plan().unwrap().eligible.is_empty());
    }

    use super::*;
    // Deterministically schedule another ordinary catalog owner at the last
    // pre-lock boundary. Thread-local state cannot affect parallel fixtures.
    std::thread_local! {
        static CLEANUP_REVIEW_HOOK: std::cell::RefCell<Option<Box<dyn FnOnce()>>> = std::cell::RefCell::new(None);
        static CLEANUP_DELETION_HOOK: std::cell::RefCell<Option<Box<dyn FnOnce()>>> = std::cell::RefCell::new(None);
        static CLEANUP_DISPOSAL_HOOK: std::cell::RefCell<Option<Box<dyn FnOnce()>>> = std::cell::RefCell::new(None);
        static LEASE_RETIREMENT_HOOK: std::cell::RefCell<Option<Box<dyn FnOnce()>>> = std::cell::RefCell::new(None);
        static LOCK_OPEN_HOOK: std::cell::RefCell<Option<Box<dyn FnOnce()>>> = std::cell::RefCell::new(None);
        static LEASE_DISPOSITION_HOOK: std::cell::RefCell<Option<Box<dyn FnOnce()>>> = std::cell::RefCell::new(None);
    }
    pub(super) fn run_lock_open_hook() {
        let hook = LOCK_OPEN_HOOK.with(|slot| slot.borrow_mut().take());
        if let Some(hook) = hook { hook(); }
    }
    #[cfg(windows)]
    pub(super) fn run_lease_disposition_hook() {
        let hook = LEASE_DISPOSITION_HOOK.with(|slot| slot.borrow_mut().take());
        if let Some(hook) = hook { hook(); }
    }
    pub(super) fn run_lease_retirement_hook() {
        let hook = LEASE_RETIREMENT_HOOK.with(|slot| slot.borrow_mut().take());
        if let Some(hook) = hook { hook(); }
    }
    #[test]
    fn history_save_rechecks_native_source_after_the_save_lock_opens() {
        use crate::{library::Library, maps, project::{self, Project, Source}, workspace_history::{Head, Session, Snapshot}};

        let root = tempfile::tempdir().unwrap();
        let library = Library::workspace(&root.path().join("library")).unwrap();
        let source_file = root.path().join("source.map");
        let original = b"original test-owned source";
        fs::write(&source_file, original).unwrap();
        let mut project = Project::new("Saved source");
        project.source = Some(Source {
            original_path: source_file.clone(), preserved_path: source_file.clone(),
            sha256: maps::hash_file(&source_file).unwrap(), cache_version: 609,
            engine: "Halo Custom Edition".into(), scenario_path: "levels/test".into(),
            archive: None, resource_directory: None, resource_sha256: Default::default(), audio_resources: None,
        });
        library.save(&project, None).unwrap();
        let directory = library.project_dir(&project.id).unwrap();
        let descriptor = directory.join("project.gsproject");
        let journal = directory.join("window-history");
        let mut history = Session::default();
        let original_key = uuid::Uuid::new_v4().to_string();
        history.commit(&journal, &project, 0,
            Head { current: original_key.clone(), past: vec![], future: vec![], dirty: true, limit: 8,saved_key:None },
            vec![Snapshot { key: original_key.clone(), project: project.clone() }],
        ).unwrap();
        library.save_with_history(&mut history, &project).unwrap();
        let saved = project::FileRevision::capture(&descriptor).unwrap();
        let recovery = project::project_recovery_path(&descriptor).unwrap();
        let previous_recovery = project::FileRevision::capture(&recovery).unwrap();

        project.title = "Acknowledged draft".into();
        let draft_key = uuid::Uuid::new_v4().to_string();
        history.commit(&journal, &project, 1,
            Head { current: draft_key.clone(), past: vec![original_key.clone()], future: vec![], dirty: true, limit: 8,saved_key:None },
            vec![Snapshot { key: draft_key.clone(), project: project.clone() }],
        ).unwrap();
        let changed = b"edited independently during Save";
        let target = source_file.clone();
        LOCK_OPEN_HOOK.with(|slot| *slot.borrow_mut() = Some(Box::new(move || {
            fs::write(target, changed).unwrap();
        })));
        let error = library.save_with_history(&mut history, &project).unwrap_err().to_string();
        assert!(error.contains("source map changed outside Spark"), "{error}");
        assert_eq!(fs::read(&source_file).unwrap(), changed);
        assert_eq!(project::FileRevision::capture(&descriptor).unwrap(), saved);
        assert_eq!(project::FileRevision::capture(&recovery).unwrap(), previous_recovery);
        let durable_head = Session::default().read(&journal, &project).unwrap().unwrap().head;
        assert_eq!(durable_head.current, original_key);
        assert!(!durable_head.dirty);
        let pending_head = history.read(&journal, &project).unwrap().unwrap().head;
        assert_eq!(pending_head.current, draft_key);
        assert!(pending_head.dirty);

        fs::write(&source_file, original).unwrap();
        library.save_with_history(&mut history, &project).unwrap();
        let reopened_library = Library::workspace(&root.path().join("library")).unwrap();
        assert_eq!(reopened_library.saved_project(&project.id).unwrap().title, project.title);
        let reopened = Session::default().read(&journal, &project).unwrap().unwrap().head;
        assert_eq!(reopened.current, draft_key);
        assert_eq!(reopened.past, vec![original_key]);
        assert!(!reopened.dirty);
    }

    #[test]
    fn lock_admission_refuses_a_replaced_name_after_opening_the_original() {
        let root = tempfile::tempdir().unwrap();let target = root.path().join("operation.lock");
        fs::write(&target, b"").unwrap();let candidate = target.clone();
        let foreign = std::rc::Rc::new(std::cell::RefCell::new(None));let captured = foreign.clone();
        LOCK_OPEN_HOOK.with(|slot| *slot.borrow_mut() = Some(Box::new(move || {
            fs::rename(&candidate, candidate.with_extension("detached")).unwrap();
            let owner = fs::OpenOptions::new().read(true).write(true).create_new(true).open(&candidate).unwrap();
            owner.try_lock().unwrap();*captured.borrow_mut() = Some(owner);
        })));
        assert!(lock(&target).is_err(), "a lock on the old object must never certify the replacement name");
        assert!(target.exists());assert!(lock(&target).is_err());
        drop(foreign.borrow_mut().take());assert!(lock(&target).is_ok());
    }
    #[cfg(windows)]
    fn lease_retirement_preserves_active_owner(replace: bool) {
        let root = tempfile::tempdir().unwrap();let store = Store::open(&root.path().join("storage")).unwrap();
        let output = root.path().join("native-output");let lease = store.reserve(&output, None, 65536, Category::Staging, "lease retirement fixture").unwrap();
        fs::create_dir(&output).unwrap();fs::write(output.join("generated.tag"), b"generated source").unwrap();drop(lease);
        let plan = store.cleanup_plan().unwrap();let id = plan.eligible[0].id.clone();
        let record = store.root.join("leases").join(format!("{id}.lock"));let candidate = record.clone();
        let foreign = std::rc::Rc::new(std::cell::RefCell::new(None));let captured = foreign.clone();
        let admitted = std::rc::Rc::new(std::cell::Cell::new(false));let observed = admitted.clone();
        LEASE_RETIREMENT_HOOK.with(|slot| *slot.borrow_mut() = Some(Box::new(move || {
            if replace { fs::rename(&candidate, candidate.with_extension("detached")).unwrap(); }
            let owner = fs::OpenOptions::new().read(true).write(true).create(replace).truncate(false).open(&candidate).unwrap();
            match owner.try_lock() {
                Ok(()) => { observed.set(true);*captured.borrow_mut() = Some(owner); }
                Err(fs::TryLockError::WouldBlock) if !replace => {},
                other => panic!("unexpected owner admission: {other:?}"),
            }
        })));
        let result = store.cleanup(&plan, &[id], true);
        if admitted.get() {
            assert!(record.exists(), "cleanup must not remove another active owner's empty record");
            assert!(lock(&record).is_err(), "the other owner must remain authoritative");
            drop(foreign.borrow_mut().take());assert!(lock(&record).is_ok());
        } else { result.unwrap();assert!(!record.exists()); }
        assert!(!output.exists());
    }
    #[cfg(windows)] #[test]
    fn lease_retirement_preserves_a_named_replacement_owned_by_another_handle() { lease_retirement_preserves_active_owner(true); }
    #[cfg(windows)] #[test]
    fn lease_retirement_does_not_unlink_a_newly_acquired_original_record() { lease_retirement_preserves_active_owner(false); }
    #[cfg(windows)]
    #[test]
    fn lease_retirement_keeps_lock_authority_until_the_name_is_retired() {
        let root = tempfile::tempdir().unwrap();let record = root.path().join("operation.lock");
        let held = lock(&record).unwrap();let candidate = record.clone();
        LEASE_DISPOSITION_HOOK.with(|slot| *slot.borrow_mut() = Some(Box::new(move || {
            if let Ok(peer) = fs::OpenOptions::new().read(true).write(true).open(&candidate) {
                assert!(matches!(peer.try_lock(), Err(fs::TryLockError::WouldBlock)), "a new owner must not enter while retirement holds the original lock");
            }
        })));
        retire_locked_lease(&record, &held).unwrap();
        assert_eq!(held.metadata().unwrap().len(), 0);
        drop(held);assert!(!record.exists());assert_eq!(fs::read_dir(root.path()).unwrap().count(), 0);
    }
    #[cfg(windows)]
    #[test]
    fn lease_retirement_does_not_accumulate_empty_records_after_normal_cleanup() {
        let root = tempfile::tempdir().unwrap();let store = Store::open(&root.path().join("storage")).unwrap();
        for number in 0..5 {
            let output = root.path().join(format!("generated-{number}"));
            let lease = store.reserve(&output, None, 65536, Category::Staging, "normal retirement fixture").unwrap();
            fs::create_dir(&output).unwrap();fs::write(output.join("generated.tag"), b"generated source").unwrap();drop(lease);
            let plan = store.cleanup_plan().unwrap();assert_eq!(plan.eligible.len(), 1);
            store.cleanup(&plan, &[plan.eligible[0].id.clone()], true).unwrap();
            assert!(!output.exists());assert!(store.entries().unwrap().is_empty());
            assert_eq!(fs::read_dir(store.root.join("leases")).unwrap().count(), 0);
        }
    }
    pub(super) fn run_cleanup_review_hook() {
        let hook = CLEANUP_REVIEW_HOOK.with(|slot| slot.borrow_mut().take());
        if let Some(hook) = hook { hook(); }
    }
    pub(super) fn run_cleanup_deletion_hook() {
        let hook = CLEANUP_DELETION_HOOK.with(|slot| slot.borrow_mut().take());
        if let Some(hook) = hook { hook(); }
    }
    #[cfg(windows)]
    pub(super) fn run_cleanup_disposal_hook() {
        let hook = CLEANUP_DISPOSAL_HOOK.with(|slot| slot.borrow_mut().take());
        if let Some(hook) = hook { hook(); }
    }
    #[cfg(windows)]
    fn cleanup_race_retains_foreign_data(kind: &'static str) {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("storage")).unwrap();
        let output = root.path().join("native-output");
        let lease = store.reserve(&output, None, 65536, Category::Staging, "cleanup race fixture").unwrap();
        fs::create_dir_all(output.join("tags")).unwrap();
        fs::write(output.join("tags/generated.tag"), b"generated source").unwrap();
        drop(lease);
        let plan = store.cleanup_plan().unwrap();assert_eq!(plan.eligible.len(), 1);
        let id = plan.eligible[0].id.clone();
        let candidate = output.clone();
        let marker_file = marker(&output);
        let foreign_file = match kind {
            "marker" => marker_file.clone(),
            "write" => output.join("tags/generated.tag"),
            _ => output.join("tags/foreign.tag"),
        };
        let accepted = std::rc::Rc::new(std::cell::Cell::new(false));
        let observed = accepted.clone();
        CLEANUP_DELETION_HOOK.with(|slot| *slot.borrow_mut() = Some(Box::new(move || {
            let result = match kind {
                "root" => fs::rename(&candidate, candidate.with_extension("detached")),
                "child" => fs::rename(candidate.join("tags"), candidate.join("detached-tags")),
                "write" => fs::write(candidate.join("tags/generated.tag"), b"another author's unique source"),
                "insert" => fs::write(candidate.join("tags/foreign.tag"), b"another author's unique source"),
                "marker" => fs::write(&marker_file, b"another author's unique source"),
                _ => unreachable!(),
            };
            if let Err(error) = &result { assert!(matches!(error.raw_os_error(), Some(5 | 32)), "unexpected refusal: {error}"); }
            observed.set(result.is_ok());
            if result.is_ok() && matches!(kind, "root" | "child") {
                fs::create_dir_all(candidate.join("tags")).unwrap();
                fs::write(candidate.join("tags/foreign.tag"), b"another author's unique source").unwrap();
            }
        })));
        let result = store.cleanup(&plan, &[id.clone()], true);
        if accepted.get() {
            assert!(result.is_err(), "cleanup must not sweep a post-review foreign revision ({kind})");
            assert_eq!(fs::read(&foreign_file).unwrap(), b"another author's unique source");
            assert!(store.entries().unwrap().iter().any(|entry| entry.id == id));
            if kind == "insert" { assert_eq!(fs::read(output.join("tags/generated.tag")).unwrap(), b"generated source"); }
        } else {
            result.unwrap();
            assert!(!output.exists());
            assert!(!store.entries().unwrap().iter().any(|entry| entry.id == id));
        }
    }
    #[cfg(windows)] #[test]
    fn cleanup_retains_root_replaced_after_review() { cleanup_race_retains_foreign_data("root"); }
    #[cfg(windows)] #[test]
    fn cleanup_retains_child_directory_replaced_after_review() { cleanup_race_retains_foreign_data("child"); }
    #[cfg(windows)] #[test]
    fn cleanup_retains_file_changed_after_review() { cleanup_race_retains_foreign_data("write"); }
    #[cfg(windows)] #[test]
    fn cleanup_retains_unknown_child_added_after_review() { cleanup_race_retains_foreign_data("insert"); }
    #[cfg(windows)] #[test]
    fn cleanup_retains_owner_marker_changed_after_review() { cleanup_race_retains_foreign_data("marker"); }
    #[test]
    fn cleanup_plan_retains_replaced_directory_with_unchanged_descendant_files() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("storage")).unwrap();
        let output = root.path().join("native-output");
        let lease = store.reserve(&output, None, 65536, Category::Staging, "directory identity fixture").unwrap();
        fs::create_dir_all(output.join("tags")).unwrap();
        fs::write(output.join("tags/generated.tag"), b"generated source").unwrap();
        drop(lease);
        assert_eq!(store.cleanup_plan().unwrap().eligible.len(), 1);
        let file_id = file_identity(&output.join("tags/generated.tag"));
        let directory_id = file_identity(&output);
        let detached = output.with_extension("detached");
        fs::rename(&output, &detached).unwrap();
        fs::create_dir(&output).unwrap();
        fs::rename(detached.join("tags"), output.join("tags")).unwrap();
        assert_eq!(file_identity(&output.join("tags/generated.tag")), file_id);
        assert_ne!(file_identity(&output), directory_id);
        assert!(store.cleanup_plan().unwrap().eligible.is_empty(), "a new directory cannot inherit the old cleanup approval");
        assert_eq!(fs::read(output.join("tags/generated.tag")).unwrap(), b"generated source");
    }
    #[cfg(windows)]
    #[test]
    fn cleanup_retains_child_created_after_the_final_name_check() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("storage")).unwrap();
        let output = root.path().join("native-output");
        let lease = store.reserve(&output, None, 65536, Category::Staging, "late cleanup insertion").unwrap();
        fs::create_dir_all(output.join("tags")).unwrap();
        fs::write(output.join("tags/generated.tag"), b"generated source").unwrap();
        drop(lease);
        let marker_path = marker(&output);
        let marker_bytes = fs::read(&marker_path).unwrap();
        let plan = store.cleanup_plan().unwrap();let id = plan.eligible[0].id.clone();
        let foreign = output.join("tags/foreign.tag");let inserted = foreign.clone();
        CLEANUP_DISPOSAL_HOOK.with(|slot| *slot.borrow_mut() = Some(Box::new(move || {
            fs::write(inserted, b"another author's late source").unwrap();
        })));
        let error = store.cleanup(&plan, &[id.clone()], true).unwrap_err();
        assert!(error.to_string().contains("Some confirmed generated files may already be removed"));
        assert_eq!(fs::read(foreign).unwrap(), b"another author's late source");
        assert_eq!(fs::read(marker_path).unwrap(), marker_bytes);
        assert!(store.entries().unwrap().iter().any(|entry| entry.id == id));
        assert!(store.cleanup_plan().unwrap().eligible.is_empty());
    }
    #[test]
    fn cleanup_retains_legacy_directory_digest_without_silently_recertifying_it() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("storage")).unwrap();
        let output = root.path().join("native-output");
        let lease = store.reserve(&output, None, 65536, Category::Staging, "legacy digest fixture").unwrap();
        fs::create_dir(&output).unwrap();fs::write(output.join("generated.tag"), b"generated source").unwrap();drop(lease);
        let legacy = vec![(PathBuf::new(), String::new()), (PathBuf::from("generated.tag"), crate::maps::hash_file(&output.join("generated.tag")).unwrap())];
        let old_digest = crate::hex_bytes(sha2::Sha256::digest(serde_json::to_vec(&legacy).unwrap()));
        let mut entries = store.entries().unwrap();let id = entries[0].id.clone();entries[0].content_snapshot = old_digest.clone();
        write(&store.root.join("entries.json"), &entries).unwrap();
        let plan = store.cleanup_plan().unwrap();assert!(plan.eligible.is_empty());assert!(plan.protected.contains(&id));
        assert_eq!(store.entries().unwrap()[0].content_snapshot, old_digest);
        assert_eq!(fs::read(output.join("generated.tag")).unwrap(), b"generated source");
    }
    #[test]
    fn cleanup_preserves_output_accepted_between_review_and_catalog_lock() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("storage")).unwrap();
        let output = root.path().join("native-output");
        let lease = store.reserve(&output, None, 65536, Category::Staging, "native fixture").unwrap();
        fs::create_dir(&output).unwrap();
        fs::write(output.join("accepted.map"), b"previous-good native output").unwrap();
        drop(lease);
        let plan = store.cleanup_plan().unwrap();
        assert_eq!(plan.eligible.len(), 1);
        let id = plan.eligible[0].id.clone();
        let owner = store.clone();
        let accepted_id = id.clone();
        CLEANUP_REVIEW_HOOK.with(|slot| *slot.borrow_mut() = Some(Box::new(move || {
            owner.update(&accepted_id, "ready", true, Some("accepted-source-revision".into())).unwrap();
        })));
        let result = store.cleanup(&plan, &[id.clone()], true);
        assert!(result.is_err(), "a newly accepted output must never be deleted using the earlier review");
        assert_eq!(fs::read(output.join("accepted.map")).unwrap(), b"previous-good native output");
        let entry = store.entries().unwrap().into_iter().find(|entry| entry.id == id).unwrap();
        assert!(entry.protected);
        assert_eq!(entry.source_revision.as_deref(), Some("accepted-source-revision"));
    }

    #[test]
    fn stale_native_data_override_cannot_recreate_retired_repository_folder() {
        let root=tempfile::tempdir().unwrap();let repo=root.path().join("Spark");
        fs::create_dir_all(repo.join("src-tauri")).unwrap();
        fs::write(repo.join("Cargo.toml"),b"[workspace]").unwrap();
        fs::write(repo.join("src-tauri/tauri.conf.json"),b"{}").unwrap();
        let retired=repo.join(".local/old-library");
        assert!(crate::library::Library::open(&retired).is_err());
        assert!(Store::for_output(&retired.join("jobs/new")).is_err());
        assert!(!repo.join(".local").exists());
        assert!(crate::library::Library::open(&repo.join("artifacts/qa/current/library")).is_ok());
        assert!(crate::library::Library::open(&root.path().join("home/.local/share/spark")).is_ok());
    }
    #[cfg(windows)]
    #[test]
    fn connected_halo_scan_reports_junctions_without_walking_or_certifying_them() {
        let root = tempfile::tempdir().unwrap();
        let halo = root.path().join("halo");
        let outside = root.path().join("other");
        fs::create_dir(&halo).unwrap();
        fs::create_dir(&outside).unwrap();
        fs::write(halo.join("own.map"), b"own map").unwrap();
        fs::write(outside.join("unrelated.map"), b"must not be counted").unwrap();
        let link = halo.join("linked");
        let output = crate::steam::command("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", "New-Item -ItemType Junction -Path $env:SPARK_USAGE_LINK -Target $env:SPARK_USAGE_SOURCE | Out-Null"])
            .env("SPARK_USAGE_LINK", &link)
            .env("SPARK_USAGE_SOURCE", &outside)
            .output().unwrap();
        assert!(output.status.success());
        let result = measure_folders(std::slice::from_ref(&halo));
        let selected_link = measure_folders(std::slice::from_ref(&link));
        fs::remove_dir(&link).unwrap();
        let result = result.unwrap();
        assert_eq!(result.skipped_links, 1);
        assert_eq!(result.total.files, 1);
        assert_eq!(result.total.logical_bytes, 7);
        assert!(result.total.fingerprint.is_empty());
        assert!(selected_link.is_err());
        assert_eq!(
            fs::read(outside.join("unrelated.map")).unwrap(),
            b"must not be counted"
        );
    }
    #[test]
    fn connected_halo_totals_do_not_double_count_overlaps_or_shared_physical_files() {
        let root = tempfile::tempdir().unwrap();
        let installation = root.path().join("halo");
        let maps = installation.join("maps");
        fs::create_dir_all(&maps).unwrap();
        fs::write(installation.join("halo.exe"), vec![1u8; 10000]).unwrap();
        fs::write(maps.join("sound.map"), vec![2u8; 20000]).unwrap();
        fs::hard_link(maps.join("sound.map"), maps.join("shared.map")).unwrap();
        let single = measure(&installation).unwrap();
        let group = measure_folders(&[maps.clone(), installation.clone(), maps]).unwrap();
        assert_eq!(group.folders.len(), 2);
        assert_eq!(group.total.files, 3);
        assert_eq!(group.total.logical_bytes, 50000);
        assert_eq!(group.total.allocated_bytes, single.allocated_bytes);
        assert_eq!(
            group
                .folders
                .iter()
                .find(|(p, _)| p.ends_with("maps"))
                .unwrap()
                .1
                .logical_bytes,
            40000
        );
        assert_eq!(
            fs::read(installation.join("halo.exe")).unwrap(),
            vec![1u8; 10000]
        );
    }
    #[test]
    fn repository_outputs_refuse_a_persistent_ledger_before_any_creation() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join("Cargo.toml"), "# fixture repository").unwrap();
        fs::write(root.path().join("AGENTS.md"), "Preserve source").unwrap();
        let mut nested = root.path().to_owned();
        for _ in 0..20 {
            nested.push("q");
        }
        fs::create_dir_all(&nested).unwrap();
        fs::write(nested.join("library.sqlite3"), b"fixture library marker").unwrap();
        assert!(Store::for_output(&root.path().join("jobs/job")).is_err());
        assert!(Store::for_output(&nested.join("jobs/job")).is_err());
        assert!(Store::existing_for_output(&nested.join("jobs/job")).is_err());
        assert!(!root.path().join("artifacts").exists());
        assert!(!nested.join("storage-v1").exists());
        assert!(!nested.join(".spark-storage-v1").exists());
        assert!(!root.path().join(".local").exists());
    }
    #[test]
    fn external_library_keeps_its_storage_owner_without_creating_repository_data() {
        let root = tempfile::tempdir().unwrap();
        fs::write(
            root.path().join("library.sqlite3"),
            b"selected external library",
        )
        .unwrap();
        let store = Store::for_output(&root.path().join("jobs/job")).unwrap();
        assert_eq!(
            store.root(),
            fs::canonicalize(root.path().join("storage-v1")).unwrap()
        );
        assert!(!root.path().join("artifacts").exists());
        assert!(!root.path().join(".local").exists());
    }
    #[test]
    fn reservations_refuse_outputs_nested_in_their_original_source() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("ledger")).unwrap();
        let source = root.path().join("original-tags");
        fs::create_dir(&source).unwrap();
        fs::write(source.join("native.tag"), b"original native input").unwrap();
        let output = source.join("job").join("tags");
        assert!(store
            .reserve(
                &output,
                Some(&source),
                65536,
                Category::Staging,
                "recursive copy"
            )
            .is_err());
        assert!(!output.exists());
        assert!(store.overview().unwrap().entries.is_empty());
        assert_eq!(
            fs::read(source.join("native.tag")).unwrap(),
            b"original native input"
        );
    }
    #[test]
    fn reservations_resolve_existing_ancestors_and_reject_source_overlap() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("ledger")).unwrap();
        let source = root.path().join("OriginalNativeTags");
        fs::create_dir_all(source.join("existing")).unwrap();
        let native = source.join("original.tag");
        fs::write(&native, b"original bytes").unwrap();
        for output in [
            source.clone(),
            root.path().to_owned(),
            source.join("existing/next"),
            source.join("not-created/nested"),
            source.join("not-created/../new-job"),
        ] {
            assert!(store.reserve(&output, Some(&source), 65536, Category::Staging, "source overlap").is_err(), "{}", output.display());
        }
        let relative_source = std::env::current_dir().unwrap();
        assert!(store.reserve(Path::new("./uncreated-native-job"), Some(&relative_source), 65536, Category::Staging, "relative overlap").is_err());
        assert!(!relative_source.join("uncreated-native-job").exists());
        assert!(store.overview().unwrap().entries.is_empty());
        assert_eq!(fs::read(&native).unwrap(), b"original bytes");
        let output = root.path().join("outside/new-job");
        let lease = store.reserve(&output, Some(&source), 65536, Category::Staging, "valid sibling").unwrap();
        assert_eq!(store.overview().unwrap().entries[0].path, crate::native_staging::canonical_destination(&output).unwrap());
        assert!(!output.exists());
        fs::create_dir_all(&output).unwrap();
        lease.finish_disposable().unwrap();
        assert!(store.overview().unwrap().entries.is_empty());
    }
    #[test]
    fn reservations_reject_real_link_ancestors_before_recording_a_lease() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("ledger")).unwrap();
        let source = root.path().join("original");
        fs::create_dir(&source).unwrap();
        let link = root.path().join("alias");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&source, &link).unwrap();
        #[cfg(windows)]
        {
            let result = std::process::Command::new("cmd.exe").args(["/d", "/c", "mklink", "/J"]).arg(&link).arg(&source).output().unwrap();
            assert!(result.status.success(), "{}", String::from_utf8_lossy(&result.stderr));
        }
        assert!(store.reserve(&link.join("not-created/job"), Some(&source), 65536, Category::Staging, "alias overlap").is_err());
        assert!(!source.join("not-created").exists());
        assert!(store.overview().unwrap().entries.is_empty());
    }
    #[cfg(windows)]
    #[test]
    fn windows_native_output_spelling_cannot_evade_containment_or_create_source_ledger() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("ledger")).unwrap();
        let source = root.path().join("LongNativeSourceFolder");
        fs::create_dir(&source).unwrap();
        // Exercise GetShortPathNameW against a real Windows directory. On a
        // volume with 8.3 names disabled, the API returns the ordinary spelling.
        use std::os::windows::ffi::{OsStrExt, OsStringExt};
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GetShortPathNameW(long: *const u16, short: *mut u16, length: u32) -> u32;
        }
        let wide: Vec<u16> = source.as_os_str().encode_wide().chain(Some(0)).collect();
        let mut short = vec![0u16; 32768];
        let length = unsafe { GetShortPathNameW(wide.as_ptr(), short.as_mut_ptr(), short.len() as u32) };
        assert!(length > 0 && (length as usize) < short.len());
        let short = PathBuf::from(std::ffi::OsString::from_wide(&short[..length as usize]));
        let verbatim = fs::canonicalize(&source).unwrap();
        for spelling in [source.clone(), short, verbatim, PathBuf::from(source.to_string_lossy().to_lowercase())] {
            assert!(store.reserve(&spelling.join("uncreated/job"), Some(&source), 65536, Category::Staging, "Windows containment").is_err());
        }
        assert!(store.overview().unwrap().entries.is_empty());
        fs::write(source.join("Cargo.toml"), "# fixture").unwrap();
        fs::write(source.join("AGENTS.md"), "owner").unwrap();
        assert!(Store::for_output(&source.join("jobs/new")).is_err());
        assert!(!source.join("artifacts").exists());
    }
    #[cfg(windows)]
    #[test]
    fn completed_legacy_path_spelling_keeps_its_exact_owner_during_disposal() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("ledger")).unwrap();
        let output = root.path().join("legacy-output");
        let lease = store.reserve(&output, None, 65536, Category::Staging, "legacy spelling fixture").unwrap();
        fs::create_dir(&output).unwrap();
        fs::write(output.join("test.tag"), b"test-only native output").unwrap();
        lease.finish(false, None).unwrap();
        let mut rows = store.entries().unwrap();
        rows[0].path = output.clone();
        write(&store.root.join("entries.json"), &rows).unwrap();
        let file = marker(&output);
        let mut owner: Owner = read_json(&file).unwrap();
        owner.path = output.clone();
        write(&file, &owner).unwrap();
        assert!(store.dispose_completed(&output).unwrap() > 0);
        assert!(!output.exists());
        assert!(!file.exists());
        assert!(store.overview().unwrap().entries.is_empty());
    }
    #[test]
    fn completed_disposable_staging_is_removed_without_accumulating_equivalent_jobs() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("ledger")).unwrap();
        let source = root.path().join("native.tag");
        fs::write(&source, b"preserved source").unwrap();
        for attempt in 0..12 {
            let output = root.path().join(format!("scratch-{attempt}"));
            let lease = store
                .reserve(
                    &output,
                    Some(&source),
                    65536,
                    Category::Staging,
                    "disposable compiler scratch",
                )
                .unwrap();
            fs::create_dir(&output).unwrap();
            fs::write(output.join("native.tag"), b"small native staging fixture").unwrap();
            lease.mark_owned().unwrap();
            assert!(store.dispose_completed(&output).is_err());
            lease.finish_disposable().unwrap();
            assert!(!output.exists());
            assert!(!marker(&output).exists());
            let overview = store.overview().unwrap();
            assert!(overview.entries.is_empty());
            assert_eq!(overview.accounted_bytes, 0);
            assert_eq!(
                fs::read_dir(store.root().join("leases")).unwrap().count(),
                0
            );
        }
        assert_eq!(fs::read(source).unwrap(), b"preserved source");
        assert!(!root.path().join(".local").exists());
    }
    #[test]
    fn disposable_cleanup_refuses_same_size_changed_bytes_with_restored_timestamp() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("ledger")).unwrap();
        let output = root.path().join("scratch");
        let lease = store
            .reserve(&output, None, 65536, Category::Staging, "completed scratch")
            .unwrap();
        fs::create_dir(&output).unwrap();
        let file = output.join("native.tag");
        fs::write(&file, b"old!").unwrap();
        lease.finish(false, None).unwrap();
        assert!(store.cleanup_plan().unwrap().eligible.is_empty());
        let before = measure(&output).unwrap();
        let modified = fs::metadata(&file).unwrap().modified().unwrap();
        fs::write(&file, b"new!").unwrap();
        fs::File::options()
            .write(true)
            .open(&file)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(modified))
            .unwrap();
        assert_eq!(measure(&output).unwrap().fingerprint, before.fingerprint);
        assert!(store.dispose_completed(&output).is_err());
        assert_eq!(fs::read(file).unwrap(), b"new!");
    }
    #[test]
    fn disposable_staging_under_an_active_or_accepted_native_parent_is_retained() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(&root.path().join("ledger")).unwrap();
        let parent = root.path().join("native-build");
        let parent_lease = store
            .reserve(&parent, None, 131072, Category::Staging, "native owner")
            .unwrap();
        fs::create_dir(&parent).unwrap();
        let child = parent.join("tags");
        let child_lease = store
            .reserve(&child, None, 65536, Category::Staging, "native input")
            .unwrap();
        fs::create_dir(&child).unwrap();
        fs::write(child.join("authored.tag"), b"accepted native source").unwrap();
        child_lease.finish(false, None).unwrap();
        assert!(store.dispose_completed(&child).is_err());
        parent_lease
            .finish(true, Some("accepted-native-revision".into()))
            .unwrap();
        assert!(store.dispose_completed(&child).is_err());
        assert_eq!(
            fs::read(child.join("authored.tag")).unwrap(),
            b"accepted native source"
        );
    }
    #[test]
    fn saved_source_references_protect_equivalent_windows_paths_and_settings() {
        let target = Path::new(r"D:\Spark\jobs\candidate");
        for reference in [
            r"\\?\D:\SPARK\jobs\candidate\tags\door.device_machine",
            "d:/spark/jobs/candidate/./tags",
            r"D:\Spark\jobs\candidate",
            r"D:\Spark\jobs",
        ] {
            assert!(document_references_path(
                &serde_json::json!({"source": {"tags": reference}}),
                target
            ));
        }
        assert!(!document_references_path(
            &serde_json::json!({"path": r"D:\Spark\jobs\candidate-other"}),
            target
        ));
        assert!(document_references_path(
            &serde_json::json!([r"\\?\UNC\SERVER\Share\tags\door"]),
            Path::new(r"\\server\share\tags")
        ));
        let root = tempfile::tempdir().unwrap();
        let library = crate::library::Library::open(root.path()).unwrap();
        library
            .set_setting(
                "futureRuntimeSetting",
                &serde_json::json!({"sdk": r"\\?\D:\Spark\jobs\candidate\tags"}),
            )
            .unwrap();
        assert!(library.settings_reference_path(target).unwrap());
        assert!(!library
            .settings_reference_path(Path::new(r"D:\Spark\jobs\other"))
            .unwrap());
    }
    #[test]
    fn failed_output_used_as_another_operations_source_is_not_disposable() {
        let d = tempfile::tempdir().unwrap();
        let store = Store::open(&d.path().join("ledger")).unwrap();
        let source = d.path().join("failed-source");
        let source_lease = store
            .reserve(
                &source,
                None,
                1024 * 1024,
                Category::Staging,
                "failed source",
            )
            .unwrap();
        fs::create_dir(&source).unwrap();
        fs::write(source.join("recoverable.tag"), b"keep").unwrap();
        drop(source_lease);
        let earlier_plan = store.cleanup_plan().unwrap();
        let source_id = earlier_plan.eligible[0].id.clone();
        let output = d.path().join("dependent-job");
        let job = store
            .reserve(
                &output,
                Some(&source.join("recoverable.tag")),
                1024 * 1024,
                Category::Staging,
                "dependent source",
            )
            .unwrap();
        fs::create_dir(&output).unwrap();
        drop(job);
        assert!(!store
            .cleanup_plan()
            .unwrap()
            .eligible
            .iter()
            .any(|row| row.id == source_id));
        assert!(store.cleanup(&earlier_plan, &[source_id], true).is_err());
        assert_eq!(fs::read(source.join("recoverable.tag")).unwrap(), b"keep");
    }
    #[test]
    fn tool_budget_rejects_unreserved_growth_and_read_only_checks_create_nothing() {
        let d = tempfile::tempdir().unwrap();
        let readonly = d.path().join("original");
        fs::create_dir(&readonly).unwrap();
        assert!(Store::existing_for_output(&readonly.join("probe"))
            .unwrap()
            .is_none());
        assert_eq!(fs::read_dir(&readonly).unwrap().count(), 0);
        let store = Store::open(&d.path().join("ledger")).unwrap();
        let out = d.path().join("job");
        let lease = store
            .reserve(&out, None, 65536, Category::Staging, "bounded writer")
            .unwrap();
        fs::create_dir(&out).unwrap();
        lease.mark_owned().unwrap();
        let budget = store.tool_budget(&out).unwrap().unwrap();
        fs::write(out.join("too-large"), vec![1u8; 131072]).unwrap();
        assert!(budget.check().is_err());
        drop(lease);
        assert_eq!(store.overview().unwrap().entries[0].state, "failed");
    }
    #[test]
    fn repeated_operations_stop_before_copying_and_changed_previews_are_refused() {
        let d = tempfile::tempdir().unwrap();
        let store = Store::open(&d.path().join("ledger")).unwrap();
        let mut limits = Limits::default();
        limits.total_bytes = 65536;
        limits.staging_bytes = 65536;
        limits.minimum_free_bytes = 0;
        store.set_limits(&limits).unwrap();
        let out = d.path().join("native-job");
        let lease = store
            .reserve(&out, None, 65536, Category::Staging, "accepted fixture")
            .unwrap();
        fs::create_dir(&out).unwrap();
        fs::write(out.join("tag"), vec![42u8; 65536]).unwrap();
        lease.finish(true, Some("fixture".into())).unwrap();
        for i in 0..10 {
            let target = d.path().join(format!("repeated-{i}"));
            assert!(store
                .reserve(&target, None, 1, Category::Staging, "must refuse")
                .is_err());
            assert!(!target.exists());
        }
        limits.total_bytes = 2 * 1024 * 1024;
        limits.staging_bytes = 2 * 1024 * 1024;
        store.set_limits(&limits).unwrap();
        let failed = d.path().join("failed");
        let lease = store
            .reserve(&failed, None, 65536, Category::Staging, "failed fixture")
            .unwrap();
        fs::create_dir(&failed).unwrap();
        fs::write(failed.join("tag"), b"old").unwrap();
        drop(lease);
        let plan = store.cleanup_plan().unwrap();
        assert_eq!(plan.eligible.len(), 1);
        fs::write(failed.join("new-user-data"), b"keep").unwrap();
        assert!(store
            .cleanup(&plan, &[plan.eligible[0].id.clone()], true)
            .is_err());
        assert_eq!(fs::read(failed.join("new-user-data")).unwrap(), b"keep");
    }
    #[test]
    fn physical_allocation_deduplicates_hardlinks() {
        let d = tempfile::tempdir().unwrap();
        let a = d.path().join("a");
        fs::write(&a, vec![7u8; 10000]).unwrap();
        let one = measure(d.path()).unwrap();
        fs::hard_link(&a, d.path().join("b")).unwrap();
        let two = measure(d.path()).unwrap();
        assert_eq!(two.files, 2);
        assert_eq!(two.logical_bytes, 20000);
        assert_eq!(two.allocated_bytes, one.allocated_bytes);
        assert!(two.allocated_bytes.unwrap() >= 10000);
    }
    // A real child process holds the same on-disk lease that a second Spark
    // process sees. This test doubles as a crash fixture when launched by parent.
    #[test]
    fn native_lease_child() {
        let Some(root) = std::env::var_os("SPARK_LEASE_CHILD_ROOT") else {
            return;
        };
        let root = PathBuf::from(root);
        let store = Store::open(&root.join("ledger")).unwrap();
        let out = root.join("child-output");
        let lease = store
            .reserve(&out, None, 65536, Category::Staging, "real process lease")
            .unwrap();
        fs::create_dir(&out).unwrap();
        fs::write(out.join("partial"), b"not adopted").unwrap();
        lease.mark_owned().unwrap();
        fs::write(root.join("ready"), b"ready").unwrap();
        let mut input = String::new();
        std::io::stdin().read_line(&mut input).unwrap();
        drop(lease);
    }
    #[test]
    fn cross_process_lease_and_crash_recovery_keep_active_outputs() {
        let d = tempfile::tempdir().unwrap();
        let mut child = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "storage::tests::native_lease_child",
                "--nocapture",
            ])
            .env("SPARK_LEASE_CHILD_ROOT", d.path())
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(15);
        while !d.path().join("ready").is_file() && std::time::Instant::now() < deadline {
            if child.try_wait().unwrap().is_some() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
        if !d.path().join("ready").is_file() {
            let _ = child.kill();
            let _ = child.wait();
            panic!("real lease process did not become ready");
        }
        let store = Store::open(&d.path().join("ledger")).unwrap();
        store.refresh_inactive().unwrap();
        assert_eq!(store.overview().unwrap().entries[0].state, "active");
        assert!(store.cleanup_plan().unwrap().eligible.is_empty());
        child.kill().unwrap();
        child.wait().unwrap();
        store.refresh_inactive().unwrap();
        let plan = store.cleanup_plan().unwrap();
        assert_eq!(plan.eligible.len(), 1);
        assert!(d.path().join("child-output/partial").exists());
        assert_eq!(store.overview().unwrap().entries[0].state, "failed");
    }
    #[test]
    fn quotas_leases_restart_and_preview_protect_native_source() {
        let d = tempfile::tempdir().unwrap();
        let store = Store::open(&d.path().join("ledger")).unwrap();
        let mut limits = Limits::default();
        limits.total_bytes = 1024;
        limits.staging_bytes = 1024;
        limits.minimum_free_bytes = 0;
        store.set_limits(&limits).unwrap();
        let out = d.path().join("job");
        let lease = store
            .reserve(&out, None, 1024, Category::Staging, "controlled failure")
            .unwrap();
        fs::create_dir(&out).unwrap();
        fs::write(out.join("temp"), b"source-independent").unwrap();
        lease.mark_owned().unwrap();
        assert!(store
            .reserve(
                &d.path().join("other"),
                None,
                1,
                Category::Staging,
                "refused"
            )
            .is_err());
        assert!(store.cleanup_plan().unwrap().eligible.is_empty());
        drop(lease);
        let restarted = Store::open(store.root()).unwrap();
        let plan = restarted.cleanup_plan().unwrap();
        assert_eq!(plan.eligible.len(), 1);
        assert!(restarted
            .cleanup(&plan, &[plan.eligible[0].id.clone()], false)
            .is_err());
        assert!(restarted
            .cleanup(&plan, &[plan.eligible[0].id.clone()], true)
            .is_ok());
        assert!(!out.exists());
    }
    #[test]
    fn previous_good_and_unknown_directories_never_become_cache() {
        let d = tempfile::tempdir().unwrap();
        let store = Store::open(&d.path().join("ledger")).unwrap();
        let out = d.path().join("accepted");
        let lease = store
            .reserve(&out, None, 1024 * 1024, Category::Staging, "native source")
            .unwrap();
        fs::create_dir(&out).unwrap();
        fs::write(out.join("tag"), b"good").unwrap();
        lease.finish(true, Some("a".repeat(64))).unwrap();
        let unknown = d.path().join("old-job");
        fs::create_dir(&unknown).unwrap();
        assert!(store.cleanup_plan().unwrap().eligible.is_empty());
        assert_eq!(fs::read(out.join("tag")).unwrap(), b"good");
        assert!(unknown.exists());
    }
}


#[cfg(test)]
mod catalog_contention_tests {
    use super::*;
    #[test]
    fn brief_catalog_contention_waits_for_the_real_holder_without_mutating_payload() {
        let root=tempfile::tempdir().unwrap();let store=Store::open(&root.path().join("ledger")).unwrap();
        let source=root.path().join("source.tag");fs::write(&source,b"protected source").unwrap();
        let held=lock(&store.root.join("catalog.lock")).unwrap();let reader=store.clone();
        let(started_tx,started_rx)=std::sync::mpsc::channel();let(done_tx,done_rx)=std::sync::mpsc::channel();
        let task=std::thread::spawn(move||{started_tx.send(()).unwrap();done_tx.send(reader.overview()).unwrap();});
        started_rx.recv().unwrap();
        assert!(matches!(done_rx.recv_timeout(std::time::Duration::from_millis(35)),Err(std::sync::mpsc::RecvTimeoutError::Timeout)),"a transient metadata lock must wait, not reject the producer");
        drop(held);let report=done_rx.recv_timeout(std::time::Duration::from_secs(3)).unwrap().unwrap();task.join().unwrap();
        assert!(report.entries.is_empty());assert_eq!(fs::read(&source).unwrap(),b"protected source");
    }
    #[test]
    fn persistent_catalog_and_active_operation_leases_remain_fail_closed() {
        let root=tempfile::tempdir().unwrap();let store=Store::open(&root.path().join("ledger")).unwrap();
        let held=lock(&store.root.join("catalog.lock")).unwrap();
        assert!(store.overview().unwrap_err().to_string().contains("in use"));drop(held);
        let output=root.path().join("active");let lease=store.reserve(&output,None,65536,Category::Staging,"live producer").unwrap();
        fs::create_dir(&output).unwrap();fs::write(output.join("payload"),b"active").unwrap();lease.mark_owned().unwrap();
        let operation=store.root.join("leases").join(format!("{}.lock",lease.id));
        assert!(lock(&operation).is_err());assert!(store.cleanup_plan().unwrap().eligible.is_empty());
        assert!(store.dispose_completed(&output).is_err());assert_eq!(fs::read(output.join("payload")).unwrap(),b"active");
        lease.finish_disposable().unwrap();assert!(!output.exists());
    }
    #[cfg(unix)]
    #[test]
    fn duplicated_catalog_handle_lifetime_does_not_fail_completed_disposal() {
        let root=tempfile::tempdir().unwrap();let store=Store::open(&root.path().join("ledger")).unwrap();
        let output=root.path().join("completed");let lease=store.reserve(&output,None,65536,Category::Staging,"duplicate handle fixture").unwrap();
        fs::create_dir(&output).unwrap();fs::write(output.join("payload"),b"complete").unwrap();
        let held=lock(&store.root.join("catalog.lock")).unwrap();let inherited=held.try_clone().unwrap();drop(held);
        let probe=fs::OpenOptions::new().read(true).write(true).open(store.root.join("catalog.lock")).unwrap();
        assert!(matches!(probe.try_lock(),Err(fs::TryLockError::WouldBlock)));drop(probe);
        let release=std::thread::spawn(move||{std::thread::sleep(std::time::Duration::from_millis(40));drop(inherited);});
        lease.finish_disposable().unwrap();release.join().unwrap();
        assert!(!output.exists());assert!(store.overview().unwrap().entries.is_empty());
    }
    #[cfg(windows)]
    #[test]
    fn staging_adoption_survives_a_brief_windows_read_lock() {
        use std::os::windows::fs::OpenOptionsExt;
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("ledger")).unwrap();
        let pending = temp.path().join("pending");
        let target = temp.path().join("verified");
        let mut lease = store.reserve(&pending, None, 65536, Category::Staging, "tag handoff").unwrap();
        fs::create_dir(&pending).unwrap();
        lease.mark_owned().unwrap();
        fs::write(pending.join("tag"), b"verified").unwrap();
        let id = file_identity(&pending);
        // FILE_SHARE_READ | FILE_SHARE_WRITE, without FILE_SHARE_DELETE.
        let reader = fs::OpenOptions::new().read(true).custom_flags(0x02000000)
            .share_mode(3).open(&pending).unwrap();
        let busy = fs::rename(&pending, &target).unwrap_err();
        assert!(matches!(busy.raw_os_error(), Some(5 | 32)));
        std::thread::scope(|scope| {
            let release = scope.spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(100));
                drop(reader);
            });
            lease.adopt(&target).unwrap();
            release.join().unwrap();
        });
        assert_eq!(file_identity(&target), id);
        assert_eq!(lease.owned_staging_root().unwrap(), fs::canonicalize(&target).unwrap());
        assert_eq!(fs::read(target.join("tag")).unwrap(), b"verified");
        assert!(!marker(&pending).exists());
        lease.finish(true, None).unwrap();
    }

    #[test]
    fn staging_adoption_refuses_existing_targets_and_marker_conflicts() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("ledger")).unwrap();
        let pending = temp.path().join("pending");
        let mut lease = store.reserve(&pending, None, 65536, Category::Staging, "tag handoff").unwrap();
        fs::create_dir(&pending).unwrap();
        lease.mark_owned().unwrap();
        let target = temp.path().join("occupied");
        fs::create_dir(&target).unwrap();
        fs::write(target.join("user"), b"keep").unwrap();
        assert!(lease.adopt(&target).is_err());
        assert_eq!(fs::read(target.join("user")).unwrap(), b"keep");
        let claimed = temp.path().join("claimed");
        fs::write(marker(&claimed), b"keep").unwrap();
        assert!(lease.adopt(&claimed).is_err());
        assert_eq!(fs::read(marker(&claimed)).unwrap(), b"keep");
        assert!(!claimed.exists());
        assert_eq!(lease.owned_staging_root().unwrap(), fs::canonicalize(&pending).unwrap());
        lease.finish_disposable().unwrap();
    }

    #[test]
    fn active_staging_root_requires_unchanged_marker_and_category() {
        let temp=tempfile::tempdir().unwrap();let store=Store::open(&temp.path().join("ledger")).unwrap();
        let output=temp.path().join("owned");let lease=store.reserve(&output,None,65536,Category::Staging,"stopped consumer cache fixture").unwrap();
        fs::create_dir(&output).unwrap();fs::write(output.join("source"),b"keep").unwrap();
        assert!(lease.owned_staging_root().is_err());lease.mark_owned().unwrap();
        assert_eq!(lease.owned_staging_root().unwrap(),fs::canonicalize(&output).unwrap());
        let original=fs::read(marker(&output)).unwrap();
        let mut owner:Owner=read_json(&marker(&output)).unwrap();owner.id="other owner".into();write(&marker(&output),&owner).unwrap();
        assert!(lease.owned_staging_root().is_err());assert_eq!(fs::read(output.join("source")).unwrap(),b"keep");
        fs::write(marker(&output),original).unwrap();store.update(&lease.id,"active",true,None).unwrap();
        assert!(lease.owned_staging_root().is_err());store.update(&lease.id,"active",false,None).unwrap();
        lease.finish_disposable().unwrap();
    }

}
