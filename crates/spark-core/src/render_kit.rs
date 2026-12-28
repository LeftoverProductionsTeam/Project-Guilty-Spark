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

pub fn preview_kit_object_model(root: &Path, class: &str, path: &str) -> Result<KitModelPreview> {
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
    decode(root, read_tag(root, model, "mod2", "gbxmodel", 64 << 20)?)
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

fn decode(root: &Path, mut d: Vec<u8>) -> Result<KitModelPreview> {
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
    let mut references = Vec::new();
    for (i, at) in block(&mut d, &mut cursor, 284, 32, 32)?.enumerate() {
        let class = String::from_utf8_lossy(&d[at..at + 4]).into_owned();
        let path = if Reader(&d).u32(at + 8)? == 0 {
            String::new()
        } else {
            let name = dependency(&d, at, cursor)?.to_owned();
            cursor += name.len() + 1;
            name
        };
        references.push((class, path));
        d[at..at + 4].reverse();
        d[at + 12..at + 16].copy_from_slice(&(i as u32 + 1).to_le_bytes());
    }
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
    mesh.label = "Editing kit model".into();
    let mut warnings = Vec::new();
    let mut shaders = Vec::new();
    let mut paths = Vec::new();
    for (i, (class, path)) in references.iter().enumerate() {
        let id = i as u32 + 1;
        if !mesh.material_ranges.iter().any(|r| r.shader_tag_id == id) {
            continue;
        }
        match material(root, id, class, path, &mut paths) {
            Ok(shader) => shaders.push(shader),
            Err(e) => warnings.push(format!("{path}: {e}")),
        }
    }
    let mut images = HashMap::new();
    let (mut raw, mut rgba) = (16 << 20, 64 << 20);
    for (i, name) in paths.iter().enumerate() {
        if !shaders
            .iter()
            .any(|s| s.references.iter().any(|r| r.target_id == i as u32))
        {
            continue;
        }
        match read_tag(root, name, "bitm", "bitmap", 64 << 20)
            .and_then(|tag| bitmap(&tag, &mut raw, &mut rgba))
        {
            Ok(image) => {
                images.insert(i as u32, image);
            }
            Err(e) => warnings.push(format!("{name}: {e}")),
        }
    }
    Ok(KitModelPreview {
        mesh,
        shaders,
        images,
        warnings,
    })
}

#[derive(serde::Serialize)]
pub struct KitModelPreview {
    mesh: MeshData,
    shaders: Vec<Tag>,
    images: HashMap<u32, KitImage>,
    warnings: Vec<String>,
}

#[derive(serde::Serialize)]
struct KitImage {
    digest: String,
    levels: Vec<String>,
    bytes: usize,
}

// HEK bitmap v7 stores the processed image block after the optional color
// plate. Only flat single-image tags can be bound without a sequence index.
fn bitmap(tag: &[u8], raw: &mut usize, rgba: &mut usize) -> Result<KitImage> {
    use crate::bitmap_preview::{base64, dds_top_mip, flat_mip_span, pixel_encoding};
    use sha2::{Digest, Sha256};
    let r = Reader(tag);
    let long = |at| r.u32(at).map(|v| v.swap_bytes() as usize);
    let word = |at| r.u16(at).map(u16::swap_bytes);
    if word(56)? != 7 || word(64)? != 0 || long(160)? != 1 || long(148)? > 256 {
        return invalid("Choose a single 2D editing kit bitmap");
    }
    let start = 172 + long(92)?;
    let size = long(112)?;
    let table = start + size;
    let p = table + long(148)? * 64;
    if p + 48 != tag.len()
        || r.bytes(p, 4)? != b"bitm"
        || word(p + 8)? != 1
        || word(p + 10)? != 0
        || word(p + 14)? & 8 != 0
        || long(p + 24)? != 0
    {
        return invalid("Unsupported kit image layout");
    }
    let (format, compressed, stride) = pixel_encoding(word(p + 12)?, false)?;
    let levels = word(p + 20)? as usize + 1;
    let mut bytes = 0;
    let mut images = Vec::new();
    if size > *raw {
        return invalid("Kit model exceeds the packed texture preview budget");
    }
    for i in 0..levels {
        let span = flat_mip_span(
            word(p + 4)?,
            word(p + 6)?,
            compressed,
            stride,
            levels,
            i,
            size,
            false,
        )?;
        bytes += span.width as usize * span.height as usize * 4;
        if bytes > *rgba {
            return invalid("Kit model exceeds the viewport texture budget");
        }
        let pixels = r.bytes(start + span.offset, span.size)?;
        images.push(base64(&dds_top_mip(
            span.width,
            span.height,
            format,
            pixels,
        )?));
    }
    *rgba -= bytes;
    *raw -= size;
    Ok(KitImage {
        digest: crate::hex_bytes(Sha256::digest(tag)),
        levels: images,
        bytes,
    })
}

// Adapt BE scalar fields and inline dependency strings for the existing
// material reader. IDs are local to this response, never map tag references.
fn material(root: &Path, id: u32, class: &str, path: &str, paths: &mut Vec<String>) -> Result<Tag> {
    let (ext, len, links, shorts, floats): (_, usize, &[usize], &[usize], &[usize]) = match class {
        "soso" => (
            "shader_model",
            440,
            &[164, 188, 220, 356],
            &[40, 76, 112, 114, 212, 214],
            &[116, 120, 124, 128, 132, 136, 140, 156, 160, 216, 236],
        ),
        "senv" => (
            "shader_environment",
            836,
            &[136, 184, 204, 252, 296, 804],
            &[40, 42, 108, 176, 244],
            &[4, 8, 12, 16, 180, 200, 248, 292],
        ),
        _ => return invalid(format!("Unsupported kit shader {path} ({class})")),
    };
    let file = read_tag(root, path, class, ext, 1 << 20)?;
    let mut data = Reader(&file).bytes(64, len)?.to_vec();
    let mut cursor = 64 + len;
    if class == "senv" {
        // Compiled maps have a bump repeat pair here. These bytes are
        // reserved in loose tags. Use the authored scalar, as Invader does.
        data[0x138..0x140].fill(0);
        // Lens flare precedes the base map.
        if Reader(&data).u32(56)? != 0 {
            cursor += dependency(&file, 64 + 48, cursor)?.len() + 1;
        }
    }
    for &at in shorts {
        data[at..at + 2].reverse();
    }
    for &at in floats {
        data[at..at + 4].reverse();
    }
    let mut ids = HashMap::new();
    for &at in links {
        data[at + 12..at + 16].fill(255);
        // Reflection cubes require their own face layout and are not 2D textures.
        if Some(&at) == links.last() || Reader(&data).u32(at + 8)? == 0 {
            continue;
        }
        if &data[at..at + 4] != b"bitm" {
            return invalid("Invalid kit bitmap link");
        }
        let name = dependency(&file, 64 + at, cursor)?;
        cursor += name.len() + 1;
        let index = paths.iter().position(|p| p == name).unwrap_or_else(|| {
            paths.push(name.to_owned());
            paths.len() - 1
        }) as u32;
        data[at..at + 4].reverse();
        data[at + 12..at + 16].copy_from_slice(&index.to_le_bytes());
        ids.insert(index, "bitm".to_owned());
    }
    let mut tag = Tag {
        id,
        index: id as usize,
        class: class.into(),
        path: path.into(),
        data_offset: None,
        external: false,
        fields: vec![],
        references: vec![],
        primary_bitmap_status: None,
        shader_preview: None,
    };
    crate::maps::read_kit_shader(&data, &mut tag, &ids)?;
    if tag.shader_preview.is_none() {
        return invalid(format!("No base texture for {path}"));
    }
    Ok(tag)
}

#[test]
fn environment_repeat_flags_in_loose_shader_ignore_compiled_padding() {
    let root = tempfile::tempdir().unwrap();
    let file = root.path().join("sample.shader_environment");
    let mut tag = vec![0u8; 64 + 836];
    tag[36..40].copy_from_slice(b"senv");
    tag[60..64].copy_from_slice(b"blam");
    tag[64 + 108..64 + 110].copy_from_slice(&1u16.to_be_bytes());
    tag[64 + 292..64 + 296].copy_from_slice(&2.5f32.to_be_bytes());
    for offset in [312,316] {
        tag[64 + offset..64 + offset + 4].copy_from_slice(&99f32.to_le_bytes());
    }
    for (offset, name) in [(136, "base"), (184, "detail"), (296, "bump")] {
        tag[64 + offset..64 + offset + 4].copy_from_slice(b"bitm");
        tag[64 + offset + 8..64 + offset + 12].copy_from_slice(&(name.len() as u32).to_be_bytes());
        tag.extend_from_slice(name.as_bytes());
        tag.push(0);
    }
    std::fs::write(&file, &tag).unwrap();
    let mut paths = Vec::new();
    let material = material(root.path(), 3, "senv", "sample", &mut paths).unwrap();
    let preview = material.shader_preview.unwrap();
    assert_eq!(paths, ["base", "detail", "bump"]);
    assert!(preview.rescale_detail_maps);
    assert_eq!(preview.bump_repeat, None);
    assert_eq!(preview.bump_scale, 2.5);
    assert_eq!(std::fs::read(file).unwrap(), tag);
}
