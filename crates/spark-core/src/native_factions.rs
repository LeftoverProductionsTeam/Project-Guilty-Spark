//! Forerunner's documented native faction controls/equipment profiles.
//! Uses the existing reviewed source writer; never grants inventory or edits originals.
use super::*;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct ExtractionPassengerFare {
    pub faction: String,
    pub destination: String,
    pub price: u32,
}

pub fn validate_passenger_fares(fares: &[ExtractionPassengerFare]) -> Result<()> {
    let mut seen = std::collections::BTreeSet::new();
    for fare in fares {
        if !matches!(fare.faction.as_str(), "unsc" | "cov") || !seen.insert(&fare.faction) {
            return invalid("Set at most one passenger fare for each faction");
        }
        if !(1..=1_000_000).contains(&fare.price) {
            return invalid("Enter 1 to 1,000,000 whole credits or choose free insertion");
        }
        let label = &fare.destination;
        if label.is_empty() || label.len() > 31 || label.starts_with(' ')
            || !label.bytes().all(|b| b.is_ascii_alphanumeric() || b" ._'-".contains(&b))
        {
            return invalid("Use 1–31 English letters, digits, spaces, dots, underscores, apostrophes or hyphens for the destination. Start without a space.");
        }
    }
    Ok(())
}

/// Passenger insertion is independent of cargo delivery and ground evacuation.
pub fn check_passenger_routes(cache: &Path, map: &crate::maps::MapInspection, fares: &[ExtractionPassengerFare]) -> Result<()> {
    use crate::maps;
    validate_passenger_fares(fares)?;
    if fares.is_empty() { return Ok(()); }
    if map.header.version != 13 || map.header.scenario_type != 1 || map.header.extended {
        return invalid("Passenger fares require a regional MCC Extraction multiplayer map");
    }
    let logic = maps::scenario_logic_readback(cache, map)?;
    for fare in fares {
        check_passenger_aircraft(&logic, fare.faction == "cov")?;
    }
    Ok(())
}

pub fn check_passenger_aircraft(logic: &crate::maps::ScenarioLogicReadback, covenant: bool) -> Result<()> {
    let craft = if covenant { "spirit" } else { "pelican" };
    let ship = format!("extraction_{craft}");
    if !crate::native_logic::bound_vehicle(logic, &ship) {
        return invalid(format!("Name one passenger aircraft {ship} in Vehicles or keep this route free"));
    }
    for name in [format!("{ship}_zone"), format!("{craft}_return")] {
        if logic.volumes.iter().filter(|row| row.name == name).count() != 1 {
            return invalid(format!("Add one {name} area in Pickup & return areas or keep this route free"));
        }
    }
    for name in [format!("{ship}_boarded"), format!("{ship}_landed")] {
        if logic.groups.iter().filter(|row| row.name == name).count() != 1 {
            return invalid(format!("The {craft} route needs one device group named {name}. Check the flight setup or keep this route free."));
        }
    }
    Ok(())
}

#[test]
fn passenger_fares_match_native_limits() {
    let one = ExtractionPassengerFare { faction:"unsc".into(), destination:"O'Neil Ridge-2.1_A".into(), price:1 };
    let mut two = ExtractionPassengerFare { faction:"cov".into(), destination:"X".repeat(31), price:1_000_000 };
    assert!(validate_passenger_fares(&[]).is_ok());
    assert!(validate_passenger_fares(&[one.clone(), two.clone()]).is_ok());
    assert!(validate_passenger_fares(&[one.clone(), one]).is_err());
    for price in [0, 1_000_001] {
        two.price = price;
        assert!(validate_passenger_fares(std::slice::from_ref(&two)).is_err());
    }
    two.price = 37;
    for label in ["", " A", "Main/Base", "é", &"a".repeat(32)] {
        two.destination = label.into();
        assert!(validate_passenger_fares(std::slice::from_ref(&two)).is_err());
    }
}


#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExtractionSupplyStore {
    pub faction: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub destination: Option<[f32; 3]>,
    pub offers: Vec<ExtractionSupplyOffer>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExtractionSupplyOffer {
    pub class: String,
    pub tag_path: String,
    pub price: u32,
}

pub fn validate_extraction_supply(stores: &[ExtractionSupplyStore]) -> Result<()> {
    let mut factions = std::collections::BTreeSet::new();
    for store in stores {
        if !matches!(store.faction.as_str(), "unsc" | "cov") || !factions.insert(&store.faction)
            || store.offers.is_empty() || store.offers.len() > 32
            || store.destination.is_some_and(|point| point.iter().any(|axis| !axis.is_finite() || axis.abs() > 8192.))
        {
            return invalid("Choose up to 32 supplies for each faction and a valid delivery point");
        }
        let mut offers = std::collections::BTreeSet::new();
        for offer in &store.offers {
            if !matches!(offer.class.as_str(), "weap" | "eqip" | "vehi")
                || !(1..=1_000_000).contains(&offer.price)
                || offer.tag_path.is_empty() || offer.tag_path.len() > 255
                || offer.tag_path != supply_tag_path(&offer.tag_path)
                || !offers.insert((&offer.class, &offer.tag_path))
            {
                return invalid("Use distinct native weapons, equipment or vehicles priced from 1 to 1,000,000 credits");
            }
            safe_relative(&offer.tag_path)?;
        }
    }
    Ok(())
}

#[test]
fn extraction_supply_validates_distinct_affordable_offers() {
    let mut store = ExtractionSupplyStore {
        faction: "unsc".into(), destination: None,
        offers: vec![ExtractionSupplyOffer { class: "weap".into(), tag_path: "weapons/rocket launcher/rocket launcher".into(), price: 120 }],
    };
    assert!(validate_extraction_supply(std::slice::from_ref(&store)).is_ok());
    store.offers.push(store.offers[0].clone());
    assert!(validate_extraction_supply(std::slice::from_ref(&store)).is_err());
    store.offers.pop();
    store.offers[0].price = 1_000_001;
    assert!(validate_extraction_supply(&[store]).is_err());
}

fn supply_tag_path(path: &str) -> String { path.replace('\\', "/").to_ascii_lowercase() }

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractionSupplyRoute {
    pub(crate) faction: String,
    bsp: u16,
    route: u16,
    zone: usize,
    approach: u16,
    release: u16,
    departure: u16,
    cargo: u16,
    success_group: usize,
    abort_group: usize,
    position: [f32; 3],
    #[serde(skip)]
    bounds: crate::maps::ScenarioLogicVolumeGeometry,
}

pub fn extraction_supply_routes(
    cache: &Path, map: &crate::maps::MapInspection,
) -> Result<Vec<ExtractionSupplyRoute>> {
    use crate::maps;
    if map.header.version != 13 || map.header.scenario_type != 1 || map.header.extended {
        return Ok(vec![]);
    }
    let logic = maps::scenario_logic_readback(cache, map)?;
    if !logic.volumes.iter().any(|zone| matches!(zone.name.as_str(), "supply_unsc_drop_zone" | "supply_cov_drop_zone")) {
        return Ok(vec![]);
    }
    let flags = maps::scenario_flag_readback(cache, map)?;
    let commands = maps::scenario_command_readback(cache, map)?;
    let mut routes = Vec::new();
    for (faction, terminal) in [("unsc", "extraction_unsc"), ("cov", "extraction_covenant")] {
        let prefix = format!("supply_{faction}");
        let zone_name = format!("{prefix}_drop_zone");
        let mut zones = logic.volumes.iter().enumerate().filter(|(_, row)| row.name == zone_name);
        let Some((zone, volume)) = zones.next() else { continue; };
        let fault = || crate::SparkError::Invalid(format!("The {faction} supply route is missing a unique native terminal, pad, marker or delivery signal"));
        let bounds = volume.geometry.as_ref().filter(|geometry| geometry.valid()).ok_or_else(fault)?;
        let mut terminals = logic.names.iter().enumerate().filter(|(_, row)| row.name == terminal);
        let (terminal_index, terminal_name) = terminals.next().ok_or_else(fault)?;
        if zones.next().is_some() || terminals.next().is_some() || terminal_name.object_type != 8
            || !logic.devices.iter().any(|device| device.class == "ctrl" && device.name_index as usize == terminal_index
                && device.index == terminal_name.object_index as usize && device.interaction_disabled == Some(false)
                && device.initially_off == Some(false))
        {
            return Err(fault());
        }
        let list_name = format!("{prefix}_delivery");
        let mut lists = commands.iter().filter(|list| list.name == list_name);
        let list = lists.next().filter(|row| row.bsp >= 0 && (row.bsp as usize) < map.mesh.parts.len()
            && row.points.len() >= 3 && !row.commands.is_empty()).ok_or_else(fault)?;
        if lists.next().is_some() { return Err(fault()); }
        let flag = |suffix| {
            let name = format!("{prefix}_{suffix}");
            let mut matches = flags.iter().filter(|row| row.name == name);
            matches.next().filter(|_| matches.next().is_none()).ok_or_else(fault)
        };
        let group = |suffix| {
            let name = format!("{prefix}_{suffix}");
            let mut matches = logic.groups.iter().enumerate().filter(|(_, row)| row.name == name);
            matches.next().filter(|(_, row)| row.initial_value == 0. && row.flags == 0 && matches.next().is_none())
                .map(|(index, _)| index).ok_or_else(fault)
        };
        let approach = flag("in")?;
        let release = flag("release")?;
        let departure = flag("out")?;
        let cargo = flag("cargo")?;
        let coincides = |a: [f32; 3], b: [f32; 3]| a.into_iter().zip(b).all(|(x, y)| (x-y).abs() < 0.005);
        if !coincides(release.position, list.points[0]) || !coincides(departure.position, *list.points.last().unwrap())
            || !bounds.contains_native_interior(cargo.position) {
            return Err(fault());
        }
        routes.push(ExtractionSupplyRoute {
            faction: faction.into(), bsp: list.bsp as u16, route: list.index, zone,
            approach: approach.index, release: release.index, departure: departure.index,
            cargo: cargo.index, success_group: group("delivered")?, abort_group: group("aborted")?,
            position: cargo.position, bounds: bounds.clone(),
        });
    }
    Ok(routes)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompiledExtractionSupplyOffer {
    #[serde(flatten)]
    offer: ExtractionSupplyOffer,
    tag_id: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompiledExtractionSupplyStore {
    pub(crate) route: ExtractionSupplyRoute,
    pub(crate) offers: Vec<CompiledExtractionSupplyOffer>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExtractionSupplyReceiptOffer<'a> {
    pub faction: &'a str,
    #[serde(flatten)]
    pub offer: &'a CompiledExtractionSupplyOffer,
}

/// Resolve only the existing faction delivery contracts in the exact output.
/// A location override moves the cargo within its authored pad, never the flight.
pub fn compile_extraction_supply(
    cache: &Path, map: &crate::maps::MapInspection, stores: &[ExtractionSupplyStore],
) -> Result<Vec<CompiledExtractionSupplyStore>> {
    validate_extraction_supply(stores)?;
    if stores.is_empty() { return Ok(vec![]); }
    let routes = extraction_supply_routes(cache, map)?;
    let mut result = Vec::with_capacity(stores.len());
    for store in stores {
        let mut route = routes.iter().find(|route| route.faction == store.faction).cloned()
            .ok_or_else(|| crate::SparkError::Invalid(format!("The compiled map is missing the {} supply route", store.faction)))?;
        if let Some(position) = store.destination {
            // Keep the cargo close to the reviewed release lane, with room
            // to correct the actual point without rebaking the waypoints.
            if position.iter().zip(route.position).any(|(a, b)| (a-b).abs() > 0.75) {
                return invalid("Keep the delivery point within 0.75 units of the authored cargo marker");
            }
            route.position = position;
        }
        let pose = route.position;
        let samples = [[0.,0.], [0.6,0.], [-0.6,0.], [0.,0.6], [0.,-0.6]]
            .map(|[x,y]| [pose[0]+x, pose[1]+y, pose[2]]);
        if !samples.iter().all(|point| route.bounds.contains_native_interior(*point))
            || !crate::maps::bsp_point_locations(cache, map, &samples, Some(2.))?.iter().all(|location|
                location.bsps == [route.bsp] && location.ground.iter().any(|ground|
                    ground.bsp == route.bsp && (0.05..=1.6).contains(&(pose[2]-ground.z))))
        {
            return invalid(format!("The {} delivery point must be over clear ground inside its authored drop zone", store.faction));
        }
        let mut offers = Vec::with_capacity(store.offers.len());
        for offer in &store.offers {
            let mut tags = map.tags.iter().filter(|tag| tag.class == offer.class && supply_tag_path(&tag.path) == offer.tag_path);
            let tag = tags.next().filter(|tag| !tag.external && tag.data_offset.is_some() && tags.next().is_none())
                .ok_or_else(|| crate::SparkError::Invalid(format!("{} is missing or ambiguous in the compiled map", offer.tag_path)))?;
            offers.push(CompiledExtractionSupplyOffer { offer: offer.clone(), tag_id: tag.id });
        }
        result.push(CompiledExtractionSupplyStore { route, offers });
    }
    Ok(result)
}

// Parse each device's group references once, shared by faction and squad checks.
fn device_group_bindings(fields: &str) -> Result<Vec<(&'static str, u16, [i16; 2])>> {
    let mut result = vec![];
    for (array, class) in [("controls", "ctrl"), ("machines", "mach")] {
        let table = array_listing(fields, array)?;
        for (index, item) in array_items(&table, array)?.into_iter().enumerate() {
            let row = direct_struct_fields(item)?;
            result.push((
                class,
                u16::try_from(index).map_err(|_| {
                    crate::SparkError::Invalid("Native device index exceeds its field".into())
                })?,
                [
                    native_index(&row, "power_group")?,
                    native_index(&row, "position_group")?,
                ],
            ));
        }
    }
    Ok(result)
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NativeFactionKit {
    pub faction: String,
    pub control_tag_path: String,
    pub position: [f32; 3],
    pub rotation_radians: [f32; 3],
    pub profile: crate::firefight::NativePlayerProfile,
}
impl NativeFactionKit {
    pub fn name(&self) -> String {
        format!("extraction_{}", self.faction)
    }
    pub fn validate(&self) -> Result<()> {
        if !["unsc", "covenant"].contains(&self.faction.as_str()) {
            return invalid("Choose a native UNSC or Covenant faction");
        }
        validate_hub_pose(&self.control_tag_path, self.position, self.rotation_radians)?;
        crate::firefight::native_equipment_profile_arguments(&self.profile, 0, &self.name())?;
        Ok(())
    }
}
fn named(fields: &str, array: &str) -> Result<Vec<String>> {
    array_items(&array_listing(fields, array)?, array)?
        .iter()
        .map(|row| native_name(&direct_struct_fields(row)?))
        .collect()
}
pub(super) fn groups(fields: &str) -> Result<Vec<(String, f32, bool)>> {
    array_items(&array_listing(fields, "device_groups")?, "device_groups")?
        .iter()
        .map(|row| {
            let root = direct_struct_fields(row)?;
            let flat = root.lines().map(str::trim).collect::<Vec<_>>().join("\n");
            Ok((
                native_name(&root)?,
                number(&root, "initial_value")? as f32,
                number(&flat, "can_change_only_once")? != 0.,
            ))
        })
        .collect()
}
pub(super) fn validate_batch(kits: &[NativeFactionKit]) -> Result<()> {
    if kits.is_empty() || kits.len() > 2 {
        return invalid("Review one or both faction kits together");
    }
    let mut names = std::collections::BTreeSet::new();
    for kit in kits {
        kit.validate()?;
        if !names.insert(&kit.faction) {
            return invalid("Each faction can be reviewed once per edit");
        }
    }
    Ok(())
}
#[derive(Clone)]
struct HubControl {
    name: String,
    control_tag_path: String,
    position: [f32; 3],
    rotation_radians: [f32; 3],
    readiness: bool,
}
impl From<&NativeFactionKit> for HubControl {
    fn from(kit: &NativeFactionKit) -> Self {
        Self {
            name: kit.name(),
            control_tag_path: kit.control_tag_path.clone(),
            position: kit.position,
            rotation_radians: kit.rotation_radians,
            readiness: false,
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NativeFactionService {
    pub faction: String,
    pub service: String,
    pub control_tag_path: String,
    pub position: [f32; 3],
    pub rotation_radians: [f32; 3],
}
impl NativeFactionService {
    fn name(&self) -> String {
        match (self.faction.as_str(), self.service.as_str()) {
            ("unsc", "fieldPickup") => FIELD_PICKUP_CONTROLS[0].into(),
            ("covenant", "fieldPickup") => FIELD_PICKUP_CONTROLS[1].into(),
            ("unsc", "groundCall") => GROUND_CALL_CONTROLS[0].into(),
            ("covenant", "groundCall") => GROUND_CALL_CONTROLS[1].into(),
            _ => format!("extraction_{}_{}", self.faction, self.service),
        }
    }
    pub(super) fn validate(&self) -> Result<()> {
        if !["unsc", "covenant"].contains(&self.faction.as_str())
            || !(FACTION_SERVICES.contains(&self.service.as_str()) || matches!(self.service.as_str(), "fieldPickup" | "groundCall"))
        {
            return invalid("Choose UNSC or Covenant deployment, loadout, debrief, aircraft pickup or ground evacuation");
        }
        validate_hub_pose(&self.control_tag_path, self.position, self.rotation_radians)
    }
}
const FACTION_SERVICES: [&str; 3] = ["deploy", "loadout", "debrief"];
const FIELD_PICKUP_CONTROLS: [&str; 2] = ["extraction_pelican_activate", "extraction_spirit_activate"];
const FIELD_PICKUP_ZONES: [&str; 2] = ["extraction_pelican_zone", "extraction_spirit_zone"];
pub(crate) const GROUND_CALL_CONTROLS: [&str; 2] = ["extraction_unsc_ground_call", "extraction_cov_ground_call"];
pub(crate) const GROUND_CALL_ZONES: [&str; 2] = ["extraction_unsc_ground_zone", "extraction_cov_ground_zone"];
const RETURN_PADS: [&str; 2] = ["pelican_return", "spirit_return"];
pub fn faction_service_owner(name: &str) -> Option<usize> {
    let name = name.strip_prefix("extraction_")?;
    let (faction, service) = name.split_once('_')?;
    if !FACTION_SERVICES.contains(&service) { return None; }
    ["unsc", "covenant"].iter().position(|value| *value == faction)
}

fn faction_field_binding(name: &str) -> Option<(usize, &'static [&'static str; 2])> {
    [(&FIELD_PICKUP_CONTROLS, &FIELD_PICKUP_ZONES), (&GROUND_CALL_CONTROLS, &GROUND_CALL_ZONES)]
        .into_iter().find_map(|(controls, zones)| controls.iter().position(|control| *control == name)
            .map(|faction| (faction, zones)))
}

fn regional_service_owner(name: &str) -> Option<usize> {
    faction_service_owner(name).or_else(|| faction_field_binding(name).map(|(faction, _)| faction))
}

pub fn needs_faction_control_readback(name: &str, regional_mcc: bool) -> bool {
    faction_service_owner(name).is_some() || (regional_mcc && faction_field_binding(name).is_some())
}

impl HubControl {
    fn group_name(&self, suffix: &str) -> String {
        let suffix = match (regional_service_owner(&self.name), suffix) {
            (Some(_), "power") => "pwr",
            (Some(_), "position") => "pos",
            _ => suffix,
        };
        format!("{}_{suffix}", self.name)
    }
}

fn control_layout(
    fields: &str,
    kits: &[HubControl],
    added_profiles: usize,
) -> Result<(usize, usize, usize, usize, Vec<String>)> {
    let names = named(fields, "object_names")?;
    let controls = array_listing(fields, "controls")?;
    let palette = named(fields, "control_palette")?;
    let group = groups(fields)?;
    let profiles = named(fields, "player_starting_profile")?;
    if names.len() + kits.len() > 512
        || controls.count + kits.len() > 100
        || palette.len() > 100
        || group.len()
            + kits
                .iter()
                .map(|kit| 2 + usize::from(kit.readiness))
                .sum::<usize>()
            > 128
        || profiles.len() + added_profiles > 256
    {
        return invalid("Native hub append exceeds the reviewed classic scenario capacity");
    }
    for kit in kits {
        let name = kit.name.clone();
        if names
            .iter()
            .chain(&profiles)
            .any(|old| old.eq_ignore_ascii_case(&name))
            || group.iter().any(|(old, _, _)| {
                old.eq_ignore_ascii_case(&kit.group_name("power"))
                    || old.eq_ignore_ascii_case(&kit.group_name("position"))
                    || kit.readiness && old.eq_ignore_ascii_case(&kit.group_name("ready"))
            })
        {
            return invalid("A faction control/profile/group name already exists; preserve it and edit its source instead of appending duplicates");
        }
    }
    let mut palette = palette;
    for kit in kits {
        let reference = format!("{}.device_control", kit.control_tag_path.replace('\\', "/"));
        if !palette
            .iter()
            .any(|p| p.replace('\\', "/").eq_ignore_ascii_case(&reference))
        {
            palette.push(reference);
        }
    }
    if palette.len() > 100 {
        return invalid("Native control palette has no remaining capacity");
    }
    for array in ["controls", "machines"] {
        for row in array_items(&array_listing(fields, array)?, array)? {
            let root = direct_struct_fields(&row)?;
            for key in ["power_group", "position_group"] {
                let index = native_index(&root, key)?;
                if index >= 0 && index as usize >= group.len() {
                    return invalid("Resolve dangling original device-group references before appending hub groups");
                }
            }
        }
    }
    let volumes = scenario_volume_choices(fields)?;
    let regional = if added_profiles > 0 || kits.iter().any(|kit|
        regional_service_owner(&kit.name).is_some() || kit.name.starts_with("extraction_squad_")) {
        regional_faction_hubs(&volumes)?
    } else { None };
    for kit in kits {
        validate_terminal_point(&volumes, regional, &kit.name, kit.position)?;
    }
    Ok((
        names.len(),
        controls.count,
        group.len(),
        profiles.len(),
        palette,
    ))
}
fn layout(
    fields: &str,
    kits: &[NativeFactionKit],
) -> Result<(usize, usize, usize, usize, Vec<String>)> {
    validate_batch(kits)?;
    control_layout(
        fields,
        &kits.iter().map(HubControl::from).collect::<Vec<_>>(),
        kits.len(),
    )
}
fn append_hub_controls(
    tags: &Path,
    tag: &str,
    before: &str,
    controls: &[HubControl],
    added_profiles: usize,
) -> Result<Vec<String>> {
    let (name, control, mut group, _, palette) = control_layout(before, controls, added_profiles)?;
    let old_palette = array_listing(before, "control_palette")?.count;
    let mut args = vec![
        "-t".into(),
        tags.to_string_lossy().into_owned(),
        "-n".into(),
    ];
    let insert = |args: &mut Vec<String>, array: &str| {
        args.extend(["-I".into(), array.into(), "1".into(), "end".into()])
    };
    let set =
        |args: &mut Vec<String>, key: String, value: String| args.extend(["-S".into(), key, value]);
    for (index, path) in palette.iter().enumerate().skip(old_palette) {
        insert(&mut args, "control_palette");
        set(
            &mut args,
            format!("control_palette[{index}].name"),
            path.clone(),
        );
    }
    for (index, entry) in controls.iter().enumerate() {
        insert(&mut args, "object_names");
        set(
            &mut args,
            format!("object_names[{}].name", name + index),
            entry.name.clone(),
        );
        for (offset, suffix, value) in [(0, "power", "1"), (1, "position", "0"), (2, "ready", "0")]
        {
            if offset == 2 && !entry.readiness {
                continue;
            }
            let key = group + offset;
            insert(&mut args, "device_groups");
            for (field, value) in [
                ("name", entry.group_name(suffix)),
                ("initial_value", value.into()),
                ("flags.can_change_only_once", "0".into()),
            ] {
                set(&mut args, format!("device_groups[{key}].{field}"), value);
            }
        }
        insert(&mut args, "controls");
        let key = format!("controls[{}]", control + index);
        let reference = format!(
            "{}.device_control",
            entry.control_tag_path.replace('\\', "/")
        );
        let palette_index = palette
            .iter()
            .position(|p| p.replace('\\', "/").eq_ignore_ascii_case(&reference))
            .unwrap();
        for (field, value) in [
            ("type", palette_index.to_string()),
            ("name", (name + index).to_string()),
            ("position", entry.position.map(|n| n.to_string()).join(",")),
            (
                "rotation",
                entry.rotation_radians.map(|n| n.to_string()).join(","),
            ),
            ("power_group", group.to_string()),
            ("position_group", (group + 1).to_string()),
            ("device_flags.initially_off", "0".into()),
        ] {
            set(&mut args, format!("{key}.{field}"), value);
        }
        group += 2 + usize::from(entry.readiness);
    }
    args.push(tag.into());
    Ok(args)
}
pub fn arguments(
    tags: &Path,
    tag: &str,
    before: &str,
    kits: &[NativeFactionKit],
) -> Result<Vec<String>> {
    validate_batch(kits)?;
    let mut args = append_hub_controls(
        tags,
        tag,
        before,
        &kits.iter().map(HubControl::from).collect::<Vec<_>>(),
        kits.len(),
    )?;
    args.pop();
    let profile = array_listing(before, "player_starting_profile")?.count;
    for (index, kit) in kits.iter().enumerate() {
        args.extend(crate::firefight::native_equipment_profile_arguments(
            &kit.profile,
            profile + index,
            &kit.name(),
        )?);
    }
    args.push(tag.into());
    Ok(args)
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NativeFactionBody {
    pub faction: String,
    pub biped_tag_path: String,
    pub permutation: i16,
    #[serde(default, skip_serializing_if = "command_append_is_false")]
    pub include_first_person_arms: bool,
    #[serde(default, skip_serializing_if = "command_append_is_false")]
    pub use_player_physics: bool,
}

impl NativeFactionBody {
    fn name(&self) -> String { format!("extraction_{}_body", self.faction) }

    pub fn arms_path(&self) -> String { arms_path(&self.biped_tag_path) }

    /// Native player acceleration must be enabled on a separate faction copy.
    pub fn playable_copy(&self) -> Result<Self> {
        let mut body = self.clone();
        if self.use_player_physics {
            if is_player_copy(&self.biped_tag_path) {
                return invalid("Choose the original biped to prepare another playable copy");
            }
            body.biped_tag_path = format!("{}_gs_player_{}", self.biped_tag_path.replace('\\', "/"), self.faction);
            body.use_player_physics = false;
            body.validate()?;
        }
        Ok(body)
    }

    pub fn validate(&self) -> Result<()> {
        if !["unsc", "covenant"].contains(&self.faction.as_str()) || self.permutation < -1
            || self.biped_tag_path.to_ascii_lowercase().ends_with(".biped")
        {
            return invalid("Choose a faction, native biped tag without its extension and a valid permutation");
        }
        if self.include_first_person_arms {
            validate_hub_pose(&self.arms_path(), [0.; 3], [0.; 3])?;
        }
        validate_hub_pose(&self.biped_tag_path, [0.; 3], [0.; 3])
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NativeFactionBodyBinding {
    pub biped_tag_path: String,
    pub permutation: i16,
    pub index: u16,
    pub name_index: u16,
    pub position: [f32; 3],
    #[serde(default, skip_serializing_if = "command_append_is_false")]
    pub first_person_arms: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NativeFactionSnapshot {
    pub kit: NativeFactionKit,
    pub control_index: u16,
    pub name_index: u16,
    pub profile_index: usize,
    pub power_group: i16,
    pub position_group: i16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body: Option<NativeFactionBodyBinding>,
}

pub(crate) fn arms_path(biped: &str) -> String {
    format!("{}_fp", biped.replace(char::from(92), "/"))
}

fn arms_palette_index(fields: &str, biped: &str) -> Result<(usize, bool)> {
    let palette = array_listing(fields, "scenery_palette")?;
    let path = arms_path(biped);
    let mut index = None;
    for (i, item) in array_items(&palette, "scenery_palette")?.iter().enumerate() {
        let tag = native_dependency_path(&direct_struct_fields(item)?, "name", "scenery")?;
        if tag.as_deref().is_some_and(|tag| tag.eq_ignore_ascii_case(&path)) && index.replace(i).is_some() {
            return invalid("The faction arms scenery carrier appears twice in the native palette");
        }
    }
    Ok((index.unwrap_or(palette.count), index.is_some()))
}

pub fn verify_arms_source(
    body: &NativeFactionBody, profile: &crate::firefight::NativePlayerProfile,
    mut read: impl FnMut(&str) -> Result<String>,
) -> Result<Vec<String>> {
    let path = body.arms_path();
    let carrier = format!("{path}.scenery");
    let model = format!("{path}.gbxmodel");
    let scenery = read(&carrier)?;
    if native_dependency_path(&scenery, "model", "gbxmodel")?.as_deref() != Some(&path) {
        return invalid(format!("{carrier} must point to {model}"));
    }
    let nodes = |fields: &str| -> Result<std::collections::BTreeSet<String>> {
        let list = array_listing(fields, "nodes")?;
        if !(1..=64).contains(&list.count) { return invalid("First-person arms and weapon graphs need 1–64 named nodes"); }
        let values = array_items(&list, "nodes")?.iter()
            .map(|item| native_name(&direct_struct_fields(item)?)).collect::<Result<std::collections::BTreeSet<_>>>()?;
        if values.len() != list.count || values.contains("") { return invalid("First-person model or animation graph has missing or duplicate nodes"); }
        Ok(values)
    };
    let model_nodes = nodes(&read(&model)?)?;
    let mut weapons = Vec::new();
    for path in std::iter::once(&profile.primary_weapon).chain(profile.secondary_weapon.iter()) {
        let weapon = format!("{path}.weapon");
        let fields = read(&weapon)?;
        let graph = native_dependency_path(&fields, "first_person_animations", "model_animations")?
            .ok_or_else(|| crate::SparkError::Invalid(format!("{weapon} has no first-person animation graph")))?;
        let graph_nodes = nodes(&read(&format!("{graph}.model_animations"))?)?;
        if let Some(node) = model_nodes.difference(&graph_nodes).next() {
            return invalid(format!("{weapon} cannot animate the selected arms. The graph has no node {node}"));
        }
        weapons.push(weapon);
    }
    Ok(weapons)
}

fn existing_body(fields: &str, names: &[String], faction: &str) -> Result<Option<NativeFactionBodyBinding>> {
    let name = format!("extraction_{faction}_body");
    let matching = names.iter().enumerate().filter(|(_, row)| row.eq_ignore_ascii_case(&name)).collect::<Vec<_>>();
    if matching.is_empty() { return Ok(None); }
    if matching.len() != 1 || matching[0].1 != &name { return invalid("Faction body name is ambiguous or incorrectly cased"); }
    let name_index = matching[0].0;
    let placement_block = array_listing(fields, "bipeds")?;
    let placements = array_items(&placement_block, "bipeds")?;
    let rows = placements.iter().map(|row| direct_struct_fields(row)).collect::<Result<Vec<_>>>()?;
    let mut found = None;
    for (index, row) in rows.iter().enumerate() {
        if native_index(row, "name")? != name_index as i16 { continue; }
        let (_, flags) = native_children(row, "not_placed", "bitmask", 5)?;
        if found.is_some() || !flags.iter().any(|(_, flag)| flag.split_whitespace().eq(["automatically", "(1)", "bitfield"])) {
            return invalid("Faction body needs exactly one nonautomatic native biped placement");
        }
        let palette_index = usize::try_from(native_index(row, "type")?).map_err(|_| crate::SparkError::Invalid("Faction biped placement has no palette entry".into()))?;
        let palette_block = array_listing(fields, "biped_palette")?;
        let palette = array_items(&palette_block, "biped_palette")?;
        let entry = palette.get(palette_index).ok_or_else(|| crate::SparkError::Invalid("Faction biped palette index is missing".into()))?;
        let biped_tag_path = native_dependency_path(&direct_struct_fields(entry)?, "name", "biped")?
            .ok_or_else(|| crate::SparkError::Invalid("Faction biped palette reference is null".into()))?;
        let permutation = native_index(row, "desired_permutation")?;
        let (_, first_person_arms) = arms_palette_index(fields, &biped_tag_path)?;
        let request = NativeFactionBody { faction: faction.into(), biped_tag_path, permutation, include_first_person_arms: first_person_arms, use_player_physics: false };
        request.validate()?;
        let (position, _) = native_vector(row, "position")?;
        validate_hub_pose(&request.biped_tag_path, position, [0.; 3])?;
        found = Some(NativeFactionBodyBinding { biped_tag_path: request.biped_tag_path, permutation: request.permutation,
            index: index as u16, name_index: name_index as u16, position, first_person_arms });
    }
    found.map(Some).ok_or_else(|| crate::SparkError::Invalid("Faction body name does not bind to a native biped".into()))
}

fn is_player_copy(path: &str) -> bool {
    path.ends_with("_gs_player_unsc") || path.ends_with("_gs_player_covenant")
}

struct BodyLayout {
    snapshots: Vec<NativeFactionSnapshot>,
    binding: NativeFactionBodyBinding,
    palette: usize,
    append_palette: bool,
    arms_palette: Option<usize>,
}

fn body_layout(fields: &str, body: &NativeFactionBody, replace_existing: bool) -> Result<BodyLayout> {
    body.validate()?;
    let body = body.playable_copy()?;
    let snapshots = snapshots(fields)?;
    let kit = snapshots.iter().find(|row| row.kit.faction == body.faction)
        .ok_or_else(|| crate::SparkError::Invalid("Author the matching faction terminal and equipment profile first".into()))?;
    if kit.body.is_some() != replace_existing {
        return invalid(if replace_existing {
            "There is no faction body to rebind. Refresh the source review"
        } else {
            "This faction already has a named player body. Preview a rebind explicitly"
        });
    }

    let palette = named(fields, "biped_palette")?;
    let requested_path = body.biped_tag_path.replace('\\', "/");
    let reference = format!("{requested_path}.biped");
    let matches = palette.iter().enumerate().filter_map(|(index, entry)| {
        let path = entry.replace('\\', "/");
        path.eq_ignore_ascii_case(&reference).then_some((index, path))
    }).collect::<Vec<_>>();
    // Native CE scenario limits: 128 biped placements and 100 palette entries.
    if palette.len() + usize::from(matches.is_empty()) > 100 || matches.len() > 1 {
        return invalid("Faction biped exceeds native palette capacity or the reference is ambiguous");
    }
    let (palette_index, path) = match matches.first() {
        Some((index, path)) => (*index, path.strip_suffix(".biped").ok_or_else(|| {
            crate::SparkError::Invalid("Faction biped palette tag class is invalid".into())
        })?.to_owned()),
        None => (palette.len(), requested_path),
    };

    let (arms_index, arms_present) = arms_palette_index(fields, &path)?;
    let append_arms = body.include_first_person_arms && !arms_present;
    if append_arms && arms_index >= 100 {
        return invalid("Faction arms exceed the native scenery palette capacity");
    }
    let first_person_arms = arms_present || append_arms;
    let binding = if let Some(original) = &kit.body {
        if original.biped_tag_path.eq_ignore_ascii_case(&path) && original.permutation == body.permutation && !append_arms {
            return invalid("The faction body already uses this biped, permutation and arms binding");
        }
        NativeFactionBodyBinding { biped_tag_path: path, permutation: body.permutation, first_person_arms, ..original.clone() }
    } else {
        let names = array_listing(fields, "object_names")?.count;
        let bipeds = array_listing(fields, "bipeds")?.count;
        if names >= 512 || bipeds >= 128 {
            return invalid("Faction biped append exceeds native name or placement capacity");
        }
        NativeFactionBodyBinding {
            biped_tag_path: path,
            permutation: body.permutation,
            index: bipeds as u16,
            name_index: names as u16,
            position: kit.kit.position,
            first_person_arms,
        }
    };
    Ok(BodyLayout { snapshots, binding, palette: palette_index, append_palette: matches.is_empty(), arms_palette: append_arms.then_some(arms_index) })
}

pub fn body_arguments(tags: &Path, tag: &str, before: &str, body: &NativeFactionBody, replace_existing: bool) -> Result<Vec<String>> {
    let layout = body_layout(before, body, replace_existing)?;
    let binding = layout.binding;
    let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
    if !replace_existing {
        // Initial binding needs the guarded native name table unlock.
        args.push("-n".into());
        for array in ["object_names", "bipeds"] {
            args.extend(["-I".into(), array.into(), "1".into(), "end".into()]);
        }
    }
    if layout.append_palette {
        args.extend(["-I".into(), "biped_palette".into(), "1".into(), "end".into()]);
    }
    if layout.arms_palette.is_some() {
        args.extend(["-I".into(), "scenery_palette".into(), "1".into(), "end".into()]);
    }
    let mut set = |key: String, value: String| args.extend(["-S".into(), key, value]);
    if let Some(index) = layout.arms_palette {
        set(format!("scenery_palette[{index}].name"), format!("{}.scenery", arms_path(&binding.biped_tag_path)));
    }
    if layout.append_palette {
        set(format!("biped_palette[{}].name", layout.palette), format!("{}.biped", binding.biped_tag_path));
    }
    let row = format!("bipeds[{}]", binding.index);
    set(format!("{row}.type"), layout.palette.to_string());
    set(format!("{row}.desired_permutation"), binding.permutation.to_string());
    if !replace_existing {
        set(format!("object_names[{}].name", binding.name_index), body.name());
        set(format!("{row}.name"), binding.name_index.to_string());
        set(format!("{row}.not_placed.automatically"), "1".into());
        set(format!("{row}.position"), binding.position.map(|n| n.to_string()).join(","));
    }
    args.push(tag.into());
    Ok(args)
}

// Compare every exposed source cell except the two admitted scalar fields on
// this one existing biped. The compiled snapshot separately checks their values.
fn without_body_binding(fields: &str, index: usize) -> Result<String> {
    let array = array_listing(fields, "bipeds")?;
    let rows = array_items(&array, "bipeds")?;
    let target = rows.get(index)
        .ok_or_else(|| crate::SparkError::Invalid("Reviewed faction biped placement is missing".into()))?;
    let start = array.start + 1 + rows[..index].iter().map(|row| row.len()).sum::<usize>();
    let mut lines: Vec<_> = fields.lines().collect();
    for (prefix, masked) in [
        ("        type (", "        type (reviewed)"),
        ("        desired_permutation (", "        desired_permutation (reviewed)"),
    ] {
        let offsets: Vec<_> = target.iter().enumerate().filter_map(|(offset, line)| {
            line.starts_with(prefix).then_some(offset)
        }).collect();
        if offsets.len() != 1 {
            return invalid("Native faction biped binding field is missing or ambiguous");
        }
        lines[start + offsets[0]] = masked;
    }
    Ok(lines.join("\n"))
}

pub fn review_body(before: &str, after: &str, body: &NativeFactionBody, replace_existing: bool) -> Result<Vec<FieldDifference>> {
    let layout = body_layout(before, body, replace_existing)?;
    let palette_change = ("biped_palette", usize::from(layout.append_palette));
    let arms_change = ("scenery_palette", usize::from(layout.arms_palette.is_some()));
    let mut expected = layout.snapshots;
    let binding = layout.binding;
    let index = usize::from(binding.index);
    if replace_existing {
        transport::preserved_arrays(&without_body_binding(before, index)?, &without_body_binding(after, index)?, &[palette_change, arms_change])?;
    } else {
        transport::preserved_arrays(before, after, &[("object_names", 1), ("bipeds", 1), palette_change, arms_change])?;
    }
    let kit = expected.iter_mut().find(|row| row.kit.faction == body.faction).unwrap();
    let previous = kit.body.replace(binding.clone());
    if expected != snapshots(after)? {
        return invalid("Native body and matching profiles differ from the reviewed binding");
    }
    let describe = |binding: &NativeFactionBodyBinding| format!(
        "{} uses {} · permutation {} · biped index {} · dormant{}",
        body.name(), binding.biped_tag_path, binding.permutation, binding.index,
        if binding.first_person_arms { " · includes first-person arms" } else { "" },
    );
    Ok(vec![FieldDifference {
        before: previous.as_ref().map_or_else(|| format!("No {}", body.name()), describe),
        after: describe(&binding),
    }])
}
pub(super) fn read_profile_fields(root: &str) -> Result<crate::firefight::NativePlayerProfile> {
    let count = |key: &str| -> Result<u16> {
        let value = number(root, key)?;
        if value.fract() != 0. || !(0.0..=32767.).contains(&value) {
            return invalid("Starting ammunition or grenades exceed native limits");
        }
        Ok(value as u16)
    };
    let profile = crate::firefight::NativePlayerProfile {
        primary_weapon: native_dependency_path(root, "primary_weapon", "weapon")?
            .ok_or_else(|| crate::SparkError::Invalid("Choose a primary weapon for the starting loadout".into()))?,
        secondary_weapon: native_dependency_path(root, "secondary_weapon", "weapon")?,
        primary_loaded: count("primary_rounds_loaded")?,
        primary_reserved: count("primary_rounds_reserved")?,
        secondary_loaded: count("secondary_rounds_loaded")?,
        secondary_reserved: count("secondary_rounds_reserved")?,
        health: number(root, "starting_health_modifier")? as f32,
        shields: number(root, "starting_shield_modifier")? as f32,
        fragmentation_grenades: u8::try_from(count("starting_fragmentation_grenade_count")?)
            .map_err(|_| crate::SparkError::Invalid("Invalid native grenade count".into()))?,
        plasma_grenades: u8::try_from(count("starting_plasma_grenade_count")?)
            .map_err(|_| crate::SparkError::Invalid("Invalid native grenade count".into()))?,
    };
    Ok(profile)
}
fn profile_from_fields(root: &str) -> Result<crate::firefight::NativePlayerProfile> {
    let profile = read_profile_fields(root)?;
    crate::firefight::native_equipment_profile_arguments(&profile, 0, "extraction_unsc")?;
    Ok(profile)
}
pub fn snapshots(fields: &str) -> Result<Vec<NativeFactionSnapshot>> {
    let names = named(fields, "object_names")?;
    let profiles = array_listing(fields, "player_starting_profile")?;
    let profile_items = array_items(&profiles, "player_starting_profile")?;
    let profile_names = profile_names(&profile_items)?;
    let devices = scenario_device_choices(fields)?;
    let bindings = device_group_bindings(fields)?;
    let control_items = array_listing(fields, "controls")?;
    let control_items = array_items(&control_items, "controls")?;
    let groups = groups(fields)?;
    let mut result = vec![];
    for faction in ["unsc", "covenant"] {
        let name = format!("extraction_{faction}");
        let named = names
            .iter()
            .enumerate()
            .filter(|(_, n)| n.eq_ignore_ascii_case(&name))
            .collect::<Vec<_>>();
        let profiles = profile_names
            .iter()
            .enumerate()
            .filter(|(_, n)| n.eq_ignore_ascii_case(&name))
            .collect::<Vec<_>>();
        let body = existing_body(fields, &names, faction)?;
        if named.is_empty() && profiles.is_empty() && body.is_none() {
            continue;
        }
        if named.len() != 1 || profiles.len() != 1 || *named[0].1 != name || *profiles[0].1 != name
        {
            return invalid("Faction control and equipment profile must be uniquely paired");
        }
        let rows = devices
            .iter()
            .filter(|d| d.class == "ctrl" && d.name == name)
            .collect::<Vec<_>>();
        if rows.len() != 1 {
            return invalid("Faction name must bind one native control");
        }
        let row = rows[0];
        let root =
            direct_struct_fields(control_items.get(row.index as usize).ok_or_else(|| {
                crate::SparkError::Invalid("Faction control index is missing".into())
            })?)?;
        let power = native_index(&root, "power_group")?;
        let position = native_index(&root, "position_group")?;
        for (index, value) in [(power, 1.), (position, 0.)] {
            let group = usize::try_from(index)
                .ok()
                .and_then(|i| groups.get(i))
                .ok_or_else(|| {
                    crate::SparkError::Invalid("Faction control groups are missing".into())
                })?;
            if group.1 != value || group.2 {
                return invalid("Faction groups must start powered/inactive and remain repeatable");
            }
        }
        if bindings.iter().any(|(class, index, groups)| {
            !(*class == "ctrl" && *index == row.index)
                && groups
                    .iter()
                    .any(|index| *index == power || *index == position)
        }) {
            return invalid("Faction groups must not be shared by another device");
        }
        let flat = root.lines().map(str::trim).collect::<Vec<_>>().join("\n");
        if number(&flat, "initially_off")? != 0. || power == position {
            return invalid(
                "Faction terminals need independent live power and inactive position groups",
            );
        }
        let kit = NativeFactionKit {
            faction: faction.into(),
            control_tag_path: row.tag_path.clone(),
            position: row.position,
            rotation_radians: row.rotation_radians,
            profile: profile_from_fields(&direct_struct_fields(profile_items[profiles[0].0])?)?,
        };
        kit.validate()?;
        result.push(NativeFactionSnapshot {
            kit,
            control_index: row.index,
            name_index: row.name_index as u16,
            profile_index: profiles[0].0,
            power_group: power,
            position_group: position,
            body,
        });
    }
    Ok(result)
}
struct ProfileReplacement {
    index: usize,
    faction_name: String,
    fields: Vec<(&'static str, String, String)>,
}

fn replace_profiles(before: &str, kits: &[NativeFactionKit]) -> Result<(Vec<NativeFactionSnapshot>, Vec<ProfileReplacement>)> {
    validate_batch(kits)?;
    let mut expected = snapshots(before)?;
    let mut replacements = Vec::new();
    for kit in kits {
        let row = expected.iter_mut().find(|row| row.kit.faction == kit.faction)
            .ok_or_else(|| crate::SparkError::Invalid(format!("{} has no existing native profile", kit.name())))?;
        if kit.control_tag_path != row.kit.control_tag_path || kit.position != row.kit.position
            || kit.rotation_radians != row.kit.rotation_radians || row.profile_index >= 256 {
            return invalid("The faction terminal binding differs from source. Refresh the kit before reviewing its equipment.");
        }
        let mut profile = kit.profile.clone();
        profile.primary_weapon = profile.primary_weapon.replace('\\', "/");
        profile.secondary_weapon = profile.secondary_weapon.map(|path| path.replace('\\', "/"));
        let fields = crate::firefight::native_equipment_profile_changes(&row.kit.profile, &profile)?;
        if fields.is_empty() {
            return invalid(format!("{} equipment already matches its source profile", kit.name()));
        }
        row.kit.profile = profile;
        replacements.push(ProfileReplacement { index: row.profile_index, faction_name: kit.name(), fields });
    }
    Ok((expected, replacements))
}

pub(super) fn replace_profile_arguments(tags: &Path, tag: &str, before: &str, kits: &[NativeFactionKit]) -> Result<Vec<String>> {
    let (_, replacements) = replace_profiles(before, kits)?;
    let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
    for replacement in replacements {
        for (key, _, value) in replacement.fields {
            args.extend(["-S".into(), format!("player_starting_profile[{}].{key}", replacement.index), value]);
        }
    }
    args.push(tag.into());
    Ok(args)
}

fn mask_profile_changes(fields: &str, replacements: &[ProfileReplacement]) -> Result<String> {
    let table = array_listing(fields, "player_starting_profile")?;
    let rows = array_items(&table, "player_starting_profile")?;
    let mut lines: Vec<_> = fields.lines().collect();
    for replacement in replacements {
        let index = replacement.index;
        let row = rows.get(index)
            .ok_or_else(|| crate::SparkError::Invalid("Reviewed equipment profile is missing".into()))?;
        let start = table.start + 1 + rows[..index].iter().map(|row| row.len()).sum::<usize>();
        for &(key, _, _) in &replacement.fields {
            let mut offsets = row.iter().enumerate().filter_map(|(offset, line)| {
                let field = line.strip_prefix("        ")?;
                field.strip_prefix(key).filter(|tail| tail.starts_with(' ')).map(|_| offset)
            });
            let offset = offsets.next()
                .ok_or_else(|| crate::SparkError::Invalid(format!("Missing native equipment field {key}")))?;
            if offsets.next().is_some() {
                return invalid(format!("Ambiguous native equipment field {key}"));
            }
            lines[start + offset] = key;
        }
    }
    Ok(lines.join("\n"))
}

pub(super) fn review_profile_replacements(before: &str, after: &str, kits: &[NativeFactionKit]) -> Result<Vec<FieldDifference>> {
    let (expected, replacements) = replace_profiles(before, kits)?;
    if mask_profile_changes(before, &replacements)? != mask_profile_changes(after, &replacements)?
        || snapshots(after)? != expected {
        return invalid("Native faction equipment or unrelated scenario fields differ from the reviewed edit");
    }
    Ok(replacements.iter().flat_map(|replacement| {
        replacement.fields.iter().map(move |(key, before, after)| {
            let label = format!("{} · profile {} · {key}", replacement.faction_name, replacement.index);
            FieldDifference { before: format!("{label} = {before}"), after: format!("{label} = {after}") }
        })
    }).collect())
}


fn service_control(fields: &str, service: &NativeFactionService) -> Result<HubControl> {
    service.validate()?;
    let volumes = scenario_volume_choices(fields)?;
    if regional_faction_hubs(&volumes)?.is_none() {
        return invalid("Faction services require the paired MegaWorld hubs");
    }
    let kits = snapshots(fields)?;
    if kits.len() != 2 || kits.iter().any(|kit| kit.body.is_none()) {
        return invalid("Bind both native faction terminals, kits and player bodies before adding services");
    }
    Ok(HubControl {
        name: service.name(),
        control_tag_path: service.control_tag_path.clone(),
        position: service.position,
        rotation_radians: service.rotation_radians,
        readiness: false,
    })
}

pub fn service_arguments(tags: &Path, tag: &str, before: &str, service: &NativeFactionService) -> Result<Vec<String>> {
    append_hub_controls(tags, tag, before, &[service_control(before, service)?], 0)
}

pub fn review_service(before: &str, after: &str, service: &NativeFactionService) -> Result<Vec<FieldDifference>> {
    let entry = service_control(before, service)?;
    let (name, control, group, _, palette) = control_layout(before, std::slice::from_ref(&entry), 0)?;
    transport::preserved_arrays(before, after, &[
        ("object_names", 1), ("controls", 1), ("device_groups", 2),
        ("control_palette", palette.len() - array_listing(before, "control_palette")?.count),
    ])?;
    let rows = scenario_device_choices(after)?;
    let mut matches = rows.iter().filter(|row| row.name.eq_ignore_ascii_case(&entry.name));
    let row = matches.next().ok_or_else(|| crate::SparkError::Invalid("Native faction service is missing".into()))?;
    let actual_groups = groups(after)?;
    let expected_groups = [(entry.group_name("power"), 1., false), (entry.group_name("position"), 0., false)];
    if matches.next().is_some() || row.name != entry.name || row.class != "ctrl"
        || row.name_index as usize != name || row.index as usize != control
        || row.power_group != Some(group as i16) || row.position_group != Some((group + 1) as i16)
        || row.initially_off != Some(false) || row.interaction_disabled != Some(false)
        || actual_groups.get(group..group + 2) != Some(expected_groups.as_slice())
        || !row.tag_path.replace('\\', "/").eq_ignore_ascii_case(&entry.control_tag_path.replace('\\', "/"))
        || !positions_close(row.position, entry.position)
        || row.rotation_radians.iter().zip(entry.rotation_radians).any(|(a,b)| !facings_close(*a,b))
    {
        return invalid("The appended native service differs from the reviewed control, pose or isolated groups");
    }
    Ok(vec![FieldDifference {
        before: format!("No {} control", entry.name),
        after: format!("Append {} at {:?}, powered with separate repeatable groups", entry.name, entry.position),
    }])
}

pub fn reviewed(
    before: &str,
    after: &str,
    kits: &[NativeFactionKit],
) -> Result<Vec<FieldDifference>> {
    let (name, control, group, profile, palette) = layout(before, kits)?;
    transport::preserved_arrays(
        before,
        after,
        &[
            ("object_names", kits.len()),
            ("controls", kits.len()),
            ("device_groups", kits.len() * 2),
            ("player_starting_profile", kits.len()),
            (
                "control_palette",
                palette.len() - array_listing(before, "control_palette")?.count,
            ),
        ],
    )?;
    let actual = snapshots(after)?;
    let mut differences = vec![];
    for (index, kit) in kits.iter().enumerate() {
        let row = actual
            .iter()
            .find(|row| row.kit.faction == kit.faction)
            .ok_or_else(|| crate::SparkError::Invalid("Appended faction kit is missing".into()))?;
        if row.control_index as usize != control + index
            || row.name_index as usize != name + index
            || row.profile_index != profile + index
            || row.power_group as usize != group + index * 2
            || row.position_group as usize != group + index * 2 + 1
            || row.kit.control_tag_path.replace('\\', "/")
                != kit.control_tag_path.replace('\\', "/")
            || !positions_close(row.kit.position, kit.position)
            || row
                .kit
                .rotation_radians
                .iter()
                .zip(kit.rotation_radians)
                .any(|(a, b)| !facings_close(*a, b))
            || row.kit.profile != kit.profile
            || row.body.is_some()
        {
            return invalid(
                "Native faction output differs from the reviewed profile/control request",
            );
        }
        differences.push(FieldDifference{before:format!("No {} kit",kit.name()),after:format!("Append {} control/profile at {:?}; zero vitality modifiers; originals and indices retained",kit.name(),kit.position)});
    }
    Ok(differences)
}
pub fn verify_cache(
    expected: &[NativeFactionSnapshot],
    cache: &Path,
    map: &crate::maps::MapInspection,
) -> Result<()> {
    let edition = (map.header.version, map.header.scenario_type);
    if expected.len() > 2 || map.header.extended || !matches!(edition, (609, 0) | (13, 1)) {
        return invalid("Faction kits need standard CE609 solo or reviewed MCC13 multiplayer output");
    }
    let read = crate::maps::scenario_logic_readback(cache, map)?;
    let regional = regional_faction_hubs(&read.volumes)?;
    let ownership = if edition == (13, 1) {
        if regional.is_none() { return invalid("MCC13 faction kits require both native MegaWorld hubs"); }
        megaworld_hub_starts(cache, map)?
    } else {
        None
    };
    for row in expected {
        let actual = crate::maps::scenario_faction_body_readback(cache, map, &format!("{}_body", row.kit.name()))?;
        if actual != row.body { return invalid("Compiled native faction biped binding differs from source"); }
        if let Some(body) = &actual {
            if is_player_copy(&body.biped_tag_path)
                && !crate::maps::compiled_biped_uses_player_physics(cache, map, &body.biped_tag_path)?
            {
                return invalid("Compiled playable faction biped lost its uses player physics flag");
            }
        }
        row.kit.validate()?;
        crate::firefight::verify_native_equipment_profile(
            &row.kit.profile,
            &row.kit.name(),
            row.profile_index,
            map,
        )?;
        let name = read.names.get(row.name_index as usize).ok_or_else(|| {
            crate::SparkError::Invalid("Compiled faction name index is absent".into())
        })?;
        if name.name != row.kit.name()
            || name.object_type != 8
            || name.object_index != row.control_index as i16
        {
            return invalid("Compiled faction native name/type/index differs from reviewed source");
        }
        let devices = read
            .devices
            .iter()
            .filter(|d| {
                d.class == "ctrl"
                    && d.index == row.control_index as usize
                    && d.name_index == row.name_index as i16
            })
            .collect::<Vec<_>>();
        if devices.len() != 1
            || devices[0].tag_path.replace('\\', "/") != row.kit.control_tag_path.replace('\\', "/")
            || !positions_close(devices[0].position, row.kit.position)
            || devices[0]
                .rotation_radians
                .iter()
                .zip(row.kit.rotation_radians)
                .any(|(a, b)| !facings_close(*a, b))
            || devices[0].power_group != Some(row.power_group)
            || devices[0].position_group != Some(row.position_group)
        {
            return invalid("Compiled faction terminal pose/palette/groups differ from source");
        }
        if read.devices.iter().any(|other| {
            !(other.class == "ctrl" && other.index == row.control_index as usize)
                && [other.power_group, other.position_group]
                    .iter()
                    .flatten()
                    .any(|index| *index == row.power_group || *index == row.position_group)
        }) {
            return invalid(
                "Compiled faction control shares a power/position group with another device",
            );
        }
        for (index, value) in [(row.power_group, 1.), (row.position_group, 0.)] {
            let group = usize::try_from(index)
                .ok()
                .and_then(|i| read.groups.get(i))
                .ok_or_else(|| {
                    crate::SparkError::Invalid("Compiled faction device group is absent".into())
                })?;
            if group.initial_value != value || group.flags != 0 {
                return invalid("Compiled faction group startup/flags differ from reviewed source");
            }
        }
        validate_terminal_point(&read.volumes, regional, &row.kit.name(), row.kit.position)?;
        if let Some(ownership) = &ownership {
            let faction = faction_index(&row.kit.name())?;
            let bsp = ownership[faction].bsp_index;
            let mut points = vec![devices[0].position];
            if let Some(body) = &actual { points.push(body.position); }
            for location in crate::maps::bsp_point_locations(cache, map, &points, None)? {
                if location.bsps != [bsp] {
                    return invalid(format!("{} player body or terminal is outside its owning BSP {bsp}", row.kit.name()));
                }
            }
            if devices[0].interaction_disabled != Some(false) {
                return invalid("Compiled MegaWorld faction terminal must allow native interaction");
            }
        }
    }
    Ok(())
}

pub fn validate_control_source(fields: &str) -> Result<()> {
    let (_, rows) = native_children(fields, "triggers_when", "enum", 2)?;
    let tokens = rows
        .iter()
        .map(|(_, text)| text.split_whitespace().collect::<Vec<_>>())
        .collect::<Vec<_>>();
    if tokens
        != [
            vec!["touched_by_player", "(*)", "enum", "value"],
            vec!["destroyed", "enum", "value"],
        ]
    {
        return invalid("Hub selection requires an actual touched-by-player control tag; source was not changed");
    }
    Ok(())
}

pub const MEGAWORLD_HUBS: [&str; 2] = ["extraction_unsc_hub", "extraction_covenant_hub"];
pub const HQ_ARRIVALS: [&str; 2] = ["extraction_unsc_arrival", "extraction_cov_arrival"];

fn arrival_area<'a>(
    volumes: &'a [crate::maps::ScenarioLogicVolume],
    faction: usize,
    hub: &crate::maps::ScenarioLogicVolumeGeometry,
) -> Result<Option<&'a crate::maps::ScenarioLogicVolumeGeometry>> {
    let name = HQ_ARRIVALS[faction];
    let Some(row) = volumes.iter().find(|v| v.name.eq_ignore_ascii_case(name)) else {
        return Ok(None);
    };
    let area = unique_volume(volumes, name)?;
    if row.kind != 1 {
        return invalid(format!("Use an oriented trigger area for {name}"));
    }
    let [x,y,z] = area.forward;
    let [u,v,w] = area.up;
    let axes = [area.forward, [v*z-w*y, w*x-u*z, u*y-v*x], area.up];
    // Both boxes are convex. Checking all vertices also covers rotated staging areas.
    for mask in 0..8 {
        let mut corner = area.corner;
        for (i, axis) in axes.iter().enumerate() {
            if mask & (1 << i) != 0 {
                for j in 0..3 {
                    corner[j] += axis[j] * area.dimensions[i];
                }
            }
        }
        if !hub.contains(corner) {
            return invalid(format!("Move or resize {name} to fit inside {}", MEGAWORLD_HUBS[faction]));
        }
    }
    Ok(Some(area))
}
type FactionHubs<'a> = [&'a crate::maps::ScenarioLogicVolumeGeometry; 2];

fn faction_index(name: &str) -> Result<usize> {
    match name {
        "extraction_unsc" => Ok(0),
        "extraction_covenant" => Ok(1),
        _ => invalid("Choose the native UNSC or Covenant faction"),
    }
}

fn regional_faction_hubs(volumes: &[crate::maps::ScenarioLogicVolume]) -> Result<Option<FactionHubs<'_>>> {
    if !volumes.iter().any(|row| MEGAWORLD_HUBS.iter().any(|name| row.name.eq_ignore_ascii_case(name))) {
        return Ok(None);
    }
    let [unsc, covenant] = MEGAWORLD_HUBS;
    let hubs = [unique_volume(volumes, unsc)?, unique_volume(volumes, covenant)?];
    if hubs[0].intersects(hubs[1]) { return invalid("MegaWorld faction hubs overlap"); }
    Ok(Some(hubs))
}

/// Encounter positions use native BSP containment and ground checks. The
/// optional hub services belong to their own authoring and runtime validation.
pub fn megaworld_encounter_layout(path: &Path, map: &crate::maps::MapInspection) -> Result<bool> {
    if map.header.version != 13 || map.header.scenario_type != 1 || map.header.extended {
        return Ok(false);
    }
    let volumes = crate::maps::scenario_volume_readback(path, map)?;
    Ok(regional_faction_hubs(&volumes)?.is_some())
}

fn validate_terminal_point(
    volumes: &[crate::maps::ScenarioLogicVolume],
    regional: Option<FactionHubs<'_>>,
    name: &str,
    position: [f32; 3],
) -> Result<()> {
    if let Some(hubs) = regional {
        if let Some((faction, zones)) = faction_field_binding(name) {
            let zone_name = zones[faction];
            let zone = unique_volume(volumes, zone_name)?;
            let other_zone = zones[1 - faction];
            let inside_other_zone = volumes.iter().any(|row| row.name.eq_ignore_ascii_case(other_zone))
                && unique_volume(volumes, other_zone)?.contains_native_interior(position);
            if !zone.contains_native_interior(position) || inside_other_zone
                || hubs.iter().any(|hub| hub.contains_native_interior(position))
            {
                return invalid(format!("{name} needs a position inside only {zone_name}, outside both faction hubs"));
            }
            return Ok(());
        }
        if name.starts_with("extraction_squad_") {
            if hubs.iter().filter(|hub| hub.contains_native_interior(position)).count() != 1 {
                return invalid(format!("{name} needs a position inside exactly one MegaWorld faction hub"));
            }
        } else {
            let faction = regional_service_owner(name).map_or_else(|| faction_index(name), Ok)?;
            if !hubs[faction].contains_native_interior(position)
                || hubs[1 - faction].contains_native_interior(position)
            {
                return invalid(format!("{name} needs a position inside {}", MEGAWORLD_HUBS[faction]));
            }
        }
        for field in FIELD_PICKUP_ZONES.into_iter().chain(GROUND_CALL_ZONES) {
            if volumes.iter().any(|v| v.name.eq_ignore_ascii_case(field))
                && unique_volume(volumes, field)?.contains_native_interior(position) {
                return invalid(format!("{name} overlaps the field transfer volume {field}"));
            }
        }
    } else if !unique_volume(volumes, "extraction_return")?.contains(position)
        || unique_volume(volumes, "extraction_zone")?.contains(position) {
        return invalid("Hub terminals must be inside the hub and outside activation");
    }
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MegaWorldHubStarts {
    pub name: String,
    pub volume_index: usize,
    pub bsp_index: u16,
    pub start_indices: Vec<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub terminal_index: Option<usize>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub services: Vec<MegaWorldHubService>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field_pickup: Option<MegaWorldFieldPickup>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ground_call: Option<MegaWorldFieldPickup>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub return_pad: Option<MegaWorldReturnPad>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MegaWorldHubService {
    pub service: String,
    pub control_index: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MegaWorldFieldPickup {
    pub name: String,
    pub control_index: usize,
    pub volume_index: usize,
    pub bsp_index: u16,
    pub position: [f32; 3],
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MegaWorldReturnPad {
    pub name: String,
    pub volume_index: usize,
    pub bsp_index: u16,
    pub geometry: crate::maps::ScenarioLogicVolumeGeometry,
}

fn regional_return_pad(
    path: &Path,
    map: &crate::maps::MapInspection,
    volumes: &[crate::maps::ScenarioLogicVolume],
    faction: usize,
) -> Result<Option<MegaWorldReturnPad>> {
    let name = RETURN_PADS[faction];
    let Some(index) = volumes.iter().position(|row| row.name.eq_ignore_ascii_case(name)) else {
        return Ok(None);
    };
    let geometry = unique_volume(volumes, name)?;
    for other in FIELD_PICKUP_ZONES.into_iter().chain([RETURN_PADS[1 - faction]]) {
        if volumes.iter().any(|row| row.name.eq_ignore_ascii_case(other))
            && geometry.intersects(unique_volume(volumes, other)?)
        {
            return invalid(format!("Native return pad {name} overlaps {other}"));
        }
    }
    let [fx, fy, fz] = geometry.forward;
    let [ux, uy, uz] = geometry.up;
    let right = [uy * fz - uz * fy, uz * fx - ux * fz, ux * fy - uy * fx];
    let [length, width, height] = geometry.dimensions.map(|size| size * 0.5);
    let center = std::array::from_fn(|axis| {
        geometry.corner[axis] + length * geometry.forward[axis] + width * right[axis]
            + height * geometry.up[axis]
    });
    let locations = crate::maps::bsp_point_locations(path, map, &[center], Some(height * 2.))?;
    let [bsp_index] = locations[0].bsps.as_slice() else {
        return invalid(format!("Native return pad {name} needs a center in exactly one BSP"));
    };
    if !locations[0].ground.iter().any(|ground| ground.bsp == *bsp_index) {
        return invalid(format!("Native return pad {name} needs nearby ground in BSP {bsp_index}"));
    }
    Ok(Some(MegaWorldReturnPad {
        name: name.to_owned(),
        volume_index: index,
        bsp_index: *bsp_index,
        geometry: geometry.clone(),
    }))
}


/// Read the faction starts from the exact MCC13 cache. Stock starts outside
/// the paired hubs stay ordinary multiplayer starts.
pub fn megaworld_hub_starts(
    path: &Path, map: &crate::maps::MapInspection,
) -> Result<Option<[MegaWorldHubStarts; 2]>> {
    if map.header.version != 13 || map.header.scenario_type != 1 || map.header.extended {
        return Ok(None);
    }
    let volumes = crate::maps::scenario_volume_readback(path, map)?;
    let Some(hubs) = regional_faction_hubs(&volumes)? else { return Ok(None) };
    let arrivals = [arrival_area(&volumes, 0, hubs[0])?, arrival_area(&volumes, 1, hubs[1])?];
    let mut starts = [vec![], vec![]];
    let mut points = Vec::new();
    for (index, start) in crate::maps::scenario_region_starts(path, map)?.into_iter().enumerate() {
        if let Some(faction) = hubs.iter().position(|geometry| geometry.contains_native_interior(start.position)) {
            if arrivals[faction].is_some_and(|area| !area.contains_native_interior(start.position)) {
                return invalid(format!("Move HQ player start {index} inside {}", HQ_ARRIVALS[faction]));
            }
            starts[faction].push((index, start.bsp_index, points.len()));
            let mut standing = start.position;
            standing[2] += 0.05;
            points.push(standing);
        }
    }
    if starts.iter().any(Vec::is_empty) {
        return invalid("Each MegaWorld faction hub needs at least one contained native player start");
    }
    let locations = crate::maps::bsp_point_locations(path, map, &points, None)?;
    let logic = crate::maps::scenario_logic_readback(path, map)?;
    let review = |faction: usize| -> Result<MegaWorldHubStarts> {
        let name = MEGAWORLD_HUBS[faction];
        let mut owner = None;
        for (row, declared, point) in &starts[faction] {
            let location = &locations[*point];
            let [bsp] = location.bsps.as_slice() else {
                return invalid(format!("MegaWorld hub {name} start {row} has ambiguous or missing BSP ownership"));
            };
            if *declared >= 0 && u16::try_from(*declared).ok() != Some(*bsp)
                || !location.supports.iter().any(|support| support.bsp == *bsp)
                || owner.is_some_and(|other| other != *bsp)
            {
                return invalid(format!("MegaWorld hub {name} start {row} has no consistent native BSP floor"));
            }
            owner = Some(*bsp);
        }
        let volume_index = volumes.iter().position(|row| row.name == name)
            .ok_or_else(|| crate::SparkError::Invalid(format!("Missing native MegaWorld hub {name}")))?;
        let bsp = owner.unwrap();
        let terminal_name = name.strip_suffix("_hub").unwrap();
        let mut names = logic.names.iter().enumerate().filter(|(_, row)| row.name.eq_ignore_ascii_case(terminal_name));
        let terminal_index = if let Some((name_index, row)) = names.next() {
            if row.name != terminal_name || row.object_type != 8 || row.object_index < 0 || names.next().is_some() {
                return invalid(format!("Invalid or duplicate native terminal {terminal_name}"));
            }
            let mut devices = logic.devices.iter().filter(|device| device.class == "ctrl"
                && device.name_index as usize == name_index && device.index == row.object_index as usize);
            let terminal = devices.next()
                .ok_or_else(|| crate::SparkError::Invalid(format!("Missing native terminal {terminal_name}")))?;
            if devices.next().is_some() || terminal.interaction_disabled != Some(false) {
                return invalid(format!("Native terminal {terminal_name} has an invalid interaction binding"));
            }
            validate_terminal_point(&volumes, Some(hubs), terminal_name, terminal.position)?;
            if arrivals[faction].is_some_and(|area| area.contains(terminal.position)) {
                return invalid(format!("Move {terminal_name} outside the airlift staging area"));
            }
            let membership = crate::maps::bsp_point_locations(path, map, &[terminal.position], None)?;
            if membership[0].bsps != [bsp] {
                return invalid(format!("Native terminal {terminal_name} is outside BSP {bsp}"));
            }
            Some(terminal.index)
        } else { None };

        let mut services = Vec::new();
        let mut field_pickup = None;
        let mut ground_call = None;
        let controls = FACTION_SERVICES.into_iter().map(|kind| (Some(kind), format!("{terminal_name}_{kind}")))
            .chain([FIELD_PICKUP_CONTROLS[faction], GROUND_CALL_CONTROLS[faction]].map(|name| (None, name.to_owned())));
        for (kind, service_name) in controls {
            let mut names = logic.names.iter().enumerate().filter(|(_, row)| row.name.eq_ignore_ascii_case(&service_name));
            let Some((name_index, row)) = names.next() else { continue; };
            if terminal_index.is_none() || row.name != service_name || row.object_type != 8
                || row.object_index < 0 || names.next().is_some()
            {
                return invalid(format!("Invalid or duplicate native faction service {service_name}"));
            }
            let service = logic.devices.iter().find(|device| device.class == "ctrl"
                && device.name_index as usize == name_index && device.index == row.object_index as usize)
                .ok_or_else(|| crate::SparkError::Invalid(format!("Missing native faction service {service_name}")))?;
            let power = service.power_group.filter(|&group| group >= 0);
            let position = service.position_group.filter(|&group| group >= 0);
            let ready = |group: Option<i16>, expected| group.and_then(|index| logic.groups.get(index as usize))
                .is_some_and(|row| row.initial_value == expected && row.flags == 0);
            // A unified HQ console owns these legacy script bindings. Only the
            // service anchor may replace direct Use on a subordinate control.
            let anchor = service.interaction_disabled == Some(true)
                && service.tag_path.rsplit(['/', '\\']).next() == Some("extraction service anchor")
                && (kind == Some("deploy") || kind.is_none())
                && map.tags.iter().any(|tag| tag.class == "ctrl" && tag.path == service.tag_path
                    && !tag.references.iter().any(|r| matches!(r.class.as_str(), "mod2" | "mode" | "coll")));
            if service.initially_off != Some(false) || (!anchor && service.interaction_disabled != Some(false))
                || power == position || !ready(power, 1.) || !ready(position, 0.)
                || logic.devices.iter().any(|other| (other.class != "ctrl" || other.index != service.index)
                    && [other.power_group, other.position_group].into_iter().flatten()
                        .any(|group| Some(group) == power || Some(group) == position))
            {
                return invalid(format!("Check {service_name} power, interaction and independent live groups on {}", service.tag_path));
            }
            if kind.is_none() {
                let dedicated = |prefix: &str| [(power, "pwr"), (position, "pos")].into_iter().all(|(index, suffix)| {
                    index.and_then(|index| logic.groups.get(index as usize))
                        .is_some_and(|group| group.name == format!("{prefix}_{suffix}"))
                });
                let legacy = ["pt_pelican_call", "pt_spirit_call"][faction];
                if !(dedicated(&service_name) || (service_name == FIELD_PICKUP_CONTROLS[faction] && dedicated(legacy))) {
                    return invalid(format!("Native field pickup {service_name} must have dedicated control groups"));
                }
            }
            validate_terminal_point(&volumes, Some(hubs), &service_name, service.position)?;
            let membership = crate::maps::bsp_point_locations(path, map, &[service.position], Some(1.))?;
            let [owner] = membership[0].bsps.as_slice() else {
                return invalid(format!("Native faction service {service_name} needs exactly one owning BSP"));
            };
            if !membership[0].ground.iter().any(|ground| ground.bsp == *owner) {
                return invalid(format!("Native faction service {service_name} needs a grounded placement"));
            }
            if let Some(kind) = kind {
                if *owner != bsp {
                    return invalid(format!("Native faction service {service_name} needs grounded BSP {bsp} placement"));
                }
                services.push(MegaWorldHubService { service: kind.to_owned(), control_index: service.index });
            } else {
                let (_, zones) = faction_field_binding(&service_name)
                    .ok_or_else(|| crate::SparkError::Invalid(format!("Missing field role for {service_name}")))?;
                let volume_index = volumes.iter().position(|row| row.name == zones[faction])
                    .ok_or_else(|| crate::SparkError::Invalid(format!("Missing field volume for {service_name}")))?;
                let target = if service_name == GROUND_CALL_CONTROLS[faction] { &mut ground_call } else { &mut field_pickup };
                *target = Some(MegaWorldFieldPickup {
                    name: service_name, control_index: service.index, volume_index,
                    bsp_index: *owner, position: service.position,
                });
            }
        }
        Ok(MegaWorldHubStarts {
            name: name.to_owned(), volume_index, bsp_index: bsp, terminal_index, services, field_pickup, ground_call,
            return_pad: regional_return_pad(path, map, &volumes, faction)?,
            start_indices: starts[faction].iter().map(|(index, _, _)| *index).collect(),
        })
    };
    Ok(Some([review(0)?, review(1)?]))
}

fn unique_volume<'a>(
    volumes: &'a [crate::maps::ScenarioLogicVolume],
    name: &str,
) -> Result<&'a crate::maps::ScenarioLogicVolumeGeometry> {
    let rows = volumes
        .iter()
        .filter(|v| v.name.eq_ignore_ascii_case(name))
        .collect::<Vec<_>>();
    if rows.len() != 1 || rows[0].name != name {
        return invalid(format!("Author one uniquely named native {name} volume"));
    }
    rows[0]
        .geometry
        .as_ref()
        .filter(|g| g.valid())
        .ok_or_else(|| {
            crate::SparkError::Invalid(format!(
                "Native {name} requires readable valid rotational geometry"
            ))
        })
}
/// Scalar reads from the independently extracted compiled control/scenario.
pub fn verify_control_values(trigger: &str, initially_off: &str) -> Result<()> {
    if trigger.trim().replace('_', " ") != "touched by player" || initially_off.trim() != "0" {
        return invalid("Compiled faction terminal is not touched-by-player and initially enabled");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires the owned MegaWorld supply cache"]
    fn extraction_supply_compiles_authored_routes() {
        let cache = std::path::PathBuf::from(std::env::var_os("SPARK_SUPPLY_CACHE").unwrap());
        let map = crate::maps::inspect_map(&cache, None).unwrap();
        let routes = extraction_supply_routes(&cache, &map).unwrap();
        assert_eq!(routes.len(), 2);
        let stores: Vec<_> = routes.iter().map(|route| ExtractionSupplyStore {
            faction: route.faction.clone(), destination: None,
            offers: [
                ("weap", "weapons/rocket launcher/rocket launcher", 120),
                ("eqip", "powerups/over shield", 70),
                ("vehi", "vehicles/warthog/mp_warthog", 250),
            ].into_iter().map(|(class, tag_path, price)| ExtractionSupplyOffer {
                class: class.into(), tag_path: tag_path.into(), price,
            }).collect(),
        }).collect();
        let compiled = compile_extraction_supply(&cache, &map, &stores).unwrap();
        assert!(compiled.iter().all(|store| store.offers.len() == 3 && store.route.success_group != store.route.abort_group));
        let mut unsafe_store = stores[0].clone();
        unsafe_store.destination = Some([0.; 3]);
        assert!(compile_extraction_supply(&cache, &map, &[unsafe_store]).is_err());
    }

    #[test]
    #[ignore = "requires the retained native ground-first MCC13 candidate and its source cache"]
    fn ground_extraction_keeps_world_and_exports_verified_receipt() {
        use crate::{build, creative, maps, project::Project, runtime::RuntimeId};
        let before = std::path::PathBuf::from(std::env::var_os("SPARK_GROUND_SOURCE").unwrap());
        let output = std::path::PathBuf::from(std::env::var_os("SPARK_GROUND_CANDIDATE").unwrap());
        let original = maps::inspect_map(&before, None).unwrap();
        let candidate = maps::inspect_map(&output, None).unwrap();
        let hubs = megaworld_hub_starts(&output, &candidate).unwrap().unwrap();
        assert_eq!(hubs[0].ground_call.as_ref().unwrap().bsp_index, hubs[0].bsp_index);
        assert_eq!(hubs[1].ground_call.as_ref().unwrap().bsp_index, hubs[1].bsp_index);
        assert!(hubs.iter().all(|hub| hub.field_pickup.is_none() && hub.return_pad.is_none()));
        assert_eq!(maps::mcc13_sky_reference_count(&before, &original).unwrap(),
            maps::mcc13_sky_reference_count(&output, &candidate).unwrap());
        let (original_collision, _) = maps::collision_source(&before, &original).unwrap();
        let (candidate_collision, _) = maps::collision_source(&output, &candidate).unwrap();
        assert_eq!(original_collision.parts.len(), candidate_collision.parts.len());
        assert!(original_collision.positions == candidate_collision.positions);
        assert!(original_collision.indices == candidate_collision.indices);
        assert_eq!(serde_json::to_value(maps::scenario_region_starts(&before, &original).unwrap()).unwrap(),
            serde_json::to_value(maps::scenario_region_starts(&output, &candidate).unwrap()).unwrap());
        assert_eq!(serde_json::to_value(maps::scenario_netgame_pickups(&before, &original).unwrap()).unwrap(),
            serde_json::to_value(maps::scenario_netgame_pickups(&output, &candidate).unwrap()).unwrap());
        let mut vehicles = maps::scenario_vehicles(&before, &original).unwrap();
        for vehicle in &mut vehicles {
            vehicle.name = match vehicle.name.as_deref() {
                Some("extraction_pelican") => Some("gs_deferred_pelican".into()),
                Some("extraction_spirit") => Some("gs_deferred_spirit".into()),
                _ => vehicle.name.take(),
            };
        }
        assert_eq!(serde_json::to_value(vehicles).unwrap(),
            serde_json::to_value(maps::scenario_vehicles(&output, &candidate).unwrap()).unwrap());
        assert_eq!(creative::compiled_extraction_requirements(&output, &candidate).unwrap().unwrap(),
            [creative::MEGAWORLD_EXTRACTION_FEATURE]);
        let project = Project::new("Ground Extraction native acceptance candidate");
        let export = build::MapExport {
            project_id: project.id.clone(), build_id: "ground-native-review".into(),
            project_fingerprint: project.fingerprint().unwrap(), sha256: candidate.sha256.clone(),
            bytes: std::fs::metadata(&output).unwrap().len(), output, cache_version: 13,
            runtime_id: RuntimeId::MccSteam, reused: true,
        };
        let (receipt, mode) = build::write_map_export_mode(&export, &project).unwrap();
        assert_eq!(mode, "extraction");
        println!("Reviewed private ground Extraction: {} {}", candidate.sha256, receipt.display());
    }

    #[test]
    #[ignore = "Read-only check of the private two-console MegaWorld cache"]
    fn regional_aircraft_export_recognizes_existing_extraction() {
        let path = std::path::PathBuf::from(std::env::var_os("SPARK_NATIVE_MEGAWORLD_CACHE").unwrap());
        let map = crate::maps::inspect_map(&path, None).unwrap();
        assert_eq!(map.sha256, "c0837526cf79f22fd590c6afde2f0e59b1fae4f4087bc84404d52613e27f5400");
        let features = crate::creative::compiled_extraction_requirements(&path, &map).unwrap().unwrap();
        assert!(features.iter().any(|name| name == crate::creative::MEGAWORLD_EXTRACTION_FEATURE));
        assert!(!features.iter().any(|name| name == crate::creative::HQ_ARRIVAL_FEATURE));
    }

    #[test]
    fn hq_arrival_requires_one_oriented_area_inside_its_own_hub() {
        let hub = crate::maps::ScenarioLogicVolumeGeometry {
            forward: [1.,0.,0.], up: [0.,0.,1.], corner: [0.;3], dimensions: [10.;3],
        };
        let mut row = crate::maps::ScenarioLogicVolume {
            name: HQ_ARRIVALS[0].into(), kind: 1,
            geometry: Some(crate::maps::ScenarioLogicVolumeGeometry {
                corner: [5.,1.,1.], forward: [0.,1.,0.], dimensions: [2.,4.,2.], ..hub.clone()
            }),
        };
        assert!(arrival_area(&[], 0, &hub).unwrap().is_none());
        assert!(arrival_area(&[row.clone()], 0, &hub).unwrap().is_some());
        assert!(arrival_area(&[row.clone(),row.clone()], 0, &hub).is_err());
        row.geometry.as_mut().unwrap().dimensions[1] = 6.;
        assert!(arrival_area(&[row], 0, &hub).is_err());
    }

    #[test]
    fn field_pickup_uses_only_its_native_zone_and_mcc_readback() {
        let volume = |name: &str, x| crate::maps::ScenarioLogicVolume {
            name: name.into(), kind: 1,
            geometry: Some(crate::maps::ScenarioLogicVolumeGeometry {
                corner: [x, 0., 0.], forward: [1., 0., 0.], up: [0., 0., 1.], dimensions: [4., 4., 4.],
            }),
        };
        let volumes = [volume(MEGAWORLD_HUBS[0], 0.), volume(MEGAWORLD_HUBS[1], 10.),
            volume(FIELD_PICKUP_ZONES[0], 20.), volume(FIELD_PICKUP_ZONES[1], 30.)];
        let hubs = regional_faction_hubs(&volumes).unwrap();
        for (faction, x) in ["unsc", "covenant"].into_iter().zip([21., 31.]) {
            let index = usize::from(faction == "covenant");
            let service = NativeFactionService { faction: faction.into(), service: "fieldPickup".into(),
                control_tag_path: "devices/terminal".into(), position: [x, 1., 1.], rotation_radians: [0.; 3] };
            service.validate().unwrap();
            assert_eq!(service.name(), FIELD_PICKUP_CONTROLS[index]);
            assert!(!needs_faction_control_readback(&service.name(), false));
            assert!(needs_faction_control_readback(&service.name(), true));
            validate_terminal_point(&volumes, hubs, &service.name(), service.position).unwrap();
            assert!(validate_terminal_point(&volumes, hubs, &service.name(), [1., 1., 1.]).is_err());
            assert!(validate_terminal_point(&volumes, hubs, FIELD_PICKUP_CONTROLS[1-index], service.position).is_err());
        }
        let malformed = NativeFactionService { faction: "pelican".into(), service: "activate".into(),
            control_tag_path: "devices/terminal".into(), position: [21., 1., 1.], rotation_radians: [0.; 3] };
        assert!(malformed.validate().is_err());
    }
    #[test]
    fn regional_squad_selects_one_faction_hub_with_no_legacy_return() {
        let volume = |name: &str, x| crate::maps::ScenarioLogicVolume {
            name: name.into(), kind: 1,
            geometry: Some(crate::maps::ScenarioLogicVolumeGeometry {
                corner: [x, 0., 0.], forward: [1., 0., 0.], up: [0., 0., 1.], dimensions: [4., 4., 4.],
            }),
        };
        let mut volumes = [
            volume(MEGAWORLD_HUBS[0], 0.),
            volume(MEGAWORLD_HUBS[1], 10.),
            volume(GROUND_CALL_ZONES[0], 20.),
        ];
        let name = "extraction_squad_01";
        let hubs = regional_faction_hubs(&volumes).unwrap();
        for x in [1., 11.] {
            validate_terminal_point(&volumes, hubs, name, [x, 1., 1.]).unwrap();
        }
        let mut terminal = NativeSquadTerminal {
            number: 1,
            faction: Some("unsc".into()),
            control_tag_path: "devices/terminal".into(),
            position: [1., 1., 1.],
            rotation_radians: [0.; 3],
            readiness: true,
        };
        terminal.validate_faction_hub(hubs).unwrap();
        terminal.position[0] = 11.;
        assert!(terminal.validate_faction_hub(hubs).is_err());
        terminal.faction = Some("covenant".into());
        terminal.validate_faction_hub(hubs).unwrap();
        assert!(terminal.validate_faction_hub(None).is_err());
        for x in [0., 5., 21.] {
            assert!(validate_terminal_point(&volumes, hubs, name, [x, 1., 1.]).is_err());
        }
        volumes[2] = volume(GROUND_CALL_ZONES[0], 0.);
        let hubs = regional_faction_hubs(&volumes).unwrap();
        assert!(validate_terminal_point(&volumes, hubs, name, [1., 1., 1.]).is_err());
    }

    fn kit() -> NativeFactionKit {
        NativeFactionKit {
            faction: "unsc".into(),
            control_tag_path: "devices/terminal".into(),
            position: [1., 1., 1.],
            rotation_radians: [0.; 3],
            profile: crate::firefight::NativePlayerProfile {
                primary_weapon: "weapons/rifle".into(),
                primary_loaded: 30,
                primary_reserved: 90,
                secondary_weapon: None,
                secondary_loaded: 0,
                secondary_reserved: 0,
                health: 0.,
                shields: 0.,
                fragmentation_grenades: 1,
                plasma_grenades: 0,
            },
        }
    }
    #[test]
    #[ignore = "Requires a disposable native tag tree extracted from the reviewed Extraction cache"]
    fn revise_existing_faction_kit_compiles_and_preserves_native_bindings() {
        use std::{path::PathBuf, process::Command};
        let root = PathBuf::from(std::env::var_os("SPARK_BUILD_WORKSPACE").unwrap());
        let tags = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_TAGS").unwrap());
        assert!(tags.canonicalize().unwrap().starts_with(root.canonicalize().unwrap()));
        let invader = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_INVADER").unwrap());
        let scenario = std::env::var("SPARK_FACTION_QA_SCENARIO").unwrap();
        let file = tags.join(crate::safe_relative(&scenario).unwrap());
        let run = |tool: &str,args:&[String]| {
            let result = Command::new(invader.join(format!("{tool}.exe"))).args(args).output().unwrap();
            assert!(result.status.success(), "{tool}: {} {}", String::from_utf8_lossy(&result.stdout), String::from_utf8_lossy(&result.stderr));
            String::from_utf8(result.stdout).unwrap()
        };
        let read = || run("invader-edit",&["-t".into(),tags.to_string_lossy().into_owned(),"-L".into(),scenario.clone()]);
        let original = read();
        let mut kit = snapshots(&original).unwrap().into_iter().find(|row|row.kit.faction=="unsc").unwrap().kit;
        kit.profile.secondary_weapon = Some("weapons/pistol/pistol".into());
        kit.profile.secondary_loaded = 6;
        kit.profile.secondary_reserved = 12;
        let add = replace_profile_arguments(&tags,&scenario,&original,&[kit.clone()]).unwrap();
        run("invader-edit",&add);
        let before = read();
        review_profile_replacements(&original,&before,&[kit.clone()]).unwrap();
        kit.profile.secondary_weapon = None;
        kit.profile.secondary_loaded = 0;
        kit.profile.secondary_reserved = 0;
        kit.profile.primary_reserved = 144;
        let operation = Operation::FactionKits {
            kits:vec![kit.clone()], replace_existing_profiles:true, source_sha256:crate::maps::hash_file(&file).unwrap(),
        };
        operation.validate("scnr",&scenario).unwrap();
        let edit = operation.arguments_with_fields(&tags,"scnr",&scenario,&before).unwrap();
        assert!(!edit.contains(&"-I".into()));
        run("invader-edit",&edit);
        let after = read();
        let review = reviewed_difference(&before,&after,&operation).unwrap();
        assert!(review.iter().any(|row|row.before.contains("secondary_weapon")&&row.after.ends_with(".weapon")));
        assert!(reviewed_difference(&before,&after.replacen("extraction_deploy","renamed_deploy",1),&operation).is_err());
        assert!(operation.arguments_with_fields(&tags,"scnr",&scenario,&after).is_err());
        let output = tempfile::tempdir_in(&root).unwrap();
        let base = scenario.strip_suffix(".scenario").unwrap();
        run("invader-build",&["-t".into(),tags.to_string_lossy().into_owned(),"-g".into(),"gbx-custom".into(),
            "-m".into(),output.path().to_string_lossy().into_owned(),"--resource-usage".into(),"none".into(),base.into()]);
        let name = base.rsplit(['/', '\\']).next().unwrap();
        let cache = output.path().join(format!("{name}.map"));
        let map = crate::maps::inspect_map(&cache,None).unwrap();
        let expected = snapshots(&after).unwrap();
        verify_cache(&expected,&cache,&map).unwrap();
        assert!(expected.iter().any(|row| row.kit == kit));
        let crc = run("invader-info",&["-T".into(),"crc32_mismatched".into(),cache.to_string_lossy().into_owned()]);
        assert_eq!(crc.trim(),"0");
        eprintln!("Updated faction kit native CE609 readback verified: {}", map.sha256);
    }

    #[test]
    #[ignore = "Requires disposable tags extracted from the exact retained Black Echo cache and installed Invader"]
    fn playable_copy_compiles_only_the_faction_body_binding_with_player_physics() {
        use std::{path::PathBuf, process::Command};
        let root = PathBuf::from(std::env::var_os("SPARK_BUILD_WORKSPACE").unwrap());
        let tags = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_TAGS").unwrap());
        assert!(tags.canonicalize().unwrap().starts_with(root.canonicalize().unwrap()));
        let invader = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_INVADER").unwrap());
        let source = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_CACHE").unwrap());
        let input = crate::maps::inspect_map(&source, None).unwrap();
        assert_eq!(input.sha256, "d113e9dbec1bae9554e7d4df3843ecc2bb6d40b4ee2c7cdf5f81831fc7b29b09");
        let scenario = format!("{}.scenario", input.scenario_path.replace('\\', "/"));
        let run = |tool: &str, args: &[String]| {
            let result = Command::new(invader.join(format!("{tool}.exe"))).args(args).output().unwrap();
            assert!(result.status.success(), "{tool}: {}", String::from_utf8_lossy(&result.stderr));
            String::from_utf8(result.stdout).unwrap()
        };
        let list = |tag: &str| run("invader-edit", &["-t".into(), tags.to_string_lossy().into_owned(), "-L".into(), tag.into()]);
        let original = list(&scenario);
        let kit = snapshots(&original).unwrap().into_iter().find(|row| row.kit.faction == "covenant").unwrap();
        let old = kit.body.unwrap();
        assert!(!crate::maps::compiled_biped_uses_player_physics(&source, &input, &old.biped_tag_path).unwrap());
        assert!(crate::maps::compiled_biped_uses_player_physics(&source, &input, "characters/cyborg/cyborg").unwrap());
        let body = NativeFactionBody { faction: "covenant".into(), biped_tag_path: old.biped_tag_path.clone(),
            permutation: old.permutation, include_first_person_arms: old.first_person_arms, use_player_physics: true };
        let source_tag = format!("{}.biped", body.biped_tag_path);
        let copy = body.playable_copy().unwrap();
        let copy_tag = format!("{}.biped", copy.biped_tag_path);
        let old_hash = crate::maps::hash_file(&tags.join(&source_tag)).unwrap();
        std::fs::copy(tags.join(&source_tag), tags.join(&copy_tag)).unwrap();
        run("invader-edit", &["-t".into(), tags.to_string_lossy().into_owned(),
            "-S".into(), "biped_flags.uses_player_physics".into(), "1".into(), copy_tag.clone()]);
        verify_playable_biped_fields(&list(&source_tag), &list(&copy_tag)).unwrap();
        run("invader-edit", &body_arguments(&tags, &scenario, &original, &body, true).unwrap());
        let after = list(&scenario);
        review_body(&original, &after, &body, true).unwrap();
        let output = tags.parent().unwrap().join("reviewed-playable-faction");
        std::fs::create_dir(&output).unwrap();
        let base = scenario.strip_suffix(".scenario").unwrap();
        run("invader-build", &["-t".into(), tags.to_string_lossy().into_owned(), "-g".into(), "gbx-custom".into(),
            "-m".into(), output.to_string_lossy().into_owned(), "--resource-usage".into(), "none".into(), base.into()]);
        let cache = output.join(format!("{}.map", base.rsplit('/').next().unwrap()));
        let map = crate::maps::inspect_map(&cache, None).unwrap();
        let expected = snapshots(&after).unwrap();
        verify_cache(&expected, &cache, &map).unwrap();
        let bound = crate::maps::scenario_faction_body_readback(&cache, &map, "extraction_covenant_body").unwrap().unwrap();
        assert_eq!((bound.index, bound.name_index, bound.position, bound.permutation), (old.index, old.name_index, old.position, old.permutation));
        assert_eq!(bound.biped_tag_path, copy.biped_tag_path);
        assert_eq!(crate::maps::hash_file(&tags.join(source_tag)).unwrap(), old_hash);
        assert_eq!(crate::maps::hash_file(&source).unwrap(), input.sha256);
        let crc = run("invader-info", &["-T".into(), "crc32_mismatched".into(), cache.to_string_lossy().into_owned()]);
        assert_eq!(crc.trim(), "0");
        let project = crate::project::Project::new("Reviewed playable faction body");
        let export = crate::build::MapExport {
            project_id: project.id.clone(), build_id: uuid::Uuid::new_v4().to_string(),
            project_fingerprint: project.fingerprint().unwrap(),
            output: cache.clone(), sha256: map.sha256.clone(),
            bytes: std::fs::metadata(&cache).unwrap().len(), cache_version: 609,
            runtime_id: crate::runtime::RuntimeId::OpenCe, reused: false,
        };
        assert_eq!(crate::build::write_map_export_mode(&export, &project).unwrap().1, "extraction");
        eprintln!("Faction player physics compiled readback: {} · {}", bound.biped_tag_path, map.sha256);
    }

    #[test]
    #[ignore = "Requires the explicitly selected retained nineteen-region cache, disposable extraction, and Invader"]
    fn megaworld_faction_hubs_compile_without_moving_stock_starts_or_bsps() {
        let work = std::path::PathBuf::from(std::env::var_os("SPARK_BUILD_WORKSPACE").unwrap());
        let tags = std::path::PathBuf::from(std::env::var_os("SPARK_FACTION_QA_TAGS").unwrap());
        let invader = std::path::PathBuf::from(std::env::var_os("SPARK_FACTION_QA_INVADER").unwrap());
        let baseline = std::path::PathBuf::from(std::env::var_os("SPARK_NATIVE_MEGAWORLD_CACHE").unwrap());
        assert!(tags.canonicalize().unwrap().starts_with(work.canonicalize().unwrap()));
        let input = crate::maps::inspect_map(&baseline, None).unwrap();
        assert_eq!(input.sha256, "456db7543ba50947e89af894785221957b648b75f9915fe82071e2bb302d2ca9");
        assert!(megaworld_hub_starts(&baseline, &input).unwrap().is_none());
        let arrivals = crate::maps::scenario_region_starts(&baseline, &input).unwrap();
        assert_eq!(arrivals.len(), 563);
        let scenario = format!("{}.scenario", input.scenario_path.replace('\\', "/"));
        let scenario_file = tags.join(crate::safe_relative(&scenario).unwrap());
        let run = |tool: &str, args: &[String]| {
            let result = std::process::Command::new(invader.join(format!("{tool}.exe"))).args(args).output().unwrap();
            assert!(result.status.success(), "{tool}: {}", String::from_utf8_lossy(&result.stderr).chars().take(3000).collect::<String>());
            String::from_utf8(result.stdout).unwrap()
        };
        let fields = || run("invader-edit", &["-t".into(), tags.to_string_lossy().into_owned(), "-L".into(), scenario.clone()]);
        let before = fields();
        let original_volumes = scenario_volume_choices(&before).unwrap();
        let desired = [(0u16, 0usize), (6, 229)];
        let points = desired.map(|(_, index)| {
            let mut point = arrivals[index].position;
            point[2] += 0.05;
            point
        });
        let owners = crate::maps::bsp_point_locations(&baseline, &input, &points, None).unwrap();
        for ((expected, _), point) in desired.iter().zip(&owners) {
            assert_eq!(point.bsps, vec![*expected], "{point:?}");
            assert!(point.supports.iter().any(|floor| floor.bsp == *expected), "{point:?}");
        }

        for (faction, (expected_bsp, row)) in desired.into_iter().enumerate() {
            let start = &arrivals[row];
            assert_eq!(start.bsp_index as u16, expected_bsp);
            let [x, y, z] = start.position;
            let previous = fields();
            let operation = Operation::TriggerVolume {
                append: true,
                index: (original_volumes.len() + faction) as u16,
                name: MEGAWORLD_HUBS[faction].into(),
                geometry: crate::maps::ScenarioLogicVolumeGeometry {
                    forward: [1., 0., 0.], up: [0., 0., 1.],
                    corner: [x - 1.4, y - 1.4, z - 0.25], dimensions: [2.8, 2.8, 2.5],
                },
                source_sha256: crate::maps::hash_file(&scenario_file).unwrap(),
            };
            run("invader-edit", &operation.arguments_with_fields(&tags, "scnr", &scenario, &previous).unwrap());
            reviewed_difference(&previous, &fields(), &operation).unwrap();
        }
        let output = tags.parent().unwrap().join("reviewed-world-hubs");
        std::fs::create_dir(&output).unwrap();
        run("invader-build", &["-t".into(), tags.to_string_lossy().into_owned(), "-g".into(), "mcc-cea".into(),
            "-T".into(), "67108864".into(), "-m".into(), output.to_string_lossy().into_owned(),
            "--resource-usage".into(), "none".into(), scenario.strip_suffix(".scenario").unwrap().into()]);
        let cache = output.join("gsmegaroad.map");
        let map = crate::maps::inspect_map(&cache, None).unwrap();
        assert_eq!((map.header.version, map.header.scenario_type), (13, 1));
        let actual_arrivals = crate::maps::scenario_region_starts(&cache, &map).unwrap();
        assert_eq!(actual_arrivals.len(), arrivals.len());
        for (old, new) in arrivals.iter().zip(&actual_arrivals) {
            assert_eq!((old.position, old.facing, old.bsp_index, old.team_index, old.spawn_types),
                (new.position, new.facing, new.bsp_index, new.team_index, new.spawn_types));
        }
        assert_eq!(map.mesh.indices, input.mesh.indices);
        assert_eq!(map.mesh.positions, input.mesh.positions);
        let old_switches = crate::maps::scenario_bsp_transitions(&baseline, &input).unwrap();
        let new_switches = crate::maps::scenario_bsp_transitions(&cache, &map).unwrap();
        assert_eq!(old_switches.bsp_tag_paths, new_switches.bsp_tag_paths);
        assert_eq!(serde_json::to_value(&old_switches.transitions).unwrap(), serde_json::to_value(&new_switches.transitions).unwrap());
        let volumes = crate::maps::scenario_volume_readback(&cache, &map).unwrap();
        assert_eq!(volumes.len(), original_volumes.len() + 2);
        let original_compiled_volumes = crate::maps::scenario_volume_readback(&baseline, &input).unwrap();
        assert_eq!(&volumes[..original_volumes.len()], original_compiled_volumes.as_slice());
        let hubs = megaworld_hub_starts(&cache, &map).unwrap().unwrap();
        for (hub, (bsp, row)) in hubs.iter().zip(desired) {
            assert_eq!(hub.bsp_index, bsp);
            assert!(hub.start_indices.contains(&row));
        }
        let crc = run("invader-info", &["-T".into(), "crc32_mismatched".into(), cache.to_string_lossy().into_owned()]);
        assert_eq!(crc.trim(), "0");
        assert_eq!(crate::maps::hash_file(&baseline).unwrap(), input.sha256);
        crate::project::atomic_write(&output.join("hub-review.json"), &serde_json::to_vec_pretty(&serde_json::json!({
            "sourceSha256": input.sha256,
            "cacheSha256": map.sha256,
            "cacheVersion": map.header.version,
            "scenarioType": map.header.scenario_type,
            "preservedNativeStarts": actual_arrivals.len(),
            "preservedBspCount": new_switches.bsp_count,
            "preservedSwitchCount": new_switches.transitions.len(),
            "extractionPlayable": false,
            "hubs": hubs,
        })).unwrap(), false).unwrap();
        eprintln!("Nineteen-region faction hub readback: {} · {:?}", map.sha256, hubs);
    }

    #[test]
    #[ignore = "Requires the exact retained MegaWorld faction cache and disposable native tags"]
    fn megaworld_faction_deployment_controls_compile() {
        use crate::{maps, render};
        let path = |key| std::path::PathBuf::from(std::env::var_os(key).unwrap());
        let work = path("SPARK_BUILD_WORKSPACE");
        let tags = path("SPARK_FACTION_QA_TAGS");
        let invader = path("SPARK_FACTION_QA_INVADER");
        let parent = path("SPARK_NATIVE_MEGAWORLD_CACHE");
        assert!(tags.canonicalize().unwrap().starts_with(work.canonicalize().unwrap()));
        let map = maps::inspect_map(&parent, None).unwrap();
        assert_eq!(map.sha256, "dda73a1985462b681ec1205f566ff2f6424afa77460b6642de4c15a9050066ac");
        let scenario = format!("{}.scenario", map.scenario_path.replace('\\', "/"));
        let run = |tool: &str, args: &[String]| {
            let result = std::process::Command::new(invader.join(format!("{tool}.exe"))).args(args).output().unwrap();
            assert!(result.status.success(), "{tool}: {}", String::from_utf8_lossy(&result.stderr).chars().rev().take(2500).collect::<String>().chars().rev().collect::<String>());
            String::from_utf8(result.stdout).unwrap()
        };
        let read = |root: &Path, action: &str, item: &str, tag: &str| {
            run("invader-edit", &["-t".into(), root.to_string_lossy().into_owned(), action.into(), item.into(), tag.into()])
        };
        let list = || run("invader-edit", &["-t".into(), tags.to_string_lossy().into_owned(), "-L".into(), scenario.clone()]);
        let repaired_derelict = path("SPARK_NATIVE_DERELICT_REPAIR");
        let repaired = maps::inspect_map(&repaired_derelict, None).unwrap();
        assert_eq!(repaired.sha256, "5df5d9ba0f7559da9de2a71b0eaf0e6bb22f8803dfd698ef4dc184fc86858b8e");
        let reviewed_object = repaired.objects.iter().find(|row| row.id=="Scenery-550").unwrap();
        let original_object = map.objects.iter().find(|row| row.id=="Scenery-550").unwrap();
        assert!(positions_close(original_object.position, [783.9776,-39.457672,-17.941757]));
        assert_eq!(original_object.rotation, reviewed_object.rotation);
        let tag_path = |map:&maps::MapInspection, id| map.tags.iter().find(|tag| Some(tag.id)==id).unwrap().path.replace('\\',"/");
        let full_tag = tag_path(&map, original_object.tag_id);
        let reviewed_tag = tag_path(&repaired, reviewed_object.tag_id);
        let suffix = "levels/b40/scenery/b40_metal_tall/metal_tall";
        assert!(full_tag.ends_with(suffix) && reviewed_tag.ends_with(suffix));
        let component_original = [783.88055,104.362694,-31.634438];
        let relocated = std::array::from_fn(|i| original_object.position[i]+(reviewed_object.position[i]-component_original[i]));
        let fit = maps::bsp_point_locations(&parent,&map,&[relocated],Some(1.)).unwrap();
        assert_eq!(fit[0].bsps,[2],"Derelict scenery must remain in the full world's existing Derelict slot");
        assert!(fit[0].ground.iter().any(|floor| floor.bsp==2));
        let mut placement_project = crate::project::Project::new("Consolidated Derelict repair");
        placement_project.scene = map.objects.clone();
        placement_project.scene.iter_mut().find(|row|row.id==original_object.id).unwrap().position = relocated;
        let cancel = std::sync::atomic::AtomicBool::new(false);
        let runner = crate::build::Runner{id:"reviewed-derelict",project:&placement_project.id,cancel:&cancel,event:&|_|{}};
        let placement_receipt = crate::bsp_compile::apply_base_transforms(&placement_project,&map,
            &invader.join("invader-edit.exe"),&runner,tags.parent().unwrap(),&tags).unwrap();
        let mut source = list();

        let original_kits = snapshots(&source).unwrap();
        let sha = || maps::hash_file(&tags.join(&scenario)).unwrap();
        let hubs = megaworld_hub_starts(&parent, &map).unwrap().unwrap();
        let mut volumes = maps::scenario_volume_readback(&parent, &map).unwrap();
        let original_hub = &hubs[1];
        let covenant_geometry = volumes[original_hub.volume_index].geometry.as_mut().unwrap();
        assert_eq!(covenant_geometry.forward,[1.,0.,0.]);
        covenant_geometry.corner[0] -= 0.7;
        covenant_geometry.corner[1] -= 0.7;
        covenant_geometry.dimensions[0] += 1.4;
        covenant_geometry.dimensions[1] += 1.4;
        let operation = Operation::TriggerVolume {
            index: original_hub.volume_index as u16, name: original_hub.name.clone(),
            geometry: covenant_geometry.clone(), source_sha256:sha(), append:false,
        };
        run("invader-edit", &operation.arguments_with_fields(&tags,"scnr",&scenario,&source).unwrap());
        let next=list();
        reviewed_difference(&source,&next,&operation).unwrap();
        source=next;
        let starts = maps::scenario_region_starts(&parent, &map).unwrap();

        let mut authored = Vec::new();
        for kit in &original_kits {
            let index = faction_index(&kit.kit.name()).unwrap();
            let hub = &hubs[index];
            let volume = volumes[hub.volume_index].geometry.as_ref().unwrap();
            let existing = kit.kit.position;
            let control = format!("{}.device_control", kit.kit.control_tag_path);
            let control_fields = run("invader-edit", &["-t".into(), tags.to_string_lossy().into_owned(), "-L".into(), control.clone()]);
            validate_control_source(&control_fields).unwrap();
            let id = map.tags.iter().find(|tag| tag.class == "ctrl" && tag.path.replace('\\', "/") == kit.kit.control_tag_path).unwrap().id;
            let (_, model) = render::preview_owned_object_model(&parent, &map.sha256, &map, id).unwrap();
            let offset = render::upright_model_base_offset(&model).unwrap();
            let points = (-9..=9).flat_map(|x| (-9..=9).map(move |y|
                [existing[0]+x as f32*0.4, existing[1]+y as f32*0.4, existing[2]+0.8]))
                .filter(|point| volume.contains([point[0], point[1], existing[2]])
                    && (point[0]-existing[0]).hypot(point[1]-existing[1]) >= 1.)
                .collect::<Vec<_>>();
            let surveyed = maps::bsp_point_locations(&parent, &map, &points, Some(2.)).unwrap();
            let position = surveyed.iter().filter_map(|row| {
                if row.bsps != [hub.bsp_index] { return None; }
                let floor = row.ground.iter().find(|ground| ground.bsp == hub.bsp_index)?.z;
                let point = [row.point[0], row.point[1], floor+offset];
                let away_from_spawn = |start: &maps::NativeRegionStart| start.bsp_index != hub.bsp_index as i16
                    || (point[0]-start.position[0]).hypot(point[1]-start.position[1]) >= 0.8;
                (volume.contains(point) && !volumes.iter().any(|volume| volume.name.starts_with("bsp")
                    && volume.geometry.as_ref().is_some_and(|geometry| geometry.contains(point)))
                    && starts.iter().all(away_from_spawn)).then_some(point)
            }).min_by(|a,b| {
                let distance = |p: &[f32;3]| (p[0]-existing[0]).hypot(p[1]-existing[1]);
                distance(a).total_cmp(&distance(b))
            }).unwrap_or_else(|| panic!("No supported deployment position in {}", hub.name));
            let service = NativeFactionService { faction: kit.kit.faction.clone(), service: "deploy".into(),
                control_tag_path: kit.kit.control_tag_path.clone(), position, rotation_radians: kit.kit.rotation_radians };
            let wrong_hub = NativeFactionService { position: original_kits[1-index].kit.position, ..service.clone() };
            assert!(service_arguments(&tags, &scenario, &source, &wrong_hub).is_err());
            let operation = Operation::FactionService { service: service.clone(), source_sha256: sha() };
            run("invader-edit", &operation.arguments_with_fields(&tags, "scnr", &scenario, &source).unwrap());
            let next = list();
            assert_eq!(reviewed_difference(&source, &next, &operation).unwrap().len(), 1);
            assert!(service_arguments(&tags, &scenario, &next, &service).is_err());
            source = next;
            authored.push(service);
        }


        let covenant = &volumes[hubs[1].volume_index].geometry.as_ref().unwrap();
        let bsp = hubs[1].bsp_index;
        let template_index = hubs[1].start_indices[0];
        let template = &starts[template_index];
        let base = template.position;
        let (collision, _) = maps::collision_source(&parent, &map).unwrap();
        let clearance = crate::bsp_clearance::RouteChecker::for_part(&collision, bsp as usize).unwrap();
        let points = (-8..=8).flat_map(|x|(-8..=8).map(move |y|[base[0]+x as f32*0.32,base[1]+y as f32*0.32,base[2]+0.6]))
            .filter(|point| covenant.contains(*point)).collect::<Vec<_>>();
        let mut placements = maps::bsp_point_locations(&parent,&map,&points,Some(1.6)).unwrap();
        placements.sort_by(|a,b| {
            let distance = |point: [f32; 3]|(point[0]-base[0]).hypot(point[1]-base[1]);
            distance(a.point).total_cmp(&distance(b.point))
        });
        let mut new_starts = Vec::new();
        for row in placements {
            if row.bsps != [bsp] { continue; }
            let Some(floor)=row.ground.iter().find(|ground| ground.bsp==bsp) else { continue };
            let position = [row.point[0], row.point[1], floor.z+0.06];
            let separated = |other: [f32;3]| (position[0]-other[0]).hypot(position[1]-other[1])>=0.82;
            if !covenant.contains(position) || (position[2]-base[2]).abs()>0.65
                || !starts.iter().filter(|start|start.bsp_index==bsp as i16).all(|start| separated(start.position))
                || !authored.iter().all(|service| separated(service.position))
                || !original_kits.iter().all(|kit| separated(kit.kit.position))
                || !new_starts.iter().copied().all(separated)
                || clearance.verify_start(position.map(f64::from)).is_err()
            { continue; }
            let operation=Operation::PlayerStartPosition {index:(starts.len()+new_starts.len()) as u16,
                copy_from:Some(template_index as u16),position,facing_radians:template.facing,source_sha256:sha()};
            assert!(operation.check_player_start_capacity(609).is_err());
            operation.check_player_start_capacity(map.header.version).unwrap();
            run("invader-edit",&operation.arguments_with_fields(&tags,"scnr",&scenario,&source).unwrap());
            let next=list();
            reviewed_difference(&source,&next,&operation).unwrap();
            source=next;
            new_starts.push(position);
            if new_starts.len()==5 { break; }
        }
        assert_eq!(new_starts.len(),5,"Covenant hub needs six reviewed starts");
        let output = tags.parent().unwrap().join("reviewed-world-services");
        std::fs::create_dir(&output).unwrap();
        run("invader-build", &["-t".into(), tags.to_string_lossy().into_owned(), "-g".into(), "mcc-cea".into(),
            "-T".into(), "67108864".into(), "-m".into(), output.to_string_lossy().into_owned(),
            "--resource-usage".into(), "none".into(), scenario.strip_suffix(".scenario").unwrap().into()]);
        let cache = output.join("gsmegaroad.map");
        let built = maps::inspect_map(&cache, None).unwrap();
        let reviewed = megaworld_hub_starts(&cache, &built).unwrap().unwrap();
        let actual_starts = maps::scenario_region_starts(&cache, &built).unwrap();
        assert_eq!(actual_starts.len(), starts.len()+new_starts.len());
        assert!(starts.iter().zip(&actual_starts).all(|(a,b)| (a.position,a.facing,a.bsp_index,a.team_index,a.spawn_types)
            == (b.position,b.facing,b.bsp_index,b.team_index,b.spawn_types)));
        for (index, service) in authored.iter().enumerate() {
            let result = &reviewed[index];
            assert_eq!(result.bsp_index, hubs[index].bsp_index);
            assert_eq!(result.terminal_index, hubs[index].terminal_index);
            if index==0 { assert_eq!(result.start_indices,hubs[0].start_indices); }
            else { assert!(result.start_indices.len()>=6); assert!(result.start_indices.ends_with(&(starts.len()..actual_starts.len()).collect::<Vec<_>>())); }
            assert_eq!(result.services.len(), 1);
            assert_eq!(result.services[0].service, "deploy");
            assert_eq!(result.services[0].control_index, 2+index);
            assert!(!service.position.iter().any(|v| !v.is_finite()));
        }
        for (observed,expected) in actual_starts[starts.len()..].iter().zip(&new_starts) {
            assert!(positions_close(observed.position,*expected));
            assert_eq!((observed.bsp_index,observed.team_index,observed.spawn_types),(template.bsp_index,template.team_index,template.spawn_types));
        }
        let actual_object = built.objects.iter().find(|row| row.id == original_object.id).unwrap();
        assert!(positions_close(actual_object.position,relocated));
        assert_eq!(actual_object.rotation,original_object.rotation);
        let raw=std::fs::read(&cache).unwrap();
        let offset=actual_object.source_offset.unwrap()+24;
        assert_eq!(u16::from_le_bytes(raw[offset..offset+2].try_into().unwrap()),1<<2);
        verify_cache(&original_kits, &cache, &built).unwrap();
        assert_eq!(run("invader-info", &["-T".into(),"crc32_mismatched".into(),cache.to_string_lossy().into_owned()]).trim(), "0");

        let independent = output.join("readback");
        std::fs::create_dir(&independent).unwrap();
        let control = format!("{}.device_control", authored[0].control_tag_path.replace('/', "\\"));
        run("invader-extract", &["-n".into(),"-s".into(),scenario.replace('/', "\\"),"-s".into(),control.clone(),
            "-t".into(),independent.to_string_lossy().into_owned(),cache.to_string_lossy().into_owned()]);
        let compiled_control = independent.join(crate::safe_relative(&control).unwrap());
        assert!(compiled_control.is_file());
        for hub in &reviewed {
            let index = hub.services[0].control_index;
            let trigger = read(&independent, "-G", "triggers_when", &control);
            let off = read(&independent, "-G", &format!("controls[{index}].device_flags.initially_off"), &scenario);
            verify_control_values(&trigger, &off).unwrap();
        }
        let previous_switches = maps::scenario_bsp_transitions(&parent, &map).unwrap();
        let new_switches = maps::scenario_bsp_transitions(&cache, &built).unwrap();
        assert_eq!(previous_switches.bsp_tag_paths, new_switches.bsp_tag_paths);
        assert_eq!(serde_json::to_value(previous_switches.transitions).unwrap(), serde_json::to_value(new_switches.transitions).unwrap());
        assert_eq!(map.mesh.indices, built.mesh.indices);
        assert_eq!(map.mesh.positions, built.mesh.positions);
        assert_eq!(maps::hash_file(&parent).unwrap(), map.sha256);
        crate::project::atomic_write(&output.join("service-review.json"), &serde_json::to_vec_pretty(&serde_json::json!({
            "sourceSha256": map.sha256, "cacheSha256": built.sha256, "cacheVersion": built.header.version,
            "scenarioType": built.header.scenario_type, "scenarioSourceSha256": sha(), "hubs": reviewed,
            "authored": authored, "bspCount":new_switches.bsp_count,"startCount":actual_starts.len(),"extractionPlayable": false,
            "derelictRepair":placement_receipt,"acceptedDerelictComponent":repaired.sha256,"newCovenantStarts":new_starts
        })).unwrap(), false).unwrap();
    }

    #[test]
    #[ignore = "Requires isolated native tags for the exact 19-region hubs and the verified Be Native assets"]
    fn megaworld_faction_terminals_and_player_bodies_compile() {
        use std::path::PathBuf;
        let work = PathBuf::from(std::env::var_os("SPARK_BUILD_WORKSPACE").unwrap());
        let tags = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_TAGS").unwrap());
        let be_tags = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_BE_TAGS").unwrap());
        let invader = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_INVADER").unwrap());
        let world = PathBuf::from(std::env::var_os("SPARK_NATIVE_MEGAWORLD_CACHE").unwrap());
        let be = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_CACHE").unwrap());
        assert!(tags.canonicalize().unwrap().starts_with(work.canonicalize().unwrap()));
        let world_map = crate::maps::inspect_map(&world, None).unwrap();
        let be_map = crate::maps::inspect_map(&be, None).unwrap();
        assert_eq!(world_map.sha256, "ddf7e4cb8aadf81da90ef7a44452bd4fbd879fffdcc77bab3474c028fc55d094");
        assert_eq!(be_map.sha256, "78ddeb4836784622425060401e877bd53a0ccfd1243acc8ceca4a8b7d75035d5");
        let run = |tool: &str, args: &[String]| {
            let result = std::process::Command::new(invader.join(format!("{tool}.exe"))).args(args).output().unwrap();
            assert!(result.status.success(), "{tool}: {}", String::from_utf8_lossy(&result.stderr).chars().take(2500).collect::<String>());
            String::from_utf8(result.stdout).unwrap()
        };
        let list = |root: &Path, tag: &str| run("invader-edit", &["-t".into(), root.to_string_lossy().into_owned(), "-L".into(), tag.into()]);
        let scenario = format!("{}.scenario", world_map.scenario_path.replace('\\', "/"));
        let mut before = list(&tags, &scenario);
        let be_fields = list(&be_tags, &format!("{}.scenario", be_map.scenario_path));
        let be_kits = snapshots(&be_fields).unwrap();
        let parents = megaworld_hub_starts(&world, &world_map).unwrap().unwrap();
        let starts = crate::maps::scenario_region_starts(&world, &world_map).unwrap();
        let expected_bsps = [0u16, 10];
        let sha = || crate::maps::hash_file(&tags.join(&scenario)).unwrap();
        let orient = |[x, y, z]: [f32; 3], half: f32, under: f32, height: f32| crate::maps::ScenarioLogicVolumeGeometry {
            forward: [1.,0.,0.], up: [0.,0.,1.],
            corner: [x-half, y-half, z-under], dimensions: [2.*half, 2.*half, height],
        };
        let original_volumes = crate::maps::scenario_volume_readback(&world, &world_map).unwrap();
        let pads: [(&str, u16, [f32; 3]); 4] = [
            ("pelican_return", 0, [55.361767, 34.424126, -21.07504]),
            ("extraction_pelican_zone", 0, [75.36177, 34.424126, -21.07504]),
            ("spirit_return", 10, [1315.9579, 567.08417, -15.704296]),
            ("extraction_spirit_zone", 10, [1390.3234, 523.0836, -15.770383]),
        ];
        let mut kits = Vec::new();
        let mut anchors = Vec::new();
        for (index, faction) in ["unsc", "covenant"].into_iter().enumerate() {
            let source = be_kits.iter().find(|row| row.kit.faction == faction).unwrap();
            let mut kit = source.kit.clone();
            let control = be_map.tags.iter().find(|tag| tag.class == "ctrl"
                && tag.path.replace('\\', "/")==kit.control_tag_path).unwrap();
            let (_, mesh) = crate::render::preview_owned_object_model(&be, &be_map.sha256, &be_map, control.id).unwrap();
            let offset = crate::render::upright_model_base_offset(&mesh).unwrap();
            let bsp = expected_bsps[index];
            let home = pads[index*2].2;
            let mut choices = if index == 0 { parents[0].start_indices.clone() } else {
                starts.iter().enumerate().filter_map(|(row, start)| (start.bsp_index == bsp as i16).then_some(row)).collect()
            };
            choices.sort_by(|left, right| {
                let distance = |row: usize| (starts[row].position[0]-home[0]).hypot(starts[row].position[1]-home[1]);
                distance(*left).total_cmp(&distance(*right))
            });
            // Anchor a hub only where the actual start and a separate terminal
            // footprint can both use the same native region.
            let points = choices.iter().flat_map(|row| {
                let [x,y,z] = starts[*row].position;
                [[x,y,z+0.05], [x-0.95,y+0.95,z+1.5], [x+0.95,y+0.95,z+1.5],
                    [x-0.95,y-0.95,z+1.5], [x+0.95,y-0.95,z+1.5]]
            }).collect::<Vec<_>>();
            let reviewed = crate::maps::bsp_point_locations(&world, &world_map, &points, Some(2.)).unwrap();
            let (anchor, position) = choices.iter().copied().zip(reviewed.chunks_exact(5)).find_map(|(row, samples)| {
                let start = &samples[0];
                if start.bsps != [bsp] || !start.supports.iter().any(|floor| floor.bsp == bsp) { return None; }
                let hub = if index == 0 {
                    original_volumes[parents[0].volume_index].geometry.clone().unwrap()
                } else {
                    orient(starts[row].position, 1.4, 0.25, 2.5)
                };
                samples[1..].iter().find_map(|sample| {
                    if sample.bsps != [bsp] { return None; }
                    let ground = sample.ground.iter().find(|item| item.bsp == bsp)?;
                    let point = [sample.point[0], sample.point[1], ground.z + offset];
                    let clear = starts.iter().filter(|start| start.bsp_index == bsp as i16)
                        .all(|start| (start.position[0]-point[0]).hypot(start.position[1]-point[1]) >= 0.75);
                    (clear && hub.contains(point)).then_some((row, point))
                })
            }).unwrap_or_else(|| panic!("No supported {faction} start and terminal footprint in BSP {bsp}"));
            kit.position = position;
            kit.rotation_radians = [starts[anchor].facing, 0., 0.];
            anchors.push(anchor);
            kits.push(kit);
        }
        let covenant = orient(starts[anchors[1]].position, 1.4, 0.25, 2.5);
        let mut authored = vec![(parents[1].volume_index, MEGAWORLD_HUBS[1], covenant.clone(), false)];
        for (index, (name, _, center)) in pads.iter().enumerate() {
            authored.push((original_volumes.len()+index, name, orient(*center, 1.8, 0.15, 4.), true));
        }
        for (index, name, geometry, append) in &authored {
            let operation = Operation::TriggerVolume { append: *append, index: *index as u16,
                name: name.to_string(), geometry: geometry.clone(), source_sha256: sha() };
            run("invader-edit", &operation.arguments_with_fields(&tags, "scnr", &scenario, &before).unwrap());
            let next = list(&tags, &scenario);
            reviewed_difference(&before, &next, &operation).unwrap();
            before = next;
        }
        let append = Operation::FactionKits { kits, replace_existing_profiles: false, source_sha256: sha() };
        run("invader-edit", &append.arguments_with_fields(&tags, "scnr", &scenario, &before).unwrap());
        let mut source = list(&tags, &scenario);
        reviewed_difference(&before, &source, &append).unwrap();
        for (faction, biped) in [
            ("unsc", "characters/cyborg_mp/cyborg_mp"),
            ("covenant", "gs_assets_04f1039aa23e4ef98e06328f629bf34a/characters/elite/elite_gs_player_covenant"),
        ] {
            let recipe = Operation::FactionBody {
                body: NativeFactionBody { faction: faction.into(), biped_tag_path: biped.into(),
                    permutation: -1, include_first_person_arms: false, use_player_physics: false },
                replace_existing: false, source_sha256: sha(),
            };
            run("invader-edit", &recipe.arguments_with_fields(&tags, "scnr", &scenario, &source).unwrap());
            let edited = list(&tags, &scenario);
            reviewed_difference(&source, &edited, &recipe).unwrap();
            source = edited;
        }
        let output = tags.parent().unwrap().join("reviewed-world-factions");
        std::fs::create_dir(&output).unwrap();
        run("invader-build", &["-t".into(), tags.to_string_lossy().into_owned(), "-g".into(), "mcc-cea".into(),
            "-T".into(), "67108864".into(), "-m".into(), output.to_string_lossy().into_owned(),
            "--resource-usage".into(), "none".into(), scenario.strip_suffix(".scenario").unwrap().into()]);
        let cache = output.join("gsmegaroad.map");
        let built = crate::maps::inspect_map(&cache, None).unwrap();
        let bindings = snapshots(&source).unwrap();
        let hubs = megaworld_hub_starts(&cache, &built).unwrap().unwrap();
        assert_eq!(hubs.each_ref().map(|hub| hub.bsp_index), expected_bsps);
        let final_volumes = crate::maps::scenario_volume_readback(&cache, &built).unwrap();
        assert_eq!(final_volumes.len(), original_volumes.len() + 4);
        for (row, old) in original_volumes.iter().enumerate().filter(|(i, _)| *i != parents[1].volume_index) {
            assert_eq!(&final_volumes[row], old);
        }
        for (index, name, geometry, _) in &authored {
            let compiled = &final_volumes[*index];
            assert_eq!(compiled.name, *name);
            assert!(volume_geometry_close(compiled.geometry.as_ref().unwrap(), geometry));
        }
        let review_points = pads.map(|(_, _, [x,y,z])| [x,y,z+0.25]);
        let reviewed = crate::maps::bsp_point_locations(&cache, &built, &review_points, Some(2.)).unwrap();
        for ((_, bsp, _), location) in pads.iter().zip(&reviewed) {
            assert_eq!(location.bsps, [*bsp]);
            assert!(location.ground.iter().any(|ground| ground.bsp == *bsp));
        }
        let active_starts = crate::maps::scenario_region_starts(&cache, &built).unwrap();
        assert_eq!(active_starts.len(), starts.len());
        assert!(starts.iter().zip(active_starts).all(|(a,b)| (a.position, a.facing, a.bsp_index, a.team_index, a.spawn_types)
            == (b.position, b.facing, b.bsp_index, b.team_index, b.spawn_types)));
        verify_cache(&bindings, &cache, &built).unwrap();
        assert_eq!(bindings.len(), 2);
        let crc = run("invader-info", &["-T".into(), "crc32_mismatched".into(), cache.to_string_lossy().into_owned()]);
        assert_eq!(crc.trim(), "0");
        let original_switches = crate::maps::scenario_bsp_transitions(&world, &world_map).unwrap();
        let actual_switches = crate::maps::scenario_bsp_transitions(&cache, &built).unwrap();
        assert_eq!(original_switches.bsp_tag_paths, actual_switches.bsp_tag_paths);
        assert_eq!(serde_json::to_value(&original_switches.transitions).unwrap(), serde_json::to_value(&actual_switches.transitions).unwrap());
        assert_eq!(world_map.mesh.indices, built.mesh.indices);
        assert_eq!(world_map.mesh.positions, built.mesh.positions);
        assert_eq!(crate::maps::hash_file(&world).unwrap(), world_map.sha256);
        assert_eq!(crate::maps::hash_file(&be).unwrap(), be_map.sha256);
        crate::project::atomic_write(&output.join("faction-review.json"), &serde_json::to_vec_pretty(&serde_json::json!({
            "sourceSha256": world_map.sha256, "assetSourceSha256": be_map.sha256,
            "cacheSha256": built.sha256, "cacheVersion": built.header.version, "scenarioType": built.header.scenario_type,
            "extractionPlayable": false, "hubs": hubs, "factions": bindings, "transferSites": pads,
        })).unwrap(), false).unwrap();
        eprintln!("Nineteen-region native faction controls and bodies: {}", built.sha256);
    }

    #[test]
    #[ignore = "Read-only regression against the retained MegaWorld Win64 faction fixture"]
    fn native_trigger_membership_matches_megaworld_win64_readback() {
        let path = std::path::PathBuf::from(std::env::var_os("SPARK_NATIVE_MEGAWORLD_CACHE").unwrap());
        let map = crate::maps::inspect_map(&path, None).unwrap();
        assert_eq!(map.sha256, "84c955d34ad5869d4119c571aac87ce73a6d244e0ced1c1f5b5f97bd1d930067");
        let [unsc, covenant] = megaworld_hub_starts(&path, &map).unwrap().unwrap();
        assert_eq!(unsc.bsp_index, 0);
        assert_eq!(unsc.start_indices, [0, 2, 18, 20, 36, 38]);
        assert_eq!(covenant.bsp_index, 10);
        assert_eq!(covenant.start_indices, [426, 427, 450, 563, 564, 565, 566, 567]);
    }

    #[test]
    #[ignore = "Read-only survey of the verified retained MegaWorld faction cache"]
    fn megaworld_faction_aircraft_sites_have_playable_support() {
        let path = std::path::PathBuf::from(std::env::var_os("SPARK_NATIVE_MEGAWORLD_CACHE").unwrap());
        let map = crate::maps::inspect_map(&path, None).unwrap();
        assert_eq!(map.sha256, "aa75da0f92a350919d287be6e7247025dfc7f400b4afc081f4a4388ac254e734");
        let hubs = megaworld_hub_starts(&path, &map).unwrap().unwrap();
        let logic = crate::maps::scenario_logic_readback(&path, &map).unwrap();
        let starts = crate::maps::scenario_region_starts(&path, &map).unwrap();
        let hub_volumes = regional_faction_hubs(&logic.volumes).unwrap().unwrap();
        let surveyed = hubs.iter().map(|hub| {
            let index = hub.terminal_index.expect("Reviewed native terminal");
            let terminal = logic.devices.iter().find(|device| device.class == "ctrl" && device.index == index).unwrap();
            (hub.bsp_index, terminal.position, hub.name.as_str())
        }).chain([(10, starts[426].position, "Ice Fields alternative")]);
        for (bsp, anchor, label) in surveyed {
            let mut selected = Vec::new();
            for distances in [[6., 9., 12., 15.], [24., 32., 42., 56.]] {
                let mut centers = distances.into_iter().flat_map(|distance| (0..16).map(move |direction| {
                    let angle = direction as f32 * std::f32::consts::TAU / 16.;
                    [anchor[0] + distance * angle.cos(),
                        anchor[1] + distance * angle.sin(), anchor[2] + 5.]
                })).collect::<Vec<_>>();
                if bsp == 10 && distances[0] >= 24. {
                    // Follow Ice Fields' native elevations across the whole
                    // region. A ring at the hub's height misses lower terrain.
                    centers.extend(starts.iter().filter(|start| start.bsp_index == 10)
                        .flat_map(|start| [[-5.,0.], [5.,0.], [0.,-5.], [0.,5.]]
                            .map(|[x, y]| [start.position[0]+x, start.position[1]+y, start.position[2]+5.]))
                        .filter(|point| (point[0]-anchor[0]).hypot(point[1]-anchor[1]) >= 24.));
                }
                let mut sites = Vec::new();
                for group in centers.chunks(100) {
                    let samples = group.iter().flat_map(|[x,y,z]| {
                    [-1.8, 0., 1.8].into_iter().flat_map(move |dx| {
                        [-1.8, 0., 1.8].map(|dy| [x+dx, y+dy, *z])
                    })
                }).collect::<Vec<_>>();
                let read = crate::maps::bsp_point_locations(&path, &map, &samples, Some(12.)).unwrap();
                let expected_bsp = bsp;
                sites.extend(group.iter().copied().zip(read.chunks_exact(9)).filter_map(|([x,y,_], rows)| {
                    let mut heights = Vec::new();
                    for row in rows {
                        if row.bsps != [expected_bsp] { return None; }
                        heights.push(row.ground.iter().find(|ground| ground.bsp == expected_bsp)?.z);
                    }
                    let low = heights.iter().copied().fold(f32::INFINITY, f32::min);
                    let high = heights.iter().copied().fold(f32::NEG_INFINITY, f32::max);
                    let point = [x,y,heights[4]];
                    if high-low > 0.12 || hub_volumes.iter().any(|h| h.contains(point))
                        || starts.iter().any(|start| start.bsp_index == expected_bsp as i16
                            && (start.position[0]-x).hypot(start.position[1]-y) < 3.0)
                    {
                        return None;
                    }
                    Some((point, high-low))
                    }));
                }
                selected.push(sites.first().copied());
            }
            eprintln!("{label}, BSP {bsp}, candidate home and field centers with floor relief: {selected:?}");
            if bsp != 6 {
                assert!(selected.iter().all(Option::is_some), "{label} needs a supported home and field survey site");
            }
        }
        assert_eq!(crate::maps::hash_file(&path).unwrap(), map.sha256);
    }

    #[test]
    fn faction_body_uses_signed_native_selection_and_requires_a_matching_kit() {
        let body = NativeFactionBody { faction: "covenant".into(), biped_tag_path: "characters/grunt/grunt".into(), permutation: -1, include_first_person_arms: false, use_player_physics:false };
        let operation = Operation::FactionBody { body: body.clone(), replace_existing: false, source_sha256: "a".repeat(64) };
        let serialized = serde_json::to_value(&operation).unwrap();
        assert_eq!(serialized["body"]["permutation"], -1);
        assert_eq!(serde_json::from_value::<Operation>(serialized).unwrap(), operation);
        operation.validate("scnr", "test.scenario").unwrap();
        assert!(body_arguments(Path::new("owned"), "test.scenario", &before(), &body, false).is_err());
        assert!(NativeFactionBody { permutation: -2, ..body.clone() }.validate().is_err());
        assert!(NativeFactionBody { biped_tag_path: "../grunt".into(), ..body }.validate().is_err());
    }

    #[test]
    fn faction_arms_require_the_exact_carrier_model_and_each_weapon_graph_node() {
        let body = NativeFactionBody {
            faction: "covenant".into(), biped_tag_path: "owned/characters/elite".into(),
            permutation: -1, include_first_person_arms: true, use_player_physics:false,
        };
        let profile = kit().profile;
        let review = |weapon_node: &str, carrier_model: &str| verify_arms_source(&body, &profile, |tag| {
            Ok(match tag {
                "owned/characters/elite_fp.scenery" => format!("model ({carrier_model}.gbxmodel) dependency"),
                "owned/characters/elite_fp.gbxmodel" => "nodes[1] array\n    nodes[0] struct\n        name (bip01 r hand) string".into(),
                "weapons/rifle.weapon" => "first_person_animations (weapons/rifle/fp.model_animations) dependency".into(),
                "weapons/rifle/fp.model_animations" => format!(
                    "nodes[1] array\n    nodes[0] struct\n        name ({weapon_node}) string"
                ),
                _ => return invalid("Unexpected native field lookup"),
            })
        });
        assert_eq!(review("bip01 r hand", "owned/characters/elite_fp").unwrap(), ["weapons/rifle.weapon"]);
        assert!(review("bip01 left hand", "owned/characters/elite_fp").unwrap_err().to_string().contains("bip01 r hand"));
        assert!(review("bip01 r hand", "owned/characters/other").unwrap_err().to_string().contains("must point"));
        let palette = "scenery_palette[1] array\n    scenery_palette[0] struct\n        name (owned/characters/elite_fp.scenery) dependency";
        assert_eq!(arms_palette_index(palette, &body.biped_tag_path).unwrap(), (0, true));
        assert_eq!(arms_palette_index(palette, "owned/characters/other").unwrap(), (1, false));
    }
    #[test]
    #[ignore = "Requires a disposable Black Echo tag tree and legally sourced Elite dependencies"]
    fn replace_faction_body_and_read_back_native_cache() {
        use std::path::PathBuf;
        use std::process::Command;

        let root = PathBuf::from(std::env::var_os("SPARK_BUILD_WORKSPACE").unwrap());
        let tags = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_TAGS").unwrap());
        assert!(tags.canonicalize().unwrap().starts_with(root.canonicalize().unwrap()));
        let invader = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_INVADER").unwrap());
        let cache = tags.parent().unwrap().join("elite.map");
        assert!(!cache.exists(), "The native test must write fresh output");
        let scenario = std::env::var("SPARK_FACTION_QA_SCENARIO").unwrap();
        let run = |tool: &str, args: &[String]| {
            let result = Command::new(invader.join(format!("{tool}.exe")))
                .args(args).output().unwrap();
            assert!(result.status.success(), "{tool}: {}", String::from_utf8_lossy(&result.stderr));
            String::from_utf8(result.stdout).unwrap()
        };

        let donor = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_DONOR").unwrap());
        let elite = format!("{}/characters/elite/elite", std::env::var("SPARK_FACTION_QA_NAMESPACE").unwrap());
        assert!(donor.canonicalize().unwrap().starts_with(root.canonicalize().unwrap()));
        let cancel = std::sync::atomic::AtomicBool::new(false);
        let runner = crate::build::Runner { id: "elite-body", project: "native-faction-qa",
            cancel: &cancel, event: &|_| {} };
        let inventory = crate::tool_transaction::inventory(&donor).unwrap().into_iter()
            .map(|(path, hash)| (path.replace(char::from(92), "/"), hash)).collect();
        let converted = crate::native_staging::convert_imported_pc_models(&donor, &inventory,
            &invader.join("invader-convert.exe"), &invader.join("invader-refactor.exe"),
            &invader.join("invader-edit.exe"), &runner, tags.parent().unwrap()).unwrap();
        assert!(converted.iter().any(|model| model.output == format!("{elite}.gbxmodel")));
        let tags_arg = tags.to_str().unwrap();
        let read = || run("invader-edit", &["-t".into(), tags_arg.into(), "-L".into(), scenario.clone()]);
        let before = read();
        let snapshots = super::snapshots(&before).unwrap();
        let old_body = snapshots.iter().find(|row| row.kit.faction == "covenant")
            .unwrap().body.as_ref().unwrap();
        assert!(old_body.biped_tag_path.contains("grunt"));
        let body = NativeFactionBody {
            faction: "covenant".into(),
            biped_tag_path: elite.clone(),
            permutation: old_body.permutation,
            include_first_person_arms: false, use_player_physics:false,
        };
        assert!(body_arguments(&tags, &scenario, &before, &body, false).is_err());
        run("invader-edit", &body_arguments(&tags, &scenario, &before, &body, true).unwrap());
        let after = read();
        review_body(&before, &after, &body, true).unwrap();
        assert!(body_arguments(&tags, &scenario, &after, &body, true).is_err());
        let expected = super::snapshots(&after).unwrap();

        let banks = std::env::var("SPARK_FACTION_QA_BANKS").unwrap();
        run("invader-build", &[
            "-g".into(), "gbx-custom".into(), "-t".into(), tags_arg.into(), "-m".into(), banks,
            "-t".into(), donor.to_str().unwrap().into(), "-o".into(), cache.to_str().unwrap().into(),
            scenario.strip_suffix(".scenario").unwrap().into(),
        ]);
        let map = crate::maps::inspect_map(&cache, None).unwrap();
        verify_cache(&expected, &cache, &map).unwrap();
        let input = PathBuf::from(std::env::var_os("SPARK_FACTION_QA_PARENT").unwrap());
        let original = crate::maps::inspect_map(&input, None).unwrap();
        assert!(!original.scripts.is_empty(), "The baseline needs real HaloScript");
        let scripts = |readback: &crate::maps::MapInspection| readback.scripts.iter()
            .map(|script| (script.name.clone(), script.script_type, script.return_type)).collect::<Vec<_>>();
        assert_eq!(scripts(&original), scripts(&map), "Preserve original native script indices");
        let recovered = tags.parent().unwrap().join("independent");
        std::fs::create_dir(&recovered).unwrap();
        run("invader-extract", &["-t".into(), recovered.to_str().unwrap().into(), "-s".into(),
            scenario.clone(), cache.to_str().unwrap().into()]);
        let names = |root: &Path| run("invader-edit", &["-t".into(), root.to_str().unwrap().into(),
            "-G".into(), "scripts[*].name".into(), "-G".into(), "globals[*].name".into(), scenario.clone()]);
        assert_eq!(names(&tags), names(&recovered), "Independent script/global name and order readback");
        assert!(map.tags.iter().any(|tag| tag.path.replace(char::from(92), "/") == elite
            && tag.class == "bipd"));
        println!("Elite CE609 {} {}", std::fs::metadata(&cache).unwrap().len(),
            map.sha256);
    }
    fn before() -> String {
        let mut fields="object_names[1] array\n    object_names[0] struct\n        name (original) string\ncontrols[0] array\ncontrol_palette[0] array\ndevice_groups[0] array\nplayer_starting_profile[0] array\nmachines[0] array\ntrigger_volumes[2] array\n".replace("\\n","\n");
        for (index, name, x) in [(0, "extraction_return", 0), (1, "extraction_zone", 20)] {
            fields.push_str(&format!("    trigger_volumes[{index}] struct\n        type enum\n            fixed enum value\n            rotational (*) enum value\n        name ({name}) tagstring\n        rotation_vector_forward (1,0,0) vector3d\n        rotation_vector_up (0,0,1) vector3d\n        starting_corner ({x},0,0) point3d\n        ending_corner_offset (10,10,10) vector3d\n"));
        }
        fields
    }
    #[test]
    fn squad_terminals_append_isolated_gates_without_profiles_and_refuse_unsafe_source() {
        let first = NativeSquadTerminal {
            number: 1,
            faction: None,
            control_tag_path: "devices/terminal".into(),
            position: [1., 1., 1.],
            rotation_radians: [0.; 3],
            readiness: false,
        };
        let second = NativeSquadTerminal {
            number: 2,
            readiness: true,
            ..first.clone()
        };
        let fields = before();
        let args = squad_arguments(
            Path::new("owned"),
            "test.scenario",
            &fields,
            &[first.clone(), second.clone()],
        )
        .unwrap();
        assert!(!args
            .iter()
            .any(|arg| arg.starts_with("player_starting_profile")));
        for pair in [
            ["object_names[1].name", "extraction_squad_01"],
            ["object_names[2].name", "extraction_squad_02"],
            ["device_groups[4].name", "extraction_squad_02_ready"],
            ["device_groups[4].initial_value", "0"],
            ["controls[1].power_group", "2"],
            ["controls[1].position_group", "3"],
        ] {
            assert!(args.windows(2).any(|w| w == pair));
        }
        assert!(squad_arguments(
            Path::new("owned"),
            "test.scenario",
            &fields,
            &[first.clone(), first.clone()]
        )
        .is_err());
        assert!(squad_arguments(
            Path::new("owned"),
            "test.scenario",
            &fields.replace("name (original)", "name (Extraction_Squad_01)"),
            &[first.clone()]
        )
        .is_err());
        assert!(squad_arguments(
            Path::new("owned"),
            "test.scenario",
            &fields.replace("controls[0] array", "controls[100] array"),
            &[first.clone()]
        )
        .is_err());
        for mut bad in [first.clone(), first.clone(), first.clone(), first.clone()]
            .into_iter()
            .enumerate()
        {
            match bad.0 {
                0 => bad.1.number = 23,
                1 => bad.1.position = [25., 1., 1.],
                2 => bad.1.control_tag_path = "../original".into(),
                _ => bad.1.rotation_radians[0] = f32::NAN,
            };
            assert!(
                squad_arguments(Path::new("owned"), "test.scenario", &fields, &[bad.1]).is_err()
            );
        }
        assert_eq!(fields, before(), "Review never mutates the caller's source");
    }
    #[test]
    fn actual_empty_native_dependencies_are_distinct_from_missing_or_duplicated_fields() {
        assert_eq!(
            native_dependency_path(
                "secondary_weapon     dependency",
                "secondary_weapon",
                "weapon"
            )
            .unwrap(),
            None
        );
        for source in [
            "",
            "secondary_weapon int16",
            "secondary_weapon dependency\nsecondary_weapon (weapons/rifle.weapon) dependency",
            "secondary_weapon dependency\nsecondary_weapon dependency",
        ] {
            assert!(native_dependency_path(source, "secondary_weapon", "weapon").is_err());
        }
    }
    #[test]
    fn equipment_profiles_reuse_writer_without_weakening_spawn_profiles() {
        let mut value = kit();
        let args =
            crate::firefight::native_equipment_profile_arguments(&value.profile, 1, &value.name())
                .unwrap();
        assert!(args
            .windows(2)
            .any(|w| w == ["player_starting_profile[1].starting_health_modifier", "0"]));
        assert!(crate::firefight::native_player_profile_arguments(
            &value.profile,
            1,
            "normal_start"
        )
        .is_err());
        for health in [0.1, f32::NAN] {
            value.profile.health = health;
            assert!(value.validate().is_err());
        }
        value = kit();
        value.profile.secondary_loaded = 1;
        assert!(value.validate().is_err());
        value = kit();
        value.profile.secondary_weapon = Some(value.profile.primary_weapon.clone());
        assert!(value.validate().is_err());
    }
    #[test]
    fn append_requires_real_hub_unique_names_and_native_capacity() {
        let value = kit();
        let source = before();
        let args = arguments(
            Path::new("owned"),
            "level.scenario",
            &source,
            &[value.clone()],
        )
        .unwrap();
        assert!(args.windows(3).any(|w| w == ["-I", "controls", "1"]));
        assert!(args.windows(2).any(|w| w == ["controls[0].name", "1"]));
        for changed in [
            source.replace("name (original)", "name (Extraction_UNSC)"),
            source.replace("name (extraction_zone)", "name (extraction_return)"),
            source.replace("device_groups[0] array", "device_groups[128] array"),
            source.replace("starting_corner (0,0,0)", "starting_corner (5,5,5)"),
        ] {
            assert!(arguments(
                Path::new("owned"),
                "level.scenario",
                &changed,
                &[value.clone()]
            )
            .is_err());
        }
        assert!(validate_batch(&[value.clone(), value.clone()]).is_err());
        let mut outside = value.clone();
        outside.position = [30., 1., 1.];
        assert!(arguments(Path::new("owned"), "level.scenario", &source, &[outside]).is_err());
        let mut unsafe_tag = value;
        unsafe_tag.control_tag_path = "../original".into();
        assert!(unsafe_tag.validate().is_err());
    }
    #[test]
    fn compiled_control_interaction_refuses_destroyed_disabled_and_ambiguous_reads() {
        verify_control_values("touched_by_player\n", "0\n").unwrap();
        for (a, b) in [
            ("destroyed", "0"),
            ("touched_by_player", "1"),
            ("touched_by_player\ndestroyed", "0"),
            ("touched_by_player", ""),
        ] {
            assert!(verify_control_values(a, b).is_err());
        }
        let listing =
            "triggers_when enum\n    touched_by_player (*) enum value\n    destroyed enum value\n";
        validate_control_source(listing).unwrap();
        assert!(validate_control_source(
            &listing
                .replace("touched_by_player (*)", "touched_by_player")
                .replace("destroyed enum", "destroyed (*) enum")
        )
        .is_err());
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NativeSquadTerminal {
    pub number: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub faction: Option<String>,
    pub control_tag_path: String,
    pub position: [f32; 3],
    pub rotation_radians: [f32; 3],
    #[serde(default)]
    pub readiness: bool,
}
impl NativeSquadTerminal {
    pub fn name(&self) -> String {
        format!("extraction_squad_{:02}", self.number)
    }
    pub fn validate(&self) -> Result<()> {
        if !(1..=22).contains(&self.number) {
            return invalid(
                "Choose native squad01–22; this interface range is not player-count acceptance",
            );
        }
        if self.faction.as_deref().is_some_and(|value| !matches!(value, "unsc" | "covenant")) {
            return invalid("Choose UNSC or Covenant for the squad base");
        }
        validate_hub_pose(&self.control_tag_path, self.position, self.rotation_radians)
    }

    fn validate_faction_hub(&self, hubs: Option<FactionHubs<'_>>) -> Result<()> {
        let Some(faction) = self.faction.as_deref() else {
            return Ok(());
        };
        let hubs = hubs.ok_or_else(|| {
            crate::SparkError::Invalid("A faction squad base requires both native MegaWorld hubs".into())
        })?;
        let index = usize::from(faction == "covenant");
        if !hubs[index].contains_native_interior(self.position)
            || hubs[1 - index].contains_native_interior(self.position)
        {
            return invalid(format!("Place squad {:02} inside {}", self.number, MEGAWORLD_HUBS[index]));
        }
        Ok(())
    }
}
fn validate_hub_pose(tag: &str, position: [f32; 3], rotation: [f32; 3]) -> Result<()> {
    if tag.is_empty()
        || tag.len() > 230
        || tag.starts_with('-')
        || tag.ends_with(".device_control")
        || position.iter().any(|v| !v.is_finite() || v.abs() > 2048.)
        || rotation
            .iter()
            .any(|v| !v.is_finite() || v.abs() > std::f32::consts::TAU)
    {
        return invalid("Choose an existing native touched control and finite hub pose");
    }
    safe_relative(tag)?;
    Ok(())
}
impl From<&NativeSquadTerminal> for HubControl {
    fn from(row: &NativeSquadTerminal) -> Self {
        Self {
            name: row.name(),
            control_tag_path: row.control_tag_path.clone(),
            position: row.position,
            rotation_radians: row.rotation_radians,
            readiness: row.readiness,
        }
    }
}
pub fn validate_squad_batch(terminals: &[NativeSquadTerminal]) -> Result<()> {
    if terminals.is_empty() || terminals.len() > 22 {
        return invalid("Review1–22native squad terminals");
    }
    let mut seen = std::collections::BTreeSet::new();
    for terminal in terminals {
        terminal.validate()?;
        if !seen.insert(terminal.number) {
            return invalid("Each native squad terminal must have a unique number");
        }
    }
    Ok(())
}
pub fn squad_arguments(
    tags: &Path,
    tag: &str,
    before: &str,
    terminals: &[NativeSquadTerminal],
) -> Result<Vec<String>> {
    validate_squad_batch(terminals)?;
    if terminals.iter().any(|terminal| terminal.faction.is_some()) {
        let volumes = scenario_volume_choices(before)?;
        let hubs = regional_faction_hubs(&volumes)?;
        for terminal in terminals {
            terminal.validate_faction_hub(hubs)?;
        }
    }
    append_hub_controls(
        tags,
        tag,
        before,
        &terminals.iter().map(HubControl::from).collect::<Vec<_>>(),
        0,
    )
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NativeSquadTerminalSnapshot {
    pub terminal: NativeSquadTerminal,
    pub control_index: u16,
    pub name_index: u16,
    pub power_group: i16,
    pub position_group: i16,
    pub ready_group: Option<i16>,
}

pub fn squad_snapshots(fields: &str) -> Result<Vec<NativeSquadTerminalSnapshot>> {
    let names = named(fields, "object_names")?;
    let devices = scenario_device_choices(fields)?;
    let bindings = device_group_bindings(fields)?;
    let control_items = array_listing(fields, "controls")?;
    let control_items = array_items(&control_items, "controls")?;
    let group = groups(fields)?;
    let volumes = scenario_volume_choices(fields)?;
    let hubs = regional_faction_hubs(&volumes)?;
    let mut result = vec![];
    let mut seen = std::collections::BTreeSet::new();
    for name in &names {
        let Some(digits) = name
            .to_ascii_lowercase()
            .strip_prefix("extraction_squad_")
            .map(str::to_owned)
        else {
            continue;
        };
        let n = digits
            .parse::<u8>()
            .ok()
            .filter(|n| (1..=22).contains(n))
            .ok_or_else(|| {
                crate::SparkError::Invalid(
                    "Native squad control name needs exact01–22 suffix".into(),
                )
            })?;
        if *name != format!("extraction_squad_{n:02}") || !seen.insert(n) {
            return invalid("Native squad controls need unique exact two-digit names");
        }
        let rows = devices
            .iter()
            .filter(|d| d.class == "ctrl" && d.name == *name)
            .collect::<Vec<_>>();
        if rows.len() != 1 {
            return invalid("Native squad name must bind exactly one live control");
        }
        let row = rows[0];
        let root =
            direct_struct_fields(control_items.get(row.index as usize).ok_or_else(|| {
                crate::SparkError::Invalid("Squad control index is missing".into())
            })?)?;
        let power = native_index(&root, "power_group")?;
        let position = native_index(&root, "position_group")?;
        let ready = group
            .iter()
            .enumerate()
            .filter(|(_, g)| g.0.eq_ignore_ascii_case(&format!("{name}_ready")))
            .collect::<Vec<_>>();
        if ready.len() > 1 {
            return invalid("Native squad readiness group is ambiguous");
        }
        let ready = ready.first().map(|(index, _)| *index as i16);
        checked_squad_groups(&bindings, &group, row, power, position, ready)?;
        let flat = root.lines().map(str::trim).collect::<Vec<_>>().join("\n");
        if number(&flat, "initially_off")? != 0. {
            return invalid("Squad terminal must start live");
        }
        let terminal = NativeSquadTerminal {
            number: n,
            faction: hubs.and_then(|hubs| {
                hubs.iter()
                    .position(|hub| hub.contains_native_interior(row.position))
                    .map(|index| ["unsc", "covenant"][index].into())
            }),
            control_tag_path: row.tag_path.clone(),
            position: row.position,
            rotation_radians: row.rotation_radians,
            readiness: ready.is_some(),
        };
        terminal.validate()?;
        validate_terminal_point(&volumes, hubs, &terminal.name(), row.position)?;
        result.push(NativeSquadTerminalSnapshot {
            terminal,
            control_index: row.index,
            name_index: row.name_index as u16,
            power_group: power,
            position_group: position,
            ready_group: ready,
        });
    }
    Ok(result)
}

fn checked_squad_groups(
    bindings: &[(&str, u16, [i16; 2])],
    groups: &[(String, f32, bool)],
    row: &NativeDevicePlacement,
    power: i16,
    position: i16,
    ready: Option<i16>,
) -> Result<()> {
    if power == position || ready == Some(power) || ready == Some(position) {
        return invalid("Squad terminal groups must be independent");
    }
    for (index, suffix, value) in [
        (Some(power), "power", 1.),
        (Some(position), "position", 0.),
        (ready, "ready", 0.),
    ] {
        if let Some(index) = index {
            let actual = usize::try_from(index)
                .ok()
                .and_then(|i| groups.get(i))
                .ok_or_else(|| {
                    crate::SparkError::Invalid("Native squad group is missing".into())
                })?;
            if actual.0 != format!("{}_{suffix}", row.name) || actual.1 != value || actual.2 {
                return invalid(
                    "Squad groups need exact names, powered/inactive startup and repeatable flags",
                );
            }
            if bindings.iter().any(|(class, other, groups)| {
                !(*class == "ctrl" && *other == row.index) && groups.contains(&index)
            }) {
                return invalid("Squad groups cannot be shared by another native device");
            }
        }
    }
    Ok(())
}
pub fn reviewed_squads(
    before: &str,
    after: &str,
    terminals: &[NativeSquadTerminal],
) -> Result<Vec<FieldDifference>> {
    validate_squad_batch(terminals)?;
    let controls = terminals.iter().map(HubControl::from).collect::<Vec<_>>();
    let (name, control, mut group, _, palette) = control_layout(before, &controls, 0)?;
    transport::preserved_arrays(
        before,
        after,
        &[
            ("object_names", terminals.len()),
            ("controls", terminals.len()),
            (
                "device_groups",
                terminals.iter().map(|v| 2 + usize::from(v.readiness)).sum(),
            ),
            (
                "control_palette",
                palette.len() - array_listing(before, "control_palette")?.count,
            ),
        ],
    )?;
    let actual = squad_snapshots(after)?;
    let mut differences = vec![];
    for (index, terminal) in terminals.iter().enumerate() {
        let row = actual
            .iter()
            .find(|row| row.terminal.number == terminal.number)
            .ok_or_else(|| {
                crate::SparkError::Invalid("Appended squad terminal is missing".into())
            })?;
        if row.control_index as usize != control + index
            || row.name_index as usize != name + index
            || row.power_group as usize != group
            || row.position_group as usize != group + 1
            || row.ready_group != terminal.readiness.then_some((group + 2) as i16)
            || terminal.faction.is_some() && row.terminal.faction != terminal.faction
            || row.terminal.control_tag_path.replace('\\', "/")
                != terminal.control_tag_path.replace('\\', "/")
            || !positions_close(row.terminal.position, terminal.position)
            || row
                .terminal
                .rotation_radians
                .iter()
                .zip(terminal.rotation_radians)
                .any(|(a, b)| !facings_close(*a, b))
        {
            return invalid("Native squad output differs from the reviewed pose/control/groups");
        }
        differences.push(FieldDifference {
            before: format!("No {} terminal", terminal.name()),
            after: format!(
                "Append {} at {:?}; readiness gate {}; native source and indices retained",
                terminal.name(),
                terminal.position,
                terminal.readiness
            ),
        });
        group += 2 + usize::from(terminal.readiness);
    }
    Ok(differences)
}

impl NativeSquadTerminalSnapshot {
    pub fn validate(&self) -> Result<()> {
        self.terminal.validate()?;
        if self.control_index >= 100
            || self.name_index >= 512
            || !(0..128).contains(&self.power_group)
            || !(0..128).contains(&self.position_group)
            || self.power_group == self.position_group
            || self.ready_group.is_some() != self.terminal.readiness
            || self.ready_group.is_some_and(|g| {
                !(0..128).contains(&g) || g == self.power_group || g == self.position_group
            })
        {
            return invalid("Invalid native squad source snapshot");
        }
        Ok(())
    }
}
pub fn verify_squad_cache(
    expected: &[NativeSquadTerminalSnapshot],
    cache: &Path,
    map: &crate::maps::MapInspection,
) -> Result<()> {
    let edition = (map.header.version, map.header.scenario_type);
    if expected.len() > 22 || !matches!(edition, (609, 0) | (13, 1)) || map.header.extended {
        return invalid("Squad terminals require standard CE609 solo or regional MCC13 multiplayer output");
    }
    let read = crate::maps::scenario_logic_readback(cache, map)?;
    let regional_hubs = if edition == (13, 1) {
        Some(megaworld_hub_starts(cache, map)?.ok_or_else(|| crate::SparkError::Invalid(
            "MCC13 squad terminals require both native faction hubs with supported player starts".into()
        ))?)
    } else { None };
    let hubs = regional_hubs.as_ref().map(|_| regional_faction_hubs(&read.volumes))
        .transpose()?.flatten();
    let locations = if regional_hubs.is_some() && !expected.is_empty() {
        let points = expected.iter().map(|row| row.terminal.position).collect::<Vec<_>>();
        crate::maps::bsp_point_locations(cache, map, &points, Some(1.))?
    } else { Vec::new() };
    let mut seen = std::collections::BTreeSet::new();
    for (row_index, row) in expected.iter().enumerate() {
        row.validate()?;
        if !seen.insert(row.terminal.number) {
            return invalid("Duplicate squad readback target");
        }
        let name = read
            .names
            .get(row.name_index as usize)
            .ok_or_else(|| crate::SparkError::Invalid("Compiled squad name is absent".into()))?;
        if name.name != row.terminal.name()
            || name.object_type != 8
            || name.object_index != row.control_index as i16
        {
            return invalid("Compiled squad name/type/index differs from source");
        }
        let devices = read
            .devices
            .iter()
            .filter(|device| {
                device.class == "ctrl"
                    && device.index == row.control_index as usize
                    && device.name_index == row.name_index as i16
            })
            .collect::<Vec<_>>();
        if devices.len() != 1 {
            return invalid("Compiled squad control binding is missing or ambiguous");
        }
        let device = devices[0];
        if device.tag_path.replace('\\', "/") != row.terminal.control_tag_path.replace('\\', "/")
            || !positions_close(device.position, row.terminal.position)
            || device
                .rotation_radians
                .iter()
                .zip(row.terminal.rotation_radians)
                .any(|(a, b)| !facings_close(*a, b))
            || device.power_group != Some(row.power_group)
            || device.position_group != Some(row.position_group)
        {
            return invalid("Compiled squad pose/reference/groups differ from source");
        }
        for (index, suffix, value) in [
            (Some(row.power_group), "power", 1.),
            (Some(row.position_group), "position", 0.),
            (row.ready_group, "ready", 0.),
        ] {
            if let Some(index) = index {
                let group = read.groups.get(index as usize).ok_or_else(|| {
                    crate::SparkError::Invalid("Compiled squad group is absent".into())
                })?;
                if group.name != format!("{}_{suffix}", row.terminal.name())
                    || group.initial_value != value
                    || group.flags != 0
                    || read
                        .groups
                        .iter()
                        .filter(|g| g.name.eq_ignore_ascii_case(&group.name))
                        .count()
                        != 1
                {
                    return invalid(
                        "Compiled squad group identity/startup/flags differ from source",
                    );
                }
                if read.devices.iter().any(|other| {
                    !(other.class == "ctrl" && other.index == row.control_index as usize)
                        && [other.power_group, other.position_group].contains(&Some(index))
                }) {
                    return invalid("Compiled squad group is shared by another device");
                }
            }
        }
        validate_terminal_point(&read.volumes, hubs, &row.terminal.name(), device.position)?;
        if let Some(regional_hubs) = &regional_hubs {
            let home = regional_hubs.iter().find(|hub| {
                read.volumes[hub.volume_index].geometry.as_ref()
                    .is_some_and(|geometry| geometry.contains_native_interior(device.position))
            }).ok_or_else(|| crate::SparkError::Invalid("Compiled squad terminal has no faction hub".into()))?;
            let location = &locations[row_index];
            if location.bsps.as_slice() != [home.bsp_index]
                || !location.ground.iter().any(|support| support.bsp == home.bsp_index)
            {
                return invalid("Compiled squad terminal needs grounded placement in its faction hub BSP");
            }
        }
    }
    Ok(())
}
