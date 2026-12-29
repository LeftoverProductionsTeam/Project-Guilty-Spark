//! Conservative route checks against real source/compiled triangles. This is
//! geometry validation, not a replacement for Halo's biped physics or walking.
use crate::{bsp_assembly::BspAssembly, invalid, maps::MeshData, Result, SparkError};
type V = [f64; 3];
type Tri = [V; 3];
fn sub(a: V, b: V) -> V {
    std::array::from_fn(|i| a[i] - b[i])
}
fn add(a: V, b: V) -> V {
    std::array::from_fn(|i| a[i] + b[i])
}
fn mul(a: V, s: f64) -> V {
    a.map(|v| v * s)
}
fn dot(a: V, b: V) -> f64 {
    a.iter().zip(b).map(|(a, b)| a * b).sum()
}
fn cross(a: V, b: V) -> V {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub(crate) struct TriangleBounds {
    low: V,
    high: V,
    children: Option<Box<(TriangleBounds, TriangleBounds)>>,
    ids: Vec<usize>,
}
impl TriangleBounds {
    pub(crate) fn build(triangles: &[Tri], mut ids: Vec<usize>) -> Self {
        let mut low = [f64::INFINITY; 3];
        let mut high = [f64::NEG_INFINITY; 3];
        for id in &ids {
            for p in triangles[*id] {
                for k in 0..3 {
                    low[k] = low[k].min(p[k]);
                    high[k] = high[k].max(p[k]);
                }
            }
        }
        let mut node = Self {
            low,
            high,
            children: None,
            ids: vec![],
        };
        if ids.len() <= 24 {
            node.ids = ids;
            return node;
        }
        let axis = (0..3)
            .max_by(|a, b| (high[*a] - low[*a]).total_cmp(&(high[*b] - low[*b])))
            .unwrap();
        ids.sort_unstable_by(|a, b| {
            let center = |id: usize| triangles[id].iter().map(|p| p[axis]).sum::<f64>();
            center(*a).total_cmp(&center(*b)).then_with(|| a.cmp(b))
        });
        let right = ids.split_off(ids.len() / 2);
        node.children = Some(Box::new((
            Self::build(triangles, ids),
            Self::build(triangles, right),
        )));
        node
    }
    pub(crate) fn query(&self, low: V, high: V, out: &mut Vec<usize>) {
        if (0..3).any(|k| self.high[k] < low[k] || self.low[k] > high[k]) {
            return;
        }
        if let Some(children) = &self.children {
            children.0.query(low, high, out);
            children.1.query(low, high, out);
        } else {
            out.extend(&self.ids);
        }
    }
}
struct Index {
    triangles: Vec<Tri>,
    planes: Vec<(V, f64)>,
    root: TriangleBounds,
}
fn route_triangles<'a>(mesh: &'a MeshData, indices: &'a [u32]) -> Result<impl Iterator<Item = Tri> + 'a> {
    if mesh.positions.len() % 3 != 0
        || indices.len() % 3 != 0
        || indices.len() > 1_800_000
        || indices.iter().any(|id| *id as usize >= mesh.positions.len() / 3)
    {
        return invalid("Compiled route geometry is malformed or exceeds its clearance budget");
    }
    if indices.is_empty() {
        return invalid("No collision triangles are available for this connection");
    }
    Ok(indices.chunks_exact(3).map(|triangle| {
        std::array::from_fn(|corner| {
            let start = triangle[corner] as usize * 3;
            std::array::from_fn(|axis| f64::from(mesh.positions[start + axis]))
        })
    }))
}

/// Tool may split faces or change their diagonals. Compare surfaces in both
/// directions so a missing panel and an added invisible blocker both fail.
pub(crate) fn verify_scenery_collision(authored:&MeshData, compiled:&MeshData)->Result<(usize,f64)> {
    verify_scenery_impacts(authored,compiled,None)
}

pub(crate) fn verify_scenery_impacts(authored:&MeshData, compiled:&MeshData,
    impacts:Option<(&[Option<u16>],&[u16])>)->Result<(usize,f64)> {
    if let Some((wanted,actual))=impacts {
        if wanted.len()!=authored.indices.len()/3 || actual.len()!=compiled.indices.len()/3 {
            return invalid("Collision material counts differ from the scenery triangles. Review the model and rebuild.");
        }
    }
    const TOLERANCE:f64=0.002;
    let original=Index::new(authored,&authored.indices)?;
    let built=Index::new(compiled,&compiled.indices)?;
    let mut candidates=Vec::new();
    let mut count=0;
    let mut worst=0.0_f64;
    for (source,target,problem) in [
        (&original,&built,"missing authored collision"),
        (&built,&original,"unexpected compiled collision"),
    ] {
        for (face,&[a,b,c]) in source.triangles.iter().enumerate() {
            let (normal,length_squared)=source.planes[face];
            if length_squared<=0.0 {return invalid(format!("Degenerate collision face {face}"));}
            for p in [a,b,c,mul(add(a,b),0.5),mul(add(b,c),0.5),mul(add(c,a),0.5),
                      mul(add(add(a,b),c),1.0/3.0)] {
                candidates.clear();
                target.root.query(sub(p,[TOLERANCE;3]),add(p,[TOLERANCE;3]),&mut candidates);
                let mut best=f64::INFINITY;
                let mut wrong_material=false;
                for &id in &candidates {
                    let (other,squared)=target.planes[id];
                    // Corners must match the same plane, not a perpendicular neighbor.
                    if squared<=0.0 || dot(normal,other).powi(2)<0.99*length_squared*squared {continue;}
                    let delta=sub(closest(p,target.triangles[id]),p);
                    let distance=dot(delta,delta);
                    if let Some((wanted,actual))=impacts {
                        let (a,b)=if std::ptr::eq(source,&original){(face,id)}else{(id,face)};
                        if wanted[a].is_some_and(|expected|expected!=actual[b]){
                            wrong_material|=distance<=TOLERANCE*TOLERANCE;
                            continue;
                        }
                    }
                    best=best.min(distance);
                    if best==0.0 {break;}
                }
                if best>TOLERANCE*TOLERANCE {
                    if wrong_material{return invalid(format!("Scenery collision near {p:?} has the wrong impact material. Check the material assignments in Details and rebuild."));}
                    return invalid(format!("Scenery has {problem} near {p:?} on face {face}. Check the collision mesh for gaps or overlapping surfaces."));
                }
                count+=1;
                worst=worst.max(best.sqrt());
            }
        }
    }
    Ok((count,worst))
}

#[test]
fn scenery_collision_allows_new_diagonals_but_rejects_same_bounds_with_missing_or_added_faces(){
    let mesh=|indices:Vec<u32>|MeshData{
        positions:vec![0.,0.,0.,1.,0.,0.,1.,1.,0.,0.,1.,0.],indices,..Default::default()
    };
    let original=mesh(vec![0,1,2,0,2,3]);
    let flipped=mesh(vec![0,1,3,1,2,3]);
    let half=mesh(vec![0,1,2]);
    let wanted=[Some(9),Some(6)];
    assert!(verify_scenery_impacts(&original,&original,Some((&wanted,&[9,6]))).is_ok());
    assert!(verify_scenery_impacts(&original,&original,Some((&wanted,&[6,9]))).is_err());
    assert!(verify_scenery_impacts(&original,&original,Some((&[None,Some(6)],&[4,6]))).is_ok());
    assert!(verify_scenery_impacts(&original,&original,Some((&wanted,&[9]))).is_err());
    assert_eq!(verify_scenery_collision(&original,&flipped).unwrap().0,28);
    assert!(verify_scenery_collision(&original,&half).is_err());
    assert!(verify_scenery_collision(&half,&original).is_err());
}

impl Index {
    fn new(mesh: &MeshData, indices: &[u32]) -> Result<Self> {
        // Only faces in the selected native part participate in route queries.
        let triangles = route_triangles(mesh, indices)?
            .enumerate()
            .map(|(triangle, points)| {
                if let Some(point) = points.iter().find(|point| {
                    point.iter().any(|v| !v.is_finite() || v.abs() > 4096.)
                }) {
                    return invalid(format!("Route triangle {triangle} has a vertex outside supported geometry bounds: {point:?}"));
                }
                Ok(points)
            })
            .collect::<Result<Vec<_>>>()?;
        Ok(Self::from_triangles(triangles))
    }

    fn from_triangles(triangles: Vec<Tri>) -> Self {
        let root = TriangleBounds::build(&triangles, (0..triangles.len()).collect());
        let planes = triangles.iter().map(|p| { let n = cross(sub(p[1],p[0]),sub(p[2],p[0])); (n,dot(n,n)) }).collect();
        Self { triangles, planes, root }
    }
    fn floor(&self, at: V, scratch: &mut Vec<usize>) -> Option<f64> {
        self.floor_in_range(at,scratch,2.,0.12)
    }
    fn floor_in_range(&self,at:V,scratch:&mut Vec<usize>,drop:f64,rise:f64)->Option<f64>{
        scratch.clear();
        self.root.query(
            [at[0] - 1e-5, at[1] - 1e-5, at[2] - drop],
            [at[0] + 1e-5, at[1] + 1e-5, at[2] + rise],
            scratch,
        );
        let mut best: Option<f64> = None;
        for id in scratch.iter() {
            let p = self.triangles[*id];
            let n = cross(sub(p[1], p[0]), sub(p[2], p[0]));
            let length = dot(n, n).sqrt();
            if length < 1e-12 || n[2] / length < 0.65 {
                continue;
            }
            let z = p[0][2] - (n[0] * (at[0] - p[0][0]) + n[1] * (at[1] - p[0][1])) / n[2];
            if z > at[2] + rise || z < at[2] - drop {
                continue;
            }
            let test = [at[0], at[1], z];
            if dot(sub(closest(test, p), test), sub(closest(test, p), test)) < 1e-10 {
                best = Some(best.map_or(z, |v| v.max(z)));
            }
        }
        best
    }
    fn biped_step_blocker(&self, start: V, end: V, scratch: &mut Vec<usize>) -> Option<Tri> {
        for height in [0.20, 0.36, 0.52] {
            let raised = start[2].max(end[2]) + height;
            let from = [start[0], start[1], start[2] + height];
            let high_from = [start[0], start[1], raised];
            let high_to = [end[0], end[1], raised];
            let to = [end[0], end[1], end[2] + height];
            let sweeps = [
                (from, high_from, from[2] < raised - 1e-10),
                (high_from, high_to, true),
                (high_to, to, to[2] < raised - 1e-10),
            ];
            for (a, b, _) in sweeps.into_iter().filter(|sweep| sweep.2) {
                if let Some(blocker) = self.blocking_triangle(a, b, 0.18, scratch) {
                    return Some(blocker);
                }
            }
        }
        None
    }
    fn nearby_surface(&self,at:V,range:f64)->Option<f64>{
        let mut ids=vec![];self.root.query([at[0]-1e-5,at[1]-1e-5,at[2]-range],[at[0]+1e-5,at[1]+1e-5,at[2]+range],&mut ids);
        let mut best:Option<f64>=None;
        for id in ids{let triangle=self.triangles[id];let(normal,square)=self.planes[id];if square<1e-20||normal[2].abs()<1e-12{continue;}
            let z=triangle[0][2]-(normal[0]*(at[0]-triangle[0][0])+normal[1]*(at[1]-triangle[0][1]))/normal[2];
            if !z.is_finite()||(z-at[2]).abs()>range{continue;}let point=[at[0],at[1],z];let delta=sub(closest(point,triangle),point);
            if dot(delta,delta)<1e-10&&best.is_none_or(|old|(z-at[2]).abs()<(old-at[2]).abs()){best=Some(z);}
        }best
    }
    fn floor_diagnostic(&self,at:V)->String {
        let mut ids=vec![];self.root.query([at[0]-0.3,at[1]-0.3,at[2]-4.],[at[0]+0.3,at[1]+0.3,at[2]+4.],&mut ids);
        let mut near=ids.into_iter().map(|id|{let p=self.triangles[id];let d=sub(closest(at,p),at);(dot(d,d),id)}).collect::<Vec<_>>();
        near.sort_by(|a,b|a.0.total_cmp(&b.0));
        let rows=near.into_iter().take(3).map(|(distance,id)|{let p=self.triangles[id];let (n,square)=self.planes[id];serde_json::json!({"distance":distance.sqrt(),"up":n[2]/square.sqrt().max(1e-30),"points":p})}).collect::<Vec<_>>();
        format!("{} nearby triangles; closest {}",rows.len(),serde_json::to_string(&rows).unwrap_or_default())
    }
    fn clear_segment(&self,a:V,b:V,radius:f64,scratch:&mut Vec<usize>)->bool {self.blocking_triangle(a,b,radius,scratch).is_none()}
    fn blocking_triangle(&self, a: V, b: V, radius: f64, scratch: &mut Vec<usize>) -> Option<Tri> {
        scratch.clear();
        self.root.query(
            std::array::from_fn(|k| a[k].min(b[k]) - radius),
            std::array::from_fn(|k| a[k].max(b[k]) + radius),
            scratch,
        );
        scratch.iter().find_map(|id| {
            let (n, length_squared) = self.planes[*id];
            let da = dot(n, sub(a, self.triangles[*id][0]));
            let db = dot(n, sub(b, self.triangles[*id][0]));
            // Plane distance is a conservative lower bound. Most floor/wall
            // candidates can avoid the exact segment/triangle region tests.
            if length_squared > 1e-20 && da * db > 0.
                && (da * da).min(db * db) >= (radius - 0.002).powi(2) * length_squared { return None; }
            (segment_triangle_distance(a, b, self.triangles[*id]) < (radius - 0.002).powi(2)).then_some(self.triangles[*id])
        })
    }
}
fn segment_distance(a: V, b: V, c: V, d: V) -> f64 {
    let u = sub(b, a); let v = sub(d, c); let r = sub(a, c);
    let aa = dot(u, u); let ee = dot(v, v); let ff = dot(v, r);
    let (s, t) = if aa <= 1e-20 && ee <= 1e-20 { (0., 0.) }
    else if aa <= 1e-20 { (0., (ff / ee).clamp(0., 1.)) }
    else {
        let cc = dot(u, r);
        if ee <= 1e-20 { ((-cc / aa).clamp(0., 1.), 0.) }
        else {
            let bb = dot(u, v); let denominator = aa * ee - bb * bb;
            let mut s = if denominator > 1e-20 { ((bb * ff - cc * ee) / denominator).clamp(0., 1.) } else { 0. };
            let mut t = (bb * s + ff) / ee;
            if t < 0. { t = 0.; s = (-cc / aa).clamp(0., 1.); }
            else if t > 1. { t = 1.; s = ((bb - cc) / aa).clamp(0., 1.); }
            (s, t)
        }
    };
    let delta = sub(add(a, mul(u, s)), add(c, mul(v, t)));
    dot(delta, delta)
}
fn triangle_crossing(a: V, direction: V, triangle: Tri, normal: V) -> Option<f64> {
    let denominator = dot(normal, direction);
    if denominator.abs() <= 1e-20 { return None; }
    let t = dot(normal, sub(triangle[0], a)) / denominator;
    if !(0. ..=1.).contains(&t) { return None; }
    let point = add(a, mul(direction, t));
    let delta = sub(point, closest(point, triangle));
    (dot(delta, delta) < 1e-16).then_some(t)
}
fn segment_triangle_distance(a: V, b: V, triangle: Tri) -> f64 {
    let normal = cross(sub(triangle[1], triangle[0]), sub(triangle[2], triangle[0]));
    if triangle_crossing(a, sub(b, a), triangle, normal).is_some() { return 0.; }
    let distance = |p| { let delta = sub(p, closest(p, triangle)); dot(delta, delta) };
    (0..3).map(|k| segment_distance(a, b, triangle[k], triangle[(k + 1) % 3]))
        .fold(distance(a).min(distance(b)), f64::min)
}
// Closest-point region tests include edges and vertices, so a thin obstacle at
// a triangle seam cannot disappear from a plane-only clearance test.
fn closest(p: V, t: Tri) -> V {
    let [a, b, c] = t;
    let ab = sub(b, a);
    let ac = sub(c, a);
    let ap = sub(p, a);
    let d1 = dot(ab, ap);
    let d2 = dot(ac, ap);
    if d1 <= 0. && d2 <= 0. {
        return a;
    }
    let bp = sub(p, b);
    let d3 = dot(ab, bp);
    let d4 = dot(ac, bp);
    if d3 >= 0. && d4 <= d3 {
        return b;
    }
    let vc = d1 * d4 - d3 * d2;
    if vc <= 0. && d1 >= 0. && d3 <= 0. {
        return add(a, mul(ab, d1 / (d1 - d3)));
    }
    let cp = sub(p, c);
    let d5 = dot(ab, cp);
    let d6 = dot(ac, cp);
    if d6 >= 0. && d5 <= d6 {
        return c;
    }
    let vb = d5 * d2 - d1 * d6;
    if vb <= 0. && d2 >= 0. && d6 <= 0. {
        return add(a, mul(ac, d2 / (d2 - d6)));
    }
    let va = d3 * d6 - d5 * d4;
    if va <= 0. && (d4 - d3) >= 0. && (d5 - d6) >= 0. {
        return add(b, mul(sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6))));
    }
    let denominator = va + vb + vc;
    if denominator.abs() < 1e-24 {
        return a;
    }
    add(a, add(mul(ab, vb / denominator), mul(ac, vc / denominator)))
}
pub(crate) fn clip_connector_face(polygon: &mut Vec<V>, result: &mut Vec<V>, distance: impl Fn(V) -> f64) {
    let Some(&last) = polygon.last() else { return; };
    result.clear();
    let mut previous = last;
    let mut previous_distance = distance(last);
    for &point in polygon.iter() {
        let current_distance = distance(point);
        if (previous_distance >= 0.) != (current_distance >= 0.) {
            let fraction = previous_distance / (previous_distance - current_distance);
            result.push(add(previous, mul(sub(point, previous), fraction)));
        }
        if current_distance >= 0. {
            result.push(point);
        }
        previous = point;
        previous_distance = current_distance;
    }
    std::mem::swap(polygon, result);
}

pub(crate) struct ConnectorFloor {
    vertices: Tri,
    orientation: f64,
    normal: V,
}

impl ConnectorFloor {
    pub(crate) fn new(vertices: Tri) -> Result<Self> {
        let normal = cross(sub(vertices[1], vertices[0]), sub(vertices[2], vertices[0]));
        if normal[2].abs() <= 1e-8 {
            return invalid("Tunnel bend collapses a floor face; move the floor points farther apart.");
        }
        Ok(Self { vertices, orientation: normal[2].signum(), normal })
    }

    fn edges(&self) -> impl Iterator<Item = (V, V)> + '_ {
        self.vertices.iter().copied().zip(self.vertices.iter().copied().cycle().skip(1))
    }

    fn side_distance(&self, point: V, start: V, end: V) -> f64 {
        let edge = sub(end, start);
        self.orientation * cross(edge, sub(point, start))[2] / edge[0].hypot(edge[1])
    }

    fn above_floor(&self, point: V) -> f64 {
        dot(sub(point, self.vertices[0]), self.normal) / self.normal[2]
    }

    pub(crate) fn bounds(&self, height: f64) -> (V, V) {
        let low = std::array::from_fn(|axis| self.vertices.iter().map(|v| v[axis]).fold(f64::INFINITY, f64::min));
        let high = std::array::from_fn(|axis| self.vertices.iter().map(|v| v[axis]).fold(f64::NEG_INFINITY, f64::max));
        (low, add(high, [0., 0., height]))
    }

    pub(crate) fn overlaps_box(&self, low: V, high: V, height: f64) -> bool {
        let (bottom, top) = self.bounds(height);
        (0..3).all(|axis| high[axis] >= bottom[axis] && low[axis] <= top[axis])
    }

    pub(crate) fn contains(&self, point: V, height: f64) -> bool {
        self.edges().all(|(a, b)| self.side_distance(point, a, b) >= -1e-8)
            && (-0.05..=height).contains(&self.above_floor(point))
    }
}

const NATIVE_SWITCH_UPHILL_LIMIT: f64 = 0.001;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SwitchFloorReadback {
    switch: String,
    samples: usize,
    min_rise: f64,
    pub max_rise: f64,
    max_rise_location: V,
    within_native_floor_tolerance: bool,
}

impl SwitchFloorReadback {
    pub(crate) fn require_native_contact(&self) -> Result<()> {
        if !self.within_native_floor_tolerance {
            let [x, y, z] = self.max_rise_location;
            return invalid(format!(
                "Switch {} rises {:.6} units beyond the native {:.3} limit at ({x:.3}, {y:.3}, {z:.3}). Level the destination landing across the full playable lane.",
                self.switch, self.max_rise, NATIVE_SWITCH_UPHILL_LIMIT,
            ));
        }
        Ok(())
    }
}

pub(crate) fn review_native_switch_floor(
    name: &str, shape: &crate::maps::ScenarioLogicVolumeGeometry, from: &RouteChecker, to: &RouteChecker,
) -> Result<SwitchFloorReadback> {
    const LONGITUDINAL_MARGIN: f64 = 0.02;
    const LATERAL_MARGIN: f64 = 0.22;
    if !shape.valid() || f64::from(shape.dimensions[0]) <= 2. * LONGITUDINAL_MARGIN
        || f64::from(shape.dimensions[1]) <= 2. * LATERAL_MARGIN {
        return invalid(format!("Switch {name} needs a valid native volume and a playable interior lane"));
    }
    let forward = shape.forward.map(f64::from);
    let side = cross(shape.up.map(f64::from), forward);
    let mut floor = shape.corner.map(f64::from);
    // The existing authored partition switch starts 0.2 units below its landing.
    floor[2] += 0.2;
    let mut max_rise = f64::NEG_INFINITY;
    let mut min_rise = f64::INFINITY;
    let mut max_rise_location = floor;
    for station in 0..=8 {
        for lane in 0..=16 {
            let x = LONGITUDINAL_MARGIN + (f64::from(shape.dimensions[0]) - 2. * LONGITUDINAL_MARGIN) * f64::from(station) / 8.;
            let y = LATERAL_MARGIN + (f64::from(shape.dimensions[1]) - 2. * LATERAL_MARGIN) * f64::from(lane) / 16.;
            let point = add(add(floor, mul(forward, x)), mul(side, y));
            let sample = |route: &RouteChecker| route.native_surface_z(point.map(|v| v as f32)).map(f64::from)
                .ok_or_else(|| SparkError::Invalid(format!("Switch {name} has no shared floor at {point:?}")));
            let rise = sample(to)? - sample(from)?;
            if rise > max_rise {
                max_rise = rise;
                max_rise_location = point;
            }
            min_rise = min_rise.min(rise);
        }
    }
    Ok(SwitchFloorReadback { switch: name.into(), samples: 9 * 17, min_rise, max_rise, max_rise_location,
        within_native_floor_tolerance: max_rise <= NATIVE_SWITCH_UPHILL_LIMIT })
}

pub(crate) struct RouteChecker { index: Index }
impl RouteChecker {
    pub(crate) fn new(mesh: &MeshData) -> Result<Self> { Self::for_indices(mesh, &mesh.indices) }

    pub(crate) fn for_indices(mesh: &MeshData, indices: &[u32]) -> Result<Self> {
        Ok(Self { index: Index::new(mesh, indices)? })
    }

    pub(crate) fn has_surface_near(&self, point: V, distance: f64) -> bool {
        let delta = [distance; 3];
        let mut nearby = Vec::new();
        self.index.root.query(sub(point, delta), add(point, delta), &mut nearby);
        nearby.into_iter().any(|triangle| {
            let offset = sub(closest(point, self.index.triangles[triangle]), point);
            dot(offset, offset) <= distance * distance
        })
    }

    pub(crate) fn terrain_above_start(&self, position: [f32; 3]) -> Option<f64> {
        // A 0.05-unit lift is already used by compiled placement ownership.
        // A generated walkable surface within the standing capsule height can
        // bury a previously valid spawn. Leave higher stacked terrain alone.
        let raised = add(position.map(f64::from), [0., 0., 0.05]);
        self.index.floor_in_range(raised, &mut Vec::new(), 0., 0.65)
    }

    fn part_indices(mesh: &MeshData, index: usize) -> Result<&[u32]> {
        let part = mesh.parts.get(index).ok_or_else(|| SparkError::Invalid("Missing compiled partition collision".into()))?;
        part.index_start.checked_add(part.index_count)
            .and_then(|end| mesh.indices.get(part.index_start..end))
            .ok_or_else(|| SparkError::Invalid("Compiled partition exceeds its collision index bounds".into()))
    }

    pub(crate) fn for_part(mesh: &MeshData, index: usize) -> Result<Self> {
        Ok(Self { index: Index::new(mesh, Self::part_indices(mesh, index)?)? })
    }

    /// Keep only the portion that can meet the passage. Some native render
    /// planes extend far beyond the playable area, including across the horizon.
    pub(crate) fn for_clipped_part(mesh: &MeshData, index: usize, low: V, high: V) -> Result<Option<Self>> {
        Self::for_clipped_indices(mesh, Self::part_indices(mesh, index)?, low, high)
    }

    pub(crate) fn for_clipped_indices(mesh: &MeshData, indices: &[u32], low: V, high: V) -> Result<Option<Self>> {
        if (0..3).any(|axis| !low[axis].is_finite() || !high[axis].is_finite()
            || low[axis] < -4096. || high[axis] > 4096. || low[axis] > high[axis])
        {
            return invalid("Passage volume exceeds the supported route geometry bounds");
        }
        let mut triangles = Vec::new();
        let mut polygon = Vec::with_capacity(9);
        let mut scratch = Vec::with_capacity(9);
        for triangle in route_triangles(mesh, indices)? {
            if triangle.iter().flatten().any(|value| !value.is_finite()) {
                return invalid("Passage source has a nonfinite face");
            }
            if (0..3).any(|axis| triangle.iter().all(|p| p[axis] < low[axis])
                || triangle.iter().all(|p| p[axis] > high[axis]))
            {
                continue;
            }
            polygon.clear();
            polygon.extend(triangle);
            for axis in 0..3 {
                clip_connector_face(&mut polygon, &mut scratch, |p| p[axis] - low[axis]);
                clip_connector_face(&mut polygon, &mut scratch, |p| high[axis] - p[axis]);
            }
            if let Some((&first, rest)) = polygon.split_first() {
                if triangles.len() + rest.len().saturating_sub(1) > 600_000 {
                    return invalid("Clipped passage faces exceed the clearance budget");
                }
                triangles.extend(rest.windows(2).map(|edge| [first, edge[0], edge[1]]));
            }
        }
        Ok((!triangles.is_empty()).then(|| Self { index: Index::from_triangles(triangles) }))
    }
    /// Check the passage interior between the shared landing spans. A grade
    /// keeps floor and ceiling parallel in the connector's local frame.
    pub(crate) fn connector_intrusion(&self, floor: &[V], width: f64, height: f64, shift: V) -> Option<V> {
        const CONTACT: f64 = 0.002;
        let half = width / 2.;
        let mut candidates = Vec::new();
        let mut polygon = Vec::with_capacity(9);
        let mut clipped = Vec::with_capacity(9);
        for pair in floor.windows(2) {
            let start = sub(pair[0], shift);
            let end = sub(pair[1], shift);
            let delta = sub(end, start);
            let run = delta[0].hypot(delta[1]);
            if run <= 2. * CONTACT {
                continue;
            }
            let forward = [delta[0] / run, delta[1] / run, 0.];
            let side = [-forward[1], forward[0], 0.];
            let grade = delta[2] / run;
            let low = [
                start[0].min(end[0]) - side[0].abs() * half,
                start[1].min(end[1]) - side[1].abs() * half,
                start[2].min(end[2]),
            ];
            let high = [
                start[0].max(end[0]) + side[0].abs() * half,
                start[1].max(end[1]) + side[1].abs() * half,
                start[2].max(end[2]) + height,
            ];
            candidates.clear();
            self.index.root.query(low, high, &mut candidates);
            for id in &candidates {
                polygon.clear();
                polygon.extend(self.index.triangles[*id].map(|point| {
                    let rel = sub(point, start);
                    let along = dot(rel, forward);
                    [along, dot(rel, side), rel[2] - along * grade]
                }));
                let bounds = [
                    [CONTACT, run - CONTACT],
                    [-half + CONTACT, half - CONTACT],
                    [CONTACT, height - CONTACT],
                ];
                for (axis, [low, high]) in bounds.into_iter().enumerate() {
                    clip_connector_face(&mut polygon, &mut clipped, |p| p[axis] - low);
                    clip_connector_face(&mut polygon, &mut clipped, |p| high - p[axis]);
                }
                if let Some(&[along, across, above]) = polygon.first() {
                    let horizontal = add(mul(forward, along), mul(side, across));
                    let offset = add(horizontal, [0., 0., above + along * grade]);
                    return Some(add(pair[0], offset));
                }
            }
        }
        None
    }
    /// The triangulated miter keeps the same floor on both sides of a turn.
    pub(crate) fn mitered_connector_intrusion(&self, floor: &[ConnectorFloor], height: f64, shift: V) -> Option<V> {
        self.mitered_connector_intrusion_ignoring(floor, height, shift, |_| false)
    }

    pub(crate) fn mitered_connector_intrusion_ignoring(&self, floor: &[ConnectorFloor], height: f64, shift: V,
        ignore_face: impl Fn(Tri) -> bool,
    ) -> Option<V> {
        const CONTACT: f64 = 0.002;
        let mut candidates = Vec::new();
        let mut polygon = Vec::with_capacity(8);
        let mut clipped = Vec::with_capacity(8);
        for face in floor {
            let mut low = face.vertices[0];
            let mut high = low;
            for point in &face.vertices[1..] {
                for axis in 0..3 {
                    low[axis] = low[axis].min(point[axis]);
                    high[axis] = high[axis].max(point[axis]);
                }
            }
            high[2] += height;
            candidates.clear();
            self.index.root.query(sub(low, shift), sub(high, shift), &mut candidates);
            for &index in &candidates {
                polygon.clear();
                let triangle = self.index.triangles[index].map(|p| add(p, shift));
                if ignore_face(triangle) { continue; }
                polygon.extend(triangle);
                for (a, b) in face.edges() {
                    clip_connector_face(&mut polygon, &mut clipped, |p| face.side_distance(p, a, b));
                }
                clip_connector_face(&mut polygon, &mut clipped, |p| face.above_floor(p) - CONTACT);
                clip_connector_face(&mut polygon, &mut clipped, |p| height - CONTACT - face.above_floor(p));
                // Ignore point and edge contacts. A face crossing the prism
                // has a nonzero area after clipping.
                if let Some((&a, rest)) = polygon.split_first() {
                    if rest.windows(2).any(|edge| {
                        let area = cross(sub(edge[0], a), sub(edge[1], a));
                        dot(area, area) > 1e-12
                    }) {
                        return Some(a);
                    }
                }
            }
        }
        None
    }
    /// Independent triangle projection for native ground-bound waypoint review.
    /// The compiler remains authoritative for collision-surface/cluster binding.
    pub(crate) fn native_surface_z(&self,point:[f32;3])->Option<f32>{self.index.nearby_surface(point.map(f64::from),0.5).map(|z|z as f32)}
    /// Closest upward-facing ground below the requested point, never an upward
    /// teleport or an assertion of native navigation/vehicle clearance.
    pub(crate) fn native_ground_z(&self,point:[f32;3],drop:f32)->Option<f32>{
        if !drop.is_finite()||!(0.5..=64.).contains(&drop)||point.iter().any(|v|!v.is_finite()||v.abs()>1e6){return None;}
        self.index.floor_in_range(point.map(f64::from),&mut vec![],f64::from(drop),0.).map(|z|z as f32)
    }
    /// The author points the control's local +X into the room. Probe behind its
    /// rear footprint and require a nearby standing position on the same side.
    pub(crate) fn terminal_wall_position(
        &self, origin: [f32; 3], yaw: f32, bounds: [[f32; 3]; 2],
    ) -> Result<Option<([f32; 3], [f32; 3])>> {
        let [min, max] = bounds;
        let (sin, cos) = yaw.sin_cos();
        let point = |depth: f32, lateral: f32, vertical: f32| {
            [origin[0] + cos * depth - sin * lateral,
             origin[1] + sin * depth + cos * lateral, origin[2] + vertical]
        };
        let mut scratch = Vec::new();
        let mut budget = 200_000;
        let mut nearest = f32::NEG_INFINITY;
        let mut farthest = f32::INFINITY;
        // Include the center and both ends of each axis. Interior samples
        // reject narrow posts and many doorway/edge cases.
        for lateral in [min[1], (min[1] + max[1]) / 2., max[1]] {
            for vertical in [min[2], (min[2] + max[2]) / 2., max[2]] {
                let Some(hit) = self.native_route_crossing(
                    point(max[0] + 0.2, lateral, vertical),
                    point(min[0] - 2., lateral, vertical), &mut scratch, &mut budget,
                )? else { return Ok(None); };
                let depth = max[0] + 0.2 - hit as f32 * (max[0] - min[0] + 2.2);
                nearest = nearest.max(depth);
                farthest = farthest.min(depth);
                if nearest - farthest > 0.012 {
                    return Ok(None);
                }
            }
        }
        let shift = nearest - min[0] + 0.004;
        if !(-2.0..=0.05).contains(&shift) { return Ok(None); }
        let mounted = point(shift, 0., 0.);
        let mut approach = point(shift + max[0] + 0.46, (min[1] + max[1]) / 2., 0.3);
        let Some(floor) = self.native_ground_z(approach, 2.) else { return Ok(None); };
        approach[2] = floor;
        let height = mounted[2] + (min[2] + max[2]) / 2. - floor;
        if !(0.25..=1.25).contains(&height) || self.verify_start(approach.map(f64::from)).is_err() {
            return Ok(None);
        }
        let mut eye = approach;
        eye[2] += 0.60;
        let face = point(shift + max[0], (min[1] + max[1]) / 2., (min[2] + max[2]) / 2.);
        if self.native_route_crossing(eye, face, &mut scratch, &mut budget)?.is_some() {
            return Ok(None);
        }
        Ok(Some((mounted, approach)))
    }
    /// Earliest two-sided crossing of a collision triangle along a straight
    /// centerline. An endpoint on ground and coplanar travel are separate.
    pub(crate) fn native_route_crossing(
        &self,
        from: [f32; 3],
        to: [f32; 3],
        scratch: &mut Vec<usize>,
        budget: &mut usize,
    ) -> Result<Option<f64>> {
        let (a, b) = (from.map(f64::from), to.map(f64::from));
        let direction = sub(b, a);
        let length = dot(direction, direction).sqrt();
        let end_trim = 0.001 / length;
        if end_trim >= 0.5 { return Ok(None); }
        scratch.clear();
        self.index.root.query(
            std::array::from_fn(|k| a[k].min(b[k]) - 1e-8),
            std::array::from_fn(|k| a[k].max(b[k]) + 1e-8),
            scratch,
        );
        *budget = budget.checked_sub(scratch.len()).ok_or_else(||
            SparkError::Invalid("Route leg review exceeds its collision budget. Review a shorter route.".into())
        )?;
        Ok(scratch.iter().filter_map(|id| {
            let fraction = triangle_crossing(a, direction, self.index.triangles[*id], self.index.planes[*id].0)?;
            (fraction > end_trim && fraction < 1. - end_trim).then_some(fraction)
        }).min_by(f64::total_cmp))
    }
    /// A continuous upright ellipsoid sweep, including both endpoints.
    /// Scale into unit-sphere space to reuse the collision mesh distance test.
    pub(crate) fn flight_obstructed(
        &self, from: [f32; 3], to: [f32; 3], radii: [f32; 2],
        scratch: &mut Vec<usize>, budget: &mut usize,
    ) -> Result<bool> {
        let (a, b) = (from.map(f64::from), to.map(f64::from));
        let [horizontal, vertical] = radii.map(f64::from);
        let radius = [horizontal, horizontal, vertical];
        let local = |p: V| -> V { std::array::from_fn(|i| (p[i] - a[i]) / radius[i]) };
        scratch.clear();
        self.index.root.query(
            std::array::from_fn(|i| a[i].min(b[i]) - radius[i] - 1e-8),
            std::array::from_fn(|i| a[i].max(b[i]) + radius[i] + 1e-8),
            scratch,
        );
        *budget = budget.checked_sub(scratch.len()).ok_or_else(||
            SparkError::Invalid("Too many surfaces for this flight check. Check fewer legs at once.".into())
        )?;
        let end = local(b);
        Ok(scratch.iter().any(|&id| {
            let d = segment_triangle_distance([0.; 3], end, self.index.triangles[id].map(local));
            !d.is_finite() || d <= 1. + 1e-9
        }))
    }

    /// Static standing-capsule check, not a native movement/scenery test.
    pub(crate) fn verify_start(&self, position: V) -> Result<f64> {
        if position.iter().any(|v| !v.is_finite() || v.abs() > 4096.) {
            return invalid("Player start has nonfinite or unsupported coordinates");
        }
        let mut scratch = vec![];
        let floor = self.index.floor(position, &mut scratch)
            .ok_or_else(|| SparkError::Invalid("Player start has no nearby supporting BSP floor".into()))?;
        if position[2] < floor - 0.02 || position[2] - floor > 0.25 {
            return invalid("Player start is embedded in or too far above its supporting BSP floor");
        }
        for height in [0.20, 0.36, 0.52] {
            let p = [position[0], position[1], floor + height];
            if !self.index.clear_segment(p, p, 0.18, &mut scratch) {
                return invalid("Player start standing capsule intersects BSP walls or ceiling");
            }
        }
        Ok(floor)
    }
    /// Look for a short supported drive-off lane around an authored region's
    /// starts. Returned poses are candidates for native object acceptance.
    pub(crate) fn suggest_vehicle_parking(
        &self, starts: &[V], occupied: &[V], radius: f64, resting_offset: f64,
    ) -> Option<(V, f64)> {
        let mut scratch = Vec::new();
        let index = &self.index;
        // A one-diameter exit beyond the parked hull keeps a spawn out of
        // dead-end pockets. The searches below are local to each seed.
        for &start in starts {
            for distance in [2., 3., 4., 5.] {
                for direction in 0..16 {
                    let yaw = f64::from(direction) * std::f64::consts::TAU / 16.;
                    let forward = [yaw.cos(), yaw.sin(), 0.];
                    let candidate = add(start, mul(forward, distance));
                    let Some(z) = index.floor_in_range(candidate, &mut scratch, 0.55, 0.35) else { continue; };
                    let ground = [candidate[0], candidate[1], z];
                    if occupied.iter().any(|other| {
                        let delta = sub(ground, *other);
                        delta[0].hypot(delta[1]) < radius + 0.30 && delta[2].abs() < 1.4
                    }) { continue; }
                    for heading in [yaw, yaw + std::f64::consts::FRAC_PI_2, yaw - std::f64::consts::FRAC_PI_2] {
                        let along = [heading.cos(), heading.sin(), 0.];
                        let side = [-along[1], along[0], 0.];
                        let from = add(ground, mul(along, -radius));
                        let to = add(ground, mul(along, radius * 3.));
                        let mut supported = true;
                        'samples: for sample in 0..=8 {
                            let point = add(from, mul(sub(to, from), f64::from(sample) / 8.));
                            for lateral in [-radius, 0., radius] {
                                let point = add(point, mul(side, lateral));
                                if index.floor_in_range(point, &mut scratch, 0.10, 0.015).is_none() {
                                    supported = false;
                                    break 'samples;
                                }
                            }
                        }
                        if supported && self.connector_intrusion(
                            &[add(from, [0., 0., 0.015]), add(to, [0., 0., 0.015])], radius * 2., radius * 2., [0.; 3],
                        ).is_none() {
                            return Some((add(ground, [0., 0., resting_offset]), heading));
                        }
                    }
                }
            }
        }
        None
    }

    /// Check the authored deployment origin using the selected biped's full
    /// standing pill. Native object occupancy still requires Forerunner.
    pub(crate) fn verify_biped_start(&self, position: V, pill: crate::maps::NativeStandingPill) -> Result<()> {
        if position.iter().any(|v| !v.is_finite() || v.abs() > 4096.) {
            return invalid("Player start has nonfinite or unsupported coordinates");
        }
        let mut scratch = vec![];
        let floor = self.index.floor(position, &mut scratch)
            .ok_or_else(|| SparkError::Invalid("Player start has no nearby supporting BSP floor".into()))?;
        if position[2] < floor - 0.02 || position[2] - floor > 0.25 {
            return invalid("Player start is embedded in or too far above its supporting BSP floor");
        }
        let base = add(position, [0., 0., pill.origin_offset]);
        let top = add(base, [0., 0., pill.axis_height]);
        if !self.index.clear_segment(base, top, pill.radius, &mut scratch) {
            return invalid("Native standing biped pill intersects BSP geometry");
        }
        Ok(())
    }

    /// Sample the same world points in each separately resident BSP.
    pub(crate) fn floor_profile(&self, [start, end]: [V; 2]) -> Result<Vec<f64>> {
        let delta = sub(end, start);
        let steps = (dot(delta, delta).sqrt() / 0.25).ceil() as usize;
        if !(1..=128).contains(&steps) {
            return invalid("The shared passage exceeds its overlap review budget");
        }
        let mut scratch = vec![];
        (0..=steps).map(|step| {
            let point = add(start, mul(delta, step as f64 / steps as f64));
            self.index.floor(point, &mut scratch).ok_or_else(|| SparkError::Invalid(format!(
                "Shared passage has no floor in this BSP at {:.3}, {:.3}, {:.3}", point[0], point[1], point[2],
            )))
        }).collect()
    }
    pub(crate) fn verify(&self, assembly: &BspAssembly) -> Result<usize> {
        Ok(self.verify_details(assembly)?.iter().map(|route|route.walk_samples).sum())
    }
    pub(crate) fn verify_return(&self, assembly: &BspAssembly) -> Result<usize> {
        Ok(self.verify_details_in_order(assembly, true)?.iter().map(|route| route.walk_samples).sum())
    }
    pub(crate) fn verify_land_bridge(&self, bridge: &BspAssembly) -> Result<([usize; 2], usize)> {
        bridge.validate()?;
        let (forward, lateral) = self.verify_one(bridge, true)?;
        let mut returning = bridge.clone();
        returning.tunnel_points.reverse();
        Ok(([forward, self.verify_one(&returning, true)?.0], lateral))
    }
    pub(crate) fn verify_details(&self, assembly: &BspAssembly) -> Result<Vec<crate::bsp_assembly::RouteClearance>> {
        self.verify_details_in_order(assembly, false)
    }
    fn verify_details_in_order(&self, assembly: &BspAssembly, reverse: bool) -> Result<Vec<crate::bsp_assembly::RouteClearance>> {
        assembly.validate()?;
        assembly.connection_routes().into_iter().enumerate().map(|(index, mut route)| {
            let label = assembly.route_label(index);
            // Direction changes the sample order. The authored seam must still
            // keep its original orientation for boundary and material validation.
            if reverse { route.tunnel_points.reverse(); }
            self.verify_one(&route, label == "High-ground route").map(|(walk_samples, lateral_samples)|crate::bsp_assembly::RouteClearance {
                label:label.into(),width:route.tunnel_width,clear_height:route.tunnel_height,walk_samples,lateral_samples,
            }).map_err(|e| SparkError::Invalid(format!("{label}: {e}")))
        }).collect()
    }
    pub(crate) fn verify_wide_passage(
        &self, assembly: &BspAssembly, points: &[V], label: &str,
    ) -> Result<crate::bsp_assembly::RouteClearance> {
        let mut route = assembly.clone();
        route.tunnel_points = points.to_vec();
        let check = |route: &BspAssembly| self.verify_one_with_width(route, false, true)
            .map_err(|error| SparkError::Invalid(format!("{label}: {error}")));
        let (walk_samples, lateral_samples) = check(&route)?;
        route.tunnel_points.reverse();
        check(&route)?;
        Ok(crate::bsp_assembly::RouteClearance {
            label: label.into(), width: route.tunnel_width, clear_height: route.tunnel_height,
            walk_samples, lateral_samples,
        })
    }

    fn verify_one(&self, assembly: &BspAssembly, strict_floor: bool) -> Result<(usize, usize)> {
        self.verify_one_with_width(assembly, strict_floor, false)
    }

    fn verify_one_with_width(&self, assembly: &BspAssembly, strict_floor: bool, full_width: bool) -> Result<(usize, usize)> {
    let index = &self.index;
    let mut scratch = vec![];
    let mut samples = 0;
    let mut previous: Option<(V, f64)> = None;
    let placed_road = assembly.terrain_seam.as_ref().is_some_and(|seam| seam.bearing_degrees.is_some());
    let vehicle_road = assembly.open_road && assembly.tunnel_width >= 6. && assembly.tunnel_height >= 4.;
    let sweep_width = placed_road || vehicle_road || full_width || strict_floor;
    let mut lateral_samples = 0;
    let lane_fractions: Vec<f64> = if sweep_width {
        // Sample the usable road interior as well as its edges. Round up to
        // an odd interval count so the separately swept center adds a lane.
        let intervals = (((f64::from(assembly.tunnel_width) - 0.45) / 0.36).ceil() as usize) | 1;
        (0..=intervals).map(|i| 2. * i as f64 / intervals as f64 - 1.).collect()
    } else {
        vec![-1., 1.]
    };
    let mut prior_lanes = vec![None; lane_fractions.len()];
    // Match the same mitered cross sections used by the ridge solid. A lane
    // sampled at a segment's perpendicular can cross onto the next graded
    // segment near a turn and compare the next ramp height to the old one.
    let lane_distance = (sweep_width || assembly.fit_passage_floor)
        .then_some(f64::from(assembly.tunnel_width) - 0.45);
    let lane_sides = lane_distance
        .map(|width| crate::bsp_assembly::tunnel_sides(&assembly.tunnel_points, width))
        .transpose()?;
    for (segment, pair) in assembly.tunnel_points.windows(2).enumerate() {
        let (a, b) = (pair[0].map(f64::from), pair[1].map(f64::from));
        let d = sub(b, a);
        let steps = (dot(d, d).sqrt() / 0.25).ceil() as usize;
        for step in 0..=steps {
            let t = step as f64 / steps as f64;
            let p = add(a, mul(d, t));
            let z=index.floor(p,&mut scratch).ok_or_else(||SparkError::Invalid(format!("Tunnel floor is not continuous in segment {} near {:.2}, {:.2}, {:.2}; adjust its floor points ({})",segment + 1,p[0],p[1],p[2],index.floor_diagnostic(p))))?;
            // A nearby lower road cannot stand in for a canyon-top route.
            if strict_floor && (z-p[2]).abs() > 0.12 {
                return invalid(format!("The canyon-top floor is {:.2} units below its authored route near {:.2}, {:.2}, {:.2}; align the ridge with real supported terrain, not the lower passage",p[2]-z,p[0],p[1],p[2]));
            }
            if let Some(sides) = &lane_sides {
                let lateral = add(sides[segment], mul(sub(sides[segment + 1], sides[segment]), t));
                // Evaluate each lane's floor and swept body independently.
                for (lane,&fraction) in lane_fractions.iter().enumerate() {
                    let point = add([p[0], p[1], z], mul(lateral, fraction));
                    let Some(height)=index.floor_in_range(point,&mut scratch,0.30,0.30) else {
                        return invalid(format!(
                            "The route loses lateral floor support near {:.2}, {:.2}, {:.2}. Fill the gap or move the landing onto a wider floor.",
                            point[0],point[1],point[2],
                        ));
                    };
                    if !strict_floor || assembly.open_road {
                        let position = [point[0], point[1], height];
                        let prior: V = prior_lanes[lane].unwrap_or(position);
                        if (prior[2] - height).abs() > 0.12
                            || index.biped_step_blocker(prior, position, &mut scratch).is_some() {
                            return invalid(format!(
                                "The route has a step or obstruction off center near {:.2}, {:.2}, {:.2}. Align the landing or widen the clear passage.",
                                point[0], point[1], height,
                            ));
                        }
                        prior_lanes[lane] = Some(position);
                    }
                    lateral_samples += 1;
                }
            }
            if let Some((old_point, old_floor)) = previous.filter(|(_, old)| (z - old).abs() > 0.12) {
                return invalid(format!(
                    "A tunnel floor step changes height by {:.3} world units in segment {} (limit 0.12). Ramp between ({:.3}, {:.3}, {:.3}) and ({:.3}, {:.3}, {:.3}).",
                    (z - old_floor).abs(), segment + 1, old_point[0], old_point[1], old_floor, p[0], p[1], z,
                ));
            }
            let (old, old_floor) = previous.unwrap_or((p, z));
            if let Some(blocker) = index.biped_step_blocker([old[0], old[1], old_floor], [p[0], p[1], z], &mut scratch) {
                return invalid(format!("The connection contains a wall, narrow edge or insufficient biped head clearance in segment {} near {:.2}, {:.2}, {:.2}; adjust the tunnel path. Blocking source triangle: {:?}", segment + 1, p[0], p[1], z, blocker));
            }
            previous = Some((p, z));
            samples += 1;
        }
    }
    Ok((samples, lateral_samples))
    }
}
pub(crate) fn verify_route(mesh: &MeshData, assembly: &BspAssembly) -> Result<usize> {
    assembly.validate()?;
    RouteChecker::new(mesh)?.verify(assembly)
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_render_faces_keep_only_their_intersection_with_the_passage_bounds() {
        let mesh = MeshData {
            positions: vec![-40000., -40000., -5., 40000., -40000., -5., 0., 40000., -5.,
                -40000., -40000., 0.75, 40000., -40000., 0.75, 0., 40000., 0.75],
            indices: vec![0, 1, 2, 3, 4, 5],
            parts: vec![crate::maps::MeshPart { name: "Render".into(), index_start: 0, index_count: 6 }],
            ..Default::default()
        };
        let local = RouteChecker::for_clipped_part(&mesh, 0, [-1., -1., 0.], [1., 1., 2.])
            .unwrap().unwrap();
        assert!(local.index.triangles.iter().flatten().all(|point| {
            point[0].abs() <= 1.000001 && point[1].abs() <= 1.000001 && point[2] == 0.75
        }));
        let floor = ConnectorFloor::new([[0., -1., 0.], [1., -1., 0.], [1., 1., 0.]]).unwrap();
        assert!(local.mitered_connector_intrusion(&[floor], 2., [0.; 3]).is_some());
    }

    #[test]
    fn route_geometry_checks_only_referenced_vertices() {
        let mesh = MeshData {
            positions: vec![0., 0., 0., 1., 0., 0., 0., 1., 0., 5000., 1., 0.],
            ..Default::default()
        };
        assert!(Index::new(&mesh, &[0, 1, 2]).is_ok());
        assert!(Index::new(&mesh, &[0, 1, 3]).err().unwrap().to_string()
            .contains("outside supported geometry bounds"));
    }

    #[test]
    fn wide_enclosed_passage_checks_the_connector_and_local_landings_off_center() {
        let mut route = plan();
        route.tunnel_width = 6.;
        route.tunnel_height = 4.;
        let mut mesh = corridor(6., 4.);
        let inner = [[2.,0.,0.],[8.,0.,0.]];
        let clear = RouteChecker::new(&mesh).unwrap().verify_wide_passage(&route, &inner, "Donor landing").unwrap();
        assert!(clear.lateral_samples > 2 * clear.walk_samples);
        quad(&mut mesh, [[5., 1.0, 0.], [5., 1.6, 0.], [5., 1.6, 1.6], [5., 1.0, 1.6]]);
        let checker = RouteChecker::new(&mesh).unwrap();
        checker.verify_one(&route, false).unwrap();
        assert!(checker.verify_wide_passage(&route, &inner, "Donor landing")
            .unwrap_err().to_string().contains("Donor landing:"));
    }


    #[test]
    fn vehicle_roads_sweep_the_band_between_center_and_edges() {
        let mut road = plan();
        road.tunnel_width = 6.;
        road.tunnel_height = 4.;
        road.open_road = true;
        road.terrain_seam = Some(crate::bsp_assembly::TerrainSeam {
            shoulder_width: 8., bank_height: 4.,
            base_shader_path: "terrain/grass".into(), donor_shader_path: "terrain/sand".into(),
            bearing_degrees: Some(0.), grade_road: false,
        });
        let mut mesh = MeshData {
            positions: vec![0.,-4.,0., 10.,-4.,0., 10.,4.,0., 0.,4.,0.],
            indices: vec![0,1,2, 0,2,3],
            ..Default::default()
        };
        let report = &RouteChecker::new(&mesh).unwrap().verify_details(&road).unwrap()[0];
        assert!(report.lateral_samples > 2 * report.walk_samples);

        let (walk, lateral) = RouteChecker::new(&mesh).unwrap().verify_land_bridge(&road).unwrap();
        assert_eq!(walk, [report.walk_samples; 2]);
        assert_eq!(lateral, report.lateral_samples);

        // A short wall between the old center and outer lanes.
        mesh.positions.extend([5.,0.63,0., 5.,1.2,0., 5.,0.9,2.]);
        mesh.indices.extend([4,5,6]);
        let checker = RouteChecker::new(&mesh).unwrap();
        for bearing in [Some(0.), None] {
            road.terrain_seam.as_mut().unwrap().bearing_degrees = bearing;
            for error in [checker.verify(&road).unwrap_err(), checker.verify_return(&road).unwrap_err(),
                checker.verify_land_bridge(&road).unwrap_err()] {
                assert!(error.to_string().contains("obstruction off center"), "{error}");
            }
        }
    }

    #[test]
    fn graded_connector_checks_its_full_width_between_landings() {
        let mesh = MeshData {
            positions: vec![
                2., 0.8, -1., 2., 0.8, 3., 2., 2., 3.,
                4., -2., 2., 4., 2., 2., 5., 0., 2.5,
            ],
            indices: vec![0, 1, 2, 3, 4, 5],
            ..Default::default()
        };
        let checker = RouteChecker::new(&mesh).unwrap();
        let mouth = [[0., 0., 0.], [6., 0., 3.]];
        let hit = checker.connector_intrusion(&mouth, 2., 1.6, [0.; 3]).unwrap();
        assert!((hit[0] - 2.).abs() < 1e-6);
        assert!(hit[1] > 0.79);
        assert!(checker.connector_intrusion(&mouth, 1., 1.6, [0.; 3]).is_none());
        assert!(checker.connector_intrusion(&[[3., 0., 1.5], mouth[1]], 2., 1.6, [0.; 3]).is_none());
        let shifted = mouth.map(|point| add(point, [10., 0., 0.]));
        assert!((checker.connector_intrusion(&shifted, 2., 1.6, [10., 0., 0.]).unwrap()[0] - 12.).abs() < 1e-6);
    }

    #[test]
    fn terminal_wall_requires_full_rear_support_and_clear_approach() {
        let mut mesh = MeshData {
            positions: vec![
                0., -2., 0., 3., -2., 0., 3., 2., 0., 0., 2., 0.,
                0., -2., 3., 0., 2., 3.,
            ],
            indices: vec![0, 1, 2, 0, 2, 3, 0, 3, 5, 0, 5, 4],
            ..Default::default()
        };
        let bounds = [[-0.12, -0.25, -0.2], [0.22, 0.25, 0.2]];
        let checker = RouteChecker::new(&mesh).unwrap();
        let (position, approach) = checker.terminal_wall_position([0.75, 0., 0.85], 0., bounds)
            .unwrap().expect("planar wall and unobstructed floor");
        assert!((position[0] - 0.124).abs() < 1e-5);
        assert!(approach[0] > position[0] && approach[2] == 0.);
        for (origin, yaw) in [
            ([0.75, 1.9, 0.85], 0.),
            ([0.75, 0., 0.85], 0.25),
            ([0.75, 0., 2.0], 0.),
        ] {
            assert!(checker.terminal_wall_position(origin, yaw, bounds).unwrap().is_none());
        }
        mesh.positions.extend([0.79, -0.5, 0., 0.79, 0.5, 0., 0.79, 0.5, 0.28, 0.79, -0.5, 0.28]);
        mesh.indices.extend([6, 7, 8, 6, 8, 9]);
        let blocked = RouteChecker::new(&mesh).unwrap();
        assert!(blocked.terminal_wall_position([0.75, 0., 0.85], 0., bounds).unwrap().is_none());
    }

    #[test]
    fn native_flight_centerline_finds_nearest_bsp_crossing_in_either_direction() {
        let mesh = MeshData {
            positions: vec![2., -1., -1., 2., 1., -1., 2., 0., 1., 1., -1., -1., 1., 1., -1., 1., 0., 1.],
            indices: vec![0, 1, 2, 3, 4, 5],
            ..Default::default()
        };
        let checker = RouteChecker::new(&mesh).unwrap();
        let mut scratch = Vec::new();
        let mut budget = 32;
        let a = [0., 0., 0.];
        let b = [3., 0., 0.];
        assert_eq!(checker.native_route_crossing(a, b, &mut scratch, &mut budget).unwrap(), Some(1. / 3.));
        assert_eq!(checker.native_route_crossing(b, a, &mut scratch, &mut budget).unwrap(), Some(1. / 3.));
        assert_eq!(checker.native_route_crossing(a, [1., 0., 0.], &mut scratch, &mut budget).unwrap(), None);
        assert_eq!(checker.native_route_crossing([0., 0., 2.], [3., 0., 2.], &mut scratch, &mut budget).unwrap(), None);
        assert_eq!(checker.native_route_crossing(a, a, &mut scratch, &mut budget).unwrap(), None);
        let left = [0., 1.25, -1.];
        let right = [3., 1.25, -1.];
        assert_eq!(checker.native_route_crossing(left, right, &mut scratch, &mut budget).unwrap(), None);
        assert!(checker.flight_obstructed(left, right, [0.25, 0.1], &mut scratch, &mut budget).unwrap());
        assert!(!checker.flight_obstructed(right, left, [0.2, 0.1], &mut scratch, &mut budget).unwrap());
        assert!(!checker.flight_obstructed([0.,0.,2.], [3.,0.,2.], [2.,0.5], &mut scratch, &mut budget).unwrap());
        assert!(checker.flight_obstructed(a, a, [1., 0.5], &mut scratch, &mut budget).unwrap());
        assert!(checker.flight_obstructed(a, b, [1., 1.], &mut scratch, &mut 0).is_err());
        assert!(checker.native_route_crossing(a, b, &mut scratch, &mut 0).is_err());
    }
    use crate::project::Source;
    fn plan() -> BspAssembly {
        BspAssembly {
            schema_version: 1,
            atlas_origin: None,
            atlas_from_region_id: None,
            donor_project_id: uuid::Uuid::nil().to_string(),
            donor_title: "Synthetic room".into(),
            donor_source: Source {
                original_path: "synthetic.map".into(),
                preserved_path: "synthetic.map".into(),
                sha256: "a".repeat(64),
                cache_version: 13,
                engine: "synthetic fixture".into(),
                scenario_path: "fixture".into(),
                archive: None,
                resource_directory: None,
                resource_sha256: Default::default(),
                audio_resources: None,
            },
            donor_tags_directory: "fixture-tags".into(),
            donor_bsp_index: 0,
            base_bsp_index: 0,
            separate_native_bsps: false,
            preserve_donor_bsp: false,
            rebuild_native_connector: false,
            tunnel_bake_fill: false,
            directional_donor_landing: false,
            fit_passage_floor: false,
            include_donor_scenery: false,
            translation: [0.; 3],
            yaw_degrees: 0.,
            tunnel_points: vec![[0.5, 0., 0.], [9.5, 0., 0.]],
            tunnel_width: 2.,
            tunnel_height: 1.6,
            tunnel_shader_path: "fixture/stone".into(),
            open_road: false,
            infantry_tunnel: None,
            high_ground: None,
            terrain_seam: None,
            sections:vec![],arch_segments:None,
            visibility_zones: vec![],
            native_seals: vec![],
            restore_donor_sky_portals: false,
            outdoor_sky_split: None,
        }
    }
    fn quad(mesh: &mut MeshData, p: [V; 4]) {
        let at = mesh.positions.len() / 3;
        for v in p {
            mesh.positions.extend(v.map(|x| x as f32));
        }
        mesh.indices.extend([
            at as u32,
            at as u32 + 1,
            at as u32 + 2,
            at as u32,
            at as u32 + 2,
            at as u32 + 3,
        ]);
    }
    fn corridor(width: f64, height: f64) -> MeshData {
        let mut m = MeshData::default();
        let w = width / 2.;
        quad(
            &mut m,
            [[0., -w, 0.], [10., -w, 0.], [10., w, 0.], [0., w, 0.]],
        );
        quad(
            &mut m,
            [
                [0., -w, height],
                [0., w, height],
                [10., w, height],
                [10., -w, height],
            ],
        );
        quad(
            &mut m,
            [
                [0., -w, 0.],
                [0., -w, height],
                [10., -w, height],
                [10., -w, 0.],
            ],
        );
        quad(
            &mut m,
            [[0., w, 0.], [10., w, 0.], [10., w, height], [0., w, height]],
        );
        m
    }
    #[test]
    fn actual_clear_route_and_blocked_door_are_distinguished() {
        let mut m = corridor(2., 1.6);
        assert!(verify_route(&m, &plan()).unwrap() > 30);
        quad(
            &mut m,
            [[5., -1., 0.], [5., 1., 0.], [5., 1., 1.6], [5., -1., 1.6]],
        );
        let error = verify_route(&m, &plan()).unwrap_err().to_string();
        assert!(error.contains("clearance in segment 1 near 5.00, 0.00, 0.00"), "{error}");
    }
    fn outdoor_road() -> BspAssembly {
        let mut road = plan();
        road.open_road = true;
        road.tunnel_width = 6.;
        road.tunnel_height = 4.;
        road.terrain_seam = Some(crate::bsp_assembly::TerrainSeam {
            grade_road: false,
            shoulder_width: 8.,
            bank_height: 0.,
            bearing_degrees: None,
            base_shader_path: "fixture/grass".into(),
            donor_shader_path: "fixture/snow".into(),
        });
        road
    }
    #[test]
    fn placed_roads_detect_obstructions_between_the_center_and_edges() {
        let mut road = outdoor_road();
        road.terrain_seam.as_mut().unwrap().bearing_degrees = Some(0.);
        let mut mesh = corridor(road.tunnel_width.into(), road.tunnel_height.into());
        assert!(verify_route(&mesh, &road).is_ok());
        quad(&mut mesh, [[5., 0.9, 0.], [5., 1.6, 0.], [5., 1.6, 1.6], [5., 0.9, 1.6]]);
        for graded in [false, true] {
            road.terrain_seam.as_mut().unwrap().grade_road = graded;
            let error = verify_route(&mesh, &road).unwrap_err().to_string();
            assert!(error.contains("step or obstruction off center"), "{error}");
        }
    }
    #[test]
    fn return_sampling_keeps_the_authored_terrain_orientation() {
        let mut road = outdoor_road();
        let mesh = corridor(road.tunnel_width.into(), road.tunnel_height.into());
        let checker = RouteChecker::new(&mesh).unwrap();
        assert_eq!(checker.verify(&road).unwrap(), checker.verify_return(&road).unwrap());
        road.tunnel_points.reverse();
        assert!(checker.verify_return(&road).unwrap_err().to_string().contains("east/west boundaries"));
    }
    #[test]
    fn saved_assembly_can_reopen_a_compiled_mcc_world_with_inherited_connections() {
        let mut source = plan().donor_source;
        source.cache_version = 13;
        let mut project = crate::project::Project::new("Retained MCC world");
        project.source = Some(source);
        project.inherited_bsp_connections.push(plan());
        let serialized = serde_json::to_vec(&project).unwrap();
        let mut reopened: crate::project::Project = serde_json::from_slice(&serialized).unwrap();
        reopened.validate().unwrap();
        reopened.source.as_mut().unwrap().cache_version = 7;
        assert!(reopened.validate().is_err());
    }

    #[test]
    #[ignore = "Needs the pinned private Spirit recall cache"]
    fn spirit_recall_sweeps_native_mass_points_above_the_ice_fields_ridge() {
        let path = std::path::PathBuf::from(std::env::var_os("SPARK_SPIRIT_RECALL_CACHE").unwrap());
        let map = crate::maps::inspect_map(&path, None).unwrap();
        let repeat = map.sha256 == "e733870803f20c06343509a248e6463187abda40a8dfaa6168de1ae57a51537e";
        assert!(repeat || map.sha256 == "bc16a94da6867f17adb3acd9ffe95d288479ab8941dade533035ed95bd3294f8");
        let (mesh, _) = crate::maps::collision_source(&path, &map).unwrap();
        let checker = RouteChecker::for_part(&mesh, 11).unwrap();
        let mut scratch = Vec::new();
        // Forerunner tick 5160. Require positive controls for both front
        // arms and the underside before trusting the new BSP sweep.
        for (center, radius) in [
            ([1328.8097, 563.3925, -9.8945], 0.9),
            ([1326.3704, 566.7318, -9.4418], 0.9),
            ([1321.4325, 560.5366, -9.4665], 0.7),
        ] {
            assert!(!checker
                .index
                .clear_segment(center, center, radius, &mut scratch));
        }
        // Invader readback of c_dropship.physics in the gbxmodel root frame.
        let root = [0.533788, 0., 2.27629];
        let mut masses = vec![
            ([-1.540730, 0., 2.253900], 1.6),
            ([-3.617980, 0., 1.801900], 0.9),
            ([-3.580190, 0., 0.823922], 0.7),
        ];
        for lateral in [-2.08, 2.08] {
            for x in [-0.9, 0.73, 2.35, 3.9] {
                masses.push(([x, lateral, 2.4], 0.9));
            }
        }
        // Pin the actual compiled command positions. Sweep the turns and descent
        // down to 1.23 units above intentional touchdown contact.
        let lists = crate::maps::scenario_command_readback(&path, &map).unwrap();
        let recall = lists
            .iter()
            .find(|list| list.name == "pt_spirit_recall")
            .unwrap();
        // Same approach and pad, distinct script entrypoints. Run the
        // repeat fixture through the deployed route's actual readback.
        let recall = if repeat {
            let deploy = lists.iter().find(|list| list.name == "pt_spirit_deploy").unwrap();
            assert_eq!(deploy.points, recall.points);
            deploy
        } else {
            recall
        };
        assert_eq!(recall.bsp, 11);
        assert_eq!(
            (
                recall.commands[2].point1,
                recall.commands[6].point1,
                recall.commands[6].point2
            ),
            (1, 3, 4)
        );
        let point = |i: usize| recall.points[i].map(f64::from);
        let poses = [
            (point(0), -1.54, 0.),
            (point(1), -1.54, 0.02),
            (point(1), -0.89, -0.12),
            (point(2), -0.89, -0.12),
            (point(2), -1.10, -0.10),
            (add(point(3), [0., 0., 1.23]), -1.10, -0.17),
        ];
        for pair in poses.windows(2) {
            let ((a, yaw, pitch), (b, end_yaw, end_pitch)) = (pair[0], pair[1]);
            for &(offset, radius) in &masses {
                let at = |t: f64| {
                    let (s, c) = f64::sin_cos(yaw + t * (end_yaw - yaw));
                    let (u, v) = f64::sin_cos(pitch + t * (end_pitch - pitch));
                    let [x, y, z] = sub(offset, root);
                    let along = x * v - z * u;
                    add(
                        add(a, mul(sub(b, a), t)),
                        [c * along - s * y, s * along + c * y, x * u + z * v],
                    )
                };
                let mut start = at(0.);
                for step in 1..=64 {
                    let end = at(f64::from(step) / 64.);
                    // Include interpolation and segment-test rounding margin.
                    assert!(
                        checker
                            .index
                            .clear_segment(start, end, radius + 0.005, &mut scratch),
                        "Spirit mass {offset:?} blocked near {start:?}"
                    );
                    start = end;
                }
            }
        }
    }

    #[test]
    #[ignore = "Read-only survey of the exact retained Derelict connector after the Forerunner approach test"]
    fn derelict_native_approach_capsule_survey() {
        let path = std::path::PathBuf::from(std::env::var_os("SPARK_NATIVE_DERELICT_CACHE").unwrap());
        let map = crate::maps::inspect_map(&path, None).unwrap();
        assert_eq!(map.sha256, "cec966dc2c258bc37e2756c078fc8507d83bb6bb71c9bc3e4db1a27d52dc7df8");
        let (mesh, _) = crate::maps::collision_source(&path, &map).unwrap();
        let center = [784.9712407987176, 104.96808922299356, -31.898722330729164];
        let near = |along, side| add(center, [along * 0.707106781 - side * 0.707106781, along * 0.707106781 + side * 0.707106781, 0.]);
        for slot in [2usize, 3] {
            let checker = RouteChecker::for_part(&mesh, slot).unwrap();
            let mut scratch = vec![];
            let sweep = |name, start: V, end: V, checker: &RouteChecker, scratch: &mut Vec<usize>| {
                let hits = [0.20, 0.36, 0.52].map(|height| {
                    checker.index.blocking_triangle(add(start, [0., 0., height]), add(end, [0., 0., height]), 0.18, scratch)
                });
                eprintln!("Derelict BSP {slot} {name}: {hits:?}");
            };
            sweep("center", near(-2.3, 0.), near(2.3, 0.), &checker, &mut scratch);
            sweep("near right edge", near(-2.3, -0.8), near(2.3, -0.8), &checker, &mut scratch);
            sweep("near left edge", near(-2.3, 0.8), near(2.3, 0.8), &checker, &mut scratch);
            for (name, stop) in [("actual center approach stop", [784.721, 103.587, -31.899]),
                ("actual offset approach stop", [783.435, 104.353, -31.899])] {
                sweep(name, stop, add(stop, [0.5, 0.5, 0.]), &checker, &mut scratch);
            }
        }
        assert_eq!(crate::maps::hash_file(&path).unwrap(), map.sha256);
    }

    #[test]
    fn capsule_checks_head_and_sides_instead_of_only_the_camera() {
        assert!(verify_route(&corridor(2., 0.65), &plan()).is_err());
        assert!(verify_route(&corridor(0.30, 1.6), &plan()).is_err());
    }
    #[test]
    fn native_surface_anchors_are_separate_from_standing_capsule_clearance(){
        let mesh=corridor(2.,1.6);let checker=RouteChecker::new(&mesh).unwrap();
        for z in [-0.25f32,0.,0.25,0.5]{assert_eq!(checker.native_surface_z([5.,0.,z]),Some(0.));}
        assert_eq!(checker.native_surface_z([5.,0.,0.5001]),None);assert_eq!(checker.native_surface_z([11.,0.,0.]),None);
        assert!(checker.verify_start([5.,0.,0.5]).is_err());
    }
    #[test]
    fn ground_projection_is_bounded_downward_up_facing_and_selects_the_nearest_floor(){
        let mut mesh=corridor(2.,10.);
        let checker=RouteChecker::new(&mesh).unwrap();
        assert_eq!(checker.native_ground_z([5.,0.,8.],16.),Some(0.));
        assert_eq!(checker.native_ground_z([5.,0.,8.],7.),None);
        assert_eq!(checker.native_ground_z([5.,0.,-0.01],16.),None);
        assert_eq!(checker.native_ground_z([11.,0.,8.],16.),None);
        for drop in [0.,0.49,64.01,f32::NAN,f32::INFINITY]{assert_eq!(checker.native_ground_z([5.,0.,8.],drop),None);}
        quad(&mut mesh,[[0.,-1.,4.],[10.,-1.,4.],[10.,1.,4.],[0.,1.,4.]]);
        let checker=RouteChecker::new(&mesh).unwrap();
        assert_eq!(checker.native_ground_z([5.,0.,8.],16.),Some(4.));
        assert_eq!(checker.native_ground_z([5.,0.,3.],16.),Some(0.));
        assert_eq!(checker.native_ground_z([5.,0.,4.],0.5),Some(4.));
    }
    #[test]
    fn starting_capsules_require_close_floor_and_clear_body_not_just_a_valid_coordinate() {
        let check = RouteChecker::new(&corridor(2., 1.6)).unwrap();
        assert_eq!(check.verify_start([5., 0., 0.125]).unwrap(), 0.);
        for p in [[5., 0., 0.5], [5., 0., -0.1], [5., 0.95, 0.125], [11., 0., 0.125], [f64::NAN, 0., 0.]] {
            assert!(check.verify_start(p).is_err(), "{p:?}");
        }
        assert!(RouteChecker::new(&corridor(2., 0.65)).unwrap().verify_start([5.,0.,0.125]).is_err());
    }
    #[test]
    fn a_thin_shoulder_obstacle_between_samples_blocks_both_directions() {
        let mut mesh = corridor(2., 1.6);
        quad(&mut mesh, [
            [1.125, 0.17, 0.05], [1.125, 0.18, 0.05],
            [1.125, 0.18, 0.65], [1.125, 0.17, 0.65],
        ]);
        let mut route = plan();
        assert!(verify_route(&mesh, &route).is_err(), "A shoulder obstacle between samples must block the route");
        route.tunnel_points.reverse();
        assert!(verify_route(&mesh, &route).is_err());
    }
    #[test]
    fn a_small_curb_allows_lifting_and_lowering_without_sweeping_through_its_edge() {
        let mut mesh = corridor(2., 1.6);
        mesh.indices.drain(0..6);
        quad(&mut mesh, [[0.,-1.,0.],[1.125,-1.,0.],[1.125,1.,0.],[0.,1.,0.]]);
        quad(&mut mesh, [[1.125,-1.,0.064],[10.,-1.,0.064],[10.,1.,0.064],[1.125,1.,0.064]]);
        quad(&mut mesh, [[1.125,-1.,0.],[1.125,1.,0.],[1.125,1.,0.064],[1.125,-1.,0.064]]);
        let mut route = plan();
        assert!(verify_route(&mesh, &route).is_ok());
        route.tunnel_points.reverse();
        assert!(verify_route(&mesh, &route).is_ok());
    }
    #[test]
    fn vehicle_width_ridge_checks_both_sides_of_the_deck() {
        let mut route = plan();
        route.tunnel_width = 6.;
        route.tunnel_height = 4.;
        route.open_road = true;
        let full = RouteChecker::new(&corridor(6., 4.)).unwrap();
        assert!(full.verify_one(&route, true).is_ok());

        let thin = RouteChecker::new(&corridor(2., 4.)).unwrap();
        route.open_road = false;
        assert!(thin.verify_one(&route, false).is_ok());
        route.open_road = true;
        assert!(thin.verify_one(&route, true).unwrap_err().to_string().contains("lateral floor support"));
        route.tunnel_points.reverse();
        assert!(thin.verify_one(&route, true).is_err());
    }

    #[test]
    fn native_switch_checks_the_outer_lane_before_accepting_its_floor() {
        let checker = |edge: f32| RouteChecker::new(&MeshData {
            positions: vec![-1., -1., 0., 3., -1., 0., -1., 7., edge, 3., 7., edge],
            indices: vec![0, 1, 2, 1, 3, 2], ..Default::default()
        }).unwrap();
        let shape = crate::maps::ScenarioLogicVolumeGeometry {
            forward: [1., 0., 0.], up: [0., 0., 1.], corner: [0., 0., -0.2], dimensions: [0.9, 6., 4.4],
        };
        let flat = checker(0.);
        let lip = checker(0.002);
        let incoming = review_native_switch_floor("bsp10,11", &shape, &flat, &lip).unwrap();
        assert!(incoming.require_native_contact().unwrap_err().to_string().contains("bsp10,11"));
        assert!(incoming.max_rise_location[1] > 5.7);
        review_native_switch_floor("bsp11,10", &shape, &lip, &flat).unwrap().require_native_contact().unwrap();
    }

    #[test]
    fn missing_floor_and_invalid_collision_never_pass() {
        let mut m = corridor(2., 1.6);
        m.indices.drain(0..6);
        assert!(verify_route(&m, &plan()).is_err());
        let mut m = corridor(2., 1.6);
        m.indices[0] = u32::MAX;
        assert!(verify_route(&m, &plan()).is_err());
    }
    #[test]
    fn unreasonable_paths_and_nonfinite_points_are_rejected() {
        let mut p = plan();
        p.tunnel_points[1][2] = 20.;
        assert!(p.validate().is_err());
        p = plan();
        p.tunnel_points[0][1] = f64::NAN;
        assert!(p.validate().is_err());
    }
    #[test]
    fn abrupt_drops_are_not_certified_as_bidirectional_walkthroughs() {
        let mut m = corridor(2., 1.6);
        m.indices.drain(0..6);
        quad(
            &mut m,
            [[0., -1., 0.], [5., -1., 0.], [5., 1., 0.], [0., 1., 0.]],
        );
        quad(
            &mut m,
            [
                [5., -1., -0.4],
                [10., -1., -0.4],
                [10., 1., -0.4],
                [5., 1., -0.4],
            ],
        );
        assert!(verify_route(&m, &plan())
            .unwrap_err()
            .to_string()
            .contains("step"));
    }
}
