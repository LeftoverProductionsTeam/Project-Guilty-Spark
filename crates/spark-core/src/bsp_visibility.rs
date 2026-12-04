//! Authored Halo 1 tunnel portal cuts and explicitly editor-only zone bounds.
//! Tool builds the actual clusters/PVS from +portal source; boxes are never PVS.
use crate::{invalid, Result};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
pub type Point = [f64; 3];
pub const MAX_ZONES: usize = 32;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum VisibilityZone {
    Tunnel {
        id: String,
        name: String,
        segment: usize,
        start: f64,
        end: f64,
    },
    EditorBounds {
        id: String,
        name: String,
        min: Point,
        max: Point,
    },
}
impl VisibilityZone {
    fn identity(&self) -> (&str, &str) {
        match self {
            Self::Tunnel { id, name, .. } | Self::EditorBounds { id, name, .. } => (id, name),
        }
    }
}

pub fn validate(zones: &[VisibilityZone], points: &[Point]) -> Result<()> {
    if zones.len() > MAX_ZONES {
        return invalid("At most 32 visibility zones are supported per connection");
    }
    let mut ids = BTreeSet::new();
    let mut segments = BTreeSet::new();
    for zone in zones {
        let (id, name) = zone.identity();
        if uuid::Uuid::parse_str(id).is_err()
            || !ids.insert(id)
            || name.trim().is_empty()
            || name.chars().count() > 80
            || name.chars().any(char::is_control)
        {
            return invalid("Visibility zones need unique UUIDs and names of 1-80 characters without control characters");
        }
        match zone {
            VisibilityZone::Tunnel {
                segment,
                start,
                end,
                ..
            } => {
                let Some(pair) = points.get(*segment..).and_then(|tail| tail.get(..2)) else {
                    return invalid("Visibility zone references a removed tunnel segment");
                };
                if !segments.insert(*segment) {
                    return invalid(
                        "Use one visibility zone per tunnel segment; duplicate cuts cannot compile",
                    );
                }
                let length = (pair[1][0] - pair[0][0]).hypot(pair[1][1] - pair[0][1]);
                if !start.is_finite()
                    || !end.is_finite()
                    || *start < 0.05
                    || *end > 0.95
                    || start >= end
                    || pair
                        .iter()
                        .flatten()
                        .any(|v| !v.is_finite() || v.abs() > 2048.)
                    || !length.is_finite()
                    || (end - start) * length < 0.5 - 1e-8
                {
                    return invalid("Tunnel zone entrance/exit must be ordered between 5% and 95%, at least 0.5 world units apart");
                }
            }
            VisibilityZone::EditorBounds { min, max, .. } => {
                if (0..3).any(|i| {
                    !min[i].is_finite()
                        || !max[i].is_finite()
                        || min[i].abs() > 2048.
                        || max[i].abs() > 2048.
                        || max[i] - min[i] < 0.1
                }) {
                    return invalid("Editor zone bounds must be finite, ordered, at least 0.1 units wide and within +/-2048");
                }
            }
        }
    }
    Ok(())
}

pub fn authored_centers(
    zones: &[VisibilityZone],
    points: &[Point],
    segment: usize,
) -> Result<Option<[Point; 2]>> {
    validate(zones, points)?;
    Ok(zones.iter().find_map(|zone| match zone {
        VisibilityZone::Tunnel {
            segment: at,
            start,
            end,
            ..
        } if *at == segment => {
            let a = points[segment];
            let b = points[segment + 1];
            Some([*start, *end].map(|t| std::array::from_fn(|i| a[i] + (b[i] - a[i]) * t)))
        }
        _ => None,
    }))
}

pub fn portal_quad(center: Point, direction: Point, width: f64, height: f64) -> Result<[Point; 4]> {
    let length = direction[0].hypot(direction[1]);
    if !length.is_finite()
        || length < 0.5
        || center.iter().any(|v| !v.is_finite())
        || !width.is_finite()
        || !height.is_finite()
        || !(0.8..=16.).contains(&width)
        || !(1.0..=16.).contains(&height)
    {
        return invalid("Invalid bounded tunnel portal geometry");
    }
    let side = [
        -direction[1] / length * width / 2.,
        direction[0] / length * width / 2.,
        0.,
    ];
    Ok([
        std::array::from_fn(|i| center[i] - side[i]),
        std::array::from_fn(|i| center[i] + side[i]),
        [center[0] + side[0], center[1] + side[1], center[2] + height],
        [center[0] - side[0], center[1] - side[1], center[2] + height],
    ])
}

/// Authored cuts overlap the surrounding solid by 0.01 world units so Tool
/// clips their edges to the corridor rather than retaining floating edges.
/// Legacy automatic cut geometry remains unchanged.
pub fn authored_portal_quad(
    center: Point,
    direction: Point,
    width: f64,
    height: f64,
) -> Result<[Point; 4]> {
    let mut quad = portal_quad(center, direction, width, height)?;
    let length = direction[0].hypot(direction[1]);
    let side = [-direction[1] / length * 0.01, direction[0] / length * 0.01];
    for (i, p) in quad.iter_mut().enumerate() {
        let sign = if i == 0 || i == 3 { -1. } else { 1. };
        p[0] += side[0] * sign;
        p[1] += side[1] * sign;
        p[2] += if i < 2 { -0.01 } else { 0.01 };
    }
    Ok(quad)
}

/// All supported cuts are vertical rectangles. Reject overlapping planes or
/// crossings inside their horizontal spans; shared boundary edges are allowed.
pub fn portals_intersect(a: &[Point; 4], b: &[Point; 4]) -> bool {
    let height_overlap = a[3][2].min(b[3][2]) - a[0][2].max(b[0][2]);
    if height_overlap <= 1e-6 { return false; }
    let u=[a[1][0]-a[0][0],a[1][1]-a[0][1]];
    let v=[b[1][0]-b[0][0],b[1][1]-b[0][1]];
    let w=[b[0][0]-a[0][0],b[0][1]-a[0][1]];
    let cross=|x:[f64;2],y:[f64;2]|x[0]*y[1]-x[1]*y[0];
    let determinant=cross(u,v);
    if determinant.abs()>1e-8 {
        let x=cross(w,v)/determinant;let y=cross(w,u)/determinant;
        return x>1e-6&&x<1.-1e-6&&y>1e-6&&y<1.-1e-6;
    }
    if cross(w,u).abs()>1e-6 {return false;}
    let squared=u[0]*u[0]+u[1]*u[1];
    if squared<1e-10{return true;}
    let project=|p:Point|((p[0]-a[0][0])*u[0]+(p[1]-a[0][1])*u[1])/squared;
    let(x,y)=(project(b[0]),project(b[1]));
    x.max(y).min(1.)-x.min(y).max(0.)>1e-6
}

/// Re-emit a native rectangular tunnel cut with Tool's existing solid overlap.
pub(crate) fn retained_tunnel_quad(ring: &[Point]) -> Result<[Point; 4]> {
    if ring.len() < 4 { return invalid("Retained tunnel portal needs a reviewed rectangular boundary"); }
    let start = ring[0];
    let end = ring.iter().copied().max_by(|a, b| {
        (a[0] - start[0]).hypot(a[1] - start[1])
            .total_cmp(&(b[0] - start[0]).hypot(b[1] - start[1]))
    }).unwrap();
    let size = (end[0] - start[0]).hypot(end[1] - start[1]);
    if size < 0.5 { return invalid("Retained tunnel portal is too narrow to reconstruct"); }
    let axis = [(end[0] - start[0]) / size, (end[1] - start[1]) / size];
    let normal = [axis[1], -axis[0], 0.];
    let bottom = ring.iter().map(|p| p[2]).fold(f64::INFINITY, f64::min);
    let top = ring.iter().map(|p| p[2]).fold(f64::NEG_INFINITY, f64::max);
    let local: Vec<_> = ring.iter().map(|p| {
        let delta = [p[0] - start[0], p[1] - start[1]];
        (delta[0] * axis[0] + delta[1] * axis[1], delta[0] * normal[0] + delta[1] * normal[1], p[2])
    }).collect();
    let tolerance = ring.iter().flatten().copied().map(f64::abs).fold(1., f64::max) * 8. * f64::from(f32::EPSILON);
    let area = local.iter().zip(local.iter().cycle().skip(1))
        .map(|(a, b)| a.0 * (b.2 - bottom) - b.0 * (a.2 - bottom)).sum::<f64>().abs() * 0.5;
    if local.iter().any(|p| p.1.abs() > tolerance || p.0 < -tolerance || p.0 > size + tolerance)
        || (area - size * (top - bottom)).abs() > tolerance * (size + top - bottom)
    {
        return invalid("A retained portal has a nonrectangular native boundary; review its original portal source");
    }
    authored_portal_quad([(start[0] + end[0]) * 0.5, (start[1] + end[1]) * 0.5, bottom], normal, size, top - bottom)
}

/// Triangulates a convex compiled outline without replacing its sealed edges.
pub(crate) fn exact_outline_triangles(points: &[Point]) -> Result<Vec<[usize; 3]>> {
    if !(3..=128).contains(&points.len()) || points.iter().flatten().any(|v| !v.is_finite()) {
        return invalid("Exact portal needs 3–128 finite native vertices");
    }
    let origin = points[0];
    let relative = |p: Point| std::array::from_fn::<_, 3, _>(|i| p[i] - origin[i]);
    let cross = |a: Point, b: Point| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let dot = |a: Point, b: Point| a.iter().zip(b).map(|(a,b)| a*b).sum::<f64>();
    let mut plane = [0.; 3];
    for pair in points[1..].windows(2) {
        let n = cross(relative(pair[0]), relative(pair[1]));
        for axis in 0..3 { plane[axis] += n[axis]; }
    }
    let length = dot(plane, plane).sqrt();
    if length < 1e-8 {
        return invalid("Exact portal outline has no usable plane");
    }
    plane = plane.map(|v| v / length);
    let tolerance = points.iter().flatten().copied().map(f64::abs).fold(1., f64::max) * 8. * f64::from(f32::EPSILON);
    if points.iter().any(|&p| dot(relative(p), plane).abs() > tolerance) {
        return invalid("Exact portal outline is not planar");
    }
    for (&a, &b) in points.iter().zip(points.iter().cycle().skip(1)) {
        let edge = std::array::from_fn(|i| b[i] - a[i]);
        let edge_length = dot(edge, edge).sqrt();
        if edge_length <= 1e-8 || points.iter().any(|&p| {
            let offset = std::array::from_fn(|i| p[i] - a[i]);
            dot(cross(edge, offset), plane) < -tolerance * edge_length
        }) {
            return invalid("Exact portal needs a convex outline without collapsed edges");
        }
    }
    // A fan can preserve intermediate collinear edges if its pivot is off
    // their line. Refuse outlines that need general polygon subdivision.
    let mut best_triangles = None;
    let mut best_altitude = 0.0;
    let delta = |a: usize, b: usize| std::array::from_fn(|i| points[a][i]-points[b][i]);
    for start in 0..points.len() {
        let triangles = (1..points.len()-1).map(|i| [start, (start+i)%points.len(), (start+i+1)%points.len()]).collect::<Vec<_>>();
        let altitude = triangles.iter().map(|&[a,b,c]| {
            let [ab, ac, bc] = [delta(b,a), delta(c,a), delta(c,b)];
            let area = dot(cross(ab, ac), plane);
            if area <= 1e-8 { return 0.0; }
            area / dot(ab, ab).max(dot(ac, ac)).max(dot(bc, bc)).sqrt()
        }).fold(f64::INFINITY, f64::min);
        if altitude > best_altitude + 1e-10 {
            best_altitude = altitude;
            best_triangles = Some(triangles);
        }
    }
    best_triangles.ok_or_else(|| crate::SparkError::Invalid(
        "Exact portal outline needs additional subdivision to retain all its edges".into()
    ))
}

/// Turn one recovered portal fragment into a regular Tool cut, with a bounded
/// overlap into its surrounding solid. The plane and all stock faces stay fixed.
pub(crate) fn padded_stock_portal(
    ring: &[Point], neighboring_edges: &[[Point; 2]], padding: f64,
) -> Result<SourcePortal> {
    if !(0.001..=0.05).contains(&padding) {
        return invalid("Native portal overlap needs a finite, bounded outline");
    }
    let triangles = exact_outline_triangles(ring)?;
    let [a, b, c] = triangles[0];
    let sub = |a: Point, b: Point| std::array::from_fn(|axis| a[axis] - b[axis]);
    let dot = |a: Point, b: Point| a.iter().zip(b).map(|(a, b)| a * b).sum::<f64>();
    let unit = |p: Point| p.map(|v| v / dot(p, p).sqrt());
    let cross = |a: Point, b: Point| [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ];
    let plane = unit(cross(sub(ring[b], ring[a]), sub(ring[c], ring[a])));
    let edges = ring.iter().copied().zip(ring.iter().copied().cycle().skip(1)).collect::<Vec<_>>();
    let edge_normals = edges.iter().map(|&(a, b)| cross(unit(sub(b, a)), plane)).collect::<Vec<_>>();
    let precision = ring.iter().flatten().copied().map(f64::abs).fold(1., f64::max)
        * 8. * f64::from(f32::EPSILON);
    let mut distances = edges.iter().map(|&(a, b)| {
        let edge = sub(b, a);
        let extent = dot(edge, edge).sqrt();
        let direction = unit(edge);
        // Recovered portals often share only part of a side. Leave the whole
        // side on its stored line so the regular cut cannot straddle its neighbor.
        let shared = neighboring_edges.iter().any(|&[c, d]| {
            let relative = [sub(c, a), sub(d, a)];
            if relative.iter().any(|&p| {
                let radial = cross(p, direction);
                dot(radial, radial) > precision.powi(2)
            }) { return false; }
            let [c, d] = relative.map(|p| dot(p, direction));
            extent.min(c.max(d)) - 0_f64.max(c.min(d)) > precision
        });
        if shared { 0. } else { padding }
    }).collect::<Vec<_>>();
    // Treat adjoining collinear segments as a single support line.
    let len = ring.len();
    for i in 0..len {
        if distances[i] != 0. { continue; }
        for step in [1, len - 1] {
            let mut next = (i + step) % len;
            while next != i && dot(edge_normals[i], edge_normals[next]) > 1. - 1e-8 {
                distances[next] = 0.;
                next = (next + step) % len;
            }
        }
    }
    let mut points = Vec::with_capacity(ring.len());
    for (i, &point) in ring.iter().enumerate() {
        let last = (i + len - 1) % len;
        let [previous, next] = [edge_normals[last], edge_normals[i]];
        let [before, after] = [distances[last], distances[i]];
        // Intersect the shifted lines within the original portal plane.
        let cosine = dot(previous, next).clamp(-1., 1.);
        if cosine <= -1. + 1e-8 {
            return invalid("The stock portal has a collapsed corner");
        }
        let offset = if before == after {
            std::array::from_fn(|axis| before * (previous[axis] + next[axis]) / (1. + cosine))
        } else {
            let determinant = 1. - cosine * cosine;
            if determinant <= 1e-8 {
                return invalid("The stock portal has unequal overlap along a straight boundary");
            }
            let x = (before - cosine * after) / determinant;
            let y = (after - cosine * before) / determinant;
            std::array::from_fn(|axis| x * previous[axis] + y * next[axis])
        };
        if dot(offset, offset) > 0.25 * 0.25 {
            return invalid("The stock portal needs a more precise cut to avoid crossing its neighbors");
        }
        points.push(std::array::from_fn(|axis| point[axis] + offset[axis]));
    }
    let triangles = exact_outline_triangles(&points)?;
    Ok(SourcePortal { points, triangles })
}

/// A portal follows the actual closed air volume, not a rectangle guessed from
/// world bounds. Parallel road/ridge spaces can overlap and need one full cut.
#[derive(Debug)]
pub(crate) struct SourcePortal {
    pub points: Vec<Point>,
    pub triangles: Vec<[usize; 3]>,
}
fn native_contours(polygons: Vec<Vec<manifold_rust::linalg::Vec2>>, world_scale:f64)->Result<Vec<Vec<manifold_rust::linalg::Vec2>>> {
    // Slice triangulation leaves redundant near-collinear vertices. Remove
    // only detail below the source's f32 coordinate precision; retain real
    // corners and holes instead of moving a creator's visibility plane.
    let count=polygons.len();
    let cleaned=manifold_rust::cross_section::CrossSection::new(polygons).simplify(world_scale.max(1.)*f64::from(f32::EPSILON)).to_polygons();
    if cleaned.len()!=count || cleaned.iter().any(|ring|ring.len()<3) { return invalid("Native visibility precision would remove an opening or obstruction; move the cut away from this feature"); }
    Ok(cleaned)
}
pub(crate) fn clipped_portal(space:&manifold_rust::manifold::Manifold, center:Point, direction:Point, probe_height:f64)->Result<SourcePortal>{
    if !probe_height.is_finite() || probe_height <= 0. {
        return invalid("Invalid native visibility probe");
    }
    portal_section(space, center, direction, Some(probe_height))
}

pub(crate) fn complete_portal_section(
    space: &manifold_rust::manifold::Manifold,
    center: Point,
    direction: Point,
) -> Result<SourcePortal> {
    portal_section(space, center, direction, None)
}

fn portal_section(
    space: &manifold_rust::manifold::Manifold,
    center: Point,
    direction: Point,
    route_probe: Option<f64>,
) -> Result<SourcePortal> {
    let length=direction[0].hypot(direction[1]);
    if !length.is_finite()||length<0.5||center.iter().any(|v|!v.is_finite()) {return invalid("Invalid native visibility section");}
    let forward = [direction[0] / length, direction[1] / length, 0.];
    let axes = [[0., 0., 1.], [-forward[1], forward[0], 0.], [-forward[0], -forward[1], 0.]];
    portal_section_on_plane(space, center, axes, route_probe.map(|height| [height, 0.]).as_slice())
}

/// Reclip one reviewed stock portal to the current closed air volume. Its
/// plane and interior witness come from the original native outline.
pub(crate) fn reclip_stock_portal(
    space: &manifold_rust::manifold::Manifold,
    ring: &[Point],
    adjacent: &[Vec<Point>],
    plane_offset: f64,
) -> Result<SourcePortal> {
    if !(-0.05..=0.05).contains(&plane_offset) { return invalid("Stock portal offset exceeds the reviewed cut allowance"); }
    let triangles = exact_outline_triangles(ring)?;
    let mean: Point = std::array::from_fn(|axis| ring.iter().map(|p| p[axis]).sum::<f64>() / ring.len() as f64);
    let delta = |a: usize, b: usize| std::array::from_fn(|axis| ring[a][axis] - ring[b][axis]);
    let [a, b, c] = triangles[0];
    let u = delta(b, a);
    let v = delta(c, a);
    let cross = |a: Point, b: Point| [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
    let norm = |p: Point| {
        let magnitude = p.iter().map(|v| v*v).sum::<f64>().sqrt();
        p.map(|v| v/magnitude)
    };
    let normal = norm(cross(u, v));
    let u = norm(u);
    let v = cross(normal, u);
    let dot = |a: Point, b: Point| a.into_iter().zip(b).map(|(x,y)| x*y).sum::<f64>();
    let relative = |point: Point| std::array::from_fn(|axis| point[axis] - mean[axis]);
    let mut witnesses = vec![[0., 0.]];
    for ring in adjacent {
        if ring.iter().any(|&point| dot(relative(point), normal).abs() > 0.001) {
            return invalid("Reviewed native cuts do not share a single plane");
        }
        let center = relative(std::array::from_fn(|axis| ring.iter().map(|p| p[axis]).sum::<f64>() / ring.len() as f64));
        witnesses.push([dot(center, u), dot(center, v)]);
    }
    let slice = std::array::from_fn(|axis| mean[axis] + normal[axis] * plane_offset);
    portal_section_on_plane(space, slice, [u, v, normal], &witnesses)
}

fn portal_section_on_plane(
    space: &manifold_rust::manifold::Manifold,
    center: Point,
    [u, v, normal]: [Point; 3],
    witnesses: &[[f64; 2]],
) -> Result<SourcePortal> {
    use manifold_rust::linalg::{Mat3x4, Vec2, Vec3};
    let transform = Mat3x4::from_cols(
        Vec3::new(u[0], v[0], normal[0]),
        Vec3::new(u[1], v[1], normal[1]),
        Vec3::new(u[2], v[2], normal[2]),
        Vec3::new(0., 0., 0.),
    );
    let local = space.translate(Vec3::new(-center[0],-center[1],-center[2])).transform(&transform);
    let polygons=local.slice(0.).to_polygons();
    if polygons.len()>256||polygons.iter().map(Vec::len).sum::<usize>()>4096 {return invalid("Native visibility section exceeds its bounded source complexity");}
    let area=|p:&Vec<Vec2>|p.iter().zip(p.iter().cycle().skip(1)).map(|(a,b)|a.x*b.y-b.x*a.y).sum::<f64>()*0.5;
    let contains=|p:&Vec<Vec2>,point:Vec2|{let mut inside=false;for(a,b)in p.iter().zip(p.iter().cycle().skip(1)){if (a.y>point.y)!=(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x{inside=!inside;}}inside};
    let selected = if !witnesses.is_empty() {
    let probes = witnesses.iter().map(|&[x,y]| Vec2::new(x,y)).collect::<Vec<_>>();
    let outer=polygons.iter().filter(|p|area(p)>0.&&probes.iter().all(|&probe|contains(p,probe))).min_by(|a,b|area(a).total_cmp(&area(b))).ok_or_else(||crate::SparkError::Invalid("Visibility cut has no common closed air section at the reviewed witnesses".into()))?;
    let mut selected=vec![outer.clone()];
    for hole in polygons.iter().filter(|p|area(p)<0.&&p.first().is_some_and(|point|contains(outer,*point))){if probes.iter().any(|&probe|contains(hole,probe)){return invalid("Visibility cut lies inside a structural obstruction");}selected.push(hole.clone());}
    selected
    } else {
        if polygons.is_empty() { return invalid("Outdoor sky split crosses no closed air section"); }
        polygons
    };
    let world_point = |p: &Vec2| std::array::from_fn::<_,3,_>(|axis| center[axis]+u[axis]*p.x+v[axis]*p.y);
    let world_scale=selected.iter().flatten().flat_map(world_point).map(f64::abs).fold(1.,f64::max);
    let selected=native_contours(selected,world_scale)?;
    let points:Vec<Point>=selected.iter().flatten().map(world_point).collect();
    if points.iter().flatten().any(|v|!v.is_finite()||v.abs()>2048.){return invalid("Native portal leaves the supported world bounds");}
    let triangles=manifold_rust::polygon::triangulate(&selected,1e-8,false).into_iter().map(|t|[t.x as usize,t.y as usize,t.z as usize]).collect::<Vec<_>>();
    if triangles.is_empty()||triangles.iter().flatten().any(|&i|i>=points.len()){return invalid("Closed native visibility section could not be triangulated");}
    Ok(SourcePortal{points,triangles})
}

#[cfg(test)]
mod tests {
    #[test]
    fn portal_padding_leaves_a_partially_shared_edge_on_its_original_line() {
        let outline = [[3., 0., 0.], [3., 2., 0.], [3., 2., 2.], [3., 0., 2.]];
        let neighbors = [[[3., 0.4, 0.], [3., 1.8, 0.]]];
        let portal = super::padded_stock_portal(&outline, &neighbors, 0.012).unwrap();
        assert_eq!(portal.points[0], [3., -0.012, 0.]);
        assert_eq!(portal.points[1], [3., 2.012, 0.]);
        assert_eq!(portal.points[2], [3., 2.012, 2.012]);
        assert_eq!(portal.points[3], [3., -0.012, 2.012]);
    }

    #[test]
    fn portal_padding_moves_each_edge_without_stretching_a_long_cut() {
        let outline = [[3., 0., 0.], [3., 200., 0.], [3., 200., 0.5], [3., 0., 0.5]];
        let portal = super::padded_stock_portal(&outline, &[], 0.012).unwrap();
        let expected = [[3., -0.012, -0.012], [3., 200.012, -0.012], [3., 200.012, 0.512], [3., -0.012, 0.512]];
        for (actual, expected) in portal.points.iter().zip(expected) {
            assert!(actual.iter().zip(expected).all(|(a, b)| (a - b).abs() < 1e-9));
        }
    }

    #[test]
    fn native_portal_fan_keeps_trapezoidal_edges_and_rejects_twists() {
        let gate = [[4.,0.,0.], [4.,0.2,1.], [4.,1.1,1.], [4.,1.3,0.]];
        assert_eq!(super::exact_outline_triangles(&gate).unwrap(), vec![[0,1,2], [0,2,3]]);
        let mut twisted = gate;
        twisted[2][0] += 0.1;
        assert!(super::exact_outline_triangles(&twisted).is_err());
        assert!(super::exact_outline_triangles(&[gate[0], gate[2], gate[1], gate[3]]).is_err());
    }

    use super::*;
    fn tunnel(segment: usize, start: f64, end: f64) -> VisibilityZone {
        VisibilityZone::Tunnel {
            id: uuid::Uuid::new_v4().to_string(),
            name: "Tunnel visibility".into(),
            segment,
            start,
            end,
        }
    }
    #[test]
    fn native_arch_contour_keeps_all_real_corners_without_sub_float_slice_vertices() {
        use manifold_rust::linalg::Vec2;
        // Actual native portal Y/Z outline. All nine true arch corners stay;
        // the extra fourteen vertices are slicing/float interpolation noise.
        let points=[[43.96125793,-18.03289795],[43.95098495,-18.07504272],[43.95098495,-18.15253067],[43.95098495,-20.98648453],[43.95098495,-21.07504272],[47.25692749,-21.07504272],[47.59071732,-21.07504272],[47.59071732,-21.0418911],[47.59071732,-21.00536919],[47.59071732,-18.2176609],[47.59071732,-18.07504272],[47.57353592,-18.00456619],[47.34690094,-17.07504272],[47.34563828,-17.07365036],[47.02045441,-16.7162838],[46.68078613,-16.34299278],[46.16997528,-16.19257355],[45.77085114,-16.07504272],[45.18622208,-16.24720001],[44.86091995,-16.34299278],[44.39152527,-16.85884666],[44.19544983,-17.07432747],[44.19480133,-17.07504272]];
        let mut ring:Vec<_>=points.into_iter().map(|p|Vec2::new(p[0],p[1])).collect();
        let area=ring.iter().zip(ring.iter().cycle().skip(1)).map(|(a,b)|a.x*b.y-a.y*b.x).sum::<f64>();if area<0.{ring.reverse();}
        let cleaned=native_contours(vec![ring],120.).unwrap();assert_eq!(cleaned.len(),1);assert_eq!(cleaned[0].len(),9);
        for p in [points[1],points[4],points[6],points[10],points[12],points[15],points[17],points[19],points[22]] {
            assert!(cleaned[0].iter().any(|v|(v.x-p[0]).hypot(v.y-p[1])<2e-5),"True arch corner must survive native precision cleanup");
        }
        let outer=vec![Vec2::new(0.,0.),Vec2::new(4.,0.),Vec2::new(4.,4.),Vec2::new(0.,4.)];
        let hole=vec![Vec2::new(1.,1.),Vec2::new(1.,1.+1e-8),Vec2::new(1.+1e-8,1.+1e-8),Vec2::new(1.+1e-8,1.)];
        assert!(native_contours(vec![outer,hole],120.).is_err(),"Never silently drop a sub-resolution obstruction");
    }

    #[test]
    fn authored_cuts_follow_slopes_and_span_the_tunnel_without_collision_geometry() {
        let points = [[0., 0., 0.], [10., 0., 2.]];
        let centers = authored_centers(&[tunnel(0, 0.25, 0.75)], &points, 0)
            .unwrap()
            .unwrap();
        assert_eq!(centers, [[2.5, 0., 0.5], [7.5, 0., 1.5]]);
        assert_eq!(
            portal_quad(centers[0], [10., 0., 2.], 2., 1.6).unwrap(),
            [
                [2.5, -1., 0.5],
                [2.5, 1., 0.5],
                [2.5, 1., 2.1],
                [2.5, -1., 2.1]
            ]
        );
    }
    #[test]
    fn editor_bounds_never_generate_portal_cuts() {
        let zone = VisibilityZone::EditorBounds {
            id: uuid::Uuid::new_v4().to_string(),
            name: "Plan only".into(),
            min: [0.; 3],
            max: [5.; 3],
        };
        assert!(authored_centers(&[zone], &[[0.; 3], [10., 0., 0.]], 0)
            .unwrap()
            .is_none());
    }
    #[test]
    fn intersecting_and_duplicate_cuts_are_rejected_but_shared_edges_are_allowed() {
        let a=portal_quad([3.,0.,0.],[1.,0.,0.],2.,2.).unwrap();
        let b=portal_quad([3.,0.,0.],[0.,1.,0.],2.,2.).unwrap();
        assert!(portals_intersect(&a,&b));assert!(portals_intersect(&a,&a));
        let adjacent=portal_quad([3.,2.,0.],[1.,0.,0.],2.,2.).unwrap();
        assert!(!portals_intersect(&a,&adjacent));
        let separate=portal_quad([4.,0.,0.],[1.,0.,0.],2.,2.).unwrap();
        assert!(!portals_intersect(&a,&separate));
    }
    #[test]
    fn rejects_removed_segments_duplicates_degenerate_nonfinite_and_oversized_zones() {
        let points = [[0.; 3], [10., 0., 0.]];
        for zones in [
            vec![tunnel(1, 0.2, 0.8)],
            vec![tunnel(0, 0.2, 0.8), tunnel(0, 0.3, 0.7)],
            vec![tunnel(0, 0.4, 0.41)],
            vec![tunnel(0, f64::NAN, 0.8)],
            vec![tunnel(0, 0., 1.)],
        ] {
            assert!(validate(&zones, &points).is_err());
        }
        assert!(validate(
            &(0..33).map(|_| tunnel(0, 0.2, 0.8)).collect::<Vec<_>>(),
            &points
        )
        .is_err());
    }
}

#[cfg(test)] mod native_section_tests {
    use super::*;use manifold_rust::{manifold::Manifold,linalg::Vec3};
    fn area(surface:&SourcePortal)->f64 {surface.triangles.iter().map(|ids|{let [a,b,c]=ids.map(|i|surface.points[i]);((b[1]-a[1])*(c[2]-a[2])-(b[2]-a[2])*(c[1]-a[1])).abs()*0.5}).sum()}
    #[test]
    fn retained_tunnel_keeps_native_cut_and_rejects_a_notched_outline() {
        let mut ring = vec![
            [10., 20., 0.], [10., 20., 2.], [10., 21., 2.], [10., 22., 2.],
            [10., 22., 0.], [10., 21., 0.],
        ];
        let quad = retained_tunnel_quad(&ring).unwrap();
        assert!(quad.iter().all(|p| (p[0] - 10.).abs() < 1e-9));
        assert!(quad.iter().any(|p| p[1] < 20.) && quad.iter().any(|p| p[1] > 22.));
        assert!(quad.iter().any(|p| p[2] < 0.) && quad.iter().any(|p| p[2] > 2.));
        ring[2][2] = 1.;
        assert!(retained_tunnel_quad(&ring).is_err());
    }

    #[test]
    fn adjacent_stock_portals_reclip_on_their_common_horizontal_plane() {
        let room = Manifold::cube(Vec3::new(12., 8., 6.), false);
        let portal = vec![[1.,1.,3.], [4.,1.,3.], [4.,4.,3.], [1.,4.,3.]];
        let adjacent = vec![[4.,1.,3.], [7.,1.,3.], [7.,4.,3.], [4.,4.,3.]];
        let cut = reclip_stock_portal(&room, &portal, &[adjacent.clone()], 0.025).unwrap();
        assert!(cut.points.iter().all(|p| (p[2] - 3.025).abs() < 1e-8));
        assert!(cut.points.iter().any(|p| (p[0] - 12.).abs() < 1e-8));
        assert!(cut.points.iter().any(|p| (p[1] - 8.).abs() < 1e-8));

        let disconnected = room.union(&Manifold::cube(Vec3::new(8., 8., 6.), false)
            .translate(Vec3::new(20., 0., 0.)));
        let other = adjacent.iter().map(|p| [p[0] + 20., p[1], p[2]]).collect::<Vec<_>>();
        assert!(reclip_stock_portal(&disconnected, &portal, &[other], 0.).is_err());
    }

    #[test] fn shared_road_ridge_portal_reaches_the_complete_closed_boundary(){
        let road=Manifold::cube(Vec3::new(12.,6.,10.),false).translate(Vec3::new(0.,-3.,0.));
        let ridge=Manifold::cube(Vec3::new(12.,4.,8.),false).translate(Vec3::new(0.,-5.,0.));
        let joined=road.union(&ridge);let cut=clipped_portal(&joined,[6.,0.,0.],[1.,0.,0.],0.8).unwrap();
        assert!(cut.points.iter().all(|p|(p[0]-6.).abs()<1e-8));assert!((area(&cut)-76.).abs()<1e-7);
        assert!(cut.points.iter().any(|p|(p[1]+5.).abs()<1e-8));assert!(cut.points.iter().any(|p|(p[2]-8.).abs()<1e-8));
    }
    #[test]
    fn complete_outdoor_cut_closes_both_disconnected_air_openings() {
        let road = Manifold::cube(Vec3::new(12., 6., 10.), false).translate(Vec3::new(0., -3., 0.));
        let cave = Manifold::cube(Vec3::new(12., 2., 2.), false).translate(Vec3::new(0., 10., 0.));
        let cut = complete_portal_section(&road.union(&cave), [6., 0., 0.], [1., 0., 0.]).unwrap();
        assert!((area(&cut) - 64.).abs() < 1e-7);
        assert!(cut.points.iter().all(|point| (point[0] - 6.).abs() < 1e-8));
        assert!(cut.points.iter().any(|point| point[1] > 9.));
    }

    #[test] fn independent_cave_cut_does_not_include_an_unrelated_outdoor_region(){
        let road=Manifold::cube(Vec3::new(12.,6.,10.),false).translate(Vec3::new(0.,-3.,0.));
        let cave=Manifold::cube(Vec3::new(12.,2.,2.),false).translate(Vec3::new(0.,10.,0.));
        let joined=road.union(&cave);let cut=clipped_portal(&joined,[6.,11.,0.],[1.,0.,0.],0.8).unwrap();
        assert!((area(&cut)-4.).abs()<1e-7);assert!(cut.points.iter().all(|p|p[1]>=10.-1e-8&&p[1]<=12.+1e-8));
        assert!(clipped_portal(&joined,[6.,7.,0.],[1.,0.,0.],0.8).is_err());
    }
}
