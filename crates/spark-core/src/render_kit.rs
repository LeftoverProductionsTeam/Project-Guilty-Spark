//! Read loose HEK tags using Invader's object and GBXModel layouts. Translate
//! only the fields consumed by the existing mesh reader, in private memory.
use super::*;
use std::{io::Read, path::Path};

fn read_tag(root: &Path, path: &str, class: &str, extension: &str, limit: u64) -> Result<Vec<u8>> {
    let file = root.join(crate::safe_relative(&format!("{path}.{extension}"))?);
    crate::reject_links(&file)?;
    let input = std::fs::File::open(&file).map_err(|e| {
        crate::SparkError::Invalid(format!(
            "Check {path}.{extension} in the saved build tags folder ({e})"
        ))
    })?;
    if !input.metadata()?.is_file() {
        return invalid("Expected a regular editing kit tag");
    }
    let mut bytes = Vec::new();
    input.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit
        || bytes.len() < 64
        || &bytes[36..40] != class.as_bytes()
        || &bytes[60..64] != b"blam"
    {
        return invalid(format!("Unsupported or oversized {extension} tag"));
    }
    Ok(bytes)
}

fn dependency<'a>(data: &'a [u8], at: usize, start: usize) -> Result<&'a str> {
    let n = Reader(data).u32(at + 8)?.swap_bytes() as usize;
    if !(1..=254).contains(&n) || Reader(data).bytes(start + n, 1)? != [0] {
        return invalid("Missing or invalid editing kit model dependency");
    }
    std::str::from_utf8(&data[start..start + n])
        .map_err(|_| crate::SparkError::Invalid("Unreadable model path".into()))
}

pub fn preview_kit_object_model(root: &Path, class: &str, path: &str) -> Result<MeshData> {
    if !root.is_absolute() {
        return invalid("Select an absolute editing kit tags folder");
    }
    let data = read_tag(
        root,
        path,
        class,
        crate::quickforge::class_extension(class)?,
        8 << 20,
    )?;
    let size = match class {
        "itmc" => {
            let count = Reader(&data).u32(64)?.swap_bytes() as usize;
            if !(1..=32).contains(&count) {
                return invalid("No previewable items in this collection");
            }
            let item = dependency(&data, 156 + 36, 156 + 84 * count)?;
            let kind = match &data[192..196] {
                b"weap" => "weap",
                b"eqip" => "eqip",
                _ => return invalid("The first collection item is not equipment or a weapon"),
            };
            return preview_kit_object_model(root, kind, item);
        }
        "weap" => 1288,
        "vehi" => 1008,
        "bipd" => 1268,
        "scen" => 508,
        "ctrl" => 792,
        "mach" => 804,
        "eqip" => 944,
        _ => return invalid("Unsupported kit object"),
    };
    let model = dependency(&data, 104, 64 + size)?;
    if !matches!(&data[104..108], b"mod2" | b"mode") {
        return invalid("This object needs a GBX model");
    }
    decode(read_tag(root, model, "mod2", "gbxmodel", 64 << 20)?)
}

// HEK records are contiguous, followed by each record's children in order.
// Discard all serialized addresses, including the cache-only part offsets.
fn block(
    data: &mut [u8],
    cursor: &mut usize,
    at: usize,
    stride: usize,
    max: usize,
) -> Result<std::iter::StepBy<std::ops::Range<usize>>> {
    let count = Reader(data).u32(at)?.swap_bytes() as usize;
    if count > max {
        return invalid("Editing kit model exceeds preview limits");
    }
    let start = *cursor;
    Reader(data).bytes(start, count * stride)?;
    *cursor += count * stride;
    data[at..at + 4].reverse();
    data[at + 4..at + 8].copy_from_slice(&(start as u32).to_le_bytes());
    Ok((start..*cursor).step_by(stride))
}

fn decode(mut d: Vec<u8>) -> Result<MeshData> {
    let mut cursor = 296;
    Reader(&d).bytes(0, cursor)?;
    if d[56..58] != [0, 5] {
        return invalid("Expected a version 5 GBX model");
    }
    for at in [64, 68, 112, 116] {
        d[at..at + 4].reverse();
    }
    for m in block(&mut d, &mut cursor, 236, 64, 256)? {
        let _ = block(&mut d, &mut cursor, m + 52, 32, 256)?;
    }
    for n in block(&mut d, &mut cursor, 248, 156, 64)? {
        d[n + 36..n + 38].reverse();
        for word in d[n + 40..n + 68].chunks_exact_mut(4) {
            word.reverse();
        }
    }
    for r in block(&mut d, &mut cursor, 260, 76, 32)? {
        for p in block(&mut d, &mut cursor, r + 64, 88, 32)? {
            for word in d[p + 64..p + 74].chunks_exact_mut(2) {
                word.reverse();
            }
            let _ = block(&mut d, &mut cursor, p + 76, 80, 256)?;
        }
    }
    let mut strips = Vec::new();
    for g in block(&mut d, &mut cursor, 272, 48, 256)? {
        for p in block(&mut d, &mut cursor, g + 36, 132, 32)? {
            d[p + 4..p + 6].reverse();
            let start = cursor;
            let vertices = block(&mut d, &mut cursor, p + 32, 68, 65535)?;
            let count = vertices.len();
            for v in vertices {
                for offset in [0, 4, 8, 12, 16, 20, 48, 52, 60, 64] {
                    d[v + offset..v + offset + 4].reverse();
                }
                d[v + 56..v + 58].reverse();
                d[v + 58..v + 60].reverse();
            }
            if block(&mut d, &mut cursor, p + 44, 32, 65535)?.len() > 0 && count == 0 {
                return invalid("This kit model needs uncompressed vertices for preview");
            }
            let indices = cursor;
            let words = block(&mut d, &mut cursor, p + 56, 6, 43691)?.len() * 3;
            for (off, value) in [
                (72, words.saturating_sub(2)),
                (76, strips.len()),
                (88, count),
                (100, start),
            ] {
                d[p + off..p + off + 4].copy_from_slice(&(value as u32).to_le_bytes());
            }
            for pair in d[indices..cursor].chunks_exact(2) {
                strips.extend_from_slice(&[pair[1], pair[0]]);
            }
        }
    }
    let _ = block(&mut d, &mut cursor, 284, 32, 32)?;
    // Loose shader paths are not map datum IDs.
    d[284..288].fill(0);
    let end = d.len();
    d.extend_from_slice(&strips);
    let mut mesh = gbxmodel_static_mesh(
        &Reader(&d),
        Region {
            begin: 0,
            end,
            address: 0,
        },
        64,
        0,
        end,
        d.len(),
        false,
    )?;
    mesh.rig = None;
    mesh.label = "Editing kit geometry · untextured".into();
    Ok(mesh)
}
