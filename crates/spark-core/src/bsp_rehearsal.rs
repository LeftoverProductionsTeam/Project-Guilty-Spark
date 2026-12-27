//! A single local player can start at a crossing without changing the saved
//! scenario, the compiled build, or the normal match's spawn distribution.
use super::{BspAssembly, Path, Result, SparkError, invalid, maps};
use crate::bsp_clearance::RouteChecker;

pub struct Rehearsal {
    pub bytes: Vec<u8>,
    pub path: Vec<[f32; 3]>,
    pub yaw: f32,
    pub player: [f32; 3],
    pub warthog: Option<usize>,
    pub starts: usize,
}

fn orient_start(
    checker: &RouteChecker, points: &mut [[f32; 3]], reverse: bool,
) -> Result<f32> {
    if reverse {
        points.reverse();
    }
    let [a, b, ..] = points else {
        return invalid("Choose a connection with two landings.");
    };
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let length = dx.hypot(dy);
    if !length.is_finite() || length < 0.01 {
        return invalid("Move the first bend away from the landing before testing.");
    }
    // Start just inside the mouth, clear of the join between the two floors.
    // Snap to actual collision, refusing lower floors beneath bridges.
    let t = (0.5 / length).min(0.25);
    let mut start = [a[0] + dx * t, a[1] + dy * t, a[2] + (b[2] - a[2]) * t + 0.12];
    let floor = checker.native_ground_z(start, 0.5)
        .filter(|z| start[2] - z <= 0.25).ok_or_else(||
        SparkError::Invalid("The landing has no matching floor. Align it with solid ground and rebuild.".into()))?;
    start[2] = floor + 0.02;
    checker.verify_start(start.map(f64::from))?;
    *a = start;
    Ok(dy.atan2(dx))
}

/// Stock CE driver-side approach from the verified two-room Workshop layout.
/// A clear parking pad and a standing capsule are not proof of boarding.
fn park_by_start(
    checker: &RouteChecker, path: &mut [[f32; 3]], yaw: f32,
    mut occupied: impl Iterator<Item = [f32; 3]>,
) -> Result<[f32; 3]> {
    let [a, b, ..] = path else { return invalid("Choose a road with two ends."); };
    let length = (b[0] - a[0]).hypot(b[1] - a[1]);
    if !length.is_finite() || length < 5.5 {
        return invalid("Give the Warthog at least six units of straight road before the first turn, or start on foot.");
    }
    let origin = *a;
    let (sin, cos) = yaw.sin_cos();
    // orient_start placed the pedestrian half a unit in. Leave the rear of
    // the parking bay inside the checked road even at a sharply cut edge.
    let ground = |forward: f32, left: f32| -> Result<[f32; 3]> {
        let d = 1.5 + forward;
        let z = origin[2] - 0.02 + (b[2] - origin[2] + 0.02) * (d / length);
        let mut p = [origin[0]+d*cos-left*sin, origin[1]+d*sin+left*cos, z+0.22];
        p[2] = checker.native_ground_z(p, 0.5).filter(|floor| (floor-z).abs() <= 0.2)
            .ok_or_else(|| SparkError::Invalid("The road has a gap by the driver's door. Try the other end or start on foot.".into()))?;
        Ok(p)
    };
    let mut vehicle = ground(0., 0.)?;
    let mut player = ground(0.07, 2.26)?;
    for i in -4..=4 {
        for j in -4..=4 {
            let p = ground(i as f32 * 0.375, j as f32 * 0.375)?;
            if (p[2]-vehicle[2]).abs() > 0.12 {
                return invalid("The parking area is uneven. Flatten the landing, try the other end or start on foot.");
            }
        }
    }
    let lane = [-1.5, 1.5].map(|d| [
        f64::from(vehicle[0]+d*cos), f64::from(vehicle[1]+d*sin), f64::from(vehicle[2]+0.125),
    ]);
    if checker.connector_intrusion(&lane, 3., 2., [0.;3]).is_some() ||
        occupied.any(|p| (p[2] - vehicle[2]).abs() < 2. &&
            ((p[0]-vehicle[0]).hypot(p[1]-vehicle[1]) < 2.2 ||
             (p[0]-player[0]).hypot(p[1]-player[1]) < 0.75)) {
        return invalid("A wall, vehicle or object blocks the parking area. Clear the landing or start on foot.");
    }
    player[2] += 0.1;
    checker.verify_start(player.map(f64::from))?;
    vehicle[2] += 0.5;
    *a = vehicle;
    Ok(player)
}

/// The caller supplies a build already bound to this saved plan and writes
/// only to a new file under the disposable runtime lease.
pub fn prepare(
    path: &Path, expected: &str, plan: &BspAssembly, index: usize, reverse: bool, drive: bool,
) -> Result<Rehearsal> {
    plan.validate()?;
    if plan.separate_native_bsps {
        return invalid("Start at a crossing requires a merged world. Use the regular starts for a regional build.");
    }
    let route = plan.connection_routes().into_iter().nth(index)
        .ok_or_else(|| SparkError::Invalid("The selected crossing changed. Choose a landing again.".into()))?;
    let map = maps::inspect_map(path, None)?;
    if map.sha256 != expected || map.header.version != 609 || map.header.scenario_type != 1
        || map.mesh.parts.len() != 1 {
        return invalid("Build the current merged Custom Edition multiplayer map before testing a crossing.");
    }
    let mut points: Vec<_> = route.tunnel_points.iter().map(|p| p.map(|x| x as f32)).collect();
    let (yaw, player) = {
        let (collision, _) = maps::collision_source(path, &map)?;
        let checker = RouteChecker::new(&collision)?;
        checker.verify(plan)?;
        checker.verify_return(plan)?;
        let yaw = orient_start(&checker, &mut points, reverse)?;
        let player = if drive {
            if route.tunnel_width < 6. || route.tunnel_height < 4. {
                return invalid("Choose a road or tunnel at least six units wide and four high, or start on foot.");
            }
            if !route.open_road {
                checker.verify_wide_passage(&route, &route.tunnel_points, "Driving lane")?;
            }
            let occupied = map.objects.iter().filter(|o| matches!(o.kind.as_str(),
                "Vehicle" | "Scenery" | "Machine" | "Biped")).map(|o| o.position);
            park_by_start(&checker, &mut points, yaw, occupied)?
        } else {
            points[0]
        };
        (yaw, player)
    };
    let (bytes, warthog) = if drive {
        let (bytes, slot) = maps::ce_rehearsal_drive_bytes(path, &map, player, yaw, points[0])?;
        (bytes, Some(slot))
    } else {
        (maps::ce_rehearsal_bytes(path, &map, player, yaw)?, None)
    };
    let starts = map.objects.iter().filter(|p| p.kind == "Player spawn").count();
    Ok(Rehearsal { bytes, path: points, yaw, starts, player, warthog })
}

/// Read the staged map through the game-format reader before publishing its
/// distinct hash. A temporary start layout is never a new validated build.
pub fn verify(path: &Path, expected: &str, start: [f32; 3], yaw: f32, count: usize,
    vehicle: Option<(usize, [f32; 3])>,
) -> Result<()> {
    let map = maps::inspect_map(path, None)?;
    if map.sha256 != expected || count == 0 {
        return invalid("The temporary crossing map changed before launch.");
    }
    maps::verify_ce_cache(path, &map)?;
    if let Some((index, parking)) = vehicle {
        maps::verify_rehearsal_vehicle(path, &map, index, parking, yaw)?;
    }
    let mut seen = 0;
    for p in map.objects.iter().filter(|p| p.kind == "Player spawn") {
        if p.position != start || p.rotation[0] != yaw {
            return invalid("A player start did not move to the chosen landing. Check the saved map.");
        }
        seen += 1;
    }
    if seen != count {
        return invalid("The temporary crossing map has a different number of starts.");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crossing_rehearsal_parks_on_supported_road_and_keeps_driver_to_left() {
        let checker = RouteChecker::new(&maps::MeshData {
            positions: vec![-4.,-4.,0., 14.,-4.,0., 14.,4.,0., -4.,4.,0.],
            indices: vec![0,1,2, 0,2,3], ..Default::default()
        }).unwrap();
        for reverse in [false, true] {
            let mut road = [[0.,0.,0.], [10.,0.,0.]];
            let yaw = orient_start(&checker, &mut road, reverse).unwrap();
            let sign = if reverse { -1. } else { 1. };
            let x = if reverse { 8. } else { 2. };
            assert!(park_by_start(&checker, &mut road, yaw, [[x,0.,0.5]].into_iter()).is_err());
            let driver = park_by_start(&checker, &mut road, yaw, std::iter::empty()).unwrap();
            assert_eq!(road[0][0], x);
            assert!((road[0][2] - 0.5).abs() < 0.001);
            assert!((driver[0] - x - sign*0.07).abs() < 0.001);
            assert!((driver[1] - sign*2.26).abs() < 0.001);
        }
        for mut path in [
            [[0.5,0.,0.02], [2.,0.,0.]], // insufficient run
            [[0.5,2.,0.02], [10.,2.,0.]], // no ground under driver
        ] {
            assert!(park_by_start(&checker, &mut path, 0., std::iter::empty()).is_err());
        }
    }

    #[test]
    fn crossing_rehearsal_faces_each_end_along_its_own_segment() {
        let checker = RouteChecker::new(&maps::MeshData {
            positions: vec![-2.,-2.,0., 10.,-2.,0., -2.,10.,0., 10.,10.,0.],
            indices: vec![0,1,2, 1,3,2], ..Default::default()
        }).unwrap();
        let route = [[0.,0.,0.09], [4.,0.,0.], [4.,5.,0.]];
        let mut forward = route;
        assert_eq!(orient_start(&checker, &mut forward, false).unwrap(), 0.);
        assert_eq!(forward[0], [0.5, 0., 0.02]);
        let mut back = route;
        assert_eq!(orient_start(&checker, &mut back, true).unwrap(), -std::f32::consts::FRAC_PI_2);
        assert_eq!(back[0], [4., 4.5, 0.02]);
        assert_eq!(back[2], route[0]);
        assert!(orient_start(&checker, &mut [[0.,0.,0.3], [4.,0.,0.3]], false).is_err());
        assert!(orient_start(&checker, &mut [[0.;3];2], false).is_err());
    }
}
