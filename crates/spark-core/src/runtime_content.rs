//! Reuse native content without merging incompatible cache formats.
//! Only missing verified CE banks are copied; originals are never changed.
use crate::{invalid, maps, reject_links, resource_map, Result, SparkError};
use serde::Serialize;
use std::{
    fs,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};
const RESOURCES: [(&str, u32); 3] = [("bitmaps.map", 1), ("sounds.map", 2), ("loc.map", 3)];
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedCeResources {
    pub copied: Vec<String>,
    pub reused: Vec<String>,
    pub bytes_copied: u64,
    pub source_ui_sha256: String,
    pub resource_sha256: std::collections::BTreeMap<String, String>,
}
fn directory(path: &Path) -> Result<PathBuf> {
    reject_links(path)?;
    if !path.is_dir() {
        return invalid("Content folder does not exist");
    }
    Ok(fs::canonicalize(path)?)
}
fn native_ui(root: &Path, version: u32) -> Result<String> {
    let path = root.join("maps/ui.map");
    reject_links(&path)?;
    if maps::inspect_header(&path)?.version != version {
        return invalid(format!(
            "Expected native version-{version} maps/ui.map; source formats cannot be substituted"
        ));
    }
    maps::hash_file(&path)
}
fn verified(path: &Path, hash: &str, kind: u32) -> Result<fs::File> {
    let (file, _) = match kind {
        1 => resource_map::open_verified(path, hash)?,
        2 => resource_map::open_verified_sound(path, hash)?,
        3 => resource_map::open_verified_localization(path, hash)?,
        _ => return invalid("Unknown native resource type"),
    };
    Ok(file)
}
struct Staged(Vec<PathBuf>);
impl Drop for Staged {
    fn drop(&mut self) {
        for path in &self.0 {
            let _ = fs::remove_file(path);
        }
    }
}
/// Explicit local setup only: no downloads, source replacement or source hardlinks.
pub fn prepare_ce_resources(
    shared_root: &Path,
    ce_installation: &Path,
) -> Result<PreparedCeResources> {
    let shared = directory(shared_root)?;
    let ce = directory(ce_installation)?;
    let source_ui_sha256 = native_ui(&ce, 609)?;
    native_ui(&shared, 5)?;
    let destination = shared.join("maps_ce");
    reject_links(&destination)?;
    if destination.exists() && !destination.is_dir() {
        return invalid("maps_ce is not a directory");
    }
    let mut inputs = Vec::new();
    let mut hashes = std::collections::BTreeMap::new();
    let mut total = 0u64;
    // Check every source and existing target before any file is written.
    for (name, kind) in RESOURCES {
        let source = ce.join("maps").join(name);
        reject_links(&source)?;
        let size = fs::metadata(&source)?.len();
        total = total
            .checked_add(size)
            .ok_or_else(|| SparkError::Invalid("CE resource size overflow".into()))?;
        if total > 2 * 1024 * 1024 * 1024 {
            return invalid("CE resources exceed the 2 GiB setup bound");
        }
        let hash = maps::hash_file(&source)?;
        verified(&source, &hash, kind)?;
        let target = destination.join(name);
        reject_links(&target)?;
        let reuse = if target.exists() {
            if !target.is_file() || maps::hash_file(&target)? != hash {
                return invalid(format!("maps_ce/{name} differs from the connected CE source; it was not overwritten. Select the matching resource library."));
            }
            true
        } else {
            false
        };
        hashes.insert(name.to_string(), hash.clone());
        inputs.push((name, kind, source, hash, size, reuse));
    }
    fs::create_dir_all(&destination)?;
    reject_links(&destination)?;
    let mut staged = Staged(Vec::new());
    let mut publish = Vec::new();
    let mut result = PreparedCeResources {
        copied: vec![],
        reused: vec![],
        bytes_copied: 0,
        source_ui_sha256,
        resource_sha256: hashes,
    };
    for (name, kind, source, hash, size, reuse) in &inputs {
        if *reuse {
            result.reused.push(name.to_string());
            continue;
        }
        let part = destination.join(format!(".spark-ce-{}-{}.part", uuid::Uuid::new_v4(), name));
        let mut output = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&part)?;
        staged.0.push(part.clone());
        let mut input = verified(source, hash, *kind)?;
        input.seek(SeekFrom::Start(0))?;
        let copied = std::io::copy(
            &mut std::io::Read::by_ref(&mut input).take(*size),
            &mut output,
        )?;
        output.flush()?;
        output.sync_all()?;
        drop(output);
        if copied != *size || maps::hash_file(&part)? != *hash || maps::hash_file(source)? != *hash
        {
            return invalid("CE resource changed during setup; incomplete staging was rejected");
        }
        publish.push((part, destination.join(name), *name, *size));
    }
    if native_ui(&ce, 609)? != result.source_ui_sha256 {
        return invalid("CE source identity changed during setup");
    }
    // Publish our completed copy without replacing a competing file. The link
    // never targets the original source, and the staging name is then removed.
    // Unsupported filesystems fail instead of falling back to overwriting rename.
    for (part, target, name, size) in publish {
        if let Err(error) = fs::hard_link(&part, &target) {
            return invalid(format!("Could not safely publish maps_ce/{name}: {error}. Existing files stay; retry reuses completed matching banks."));
        }
        result.copied.push(name.into());
        result.bytes_copied += size;
    }
    for (name, kind, source, hash, _, _) in inputs {
        if maps::hash_file(&source)? != hash {
            return invalid("CE source changed after resource setup");
        }
        verified(&destination.join(name), &hash, kind)?;
    }
    Ok(result)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedMap {
    pub relative_path: String,
    pub sha256: String,
    pub reused: bool,
}
/// Admit only a source-pinned, already imported native cache. No header rewriting
/// or executable payload can cross this boundary; a same-named different map stays.
pub fn install_map(
    shared_root: &Path,
    source: &Path,
    expected_sha256: &str,
    name: &str,
    version: u32,
) -> Result<PreparedMap> {
    install_map_with_resources(shared_root, source, expected_sha256, name, version, None)
}

/// Set up an imported multiplayer cache, preparing CE banks only after the
/// cache and destination have passed identity checks.
pub fn install_map_with_resources(
    shared_root: &Path,
    source: &Path,
    expected_sha256: &str,
    name: &str,
    version: u32,
    ce_installation: Option<&Path>,
) -> Result<PreparedMap> {
    install_checked_map(shared_root, source, expected_sha256, name, version, ce_installation, 1)
}

/// Only the reviewed Forerunner campaign path may request a solo installation.
/// Server downloads and invitation setup remain multiplayer-only.
pub fn install_ce_campaign(
    shared_root: &Path, source: &Path, expected_sha256: &str, name: &str, ce_installation: &Path,
) -> Result<PreparedMap> {
    if !crate::ce_host::map_selector(name) {
        return invalid("Choose a standard Custom Edition campaign with a native map name");
    }
    install_checked_map(shared_root, source, expected_sha256, name, 609, Some(ce_installation), 0)
}

pub fn campaign_destinations(root:&Path, version:u32) -> Result<Vec<String>> {
    let mut names: Vec<_> = campaign_files(root, version, None)?
        .into_iter().map(|(name, _)| name).collect();
    names.sort_unstable();
    names.dedup();
    Ok(names)
}

/// Resolve only explicitly linked missions in the registered CE folder. Missing
/// missions can be installed later. The caller still pins the bytes on copy.
pub fn installed_ce_links(root: &Path, levels: &[String]) -> Result<Vec<(String, PathBuf)>> {
    if levels.is_empty() { return Ok(Vec::new()); }
    let mut wanted = std::collections::BTreeSet::new();
    for level in levels {
        let name = level.to_ascii_lowercase();
        if !crate::creative::valid_campaign_level(&name) || ce_bank_name(&name) {
            return invalid("Choose a valid next mission name that does not replace a CE resource bank.");
        }
        wanted.insert(name);
    }
    campaign_files(root, 609, Some(&wanted))
}

fn ce_bank_name(name: &str) -> bool {
    RESOURCES.iter().any(|(bank, _)| bank.strip_suffix(".map") == Some(name))
}

fn campaign_files(
    root: &Path, version: u32, wanted: Option<&std::collections::BTreeSet<String>>,
) -> Result<Vec<(String, PathBuf)>> {
    let folder = match version {
        13 => mcc_map_folder(root),
        609 => "maps_ce",
        _ => return invalid("Choose an MCC or Custom Edition campaign."),
    };
    let directory = root.join(folder);
    reject_links(&directory)?;
    if !directory.try_exists()? { return Ok(Vec::new()); }
    let mut files = Vec::new();
    for (index, entry) in fs::read_dir(&directory)?.enumerate() {
        if index >= 4096 { return invalid("Too many entries in this map folder. Enter the next map name directly."); }
        let entry = entry?;
        let path = entry.path();
        if !path.extension().is_some_and(|s|s.eq_ignore_ascii_case("map")) { continue; }
        let Some(stem) = path.file_stem().and_then(|s|s.to_str()) else { continue };
        let name = stem.to_ascii_lowercase();
        if !crate::creative::valid_campaign_level(&name) || (version == 609 && ce_bank_name(&name))
            || wanted.is_some_and(|set| !set.contains(&name)) { continue; }
        if !entry.file_type()?.is_file() || reject_links(&path).is_err() {
            if wanted.is_some() { return invalid(format!("Replace {name}.map with a regular CE mission file.")); }
            continue;
        }
        // A picker needs the header only. Installation still verifies the complete cache.
        if let Ok(header) = maps::inspect_header(&path) {
            if !header.extended && header.version == version && header.scenario_type == 0
                && header.name.eq_ignore_ascii_case(&name) {
                files.push((name, path));
                continue;
            }
        }
        if wanted.is_some() {
            return invalid(format!("Install a matching Custom Edition campaign map for {name}.map."));
        }
    }
    if wanted.is_some() {
        files.sort_unstable_by(|a, b| a.0.cmp(&b.0));
        if let Some(pair) = files.windows(2).find(|pair| pair[0].0 == pair[1].0) {
            return invalid(format!("More than one file matches {}.map. Keep one matching campaign map.", pair[0].0));
        }
    }
    Ok(files)
}

#[cfg(test)]
#[path = "../tests/common/mod.rs"]
mod link_fixture;

#[cfg(test)]
mod installed_ce_links_tests {
    use super::*;

    #[test]
    fn resolves_only_named_missions_once_and_preserves_disk_spelling() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("maps_ce");
        let levels = ["fixture".into(), "FIXTURE".into(), "missing".into()];
        assert!(installed_ce_links(root.path(), &levels).unwrap().is_empty());
        fs::create_dir(&dir).unwrap();
        let path = dir.join("Fixture.MAP");
        let mut map = link_fixture::fixture(609);
        map[0x60..0x62].fill(0);
        fs::write(&path, &map).unwrap();
        fs::write(dir.join("other.map"), b"unrelated").unwrap();
        assert_eq!(installed_ce_links(root.path(), &levels).unwrap(), vec![("fixture".to_owned(), path)]);
        let second = dir.join("fixture.map");
        if !second.exists() {
            fs::write(second, map).unwrap();
            assert!(installed_ce_links(root.path(), &levels).is_err());
        }
    }

    #[test]
    fn rejects_unsafe_reserved_or_mismatched_links() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("maps_ce");
        fs::write(&dir, b"not a directory").unwrap();
        assert!(installed_ce_links(root.path(), &[]).unwrap().is_empty());
        fs::remove_file(&dir).unwrap();
        fs::create_dir(&dir).unwrap();
        for name in ["../fixture", "bitmaps", "SOUNDS", "loc", ""] {
            assert!(installed_ce_links(root.path(), &[name.into()]).is_err());
        }
        let path = dir.join("fixture.map");
        fs::write(&path, link_fixture::fixture(609)).unwrap();
        assert!(installed_ce_links(root.path(), &["fixture".into()]).is_err());
        for (version, name) in [(13, "fixture"), (609, "renamed")] {
            let mut map = link_fixture::fixture(version);
            map[0x60..0x62].fill(0);
            fs::write(dir.join(format!("{name}.map")), map).unwrap();
            assert!(installed_ce_links(root.path(), &[name.into()]).is_err());
        }
    }
}

/// Forerunner reads maps_mcc first. Keep the existing Spark destination when
/// neither folder exists, so older installations still discover the map.
pub fn mcc_map_folder(root: &Path) -> &'static str {
    if root.join("maps_mcc").exists() { "maps_mcc" } else { "mcc_maps" }
}

/// Only for a campaign selected through the reviewed companion installation flow.
pub fn install_mcc_campaign(
    shared_root: &Path, source: &Path, expected_sha256: &str, name: &str,
) -> Result<PreparedMap> {
    crate::safe_relative(&format!("{name}.map"))?;
    install_checked_map(shared_root, source, expected_sha256, name, 13, None, 0)
}

fn map_target_folder(shared_root: &Path, name: &str, version: u32) -> Result<&'static str> {
    if name.is_empty()
        || name.len() > 64
        || !name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
    {
        return invalid("Server map name is not a safe native filename");
    }
    let folder = match version {
        5 => "maps",
        609 => "maps_ce",
        // Callers must independently admit an MCC-capable native runtime.
        13 => mcc_map_folder(shared_root),
        _ => return invalid("This map requires an independent conversion, not a file relocation"),
    };
    Ok(folder)
}

/// Read-only conflict check before a set of chapters is installed. Publication
/// still checks the content and destination again, including concurrent changes.
pub fn check_campaign_target(root: &Path, name: &str, version: u32, expected: &str) -> Result<()> {
    let folder = map_target_folder(root, name, version)?;
    let target = directory(root)?.join(folder).join(format!("{name}.map"));
    reject_links(&target)?;
    if target.try_exists()? && (!target.is_file() || maps::hash_file(&target)? != expected) {
        return invalid(format!("A different {name}.map is installed. Choose its matching revision or another game folder."));
    }
    Ok(())
}

pub(crate) fn campaign_folder(title: &str, chapters: &[(String, PathBuf, String)]) -> Result<String> {
    let title = title.trim();
    let folder = title.to_ascii_lowercase().replace(' ', "_");
    if !crate::creative::valid_campaign_level(&folder) || folder.len() > 22 {
        return invalid("Use a campaign name of 1–22 letters, numbers, spaces, dashes or underscores. Start with a letter or number.");
    }
    crate::safe_relative(&folder)?;
    if !(2..=64).contains(&chapters.len()) {
        return invalid("Select between 2 and 64 campaign maps.");
    }
    let mut names = std::collections::HashSet::new();
    for (name, _, _) in chapters {
        let key = name.to_ascii_lowercase();
        if !crate::creative::valid_campaign_level(&key) || matches!(key.as_str(), "bitmaps"|"loc"|"sounds") || !names.insert(key) {
            return invalid(format!("Choose a unique playable mission name for {name}."));
        }
        crate::safe_relative(&format!("{name}.map"))?;
    }
    Ok(folder)
}

/// Forerunner's local MCC package reader uses CampaignInfo.CampaignMaps in
/// order. Keep its metadata beside the original caches in a new package.
pub fn install_campaign_set(
    root: &Path, title: &str, chapters: &[(String, PathBuf, String)],
) -> Result<String> {
    let title = title.trim();
    let folder = campaign_folder(title, chapters)?;
    let root = directory(root)?;
    native_ui(&root, 5)?;
    let maps = root.join(mcc_map_folder(&root));
    reject_links(&maps)?;
    let target = maps.join(&folder);
    reject_links(&target)?;
    if target.try_exists()? {
        return invalid(format!("{folder} already exists. Choose a new campaign name to keep that version."));
    }
    // Stage outside the runtime's map search path. A failed chapter, write or
    // final rename leaves no partial campaign in the catalog.
    let stage = tempfile::Builder::new().prefix(".spark-campaign-").tempdir_in(&root)?;
    let mut missions = Vec::new();
    let write = |file: &str, value: serde_json::Value| -> Result<()> {
        let mut out = fs::OpenOptions::new().create_new(true).write(true).open(stage.path().join(file))?;
        out.write_all(&serde_json::to_vec_pretty(&value)?)?;
        out.sync_all()?;
        Ok(())
    };
    for (index, (name, source, sha)) in chapters.iter().enumerate() {
        install_into(&root, stage.path(), &folder, source, sha, name, 13, None, 0)?;
        let file = format!("mission-{}.json", index + 1);
        write(&file, serde_json::json!({
            "Title":{"Neutral":name.replace('_', " ")},
            "ScenarioFile":name, "CampaignMapKind":"Default"
        }))?;
        missions.push(file);
    }
    write("ModInfo.json", serde_json::json!({
        "Title":{"Neutral":title}, "Engine":"Halo1", "GameModContents":{"HasCampaign":true}
    }))?;
    write("CampaignInfo.json", serde_json::json!({
        "Title":{"Neutral":title}, "CampaignMaps":missions
    }))?;
    fs::create_dir_all(&maps)?;
    reject_links(&maps)?;
    if target.try_exists()? { return invalid("Campaign folder changed during installation."); }
    fs::rename(stage.path(), &target)?;
    Ok(folder)
}

fn install_checked_map(
    shared_root: &Path, source: &Path, expected_sha256: &str, name: &str,
    version: u32, ce_installation: Option<&Path>, scenario_type: u16,
) -> Result<PreparedMap> {
    if ce_installation.is_some() && version != 609 {
        return invalid("CE resource banks require a Custom Edition map");
    }
    let folder = map_target_folder(shared_root, name, version)?;
    let root = directory(shared_root)?;
    native_ui(&root, 5)?;
    install_into(&root, &root.join(folder), folder, source, expected_sha256, name, version, ce_installation, scenario_type)
}

fn install_into(
    root: &Path, dir: &Path, folder: &str, source: &Path, expected_sha256: &str, name: &str,
    version: u32, ce_installation: Option<&Path>, scenario_type: u16,
) -> Result<PreparedMap> {
    reject_links(source)?;
    if fs::metadata(source)?.len() > 768 * 1024 * 1024 {
        return invalid("Imported map exceeds the 768 MiB setup bound");
    }
    let header = maps::inspect_header(source)?;
    if header.version != version
        || !header.name.eq_ignore_ascii_case(name)
        || header.scenario_type != scenario_type
        || (scenario_type == 0 && header.extended)
    {
        return invalid("Imported map identity does not match the selected game; it stays in the library");
    }
    let hash = maps::hash_file(source)?;
    if hash != expected_sha256 {
        return invalid("Imported map changed before setup");
    }
    reject_links(dir)?;
    let target = dir.join(format!("{name}.map"));
    reject_links(&target)?;
    let relative_path = format!("{folder}/{name}.map");
    if target.exists() {
        if target.is_file() && maps::hash_file(&target)? == hash {
            if let Some(ce) = ce_installation {
                prepare_ce_resources(&root, ce)?;
            }
            return Ok(PreparedMap {
                relative_path,
                sha256: hash,
                reused: true,
            });
        }
        return invalid("A different map already has this name. It was preserved; choose a matching library or review it in Spark");
    }
    fs::create_dir_all(&dir)?;
    reject_links(&dir)?;
    let part = dir.join(format!(".spark-map-{}.part", uuid::Uuid::new_v4()));
    let mut output = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&part)?;
    let _staged = Staged(vec![part.clone()]);
    let input = fs::File::open(source)?;
    let size = input.metadata()?.len();
    let copied = std::io::copy(&mut input.take(size), &mut output)?;
    output.flush()?;
    output.sync_all()?;
    drop(output);
    if copied != size || maps::hash_file(&part)? != hash || maps::hash_file(source)? != hash {
        return invalid("Imported map changed during setup");
    }
    if let Some(ce) = ce_installation {
        prepare_ce_resources(&root, ce)?;
    }
    fs::hard_link(&part, &target).map_err(|e| {
        SparkError::Invalid(format!(
            "Map could not be safely published without overwriting: {e}"
        ))
    })?;
    Ok(PreparedMap {
        relative_path,
        sha256: hash,
        reused: false,
    })
}
