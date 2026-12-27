//! Independent Spark header picker. Level identity reference: Forerunner
//! cde21677d3442fad9a182d923f91b14ac34c833e, port/linux/src/server_rotation.c
//! and port/linux/game/mcc_package.c. This does not run the server or parse settings.
use super::*;
use std::collections::BTreeMap;

const MAX_ENTRIES: usize = 4096;
const TOO_MANY: &str = "Too many local map entries. Use the host's campaign list instead.";

fn scan(
    folder: &Path,
    version: u32,
    package: Option<&str>,
    remaining: &mut usize,
    levels: &mut Vec<String>,
) -> Reply<()> {
    if core::reject_links(folder).is_err() || !folder.is_dir() {
        return Ok(());
    }
    // Case-insensitive lookup must not silently choose the first of two files
    // or packages. Include even invalid siblings before dropping collisions.
    let mut entries = BTreeMap::new();
    for entry in fs::read_dir(folder).map_err(error)? {
        *remaining = remaining.checked_sub(1).ok_or(TOO_MANY)?;
        let entry = entry.map_err(error)?;
        let Ok(name) = entry.file_name().into_string() else { continue };
        if !name.is_ascii() || name.contains('\\') || core::safe_relative(&name).is_err() {
            continue;
        }
        entries.entry(name.to_ascii_lowercase()).and_modify(|item| *item = None).or_insert(Some(name));
    }
    for name in entries.into_values().flatten() {
        let path = folder.join(&name);
        if core::reject_links(&path).is_err() {
            continue;
        }
        let kind = fs::symlink_metadata(&path).map_err(error)?.file_type();
        if kind.is_dir() && version == 13 && package.is_none()
            && core::creative::valid_coop_level(&format!("mcc_maps\\{name}\\x"))
        {
            scan(&path, version, Some(&name), remaining, levels)?;
            continue;
        }
        if !kind.is_file() {
            continue;
        }
        let Some(stem) = name.strip_suffix(".map") else { continue };
        let lower = stem.to_ascii_lowercase();
        let level = match (version, package) {
            (5, None) => format!("levels\\{lower}\\{lower}"),
            (609, None) => format!("custom_maps\\{lower}"),
            (13, None) => format!("mcc_maps\\{stem}"),
            (13, Some(dir)) => format!("mcc_maps\\{dir}\\{stem}"),
            _ => continue,
        };
        if !core::creative::valid_coop_level(&level) {
            continue;
        }
        // Same conservative identity check as runtime_content::campaign_destinations.
        if let Ok(header) = maps::inspect_header(&path) {
            if header.version == version && header.scenario_type == 0 && !header.extended
                && header.name.eq_ignore_ascii_case(stem)
            {
                levels.push(level);
            }
        }
    }
    Ok(())
}

pub(super) fn missions(root: &Path) -> Reply<Vec<String>> {
    core::reject_links(root).map_err(error)?;
    let mut remaining = MAX_ENTRIES;
    let mut levels = Vec::new();
    scan(&root.join("maps"), 5, None, &mut remaining, &mut levels)?;
    // Match the registered launch's HALO_CUSTOM_MAPS_ROOT and MCC folder
    // precedence. Never use a linked preferred folder to select its fallback.
    let ce = root.join("maps_ce");
    if core::reject_links(&ce).is_ok() {
        let folder = if ce.is_dir() { ce } else { root.join("custom_maps") };
        scan(&folder, 609, None, &mut remaining, &mut levels)?;
    }
    if core::reject_links(&root.join("maps_mcc")).is_ok() {
        let folder = root.join(core::runtime_content::mcc_map_folder(root));
        scan(&folder, 13, None, &mut remaining, &mut levels)?;
    }
    Ok(levels)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cache(root: &Path, file: &str, name: &str, version: u32, kind: u16) {
        let mut bytes = [0u8; 4096];
        bytes[..4].copy_from_slice(b"daeh");
        bytes[4..8].copy_from_slice(&version.to_le_bytes());
        bytes[8..12].copy_from_slice(&4096u32.to_le_bytes());
        bytes[16..20].copy_from_slice(&2048u32.to_le_bytes());
        bytes[20..24].copy_from_slice(&256u32.to_le_bytes());
        bytes[32..32+name.len()].copy_from_slice(name.as_bytes());
        bytes[96..98].copy_from_slice(&kind.to_le_bytes());
        bytes[2044..2048].copy_from_slice(b"toof");
        let path = root.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    #[test]
    fn coop_missions_use_active_roots_and_canonical_namespaces() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        cache(root, "maps/b30.map", "b30", 5, 0);
        cache(root, "custom_maps/legacy.map", "legacy", 609, 0);
        cache(root, "mcc_maps/a10.map", "a10", 13, 0);
        assert_eq!(missions(root).unwrap(), [r"levels\b30\b30", r"custom_maps\legacy", r"mcc_maps\a10"]);
        cache(root, "maps_ce/B30.map", "b30", 609, 0);
        cache(root, "maps_mcc/Story Pack/Mission.map", "mission", 13, 0);
        cache(root, "maps_mcc/Story Pack/nested/extra.map", "extra", 13, 0);
        assert_eq!(missions(root).unwrap(), [r"levels\b30\b30", r"custom_maps\b30", r"mcc_maps\Story Pack\Mission"]);
    }

    #[test]
    fn coop_missions_reject_bad_headers_names_and_excess_work() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        cache(root, "maps/wrong.map", "wrong", 609, 0);
        cache(root, "maps_ce/slayer.map", "slayer", 609, 1);
        cache(root, "maps_ce/copy.map", "other", 609, 0);
        cache(root, "mcc_maps/a,b.map", "a,b", 13, 0);
        fs::write(root.join("maps/bad.map"), b"daeh").unwrap();
        assert!(missions(root).unwrap().is_empty());
        let mut remaining = 1;
        assert_eq!(scan(&root.join("maps"), 5, None, &mut remaining, &mut Vec::new()).unwrap_err(), TOO_MANY);
    }

    #[cfg(unix)]
    #[test]
    fn coop_missions_skip_linked_caches_and_packages() {
        use std::os::unix::fs::symlink;
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        cache(root, "elsewhere/demo.map", "demo", 13, 0);
        fs::create_dir(root.join("mcc_maps")).unwrap();
        symlink(root.join("elsewhere"), root.join("mcc_maps/package")).unwrap();
        symlink(root.join("elsewhere/demo.map"), root.join("mcc_maps/demo.map")).unwrap();
        assert!(missions(root).unwrap().is_empty());
    }
}
