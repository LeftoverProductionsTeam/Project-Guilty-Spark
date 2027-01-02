//! MCC tag directories and fixed-position object editing. Layout references: Reclaimer 36224d7a,
//! Blam/MccHalo3/CacheFileU6 and Blam/MccHaloReach/CacheFileU8.
//! No Halo 1 definitions or virtual addresses are shared with these caches.
use crate::{
    edition_maps::{Change, Layout, Placement, Property, Source},
    invalid, reject_links, Result, SparkError,
};
use serde::Serialize;
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

// Multiplayer placement layout researched from XboxChaos/Assembly scnr Halo3MCC
// fd14ef3c46135e9422966c6a64cd926fb0bd23fb. Offsets are relative to the last
// 52 bytes. Preserve parent links, marker IDs, unknown bytes and unknown flags.
#[derive(Debug, Serialize)]
pub struct PlacementField {
    title: &'static str,
    #[serde(skip)]
    offset: usize,
    #[serde(skip)]
    width: usize,
    min: i32,
    max: i32,
    decimal: bool,
    options: &'static [&'static str],
    bits: &'static [&'static str],
}
const fn number(title: &'static str, offset: usize, width: usize, min: i32, max: i32) -> PlacementField {
    PlacementField { title,offset,width,min,max,decimal:false,options:&[],bits:&[] }
}
const fn choices(title: &'static str, offset: usize, width: usize, options: &'static [&'static str]) -> PlacementField {
    PlacementField { options, ..number(title,offset,width,0,options.len() as i32-1) }
}
const fn flags(title: &'static str, offset: usize, width: usize, bits: &'static [&'static str]) -> PlacementField {
    PlacementField { bits, ..number(title,offset,width,0,(1<<bits.len())-1) }
}
const fn dimension(title: &'static str, offset: usize) -> PlacementField {
    PlacementField { decimal:true, ..number(title,offset,4,0,32768) }
}
static MULTIPLAYER: &[PlacementField] = &[
    choices("Team",6,2,&["Red","Blue","Green","Orange","Purple","Yellow","Brown","Pink","Neutral"]),
    choices("Placement",0,4,&["Either layout","Symmetric","Asymmetric"]),
    flags("Game modes",4,2,&["Capture the Flag","Slayer","Oddball","King of the Hill","Juggernaut","Territories","Assault","VIP","Infection","Target Training"]),
    number("Spawn order",8,1,-1,127),
    number("Minimum count",9,1,-1,127),
    number("Maximum count",10,1,-1,127),
    flags("Spawn rules",11,1,&["Unique spawn","Hidden at start"]),
    number("Abandonment time (seconds)",14,2,-1,32767),
    choices("Replacement",16,1,&["Game default","Never replace","Only replace"]),
    number("Teleporter channel",18,1,-1,127),
    choices("Boundary",17,1,&["None","Sphere","Cylinder","Box"]),
    dimension("Width or radius",32),
    dimension("Box length",36),
    dimension("Height above",40),
    dimension("Height below",44),
];

impl PlacementField {
    fn read(&self, data: &[u8]) -> f32 {
        let at=self.offset;
        if self.decimal { return f32::from_bits(word(data,at)); }
        let value = match self.width {
            1 if self.min<0 => data[at] as i8 as i32,
            1 => data[at] as i32,
            2 => i16::from_le_bytes([data[at],data[at+1]]) as i32,
            _ => word(data,at) as i32,
        };
        if self.bits.is_empty() {value as f32} else {(value & self.max) as f32}
    }

    fn encode(&self, value: f32) -> Result<u32> {
        if !value.is_finite() || value<self.min as f32 || value>self.max as f32 ||
            (!self.decimal && value.fract()!=0.) {
            return invalid(format!("Check {}. Use a value between {} and {}.", self.title,self.min,self.max));
        }
        Ok(if self.decimal {value.to_bits()} else {value as i32 as u32})
    }
}

#[derive(Default)]
struct StartProfile {
    weapons: Vec<(u32, String)>,
    targets: Vec<(u32, String, String)>,
    slots: Vec<(String, u16, usize, u32, String)>,
    fields: Vec<Property>,
}

// Format facts from Assembly scnr (Halo3MCC, ODSTMCC), fd14ef3c46135e9422966c6a64cd926fb0bd23fb.
// Preserve identity, folder links and opaque bytes. Only resolve local weapon references.
impl StartProfile {
    fn decode(&mut self, index: usize, row: &[u8], base: usize) {
        let name = name(&row[..32]).unwrap_or_default();
        let prefix = format!("Profile {} · {}", index + 1, name.replace(" · ", " "));
        let mut add = |field: &str, at: usize, value: f32, limit: f32, minimum_rounds, byte_count, reference| {
            self.fields.push(Property {
                label: format!("{prefix} · {field}"), offset: base + at, value, limit,
                minimum_rounds, byte_count, reference,
            });
        };
        for (slot, at) in [("Primary", 40), ("Secondary", 60)] {
            let id = word(row, at + 12);
            let class = word(row, at);
            let value = if id == u32::MAX && class == u32::MAX {
                0
            } else if class == u32::from_be_bytes(*b"weap") {
                let Some(i) = self.weapons.iter().position(|w| w.0 == id) else { continue; };
                i+1
            } else { continue };
            add(&format!("{slot} weapon"), at + 12, value as f32, self.weapons.len() as f32, None, false, Some("weap".into()));
            for (part, pos) in [("loaded", at+16), ("total", at+18)] {
                let rounds = i16::from_le_bytes([row[pos],row[pos+1]]);
                if rounds >= -1 {
                    add(&format!("{slot} {part}"), pos, rounds as f32, i16::MAX as f32, Some(-1), false, None);
                }
            }
        }
        for (label, at) in [("Health damage", 32), ("Shield damage", 36)] {
            let damage = f32::from_bits(word(row, at));
            if (0.0..=1.0).contains(&damage) {
                add(label, at, damage, 1.0, None, false, None);
            }
        }
        for (i, label) in ["Frag", "Plasma", "Spike", "Firebomb"].iter().enumerate() {
            add(&format!("{label} grenades"), 80+i, row[80+i] as f32, 255.0, Some(0), true, None);
        }
    }
}

#[derive(Serialize)]
pub struct Catalog {
    #[serde(skip)]
    references: Vec<ReferenceHit>,
    #[serde(skip)]
    profile: StartProfile,
    #[serde(skip)]
    sha: String,
    #[serde(skip)]
    slots: Vec<MaterialSlot>,
    #[serde(skip)]
    palettes: std::collections::BTreeMap<String, Vec<(u16,String)>>,
    game: &'static str,
    build: String,
    scenario: String,
    tags: Vec<(usize, String, String)>,
}

fn bad() -> SparkError {
    SparkError::Invalid(
        "Invalid MCC tag directory. Check that Steam finished installing this map.".into(),
    )
}
fn read(file: &mut File, size: u64, start: u64, len: usize) -> Result<Vec<u8>> {
    if start > size || len as u64 > size - start {
        return Err(bad());
    }
    file.seek(SeekFrom::Start(start))?;
    let mut data = vec![0; len];
    file.read_exact(&mut data)?;
    Ok(data)
}
fn word(b: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(b[at..at + 4].try_into().unwrap())
}
fn pointer(b: &[u8], at: usize) -> u64 {
    u64::from_le_bytes(b[at..at + 8].try_into().unwrap())
}
fn name(bytes: &[u8]) -> Result<String> {
    let end = bytes
        .iter()
        .take(1024)
        .position(|&c| c == 0)
        .ok_or_else(bad)?;
    Ok(String::from_utf8_lossy(&bytes[..end]).into_owned())
}

fn parse(path: &Path, editing: bool, material: Option<(usize,&str,Option<u32>)>) -> Result<Option<(Catalog, Vec<Placement>)>> {
    parse_with_refs(path,editing,material,None)
}

fn parse_with_refs(path:&Path,editing:bool,material:Option<(usize,&str,Option<u32>)>,query:Option<&ReferenceQuery>)->Result<Option<(Catalog,Vec<Placement>)>> {
    if !path
        .extension()
        .is_some_and(|v| v.eq_ignore_ascii_case("map"))
    {
        return Ok(None);
    }
    reject_links(path)?;
    let mut options = File::options();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // Keep the placement table and its content hash tied to one revision.
        options.share_mode(1);
    }
    let mut file = options.open(path)?;
    let meta = file.metadata()?;
    let size = meta.len();
    if !meta.is_file() || size < 16384 {
        return Ok(None);
    }
    let h = read(&mut file, size, 0, 16384)?;
    if &h[..4] != b"daeh" || word(&h, 4) != 13 {
        return Ok(None);
    }
    let (game, build, marker, footer) = match word(&h, 12) & 65535 {
        0x202 => ("Halo 3", "Dec 21 2023 22:31:37", 68, 16380),
        0x205 => ("Halo 3: ODST", "May 16 2023 11:44:41", 68, 16380),
        0x206 => ("Halo: Reach", "Jun 21 2023 15:35:31", 72, 40956),
        _ => return Ok(None),
    };
    if &h[160..180] != build.as_bytes() {
        return invalid(format!(
            "Unsupported {game} MCC build. Choose a map from build {build}."
        ));
    }
    if word(&h, 8) as u64 != size || read(&mut file, size, footer, 4)? != b"toof" {
        return Err(bad());
    }
    let count = word(&h, 32) as usize;
    if count == 0 || word(&h, 16) == 0 {
        return invalid(format!(
            "{game} resource file. Open a level map instead of campaign.map or shared.map."
        ));
    }
    let bytes = word(&h, 40) as usize;
    if count > 65536 || bytes > 16 << 20 {
        return Err(bad());
    }
    let start = (word(&h, 1260) as i64 + word(&h, 1236) as i32 as i64) as u64;
    let length = word(&h, 1264) as u64;
    if start > size || length > size - start {
        return Err(bad());
    }
    let physical = |at| word(&h, at).wrapping_add(word(&h, 1228)) as u64;
    let offsets = read(&mut file, size, physical(44), count * 4)?;
    let names = read(&mut file, size, physical(36), bytes)?;
    let mut section = |address: u64, len: usize| {
        let offset = address.checked_sub(pointer(&h, 736)).ok_or_else(bad)?;
        if offset > length || len as u64 > length - offset {
            return Err(bad());
        }
        read(&mut file, size, start + offset, len)
    };
    let index = section(pointer(&h, 744), 80)?;
    let groups = word(&index, 0) as usize;
    if word(&index, marker) != 0x74616773 || groups > 512 || word(&index, 16) as usize != count {
        return Err(bad());
    }
    let classes = section(pointer(&index, 8), groups * 16)?;
    let entries = section(pointer(&index, 24), count * 8)?;
    let mut tags = Vec::with_capacity(count);
    let mut total = 0;
    for i in 0..count {
        let group = word(&entries, i * 8) & 65535;
        if group == 65535 {
            continue;
        }
        if group as usize >= groups {
            return Err(bad());
        }
        let code = word(&classes, group as usize * 16).to_be_bytes();
        let class = String::from_utf8_lossy(&code)
            .trim_end_matches([' ', '\0'])
            .to_owned();
        let path = name(
            names
                .get(word(&offsets, i * 4) as usize..)
                .ok_or_else(bad)?,
        )?;
        total += path.len();
        if total > 16 << 20 {
            return Err(bad());
        }
        tags.push((i, class, path));
    }
    if !tags.iter().any(|t| t.1 == "scnr") {
        return Err(bad());
    }
    let mut profile = StartProfile::default();
    let mut palettes=std::collections::BTreeMap::new();
    let mut slots=Vec::new();
    let mut references=Vec::new();
    let (sha, objects) = if editing || material.is_some() || query.is_some() {
        let protected = [
            (pointer(&h, 744), 80),
            (pointer(&index, 8), groups * 16),
            (pointer(&index, 24), count * 8),
        ]
        .into_iter()
        .map(|(p, n)| p..p + n as u64)
        .collect();
        let view = Placements {
            game,
            index: &index,
            entries: &entries,
            tags: &tags,
            section_base: pointer(&h, 736),
            section_length: length,
            file_start: start,
            protected,
        };
        if let Some(request)=query {
            if request.build!=build {return invalid("The map build changed. Reopen the map.");}
            references=view.references(request,&mut section)?;
            (String::new(),Vec::new())
        } else if let Some((index,name,transfer))=material {
            slots=view.material_slots(index,name,&mut section)?;
            let mut seen=std::collections::HashSet::new();
            let mut budget=16usize<<20;
            let plans:Vec<_>=slots.iter().take(64).enumerate().filter_map(|(i,row)|{
                if transfer.is_some_and(|id|id!=row.datum) || !seen.insert(row.datum){return None;}
                let plan=view.texture_page(row.datum,row.image?,false,&mut section).ok()?;
                budget=budget.checked_sub(plan.raw)?;
                Some((i,plan))
            }).collect();
            let tail=if let Some(id)=transfer {
                let Some((i,_))=plans.first() else {return invalid("This image is unavailable. Reopen the map with its matching shared.map.");};
                let image=slots[*i].image.ok_or_else(bad)?;
                if image.format==33 {return invalid("CE cannot store this two-channel normal map directly.");}
                if image.mipmaps>0 {
                    let plan=view.texture_page(id,image,true,&mut section)?;
                    if plan.raw+128>budget {return invalid("This texture exceeds the 16 MiB CE transfer limit.");}
                    Some((*i,plan))
                } else {None}
            } else {None};
            let mut shared=if plans.iter().chain(tail.iter()).any(|(_,page)|page.shared) {
                open_shared(path,&options,build).ok()
            } else {None};
            // Stream each packed page once. Bound inflate work separately from retained pixels.
            let mut pages=std::collections::BTreeMap::new();
            for (i,page) in plans.into_iter().chain(tail) {
                pages.entry((page.length,page.shared,page.offset,page.packed,page.checksum))
                    .or_insert_with(Vec::new).push((i,page));
            }
            let mut mip_bytes=None;
            let mut work=1usize<<30;
            for ((length,external,offset,packed,checksum),group) in pages {
                let (source,limit,base)=if external {
                    let Some((source,len))=shared.as_mut() else {continue;};
                    (source,*len,16384)
                } else {(&mut file,start,u64::from(word(&h,1232)))};
                let at=base+u64::from(offset);
                if at<16384 || at+packed as u64>limit || length.max(packed)>work {continue;}
                work-=length.max(packed);
                if source.seek(SeekFrom::Start(at)).is_err(){continue;}
                let _=decode_page(source.take(packed as u64),packed,length,checksum,&group,&mut slots,&mut mip_bytes);
            }
            if let Some(id)=transfer {
                use base64::Engine;
                let slot=slots.iter_mut().find(|s|s.datum==id && s.dds.is_some())
                    .ok_or_else(||SparkError::Invalid("Could not verify the texture. Check the original map and shared.map.".into()))?;
                let levels=1+u32::from(slot.image.ok_or_else(bad)?.mipmaps);
                if levels>1 {
                    let Some(tail)=mip_bytes else {return invalid("Missing or damaged mipmaps. Restore the matching map and shared.map before copying.");};
                    let codec=base64::engine::general_purpose::STANDARD;
                    let mut dds=codec.decode(slot.dds.take().ok_or_else(bad)?).map_err(|_|bad())?;
                    dds[10]|=2;
                    dds[28..32].copy_from_slice(&levels.to_le_bytes());
                    dds[108..112].copy_from_slice(&0x401008u32.to_le_bytes());
                    dds.extend_from_slice(&tail);
                    slot.dds=Some(codec.encode(dds));
                }
            }
            material_names(&mut file,size,&h,&mut slots)?;
            (String::new(),Vec::new())
        } else {
            let objects = view.objects(&mut section,&mut palettes, &mut profile)?;
            (crate::maps::hash_file(path)?, objects)
        }
    } else {
        (String::new(), Vec::new())
    };
    if file.metadata()?.modified()? != meta.modified()? {
        return Err(bad());
    }
    Ok(Some((
        Catalog {
            references,
            profile,
            palettes,
            slots,
            sha,
            game,
            build: build.into(),
            scenario: name(&h[224..480])?,
            tags,
        },
        objects,
    )))
}

// Reference layouts supplied by the creator's Assembly XML. Traversal uses
// the same packed addresses and salted tag directory as the placement editor.
#[derive(serde::Deserialize)]
pub struct ReferenceQuery {
    pub game: String,
    pub build: String,
    pub index: usize,
    pub class: String,
    pub name: String,
    pub size: usize,
    fields: Vec<ReferenceField>,
    #[serde(default)]
    schemas: Option<std::collections::BTreeMap<String,ReferenceSchema>>,
}

#[derive(serde::Deserialize)]
struct ReferenceSchema {
    size:usize,
    fields:Vec<ReferenceField>,
}

pub(crate) struct ReferenceBudget {
    bytes:usize,
    visits:usize,
    hits:usize,
    validated:std::collections::BTreeSet<String>,
}

#[derive(serde::Deserialize)]
struct ReferenceField {
    offset: usize,
    // A block has a stride and children. A reference is a datum at offset.
    stride: usize,
    children: Vec<ReferenceField>,
}

#[derive(Clone,Debug,Serialize)]
pub struct ReferenceHit {
    pub path: Vec<(usize,usize)>,
    pub datum: u32,
    pub target: Option<usize>,
    pub owner: usize,
    #[serde(skip_serializing_if="Option::is_none")]
    pub issue: Option<String>,
}

pub fn references(path:&Path, query:&ReferenceQuery)->Result<Vec<ReferenceHit>> {
    Ok(parse_with_refs(path,false,None,Some(query))?.ok_or_else(bad)?.0.references)
}

impl Placements<'_> {
    fn references(&self, query:&ReferenceQuery, section:&mut impl FnMut(u64,usize)->Result<Vec<u8>>)->Result<Vec<ReferenceHit>> {
        let slot=self.tags.binary_search_by_key(&query.index,|t|t.0).map_err(|_|bad())?;
        let (_,class,name)=&self.tags[slot];
        if class!=&query.class || name!=&query.name || self.game!=query.game
            || !matches!(self.game,"Halo 3"|"Halo 3: ODST") {
            return invalid("The selected tag or game changed. Reopen the map.");
        }
        query.trace(|index,budget|{
        let slot=self.tags.binary_search_by_key(&index,|t|t.0).map_err(|_|bad())?;
        let class=&self.tags[slot].1;
        let base=self.expanded(word(self.entries,index*8+4))?;
        query.walk(index,class,budget,base,12,|packed|self.expanded(packed),|address,bytes|{
            let end=address.checked_add(bytes as u64).ok_or_else(bad)?;
            if self.protected.iter().any(|r|address<r.end && end>r.start){return Err(bad());}
            section(address,bytes)
        },|value|{
            let index=(value&65535) as usize;
            self.tags.binary_search_by_key(&index,|t|t.0).ok()
                .filter(|_|word(self.entries,index*8)>>16==value>>16).map(|_|index)
        })
        })
    }
}

impl ReferenceQuery {
    // Share one map directory, decode and traversal allowance for the entire graph.
    // Keep every incoming edge but expand a physical tag only on first discovery.
    pub(crate) fn trace(&self,mut read:impl FnMut(usize,&mut ReferenceBudget)->Result<Vec<ReferenceHit>>)
        ->Result<Vec<ReferenceHit>> {
        let mut budget=ReferenceBudget{bytes:64usize<<20,visits:1_000_000,hits:65536,validated:Default::default()};
        let mut rows=read(self.index,&mut budget)?;
        if self.schemas.is_none(){return Ok(rows);}
        let mut visited=std::collections::BTreeSet::from([self.index]);
        let mut cursor=0;
        while cursor<rows.len() {
            if let Some(target)=rows[cursor].target {
                if visited.insert(target) {
                    match read(target,&mut budget) {
                        Ok(children)=>rows.extend(children),
                        Err(error)=>rows[cursor].issue=Some(error.to_string()),
                    }
                }
            }
            cursor+=1;
        }
        Ok(rows)
    }
    pub(crate) fn walk(&self,owner:usize,class:&str,budget:&mut ReferenceBudget,
        base:u64,header:usize,expand:impl Fn(u32)->Result<u64>,
        mut section:impl FnMut(u64,usize)->Result<Vec<u8>>,resolve:impl Fn(u32)->Option<usize>
    )->Result<Vec<ReferenceHit>> {
        let (size,fields)=if class==self.class {
            (self.size,self.fields.as_slice())
        } else {
            let Some(schema)=self.schemas.as_ref().and_then(|schemas|schemas.get(class)) else {
                return invalid(format!("Missing Assembly definition for {class}."));
            };
            (schema.size,schema.fields.as_slice())
        };
        if class=="scnr" && size!=match self.game.as_str() {
            "Halo 3"=>0x780, "Halo 3: ODST"=>0x7fc, _=>0x3e0
        } {return invalid("Choose the scenario plugin for this game.");}
        if fields.is_empty() && owner!=self.index {return Ok(Vec::new());}
        fn validate(fields:&[ReferenceField],size:usize,depth:usize,left:&mut usize,header:usize)->Result<()> {
            if depth>24 || fields.is_empty() || size==0 || size>16<<20 {
                return invalid("Invalid Assembly block size or nesting.");
            }
            for f in fields {
                *left=left.checked_sub(1).ok_or_else(bad)?;
                let width=if f.stride==0 {4}else{header};
                if f.offset.checked_add(width).is_none_or(|end|end>size) || (f.stride==0)!=f.children.is_empty() {
                    return invalid("A reference lies outside its Assembly block. Check the plugin version.");
                }
                if f.stride!=0 {validate(&f.children,f.stride,depth+1,left,header)?;}
            }
            Ok(())
        }
        if !matches!(header,8|12){return Err(bad());}
        if !budget.validated.contains(class) {
            validate(fields,size,0,&mut 65536,header)?;
            budget.validated.insert(class.to_owned());
        }
        let mut hits=Vec::new();
        let mut stack=vec![(base,size,1usize,fields,Vec::new())];
        while let Some((address,stride,count,fields,trail))=stack.pop(){
            let bytes=stride.checked_mul(count).ok_or_else(bad)?;
            budget.bytes=budget.bytes.checked_sub(bytes).ok_or_else(||SparkError::Invalid("Reference blocks exceed the map reader budget.".into()))?;
            let data=section(address,bytes)?;
            if data.len()!=bytes{return Err(bad());}
            for (row,record) in data.chunks_exact(stride).enumerate(){
                for (i,f) in fields.iter().enumerate(){
                    if budget.visits==0 {return invalid("Reference field budget reached. Inspect this branch separately.");}
                    budget.visits-=1;
                    let value=word(record,f.offset);
                    if f.stride!=0 {
                        if value==0 {continue;}
                        let next=expand(word(record,f.offset+4))?;
                        if stack.len()>=16384 {return invalid("Too many nested tag blocks.");}
                        let mut path=trail.clone();
                        path.push((i,row));
                        stack.push((next,f.stride,value as usize,f.children.as_slice(),path));
                    } else if value!=u32::MAX {
                        if budget.hits==0 {return invalid("Reference budget reached. Inspect this branch separately.");}
                        budget.hits-=1;
                        let target=resolve(value);
                        let mut path=trail.clone();
                        path.push((i,row));
                        hits.push(ReferenceHit{path,datum:value,target,owner,issue:None});
                    }
                }
            }
        }
        Ok(hits)
    }
}

// Reclaimer 36224d7a, Halo3 and HaloReach Config/ScenarioTag.config.cs,
// MccHalo3 and MccHaloReach PointerExpander. Index pointers are expanded
// already. Tag bodies and tag blocks store packed 32-bit addresses.
struct Placements<'a> {
    game: &'static str,
    index: &'a [u8],
    entries: &'a [u8],
    tags: &'a [(usize, String, String)],
    section_base: u64,
    section_length: u64,
    file_start: u64,
    protected: Vec<std::ops::Range<u64>>,
}

impl Placements<'_> {
    fn local_target(&self, slot: usize) -> bool {
        self.expanded(word(self.entries,slot*8+4)).ok()
            .and_then(|p| p.checked_sub(self.section_base))
            .is_some_and(|offset| offset < self.section_length)
    }

    fn expanded(&self, packed: u32) -> Result<u64> {
        if packed == 0 || packed > i32::MAX as u32 {
            return Err(bad());
        }
        Ok(u64::from(packed) * 4
            + if self.game == "Halo: Reach" {
                0x50000000
            } else {
                0
            })
    }

    fn tag(&self, datum: u32, class: &str) -> Result<&str> {
        let slot = (datum & 0xffff) as usize;
        let at = self
            .tags
            .binary_search_by_key(&slot, |t| t.0)
            .map_err(|_| bad())?;
        let tag = &self.tags[at];
        if tag.1 != class || word(self.entries, slot * 8) >> 16 != datum >> 16 {
            return Err(bad());
        }
        Ok(&tag.2)
    }

    fn claim(&mut self, at: u64, len: usize) -> Result<()> {
        let end = at.checked_add(len as u64).ok_or_else(bad)?;
        if at < self.section_base
            || at % 4 != 0
            || self.protected.iter().any(|r| at < r.end && end > r.start)
        {
            return Err(bad());
        }
        self.protected.push(at..end);
        Ok(())
    }

    fn objects(
        mut self,
        section: &mut impl FnMut(u64, usize) -> Result<Vec<u8>>,
        palettes:&mut std::collections::BTreeMap<String, Vec<(u16,String)>>,
        profile: &mut StartProfile,
    ) -> Result<Vec<Placement>> {
        let count = word(self.index, 32) as usize;
        if !(1..=512).contains(&count) {
            return Err(bad());
        }
        let at = pointer(self.index, 40);
        self.claim(at, count * 8)?;
        let globals = section(at, count * 8)?;
        let mut scenarios = globals
            .chunks_exact(8)
            .filter(|g| word(g, 0) == u32::from_be_bytes(*b"scnr"));
        let datum = word(scenarios.next().ok_or_else(bad)?, 4);
        if scenarios.next().is_some() {
            return Err(bad());
        }
        self.tag(datum, "scnr")?;
        let base = self.expanded(word(self.entries, (datum & 0xffff) as usize * 8 + 4))?;
        let fields = match self.game {
            "Halo 3" => [(180, 180), (1468, 176)],
            "Halo 3: ODST" => [(208, 180), (1532, 176)],
            "Halo: Reach" => [(252, 220), (1536, 216)],
            _ => return Err(bad()),
        };
        let header = match self.game {
            "Halo 3" => 0x780,
            "Halo 3: ODST" => 0x7fc,
            _ => fields[1].0 + 24,
        };
        self.claim(base, header)?;
        let scenario = section(base, header)?;
        let mut objects = Vec::new();
        // H3/ODST scenario layout per ChupathingyCE 245c9bff3cee5126653f16de5f2b6330d070bbf7
        // h3_level.c H3_SCNR and placement blocks. Keep previous indices stable.
        let extra = match self.game {
            "Halo 3" => Some(0),
            "Halo 3: ODST" => Some(28),
            _ => None,
        };
        // Ark h3_level.c reads the first profile only. H3_SCNR shifts this
        // block by 0x34 on ODST. Ark also reads Halo 3 multiplayer profiles.
        let mode = word(&scenario, 0) & 0xff;
        if extra.is_some() && (mode == 0 || (mode == 1 && self.game == "Halo 3")) {
            let block = if self.game == "Halo 3" { 0x240 } else { 0x274 };
            let count = word(&scenario, block) as usize;
            if (1..=256).contains(&count) {
                let address = self.expanded(word(&scenario, block + 4))?;
                self.claim(address, count * 0x58)?;
                let rows = section(address, count * 0x58)?;
                for (slot, class, path) in self.tags {
                    if class == "weap" && self.local_target(*slot) {
                        let id = (word(self.entries, slot * 8) & 0xffff0000) | *slot as u32;
                        profile.weapons.push((id, path.clone()));
                    }
                }
                let base = (self.file_start + (address - self.section_base)) as usize;
                for (index, row) in rows.chunks_exact(0x58).enumerate() {
                    profile.decode(index, row, base + index * 0x58);
                }
            }
        }
        // XboxChaos/Assembly fd14ef3c46135e9422966c6a64cd926fb0bd23fb
        // Halo3MCC and ODSTMCC scnr palettes. Keep profile weapon indices stable.
        let gameplay = extra.into_iter().flat_map(|delta| [
            ((228 + delta, 168), ("Vehicles", "vehi")),
            ((252 + delta, 140), ("Equipment", "eqip")),
            ((276 + delta, 168), ("Weapons", "weap")),
        ]);
        for ((offset, stride), (kind, class)) in fields
            .into_iter()
            .zip([("Scenery", "scen"), ("Crates", "bloc")])
            .chain(gameplay)
        {
            let count = word(&scenario, offset) as usize;
            if count == 0 {
                continue;
            }
            let slots = word(&scenario, offset + 12) as usize;
            if count > 32768 || slots > 32768 {
                return Err(bad());
            }
            let rows = self.expanded(word(&scenario, offset + 4))?;
            self.claim(rows, count * stride)?;
            let bytes = section(rows, count * stride)?;
            let palette = if slots == 0 {
                Vec::new()
            } else {
                let p = self.expanded(word(&scenario, offset + 16))?;
                self.claim(p, slots * 16)?;
                section(p, slots * 16)?
            };
            // Offer only local references of the expected class with a matching datum salt.
            // An unused stale slot must not prevent editing the other placements.
            let mut choices=Vec::new();
            for (slot,entry) in palette.chunks_exact(16).enumerate() {
                let datum=word(entry,12);
                if datum!=u32::MAX && word(entry,0).to_be_bytes()==class.as_bytes() {
                    if let Ok(name)=self.tag(datum,class) {
                        choices.push((slot as u16,name.to_owned()));
                        if extra.is_some() && self.local_target(datum as usize & 0xffff) {
                            let p=self.expanded(word(&scenario,offset+16))?;
                            let at=(self.file_start+(p-self.section_base)) as usize+slot*16+12;
                            profile.slots.push((kind.to_owned(),slot as u16,at,datum,class.to_owned()));
                        }
                    }
                }
            }
            palettes.insert(kind.to_owned(),choices);
            let start = self.file_start + (rows - self.section_base);
            for (i, row) in bytes.chunks_exact(stride).enumerate() {
                let slot = (word(row, 0) & 0xffff) as usize;
                if slot == 0xffff {
                    continue;
                }
                if slot >= slots {
                    return Err(bad());
                }
                let datum = word(&palette, slot * 16 + 12);
                if datum == u32::MAX {
                    continue;
                }
                if word(&palette, slot * 16).to_be_bytes() != class.as_bytes() {
                    return Err(bad());
                }
                let label = self.tag(datum, class)?;
                let mut pose = (0..6)
                    .map(|axis| f32::from_bits(word(row, 8 + axis * 4)))
                    .collect::<Vec<_>>();
                if !valid_pose(&pose) {
                    return Err(bad());
                }
                pose.push(slot as f32);
                // Gravemind2401/Reclaimer 36224d7a4581f2a1f255099bf706aa56be9f6e21
                // Halo3 and HaloReach ScenarioTag.config.cs: Scale at byte 32.
                let scale = f32::from_bits(word(row, 32));
                if !scale.is_finite() {
                    return Err(bad());
                }
                pose.push(scale);
                // Signed seconds at +12 in the trailing 52-byte multiplayer block.
                let multiplayer = self.game == "Halo 3" && mode == 1;
                if multiplayer || matches!(kind, "Weapons" | "Equipment") {
                    pose.push(word(row, stride - 40) as i16 as f32);
                }
                if multiplayer {
                    let data = &row[stride-52..];
                    let values: Vec<_> = MULTIPLAYER.iter().map(|f| f.read(data)).collect();
                    if values.iter().all(|v|v.is_finite()) { pose.extend(values); }
                }
                objects.push(Placement::fixed(
                    kind,
                    format!("{label} · {}", i + 1),
                    pose,
                    start as usize + i * stride + 8,
                ));
            }
        }
        // Assembly Halo3MCC and ODSTMCC scnr Player Starting Locations.
        // Keep the native BSP, player type, insertion and editor metadata intact.
        // Multiplayer uses separate netgame markers in Ark.
        if extra.is_some() && word(&scenario, 0) & 0xff == 0 {
            let odst = self.game == "Halo 3: ODST";
            let (block, stride) = if odst { (0x280, 28) } else { (0x24c, 24) };
            let count = word(&scenario, block) as usize;
            if count > 32768 { return Err(bad()); }
            if count > 0 {
                let address = self.expanded(word(&scenario, block + 4))?;
                let bytes = count.checked_mul(stride).ok_or_else(bad)?;
                self.claim(address, bytes)?;
                let rows = section(address, bytes)?;
                let start = self.file_start + (address - self.section_base);
                for (i, row) in rows.chunks_exact(stride).enumerate() {
                    let pose: Vec<_> = (0..5).map(|j| f32::from_bits(word(row, j*4))).collect();
                    if !valid_pose(&pose) { continue; }
                    let role = if odst {
                        let insertion = i16::from_le_bytes([row[20], row[21]]);
                        if insertion < 0 { "Unassigned".into() } else { format!("Insertion {}", i32::from(insertion) + 1) }
                    } else {
                        match u16::from_le_bytes([row[22],row[23]]) {
                            0 => "Master Chief", 1 => "Arbiter", 2 => "Spartan", 3 => "Elite",
                            4 => "Co-op Elite", 5 => "Monitor", _ => "Player",
                        }.to_owned()
                    };
                    objects.push(Placement::fixed("Player starts", format!("{role} · {}", i+1),
                        pose, start as usize + i * stride));
                }
            }
        }
        if extra.is_some() {
            // Assembly Halo3MCC / ODSTMCC scnr.xml. Only the salted datum is
            // writable, including in rows containing several independent links.
            let odst=self.game=="Halo 3: ODST";
            let mut blocks=Vec::new();
            for (h3,od,name) in [
                (0xc0,0xdc,"Scenery"),(0xd8,0xf4,"Bipeds"),(0xf0,0x10c,"Vehicles"),
                (0x108,0x124,"Equipment"),(0x120,0x13c,"Weapons"),(0x144,0x160,"Machines"),
                (0x15c,0x178,"Terminals"),(0x174,0x1a8,"Controls"),(0x18c,0x1c0,"Sound scenery"),
                (0x1a4,0x1d8,"Giants"),(0x1bc,0x1f0,"Effect scenery"),(0x1d4,0x208,"Light volumes"),
                (0x354,0x388,"Decals"),(0x36c,0x3a0,"Styles"),(0x3a8,0x3e8,"Characters"),
                (0x5c8,0x608,"Crates"),(0x5d4,0x614,"Flocks"),(0x608,0x648,"Creatures"),
            ] {
                // Active placement blocks were already claimed and resolved above.
                if !palettes.contains_key(name) {
                    blocks.push((if odst {od} else {h3},16,vec![(0,name)]));
                }
            }
            if odst {
                blocks.push((0x190,16,vec![(0,"Alternate reality devices")]));
                blocks.push((0x500,88,vec![(4,"Sound environment"),(32,"Background sound"),(48,"Inside cluster sound")]));
            } else {
                blocks.push((0x4c0,84,vec![(4,"Sound environment"),(28,"Background sound"),(44,"Inside cluster sound")]));
                blocks.push((0x4fc,48,vec![(4,"Camera effects")]));
                for (i,name) in ["Variant vehicles","Variant weapons","Variant equipment","Variant scenery",
                    "Variant teleporters","Variant goals","Variant spawners"].into_iter().enumerate() {
                    blocks.push((0x1e0+12*i,28,vec![(0,name)]));
                }
            }
            for (block,stride,links) in blocks {
                let count=word(&scenario,block) as usize;
                if !(1..=32768).contains(&count) { continue; }
                let Ok(address)=self.expanded(word(&scenario,block+4)) else { continue; };
                let len=count*stride;
                if self.claim(address,len).is_err() { continue; }
                let Ok(rows)=section(address,len) else { continue; };
                let start=(self.file_start+(address-self.section_base)) as usize;
                for (offset,kind) in links {
                    let mut choices=Vec::new();
                    for (slot,row) in rows.chunks_exact(stride).enumerate() {
                        let datum=word(row,offset+12);
                        if datum==u32::MAX { continue; }
                        let bytes=word(row,offset).to_be_bytes();
                        let Ok(class)=std::str::from_utf8(&bytes) else { continue; };
                        let Ok(name)=self.tag(datum,class) else { continue; };
                        if !self.local_target((datum & 65535) as usize) { continue; }
                        choices.push((slot as u16,name.to_owned()));
                        profile.slots.push((kind.to_owned(),slot as u16,start+slot*stride+offset+12,datum,class.to_owned()));
                    }
                    if !choices.is_empty() { palettes.insert(kind.to_owned(),choices); }
                }
            }
            let classes: std::collections::BTreeSet<_>=profile.slots.iter().map(|s|s.4.as_str()).collect();
            for (slot,class,path) in self.tags {
                if !classes.contains(class.as_str()) || !self.local_target(*slot)
                    || (class=="weap" && !profile.weapons.is_empty()) { continue; }
                let id=(word(self.entries,slot*8)&0xffff0000)|*slot as u32;
                profile.targets.push((id,class.clone(),path.clone()));
            }
        }
        Ok(objects)
    }
}

fn valid_pose(pose: &[f32]) -> bool {
    matches!(pose.len(), 5 | 6)
        && pose.iter().enumerate().all(|(i, v)| {
            v.is_finite()
                && v.abs()
                    <= if i < 3 {
                        32768.0
                    } else {
                        2.0 * std::f32::consts::TAU
                    }
        })
}

// Layout reference only: Gravemind2401, Reclaimer 36224d7a, Halo3/ShaderTag.cs.
// Keep slots in native order, including repeated references with distinct transforms.
#[derive(Serialize, Debug)]
pub struct MaterialSlot {
    pub slot: usize,
    #[serde(skip)]
    usage_id:u32,
    pub usage:Option<String>,
    pub image:Option<MaterialImage>,
    pub dds:Option<String>,
    pub datum: u32,
    pub path: String,
    pub transform: Option<[f32; 4]>,
}

// Independent read of the first MCC bitmap descriptor. Reclaimer BitmapTag.cs,
// same pin as ShaderTag. These are source declarations, not decoded pixels.
#[derive(Serialize, Debug, Clone, Copy)]
pub struct MaterialImage {
    pub count:u32, pub width:u16, pub height:u16, pub format:u16,
    pub curve:u8, pub mipmaps:u8,
}

impl Placements<'_> {
    // Gravemind2401/Reclaimer 36224d7a layout references in CONTAMINATION.md.
    // Use primary data only when there is no secondary page. Never open a filename from a map.
    fn texture_page(&self,datum:u32,image:MaterialImage,tail:bool,section:&mut impl FnMut(u64,usize)->Result<Vec<u8>>)
        ->Result<TexturePage> {
        let (format,unit)=match image.format {11=>("BGRA8",4),14=>("DXT1",8),15=>("DXT3",16),16=>("DXT5",16),33=>("ATI2",16),_=>return Err(bad())};
        let edge=if image.format==11 {1} else {4};
        let bytes=(image.width as usize).div_ceil(edge)*(image.height as usize).div_ceil(edge)*unit;
        if image.count!=1 || bytes>16<<20 {return Err(bad());}
        let body=|i:usize|self.expanded(word(self.entries,i*8+4));
        let root=|class:&str|self.tags.iter().find(|t|t.1==class).ok_or_else(bad).and_then(|t|body(t.0));
        let mut block=|base:u64,index:u32,stride:usize|->Result<Vec<u8>>{
            let head=section(base,8)?;
            if index>=word(&head,0){return Err(bad());}
            section(self.expanded(word(&head,4))?+u64::from(index)*stride as u64,stride)
        };
        let bitmap=body((datum&65535) as usize)?;
        let desc=block(bitmap+96,0,56)?;
        if desc[8]!=1 || desc[9]&8!=0 || word(&desc,8)>>16!=0 {return Err(bad());}
        let id=word(&block(bitmap+140,0,8)?,0);
        let entry=block(root("zone")?+100,id&65535,64)?;
        if &entry[..4]!=b"mtib" || word(&entry,12)!=datum || word(&entry,16)&65535!=id>>16 {return Err(bad());}
        let layout=root("play")?;
        let segment=block(layout+60,word(&entry,32)>>16,16)?;
        let second=word(&segment,0)>>16;
        let (page,begin)=if tail || second==65535 {(word(&segment,0)&65535,word(&segment,4))}
            else {(second,word(&segment,8))};
        if page>=32768 {return Err(bad());}
        let data=block(layout+24,page,88)?;
        let length=word(&data,16) as usize;
        let mut begin=begin as usize;
        let bytes=if tail {
            let levels=usize::from(image.mipmaps)+1;
            let last=crate::bitmap_preview::flat_mip_span(image.width,image.height,image.format!=11,unit,levels,levels-1,usize::MAX,false)?;
            if second==65535 {begin+=bytes;}
            last.offset+last.size-bytes
        } else {bytes};
        if begin+bytes>length {return Err(bad());}
        let cache=word(&data,4)&65535;
        if cache!=65535 {
            let reference=block(layout+12,cache,264)?;
            if name(&reference[..256])?!=r"maps\shared.map" {return Err(bad());}
        }
        Ok(TexturePage{offset:word(&data,8),packed:word(&data,12) as usize,raw:bytes,begin,length,tail,
            format,shared:cache!=65535,checksum:word(&data,20)})
    }

    fn image_info(&self, datum:u32, section:&mut impl FnMut(u64,usize)->Result<Vec<u8>>) -> Result<Option<MaterialImage>> {
        let entry=(datum as usize & 0xffff)*8;
        let header=section(self.expanded(word(self.entries,entry+4))?,108)?;
        let count=word(&header,96);
        if count==0 {return Ok(None);}
        let data=section(self.expanded(word(&header,100))?,56)?;
        let width=word(&data,4) as u16;
        let height=(word(&data,4)>>16) as u16;
        if &data[..4]!=b"mtib" || width==0 || height==0 {return Ok(None);}
        Ok(Some(MaterialImage{count,width,height,format:word(&data,12) as u16,curve:data[21],mipmaps:data[20]}))
    }
}

struct TexturePage {
    offset:u32, packed:usize, raw:usize, tail:bool, begin:usize, length:usize, format:&'static str, shared:bool, checksum:u32,
}

fn open_shared(path:&Path,options:&std::fs::OpenOptions,build:&str)->Result<(File,u64)> {
    let sibling=path.with_file_name("shared.map");
    reject_links(&sibling)?;
    if !sibling.is_file(){return Err(bad());}
    let mut file=options.open(sibling)?;
    let size=file.metadata()?.len();
    let h=read(&mut file,size,0,16384)?;
    if &h[..4]!=b"daeh" || word(&h,4)!=13 || word(&h,8) as u64!=size ||
        word(&h,12)&65535!=0x202 || word(&h,16)!=0 || &h[160..180]!=build.as_bytes() ||
        name(&h[192..224])?!="shared" || name(&h[224..480])?!=r"maps\shared.map" ||
        &h[16380..]!=b"toof" {return Err(bad());}
    Ok((file,size))
}

fn decode_page(data:impl Read,packed:usize,length:usize,checksum:u32,
    group:&[(usize,TexturePage)],slots:&mut [MaterialSlot],mip_bytes:&mut Option<Vec<u8>>)->Result<()> {
    use base64::Engine;
    let mut inflater=flate2::bufread::DeflateDecoder::new(std::io::BufReader::with_capacity(65536,data));
    let mut images:Vec<_>=group.iter().map(|(_,page)|Vec::with_capacity(page.raw)).collect();
    let mut buffer=vec![0;65536];
    let mut crc=flate2::Crc::new();
    let mut pos=0;
    loop {
        let n=inflater.read(&mut buffer)?;
        if n==0 {break;}
        if pos+n>length {return Err(bad());}
        crc.update(&buffer[..n]);
        for ((_,page),pixels) in group.iter().zip(&mut images) {
            let lo=pos.max(page.begin);
            let hi=(pos+n).min(page.begin+page.raw);
            if lo<hi {pixels.extend_from_slice(&buffer[lo-pos..hi-pos]);}
        }
        pos+=n;
    }
    // Validate the whole page before publishing even a single slice.
    if pos!=length || inflater.total_in()!=packed as u64 || !crc.sum()!=checksum {return Err(bad());}
    for ((i,page),pixels) in group.iter().zip(images) {
        let image=slots[*i].image.ok_or_else(bad)?;
        if pixels.len()!=page.raw {return Err(bad());}
        if page.tail {*mip_bytes=Some(pixels);continue;}
        let dds=crate::bitmap_preview::dds_top_mip(image.width,image.height,page.format,&pixels)?;
        slots[*i].dds=Some(base64::engine::general_purpose::STANDARD.encode(dds));
    }
    Ok(())
}

// MCC Halo 3 stores namespace sizes, not absolute indices. Ordinary shader
// strings follow the fixed namespace ranges. Leave unfamiliar IDs unlabeled.
fn material_names(file:&mut File,size:u64,h:&[u8],slots:&mut [MaterialSlot])->Result<()> {
    if slots.is_empty(){return Ok(());}
    let physical=|at|word(h,at).wrapping_add(word(h,1228)) as u64;
    let count=word(h,48);
    let bytes=word(h,56) as usize;
    let groups=word(h,64) as usize;
    if !(1..=256).contains(&groups) {return Err(bad());}
    let sizes=read(file,size,physical(68),groups*4)?;
    let fixed=sizes.chunks_exact(4).skip(1).try_fold(0u32,|n,row|n.checked_add(word(row,0))).ok_or_else(bad)?;
    if word(&sizes,0).checked_add(fixed).is_none_or(|n|n>count){return Err(bad());}
    for slot in slots {
        let id=slot.usage_id;
        if id>=1<<19 {continue;}
        let index=if id<word(&sizes,0) {id} else {id.checked_add(fixed).ok_or_else(bad)?};
        if index>=count {continue;}
        let entry=read(file,size,physical(60)+u64::from(index)*4,4)?;
        let offset=word(&entry,0) as usize;
        if offset>=bytes {continue;}
        let raw=read(file,size,physical(52)+offset as u64,(bytes-offset).min(1024))?;
        let label=name(&raw)?;
        if !label.is_empty() && label.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_') {
            slot.usage=Some(label);
        }
    }
    Ok(())
}

pub fn material_texture(path:&Path,index:usize,name:&str,datum:u32)->Result<MaterialSlot>{
    parse(path,false,Some((index,name,Some(datum))))?.ok_or_else(bad)?.0.slots
        .into_iter().find(|s|s.datum==datum && s.dds.is_some()).ok_or_else(bad)
}

pub fn material(path: &Path, index: usize, name: &str) -> Result<Vec<MaterialSlot>> {
    let catalog = parse(path, false, Some((index, name,None)))?.ok_or_else(bad)?.0;
    Ok(catalog.slots)
}

impl Placements<'_> {
    fn material_slots(&self, index: usize, name: &str,
        section: &mut impl FnMut(u64, usize) -> Result<Vec<u8>>) -> Result<Vec<MaterialSlot>> {
        if self.game != "Halo 3" || index >= self.entries.len()/8 {
            return invalid("Choose a Halo 3 MCC material.");
        }
        let datum = (word(self.entries,index*8)&0xffff0000) | index as u32;
        if self.tag(datum,"rmsh")? != name {
            return invalid("The material selection changed. Reopen this map.");
        }
        let body=section(self.expanded(word(self.entries,index*8+4))?,52)?;
        if word(&body,40)!=1 {
            return invalid("This material does not have a single texture set.");
        }
        let props=section(self.expanded(word(&body,44))?,132)?;
        let count=word(&props,16) as usize;
        if count==0 {return Ok(Vec::new());}
        if count>65536 {return Err(bad());}
        // Reclaimer Halo3/RenderMethodTemplateTag.cs, Usages at 108.
        // Resolve the complete template datum before following its string IDs.
        let template=word(&props,12);
        if &props[..4]!=b"2tmr" {return Err(bad());}
        self.tag(template,"rmt2")?;
        let entry=(template as usize & 0xffff)*8;
        let layout=section(self.expanded(word(self.entries,entry+4))?,120)?;
        if word(&layout,108) as usize!=count {
            return invalid("The shader template and texture list disagree. Check the matching map version.");
        }
        let usages=section(self.expanded(word(&layout,112))?,count*4)?;
        let slots=section(self.expanded(word(&props,20))?,count*28)?;
        let vectors=word(&props,28) as usize;
        let mut images=std::collections::HashMap::new();
        slots.chunks_exact(28).enumerate().filter(|(_,slot)|word(slot,12)!=u32::MAX).map(|(number,slot)|{
            if &slot[..4]!=b"mtib" {return Err(bad());}
            let datum=word(slot,12);
            let path=self.tag(datum,"bitm")?.to_owned();
            // A missing bitmap descriptor must not hide the remaining shader links.
            let image=*images.entry(datum).or_insert_with(||self.image_info(datum,section).ok().flatten());
            let k=slot[22] as usize;
            let transform=if k==255 {None} else {
                if k>=vectors {return invalid("This texture uses an unknown scale. Check the source map.");}
                let v=section(self.expanded(word(&props,32))?+16*k as u64,16)?;
                let values=[0,4,8,12].map(|i|f32::from_bits(word(&v,i)));
                if !values.iter().all(|f|f.is_finite()) {return Err(bad());}
                Some(values)
            };
            Ok(MaterialSlot{dds:None,slot:number,datum,path,image,transform,usage_id:word(&usages,number*4),usage:None})
        }).collect()
    }
}

pub fn inspect(path: &Path) -> Result<Option<Catalog>> {
    Ok(parse(path, false, None)?.map(|(catalog, _)| catalog))
}

pub fn edit_layout(source: Source) -> Result<Layout> {
    Ok(read_layout(source)?.0)
}

fn read_layout(source: Source) -> Result<(Layout, Vec<u32>)> {
    if source.member.is_some() {
        return invalid("Choose an installed MCC level file.");
    }
    let (catalog, layout) = parse(&source.path, true, None)?.ok_or_else(bad)?;
    if layout.is_empty() {
        return invalid("This level has no supported placements with local definitions.");
    }
    let mut result=Layout::fixed(
        source,
        format!("{} · MCC", catalog.game),
        catalog.scenario,
        catalog.sha,
        layout,
    );
    result.palettes=catalog.palettes;
    if result.objects.iter().any(|o|o.pose.len()==9+MULTIPLAYER.len()){
        result.multiplayer=Some(MULTIPLAYER);
    }
    let mut ids = Vec::new();
    if !catalog.profile.fields.is_empty() || !catalog.profile.slots.is_empty() {
        result.tags.push("scnr · Scenario".into());
        for (id, path) in catalog.profile.weapons {
            result.tags.push(format!("weap · {path}"));
            ids.push(id);
        }
        for (id,class,path) in catalog.profile.targets {
            result.tags.push(format!("{class} · {path}"));
            ids.push(id);
        }
        let indices: std::collections::BTreeMap<_,_>=ids.iter().enumerate().map(|(i,id)|(*id,i+1)).collect();
        let mut fields=catalog.profile.fields;
        for (kind,slot,offset,id,class) in catalog.profile.slots {
            fields.push(Property {
                label:format!("Palette · {kind} · {}", u32::from(slot)+1),
                offset, value:*indices.get(&id).ok_or_else(bad)? as f32, limit:ids.len() as f32,
                reference:Some(class), minimum_rounds:None, byte_count:false,
            });
        }
        result.native_slots=ids.iter().map(|id| (id & 0xffff) as u16).collect();
        result.definitions.insert(0, fields);
    }
    Ok((result, ids))
}

/// Copy in blocks so editing a campaign cache does not need a second copy in RAM.
/// Resolve field offsets again from the selected game, never from a UI request.
pub fn save(source: Source, sha: &str, changes: &[Change], dest: &Path) -> Result<Layout> {
    use sha2::{Digest, Sha256};
    use std::io::Write;
    if !dest.is_absolute()
        || !dest
            .extension()
            .is_some_and(|x| x.eq_ignore_ascii_case("map"))
        || dest.try_exists()?
        || !source.path.is_absolute()
    {
        return invalid("Choose a new .map file. Existing files cannot be replaced.");
    }
    reject_links(dest)?;
    let parent = dest.parent().ok_or_else(bad)?;
    let size = source.path.metadata()?.len();
    let limits = crate::storage::Limits::default();
    if size > limits.per_operation_bytes
        || crate::storage::free_bytes(parent)
            .is_some_and(|available| available.saturating_sub(size) < limits.minimum_free_bytes)
    {
        return invalid("Free space for a separate map copy or choose another drive.");
    }
    let (layout, target_ids) = read_layout(source)?;
    let mut expected_palettes=layout.palettes.clone();
    if layout.sha != sha {
        return invalid("The level changed. Reopen it before saving.");
    }
    let mut seen = std::collections::BTreeSet::new();
    let mut fields = std::collections::BTreeMap::new();
    let mut swaps = std::collections::BTreeMap::new();
    let mut singles = std::collections::BTreeMap::new();
    let mut masked = std::collections::BTreeMap::new();
    for change in changes {
        if !seen.insert((change.tag, change.index)) {
            return invalid("Choose each placement or scenario only once.");
        }
        if change.tag {
            let profile = layout.definitions.get(&change.index).ok_or_else(bad)?;
            if change.pose.len() != profile.len() { return Err(bad()); }
            for (pair, values) in profile.windows(2).zip(change.pose.windows(2)) {
                if pair[0].minimum_rounds == Some(-1) && pair[1].minimum_rounds == Some(-1)
                    && pair[1].offset == pair[0].offset + 2
                    && (values[0] != pair[0].value || values[1] != pair[1].value)
                    && values[1] >= 0.0 && values[0] > values[1] {
                    return invalid(format!("{} exceeds total rounds. Increase the total or use the weapon default.", pair[0].label));
                }
            }
            for (field, &value) in profile.iter().zip(&change.pose) {
                if value == field.value { continue; }
                let minimum = field.minimum_rounds.unwrap_or(0) as f32;
                if !value.is_finite() || value > field.limit || value < minimum ||
                    (field.minimum_rounds.is_some() && value.fract() != 0.0) {
                    return invalid(format!("Check the value for {}.", field.label));
                }
                let at = field.offset;
                if field.byte_count {
                    if singles.insert(at, value as u8).is_some() { return Err(bad()); }
                } else if field.minimum_rounds.is_some() {
                    if at%2 != 0 || swaps.insert(at, (value as i16).to_le_bytes()).is_some() { return Err(bad()); }
                } else {
                    let bytes = if let Some(class)=field.reference.as_deref() {
                        if value.fract()!=0.0 || value>target_ids.len() as f32 { return Err(bad()); }
                        let index=value as usize;
                        if index==0 && field.label.starts_with("Palette · ") { return Err(bad()); }
                        let path=layout.tags[index].strip_prefix(&format!("{class} · "));
                        if let Some(label)=field.label.strip_prefix("Palette · ") {
                            let (kind,number)=label.rsplit_once(" · ").ok_or_else(bad)?;
                            let slot=number.parse::<u16>().ok().and_then(|n|n.checked_sub(1)).ok_or_else(bad)?;
                            let row=expected_palettes.get_mut(kind).and_then(|rows|rows.iter_mut().find(|r|r.0==slot)).ok_or_else(bad)?;
                            row.1=path.ok_or_else(bad)?.to_owned();
                            if at%4!=0 || fields.insert(at,target_ids[index-1].to_le_bytes()).is_some(){ return Err(bad()); }
                            continue;
                        }
                        if index!=0 && path.is_none(){ return Err(bad()); }
                        // The class and salted ID form one reference. Zero is the
                        // editor's empty slot, never a native scenario reference.
                        let (class, id) = if value == 0.0 {
                            (u32::MAX, u32::MAX)
                        } else {
                            (u32::from_be_bytes(*b"weap"), target_ids[index - 1])
                        };
                        if fields.insert(at.checked_sub(12).ok_or_else(bad)?, class.to_le_bytes()).is_some() {
                            return Err(bad());
                        }
                        id.to_le_bytes()
                    } else { value.to_le_bytes() };
                    if at%4 != 0 || fields.insert(at, bytes).is_some() { return Err(bad()); }
                }
            }
            continue;
        }
        let obj = layout.objects.get(change.index).ok_or_else(bad)?;
        let axes = obj.pose.len().min(6);
        if !(axes..=obj.pose.len()).contains(&change.pose.len()) || !valid_pose(&change.pose[..axes]) {
            return invalid("Choose each placement once. Use finite coordinates and angles within two rotations.");
        }
        if let Some(&slot)=change.pose.get(6) {
            if !slot.is_finite() || slot.fract()!=0.0 || slot<0.0 || slot>32767.0 ||
                !layout.palettes.get(&obj.kind).is_some_and(|p|p.binary_search_by_key(&(slot as u16),|v|v.0).is_ok()) {
                return invalid("Choose a compatible asset from this map's list for this placement.");
            }
            if slot!=obj.pose[6] {
                // The signed 16-bit palette index precedes a separate object name index.
                let at=obj.axis_offset(0).checked_sub(8).ok_or_else(bad)?;
                if at%4!=0 || at as u64+2>size || swaps.insert(at,(slot as u16).to_le_bytes()).is_some(){
                    return Err(bad());
                }
            }
        }
        if change.pose.len()>9 && change.pose.len()!=obj.pose.len() {
            return invalid("Reopen this map before changing multiplayer settings.");
        }
        let stride = match obj.kind.as_str() {
            "Weapons" | "Vehicles" => 168,
            "Equipment" => 140,
            "Scenery" => 180,
            "Crates" => 176,
            _ => 0,
        };
        if change.pose.len()>9 {
            let base=obj.axis_offset(0)+stride-60;
            for (j, field) in MULTIPLAYER.iter().enumerate() {
                let value=change.pose[9+j];
                if value==obj.pose[9+j] {continue;}
                let at=base+field.offset;
                let raw=field.encode(value)?;
                if !field.bits.is_empty() {
                    for i in 0..field.width {
                        let mask=(field.max as u32>>(8*i)) as u8;
                        if masked.insert(at+i,(mask,(raw>>(8*i)) as u8)).is_some(){return Err(bad());}
                    }
                } else {
                    let conflict=match field.width {
                        1=>singles.insert(at,raw as u8).is_some(),
                        2=>swaps.insert(at,(raw as u16).to_le_bytes()).is_some(),
                        _=>fields.insert(at,raw.to_le_bytes()).is_some(),
                    };
                    if conflict {return Err(bad());}
                }
            }
        }
        if let Some(&seconds) = change.pose.get(8).filter(|&&v| v != obj.pose[8]) {
            if !(0.0..=3600.0).contains(&seconds) || seconds.fract() != 0.0 {
                return invalid("Use whole seconds from 0 to 3600 for the multiplayer respawn time.");
            }
            if stride==0 {return Err(bad());}
            let at = obj.axis_offset(0) + stride - 48;
            if at % 4 != 0 || at as u64 + 2 > size || swaps.insert(at, (seconds as i16).to_le_bytes()).is_some() {
                return Err(bad());
            }
        }
        if let Some(&scale) = change.pose.get(7).filter(|&&v| v != obj.pose[7]) {
            if !scale.is_normal() || scale <= 0.0 {
                return invalid("Enter a positive size multiplier for this placement.");
            }
            let at = obj.axis_offset(6);
            if at % 4 != 0 || at as u64 + 4 > size || fields.insert(at, scale.to_le_bytes()).is_some() {
                return Err(bad());
            }
        }
        for (axis, (&from, &to)) in obj.pose.iter().zip(&change.pose).take(6).enumerate() {
            if from == to {
                continue;
            }
            let at = obj.axis_offset(axis);
            if at % 4 != 0 || at as u64 + 4 > size || fields.insert(at, to.to_le_bytes()).is_some()
            {
                return Err(bad());
            }
        }
    }
    if fields.is_empty() && swaps.is_empty() && singles.is_empty() && masked.is_empty() {
        return invalid("Change a placement or starting weapon before saving a copy.");
    }
    let mut file = File::open(&layout.source.path)?;
    let mut output = tempfile::Builder::new()
        .prefix(".spark-level-")
        .suffix(".map")
        .tempfile_in(parent)?;
    let mut before = Sha256::new();
    let mut after = Sha256::new();
    let mut buf = vec![0; 256 * 1024];
    let mut start = 0;
    while start < size as usize {
        let n = buf.len().min(size as usize - start);
        let block = &mut buf[..n];
        file.read_exact(block)?;
        before.update(&*block);
        for (&at, value) in fields.range(start..start + n) {
            block[at - start..at - start + 4].copy_from_slice(value);
        }
        for (&at,value) in swaps.range(start..start+n) {
            block[at-start..at-start+2].copy_from_slice(value);
        }
        for (&at, &value) in singles.range(start..start+n) {
            block[at-start] = value;
        }
        for (&at,&(mask,bits)) in masked.range(start..start+n) {
            let byte=&mut block[at-start];
            *byte=(*byte & !mask) | (bits & mask);
        }
        after.update(&*block);
        output.write_all(block)?;
        start += n;
    }
    if file.metadata()?.len() != size || crate::hex_bytes(before.finalize()) != sha {
        return invalid("The source changed during export. Reopen it and try again.");
    }
    output.as_file().sync_all()?;
    let staged = output.into_temp_path();
    let (mut result, saved_ids) = read_layout(Source {
        path: staged.to_path_buf(),
        member: None,
    })?;
    if result.sha != crate::hex_bytes(after.finalize())
        || result.game != layout.game
        || result.scenario != layout.scenario
        || result.objects.len() != layout.objects.len()
        || result.palettes!=expected_palettes
        || saved_ids != target_ids || result.tags != layout.tags
        || layout.definitions.iter().any(|(key, original)| {
            let Some(fields) = result.definitions.get(key) else { return true; };
            let changed = changes.iter().find(|c| c.tag && c.index == *key);
            fields.len() != original.len() || fields.iter().enumerate().any(|(i, field)| {
                let expected = changed.map_or(original[i].value, |c| c.pose[i]);
                field.offset != original[i].offset || field.value != expected
            })
        })
        || changes.iter().any(|change|{
            if change.tag { return false; }
            let actual=&result.objects[change.index].pose;
            actual.get(..change.pose.len()) != Some(change.pose.as_slice())
                || actual[change.pose.len()..] != layout.objects[change.index].pose[change.pose.len()..]
        })
    {
        return invalid("The edited placements failed readback. No copy was published.");
    }
    reject_links(dest)?;
    staged.persist_noclobber(dest).map_err(|e| e.error)?;
    result.source.path = dest.to_owned();
    Ok(result)
}

#[cfg(test)]
#[path = "edition_gen3_tests.rs"]
mod tests;
