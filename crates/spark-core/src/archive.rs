//! Bounded classic ZIP preservation/import. Archived executables are never extracted or run.
use crate::{invalid, maps, Result, SparkError};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};
use zip::ZipArchive;

const MAX_ZIP: u64 = 1024 * 1024 * 1024;
const MAX_MEMBER: u64 = 768 * 1024 * 1024;
const MAX_SELECTED: u64 = 2 * 1024 * 1024 * 1024;
const MAX_CENTRAL: u64 = 8 * 1024 * 1024;
const MAX_ENTRIES: usize = 4096;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveEntry {
    pub name: String,
    pub size: u64,
    pub compressed: u64,
    pub classification: String,
    pub sha256: Option<String>,
    pub selected: bool,
    pub diagnostics: Vec<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveInventory {
    pub schema_version: u32,
    pub sha256: String,
    pub size: u64,
    pub entries: Vec<ArchiveEntry>,
    pub diagnostics: Vec<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveMap {
    pub path: PathBuf,
    pub entry_path: String,
    pub resource_directory: Option<PathBuf>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedArchive {
    #[serde(default, skip_serializing_if="Option::is_none")]
    pub campaign_title: Option<String>,
    pub sha256: String,
    pub original_path: PathBuf,
    pub preserved_path: PathBuf,
    pub root: PathBuf,
    pub inventory: ArchiveInventory,
    pub maps: Vec<ArchiveMap>,
}
#[derive(Debug)]
struct CheckedEntry {
    raw_name: Vec<u8>,
    size: u64,
    compressed: u64,
    local: u64,
    central: u64,
    method: u16,
    crc: u32,
}
fn zip_error(error: zip::result::ZipError) -> SparkError {
    SparkError::Invalid(format!("Invalid or unsupported ZIP: {error}"))
}
fn u16_at(bytes: &[u8], at: usize) -> u16 {
    u16::from_le_bytes(bytes[at..at + 2].try_into().unwrap())
}
fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap())
}
fn read_at(file: &mut File, offset: u64, size: usize, limit: u64) -> Result<Vec<u8>> {
    if offset
        .checked_add(size as u64)
        .is_none_or(|end| end > limit)
    {
        return invalid("ZIP structure points outside its allowed region");
    }
    let mut bytes = vec![0; size];
    file.seek(SeekFrom::Start(offset))?;
    file.read_exact(&mut bytes)?;
    Ok(bytes)
}
fn validate_extra(bytes: &[u8]) -> Result<()> {
    let mut at = 0;
    while at < bytes.len() {
        if at + 4 > bytes.len() {
            return invalid("Truncated ZIP extra field");
        }
        let kind = u16_at(bytes, at);
        let length = u16_at(bytes, at + 2) as usize;
        at += 4;
        if kind == 1 {
            return invalid("ZIP64 extra fields are unsupported");
        }
        if at + length > bytes.len() {
            return invalid("ZIP extra field exceeds its record");
        }
        at += length;
    }
    Ok(())
}
/// Validate EOCD and all central/local record bounds before ZipArchive allocates entries.
fn preflight(file: &mut File, tag_manifest: Option<&BTreeSet<String>>) -> Result<Vec<CheckedEntry>> {
    let size = file.metadata()?.len();
    if !(22..=MAX_ZIP).contains(&size) {
        return invalid("ZIP must be between 22 bytes and 1 GiB");
    }
    let tail_len = size.min(65557) as usize;
    let tail = read_at(file, size - tail_len as u64, tail_len, size)?;
    let end = (0..=tail.len() - 22)
        .rev()
        .find(|at| {
            tail[*at..*at + 4] == *b"PK\x05\x06"
                && *at + 22 + u16_at(&tail, *at + 20) as usize == tail.len()
        })
        .ok_or_else(|| {
            SparkError::Invalid(
                "Classic ZIP end record is missing or trailing bytes are present".into(),
            )
        })?;
    let eocd = size - tail_len as u64 + end as u64;
    let count = u16_at(&tail, end + 10) as usize;
    let central_size = u32_at(&tail, end + 12) as u64;
    let central_at = u32_at(&tail, end + 16) as u64;
    if u16_at(&tail, end + 4) != 0
        || u16_at(&tail, end + 6) != 0
        || u16_at(&tail, end + 8) as usize != count
    {
        return invalid("Multidisk ZIP archives are unsupported");
    }
    if count == 65535 || central_size == u32::MAX as u64 || central_at == u32::MAX as u64 {
        return invalid("ZIP64 archives are unsupported");
    }
    if central_size > MAX_CENTRAL {
        return invalid("ZIP exceeds 8 MiB of central-directory metadata");
    }
    if let Some(expected) = tag_manifest {
        if count != expected.len() || count == 0 || count > crate::tag_exchange::MAX_MCC_SCENARIO_FILES {
            return invalid("Tag ZIP entry count differs from the bounded scenario dependency list");
        }
    } else if count > MAX_ENTRIES {
        return invalid("ZIP exceeds 4096 entries or 8 MiB of central-directory metadata");
    }
    if central_at.checked_add(central_size) != Some(eocd) {
        return invalid("ZIP central directory does not end at the EOCD record");
    }
    let bytes = read_at(file, central_at, central_size as usize, eocd)?;
    let mut at = 0usize;
    let mut entries = Vec::new();
    let mut spans = Vec::new();
    for _ in 0..count {
        if at + 46 > bytes.len() || bytes[at..at + 4] != *b"PK\x01\x02" {
            return invalid("Malformed ZIP central-directory record");
        }
        let flags = u16_at(&bytes, at + 8);
        let method = u16_at(&bytes, at + 10);
        let crc = u32_at(&bytes, at + 16);
        let compressed = u32_at(&bytes, at + 20) as u64;
        let unpacked = u32_at(&bytes, at + 24) as u64;
        let name_len = u16_at(&bytes, at + 28) as usize;
        let extra_len = u16_at(&bytes, at + 30) as usize;
        let comment_len = u16_at(&bytes, at + 32) as usize;
        let local_at = u32_at(&bytes, at + 42) as u64;
        if flags & 0x41 != 0 {
            return invalid("Encrypted ZIP entries are unsupported");
        }
        if ![0, 8].contains(&method) {
            return invalid("Only stored and deflate ZIP members are supported");
        }
        if u16_at(&bytes, at + 34) != 0
            || compressed == u32::MAX as u64
            || unpacked > MAX_MEMBER
            || local_at == u32::MAX as u64
        {
            return invalid("ZIP64/multidisk or oversized ZIP member");
        }
        if name_len == 0
            || name_len > 1024
            || at + 46 + name_len + extra_len + comment_len > bytes.len()
        {
            return invalid("ZIP filename/extra/comment exceeds bounded record limits");
        }
        let mode = u32_at(&bytes, at + 38) >> 16;
        if mode & 0o170000 != 0 && ![0o100000, 0o040000].contains(&(mode & 0o170000)) {
            return invalid("ZIP links and non-regular filesystem objects are forbidden");
        }
        if u32_at(&bytes, at + 38) & 0x400 != 0 {
            return invalid("ZIP reparse-point attributes are forbidden");
        }
        let raw_name = bytes[at + 46..at + 46 + name_len].to_vec();
        validate_extra(&bytes[at + 46 + name_len..at + 46 + name_len + extra_len])?;
        let local = read_at(file, local_at, 30, central_at)?;
        if local[..4] != *b"PK\x03\x04" || u16_at(&local, 6) != flags || u16_at(&local, 8) != method
        {
            return invalid("ZIP local and central headers disagree");
        }
        let local_names = u16_at(&local, 26) as usize;
        let local_extras = u16_at(&local, 28) as usize;
        let local_variable = read_at(file, local_at + 30, local_names + local_extras, central_at)?;
        if local_variable[..local_names] != raw_name {
            return invalid("ZIP local and central filenames disagree");
        }
        validate_extra(&local_variable[local_names..])?;
        let local_crc = u32_at(&local, 14);
        let local_compressed = u32_at(&local, 18) as u64;
        let local_unpacked = u32_at(&local, 22) as u64;
        if flags & 8 == 0 {
            if (local_crc, local_compressed, local_unpacked) != (crc, compressed, unpacked) {
                return invalid("ZIP local and central sizes/CRC disagree");
            }
        } else if ![0, crc].contains(&local_crc)
            || ![0, compressed].contains(&local_compressed)
            || ![0, unpacked].contains(&local_unpacked)
        {
            return invalid("ZIP streaming local header conflicts with central metadata");
        }
        let data_at = local_at + 30 + (local_names + local_extras) as u64;
        let mut end_at = data_at
            .checked_add(compressed)
            .ok_or_else(|| SparkError::Invalid("ZIP data offset overflow".into()))?;
        if end_at > central_at {
            return invalid("ZIP member overlaps central directory");
        }
        if flags & 8 != 0 {
            let first = read_at(file, end_at, 4, central_at)?;
            let skip = if first == b"PK\x07\x08" { 4 } else { 0 };
            let descriptor = read_at(file, end_at + skip, 12, central_at)?;
            if (
                u32_at(&descriptor, 0),
                u32_at(&descriptor, 4) as u64,
                u32_at(&descriptor, 8) as u64,
            ) != (crc, compressed, unpacked)
            {
                return invalid("ZIP data descriptor conflicts with central metadata");
            }
            end_at += skip + 12;
        }
        spans.push((local_at, end_at));
        entries.push(CheckedEntry {
            raw_name,
            size: unpacked,
            compressed,
            local: local_at,
            central: central_at + at as u64,
            method,
            crc,
        });
        at += 46 + name_len + extra_len + comment_len;
    }
    if at != bytes.len() {
        return invalid("ZIP central-directory count/size mismatch");
    }
    spans.sort_unstable();
    if spans.first().is_some_and(|s| s.0 != 0) {
        return invalid("Self-extracting/prepended ZIP payloads are unsupported");
    }
    if spans.windows(2).any(|s| s[0].1 > s[1].0) {
        return invalid("ZIP members have overlapping local/data regions");
    }
    Ok(entries)
}
fn classify(name: &str, directory: bool) -> (&'static str, bool) {
    if directory {
        return ("directory", false);
    }
    let leaf = name.rsplit('/').next().unwrap_or(name).to_ascii_lowercase();
    if ["bitmaps.map", "sounds.map", "loc.map"].contains(&leaf.as_str()) {
        return ("resource", true);
    }
    let ext = leaf.rsplit('.').next().unwrap_or("");
    match ext {
        "map" => ("scenarioMap", true),
        "yelo" => ("extendedMap", true),
        "exe" | "dll" | "com" | "bat" | "cmd" | "ps1" | "sh" | "so" | "dylib" => {
            ("executableBlocked", false)
        }
        "zip" | "rar" | "7z" => ("nestedArchive", false),
        _ => ("notSelected", false),
    }
}
pub(crate) fn open_checked(path: &Path) -> Result<(ZipArchive<File>, ArchiveInventory)> {
    open_with_manifest(path, None)
}

/// Only used for readback of an Invader export. The caller supplies the
/// dependency set independently of the ZIP and checks every decompressed hash.
pub(crate) fn open_tag_export(path: &Path, expected: &BTreeSet<String>) -> Result<(ZipArchive<File>, ArchiveInventory)> {
    if !expected.iter().any(|name|name.ends_with(".scenario")) {
        return invalid("Extended tag ZIP readback requires a scenario dependency list");
    }
    open_with_manifest(path, Some(expected))
}

fn open_with_manifest(path: &Path, tag_manifest: Option<&BTreeSet<String>>) -> Result<(ZipArchive<File>, ArchiveInventory)> {
    crate::reject_links(path)?;
    if !fs::metadata(path)?.is_file() {
        return invalid("ZIP source must be a regular file");
    }
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    let checked = preflight(&mut file, tag_manifest)?;
    let archive = ZipArchive::new(file).map_err(zip_error)?;
    if archive.len() != checked.len() {
        return invalid("ZIP library entry count disagrees with bounded preflight");
    }
    let mut entries = Vec::new();
    let mut names = BTreeMap::new();
    let mut total = 0u64;
    for (index, expected) in checked.iter().enumerate() {
        let entry = archive.by_index_data(index).map_err(zip_error)?;
        if entry.name_raw() != expected.raw_name
            || entry.size() != expected.size
            || entry.compressed_size() != expected.compressed
            || entry.header_start() != expected.local
            || entry.central_header_start() != expected.central
            || entry.compression()
                != if expected.method == 0 {
                    zip::CompressionMethod::Stored
                } else {
                    zip::CompressionMethod::Deflated
                }
            || entry.crc32() != expected.crc
            || entry.encrypted()
        {
            return invalid("ZIP library metadata differs from validated central records");
        }
        let raw = entry.name().map_err(zip_error)?.replace('\\', "/");
        let directory = raw.ends_with('/');
        let name = raw.strip_suffix('/').unwrap_or(raw.as_str());
        let relative = crate::safe_relative(name)?;
        if relative.components().count() > 32 {
            return invalid("ZIP member path exceeds 32 components");
        }
        let key = name.to_lowercase();
        if tag_manifest.is_some_and(|expected| directory || !expected.contains(&name.to_ascii_lowercase())) {
            return invalid("Tag ZIP contains an unexpected dependency");
        }
        if names.insert(key.clone(), directory).is_some() {
            return invalid("ZIP duplicate or case-colliding member name");
        }
        let (classification, selected) = classify(name, directory);
        if directory && entry.size() != 0 {
            return invalid("ZIP directory has a data payload");
        }
        if selected {
            total = total
                .checked_add(entry.size())
                .ok_or_else(|| SparkError::Invalid("ZIP selected-size overflow".into()))?;
        }
        if total > MAX_SELECTED {
            return invalid("Selected ZIP maps/resources exceed 2 GiB");
        }
        entries.push(ArchiveEntry {
            name: name.into(),
            size: entry.size(),
            compressed: entry.compressed_size(),
            classification: classification.into(),
            sha256: None,
            selected,
            diagnostics: if classification == "executableBlocked" {
                vec!["Executable inventoried only; extraction and execution are prohibited.".into()]
            } else {
                vec![]
            },
        });
    }
    for name in names.keys() {
        let mut cursor = name.as_str();
        while let Some((parent, _)) = cursor.rsplit_once('/') {
            if names.get(parent) == Some(&false) {
                return invalid("ZIP file/directory path collision");
            }
            cursor = parent;
        }
    }
    // Rewind metadata parsing left the reader at arbitrary offsets; ZipArchive seeks for each read.
    let inventory = ArchiveInventory { schema_version: 1, sha256: maps::hash_file(path)?, size, entries,
        diagnostics: vec!["Classic ZIP inventory only; no entry was executed. Map validity is checked during selected extraction/import.".into()] };
    Ok((archive, inventory))
}
pub fn inventory(path: &Path) -> Result<ArchiveInventory> {
    Ok(open_checked(path)?.1)
}

pub const SHARED_MAP_CREDITS_LIMIT: usize = 4 * 1024 * 1024;

/// Read the publisher-supplied credits for this map from its preserved archive.
pub fn shared_map_credits(path: &Path, archive_sha256: &str, map_entry: &str, map_sha256: &str) -> Result<Option<String>> {
    use sha2::{Digest, Sha256};
    let (mut zip, inventory) = open_checked(path)?;
    if inventory.sha256 != archive_sha256 {
        return invalid("The preserved ZIP changed after import");
    }
    let parent = Path::new(map_entry).parent();
    let mut candidates = inventory.entries.iter().enumerate().filter_map(|(index, item)| {
        let name = Path::new(&item.name);
        if name.parent() != parent { return None; }
        let hash = name.file_name()?.to_str()?.strip_prefix("CREDITS-")?.strip_suffix(".txt")?;
        (hash.len() == 16 && hash.bytes().all(|byte| byte.is_ascii_hexdigit())).then_some((index, item, hash))
    });
    let Some((index, item, hash)) = candidates.next() else { return Ok(None); };
    if candidates.next().is_some() {
        return invalid("Several credit records share this map’s folder");
    }
    let max_credits = SHARED_MAP_CREDITS_LIMIT as u64;
    if item.size > max_credits {
        return invalid("Package credits exceed the supported size");
    }
    let mut text = String::new();
    zip.by_index(index).map_err(zip_error)?.take(max_credits + 1).read_to_string(&mut text)?;
    if text.len() as u64 != item.size || !crate::hex_bytes(Sha256::digest(text.as_bytes())).starts_with(hash) {
        return invalid("Package credits did not match their recorded checksum");
    }
    if text.lines().nth(1).and_then(|line| line.strip_prefix("Map SHA-256: ")) != Some(map_sha256) {
        return Ok(None);
    }
    Ok(Some(text))
}

pub(crate) struct StageGuard {
    stage:PathBuf,parent:PathBuf,id:String,active:bool,
    parent_identity:(u64,u64),directories:BTreeMap<PathBuf,(u64,u64)>,files:BTreeMap<PathBuf,((u64,u64),String)>,
}
/// Track only bytes actually written by this importer, including a partial
/// extraction. A failed ZIP must never authorize removal of another writer's
/// replacement, hardlink, unexpected file or directory.
struct RecordedWriter<'a>{file:&'a mut File,hash:sha2::Sha256}
impl Write for RecordedWriter<'_>{
    fn write(&mut self,bytes:&[u8])->std::io::Result<usize>{use sha2::Digest;let n=self.file.write(bytes)?;self.hash.update(&bytes[..n]);Ok(n)}
    fn flush(&mut self)->std::io::Result<()>{self.file.flush()}
}
impl StageGuard {
    pub(crate) fn new(parent:&Path,id:String)->Result<Self>{
        crate::reject_links(parent)?;
        let parent_identity=crate::storage::file_identity(parent).ok_or_else(||SparkError::Invalid("Archive parent ownership unavailable".into()))?;
        let stage=parent.join(format!(".stage-{id}"));fs::create_dir(&stage)?;
        let identity=crate::storage::file_identity(&stage).ok_or_else(||SparkError::Invalid("Archive stage ownership unavailable; retained".into()))?;
        let mut guard=Self{stage:stage.clone(),parent:parent.into(),id:id.clone(),active:true,parent_identity,directories:BTreeMap::from([(stage.clone(),identity)]),files:BTreeMap::new()};
        guard.copy(&mut std::io::Cursor::new(id.as_bytes()),&stage.join(".owner"))?;Ok(guard)
    }
    fn directory(&mut self,path:&Path)->Result<()> {
        if !path.starts_with(&self.stage){return invalid("Archive directory escaped its stage");}
        crate::reject_links(path)?;
        if let Some(identity)=self.directories.get(path){if crate::storage::file_identity(path)!=Some(*identity){return invalid("Archive directory was replaced; retained");}return Ok(());}
        self.directory(path.parent().ok_or_else(||SparkError::Invalid("Archive directory has no parent".into()))?)?;
        fs::create_dir(path)?;
        self.directories.insert(path.into(),crate::storage::file_identity(path).ok_or_else(||SparkError::Invalid("Archive directory ownership unavailable; retained".into()))?);Ok(())
    }
    pub(crate) fn copy(&mut self,input:&mut impl Read,path:&Path)->Result<u64>{
        use sha2::Digest;
        self.directory(path.parent().ok_or_else(||SparkError::Invalid("Archive output has no parent".into()))?)?;crate::reject_links(path)?;
        let mut file=OpenOptions::new().write(true).create_new(true).open(path)?;
        let identity=crate::storage::unique_file_identity(path).ok_or_else(||SparkError::Invalid("Archive output has aliased ownership; retained".into()))?;
        let mut output=RecordedWriter{file:&mut file,hash:sha2::Sha256::new()};let written=std::io::copy(input,&mut output);
        let hash=crate::hex_bytes(output.hash.finalize());self.files.insert(path.into(),(identity,hash));file.sync_all()?;
        Ok(written?)
    }
    fn owned_inventory(&self)->Result<(Vec<PathBuf>,Vec<PathBuf>)> {
        crate::reject_links(&self.stage)?;crate::reject_links(&self.parent)?;
        if crate::storage::file_identity(&self.parent)!=Some(self.parent_identity)||fs::read_to_string(self.stage.join(".owner"))?!=self.id{return invalid("Archive rollback ownership changed; retained");}
        let mut actual_files=BTreeSet::new();let mut actual_dirs=BTreeSet::new();let mut pending=vec![self.stage.clone()];
        while let Some(dir)=pending.pop(){
            if actual_dirs.len()>MAX_ENTRIES*16{return invalid("Archive rollback directory bound exceeded; retained");}
            if self.directories.get(&dir).copied()!=crate::storage::file_identity(&dir){return invalid("Archive stage directory was replaced; retained");}
            actual_dirs.insert(dir.clone());
            for entry in fs::read_dir(&dir)? {let path=entry?.path();crate::reject_links(&path)?;let meta=fs::symlink_metadata(&path)?;
                if meta.is_dir(){pending.push(path);}else if meta.is_file(){
                    let Some((identity,hash))=self.files.get(&path) else{return invalid("Unknown archive-stage file retained");};
                    if crate::storage::unique_file_identity(&path)!=Some(*identity)||maps::hash_file(&path)?!=*hash{return invalid("Archive-stage file changed or has aliases; retained");}actual_files.insert(path);
                }else{return invalid("Unknown archive-stage entry retained");}
            }
        }
        if actual_files.len()!=self.files.len()||actual_dirs.len()!=self.directories.len(){return invalid("Archive stage inventory changed; retained");}
        Ok((actual_files.into_iter().collect(),actual_dirs.into_iter().collect()))
    }
    pub(crate) fn path(&self)->&Path{&self.stage}
    pub(crate) fn publish_payload_new(mut self,destination:&Path)->Result<()> {
        crate::reject_links(destination)?;
        if destination.parent()!=Some(self.parent.as_path())||destination.exists(){return invalid("Archive destination is occupied or outside its owned parent");}
        self.owned_inventory()?;
        // Windows rename does not replace an existing directory. Other native
        // install publishers require independent platform acceptance.
        #[cfg(not(windows))] return invalid("Native pack publication has only been verified on Windows");
        #[cfg(windows)] {
            fs::rename(self.stage.join("payload"),destination)?;self.active=false;
            // Until this atomic rename, a native loader sees no root mod.toml
            // in the owned staging folder, even after an interrupted install.
            let owner=self.stage.join(".owner");
            if self.files.get(&owner).is_some_and(|(id,hash)|crate::storage::unique_file_identity(&owner)==Some(*id)&&maps::hash_file(&owner).ok().as_ref()==Some(hash)){
                let _=fs::remove_file(owner);let _=fs::remove_dir(&self.stage);
            }Ok(())
        }
    }
    fn rollback(&self)->Result<()> {
        let (mut files,mut dirs)=self.owned_inventory()?;files.sort_by_key(|p|p.file_name().is_some_and(|n|n==".owner"));
        for path in files {
            let (identity,hash)=&self.files[&path];crate::reject_links(&path)?;
            if crate::storage::unique_file_identity(&path)!=Some(*identity)||maps::hash_file(&path)?!=*hash{return invalid("Archive file changed before rollback; retained");}
            #[cfg(windows)]{let mut permissions=fs::metadata(&path)?.permissions();if permissions.readonly(){#[allow(clippy::permissions_set_readonly_false)]permissions.set_readonly(false);fs::set_permissions(&path,permissions)?;}}
            fs::remove_file(path)?;
        }
        dirs.sort_by_key(|dir|std::cmp::Reverse(dir.components().count()));
        for dir in dirs{if self.directories.get(&dir).copied()!=crate::storage::file_identity(&dir){return invalid("Archive directory changed before rollback; retained");}fs::remove_dir(dir)?;}Ok(())
    }
}
impl Drop for StageGuard {
    fn drop(&mut self){if self.active{if let Err(error)=self.rollback(){eprintln!("Unpublished archive stage retained at {}: {error}",self.stage.display());}}}
}
pub fn import_archive(path: &Path, library_root: &Path) -> Result<ImportedArchive> {
    let original_inventory = inventory(path)?;
    crate::reject_links(library_root)?;
    if !library_root.is_dir() {
        return invalid("Library root must exist before ZIP import");
    }
    let parent = library_root.join("archives");
    crate::reject_links(&parent)?;
    fs::create_dir_all(&parent)?;
    let parent = fs::canonicalize(parent)?;
    let id = uuid::Uuid::new_v4().to_string();
    let stage = parent.join(format!(".stage-{id}"));
    let final_root = parent.join(&id);
    let mut guard=StageGuard::new(&parent,id)?;
    let preserved=stage.join("original.zip");
    let copied=guard.copy(&mut File::open(path)?.take(MAX_ZIP+1),&preserved)?;
    if copied > MAX_ZIP {
        return invalid("Source ZIP grew beyond the size limit during preservation");
    }
    let (mut archive, mut inventory) = open_checked(&preserved)?;
    if inventory.sha256 != original_inventory.sha256 {
        return invalid("Source ZIP changed during preservation; import stopped");
    }
    let content = stage.join("content");
    guard.directory(&content)?;
    let mut candidates = Vec::new();
    let mut resource_dirs = BTreeSet::new();
    for index in 0..inventory.entries.len() {
        if !inventory.entries[index].selected {
            continue;
        }
        let item = &mut inventory.entries[index];
        let relative = crate::safe_relative(&item.name)?;
        let target = content.join(&relative);
        let entry=archive.by_index(index).map_err(zip_error)?;
        let written=guard.copy(&mut entry.take(item.size+1),&target)?;
        if written != item.size {
            return invalid("ZIP member decompressed size does not match declared size");
        }
        item.sha256 = Some(maps::hash_file(&target)?);
        if item.classification == "resource" {
            resource_dirs.insert(relative.parent().unwrap_or(Path::new("")).to_path_buf());
            continue;
        }
        if item.size < 2048 {
            item.diagnostics.push("Malformed scenario: smaller than the Halo header; preserved but not imported as a map.".into());
            continue;
        }
        let mut header = [0u8; 2048];
        File::open(&target)?.read_exact(&mut header)?;
        match maps::parse_header(&header, item.size) {
            Ok(_) => candidates.push((relative, item.name.clone())),
            Err(error) => item.diagnostics.push(format!(
                "Map header rejected; preserved but not imported as a scenario: {error}"
            )),
        }
    }
    let campaign_title = read_campaign_index(&mut archive, &inventory, &candidates, &content)?;
    drop(archive);
    let maps = candidates
        .into_iter()
        .map(|(relative, entry_path)| {
            let mut ancestor = relative.parent();
            let mut resources = None;
            while let Some(folder) = ancestor {
                if resource_dirs.contains(folder) {
                    resources = Some(final_root.join("content").join(folder));
                    break;
                }
                ancestor = folder.parent();
            }
            ArchiveMap {
                path: final_root.join("content").join(relative),
                entry_path,
                resource_directory: resources,
            }
        })
        .collect::<Vec<_>>();
    if maps.is_empty() {
        inventory.diagnostics.push("No scenario with a supported Halo header was found; archive is preserved without importing a map.".into());
    }
    let result = ImportedArchive {
        campaign_title,
        sha256: inventory.sha256.clone(),
        original_path: fs::canonicalize(path)?,
        preserved_path: final_root.join("original.zip"),
        root: final_root.clone(),
        inventory,
        maps,
    };
    let receipt = serde_json::to_vec_pretty(&result)?;
    guard.copy(&mut std::io::Cursor::new(&receipt),&stage.join("receipt.json"))?;
    guard.owned_inventory()?;
    let mut permissions = fs::metadata(&preserved)?.permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&preserved, permissions)?;
    guard.owned_inventory()?;
    fs::rename(&stage, &final_root)?;
    guard.active = false;
    Ok(result)
}

#[cfg(test)]mod ownership_tests {
    use super::*;
    #[test]fn changed_replaced_linked_or_unknown_archive_outputs_are_retained(){
        for condition in ["changed","replaced","hardlink","unknown"] {
            let temp=tempfile::tempdir().unwrap();let mut guard=StageGuard::new(temp.path(),uuid::Uuid::new_v4().to_string()).unwrap();let file=guard.stage.join("content/map.map");
            guard.copy(&mut std::io::Cursor::new(b"owned partial output"),&file).unwrap();
            match condition {
                "changed"=>fs::write(&file,b"foreign edit").unwrap(),
                "replaced"=>{let other=temp.path().join("other");fs::write(&other,b"owned partial output").unwrap();fs::rename(other,&file).unwrap();},
                "hardlink"=>fs::hard_link(&file,temp.path().join("protected-alias")).unwrap(),
                _=>fs::write(guard.stage.join("unknown-source"),b"unique").unwrap(),
            }
            assert!(guard.rollback().is_err());assert!(file.exists());guard.active=false;
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CampaignIndex {
    schema_version: u32,
    title: String,
    chapters: Vec<CampaignChapter>,
}

#[derive(Serialize, Deserialize)]
struct CampaignChapter {
    entry: String,
    sha256: String,
}

const CAMPAIGN_INDEX: &str = "SparkCampaign.json";

fn read_campaign_index(
    archive: &mut ZipArchive<File>, inventory: &ArchiveInventory,
    candidates: &[(PathBuf, String)], content: &Path,
) -> Result<Option<String>> {
    let Some((index, item)) = inventory.entries.iter().enumerate().find(|(_, e)| e.name == CAMPAIGN_INDEX)
        else { return Ok(None) };
    if item.size > 65536 { return invalid("Campaign index is too large"); }
    let mut bytes = Vec::new();
    archive.by_index(index).map_err(zip_error)?.take(item.size + 1).read_to_end(&mut bytes)?;
    let plan: CampaignIndex = serde_json::from_slice(&bytes)?;
    if plan.schema_version != 1 || plan.chapters.len() != candidates.len() {
        return invalid("Campaign chapter list is incomplete or uses an unsupported format");
    }
    let mut chapters = Vec::new();
    for (chapter, (path, entry)) in plan.chapters.iter().zip(candidates) {
        let Some(member) = inventory.entries.iter().find(|m| m.name == *entry) else {
            return invalid("A campaign map is missing");
        };
        if chapter.entry != *entry || member.sha256.as_ref() != Some(&chapter.sha256) {
            return invalid("Campaign order or map content changed. Request the original campaign ZIP.");
        }
        let source = content.join(path);
        let header = maps::inspect_header(&source)?;
        if header.version != 13 || header.scenario_type != 0 || header.extended {
            return invalid("Campaign ZIP requires standard MCC Halo 1 campaign maps");
        }
        chapters.push((header.name, source, chapter.sha256.clone()));
    }
    crate::runtime_content::campaign_folder(&plan.title, &chapters)?;
    Ok(Some(plan.title))
}

/// Preserve per-map credit scopes and stream the original maps directly into
/// the same checked, no-overwrite archive writer used for single-map exports.
pub fn write_campaign_zip(
    store: &crate::storage::Store, directory: &Path, title: &str,
    chapters: &[(String, PathBuf, String)], credits: &[Option<String>],
) -> Result<PathBuf> {
    use sha2::{Digest, Sha256};
    let folder = crate::runtime_content::campaign_folder(title, chapters)?;
    if credits.len() != chapters.len() { return invalid("Missing chapter credit records"); }
    let mut plan = CampaignIndex { schema_version: 1, title: title.trim().into(), chapters: Vec::new() };
    let mut stage = StageGuard::new(directory, uuid::Uuid::new_v4().to_string())?;
    let mut files = Vec::new();
    let mut total = 0u64;
    for (index, (name, source, hash)) in chapters.iter().enumerate() {
        crate::reject_links(source)?;
        let header = maps::inspect_header(source)?;
        let len = fs::metadata(source)?.len();
        if header.name != *name || header.version != 13 || header.scenario_type != 0 || header.extended || len > MAX_MEMBER {
            return invalid(format!("{name} is not a supported MCC campaign chapter"));
        }
        let entry = format!("{index:02}/{name}.map");
        total += len;
        files.push((entry.clone(), source.clone(), hash.clone()));
        plan.chapters.push(CampaignChapter { entry, sha256: hash.clone() });
        if let Some(text) = &credits[index] {
            if text.len() > SHARED_MAP_CREDITS_LIMIT || text.lines().nth(1).and_then(|l|l.strip_prefix("Map SHA-256: ")) != Some(hash.as_str()) {
                return invalid("Chapter credits do not match the selected map");
            }
            let digest = crate::hex_bytes(Sha256::digest(text.as_bytes()));
            let path = stage.path().join(format!("{index}.txt"));
            stage.copy(&mut text.as_bytes(), &path)?;
            files.push((format!("{index:02}/CREDITS-{}.txt", &digest[..16]), path, digest));
            total += text.len() as u64;
        }
    }
    let bytes = serde_json::to_vec_pretty(&plan)?;
    let path = stage.path().join(CAMPAIGN_INDEX);
    stage.copy(&mut bytes.as_slice(), &path)?;
    total += bytes.len() as u64;
    files.push((CAMPAIGN_INDEX.into(), path, crate::hex_bytes(Sha256::digest(&bytes))));
    if total + 65536 > MAX_ZIP {
        return invalid("Campaign exceeds the 1 GiB ZIP limit. Share the chapters separately.");
    }
    let inputs = files.iter().map(|(n,p,h)|(n.as_str(),p.as_path(),h.clone())).collect();
    write_checked_zip(store, directory, &folder, inputs, total)
}

/** Package one verified export for use by the existing ZIP importer. */
pub fn write_share_zip(store: &crate::storage::Store, export: &crate::build::MapExport, credits: &Path, mode: &Path) -> Result<PathBuf> {
    let directory = export.output.parent().ok_or_else(|| SparkError::Invalid("Map export has no folder".into()))?;
    let name = export.output.file_stem().and_then(|name| name.to_str()).ok_or_else(||
        SparkError::Invalid("Map export has no native filename".into()))?;
    let mut inputs = Vec::new();
    for path in [export.output.as_path(), credits, mode] {
        crate::reject_links(path)?;
        let filename = path.file_name().and_then(|value| value.to_str()).ok_or_else(||
            SparkError::Invalid("Share member has no filename".into()))?;
        crate::safe_relative(filename)?;
        if path.parent() != Some(directory) || !fs::metadata(path)?.is_file() {
            return invalid("Share members must be regular files from the same export");
        }
        let size = fs::metadata(path)?.len();
        if size > MAX_MEMBER || (path != export.output && size > 2 * 1024 * 1024) {
            return invalid("Share member exceeds its size limit");
        }
        inputs.push((filename, path, maps::hash_file(path)?));
    }
    if inputs[0].2 != export.sha256 || fs::metadata(&export.output)?.len() != export.bytes {
        return invalid("The validated map changed before packaging");
    }
    write_checked_zip(store, directory, name, inputs, export.bytes)
}

/// Stream verified source members into an already owned, newly created file.
pub(crate) fn write_source_members<'a>(
    output: &mut File,
    inputs: impl IntoIterator<Item=(&'a str, &'a Path, &'a str)>,
    cancelled: impl Fn() -> bool,
) -> Result<()> {
    let mut zip = zip::ZipWriter::new(output);
    for (filename, path, hash) in inputs {
        if cancelled() { return invalid("ZIP export cancelled"); }
        crate::reject_links(path)?;
        zip.start_file(filename, zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored)).map_err(zip_error)?;
        let length = fs::metadata(path)?.len();
        if std::io::copy(&mut File::open(path)?.take(length), &mut zip)? != length || maps::hash_file(path)? != hash {
            return invalid("A share member changed while packaging");
        }
    }
    zip.finish().map_err(zip_error)?;
    Ok(())
}

fn write_checked_zip(
    store: &crate::storage::Store, directory: &Path, name: &str,
    inputs: Vec<(&str, &Path, String)>, bytes: u64,
) -> Result<PathBuf> {
    use sha2::{Digest, Sha256};
    let key = crate::hex_bytes(Sha256::digest(serde_json::to_vec(&inputs.iter().map(|(name, _, sha)| (*name, sha)).collect::<Vec<_>>())?));
    let target = directory.join(format!("{name}-share-{}.zip", &key[..24]));
    if target.try_exists()? {
        verify_share_members(&target, &inputs)?;
        return Ok(target);
    }
    let mut stage = StageGuard::new(directory, uuid::Uuid::new_v4().to_string())?;
    let estimated = bytes.saturating_add(8 * 1024 * 1024);
    let output = stage.path().join("payload.zip");
    let lease = store.reserve(&target, Some(inputs[0].1), estimated, crate::storage::Category::Staging,
        "Share verified maps and credits")?;
    let mut file = OpenOptions::new().write(true).create_new(true).open(&output)?;
    let identity = crate::storage::unique_file_identity(&output).ok_or_else(||
        SparkError::Invalid("Share ZIP staging file ownership unavailable".into()))?;
    let written = write_source_members(&mut file,
        inputs.iter().map(|(name,path,hash)| (*name,*path,hash.as_str())), || false);
    file.sync_all()?;
    drop(file);
    if crate::storage::unique_file_identity(&output) != Some(identity) {
        return invalid("Share ZIP staging file was replaced");
    }
    stage.files.insert(output.clone(), (identity, maps::hash_file(&output)?));
    written?;
    verify_share_members(&output, &inputs)?;
    stage.owned_inventory()?;
    if let Err(problem) = fs::hard_link(&output, &target) {
        if problem.kind() != std::io::ErrorKind::AlreadyExists { return Err(problem.into()); }
        verify_share_members(&target, &inputs)?;
        return Ok(target);
    }
    fs::remove_file(&output)?;
    stage.files.remove(&output);
    lease.finish(true, Some(inputs[0].2.clone()))?;
    Ok(target)
}

fn verify_share_members(output: &Path, inputs: &[(&str, &Path, String)]) -> Result<()> {
    use sha2::{Digest, Sha256};
    let (mut zip, inventory) = open_checked(output)?;
    if inventory.entries.len() != inputs.len() { return invalid("Share ZIP inventory differs from the reviewed export"); }
    for (filename, _, expected) in inputs {
        let mut entry = zip.by_name(*filename).map_err(zip_error)?;
        let mut hash = Sha256::new();
        let mut buf = [0u8; 65536];
        loop {
            let size = entry.read(&mut buf)?;
            if size == 0 { break; }
            hash.update(&buf[..size]);
        }
        if crate::hex_bytes(hash.finalize()) != *expected {
            return invalid("Share ZIP member failed native readback");
        }
    }
    drop(zip);
    Ok(())
}
