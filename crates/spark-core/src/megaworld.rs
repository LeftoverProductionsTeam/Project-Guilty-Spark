//! Read-only Atlas of owned Halo caches. Regions keep their exact cache identity;
//! native geometry planning/rebuilds use the existing BSP assembly pipeline.
use crate::{invalid, maps::{self, MapInspection, MeshData}, Result};
use serde::{Deserialize,Serialize};
use std::{collections::{BTreeMap,BTreeSet}, path::{Path,PathBuf}, time::Instant};
#[derive(Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Region {
    pub id:String,pub map_name:String,pub scenario:String,pub bsp_name:String,pub bsp_index:usize,
    pub cache_sha256:String,pub cache_version:u32,pub scenario_type:u16,pub coordinates:String,
    pub minimum:[f32;3],pub maximum:[f32;3],pub collision_triangles:usize,pub collision_vertices:usize,
    pub render_triangles:usize,pub boundary_edges:usize,pub nonmanifold_edges:usize,pub degenerate_triangles:usize,
    pub shaders:Vec<String>,pub missing_shader_references:usize,pub source_paths:Vec<PathBuf>,
    pub runtimes:Vec<String>,pub translation:[f64;3],pub yaw_degrees:f64,
}
#[derive(Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct CacheRecord {pub path:PathBuf,pub runtime:String,pub sha256:Option<String>,pub bytes:u64,pub regions:usize,pub error:Option<String>,pub elapsed_ms:u64}
#[derive(Clone,Serialize,Deserialize,Default)]
#[serde(rename_all="camelCase")]
pub struct Atlas {pub schema_version:u32,pub regions:Vec<Region>,pub caches:Vec<CacheRecord>,pub elapsed_ms:u64,pub limitations:Vec<String>}

/// Optional Spark layout metadata, not compiled BSP geometry or runtime state.
/// Sources are readmitted by full cache hash before native import/build.
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct LayoutRegion {
    pub region_id:String,pub cache_sha256:String,pub cache_version:u32,pub bsp_index:usize,
    pub map_name:String,pub bsp_name:String,pub minimum:[f64;3],pub maximum:[f64;3],
    pub translation:[f64;3],pub yaw_degrees:f64,
    #[serde(default, skip_serializing_if="Option::is_none")]
    pub hex_slot: Option<[i32; 2]>,
    #[serde(default, skip_serializing_if="std::ops::Not::not")]
    pub underground: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub sky: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub campaign: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub surface_access: Option<SurfaceAccess>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SurfaceAccess {
    pub surface_region_id: String,
    pub roof_clearance: f64,
    pub heading_degrees: f64,
}

#[derive(Clone,Debug,Serialize,Deserialize,PartialEq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct Layout {
    pub schema_version: u32,
    pub regions: Vec<LayoutRegion>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub extraction: BTreeMap<String, ExtractionPool>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExtractionPool {
    pub player_starts: [u16; 2],
    pub weapons: Vec<u16>,
    pub vehicles: Vec<u16>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub equipment: Vec<u16>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub encounters: Vec<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quantities: Option<ExtractionQuantities>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub authored_vehicle_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub authored_weapon_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub authored_equipment_ids: Vec<String>,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExtractionQuantities {
    pub weapons: u8,
    pub equipment: u8,
    pub vehicles: u8,
    pub encounters: u8,
}

impl Default for ExtractionQuantities {
    fn default() -> Self {
        Self { weapons: 3, equipment: 0, vehicles: 1, encounters: 0 }
    }
}

impl ExtractionPool {
    fn validate(&self, cache_version: u32) -> Result<()> {
        if !matches!(cache_version, 609 | 13) { return invalid("Extraction pools require CE609 or MCC13 sources"); }
        for (rows, minimum, limit) in [
            (self.player_starts.as_slice(), 2, maps::player_start_read_limit(cache_version)),
            (self.weapons.as_slice(), 0, maps::netgame_equipment_read_limit(cache_version)),
            (self.vehicles.as_slice(), 0, crate::bsp_vehicles::limit(cache_version)),
            (self.equipment.as_slice(), 0, maps::netgame_equipment_read_limit(cache_version)),
            (self.encounters.as_slice(), 0, 128),
        ] {
            if !(minimum..=limit).contains(&rows.len())
                || rows.iter().any(|&row| usize::from(row) >= limit)
                || rows.iter().collect::<BTreeSet<_>>().len() != rows.len()
            {
                return invalid("Extraction pool choices must be distinct native rows within their scenario limits");
            }
        }
        let counts = self.quantities.unwrap_or_default();
        let choices = [
            (counts.weapons, self.weapons.len() + self.authored_weapon_ids.len()),
            (counts.equipment, self.equipment.len() + self.authored_equipment_ids.len()),
            (counts.vehicles, self.vehicles.len() + self.authored_vehicle_ids.len()),
            (counts.encounters, self.encounters.len()),
        ];
        if choices.into_iter().any(|(count, available)| count > 8 || usize::from(count) > available) {
            return invalid("Each Extraction quantity must be between zero and eight and fit its available choices");
        }
        if self.quantities.is_none() && (!self.equipment.is_empty() || !self.encounters.is_empty()) {
            return invalid("Stock equipment and encounter choices require explicit Extraction quantities");
        }
        let pickups = self.weapons.len() + self.equipment.len() + self.authored_weapon_ids.len() + self.authored_equipment_ids.len();
        let authored_pickups = self.authored_weapon_ids.iter().chain(&self.authored_equipment_ids).collect::<Vec<_>>();
        if pickups > maps::netgame_equipment_read_limit(13)
            || self.weapons.iter().any(|row| self.equipment.contains(row))
            || authored_pickups.iter().any(|id| uuid::Uuid::parse_str(id).is_err())
            || authored_pickups.iter().collect::<BTreeSet<_>>().len() != authored_pickups.len()
        {
            return invalid("Extraction needs at least three weapon points and distinct eligible equipment placements");
        }
        if self.authored_vehicle_ids.len() > crate::bsp_vehicles::limit(13) - self.vehicles.len()
            || self.authored_vehicle_ids.iter().any(|id| uuid::Uuid::parse_str(id).is_err())
            || self.authored_vehicle_ids.iter().collect::<BTreeSet<_>>().len() != self.authored_vehicle_ids.len()
        {
            return invalid("Extraction needs distinct eligible vehicle points");
        }
        Ok(())
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractionPoint {
    row: u16,
    label: String,
    position: [f32; 3],
    #[serde(skip_serializing_if = "Option::is_none")]
    team_index: Option<i16>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractionPoints {
    player_starts: Vec<ExtractionPoint>,
    weapons: Vec<ExtractionPoint>,
    vehicles: Vec<ExtractionPoint>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    equipment: Vec<ExtractionPoint>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    encounters: Vec<ExtractionPoint>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub authored_vehicle_support: Vec<bool>,
}

/// Resolve authored stock positions against the exact source region. The
/// indices reference the source rows, not the rebuilt scenario's indices.
pub fn review_extraction_points(region: &LayoutRegion, path: &Path, map: &MapInspection) -> Result<ExtractionPoints> {
    read_supported_extraction_points(region, path, map, true)
}

fn read_supported_extraction_points(region: &LayoutRegion, path: &Path, map: &MapInspection, distinct_positions: bool) -> Result<ExtractionPoints> {
    if map.sha256 != region.cache_sha256 || map.header.version != region.cache_version
        || map.header.scenario_type != 1 || map.header.extended || !matches!(map.header.version, 609 | 13)
        || map.mesh.parts.get(region.bsp_index).is_none()
    {
        return invalid("Extraction points need the exact owned CE609 or MCC13 multiplayer region");
    }
    let slot = region.bsp_index as u16;
    let point = |row: usize, label: String, position| ExtractionPoint {
        row: row as u16, label, position, team_index: None,
    };
    let starts = maps::scenario_region_starts(path, map)?.into_iter().enumerate()
        .filter(|(_, row)| row.bsp_index == -1 || row.bsp_index == slot as i16)
        .filter_map(|(index, row)| {
            let faction = match row.team_index { -1 => "Either faction", 0 => "UNSC", 1 => "Covenant", _ => return None };
            Some(ExtractionPoint {
                team_index: Some(row.team_index),
                ..point(index, format!("Player start {} ({faction})", index + 1), row.position)
            })
        })
        .collect::<Vec<_>>();
    let pickups = maps::scenario_netgame_pickups(path, map)?;
    let names = pickups.iter().map(|row| row.collection.clone()).collect::<BTreeSet<_>>();
    let collections = maps::native_item_collections(path, map, &names)?;
    let (mut weapons, mut equipment) = (Vec::new(), Vec::new());
    for (index, row) in pickups.into_iter().enumerate() {
        let Some(collection) = collections.get(&row.collection) else { continue; };
        let items = collection.permutations.iter().filter_map(|(weight, tag)| {
            let weight = f32::from_bits(*weight);
            (weight.is_finite() && weight > 0.).then_some(tag)
        }).collect::<Vec<_>>();
        if !items.is_empty() && items.iter().all(|tag| tag.ends_with(".weapon")) {
            weapons.push(point(index, row.collection, row.position));
        } else if !items.is_empty() && items.iter().all(|tag| tag.ends_with(".equipment")) {
            equipment.push(point(index, row.collection, row.position));
        }
    }
    let vehicles = maps::scenario_vehicles(path, map)?.into_iter().enumerate()
        .take(crate::bsp_vehicles::limit(map.header.version))
        .filter(|(_, row)| row.name.is_none() && row.not_placed & 1 == 0)
        .filter_map(|(index, row)| row.tag.map(|tag| point(index, tag, row.position)))
        .collect::<Vec<_>>();

    let supported = |candidates: Vec<ExtractionPoint>| -> Result<Vec<ExtractionPoint>> {
        let mut review: Vec<ExtractionPoint> = Vec::new();
        for chunk in candidates.chunks(1024) {
            let poses = chunk.iter().map(|point| point.position).collect::<Vec<_>>();
            let locations = maps::bsp_point_locations(path, map, &poses, None)?;
            for (point, location) in chunk.iter().zip(locations) {
                if location.bsps == [slot] && location.supports.iter().any(|surface| surface.bsp == slot)
                    && (!distinct_positions || !review.iter().any(|existing| existing.position == point.position))
                {
                    review.push(point.clone());
                }
            }
        }
        Ok(review)
    };
    let floor = crate::bsp_clearance::RouteChecker::for_part(&map.mesh, region.bsp_index)?;
    let player_starts = supported(starts)?.into_iter()
        .filter(|point| floor.verify_start(point.position.map(f64::from)).is_ok())
        .collect();
    let mut encounters = Vec::new();
    for (row, encounter) in map.encounters.iter().enumerate().take(128) {
        let Some(details) = &encounter.details else { continue; };
        const NOT_INITIALLY_CREATED: u32 = 1 << 0;
        const MANUAL_BSP: u32 = 1 << 6;
        let required_flags = NOT_INITIALLY_CREATED | MANUAL_BSP;
        if u32::from(details.flags) & required_flags != required_flags
            || details.manual_bsp_index != slot as i16 { continue; }
        let starts = details.squads.iter().flat_map(|squad| &squad.starting_locations)
            .map(|start| start.position).collect::<Vec<_>>();
        if starts.is_empty() || starts.len() > 1024 { continue; }
        let locations = maps::bsp_point_locations(path, map, &starts, Some(1.))?;
        if locations.iter().all(|location| location.bsps == [slot] &&
            (location.supports.iter().any(|hit| hit.bsp == slot) || location.ground.iter().any(|hit| hit.bsp == slot))) {
            encounters.push(point(row, encounter.name.clone(), starts[0]));
        }
    }
    Ok(ExtractionPoints {
        player_starts,
        weapons: supported(weapons)?,
        vehicles: supported(vehicles)?,
        equipment: supported(equipment)?,
        encounters,
        authored_vehicle_support: Vec::new(),
    })
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractionRowBinding {
    pub source_row: u16,
    pub compiled_row: u16,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractionBindings {
    pub region_id: String,
    pub bsp_index: usize,
    pub player_starts: Vec<ExtractionRowBinding>,
    pub weapons: Vec<ExtractionRowBinding>,
    pub vehicles: Vec<ExtractionRowBinding>,
}

fn pickup_namespace(path: &str) -> &str {
    let Some((prefix, rest)) = path.split_once('/') else { return path; };
    let Some(suffix) = prefix.strip_prefix("gspickup_") else { return path; };
    if matches!(suffix.len(), 8 | 17) && suffix.split('_').all(|id| id.len() == 8 && id.bytes().all(|byte| byte.is_ascii_hexdigit())) {
        pickup_namespace(rest)
    } else {
        path
    }
}

fn bind_extraction_rows(
    source: &[ExtractionPoint], compiled: &[ExtractionPoint], region: &LayoutRegion, asset_tag: bool,
) -> Vec<ExtractionRowBinding> {
    source.iter().filter_map(|point| {
        let expected = crate::bsp_assembly::transform(point.position.map(f64::from), region.translation, region.yaw_degrees);
        let mut matches = compiled.iter().filter(|candidate|
            candidate.team_index == point.team_index &&
            (!asset_tag || pickup_namespace(&candidate.label) == pickup_namespace(&point.label)) &&
            candidate.position.iter().zip(expected).all(|(axis, target)| (f64::from(*axis) - target).abs() <= 0.0002)
        );
        let candidate = matches.next()?;
        if matches.next().is_some() { return None; }
        Some(ExtractionRowBinding { source_row: point.row, compiled_row: candidate.row })
    }).collect()
}

/// This readback expects the transform in compiled-cache coordinates. Resolve
/// each stock point at its transformed pose and require one physical BSP owner.
/// Logical regions can share that physical slot.
pub fn review_compiled_extraction_bindings(
    region: &LayoutRegion, source: (&Path, &MapInspection), compiled: (&Path, &MapInspection), bsp_index: usize,
) -> Result<ExtractionBindings> {
    if compiled.1.header.version != 13 {
        return invalid("Compiled regional Extraction bindings require MCC13");
    }
    let original = review_extraction_points(region, source.0, source.1)?;
    let compiled_region = LayoutRegion {
        region_id: format!("{}:{bsp_index}", compiled.1.sha256), cache_sha256: compiled.1.sha256.clone(),
        cache_version: 13, bsp_index, translation: [0.; 3], yaw_degrees: 0., ..region.clone()
    };
    let target = read_supported_extraction_points(&compiled_region, compiled.0, compiled.1, false)?;
    Ok(ExtractionBindings {
        region_id: region.region_id.clone(),
        bsp_index,
        player_starts: bind_extraction_rows(&original.player_starts, &target.player_starts, region, false),
        weapons: bind_extraction_rows(&original.weapons, &target.weapons, region, true),
        vehicles: bind_extraction_rows(&original.vehicles, &target.vehicles, region, true),
    })
}


pub fn review_extraction_layout_region(
    region: &LayoutRegion,
    source_path: &Path,
    source: &MapInspection,
    cache: &Path,
    compiled: &MapInspection,
) -> Result<serde_json::Value> {
    let stock_starts = maps::scenario_region_starts(source_path, source)?;
    let positions = stock_starts.iter().map(|start| {
        crate::bsp_assembly::transform(start.position.map(f64::from), region.translation, region.yaw_degrees)
            .map(|value| value as f32)
    }).collect::<Vec<_>>();
    let mut owners = std::collections::BTreeMap::<u16, usize>::new();
    for chunk in positions.chunks(1024) {
        for point in maps::bsp_point_locations(cache, compiled, chunk, None)? {
            if let [owner] = point.bsps.as_slice() {
                *owners.entry(*owner).or_default() += 1;
            }
        }
    }
    let mut candidates = owners.into_iter().collect::<Vec<_>>();
    candidates.sort_unstable_by_key(|&(slot, count)| (std::cmp::Reverse(count), slot));
    let best = candidates.first().filter(|&&(_, count)|
        count * 2 > positions.len() && candidates.get(1).is_none_or(|other| other.1 != count));
    let Some(&(slot, _)) = best else {
        return Ok(serde_json::json!({"region":region,"issue":"Most transformed stock starts do not identify a single native owner"}));
    };
    let bindings = review_compiled_extraction_bindings(
        region, (source_path, source), (cache, compiled), usize::from(slot))?;
    let stock_starts = &stock_starts;
    let eligible = |team| bindings.player_starts.iter().filter(move |point| {
        matches!(stock_starts[usize::from(point.source_row)].team_index, -1)
            || stock_starts[usize::from(point.source_row)].team_index == team
    });
    let starts = eligible(0).find_map(|a| eligible(1).find(|b| b.compiled_row != a.compiled_row)
        .map(|b| [a.source_row, b.source_row]));
    let weapons = bindings.weapons.iter().map(|point| point.source_row).collect::<Vec<_>>();
    let vehicles = bindings.vehicles.iter().map(|point| point.source_row).collect::<Vec<_>>();
    let pool = starts.filter(|_| weapons.len() >= 3 && !vehicles.is_empty()).map(|player_starts|
        ExtractionPool { player_starts, weapons, vehicles, authored_vehicle_ids: vec![], authored_weapon_ids: vec![], authored_equipment_ids: vec![], equipment: vec![], encounters: vec![], quantities: None });
    Ok(serde_json::json!({"region":region,"bindings":bindings,"factionStarts":starts,"stockPool":pool}))
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractionStartClearance {
    pub bsp_index: u16,
    pub player_start: u16,
    pub position: [f32; 3],
    pub unsc: bool,
    pub covenant: bool,
}

pub fn review_extraction_start_clearance(
    path: &Path, map: &MapInspection, biped_tags: [&str; 2], points: &[[u16; 2]],
) -> Result<Vec<ExtractionStartClearance>> {
    let [unsc, covenant] = [maps::compiled_biped_standing_pill(path, map, biped_tags[0])?,
        maps::compiled_biped_standing_pill(path, map, biped_tags[1])?];
    let starts = maps::scenario_region_starts(path, map)?;
    if points.len() > starts.len() { return invalid("Extraction capsule review exceeds the native start roster"); }
    let mut checkers = std::collections::BTreeMap::new();
    let mut result = Vec::with_capacity(points.len());
    for &[bsp_index, player_start] in points {
        let row = starts.get(usize::from(player_start))
            .ok_or_else(|| crate::SparkError::Invalid("Extraction capsule review references an invalid start row".into()))?;
        if row.bsp_index >= 0 && row.bsp_index as u16 != bsp_index {
            return invalid("Extraction capsule review disagrees with the native start BSP");
        }
        let checker = match checkers.entry(bsp_index) {
            std::collections::btree_map::Entry::Occupied(entry) => entry.into_mut(),
            std::collections::btree_map::Entry::Vacant(entry) => entry.insert(
                crate::bsp_clearance::RouteChecker::for_part(&map.mesh, usize::from(bsp_index))?),
        };
        let point = row.position.map(f64::from);
        result.push(ExtractionStartClearance {
            bsp_index, player_start, position: row.position,
            unsc: matches!(row.team_index, -1 | 0) && checker.verify_biped_start(point, unsc).is_ok(),
            covenant: matches!(row.team_index, -1 | 1) && checker.verify_biped_start(point, covenant).is_ok(),
        });
    }
    Ok(result)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractionVehicleParking {
    pub position: [f64; 3],
    pub yaw: f64,
}

pub fn review_extraction_vehicle_parking(
    path: &Path, map: &MapInspection, regions: &[(u16, Vec<u16>)], radius: f64, resting_offset: f64,
) -> Result<Vec<Option<ExtractionVehicleParking>>> {
    if !radius.is_finite() || radius <= 0. || !resting_offset.is_finite() || resting_offset <= 0. {
        return invalid("Vehicle parking needs positive native envelope and resting dimensions");
    }
    let starts = maps::scenario_region_starts(path, map)?;
    let vehicles = maps::scenario_vehicles(path, map)?;
    let mut reserved = Vec::<[f64; 3]>::new();
    let mut result = Vec::with_capacity(regions.len());
    let mut checkers = BTreeMap::new();
    for (slot, rows) in regions {
        let checker = match checkers.entry(*slot) {
            std::collections::btree_map::Entry::Occupied(entry) => entry.into_mut(),
            std::collections::btree_map::Entry::Vacant(entry) => entry.insert(
                crate::bsp_clearance::RouteChecker::for_part(&map.mesh, usize::from(*slot))?),
        };
        let seeds = rows.iter().map(|&row| starts.get(usize::from(row))
            .map(|start| start.position.map(f64::from))
            .ok_or_else(|| crate::SparkError::Invalid("Vehicle parking references an invalid native start".into())))
            .collect::<Result<Vec<_>>>()?;
        let mut occupied = seeds.clone();
        occupied.extend(vehicles.iter().map(|row| row.position.map(f64::from)));
        occupied.extend(reserved.iter().copied());
        let pose = checker.suggest_vehicle_parking(&seeds, &occupied, radius, resting_offset)
            .map(|(position, yaw)| ExtractionVehicleParking { position, yaw });
        if let Some(pose) = &pose {
            let point = pose.position.map(|axis| axis as f32);
            let locations = maps::bsp_point_locations(path, map, &[point], None)?;
            if locations[0].bsps != [*slot] || !locations[0].supports.iter().any(|surface| surface.bsp == *slot) {
                result.push(None);
                continue;
            }
            reserved.push(pose.position);
        }
        result.push(pose);
    }
    Ok(result)
}

pub const REGIONAL_EXTRACTION_POOLS_FEATURE: &str = "extraction.regional_pools.v1";
pub const REGIONAL_EXTRACTION_QUANTITIES_FEATURE: &str = "extraction.regional_pools.v2";

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CompiledExtractionPool {
    region_id: String,
    bsp_index: u16,
    player_starts: [u16; 2],
    weapons: Vec<u16>,
    vehicles: Vec<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    quantities: Option<ExtractionQuantities>,
    #[serde(skip_serializing_if = "Option::is_none")]
    equipment: Option<Vec<u16>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    encounters: Option<Vec<u16>>,
}

impl CompiledExtractionPool {
    pub fn requires_quantities(&self) -> bool { self.quantities.is_some() }

    pub fn enable_quantities(&mut self) {
        if self.quantities.is_none() {
            self.quantities = Some(ExtractionQuantities::default());
            self.equipment = Some(Vec::new());
            self.encounters = Some(Vec::new());
        }
    }
}

fn selected_extraction_points(points: &[ExtractionPoint], rows: &[u16], region: &str, kind: &str) -> Result<Vec<ExtractionPoint>> {
    rows.iter().map(|row| points.iter().find(|point| point.row == *row).cloned().ok_or_else(||
        crate::SparkError::Invalid(format!("{region} {kind} row {row} is no longer supported by the source BSP"))))
        .collect()
}

fn compiled_extraction_rows(
    original: &[ExtractionPoint], compiled: &[ExtractionPoint], region: &LayoutRegion, kind: &str, asset_tag: bool,
    seen: &mut BTreeSet<u16>,
) -> Result<Vec<u16>> {
    let bindings = bind_extraction_rows(original, compiled, region, asset_tag);
    if bindings.len() != original.len() {
        let missing = original.iter().find(|point| !bindings.iter().any(|binding| binding.source_row == point.row))
            .map_or_else(String::new, |point| point.row.to_string());
        return invalid(format!("{} {kind} row {missing} has no unique compiled placement. Recheck the Atlas position and rebuild.", region.map_name));
    }
    bindings.into_iter().map(|binding| {
        if !seen.insert(binding.compiled_row) {
            return invalid(format!("{} {kind} shares compiled row {} with another pool", region.map_name, binding.compiled_row));
        }
        Ok(binding.compiled_row)
    }).collect()
}

fn extraction_native_region(region: &LayoutRegion, origin: Option<&LayoutRegion>) -> LayoutRegion {
    let Some(origin) = origin else { return region.clone(); };
    let delta = std::array::from_fn(|axis| region.translation[axis] - origin.translation[axis]);
    LayoutRegion {
        translation: crate::bsp_assembly::transform(delta, [0.; 3], -origin.yaw_degrees),
        yaw_degrees: region.yaw_degrees - origin.yaw_degrees,
        ..region.clone()
    }
}

/// Return support in the authored region at each vehicle pose, in input order.
pub fn review_extraction_vehicle_support(
    region: &LayoutRegion, origin: Option<&LayoutRegion>, path: &Path, source: &MapInspection,
    positions: &[[f32; 3]],
) -> Result<Vec<bool>> {
    if positions.len() > 1024 || positions.iter().flatten().any(|axis| !axis.is_finite()) {
        return invalid("Regional vehicle review exceeds the supported position bounds");
    }
    if positions.is_empty() { return Ok(Vec::new()); }
    let native = extraction_native_region(region, origin);
    let local = positions.iter().map(|point| {
        let relative = std::array::from_fn(|axis| f64::from(point[axis]) - native.translation[axis]);
        crate::bsp_assembly::transform(relative, [0.; 3], -native.yaw_degrees).map(|axis| axis as f32)
    }).collect::<Vec<_>>();
    Ok(maps::bsp_point_locations(path, source, &local, None)?.into_iter().map(|location| {
        location.bsps == [region.bsp_index as u16]
            && location.supports.iter().any(|surface| surface.bsp as usize == region.bsp_index)
    }).collect())
}

pub(crate) fn verify_authored_pickups(project: &crate::project::Project, path: &Path, map: &MapInspection) -> Result<usize> {
    let authored = project.scene.iter().filter_map(|object| {
        let binding = crate::native_asset_imports::find(project, object.source_model.as_ref()?)?;
        matches!(binding.tag_class.as_str(), "weap" | "eqip").then_some((object, binding))
    }).collect::<Vec<_>>();
    if authored.is_empty() { return Ok(0); }
    let rows = maps::scenario_netgame_pickups(path, map)?;
    let expected = authored.iter().map(|(object, binding)| {
        Ok((crate::native_asset_imports::netgame_collection_path(project, &object.id, binding)?, *object, *binding))
    }).collect::<Result<Vec<_>>>()?;
    let names = expected.iter().map(|(name, _, _)| name.clone()).collect::<BTreeSet<_>>();
    let collections = maps::native_item_collections(path, map, &names)?;
    let offset = rows.len().checked_sub(expected.len()).ok_or_else(|| crate::SparkError::Invalid("Compiled map omitted authored pickups".into()))?;
    for (row, (name, object, binding)) in rows[offset..].iter().zip(expected) {
        let item = crate::native_asset_imports::root_file(binding)?;
        let valid_collection = collections.get(&name).is_some_and(|collection|
            collection.permutations == vec![(1f32.to_bits(), item.to_ascii_lowercase())] && collection.spawn_seconds == 30);
        let facing = row.facing - object.rotation[0];
        if row.collection != name || !valid_collection || row.spawn_time != 30 || row.flags != 0
            || row.spawn_types != [12,0,0,0] || row.team_index != 0
            || row.position.iter().zip(object.position).any(|(actual, expected)| (actual - expected).abs() > 0.0002)
            || facing.sin().atan2(facing.cos()).abs() > 0.00002 {
            return invalid(format!("Compiled loot point {} differs from its reviewed native item or placement", object.name));
        }
    }
    Ok(authored.len())
}

/// Bind exact authored source rows to the exported scenario. Determine each
/// physical owner from the compiled geometry so merged logical regions can
/// share a BSP and reviewed same-slot replacements keep their native index.
pub fn compiled_extraction_pools(
    project: &crate::project::Project,
    output: &Path,
    compiled: &MapInspection,
    mut source_for: impl FnMut(&LayoutRegion) -> Result<(PathBuf, std::sync::Arc<MapInspection>)>,
) -> Result<Vec<CompiledExtractionPool>> {
    let Some(layout) = &project.megaworld_layout else { return Ok(Vec::new()); };
    if layout.extraction.is_empty() { return Ok(Vec::new()); }
    layout.validate()?;
    if compiled.header.version != 13 || compiled.header.scenario_type != 1 || compiled.header.extended
        || layout.extraction.len() > 64
    {
        return invalid("Regional Extraction pools need a native MCC13 multiplayer export and at most 64 logical regions");
    }
    let origin = project.inherited_bsp_connections.iter()
        .chain(project.bsp_assembly.as_ref())
        .find_map(|plan| plan.atlas_origin.as_ref());
    let mut targets = BTreeMap::<u16, ExtractionPoints>::new();
    let mut result = Vec::with_capacity(layout.extraction.len());
    let (mut seen_starts, mut seen_weapons, mut seen_vehicles) = (BTreeSet::new(), BTreeSet::new(), BTreeSet::new());
    let mut seen_encounters = BTreeSet::new();
    for region in &layout.regions {
        let Some(pool) = layout.extraction.get(&region.region_id) else { continue; };
        let (path, source) = source_for(region)?;
        crate::reject_links(&path)?;
        if maps::hash_file(&path)? != region.cache_sha256 {
            return invalid(format!("{} source cache changed since the pool was authored", region.map_name));
        }
        let original = review_extraction_points(region, &path, &source)?;
        let starts = selected_extraction_points(&original.player_starts, &pool.player_starts, &region.map_name, "player start")?;
        if ![0, 1].into_iter().all(|team| starts.iter().any(|start| matches!(start.team_index, Some(-1)) || start.team_index == Some(team))) {
            return invalid(format!("{} needs an Extraction start for both UNSC and Covenant. Choose a start usable by either faction or one for each faction.", region.map_name));
        }
        let weapons = selected_extraction_points(&original.weapons, &pool.weapons, &region.map_name, "weapon")?;
        let vehicles = selected_extraction_points(&original.vehicles, &pool.vehicles, &region.map_name, "vehicle")?;
        let equipment = selected_extraction_points(&original.equipment, &pool.equipment, &region.map_name, "equipment")?;
        let encounters = selected_extraction_points(&original.encounters, &pool.encounters, &region.map_name, "encounter")?;
        let native_region = extraction_native_region(region, origin);
        let authored_vehicles = pool.authored_vehicle_ids.iter().map(|id| {
            let placement = project.scene.iter().find(|object| &object.id == id)
                .filter(|object| object.visible && object.scale == [1.; 3] && object.source_offset.is_none()
                    && object.rotation_offset.is_none() && object.asset_id.is_none())
                .ok_or_else(|| crate::SparkError::Invalid(format!("{} pool vehicle is missing or no longer an unchanged native placement", region.map_name)))?;
            let binding = placement.source_model.as_ref()
                .and_then(|model| crate::native_asset_imports::find(project, model))
                .filter(|binding| binding.tag_class == "vehi")
                .ok_or_else(|| crate::SparkError::Invalid(format!("{} pool vehicle has no verified native vehicle tag", region.map_name)))?;
            Ok((placement.position, crate::native_asset_imports::root_file(binding)?))
        }).collect::<Result<Vec<_>>>()?;
        let pickup = |id: &String, class: &str| {
            let object = project.scene.iter().find(|object| &object.id == id)
                .filter(|object| crate::native_asset_imports::allowed_addition(project, object, &source))
                .ok_or_else(|| crate::SparkError::Invalid(format!("{} has a missing or unsupported loot placement", region.map_name)))?;
            let binding = object.source_model.as_ref().and_then(|model| crate::native_asset_imports::find(project, model))
                .filter(|binding| binding.tag_class == class)
                .ok_or_else(|| crate::SparkError::Invalid(format!("{} has a loot placement with the wrong native class", region.map_name)))?;
            Ok((object.position, crate::native_asset_imports::netgame_collection_path(project, id, binding)?))
        };
        let authored_weapons = pool.authored_weapon_ids.iter().map(|id| pickup(id, "weap")).collect::<Result<Vec<_>>>()?;
        let authored_equipment = pool.authored_equipment_ids.iter().map(|id| pickup(id, "eqip")).collect::<Result<Vec<_>>>()?;
        let authored_positions = authored_vehicles.iter().chain(&authored_weapons).chain(&authored_equipment)
            .map(|(point, _)| *point).collect::<Vec<_>>();
        if review_extraction_vehicle_support(region, origin, &path, &source, &authored_positions)?.contains(&false) {
            return invalid(format!("{} has an authored vehicle or loot point outside its supported source region", region.map_name));
        }
        if maps::hash_file(&path)? != region.cache_sha256 {
            return invalid(format!("{} source cache changed during pool readback", region.map_name));
        }
        let poses = starts.iter().chain(&weapons).chain(&vehicles).chain(&equipment).map(|point|
            crate::bsp_assembly::transform(point.position.map(f64::from), native_region.translation, native_region.yaw_degrees)
                .map(|axis| axis as f32))
            .chain(authored_positions).collect::<Vec<_>>();
        let mut occupied = BTreeSet::new();
        for position in &poses[starts.len()..] {
            // Normalize signed zero so equal native coordinates share a key.
            let key = position.map(|axis| if axis == 0. { 0 } else { axis.to_bits() });
            if !occupied.insert(key) {
                return invalid(format!("{} needs separate compiled weapon and vehicle points", region.map_name));
            }
        }
        let mut owner = None;
        for chunk in poses.chunks(1024) {
            for location in maps::bsp_point_locations(output, compiled, chunk, None)? {
                let [slot] = location.bsps.as_slice() else {
                    return invalid(format!("{} pool has a point without a unique compiled BSP owner", region.map_name));
                };
                if *slot >= 16 || owner.is_some_and(|owner| owner != *slot) {
                    return invalid(format!("{} pool points must share one supported compiled BSP", region.map_name));
                }
                owner = Some(*slot);
            }
        }
        let bsp_index = owner.ok_or_else(|| crate::SparkError::Invalid("Extraction pool has no compiled points".into()))?;
        let target = match targets.entry(bsp_index) {
            std::collections::btree_map::Entry::Occupied(entry) => entry.into_mut(),
            std::collections::btree_map::Entry::Vacant(entry) => {
                let compiled_region = LayoutRegion {
                    region_id: format!("{}:{bsp_index}", compiled.sha256), cache_sha256: compiled.sha256.clone(),
                    cache_version: 13, bsp_index: usize::from(bsp_index), ..native_region.clone()
                };
                entry.insert(read_supported_extraction_points(&compiled_region, output, compiled, false)?)
            }
        };
        let start_rows = compiled_extraction_rows(&starts, &target.player_starts, &native_region, "player start", false, &mut seen_starts)?;
        let mut vehicle_rows = compiled_extraction_rows(&vehicles, &target.vehicles, &native_region, "vehicle", true, &mut seen_vehicles)?;
        for (position, tag) in authored_vehicles {
            let mut matches = target.vehicles.iter().filter(|point| point.label.eq_ignore_ascii_case(&tag)
                && point.position.iter().zip(position).all(|(actual, expected)| (actual - expected).abs() <= 0.0002));
            let Some(point) = matches.next() else {
                return invalid(format!("{} authored pool vehicle is missing from the compiled map. Rebuild this project before exporting.", region.map_name));
            };
            if matches.next().is_some() || !seen_vehicles.insert(point.row) {
                return invalid(format!("{} authored pool vehicle matches ambiguous or shared compiled rows", region.map_name));
            }
            vehicle_rows.push(point.row);
        }
        let mut weapon_rows = compiled_extraction_rows(&weapons, &target.weapons, &native_region, "weapon", true, &mut seen_weapons)?;
        let mut equipment_rows = compiled_extraction_rows(&equipment, &target.equipment, &native_region, "equipment", true, &mut seen_weapons)?;
        let encounter_rows = compiled_extraction_rows(&encounters, &target.encounters, &native_region, "encounter", true, &mut seen_encounters)?;
        for (points, authored, weapon) in [(&target.weapons, authored_weapons, true), (&target.equipment, authored_equipment, false)] {
            for (position, tag) in authored {
                let mut matches = points.iter().filter(|point| point.label.replace('\\', "/").eq_ignore_ascii_case(&tag)
                    && point.position.iter().zip(position).all(|(actual, expected)| (actual - expected).abs() <= 0.0002));
                let Some(point) = matches.next() else {
                    return invalid(format!("{} authored loot is missing from the compiled map. Rebuild before exporting.", region.map_name));
                };
                if matches.next().is_some() || !seen_weapons.insert(point.row) {
                    return invalid(format!("{} authored loot matches ambiguous or shared compiled rows", region.map_name));
                }
                if weapon { weapon_rows.push(point.row); }
                else if pool.quantities.is_some() { equipment_rows.push(point.row); }
            }
        }
        result.push(CompiledExtractionPool {
            region_id: native_region.region_id.clone(), bsp_index,
            player_starts: [start_rows[0], start_rows[1]],
            weapons: weapon_rows,
            vehicles: vehicle_rows,
            quantities: pool.quantities,
            equipment: pool.quantities.map(|_| equipment_rows),
            encounters: pool.quantities.map(|_| encounter_rows),
        });
    }
    if seen_weapons.iter().chain(&seen_vehicles).any(|row| *row >= 1024) {
        return invalid("A compiled weapon or vehicle row exceeds Forerunner's regional pool table");
    }
    Ok(result)
}

impl Layout {
    pub fn requires_regional_extraction(&self) -> bool {
        self.has_authored_loot() || self.extraction.values().any(|pool| pool.quantities.is_some())
    }

    pub fn has_authored_loot(&self) -> bool {
        self.extraction.values().any(|pool| !pool.authored_weapon_ids.is_empty() || !pool.authored_equipment_ids.is_empty())
    }
    pub fn connection(&self, base: &str, donor: &str) -> Result<(&LayoutRegion, &LayoutRegion)> {
        let (a, b) = self.retained_connection(base, donor)?;
        if a.underground != b.underground && surface_access_for(a, b).is_none() {
            return invalid("Choose an authored surface access for the underground region");
        }
        Ok((a, b))
    }

    // Older compiled connections may predate explicit surface access. Their
    // frozen frame is still checked when reviewing their original geometry.
    pub(crate) fn retained_connection(&self, base: &str, donor: &str) -> Result<(&LayoutRegion, &LayoutRegion)> {
        self.validate()?;
        let find = |id| self.regions.iter().find(|region| region.region_id == id)
            .ok_or_else(|| crate::SparkError::Invalid("Save both Atlas regions before preparing a connection".into()));
        let (a, b) = (find(base)?, find(donor)?);
        if a.campaign || b.campaign {
            return invalid("A complete campaign requires a native world connection before it can join this layout");
        }
        if a.sky != b.sky {
            return invalid("Sky regions at a different elevation need a separately authored aircraft route");
        }
        if surface_access_for(a, b).is_some() {
            return Ok((a, b));
        }
        let (Some([aq, ar]), Some([bq, br])) = (a.hex_slot, b.hex_slot) else {
            return invalid("Arrange the saved regions in the hex cluster first");
        };
        let (q, r) = (bq-aq, br-ar);
        if q.abs().max(r.abs()).max((q+r).abs()) != 1 {
            return invalid("Choose adjacent saved Atlas regions");
        }
        Ok((a, b))
    }

    pub fn validate(&self)->Result<()> {
        const MAX_ATLAS_REGIONS: usize = 128;
        if self.schema_version != 1 || self.regions.len() > MAX_ATLAS_REGIONS {
            return invalid("Atlas layout supports schema 1 and up to 128 region plans");
        }
        let mut seen=BTreeSet::new();
        let mut slots=BTreeSet::new();
        let mut campaign_frames = BTreeMap::new();
        for r in &self.regions {
            if r.campaign {
                let frame = (r.map_name.as_str(), r.translation, r.yaw_degrees, r.sky, r.underground);
                if r.cache_version != 13 || r.hex_slot.is_some() || r.surface_access.is_some()
                    || campaign_frames.insert(&r.cache_sha256, frame).is_some_and(|old| old != frame)
                {
                    return invalid("Keep all BSPs of the original campaign in the same map frame");
                }
            }
            if r.sky && r.underground {
                return invalid("A region can be in the sky or underground, never both");
            }
            if r.hex_slot.is_some_and(|slot| slot.iter().any(|axis| !(-63..=63).contains(axis)) || !slots.insert(slot)) {
                return invalid("Atlas hex slots are out of range or duplicated");
            }
            if r.cache_sha256.len()!=64||!r.cache_sha256.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
                ||r.region_id!=format!("{}:{}",r.cache_sha256,r.bsp_index)||!seen.insert(&r.region_id)
                ||r.bsp_index>=64||![5,6,7,13,609].contains(&r.cache_version) {
                return invalid("Atlas region identity is invalid or duplicated");
            }
            if [&r.map_name,&r.bsp_name].iter().any(|s|s.is_empty()||s.len()>512||s.chars().any(char::is_control)) {
                return invalid("Atlas region labels are invalid");
            }
            if r.minimum.iter().chain(&r.maximum).chain(&r.translation).any(|n|!n.is_finite()||n.abs()>1_000_000.)
                ||!r.yaw_degrees.is_finite()||r.yaw_degrees.abs()>360_000.
                ||(0..3).any(|a|r.minimum[a]>r.maximum[a]) {
                return invalid("Atlas layout has invalid bounds or transform");
            }
        }
        let mut authored_vehicle_ids = BTreeSet::new();
        for (id, pool) in &self.extraction {
            let region = self.regions.iter().find(|row| &row.region_id == id)
                .ok_or_else(|| crate::SparkError::Invalid("Extraction pool refers to a removed Atlas region".into()))?;
            if region.campaign { return invalid("Atlas campaign plans cannot contain Extraction pools"); }
            pool.validate(region.cache_version)?;
            if pool.authored_vehicle_ids.iter().chain(&pool.authored_weapon_ids).chain(&pool.authored_equipment_ids)
                .any(|id| !authored_vehicle_ids.insert(id)) {
                return invalid("An authored placement can belong to only one Extraction pool");
            }
        }
        for room in &self.regions {
            let Some(access) = &room.surface_access else { continue; };
            if !room.underground
                || !access.roof_clearance.is_finite()
                || !(0.1..=64.).contains(&access.roof_clearance)
                || !(-180. ..=180.).contains(&access.heading_degrees)
                || !self.regions.iter().any(|surface|
                    surface.region_id == access.surface_region_id && !surface.underground && !surface.sky)
            {
                return invalid("Underground access needs an existing surface, valid roof clearance and passage heading");
            }
        }
        Ok(())
    }
}

pub fn surface_access_for<'a>(a: &'a LayoutRegion, b: &'a LayoutRegion) -> Option<(&'a LayoutRegion, &'a LayoutRegion, &'a SurfaceAccess)> {
    if a.sky || b.sky { return None; }
    let (surface, room) = match (a.underground, b.underground) {
        (false, true) => (a, b),
        (true, false) => (b, a),
        _ => return None,
    };
    room.surface_access.as_ref().filter(|access| access.surface_region_id == surface.region_id)
        .map(|access| (surface, room, access))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BurialReview {
    pub footprint_area: f64,
    pub uncovered_area: f64,
    pub roof_z: f64,
    pub cover_z: Option<f64>,
    pub suggested_translation_z: Option<f64>,
}

/// Review the whole projected roof rectangle against actual upward-facing
/// native collision surfaces. This is cover geometry, separate from checking
/// the doorway, interior clearances, or terrain between the two layers.
pub fn review_burial(
    surface: &LayoutRegion, interior: &LayoutRegion,
    surface_cache: (&Path, &MapInspection), interior_cache: (&Path, &MapInspection),
    clearance: f64,
) -> Result<BurialReview> {
    let checked_mesh = |region: &LayoutRegion, (path, map): (&Path, &MapInspection)| -> Result<_> {
        if map.sha256 != region.cache_sha256 || map.header.version != region.cache_version {
            return invalid("The owned source differs from the saved Atlas region. Rebind its original cache.");
        }
        let (mesh, faces) = maps::collision_source(path, map)?;
        let part = mesh.parts.get(region.bsp_index).ok_or_else(||
            crate::SparkError::Invalid("The saved Atlas BSP is unavailable in its source.".into()))?;
        let mut low = [f64::INFINITY; 3];
        let mut high = [f64::NEG_INFINITY; 3];
        for &index in &mesh.indices[part.index_start..part.index_start + part.index_count] {
            for axis in 0..3 {
                let coordinate = f64::from(mesh.positions[index as usize * 3 + axis]);
                low[axis] = low[axis].min(coordinate);
                high[axis] = high[axis].max(coordinate);
            }
        }
        if part.index_count == 0 || (0..3).any(|axis|
            (low[axis]-region.minimum[axis]).abs() > 0.002 || (high[axis]-region.maximum[axis]).abs() > 0.002) {
            return invalid("The saved Atlas bounds differ from native collision. Re-add this region from its owned source.");
        }
        Ok((mesh, faces))
    };
    checked_mesh(interior, interior_cache)?;
    let (mesh, faces) = checked_mesh(surface, surface_cache)?;
    review_burial_geometry(surface, interior, &mesh, &faces, clearance)
}

fn review_burial_geometry(
    surface: &LayoutRegion, interior: &LayoutRegion, mesh: &MeshData,
    faces: &[maps::CollisionFace], clearance: f64,
) -> Result<BurialReview> {
    use manifold_rust::{cross_section::CrossSection, linalg::Vec2};
    if surface.underground || !interior.underground || surface.region_id == interior.region_id
        || !clearance.is_finite() || !(0.1..=64.).contains(&clearance) {
        return invalid("Choose different surface and underground regions and a roof clearance from 0.1 to 64 world units.");
    }
    let left = interior.minimum[0];
    let bottom = interior.minimum[1];
    let width = interior.maximum[0] - left;
    let length = interior.maximum[1] - bottom;
    if width <= 0. || length <= 0. {
        return invalid("The underground source has no roof footprint to review.");
    }

    let rotate = |[x, y]: [f64; 2], (sin, cos): (f64, f64)| [x * cos - y * sin, x * sin + y * cos];
    let basis = (surface.yaw_degrees - interior.yaw_degrees).to_radians().sin_cos();
    let offset = rotate([surface.translation[0] - interior.translation[0],
        surface.translation[1] - interior.translation[1]], (-interior.yaw_degrees).to_radians().sin_cos());
    let geometry = &mesh.parts[surface.bsp_index];
    let mut triangles = Vec::new();
    let mut lowest = f64::INFINITY;
    let mut highest = f64::NEG_INFINITY;

    let range = geometry.index_start..geometry.index_start + geometry.index_count;
    for (face, indices) in faces[range.start / 3..range.end / 3].iter().zip(mesh.indices[range].chunks_exact(3)) {
        // Match the native entrance selector: invisible/no-material boundary
        // planes can seal the map, but they are not a terrain roof.
        if face.shader.is_none() || face.flags & 2 != 0 {
            continue;
        }
        let triangle: [[f64; 3]; 3] = std::array::from_fn(|vertex| {
            let index = indices[vertex] as usize * 3;
            let [x,y,z] = [mesh.positions[index], mesh.positions[index + 1], mesh.positions[index + 2]].map(f64::from);
            let [x,y] = rotate([x,y], basis);
            [x + offset[0] - left, y + offset[1] - bottom, z + surface.translation[2]]
        });
        if triangle.iter().all(|p| p[0] < 0.) || triangle.iter().all(|p| p[0] > width)
            || triangle.iter().all(|p| p[1] < 0.) || triangle.iter().all(|p| p[1] > length) {
            continue;
        }
        let a: [f64;3] = std::array::from_fn(|axis| triangle[1][axis] - triangle[0][axis]);
        let b: [f64;3] = std::array::from_fn(|axis| triangle[2][axis] - triangle[0][axis]);
        let cross = [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
        // A visible cliff can cover a room even when its slope is too steep
        // for an entrance. Native construction checks walking surfaces separately.
        if cross[2] <= 1e-10 {
            continue;
        }
        for point in &triangle {
            lowest = lowest.min(point[2]);
            highest = highest.max(point[2]);
        }
        triangles.push(triangle);
    }
    let footprint = CrossSection::square_vec2(Vec2::new(width, length), false);
    let exposed_area = |floor_z: f64| -> f64 {
        let covers = triangles.iter().filter_map(|triangle| {
            let mut polygon = Vec::with_capacity(4);
            let mut previous = triangle[2];
            for &point in triangle {
                if (previous[2] >= floor_z) != (point[2] >= floor_z) {
                    let mix = (floor_z - previous[2]) / (point[2] - previous[2]);
                    polygon.push(Vec2::new(previous[0] + (point[0] - previous[0])*mix,
                        previous[1] + (point[1] - previous[1])*mix));
                }
                if point[2] >= floor_z {
                    polygon.push(Vec2::new(point[0],point[1]));
                }
                previous = point;
            }
            (polygon.len() >= 3).then_some(polygon)
        }).collect();
        footprint.difference(&CrossSection::new(covers)).area()
    };

    const NUMERIC_AREA: f64 = 1e-6;
    let roof_z = interior.maximum[2] + interior.translation[2];
    let uncovered_area = exposed_area(roof_z + clearance);
    let cover_z = (!triangles.is_empty() && exposed_area(lowest) <= NUMERIC_AREA).then(|| {
        while highest - lowest > 0.01 {
            let middle = (lowest + highest) / 2.;
            if exposed_area(middle) <= NUMERIC_AREA { lowest = middle; } else { highest = middle; }
        }
        lowest
    });
    Ok(BurialReview {
        footprint_area: footprint.area(), uncovered_area, roof_z, cover_z,
        suggested_translation_z: cover_z.filter(|_| uncovered_area > NUMERIC_AREA)
            .map(|z| z - clearance - interior.maximum[2]),
    })
}

pub fn regions(path:&Path,runtime:&str,i:&MapInspection,mesh:&MeshData)->Result<Vec<Region>>{
    let mut out=vec![];
    for (index,part) in mesh.parts.iter().enumerate(){
        let ids=mesh.indices.get(part.index_start..part.index_start.checked_add(part.index_count).ok_or_else(||crate::SparkError::Invalid("Atlas index range overflow".into()))?).ok_or_else(||crate::SparkError::Invalid("Atlas collision range invalid".into()))?;
        if ids.len()%3!=0{return invalid("Atlas collision is not a triangle list");}
        let mut low=[f32::INFINITY;3];let mut high=[f32::NEG_INFINITY;3];
        let mut vertices=BTreeMap::new();let mut edges=BTreeMap::<(usize,usize),usize>::new();let mut degenerate=0;
        for tri in ids.chunks_exact(3){let mut welded=[0;3];let mut p=[[0f32;3];3];
            for k in 0..3{let start=(tri[k] as usize).checked_mul(3).ok_or_else(||crate::SparkError::Invalid("Atlas vertex overflow".into()))?;p[k]=mesh.positions.get(start..start+3).ok_or_else(||crate::SparkError::Invalid("Atlas vertex outside source".into()))?.try_into().unwrap();
                if p[k].iter().any(|v|!v.is_finite()){return invalid("Atlas has nonfinite source coordinates");}
                for a in 0..3{low[a]=low[a].min(p[k][a]);high[a]=high[a].max(p[k][a]);}
                let key=p[k].map(|v|if v==0.{0}else{v.to_bits()});let next=vertices.len();welded[k]=*vertices.entry(key).or_insert(next);
            }
            let u=std::array::from_fn::<_,3,_>(|a|p[1][a] as f64-p[0][a] as f64);let v=std::array::from_fn::<_,3,_>(|a|p[2][a] as f64-p[0][a] as f64);
            if [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]].iter().map(|x|x*x).sum::<f64>()<1e-16{degenerate+=1;}
            for (a,b) in [(0,1),(1,2),(2,0)]{let x=welded[a];let y=welded[b];*edges.entry((x.min(y),x.max(y))).or_default()+=1;}
        }
        if ids.is_empty(){low=[0.;3];high=[0.;3];}
        let ranges=i.render_mesh.as_ref().map(|m|m.material_ranges.iter().filter(|r|r.bsp_index==index).collect::<Vec<_>>()).unwrap_or_default();
        let mut shaders=BTreeSet::new();let mut missing=BTreeSet::new();
        for r in &ranges{if let Some(tag)=i.tags.iter().find(|t|t.id==r.shader_tag_id){shaders.insert(format!("{} · {}",tag.class,tag.path));}else{missing.insert(r.shader_tag_id);}}
        out.push(Region{id:format!("{}:{index}",i.sha256),map_name:i.header.name.clone(),scenario:i.scenario_path.clone(),bsp_name:part.name.clone(),bsp_index:index,cache_sha256:i.sha256.clone(),cache_version:i.header.version,scenario_type:i.header.scenario_type,coordinates:"Halo native Z-up world units".into(),minimum:low,maximum:high,collision_triangles:ids.len()/3,collision_vertices:vertices.len(),render_triangles:ranges.iter().map(|r|r.index_count/3).sum(),boundary_edges:edges.values().filter(|n|**n==1).count(),nonmanifold_edges:edges.values().filter(|n|**n>2).count(),degenerate_triangles:degenerate,shaders:shaders.into_iter().collect(),missing_shader_references:missing.len(),source_paths:vec![path.into()],runtimes:vec![runtime.into()],translation:[0.;3],yaw_degrees:0.});
    }Ok(out)
}
/// Exact duplicate caches are decoded once. A cache miss still verifies the
/// complete file hash before reusing a prior decoded metadata record.
pub fn inventory(inputs:&[(PathBuf,String)],previous:Option<&Atlas>)->Result<Atlas>{
    if inputs.len()>256{return invalid("Atlas accepts at most 256 owned caches per scan");}
    let start=Instant::now();let mut atlas=Atlas{schema_version:1,limitations:vec!["Atlas topology is source collision metadata, not native rebuild or gameplay acceptance.".into(),"A scenario's BSP references load separately. Megaworld connections require one physically merged resident BSP.".into(),"Shaders are recorded by native identity; their complete editable tag dependency closure is rechecked by the native compiler.".into()],..Default::default()};
    let mut decoded=BTreeSet::new();
    for (path,runtime) in inputs{let now=Instant::now();let bytes=std::fs::metadata(path).map(|m|m.len()).unwrap_or(0);let mut record=CacheRecord{path:path.clone(),runtime:runtime.clone(),sha256:None,bytes,regions:0,error:None,elapsed_ms:0};
        let result=(||->Result<()> {
            crate::reject_links(path)?;let (header,bytes,sha)=maps::read_original_cache_snapshot(path)?;record.sha256=Some(sha.clone());
            if !decoded.contains(&sha){
                let retained=previous.filter(|a|a.schema_version==1).map(|a|a.regions.iter().filter(|r|r.cache_sha256==sha).cloned().collect::<Vec<_>>()).unwrap_or_default();
                if !retained.is_empty(){atlas.regions.extend(retained.into_iter().map(|mut r|{r.source_paths=vec![path.clone()];r.runtimes=vec![runtime.clone()];r}));}else{
                    let bytes=maps::normalize_cache_snapshot(&header,bytes)?;
                    let i=maps::inspect_snapshot(path,path.parent(),header.clone(),&bytes,sha.clone(),false)?;
                    if ![0,1].contains(&i.header.scenario_type){return invalid("Not an original campaign/multiplayer scenario");}
                    let (mesh,_)=maps::collision_snapshot(&header,&bytes,&i)?;atlas.regions.extend(regions(path,runtime,&i,&mesh)?);
                }
                decoded.insert(sha.clone());
            }
            for r in atlas.regions.iter_mut().filter(|r|r.cache_sha256==sha){record.regions+=1;if !r.source_paths.contains(path){r.source_paths.push(path.clone());}if !r.runtimes.contains(runtime){r.runtimes.push(runtime.clone());}}
            Ok(())
        })();if let Err(e)=result{record.error=Some(e.to_string());}record.elapsed_ms=now.elapsed().as_millis() as u64;atlas.caches.push(record);
    }
    atlas.elapsed_ms=start.elapsed().as_millis() as u64;Ok(atlas)
}
#[cfg(test)]mod tests{
    #[test]
    #[ignore = "Requires the private c0837526 MegaWorld cache and matching mode"]
    fn installed_nineteen_region_atlas() {
        let path = std::path::PathBuf::from(std::env::var_os("SPARK_MEGAWORLD_FIXTURE").unwrap());
        let mode: serde_json::Value = serde_json::from_slice(
            &std::fs::read(path.with_extension("spark-mode.json")).unwrap()).unwrap();
        let atlas = super::inventory(&[(path, "Forerunner".into())], None).unwrap();
        let cache = &atlas.caches[0];
        assert_eq!(cache.error, None);
        let sha = "c0837526cf79f22fd590c6afde2f0e59b1fae4f4087bc84404d52613e27f5400";
        assert_eq!(cache.sha256.as_deref(), Some(sha));
        assert_eq!(mode["cacheSha256"],sha);
        let pools = mode["extractionPools"].as_array().unwrap();
        assert_eq!(pools.len(),19);
        // Region identities are distinct from physical BSP slots. The core is
        // merged, while the outer playable regions alternate with connectors.
        assert_eq!(atlas.regions.len(),14);
        let mut ids=std::collections::BTreeSet::new();
        let mut slots=[0;14];
        for pool in pools {
            assert!(ids.insert(pool["regionId"].as_str().unwrap()));
            slots[pool["bspIndex"].as_u64().unwrap() as usize]+=1;
        }
        assert_eq!(slots,[12,1,0,1,0,1,0,1,0,1,0,1,0,1]);
        for (index, region) in atlas.regions.iter().enumerate() {
            assert_eq!(region.bsp_index,index);
            assert!(region.collision_triangles>0 && region.render_triangles>0, "{}",region.bsp_name);
            assert!(region.minimum.iter().zip(region.maximum).all(|(&low,high)|low.is_finite() && high.is_finite() && high>low));
            println!("BSP {} {} collision {} render {} missing shaders {}",index,region.bsp_name,
                region.collision_triangles,region.render_triangles,region.missing_shader_references);
        }
    }

    #[test]
    fn rejects_conflicting_atlas_extraction_rows() {
        let mut pool = ExtractionPool { player_starts: [1, 2], weapons: vec![3, 5, 9], vehicles: vec![4], authored_vehicle_ids: vec![], authored_weapon_ids: vec![], authored_equipment_ids: vec![], equipment: vec![], encounters: vec![], quantities: None };
        assert!(pool.validate(609).is_ok());
        pool.weapons.pop();
        pool.authored_weapon_ids.push(uuid::Uuid::new_v4().to_string());
        assert!(pool.validate(609).is_ok());
        pool.authored_equipment_ids = pool.authored_weapon_ids.clone();
        assert!(pool.validate(609).is_err());
        pool.authored_equipment_ids.clear();
        pool.player_starts = [1, 1];
        assert!(pool.validate(609).is_err());
        pool.player_starts = [1, 2];
        pool.weapons = vec![3, 3, 9];
        assert!(pool.validate(609).is_err());
        pool.weapons = vec![3, 5, 9];
        pool.vehicles.clear();
        assert!(pool.validate(609).is_err());
    }

    #[test]
    fn binds_compiled_start_by_faction_even_at_a_shared_position() {
        let region = LayoutRegion {
            region_id: "fixture".into(), cache_sha256: "a".repeat(64),
            cache_version: 609, bsp_index: 0, map_name: "fixture".into(),
            bsp_name: "fixture".into(), minimum: [0.; 3], maximum: [4.; 3],
            translation: [2., 1., 0.], yaw_degrees: 0.,
            hex_slot: None, underground: false, sky: false, campaign: false, surface_access: None,
        };
        let start = |row, team_index, position| ExtractionPoint {
            row, team_index: Some(team_index), position, label: String::new(),
        };
        let source = [start(0, 0, [0.; 3])];
        let wrong_team = start(7, 1, [2., 1., 0.]);
        let right_team = start(8, 0, [2., 1., 0.]);
        assert!(bind_extraction_rows(&source, &[wrong_team.clone()], &region, false).is_empty());
        let bindings = bind_extraction_rows(&source, &[wrong_team, right_team], &region, false);
        assert_eq!(bindings.len(), 1);
        assert_eq!(bindings[0].compiled_row, 8);
    }

    #[test]
    #[ignore = "requires owned Timberland and released MegaWorld"]
    fn verifies_authored_vehicle_pool_against_native_rows() {
        let stock = PathBuf::from(std::env::var_os("SPARK_REVIEW_STOCK_TIMBERLAND").unwrap());
        let output = PathBuf::from(std::env::var_os("SPARK_ATLAS_COMPILED").unwrap());
        let source = std::sync::Arc::new(maps::inspect_map(&stock, stock.parent()).unwrap());
        let compiled = maps::inspect_map(&output, None).unwrap();
        let region = LayoutRegion {
            region_id: format!("{}:0", source.sha256), cache_sha256: source.sha256.clone(),
            cache_version: 609, bsp_index: 0, map_name: "timberland".into(),
            bsp_name: source.mesh.parts[0].name.clone(), minimum: [0.; 3], maximum: [0.; 3],
            translation: [0.; 3], yaw_degrees: 0., hex_slot: None, underground: false, sky: false, campaign: false, surface_access: None,
        };
        let bindings = review_compiled_extraction_bindings(&region, (&stock, &source), (&output, &compiled), 0).unwrap();
        let expected = bindings.vehicles[0].compiled_row;
        // Use a known native row to exercise exact readback without changing Latest.
        let native = maps::scenario_vehicles(&output, &compiled).unwrap().remove(expected as usize);
        let mut shifted = region.clone();
        shifted.translation = [17., -11., 3.];
        shifted.yaw_degrees = 90.;
        let world = crate::bsp_assembly::transform(native.position.map(f64::from), shifted.translation, shifted.yaw_degrees)
            .map(|coordinate| coordinate as f32);
        assert_eq!(review_extraction_vehicle_support(&shifted, Some(&region), &stock, &source, &[world, [4000.; 3]]).unwrap(),
            [true, false]);
        let path = native.tag.unwrap().strip_suffix(".vehicle").unwrap().to_owned();
        let id = uuid::Uuid::new_v4().to_string();
        let mut project = crate::project::Project::new("Verified editor vehicle pool");
        let model = maps::SourceModelReference {
            pickup: None,
            project_id: project.id.clone(), source_sha256: source.sha256.clone(), tag_id: 0,
            path: path.clone(), class: "vehi".into(),
        };
        project.native_asset_imports.push(crate::native_asset_imports::Binding {
            id: uuid::Uuid::new_v4().to_string(), source_project_id: model.project_id.clone(),
            source_sha256: source.sha256.clone(), tag_id: 0, tag_class: "vehi".into(),
            tag_path: path.clone(), native_path: path, receipt_sha256: "0".repeat(64), file_count: 1,
        });
        project.scene.push(maps::SceneObject {
            id: id.clone(), name: "Pool vehicle".into(), kind: "Vehicle".into(), tag_id: None,
            position: native.position, rotation: native.rotation, scale: [1.; 3], visible: true,
            source_offset: None, rotation_offset: None, asset_id: None, source_model: Some(model),
        });
        project.megaworld_layout = Some(Layout {
            schema_version: 1, regions: vec![region.clone()], extraction: BTreeMap::from([(region.region_id, ExtractionPool {
                player_starts: [bindings.player_starts[0].source_row, bindings.player_starts[1].source_row],
                weapons: bindings.weapons.iter().take(3).map(|row| row.source_row).collect(),
                vehicles: vec![], authored_vehicle_ids: vec![id], authored_weapon_ids: vec![], authored_equipment_ids: vec![], equipment: vec![], encounters: vec![], quantities: None,
            })]),
        });
        let source_for = |_: &LayoutRegion| Ok((stock.clone(), source.clone()));
        let pools = compiled_extraction_pools(&project, &output, &compiled, source_for).unwrap();
        assert_eq!(pools[0].vehicles, [expected]);
        project.scene[0].position = [4000.; 3];
        assert!(compiled_extraction_pools(&project, &output, &compiled, source_for).unwrap_err().to_string().contains("outside its supported source region"));
    }

    #[test]
    #[ignore = "requires owner-installed stock Timberland; set SPARK_REVIEW_STOCK_TIMBERLAND"]
    fn reviews_native_timberland_extraction_points() {
        let source = std::env::var_os("SPARK_REVIEW_STOCK_TIMBERLAND").expect("provide owned Timberland cache");
        let path = Path::new(&source);
        let map = maps::inspect_map(path, path.parent()).unwrap();
        assert_eq!(map.header.name, "timberland");
        let region = LayoutRegion {
            region_id: format!("{}:0", map.sha256), cache_sha256: map.sha256.clone(),
            cache_version: 609, bsp_index: 0, map_name: "timberland".into(), bsp_name: "timberland".into(),
            minimum: [0.; 3], maximum: [0.; 3], translation: [0.; 3], yaw_degrees: 0.,
            hex_slot: None, underground: false, sky: false, campaign: false, surface_access: None,
        };
        let points = review_extraction_points(&region, path, &map).unwrap();
        assert!(points.player_starts.len() >= 2);
        assert!(points.weapons.len() >= 3);
        assert!(!points.vehicles.is_empty());
        let mut wrong_source = region;
        wrong_source.cache_sha256 = "0".repeat(64);
        assert!(review_extraction_points(&wrong_source, path, &map).is_err());
        println!("Reviewed {} player starts, {} weapon points and {} vehicle points",
            points.player_starts.len(), points.weapons.len(), points.vehicles.len());
    }

    use super::*;
    #[test]
    fn native_burial_measures_rotated_roof_and_refuses_to_fill_missing_ground() {
        let region = |id: &str, bounds, translation, yaw, underground| LayoutRegion {
            region_id: id.into(), cache_sha256: "a".repeat(64), cache_version: 609, bsp_index: 0,
            map_name: id.into(), bsp_name: id.into(), minimum: bounds, maximum: [4., 4., 1.],
            translation, yaw_degrees: yaw, hex_slot: None, underground, sky: false, campaign: false, surface_access: None,
        };
        let surface = region("surface", [0.; 3], [20., 10., 0.], 90., false);
        let mut interior = region("interior", [0.; 3], [18., 11., 1.], 0., true);
        interior.maximum = [1., 2., 1.];
        let mut mesh = MeshData {
            positions: vec![0., 0., 3., 4., 0., 5., 4., 4., 5., 0., 4., 3.],
            indices: vec![0, 1, 2, 0, 2, 3],
            parts: vec![maps::MeshPart { name: "floor".into(), index_start: 0, index_count: 6 }],
            ..Default::default()
        };
        let faces: [_; 2] = std::array::from_fn(|_| maps::CollisionFace { shader: Some(1), flags: 0, normal: [0., 0., 1.] });
        let report = review_burial_geometry(&surface, &interior, &mesh, &faces, 2.).unwrap();
        assert!((report.footprint_area - 2.).abs() < 1e-6);
        assert!((report.uncovered_area - 1.).abs() < 1e-6);
        let depth = report.suggested_translation_z.unwrap();
        assert!((0.49..=0.50).contains(&depth), "{report:?}");
        interior.translation[2] = depth;
        assert!(review_burial_geometry(&surface, &interior, &mesh, &faces, 2.).unwrap().uncovered_area <= 1e-6);
        // The same full footprint remains covered by a face steeper than a
        // player can climb. The roof check and entrance check are independent.
        mesh.positions[5] = 15.;
        mesh.positions[8] = 15.;
        let cliff = review_burial_geometry(&surface, &interior, &mesh, &faces, 2.).unwrap();
        assert!(cliff.uncovered_area <= 1e-6 && cliff.cover_z.is_some());
        mesh.positions[5] = 5.;
        mesh.positions[8] = 5.;
        mesh.indices.truncate(3);
        mesh.parts[0].index_count = 3;
        interior.translation[0] = 16.5;
        let missing = review_burial_geometry(&surface, &interior, &mesh, &faces, 2.).unwrap();
        assert!(missing.uncovered_area > 1.);
        assert!(missing.suggested_translation_z.is_none());
    }

    #[test]fn topology_and_source_parts_are_scoped_and_bad_indices_refused(){
        let mesh=MeshData{positions:vec![0.,0.,0.,1.,0.,0.,0.,1.,0.],indices:vec![0,1,2],parts:vec![maps::MeshPart{name:"one".into(),index_start:0,index_count:3}],..Default::default()};
        let i=MapInspection{authored_object_names:Default::default(),trigger_volumes:vec![],header:maps::MapHeader{version:609,name:"fixture".into(),engine:"CE".into(),build:String::new(),scenario_type:1,file_size:4096,declared_size:4096,tag_offset:2048,tag_size:100,crc32:0,flags:0,demo_layout:false,compressed:false,extended:false,legacy_tag_size_repair:false},sha256:"a".repeat(64),tag_checksum:None,tags:vec![],objects:vec![],decals:vec![],mesh:mesh.clone(),render_mesh:None,model_meshes:Default::default(),player_starting_profiles:None,encounters:vec![],scripts:vec![],resources:vec![],diagnostics:vec![],scenario_path:"levels/test/fixture".into()};
        let r=regions(Path::new("one.map"),"CE",&i,&mesh).unwrap();assert_eq!(r[0].boundary_edges,3);assert_eq!(r[0].collision_vertices,3);assert_eq!(r[0].maximum,[1.,1.,0.]);
        let mut bad=mesh;bad.indices[0]=u32::MAX;assert!(regions(Path::new("one.map"),"CE",&i,&bad).is_err());
    }
}
