use super::*;
use std::ops::Range;

const START_SIZE: usize = 52;
const VEHICLE_SIZE: usize = 120;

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
    prepare_bytes(path, inspection, position, yaw, None)
}

/// Preserve native array order (base before donor), tag bindings and spawn rules.
pub(crate) fn ce_rehearsal_drive_bytes(
    path: &Path,
    inspection: &MapInspection,
    player: [f32; 3],
    yaw: f32,
    parking: [f32; 3],
) -> Result<(Vec<u8>, usize)> {
    if !valid_target(parking, yaw) || !valid_target(player, yaw) || parking == player {
        return invalid("Choose separate, finite player and vehicle positions within CE bounds");
    }
    let (index, _) = select_warthog(path, inspection)?;
    let bytes = prepare_bytes(path, inspection, player, yaw, Some((index, parking)))?;
    Ok((bytes, index))
}

pub(crate) fn verify_rehearsal_vehicle(
    path: &Path,
    inspection: &MapInspection,
    index: usize,
    parking: [f32; 3],
    yaw: f32,
) -> Result<()> {
    if !valid_target(parking, yaw) {
        return invalid("Invalid rehearsal vehicle target");
    }
    let (slot, vehicle) = select_warthog(path, inspection)?;
    if slot != index || vehicle.position != parking || vehicle.rotation != [yaw, 0., 0.] {
        return invalid("The staged Warthog placement or facing changed");
    }
    Ok(())
}

fn eligible_warthog(row: &NativeVehicle) -> bool {
    matches!(row.tag.as_deref(), Some("vehicles/warthog/mp_warthog.vehicle" | "vehicles/warthog/warthog.vehicle"))
        && matches!(row.team, 0 | 1) && row.not_placed & 1 == 0
        && row.spawn_flags & 0x0101 == 0x0101 // Slayer default and allowed
}

fn select_warthog(path: &Path, inspection: &MapInspection) -> Result<(usize, NativeVehicle)> {
    if inspection.header.version != 609 || inspection.header.scenario_type != 1
        || inspection.header.extended || inspection.header.demo_layout || inspection.header.compressed
        || inspection.header.legacy_tag_size_repair || inspection.mesh.parts.len() != 1
    {
        return invalid("Choose a merged CE609 multiplayer cache for the drive");
    }
    let rows = scenario_vehicles(path, inspection)?;
    if rows.len() > crate::bsp_vehicles::limit(609) {
        return invalid("Too many vehicle placements for a standard CE rehearsal");
    }
    let (index, row) = rows.into_iter().enumerate().find(|(_, v)| eligible_warthog(v))
        .ok_or_else(|| SparkError::Invalid("This map has no placed Warthog enabled by default in Slayer. Try walking the crossing.".into()))?;
    let id = format!("Vehicle-{index}");
    let vehicle = inspection.objects.iter().find(|o| o.id == id && o.kind == "Vehicle")
        .ok_or_else(|| SparkError::Invalid("Missing inspected Warthog placement".into()))?;
    if vehicle.position != row.position || vehicle.rotation != row.rotation {
        return invalid("The inspected Warthog pose differs from the native vehicle");
    }
    Ok((index, row))
}

fn prepare_bytes(
    path: &Path,
    inspection: &MapInspection,
    position: [f32; 3],
    yaw: f32,
    vehicle: Option<(usize, [f32; 3])>,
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
    let protected = [0..table + tags.len() * 32, scenario..scenario + 0x5b0, bsp..bsp + 32];
    if protected.iter().any(|span| overlaps(&starts, span)) {
        return invalid("Rehearsal player starts overlap native cache metadata");
    }
    if let Some((index, parking)) = vehicle {
        let (at, n) = space.block(&reader, scenario + 0x240, VEHICLE_SIZE, crate::bsp_vehicles::limit(609))?;
        let vehicles = at..at + n * VEHICLE_SIZE;
        if index >= n || at % 4 != 0 || overlaps(&starts, &vehicles)
            || protected.iter().any(|span| overlaps(&vehicles, span))
        {
            return invalid("Invalid or overlapping native rehearsal vehicle block");
        }
        let native = placements(&reader, &space, scenario, (0x240, 0x24c, VEHICLE_SIZE, "Vehicle"), &tags, &mut vec![])?;
        if !native.iter().eq(inspection.objects.iter()
            .filter(|o| o.kind == "Vehicle" || o.id.starts_with("Vehicle-")))
        {
            return invalid("Rehearsal vehicle offsets differ from the inspected cache");
        }
        let check_block = |field: usize, stride: usize| -> Result<()> {
            let (offset, count) = space.block(&reader, scenario + field, stride, 4096)?;
            let other = offset..offset + count * stride;
            if overlaps(&vehicles, &other) || overlaps(&starts, &other) {
                return invalid("Rehearsal poses overlap another scenario block");
            }
            Ok(())
        };
        for &(_, _, _, _, _, block, palette, stride, _) in NAMED_OBJECT_BLOCKS {
            if block != 0x240 {
                check_block(block, stride)?;
            }
            check_block(palette, 48)?;
        }
        for (field, stride) in [(0x204, 36), (0x288, 52), (0x348, 104), (0x360, 96),
            (0x36c, 64), (0x378, 148), (0x384, 144)]
        {
            check_block(field, stride)?;
        }
        // Derive the write from the bounded native block, never a caller-supplied offset.
        let pose = at + index * VEHICLE_SIZE + 8;
        for (field, value) in bytes[pose..pose + 24].chunks_exact_mut(4)
            .zip([parking[0], parking[1], parking[2], yaw, 0., 0.])
        {
            field.copy_from_slice(&value.to_le_bytes());
        }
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

fn overlaps(a: &Range<usize>, b: &Range<usize>) -> bool {
    a.start < b.end && b.start < a.end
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
    fn drive_requires_a_placed_stock_slayer_warthog() {
        let mut vehicle = NativeVehicle {
            tag: Some("vehicles/warthog/mp_warthog.vehicle".into()), name: None,
            position: [0.; 3], rotation: [0.; 3], not_placed: 0, permutation: -1,
            appearance_player: 0, body_vitality: 1., unit_flags: 0, team: 1, spawn_flags: 0x0f0b,
        };
        assert!(eligible_warthog(&vehicle));
        vehicle.tag = Some("vehicles/rwarthog/rwarthog.vehicle".into());
        assert!(!eligible_warthog(&vehicle));
        vehicle.tag = Some("vehicles/warthog/warthog.vehicle".into());
        vehicle.team = 0;
        assert!(eligible_warthog(&vehicle));
        vehicle.team = -1;
        assert!(!eligible_warthog(&vehicle));
        vehicle.team = 1;
        vehicle.not_placed = 1;
        assert!(!eligible_warthog(&vehicle));
        vehicle.not_placed = 0;
        for mask in [0x0f00, 1, 0] {
            vehicle.spawn_flags = mask;
            assert!(!eligible_warthog(&vehicle));
        }
    }

    #[test]
    fn timberland_drive_changes_only_one_vehicle_pose_starts_and_crc() {
        let Some(path) = std::env::var_os("SPARK_QA_CE_REHEARSAL_CACHE").map(std::path::PathBuf::from) else {
            return;
        };
        let (header, original, hash) = read_original_cache_snapshot(&path).unwrap();
        if !header.name.eq_ignore_ascii_case("timberland") {
            return;
        }
        let mut map = inspect_snapshot(&path, None, header, &original, hash, false).unwrap();
        let player = [5.07, 2.26, 0.1];
        let parking = [5., 0., 0.5];
        let yaw = 0.75;
        let (mut bytes, slot) = ce_rehearsal_drive_bytes(&path, &map, player, yaw, parking).unwrap();
        assert_eq!(slot, 7);
        let updated = parse_header(&bytes, bytes.len() as u64).unwrap();
        verify_ce_cache_snapshot(&updated, &bytes, &map).unwrap();
        let vehicle = map.objects.iter_mut().find(|o| o.id == "Vehicle-7").unwrap();
        let pose = vehicle.source_offset.unwrap();
        assert_eq!(vec3(&Reader(&bytes), pose).unwrap(), parking);
        assert_eq!(vec3(&Reader(&bytes), pose + 12).unwrap(), [yaw, 0., 0.]);
        bytes[pose..pose + 24].copy_from_slice(&original[pose..pose + 24]);
        let walking = ce_rehearsal_bytes(&path, &map, player, yaw).unwrap();
        bytes[0x64..0x68].copy_from_slice(&walking[0x64..0x68]);
        assert!(bytes == walking);
        assert!(verify_rehearsal_vehicle(&path, &map, slot, parking, yaw).is_err());
        map.objects.iter_mut().find(|o| o.id == "Vehicle-7").unwrap().source_offset = Some(pose + 4);
        assert!(ce_rehearsal_drive_bytes(&path, &map, player, yaw, parking).is_err());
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
