//! Rebuild two source spaces as one connected BSP. Never mutate a source cache.
//! The source collision boundaries supply the solid; shader identities and UVs
//! are recovered separately. This is a derived geometry rebuild, not a campaign
//! script/AI, cluster-property or baked-lightmap transplant.
use crate::{
    bsp_clearance::{clip_connector_face, TriangleBounds},
    invalid,
    maps::{self, CollisionFace, MapInspection, MeshData},
    project::{Project, Source},
    safe_relative, Result, SparkError,
};
use manifold_rust::{
    cancel::CancelToken,
    manifold::Manifold,
    types::{BooleanEngine, Error, MeshGL64, OpType},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap,BTreeSet},
    fmt::Write,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
#[path="bsp_terrain_seam.rs"]
mod terrain;
pub use terrain::TerrainSeam;
#[path="bsp_seam_sections.rs"]
mod seam_sections;
pub use seam_sections::{SeamEdge,SeamSection,append_edge_section};
type V = [f64; 3];

// H1A Tool validates collision vertices per axis in native world units.
const NATIVE_STRUCTURE_BOUND: f64 = 1500.;

fn validate_native_bsp_point(point: V) -> Result<()> {
    if let Some((axis, value)) = ["X", "Y", "Z"].into_iter().zip(point)
        .find(|(_, value)| !value.is_finite() || value.abs() > NATIVE_STRUCTURE_BOUND)
    {
        return invalid(format!("Native BSP coordinate {axis} {value:+.2} exceeds Halo Tool’s ±{NATIVE_STRUCTURE_BOUND:.0} world-unit bound"));
    }
    Ok(())
}
const MAX_INPUT_TRIANGLES: usize = 100_000;
const MAX_OUTPUT_TRIANGLES: usize = 150_000;
/// Optional second passage in Spark metadata, never an invented Halo tag field.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InfantryTunnel {
    pub points: Vec<V>,
    pub width: f32,
    pub height: f32,
    pub shader_path: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BspAssembly {
    pub schema_version: u32,
    /// The original Atlas frame at the start of a merged native world.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub atlas_origin: Option<crate::megaworld::LayoutRegion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub atlas_from_region_id: Option<String>,
    pub donor_project_id: String,
    pub donor_title: String,
    pub donor_source: Source,
    /// Explicit matching editable tags for donor materials and their dependencies.
    pub donor_tags_directory: PathBuf,
    pub donor_bsp_index: usize,
    #[serde(default, skip_serializing_if = "is_zero_index")]
    pub base_bsp_index: usize,
    #[serde(default, skip_serializing_if = "is_false")]
    pub separate_native_bsps: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub preserve_donor_bsp: bool,
    /// Rebuild the inherited connector in place with its original switch volumes.
    #[serde(default, skip_serializing_if = "is_false")]
    pub rebuild_native_connector: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub restore_donor_sky_portals: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outdoor_sky_split: Option<f64>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub tunnel_bake_fill: bool,
    /// Fit the connector floor across the two directional donor switches.
    #[serde(default, skip_serializing_if = "is_false")]
    pub directional_donor_landing: bool,
    /// Continue the authored floor where an enclosed passage meets native air.
    #[serde(default, skip_serializing_if = "is_false")]
    pub fit_passage_floor: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub include_donor_scenery: bool,
    pub translation: [f64; 3],
    pub yaw_degrees: f64,
    /// Floor centre points, in the destination map's native Z-up world units.
    pub tunnel_points: Vec<[f64; 3]>,
    pub tunnel_width: f32,
    pub tunnel_height: f32,
    pub tunnel_shader_path: String,
    #[serde(default, skip_serializing_if = "is_false")]
    pub open_road: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub infantry_tunnel: Option<InfantryTunnel>,
    /// Open ridge route in optional authoring metadata; native source is rebuilt.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub high_ground: Option<InfantryTunnel>,
    #[serde(default, skip_serializing_if="Option::is_none")]
    pub terrain_seam: Option<TerrainSeam>,
    #[serde(default,skip_serializing_if="Vec::is_empty")]
    pub sections:Vec<SeamSection>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub arch_segments:Option<u8>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub visibility_zones: Vec<crate::bsp_visibility::VisibilityZone>,
    /// Ordered world-space boundaries reviewed against a native Tool diagnostic.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub native_seals: Vec<NativeSeal>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(untagged)]
pub enum NativeSeal {
    Flat(Vec<V>),
    Raised { vertices: [V; 3], lift: f64 },
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReviewedEntranceApron {
    pub points: [V; 2],
    pub width: f32,
    pub height: f32,
}

/// Reviewed collision changes for one rebuilt entrance. Coordinates use the
/// exported world frame so a diagnostic can be checked against its source.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReviewedEntranceRepair {
    #[serde(default)]
    pub seals: Vec<NativeSeal>,
    /// Recover exact structural faces that disappeared at a two-sided stock edge.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub stock_seam_faces: Vec<[V; 3]>,
    #[serde(default)]
    pub rear_floor_relief: f64,
    /// Fill a reviewed dip in the shared landing without moving stock terrain outside the mouth.
    #[serde(default)]
    pub level_floor_fill: f64,
    /// Keep a reviewed native mouth wall clear of a near-coincident collision edge.
    #[serde(default, skip_serializing_if = "is_zero_clearance")]
    pub mouth_side_allowance: f64,
    #[serde(default)]
    pub vehicle_ramp: Option<ReviewedEntranceRamp>,
    #[serde(default)]
    pub weld_edges: Vec<[V; 2]>,
    /// Split a reviewed sky seam at an existing stock vertex.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sky_edge_splits: Vec<[V; 3]>,
    /// Cut the already positioned, retained donor instead of reimporting its original source.
    #[serde(default, skip_serializing_if = "is_false")]
    pub use_retained_geometry: bool,
    /// A second level mouth in the same retained donor, in exported world coordinates.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub secondary_apron: Option<[V; 2]>,
    /// Additional approaches may have their own authored clearance.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub additional_aprons: Vec<ReviewedEntranceApron>,
    /// Re-emit the stock cluster boundaries when compiling a retained entrance.
    #[serde(default, skip_serializing_if = "is_false")]
    pub retain_stock_portals: bool,
    /// Review an existing cut against the rebuilt room on its original native plane.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub reclip_stock_portals: Vec<Vec<usize>>,
    /// Offset a reviewed visibility plane off a coincident solid without moving the solid.
    #[serde(default, skip_serializing_if = "is_zero_clearance")]
    pub reclip_plane_offset: f64,
    /// Merge partitions only across an unflagged cut whose stock environment matches.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub merge_stock_portals: Vec<usize>,
    /// Keep visibility cuts at native environment boundaries only.
    #[serde(default, skip_serializing_if = "is_false")]
    pub keep_environment_portals: bool,
    /// Emit bounded overlapping source cuts for specific stock portal fragments.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pad_stock_portals: Vec<usize>,
    /// Limit reviewed portal padding to sides not shared with existing cuts.
    #[serde(default, skip_serializing_if = "is_false")]
    pub preserve_stock_portal_boundaries: bool,
    /// Avoid a whole-shell tolerance pass when original visibility cuts are being replayed.
    #[serde(default, skip_serializing_if = "is_false")]
    pub preserve_stock_shell_precision: bool,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReviewedEntranceRamp {
    pub lower_station: f64,
    pub upper_station: f64,
    pub lower_floor: f64,
}

impl ReviewedEntranceRamp {
    fn floor_sections(self, center: V, forward: V) -> Result<[V; 2]> {
        let run = self.upper_station - self.lower_station;
        let rise = center[2] - self.lower_floor;
        if !(-24. ..=-5.).contains(&self.lower_station) || !(-4. ..=-2.4).contains(&self.upper_station)
            || !(0.05..=4.).contains(&rise) || rise > 0.25 * run {
            return invalid("Vehicle ramp needs a measured lower floor and an approach grade at or below 25 percent before the switch landing");
        }
        let mut lower = add(center, mul(forward, self.lower_station));
        lower[2] = self.lower_floor;
        Ok([lower, add(center, mul(forward, self.upper_station))])
    }
}

impl NativeSeal {
    fn vertices(&self) -> &[V] {
        match self { Self::Flat(vertices) => vertices, Self::Raised { vertices, .. } => vertices }
    }
}

fn is_false(value: &bool) -> bool { !*value }
fn is_zero_clearance(value: &f64) -> bool { *value == 0. }
fn is_zero_index(value: &usize) -> bool { *value == 0 }
impl BspAssembly {
    pub fn matches_inherited_connector(&self, prior: &Self) -> bool {
        prior.preserve_donor_bsp && prior.base_bsp_index == self.base_bsp_index
            && prior.donor_source.sha256 == self.donor_source.sha256
            && prior.donor_bsp_index == self.donor_bsp_index && prior.translation == self.translation
            && prior.yaw_degrees == self.yaw_degrees
    }

    pub fn validate(&self) -> Result<()> {
        if let Some(origin) = &self.atlas_origin {
            crate::megaworld::Layout { schema_version: 1, regions: vec![origin.clone()], extraction: Default::default() }.validate()?;
        }
        if self.schema_version != 1 || self.donor_bsp_index > 15 || self.base_bsp_index > 15
            || (!self.separate_native_bsps && self.base_bsp_index != 0) || self.donor_title.len() > 256
        {
            return invalid("Unsupported BSP assembly");
        }
        if self.rebuild_native_connector && (!self.separate_native_bsps || !self.preserve_donor_bsp) {
            return invalid("Replacing a compiled connector requires the preserved BSP layout");
        }
        uuid::Uuid::parse_str(&self.donor_project_id)
            .map_err(|_| SparkError::Invalid("Invalid donor project identity".into()))?;
        if self.donor_source.sha256.len() != 64
            || !self
                .donor_source
                .sha256
                .bytes()
                .all(|b| b.is_ascii_hexdigit())
        {
            return invalid("Donor source SHA-256 is required");
        }
        if self
            .translation
            .iter()
            .any(|x| !x.is_finite() || x.abs() > 2048.)
            || !self.yaw_degrees.is_finite()
            || self.yaw_degrees.abs() > 360.
        {
            return invalid("Invalid BSP transform");
        }
        if !(0.8..=16.).contains(&self.tunnel_width)
            || !(1.0..=16.).contains(&self.tunnel_height)
            || !(2..=16).contains(&self.tunnel_points.len())
        {
            return invalid(
                "Tunnel needs 2-16 floor points, width 0.8-16 and height 1-16 world units",
            );
        }
        if self.separate_native_bsps { self.validate_partition_route()?; }
        if self.preserve_donor_bsp && (!self.separate_native_bsps || self.yaw_degrees != 0. || !self.native_seals.is_empty()) {
            return invalid("An intact donor requires separate BSPs, translation without yaw, and no boundary seals");
        }
        if self.tunnel_bake_fill && (!self.preserve_donor_bsp || self.open_road) {
            return invalid("Tunnel bake lighting requires an enclosed connector between intact BSPs");
        }
        if self.fit_passage_floor && (self.open_road || self.separate_native_bsps) {
            return invalid("Fitted passage floors require a combined, enclosed tunnel");
        }
        if self.directional_donor_landing && (!self.preserve_donor_bsp || self.open_road) {
            return invalid("Directional landing requires an enclosed connector with the donor BSP intact");
        }
        if self.sections.len()>8||self.arch_segments.is_some_and(|n|!(2..=12).contains(&n))||self.arch_segments.is_some()&&(self.open_road||self.terrain_seam.is_some()) {
            return invalid("Choose at most eight seam sections; an enclosed arch needs 2-12 roof segments");
        }
        if self.native_seals.len() > 8 || self.native_seals.iter().any(|seal| {
            let vertices = seal.vertices();
            !matches!(vertices.len(), 3 | 4)
                || vertices.iter().flatten().any(|p| !p.is_finite() || p.abs() > 2048.)
                || matches!(seal, NativeSeal::Raised { lift, .. } if !(0.002..=0.25).contains(&lift.abs()))
        }) {
            return invalid("Use up to eight native seals. Flat seals take three or four vertices. Raised seals take three vertices and an offset of 0.002 to 0.25 world units in either direction.");
        }
        let mut section_ids=BTreeSet::new();
        for section in &self.sections {
            uuid::Uuid::parse_str(&section.id).map_err(|_|SparkError::Invalid("Invalid seam section identity".into()))?;
            if !section_ids.insert(&section.id)||section.name.trim().is_empty()||section.name.len()>60||section.name.chars().any(char::is_control) {return invalid("Seam sections need unique IDs and a short readable name");}
            let mut route=self.section_plan(section);route.sections.clear();route.validate()?;
        }
        let mut total = 0.;
        for p in &self.tunnel_points {
            if p.iter().any(|x| !x.is_finite() || x.abs() > 2048.) {
                return invalid("Tunnel points exceed the supported world bounds");
            }
        }
        for pair in self.tunnel_points.windows(2) {
            let d = sub(pair[1].map(f64::from), pair[0].map(f64::from));
            let horizontal = d[0].hypot(d[1]);
            if horizontal < 0.5 || d[2].abs() / horizontal > 0.35 {
                return invalid("Tunnel segments need at least 0.5 world units and a walkable slope of at most 19 degrees");
            }
            total += horizontal;
        }
        if total > 1000. {
            return invalid("Tunnel length exceeds 1000 world units");
        }
        safe_relative(&self.tunnel_shader_path)?;
        if self.tunnel_shader_path.len() > 200 {
            return invalid("Tunnel shader path is too long");
        }
        crate::bsp_visibility::validate(&self.visibility_zones, &self.tunnel_points)?;
        if self.outdoor_sky_split.is_some_and(|fraction|
            !(0.05..=0.95).contains(&fraction) || !self.open_road || self.terrain_seam.is_none()
                || self.tunnel_points.len() != 2 || self.separate_native_bsps || self.preserve_donor_bsp)
        {
            return invalid("Outdoor sky splits require a straight combined terrain seam and a cut between 5% and 95%");
        }
        if self.restore_donor_sky_portals && (self.separate_native_bsps || self.preserve_donor_bsp) {
            return invalid("Restore donor sky portals applies to combined BSP geometry");
        }
        if self.open_road && (self.tunnel_width < 3. || self.tunnel_height < 3.) {
            return invalid("An open road needs at least 3 world units of width and clear height; vehicle handling still requires a game test");
        }
        if let Some(seam) = &self.terrain_seam { seam.validate(self)?; }
        if let Some(infantry) = &self.infantry_tunnel {
            let route = self.infantry_plan(infantry);
            route.validate().map_err(|e| SparkError::Invalid(format!("Infantry tunnel: {e}")))?;
            if route.tunnel_points == self.tunnel_points {
                return invalid("The infantry tunnel needs a distinct route; move its bends or entrances away from the road");
            }
        }
        if let Some(ridge) = &self.high_ground {
            let route = self.high_ground_plan(ridge);
            route.validate().map_err(|e| SparkError::Invalid(format!("High-ground route: {e}")))?;
            if route.tunnel_points == self.tunnel_points || self.infantry_tunnel.as_ref().is_some_and(|t|t.points == ridge.points) {
                return invalid("The high-ground route needs its own canyon-top floor points, separate from the lower passages");
            }
        }
        Ok(())
    }
    fn validate_partition_route(&self) -> Result<()> {
        let allows_bends = self.preserve_donor_bsp && !self.open_road;
        if self.donor_bsp_index != 0 || (!allows_bends && self.tunnel_points.len() != 2)
            || (self.open_road && !self.preserve_donor_bsp)
            || self.terrain_seam.is_some()
            || (self.arch_segments.is_some() && !self.preserve_donor_bsp)
            || self.infantry_tunnel.is_some() || self.high_ground.is_some()
            || !self.sections.is_empty() || !self.visibility_zones.is_empty()
        {
            return invalid("Separate native BSPs require a single-BSP donor and no custom portal cuts. Bends and open bridges require Preserve donor BSP; bridges stay straight.");
        }
        if self.open_road && (self.tunnel_width < 6. || self.tunnel_height < 4.) {
            return invalid("An intact land bridge needs at least six world units of width and four of clearance");
        }
        let end = *self.tunnel_points.last().unwrap();
        if horizontal_run(self.tunnel_points[0], end) < 12. {
            return invalid("Allow at least twelve world units for separate corridor caps and switch volumes");
        }
        Ok(())
    }
    fn infantry_plan(&self, tunnel: &InfantryTunnel) -> Self {
        let mut route = self.clone();
        route.infantry_tunnel = None; route.high_ground = None; route.open_road = false; route.terrain_seam=None;route.sections.clear();route.arch_segments=None;
        route.tunnel_points = tunnel.points.clone(); route.tunnel_width = tunnel.width;
        route.tunnel_height = tunnel.height; route.tunnel_shader_path = tunnel.shader_path.clone();
        route.visibility_zones.clear(); route.native_seals.clear();
        route.outdoor_sky_split = None;
        route.fit_passage_floor = false;
        route
    }
    fn high_ground_plan(&self, ridge: &InfantryTunnel) -> Self {
        let mut route = self.infantry_plan(ridge); route.open_road = true; route
    }
    fn section_plan(&self,section:&SeamSection)->Self {
        let mut route=self.infantry_plan(&InfantryTunnel{points:section.points.clone(),width:section.width,height:section.height,shader_path:section.shader_path.clone()});
        route.open_road=section.open_road;route.arch_segments=section.arch_segments;route
    }
    pub fn route_label(&self,index:usize)->&str {
        if index==0{return "Primary connection";}let mut at=1;
        if self.infantry_tunnel.is_some(){if index==at{return "Infantry tunnel";}at+=1;}
        if self.high_ground.is_some(){if index==at{return "High-ground route";}at+=1;}
        self.sections.get(index-at).map(|section|section.name.as_str()).unwrap_or("Seam section")
    }
    /// Keep the first route's old representation/fingerprint when extras are absent.
    pub fn connection_routes(&self) -> Vec<Self> {
        let mut primary = self.clone(); primary.infantry_tunnel = None; primary.high_ground = None;primary.sections.clear();
        let mut routes = vec![primary];
        if let Some(tunnel) = &self.infantry_tunnel { routes.push(self.infantry_plan(tunnel)); }
        if let Some(ridge) = &self.high_ground { routes.push(self.high_ground_plan(ridge)); }
        routes.extend(self.sections.iter().map(|section|self.section_plan(section)));
        routes
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssemblyMaterial {
    pub name: String,
    pub source: usize,
    pub shader_path: Option<String>,
    pub shader_class: Option<String>,
    pub flags: u8,
    pub collision_only: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteClearance {
    pub label: String,
    pub width: f32,
    pub clear_height: f32,
    pub walk_samples: usize,
    #[serde(default)]
    pub lateral_samples: usize,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssemblyReport {
    pub input_triangles: usize,
    pub output_triangles: usize,
    #[serde(default)]
    pub connector_triangles: usize,
    pub generated_uv_faces: usize,
    pub walk_samples: usize,
    pub portal_count: usize,
    #[serde(default)]
    pub route_clearance: Vec<RouteClearance>,
    #[serde(default)]
    pub donor_scenery: usize,
    pub warnings: Vec<String>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssemblySourceIssue {
    pub triangle: usize,
    pub material: String,
    pub center: V,
    pub vertices: [V; 3],
    pub reason: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overlaps_triangle: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overlapping_vertices: Option<[V; 3]>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssemblySourcePreflight {
    pub blocked_faces: usize,
    pub lighting_risks: usize,
    pub facing_risks: usize,
    pub facing_examples: Vec<AssemblySourceIssue>,
    pub overlap_check_incomplete: bool,
    pub lighting_examples: Vec<AssemblySourceIssue>,
    #[serde(skip)]
    pub(crate) narrow_terrain_materials: BTreeSet<usize>,
    pub examples: Vec<AssemblySourceIssue>,
}

impl AssemblySourcePreflight {
    pub(crate) fn require_buildable(&self) -> Result<()> {
        if let Some(issue) = self.examples.first() {
            let other = issue.overlaps_triangle.map_or_else(String::new, |id| format!(" with triangle {id}"));
            return invalid(format!(
                "Join BSP source preflight found {} blocked faces. Triangle {} ({}) at ({:.3}, {:.3}, {:.3}): {}{}. Inspect the connection preview and adjust the join before building.",
                self.blocked_faces, issue.triangle, issue.material,
                issue.center[0], issue.center[1], issue.center[2], issue.reason, other
            ));
        }
        if self.overlap_check_incomplete {
            return invalid("Join BSP source overlap review reached its search limit. Split the connection into smaller joins before building.");
        }
        Ok(())
    }
}

pub struct AssemblyGeometry {
    pub mesh: MeshData,
    pub materials: Vec<AssemblyMaterial>,
    pub triangle_materials: Vec<usize>,
    pub exact_sky_portals: Vec<Vec<V>>,
    pub report: AssemblyReport,
}
// The test runs on positions rounded to JMS precision. A shared edge or vertex
// has zero intersection area, even when the faces have opposite winding.
const PREFLIGHT_PLANE_EPSILON: f64 = 2.0e-8;
const PREFLIGHT_OVERLAP_BUDGET: usize = 4_000_000;
const PREFLIGHT_BROAD_PHASE_BUDGET: usize = 32_000_000;

fn preflight_face_bounds(face: [V; 3]) -> (V, V) {
    (
        std::array::from_fn(|k| face[0][k].min(face[1][k]).min(face[2][k])),
        std::array::from_fn(|k| face[0][k].max(face[1][k]).max(face[2][k])),
    )
}

fn coplanar_overlap(face: [V; 3], normal: V, other: [V; 3], other_normal: V,
    polygon: &mut Vec<V>, clipped: &mut Vec<V>) -> bool {
    if dot(normal, other_normal).abs() < 1. - 1e-12
        || other.iter().any(|&p| dot(normal, sub(p, face[0])).abs() > PREFLIGHT_PLANE_EPSILON)
        || face.iter().any(|&p| dot(other_normal, sub(p, other[0])).abs() > PREFLIGHT_PLANE_EPSILON)
    {
        return false;
    }
    polygon.clear();
    polygon.extend(other);
    for edge in 0..3 {
        let start = face[edge];
        let inward = cross(normal, sub(face[(edge + 1) % 3], start));
        clip_connector_face(polygon, clipped, |p| dot(inward, sub(p, start)));
    }
    let Some((&first, rest)) = polygon.split_first() else { return false; };
    let double_area: f64 = rest.windows(2)
        .map(|edge| dot(normal, cross(sub(edge[0], first), sub(edge[1], first))))
        .sum();
    let perimeter: f64 = polygon.iter().zip(polygon.iter().cycle().skip(1))
        .map(|(&a, &b)| { let edge = sub(a, b); dot(edge, edge).sqrt() }).sum();
    double_area.abs() > perimeter * PREFLIGHT_PLANE_EPSILON
}

// JMS writes world positions as centimeters with six decimal places.
pub(crate) fn native_export_point(point: V) -> V {
    point.map(|coordinate| {
        // JMS writes six decimal places in centimeters. Tool reads those
        // centimeters as floats, so two distinct mesh coordinates may merge.
        let centimeters = (f64::from(coordinate as f32) * 1e8).round_ties_even() / 1e6;
        f64::from(centimeters as f32) / 100.
    })
}

fn triangle_area_normal([a, b, c]: [V; 3]) -> V {
    cross(sub(b, a), sub(c, a))
}

impl AssemblyGeometry {
    /// Check the precision passed to Tool, before namespace extraction or compilation.
    /// Collision and render layers can intentionally cover the same footprint.
    pub fn source_preflight(&self) -> Result<AssemblySourcePreflight> {
        let mesh = &self.mesh;
        let vertices = mesh.positions.len() / 3;
        if mesh.positions.len() != vertices * 3
            || mesh.normals.len() != vertices * 3
            || mesh.uvs.len() != vertices * 2
            || mesh.indices.len() != self.triangle_materials.len() * 3
            || mesh.indices.iter().any(|&index| index as usize >= vertices)
            || self.triangle_materials.iter().any(|&slot| slot >= self.materials.len())
            || mesh.positions.iter().chain(&mesh.normals).any(|value| !value.is_finite())
        {
            return invalid("Join BSP source has invalid geometry attributes");
        }

        let mut report = AssemblySourcePreflight::default();
        let mut collision_faces = BTreeSet::new();
        let mut overlap_faces = Vec::new();
        let mut overlap_sources = Vec::new();
        let mut lighting_examples = Vec::new();
        for (triangle, (ids, &slot)) in mesh.indices.chunks_exact(3)
            .zip(&self.triangle_materials).enumerate()
        {
            let material = &self.materials[slot];
            let points: [V; 3] = std::array::from_fn(|corner| {
                let start = ids[corner] as usize * 3;
                native_export_point(std::array::from_fn(|axis| mesh.positions[start + axis].into()))
            });
            let [a, b, c] = points;
            let ab = sub(b, a);
            let ac = sub(c, a);
            let bc = sub(c, b);
            let area_normal = triangle_area_normal(points);
            let twice_area = dot(area_normal, area_normal).sqrt();
            let uv: [[f64; 2]; 3] = std::array::from_fn(|corner| {
                let start = ids[corner] as usize * 2;
                std::array::from_fn(|axis| {
                    (f64::from(mesh.uvs[start + axis]) * 1e6).round() / 1e6
                })
            });

            let solid = material.collision_only || material.name == "+sky";
            let terrain = material.name.starts_with("gster") && material.shader_path.is_some();
            let entrance = material.shader_class.as_deref() == Some("senv") && material.flags & 1 == 0
                && (material.name.starts_with("gsstock") || material.name.starts_with("gsmouth"));
            let mut lighting_risk = None;
            let reason = if uv.iter().flatten().any(|value| !value.is_finite()) {
                Some("a UV coordinate is invalid")
            } else if twice_area == 0. {
                Some("triangle collapses at native export precision")
            } else if solid {
                let mut footprint = points.map(|point| {
                    point.map(|coordinate| (coordinate * 1e8).round() as i64)
                });
                footprint.sort_unstable();
                (!collision_faces.insert(footprint)).then_some("coincident coplanar collision faces")
            } else if terrain || entrance {
                // Tool can reject thin clipped areas even when their collision and
                // source texture UVs are valid. Stock render charts stay advisory.
                let longest_edge = dot(ab, ab).max(dot(ac, ac)).max(dot(bc, bc)).sqrt();
                let [u, v, w] = uv;
                let uv_area = ((v[0] - u[0]) * (w[1] - u[1])
                    - (v[1] - u[1]) * (w[0] - u[0])).abs();
                let altitude = twice_area / longest_edge;
                let shortest_edge = dot(ab, ab).min(dot(ac, ac)).min(dot(bc, bc)).sqrt();
                let short_seam = shortest_edge <= 0.015 && altitude < 0.012
                    && altitude / longest_edge < 0.006;
                let narrow = short_seam || (altitude < 0.006 && uv_area < 1e-7)
                    || (entrance && altitude < 0.001 && altitude / longest_edge < 0.01);
                lighting_risk = (uv_area > 0. && narrow).then_some(altitude);
                (terrain && uv_area == 0.).then_some("terrain UVs collapse at native export precision")
            } else {
                None
            };
            // Some stock faces intentionally oppose their vertex normals.
            // Flag strong disagreement for review without rejecting the donor.
            if reason.is_none() && !solid && material.name.starts_with("gsstock")
                && ids.iter().all(|&id| {
                    let start = id as usize * 3;
                    let vertex_normal = std::array::from_fn(|axis| f64::from(mesh.normals[start + axis]));
                    let length = dot(vertex_normal, vertex_normal).sqrt();
                    length > 0. && dot(area_normal, vertex_normal) < -0.5 * twice_area * length
                })
            {
                report.facing_risks += 1;
                if report.facing_examples.len() < 8 {
                    report.facing_examples.push(AssemblySourceIssue {
                        triangle, material: material.name.clone(), center: mul(add(add(a, b), c), 1. / 3.),
                        vertices: points, reason: "copied stock face points against its vertex normals",
                        overlaps_triangle: None, overlapping_vertices: None,
                    });
                }
            }
            if reason.is_none() && (solid || terrain) {
                overlap_faces.push(points);
                overlap_sources.push((triangle, solid, mul(area_normal, 1. / twice_area)));
            }
            if let Some(altitude) = lighting_risk {
                report.lighting_risks += 1;
                if terrain && material.shader_class.as_deref() == Some("senv") {
                    report.narrow_terrain_materials.insert(self.triangle_materials[triangle]);
                }
                let position = lighting_examples.partition_point(|(previous, _)| *previous <= altitude);
                if position < 8 {
                    lighting_examples.insert(position, (altitude, AssemblySourceIssue {
                        triangle, material: material.name.clone(),
                        center: mul(add(add(a, b), c), 1. / 3.),
                        vertices: points,
                        reason: "thin render chart may fail native lighting",
                        overlapping_vertices: None,
                        overlaps_triangle: None,
                    }));
                    lighting_examples.truncate(8);
                }
            }
            if let Some(reason) = reason {
                report.blocked_faces += 1;
                if report.examples.len() < 8 {
                    report.examples.push(AssemblySourceIssue {
                        triangle, material: material.name.clone(),
                        center: mul(add(add(a, b), c), 1. / 3.),
                        vertices: points, reason, overlaps_triangle: None, overlapping_vertices: None,
                    });
                }
            }
        }
        report.lighting_examples = lighting_examples.into_iter().map(|(_, issue)| issue).collect();
        // Stock render, portal and collision layers can deliberately coincide.
        // Compare solid faces with solid faces, and new terrain with new terrain.
        if overlap_faces.len() > 1 {
            let bounds = TriangleBounds::build(&overlap_faces, (0..overlap_faces.len()).collect());
            let face_bounds: Vec<_> = overlap_faces.iter().copied().map(preflight_face_bounds).collect();
            let mut budget = PREFLIGHT_OVERLAP_BUDGET;
            let mut broad_budget = PREFLIGHT_BROAD_PHASE_BUDGET;
            let (mut nearby, mut polygon, mut clipped) =
                (Vec::new(), Vec::with_capacity(6), Vec::with_capacity(6));
            'faces: for (index, &face) in overlap_faces.iter().enumerate().skip(1) {
                let (triangle, solid, normal) = overlap_sources[index];
                nearby.clear();
                let (low, high) = face_bounds[index];
                let low = low.map(|value| value - PREFLIGHT_PLANE_EPSILON);
                let high = high.map(|value| value + PREFLIGHT_PLANE_EPSILON);
                bounds.query(low, high, &mut nearby);
                let Some(remaining) = broad_budget.checked_sub(nearby.len()) else {
                    report.overlap_check_incomplete = true;
                    break;
                };
                broad_budget = remaining;
                let mut overlapping = None;
                for &other in &nearby {
                    let (_, other_solid, other_normal) = overlap_sources[other];
                    let (other_low, other_high) = face_bounds[other];
                    // A leaf query returns all its triangles. Charge precise
                    // checks only for distinct pairs that can be coplanar.
                    if other >= index || other_solid != solid
                        || (0..3).any(|k| other_high[k] < low[k] || other_low[k] > high[k])
                        || dot(normal, other_normal).abs() < 1. - 1e-12
                    {
                        continue;
                    }
                    let Some(remaining) = budget.checked_sub(1) else {
                        report.overlap_check_incomplete = true;
                        break 'faces;
                    };
                    budget = remaining;
                    if coplanar_overlap(face, normal, overlap_faces[other], other_normal, &mut polygon, &mut clipped) {
                        overlapping = Some(other);
                        break;
                    }
                }
                if let Some(other) = overlapping {
                    report.blocked_faces += 1;
                    if report.examples.len() < 8 {
                        let [a, b, c] = face;
                        report.examples.push(AssemblySourceIssue {
                            triangle, material: self.materials[self.triangle_materials[triangle]].name.clone(),
                            center: mul(add(add(a, b), c), 1. / 3.),
                            reason: if solid { "coplanar collision faces overlap" } else { "coplanar terrain faces overlap" },
                            vertices: face,
                            overlaps_triangle: Some(overlap_sources[other].0),
                            overlapping_vertices: Some(overlap_faces[other]),
                        });
                    }
                }
            }
        }
        Ok(report)
    }
}

/// The editor displays this same validated source mesh, using each original
/// map's shader IDs. It is not a compiled lightmap or gameplay receipt.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all="camelCase")]
pub struct AssemblyViewportSurface { pub source: usize, pub mesh: MeshData }
pub fn viewport_surfaces(geometry:&AssemblyGeometry,base:&MapInspection,donor:&MapInspection)->Result<Vec<AssemblyViewportSurface>> {
    if geometry.mesh.normals.len()!=geometry.mesh.positions.len()||geometry.mesh.uvs.len()*3!=geometry.mesh.positions.len()*2||geometry.triangle_materials.len()*3!=geometry.mesh.indices.len()||geometry.mesh.indices.iter().any(|i|*i as usize>=geometry.mesh.positions.len()/3){return invalid("Joined source preview has inconsistent native geometry attributes");}
    let mut result=vec![];
    for source in 0..2 {
        let inspection=if source==0 {base}else{donor};
        let mut mesh=MeshData{label:"Joined BSP source preview".into(),source:inspection.sha256.clone(),..Default::default()};
        let mut remap=BTreeMap::new();
        for (slot,material) in geometry.materials.iter().enumerate().filter(|(_,m)|m.source==source&&!m.collision_only&&m.shader_path.is_some()) {
            let tag=inspection.tags.iter().find(|t|Some(&t.class)==material.shader_class.as_ref()&&material.shader_path.as_ref().is_some_and(|p|t.path.replace('\\',"/").eq_ignore_ascii_case(&p.replace('\\',"/"))))
                .ok_or_else(||SparkError::Invalid(format!("Joined preview material has no verified native tag: {}",material.name)))?;
            let start=mesh.indices.len();
            for (triangle,ids) in geometry.mesh.indices.chunks_exact(3).enumerate().filter(|(i,_)|geometry.triangle_materials[*i]==slot) {
                let _=triangle;
                for id in ids {let mapped=*remap.entry(*id).or_insert_with(||{
                    let old=*id as usize;let next=(mesh.positions.len()/3) as u32;
                    mesh.positions.extend_from_slice(&geometry.mesh.positions[old*3..old*3+3]);
                    mesh.normals.extend_from_slice(&geometry.mesh.normals[old*3..old*3+3]);
                    mesh.uvs.extend_from_slice(&geometry.mesh.uvs[old*2..old*2+2]);next
                });mesh.indices.push(mapped);}
            }
            if mesh.indices.len()>start {mesh.material_ranges.push(maps::MeshMaterialRange{shader_permutation:0,shader_tag_id:tag.id,bsp_index:0,lightmap_index:0,lightmap_page:-1,has_lightmap_uvs:false,has_incident_radiosity:false,lightmap_bitmap_tag_id:None,index_start:start,index_count:mesh.indices.len()-start});}
        }
        if !mesh.indices.is_empty(){result.push(AssemblyViewportSurface{source,mesh});}
    }
    Ok(result)
}
fn sub(a: V, b: V) -> V {
    std::array::from_fn(|i| a[i] - b[i])
}
fn add(a: V, b: V) -> V {
    std::array::from_fn(|i| a[i] + b[i])
}
fn mul(a: V, s: f64) -> V {
    a.map(|x| x * s)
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
fn normal(a: V, b: V, c: V) -> V {
    let n = cross(sub(b, a), sub(c, a));
    mul(n, 1. / dot(n, n).sqrt().max(1e-20))
}
fn planar_uv(point: V, n: V) -> [f64; 2] {
    let axis = (0..3)
        .max_by(|a, b| n[*a].abs().total_cmp(&n[*b].abs()))
        .unwrap();
    match axis {
        0 => [point[1], point[2]],
        1 => [point[0], point[2]],
        _ => [point[0], point[1]],
    }
}
fn vertex(mesh: &MeshData, index: u32) -> V {
    std::array::from_fn(|i| mesh.positions[index as usize * 3 + i] as f64)
}
pub(crate) fn transform(p: V, translation: V, yaw: f64) -> V {
    let (s, c) = yaw.to_radians().sin_cos();
    add(
        [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]],
        translation,
    )
}
pub(crate) fn transform_facing(facing: f32, yaw: f64) -> f32 {
    ((f64::from(facing) + yaw.to_radians() + std::f64::consts::PI)
        .rem_euclid(std::f64::consts::TAU) - std::f64::consts::PI) as f32
}
fn checked(solid: Manifold, phase: &str) -> Result<Manifold> {
    if solid.status() != Error::NoError || solid.is_empty() {
        return invalid(format!("{phase} did not form a closed orientable world: {:?}. Repair the selected source geometry before building.",solid.status()));
    }
    if solid.num_tri() > MAX_OUTPUT_TRIANGLES {
        return invalid("BSP boolean exceeds the 150000-triangle output budget");
    }
    Ok(solid)
}
struct RenderTri {
    p: [V; 3],
    uv: [[f64; 2]; 3],
    n: V,
}
fn verify_region_merge_overlap(base: &Manifold, donor: &Manifold, token: &CancelToken) -> Result<()> {
    if !base.bounding_box().does_overlap_box(&donor.bounding_box()) {
        return Ok(());
    }
    let shared = base.boolean_with_engine_and_token(donor, OpType::Intersect, BooleanEngine::Auto, Some(token));
    if shared.status() != Error::NoError || shared.num_tri() > MAX_OUTPUT_TRIANGLES {
        return invalid("Could not verify the donor and base overlap. Separate the regions before joining.");
    }
    // Adjacent regions can touch. A positive intersection removes stock
    // boundary faces during union, even when the resulting mesh is manifold.
    let volume = shared.volume();
    if !volume.is_finite() || volume.abs() > 1e-6 {
        return invalid(format!("Base and donor BSP volumes intersect ({volume:.5} cubic world units). Move the donor clear and connect the regions with a passage."));
    }
    Ok(())
}

fn render_triangles(i: &MapInspection, index: usize) -> BTreeMap<u32, Vec<RenderTri>> {
    let mut out = BTreeMap::<u32, Vec<RenderTri>>::new();
    let Some(mesh) = &i.render_mesh else {
        return out;
    };
    for r in mesh.material_ranges.iter().filter(|r| r.bsp_index == index) {
        for ids in mesh.indices[r.index_start..r.index_start + r.index_count].chunks_exact(3) {
            let p = std::array::from_fn(|n| vertex(mesh, ids[n]));
            let uv = std::array::from_fn(|n| {
                std::array::from_fn(|k| {
                    mesh.uvs.get(ids[n] as usize * 2 + k).copied().unwrap_or(0.) as f64
                })
            });
            out.entry(r.shader_tag_id).or_default().push(RenderTri {
                n: normal(p[0], p[1], p[2]),
                p,
                uv,
            });
        }
    }
    out
}
fn render_shader_aliases(tags: &[maps::Tag], used: &BTreeSet<u32>) -> BTreeMap<u32,u32> {
    let references=|tag:&maps::Tag|{
        let mut values=tag.references.iter().map(|r|(r.label.clone(),r.class.clone(),r.target_id)).collect::<Vec<_>>();values.sort();values
    };
    let mut aliases=BTreeMap::new();
    for tag in tags.iter().filter(|t|!used.contains(&t.id)) {
        let path=tag.path.replace('\\',"/");
        let Some((parent,name))=path.rsplit_once('/') else {continue};
        let Some(material)=name.strip_prefix("pgs") else {continue};
        let terrain_alias=["ter0","ter1"].iter().any(|prefix|material.strip_prefix(prefix).and_then(|s|s.strip_suffix('x')).is_some_and(|s|s.len()==8&&s.bytes().all(|c|c.is_ascii_hexdigit())));
        let generated=terrain_alias || material.split_once('m').is_some_and(|(hash,index)|hash.len()==8&&hash.bytes().all(|c|c.is_ascii_hexdigit())&&index.strip_suffix('x').is_some_and(|v|!v.is_empty()&&v.bytes().all(|c|c.is_ascii_digit())))
            || ["tunnel","infantry","ridge"].iter().any(|prefix|material.strip_prefix(prefix).and_then(|v|v.strip_suffix('x')).is_some_and(|v|v.len()==8&&v.bytes().all(|c|c.is_ascii_hexdigit())));
        if !generated || !parent.ends_with("/materials") || !parent.rsplit('/').nth(1).is_some_and(|p|p.starts_with("gsbsp_")) || tag.shader_preview.is_none() {continue;}
        let target=format!("{parent}/{}",&name[1..]);
        if let Some(render)=tags.iter().find(|t|used.contains(&t.id)&&t.class==tag.class&&t.path.replace('\\',"/").eq_ignore_ascii_case(&target)) {
            if serde_json::to_value(&tag.shader_preview).ok()==serde_json::to_value(&render.shader_preview).ok() && references(tag)==references(render) {
                aliases.insert(tag.id,render.id);
            }
        }
    }
    aliases
}
fn bary(p: V, t: &RenderTri) -> Option<[f64; 3]> {
    let a = sub(t.p[1], t.p[0]);
    let b = sub(t.p[2], t.p[0]);
    let c = sub(p, t.p[0]);
    let aa = dot(a, a);
    let ab = dot(a, b);
    let bb = dot(b, b);
    let denominator = aa * bb - ab * ab;
    if denominator.abs() < 1e-15 {
        return None;
    }
    let v = (bb * dot(c, a) - ab * dot(c, b)) / denominator;
    let w = (aa * dot(c, b) - ab * dot(c, a)) / denominator;
    Some([1. - v - w, v, w])
}
fn nearest_terrain_chart(charts: &[RenderTri], center: V, surface_normal: V) -> Option<&RenderTri> {
    charts.iter()
        .filter(|chart| chart.n[2].abs() >= 0.55 && (surface_normal[2].abs() < 0.5 || dot(surface_normal, chart.n).abs() > 0.8))
        .filter_map(|chart| {
            let delta = sub(center, mul(add(add(chart.p[0], chart.p[1]), chart.p[2]), 1. / 3.));
            bary(center, chart).map(|_| (dot(delta, delta), chart))
        })
        .min_by(|a, b| a.0.total_cmp(&b.0))
        .map(|(_, chart)| chart)
}

fn source_solid(
    i: &MapInspection,
    mesh: &MeshData,
    faces: &[CollisionFace],
    index: usize,
    source: usize,
    translation: V,
    yaw: f64,
    terrain_shader: Option<&str>,
    materials: &mut Vec<AssemblyMaterial>,
    fallbacks: &mut usize,
) -> Result<Manifold> {
    let mut source_mesh = source_solid_mesh(i, mesh, faces, index, source, translation, yaw, terrain_shader, materials, fallbacks)?;
    source_mesh.merge();
    checked(Manifold::from_mesh_gl64_robust(&source_mesh), "Source BSP import")
}

fn source_solid_mesh(
    i: &MapInspection,
    mesh: &MeshData,
    faces: &[CollisionFace],
    index: usize,
    source: usize,
    translation: V,
    yaw: f64,
    terrain_shader: Option<&str>,
    materials: &mut Vec<AssemblyMaterial>,
    fallbacks: &mut usize,
) -> Result<MeshGL64> {
    let part = mesh
        .parts
        .get(index)
        .ok_or_else(|| SparkError::Invalid("Selected BSP no longer exists".into()))?;
    if part.index_count / 3 > MAX_INPUT_TRIANGLES {
        return invalid("A selected BSP exceeds 100000 collision triangles");
    }
    let renders = render_triangles(i, index);
    let render_aliases=render_shader_aliases(&i.tags,&renders.keys().copied().collect());
    let mut slots = BTreeMap::new();
    let mut gl = MeshGL64 {
        num_prop: 5,
        ..Default::default()
    };
    for (offset, ids) in mesh.indices[part.index_start..part.index_start + part.index_count]
        .chunks_exact(3)
        .enumerate()
    {
        let face = &faces[part.index_start / 3 + offset];
        let p: [V; 3] = std::array::from_fn(|n| vertex(mesh, ids[n]));
        let n = normal(p[0], p[1], p[2]);
        if dot(n, n) < 0.5 {
            continue;
        }
        let slot = *slots.entry((face.shader, face.flags)).or_insert_with(|| {
            let slot = materials.len();
            let tag = face
                .shader
                .and_then(|id| i.tags.iter().find(|t| t.id == id));
            materials.push(AssemblyMaterial {
                name: if tag.is_none() {
                    "+sky".into()
                } else {
                    format!("gs{}m{}x", &i.sha256[..8], slot)
                },
                source,
                shader_path: tag.map(|t| t.path.clone()),
                shader_class: tag.map(|t| t.class.clone()),
                flags: face.flags,
                collision_only: false,
            });
            slot
        });
        if face.shader.is_some() && materials[slot].shader_path.is_none() {
            return invalid("A BSP collision shader has no indexed source tag");
        }
        let center = mul(add(add(p[0], p[1]), p[2]), 1. / 3.);
        let render_charts = face.shader.and_then(|id| renders.get(render_aliases.get(&id).unwrap_or(&id)));
        let chosen = render_charts.and_then(|rows| {
                rows.iter()
                    .filter(|t| {
                        dot(n, t.n).abs() > 0.99 && dot(sub(center, t.p[0]), t.n).abs() < 0.025
                    })
                    .filter_map(|t| {
                        bary(center, t).map(|b| {
                            (
                                t,
                                b.iter().map(|v| (-v).max(0.)).sum::<f64>()
                                    + dot(
                                        sub(center, mul(add(add(t.p[0], t.p[1]), t.p[2]), 1. / 3.)),
                                        sub(center, mul(add(add(t.p[0], t.p[1]), t.p[2]), 1. / 3.)),
                                    ) * 1e-7,
                            )
                        })
                    })
                    .min_by(|a, b| a.1.total_cmp(&b.1))
                    .map(|v| v.0)
            });
        // An unmatched collision triangle on the selected landscape shader
        // still needs the source UV scale. A unit chart repeats the whole
        // original terrain image across newly exposed pieces of the slope.
        let terrain_chart = if chosen.is_none() && terrain_shader.is_some_and(|expected| {
            materials[slot].shader_path.as_ref().is_some_and(|path|
                path.replace('\\', "/").eq_ignore_ascii_case(&expected.replace('\\', "/")))
        }) {
            render_charts.and_then(|charts| nearest_terrain_chart(charts, center, n))
        } else {
            None
        };
        if chosen.is_none() && terrain_chart.is_none() && face.shader.is_some() {
            *fallbacks += 1;
        }
        let first = gl.num_vert() as u64;
        for point in p {
            let uv = chosen
                .and_then(|t| {
                    bary(point, t).map(|b| {
                        std::array::from_fn::<_, 2, _>(|k| (0..3).map(|j| b[j] * t.uv[j][k]).sum())
                    })
                })
                .map_or_else(
                    || terrain_chart.map_or_else(|| Ok(planar_uv(point, n)), |chart| terrain::ridge_uv(point, n, chart)),
                    Ok,
                )?;
            let world = transform(point, translation, yaw);
            validate_native_bsp_point(world)?;
            gl.vert_properties.extend(world);
            gl.vert_properties.extend(uv);
        }
        if dot(n, face.normal.map(f64::from)) >= 0. {
            gl.tri_verts.extend([first, first + 2, first + 1]);
        } else {
            gl.tri_verts.extend([first, first + 1, first + 2]);
        }
        gl.face_id.push(slot as u64);
    }
    Ok(gl)
}
pub(crate) fn tunnel_sides(points: &[V], width: f64) -> Result<Vec<V>> {
    if points.len() < 2 || !width.is_finite() || width <= 0. {
        return invalid("Passage needs at least two floor points and a positive width");
    }
    let mut sides = Vec::with_capacity(points.len() - 1);
    for pair in points.windows(2) {
        let d = sub(pair[1], pair[0]);
        let length = d[0].hypot(d[1]);
        if !length.is_finite() || length < 1e-6 {
            return invalid("Passage floor points must have distinct horizontal positions");
        }
        sides.push([-d[1] / length, d[0] / length, 0.]);
    }
    let mut result=vec![mul(sides[0],width/2.)];
    for pair in sides.windows(2) {
        let direction=add(pair[0],pair[1]);let denominator=dot(direction,pair[0]);
        if denominator<0.125 {return invalid("Tunnel bend is too sharp; spread the turn over additional floor points");}
        result.push(mul(direction,width/2./denominator));
    }
    result.push(mul(*sides.last().unwrap(), width / 2.));
    for (index, (pair, miter)) in points.windows(2).zip(result.windows(2)).enumerate() {
        let run = sub(pair[1], pair[0]);
        let direction = horizontal_direction(pair);
        let rail_shift = dot(sub(miter[1], miter[0]), direction).abs();
        if dot(run, direction) - rail_shift <= 0.002 {
            return invalid(format!("Passage segment {} folds inside its bend. Move the floor points farther apart or reduce the width.", index + 1));
        }
    }
    Ok(result)
}
#[cfg(test)]
fn tunnel_solid(a: V, b: V, side_a: V, side_b: V, height: f64, material: usize) -> Result<Manifold> {
    passage_solid(a, b, side_a, side_b, height, material, None)
}
const LEVEL_PASSAGE_TRIANGLES: [[usize; 3]; 12] = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
    [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
];

fn passage_corners(a: V, b: V, side_a: V, side_b: V, height: f64) -> [V; 8] {
    let up = [0., 0., height];
    [
        sub(a, side_a),
        add(a, side_a),
        add(b, side_b),
        sub(b, side_b),
        add(sub(a, side_a), up),
        add(add(a, side_a), up),
        add(add(b, side_b), up),
        add(sub(b, side_b), up),
    ]
}

fn passage_floor_needs_center(points: &[V]) -> bool {
    dot(sub(points[3], points[0]), normal(points[0], points[1], points[2])).abs() > 1e-7
}

fn mitered_connector_floor(points: &[V], sides: &[V]) -> Result<Vec<crate::bsp_clearance::ConnectorFloor>> {
    use crate::bsp_clearance::ConnectorFloor;
    let mut faces = Vec::new();
    for (points, sides) in points.windows(2).zip(sides.windows(2)) {
        let [a, b] = [points[0], points[1]];
        let p = passage_corners(a, b, sides[0], sides[1], 0.);
        let direction = horizontal_direction(points);
        if dot(sub(p[3], p[0]), direction) <= 0.002 || dot(sub(p[2], p[1]), direction) <= 0.002 {
            return invalid("The inside wall folds at a tunnel bend. Move the floor points farther apart or soften the turn.");
        }
        let pieces = [[a, p[0], p[3]], [a, p[3], b], [a, b, p[2]], [a, p[2], p[1]]];
        let flat = [[p[0], p[2], p[1]], [p[0], p[3], p[2]]];
        let triangles = if passage_floor_needs_center(&p) { &pieces[..] } else { &flat[..] };
        for &triangle in triangles {
            faces.push(ConnectorFloor::new(triangle)?);
        }
    }
    Ok(faces)
}

fn passage_solid(a: V, b: V, side_a: V, side_b: V, height: f64, material: usize, sky: Option<usize>) -> Result<Manifold> {
    let points = passage_corners(a, b, side_a, side_b, height);
    let mut gl = MeshGL64 { num_prop: 5, ..Default::default() };
    append_passage_shell(&mut gl, points, [a, b], height, [true, true], passage_floor_needs_center(&points), material, sky);
    gl.merge();
    checked(Manifold::from_mesh_gl64(&gl), "Tunnel")
}

fn append_passage_shell(
    gl: &mut MeshGL64, points: [V; 8], center: [V; 2], height: f64, caps: [bool; 2], split: bool,
    material: usize, sky: Option<usize>,
) {
    let [a, b] = center;
    let up = [0., 0., height];
    let mut p = points.to_vec();
    // Graded miters keep the authored centerline. Neighboring panels use the same split at their shared section.
    let triangles=if split {
        p.extend([a,b,add(a,up),add(b,up)]);
        vec![8,0,3,8,3,9,8,9,2,8,2,1,
             10,7,4,10,11,7,10,6,11,10,5,6,
             0,8,10,0,10,4,8,1,5,8,5,10,
             1,2,6,1,6,5,
             2,9,11,2,11,6,9,3,7,9,7,11,
             3,0,4,3,4,7]
    } else {
        LEVEL_PASSAGE_TRIANGLES.into_iter().flatten().collect()
    };
    let (start_cap, end_cap) = if split { (8..12, 14..18) } else { (4..6, 8..10) };
    let floor_faces = if split { 4 } else { 2 };
    for (index, t) in triangles.chunks_exact(3).enumerate() {
        if (start_cap.contains(&index) && !caps[0]) || (end_cap.contains(&index) && !caps[1]) {
            continue;
        }
        let points = [p[t[0]], p[t[2]], p[t[1]]];
        let n = normal(points[0], points[1], points[2]);
        let first = gl.num_vert() as u64;
        for point in points {
            gl.vert_properties.extend(point);
            gl.vert_properties.extend(planar_uv(point, n));
        }
        gl.tri_verts.extend([first, first + 1, first + 2]);
        let face_material = if (floor_faces..2 * floor_faces).contains(&index) { sky.unwrap_or(material) } else { material };
        gl.face_id.push(face_material as u64);
    }
}
// A route volume joined into existing outdoor sky cannot raise its floor:
// it is already inside free space. Remove only the explicitly authored strip
// beneath the ridge, leaving a real supported surface and the lower routes.
fn support_route_floor(
    mut space:Manifold, route:&BspAssembly, material:usize,
    depth_for:impl Fn([V;2])->f64, token:Option<&CancelToken>, label:&str,
)->Result<Manifold>{
    let sides=tunnel_sides(&route.tunnel_points,route.tunnel_width as f64)?;
    for (index,pair) in route.tunnel_points.windows(2).enumerate(){
        let depth=depth_for([pair[0],pair[1]]);
        if !depth.is_finite()||depth<=0. {return invalid("Terrain support requires a verified lower source boundary");}
        let down=[0.,0.,-depth];
        let support=passage_solid(add(pair[0],down),add(pair[1],down),sides[index],sides[index+1],depth,material,None)?;
        space=checked(space.boolean_with_engine_and_token(&support,OpType::Subtract,BooleanEngine::Auto,token),label)?;
    }
    Ok(space)
}

fn support_high_ground(space:Manifold,route:&BspAssembly,material:usize,minimum:f64,token:Option<&CancelToken>)->Result<Manifold>{
    support_route_floor(space,route,material,|pair|pair[0][2].max(pair[1][2])-minimum,token,"Canyon-top terrain support")
}

// The tunnel is an air union. In a stock landing that air is already present,
// so cutting the route alone can leave a step down to the original lower floor.
fn fit_passage_floor(space:Manifold,route:&BspAssembly,material:usize,token:Option<&CancelToken>)->Result<Manifold>{
    support_route_floor(space,route,material,|_|0.75,token,"Continuous enclosed passage floor")
}
#[derive(Clone, Copy)]
enum PartitionEnd { Base, Donor }

struct PartitionRoute {
    start: V, end: V, cap_before: V, cap_after: V, overlap_before: V, overlap_after: V,
    separation_axis: V,
    donor_grade_start: Option<V>,
}

fn retained_grade_start(start: V, end: V) -> Option<V> {
    if (end[2] - start[2]).abs() <= 1e-6 { return None; }
    let delta = sub(end, start);
    let horizontal = delta[0].hypot(delta[1]);
    Some(add(start, [3. * delta[0] / horizontal, 3. * delta[1] / horizontal, 0.]))
}

fn donor_partition_points(first: V, grade_start: Option<V>, end: V) -> Vec<V> {
    std::iter::once(first).chain(grade_start).chain(std::iter::once(end)).collect()
}

/// Paired standard Halo trigger volumes in native world coordinates.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PartitionSwitch {
    pub name: String,
    pub geometry: maps::ScenarioLogicVolumeGeometry,
}

fn partition_switch(
    from: usize, to: usize, front: V, forward: V, width: f32, height: f32,
) -> PartitionSwitch {
    let sideways = [-forward[1], forward[0], 0.];
    let corner = add(front, mul(sideways, -f64::from(width) / 2.));
    PartitionSwitch {
        name: format!("bsp{from},{to}"),
        geometry: maps::ScenarioLogicVolumeGeometry {
            forward: forward.map(|x| x as f32), up: [0., 0., 1.],
            corner: [corner[0] as f32, corner[1] as f32, corner[2] as f32 - 0.2],
            dimensions: [0.9, width, height + 0.4],
        },
    }
}

pub struct PreservedConnector {
    pub geometry: AssemblyGeometry,
    pub rebuilt_entrance: Option<AssemblyGeometry>,
    pub rebuilt_donor_entrance: Option<AssemblyGeometry>,
    pub replacement_slots: Option<[usize; 2]>,
    pub retained_entrance_caps: [bool; 2],
    pub switches: [PartitionSwitch; 4],
    pub overlaps: [[V; 2]; 2],
}

pub struct PartitionedAssembly {
    pub base: Option<AssemblyGeometry>,
    pub donor: AssemblyGeometry,
    pub switches: [PartitionSwitch; 2],
    pub overlap: [V; 2],
    pub overlap_samples: usize,
    pub max_floor_delta: f64,
}

pub fn generate(
    base_path: &Path,
    base: &MapInspection,
    assembly: &BspAssembly,
    cancel: &AtomicBool,
) -> Result<AssemblyGeometry> {
    generate_end(base_path, base, assembly, cancel, None, &[]).map(|(geometry, _)| geometry)
}

fn generate_end(
    base_path: &Path, base: &MapInspection, assembly: &BspAssembly, cancel: &AtomicBool,
    partition: Option<(&PartitionRoute, PartitionEnd)>, inherited: &[BspAssembly],
) -> Result<(AssemblyGeometry, Option<Vec<f64>>)> {
    assembly.validate()?;
    if assembly.base_bsp_index >= base.mesh.parts.len()
        || (base.mesh.parts.len() != 1 && !matches!(partition, Some((_, PartitionEnd::Donor))))
    {
        return invalid("Choose an existing base BSP. A multi-BSP source can only receive a separate donor BSP.");
    }
    let mut donor = maps::inspect_map(
        &assembly.donor_source.preserved_path,
        assembly.donor_source.resource_directory.as_deref(),
    )?;
    if donor.sha256 != assembly.donor_source.sha256 {
        return invalid("Donor map bytes changed; preserve and select it again");
    }
    if donor.header.extended {
        return invalid(
            "OpenSauce BSP extensions need a compatible source conversion before MCC assembly",
        );
    }
    let donor_scenery = crate::bsp_scenery::plan(assembly, &donor)?.len();
    let (base_mesh, base_faces) = maps::collision_shell_source(base_path, base)?;
    let (donor_mesh, donor_faces) =
        maps::collision_shell_source(&assembly.donor_source.preserved_path, &donor)?;
    if donor.render_mesh.is_none() {
        donor.render_mesh = maps::render_bsp_source(
            &assembly.donor_source.preserved_path,
            &donor,
            assembly.donor_bsp_index,
        )
        .ok();
    }
    for section in &assembly.sections {
        seam_sections::validate_edges(section,&base.sha256,assembly)?;
        seam_sections::verify_rendered_edge(base_path,base,&section.edges[0])?;
        seam_sections::verify_rendered_edge(&assembly.donor_source.preserved_path,&donor,&section.edges[1])?;
    }
    let routes = assembly.connection_routes();
    for (index, route) in routes.iter().enumerate() {
        let label = assembly.route_label(index);
        verify_entrance(&base_mesh, &base_faces, assembly.base_bsp_index, [0.;3], 0., route.tunnel_points[0])
            .map_err(|e| SparkError::Invalid(format!("{label} entrance: {e}")))?;
        verify_entrance(&donor_mesh, &donor_faces, route.donor_bsp_index, route.translation,
            route.yaw_degrees, *route.tunnel_points.last().unwrap())
            .map_err(|e| SparkError::Invalid(format!("{label} exit: {e}")))?;
    }
    let mut route_geometry = assembly.clone();
    if let Some((seam, end)) = partition {
        route_geometry.tunnel_points = match end {
            PartitionEnd::Base => vec![seam.start, seam.cap_after],
            PartitionEnd::Donor => donor_partition_points(seam.cap_before, seam.donor_grade_start, seam.end),
        };
    }
    let routes = route_geometry.connection_routes();
    let mut materials = vec![];
    let mut generated_uv_faces = 0;
    let left = (!matches!(partition, Some((_, PartitionEnd::Donor)))).then(|| source_solid(
        base,
        &base_mesh,
        &base_faces,
        0,
        0,
        [0.; 3],
        0.,
        assembly.terrain_seam.as_ref().map(|seam| seam.base_shader_path.as_str()),
        &mut materials,
        &mut generated_uv_faces,
    )).transpose()?;
    let right = (!matches!(partition, Some((_, PartitionEnd::Base)))).then(|| source_solid(
        &donor,
        &donor_mesh,
        &donor_faces,
        assembly.donor_bsp_index,
        1,
        assembly.translation.map(f64::from),
        assembly.yaw_degrees as f64,
        assembly.terrain_seam.as_ref().map(|seam| seam.donor_shader_path.as_str()),
        &mut materials,
        &mut generated_uv_faces,
    )).transpose()?;
    let first_connector_material=materials.len();
    let mut passage_materials = vec![];
    for (index, route) in routes.iter().enumerate() {
        let material = materials.len();
        materials.push(AssemblyMaterial {
            name: format!("gs{}{}x",if index==0 {"tunnel".into()}else if assembly.route_label(index)=="Infantry tunnel" {"infantry".into()}else if assembly.route_label(index)=="High-ground route" {"ridge".into()}else{format!("section{index}")}, &base.sha256[..8]),
            source: 0, shader_path: Some(route.tunnel_shader_path.clone()), shader_class: Some("senv".into()),
            flags: 0, collision_only: false,
        });
        passage_materials.push(material);
    }
    let sky_material = if routes.iter().any(|route|route.open_road) {
        Some(materials.iter().position(|m| m.name == "+sky" && m.source == 0).unwrap_or_else(|| {
            let index = materials.len(); materials.push(AssemblyMaterial {name:"+sky".into(),source:0,
                shader_path:None,shader_class:None,flags:0,collision_only:false}); index
        }))
    } else { None };
    let terrain_ribbon=assembly.terrain_seam.as_ref().map(|_|terrain::Ribbon::new(base,&base_mesh,&base_faces,&donor,&donor_mesh,&donor_faces,assembly)).transpose()?;
    let terrain_materials=if let Some(seam)=&assembly.terrain_seam {
        let indices=[materials.len(),materials.len()+1];
        for (source,path) in [&seam.base_shader_path,&seam.donor_shader_path].into_iter().enumerate(){materials.push(AssemblyMaterial{name:format!("gster{}{}x",source,&base.sha256[..8]),source,shader_path:Some(path.clone()),shader_class:Some("senv".into()),flags:0,collision_only:false});}
        Some(indices)
    }else{None};
    let lowest_source=base_mesh.positions.chunks_exact(3).map(|p|p[2] as f64)
        .chain(donor_mesh.positions.chunks_exact(3).map(|p|p[2] as f64+assembly.translation[2])).fold(f64::INFINITY,f64::min);
    let started = Instant::now();
    let token = CancelToken::new();
    let complete = AtomicBool::new(false);
    let merged = std::thread::scope(|scope| -> Result<Manifold> {
        let token_ref = &token;
        let done = &complete;
        scope.spawn(move || {
            while !done.load(Ordering::Relaxed) {
                if cancel.load(Ordering::Relaxed) || started.elapsed() > Duration::from_secs(120) {
                    token_ref.cancel();
                    break;
                }
                std::thread::sleep(Duration::from_millis(20));
            }
        });
        let result = (|| {
            let (mut combined, right) = match (left, right) {
                (Some(left), right) => (left, right),
                (None, Some(right)) => (right, None),
                (None, None) => return invalid("No source BSP selected for rebuild"),
            };
            let right = if assembly.terrain_seam.is_some() {
                let right = right.ok_or_else(|| SparkError::Invalid("The terrain seam needs two regions".into()))?;
                Some(terrain::trim_donor(right, &donor, &donor_mesh, &donor_faces, assembly, sky_material.unwrap(), &token)?)
            } else { right };
            if assembly.terrain_seam.is_none() {
                if let Some(donor) = &right {
                    verify_region_merge_overlap(&combined, donor, &token)?;
                }
            }
            let mut road_support=None;
            if let (Some(ribbon),Some(slots))=(&terrain_ribbon,terrain_materials){
                let generated = ribbon.solid(assembly, slots, sky_material.unwrap())?;
                let generated = ribbon.preserve_teleporter_floors(generated, &combined, base_path, base,
                    &base_mesh, assembly.base_bsp_index, ([0.; 3],0.), slots[0], lowest_source - 1., &token,false)?;
                let donor_space = right.as_ref().ok_or_else(|| SparkError::Invalid("The terrain seam needs its stock donor".into()))?;
                let generated = ribbon.preserve_teleporter_floors(generated, donor_space, &assembly.donor_source.preserved_path, &donor,
                    &donor_mesh, assembly.donor_bsp_index, (assembly.translation,assembly.yaw_degrees), slots[1], lowest_source - 1., &token,false)?;
                if assembly.terrain_seam.as_ref().is_some_and(|seam|seam.grade_road) {
                    let support=ribbon.road_support(assembly,slots)?;
                    let support=ribbon.preserve_teleporter_floors(support,&combined,base_path,base,
                        &base_mesh,assembly.base_bsp_index,([0.;3],0.),slots[0],lowest_source-1.,&token,true)?;
                    road_support=Some(ribbon.preserve_teleporter_floors(support,donor_space,&assembly.donor_source.preserved_path,&donor,
                        &donor_mesh,assembly.donor_bsp_index,(assembly.translation,assembly.yaw_degrees),slots[1],lowest_source-1.,&token,true)?);
                }
                combined=checked(combined.boolean_with_engine_and_token(&generated,OpType::Add,BooleanEngine::Auto,Some(&token)),"Terrain seam join")?;
            }
            for (route_index,(route, material)) in routes.iter().zip(&passage_materials).enumerate() {
            if route_index==0 && terrain_ribbon.is_some(){continue;}
            let sides=tunnel_sides(&route.tunnel_points,route.tunnel_width as f64)?;
            for (index,pair) in route.tunnel_points.windows(2).enumerate() {
                let passage = if let Some(segments)=route.arch_segments {
                    seam_sections::arch_solid(pair[0],pair[1],sides[index],sides[index+1],route.tunnel_width as f64,route.tunnel_height as f64,segments,*material)?
                }else{passage_solid(
                    pair[0].map(f64::from),
                    pair[1].map(f64::from),
                    sides[index],
                    sides[index+1],
                    route.tunnel_height as f64,
                    *material,
                    if route.open_road { sky_material } else { None },
                )?};
                combined = checked(
                    combined.boolean_with_engine_and_token(
                        &passage,
                        OpType::Add,
                        BooleanEngine::Auto,
                        Some(&token),
                    ),
                    "Tunnel join",
                )?;
            }
            }
            let mut united = if let Some(right) = right {
                checked(combined.boolean_with_engine_and_token(
                    &right, OpType::Add, BooleanEngine::Auto, Some(&token),
                ), "Donor join")?
            } else { combined };
            if let Some(support)=road_support {
                united=checked(united.boolean_with_engine_and_token(&support,OpType::Subtract,BooleanEngine::Auto,Some(&token)),
                    "Graded terrain road support")?;
            }
            if matches!(partition, Some((seam, PartitionEnd::Donor)) if seam.separation_axis[2] != 0.) {
                // Where the approach crosses an outdoor region, its ramp
                // must remain solid even above the donor's lower ground.
                united = support_high_ground(
                    united, &routes[0], passage_materials[0], lowest_source - 0.25, Some(&token),
                )?;
            }
            if assembly.fit_passage_floor {
                united=fit_passage_floor(united,&routes[0],passage_materials[0],Some(&token))?;
            }
            if let Some(ridge)=&assembly.high_ground {
                united=support_high_ground(united,&assembly.high_ground_plan(ridge),passage_materials[1+usize::from(assembly.infantry_tunnel.is_some())],lowest_source-0.25,Some(&token))?;
            }
            checked(
                united.rebuild_solid_with_token(
                    manifold_rust::types::WindingRule::Positive,
                    Some(&token),
                ),
                "World solid regularization",
            )
        })();
        complete.store(true, Ordering::Relaxed);
        result
    })?;
    // Halo Tool welds source vertices at a coarser precision than the boolean
    // kernel. Collapse numerical slivers before narrowing to JMS float data.
    let merged = checked(
        merged.set_tolerance(0.0005).simplify(0.0005),
        "Halo source precision cleanup",
    )?;
    let mut gl = merged.get_mesh_gl64(-1);
    if gl.num_prop != 5 || gl.face_id.len() != gl.num_tri() {
        return invalid("Boolean lost source material or vertex-property provenance");
    }
    crate::bsp_triangulate::improve(&mut gl);
    let mut weld_materials = Vec::new();
    if let Some(terrain_slots) = terrain_materials {
        weld_materials.extend(terrain_slots);
        if assembly.high_ground.is_some() {
            weld_materials.push(passage_materials[1 + usize::from(assembly.infantry_tunnel.is_some())]);
        }
    } else if matches!(partition, Some((_, PartitionEnd::Donor))) || assembly.fit_passage_floor {
        // A tunnel breaking into a retained floor can leave short Boolean
        // edges at the join. Restore those edges before needle refinement.
        weld_materials.extend(passage_materials.iter().copied());
    }
    let welded = if weld_materials.is_empty() {
        0
    } else {
        let stock_points = base_mesh.positions.chunks_exact(3)
            .map(|p| [p[0].into(), p[1].into(), p[2].into()])
            .chain(donor_mesh.positions.chunks_exact(3).map(|p| {
                transform([p[0].into(), p[1].into(), p[2].into()], assembly.translation, assembly.yaw_degrees)
            }))
            .collect::<Vec<_>>();
        crate::bsp_triangulate::weld_generated_slivers(&mut gl, &weld_materials, &stock_points)
    };
    for material in passage_materials.iter().copied().chain(terrain_materials.into_iter().flatten()) { crate::bsp_triangulate::refine_native_needles(&mut gl, MAX_OUTPUT_TRIANGLES, material as u64)?; }
    let (mut mesh, mut triangle_materials) = collision_layer(&gl, &mut materials)?;
    // The base half does not contain the donor boundary to be sealed.
    if !matches!(partition, Some((_, PartitionEnd::Base))) {
        seam_sections::append_native_seals(&assembly.native_seals, &mut mesh, &mut materials, &mut triangle_materials)?;
    }
    for point in mesh.positions.chunks_exact(3) {
        validate_native_bsp_point([point[0].into(), point[1].into(), point[2].into()])?;
    }
    let mut clearance_route = route_geometry.clone();
    clearance_route.separate_native_bsps = false;
    clearance_route.base_bsp_index = 0;
    if let Some((seam, end)) = partition {
        // Keep clearance samples away from each partition’s own closed cap.
        clearance_route.tunnel_points = match end {
            PartitionEnd::Base => vec![seam.start, seam.overlap_after],
            PartitionEnd::Donor => donor_partition_points(seam.overlap_before, seam.donor_grade_start, seam.end),
        };
    }
    let checker = crate::bsp_clearance::RouteChecker::new(&mesh)?;
    let mut route_clearance = checker.verify_details(&clearance_route)?;
    if matches!(partition, Some((_, PartitionEnd::Donor))) || assembly.fit_passage_floor
        || assembly.terrain_seam.as_ref().is_some_and(|seam|seam.bearing_degrees.is_some()) {
        checker.verify_return(&clearance_route)?;
    }
    for previous in inherited {
        route_clearance.extend(checker.verify_details(previous).map_err(|error| SparkError::Invalid(format!("Inherited {} route: {error}", previous.donor_title)))?);
    }
    let overlap_floor = partition.map(|(seam, _)| checker.floor_profile([seam.overlap_before, seam.overlap_after])).transpose()?;
    let walk_samples = route_clearance.iter().map(|route|route.walk_samples).sum();
    // At native render precision, another diagonal can eliminate a sliver
    // without moving the exported positions or crossing a material/UV seam.
    // The collision hull and its original surface flags are already sealed.
    let retriangulated = crate::bsp_triangulate::improve_at_native_precision(&mut gl);
    let ridge_projection = assembly.high_ground.as_ref().and_then(|ridge| {
        let seam = assembly.terrain_seam.as_ref()?;
        let ribbon = terrain_ribbon.as_ref()?;
        if !ridge.shader_path.replace('\\', "/").eq_ignore_ascii_case(&seam.base_shader_path.replace('\\', "/")) {
            return None;
        }
        let slot = passage_materials[1 + usize::from(assembly.infantry_tunnel.is_some())];
        Some((slot, ribbon.base_projection()))
    });
    let collapsed = append_render_faces(&gl, &materials, &mut mesh, &mut triangle_materials, ridge_projection)?;
    let connector_triangles = triangle_materials.iter().filter(|&&slot|
        slot >= first_connector_material && materials[slot].shader_path.is_some() && !materials[slot].collision_only
    ).count();
    if !matches!(partition, Some((_, PartitionEnd::Donor))) {
        append_source_surface_effects(base, assembly.base_bsp_index, 0, [0.; 3], 0.,
            &mut mesh, &mut materials, &mut triangle_materials, &[])?;
    }
    if !matches!(partition, Some((_, PartitionEnd::Base))) {
        let water_exclusions = if matches!(partition, Some((_, PartitionEnd::Donor))) {
            enclosed_passage_planes(&route_geometry.tunnel_points,
                route_geometry.tunnel_width.into(), route_geometry.tunnel_height.into())?
        } else {
            Vec::new()
        };
        append_source_surface_effects(&donor, assembly.donor_bsp_index, 1, assembly.translation, assembly.yaw_degrees,
            &mut mesh, &mut materials, &mut triangle_materials, &water_exclusions)?;
    }
    mesh.parts.push(maps::MeshPart {
        name: "Connected world".into(),
        index_start: 0,
        index_count: mesh.indices.len(),
    });
    let mut portal_count = add_portals(
        &mut mesh,
        &mut materials,
        &mut triangle_materials,
        &route_geometry,
        &base_mesh,
        &donor_mesh,
        terrain_ribbon.as_ref().map(|ribbon|ribbon.boundary),
        partition.map(|(seam, end)| (end, seam.separation_axis)),
    )?;
    let exact_sky_portals = if assembly.restore_donor_sky_portals {
        donor_sky_portal_outlines(assembly, &donor)?
    } else {
        Vec::new()
    };
    portal_count += append_exact_portals(
        &exact_sky_portals, &mut mesh, &mut materials, &mut triangle_materials,
    )?;
    let (discarded_sky_faces, discarded_collision_folds) =
        if terrain_ribbon.is_some() && partition.is_none() {
            let sky = discard_isolated_sky_triangles(&mut mesh, &materials, &mut triangle_materials);
            let folds = discard_covered_collision_folds(&mut mesh, &materials, &mut triangle_materials);
            (sky, folds)
        } else {
            (0, 0)
        };
    let base_input = if matches!(partition, Some((_, PartitionEnd::Donor))) { 0 } else { base_mesh.indices.len() / 3 };
    let donor_input = if matches!(partition, Some((_, PartitionEnd::Base))) { 0 } else { donor_mesh.parts[assembly.donor_bsp_index].index_count / 3 };
    let donor_scenery = if donor_input == 0 { 0 } else { donor_scenery };

    let rebuild_scope = if partition.is_some() {
        "Separate BSPs rebuild collision, portals and lightmaps. The build imports donor multiplayer pickups. MCC13 also imports donor starts and teleporters. Review per-cluster ambience, scenery and other gameplay separately."
    } else {
        "This rebuild regenerates collision, portals and lightmaps. Original per-cluster weather, sound and render-only details require review. Donor scenery is optional. Campaign actors, scripts and gameplay objects are outside this build."
    };
    let mut warnings = vec!["Route samples check a standing biped against BSP triangles. Vehicle turning, scenery collision, exposed ridge access and cross-region sniper visibility require separate native game tests.".into(),rebuild_scope.into(),"UVs are projected from source render surfaces where available. Unmatched collision-only surfaces use generated planar UVs.".into(),"A compiled clearance test and successful boot do not replace a manual player walkthrough, including scenery collision at the entrances.".into()];
    if discarded_sky_faces > 0 {
        warnings.push(format!("Removed {discarded_sky_faces} isolated sky triangles from the native terrain shell. The surrounding stock surfaces were retained."));
    }
    if discarded_collision_folds > 0 {
        warnings.push(format!("Removed {discarded_collision_folds} doubled collision faces already covered by the same two-sided material."));
    }
    if welded > 0 {
        warnings.push(format!("Welded {welded} short intersection edges at the connection while keeping its stock vertices and material seams. Review the repaired join before building."));
    }
    if retriangulated > 0 || collapsed > 0 {
        warnings.push(format!("Render repair applied to this preview. Retriangulated {retriangulated} coplanar pairs and omitted {collapsed} fragments with zero export area. Review the repaired surfaces before building."));
    }
    Ok((AssemblyGeometry{report:AssemblyReport{input_triangles:base_input+donor_input,output_triangles:mesh.indices.len()/3,connector_triangles,generated_uv_faces,walk_samples,portal_count,route_clearance,donor_scenery,warnings},mesh,materials,triangle_materials,exact_sky_portals}, overlap_floor))
}
fn is_source_surface_effect(tag: &maps::Tag) -> bool {
    if tag.class == "swat" {
        return true;
    }
    if !matches!(tag.class.as_str(), "schi" | "scex") {
        return false;
    }
    let name = tag.path.rsplit(['/', '\\']).next().unwrap_or_default().to_ascii_lowercase();
    ["waterfall", "water fall", "light", "glow", "gseffect"].iter().any(|part| name.contains(part))
}

type PassagePlanes = [(V, V); 6];

fn enclosed_passage_planes(path: &[V], width: f64, height: f64) -> Result<Vec<PassagePlanes>> {
    let sides = tunnel_sides(path, width)?;
    Ok(path.windows(2).zip(sides.windows(2)).map(|(points, sides)| {
        let corners = passage_corners(points[0], points[1], sides[0], sides[1], height);
        let inside = add(mul(add(points[0], points[1]), 0.5), [0., 0., height * 0.5]);
        std::array::from_fn(|i| {
            let [a, b, c] = LEVEL_PASSAGE_TRIANGLES[i * 2].map(|corner| corners[corner]);
            let n = normal(a, b, c);
            (a, if dot(n, sub(inside, a)) < 0. { mul(n, -1.) } else { n })
        })
    }).collect())
}

/// Remove only the part of a source water triangle inside the closed passage.
/// Each split leaves a convex polygon, with unchanged vertices outside the cut.
fn exclude_passage_volume(triangle: [V; 3], volumes: &[PassagePlanes]) -> Vec<Vec<V>> {
    use crate::bsp_clearance::clip_connector_face;

    let mut polygons = vec![triangle.to_vec()];
    let mut clipped = Vec::new();
    for planes in volumes {
        let mut outside = Vec::new();
        for polygon in polygons {
            let mut inside = polygon.clone();
            let mut fragments = Vec::new();
            for &(origin, normal) in planes {
                let distance = |point: V| dot(normal, sub(point, origin));
                if inside.iter().all(|&point| distance(point) >= 0.) {
                    continue;
                }
                let mut fragment = inside.clone();
                clip_connector_face(&mut fragment, &mut clipped, |point| -distance(point));
                if fragment.len() >= 3 {
                    fragments.push(fragment);
                }
                clip_connector_face(&mut inside, &mut clipped, distance);
                if inside.len() < 3 {
                    break;
                }
            }
            let cuts_area = inside.len() >= 3 && inside[1..].windows(2).any(|pair| {
                let area = cross(sub(pair[0], inside[0]), sub(pair[1], inside[0]));
                dot(area, area) > 1e-16
            });
            if !cuts_area {
                outside.push(polygon);
            } else {
                outside.extend(fragments);
            }
        }
        polygons = outside;
    }
    polygons
}

fn clipped_stock_face_survives(surface: [V; 3], expected_normal: V) -> bool {
    // Float rounding can reflect a very thin clipped fragment across its
    // edge. Its native projection then has no area in the original facing.
    let area = triangle_area_normal(surface.map(native_export_point));
    dot(area, expected_normal) > 0.
}

// Preserve noncolliding water and illuminated panels with their native materials.
fn append_source_surface_effects(
    inspection: &MapInspection,
    bsp_index: usize,
    source: usize,
    translation: V,
    yaw: f64,
    mesh: &mut MeshData,
    materials: &mut Vec<AssemblyMaterial>,
    slots: &mut Vec<usize>,
    water_exclusions: &[PassagePlanes],
) -> Result<()> {
    append_stock_render(inspection, bsp_index, source, translation, yaw, mesh, materials, slots, water_exclusions, false, None)
}

fn append_stock_render(
    inspection: &MapInspection,
    bsp_index: usize,
    source: usize,
    translation: V,
    yaw: f64,
    mesh: &mut MeshData,
    materials: &mut Vec<AssemblyMaterial>,
    slots: &mut Vec<usize>,
    exclusions: &[PassagePlanes],
    all_faces: bool,
    mut permutations: Option<&mut BTreeMap<String, u16>>,
) -> Result<()> {
    let Some(render) = inspection.render_mesh.as_ref() else {
        return if all_faces { invalid("The native render mesh is required to preserve the original entrance") } else { Ok(()) };
    };
    let restored: BTreeSet<_> = materials.iter().filter(|m| m.source == source).filter_map(|m| m.shader_path.clone()).collect();
    let mut effect_slots = BTreeMap::new();
    for range in render.material_ranges.iter().filter(|range| range.bsp_index == bsp_index) {
        let Some(tag) = inspection.tags.iter().find(|tag| tag.id == range.shader_tag_id) else { continue; };
        if !all_faces && (!is_source_surface_effect(tag) || restored.contains(&tag.path)) {
            continue;
        }
        if range.shader_permutation != 0 && permutations.is_none() {
            return invalid(format!("Source surface effect shader {} uses an unsupported shader permutation", tag.path));
        }
        let end = range.index_start.checked_add(range.index_count)
            .ok_or_else(|| SparkError::Invalid("Source surface effect triangle range exceeds the source mesh".into()))?;
        let indices = render.indices.get(range.index_start..end)
            .filter(|indices| indices.len() % 3 == 0)
            .ok_or_else(|| SparkError::Invalid("Source surface effect has incomplete source triangles".into()))?;
        if slots.len() + indices.len() / 3 > MAX_OUTPUT_TRIANGLES {
            return invalid("Preserving native surface effects would exceed the BSP output triangle budget");
        }
        let slot = *effect_slots.entry((tag.id, range.shader_permutation)).or_insert_with(|| {
            let slot = materials.len();
            let name = format!("gs{}{}m{}x", if all_faces { "stock" } else { "effect" }, &inspection.sha256[..8], slot);
            if range.shader_permutation != 0 {
                if let Some(values) = &mut permutations {
                    values.insert(name.clone(), range.shader_permutation);
                }
            }
            materials.push(AssemblyMaterial {
                name,
                source,
                shader_path: Some(tag.path.clone()),
                shader_class: Some(tag.class.clone()),
                flags: 0,
                collision_only: false,
            });
            slot
        });
        for triangle in indices.chunks_exact(3) {
            let mut points = [[0.; 3]; 3];
            let mut normals = [[0.; 3]; 3];
            let mut uvs = [[0.; 2]; 3];
            for (corner, &id) in triangle.iter().enumerate() {
                let id = id as usize;
                let point = render.positions.get(id*3..id*3+3);
                let normal = render.normals.get(id*3..id*3+3);
                let uv = render.uvs.get(id*2..id*2+2);
                let (Some(point), Some(normal), Some(uv)) = (point, normal, uv) else {
                    return invalid("Source surface effect is missing its original render vertices, normals or UVs");
                };
                points[corner] = transform([point[0].into(), point[1].into(), point[2].into()], translation, yaw);
                validate_native_bsp_point(points[corner])?;
                normals[corner] = transform([normal[0].into(), normal[1].into(), normal[2].into()], [0.; 3], yaw);
                uvs[corner] = [f64::from(uv[0]), f64::from(uv[1])];
                if normals[corner].iter().chain(&uvs[corner]).any(|value| !value.is_finite()) {
                    return invalid("Source surface effect has non-finite native normals or UVs");
                }
            }
            let volumes = if all_faces || tag.class == "swat" { exclusions } else { &[] };
            let source = RenderTri { p: points, n: normal(points[0], points[1], points[2]), uv: uvs };
            let expected_normal = if all_faces { mul(source.n, -1.) } else { source.n };
            for mut polygon in exclude_passage_volume(points, volumes) {
                let clipped = polygon.as_slice() != points.as_slice();
                if polygon.len() > 3 {
                    let anchor = crate::bsp_triangulate::clipped_render_fan(&polygon);
                    polygon.rotate_left(anchor);
                }
                for pair in polygon[1..].windows(2) {
                    // Tool reverses JMS index order when emitting native BSP
                    // surfaces. Convert the copied native indices back to
                    // their JMS order without changing stock normals or UVs.
                    let surface = if all_faces { [polygon[0], pair[1], pair[0]] }
                        else { [polygon[0], pair[0], pair[1]] };
                    if clipped && !clipped_stock_face_survives(surface, expected_normal) {
                        continue;
                    }
                    if slots.len() >= MAX_OUTPUT_TRIANGLES {
                        return invalid("Clipping native water would exceed the BSP output triangle budget");
                    }
                    for point in surface {
                        let weights = if let Some(corner) = points.iter().position(|&p| p == point) {
                            std::array::from_fn(|i| if i == corner { 1. } else { 0. })
                        } else {
                            bary(point, &source).ok_or_else(|| SparkError::Invalid(
                                "Could not preserve UV coordinates at a cut water edge".into()))?
                        };
                        let interpolate = |values: [f64; 3]| {
                            (0..3).map(|i| values[i] * weights[i]).sum::<f64>() as f32
                        };
                        mesh.indices.push((mesh.positions.len()/3) as u32);
                        mesh.positions.extend(point.map(|value| value as f32));
                        mesh.normals.extend((0..3).map(|axis| interpolate(normals.map(|n| n[axis]))));
                        mesh.uvs.extend((0..2).map(|axis| interpolate(uvs.map(|uv| uv[axis]))));
                    }
                    slots.push(slot);
                }
            }
        }
    }
    Ok(())
}
fn append_render_faces(
    gl: &MeshGL64,
    materials: &[AssemblyMaterial],
    mesh: &mut MeshData,
    slots: &mut Vec<usize>,
    terrain_projection: Option<(usize, &RenderTri)>,
) -> Result<usize> {
    let mut collapsed = 0;
    for (face, ids) in gl.tri_verts.chunks_exact(3).enumerate() {
        let slot = gl.face_id[face] as usize;
        if slot >= materials.len() {
            return invalid("Boolean material provenance is invalid");
        }
        if materials[slot].shader_path.is_none() || materials[slot].flags & 2 != 0 {
            continue;
        }
        let first = mesh.positions.len() / 3;
        let order = [ids[0], ids[2], ids[1]];
        let points: [V; 3] = std::array::from_fn(|n| {
            std::array::from_fn(|k| gl.vert_properties[order[n] as usize * 5 + k])
        });
        // A Boolean can leave render fragments with no area at JMS precision.
        // Collision was emitted separately. These fragments cover no surface in
        // the export, even if their original double-precision coordinates differ.
        if triangle_area_normal(points.map(native_export_point)) == [0.; 3] {
            collapsed += 1;
            continue;
        }
        let points = points.map(|point| point.map(|axis| f64::from(axis as f32)));
        let n = normal(points[0], points[1], points[2]);
        for (v, p) in points.iter().enumerate() {
            mesh.positions.extend(p.map(|x| x as f32));
            mesh.normals.extend(n.map(|x| x as f32));
            let uv = match terrain_projection {
                Some((terrain_slot, projection)) if slot == terrain_slot => {
                    terrain::ridge_uv(*p, n, projection)?.map(|value| value as f32)
                }
                _ => [
                    gl.vert_properties[order[v] as usize * 5 + 3] as f32,
                    gl.vert_properties[order[v] as usize * 5 + 4] as f32,
                ],
            };
            mesh.uvs.extend(uv);
        }
        mesh.indices
            .extend([first as u32, first as u32 + 1, first as u32 + 2]);
        slots.push(slot);
    }
    Ok(collapsed)
}

// Automatic cuts may span a change of grade along the same horizontal run.
// Keep authored segment identities intact, and never join around an XY bend.
fn portal_spans(route:&BspAssembly)->Vec<(usize,usize)>{
    let mut spans=vec![(0,1)];
    for index in 1..route.tunnel_points.len()-1 {
        let a=sub(route.tunnel_points[index],route.tunnel_points[index-1]);
        let b=sub(route.tunnel_points[index+1],route.tunnel_points[index]);
        let lengths=a[0].hypot(a[1])*b[0].hypot(b[1]);
        if route.visibility_zones.is_empty()&&lengths>1e-8&&(a[0]*b[0]+a[1]*b[1])/lengths>1.-1e-8 {
            spans.last_mut().unwrap().1=index+1;
        }else{spans.push((index,index+1));}
    }
    spans
}
// Halo Tool omits two-sided faces from the structural shell. A lone sky
// triangle bounded on all three edges by such faces is an exposed island.
// Keep the full manifold for visibility slicing and filter the export afterward.
fn discard_isolated_sky_triangles(
    mesh: &mut MeshData,
    materials: &[AssemblyMaterial],
    slots: &mut Vec<usize>,
) -> usize {
    type Edge = [[u32; 3]; 2];
    let edges = |triangle: &[u32]| {
        let points: [[u32; 3]; 3] = std::array::from_fn(|i| {
            vertex(mesh, triangle[i]).map(|value| {
                if value == 0. { 0 } else { (value as f32).to_bits() }
            })
        });
        std::array::from_fn::<Edge, 3, _>(|i| {
            let mut edge = [points[i], points[(i + 1) % 3]];
            edge.sort_unstable();
            edge
        })
    };
    let mut sky_edges = BTreeMap::<Edge, (usize, usize)>::new();
    let faces = || mesh.indices.chunks_exact(3).zip(slots.iter().map(|slot| &materials[*slot]));
    for (triangle, _) in faces().filter(|(_, material)| material.name == "+sky") {
        for edge in edges(triangle) {
            sky_edges.entry(edge).or_default();
        }
    }
    if sky_edges.is_empty() {
        return 0;
    }
    for (triangle, material) in faces().filter(|(_, material)| {
        (material.collision_only || material.name == "+sky")
            && !matches!(material.name.as_str(), "+portal" | "+exactportal")
    }) {
        for edge in edges(triangle) {
            if let Some((structural, two_sided)) = sky_edges.get_mut(&edge) {
                if material.flags & 1 != 0 {
                    *two_sided += 1;
                } else {
                    *structural += 1;
                }
            }
        }
    }
    let omitted: BTreeSet<_> = faces().enumerate().filter_map(|(index, (triangle, material))| {
        (material.name == "+sky" && edges(triangle).iter().all(|edge| sky_edges[edge] == (1, 1)))
            .then_some(index)
    }).collect();
    discard_export_faces(mesh, slots, &omitted)
}

fn discard_covered_collision_folds(
    mesh: &mut MeshData,
    materials: &[AssemblyMaterial],
    slots: &mut Vec<usize>,
) -> usize {
    // A Boolean join can fold a two-sided stock collision surface back over
    // itself. Only discard a wedge if two retained same-material triangles
    // already cover it. The render layer and its original UVs stay intact.
    const MAX_PLANE_DISTANCE: f64 = 0.000008;
    type Key = [u64; 3];
    let point = |id| native_export_point(vertex(mesh, id));
    let key = |p: V| p.map(|value| if value == 0. { 0 } else { value.to_bits() });
    let edge = |a, b| {
        let mut pair = [key(a), key(b)];
        pair.sort_unstable();
        pair
    };
    let points = |face| {
        let [a, b, c] = <[u32; 3]>::try_from(&mesh.indices[face * 3..face * 3 + 3]).unwrap();
        [point(a), point(b), point(c)]
    };
    let candidates = slots.iter().enumerate().filter_map(|(face, &slot)| {
        let material = &materials[slot];
        (material.collision_only && material.shader_path.is_some() && material.flags & 1 != 0)
            .then_some(face)
    }).collect::<Vec<_>>();
    let mut neighbors = BTreeMap::<[Key; 2], Vec<usize>>::new();
    for &face in &candidates {
        let [a, b, c] = points(face);
        for pair in [edge(a,b), edge(b,c), edge(c,a)] {
            neighbors.entry(pair).or_default().push(face);
        }
    }
    let mut omitted = BTreeSet::new();
    let mut covering_faces = BTreeSet::new();
    for face in candidates {
        if covering_faces.contains(&face) {
            continue;
        }
        let wedge = points(face);
        let neighbor = |a, b| {
            let hits = neighbors.get(&edge(a, b))?;
            let &[first, second] = hits.as_slice() else { return None };
            let other = if first == face { second } else { first };
            (slots[other] == slots[face] && !omitted.contains(&other)).then_some(other)
        };
        for i in 0..3 {
            let [d, b, a] = [wedge[i], wedge[(i+1)%3], wedge[(i+2)%3]];
            let (Some(left), Some(right)) = (neighbor(a, d), neighbor(d, b)) else { continue };
            if left == right {
                continue;
            }
            let tip = |face, end| points(face).into_iter().find(|&p| key(p) != key(d) && key(p) != key(end));
            let (Some(c), Some(other_tip)) = (tip(left, a), tip(right, b)) else { continue };
            if key(c) != key(other_tip) || key(c) == key(a) || key(c) == key(b) {
                continue;
            }
            let plane = normal(a, b, c);
            if dot(plane, sub(d, a)).abs() > MAX_PLANE_DISTANCE
                || dot(triangle_area_normal(wedge), triangle_area_normal(points(left))) >= 0.
                || dot(triangle_area_normal(wedge), triangle_area_normal(points(right))) >= 0.
            {
                continue;
            }
            let opposite_sides = |start, end, p, q| {
                let side = |v| dot(plane, cross(sub(end, start), sub(v, start)));
                side(p) * side(q) < 0.
            };
            // Crossing diagonals prove a convex covering fan, including its
            // lower wedge. A merely adjacent or concave pair is ineligible.
            if opposite_sides(a, b, c, d) && opposite_sides(c, d, a, b) {
                covering_faces.extend([left, right]);
                omitted.insert(face);
                break;
            }
        }
    }
    discard_export_faces(mesh, slots, &omitted)
}

fn discard_export_faces(mesh: &mut MeshData, slots: &mut Vec<usize>, omitted: &BTreeSet<usize>) -> usize {
    if omitted.is_empty() {
        return 0;
    }
    for part in &mut mesh.parts {
        let first = part.index_start / 3;
        let end = first + part.index_count / 3;
        part.index_start -= omitted.range(..first).count() * 3;
        part.index_count -= omitted.range(first..end).count() * 3;
    }
    let mut index = 0;
    mesh.indices.retain(|_| {
        let keep = !omitted.contains(&(index / 3));
        index += 1;
        keep
    });
    let mut face = 0;
    slots.retain(|_| {
        let keep = !omitted.contains(&face);
        face += 1;
        keep
    });
    omitted.len()
}

fn visibility_solid(mesh:&MeshData,slots:&[usize],materials:&[AssemblyMaterial])->Result<Manifold>{
    let mut gl=MeshGL64{num_prop:3,..Default::default()};
    for (face,t) in mesh.indices.chunks_exact(3).enumerate(){
        let material=materials.get(slots[face]).ok_or_else(||SparkError::Invalid("Visibility source material is missing".into()))?;
        // The portal sectioner operates on the original manifold. Reviewed
        // native seals close holes that Tool introduces when it omits two-sided
        // faces from its structural hull.
        if matches!(material.name.as_str(), "+seamsealer" | "+portal" | "+exactportal") || !material.collision_only && material.shader_path.is_some() {
            continue;
        }
        let start=gl.num_vert() as u64;
        for id in [t[0],t[2],t[1]]{gl.vert_properties.extend(mesh.positions[id as usize*3..id as usize*3+3].iter().map(|&v|f64::from(v)));}
        gl.tri_verts.extend([start,start+1,start+2]);gl.face_id.push(0);
    }
    gl.merge();checked(Manifold::from_mesh_gl64_robust(&gl),"Native visibility source import")
}
fn projected_bounds(mesh: &MeshData, index: usize, translation: V, yaw: f64, direction: V) -> Result<[f64; 2]> {
    let part = mesh.parts.get(index).ok_or_else(|| SparkError::Invalid("Missing corridor source BSP".into()))?;
    let mut bounds = [f64::INFINITY, f64::NEG_INFINITY];
    for &id in &mesh.indices[part.index_start..part.index_start + part.index_count] {
        let distance = dot(transform(vertex(mesh, id), translation, yaw), direction);
        bounds[0] = bounds[0].min(distance);
        bounds[1] = bounds[1].max(distance);
    }
    if !bounds.iter().all(|value| value.is_finite()) { return invalid("No usable collision bounds for the corridor source"); }
    Ok(bounds)
}

fn add_portals(
    mesh: &mut MeshData,
    materials: &mut Vec<AssemblyMaterial>,
    slots: &mut Vec<usize>,
    assembly: &BspAssembly,
    base: &MeshData,
    donor: &MeshData,
    terrain_boundary: Option<terrain::Boundary>,
    partition: Option<(PartitionEnd, V)>,
) -> Result<usize> {
    fn bounds(mesh: &MeshData, part: usize, translation: V, yaw: f64) -> (V, V) {
        let mut lo = [f64::INFINITY; 3];
        let mut hi = [f64::NEG_INFINITY; 3];
        let p = &mesh.parts[part];
        for id in &mesh.indices[p.index_start..p.index_start + p.index_count] {
            let v = transform(vertex(mesh, *id), translation, yaw);
            for k in 0..3 {
                lo[k] = lo[k].min(v[k]);
                hi[k] = hi[k].max(v[k]);
            }
        }
        (lo, hi)
    }
    let base_bounds = bounds(base, 0, [0.; 3], 0.);
    let mut donor_bounds = bounds(
        donor,
        assembly.donor_bsp_index,
        assembly.translation.map(f64::from),
        assembly.yaw_degrees as f64,
    );
    if assembly.terrain_seam.as_ref().is_some_and(|seam|seam.bearing_degrees.is_none()) {
        if let Some(boundary)=terrain_boundary {donor_bounds.0[0]=boundary.donor_min;}
    }
    let inside = |p: V, b: (V, V)| (0..3).all(|k| p[k] >= b.0[k] - 0.1 && p[k] <= b.1[k] + 0.1);
    // Diagonal corridors can be outside the region along their heading
    // even while they are inside its world-aligned bounding rectangle.
    let along = sub(*assembly.tunnel_points.last().unwrap(), assembly.tunnel_points[0]);
    let aim = mul([along[0], along[1], 0.], 1. / along[0].hypot(along[1]));
    let axis = partition.map_or(aim, |(_, axis)| axis);
    let projection = match partition {
        Some((PartitionEnd::Base, _)) => Some(projected_bounds(base, 0, [0.; 3], 0., axis)?),
        Some((PartitionEnd::Donor, _)) => Some(projected_bounds(donor, assembly.donor_bsp_index, assembly.translation, assembly.yaw_degrees, axis)?),
        None => None,
    };
    let inside_retained_source = |p| projection.map_or_else(
        || inside(p, base_bounds) || inside(p, donor_bounds),
        |[low, high]| (low - 0.1..=high + 0.1).contains(&dot(p, axis)),
    );
    // Authored sections can widen or cross the primary passage just like the
    // outdoor terrain join. A route-sized portal cannot close that joined air
    // volume; slice its actual source boundary and share coincident cuts.
    let source_space=if assembly.terrain_seam.is_some() || !assembly.sections.is_empty(){Some(visibility_solid(mesh,slots,materials)?)}else{None};
    let slot = materials.len();
    let mut count = 0;
    let mut native_cuts:Vec<Vec<[u32;3]>>=vec![];
    let mut generated_cuts:Vec<([[f64;3];4],bool)>=vec![];
    for (route_index, route) in assembly.connection_routes().into_iter().enumerate() {
    // Every route crosses the same trimmed terrain. The donor's original
    // invisible sky buffer does not define the available portal interval.
    let placed_boundary = terrain_boundary.filter(|_| {
        assembly.terrain_seam.as_ref().is_some_and(|seam| seam.bearing_degrees.is_some())
    });
    let inside_route_source = |p| {
        placed_boundary.map_or_else(
            || inside_retained_source(p),
            |boundary| {
                let along = dot(p, boundary.axis);
                along <= boundary.base_max + 0.1 || along >= boundary.donor_min - 0.1
            },
        )
    };
    let before = count;let mut covered_by_shared_cut=false;
    for (segment,end) in portal_spans(&route) {
        let (a,b)=(route.tunnel_points[segment],route.tunnel_points[end]);
        let d = sub(b, a);
        let authored = crate::bsp_visibility::authored_centers(&route.visibility_zones, &route.tunnel_points, segment)?;
        let automatic = || {
            let candidates: Vec<_> = route.tunnel_points[segment..=end].windows(2).flat_map(|pair|{
                let delta=sub(pair[1],pair[0]);let steps=(delta[0].hypot(delta[1])/0.4).ceil() as usize;
                (1..steps).map(move|n|add(pair[0],mul(delta,n as f64/steps as f64)))
            }).filter(|p| !inside_route_source(*p)).collect();
            if candidates.len() >= 4 {
                let [first, last] = if route.terrain_seam.is_some() {
                    [candidates[0], *candidates.last().unwrap()]
                } else {
                    [candidates[candidates.len() / 3], candidates[candidates.len() * 2 / 3]]
                };
                if dot(sub(first, last), sub(first, last)) >= 0.25 {
                    return Some([first, last]);
                }
            }
            // Fixed-interval samples can miss a short but usable terrain gap.
            // Clip each real route segment to the certified strip before choosing cuts.
            let boundary = placed_boundary?;
            route.tunnel_points[segment..=end].windows(2).find_map(|pair| {
                let delta = sub(pair[1], pair[0]);
                let slope = dot(delta, boundary.axis);
                if slope.abs() < 1e-8 {
                    return None;
                }
                let origin = dot(pair[0], boundary.axis);
                let left = (boundary.base_max + 0.15 - origin) / slope;
                let right = (boundary.donor_min - 0.15 - origin) / slope;
                let lo = left.min(right).max(0.);
                let hi = left.max(right).min(1.);
                if hi <= lo || boundary.donor_min - boundary.base_max <= 0.3 {
                    return None;
                }
                let inset = (hi - lo) * 0.1;
                let first = add(pair[0], mul(delta, lo + inset));
                let last = add(pair[0], mul(delta, hi - inset));
                (dot(sub(first, last), sub(first, last)) >= 0.25).then_some([first, last])
            })
        };
        let Some([first, last]) = authored.or_else(automatic) else {
            continue;
        };
        if [first,last].iter().any(|p|inside_route_source(*p)) {
            return invalid("Authored visibility cuts must lie in an isolated tunnel segment outside both source BSP bounds; move the portal handles or choose a longer segment");
        }
        let separation_squared=dot(sub(first,last),sub(first,last));
        if authored.is_some() && separation_squared<0.25-1e-8 {
            return invalid("Authored visibility cuts are too close together");
        } else if authored.is_none() && separation_squared<0.25 {
            continue;
        }
        // A placed terrain join opens along the Atlas boundary. An oblique
        // road must not tilt that full-height cut back through retained terrain.
        let cut_direction = route.terrain_seam.as_ref()
            .filter(|seam| seam.bearing_degrees.is_some())
            .map_or(d, TerrainSeam::axis);
        for center in [first, last] {
            let portal_height=route.tunnel_height as f64+if route.arch_segments.is_some(){route.tunnel_width as f64/2.}else{0.};
            let points = if let Some(seam)=&route.terrain_seam {
                // A road-width rectangle cannot split the full outdoor seam.
                // Let Halo Tool clip this source-bounded plane against its banks.
                let bottom=base_bounds.0[2].min(donor_bounds.0[2])-0.1;
                let roof=base_bounds.1[2].max(donor_bounds.1[2])+0.25;
                terrain::portal([center[0],center[1],bottom],cut_direction,route.tunnel_width as f64+2.*seam.shoulder_width,roof)?
            }else if authored.is_some(){crate::bsp_visibility::authored_portal_quad(center,d,route.tunnel_width as f64,portal_height)?}else{crate::bsp_visibility::portal_quad(center,d,route.tunnel_width as f64,portal_height)?};
            if generated_cuts.iter().any(|(previous,was_authored)|(*was_authored||authored.is_some())&&crate::bsp_visibility::portals_intersect(previous,&points)) {
                return invalid("Authored visibility planes cross or overlap another portal. Move the handles away from the tunnel bend or other cuts");
            }
            let surface=if let Some(space)=&source_space {
                crate::bsp_visibility::clipped_portal(space,center,cut_direction,(route.tunnel_height as f64*0.5).min(0.8))?
            }else{
                let points=if let Some(segments)=route.arch_segments{seam_sections::arch_portal(center,d,route.tunnel_width as f64,route.tunnel_height as f64,segments)?}else{points.to_vec()};
                let triangles=(1..points.len()-1).map(|i|[0,i,i+1]).collect();crate::bsp_visibility::SourcePortal{points,triangles}
            };
            if source_space.is_some(){
                let mut signature:Vec<[u32;3]>=surface.points.iter().map(|point|point.map(|v|(v as f32).to_bits())).collect();signature.sort();signature.dedup();
                if native_cuts.contains(&signature){if authored.is_some(){return invalid("Authored visibility cut duplicates a shared native portal; move the handles");}covered_by_shared_cut=true;continue;}
                native_cuts.push(signature);
            }
            generated_cuts.push((points,authored.is_some()));
            let first=surface.triangles[0];let n=normal(surface.points[first[0]],surface.points[first[1]],surface.points[first[2]]);
            let begin=mesh.positions.len()/3;
            for point in &surface.points{mesh.positions.extend(point.map(|v|v as f32));mesh.normals.extend(n.map(|v|v as f32));mesh.uvs.extend([0.,0.]);}
            for ids in surface.triangles{mesh.indices.extend(ids.map(|i|(begin+i) as u32));slots.push(slot);}
            count += 1;
        }
    }
    if count == before && !covered_by_shared_cut {
        let label = assembly.route_label(route_index);
        return invalid(&format!("{label}: no isolated section is available for visibility portals. Separate the BSP bounds or add a route bend before compiling"));
    }
    }
    if count > 0 {
        materials.push(AssemblyMaterial {
            name: "+portal".into(),
            source: 0,
            shader_path: None,
            shader_class: None,
            flags: 0,
            collision_only: false,
        });
    } else {
        return invalid("No isolated tunnel section is available for visibility portals. Separate the BSP bounds or add a tunnel bend before compiling");
    }
    Ok(count)
}
fn donor_sky_portal_outlines(plan: &BspAssembly, donor: &MapInspection) -> Result<Vec<Vec<V>>> {
    if plan.donor_source.sha256 != donor.sha256 {
        return invalid("Restored sky portal donor changed after it was selected");
    }
    let path = &plan.donor_source.preserved_path;
    let source = crate::bsp_audio::inspect_ambience_for_bsp(path, &donor.sha256, Some(plan.donor_bsp_index))?;
    let clusters = &source.bsps.first().ok_or_else(|| SparkError::Invalid("Donor BSP has no native visibility data".into()))?.clusters;
    let portals = maps::compiled_portals(path, donor, plan.donor_bsp_index)?;
    portals.into_iter().enumerate().filter_map(|(index, portal)| {
        let front = clusters.get(usize::try_from(portal.front_cluster).ok()?)?;
        let back = clusters.get(usize::try_from(portal.back_cluster).ok()?)?;
        (front.sky != back.sky).then_some((index, portal))
    }).map(|(index, portal)| {
        if portal.flags != 0 {
            return invalid(format!("Donor sky portal {index} has native flags that require source review"));
        }
        Ok(portal.ring.into_iter().map(|point| transform(point, plan.translation, plan.yaw_degrees)).collect())
    }).collect()
}

fn append_exact_portals(
    outlines: &[Vec<V>],
    mesh: &mut MeshData,
    materials: &mut Vec<AssemblyMaterial>,
    slots: &mut Vec<usize>,
) -> Result<usize> {
    let cuts = outlines.iter().map(|points| {
        let triangles = crate::bsp_visibility::exact_outline_triangles(points)?;
        Ok((points, triangles))
    }).collect::<Result<Vec<_>>>()?;
    let triangles: usize = cuts.iter().map(|(_, indices)| indices.len()).sum();
    if mesh.indices.len() / 3 + triangles > MAX_OUTPUT_TRIANGLES {
        return invalid("Restored donor sky portals exceed the connected source triangle budget");
    }
    if cuts.is_empty() {
        return Ok(0);
    }
    let slot = materials.iter().position(|material| material.name == "+exactportal")
        .unwrap_or_else(|| {
            let slot = materials.len();
            materials.push(AssemblyMaterial {
                name: "+exactportal".into(),
                source: 1,
                shader_path: None,
                shader_class: None,
                flags: 0,
                collision_only: false,
            });
            slot
        });
    for (points, triangles) in &cuts {
        let [a, b, c] = triangles[0].map(|index| points[index]);
        let n = normal(a, b, c);
        let first = (mesh.positions.len() / 3) as u32;
        for point in *points {
            mesh.positions.extend(point.map(|axis| axis as f32));
            mesh.normals.extend(n.map(|axis| axis as f32));
            mesh.uvs.extend([0., 0.]);
        }
        for triangle in triangles {
            mesh.indices.extend(triangle.map(|index| first + index as u32));
            slots.push(slot);
        }
    }
    Ok(cuts.len())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerrainStartIssue {
    pub index: usize,
    pub imported: bool,
    pub position: [f32; 3],
    pub floor_height: f64,
}

pub fn preview_terrain_start_issues(
    project: &Project, base: &MapInspection, donor: &MapInspection, geometry: &AssemblyGeometry,
) -> Result<Vec<TerrainStartIssue>> {
    let Some(plan) = project.bsp_assembly.as_ref().filter(|plan| !plan.separate_native_bsps && plan.terrain_seam.is_some()) else {
        return Ok(Vec::new());
    };
    let limit = maps::player_start_read_limit(base.header.version) + maps::player_start_read_limit(donor.header.version);
    crate::bsp_player_starts::PreparedStarts::from_sources(project, base, plan, donor, limit)?.generated_terrain_issues(geometry)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerrainSceneryIssue {
    pub id: String,
    pub name: String,
    pub imported: bool,
    pub position: [f32; 3],
    pub floor_height: Option<f32>,
}

/// Compare support at originally grounded scenery origins after the native
/// terrain join. Preserve authored placements and report cases for review.
pub fn preview_terrain_scenery_issues(
    project: &Project, base: &MapInspection, donor: &MapInspection, geometry: &AssemblyGeometry,
) -> Result<Vec<TerrainSceneryIssue>> {
    let Some(plan) = project.bsp_assembly.as_ref().filter(|plan| !plan.separate_native_bsps && plan.terrain_seam.is_some()) else {
        return Ok(Vec::new());
    };
    let source = project.source.as_ref().ok_or_else(|| SparkError::Invalid("Missing terrain source".into()))?;
    let indices: Vec<_> = geometry.mesh.indices.chunks_exact(3).zip(&geometry.triangle_materials)
        .filter(|(_, slot)| {
            let material = &geometry.materials[**slot];
            material.collision_only && material.flags & 2 == 0
        })
        .flat_map(|(ids, _)| ids.iter().copied()).collect();
    let joined = crate::bsp_clearance::RouteChecker::for_indices(&geometry.mesh, &indices)?;
    let edited: BTreeMap<_, _> = project.scene.iter().map(|object| (object.id.as_str(), object)).collect();
    let mut issues = Vec::new();
    for (imported, map, path) in [(false, base, &source.preserved_path), (true, donor, &plan.donor_source.preserved_path)] {
        if imported && !plan.include_donor_scenery { continue; }
        let mut candidates = Vec::new();
        for original in map.objects.iter().filter(|object| object.kind == "Scenery" && object.tag_id.is_some()) {
            let object = if imported { original } else { edited.get(original.id.as_str()).copied().unwrap_or(original) };
            let local = object.position;
            let position = if imported {
                transform(local.map(f64::from), plan.translation, plan.yaw_degrees).map(|v| v as f32)
            } else { local };
            let floor_height = joined.native_ground_z([position[0], position[1], position[2] + 0.04], 12.);
            if floor_height.is_none_or(|floor| position[2] - floor > 0.35) {
                candidates.push((object, position, floor_height));
            }
        }
        if candidates.is_empty() { continue; }
        let (collision, _) = maps::collision_source(path, map)?;
        let source_floor = crate::bsp_clearance::RouteChecker::for_part(&collision, if imported { plan.donor_bsp_index } else { plan.base_bsp_index })?;
        for (object, position, floor_height) in candidates {
            let [x, y, z] = object.position;
            if source_floor.native_ground_z([x, y, z + 0.04], 0.5).is_some_and(|floor| z - floor <= 0.15) {
                issues.push(TerrainSceneryIssue { id: object.id.clone(), name: object.name.clone(), imported, position, floor_height });
            }
        }
    }
    Ok(issues)
}

pub fn generate_project(
    project: &Project,
    base: &MapInspection,
    cancel: &AtomicBool,
) -> Result<AssemblyGeometry> {
    let source = project
        .source
        .as_ref()
        .ok_or_else(|| SparkError::Invalid("Import the destination map first".into()))?;
    let assembly = project
        .bsp_assembly
        .as_ref()
        .ok_or_else(|| SparkError::Invalid("No BSP assembly is authored".into()))?;
    let mut geometry = generate(&source.preserved_path, base, assembly, cancel)?;
    retain_base_portals(project, base, &mut geometry)?;
    add_outdoor_sky_splits(project, assembly, &mut geometry)?;
    Ok(geometry)
}

fn outdoor_cut(plan: &BspAssembly) -> Option<(V, V)> {
    let (Some(fraction), [start, end]) = (plan.outdoor_sky_split, plan.tunnel_points.as_slice()) else {
        return None;
    };
    let delta = sub(*end, *start);
    Some((add(*start, mul(delta, fraction)), delta))
}

pub(crate) fn outdoor_sky_witnesses(plan: &BspAssembly) -> Option<[[f32; 3]; 2]> {
    let (center, delta) = outdoor_cut(plan)?;
    let shift = mul(delta, 0.5 / delta[0].hypot(delta[1]));
    let eye = add(center, [0., 0., 0.65]);
    Some([sub(eye, shift), add(eye, shift)].map(|point| point.map(|axis| axis as f32)))
}

pub(crate) fn outdoor_stock_sky(plan: &BspAssembly) -> Result<String> {
    let source = &plan.donor_source;
    let metadata = crate::bsp_audio::inspect_ambience_for_bsp(&source.preserved_path, &source.sha256, Some(plan.donor_bsp_index))?;
    let slots = metadata.bsps.first().ok_or_else(|| SparkError::Invalid("Stock sky source has no selected BSP".into()))?
        .clusters.iter().filter_map(|cluster| usize::try_from(cluster.sky).ok()).collect::<std::collections::BTreeSet<_>>();
    if slots.len() != 1 { return invalid(format!("{} must have one original outdoor sky on the selected BSP", plan.donor_title)); }
    metadata.skies.get(*slots.first().unwrap()).and_then(Option::as_ref).cloned()
        .ok_or_else(|| SparkError::Invalid("Original outdoor sky dependency is missing".into()))
}

pub(crate) fn verify_compiled_outdoor_sky_splits(project: &Project, path: &Path, map: &MapInspection) -> Result<usize> {
    let cuts = project.inherited_bsp_connections.iter().chain(project.bsp_assembly.iter())
        .filter_map(|plan| outdoor_sky_witnesses(plan).map(|witnesses| (plan, witnesses))).collect::<Vec<_>>();
    if cuts.is_empty() { return Ok(0); }
    let ambience = crate::bsp_audio::inspect_ambience_for_bsp(path, &map.sha256, Some(0))?;
    let native = ambience.bsps.first().ok_or_else(|| SparkError::Invalid("Outdoor sky split output has no BSP".into()))?;
    let tree = native.listener_tree.as_ref()
        .ok_or_else(|| SparkError::Invalid("Outdoor sky split output has no native cluster tree".into()))?;
    for (plan, [base, donor]) in &cuts {
        let behind = tree.cluster_at(*base);
        let ahead = tree.cluster_at(*donor);
        if behind.is_none() || ahead.is_none() || behind == ahead {
            return invalid(format!("Outdoor sky split at ({:.2}, {:.2}, {:.2}) did not separate native road clusters. Adjust the seam plane before accepting this build.", donor[0], donor[1], donor[2]));
        }
        let read_sky = |cluster: usize| native.clusters.get(cluster)
            .and_then(|cluster| usize::try_from(cluster.sky).ok())
            .and_then(|slot| ambience.skies.get(slot))
            .and_then(Option::as_deref);
        let expected = outdoor_stock_sky(plan)?;
        let equal = |first: &str, second: &str| first.replace('\\', "/").eq_ignore_ascii_case(&second.replace('\\', "/"));
        if !read_sky(ahead.unwrap()).is_some_and(|sky| equal(sky, &expected))
            || read_sky(behind.unwrap()).is_some_and(|sky| equal(sky, &expected))
        {
            return invalid(format!("Compiled {} road clusters did not retain distinct stock sky assignments", plan.donor_title));
        }
    }
    Ok(cuts.len())
}

fn add_outdoor_sky_splits(
    project: &Project,
    assembly: &BspAssembly,
    geometry: &mut AssemblyGeometry,
) -> Result<()> {
    let plans = project.inherited_bsp_connections.iter().chain(std::iter::once(assembly));
    let splits = plans.filter_map(outdoor_cut).collect::<Vec<_>>();
    if splits.is_empty() { return Ok(()); }
    let hull = visibility_solid(&geometry.mesh, &geometry.triangle_materials, &geometry.materials)?;
    let slot = geometry.materials.iter().position(|material| material.name == "+portal")
        .ok_or_else(|| SparkError::Invalid("Outdoor sky split has no native portal material".into()))?;
    for (center, delta) in splits {
        let surface = crate::bsp_visibility::complete_portal_section(&hull, center, delta)?;
        if geometry.mesh.indices.len() / 3 + surface.triangles.len() > MAX_OUTPUT_TRIANGLES {
            return invalid("Outdoor sky boundary exceeds the native source triangle budget");
        }
        let first = (geometry.mesh.positions.len() / 3) as u32;
        let n = [-delta[0] / delta[0].hypot(delta[1]), -delta[1] / delta[0].hypot(delta[1]), 0.];
        for point in surface.points {
            geometry.mesh.positions.extend(point.map(|axis| axis as f32));
            geometry.mesh.normals.extend(n.map(|axis| axis as f32));
            geometry.mesh.uvs.extend([0., 0.]);
        }
        for triangle in surface.triangles {
            geometry.mesh.indices.extend(triangle.map(|i| first + i as u32));
            geometry.triangle_materials.push(slot);
        }
        geometry.report.portal_count += 1;
        geometry.report.output_triangles = geometry.mesh.indices.len() / 3;
    }
    Ok(())
}

pub(crate) fn same_portal_perimeter(a: &[V], b: &[V]) -> bool {
    // Tool can subdivide polygon edges when it welds the exact portal to
    // adjacent structure triangles. Compare continuous edges in both directions.
    const TOLERANCE_SQUARED: f64 = 0.002 * 0.002;
    let is_on_boundary = |point, ring: &[V]| {
        ring.iter().zip(ring.iter().cycle().skip(1)).any(|(&start, &end)| {
            let edge = sub(end, start);
            let length_squared = dot(edge, edge);
            let offset = sub(point, start);
            let residual = if length_squared > 0. {
                sub(offset, mul(edge, (dot(offset, edge) / length_squared).clamp(0., 1.)))
            } else {
                offset
            };
            dot(residual, residual) <= TOLERANCE_SQUARED
        })
    };
    a.len() >= 3 && b.len() >= 3
        && a.iter().all(|&point| is_on_boundary(point, b))
        && b.iter().all(|&point| is_on_boundary(point, a))
}

fn find_compiled_sky_portal(outline: &[V], compiled: &[maps::CompiledPortal]) -> Result<Option<usize>> {
    let mut candidates = compiled.iter().enumerate().filter(|(_, portal)| same_portal_perimeter(outline, &portal.ring));
    let Some((index, portal)) = candidates.next() else {
        return Ok(None);
    };
    if candidates.next().is_some() {
        return invalid("Compiled BSP has overlapping restored sky portals");
    }
    if portal.flags != 0 || portal.front_cluster < 0 || portal.back_cluster < 0
        || portal.front_cluster == portal.back_cluster
    {
        return invalid("A compiled sky portal with the same outline has incompatible flags or cluster boundaries");
    }
    Ok(Some(index))
}

pub(crate) fn verify_compiled_sky_portals(
    manifest: &serde_json::Value,
    path: &Path,
    map: &MapInspection,
) -> Result<usize> {
    let Some(value) = manifest.get("exactSkyPortals") else { return Ok(0) };
    let outlines: Vec<Vec<V>> = serde_json::from_value(value.clone())?;
    if outlines.is_empty() { return Ok(0); }
    let compiled = maps::compiled_portals(path, map, 0)?;
    let mut matched = std::collections::BTreeSet::new();
    for outline in &outlines {
        let index = find_compiled_sky_portal(outline, &compiled)?
            .ok_or_else(|| SparkError::Invalid("Compiled BSP is missing a restored sky portal between distinct clusters".into()))?;
        if !matched.insert(index) {
            return invalid("Authored sky portal outlines overlap");
        }
    }
    Ok(matched.len())
}

fn inherited_sky_portals(
    connections: &[BspAssembly],
    compiled: &[maps::CompiledPortal],
) -> Result<(Vec<Vec<V>>, std::collections::BTreeSet<usize>)> {
    let mut outlines = Vec::new();
    let mut matched = std::collections::BTreeSet::new();
    for plan in connections.iter().filter(|plan| plan.restore_donor_sky_portals) {
        let source = &plan.donor_source;
        let donor = maps::inspect_map(&source.preserved_path, source.resource_directory.as_deref())?;
        for outline in donor_sky_portal_outlines(plan, &donor)? {
            if outlines.iter().any(|previous: &Vec<V>| same_portal_perimeter(previous, &outline)) {
                return invalid(format!("Inherited {} sky portal overlaps another selected doorway", plan.donor_title));
            }
            if let Some(index) = find_compiled_sky_portal(&outline, compiled)
                .map_err(|err| SparkError::Invalid(format!("Inherited {} sky portal: {err}", plan.donor_title)))?
            {
                matched.insert(index);
            }
            // A creator can enable this on an earlier donor whose last build
            // predates sky-portal restoration. The output must still prove a
            // unique exact cut between two clusters before it is accepted.
            outlines.push(outline);
        }
    }
    Ok((outlines, matched))
}

pub(crate) fn verify_compiled_inherited_sky_portals(project: &Project, path: &Path, map: &MapInspection) -> Result<usize> {
    if !project.inherited_bsp_connections.iter().any(|plan| plan.restore_donor_sky_portals) {
        return Ok(0);
    }
    let native = maps::compiled_portals(path, map, 0)?;
    let (expected, matched) = inherited_sky_portals(&project.inherited_bsp_connections, &native)?;
    if matched.len() != expected.len() {
        return invalid("Native BSP partition omitted a restored doorway sky portal");
    }
    Ok(matched.len())
}

fn retain_base_portals(project: &Project, base: &MapInspection, geometry: &mut AssemblyGeometry) -> Result<()> {
    if !project.inherited_bsp_connections.is_empty() {
        let source = project.source.as_ref().ok_or_else(|| SparkError::Invalid("Missing base source".into()))?;
        let slot = geometry.materials.iter().position(|material| material.name == "+portal")
            .ok_or_else(|| SparkError::Invalid("Connected world has no portal source material".into()))?;
        if base.mesh.parts.len() != 1 {
            return invalid("Retaining visibility cuts requires a single compiled BSP");
        }
        let rings = maps::compiled_portals(&source.preserved_path, base, 0)?;
        let (exact, matched) = inherited_sky_portals(&project.inherited_bsp_connections, &rings)?;
        let sky_planes = project.inherited_bsp_connections.iter().chain(project.bsp_assembly.iter())
            .filter_map(outdoor_cut).collect::<Vec<_>>();
        let on_rebuilt_plane = |ring: &[V]| sky_planes.iter().any(|&(center, delta)| ring.iter().all(|&p|
            dot(sub(p, center), [delta[0], delta[1], 0.]).abs() <= 0.002 * delta[0].hypot(delta[1])));
        let cuts: Vec<_> = rings.iter().enumerate()
            .filter(|(index, portal)| !matched.contains(index) && portal.flags == 0 && !on_rebuilt_plane(&portal.ring))
            .filter_map(|(_, portal)| crate::bsp_visibility::retained_tunnel_quad(&portal.ring).ok())
            .collect();
        let needs_review = rings.len() - cuts.len() - matched.len();
        geometry.report.portal_count += append_exact_portals(
            &exact, &mut geometry.mesh, &mut geometry.materials, &mut geometry.triangle_materials,
        )?;
        geometry.exact_sky_portals.extend(exact);
        if needs_review > 0 {
            geometry.report.warnings.push(format!(
                "{needs_review} inherited portal outlines need source review. This rebuild retains the simple tunnel cuts and regenerates visibility for the rest.",
            ));
        }
        if geometry.mesh.indices.len() / 3 + cuts.len() * 2 > MAX_OUTPUT_TRIANGLES {
            return invalid("Retained portal cuts exceed the connected source triangle budget");
        }
        for points in cuts {
            let n = normal(points[0], points[1], points[2]);
            let start = geometry.mesh.positions.len() as u32 / 3;
            for point in points {
                geometry.mesh.positions.extend(point.map(|v| v as f32));
                geometry.mesh.normals.extend(n.map(|v| v as f32));
                geometry.mesh.uvs.extend([0., 0.]);
            }
            geometry.mesh.indices.extend([start, start + 1, start + 2, start, start + 2, start + 3]);
            geometry.triangle_materials.extend([slot, slot]);
            geometry.report.portal_count += 1;
        }
        geometry.report.output_triangles = geometry.mesh.indices.len() / 3;
    }
    Ok(())
}

/// Generate independently closed regions with the same floor through the
/// common passage. The ordinary single-world join remains a separate action.
pub fn generate_partitioned_project(
    project: &Project, base: &MapInspection, cancel: &AtomicBool,
) -> Result<PartitionedAssembly> {
    let source = project.source.as_ref().ok_or_else(|| SparkError::Invalid("Missing base source".into()))?;
    let assembly = project.bsp_assembly.as_ref().ok_or_else(|| SparkError::Invalid("Author a BSP connection first".into()))?;
    assembly.validate()?;
    if !matches!(source.cache_version, 609 | 13) || source.sha256 != base.sha256 || maps::hash_file(&source.preserved_path)? != base.sha256 {
        return invalid("Open the exact preserved CE609 or MCC13 base for a native partition");
    }
    assembly.validate_partition_route()?;
    let start = assembly.tunnel_points[0];
    let end = assembly.tunnel_points[1];
    let delta = sub(end, start);
    let length = delta[0].hypot(delta[1]);
    let direction = mul(delta, 1. / length);
    let aim = [direction[0], direction[1], 0.];
    let donor = maps::inspect_map(&assembly.donor_source.preserved_path, assembly.donor_source.resource_directory.as_deref())?;
    if donor.sha256 != assembly.donor_source.sha256 { return invalid("The preserved donor changed"); }
    if donor.mesh.parts.len() != 1 { return invalid("Choose a donor map with exactly one native BSP"); }
    let base_count = base.mesh.parts.len();
    let retaining = base_count > 1;
    if base_count == 0 || base_count >= 16 || assembly.base_bsp_index >= base_count
        || (retaining && !can_extend_partitions(project, base))
    {
        return invalid("Choose a retained MCC13 assembly with fewer than sixteen native BSPs and an existing entrance slot");
    }
    let port = projected_bounds(&base.mesh, assembly.base_bsp_index, [0.; 3], 0., aim)?[1].max(dot(start, aim));
    let arrival = projected_bounds(&donor.mesh, assembly.donor_bsp_index, assembly.translation, assembly.yaw_degrees, aim)?[0].min(dot(end, aim));
    let separation_axis = if arrival - port >= 8. {
        aim
    } else if retaining {
        // Keep every original BSP physically separate from a vertically
        // offset donor. Only the new ramp and shared landing may cross layers.
        let vertical = [0., 0., if end[2] >= start[2] { 1. } else { -1. }];
        let mut retained_top = f64::NEG_INFINITY;
        for slot in 0..base_count {
            retained_top = retained_top.max(projected_bounds(&base.mesh, slot, [0.; 3], 0., vertical)?[1]);
        }
        let [donor_bottom, _] = projected_bounds(
            &donor.mesh, assembly.donor_bsp_index, assembly.translation, assembly.yaw_degrees, vertical,
        )?;
        if donor_bottom - retained_top < 8. {
            return invalid("Leave eight world units of horizontal separation, or place the entire donor eight units above or below every retained BSP");
        }
        vertical
    } else {
        return invalid("Leave at least eight world units between the projected region bounds for the overlap, caps and visibility cuts");
    };
    // A new corridor enters the existing floor before the retained wall.
    // Its first authored point is the center of the shared switch area.
    let center = if retaining { start } else { add(start, mul(direction, (port + arrival) * 0.5 - dot(start, aim))) };
    let vertical_join = separation_axis[2] != 0.;
    let overlap_direction = if vertical_join { aim } else { direction };
    let offset = |distance| add(center, mul(overlap_direction, distance));
    let seam = PartitionRoute {
        start, end, cap_before: offset(-3.), cap_after: offset(3.),
        overlap_before: offset(-2.3), overlap_after: offset(2.3), separation_axis,
        donor_grade_start: if vertical_join { retained_grade_start(start, end) } else { None },
    };
    let overlap = [seam.overlap_before, seam.overlap_after];
    let (left, left_floor) = if retaining {
        let (collision, _) = maps::collision_source(&source.preserved_path, base)?;
        let checker = crate::bsp_clearance::RouteChecker::for_part(&collision, assembly.base_bsp_index)?;
        let mut approach = assembly.clone();
        // This is a bounded clearance sample, not another authored connection.
        approach.separate_native_bsps = false;
        approach.base_bsp_index = 0;
        approach.tunnel_points = overlap.to_vec();
        checker.verify(&approach).map_err(|e| SparkError::Invalid(format!("Shared passage in retained BSP {}: {e}", assembly.base_bsp_index)))?;
        checker.verify_return(&approach)?;
        (None, Some(checker.floor_profile(overlap)?))
    } else {
        let (mut geometry, floor) = generate_end(&source.preserved_path, base, assembly, cancel, Some((&seam, PartitionEnd::Base)), &project.inherited_bsp_connections)?;
        retain_base_portals(project, base, &mut geometry)?;
        add_outdoor_sky_splits(project, assembly, &mut geometry)?;
        (Some(geometry), floor)
    };
    let (right, right_floor) = generate_end(&source.preserved_path, base, assembly, cancel, Some((&seam, PartitionEnd::Donor)), &[])?;
    let (left_floor, right_floor) = left_floor.zip(right_floor).ok_or_else(|| SparkError::Invalid("Both partitions require shared floor measurements".into()))?;
    let overlap_samples = left_floor.len();
    if overlap_samples == 0 || overlap_samples != right_floor.len() { return invalid("Partition floor sample sets differ"); }
    let max_floor_delta = left_floor.into_iter().zip(right_floor).map(|(a, b)| (a - b).abs()).fold(0., f64::max);
    if max_floor_delta > 0.02 {
        return invalid(&format!("The shared floors differ by {max_floor_delta:.3} world units. Align the two passage profiles before compiling"));
    }
    let forward = [direction[0], direction[1], 0.];
    let trigger = |from, to, distance: f64| partition_switch(
        from, to, offset(distance - 0.45), forward, assembly.tunnel_width, assembly.tunnel_height,
    );
    Ok(PartitionedAssembly {
        base: left, donor: right,
        switches: [trigger(assembly.base_bsp_index, base_count, 1.3),
                   trigger(base_count, assembly.base_bsp_index, -1.3)],
        overlap, overlap_samples, max_floor_delta,
    })
}
/// Recover the existing floor material at an Atlas road landing when adapting a
/// connection recipe from a different compiled parent.
pub fn retained_road_shader(project: &Project, base: &MapInspection, plan: &BspAssembly) -> Result<String> {
    let source = project.source.as_ref().filter(|source| source.sha256 == base.sha256)
        .ok_or_else(|| SparkError::Invalid("The retained road source does not match the inspected BSP".into()))?;
    let start = *plan.tunnel_points.first()
        .ok_or_else(|| SparkError::Invalid("Pick a road landing before choosing its material".into()))?;
    let (mesh, faces) = maps::collision_source(&source.preserved_path, base)?;
    let (floor, face) = terrain::source_floor(&mesh, &faces, plan.base_bsp_index, start, 0.65)?;
    if (floor[2] - start[2]).abs() > 0.12 {
        return invalid("The landing has another surface overhead. Choose its environment material explicitly.");
    }
    let shader = base.tags.iter().find(|tag| Some(tag.id) == faces[face].shader && tag.class == "senv")
        .ok_or_else(|| SparkError::Invalid("Choose a source environment material for the road".into()))?;
    safe_relative(&shader.path)?;
    Ok(shader.path.clone())
}

/// Build only the crossing. Fit its switch footprints against the intact native source BSPs.
pub fn generate_preserved_connector(
    project: &Project, base: &MapInspection, cancel: &AtomicBool,
) -> Result<PreservedConnector> {
    generate_preserved_connector_for_slots(project, base, None, false, [false; 2], &[Default::default(), Default::default()], cancel)
}

/// Rebuild a leaf connector in its existing physical slots. The caller still
/// owns the staged native structures and the donor's scenario placements.
/// Resolve a unique inherited leaf from the source cache. Select by topology
/// and donor tag identity rather than assuming that it occupies the last slots.
pub fn inherited_connector_slots(project: &Project, base: &MapInspection) -> Result<[usize; 2]> {
    let plan = project.bsp_assembly.as_ref().ok_or_else(|| SparkError::Invalid("Select an inherited connector".into()))?;
    let source = project.source.as_ref().ok_or_else(|| SparkError::Invalid("Missing compiled connector source".into()))?;
    let mut inherited = project.inherited_bsp_connections.iter().enumerate()
        .filter(|(_, prior)| plan.matches_inherited_connector(prior));
    let prior_index = inherited.next().map(|(index, _)| index);
    if source.sha256 != base.sha256 || base.header.version != 13 || base.header.scenario_type != 1
        || !plan.rebuild_native_connector || prior_index.is_none() || inherited.next().is_some()
    {
        return invalid("Select an inherited MCC13 connector and keep its two stock BSP placements");
    }
    let donor = maps::inspect_map(&plan.donor_source.preserved_path, plan.donor_source.resource_directory.as_deref())?;
    if donor.sha256 != plan.donor_source.sha256 { return invalid("The original connector donor has changed"); }
    let donor_paths = maps::scenario_bsp_tag_paths(&plan.donor_source.preserved_path, &donor)?;
    let donor_path = donor_paths.get(plan.donor_bsp_index).ok_or_else(|| SparkError::Invalid("Missing original donor BSP".into()))?;
    let suffix = format!("\\{}", donor_path.replace('/', "\\").to_ascii_lowercase());
    let native = maps::scenario_bsp_transitions(&source.preserved_path, base)?;
    // A retained entrance may already have a rebuilt tag at the same slot.
    // The complete saved connection order can prove that identity independently of its name.
    let recorded_island = atlas_native_slot(&project.inherited_bsp_connections, native.bsp_count, prior_index).ok();
    let mut slots = None;
    for (island, path) in native.bsp_tag_paths.iter().enumerate() {
        if Some(island) != recorded_island && !path.replace('/', "\\").to_ascii_lowercase().ends_with(&suffix) { continue; }
        for connector in 0..native.bsp_count {
            if review_leaf_switches(plan.base_bsp_index, [connector, island], native.bsp_count, &native.transitions)
                && slots.replace([connector, island]).is_some()
            {
                return invalid("More than one inherited connector matches these source BSPs");
            }
        }
    }
    slots.ok_or_else(|| SparkError::Invalid("This inherited connection is no longer an isolated four-switch leaf".into()))
}

pub fn generate_editor_connector(project: &Project, base: &MapInspection, cancel: &AtomicBool) -> Result<PreservedConnector> {
    if !project.bsp_assembly.as_ref().is_some_and(|plan| plan.rebuild_native_connector) {
        return generate_preserved_connector(project, base, cancel);
    }
    let [connector, donor] = inherited_connector_slots(project, base)?;
    let generated = rebuild_preserved_connector(project, base, connector, donor, cancel)?;
    let source = project.source.as_ref().unwrap();
    let native = maps::scenario_bsp_transitions(&source.preserved_path, base)?;
    for switch in &generated.switches {
        if !native.transitions.iter().any(|row| row.trigger_name == switch.name && row.geometry.as_ref().is_some_and(
            |geometry| crate::native_operations::volume_geometry_close(geometry, &switch.geometry))) {
            return invalid(format!("Retained switch {} must stay in place near ({:.3}, {:.3}, {:.3}). Keep both landings fixed and edit the middle of the connector.",
                switch.name, switch.geometry.corner[0], switch.geometry.corner[1], switch.geometry.corner[2]));
        }
    }
    Ok(generated)
}

pub fn rebuild_preserved_connector(
    project: &Project, base: &MapInspection, connector_slot: usize, donor_slot: usize, cancel: &AtomicBool,
) -> Result<PreservedConnector> {
    generate_preserved_connector_for_slots(project, base, Some([connector_slot, donor_slot]), false, [false; 2], &[Default::default(), Default::default()], cancel)
}

/// Rebuild a leaf in its original slots and open the explicitly selected ends.
pub fn rebuild_preserved_connector_with_entrances(
    project: &Project, base: &MapInspection, connector_slot: usize, donor_slot: usize,
    open_entrances: [bool; 2], reviewed_seals: [&[NativeSeal]; 2], cancel: &AtomicBool,
) -> Result<PreservedConnector> {
    let repairs = reviewed_seals.map(|seals| ReviewedEntranceRepair { seals: seals.to_vec(), ..Default::default() });
    rebuild_preserved_connector_with_repairs(project, base, connector_slot, donor_slot, open_entrances, &repairs, cancel)
}

pub fn rebuild_preserved_connector_with_repairs(
    project: &Project, base: &MapInspection, connector_slot: usize, donor_slot: usize,
    open_entrances: [bool; 2], repairs: &[ReviewedEntranceRepair; 2], cancel: &AtomicBool,
) -> Result<PreservedConnector> {
    generate_preserved_connector_for_slots(project, base, Some([connector_slot, donor_slot]), false, open_entrances, repairs, cancel)
}

/// Author one spoke without dropping the junction's other native routes. The
/// whole authored junction must still be compiled and reviewed together.
pub fn rebuild_preserved_junction_spoke(
    project: &Project, base: &MapInspection, connector: usize, junction: usize,
    entrance_repairs: [Option<&ReviewedEntranceRepair>; 2], cancel: &AtomicBool,
) -> Result<PreservedConnector> {
    let open_entrances = entrance_repairs.map(|repair| repair.is_some());
    let repairs = entrance_repairs.map(|repair| repair.cloned().unwrap_or_default());
    generate_preserved_connector_for_slots(project, base, Some([connector, junction]),
        true, open_entrances, &repairs, cancel)
}

fn generate_preserved_connector_for_slots(
    project: &Project, base: &MapInspection, replacement: Option<[usize; 2]>, junction_spoke: bool,
    open_entrances: [bool; 2], repairs: &[ReviewedEntranceRepair; 2], cancel: &AtomicBool,
) -> Result<PreservedConnector> {
    let plan = project.bsp_assembly.as_ref().ok_or_else(|| SparkError::Invalid("Author a BSP connection first".into()))?;
    let source = project.source.as_ref().ok_or_else(|| SparkError::Invalid("Missing base source".into()))?;
    plan.validate()?;
    let count = base.mesh.parts.len();
    let parent_valid = match replacement {
        None => can_preserve_connector_parent(project, base, plan) && count <= 14,
        Some(_) => base.header.version == 13 && base.header.scenario_type == 1 && (3..=16).contains(&count),
    };
    if !plan.separate_native_bsps || !parent_valid
        || source.sha256 != base.sha256 || maps::hash_file(&source.preserved_path)? != base.sha256
        || plan.donor_source.cache_version != 609 || plan.yaw_degrees != 0. || !plan.native_seals.is_empty() {
        return invalid("An intact connector needs a compatible native parent, two available or reviewed replacement slots, one standard CE donor, translation without yaw and no source seal edits");
    }
    let donor = maps::inspect_map(&plan.donor_source.preserved_path, plan.donor_source.resource_directory.as_deref())?;
    if donor.sha256 != plan.donor_source.sha256 || donor.header.extended || donor.header.version != 609
        || donor.header.scenario_type != 1 || donor.mesh.parts.len() != 1 {
        return invalid("The exact standard single-BSP Custom Edition multiplayer donor is required");
    }
    if plan.translation != [0.; 3] {
        maps::preflight_bsp_relocation(&plan.donor_source.preserved_path, &donor, plan.translation)?;
    }
    let route = &plan.tunnel_points;
    let (start, end) = (route[0], *route.last().unwrap());
    let base_forward = horizontal_direction(&route[..2]);
    let donor_forward = horizontal_direction(&route[route.len() - 2..]);
    let forward = horizontal_direction(&[start, end]);
    let bent = route.len() > 2;
    let side = mul([-forward[1], forward[0], 0.], f64::from(plan.tunnel_width) / 2.);
    let mut review = plan.clone();
    review.separate_native_bsps = false;
    review.preserve_donor_bsp = false;
    review.rebuild_native_connector = false;
    review.tunnel_bake_fill = false;
    review.directional_donor_landing = false;
    review.base_bsp_index = 0;

    let prior = maps::scenario_bsp_transitions(&source.preserved_path, base)?;
    let [corridor, island] = replacement.unwrap_or([count, count + 1]);
    let mut retained_switches = prior.transitions;
    if let Some(slots) = replacement {
        let donor_tags = maps::scenario_bsp_tag_paths(&plan.donor_source.preserved_path, &donor)?;
        let donor_suffix = format!("\\{}", donor_tags[0]).replace('/', "\\").to_ascii_lowercase();
        let same_donor = prior.bsp_tag_paths.get(island).is_some_and(|tag|
            tag.replace('/', "\\").to_ascii_lowercase().ends_with(&donor_suffix));
        let recorded_donor = plan.rebuild_native_connector && project.inherited_bsp_connections.iter().enumerate()
            .find(|(_, prior)| plan.matches_inherited_connector(prior))
            .and_then(|(index, _)| atlas_native_slot(&project.inherited_bsp_connections, count, Some(index)).ok()) == Some(island);
        if junction_spoke {
            let original_junction = project.inherited_bsp_connections.iter().enumerate().any(|(index, prior)|
                prior.preserve_donor_bsp && prior.donor_source.sha256 == plan.donor_source.sha256
                && prior.donor_bsp_index == plan.donor_bsp_index
                && atlas_native_slot(&project.inherited_bsp_connections, count, Some(index)).ok() == Some(island));
            if !plan.rebuild_native_connector || !(same_donor || original_junction)
                || !review_junction_spoke(plan.base_bsp_index, slots, count, &retained_switches)
            {
                return invalid("Select the original junction and a continuous two-ended connector attached to it");
            }
            // Keep the other spokes' switch volumes in the spacing review.
            retained_switches.retain(|switch| switch.source_bsp != corridor && switch.destination_bsp != corridor);
        } else {
            if (!same_donor && !recorded_donor) || !review_leaf_switches(plan.base_bsp_index, slots, count, &retained_switches) {
                return invalid("Replacement slots must be the existing four-switch leaf and its original donor BSP");
            }
            retained_switches.retain(|switch| !slots.contains(&switch.source_bsp)
                && !slots.contains(&switch.destination_bsp));
        }
    }
    let retained_slots = || (0..count).filter(|slot| replacement.is_none_or(|slots| !slots.contains(slot)));
    let retained_donor_cut = repairs[1].use_retained_geometry;
    let has_extra_mouths = |repair: &ReviewedEntranceRepair|
        repair.secondary_apron.is_some() || !repair.additional_aprons.is_empty();
    if repairs[0].use_retained_geometry || has_extra_mouths(&repairs[0])
        || has_extra_mouths(&repairs[1]) && !retained_donor_cut
        || retained_donor_cut && (!open_entrances[1] || replacement.is_none() || !plan.rebuild_native_connector)
    {
        return invalid("A retained donor cut needs the original native slots and a reviewed donor entrance");
    }
    let use_compiled_donor = replacement.is_some() && plan.rebuild_native_connector
        && (!open_entrances[1] || retained_donor_cut);
    let (donor_layout, donor_index, stock_shift) = if use_compiled_donor {
        (base, island, [0.; 3])
    } else {
        (&donor, 0, plan.translation)
    };
    let common_separation = intact_common_separation(&base.mesh, retained_slots(), &donor_layout.mesh,
        donor_index, stock_shift, forward)?;

    let (base_collision, _) = maps::collision_source(&source.preserved_path, base)?;
    let stock_collision = if use_compiled_donor { None } else {
        Some(maps::collision_source(&plan.donor_source.preserved_path, &donor)?.0)
    };
    let donor_collision = stock_collision.as_ref().unwrap_or(&base_collision);
    let mut donor_vehicles = Vec::new();
    let mut base_vehicles = crate::bsp_vehicles::edited_base_vehicles(project, base)?;
    if let Some(slots) = replacement {
        let (_, owners) = crate::bsp_audio::inspect_placement_regions(&source.preserved_path, &base.sha256,
            base_vehicles.iter().map(|row| row.position))?;
        base_vehicles.retain(|row| {
            let owner = owners.unique_slot(row.position);
            if use_compiled_donor && owner == Some(island) { donor_vehicles.push(row.clone()); }
            owner.is_none_or(|slot| !slots.contains(&slot))
        });
    }
    if !use_compiled_donor {
        donor_vehicles = maps::scenario_vehicles(&plan.donor_source.preserved_path, &donor)?;
    }
    let base_span = intact_span_before_vehicles(start, mul(base_forward, -1.), plan.tunnel_width, plan.tunnel_height,
        base_vehicles.iter().filter(|row| row.tag.is_some()).map(|row| row.position.map(f64::from)));
    for (&open, repair) in open_entrances.iter().zip(repairs) {
        if !(0. ..=0.05).contains(&repair.rear_floor_relief) || !(0. ..=0.3).contains(&repair.level_floor_fill)
            || repair.weld_edges.len() > 8 || repair.sky_edge_splits.len() > 8
            || repair.stock_seam_faces.len() > 8 || repair.reclip_stock_portals.iter().map(Vec::len).sum::<usize>() > 16
            || !(0. ..=0.16).contains(&repair.mouth_side_allowance)
            || repair.merge_stock_portals.len() > 16 || repair.pad_stock_portals.len() > 16
            || repair.preserve_stock_portal_boundaries && repair.pad_stock_portals.is_empty()
            || !(-0.05..=0.05).contains(&repair.reclip_plane_offset)
            || repair.reclip_plane_offset != 0. && repair.reclip_stock_portals.is_empty() {
            return invalid("Entrance repair exceeds the reviewed floor relief, fill or weld budget");
        }
        if !open && (!repair.seals.is_empty() || !repair.stock_seam_faces.is_empty() || repair.rear_floor_relief != 0. || repair.level_floor_fill != 0.
            || repair.vehicle_ramp.is_some() || !repair.weld_edges.is_empty()
            || !repair.sky_edge_splits.is_empty() || repair.mouth_side_allowance != 0.
            || !repair.reclip_stock_portals.is_empty() || !repair.merge_stock_portals.is_empty() || repair.keep_environment_portals
            || !repair.pad_stock_portals.is_empty()) {
            return invalid("A reviewed entrance repair requires a rebuilt entrance");
        }
        if repair.vehicle_ramp.is_some() && (repair.rear_floor_relief != 0. || repair.level_floor_fill != 0.) {
            return invalid("Use a single reviewed floor repair for each rebuilt entrance");
        }
    }
    if open_entrances.contains(&true) && (plan.open_road || plan.arch_segments.is_some()) {
        return invalid("Use a rectangular tunnel when rebuilding a stock entrance cut");
    }
    let entrance = open_entrances[0].then(|| {
        rebuild_entrance_source(&source.preserved_path, base, plan,
            EntranceCut { source: 0, slot: plan.base_bsp_index, translation: [0.; 3], apron: [start, route[1]],
                max_run: if junction_spoke { JUNCTION_ENTRANCE_RUN } else { STANDARD_ENTRANCE_RUN },
                repair: &repairs[0] }, cancel)
    }).transpose()?;
    let donor_entrance = open_entrances[1].then(|| {
        let donor_path = if use_compiled_donor { &source.preserved_path } else { &plan.donor_source.preserved_path };
        rebuild_entrance_source(donor_path, donor_layout, plan,
            EntranceCut { source: 1, slot: donor_index, translation: stock_shift, apron: [end, route[route.len() - 2]],
                max_run: STANDARD_ENTRANCE_RUN,
                repair: &repairs[1] }, cancel)
    }).transpose()?;
    let base_checker = match &entrance {
        Some(cut) => crate::bsp_clearance::RouteChecker::new(&cut.collision)
            .map_err(|error| SparkError::Invalid(format!("Rebuilt ground landing: {error}")))?,
        None => crate::bsp_clearance::RouteChecker::for_part(&base_collision, plan.base_bsp_index)?,
    };
    let base_road = uses_profiled_road_landing(plan).then(||
        atlas_road_landing(&base_checker, &review, start, base_forward, [0.; 3], base_span, false))
        .transpose().map_err(|error| SparkError::Invalid(format!("Retained connector landing: {error}")))?;
    let base_landing = match base_road {
        Some(road) => (road.overlap(), road.span, 0.),
        None => choose_intact_landing_bounded(&base_checker, &mut review, start, [0.; 3], base_forward, base_span)
            .map_err(|error| SparkError::Invalid(format!("Retained connector landing: {error}")))?,
    };
    let donor_span = intact_span_before_vehicles(end, donor_forward, plan.tunnel_width, plan.tunnel_height,
        donor_vehicles.iter().map(|row| add(row.position.map(f64::from), stock_shift)));
    let (checker, donor_clearance_shift) = match &donor_entrance {
        Some(cut) => (crate::bsp_clearance::RouteChecker::new(&cut.collision)
            .map_err(|error| SparkError::Invalid(format!("Rebuilt donor landing: {error}")))?, [0.; 3]),
        None => (crate::bsp_clearance::RouteChecker::for_part(donor_collision, donor_index)?, stock_shift),
    };
    let donor_road = uses_profiled_road_landing(plan).then(||
        atlas_road_landing(&checker, &review, end, donor_forward, donor_clearance_shift, donor_span, true))
        .transpose().map_err(|error| SparkError::Invalid(format!("Donor connector landing: {error}")))?;
    let donor_landing = match donor_road {
        Some(road) => (road.overlap(), road.span, 0.),
        None => choose_intact_landing_bounded(&checker, &mut review, end, donor_clearance_shift, donor_forward, donor_span)
            .map_err(|error| SparkError::Invalid(format!("Donor connector landing: {error}")))?,
    };
    let landings = [base_landing, donor_landing];
    let overlaps = [landings[0].0, landings[1].0];
    let trigger = |from, to, center, aim, distance: f64| partition_switch(
        from, to, add(center, mul(aim, distance - 0.45)), aim, plan.tunnel_width, plan.tunnel_height,
    );
    // Keep the two 0.9-unit triggers disjoint within the verified landing.
    let base_switch = intact_switch_distance(landings[0].1);
    let donor_switch = intact_switch_distance(landings[1].1);
    let switches = [
        trigger(plan.base_bsp_index, corridor, start, base_forward, base_switch),
        trigger(corridor, plan.base_bsp_index, start, base_forward, -base_switch),
        trigger(corridor, island, end, donor_forward, donor_switch),
        trigger(island, corridor, end, donor_forward, -donor_switch),
    ];
    let volumes = maps::scenario_volume_readback(&source.preserved_path, base)?;
    verify_intact_switch_spacing(&switches, &retained_switches, &volumes)?;
    for (i, (apron, pair)) in [([start, route[1]], &switches[..2]),
        ([end, route[route.len() - 2]], &switches[2..])].into_iter().enumerate() {
        if open_entrances[i] {
            let cap = EntranceClosure::for_apron(apron, plan);
            for switch in pair { cap.require_switch_gap(&switch.name, &switch.geometry)?; }
        }
    }
    let mut retained_entrance_caps = [false; 2];
    let mut retained_closures = [None; 2];
    if plan.rebuild_native_connector && !plan.open_road && route.len() >= 4 {
        for (index, (apron, pair)) in [([start, route[1]], &switches[..2]),
            ([end, route[route.len() - 2]], &switches[2..])].into_iter().enumerate()
        {
            if open_entrances[index] || !(3.1..=12.).contains(&horizontal_run(apron[0], apron[1]))
                || (apron[0][2] - apron[1][2]).abs() > 0.001 {
                continue;
            }
            let cap = EntranceClosure::for_apron(apron, plan);
            if pair.iter().all(|switch| cap.require_switch_gap(&switch.name, &switch.geometry).is_ok()) {
                retained_entrance_caps[index] = true;
                retained_closures[index] = Some(cap);
            }
        }
    }
    let landing = plan.directional_donor_landing.then(|| {
        fit_directional_landing(&checker, end, donor_forward, donor_switch, plan.tunnel_width, donor_clearance_shift)
    }).transpose()?;
    let road = base_road.zip(donor_road);
    let (points, road_sides) = match road {
        Some((from, to)) => {
            let (points, sides) = atlas_road_sections([from, to], f64::from(plan.tunnel_width))?;
            (points, Some(sides))
        }
        None => (intact_route_points(overlaps, plan, landing.as_ref())?, None),
    };
    if bent || !common_separation {
        verify_intact_neighborhood((&source.preserved_path, base, &base_collision), (&donor_layout.mesh, donor_collision),
            donor_index, stock_shift, retained_slots(), plan, &points)?;
    }
    review.tunnel_points = points[1..points.len() - 1].to_vec();
    review.validate()?;

    let height = f64::from(plan.tunnel_height);
    let width = f64::from(plan.tunnel_width);
    let envelope_height = passage_envelope_height(plan);
    let sides = if road_sides.is_some() { road_sides } else { bent.then(|| tunnel_sides(&points, width)).transpose()? };
    // Use the same section boundaries for collision and visible charts on a
    // long mitered tunnel. Refining an already stitched, long diagonal can
    // turn one narrow chart into hundreds of equally narrow triangles.
    let panels = sides.as_deref()
        .filter(|sides| road.is_none() && !plan.open_road && plan.arch_segments.is_none()
            && passage_sections_ordered(&points, sides))
        .and_then(|sides| connector_panel_sections(&points, sides));
    let (points, sides) = panels.as_ref().map_or_else(
        || (points.as_slice(), sides.as_deref()), |(points, sides)| (points.as_slice(), Some(sides.as_slice())),
    );
    let shape = sides.map(|sides| mitered_connector_floor(points, sides)).transpose()?;
    if !plan.open_road {
        let (parent_mesh, parent_render, parent_index) = entrance.as_ref().map_or(
            (&base_collision, base.render_mesh.as_ref(), plan.base_bsp_index),
            |cut| (&cut.open_collision, Some(&cut.render), 0),
        );
        let (donor_mesh, donor_render, donor_mesh_index) = donor_entrance.as_ref().map_or(
            (donor_collision, donor_layout.render_mesh.as_ref(), donor_index),
            |cut| (&cut.open_collision, Some(&cut.render), 0),
        );
        verify_preserved_tunnel_intrusions(&points, sides.as_deref(), width, envelope_height, [
            ("Retained", Some(parent_mesh), parent_index, [0.; 3]),
            ("Donor", Some(donor_mesh), donor_mesh_index, donor_clearance_shift),
            ("Retained render", parent_render, parent_index, [0.; 3]),
            ("Donor render", donor_render, donor_mesh_index, donor_clearance_shift),
        ], retained_closures)?;
    }
    // Include both shared landing spans when looking for placed objects.
    // BSP surfaces still use their separately reviewed entrance-cap rules.
    let straight_floor;
    let scenery_floor = if let Some(floor) = &shape {
        floor
    } else {
        let cross_section = vec![side; points.len()];
        straight_floor = mitered_connector_floor(&points, &cross_section)?;
        &straight_floor
    };
    verify_passage_scenery(&source.preserved_path, base, &project.scene, [0.; 3],
        scenery_floor, envelope_height, cancel)?;
    if replacement.is_none() && plan.include_donor_scenery {
        verify_passage_scenery(&plan.donor_source.preserved_path, &donor, &[], plan.translation,
            scenery_floor, envelope_height, cancel)?;
    }
    let contains = |position| shape.as_ref().map_or_else(
        || intact_connector_contains_placement(&points, forward, width, envelope_height, position),
        |shape| shape.iter().any(|face| face.contains(position, envelope_height)),
    );
    verify_connector_vehicle_placements(stock_shift, &base_vehicles, &donor_vehicles, contains)?;
    for (index, pickup) in maps::scenario_netgame_pickups(&plan.donor_source.preserved_path, &donor)?.into_iter().enumerate() {
        let position = add(pickup.position.map(f64::from), plan.translation);
        // An intact junction already shares its level landing with this
        // spoke. Keep the original pickup on that verified floor. This
        // allowance stops at the landing and never applies on the new ramp.
        let in_existing_landing = junction_spoke && use_compiled_donor
            && dot(sub(position, end), donor_forward).abs() <= landings[1].1
            && (position[2] - end[2]).abs() <= 0.1;
        if contains(position) && !in_existing_landing {
            return invalid(format!("Donor pickup {index} at {position:?} lies inside the new connector; move the passage clear of the original pickup"));
        }
    }
    let mut materials = vec![AssemblyMaterial {
        name: format!("gsconnector{}x", &base.sha256[..8]),
        source: 0, shader_path: Some(plan.tunnel_shader_path.clone()), shader_class: Some("senv".into()),
        flags: 0, collision_only: false,
    }];
    let sky = plan.open_road.then(|| {
        materials.push(AssemblyMaterial {
            name: "+sky".into(), source: 0, shader_path: None, shader_class: None, flags: 0, collision_only: false,
        });
        materials.len() - 1
    });
    let mut tapered = false;
    let (collision_source, mut mesh, mut triangle_materials) =
        if let Some((from, to)) = road.filter(|(from, to)| from.profiled || to.profiled) {
            let mut candidate = None;
            let mut failure = None;
            let base_rows = from.profile_rows(&base_checker, [0.; 3], width, false, ROAD_PROFILE_SAMPLE)?;
            let donor_rows = to.profile_rows(&checker, donor_clearance_shift, width, true, ROAD_PROFILE_SAMPLE)?;
            // Synchronize lateral knots between landings. Retain the dense
            // stock samples as the acceptance reference for every candidate.
            for tolerance in [0.002, 0.001, 0.] {
                if cancel.load(Ordering::Relaxed) { return invalid("BSP connector generation cancelled"); }
                let result = (|| {
                    let mut rows = thin_road_profile(&base_rows, &donor_rows, tolerance);
                    // Leave a sub-millimetre rounding margin outside both sampled
                    // edges when native coordinates are quantized to f32.
                    for row in &mut rows {
                        let last = row.len()-1;
                        let direction = horizontal_direction(&[row[0], row[last]]);
                        row[0] = sub(row[0], mul(direction, 0.0002));
                        row[last] = add(row[last], mul(direction, 0.0002));
                    }
                    tapered = false;
                    let body = profiled_road_solid(&rows, height, sky, cancel).or_else(|_| {
                        tapered = true;
                        taper_road_span(&mut rows);
                        profiled_road_solid(&rows, height, sky, cancel)
                    })?.get_mesh_gl64(-1);
                    let mut slots = materials.clone();
                    let (mesh, faces) = collision_layer_with_topology(
                        &body, &mut slots, CollisionTopology::PreserveRoadCreases,
                    )?;
                    let floor = crate::bsp_clearance::RouteChecker::new(&mesh)?;
                    from.verify_road_pair(&floor, &base_checker, [0.; 3], width, false)?;
                    to.verify_road_pair(&floor, &checker, donor_clearance_shift, width, true)?;
                    Ok::<_, SparkError>((body, mesh, faces, slots))
                })();
                match result {
                    Ok(value) => { candidate = Some(value); break; }
                    Err(error) => failure = Some(error),
                }
            }
            let (body, mesh, faces, slots) = candidate.ok_or_else(|| failure.expect("profile candidates"))?;
            materials = slots;
            (body, mesh, faces)
        } else {
            let body = if let Some(facets) = plan.arch_segments {
                let straight_sides;
                let profile_sides = if let Some(sides) = sides.as_deref() {
                    sides
                } else {
                    straight_sides = vec![side; points.len()];
                    &straight_sides
                };
                seam_sections::arch_passage_solid(&points, profile_sides, width, height, facets, 0)?
            } else if let Some(sides) = &sides {
                joined_passage_solid(&points, sides, height, sky, cancel)?
            } else {
                intact_connector_solid(&points, side, height, sky, cancel)?
            }.get_mesh_gl64(-1);
            let (mesh, faces) = collision_layer(&body, &mut materials)?;
            (body, mesh, faces)
        };
    for point in mesh.positions.chunks_exact(3) {
        validate_native_bsp_point([point[0].into(), point[1].into(), point[2].into()])?;
    }
    review.tunnel_points.insert(0, overlaps[0][0]);
    review.tunnel_points.push(landing.as_ref().map_or(overlaps[1][1], |ramp| ramp.point(overlaps[1][1])));
    let donor_checker = checker;
    let checker = crate::bsp_clearance::RouteChecker::new(&mesh)?;
    let route_clearance = if plan.open_road {
        if tapered { add_taper_stations(&mut review.tunnel_points); }
        let ([walk_samples, _], lateral_samples) = checker.verify_land_bridge(&review)?;
        vec![RouteClearance { label: "Open land bridge".into(), width: plan.tunnel_width,
            clear_height: plan.tunnel_height, walk_samples, lateral_samples }]
    } else if plan.tunnel_width >= 6. {
        let corridor = checker.verify_wide_passage(&review, &review.tunnel_points, "Wide tunnel")?;
        let approach = |label, support: &crate::bsp_clearance::RouteChecker, points: [V; 2], shift| {
            let points = points.map(|point| sub(point, shift));
            support.verify_wide_passage(&review, &points, label)
        };
        vec![
            corridor,
            approach("Parent landing", &base_checker, overlaps[0], [0.; 3])?,
            approach("Donor landing", &donor_checker, overlaps[1], donor_clearance_shift)?,
        ]
    } else {
        checker.verify_return(&review)?;
        checker.verify_details(&review)?
    };
    if let Some((from, to)) = road {
        from.verify_road_pair(&checker, &base_checker, [0.; 3], width, false)?;
        to.verify_road_pair(&checker, &donor_checker, donor_clearance_shift, width, true)?;
    } else {
        for overlap in &overlaps[..if landing.is_some() { 1 } else { 2 }] {
            if checker.floor_profile(*overlap)?.into_iter().any(|z| (z - overlap[0][2]).abs() > 0.02) {
                return invalid("Connector surface does not match a reviewed landing");
            }
        }
    }
    let directional_drop = landing.as_ref().map(|ramp| verify_directional_landing(&checker, ramp)).transpose()?;
    let level_span = [points[0], *points.last().unwrap()];
    let chart_points = if points.iter().all(|point| point[2] == points[0][2]) { &level_span[..] } else { &points[..] };
    let mut render = if panels.is_some() {
        stitched_passage_shell(points, sides.expect("panel sides"), height, sky, cancel)?
    } else if sides.is_some() || plan.arch_segments.is_some() {
        collision_source
    } else {
        connector_charts(chart_points, side, height, sky)
    };
    // The structural caps close this BSP beyond the switch footprints. Adjacent
    // BSPs can draw at the same time, so a visible cap would wall off a mouth.
    open_connector_render_ends(&mut render, &points, sides.as_deref(), side);
    crate::bsp_triangulate::refine_connector_charts(&mut render, MAX_OUTPUT_TRIANGLES)?;
    let collapsed = append_render_faces(&render, &materials, &mut mesh, &mut triangle_materials, None)?;
    mesh.parts.push(maps::MeshPart { name: "Intact BSP connector".into(), index_start: 0, index_count: mesh.indices.len() });
    let mut warnings = vec![format!("Shared floor spans {:.2} and {:.2} units. Runtime travel requires playtesting.",
        2. * landings[0].1, 2. * landings[1].1)];
    if let Some((ramp, drop)) = landing.as_ref().zip(directional_drop) {
        warnings.push(format!("Donor switches have a {:.1}% connector grade and an at most {:.3}-unit sampled step down.", ramp.grade * 100., drop));
    } else if road.is_some_and(|(from, to)| from.stepped || to.stepped) {
        warnings.push("Native road switches fit within the downhill step limit in both directions.".into());
    } else {
        warnings.push(format!("Maximum floor difference is {:.3} units.", landings[0].2.max(landings[1].2)));
    }
    if collapsed > 0 {
        warnings.push(format!("Render repair omitted {collapsed} fragments with zero export area. Review the connector preview before building."));
    }
    let report = AssemblyReport {
        input_triangles: 0, output_triangles: mesh.indices.len() / 3, connector_triangles: render.num_tri() - collapsed,
        generated_uv_faces: render.num_tri() - collapsed, walk_samples: route_clearance.iter().map(|route| route.walk_samples).sum(),
        portal_count: 0, route_clearance, donor_scenery: 0,
        warnings,
    };
    Ok(PreservedConnector {
        geometry: AssemblyGeometry { mesh, materials, triangle_materials, exact_sky_portals: Vec::new(), report },
        rebuilt_entrance: entrance.map(|cut| cut.geometry),
        rebuilt_donor_entrance: donor_entrance.map(|cut| cut.geometry),
        replacement_slots: replacement,
        retained_entrance_caps,
        switches,
        overlaps,
    })
}



fn stock_point_key(point: V) -> [u32; 3] {
    point.map(|axis| if axis == 0. { 0 } else { (axis as f32).to_bits() })
}

fn extrude_stock_face(
    mesh: &mut MeshData, materials: &mut Vec<usize>, face: &crate::project::BspFaceExtrusion,
) -> Result<()> {
    let mut wanted = face.original.map(stock_point_key);
    wanted.sort_unstable();
    let mut matches = mesh.indices.chunks_exact(3).enumerate().filter(|(_, triangle)| {
        let mut keys = std::array::from_fn(|i| stock_point_key(vertex(mesh, triangle[i])));
        keys.sort_unstable();
        keys == wanted
    });
    let (index, ids) = matches.next()
        .ok_or_else(|| SparkError::Invalid("Extrude needs one triangle shared by stock rendering and collision".into()))?;
    let ids: [u32; 3] = ids.try_into().unwrap();
    if matches.next().is_some() { return invalid("Extrusion matches more than one stock surface"); }
    let original = ids.map(|id| vertex(mesh, id));
    let cap = original.map(|v| add(v, face.delta));
    let n = normal(original[0], original[1], original[2]);
    if n.iter().any(|v| !v.is_finite()) || dot(n, face.delta).abs() < 0.001 {
        return invalid("Extrusion depth must move the selected face off its plane");
    }
    let base_uv = ids.map(|id| {
        let start = id as usize * 2;
        [mesh.uvs[start], mesh.uvs[start+1]]
    });
    let old = ids[0] as usize * 3;
    let facing = if dot([mesh.normals[old].into(), mesh.normals[old+1].into(), mesh.normals[old+2].into()], n) < 0. { -1. } else { 1. };
    let mut emit = |points: [V; 3], uv: [[f32; 2]; 3]| -> Result<[u32; 3]> {
        let n = normal(points[0], points[1], points[2]);
        let first = (mesh.positions.len() / 3) as u32;
        for (point, coordinates) in points.into_iter().zip(uv) {
            validate_native_bsp_point(point)?;
            mesh.positions.extend(point.map(|v| v as f32));
            mesh.normals.extend(n.map(|v| (v * facing) as f32));
            mesh.uvs.extend(coordinates);
        }
        Ok([first, first+1, first+2])
    };
    let cap_ids = emit(cap, base_uv)?;
    let mut sides = Vec::new();
    for a in 0..3 {
        let b = (a + 1) % 3;
        let edge = sub(original[b], original[a]);
        let width = dot(edge, edge).sqrt() as f32;
        let depth = dot(face.delta, face.delta).sqrt() as f32;
        sides.extend(emit([original[a], original[b], cap[b]], [[0.,0.], [width,0.], [width,depth]])?);
        sides.extend(emit([original[a], cap[b], cap[a]], [[0.,0.], [width,depth], [0.,depth]])?);
    }
    mesh.indices[index*3..index*3+3].copy_from_slice(&cap_ids);
    mesh.indices.extend(sides);
    let slot = materials[index];
    materials.extend([slot; 6]);
    Ok(())
}


fn fill_stock_render_gap(
    render: &mut MeshData,
    slots: &mut Vec<usize>,
    collision: &crate::bsp_clearance::RouteChecker,
    boundary: &[V],
) -> Result<()> {
    let points = crate::bsp_visibility::exact_outline_triangles(boundary)?;
    let index = crate::bsp_clearance::RouteChecker::new(render)?;
    let mut boundary_ids = Vec::with_capacity(boundary.len());
    let mut material = None;
    let invalid_edge = || SparkError::Invalid("The gap must follow an open boundary of its original render surface".into());
    for (&from, &to) in boundary.iter().zip(boundary.iter().cycle().skip(1)) {
        let mut edge = None;
        for (face, triangle) in render.indices.chunks_exact(3).enumerate() {
            for (&a, &b) in triangle.iter().zip(triangle.iter().cycle().skip(1)) {
                let pair = (stock_point_key(vertex(render, a)), stock_point_key(vertex(render, b)));
                let expected = (stock_point_key(to), stock_point_key(from));
                if pair == expected {
                    if edge.replace((b, slots[face])).is_some() { return Err(invalid_edge()); }
                } else if pair == (expected.1, expected.0) {
                    return Err(invalid_edge());
                }
            }
        }
        let (id, slot) = edge.ok_or_else(invalid_edge)?;
        material.get_or_insert(slot);
        boundary_ids.push(id);
    }
    for [a, b, c] in points.iter().map(|triangle| triangle.map(|corner| boundary[corner])) {
        let center = mul(add(add(a,b),c), 1. / 3.);
        if index.has_surface_near(center, 0.0025) {
            return invalid("The selected loop already contains a render surface");
        }
        // Preserve the native solid. This operation closes a visual gap only
        // where the corresponding stock collision is already present.
        for u in 0..=6 {
            for v in 0..=6-u {
                let sample = add(add(mul(a, (6-u-v) as f64/6.), mul(b, u as f64/6.)), mul(c, v as f64/6.));
                if !collision.has_surface_near(sample, 0.025) {
                    return invalid("The selected gap lacks matching native collision. Repair it in editable BSP source before filling the surface.");
                }
            }
        }
    }
    let material = material.ok_or_else(invalid_edge)?;
    for triangle in points {
        render.indices.extend(triangle.map(|corner| boundary_ids[corner]));
        slots.push(material);
    }
    Ok(())
}

#[cfg(test)]
#[test]
fn stock_gap_fill_reuses_the_rim_and_requires_underlying_collision() {
    let mut ring = MeshData::default();
    ring.positions = vec![
        -2., -2., 0., 2., -2., 0., 2., 2., 0., -2., 2., 0.,
        -1., -1., 0., 1., -1., 0., 1., 1., 0., -1., 1., 0.,
    ];
    for i in 0..4_u32 {
        let next = (i + 1) % 4;
        ring.indices.extend([i, next, next + 4, i, next + 4, i + 4]);
    }
    let mut collision = ring.clone();
    collision.indices.extend([4, 5, 6, 4, 6, 7]);
    let covered = crate::bsp_clearance::RouteChecker::new(&collision).unwrap();
    let uncovered = crate::bsp_clearance::RouteChecker::new(&ring).unwrap();
    let boundary = [[-1., -1., 0.], [1., -1., 0.], [1., 1., 0.], [-1., 1., 0.]];
    let mut slots = vec![3; 8];
    assert!(fill_stock_render_gap(&mut ring, &mut slots, &uncovered, &boundary).is_err());
    assert_eq!(ring.indices.len(), 24);
    fill_stock_render_gap(&mut ring, &mut slots, &covered, &boundary).unwrap();
    assert_eq!(ring.positions.len(), 24);
    assert_eq!(ring.indices.len(), 30);
    assert_eq!(slots, vec![3; 10]);
    assert!(fill_stock_render_gap(&mut ring, &mut slots, &covered, &boundary).is_err());
}

#[cfg(test)]
#[test]
fn stock_gap_fill_retains_all_six_edges_with_existing_collision() {
    let boundary = [[-1., -1., 0.], [1., -1., 0.], [2., 0., 0.], [1., 1., 0.], [-1., 1., 0.], [-2., 0., 0.]];
    let mut ring = MeshData::default();
    ring.positions = boundary.iter().flatten().map(|axis| (axis * 2.) as f32)
        .chain(boundary.iter().flatten().map(|&axis| axis as f32)).collect();
    for i in 0..6_u32 {
        let next = (i + 1) % 6;
        ring.indices.extend([i, next, next + 6, i, next + 6, i + 6]);
    }
    let mut collision = ring.clone();
    collision.indices.extend([6, 7, 8, 6, 8, 9, 6, 9, 10, 6, 10, 11]);
    let checker = crate::bsp_clearance::RouteChecker::new(&collision).unwrap();
    let mut slots = vec![3; 12];
    fill_stock_render_gap(&mut ring, &mut slots, &checker, &boundary).unwrap();
    assert_eq!(ring.positions.len(), 36);
    assert_eq!(ring.indices.len(), 48);
    assert_eq!(slots, vec![3; 16]);
    let mut rim = ring.indices[36..].to_vec();
    rim.sort_unstable();
    rim.dedup();
    assert_eq!(rim, [6, 7, 8, 9, 10, 11]);
}

/// Reconstruct the stock render and collision layers through the same
/// source builders used for native entrance edits. Only reviewed vertices
/// in one BSP can change; all other scenario BSP references are retained.
pub(crate) fn stock_surface_source(
    project: &Project, inspection: &MapInspection, cancel: &AtomicBool,
) -> Result<Option<(usize, AssemblyGeometry, BTreeMap<String, u16>)>> {
    let Some(draft) = project.bsp_surface_draft.as_ref().filter(|draft| !draft.is_empty()) else {
        return Ok(None);
    };
    let source = project.source.as_ref().ok_or_else(|| SparkError::Invalid("Stock BSP source is missing".into()))?;
    let slot = draft.slot().ok_or_else(|| SparkError::Invalid("BSP draft is empty".into()))?;
    if draft.source_sha256 != inspection.sha256 || source.sha256 != inspection.sha256
        || draft.vertices.iter().any(|point| point.bsp_index != slot)
        || draft.extrusions.iter().any(|face| face.bsp_index != slot)
        || draft.gaps.iter().any(|gap| gap.bsp_index != slot)
    {
        return invalid("Build a structural edit from one BSP of its original map at a time");
    }
    if cancel.load(std::sync::atomic::Ordering::Relaxed) {
        return invalid("BSP rebuild cancelled");
    }
    let (shell, faces, sheets) = maps::entrance_collision_source(&source.preserved_path, inspection, slot)?;
    if !sheets.is_empty() {
        return invalid("This BSP contains climbable sheets that need a native surface mapping before reconstruction");
    }
    let mut materials = Vec::new();
    let mut fallbacks = 0;
    // Apply the edit before the topology pass can retriangulate the selected stock face.
    let stock = source_solid_mesh(inspection, &shell, &faces, slot, 0, [0.; 3], 0., None, &mut materials, &mut fallbacks)?;
    let (mut collision, mut slots) = collision_output(&stock, &mut materials)?;
    let mut render = MeshData::default();
    let mut render_slots = Vec::new();
    let mut permutations = BTreeMap::new();
    append_stock_render(inspection, slot, 0, [0.; 3], 0., &mut render, &mut materials, &mut render_slots, &[], true, Some(&mut permutations))?;
    let position_key = stock_point_key;
    let edits: BTreeMap<_, _> = draft.vertices.iter().map(|edit| (position_key(edit.original), edit.delta)).collect();
    let apply = |mesh: &mut MeshData| -> Result<BTreeSet<[u32; 3]>> {
        let mut found = BTreeSet::new();
        let mut moved = BTreeSet::new();
        let original = mesh.positions.clone();
        for (index, point) in mesh.positions.chunks_exact_mut(3).enumerate() {
            let before = [point[0].into(), point[1].into(), point[2].into()];
            let key = position_key(before);
            if let Some(&delta) = edits.get(&key) {
                let next = add(before, delta);
                validate_native_bsp_point(next)?;
                point.copy_from_slice(&next.map(|axis| axis as f32));
                found.insert(key);
                moved.insert(index as u32);
            }
        }
        for triangle in mesh.indices.chunks_exact(3) {
            if !triangle.iter().any(|id| moved.contains(id)) { continue; }
            let before = std::array::from_fn(|i| {
                let at = triangle[i] as usize * 3;
                [original[at].into(), original[at+1].into(), original[at+2].into()]
            });
            let after = std::array::from_fn(|i| vertex(mesh, triangle[i]));
            let previous = triangle_area_normal(before);
            let next = triangle_area_normal(after);
            if dot(previous, next) <= 0. || dot(next, next) < 1e-16 {
                return invalid("A BSP move collapsed or inverted a structural triangle");
            }
            let n = normal(after[0], after[1], after[2]);
            for &id in triangle {
                let start = id as usize * 3;
                let old = [mesh.normals[start].into(), mesh.normals[start+1].into(), mesh.normals[start+2].into()];
                let facing = if dot(old, previous) < 0. { -1. } else { 1. };
                mesh.normals[start..start+3].copy_from_slice(&n.map(|v| (v * facing) as f32));
            }
        }
        Ok(found)
    };
    let collision_points = apply(&mut collision)?;
    let render_points = apply(&mut render)?;
    if edits.keys().any(|point| !collision_points.contains(point) || !render_points.contains(point)) {
        return invalid("Each moved point must have an exact matching stock render and collision vertex");
    }
    for face in &draft.extrusions {
        if face.original.iter().any(|point| edits.contains_key(&position_key(*point))) {
            return invalid("Move or extrude the same stock face in one operation, without detaching its boundary");
        }
        extrude_stock_face(&mut collision, &mut slots, face)?;
        extrude_stock_face(&mut render, &mut render_slots, face)?;
    }
    if !draft.gaps.is_empty() {
        let authority = crate::bsp_clearance::RouteChecker::new(&collision)?;
        for gap in &draft.gaps {
            fill_stock_render_gap(&mut render, &mut render_slots, &authority, &gap.boundary)?;
        }
    }
    // Reuse native collision cleanup after the edit so it removes duplicate
    // stock shell faces without invalidating the viewport's triangle identity.
    let mut edited_collision = MeshGL64 {
        num_prop: 3,
        vert_properties: collision.positions.iter().copied().map(f64::from).collect(),
        tri_verts: collision.indices.chunks_exact(3).flat_map(|ids| [ids[0], ids[2], ids[1]].map(u64::from)).collect(),
        face_id: slots.into_iter().map(|id| id as u64).collect(),
        ..Default::default()
    };
    edited_collision.merge();
    let solid = checked(Manifold::from_mesh_gl64_robust(&edited_collision), "Edited stock BSP collision")?;
    let (mut mesh, mut slots) = collision_output(
        &collision_precision_cleanup(solid.get_mesh_gl64(-1))?,
        &mut materials,
    )?;
    let render_base = u32::try_from(mesh.positions.len() / 3)
        .map_err(|_| SparkError::Invalid("Stock BSP vertex limit exceeded".into()))?;
    mesh.positions.extend(render.positions);
    mesh.normals.extend(render.normals);
    mesh.uvs.extend(render.uvs);
    mesh.indices.extend(render.indices.into_iter().map(|id| render_base+id));
    slots.extend(render_slots);
    let portals = maps::compiled_portals(&source.preserved_path, inspection, slot)?;
    let edited_edges: BTreeSet<_> = draft.extrusions.iter().flat_map(|face| face.original.map(position_key))
        .chain(draft.gaps.iter().flat_map(|gap| gap.boundary.iter().copied().map(position_key)))
        .collect();
    if portals.iter().any(|portal| portal.ring.iter().any(|point| {
        let key = position_key(*point);
        edits.contains_key(&key) || edited_edges.contains(&key)
    })) {
        return invalid("The edit touches a stock visibility portal. Choose a point away from that portal");
    }
    // Compiled rings are clipped PVS fragments, not the original source
    // partition sheets. Tool must recalculate visibility for the edited shell.
    if portals.iter().any(|portal| portal.flags != 0) {
        return invalid("This stock BSP has special visibility portal flags that require the original source geometry");
    }
    let visibility_warnings = (!portals.is_empty()).then(|| {
        format!("Recalculated visibility without {} compiled portal fragments. The original cache is unchanged.", portals.len())
    }).into_iter().collect();
    if slots.len() > MAX_OUTPUT_TRIANGLES {
        return invalid("The edited BSP exceeds the native geometry budget");
    }
    mesh.parts.push(maps::MeshPart { name: shell.parts[slot].name.clone(), index_start: 0, index_count: mesh.indices.len() });
    let geometry = AssemblyGeometry {
        report: AssemblyReport {
            input_triangles: shell.parts[slot].index_count / 3, output_triangles: slots.len(),
            connector_triangles: 0, generated_uv_faces: fallbacks, walk_samples: 0, portal_count: 0,
            route_clearance: vec![], donor_scenery: 0, warnings: visibility_warnings,
        },
        mesh, materials, triangle_materials: slots, exact_sky_portals: vec![],
    };
    geometry.source_preflight()?.require_buildable()?;
    Ok(Some((slot, geometry, permutations)))
}

struct EntranceSource {
    geometry: AssemblyGeometry,
    collision: MeshData,
    open_collision: MeshData,
    render: MeshData,
}

const STANDARD_ENTRANCE_RUN: f64 = 12.;
const JUNCTION_ENTRANCE_RUN: f64 = 20.;

struct EntranceCut<'a> {
    source: usize,
    slot: usize,
    translation: V,
    apron: [V; 2],
    max_run: f64,
    repair: &'a ReviewedEntranceRepair,
}

fn condition_stock_portal(points: Vec<V>) -> Result<Vec<V>> {
    // Some native portal tables contain repeated vertices and near-collinear
    // corners. Keep the stored outline unless the exact exporter rejects it.
    const MAX_EDGE_DRIFT: f64 = 0.025;
    let perimeter_distance = |point: V, a: V, b: V| {
        let edge = sub(b, a);
        let length_squared = dot(edge, edge);
        let t = if length_squared == 0. { 0. } else {
            (dot(sub(point, a), edge) / length_squared).clamp(0., 1.)
        };
        let delta = sub(point, add(a, mul(edge, t)));
        dot(delta, delta).sqrt()
    };
    let validate_outline = |outline: &[V]| {
        let triangles = crate::bsp_visibility::exact_outline_triangles(outline)?;
        for [a, b, c] in triangles {
            let [a, b, c] = [outline[a], outline[b], outline[c]].map(native_export_point);
            let [ab, ac, bc] = [sub(b, a), sub(c, a), sub(c, b)];
            let area = cross(ab, ac);
            if dot(area, area) < dot(ab, ab).max(dot(ac, ac)).max(dot(bc, bc)) * 0.001_f64.powi(2) {
                return invalid("The stock portal has a triangle below native structure precision");
            }
        }
        Ok(())
    };
    let mut outline = points.clone();
    while let Err(error) = validate_outline(&outline) {
        let n = outline.len();
        if n <= 3 { return Err(error); }
        let candidate = (0..n).map(|i| (i,
            perimeter_distance(outline[i], outline[(i + n - 1) % n], outline[(i + 1) % n])))
            .min_by(|a, b| a.1.total_cmp(&b.1));
        let Some((i, _)) = candidate.filter(|&(_, distance)| distance <= MAX_EDGE_DRIFT) else {
            return Err(error);
        };
        outline.remove(i);
    }
    if points.iter().any(|&point| outline.iter().copied().zip(outline.iter().copied().cycle().skip(1))
        .all(|(a, b)| perimeter_distance(point, a, b) > MAX_EDGE_DRIFT))
    {
        return invalid("Stock portal conditioning would move a visibility edge");
    }
    Ok(outline)
}

fn rebuild_entrance_source(
    path: &Path, base: &MapInspection, plan: &BspAssembly, cut: EntranceCut<'_>, cancel: &AtomicBool,
) -> Result<EntranceSource> {
    let index = cut.slot;
    let [mut center, apron_end] = cut.apron;
    let run = horizontal_run(center, apron_end);
    if !(3.1..=cut.max_run).contains(&run) || (center[2] - apron_end[2]).abs() > 0.001 {
        return invalid(format!("Author a level approach 3.1 to {} world units long at the selected doorway", cut.max_run));
    }
    let forward = horizontal_direction(&cut.apron);
    let (support, _) = maps::collision_source(path, base)?;
    let stock = crate::bsp_clearance::RouteChecker::for_part(&support, index)?;
    let floor = stock.verify_start(sub(center, cut.translation))? + cut.translation[2];
    if (floor - center[2]).abs() > 0.001 {
        return invalid("Align the mouth floor with the original standing surface before cutting");
    }
    center[2] = floor;
    // The sealed end sits past the walkable overlap and ends before grading.
    let mut closure = EntranceClosure::for_apron([center, apron_end], plan);
    closure.width += cut.repair.mouth_side_allowance;
    let points = [add(center, mul(forward, -2.55)), closure.center];
    // Recess the lining just outside the connector envelope. Exact shared
    // wall or ceiling planes can overlap after independent BSP triangulation.
    let width = closure.width;
    let height = closure.height;
    let side = mul([-forward[1], forward[0], 0.], width / 2.);
    let (shell, faces, climbable_sheets) = maps::entrance_collision_source(path, base, index)?;
    let mut materials = Vec::new();
    let mut projected_faces = 0;
    let source = source_solid(base, &shell, &faces, index, cut.source, cut.translation, 0., None, &mut materials, &mut projected_faces)?;
    let solid_mesh = source.get_mesh_gl64(-1);
    let stock_floor = solid_mesh.tri_verts.chunks_exact(3).zip(&solid_mesh.face_id)
        .find_map(|(triangle, &material)| {
            let points = std::array::from_fn(|corner| {
                let at = triangle[corner] as usize * 5;
                std::array::from_fn(|axis| solid_mesh.vert_properties[at + axis])
            });
            let n = normal(points[0], points[1], points[2]);
            (n[2] < -0.99
                && dot(sub(center, points[0]), n).abs() < 0.0001
                && materials[material as usize].flags == 0
                && materials[material as usize].shader_path.is_some()
                && bary(center, &RenderTri { p: points, n, uv: [[0.; 2]; 3] })
                    .is_some_and(|weights| weights.iter().all(|&weight| weight >= -1e-6)))
                .then_some(material)
        });
    let lining = materials.len();
    materials.push(AssemblyMaterial {
        name: format!("gsmouth{}x", &base.sha256[..8]),
        source: 0, shader_path: Some(plan.tunnel_shader_path.clone()), shader_class: Some("senv".into()),
        flags: 0, collision_only: false,
    });
    let legacy = cut.repair.secondary_apron.map(|points| ReviewedEntranceApron {
        points, width: plan.tunnel_width, height: plan.tunnel_height,
    });
    if cut.repair.additional_aprons.len() + usize::from(legacy.is_some()) > 2 {
        return invalid("A retained junction can have at most three reviewed mouths");
    }
    let mut mouths: Vec<(EntranceClosure, [V; 2], V)> = Vec::new();
    for apron in legacy.into_iter().chain(cut.repair.additional_aprons.iter().copied()) {
        let [mut inner, outer] = apron.points;
        let run = horizontal_run(inner, outer);
        if !apron.points.iter().flatten().all(|value| value.is_finite() && value.abs() <= 2048.)
            || !(3.1..=STANDARD_ENTRANCE_RUN).contains(&run) || (inner[2] - outer[2]).abs() > 0.001
            || !(0.8..=16.).contains(&apron.width) || !(1.0..=16.).contains(&apron.height)
        {
            return invalid("Each additional doorway needs a finite level approach with supported clearance");
        }
        let floor = stock.verify_start(sub(inner, cut.translation))? + cut.translation[2];
        if (floor - inner[2]).abs() > 0.001 {
            return invalid("Align each extra doorway with the original standing surface");
        }
        inner[2] = floor;
        let cap = EntranceClosure::for_apron_size([inner, outer], apron.width, apron.height);
        let path = [sub(inner, mul(cap.forward, 2.55)), cap.center];
        if !cap.is_clear_of(path, &closure, points)
            || mouths.iter().any(|(other, other_path, _)| !cap.is_clear_of(path, other, *other_path))
        {
            return invalid("The retained doorway cuts are too close for separate approaches");
        }
        let side = mul([-cap.forward[1], cap.forward[0], 0.], cap.width / 2.);
        mouths.push((cap, path, side));
    }
    let mut brush_path = points.to_vec();
    let ramp = cut.repair.vehicle_ramp.map(|repair| repair.floor_sections(center, forward)).transpose()?;
    let brush = if let Some([lower, upper]) = ramp {
        let start = sub(lower, mul(forward, 0.3));
        let floor_at = |point: V| stock.native_surface_z(sub(point, cut.translation).map(|v| v as f32)).map(|z| f64::from(z) + cut.translation[2]);
        if floor_at(lower).is_none_or(|z| (z - lower[2]).abs() > 0.025) {
            return invalid("Vehicle ramp must begin at a verified lower stock floor");
        }
        brush_path = vec![start, lower, upper, closure.center];
        let brush = joined_passage_solid(&brush_path, &[side; 4], height, None, cancel)?;
        let mut gl = brush.get_mesh_gl64(-1);
        gl.face_id.fill(lining as u64);
        checked(Manifold::from_mesh_gl64(&gl), "Reviewed vehicle ramp cut")?
    } else if cut.repair.rear_floor_relief == 0. {
        passage_solid(points[0], points[1], side, side, height, lining, None)?
    } else {
        // Restore the normal floor before the nearest switch footprint.
        brush_path[0][2] -= cut.repair.rear_floor_relief;
        brush_path.insert(1, add(center, mul(forward, -1.8)));
        let source = joined_passage_solid(&brush_path, &[side; 3], height, None, cancel)?;
        let mut gl = source.get_mesh_gl64(-1);
        gl.face_id.fill(lining as u64);
        checked(Manifold::from_mesh_gl64(&gl), "Reviewed doorway floor relief")?
    };
    if cancel.load(Ordering::Relaxed) { return invalid("BSP entrance repair cancelled"); }
    let repaired = checked(
        source.boolean_with_engine_and_token(&brush, OpType::Add, BooleanEngine::Auto, None),
        "Local native BSP entrance join",
    )?;
    let mut repaired = repaired;
    for (cap, path, side) in &mouths {
        let brush = passage_solid(path[0], path[1], *side, *side, cap.height, lining, None)?;
        repaired = checked(repaired.boolean_with_engine_and_token(&brush, OpType::Add, BooleanEngine::Auto, None),
            "Additional entrance in the retained donor BSP")?;
    }
    let fill = cut.repair.level_floor_fill;
    let fill_width = width + 0.008;
    let fill_height = fill + 0.05;
    // Separate the fill plane from the brush floor at native precision while
    // staying within the runtime floor-contact tolerance.
    let fill_top_offset = 0.00075;
    let fill_path = if fill == 0. { None } else {
        // Support the floor over the whole doorway cut. Start the taper on
        // the stock side of the cut so it cannot create a lip inside the mouth.
        let level_start = add(points[0], [0., 0., fill_top_offset]);
        let rear = sub(level_start, mul(forward, fill / 0.2));
        let end = add(add(closure.center, mul(forward, 0.01)), [0., 0., fill_top_offset]);
        Some([sub(rear, [0., 0., fill_height + fill]),
            sub(level_start, [0., 0., fill_height]), sub(end, [0., 0., fill_height])])
    };
    let repaired = if let Some(path) = fill_path {
        let side = mul([-forward[1], forward[0], 0.], fill_width / 2.);
        let fill = joined_passage_solid(&path, &[side; 3], fill_height, None, cancel)?;
        let mut gl = fill.get_mesh_gl64(-1);
        gl.face_id.fill(lining as u64);
        let fill = checked(Manifold::from_mesh_gl64(&gl), "Local entrance floor fill")?;
        checked(repaired.boolean_with_engine_and_token(&fill, OpType::Subtract, BooleanEngine::Auto, None),
            "Local entrance floor repair")?
    } else { repaired };
    let ramp_support = ramp.map(|[lower, upper]| {
        // Keep the support slab thin so the original lower passage and pads remain usable below it.
        let depth = 0.32;
        let grade_bias = 0.00075;
        let mut blend = add(upper, mul(forward, 0.3));
        blend[2] -= 0.01;
        let top = [sub(lower, [0.,0.,0.012]), add(upper, [0.,0.,grade_bias]), blend];
        (top.map(|point| sub(point, [0.,0.,depth])), depth)
    });
    let repaired = if let Some((floor, depth)) = ramp_support {
        let slab_side = mul([-forward[1], forward[0], 0.], (width + 0.008) / 2.);
        let slab = joined_passage_solid(&floor, &[slab_side; 3], depth, None, cancel)?;
        let mut gl = slab.get_mesh_gl64(-1);
        gl.face_id.fill(lining as u64);
        let slab = checked(Manifold::from_mesh_gl64(&gl), "Reviewed vehicle ramp support")?;
        checked(repaired.boolean_with_engine_and_token(&slab, OpType::Subtract, BooleanEngine::Auto, None),
            "Local vehicle ramp floor")?
    } else { repaired };
    let repaired = if cut.repair.preserve_stock_shell_precision {
        if !cut.repair.retain_stock_portals {
            return invalid("Exact stock shell precision is only available with retained visibility cuts");
        }
        // A global simplification can move or remove the stock boundary under
        // a far-away exact portal. The lining still receives its local weld.
        repaired
    } else {
        checked(repaired.set_tolerance(0.0005).simplify(0.0005), "Doorway join precision")?
    };
    let mut gl = repaired.get_mesh_gl64(-1);
    if gl.num_prop != 5 || gl.face_id.len() != gl.num_tri() || !gl.face_id.contains(&(lining as u64)) {
        return invalid("The doorway cut did not generate a local passage");
    }
    crate::bsp_triangulate::improve(&mut gl);
    let stock_points = shell.positions.chunks_exact(3)
        .map(|point| add([point[0].into(), point[1].into(), point[2].into()], cut.translation)).collect::<Vec<_>>();
    crate::bsp_triangulate::weld_generated_slivers(&mut gl, &[lining], &stock_points);
    crate::bsp_triangulate::refine_entrance_lining(&mut gl, MAX_OUTPUT_TRIANGLES, lining as u64)?;
    let mut collision_source = gl.clone();
    if let Some(stock_floor) = stock_floor {
        // The standing surface continues beneath the new threshold. Give
        // its coplanar lining the same collision material so native cleanup
        // can remove near-coincident edges without changing the render UVs.
        for (triangle, material) in gl.tri_verts.chunks_exact(3).zip(&mut collision_source.face_id) {
            if *material != lining as u64 { continue; }
            let all_on_floor = triangle.iter().all(|&id|
                (gl.vert_properties[id as usize * 5 + 2] - floor).abs() <= 0.0001);
            if all_on_floor { *material = stock_floor; }
        }
    }
    let (mut collision, mut slots) = collision_layer(&collision_source, &mut materials)?;
    for &[from, to] in &cut.repair.weld_edges {
        seam_sections::weld_reviewed_collision_edge(&mut collision, &materials, &mut slots, from, to, &stock_points)?;
    }
    for &edge in &cut.repair.sky_edge_splits {
        seam_sections::split_reviewed_sky_edge(&mut collision, &materials, &mut slots, edge, &stock_points)?;
    }
    if cut.repair.seals.iter().flat_map(NativeSeal::vertices)
        .chain(cut.repair.stock_seam_faces.iter().flatten()).any(|point| {
        let relative = sub(*point, center);
        dot(relative, forward).abs() <= run + 1.
            && dot(relative, side).abs() <= dot(side, side) + 1.
            && relative[2].abs() <= height + 1.
    }) {
        return invalid("A compiler seam closure is too close to the new doorway. Review the source floor and shell instead.");
    }
    seam_sections::restore_stock_entrance_faces(&cut, base, &shell, &faces, &mut collision, &mut materials, &mut slots)?;
    seam_sections::append_native_seals_for_source(&cut.repair.seals, cut.source, None, &mut collision, &mut materials, &mut slots)
        .map_err(|error| SparkError::Invalid(format!("{} entrance: {error}", if cut.source == 0 { "Parent" } else { "Donor" })))?;
    let mut planes = enclosed_passage_planes(&brush_path, width, height)?;
    for (cap, path, _) in &mouths {
        planes.extend(enclosed_passage_planes(path, cap.width, cap.height)?);
    }
    if let Some(path) = fill_path {
        planes.extend(enclosed_passage_planes(&path, fill_width, fill_height)?);
    }
    if let Some((floor, depth)) = ramp_support {
        planes.extend(enclosed_passage_planes(&floor, width + 0.008, depth)?);
    }
    append_climbable_sheets(base, &cut, &shell, &climbable_sheets, &planes, &mut collision, &mut materials, &mut slots)?;
    let label = shell.parts[index].name.clone();
    let part = |count| maps::MeshPart { name: label.clone(), index_start: 0, index_count: count };
    collision.parts.push(part(collision.indices.len()));
    let is_cap = |points: [V; 3]| {
        points.iter().all(|&point| closure.contains(point, 0.0002))
            || mouths.iter().any(|(cap, _, _)|
                points.iter().all(|&point| cap.contains(point, 0.0002)))
    };
    let mut open_collision = collision.clone();
    open_collision.indices = collision.indices.chunks_exact(3)
        .filter(|triangle| !is_cap(std::array::from_fn(|corner| vertex(&collision, triangle[corner]))))
        .flatten().copied().collect();
    open_collision.parts[0].index_count = open_collision.indices.len();

    // Keep the original render corners and material UVs outside the edited
    // volume. Only the brush's exposed panels use generated geometry.
    let tris = std::mem::take(&mut gl.tri_verts);
    let ids = std::mem::take(&mut gl.face_id);
    for (triangle, material) in tris.chunks_exact(3).zip(ids) {
        if material != lining as u64 || is_cap(std::array::from_fn(|corner| {
            let at = triangle[corner] as usize * 5;
            std::array::from_fn(|axis| gl.vert_properties[at + axis])
        })) {
            continue;
        }
        gl.tri_verts.extend_from_slice(triangle);
        gl.face_id.push(material);
    }
    let mut render = MeshData::default();
    let mut render_slots = Vec::new();
    let omitted = append_render_faces(&gl, &materials, &mut render, &mut render_slots, None)?;
    let lining_triangles = render_slots.len();
    append_stock_render(base, index, cut.source, cut.translation, 0., &mut render, &mut materials, &mut render_slots, &planes, true, None)?;
    render.parts.push(part(render.indices.len()));
    let mut mesh = collision.clone();
    let render_base = u32::try_from(mesh.positions.len() / 3)
        .map_err(|_| SparkError::Invalid("Entrance mesh vertex limit exceeded".into()))?;
    if slots.len() + render_slots.len() > MAX_OUTPUT_TRIANGLES {
        return invalid("Entrance repair exceeds the native source triangle budget");
    }
    mesh.positions.extend_from_slice(&render.positions);
    mesh.uvs.extend_from_slice(&render.uvs);
    mesh.normals.extend_from_slice(&render.normals);
    mesh.indices.extend(render.indices.iter().map(|id| render_base + id));
    mesh.parts[0].index_count = mesh.indices.len();
    slots.extend(render_slots);
    mesh.parts[0].index_count = mesh.indices.len();
    let mut ramp_clearance = Vec::new();
    if let Some([lower, upper]) = ramp {
        let repaired = crate::bsp_clearance::RouteChecker::new(&collision)?;
        let lower_local = sub(lower, cut.translation);
        for flag in maps::scenario_netgame_flags(path, base)?.into_iter().filter(|flag| matches!(flag.kind, 6 | 7)) {
            if horizontal_run(flag.position.map(f64::from), lower_local) > 26. { continue; }
            let mut point = flag.position;
            point[2] += 0.15;
            if let Some(before) = stock.native_ground_z(point, 0.5) {
                let near = add(point.map(f64::from), cut.translation).map(|v| v as f32);
                if repaired.native_ground_z(near, 0.5).is_none_or(|z| (f64::from(z) - f64::from(before) - cut.translation[2]).abs() > 0.001) {
                    return invalid(format!("Vehicle ramp changes native teleporter floor near {:?}", flag.position));
                }
            }
        }
        let mut review = plan.clone();
        review.base_bsp_index = 0;
        review.separate_native_bsps = false;
        review.preserve_donor_bsp = false;
        review.tunnel_bake_fill = false;
        review.directional_donor_landing = false;
        let route = [lower, upper, center];
        ramp_clearance.push(repaired.verify_wide_passage(&review, &route, "Vehicle ramp")?);
    }
    let mut reclipped = Vec::new();
    if !cut.repair.retain_stock_portals && (!cut.repair.reclip_stock_portals.is_empty() || !cut.repair.merge_stock_portals.is_empty() || cut.repair.keep_environment_portals
        || !cut.repair.pad_stock_portals.is_empty()) {
        return invalid("Reclipping a portal requires retaining that BSP’s stock partitions");
    }
    let exact_portals = if cut.repair.retain_stock_portals {
        let stock_portals = maps::compiled_portals(path, base, index)?;
        let outline = |ordinal: usize| {
            let portal = stock_portals.get(ordinal)
                .ok_or_else(|| SparkError::Invalid(format!("Missing stock portal {ordinal} in BSP {index}")))?;
            if portal.flags != 0 || portal.front_cluster < 0 || portal.back_cluster < 0 {
                return invalid(format!("Stock portal {ordinal} in BSP {index} requires a native visibility review"));
            }
            condition_stock_portal(portal.ring.iter().map(|&point| add(point, cut.translation)).collect())
                .map_err(|error| SparkError::Invalid(format!("Stock portal {ordinal} in BSP {index}: {error}")))
        };
        let mut selected = BTreeSet::new();
        if !cut.repair.merge_stock_portals.is_empty() || cut.repair.keep_environment_portals {
            let ambience = crate::bsp_audio::inspect_ambience_for_bsp(path, &base.sha256, Some(index))?;
            let clusters = &ambience.bsps.first().ok_or_else(|| SparkError::Invalid("Stock BSP has no native environment".into()))?.clusters;
            let environment = |i: i16| usize::try_from(i).ok().and_then(|i| clusters.get(i)).map(|c| {
                (c.background, c.environment, c.sky, c.fog, c.weather, c.transition_bsp)
            });
            if cut.repair.keep_environment_portals {
                if !cut.repair.merge_stock_portals.is_empty() || !cut.repair.reclip_stock_portals.is_empty() {
                    return invalid("Choose regional or selected visibility repair");
                }
                selected.extend(stock_portals.iter().enumerate().filter_map(|(ordinal, portal)| {
                    let front = environment(portal.front_cluster);
                    (portal.flags == 0 && front.is_some() && front == environment(portal.back_cluster)).then_some(ordinal)
                }));
            }
            for &ordinal in &cut.repair.merge_stock_portals {
                let portal = stock_portals.get(ordinal)
                    .ok_or_else(|| SparkError::Invalid(format!("Missing stock portal {ordinal} in BSP {index}")))?;
                let front = environment(portal.front_cluster);
                if portal.flags != 0 || front.is_none() || front != environment(portal.back_cluster) {
                    return invalid(format!("Stock portal {ordinal} separates different native environments"));
                }
                if !selected.insert(ordinal) {
                    return invalid("Review each existing stock portal at most once");
                }
            }
        }
        for &ordinal in &cut.repair.pad_stock_portals {
            if !selected.insert(ordinal) { return invalid("Review each existing stock portal at most once"); }
            let neighbors = if cut.repair.preserve_stock_portal_boundaries {
                stock_portals.iter().enumerate().filter(|(other, _)| *other != ordinal)
                    .flat_map(|(_, portal)| portal.ring.iter().zip(portal.ring.iter().cycle().skip(1)))
                    .map(|(&a, &b)| [add(a, cut.translation), add(b, cut.translation)])
                    .collect::<Vec<_>>()
            } else { Vec::new() };
            let section = crate::bsp_visibility::padded_stock_portal(&outline(ordinal)?, &neighbors, 0.012)
                .map_err(|error| SparkError::Invalid(format!("Pad stock portal {ordinal} in BSP {index}: {error}")))?;
            reclipped.push(section);
        }
        for group in &cut.repair.reclip_stock_portals {
            let Some((&first, remainder)) = group.split_first() else { return invalid("Choose an existing stock portal"); };
            if group.iter().any(|&ordinal| !selected.insert(ordinal)) {
                return invalid("Review each existing stock portal at most once");
            }
            let original = outline(first)?;
            let portal = &stock_portals[first];
            let same_pair = |other: &maps::CompiledPortal| [portal.front_cluster, portal.back_cluster] == [other.front_cluster, other.back_cluster]
                || [portal.front_cluster, portal.back_cluster] == [other.back_cluster, other.front_cluster];
            let mut adjacent = Vec::new();
            for &ordinal in remainder {
                let other = outline(ordinal)?;
                if !same_pair(&stock_portals[ordinal]) {
                    return invalid("Reclip adjacent native cuts together only when they connect the same clusters");
                }
                adjacent.push(other);
            }
            let section = crate::bsp_visibility::reclip_stock_portal(&repaired, &original, &adjacent, cut.repair.reclip_plane_offset)
                .map_err(|error| SparkError::Invalid(format!("Reclip stock portal {first} in BSP {index}: {error}")))?;
            reclipped.push(section);
        }
        (0..stock_portals.len()).filter(|ordinal| !selected.contains(ordinal)).map(outline).collect::<Result<Vec<_>>>()?
    } else { Vec::new() };
    let mut portal_count = append_exact_portals(&exact_portals, &mut mesh, &mut materials, &mut slots)
        .map_err(|error| SparkError::Invalid(format!("Stock visibility boundaries in BSP {index}: {error}")))?;
    if !reclipped.is_empty() {
        let portal_material = materials.len();
        materials.push(AssemblyMaterial { name: "+portal".into(), source: cut.source,
            shader_path: None, shader_class: None, flags: 0, collision_only: false });
        for section in reclipped {
            if mesh.indices.len()/3 + section.triangles.len() > MAX_OUTPUT_TRIANGLES {
                return invalid("Reclipped stock portal exceeds the native source triangle budget");
            }
            let [a,b,c] = section.triangles[0].map(|i| section.points[i]);
            let n = normal(a,b,c).map(|x| x as f32);
            let first = (mesh.positions.len()/3) as u32;
            for point in section.points {
                mesh.positions.extend(point.map(|x| x as f32));
                mesh.normals.extend(n);
                mesh.uvs.extend([0.,0.]);
            }
            for t in section.triangles {
                mesh.indices.extend(t.map(|i| first+i as u32));
                slots.push(portal_material);
            }
            portal_count += 1;
        }
    }
    mesh.parts[0].index_count = mesh.indices.len();
    let mut warnings = vec!["The edited BSP needs native structure and lighting verification.".into()];
    if omitted > 0 { warnings.push(format!("{omitted} generated lining fragments collapsed at native precision.")); }
    let geometry = AssemblyGeometry {
        report: AssemblyReport {
            input_triangles: shell.parts[index].index_count / 3, output_triangles: slots.len(),
            connector_triangles: lining_triangles, generated_uv_faces: lining_triangles,
            walk_samples: ramp_clearance.iter().map(|lane|lane.walk_samples).sum(), portal_count,
            route_clearance: ramp_clearance, donor_scenery: 0, warnings,
        },
        mesh, materials, triangle_materials: slots, exact_sky_portals: Vec::new(),
    };
    geometry.source_preflight()?.require_buildable()?;
    Ok(EntranceSource { geometry, collision, open_collision, render })
}


fn append_climbable_sheets(
    inspection: &MapInspection, cut: &EntranceCut<'_>, shell: &MeshData,
    sheets: &[([u32; 3], CollisionFace)], exclusions: &[PassagePlanes],
    mesh: &mut MeshData, materials: &mut Vec<AssemblyMaterial>, slots: &mut Vec<usize>,
) -> Result<()> {
    let mut material_slots = BTreeMap::new();
    for &(ids, face) in sheets {
        let tag = face.shader.and_then(|id| inspection.tags.iter().find(|tag| tag.id == id))
            .ok_or_else(|| SparkError::Invalid("A climbable collision sheet needs its original shader".into()))?;
        let mut triangle = ids.map(|id| add(vertex(shell, id), cut.translation));
        for point in triangle {
            validate_native_bsp_point(point)?;
        }
        let facing = face.normal.map(f64::from);
        if dot(triangle_area_normal(triangle), facing) < 0. {
            triangle.swap(1, 2);
        }
        for polygon in exclude_passage_volume(triangle, exclusions) {
            let anchor = crate::bsp_triangulate::clipped_render_fan(&polygon);
            for corner in 1..polygon.len() - 1 {
                let triangle = [0, corner, corner + 1].map(|i| polygon[(anchor + i) % polygon.len()]);
                if !clipped_stock_face_survives(triangle, facing) {
                    continue;
                }
                if slots.len() == MAX_OUTPUT_TRIANGLES {
                    return invalid("Preserving climbable collision would exceed the BSP output triangle budget");
                }
                let slot = *material_slots.entry((tag.id, face.flags)).or_insert_with(|| {
                    let slot = materials.len();
                    materials.push(AssemblyMaterial {
                        name: format!("gsclimb{}m{}x", &inspection.sha256[..8], slot),
                        source: cut.source,
                        shader_path: Some(tag.path.clone()),
                        shader_class: Some(tag.class.clone()),
                        flags: face.flags,
                        collision_only: true,
                    });
                    slot
                });
                let first = (mesh.positions.len() / 3) as u32;
                for point in triangle {
                    mesh.positions.extend(point.map(|v| v as f32));
                    mesh.normals.extend(facing.map(|v| v as f32));
                    mesh.uvs.extend([0., 0.]);
                }
                mesh.indices.extend([first, first + 1, first + 2]);
                slots.push(slot);
            }
        }
    }
    Ok(())
}

/// The end wall closes an independently compiled entrance BSP behind its native switch.
#[derive(Clone, Copy)]
struct EntranceClosure {
    center: V,
    forward: V,
    width: f64,
    height: f64,
}

impl EntranceClosure {
    fn for_apron(apron: [V; 2], plan: &BspAssembly) -> Self {
        Self::for_apron_size(apron, plan.tunnel_width, plan.tunnel_height)
    }

    fn for_apron_size(apron: [V; 2], width: f32, height: f32) -> Self {
        let forward = horizontal_direction(&apron);
        Self {
            center: sub(apron[1], mul(forward, 0.35)),
            forward,
            width: f64::from(width) + 0.08,
            height: f64::from(height) + 0.08,
        }
    }

    // Compare the actual level brushes so angled or stacked doorways are
    // allowed only when they have clearance outside the native weld margin.
    fn is_clear_of(&self, path: [V; 2], other: &Self, other_path: [V; 2]) -> bool {
        let side = |cap: &Self| [-cap.forward[1], cap.forward[0], 0.];
        let corners = |cap: &Self, path: [V; 2]| {
            let half = mul(side(cap), cap.width / 2.);
            passage_corners(path[0], path[1], half, half, cap.height)
        };
        let axes = [self.forward, other.forward, side(self), side(other), [0., 0., 1.]];
        let bounds = |points: [V; 8]| axes.map(|axis| {
            points.iter().map(|&point| dot(point, axis)).fold(
                [f64::INFINITY, f64::NEG_INFINITY],
                |[lo, hi], value| [lo.min(value), hi.max(value)],
            )
        });
        separated_bounds(bounds(corners(self, path)), bounds(corners(other, other_path)), NEIGHBOR_CLEARANCE)
    }

    fn contains(&self, point: V, tolerance: f64) -> bool {
        let offset = sub(point, self.center);
        let side = [-self.forward[1], self.forward[0], 0.];
        dot(offset, self.forward).abs() <= tolerance
            && dot(offset, side).abs() <= self.width / 2. + tolerance
            && (-tolerance..=self.height + tolerance).contains(&offset[2])
    }

    fn switch_gap(&self, volume: &maps::ScenarioLogicVolumeGeometry) -> f64 {
        let forward = volume.forward.map(f64::from);
        let up = volume.up.map(f64::from);
        let side = cross(up, forward);
        let extent = [forward, side, up].into_iter().zip(volume.dimensions)
            .map(|(axis, size)| (dot(axis, self.forward) * f64::from(size)).max(0.)).sum::<f64>();
        dot(sub(self.center, volume.corner.map(f64::from)), self.forward) - extent
    }

    fn require_switch_gap(&self, name: &str, volume: &maps::ScenarioLogicVolumeGeometry) -> Result<()> {
        if self.switch_gap(volume) < 0.75 {
            return invalid(format!("Switch {name} needs more room before the sealed end. Lengthen the level apron."));
        }
        Ok(())
    }
}

fn scenery_passage_hit(
    mesh: &MeshData, object: &maps::SceneObject, shift: V,
    floor: &[crate::bsp_clearance::ConnectorFloor], height: f64,
) -> Result<Option<V>> {
    let [yaw, pitch, roll] = object.rotation.map(f64::from);
    let (sy, cy) = yaw.sin_cos();
    let (sp, cp) = pitch.sin_cos();
    let (sr, cr) = roll.sin_cos();
    let center = add(object.position.map(f64::from), shift);
    let mut placed = MeshData { indices: mesh.indices.clone(), ..Default::default() };
    for vertex in mesh.positions.chunks_exact(3) {
        let [x, y, z] = std::array::from_fn(|axis|
            f64::from(vertex[axis]) * f64::from(object.scale[axis]));
        // Match Halo yaw/pitch/roll as used by the native model viewport.
        let (y, z) = (cr * y - sr * z, sr * y + cr * z);
        let (x, z) = (cp * x + sp * z, -sp * x + cp * z);
        placed.positions.extend(add([cy * x - sy * y, sy * x + cy * y, z], center)
            .map(|value| value as f32));
    }
    if floor.is_empty() { return Ok(None); }
    let (low, high) = floor.iter().map(|face| face.bounds(height))
        .fold(([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]), |(low, high), (a, b)| {
            (std::array::from_fn(|k| low[k].min(a[k])), std::array::from_fn(|k| high[k].max(b[k])))
        });
    let local = crate::bsp_clearance::RouteChecker::for_clipped_indices(
        &placed, &placed.indices, sub(low, [0.005; 3]), add(high, [0.005; 3]),
    ).map_err(|error| SparkError::Invalid(format!("Scenery {} clearance: {error}", object.name)))?;
    Ok(local.and_then(|checker| checker.mitered_connector_intrusion(floor, height, [0.; 3])))
}

fn verify_passage_scenery(
    path: &Path, inspection: &MapInspection, authored: &[maps::SceneObject], shift: V,
    floor: &[crate::bsp_clearance::ConnectorFloor], height: f64, cancel: &AtomicBool,
) -> Result<()> {
    let (header, bytes, hash) = maps::read_cache_snapshot_shared(path)?;
    if hash != inspection.sha256 {
        return invalid("The scenery source changed during passage preview");
    }
    let edited: BTreeMap<_, _> = authored.iter().map(|object| (object.id.as_str(), object)).collect();
    let mut collision = BTreeMap::new();
    let mut render = BTreeMap::new();
    for original in inspection.objects.iter().filter(|object| object.kind == "Scenery") {
        let object = edited.get(original.id.as_str()).copied().unwrap_or(original);
        let Some(tag_id) = object.tag_id else { continue };
        if !object.visible { continue; }
        if cancel.load(std::sync::atomic::Ordering::Relaxed) {
            return invalid("Passage scenery check cancelled");
        }
        // An existing complete model preview gives a fast, conservative
        // position bound. If unavailable, test the owned tag directly.
        let origin = add(object.position.map(f64::from), shift);
        let nearby = inspection.model_meshes.get(&tag_id).and_then(|mesh| mesh.object_lighting.as_ref())
            .is_none_or(|bounds| {
                let radius = (f64::from(bounds.radius) + dot(bounds.offset.map(f64::from), bounds.offset.map(f64::from)).sqrt())
                    * object.scale.into_iter().map(|value| f64::from(value.abs())).fold(1., f64::max);
                floor.iter().any(|face| face.overlaps_box(
                    sub(origin, [radius; 3]), add(origin, [radius; 3]), height))
            });
        if !nearby { continue; }
        let collider = collision.entry(tag_id).or_insert_with(||
            crate::render::object_collision_mesh(&bytes, &header, &inspection.tags, tag_id).ok().flatten());
        if let Some(mesh) = collider {
            if let Some([x, y, z]) = scenery_passage_hit(mesh, object, shift, floor, height)? {
                return invalid(format!("Scenery {} blocks the passage near ({x:.2}, {y:.2}, {z:.2}). Move the route around the object or review its placement.", object.name));
            }
        }
        let model = inspection.model_meshes.get(&tag_id).or_else(|| render.entry(tag_id)
            .or_insert_with(|| crate::render::object_model_mesh(&bytes, &header, &inspection.tags, tag_id, 0).ok().map(|(_, mesh)| mesh))
            .as_ref());
        if let Some(mesh) = model {
            if let Some([x, y, z]) = scenery_passage_hit(mesh, object, shift, floor, height)? {
                return invalid(format!("Scenery {} renders through the passage near ({x:.2}, {y:.2}, {z:.2}). Move the route clear of the object or review its placement.", object.name));
            }
        }
    }
    Ok(())
}

fn verify_preserved_tunnel_intrusions(
    points: &[V], sides: Option<&[V]>, width: f64, height: f64,
    sources: [(&str, Option<&MeshData>, usize, V); 4], closures: [Option<EntranceClosure>; 2],
) -> Result<()> {
    let inner = 1..points.len() - 1;
    let passage = &points[inner.clone()];
    let bent_floor = sides.map(|sides| mitered_connector_floor(passage, &sides[inner])).transpose()?;
    let extent = sides.into_iter().flatten()
        .map(|side| side[0].hypot(side[1])).fold(width / 2., f64::max);
    let low = std::array::from_fn(|axis| passage.iter().map(|p| p[axis]).fold(f64::INFINITY, f64::min));
    let high = std::array::from_fn(|axis| passage.iter().map(|p| p[axis]).fold(f64::NEG_INFINITY, f64::max));
    let low = sub(low, [extent + 0.005, extent + 0.005, 0.005]);
    let high = add(high, [extent + 0.005, extent + 0.005, height + 0.005]);
    for (side, (name, mesh, slot, translation)) in sources.into_iter().enumerate() {
        let Some(mesh) = mesh.filter(|mesh| mesh.parts.get(slot).is_some_and(|part| part.index_count > 0)) else {
            continue;
        };
        let Some(source) = crate::bsp_clearance::RouteChecker::for_clipped_part(
            mesh, slot, sub(low, translation), sub(high, translation),
        )? else { continue; };
        let obstruction = if let Some(floor) = &bent_floor {
            let closure = closures.get(side).copied().flatten();
            if let Some(cap) = closure {
                source.mitered_connector_intrusion_ignoring(floor, height, translation,
                    |triangle| triangle.into_iter().all(|point| cap.contains(point, 0.001)))
            } else {
                source.mitered_connector_intrusion(floor, height, translation)
            }
        } else {
            source.connector_intrusion(passage, width, height, translation)
        };
        if let Some([x, y, z]) = obstruction {
            return invalid(format!(
                "{name} BSP crosses the tunnel beyond its landing near ({x:.2}, {y:.2}, {z:.2}). \
                 Adjust the route or cut a clear passage before preserving this BSP."
            ));
        }
    }
    Ok(())
}

fn horizontal_run(start: V, end: V) -> f64 {
    (end[0] - start[0]).hypot(end[1] - start[1])
}

fn horizontal_direction(pair: &[V]) -> V {
    let delta = sub(pair[1], pair[0]);
    let length = horizontal_run(pair[0], pair[1]);
    [delta[0] / length, delta[1] / length, 0.]
}

fn review_leaf_switches(
    parent: usize, [connector, donor]: [usize; 2], count: usize, switches: &[maps::NativeBspTransition],
) -> bool {
    if parent >= count || connector >= count || donor >= count || parent == connector || parent == donor || connector == donor {
        return false;
    }
    let mut expected = BTreeSet::from([(parent, connector), (connector, parent), (connector, donor), (donor, connector)]);
    let mut retained_indices = BTreeSet::new();
    for switch in switches.iter().filter(|row| [row.source_bsp, row.destination_bsp]
        .into_iter().any(|slot| slot == connector || slot == donor)) {
        if switch.arrival_marker.is_some() || !switch.geometry.as_ref().is_some_and(|geometry| geometry.valid())
            || !retained_indices.insert(switch.trigger_index)
            || !expected.remove(&(switch.source_bsp, switch.destination_bsp)) {
            return false;
        }
    }
    expected.is_empty() && !switches.iter().any(|switch|
        switch.source_bsp != connector && switch.source_bsp != donor
            && switch.destination_bsp != connector && switch.destination_bsp != donor
            && retained_indices.contains(&switch.trigger_index))
}

fn review_junction_spoke(
    parent: usize, [connector, junction]: [usize; 2], count: usize, switches: &[maps::NativeBspTransition],
) -> bool {
    if [parent, connector, junction].into_iter().any(|slot| slot >= count)
        || parent == connector || parent == junction || connector == junction
    {
        return false;
    }
    let touching = |slot: usize, row: &maps::NativeBspTransition| row.source_bsp == slot || row.destination_bsp == slot;
    let mut indices = BTreeSet::new();
    let mut routes = BTreeSet::new();
    for row in switches {
        if !indices.insert(row.trigger_index) { return false; }
        if !touching(connector, row) && !touching(junction, row) { continue; }
        if row.source_bsp >= count || row.destination_bsp >= count || row.source_bsp == row.destination_bsp
            || row.arrival_marker.is_some() || !row.geometry.as_ref().is_some_and(|shape| shape.valid())
            || !routes.insert((row.source_bsp, row.destination_bsp))
        {
            return false;
        }
    }
    let spoke = BTreeSet::from([(parent,connector), (connector,parent), (connector,junction), (junction,connector)]);
    let junction_routes = routes.iter().filter(|&&(from,to)| from == junction || to == junction).count();
    junction_routes > 2 && routes.iter().all(|&(from,to)| routes.contains(&(to,from)))
        && routes.into_iter().filter(|&(from,to)| from == connector || to == connector).collect::<BTreeSet<_>>() == spoke
}

fn intact_common_separation(
    base: &MeshData, slots: impl Iterator<Item = usize> + Clone, donor: &MeshData, donor_slot: usize, translation: V, forward: V,
) -> Result<bool> {
    for direction in [forward, [0., 0., 1.], [0., 0., -1.]] {
        let donor_near = projected_bounds(donor, donor_slot, translation, 0., direction)?[0];
        let mut base_far = f64::NEG_INFINITY;
        for slot in slots.clone() {
            base_far = base_far.max(projected_bounds(base, slot, [0.; 3], 0., direction)?[1]);
        }
        if donor_near - base_far >= 8. { return Ok(true); }
    }
    Ok(false)
}

fn separated_bounds<const N: usize>(left: [[f64; 2]; N], right: [[f64; 2]; N], clearance: f64) -> bool {
    left.into_iter().zip(right).any(|(a, b)| b[0] - a[1] >= clearance || a[0] - b[1] >= clearance)
}

const NEIGHBOR_CLEARANCE: f64 = 0.05;

fn expanded_bounds_box([[min_x, max_x], [min_y, max_y], [min_z, max_z]]: [[f64; 2]; 3], clearance: f64) -> [V; 8] {
    let mid_y = (min_y + max_y) * 0.5;
    let low_z = min_z - clearance;
    let side = [0., (max_y - min_y) * 0.5 + clearance, 0.];
    passage_corners([min_x - clearance, mid_y, low_z], [max_x + clearance, mid_y, low_z],
        side, side, max_z + clearance - low_z)
}

// Each plane contains every section corner, including a non-planar miter.
// A retained triangle can cross this envelope even when none of its vertices
// lies inside, so clip its edges against the planes before reporting a hit.
fn passage_triangle_overlap(corners: &[V; 8], triangle: [V; 3]) -> Option<V> {
    let center = mul(corners.iter().copied().fold([0.; 3], add), 0.125);
    let mut polygon = triangle.to_vec();
    let mut clipped = Vec::with_capacity(12);
    for face in LEVEL_PASSAGE_TRIANGLES {
        let [a, b, c] = face.map(|index| corners[index]);
        let mut n = normal(a, b, c);
        if dot(n, n) < 0.5 { continue; }
        if dot(sub(center, a), n) > 0. { n = mul(n, -1.); }
        let limit = corners.iter().map(|&point| dot(sub(point, a), n)).fold(0., f64::max) + NEIGHBOR_CLEARANCE;
        let distance = |point| dot(sub(point, a), n) - limit;
        clipped.clear();
        let mut previous = *polygon.last()?;
        let mut previous_distance = distance(previous);
        for current in polygon.iter().copied() {
            let current_distance = distance(current);
            if (previous_distance <= 0.) != (current_distance <= 0.) {
                let fraction = previous_distance / (previous_distance - current_distance);
                clipped.push(add(previous, mul(sub(current, previous), fraction)));
            }
            if current_distance <= 0. { clipped.push(current); }
            previous = current;
            previous_distance = current_distance;
        }
        std::mem::swap(&mut polygon, &mut clipped);
    }
    (!polygon.is_empty()).then(|| mul(polygon.iter().copied().fold([0.; 3], add), 1. / polygon.len() as f64))
}

fn retained_surface_overlap(mesh: &MeshData, slot: usize, corners: &[V; 8]) -> Result<Option<V>> {
    let part = mesh.parts.get(slot).ok_or_else(|| SparkError::Invalid("Missing retained BSP surface range".into()))?;
    let bounds = std::array::from_fn::<_, 3, _>(|axis| corners.iter().map(|point| point[axis]).fold(
        [f64::INFINITY, f64::NEG_INFINITY], |[lo, hi], value| [lo.min(value), hi.max(value)]));
    for ids in mesh.indices[part.index_start..part.index_start + part.index_count].chunks_exact(3) {
        let triangle = [ids[0], ids[1], ids[2]].map(|id| vertex(mesh, id));
        if bounds.iter().enumerate().any(|(axis, &[lo, hi])|
            triangle.iter().all(|point| point[axis] < lo - NEIGHBOR_CLEARANCE)
            || triangle.iter().all(|point| point[axis] > hi + NEIGHBOR_CLEARANCE)) { continue; }
        if let Some(point) = passage_triangle_overlap(corners, triangle) { return Ok(Some(point)); }
    }
    Ok(None)
}

/// A region in a gap between existing BSPs can be clear on a different axis
/// from each neighbor. Protect both render and collision bounds, then check
/// the entire passage envelope against every nonparticipating BSP.
fn passage_envelope_height(plan: &BspAssembly) -> f64 {
    f64::from(plan.tunnel_height) + if plan.arch_segments.is_some() { f64::from(plan.tunnel_width) / 2. } else { 0. }
}

fn verify_intact_neighborhood(
    retained_source: (&Path, &MapInspection, &MeshData), donor: (&MeshData, &MeshData), donor_index: usize,
    translation: V, slots: impl IntoIterator<Item = usize>, plan: &BspAssembly, points: &[V],
) -> Result<()> {
    let (cache, base, collision) = retained_source;
    let base_render = base.render_mesh.as_ref();
    let route = &plan.tunnel_points;
    let forward = horizontal_direction(&[route[0], *route.last().unwrap()]);
    // The retained routes can be much longer than the new connector. A
    // world-aligned separating plane may be tighter than the route's axes.
    let axes = [forward, [-forward[1], forward[0], 0.], [0., 0., 1.], [1., 0., 0.], [0., 1., 0.]];
    let sides = tunnel_sides(points, f64::from(plan.tunnel_width))?;
    let height = passage_envelope_height(plan);
    let box_for = |meshes: (&MeshData, &MeshData), slot, shift| -> Result<[[f64; 2]; 5]> {
        let mut bounds = [[0.; 2]; 5];
        for (index, axis) in axes.into_iter().enumerate() {
            let a = projected_bounds(meshes.0, slot, shift, 0., axis)?;
            let b = projected_bounds(meshes.1, slot, shift, 0., axis)?;
            bounds[index] = [a[0].min(b[0]), a[1].max(b[1])];
        }
        Ok(bounds)
    };
    let donor_bounds = box_for(donor, donor_index, translation)?;
    let donor_xyz = [donor_bounds[3], donor_bounds[4], donor_bounds[2]];
    let corridor = points.windows(2).zip(sides.windows(2)).map(|(path, side)| {
        let corners = passage_corners(path[0], path[1], side[0], side[1], height);
        let bounds = axes.map(|axis| corners.iter().map(|point| dot(*point, axis))
            .fold([f64::INFINITY, f64::NEG_INFINITY], |[lo, hi], value| [lo.min(value), hi.max(value)]));
        (corners, bounds)
    }).collect::<Vec<_>>();
    let mut occupancy = Vec::new();
    let mut segments = Vec::new();
    for slot in slots {
        let render = base_render.filter(|mesh| mesh.parts.get(slot).is_some_and(|part| part.index_count != 0));
        let retained = box_for((&base.mesh, collision), slot, [0.; 3])?;
        // A conforming Atlas road may span an ordinary compact seam gap.
        // Unrelated native regions still need the full placement buffer.
        let separation = if slot == plan.base_bsp_index && plan.open_road && plan.atlas_from_region_id.is_some() { 1.6 } else { 8. };
        if !separated_bounds(donor_bounds, retained, separation) {
            // A long bent corridor can enclose empty space in its outer bounds.
            // For enclosed routes, prove the original clearance with both
            // surface meshes and the native partition before allowing a fit.
            let Some(render) = render.filter(|_| !plan.open_road) else {
                return invalid(format!("The intact donor needs {separation} units of separation from BSP {slot}"));
            };
            let envelope = expanded_bounds_box(donor_xyz, separation);
            for (kind, mesh) in [("collision", collision), ("render", render)] {
                if let Some([x, y, z]) = retained_surface_overlap(mesh, slot, &envelope)? {
                    return invalid(format!("The intact donor needs {separation} units of separation from {kind} in BSP {slot} near ({x:.3}, {y:.3}, {z:.3})"));
                }
            }
            occupancy.push((slot, envelope));
            segments.push(None);
        }
        if slot == plan.base_bsp_index { continue; }
        let mut passage_bounds = retained;
        if let Some(render) = render {
            for (bounds, axis) in passage_bounds.iter_mut().zip(axes) {
                let rendered = projected_bounds(render, slot, [0.; 3], 0., axis)?;
                *bounds = [bounds[0].min(rendered[0]), bounds[1].max(rendered[1])];
            }
        }
        for (segment, (corners, bounds)) in corridor.iter().enumerate() {
            if separated_bounds(passage_bounds, *bounds, NEIGHBOR_CLEARANCE) { continue; }
            for (kind, mesh) in [("collision", Some(collision)), ("render", render)] {
                if let Some(mesh) = mesh {
                    if let Some([x, y, z]) = retained_surface_overlap(mesh, slot, corners)? {
                        return invalid(format!("Passage segment {} intersects the clearance envelope of {kind} geometry in unrelated BSP {slot} near ({x:.3}, {y:.3}, {z:.3})", segment + 1));
                    }
                }
            }
            if plan.open_road || render.is_none() {
                return invalid(format!("Passage segment {} overlaps the bounds of unrelated BSP {slot}. This overlap requires a complete enclosed route and render mesh for volume review.", segment + 1));
            }
            occupancy.push((slot, *corners));
            segments.push(Some(segment + 1));
        }
    }
    if let Some((query, [x, y, z])) = maps::occupied_bsp_volume(cache, base, &occupancy)? {
        let (slot, _) = occupancy[query];
        let subject = segments[query].map_or_else(|| "The intact donor clearance volume".into(), |n| format!("Passage segment {n}"));
        return invalid(format!("{subject} overlaps native region BSP {slot} near ({x:.3}, {y:.3}, {z:.3})"));
    }
    Ok(())
}

fn verify_intact_connector_vehicles(
    points: &[V], forward: V, plan: &BspAssembly, base: &[maps::NativeVehicle], donor: &[maps::NativeVehicle],
) -> Result<()> {
    verify_connector_vehicle_placements(plan.translation, base, donor, |position| {
        intact_connector_contains_placement(points, forward, f64::from(plan.tunnel_width), f64::from(plan.tunnel_height), position)
    })
}

fn verify_connector_vehicle_placements(
    shift: V, base: &[maps::NativeVehicle], donor: &[maps::NativeVehicle], contains: impl Fn(V) -> bool,
) -> Result<()> {
    for (name, vehicles, translation) in [("Retained", base, [0.; 3]), ("Donor", donor, shift)] {
        for (index, vehicle) in vehicles.iter().enumerate().filter(|(_, row)| row.tag.is_some()) {
            let position = add(vehicle.position.map(f64::from), translation);
            if contains(position) {
                return invalid(format!("{name} vehicle {index} at {position:?} lies inside the new connector. Move the passage clear of the vehicle."));
            }
        }
    }
    Ok(())
}

fn intact_connector_contains_placement(points: &[V], forward: V, width: f64, height: f64, position: V) -> bool {
    let sideways = [-forward[1], forward[0], 0.];
    if dot(sub(position, points[0]), sideways).abs() > width / 2. {
        return false;
    }
    let along = dot(position, forward);
    for [start, end] in points.windows(2).map(|pair| [pair[0], pair[1]]) {
        let (lo, hi) = (dot(start, forward), dot(end, forward));
        if !(lo..=hi).contains(&along) { continue; }
        let floor = start[2] + (end[2] - start[2]) * (along - lo) / (hi - lo);
        // Match native placement membership, including origins on a floor plane.
        return position[2] <= floor + height && position[2] >= floor - 0.05;
    }
    false
}

fn connector_charts(points: &[V], side: V, height: f64, sky: Option<usize>) -> MeshGL64 {
    let mut render = MeshGL64 { num_prop: 5, ..Default::default() };
    for (segment, pair) in points.windows(2).enumerate() {
        let [start, end] = [pair[0], pair[1]];
        let delta = sub(end, start);
        let panels = (dot(delta, delta).sqrt() / 48.).ceil() as usize;
        let point = |index| if index == panels { end } else { add(start, mul(delta, index as f64 / panels as f64)) };
        let full = passage_corners(start, end, side, side, height);
        for panel in 0..panels {
            let corners = passage_corners(point(panel), point(panel + 1), side, side, height);
            for (index, [a, c, b]) in LEVEL_PASSAGE_TRIANGLES.into_iter().enumerate() {
                let internal_start = (4..=5).contains(&index) && (segment > 0 || panel > 0);
                let internal_end = (8..=9).contains(&index) && (segment + 2 < points.len() || panel + 1 < panels);
                if internal_start || internal_end {
                    continue;
                }
                let uv_normal = normal(full[a], full[b], full[c]);
                let first = render.num_vert() as u64;
                for corner in [corners[a], corners[b], corners[c]] {
                    render.vert_properties.extend(corner);
                    render.vert_properties.extend(planar_uv(corner, uv_normal));
                }
                render.tri_verts.extend([first, first + 1, first + 2]);
                render.face_id.push(if (2..=3).contains(&index) { sky.unwrap_or(0) as u64 } else { 0 });
            }
        }
    }
    render
}

fn open_connector_render_ends(mesh: &mut MeshGL64, points: &[V], sides: Option<&[V]>, side: V) {
    let end = points.len() - 1;
    let planes = [0, end].map(|index| {
        let across = sides.map_or(side, |sides| sides[index]);
        let width = across[0].hypot(across[1]);
        let outward = [across[1] / width, -across[0] / width, 0.];
        (points[index], outward)
    });
    let triangles = std::mem::take(&mut mesh.tri_verts);
    let ids = std::mem::take(&mut mesh.face_id);
    for (triangle, material) in triangles.chunks_exact(3).zip(ids) {
        let cap = planes.iter().any(|&(point, axis)| triangle.iter().all(|&vertex| {
            let at = vertex as usize * mesh.num_prop as usize;
            let position = [mesh.vert_properties[at], mesh.vert_properties[at + 1], mesh.vert_properties[at + 2]];
            dot(sub(position, point), axis).abs() <= 0.0001
        }));
        if !cap {
            mesh.tri_verts.extend_from_slice(triangle);
            mesh.face_id.push(material);
        }
    }
}

// Keep original knots at support creases. Drop a run of samples only when
// interpolation from its endpoints follows every measured terrain profile.
fn profile_knots(count: usize, tolerance: f64, deviation: impl Fn(usize, usize, usize) -> f64) -> Vec<usize> {
    let mut retained = vec![0, count - 1];
    let mut spans = vec![(0, count - 1)];
    while let Some((start, end)) = spans.pop() {
        let maximum = (start + 1..end).map(|i| (i, deviation(start, end, i)))
            .max_by(|a, b| a.1.total_cmp(&b.1));
        if let Some((knot, _)) = maximum.filter(|(_, error)| *error > tolerance) {
            retained.push(knot);
            spans.extend([(start, knot), (knot, end)]);
        }
    }
    retained.sort_unstable();
    retained
}

// Use the original grid for compliant terrain. Otherwise fit a small set
// of knots to the dense native samples instead of giving Halo Tool hundreds
// of almost coplanar faces. Each height constraint uses the same diagonal
// as profiled_road_solid. Final switch drops are checked against stock.
fn ease_road_profile(rows: &mut [Vec<V>]) -> Result<()> {
    let nr = rows.len()-1;
    let nc = rows[0].len()-1;
    let run = horizontal_run(rows[0][0], rows[1][0]);
    let lane = horizontal_run(rows[0][0], rows[0][1]);
    if rows.windows(2).all(|pair| (0..nc).all(|j| {
        let [a,b,c,d] = [pair[0][j],pair[0][j+1],pair[1][j+1],pair[1][j]];
        let valid = |x,y,z| {
            let n = normal(x,y,z);
            n[0].hypot(n[1]) <= n[2].abs()*0.25
        };
        valid(a,b,c) && valid(a,c,d) || valid(a,b,d) && valid(b,c,d)
    })) { return Ok(()); }
    let budget = 0.04 - LANDING_MIN_DROP - 0.003;
    // Halo Tool snaps near-coplanar vertices by up to several millimetres.
    // Prefer a margin for that operation on short terrain cells.
    for (limit, stride) in [0.20, 0.22, 0.249].into_iter()
        .flat_map(|limit| [6,4,3,2,1].map(|stride| (limit, stride))) {
        let (nx,ny) = (nr.div_ceil(stride), nc.div_ceil(stride));
        let (sx,sy) = (nr as f64 / nx as f64, nc as f64 / ny as f64);
        let index = |i,j| i*(ny+1)+j;
        let mut heights = vec![0.;(ny+1)*(nx+1)];
        for i in 0..=nx {
            for j in 0..=ny {
                heights[index(i,j)] = rows[(sx*i as f64).round() as usize][(sy*j as f64).round() as usize][2];
            }
        }
        let weights = |i,j| {
            let (x,y) = (i as f64 / sx,j as f64 / sy);
            let (r,c) = ((x as usize).min(nx-1),(y as usize).min(ny-1));
            let (u,v) = (x-r as f64,y-c as f64);
            let middle = if u>v {index(r+1,c)} else {index(r,c+1)};
            [(index(r,c),1.-u.max(v)),(middle,(u-v).abs()),(index(r+1,c+1),u.min(v))]
        };
        let mut samples = Vec::new();
        for (i,row) in rows.iter().enumerate() {
            for (j,p) in row.iter().enumerate() { samples.push((weights(i,j),p[2])); }
        }
        let interpolate = |h:&[f64],w:[(usize,f64);3]| w.into_iter().map(|(k,a)| h[k]*a).sum::<f64>();
        for _ in 0..128 {
            let mut changed = false;
            for &(w,z) in &samples {
                let delta = z-interpolate(&heights,w);
                if delta.abs() <= budget { continue; }
                let shift = (delta-delta.signum()*(budget-0.001))/w.iter().map(|(_,a)| a*a).sum::<f64>();
                for (k,a) in w { heights[k] += shift*a; }
                changed = true;
            }
            for i in 0..nx {
                for j in 0..ny {
                    let (a,b,c,d) = (index(i,j),index(i,j+1),index(i+1,j+1),index(i+1,j));
                    for (k,l,m) in [(b,c,a),(d,a,c)] {
                        let x = (heights[l]-heights[k])/(sx*run);
                        let y = (heights[m]-heights[k])/(sy*lane);
                        let grade = x.hypot(y);
                        if grade <= limit { continue; }
                        let dx = x / (grade*sx*run);
                        let dy = y / (grade*sy*lane);
                        let scale = (grade-limit+0.002)/(dx*dx+dy*dy+(dx+dy).powi(2));
                        heights[k] += scale*(dx+dy);
                        heights[l] -= scale*dx;
                        heights[m] -= scale*dy;
                        changed = true;
                    }
                }
            }
            if !changed {
                for (p,(w,_)) in rows.iter_mut().flatten().zip(samples) {
                    p[2] = interpolate(&heights,w);
                }
                return Ok(());
            }
        }
    }
    invalid("The terrain lip is too steep to fit a 25% road inside the native switch step limits")
}

// Crossfall at either landing cannot continue along a near-limit uphill
// span. Ease into a level cross section outside both switch volumes.
fn add_taper_stations(path: &mut Vec<V>) {
    let [_, a, b, _] = path[..] else { return };
    if horizontal_run(a,b) <= 12. { return; }
    let offset = mul(horizontal_direction(&[a,b]), 4.);
    path.splice(2..2, [add(a, offset), sub(b, offset)]);
}

fn taper_road_span(rows: &mut Vec<Vec<V>>) {
    let Some(i) = rows.windows(2).position(|pair| horizontal_run(pair[0][0], pair[1][0]) > 12.) else { return };
    let forward = horizontal_direction(&[rows[i][0], rows[i+1][0]]);
    let flat = |row: &[V], distance: f64| {
        let z = row[row.len()/2][2];
        row.iter().map(|p| [p[0]+distance*forward[0], p[1]+distance*forward[1], z]).collect::<Vec<_>>()
    };
    let entry = flat(&rows[i], 4.);
    let exit = flat(&rows[i+1], -4.);
    // Split long strips before triangulation. A single 400-unit diagonal
    // per lane otherwise exhausts the native chart refinement budget.
    let panels = (horizontal_run(entry[0], exit[0]) / 32.).ceil() as usize;
    let sections = (0..=panels).map(|station| {
        let t = station as f64 / panels as f64;
        entry.iter().zip(&exit).map(|(&a,&b)| add(a,mul(sub(b,a),t))).collect()
    });
    rows.splice(i+1..i+1, sections);
}

fn thin_road_profile(base: &[Vec<V>], donor: &[Vec<V>], tolerance: f64) -> Vec<Vec<V>> {
    if tolerance == 0. { return base.iter().chain(donor).cloned().collect(); }
    let error = |start: usize, end: usize, i: usize, low: V, high: V, actual: V| {
        let fraction = (i - start) as f64 / (end - start) as f64;
        (low[2] + (high[2] - low[2]) * fraction - actual[2]).abs()
    };
    let lanes = profile_knots(base[0].len(), tolerance, |start, end, i| {
        base.iter().chain(donor).map(|row| error(start, end, i, row[start], row[end], row[i]))
            .fold(0., f64::max)
    });
    [base, donor].into_iter().flat_map(|rows| {
        profile_knots(rows.len(), tolerance, |start, end, i| {
            (0..rows[0].len()).map(|lane| error(start, end, i, rows[start][lane], rows[end][lane], rows[i][lane]))
                .fold(0., f64::max)
        }).into_iter().map(|row| lanes.iter().map(|&lane| rows[row][lane]).collect()).collect::<Vec<_>>()
    }).collect()
}

/// Stitch the floor grid and its offset ceiling with one closed perimeter.
fn profiled_road_solid(rows: &[Vec<V>], height: f64, sky: Option<usize>, cancel: &AtomicBool) -> Result<Manifold> {
    let mut gl = MeshGL64 { num_prop: 5, ..Default::default() };
    // An open road still needs a closed native sky boundary. Following every
    // floor wrinkle in its sky planes creates tiny, nearly coplanar Tool nodes
    // without adding usable clearance or visible terrain.
    let sky_height = sky.map(|_| rows.iter().flatten().map(|point| point[2])
        .fold(f64::NEG_INFINITY, f64::max) + height);
    let roof = |[x, y, z]: V| [x, y, sky_height.unwrap_or(z + height)];
    let mut quad = |corners: [V; 4], material: usize, floor: bool| -> Result<()> {
        let mut split = [[0, 1, 2], [0, 2, 3]];
        if floor {
            let driveable = |[a, b, c]: [usize; 3]| {
                let n = normal(corners[a], corners[b], corners[c]);
                n[2] < 0. && n[0].hypot(n[1]) <= -n[2] * 0.25 + 1e-6
            };
            if !split.into_iter().all(driveable) {
                // A sampled apron quad can twist over uneven terrain. Preserve
                // every sampled vertex and try the other diagonal before rejecting it.
                split = [[0, 1, 3], [1, 2, 3]];
                if !split.into_iter().all(driveable) {
                    let [x, y, z] = corners[0];
                    return invalid(format!(
                        "A road apron near ({x:.3}, {y:.3}, {z:.3}) exceeds the 25% vehicle grade"
                    ));
                }
            }
        }
        for [a, b, c] in split {
            let triangle = [corners[a], corners[b], corners[c]];
            let n = normal(triangle[0], triangle[1], triangle[2]);
            let first = gl.num_vert() as u64;
            for point in triangle {
                gl.vert_properties.extend(point);
                gl.vert_properties.extend(planar_uv(point, n));
            }
            gl.tri_verts.extend([first, first + 1, first + 2]);
            gl.face_id.push(material as u64);
        }
        Ok(())
    };
    // Subdivide tall open-road walls with shared perimeter stations.
    // Both ends of an edge must agree with their neighboring wall.
    let levels = sky_height.map_or(1, |top| {
        let bottom = rows.iter().flatten().map(|p| p[2]).fold(f64::INFINITY, f64::min);
        ((top-bottom)/32.).ceil().max(1.) as usize
    });
    let wall_point = |p: V, level: usize| {
        if level == levels { roof(p) }
        else { add(p, mul(sub(roof(p), p), level as f64 / levels as f64)) }
    };
    let columns = rows[0].len();
    for (index, pair) in rows.windows(2).enumerate() {
        if cancel.load(Ordering::Relaxed) { return invalid("BSP connector generation cancelled"); }
        let [a, b] = [&pair[0], &pair[1]];
        for lane in 0..columns - 1 {
            let [al, ar, br, bl] = [a[lane], a[lane + 1], b[lane + 1], b[lane]];
            quad([al, ar, br, bl], 0, true)?;
            quad([roof(al), roof(bl), roof(br), roof(ar)], sky.unwrap_or(0), false)?;
            let mut wall = |a,b| {
                for k in 0..levels {
                    quad([wall_point(a,k), wall_point(a,k+1), wall_point(b,k+1), wall_point(b,k)], 0, false)?;
                }
                Ok::<_, SparkError>(())
            };
            if lane == 0 { wall(bl,al)?; }
            if lane + 2 == columns { wall(ar,br)?; }
            if index == 0 { wall(al,ar)?; }
            if index + 2 == rows.len() { wall(br,bl)?; }
        }
    }
    gl.merge();
    checked(Manifold::from_mesh_gl64(&gl), "Terrain-following road apron")
}

fn intact_connector_solid(points: &[V], side: V, height: f64, sky: Option<usize>, cancel: &AtomicBool) -> Result<Manifold> {
    if cancel.load(Ordering::Relaxed) { return invalid("BSP connector generation cancelled"); }
    // A level passage needs no coplanar joins at the landing zones. Unioning
    // them adds needless narrow charts when the corridor is oblique.
    let end = *points.last().unwrap();
    if points.iter().all(|point| point[2] == end[2]) {
        return passage_solid(points[0], end, side, side, height, 0, sky);
    }
    joined_passage_solid(points, &vec![side; points.len()], height, sky, cancel)
}

fn passage_sections_ordered(points: &[V], sides: &[V]) -> bool {
    let forward = horizontal_direction(&[points[0], *points.last().unwrap()]);
    let projected = points.iter().zip(sides).map(|(&point, &side)| {
        let center = dot(point, forward);
        let extent = dot(side, forward).abs();
        [center - extent, center + extent]
    }).collect::<Vec<_>>();
    let ordered = projected.windows(2).all(|pair| pair[0][1] + 0.002 < pair[1][0]);
    let matched_caps = points.windows(2).zip(sides.windows(2)).all(|(pair, sides)| {
        let advance = sub(pair[1], pair[0]);
        let normal = |side: V| [side[1], -side[0], 0.];
        let [a, b] = [normal(sides[0]), normal(sides[1])];
        dot(advance, a) > dot(sides[1], a).abs() + 0.002
            && dot(advance, b) > dot(sides[0], b).abs() + 0.002
    });
    ordered && matched_caps
}

fn connector_panel_sections(points: &[V], sides: &[V]) -> Option<(Vec<V>, Vec<V>)> {
    let mut centers = vec![points[0]];
    let mut borders = vec![sides[0]];
    for (pair, widths) in points.windows(2).zip(sides.windows(2)) {
        let delta = sub(pair[1], pair[0]);
        let side_delta = sub(widths[1], widths[0]);
        let panels = (dot(delta, delta).sqrt() / 40.).ceil() as usize;
        for panel in 1..panels {
            let t = panel as f64 / panels as f64;
            centers.push(add(pair[0], mul(delta, t)));
            borders.push(add(widths[0], mul(side_delta, t)));
        }
        centers.push(pair[1]);
        borders.push(widths[1]);
    }
    (centers.len() > points.len() && passage_sections_ordered(&centers, &borders)).then_some((centers, borders))
}

fn stitched_passage_shell(
    points: &[V], sides: &[V], height: f64, sky: Option<usize>, cancel: &AtomicBool,
) -> Result<MeshGL64> {
    let corners = points.windows(2).zip(sides.windows(2)).map(|(pair, side)| {
        passage_corners(pair[0], pair[1], side[0], side[1], height)
    }).collect::<Vec<_>>();
    let split = corners.iter().any(|points| passage_floor_needs_center(points));
    let mut shell = MeshGL64 { num_prop: 5, ..Default::default() };
    for (index, panel) in corners.iter().enumerate() {
        if cancel.load(Ordering::Relaxed) { return invalid("BSP connector generation cancelled"); }
        append_passage_shell(&mut shell, *panel, [points[index], points[index + 1]], height,
            [index == 0, index + 1 == corners.len()], split, 0, sky);
    }
    Ok(shell)
}

fn joined_passage_solid(points: &[V], sides: &[V], height: f64, sky: Option<usize>, cancel: &AtomicBool) -> Result<Manifold> {
    // Ordered panels touch only at their shared section. Keep the Boolean
    // union for doubling routes and those with intersecting section planes.
    if passage_sections_ordered(points, sides) {
        let mut shell = stitched_passage_shell(points, sides, height, sky, cancel)?;
        shell.merge();
        return checked(Manifold::from_mesh_gl64(&shell), "Stitched BSP connector");
    }
    let mut solids = points.windows(2).zip(sides.windows(2))
        .map(|(pair, side)| passage_solid(pair[0], pair[1], side[0], side[1], height, 0, sky));
    let mut body = solids.next().unwrap()?;
    for solid in solids {
        if cancel.load(Ordering::Relaxed) { return invalid("BSP connector generation cancelled"); }
        body = checked(body.boolean_with_engine_and_token(&solid?, OpType::Add, BooleanEngine::Auto, None), "Intact BSP connector")?;
    }
    Ok(body)
}

// The shell continues 0.7 units beyond its flat switch overlap.
const CONNECTOR_END_CAP: f64 = 0.7;
const ROAD_PROFILE_SAMPLE: f64 = 0.125;

fn intact_span_before_vehicles(
    center: V, forward: V, width: f32, height: f32, positions: impl IntoIterator<Item = V>,
) -> f64 {
    let side = [-forward[1], forward[0], 0.];
    positions.into_iter().filter_map(|point| {
        let offset = sub(point, center);
        let along = dot(offset, forward);
        if along < 0. || dot(offset, side).abs() > f64::from(width) * 0.5 + 0.15
            || !(-0.05..=(f64::from(height) + 0.05)).contains(&offset[2]) {
            return None;
        }
        Some(along - CONNECTOR_END_CAP - 0.25)
    }).fold(f64::INFINITY, f64::min)
}


fn choose_intact_landing_bounded(
    checker: &crate::bsp_clearance::RouteChecker, review: &mut BspAssembly,
    center: V, displacement: V, forward: V, max_span: f64,
) -> Result<([V; 2], f64, f64)> {
    let mut first_error = None;
    for span in [2.3, 1.75, 1.4].into_iter().filter(|&span| span <= max_span) {
        let direction = mul(forward, span);
        let world = [sub(center, direction), add(center, direction)];
        let local = world.map(|point| sub(point, displacement));
        review.tunnel_points = local.to_vec();
        let checked = (|| {
            if review.open_road {
                checker.verify_land_bridge(review)?;
            } else {
                checker.verify(review)?;
                checker.verify_return(review)?;
            }
            let difference = checker.floor_profile(local)?.into_iter()
                .map(|z| (z + displacement[2] - center[2]).abs()).fold(0., f64::max);
            if difference > 0.02 {
                return invalid(format!("Floor differs from the level connector by {difference:.3} units"));
            }
            Ok(difference)
        })();
        match checked {
            Ok(difference) => return Ok((world, span, difference)),
            Err(error) => { first_error.get_or_insert(error); }
        }
    }
    Err(first_error.unwrap_or_else(|| SparkError::Invalid("Choose a landing clear of the native vehicle placements".into())))
}

fn verify_intact_switch_spacing(
    proposed: &[PartitionSwitch], retained: &[maps::NativeBspTransition], volumes: &[maps::ScenarioLogicVolume],
) -> Result<()> {
    for switch in proposed {
        let (source, _) = maps::native_bsp_switch_name(&switch.name)
            .ok_or_else(|| SparkError::Invalid("Invalid new native BSP switch name".into()))?;
        for existing in retained.iter().filter(|existing| existing.source_bsp == source) {
            let geometry = volumes.get(existing.trigger_index).and_then(|volume| volume.geometry.as_ref())
                .filter(|geometry| geometry.valid())
                .ok_or_else(|| SparkError::Invalid(format!("Cannot verify retained native BSP switch {}", existing.trigger_name)))?;
            if geometry.intersects(&switch.geometry) {
                return invalid(format!(
                    "New switch {} overlaps retained switch {} in BSP {source}; move the landing clear of its entrance",
                    switch.name, existing.trigger_name,
                ));
            }
        }
    }
    Ok(())
}

fn intact_switch_distance(span: f64) -> f64 {
    (span - 0.75).min(1.3)
}

/// Match the existing terrain plane across a native switch and the entire
/// drive lane. Heights use the same projected collision as compiled readback.
#[derive(Clone, Copy)]
struct AtlasRoadLanding {
    center: V,
    forward: V,
    span: f64,
    grade: f64,
    cross_grade: f64,
    stepped: bool,
    profiled: bool,
}

fn atlas_road_landing(
    stock: &crate::bsp_clearance::RouteChecker, plan: &BspAssembly, center: V,
    forward: V, translation: V, max_span: f64, donor_side: bool,
) -> Result<AtlasRoadLanding> {
    let side = [-forward[1], forward[0], 0.];
    let height = |world: V| stock.native_surface_z(sub(world, translation).map(|v| v as f32))
        .map(|z| f64::from(z) + translation[2])
        .ok_or_else(|| SparkError::Invalid("The native road landing has no supported ground".into()));
    let reference = height(center)?;
    let center = [center[0], center[1], reference];
    let grade = height(add(center, forward))? - reference;
    let cross_grade = height(add(center, side))? - reference;
    if grade.hypot(cross_grade) > 0.25 {
        return invalid("The native road landing exceeds the 25% vehicle grade");
    }
    let mut first_problem = None;
    for span in [2.3, 1.75, 1.4].into_iter().filter(|&span| span <= max_span + 1e-5) {
        let landing = AtlasRoadLanding { center, forward, span, grade, cross_grade, stepped: false, profiled: false };
        let result = landing.verify(stock, translation, f64::from(plan.tunnel_width))
            .map(|()| landing)
            .or_else(|_| landing.fit_switch_steps(stock, translation, f64::from(plan.tunnel_width), donor_side))
            .or_else(|_| {
                let road = AtlasRoadLanding { stepped: true, profiled: true, ..landing };
                road.profile_rows(stock, translation, f64::from(plan.tunnel_width), donor_side, ROAD_PROFILE_SAMPLE)?;
                Ok::<_, SparkError>(road)
            })
            .and_then(|road| {
                let mut review = plan.clone();
                review.tunnel_points = road.overlap().map(|point| sub(point, translation)).to_vec();
                stock.verify_land_bridge(&review)?;
                Ok(road)
            });
        match result {
            Ok(road) => return Ok(road),
            Err(error) => { first_problem.get_or_insert(error); }
        }
    }
    Err(first_problem.unwrap_or_else(|| SparkError::Invalid(
        "The road landing has insufficient room beside a native vehicle placement".into()
    )))
}

impl AtlasRoadLanding {
    fn at(&self, station: f64, lateral: f64) -> V {
        let across = [-self.forward[1], self.forward[0], 0.];
        let mut point = add(add(self.center, mul(self.forward, station)), mul(across, lateral));
        point[2] += self.grade * station + self.cross_grade * lateral;
        point
    }

    fn overlap(&self) -> [V; 2] { [self.at(-self.span, 0.), self.at(self.span, 0.)] }


    /// Adjacent native triggers allow the same downhill transfer as an enclosed
    /// connector. Both directions must fit the proven step bound across the road.
    fn fit_switch_steps(mut self, stock: &crate::bsp_clearance::RouteChecker, translation: V,
        width: f64, donor_side: bool) -> Result<Self> {
        let samples = self.switch_samples(stock, translation, width, donor_side)?;
        let intervals = samples.iter().map(|&(station, lateral, stock_z, stock_receives)| {
            let (min, max) = landing_step_interval(stock_receives);
            let floor = stock_z - self.center[2];
            (station, lateral, floor + min, floor + max)
        }).collect::<Vec<_>>();
        if let Some((slope, offset)) = fit_road_plane(&intervals, [self.grade, self.cross_grade, 0.]) {
            [self.grade, self.cross_grade, _] = slope;
            self.center[2] += offset;
            self.stepped = true;
            if self.verify_stock(stock, translation, width, donor_side).is_ok() {
                return Ok(self);
            }
        }
        invalid("The two road switches cannot both land downhill across the full width within the native step limit")
    }

    /// Sample each landing against stock collision. Extend the sealed end from
    /// the last supported row, keeping its plane outside the gameplay overlap.
    fn profile_rows(&self, stock: &crate::bsp_clearance::RouteChecker, translation: V,
        width: f64, donor_side: bool, spacing: f64) -> Result<Vec<Vec<V>>> {
        let reach = intact_switch_distance(self.span) - 0.45;
        let sign = if donor_side { 1. } else { -1. };
        let extensions = if donor_side { [0.2, CONNECTOR_END_CAP] } else { [CONNECTOR_END_CAP, 0.2] };
        let stations = (-self.span - extensions[0], self.span + extensions[1]);
        let rows = ((stations.1 - stations.0) / spacing).ceil() as usize;
        let lanes = ((width / spacing).ceil() as usize + 1) & !1;
        let mut grid = (0..=rows).map(|row| {
            let station = stations.0 + (stations.1 - stations.0) * row as f64 / rows as f64;
            let source_station = station.clamp(-self.span, self.span);
            (0..=lanes).map(|lane| {
                let lateral = width * (lane as f64 / lanes as f64 - 0.5);
                let mut point = self.at(station, lateral);
                if self.profiled {
                    let sample = sub(self.at(source_station, lateral), translation).map(|v| v as f32);
                    let height = stock.native_surface_z(sample).ok_or_else(|| SparkError::Invalid(
                        format!("Road apron lacks native floor at ({:.3}, {:.3})", point[0], point[1])))?;
                    let bias = 0.04 * sign * (source_station / reach).clamp(-1., 1.);
                    point[2] = f64::from(height) + translation[2] + bias + self.grade * (station - source_station);
                }
                Ok(point)
            }).collect::<Result<Vec<_>>>()
        }).collect::<Result<Vec<_>>>()?;
        if self.profiled { ease_road_profile(&mut grid)?; }
        Ok(grid)
    }

    fn verify_road_pair(&self, road: &crate::bsp_clearance::RouteChecker,
        stock: &crate::bsp_clearance::RouteChecker, translation: V, width: f64, donor_side: bool) -> Result<f64> {
        if !self.profiled {
            self.verify(road, [0.; 3], width)?;
            return self.verify_stock(stock, translation, width, donor_side);
        }
        for point in self.profile_rows(stock, translation, width, donor_side, ROAD_PROFILE_SAMPLE)?.into_iter().flatten() {
            let floor = road.native_surface_z(point.map(|v| v as f32)).ok_or_else(||
                SparkError::Invalid("The triangulated road surface is missing from collision readback".into()))?;
            if (f64::from(floor) - point[2]).abs() > 0.005 {
                return invalid(format!("Triangulated road surface differs at ({:.3}, {:.3})", point[0], point[1]));
            }
        }
        let mut max_drop: f64 = 0.;
        for (station, lateral, stock_z, stock_receives) in self.switch_samples(stock, translation, width, donor_side)? {
            let point = self.at(station, lateral);
            let road_z = road.native_surface_z(point.map(|v| v as f32)).ok_or_else(||
                SparkError::Invalid("The triangulated apron has no supported floor at a switch".into()))?;
            let delta = f64::from(road_z) - stock_z;
            let drop = if stock_receives { delta } else { -delta };
            if !(LANDING_MIN_DROP..=LANDING_MAX_DROP).contains(&drop) {
                return invalid(format!("Triangulated apron has a {:.4}-unit drop outside the native switch limit at ({:.3}, {:.3})",
                    drop, point[0], point[1]));
            }
            max_drop = max_drop.max(drop);
        }
        Ok(max_drop)
    }

    fn switch_samples(&self, stock: &crate::bsp_clearance::RouteChecker, translation: V,
        width: f64, donor_side: bool) -> Result<Vec<(f64, f64, f64, bool)>> {
        let lanes = (width / 0.125).ceil() as usize;
        let reach = intact_switch_distance(self.span);
        let mut samples = Vec::with_capacity(18 * (lanes + 1));
        for forward in [false, true] {
            let switch = if forward { reach } else { -reach };
            for i in 0..=8 {
                let station = switch - 0.45 + i as f64 * 0.9 / 8.;
                for j in 0..=lanes {
                    let lateral = width * (j as f64 / lanes as f64 - 0.5);
                    let local = sub(self.at(station, lateral), translation).map(|v| v as f32);
                    let z = stock.native_surface_z(local).map(f64::from).ok_or_else(||
                        SparkError::Invalid("The road switch does not have stock floor across its full width".into()))?;
                    samples.push((station, lateral, z + translation[2], forward == donor_side));
                }
            }
        }
        Ok(samples)
    }

    fn verify_stock(&self, stock: &crate::bsp_clearance::RouteChecker, translation: V,
        width: f64, donor_side: bool) -> Result<f64> {
        if !self.stepped {
            self.verify(stock, translation, width)?;
            return Ok(0.);
        }
        self.verify_overlap(stock, translation, width, 0.12)?;
        let mut max_drop: f64 = 0.;
        for (station, lateral, z, stock_receives) in self.switch_samples(stock, translation, width, donor_side)? {
            let delta = self.at(station, lateral)[2] - z;
            let drop = if stock_receives { delta } else { -delta };
            if !(LANDING_MIN_DROP..=LANDING_MAX_DROP).contains(&drop) {
                return invalid("The road would step upward or drop too far at a native switch");
            }
            max_drop = max_drop.max(drop);
        }
        Ok(max_drop)
    }
    fn verify(&self, checker: &crate::bsp_clearance::RouteChecker, translation: V, width: f64) -> Result<()> {
        self.verify_overlap(checker, translation, width, 0.0005)
    }

    fn verify_overlap(&self, checker: &crate::bsp_clearance::RouteChecker,
        translation: V, width: f64, tolerance: f64) -> Result<()> {
        let along = ((2. * self.span / 0.125).ceil() as usize).max(1);
        let across = ((width / 0.125).ceil() as usize).max(1);
        for i in 0..=along {
            let station = self.span * (2. * i as f64 / along as f64 - 1.);
            for j in 0..=across {
                let point = self.at(station, width * (j as f64 / across as f64 - 0.5));
                let local = sub(point, translation).map(|value| value as f32);
                let Some(z) = checker.native_surface_z(local) else {
                    return invalid(format!("The road landing lacks native support at ({:.3}, {:.3})", point[0], point[1]));
                };
                let difference = f64::from(z) + translation[2] - point[2];
                if difference.abs() > tolerance {
                    return invalid(format!("Road landing floor differs by {difference:.4} world units at ({:.3}, {:.3})", point[0], point[1]));
                }
            }
        }
        Ok(())
    }
}

fn uses_profiled_road_landing(plan: &BspAssembly) -> bool {
    // Straight intact bridges use the same terrain-matched landings as Atlas roads.
    plan.open_road && (plan.atlas_from_region_id.is_some() || plan.tunnel_points.len() == 2)
}

fn atlas_road_sections(landings: [AtlasRoadLanding; 2], width: f64) -> Result<(Vec<V>, Vec<V>)> {
    let [start, end] = landings;
    let points = vec![
        start.at(-start.span - CONNECTOR_END_CAP, 0.), start.at(start.span + 0.2, 0.),
        end.at(-end.span - 0.2, 0.), end.at(end.span + CONNECTOR_END_CAP, 0.),
    ];
    let side = |landing: AtlasRoadLanding| mul([-landing.forward[1], landing.forward[0], landing.cross_grade], width / 2.);
    let sides = vec![side(start), side(start), side(end), side(end)];
    let run = dot(sub(points[2], points[1]), start.forward);
    let rise = [1., -1.].into_iter().map(|sign| {
        (points[2][2] - points[1][2] + sign * (sides[2][2] - sides[1][2])).abs()
    }).fold(0., f64::max);
    if run < 4. || rise > run * 0.25 {
        return invalid("The road between the preserved landings needs at least four units and a grade of at most 25%");
    }
    Ok((points, sides))
}

struct DirectionalLanding {
    center: V,
    forward: V,
    grade: f64,
    floor_z: f64,
    samples: Vec<LandingSample>,
}

struct LandingSample {
    point: V,
    station: f64,
    stock_z: f64,
    into_donor: bool,
}

impl DirectionalLanding {
    fn point(&self, mut point: V) -> V {
        point[2] = self.floor_z + self.grade * dot(sub(point, self.center), self.forward);
        point
    }
}

const LANDING_MIN_DROP: f64 = 0.002;
const LANDING_MAX_DROP: f64 = 0.09;

fn fit_directional_landing(
    stock: &crate::bsp_clearance::RouteChecker, center: V, forward: V,
    switch_distance: f64, width: f32, translation: V,
) -> Result<DirectionalLanding> {
    let half_width = f64::from(width) / 2. - 0.02;
    let side = [-forward[1], forward[0], 0.];
    let mut samples = Vec::with_capacity(162);
    for into_donor in [false, true] {
        let switch_center = if into_donor { switch_distance } else { -switch_distance };
        for step in 0..=8 {
            let station = switch_center - 0.43 + 0.86 * f64::from(step) / 8.;
            for lane in -4..=4 {
                let point = add(add(center, mul(forward, station)), mul(side, half_width * f64::from(lane) / 4.));
                let local = sub(point, translation).map(|axis| axis as f32);
                let stock_z = stock.native_surface_z(local).map(|z| f64::from(z) + translation[2])
                    .ok_or_else(|| SparkError::Invalid("A directional donor switch has unsupported floor. Move its landing clear of the gap.".into()))?;
                samples.push(LandingSample { point, station, stock_z, into_donor });
            }
        }
    }
    let (grade, floor_z) = solve_directional_landing(&samples).ok_or_else(|| SparkError::Invalid(
        "The donor switches cannot both receive a shallow downhill step within a 10% grade. Choose a different landing.".into()
    ))?;
    Ok(DirectionalLanding { center, forward, grade, floor_z, samples })
}

fn landing_step_interval(stock_receives: bool) -> (f64, f64) {
    // Leave headroom for the compiler's float conversion and triangle planes.
    let min = LANDING_MIN_DROP + 0.001;
    let max = LANDING_MAX_DROP - 0.001;
    if stock_receives { (min, max) } else { (-max, -min) }
}

/// Intersect feasible pitch/bank half-planes as their bounds become active.
/// At a particular slope, all floor intervals must share a height offset.
/// An incompatible active lower/upper pair excludes an entire half-plane.
fn fit_road_plane(intervals: &[(f64, f64, f64, f64)], preferred: V) -> Option<(V, f64)> {
    const MAX_GRADE: f64 = 0.25;
    const OFFSET: f64 = 0.11;
    let m = MAX_GRADE;
    let mut slopes = vec![[-m, -m, 0.], [m, -m, 0.], [m, m, 0.], [-m, m, 0.]];
    let mut clipped = Vec::new();
    for _ in 0..128 {
        let mut slope = closest_road_slope(&slopes, preferred)?;
        if dot(slope, slope) > m * m {
            let inner = closest_road_slope(&slopes, [0.; 3])?;
            if dot(inner, inner) > m * m { return None; }
            let delta = sub(slope, inner);
            let (mut low, mut high) = (0., 1.);
            for _ in 0..36 {
                let mid = (low + high) * 0.5;
                let point = add(inner, mul(delta, mid));
                if dot(point, point) <= m * m { low = mid; } else { high = mid; }
            }
            slope = add(inner, mul(delta, low));
        }
        let (mut lower, mut upper) = ([0., 0., -OFFSET], [0., 0., OFFSET]);
        let bound = |p: V| p[2] - p[0] * slope[0] - p[1] * slope[1];
        for &(station, lateral, min, max) in intervals {
            let lo = [station, lateral, min];
            let hi = [station, lateral, max];
            if bound(lo) > bound(lower) { lower = lo; }
            if bound(hi) < bound(upper) { upper = hi; }
        }
        if bound(lower) <= bound(upper) + 1e-10 {
            return Some((slope, (bound(lower) + bound(upper)) * 0.5));
        }
        let cut = sub(upper, lower);
        clip_connector_face(&mut slopes, &mut clipped, |p| cut[2] - cut[0] * p[0] - cut[1] * p[1]);
    }
    None
}

fn closest_road_slope(polygon: &[V], target: V) -> Option<V> {
    let edges = || polygon.iter().copied().zip(polygon.iter().copied().cycle().skip(1));
    // The clipping helper preserves counterclockwise winding.
    if polygon.len() >= 3 && edges().all(|(a, b)| cross(sub(b, a), sub(target, a))[2] >= 0.) {
        return Some(target);
    }
    edges().map(|(a, b)| {
        let edge = sub(b, a);
        let length_squared = dot(edge, edge);
        if length_squared == 0. { return a; }
        let t = (dot(sub(target, a), edge) / length_squared).clamp(0., 1.);
        add(a, mul(edge, t))
    }).min_by(|&a, &b| {
        let dist = |p| { let d = sub(p, target); dot(d, d) };
        dist(a).total_cmp(&dist(b))
    })
}

fn solve_directional_landing(samples: &[LandingSample]) -> Option<(f64, f64)> {
    for step in 0..=100 {
        let grade = f64::from(step) / 1000.;
        let (mut low, mut high) = (f64::NEG_INFINITY, f64::INFINITY);
        for sample in samples {
            let level = sample.stock_z - grade * sample.station;
            let (min_delta, max_delta) = landing_step_interval(sample.into_donor);
            low = low.max(level + min_delta);
            high = high.min(level + max_delta);
        }
        if low <= high && low.is_finite() && high.is_finite() {
            return Some((grade, (low + high) * 0.5));
        }
    }
    None
}

fn verify_directional_landing(
    connector: &crate::bsp_clearance::RouteChecker, landing: &DirectionalLanding,
) -> Result<f64> {
    let mut max_drop: f64 = 0.;
    for sample in &landing.samples {
        let expected = landing.point(sample.point);
        let z = connector.native_surface_z(expected.map(|p| p as f32))
            .map(f64::from).ok_or_else(|| SparkError::Invalid("Directional connector floor is missing inside a switch".into()))?;
        let drop = if sample.into_donor { z - sample.stock_z } else { sample.stock_z - z };
        if !(LANDING_MIN_DROP..=LANDING_MAX_DROP).contains(&drop) || (z - expected[2]).abs() > 0.001 {
            return invalid(format!("Directional connector floor differs from the reviewed downhill step ({drop:.4} units)"));
        }
        max_drop = max_drop.max(drop);
    }
    Ok(max_drop)
}

fn intact_route_points(overlaps: [[V; 2]; 2], plan: &BspAssembly, landing: Option<&DirectionalLanding>) -> Result<Vec<V>> {
    let path = &plan.tunnel_points;
    let first = horizontal_direction(&path[..2]);
    if path.len() == 2 {
        return intact_floor_points(overlaps, first, plan.open_road, landing);
    }
    let last = horizontal_direction(&path[path.len() - 2..]);
    let cap = add(overlaps[1][1], mul(last, CONNECTOR_END_CAP));
    let start = add(overlaps[0][1], mul(first, 0.2));
    let end = sub(overlaps[1][0], mul(last, 0.2));
    if dot(sub(path[1], start), first) < 0.5 || dot(sub(end, path[path.len() - 2]), last) < 0.5 {
        return invalid("A bend overlaps the checked landing. Move it farther from the native switches.");
    }
    let mut points = vec![sub(overlaps[0][0], mul(first, CONNECTOR_END_CAP)), start];
    points.extend_from_slice(&path[1..path.len() - 1]);
    points.extend([landing.map_or(end, |ramp| ramp.point(end)), landing.map_or(cap, |ramp| ramp.point(cap))]);
    Ok(points)
}

fn intact_floor_points(overlaps: [[V; 2]; 2], forward: V, open_road: bool, landing: Option<&DirectionalLanding>) -> Result<Vec<V>> {
    let outside = mul(forward, CONNECTOR_END_CAP);
    let slope_margin = mul(forward, 0.2);
    let start = add(overlaps[0][1], slope_margin);
    let end = sub(overlaps[1][0], slope_margin);
    let end = landing.map_or(end, |ramp| ramp.point(end));
    let mut points = vec![sub(overlaps[0][0], outside), start];
    let rise = end[2] - start[2];
    if open_road && rise != 0. {
        // Keep the switches level and put the grade on the low end, leaving a flat deck.
        let ramp_length = (rise.abs() / 0.25).max(0.5);
        if dot(sub(end, start), forward) < ramp_length + 4. {
            return invalid("The land bridge needs room for its level deck and an approach of at most 25% grade. Pick landings closer in elevation or farther apart.");
        }
        let (low, direction) = if rise > 0. { (start, forward) } else { (end, mul(forward, -1.)) };
        let mut deck = add(low, mul(direction, ramp_length));
        deck[2] = start[2].max(end[2]);
        points.push(deck);
    }
    let cap = add(overlaps[1][1], outside);
    points.extend([end, landing.map_or(cap, |ramp| ramp.point(cap))]);
    Ok(points)
}

pub(crate) fn verify_intact_connector_collision(
    cache: &Path, compiled: &MapInspection, plan: &BspAssembly,
    overlaps: [[V; 2]; 2], original_count: usize,
) -> Result<serde_json::Value> {
    if compiled.mesh.parts.len() != original_count + 2 {
        return invalid("Compiled intact extension has the wrong BSP count");
    }
    let (collision, _) = maps::collision_source(cache, compiled)?;
    verify_bound_intact_connector(cache, &collision, compiled, plan, overlaps, [original_count, original_count + 1], [None; 2])
}

pub fn verify_rebuilt_connector_collision(
    cache: &Path, compiled: &MapInspection, plan: &BspAssembly,
    overlaps: [[V; 2]; 2], slots: [usize; 2], rebuilt_entrances: [bool; 2],
    ramps: [Option<ReviewedEntranceRamp>; 2],
) -> Result<serde_json::Value> {
    plan.validate()?;
    let scenario = maps::scenario_bsp_transitions(cache, compiled)?;
    if !review_leaf_switches(plan.base_bsp_index, slots, compiled.mesh.parts.len(), &scenario.transitions) {
        return invalid("Compiled replacement does not preserve the four-switch leaf");
    }
    let closures = verify_compiled_entrance_closures(plan, overlaps, slots, rebuilt_entrances,
        [STANDARD_ENTRANCE_RUN; 2], &scenario.transitions)?;
    let (collision, _) = maps::collision_source(cache, compiled)?;
    let mut result = verify_bound_intact_connector(cache, &collision, compiled, plan, overlaps, slots, closures)?;
    if rebuilt_entrances.contains(&true) {
        result["switchFloorReadback"] = verify_rebuilt_switch_floors(&collision, plan, slots, rebuilt_entrances,
            &scenario.transitions)?;
    }
    let path = &plan.tunnel_points;
    let aprons = [[path[0], path[1]], [path[path.len() - 1], path[path.len() - 2]]];
    let mut ramp_readback = Vec::new();
    for (i, ramp) in ramps.into_iter().enumerate().filter_map(|(i, value)| value.map(|ramp| (i, ramp))) {
        if !rebuilt_entrances[i] { return invalid("A compiled vehicle ramp must belong to its rebuilt entrance"); }
        let slot = if i == 0 { plan.base_bsp_index } else { slots[1] };
        let apron = aprons[i];
        let [lower, upper] = ramp.floor_sections(apron[0], horizontal_direction(&apron))?;
        let collision = crate::bsp_clearance::RouteChecker::for_part(&collision, slot)?;
        let report = collision.verify_wide_passage(plan, &[lower, upper, apron[0]], "Compiled vehicle ramp")?;
        ramp_readback.push(serde_json::json!({"physicalBsp":slot,"sections":[lower,upper],"clearance":report}));
    }
    if !ramp_readback.is_empty() { result["vehicleRamps"] = ramp_readback.into(); }
    Ok(result)
}

/// Verify a rebuilt junction spoke against both compiled landings while
/// requiring every native junction edge to remain reciprocal.
pub fn verify_rebuilt_junction_spoke_collision(
    cache: &Path, compiled: &MapInspection, plan: &BspAssembly,
    overlaps: [[V; 2]; 2], slots: [usize; 2], rebuilt_entrances: [bool; 2],
) -> Result<serde_json::Value> {
    plan.validate()?;
    let scenario = maps::scenario_bsp_transitions(cache, compiled)?;
    if !review_junction_spoke(plan.base_bsp_index, slots, compiled.mesh.parts.len(), &scenario.transitions) {
        return invalid("Compiled replacement does not preserve its native junction spoke");
    }
    let (collision, _) = maps::collision_source(cache, compiled)?;
    let closures = verify_compiled_entrance_closures(plan, overlaps, slots, rebuilt_entrances,
        [JUNCTION_ENTRANCE_RUN, STANDARD_ENTRANCE_RUN], &scenario.transitions)?;
    let mut report = verify_bound_intact_connector(cache, &collision, compiled, plan, overlaps, slots, closures)?;
    report["switchFloorReadback"] =
        verify_rebuilt_switch_floors(&collision, plan, slots, [true; 2], &scenario.transitions)?;
    Ok(report)
}

fn verify_compiled_entrance_closures(
    plan: &BspAssembly, overlaps: [[V; 2]; 2], [connector, donor]: [usize; 2], rebuilt: [bool; 2],
    max_runs: [f64; 2], transitions: &[maps::NativeBspTransition],
) -> Result<[Option<EntranceClosure>; 2]> {
    if rebuilt == [false; 2] { return Ok([None; 2]); }
    let path = &plan.tunnel_points;
    if plan.open_road || path.len() < 4 { return invalid("A rebuilt tunnel mouth needs level approach sections"); }
    let aprons = [[path[0], path[1]], [path[path.len() - 1], path[path.len() - 2]]];
    let mut closures = [None; 2];
    for i in 0..2 {
        if !rebuilt[i] { continue; }
        let [center, end] = aprons[i];
        let run = horizontal_run(center, end);
        if !(3.1..=max_runs[i]).contains(&run) || (center[2] - end[2]).abs() > 0.001 {
            return invalid("Compiled entrance review requires the authored level approach");
        }
        let cap = EntranceClosure::for_apron(aprons[i], plan);
        let forward = if i == 0 { cap.forward } else { mul(cap.forward, -1.) };
        let slot = if i == 0 { plan.base_bsp_index } else { donor };
        let distance = intact_switch_distance(horizontal_run(overlaps[i][0], overlaps[i][1]) / 2.);
        for (from, to, offset) in [(slot, connector, if i == 0 { distance } else { -distance }),
            (connector, slot, if i == 0 { -distance } else { distance })] {
            let expected = partition_switch(from, to, add(center, mul(forward, offset - 0.45)), forward,
                plan.tunnel_width, plan.tunnel_height).geometry;
            let actual = transitions.iter().find(|t| t.source_bsp == from && t.destination_bsp == to)
                .and_then(|t| t.geometry.as_ref()).ok_or_else(|| SparkError::Invalid("Missing native mouth switch".into()))?;
            let near = |a: [f32; 3], b: [f32; 3]| a.into_iter().zip(b).all(|(x, y)| (x - y).abs() <= 0.001);
            if !near(actual.corner, expected.corner) || !near(actual.dimensions, expected.dimensions)
                || !near(actual.forward, expected.forward) || !near(actual.up, expected.up) {
                return invalid(format!("Native switch bsp{from},{to} differs from its reviewed landing"));
            }
            cap.require_switch_gap(&format!("bsp{from},{to}"), actual)?;
        }
        closures[i] = Some(cap);
    }
    Ok(closures)
}

fn verify_rebuilt_switch_floors(
    mesh: &MeshData, plan: &BspAssembly, [connector, donor]: [usize; 2],
    rebuilt: [bool; 2], transitions: &[maps::NativeBspTransition],
) -> Result<serde_json::Value> {
    let tunnel = crate::bsp_clearance::RouteChecker::for_part(mesh, connector)?;
    let mut results = Vec::new();
    let mut worst_uphill = 0.0_f64;
    for (i, slot) in [plan.base_bsp_index, donor].into_iter().enumerate() {
        if !rebuilt[i] || (i == 1 && plan.directional_donor_landing) { continue; }
        let entrance = crate::bsp_clearance::RouteChecker::for_part(mesh, slot)?;
        for transition in transitions.iter().filter(|t|
            (t.source_bsp == slot && t.destination_bsp == connector)
            || (t.source_bsp == connector && t.destination_bsp == slot)) {
            let shape = transition.geometry.as_ref().ok_or_else(|| SparkError::Invalid("Missing native mouth volume".into()))?;
            let (from, to) = if transition.source_bsp == slot { (&entrance, &tunnel) } else { (&tunnel, &entrance) };
            let sample = crate::bsp_clearance::review_native_switch_floor(&transition.trigger_name, shape, from, to)?;
            sample.require_native_contact()?;
            worst_uphill = worst_uphill.max(sample.max_rise);
            results.push(sample);
        }
    }
    Ok(serde_json::json!({"worstUphill":worst_uphill,"switches":results}))
}

fn verify_bound_intact_connector(
    cache: &Path, collision: &MeshData, compiled: &MapInspection, plan: &BspAssembly,
    overlaps: [[V; 2]; 2], [connector_slot, donor_slot]: [usize; 2], closures: [Option<EntranceClosure>; 2],
) -> Result<serde_json::Value> {
    let connector = crate::bsp_clearance::RouteChecker::for_part(collision, connector_slot)?;
    let mut route = plan.clone();
    route.separate_native_bsps = false;
    route.preserve_donor_bsp = false;
    route.rebuild_native_connector = false;
    route.tunnel_bake_fill = false;
    route.directional_donor_landing = false;
    route.base_bsp_index = 0;
    let mut samples = Vec::with_capacity(2);
    let mut wide_lateral_samples = Vec::new();
    let mut max_delta: f64 = 0.;
    let mut road_landings = vec![];
    for (slot, overlap) in [plan.base_bsp_index, donor_slot].into_iter().zip(overlaps) {
        let region = crate::bsp_clearance::RouteChecker::for_part(collision, slot)?;
        route.tunnel_points = overlap.to_vec();
        let both = if plan.open_road {
            let (walk, lateral) = region.verify_land_bridge(&route)?;
            wide_lateral_samples.push(lateral);
            walk
        } else if plan.tunnel_width >= 6. {
            let label = if slot == donor_slot { "Compiled donor landing" } else { "Compiled parent landing" };
            let clearance = region.verify_wide_passage(&route, &route.tunnel_points, label)?;
            wide_lateral_samples.push(clearance.lateral_samples);
            [clearance.walk_samples; 2]
        } else {
            [region.verify(&route)?, region.verify_return(&route)?]
        };
        samples.push(both);
        if uses_profiled_road_landing(plan) {
            let donor_side = slot == donor_slot;
            let center = if donor_side { *plan.tunnel_points.last().unwrap() } else { plan.tunnel_points[0] };
            let forward = horizontal_direction(&overlap);
            let span = horizontal_run(overlap[0], overlap[1]) * 0.5;
            let landing = atlas_road_landing(&region, &route, center, forward, [0.; 3], span, donor_side)?;
            if (landing.span - span).abs() > 1e-5 {
                return invalid("The compiled road shortened a reviewed native landing");
            }
            let width = f64::from(plan.tunnel_width);
            max_delta = max_delta.max(landing.verify_road_pair(&connector, &region, [0.; 3], width, donor_side)?);
            road_landings.push(landing);
            continue;
        }
        if slot == donor_slot && plan.directional_donor_landing { continue; }
        let original = region.floor_profile(overlap)?;
        let added = connector.floor_profile(overlap)?;
        if original.len() != added.len() || original.is_empty() {
            return invalid("Compiled intact connector has incompatible overlap measurements");
        }
        let delta = original.into_iter().zip(added).map(|(a,b)| (a-b).abs()).fold(0., f64::max);
        max_delta = max_delta.max(delta);
    }
    if !uses_profiled_road_landing(plan) && max_delta > 0.02 { return invalid("Compiled intact connector landing floors are misaligned"); }
    let path = &plan.tunnel_points;
    let end = *path.last().unwrap();
    let donor_forward = horizontal_direction(&path[path.len() - 2..]);
    let forward = horizontal_direction(&[path[0], end]);
    let mut directional_review = None;
    let landing = if plan.directional_donor_landing {
        let stock = crate::bsp_clearance::RouteChecker::for_part(collision, donor_slot)?;
        let span = dot(sub(overlaps[1][1], end), donor_forward);
        let ramp = fit_directional_landing(&stock, end, donor_forward, intact_switch_distance(span), plan.tunnel_width, [0.; 3])?;
        let drop = verify_directional_landing(&connector, &ramp)?;
        max_delta = max_delta.max(drop);
        directional_review = Some(serde_json::json!({"grade": ramp.grade, "maxSwitchDrop": drop, "samples": ramp.samples.len()}));
        Some(ramp)
    } else { None };
    let points = match road_landings.as_slice() {
        [from, to] => atlas_road_sections([*from, *to], f64::from(plan.tunnel_width))?.0,
        _ => intact_route_points(overlaps, plan, landing.as_ref())?,
    };
    if path.len() > 2 || plan.arch_segments.is_some() {
        let width = f64::from(plan.tunnel_width);
        let sides = (path.len() > 2).then(|| tunnel_sides(&points, width)).transpose()?;
        verify_preserved_tunnel_intrusions(&points, sides.as_deref(), width, passage_envelope_height(plan), [
            ("Compiled retained", Some(collision), plan.base_bsp_index, [0.; 3]),
            ("Compiled donor", Some(collision), donor_slot, [0.; 3]),
            ("Compiled retained render", compiled.render_mesh.as_ref(), plan.base_bsp_index, [0.; 3]),
            ("Compiled donor render", compiled.render_mesh.as_ref(), donor_slot, [0.; 3]),
        ], closures)?;
    }
    // Apply the same neighboring-region proof to the compiled route.
    let neighbors = || (0..collision.parts.len()).filter(|slot| *slot != connector_slot && *slot != donor_slot);
    if path.len() > 2 || !intact_common_separation(&compiled.mesh, neighbors(), &compiled.mesh, donor_slot, [0.; 3], forward)? {
        verify_intact_neighborhood((cache, compiled, collision), (&compiled.mesh, collision), donor_slot,
            [0.; 3], neighbors(), plan, &points)?;
    }
    route.tunnel_points = [overlaps[0][0]].into_iter()
        .chain(points[1..points.len() - 1].iter().copied())
        .chain([landing.as_ref().map_or(overlaps[1][1], |ramp| ramp.point(overlaps[1][1]))]).collect();
    let corridor = if plan.open_road {
        let (walk, lateral) = connector.verify_land_bridge(&route).or_else(|error| {
            if !road_landings.iter().any(|road| road.profiled) { return Err(error); }
            add_taper_stations(&mut route.tunnel_points);
            connector.verify_land_bridge(&route)
        })?;
        wide_lateral_samples.push(lateral);
        walk
    } else if plan.tunnel_width >= 6. {
        let clearance = connector.verify_wide_passage(&route, &route.tunnel_points, "Compiled wide tunnel")?;
        wide_lateral_samples.push(clearance.lateral_samples);
        [clearance.walk_samples; 2]
    } else {
        [connector.verify(&route)?, connector.verify_return(&route)?]
    };
    Ok(serde_json::json!({
        "connectorSamples": corridor, "landingSamples": samples, "maxFloorDelta": max_delta,
        "wideLateralSamples": wide_lateral_samples,
        "directionalDonorLanding": directional_review,
        "bspCollisionTriangles": collision.parts.iter().map(|part| part.index_count / 3).collect::<Vec<_>>(),
    }))
}

pub(crate) fn verify_bound_partition_collision(
    cache: &Path, map: &MapInspection, plan: &BspAssembly, inherited: &[BspAssembly], overlap: [V; 2], original_count: usize,
) -> Result<serde_json::Value> {
    let (collision, _) = maps::collision_source(cache, map)?;
    if collision.parts.len() != original_count + 1 || plan.tunnel_points.len() != 2 {
        return invalid("Compiled partition count or straight passage differs from the source");
    }
    let original = crate::bsp_clearance::RouteChecker::for_part(&collision, plan.base_bsp_index)?;
    let extension = crate::bsp_clearance::RouteChecker::for_part(&collision, original_count)?;
    let mut approach = plan.clone();
    approach.separate_native_bsps = false;
    approach.base_bsp_index = 0;
    approach.tunnel_points = vec![if original_count == 1 { plan.tunnel_points[0] } else { overlap[0] }, overlap[1]];
    let base_samples = [original.verify(&approach)?, original.verify_return(&approach)?];
    let grade_start = if original_count > 1 && overlap[0][2] == overlap[1][2] {
        retained_grade_start(plan.tunnel_points[0], plan.tunnel_points[1])
    } else { None };
    approach.tunnel_points = donor_partition_points(overlap[0], grade_start, plan.tunnel_points[1]);
    let donor_samples = [extension.verify(&approach)?, extension.verify_return(&approach)?];
    let floor_a = original.floor_profile(overlap)?;
    let floor_b = extension.floor_profile(overlap)?;
    let overlap_samples = floor_a.len();
    let max_delta = floor_a.into_iter().zip(floor_b).map(|(a, b)| (a-b).abs()).fold(0., f64::max);
    if max_delta > 0.02 { return invalid("The two compiled corridor floors are misaligned"); }
    let inherited_samples = if original_count == 1 {
        inherited.iter().map(|route| original.verify(route)).collect::<Result<Vec<_>>>()?
    } else { Vec::new() }; // Existing geometry and native switches are independently compared to the parent.
    Ok(serde_json::json!({"bspCollisionTriangles": collision.parts.iter().map(|part| part.index_count / 3).collect::<Vec<_>>(),
        "baseSamples": base_samples, "donorSamples": donor_samples, "overlapSamples": overlap_samples,
        "maxFloorDelta": max_delta, "inheritedSamples": inherited_samples}))
}

fn verify_entrance(
    mesh: &MeshData,
    faces: &[CollisionFace],
    part: usize,
    translation: V,
    yaw: f64,
    point: V,
) -> Result<()> {
    let range = mesh
        .parts
        .get(part)
        .ok_or_else(|| SparkError::Invalid("Entrance BSP is unavailable".into()))?;
    for (index, ids) in mesh.indices[range.index_start..range.index_start + range.index_count]
        .chunks_exact(3)
        .enumerate()
    {
        let face = &faces[range.index_start / 3 + index];
        if face.shader.is_none() || face.flags & 2 != 0 {
            continue;
        }
        let p: [V; 3] = std::array::from_fn(|k| transform(vertex(mesh, ids[k]), translation, yaw));
        let n = normal(p[0], p[1], p[2]);
        if n[2] < 0.65 || dot(sub(point, p[0]), n).abs() > 0.12 {
            continue;
        }
        if bary(
            point,
            &RenderTri {
                p,
                n,
                uv: [[0.; 2]; 3],
            },
        )
        .is_some_and(|b| b.iter().all(|v| *v >= -1e-6))
        {
            return Ok(());
        }
    }
    invalid("A tunnel mouth is not on visible walkable source ground. Move it onto the map terrain; sky and invisible boundary floors cannot serve as entrances")
}
#[cfg(test)]
fn anchor(mesh: &MeshData, faces: &[CollisionFace], part: usize, toward: V) -> Result<(V, usize)> {
    anchor_in_region(mesh, faces, part, toward, &|_| true)
}

fn anchor_in_region(mesh: &MeshData, faces: &[CollisionFace], part: usize, toward: V, in_region: &dyn Fn(V) -> bool) -> Result<(V, usize)> {
    let range = mesh
        .parts
        .get(part)
        .ok_or_else(|| SparkError::Invalid("BSP selection is unavailable".into()))?;
    let lateral = [-toward[1], toward[0], 0.];
    let projected = |p: V| [dot(p, toward), dot(p, lateral), p[2]];
    let mut low = [f64::INFINITY; 3];
    let mut high = [f64::NEG_INFINITY; 3];
    for id in &mesh.indices[range.index_start..range.index_start + range.index_count] {
        let point = vertex(mesh, *id);
        if !in_region(point) { continue; }
        let p = projected(point);
        for k in 0..3 {
            low[k] = low[k].min(p[k]);
            high[k] = high[k].max(p[k]);
        }
    }
    let target = [high[0] - 5., (low[1] + high[1]) / 2., low[2] + 1.];
    mesh.indices[range.index_start..range.index_start + range.index_count]
        .chunks_exact(3)
        .enumerate()
        .filter_map(|(index, ids)| {
            let face = faces.get(range.index_start / 3 + index)?;
            if face.shader.is_none() || face.flags & 2 != 0 {
                return None;
            }
            let p: [V; 3] = std::array::from_fn(|n| vertex(mesh, ids[n]));
            let area = dot(
                cross(sub(p[1], p[0]), sub(p[2], p[0])),
                cross(sub(p[1], p[0]), sub(p[2], p[0])),
            )
            .sqrt()
                / 2.;
            if normal(p[0], p[1], p[2])[2] < 0.85 || area < 0.1 {
                return None;
            }
            let center = mul(add(add(p[0], p[1]), p[2]), 1. / 3.);
            if !in_region(center) { return None; }
            let d = sub(projected(center), target);
            Some((
                center,
                range.index_start / 3 + index,
                d[0] * d[0] + d[1] * d[1] * 0.02 + d[2] * d[2] + 0.1 / area,
            ))
        })
        .min_by(|a, b| a.2.total_cmp(&b.2))
        .map(|(p, i, _)| (p, i))
        .ok_or_else(|| {
            SparkError::Invalid("No walkable source floor was found; choose a different BSP".into())
        })
}
/// A new combined document references the verified original cache, not another
/// project's edits, build receipts or Undo history. Publication remains an explicit Save.
pub fn source_project(title:&str,base:&Project,inspection:&MapInspection)->Result<Project>{
    let source=base.source.as_ref().ok_or_else(||SparkError::Invalid("Choose a preserved native source map".into()))?;
    crate::source_identity::validate(source,inspection)?;
    crate::library::validate_local_input_path(&source.preserved_path)?;
    crate::reject_links(&source.preserved_path)?;
    if maps::hash_file(&source.preserved_path)?!=source.sha256{return invalid("The original source changed; no new world was created");}
    if ![6,7,13,609].contains(&source.cache_version){return invalid("This source edition does not yet support the connected-BSP rebuild. Keep it available for inspection and asset recovery");}
    if inspection.header.scenario_type!=1 || inspection.mesh.parts.len()!=1{return invalid("Choose a multiplayer source with one base BSP for this connected-world builder");}
    let mut project=Project::new(title);
    project.source=Some(source.clone());project.scene=inspection.objects.clone();
    project.build_targets=base.build_targets.clone();project.active_build_target=base.active_build_target.clone();
    project.inherited_bsp_connections.clone_from(&base.inherited_bsp_connections);
    project.megaworld_layout.clone_from(&base.megaworld_layout);
    project.provenance=base.provenance.clone();
    project.provenance.description=format!("New connected-world source based on {} ({}). Original map and project retained.",base.title,source.sha256);
    project.validate()?;Ok(project)
}

/// Resolve only the donor already named by this saved authoring plan. The
/// projection is read-only; it is never another editable library document.
pub fn referenced_donor(owner:&Project,id:&str)->Result<Option<Project>>{
    let Some(plan)=owner.bsp_assembly.as_ref().filter(|plan|plan.donor_project_id==id) else{return Ok(None)};
    plan.validate()?;
    for path in [&plan.donor_source.original_path,&plan.donor_source.preserved_path].into_iter().chain(plan.donor_source.resource_directory.iter()) {
        crate::library::validate_local_input_path(path)?;crate::reject_links(path)?;
    }
    if maps::hash_file(&plan.donor_source.preserved_path)?!=plan.donor_source.sha256{return invalid("The saved donor source changed; reconnect the original map before planning");}
    let mut donor=Project::new(&plan.donor_title);donor.id=id.into();donor.source=Some(plan.donor_source.clone());donor.validate()?;Ok(Some(donor))
}

// A whole-level ground bitmap can contain the map's overhead artwork. It is
// valid on the original UVs, but must not become a repeating tunnel texture.
// Prefer an actual opaque structural material from the source; never invent a tag.
fn connection_shader<'a>(tags: &'a [maps::Tag], anchor: Option<u32>, map_name: &str) -> Option<&'a maps::Tag> {
    let rank = |tag: &maps::Tag| {
        if tag.class != "senv" || tag.path.to_ascii_lowercase().contains("clip")
            || tag.shader_preview.as_ref().is_some_and(|s| s.alpha_test || s.alpha_blended) { return 0; }
        let path = tag.path.replace('\\', "/").to_ascii_lowercase();
        let name = path.rsplit('/').next().unwrap_or("").replace('_', " ");
        let score = if name.contains("metal") && name.contains("plate") && name.contains("floor") { 100 }
            else if name.contains("metal") && name.contains("flat") { 90 }
            else if name.contains("metal") && (name.contains("panel") || name.contains("strip")) { 80 }
            else { 0 };
        score + if score > 0 && path.contains(&map_name.to_ascii_lowercase()) { 1 } else { 0 }
    };
    tags.iter().filter(|tag| rank(tag) > 0).max_by_key(|tag| rank(tag))
        .or_else(|| tags.iter().find(|tag| Some(tag.id) == anchor && tag.class == "senv"))
}

pub fn plan(
    base_project: &Project,
    base: &MapInspection,
    donor_project: &Project,
    donor: &MapInspection,
    index: usize,
    tags: PathBuf,
) -> Result<BspAssembly> {
    plan_in_direction(base_project, base, donor_project, donor, index, tags, 0.)
}

pub fn can_extend_partitions(project: &Project, map: &MapInspection) -> bool {
    map.header.version == 13 && map.header.scenario_type == 1 && (2..16).contains(&map.mesh.parts.len())
        && project.inherited_bsp_connections.iter().any(|route| route.separate_native_bsps)
}

/// Preserve the stock Atlas seed or an existing merged or partitioned world.
pub(crate) fn can_preserve_connector_parent(project: &Project, map: &MapInspection, plan: &BspAssembly) -> bool {
    if can_extend_partitions(project, map) { return true; }
    if !matches!(map.header.version, 609 | 13) || map.header.extended
        || map.header.scenario_type != 1 || map.mesh.parts.len() != 1
    {
        return false;
    }
    if project.inherited_bsp_connections.is_empty() {
        return map.header.version == 609 && plan.atlas_from_region_id.is_some()
            && verify_atlas_plan(project, map, plan).is_ok();
    }
    project.inherited_bsp_connections.first().is_some_and(|plan| plan.atlas_origin.is_some())
        && project.inherited_bsp_connections.iter().all(|plan| !plan.separate_native_bsps)
}

/// Seed a physical tunnel on a chosen side of the existing world.
/// Both supports come from the same native collision selection as the default.
pub fn plan_in_direction(
    base_project: &Project,
    base: &MapInspection,
    donor_project: &Project,
    donor: &MapInspection,
    index: usize,
    tags: PathBuf,
    direction_degrees: f64,
) -> Result<BspAssembly> {
    plan_from_bsp(base_project, base, donor_project, donor, 0, index, tags, direction_degrees, None)
}

pub fn plan_from_bsp(
    base_project: &Project, base: &MapInspection, donor_project: &Project, donor: &MapInspection,
    base_index: usize, index: usize, tags: PathBuf, direction_degrees: f64,
    regional_preset: Option<RegionalConnectionPreset>,
) -> Result<BspAssembly> {
    plan_from_bsp_placement(base_project, base, donor_project, donor, base_index, index, tags,
        direction_degrees, regional_preset, None, &|_| true)
}

fn atlas_transform(origin: &crate::megaworld::LayoutRegion, region: &crate::megaworld::LayoutRegion) -> (V, f64) {
    (transform(sub(region.translation, origin.translation), [0.; 3], -origin.yaw_degrees),
        (region.yaw_degrees - origin.yaw_degrees + 180.).rem_euclid(360.) - 180.)
}

/// Recover the original frame for an earlier verified single-BSP Atlas build.
pub fn legacy_atlas_origin(
    source: &Source, layout: &crate::megaworld::Layout, plan: &BspAssembly,
) -> Option<crate::megaworld::LayoutRegion> {
    if plan.separate_native_bsps { return None; }
    let from_id = format!("{}:{}", source.sha256, plan.base_bsp_index);
    let to_id = format!("{}:{}", plan.donor_source.sha256, plan.donor_bsp_index);
    let (from, to) = layout.retained_connection(&from_id, &to_id).ok()?;
    let (translation, yaw) = atlas_transform(from, to);
    (from.cache_version == source.cache_version && to.cache_version == plan.donor_source.cache_version
        && sub(translation, plan.translation).iter().all(|axis| axis.abs() <= 1e-6)
        && (yaw - plan.yaw_degrees).abs() <= 1e-6).then(|| from.clone())
}

fn atlas_base_frame<'a>(
    project: &'a Project, base: &MapInspection, from: &'a crate::megaworld::LayoutRegion,
    to: &crate::megaworld::LayoutRegion,
) -> Result<(&'a crate::megaworld::LayoutRegion, V, f64, usize)> {
    if from.cache_sha256 == base.sha256 && from.cache_version == base.header.version {
        if project.inherited_bsp_connections.first().is_some_and(|plan| plan.atlas_origin.is_some()) {
            return invalid("Choose an original region of this compiled Atlas world as the connection origin");
        }
        return Ok((from, [0.; 3], 0., from.bsp_index));
    }
    let routes = &project.inherited_bsp_connections;
    let Some(origin) = routes.first().and_then(|plan| plan.atlas_origin.as_ref()) else {
        return invalid("Open a compiled Atlas world or the original map for the selected region");
    };
    if base.mesh.parts.len() != 1 && !can_extend_partitions(project, base) {
        return invalid("This compiled world cannot add another native Atlas connection");
    }
    let matches = |plan: &BspAssembly, region: &crate::megaworld::LayoutRegion| {
        plan.atlas_origin.as_ref().is_some_and(|frame| frame.region_id == origin.region_id
            && frame.translation == origin.translation && frame.yaw_degrees == origin.yaw_degrees)
            && plan.donor_source.sha256 == region.cache_sha256
            && plan.donor_source.cache_version == region.cache_version && plan.donor_bsp_index == region.bsp_index
    };
    if origin.region_id == to.region_id || routes.iter().any(|plan|
        plan.donor_source.sha256 == to.cache_sha256 && plan.donor_bsp_index == to.bsp_index)
    {
        return invalid("The neighboring Atlas region is already built into this map");
    }
    let (translation, yaw, route_index) = if origin.region_id == from.region_id {
        ([0.; 3], 0., None)
    } else {
        let (index, route) = routes.iter().enumerate().find(|(_, plan)| matches(plan, from))
            .ok_or_else(|| SparkError::Invalid("This Atlas region is not authored in the compiled map".into()))?;
        (route.translation, route.yaw_degrees, Some(index))
    };
    let (saved_translation, saved_yaw) = atlas_transform(origin, from);
    if sub(translation, saved_translation).iter().any(|axis| axis.abs() > 1e-6)
        || (yaw - saved_yaw).abs() > 1e-6 {
        return invalid("The saved base placement differs from the compiled map. Restore its compiled Atlas position before adding a neighbor");
    }
    let slot = atlas_native_slot(routes, base.mesh.parts.len(), route_index)?;
    Ok((origin, translation, yaw, slot))
}

// The native compiler keeps the initial merged world in slot 0, then
// appends a rebuilt donor or a connector followed by the intact donor.
// Check the complete history against the actual cache before opening a slot.
fn atlas_native_slot(
    routes: &[BspAssembly], actual_slots: usize, donor_index: Option<usize>,
) -> Result<usize> {
    let mut count = 1;
    let mut selected = donor_index.is_none().then_some(0);
    for (index, plan) in routes.iter().enumerate() {
        if plan.base_bsp_index >= count || (!plan.separate_native_bsps && count != 1) {
            return invalid("The saved Atlas connection order differs from the native BSP slots");
        }
        if plan.separate_native_bsps {
            count += 1 + usize::from(plan.preserve_donor_bsp);
        }
        if donor_index == Some(index) {
            selected = Some(count - 1);
        }
    }
    if count != actual_slots {
        return invalid("The saved Atlas connections do not match the compiled BSP count");
    }
    selected.ok_or_else(|| SparkError::Invalid("The compiled Atlas region is missing".into()))
}

/// Keep Atlas-authored builds tied to their reviewed source placement and adjacency.
pub fn verify_atlas_plan(project: &Project, base: &MapInspection, plan: &BspAssembly) -> Result<()> {
    let Some(from_id) = &plan.atlas_from_region_id else { return Ok(()); };
    let layout = project.megaworld_layout.as_ref().ok_or_else(||
        SparkError::Invalid("Restore the saved Atlas for this native connection".into()))?;
    let to_id = format!("{}:{}", plan.donor_source.sha256, plan.donor_bsp_index);
    let (from, to) = if plan.rebuild_native_connector {
        layout.retained_connection(from_id, &to_id)?
    } else {
        layout.connection(from_id, &to_id)?
    };
    let (origin, base_index) = if plan.rebuild_native_connector {
        let prior = project.inherited_bsp_connections.iter().find(|prior| plan.matches_inherited_connector(prior))
            .ok_or_else(|| SparkError::Invalid("Missing inherited Atlas connector".into()))?;
        let origin = prior.atlas_origin.as_ref().filter(|_| prior.atlas_from_region_id == plan.atlas_from_region_id)
            .ok_or_else(|| SparkError::Invalid("The replacement must preserve the inherited Atlas frame".into()))?;
        (origin, prior.base_bsp_index)
    } else {
        let (origin, _, _, base_index) = atlas_base_frame(project, base, from, to)?;
        (origin, base_index)
    };
    let (translation, yaw) = atlas_transform(origin, to);
    let yaw_delta = (plan.yaw_degrees - yaw + 180.).rem_euclid(360.) - 180.;
    if plan.atlas_origin.as_ref() != Some(origin) || plan.base_bsp_index != base_index
        || to.cache_version != plan.donor_source.cache_version
        || sub(plan.translation, translation).iter().any(|axis| axis.abs() > 1e-6)
        || yaw_delta.abs() > 1e-6
    {
        return invalid("Native placement differs from the saved Atlas. Apply matching Atlas and Construction settings before building");
    }
    if to.underground && (plan.open_road || (!from.underground && to.maximum[2] + translation[2] >= plan.tunnel_points[0][2])) {
        return invalid("Keep the underground neighbor covered and use an enclosed approach");
    }
    if from.underground && plan.open_road {
        return invalid("Use an enclosed approach for the underground Atlas region");
    }
    Ok(())
}

/// Prepare an actual native connection in the original Atlas frame.
pub fn plan_from_atlas(
    base_project: &Project, base: &MapInspection, donor_project: &Project, donor: &MapInspection,
    from: &crate::megaworld::LayoutRegion, to: &crate::megaworld::LayoutRegion, tags: PathBuf,
    terrain_seam: bool,
) -> Result<BspAssembly> {
    plan_atlas_passage(base_project, base, donor_project, donor, from, to, tags, terrain_seam, None, false)
}

pub fn plan_atlas_passage(
    base_project: &Project, base: &MapInspection, donor_project: &Project, donor: &MapInspection,
    from: &crate::megaworld::LayoutRegion, to: &crate::megaworld::LayoutRegion, tags: PathBuf,
    terrain_seam: bool, passage: Option<AtlasPassage>, fit_neighbor: bool,
) -> Result<BspAssembly> {
    if terrain_seam && passage.is_some() {
        return invalid("Choose a terrain seam or a passage");
    }
    if to.cache_sha256 != donor.sha256 || to.cache_version != donor.header.version {
        return invalid("The donor must match its saved Atlas source identity");
    }
    let (origin, base_translation, base_yaw, base_index) = atlas_base_frame(base_project, base, from, to)?;
    let (translation, yaw) = atlas_transform(origin, to);
    let center = |region: &crate::megaworld::LayoutRegion| mul(add(region.minimum, region.maximum), 0.5);
    let approach = sub(transform(center(to), translation, yaw), transform(center(from), base_translation, base_yaw));
    let continuation = from.cache_sha256 != base.sha256;
    let in_region = |point: V| {
        if !continuation { return true; }
        let local = transform(sub(point, base_translation), [0.; 3], -base_yaw);
        (0..3).all(|axis| (from.minimum[axis] - 0.001..=from.maximum[axis] + 0.001).contains(&local[axis]))
    };
    let surface_heading = crate::megaworld::surface_access_for(from, to).map(|(surface, _, access)| {
        let reverse = if from.region_id == surface.region_id { 0. } else { 180. };
        (access.heading_degrees + reverse - origin.yaw_degrees + 180.).rem_euclid(360.) - 180.
    });
    if surface_heading.is_none() && approach[0].hypot(approach[1]) < 1. {
        return invalid("Move the neighboring Atlas region to leave a horizontal approach");
    }
    if terrain_seam && (from.underground || to.underground || from.sky || to.sky
        || from.bsp_index != 0 || base.mesh.parts.len() != 1) {
        return invalid("Choose two surface regions with one base BSP for a terrain seam");
    }
    let direction = surface_heading.unwrap_or_else(|| approach[1].atan2(approach[0]).to_degrees());
    // A surface and its unbuilt rooms move as one. Compiled rooms are pinned.
    if fit_neighbor && (from.underground || to.underground || from.sky || to.sky
        || from.campaign || to.campaign || yaw.abs() > 1e-7
        || base_project.megaworld_layout.iter().flat_map(|layout| &layout.regions)
            .filter(|region| region.surface_access.as_ref().is_some_and(|a| a.surface_region_id == to.region_id))
            .any(|room| room.region_id == origin.region_id || base_project.inherited_bsp_connections.iter()
                .any(|route| route.donor_source.sha256 == room.cache_sha256 && route.donor_bsp_index == room.bsp_index))) {
        return invalid("Choose an unrotated surface neighbor without compiled rooms, or keep its saved placement");
    }
    // Avoid projecting a whole diagonal across the corners of two outdoor maps.
    let direction = if fit_neighbor { (direction / 90.).round() * 90. } else { direction };
    let placement = (!fit_neighbor).then_some((translation, yaw));
    let mut plan = plan_from_bsp_placement(base_project, base, donor_project, donor, base_index,
        to.bsp_index, tags, direction, None, placement, &in_region)?;
    plan.atlas_origin = Some(origin.clone());
    plan.atlas_from_region_id = Some(from.region_id.clone());
    plan.include_donor_scenery = true;
    plan.fit_passage_floor = surface_heading.is_some() && !plan.separate_native_bsps;
    if let Some(shape) = passage {
        configure_atlas_passage(&mut plan, from, to, base, donor, shape)?;
    }
    if to.underground && !from.underground {
        let roof = to.maximum[2] + translation[2];
        if plan.fit_passage_floor {
            plan_buried_approach(base_project,base,donor,&mut plan,direction,roof,&in_region)?;
        }
        if roof >= plan.tunnel_points[0][2] {
            return invalid("Lower the underground Atlas region below the surface entrance before building");
        }
    }
    if terrain_seam {
        let source=base_project.source.as_ref().ok_or_else(|| SparkError::Invalid("Destination source is missing".into()))?;
        if fit_neighbor {
            return terrain::fit_neighbor(&source.preserved_path, base, donor, plan, direction);
        }
        return terrain::plan_placed(&source.preserved_path, base, donor, plan, direction);
    }
    plan.validate()?;
    Ok(plan)
}

#[derive(Clone, Copy, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AtlasPassage { LandBridge, Cave }

pub fn apply_atlas_passage(
    mut plan: BspAssembly, from: &crate::megaworld::LayoutRegion, to: &crate::megaworld::LayoutRegion,
    base: &MapInspection, donor: &MapInspection, shape: AtlasPassage,
) -> Result<BspAssembly> {
    configure_atlas_passage(&mut plan, from, to, base, donor, shape)?;
    plan.validate()?;
    Ok(plan)
}

fn configure_atlas_passage(
    plan: &mut BspAssembly, from: &crate::megaworld::LayoutRegion, to: &crate::megaworld::LayoutRegion,
    base: &MapInspection, donor: &MapInspection, shape: AtlasPassage,
) -> Result<()> {
    if plan.terrain_seam.is_some() || from.sky != to.sky {
        return invalid("Choose an Atlas passage within the same flight layer, separately from the terrain seam");
    }
    match shape {
        AtlasPassage::LandBridge => {
            if from.underground || to.underground || plan.fit_passage_floor {
                return invalid("Use a tunnel to connect underground regions");
            }
            if plan.separate_native_bsps {
                if !(2..=14).contains(&base.mesh.parts.len()) || plan.yaw_degrees != 0.
                    || donor.header.extended || donor.header.version != 609 || donor.mesh.parts.len() != 1
                {
                    return invalid("An intact bridge needs two free BSP slots and an unrotated single-BSP Custom Edition donor");
                }
                plan.preserve_donor_bsp = true;
            }
            plan.open_road = true;
            plan.tunnel_width = 6.;
            plan.tunnel_height = 4.;
        }
        AtlasPassage::Cave => {
            if plan.separate_native_bsps {
                if base.mesh.parts.len() > 14 || plan.yaw_degrees != 0.
                    || donor.header.extended || donor.header.version != 609 || donor.mesh.parts.len() != 1
                {
                    return invalid("An intact cave needs two free BSP slots and an unrotated single-BSP Custom Edition donor");
                }
                plan.preserve_donor_bsp = true;
                plan.tunnel_bake_fill = true;
            }
            plan.arch_segments = Some(6);
            plan.tunnel_width = 4.;
            plan.tunnel_height = 3.;
        }
    }
    Ok(())
}

/// Select the actual surface landing behind the buried entry along the Atlas
/// heading. The whole-map edge is not an entrance when the room lies below it.
fn plan_buried_approach(
    base_project:&Project,base:&MapInspection,donor:&MapInspection,plan:&mut BspAssembly,
    heading:f64,roof:f64,in_region:&dyn Fn(V)->bool,
)->Result<()>{
    let source=base_project.source.as_ref().ok_or_else(||SparkError::Invalid("Destination source is missing".into()))?;
    let (base_mesh,base_faces)=maps::collision_source(&source.preserved_path,base)?;
    let (donor_mesh,donor_faces)=maps::collision_source(&plan.donor_source.preserved_path,donor)?;
    let (y,x)=heading.to_radians().sin_cos();
    let donor_heading=transform([-x,-y,0.],[0.;3],-plan.yaw_degrees);
    let starts=donor.objects.iter().filter(|row|row.kind=="Player spawn").map(|row|row.position.map(f64::from)).collect::<Vec<_>>();
    let mouths=playable_anchor_candidates(&donor_mesh,&donor_faces,plan.donor_bsp_index,donor_heading,&starts,32.,&|_|true)?;
    let base_checker=crate::bsp_clearance::RouteChecker::for_part(&base_mesh,plan.base_bsp_index)?;
    let donor_checker=crate::bsp_clearance::RouteChecker::for_part(&donor_mesh,plan.donor_bsp_index)?;
    let lane=f64::from(plan.tunnel_width)*0.5-0.2;
    let clear=|checker:&crate::bsp_clearance::RouteChecker,point:V,axis:V|{
        [-lane,0.,lane].into_iter().all(|offset|{
            let mut step=add(point,mul(axis,offset));
            step[2]+=0.08;
            checker.verify_start(step).is_ok()
        })
    };
    for angle in [0.,-15.,15.,-30.,30.,-45.,45.] {
        let (y,x)=(heading+angle).to_radians().sin_cos();
        let toward=[x,y,0.];
        let side=[-y,x,0.];
        let local_side=transform(side,[0.;3],-plan.yaw_degrees);
        let clear_mouths=mouths.iter().map(|&(point,_)|point)
            .filter(|&point|clear(&donor_checker,point,local_side)).take(24).collect::<Vec<_>>();
        for run in [20.,24.,32.,40.,48.,56.,64.,72.,84.] {
            for &mouth in &clear_mouths {
                let end=transform(mouth,plan.translation,plan.yaw_degrees);
                let sample=sub(end,mul(toward,run));
                let Ok((start,face))=terrain::source_floor(&base_mesh,&base_faces,plan.base_bsp_index,sample,0.65) else{continue;};
                if !in_region(start)||start[2]<=roof||(start[2]-end[2]).abs()>0.30*run
                    || !clear(&base_checker,start,side) {continue;}
                if let Some(shader)=connection_shader(&base.tags,base_faces[face].shader,&base.header.name) {
                    plan.tunnel_shader_path=shader.path.clone();
                }
                plan.tunnel_points=vec![start,end];
                return plan.validate();
            }
        }
    }
    invalid("No clear surface approach fits the saved underground heading and depth. Rotate the entrance or move it nearer a walkable surface landing.")
}

fn plan_from_bsp_placement(
    base_project: &Project, base: &MapInspection, donor_project: &Project, donor: &MapInspection,
    base_index: usize, index: usize, tags: PathBuf, direction_degrees: f64,
    regional_preset: Option<RegionalConnectionPreset>, placement: Option<(V, f64)>,
    in_base_region: &dyn Fn(V) -> bool,
) -> Result<BspAssembly> {
    if !direction_degrees.is_finite() || direction_degrees.abs() > 360. {
        return invalid("Tunnel direction must be a finite angle within 360 degrees");
    }
    let (y, x) = direction_degrees.to_radians().sin_cos();
    let toward = [x, y, 0.];
    let crosswise = [-y, x, 0.];
    if index >= donor.mesh.parts.len() {return invalid("Choose an existing donor BSP section");}
    let retaining = can_extend_partitions(base_project, base);
    if base_index >= base.mesh.parts.len() || (base.mesh.parts.len() != 1 && !retaining) || base_project.id == donor_project.id {
        return invalid("Choose a different donor and an existing destination BSP");
    }
    if retaining && (donor.header.version != 609 || donor.mesh.parts.len() != 1) {
        return invalid("A retained MCC13 assembly requires a single-BSP Custom Edition donor");
    }
    let base_source = base_project.source.as_ref()
        .ok_or_else(|| SparkError::Invalid("Destination source missing".into()))?;
    let (base_mesh, faces) = maps::collision_source(&base_source.preserved_path, base)?;
    let donor_source = donor_project
        .source
        .clone()
        .ok_or_else(|| SparkError::Invalid("Donor is not a preserved map".into()))?;
    let (donor_mesh, donor_faces) = maps::collision_source(&donor_source.preserved_path, donor)?;
    let starts = |i: &MapInspection| {
        i.objects
            .iter()
            .filter(|o| o.kind == "Player spawn")
            .map(|o| o.position.map(f64::from))
            .collect::<Vec<_>>()
    };
    let radius = if regional_preset.is_some() { 96. } else { 32. };
    let base_anchors=playable_anchor_candidates(&base_mesh,&faces,base_index,toward,&starts(base),radius,in_base_region)?;
    let yaw = placement.map_or(0., |(_, yaw)| yaw);
    let donor_direction = transform(mul(toward, -1.), [0.; 3], -yaw);
    let donor_anchors=playable_anchor_candidates(&donor_mesh,&donor_faces,index,donor_direction,&starts(donor),radius,&|_| true)?;
    let (start,face)=base_anchors[0];
    let (end,_)=donor_anchors[0];
    let donor_part = &donor_mesh.parts[index];
    let donor_min = donor_mesh.indices
        [donor_part.index_start..donor_part.index_start + donor_part.index_count]
        .iter()
        .map(|i| dot(vertex(&donor_mesh, *i), toward))
        .fold(f64::INFINITY, f64::min);
    let base_max = projected_bounds(&base_mesh, base_index, [0.; 3], 0., toward)?[1];
    // Leave the native eight-unit switch buffer plus headroom for f32
    // readback. The terrain fitter replaces this with its own seam strip.
    let place = |start: V, end: V| add(
        mul(toward, base_max + 8.25 - donor_min),
        add(mul(crosswise, dot(sub(start, end), crosswise)), [0., 0., start[2] - end[2]]),
    );
    let translation = placement.map_or_else(|| place(start,end), |(translation, _)| translation);
    let shader = connection_shader(&base.tags, faces[face].shader, &base.header.name)
        .ok_or_else(|| {
            SparkError::Invalid("Choose a real environment shader for the tunnel".into())
        })?;
    let mut plan = BspAssembly {
        schema_version: 1,
        atlas_origin: None,
        atlas_from_region_id: None,
        donor_project_id: donor_project.id.clone(),
        donor_title: donor_project.title.clone(),
        donor_source,
        donor_tags_directory: tags,
        donor_bsp_index: index,
        base_bsp_index: base_index,
        separate_native_bsps: retaining,
        preserve_donor_bsp: false,
        rebuild_native_connector: false,
        tunnel_bake_fill: false,
        directional_donor_landing: false,
        fit_passage_floor: false,
        include_donor_scenery: false,
        translation,
        yaw_degrees: yaw,
        tunnel_points: vec![start, transform(end, translation, yaw)],
        tunnel_width: 2.,
        tunnel_height: 1.6,
        tunnel_shader_path: shader.path.clone(),
        open_road: false,
        infantry_tunnel: None,
        high_ground: None,
        terrain_seam: None,
        sections:vec![],arch_segments:None,
        visibility_zones: vec![],
        native_seals: vec![],
        restore_donor_sky_portals: false,
        outdoor_sky_split: None,
    };
    if let Some(preset) = regional_preset {
        if !retaining || base.mesh.parts.len() > 14 {
            return invalid("Regional presets need a retained MCC13 world with two available BSP slots");
        }
        let mut review = plan.clone();
        review.separate_native_bsps = false;
        review.base_bsp_index = 0;
        review.open_road = matches!(preset,RegionalConnectionPreset::SurfaceLandBridge);
        if !matches!(preset,RegionalConnectionPreset::UndergroundInfantryTunnel) {
            review.tunnel_width = 6.;
            review.tunnel_height = 4.;
        }
        let base_vehicles = crate::bsp_vehicles::edited_base_vehicles(base_project, base)?;
        let donor_vehicles = maps::scenario_vehicles(&plan.donor_source.preserved_path, donor)?;
        let donor_pickups=maps::scenario_netgame_pickups(&plan.donor_source.preserved_path,donor)?;
        let mut pick = |mesh:&MeshData, part, candidates:Vec<(V,usize)>, label, donor_side:bool| {
            let checker=crate::bsp_clearance::RouteChecker::for_part(mesh,part)?;
            let (vehicles, outward) = if donor_side { (&donor_vehicles, toward) } else { (&base_vehicles, mul(toward, -1.)) };
            for candidate in candidates.into_iter().take(32) {
                let bound = intact_span_before_vehicles(candidate.0, outward, review.tunnel_width, review.tunnel_height,
                    vehicles.iter().filter(|row| row.tag.is_some()).map(|row| row.position.map(f64::from)));
                if let Ok((overlap,_,_))=choose_intact_landing_bounded(&checker, &mut review, candidate.0, [0.; 3], toward, bound) {
                    let donor_cap=[
                        sub(overlap[0],mul(toward,1.)),
                        add(overlap[1],mul(toward,CONNECTOR_END_CAP)),
                    ];
                    if donor_side && donor_pickups.iter().any(|row|intact_connector_contains_placement(
                        &donor_cap,toward,f64::from(review.tunnel_width),f64::from(review.tunnel_height),row.position.map(f64::from),
                    )) { continue; }
                    return Ok((candidate,overlap));
                }
            }
            invalid(format!("No unobstructed level {label} landing fits this direction and passage width. Try another heading or pick both floors with the regular tunnel planner."))
        };
        let ((start,face),base_overlap)=pick(&base_mesh,base_index,base_anchors,"surface-side",false)?;
        let ((end,_),donor_overlap)=pick(&donor_mesh,index,donor_anchors,"donor-side",true)?;
        plan.translation=place(start,end);
        plan.tunnel_points=vec![start,add(end,plan.translation)];
        if let Some(shader)=connection_shader(&base.tags,faces[face].shader,&base.header.name) {
            plan.tunnel_shader_path=shader.path.clone();
        }
        let count=base.mesh.parts.len();
        let draft=apply_regional_connection_preset(plan,count,donor,preset)?;
        // Existing regions may occupy the projected route. Keep the reviewed
        // local landing points and search farther in the requested direction.
        let mut first_problem=None;
        for advance in [0., 4., 8., 16., 32., 48., 55.75, 63.75, 71.75, 87.75, 103.75, 119.75, 151.75, 183.75] {
            let mut placed=draft.clone();
            placed.translation=add(placed.translation,mul(toward,advance));
            placed.tunnel_points[1]=add(end,placed.translation);
            let overlaps=[base_overlap,donor_overlap.map(|point|add(point,placed.translation))];
            let checked=(|| {
                placed.validate()?;
                let points=intact_floor_points(overlaps,toward,placed.open_road,None)?;
                verify_intact_connector_vehicles(&points, toward, &placed, &base_vehicles, &donor_vehicles)?;
                for point in &points {validate_native_bsp_point(*point)?;}
                if donor_pickups.iter().any(|row|intact_connector_contains_placement(
                    &points,toward,f64::from(placed.tunnel_width),f64::from(placed.tunnel_height),
                    add(row.position.map(f64::from),placed.translation),
                )) {
                    return invalid("The planned passage overlaps a native donor pickup. Choose another heading or move the landing clear of the original item.");
                }
                if !intact_common_separation(&base.mesh,0..count,&donor.mesh,index,placed.translation,toward)? {
                    verify_intact_neighborhood((&base_source.preserved_path, base, &base_mesh),(&donor.mesh,&donor_mesh),
                        index,placed.translation,0..count,&placed,&points)?;
                }
                Ok(())
            })();
            match checked {
                Ok(())=>return Ok(placed),
                Err(error)=>{first_problem.get_or_insert(error);}
            }
        }
        return Err(first_problem.unwrap());
    }
    // Atlas fitting replaces these preliminary mouth points before validation.
    if placement.is_none() { plan.validate()?; }
    Ok(plan)
}
#[derive(Clone, Copy, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RegionalConnectionPreset {
    SurfaceLandBridge,
    UndergroundTunnel,
    UndergroundInfantryTunnel,
}

/// Fit a new connection using the existing intact-donor plan and native BSP slots.
fn apply_regional_connection_preset(
    mut plan: BspAssembly,
    base_bsp_count: usize,
    donor: &MapInspection,
    preset: RegionalConnectionPreset,
) -> Result<BspAssembly> {
    if !plan.separate_native_bsps || !(2..=14).contains(&base_bsp_count) || plan.yaw_degrees != 0.
        || donor.header.extended || donor.header.version != 609 || donor.header.scenario_type != 1
        || donor.sha256 != plan.donor_source.sha256 || donor.mesh.parts.len() != 1
    {
        return invalid("A surface bridge or underground tunnel needs a retained MCC13 world with two free BSP slots and an original single-BSP CE multiplayer donor");
    }
    plan.validate()?;
    plan.preserve_donor_bsp = true;
    plan.open_road = matches!(preset, RegionalConnectionPreset::SurfaceLandBridge);
    plan.tunnel_bake_fill = !plan.open_road;
    if matches!(preset, RegionalConnectionPreset::UndergroundInfantryTunnel) {
        plan.tunnel_width = 2.;
        plan.tunnel_height = 1.6;
    } else {
        plan.tunnel_width = plan.tunnel_width.max(6.);
        plan.tunnel_height = plan.tunnel_height.max(4.);
    }
    if !plan.open_road {
        let [start, end] = [plan.tunnel_points[0], plan.tunnel_points[1]];
        let roof = projected_bounds(&donor.mesh, plan.donor_bsp_index, plan.translation, 0., [0., 0., 1.])?;
        // Reserve terrain above the donor's entire native collision hull and enough
        // approach distance for the landing caps and a moderate vehicle grade.
        let lower_by = (roof[1] - (start[2] - 8.)).max(0.);
        let gap = sub(end, start);
        let run = gap[0].hypot(gap[1]);
        let grade_run = (end[2] - lower_by - start[2]).abs() / 0.25 + 24.;
        let additional_run = (grade_run - run).max(0.);
        let shift = [gap[0] / run * additional_run, gap[1] / run * additional_run, -lower_by];
        plan.translation = add(plan.translation, shift);
        plan.tunnel_points[1] = add(end, shift);
        let donor_z = roof.map(|z| z - lower_by);
        for z in donor_z {
            validate_native_bsp_point([plan.tunnel_points[1][0], plan.tunnel_points[1][1], z])?;
        }
    }
    plan.validate()?;
    Ok(plan)
}

/// A new adjacent terrain proposal; saved corridor plans are not rewritten.
pub fn plan_terrain(base_project:&Project,base:&MapInspection,donor_project:&Project,donor:&MapInspection,index:usize,tags:PathBuf)->Result<BspAssembly>{
    terrain::plan(&base_project.source.as_ref().ok_or_else(||SparkError::Invalid("Destination source is missing".into()))?.preserved_path,base,donor,plan(base_project,base,donor_project,donor,index,tags)?)
}
pub fn verify_route(mesh: &MeshData, assembly: &BspAssembly) -> Result<usize> {
    crate::bsp_clearance::verify_route(mesh, assembly)
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompiledRouteReport {
    pub cache_sha256: String,
    pub collision_triangles: usize,
    pub walk_samples: Vec<usize>,
    pub route_clearance: Vec<Vec<RouteClearance>>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompiledWalkthroughStart {
    pub id: String,
    pub position: [f32; 3],
    pub floor_height: Option<f64>,
    pub issue: Option<String>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompiledWalkthroughReport {
    pub cache_sha256: String,
    pub collision_triangles: usize,
    pub forward_samples: usize,
    pub return_samples: usize,
    pub starts: Vec<CompiledWalkthroughStart>,
    pub player_traversal_verified: bool,
}
#[path = "bsp_rehearsal.rs"]
pub mod rehearsal;

/// Reuse the exact compiled collision checker in both directions and for the
/// scenario's starts. It deliberately grants no native physics/portal/scenery
/// or player acceptance, even when every geometric sample is clear.
pub fn verify_compiled_walkthrough(path: &Path, route: &BspAssembly) -> Result<CompiledWalkthroughReport> {
    route.validate()?;
    let inspection = maps::inspect_map(path, path.parent())?;
    let (collision, _) = maps::collision_source(path, &inspection)?;
    let checker = crate::bsp_clearance::RouteChecker::new(&collision)?;
    let forward_samples = checker.verify(route)?;
    let return_samples = checker.verify_return(route)?;
    let points = inspection.objects.iter().filter(|o| o.kind == "Player spawn").collect::<Vec<_>>();
    if points.is_empty() || points.len() > 4096 {
        return invalid("Walkthrough requires 1-4096 actual native player starts");
    }
    let starts = points.into_iter().map(|p| {
        let result = checker.verify_start(p.position.map(f64::from));
        CompiledWalkthroughStart { id: p.id.clone(), position: p.position,
            floor_height: result.as_ref().ok().copied(), issue: result.err().map(|e| e.to_string()) }
    }).collect();
    Ok(CompiledWalkthroughReport { cache_sha256: inspection.sha256,
        collision_triangles: collision.indices.len()/3, forward_samples, return_samples, starts,
        player_traversal_verified: false })
}

/// Inspect same-coordinate landings across the retained native BSP slots.
pub fn review_compiled_switch_floors(path: &Path) -> Result<serde_json::Value> {
    let map = maps::inspect_map(path, path.parent())?;
    let native = maps::scenario_bsp_transitions(path, &map)?;
    let (collision, _) = maps::collision_source(path, &map)?;
    let checkers = (0..native.bsp_count)
        .map(|slot| crate::bsp_clearance::RouteChecker::for_part(&collision, slot))
        .collect::<Result<Vec<_>>>()?;
    let mut landings = Vec::new();
    for transition in native.transitions {
        if transition.arrival_marker.is_some() {
            continue;
        }
        let name = &transition.trigger_name;
        let result = transition.geometry.as_ref()
            .ok_or_else(|| SparkError::Invalid(format!("Switch {name} has no valid geometry")))
            .and_then(|shape| crate::bsp_clearance::review_native_switch_floor(
                name, shape, &checkers[transition.source_bsp], &checkers[transition.destination_bsp],
            ));
        landings.push(match result {
            Ok(sample) => serde_json::json!(sample),
            Err(error) => serde_json::json!({"switch": name, "issue": error.to_string()}),
        });
    }
    Ok(serde_json::json!({"cacheSha256": map.sha256, "landings": landings}))
}

/// Find a small trigger move on shared collision, preferring the full original width.
pub fn suggest_compiled_switch_floor(path: &Path, name: &str) -> Result<serde_json::Value> {
    let map = maps::inspect_map(path, path.parent())?;
    let native = maps::scenario_bsp_transitions(path, &map)?;
    let mut matches = native.transitions.iter().filter(|row| row.trigger_name == name);
    let transition = matches.next().filter(|row| row.arrival_marker.is_none() && matches.next().is_none())
        .ok_or_else(|| SparkError::Invalid(format!("Expected one same-coordinate switch named {name}")))?;
    let shape = transition.geometry.as_ref().filter(|shape| shape.valid() && shape.up == [0., 0., 1.])
        .ok_or_else(|| SparkError::Invalid(format!("Switch {name} needs a horizontal native volume")))?;
    let (collision, _) = maps::collision_source(path, &map)?;
    let from = crate::bsp_clearance::RouteChecker::for_part(&collision, transition.source_bsp)?;
    let to = crate::bsp_clearance::RouteChecker::for_part(&collision, transition.destination_bsp)?;
    let mut offsets: Vec<_> = (-30i32..=30).flat_map(|x| (-18i32..=18).map(move |y| (x, y)))
        .filter(|(x, y)| x*x + y*y <= 30*30)
        .collect();
    offsets.sort_by_key(|(x, y)| x*x + y*y);
    let footprints = [shape.dimensions[0], 0.75, 0.65].into_iter().flat_map(|length| {
        [shape.dimensions[1], 1.8, 1.6, 1.4].map(|width| (length, width))
    });
    for (length, width) in footprints {
        if length > shape.dimensions[0] || width > shape.dimensions[1] { continue; }
        for &(x, y) in &offsets {
            let forward = x as f32 * 0.05;
            let lateral = y as f32 * 0.05;
            let mut draft = shape.clone();
            draft.dimensions[0] = length;
            draft.dimensions[1] = width;
            draft.corner[0] += forward * shape.forward[0] - lateral * shape.forward[1];
            draft.corner[1] += forward * shape.forward[1] + lateral * shape.forward[0];
            if native.transitions.iter().any(|other| {
                other.source_bsp == transition.destination_bsp
                    && other.arrival_marker.is_none()
                    && other.geometry.as_ref().is_some_and(|peer| draft.intersects(peer))
            }) { continue; }
            let Ok(floor) = crate::bsp_clearance::review_native_switch_floor(name, &draft, &from, &to) else {
                continue;
            };
            if floor.require_native_contact().is_ok() {
                return Ok(serde_json::json!({"cacheSha256":map.sha256, "previous":shape, "suggestion":draft, "floor":floor}));
            }
        }
    }
    invalid(format!("Switch {name} has no nearby shared landing at least 1.4 units wide"))
}

pub const MAX_COMPILED_CONNECTIONS: usize = 64;

/// Recheck earlier connections after extending a world. Routes must use the
/// compiled world's coordinates; BSP checks do not include scenery or physics.
pub fn verify_compiled_routes(path: &Path, routes: &[BspAssembly]) -> Result<CompiledRouteReport> {
    if routes.is_empty() || routes.len() > MAX_COMPILED_CONNECTIONS {
        return invalid(format!("Choose 1–{MAX_COMPILED_CONNECTIONS} connections to check in the compiled cache"));
    }
    for route in routes { route.validate()?; }
    let inspection = maps::inspect_map(path, path.parent())?;
    let (collision, _) = maps::collision_source(path, &inspection)?;
    let checker = crate::bsp_clearance::RouteChecker::new(&collision)?;
    let mut walk_samples = Vec::with_capacity(routes.len());
    let mut route_clearance = Vec::with_capacity(routes.len());
    for (index, route) in routes.iter().enumerate() {
        let details = checker.verify_details(route).map_err(|error| {
            SparkError::Invalid(format!("Connection {} ({}): {error}", index + 1, route.donor_title))
        })?;
        if route.fit_passage_floor || route.terrain_seam.as_ref().is_some_and(|seam|seam.bearing_degrees.is_some()) {
            checker.verify_return(route).map_err(|error| SparkError::Invalid(format!(
                "Return through connection {} ({}): {error}",index+1,route.donor_title,
            )))?;
        }
        walk_samples.push(details.iter().map(|detail| detail.walk_samples).sum());
        route_clearance.push(details);
    }
    Ok(CompiledRouteReport {
        cache_sha256: inspection.sha256,
        collision_triangles: collision.indices.len() / 3,
        walk_samples,
        route_clearance,
    })
}
#[cfg(test)]
fn playable_anchor(
    mesh: &MeshData,
    faces: &[CollisionFace],
    part: usize,
    toward: V,
    starts: &[V],
) -> Result<(V, usize)> {
    Ok(playable_anchor_candidates(mesh,faces,part,toward,starts,32.,&|_| true)?.into_iter().next().unwrap())
}

fn playable_anchor_candidates(
    mesh:&MeshData, faces:&[CollisionFace], part:usize, toward:V, starts:&[V], radius:f64,
    in_region: &dyn Fn(V) -> bool,
) -> Result<Vec<(V,usize)>> {
    let fallback = anchor_in_region(mesh, faces, part, toward, in_region)?;
    let range = &mesh.parts[part];
    let mut candidates = vec![];
    for start in starts {
        let mut floor: Option<(V, usize)> = None;
        for (index, ids) in mesh.indices[range.index_start..range.index_start + range.index_count]
            .chunks_exact(3)
            .enumerate()
        {
            let face = &faces[range.index_start / 3 + index];
            if face.shader.is_none() || face.flags & 2 != 0 {
                continue;
            }
            let p: [V; 3] = std::array::from_fn(|k| vertex(mesh, ids[k]));
            let n = normal(p[0], p[1], p[2]);
            if n[2] < 0.65 {
                continue;
            }
            let z = p[0][2] - (n[0] * (start[0] - p[0][0]) + n[1] * (start[1] - p[0][1])) / n[2];
            if z > start[2] + 0.12 || z < start[2] - 1.5 {
                continue;
            }
            let point = [start[0], start[1], z];
            if !in_region(point) || !bary(
                point,
                &RenderTri {
                    p,
                    n,
                    uv: [[0.; 2]; 3],
                },
            )
            .is_some_and(|v| v.iter().all(|x| *x >= -1e-6))
            {
                continue;
            }
            if floor.as_ref().is_none_or(|(old, _)| z > old[2]) {
                floor = Some((point, range.index_start / 3 + index));
            }
        }
        if let Some((point, face)) = floor {
            let delta = sub(point, fallback.0);
            // Bound the search in the map plane. A nearby playable floor can
            // sit far above a closed BSP's bottom. Rank admitted floors in
            // three dimensions to favor the nearest supported elevation.
            if delta[0].hypot(delta[1]) <= radius {
                candidates.push((point, face, dot(delta, delta)));
            }
        }
    }
    candidates.sort_by(|a,b|a.2.total_cmp(&b.2));
    Ok(candidates.into_iter().map(|(p,f,_)|(p,f)).chain([fallback]).collect())
}
// Simplification can leave two sides of a sub-float miter fin distinct in
// f64 but coincident in the exported f32 mesh. Rebuild that rounded closed
// volume, keeping material IDs, rather than deleting individual faces/edges.
fn collision_precision_cleanup(mut output: MeshGL64) -> Result<MeshGL64> {
    let problem = |mesh:&MeshGL64| {
        let mut faces=std::collections::BTreeSet::new();
        mesh.tri_verts.chunks_exact(3).enumerate().any(|(face,t)| {
            let p:[V;3]=std::array::from_fn(|k|std::array::from_fn(|j|f64::from(mesh.vert_properties[t[k] as usize*3+j] as f32)));
            let p = p.map(native_export_point);
            let n = triangle_area_normal(p);
            let mut key = p.map(|v| v.map(|axis| if axis == 0. { 0 } else { axis.to_bits() }));
            key.sort_unstable();
            dot(n,n)==0. || !faces.insert((mesh.face_id[face],key))
        })
    };
    for _ in 0..3 {
        crate::bsp_triangulate::improve_at_native_precision(&mut output);
        if !problem(&output) { return Ok(output); }
        for vertex in output.vert_properties.chunks_exact_mut(3) {
            vertex.copy_from_slice(&native_export_point([vertex[0], vertex[1], vertex[2]]));
        }
        output.merge();
        let body=checked(Manifold::from_mesh_gl64_robust(&output),"Rounded collision import")?;
        let body=checked(body.rebuild_solid(manifold_rust::types::WindingRule::Positive),"Rounded collision regularization")?;
        output=body.get_mesh_gl64(-1);
        if output.num_prop!=3 || output.face_id.len()!=output.num_tri() || output.num_tri()>MAX_OUTPUT_TRIANGLES { return invalid("Rounded collision lost native material identities or exceeded the BSP budget"); }
    }
    if problem(&output) { return invalid("Collision still has collapsed or coincident native faces after bounded precision repair; adjust the source connection"); }
    Ok(output)
}
#[derive(Clone, Copy)]
enum CollisionTopology {
    Simplify,
    PreserveRoadCreases,
}

fn collision_layer(
    render: &MeshGL64,
    materials: &mut Vec<AssemblyMaterial>,
) -> Result<(MeshData, Vec<usize>)> {
    collision_layer_with_topology(render, materials, CollisionTopology::Simplify)
}

fn collision_layer_with_topology(
    render: &MeshGL64,
    materials: &mut Vec<AssemblyMaterial>,
    topology: CollisionTopology,
) -> Result<(MeshData, Vec<usize>)> {
    let output = condition_collision_layer(render, materials, topology)?;
    collision_output(&output, materials)
}

fn condition_collision_layer(
    render: &MeshGL64,
    materials: &[AssemblyMaterial],
    topology: CollisionTopology,
) -> Result<MeshGL64> {
    // UV discontinuities must not force nearly-zero collision triangles. Keep
    // the real shader/flag boundaries, simplify an independent collision layer,
    // and retain the original UV geometry separately for rendering.
    let mut canonical = BTreeMap::new();
    let keys: Vec<usize> = materials
        .iter()
        .enumerate()
        .map(|(i, m)| {
            *canonical
                .entry((
                    m.source,
                    m.shader_path.clone(),
                    m.shader_class.clone(),
                    m.flags,
                ))
                .or_insert(i)
        })
        .collect();
    let mut input = MeshGL64 {
        num_prop: 3,
        ..Default::default()
    };
    for (face, ids) in render.tri_verts.chunks_exact(3).enumerate() {
        let slot = *keys.get(render.face_id[face] as usize).ok_or_else(|| {
            SparkError::Invalid("Collision source material identity is invalid".into())
        })?;
        let first = input.num_vert() as u64;
        for id in ids {
            input
                .vert_properties
                // Match MeshData/JMS precision before topology cleanup. Casting
                // after Manifold silently collapses distinct boundary vertices,
                // leaving zero-area sky faces and opposing collision surfaces.
                .extend(render.vert_properties[*id as usize * 5..*id as usize * 5 + 3]
                    .iter().map(|&coordinate| f64::from(coordinate as f32)));
        }
        input.tri_verts.extend([first, first + 1, first + 2]);
        input.face_id.push(slot as u64);
    }
    input.merge();
    let body = checked(
        Manifold::from_mesh_gl64_robust(&input),
        "Collision layer import",
    )?;
    // The road grid has already been thinned against dense stock samples.
    // Simplifying it again can replace shallow creases with long triangle fans.
    // Keep its reviewed surface and still run native precision repair below.
    let body = match topology {
        CollisionTopology::Simplify => checked(
            body.set_tolerance(0.001).simplify(0.001),
            "Collision precision cleanup",
        )?,
        CollisionTopology::PreserveRoadCreases => body,
    };
    let output = body.get_mesh_gl64(-1);
    if output.num_prop != 3 || output.face_id.len() != output.num_tri() {
        return invalid("Collision layer lost its material identity");
    }
    collision_precision_cleanup(output)
}

enum CollisionFacing {
    PlayableInterior,
    SolidExterior,
}

fn collision_output(output: &MeshGL64, materials: &mut Vec<AssemblyMaterial>) -> Result<(MeshData, Vec<usize>)> {
    collision_output_with_facing(output, materials, CollisionFacing::PlayableInterior)
}

fn collision_output_with_facing(
    output: &MeshGL64,
    materials: &mut Vec<AssemblyMaterial>,
    facing: CollisionFacing,
) -> Result<(MeshData, Vec<usize>)> {
    let coordinates = output.num_prop as usize;
    let source = materials.clone();
    let mut mesh = MeshData {
        label: "Connected collision and render source".into(),
        source: "spark-bsp-assembly".into(),
        ..Default::default()
    };
    let mut slots = vec![];
    let mut copies = BTreeMap::new();
    for (face, ids) in output.tri_verts.chunks_exact(3).enumerate() {
        let key = output.face_id[face] as usize;
        if key >= source.len() {
            return invalid("Collision simplification crossed a source material boundary");
        }
        let slot = if source[key].collision_only || source[key].shader_path.is_none() {
            key
        } else {
            *copies.entry(key).or_insert_with(|| {
                let mut material = source[key].clone();
                material.name = format!("p{}", material.name);
                material.collision_only = true;
                let slot = materials.len();
                materials.push(material);
                slot
            })
        };
        // Manifold winds solids outward. A playable BSP shell instead faces into its playable space.
        let order = match facing {
            CollisionFacing::PlayableInterior => [ids[0], ids[2], ids[1]],
            CollisionFacing::SolidExterior => [ids[0], ids[1], ids[2]],
        };
        let points: [V; 3] = std::array::from_fn(|n| {
            std::array::from_fn(|k| output.vert_properties[order[n] as usize * coordinates + k])
        });
        let n = normal(points[0], points[1], points[2]);
        let first = mesh.positions.len() / 3;
        for point in points {
            mesh.positions.extend(point.map(|v| v as f32));
            mesh.normals.extend(n.map(|v| v as f32));
            mesh.uvs.extend([0., 0.]);
        }
        mesh.indices
            .extend([first as u32, first as u32 + 1, first as u32 + 2]);
        slots.push(slot);
    }
    Ok((mesh, slots))
}
/// Emit a graded deck as a separate solid so a retained BSP and its baked
/// lighting can still be used. Model collision faces outward into the playable space.
pub fn export_graded_deck(
    cache: &Path, base: &MapInspection, slot: usize, origin: V, deck: &[V],
    width: f64, thickness: f64, material: &str, cancel: &AtomicBool,
) -> Result<String> {
    if !(2..=16).contains(&deck.len()) || !(3.5..=8.).contains(&width)
        || !(0.08..=0.6).contains(&thickness) || material.is_empty()
        || !material.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        return invalid("A graded deck needs reviewed sections, width, depth and a native material name");
    }
    for point in deck { validate_native_bsp_point(*point)?; }
    validate_native_bsp_point(origin)?;
    let forward = horizontal_direction(&[deck[0], *deck.last().unwrap()]);
    let lateral = [-forward[1], forward[0], 0.];
    for pair in deck.windows(2) {
        let run = horizontal_run(pair[0], pair[1]);
        let advance = sub(pair[1], pair[0]);
        if run < 0.5 || dot(advance, forward) < 0.5 || dot(advance, lateral).abs() > 0.0001
            || advance[2].abs() > run * 0.25
        {
            return invalid("The deck needs straight, ordered sections and at most 25% grade");
        }
    }
    let (stock, _) = maps::collision_source(cache, base)?;
    let drive_side = mul(lateral, width / 2. - 0.35);
    for ends in deck.windows(2) {
        let [a, b] = [ends[0], ends[1]].map(|point| add(point, [0., 0., 0.08]));
        if let Some(hit) = retained_surface_overlap(&stock, slot, &passage_corners(a, b, drive_side, drive_side, 1.65))? {
            return invalid(format!("Stock geometry enters the deck driving lane at {hit:?}"));
        }
    }
    let support = crate::bsp_clearance::RouteChecker::for_part(&stock, slot)?;
    for end in [deck[0], *deck.last().unwrap()] {
        for across in [-0.8, 0., 0.8] {
            let sample = add(add(end, mul(drive_side, across)), [0., 0., 0.1]).map(|v| v as f32);
            let supported = support.native_ground_z(sample, 0.6)
                .is_some_and(|ground| (-0.08..=0.11).contains(&(end[2] - f64::from(ground))));
            if !supported { return invalid(format!("The deck landing needs a continuous stock floor at {sample:?}")); }
        }
    }
    export_jms(&graded_deck_geometry(origin, deck, width, thickness, material, cancel)?)
}

fn graded_deck_geometry(
    origin: V,
    deck: &[V],
    width: f64,
    thickness: f64,
    material: &str,
    cancel: &AtomicBool,
) -> Result<AssemblyGeometry> {
    let forward = horizontal_direction(&[deck[0], *deck.last().unwrap()]);
    let lateral = [-forward[1], forward[0], 0.];
    let bottom = deck.iter().map(|&point| sub(sub(point, origin), [0., 0., thickness])).collect::<Vec<_>>();
    let solid = intact_connector_solid(&bottom, mul(lateral, width / 2.), thickness, None, cancel)?;
    let mut material = vec![AssemblyMaterial {
        name: material.into(), source: 0, shader_path: None, shader_class: None, flags: 0, collision_only: false,
    }];
    let output = condition_collision_layer(&solid.get_mesh_gl64(-1), &material, CollisionTopology::Simplify)?;
    let (mut mesh, triangle_materials) =
        collision_output_with_facing(&output, &mut material, CollisionFacing::SolidExterior)?;
    let volume_times_six: f64 = mesh.indices.chunks_exact(3).map(|indices| {
        let [a, b, c] = std::array::from_fn(|i| vertex(&mesh, indices[i]));
        dot(a, cross(b, c))
    }).sum();
    if !volume_times_six.is_finite() || volume_times_six <= 0. {
        return invalid(format!("Deck collision must enclose an outward-facing solid near {origin:?}"));
    }
    for ((position, direction), uv) in mesh.positions.chunks_exact(3).zip(mesh.normals.chunks_exact(3)).zip(mesh.uvs.chunks_exact_mut(2)) {
        let point = std::array::from_fn(|axis| f64::from(position[axis]));
        let normal = std::array::from_fn(|axis| f64::from(direction[axis]));
        uv.copy_from_slice(&planar_uv(point, normal).map(|value| value as f32));
    }
    let report = AssemblyReport {
        input_triangles: 0, output_triangles: triangle_materials.len(), connector_triangles: triangle_materials.len(),
        generated_uv_faces: triangle_materials.len(), walk_samples: 0, portal_count: 0, route_clearance: Vec::new(),
        donor_scenery: 0, warnings: Vec::new(),
    };
    Ok(AssemblyGeometry { mesh, triangle_materials, materials: material, exact_sky_portals: Vec::new(), report })
}

pub fn export_jms(geometry: &AssemblyGeometry) -> Result<String> {
    let mut out = String::from("8200\n0\n1\nframe\n-1\n-1\n0\t0\t0\t1\n0\t0\t0\n");
    writeln!(out, "{}", geometry.materials.len()).unwrap();
    for m in &geometry.materials {
        let flags = if m.shader_path.is_none() {
            String::new()
        } else {
            format!(
                "{}{}{}{}",
                if m.flags & 1 != 0 { "%" } else { "" },
                if m.collision_only { "@" } else { "!" },
                if m.flags & 4 != 0 { "^" } else { "" },
                if m.flags & 8 != 0 { "-" } else { "" }
            )
        };
        writeln!(out, "{}{}\n<none>", m.name, flags).unwrap();
    }
    let mesh = &geometry.mesh;
    writeln!(out, "0\n1\n__unnamed\n{}", mesh.positions.len() / 3).unwrap();
    for v in 0..mesh.positions.len() / 3 {
        writeln!(
            out,
            "0\n{:.6}\t{:.6}\t{:.6}\n{:.8}\t{:.8}\t{:.8}\n-1\n0\n{:.6}\n{:.6}\n0",
            mesh.positions[v * 3] as f64 * 100.,
            mesh.positions[v * 3 + 1] as f64 * 100.,
            mesh.positions[v * 3 + 2] as f64 * 100.,
            mesh.normals[v * 3],
            mesh.normals[v * 3 + 1],
            mesh.normals[v * 3 + 2],
            mesh.uvs[v * 2],
            mesh.uvs[v * 2 + 1]
        )
        .unwrap();
    }
    writeln!(out, "{}", mesh.indices.len() / 3).unwrap();
    for (t, m) in mesh
        .indices
        .chunks_exact(3)
        .zip(&geometry.triangle_materials)
    {
        writeln!(out, "0\n{m}\n{}\t{}\t{}", t[0], t[1], t[2]).unwrap();
    }
    Ok(out.replace('\n', "\r\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_collision_discards_only_a_fully_covered_same_material_wedge() {
        let points = [
            [-1., 0., 0.], [0., -0.1, 0.000001], [1., 0., 0.], [0., 1., 0.],
        ];
        let wedge = [0, 1, 2];
        let fan = [0, 3, 1, 1, 3, 2];
        let source = MeshData {
            positions: points.into_iter().flatten().collect(),
            indices: [wedge.as_slice(), fan.as_slice(), wedge.as_slice()].concat(),
            parts: vec![maps::MeshPart { name: "Donor join".into(), index_start: 0, index_count: 12 }],
            ..Default::default()
        };
        let collision = AssemblyMaterial {
            name: "donor".into(), source: 1, shader_path: Some("donor".into()),
            shader_class: Some("senv".into()), flags: 1, collision_only: true,
        };
        let render = AssemblyMaterial { collision_only: false, ..collision.clone() };
        let boundary = AssemblyMaterial { name: "boundary".into(), ..collision.clone() };
        let mut mesh = source.clone();
        let mut slots = vec![0, 0, 0, 1];
        assert_eq!(discard_covered_collision_folds(&mut mesh, &[collision.clone(), render.clone()], &mut slots), 1);
        assert_eq!(slots, [0, 0, 1]);
        assert_eq!(mesh.indices, [fan.as_slice(), wedge.as_slice()].concat());
        assert_eq!(mesh.parts[0].index_count, 9);

        let mut different_shader = source.clone();
        let mut material_boundary = vec![0, 0, 2, 1];
        assert_eq!(discard_covered_collision_folds(&mut different_shader,
            &[collision.clone(), render.clone(), boundary], &mut material_boundary), 0);
        let mut distinct_plane = source;
        distinct_plane.positions[5] = 0.002;
        assert_eq!(discard_covered_collision_folds(&mut distinct_plane, &[collision, render], &mut vec![0, 0, 0, 1]), 0);
    }

    #[test]
    fn retained_leaf_must_keep_four_independent_native_switches() {
        let mut rows = [(0, 3), (3, 0), (3, 1), (1, 3)].into_iter().enumerate().map(|(index, (from, to))| {
            let switch = partition_switch(from, to, [0.; 3], [1., 0., 0.], 6., 4.);
            maps::NativeBspTransition { trigger_index: index, trigger_name: switch.name,
                source_bsp: from, destination_bsp: to, arrival_marker: None, geometry: Some(switch.geometry) }
        }).collect::<Vec<_>>();
        assert!(review_leaf_switches(0, [3, 1], 5, &rows));
        assert!(!review_leaf_switches(0, [1, 3], 5, &rows));
        rows[2].arrival_marker = Some(1);
        assert!(!review_leaf_switches(0, [3, 1], 5, &rows));
        rows[2].arrival_marker = None;
        rows[2].trigger_index = rows[0].trigger_index;
        assert!(!review_leaf_switches(0, [3, 1], 5, &rows));
    }

    #[test]
    fn junction_spoke_must_preserve_the_reciprocal_native_routes() {
        let mut rows = [(0, 2), (2, 0), (2, 3), (3, 2), (3, 4), (4, 3), (3, 5), (5, 3)]
            .into_iter().enumerate().map(|(index, (from, to))| {
                let switch = partition_switch(from, to, [0.; 3], [1., 0., 0.], 2., 2.);
                maps::NativeBspTransition { trigger_index: index, trigger_name: switch.name,
                    source_bsp: from, destination_bsp: to, arrival_marker: None, geometry: Some(switch.geometry) }
            }).collect::<Vec<_>>();
        assert!(review_junction_spoke(0, [2, 3], 6, &rows));
        assert!(!review_leaf_switches(0, [2, 3], 6, &rows));
        let other_spoke = rows.pop().unwrap();
        assert!(!review_junction_spoke(0, [2, 3], 6, &rows));
        rows.push(other_spoke);
        rows[7].arrival_marker = Some(0);
        assert!(!review_junction_spoke(0, [2, 3], 6, &rows));
        rows[7].arrival_marker = None;
        rows[7].trigger_index = rows[0].trigger_index;
        assert!(!review_junction_spoke(0, [2, 3], 6, &rows));
    }

    #[test]
    fn preserved_route_detects_scenery_reaching_in_from_outside_the_passage() {
        let floor = mitered_connector_floor(&[[0., 0., 0.], [5., 0., 0.], [5., 5., 0.]],
            &[[0., 1., 0.], [-1., 1., 0.], [-1., 0., 0.]]).unwrap();
        let mut tree = maps::SceneObject {
            id: "Scenery-1".into(), name: "Tree".into(), kind: "Scenery".into(), tag_id: Some(1),
            position: [7., 3., 0.], rotation: [0., 0., 0.], scale: [1.; 3],
            visible: true, source_offset: Some(1), rotation_offset: None, asset_id: None, source_model: None,
        };
        let branch = MeshData {
            positions: vec![0., 0., 0.5, -2., 0., 0.5, -2., 0., 1.5],
            indices: vec![0, 1, 2], ..Default::default()
        };
        let hit = scenery_passage_hit(&branch, &tree, [0.; 3], &floor, 2.).unwrap().unwrap();
        assert!((5. ..=6.001).contains(&hit[0]) && (hit[1] - 3.).abs() < 0.001 && hit[2] > 0., "{hit:?}");
        tree.rotation[0] = std::f32::consts::PI;
        assert!(scenery_passage_hit(&branch, &tree, [0.; 3], &floor, 2.).unwrap().is_none());

        let horizon = MeshData {
            positions: vec![-40000., -40000., -3., 40000., -40000., -3., 0., 40000., -3.],
            indices: vec![0, 1, 2],
            ..Default::default()
        };
        assert!(scenery_passage_hit(&horizon, &tree, [0.; 3], &floor, 2.).unwrap().is_none());
        let mut crossing = horizon;
        for vertex in crossing.positions.chunks_exact_mut(3) { vertex[2] = 1.; }
        assert!(scenery_passage_hit(&crossing, &tree, [0.; 3], &floor, 2.).unwrap().is_some());
    }

    #[test]
    fn join_preflight_distinguishes_collision_overlaps_from_render_and_portals() {
        let material = |name: &str, collision_only| AssemblyMaterial {
            name: name.into(), source: 0, shader_path: (!name.starts_with('+')).then(|| "floor".into()),
            shader_class: None, flags: 0, collision_only,
        };
        let mut geometry = AssemblyGeometry {
            mesh: MeshData {
                positions: vec![0., 0., 0., 1., 0., 0., 0., 1., 0., 1., 0.004, 0.],
                normals: vec![0.; 12],
                uvs: vec![0., 0., 0.25, 0., 0., 0.25, 0.25, 0.0000001],
                indices: vec![0, 1, 2, 2, 0, 1, 0, 1, 2, 0, 2, 1, 0, 1, 3, 0, 1, 1],
                ..Default::default()
            },
            materials: vec![
                material("collision", true), material("render", false),
                material("+exactportal", false), AssemblyMaterial {
                    shader_class: Some("senv".into()), ..material("gster_test", false)
                },
            ],
            triangle_materials: vec![0, 1, 2, 0, 3, 1],
            exact_sky_portals: Vec::new(),
            report: AssemblyReport {
                input_triangles: 0, output_triangles: 6, connector_triangles: 1, generated_uv_faces: 1,
                walk_samples: 0, portal_count: 1, route_clearance: vec![], donor_scenery: 0, warnings: vec![],
            },
        };
        let report = geometry.source_preflight().unwrap();
        assert_eq!(report.blocked_faces, 3);
        assert_eq!(report.examples.into_iter().map(|issue| issue.triangle).collect::<Vec<_>>(), [3, 4, 5]);
        geometry.mesh.uvs[7] = f32::NAN;
        assert_eq!(geometry.source_preflight().unwrap().examples[1].reason, "a UV coordinate is invalid");
        geometry.mesh.uvs[2] = 0.03;
        geometry.mesh.uvs[7] = 0.000001;
        let report = geometry.source_preflight().unwrap();
        assert_eq!(report.blocked_faces, 2);
        assert_eq!(report.lighting_risks, 1);
        assert_eq!(report.lighting_examples[0].triangle, 4);
        assert_eq!(report.narrow_terrain_materials, BTreeSet::from([3]));
        geometry.materials[3].name = "gsstock_carousel".into();
        geometry.materials[3].shader_class = Some("senv".into());
        let stock = geometry.source_preflight().unwrap();
        assert_eq!(stock.lighting_risks, 1);
        assert_eq!(stock.lighting_examples[0].triangle, 4);
        assert!(stock.narrow_terrain_materials.is_empty());
        geometry.mesh.uvs[7] = 0.;
        let stock = geometry.source_preflight().unwrap();
        assert_eq!(stock.blocked_faces, 2, "Only the existing terrain guard rejects collapsed UVs");
        assert_eq!(stock.lighting_risks, 0);
        geometry.mesh.uvs[7] = 0.001;
        geometry.mesh.indices.truncate(9);
        geometry.triangle_materials.truncate(3);
        geometry.source_preflight().unwrap().require_buildable().unwrap();

        // Vertical faces, a reversed-winding partial overlap, a shared edge,
        // and a nearby parallel face beyond the export precision tolerance.
        geometry.mesh.positions = vec![
            0., 0., 0., 0., 4., 0., 0., 0., 4., 0., 0., -4.,
            0., 2., 0., 0., 6., 0., 0., 2., 4.,
            0.001, 0., 0., 0.001, 4., 0., 0.001, 0., 4.,
        ];
        geometry.mesh.normals = vec![0.; 30];
        geometry.mesh.uvs = vec![0.; 20];
        geometry.mesh.indices = vec![0, 1, 2, 1, 0, 3, 4, 6, 5, 7, 8, 9, 0, 1, 2, 0, 1, 2];
        geometry.triangle_materials = vec![0, 0, 0, 0, 1, 2];
        let report = geometry.source_preflight().unwrap();
        assert_eq!(report.blocked_faces, 1);
        assert_eq!(report.examples[0].triangle, 2);
        assert_eq!(report.examples[0].overlaps_triangle, Some(0));
        assert!(report.require_buildable().unwrap_err().to_string().contains("with triangle 0"));

        // A dense fan has overlapping bounding boxes, but adjacent faces
        // meet at an edge on distinct planes. BVH leaf hits are not overlaps.
        geometry.mesh = MeshData {
            positions: vec![0., 0., 0., 1., 0., 0.],
            ..Default::default()
        };
        const FACES: usize = 2_200;
        for index in 0..FACES {
            let angle = 0.25 + 0.00017 * index as f32;
            geometry.mesh.positions.extend([0.5, angle.cos(), angle.sin()]);
            geometry.mesh.indices.extend([0, 1, (index + 2) as u32]);
        }
        geometry.mesh.normals = vec![0.; geometry.mesh.positions.len()];
        geometry.mesh.uvs = vec![0.; 2 * (FACES + 2)];
        geometry.triangle_materials = vec![0; FACES];
        geometry.source_preflight().unwrap().require_buildable().unwrap();
    }

    #[test]
    fn clipped_render_rejects_a_native_foldback_without_reversing_source_faces() {
        let mut face = [
            [789.203125, -14.398978, -29.704373],
            [789.129219, -14.325110, -29.704373],
            [789.188672, -14.384513, -29.704373],
        ];
        assert!(!clipped_stock_face_survives(face, [0., 0., 1.]));
        assert!(clipped_stock_face_survives(face, [0., 0., -1.]));
        face[2] = [789.119219, -14.285507, -29.704373];
        face.swap(0, 2);
        assert!(clipped_stock_face_survives(face, [0., 0., 1.]));
    }

    #[test]
    fn jms_centimeter_conversion_collapses_distinct_mesh_floats() {
        let a = f32::from_bits(82f32.to_bits() + 2);
        let b = f32::from_bits(a.to_bits() + 1);
        assert!(a < b);
        let points = [[a.into(), 0., 0.], [b.into(), 0., 0.], [a.into(), 1., 0.]];
        assert_ne!(triangle_area_normal(points), [0.; 3]);
        let from_jms = points.map(|point| point.map(|axis| {
            f64::from(format!("{:.6}", axis * 100.).parse::<f32>().unwrap()) / 100.
        }));
        assert_eq!(points.map(native_export_point), from_jms);
        assert_eq!(triangle_area_normal(from_jms), [0.; 3]);
    }

    #[test]
    fn native_render_emits_only_faces_with_area_at_jms_precision() {
        let gl = MeshGL64 {
            num_prop: 5,
            tri_verts: vec![0, 1, 2, 0, 1, 3],
            face_id: vec![0, 0],
            vert_properties: vec![
                0., 0., 0., 0., 0.,
                4., 0., 0., 1., 0.,
                2., 2e-9, 0., 0.5, 0.,
                2., 2e-8, 0., 0.5, 1.,
            ],
            ..Default::default()
        };
        let material = AssemblyMaterial {
            name: "donor".into(), source: 1, shader_path: Some("stock/floor".into()),
            shader_class: Some("senv".into()), flags: 0, collision_only: false,
        };
        let (mut mesh, mut slots) = (MeshData::default(), Vec::new());
        assert_eq!(append_render_faces(&gl, &[material], &mut mesh, &mut slots, None).unwrap(), 1);
        assert_eq!(mesh.indices, [0, 1, 2]);
        assert_eq!(slots, [0]);
        assert_eq!(mesh.positions, [0., 0., 0., 2., 2e-8, 0., 4., 0., 0.]);
        assert_eq!(mesh.uvs, [0., 0., 0.5, 1., 1., 0.]);
    }

    #[test]
    fn join_preflight_only_counts_positive_area_face_intersections() {
        let face = [[0., 0., 0.], [4., 0., 0.], [0., 4., 0.]];
        let normal = [0., 0., 1.];
        let (mut polygon, mut clipped) = (Vec::new(), Vec::new());
        let mut overlaps = |other| coplanar_overlap(face, normal, other, normal, &mut polygon, &mut clipped);
        assert!(overlaps([[1., 1., 0.], [2., 1., 0.], [1., 2., 0.]]));
        assert!(!overlaps([[4., 0., 0.], [5., 0., 0.], [4., 1., 0.]]));
        // Bounding boxes overlap but the diagonal half-planes are disjoint.
        assert!(!overlaps([[2.1, 2.1, 0.], [4., 2.1, 0.], [2.1, 4., 0.]]));
    }

    #[test]
    fn native_structure_bound_includes_exact_edges_and_checks_each_axis() {
        for axis in 0..3 {
            let mut point = [0.; 3];
            point[axis] = -1500.;
            validate_native_bsp_point(point).unwrap();
            point[axis] = 1500.;
            validate_native_bsp_point(point).unwrap();
            point[axis] += 0.01;
            assert!(validate_native_bsp_point(point).is_err());
        }
    }

    #[test]
    fn native_pickup_clearance_checks_the_whole_connecting_passage() {
        use std::f64::consts::FRAC_1_SQRT_2 as DIAG;
        let end = [1382.361813213609, -626.9062963984237, -18.20604133605957];
        let forward = [DIAG, -DIAG, 0.];
        let point = |distance| add(end, mul(forward, distance));
        let route = [point(-840.), point(-830.), point(-2.), point(2.5)];
        let pickup = [1376.3582, -619.83777, -18.205042];
        assert!(intact_connector_contains_placement(&route, forward, 2., 1.6, pickup));
        assert!(!intact_connector_contains_placement(&route, forward, 2., 1.6, add(pickup, [1.5, 1.5, 0.])));
        assert!(!intact_connector_contains_placement(&route, forward, 2., 1.6, add(pickup, [0., 0., 2.])));
    }

    #[test]
    fn a_preserved_connector_turn_has_matching_floor_and_full_clearance() {
        let points = [[0., 0., 0.], [8., 0., 0.], [16., 8., 2.], [16., 16., 2.]];
        let sides = tunnel_sides(&points, 2.).unwrap();
        let floor = mitered_connector_floor(&points, &sides).unwrap();
        assert!(floor.iter().any(|face| face.contains([12., 4., 1.2], 1.6)));
        assert!(!floor.iter().any(|face| face.contains([10., 5., 1.2], 1.6)));

        let body = joined_passage_solid(&points, &sides, 1.6, None, &AtomicBool::new(false)).unwrap();
        assert!(body.get_mesh_gl64(-1).num_tri() > 12);
        let obstruction = MeshData {
            positions: vec![12., 4.6, 0., 12., 4.6, 3., 12., 5.8, 3.],
            indices: vec![0, 1, 2],
            ..Default::default()
        };
        let checker = crate::bsp_clearance::RouteChecker::new(&obstruction).unwrap();
        assert!(checker.mitered_connector_intrusion(&floor, 1.6, [0.; 3]).is_some());
        assert!(checker.mitered_connector_intrusion(&floor, 1.6, [0., 5., 0.]).is_none());
    }

    #[test]
    fn a_preserved_connector_ignores_only_a_seal_after_its_switch() {
        let cap = EntranceClosure { center: [3.65, 0., 0.], forward: [1., 0., 0.], width: 6.08, height: 4.08 };
        let exit = partition_switch(3, 10, [0.85, 0., 0.], [1., 0., 0.], 6., 4.);
        assert!(cap.require_switch_gap(&exit.name, &exit.geometry).is_ok());
        let near_end = partition_switch(3, 10, [2.2, 0., 0.], [1., 0., 0.], 6., 4.);
        assert!(cap.require_switch_gap(&near_end.name, &near_end.geometry).is_err());
        let points = [[2., 0., 0.], [8., 0., 0.]];
        let sides = [[0., 3., 0.]; 2];
        let floor = mitered_connector_floor(&points, &sides).unwrap();
        let mesh = MeshData {
            positions: vec![3.65, -1., 0., 3.65, 1., 0., 3.65, 0., 3.],
            indices: vec![0, 1, 2], ..Default::default()
        };
        let ignores_seal = |triangle: [V; 3]| triangle.into_iter().all(|p| cap.contains(p, 0.001));
        let checker = crate::bsp_clearance::RouteChecker::new(&mesh).unwrap();
        assert!(checker.mitered_connector_intrusion(&floor, 4., [0.; 3]).is_some());
        assert!(checker.mitered_connector_intrusion_ignoring(&floor, 4., [0.; 3], ignores_seal).is_none());
        assert!(checker.mitered_connector_intrusion_ignoring(&floor, 4., [0.002, 0., 0.], ignores_seal).is_some());
    }

    #[test]
    fn straight_cave_detects_stock_geometry_above_its_rectangular_clearance() {
        let mut plan = dual_route_plan();
        plan.tunnel_width = 4.;
        plan.tunnel_height = 3.;
        plan.arch_segments = Some(6);
        let points = [[-2., 0., 0.], [0., 0., 0.], [10., 0., 0.], [12., 0., 0.]];
        let rock = MeshData {
            positions: vec![5., -0.5, 3.6, 5., 0.5, 3.6, 5., 0., 4.2],
            indices: vec![0, 1, 2],
            parts: vec![maps::MeshPart { name: "Stock".into(), index_start: 0, index_count: 3 }],
            ..Default::default()
        };
        let sources = [("Stock", Some(&rock), 0, [0.; 3]); 4];
        assert!(verify_preserved_tunnel_intrusions(&points, None, 4., 3., sources, [None; 2]).is_ok());
        assert!(verify_preserved_tunnel_intrusions(
            &points, None, 4., passage_envelope_height(&plan), sources, [None; 2],
        ).is_err());
    }

    #[test]
    fn intact_connector_caps_close_collision_without_rendering_mouth_walls() {
        let points = [[0., 0., 0.], [9., 0., 0.], [16., 7., 0.]];
        let cancel = AtomicBool::new(false);
        let side = [0., 1., 0.];
        let straight = &points[..2];
        let body = intact_connector_solid(straight, side, 2., None, &cancel).unwrap();
        let mut render = connector_charts(straight, side, 2., None);
        assert_eq!(body.get_mesh_gl64(-1).num_tri(), 12);
        open_connector_render_ends(&mut render, straight, None, side);
        assert_eq!(render.num_tri(), 8);
        assert_eq!(render.face_id.len(), render.num_tri());

        let sides = tunnel_sides(&points, 2.).unwrap();
        let bent = joined_passage_solid(&points, &sides, 2., None, &cancel).unwrap();
        let collision = bent.get_mesh_gl64(-1);
        let mut render = bent.get_mesh_gl64(-1);
        open_connector_render_ends(&mut render, &points, Some(&sides), side);
        assert_eq!(render.num_tri() + 4, collision.num_tri());
        assert_eq!(render.face_id.len(), render.num_tri());
        assert!(bent.volume() > 0.);
    }

    #[test]
    fn a_long_diagonal_level_connector_bakes_charts_without_collision_slivers() {
        let forward = [std::f64::consts::FRAC_1_SQRT_2, -std::f64::consts::FRAC_1_SQRT_2, 0.];
        let start = [732., 52., -18.];
        let end = add(start, mul(forward, 900.));
        let points = [start, add(start, mul(forward, 5.)), sub(end, mul(forward, 5.)), end];
        let side = [-forward[1], forward[0], 0.];
        let body = intact_connector_solid(&points, side, 1.6, None, &AtomicBool::new(false)).unwrap();
        assert_eq!(body.get_mesh_gl64(-1).num_tri(), 12);
        let mut render = connector_charts(&[start, end], side, 1.6, None);
        assert_eq!(render.num_tri(), 156);
        assert_eq!(crate::bsp_triangulate::refine_connector_charts(&mut render, MAX_OUTPUT_TRIANGLES).unwrap(), 0);

    }

    #[test]
    fn a_long_mitered_connector_shares_closed_shell_panels_with_its_render_mesh() {
        let points = [
            [727., 54.2, -18.2], [737., 52.8, -18.2], [782., 52.8, -18.2],
            [1260., 260.3, 69.3], [1318., 260.3, 69.3], [1328., 260.3, 69.3],
        ];
        let sides = tunnel_sides(&points, 1.6).unwrap();
        let (points, sides) = connector_panel_sections(&points, &sides).unwrap();
        assert!(points.len() > 18);
        let cancel = AtomicBool::new(false);
        let collision = joined_passage_solid(&points, &sides, 1.6, None, &cancel).unwrap();
        assert!(!collision.is_empty());
        let mut render = stitched_passage_shell(&points, &sides, 1.6, None, &cancel).unwrap();
        open_connector_render_ends(&mut render, &points, Some(&sides), sides[0]);
        assert_eq!(crate::bsp_triangulate::refine_connector_charts(&mut render, MAX_OUTPUT_TRIANGLES).unwrap(), 0);
    }

    #[test]
    fn a_long_graded_connector_uses_chart_panels_without_internal_caps() {
        use std::f64::consts::FRAC_1_SQRT_2 as DIAG;
        let start = [790., -35., -32.];
        let section = |distance, elevation| add(start, [DIAG * distance, -DIAG * distance, elevation]);
        let points = [start, section(4., 0.), section(840., 14.), section(844., 14.)];
        let side = [DIAG, DIAG, 0.];
        let mut render = connector_charts(&points, side, 1.6, None);
        // Two short approaches, eighteen grade panels, and just two outer caps.
        assert_eq!(render.num_tri(), 20 * 8 + 4);
        assert_eq!(crate::bsp_triangulate::refine_connector_charts(&mut render, MAX_OUTPUT_TRIANGLES).unwrap(), 0);
    }

    #[test]
    fn intact_open_bridge_uses_sky_above_a_level_vehicle_deck_and_protected_landings() {
        let forward = [1., 0., 0.];
        let side = [0., 3., 0.];
        for [west, east] in [[0., 0.], [0., 3.], [3., 0.]] {
            let landings = [[[0., 0., west], [3., 0., west]], [[33., 0., east], [36., 0., east]]];
            let points = intact_floor_points(landings, forward, true, None).unwrap();
            assert_eq!(points.len(), if west == east { 4 } else { 5 });
            assert_eq!([points[0][2], points[1][2]], [west, west]);
            assert_eq!([points[points.len()-2][2], points[points.len()-1][2]], [east, east]);
            assert!(points[1..points.len() - 1].windows(2).any(|pair|
                pair[1][2] == pair[0][2] && pair[1][0] - pair[0][0] >= 4.));
            for pair in points.windows(2) {
                assert!((pair[1][2]-pair[0][2]).abs() / (pair[1][0]-pair[0][0]) <= 0.25);
            }
            let body = intact_connector_solid(&points, side, 4., Some(1), &AtomicBool::new(false)).unwrap();
            assert!(body.get_mesh_gl64(-1).face_id.contains(&1));
            let flat = connector_charts(&[[0., 0., 0.], [36., 0., 0.]], side, 4., Some(1));
            assert_eq!(flat.face_id.iter().filter(|&&slot| slot == 1).count(), 2);
        }
        let too_steep = [[[0., 0., 0.], [3., 0., 0.]], [[11., 0., 3.], [14., 0., 3.]]];
        assert!(intact_floor_points(too_steep, forward, true, None).is_err());
    }

    #[test]
    fn directional_donor_landing_keeps_both_receiving_floors_downhill() {
        let donor = maps::MeshData {
            positions: vec![-2., -1., -0.04, 2., -1., 0.04, 2., 1., 0.05, -2., 1., -0.03],
            indices: vec![0, 1, 2, 0, 2, 3],
            ..Default::default()
        };
        let stock = crate::bsp_clearance::RouteChecker::new(&donor).unwrap();
        let forward = [1., 0., 0.];
        let ramp = fit_directional_landing(&stock, [0.; 3], forward, 0.65, 2., [0.; 3]).unwrap();
        let landings = [[[-32., 0., 0.], [-28., 0., 0.]], [[-1.4, 0., 0.], [1.4, 0., 0.]]];
        let connector = |fit| {
            let points = intact_floor_points(landings, forward, false, fit).unwrap();
            let body = intact_connector_solid(&points, [0., 1., 0.], 1.6, None, &AtomicBool::new(false)).unwrap();
            let mut materials = vec![AssemblyMaterial {
                name: "tunnel".into(), source: 0, shader_path: None, shader_class: None,
                flags: 0, collision_only: false,
            }];
            let (mesh, _) = collision_layer(&body.get_mesh_gl64(-1), &mut materials).unwrap();
            crate::bsp_clearance::RouteChecker::new(&mesh).unwrap()
        };
        assert!(verify_directional_landing(&connector(None), &ramp).is_err());
        assert!(verify_directional_landing(&connector(Some(&ramp)), &ramp).unwrap() <= LANDING_MAX_DROP);

        let blocked = [
            LandingSample { point: [0.; 3], station: -0.65, stock_z: 0., into_donor: false },
            LandingSample { point: [0.; 3], station: 0.65, stock_z: 1., into_donor: true },
        ];
        assert!(solve_directional_landing(&blocked).is_none());
    }

    #[test]
    fn overlapping_outgoing_switches_cannot_compete_for_the_same_source() {
        use std::f64::consts::FRAC_1_SQRT_2 as DIAG;
        let old = partition_switch(1, 5, [0., 0., 0.], [1., 0., 0.], 2., 1.6);
        let fields = [maps::ScenarioLogicVolume { name: old.name.clone(), kind: 1, geometry: Some(old.geometry) }];
        let retained = [maps::NativeBspTransition { trigger_index: 0, trigger_name: old.name,
            source_bsp: 1, destination_bsp: 5, arrival_marker: None, geometry: None }];
        let overlapping = partition_switch(1, 7, [0.2, 0.2, 0.], [DIAG, -DIAG, 0.], 2., 1.6);
        assert!(verify_intact_switch_spacing(&[overlapping], &retained, &fields).unwrap_err().to_string().contains("bsp1,5"));
        let independent = partition_switch(2, 7, [0.2, 0.2, 0.], [DIAG, -DIAG, 0.], 2., 1.6);
        verify_intact_switch_spacing(&[independent], &retained, &fields).unwrap();
        let clear = partition_switch(1, 7, [4., 4., 0.], [DIAG, -DIAG, 0.], 2., 1.6);
        verify_intact_switch_spacing(&[clear], &retained, &fields).unwrap();
    }

    #[test]
    fn reviewed_sky_seam_preserves_stock_vertices_and_glass_render() {
        let a = [0.0, 0.0, 0.0];
        let b = [0.0, 4.0, 0.0];
        let middle = [0.002, 2.0, 0.0];
        let points = [a, b, middle, [-1.0, 2.0, 0.1], [1.0, 1.0, -0.1], [1.0, 3.0, -0.1]];
        let mut mesh = MeshData {
            positions: points.into_iter().flatten().map(|x| x as f32).collect(),
            normals: vec![0.0; points.len() * 3],
            uvs: vec![0.0; points.len() * 2],
            indices: vec![0, 3, 1, 0, 1, 2, 0, 2, 4, 2, 1, 5, 0, 1, 2],
            ..Default::default()
        };
        let materials = [
            AssemblyMaterial { name: "+sky".into(), ..material() },
            AssemblyMaterial { collision_only: true, flags: 1, ..material() },
            AssemblyMaterial { collision_only: true, ..material() },
            material(),
        ];
        let mut slots = vec![0, 1, 2, 2, 3];
        let original_indices = mesh.indices.clone();
        assert!(seam_sections::split_reviewed_sky_edge(
            &mut mesh, &materials, &mut slots, [a, b, middle], &points[..2],
        ).is_err());
        assert_eq!(mesh.indices, original_indices);
        seam_sections::split_reviewed_sky_edge(&mut mesh, &materials, &mut slots, [a, b, middle], &points).unwrap();
        assert_eq!(slots, [2, 2, 3, 0, 0]);
        assert_eq!(&mesh.indices[6..9], &[0, 1, 2]);
        assert_eq!(&mesh.positions[..points.len() * 3], &points.into_iter().flatten().map(|x| x as f32).collect::<Vec<_>>());
    }

    #[test]
    fn mixed_width_doorways_use_oriented_clearance() {
        let narrow_path = [[0., 0., 0.], [8., 0., 0.]];
        let narrow = EntranceClosure::for_apron_size(narrow_path, 2., 1.6);
        let clear_path = [[10., -4., 0.], [10., 4., 0.]];
        let wide = EntranceClosure::for_apron_size(clear_path, 3., 4.);
        assert!(wide.is_clear_of(clear_path, &narrow, narrow_path));

        let crossing_path = [[8., -4., 0.], [8., 4., 0.]];
        assert!(!wide.is_clear_of(crossing_path, &narrow, narrow_path));

        let elevated_path = crossing_path.map(|[x, y, _]| [x, y, 2.]);
        assert!(wide.is_clear_of(elevated_path, &narrow, narrow_path));
    }

    #[test]
    fn retained_passage_envelope_detects_crossings_without_inside_vertices() {
        let corners = passage_corners([0., 0., 0.], [10., 0., 2.], [0., 1., 0.], [0., 1., 0.], 2.);
        assert!(passage_triangle_overlap(&corners, [[5., -4., 2.], [5., 4., 2.], [5., 4., 4.]]).is_some());
        assert!(passage_triangle_overlap(&corners, [[7., 1.06, 2.], [5., 1.06, 2.], [5., 1.06, 4.]]).is_none());
        assert!(passage_triangle_overlap(&corners, [[5., -4., -1.], [5., 4., -1.], [8., 4., 0.5]]).is_none());
    }

    #[test]
    fn intact_neighbor_separation_allows_different_axes_without_overlapping() {
        let donor = [[-10., 10.], [-10., 10.], [-10., 10.]];
        assert!(separated_bounds(donor, [[18., 30.], [-20., 20.], [-20., 20.]], 8.));
        assert!(separated_bounds(donor, [[-20., 20.], [-20., 20.], [18., 30.]], 8.));
        assert!(!separated_bounds(donor, [[17.9, 30.], [-20., 20.], [-20., 20.]], 8.));
        assert!(!separated_bounds(donor, [[0., 20.], [0., 20.], [0., 20.]], 0.05));
    }

    #[test]
    fn expanded_donor_clearance_ignores_empty_space_inside_a_neighbor_bounds() {
        let bounds = [[-1., 1.], [-1., 1.], [-1., 1.]];
        let corners = expanded_bounds_box(bounds, 8.);
        assert!(!separated_bounds(bounds, [[-20., 20.], [-20., 20.], [-3., 3.]], 8.));

        let outside = [[-20., -20., 0.], [-10., -20., 0.], [-20., 20., 0.]];
        let intruding = [[-20., -10., 0.], [-10., -20., 0.], [0., 0., 0.]];
        assert!(passage_triangle_overlap(&corners, outside).is_none());
        assert!(passage_triangle_overlap(&corners, intruding).is_some());
    }

    #[test]
    fn preserved_standalone_road_matches_a_sloped_stock_landing_across_its_full_width() {
        let point = |x: f32, y: f32| [x, y, -0.238 * x + 0.027 * y];
        let mesh = MeshData {
            positions: [point(-4., -3.1), point(4., -3.1), point(4., 3.1), point(-4., 3.1)].concat(),
            indices: vec![0, 1, 2, 0, 2, 3],
            ..Default::default()
        };
        let checker = crate::bsp_clearance::RouteChecker::new(&mesh).unwrap();
        let mut review = dual_route_plan();
        review.open_road = true;
        review.tunnel_width = 6.;
        assert!(review.atlas_from_region_id.is_none());
        assert!(uses_profiled_road_landing(&review));
        let landing = atlas_road_landing(&checker, &review, [0.; 3], [1., 0., 0.], [0.; 3], 2.3, false).unwrap();
        assert!((landing.grade + 0.238).abs() < 1e-6);
        assert!((landing.at(0., 3.)[2] - 0.081).abs() < 1e-6);
        let mut other = landing;
        other.center = [19., 0., 0.1];
        other.grade = -0.08;
        other.cross_grade = -0.014;
        let (points, sides) = atlas_road_sections([landing, other], 6.).unwrap();
        let solid = joined_passage_solid(&points, &sides, 4., Some(1), &AtomicBool::new(false)).unwrap();
        let mut materials = vec![
            AssemblyMaterial { name:"road".into(), source:0, shader_path:Some("fixture/road".into()), shader_class:Some("senv".into()), flags:0, collision_only:false },
            AssemblyMaterial { name:"+sky".into(), source:0, shader_path:None, shader_class:None, flags:0, collision_only:false },
        ];
        let (collision, _) = collision_layer(&solid.get_mesh_gl64(-1), &mut materials).unwrap();
        let compiled = crate::bsp_clearance::RouteChecker::new(&collision).unwrap();
        landing.verify(&compiled, [0.; 3], 6.).unwrap();
        other.verify(&compiled, [0.; 3], 6.).unwrap();

        let narrow = MeshData { positions: [point(-4., -2.9), point(4., -2.9), point(4., 2.9), point(-4., 2.9)].concat(), indices: mesh.indices, ..Default::default() };
        let narrow = crate::bsp_clearance::RouteChecker::new(&narrow).unwrap();
        assert!(atlas_road_landing(&narrow, &review, [0.; 3], [1., 0., 0.], [0.; 3], 2.3, false).is_err());
    }

    #[test]
    fn twisted_apron_uses_the_diagonal_within_the_vehicle_grade() {
        let rows = [
            vec![[0., 0., 0.], [0., 1., 0.]],
            vec![[1., 0., 0.2], [1., 1., 0.]],
        ];
        assert!(profiled_road_solid(&rows, 4., Some(1), &AtomicBool::new(false)).is_ok());

        let steep = [
            vec![[0., 0., 0.], [0., 1., 0.]],
            vec![[1., 0., 0.35], [1., 1., 0.]],
        ];
        assert!(profiled_road_solid(&steep, 4., Some(1), &AtomicBool::new(false)).is_err());
    }

    #[test]
    fn short_road_lip_fits_without_moving_stock_or_accepting_a_cliff() {
        let grid = |slope: f64| (0..=4).map(|i| (0..=8).map(|j| {
            [i as f64 * 0.125, j as f64 * 0.125, slope * (j as f64 * 0.125).min(0.5)]
        }).collect::<Vec<_>>()).collect::<Vec<_>>();
        let original = grid(0.27);
        let mut eased = original.clone();
        ease_road_profile(&mut eased).unwrap();
        assert!(original.iter().flatten().zip(eased.iter().flatten())
            .all(|(a,b)| (a[2]-b[2]).abs() <= 0.035001 && a[..2] == b[..2]));
        assert!(profiled_road_solid(&eased, 4., Some(1), &AtomicBool::new(false)).is_ok());
        assert!(ease_road_profile(&mut grid(0.6)).is_err());
    }

    #[test]
    fn triangulated_road_aprons_keep_both_switches_downhill_across_a_stock_crease() {
        let terrain = MeshData {
            positions: vec![
                -4., -3.5, 0.14, 4., -3.5, 0.14, 4., 0., 0., -4., 0., 0.,
                4., 3.5, 0.14, -4., 3.5, 0.14,
            ],
            indices: vec![0, 1, 2, 0, 2, 3, 3, 2, 4, 3, 4, 5],
            ..Default::default()
        };
        let stock = crate::bsp_clearance::RouteChecker::new(&terrain).unwrap();
        let from = AtlasRoadLanding { center: [0.; 3], forward: [1., 0., 0.], span: 2.3,
            grade: 0., cross_grade: 0., stepped: true, profiled: true };
        let to = AtlasRoadLanding { center: [12., 0., 0.], ..from };
        let base_rows = from.profile_rows(&stock, [0.; 3], 6., false, ROAD_PROFILE_SAMPLE).unwrap();
        let donor_rows = to.profile_rows(&stock, [12., 0., 0.], 6., true, ROAD_PROFILE_SAMPLE).unwrap();
        let rows = thin_road_profile(&base_rows, &donor_rows, 0.002);
        assert!(rows.len() < base_rows.len() + donor_rows.len());
        assert!(rows[0].len() < base_rows[0].len());
        let body = profiled_road_solid(&rows, 4., Some(1), &AtomicBool::new(false)).unwrap();
        let mut materials = vec![
            AssemblyMaterial { name: "road".into(), source: 0, shader_path: Some("fixture/road".into()),
                shader_class: Some("senv".into()), flags: 0, collision_only: false },
            AssemblyMaterial { name: "+sky".into(), source: 0, shader_path: None, shader_class: None,
                flags: 0, collision_only: false },
        ];
        let source = body.get_mesh_gl64(-1);
        let sky_z = rows.iter().flatten().map(|point| point[2]).fold(f64::NEG_INFINITY, f64::max) + 4.;
        for (face, indices) in source.tri_verts.chunks_exact(3).enumerate() {
            if source.face_id[face] == 1 {
                assert!(indices.iter().all(|&vertex| (source.vert_properties[vertex as usize * 5 + 2] - sky_z).abs() < 1e-6));
            }
        }
        let (mesh, _) = collision_layer_with_topology(
            &source, &mut materials, CollisionTopology::PreserveRoadCreases,
        ).unwrap();
        let road = crate::bsp_clearance::RouteChecker::new(&mesh).unwrap();
        assert!(from.verify_road_pair(&road, &stock, [0.; 3], 6., false).unwrap() <= LANDING_MAX_DROP);
        assert!(to.verify_road_pair(&road, &stock, [12., 0., 0.], 6., true).unwrap() <= LANDING_MAX_DROP);
    }

    #[test]
    fn road_landing_plane_fits_between_old_pitch_and_bank_samples() {
        let intervals = [(0., 0., -0.0001, 0.0001), (1., 0., 0.103, 0.104), (0., 1., 0.044, 0.045)];
        let (slope, offset) = fit_road_plane(&intervals, [0.08, 0.04, 0.]).unwrap();
        for (station, lateral, lower, upper) in intervals {
            let height = slope[0] * station + slope[1] * lateral + offset;
            assert!(height >= lower - 1e-9 && height <= upper + 1e-9);
        }
        assert!(fit_road_plane(&[(0., 0., 0., 0.), (1., 1., 0.4, 0.5)], [0.; 3]).is_none());
    }

    #[test]
    fn preserved_atlas_road_fits_both_directions_across_a_native_floor_crease() {
        let deck = MeshData {
            positions: vec![
                 -4., -3.1, 0., 0., -3.1, 0.025, 4., -3.1, 0.,
                 -4.,  3.1, 0., 0.,  3.1, 0.025, 4.,  3.1, 0.,
            ],
            indices: vec![0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4],
            ..Default::default()
        };
        let checker = crate::bsp_clearance::RouteChecker::new(&deck).unwrap();
        let mut review = dual_route_plan();
        review.open_road = true;
        review.tunnel_width = 6.;
        let [from, to] = [false, true].map(|donor_side|
            atlas_road_landing(&checker, &review, [0., 0., 0.025],
                [1., 0., 0.], [0.; 3], 2.3, donor_side).unwrap());
        assert!(from.stepped && to.stepped);
        assert!(from.grade < 0. && to.grade > 0.);
        assert!(from.verify_stock(&checker, [0.; 3], 6., false).unwrap() <= LANDING_MAX_DROP);
        assert!(to.verify_stock(&checker, [0.; 3], 6., true).unwrap() <= LANDING_MAX_DROP);
        assert!(from.verify_stock(&checker, [0.; 3], 6., true).is_err());
        assert!(to.verify_stock(&checker, [0.; 3], 6., false).is_err());
    }

    #[test]
    fn intact_overlap_uses_shorter_supported_floor_and_disjoint_native_switches() {
        let deck = |half: f32, height: f32| MeshData {
            positions: vec![-half,-1.,height, half,-1.,height, half,1.,height, -half,1.,height],
            indices: vec![0,1,2,0,2,3],
            ..Default::default()
        };
        let center = [0.; 3];
        let forward = [1., 0., 0.];
        let mut plan = dual_route_plan();
        let short = crate::bsp_clearance::RouteChecker::new(&deck(1.6, 0.)).unwrap();
        let wide = crate::bsp_clearance::RouteChecker::new(&deck(2.6, 0.)).unwrap();
        let outside = crate::bsp_clearance::RouteChecker::new(&deck(2.6, 0.1)).unwrap();
        let (shared, span, height) = choose_intact_landing_bounded(&short, &mut plan, center, center, forward, f64::INFINITY).unwrap();
        assert_eq!((shared, span, height), ([[-1.4, 0., 0.], [1.4, 0., 0.]], 1.4, 0.));
        assert_eq!(choose_intact_landing_bounded(&wide, &mut plan, center, center, forward, f64::INFINITY).unwrap().1, 2.3);
        let stock_vehicle = add(center, mul(forward, 2.66));
        let bound = intact_span_before_vehicles(center, forward, plan.tunnel_width, plan.tunnel_height, [stock_vehicle]);
        assert_eq!(choose_intact_landing_bounded(&wide, &mut plan, center, center, forward, bound).unwrap().1, 1.4);
        let reverse = mul(forward, -1.);
        let retained_vehicle = mul(stock_vehicle, -1.);
        let bound = intact_span_before_vehicles(center, reverse, plan.tunnel_width, plan.tunnel_height, [retained_vehicle]);
        assert_eq!(choose_intact_landing_bounded(&wide, &mut plan, center, center, forward, bound).unwrap().1, 1.4);
        assert!(intact_span_before_vehicles(center, reverse, plan.tunnel_width, plan.tunnel_height, [stock_vehicle]).is_infinite());
        assert!(choose_intact_landing_bounded(&outside, &mut plan, center, center, forward, f64::INFINITY).is_err());
        let d = intact_switch_distance(span);
        let from = partition_switch(0, 1, [-d - 0.45, 0., 0.], forward, 1., 1.6).geometry;
        let to = partition_switch(1, 0, [d - 0.45, 0., 0.], forward, 1., 1.6).geometry;
        assert!(f64::from(from.corner[0]) >= shared[0][0]);
        assert!(from.corner[0] + from.dimensions[0] < to.corner[0]);
        assert!(f64::from(to.corner[0] + to.dimensions[0]) <= shared[1][0]);
    }

    #[test]
    fn graded_retained_route_levels_the_shared_landing() {
        let start = [0., 0., -15.];
        let end = [300., 400., 70.];
        assert_eq!(retained_grade_start(start, end), Some([1.8, 2.4, -15.]));
        assert_eq!(retained_grade_start(start, [10., 0., -15.]), None);
    }

    #[test]
    fn authored_visibility_exports_real_portal_faces_and_preserves_empty_serialization() {
        let mut plan:BspAssembly=serde_json::from_value(serde_json::json!({"schemaVersion":1,"donorProjectId":uuid::Uuid::nil(),"donorTitle":"Fixture","donorSource":{"originalPath":"fixture.map","preservedPath":"fixture.map","sha256":"a".repeat(64),"cacheVersion":13,"engine":"fixture","scenarioPath":"fixture"},"donorTagsDirectory":"fixture","donorBspIndex":0,"translation":[0.,0.,0.],"yawDegrees":0.,"tunnelPoints":[[1.,0.,0.],[9.,0.,0.]],"tunnelWidth":2.,"tunnelHeight":1.6,"tunnelShaderPath":"fixture/metal"})).unwrap();
        assert!(serde_json::to_value(&plan).unwrap().get("visibilityZones").is_none());
        let bounds=|lo:f32,hi:f32|MeshData{positions:vec![lo,-1.,0.,hi,1.,2.,lo,1.,0.],indices:vec![0,1,2],parts:vec![maps::MeshPart{name:"fixture".into(),index_start:0,index_count:3}],..Default::default()};
        let(base,donor)=(bounds(0.,2.),bounds(8.,10.));
        plan.visibility_zones=vec![crate::bsp_visibility::VisibilityZone::Tunnel{id:uuid::Uuid::new_v4().to_string(),name:"Portal span".into(),segment:0,start:0.25,end:0.75}];
        let(mut mesh,mut materials,mut slots)=(MeshData::default(),vec![],vec![]);
        assert_eq!(add_portals(&mut mesh,&mut materials,&mut slots,&plan,&base,&donor,None,None).unwrap(),2);
        assert_eq!(mesh.positions[0],3.);
        assert_eq!(mesh.positions[12],7.);
        let geometry=AssemblyGeometry{exact_sky_portals: vec![],mesh,materials,triangle_materials:slots,report:AssemblyReport{input_triangles:0,output_triangles:4,connector_triangles:0,generated_uv_faces:0,walk_samples:0,portal_count:2,route_clearance:vec![],donor_scenery:0,warnings:vec![]}};
        assert!(export_jms(&geometry).unwrap().contains("+portal\r\n<none>\r\n"));
        if let crate::bsp_visibility::VisibilityZone::Tunnel{start,..}=&mut plan.visibility_zones[0]{*start=0.05;}
        assert!(add_portals(&mut MeshData::default(),&mut vec![],&mut vec![],&plan,&base,&donor,None,None).is_err());
    }

    #[test]
    fn overlapping_arch_sections_cut_the_actual_joined_air_volume() {
        let mut plan: BspAssembly = serde_json::from_value(serde_json::json!({"schemaVersion":1,"donorProjectId":uuid::Uuid::nil(),"donorTitle":"Fixture","donorSource":{"originalPath":"fixture.map","preservedPath":"fixture.map","sha256":"a".repeat(64),"cacheVersion":609,"engine":"fixture","scenarioPath":"fixture"},"donorTagsDirectory":"fixture","donorBspIndex":0,"translation":[0.,0.,0.],"yawDegrees":0.,"tunnelPoints":[[1.,0.,0.],[9.,0.,0.]],"tunnelWidth":2.,"tunnelHeight":2.,"tunnelShaderPath":"fixture/metal"})).unwrap();
        let edge = SeamEdge { source_sha256: "a".repeat(64), bsp_index: 0, vertices: [[0.;3],[1.,0.,0.]], point: [0.;3] };
        plan.sections.push(SeamSection { id: uuid::Uuid::new_v4().to_string(), name: "Wider arch".into(), points: vec![[1.,1.,0.],[9.,1.,0.]], width: 4., height: 3., shader_path: "fixture/metal".into(), open_road: false, arch_segments: Some(6), edges: [edge.clone(),edge] });
        let narrow = tunnel_solid([1.,0.,0.],[9.,0.,0.],[0.,1.,0.],[0.,1.,0.],2.,0).unwrap();
        let arch = seam_sections::arch_solid([1.,1.,0.],[9.,1.,0.],[0.,2.,0.],[0.,2.,0.],4.,3.,6,0).unwrap();
        let body = checked(narrow.union(&arch), "Fixture union").unwrap();
        let mut materials = vec![material()];
        let (mut mesh, mut slots) = collision_layer(&body.get_mesh_gl64(-1), &mut materials).unwrap();
        let first_portal_vertex = mesh.positions.len()/3;
        let bounds = |lo:f32,hi:f32| MeshData { positions: vec![lo,-5.,0.,hi,5.,6.,lo,5.,0.], indices: vec![0,1,2], parts: vec![maps::MeshPart {name:"fixture".into(),index_start:0,index_count:3}], ..Default::default() };
        let count = add_portals(&mut mesh,&mut materials,&mut slots,&plan,&bounds(0.,2.),&bounds(8.,10.),None,None).unwrap();
        assert_eq!(count, 2, "The same native cut must be shared by overlapping routes");
        // A width-two rectangle lies inside this width-four closed arch and
        // cannot partition it. Every exported cut must reach its outer roof.
        let mut planes = std::collections::BTreeMap::<u32,Vec<[f32;3]>>::new();
        for p in mesh.positions[first_portal_vertex*3..].chunks_exact(3) { planes.entry(p[0].to_bits()).or_default().push([p[0],p[1],p[2]]); }
        for points in planes.values() {
            assert!(points.iter().any(|p| (p[1]-3.).abs()<1e-5), "Portal must reach the joined arch side");
            assert!(points.iter().any(|p| (p[2]-5.).abs()<1e-5), "Portal must reach the joined arch roof");
        }
    }

    fn material() -> AssemblyMaterial {
        AssemblyMaterial {
            name: "floorx".into(),
            source: 0,
            shader_path: Some("fixture/floor".into()),
            shader_class: Some("senv".into()),
            flags: 0,
            collision_only: false,
        }
    }

    #[test]
    fn collision_precision_repairs_collapsed_boundary_edges_without_losing_the_solid() {
        let a=[62.4620166,21.42190674,-12.11817017];
        let b=[76.,a[1],a[2]];
        let sides=tunnel_sides(&[a,b],2.).unwrap();
        let body=tunnel_solid(a,b,sides[0],sides[1],4.,0).unwrap();
        let mut gl=body.get_mesh_gl64(-1);
        let edge=[gl.tri_verts[0],gl.tri_verts[1]];
        let point=|m:&MeshGL64,id:u64|std::array::from_fn::<_,3,_>(|k|m.vert_properties[id as usize*5+k]);
        let ends=edge.map(|id|point(&gl,id));
        let faces=std::mem::take(&mut gl.tri_verts);
        let slots=std::mem::take(&mut gl.face_id);
        let mut split=0;
        for (face,ids) in faces.chunks_exact(3).enumerate() {
            if let Some(k)=(0..3).find(|&k|{
                let x=point(&gl,ids[k]);let y=point(&gl,ids[(k+1)%3]);
                x==ends[0]&&y==ends[1]||x==ends[1]&&y==ends[0]
            }) {
                let [x,y,z]=[ids[k],ids[(k+1)%3],ids[(k+2)%3]];
                let weight=if point(&gl,x)==ends[0]{1e-9}else{1.-1e-9};
                let new=gl.num_vert() as u64;
                for property in 0..5 {
                    let v=gl.vert_properties[x as usize*5+property]*(1.-weight)+gl.vert_properties[y as usize*5+property]*weight;
                    gl.vert_properties.push(v);
                }
                assert_eq!(point(&gl,new).map(|v|v as f32),ends[0].map(|v|v as f32));
                gl.tri_verts.extend([x,new,z,new,y,z]);gl.face_id.extend([slots[face];2]);split+=1;
            } else {gl.tri_verts.extend(ids);gl.face_id.push(slots[face]);}
        }
        assert!(split>=2,"The same closed-solid edge must be split on both sides");
        let mut materials=vec![material()];let (mesh,slots)=collision_layer(&gl,&mut materials).unwrap();
        let mut volume=0.;let mut unique=std::collections::BTreeSet::new();
        for (ids,slot) in mesh.indices.chunks_exact(3).zip(slots) {
            let p=[vertex(&mesh,ids[0]),vertex(&mesh,ids[1]),vertex(&mesh,ids[2])];
            assert!(dot(cross(sub(p[1],p[0]),sub(p[2],p[0])),cross(sub(p[1],p[0]),sub(p[2],p[0])))>0.,"Native float output must contain no collapsed face");
            let mut key=p.map(|v|v.map(f64::to_bits));key.sort();assert!(unique.insert(key),"Native collision must contain no coincident opposing faces");
            assert!(materials[slot].collision_only);volume+=dot(p[0],cross(p[1],p[2]))/6.;
        }
        assert!((volume+body.volume()).abs()<1e-4,"BSP collision must retain its inward winding and complete volume");
    }

    #[test]
    fn carousel_deck_model_faces_outward_on_every_native_plane() {
        #[derive(Deserialize)]
        struct DeckFixture {
            origin: V,
            points: Vec<V>,
            width: f64,
            material: String,
        }

        let fixture: DeckFixture = serde_json::from_str(include_str!(
            "../../../docs/fixtures/megaworld-carousel-deck.json"
        )).unwrap();
        // Use the depth from the failed occupied Warthog traversal fixture.
        let depth = 0.6;
        let geometry = graded_deck_geometry(
            fixture.origin, &fixture.points, fixture.width, depth, &fixture.material, &AtomicBool::new(false),
        ).unwrap();
        let mesh = &geometry.mesh;
        let interior = sub(mul(add(fixture.points[0], fixture.points[1]), 0.5), add(fixture.origin, [0., 0., depth / 2.]));
        let mut slopes = Vec::new();
        let mut flats = Vec::new();
        let mut walls = 0;
        for ids in mesh.indices.chunks_exact(3) {
            let [a, b, c] = std::array::from_fn(|i| vertex(mesh, ids[i]));
            let face = normal(a, b, c);
            for &id in ids {
                let normal_offset = id as usize * 3;
                let stored = std::array::from_fn(|axis| f64::from(mesh.normals[normal_offset + axis]));
                assert!(dot(face, stored) > 0.99999);
            }
            if face[2].abs() > 0.99999 {
                assert!((a[2] - if face[2] > 0. { 1.25763 } else { 0.65763 }).abs() < 1e-5);
                flats.push(face[2].signum());
            } else if face[2].abs() > 0.9 {
                assert!((face[0].abs() - 0.156677).abs() < 1e-5);
                assert!((face[1].abs() - 0.180237).abs() < 1e-5);
                assert!((dot(face, a) - if face[2] > 0. { 0.008055 } else { 0.574584 }).abs() < 1e-5);
                slopes.push(face[2].signum());
            } else {
                assert!(face[2].abs() < 1e-5);
                assert!(dot(face, sub(a, interior)) > 0.);
                walls += 1;
            }
        }
        for signs in [flats, slopes] {
            assert!(signs.contains(&1.) && signs.contains(&-1.));
        }
        assert_eq!(walls, 12);
    }

    #[test]
    fn native_collision_regularizes_the_actual_opposing_arch_cap_without_volume_loss() {
        let a=[38.811767578125,34.44912338256836,-21.075042829581236];
        let b=[65.13874816894531,46.44912338256836,-21.075042829581236];
        let sides=tunnel_sides(&[a,b],4.).unwrap();
        let body=seam_sections::arch_solid(a,b,sides[0],sides[1],4.,3.,6,0).unwrap();
        let mut mesh=body.get_mesh_gl64(-1);
        mesh.vert_properties=mesh.vert_properties.chunks_exact(5).flat_map(|p|p[..3].iter().copied()).collect();mesh.num_prop=3;
        let first=mesh.num_vert() as u64;
        // Exact native Tool red-edge cap, in world units. Opposing faces are
        // a numerical fin, not two different material/physics surfaces.
        for p in [[65.57305908,44.44912338,-18.07504272],[65.51486969,44.71707153,-17.07504272],[65.35590363,45.44912338,-16.34299278]] { mesh.vert_properties.extend(p); }
        mesh.tri_verts.extend([first,first+1,first+2,first,first+2,first+1]);mesh.face_id.extend([0,0]);
        let output=collision_precision_cleanup(mesh).unwrap();
        let repaired=checked(Manifold::from_mesh_gl64_robust(&output),"Repaired cap readback").unwrap();
        assert!((repaired.volume()-body.volume()).abs()<1e-3);
        assert!(output.face_id.iter().all(|id|*id==0));
        let mut faces=std::collections::BTreeSet::new();
        for t in output.tri_verts.chunks_exact(3) {let mut key=t.iter().map(|id|std::array::from_fn::<_,3,_>(|k|(output.vert_properties[*id as usize*3+k] as f32).to_bits())).collect::<Vec<_>>();key.sort();assert!(faces.insert(key));}
    }

    #[test]
    fn native_arch_miter_collision_has_no_opposing_float_faces() {
        let points=[[38.811767578125,34.44912338256836,-21.075042829581236],[65.13874816894531,46.44912338256836,-21.075042829581236],[117.79270935058594,46.44912338256836,-21.075042829581236]];
        let sides=tunnel_sides(&points,4.).unwrap();
        let first=seam_sections::arch_solid(points[0],points[1],sides[0],sides[1],4.,3.,6,0).unwrap();
        let second=seam_sections::arch_solid(points[1],points[2],sides[1],sides[2],4.,3.,6,0).unwrap();
        for offset in [0.,1e-10,1e-8,1e-6] {
        let shifted=second.translate(manifold_rust::linalg::Vec3::new(offset,0.,0.));
        let body=checked(first.union(&shifted),"Arch miter fixture").unwrap();
        let mut materials=vec![material()];let (mesh,slots)=collision_layer(&body.get_mesh_gl64(-1),&mut materials).unwrap();
        let mut faces=std::collections::BTreeSet::new();let mut volume=0.;
        for (t,slot) in mesh.indices.chunks_exact(3).zip(slots) {
            let p:[V;3]=std::array::from_fn(|k|vertex(&mesh,t[k]));
            let mut key=p.map(|v|v.map(f64::to_bits));key.sort();
            assert!(faces.insert(key),"Native float narrowing must not leave opposing arch-cap faces");
            let n=cross(sub(p[1],p[0]),sub(p[2],p[0]));assert!(dot(n,n)>0.);
            assert!(materials[slot].collision_only);volume+=dot(p[0],cross(p[1],p[2]))/6.;
        }
        assert!((volume.abs()-body.volume()).abs()<1e-3);
        }
    }

    #[test]
    fn tunnel_keeps_floor_orientation_and_material_across_long_spans() {
        let a = [53.893385569254555, 38.31026649475098, -14.04014778137207];
        let b = [204.56627702713013, a[1], a[2]];
        let sides = tunnel_sides(&[a,b],2.).unwrap();
        let body = tunnel_solid(a, b, sides[0], sides[1], 1.6, 0).unwrap();
        assert!(body.volume() > 400.);
        let source = body.get_mesh_gl64(-1);
        for t in source.tri_verts.chunks_exact(3) {
            let uv: Vec<_> = t
                .iter()
                .map(|id| &source.vert_properties[*id as usize * 5 + 3..*id as usize * 5 + 5])
                .collect();
            let area = (uv[1][0] - uv[0][0]) * (uv[2][1] - uv[0][1])
                - (uv[1][1] - uv[0][1]) * (uv[2][0] - uv[0][0]);
            assert!(
                area.abs() > 1e-6,
                "Every wall needs nondegenerate lightmapper UVs"
            );
        }
        let mut materials = vec![material()];
        let (mesh, slots) = collision_layer(&body.get_mesh_gl64(-1), &mut materials).unwrap();
        assert_eq!(slots.len(), mesh.indices.len() / 3);
        assert!(slots.iter().all(|i| materials[*i].collision_only));
        let floors: Vec<_> = mesh
            .indices
            .chunks_exact(3)
            .filter(|t| {
                let p = [
                    vertex(&mesh, t[0]),
                    vertex(&mesh, t[1]),
                    vertex(&mesh, t[2]),
                ];
                normal(p[0], p[1], p[2])[2] > 0.99
            })
            .collect();
        assert_eq!(floors.len(), 2);
        assert!(floors
            .iter()
            .flat_map(|t| t.iter())
            .all(|id| (vertex(&mesh, *id)[2] - a[2]).abs() < 1e-5));
    }

    #[test]
    fn tunnel_bends_share_a_cap_without_a_collision_wedge() {
        let points=[[0.,0.,0.],[5.,0.,0.],[10.,5.,0.],[15.,5.,0.]];
        let sides=tunnel_sides(&points,2.).unwrap();
        let mut joined=tunnel_solid(points[0],points[1],sides[0],sides[1],1.6,0).unwrap();
        let mut separate=joined.volume();
        for i in 1..points.len()-1 {
            let next=tunnel_solid(points[i],points[i+1],sides[i],sides[i+1],1.6,0).unwrap();
            separate+=next.volume();joined=joined.union(&next);
        }
        assert_eq!(joined.decompose().len(),1,"All tunnel sections must form one connected solid");
        assert!((joined.volume()-separate).abs()<1e-5,"Matching bend caps must meet without a gap or overlapping wedge");
        let stitched = joined_passage_solid(&points, &sides, 1.6, None, &AtomicBool::new(false)).unwrap();
        assert_eq!(stitched.decompose().len(), 1);
        assert!((stitched.volume() - separate).abs() < 1e-5);
        assert!(tunnel_sides(&[[0.,0.,0.],[5.,0.,0.],[0.,0.01,0.]],2.).is_err());
    }

    #[test]
    fn passage_rejects_a_folded_inner_rail_before_constructing_the_shell() {
        let points = [[0., 0., 0.], [2., 0., 0.], [2., 8., 0.]];
        assert!(tunnel_sides(&points, 6.).unwrap_err().to_string().contains("segment 1 folds"));
        assert!(tunnel_sides(&points, 2.).is_ok());
        assert!(tunnel_sides(&[[0., 0., 0.], [0., 0., 1.]], 2.).is_err());
    }

    #[test]
    fn region_merge_refuses_volume_overlap_but_allows_boundary_contact() {
        use manifold_rust::linalg::Vec3;
        let base = Manifold::cube(Vec3::new(4., 4., 4.), false);
        let donor = Manifold::cube(Vec3::new(2., 2., 2.), false);
        let token = CancelToken::new();
        assert!(verify_region_merge_overlap(&base, &donor.translate(Vec3::new(4., 0., 0.)), &token).is_ok());
        assert!(verify_region_merge_overlap(&base, &donor.translate(Vec3::new(5., 0., 0.)), &token).is_ok());
        let contained = donor.translate(Vec3::new(1., 1., 1.));
        assert!(verify_region_merge_overlap(&base, &contained, &token).unwrap_err().to_string().contains("BSP volumes intersect"));
        assert!(verify_region_merge_overlap(&base, &donor.translate(Vec3::new(3.75, 0., 0.)), &token).is_err());
    }

    #[test]
    fn donor_anchor_uses_facing_edge_instead_of_map_centre() {
        let mut mesh = MeshData::default();
        for x in [0., 10., 20.] {
            let first = (mesh.positions.len() / 3) as u32;
            mesh.positions
                .extend([x, -1., 0., x + 2., -1., 0., x + 1., 1., 0.]);
            mesh.indices.extend([first, first + 1, first + 2]);
        }
        mesh.parts.push(maps::MeshPart {
            name: "floor".into(),
            index_start: 0,
            index_count: 9,
        });
        let mut faces = vec![
            CollisionFace {
                shader: Some(1),
                flags: 0,
                normal: [0., 0., 1.]
            };
            3
        ];
        assert!(anchor(&mesh, &faces, 0, [-1., 0., 0.]).unwrap().0[0] < 5.);
        assert!(anchor(&mesh, &faces, 0, [1., 0., 0.]).unwrap().0[0] > 17.);
        let mut north = mesh.clone();
        for point in north.positions.chunks_exact_mut(3) {
            let x = point[0];
            point[0] = -point[1];
            point[1] = x;
        }
        assert!(anchor(&north, &faces, 0, [0., 1., 0.]).unwrap().0[1] > 17.);
        let authored = playable_anchor(&mesh, &faces, 0, [-1., 0., 0.], &[[11., 0., 0.05]]).unwrap();
        assert_eq!(
            authored.0,
            [11., 0., 0.],
            "An authored playable start takes priority over an arbitrary edge floor"
        );
        faces[0].flags = 2;
        assert!(
            anchor(&mesh, &faces, 0, [-1., 0., 0.]).unwrap().0[0] > 5.,
            "Invisible player-clip floors cannot be map entrances"
        );
        faces[0].flags = 0;
        faces[0].shader = None;
        assert!(
            anchor(&mesh, &faces, 0, [-1., 0., 0.]).unwrap().0[0] > 5.,
            "Sky boundaries cannot be map entrances"
        );
    }
    #[test]
    fn a_nearby_playable_floor_can_be_above_the_bsp_bottom() {
        let mesh = MeshData {
            positions: vec![0., -2., -50., 4., -2., -50., 2., 2., -50.,
                            0., -2., 0., 4., -2., 0., 2., 2., 0.],
            indices: vec![0, 1, 2, 3, 4, 5],
            parts: vec![maps::MeshPart { name: "Stacked floors".into(), index_start: 0, index_count: 6 }],
            ..Default::default()
        };
        let faces = vec![CollisionFace { shader: Some(1), flags: 0, normal: [0., 0., 1.] }; 2];
        let toward = [-1., 0., 0.];
        assert_eq!(anchor(&mesh, &faces, 0, toward).unwrap().0[2], -50.);
        assert_eq!(playable_anchor(&mesh, &faces, 0, toward, &[[2., 0., 0.1]]).unwrap(),
            ([2., 0., 0.], 1));
    }
    #[test]
    fn chained_world_ignores_starts_remote_from_the_selected_edge() {
        let mut mesh=MeshData::default();
        for x in [0.,200.] {
            let at=(mesh.positions.len()/3) as u32;
            mesh.positions.extend([x,-1.,0.,x+2.,-1.,0.,x+1.,1.,0.]);
            mesh.indices.extend([at,at+1,at+2]);
        }
        mesh.parts.push(maps::MeshPart{name:"joined world".into(),index_start:0,index_count:6});
        let faces=vec![CollisionFace{shader:Some(1),flags:0,normal:[0.,0.,1.]};2];
        let entrance=playable_anchor(&mesh,&faces,0,[1.,0.,0.],&[[1.,0.,0.05]]).unwrap();
        assert!(entrance.0[0]>199.,"Inherited starts in a remote map must not pull a new tunnel across the joined world");
    }
    #[test]
    fn rebuilt_collision_materials_reuse_only_equivalent_render_uv_sources() {
        let physical=maps::Tag{id:1,index:0,class:"senv".into(),path:"gsbsp_12345678_0/materials/pgsabcdef01m2x".into(),data_offset:None,external:false,fields:vec![],references:vec![],primary_bitmap_status:None,shader_preview:Some(maps::ShaderPreview::default())};
        let mut render=physical.clone();render.id=2;render.path=render.path.replace("/pgs","/gs");
        let used=BTreeSet::from([2]);
        assert_eq!(render_shader_aliases(&[physical.clone(),render.clone()],&used).get(&1),Some(&2));
        render.shader_preview.as_mut().unwrap().uv_scale=[4.,4.];
        assert!(render_shader_aliases(&[physical,render],&used).is_empty(),"Different shader mappings must never share projected UVs");
    }

    #[test]
    fn tunnel_mouths_cannot_end_on_invisible_boundary_floors_or_in_midair() {
        let mesh = MeshData {
            positions: vec![0., 0., 0., 2., 0., 0., 0., 2., 0.],
            indices: vec![0, 1, 2],
            parts: vec![maps::MeshPart {
                name: "floor".into(),
                index_start: 0,
                index_count: 3,
            }],
            ..Default::default()
        };
        let mut faces = vec![CollisionFace {
            shader: Some(1),
            flags: 0,
            normal: [0., 0., 1.],
        }];
        assert!(verify_entrance(&mesh, &faces, 0, [10., 0., 3.], 90., [9.5, 0.5, 3.]).is_ok());
        assert!(verify_entrance(&mesh, &faces, 0, [0.; 3], 0., [0.5, 0.5, 1.]).is_err());
        faces[0].flags = 2;
        assert!(verify_entrance(&mesh, &faces, 0, [0.; 3], 0., [0.5, 0.5, 0.]).is_err());
        faces[0].flags = 0;
        faces[0].shader = None;
        assert!(verify_entrance(&mesh, &faces, 0, [0.; 3], 0., [0.5, 0.5, 0.]).is_err());
    }
    #[test]
    fn exposed_ground_uses_the_nearest_compatible_source_chart() {
        let chart = |x| RenderTri {
            p: [[x, 0., 0.], [x + 10., 0., 0.], [x, 10., 0.]],
            uv: [[0.4, 0.4], [0.5, 0.4], [0.4, 0.5]],
            n: [0., 0., 1.],
        };
        let charts = [chart(-15.), chart(30.)];
        let normal = [0., 0., 1.];
        let p = [34., 2., 0.15];
        let picked = nearest_terrain_chart(&charts, p, normal).unwrap();
        assert_eq!(picked.p[0], [30., 0., 0.]);
        let uv = terrain::ridge_uv(p, normal, picked).unwrap();
        assert!((uv[0] - 0.44).abs() < 1e-9);
        assert!((uv[1] - 0.42).abs() < 1e-9);
        let cliff = nearest_terrain_chart(&charts, p, [1., 0., 0.]).unwrap();
        assert_eq!(cliff.p[0], [30., 0., 0.]);
        let cliff_uv = terrain::ridge_uv(p, [1., 0., 0.], cliff).unwrap();
        assert!((cliff_uv[0] - 0.4015).abs() < 1e-9);
        assert!((cliff_uv[1] - 0.42).abs() < 1e-9);
    }
    #[test]
    fn connection_material_prefers_real_tiling_structure_over_whole_map_ground() {
        let tag=|id,path:&str,class:&str|maps::Tag{id,index:id as usize,class:class.into(),path:path.into(),data_offset:None,external:false,fields:vec![],references:vec![],primary_bitmap_status:Some("resolved".into()),shader_preview:None};
        let tags=vec![tag(1,"levels/test/timberland/shaders/timberland_ground","senv"),tag(2,"levels/b30/shaders/metal flat generic","senv"),tag(3,"levels/test/timberland/shaders/timberland_metal_plate_floor","senv"),tag(4,"levels/test/timberland/shaders/player_clip","senv")];
        assert_eq!(connection_shader(&tags,Some(1),"timberland").unwrap().id,3);
        assert_eq!(connection_shader(&tags[..1],Some(1),"timberland").unwrap().id,1);
        assert!(connection_shader(&tags[3..],None,"timberland").is_none());
    }
    fn dual_route_plan() -> BspAssembly {
        serde_json::from_value(serde_json::json!({"schemaVersion":1,"donorProjectId":uuid::Uuid::nil(),"donorTitle":"Fixture","donorSource":{"originalPath":"fixture.map","preservedPath":"fixture.map","sha256":"a".repeat(64),"cacheVersion":13,"engine":"fixture","scenarioPath":"fixture"},"donorTagsDirectory":"fixture","donorBspIndex":0,"translation":[0.,0.,0.],"yawDegrees":0.,"tunnelPoints":[[0.,0.,0.],[100.,0.,0.]],"tunnelWidth":4.,"tunnelHeight":4.,"tunnelShaderPath":"fixture/metal"})).unwrap()
    }
    #[test]
    fn outdoor_sky_cut_stays_on_the_primary_terrain_route() {
        let mut plan = dual_route_plan();
        plan.tunnel_points[1][0] = 32.;
        plan.open_road = true;
        plan.terrain_seam = Some(TerrainSeam {
            shoulder_width: 8.,
            bank_height: 0.,
            bearing_degrees: None,
            grade_road: false,
            base_shader_path: "fixture/base".into(),
            donor_shader_path: "fixture/donor".into(),
        });
        plan.outdoor_sky_split = Some(0.5);
        let passage = |y| InfantryTunnel {
            points: vec![[0., y, 0.], [32., y, 0.]],
            width: 4.,
            height: 4.,
            shader_path: "fixture/metal".into(),
        };
        plan.infantry_tunnel = Some(passage(10.));
        plan.high_ground = Some(passage(20.));
        plan.validate().unwrap();
        assert_eq!(
            plan.connection_routes().iter().map(|route| route.outdoor_sky_split).collect::<Vec<_>>(),
            vec![Some(0.5), None, None],
        );
    }

    #[test]
    fn native_bends_require_an_enclosed_preserved_donor_and_clear_end_spans() {
        let mut plan = dual_route_plan();
        assert!(serde_json::to_value(&plan).unwrap().get("separateNativeBsps").is_none());
        plan.separate_native_bsps = true;
        let stored = serde_json::to_value(&plan).unwrap();
        assert_eq!(stored["separateNativeBsps"], true);
        let mut restored: BspAssembly = serde_json::from_value(stored).unwrap();
        restored.validate().unwrap();
        restored.tunnel_points.insert(1, [50., 2., 0.]);
        assert!(restored.validate().unwrap_err().to_string().contains("Preserve donor BSP"));
        restored.preserve_donor_bsp = true;
        restored.validate().unwrap();
        restored.tunnel_points[1] = [2.5, 0., 0.];
        let overlaps = [[[-2.3, 0., 0.], [2.3, 0., 0.]], [[97.7, 0., 0.], [102.3, 0., 0.]]];
        assert!(intact_route_points(overlaps, &restored, None).unwrap_err().to_string().contains("checked landing"));
        restored.tunnel_points[1] = [50., 2., 0.];
        restored.open_road = true;
        assert!(restored.validate().unwrap_err().to_string().contains("bridges stay straight"));
        restored.open_road = false;
        restored.preserve_donor_bsp = false;
        restored.tunnel_points.remove(1);
        restored.tunnel_points[1] = [10., 0., 0.];
        assert!(restored.validate().unwrap_err().to_string().contains("twelve world units"));
        restored.tunnel_points[1] = [100., 0., 0.];
        restored.open_road = true;
        assert!(restored.validate().unwrap_err().to_string().contains("Preserve donor BSP"));
        restored.preserve_donor_bsp = true;
        assert!(restored.validate().unwrap_err().to_string().contains("six world units"));
        restored.tunnel_width = 6.;
        restored.validate().unwrap();
        restored.tunnel_bake_fill = true;
        assert!(restored.validate().unwrap_err().to_string().contains("enclosed connector"));
        restored.open_road = false;
        restored.validate().unwrap();
    }
    #[test]
    fn optional_road_and_infantry_metadata_preserve_old_serialization_and_reject_invalid_routes() {
        let mut plan = dual_route_plan(); let old = serde_json::to_value(&plan).unwrap();
        assert!(old.get("openRoad").is_none()); assert!(old.get("infantryTunnel").is_none());
        plan.open_road = true; plan.infantry_tunnel = Some(InfantryTunnel {points:vec![[0.,0.,0.],[25.,8.,0.],[75.,8.,0.],[100.,0.,0.]],width:2.,height:1.6,shader_path:"fixture/stone".into()});
        plan.validate().unwrap(); let routes=plan.connection_routes(); assert_eq!(routes.len(),2);
        assert!(routes[0].open_road); assert!(!routes[1].open_road); assert!(routes.iter().all(|r|r.infantry_tunnel.is_none()));
        assert_eq!(routes[1].tunnel_shader_path,"fixture/stone"); assert_eq!(routes[1].donor_source.sha256,plan.donor_source.sha256);
        let encoded=serde_json::to_vec(&plan).unwrap(); let decoded:BspAssembly=serde_json::from_slice(&encoded).unwrap(); assert_eq!(serde_json::to_vec(&decoded).unwrap(),encoded);
        plan.infantry_tunnel.as_mut().unwrap().points=plan.tunnel_points.clone(); assert!(plan.validate().unwrap_err().to_string().contains("distinct"));
        plan.infantry_tunnel=None;plan.tunnel_width=2.;assert!(plan.validate().unwrap_err().to_string().contains("open road"));
        plan.open_road=false; assert!(plan.validate().is_ok()); assert_eq!(serde_json::to_value(&plan).unwrap().get("infantryTunnel"),None);
    }
    #[test]
    fn native_road_sky_and_separate_tunnel_keep_material_uvs_and_both_clearance_routes() {
        let mut plan=dual_route_plan();plan.open_road=true;plan.infantry_tunnel=Some(InfantryTunnel{points:vec![[0.,0.,0.],[25.,8.,0.],[75.,8.,0.],[100.,0.,0.]],width:2.,height:1.6,shader_path:"fixture/stone".into()});
        let routes=plan.connection_routes();
        // The real routes begin inside their source rooms, not on a closed end cap.
        let a=[-2.,0.,0.];let b=[102.,0.,0.];let sides=tunnel_sides(&[a,b],4.).unwrap();
        let mut body=passage_solid(a,b,sides[0],sides[1],4.,0,Some(2)).unwrap();
        let road=body.get_mesh_gl64(-1);assert_eq!(road.face_id.iter().filter(|m|**m==2).count(),2);
        for (ids,material) in road.tri_verts.chunks_exact(3).zip(&road.face_id) {if *material==2 {assert!(ids.iter().all(|id|(road.vert_properties[*id as usize*5+2]-4.).abs()<1e-8));}}
        let route=&routes[1];let sides=tunnel_sides(&route.tunnel_points,route.tunnel_width as f64).unwrap();
        for (index,pair) in route.tunnel_points.windows(2).enumerate(){let tunnel=passage_solid(pair[0],pair[1],sides[index],sides[index+1],route.tunnel_height as f64,1,None).unwrap();body=checked(body.boolean_with_engine_and_token(&tunnel,OpType::Add,BooleanEngine::Auto,None),"Test route union").unwrap();}
        let gl=body.get_mesh_gl64(-1);assert!(gl.face_id.contains(&1));assert!(gl.face_id.contains(&2));
        let mut materials=vec![material(),AssemblyMaterial{shader_path:Some("fixture/stone".into()),name:"infantryx".into(),..material()},AssemblyMaterial{name:"+sky".into(),source:0,shader_path:None,shader_class:None,flags:0,collision_only:false}];
        let (mesh,_)=collision_layer(&gl,&mut materials).unwrap();let all=verify_route(&mesh,&plan).unwrap();assert!(all>800);
        let only_road=verify_route(&mesh,&routes[0]).unwrap();assert!(all>only_road);
        plan.infantry_tunnel.as_mut().unwrap().points=vec![[0.,0.,0.],[25.,25.,0.],[75.,25.,0.],[100.,0.,0.]];
        assert!(verify_route(&mesh,&plan).unwrap_err().to_string().contains("Infantry tunnel"));
    }
    #[test]
    fn placed_terrain_validates_a_south_facing_rotated_donor_without_changing_legacy_plans() {
        let mut road=dual_route_plan();
        road.open_road=true;
        road.tunnel_points=vec![[0.,0.,0.],[0.,-18.,0.]];
        road.yaw_degrees=90.;
        road.terrain_seam=Some(TerrainSeam{
            shoulder_width:8.,bank_height:4.,bearing_degrees:None,grade_road:false,
            base_shader_path:"fixture/grass".into(),donor_shader_path:"fixture/snow".into(),
        });
        assert!(road.validate().is_err());
        road.terrain_seam.as_mut().unwrap().bearing_degrees=Some(-90.);
        assert!(road.validate().is_ok());
        road.tunnel_points.reverse();
        assert!(road.validate().is_err());
        road.terrain_seam.as_mut().unwrap().bearing_degrees=Some(90.);
        assert!(road.validate().is_ok());
    }

    #[test]
    fn fitted_passage_eliminates_a_drop_in_a_stock_landing_without_raising_the_adjacent_floor() {
        let mut route=dual_route_plan();
        route.terrain_seam=None;
        route.outdoor_sky_split=None;
        route.tunnel_width=2.;
        route.tunnel_height=1.6;
        route.fit_passage_floor=true;
        route.tunnel_points=vec![[-2.,0.,0.],[2.,0.,0.],[5.,0.,-0.5]];
        let span=[0.,3.,0.];
        let near=passage_solid([-3.,0.,0.],[0.1,0.,0.],span,span,2.,0,None).unwrap();
        let far=passage_solid([0.,0.,-0.5],[6.,0.,-0.5],span,span,2.5,0,None).unwrap();
        let space=checked(near.boolean_with_engine_and_token(&far,OpType::Add,BooleanEngine::Auto,None),"Test rooms").unwrap();
        let mut slots=vec![material(),material()];
        let (before,_)=collision_layer(&space.get_mesh_gl64(-1),&mut slots).unwrap();
        assert!(verify_route(&before,&route).is_err());
        let fitted=fit_passage_floor(space,&route,1,None).unwrap();
        let (after,_)=collision_layer(&fitted.get_mesh_gl64(-1),&mut slots).unwrap();
        let checker=crate::bsp_clearance::RouteChecker::new(&after).unwrap();
        assert_eq!(checker.verify(&route).unwrap(),checker.verify_return(&route).unwrap());
        assert_eq!(checker.native_ground_z([1.,1.5,1.],2.),Some(-0.5));
    }

    #[test]
    fn restored_sky_portal_matches_only_its_native_perimeter() {
        let trapezoid = [[4., 0., 0.], [4., 0.2, 1.], [4., 1.1, 1.], [4., 1.3, 0.]];
        let split = [[4.000031, 0., 0.], [4.000031, 0.1, 0.5], [4.000031, 0.2, 1.],
            [4.000031, 1.1, 1.], [4.000031, 1.3, 0.]];
        assert!(same_portal_perimeter(&trapezoid, &split));
        let mut moved = split;
        moved[1][1] += 0.04;
        assert!(!same_portal_perimeter(&trapezoid, &moved));
        assert!(!same_portal_perimeter(&trapezoid, &split.map(|[x,y,z]| [x+0.01,y,z])));
        assert_eq!(find_compiled_sky_portal(&trapezoid, &[]).unwrap(), None);
        let mut native = maps::CompiledPortal { front_cluster: 6, back_cluster: 4, flags: 0, ring: split.to_vec() };
        assert_eq!(find_compiled_sky_portal(&trapezoid, std::slice::from_ref(&native)).unwrap(), Some(0));
        native.back_cluster = 6;
        assert!(find_compiled_sky_portal(&trapezoid, &[native]).is_err());
    }

    #[test]
    fn secondary_portals_cannot_hide_a_primary_route_without_isolated_cuts() {
        let mut plan=dual_route_plan();
        plan.infantry_tunnel=Some(InfantryTunnel{points:vec![[0.,0.,0.],[25.,8.,0.],[75.,8.,0.],[100.,0.,0.]],width:2.,height:1.6,shader_path:"fixture/stone".into()});
        let overlap=MeshData{positions:vec![0.,-1.,0.,100.,1.,6.,0.,1.,0.],indices:vec![0,1,2],parts:vec![maps::MeshPart{name:"fixture".into(),index_start:0,index_count:3}],..Default::default()};
        let(mut mesh,mut materials,mut slots)=(MeshData::default(),vec![],vec![]);
        let error=add_portals(&mut mesh,&mut materials,&mut slots,&plan,&overlap,&overlap,None,None).unwrap_err();
        assert!(error.to_string().contains("Primary connection"));
        assert!(materials.is_empty());
    }
    #[test]
    fn visibility_run_crosses_a_grade_change_without_losing_the_isolated_cut(){
        let mut plan=dual_route_plan();plan.tunnel_points=vec![[0.,0.,0.],[32.,0.,0.]];
        plan.high_ground=Some(InfantryTunnel{points:vec![[0.,-4.,1.],[11.5,-4.,3.],[32.,-4.,1.]],width:4.,height:8.,shader_path:"fixture/stone".into()});
        let bounds=|lo:f32,hi:f32|MeshData{positions:vec![lo,-10.,0.,hi,10.,20.,lo,10.,0.],indices:vec![0,1,2],parts:vec![maps::MeshPart{name:"fixture".into(),index_start:0,index_count:3}],..Default::default()};
        let(mut mesh,mut materials,mut slots)=(MeshData::default(),vec![],vec![]);
        assert_eq!(add_portals(&mut mesh,&mut materials,&mut slots,&plan,&bounds(0.,10.),&bounds(13.,32.),None,None).unwrap(),4);
        assert_eq!(materials.len(),1);assert_eq!(slots.len(),8);
        let ridge=plan.high_ground_plan(plan.high_ground.as_ref().unwrap());assert_eq!(portal_spans(&ridge),vec![(0,2)]);
        let mut bend=ridge.clone();bend.tunnel_points[1][1]-=2.;assert_eq!(portal_spans(&bend),vec![(0,1),(1,2)]);
    }
    #[test]
    fn both_connections_export_distinct_native_portal_cuts_with_one_portal_material() {
        let mut plan=dual_route_plan();plan.open_road=true;plan.infantry_tunnel=Some(InfantryTunnel{points:vec![[0.,0.,0.],[25.,8.,0.],[75.,8.,0.],[100.,0.,0.]],width:2.,height:1.6,shader_path:"fixture/stone".into()});
        let bounds=|lo:f32,hi:f32|MeshData{positions:vec![lo,-1.,0.,hi,1.,6.,lo,1.,0.],indices:vec![0,1,2],parts:vec![maps::MeshPart{name:"fixture".into(),index_start:0,index_count:3}],..Default::default()};
        let(mut mesh,mut materials,mut slots)=(MeshData::default(),vec![],vec![]);
        let cuts=add_portals(&mut mesh,&mut materials,&mut slots,&plan,&bounds(0.,10.),&bounds(90.,100.),None,None).unwrap();
        assert_eq!(cuts,8);assert_eq!(materials.len(),1);assert_eq!(materials[0].name,"+portal");assert_eq!(slots.len(),16);
        assert!(mesh.positions.chunks_exact(3).any(|p|p[1]>6.));
    }


    #[test]
    fn high_ground_is_optional_source_metadata_with_independent_validation_and_no_recursive_routes() {
        let mut plan=dual_route_plan();
        assert!(serde_json::to_value(&plan).unwrap().get("highGround").is_none());
        plan.high_ground=Some(InfantryTunnel{points:vec![[0.,-12.,6.],[100.,-12.,6.]],width:4.,height:8.,shader_path:"fixture/stone".into()});
        plan.validate().unwrap();
        let routes=plan.connection_routes();assert_eq!(routes.len(),2);assert_eq!(plan.route_label(1),"High-ground route");
        assert!(!routes[0].open_road);assert!(routes[1].open_road);
        assert!(routes.iter().all(|route|route.infantry_tunnel.is_none()&&route.high_ground.is_none()));
        let encoded=serde_json::to_vec(&plan).unwrap();let decoded:BspAssembly=serde_json::from_slice(&encoded).unwrap();
        assert_eq!(serde_json::to_vec(&decoded).unwrap(),encoded);
        plan.high_ground.as_mut().unwrap().points=plan.tunnel_points.clone();
        assert!(plan.validate().unwrap_err().to_string().contains("separate"));
        plan.high_ground.as_mut().unwrap().points=vec![[0.,-12.,6.],[10.,-12.,16.]];
        assert!(plan.validate().unwrap_err().to_string().contains("High-ground route"));
        plan.high_ground.as_mut().unwrap().points=vec![[0.,-12.,6.],[100.,-12.,6.]];
        plan.high_ground.as_mut().unwrap().width=2.;assert!(plan.validate().is_err());
    }
    #[test]
    fn canyon_route_inside_existing_open_sky_gets_a_real_floor_without_covering_the_lower_road(){
        let mut plan=dual_route_plan();plan.open_road=true;
        plan.high_ground=Some(InfantryTunnel{points:vec![[0.,-12.,6.],[100.,-12.,6.]],width:4.,height:8.,shader_path:"fixture/stone".into()});
        let a=[-2.,0.,0.];let b=[102.,0.,0.];let sides=tunnel_sides(&[a,b],40.).unwrap();
        let space=passage_solid(a,b,sides[0],sides[1],20.,0,Some(2)).unwrap();
        let mut slots=vec![material(),material(),AssemblyMaterial{name:"+sky".into(),source:0,shader_path:None,shader_class:None,flags:0,collision_only:false}];
        let original=space.get_mesh_gl64(-1);let (mesh,_)=collision_layer(&original,&mut slots).unwrap();
        assert!(crate::bsp_clearance::RouteChecker::new(&mesh).unwrap().verify(&plan).is_err(),"Open sky alone has no raised floor");
        let supported=support_high_ground(space,&plan.high_ground_plan(plan.high_ground.as_ref().unwrap()),1,-1.,None).unwrap().get_mesh_gl64(-1);
        assert!(supported.num_tri()<100,"A flat ridge must stay coarse");
        let (mesh,_)=collision_layer(&supported,&mut slots).unwrap();
        let report=crate::bsp_clearance::RouteChecker::new(&mesh).unwrap().verify_details(&plan).unwrap();
        assert_eq!(report.len(),2);assert!(report.iter().all(|route|route.walk_samples>=400));
    }
    #[test]
    fn ramped_canyon_support_remains_continuous_at_every_miter(){
        let mut plan=dual_route_plan();plan.tunnel_points=vec![[0.,0.,0.],[32.788,0.,0.]];
        plan.high_ground=Some(InfantryTunnel{points:vec![[0.,0.,0.],[6.5576,-12.,0.],[13.1152,-12.,1.96728],[19.6728,-12.,1.96728],[26.2304,-12.,0.],[32.788,0.,0.]],width:6.,height:8.,shader_path:"fixture/stone".into()});
        let a=[-3.,0.,0.];let b=[36.,0.,0.];let sides=tunnel_sides(&[a,b],40.).unwrap();
        let space=passage_solid(a,b,sides[0],sides[1],20.,0,Some(2)).unwrap();
        let ridge=plan.high_ground_plan(plan.high_ground.as_ref().unwrap());
        let supported=support_high_ground(space,&ridge,1,-1.,None).unwrap().get_mesh_gl64(-1);
        let mut slots=vec![material(),material(),AssemblyMaterial{name:"+sky".into(),source:0,shader_path:None,shader_class:None,flags:0,collision_only:false}];
        let (mesh,_)=collision_layer(&supported,&mut slots).unwrap();
        let checker=crate::bsp_clearance::RouteChecker::new(&mesh).unwrap();
        let report=checker.verify_details(&plan).unwrap();
        assert_eq!(checker.verify_return(&plan).unwrap(),report.iter().map(|route|route.walk_samples).sum::<usize>());
        assert_eq!(report.len(),2);assert!(supported.num_tri()<200);
    }
    #[test]
    fn all_three_authored_routes_are_sampled_and_missing_ridge_collision_cannot_pass_on_lower_routes() {
        let mut plan=dual_route_plan();plan.open_road=true;
        plan.infantry_tunnel=Some(InfantryTunnel{points:vec![[0.,8.,0.],[100.,8.,0.]],width:2.,height:1.6,shader_path:"fixture/cave".into()});
        plan.high_ground=Some(InfantryTunnel{points:vec![[0.,-12.,6.],[100.,-12.,6.]],width:4.,height:8.,shader_path:"fixture/stone".into()});
        let routes=plan.connection_routes();assert_eq!(routes.len(),3);assert_eq!(plan.route_label(2),"High-ground route");
        let mut combined:Option<Manifold>=None;
        for (index,route) in routes.iter().enumerate(){
            let a=add(route.tunnel_points[0],[-2.,0.,0.]);let b=add(*route.tunnel_points.last().unwrap(),[2.,0.,0.]);
            let sides=tunnel_sides(&[a,b],route.tunnel_width as f64).unwrap();
            let body=passage_solid(a,b,sides[0],sides[1],route.tunnel_height as f64,index,route.open_road.then_some(3)).unwrap();
            combined=Some(match combined {None=>body,Some(previous)=>checked(previous.boolean_with_engine_and_token(&body,OpType::Add,BooleanEngine::Auto,None),"Fixture routes").unwrap()});
        }
        let gl=combined.unwrap().get_mesh_gl64(-1);
        assert!(gl.face_id.contains(&2));assert!(gl.face_id.contains(&3));
        let mut materials=vec![material(),material(),material(),AssemblyMaterial{name:"+sky".into(),source:0,shader_path:None,shader_class:None,flags:0,collision_only:false}];
        let (mesh,_)=collision_layer(&gl,&mut materials).unwrap();
        let checker=crate::bsp_clearance::RouteChecker::new(&mesh).unwrap();let report=checker.verify_details(&plan).unwrap();
        assert_eq!(report.iter().map(|route|route.label.as_str()).collect::<Vec<_>>(),["Primary connection","Infantry tunnel","High-ground route"]);
        assert!(report.iter().all(|route|route.walk_samples>=400));
        let total=checker.verify(&plan).unwrap();assert_eq!(total,report.iter().map(|route|route.walk_samples).sum::<usize>());
        assert_eq!(checker.verify_return(&plan).unwrap(),total);
        // Lower collision within the legacy floor-search tolerance must not
        // falsely certify an elevated sniper route.
        plan.high_ground.as_mut().unwrap().points=vec![[0.,-12.,7.],[100.,-12.,7.]];
        assert!(checker.verify(&plan).unwrap_err().to_string().contains("canyon-top floor"));
        plan.high_ground.as_mut().unwrap().points=vec![[0.,-24.,6.],[100.,-24.,6.]];
        assert!(checker.verify(&plan).unwrap_err().to_string().contains("High-ground route"));
    }

}

#[cfg(test)] mod viewport_source_tests {
 use super::*;
 fn inspected(id:u32)->MapInspection{
  MapInspection{authored_object_names:Default::default(),trigger_volumes:vec![],header:maps::MapHeader{version:609,engine:"fixture".into(),name:"fixture".into(),build:"fixture".into(),scenario_type:1,file_size:2048,declared_size:2048,tag_offset:0,tag_size:0,crc32:0,flags:0,demo_layout:false,compressed:false,extended:false,legacy_tag_size_repair:false},sha256:format!("{id:064x}"),tag_checksum:None,tags:vec![maps::Tag{id,index:0,class:"senv".into(),path:"native/floor".into(),data_offset:None,external:false,fields:vec![],references:vec![],primary_bitmap_status:None,shader_preview:None}],objects:vec![],decals:vec![],mesh:MeshData::default(),render_mesh:None,model_meshes:Default::default(),player_starting_profiles:None,encounters:vec![],scripts:vec![],resources:vec![],diagnostics:vec![],scenario_path:"fixture".into()}
 }

 #[test]
 fn atlas_continuation_uses_the_original_donor_slot_after_native_connectors() {
    let region = |id: u32, x: f64| {
        let hash = format!("{id:064x}");
        serde_json::from_value::<crate::megaworld::LayoutRegion>(serde_json::json!({
            "regionId": format!("{hash}:0"), "cacheSha256": hash, "cacheVersion": 609,
            "bspIndex": 0, "mapName": "fixture", "bspName": "fixture",
            "minimum": [-8., -8., -4.], "maximum": [8., 8., 12.],
            "translation": [x, 0., 0.], "yawDegrees": 0.,
        })).unwrap()
    };
    let origin = region(10, 0.);
    let merged = region(11, 64.);
    let split = region(12, 128.);
    let intact = region(13, 192.);
    let next = region(14, 256.);
    let connection = |target: &crate::megaworld::LayoutRegion,
                      base_bsp: usize, separate: bool, preserve: bool| {
        serde_json::from_value::<BspAssembly>(serde_json::json!({
            "schemaVersion": 1, "atlasOrigin": origin, "atlasFromRegionId": origin.region_id,
            "donorProjectId": uuid::Uuid::nil(), "donorTitle": "fixture",
            "donorSource": {"originalPath": "fixture.map", "preservedPath": "fixture.map",
                "sha256": target.cache_sha256, "cacheVersion": 609, "engine": "fixture",
                "scenarioPath": "fixture"},
            "donorTagsDirectory": "fixture", "donorBspIndex": 0, "baseBspIndex": base_bsp,
            "separateNativeBsps": separate, "preserveDonorBsp": preserve,
            "translation": target.translation, "yawDegrees": 0.,
            "tunnelPoints": [[0., 0., 0.], target.translation],
            "tunnelWidth": 6., "tunnelHeight": 4., "tunnelShaderPath": "fixture/floor",
        })).unwrap()
    };
    let mut project = Project::new("Atlas continuation");
    project.inherited_bsp_connections = vec![
        connection(&merged, 0, false, false),
        connection(&split, 0, true, false),
        connection(&intact, 1, true, true),
    ];
    let mut cache = inspected(99);
    cache.header.version = 13;
    cache.mesh.parts = (0..4).map(|slot| maps::MeshPart {
        name: format!("BSP {slot}"), index_start: 0, index_count: 3,
    }).collect();
    assert_eq!(atlas_base_frame(&project, &cache, &origin, &next).unwrap().3, 0);
    assert_eq!(atlas_base_frame(&project, &cache, &merged, &next).unwrap().3, 0);
    assert_eq!(atlas_base_frame(&project, &cache, &split, &next).unwrap().3, 1);
    assert_eq!(atlas_base_frame(&project, &cache, &intact, &next).unwrap().3, 3);
    assert!(atlas_base_frame(&project, &cache, &intact, &split).is_err());
    cache.mesh.parts.pop();
    assert!(atlas_base_frame(&project, &cache, &intact, &next).is_err());
 }

 #[test]
 fn regional_preset_keeps_native_slots_and_reserves_terrain_above_the_donor() {
    let mut donor=inspected(12);
    donor.mesh=MeshData { positions:vec![-4.,-5.,0.,4.,5.,20.,-4.,5.,0.], indices:vec![0,1,2],
        parts:vec![maps::MeshPart {name:"Indoor".into(),index_start:0,index_count:3}], ..Default::default() };
    let plan: BspAssembly=serde_json::from_value(serde_json::json!({
        "schemaVersion":1,"donorProjectId":uuid::Uuid::nil(),"donorTitle":"Indoor",
        "donorSource":{"originalPath":"fixture.map","preservedPath":"fixture.map","sha256":donor.sha256,
            "cacheVersion":609,"engine":"fixture","scenarioPath":"fixture"},
        "donorTagsDirectory":"fixture","donorBspIndex":0,"baseBspIndex":1,"separateNativeBsps":true,
        "translation":[64.,0.,0.],"yawDegrees":0.,"tunnelPoints":[[0.,0.,0.],[64.,0.,0.]],
        "tunnelWidth":2.,"tunnelHeight":1.6,"tunnelShaderPath":"fixture/metal",
    })).unwrap();
    let surface=apply_regional_connection_preset(plan.clone(),13,&donor,RegionalConnectionPreset::SurfaceLandBridge).unwrap();
    assert_eq!(surface.translation, plan.translation);
    assert!(surface.preserve_donor_bsp&&surface.open_road&&!surface.tunnel_bake_fill);
    assert_eq!((surface.tunnel_width,surface.tunnel_height),(6.,4.));
    let buried=apply_regional_connection_preset(plan.clone(),13,&donor,RegionalConnectionPreset::UndergroundInfantryTunnel).unwrap();
    assert_eq!(buried.base_bsp_index,1);
    assert!(buried.preserve_donor_bsp&&!buried.open_road&&buried.tunnel_bake_fill);
    assert_eq!(buried.translation[2]+20.,-8.);
    assert_eq!((buried.tunnel_width,buried.tunnel_height),(2.,1.6));
    assert_eq!(buried.tunnel_points,vec![[0.,0.,0.],[136.,0.,-28.]]);
    assert!(apply_regional_connection_preset(plan,15,&donor,RegionalConnectionPreset::UndergroundTunnel).is_err());
 }

 #[test]
 fn water_rebuild_keeps_world_transform_material_and_original_uvs_in_render_layer() {
    let mut source = inspected(10);
    source.tags[0].class = "scex".into();
    source.tags[0].path = "native/timberland_waterfall".into();
    let range = maps::MeshMaterialRange {
        shader_tag_id: 10, shader_permutation: 0, bsp_index: 0, lightmap_index: 0,
        lightmap_page: -1, has_lightmap_uvs: false, has_incident_radiosity: false,
        lightmap_bitmap_tag_id: None, index_start: 0, index_count: 3,
    };
    source.render_mesh = Some(MeshData {
        positions: vec![1.,0.,0., 1.,1.,0., 1.,0.,1.],
        normals: vec![1.,0.,0., 1.,0.,0., 1.,0.,0.],
        uvs: vec![0.125,0.25, 0.75,0.25, 0.125,0.9],
        indices: vec![0,1,2],
        material_ranges: vec![range],
        ..Default::default()
    });
    let (mut mesh, mut materials, mut slots) = (MeshData::default(), vec![], vec![]);
    append_source_surface_effects(&source, 0, 1, [2.,3.,4.], 90., &mut mesh, &mut materials, &mut slots, &[]).unwrap();
    assert_eq!(mesh.positions, [2.,4.,4., 1.,4.,4., 2.,4.,5.]);
    assert!(mesh.normals.chunks_exact(3).all(|n| n[0].abs() < 1e-6 && n[1] == 1. && n[2] == 0.));
    assert_eq!(mesh.uvs, source.render_mesh.as_ref().unwrap().uvs);
    assert_eq!(slots, [0]);
    let saved = &materials[0];
    let mut panel = source.tags[0].clone();
    panel.class = "schi".into();
    panel.path = "native/timberland_base_lights_blue".into();
    assert!(is_source_surface_effect(&panel));
    panel.path = "native/gseffect12345678m1x".into();
    assert!(is_source_surface_effect(&panel));
    panel.path = "native/paint".into();
    assert!(!is_source_surface_effect(&panel));
    assert!(!saved.collision_only);
    assert_eq!(saved.source, 1);
    assert_eq!(saved.shader_path.as_deref(), Some("native/timberland_waterfall"));
    assert_eq!(saved.shader_class.as_deref(), Some("scex"));

    let (mut mesh, mut slots) = (MeshData::default(), vec![]);
    append_source_surface_effects(&source, 0, 1, [2.,3.,4.], 90., &mut mesh, &mut materials, &mut slots, &[]).unwrap();
    assert!(slots.is_empty());
 }
 #[test]
 fn water_rebuild_clips_only_the_closed_passage_and_preserves_uvs() {
    let volumes = enclosed_passage_planes(&[[0., 0., 0.], [4., 0., 0.]], 2., 2.).unwrap();
    let mut source = inspected(10);
    source.tags[0].class = "swat".into();
    source.render_mesh = Some(MeshData {
        positions: vec![-1., -2., 1., 5., -2., 1., 5., 2., 1., -1., 2., 1.],
        normals: vec![0., 0., 1., 0., 0., 1., 0., 0., 1., 0., 0., 1.],
        uvs: vec![0., 0., 1., 0., 1., 1., 0., 1.],
        indices: vec![0, 1, 2, 0, 2, 3],
        material_ranges: vec![maps::MeshMaterialRange {
            shader_tag_id: 10, shader_permutation: 0, bsp_index: 0, lightmap_index: 0,
            lightmap_page: -1, has_lightmap_uvs: false, has_incident_radiosity: false,
            lightmap_bitmap_tag_id: None, index_start: 0, index_count: 6,
        }],
        ..Default::default()
    });
    let (mut mesh, mut materials, mut slots) = (MeshData::default(), vec![], vec![]);
    append_source_surface_effects(&source, 0, 1, [0.; 3], 0., &mut mesh, &mut materials, &mut slots, &volumes).unwrap();
    let area: f64 = mesh.indices.chunks_exact(3).map(|ids| {
        let [a, b, c] = [ids[0], ids[1], ids[2]].map(|id| vertex(&mesh, id));
        cross(sub(b, a), sub(c, a))[2] * 0.5
    }).sum();
    assert!((area - 16.).abs() < 1e-5);
    assert!(slots.iter().all(|&slot| materials[slot].shader_class.as_deref() == Some("swat") && !materials[slot].collision_only));
    for (point, uv) in mesh.positions.chunks_exact(3).zip(mesh.uvs.chunks_exact(2)) {
        assert!((uv[0] - (point[0] + 1.) / 6.).abs() < 1e-6);
        assert!((uv[1] - (point[1] + 2.) / 4.).abs() < 1e-6);
    }
 }
 #[test] fn joined_preview_keeps_each_native_shader_owner_world_positions_uvs_and_unbaked_status(){
  let mesh=MeshData{positions:vec![0.,0.,0.,1.,0.,0.,0.,1.,0.],normals:vec![0.,0.,1.,0.,0.,1.,0.,0.,1.],uvs:vec![0.,0.,1.,0.,0.,1.],indices:vec![0,1,2,0,1,2,0,1,2],..Default::default()};
  let mut geometry=AssemblyGeometry{exact_sky_portals: vec![],mesh,materials:vec![AssemblyMaterial{name:"base".into(),source:0,shader_path:Some("native/floor".into()),shader_class:Some("senv".into()),flags:0,collision_only:false},AssemblyMaterial{name:"donor".into(),source:1,shader_path:Some("native/floor".into()),shader_class:Some("senv".into()),flags:0,collision_only:false},AssemblyMaterial{name:"+portal".into(),source:0,shader_path:None,shader_class:None,flags:0,collision_only:false}],triangle_materials:vec![0,1,2],report:AssemblyReport{input_triangles:2,output_triangles:3,connector_triangles:0,generated_uv_faces:0,walk_samples:1,portal_count:1,route_clearance:vec![],donor_scenery:0,warnings:vec![]}};
  let base=inspected(10);let donor=inspected(20);let views=viewport_surfaces(&geometry,&base,&donor).unwrap();assert_eq!(views.len(),2);
  for (view,id) in views.iter().zip([10,20]) {assert_eq!(view.mesh.positions,geometry.mesh.positions);assert_eq!(view.mesh.uvs,geometry.mesh.uvs);assert_eq!(view.mesh.indices,vec![0,1,2]);assert_eq!(view.mesh.material_ranges[0].shader_tag_id,id);assert!(!view.mesh.material_ranges[0].has_lightmap_uvs);assert_eq!(view.mesh.material_ranges[0].lightmap_page,-1);}
  let mut missing=donor.clone();missing.tags.clear();assert!(viewport_surfaces(&geometry,&base,&missing).unwrap_err().to_string().contains("native tag"));
  geometry.mesh.normals.clear();assert!(viewport_surfaces(&geometry,&base,&donor).is_err());
 }
}
