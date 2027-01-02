//! Dependency inventories and isolated native copies. Never copy a project,
//! prior job, hidden cache or source ancestor into its own staging directory.
use crate::{invalid, maps, reject_links, safe_relative, Result, SparkError};
use serde::{Deserialize, Serialize};
use sha2::Digest;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

pub fn admitted_relative(relative: &str) -> Result<PathBuf> {
    let path = safe_relative(relative)?;
    if path.components().any(|part| {
        part.as_os_str().to_str().is_some_and(|p| {
            matches!(
                p.to_ascii_lowercase().as_str(),
                ".local"
                    | ".git"
                    | "node_modules"
                    | "target"
                    | "dist"
                    | "jobs"
                    | "archives"
                    | "storage-v1"
                    | ".spark-storage-v1"
            )
        })
    }) {
        return invalid("Native tag staging cannot include .local, .git, jobs, archives or generated dependency/build directories. Select the actual editable tags folder.");
    }
    Ok(path)
}
/// Give missing outputs the identity of their trusted existing ancestor. In
/// particular, canonical Windows sources use verbatim/expanded 8.3 spellings.
/// Never compare one of those against an unresolved destination string.
pub(crate) fn canonical_destination(output: &Path) -> Result<PathBuf> {
    reject_links(output)?;
    let absolute = std::path::absolute(output)?;
    let mut ancestor = absolute.as_path();
    let mut missing = vec![];
    loop {
        match fs::symlink_metadata(ancestor) {
            Ok(metadata) => {
                if !missing.is_empty() && !metadata.is_dir() {
                    return invalid("Native output ancestor is not a directory");
                }
                break;
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
        missing.push(
            ancestor
                .file_name()
                .ok_or_else(|| SparkError::Invalid("Staging has no existing ancestor".into()))?
                .to_os_string(),
        );
        ancestor = ancestor
            .parent()
            .ok_or_else(|| SparkError::Invalid("Staging has no parent".into()))?;
    }
    reject_links(ancestor)?;
    let mut result = fs::canonicalize(ancestor)?;
    for name in missing.into_iter().rev() {
        result.push(name);
    }
    Ok(result)
}
pub fn destination(source: &Path, output: &Path) -> Result<PathBuf> {
    reject_links(source)?;
    let source = fs::canonicalize(source)?;
    let result = canonical_destination(output)?;
    if result.starts_with(&source) || source.starts_with(&result) {
        return invalid("Native staging must be outside its source and cannot contain its source");
    }
    Ok(result)
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct File {
    pub path: String,
    pub bytes: u64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Inventory {
    pub files: Vec<File>,
    pub bytes: u64,
}
/// Metadata first. No destination is created until the complete plan is admitted.
pub fn inventory(root: &Path, cancel: &AtomicBool) -> Result<Inventory> {
    reject_links(root)?;
    let root = fs::canonicalize(root)?;
    let mut pending = vec![(root.clone(), 0usize)];
    let mut files = vec![];
    let mut bytes = 0u64;
    let mut names = BTreeSet::new();
    let mut directories = 0usize;
    while let Some((dir, depth)) = pending.pop() {
        directories += 1;
        if depth > 32 || directories > 20000 {
            return invalid("Native staging directory limit exceeded");
        }
        for entry in fs::read_dir(dir)? {
            if cancel.load(Ordering::Relaxed) {
                return invalid("Native staging cancelled");
            }
            let p = entry?.path();
            reject_links(&p)?;
            let relative = p
                .strip_prefix(&root)
                .map_err(|_| SparkError::Invalid("Native source escaped its root".into()))?
                .to_string_lossy()
                .replace('\\', "/");
            admitted_relative(&relative)?;
            let m = fs::metadata(&p)?;
            if m.is_dir() {
                pending.push((p, depth + 1));
                continue;
            }
            if !m.is_file() {
                return invalid("Only regular native source files can be staged");
            }
            bytes = bytes
                .checked_add(m.len())
                .ok_or_else(|| SparkError::Invalid("Native staging size overflow".into()))?;
            if m.len() > 2 * 1024 * 1024 * 1024
                || bytes > 16 * 1024 * 1024 * 1024
                || files.len() >= 200000
            {
                return invalid("Native staging exceeds the 16 GiB/200000-file bound");
            }
            if !names.insert(relative.to_ascii_lowercase()) {
                return invalid("Native staging contains case-colliding paths");
            }
            files.push(File {
                path: relative,
                bytes: m.len(),
            });
        }
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(Inventory { files, bytes })
}
pub fn dependency_paths(log: &str, root: &Path, requested: &str) -> Result<BTreeSet<String>> {
    Ok(dependency_plan(log, root, requested, false)?.files)
}
pub struct Dependencies {
    pub files: BTreeSet<String>,
    pub followup: BTreeSet<String>,
    pub model_class_bindings: BTreeMap<String, String>,
}
pub fn dependency_plan(log: &str, root: &Path, requested: &str, h1a: bool) -> Result<Dependencies> {
    let mut paths = BTreeSet::new();
    let mut followup = BTreeSet::new();
    let mut bindings = BTreeMap::new();
    for p in std::iter::once(requested)
        .chain(log.lines())
        .map(str::trim)
        .filter(|p| !p.is_empty())
    {
        let mut p = p.replace('\\', "/");
        if let Some(broken) = p.strip_suffix(" [BROKEN]") {
            // H1A preserves a mode reference for some Halo 1 objects while
            // its actual native model is a same-path mod2 .gbxmodel. This is
            // the existing native class correction, not a fuzzy asset search.
            if !h1a || !broken.ends_with(".model") {
                return invalid(format!(
                    "Native dependency is missing: {broken}. No tag tree was copied."
                ));
            }
            let corrected = format!("{}.gbxmodel", &broken[..broken.len() - 6]);
            let file = root.join(admitted_relative(&corrected)?);
            reject_links(&file)?;
            let mut header = [0u8; 64];
            fs::File::open(&file)?.read_exact(&mut header)?;
            if &header[36..40] != b"mod2" || &header[60..64] != b"blam" {
                return invalid("H1A model-class binding is not a same-path native GBX tag");
            }
            bindings.insert(broken.to_owned(), corrected.clone());
            followup.insert(corrected.clone());
            p = corrected;
        }
        let relative = admitted_relative(&p)?;
        if relative.extension().is_none() {
            return invalid("Native dependency tool returned an unrecognized path");
        }
        let file = root.join(&relative);
        reject_links(&file)?;
        if !file.is_file() {
            return invalid(format!(
                "Native dependency is missing: {p}. No tag tree was copied."
            ));
        }
        paths.insert(p.to_ascii_lowercase());
        if paths.len() > 20000 {
            return invalid("Native dependency closure exceeds 20000 tags");
        }
    }
    Ok(Dependencies {
        files: paths,
        followup,
        model_class_bindings: bindings,
    })
}
/// Follow exact native model providers through the same bounded dependency
/// planner used by compilation. A same-path H1A binding never changes tag bytes
/// and is incomplete until the provider's own dependencies have been checked.
/// Keep query-root and total-file limits separate: compilation retains its
/// existing source-inventory ceiling, while local asset admission is smaller.
pub fn collect_dependency_files(
    source: &Path, mut roots: BTreeSet<String>, h1a: bool, maximum_files: usize, maximum_roots: usize,
    mut read: impl FnMut(&str) -> Result<String>,
) -> Result<(BTreeSet<String>, BTreeMap<String, String>)> {
    if maximum_files == 0 || maximum_files > 200000 || maximum_roots == 0 || maximum_roots > 20000 { return invalid("Invalid native dependency review bound"); }
    let mut selected = BTreeSet::new();
    let mut visited = BTreeSet::new();
    let mut bindings = BTreeMap::new();
    while let Some(requested) = roots.pop_first() {
        if !visited.insert(requested.clone()) { continue; }
        if visited.len() > maximum_roots { return invalid("Native dependency planning exceeded its root budget"); }
        let file = source.join(admitted_relative(&requested)?);
        reject_links(&file)?;
        if !file.is_file() { return invalid(format!("Native dependency is missing: {requested}. No job or tag staging was created.")); }
        let log = read(&requested)?;
        let dependencies = dependency_plan(&log, source, &requested, h1a)?;
        selected.extend(dependencies.files);
        if selected.len() > maximum_files { return invalid("Native dependency closure exceeds its review bound"); }
        roots.extend(dependencies.followup); bindings.extend(dependencies.model_class_bindings);
    }
    Ok((selected, bindings))
}
pub fn selected_inventory(all: &Inventory, selected: &BTreeSet<String>) -> Result<Inventory> {
    let files = all
        .files
        .iter()
        .filter(|f| selected.contains(&f.path.to_ascii_lowercase()))
        .cloned()
        .collect::<Vec<_>>();
    if files.len() != selected.len() {
        return invalid("Native dependency closure and source inventory disagree");
    }
    Ok(Inventory {
        bytes: files.iter().map(|f| f.bytes).sum(),
        files,
    })
}
pub(crate) fn copy_file(
    input: &Path,
    target: &Path,
    bytes: u64,
    expected: Option<&str>,
    cancel: &AtomicBool,
) -> Result<String> {
    reject_links(input)?;
    reject_links(target)?;
    if target.exists() {
        return invalid("A native copied tag cannot overwrite an existing file");
    }
    let parent = target
        .parent()
        .ok_or_else(|| SparkError::Invalid("Native output has no parent".into()))?;
    fs::create_dir_all(parent)?;
    let temporary = parent.join(format!(".spark-copy-{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| {
        let mut from = fs::File::open(input)?;
        let mut to = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        let mut buffer = vec![0u8; bytes.clamp(1, 1024 * 1024) as usize];
        let mut digest = sha2::Sha256::new();
        let mut count = 0u64;
        loop {
            if cancel.load(Ordering::Relaxed) {
                return invalid("Native copy cancelled");
            }
            let n = from.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            count += n as u64;
            if count > bytes {
                return invalid("Source grew during native staging");
            }
            to.write_all(&buffer[..n])?;
            digest.update(&buffer[..n]);
        }
        to.sync_all()?;
        drop(to);
        let hash = crate::hex_bytes(digest.finalize());
        if count != bytes
            || expected.is_some_and(|h| h != hash)
            || maps::hash_file(input)? != hash
            || maps::hash_file(&temporary)? != hash
        {
            return invalid("Native source or copied tag changed; no partial tag was adopted");
        }
        fs::rename(&temporary, target)?;
        Ok(hash)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}
// Each row has already passed destination uniqueness, path and size checks.
// Keep callbacks on the caller thread. Join every writer before releasing
// the storage lease, including on cancellation or the first failed copy.
pub(crate) fn copy_rows(
    source: &Path,
    output: &Path,
    rows: &[File],
    expected: Option<&BTreeMap<String,String>>,
    cancel: &AtomicBool,
    mut record: impl FnMut(&File, String),
) -> Result<()> {
    let stage = |row: &File| {
        if cancel.load(Ordering::Relaxed) {
            return invalid("Build cancelled");
        }
        let relative = admitted_relative(&row.path)?;
        let pin = expected.map(|files| files.get(&row.path).map(String::as_str)
            .ok_or_else(|| SparkError::Invalid("Missing source hash for native revision".into()))).transpose()?;
        copy_file(&source.join(&relative), &output.join(relative), row.bytes, pin, cancel)
    };
    let workers = std::thread::available_parallelism().map_or(1, |n| n.get().saturating_sub(1).clamp(1, 3));
    if rows.len() < 64 || workers == 1 {
        for row in rows {
            record(row, stage(row)?);
        }
        return Ok(());
    }
    std::thread::scope(|scope| {
        let (tx, rx) = std::sync::mpsc::sync_channel(workers * 2);
        for offset in 0..workers {
            let tx = tx.clone();
            let stage = &stage;
            std::thread::Builder::new().spawn_scoped(scope, move || {
                for row in rows.iter().skip(offset).step_by(workers) {
                    let result = stage(row);
                    let failed = result.is_err();
                    if tx.send((row, result)).is_err() || failed {
                        break;
                    }
                }
            })?;
        }
        drop(tx);
        for (row, result) in rx {
            record(row, result?);
        }
        Ok(())
    })
}

pub fn copy(
    source: &Path,
    output: &Path,
    plan: &Inventory,
    cancel: &AtomicBool,
    mut progress: impl FnMut(usize, usize, u64, u64),
) -> Result<BTreeMap<String, String>> {
    let output = destination(source, output)?;
    if plan.files.len() > 200000
        || plan.files.iter().any(|f| f.bytes > 2 * 1024 * 1024 * 1024)
        || plan.files.iter().map(|f| f.bytes as u128).sum::<u128>() != plan.bytes as u128
        || plan.bytes > 16 * 1024 * 1024 * 1024
    {
        return invalid("Native staging plan exceeds its bounded file/byte inventory");
    }
    let unique = plan
        .files
        .iter()
        .map(|f| f.path.replace('\\', "/").to_ascii_lowercase())
        .collect::<BTreeSet<_>>();
    if unique.len() != plan.files.len() {
        return invalid("Native staging plan repeats a destination");
    }
    // Validate all input paths and sizes before creating any output, including
    // caller-supplied inventory rows. The compiler receives ordinary copies.
    for row in &plan.files {
        let input = source.join(admitted_relative(&row.path)?);
        reject_links(&input)?;
        if !input.is_file() || fs::metadata(input)?.len() != row.bytes {
            return invalid("Native source changed after staging was planned");
        }
    }
    if output.exists() {
        if fs::read_dir(&output)?.next().is_some() {
            return invalid("Native staging destination must be empty");
        }
        fs::remove_dir(&output)?;
    }
    let lease = crate::storage::Store::for_output(&output)?.reserve(
        &output,
        Some(source),
        crate::storage::estimate_copy(plan.files.len(), plan.bytes),
        crate::storage::Category::Staging,
        "Isolated writable native tag inputs",
    )?;
    fs::create_dir(&output)?;
    lease.mark_owned()?;
    let mut hashes = BTreeMap::new();
    let mut copied = 0u64;
    let mut last = std::time::Instant::now();
    progress(0, plan.files.len(), 0, plan.bytes);
    let mut copied_files = 0;
    let mut record = |row: &File, hash| {
        hashes.insert(row.path.clone(), hash);
        copied += row.bytes;
        copied_files += 1;
        if last.elapsed().as_millis() >= 500 || copied_files == plan.files.len() {
            progress(copied_files, plan.files.len(), copied, plan.bytes);
            last = std::time::Instant::now();
        }
    };
    copy_rows(source, &output, &plan.files, None, cancel, &mut record)?;
    let key = crate::hex_bytes(sha2::Sha256::digest(serde_json::to_vec(&hashes)?));
    lease.finish(false, Some(key))?;
    Ok(hashes)
}

/// Convert real Xbox mode inputs only inside a disposable PC build. Immutable
/// import receipts remain Xbox source; never rename a class header or alter it.
#[derive(Clone,Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct PcModelConversion {pub source:String,pub output:String,pub source_sha256:String,pub output_sha256:String,pub native_counts:[usize;4],pub geometry_sha256:String}
pub fn pc_model_paths<'a>(files:impl IntoIterator<Item=&'a str>)->Result<Vec<(String,String)>> {
    let files=files.into_iter().map(|file|file.replace('\\',"/")).collect::<BTreeSet<_>>();let mut plan=vec![];
    for source in files.iter().filter(|file|file.ends_with(".model")) {
        admitted_relative(source)?;
        if !source.split('/').next().is_some_and(|prefix|prefix.starts_with("gs_assets_")&&prefix.len()==42) {
            return invalid("PC model adaptation requires an exact managed native-import namespace");
        }
        let output=format!("{}.gbxmodel",source.strip_suffix(".model").unwrap());
        if files.contains(&output){return invalid("Xbox import already contains a same-path PC model; review the source instead of overwriting it");}
        plan.push((source.clone(),output));
    }
    if plan.len()>256{return invalid("Native model adaptation exceeds256models; split the source import");}
    Ok(plan)
}
pub(crate) fn refactor_model_links(tags:&Path,plan:&[(String,String)],refactor:&Path,runner:&crate::build::Runner<'_>,workspace:&Path)->Result<()> {
    // Each bounded batch rewrites exact paths/classes with the native parser.
    // No fuzzy source replacement and no edits to a base-kit tag are permitted.
    for batch in plan.chunks(16) {
        let mut args=vec!["-t".into(),tags.to_string_lossy().into_owned(),"-M".into(),"no-move".into()];
        for(source,output) in batch{args.extend(["-T".into(),source.clone(),output.clone()]);}
        let log=runner.run(refactor,&args,workspace,"xbox-model-references",23)?;
        if log.lines().any(|line|line.trim().to_ascii_lowercase().starts_with("error:")){return invalid("Native model reference repair reported an error");}
    }
    Ok(())
}
pub(crate) fn convert_imported_pc_models(tags:&Path,imports:&BTreeMap<String,String>,convert:&Path,refactor:&Path,reader:&Path,runner:&crate::build::Runner<'_>,workspace:&Path)->Result<Vec<PcModelConversion>> {
    let plan=pc_model_paths(imports.keys().map(String::as_str))?;if plan.is_empty(){return Ok(vec![]);}
    let canonical=fs::canonicalize(tags)?;let tags=canonical.as_path();
    let original=crate::tool_transaction::inventory(tags)?;
    let query=|relative:&str|->Result<[usize;4]>{
        let text=runner.run(reader,&["-t".into(),tags.to_string_lossy().into_owned(),"-C".into(),"nodes".into(),"-C".into(),"regions".into(),"-C".into(),"geometries".into(),"-C".into(),"shaders".into(),relative.into()],workspace,"model-adaptation-readback",23)?;
        let values=text.lines().map(str::trim).filter(|line|!line.is_empty()).map(|line|line.parse::<usize>().map_err(|_|SparkError::Invalid("Native model reader returned a non-count".into()))).collect::<Result<Vec<_>>>()?;
        values.try_into().map_err(|_|SparkError::Invalid("Native model reader omitted a structural count".into()))
    };
    let geometry=|relative:&str|->Result<String>{
        let mut args=vec!["-t".into(),tags.to_string_lossy().into_owned()];
        for field in ["nodes[*].name","nodes[*].parent_node_index","nodes[*].default_translation","nodes[*].default_rotation",
            "regions[*].name","regions[*].permutations[*].name","regions[*].permutations[*].super_high","regions[*].permutations[*].high","regions[*].permutations[*].medium","regions[*].permutations[*].low","regions[*].permutations[*].super_low",
            "regions[*].permutations[*].markers[*].name","regions[*].permutations[*].markers[*].node_index","regions[*].permutations[*].markers[*].translation","regions[*].permutations[*].markers[*].rotation",
            "geometries[*].parts[*].shader_index","geometries[*].parts[*].uncompressed_vertices[*].position","geometries[*].parts[*].uncompressed_vertices[*].normal","geometries[*].parts[*].uncompressed_vertices[*].texture_coords",
            "geometries[*].parts[*].triangles[*].vertex0_index","geometries[*].parts[*].triangles[*].vertex1_index","geometries[*].parts[*].triangles[*].vertex2_index","shaders[*].shader","shaders[*].permutation"] {
            args.extend(["-G".into(),field.into()]);
        }
        args.push(relative.into());runner.run(reader,&args,workspace,"model-adaptation-readback",23)
    };
    let check=|relative:&str,class:&[u8;4]|->Result<()>{let file=tags.join(admitted_relative(relative)?);reject_links(&file)?;let mut header=[0u8;64];fs::File::open(file)?.read_exact(&mut header)?;
        if &header[36..40]!=class||&header[60..64]!=b"blam"{return invalid("Native model conversion returned the wrong tag class/header");}Ok(())};
    let mut result=vec![];
    for(source,output) in &plan {
        check(source,b"mode")?;let hash=maps::hash_file(&tags.join(admitted_relative(source)?))?;
        if imports.get(source)!=Some(&hash){return invalid("Pinned Xbox model changed before native conversion");}
        let destination=tags.join(admitted_relative(output)?);reject_links(&destination)?;if destination.try_exists()?{return invalid("Converted PC model already exists; no tag was overwritten");}
        let counts=query(source)?;let source_geometry=geometry(source)?;
        let log=runner.run(convert,&["-t".into(),tags.to_string_lossy().into_owned(),"-o".into(),tags.to_string_lossy().into_owned(),"-g".into(),"model".into(),"gbxmodel".into(),source.strip_suffix(".model").unwrap().into()],workspace,"xbox-model-to-pc",23)?;
        if log.lines().any(|line|line.trim().to_ascii_lowercase().starts_with("error:")){return invalid("Native model converter reported an error");}
        check(output,b"mod2")?;
        if query(output)?!=counts{return invalid("Native model conversion changed nodes/regions/geometries/shaders counts");}
        if geometry(output)?!=source_geometry{return invalid("Native model conversion changed node/marker/LOD/material/vertex/UV/triangle readback");}
        let geometry_sha256=crate::hex_bytes(sha2::Sha256::digest(source_geometry.as_bytes()));
        result.push(PcModelConversion{source:source.clone(),output:output.clone(),source_sha256:hash,output_sha256:maps::hash_file(&destination)?,native_counts:counts,geometry_sha256});
    }
    refactor_model_links(tags,&plan,refactor,runner,workspace)?;
    let after=crate::tool_transaction::inventory(tags)?;
    for(path,hash) in &original {
        let key=path.replace('\\',"/");
        if after.get(path).is_none()||(!imports.contains_key(&key)&&after.get(path)!=Some(hash)){return invalid("Model adaptation changed or removed an unrelated staged tag");}
    }
    let added=after.keys().filter(|path|!original.contains_key(*path)).map(|path|path.replace('\\',"/")).collect::<BTreeSet<_>>();
    if added!=plan.iter().map(|(_,output)|output.clone()).collect(){return invalid("Model adaptation created unexpected native files");}
    for conversion in &result {if maps::hash_file(&tags.join(admitted_relative(&conversion.source)?))?!=conversion.source_sha256{return invalid("Original Xbox model changed during reference repair");}}
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn staged_rows_preserve_hashes_and_join_on_cancellation() {
        let d = tempfile::tempdir().unwrap();
        let input = d.path().join("src");
        let output = d.path().join("copy");
        fs::create_dir_all(input.join("shared")).unwrap();
        let mut rows = Vec::new();
        for i in 0..120 {
            let data = vec![i as u8; i * 21];
            let path = format!("shared/foo{i}.bitmap");
            fs::write(input.join(&path), &data).unwrap();
            rows.push(File { path, bytes: data.len() as u64 });
        }
        let cancel = AtomicBool::new(false);
        let mut seen = BTreeSet::new();
        copy_rows(&input, &output, &rows, None, &cancel, |row, hash| {
            assert!(seen.insert(row.path.clone()));
            assert_eq!(hash, maps::hash_file(&input.join(&row.path)).unwrap());
            assert_eq!(hash, maps::hash_file(&output.join(&row.path)).unwrap());
        }).unwrap();
        assert_eq!(seen.len(), rows.len());
        let partial = d.path().join("partial");
        let mut finished = 0;
        assert!(copy_rows(&input, &partial, &rows, None, &cancel, |_, _| {
            finished += 1;
            if finished == 3 { cancel.store(true, Ordering::Relaxed); }
        }).is_err());
        let files = fs::read_dir(partial.join("shared")).unwrap().collect::<std::io::Result<Vec<_>>>().unwrap();
        assert!(files.len() < rows.len());
        for entry in files {
            assert_eq!(entry.path().extension().unwrap(), "bitmap");
            assert_eq!(maps::hash_file(&entry.path()).unwrap(), maps::hash_file(&input.join("shared").join(entry.file_name())).unwrap());
        }
    }
    #[test]
    fn h1a_model_class_binding_requires_an_exact_native_tag_and_recursive_followup() {
        let d = tempfile::tempdir().unwrap();
        let mut header = vec![0u8; 64];
        header[36..40].copy_from_slice(b"mod2");
        header[60..64].copy_from_slice(b"blam");
        fs::write(d.path().join("test.gbxmodel"), &header).unwrap();
        assert!(dependency_plan("test.model [BROKEN]", d.path(), "test.gbxmodel", false).is_err());
        let plan = dependency_plan("test.model [BROKEN]", d.path(), "test.gbxmodel", true).unwrap();
        assert!(plan.followup.contains("test.gbxmodel"));
        assert_eq!(plan.model_class_bindings["test.model"], "test.gbxmodel");
        assert!(dependency_plan("other.model [BROKEN]", d.path(), "test.gbxmodel", true).is_err());
        header[36..40].copy_from_slice(b"bitm");
        fs::write(d.path().join("test.gbxmodel"), header).unwrap();
        assert!(dependency_plan("test.model [BROKEN]", d.path(), "test.gbxmodel", true).is_err());
    }
    #[test]
    fn complete_h1a_closure_reads_the_real_provider_without_retagging_source() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("object.scenery"), b"publisher reference").unwrap();
        fs::write(d.path().join("diffuse.bitmap"), b"native image").unwrap();
        let mut model = vec![0;64]; model[36..40].copy_from_slice(b"mod2"); model[60..64].copy_from_slice(b"blam");
        fs::write(d.path().join("mesh.gbxmodel"), &model).unwrap();
        let roots = BTreeSet::from(["object.scenery".to_owned()]);
        let mut queries = vec![];
        let (files,bindings) = collect_dependency_files(d.path(),roots.clone(),true,4,4,|tag| {
            queries.push(tag.to_owned());
            Ok(match tag { "object.scenery"=>"mesh.model [BROKEN]", "mesh.gbxmodel"=>"diffuse.bitmap", _=>panic!("unexpected query") }.into())
        }).unwrap();
        assert_eq!(queries,vec!["object.scenery","mesh.gbxmodel"]);
        assert_eq!(files,BTreeSet::from(["object.scenery".into(),"mesh.gbxmodel".into(),"diffuse.bitmap".into()]));
        assert_eq!(bindings["mesh.model"],"mesh.gbxmodel");
        assert!(!d.path().join("mesh.model").exists());
        assert_eq!(fs::read(d.path().join("mesh.gbxmodel")).unwrap(),model);
        assert_eq!(fs::read(d.path().join("object.scenery")).unwrap(),b"publisher reference");
        assert!(collect_dependency_files(d.path(),roots,false,4,4,|_|Ok("mesh.model [BROKEN]".into())).is_err());
        let review=||crate::tag_exchange::working_model_plan(d.path(),"object.scenery","mesh.model [BROKEN]",|path|{
            assert_eq!(path,"mesh.gbxmodel");
            Ok("diffuse.bitmap".into())
        });
        assert_eq!(review().unwrap(),(files,bindings));
        fs::write(d.path().join("mesh.model"),b"existing model").unwrap();
        assert!(review().is_err());
    }
    #[test]
    fn h1a_provider_does_not_hide_missing_secondary_dependencies() {
        let d = tempfile::tempdir().unwrap();fs::write(d.path().join("object.scenery"),b"source").unwrap();
        let mut model=vec![0;64];model[36..40].copy_from_slice(b"mod2");model[60..64].copy_from_slice(b"blam");
        fs::write(d.path().join("mesh.gbxmodel"),model).unwrap();
        let error=collect_dependency_files(d.path(),BTreeSet::from(["object.scenery".into()]),true,8,8,|tag| {
            Ok(if tag=="object.scenery"{"mesh.model [BROKEN]"}else{"missing.bitmap [BROKEN]"}.into())
        }).unwrap_err();
        assert!(error.to_string().contains("missing.bitmap"));
    }
    #[test]
    fn recursive_files_do_not_consume_the_compiler_query_root_budget() {
        let d=tempfile::tempdir().unwrap();
        for file in ["object.scenery","a.bitmap","b.bitmap"] { fs::write(d.path().join(file),b"input").unwrap(); }
        let roots=BTreeSet::from(["object.scenery".into()]);let mut queries=0;
        let (files,_)=collect_dependency_files(d.path(),roots,true,3,1,|_| {
            queries+=1;Ok("a.bitmap\nb.bitmap".into())
        }).unwrap();
        assert_eq!(queries,1);assert_eq!(files.len(),3);
    }
    #[test]
    fn shared_dependency_walker_keeps_path_and_closure_budgets_before_staging() {
        let d=tempfile::tempdir().unwrap();
        for file in ["object.scenery","a.bitmap","b.bitmap"] { fs::write(d.path().join(file),b"input").unwrap(); }
        let roots=BTreeSet::from(["object.scenery".into()]);
        assert!(collect_dependency_files(d.path(),roots.clone(),true,2,4,|_|Ok("a.bitmap\nb.bitmap".into())).is_err());
        assert!(collect_dependency_files(d.path(),roots,true,4,0,|_|panic!("invalid bound must not query a tool")).is_err());
        assert!(collect_dependency_files(d.path(),BTreeSet::from(["../object.scenery".into()]),true,4,4,|_|panic!("unsafe source must not query a tool")).is_err());
    }
    #[test]
    fn cancelled_truncated_and_changed_copies_never_adopt_a_tag() {
        let d = tempfile::tempdir().unwrap();
        let source = d.path().join("input.bitmap");
        let output = d.path().join("stage");
        fs::create_dir(&output).unwrap();
        let target = output.join("test.bitmap");
        fs::write(&source, b"original-payload").unwrap();
        assert!(copy_file(&source, &target, 16, None, &AtomicBool::new(true)).is_err());
        assert!(copy_file(&source, &target, 99, None, &AtomicBool::new(false)).is_err());
        assert!(copy_file(
            &source,
            &target,
            16,
            Some(&"0".repeat(64)),
            &AtomicBool::new(false)
        )
        .is_err());
        assert!(!target.exists());
        assert_eq!(fs::read_dir(&output).unwrap().count(), 0);
        assert_eq!(fs::read(&source).unwrap(), b"original-payload");
    }
    #[test]
    fn caller_inventory_cannot_smuggle_caches_or_repeat_files() {
        let d = tempfile::tempdir().unwrap();
        let source = d.path().join("tags");
        fs::create_dir(&source).unwrap();
        fs::write(source.join("a.weapon"), b"x").unwrap();
        for name in [
            "../a.weapon",
            ".local/a.weapon",
            "jobs/a.weapon",
            "target/a.weapon",
            "node_modules/a.weapon",
        ] {
            let output = d.path().join("stage");
            let plan = Inventory {
                files: vec![File {
                    path: name.into(),
                    bytes: 1,
                }],
                bytes: 1,
            };
            assert!(copy(
                &source,
                &output,
                &plan,
                &AtomicBool::new(false),
                |_, _, _, _| {}
            )
            .is_err());
            assert!(!output.exists());
        }
        let output = d.path().join("stage");
        let row = File {
            path: "a.weapon".into(),
            bytes: 1,
        };
        assert!(copy(
            &source,
            &output,
            &Inventory {
                files: vec![row.clone(), row],
                bytes: 2
            },
            &AtomicBool::new(false),
            |_, _, _, _| {}
        )
        .is_err());
        assert!(!output.exists());
    }
    #[cfg(windows)]
    #[test]
    fn directory_junction_cycles_are_rejected_without_copying() {
        let d = tempfile::tempdir().unwrap();
        let source = d.path().join("tags");
        fs::create_dir(&source).unwrap();
        let link = source.join("cycle");
        let status=std::process::Command::new("powershell.exe").args(["-NoProfile","-NonInteractive","-Command","New-Item -ItemType Junction -Path $env:SPARK_CYCLE_LINK -Target $env:SPARK_CYCLE_SOURCE | Out-Null"]).env("SPARK_CYCLE_LINK",&link).env("SPARK_CYCLE_SOURCE",&source).status().unwrap();
        assert!(status.success());
        let result = inventory(&source, &AtomicBool::new(false));
        fs::remove_dir(&link).unwrap();
        assert!(result.is_err());
        assert!(!d.path().join("stage").exists());
    }
    #[test]
    fn rejects_cache_recursion_before_creating_output() {
        let d = tempfile::tempdir().unwrap();
        let src = d.path().join("tags");
        fs::create_dir(&src).unwrap();
        fs::write(src.join("a.weapon"), b"source").unwrap();
        fs::create_dir(src.join(".local")).unwrap();
        fs::write(src.join(".local/leak"), b"no").unwrap();
        assert!(inventory(&src, &AtomicBool::new(false)).is_err());
        assert!(destination(&src, &src.join("child")).is_err());
        assert!(!src.join("child").exists());
    }
    #[test]
    fn selected_closure_preserves_writable_copy_isolation() {
        let d = tempfile::tempdir().unwrap();
        let src = d.path().join("tags");
        fs::create_dir(&src).unwrap();
        fs::write(src.join("a.weapon"), b"needed").unwrap();
        fs::write(src.join("unused.bitmap"), b"unused").unwrap();
        let all = inventory(&src, &AtomicBool::new(false)).unwrap();
        let paths = dependency_paths("a.weapon\n", &src, "a.weapon").unwrap();
        let plan = selected_inventory(&all, &paths).unwrap();
        let out = d.path().join("stage");
        let hashes = copy(&src, &out, &plan, &AtomicBool::new(false), |_, _, _, _| {}).unwrap();
        assert_eq!(hashes.len(), 1);
        assert!(!out.join("unused.bitmap").exists());
        fs::write(out.join("a.weapon"), b"edit").unwrap();
        assert_eq!(fs::read(src.join("a.weapon")).unwrap(), b"needed");
        assert!(dependency_paths("../a.weapon", &src, "a.weapon").is_err());
    }
    #[test]
    fn pc_model_plans_preserve_namespaces_and_refuse_ambiguous_outputs() {
        let prefix="gs_assets_12345678123442348234123456789012";
        let source=format!("{prefix}/characters/marine/marine.model");let output=source.replace(".model",".gbxmodel");
        assert_eq!(pc_model_paths([source.as_str()]).unwrap(),vec![(source.clone(),output.clone())]);
        assert!(pc_model_paths([source.as_str(),output.as_str()]).is_err());
        assert!(pc_model_paths(["characters/marine.model"]).is_err());
        assert!(pc_model_paths(["gs_assets_12345678123442348234123456789012/../marine.model"]).is_err());
        assert!(pc_model_paths(["globals/globals.globals"]).unwrap().is_empty());
    }
    #[test]
    #[ignore="Requires owner-installed Xbox map/Invader and owned output; optional CE/HEK cache build, never gameplay acceptance"]
    fn native_xbox_actor_to_pc_model_import() {
        let map=std::path::PathBuf::from(std::env::var_os("SPARK_TEST_XBOX_MAP").expect("select owned Xbox source map"));
        let tools_dir=std::path::PathBuf::from(std::env::var_os("SPARK_TEST_INVADER").expect("select installed Invader"));
        let output=std::path::PathBuf::from(std::env::var_os("SPARK_GENERATED_ROOT").expect("run in existing owned development workspace"));
        let tmp=tempfile::tempdir_in(&output).unwrap();let _library=crate::library::Library::open(tmp.path()).unwrap();let managed=tmp.path().join("managed");fs::create_dir(&managed).unwrap();
        let before=maps::hash_file(&map).unwrap();let inspection=maps::inspect_map(&map,None).unwrap();assert_eq!(inspection.header.version,5);
        let requested="characters/marine_armored/marine_armored assault rifle";
        let actor=inspection.tags.iter().find(|tag|tag.class=="actv"&&tag.path.replace('\\',"/")==requested).expect("real Xbox Marine source");
        let mut source=crate::project::Project::new("Owned Xbox actor source");source.source=Some(crate::project::Source{original_path:map.clone(),preserved_path:map.clone(),sha256:before.clone(),cache_version:5,engine:inspection.header.engine.clone(),scenario_path:inspection.scenario_path.clone(),archive:None,resource_directory:None,resource_sha256:BTreeMap::new(),audio_resources:None});
        let tools=crate::build::Toolchain{invader_directory:Some(tools_dir.clone()),..Default::default()};let cancel=std::sync::Arc::new(AtomicBool::new(false));
        let extract=crate::tag_exchange::extract_selected_tag(&source,&inspection,&tools,&managed,&uuid::Uuid::new_v4().to_string(),actor.id,cancel.clone(),|_|{}).unwrap();
        let mut target=crate::project::Project::new("Campaign from Xbox tags");
        let binding=crate::native_asset_imports::prepare(&target,&source,&inspection,&extract,&tools,&managed,&uuid::Uuid::new_v4().to_string(),actor.id,&cancel,|_|{}).unwrap();
        let mut doc=crate::quickforge::create_arena("Xbox creator","smallIndoorArena").unwrap();doc.game_mode="campaign".into();
        doc.campaign_encounters.push(serde_json::from_value(serde_json::json!({"name":"survivors","actorPath":binding.native_path,"position":[0,0,0],"startActive":false,"count":1,"spacing":1})).unwrap());target.quick_forge=Some(doc);target.native_asset_imports.push(binding.clone());
        let imports=crate::native_asset_imports::source_hashes(&managed,&target).unwrap();assert_eq!(imports.len(),binding.file_count);assert!(imports.keys().any(|path|path.ends_with(".model")));
        if let Some(ce_map)=std::env::var_os("SPARK_TEST_CE_MAP") {
            // The optional compile gate uses the production QuickForge builder,
            // not a second converter, scenario writer or cache-build pipeline.
            let ce_map=std::path::PathBuf::from(ce_map);let resources=ce_map.parent().unwrap();
            let ce_before=maps::hash_file(&ce_map).unwrap();let resource_hashes=crate::project::resource_hashes(resources).unwrap();
            let ce_inspection=maps::inspect_map(&ce_map,Some(resources)).unwrap();assert_eq!(ce_inspection.header.version,609);
            let mut base=crate::project::Project::new("Owned CE source for Xbox assets");
            base.source=Some(crate::project::Source{original_path:ce_map.clone(),preserved_path:ce_map.clone(),sha256:ce_before.clone(),cache_version:609,engine:ce_inspection.header.engine.clone(),scenario_path:ce_inspection.scenario_path.clone(),archive:None,resource_directory:Some(resources.into()),resource_sha256:resource_hashes.clone(),audio_resources:None});
            let scenario=ce_inspection.tags.iter().find(|tag|tag.class=="scnr").unwrap();
            eprintln!("XBOX_CE_NATIVE recovering verified CE source");
            let ce=crate::tag_exchange::extract_selected_tag(&base,&ce_inspection,&tools,&managed,&uuid::Uuid::new_v4().to_string(),scenario.id,cancel.clone(),|_|{}).unwrap();
            let kit=std::path::PathBuf::from(std::env::var_os("SPARK_TEST_HEK").expect("select installed structure compiler"));
            // A recovered multiplayer cache does not supply solo UI. When
            // explicitly provided, use the existing bounded SDK preparation's
            // unmodified native closure in a separate owned source tree. Never
            // overwrite the CE extraction or invent an absent collection.
            let mut source_support=BTreeMap::new();
            let donor=std::env::var_os("SPARK_TEST_SPAWNER_MAP").map(std::path::PathBuf::from);
            let original=donor.as_deref().map(maps::hash_file).transpose().unwrap();
            let ce_tags=if let Some(map)=&donor {
                let combined=tmp.path().join("spawner-tags");
                let ce_inventory=inventory(&ce.tag_root,&cancel).unwrap();
                copy(&ce.tag_root,&combined,&ce_inventory,&cancel,|_,_,_,_|{}).unwrap();
                let runner=crate::build::Runner{id:"solo-actor",project:&target.id,cancel:&cancel,event:&|_|{}};
                let mut args=vec!["-r".to_owned(),"-t".into(),combined.to_string_lossy().into_owned(),"-m".into(),map.parent().unwrap().to_string_lossy().into_owned()];
                for path in crate::forge_build::ce_cache_roots(0).unwrap().into_iter().chain(["characters/grunt/grunt minor plasma pistol.actor_variant"]) {
                    if !combined.join(path).is_file(){args.extend(["-s".into(),path.into()]);}
                }
                args.push(map.to_string_lossy().into_owned());
                runner.run(&tools_dir.join("invader-extract.exe"),&args,tmp.path(),"solo-actor",1).unwrap();
                combined
            }else if let Some(support)=std::env::var_os("SPARK_TEST_SOLO_SUPPORT_TAGS") {
                let support=std::path::PathBuf::from(support);let combined=tmp.path().join("ce-solo-inputs");
                let ce_inventory=inventory(&ce.tag_root,&cancel).unwrap();copy(&ce.tag_root,&combined,&ce_inventory,&cancel,|_,_,_,_|{}).unwrap();
                let roots=crate::forge_build::ce_cache_roots(0).unwrap().into_iter().filter(|path|!combined.join(path).is_file()).map(str::to_owned).collect();
                let all=inventory(&support,&cancel).unwrap();
                let event=|_|{};let runner=crate::build::Runner{id:"solo-support",project:&target.id,cancel:&cancel,event:&event};
                let edit=tools_dir.join(if cfg!(windows){"invader-dependency.exe"}else{"invader-dependency"});
                let (selected,_)=collect_dependency_files(&support,roots,true,all.files.len(),20000,|tag|
                    runner.run(&edit,&["-r".into(),"-t".into(),support.to_string_lossy().into_owned(),tag.into()],tmp.path(),"dependencies",1)).unwrap();
                for row in selected_inventory(&all,&selected).unwrap().files {
                    let input=support.join(&row.path);let output=combined.join(&row.path);
                    if !output.exists(){let hash=maps::hash_file(&input).unwrap();copy_file(&input,&output,row.bytes,Some(&hash),&cancel).unwrap();source_support.insert(row.path,hash);}
                }
                eprintln!("XBOX_CE_NATIVE {} unmodified SDK support tags; existing CE tags retained",source_support.len());
                combined
            }else{ce.tag_root.clone()};
            let mut doc=crate::bsp_workshop::example().unwrap();doc.name="Xbox actor CE candidate".into();doc.game_mode="campaign".into();doc.runtime_id=crate::runtime::RuntimeId::ChupathingyCe;doc.spawns.truncate(1);
            let shader=ce_inspection.tags.iter().find(|tag|tag.class=="senv"&&tag.path.to_ascii_lowercase().contains("metal")&&(tag.path.contains("floor")||tag.path.contains("flat")))
                .or_else(||ce_inspection.tags.iter().find(|tag|tag.class=="senv"&&tag.path.to_ascii_lowercase().contains("metal"))).expect("owned CE structural metal shader");
            doc.materials[0].shader_path=Some(shader.path.replace('\\',"/"));
            doc.sky_path=ce_inspection.tags.iter().find(|tag|tag.class.trim_end()=="sky").map(|tag|tag.path.replace('\\',"/"));
            doc.starting_profile=Some(crate::firefight::NativePlayerProfile{primary_weapon:"weapons/pistol/pistol".into(),primary_loaded:12,primary_reserved:60,secondary_weapon:None,secondary_loaded:0,secondary_reserved:0,health:1.0,shields:1.0,fragmentation_grenades:0,plasma_grenades:0});
            let mut group=target.quick_forge.as_ref().unwrap().campaign_encounters[0].clone();group.position=[-4.0,-2.0,0.1];doc.campaign_encounters.push(group);
            if donor.is_some(){
                doc.campaign_encounters.push(serde_json::from_value(serde_json::json!({
                    "name":"alpha","team":"covenant","actorPath":"characters/grunt/grunt minor plasma pistol","position":[-2,-4,0.1],
                    "count":3,"spacing":0.75,"startActive":true,
                    "spawner":{"group":"a","health":135,"weapon":"weapons/needler/needler","minimum":2,"respawnSeconds":15}
                })).unwrap());
            }
            target.quick_forge=Some(doc);
            let profile_id=uuid::Uuid::new_v4().to_string();target.active_build_target=Some(profile_id.clone());
            target.build_targets.push(crate::project::EngineBuildTarget{id:profile_id,name:"Verified CE source for Xbox assets".into(),runtime_id:crate::runtime::RuntimeId::ChupathingyCe,builder:"invader-ce".into(),hek_directory:Some(kit.clone()),hek_flavor:Some("h1aEk".into()),tags_directory:Some(ce_tags.clone()),invader_directory:Some(tools_dir.clone()),ce_compatible_tagset:true,open_sauce:false});
            let forge_tools=crate::forge_build::tools_for_target(&target,crate::forge_build::ForgeToolchain::default()).unwrap();
            eprintln!("XBOX_CE_NATIVE production build: {} CE base tags and {} immutable Xbox import tags",ce.files.len(),imports.len());
            let built=crate::forge_build::run_job(&target,&forge_tools,&managed.join("jobs"),&uuid::Uuid::new_v4().to_string(),false,vec![],cancel.clone(),|event|{
                if event.severity=="error"||event.severity=="tool"||event.phase=="compile"||event.progress==100 {eprintln!("XBOX_CE_NATIVE {} {}",event.phase,event.message);}
            }).unwrap();
            assert_eq!(built.status,"validated","{:?}",built.blockers);
            let build=built.build.as_ref().unwrap();assert_eq!(build.target,"gbx-custom");let cache=build.output.as_ref().unwrap();
            let inspected=maps::inspect_map(cache,None).unwrap();assert_eq!(inspected.header.version,609);assert_eq!(inspected.header.scenario_type,0);
            assert!(!inspected.resources.iter().any(|resource|resource.required));crate::quickforge::verify_campaign_encounters(target.quick_forge.as_ref().unwrap(),&inspected).unwrap();
            crate::native_asset_imports::verify_compiled(&target,&inspected).unwrap();crate::audio_rules::verify(cache,&inspected).unwrap();
            // Negative input stays in owned scratch. The successful candidate
            // is never patched, selected or replaced by this malformed copy.
            assert_eq!(original,donor.as_deref().map(maps::hash_file).transpose().unwrap());
            if donor.is_some(){
                eprintln!("Spawner cache {} verified 135 health and Needler",inspected.sha256);
                // Keep the verified candidate only inside this guarded job for the optional
                // single-client Forerunner run. No writes to the runtime installation.
                if std::env::var_os("SPARK_TEST_SPAWNER_PLAY").is_some(){
                    let dir=output.join("spawner-play/maps_ce");
                    fs::create_dir_all(&dir).unwrap();
                    copy_file(cache,&dir.join(cache.file_name().unwrap()),fs::metadata(cache).unwrap().len(),Some(&inspected.sha256),&cancel).unwrap();
                }
                let mut changed=target.quick_forge.as_ref().unwrap().clone();
                let settings=changed.campaign_encounters[1].spawner.as_mut().unwrap();settings.health=Some(134.0);
                assert!(crate::quickforge::verify_campaign_encounters(&changed,&inspected).unwrap_err().to_string().contains("health"));
                let settings=changed.campaign_encounters[1].spawner.as_mut().unwrap();settings.health=Some(135.0);settings.weapon=Some("weapons/pistol/pistol".into());
                assert!(crate::quickforge::verify_campaign_encounters(&changed,&inspected).unwrap_err().to_string().contains("weapon"));
            }
            let bad=tmp.path().join("wrong-solo-start.map");fs::copy(cache,&bad).unwrap();
            let start=inspected.objects.iter().find(|object|object.kind=="Player spawn").unwrap().source_offset.unwrap();
            let mut bytes=fs::read(&bad).unwrap();bytes[start+20..start+22].copy_from_slice(&2u16.to_le_bytes());fs::write(&bad,bytes).unwrap();
            let bad_inspected=maps::inspect_map(&bad,None).unwrap();
            assert!(crate::quickforge::verify_player_starts_in_cache(target.quick_forge.as_ref().unwrap(),&bad_inspected,&bad).unwrap_err().to_string().contains("multiplayer mode filters"));
            let workspace=&built.sources.as_ref().unwrap().directory;
            let conversions:serde_json::Value=serde_json::from_slice(&fs::read(workspace.join("xbox-model-adaptation.json")).unwrap()).unwrap();assert_eq!(conversions.as_array().unwrap().len(),4);
            let readback=tmp.path().join("independent-readback");fs::create_dir(&readback).unwrap();
            let event=|_|{};let runner=crate::build::Runner{id:"xbox-ce-readback",project:&target.id,cancel:&cancel,event:&event};
            let binary=|name:&str|tools_dir.join(format!("{name}{}",if cfg!(windows){".exe"}else{""}));
            let native_scenario=format!("{}.scenario",built.sources.as_ref().unwrap().scenario_path);
            runner.run(&binary("invader-extract"),&["-s".into(),native_scenario.clone(),"-t".into(),readback.to_string_lossy().into_owned(),cache.to_string_lossy().into_owned()],tmp.path(),"extract",95).unwrap();
            let fields=runner.run(&binary("invader-edit"),&["-t".into(),readback.to_string_lossy().into_owned(),"-G".into(),"type".into(),"-G".into(),"encounters[0].name".into(),"-G".into(),"actor_palette[0].reference".into(),native_scenario.clone()],tmp.path(),"asset-native-readback",96).unwrap();
            for filter in 0..4 {
                let value=runner.run(&binary("invader-edit"),&["-t".into(),readback.to_string_lossy().into_owned(),"-G".into(),format!("player_starting_locations[0].type_{filter}"),native_scenario.clone()],tmp.path(),"player-start-readback",96).unwrap();
                assert_eq!(value.trim(),"none","Solo starts must not retain inherited multiplayer filters");
            }
            let expected_actor=format!("{}.actor_variant",binding.native_path).replace('\\',"/");
            let lines=fields.lines().map(str::trim).filter(|line|!line.is_empty()).collect::<Vec<_>>();assert_eq!(lines.len(),3);assert_eq!(lines[0],"singleplayer");assert_eq!(lines[1],"survivors");assert_eq!(lines[2].replace('\\',"/"),expected_actor);
            assert_eq!(crate::native_asset_imports::source_hashes(&managed,&target).unwrap(),imports);assert_eq!(maps::hash_file(&map).unwrap(),before);assert_eq!(maps::hash_file(&ce_map).unwrap(),ce_before);assert_eq!(crate::project::resource_hashes(resources).unwrap(),resource_hashes);
            let proof=serde_json::json!({"scope":"Real Xbox actor -> production CE source builder -> independent CE609 solo cache/readback; no game acceptance","sourceSha256":before,"ceBaseSha256":ce_before,"sourceCacheVersion":5,"outputCacheVersion":609,"importedFiles":imports.len(),"unmodifiedSdkSupportTags":source_support,"convertedModels":conversions,"cacheSha256":maps::hash_file(cache).unwrap(),"scenarioSha256":maps::hash_file(&readback.join(native_scenario.replace('\\',"/"))).unwrap(),"nativeActorReference":expected_actor,"toolIdentities":built.tool_identities,"originalMapResourcesAndImportsUnchanged":true,"gameplayVerified":false,"forerunnerLoaded":false});
            fs::write(output.join("xbox-actor-proof.json"),serde_json::to_vec_pretty(&proof).unwrap()).unwrap();println!("{}",proof);return;
        }
        let stage=tmp.path().join("tags");fs::create_dir(&stage).unwrap();assert_eq!(crate::native_asset_imports::stage(&managed,&target,&stage).unwrap(),imports);
        let event=|_|{};let runner=crate::build::Runner{id:"xbox-native-model-test",project:&target.id,cancel:&cancel,event:&event};
        let binary=|name:&str|tools_dir.join(format!("{name}{}",if cfg!(windows){".exe"}else{""}));
        let converted=convert_imported_pc_models(&stage,&imports,&binary("invader-convert"),&binary("invader-refactor"),&binary("invader-edit"),&runner,tmp.path()).unwrap();assert_eq!(converted.len(),4);
        let log=runner.run(&binary("invader-dependency"),&["-t".into(),fs::canonicalize(&stage).unwrap().to_string_lossy().into_owned(),"-r".into(),format!("{}.actor_variant",binding.native_path)],tmp.path(),"asset-dependencies",90).unwrap();
        assert!(!log.contains("[BROKEN]"));assert!(!log.lines().any(|line|line.trim().ends_with(".model")));assert!(log.contains(".gbxmodel"));
        assert_eq!(crate::native_asset_imports::source_hashes(&managed,&target).unwrap(),imports);assert_eq!(maps::hash_file(&map).unwrap(),before);
        let proof=serde_json::json!({"scope":"Real Xbox cache actor -> existing recursive/native import -> disposable PC model/reference adaptation, not cache/gameplay acceptance","sourceCacheVersion":5,"sourceSha256":before,"actorPath":requested,"importedFiles":binding.file_count,"convertedModels":converted,"originalMapAndImportsUnchanged":true,"cacheBuilt":false,"gameplayVerified":false});
        fs::write(output.join("xbox-actor-proof.json"),serde_json::to_vec_pretty(&proof).unwrap()).unwrap();println!("{}",proof);
    }

}
