use super::*;

const START_SIZE: usize = 52;

fn valid_target(position: [f32; 3], yaw: f32) -> bool {
    position.iter().all(|x| x.is_finite() && x.abs() <= 2048.)
        && yaw.is_finite() && yaw.abs() <= std::f32::consts::TAU
}

/// Derive a private single-player rehearsal from one pinned multiplayer cache.
/// The caller checks collision and owns staging. Never alter the compiled map.
pub(crate) fn ce_rehearsal_bytes(
    path: &Path,
    inspection: &MapInspection,
    position: [f32; 3],
    yaw: f32,
) -> Result<Vec<u8>> {
    if !valid_target(position, yaw) {
        return invalid("Rehearsal requires a finite CE position and a facing within one turn");
    }
    let (header, mut bytes, hash) = read_original_cache_snapshot(path)?;
    if hash != inspection.sha256 || header != inspection.header {
        return invalid("Rehearsal cache changed after inspection");
    }
    if header.version != 609 || header.scenario_type != 1 || header.demo_layout
        || header.compressed || header.extended || header.legacy_tag_size_repair
        || inspection.mesh.parts.len() != 1
    {
        return invalid("Rehearsal requires a standard single-BSP CE609 multiplayer cache");
    }
    let reader = Reader(&bytes);
    let (space, tags) = read_cache_tag_directory(&reader, &header)?;
    if tags.len() != inspection.tags.len() || tags.iter().zip(&inspection.tags).any(|(a, b)| {
        a.index != b.index || a.id != b.id || a.class != b.class || a.path != b.path
            || a.external != b.external || a.data_offset != b.data_offset
    }) {
        return invalid("Rehearsal tag directory differs from the inspected cache");
    }
    let scenario_id = reader.u32(space.begin + 4)?;
    let scenario = tags.iter()
        .find(|t| t.id == scenario_id && t.class == "scnr" && t.path == inspection.scenario_path)
        .and_then(|t| t.data_offset)
        .ok_or_else(|| SparkError::Invalid("Rehearsal scenario is missing".into()))?;
    verify_ce_cache_snapshot(&header, &bytes, inspection)?;
    let (bsp, count) = space.block(&reader, scenario + 0x5a4, 32, 1)?;
    if count != 1 {
        return invalid("Rehearsal needs one native BSP");
    }
    let table = space.pointer(reader.u32(space.begin)?, tags.len() * 32)?;
    let starts = start_span(&reader, &space, scenario, &inspection.objects)?;
    if starts.start < table + tags.len() * 32
        || (starts.start < scenario + 0x5b0 && scenario < starts.end)
        || (starts.start < bsp + 32 && bsp < starts.end)
    {
        return invalid("Rehearsal player starts overlap native cache metadata");
    }
    for row in bytes[starts].chunks_exact_mut(START_SIZE) {
        for (field, value) in row[..16].chunks_exact_mut(4).zip([position[0], position[1], position[2], yaw]) {
            field.copy_from_slice(&value.to_le_bytes());
        }
    }
    let crc = ce_cache_checksum(&header, &bytes, inspection)?;
    bytes[0x64..0x68].copy_from_slice(&crc.to_le_bytes());
    Ok(bytes)
}

fn start_span(
    reader: &Reader,
    space: &Space,
    scenario: usize,
    objects: &[SceneObject],
) -> Result<std::ops::Range<usize>> {
    let (start, count) = space.block(reader, scenario + 0x354, START_SIZE, player_start_limit(609))?;
    if count == 0 || start % 4 != 0 {
        return invalid("Rehearsal needs an aligned, nonempty player start block");
    }
    let mut inspected = objects.iter().filter(|o| o.kind == "Player spawn" || o.id.starts_with("spawn-"));
    for i in 0..count {
        let row = start + i * START_SIZE;
        let actual = player_start_object(reader, row, i)?;
        if inspected.next() != Some(&actual) || !matches!(reader.u16(row + 18)? as i16, -1 | 0) {
            return invalid(format!("Rehearsal player start {i} differs from the inspected single BSP"));
        }
    }
    if inspected.next().is_some() {
        return invalid("Rehearsal inspection contains extra player starts");
    }
    Ok(start..start + count * START_SIZE)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_must_match_the_complete_native_block() {
        let mut bytes = vec![0; 0x600 + 2 * START_SIZE];
        let space = Space { begin: 0, end: bytes.len(), address: 0x40440000 };
        bytes[0x354..0x358].copy_from_slice(&2u32.to_le_bytes());
        bytes[0x358..0x35c].copy_from_slice(&(space.address + 0x600).to_le_bytes());
        bytes[0x612..0x614].copy_from_slice(&(-1i16).to_le_bytes());
        let mut rows: Vec<_> = (0..2)
            .map(|i| player_start_object(&Reader(&bytes), 0x600 + i * START_SIZE, i).unwrap())
            .collect();
        let span = |data: &[u8], objects: &[SceneObject]| start_span(&Reader(data), &space, 0, objects);
        assert_eq!(span(&bytes, &rows).unwrap(), 0x600..bytes.len());
        assert!(span(&bytes, &rows[..1]).is_err());
        rows[1].rotation_offset = rows[0].rotation_offset;
        assert!(span(&bytes, &rows).is_err());
        rows[1].rotation_offset = Some(0x600 + START_SIZE + 12);
        bytes[0x612..0x614].copy_from_slice(&1i16.to_le_bytes());
        assert!(span(&bytes, &rows).is_err());
        for count in [0, 1, 3, PLAYER_START_LIMIT as u32 + 1] {
            bytes[0x354..0x358].copy_from_slice(&count.to_le_bytes());
            assert!(span(&bytes, &rows).is_err());
        }
    }

    #[test]
    fn rejects_invalid_targets_before_reading_the_cache() {
        for (position, yaw) in [
            ([0., 0., f32::NAN], 0.), ([-2048.1, 0., 0.], 0.),
            ([0.; 3], f32::INFINITY), ([0.; 3], 7.),
        ] {
            assert!(!valid_target(position, yaw));
        }
        assert!(valid_target([-2048., 0., 2048.], -std::f32::consts::PI));
    }

    #[test]
    fn native_rehearsal_changes_only_start_poses_and_crc() {
        let Some(path) = std::env::var_os("SPARK_QA_CE_REHEARSAL_CACHE").map(std::path::PathBuf::from) else {
            return;
        };
        let (header, original, hash) = read_original_cache_snapshot(&path).unwrap();
        let mut map = inspect_snapshot(&path, None, header, &original, hash, false).unwrap();
        let position = [1.25, -2.5, 3.75];
        let yaw = -0.75;
        let mut result = ce_rehearsal_bytes(&path, &map, position, yaw).unwrap();
        let updated = parse_header(&result, result.len() as u64).unwrap();
        verify_ce_cache_snapshot(&updated, &result, &map).unwrap();
        for object in map.objects.iter().filter(|o| o.kind == "Player spawn") {
            let row = object.source_offset.unwrap();
            assert_eq!(vec3(&Reader(&result), row).unwrap(), position);
            assert_eq!(Reader(&result).f32(row + 12).unwrap(), yaw);
            result[row..row + 16].copy_from_slice(&original[row..row + 16]);
        }
        result[0x64..0x68].copy_from_slice(&original[0x64..0x68]);
        assert!(result == original);
        map.sha256.clear();
        assert!(ce_rehearsal_bytes(&path, &map, position, yaw).is_err());
    }
}
