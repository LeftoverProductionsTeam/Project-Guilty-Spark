//! Generated CE multiplayer scenarios insert one native vehicle row per placement.
use crate::{invalid, maps, native_operations::positions_close, quickforge, Result};
use std::path::Path;

pub(super) fn verify(
    doc: &quickforge::QuickForgeDocument,
    map: &maps::MapInspection,
    path: &Path,
) -> Result<()> {
    if doc.native.is_some() || quickforge::native_scenario_type(doc) != 1
        || super::target(doc.runtime_id)?.1 != 609
    {
        return Ok(());
    }
    if (map.header.version, map.header.scenario_type) != (609, 1) {
        return invalid("Expected a Custom Edition multiplayer cache for vehicle readback");
    }
    verify_rows(&doc.placements, &maps::scenario_vehicles(path, map)?)
}

fn verify_rows(placements: &[quickforge::ForgePlacement], rows: &[maps::NativeVehicle]) -> Result<()> {
    // scenario_commands appends by class in document order. The compiled palette may
    // share a tag across rows, and donor tag IDs have no meaning in the built cache.
    let vehicles = placements.iter().filter(|p| p.tag_class == "vehi");
    let count = vehicles.clone().count();
    if count != rows.len() {
        return invalid(format!("Expected {count} multiplayer vehicles, found {}", rows.len()));
    }
    for (index, (source, row)) in vehicles.zip(rows).enumerate() {
        let tag = format!("{}.vehicle", source.tag_path.replace('\\', "/"));
        let flags = source.vehicle_spawn_flags.unwrap_or(maps::VEHICLE_SPAWN_FLAGS_MASK);
        let mismatch = if !row.tag.as_deref().is_some_and(|path| path.eq_ignore_ascii_case(&tag)) {
            "vehicle tag"
        } else if !positions_close(source.position, row.position)
            || !positions_close(quickforge::scenario_rotation(source.rotation), row.rotation)
        {
            "position or rotation"
        } else if i16::from(row.team) != source.team || row.spawn_flags != flags
            || flags & !maps::VEHICLE_SPAWN_FLAGS_MASK != 0
        {
            "team or multiplayer modes"
        } else if row.body_vitality != 1.0 || row.not_placed != 0 || row.unit_flags != 0 {
            "vitality or placement flags"
        } else {
            continue;
        };
        return invalid(format!(
            "Compiled vehicle {} ({}) differs from source in {mismatch}", index + 1, source.name
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use maps::NativeVehicle;
    use quickforge::ForgePlacement;

    fn pair() -> (Vec<ForgePlacement>, Vec<NativeVehicle>) {
        let first: ForgePlacement = serde_json::from_value(serde_json::json!({
            "id":"west","name":"West","tagPath":"Vehicles\\Warthog\\mp_warthog",
            "tagClass":"vehi","position":[5,0,0.5],"rotation":[0,0,1.2],
            "team":-1,"respawnSeconds":30
        })).unwrap();
        let other = ForgePlacement {
            id: "pickup".into(), tag_class: "weap".into(), tag_path: "weapons/pistol/pistol".into(),
            ..first.clone()
        };
        let second = ForgePlacement {
            id: "east".into(), name: "East".into(), position: [30., 1., 0.5],
            rotation: [0.2, -0.3, 0.8], team: 1, vehicle_spawn_flags: Some(0x0301),
            ..first.clone()
        };
        let west = NativeVehicle {
            tag: Some("vehicles/warthog/mp_warthog.vehicle".into()), name: None,
            position: first.position, rotation: [1.2, 0., 0.], not_placed: 0,
            permutation: 0, appearance_player: 0, body_vitality: 1., unit_flags: 0,
            team: -1, spawn_flags: 0x0f0f,
        };
        let east = NativeVehicle {
            position: second.position, rotation: quickforge::scenario_rotation(second.rotation),
            team: 1, spawn_flags: 0x0301, ..west.clone()
        };
        (vec![first, other, second], vec![west, east])
    }

    #[test]
    fn repeated_tag_has_separate_ordered_poses_and_rules() {
        let (placements, mut rows) = pair();
        verify_rows(&placements, &rows).unwrap();
        assert!(verify_rows(&placements, &rows[..1]).is_err());
        rows.swap(0, 1);
        assert!(verify_rows(&placements, &rows).is_err());
        rows[1] = rows[0].clone();
        assert!(verify_rows(&placements, &rows).is_err());
        assert!(verify_rows(&[], &rows).is_err());
    }

    #[test]
    fn rejects_wrong_binding_pose_or_spawn_state() {
        let (placements, rows) = pair();
        let mutations: &[fn(&mut NativeVehicle)] = &[
            |v| v.tag = None,
            |v| v.tag = Some("vehicles/warthog/warthog.vehicle".into()),
            |v| v.position[0] += 0.1,
            |v| v.rotation.swap(0, 2),
            |v| v.rotation[1] = f32::NAN,
            |v| v.position[2] = f32::INFINITY,
            |v| v.team = 0,
            |v| v.spawn_flags ^= 1,
            |v| v.spawn_flags ^= 0x0200,
            |v| v.spawn_flags |= 0x8000,
            |v| v.body_vitality = f32::NAN,
            |v| v.not_placed = 1,
            |v| v.unit_flags = 1,
        ];
        for mutate in mutations {
            let mut broken = rows.clone();
            mutate(&mut broken[1]);
            assert!(verify_rows(&placements, &broken).is_err(), "{broken:?}");
        }
        let mut broken = rows;
        broken[0].spawn_flags = 0;
        assert!(verify_rows(&placements, &broken).is_err());
    }
}
