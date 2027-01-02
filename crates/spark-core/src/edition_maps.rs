//! Copy-only scenario layouts. Never pass these caches to the Halo 1 editor.
//! Format references: Reclaimer 36224d7a, Blam/Halo2 CacheFile, TagAddressTranslator
//! and MccCompressedCacheStream. XboxChaos Assembly eecb8299 Halo2/scnr.xml.
//! Stubbs PC offsets checked against the installed retail campaign.
use crate::{binary::Reader, invalid, Result, SparkError};
use flate2::{read::ZlibDecoder, write::ZlibEncoder, Compression};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
};
const MAX: usize = 512 << 20;
fn bad() -> SparkError {
    SparkError::Invalid(
        "Unexpected map layout. Use a complete retail scenario map, not a shared resource file."
            .into(),
    )
}
fn hash(bytes: &[u8]) -> String {
    crate::hex_bytes(Sha256::digest(bytes))
}
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Source {
    pub path: PathBuf,
    pub member: Option<String>,
}
#[derive(Serialize, Debug)]
pub struct Layout {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub multiplayer: Option<&'static [crate::edition_gen3::PlacementField]>,
    pub source: Source,
    pub game: String,
    pub scenario: String,
    pub sha: String,
    pub tags: Vec<String>,
    // Gen3 editor choices are one-based; the native directory can have gaps.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub native_slots: Vec<u16>,
    pub definitions: std::collections::BTreeMap<usize, Vec<Property>>,
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub links: std::collections::BTreeMap<usize, Vec<TagLink>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub rigid_models: Vec<usize>,
    pub external: Vec<usize>,
    #[serde(skip)]
    records: Vec<Record>,
    pub objects: Vec<Placement>,
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub scenery_tags: std::collections::BTreeMap<u16, usize>,
    pub palettes: std::collections::BTreeMap<String, Vec<(u16, String)>>,
}
#[derive(Serialize, Debug)]
pub struct Placement {
    pub kind: String,
    pub label: String,
    pub pose: Vec<f32>,
    #[serde(skip)]
    offset: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    ai: Option<AiStart>,
}
#[derive(Serialize, Debug)]
struct AiStart {
    squad: usize,
    frame: i16,
    owners: usize,
    axes: usize,
    choices: Vec<AiChoice>,
}
#[derive(Serialize, Debug)]
struct AiChoice {
    label: &'static str,
    palette: &'static str,
    default: Option<usize>,
    #[serde(skip)]
    offset: usize,
}
// Newer MCC builds share the placement editor, not the Halo 2/Stubbs data layout.
// Their offsets are only constructed by the pinned, game-specific reader.
impl Layout {
    pub(crate) fn fixed(source: Source, game:String, scenario:String, sha:String, objects:Vec<Placement>) -> Self {
        Self { multiplayer:None, native_slots:vec![], source, game, scenario, sha, objects, tags:vec![], definitions:Default::default(),
            rigid_models:vec![], scenery_tags:Default::default(), links:Default::default(), external:vec![], records:vec![], palettes:Default::default() }
    }
}
impl Placement {
    pub(crate) fn fixed(kind:&str, label:String, pose:Vec<f32>, offset:usize) -> Self {
        Self { kind:kind.to_owned(),label,pose,offset,ai:None }
    }
    pub(crate) fn axis_offset(&self, i: usize) -> usize {
        // H2 stores the reference frame and padding between position and facing.
        self.offset
            + i * 4
            + if i >= 3 && self.ai.as_ref().is_some_and(|ai| ai.axes == 5) {
                4
            } else {
                0
            }
    }
}
#[derive(Deserialize, Debug)]
pub struct Change {
    #[serde(default)]
    pub tag: bool,
    pub index: usize,
    pub pose: Vec<f32>,
}
// Halo 2 offsets follow XboxChaos Assembly eecb8299 Halo2/{ligh,proj,weap,
// vehi,bipd,sky,fog,itmc}.xml. Stubbs layouts follow Sigmmma Reclaimer
// a0a56ca7 stubbs/defs and Invader HEK fixed fields, checked on retail maps.
// Keep offsets private. Save resolves every field and reference from the source.
#[derive(Debug, Serialize)]
pub struct Property {
    pub(crate) label: String,
    pub(crate) value: f32,
    pub(crate) limit: f32,
    pub(crate) reference: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) minimum_rounds: Option<i16>,
    #[serde(skip)]
    pub(crate) byte_count: bool,
    #[serde(skip)]
    pub(crate) offset: usize,
}
#[derive(Debug)]
struct Record {
    class: String,
    datum: u32,
    address: u32,
    start: usize,
    end: usize,
}
#[derive(Debug, Serialize)]
pub struct TagLink {
    role: &'static str,
    target: Option<usize>,
}

// Read-only MCC links observed on Zanzibar (docs/CONTAMINATION.md).
// Never resolve a stale datum by just its low index bits.
fn scenery_links(bytes: &[u8], records: &[Record], ids: &std::collections::HashMap<u32, Option<usize>>) -> std::collections::BTreeMap<usize, Vec<TagLink>> {
    let mut links = std::collections::BTreeMap::new();
    let mut remaining = bytes.len() / 32;
    for (i, t) in records.iter().enumerate() {
        if t.start == 0 || t.address == 0 {
            continue;
        }
        let Some(data) = bytes.get(t.start..t.end) else { continue };
        let r = Reader(data);
        let mut add = |at, class: &str, role: &'static str| {
            if r.fourcc(at).as_deref().ok() != Some(class) {
                return;
            }
            let Ok(id) = r.u32(at + 4) else { return };
            if id != u32::MAX {
                let target = ids.get(&id).copied().flatten().filter(|&j| records[j].class == class);
                links.entry(i).or_insert_with(Vec::new).push(TagLink { role, target });
            }
        };
        let block = |at, header: usize, stride: usize| {
            let count = r.u32(at).ok()? as usize;
            let start = r.u32(at + 4).ok()?.checked_sub(t.address)? as usize;
            (start >= header && count <= data.len().checked_sub(start)? / stride)
                .then_some((start, count))
        };
        match t.class.as_str() {
            "scen" => add(52, "hlmt", "Model"),
            "hlmt" => {
                add(0, "mode", "Render model");
                add(8, "coll", "Collision");
            }
            "mode" => {
                if let Some((start, count)) = block(96, 132, 32) {
                    // Bound cumulative work even if malformed records alias one large block.
                    if count <= remaining {
                        remaining -= count;
                        for n in 0..count {
                            add(start + 32 * n + 8, "shad", "Shader");
                        }
                    }
                }
            }
            "shad" => {
                add(0, "stem", "Shader template");
                if let Some((start, 1)) = block(12, 92, 80) {
                    add(start, "bitm", "Bitmap");
                }
            }
            _ => {}
        }
    }
    links
}

fn properties(
    bytes: &[u8],
    records: &[Record],
    stubbs: bool,
) -> std::collections::BTreeMap<usize, Vec<Property>> {
    let r = Reader(bytes);
    let lookup: std::collections::HashMap<_, _> = records
        .iter()
        .enumerate()
        .map(|(i, t)| (t.datum, i))
        .collect();
    let mut definitions = std::collections::BTreeMap::new();
    for (i, t) in records.iter().enumerate() {
        let p = t.start;
        if p == 0 || t.end > bytes.len() || p + 4 > t.end {
            continue;
        }
        let mut fields = vec![];
        let mut number = |at: usize, label: &str, limit: f32| {
            if p + at + 4 <= t.end {
                if let Ok(value) = r.f32(p + at) {
                    if (0.0..=limit).contains(&value) && (value == 0.0 || value.is_normal()) {
                        fields.push(Property {
                            label: label.into(),
                            value,
                            limit,
                            reference: None,
                            byte_count: false, minimum_rounds: None,
                            offset: p + at,
                        });
                    }
                }
            }
        };
        match (stubbs, t.class.as_str()) {
            (true, "ligh") => number(4, "Light radius", 32768.),
            (false, "ligh") => {
                number(24, "Light radius", 32768.);
                number(28, "Specular radius", 32768.);
                number(172, "Lightmap intensity", 1000.);
                number(176, "Duration", 3600.);
            }
            (false, "sky ") => {
                number(20, "Sky model scale", 1000.);
                number(24, "Movement scale", 1000.);
                number(104, "Bloom amount", 1.);
                number(108, "Bloom threshold", 1000.);
                number(112, "Bloom brightness", 1000.);
            }
            (false, "fog ") => {
                number(12, "Maximum density", 1.);
                number(16, "Opaque distance", 32768.);
                number(20, "Opaque depth", 32768.);
                for (channel, label) in ["Red", "Green", "Blue"].iter().enumerate() {
                    number(36 + 4 * channel, label, 1.);
                }
            }
            (_, "proj") if r.u16(p).ok() == Some(5) => {
                number(if stubbs { 456 } else { 224 }, "Maximum range", 32768.);
                number(if stubbs { 460 } else { 356 }, "Air gravity scale", 100.);
                number(if stubbs { 472 } else { 368 }, "Water gravity scale", 100.);
                number(
                    if stubbs { 484 } else { 380 },
                    if stubbs {
                        "Initial speed per tick"
                    } else {
                        "Initial speed"
                    },
                    32768.,
                );
                number(
                    if stubbs { 488 } else { 384 },
                    if stubbs {
                        "Final speed per tick"
                    } else {
                        "Final speed"
                    },
                    32768.,
                );
            }
            (_, "weap") if r.u16(p).ok() == Some(2) => {
                number(if stubbs { 824 } else { 316 }, "Ready time", 3600.);
                number(if stubbs { 860 } else { 352 }, "Heat loss rate", 100.);
                number(if stubbs { 1000 } else { 524 }, "Auto aim range", 32768.);
                number(if stubbs { 1008 } else { 532 }, "Magnetism range", 32768.);
                // H2 weap barrel layout: Assembly and Ark h2_weapons.c
                // (245c9bff3c). Ark derives single-shot cadence from recovery
                // when the initial rate is zero. Keep that zero intact.
                if !stubbs && t.address != 0 && t.end - p >= 0x334 {
                    if let (Ok(count), Ok(ptr)) = (r.u32(p + 0x2d0), r.u32(p + 0x2d4)) {
                        let first = ptr.saturating_sub(t.address) as usize;
                        if (1..=64).contains(&count) && first >= 0x334 && first % 4 == 0
                            && first + count as usize * 0xec <= t.end - p
                        {
                            for barrel in 0..count as usize {
                                let base = first + barrel * 0xec;
                                for (offset, name, limit) in [
                                    (4, "Initial shots per second", 32768.),
                                    (8, "Maximum shots per second", 32768.),
                                    (12, "Time to full rate (s)", 3600.),
                                    (16, "Time to slow down (s)", 3600.),
                                    (32, "Burst recovery (s)", 3600.),
                                    (164, "Heat per shot", 1.),
                                ] {
                                    number(base + offset, &format!("Barrel {} · {name}", barrel + 1), limit);
                                }
                            }
                        }
                    }
                }
            }
            (false, "bipd") if r.u16(p).ok() == Some(0) => {
                number(504, "Jump velocity", 1000.);
                number(544, "Crouch transition time", 60.);
                number(732, "Maximum speed", 1000.);
                number(736, "Sidestep speed", 1000.);
            }
            (false, "vehi") if r.u16(p).ok() == Some(1) => {
                number(500, "Maximum forward speed", 1000.);
                number(504, "Maximum reverse speed", 1000.);
                number(508, "Acceleration", 1000.);
                number(512, "Deceleration", 1000.);
            }
            _ => {}
        }
        // An H2 reference is a class followed by a datum. Only permit
        // replacing the datum with a same-class entry in the same index.
        let block = match t.class.as_str() {
            "itmc" => Some((0, 12, 16, 8, "Pickup")),
            "weap" if r.u16(p).ok() == Some(2) => {
                Some((0x2d0, 0x334, 0xec, 0x90, "Barrel projectile"))
            }
            _ => None,
        };
        if let Some((at, header, stride, within, label)) =
            block.filter(|(at, _, _, _, _)| !stubbs && p + at + 8 <= t.end)
        {
            if let (Ok(n), Ok(pointer)) = (r.u32(p + at), r.u32(p + at + 4)) {
                let first = pointer.saturating_sub(t.address) as usize;
                if n <= 64 && first >= header && p + first + stride * n as usize <= t.end {
                    for k in 0..n as usize {
                        let offset = p + first + stride * k + within;
                        if let Ok(id) = r.u32(offset) {
                            if let Some(&slot) = lookup.get(&id) {
                                let target = &records[slot];
                                if matches!(
                                    (t.class.as_str(), target.class.as_str()),
                                    ("itmc", "weap" | "eqip") | ("weap", "proj")
                                ) && r.fourcc(offset - 4).ok().as_ref() == Some(&target.class)
                                {
                                    fields.push(Property {
                                        label: format!("{label} {}", k + 1),
                                        value: slot as f32,
                                        limit: 65535.,
                                        reference: Some(target.class.clone()),
                                        byte_count: false, minimum_rounds: None,
                                        offset,
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }
        // Halo 2 weap magazines, Assembly and Ark h2_weapons.c 245c9bff3c.
        // The short fields share words. Keep every write at its native width.
        if !stubbs && t.class == "weap" && t.address != 0 && t.end - p >= 0x334
            && r.u16(p).ok() == Some(2)
        {
            if let (Ok(count), Ok(ptr)) = (r.u32(p + 0x2c0), r.u32(p + 0x2c4)) {
                let first = ptr.saturating_sub(t.address) as usize;
                if (1..=2).contains(&count) && first >= 0x334 && first % 4 == 0
                    && first + count as usize * 0x5c <= t.end - p
                {
                    for i in 0..count as usize {
                        let base = p + first + i * 0x5c;
                        if !matches!(r.u16(base + 10), Ok(1..=32767)) { continue; }
                        for (off, label) in [(6, "Starting rounds"), (8, "Maximum rounds"),
                            (10, "Magazine size"), (12, "Reserve limit"), (20, "Rounds per reload")] {
                            if let Ok(n @ 0..=32767) = r.u16(base + off) {
                                fields.push(Property {
                                    label: format!("Magazine {} · {label}", i + 1),
                                    value: n as f32, limit: 32767., reference: None,
                                    byte_count: false, minimum_rounds: Some(if off == 10 { 1 } else { 0 }), offset: base + off,
                                });
                            }
                        }
                    }
                }
            }
        }
        if !fields.is_empty() {
            definitions.insert(i, fields);
        }
    }
    definitions
}
struct Chunk {
    physical: std::ops::Range<usize>,
    logical: std::ops::Range<usize>,
    compressed: bool,
}
fn unpack(bytes: Vec<u8>) -> Result<(Vec<u8>, Vec<Chunk>)> {
    let r = Reader(&bytes);
    if r.bytes(0, 4)? != b"daeh" {
        return Err(bad());
    }
    if r.u32(4)? != 13 || r.bytes(892, 4)? != b"toof" {
        return Ok((bytes, vec![]));
    }
    let size = r.u32(8)? as usize;
    let block = r.u32(776)? as usize;
    let table = r.u32(784)? as usize;
    let count = r.u32(788)? as usize;
    if !(896..=MAX).contains(&size)
        || block == 0
        || block > 4 << 20
        || count == 0
        || count > 8192
        || table < 896
    {
        return Err(bad());
    }
    r.bytes(table, count * 8)?;
    let mut out = bytes[..896].to_vec();
    let mut chunks = vec![];
    let mut end = 896;
    for i in 0..count {
        let entry = table + i * 8;
        let n = r.u32(entry)? as i32;
        let a = r.u32(entry + 4)? as usize;
        let b = a + n.unsigned_abs() as usize;
        if a < end || b > table || n == 0 {
            return Err(bad());
        }
        let start = out.len();
        let slice = r.bytes(a, b - a)?;
        if n < 0 {
            out.extend_from_slice(slice)
        } else {
            let mut z = ZlibDecoder::new(slice);
            (&mut z).take(block as u64 + 1).read_to_end(&mut out)?;
            if z.total_in() as usize != slice.len() {
                return Err(bad());
            }
        }
        if out.len() <= start || out.len() - start > block || out.len() > size {
            return Err(bad());
        }
        end = b;
        chunks.push(Chunk {
            physical: a..b,
            logical: start..out.len(),
            compressed: n > 0,
        });
    }
    if out.len() != size {
        return Err(bad());
    }
    Ok((out, chunks))
}
fn repack(bytes: &[u8], chunks: &[Chunk], edited: &[usize], original: &[u8]) -> Result<Vec<u8>> {
    let mut result = bytes[..896].to_vec();
    let mut table = Vec::new();
    for c in chunks {
        let offset = result.len() as u32;
        let data = &bytes[c.logical.clone()];
        if !edited.iter().any(|p| c.logical.contains(p)) {
            result.extend_from_slice(&original[c.physical.clone()]);
        } else if c.compressed {
            let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
            enc.write_all(data)?;
            result.extend(enc.finish()?);
        } else {
            result.extend_from_slice(data);
        }
        let len = (result.len() - offset as usize) as i32;
        table.extend_from_slice(&(if c.compressed { len } else { -len }).to_le_bytes());
        table.extend_from_slice(&offset.to_le_bytes());
        result.resize(result.len().next_multiple_of(128), 0);
    }
    let offset = result.len() as u32;
    result[784..788].copy_from_slice(&offset.to_le_bytes());
    result.extend(table);
    result.resize(result.len().next_multiple_of(128), 0);
    Ok(result)
}
// Assembly Halo2MCC and Halo2Xbox scnr.xml, fd14ef3c46135e9422966c6a64cd926fb0bd23fb.
// Identical layout facts extracted from both plugins. Block offset, element size,
// grouped reference offsets and roles. Never take a write offset from user XML.
const H2_PALETTES: &[(usize,usize,&[(usize,&str)])] = &[
    (0x8, 0x8, &[(0x0, "Sky")]),
    (0x58, 0x28, &[(0x0, "Scenery")]),
    (0x68, 0x28, &[(0x0, "Biped")]),
    (0x78, 0x28, &[(0x0, "Vehicle")]),
    (0x88, 0x28, &[(0x0, "Equipment")]),
    (0x98, 0x28, &[(0x0, "Weapon")]),
    (0xb0, 0x28, &[(0x0, "Machine")]),
    (0xc0, 0x28, &[(0x0, "Control")]),
    (0xd0, 0x28, &[(0x0, "Light Fixture")]),
    (0xe0, 0x28, &[(0x0, "Sound Scenery")]),
    (0xf0, 0x28, &[(0x0, "Light Volume")]),
    (0x140, 0x8, &[(0x0, "Decal")]),
    (0x148, 0x28, &[(0x0, "Detail Object Collection")]),
    (0x150, 0x8, &[(0x0, "Style")]),
    (0x178, 0x8, &[(0x0, "Character")]),
    (0x250, 0x64, &[(0x20, "Background Sound"), (0x28, "Inside Cluster Sound")]),
    (0x258, 0x48, &[(0x20, "Sound Environment")]),
    (0x260, 0x88, &[(0x20, "Weather System"), (0x4c, "Wind")]),
    (0x330, 0x28, &[(0x0, "Crate")]),
    (0x340, 0xf4, &[(0xd0, "Patchy Fog")]),
    (0x348, 0x10, &[(0x4, "Planar Fog")]),
    (0x370, 0x28, &[(0x0, "Creature")]),
    (0x378, 0x8, &[(0x0, "Decorator Set")]),
];

fn parse(source: Source, sha: String, bytes: &[u8]) -> Result<Layout> {
    let r = Reader(bytes);
    let u = |o| r.u32(o).map(|x| x as usize);
    let t = u(16)?;
    let stubbs = u(4)? == 5 && r.bytes(t, 4)? == 0x40440028u32.to_le_bytes();
    let mcc = u(4)? == 13 && r.bytes(892, 4)? == b"toof";
    let xbox = u(4)? == 8 && r.bytes(2044, 4)? == b"toof" && r.string(288, 32)?.starts_with("02.");
    if !stubbs && !mcc && !xbox {
        return invalid("Choose a Stubbs PC, Halo 2 MCC or original Xbox Halo 2 map. For Halo 1 use Import map or archive.");
    }
    if t < 896 || u(8)? != bytes.len() {
        return Err(bad());
    }
    let mut tags = vec![];
    let mut records = vec![];
    let mut external = vec![];
    let mut identities = std::collections::HashMap::new();
    let mut palettes = std::collections::BTreeMap::new();
    let mut objects = vec![];
    let (game, scenario, base, addr, end) = if stubbs {
        if r.bytes(t + 36, 8)? != b"sgatrncs" || r.bytes(2044, 4)? != b"toof" {
            return Err(bad());
        }
        let ptr = |i| -> Result<usize> { Ok(t + u(i)?.checked_sub(0x40440000).ok_or_else(bad)?) };
        let n = u(t + 12)?;
        if n == 0 || n > 65536 {
            return Err(bad());
        }
        for j in 0..n {
            let e = t + 40 + j * 32;
            let name = r.string(ptr(e + 16)?, 256)?;
            let start = ptr(e + 20).unwrap_or(0);
            records.push(Record {
                class: r.fourcc(e)?,
                datum: r.u32(e + 12)?,
                address: r.u32(e + 20)?,
                start: if start >= t + 40 + n * 32 { start } else { 0 },
                end: t + u(20)?,
            });
            identities.insert(r.u32(e + 12)?, (r.fourcc(e)?, name.clone()));
            tags.push(format!("{} · {}", r.fourcc(e)?, name));
        }
        let starts: std::collections::BTreeSet<_> = records.iter().map(|rec| rec.start).collect();
        for rec in &mut records {
            if let Some(next) = starts.range(rec.start + 1..).next() {
                rec.end = rec.end.min(*next);
            }
        }
        let p = ptr(t + 60)?;
        (
            "Stubbs the Zombie · PC",
            r.string(32, 32)?,
            p,
            0x40440000 + p - t,
            records[0].end,
        )
    } else {
        if r.bytes(t + 28, 4)? != b"sgat" {
            return Err(bad());
        }
        let n = u(t + 24)?;
        let a = t + 32 + 12 * u(t + 4)?;
        if n == 0 || n > 65536 || u(t + 8)?.wrapping_sub(u(t)?) != 12 * u(t + 4)? {
            return Err(bad());
        }
        let names = if mcc { 32 } else { 704 };
        let table = u(names + 4)?;
        let len = u(names + 8)?;
        let indices = u(names + 12)?;
        r.bytes(table, len)?;
        let mut scenario = None;
        let memory_base = if mcc { u(720)? } else { u(a + 8)? };
        let file_base = if mcc { t } else { t + u(20)? };
        for j in 0..n {
            let e = a + j * 16;
            if r.u16(e + 4)? == 0xffff {
                continue;
            }
            if r.bytes(e, 4)? == b"rncs" && u(e + 8)? != 0 && r.u32(e + 4)? == r.u32(t + 12)? {
                scenario = Some(e);
            }
            if j >= u(names)? {
                continue;
            }
            let at = u(indices + 4 * j)?;
            if at >= len {
                continue;
            }
            let name = r.string(table + at, (len - at).min(512))?;
            let address = r.u32(e + 8)?;
            let start = (address as usize)
                .checked_sub(memory_base)
                .map(|v| file_base + v)
                .filter(|p| *p >= a + n * 16)
                .unwrap_or(0);
            if address == 0 {
                external.push(tags.len());
            }
            records.push(Record {
                class: r.fourcc(e)?,
                datum: r.u32(e + 4)?,
                address,
                start,
                end: start + u(e + 12)?,
            });
            identities.insert(r.u32(e + 4)?, (r.fourcc(e)?, name.clone()));
            tags.push(format!("{} · {}", r.fourcc(e)?, name));
        }
        let e = scenario.ok_or_else(bad)?;
        let address = u(e + 8)?;
        let p = if mcc {
            t + address.checked_sub(u(720)?).ok_or_else(bad)?
        } else {
            t + u(20)? + address.checked_sub(u(a + 8)?).ok_or_else(bad)?
        };
        if p < a + n * 16 || u(e + 12)? < 992 {
            return Err(bad());
        }
        (
            if mcc {
                "Halo 2 · MCC"
            } else {
                "Halo 2 · Xbox"
            },
            r.string(if mcc { 208 } else { 444 }, 256)?,
            p,
            address,
            p + u(e + 12)?,
        )
    };
    if end > bytes.len() || base >= end {
        return Err(bad());
    }
    let groups: &[(&str, usize, usize, usize, usize)] = if stubbs {
        &[
            ("Player start", 852, 52, 0, 4),
            ("Scenery", 528, 72, 8, 6),
            ("Character", 552, 120, 8, 6),
            ("Vehicle", 576, 120, 8, 6),
            ("Equipment", 600, 40, 8, 6),
            ("Weapon", 624, 92, 8, 6),
            ("Machine", 660, 64, 8, 6),
            ("Sound", 732, 40, 8, 6),
            ("Switch", 684, 64, 8, 6),
            ("Light", 708, 88, 8, 6),
            ("Trigger", 864, 96, 72, 3),
            ("Cutscene flag", 1252, 92, 36, 5),
            ("Camera", 1264, 104, 40, 6),
        ]
    } else {
        &[
            ("Player start", 256, 52, 0, 4),
            ("Scenery", 80, 92, 8, 6),
            ("Character", 96, 84, 8, 6),
            ("Vehicle", 112, 84, 8, 6),
            ("Equipment", 128, 56, 8, 6),
            ("Weapon", 144, 84, 8, 6),
            ("Sound", 216, 80, 8, 6),
            ("Machine", 168, 72, 8, 6),
            ("Switch", 184, 68, 8, 6),
            ("Light", 200, 84, 8, 6),
            ("Light volume", 232, 108, 8, 6),
            ("Trigger", 264, 68, 36, 3),
            ("Decal", 312, 16, 4, 3),
            ("Cutscene flag", 480, 56, 36, 5),
            ("Camera", 488, 64, 40, 6),
            ("Crate", 808, 76, 8, 6),
            ("Objective", 280, 32, 0, 4),
            ("Pickup", 288, 144, 64, 6),
        ]
    };
    let mut ids = std::collections::HashMap::new();
    if !stubbs {
        for (i, t) in records.iter().enumerate() {
            ids.entry(t.datum).and_modify(|v| *v = None).or_insert(Some(i));
        }
    }
    let mut scenery_tags = std::collections::BTreeMap::new();
    let mut spans = vec![];
    for &(kind, field, stride, skip, width) in groups {
        let count = u(base + field)?;
        if count == 0 {
            continue;
        }
        let first = base + u(base + field + 4)?.checked_sub(addr).ok_or_else(bad)?;
        let last = first + count * stride;
        if count > 65536
            || first < base + if stubbs { 1456 } else { 992 }
            || last > end
            || spans.iter().any(|&(a, b)| first < b && last > a)
        {
            return Err(bad());
        }
        spans.push((first, last));
        let mut choices = vec![];
        // MCC H2 multiplayer items and vehicles use a collection reference at 0x58.
        // ChupathingyCE 245c9bff3cee5126653f16de5f2b6330d070bbf7, h2_level.c.
        let mut vehicles = Vec::new();
        // Use only unique local datum identities. Vehicle collections are a separate class.
        if mcc && kind == "Pickup" {
            for (index, record) in records.iter().enumerate() {
                if matches!(record.class.as_str(), "itmc" | "vehc") && record.datum != u32::MAX &&
                    ids.get(&record.datum) == Some(&Some(index)) {
                    if let Some((_, name)) = identities.get(&record.datum) {
                        let palette = if record.class == "vehc" { &mut vehicles } else { &mut choices };
                        palette.push((u16::try_from(index).map_err(|_| bad())?, name.clone()));
                    }
                }
            }
        }
        if skip == 8 {
            let palette = base + field + if stubbs { 12 } else { 8 };
            let n = u(palette)?;
            let stride = if stubbs { 48 } else { 40 };
            let expected = match kind {
                "Vehicle" => "vehi",
                "Scenery" => "scen",
                "Character" => "bipd",
                "Equipment" => "eqip",
                "Weapon" => "weap",
                "Sound" => "ssce",
                "Machine" => "mach",
                "Switch" => "ctrl",
                "Light" => "lifi",
                "Light volume" => "ligh",
                "Crate" => "bloc",
                _ => return Err(bad()),
            };
            if n > 0 && n < 32768 {
                let at = base + u(palette + 4)?.checked_sub(addr).ok_or_else(bad)?;
                if at < base + if stubbs { 1456 } else { 992 } || at + n * stride > end {
                    return Err(bad());
                }
                for i in 0..n {
                    let p = at + i * stride;
                    if let Some((class, path)) =
                        identities.get(&r.u32(p + if stubbs { 12 } else { 4 })?)
                    {
                        if class == expected && r.fourcc(p)? == expected {
                            if mcc && kind == "Scenery" {
                                if let Some(Some(slot)) = ids.get(&r.u32(p + 4)?) {
                                    scenery_tags.insert(i as u16, *slot);
                                }
                            }
                            choices.push((i as u16, path.clone()));
                        }
                    }
                }
            }
        }
        for j in 0..count {
            let offset = first + j * stride + skip;
            let mut pose = (0..width)
                .map(|i| r.f32(offset + i * 4))
                .collect::<Result<Vec<_>>>()?;
            // The optional seventh control is a local palette slot, never a raw pointer.
            let vehicle = mcc && kind == "Pickup" && r.fourcc(offset + 24).is_ok_and(|c| c == "vehc");
            let choices = if vehicle { &vehicles } else { &choices };
            let mut label = format!("{} {}", if vehicle { "Vehicle spawn" } else { kind }, j + 1);
            if matches!(kind, "Camera" | "Cutscene flag") || (stubbs && kind == "Trigger") {
                if let Ok(name) = r.string(first + j * stride + 4, 32) {
                    if !name.trim().is_empty() {
                        label.push_str(" · ");
                        label.push_str(&name);
                    }
                }
            }
            if !choices.is_empty() {
                let slot = if kind == "Pickup" {
                    ids.get(&r.u32(offset + 28)?).copied().flatten()
                        .filter(|_| r.fourcc(offset + 24).is_ok_and(|class| class == if vehicle { "vehc" } else { "itmc" }))
                        .filter(|&i| records[i].class == if vehicle { "vehc" } else { "itmc" })
                        .map(|i| i as u16)
                } else { Some(r.u16(offset - 8)?) };
                if let Some((slot, name)) = choices.iter().find(|(i, _)| Some(*i) == slot) {
                    let slot = *slot;
                    pose.push(slot as f32);
                    label.push_str(" · ");
                    label.push_str(name.rsplit(['/', '\\']).next().unwrap_or(name));
                }
            }
            objects.push(Placement {
                kind: if vehicle { "Vehicle spawn" } else { kind }.into(),
                label,
                pose,
                ai: None,
                offset,
            });
        }
        if !choices.is_empty() {
            palettes.insert(kind.to_string(), choices);
        }
        if !vehicles.is_empty() {
            palettes.insert("Vehicle spawn".into(), vehicles);
        }
    }
    // Squad blocks are nested inside the scenario, never flat object instances.
    // Resolve local palette indices without changing global tag data or squad defaults.
    let mut occupied: std::collections::BTreeMap<usize, usize> = spans.into_iter().collect();
    let mut block = |field: usize, stride: usize, limit: usize| -> Result<std::ops::Range<usize>> {
        let count = u(field)?;
        if count == 0 {
            return Ok(0..0);
        }
        if count > limit {
            return Err(bad());
        }
        let first = base + u(field + 4)?.checked_sub(addr).ok_or_else(bad)?;
        let last = first + count * stride;
        if first < base + if stubbs { 1456 } else { 992 }
            || last > end
            || occupied
                .range(..last)
                .next_back()
                .is_some_and(|(_, stop)| *stop > first)
        {
            return Err(bad());
        }
        occupied.insert(first, last);
        Ok(first..last)
    };
    let mut palette_ranges=std::collections::BTreeMap::new();
    for (key, field, stride, class) in if stubbs {
        vec![("AI character", 1056, 16, "actv")]
    } else {
        vec![
            ("AI character", 376, 8, "char"),
            ("AI weapon", 152, 40, "weap"),
        ]
    } {
        let mut options = vec![];
        let range=block(base + field, stride, 32767)?;
        if !stubbs {palette_ranges.insert(field,range.clone());}
        for (index, p) in range.step_by(stride)
            .enumerate()
        {
            let id = r.u32(p + if stubbs { 12 } else { 4 })?;
            if let Some((kind, path)) = identities.get(&id) {
                if kind == class && r.fourcc(p)? == class {
                    options.push((index as u16, path.clone()));
                }
            }
        }
        palettes.insert(key.to_owned(), options);
    }
    let mut squads = vec![];
    if stubbs {
        for encounter in block(base + 1068, 176, 1024)?.step_by(176) {
            let name = r.string(encounter, 32)?;
            for squad in block(encounter + 128, 232, 256)?.step_by(232) {
                squads.push((format!("{} / {}", name, r.string(squad, 32)?), squad));
            }
        }
    } else {
        for squad in block(base + 352, 116, 8192)?.step_by(116) {
            squads.push((r.string(squad, 32)?, squad));
        }
    }
    let slots: &[(&str, &str, usize, usize)] = if stubbs {
        &[("Character", "AI character", 24, 32)]
    } else {
        &[
            ("Character", "AI character", 32, 54),
            ("Primary weapon", "AI weapon", 34, 60),
            ("Secondary weapon", "AI weapon", 36, 62),
        ]
    };
    // Retail Floodlab shares entire start blocks between squads. Show one
    // editable row per physical start, while rejecting partial overlaps.
    let (field, stride, axes) = if stubbs { (208, 28, 4) } else { (72, 100, 5) };
    let mut groups = std::collections::BTreeMap::new();
    for (name, squad) in squads {
        let key = (u(squad + field + 4)?, u(squad + field)?);
        if key.1 == 0 {
            continue;
        }
        let (label, _, owners) = groups
            .entry(key)
            .or_insert_with(|| (String::new(), squad, 0usize));
        if *owners < 5 {
            if *owners > 0 {
                label.push_str(", ");
            }
            label.push_str(&name);
        } else if *owners == 5 {
            label.push_str("…");
        }
        *owners += 1;
    }
    for (name, squad, owners) in groups.into_values() {
        for (n, p) in block(squad + field, stride, 1024)?
            .step_by(stride)
            .enumerate()
        {
            if objects.len() >= 131072 {
                return Err(bad());
            }
            let offset = p + if stubbs { 0 } else { 4 };
            let mut pose = vec![r.f32(offset)?, r.f32(offset + 4)?, r.f32(offset + 8)?];
            if stubbs {
                pose.push(r.f32(p + 12)?);
            } else {
                pose.extend([r.f32(p + 20)?, r.f32(p + 24)?]);
            }
            let mut choices = Vec::new();
            for &(label, key, local, shared) in slots {
                let options = &palettes[key];
                let selected = r.u16(p + local)? as i16;
                let find = |v: u16| options.binary_search_by_key(&v, |o| o.0).ok();
                if options.is_empty() || (selected != -1 && find(selected as u16).is_none()) {
                    continue;
                }
                choices.push(AiChoice {
                    label,
                    palette: key,
                    default: if owners == 1 {
                        find(r.u16(squad + shared)?)
                    } else {
                        None
                    },
                    offset: p + local,
                });
                pose.push(selected as f32);
            }
            let label = format!("{} · Start {}", name, n + 1);
            objects.push(Placement {
                kind: "AI start".into(),
                label,
                pose,
                offset,
                ai: Some(AiStart {
                    squad,
                    frame: if stubbs { -1 } else { r.u16(p + 16)? as i16 },
                    axes,
                    choices,
                    owners,
                }),
            });
        }
    }
    // Ark 245c9bff3c h2_level.c: campaign profile totals include the loaded
    // rounds. Keep script-visible names and the original profile order intact.
    let mut profiles = Vec::new();
    let scenario_slot = records.iter().position(|rec| rec.class == "scnr" && rec.start == base
        && rec.end == end && rec.address as usize == addr);
    if mcc && scenario_slot.is_some() && scenario.to_ascii_lowercase().starts_with("scenarios\\solo\\") {
        if let Ok(range) = block(base + 0xf8, 0x44, 32) {
            for (i, row) in range.step_by(0x44).enumerate() {
                let name = r.string(row, 32).unwrap_or_default();
                for (slot, offset) in [("Primary", 0x28), ("Secondary", 0x34)] {
                    let field = row + offset;
                    let Some(Some(index)) = ids.get(&r.u32(field + 4)?) else { continue };
                    if records[*index].class != "weap" || r.fourcc(field)? != "weap" { continue; }
                    let loaded = r.u16(field + 8)?;
                    let total = r.u16(field + 10)?;
                    if loaded > total || total > 32767 { continue; }
                    let title = format!("Profile {} · {name} · {slot}", i + 1);
                    profiles.push(Property {
                        label: format!("{title} weapon"), value: *index as f32, limit: 65535.,
                        reference: Some("weap".into()), byte_count: false, minimum_rounds: None, offset: field + 4,
                    });
                    for (delta, suffix, rounds) in [(8, "loaded", loaded), (10, "total", total)] {
                        profiles.push(Property {
                            label: format!("{title} {suffix}"), value: rounds as f32, limit: 32767.,
                            reference: None, byte_count: false, minimum_rounds: Some(0), offset: field + delta,
                        });
                    }
                }
                for (off, label) in [(0x20, "Health damage"), (0x24, "Shield damage")] {
                    if let Ok(value) = r.f32(row + off) {
                        if (0.0..=1.0).contains(&value) {
                            profiles.push(Property {
                                label: format!("Profile {} · {name} · {label}", i + 1),
                                value, limit: 1., reference: None, byte_count: false,
                                minimum_rounds: None, offset: row + off,
                            });
                        }
                    }
                }
                for (off, label) in [(0x40, "Frag grenades"), (0x41, "Plasma grenades")] {
                    profiles.push(Property {
                        label: format!("Profile {} · {name} · {label}", i + 1),
                        value: bytes[row + off] as f32, limit: u8::MAX as f32,
                        reference: None, byte_count: true, minimum_rounds: Some(0), offset: row + off,
                    });
                }
            }
        }
    }
    if !stubbs && scenario_slot.is_some() {
        for &(field,stride,links) in H2_PALETTES {
            // Weapon and character ranges were already claimed by the squad reader.
            let range=match palette_ranges.remove(&field) {
                Some(range)=>range,
                None=>match block(base+field,stride,32767) {
                    Ok(range)=>range,
                    Err(_)=>continue,
                },
            };
            for (row,first) in range.step_by(stride).enumerate() {
                for &(within,role) in links {
                    let reference=first+within;
                    let datum=r.u32(reference+4)?;
                    if datum==u32::MAX {continue;}
                    let Some(Some(slot))=ids.get(&datum) else {continue};
                    let class=&records[*slot].class;
                    if r.fourcc(reference)?.as_str()!=class.as_str(){continue;}
                    profiles.push(Property{
                        label:format!("Palette · {role} {}",row+1),value:*slot as f32,
                        limit:65535.,reference:Some(class.clone()),minimum_rounds:None,
                        byte_count:false,offset:reference+4,
                    });
                }
            }
        }
    }
    for rec in &mut records {
        if rec.start < end && rec.end > base {
            rec.start = 0;
        }
    }
    let mut definitions = properties(bytes, &records, stubbs);
    // Only the validated scenario may be read after overlap exclusion. Keep it
    // out of generic property discovery and never restore overlapping records.
    if !stubbs {
        if let Some(slot)=scenario_slot {records[slot].start=base;}
    }
    if let Some(slot) = scenario_slot.filter(|_| !profiles.is_empty()) {
        definitions.insert(slot, profiles);
    }
    Ok(Layout {
        native_slots:vec![],
        multiplayer: None,
        rigid_models: if mcc {
            records.iter().enumerate().filter_map(|(i, model)| {
                (model.class == "mode" && rigid_metadata(bytes, model).is_ok()).then_some(i)
            }).collect()
        } else { vec![] },
        scenery_tags,
        links: if mcc { scenery_links(bytes, &records, &ids) } else { Default::default() },
        definitions,
        records,
        external,
        palettes,
        source,
        sha,
        game: game.into(),
        scenario,
        tags,
        objects,
    })
}
fn iso_entries(
    file: &mut std::fs::File,
) -> Result<std::collections::BTreeMap<String, (u64, usize)>> {
    use std::io::{Seek, SeekFrom};
    let size = file.metadata()?.len();
    let mut read = |at: u64, len: usize| -> Result<Vec<u8>> {
        if len > 4 << 20 || at + len as u64 > size {
            return Err(bad());
        }
        file.seek(SeekFrom::Start(at))?;
        let mut bytes = vec![0; len];
        file.read_exact(&mut bytes)?;
        Ok(bytes)
    };
    let mut maps = std::collections::BTreeMap::new();
    for partition in [0u64, 0x18300000, 0xfd90000, 0x2080000] {
        if partition + 0x10800 > size {
            continue;
        }
        let volume = read(partition + 65536, 2048)?;
        if !volume.starts_with(b"MICROSOFT*XBOX*MEDIA")
            || !volume.ends_with(b"MICROSOFT*XBOX*MEDIA")
        {
            continue;
        }
        let root = Reader(&volume);
        let mut dir = (
            partition + root.u32(20)? as u64 * 2048,
            root.u32(24)? as usize,
        );
        for depth in 0..2 {
            let table = read(dir.0, dir.1)?;
            let r = Reader(&table);
            let mut stack = vec![0usize];
            let mut seen = std::collections::BTreeSet::new();
            let mut next = None;
            while let Some(i) = stack.pop() {
                if !seen.insert(i) || seen.len() > 8192 {
                    return Err(bad());
                }
                for key in [i, i + 2] {
                    let p = r.u16(key)? as usize;
                    if p != 0 {
                        stack.push(p * 4)
                    }
                }
                let at = partition + r.u32(i + 4)? as u64 * 2048;
                let len = r.u32(i + 8)? as usize;
                let flags = r.bytes(i + 12, 2)?;
                let name = String::from_utf8_lossy(r.bytes(i + 14, flags[1] as usize)?);
                if flags[0] & 16 != 0 {
                    if depth == 0 && name.eq_ignore_ascii_case("maps") {
                        next = Some((at, len))
                    }
                } else if depth == 1
                    && name.to_ascii_lowercase().ends_with(".map")
                    && len <= MAX
                    && at + len as u64 <= size
                    && !name.contains(['\\', '/', ':'])
                {
                    maps.insert(name.into_owned(), (at, len));
                }
            }
            if depth == 0 {
                dir = next.ok_or_else(bad)?
            }
        }
        break;
    }
    if maps.is_empty() {
        return invalid("No readable Xbox maps directory. Use a complete Xbox game ISO or an extracted .map file.");
    }
    Ok(maps)
}
pub fn disc(path: &Path) -> Result<Vec<String>> {
    crate::reject_links(path)?;
    Ok(iso_entries(&mut std::fs::File::open(path)?)?
        .into_keys()
        .collect())
}
fn load(source: &Source) -> Result<Vec<u8>> {
    use std::io::{Seek, SeekFrom};
    crate::reject_links(&source.path)?;
    let mut file = std::fs::File::open(&source.path)?;
    if !file.metadata()?.is_file() {
        return Err(bad());
    }
    let (offset, len) = if let Some(name) = &source.member {
        *iso_entries(&mut file)?.get(name).ok_or_else(bad)?
    } else {
        (
            0,
            usize::try_from(file.metadata()?.len()).map_err(|_| bad())?,
        )
    };
    if !(896..=MAX).contains(&len) {
        return Err(bad());
    }
    file.seek(SeekFrom::Start(offset))?;
    let mut bytes = vec![0; len];
    file.read_exact(&mut bytes)?;
    Ok(bytes)
}

// MCC local, rigid, single-part render geometry. Layout measured on Zanzibar
// (docs/CONTAMINATION.md). Never follow a remote cache pointer into this file.
#[derive(Serialize)]
pub struct RigidSection {
    datum: u32,
    shader: u32,
    bounds: Vec<f32>,
    vertices: usize,
    triangles: usize,
    buffer: Vec<u8>,
}

#[derive(Serialize)]
pub struct EditionBitmap {
    pub datum: u32,
    pub images: usize,
    pub levels: usize,
    pub payload_sha: String,
    pub dds: String,
}

// Observed Halo 2 MCC local textures.dat records (Zanzibar, docs/CONTAMINATION.md).
// Signed sizes distinguish raw chunks from independently compressed streams.
fn texture_chunks(packed: &[u8], expected: usize) -> Result<Vec<u8>> {
    let r = Reader(packed);
    let count = r.u32(0)? as usize;
    if count == 0 || count != expected.div_ceil(256 * 1024) {
        return invalid("Unsupported MCC texture block count.");
    }
    let mut at = 4 + count * 4;
    let mut pixels = vec![0; expected];
    for i in 0..count {
        let signed = r.u32(4 + 4*i)? as i32;
        let size = signed.unsigned_abs() as usize;
        let part = r.bytes(at, size)?;
        let start = i * 262144;
        let output = &mut pixels[start..expected.min(start + 262144)];
        if signed < 0 {
            if size != output.len() { return invalid("Incomplete raw texture block."); }
            output.copy_from_slice(part);
        } else {
            let mut stream = flate2::Decompress::new(true);
            let status = stream.decompress(part, output, flate2::FlushDecompress::Finish)
                .map_err(|_| SparkError::Invalid("Invalid compressed texture. Check the matching textures.dat.".into()))?;
            if status != flate2::Status::StreamEnd || stream.total_in() != size as u64
                || stream.total_out() != output.len() as u64 {
                return invalid("The texture data does not match this map.");
            }
        }
        at += size;
    }
    if at != packed.len() {
        return invalid("The texture is incomplete. Restore the matching textures.dat beside the map.");
    }
    Ok(pixels)
}

pub fn edition_bitmap(source: Source, expected: &str, index: usize, image: usize) -> Result<EditionBitmap> {
    let (datum,images,levels,dds)=edition_dds(source,expected,index,image)?;
    Ok(EditionBitmap {datum,images,levels,payload_sha:hash(&dds[128..]),dds:crate::bitmap_preview::base64(&dds)})
}

/// Export the same immutable DDS snapshot as the preview and DDS download.
/// No map or textures.dat access is needed once the preview has been verified.
pub fn ce_bitmap_bytes(dds:&[u8],payload:&str)->Result<Vec<u8>> {
    if dds.len()<=128 || hash(&dds[128..])!=payload {
        return invalid("The texture changed since preview. Reload the selected image before exporting.");
    }
    let tag=crate::native_operations::lightmap_page::scenery_bitmap(dds)?;
    if tag.get(172..172+dds.len()-128)!=Some(&dds[128..]) {
        return invalid("The CE bitmap did not preserve all image levels. Export the original DDS instead.");
    }
    Ok(tag)
}

fn edition_dds(source:Source,expected:&str,index:usize,image:usize)->Result<(u32,usize,usize,Vec<u8>)>{
    use crate::bitmap_preview::{dds_top_mip, flat_mip_span};
    use std::io::{Seek, SeekFrom};
    let path = source.path.parent().ok_or_else(bad)?.join("textures.dat");
    let (layout, decoded) = mcc_asset_source(source, expected)?;
    let record = layout.records.get(index).ok_or_else(bad)?;
    if record.class != "bitm" || record.start == 0 || record.address == 0 {
        return invalid("Choose a bitmap defined in this map.");
    }
    let tag = Reader(decoded.get(record.start..record.end).ok_or_else(bad)?);
    let images = tag.u32(68)? as usize;
    let first = tag.u32(72)?.checked_sub(record.address).ok_or_else(bad)? as usize;
    if image >= images || first < 80 || first + images * 168 != tag.0.len() {
        return invalid("This bitmap has a different image layout.");
    }
    let p = first + image * 168;
    if tag.fourcc(p)? != "bitm" || tag.u32(p+28)? != record.datum ||
        tag.u16(p+10)? != 0 || tag.bytes(p+8,1)? != [1] || tag.u32(p+60)? != 0 || tag.u32(p+84)? != 0 {
        return invalid("Choose a flat image with a single local texture resource.");
    }
    let (format, compressed, stride) = match tag.u16(p+12)? {
        10 => ("BGRX8", false, 4),
        11 => ("BGRA8", false, 4),
        14 => ("DXT1", true, 8),
        15 => ("DXT3", true, 16),
        16 => ("DXT5", true, 16),
        _ => return invalid("This bitmap format cannot be exported losslessly as a flat DDS yet."),
    };
    let (width,height) = (tag.u16(p+4)?,tag.u16(p+6)?);
    let levels = 1 + tag.u16(p+20)? as usize;
    let top = flat_mip_span(width,height,compressed,stride,levels,0,usize::MAX,false)?;
    let last = flat_mip_span(width,height,compressed,stride,levels,levels-1,usize::MAX,false)?;
    let size = last.offset + last.size;
    let offset = tag.u32(p+56)? as u64;
    let length = tag.u32(p+80)? as usize;
    if length < 8 || length > size * 2 + 1024 { return Err(bad()); }
    drop(decoded);
    crate::reject_links(&path)?;
    let mut file = std::fs::File::open(&path).map_err(|_| SparkError::Invalid(
        "Open the map beside its matching Halo 2 MCC textures.dat file.".into()))?;
    let meta = file.metadata()?;
    if !meta.is_file() || offset + length as u64 > meta.len() {
        return invalid("This textures.dat does not contain the selected image.");
    }
    file.seek(SeekFrom::Start(offset))?;
    let mut packed = vec![0; length];
    file.read_exact(&mut packed)?;
    let pixels = texture_chunks(&packed,size)?;
    let mut dds = dds_top_mip(width,height,format,&pixels[..top.size])?;
    if levels > 1 {
        let flags = Reader(&dds).u32(8)? | 0x20000;
        dds[8..12].copy_from_slice(&flags.to_le_bytes());
        dds[28..32].copy_from_slice(&(levels as u32).to_le_bytes());
        dds[108..112].copy_from_slice(&0x401008u32.to_le_bytes());
        dds.extend_from_slice(&pixels[top.size..]);
    }
    Ok((record.datum,images,levels,dds))
}

fn mcc_asset_source(source: Source, expected: &str) -> Result<(Layout, Vec<u8>)> {
    if source.member.is_some() || !source.path.is_absolute()
        || !source.path.extension().is_some_and(|e| e.eq_ignore_ascii_case("map")) {
        return invalid("Open a standalone Halo 2 MCC map to inspect its assets.");
    }
    let bytes = load(&source)?;
    let sha = hash(&bytes);
    if sha != expected {
        return invalid("The map changed. Reopen it before reading its assets.");
    }
    let (decoded, _) = unpack(bytes)?;
    let layout = parse(source, sha, &decoded)?;
    if layout.game != "Halo 2 · MCC" {
        return invalid("This asset reader requires a Halo 2 MCC map.");
    }
    Ok((layout, decoded))
}

#[derive(Serialize)]
pub struct RigidCollision {
    datum: u32,
    materials: Vec<u32>,
    planes: Vec<u8>,
    surfaces: Vec<u8>,
    edges: Vec<u8>,
    vertices: Vec<u8>,
}

pub fn rigid_collision(source: Source, expected: &str, index: usize) -> Result<RigidCollision> {
    let (layout, decoded) = mcc_asset_source(source, expected)?;
    let record = layout.records.get(index).ok_or_else(bad)?;
    if record.class != "coll" || record.start == 0 || record.address == 0 {
        return invalid("Choose collision data stored inside the open map.");
    }
    let tag = Reader(decoded.get(record.start..record.end).ok_or_else(bad)?);
    let block = |at: usize, stride: usize, max: usize| -> Result<(usize, usize)> {
        let count = tag.u32(at)? as usize;
        let offset = tag.u32(at + 4)?.checked_sub(record.address).ok_or_else(bad)? as usize;
        if count == 0 || count > max || offset < 52 {
            return invalid("Choose a rigid collision model with one region, one variant and one hull tree.");
        }
        tag.bytes(offset, count * stride)?;
        Ok((offset, count))
    };
    let (ids, count) = block(20, 4, 65535)?;
    let (region, _) = block(28, 12, 1)?;
    let (variant, _) = block(region + 4, 20, 1)?;
    let (tree, _) = block(variant + 4, 68, 1)?;
    if tag.u32(44)? != 1 || tag.u16(tree)? != 0 {
        return invalid("Only single-node collision can be exported with a rigid model.");
    }
    let rows = |slot: usize, stride: usize| -> Result<Vec<u8>> {
        let (start, len) = block(tree + 4 + slot * 8, stride, if slot == 1 { 32768 } else { 65535 })?;
        Ok(tag.bytes(start, len * stride)?.to_vec())
    };
    Ok(RigidCollision {
        datum: record.datum,
        materials: (0..count).map(|i| tag.u32(ids + i * 4)).collect::<Result<Vec<_>>>()?,
        planes: rows(1, 16)?,
        surfaces: rows(5, 8)?,
        edges: rows(6, 12)?,
        vertices: rows(7, 16)?,
    })
}

pub fn rigid_section(source: Source, expected: &str, index: usize) -> Result<RigidSection> {
    let (layout, decoded) = mcc_asset_source(source, expected)?;
    let model = layout.records.get(index).ok_or_else(bad)?;
    let (mut section, directory, payload) = rigid_metadata(&decoded, model)?;
    section.buffer.reserve(directory.len() + payload.len());
    section.buffer.extend_from_slice(directory);
    section.buffer.extend_from_slice(payload);
    Ok(section)
}

// Browsing needs only the eligible slots. Copy payloads only on explicit export.
fn rigid_metadata<'a>(decoded: &'a [u8], model: &Record) -> Result<(RigidSection, &'a [u8], &'a [u8])> {
    if model.class != "mode" || model.start == 0 || model.address == 0 {
        return invalid("Choose a render model stored inside the open map.");
    }
    let tag = Reader(decoded.get(model.start..model.end).ok_or_else(bad)?);
    let local = |at| -> Result<usize> {
        let offset = tag.u32(at)?.checked_sub(model.address).ok_or_else(bad)? as usize;
        if offset < 132 { return Err(bad()); }
        Ok(offset)
    };
    if tag.u32(20)? != 1 || tag.u32(36)? != 1 || tag.u32(96)? != 1 || tag.u32(72)? != 1 {
        return invalid("Choose a rigid model with one section, one node and one material.");
    }
    let section = local(40)?;
    let shader = local(100)? + 8;
    if tag.fourcc(shader)? != "shad" || tag.u32(shader + 4)? == u32::MAX
        || tag.u32(section + 80)? != model.datum || tag.u32(section + 72)? != 8
        || tag.u32(section + 64)? != 120 || tag.u16(section + 26)? != 3 {
        return invalid("This model uses a different material or vertex layout.");
    }
    let vertices = tag.u16(section + 4)? as usize;
    let triangles = tag.u16(section + 6)? as usize;
    let pos = tag.u32(section + 56)? as usize;
    let size = tag.u32(section + 60)? as usize;
    let r = Reader(decoded);
    if pos < 896 || pos + size > r.u32(16)? as usize || size < 132
        || size != 132 + tag.u32(section + 68)? as usize
        || size > 1024 + 56 * vertices + 2 * u16::MAX as usize
        || r.bytes(pos, 4)? != b"hklb" || r.bytes(pos + size - 4, 4)? != b"fklb" {
        return invalid("The local mesh buffer is missing, shared or incomplete.");
    }
    let limits = local(24)?;
    let bounds = (0..10).map(|n| tag.f32(limits + 4*n)).collect::<Result<Vec<_>>>()?;
    let directory = local(section + 76)?;
    let section = RigidSection {
        datum: model.datum, shader: tag.u32(shader + 4)?, bounds, vertices, triangles, buffer: Vec::new(),
    };
    Ok((section, tag.bytes(directory, 128)?, r.bytes(pos, size)?))
}
/// Assembly Halo2MCC / Halo2Xbox reference blocks use virtual addresses
/// relative to the owning record. Never follow a shared-cache address here.
pub fn references(source:Source,query:&crate::edition_gen3::ReferenceQuery)
    ->Result<Vec<crate::edition_gen3::ReferenceHit>> {
    let extension=source.path.extension().and_then(|v|v.to_str()).unwrap_or("").to_ascii_lowercase();
    if !source.path.is_absolute() || !matches!((extension.as_str(),source.member.is_some()),("map",false)|("iso"|"xiso",true)) {
        return invalid("Open a local Halo 2 map or an Xbox disc member.");
    }
    if !matches!(query.game.as_str(),"Halo 2 · MCC"|"Halo 2 · Xbox") ||
        (query.class=="scnr" && query.size!=0x3e0) {
        return invalid("Choose the matching Halo 2 Assembly plugin.");
    }
    let bytes=load(&source)?;
    let sha=hash(&bytes);
    if query.build!=sha {return invalid("Map changed. Reopen it before inspecting references.");}
    let (decoded,_)=unpack(bytes)?;
    let layout=parse(source,sha,&decoded)?;
    let record=layout.records.get(query.index).ok_or_else(bad)?;
    if layout.game!=query.game || record.class!=query.class ||
        layout.tags.get(query.index)!=Some(&format!("{} · {}",query.class,query.name)) {
        return invalid("Tag identity changed. Reopen the map.");
    }
    let mut ids=std::collections::BTreeMap::new();
    for (index,row) in layout.records.iter().enumerate(){
        ids.entry(row.datum).and_modify(|target|*target=None).or_insert(Some(index));
    }
    query.trace(|index,budget|{
    let record=layout.records.get(index).ok_or_else(bad)?;
    if record.address==0 || record.start==0 || record.end>decoded.len() || record.start>=record.end {
        return invalid("The selected tag has no local data in this map.");
    }
    let body=&decoded[record.start..record.end];
    query.walk(index,&record.class,budget,0,8,|address|{
        address.checked_sub(record.address).map(u64::from).ok_or_else(bad)
    },|offset,length|{
        let at=usize::try_from(offset).map_err(|_|bad())?;
        let end=at.checked_add(length).ok_or_else(bad)?;
        body.get(at..end).map(|s|s.to_vec()).ok_or_else(||
            crate::SparkError::Invalid("Reference outside the selected Halo 2 tag. Check the plugin version.".into()))
    },|datum|ids.get(&datum).copied().flatten())
    })
}

pub fn inspect(source: Source) -> Result<Layout> {
    let bytes = load(&source)?;
    let sha = hash(&bytes);
    let (decoded, _) = unpack(bytes)?;
    parse(source, sha, &decoded)
}
pub fn save(source: Source, sha: &str, changes: &[Change], dest: &Path) -> Result<Layout> {
    if !dest
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("map"))
        || dest.try_exists()?
    {
        return invalid("Choose a new .map filename. Existing files cannot be replaced.");
    }
    let raw = load(&source)?;
    if hash(&raw) != sha {
        return invalid("The original map changed. Reopen it before saving a copy.");
    }
    let compressed = raw.get(892..896) == Some(b"toof") && Reader(&raw).u32(4)? == 13;
    let original = if compressed { raw.clone() } else { vec![] };
    let (mut decoded, chunks) = unpack(raw)?;
    let doc = parse(source.clone(), sha.to_string(), &decoded)?;
    let mut edits = vec![];
    let mut seen = std::collections::BTreeSet::new();
    let mut unique=std::collections::HashSet::new();
    let mut duplicates=std::collections::HashSet::new();
    if changes.iter().any(|c|c.tag && doc.records.get(c.index).is_some_and(|r|r.class=="scnr")){
        for tag in &doc.records {
            if !unique.insert(tag.datum){duplicates.insert(tag.datum);}
        }
    }
    for change in changes {
        if !seen.insert((change.tag, change.index)) {
            return Err(bad());
        }
        if change.tag {
            let fields = doc.definitions.get(&change.index).ok_or_else(bad)?;
            if fields.len() != change.pose.len() {
                return Err(bad());
            }
            if doc.records[change.index].class == "scnr" {
                for (i, field) in fields.iter().enumerate() {
                    // Each weapon reference is followed by its loaded and total counts.
                    if field.reference.is_some() && field.label.starts_with("Profile ") && change.pose[i + 1] > change.pose[i + 2] {
                        return invalid("Total ammunition must include the rounds loaded at the start.");
                    }
                }
            }
            for (field, &v) in fields.iter().zip(&change.pose) {
                if v == field.value {
                    continue;
                }
                if !(0.0..=field.limit).contains(&v) || (v != 0. && !v.is_normal()) {
                    return invalid(format!(
                        "{} must be between 0 and {}.",
                        field.label, field.limit
                    ));
                }
                if let Some(minimum) = field.minimum_rounds {
                    if v.fract() != 0. || v < minimum as f32 {
                        return invalid(format!("{} requires a whole number from {minimum} to {}.", field.label, field.limit));
                    }
                    let at = field.offset;
                    if field.byte_count {
                        decoded[at] = v as u8;
                        edits.push(at);
                    } else {
                        decoded[at..at + 2].copy_from_slice(&(v as i16).to_le_bytes());
                        edits.extend(at..at + 2);
                    }
                    continue;
                }
                let data = if let Some(class) = &field.reference {
                    let target = doc.records.get(v as usize).ok_or_else(bad)?;
                    if v.fract() != 0. || &target.class != class {
                        return invalid("Choose a matching item from this map.");
                    }
                    if field.label.starts_with("Palette · ") && (target.datum==u32::MAX || duplicates.contains(&target.datum)) {
                        return invalid("Choose a palette tag with a unique identity in this map.");
                    }
                    target.datum.to_le_bytes()
                } else {
                    v.to_le_bytes()
                };
                let at = field.offset;
                decoded[at..at + 4].copy_from_slice(&data);
                edits.extend(at..at + 4);
            }
            continue;
        }
        let item = doc.objects.get(change.index).ok_or_else(bad)?;
        if item.pose.len() != change.pose.len() {
            return Err(bad());
        }
        for (i, &v) in change.pose.iter().enumerate() {
            if v == item.pose[i] {
                continue;
            }
            if let Some(ai) = item.ai.as_ref().filter(|ai| i >= ai.axes) {
                let choice = ai.choices.get(i - ai.axes).ok_or_else(bad)?;
                if v != -1.
                    && !doc.palettes[choice.palette]
                        .iter()
                        .any(|&(id, _)| f32::from(id) == v)
                {
                    return invalid("Choose the squad default or a compatible character or weapon from this map.");
                }
                let at = choice.offset;
                decoded[at..at + 2].copy_from_slice(&(v as i16).to_le_bytes());
                edits.extend(at..at + 2);
                continue;
            }
            if i == 6 && item.ai.is_none() {
                if !doc
                    .palettes
                    .get(&item.kind)
                    .is_some_and(|options| options.iter().any(|(id, _)| *id as f32 == v))
                {
                    return invalid("Choose a compatible asset from this map.");
                }
                if matches!(item.kind.as_str(), "Pickup" | "Vehicle spawn") {
                    let record = doc.records.get(v as usize).ok_or_else(bad)?;
                    let required = if item.kind == "Pickup" { "itmc" } else { "vehc" };
                    if record.class != required { return Err(bad()); }
                    let at = item.offset + 28;
                    decoded[at..at + 4].copy_from_slice(&record.datum.to_le_bytes());
                    edits.extend(at..at + 4);
                    continue;
                }
                let slot = item.offset - 8;
                decoded[slot..slot + 2].copy_from_slice(&(v as u16).to_le_bytes());
                edits.extend(slot..slot + 2);
                continue;
            }
            if !v.is_finite()
                || v.abs()
                    > if i < 3 {
                        32768.0
                    } else {
                        std::f32::consts::TAU * 2.0
                    }
            {
                return invalid("Use finite world coordinates and angles within two rotations.");
            }
            let offset = item.axis_offset(i);
            decoded[offset..offset + 4].copy_from_slice(&v.to_le_bytes());
            edits.extend(offset..offset + 4);
        }
    }
    if edits.is_empty() {
        return invalid("Change a placement or tag before saving a copy.");
    }
    let output = if chunks.is_empty() {
        decoded
    } else {
        let packed = repack(&decoded, &chunks, &edits, &original)?;
        drop(original);
        let (check, _) = unpack(packed.clone())?;
        if check[896..] != decoded[896..] {
            return invalid("Repacked map did not match the edited data. No file was saved.");
        }
        packed
    };
    let digest = hash(&output);
    crate::project::atomic_write_checked(
        dest,
        &output,
        false,
        Some(&crate::project::FileRevision::default()),
    )?;
    drop(output);
    let saved = inspect(Source {
        path: dest.to_owned(),
        member: None,
    })?;
    if saved.sha != digest
        || changes.iter().any(|c| {
            if c.tag {
                saved
                    .definitions
                    .get(&c.index)
                    .is_none_or(|fields| fields.iter().map(|f| f.value).ne(c.pose.iter().copied()))
            } else {
                saved.objects.get(c.index).is_none_or(|o| o.pose != c.pose)
            }
        })
    {
        return invalid("The written map did not pass readback. Keep the original and inspect the separate copy.");
    }
    Ok(saved)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn magazine_fields_use_short_offsets_and_skip_external_data() {
        let mut data = vec![0u8; 0x400];
        let records = [Record { class: "weap".into(), datum: 1, address: 0x4000, start: 16, end: 16 + 0x334 + 0x5c }];
        data[16] = 2;
        data[16 + 0x2c0] = 1;
        data[16 + 0x2c4..16 + 0x2c8].copy_from_slice(&0x4334u32.to_le_bytes());
        let base = 16 + 0x334;
        for (at, value) in [(6, 120u16), (8, 300), (10, 60), (12, 240), (20, 60)] {
            data[base + at..base + at + 2].copy_from_slice(&value.to_le_bytes());
        }
        let fields = properties(&data, &records, false);
        let ammo: Vec<_> = fields[&0].iter().filter_map(|f| f.minimum_rounds.map(|min| (f.offset - base, f.value, min))).collect();
        assert_eq!(ammo, [(6,120.,0),(8,300.,0),(10,60.,1),(12,240.,0),(20,60.,0)]);
        data[16 + 0x2c0] = 2;
        assert_eq!(properties(&data, &records, false)[&0].len(), 4);
    }
    #[test]
    fn weapon_rates_stay_in_local_barrels() {
        let mut data = vec![0u8; 0x600];
        let records = [Record { class: "weap".into(), datum: 1, address: 0x4000, start: 16, end: 16 + 0x334 + 2 * 0xec }];
        data[16] = 2;
        data[16 + 0x2d0] = 2;
        data[16 + 0x2d4..16 + 0x2d8].copy_from_slice(&0x4334u32.to_le_bytes());
        let at = 16 + 0x334 + 0xec + 4;
        data[at..at + 4].copy_from_slice(&6.5f32.to_le_bytes());
        let fields = properties(&data, &records, false);
        let rate = fields[&0].iter().find(|f| f.label == "Barrel 2 · Initial shots per second").unwrap();
        assert_eq!((rate.offset, rate.value), (at, 6.5));
        assert_eq!(fields[&0].len(), 16);
        assert_eq!(properties(&data, &records, true)[&0].len(), 4);
        for ptr in [0u32, 0x4330, 0x4335, 0x4338, u32::MAX] {
            data[16 + 0x2d4..16 + 0x2d8].copy_from_slice(&ptr.to_le_bytes());
            assert_eq!(properties(&data, &records, false)[&0].len(), 4);
        }
    }
    #[test]
    fn mcc_texture_raw_and_compressed_blocks_require_exact_lengths() {
        let mut block = vec![0x21; 262144];
        let tail = b"last mip";
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(tail).unwrap();
        let compressed = encoder.finish().unwrap();
        let mut packed = 2u32.to_le_bytes().to_vec();
        packed.extend_from_slice(&(-262144i32).to_le_bytes());
        packed.extend_from_slice(&(compressed.len() as u32).to_le_bytes());
        packed.extend_from_slice(&block);
        packed.extend_from_slice(&compressed);
        block.extend_from_slice(tail);
        assert_eq!(texture_chunks(&packed, block.len()).unwrap(), block);
        for wrong in [0, block.len()-1, block.len()+1] {
            assert!(texture_chunks(&packed, wrong).is_err());
        }
        packed.push(0);
        assert!(texture_chunks(&packed, block.len()).is_err());
        packed.pop();
        *packed.last_mut().unwrap() ^= 1;
        assert!(texture_chunks(&packed, block.len()).is_err());
        packed.pop();
        assert!(texture_chunks(&packed, block.len()).is_err());
    }

    fn change_ai(doc: &Layout, index: usize, pose: &mut [f32]) {
        let ai = doc.objects[index].ai.as_ref().unwrap();
        for (k, choice) in ai.choices.iter().enumerate() {
            let slot = &mut pose[ai.axes + k];
            if let Some((id, _)) = doc.palettes[choice.palette]
                .iter()
                .find(|(id, _)| f32::from(*id) != *slot)
            {
                *slot = f32::from(*id);
            }
        }
        println!(
            "{} {} AI start edited, {} choices",
            doc.game,
            doc.scenario,
            ai.choices.len()
        );
    }
    fn tag_edits(doc: &Layout) -> Vec<Change> {
        let mut classes = std::collections::BTreeSet::new();
        let mut result = vec![];
        for (&index, fields) in &doc.definitions {
            let class = &doc.records[index].class;
            if classes.contains(class) {
                continue;
            }
            let mut pose: Vec<_> = fields.iter().map(|f| f.value).collect();
            let f = &fields[0];
            if let Some(c) = &f.reference {
                let Some(choice) = doc
                    .records
                    .iter()
                    .enumerate()
                    .find(|(i, t)| &t.class == c && *i as f32 != f.value)
                else {
                    continue;
                };
                pose[0] = choice.0 as f32;
            } else {
                pose[0] = if pose[0] >= 0.75 { 0.5 } else { 0.75 };
            }
            classes.insert(class.clone());
            result.push(Change {
                tag: true,
                index,
                pose,
            });
        }
        println!(
            "{} {} editable definitions {} changed classes {:?}",
            doc.game,
            doc.scenario,
            doc.definitions.len(),
            classes
        );
        assert!(classes.contains("ligh") || classes.contains("proj"));
        if doc.scenario.ends_with("lockout") {
            assert!(classes.contains("itmc"));
        }
        result
    }
    #[test]
    #[ignore = "requires owned MCC Zanzibar"]
    fn installed_assembly_halo2_references() {
        let path=PathBuf::from(std::env::var_os("SPARK_MCC_PLACEMENT_ROOT").unwrap())
            .join("halo2/h2_maps_win64_dx11/zanzibar.map");
        let source=Source{path,member:None};
        let layout=inspect(source.clone()).unwrap();
        assert_eq!(layout.sha,"563bef8cc5f8f8cf28112eff44f4e1377e1f012b69f65e3e2e9a04484c497ca7");
        let index=layout.records.iter().position(|r|r.datum==3782803456).unwrap();
        let name=layout.tags[index].split_once(" · ").unwrap().1;
        let query=serde_json::from_value(serde_json::json!({
            "game":layout.game,"build":layout.sha,"index":index,"name":name,"class":"scnr","size":992,
            "schemas":{"scen":{"size":196,"fields":[{"offset":56,"stride":0,"children":[]}] }},
            "fields":[
                {"offset":8,"stride":8,"children":[{"offset":4,"stride":0,"children":[]}]},
                {"offset":88,"stride":40,"children":[{"offset":4,"stride":0,"children":[]}]}
            ]
        })).unwrap();
        let hits=references(source.clone(),&query).unwrap();
        for (field,datum) in [(0,3782868993u32),(1,3782885997u32)] {
            let first=hits.iter().find(|hit|hit.owner==index && hit.path==[(field,0),(0,0)]).unwrap();
            assert_eq!(first.datum,datum);
            assert_eq!(layout.records[first.target.unwrap()].datum,datum);
        }
        let fields=&layout.definitions[&index];
        assert!(hits.iter().any(|h|layout.records[h.owner].class=="scen" &&
            h.target.is_some_and(|id|layout.records[id].class=="hlmt")));
        let slot=fields.iter().position(|f|f.label=="Palette · Scenery 1").unwrap();
        let other=fields.iter().find(|f|f.reference.as_deref()==Some("scen") && f.value!=fields[slot].value).unwrap();
        let mut pose:Vec<_>=fields.iter().map(|field|field.value).collect();
        let temp=tempfile::tempdir_in(std::env::var_os("SPARK_GENERATED_ROOT").unwrap()).unwrap();
        let dest=temp.path().join("zanzibar.map");
        pose[slot]=index as f32;
        assert!(save(source.clone(),&layout.sha,&[Change{tag:true,index,pose:pose.clone()}],&dest).is_err());
        assert!(!dest.exists());
        pose[slot]=other.value;
        let saved=save(source.clone(),&layout.sha,&[Change{tag:true,index,pose}],&dest).unwrap();
        let mut query=query;
        query.build=saved.sha.clone();
        let changed=references(saved.source,&query).unwrap();
        let replacement=layout.records[other.value as usize].datum;
        assert_eq!(changed.len(),hits.len());
        for (a,b) in hits.iter().zip(&changed) {
            assert_eq!(a.path,b.path);
            assert_eq!(b.datum,if a.path==[(1,0),(0,0)]{replacement}else{a.datum});
        }
        assert_eq!(hash(&load(&source).unwrap()),layout.sha);
    }

    #[test]
    #[ignore = "requires locally installed retail maps"]
    fn installed_map_edits() {
        if let Ok(path) = std::env::var("SPARK_LAYOUT_DISC") {
            let maps = disc(Path::new(&path)).unwrap();
            assert!(maps.iter().any(|s| s.eq_ignore_ascii_case("lockout.map")
                || s.eq_ignore_ascii_case("bloodgulch.map")));
            println!("{} Xbox disc entries", maps.len());
            if let Some(name) = maps.iter().find(|s| s.eq_ignore_ascii_case("lockout.map")) {
                let mut errors = vec![];
                for entry in &maps {
                    if matches!(
                        entry.to_ascii_lowercase().as_str(),
                        "mainmenu.map" | "shared.map" | "single_player_shared.map"
                    ) {
                        continue;
                    }
                    match inspect(Source {
                        path: path.clone().into(),
                        member: Some(entry.clone()),
                    }) {
                        Ok(d) => {
                            if entry.eq_ignore_ascii_case("04b_floodlab.map") {
                                assert!(d
                                    .objects
                                    .iter()
                                    .any(|o| o.ai.as_ref().is_some_and(|s| s.owners == 4)));
                            }
                            if entry.eq_ignore_ascii_case("01b_spacestation.map") {
                                let index = d
                                    .objects
                                    .iter()
                                    .position(|o| o.ai.is_some())
                                    .expect("Xbox squad starts");
                                let mut pose = d.objects[index].pose.clone();
                                pose[0] += 0.25;
                                pose[3] = 0.25;
                                change_ai(&d, index, &mut pose);
                                assert_eq!(d.objects[index].ai.as_ref().unwrap().choices.len(), 3);
                                let tmp = tempfile::tempdir().unwrap();
                                let copy = save(
                                    d.source.clone(),
                                    &d.sha,
                                    &[Change {
                                        tag: false,
                                        index,
                                        pose,
                                    }],
                                    &tmp.path().join("station.map"),
                                )
                                .unwrap();
                                let original = load(&d.source).unwrap();
                                let revised = load(&copy.source).unwrap();
                                let p = d.objects[index].offset;
                                assert_eq!(
                                    original[p + 12..p + 16],
                                    revised[p + 12..p + 16],
                                    "reference frame changed"
                                );
                                assert_eq!(hash(&original), d.sha);
                            }
                            println!(
                                "Xbox {entry} {} tags {} placements",
                                d.tags.len(),
                                d.objects.len()
                            );
                        }
                        Err(e) => errors.push(format!("{entry} {e}")),
                    }
                }
                assert!(errors.is_empty(), "{errors:?}");
                let source = Source {
                    path: path.into(),
                    member: Some(name.clone()),
                };
                let layout = inspect(source.clone()).unwrap();
                let mut pose = layout.objects[0].pose.clone();
                pose[0] += 0.25;
                let out = tempfile::tempdir().unwrap();
                let mut changes = tag_edits(&layout);
                changes.push(Change {
                    tag: false,
                    index: 0,
                    pose,
                });
                let revised =
                    save(source, &layout.sha, &changes, &out.path().join("xbox.map")).unwrap();
                assert_eq!(revised.tags, layout.tags);
            }
        }
        if let Ok(roots) = std::env::var("SPARK_LAYOUT_ROOTS") {
            let mut errors = vec![];
            for root in roots.split('|') {
                for entry in std::fs::read_dir(root).unwrap() {
                    let path = entry.unwrap().path();
                    if !path.extension().is_some_and(|s| s == "map")
                        || matches!(
                            path.file_stem().and_then(|s| s.to_str()),
                            Some("shared" | "single_player_shared" | "mainmenu" | "ui")
                        )
                    {
                        continue;
                    }
                    match inspect(Source {
                        path: path.clone(),
                        member: None,
                    }) {
                        Ok(d) => println!(
                            "{} {} placements, {} palettes",
                            path.file_name().unwrap().to_string_lossy(),
                            d.objects.len(),
                            d.palettes.len()
                        ),
                        Err(e) => errors.push(format!("{} {e}", path.display())),
                    }
                }
            }
            assert!(errors.is_empty(), "{errors:?}");
        }
        let Ok(files) = std::env::var("SPARK_LAYOUT_MAPS") else {
            assert!(std::env::var_os("SPARK_LAYOUT_DISC").is_some());
            return;
        };
        let tmp = tempfile::tempdir().unwrap();
        for (i, p) in files.split('|').enumerate() {
            let source = Source {
                path: p.into(),
                member: None,
            };
            let doc = inspect(source.clone()).unwrap_or_else(|e| panic!("{p}: {e}"));
            println!(
                "{} {} tags={} objects={}",
                doc.game,
                doc.scenario,
                doc.tags.len(),
                doc.objects.len()
            );
            assert!(!doc.tags.is_empty());
            if doc.sha == "563bef8cc5f8f8cf28112eff44f4e1377e1f012b69f65e3e2e9a04484c497ca7" {
                let follow = |datum: u32, role: &str| {
                    let i = doc.records.iter().position(|r| r.datum == datum).unwrap();
                    let link = doc.links[&i].iter().find(|l| l.role == role).unwrap();
                    doc.records[link.target.unwrap()].datum
                };
                let vehicles = &doc.palettes["Vehicle spawn"];
                assert!(vehicles.len() >= 2);
                assert!(vehicles.iter().all(|(id, _)| doc.records[*id as usize].class == "vehc"));
                let (index, spawn) = doc.objects.iter().enumerate()
                    .find(|(_, row)| row.kind == "Vehicle spawn" && row.pose.len() == 7).unwrap();
                eprintln!("Zanzibar {} {:?} {:?}", spawn.label, spawn.pose, vehicles);
                let mut pose = spawn.pose.clone();
                pose[6] = doc.palettes["Pickup"][0].0 as f32;
                let rejected = tmp.path().join("invalid.map");
                assert!(save(source.clone(), &doc.sha, &[Change { index, pose, tag: false }], &rejected).is_err());
                assert!(!rejected.exists());
                let sign = doc.objects.iter().filter(|row| row.kind == "Scenery").nth(25).unwrap();
                assert_eq!(sign.pose[6], 21.0);
                assert_eq!(doc.records[doc.scenery_tags[&21]].datum, 0xe2dc00c6);
                let model = follow(0xe2dc00c6, "Model");
                assert_eq!(model, 0xe2dd00c7);
                assert_eq!(follow(model, "Collision"), 0xe2e200cc);
                let collision = doc.records.iter().position(|r| r.datum == 0xe2e200cc).unwrap();
                let hull = rigid_collision(source.clone(), &doc.sha, collision).unwrap();
                assert_eq!(hull.materials.len(), 2);
                assert_eq!((hull.planes.len(), hull.surfaces.len(), hull.edges.len(), hull.vertices.len()),
                    (9 * 16, 12 * 8, 24 * 12, 16 * 16));
                let render = follow(model, "Render model");
                assert_eq!(render, 0xe2de00c8);
                let slot = doc.records.iter().position(|r| r.datum == render).unwrap();
                assert!(doc.rigid_models.contains(&slot));
                let model = rigid_section(source.clone(), &doc.sha, slot).unwrap();
                assert_eq!((model.vertices, model.triangles, model.shader), (40, 24, 0xe2df00c9));
                assert_eq!(hash(&model.buffer), "d6db5c04d3bce7cb3817e71efe431697bd87952941c9be5d8d3400218197620e");
                let shader = follow(render, "Shader");
                assert_eq!(shader, 0xe2df00c9);
                assert_eq!(follow(shader, "Bitmap"), 0xe2e000ca);
                if source.path.with_file_name("textures.dat").is_file() {
                    let bitmap = doc.records.iter().position(|r| r.datum == 0xe2e000ca).unwrap();
                    for (image, expected) in [
                        "b9333b607c88a74d3fe3794d7d6924aad12c85c38f73aeef1fc27200dd9b1aeb",
                        "ccc6e114425f0928768a4e69cc9e8f8da5f1823188d8caf10b82b4288c0b0312",
                        "1fe64ff7eada48d2119f36150be45f83da8ad51347e4706c9ad32f6c65a24359",
                        "a746a9cbd42240ee1f01dcd213ff2df60d0bcfe0bfdc336695eab06ebf353727",
                        "45544ac87751e4797ba1a53657c8d9a613dcd149b6c46068bc32e62e7e15af80",
                    ].iter().enumerate() {
                        let page = edition_bitmap(source.clone(), &doc.sha, bitmap, image).unwrap();
                        assert_eq!((page.images, page.levels), (5, 7));
                        assert_eq!(page.payload_sha, *expected);
                        use base64::{engine::general_purpose::STANDARD,Engine};
                        let dds=STANDARD.decode(&page.dds).unwrap();
                        let tag=ce_bitmap_bytes(&dds,expected).unwrap();
                        assert_eq!(&tag[172..tag.len()-112],&dds[128..]);
                        assert_eq!(&tag[tag.len()-28..tag.len()-26],&6u16.to_be_bytes());
                        assert!(ce_bitmap_bytes(&dds,"stale").is_err());
                    }
                }
                assert_eq!(follow(shader, "Shader template"), 0xe1ab429e);
                assert!(doc.external.iter().any(|&i| doc.records[i].datum == 0xe1ab429e));
            }
            if doc.sha == "97d034dca2109adde65e56c0ab78ee56f72045b56bf9b3200f304d5e1ff4c61e" {
                let mut pads = Vec::new();
                for point in [[-3.47,6.43,-7.95], [6.77,-2.59,-5.84], [4.30,-8.73,-11.15]] {
                    let row = doc.objects.iter().find(|o| o.kind == "Pickup" &&
                        o.pose.iter().zip(point).all(|(v, p)| (v-p).abs() < 0.35)).unwrap();
                    eprintln!("Lockout {} {:?}", row.label, row.pose);
                    assert_eq!(row.pose.len(), 7);
                    pads.push(row.pose[6]);
                }
                assert_eq!(pads[0], pads[1]);
                assert_ne!(pads[1], pads[2]);
            }
            let dest = tmp.path().join(format!("edit{i}.map"));
            let mut changes: Vec<_> = doc
                .objects
                .iter()
                .enumerate()
                .filter(|(i, item)| {
                    *i < 5
                        || doc.objects[..*i]
                            .iter()
                            .all(|other| other.kind != item.kind)
                })
                .map(|(index, row)| {
                    let mut pose = row.pose.clone();
                    pose[0] += 0.25;
                    if pose.len() >= 4 {
                        pose[3] = 0.25;
                    }
                    if row.ai.is_some() {
                        change_ai(&doc, index, &mut pose);
                    } else if pose.len() == 7 {
                        let options = &doc.palettes[&row.kind];
                        if let Some((slot, _)) =
                            options.iter().find(|(slot, _)| *slot as f32 != pose[6])
                        {
                            pose[6] = *slot as f32;
                        }
                    }
                    Change {
                        tag: false,
                        index,
                        pose,
                    }
                })
                .collect();
            assert!(!changes.is_empty());
            changes.extend(tag_edits(&doc));
            let result = save(source.clone(), &doc.sha, &changes, &dest).unwrap();
            let membership = |map: &Layout| {
                map.objects.iter().map(|o| o.ai.as_ref().map(|a| (a.squad, a.owners, a.frame)))
                    .collect::<Vec<_>>()
            };
            assert_eq!(membership(&doc), membership(&result));
            if p.ends_with("03a_oldmombasa.map") {
                let mut sizes = std::collections::BTreeMap::new();
                for (squad, owners, frame) in membership(&result).into_iter().flatten() {
                    if owners == 1 {
                        *sizes.entry((squad, frame)).or_insert(0) += 1;
                    }
                }
                assert!(sizes.len() > 1 && sizes.values().any(|&n| n > 1));
            }
            let (mut before, _) = unpack(load(&source).unwrap()).unwrap();
            let (after, _) = unpack(load(&result.source).unwrap()).unwrap();
            for change in &changes {
                if change.tag {
                    let p = doc.definitions[&change.index][0].offset;
                    before[p..p + 4].copy_from_slice(&after[p..p + 4]);
                } else {
                    let obj = &doc.objects[change.index];
                    for (i, v) in change.pose.iter().enumerate() {
                        if *v == obj.pose[i] {
                            continue;
                        }
                        let area = if let Some(ai) = obj.ai.as_ref().filter(|a| i >= a.axes) {
                            let p = ai.choices[i - ai.axes].offset;
                            p..p + 2
                        } else if i == 6 && matches!(obj.kind.as_str(), "Pickup" | "Vehicle spawn") {
                            obj.offset + 28..obj.offset + 32
                        } else if i == 6 {
                            obj.offset - 8..obj.offset - 6
                        } else {
                            obj.axis_offset(i)..obj.axis_offset(i) + 4
                        };
                        before[area.clone()].copy_from_slice(&after[area]);
                    }
                }
            }
            if doc.game.ends_with("MCC") {
                before[784..788].copy_from_slice(&after[784..788]);
            }
            assert!(before == after, "unexpected edit outside authored fields");
            assert_ne!(result.sha, doc.sha);
            assert_eq!(doc.tags, result.tags);
            assert_eq!(doc.sha, crate::maps::hash_file(&source.path).unwrap());
            assert!(save(source, &doc.sha, &changes, &dest).is_err());
        }
    }
}

/// Map picker candidates only. The game-specific reader validates the selected file.
pub fn installed_maps(root: &Path) -> Result<Vec<(&'static str, Vec<std::path::PathBuf>)>> {
    let mut groups = Vec::new();
    for (game, folder) in [
        ("Halo 2", "halo2/h2_maps_win64_dx11"),
        ("Halo 3", "halo3/maps"),
        ("Halo 3: ODST", "halo3odst/maps"),
        ("Halo: Reach", "haloreach/maps"),
    ] {
        let dir = root.join(folder);
        if !dir.is_dir() || crate::reject_links(&dir).is_err() {
            continue;
        }
        let mut levels = Vec::new();
        let Ok(files) = std::fs::read_dir(dir) else {
            continue;
        };
        for entry in files.flatten() {
            let path = entry.path();
            if !path
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("map"))
                || !entry.file_type().is_ok_and(|k| k.is_file())
            {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if matches!(
                name.as_str(),
                "campaign.map" | "shared.map" | "single_player_shared.map" | "mainmenu.map"
            ) {
                continue;
            }
            levels.push(path);
        }
        if !levels.is_empty() {
            levels.sort();
            groups.push((game, levels));
        }
    }
    Ok(groups)
}
