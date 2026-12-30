//! Source-safe local MCC registration. Excession-produced metadata is preserved verbatim.
//! Microsoft documents the workflow, but does not publish a complete JSON schema. Never invent it.
use crate::{
    invalid, maps,
    project::{atomic_write, Project},
    reject_links, safe_relative, Result, SparkError,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};

/// MCC resolves a metadata scenario path to its scenario basename in maps/.
/// The cache-header name may differ from that basename in MCC.
pub fn package_map_name(scenario: &str) -> Result<String> {
    let relative = safe_relative(scenario)?;
    let leaf = relative
        .file_name()
        .and_then(|p| p.to_str())
        .ok_or_else(|| SparkError::Invalid("Scenario path has no filename".into()))?;
    Ok(format!("{leaf}.map"))
}
const ROOT_MARKER: &str = ".guilty-spark-root.json";
const OWNER: &str = "ProjectGuiltySpark/v1";
fn read_bounded(path: &Path, limit: u64) -> Result<Vec<u8>> {
    reject_links(path)?;
    let file = fs::File::open(path)?;
    if file.metadata()?.len() > limit {
        return invalid(format!(
            "{} exceeds its {} byte safety limit",
            path.display(),
            limit
        ));
    }
    let mut bytes = vec![];
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return invalid(format!("{} grew beyond its safety limit", path.display()));
    }
    Ok(bytes)
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedRoot {
    pub root: PathBuf,
    pub inbox: PathBuf,
    pub mods: PathBuf,
}
/// Discovery must not create directories or change a game installation.
pub fn inspect_managed_root(install: &Path) -> Result<Option<ManagedRoot>> {
    let root = install.join("halo1/GuiltySpark");
    reject_links(&root)?;
    if !root.exists() {
        return Ok(None);
    }
    let marker: Value = serde_json::from_slice(&read_bounded(&root.join(ROOT_MARKER), 16 * 1024)?)?;
    if marker.get("owner").and_then(Value::as_str) != Some(OWNER) {
        return invalid("GuiltySpark root belongs to an unknown owner");
    }
    let inbox = root.join("Inbox");
    let mods = root.join("Mods");
    reject_links(&inbox)?;
    reject_links(&mods)?;
    if !inbox.is_dir() || !mods.is_dir() {
        return invalid("Owned MCC root is incomplete; explicitly initialize it before deployment");
    }
    Ok(Some(ManagedRoot { root, inbox, mods }))
}
pub fn initialize(install: &Path) -> Result<ManagedRoot> {
    if !install.join("halo1/maps").is_dir() {
        return invalid("Selected installation does not contain halo1/maps");
    }
    let root = install.join("halo1/GuiltySpark");
    reject_links(&root)?;
    if root.exists() {
        let marker = root.join(ROOT_MARKER);
        if !marker.is_file() {
            return invalid("halo1/GuiltySpark already exists without an ownership marker. Its contents will not be changed.");
        }
        let v: Value = serde_json::from_slice(&read_bounded(&marker, 16 * 1024)?)?;
        if v.get("owner").and_then(Value::as_str) != Some(OWNER) {
            return invalid("GuiltySpark root belongs to an unknown owner");
        }
    } else {
        fs::create_dir(&root)?;
        atomic_write(
            &root.join(ROOT_MARKER),
            &serde_json::to_vec(&serde_json::json!({"owner":OWNER,"schemaVersion":1}))?,
            false,
        )?;
    }
    let inbox = root.join("Inbox");
    let mods = root.join("Mods");
    reject_links(&inbox)?;
    reject_links(&mods)?;
    fs::create_dir_all(&inbox)?;
    fs::create_dir_all(&mods)?;
    Ok(ManagedRoot { root, inbox, mods })
}

fn decode_manifest(bytes: &[u8]) -> Result<(String, bool, bool)> {
    if bytes.len() > 1024 * 1024 {
        return invalid("ModManifest.txt exceeds 1 MiB; registration stopped");
    }
    if bytes.starts_with(&[0xff, 0xfe]) {
        if !bytes.len().is_multiple_of(2) {
            return invalid("Malformed UTF-16 manifest");
        }
        let values: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_le_bytes(*c))
            .collect();
        let text = String::from_utf16(&values)
            .map_err(|_| SparkError::Invalid("Malformed UTF-16 manifest".into()))?;
        Ok((text, true, false))
    } else {
        let bom = bytes.starts_with(&[0xef, 0xbb, 0xbf]);
        let b = if bom { &bytes[3..] } else { bytes };
        let text = std::str::from_utf8(b)
            .map_err(|_| {
                SparkError::Invalid(
                    "Manifest is neither UTF-8 nor UTF-16LE; it was not changed".into(),
                )
            })?
            .to_string();
        Ok((text, false, bom))
    }
}
/// Rust's Windows canonical paths use the extended-length namespace. MCC's
/// manifest uses ordinary DOS/UNC paths, so preserve the same location in both
/// spellings. In particular, removing only `\\?\` from a UNC path loses its
/// leading share separators. Leave other device namespaces untouched.
fn manifest_path_spelling(value: &str) -> String {
    if let Some(tail) = value.strip_prefix("\\\\?\\") {
        if tail
            .get(..4)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("UNC\\"))
        {
            return format!("\\\\{}", &tail[4..]);
        }
        let bytes = tail.as_bytes();
        if bytes.len() >= 3
            && bytes[0].is_ascii_alphabetic()
            && bytes[1] == b':'
            && bytes[2] == b'\\'
        {
            return tail.to_owned();
        }
    }
    value.to_owned()
}
fn normalized_path(s: &str) -> String {
    let value = s.trim().trim_matches('"').replace('/', "\\");
    manifest_path_spelling(&value)
        .trim_end_matches('\\')
        .to_lowercase()
}
pub fn manifest_contains(manifest: &Path, root: &Path) -> Result<bool> {
    if !manifest.exists() {
        return Ok(false);
    }
    let (text, _, _) = decode_manifest(&read_bounded(manifest, 1024 * 1024)?)?;
    // Registration canonicalizes the selected directory. Resolve it here too:
    // Windows temp roots can contain 8.3 aliases (e.g. RUNNER~1), which spelling
    // normalization alone cannot equate with the registered long directory name.
    // Keep lexical lookup for entries whose directories are currently unavailable.
    let resolved = fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let path = resolved.to_string_lossy();
    Ok(text
        .lines()
        .any(|s| normalized_path(s) == normalized_path(&path)))
}
pub fn register_root(manifest: &Path, root: &Path) -> Result<Option<PathBuf>> {
    edit_registration(manifest, root, true)
}

pub fn unregister_empty_root(manifest: &Path, managed: &ManagedRoot) -> Result<Option<PathBuf>> {
    if crate::steam::is_mcc_running() {
        return invalid("Close MCC before disconnecting the local mods folder");
    }
    let install = managed.root.parent().and_then(Path::parent)
        .ok_or_else(|| SparkError::Invalid("Missing MCC installation".into()))?;
    let owned = inspect_managed_root(install)?
        .ok_or_else(|| SparkError::Invalid("Spark's local mods folder is missing".into()))?;
    if owned.root != managed.root || owned.mods != managed.mods {
        return invalid("The local mods folder changed. Refresh checks before disconnecting.");
    }
    edit_registration(manifest, &owned.mods, false)
}

fn edit_registration(manifest: &Path, root: &Path, register: bool) -> Result<Option<PathBuf>> {
    reject_links(manifest)?;
    reject_links(root)?;
    let value = manifest_path_spelling(&fs::canonicalize(root)?.to_string_lossy());
    if value.contains(['\n', '\r', '\0', '"']) {
        return invalid("Mod root cannot contain line breaks or quotes");
    }
    let parent = manifest
        .parent()
        .ok_or_else(|| SparkError::Invalid("Manifest has no parent directory".into()))?;
    fs::create_dir_all(parent)?;
    let lock = parent.join(".guilty-spark-manifest.lock");
    let lock_file=fs::OpenOptions::new().create_new(true).write(true).open(&lock).map_err(|e|SparkError::Invalid(format!("Manifest is locked by another operation ({e}); if the app crashed, remove only .guilty-spark-manifest.lock after closing Guilty Spark")))?;
    let result = (|| {
        let original = if manifest.exists() {
            read_bounded(manifest, 1024 * 1024)?
        } else {
            vec![]
        };
        let (mut text, utf16, bom) = decode_manifest(&original)?;
        let key = normalized_path(&value);
        if text.lines().any(|s| normalized_path(s) == key) == register {
            return Ok(None);
        }
        if register {
            let newline = if text.contains("\r\n") || !text.contains('\n') { "\r\n" } else { "\n" };
            if !text.is_empty() && !text.ends_with('\n') {
                text.push_str(newline);
            }
            text.push_str(&value);
            text.push_str(newline);
        } else {
            text = text.split_inclusive('\n').filter(|line| normalized_path(line) != key).collect();
        }
        let bytes = if utf16 {
            let mut out = vec![0xff, 0xfe];
            for v in text.encode_utf16() {
                out.extend_from_slice(&v.to_le_bytes());
            }
            out
        } else {
            let mut out = if bom { vec![0xef, 0xbb, 0xbf] } else { vec![] };
            out.extend_from_slice(text.as_bytes());
            out
        };
        let current = if manifest.exists() {
            read_bounded(manifest, 1024 * 1024)?
        } else {
            vec![]
        };
        if current != original {
            return invalid("ModManifest changed during registration; retry to preserve the other writer's entries");
        }
        if bytes.len() > 1024 * 1024 {
            return invalid("Adding this folder would exceed MCC's 1 MiB manifest limit. No changes made.");
        }
        if !register && fs::read_dir(root)?.next().transpose()?.is_some() {
            return invalid("Other files are still in the local mods folder. Remove its packages before disconnecting.");
        }
        let backup = atomic_write(manifest, &bytes, true)?;
        let readback = match read_bounded(manifest, 1024 * 1024) {
            Ok(readback) => readback,
            Err(e) => return invalid(format!("Manifest write could not be verified: {e}. Its current state was not overwritten by a blind rollback. Original backup: {backup:?}")),
        };
        if readback != bytes {
            return invalid(format!("Manifest changed after registration. The other writer's bytes were preserved; original backup: {backup:?}"));
        }
        let verified = decode_manifest(&readback).map(|(text, _, _)| {
            text.lines()
                .any(|line| normalized_path(line) == key) == register
        });
        if !matches!(verified, Ok(true)) {
            let restored = if backup.is_some() {
                atomic_write(manifest, &original, false).map(|_| ())
            } else {
                fs::remove_file(manifest).map_err(SparkError::from)
            };
            if let Err(e) = restored {
                return invalid(format!(
                    "Manifest verification and rollback failed: {e}. Original backup: {backup:?}"
                ));
            }
            return invalid("Manifest verification failed; previous configuration restored");
        }
        Ok(backup)
    })();
    drop(lock_file);
    let _ = fs::remove_file(lock);
    result
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateReport {
    pub valid: bool,
    pub title: String,
    pub engine: String,
    pub scenario_matches: bool,
    pub files: Vec<String>,
    pub blockers: Vec<String>,
}
fn gather(root: &Path, current: &Path, out: &mut Vec<PathBuf>, depth: u8) -> Result<()> {
    if depth > 8 {
        return invalid("Package metadata exceeds eight folder levels");
    }
    reject_links(current)?;
    for e in fs::read_dir(current)? {
        let e = e?;
        reject_links(&e.path())?;
        let rel = e.path().strip_prefix(root).unwrap().to_path_buf();
        // The root receipt authenticates the inventory and cannot hash itself.
        if depth == 0 && e.file_type()?.is_file() && rel == Path::new(".guilty-spark-owned.json") {
            continue;
        }
        if e.file_type()?.is_dir() {
            if !["maps", ".git", "node_modules"].contains(&e.file_name().to_string_lossy().as_ref())
            {
                gather(root, &e.path(), out, depth + 1)?;
            }
        } else {
            let ext = e
                .path()
                .extension()
                .unwrap_or_default()
                .to_string_lossy()
                .to_lowercase();
            if ["json", "png", "jpg", "jpeg", "bin", "mvar"].contains(&ext.as_str()) {
                if e.metadata()?.len() > 16 * 1024 * 1024 {
                    return invalid("A metadata file exceeds 16 MiB");
                }
                out.push(rel);
                if out.len() > 512 {
                    return invalid("Template has more than 512 metadata files");
                }
            }
        }
    }
    Ok(())
}
fn contains_scenario(v: &Value, path: &str) -> bool {
    match v {
        Value::String(s) => s
            .trim_end_matches(".scenario")
            .replace('\\', "/")
            .eq_ignore_ascii_case(&path.replace('\\', "/")),
        Value::Array(a) => a.iter().any(|v| contains_scenario(v, path)),
        Value::Object(o) => o.values().any(|v| contains_scenario(v, path)),
        _ => false,
    }
}
pub fn inspect_template(root: &Path, scenario: &str, scenario_type: u16) -> Result<TemplateReport> {
    let mut files = vec![];
    gather(root, root, &mut files, 0)?;
    let info: Value =
        serde_json::from_slice(&read_bounded(&root.join("ModInfo.json"), 16 * 1024 * 1024)?)?;
    let mut blockers = vec![];
    let engine = info
        .get("Engine")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    if engine != "Halo1" {
        blockers.push("Template must be an Excession package for Engine Halo1".into());
    }
    if info
        .pointer("/ModIdentifier/ModGuid")
        .and_then(Value::as_str)
        .and_then(|s| uuid::Uuid::parse_str(s).ok())
        .is_none()
    {
        blockers.push("ModInfo.json lacks a valid ModIdentifier.ModGuid".into());
    }
    if info
        .pointer("/ModIdentifier/HostedModIds/SteamWorkshopId")
        .and_then(Value::as_u64)
        .is_some_and(|n| n != 0)
    {
        blockers
            .push("Use a local unpublished Excession template with no Steam Workshop ID".into());
    }
    let title = info
        .pointer("/Title/Neutral")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    for required in ["ModVersion", "MinAppVersion", "MaxAppVersion"] {
        if !["Major", "Minor", "Patch"].iter().all(|k| {
            info.get(required)
                .and_then(|v| v.get(k))
                .and_then(Value::as_u64)
                .is_some()
        }) {
            blockers.push(format!(
                "Excession metadata needs {required} Major/Minor/Patch"
            ));
        }
    }
    let family = if scenario_type == 1 {
        "multiplayer"
    } else {
        "campaign"
    };
    let mut matches = false;
    for file in &files {
        if file.extension().is_some_and(|e| e == "json")
            && file
                .components()
                .next()
                .is_some_and(|c| c.as_os_str().to_string_lossy().eq_ignore_ascii_case(family))
        {
            let data: Value =
                serde_json::from_slice(&read_bounded(&root.join(file), 16 * 1024 * 1024)?)?;
            matches |= contains_scenario(&data, scenario);
        }
    }
    if !matches {
        blockers.push(format!("No {family} metadata references scenario '{scenario}'. Choose an Excession template configured for this exact scenario. This build preserves the official metadata rather than guessing its schema."));
    }
    if scenario_type == 2 {
        blockers.push("UI cache packaging is not supported".into());
    }
    Ok(TemplateReport {
        valid: blockers.is_empty(),
        title,
        engine,
        scenario_matches: matches,
        files: files
            .iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect(),
        blockers,
    })
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageReceipt {
    pub owner: String,
    pub project_id: String,
    pub build_id: String,
    pub project_fingerprint: String,
    pub files: std::collections::BTreeMap<String, String>,
    pub created_at: String,
}
pub fn package(
    root: &ManagedRoot,
    template: &Path,
    map: &Path,
    project: &Project,
    build_id: &str,
) -> Result<PathBuf> {
    project.validate()?;
    if crate::steam::is_mcc_running() {
        return invalid("Close MCC before installing local mod content");
    }
    let inspection = maps::inspect_map(map, None)?;
    if inspection.header.version != 13
        || inspection.header.extended
        || inspection.header.build.contains("synthetic parser fixture")
    {
        return invalid("Only a validated version-13 MCC cache can enter a local package");
    }
    let fingerprint = project.fingerprint()?;
    let build = project
        .builds
        .iter()
        .find(|b| {
            b.id == build_id && b.status == "validated" && b.project_fingerprint == fingerprint
        })
        .ok_or_else(|| {
            SparkError::Invalid(
                "Packaging requires a recorded validated build of the current project".into(),
            )
        })?;
    if build.sha256.as_deref() != Some(&inspection.sha256) {
        return invalid("Package input does not match the validated build hash");
    }
    if !project.scenario_path()?
            .replace('\\', "/")
            .eq_ignore_ascii_case(&inspection.scenario_path.replace('\\', "/"))
    {
        return invalid("Package map scenario differs from the source project");
    }
    let report = inspect_template(
        template,
        &inspection.scenario_path,
        inspection.header.scenario_type,
    )?;
    if !report.valid {
        return invalid(report.blockers.join("\n"));
    }
    let destination = root.mods.join(&project.id);
    reject_links(&destination)?;
    if destination.exists() {
        return invalid("This project already has a package. Remove its owned package before installing a new build; unknown files are never overwritten.");
    }
    let stage = root.root.join(format!(".package-{}", uuid::Uuid::new_v4()));
    fs::create_dir(&stage)?;
    let result = (|| -> Result<()> {
        for file in &report.files {
            let rel = safe_relative(file)?;
            let to = stage.join(&rel);
            if let Some(p) = to.parent() {
                fs::create_dir_all(p)?;
            }
            fs::copy(template.join(rel), to)?;
        }
        // The only metadata change uses the documented identifier; all map metadata is official-template data.
        let info_path = stage.join("ModInfo.json");
        let mut info: Value = serde_json::from_slice(&read_bounded(&info_path, 16 * 1024 * 1024)?)?;
        info["ModIdentifier"]["ModGuid"] = serde_json::json!(project.id);
        atomic_write(&info_path, &serde_json::to_vec_pretty(&info)?, false)?;
        let maps_dir = stage.join("maps");
        fs::create_dir_all(&maps_dir)?;
        let filename = package_map_name(&inspection.scenario_path)?;
        fs::copy(map, maps_dir.join(&filename))?;
        let mut filelist = vec![];
        gather(&stage, &stage, &mut filelist, 0)?;
        filelist.push(PathBuf::from("maps").join(filename));
        let mut hashes = std::collections::BTreeMap::new();
        for file in filelist {
            hashes.insert(
                file.to_string_lossy().to_string(),
                maps::hash_file(&stage.join(file))?,
            );
        }
        let receipt = PackageReceipt {
            owner: OWNER.into(),
            project_id: project.id.clone(),
            build_id: build_id.into(),
            project_fingerprint: project.fingerprint()?,
            files: hashes,
            created_at: chrono::Utc::now().to_rfc3339(),
        };
        atomic_write(
            &stage.join(".guilty-spark-owned.json"),
            &serde_json::to_vec_pretty(&receipt)?,
            false,
        )?;
        if crate::steam::is_mcc_running() {
            return invalid(
                "MCC started during packaging. Install cancelled before content was registered.",
            );
        }
        fs::rename(&stage, &destination)?;
        Ok(())
    })();
    if result.is_err() {
        cleanup_staging(&stage)?;
    }
    result?;
    Ok(destination)
}
fn cleanup_staging(stage: &Path) -> Result<()> {
    if !stage.exists() {
        return Ok(());
    }
    reject_links(stage)?;
    if !stage
        .file_name()
        .is_some_and(|n| n.to_string_lossy().starts_with(".package-"))
    {
        return invalid("Refusing to clean an unknown staging directory");
    }
    fn clear(p: &Path) -> Result<()> {
        reject_links(p)?;
        for e in fs::read_dir(p)? {
            let e = e?;
            reject_links(&e.path())?;
            if e.file_type()?.is_dir() {
                clear(&e.path())?;
            } else {
                fs::remove_file(e.path())?;
            }
        }
        fs::remove_dir(p)?;
        Ok(())
    }
    clear(stage)
}
fn package_inventory(root: &Path, at: &Path, out: &mut Vec<String>, depth: usize) -> Result<()> {
    if depth > 8 || out.len() > 514 {
        return invalid("Owned package exceeds supported inventory limits");
    }
    reject_links(at)?;
    for entry in fs::read_dir(at)? {
        let entry = entry?;
        reject_links(&entry.path())?;
        if entry.file_type()?.is_dir() {
            package_inventory(root, &entry.path(), out, depth + 1)?;
        } else {
            out.push(
                entry
                    .path()
                    .strip_prefix(root)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/")
                    .to_ascii_lowercase(),
            );
            if out.len() > 514 {
                return invalid("Owned package exceeds supported inventory limits");
            }
        }
    }
    Ok(())
}
pub fn verify_package(root: &ManagedRoot, project: &Project) -> Result<PackageReceipt> {
    project.validate()?;
    let package = root.mods.join(&project.id);
    reject_links(&package)?;
    let r: PackageReceipt = serde_json::from_slice(&read_bounded(
        &package.join(".guilty-spark-owned.json"),
        1024 * 1024,
    )?)?;
    if r.owner != OWNER
        || r.project_id != project.id
        || r.project_fingerprint != project.fingerprint()?
    {
        return invalid(
            "Package belongs to a different project revision; rebuild it before launching",
        );
    }
    let scenario_path = project.scenario_path()?;
    let map_name = package_map_name(&scenario_path)?;
    let map_key = format!("maps/{map_name}").to_ascii_lowercase();
    let mut normalized = std::collections::BTreeMap::new();
    if r.files.len() < 2 || r.files.len() > 513 {
        return invalid(
            "Package receipt must cover metadata and exactly one map, within supported limits",
        );
    }
    for (file, hash) in &r.files {
        let rel = safe_relative(file)?;
        let key = rel
            .to_string_lossy()
            .replace('\\', "/")
            .to_ascii_lowercase();
        if normalized.insert(key, hash).is_some()
            || hash.len() != 64
            || !hash.bytes().all(|c| c.is_ascii_hexdigit())
        {
            return invalid("Package receipt contains duplicate paths or malformed hashes");
        }
        let path = package.join(rel);
        reject_links(&path)?;
        if maps::hash_file(&path)? != *hash {
            return invalid(format!("Owned package file changed: {file}"));
        }
    }
    if !normalized.contains_key("modinfo.json") || !normalized.contains_key(&map_key) {
        return invalid("Package receipt omits required ModInfo.json or the scenario map");
    }
    let mut actual = vec![];
    package_inventory(&package, &package, &mut actual, 0)?;
    actual.retain(|p| p != ".guilty-spark-owned.json");
    if actual.len() != normalized.len() || actual.iter().any(|p| !normalized.contains_key(p)) {
        return invalid("Package files differ from the complete owned receipt");
    }
    let build = project
        .builds
        .iter()
        .find(|b| {
            b.id == r.build_id
                && b.status == "validated"
                && b.project_fingerprint == r.project_fingerprint
        })
        .ok_or_else(|| {
            SparkError::Invalid("Package has no validated build for this project revision".into())
        })?;
    if build.sha256.as_ref() != normalized.get(&map_key).copied() {
        return invalid("Packaged map hash does not match the validated build");
    }
    let map = maps::inspect_map(&package.join("maps").join(map_name), None)?;
    if map.header.version != 13
        || map.header.extended
        || map.header.build.contains("synthetic parser fixture")
        || !map
            .scenario_path
            .replace('\\', "/")
            .eq_ignore_ascii_case(&scenario_path.replace('\\', "/"))
    {
        return invalid("Packaged cache is not the expected MCC scenario");
    }
    let metadata = inspect_template(&package, &map.scenario_path, map.header.scenario_type)?;
    if !metadata.valid {
        return invalid(metadata.blockers.join("\n"));
    }
    for file in metadata.files {
        if !normalized.contains_key(&file.replace('\\', "/").to_ascii_lowercase()) {
            return invalid(format!("Package receipt omits metadata file {file}"));
        }
    }
    let info: Value = serde_json::from_slice(&read_bounded(
        &package.join("ModInfo.json"),
        16 * 1024 * 1024,
    )?)?;
    if info
        .pointer("/ModIdentifier/ModGuid")
        .and_then(Value::as_str)
        != Some(project.id.as_str())
    {
        return invalid("Package metadata identifier does not match the project");
    }
    Ok(r)
}
// Removal does not authorize launch. An older revision may be removed only
// when this project's receipt still accounts for the entire folder.
fn removal_inventory(root: &ManagedRoot, project: &Project) -> Result<Vec<PathBuf>> {
    project.validate()?;
    let package = root.mods.join(&project.id);
    reject_links(&package)?;
    let receipt: PackageReceipt = serde_json::from_slice(&read_bounded(
        &package.join(".guilty-spark-owned.json"),
        1024 * 1024,
    )?)?;
    if receipt.owner != OWNER || receipt.project_id != project.id {
        return invalid("This is not Guilty Spark-owned content");
    }
    if !(2..=513).contains(&receipt.files.len()) ||
        !receipt.files.keys().any(|name| name.eq_ignore_ascii_case("ModInfo.json")) ||
        !receipt.files.keys().any(|name| {
            let path=Path::new(name);
            path.parent()==Some(Path::new("maps")) && path.extension().is_some_and(|ext|ext.eq_ignore_ascii_case("map"))
        }) {
        return invalid("The installed package has an incomplete file list. No files were removed.");
    }
    fn all(root: &Path, at: &Path, out: &mut Vec<PathBuf>, depth: usize) -> Result<()> {
        if depth > 8 {return invalid("Unexpected folder inside the installed package");}
        reject_links(at)?;
        for e in fs::read_dir(at)? {
            let e = e?;
            reject_links(&e.path())?;
            if e.file_type()?.is_dir() {
                let before=out.len();
                all(root, &e.path(), out, depth+1)?;
                if before==out.len() {return invalid("Uninstall stopped: an unrelated empty folder is inside the package");}
            } else {
                if out.len()>=514 {return invalid("Too many files inside the installed package");}
                out.push(e.path().strip_prefix(root).unwrap().into());
            }
        }
        Ok(())
    }
    let mut actual = vec![];
    all(&package, &package, &mut actual, 0)?;
    if actual.len()!=receipt.files.len()+1 {
        return invalid("The installed file list changed. Keep your changes and restore the original package before removal.");
    }
    for file in &actual {
        if file == Path::new(".guilty-spark-owned.json") {
            continue;
        }
        let key = file.to_string_lossy().to_string();
        let hash = receipt.files.get(&key).ok_or_else(|| {
            SparkError::Invalid(format!(
                "Uninstall stopped: unrelated file {key} is inside the package"
            ))
        })?;
        if maps::hash_file(&package.join(file))? != *hash {
            return invalid(format!(
                "Uninstall stopped: {key} has changed. Preserve your changes before removing it."
            ));
        }
    }
    let info:Value=serde_json::from_slice(&read_bounded(&package.join("ModInfo.json"),16*1024*1024)?)?;
    if info.pointer("/ModIdentifier/ModGuid").and_then(Value::as_str)!=Some(project.id.as_str()){
        return invalid("The installed mod belongs to a different project.");
    }
    Ok(actual)
}

/// Publish only after validating the complete replacement outside MCC's mod root.
/// If publication fails, restore the original directory without rewriting its files.
#[cfg(test)]
#[test]
#[ignore = "requires local MCC Blood Gulch"]
fn owned_mcc_update() -> Result<()> {
    let temp = tempfile::tempdir()?;
    fs::create_dir_all(temp.path().join("halo1/maps"))?;
    let root = initialize(temp.path())?;
    let map = PathBuf::from(std::env::var_os("SPARK_RECIPIENT_MCC").unwrap()).join("halo1/maps/bloodgulch.map");
    let library = crate::library::Library::open(&temp.path().join("library"))?;
    let (mut project, inspection) = library.import_map(&map, None)?;
    let template = temp.path().join("template");
    fs::create_dir_all(template.join("multiplayer"))?;
    let version = serde_json::json!({"Major":1,"Minor":0,"Patch":0});
    let info = serde_json::json!({"Engine":"Halo1","Title":{"Neutral":"fixture"},
        "ModIdentifier":{"ModGuid":uuid::Uuid::new_v4().to_string()},
        "ModVersion":version,"MinAppVersion":version,"MaxAppVersion":version});
    fs::write(template.join("ModInfo.json"), info.to_string())?;
    fs::write(template.join("multiplayer/fixture.json"), serde_json::json!({"Scenario":inspection.scenario_path}).to_string())?;
    let record = |p: &mut Project, output: &Path| -> Result<String> {
        let id = uuid::Uuid::new_v4().to_string();
        p.builds.push(crate::project::BuildRecord {
            id:id.clone(), timestamp:chrono::Utc::now().to_rfc3339(), status:"validated".into(),
            target:"mcc-direct".into(), output:Some(output.to_owned()), sha256:Some(maps::hash_file(output)?),
            message:"package fixture".into(), project_fingerprint:p.fingerprint()?,
        });
        Ok(id)
    };
    let first = record(&mut project,&map)?;
    let current = package(&root,&template,&map,&project,&first)?;
    let original = project.clone();
    let manifest = temp.path().join("local.txt");
    let scenario = inspection.tags.iter().find(|t| t.class=="scnr" && t.path==inspection.scenario_path).unwrap();
    let field = scenario.fields.iter().find(|f| f.key.starts_with(maps::VEHICLE_SPAWN_FLAGS_KEY_PREFIX)
        && f.label.to_ascii_lowercase().contains("warthog")).unwrap();
    let revised_flags = field.value.as_u64().unwrap() ^ 1;
    project.tag_edits.push(crate::project::TagEdit {
        tag_id:scenario.id, field_key:field.key.clone(), value:serde_json::json!(revised_flags),
    });
    let plan = crate::smart_edit::analyze(&project,&inspection)?;
    assert!(plan.direct_blockers.is_empty(), "{:?}",plan.direct_blockers);
    let source = crate::smart_edit::read_direct_source(&project)?;
    let bytes = crate::smart_edit::apply(&source,&plan.cells)?;
    assert_eq!(crate::smart_edit::verify_footprint(&source,&bytes,&plan.cells)?,1);
    let revised = temp.path().join("bloodgulch.map");
    fs::write(&revised,bytes)?;
    drop(source);
    let next = record(&mut project,&revised)?;
    assert!(update_package(&root,&template,&map,&project,&next,&manifest).is_err());
    assert!(!manifest.exists());
    assert!(verify_package(&root,&project).is_err());
    fs::write(&manifest,[255,0,255])?;
    assert!(update_package(&root,&template,&revised,&project,&next,&manifest).is_err());
    assert_eq!(verify_package(&root,&original)?.build_id,first);
    let error = swap_package(&current,&temp.path().join("missing"),&temp.path().join("prior")).unwrap_err();
    assert!(error.to_string().contains("Previous package restored"));
    assert_eq!(verify_package(&root,&original)?.build_id,first);
    fs::write(&manifest,"D:/OtherMods\n")?;
    assert_eq!(update_package(&root,&template,&revised,&project,&next,&manifest)?,current);
    assert_eq!(verify_package(&root,&project)?.build_id,next);
    let installed = maps::inspect_map(&current.join("maps").join(package_map_name(&inspection.scenario_path)?),None)?;
    assert_eq!(installed.sha256,maps::hash_file(&revised)?);
    assert_eq!(maps::hash_file(&map)?,inspection.sha256);
    let changed = installed.tags.iter().find(|t| t.id==scenario.id).unwrap()
        .fields.iter().find(|f| f.key==field.key).unwrap();
    assert_eq!(changed.value.as_u64(),Some(revised_flags));
    assert!(fs::read_to_string(manifest)?.contains("D:/OtherMods"));
    assert!(!fs::read_dir(&root.root)?.any(|e| e.unwrap().file_name().to_string_lossy().starts_with(".package-")));
    Ok(())
}

fn swap_package(current:&Path, replacement:&Path, prior:&Path)->Result<()> {
    for path in [current,replacement,prior]{reject_links(path)?;}
    if prior.try_exists()? {return invalid("Package recovery location is occupied");}
    fs::rename(current,prior)?;
    if let Err(reason)=fs::rename(replacement,current){
        if let Err(restore)=fs::rename(prior,current){
            return invalid(format!("Update failed ({reason}). Previous package retained at {} because restoration failed: {restore}",prior.display()));
        }
        return invalid(format!("Update failed. Previous package restored: {reason}"));
    }
    Ok(())
}

pub fn update_package(root:&ManagedRoot,template:&Path,map:&Path,project:&Project,
    build_id:&str,manifest:&Path)->Result<PathBuf>{
    project.validate()?;
    let current=root.mods.join(&project.id);
    reject_links(&current)?;
    let receipt=current.join(".guilty-spark-owned.json");
    let original=read_bounded(&receipt,1024*1024)?;
    let scratch=root.root.join(format!(".package-{}",uuid::Uuid::new_v4()));
    fs::create_dir(&scratch)?;
    let staged=ManagedRoot{mods:scratch.clone(),..root.clone()};
    let prior=scratch.join("prior");
    let result=(||->Result<PathBuf>{
        let replacement=package(&staged,template,map,project,build_id)?;
        let verified=verify_package(&staged,project)?;
        if verified.build_id!=build_id{return invalid("Replacement build changed. Review the selected build.");}
        check_package_removal(root,project)?;
        if original!=read_bounded(&receipt,1024*1024)?{
            return invalid("Installed package changed during review. Refresh checks before updating.");
        }
        if crate::steam::is_mcc_running(){return invalid("Close MCC before updating the package");}
        register_root(manifest,&root.mods)?;
        fs::create_dir(&prior)?;
        swap_package(&current,&replacement,&prior.join(&project.id))?;
        Ok(current)
    })();
    // Never discard a failed recovery or traverse unrelated content.
    if result.is_ok(){
        let previous=ManagedRoot{mods:prior.clone(),..root.clone()};
        if let Err(e)=remove_package(&previous,project){
            return invalid(format!("Update installed. Previous files retained at {}: {e}",prior.display()));
        }
    }else if staged.mods.join(&project.id).try_exists()? {
        if let Err(e)=remove_package(&staged,project){
            return invalid(format!("{} Staged files retained at {}: {e}",result.unwrap_err(),scratch.display()));
        }
    }
    if prior.try_exists()? && !prior.join(&project.id).try_exists()? {fs::remove_dir(&prior)?;}
    if !prior.try_exists()? {fs::remove_dir(&scratch)?;}
    result
}

pub fn check_package_removal(root:&ManagedRoot,project:&Project)->Result<()> {
    removal_inventory(root,project).map(|_|())
}

pub fn remove_package(root: &ManagedRoot, project: &Project) -> Result<()> {
    if crate::steam::is_mcc_running() {
        return invalid("Close MCC before removing a mod package");
    }
    let actual=removal_inventory(root,project)?;
    let package=root.mods.join(&project.id);
    let mut directories=std::collections::BTreeSet::new();
    for file in actual {
        if file==Path::new(".guilty-spark-owned.json"){continue;}
        for parent in file.ancestors().skip(1).filter(|p|!p.as_os_str().is_empty()){
            directories.insert(parent.to_owned());
        }
        reject_links(&package.join(&file))?;
        fs::remove_file(package.join(file))?;
    }
    // Never recurse into directories added after review. Remove only the
    // now-empty parents of verified files, retaining the receipt until last.
    for directory in directories.into_iter().rev(){
        reject_links(&package.join(&directory))?;
        fs::remove_dir(package.join(directory))?;
    }
    fs::remove_file(package.join(".guilty-spark-owned.json"))?;
    fs::remove_dir(package)?;
    Ok(())
}

#[cfg(test)]
#[test]
fn disconnect_only_empty_owned_mods() -> Result<()> {
    let temp = tempfile::tempdir()?;
    fs::create_dir_all(temp.path().join("halo1/maps"))?;
    let root = initialize(temp.path())?;
    let manifest = temp.path().join("ModManifest.txt");
    let other = "D:/Other Mods\r\nD:/Other Mods/extra\n";
    let original: Vec<u8> = [0xff,0xfe].into_iter().chain(other.encode_utf16().flat_map(u16::to_le_bytes)).collect();
    fs::write(&manifest, &original)?;
    register_root(&manifest, &root.mods)?;
    let registered = fs::read(&manifest)?;
    let sibling = root.mods.join("other.map");
    fs::write(&sibling, b"unrelated")?;
    assert!(unregister_empty_root(&manifest,&root).is_err());
    assert_eq!(fs::read(&manifest)?,registered);
    fs::remove_file(sibling)?;
    let backup = unregister_empty_root(&manifest,&root)?.unwrap();
    assert_eq!(fs::read(backup)?,registered);
    assert_eq!(fs::read(&manifest)?,original);
    assert!(unregister_empty_root(&manifest,&root)?.is_none());
    assert!(root.mods.is_dir());
    fs::write(&manifest,vec![b'x';1024*1024])?;
    assert!(register_root(&manifest,&root.mods).is_err());
    assert_eq!(fs::read(&manifest)?,vec![b'x';1024*1024]);
    Ok(())
}

#[cfg(test)]
#[test]
fn previous_package_is_removable_only_while_entirely_owned()->Result<()> {
    let temp=tempfile::tempdir()?;
    fs::create_dir_all(temp.path().join("halo1/maps"))?;
    let root=initialize(temp.path())?;
    let mut project=Project::new("Original");
    let package=root.mods.join(&project.id);
    let map=PathBuf::from("maps").join("fixture.map");
    fs::create_dir_all(package.join("maps"))?;
    fs::write(package.join(&map),b"verified revision")?;
    let info=serde_json::json!({"ModIdentifier":{"ModGuid":project.id}});
    fs::write(package.join("ModInfo.json"),serde_json::to_vec(&info)?)?;
    let receipt=PackageReceipt{
        owner:OWNER.into(),project_id:project.id.clone(),created_at:"test".into(),
        project_fingerprint:project.fingerprint()?,build_id:uuid::Uuid::new_v4().to_string(),
        files:[(map.to_string_lossy().into_owned(),maps::hash_file(&package.join(&map))?),
            ("ModInfo.json".into(),maps::hash_file(&package.join("ModInfo.json"))?)].into(),
    };
    fs::write(package.join(".guilty-spark-owned.json"),serde_json::to_vec(&receipt)?)?;
    project.bind_compiled_mcc_tags("fixture/kit".into(),"fixture/tags".into(),None)?;
    assert_ne!(receipt.project_fingerprint,project.fingerprint()?);
    assert!(verify_package(&root,&project).is_err());
    check_package_removal(&root,&project)?;
    fs::create_dir(package.join("extra"))?;
    assert!(check_package_removal(&root,&project).is_err());
    fs::remove_dir(package.join("extra"))?;
    fs::write(package.join("notes.txt"),b"keep")?;
    assert!(remove_package(&root,&project).is_err());
    assert_eq!(fs::read(package.join("notes.txt"))?,b"keep");
    fs::remove_file(package.join("notes.txt"))?;
    fs::write(package.join(&map),b"edited locally")?;
    assert!(remove_package(&root,&project).is_err());
    assert_eq!(fs::read(package.join(&map))?,b"edited locally");
    fs::remove_file(package.join(&map))?;
    assert!(check_package_removal(&root,&project).is_err());
    fs::write(package.join(&map),b"verified revision")?;
    fs::write(root.mods.join("other.txt"),b"unrelated")?;
    remove_package(&root,&project)?;
    assert!(!package.exists());
    assert_eq!(fs::read(root.mods.join("other.txt"))?,b"unrelated");
    Ok(())
}
