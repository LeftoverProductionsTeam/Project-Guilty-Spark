//! Explicit, per-user, offline caching of a user-installed Invader CLI bundle.
//!
//! No download, installation, execution, or game-folder modification happens
//! here. Only a constrained set of known executable filenames and adjacent
//! DLLs is copied, and every copied byte is rehashed. This cache is NOT part
//! of the redistributable Guilty Spark application.
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};

const MAX_TOTAL_BYTES: u64 = 256 * 1024 * 1024;
const MAX_FILES: usize = 32;
const MAX_SINGLE_FILE: u64 = 128 * 1024 * 1024;

fn checked_directory(path: &Path) -> Result<(), String> {
    spark_core::reject_links(path).map_err(|e| e.to_string())?;
    if !path.is_dir() {
        return Err(format!("Expected an ordinary folder: {}", path.display()));
    }
    Ok(())
}

// Invader's LICENSE.md references GPLv3.txt. The Windows bundle also ships
// per-library notices in licenses/<component>. Never collect programs there.
fn is_notice(name: &str) -> bool {
    matches!(
        name,
        "license"
            | "license.txt"
            | "license.md"
            | "license.html"
            | "licence"
            | "copying"
            | "copying.txt"
            | "copying.xiph"
            | "copyright"
            | "notice"
            | "notice.txt"
            | "gplv3.txt"
            | "ftl.txt"
    )
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let metadata = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    spark_core::reject_links(path).map_err(|e| e.to_string())?;
    if !metadata.file_type().is_file() || metadata.len() > MAX_SINGLE_FILE {
        return Err("Cached tools must be regular files smaller than 128 MiB".into());
    }
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    let mut read = 0u64;
    let mut buffer = [0u8; 65_536];
    loop {
        let n = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        read += n as u64;
        if read > MAX_SINGLE_FILE {
            return Err("Tool exceeded the configured cache size limit".into());
        }
        hash.update(&buffer[..n]);
    }
    Ok(spark_core::hex_bytes(hash.finalize()))
}

fn executable_name(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "invader-info"
            | "invader-info.exe"
            | "invader-extract"
            | "invader-extract.exe"
            | "invader-build"
            | "invader-build.exe"
    )
}

pub fn cache_invader(source: &Path, data_root: &Path) -> Result<PathBuf, String> {
    checked_directory(source)?;
    spark_core::reject_links(data_root).map_err(|e| e.to_string())?;
    let source =
        fs::canonicalize(source).map_err(|e| format!("Cannot resolve Invader folder: {e}"))?;
    fs::create_dir_all(data_root).map_err(|e| e.to_string())?;
    let mut cache_root = fs::canonicalize(data_root).map_err(|e| e.to_string())?;
    if cache_root.starts_with(&source) {
        return Err("Select the Invader installation folder itself".into());
    }
    for folder in ["tool-cache", "invader"] {
        cache_root.push(folder);
        if let Err(e) = fs::create_dir(&cache_root) {
            if e.kind() != std::io::ErrorKind::AlreadyExists {
                return Err(e.to_string());
            }
        }
        checked_directory(&cache_root)?;
    }
    if source.starts_with(&cache_root) || cache_root.starts_with(&source) {
        return Err("The source cannot contain or reside within the tool cache".into());
    }
    let mut files: Vec<(String, PathBuf, String, u64)> = Vec::new();
    let mut total = 0u64;
    let mut found = [false; 3];
    let mut folders = vec![source.clone()];
    while let Some(folder) = folders.pop() {
        let depth = folder.strip_prefix(&source).unwrap().components().count();
        for entry in fs::read_dir(&folder).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let raw_name = entry.file_name();
            let Some(name) = raw_name.to_str() else {
                continue;
            };
            let lower = name.to_ascii_lowercase();
            if (depth == 0 && lower == "licenses")
                || (depth == 1 && entry.file_type().map_err(|e| e.to_string())?.is_dir())
            {
                checked_directory(&entry.path())?;
                if folders.len() >= MAX_FILES {
                    return Err("Too many tool license folders".into());
                }
                folders.push(entry.path());
                continue;
            }
            if !is_notice(&lower)
                && (depth != 0 || (!executable_name(name) && !lower.ends_with(".dll")))
            {
                continue;
            }
            let metadata = fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?;
            if !metadata.file_type().is_file() {
                return Err(format!("Rejecting non-regular or linked tool file: {name}"));
            }
            if metadata.len() > MAX_SINGLE_FILE {
                return Err(format!("Tool file exceeds size limit: {name}"));
            }
            total = total
                .checked_add(metadata.len())
                .ok_or("Tool cache size overflow")?;
            if total > MAX_TOTAL_BYTES {
                return Err("Tool folder exceeds 256 MiB cache limit".into());
            }
            if files.len() >= MAX_FILES {
                return Err("Too many tool files for this controlled cache".into());
            }
            let digest = sha256_file(&entry.path())?;
            for (n, id) in ["invader-info", "invader-extract", "invader-build"]
                .iter()
                .enumerate()
            {
                if lower == *id || lower == format!("{id}.exe") {
                    found[n] = true;
                }
            }
            let path = entry.path();
            let relative = path
                .strip_prefix(&source)
                .unwrap()
                .to_str()
                .ok_or("Invalid tool filename")?;
            files.push((relative.into(), path, digest, metadata.len()));
        }
    }
    if found.iter().any(|v| !v) {
        return Err("Invader folder must contain invader-info, invader-extract and invader-build (or .exe variants)".into());
    }
    files.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));
    let mut overall = Sha256::new();
    for (name, _, digest, size) in &files {
        overall.update(name.as_bytes());
        overall.update(digest.as_bytes());
        overall.update(size.to_le_bytes());
    }
    let id = spark_core::hex_bytes(overall.finalize());
    let target = cache_root.join(&id[..24]);
    if target.exists() {
        checked_directory(&target)?;
        // Existing version is never silently overwritten or trusted blindly.
        for (name, _, digest, _) in &files {
            let existing = target.join(name);
            if sha256_file(&existing)? != *digest {
                return Err(format!("Existing cached tool does not match its source: {name}. Please inspect the cache."));
            }
        }
        return Ok(target);
    }
    let staging = cache_root.join(format!(".stage-{}", uuid::Uuid::new_v4()));
    fs::create_dir(&staging).map_err(|e| e.to_string())?;
    let result = (|| -> Result<(), String> {
        let mut manifest = Vec::new();
        for (name, src, digest, size) in &files {
            let dst = staging.join(name);
            fs::create_dir_all(dst.parent().unwrap()).map_err(|e| e.to_string())?;
            fs::copy(src, &dst).map_err(|e| format!("Copying {name}: {e}"))?;
            if sha256_file(&dst)? != *digest {
                return Err(format!("Verification failed for {name}"));
            }
            manifest.push(serde_json::json!({"filename": name,"sha256":digest,"bytes":size}));
        }
        let details = serde_json::json!({
            "schemaVersion":1,
            "tool":"Invader",
            "immutableCacheId":id,
            "files":manifest,
            "notice":"Personal offline cache of user-provided tools, not redistributable or executable by this operation"
        });
        let bytes = serde_json::to_vec_pretty(&details).map_err(|e| e.to_string())?;
        fs::File::create(staging.join("cache-manifest.json"))
            .and_then(|mut f| f.write_all(&bytes))
            .map_err(|e| e.to_string())?;
        fs::rename(&staging, &target).map_err(|e| e.to_string())?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
    result?;
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires the local Windows Invader installation"]
    fn preserves_the_installed_invader_notices() {
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tools/invader");
        assert!(source.join("invader-build.exe").is_file());
        let data = tempfile::tempdir().unwrap();
        let target = cache_invader(&source, data.path()).unwrap();
        let mut pending = vec![source.join("licenses")];
        let mut notices = vec![source.join("LICENSE.md"), source.join("GPLv3.txt")];
        while let Some(folder) = pending.pop() {
            checked_directory(&folder).unwrap();
            for item in fs::read_dir(folder).unwrap() {
                let item = item.unwrap();
                if item.file_type().unwrap().is_dir() {
                    pending.push(item.path());
                } else {
                    notices.push(item.path());
                }
            }
        }
        for file in &notices {
            assert_eq!(
                sha256_file(file).unwrap(),
                sha256_file(&target.join(file.strip_prefix(&source).unwrap())).unwrap()
            );
        }
        println!("Invader notices matched: {}", notices.len());
        #[cfg(windows)]
        crate::app::verify_cached_invader_info(&target);
        assert_eq!(target, cache_invader(&source, data.path()).unwrap());
    }

    #[test]
    fn refuses_incomplete_tool_directory() {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("tools");
        fs::create_dir_all(&source).unwrap();
        fs::write(source.join("invader-info.exe"), b"test executable").unwrap();
        assert!(cache_invader(&source, &root.path().join("data")).is_err());
    }
    #[test]
    fn copies_only_approved_files_and_rejects_cache_tampering() {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("tools");
        fs::create_dir_all(&source).unwrap();
        for tool in [
            "invader-info.exe",
            "invader-extract.exe",
            "invader-build.exe",
        ] {
            fs::write(source.join(tool), tool.as_bytes()).unwrap();
        }
        fs::write(source.join("readme.txt"), b"not cacheable").unwrap();
        fs::write(source.join("userdata.map"), b"private content").unwrap();
        let notices = source.join("licenses/flac");
        fs::create_dir_all(&notices).unwrap();
        fs::write(notices.join("COPYING.Xiph"), b"notice").unwrap();
        fs::write(notices.join("other.dll"), b"unexpected").unwrap();
        fs::write(source.join("GPLv3.txt"), b"license").unwrap();
        let data = root.path().join("data");
        let path = cache_invader(&source, &data).unwrap();
        assert!(path.join("invader-build.exe").is_file());
        assert!(!path.join("readme.txt").exists());
        assert!(!path.join("userdata.map").exists());
        assert!(!path.join("licenses/flac/other.dll").exists());
        assert_eq!(fs::read(path.join("GPLv3.txt")).unwrap(), b"license");
        let notice = path.join("licenses/flac/COPYING.Xiph");
        assert_eq!(fs::read(&notice).unwrap(), b"notice");
        fs::write(&notice, b"changed").unwrap();
        assert!(cache_invader(&source, &data).is_err());
        fs::write(&notice, b"notice").unwrap();
        assert_eq!(path, cache_invader(&source, &data).unwrap());
        fs::write(path.join("invader-build.exe"), b"tampered").unwrap();
        assert!(cache_invader(&source, &data).is_err());
    }
}
