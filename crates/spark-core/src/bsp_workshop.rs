//! Editable convex volumes. Unioned playable spaces minus solid brushes are
//! exported as inward-facing Halo structure, with exact source-face provenance.
use crate::{
    invalid,
    quickforge::{ForgeMesh, ForgeMeshPart, GeometryIssue, GeometryReport, QuickForgeDocument},
    Result,
};
use manifold_rust::{
    manifold::Manifold,
    types::{Error, MeshGL64, OpType},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
type V = [f64; 3];
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Workshop {
    pub schema_version: u32,
    pub brushes: Vec<Brush>,
    pub portals: Vec<Portal>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Brush {
    pub id: String,
    pub name: String,
    pub role: String,
    pub position: V,
    pub rotation: V,
    pub scale: V,
    #[serde(default, skip_serializing_if = "is_false")]
    pub world_uv: bool,
    pub vertices: Vec<V>,
    pub faces: Vec<Face>,
}
fn is_false(value: &bool) -> bool {
    !*value
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Face {
    pub id: String,
    pub vertices: Vec<usize>,
    pub material_id: String,
    pub uv_scale: [f64; 2],
    pub uv_offset: [f64; 2],
    pub uv_rotation: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PortalFit {
    pub brush_id: String,
    pub face_id: String,
    pub fraction: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Portal {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fit: Option<PortalFit>,
    pub id: String,
    pub points: Vec<V>,
    pub material_id: String,
}
/// Re-open the generated CE cache instead of inferring portal survival from
/// the input JMS. Tool may add edge vertices or reverse the ring winding.
pub(crate) fn check_ce_portals(
    doc: &QuickForgeDocument,
    map: &crate::maps::MapInspection,
    path: &std::path::Path,
) -> Result<usize> {
    let Some(source) = &doc.workshop else { return Ok(0) };
    if map.header.version != 609 || doc.native.is_some() || source.portals.is_empty() {
        return Ok(0);
    }
    let (native, clusters, pvs) = crate::maps::compiled_portals_with_pvs(path, map, 0)?;
    let doors = match_portal_edges(&source.portals, &native)?;
    check_door_visibility(&doors, clusters, &pvs)?;
    Ok(source.portals.len())
}

fn match_portal_edges<'a>(
    portals: &[Portal],
    native: &'a [crate::maps::CompiledPortal],
) -> Result<Vec<&'a crate::maps::CompiledPortal>> {
    let mut matched = BTreeSet::new();
    let mut doors = Vec::with_capacity(portals.len());
    for (i, portal) in portals.iter().enumerate() {
        let mut candidates = native.iter().enumerate().filter(|(_, compiled)| {
            crate::bsp_assembly::same_portal_perimeter(&portal.points, &compiled.ring)
        });
        let number = i + 1;
        let Some((index, boundary)) = candidates.next() else {
            return invalid(format!("Doorway {number} is missing or changed shape in the built map. Fit the portal across a clear, sealed opening and rebuild."));
        };
        if candidates.next().is_some() || !matched.insert(index) {
            return invalid(format!("Doorway {number} overlaps another portal. Remove the duplicate cut or move it along the passage."));
        }
        if boundary.front_cluster < 0 || boundary.back_cluster < 0
            || boundary.front_cluster == boundary.back_cluster
        {
            return invalid(format!("Doorway {number} does not connect two visibility areas. Move it inside the passage, away from the room or corner, and rebuild."));
        }
        doors.push(boundary);
    }
    Ok(doors)
}

fn check_door_visibility(
    doors: &[&crate::maps::CompiledPortal],
    clusters: usize,
    pvs: &[u8],
) -> Result<()> {
    // CE structure_bsp_get_cluster_pvs: a cluster owns a row of 32-bit
    // little-endian words. The renderer tests the destination bit from
    // the viewing cluster. Padding and non-neighbor bits are unconstrained.
    let stride = clusters.div_ceil(32) * 4;
    if clusters == 0 || clusters.checked_mul(stride).is_none_or(|size| size > pvs.len()) {
        return invalid(format!(
            "The built map has incomplete visibility data for {clusters} areas ({} bytes). Rebuild the structure and check Halo Tool's portal diagnostics.",
            pvs.len()
        ));
    }
    for (i, door) in doors.iter().enumerate() {
        let number = i + 1;
        let front = door.front_cluster as usize;
        let back = door.back_cluster as usize;
        if front >= clusters || back >= clusters {
            return invalid(format!(
                "Doorway {number} references a missing visibility area in the built map. Refit the portal inside the passage and rebuild."
            ));
        }
        for (from, to) in [(front, back), (back, front)] {
            if pvs[from * stride + to / 8] & (1 << (to % 8)) == 0 {
                return invalid(format!(
                    "Doorway {number} hides cluster {to} when viewed from cluster {from}. Check for a blocked opening or overlapping portal, refit the doorway and rebuild."
                ));
            }
        }
    }
    Ok(())
}

fn sub(a: V, b: V) -> V {
    std::array::from_fn(|k| a[k] - b[k])
}
fn dot(a: V, b: V) -> f64 {
    (0..3).map(|k| a[k] * b[k]).sum()
}
fn cross(a: V, b: V) -> V {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn normal(a: V, b: V, c: V) -> V {
    let n = cross(sub(b, a), sub(c, a));
    let l = dot(n, n).sqrt();
    n.map(|v| v / l)
}
fn safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 100
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
}
// Match rotateVertex in workshopSection.ts. An exact quarter turn or its saved
// f32 representation must leave shared wall planes coincident before CSG.
fn brush_sin_cos(angle: f64) -> (f64, f64) {
    use std::f64::consts::FRAC_PI_2;
    let turns = (angle / FRAC_PI_2).round();
    if turns.abs() <= 4. && angle as f32 == (turns * FRAC_PI_2) as f32 {
        return match (turns as i32).rem_euclid(4) {
            0 => (0., 1.),
            1 => (1., 0.),
            2 => (0., -1.),
            _ => (-1., 0.),
        };
    }
    angle.sin_cos()
}
fn world(b: &Brush, p: V) -> V {
    let mut p: V = std::array::from_fn(|k| p[k] * b.scale[k]);
    for axis in 0..3 {
        let (s, c) = brush_sin_cos(b.rotation[axis]);
        let i = (axis + 1) % 3;
        let j = (axis + 2) % 3;
        let a = p[i];
        let z = p[j];
        p[i] = a * c - z * s;
        p[j] = a * s + z * c;
    }
    std::array::from_fn(|k| p[k] + b.position[k])
}
/// A Workshop fit is a fraction from a convex end face, not a horizontal
/// section of a compiled map. Match workshopSection.ts on sloped passages,
/// non-uniform scale and corner folds. The host validates the merged mesh
/// independently; a preview from either author alone cannot describe it.
pub(crate) fn fitted_section(brush: &Brush, fit: &PortalFit) -> Result<Vec<V>> {
    const INVALID: &str = "The passage changed. Select an end face and fit the portal again.";
    let Some(face) = brush.faces.iter().find(|f| f.id == fit.face_id) else {
        return invalid(INVALID);
    };
    if brush.role != "space" || brush.id != fit.brush_id || !(0.05..=0.95).contains(&fit.fraction)
        || !(4..=128).contains(&brush.vertices.len()) || !(4..=128).contains(&brush.faces.len())
        || brush.faces.iter().any(|f| !(3..=128).contains(&f.vertices.len())
            || f.vertices.iter().any(|&i| i >= brush.vertices.len()))
    {
        return invalid(INVALID);
    }
    let points: Vec<_> = brush.vertices.iter().map(|&p| world(brush, p)).collect();
    let origin = points[face.vertices[0]];
    let n = normal(origin, points[face.vertices[1]], points[face.vertices[2]]);
    let distances: Vec<_> = points.iter().map(|&p| dot(sub(p, origin), n)).collect();
    if !distances.iter().all(|x| x.is_finite()) {
        return invalid(INVALID);
    }
    let depth = distances.iter().copied().fold(f64::INFINITY, f64::min) * fit.fraction;
    let mut edges = BTreeSet::new();
    let mut ring = Vec::<V>::new();
    let mut push = |p: V| {
        if ring.iter().all(|&q| dot(sub(p, q), sub(p, q)) > 1e-10) {
            ring.push(p);
        }
    };
    for side in &brush.faces {
        let indices = &side.vertices;
        for (&i, &j) in indices.iter().zip(indices.iter().cycle().skip(1)) {
            if !edges.insert((i.min(j), i.max(j))) {
                continue;
            }
            let (a, b) = (distances[i] - depth, distances[j] - depth);
            if a.abs() <= 1e-7 {
                push(points[i]);
            }
            if b.abs() <= 1e-7 {
                push(points[j]);
            }
            if a * b < 0. && a.abs() > 1e-7 && b.abs() > 1e-7 {
                let t = a / (a - b);
                push(std::array::from_fn(|k| points[i][k] + (points[j][k] - points[i][k]) * t));
            }
        }
    }
    let count = ring.len();
    if count < 3 {
        return invalid(INVALID);
    }
    let center: V = std::array::from_fn(|k| ring.iter().map(|p| p[k] / count as f64).sum());
    let first = sub(ring[0], center);
    let up = cross(n, first);
    let bearing = |p: V| dot(sub(p, center), up).atan2(dot(sub(p, center), first));
    ring.sort_by(|&a, &b| bearing(a).total_cmp(&bearing(b)));
    let outline: Vec<_> = (0..count).filter_map(|i| {
        let a = sub(ring[i], ring[(i + count - 1) % count]);
        let b = sub(ring[(i + 1) % count], ring[i]);
        let turn = cross(a, b);
        (dot(turn, turn) > 1e-20 || dot(a, b) <= 0.).then_some(ring[i])
    }).collect();
    if !(3..=16).contains(&outline.len()) {
        return invalid("Choose a simpler passage with at most 16 portal corners.");
    }
    Ok(outline)
}

fn checked(m: Manifold) -> Result<Manifold> {
    if m.status() != Error::NoError || m.is_empty() {
        return invalid("Workshop boolean produced empty or invalid geometry; the previous source remains available through Undo");
    }
    if m.num_tri() > 32000 {
        return invalid("Workshop exceeds 32000 output triangles");
    }
    Ok(m)
}
fn face_check(b: &Brush, f: &Face) -> Result<V> {
    if f.vertices.len() < 3
        || f.vertices.len() > 128
        || f.vertices.iter().any(|&i| i >= b.vertices.len())
        || f.vertices.iter().collect::<BTreeSet<_>>().len() != f.vertices.len()
    {
        return invalid(format!(
            "Brush {} face {} has invalid/repeated vertex indices",
            b.name, f.id
        ));
    }
    let points = f
        .vertices
        .iter()
        .map(|&i| b.vertices[i])
        .collect::<Vec<_>>();
    let n = normal(points[0], points[1], points[2]);
    if !n.iter().all(|v| v.is_finite()) {
        return invalid(format!(
            "Brush {} face {} has zero area or a short edge",
            b.name, f.id
        ));
    }
    for i in 0..points.len() {
        let a = points[i];
        let c = points[(i + 1) % points.len()];
        let d = points[(i + 2) % points.len()];
        if dot(sub(c, a), sub(c, a)) < 0.000001
            || dot(sub(a, points[0]), n).abs() > 0.00001
            || dot(cross(sub(c, a), sub(d, c)), n) < 0.0000001
        {
            return invalid(format!(
                "Brush {} face {} is nonplanar, concave or has a nearly collapsed edge",
                b.name, f.id
            ));
        }
    }
    if b.vertices
        .iter()
        .any(|p| dot(sub(*p, points[0]), n) > 0.00001)
    {
        return invalid(format!("Brush {} face {} points inward or makes the brush non-convex. Split the brush before moving this vertex",b.name,f.id));
    }
    Ok(n)
}
pub fn validate_source(doc: &QuickForgeDocument) -> Result<()> {
    let Some(w) = &doc.workshop else {
        return Ok(());
    };
    if w.schema_version != 1
        || w.brushes.is_empty()
        || w.brushes.len() > 64
        || w.portals.len() > 32
        || !doc.geometry.is_empty()
    {
        return invalid("Workshop requires 1–64 convex source brushes, at most 32 portals and no mixed legacy geometry. Preserve the old project when converting");
    }
    let mut ids = doc
        .placements
        .iter()
        .map(|v| v.id.clone())
        .chain(doc.spawns.iter().map(|v| v.id.clone()))
        .chain(doc.objectives.iter().map(|v| v.id.clone()))
        .collect::<BTreeSet<_>>();
    for b in &w.brushes {
        if !safe_id(&b.id)
            || !ids.insert(b.id.clone())
            || b.name.is_empty()
            || b.name.len() > 100
            || b.name.chars().any(char::is_control)
            || !["space", "solid", "cut"].contains(&b.role.as_str())
            || b.vertices.len() < 4
            || b.vertices.len() > 128
            || b.faces.len() < 4
            || b.faces.len() > 128
        {
            return invalid("Invalid Workshop brush identity, role or topology limits");
        }
        if b.position
            .iter()
            .chain(&b.rotation)
            .chain(&b.scale)
            .chain(b.vertices.iter().flatten())
            .any(|v| !v.is_finite() || v.abs() > 1500.)
            || b.scale.iter().any(|v| *v < 0.01 || *v > 100.)
            || b.vertices
                .iter()
                .any(|p| world(b, *p).iter().any(|v| v.abs() > 1500.))
        {
            return invalid(format!("Invalid/out-of-bounds transform on {}", b.name));
        }
        let mut edge = BTreeMap::<(usize, usize), Vec<(usize, usize)>>::new();
        let mut face_ids = BTreeSet::new();
        let mut volume = 0.;
        for f in &b.faces {
            if !safe_id(&f.id)
                || !face_ids.insert(&f.id)
                || !doc.materials.iter().any(|m| {
                    m.id == f.material_id && (!m.name.starts_with('+') || m.name == "+sky")
                })
                || f.uv_scale
                    .iter()
                    .any(|v| !v.is_finite() || v.abs() < 0.0001 || v.abs() > 100.)
                || f.uv_offset
                    .iter()
                    .any(|v| !v.is_finite() || v.abs() > 1024.)
                || !f.uv_rotation.is_finite()
            {
                return invalid(format!("Invalid face ID, material or UVs on {}", b.name));
            }
            face_check(b, f)?;
            for i in 0..f.vertices.len() {
                let a = f.vertices[i];
                let c = f.vertices[(i + 1) % f.vertices.len()];
                edge.entry((a.min(c), a.max(c))).or_default().push((a, c));
            }
            for i in 1..f.vertices.len() - 1 {
                volume += dot(
                    b.vertices[f.vertices[0]],
                    cross(b.vertices[f.vertices[i]], b.vertices[f.vertices[i + 1]]),
                ) / 6.;
            }
        }
        if volume < 0.00001
            || edge
                .values()
                .any(|v| v.len() != 2 || v[0].0 != v[1].1 || v[0].1 != v[1].0)
        {
            return invalid(format!(
                "Brush {} is open, has reversed normals or non-manifold edges",
                b.name
            ));
        }
    }
    if !w.brushes.iter().any(|b| b.role == "space") {
        return invalid("Add a playable room/space brush before building");
    }
    let mut planes = BTreeSet::new();
    for p in &w.portals {
        if let Some(fit) = &p.fit {
            if !(0.05..=0.95).contains(&fit.fraction)
                || !w.brushes.iter().any(|b| b.id == fit.brush_id && b.role == "space"
                    && b.faces.iter().any(|face| face.id == fit.face_id))
            {
                return invalid("A fitted portal lost its passage or end face. Remove the portal and fit it again");
            }
        }
        if !safe_id(&p.id)
            || !ids.insert(p.id.clone())
            || !(3..=16).contains(&p.points.len())
            || !p
                .points
                .iter()
                .flatten()
                .all(|v| v.is_finite() && v.abs() < 1500.)
            || !doc.materials.iter().any(|m| {
                m.id == p.material_id && ["+portal", "+exactportal"].contains(&m.name.as_str())
            })
        {
            return invalid("Invalid portal identity, outline or special material");
        }
        let n = normal(p.points[0], p.points[1], p.points[2]);
        let count = p.points.len();
        if !n.iter().all(|v| v.is_finite())
            || p.points.iter().any(|&point| dot(sub(point, p.points[0]), n).abs() > 0.00001)
            || (0..count).any(|i| {
                let edge = sub(p.points[(i + 1) % count], p.points[i]);
                let side = cross(n, edge);
                dot(side, side) <= 1e-12
                    || dot(side, sub(p.points[(i + 2) % count], p.points[i])) < 0.000001
                    || p.points.iter().any(|&point| dot(side, sub(point, p.points[i])) < -1e-8)
            })
        {
            return invalid(format!("Portal {} must be a planar convex outline", p.id));
        }
        let mut points = p
            .points
            .iter()
            .map(|p| p.map(|v| (v * 1000000.).round() as i64))
            .collect::<Vec<_>>();
        points.sort();
        if !planes.insert(points) {
            return invalid("Two portals occupy the same opening; remove the duplicate");
        }
    }
    Ok(())
}
pub fn special_material(doc: &QuickForgeDocument, id: &str) -> bool {
    doc.workshop.is_some()
        && doc.materials.iter().any(|m| {
            m.id == id
                && ["+portal", "+exactportal", "+sky"].contains(&m.name.as_str())
                && m.shader_path.is_none()
        })
}
pub fn portal_material(doc: &QuickForgeDocument, id: &str) -> bool {
    doc.workshop.is_some()
        && doc
            .materials
            .iter()
            .any(|m| m.id == id && ["+portal", "+exactportal"].contains(&m.name.as_str()))
}
fn uv(p: V, n: V, f: &Face) -> [f64; 2] {
    let axis = (0..3)
        .max_by(|a, b| n[*a].abs().total_cmp(&n[*b].abs()))
        .unwrap();
    let v = match axis {
        0 => [p[1], p[2]],
        1 => [p[0], p[2]],
        _ => [p[0], p[1]],
    };
    let (s, c) = f.uv_rotation.to_radians().sin_cos();
    [
        (v[0] * c - v[1] * s) * f.uv_scale[0] + f.uv_offset[0],
        (v[0] * s + v[1] * c) * f.uv_scale[1] + f.uv_offset[1],
    ]
}
fn solid(b: &Brush, slots: &mut Vec<(String, String, String)>) -> Result<Manifold> {
    joined_space(&[b], slots)
}

// Lofted corridor ends share a ring in reverse order. Remove only exact
// matches before triangulation so opposite fans cannot leave internal faces.
fn space_chains(w: &Workshop) -> Vec<Vec<&Brush>> {
    let spaces: Vec<_> = w.brushes.iter().filter(|b| b.role == "space").collect();
    // Match cyclic rings in world space, independent of brush list order.
    // Keep exact coordinates and reject ambiguous pairings from the fast path.
    let mut rings = BTreeMap::new();
    for (index, brush) in spaces.iter().enumerate() {
        for face in brush.faces.iter().filter(|f| matches!(f.id.as_str(), "base" | "end")) {
            let mut key: Vec<_> = face.vertices.iter().map(|&v| {
                world(brush, brush.vertices[v]).map(|x| if x == 0. { 0 } else { x.to_bits() })
            }).collect();
            let base = face.id == "base";
            if base { key.reverse(); }
            let start = key.iter().enumerate().min_by_key(|(_, p)| *p).unwrap().0;
            key.rotate_left(start);
            rings.entry(key).or_insert_with(Vec::new).push((index, base));
        }
    }
    let mut next = vec![None; spaces.len()];
    let mut has_previous = vec![false; spaces.len()];
    for matches in rings.values() {
        if let &[(a, false), (b, true)] | &[(b, true), (a, false)] = matches.as_slice() {
            next[a] = Some(b);
            has_previous[b] = true;
        }
    }
    let mut chains = Vec::new();
    let mut used = vec![false; spaces.len()];
    for i in 0..spaces.len() {
        if has_previous[i] { continue; }
        let mut chain = Vec::new();
        let mut cursor = Some(i);
        while let Some(k) = cursor {
            used[k] = true;
            chain.push(spaces[k]);
            cursor = next[k];
        }
        chains.push(chain);
    }
    // Closed loops have no exposed ends. Leave them to the normal boolean path.
    for (i, brush) in spaces.into_iter().enumerate() {
        if !used[i] { chains.push(vec![brush]); }
    }
    chains
}

fn joined_space(chain: &[&Brush], slots: &mut Vec<(String, String, String)>) -> Result<Manifold> {
    let mut gl = MeshGL64 {
        num_prop: 5,
        ..Default::default()
    };
    for (k, &b) in chain.iter().enumerate() {
        for f in &b.faces {
            if (k > 0 && f.id == "base") || (k+1 < chain.len() && f.id == "end") { continue; }
            let slot = slots.len();
            slots.push((b.id.clone(), f.id.clone(), f.material_id.clone()));
            let n = face_check(b, f)?;
            let world_n = if b.world_uv {
                normal(world(b, b.vertices[f.vertices[0]]), world(b, b.vertices[f.vertices[1]]), world(b, b.vertices[f.vertices[2]]))
            } else { n };
            for j in 1..f.vertices.len() - 1 {
                let first = gl.num_vert() as u64;
                for i in [f.vertices[0], f.vertices[j], f.vertices[j + 1]] {
                    let p = b.vertices[i];
                    gl.vert_properties.extend(world(b, p));
                    gl.vert_properties.extend(if b.world_uv { uv(world(b, p), world_n, f) } else { uv(p, n, f) });
                }
                gl.tri_verts.extend([first, first + 1, first + 2]);
                gl.face_id.push(slot as u64);
            }
        }
    }
    gl.merge();
    checked(Manifold::from_mesh_gl64(&gl))
}
/// Clip a portal edge to the portion supported by one evaluated triangle.
fn portal_support(start: V, end: V, triangle: [V; 3]) -> Option<(f64, f64)> {
    let n = normal(triangle[0], triangle[1], triangle[2]);
    if !n.iter().all(|value| value.is_finite()) {
        return None;
    }
    let mut interval = (0.0_f64, 1.0_f64);
    let plane = |point| dot(sub(point, triangle[0]), n);
    let mut clip = |a: f64, b: f64| {
        if a < 0. && b < 0. {
            return false;
        }
        if a < 0. {
            interval.0 = interval.0.max(a / (a - b));
        } else if b < 0. {
            interval.1 = interval.1.min(a / (a - b));
        }
        interval.0 <= interval.1
    };
    let (a, b) = (plane(start), plane(end));
    if !clip(0.001 + a, 0.001 + b) || !clip(0.001 - a, 0.001 - b) {
        return None;
    }
    for i in 0..3 {
        let base = triangle[i];
        let edge = sub(triangle[(i + 1) % 3], base);
        let side = |point| dot(cross(edge, sub(point, base)), n);
        let tolerance = dot(edge, edge).sqrt() * 0.00001;
        if !clip(tolerance + side(start), tolerance + side(end)) {
            return None;
        }
    }
    Some(interval)
}

fn portal_edge_sealed(start: V, end: V, structure: &[[V; 3]]) -> bool {
    let mut spans: Vec<_> = structure.iter().filter_map(|tri| portal_support(start, end, *tri)).collect();
    spans.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
    let mut covered = 0.0_f64;
    for (start, end) in spans {
        if start > covered {
            return false;
        }
        covered = covered.max(end);
        if covered >= 1. {
            return true;
        }
    }
    false
}
fn portal_interior_blocked(points: &[V], normal: V, structure: &[[V; 3]]) -> bool {
    // Leave the sealed rim out of the test and allow for f32 mesh precision.
    const RIM: f64 = 0.002;
    const PLANE: f64 = 0.0001;
    let mut planes = vec![
        (points[0], normal, -PLANE),
        (points[0], normal.map(|value| -value), -PLANE),
    ];
    for i in 0..points.len() {
        let base = points[i];
        let inward = cross(normal, sub(points[(i + 1) % points.len()], base));
        let length = dot(inward, inward).sqrt();
        planes.push((base, inward.map(|value| value / length), RIM));
    }
    let mut polygon = Vec::with_capacity(9);
    let mut clipped = Vec::with_capacity(9);
    for triangle in structure {
        let depths = triangle.map(|point| dot(sub(point, points[0]), normal));
        if depths.iter().all(|&depth| depth > PLANE)
            || depths.iter().all(|&depth| depth < -PLANE)
        {
            continue;
        }
        polygon.clear();
        polygon.extend_from_slice(triangle);
        // A wall can cover the opening with all its triangle vertices outside it.
        for &(base, direction, inset) in &planes {
            let Some(&last) = polygon.last() else {
                break;
            };
            let distance = |point| dot(sub(point, base), direction) - inset;
            let mut previous = last;
            let mut previous_distance = distance(last);
            clipped.clear();
            for &point in &polygon {
                let current_distance = distance(point);
                if (previous_distance >= 0.) != (current_distance >= 0.) {
                    let t = previous_distance / (previous_distance - current_distance);
                    clipped.push(std::array::from_fn(|i| {
                        previous[i] + (point[i] - previous[i]) * t
                    }));
                }
                if current_distance >= 0. {
                    clipped.push(point);
                }
                previous = point;
                previous_distance = current_distance;
            }
            std::mem::swap(&mut polygon, &mut clipped);
        }
        if !polygon.is_empty() {
            return true;
        }
    }
    false
}
/// Only deterministic derived geometry is cached. Source validation, scenario
/// checks, project fingerprints, native input hashes and compiler checks always run.
/// Two recently used meshes share a bounded 16 MiB cache across preview/validation.
static MESH_CACHE: std::sync::Mutex<std::collections::VecDeque<(Vec<u8>, ForgeMesh, usize)>> =
    std::sync::Mutex::new(std::collections::VecDeque::new());
pub fn mesh(doc: &QuickForgeDocument) -> Result<ForgeMesh> {
    validate_source(doc)?;
    let key = serde_json::to_vec(&doc.workshop)?;
    let mut cache = MESH_CACHE.lock().map_err(|_| {
        crate::SparkError::Invalid(
            "Workshop derived mesh cache is unavailable; reopen Spark".into(),
        )
    })?;
    if let Some(index) = cache.iter().position(|(k, _, _)| k == &key) {
        let entry = cache.remove(index).unwrap();
        let result = entry.1.clone();
        cache.push_back(entry);
        return Ok(result);
    }
    let result = mesh_uncached(doc)?;
    let bytes = key.len()
        + (result.positions.len() + result.normals.len() + result.uvs.len() + result.indices.len())
            * 4
        + result
            .parts
            .iter()
            .map(|p| {
                64 + p.brush_id.len()
                    + p.material_id.len()
                    + p.face_id.as_ref().map_or(0, String::len)
            })
            .sum::<usize>();
    if bytes <= 16 * 1024 * 1024 {
        while cache.len() >= 2
            || cache.iter().map(|e| e.2).sum::<usize>() + bytes > 16 * 1024 * 1024
        {
            cache.pop_front();
        }
        cache.push_back((key, result.clone(), bytes));
    }
    Ok(result)
}
fn mesh_uncached(doc: &QuickForgeDocument) -> Result<ForgeMesh> {
    let w = doc.workshop.as_ref().unwrap();
    let mut slots = vec![];
    let mut space: Option<Manifold> = None;
    for chain in space_chains(w) {
        let next = joined_space(&chain, &mut slots)?;
        space = Some(match space {
            None => next,
            Some(m) => checked(m.boolean(&next, OpType::Add))?,
        });
    }
    let mut space = space.unwrap();
    let mut cuts: Option<Manifold> = None;
    for b in w.brushes.iter().filter(|b| b.role == "cut") {
        let next = solid(b, &mut slots)?;
        cuts = Some(match cuts {
            None => next,
            Some(m) => checked(m.boolean(&next, OpType::Add))?,
        });
    }
    for b in w.brushes.iter().filter(|b| b.role == "solid") {
        let mut obstacle = solid(b, &mut slots)?;
        // Cut only the obstacle. The playable room boundary still clips the result.
        if let Some(cuts) = &cuts {
            obstacle = obstacle.boolean(cuts, OpType::Subtract);
            if obstacle.status() == Error::NoError && obstacle.is_empty() {
                continue;
            }
            obstacle = checked(obstacle)?;
        }
        space = checked(space.boolean(&obstacle, OpType::Subtract))?;
    }
    let gl = space.get_mesh_gl64(-1);
    if gl.num_prop != 5 || gl.face_id.len() != gl.num_tri() {
        return invalid("Workshop boolean lost exact face/UV provenance; export refused");
    }
    let mut mesh = ForgeMesh {
        positions: vec![],
        normals: vec![],
        uvs: vec![],
        indices: vec![],
        parts: vec![],
    };
    for (t, tri) in gl.tri_verts.chunks_exact(3).enumerate() {
        let Some((brush, face, material)) = slots.get(gl.face_id[t] as usize) else {
            return invalid("Workshop source face identity was lost");
        };
        let points = [tri[0], tri[2], tri[1]]
            .map(|i| std::array::from_fn(|k| gl.vert_properties[i as usize * 5 + k]));
        let n = normal(points[0], points[1], points[2]);
        let start = mesh.indices.len();
        for (j, i) in [tri[0], tri[2], tri[1]].iter().enumerate() {
            mesh.indices.push(mesh.positions.len() as u32 / 3);
            mesh.positions.extend(points[j].map(|v| v as f32));
            mesh.normals.extend(n.map(|v| v as f32));
            mesh.uvs.extend([
                gl.vert_properties[*i as usize * 5 + 3] as f32,
                gl.vert_properties[*i as usize * 5 + 4] as f32,
            ]);
        }
        mesh.parts.push(ForgeMeshPart {
            brush_id: brush.clone(),
            material_id: material.clone(),
            index_start: start,
            index_count: 3,
            face_id: Some(face.clone()),
        });
    }
    let structure = mesh
        .indices
        .chunks_exact(3)
        .map(|t| {
            std::array::from_fn(|j| {
                std::array::from_fn(|k| mesh.positions[t[j] as usize * 3 + k] as f64)
            })
        })
        .collect::<Vec<[V; 3]>>();
    for p in &w.portals {
        // Exact portals must seal against the actual evaluated wall/floor boundary,
        // not just an overlapping authored brush's conservative bounding box.
        for i in 0..p.points.len() {
            if !portal_edge_sealed(p.points[i], p.points[(i + 1) % p.points.len()], &structure) {
                return invalid(format!("Portal {} has an unsealed edge; fit its full boundary to the evaluated opening", p.id));
            }
        }
        let n = normal(p.points[0], p.points[1], p.points[2]);
        if portal_interior_blocked(&p.points, n, &structure) {
            return invalid(format!(
                "Portal {} intersects solid structure inside its opening; clear the passage or move the portal",
                p.id
            ));
        }
        let start = mesh.indices.len();
        for i in 1..p.points.len() - 1 {
            let t = [0, i, i + 1];
            for i in t {
                mesh.indices.push(mesh.positions.len() as u32 / 3);
                mesh.positions.extend(p.points[i].map(|v| v as f32));
                mesh.normals.extend(n.map(|v| v as f32));
                mesh.uvs.extend([0., 0.]);
            }
        }
        mesh.parts.push(ForgeMeshPart {
            brush_id: p.id.clone(),
            face_id: None,
            material_id: p.material_id.clone(),
            index_start: start,
            index_count: mesh.indices.len() - start,
        });
    }
    Ok(mesh)
}
// Source validation works in world units. JMS first scales f32 coordinates
// by 100, then writes six decimal places. Different source points can become
// one Tool vertex even when the in-memory shell is watertight.
fn jms_alias(mesh: &ForgeMesh) -> Option<GeometryIssue> {
    let mut emitted = std::collections::HashMap::new();
    let position = |i: u32| -> [f32; 3] {
        std::array::from_fn(|k| mesh.positions[i as usize * 3 + k])
    };
    for (index, &vertex) in mesh.indices.iter().enumerate() {
        let point = position(vertex);
        let cm = point.map(|n| (f64::from(n * 100.) * 1_000_000.).round_ties_even() as i64);
        let (other, face) = *emitted.entry(cm).or_insert((vertex, index / 3));
        let previous = position(other);
        if point == previous { continue; }
        let world_key = |p: [f32; 3]| p.map(|v| (f64::from(v) * 1_000_000.).round() as i64);
        if world_key(previous) == world_key(point) { continue; }
        let [x, y, z] = point;
        // Report one pair at a time. Moving either brush can resolve many
        // coincident points, and the next validation examines the new mesh.
        return Some(GeometryIssue {
            code: "WORKSHOP_JMS_PRECISION".into(),
            severity: "warning".into(),
            message: format!("Two corners near ({x:.3}, {y:.3}, {z:.3}) become one point when exported. Move them farther apart or snap the matching faces together before building."),
            brush_ids: vec![],
            triangle_indices: vec![face, index / 3],
        });
    }
    None
}

pub fn report(doc: &QuickForgeDocument) -> Result<GeometryReport> {
    let mesh = mesh(doc)?;
    let mut structure = mesh.clone();
    structure.indices = mesh
        .parts
        .iter()
        .filter(|p| !portal_material(doc, &p.material_id))
        .flat_map(|p| {
            mesh.indices[p.index_start..p.index_start + p.index_count]
                .iter()
                .copied()
        })
        .collect();
    let mut issues = crate::quickforge::validate_mesh(&structure);
    if issues.is_empty() {
        issues.extend(jms_alias(&structure));
    }
    let volumes = component_volumes(&structure);
    // Exported Halo faces point into playable air. An exterior room shell has
    // negative volume, while a solid surrounded by playable air has positive volume.
    if volumes.iter().filter(|&&volume| volume < 0.).count() != 1 {
        issues.push(GeometryIssue {
            severity: "error".into(),
            code: "WORKSHOP_DISCONNECTED".into(),
            message:
                "Rooms are disconnected. Overlap a corridor into both rooms before native export"
                    .into(),
            brush_ids: doc
                .workshop
                .as_ref()
                .unwrap()
                .brushes
                .iter()
                .map(|b| b.id.clone())
                .collect(),
            triangle_indices: vec![],
        });
    }
    for issue in &mut issues {
        if issue.triangle_indices.is_empty() {
            continue;
        }
        issue.brush_ids = mesh
            .parts
            .iter()
            .filter(|p| {
                issue
                    .triangle_indices
                    .iter()
                    .any(|t| t * 3 >= p.index_start && t * 3 < p.index_start + p.index_count)
            })
            .map(|p| p.brush_id.clone())
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();
    }
    let w = doc.workshop.as_ref().unwrap();
    let contains = |p: V| {
        w.brushes
            .iter()
            .filter(|b| b.role == "space")
            .any(|b| inside(b, p, -0.01))
            && (!w
                .brushes
                .iter()
                .filter(|b| b.role == "solid")
                .any(|b| inside(b, p, 0.3))
                || w.brushes
                    .iter()
                    .filter(|b| b.role == "cut")
                    .any(|b| inside(b, p, -0.3)))
    };
    for s in &doc.spawns {
        let p = s.position.map(f64::from);
        if ![p, [p[0], p[1], p[2] + 0.75]].into_iter().all(contains) {
            issues.push(GeometryIssue {
                severity: "error".into(),
                code: "WORKSHOP_SPAWN_CLEARANCE".into(),
                message: format!(
                    "Player start {} is outside the playable brush volume or overlaps a solid",
                    s.id
                ),
                brush_ids: vec![s.id.clone()],
                triangle_indices: vec![],
            });
        }
    }
    Ok(GeometryReport {
        terrain_start_heights: Default::default(),
        logic_preview: None,
        valid: !issues.iter().any(|i| i.severity == "error"),
        issues,
        vertices: mesh.positions.len() / 3,
        triangles: mesh.indices.len() / 3,
        closed_components: volumes.len(),
        source_sha256: crate::hex_bytes(Sha256::digest(serde_json::to_vec(doc)?)),
    })
}
fn component_volumes(m: &ForgeMesh) -> Vec<f64> {
    let mut roots = (0..m.indices.len() / 3).collect::<Vec<_>>();
    let mut edges = BTreeMap::new();
    let point = |i: u32| -> V {
        std::array::from_fn(|k| f64::from(m.positions[i as usize * 3 + k]))
    };
    let key = |i| point(i).map(|coordinate| (coordinate * 1000000.).round() as i64);
    fn root(roots: &mut [usize], mut i: usize) -> usize {
        while roots[i] != i {
            roots[i] = roots[roots[i]];
            i = roots[i];
        }
        i
    }
    for (i, t) in m.indices.chunks_exact(3).enumerate() {
        for j in 0..3 {
            let a = key(t[j]);
            let b = key(t[(j + 1) % 3]);
            let e = if a < b { (a, b) } else { (b, a) };
            if let Some(previous) = edges.insert(e, i) {
                let old = root(&mut roots, previous);
                let new = root(&mut roots, i);
                roots[old] = new;
            }
        }
    }
    let mut volumes = BTreeMap::new();
    for (i, triangle) in m.indices.chunks_exact(3).enumerate() {
        let [a, b, c] = [point(triangle[0]), point(triangle[1]), point(triangle[2])];
        let (origin, volume) = volumes.entry(root(&mut roots, i)).or_insert((a, 0.));
        *volume += dot(sub(a, *origin), cross(sub(b, *origin), sub(c, *origin))) / 6.;
    }
    volumes.into_values().map(|(_, volume)| volume).collect()
}
fn inside(b: &Brush, p: V, margin: f64) -> bool {
    b.faces.iter().all(|f| {
        let a = world(b, b.vertices[f.vertices[0]]);
        let n = normal(
            a,
            world(b, b.vertices[f.vertices[1]]),
            world(b, b.vertices[f.vertices[2]]),
        );
        dot(sub(p, a), n) <= margin
    })
}
pub fn box_brush(id: &str, role: &str, lo: V, hi: V, material: &str) -> Brush {
    let vertices = vec![
        [lo[0], lo[1], lo[2]],
        [hi[0], lo[1], lo[2]],
        [hi[0], hi[1], lo[2]],
        [lo[0], hi[1], lo[2]],
        [lo[0], lo[1], hi[2]],
        [hi[0], lo[1], hi[2]],
        [hi[0], hi[1], hi[2]],
        [lo[0], hi[1], hi[2]],
    ];
    let faces = [
        [0, 3, 2, 1],
        [4, 5, 6, 7],
        [0, 1, 5, 4],
        [1, 2, 6, 5],
        [2, 3, 7, 6],
        [3, 0, 4, 7],
    ]
    .iter()
    .enumerate()
    .map(|(i, v)| Face {
        id: format!("face-{i}"),
        vertices: v.to_vec(),
        material_id: material.into(),
        uv_scale: [1.; 2],
        uv_offset: [0.; 2],
        uv_rotation: 0.,
    })
    .collect();
    Brush {
        id: id.into(),
        name: id.into(),
        role: role.into(),
        position: [0.; 3],
        rotation: [0.; 3],
        scale: [1.; 3],
        world_uv: false,
        vertices,
        faces,
    }
}
pub fn example() -> Result<QuickForgeDocument> {
    let mut d = crate::quickforge::create_arena("Spark BSP Workshop Rooms", "customBlank")?;
    let mut ramp = box_brush("ramp", "solid", [-3., -3., -0.5], [3., 1., 1.5], "surface");
    ramp.vertices = vec![
        [-3., -3., -0.5],
        [3., -3., -0.5],
        [3., 1., -0.5],
        [-3., 1., -0.5],
        [3., 1., 1.5],
        [-3., 1., 1.5],
    ];
    ramp.faces = [
        [0, 3, 2, 1].to_vec(),
        vec![3, 5, 4, 2],
        vec![0, 1, 4, 5],
        vec![0, 5, 3],
        vec![1, 2, 4],
    ]
    .into_iter()
    .enumerate()
    .map(|(i, v)| Face {
        id: format!("face-{i}"),
        vertices: v,
        material_id: "surface".into(),
        uv_scale: [1.; 2],
        uv_offset: [0.; 2],
        uv_rotation: 0.,
    })
    .collect();
    d.workshop = Some(Workshop {
        schema_version: 1,
        brushes: vec![
            box_brush("room-a", "space", [-8., -6., 0.], [8., 6., 5.], "surface"),
            box_brush("corridor", "space", [7., -2., 0.], [21., 2., 3.], "surface"),
            box_brush("room-b", "space", [20., -6., 0.], [36., 6., 5.], "surface"),
            ramp,
        ],
        portals: vec![],
    });
    for (i, p) in [
        [-5., -4., 0.1],
        [-5., 4., 0.1],
        [32., -4., 0.1],
        [32., 4., 0.1],
    ]
    .iter()
    .enumerate()
    {
        d.spawns.push(crate::quickforge::ForgeSpawn {
            id: format!("start-{i}"),
            name: format!("Player {}", i + 1),
            position: *p,
            facing: 0.,
            team: 0,
            game_modes: vec!["slayer".into()],
            visible: true,
            locked: false,
        });
    }
    Ok(d)
}

#[cfg(test)]
mod angled_join {
    use super::*;
    use crate::{quickforge, runtime::RuntimeId};

    #[test]
    fn saved_cardinal_brush_angles_match_the_editor_without_rounding_slopes() {
        use std::f64::consts::FRAC_PI_2;
        for n in -4..=4 {
            let angle = f64::from(n) * FRAC_PI_2;
            let expected = (angle.sin().round(), angle.cos().round());
            assert_eq!(brush_sin_cos(angle), expected);
            assert_eq!(brush_sin_cos(f64::from(angle as f32)), expected);
            for nearby in [angle - 0.0001, angle + 0.0001] {
                assert_eq!(brush_sin_cos(nearby), nearby.sin_cos());
            }
        }
    }

    #[test]
    fn two_reversed_furnished_rooms_join_the_rotated_campaign_wings() {
        use std::f64::consts::{FRAC_PI_2, PI};
        let mut doc = example().unwrap();
        doc.spawns[2].position = [16., -3., 0.1];
        doc.spawns[3].position = [16., 3., 0.1];
        let w = doc.workshop.as_mut().unwrap();
        let wing = std::mem::take(&mut w.brushes);
        // The installed workflow drops the first three example volumes as
        // a 90-degree wing, copies that whole layout, then adds two rooms.
        for (i, x) in [0., 15.875].into_iter().enumerate() {
            let mut room = wing[0].clone();
            room.id = format!("anchor-{i}");
            room.world_uv = true;
            room.position[0] = x;
            w.brushes.push(room);
            for source in &wing[..3] {
                let mut brush = source.clone();
                brush.id = format!("{}-{i}", source.id);
                brush.world_uv = true;
                brush.position = [x, 13.875, 0.];
                brush.rotation[2] = FRAC_PI_2;
                w.brushes.push(brush);
            }
        }
        for i in 1..=2 {
            let mut room = w.brushes[0].clone();
            room.id = format!("signal-{i}");
            room.position[0] = -15.875 * f64::from(i);
            room.rotation[2] = PI;
            w.brushes.push(room);
        }
        let report = report(&doc).unwrap();
        assert!(report.valid, "{:?}", report.issues);
        assert_eq!(report.closed_components, 1);
        let joined = mesh(&doc).unwrap();
        let volumes = component_volumes(&joined);
        assert_eq!(volumes.len(), 1);
        // Four 16x12 rooms with 1/8 overlaps. Each wing adds two
        // 12x16 rooms, a 4x12 exposed corridor and one 1/8 seam.
        let volume = 63.625 * 12. * 5. + 2. * (12. * 31.875 * 5. + 4. * 12. * 3.);
        assert!((volumes[0] + volume).abs() < 0.001);
        for room in ["signal-1", "signal-2"] {
            assert!(joined.parts.iter().any(|part| part.brush_id == room && part.material_id == "surface"));
        }
    }

    #[test]
    fn warns_when_halo_centimetres_merge_separate_source_corners() {
        let mut doc = example().unwrap();
        let brushes = &mut doc.workshop.as_mut().unwrap().brushes;
        brushes.push(box_brush("west", "solid", [26.,-2.,1.], [28.000004,0.,3.], "surface"));
        brushes.push(box_brush("east", "solid", [28.000006,0.,1.], [30.,2.,3.], "surface"));
        let check = report(&doc).unwrap();
        assert!(check.valid, "{:?}", check.issues);
        let issue = check.issues.iter().find(|i| i.code == "WORKSHOP_JMS_PRECISION").unwrap();
        assert_eq!(issue.severity, "warning");
        assert_eq!(issue.brush_ids, ["east", "west"]);
        doc.workshop.as_mut().unwrap().brushes.last_mut().unwrap().position[0] += 0.5;
        let fixed = report(&doc).unwrap();
        assert!(fixed.valid && !fixed.issues.iter().any(|i| i.code == "WORKSHOP_JMS_PRECISION"));
    }

    #[test]
    fn door_visibility_uses_authored_order_and_checks_both_directions_across_words() {
        let authored = bend().workshop.unwrap().portals;
        let door = |index: usize, front, back| crate::maps::CompiledPortal {
            front_cluster: front, back_cluster: back, flags: 0, ring: authored[index].points.clone(),
        };
        let native = [
            door(1, 32, 7),
            crate::maps::CompiledPortal { ring: vec![], ..door(0, 1, 2) },
            door(0, 0, 31),
        ];
        let doors = match_portal_edges(&authored, &native).unwrap();
        // 33 clusters require two full words per row. Only the two
        // authored adjacencies must be reciprocal. Allow trailing bytes.
        let mut pvs = vec![0; 33 * 8 + 4];
        pvs[3] = 0x80;
        pvs[31 * 8] = 1;
        pvs[7 * 8 + 4] = 1;
        pvs[32 * 8] = 0x80;
        pvs[8] = 4;
        assert!(check_door_visibility(&doors, 33, &pvs).is_ok());
        for offset in [7 * 8 + 4, 32 * 8] {
            let mut broken = pvs.clone();
            broken[offset] = 0;
            let error = check_door_visibility(&doors, 33, &broken).unwrap_err();
            assert!(error.to_string().contains("Doorway 2"));
        }
    }

    #[test]
    fn door_visibility_rejects_missing_rows_and_padding_as_cluster_ids() {
        let mut door = crate::maps::CompiledPortal {
            front_cluster: 0, back_cluster: 2, flags: 0, ring: vec![],
        };
        assert!(check_door_visibility(&[&door], 3, &[0xff; 12]).is_ok());
        assert!(check_door_visibility(&[&door], 3, &[]).is_err());
        assert!(check_door_visibility(&[&door], 3, &[0xff; 11]).is_err());
        assert!(check_door_visibility(&[&door], 0, &[]).is_err());
        door.back_cluster = 3;
        assert!(check_door_visibility(&[&door], 3, &[0xff; 12]).is_err());
    }

    #[test]
    fn portal_check_accepts_welded_edges_and_rejects_disconnected_or_duplicate_cuts() {
        let authored = bend().workshop.unwrap().portals;
        let mut native: Vec<_> = authored.iter().map(|p| crate::maps::CompiledPortal {
            front_cluster: 0, back_cluster: 1, flags: 0,
            ring: p.points.iter().rev().copied().collect(),
        }).collect();
        let ring = &mut native[0].ring;
        let mid = std::array::from_fn(|k| (ring[0][k] + ring[1][k]) / 2.);
        ring.insert(1, mid);
        assert!(match_portal_edges(&authored, &native).is_ok());
        assert!(match_portal_edges(&authored, &native[..1]).is_err());
        native[1].back_cluster = 0;
        assert!(match_portal_edges(&authored, &native).is_err());
        native[1].back_cluster = 2;
        native[0].ring[1][0] += 1.;
        assert!(match_portal_edges(&authored, &native).is_err());
        native[0].ring[1] = mid;
        native[1].ring = native[0].ring.clone();
        assert!(match_portal_edges(&authored[..1], &native).is_err());
        assert!(match_portal_edges(&[authored[0].clone(),authored[0].clone()], &native[..1]).is_err());
    }

    fn bend() -> QuickForgeDocument {
        let mut doc = example().unwrap();
        doc.runtime_id = RuntimeId::HaloCustomEdition;
        doc.sky_path = Some("levels/test/bloodgulch/bloodgulch".into());
        doc.materials[0].shader_path = Some("levels/test/bloodgulch/shaders/cap_metal".into());
        doc.materials.push(quickforge::ForgeMaterial {
            id: "door".into(), name: "+exactportal".into(), shader_path: None, color: [0., 1., 0.],
        });
        for spawn in &mut doc.spawns[2..] {
            spawn.position[1] += 28.;
        }
        // Match connectWorkshopBend: 6 x 4 opening, 1/8 unit embedded in each
        // room. Both legs terminate on the same plane x + y = 28.
        let space = |id, lo, hi| box_brush(id, "space", lo, hi, "surface");
        let mut east = space("east", [7.875, -3., 0.], [31., 3., 4.]);
        let mut north = space("north", [25., -3., 0.], [31., 20.125, 4.]);
        for i in [2, 6] { east.vertices[i][0] = 25.; }
        for i in [0, 4] { north.vertices[i][1] = 3.; }
        let portal = |brush: &str, face: &str, points: Vec<V>| Portal {
            id: format!("portal-{brush}"),
            material_id: "door".into(),
            fit: Some(PortalFit {
                brush_id: brush.into(), face_id: face.into(), fraction: 2.25 / 23.125,
            }),
            points,
        };
        doc.workshop = Some(Workshop {
            schema_version: 1,
            brushes: vec![
                space("room-a", [-8., -6., 0.], [8., 6., 6.]),
                space("room-b", [22., 20., 0.], [34., 36., 6.]),
                east, north,
            ],
            portals: vec![
                portal("east", "face-5", vec![
                    [10.125, -3., 0.], [10.125, -3., 4.], [10.125, 3., 4.], [10.125, 3., 0.],
                ]),
                portal("north", "face-4", vec![
                    [31., 17.875, 0.], [25., 17.875, 0.], [25., 17.875, 4.], [31., 17.875, 4.],
                ]),
            ],
        });
        doc
    }

    #[test]
    fn welded_bend_has_one_inward_shell_and_two_exact_jms_portals() {
        let doc = bend();
        let report = quickforge::validate(&doc).unwrap();
        assert!(report.valid, "{:?}", report.issues);
        assert_eq!(report.closed_components, 1);
        let mut shell = mesh(&doc).unwrap();
        let mut portals = vec![];
        shell.indices = shell.parts.iter().flat_map(|part| {
            let indices = &shell.indices[part.index_start..part.index_start + part.index_count];
            if part.material_id == "door" {
                portals.push((part.brush_id.as_str(), indices.len()));
                return &indices[..0];
            }
            indices
        }).copied().collect();
        assert_eq!(portals, [("portal-east", 6), ("portal-north", 6)]);
        // Inward winding: two 16 x 12 x 6 rooms and two 20 x 6 x 4 legs.
        let volumes = component_volumes(&shell);
        assert_eq!(volumes.len(), 1);
        assert!((volumes[0] + 3264.).abs() < 0.001);
        for n in shell.normals.chunks_exact(3) {
            // Neither side of the shared diagonal may survive as an internal wall.
            assert_eq!(n.iter().filter(|v| v.abs() > 0.00001).count(), 1);
        }
        let jms = quickforge::export_jms(&doc).unwrap();
        assert!(jms.starts_with("8200\n"));
        assert!(jms.contains("\n+exactportal\n<none>\n"));
        let lines = jms.lines().collect::<Vec<_>>();
        let count = lines.len() - 3 * report.triangles - 1;
        assert_eq!(lines[count].parse::<usize>().unwrap(), report.triangles);
        assert_eq!(lines[count + 1..].chunks_exact(3).filter(|t| t[1] == "1").count(), 4);
    }

    #[test]
    #[ignore = "Requires guarded QA storage, a reviewed CE tagset, H1A kit and Invader"]
    fn compile_ce609_bend() {
        use crate::{forge_build, maps, project::{EngineBuildTarget, Project}};
        use std::{path::PathBuf, sync::{Arc, atomic::AtomicBool}};
        let path = |key| PathBuf::from(std::env::var_os(key).unwrap());
        let root = tempfile::tempdir_in(path("SPARK_GENERATED_ROOT")).unwrap();
        let mut project = Project::new("Workshop bend");
        let mut doc = bend();
        let route = std::env::var("SPARK_PASSAGE_ARCH").ok().map(|json| {
            let (workshop, landing, height): (Workshop, f32, f32) = serde_json::from_str(&json).unwrap();
            assert!(matches!(workshop.brushes.len(), 6 | 7));
            let returning = workshop.brushes.len() == 7;
            assert_eq!(workshop.portals.len(), 2);
            assert!(landing > 0. && landing < 20. && height > 0. && height < 5.);
            doc.materials.last_mut().unwrap().id = workshop.portals[0].material_id.clone();
            let mut workshop = workshop;
            workshop.brushes[2..].reverse();
            for brush in &mut workshop.brushes[2..] {
                brush.faces.iter_mut().find(|f| f.id == "base").unwrap().vertices.rotate_left(1);
            }
            doc.workshop = Some(workshop);
            for spawn in &mut doc.spawns[2..] {
                if returning {
                    spawn.position[0] -= 26.;
                    spawn.position[1] -= 8.;
                    spawn.position[2] += 4.;
                } else {
                    spawn.position[1] += 6.;
                    spawn.position[2] += 5.;
                }
            }
            (landing, height, returning)
        });
        let report = quickforge::validate(&doc).unwrap();
        assert!(report.valid, "{:?}", report.issues);
        let portals = doc.workshop.as_ref().unwrap().portals.clone();
        project.quick_forge = Some(doc);
        let id = uuid::Uuid::new_v4().to_string();
        project.active_build_target = Some(id.clone());
        project.build_targets.push(EngineBuildTarget {
            id, name: "Owned CE source tags".into(), runtime_id: RuntimeId::HaloCustomEdition,
            builder: "invader-ce".into(), hek_flavor: Some("h1aEk".into()),
            hek_directory: Some(path("SPARK_PASSAGE_KIT")),
            tags_directory: Some(if let Some(map) = std::env::var_os("SPARK_PASSAGE_BLOODGULCH") {
                let map = PathBuf::from(map);
                let digest = "81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c";
                assert_eq!(maps::hash_file(&map).unwrap(), digest);
                let tags = root.path().join("tags");
                std::fs::create_dir(&tags).unwrap();
                let runner = crate::build::Runner { id:"bend", project:&project.id,
                    cancel:&AtomicBool::new(false), event:&|_|{} };
                runner.run(&path("SPARK_PASSAGE_INVADER").join("invader-extract.exe"),
                    &["-n".into(), "-m".into(), map.parent().unwrap().display().to_string(),
                      "-t".into(), tags.display().to_string(), map.display().to_string()],
                    root.path(), "extract", 0).unwrap();
                assert_eq!(maps::hash_file(&map).unwrap(), digest);
                use crate::ce_source_recovery::{self as recovery, Tool};
                let plan = recovery::review(&tags).unwrap();
                for recipe in recovery::recipes(&tags) {
                    let exe = match recipe.tool {
                        Tool::Edit => "invader-edit.exe",
                        Tool::Repair => "invader-bludgeon.exe",
                    };
                    runner.run(&path("SPARK_PASSAGE_INVADER").join(exe), &recipe.args,
                        root.path(), "vehicle-recovery", 0).unwrap();
                }
                recovery::check_output(&plan, &crate::tool_transaction::inventory(&tags).unwrap()).unwrap();
                tags
            } else { path("SPARK_PASSAGE_TAGS") }),
            invader_directory: Some(path("SPARK_PASSAGE_INVADER")),
            ce_compatible_tagset: true, open_sauce: false,
        });
        let saved = root.path().join("bend.gsproject");
        crate::project::save_project(&saved, &project).unwrap();
        let project = crate::project::load_project(&saved).unwrap();
        if route.is_some() {
            let workshop = project.quick_forge.as_ref().unwrap().workshop.as_ref().unwrap();
            assert_eq!(space_chains(workshop).iter().map(Vec::len).collect::<Vec<_>>(), [1,1,workshop.brushes.len()-2]);
        }
        let tools = forge_build::tools_for_target(&project, Default::default()).unwrap();
        let receipt = forge_build::run_job(
            &project, &tools, &root.path().join("jobs"), &uuid::Uuid::new_v4().to_string(),
            false, vec![], Arc::new(AtomicBool::new(false)), |event| eprintln!("{}",event.message),
        ).unwrap();
        assert_eq!(receipt.status, "validated", "{:?}", receipt.blockers);
        let file = receipt.build.unwrap().output.unwrap();
        let map = maps::inspect_map(&file, None).unwrap();
        assert_eq!((map.header.version, map.header.scenario_type), (609, 1));
        assert!(!map.mesh.indices.is_empty());
        let compiled = maps::compiled_portals(&file, &map, 0).unwrap();
        for expected in portals {
            assert!(compiled.iter().any(|p| {
                p.front_cluster >= 0 && p.back_cluster >= 0 && p.front_cluster != p.back_cluster
                    && expected.points.iter().all(|a| p.ring.iter().any(|b| {
                        let delta = sub(*a, *b);
                        dot(delta, delta) < 1e-6
                    }))
            }), "Missing compiled opening {}", expected.id);
        }
        let inspection = crate::bsp_audio::inspect_ambience(&file, &map.sha256).unwrap();
        assert_eq!(inspection.bsps.len(), 1);
        let tree = inspection.bsps[0].listener_tree.as_ref().unwrap();
        let (collision, _) = maps::collision_source(&file, &map).unwrap();
        let checker = crate::bsp_clearance::RouteChecker::new(&collision).unwrap();
        let mut samples = 0;
        let returning = route.is_some_and(|(_, _, back)| back);
        for leg in 0..if returning { 3 } else { 2 } {
            let axis = leg % 2;
            let end = if returning { [24, 20, 18][leg] }
                else if axis == 1 && route.is_some() { 34 } else { 28 };
            for i in 0..=end*4 {
                let d = i as f32 * 0.25;
                let [x, y, z] = match route {
                    Some((landing, h, true)) => match leg {
                        0 => [d, 0., h*((d-8.)/(16.-landing)).clamp(0.,1.)],
                        1 => [24., d, h],
                        _ => [24.-d, 20., h+(4.-h)*((d-landing)/(12.-landing)).clamp(0.,1.)],
                    },
                    _ => {
                        let (landing, h, _) = route.unwrap_or_default();
                        if axis == 0 { [d, 0., h*((d-8.)/(20.-landing)).clamp(0.,1.)] }
                        else if route.is_none() { [28., d, 0.] }
                        else { [28., d, h+(5.-h)*((d-landing)/(26.-landing)).clamp(0.,1.)] }
                    }
                };
                let point = [x, y, z+1.];
                assert!(tree.cluster_at(point).is_some(), "Blocked bend at {point:?}");
                for offset in [-1., 0., 1.] {
                    let mut floor = point.map(f64::from);
                    floor[1-axis] += offset;
                    floor[2] = f64::from(z);
                    let mut adjacent = floor;
                    adjacent[axis] += 0.01;
                    let actual = checker.floor_profile([floor, adjacent]).unwrap()[0];
                    assert!((actual-floor[2]).abs() < 0.005, "Floor at {floor:?} was {actual}");
                    samples += 1;
                }
            }
        }
        assert!(tree.cluster_at([20., 10., 1.]).is_none());
        println!("CE609 bend {samples} floor probes, {} triangles, {} portals, SHA-256 {}",
            map.mesh.indices.len() / 3, compiled.len(), map.sha256);
    }
}
