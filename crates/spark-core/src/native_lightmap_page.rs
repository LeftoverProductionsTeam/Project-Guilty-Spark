//! Range checks for patching extracted lightmap pages. Layout follows Invader's
//! HEK bitmap.json and generate_hek_tag_data.py. Invader encodes the pixels.
use crate::{invalid, Result, SparkError};
use std::ops::Range;

struct Page {
    size: [u16; 2],
    pixels: Range<usize>,
}

// Spark's own writer for a single flat, already-encoded texture. Format
// reference: SnowyMouse/invader src/tag/hek/definition/bitmap.json,
// Aerocatia, 696830ff80af227e84e7237c2ef26eb2301ed110.
struct SceneryLayout {
    header: [u8;128],
    kind: u8,
    encoding: u8,
    w: u32,
    h: u32,
    levels: usize,
}

fn scenery_layout(dds:&[u8]) -> Result<SceneryLayout> {
    if dds.len() <= 128 || dds.len() > 16 * 1024 * 1024 {
        return invalid("Copy the model again with its original DDS texture");
    }
    let word = |i:usize| u32::from_le_bytes(dds[i..i+4].try_into().unwrap());
    let (w,h) = (word(16),word(12));
    if !w.is_power_of_two() || !h.is_power_of_two() || w > 4096 || h > 4096 {
        return invalid("CE scenery needs power-of-two texture dimensions up to 4096");
    }
    let (format,kind,encoding,stride) = match &dds[84..88] {
        b"DXT1" => ("DXT1",0,14,8),
        b"DXT3" => ("DXT3",1,15,16),
        b"DXT5" => ("DXT5",2,16,16),
        [0,0,0,0] if word(80)==0x40 => ("BGRX8",4,10,4),
        [0,0,0,0] if word(80)==0x41 => ("BGRA8",4,11,4),
        _ => return invalid("Choose a DXT1, DXT3, DXT5, BGRA8 or BGRX8 texture for CE scenery"),
    };
    let compressed=encoding>=14;
    let levels = word(28).max(1) as usize;
    let pixels = &dds[128..];
    let span = |level| crate::bitmap_preview::flat_mip_span(w as u16,h as u16,compressed,stride,levels,level,pixels.len(),false);
    let top = span(0)?;
    let last = span(levels-1)?;
    if last.offset + last.size != pixels.len() {
        return invalid("Unexpected data after the final scenery mip");
    }
    let mut header = crate::bitmap_preview::dds_header(w as u16,h as u16,format,top.size)?;
    if levels > 1 {
        header[10] |= 2;
        header[28..32].copy_from_slice(&(levels as u32).to_le_bytes());
        header[108..112].copy_from_slice(&0x401008u32.to_le_bytes());
    }
    Ok(SceneryLayout{header,kind,encoding,w,h,levels})
}

// Normalize only redundant single-surface metadata on the imported copy.
// Keep all masks, pitch, format, size and surface flags under strict comparison.
pub(crate) fn normalize_scenery_dds(dds:&mut [u8])->Result<bool>{
    let SceneryLayout{header,levels,..}=scenery_layout(dds)?;
    let mut candidate=[0u8;128];
    candidate.copy_from_slice(&dds[..128]);
    if candidate[24..28]==1u32.to_le_bytes(){candidate[24]=0;}
    if levels==1 {
        candidate[28]=0;
        candidate[10]&=!2;
        candidate[108]&=!8;
        candidate[110]&=!0x40;
    }
    if candidate!=header {
        return invalid("Choose a flat DDS with standard color masks and tightly packed mip levels. Cubemaps and volumes are unsupported");
    }
    let changed=dds[..128]!=header;
    if changed {dds[..128].copy_from_slice(&header);}
    Ok(changed)
}

pub(crate) fn scenery_bitmap(dds: &[u8]) -> Result<Vec<u8>> {
    let SceneryLayout{header,kind,encoding,w,h,levels}=scenery_layout(dds)?;
    let pixels=&dds[128..];
    let compressed=encoding>=14;
    if header[..128] != dds[..128] {
        return invalid("The DDS header differs from Spark's saved flat texture");
    }
    let table = 172 + pixels.len();
    let mut tag = vec![0u8; table+112];
    tag[36..40].copy_from_slice(b"bitm");
    tag[47]=64;
    tag[57]=7;
    tag[58]=0;
    tag[59]=255;
    tag[60..64].copy_from_slice(b"blam");
    tag[67]=kind;
    tag[69]=1;
    tag[112..116].copy_from_slice(&(pixels.len() as u32).to_be_bytes());
    tag[151]=1;
    tag[163]=1;
    tag[172..table].copy_from_slice(pixels);
    tag[table+35]=1;
    let entry=&mut tag[table+64..];
    entry[..4].copy_from_slice(b"bitm");
    entry[4..6].copy_from_slice(&(w as u16).to_be_bytes());
    entry[6..8].copy_from_slice(&(h as u16).to_be_bytes());
    entry[9]=1;
    entry[13]=encoding;
    entry[15]=if compressed {3} else {1};
    entry[20..22].copy_from_slice(&((levels-1) as u16).to_be_bytes());
    let crc=checksum(&tag);
    tag[40..44].copy_from_slice(&crc);
    Ok(tag)
}

fn checksum(tag: &[u8]) -> [u8; 4] {
    let mut crc = flate2::Crc::new();
    crc.update(&tag[64..]);
    (!crc.sum()).to_be_bytes()
}

fn pages(tag: &[u8], replacement: bool) -> Result<Vec<Page>> {
    let word = |p: usize| u16::from_be_bytes([tag[p], tag[p + 1]]);
    let long = |p: usize| u32::from_be_bytes(tag[p..p + 4].try_into().unwrap()) as usize;
    if tag.len() < 172
        || &tag[36..40] != b"bitm"
        || long(44) != 64
        || word(56) != 7
        || &tag[60..64] != b"blam"
        || word(64) != 0
        || word(66) != 3
        || word(68) != 4
        || tag[40..44] != checksum(tag)
    {
        return invalid("Expected a verified HEK 16-bit 2D lightmap");
    }
    let (plate, bytes, sequences, count) = (long(92), long(112), long(148), long(160));
    if !(1..=256).contains(&count)
        || sequences > 257
        // H1A Tool can emit one page in a bordered source plate followed
        // by an empty sequence. Only an incoming replacement must be single.
        || (replacement && count != 1)
        || 172u64 + plate as u64 + bytes as u64 + (sequences * 64 + count * 48) as u64
            != tag.len() as u64
    {
        return invalid(
            "Unsupported lightmap layout or embedded source artwork. Use native radiosity",
        );
    }
    let start = 172 + plate;
    let table = start + bytes;
    for i in 0..sequences {
        let seq = table + i * 64;
        let empty_tail = i == count && word(seq + 32) == u16::MAX && word(seq + 34) == 0;
        if long(seq + 52) != 0
            || (!empty_tail && (word(seq + 32) as usize != i || word(seq + 34) != 1 || i >= count))
        {
            return invalid("Unsupported lightmap sequence");
        }
    }
    let mut offset = start;
    let mut result = Vec::with_capacity(count);
    for i in 0..count {
        let p = table + sequences * 64 + i * 48;
        let size = [word(p + 4), word(p + 6)];
        if &tag[p..p + 4] != b"bitm"
            || size.iter().any(|n| !n.is_power_of_two() || *n > 2048)
            || word(p + 8) != 1
            || word(p + 10) != 0
            || word(p + 12) != 6
            || word(p + 14) != 1
            || word(p + 20) != 0
            || long(p + 24) != offset - start
        {
            return invalid("Expected contiguous RGB565 pages without mipmaps");
        }
        let end = offset + usize::from(size[0]) * usize::from(size[1]) * 2;
        if end > table {
            return invalid("Truncated lightmap page");
        }
        result.push(Page {
            size,
            pixels: offset..end,
        });
        offset = end;
    }
    if offset != table {
        return invalid("Unaccounted lightmap bytes");
    }
    Ok(result)
}

// Invader stores a big-endian length followed by a zlib stream of BGRA pixels.
// Only accept the standard stacked, blue-bordered plate. Never discard an
// embedded plate or leave it stale when changing processed pixels.
fn artwork(tag: &[u8], width: usize, height: usize) -> Result<Vec<u8>> {
    use std::io::Read;
    let len = u32::from_be_bytes(tag[92..96].try_into().unwrap()) as usize;
    let bytes = width as u64 * height as u64 * 4;
    if len < 5
        || bytes > 32 * 1024 * 1024
        || u16::from_be_bytes([tag[88], tag[89]]) as usize != width
        || u16::from_be_bytes([tag[90], tag[91]]) as usize != height
        || u32::from_be_bytes(tag[172..176].try_into().unwrap()) as u64 != bytes
    {
        return invalid("Unexpected lightmap source plate dimensions");
    }
    let mut data = Vec::new();
    let mut decoder = flate2::read::ZlibDecoder::new(&tag[176..172 + len]);
    decoder.by_ref().take(bytes + 1).read_to_end(&mut data)?;
    if data.len() as u64 != bytes || decoder.total_in() != (len - 4) as u64 {
        return invalid("Invalid lightmap source plate");
    }
    Ok(data)
}

fn stacked(tag: &[u8], pages: &[Page]) -> Result<(Vec<u8>, usize)> {
    let w = pages.iter().map(|p| p.size[0] as usize).max().unwrap() + 2;
    let h = pages.iter().map(|p| p.size[1] as usize + 2).sum::<usize>() + 2;
    let data = artwork(tag, w, h)?;
    let mut y = 0;
    for page in pages {
        let end = y + page.size[1] as usize + 2;
        for row in y..end {
            let line = &data[row * w * 4..(row + 1) * w * 4];
            let border = if row == y || row + 1 == end {
                0
            } else {
                page.size[0] as usize + 1
            };
            if line[..4] != [255, 0, 0, 0]
                || line[border * 4..]
                    .chunks_exact(4)
                    .any(|p| p != [255, 0, 0, 0])
            {
                return invalid("Unrecognized lightmap page borders. Use native radiosity");
            }
        }
        y = end;
    }
    if data[y * w * 4..]
        .chunks_exact(4)
        .any(|p| p != [255, 0, 0, 0])
    {
        return invalid("Unexpected artwork below the last lightmap page");
    }
    Ok((data, w))
}

fn replace_plate(result: &mut Vec<u8>, start: usize, data: &[u8]) -> Result<()> {
    use std::io::Write;
    let mut encoder = flate2::write::ZlibEncoder::new(
        (data.len() as u32).to_be_bytes().to_vec(),
        flate2::Compression::fast(),
    );
    encoder.write_all(data)?;
    let plate = encoder.finish()?;
    result[92..96].copy_from_slice(&(plate.len() as u32).to_be_bytes());
    result.splice(172..start, plate);
    Ok(())
}

pub fn dimensions(tag: &[u8]) -> Result<Vec<[u16; 2]>> {
    let layout = pages(tag, false)?;
    if layout[0].pixels.start > 172 {
        stacked(tag, &layout)?;
    }
    Ok(layout.into_iter().map(|p| p.size).collect())
}

pub fn merge(tag: &[u8], encoded: &[u8], index: u16, size: [u16; 2]) -> Result<Vec<u8>> {
    let original = pages(tag, false)?;
    let target = original
        .get(usize::from(index))
        .ok_or_else(|| SparkError::Invalid("Missing lightmap page".into()))?;
    let source = &pages(encoded, true)?[0];
    if target.size != size || source.size != size {
        return invalid("Bake at the selected page's native resolution");
    }
    let mut result = tag.to_vec();
    result[target.pixels.clone()].copy_from_slice(&encoded[source.pixels.clone()]);
    if original[0].pixels.start > 172 {
        let (mut plate, stride) = stacked(tag, &original)?;
        let [w, h] = size.map(usize::from);
        let pixels = artwork(encoded, w, h)?;
        let y = 1 + original[..usize::from(index)]
            .iter()
            .map(|p| p.size[1] as usize + 2)
            .sum::<usize>();
        for (i, row) in pixels.chunks_exact(w * 4).enumerate() {
            let start = ((y + i) * stride + 1) * 4;
            plate[start..start + w * 4].copy_from_slice(row);
        }
        replace_plate(&mut result, original[0].pixels.start, &plate)?;
    }
    let crc = checksum(&result);
    result[40..44].copy_from_slice(&crc);
    Ok(result)
}

// Invader automatically uses BC1 for opaque input even when the HEK encoding
// is DXT3/5. Keep its color bytes, mip ordering and source plate intact.
pub fn retain_opaque_format(original: &[u8], encoded: &[u8]) -> Result<Option<Vec<u8>>> {
    fn single(tag: &[u8]) -> Option<(&[u8], Range<usize>)> {
        let long = |i: usize| u32::from_be_bytes(tag[i..i + 4].try_into().unwrap()) as usize;
        if tag.len() < 284 || &tag[36..40] != b"bitm" || long(44) != 64
            || &tag[56..58] != [0, 7] || &tag[60..64] != b"blam" || tag[64..66] != [0, 0]
            || long(148) != 1 || long(160) != 1 || tag[40..44] != checksum(tag)
        {
            return None;
        }
        let end = tag.len() - 112;
        let start = 172usize.checked_add(long(92))?;
        let entry = &tag[end + 64..];
        if start.checked_add(long(112))? != end || &entry[..4] != b"bitm"
            || entry[8..12] != [0, 1, 0, 0] || entry[24..28] != [0; 4]
            || tag[end + 52..end + 56] != [0; 4]
        {
            return None;
        }
        Some((entry, start..end))
    }
    let (Some((old, source)), Some((new, pixels))) = (single(original), single(encoded)) else {
        return Ok(None);
    };
    let format = u16::from_be_bytes([old[12], old[13]]);
    if !matches!(format, 15 | 16) || new[12..14] != [0, 14]
        || old[4..12] != new[4..12] || old[20..22] != new[20..22]
        || source.len() != pixels.len() * 2 || pixels.len() % 8 != 0 || pixels.is_empty()
    {
        return Ok(None);
    }
    let mut result = Vec::with_capacity(encoded.len() + pixels.len());
    result.extend_from_slice(&encoded[..pixels.start]);
    result[112..116].copy_from_slice(&(source.len() as u32).to_be_bytes());
    let mut width = usize::from(u16::from_be_bytes([new[4], new[5]]));
    let mut height = usize::from(u16::from_be_bytes([new[6], new[7]]));
    let mips = u16::from_be_bytes([new[20], new[21]]);
    if !width.is_power_of_two() || !height.is_power_of_two() || mips > 11 {
        return invalid("Invalid compressed texture dimensions or mip count");
    }
    let mut blocks = encoded[pixels.clone()].chunks_exact(8);
    for level in 0..=mips {
        // Invader marks padding outside the last small mips as transparent.
        // Only live texels must retain the same BC1 color interpretation.
        let valid_columns = 0xaa_u8 >> (2 * (4 - width.min(4)));
        for _ in 0..width.div_ceil(4) * height.div_ceil(4) {
            let block = blocks.next().ok_or_else(|| SparkError::Invalid("Truncated bitmap mip".into()))?;
            if u16::from_le_bytes([block[0], block[1]]) <= u16::from_le_bytes([block[2], block[3]])
                && block[4..4 + height.min(4)].iter().any(|byte| byte & valid_columns != 0)
            {
                return invalid("Compressed midpoint or transparent pixels would change color. Use artwork with graded alpha or a DXT1 target.");
            }
            result.extend_from_slice(&[255; 8]);
            result.extend_from_slice(block);
        }
        if level < mips && width == 1 && height == 1 {
            return invalid("Unexpected mip after the final bitmap pixel");
        }
        width = (width / 2).max(1);
        height = (height / 2).max(1);
    }
    if blocks.next().is_some() {
        return invalid("Unexpected compressed data after bitmap mip chain");
    }
    result.extend_from_slice(&encoded[pixels.end..]);
    let pos = result.len() - 48 + 12;
    result[pos..pos + 2].copy_from_slice(&format.to_be_bytes());
    let crc = checksum(&result);
    result[40..44].copy_from_slice(&crc);
    Ok(Some(result))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seal(data: &mut [u8]) {
        let crc = checksum(data);
        data[40..44].copy_from_slice(&crc);
    }

    #[test]
    fn single_surface_metadata_is_normalized_only_at_import()->Result<()> {
        for (format,size) in [("DXT1",8),("DXT3",16),("DXT5",16),("BGRA8",64),("BGRX8",64)] {
            let original=crate::bitmap_preview::dds_top_mip(4,4,format,&vec![7;size])?;
            let mut copy=original.clone();
            copy[28]=1;
            copy[24]=1;
            copy[10]|=2;
            copy[108..112].copy_from_slice(&0x401008u32.to_le_bytes());
            assert!(scenery_bitmap(&copy).is_err());
            assert!(normalize_scenery_dds(&mut copy)?);
            assert_eq!(copy,original);
            assert!(!normalize_scenery_dds(&mut copy)?);
            for (offset,value) in [(113,2),(24,2),(28,2),(92,1),(20,9),(0,0)] {
                let mut bad=original.clone();
                bad[offset]=value;
                let prior=bad.clone();
                assert!(normalize_scenery_dds(&mut bad).is_err());
                assert_eq!(bad,prior);
            }
        }
        Ok(())
    }

    #[test]
    fn scenery_keeps_exact_authored_mips() -> Result<()> {
        for (format,size) in [("DXT1",8),("DXT3",16),("DXT5",16),("BGRA8",64),("BGRX8",64)] {
            let mut dds=crate::bitmap_preview::dds_top_mip(8,4,format,&vec![7;2*size])?;
            dds[10]|=2;
            dds[28]=2;
            dds[108..112].copy_from_slice(&0x401008u32.to_le_bytes());
            dds.extend(vec![9;if format.starts_with("DXT"){size}else{32}]);
            let tag=scenery_bitmap(&dds)?;
            assert_eq!(&tag[172..tag.len()-112],&dds[128..]);
            assert_eq!(tag[40..44],checksum(&tag));
            dds.push(0);
            assert!(scenery_bitmap(&dds).is_err());
            dds.pop();
            dds.pop();
            assert!(scenery_bitmap(&dds).is_err());
        }
        Ok(())
    }

    #[test]
    fn opaque_blocks_preserve_original_alpha_format_or_refuse_ambiguous_colors() {
        let mut original = fixture(&[4], 0);
        original.drain(172..188);
        original[115] = 16;
        let mut encoded = original.clone();
        encoded.drain(172..180);
        encoded[115] = 8;
        let end = encoded.len();
        encoded[end - 35] = 14;
        encoded[174] = 1;
        encoded[176..180].fill(0x55);
        seal(&mut encoded);
        for format in [15, 16] {
            let end = original.len();
            original[end - 35] = format;
            seal(&mut original);
            let result = retain_opaque_format(&original, &encoded).unwrap().unwrap();
            assert_eq!(&result[172..180], &[255; 8]);
            assert_eq!(&result[180..188], &encoded[172..180]);
            assert_eq!(&result[188..], &original[188..]);
            assert_eq!(result[40..44], checksum(&result));
        }
        // A 2x2 image in one 4x4 block has transparent padding on two sides.
        for tag in [&mut original, &mut encoded] {
            let pos = tag.len() - 48;
            tag[pos + 5] = 2;
            tag[pos + 7] = 2;
            seal(tag);
        }
        encoded[176..180].copy_from_slice(&[0xf5, 0xf5, 0xff, 0xff]);
        seal(&mut encoded);
        assert!(retain_opaque_format(&original, &encoded).unwrap().is_some());
        encoded[176] = 2;
        seal(&mut encoded);
        assert!(retain_opaque_format(&original, &encoded).is_err());
        encoded[176] = 0;
        assert!(retain_opaque_format(&original, &encoded).unwrap().is_none());
    }

    fn fixture(sizes: &[u16], color: u8) -> Vec<u8> {
        let bytes = sizes
            .iter()
            .map(|&n| usize::from(n).pow(2) * 2)
            .sum::<usize>();
        let table = 172 + bytes;
        let mut tag = vec![0; table + sizes.len() * 112];
        tag[36..40].copy_from_slice(b"bitm");
        tag[47] = 64;
        tag[57] = 7;
        tag[60..64].copy_from_slice(b"blam");
        tag[67] = 3;
        tag[69] = 4;
        tag[112..116].copy_from_slice(&(bytes as u32).to_be_bytes());
        tag[151] = sizes.len() as u8;
        tag[163] = sizes.len() as u8;
        tag[172..table].fill(color);
        let mut offset = 0u32;
        for (i, &n) in sizes.iter().enumerate() {
            tag[table + i * 64 + 33] = i as u8;
            tag[table + i * 64 + 35] = 1;
            let p = table + sizes.len() * 64 + i * 48;
            tag[p..p + 4].copy_from_slice(b"bitm");
            tag[p + 4..p + 6].copy_from_slice(&n.to_be_bytes());
            tag[p + 6..p + 8].copy_from_slice(&n.to_be_bytes());
            tag[p + 9] = 1;
            tag[p + 13] = 6;
            tag[p + 15] = 1;
            tag[p + 24..p + 28].copy_from_slice(&offset.to_be_bytes());
            offset += u32::from(n).pow(2) * 2;
        }
        seal(&mut tag);
        tag
    }

    #[test]
    fn edits_only_selected_pixels_and_checksum_across_revisions() {
        let original = fixture(&[256, 64, 128], 10);
        let changed = merge(&original, &fixture(&[64], 20), 1, [64; 2]).unwrap();
        let mut expected = original.clone();
        let start = 172 + 256 * 256 * 2;
        expected[start..start + 64 * 64 * 2].fill(20);
        seal(&mut expected);
        assert_eq!(changed, expected);
        let next = merge(&changed, &fixture(&[256], 30), 0, [256; 2]).unwrap();
        expected[172..start].fill(30);
        seal(&mut expected);
        assert_eq!(next, expected);
        assert_eq!(dimensions(&next).unwrap(), [[256; 2], [64; 2], [128; 2]]);
    }

    #[test]
    fn single_workshop_page_keeps_empty_sequence_and_source_plate_borders() {
        let mut original = fixture(&[64], 10);
        let table = 172 + 64 * 64 * 2;
        let mut tail = [0u8; 64];
        tail[32..34].copy_from_slice(&u16::MAX.to_be_bytes());
        original.splice(table + 64..table + 64, tail);
        original[151] = 2;
        original[89] = 66;
        original[91] = 68;
        let mut plate = [255, 0, 0, 0].repeat(66 * 68);
        replace_plate(&mut original, 172, &plate).unwrap();
        seal(&mut original);
        let mut encoded = fixture(&[64], 20);
        encoded[89] = 64;
        encoded[91] = 64;
        replace_plate(&mut encoded, 172, &vec![20; 64 * 64 * 4]).unwrap();
        seal(&mut encoded);
        assert_eq!(dimensions(&original).unwrap(), [[64, 64]]);
        assert!(merge(&original, &encoded, 1, [64; 2]).is_err());
        let changed = merge(&original, &encoded, 0, [64; 2]).unwrap();
        let layout = pages(&changed, false).unwrap();
        assert_eq!(&changed[layout[0].pixels.end..], &original[original.len() - 176..]);
        assert!(changed[layout[0].pixels.clone()].iter().all(|&n| n == 20));
        for row in 1..65 {
            plate[(row * 66 + 1) * 4..(row * 66 + 65) * 4].fill(20);
        }
        assert_eq!(stacked(&changed, &layout).unwrap().0, plate);
        let end = original.len();
        original[end - 48 - 64 + 35] = 1;
        seal(&mut original);
        assert!(dimensions(&original).is_err());
    }

    #[test]
    fn keeps_stacked_source_artwork_in_sync() {
        let mut original = fixture(&[128, 64], 10);
        let mut single = fixture(&[64], 20);
        let mut plate = [255, 0, 0, 0].repeat(130 * 198);
        for row in 1..129 {
            plate[(row * 130 + 1) * 4..(row * 130 + 129) * 4].fill(10);
        }
        for (data, w, h, art) in [
            (&mut original, 130, 198, plate.clone()),
            (&mut single, 64, 64, vec![20; 64 * 64 * 4]),
        ] {
            data[89] = w;
            data[91] = h;
            replace_plate(data, 172, &art).unwrap();
            seal(data);
        }
        let changed = merge(&original, &single, 1, [64; 2]).unwrap();
        for row in 131..195 {
            plate[(row * 130 + 1) * 4..(row * 130 + 65) * 4].fill(20);
        }
        let layout = pages(&changed, false).unwrap();
        assert_eq!(stacked(&changed, &layout).unwrap().0, plate);
        assert!(changed[layout[0].pixels.clone()].iter().all(|v| *v == 10));
        assert!(changed[layout[1].pixels.clone()].iter().all(|v| *v == 20));
    }

    #[test]
    #[ignore = "Requires stock CE Prisoner, Invader and managed scratch"]
    fn prisoner_page_survives_invader_compile() {
        use super::super::{reviewed_difference, Operation};
        use std::{fs, path::PathBuf, process::Command};
        let get = |key| PathBuf::from(std::env::var_os(key).unwrap());
        let map = get("SPARK_NATIVE_WIRING_MAP");
        let invader = get("SPARK_NATIVE_WIRING_INVADER");
        let temp = tempfile::tempdir_in(get("SPARK_GENERATED_ROOT")).unwrap();
        let banks = map.parent().unwrap().to_str().unwrap();
        let tool = |name: &str, args: &[&str]| {
            let result = Command::new(invader.join(format!("invader-{name}.exe")))
                .current_dir(temp.path())
                .args(args)
                .output()
                .unwrap();
            let stderr = String::from_utf8_lossy(&result.stderr);
            assert!(
                result.status.success() && !stderr.contains("ERROR:"),
                "{name}: {stderr}"
            );
            String::from_utf8(result.stdout).unwrap()
        };
        let relative = "levels/test/prisoner/prisoner.bitmap";
        let tags = temp.path().join("tags");
        let data = temp.path().join("data/levels/test/prisoner");
        fs::create_dir(&tags).unwrap();
        fs::create_dir_all(&data).unwrap();
        tool(
            "extract",
            &["-m", banks, "-t", "tags", map.to_str().unwrap()],
        );
        let original = fs::read(tags.join(relative)).unwrap();
        assert_eq!(dimensions(&original).unwrap(), [[256, 256]; 2]);
        let fields = || tool("edit", &["-t", "tags", "-L", relative]);
        let before = fields();
        // Distinct deterministic rows exercise the native encoder independently of WebGL.
        let mut image = vec![0u8; 18];
        image[2] = 2;
        image[13] = 1;
        image[15] = 1;
        image[16] = 24;
        for y in 0..=255u8 {
            for x in 0..=255u8 {
                image.extend([40, x, y]);
            }
        }
        let artwork = data.join("prisoner.tga");
        fs::write(&artwork, image).unwrap();
        let op = Operation::BitmapArtwork {
            source_sha256: crate::maps::hash_file(&tags.join(relative)).unwrap(),
            artwork_sha256: crate::maps::hash_file(&artwork).unwrap(),
            width: 256,
            height: 256,
            lightmap_page: Some(1),
        };
        let args = op
            .arguments_with_fields(&tags, "bitm", relative, &before)
            .unwrap();
        tool(
            "bitmap",
            &args.iter().map(String::as_str).collect::<Vec<_>>(),
        );
        let encoded = fs::read(tags.join(relative)).unwrap();
        let result = merge(&original, &encoded, 1, [256; 2]).unwrap();
        fs::write(tags.join(relative), &result).unwrap();
        reviewed_difference(&before, &fields(), &op).unwrap();
        // Use the same reviewed, hash-pinned stock CE corrections as the desktop.
        use crate::ce_source_recovery as recovery;
        let plan = recovery::review(&tags).unwrap();
        let corrected = recovery::create(
            &plan,
            &temp.path().join("corrected"),
            std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
            |recipe| {
                let name = match recipe.tool {
                    recovery::Tool::Edit => "edit",
                    recovery::Tool::Repair => "bludgeon",
                };
                let args = recipe.args.iter().map(String::as_str).collect::<Vec<_>>();
                Ok(recovery::NativeRecord {
                    recipe: recipe.clone(),
                    executable_sha256: crate::maps::hash_file(
                        &invader.join(format!("invader-{name}.exe")),
                    )?,
                    stdout: tool(name, &args),
                    stderr: String::new(),
                })
            },
        )
        .unwrap();
        recovery::verify(&corrected).unwrap();
        tool(
            "build",
            &[
                "-t",
                corrected.tags_directory.to_str().unwrap(),
                "-R",
                banks,
                "-r",
                "check",
                "-g",
                "gbx-custom",
                "-o",
                "prisoner.map",
                "levels/test/prisoner/prisoner",
            ],
        );
        fs::create_dir(temp.path().join("readback")).unwrap();
        tool(
            "extract",
            &[
                "-t",
                "readback",
                "-m",
                banks,
                "-s",
                &relative.replace('/', "\\"),
                "prisoner.map",
            ],
        );
        let output = fs::read(temp.path().join("readback").join(relative)).unwrap();
        let images = pages(&output, false).unwrap();
        assert!(
            output[images[0].pixels.clone()]
                == original[pages(&original, false).unwrap()[0].pixels.clone()]
        );
        assert!(
            output[images[1].pixels.clone()]
                == encoded[pages(&encoded, true).unwrap()[0].pixels.clone()]
        );
        assert!(
            output[images[1].pixels.clone()]
                != original[pages(&original, false).unwrap()[1].pixels.clone()]
        );
    }

    #[test]
    fn rejects_bad_checksums_overlaps_formats_and_wrong_targets() {
        let mut source = fixture(&[256, 64], 10);
        let image = fixture(&[64], 20);
        assert!(merge(&source, &image, 0, [64; 2]).is_err());
        assert!(merge(&source, &image, 2, [64; 2]).is_err());
        assert!(merge(&source, &source, 1, [64; 2]).is_err());
        source[172] ^= 1;
        assert!(dimensions(&source).is_err());
        let last = source.len() - 48;
        for field in [13, 15, 21, 25] {
            let mut broken = source.clone();
            broken[last + field] ^= 1;
            seal(&mut broken);
            assert!(dimensions(&broken).is_err());
        }
    }
}
