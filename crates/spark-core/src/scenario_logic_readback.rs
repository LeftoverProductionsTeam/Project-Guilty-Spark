//! Standard H1 scenario marker layout, using the existing bounded cache reader.
//! Native interface data only; no Forerunner engine implementation is included.
use super::*;
#[derive(Clone,Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct ScenarioLogicName {pub name:String,pub object_type:i16,pub object_index:i16}
#[derive(Clone,Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct ScenarioLogicDevice {
    #[serde(skip_serializing_if="Option::is_none")] pub power_group:Option<i16>,
    #[serde(skip_serializing_if="Option::is_none")] pub position_group:Option<i16>,
    #[serde(skip_serializing_if="Option::is_none")] pub usable_from_both_sides:Option<bool>,
    #[serde(skip_serializing_if="Option::is_none")] pub custom_control_name:Option<i16>,
    #[serde(skip_serializing_if="Option::is_none")] pub interaction_disabled:Option<bool>,
    #[serde(skip_serializing_if="Option::is_none")] pub manual_activation:Option<bool>,
    #[serde(skip_serializing_if="Option::is_none")] pub initially_off:Option<bool>,
    #[serde(skip_serializing_if="Option::is_none")] pub initially_open:Option<bool>,
    pub class:String,pub index:usize,pub name_index:i16,pub tag_path:String,pub position:[f32;3],pub rotation_radians:[f32;3]}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct ScenarioLogicVolume {pub name:String,pub kind:u16,pub geometry:Option<ScenarioLogicVolumeGeometry>}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct ScenarioLogicVolumeGeometry {pub forward:[f32;3],pub up:[f32;3],pub corner:[f32;3],pub dimensions:[f32;3]}
impl ScenarioLogicVolumeGeometry {
    pub(crate) fn valid(&self)->bool{self.contains(self.corner)&&self.corner.iter().chain(self.dimensions.iter()).all(|v|v.abs()<=1e6)}
    /// Separating-axis test for two validated native oriented trigger boxes.
    pub(crate) fn intersects(&self, other: &Self) -> bool {
        let cross = |a: [f64; 3], b: [f64; 3]| {
            [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
        };
        let dot = |a: [f64; 3], b: [f64; 3]| a.into_iter().zip(b).map(|(x,y)| x*y).sum::<f64>();
        let basis = |g: &Self| {
            let forward = g.forward.map(f64::from);
            let up = g.up.map(f64::from);
            [forward, cross(up, forward), up]
        };
        let a = basis(self);
        let b = basis(other);
        let bounds = |g: &Self, basis: [[f64; 3]; 3], axis| {
            let start = dot(g.corner.map(f64::from), axis);
            basis.into_iter().zip(g.dimensions).fold((start, start), |(min, max), (side, width)| {
                let offset = dot(side, axis) * f64::from(width);
                (min + offset.min(0.), max + offset.max(0.))
            })
        };
        let axes = a.into_iter().chain(b).chain(a.into_iter().flat_map(|x| b.map(|y| cross(x,y))));
        !axes.filter(|&axis| dot(axis,axis) > 1e-20).any(|axis| {
            let (low_a, high_a) = bounds(self, a, axis);
            let (low_b, high_b) = bounds(other, b, axis);
            high_a < low_b || high_b < low_a
        })
    }

    pub(crate) fn contains(&self, point: [f32; 3]) -> bool {
        self.local_coordinates(point).is_some_and(|local| {
            local.into_iter().zip(self.dimensions).all(|(value, extent)| {
                value >= -1e-5 && value <= extent + 1e-5
            })
        })
    }

    /// The native trigger excludes points on its faces.
    pub(crate) fn contains_native_interior(&self, point: [f32; 3]) -> bool {
        self.local_coordinates(point).is_some_and(|local| {
            local.into_iter().zip(self.dimensions).all(|(value, extent)| {
                value > 0.0 && value < extent
            })
        })
    }

    fn local_coordinates(&self, point: [f32; 3]) -> Option<[f32; 3]> {
        let dot=|a:[f32;3],b:[f32;3]|a.iter().zip(b).map(|(x,y)|x*y).sum::<f32>();
        if point.iter().chain(self.forward.iter()).chain(self.up.iter()).chain(self.corner.iter()).chain(self.dimensions.iter()).any(|v|!v.is_finite())
            ||self.dimensions.iter().any(|d|*d<=0.)||(dot(self.forward,self.forward)-1.).abs()>1e-4||(dot(self.up,self.up)-1.).abs()>1e-4||dot(self.forward,self.up).abs()>1e-4{return None;}
        let [ux,uy,uz]=self.up;let [fx,fy,fz]=self.forward;let side=[uy*fz-uz*fy,uz*fx-ux*fz,ux*fy-uy*fx];
        let delta=std::array::from_fn(|i|point[i]-self.corner[i]);
        Some([self.forward, side, self.up].map(|axis| dot(delta, axis)))
    }
}
#[derive(Clone,Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct ScenarioLogicReadback {pub groups:Vec<ScenarioLogicGroup>,pub names:Vec<ScenarioLogicName>,pub devices:Vec<ScenarioLogicDevice>,pub vehicles:Vec<ScenarioLogicDevice>,pub volumes:Vec<ScenarioLogicVolume>}
#[derive(Clone,Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct ScenarioLogicGroup {pub name:String,pub initial_value:f32,pub flags:u32}
/// Matches the exact previously inspected cache, never a source tag or sidecar.
pub fn scenario_logic_readback(path:&Path,inspection:&MapInspection)->Result<ScenarioLogicReadback> {
    with_scenario(path,inspection,|r,space,at|parse(r,space,at,&inspection.tags))
}
/// Full placement checks additionally need unnamed vehicles. This shares the
/// same decoder while retaining the existing named-marker reader's scope.
pub fn scenario_placement_readback(path:&Path,inspection:&MapInspection)->Result<ScenarioLogicReadback>{
    with_scenario(path,inspection,|r,space,at|parse_placements(r,space,at,&inspection.tags,true))
}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct NativeCameraPoint {pub index:u16,pub name:String,pub position:[f32;3],pub orientation_radians:[f32;3],pub fov_radians:f32}
/// Cutscene camera points use the standard104-byte H1 scenario structure.
/// Read only the requested block; unrelated device data is not camera evidence.
pub fn scenario_camera_readback(path:&Path,inspection:&MapInspection)->Result<Vec<NativeCameraPoint>> {
    with_scenario(path,inspection,parse_cameras)
}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct NativeCutsceneFlag {pub index:u16,pub name:String,pub position:[f32;3],pub facing_radians:[f32;2]}
/// Standard92-byte H1 cutscene flags, adjacent to the existing camera block.
pub fn scenario_flag_readback(path:&Path,inspection:&MapInspection)->Result<Vec<NativeCutsceneFlag>>{
    with_scenario(path,inspection,|r,space,at|{
        let(start,count)=space.block(r,at+0x4e4,92,512)?;let mut flags=vec![];
        for index in 0..count{let p=start+index*92;let flag=NativeCutsceneFlag{index:index as u16,name:r.string(p+4,32)?,position:vec3(r,p+36)?,facing_radians:[r.f32(p+48)?,r.f32(p+52)?]};
            if flag.position.iter().any(|v|!v.is_finite()||v.abs()>1e6)||flag.facing_radians.iter().any(|v|!v.is_finite()){return invalid("Invalid compiled cutscene flag pose");}flags.push(flag);
        }Ok(flags)
    })
}
fn parse_cameras(r:&Reader,space:&Space,at:usize)->Result<Vec<NativeCameraPoint>>{
    let(start,count)=space.block(r,at+0x4f0,104,512)?;let mut points=vec![];
    for index in 0..count {let p=start+index*104;let point=NativeCameraPoint{index:index as u16,name:r.string(p+4,32)?,position:vec3(r,p+40)?,orientation_radians:vec3(r,p+52)?,fov_radians:r.f32(p+64)?};
        if point.position.iter().any(|v|!v.is_finite()||v.abs()>1e6)||point.orientation_radians.iter().any(|v|!v.is_finite()||v.abs()>20000.)||!point.fov_radians.is_finite(){return invalid("Compiled cutscene camera contains invalid numeric values");}points.push(point);
    }Ok(points)
}
fn with_scenario<T>(path:&Path,inspection:&MapInspection,decode:impl FnOnce(&Reader,&Space,usize)->Result<T>)->Result<T> {
    let (header,bytes,hash)=read_cache_snapshot_shared(path)?;
    if hash!=inspection.sha256{return invalid("Logic cache changed after map inspection");}
    let r=Reader(&bytes);let space=cache_tag_space(&r,&header)?;
    let scenario_id=r.u32(space.begin+4)?;
    let scenarios=inspection.tags.iter().filter(|tag|tag.id==scenario_id&&tag.class=="scnr"&&tag.path==inspection.scenario_path&&!tag.external).collect::<Vec<_>>();
    if scenarios.len()!=1{return invalid("Compiled Logic scenario identity is missing or ambiguous");}
    let at=scenarios[0].data_offset.ok_or_else(||SparkError::Invalid("Compiled Logic scenario body is unavailable".into()))?;
    if at<space.begin||at.checked_add(0x5b0).is_none_or(|end|end>space.end){return invalid("Compiled Logic scenario body escapes its tag region");}
    decode(&r,&space,at)
}
/// Resolve through the compiled actor, including replacement and imported variants.
pub(crate) fn verify_scene_actors(path:&Path, map:&MapInspection, actors:&[&crate::creative::SceneActor])->Result<()> {
    with_scenario(path,map,|r,space,_| {
        let linked=|tag:&Tag,label:&str,class:&str| {
            let id=tag.references.iter().find(|link|link.label==label)?.target_id;
            map.tags.iter().find(|t|t.id==id && t.class==class && !t.external)
        };
        for actor in actors {
            let mut matches=map.encounters.iter().filter(|e|e.name.eq_ignore_ascii_case(&actor.encounter));
            let details=matches.next().and_then(|e|e.details.as_ref())
                .filter(|d|matches.next().is_none() && d.flags&1==0 && d.squads.len()==1 &&
                    d.squads[0].starting_locations.len()==1 && d.squads[0].normal_count==1 && d.squads[0].insane_count==1)
                .ok_or_else(||SparkError::Invalid(format!("{} needs one active actor on every difficulty.",actor.encounter)))?;
            let variant=details.squads[0].actor_variant_tag_id;
            let graph=map.tags.iter().find(|t|Some(t.id)==variant && t.class=="actv" && !t.external)
                .and_then(|t|linked(t,"Actor unit","bipd"))
                .and_then(|t|linked(t,"Animation graph","antr"))
                .filter(|t|t.path.replace('\\',"/").eq_ignore_ascii_case(&actor.graph))
                .and_then(|t|t.data_offset)
                .filter(|at|*at>=space.begin && at.checked_add(128).is_some_and(|end|end<=space.end))
                .ok_or_else(||SparkError::Invalid(format!("Choose an animation from the same biped as {}.",actor.encounter)))?;
            let (rows,count)=space.block(r,graph+116,180,2048)?;
            let mut kinds=Vec::new();
            for i in 0..count {
                let at=rows+i*180;
                if r.string(at,32)?.eq_ignore_ascii_case(&actor.clip){kinds.push(r.u16(at+32)?);}
            }
            if kinds!=[0]{return invalid(format!("Choose a unique full-body animation for {}. Its graph does not have a single matching base clip.",actor.encounter));}
        }
        Ok(())
    })
}

pub(crate) fn scenario_vehicle_bsp_mask(
    path: &Path, map: &MapInspection, index: usize,
) -> Result<u16> {
    if (map.header.version, map.header.scenario_type) != (13, 1) || map.header.extended {
        return invalid("Vehicle BSP ownership requires a standard MCC13 multiplayer cache");
    }
    with_scenario(path, map, |reader, space, scenario| {
        let (rows, count) = space.block(reader, scenario + 0x240, 120, 4096)?;
        if index >= count { return invalid("Compiled aircraft placement index is missing"); }
        reader.u16(rows + index * 120 + 32)
    })
}

pub(crate) fn scenario_vehicle_bsp_masks(path: &Path, map: &MapInspection) -> Result<Vec<u16>> {
    with_scenario(path, map, |reader, space, scenario| {
        let (rows, count) = space.block(reader, scenario + 0x240, 120, 4096)?;
        (0..count).map(|index| reader.u16(rows + index * 120 + 32)).collect()
    })
}

pub(crate) fn mcc13_sky_reference_count(path: &Path, inspection: &MapInspection) -> Result<usize> {
    with_scenario(path, inspection, |reader, space, scenario| {
        let (_, count) = space.block(reader, scenario + 0x30, 16, 16)?;
        Ok(count)
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioPlacementBudget {
    pub(crate) existing: usize,
    pub(crate) donor: usize,
    limit: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioGameplayBudget {
    pub(crate) player_starts: ScenarioPlacementBudget,
    pub(crate) netgame_equipment: ScenarioPlacementBudget,
    netgame_flags: ScenarioPlacementBudget,
    mcc13_regional_flags: ScenarioPlacementBudget,
    mcc13_regional_starts: ScenarioPlacementBudget,
    mcc13_regional_equipment: ScenarioPlacementBudget,
    pub(crate) vehicles: ScenarioPlacementBudget,
    mcc13_vehicles: ScenarioPlacementBudget,
}

// Published Forerunner MCC loader bound. Invader's native ScenarioNetgameFlags
// schema permits 32767 extended rows, but the runtime's lower limit wins.
pub(crate) const MCC13_REGIONAL_FLAG_LIMIT: usize = 4096;
pub(crate) const CLASSIC_NETGAME_FLAG_LIMIT: usize = 200;
pub(crate) const NETGAME_EQUIPMENT_LIMIT: usize = 200;
pub(crate) const PLAYER_START_LIMIT: usize = 256;
const MCC13_PLAYER_START_LIMIT: usize = 1024;
const MCC13_NETGAME_EQUIPMENT_LIMIT: usize = 512;

pub(crate) fn player_start_limit(cache_version: u32) -> usize {
    if cache_version == 13 { MCC13_PLAYER_START_LIMIT } else { PLAYER_START_LIMIT }
}

pub(crate) fn netgame_equipment_limit(cache_version: u32) -> usize {
    if cache_version == 13 { MCC13_NETGAME_EQUIPMENT_LIMIT } else { NETGAME_EQUIPMENT_LIMIT }
}

/// Independently exercised expanded MCC13 bounds. Importing a cache does not select these for export.
pub(crate) fn player_start_read_limit(version: u32) -> usize {
    if version == 13 { 1536 } else { PLAYER_START_LIMIT }
}
pub(crate) fn netgame_equipment_read_limit(version: u32) -> usize {
    if version == 13 { 1024 } else { NETGAME_EQUIPMENT_LIMIT }
}

// Standard HEK scenario reflexives. Extra BSP references share these arrays.
fn native_gameplay_counts(reader: &Reader, space: &Space, scenario: usize) -> Result<[usize; 4]> {
    Ok([
        space.block(reader, scenario + 0x354, 52, 32767)?.1,
        space.block(reader, scenario + 0x384, 144, 32767)?.1,
        space.block(reader, scenario + 0x378, 148, 32767)?.1,
        space.block(reader, scenario + 0x240, 120, 32767)?.1,
    ])
}

/// Project the standard limits if both native scenarios' gameplay is kept.
pub fn scenario_gameplay_merge_budget(
    base_path: &Path, base: &MapInspection, donor_path: &Path, donor: &MapInspection,
) -> Result<ScenarioGameplayBudget> {
    if [base, donor].iter().any(|map| !matches!(map.header.version, 609 | 13)
        || map.header.extended || map.header.scenario_type != 1)
    {
        return invalid("Gameplay placement budgets require standard CE609 or MCC13 multiplayer sources");
    }
    let existing = with_scenario(base_path, base, native_gameplay_counts)?;
    let donor = with_scenario(donor_path, donor, native_gameplay_counts)?;
    let row = |index: usize, limit| ScenarioPlacementBudget { existing: existing[index], donor: donor[index], limit };
    Ok(ScenarioGameplayBudget {
        player_starts: row(0, PLAYER_START_LIMIT),
        netgame_equipment: row(1, NETGAME_EQUIPMENT_LIMIT),
        netgame_flags: row(2, CLASSIC_NETGAME_FLAG_LIMIT),
        mcc13_regional_flags: row(2, MCC13_REGIONAL_FLAG_LIMIT),
        mcc13_regional_starts: row(0, player_start_limit(13)),
        mcc13_regional_equipment: row(1, netgame_equipment_limit(13)),
        vehicles: row(3, crate::bsp_vehicles::limit(609)),
        mcc13_vehicles: row(3, crate::bsp_vehicles::limit(13)),
    })
}

#[derive(Clone, Debug, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NativeNetgamePickup {
    pub collection: String,
    pub flags: u32,
    pub spawn_types: [u16; 4],
    pub team_index: i16,
    pub spawn_time: i16,
    pub position: [f32; 3],
    pub facing: f32,
}

pub(crate) fn scenario_netgame_pickups(path: &Path, inspection: &MapInspection) -> Result<Vec<NativeNetgamePickup>> {
    with_scenario(path, inspection, |reader, space, scenario| {
        let (start, count) = space.block(reader, scenario + 0x384, 144, netgame_equipment_read_limit(inspection.header.version))?;
        (0..count).map(|index| {
            let row = start + index * 144;
            let id = reader.u32(row + 92)?;
            let collection = inspection.tags.iter().find(|tag| tag.id == id && tag.class == "itmc" && !tag.external)
                .filter(|_| reader.fourcc(row + 80).is_ok_and(|class| class == "itmc"))
                .ok_or_else(|| SparkError::Invalid(format!("Pickup {index} has no native item collection")))?;
            let position = vec3(reader, row + 64)?;
            let facing = reader.f32(row + 76)?;
            if position.iter().any(|v| !v.is_finite()) || !facing.is_finite() {
                return invalid(format!("Pickup {index} has a non-finite native pose"));
            }
            Ok(NativeNetgamePickup {
                collection: collection.path.replace('\\', "/").to_ascii_lowercase(),
                flags: reader.u32(row)?,
                spawn_types: [reader.u16(row + 4)?, reader.u16(row + 6)?, reader.u16(row + 8)?, reader.u16(row + 10)?],
                team_index: reader.u16(row + 12)? as i16,
                spawn_time: reader.u16(row + 14)? as i16,
                position, facing,
            })
        }).collect()
    })
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, serde::Deserialize)]
pub(crate) struct NativeItemCollection {
    pub spawn_seconds: i16,
    pub permutations: Vec<(u32, String)>,
}

/// Resolve only generated Halo equipment in the same hash-bound tag space as
/// the scenario. Equipment inherits Item (0x308 bytes) in HEK and H1A.
pub(crate) fn pickup_equipment(
    path: &Path, inspection: &MapInspection, names: &std::collections::BTreeSet<String>,
) -> Result<std::collections::BTreeMap<String, PickupEquipment>> {
    with_scenario(path, inspection, |reader, space, _| {
        let by_id = inspection.tags.iter().map(|t| (t.id, t)).collect::<std::collections::HashMap<_,_>>();
        let mut result = std::collections::BTreeMap::new();
        for tag in inspection.tags.iter().filter(|t| t.class == "eqip" && !t.external) {
            let name = tag.path.replace('\\', "/").to_ascii_lowercase();
            if !names.contains(&name) { continue; }
            let at = tag.data_offset.filter(|offset| *offset >= space.begin
                && offset.checked_add(0x320).is_some_and(|end| end <= space.end))
                .ok_or_else(|| SparkError::Invalid(format!("Equipment outside the tag window: {name}")))?;
            let dependency = |offset| -> Result<Option<String>> {
                let id = reader.u32(at + offset + 12)?;
                if id == u32::MAX { return Ok(None); }
                let target = by_id.get(&id).ok_or_else(|| SparkError::Invalid(format!("Missing equipment reference in {name}")))?;
                let extension = crate::tag_exchange::extension(&target.class)?;
                Ok(Some(format!("{}.{}", target.path.replace('\\', "/").to_ascii_lowercase(), extension)))
            };
            let item = PickupEquipment {
                kind: reader.u16(at + 0x308)?, grenade: reader.u16(at + 0x30a)?,
                duration: reader.f32(at + 0x30c)?, model: dependency(0x28usize)?, sound: dependency(0x310usize)?,
            };
            if result.insert(name.clone(), item).is_some() {
                return invalid(format!("Duplicate compiled equipment: {name}"));
            }
        }
        Ok(result)
    })
}

pub(crate) struct PickupEquipment {
    pub kind: u16,
    pub grenade: u16,
    pub duration: f32,
    pub model: Option<String>,
    pub sound: Option<String>,
}

/// Read collection contents directly from the final cache tag window.
pub(crate) fn native_item_collections(
    path: &Path, inspection: &MapInspection, names: &std::collections::BTreeSet<String>,
) -> Result<std::collections::BTreeMap<String, NativeItemCollection>> {
    with_scenario(path, inspection, |reader, space, _| {
        names.iter().map(|name| {
            let tag = inspection.tags.iter().find(|tag| {
                tag.class == "itmc" && !tag.external && tag.path.replace('\\', "/").eq_ignore_ascii_case(name)
            }).ok_or_else(|| SparkError::Invalid(format!("Native item collection is missing: {name}")))?;
            let at = tag.data_offset.filter(|offset| {
                *offset >= space.begin && offset.checked_add(92).is_some_and(|end| end <= space.end)
            }).ok_or_else(|| SparkError::Invalid("Item collection escapes its native tag window".into()))?;
            let (start, count) = space.block(reader, at, 84, 32)?;
            let mut permutations = Vec::with_capacity(count);
            for index in 0..count {
                let row = start + index * 84;
                let class = reader.fourcc(row + 36)?;
                let id = reader.u32(row + 48)?;
                let item = inspection.tags.iter().find(|tag| tag.id == id && tag.class == class && !tag.external)
                    .ok_or_else(|| SparkError::Invalid(format!("Unresolved native item in {name}")))?;
                let extension = crate::tag_exchange::extension(&class)?;
                permutations.push((reader.u32(row + 32)?,
                    format!("{}.{}", item.path.replace('\\', "/").to_ascii_lowercase(), extension)));
            }
            Ok((name.clone(), NativeItemCollection { spawn_seconds: reader.u16(at + 12)? as i16, permutations }))
        }).collect()
    })
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct NativeNetgameFlag {
    pub position: [f32; 3],
    pub facing: f32,
    pub kind: u16,
    pub usage_id: i16,
    pub weapon_group: Option<String>,
}

pub(crate) fn scenario_netgame_flags(path: &Path, inspection: &MapInspection) -> Result<Vec<NativeNetgameFlag>> {
    let limit = if inspection.header.version == 13 { MCC13_REGIONAL_FLAG_LIMIT } else { CLASSIC_NETGAME_FLAG_LIMIT };
    with_scenario(path, inspection, |reader, space, scenario| {
        let (start, count) = space.block(reader, scenario + 0x378, 148, limit)?;
        (0..count).map(|index| {
            let row = start + index * 148;
            let position = vec3(reader, row)?;
            let facing = reader.f32(row + 12)?;
            if position.iter().any(|v| !v.is_finite()) || !facing.is_finite() {
                return invalid(format!("Native multiplayer flag {index} has a non-finite pose"));
            }
            let id = reader.u32(row + 32)?;
            let weapon_group = if id == u32::MAX { None } else {
                let tag = inspection.tags.iter().find(|tag| tag.id == id && tag.class == "itmc")
                    .ok_or_else(|| SparkError::Invalid(format!("Native flag {index} has an unresolved item collection")))?;
                Some(tag.path.replace('\\', "/").to_ascii_lowercase())
            };
            Ok(NativeNetgameFlag { position, facing, kind: reader.u16(row + 16)?,
                usage_id: reader.u16(row + 18)? as i16, weapon_group })
        }).collect()
    })
}

pub(crate) const NATIVE_SPAWN_TYPES: [Option<&str>; 15] = [
    Some("none"), Some("ctf"), Some("slayer"), Some("oddball"), Some("king_of_the_hill"),
    Some("race"), Some("terminator"), None, None, None, None, None, Some("all_games"),
    Some("all_except_ctf"), Some("all_except_race_and_ctf"),
];

#[derive(Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NativeRegionStart {
    pub position: [f32; 3],
    pub facing: f32,
    pub team_index: i16,
    pub bsp_index: i16,
    pub spawn_types: [u16; 4],
}

pub(crate) fn scenario_region_starts(path: &Path, inspection: &MapInspection) -> Result<Vec<NativeRegionStart>> {
    with_scenario(path, inspection, |reader, space, scenario| {
        let (start, count) = space.block(reader, scenario + 0x354, 52, player_start_read_limit(inspection.header.version))?;
        (0..count).map(|index| {
            let row = start + index * 52;
            let position = vec3(reader, row)?;
            let facing = reader.f32(row + 12)?;
            if position.iter().any(|v| !v.is_finite()) || !facing.is_finite() {
                return invalid(format!("Native player start {index} has a non-finite pose"));
            }
            Ok(NativeRegionStart { position, facing, team_index: reader.u16(row + 16)? as i16,
                bsp_index: reader.u16(row + 18)? as i16,
                spawn_types: [reader.u16(row + 20)?, reader.u16(row + 22)?, reader.u16(row + 24)?, reader.u16(row + 26)?] })
        }).collect()
    })
}

/// Scenario vehicle fields retained across a donor import. Native BSP membership
/// is rebuilt from the transformed placement by the cache compiler.
#[derive(Clone, Debug, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NativeVehicle {
    pub tag: Option<String>,
    pub name: Option<String>,
    pub position: [f32; 3],
    pub rotation: [f32; 3],
    pub not_placed: u16,
    pub permutation: i16,
    pub appearance_player: u8,
    pub body_vitality: f32,
    pub unit_flags: u32,
    pub team: i8,
    pub spawn_flags: u16,
}

pub(crate) const VEHICLE_SPAWN_FLAGS_OFFSET: usize = 90;
pub(crate) const VEHICLE_SPAWN_FLAGS_MASK: u16 = 0x0f0f;
pub(crate) const VEHICLE_SPAWN_FLAGS_KEY_PREFIX: &str = "vehicle-spawn-flags-";

pub(crate) fn scenario_vehicles(path: &Path, map: &MapInspection) -> Result<Vec<NativeVehicle>> {
    with_scenario(path, map, |reader, space, scenario| {
        let names = parse_names(reader, space, scenario)?;
        let (rows, count) = space.block(reader, scenario + 0x240, 120, 4096)?;
        let (palette, palettes) = space.block(reader, scenario + 0x24c, 48, 4096)?;
        (0..count).map(|index| {
            let row = rows + index * 120;
            let slot = reader.u16(row)? as usize;
            let tag = if slot == u16::MAX as usize {
                None
            } else {
                if slot >= palettes {
                    return invalid(format!("Native vehicle {index} has an invalid palette index"));
                }
                let entry = palette + slot * 48;
                let id = reader.u32(entry + 12)?;
                let tag = map.tags.iter().find(|tag| tag.id == id && tag.class == "vehi" && !tag.external)
                    .filter(|_| reader.fourcc(entry).is_ok_and(|class| class == "vehi"))
                    .ok_or_else(|| SparkError::Invalid(format!("Native vehicle {index} has no valid vehicle tag")))?;
                Some(tag.path.replace('\\', "/").to_ascii_lowercase() + ".vehicle")
            };
            let name_index = reader.u16(row + 2)? as usize;
            let name = if name_index == u16::MAX as usize {
                None
            } else {
                Some(names.get(name_index)
                    .filter(|name| name.object_type == 1 && usize::try_from(name.object_index) == Ok(index))
                    .ok_or_else(|| SparkError::Invalid(format!("Native vehicle {index} has an invalid object name binding")))?
                    .name.clone())
            };
            Ok(NativeVehicle {
                tag, name,
                position: vec3(reader, row + 8)?,
                rotation: vec3(reader, row + 20)?,
                not_placed: reader.u16(row + 4)?,
                permutation: reader.u16(row + 6)? as i16,
                appearance_player: if map.header.version == 13 { reader.bytes(row + 36, 1)?[0] } else { 0 },
                body_vitality: reader.f32(row + 72)?,
                unit_flags: reader.u32(row + 76)?,
                team: reader.bytes(row + 88, 1)?[0] as i8,
                spawn_flags: reader.u16(row + VEHICLE_SPAWN_FLAGS_OFFSET)?,
            })
        }).collect()
    })
}

/// Native scenario input streams are retained as identities, without exposing gameplay input bytes.
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NativeScenarioRecording {
    pub index: usize,
    pub name: String,
    pub version: u8,
    pub raw_animation_data: u8,
    pub control_version: u8,
    pub ticks: u16,
    pub stream_bytes: usize,
    pub stream_sha256: Option<String>,
}

pub fn scenario_recording_readback(path: &Path, inspection: &MapInspection) -> Result<Vec<NativeScenarioRecording>> {
    with_scenario(path, inspection, parse_recordings)
}

fn parse_recordings(r: &Reader, space: &Space, scenario: usize) -> Result<Vec<NativeScenarioRecording>> {
    // ScenarioRecordedAnimation: 64 bytes, with an in-tag TagDataOffset at 44.
    let (start, count) = space.block(r, scenario + 0x36c, 64, 1024)?;
    let mut total_stream_bytes = 0usize;
    (0..count).map(|index| {
        let at = start + index * 64;
        let version = r.bytes(at + 32, 4)?;
        let stream_bytes = r.u32(at + 44)? as usize;
        total_stream_bytes = total_stream_bytes.saturating_add(stream_bytes);
        if stream_bytes > 2 * 1024 * 1024 || total_stream_bytes > space.end - space.begin {
            return invalid("Compiled recording streams exceed their native data bounds");
        }
        let stream_sha256 = if stream_bytes == 0 {
            None
        } else {
            let stream = space.pointer(r.u32(at + 56)?, stream_bytes)?;
            Some(crate::hex_bytes(Sha256::digest(r.bytes(stream, stream_bytes)?)))
        };
        Ok(NativeScenarioRecording {
            index,
            name: r.string(at, 32)?,
            version: version[0],
            raw_animation_data: version[1],
            control_version: version[2],
            ticks: r.u16(at + 36)?,
            stream_bytes,
            stream_sha256,
        })
    }).collect()
}

#[derive(Clone,Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct NativeScriptGlobal {pub name:String,pub value_type:u16}
pub fn scenario_global_readback(path:&Path,map:&MapInspection)->Result<Vec<NativeScriptGlobal>>{with_scenario(path,map,|r,space,sc|{let(at,count)=space.block(r,sc+0x4a8,92,4096)?;(0..count).map(|index|{let p=at+index*92;Ok(NativeScriptGlobal{name:r.string(p,32)?,value_type:r.u16(p+32)?})}).collect()})}
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NativeBspTransition {
    pub trigger_index: usize,
    pub trigger_name: String,
    pub source_bsp: usize,
    pub destination_bsp: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arrival_marker: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub geometry: Option<ScenarioLogicVolumeGeometry>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeBspTransitions {
    pub cache_sha256: String,
    pub bsp_count: usize,
    pub bsp_tag_paths: Vec<String>,
    pub transitions: Vec<NativeBspTransition>,
}

/// Native authoring form, including the optional space used by stock scenarios.
pub fn native_bsp_switch_name(name: &str) -> Option<(usize, usize)> {
    let indices = name.strip_prefix("bsp")?;
    let (from, to) = indices.strip_prefix(' ').unwrap_or(indices).split_once(',')?;
    let index = |value: &str| {
        let parsed = value.parse::<usize>().ok()?;
        (parsed < 16 && parsed.to_string() == value).then_some(parsed)
    };
    let (from, to) = (index(from)?, index(to)?);
    (from != to).then_some((from, to))
}

fn read_bsp_tag_paths(reader: &Reader, space: &Space, scenario: usize, tags: &[Tag]) -> Result<Vec<String>> {
    let (start, count) = space.block(reader, scenario + 0x5a4, 32, 16)?;
    (0..count).map(|index| {
        let row = start + index * 32;
        let datum = reader.u32(row + 28)?;
        if datum == u32::MAX || reader.fourcc(row + 16)? != "sbsp" {
            return invalid(format!("Scenario BSP {index} has no native structure tag reference"));
        }
        let paths = tags.iter().filter(|tag| tag.id == datum && tag.class == "sbsp" && !tag.external);
        let mut paths = paths.map(|tag| tag.path.as_str());
        let path = paths.next().filter(|_| paths.next().is_none())
            .ok_or_else(|| SparkError::Invalid(format!("Scenario BSP {index} has an invalid or ambiguous structure tag")))?;
        Ok(path.into())
    }).collect()
}

/// Resolve structure BSPs by the source scenario’s native datum and slot.
pub fn scenario_bsp_tag_paths(path: &Path, map: &MapInspection) -> Result<Vec<String>> {
    with_scenario(path, map, |reader, space, scenario| read_bsp_tag_paths(reader, space, scenario, &map.tags))
}

/// Read native compiled switch rows. The compiler derives these from ordinary
/// scenario trigger volumes. Each row describes a global BSP switch.
pub fn scenario_bsp_transitions(path: &Path, map: &MapInspection) -> Result<NativeBspTransitions> {
    if !matches!(map.header.version, 609 | 13) {
        return invalid("Native BSP transition review supports CE609 and MCC13 caches");
    }
    with_scenario(path, map, |reader, tags, scenario| {
        let bsp_tag_paths = read_bsp_tag_paths(reader, tags, scenario, &map.tags)?;
        let bsp_count = bsp_tag_paths.len();
        let (trigger_start, trigger_count) = tags.block(reader, scenario + 0x360, 96, 4096)?;
        let (switch_start, switch_count) = tags.block(reader, scenario + 0x39c, 8, 256)?;
        let transitions = (0..switch_count).map(|index| {
            let at = switch_start + index * 8;
            let trigger_index = usize::from(reader.u16(at)?);
            let source_bsp = usize::from(reader.u16(at + 2)?);
            let destination_bsp = usize::from(reader.u16(at + 4)?);
            if trigger_index >= trigger_count || source_bsp >= bsp_count || destination_bsp >= bsp_count {
                return invalid(format!("Compiled BSP transition {index} points outside the native scenario arrays"));
            }
            let trigger = trigger_start + trigger_index * 96;
            Ok(NativeBspTransition {
                trigger_index,
                trigger_name: reader.string(trigger + 4, 32)?,
                geometry: oriented_volume_geometry(reader, trigger)?.filter(ScenarioLogicVolumeGeometry::valid),
                source_bsp,
                destination_bsp,
                arrival_marker: match reader.u16(at + 6)? { u16::MAX => None, marker => Some(marker) },
            })
        }).collect::<Result<Vec<_>>>()?;
        Ok(NativeBspTransitions { cache_sha256: map.sha256.clone(), bsp_count, bsp_tag_paths, transitions })
    })
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionalTransferObservation {
    pub result: String,
    pub tick: u32,
    pub player_slot: u16,
    pub switch_index: usize,
    pub volume_index: usize,
    pub source_bsp: usize,
    pub destination_bsp: usize,
    pub position: [f32; 3],
    pub root_datum: String,
    pub definition_datum: String,
    pub blocker_datum: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionalTransferReport {
    pub cache_sha256: String,
    pub loaded_map: String,
    pub matched_loads: usize,
    pub transfers: usize,
    pub rejections: usize,
    pub unresolved_records: usize,
    pub recent: Vec<RegionalTransferObservation>,
    pub directions: Vec<RegionalTransferDirection>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionalTransferDirection {
    pub switch_index: usize,
    pub volume_index: usize,
    pub source_bsp: usize,
    pub destination_bsp: usize,
    pub infantry: usize,
    pub vehicles: usize,
    pub unclassified: usize,
    pub rejections: usize,
    pub last_rejected: Option<RegionalTransferObservation>,
}

fn parse_regional_transfer(line: &str) -> Option<RegionalTransferObservation> {
    let (_, record) = line.split_once("regional transfer: ")?;
    let mut fields = record.split_whitespace();
    let mut next = |key: &str| fields.next()?.strip_prefix(key);
    let result = next("result=")?;
    if result.is_empty() || result.len() > 64 || !result.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return None;
    }
    let tick = next("tick=")?.parse().ok()?;
    let player_slot = next("player=")?.parse().ok()?;
    let switch_index = next("switch=")?.parse().ok()?;
    let volume_index = next("volume=")?.parse().ok()?;
    let source_bsp = next("from=")?.parse().ok()?;
    let destination_bsp = next("to=")?.parse().ok()?;
    let mut xyz = next("xyz=")?.split(',');
    let position = [xyz.next()?.parse::<f32>().ok()?, xyz.next()?.parse().ok()?, xyz.next()?.parse().ok()?];
    if xyz.next().is_some() || !position.iter().all(|axis| axis.is_finite()) {
        return None;
    }
    let datum = |text: &str| (text.len() == 8 && text.bytes().all(|b| b.is_ascii_hexdigit())).then(|| text.to_ascii_lowercase());
    let root_datum = datum(next("root=")?)?;
    let definition_datum = datum(next("definition=")?)?;
    let blocker = datum(next("blocker=")?)?;
    if fields.next().is_some() { return None; }
    Some(RegionalTransferObservation {
        result: result.into(), tick, player_slot, switch_index, volume_index, source_bsp, destination_bsp, position,
        root_datum, definition_datum, blocker_datum: (blocker != "ffffffff").then_some(blocker),
    })
}

fn read_regional_transfer_log(
    reader: impl std::io::BufRead, name: &str, native: &NativeBspTransitions,
    root_classes: &std::collections::HashMap<u32, &str>,
) -> Result<RegionalTransferReport> {
    use std::io::{BufRead, Read};
    const MAX_BYTES: u64 = 128 * 1024 * 1024;
    const MAX_LINE: usize = 64 * 1024;
    const MAX_RECENT: usize = 16;
    let expected = format!("mcc_maps/{name}");
    let mut report = RegionalTransferReport {
        cache_sha256: native.cache_sha256.clone(), loaded_map: expected.clone(), matched_loads: 0,
        transfers: 0, rejections: 0, unresolved_records: 0, recent: Vec::new(), directions: Vec::new(),
    };
    let mut stream = reader.take(MAX_BYTES + 1);
    let mut buffer = Vec::new();
    let mut current = false;
    let mut recent = std::collections::VecDeque::new();
    let mut directions = native.transitions.iter().enumerate().map(|(switch_index, row)| {
        row.arrival_marker.is_none().then_some(RegionalTransferDirection {
            switch_index, volume_index: row.trigger_index, source_bsp: row.source_bsp,
            destination_bsp: row.destination_bsp, infantry: 0, vehicles: 0, unclassified: 0,
            rejections: 0, last_rejected: None,
        })
    }).collect::<Vec<_>>();
    loop {
        buffer.clear();
        let size = (&mut stream).take((MAX_LINE + 1) as u64).read_until(b'\n', &mut buffer)?;
        if size == 0 { break; }
        if size > MAX_LINE || stream.limit() == 0 {
            return invalid("Forerunner log exceeds the 128 MiB file or 64 KiB line limit");
        }
        let Ok(line) = std::str::from_utf8(&buffer) else { continue; };
        if let Some((_, loaded)) = line.split_once("mcc: loaded ") {
            current = loaded.split_once(" (").is_some_and(|(loaded, _)|
                loaded.replace('\\', "/").eq_ignore_ascii_case(&expected));
            if current { report.matched_loads += 1; }
        } else if current && line.contains("regional transfer: ") {
            let observation = parse_regional_transfer(line).filter(|row|
                native.transitions.get(row.switch_index).is_some_and(|switch|
                    switch.trigger_index == row.volume_index && switch.source_bsp == row.source_bsp
                    && switch.destination_bsp == row.destination_bsp && switch.arrival_marker.is_none()));
            if let Some(row) = observation {
                if let Some(direction) = &mut directions[row.switch_index] {
                    if row.result == "transferred" {
                        report.transfers += 1;
                        let definition = u32::from_str_radix(&row.definition_datum, 16).ok()
                            .and_then(|datum| root_classes.get(&datum)).copied();
                        match definition {
                            Some("bipd") => direction.infantry += 1,
                            Some("vehi") => direction.vehicles += 1,
                            _ => direction.unclassified += 1,
                        }
                    } else {
                        report.rejections += 1;
                        direction.rejections += 1;
                        direction.last_rejected = Some(row.clone());
                    }
                }
                if recent.len() == MAX_RECENT { recent.pop_front(); }
                recent.push_back(row);
            } else {
                report.unresolved_records += 1;
            }
        }
    }
    if report.matched_loads == 0 {
        return invalid("The log does not record loading this staged MCC map name");
    }
    report.recent = recent.into();
    report.directions = directions.into_iter().flatten().collect();
    Ok(report)
}

/// Review a creator-selected cache and log as a pair. The log identifies the
/// loaded name and switch rows, while the separately selected cache supplies
/// the hash. The log format does not attest to the loaded bytes.
pub fn review_regional_transfer_log(
    preserved_cache: &Path, map: &MapInspection, staged_cache: &Path, log: &Path,
) -> Result<RegionalTransferReport> {
    if map.header.version != 13 {
        return invalid("Forerunner regional log review requires a compiled MCC13 map");
    }
    for file in [preserved_cache, staged_cache, log] { crate::reject_links(file)?; }
    if !staged_cache.is_file() || !log.is_file() || staged_cache.extension().is_none_or(|ext| !ext.eq_ignore_ascii_case("map")) {
        return invalid("Choose the staged .map and its Forerunner debug log");
    }
    if crate::maps::hash_file(preserved_cache)? != map.sha256 || crate::maps::hash_file(staged_cache)? != map.sha256 {
        return invalid("The staged map bytes must match the open project’s compiled cache");
    }
    let name = staged_cache.file_stem().and_then(|part| part.to_str())
        .filter(|name| !name.is_empty() && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'))
        .ok_or_else(|| SparkError::Invalid("The staged map has no supported native filename".into()))?;
    let transitions = scenario_bsp_transitions(preserved_cache, map)?;
    let root_classes = map.tags.iter().filter(|tag| !tag.external && matches!(tag.class.as_str(), "bipd" | "vehi"))
        .map(|tag| (tag.id, tag.class.as_str())).collect();
    read_regional_transfer_log(std::io::BufReader::new(std::fs::File::open(log)?), name, &transitions, &root_classes)
}

fn oriented_volume_geometry(r: &Reader, at: usize) -> Result<Option<ScenarioLogicVolumeGeometry>> {
    if r.u16(at)? != 1 { return Ok(None); }
    Ok(Some(ScenarioLogicVolumeGeometry {
        forward: vec3(r, at + 48)?, up: vec3(r, at + 60)?,
        corner: vec3(r, at + 72)?, dimensions: vec3(r, at + 84)?,
    }))
}

pub fn scenario_volume_readback(path:&Path,inspection:&MapInspection)->Result<Vec<ScenarioLogicVolume>> {with_scenario(path,inspection,parse_volumes)}
pub(super) fn parse_volumes(r:&Reader,space:&Space,at:usize)->Result<Vec<ScenarioLogicVolume>> {
    let (at,count)=space.block(r,at+0x360,96,4096)?;let mut volumes=vec![];
    for index in 0..count {let p=at+index*96;let kind=r.u16(p)?;
        if kind>1{return invalid("Compiled native trigger volume has an unsupported representation");}
        // Axis-aligned volumes use another union member. Never interpret their
        // unused basis bytes as an oriented box or manufacture zero telemetry.
        let geometry=oriented_volume_geometry(r,p)?;
        volumes.push(ScenarioLogicVolume{name:r.string(p+4,32)?,kind,geometry});
    }
    Ok(volumes)
}
#[derive(Clone,Debug)]
pub struct ScenarioLogicWeapon {pub index:usize,pub name_index:i16,pub tag_path:String,pub not_placed:u16,pub position:[f32;3],pub rotation_radians:[f32;3]}
/// Native placement blocks shared by source selection and independent cache bindings.
pub(crate) const NAMED_OBJECT_BLOCKS:&[(&str,&str,&str,&str,i16,usize,usize,usize,&str)]=&[
 ("scenery","scenery_palette","scen","scenery",6,0x210,0x21c,72,"Scenery"),
 ("bipeds","biped_palette","bipd","biped",0,0x228,0x234,120,"Biped"),
 ("vehicles","vehicle_palette","vehi","vehicle",1,0x240,0x24c,120,"Vehicle"),
 ("equipment","equipment_palette","eqip","equipment",3,0x258,0x264,40,"Equipment"),
 ("weapons","weapon_palette","weap","weapon",2,0x270,0x27c,92,"Weapon"),
 ("machines","machine_palette","mach","device_machine",7,0x294,0x2a0,64,"Machine"),
 ("controls","control_palette","ctrl","device_control",8,0x2ac,0x2b8,64,"Control"),
 ("light_fixtures","light_fixture_palette","lifi","device_light_fixture",9,0x2c4,0x2d0,88,"Light fixture"),
 ("sound_scenery","sound_scenery_palette","ssce","sound_scenery",11,0x2dc,0x2e8,40,"Sound scenery"),
];
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct NativeNamedObject {pub name:String,pub class:String,pub index:u16,pub name_index:u16,pub tag_path:String,pub position:[f32;3]}
pub fn scenario_named_object_readback(path:&Path,map:&MapInspection)->Result<Vec<NativeNamedObject>>{
 with_scenario(path,map,|r,space,sc|{
  let names=parse_names(r,space,sc)?;
  if map.header.version == 5 {
      return xbox_named_object_bindings(r, space, sc, &names, &map.tags);
  }
  let mut result=vec![];
  for &(_,_,class,_,object_type,offset,palette,stride,kind)in NAMED_OBJECT_BLOCKS{
   if !names.iter().any(|n|n.object_type==object_type){continue;}
   let mut diagnostics=vec![];let objects=placements(r,space,sc,(offset,palette,stride,kind),&map.tags,&mut diagnostics)?;
   if !diagnostics.is_empty(){return invalid("Named waypoint object placement/palette is invalid");}
   let(at,_)=space.block(r,sc+offset,stride,4096)?;
   for(name_index,name)in names.iter().enumerate().filter(|(_,n)|n.object_type==object_type){
    let index=usize::try_from(name.object_index).map_err(|_|SparkError::Invalid("Named object has no compiled placement".into()))?;
    let object=objects.get(index).ok_or_else(||SparkError::Invalid("Named object placement is missing".into()))?;
    if r.u16(at+index*stride+2)? as usize!=name_index||object.position.iter().any(|v|!v.is_finite()){return invalid("Compiled object reverse name or pose is invalid");}
    let tags=map.tags.iter().filter(|tag|Some(tag.id)==object.tag_id&&tag.class==class).collect::<Vec<_>>();
    if tags.len()!=1{return invalid("Named object tag/class is missing or ambiguous");}
    result.push(NativeNamedObject{name:name.name.clone(),class:class.into(),index:index as u16,name_index:name_index as u16,tag_path:tags[0].path.clone(),position:object.position});
   }
  }Ok(result)
 })
}
// Xbox computes the forward name table from placement rows during scenario
// setup. Follow the same native placement indices and reject ambiguous names.
fn xbox_named_object_bindings(
    reader: &Reader,
    space: &Space,
    scenario: usize,
    names: &[ScenarioLogicName],
    tags: &[Tag],
) -> Result<Vec<NativeNamedObject>> {
    let mut bound = std::collections::BTreeSet::new();
    let mut result = Vec::new();
    for &(_, _, class, _, _, block, palette, stride, _) in NAMED_OBJECT_BLOCKS {
        let (rows, count) = space.block(reader, scenario + block, stride, 4096)?;
        let (palette_rows, palette_count) = space.block(reader, scenario + palette, 48, 4096)?;
        for index in 0..count {
            let row = rows + index * stride;
            let name_index = reader.u16(row + 2)?;
            if name_index == u16::MAX {
                continue;
            }
            let name = names.get(usize::from(name_index)).ok_or_else(||
                SparkError::Invalid("Xbox named placement references a missing scenario name".into())
            )?;
            if name.name.is_empty() || !bound.insert(name.name.to_ascii_lowercase()) {
                return invalid(format!("Xbox named placement '{}' is empty or ambiguous", name.name));
            }
            let palette_index = usize::from(reader.u16(row)?);
            if palette_index >= palette_count {
                return invalid(format!("Xbox named placement '{}' has no valid palette entry", name.name));
            }
            let tag_datum = reader.u32(palette_rows + palette_index * 48 + 12)?;
            let mut matches = tags.iter().filter(|tag| tag.id == tag_datum);
            let tag = matches.next().filter(|tag| tag.class == class && !tag.external)
                .ok_or_else(|| SparkError::Invalid(format!("Xbox named placement '{}' has no valid embedded tag", name.name)))?;
            let position = vec3(reader, row + 8)?;
            if matches.next().is_some() || position.iter().any(|value| !value.is_finite()) {
                return invalid(format!("Xbox named placement '{}' has an ambiguous tag or invalid pose", name.name));
            }
            result.push(NativeNamedObject {
                name: name.name.clone(),
                class: class.into(),
                index: index as u16,
                name_index,
                tag_path: tag.path.clone(),
                position,
            });
        }
    }
    result.sort_by_key(|object| object.name_index);
    Ok(result)
}

pub(super) fn xbox_scene_names(
    reader: &Reader,
    space: &Space,
    scenario: usize,
    tags: &[Tag],
) -> Result<std::collections::BTreeMap<String, String>> {
    let names = parse_names(reader, space, scenario)?;
    Ok(xbox_named_object_bindings(reader, space, scenario, &names, tags)?
        .into_iter()
        .filter_map(|object| {
            let block = NAMED_OBJECT_BLOCKS.iter().find(|entry| entry.2 == object.class)?;
            Some((format!("{}-{}", block.8, object.index), object.name))
        })
        .collect())
}

pub fn scenario_faction_body_readback(
    path: &Path, map: &MapInspection, name: &str,
) -> Result<Option<crate::native_operations::NativeFactionBodyBinding>> {
    with_scenario(path, map, |r, space, sc| {
        let names = parse_names(r, space, sc)?;
        let matches = names.iter().enumerate().filter(|(_, row)| row.name.eq_ignore_ascii_case(name)).collect::<Vec<_>>();
        let [(name_index, binding)] = matches.as_slice() else {
            return if matches.is_empty() { Ok(None) } else { invalid("Compiled faction body name is duplicated") };
        };
        if binding.name != name || binding.object_type != 0 || binding.object_index < 0 {
            return invalid("Compiled faction body name must bind a native biped");
        }
        let index = binding.object_index as usize;
        let (_, _, _, _, _, offset, palette, stride, kind) = NAMED_OBJECT_BLOCKS[1];
        let (at, count) = space.block(r, sc + offset, stride, 4096)?;
        if index >= count { return invalid("Compiled faction biped placement is missing"); }
        let p = at + index * stride;
        let permutation = r.u16(p + 6)? as i16;
        if r.u16(p + 2)? as usize != *name_index || r.u16(p + 4)? & 1 == 0 || permutation < -1 {
            return invalid("Compiled faction biped name, nonautomatic flag or permutation is invalid");
        }
        let mut diagnostics = Vec::new();
        let placed = placements(r, space, sc, (offset, palette, stride, kind), &map.tags, &mut diagnostics)?;
        if !diagnostics.is_empty() { return invalid("Compiled faction biped placement or palette is invalid"); }
        let object = &placed[index];
        let sources = map.tags.iter().filter(|tag| Some(tag.id) == object.tag_id && tag.class == "bipd" && !tag.external).collect::<Vec<_>>();
        let [tag] = sources.as_slice() else { return invalid("Compiled faction biped tag is missing or ambiguous"); };
        let arms_path = crate::native_operations::faction_arms_path(&tag.path);
        let (_, _, _, _, _, _, scenery_palette, _, _) = NAMED_OBJECT_BLOCKS[0];
        let (palette_at, palette_count) = space.block(r, sc + scenery_palette, 48, 4096)?;
        let carriers: Vec<_> = map.tags.iter().filter(|tag|
            tag.class == "scen" && tag.path.replace('\\', "/").eq_ignore_ascii_case(&arms_path)
        ).collect();
        let mut first_person_arms = false;
        if let [carrier] = carriers.as_slice() {
            for index in 0..palette_count {
                if r.u32(palette_at + index * 48 + 12)? != carrier.id { continue; }
                if first_person_arms || carrier.external || !carrier.references.iter().any(|reference|
                    reference.label == "Model" && map.tags.iter().any(|model| model.id == reference.target_id
                        && model.class == "mod2" && !model.external && model.path.replace('\\', "/") == arms_path)
                ) {
                    return invalid("Compiled faction arms carrier or its exact native model is invalid");
                }
                first_person_arms = true;
            }
        } else if carriers.len() > 1 {
            return invalid("Compiled faction arms carrier is ambiguous");
        }
        Ok(Some(crate::native_operations::NativeFactionBodyBinding {biped_tag_path: tag.path.replace('\\', "/"),
            permutation, index: index as u16, name_index: *name_index as u16, position: object.position, first_person_arms}))
    })
}
fn parse_names(r:&Reader,space:&Space,sc:usize)->Result<Vec<ScenarioLogicName>>{
    let(at,count)=space.block(r,sc+0x204,36,512)?;let mut names=vec![];
    for index in 0..count{let p=at+index*36;names.push(ScenarioLogicName{name:r.string(p,32)?,object_type:r.u16(p+32)? as i16,object_index:r.u16(p+34)? as i16});}Ok(names)
}
pub(crate) fn scenario_pickup_flags(path:&Path,map:&MapInspection)->Result<std::collections::BTreeMap<(&'static str,u16),u16>> {
    with_scenario(path,map,|reader,space,scenario|{
        let mut flags=std::collections::BTreeMap::new();
        for &(_,_,class,_,_,offset,_,stride,_) in NAMED_OBJECT_BLOCKS.iter().filter(|block| matches!(block.2,"weap"|"eqip")) {
            let (rows,count)=space.block(reader,scenario+offset,stride,4096)?;
            for index in 0..count { flags.insert((class,index as u16),reader.u16(rows+index*stride+4)?); }
        }
        Ok(flags)
    })
}
/// Named native weapons share the same bounded placement/name decoders.
pub fn scenario_weapon_readback(path:&Path,map:&MapInspection)->Result<(Vec<ScenarioLogicName>,Vec<ScenarioLogicWeapon>)>{
    with_scenario(path,map,|r,space,sc|{
        let names=parse_names(r,space,sc)?;let mut diagnostics=vec![];let placed=placements(r,space,sc,(0x270,0x27c,92,"Weapon"),&map.tags,&mut diagnostics)?;
        if !diagnostics.is_empty(){return invalid("Compiled mission weapon placement/palette is invalid");}
        let(at,_)=space.block(r,sc+0x270,92,4096)?;let mut weapons=vec![];
        for(index,object)in placed.iter().enumerate(){let targets=map.tags.iter().filter(|tag|Some(tag.id)==object.tag_id&&tag.class=="weap").collect::<Vec<_>>();if targets.len()!=1||object.position.iter().any(|v|!v.is_finite()){return invalid("Compiled mission weapon identity or position is invalid");}let p=at+index*92;weapons.push(ScenarioLogicWeapon{index,name_index:r.u16(p+2)? as i16,tag_path:targets[0].path.clone(),not_placed:r.u16(p+4)?,position:object.position,rotation_radians:object.rotation});}Ok((names,weapons))
    })
}
fn parse(r:&Reader,space:&Space,sc:usize,tags:&[Tag])->Result<ScenarioLogicReadback>{
    parse_placements(r,space,sc,tags,false)
}
fn parse_placements(r:&Reader,space:&Space,sc:usize,tags:&[Tag],all_vehicles:bool)->Result<ScenarioLogicReadback>{
    let names=parse_names(r,space,sc)?;
    let volumes=parse_volumes(r,space,sc)?;
    let(at,count)=space.block(r,sc+0x288,52,128)?;let mut groups=vec![];
    for index in 0..count{let p=at+index*52;let initial_value=r.f32(p+32)?;
        if !initial_value.is_finite(){return invalid("Compiled device group initial value is not finite");}
        groups.push(ScenarioLogicGroup{name:r.string(p,32)?,initial_value,flags:r.u32(p+36)?});
    }
    let mut devices=vec![];let mut vehicles=vec![];
    let mut blocks=vec![(0x294,0x2a0,64,"mach","Machine"),(0x2ac,0x2b8,64,"ctrl","Control")];
    // Vehicle1 is a standard native object type. Keep unrelated unnamed vehicle
    // inventories outside this optional marker readback; reuse the same decoder.
    if all_vehicles||names.iter().any(|name|name.object_type==1){blocks.push((0x240,0x24c,120,"vehi","Vehicle"));}
    for (offset,palette,stride,class,kind) in blocks {
        // Reuse the editor's native placement decoder; only the reverse name
        // binding is additional metadata absent from SceneObject.
        let mut diagnostics=vec![];
        let placed=placements(r,space,sc,(offset,palette,stride,kind),tags,&mut diagnostics)?;
        if !diagnostics.is_empty(){return invalid("Compiled Logic device placement/palette is invalid; review native diagnostics");}
        let (at,_)=space.block(r,sc+offset,stride,4096)?;
        for (index,object) in placed.into_iter().enumerate(){
            let targets=tags.iter().filter(|tag|Some(tag.id)==object.tag_id&&tag.class==class).collect::<Vec<_>>();
            if targets.len()!=1{return invalid("Compiled Logic device tag identity/class is missing or ambiguous");}
            let placement_at = at + index * stride;
            // Both 64-byte placements keep their class-specific flags after the common device flags.
            let usable_from_both_sides = if class == "ctrl" { Some(r.u32(placement_at + 48)? & 1 != 0) } else { None };
            let manual_activation = if class == "mach" { Some(r.u32(placement_at + 48)? & 1 != 0) } else { None };
            let device_flags = if class != "vehi" { Some(r.u32(placement_at + 44)?) } else { None };
            let interaction_disabled = device_flags.filter(|_| class == "ctrl").map(|flags| flags & (1 << 4) != 0);
            let initially_off = device_flags.map(|flags| flags & (1 << 1) != 0);
            let initially_open = device_flags.map(|flags| flags & 1 != 0);
            let custom_control_name = if class == "ctrl" { Some(r.u16(placement_at + 52)? as i16) } else { None };
            let placement=ScenarioLogicDevice{custom_control_name,interaction_disabled,manual_activation,initially_off,initially_open,power_group:if class=="vehi"{None}else{Some(r.u16(placement_at+40)? as i16)},position_group:if class=="vehi"{None}else{Some(r.u16(placement_at+42)? as i16)},usable_from_both_sides,class:class.into(),index,name_index:r.u16(placement_at+2)? as i16,
                tag_path:targets[0].path.clone(),position:object.position,rotation_radians:object.rotation};
            if class=="vehi"{vehicles.push(placement);}else{devices.push(placement);}
        }
    }
    Ok(ScenarioLogicReadback{groups,names,devices,vehicles,volumes})
}
#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "requires an owned copy of Xbox Silent Cartographer"]
    fn xbox_named_objects_follow_compiled_placement_rows() {
        use super::*;
        let path = std::path::PathBuf::from(
            std::env::var_os("SPARK_XBOX_B30_CACHE").expect("owned Xbox b30.map"),
        );
        let map = inspect_map(&path, None).unwrap();
        let expected_hash = "a6e2ae628f96b666922d6429541068c3e117e8aa5031d00d187b3c853630be0f";
        assert_eq!(map.sha256, expected_hash);
        assert_eq!(map.authored_object_names["Scenery-538"], "shaft_box_7");
        let objects = scenario_named_object_readback(&path, &map).unwrap();
        let target = objects.iter().find(|object| object.name == "shaft_box_7").unwrap();
        assert_eq!((target.class.as_str(), target.index, target.name_index), ("scen", 538, 21));
        assert!(target.tag_path.replace('\\', "/").eq_ignore_ascii_case("scenery/c_storage/c_storage"));
        assert_eq!(target.position, [29.490856, 26.535839, 18.045923]);
        assert_eq!(hash_file(&path).unwrap(), expected_hash);
    }

    #[test]
    fn regional_log_review_binds_each_observation_to_its_load_and_switch() {
        let native = NativeBspTransitions {
            cache_sha256: "a".repeat(64), bsp_count: 2, bsp_tag_paths: vec![],
            transitions: vec![NativeBspTransition {
                trigger_index: 4, trigger_name: "bsp0,1".into(), source_bsp: 0, destination_bsp: 1,
                arrival_marker: None, geometry: None,
            }],
        };
        let transfer = "chupathingyce: regional transfer: result=transferred tick=42 player=0 switch=0 volume=4 from=0 to=1 xyz=-12.500,2.100,3.000 root=e6a00431 definition=e7e0066c blocker=ffffffff";
        let failed = transfer.replace("result=transferred", "result=blocked_destination")
            .replace("blocker=ffffffff", "blocker=e7e0033d");
        let unrelated = transfer.replace("volume=4", "volume=9");
        let log = format!("{transfer}\nclock mcc: loaded mcc_maps\\test (12 tags, 400 bytes of runtime tags)\n{transfer}\n{failed}\n{unrelated}\nclock mcc: loaded mcc_maps\\other (1 tags, 4 bytes of runtime tags)\n{transfer}\n");
        let result = read_regional_transfer_log(log.as_bytes(), "test", &native, &[(0xe7e0066c, "bipd")].into()).unwrap();
        assert_eq!((result.matched_loads, result.transfers, result.rejections, result.unresolved_records), (1, 1, 1, 1));
        assert_eq!(result.directions.len(), 1);
        let direction = &result.directions[0];
        assert_eq!((direction.infantry, direction.vehicles, direction.unclassified, direction.rejections), (1, 0, 0, 1));
        assert_eq!(direction.last_rejected.as_ref().unwrap().blocker_datum.as_deref(), Some("e7e0033d"));
        assert_eq!(result.recent[0].position, [-12.5, 2.1, 3.]);
        assert_eq!(result.recent[0].blocker_datum, None);
        assert_eq!(result.recent[1].blocker_datum.as_deref(), Some("e7e0033d"));
        assert!(read_regional_transfer_log(transfer.as_bytes(), "test", &native, &Default::default()).is_err());
        assert!(parse_regional_transfer(&transfer.replace("-12.500", "NaN")).is_none());
    }

    #[test]
    fn native_trigger_membership_excludes_faces_of_rotated_volume() {
        let volume = super::ScenarioLogicVolumeGeometry {
            forward: [0., 1., 0.],
            up: [0., 0., 1.],
            corner: [3., 5., 7.],
            dimensions: [4., 6., 8.],
        };
        assert!(volume.contains_native_interior([0., 7., 11.]));
        for boundary in [
            [3., 7., 11.], [-3., 7., 11.], [0., 5., 11.],
            [0., 9., 11.], [0., 7., 7.], [0., 7., 15.],
        ] {
            assert!(volume.contains(boundary));
            assert!(!volume.contains_native_interior(boundary));
        }
    }

    use super::*;
    #[test]
    #[ignore = "Requires two explicitly selected legitimate multiplayer caches"]
    fn installed_native_gameplay_merge_budget() {
        let base = std::path::PathBuf::from(std::env::var_os("SPARK_NATIVE_BASE_CACHE").unwrap());
        let donor = std::path::PathBuf::from(std::env::var_os("SPARK_NATIVE_DONOR_CACHE").unwrap());
        let base_inspection = inspect_map(&base, base.parent()).unwrap();
        let donor_inspection = inspect_map(&donor, donor.parent()).unwrap();
        let budget = scenario_gameplay_merge_budget(&base, &base_inspection, &donor, &donor_inspection).unwrap();
        assert_eq!(scenario_region_starts(&base, &base_inspection).unwrap().len(), budget.player_starts.existing);
        assert_eq!(scenario_region_starts(&donor, &donor_inspection).unwrap().len(), budget.player_starts.donor);
        assert_eq!(scenario_netgame_pickups(&base, &base_inspection).unwrap().len(), budget.netgame_equipment.existing);
        assert_eq!(scenario_netgame_pickups(&donor, &donor_inspection).unwrap().len(), budget.netgame_equipment.donor);
        assert_eq!(base_inspection.sha256, hash_file(&base).unwrap());
        assert_eq!(donor_inspection.sha256, hash_file(&donor).unwrap());
        println!("Native scenario budgets {}", serde_json::to_string(&budget).unwrap());
    }

    #[test]
    fn scenario_structure_slots_resolve_exact_datums_with_duplicate_leaf_names() {
        let mut bytes = vec![0u8; 2048];
        let start = 0x600usize;
        bytes[0x5a4..0x5a8].copy_from_slice(&2u32.to_le_bytes());
        bytes[0x5a8..0x5ac].copy_from_slice(&(start as u32).to_le_bytes());
        let tags: Vec<_> = [("levels/first/region", 0xa001u32), ("levels/second/region", 0xb002)].into_iter()
            .enumerate().map(|(index, (path, id))| Tag {
                id, index, path: path.into(), class: "sbsp".into(), data_offset: None, external: false,
                fields: vec![], references: vec![], primary_bitmap_status: None, shader_preview: None,
            }).collect();
        for (index, tag) in tags.iter().rev().enumerate() {
            let row = start + index * 32;
            bytes[row + 16..row + 20].copy_from_slice(b"psbs");
            bytes[row + 28..row + 32].copy_from_slice(&tag.id.to_le_bytes());
        }
        let space = Space { begin: 0, end: bytes.len(), address: 0 };
        assert_eq!(read_bsp_tag_paths(&Reader(&bytes), &space, 0, &tags).unwrap(), ["levels/second/region", "levels/first/region"]);
        bytes[start + 28..start + 32].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(read_bsp_tag_paths(&Reader(&bytes), &space, 0, &tags).is_err());
    }

    #[test]
    fn extended_native_placement_limits_are_mcc_only() {
        assert_eq!([player_start_limit(13), netgame_equipment_limit(13)], [1024, 512]);
        for classic in [5, 6, 7, 609] {
            assert_eq!([player_start_limit(classic), netgame_equipment_limit(classic)], [256, 200]);
        }
    }

    #[test]
    fn native_gameplay_counts_use_distinct_bounded_scenario_arrays() {
        let mut bytes = vec![0u8; 8192];
        for (block, count, start) in [(0x354, 3u32, 0x600u32), (0x384, 5, 0x800), (0x378, 9, 0x1000), (0x240, 7, 0x1600)] {
            bytes[block..block + 4].copy_from_slice(&count.to_le_bytes());
            bytes[block + 4..block + 8].copy_from_slice(&start.to_le_bytes());
        }
        let space = Space { begin: 0, end: bytes.len(), address: 0 };
        assert_eq!(native_gameplay_counts(&Reader(&bytes), &space, 0).unwrap(), [3, 5, 9, 7]);
        bytes[0x37c..0x380].copy_from_slice(&8000u32.to_le_bytes());
        assert!(native_gameplay_counts(&Reader(&bytes), &space, 0).is_err());
    }

    #[test]
    fn native_camera_cache_offsets_and_bounds_are_independent_of_devices(){
        let mut bytes=vec![0u8;4096];bytes[0x4f0..0x4f4].copy_from_slice(&1u32.to_le_bytes());bytes[0x4f4..0x4f8].copy_from_slice(&0x800u32.to_le_bytes());bytes[0x804..0x809].copy_from_slice(b"intro");for(offset,value)in [(40,1f32),(44,2.),(48,3.),(52,0.5),(56,-0.2),(60,0.1),(64,1.2)]{bytes[0x800+offset..0x804+offset].copy_from_slice(&value.to_le_bytes());}
        let space=Space{begin:0,end:bytes.len(),address:0};let points=parse_cameras(&Reader(&bytes),&space,0).unwrap();assert_eq!(points.len(),1);assert_eq!(points[0].name,"intro");assert_eq!(points[0].position,[1.,2.,3.]);assert_eq!(points[0].orientation_radians,[0.5,-0.2,0.1]);assert_eq!(points[0].fov_radians,1.2);
        bytes[0x4f0..0x4f4].copy_from_slice(&513u32.to_le_bytes());assert!(parse_cameras(&Reader(&bytes),&space,0).is_err());bytes[0x4f0..0x4f4].copy_from_slice(&1u32.to_le_bytes());bytes[0x828..0x82c].copy_from_slice(&f32::NAN.to_le_bytes());assert!(parse_cameras(&Reader(&bytes),&space,0).is_err());
    }
    fn fixture()->(Vec<u8>,Vec<Tag>){
        let mut bytes=vec![0u8;4096];
        let block=|bytes:&mut [u8],at:usize,count:u32,pointer:u32|{bytes[at..at+4].copy_from_slice(&count.to_le_bytes());bytes[at+4..at+8].copy_from_slice(&pointer.to_le_bytes());};
        block(&mut bytes,0x204,1,0x700);bytes[0x700..0x706].copy_from_slice(b"deploy");bytes[0x720..0x722].copy_from_slice(&8u16.to_le_bytes());
        block(&mut bytes,0x360,1,0x800);bytes[0x800..0x802].copy_from_slice(&1u16.to_le_bytes());bytes[0x804..0x807].copy_from_slice(b"hub");
        bytes[0x830..0x834].copy_from_slice(&1f32.to_le_bytes());bytes[0x844..0x848].copy_from_slice(&1f32.to_le_bytes());
        for at in [0x854,0x858,0x85c]{bytes[at..at+4].copy_from_slice(&4f32.to_le_bytes());}
        block(&mut bytes,0x2ac,1,0xa00);block(&mut bytes,0x2b8,1,0xb00);bytes[0xb00..0xb04].copy_from_slice(b"lrtc");bytes[0xb0c..0xb10].copy_from_slice(&12u32.to_le_bytes());
        let tag=serde_json::from_value(serde_json::json!({"id":12,"index":0,"class":"ctrl","path":"devices/terminal","dataOffset":null,"external":false,"fields":[],"references":[]})).unwrap();
        (bytes,vec![tag])
    }
    #[test]
    #[ignore = "Requires an explicitly selected owned/legitimate native map; read-only format acceptance only"]
    fn installed_native_cache_marker_readback_is_read_only(){
        let path=std::path::PathBuf::from(std::env::var_os("SPARK_NATIVE_LOGIC_CACHE").expect("Explicit native cache required"));
        let before=hash_file(&path).unwrap();let inspection=inspect_map(&path,None).unwrap();
        let read=scenario_logic_readback(&path,&inspection).unwrap();
        assert_eq!(before,hash_file(&path).unwrap());
        if std::env::var_os("SPARK_NATIVE_LOGIC_REQUIRE_MARKERS").is_some(){assert!(!read.names.is_empty()&&!read.devices.is_empty()&&!read.volumes.is_empty(),"Selected campaign cache must exercise actual named devices and volumes");}
        println!("Native marker readback: cacheSHA={before}; version={}; names={}; devices={}; volumes={}; originalUnchanged=true",inspection.header.version,read.names.len(),read.devices.len(),read.volumes.len());
    }
    #[test]
    fn xbox_named_objects_reject_duplicate_names_and_failed_tag_bindings() {
        let (mut bytes, tags) = fixture();
        let checked = |bytes: &[u8], tags: &[Tag]| {
            let space = Space { begin: 0, end: bytes.len(), address: 0 };
            let reader = Reader(bytes);
            let names = parse_names(&reader, &space, 0).unwrap();
            xbox_named_object_bindings(&reader, &space, 0, &names, tags)
        };
        // The Xbox runtime builds this forward metadata from the placement.
        bytes[0x720..0x724].fill(0xff);
        let initial = checked(&bytes, &tags).unwrap();
        assert_eq!(initial[0].name, "deploy");
        assert_eq!(initial[0].tag_path, "devices/terminal");
        let mut wrong_tags = tags.clone();
        wrong_tags[0].class = "scen".into();
        assert!(checked(&bytes, &wrong_tags).unwrap_err().to_string().contains("no valid embedded tag"));
        // Two control placements pointing at the same scenario name are ambiguous.
        bytes[0x2ac..0x2b0].copy_from_slice(&2u32.to_le_bytes());
        assert!(checked(&bytes, &tags).unwrap_err().to_string().contains("ambiguous"));
    }

    #[test]
    fn native_marker_layout_reads_basis_names_and_exact_device_reference(){
        let (bytes,tags)=fixture();let space=Space{begin:0,end:bytes.len(),address:0};let read=parse(&Reader(&bytes),&space,0,&tags).unwrap();
        assert_eq!(read.names[0].name,"deploy");assert_eq!(read.names[0].object_type,8);assert_eq!(read.devices[0].tag_path,"devices/terminal");
        assert_eq!(read.volumes[0].name,"hub");assert_eq!(read.volumes[0].geometry.as_ref().unwrap().forward,[1.,0.,0.]);assert_eq!(read.volumes[0].geometry.as_ref().unwrap().up,[0.,0.,1.]);assert_eq!(read.volumes[0].geometry.as_ref().unwrap().dimensions,[4.;3]);
    }
    #[test]
    fn vehicle_name_reverse_binding_uses_native_vehicle_stride_and_palette(){
        let(mut bytes,mut tags)=fixture();
        bytes[0x204..0x208].copy_from_slice(&2u32.to_le_bytes());bytes[0x724..0x736].copy_from_slice(b"extraction_pelican");bytes[0x744..0x746].copy_from_slice(&1u16.to_le_bytes());
        for(at,pointer)in[(0x240,0xc00u32),(0x24c,0xd00u32)]{bytes[at..at+4].copy_from_slice(&1u32.to_le_bytes());bytes[at+4..at+8].copy_from_slice(&pointer.to_le_bytes());}
        bytes[0xc02..0xc04].copy_from_slice(&1u16.to_le_bytes());bytes[0xc08..0xc0c].copy_from_slice(&4f32.to_le_bytes());bytes[0xd00..0xd04].copy_from_slice(b"ihev");bytes[0xd0c..0xd10].copy_from_slice(&13u32.to_le_bytes());
        let mut tag=tags[0].clone();tag.id=13;tag.class="vehi".into();tag.path="vehicles/pelican/pelican".into();tags.push(tag);
        let space=Space{begin:0,end:bytes.len(),address:0};let read=parse(&Reader(&bytes),&space,0,&tags).unwrap();assert_eq!(read.devices.len(),1);assert_eq!(read.vehicles.len(),1);assert_eq!(read.vehicles[0].name_index,1);assert_eq!(read.vehicles[0].tag_path,"vehicles/pelican/pelican");assert_eq!(read.vehicles[0].position,[4.,0.,0.]);assert_eq!(read.names[1].object_type,1);
        bytes[0xc00..0xc02].copy_from_slice(&1u16.to_le_bytes());assert!(parse(&Reader(&bytes),&space,0,&tags).is_err());
    }
    #[test]
    fn full_placement_readback_includes_unnamed_vehicles_without_broadening_marker_checks(){
        let(mut bytes,mut tags)=fixture();for(at,pointer)in[(0x240,0xc00u32),(0x24c,0xd00u32)]{bytes[at..at+4].copy_from_slice(&1u32.to_le_bytes());bytes[at+4..at+8].copy_from_slice(&pointer.to_le_bytes());}
        bytes[0xc02..0xc04].copy_from_slice(&u16::MAX.to_le_bytes());bytes[0xc08..0xc0c].copy_from_slice(&4f32.to_le_bytes());bytes[0xd00..0xd04].copy_from_slice(b"ihev");bytes[0xd0c..0xd10].copy_from_slice(&13u32.to_le_bytes());
        let mut tag=tags[0].clone();tag.id=13;tag.class="vehi".into();tag.path="vehicles/pelican/pelican".into();tags.push(tag);
        let space=Space{begin:0,end:bytes.len(),address:0};assert!(parse(&Reader(&bytes),&space,0,&tags).unwrap().vehicles.is_empty());
        let read=parse_placements(&Reader(&bytes),&space,0,&tags,true).unwrap();assert_eq!(read.vehicles.len(),1);assert_eq!(read.vehicles[0].name_index,-1);assert_eq!(read.vehicles[0].position,[4.,0.,0.]);
        bytes[0xc00..0xc02].copy_from_slice(&1u16.to_le_bytes());assert!(parse_placements(&Reader(&bytes),&space,0,&tags,true).is_err());
    }
    #[test]
    fn native_device_groups_read_real_initial_values_and_device_aliases(){
        let(mut bytes,tags)=fixture();bytes[0x288..0x28c].copy_from_slice(&2u32.to_le_bytes());bytes[0x28c..0x290].copy_from_slice(&0xe00u32.to_le_bytes());
        bytes[0xe00..0xe1a].copy_from_slice(b"extraction_pelican_boarded");bytes[0xe34..0xe4d].copy_from_slice(b"extraction_pelican_called");
        bytes[0xa28..0xa2a].copy_from_slice(&1u16.to_le_bytes());bytes[0xa2a..0xa2c].copy_from_slice(&u16::MAX.to_le_bytes());
        let space=Space{begin:0,end:bytes.len(),address:0};let read=parse(&Reader(&bytes),&space,0,&tags).unwrap();assert_eq!(read.groups.len(),2);assert_eq!(read.groups[0].name,"extraction_pelican_boarded");assert_eq!(read.groups[1].initial_value,0.);assert_eq!(read.groups[0].flags,0);assert_eq!(read.devices[0].power_group,Some(1));assert_eq!(read.devices[0].position_group,Some(-1));
        bytes[0xe20..0xe24].copy_from_slice(&f32::NAN.to_le_bytes());assert!(parse(&Reader(&bytes),&space,0,&tags).is_err());bytes[0xe20..0xe24].copy_from_slice(&0f32.to_le_bytes());bytes[0x288..0x28c].copy_from_slice(&129u32.to_le_bytes());assert!(parse(&Reader(&bytes),&space,0,&tags).is_err());
    }
    #[test]
    fn axis_aligned_union_does_not_expose_unused_oriented_basis(){
        let (mut bytes,tags)=fixture();bytes[0x800..0x802].copy_from_slice(&0u16.to_le_bytes());
        bytes[0x830..0x834].copy_from_slice(&f32::NAN.to_le_bytes());
        let space=Space{begin:0,end:bytes.len(),address:0};
        let read=parse(&Reader(&bytes),&space,0,&tags).unwrap();assert!(read.volumes[0].geometry.is_none());
    }
    #[test]
    fn malformed_native_marker_pointers_types_and_tags_are_refused(){
        let (bytes,tags)=fixture();let space=Space{begin:0,end:bytes.len(),address:0};
        let mut broken=bytes.clone();broken[0x364..0x368].copy_from_slice(&4090u32.to_le_bytes());assert!(parse(&Reader(&broken),&space,0,&tags).is_err());
        let mut broken=bytes.clone();broken[0x800..0x802].copy_from_slice(&9u16.to_le_bytes());assert!(parse(&Reader(&broken),&space,0,&tags).is_err());
        let mut broken=bytes.clone();broken[0xa00..0xa02].copy_from_slice(&1u16.to_le_bytes());assert!(parse(&Reader(&broken),&space,0,&tags).is_err());
        let mut broken=bytes;broken[0xb0c..0xb10].copy_from_slice(&99u32.to_le_bytes());assert!(parse(&Reader(&broken),&space,0,&tags).is_err());
    }
}

/// Standard H1 command-list block (scenario+0x438); fixed-layout native data.
/// Runtime-generated BSP/surface cache fields are deliberately not source edits.
pub fn scenario_command_readback(path:&Path,inspection:&MapInspection)->Result<Vec<crate::native_operations::NativeCommandList>>{with_scenario(path,inspection,parse_commands)}
fn parse_commands(r:&Reader,space:&Space,sc:usize)->Result<Vec<crate::native_operations::NativeCommandList>>{
 use crate::native_operations::{NativeCommandList,NativeCommand};
 let(at,n)=space.block(r,sc+0x438,96,256)?;let mut lists=vec![];
 for index in 0..n{let p=at+index*96;let bits=r.u32(p+32)?;if bits&!63!=0{return invalid("Compiled command list has unknown flags");}let(c,cn)=space.block(r,p+48,32,64)?;let(points,pn)=space.block(r,p+60,20,64)?;let mut commands=vec![];
  for i in 0..cn{let a=c+i*32;let atom=crate::native_operations::COMMAND_ATOMS.get(r.u16(a)? as usize).ok_or_else(||SparkError::Invalid("Compiled command action unsupported".into()))?;commands.push(NativeCommand{atom:(*atom).into(),modifier:r.u16(a+2)? as i16,parameters:[r.f32(a+4)?,r.f32(a+8)?],point1:r.u16(a+12)? as i16,point2:r.u16(a+14)? as i16,animation:r.u16(a+16)? as i16,script:r.u16(a+18)? as i16,recording:r.u16(a+20)? as i16,command:r.u16(a+22)? as i16,object_name:r.u16(a+24)? as i16});}
  let mut positions=vec![];for i in 0..pn{positions.push(vec3(r,points+i*20)?);}let list=NativeCommandList{index:index as u16,name:r.string(p,32)?,flags:std::array::from_fn(|i|bits&(1<<i)!=0),bsp:r.u16(p+44)? as i16,commands,points:positions};list.validate()?;lists.push(list);
 }Ok(lists)
}

#[cfg(test)]mod command_tests{
 use super::*;
 #[test]fn native_command_cache_uses_bounded_actions_parameters_references_and_points(){
  let mut bytes=vec![0u8;4096];for(at,value)in [(0x438,1u32),(0x43c,0x800),(0x830,1),(0x834,0x900),(0x83c,1),(0x840,0xa00)]{bytes[at..at+4].copy_from_slice(&value.to_le_bytes());}bytes[0x800..0x805].copy_from_slice(b"route");bytes[0x82c..0x82e].copy_from_slice(&65535u16.to_le_bytes());bytes[0x900..0x902].copy_from_slice(&1u16.to_le_bytes());for at in [0x90e,0x910,0x912,0x914,0x916,0x918]{bytes[at..at+2].copy_from_slice(&65535u16.to_le_bytes());}bytes[0x904..0x908].copy_from_slice(&1.25f32.to_le_bytes());for(i,n)in [1f32,2.,3.].into_iter().enumerate(){bytes[0xa00+i*4..0xa04+i*4].copy_from_slice(&n.to_le_bytes());}let space=Space{begin:0,end:bytes.len(),address:0};let read=parse_commands(&Reader(&bytes),&space,0).unwrap();assert_eq!(read[0].commands[0].atom,"go_to");assert_eq!(read[0].commands[0].parameters,[1.25,0.]);assert_eq!(read[0].commands[0].point1,0);assert_eq!(read[0].points,[[1.,2.,3.]]);
  let mut bad=bytes.clone();bad[0x900..0x902].copy_from_slice(&28u16.to_le_bytes());assert!(parse_commands(&Reader(&bad),&space,0).is_err());bad=bytes.clone();bad[0x834..0x838].copy_from_slice(&4090u32.to_le_bytes());assert!(parse_commands(&Reader(&bad),&space,0).is_err());bad=bytes.clone();bad[0x90c..0x90e].copy_from_slice(&1u16.to_le_bytes());assert!(parse_commands(&Reader(&bad),&space,0).is_err());bad=bytes;bad[0xa00..0xa04].copy_from_slice(&f32::NAN.to_le_bytes());assert!(parse_commands(&Reader(&bad),&space,0).is_err());
 }
}
