//! Read-only MCC tag directories. Layout references: Reclaimer 36224d7a,
//! Blam/MccHalo3/CacheFileU6 and Blam/MccHaloReach/CacheFileU8.
//! No Halo 1 definitions or virtual addresses are shared with these caches.
use crate::{invalid, reject_links, Result, SparkError};
use serde::Serialize;
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

#[derive(Serialize)]
pub struct Catalog {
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

pub fn inspect(path: &Path) -> Result<Option<Catalog>> {
    if !path
        .extension()
        .is_some_and(|v| v.eq_ignore_ascii_case("map"))
    {
        return Ok(None);
    }
    reject_links(path)?;
    let mut file = File::open(path)?;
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
    let physical = |at| word(&h, at).wrapping_add(word(&h, 1228)) as u64;
    let offsets = read(&mut file, size, physical(44), count * 4)?;
    let names = read(&mut file, size, physical(36), bytes)?;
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
    if !tags.iter().any(|t| t.1 == "scnr") || file.metadata()?.modified()? != meta.modified()? {
        return Err(bad());
    }
    Ok(Some(Catalog {
        game,
        build: build.into(),
        scenario: name(&h[224..480])?,
        tags,
    }))
}
