//! A single local player can start at a crossing without changing the saved
//! scenario, the compiled build, or the normal match's spawn distribution.
use super::{BspAssembly, Path, Result, SparkError, invalid, maps};
use crate::bsp_clearance::RouteChecker;

pub struct Rehearsal {
    pub bytes: Vec<u8>,
    pub path: Vec<[f32; 3]>,
    pub yaw: f32,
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

/// The caller supplies a build already bound to this saved plan and writes
/// only to a new file under the disposable runtime lease.
pub fn prepare(
    path: &Path, expected: &str, plan: &BspAssembly, index: usize, reverse: bool,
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
    let yaw = {
        let (collision, _) = maps::collision_source(path, &map)?;
        let checker = RouteChecker::new(&collision)?;
        checker.verify(plan)?;
        checker.verify_return(plan)?;
        orient_start(&checker, &mut points, reverse)?
    };
    let bytes = maps::ce_rehearsal_bytes(path, &map, points[0], yaw)?;
    let starts = map.objects.iter().filter(|p| p.kind == "Player spawn").count();
    Ok(Rehearsal { bytes, path: points, yaw, starts })
}

/// Read the staged map through the game-format reader before publishing its
/// distinct hash. A temporary start layout is never a new validated build.
pub fn verify(path: &Path, expected: &str, start: [f32; 3], yaw: f32, count: usize) -> Result<()> {
    let map = maps::inspect_map(path, None)?;
    if map.sha256 != expected || count == 0 {
        return invalid("The temporary crossing map changed before launch.");
    }
    maps::verify_ce_cache(path, &map)?;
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
