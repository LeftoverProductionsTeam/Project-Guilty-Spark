//! Opt-in, source-only extraction of a selected Halo 1 tag and dependencies.
//! Uses separately installed Invader; no cache edits, stock-tag overwrites or implicit imports.
use crate::{build::{self,JobEvent,Runner,Toolchain},invalid,maps::{self,MapInspection},project::{self,Project},reject_links,safe_relative,Result,SparkError};
use serde::{Deserialize,Serialize};
use std::{fs,path::{Path,PathBuf},sync::{Arc,atomic::AtomicBool}};

pub(crate) const MAX_FILES: usize = 4096;
pub(crate) const MAX_MCC_SCENARIO_FILES: usize = 16_384;
const MAX_ASSET_RECEIPT_BYTES: u64 = 2 * 1024 * 1024;
const MAX_MCC_SCENARIO_RECEIPT_BYTES: u64 = 4 * 1024 * 1024;
const MAX_TAG_BYTES: u64 = 64*1024*1024;
const MAX_TOTAL: u64 = 512*1024*1024;
#[derive(Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
struct ExtractInputs{schema_version:u32,#[serde(default)]legacy_input_sha256:Option<String>,tools:std::collections::BTreeMap<String,String>,resources:std::collections::BTreeMap<String,String>,resource_directory:PathBuf,#[serde(default,skip_serializing_if="Option::is_none")]audio_bank:Option<crate::mcc_audio::Binding>}
fn reusable_extraction(root:&Path,source:&project::Source,project_id:&str,query:&str,inputs:&ExtractInputs)->Result<Option<TagExtractReceipt>>{
    let out=root.join("tag-exchanges");if !out.is_dir(){return Ok(None);}let mut checked=0;
    for entry in fs::read_dir(out)?{
        let p=entry?.path();let Some(id)=p.file_name().and_then(|p|p.to_str())else{continue};if uuid::Uuid::parse_str(id).is_err(){continue;}
        checked+=1;if checked>512{return invalid("More than 512 extraction jobs; review storage before creating another");}
        let attempt=(||->Result<TagExtractReceipt>{
            let receipt=load_receipt(root,id)?;
            if receipt.source_project_id!=project_id||receipt.source_sha256!=source.sha256||receipt.source_version!=source.cache_version||receipt.requested_tag!=query{return invalid("Different extraction revision");}
            if receipt.input_compatibility.as_ref().map(|report|report.input_sha256.as_str())!=inputs.legacy_input_sha256.as_deref(){return invalid("Extraction input normalization changed");}
            let contract=p.join("extraction-inputs.json");reject_links(&contract)?;if fs::metadata(&contract)?.len()>65536{return invalid("Extraction contract too large");}
            let old:ExtractInputs=serde_json::from_slice(&fs::read(contract)?)?;
            if old.schema_version!=inputs.schema_version||old.legacy_input_sha256!=inputs.legacy_input_sha256||old.tools!=inputs.tools||old.resources!=inputs.resources||old.audio_bank!=inputs.audio_bank||fs::canonicalize(old.resource_directory)?!=fs::canonicalize(&inputs.resource_directory)?{return invalid("Extraction dependencies changed");}
            if let Some(bank)=&inputs.audio_bank { crate::mcc_audio::Bank::open(bank)?.verify()?; }
            let (files,total)=receipt.inventory(&receipt.tag_root)?;if files!=receipt.files||total!=receipt.total_bytes{return invalid("Extracted tags changed");}Ok(receipt)
        })();
        if let Ok(mut receipt)=attempt{receipt.notice.push_str(" Reused exact source/tool/resource identities after fresh extracted-file hash checks; no duplicate extraction was created.");return Ok(Some(receipt));}
    }Ok(None)
}
#[derive(Clone,Debug,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct ExtractedFile { pub path: String, pub bytes: u64, pub sha256: String }
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct TagExtractReceipt {
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub input_compatibility:Option<crate::legacy::ExtractionInputReport>,
    pub status:String,
    pub job_id:String,
    pub source_sha256:String,
    pub source_project_id:String,
    pub source_engine:String,
    pub source_version:u32,
    pub requested_tag:String,
    pub tag_root:PathBuf,
    pub receipt_path:PathBuf,
    pub files:Vec<ExtractedFile>,
    pub total_bytes:u64,
    pub notice:String,
}
impl TagExtractReceipt {
    pub(crate) fn inventory(&self, root: &Path) -> Result<(Vec<ExtractedFile>, u64)> {
        inventory_with_limit(root, extraction_file_limit(self.source_version, &self.requested_tag))
    }
}
const TAG_EXTENSIONS: &[(&str,&str)] = &[
        ("scnr","scenario"),("sbsp","scenario_structure_bsp"),
        ("weap","weapon"),("proj","projectile"),("bipd","biped"),
        ("scen","scenery"),("vehi","vehicle"),("eqip","equipment"),("garb","garbage"),
        ("itmc","item_collection"),("bitm","bitmap"),
        ("senv","shader_environment"),("soso","shader_model"),
        ("schi","shader_transparent_chicago"),("scex","shader_transparent_chicago_extended"),
        ("sky ","sky"),("actr","actor"),("actv","actor_variant"),
        ("mod2","gbxmodel"),("mode","model"),("antr","model_animations"),
        ("snd!","sound"),("lsnd","sound_looping"),
        ("effe","effect"),("jpt!","damage_effect"),
        ("mach","device_machine"),("ctrl","device_control"),
        ("lifi","device_light_fixture"),("matg","globals"),
        ("trak","camera_track"),("coll","model_collision_geometry"),
        ("DeLa","ui_widget_definition"),("Soul","ui_widget_collection"),
        ("tagc","tag_collection"),("ustr","unicode_string_list"),("str#","string_list"),
        ("font","font"),("hmt ","hud_message_text"),("hud#","hud_number"),
        ("hudg","hud_globals"),("wphi","weapon_hud_interface"),
        ("unhi","unit_hud_interface"),("grhi","grenade_hud_interface"),
        ("vcky","virtual_keyboard"),("mply","multiplayer_scenario_description"),
        ("sotr","shader_transparent_generic"),
        ("spla","shader_transparent_plasma"),("swat","shader_transparent_water"),
        ("sgla","shader_transparent_glass"),("smet","shader_transparent_meter"),
        ("fog ","fog"),("ssce","sound_scenery"),("snde","sound_environment"),
        ("ligh","light"),("lens","lens_flare"),("deca","decal"),
        ("mgs2","light_volume"),("colo","color_table"),
        ("devc","input_device_defaults"),("metr","meter"),
        ("phys","physics"),("pphy","point_physics"),("part","particle"),
        ("pctl","particle_system"),("rain","weather_particle_system"),
        ("wind","wind"),("cont","contrail"),("flag","flag"),("elec","lightning"),
        ("ant!","antenna"),("glw!","glow"),("cdmg","continuous_damage_effect"),
        ("udlg","dialogue"),("foot","material_effects"),("boom","spheroid"),
        ("dobc","detail_object_collection"),("plac","placeholder"),
];
pub fn reference_class(path:&str)->Option<&'static str>{
    let (_,extension)=path.rsplit_once('.')?;
    TAG_EXTENSIONS.iter().find(|(_,ext)|ext.eq_ignore_ascii_case(extension)).map(|(class,_)|*class)
}

pub fn extension(class:&str)->Result<&'static str>{
    match TAG_EXTENSIONS.iter().find(|(id,_)| *id == class) {
        Some((_,ext)) => Ok(*ext),
        None => invalid(format!("Invader tag class {class:?} needs a verified extension mapping before extraction"))
    }
}

// Browse names only. Never issue a transfer receipt or trust source data
// based on a filename. The existing importer still validates actual bytes.
#[derive(serde::Serialize,Default)]
pub struct KitListing {
    pub tags: Vec<(&'static str, String)>,
    pub skipped: usize,
    pub truncated: bool,
}
pub fn list_kit_tags(root:&Path) -> Result<KitListing> {
    crate::reject_links(root)?;
    if root.parent().is_none() || !root.is_dir() {
        return invalid("Select the editing kit tags folder in Settings");
    }
    let mut result = KitListing::default();
    let mut pending = vec![root.to_path_buf()];
    let mut remaining = 100_000;
    'folders: while let Some(folder) = pending.pop() {
        if crate::reject_links(&folder).is_err() {result.skipped+=1;continue;}
        let entries = match std::fs::read_dir(&folder) {
            Ok(entries)=>entries,
            Err(e) if folder == root => return Err(e.into()),
            Err(_) => {result.skipped+=1;continue;}
        };
        for entry in entries {
            if remaining==0 {result.truncated=true;break 'folders;}
            remaining-=1;
            let Ok(entry)=entry else {result.skipped+=1;continue};
            let Ok(ty)=entry.file_type() else {result.skipped+=1;continue};
            let path=entry.path();
            if ty.is_dir() {pending.push(path);continue;}
            if !ty.is_file() {result.skipped+=1;continue;}
            let Some(ext)=path.extension().and_then(|v|v.to_str()) else {continue};
            let Some(&(class,_))=TAG_EXTENSIONS.iter().find(|(_,v)|ext.eq_ignore_ascii_case(v)) else {continue};
            let Some(name)=path.strip_prefix(root).ok().and_then(|p|p.to_str()) else {result.skipped+=1;continue};
            result.tags.push((class,name.replace('\\',"/")));
        }
    }
    result.tags.sort_unstable_by(|a,b|a.1.cmp(&b.1));
    Ok(result)
}

#[test]
fn kit_listing_uses_native_extensions_and_relative_paths(){
    let dir=tempfile::tempdir().unwrap();
    std::fs::create_dir(dir.path().join("sky")).unwrap();
    for name in ["sky/day.SKY","secret.txt","day.weapon.bak","grass.bitmap"]{
        std::fs::write(dir.path().join(name),[]).unwrap();
    }
    let list=list_kit_tags(dir.path()).unwrap();
    assert_eq!(list.tags,vec![("bitm","grass.bitmap".into()),("sky ","sky/day.SKY".into())]);
    assert!(!list.truncated);
}

fn extraction_file_limit(source_version: u32, requested_tag: &str) -> usize {
    // Whole MCC scenarios can carry many more small tags. Keep the ordinary
    // asset limit and the same byte, path, and receipt checks for both.
    if source_version == 13 && requested_tag.ends_with(".scenario") {
        MAX_MCC_SCENARIO_FILES
    } else {
        MAX_FILES
    }
}
fn extraction_receipt_byte_limit(source_version: u32, requested_tag: &str) -> u64 {
    if extraction_file_limit(source_version, requested_tag) == MAX_MCC_SCENARIO_FILES {
        MAX_MCC_SCENARIO_RECEIPT_BYTES
    } else {
        MAX_ASSET_RECEIPT_BYTES
    }
}
fn tag_query(path:&str,class:&str)->Result<(String,PathBuf)>{
    let ext=extension(class)?;
    let tag_path=safe_relative(path)?;
    let path=tag_path.to_string_lossy().replace('/',"\\").to_ascii_lowercase();
    let query=format!("{path}.{ext}");
    let expected=safe_relative(&query)?;
    Ok((query,expected))
}
// Recursive Invader output can omit an embedded dependency that is present
// in the same cache. Retry only an unambiguous native path and tag class.
fn exact_dependency_query(inspection: &MapInspection, missing: &str) -> Result<String> {
    let (path, extension_name) = missing.rsplit_once('.')
        .ok_or_else(|| SparkError::Invalid(format!("Missing native asset dependency: {missing}")))?;
    let mut matches = inspection.tags.iter().filter(|tag| {
        tag.path.replace('\\', "/").eq_ignore_ascii_case(path)
            && extension(&tag.class).is_ok_and(|value| value == extension_name)
    });
    let tag = matches.next().filter(|_| matches.next().is_none())
        .ok_or_else(|| SparkError::Invalid(format!("Missing or ambiguous native asset dependency: {missing}")))?;
    Ok(tag_query(&tag.path, &tag.class)?.0)
}

pub(crate) fn inventory(root:&Path)->Result<(Vec<ExtractedFile>,u64)> {
    inventory_with_limit(root, MAX_FILES)
}
fn inventory_with_limit(root:&Path, max_files:usize)->Result<(Vec<ExtractedFile>,u64)> {
    let mut files=vec![];
    let mut total=0u64;
    let mut directories=vec![root.to_path_buf()];
    let mut visited_dirs=0usize;
    while let Some(folder)=directories.pop(){
        visited_dirs+=1;
        if visited_dirs>max_files{return invalid(format!("Tag extraction exceeds {max_files} source directories"));}
        reject_links(&folder)?;
        for entry in fs::read_dir(&folder)? {
            let entry=entry?;let path=entry.path();
            reject_links(&path)?;
            let metadata=entry.metadata()?;
            if metadata.is_dir(){
                if directories.len()+files.len()>=max_files{return invalid("Tag extraction exceeds directory/file limit");}
                directories.push(path);continue;
            }
            if !metadata.is_file(){return invalid("Extraction produced an unsupported file type");}
            if metadata.len()>MAX_TAG_BYTES{return invalid("Extracted tag exceeds 64 MiB per-file limit");}
            total=total.checked_add(metadata.len()).ok_or_else(||SparkError::Invalid("Extracted tag byte count overflow".into()))?;
            if total>MAX_TOTAL || files.len()>=max_files{return invalid(format!("Extraction exceeds {max_files} files or 512 MiB"));}
            let relative=path.strip_prefix(root).map_err(|_|SparkError::Invalid("Extraction escaped its managed tags folder".into()))?;
            let name=relative.to_string_lossy().replace('\\',"/");
            safe_relative(&name)?;
            files.push(ExtractedFile {path:name,bytes:metadata.len(),sha256:maps::hash_file(&path)?});
        }
    }
    files.sort_by(|a,b|a.path.cmp(&b.path));
    Ok((files,total))
}
pub(crate) fn verify_source_snapshot(source:&project::Source,resources:Option<&Path>)->Result<()> {
    reject_links(&source.preserved_path)?;
    if maps::hash_file(&source.preserved_path)?!=source.sha256{return invalid("Preserved source cache changed during tag exchange");}
    if let Some(resources)=resources {
        for(name,expected)in &source.resource_sha256 {
            if !["bitmaps.map","sounds.map","loc.map"].contains(&name.as_str())||maps::hash_file(&resources.join(name))?!=*expected{return invalid("Source resource changed during tag exchange");}
        }
    }
    Ok(())
}
// Invader's recursive cache extractor invokes its cache compiler with empty
// build parameters. Valid actor and vehicle particle dependencies can fail that path.
// Direct extraction plus the existing native dependency reader avoids that
// compiler path; it does not ignore extraction errors or missing references.
fn direct_asset_closure(query:&str,output:&str,files:&[ExtractedFile])->Result<std::collections::BTreeSet<String>> {
    checked_asset_closure(query,output,files,2048)
}
pub(crate) fn checked_asset_closure(query:&str,output:&str,files:&[ExtractedFile],limit:usize)->Result<std::collections::BTreeSet<String>> {
    archive_closure(query,output,files,limit).map(|(paths,_)|paths)
}

fn archive_closure(query:&str,output:&str,files:&[ExtractedFile],limit:usize)->Result<(std::collections::BTreeSet<String>,bool)> {
    let root=query.replace('\\',"/");
    let mut wanted=std::collections::BTreeSet::from([root.clone()]);
    let mut cyclic=false;
    for row in crate::native_operations::dependency_lines(output)? {
        if row.reported_broken{return invalid(format!("Native asset dependency is broken: {}",row.path));}
        if row.path==root {cyclic=true;} else {wanted.insert(row.path);}
    }
    if wanted.len()>limit{return invalid(format!("Native asset closure exceeds {limit} checked tags"));}
    let available:std::collections::BTreeSet<_>=files.iter().map(|file|file.path.as_str()).collect();
    if let Some(missing)=wanted.iter().find(|path|!available.contains(path.as_str())){return invalid(format!("Direct extraction is missing an asset dependency: {missing}"));}
    Ok((wanted,cyclic))
}

fn retain_asset_closure(tags: &Path, files: &[ExtractedFile], wanted: &std::collections::BTreeSet<String>) -> Result<()> {
    for file in files.iter().filter(|file| !wanted.contains(&file.path)) {
        let path = tags.join(safe_relative(&file.path)?);
        reject_links(&path)?;
        fs::remove_file(path)?;
    }
    Ok(())
}
/// The owner must click an explicit extraction button. Only a *new*, managed tags directory is written.
/// No automatic overwrite, injection, modification of game folders or map conversion is supported.
/// Classes whose native recursive extraction can be checked against one scoped dependency tree.
pub fn supports_mcc_asset_audio_recovery(cache_version: u32, class: &str) -> bool {
    cache_version == 13 && matches!(class, "mach" | "ctrl" | "senv" | "weap" | "eqip" | "itmc" | "actv")
}

/// Produce an editable tag ZIP, independent of the converted donor's other roots.
pub fn archive_selected(
    root:&Path, project:&Project, extraction:&str, tools:&Toolchain, job:&str,
    cancel:&AtomicBool, event:impl Fn(JobEvent)+Send+Sync,
)->Result<PathBuf>{
    let receipt=load_receipt(root,extraction)?;
    if receipt.source_project_id!=project.id || project.source.as_ref().map(|s|&s.sha256)!=Some(&receipt.source_sha256)
        || receipt.inventory(&receipt.tag_root)?!=(receipt.files.clone(),receipt.total_bytes) {
        return invalid("Source or extracted files changed. Extract the selected tag again.");
    }
    archive_tree(root,project,&receipt.tag_root,&receipt.requested_tag,None,Some(&receipt),tools,job,cancel,&event,false)
}

/// Export accepted native files from the same revision shown in the editor.
pub fn archive_working(root:&Path, project:&Project, tags:&Path, tag:&str, expected:&str,
    tools:&Toolchain, job:&str, cancel:&AtomicBool, event:impl Fn(JobEvent)+Send+Sync,
)->Result<PathBuf>{
    archive_tree(root,project,tags,tag,Some(expected),None,tools,job,cancel,&event,
        project.source.as_ref().is_some_and(|s|s.cache_version==13))
}

/// Use the same recursive provider checks for the editor and its ZIP writer.
/// The first listing is already available. Only query newly discovered providers.
pub fn working_model_plan(
    tag_root:&Path, query:&str, listing:&str, mut read:impl FnMut(&str)->Result<String>,
)->Result<(std::collections::BTreeSet<String>,std::collections::BTreeMap<String,String>)>{
    let root=query.replace('\\',"/");
    let (paths,bindings)=crate::native_staging::collect_dependency_files(
        tag_root,[root.clone()].into(),true,MAX_MCC_SCENARIO_FILES,MAX_MCC_SCENARIO_FILES,
        |path| {
            if path.starts_with('-'){return invalid("Invalid model dependency path");}
            if path==root{return Ok(listing.to_owned());}
            read(path)
        })?;
    if bindings.is_empty(){return invalid("No matching native PC model was found.");}
    for missing in bindings.keys() {
        let original=tag_root.join(safe_relative(missing)?);
        reject_links(&original)?;
        if original.try_exists()? {
            return invalid("A native model already exists at the unresolved path. Check the working model before exporting.");
        }
    }
    Ok((paths,bindings))
}

fn archive_tree(root:&Path, project:&Project, tag_root:&Path, tag:&str, expected:Option<&str>,
    extracted:Option<&TagExtractReceipt>, tools:&Toolchain, job:&str, cancel:&AtomicBool,
    event:&(dyn Fn(JobEvent)+Send+Sync), allow_h1a:bool,
)->Result<PathBuf>{
    use std::io::Read;
    use sha2::{Digest,Sha256};
    uuid::Uuid::parse_str(job).map_err(|_|SparkError::Invalid("Invalid archive job".into()))?;
    let query=&tag.replace('/',"\\").to_ascii_lowercase();
    let relative=safe_relative(query)?;
    let selected=tag_root.join(relative);
    reject_links(&selected)?;
    if let Some(hash)=expected {
        if maps::hash_file(&selected)?!=hash{return invalid("Working tag changed. Refresh the tag before exporting.");}
    }
    if query.starts_with('-') || reference_class(query).is_none(){return invalid("Unsupported tag archive root");}
    let dir=root.join("tag-exchanges");
    reject_links(&dir)?;
    fs::create_dir_all(&dir)?;
    let tool=|name:&str| build::tool_path(tools,name).ok_or_else(||SparkError::Invalid(format!("Select an Invader installation containing {name}")));
    let archive=tool("invader-archive")?;
    let reader=tool("invader-dependency")?;
    reject_links(&archive)?;
    reject_links(&reader)?;
    let pins=(maps::hash_file(&archive)?,maps::hash_file(&reader)?);
    #[cfg(windows)]
    {
        crate::tool_ecosystem::check_tag_binary("invaderArchive",&pins.0)?;
        crate::tool_ecosystem::check_tag_binary("invaderDependency",&pins.1)?;
    }
    let runner=Runner{id:job,project:&project.id,cancel,event:&event};
    let tags=tag_root.to_string_lossy().into_owned();
    let listing=runner.run(&reader,&["-t".into(),tags.clone(),"-r".into(),query.clone()],&dir,"asset-dependencies",10)?;
    // Only working MCC revisions may use the kit's same-stem model alias.
    // Extracted trees and the final archive pass must resolve without repair.
    if allow_h1a && listing.contains("[BROKEN]") {
        let (paths,bindings)=working_model_plan(tag_root,query,&listing,|path|
            runner.run(&reader,&["-t".into(),tags.clone(),"-r".into(),path.replace('/',"\\")],
                &dir,"asset-dependencies",11))?;
        let refactor=tool("invader-refactor")?;
        reject_links(&refactor)?;
        let pin=maps::hash_file(&refactor)?;
        crate::tool_ecosystem::check_tag_binary("invaderRefactor",&pin)?;
        let mut total=0u64;
        let mut rows=Vec::new();
        for path in paths {
            if cancel.load(std::sync::atomic::Ordering::Relaxed){return invalid("Tag export cancelled");}
            let input=tag_root.join(safe_relative(&path)?);
            reject_links(&input)?;
            let size=fs::metadata(&input)?.len();
            total=total.saturating_add(size);
            if size>MAX_TAG_BYTES || total>MAX_TOTAL{return invalid("Working tag ZIP exceeds the native exchange budget");}
            rows.push((path,input,size));
        }
        let work=dir.join(format!(".model-copy-{job}"));
        let held=crate::storage::Store::for_output(&work)?.reserve(&work,Some(tag_root),
            crate::storage::estimate_copy(rows.len(),total).saturating_add(MAX_TAG_BYTES),
            crate::storage::Category::Staging,"Invader working tag model resolution")?;
        fs::create_dir(&work)?;
        held.mark_owned()?;
        let result=(||->Result<PathBuf>{
            let stage=work.join("tags");
            let mut hashes=std::collections::BTreeMap::new();
            let root_key=query.replace('\\',"/");
            for (path,input,size) in rows {
                let output=stage.join(safe_relative(&path)?);
                let hash=crate::native_staging::copy_file(&input,&output,size,
                    if path==root_key{expected}else{None},cancel)?;
                hashes.insert(path,hash);
            }
            // Let Invader visit every schema and nested block in this isolated graph.
            let plan=bindings.into_iter().collect::<Vec<_>>();
            crate::native_staging::refactor_model_links(&stage,&plan,&refactor,&runner,&work)?;
            let repaired=runner.run(&reader,&["-t".into(),stage.to_string_lossy().into_owned(),
                "-r".into(),query.clone()],&work,"verify-model-links",24)?;
            let resolved=crate::native_staging::dependency_plan(&repaired,&stage,query,false)?;
            if resolved.files.iter().ne(hashes.keys()) {
                return invalid("Model repair changed the selected dependency set. Review the working tags.");
            }
            for (_,provider) in &plan {
                let key=provider.to_ascii_lowercase();
                if hashes.get(&key)!=Some(&maps::hash_file(&stage.join(safe_relative(&key)?))?) {
                    return invalid("Model repair changed the supplied PC model. Export stopped.");
                }
            }
            for (path,hash) in &hashes {
                let original=tag_root.join(safe_relative(path)?);
                reject_links(&original)?;
                if maps::hash_file(&original)?!=*hash{return invalid("Working files changed during export. Refresh and retry.");}
            }
            if maps::hash_file(&refactor)?!=pin || maps::hash_file(&reader)?!=pins.1 {
                return invalid("Invader changed during model resolution. Retry with the reviewed installation.");
            }
            let hash=maps::hash_file(&stage.join(safe_relative(&root_key)?))?;
            archive_tree(root,project,&stage,tag,Some(&hash),None,tools,job,cancel,event,false)
        })();
        held.finish_disposable()?;
        return result;
    }
    let snapshot=||->Result<Vec<ExtractedFile>>{
        if let Some(r)=extracted {
            let (files,total)=r.inventory(tag_root)?;
            if files!=r.files || total!=r.total_bytes{return invalid("Extracted files changed before packaging");}
            return Ok(files);
        }
        // Share the compiler's path and dependency checks. Hash only this root's
        // recursive graph, never the whole editing kit.
        let plan=crate::native_staging::dependency_plan(&listing,tag_root,query,false)?;
        let mut files=Vec::new();
        let mut total=0u64;
        for path in plan.files {
            if cancel.load(std::sync::atomic::Ordering::Relaxed){return invalid("Tag export cancelled");}
            let file=tag_root.join(safe_relative(&path)?);
            reject_links(&file)?;
            let bytes=fs::metadata(&file)?.len();
            total=total.saturating_add(bytes);
            if bytes>MAX_TAG_BYTES || total>MAX_TOTAL{return invalid("Working tag ZIP exceeds the native exchange budget");}
            files.push(ExtractedFile{path,bytes,sha256:maps::hash_file(&file)?});
        }
        if !files.iter().any(|f|f.path==query.replace('\\',"/") && Some(f.sha256.as_str())==expected){
            return invalid("Working source changed. Refresh the selected tag and retry.");
        }
        Ok(files)
    };
    let inputs=snapshot()?;
    let version=extracted.map(|r|r.source_version)
        .or_else(||project.source.as_ref().map(|s|s.cache_version)).unwrap_or_default();
    let limit=extraction_file_limit(version,query);
    let (mut wanted,cyclic)=archive_closure(query,&listing,&inputs,limit)?;
    let files:std::collections::BTreeMap<_,_>=inputs.iter().map(|f|(f.path.as_str(),f)).collect();
    let key=crate::hex_bytes(Sha256::digest(serde_json::to_vec(&(query,&inputs))?));
    let name=extracted.map(|r|r.job_id.clone()).unwrap_or_else(||format!("working-{}",&key[..24]));
    let target=dir.join(format!("{name}.zip"));
    reject_links(&target)?;
    let pending=dir.join(format!(".pending-{job}.zip"));
    let budget=inputs.iter().map(|f|f.bytes).sum::<u64>()+16*1024*1024;
    let mut lease=None;
    let result=(||->Result<PathBuf>{
    let path=if target.try_exists()?{&target}else{
        let held=crate::storage::Store::for_output(&pending)?.reserve(&pending,Some(tag_root),budget,
            crate::storage::Category::Staging,"Invader selected tag ZIP")?;
        let mut output=fs::File::create_new(&pending)?;
        held.mark_owned()?;
        lease=Some(held);
        if cyclic {
            // Invader -s adds the root before appending the recursive listing.
            // A back edge would write the root twice. Serialize its checked set once.
            let members=wanted.iter().map(|name|Ok((name.as_str(),tag_root.join(safe_relative(name)?),
                files[name.as_str()].sha256.as_str()))).collect::<Result<Vec<_>>>()?;
            crate::archive::write_source_members(&mut output,
                members.iter().map(|(name,path,hash)|(*name,path.as_path(),*hash)),
                ||cancel.load(std::sync::atomic::Ordering::Relaxed))?;
            output.sync_all()?;
        }else{
            drop(output);
            runner.run(&archive,&["-s".into(),"-F".into(),"zip".into(),"-t".into(),tags,
                "-o".into(),pending.to_string_lossy().into_owned(),query.clone()],&dir,"archive-tags",45)?;
        }
        &pending
    };
    reject_links(path)?;
    if fs::metadata(path)?.len()>budget{return invalid("Tag ZIP exceeds the verified export size");}
    let (mut zip,index)=if limit==MAX_MCC_SCENARIO_FILES {
        crate::archive::open_tag_export(path,&wanted)?
    }else{
        crate::archive::open_checked(path)?
    };
    if index.entries.len()!=wanted.len(){return invalid("Tag ZIP does not contain exactly the selected dependencies");}
    let mut buffer=[0u8;32768];
    for (i,item) in index.entries.iter().enumerate(){
        if cancel.load(std::sync::atomic::Ordering::Relaxed){return invalid("Tag export cancelled");}
        let key=item.name.to_ascii_lowercase();
        if !wanted.remove(&key){return invalid("Tag ZIP contains an unexpected dependency");}
        let expected=files[key.as_str()];
        if item.size!=expected.bytes{return invalid("Tag ZIP member size differs from its source");}
        let mut entry=zip.by_index(i).map_err(|e|SparkError::Invalid(e.to_string()))?.take(expected.bytes+1);
        let mut hash=Sha256::new();
        loop {
            let n=entry.read(&mut buffer)?;
            if n==0{break;}
            hash.update(&buffer[..n]);
        }
        if crate::hex_bytes(hash.finalize())!=expected.sha256{return invalid(format!("Tag ZIP differs from the extracted copy of {key}"));}
    }
    drop(zip);
    if !wanted.is_empty() || pins!=(maps::hash_file(&archive)?,maps::hash_file(&reader)?)
        || snapshot()?!=inputs || maps::hash_file(path)?!=index.sha256 {
        return invalid("Archive inputs changed. Extract the tag and try again.");
    }
    if cancel.load(std::sync::atomic::Ordering::Relaxed){return invalid("Tag export cancelled");}
    if let Some(held)=lease.as_mut(){held.adopt(&target)?;}
    if let Some(held)=lease.take(){
        held.finish(true,Some(index.sha256))?;
    }
    Ok(target)
    })();
    if let Some(held)=lease {held.finish_disposable()?;}
    result
}

pub fn extract_selected_tag(
    project:&Project,inspection:&MapInspection,tools:&Toolchain,managed_root:&Path,
    job_id:&str,tag_id:u32,cancel:Arc<AtomicBool>,on_event:impl Fn(JobEvent)+Send+Sync,
)->Result<TagExtractReceipt>{
    extract_tag_as(project,inspection,tools,managed_root,job_id,tag_id,None,cancel,on_event)
}

fn conversion_allowed(from:&str,to:&str)->bool {
    const OBJECTS:&[&str]=&["weap","proj","bipd","scen","vehi","eqip","garb","mach","ctrl","lifi","plac","ssce"];
    matches!((from,to),("mode","mod2")|("mod2","mode")|("scex","schi"))
        || (from!=to && OBJECTS.contains(&from) && OBJECTS.contains(&to))
}

pub fn extract_tag_as(
    project:&Project,inspection:&MapInspection,tools:&Toolchain,managed_root:&Path,
    job_id:&str,tag_id:u32,target:Option<&str>,cancel:Arc<AtomicBool>,on_event:impl Fn(JobEvent)+Send+Sync,
)->Result<TagExtractReceipt>{
    uuid::Uuid::parse_str(job_id).map_err(|_|SparkError::Invalid("Invalid extraction job id".into()))?;
    let mut extraction_project=std::borrow::Cow::Borrowed(project);
    if extraction_project.source.as_ref().is_some_and(|s|s.resource_sha256.contains_key("mcc-textures")) {
        let source=extraction_project.to_mut().source.as_mut().unwrap();
        if source.cache_version!=13{return invalid("MCC preview texture pins cannot authorize extraction of a classic cache");}
        let paks=source.resource_directory.as_ref().ok_or_else(||SparkError::Invalid("MCC texture pin has no resource folder".into()))?;
        let maps=paks.parent().and_then(Path::parent).ok_or_else(||SparkError::Invalid("MCC maps folder is unavailable".into()))?.join("maps");
        reject_links(&maps)?;if !maps.is_dir(){return invalid("MCC native extraction needs its original halo1/maps resources");}
        // Preview pack hashes and native resource-map hashes are distinct identities.
        // The actual resource maps used by Invader are captured and checked before/after.
        source.resource_sha256=project::resource_hashes(&maps)?;source.resource_directory=Some(maps);
    }
    let project=extraction_project.as_ref();
    let source=project.source.as_ref().ok_or_else(||SparkError::Invalid("No imported Halo source cache".into()))?;
    if source.sha256!=inspection.sha256 || source.cache_version!=inspection.header.version ||
        source.engine!=inspection.header.engine {return invalid("Inspection is not the preserved source cache");}
    if inspection.header.extended || inspection.header.build.contains("synthetic parser fixture") {
        return invalid("Extended/protected or synthetic test maps are not approved for automated extraction");
    }
    reject_links(&source.preserved_path)?;
    if maps::hash_file(&source.preserved_path)?!=source.sha256{return invalid("Preserved source cache changed; extraction blocked");}
    let tag=inspection.tags.iter().find(|t|t.id==tag_id).ok_or_else(||SparkError::Invalid("Selected source tag ID is missing".into()))?;
    if inspection.tags.iter().filter(|candidate|candidate.class==tag.class&&candidate.path.replace('\\',"/").eq_ignore_ascii_case(&tag.path.replace('\\',"/"))).count()!=1{
        return invalid("Selected tag has an ambiguous case-insensitive path and class; recursive extraction refused");
    }
    let (query,expected)=tag_query(&tag.path,&tag.class)?;
    let executable=build::tool_path(tools,"invader-extract").ok_or_else(||SparkError::Invalid("Configure an installed Invader folder in Settings before extracting real tags".into()))?;
    let info=build::tool_path(tools,"invader-info").ok_or_else(||SparkError::Invalid("invader-info is required to verify cache protection".into()))?;
    for binary in [&executable,&info]{reject_links(binary)?;}
    let resources=source.resource_directory.as_deref().or(tools.resource_directory.as_deref()).or_else(||source.preserved_path.parent()).ok_or_else(||SparkError::Invalid("No source map resources folder".into()))?;
    reject_links(resources)?;
    if !resources.is_dir(){return invalid("Selected resource directory is missing");}
    let resource_hashes=crate::native_resources::extraction_hashes(source,inspection,resources)?;
    // Scenario recovery must not invoke Invader's recursive single-tag compiler:
    // it receives empty script/data build parameters. Extract the complete cache
    // in its supported non-recursive mode, keeping all tags and script source.
    // Schema 2 cannot reuse an older partial scenario extraction. Asset scopes
    // keep schema-1 reuse and recursive dependency extraction. Known legacy
    // normalization uses schema 3 and its exact derived-input hash.
    let whole_cache=tag.class=="scnr";
    // An MCC map can refer to audio outside the selected material/machine.
    // Admit these scopes only after Invader checks the actual dependency graph.
    let scoped_mcc = supports_mcc_asset_audio_recovery(source.cache_version, &tag.class)
        && !resources.join("sounds.map").is_file();
    // Actor variants need direct extraction. With external MCC audio, seed
    // just the root and follow the checked loose-tag graph in batches below.
    let scoped_actor = scoped_mcc && tag.class == "actv";
    let direct_asset = !scoped_actor && matches!(tag.class.as_str(),"actv"|"vehi");
    let dependency_reader = if whole_cache { None } else { build::tool_path(tools, "invader-dependency") };
    // Recursive extraction may exit cleanly while omitting a loose dependency.
    // Use the same exact-source recovery as a reported partial extraction.
    let verify_recursive = dependency_reader.is_some() && !direct_asset && !scoped_mcc
        && matches!(tag.class.as_str(), "weap" | "eqip" | "itmc" | "bipd" | "scen" | "mach" | "ctrl" | "senv" | "soso" | "mod2" | "proj");
    if (direct_asset || scoped_mcc) && dependency_reader.is_none() {
        return invalid("invader-dependency is required to recover the complete native asset closure");
    }
    if let Some(reader)=&dependency_reader{reject_links(reader)?;}
    if cancel.load(std::sync::atomic::Ordering::Relaxed){return invalid("Native extraction cancelled before input preparation");}
    let prepared_legacy=crate::legacy::normalized_extraction_input(source,inspection)?;
    let mut inputs=ExtractInputs{legacy_input_sha256:prepared_legacy.as_ref().map(|(_,report)|report.input_sha256.clone()),schema_version:if verify_recursive{7}else if scoped_mcc{6}else if tag.class=="vehi"{5}else if direct_asset{4}else if prepared_legacy.is_some(){3}else if whole_cache{2}else{1},tools:std::collections::BTreeMap::from([("invader-extract".into(),maps::hash_file(&executable)?),("invader-info".into(),maps::hash_file(&info)?)]),resources:resource_hashes,resource_directory:resources.to_owned(),audio_bank:if scoped_mcc { source.audio_resources.clone() } else { None }};
    if let Some(reader)=&dependency_reader{inputs.tools.insert("invader-dependency".into(),maps::hash_file(reader)?);}
    let mut requested=query.clone();
    let conversion=if let Some(to)=target {
        if !conversion_allowed(&tag.class,to){return invalid("Unsupported Invader tag conversion");}
        let (dest,relative)=tag_query(&tag.path,to)?;
        requested=dest;
        let converter=build::tool_path(tools,"invader-convert").ok_or_else(||SparkError::Invalid("Select a complete Invader installation to convert tags".into()))?;
        reject_links(&converter)?;
        let reader=dependency_reader.as_ref().ok_or_else(||SparkError::Invalid("Invader dependency verification is required for conversion".into()))?;
        // Different source classes can produce the same destination path.
        let key=format!("invader-convert:{}:{to}",tag.class);
        let hash=maps::hash_file(&converter)?;
        #[cfg(windows)]
        {
            crate::tool_ecosystem::check_tag_binary("invaderConvert",&hash)?;
            crate::tool_ecosystem::check_tag_binary("invaderDependency",&inputs.tools["invader-dependency"])?;
        }
        inputs.tools.insert(key.clone(),hash);
        Some((converter,key,reader,relative,extension(to)?))
    }else{None};
    if let Some(receipt)=reusable_extraction(managed_root,source,&project.id,&requested,&inputs)?{return Ok(receipt);}
    let out_root=managed_root.join("tag-exchanges");
    reject_links(&out_root)?;fs::create_dir_all(&out_root)?;
    let staging=out_root.join(format!(".pending-{job_id}"));
    let final_dir=out_root.join(job_id);
    reject_links(&staging)?;reject_links(&final_dir)?;
    if staging.exists() || final_dir.exists(){return invalid("Extraction job folder already exists");}
    let size=MAX_TOTAL.saturating_add(fs::metadata(&source.preserved_path)?.len()).saturating_add(16*1024*1024);
    let mut lease=crate::storage::Store::for_output(&staging)?.reserve(&staging,Some(&source.preserved_path),size,crate::storage::Category::Staging,"Recursive native tag extraction; exact source/resource/tool binding")?;
    fs::create_dir(&staging)?;lease.mark_owned()?;
    let result=(||->Result<TagExtractReceipt>{
        let tags=staging.join("tags");fs::create_dir(&tags)?;
        let runner=Runner{id:job_id,project:&project.id,cancel:&cancel,event:&on_event};
        let prepared_audio=crate::audio::mcc_extraction_input(source,inspection,tag_id)?;
        for resource in &inspection.resources {
            if resource.required && !resources.join(&resource.name).is_file() &&
                !(resource.name == "sounds.map" && (prepared_audio.is_some() || scoped_mcc))
            {
                return invalid(format!("Extraction requires the source runtime resource {}",resource.name));
            }
        }
        if cancel.load(std::sync::atomic::Ordering::Relaxed){return invalid("Native audio extraction cancelled before tool launch");}
        let extraction_input=if let Some((bytes,report))=&prepared_audio {
            let input=staging.join("mcc-audio-extraction-input.map");
            project::atomic_write(&input,bytes,false)?;
            if maps::hash_file(&input)?!=report.input_sha256{return invalid("Native audio extraction input failed exact byte readback");}
            project::atomic_write(&staging.join("mcc-audio-extraction.json"),&serde_json::to_vec_pretty(report)?,false)?;
            input
        }else if let Some((bytes,report))=&prepared_legacy {
            let input=staging.join("legacy-extraction-input.map");
            project::atomic_write(&input,bytes,false)?;
            if maps::hash_file(&input)?!=report.input_sha256{return invalid("Prepared legacy extraction input changed before native tools");}
            project::atomic_write(&staging.join("legacy-extraction-input.json"),&serde_json::to_vec_pretty(report)?,false)?;
            input
        }else{source.preserved_path.clone()};
        let protected=runner.run(&info,&["-T".into(),"is_protected".into(),source.preserved_path.to_string_lossy().into_owned()],&staging,"verify",10)?;
        if !["false","0"].contains(&protected.trim().to_ascii_lowercase().as_str()){
            return invalid("Invader identifies the source cache as protected or unknown; extraction stopped");
        }
        let extract_args = vec!["--tags".into(), tags.to_string_lossy().into_owned(), "--maps".into(), resources.to_string_lossy().into_owned()];
        let mut arguments = extract_args.clone();
        if whole_cache||direct_asset {arguments.push("--non-mp-globals".into());}
        else if scoped_actor {arguments.extend(["--search".into(),query.clone()]);}
        else {arguments.extend(["--recursive".into(),"--search".into(),query.clone()]);}
        arguments.push(extraction_input.to_string_lossy().into_owned());
        // The probe may leave missing sounds in scratch. Admission requires
        // the final strict extraction and independent dependency readback below.
        let extraction_phase = if scoped_mcc && !scoped_actor { "asset-extract-probe" } else { "extract" };
        let partial = match runner.run(&executable,&arguments,&staging,extraction_phase,70) {
            Ok(_) => None,
            Err(reason @ SparkError::IncompleteTagExtraction(_))
                if !direct_asset && !scoped_actor && dependency_reader.is_some() => Some(reason),
            Err(reason) => return Err(reason),
        };
        let mut recursive_listing = None;
        if let Some(reader) = dependency_reader.as_ref().filter(|_| verify_recursive || scoped_mcc || partial.is_some()) {
            let dependency_args = ["-t".into(), tags.to_string_lossy().into_owned(), "-r".into(), query.clone()];
            // Invader may reject a valid effect while compiling the recursive
            // search graph. Recover exact loose tags from the preserved cache.
            reject_links(&tags.join(&expected))?;
            let missing_root = !tags.join(&expected).is_file();
            if missing_root && partial.is_some() {
                let mut root_args = extract_args.clone();
                root_args.extend(["--search".into(), query.clone(), extraction_input.to_string_lossy().into_owned()]);
                runner.run(&executable, &root_args, &staging, "extract", 71)?;
            }
            let mut retried = std::collections::BTreeSet::new();
            let (broken, initial_listing) = loop {
                let listed = runner.run(reader, &dependency_args, &staging, "asset-dependencies", 72)?;
                let broken: Vec<_> = crate::native_operations::dependency_lines(&listed)?
                    .into_iter().filter(|row| row.reported_broken).collect();
                let mut exact_queries = Vec::new();
                for dependency in broken.iter().filter(|row| !scoped_mcc || !row.path.ends_with(".sound")) {
                    let key = dependency.path.to_ascii_lowercase();
                    if retried.contains(&key) || retried.len() == MAX_FILES {
                        return invalid(format!("Missing native asset dependency: {}", dependency.path));
                    }
                    exact_queries.push(exact_dependency_query(inspection, &dependency.path)?);
                    retried.insert(key);
                }
                if exact_queries.is_empty() {
                    break (broken, listed);
                }
                // Use non-recursive searches for the omitted tags. The next
                // native dependency readback checks any references they add.
                for batch in exact_queries.chunks(32) {
                    let mut exact_args = extract_args.clone();
                    for query in batch {
                        exact_args.extend(["--search".into(), query.clone()]);
                    }
                    exact_args.push(extraction_input.to_string_lossy().into_owned());
                    runner.run(&executable, &exact_args, &staging, "extract", 73)?;
                }
            };
            if let Some(reason) = partial.as_ref().filter(|_| !missing_root && retried.is_empty()) {
                return invalid(reason.to_string());
            }
            let mut sounds = Vec::new();
            let mut broken_sounds = Vec::new();
            for missing in broken {
                let sound_path = missing.path.strip_suffix(".sound")
                    .ok_or_else(|| SparkError::Invalid(format!("Missing native asset dependency: {}", missing.path)))?;
                let mut candidates = inspection.tags.iter().filter(|candidate| candidate.class == "snd!"
                    && candidate.path.replace('\\', "/").eq_ignore_ascii_case(sound_path));
                let sound = candidates.next().filter(|_| candidates.next().is_none())
                    .ok_or_else(|| SparkError::Invalid(format!("No unique source sound for {}", missing.path)))?;
                sounds.push(sound.id);
                broken_sounds.push(missing.path);
            }
            if !sounds.is_empty() {
                let Some((bytes, report)) = crate::audio::mcc_extraction_input_for_roots(source, inspection, &sounds)?
                    else { return invalid("This asset needs its original MCC classic ADPCM bank. Connect the installed audio resources and try again"); };
                let input = staging.join("mcc-asset-audio-input.map");
                project::atomic_write(&input, &bytes, false)?;
                project::atomic_write(&staging.join("mcc-audio-extraction.json"), &serde_json::to_vec_pretty(&report)?, false)?;
                if retried.is_empty() && !scoped_actor {
                    let mut recover_args = arguments[..arguments.len() - 1].to_vec();
                    recover_args.push("--overwrite".into());
                    recover_args.push(input.to_string_lossy().into_owned());
                    runner.run(&executable, &recover_args, &staging, "extract", 74)?;
                } else {
                    // Keep the verified direct tags. The audio pass only needs
                    // the missing sound tags from the temporary cache.
                    let queries = broken_sounds.iter().map(|name| exact_dependency_query(inspection, name))
                        .collect::<Result<Vec<_>>>()?;
                    for batch in queries.chunks(32) {
                        let mut recover_args = extract_args.clone();
                        recover_args.push("--overwrite".into());
                        for query in batch {
                            recover_args.extend(["--search".into(), query.clone()]);
                        }
                        recover_args.push(input.to_string_lossy().into_owned());
                        runner.run(&executable, &recover_args, &staging, "extract", 74)?;
                    }
                }
                if maps::hash_file(&input)? != report.input_sha256 {
                    return invalid("Verified native asset audio changed during extraction");
                }
                fs::remove_file(input)?;
                let bank = inputs.audio_bank.as_ref().ok_or_else(|| SparkError::Invalid("Native asset audio bank is unpinned".into()))?;
                crate::mcc_audio::Bank::open(bank)?.verify()?;
            }
            // Only sound recovery writes tags after the last recursive listing.
            let checked = if broken_sounds.is_empty() {
                initial_listing
            } else {
                runner.run(reader, &dependency_args, &staging, "asset-dependencies", 76)?
            };
            if maps::hash_file(reader)? != inputs.tools["invader-dependency"] {
                return invalid("Native asset dependency reader changed during extraction");
            }
            if partial.is_some() || scoped_actor {
                let (files, _) = inventory_with_limit(&tags, MAX_FILES)?;
                let wanted = direct_asset_closure(&query, &checked, &files)?;
                retain_asset_closure(&tags, &files, &wanted)?;
            } else {
                recursive_listing = Some(checked);
            }
        }
        if let Some(reader)=dependency_reader.as_ref().filter(|_| direct_asset) {
            let staging_limit=if source.cache_version==13{MAX_MCC_SCENARIO_FILES}else{MAX_FILES};
            let (all,_)=inventory_with_limit(&tags,staging_limit)?;
            let output=runner.run(reader,&["-t".into(),tags.to_string_lossy().into_owned(),"-r".into(),query.clone()],&staging,"asset-dependencies",72)?;
            let wanted=direct_asset_closure(&query,&output,&all)?;
            if maps::hash_file(reader)?!=inputs.tools["invader-dependency"]{return invalid("Native asset dependency reader changed during extraction");}
            // Only newly extracted files inside this request's owned staging.
            // Retain only the selected asset and its checked native closure.
            retain_asset_closure(&tags, &all, &wanted)?;
        }
        let (files,total_bytes) = inventory_with_limit(&tags, extraction_file_limit(source.cache_version, &query))
            .map_err(|error| SparkError::Invalid(format!("Could not verify Invader output: {error}")))?;
        if let Some(listing) = recursive_listing {
            checked_asset_closure(&query, &listing, &files, if verify_recursive { MAX_FILES } else { 2048 })?;
        }
        if files.is_empty() || !files.iter().any(|f|f.path.eq_ignore_ascii_case(&expected.to_string_lossy().replace('\\',"/"))) {
            return invalid("Invader finished without producing the selected requested .tag file");
        }
        let (files,total_bytes)=if let Some((converter,key,reader,relative,to))=conversion {
            let output=tags.join(relative);
            reject_links(&output)?;
            if output.try_exists()? {return invalid("A dependency already uses the converted tag path. Extract the original instead.");}
            let root=tags.to_string_lossy().into_owned();
            let (stem,from)=query.rsplit_once('.').unwrap();
            runner.run(&converter,&["-t".into(),root.clone(),"-o".into(),root.clone(),"-g".into(),from.into(),to.into(),stem.into()],&staging,"convert-tag",80)?;
            reject_links(&output)?;
            if !output.is_file(){return invalid("Invader did not create the converted tag");}
            let listing=runner.run(reader,&["-t".into(),root,"-r".into(),requested.clone()],&staging,"asset-dependencies",85)?;
            if maps::hash_file(&converter)?!=inputs.tools[&key] || maps::hash_file(reader)?!=inputs.tools["invader-dependency"] {
                return invalid("Invader changed during tag conversion");
            }
            let verified=inventory_with_limit(&tags,MAX_FILES)?;
            checked_asset_closure(&requested,&listing,&verified.0,MAX_FILES)?;
            if verified.0.len()!=files.len()+1 || !verified.0.iter().filter(|f|f.path!=requested.replace('\\',"/")).eq(files.iter()) {
                return invalid("Conversion changed the source tag or its dependencies");
            }
            verified
        }else{(files,total_bytes)};
        verify_source_snapshot(source,Some(resources))?;
        if let Some((_,report))=&prepared_audio {
            if maps::hash_file(&extraction_input)?!=report.input_sha256{return invalid("Native audio extraction input changed while the external tool was reading it");}
            crate::mcc_audio::Bank::open(source.audio_resources.as_ref().unwrap())?.verify()?;
        }
        if let Some((_,report))=&prepared_legacy {
            if maps::hash_file(&extraction_input)?!=report.input_sha256{return invalid("Legacy extraction input changed while the native tool was reading it");}
            // This is a new disposable tool input, never an original or reusable cache.
            fs::remove_file(&extraction_input)?;
        }
        let receipt_path=final_dir.join("extraction-receipt.json");
        let receipt=TagExtractReceipt{
            input_compatibility:prepared_legacy.as_ref().map(|(_,report)|report.clone()),
            status:"extracted-unverified-import".into(),job_id:job_id.into(),
            source_sha256:source.sha256.clone(),source_project_id:project.id.clone(),
            source_engine:source.engine.clone(),source_version:inspection.header.version,
            requested_tag:requested,tag_root:final_dir.join("tags"),receipt_path:receipt_path.clone(),
            files,total_bytes,
            notice:if target.is_some(){format!("Converted from {query} with Invader. The original export is included. Check class-specific settings before building.")}else{format!("Actual tags extracted into a new isolated folder by installed Invader. {}Dependencies require inspection before copy/import into a separate tags tree. No map rebuild, Halo run, tag merge, or rights verification has occurred.",if prepared_legacy.is_some(){"Known legacy extraction metadata was normalized only in a temporary tool input; source/input hashes and exact repairs are retained, and that temporary cache was removed. Audio, placements and gameplay were not repaired. "}else{""})},
        };
        let receipt_json = serde_json::to_vec_pretty(&receipt)?;
        if receipt_json.len() as u64 > extraction_receipt_byte_limit(receipt.source_version, &receipt.requested_tag) {
            return invalid("Extraction receipt exceeds the bound for this source type");
        }
        project::atomic_write(&staging.join("extraction-receipt.json"), &receipt_json, false)?;
        project::atomic_write(&staging.join("extraction-inputs.json"),&serde_json::to_vec_pretty(&inputs)?,false)?;
        lease.adopt(&final_dir)
            .map_err(|error| SparkError::Invalid(format!("Could not retain verified native tags: {error}")))?;
        Ok(receipt)
    })();
    if result.is_err()&&prepared_legacy.is_some(){
        // Only this request's newly created, fixed-name disposable input.
        let input=staging.join("legacy-extraction-input.map");reject_links(&input)?;
        if input.try_exists()?{fs::remove_file(&input)?;}
    }
    if result.is_ok(){lease.finish(true,Some(source.sha256.clone()))?;}else{drop(lease);}
    result
}
/// A source-tag receipt is not an import approval. It identifies owner-selected
/// Invader output and is revalidated on every cross-project staging request.
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct TagExchangeSummary {
    pub job_id:String,
    pub source_project_id:String,
    pub source_engine:String,
    pub source_version:u32,
    pub source_sha256:String,
    pub requested_tag:String,
    pub file_count:usize,
    pub total_bytes:u64,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct TagImportReceipt {
    pub status:String,
    pub job_id:String,
    pub source_job_id:String,
    pub target_project_id:String,
    pub source_sha256:String,
    pub target_sha256:String,
    pub tag_root:PathBuf,
    pub receipt_path:PathBuf,
    pub file_count:usize,
    pub total_bytes:u64,
    pub notice:String,
}
fn job_dir(root:&Path,job_id:&str)->Result<PathBuf>{
    uuid::Uuid::parse_str(job_id).map_err(|_|SparkError::Invalid("Invalid exchange job ID".into()))?;
    let path=root.join("tag-exchanges").join(job_id);
    reject_links(&path)?;
    Ok(path)
}
pub(crate) fn load_receipt(root:&Path,job_id:&str)->Result<TagExtractReceipt>{
    let folder=job_dir(root,job_id)?;
    let path=folder.join("extraction-receipt.json");
    reject_links(&path)?;
    let metadata=fs::metadata(&path)?;
    if !metadata.is_file() || metadata.len()>MAX_MCC_SCENARIO_RECEIPT_BYTES {
        return invalid("Extraction receipt is missing or exceeds its maximum size");
    }
    let r:TagExtractReceipt=serde_json::from_slice(&fs::read(&path)?)?;
    if r.job_id!=job_id || r.source_project_id.is_empty() || r.source_engine.is_empty() ||
        r.status!="extracted-unverified-import" || r.files.is_empty() || r.files.len()>extraction_file_limit(r.source_version, &r.requested_tag) ||
        metadata.len() > extraction_receipt_byte_limit(r.source_version, &r.requested_tag) ||
        r.total_bytes>MAX_TOTAL || r.receipt_path!=path || r.tag_root!=folder.join("tags") {
        return invalid("Extraction receipt fails identity or path validation");
    }
    if let Some(report)=&r.input_compatibility {
        if ![6,7].contains(&r.source_version)||report.source_sha256!=r.source_sha256||report.input_sha256==report.source_sha256||
            report.input_sha256.len()!=64||!report.input_sha256.bytes().all(|b|b.is_ascii_hexdigit())||report.repairs.is_empty()||report.repairs.len()>2||
            report.repairs.iter().any(|repair|!matches!(repair.code.as_str(),"LEGACY_TAG_SIZE"|"UNUSED_SCRIPT_CAPACITY")){
            return invalid("Extraction normalization receipt has an invalid source/input identity");
        }
    }
    Ok(r)
}
/// Returns metadata only. Never reads/exposes extracted tag payloads to the web frontend.
pub fn list_exchanges(managed_root:&Path)->Result<Vec<TagExchangeSummary>>{
    let root=managed_root.join("tag-exchanges");
    reject_links(&root)?;
    if !root.is_dir(){return Ok(vec![]);}
    let mut result=Vec::new();
    for entry in fs::read_dir(&root)?{
        let entry=entry?;
        reject_links(&entry.path())?;
        if result.len()>=512{return invalid("More than 512 tag jobs; clean up approved old jobs first");}
        let job_id=entry.file_name().to_string_lossy().into_owned();
        if uuid::Uuid::parse_str(&job_id).is_err(){continue;}
        let r=load_receipt(managed_root,&job_id)?;
        result.push(TagExchangeSummary{
            job_id,source_project_id:r.source_project_id,source_engine:r.source_engine,
            source_version:r.source_version,source_sha256:r.source_sha256,
            requested_tag:r.requested_tag,file_count:r.files.len(),total_bytes:r.total_bytes,
        });
    }
    result.sort_by(|a,b|a.job_id.cmp(&b.job_id));
    Ok(result)
}
/// Copy verified owner-extracted .tag files into an entirely new managed staging
/// directory for a *different* compatible source project. This does not import
/// tag references into the scenario or install a mod into the game.
pub fn stage_into_project(target:&Project,managed_root:&Path,source_job:&str,job_id:&str)->Result<TagImportReceipt>{
    uuid::Uuid::parse_str(job_id).map_err(|_|SparkError::Invalid("Invalid staged import job ID".into()))?;
    uuid::Uuid::parse_str(&target.id).map_err(|_|SparkError::Invalid("Invalid target project ID".into()))?;
    let target_source=target.source.as_ref().ok_or_else(||SparkError::Invalid("Open a target project backed by a preserved Halo map".into()))?;
    reject_links(&target_source.preserved_path)?;
    if maps::hash_file(&target_source.preserved_path)?!=target_source.sha256 {
        return invalid("Target project preserved Halo map changed; staging refused");
    }
    let original=load_receipt(managed_root,source_job)?;
    if original.source_project_id==target.id {
        return invalid("Choose a different destination map before staging extracted tags");
    }
    if target_source.engine!=original.source_engine || target_source.cache_version!=original.source_version {
        return invalid("Incompatible Halo engine or cache version; extracted tags cannot be staged into this project automatically");
    }
    let extracted_dir=job_dir(managed_root,source_job)?.join("tags");
    let (observed,total)=original.inventory(&extracted_dir)?;
    if observed!=original.files || total!=original.total_bytes {
        return invalid("Extraction receipt hashes or file inventory changed; transfer stopped");
    }
    let dest_root=managed_root.join("tag-imports").join(&target.id);
    reject_links(&dest_root)?;
    fs::create_dir_all(&dest_root)?;
    let staging=dest_root.join(format!(".pending-{job_id}"));
    let finished=dest_root.join(job_id);
    reject_links(&staging)?;
    reject_links(&finished)?;
    if staging.exists() || finished.exists(){return invalid("Destination staging job folder already exists");}
    crate::native_staging::destination(&extracted_dir,&staging)?;
    let mut lease=crate::storage::Store::for_output(&staging)?.reserve(&staging,Some(&extracted_dir),crate::storage::estimate_copy(observed.len(),total).saturating_add(1024*1024),crate::storage::Category::Staging,"Verified cross-project native source import")?;
    fs::create_dir(&staging)?;lease.mark_owned()?;
    let result=(||->Result<TagImportReceipt>{
        let tags=staging.join("tags");fs::create_dir(&tags)?;
        for file in &observed {
            let relative=safe_relative(&file.path)?;
            let source=extracted_dir.join(&relative);
            let destination=tags.join(&relative);
            reject_links(&source)?;
            if let Some(parent)=destination.parent() {reject_links(parent)?;fs::create_dir_all(parent)?;}
            reject_links(&destination)?;
            // Create-new prevents any accidental overwrite if a local workspace
            // was tampered with while the staging request was running.
            crate::native_staging::copy_file(&source,&destination,file.bytes,Some(&file.sha256),&AtomicBool::new(false))?;
            if maps::hash_file(&destination)?!=file.sha256 {
                return invalid("Staged tag checksum mismatch; no import was committed");
            }
        }
        let (copied,copied_bytes)=original.inventory(&tags)?;
        if copied!=observed || copied_bytes!=total {
            return invalid("Staged tag inventory changed before commit");
        }
        verify_source_snapshot(target_source,None)?;
        let (unchanged_source,unchanged_bytes)=original.inventory(&extracted_dir)?;
        if unchanged_source!=original.files||unchanged_bytes!=original.total_bytes{return invalid("Extracted source tags changed during transfer; no staged import was committed");}
        let receipt=TagImportReceipt{
            status:"staged-not-merged".into(),job_id:job_id.into(),source_job_id:source_job.into(),
            target_project_id:target.id.clone(),source_sha256:original.source_sha256,
            target_sha256:target_source.sha256.clone(),tag_root:finished.join("tags"),
            receipt_path:finished.join("import-receipt.json"),file_count:copied.len(),total_bytes:copied_bytes,
            notice:"Files copied into a new Guilty Spark staging folder with verified SHA-256 hashes. They have not been merged into a scenario, compiled into a map, or installed in Halo; inspect dependencies and rights before any manual use.".into(),
        };
        project::atomic_write(&staging.join("import-receipt.json"),&serde_json::to_vec_pretty(&receipt)?,false)?;
        lease.adopt(&finished)?;
        Ok(receipt)
    })();
    if result.is_ok(){lease.finish(true,Some(target_source.sha256.clone()))?;}else{drop(lease);}
    result
}
#[cfg(test)]
mod tests {
    #[test]
    fn direct_actor_closure_refuses_missing_broken_or_escaping_dependencies(){
        let files=["actors/pilot.actor_variant","actors/body.biped"].map(|path|super::ExtractedFile{path:path.into(),bytes:1,sha256:"a".repeat(64)});
        let selected=super::direct_asset_closure("actors\\pilot.actor_variant","actors\\body.biped\n",&files).unwrap();
        assert_eq!(selected.len(),2);
        for output in ["actors/missing.biped\n","actors/body.biped [BROKEN]\n","../outside.biped\n"] {assert!(super::direct_asset_closure("actors/pilot.actor_variant",output,&files).is_err());}
    }

    use super::*;
    #[test]
    fn cyclic_invader_listing_writes_one_root_and_preserves_strict_validation() {
        let dir=tempfile::tempdir().unwrap();
        let files=["first.effect","second.effect"].map(|name|{
            let path=dir.path().join(name);
            fs::write(&path,name.as_bytes()).unwrap();
            ExtractedFile{path:name.into(),bytes:name.len() as u64,sha256:maps::hash_file(&path).unwrap()}
        });
        let closure=|listing:&str|archive_closure("first.effect",listing,&files,2);
        assert!(!closure("second.effect").unwrap().1);
        assert!(closure("second.effect\nfirst.effect [BROKEN]").is_err());
        assert!(closure("second.effect\nsecond.effect").is_err());
        let (paths,cyclic)=closure("second.effect\nfirst.effect").unwrap();
        assert!(cyclic);
        assert_eq!(paths.len(),2);
        let sources=paths.iter().map(|name|dir.path().join(name)).collect::<Vec<_>>();
        let path=dir.path().join("cycle.zip");
        let mut output=fs::File::create_new(&path).unwrap();
        crate::archive::write_source_members(&mut output,files.iter().zip(&sources)
            .map(|(file,source)|(file.path.as_str(),source.as_path(),file.sha256.as_str())),||false).unwrap();
        drop(output);
        let index=crate::archive::inventory(&path).unwrap();
        assert_eq!(index.entries.iter().map(|item|item.name.clone()).collect::<Vec<_>>(),
            paths.into_iter().collect::<Vec<_>>());
    }

    #[test]
    fn mcc_export_readback_requires_exact_graph_above_normal_zip_limit() {
        let dir=tempfile::tempdir().unwrap();
        let path=dir.path().join("scenario.zip");
        let mut expected=std::collections::BTreeSet::from(["world.scenario".to_owned()]);
        expected.extend((0..MAX_FILES).map(|i|format!("textures/{i}.bitmap")));
        let mut zip=zip::ZipWriter::new(fs::File::create_new(&path).unwrap());
        let options=zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        for name in &expected {zip.start_file(name.as_str(),options).unwrap();}
        drop(zip.finish().unwrap());
        assert!(crate::archive::open_checked(&path).is_err());
        assert_eq!(crate::archive::open_tag_export(&path,&expected).unwrap().1.entries.len(),expected.len());
        expected.remove("textures/0.bitmap");
        assert!(crate::archive::open_tag_export(&path,&expected).is_err());
        expected.insert("textures/unrelated.bitmap".into());
        assert!(crate::archive::open_tag_export(&path,&expected).is_err());
    }

    #[test]
    #[ignore = "requires guarded preparation of the owner-installed H1A kit and MCC Blood Gulch"]
    fn installed_h1a_working_exchange() {
        use sha2::{Digest,Sha256};
        let root=Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().parent().unwrap();
        let tags=PathBuf::from(std::env::var_os("SPARK_EXCHANGE_KIT_TAGS").expect("use guarded Cargo with the exact test filter"));
        let map=PathBuf::from(std::env::var_os("SPARK_EXCHANGE_MCC_MAP").unwrap());
        let output=tempfile::tempdir_in(std::env::var_os("SPARK_GENERATED_ROOT").unwrap()).unwrap();
        let maps_dir=map.parent().unwrap();
        let inspection=maps::inspect_map(&map,Some(maps_dir)).unwrap();
        assert_eq!(inspection.header.version,13);
        let tag="levels/test/bloodgulch/bloodgulch.scenario";
        assert_eq!(inspection.scenario_path.replace('\\',"/").to_ascii_lowercase(),tag.strip_suffix(".scenario").unwrap());
        let mut project=Project::new("H1A working source");
        project.source=Some(project::Source{
            audio_resources:None,original_path:map.clone(),preserved_path:map.clone(),
            sha256:inspection.sha256.clone(),cache_version:inspection.header.version,
            engine:inspection.header.engine.clone(),scenario_path:inspection.scenario_path.clone(),
            archive:None,resource_directory:Some(maps_dir.into()),resource_sha256:Default::default(),
        });
        let tools=Toolchain{invader_directory:Some(root.join("tools/invader")),resource_directory:Some(maps_dir.into()),
            h1a_directory:None,base_tags_directory:None};
        let job=uuid::Uuid::new_v4().to_string();
        let cancel=AtomicBool::new(false);
        let runner=Runner{id:&job,project:&project.id,cancel:&cancel,event:&|_|{}};
        let reader=build::tool_path(&tools,"invader-dependency").unwrap();
        crate::tool_ecosystem::check_tag_binary("invaderDependency",&maps::hash_file(&reader).unwrap()).unwrap();
        let read=|path:&str|runner.run(&reader,&["-t".into(),tags.to_string_lossy().into_owned(),
            "-r".into(),path.replace('/',"\\")],output.path(),"kit-dependencies",1);
        let listing=read(tag).unwrap();
        let (expected,bindings)=working_model_plan(&tags,tag,&listing,read)
            .expect("the real kit fixture must exercise at least one unresolved model link");
        let before=maps::hash_file(&tags.join(tag)).unwrap();
        let file=archive_working(output.path(),&project,&tags,tag,&before,&tools,&job,&cancel,|_|{}).unwrap();
        let (mut zip,index)=crate::archive::open_tag_export(&file,&expected).unwrap();
        let mut remaining=expected;
        let mut changed=Vec::new();
        for (i,item) in index.entries.iter().enumerate(){
            let path=item.name.to_ascii_lowercase();
            assert!(remaining.remove(&path),"unexpected member {path}");
            let mut digest=Sha256::new();
            std::io::copy(&mut zip.by_index(i).unwrap(),&mut digest).unwrap();
            if crate::hex_bytes(digest.finalize())!=maps::hash_file(&tags.join(safe_relative(&path).unwrap())).unwrap(){
                assert!(!path.ends_with(".gbxmodel"),"export modified a model provider");
                changed.push(path);
            }
        }
        assert!(remaining.is_empty() && !changed.is_empty());
        assert_eq!(maps::hash_file(&tags.join(tag)).unwrap(),before);
        assert_eq!(maps::hash_file(&map).unwrap(),inspection.sha256);
        assert!(!output.path().join("tag-exchanges").join(format!(".model-copy-{job}")).exists());
        println!("H1A Blood Gulch ZIP: {} links, {} changed tags, {} members",bindings.len(),changed.len(),index.entries.len());
    }

    #[test]
    #[ignore = "requires the local CE maps, Invader and guarded QA workspace"]
    fn installed_ce_weapon_exchange() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().parent().unwrap();
        let maps_dir = root.join("Runtimes/Halo Custom Edition/maps");
        let work = std::env::var_os("SPARK_GENERATED_ROOT").expect("use guarded Cargo");
        let output = tempfile::tempdir_in(work).unwrap();
        let tools = Toolchain {
            invader_directory: Some(root.join("tools/invader")),
            resource_directory: Some(maps_dir.clone()),
            h1a_directory: None,
            base_tags_directory: None,
        };
        let open = |name: &str| {
            let path = maps_dir.join(format!("{name}.map"));
            let inspection = maps::inspect_map(&path, Some(&maps_dir)).unwrap();
            let mut project = Project::new(name);
            project.source = Some(project::Source {
                audio_resources: None, original_path: path.clone(), preserved_path: path,
                sha256: inspection.sha256.clone(), cache_version: inspection.header.version,
                engine: inspection.header.engine.clone(), scenario_path: format!("levels/test/{name}/{name}"),
                archive: None, resource_directory: Some(maps_dir.clone()),
                resource_sha256: project::resource_hashes(&maps_dir).unwrap(),
            });
            (project, inspection)
        };
        let (source, inspection) = open("bloodgulch");
        let (target, _) = open("beavercreek");
        let tag = inspection.tags.iter().find(|tag| tag.class=="weap" &&
            tag.path.replace('\\',"/").eq_ignore_ascii_case("weapons/pistol/pistol")).unwrap();
        let new_id = || uuid::Uuid::new_v4().to_string();
        let started=std::time::Instant::now();
        let receipt = extract_selected_tag(&source, &inspection, &tools, output.path(), &new_id(),
            tag.id, Arc::new(AtomicBool::new(false)), |_| {}).unwrap();
        println!("Cold pistol extraction took {:?}",started.elapsed());
        let converted=extract_tag_as(&source,&inspection,&tools,output.path(),&new_id(),tag.id,Some("scen"),Arc::new(AtomicBool::new(false)), |_| {}).unwrap();
        assert_eq!(converted.requested_tag,r"weapons\pistol\pistol.scenery");
        let copy=stage_into_project(&target,output.path(),&converted.job_id,&new_id()).unwrap();
        assert!(copy.tag_root.join("weapons/pistol/pistol.scenery").is_file());
        assert!(copy.tag_root.join("weapons/pistol/pistol.weapon").is_file());
        let cancel=AtomicBool::new(false);
        let binding=crate::native_asset_imports::prepare(&target,&source,&inspection,&converted,&tools,output.path(),&new_id(),tag.id,&cancel,|_|{}).unwrap();
        assert_eq!(binding.tag_class,"scen");
        let mut placed=target.clone();
        placed.native_asset_imports.push(binding.clone());
        let staged_tags=output.path().join("converted-build");
        let files=crate::native_asset_imports::stage(output.path(),&placed,&staged_tags).unwrap();
        assert_eq!(files.len(),binding.file_count);
        assert!(files.contains_key(&format!("{}.scenery",binding.native_path)));
        assert!(!files.keys().any(|p|p.ends_with(".weapon")||p.ends_with(".projectile")));
        assert!(files.len()<converted.files.len());
        let package=archive_selected(output.path(),&source,&converted.job_id,&tools,&new_id(),&cancel,|_|{}).unwrap();
        assert_eq!(crate::archive::inventory(&package).unwrap().entries.len(),binding.file_count);
        assert_eq!(archive_selected(output.path(),&source,&converted.job_id,&tools,&new_id(),&cancel,|_|{}).unwrap(),package);
        assert!(archive_selected(output.path(),&target,&converted.job_id,&tools,&new_id(),&cancel,|_|{}).is_err());
        // An existing recipient-edited file is never replaced on another export.
        fs::write(&package,b"changed test package").unwrap();
        assert!(archive_selected(output.path(),&source,&converted.job_id,&tools,&new_id(),&cancel,|_|{}).is_err());
        assert_eq!(fs::read(&package).unwrap(),b"changed test package");
        println!("Invader scenery import retained {} of {} export tags",files.len(),converted.files.len());
        let relative=crate::native_asset_imports::root_file(&binding).unwrap();
        let working=archive_working(output.path(),&placed,&staged_tags,&relative,&files[&relative],
            &tools,&new_id(),&cancel,|_|{}).unwrap();
        let entries=crate::archive::inventory(&working).unwrap().entries;
        assert_eq!(entries.len(),binding.file_count);
        assert!(entries.iter().any(|item|item.name==relative));
        assert!(archive_working(output.path(),&placed,&staged_tags,&relative,&"0".repeat(64),
            &tools,&new_id(),&cancel,|_|{}).is_err());
        // Reproduce the kit's generic model link only in the disposable build.
        // The CE export must refuse it. MCC may repair the ZIP copy alone.
        let edit=build::tool_path(&tools,"invader-edit").unwrap();
        let edit_id=new_id();
        let runner=Runner{id:&edit_id,project:&placed.id,cancel:&cancel,event:&|_|{}};
        let staged=staged_tags.to_string_lossy().into_owned();
        let tag=relative.replace('/',"\\");
        let model=runner.run(&edit,&["-t".into(),staged.clone(),"-G".into(),"model".into(),tag.clone()],
            output.path(),"fixture",1).unwrap();
        let generic=format!("{}.model",model.trim().strip_suffix(".gbxmodel").unwrap());
        runner.run(&edit,&["-t".into(),staged,"-S".into(),"model".into(),generic,tag],
            output.path(),"fixture",2).unwrap();
        let object=staged_tags.join(safe_relative(&relative).unwrap());
        let before=maps::hash_file(&object).unwrap();
        assert_ne!(before,files[&relative]);
        assert!(archive_working(output.path(),&placed,&staged_tags,&relative,&before,
            &tools,&new_id(),&cancel,|_|{}).is_err());
        let mut kit=placed.clone();
        kit.source.as_mut().unwrap().cache_version=13;
        let repair_id=new_id();
        let repaired=archive_working(output.path(),&kit,&staged_tags,&relative,&before,
            &tools,&repair_id,&cancel,|_|{}).unwrap();
        let (mut zip,index)=crate::archive::open_checked(&repaired).unwrap();
        assert_eq!(index.entries.len(),binding.file_count);
        for (i,entry) in index.entries.iter().enumerate() {
            use sha2::{Digest,Sha256};
            let mut digest=Sha256::new();
            std::io::copy(&mut zip.by_index(i).unwrap(),&mut digest).unwrap();
            let hash=crate::hex_bytes(digest.finalize());
            if entry.name==relative {assert_ne!(hash,before);}
            else {assert_eq!(hash,files[&entry.name]);}
        }
        drop(zip);
        assert_eq!(maps::hash_file(&object).unwrap(),before);
        assert!(!output.path().join("tag-exchanges").join(format!(".model-copy-{repair_id}")).exists());
        let disposable=output.path().join("asset-imports").join(&target.id).join(&binding.id)
            .join("tags").join(safe_relative(&relative).unwrap());
        assert_eq!(maps::hash_file(&disposable).unwrap(),files[&relative]);
        fs::remove_file(&disposable).unwrap();
        crate::native_asset_imports::restore_from_extraction(output.path(),&placed,&binding,&tools,
            &new_id(),&cancel,&converted,|_|{}).unwrap();
        assert_eq!(maps::hash_file(&disposable).unwrap(),files[&relative]);
        assert!(crate::native_asset_imports::reusable_import(&target,&source,&inspection,&binding,output.path()).unwrap().is_some());
        assert!(receipt.files.iter().any(|file|file.path.ends_with(".projectile")));
        let staged = stage_into_project(&target, output.path(), &receipt.job_id, &new_id()).unwrap();
        assert_eq!(receipt.inventory(&staged.tag_root).unwrap().0, receipt.files);
        // CE609 permits a separate fixed-size scenery edit, never a binary weapon merge.
        let mut edited = source.clone();
        edited.scene = inspection.objects.clone();
        let scenery = inspection.tags.iter().find(|t| t.class == "scen" && !t.external &&
            t.fields.iter().any(|f| f.key == "bounding-radius")).unwrap();
        let radius = scenery.fields.iter().find(|f| f.key == "bounding-radius").unwrap();
        let expected = (radius.value.as_f64().unwrap() + 0.125) as f32;
        edited.tag_edits.push(project::TagEdit {
            tag_id: scenery.id, field_key: radius.key.clone(), value: serde_json::json!(expected),
        });
        let plan = crate::smart_edit::analyze(&edited, &inspection).unwrap();
        assert!(plan.direct_blockers.is_empty(), "{:?}", plan.direct_blockers);
        let render=scenery.fields.iter().find(|f|f.key=="render-bounding-radius").unwrap().value.as_f64().unwrap() as f32;
        assert_eq!(plan.cells.len(), 1 + usize::from(render < expected));
        let bytes = crate::smart_edit::read_direct_source(&edited).unwrap();
        let copy = crate::smart_edit::apply(&bytes, &plan.cells).unwrap();
        assert!(crate::smart_edit::verify_footprint(&bytes, &copy, &plan.cells).unwrap() > 0);
        let path = output.path().join("bloodgulch.map");
        fs::write(&path, copy).unwrap();
        let reopened = maps::inspect_map(&path, Some(&maps_dir)).unwrap();
        let changed = reopened.tags.iter().find(|t| t.id == scenery.id && t.path == scenery.path).unwrap();
        let actual = changed.fields.iter().find(|f| f.key == radius.key).unwrap();
        assert_eq!(actual.value.as_f64().unwrap() as f32, expected);
        let reopened_render=changed.fields.iter().find(|f|f.key=="render-bounding-radius").unwrap();
        assert_eq!(reopened_render.value.as_f64().unwrap() as f32,render.max(expected));
        for p in [&source, &target] {
            let original=p.source.as_ref().unwrap();
            assert_eq!(maps::hash_file(&original.original_path).unwrap(), original.sha256);
        }
        println!("CE weapon verified {} files, {} bytes",receipt.files.len(),receipt.total_bytes);
    }

    #[test]
    fn class_and_path_are_strict(){
        assert_eq!(tag_query("weapons\\pistol\\pistol","weap").unwrap().0,"weapons\\pistol\\pistol.weapon");
        assert_eq!(tag_query("textures\\rock","bitm").unwrap().0,"textures\\rock.bitmap");
        assert!(tag_query("..\\outside","weap").is_err());
        assert!(tag_query("weapons\\rocket*","weap").is_err());
        assert!(tag_query("weapons\\pistol","????").is_err());
    }
    #[test]
    fn receipts_reject_wrong_identity_and_path(){
        let root=tempfile::tempdir().unwrap();
        let job_id=uuid::Uuid::new_v4().to_string();
        let folder=root.path().join("tag-exchanges").join(&job_id);
        fs::create_dir_all(folder.join("tags")).unwrap();
        let test_path=folder.join("tags").join("test.weapon");
        fs::write(&test_path,b"fixture-tag-bytes").unwrap();
        let (files,total)=inventory(&folder.join("tags")).unwrap();
        let mut receipt=TagExtractReceipt{input_compatibility:None,
            status:"extracted-unverified-import".into(),job_id:job_id.clone(),
            source_sha256:"ab".repeat(32),source_project_id:uuid::Uuid::new_v4().to_string(),
            source_engine:"halo1-fixture".into(),source_version:7,requested_tag:"test.weapon".into(),
            tag_root:folder.join("tags"),receipt_path:folder.join("extraction-receipt.json"),
            files,total_bytes:total,notice:"test".into(),
        };
        fs::write(&receipt.receipt_path,serde_json::to_vec(&receipt).unwrap()).unwrap();
        assert_eq!(load_receipt(root.path(),&job_id).unwrap().files.len(),1);
        receipt.tag_root=root.path().join("outside");
        fs::write(&receipt.receipt_path,serde_json::to_vec(&receipt).unwrap()).unwrap();
        assert!(load_receipt(root.path(),&job_id).is_err());
    }
    #[test]
    fn large_mcc_scenario_receipts_keep_asset_and_classic_limits() {
        assert!(extraction_file_limit(13, "world.scenario") >= 8_330);
        assert_eq!(extraction_file_limit(609, "world.scenario"), 4_096);
        assert_eq!(extraction_file_limit(13, "prop.scenery"), 4_096);
        assert_eq!(extraction_receipt_byte_limit(13, "world.scenario"), 4 * 1024 * 1024);
        assert_eq!(extraction_receipt_byte_limit(609, "world.scenario"), 2 * 1024 * 1024);
        assert_eq!(extraction_receipt_byte_limit(13, "prop.scenery"), 2 * 1024 * 1024);
    }

    #[test]
    fn inventories_bounded_source(){
        let dir=tempfile::tempdir().unwrap();
        fs::write(dir.path().join("thing.weapon"),b"safe").unwrap();
        let (found,total)=inventory(dir.path()).unwrap();
        assert_eq!(total,4);
        assert_eq!(found.len(),1);
    }
    #[test]
    fn cross_project_staging_preserves_bytes_and_rejects_tampering_and_overwrite(){
        let root=tempfile::tempdir().unwrap();
        let job=uuid::Uuid::new_v4().to_string();let folder=root.path().join("tag-exchanges").join(&job);
        fs::create_dir_all(folder.join("tags/weapons")).unwrap();
        let bytes=b"synthetic standalone tag transfer fixture - not playable Halo content";
        fs::write(folder.join("tags/weapons/test.weapon"),bytes).unwrap();
        let(files,total)=inventory(&folder.join("tags")).unwrap();
        let receipt=TagExtractReceipt{input_compatibility:None,status:"extracted-unverified-import".into(),job_id:job.clone(),source_sha256:"ab".repeat(32),source_project_id:uuid::Uuid::new_v4().to_string(),source_engine:"Test engine".into(),source_version:7,requested_tag:"weapons\\test.weapon".into(),tag_root:folder.join("tags"),receipt_path:folder.join("extraction-receipt.json"),files,total_bytes:total,notice:"Synthetic transfer test".into()};
        fs::write(&receipt.receipt_path,serde_json::to_vec(&receipt).unwrap()).unwrap();
        let cache=root.path().join("target.map");fs::write(&cache,b"immutable target identity fixture").unwrap();
        let mut target=Project::new("Target transfer test");target.source=Some(project::Source{audio_resources:None,original_path:cache.clone(),preserved_path:cache.clone(),sha256:maps::hash_file(&cache).unwrap(),cache_version:7,engine:"Test engine".into(),scenario_path:"fixture".into(),archive:None,resource_directory:None,resource_sha256:Default::default()});
        let id=uuid::Uuid::new_v4().to_string();let staged=stage_into_project(&target,root.path(),&job,&id).unwrap();
        assert_eq!(staged.status,"staged-not-merged");assert_eq!(fs::read(staged.tag_root.join("weapons/test.weapon")).unwrap(),bytes);
        assert!(stage_into_project(&target,root.path(),&job,&id).is_err());
        fs::write(folder.join("tags/weapons/test.weapon"),b"changed").unwrap();
        let rejected=uuid::Uuid::new_v4().to_string();assert!(stage_into_project(&target,root.path(),&job,&rejected).is_err());
        assert!(!root.path().join("tag-imports").join(&target.id).join(rejected).exists());
        assert_eq!(fs::read(&cache).unwrap(),b"immutable target identity fixture");
        assert_eq!(fs::read(staged.tag_root.join("weapons/test.weapon")).unwrap(),bytes);
    }
}
