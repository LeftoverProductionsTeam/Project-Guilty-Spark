//! Source-aware integration with separately installed Baboon. No upstream parser,
//! definitions, executable or native tag extension is bundled with Spark.
use crate::{invalid, maps, reject_links, safe_relative, Result, SparkError};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::OnceLock,
};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Kit {
    pub game: &'static str,
    pub names: &'static [&'static str],
    pub flag: &'static str,
    pub family: &'static str,
}
pub const KITS: &[Kit] = &[
    Kit {
        game: "haloce_mcc",
        names: &["HCEEK", "H1EK"],
        flag: "-HCEEK",
        family: "halo1",
    },
    Kit {
        game: "halo2_mcc",
        names: &["H2EK"],
        flag: "-H2EK",
        family: "halo2",
    },
    Kit {
        game: "halo3_mcc",
        names: &["H3EK"],
        flag: "-H3EK",
        family: "halo3",
    },
    Kit {
        game: "halo3odst_mcc",
        names: &["H3ODSTEK"],
        flag: "-H3ODSTEK",
        family: "halo3Odst",
    },
    Kit {
        game: "haloreach_mcc",
        names: &["HREK"],
        flag: "-HREK",
        family: "haloReach",
    },
    Kit {
        game: "halo4_mcc",
        names: &["H4EK"],
        flag: "-H4EK",
        family: "halo4",
    },
    Kit {
        game: "halo2amp_mcc",
        names: &["H2AMPEK", "H2AEK"],
        flag: "-H2AMPEK",
        family: "halo2",
    },
];
pub fn kit(id: &str) -> Result<&'static Kit> {
    KITS.iter().find(|k|k.game==id || k.names.iter().any(|n|n.eq_ignore_ascii_case(id)))
        .ok_or_else(||SparkError::Invalid("This Baboon route requires supported loose MCC editing-kit tags; legacy compiled .map caches and game containers need a different workflow".into()))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DefinitionSet {
    file_count: usize,
    sha256: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Profile {
    version: String,
    exe_sha256: String,
    release_url: String,
    definition_sets: BTreeMap<String, DefinitionSet>,
}
fn profile() -> &'static Profile {
    static PROFILE: OnceLock<Profile> = OnceLock::new();
    PROFILE.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../../docs/fixtures/c37-baboon-profile.json"
        ))
        .expect("Reviewed Baboon release metadata")
    })
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Installation {
    pub directory: PathBuf,
    pub executable: PathBuf,
    pub executable_sha256: String,
    pub version: String,
    pub game: String,
    pub definition_files: BTreeMap<String, String>,
    pub definitions_sha256: String,
    pub release_url: String,
}
pub fn inspect(directory: &Path, game: &str) -> Result<Installation> {
    let kit = kit(game)?;
    reject_links(directory)?;
    let root = fs::canonicalize(directory)?;
    let executable = root.join("Baboon.exe");
    reject_links(&executable)?;
    let meta = fs::metadata(&executable)?;
    if !meta.is_file() || meta.len() > 128 * 1024 * 1024 {
        return invalid(
            "Select an ordinary installed Baboon.exe from the verified portable release",
        );
    }
    let executable_sha256 = maps::hash_file(&executable)?;
    if executable_sha256 != profile().exe_sha256 {
        return invalid(format!("This Baboon executable is not the reviewed Windows {} build. Set up the official verified release; an executable name alone does not establish compatibility",profile().version));
    }
    let expected = profile().definition_sets.get(kit.game).ok_or_else(|| {
        SparkError::Invalid("No verified Baboon definition set for this editing kit".into())
    })?;
    let definitions = root.join("definitions").join(kit.game);
    reject_links(&definitions)?;
    let mut files = BTreeMap::new();
    for entry in fs::read_dir(&definitions)? {
        let path = entry?.path();
        reject_links(&path)?;
        if path.extension().and_then(|p| p.to_str()) != Some("json") {
            continue;
        }
        if !path.is_file() || fs::metadata(&path)?.len() > 8 * 1024 * 1024 || files.len() >= 2048 {
            return invalid("Baboon definitions exceed the reviewed native schema bounds");
        }
        let relative = path
            .strip_prefix(&root)
            .map_err(|_| SparkError::Invalid("Definition escaped its installation".into()))?
            .to_string_lossy()
            .replace('\\', "/");
        safe_relative(&relative)?;
        files.insert(relative, maps::hash_file(&path)?);
    }
    let mut digest = Sha256::new();
    for (path, hash) in &files {
        digest.update(path.as_bytes());
        digest.update([0]);
        digest.update(hash.as_bytes());
        digest.update(b"\n");
    }
    let definitions_sha256 = crate::hex_bytes(digest.finalize());
    if files.len() != expected.file_count || definitions_sha256 != expected.sha256 {
        return invalid("Baboon's required definitions are missing or differ from the reviewed release. Restore its matching definitions folder before editing these tags");
    }
    Ok(Installation {
        directory: root,
        executable,
        executable_sha256,
        version: profile().version.clone(),
        game: kit.game.into(),
        definition_files: files,
        definitions_sha256,
        release_url: profile().release_url.clone(),
    })
}
fn copy_verified(input: &Path, output: &Path, hash: &str) -> Result<()> {
    reject_links(input)?;
    if maps::hash_file(input)? != hash {
        return invalid(
            "The installed Baboon package changed before the handoff; inspect it again",
        );
    }
    fs::create_dir_all(output.parent().unwrap())?;
    let mut target = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(output)?;
    std::io::copy(&mut fs::File::open(input)?, &mut target)?;
    drop(target);
    if maps::hash_file(output)? != hash {
        return invalid("Baboon portable instance did not match the verified installation");
    }
    Ok(())
}
/// Isolate per-map kit context and recovery state using Baboon's own documented
/// portable preference mode. Never repoint or overwrite the user's preferences.
pub fn prepare_instance(
    installation: &Installation,
    output: &Path,
    kit_root: &Path,
) -> Result<PathBuf> {
    let fresh = inspect(&installation.directory, &installation.game)?;
    if fresh.executable_sha256 != installation.executable_sha256
        || fresh.definitions_sha256 != installation.definitions_sha256
    {
        return invalid("Baboon installation changed after inspection");
    }
    reject_links(kit_root)?;
    let kit_root = fs::canonicalize(kit_root)?;
    if !kit_root.join("tags").is_dir() {
        return invalid("Prepare a complete isolated native tags folder before launching Baboon");
    }
    reject_links(
        output
            .parent()
            .ok_or_else(|| SparkError::Invalid("Missing portable instance parent".into()))?,
    )?;
    let parent = fs::canonicalize(output.parent().unwrap())?;
    if parent.starts_with(&installation.directory) || parent.starts_with(&kit_root) {
        return invalid(
            "The portable editor must be outside its installed package and native kit source tree",
        );
    }
    if output.exists() {
        return invalid("A portable Baboon instance already owns that folder; preserve it and create a fresh session");
    }
    fs::create_dir(output)?;
    let executable = output.join("Baboon.exe");
    copy_verified(
        &installation.executable,
        &executable,
        &installation.executable_sha256,
    )?;
    for (relative, hash) in &installation.definition_files {
        copy_verified(
            &installation.directory.join(safe_relative(relative)?),
            &output.join(safe_relative(relative)?),
            hash,
        )?;
    }
    let prefs = serde_json::json!({"first_run_complete":true,"check_updates_on_startup":false,"reopen_previous_session":false,"editing_kit_profiles":[{"id":"bab00000-0000-4000-8000-000000000000","name":"Spark working copy","game":installation.game,"root":kit_root,"read_only":false,"git_tracked":false}]});
    crate::project::atomic_write(
        &output.join("prefs.json"),
        &serde_json::to_vec_pretty(&prefs)?,
        false,
    )?;
    Ok(executable)
}
pub fn launch_arguments(game: &str, tags: &Path, tag: &Path) -> Result<Vec<String>> {
    let kit = kit(game)?;
    reject_links(tags)?;
    reject_links(tag)?;
    let tags = fs::canonicalize(tags)?;
    let tag = fs::canonicalize(tag)?;
    if !tag.starts_with(&tags)
        || !tag.is_file()
        || tag.extension().and_then(|p| p.to_str()) == Some("map")
    {
        return invalid("Baboon can open a supported loose tag inside this configured kit; a compiled cache is not a tag source");
    }
    let relative = tag
        .strip_prefix(&tags)
        .unwrap()
        .to_string_lossy()
        .replace('\\', "/");
    safe_relative(&relative)?;
    use std::io::Read;
    let mut header = [0u8; 64];
    fs::File::open(&tag)?.read_exact(&mut header)?;
    if &header[60..64] != b"blam" && &header[60..64] != b"BLAM" && &header[60..64] != b"MALB" {
        return invalid("Selected file has no supported native loose-tag header; extract/build a matching tag source first");
    }
    // Absolute paths fail closed if Baboon selects a different configured kit.
    // A relative weapon path also present in the SDK could open the SDK original.
    Ok(vec![kit.flag.into(), tag.to_string_lossy().into_owned()])
}

// Read only the metadata and header. No native tag payload is interpreted or written.
// Camden Smallwood, definitions 7706dfb22ff2d436561c264f0e2d469987877f0d (_meta.json)
// and blam-tags 124280ab83f8f69fa73e79dd7363fe14a27c7929 (classic.rs, file.rs).
#[derive(Deserialize)]
struct GroupIndex {
    game:String,
    tag_index:BTreeMap<String,String>,
}

#[derive(Serialize)]
pub struct SourceMatch {
    pub index:usize,
    pub relative:String,
    pub status:&'static str,
}

fn header_matches(header:&[u8;64],group:&str,halo2:bool)->bool {
    let mut code=[b' ';4];
    if group.is_empty() || group.len()>4 || !group.is_ascii(){return false;}
    code[..group.len()].copy_from_slice(group.as_bytes());
    if halo2 {
        code.reverse();
        return &header[60..64]==b"!MLB" && header[36..40]==code && header[44..48]==64u32.to_le_bytes();
    }
    match &header[60..64] {
        b"BLAM"=>header[48..52]==code,
        b"MALB"=>{code.reverse();header[48..52]==code},
        _=>false,
    }
}

fn check_source(root:&Path,groups:&GroupIndex,index:usize,class:&str,path:&str)->SourceMatch {
    use std::io::Read;
    let mut row=SourceMatch{index,relative:String::new(),status:"unknown"};
    let Some((code,extension))=groups.tag_index.get_key_value(class)
        .or_else(||groups.tag_index.get_key_value(&format!("{class:<4}"))) else {return row;};
    row.status="unsafe";
    if safe_relative(path).is_err() || extension.is_empty() ||
        !extension.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'){return row;}
    let relative=format!("{path}.{extension}");
    let Ok(local)=safe_relative(&relative) else {return row;};
    let file=root.join(local);
    row.relative=relative;
    if reject_links(&file).is_err(){return row;}
    row.status="unreadable";
    match fs::metadata(&file) {
        Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{row.status="missing";return row;},
        Ok(meta) if meta.is_file()=>{},
        _=>return row,
    }
    let Ok(mut input)=fs::File::open(file) else {return row;};
    let mut header=[0;64];
    if input.read_exact(&mut header).is_ok() {
        row.status=if header_matches(&header,code,groups.game=="halo2_mcc"){"matched"}else{"mismatch"};
    }
    row
}

fn source_root(root:&Path)->Result<()> {
    reject_links(root)?;
    if !root.is_dir() || !root.file_name().and_then(|n|n.to_str()).is_some_and(|n|n.eq_ignore_ascii_case("tags")) {
        return invalid("Choose the editing kit's tags folder.");
    }
    Ok(())
}

pub fn check_sources(installation:&Installation,root:&Path,rows:Vec<(usize,String,String)>)->Result<Vec<SourceMatch>> {
    if !matches!(installation.game.as_str(),"halo2_mcc"|"halo3_mcc"|"halo3odst_mcc") {
        return invalid("Choose an MCC Halo 2, Halo 3 or ODST editing kit.");
    }
    source_root(root)?;
    let key=format!("definitions/{}/_meta.json",installation.game);
    let meta=installation.directory.join(safe_relative(&key)?);
    reject_links(&meta)?;
    let mut bytes=Vec::new();
    std::io::Read::read_to_end(&mut std::io::Read::take(fs::File::open(meta)?,(8<<20)+1),&mut bytes)?;
    if installation.definition_files.get(&key)!=Some(&crate::hex_bytes(Sha256::digest(&bytes))) {
        return invalid("Baboon definitions changed. Reconnect the verified installation.");
    }
    let groups:GroupIndex=serde_json::from_slice(&bytes)?;
    if groups.game!=installation.game {return invalid("Wrong game definition set.");}
    Ok(rows.into_iter().map(|(index,class,path)|check_source(root,&groups,index,&class,&path)).collect())
}

// External blam-tag-shell Windows build dc74b7d4c39a427f5616104dada4b81a55af8edb.
// Read verbs address selected sources. Only Spark-owned staging files may receive block edits.
pub const SHELL_SHA:&str="31eaa7cf54f638096e3dc8a7b7b8405e26e6173b636fa35786a9630194029b07";
pub struct SourceReader {
    groups:GroupIndex,
    root:PathBuf,
    pub arguments:Vec<String>,
}

#[derive(Deserialize)]
struct ShellLink {field_path:String,reference:String}
#[derive(Serialize)]
pub struct SourceLink {
    pub field:String,
    pub reference:String,
    pub class:String,
    pub path:String,
    pub status:&'static str,
}

#[derive(Deserialize,Serialize,Debug)]
pub struct SourceReplacement{
    pub field:String,
    pub class:String,
    pub path:String,
    pub sha:String,
}

pub fn verify_references(before:&[SourceLink],after:&[SourceLink],edits:&[SourceReplacement])->Result<()>{
    if edits.is_empty()||before.len()!=after.len(){return invalid("The number of references changed unexpectedly.");}
    let mut changes=BTreeMap::new();
    for edit in edits{
        if changes.insert(&edit.field,edit).is_some(){return invalid("Choose one replacement per field.");}
    }
    let mut before:Vec<_>=before.iter().collect();
    let mut after:Vec<_>=after.iter().collect();
    before.sort_by(|a,b|a.field.cmp(&b.field));
    after.sort_by(|a,b|a.field.cmp(&b.field));
    for (a,b) in before.into_iter().zip(after){
        if a.field!=b.field||a.class!=b.class{return invalid("The reference order or type changed unexpectedly.");}
        if let Some(edit)=changes.remove(&a.field){
            if a.class!=edit.class||b.status!="matched"||!b.path.replace('/',"\\").eq_ignore_ascii_case(&edit.path.replace('/',"\\")){
                return invalid(format!("The saved reference at {} does not match the selected tag.",a.field));
            }
        }else if a.reference!=b.reference{
            return invalid(format!("An unrelated reference changed at {}.",a.field));
        }
    }
    if !changes.is_empty(){return invalid("A selected reference no longer exists.");}
    Ok(())
}

fn header_group(header:&[u8;64],halo2:bool)->Result<String> {
    let start=if halo2 {36}else{48};
    let mut bytes=[0u8;4];
    bytes.copy_from_slice(&header[start..start+4]);
    if halo2 || &header[60..]==b"MALB" {bytes.reverse();}
    let code=std::str::from_utf8(&bytes).map_err(|_|SparkError::Invalid("Invalid source tag group.".into()))?;
    if !header_matches(header,code,halo2) || !code.is_ascii() || code.chars().any(char::is_control) {
        return invalid("This header does not match the selected editing kit.");
    }
    Ok(code.trim_end().to_owned())
}

#[derive(Deserialize)]
pub struct BlockEdit {
    pub action:String,
    pub indices:Vec<usize>,
}

impl BlockEdit {
    pub fn next_count(&self,count:usize)->Result<usize>{
        match (self.action.as_str(),self.indices.as_slice()) {
            ("add",[])=>count.checked_add(1),
            ("insert",[i]) if *i<=count=>count.checked_add(1),
            ("duplicate",[i]) if *i<count=>count.checked_add(1),
            ("delete",[i]) if *i<count=>Some(count-1),
            ("clear",[]) if count>0=>Some(0),
            ("swap"|"move",[a,b]) if *a<count && *b<count && a!=b=>Some(count),
            _=>None,
        }.ok_or_else(||SparkError::Invalid("Block entry no longer exists or the action is invalid.".into()))
    }
}

#[derive(Serialize,Deserialize,Debug,PartialEq,Clone)]
pub struct NamedBit{bit:u32,name:String,set:bool}

#[derive(Serialize,Deserialize,Debug,PartialEq,Clone)]
#[serde(tag="kind",rename_all="lowercase")]
pub enum KitOptions{
    Enum{path:String,current:Option<i64>,options:Vec<String>},
    Flags{path:String,options:Vec<NamedBit>},
}

#[derive(Deserialize,Debug)]
pub struct ChoiceEdit{pub field:String,pub index:usize,pub enabled:Option<bool>}

impl KitOptions{
    pub fn read(text:&str,field:&str)->Result<Self>{
        let parsed:Self=serde_json::from_str(text)?;
        let path=match &parsed{Self::Enum{path,..}|Self::Flags{path,..}=>path};
        if path!=field{return invalid("The kit returned choices for another field.");}
        Ok(parsed)
    }

    // The caller provides only an option index. Resolve names from the verified shell.
    pub fn apply(&mut self,change:&ChoiceEdit)->Result<Vec<String>>{
        match self{
            Self::Enum{path,current,options} if change.field==*path&&change.enabled.is_none()&&change.index<options.len()=>{
                *current=Some(change.index as i64);
                Ok(vec!["set".into(),path.clone(),change.index.to_string()])
            }
            Self::Flags{path,options} if change.field==*path&&change.enabled.is_some()=>{
                let bit=u32::try_from(change.index).map_err(|_|SparkError::Invalid("Invalid flag.".into()))?;
                let Some(pos)=options.iter().position(|item|item.bit==bit) else{return invalid("Unknown flag.")};
                let name=options[pos].name.clone();
                if name.is_empty()||name.starts_with('-')||name.chars().any(char::is_control)
                    ||options.iter().enumerate().any(|(i,item)|i!=pos&&(item.bit==bit||item.name.eq_ignore_ascii_case(&name))){
                    return invalid("This flag has no unique selectable name. The source is unchanged.");
                }
                options[pos].set=change.enabled==Some(true);
                Ok(vec!["flag".into(),path.clone(),name,if options[pos].set{"on".into()}else{"off".into()}])
            }
            _=>invalid("Choose a value listed for this field in the current kit."),
        }
    }
}

// Blam Tag Shell check and data-diff emit separate, typed JSON arrays.
#[derive(Deserialize,Serialize,Debug)]
#[serde(tag="kind",rename_all="snake_case")]
pub enum ReviewRow {
    Enum{path:String,detail:String},
    Flag{path:String,detail:String},
    Real{path:String,detail:String},
    Changed{path:String,a:String,b:String},
    OnlyInA{path:String,a:String},
    OnlyInB{path:String,b:String},
}
pub fn review_rows(json:&str,comparison:bool)->Result<Vec<ReviewRow>> {
    let rows:Vec<ReviewRow>=serde_json::from_str(json)?;
    for row in &rows {
        if matches!(row,ReviewRow::Changed{..}|ReviewRow::OnlyInA{..}|ReviewRow::OnlyInB{..})!=comparison {
            return invalid("Unexpected tag review format. Check the Blam Tag Shell version.");
        }
    }
    Ok(rows)
}

pub fn check_bitmap_export(path:&Path,dds:bool)->Result<()>{
    use std::io::Read;
    let mut file=fs::File::open(path)?;
    let size=file.metadata()?.len();
    if size==0{return invalid("No embedded artwork was found. Choose a source bitmap with pixel data.");}
    let mut header=[0u8;8];
    file.read_exact(&mut header)?;
    if !bitmap_header(header,size,dds){
        return invalid("The exported image has an incomplete or unexpected header. No file was saved.");
    }
    Ok(())
}

// The shell emits either one color plate/image or a zero-based sequence.
pub fn write_bitmap_archive(output:&mut fs::File,folder:&Path,input:&Path,dds:bool)->Result<()>{
    let images=bitmap_images(folder,input,dds)?;
    write_artwork(output,&images)
}

fn write_artwork(output:&mut fs::File,images:&[PathBuf])->Result<()> {
    let members=images.iter().map(|path|{
        let entry=path.file_name().and_then(|v|v.to_str())
            .ok_or_else(||SparkError::Invalid("Invalid archive filename.".into()))?;
        Ok((entry,path.as_path(),maps::hash_file(path)?))
    }).collect::<Result<Vec<_>>>()?;
    crate::archive::write_source_members(output,members.iter().map(|(name,path,hash)|(*name,*path,hash.as_str())),||false)
}

fn bitmap_images(folder:&Path,input:&Path,dds:bool)->Result<Vec<PathBuf>>{
    let stem=input.file_stem().and_then(|s|s.to_str())
        .ok_or_else(||SparkError::Invalid("Missing bitmap name.".into()))?;
    safe_relative(stem)?;
    let ext=if dds{"dds"}else{"tif"};
    let single=folder.join(format!("{stem}.{ext}"));
    let sequence=folder.join(stem);
    reject_links(folder)?;
    if fs::read_dir(folder)?.collect::<std::io::Result<Vec<_>>>()?.len()!=1 {
        return invalid("Expected a single color plate or image sequence. Check the tag for embedded artwork.");
    }
    let images=if single.try_exists()?{
        vec![single]
    }else{
        reject_links(&sequence)?;
        let count=fs::read_dir(&sequence)?.collect::<std::io::Result<Vec<_>>>()?.len();
        if count<2{return invalid("Incomplete bitmap sequence. No archive was saved.");}
        (0..count).map(|i|sequence.join(format!("{i}.{ext}"))).collect()
    };
    for path in &images {
        reject_links(path)?;
        if !path.is_file(){return invalid("Missing image in the bitmap sequence. No archive was saved.");}
        check_bitmap_export(path,dds)?;
    }
    Ok(images)
}

fn bitmap_header(header:[u8;8],size:u64,dds:bool)->bool{
    let word=[header[4],header[5],header[6],header[7]];
    let value=u32::from_le_bytes(word);
    if dds{return &header[..4]==b"DDS " && value==124 && size>128;}
    let offset=match &header[..4]{
        b"II*\x00"=>value,
        b"MM\x00*"=>u32::from_be_bytes(word),
        _=>return false,
    };
    offset>=8 && u64::from(offset)+6<=size
}

#[derive(Serialize,Deserialize,Debug)]
pub struct AnimationCatalog{
    count:usize,
    unresolved:usize,
    parent:Option<String>,
    animations:Vec<AnimationClip>,
}

#[derive(Serialize,Deserialize,Debug)]
struct AnimationClip{
    index:usize,
    name:Option<String>,
    r#type:Option<String>,
    frame_count:i16,
    node_count:u8,
    blob_size:usize,
}

impl AnimationCatalog{
    pub fn parse(json:&str)->Result<Self>{
        let data:Self=serde_json::from_str(json)?;
        if data.count!=data.animations.len()||data.unresolved>data.count
            ||data.animations.iter().enumerate().any(|(i,a)|i!=a.index){
            return invalid("The animation list is inconsistent. Reopen the source graph.");
        }
        Ok(data)
    }

    pub fn export_count(&self,index:Option<usize>)->Result<usize>{
        let count=self.animations.iter().filter(|a|a.blob_size>0&&index.map_or(true,|i|i==a.index)).count();
        if count==0{return invalid("No stored frames for this selection. Check parent graphs and missing resources.");}
        Ok(count)
    }
}

pub fn write_animations(output:&mut fs::File,folder:&Path,input:&Path,expected:usize)->Result<()>{
    let stem=input.file_stem().and_then(|s|s.to_str()).ok_or_else(||SparkError::Invalid("Missing graph name.".into()))?;
    safe_relative(stem)?;
    let dir=folder.join(stem).join("animations");
    reject_links(&dir)?;
    let mut paths=Vec::new();
    for item in fs::read_dir(dir)?{
        let item=item?;
        let path=item.path();
        reject_links(&path)?;
        let ext=path.extension().and_then(|s|s.to_str()).unwrap_or("").to_ascii_uppercase();
        if !matches!(ext.as_str(),"JMA"|"JMM"|"JMT"|"JMZ"|"JMO"|"JMR"|"JMW"|"JMOX"|"JMRX")
            ||!item.file_type()?.is_file()||item.metadata()?.len()==0{
            return invalid("Unexpected or empty animation output. No archive was saved.");
        }
        safe_relative(path.file_name().and_then(|s|s.to_str()).unwrap_or(""))?;
        paths.push(path);
    }
    if expected==0||paths.len()!=expected{return invalid("The extracted clip count changed. Try exporting a single animation.");}
    paths.sort();
    write_artwork(output,&paths)
}

pub fn write_geometry(output:&mut fs::File,folder:&Path,group:&str,expected:usize)->Result<usize>{
    reject_links(folder)?;
    let mut paths=Vec::new();
    for item in fs::read_dir(folder)?{
        let item=item?;
        let path=item.path();
        reject_links(&path)?;
        safe_relative(path.file_name().and_then(|s|s.to_str()).unwrap_or(""))?;
        let ext=path.extension().and_then(|s|s.to_str()).unwrap_or("").to_ascii_lowercase();
        let allowed=match group{
            "scnr"|"sbsp"=>ext=="ass",
            "hlmt"=>ext=="ass"||ext=="jms",
            "mode"|"coll"|"phmo"=>ext=="jms",
            _=>false,
        };
        if !allowed||!item.file_type()?.is_file()||item.metadata()?.len()==0{
            return invalid("Unexpected or empty geometry output. No archive was saved.");
        }
        paths.push(path);
    }
    if expected==0||paths.len()!=expected{
        return invalid(format!("Expected {expected} geometry files but found {}. Check linked tags before exporting.",paths.len()));
    }
    paths.sort();
    write_artwork(output,&paths)?;
    Ok(paths.len())
}

pub fn schema_name(name:&str)->bool{
    !name.is_empty()&&name.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_')
}

/// Inspect only the staged manifest. The shell handles mesh and skin decoding.
pub fn gltf_companion(original:&Path,staged:&Path)->Result<Option<(PathBuf,u64)>>{
    if !original.extension().and_then(|v|v.to_str()).is_some_and(|v|v.eq_ignore_ascii_case("gltf")){
        return Ok(None);
    }
    #[derive(Deserialize)]
    struct Manifest { buffers:Vec<Buffer> }
    #[derive(Deserialize)]
    struct Buffer { uri:Option<String>, #[serde(rename="byteLength")] size:u64 }
    let manifest:Manifest=serde_json::from_reader(std::io::BufReader::new(fs::File::open(staged)?))?;
    let mut companion=None;
    for buffer in manifest.buffers{
        let Some(uri)=buffer.uri else{return invalid("A glTF buffer has no source. Export a GLB instead.")};
        if uri.starts_with("data:"){continue;}
        if companion.is_some(){return invalid("Multiple external buffers require an embedded GLB export.");}
        let bin=crate::asset_sources::matching_bin(original,&uri,buffer.size)?;
        companion=Some((bin,buffer.size));
    }
    Ok(companion)
}

pub fn gltf_arguments(input:&Path,output:&Path)->Result<Vec<String>>{
    if !input.is_absolute()||input.parent()!=output.parent()||output.extension().and_then(|e|e.to_str())!=Some("jms")
        ||!input.extension().and_then(|e|e.to_str()).is_some_and(|e|e.eq_ignore_ascii_case("glb")||e.eq_ignore_ascii_case("gltf")){
        return invalid("Choose a GLB or glTF render model.");
    }
    let path=|p:&Path|p.to_str().map(str::to_owned).ok_or_else(||SparkError::Invalid("Choose a Unicode path.".into()));
    Ok(vec!["gltf-to-jms".into(),path(input)?,path(output)?,"--metres".into(),"--split".into()])
}

pub fn jms_kind(group:&str)->Result<(&'static str,&'static str)>{
    match group{
        "mode"=>Ok(("jms-to-render","render_model")),
        "coll"=>Ok(("jms-to-collision","collision_model")),
        "phmo"=>Ok(("jms-to-physics","physics_model")),
        _=>invalid("Choose render, collision or physics geometry."),
    }
}

pub fn collision_report_passed(report:&str)->bool{
    report.lines().any(|line|line.trim()=="1 collision_model(s) checked, 1 clean")
        &&report.lines().any(|line|{
            let Some((pair,_))=line.trim().split_once(" rays agreed") else{return false};
            let Some((hits,total))=pair.split_once('/') else{return false};
            hits==total&&hits.parse::<u64>().is_ok_and(|n|n>0)
        })
}

fn reference_slots(schema:&serde_json::Value,scope:&str,fields:&[serde_json::Value],links:&[SourceLink])->Vec<SourceLink>{
    use serde_json::Value;
    // deps retains Guerilla markup. The resolver compares cleaned names, so
    // only issue an ordinal if the walker will emit it again on readback.
    fn clean(name:&str)->&str{
        name.split(['&','#',':','[','{','*','!','^','|']).next().unwrap_or("").trim_end()
    }
    fn segment(s:&Value,index:usize)->Option<String>{
        let fields=s["fields"].as_array()?;
        let visible=|f:&Value| (!matches!(f["type"].as_str()?, "pad"|"useless_pad"|"skip"|"explanation"|"unknown")).then_some(());
        let f=fields.get(index)?;
        visible(f)?;
        let name=f["name"].as_str()?;
        let key=clean(name);
        if key.is_empty()||name.contains(['/','[',']',':'])||name.chars().any(char::is_control)
            ||name.rsplit_once('#').is_some_and(|(_,suffix)|suffix.parse::<usize>().is_ok()){return None;}
        let mut duplicate=false;
        for (i,other) in fields.iter().enumerate(){
            if i==index||visible(other).is_none(){continue;}
            let Some(raw)=other["name"].as_str() else{continue};
            if clean(raw)==key{
                if raw!=name{return None;}
                duplicate=true;
            }
        }
        Some(if duplicate{format!("{name}#{index}")}else{name.to_owned()})
    }
    fn unique<'a>(s:&'a Value,name:&str)->Option<&'a Value>{
        let fields=s["fields"].as_array()?;
        let key=clean(name);
        let mut matches=fields.iter().enumerate().filter(|(_,f)|f["name"].as_str().is_some_and(|n|clean(n)==key))
            .filter(|(i,_)|segment(s,*i).as_deref()==Some(name));
        let (_,field)=matches.next()?;
        matches.next().is_none().then_some(field)
    }
    fn structure<'a>(schema:&'a Value,scope:&str)->Option<(&'a Value,String)>{
        let block=schema["block"].as_str()?;
        let mut s=&schema["structs"][schema["blocks"][block]["struct"].as_str()?];
        let mut path=String::new();
        if scope.is_empty(){return Some((s,path));}
        for part in scope.split('/'){
            let (name,index)=if let Some((name,i))=part.split_once('['){
                (name,Some(i.strip_suffix(']')?.parse::<usize>().ok()?))
            }else{(part,None)};
            // Inspection navigates by clean labels, but deps reports the
            // original names of every ancestor, including markup and indices.
            let mut candidates=s["fields"].as_array()?.iter().enumerate().filter_map(|(i,f)|{
                let raw=f["name"].as_str()?;
                if clean(raw)!=clean(name){return None;}
                let address=segment(s,i)?;
                let ordinal=&address[raw.len()..];
                (address==name||format!("{}{ordinal}",clean(raw))==name).then_some((f,address))
            });
            let (field,address)=candidates.next()?;
            if candidates.next().is_some(){return None;}
            if !path.is_empty(){path.push('/');}
            path.push_str(&address);
            if let Some(i)=index{path.push_str(&format!("[{i}]"));}
            let key=field["definition"].as_str()?;
            let next=match (field["type"].as_str()?,index.is_some()){
                ("struct",false)=>key,
                ("block",true)=>schema["blocks"][key]["struct"].as_str()?,
                ("array",true)=>schema["arrays"][key]["struct"].as_str()?,
                _=>return None,
            };
            s=&schema["structs"][next];
        }
        Some((s,path))
    }
    let mut rows=Vec::new();
    let mut stack=vec![(scope.to_owned(),fields)];
    while let Some((scope,items))=stack.pop(){
        let Some((s,prefix))=structure(schema,&scope) else{continue};
        let Some(layout)=s["fields"].as_array() else{continue};
        let count=layout.iter().position(|f|f["type"]=="terminator").unwrap_or(layout.len());
        let aligned=count==items.len()&&layout.iter().zip(items).all(|(a,b)|
            a["name"].as_str().unwrap_or("")==b["name"].as_str().unwrap_or(""));
        for (index,item) in items.iter().enumerate(){
            if !item["fields"].is_array()&&!item["elements"].is_array()&&item.get("value")!=Some(&Value::Null){continue;}
            let Some(raw)=item["name"].as_str() else{continue};
            let (name,field)=if aligned{
                let Some(name)=segment(s,index) else{continue};
                (name,&layout[index])
            }else{
                // Older shells may omit padding. Retain unique names only.
                let Some(field)=unique(s,raw) else{continue};
                (raw.to_owned(),field)
            };
            let path=if prefix.is_empty(){name.clone()}else{format!("{prefix}/{name}")};
            if let Some(nested)=item["fields"].as_array(){stack.push((path,nested.as_slice()));continue;}
            if let Some(array)=item["elements"].as_array(){
                for(i,element)in array.iter().enumerate(){
                    if let Some(children)=element.as_array(){stack.push((format!("{path}[{i}]"),children.as_slice()));}
                }
                continue;
            }
            if item.get("value")!=Some(&Value::Null)||links.iter().any(|l|l.field==path){continue;}
            if field["type"]!="tag_reference"{continue;}
            let Some(allowed)=field["definition"]["allowed"].as_array() else{continue};
            for group in allowed.iter().filter_map(Value::as_str){
                let class=group.trim_end();
                if class.is_empty()||class.len()>4{continue;}
                rows.push(SourceLink{field:path.clone(),class:class.into(),reference:class.into(),path:String::new(),status:"unset"});
            }
        }
    }
    rows
}

#[derive(Serialize,Debug)]
pub struct ImportSources{
    files:BTreeMap<String,u64>,
    omitted:usize,
    pub bytes:u64,
}

impl ImportSources{
    pub fn parse(text:&str)->Result<Self>{
        let mut files=BTreeMap::new();
        let mut seen=std::collections::BTreeSet::new();
        let mut bytes=0u64;
        let mut omitted=0;
        if text.trim()=="import-info `files` block is empty"{return invalid("This tag has no embedded source files.");}
        let mut lines=text.lines();
        let summary=lines.next_back().unwrap_or_default();
        if !lines.next().is_some_and(|s|s.starts_with("tag built ")){return invalid("Unrecognized source manifest.");}
        for (i,line) in lines.enumerate(){
            let Some((name,record))=line.strip_prefix(&format!("  [{i:>3}] ")).and_then(|s|s.rsplit_once(" (")) else{
                return invalid("Unexpected embedded file order or name.");
            };
            let Some((sizes,checksum))=record.strip_suffix(')').and_then(|s|s.split_once(" bytes, checksum=")) else{
                return invalid("Missing embedded file size.");
            };
            let Some((packed,size))=sizes.split_once('/').and_then(|(a,b)|Some((a.parse::<u64>().ok()?,b.parse::<u64>().ok()?))) else{
                return invalid("Invalid embedded file size.");
            };
            if checksum.len()!=8||u32::from_str_radix(checksum,16).is_err(){return invalid("Invalid embedded checksum.");}
            let name=name.replace('\\',"/");
            let name=if name.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)&&name.get(1..3)==Some(":/"){
                &name[3..]
            }else{&name};
            safe_relative(name)?;
            if name.split('/').any(|p|p.trim()!=p)||!seen.insert(name.to_lowercase()){
                return invalid("Duplicate or ambiguous source filename. Nothing was extracted.");
            }
            if packed==0{omitted+=1;continue;}
            bytes=bytes.checked_add(size).ok_or_else(||SparkError::Invalid("Source sizes overflowed.".into()))?;
            files.insert(name.to_owned(),size);
        }
        if !summary.starts_with(&format!("{} files: 0 written ",seen.len())){return invalid("Incomplete source manifest.");}
        if files.is_empty(){return invalid("This tag records source names but stores no file data.");}
        Ok(Self{files,bytes,omitted})
    }

    pub fn budget(&self)->u64{crate::storage::estimate_copy(self.files.len(),self.bytes)}

    pub fn write_zip(&self,root:&Path,report:&str,output:&mut fs::File)->Result<()>{
        let expected=format!("{} files: {} written (0 not matching their recorded size or checksum), 0 failed, 0 refused, {} stored no bytes;",
            self.files.len()+self.omitted,self.files.len(),self.omitted);
        if !report.lines().last().is_some_and(|s|s.starts_with(&expected))||crate::storage::estimate_tree(root)?!=self.budget(){
            return invalid("The recovered files did not match their recorded sizes or checksums. No archive was saved.");
        }
        let mut inputs=Vec::new();
        for(name,size)in &self.files{
            let path=root.join(safe_relative(name)?);
            reject_links(&path)?;
            if !path.is_file()||fs::metadata(&path)?.len()!=*size{return invalid(format!("Missing or incomplete source: {name}"));}
            let hash=maps::hash_file(&path)?;
            inputs.push((name.as_str(),path,hash));
        }
        crate::archive::write_source_members(output,inputs.iter().map(|(name,path,hash)|(*name,path.as_path(),hash.as_str())),||false)
    }
}

impl SourceReader {
    pub fn import_info_arguments(&self,folder:Option<&Path>)->Result<Vec<String>>{
        let mut args=vec!["--game".to_owned(),self.groups.game.clone(),"extract-import-info".into(),self.arguments[3].clone()];
        if let Some(dir)=folder{
            reject_links(dir)?;
            if fs::read_dir(dir)?.next().is_some(){return invalid("Recovery requires an empty temporary folder.");}
            args.extend(["--output".into(),dir.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode path.".into()))?.into()]);
        }else{args.push("--list".into());}
        Ok(args)
    }

    pub fn empty_references(&self,exe:&Path,scope:&str,fields:&[serde_json::Value],links:&[SourceLink])->Result<Vec<SourceLink>>{
        let ext=self.input().extension().and_then(|s|s.to_str()).ok_or_else(||SparkError::Invalid("Missing source class.".into()))?;
        let file=exe.with_file_name("definitions").join(&self.groups.game).join(format!("{ext}.json"));
        reject_links(&file)?;
        let schema:serde_json::Value=serde_json::from_reader(std::io::BufReader::new(fs::File::open(file)?))?;
        let Some(group)=schema["tag"].as_str() else{return invalid("Missing schema class.");};
        if self.groups.tag_index.get(group).map(String::as_str)!=Some(ext){return invalid("Wrong source class definition.");}
        let mut slots=reference_slots(&schema,scope,fields,links);
        slots.retain_mut(|slot|{
            if let Some(label)=self.groups.tag_index.get(&slot.class).or_else(||self.groups.tag_index.get(&format!("{:<4}",slot.class))){
                slot.reference=label.clone();
                true
            }else{false}
        });
        Ok(slots)
    }

    pub fn geometry_arguments(&self,group:&str,folder:&Path)->Result<Vec<String>>{
        reject_links(folder)?;
        if !matches!(group,"hlmt"|"scnr"|"sbsp"|"mode"|"coll"|"phmo")
            ||self.groups.tag_index.get(group).map(String::as_str)!=self.input().extension().and_then(|s|s.to_str())
            ||fs::read_dir(folder)?.next().is_some(){
            return invalid("Choose a geometry source and an empty extraction location.");
        }
        let output=folder.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode path.".into()))?;
        Ok(vec!["--game".into(),self.groups.game.clone(),"extract-geometry".into(),
            self.arguments[3].clone(),"--flat".into(),"--output".into(),output.into()])
    }

    pub fn geometry_sources(&self,group:&str,json:&str)->Result<(usize,BTreeMap<PathBuf,String>)>{
        let mut pins=BTreeMap::new();
        let mut count=0;
        let mut render=false;
        for link in self.resolve(json)?{
            let class=link.class.as_str();
            if matches!(link.status,"unsafe"|"unknown"){
                return invalid(format!("Check the source reference at {} before extracting geometry.",link.field));
            }
            let field=link.field.trim_start_matches('/').replace('_'," ");
            let expected=match (group,field.as_str()){
                ("hlmt","render model")=>"mode",
                ("hlmt","collision model")=>"coll",
                ("hlmt","physics model")=>"phmo",
                ("scnr",f) if f.starts_with("structure bsps[")&&f.ends_with("/structure bsp")=>"sbsp",
                ("scnr",f) if f.starts_with("structure bsps[")&&f.ends_with("/structure lighting info")=>"stli",
                _=>continue,
            };
            if class!=expected{return invalid(format!("Wrong geometry class at {}.",link.field));}
            if link.status!="matched"{
                return invalid(format!("Restore {} in the selected kit before extracting geometry.",link.reference));
            }
            let ext=&self.groups.tag_index[class];
            let path=self.root.join(safe_relative(&format!("{}.{ext}",link.path))?);
            if !pins.contains_key(&path){pins.insert(path.clone(),maps::hash_file(&path)?);}
            if class=="mode"{render=true;}
            if class!="stli"{count+=1;}
        }
        if group=="hlmt"&&!render{return invalid("Restore the render model for its skeleton, or export collision and physics tags directly.");}
        if count==0{return invalid("No linked geometry found. Check the source dependencies.");}
        Ok((count,pins))
    }

    pub fn animation_arguments(&self,export:Option<(&Path,Option<usize>)>)->Result<Vec<String>>{
        if self.input().extension().and_then(|v|v.to_str())!=Some("model_animation_graph"){
            return invalid("Choose a model animation graph.");
        }
        let mut args=vec!["--game".into(),self.groups.game.clone()];
        if let Some((folder,index))=export{
            reject_links(folder)?;
            if folder.extension().is_some()||fs::read_dir(folder)?.next().is_some(){
                return invalid("Animation extraction needs an empty temporary folder.");
            }
            args.extend(["extract-animation".into(),self.arguments[3].clone()]);
            if let Some(i)=index{args.push(i.to_string());}
            args.extend(["--format".into(),"jma".into(),"--output".into(),
                folder.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode path.".into()))?.into()]);
        }else{
            args.extend(["list-animations".into(),self.arguments[3].clone(),"--json".into()]);
        }
        Ok(args)
    }
    pub fn data_arguments(&self,field:&str,stage:&Path)->Result<Vec<String>>{
        self.inspect_arguments(field)?;
        if field.is_empty()||!stage.is_absolute()||stage.extension().and_then(|x|x.to_str())!=Some("bin")||stage==self.input(){
            return invalid("Select an embedded data field and a separate binary file.");
        }
        let out=stage.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode output path.".into()))?;
        Ok(vec!["--game".into(),self.groups.game.clone(),"extract-data".into(),self.arguments[3].clone(),
            field.into(),"--output".into(),out.into()])
    }

    pub fn bitmap_arguments(&self,stage:&Path,sequence:Option<bool>)->Result<Vec<String>>{
        if let Some(dds)=sequence {
            if self.input().extension().and_then(|v|v.to_str())!=Some("bitmap")
                || !stage.is_dir() || stage.extension().is_some() || fs::read_dir(stage)?.next().is_some(){
                return invalid("Choose a bitmap and an empty extraction location.");
            }
            let output=stage.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode image path.".into()))?;
            return Ok(vec!["--game".into(),self.groups.game.clone(),"extract-bitmap".into(),
                self.arguments[3].clone(),"--output".into(),output.into(),"--format".into(),
                (if dds{"dds"}else{"tif"}).into()]);
        }
        if self.input().extension().and_then(|v|v.to_str())!=Some("bitmap")
            || !matches!(stage.extension().and_then(|v|v.to_str()),Some("dds"|"tif")){
            return invalid("Select a source bitmap and a TIFF or DDS output.");
        }
        let output=stage.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode image path.".into()))?;
        Ok(vec!["--game".into(),self.groups.game.clone(),"extract-bitmap".into(),
            self.arguments[3].clone(),"--output".into(),output.into()])
    }

    pub fn layout_arguments(&self,other:&Self)->Result<Vec<String>>{
        if ![self,other].iter().all(|r|matches!(r.groups.game.as_str(),"halo3_mcc"|"halo3odst_mcc"))
            ||self.input()==other.input()||self.input().extension()!=other.input().extension(){
            return invalid("Choose another Halo 3 or ODST source tag of the same type.");
        }
        // Embedded layouts are self-describing. Never force one kit's schema on the other.
        Ok(vec!["layout-diff".into(),other.arguments[3].clone(),self.arguments[3].clone()])
    }

    pub fn review_arguments(&self,original:Option<&Self>)->Result<Vec<String>> {
        let mut args=vec!["--game".to_owned(),self.groups.game.clone()];
        if let Some(before)=original {
            if self.groups.game!=before.groups.game || self.input().extension()!=before.input().extension()
                || self.input()==before.input() {
                return invalid("Choose another source tag of the same game and class.");
            }
            args.extend(["data-diff".into(),before.arguments[3].clone(),self.arguments[3].clone()]);
        }else{
            // Do not permit unchecked paths inside source references to select directories.
            // Dependency existence uses check_source with the vetted game index separately.
            args.extend(["check".into(),self.arguments[3].clone(),"--only".into(),"enum,flag,real".into()]);
        }
        args.push("--json".into());
        Ok(args)
    }

    pub fn input(&self)->&Path {Path::new(&self.arguments[3])}

    pub fn verify_staged_group(&self,stage:&Path,group:&str)->Result<()>{
        use std::io::Read;
        reject_links(stage)?;
        let mut header=[0;64];
        fs::File::open(stage)?.read_exact(&mut header)?;
        if header_group(&header,self.groups.game=="halo2_mcc")?!=group.trim_end(){
            return invalid("The edited tag changed class. No copy was published.");
        }
        Ok(())
    }

    pub fn reference_arguments(&self,stage:&Path,links:&[SourceLink],edit:&SourceReplacement)->Result<(Vec<String>,PathBuf)>{
        let mut found=links.iter().filter(|link|link.field==edit.field);
        let Some(link)=found.next() else{return invalid("Reopen the source to refresh its links.")};
        if found.next().is_some()||link.class!=edit.class||edit.field.is_empty()
            ||stage==self.input()||!stage.is_absolute()||stage.extension()!=self.input().extension(){
            return invalid("Choose a unique reference and a replacement of the same type.");
        }
        self.inspect_arguments(&edit.field)?;
        let target=check_source(&self.root,&self.groups,0,&edit.class,&edit.path);
        if target.status!="matched"{return invalid(format!("Restore the selected tag for {}.",edit.field));}
        let path=self.root.join(safe_relative(&target.relative)?);
        if maps::hash_file(&path)?!=edit.sha{return invalid("The selected replacement changed. Choose it again.");}
        let copy=stage.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode output path.".into()))?;
        Ok((vec!["--game".into(),self.groups.game.clone(),"set".into(),copy.into(),
            edit.field.clone(),target.relative],path))
    }

    pub fn options_arguments(&self,field:&str)->Result<Vec<String>>{
        if field.is_empty(){return invalid("Select a field first.");}
        self.inspect_arguments(field)?;
        Ok(vec!["--game".into(),self.groups.game.clone(),"options".into(),self.arguments[3].clone(),field.into(),"--json".into()])
    }

    pub fn block_arguments(&self,stage:&Path,field:&str,count:usize,edit:Option<&BlockEdit>)->Result<Vec<String>>{
        if stage==self.input() || !stage.is_absolute() || stage.extension()!=self.input().extension() || field.is_empty(){
            return invalid("Choose a separate working copy of the same tag type.");
        }
        self.inspect_arguments(field)?;
        let mut args=vec!["--game".to_owned(),self.groups.game.clone(),"block".to_owned(),
            stage.to_str().ok_or_else(||SparkError::Invalid("Invalid tag copy path.".into()))?.to_owned(),field.to_owned()];
        if let Some(edit)=edit {
            edit.next_count(count)?;
            args.push(edit.action.clone());
            args.extend(edit.indices.iter().map(usize::to_string));
        }else{
            args.extend(["count".into(),"--json".into()]);
        }
        Ok(args)
    }

    // A picked loose tag can be the starting point before any cache exists.
    // Resolve the class from its native header, then require the definition
    // index to map it back to the exact file selected by the creator.
    pub fn from_file(exe:&Path,game:&str,file:&Path)->Result<(Self,PathBuf,String,String)> {
        use std::io::Read;
        reject_links(file)?;
        let root=file.ancestors().skip(1).find(|p|p.file_name().and_then(|s|s.to_str())
            .is_some_and(|s|s.eq_ignore_ascii_case("tags")))
            .ok_or_else(||SparkError::Invalid("Choose a loose file inside the editing kit's tags folder.".into()))?;
        if !file.is_file() || file.extension().is_none(){return invalid("Choose a source tag file.");}
        let relative=file.strip_prefix(root).map_err(|_|SparkError::Invalid("Missing tags folder.".into()))?
            .with_extension("");
        let name=relative.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode tag path.".into()))?;
        let mut header=[0;64];
        fs::File::open(file)?.read_exact(&mut header)?;
        let class=header_group(&header,game=="Halo 2 · MCC")?;
        let reader=Self::prepare(exe,root,game,&class,name)?;
        if fs::canonicalize(file)?!=fs::canonicalize(&reader.arguments[3])? {
            return invalid("This file extension does not match its native tag group.");
        }
        Ok((reader,root.to_owned(),class,name.to_owned()))
    }

    fn verified_groups(exe:&Path,root:&Path,game:&str)->Result<GroupIndex> {
        let (kit,digest)=match game {
            "Halo 2 · MCC"=>("halo2_mcc","0e5cab973ca6a175ec56aae57e2ab55acff797aeac6dead8ff523e2461a88801"),
            "Halo 3"=>("halo3_mcc","e66772cdda570b6a7c57da8ff023846371e921bc5f09424ff64072ce9c657597"),
            "Halo 3: ODST"=>("halo3odst_mcc","caade75941cce18b56b5d67d6b6151a15bf0dca64c63ea2b5537bd5238f9aa0f"),
            _=>return invalid("Select a Halo 2, Halo 3 or ODST MCC tag."),
        };
        source_root(root)?;
        reject_links(exe)?;
        if exe.file_name().and_then(|n|n.to_str())!=Some("blam-tag-shell.exe")
            || fs::metadata(exe)?.len()!=8843264 || maps::hash_file(exe)?!=SHELL_SHA {
            return invalid("Choose blam-tag-shell.exe from the reviewed Windows build dc74b7d. No program was started.");
        }
        let meta=exe.parent().ok_or_else(||SparkError::Invalid("Missing tool folder".into()))?
            .join("definitions").join(kit).join("_meta.json");
        reject_links(&meta)?;
        let mut bytes=Vec::new();
        std::io::Read::read_to_end(&mut std::io::Read::take(fs::File::open(meta)?,(8<<20)+1),&mut bytes)?;
        if crate::hex_bytes(Sha256::digest(&bytes))!=digest {
            return invalid("Restore the matching definitions folder beside Blam Tag Shell.");
        }
        let groups:GroupIndex=serde_json::from_slice(&bytes)?;
        if groups.game!=kit {return invalid("Wrong shell definitions for this game.");}
        Ok(groups)
    }

    pub fn available_schemas(exe:&Path,root:&Path,game:&str)->Result<BTreeMap<String,String>>{
        let groups=Self::verified_groups(exe,root,game)?;
        let dir=exe.with_file_name("definitions").join(&groups.game);
        let mut result=BTreeMap::new();
        for (class,ext) in groups.tag_index{
            if !schema_name(&ext){continue;}
            let file=dir.join(format!("{ext}.json"));
            if file.is_file()&&reject_links(&file).is_ok(){
                result.insert(ext,class.trim_end().to_owned());
            }
        }
        Ok(result)
    }

    pub fn creation_target(exe:&Path,root:&Path,game:&str,class:&str,stage:&Path)->Result<Self>{
        let groups=Self::verified_groups(exe,root,game)?;
        reject_links(stage)?;
        let ext=stage.extension().and_then(|s|s.to_str()).unwrap_or("");
        let mapped=groups.tag_index.get(class).or_else(||groups.tag_index.get(&format!("{class:<4}")));
        if !schema_name(ext)||mapped.map(String::as_str)!=Some(ext)
            ||!stage.starts_with(root)||stage.try_exists()?{
            return invalid("The kit does not support this output or the destination is occupied.");
        }
        let schema=exe.with_file_name("definitions").join(&groups.game).join(format!("{ext}.json"));
        reject_links(&schema)?;
        if !schema.is_file(){return invalid("Restore the matching tag definition beside Blam Tag Shell.");}
        let name=stage.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode output path.".into()))?;
        Ok(Self{root:root.to_owned(),arguments:vec!["--game".into(),groups.game.clone(),
            "deps".into(),name.into(),"--json".into()],groups})
    }

    pub fn creation_arguments(&self,class:&str,input:Option<&Path>,instances:bool)->Result<Vec<String>>{
        let ext=self.input().extension().and_then(|s|s.to_str()).unwrap_or("");
        let mut args=vec!["--game".to_owned(),self.groups.game.clone()];
        if let Some(file)=input{
            if class!="sbsp"{return self.jms_arguments(class,file);}
            reject_links(file)?;
            if !matches!(self.groups.game.as_str(),"halo3_mcc"|"halo3odst_mcc")
                ||ext!="scenario_structure_bsp"||!file.is_file()
                ||!file.extension().and_then(|v|v.to_str()).is_some_and(|v|v.eq_ignore_ascii_case("ass")){
                return invalid("Choose a Halo 3 or ODST structure ASS scene.");
            }
            let source=file.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode scene path.".into()))?;
            args.extend(["import".into(),source.into(),"--kind".into(),"structure".into()]);
            if !instances{args.push("--no-instanced-geometry".into());}
        }else{
            if !schema_name(ext){return invalid("Select an installed tag definition.");}
            args.extend(["new".into(),ext.into()]);
        }
        args.extend(["--output".into(),self.arguments[3].clone()]);
        Ok(args)
    }

    pub fn jms_arguments(&self,class:&str,input:&Path)->Result<Vec<String>>{
        let (verb,ext)=jms_kind(class)?;
        reject_links(input)?;
        if !input.is_file()||!input.extension().and_then(|v|v.to_str()).is_some_and(|s|s.eq_ignore_ascii_case("jms"))
            ||self.input().extension().and_then(|s|s.to_str())!=Some(ext){
            return invalid("Choose a JMS file matching the selected geometry type.");
        }
        let input=input.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode input path.".into()))?;
        Ok(vec!["--game".into(),self.groups.game.clone(),verb.into(),input.into(),"--output".into(),self.arguments[3].clone()])
    }

    pub fn prepare(exe:&Path,root:&Path,game:&str,class:&str,path:&str)->Result<Self> {
        let groups=Self::verified_groups(exe,root,game)?;
        let kit=groups.game.clone();
        let tag=check_source(root,&groups,0,class,path);
        if tag.status!="matched" {
            return invalid(format!("Cannot inspect {} ({}) in this kit. Check the source tag and game.",tag.relative,tag.status));
        }
        let input=root.join(safe_relative(&tag.relative)?);
        let name=input.to_str().ok_or_else(||SparkError::Invalid("Choose a Unicode source path.".into()))?;
        Ok(Self{groups,root:root.to_owned(),arguments:vec![
            "--game".into(),kit.into(),"deps".into(),name.into(),"--json".into()
        ]})
    }

    pub fn inspect_arguments(&self,field:&str)->Result<Vec<String>> {
        if field.starts_with('-') || field.chars().any(char::is_control)
            || (!field.is_empty() && field.split('/').any(|s|matches!(s,""|"."|".."))) {
            return invalid("Select a valid source block.");
        }
        let mut args=self.arguments.clone();
        args[2]="inspect".into();
        // The editor and dependency walker both need raw layout ordinals.
        args.push("--all".into());
        if !field.is_empty() {args.insert(4,field.into());}
        Ok(args)
    }

    pub fn resolve(&self,json:&str)->Result<Vec<SourceLink>> {
        let links:Vec<ShellLink>=serde_json::from_str(json)?;
        let mut checked=BTreeMap::new();
        let mut result=Vec::new();
        for link in links {
            let reference=link.reference;
            let target=if let Some((code,path))=reference.split_once(':') {
                self.groups.tag_index.get_key_value(code).map(|(key,_)|(key,path))
            } else {
                reference.rsplit_once('.').and_then(|(path,ext)|{
                    let mut matches=self.groups.tag_index.iter().filter(|(_,name)|name.as_str()==ext);
                    let (code,_)=matches.next()?;
                    matches.next().is_none().then_some((code,path))
                })
            };
            let (class,path,status)=if let Some((class,path))=target {
                let status=*checked.entry(reference.clone()).or_insert_with(||
                    check_source(&self.root,&self.groups,0,class,path).status);
                (class.trim_end().to_owned(),path.to_owned(),status)
            }else{(String::new(),String::new(),"unknown")};
            result.push(SourceLink{field:link.field_path,reference,class,path,status});
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn animation_selection_preserves_shell_indices_and_skips_missing_frames(){
        let raw=r#"{"count":2,"parent":"actors/base","unresolved":1,"animations":[
            {"index":0,"name":"blend","frame_count":0,"node_count":2,"blob_size":0},
            {"index":1,"name":"idle","type":"base","frame_count":15,"node_count":2,"blob_size":124}
        ]}"#;
        let data=AnimationCatalog::parse(raw).unwrap();
        assert_eq!(data.export_count(None).unwrap(),1);
        assert_eq!(data.export_count(Some(1)).unwrap(),1);
        assert!(data.export_count(Some(0)).is_err());
        assert!(data.export_count(Some(2)).is_err());
        assert!(AnimationCatalog::parse(&raw.replace("\"index\":1","\"index\":0")).is_err());
        let temp=tempfile::tempdir().unwrap();
        let dir=temp.path().join("actor").join("animations");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("idle.JMOX"),b"fixture").unwrap();
        let input=Path::new("actor.model_animation_graph");
        let mut file=tempfile::tempfile().unwrap();
        assert!(write_animations(&mut file,temp.path(),input,2).is_err());
        write_animations(&mut file,temp.path(),input,1).unwrap();
        assert!(zip::ZipArchive::new(file).unwrap().by_name("idle.JMOX").is_ok());
    }

    #[test]
    fn bitmap_sequence_requires_contiguous_images_and_accepts_single_plates(){
        let temp=tempfile::tempdir().unwrap();
        let folder=temp.path();
        let input=Path::new("metal.blue.bitmap");
        let images=||bitmap_images(folder,input,false);
        assert!(images().is_err());
        let tif=[73u8,73,42,0,8,0,0,0,0,0,0,0,0,0];
        let single=folder.join("metal.blue.tif");
        fs::write(&single,tif).unwrap();
        assert_eq!(images().unwrap(),vec![single.clone()]);
        let seq=folder.join("metal.blue");
        fs::create_dir(&seq).unwrap();
        assert!(images().is_err());
        fs::remove_file(single).unwrap();
        for i in [2,0]{fs::write(seq.join(format!("{i}.tif")),tif).unwrap();}
        assert!(images().is_err());
        fs::write(seq.join("1.tif"),tif).unwrap();
        assert_eq!(images().unwrap()[2],seq.join("2.tif"));
        let mut file=tempfile::tempfile().unwrap();
        write_bitmap_archive(&mut file,folder,input,false).unwrap();
        let mut archive=zip::ZipArchive::new(file).unwrap();
        assert_eq!(archive.len(),3);
        for i in 0..3{
            let mut bytes=Vec::new();
            std::io::Read::read_to_end(&mut archive.by_name(&format!("{i}.tif")).unwrap(),&mut bytes).unwrap();
            assert_eq!(bytes,tif);
        }
        fs::write(seq.join("1.tif"),[]).unwrap();
        assert!(images().is_err());
    }

    #[test]
    fn bitmap_export_checks_the_selected_format_and_directory_offset(){
        let tif=[73,73,42,0,8,0,0,0];
        let dds=[68,68,83,32,124,0,0,0];
        assert!(bitmap_header(tif,256,false));
        assert!(bitmap_header([77,77,0,42,0,0,0,8],256,false));
        assert!(!bitmap_header(tif,8,false));
        assert!(!bitmap_header(tif,256,true));
        assert!(bitmap_header(dds,256,true));
        assert!(!bitmap_header(dds,128,true));
        assert!(!bitmap_header(dds,256,false));
    }

    #[test]
    fn schema_choices_reject_invalid_indices_and_preserve_sibling_bits(){
        let json=r#"{"path":"items[2]/flags","kind":"flags","options":[{"name":"a","bit":0,"set":true},{"name":"b","bit":5,"set":false}]}"#;
        let field="items[2]/flags";
        let mut flags=KitOptions::read(json,field).unwrap();
        let change=ChoiceEdit{field:field.into(),index:5,enabled:Some(true)};
        assert_eq!(flags.apply(&change).unwrap(),["flag",field,"b","on"]);
        assert_eq!(flags,KitOptions::read(&json.replace("false","true"),field).unwrap());
        assert!(flags.apply(&ChoiceEdit{index:1,..change}).is_err());
        assert!(KitOptions::read(json,"other").is_err());
        let mut choices=KitOptions::read(r#"{"path":"mode","kind":"enum","current":null,"options":["a","b"]}"#,"mode").unwrap();
        let change=ChoiceEdit{field:"mode".into(),index:0,enabled:None};
        assert_eq!(choices.apply(&change).unwrap(),["set","mode","0"]);
        assert!(choices.apply(&ChoiceEdit{index:2,..change}).is_err());
    }

    #[test]
    fn shell_review_rejects_unexpected_or_incomplete_results(){
        let checks=r#"[{"kind":"real","path":"object/size","detail":"NaN"}]"#;
        assert_eq!(review_rows(checks,false).unwrap().len(),1);
        assert!(review_rows(checks,true).is_err());
        let changes=r#"[{"kind":"changed","path":"a","a":"1","b":"2"},{"kind":"only_in_a","path":"b","a":"t"},{"kind":"only_in_b","path":"c","b":"t"}]"#;
        assert_eq!(review_rows(changes,true).unwrap().len(),3);
        assert!(review_rows(changes,false).is_err());
        assert!(review_rows(r#"[{"kind":"changed","path":"a","a":"1"}]"#,true).is_err());
        assert!(review_rows("[]",false).unwrap().is_empty());
    }

    #[test]
    fn shell_block_changes_follow_the_updated_order_and_reject_bad_arguments(){
        let mut count=2;
        for (action,indices,after) in [
            ("duplicate",vec![1],3),("move",vec![2,0],3),("swap",vec![1,2],3),
            ("delete",vec![1],2),("insert",vec![1],3),("clear",vec![],0),("add",vec![],1)
        ] {
            count=BlockEdit{action:action.into(),indices}.next_count(count).unwrap();
            assert_eq!(count,after);
        }
        for (action,indices) in [("delete",vec![1]),("move",vec![0,0]),("clear",vec![0]),("--output",vec![])]{
            assert!(BlockEdit{action:action.into(),indices}.next_count(count).is_err());
        }
    }

    #[test]
    fn shell_block_writer_never_targets_the_source() {
        let root=std::env::current_dir().unwrap();
        let input=root.join("original.weapon");
        let copy=root.join("candidate.weapon");
        let reader=SourceReader{root:root.clone(),groups:GroupIndex{game:"halo3_mcc".into(),tag_index:BTreeMap::new()},
            arguments:vec!["--game".into(),"halo3_mcc".into(),"deps".into(),input.to_string_lossy().into_owned(),"--json".into()]};
        let action=BlockEdit{action:"duplicate".into(),indices:vec![0]};
        for invalid in [&input,&root.join("other.vehicle")] {
            assert!(reader.block_arguments(invalid,"attachments",1,Some(&action)).is_err());
        }
        for field in ["","--output","../name"] {
            assert!(reader.block_arguments(&copy,field,1,Some(&action)).is_err());
        }
        let args=reader.block_arguments(&copy,"attachments",1,Some(&action)).unwrap();
        assert_eq!(Path::new(&args[3]),copy);
        assert_eq!(args[4..],["attachments","duplicate","0"]);
        assert_eq!(reader.block_arguments(&copy,"attachments",2,None).unwrap()[5..],["count","--json"]);
    }

    #[test]
    fn embedded_layout_comparison_accepts_gen3_peers_without_relaxing_value_checks(){
        let source=|game:&str,path:&str|SourceReader{
            groups:GroupIndex{game:game.into(),tag_index:BTreeMap::new()},root:PathBuf::new(),
            arguments:vec!["--game".into(),game.into(),"deps".into(),path.into(),"--json".into()]
        };
        let current=source("halo3odst_mcc","current.weapon");
        let old=source("halo3_mcc","other.weapon");
        assert_eq!(current.layout_arguments(&old).unwrap(),["layout-diff","other.weapon","current.weapon"]);
        assert!(current.review_arguments(Some(&old)).is_err());
        assert!(current.layout_arguments(&current).is_err());
        assert!(current.layout_arguments(&source("halo2_mcc","other.weapon")).is_err());
        assert!(current.layout_arguments(&source("halo3_mcc","other.vehicle")).is_err());
    }

    #[test]
    fn source_inspection_is_read_only_and_limits_arguments_to_one_field_path() {
        let reader=SourceReader{
            groups:GroupIndex{game:"halo3_mcc".into(),tag_index:BTreeMap::new()},
            root:PathBuf::new(),arguments:["--game","halo3_mcc","deps","file.weapon","--json"].map(String::from).to_vec()
        };
        assert_eq!(reader.inspect_arguments("").unwrap(),["--game","halo3_mcc","inspect","file.weapon","--json","--all"]);
        assert_eq!(reader.inspect_arguments("unit/seats[3]").unwrap()[4],"unit/seats[3]");
        let out=std::env::current_dir().unwrap().join("data.bin");
        let path="unit/seats[3]/payload#2";
        assert_eq!(reader.data_arguments(path,&out).unwrap(),["--game","halo3_mcc","extract-data","file.weapon",path,"--output",out.to_str().unwrap()]);
        for bad in ["","--output","block/../data"]{assert!(reader.data_arguments(bad,&out).is_err());}
        for invalid in ["--full","../other","a//b","a\nb"] {
            assert!(reader.inspect_arguments(invalid).is_err());
        }
        assert_eq!(reader.arguments[2],"deps");
    }

    #[test]
    fn original_sources_reject_escapes_collisions_and_incomplete_results(){
        let text=r"tag built test
  [  0] C:\art\marine.JMS (10/4 bytes, checksum=01234567)
  [  1] C:\art\missing.psd (0/512 bytes, checksum=00000000)
2 files: 0 written (0 not matching their recorded size or checksum), 0 failed, 0 refused, 0 stored no bytes; 10 bytes compressed → 0 bytes decompressed";
        let sources=ImportSources::parse(text).unwrap();
        assert_eq!(sources.files["art/marine.JMS"],4);
        assert_eq!(sources.omitted,1);
        for bad in ["../escape","MARINE.jms","file:stream","NUL"]{
            assert!(ImportSources::parse(&text.replace("missing.psd",bad)).is_err());
        }
        let folder=tempfile::tempdir().unwrap();
        fs::create_dir(folder.path().join("art")).unwrap();
        fs::write(folder.path().join("art/marine.JMS"),b"test").unwrap();
        let mut file=tempfile::tempfile().unwrap();
        let report="2 files: 1 written (0 not matching their recorded size or checksum), 0 failed, 0 refused, 1 stored no bytes; 10 bytes compressed → 4 bytes decompressed";
        assert!(sources.write_zip(folder.path(),&report.replace("(0 not","(1 not"),&mut file).is_err());
        sources.write_zip(folder.path(),report,&mut file).unwrap();
        let mut archive=zip::ZipArchive::new(file).unwrap();
        assert_eq!(archive.len(),1);
        assert_eq!(archive.by_name("art/marine.JMS").unwrap().size(),4);
    }

    #[test]
    fn new_tag_and_structure_commands_keep_the_output_in_staging(){
        for bad in ["","../weapon","--help","biped.json","a:b"]{assert!(!schema_name(bad));}
        let temp=tempfile::tempdir().unwrap();
        let source=temp.path().join("world.ASS");
        fs::write(&source,b"fixture").unwrap();
        let mut reader=SourceReader{root:temp.path().to_owned(),groups:GroupIndex{
            game:"halo3_mcc".into(),tag_index:BTreeMap::new()
        },arguments:vec!["--game".into(),"halo3_mcc".into(),"deps".into(),"draft.scenario_structure_bsp".into()]};
        assert_eq!(reader.creation_arguments("sbsp",None,true).unwrap(),
            ["--game","halo3_mcc","new","scenario_structure_bsp","--output","draft.scenario_structure_bsp"]);
        let args=reader.creation_arguments("sbsp",Some(&source),false).unwrap();
        assert_eq!(args[2],"import");
        assert!(args.iter().any(|a|a=="--no-instanced-geometry"));
        assert!(!args.iter().any(|a|a=="--force"));
        assert_eq!(args.last().unwrap(),"draft.scenario_structure_bsp");
        reader.groups.game="halo2_mcc".into();
        assert!(reader.creation_arguments("sbsp",Some(&source),true).is_err());
    }

    #[test]
    fn gltf_source_admits_only_the_matching_adjacent_buffer(){
        let root=tempfile::tempdir().unwrap();
        let path=root.path().join("Landing Pad.gltf");
        let bin=path.with_extension("bin");
        fs::write(&bin,b"mesh").unwrap();
        let inspect=|uris:&[&str]|{
            let buffers=uris.iter().map(|uri|serde_json::json!({"uri":uri,"byteLength":4})).collect::<Vec<_>>();
            fs::write(&path,serde_json::json!({"buffers":buffers}).to_string()).unwrap();
            gltf_companion(&path,&path)
        };
        assert_eq!(inspect(&["data:application/octet-stream;base64,bWVzaA=="]).unwrap(),None);
        assert_eq!(inspect(&["Landing%20Pad.bin"]).unwrap(),Some((bin.clone(),4)));
        for uri in ["../Landing Pad.bin","other.bin","file:///Landing Pad.bin","..%2FLanding%20Pad.bin"]{
            assert!(inspect(&[uri]).is_err());
        }
        assert!(inspect(&["Landing Pad.bin","Landing Pad.bin"]).is_err());
        fs::write(&bin,b"bad").unwrap();
        assert!(inspect(&["Landing Pad.bin"]).is_err());
        fs::remove_file(&bin).unwrap();
        assert!(inspect(&["Landing Pad.bin"]).is_err());
    }

    #[test]
    fn gltf_render_conversion_uses_metres_and_kit_section_splitting(){
        let root=std::env::current_dir().unwrap();
        let out=root.join("mesh.jms");
        for name in ["mesh.GLB","a model.gltf"]{
            let input=root.join(name);
            let args=gltf_arguments(&input,&out).unwrap();
            assert_eq!(args,["gltf-to-jms",input.to_str().unwrap(),out.to_str().unwrap(),"--metres","--split"]);
        }
        assert!(gltf_arguments(&root.join("mesh.fbx"),&out).is_err());
        assert!(gltf_arguments(&root.join("mesh.glb"),&root.join("other/mesh.jms")).is_err());
    }

    #[test]
    fn jms_import_requires_known_outputs_and_real_collision_probes(){
        assert_eq!(jms_kind("mode").unwrap(),("jms-to-render","render_model"));
        assert_eq!(jms_kind("coll").unwrap(),("jms-to-collision","collision_model"));
        assert_eq!(jms_kind("phmo").unwrap(),("jms-to-physics","physics_model"));
        assert!(jms_kind("scnr").is_err());
        let clean="1 collision_model(s) checked, 1 clean\r\n  72/72 rays agreed (100.000%)";
        assert!(collision_report_passed(clean));
        assert!(!collision_report_passed("0 collision_model(s) checked, 0 clean"));
        for bad in ["0/0","71/72","x/x"]{
            assert!(!collision_report_passed(&clean.replace("72/72",bad)));
        }
    }

    #[test]
    fn geometry_exports_pin_lighting_and_reject_partial_or_wrong_outputs(){
        let root=tempfile::tempdir().unwrap();
        let mut index=BTreeMap::new();
        for (code,ext) in [("sbsp","scenario_structure_bsp"),("stli","scenario_structure_lighting_info"),
            ("mode","render_model"),("coll","collision_model"),("phmo","physics_model")]{
            let mut header=[0u8;64];
            header[48..52].copy_from_slice(code.as_bytes());
            header[60..64].copy_from_slice(b"BLAM");
            fs::write(root.path().join(format!("sample.{ext}")),header).unwrap();
            index.insert(code.to_owned(),ext.to_owned());
        }
        let reader=SourceReader{root:root.path().to_owned(),arguments:vec![],groups:GroupIndex{
            game:"halo3_mcc".into(),tag_index:index,
        }};
        let links=r#"[
          {"field_path":"structure bsps[0]/structure bsp","reference":"sbsp:sample"},
          {"field_path":"structure bsps[0]/structure lighting_info","reference":"stli:sample"}
        ]"#;
        let (count,pins)=reader.geometry_sources("scnr",links).unwrap();
        assert_eq!((count,pins.len()),(1,2));
        assert!(reader.geometry_sources("scnr",&links.replace("stli:sample","stli:missing")).is_err());
        assert!(reader.geometry_sources("scnr",&links.replace("sbsp:sample","mode:sample")).is_err());
        let model=r#"[
          {"field_path":"render model","reference":"mode:sample"},
          {"field_path":"collision model","reference":"coll:sample"},
          {"field_path":"physics_model","reference":"phmo:sample"}
        ]"#;
        let (count,pins)=reader.geometry_sources("hlmt",model).unwrap();
        assert_eq!((count,pins.len()),(3,3));
        let folder=tempfile::tempdir().unwrap();
        let mut file=tempfile::tempfile().unwrap();
        fs::write(folder.path().join("sample.render.ass"),b"fixture").unwrap();
        assert!(write_geometry(&mut file,folder.path(),"hlmt",count).is_err());
        for kind in ["physics","collision"]{
            fs::write(folder.path().join(format!("sample.{kind}.jms")),b"fixture").unwrap();
        }
        assert!(write_geometry(&mut file,folder.path(),"scnr",count).is_err());
        write_geometry(&mut file,folder.path(),"hlmt",count).unwrap();
        assert_eq!(zip::ZipArchive::new(file).unwrap().len(),3);
    }

    #[test]
    fn scenario_slots_reconstruct_shell_dependency_paths_from_editor_scope(){
        let mut schema=serde_json::json!({
            "block":"root","blocks":{"root":{"struct":"main"},"palette":{"struct":"entry"}},
            "structs":{"main":{"fields":[{"type":"pad"},{"name":"sound environment palette!","type":"block","definition":"palette"}]},
                "entry":{"fields":[{"name":"sound environment","type":"tag_reference","definition":{"allowed":["snde"]}}]}}
        });
        let fields=[serde_json::json!({"name":"sound environment","value":null})];
        let rows=reference_slots(&schema,"sound environment palette[2]",&fields,&[]);
        assert_eq!(rows.len(),1);
        assert_eq!(rows[0].field,"sound environment palette![2]/sound environment");
        assert_eq!(rows[0].class,"snde");
        assert!(reference_slots(&schema,"sound environment palette![2]",&fields,&rows).is_empty());
        let duplicate=schema["structs"]["main"]["fields"][1].clone();
        schema["structs"]["main"]["fields"].as_array_mut().unwrap().push(duplicate);
        assert!(reference_slots(&schema,"sound environment palette[2]",&fields,&[]).is_empty());
        assert!(reference_slots(&schema,"sound environment palette#0[2]",&fields,&[]).is_empty());
        let rows=reference_slots(&schema,"sound environment palette#2[2]",&fields,&[]);
        assert_eq!(rows[0].field,"sound environment palette!#2[2]/sound environment");
        schema["structs"]["main"]["fields"][1]["name"]=serde_json::json!("sound environment palette*");
        assert!(reference_slots(&schema,"sound environment palette#2[2]",&fields,&[]).is_empty());
    }

    #[test]
    fn empty_slots_follow_schema_scope_and_skip_ambiguous_or_populated_fields(){
        let schema=serde_json::json!({
            "block":"root","blocks":{"root":{"struct":"main"},"parts":{"struct":"part"}},
            "structs":{"main":{"fields":[{"name":"parts","type":"block","definition":"parts"}]},
                "part":{"fields":[
                    {"name":"mesh","type":"tag_reference","definition":{"allowed":["mode"]}},
                    {"name":"assigned","type":"tag_reference","definition":{"allowed":["coll"]}},
                    {"name":"unknown","type":"tag_reference","definition":{"allowed":[]}},
                    {"name":"duplicate","type":"tag_reference","definition":{"allowed":["mode"]}},
                    {"name":"duplicate","type":"tag_reference","definition":{"allowed":["phmo"]}}
                ]}
            }
        });
        let fields=serde_json::json!([
            {"name":"mesh","value":null},{"name":"assigned","value":"test.collision_model"},
            {"name":"unknown","value":null},{"name":"duplicate","value":null}
        ]);
        let items=fields.as_array().unwrap();
        let rows=reference_slots(&schema,"parts[3]",items,&[]);
        assert_eq!(rows.len(),1);
        assert_eq!(rows[0].field,"parts[3]/mesh");
        assert_eq!(rows[0].class,"mode");
        assert!(reference_slots(&schema,"parts[3]",items,&rows).is_empty());
        assert!(reference_slots(&schema,"parts[bad]",items,&[]).is_empty());
        let mut full=fields.clone();
        full.as_array_mut().unwrap().push(serde_json::json!({"name":"duplicate","value":null}));
        let mut complete=schema.clone();
        complete["structs"]["part"]["fields"].as_array_mut().unwrap().push(serde_json::json!({"type":"terminator"}));
        let rows=reference_slots(&complete,"parts[3]",full.as_array().unwrap(),&[]);
        assert_eq!(rows.len(),3);
        assert_eq!((&*rows[1].field,&*rows[1].class),("parts[3]/duplicate#3","mode"));
        assert_eq!((&*rows[2].field,&*rows[2].class),("parts[3]/duplicate#4","phmo"));
        let label="clang effect#effect that is played in the air between two players that clang with this weapon";
        complete["structs"]["part"]["fields"][0]=serde_json::json!({"name":label,"type":"tag_reference","definition":{"allowed":["snd!","effe"]}});
        full[0]["name"]=serde_json::json!(label);
        let slots=reference_slots(&complete,"parts[3]",full.as_array().unwrap(),&[]);
        assert_eq!(slots[0].field,format!("parts[3]/{label}"));
        assert_eq!(slots[1].class,"effe");
        assert!(reference_slots(&schema,"",items,&[]).is_empty());
    }

    #[test]
    fn reference_readback_requires_exact_field_class_and_unchanged_siblings(){
        let link=|field:&str,path:&str|SourceLink{field:field.into(),class:"mode".into(),
            path:path.into(),reference:format!("mode:{path}"),status:"matched"};
        let before=[link("render model","old"),link("variants[0]/model","shared")];
        let mut after=[link("render model",r"models\new"),link("variants[0]/model","shared")];
        let mut edits=[SourceReplacement{field:"render model".into(),class:"mode".into(),path:"models/new".into(),sha:String::new()}];
        verify_references(&before,&after,&edits).unwrap();
        after[1]=link("variants[0]/model","wrong");
        assert!(verify_references(&before,&after,&edits).is_err());
        after[1]=link("variants[0]/model","shared");
        after[0].status="missing";
        assert!(verify_references(&before,&after,&edits).is_err());
        after[0].status="matched";
        edits[0].class="coll".into();
        assert!(verify_references(&before,&after,&edits).is_err());
    }

    #[test]
    fn shell_references_preserve_fields_and_reject_escape_paths() {
        let root=tempfile::tempdir().unwrap();
        let reader=SourceReader{root:root.path().to_owned(),arguments:vec![],groups:GroupIndex{
            game:"halo3_mcc".into(),tag_index:BTreeMap::from([("hlmt".into(),"model".into())]),
        }};
        let mut header=[0u8;64];
        header[48..52].copy_from_slice(b"hlmt");
        header[60..64].copy_from_slice(b"BLAM");
        fs::write(root.path().join("rifle.model"),header).unwrap();
        let rows=reader.resolve(r#"[
          {"field_path":"model","reference":"rifle.model"},
          {"field_path":"alternate","reference":"hlmt:rifle"},
          {"field_path":"missing","reference":"missing.model"},
          {"field_path":"outside","reference":"../rifle.model"},
          {"field_path":"other","reference":"unmapped.test"}
        ]"#).unwrap();
        assert_eq!(rows.iter().map(|r|r.status).collect::<Vec<_>>(),
            ["matched","matched","missing","unsafe","unknown"]);
        assert_eq!(rows[1].field,"alternate");
        assert_eq!(rows[0].class,"hlmt");
        assert_eq!(rows[0].path,"rifle");
        assert!(reader.resolve(r#"[{"reference":"bad"}]"#).is_err());
    }

    #[test]
    fn source_groups_and_versions_are_not_interchangeable() {
        let mut header=[0u8;64];
        header[36..40].copy_from_slice(b"paew");
        header[44..48].copy_from_slice(&64u32.to_le_bytes());
        header[60..64].copy_from_slice(b"!MLB");
        assert!(header_matches(&header,"weap",true));
        assert_eq!(header_group(&header,true).unwrap(),"weap");
        assert!(header_group(&header,false).is_err());
        assert!(!header_matches(&header,"weap",false));
        header[48..52].copy_from_slice(b"weap");
        header[60..64].copy_from_slice(b"BLAM");
        assert!(header_matches(&header,"weap",false));
        assert!(!header_matches(&header,"weap",true));
        assert!(!header_matches(&header,"hlmt",false));
        assert_eq!(header_group(&header,false).unwrap(),"weap");
        header[48..52].copy_from_slice(b"paew");
        header[60..64].copy_from_slice(b"MALB");
        assert_eq!(header_group(&header,false).unwrap(),"weap");
        assert!(header_matches(&header,"weap",false));
    }

    #[test]
    fn definition_index_checks_sources_without_changing_them() {
        let dir=tempfile::tempdir().unwrap();
        let root=dir.path();
        let groups=GroupIndex{game:"halo3_mcc".into(),tag_index:BTreeMap::from([
            ("weap".into(),"weapon".into()),("hlmt".into(),"model".into())
        ])};
        let mut header=[0u8;64];
        header[48..52].copy_from_slice(b"weap");
        header[60..64].copy_from_slice(b"BLAM");
        fs::write(root.join("rifle.weapon"),header).unwrap();
        fs::write(root.join("rifle.model"),header).unwrap();
        let check=|group,path|check_source(root,&groups,0,group,path);
        assert_eq!(check("weap","rifle").status,"matched");
        assert_eq!(check("hlmt","rifle").status,"mismatch");
        assert_eq!(check("weap","missing").status,"missing");
        assert_eq!(check("weap","../rifle").status,"unsafe");
        assert_eq!(check("weap","C:/rifle").status,"unsafe");
        assert_eq!(check("mode","rifle").status,"unknown");
        assert_eq!(fs::read(root.join("rifle.weapon")).unwrap(),header);
    }
    #[test]
    fn kit_aliases_are_authoring_contexts_and_never_legacy_cache_or_game_protocols() {
        assert_eq!(kit("H1EK").unwrap().flag, "-HCEEK");
        assert_eq!(kit("H2AEK").unwrap().game, "halo2amp_mcc");
        for value in ["macDemo", "haloCustomEdition", "MCC", "unknown"] {
            assert!(kit(value).is_err());
        }
        assert_eq!(profile().version, "0.3.2");
        assert_eq!(profile().definition_sets["haloce_mcc"].file_count, 83);
    }
    #[test]
    fn launch_is_kit_contained_and_preserves_paths_with_spaces_as_one_argument() {
        let root = tempfile::tempdir().unwrap();
        let tags = root.path().join("tags");
        fs::create_dir(&tags).unwrap();
        let tag = tags.join("my pistol.weapon");
        let mut bytes = [0u8; 64];
        bytes[60..64].copy_from_slice(b"blam");
        fs::write(&tag, bytes).unwrap();
        let args = launch_arguments("HCEEK", &tags, &tag).unwrap();
        assert_eq!(args[0], "-HCEEK");
        assert_eq!(PathBuf::from(&args[1]), fs::canonicalize(&tag).unwrap());
        let cache = tags.join("test.map");
        fs::write(&cache, bytes).unwrap();
        assert!(launch_arguments("HCEEK", &tags, &cache).is_err());
        let outside = root.path().join("outside.weapon");
        fs::write(&outside, bytes).unwrap();
        assert!(launch_arguments("HCEEK", &tags, &outside).is_err());
        fs::write(tag, b"not a native tag").unwrap();
        assert!(launch_arguments("HCEEK", &tags, &tags.join("my pistol.weapon")).is_err());
    }
}
