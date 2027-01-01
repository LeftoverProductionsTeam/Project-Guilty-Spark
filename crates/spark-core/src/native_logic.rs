//! Optional authoring metadata -> ordinary scenario references and HaloScript.
//! No custom native tag fields, engine extension, shell command or runtime VM.
use crate::{
    invalid,
    quickforge::{ForgeCommand, QuickForgeDocument},
    Result,
};
use serde::{Deserialize, Serialize};
use std::{borrow::Cow, collections::BTreeSet};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Document {
    pub schema_version: u32,
    pub triggers: Vec<Trigger>,
    pub devices: Vec<Device>,
    pub rules: Vec<Rule>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manual_source: Option<String>,
    /// Original source modules are optional authoring metadata. Export writes
    /// ordinary sibling .hsc files, never fields inside an asset tag.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub handwritten_sources: Vec<HandwrittenSource>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HandwrittenSource {
    pub filename: String,
    pub content: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Trigger {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_name: Option<String>,
    pub id: String,
    pub name: String,
    pub position: [f32; 3],
    pub rotation: [f32; 3],
    pub dimensions: [f32; 3],
    pub visible: bool,
    pub locked: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Device {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_name: Option<String>,
    pub placement_id: String,
    pub initial_position: f32,
    pub powered: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position_control_id: Option<String>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Rule {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub once: bool,
    pub event: Event,
    pub actions: Vec<Action>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<Condition>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch: Option<VariableBranch>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VariableBranch {
    pub name: String,
    pub comparison: Comparison,
    pub value: i16,
    /// First action in the false branch. Both paths share the existing step budget.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub otherwise_from: Option<usize>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Event {
    Variable { name: String, at_least: i16, #[serde(default, skip_serializing_if = "Option::is_none")] comparison: Option<Comparison> },
    Enter { trigger_id: String },
    Exit { trigger_id: String },
    Timer { seconds: f32 },
    SurvivalEnded { victory: bool },
    WaveCleared {
        wave: u8,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        round: Option<u8>,
    },
    Conquest { signal: String, percent: u8 },
    VehicleOccupied { target_id: String },
    VehicleEmpty { target_id: String },
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    Checkpoint,
    SaveAndWait,
    TimedEncounter {
        encounter_name: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        additional_groups: Vec<String>,
        seconds: u16,
    },
    FinishMission {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        next_level: Option<String>,
    },
    Alliance { first: String, second: String, allied: bool },
    AwardTicket { team: String },
    SetVariable { name: String, number: i16 },
    ChangeVariable { name: String, number: i16 },
    WaitForVariable { name: String, at_least: i16, #[serde(default, skip_serializing_if = "Option::is_none")] comparison: Option<Comparison> },
    HillLock { hill: u16, locked: bool, initially_locked: bool },
    DevicePosition { target_id: String, value: f32 },
    DevicePower { target_id: String, value: f32 },
    AiVehicleLoad { target_id: String, encounter_name: String, seat: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        unload_at: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        minimum_ride_seconds: Option<f32>,
    },
    ReleaseSupplies { target_id: String },
    WaitForArea { trigger_id: String },
    Delay { seconds: f32 },
    AiPlace { encounter_name: String },
    WaitForEncounterClear { encounter_name: String },
    Objective { text: String },
    WakeScript { script_name: String },
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Condition {
    pub target_id: String,
    pub at_least: f32,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceRegion {
    pub rule_id: String,
    pub name: String,
    pub native_name: String,
    pub first_line: usize,
    pub last_line: usize,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub filename: String,
    pub content: String,
    pub sha256: String,
    pub regions: Vec<SourceRegion>,
    #[serde(default)]
    pub dependencies: Vec<String>,
    #[serde(default)]
    pub hud_messages: Vec<crate::firefight::NativeRoundHudMessage>,
    pub manual: bool,
}

pub fn native_name(prefix: &str, id: &str) -> String {
    format!(
        "gs_{prefix}_{}",
        &crate::studio_native::digest(id.as_bytes())[..12]
    )
}
/// Native group names from the existing Forerunner transport contract.
pub fn transport_signal_groups(doc:&QuickForgeDocument)->Vec<String> {
    doc.placements.iter().filter(|p|p.transport_signals==Some(true)).flat_map(|p|
        p.native_name.as_deref().filter(|name|["extraction_pelican","extraction_spirit"].contains(name))
         .map(|name|vec![format!("{name}_boarded"),format!("{name}_called"),format!("{name}_landed")]).unwrap_or_default()).collect()
}
fn authored_name(value: &Option<String>) -> bool {
    value.as_ref().is_none_or(|name| {
        !name.is_empty() && name.len() <= 31 && !name.starts_with("gs_")
            && name.as_bytes()[0].is_ascii_lowercase()
            && name.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_')
    })
}
pub(crate) fn trigger_name(trigger: &Trigger) -> String {
    trigger.native_name.clone().unwrap_or_else(|| native_name("tv", &trigger.id))
}
pub fn supply_ids(logic: &Document) -> impl Iterator<Item = &str> {
    logic.rules.iter().filter(|rule| rule.enabled).flat_map(|rule| &rule.actions).filter_map(|action| match action {
        Action::ReleaseSupplies { target_id } => Some(target_id.as_str()),
        _ => None,
    })
}

// Prepared collection steps use the same dormant placement, ammunition and
// compiled readback as event supplies. The mission owns the creation call.
pub(crate) fn scheduled_supplies<'a>(doc:&'a QuickForgeDocument,logic:&'a Document)->Result<Vec<(&'a str,String)>> {
    let mut rows:Vec<_>=supply_ids(logic).map(|id|(id,native_name("supply",id))).collect();
    if doc.game_mode!="campaign" || doc.native.is_some(){return Ok(rows);}
    for source in &logic.handwritten_sources {
        let Some(header)=source.content.lines().next().and_then(|s|s.strip_prefix(crate::creative::NATIVE_MISSION_BINDING)) else {continue};
        let binding:crate::creative::NativeMissionBinding=serde_json::from_str(header)?;
        for beat in binding.missions {
            let Some(name)=beat.create_weapon_object else {continue};
            let path=beat.weapon_path.as_deref().unwrap_or("");
            let mut matches=doc.placements.iter().filter(|p|p.tag_class=="weap"&&p.tag_path.replace('\\',"/").eq_ignore_ascii_case(path));
            let Some(item)=matches.next() else {return invalid("Place the objective weapon before preparing this mission");};
            let suffix=item.id.bytes().filter(u8::is_ascii_alphanumeric).take(23).map(|b|b.to_ascii_lowercase() as char).collect::<String>();
            if beat.trigger!="weaponOwned"||matches.next().is_some()||suffix.is_empty()||name!=format!("gs_pick_{suffix}") {
                return invalid("Choose a unique placed weapon and review its appearance time in Mission Director");
            }
            if rows.iter().any(|(id,other)|*id==item.id||*other==name) {
                return invalid("Only one objective or supply event can create each weapon");
            }
            rows.push((item.id.as_str(),name));
        }
    }
    validate_name_count(doc, logic, rows.len())?;
    Ok(rows)
}

fn validate_name_count(doc: &QuickForgeDocument, logic: &Document, supplies: usize) -> Result<()> {
    let named = doc.placements.iter().filter(|p| p.native_name.is_some()).count();
    if logic.devices.len() + named + supplies > 512 {
        return invalid("Halo supports up to 512 named objects. Reduce named placements, devices or scheduled pickups before building.");
    }
    Ok(())
}

fn device_name(logic: &Document, id: &str) -> String {
    logic.devices.iter().find(|d| d.placement_id == id).and_then(|d| d.native_name.clone())
        .unwrap_or_else(|| native_name("obj", id))
}
struct PositionGroup<'a> {
    owner: &'a Device,
    change_once: bool,
}

// A nonautomatic Halo door still requests a close when its open timer expires.
// Only latch a one-shot unlock. Never lock out a switch, reset or scripted close.
fn single_unlock(logic: &Document, device: &Device) -> bool {
    if device.initial_position != 0. || !device.powered || device.position_control_id.is_some()
        || logic.manual_source.is_some()
        || logic.handwritten_sources.len() > 1 {
        return false;
    }
    let mut unlock = false;
    for rule in logic.rules.iter().filter(|rule| rule.enabled) {
        for action in &rule.actions {
            match action {
                Action::DevicePosition { target_id, value } if target_id == &device.placement_id => {
                    if unlock || *value != 1. || !rule.once ||
                        !matches!(rule.event, Event::WaveCleared { .. } | Event::SurvivalEnded { .. }) {
                        return false;
                    }
                    unlock = true;
                }
                Action::DevicePower { target_id, .. } if target_id == &device.placement_id => return false,
                _ => {}
            }
        }
    }
    unlock
}

#[cfg(test)]
#[test]
fn survival_gate_respects_other_device_actions() {
    let mut logic: Document = serde_json::from_value(serde_json::json!({
        "schemaVersion":1,"triggers":[],
        "devices":[{"placementId":"gate","initialPosition":0.0,"powered":true}],
        "rules":[{"id":"end","name":"Open gate","enabled":true,"once":true,
            "event":{"kind":"survivalEnded","victory":false},
            "actions":[{"kind":"devicePosition","targetId":"gate","value":1.0}]}]
    })).unwrap();
    let latches = |doc: &Document| single_unlock(doc, &doc.devices[0]);
    assert!(latches(&logic));
    logic.rules[0].event = Event::WaveCleared { wave: 1, round: None };
    assert!(latches(&logic));
    logic.rules[0].once = false;
    assert!(!latches(&logic));
    logic.rules[0].once = true;
    let mut close = logic.rules[0].clone();
    close.actions = vec![Action::DevicePosition { target_id: "gate".into(), value: 0. }];
    logic.rules.push(close);
    assert!(!latches(&logic));
    logic.rules[1].enabled = false;
    assert!(latches(&logic));
    logic.devices[0].position_control_id = Some("switch".into());
    assert!(!latches(&logic));
    logic.devices[0].position_control_id = None;
    logic.devices[0].powered = false;
    assert!(!latches(&logic));
    logic.devices[0].powered = true;
    logic.manual_source = Some(String::new());
    assert!(!latches(&logic));
}

// A door can time out even with proximity activation disabled. Give a
// dedicated garage pair one native group change per edge. Other controllers
// and edited sequences retain their normal device behavior.
fn garage_pair(logic: &Document, device: &Device) -> bool {
    if device.initial_position != 0. || !device.powered || device.position_control_id.is_some()
        || logic.manual_source.is_some() || !logic.handwritten_sources.is_empty()
        || logic.devices.iter().any(|d| d.position_control_id.as_ref() == Some(&device.placement_id)) {
        return false;
    }
    let mut open = None;
    let mut close = None;
    for rule in logic.rules.iter().filter(|r| r.enabled) {
        for action in &rule.actions {
            match action {
                Action::DevicePower { target_id, .. } if target_id == &device.placement_id => return false,
                Action::DevicePosition { target_id, value } if target_id == &device.placement_id => {
                    if rule.once || rule.condition.is_some() || rule.branch.is_some() || rule.actions.len() != 1 {
                        return false;
                    }
                    match &rule.event {
                        Event::VehicleOccupied { target_id } if *value == 1. && open.is_none() =>
                            open = Some(target_id),
                        Event::VehicleEmpty { target_id } if *value == 0. && close.is_none() =>
                            close = Some(target_id),
                        _ => return false,
                    }
                }
                _ => {}
            }
        }
    }
    open.is_some() && open == close
}

#[cfg(test)]
#[test]
fn garage_pair_requires_exclusive_repeating_edges() {
    let mut logic: Document = serde_json::from_value(serde_json::json!({
        "schemaVersion":1,"triggers":[],
        "devices":[{"placementId":"gate","initialPosition":0.0,"powered":true}],
        "rules":[{"id":"open","name":"Open","enabled":true,"once":false,
            "event":{"kind":"vehicleOccupied","targetId":"truck"},
            "actions":[{"kind":"devicePosition","targetId":"gate","value":1.0}]},
            {"id":"close","name":"Close","enabled":true,"once":false,
            "event":{"kind":"vehicleEmpty","targetId":"truck"},
            "actions":[{"kind":"devicePosition","targetId":"gate","value":0.0}]}]
    })).unwrap();
    let paired = |doc: &Document| garage_pair(doc, &doc.devices[0]);
    assert!(paired(&logic));
    logic.rules.reverse();
    assert!(paired(&logic));
    logic.rules[0].enabled = false;
    assert!(!paired(&logic));
    logic.rules[0].enabled = true;
    logic.rules[1].once = true;
    assert!(!paired(&logic));
    logic.rules[1].once = false;
    logic.rules.push(logic.rules[0].clone());
    assert!(!paired(&logic));
    logic.rules.pop();
    logic.devices[0].position_control_id = Some("switch".into());
    assert!(!paired(&logic));
    logic.devices[0].position_control_id = None;
    logic.rules[0].event = Event::VehicleEmpty { target_id: "other".into() };
    assert!(!paired(&logic));
}

fn position_groups<'a>(doc: &QuickForgeDocument, logic: &'a Document) -> Vec<PositionGroup<'a>> {
    let linked = logic.devices.iter().filter_map(|device| device.position_control_id.as_deref())
        .collect::<BTreeSet<_>>();
    let mut groups: Vec<_> = logic.devices.iter().filter(|d| linked.contains(d.placement_id.as_str()))
        .map(|owner| PositionGroup { owner, change_once: false }).collect();
    // Keep all existing switch and runtime signal indices stable.
    if doc.native.is_none() && crate::firefight::has_native_round_source(doc) {
        groups.extend(logic.devices.iter().filter(|device| {
            single_unlock(logic, device) && doc.placements.iter().any(|p|
                p.id == device.placement_id && p.tag_class == "mach")
        }).map(|owner| PositionGroup { owner, change_once: true }));
    }
    if doc.native.is_none() && doc.game_mode == "campaign" {
        groups.extend(logic.devices.iter().filter(|device| {
            garage_pair(logic, device) && doc.placements.iter().any(|p|
                p.id == device.placement_id && p.tag_class == "mach")
        }).map(|owner| PositionGroup { owner, change_once: true }));
    }
    groups
}

fn linked_position_group(binding: &Device, groups: &[PositionGroup<'_>], offset: usize) -> i16 {
    let owner = binding.position_control_id.as_deref().unwrap_or(&binding.placement_id);
    groups.iter().position(|g| g.owner.placement_id == owner).map_or(-1, |index| (offset + index) as i16)
}

fn text(value: &str, max: usize) -> bool {
    !value.is_empty() && value.len() <= max && !value.chars().any(char::is_control)
}
fn unit(value: f32) -> bool {
    value.is_finite() && (0.0..=1.0).contains(&value)
}
fn seconds(value: f32) -> bool {
    value.is_finite() && (0.0..=3600.0).contains(&value)
}
pub fn validate_handwritten_sources(sources: &[HandwrittenSource]) -> Result<()> {
    if sources.len() > 14 {
        return invalid("At most 14 handwritten source modules can accompany generated logic; the selected native target may permit fewer");
    }
    let mut names = BTreeSet::from(["gs_logic.hsc".to_owned(), "global_scripts.hsc".to_owned()]);
    for source in sources {
        let path = crate::safe_relative(&source.filename)?;
        let stem = source.filename.strip_suffix(".hsc").unwrap_or("");
        if path.components().count() != 1
            || stem.is_empty()
            || stem.len() > 31
            || !stem.bytes().all(|b| b.is_ascii() && !b.is_ascii_control())
            || !names.insert(source.filename.to_ascii_lowercase())
        {
            return invalid("Handwritten modules need unique plain .hsc filenames with a native name of 1–31 ASCII characters. gs_logic.hsc and global_scripts.hsc are reserved; no source is renamed automatically");
        }
        if source.content.is_empty()
            || source.content.len() > 1024 * 1024
            || source.content.bytes().any(|b| b == 0 || b > 127)
        {
            return invalid(format!("Handwritten source {} must contain ASCII text within 1 MiB; the selected target may allow less. Original bytes will not be silently converted", source.filename));
        }
    }
    Ok(())
}
fn crew_population(doc:&QuickForgeDocument,target:&str,encounter:&str,seat:&str)->Result<usize>{
 if doc.native.is_some()||doc.game_mode!="campaign"||!matches!(doc.runtime_id,crate::runtime::RuntimeId::MccSteam|crate::runtime::RuntimeId::HaloCustomEdition|crate::runtime::RuntimeId::ChupathingyCe){return invalid("AI seating requires editable native Campaign source");}
 let vehicle=doc.placements.iter().find(|p|p.id==target&&p.tag_class=="vehi").ok_or_else(||crate::SparkError::Invalid("AI seating vehicle is missing".into()))?;
 if vehicle.native_name.is_none(){return invalid("AI seating vehicle needs a native scenario name");}
 if seat.is_empty()||seat.len()>31||seat.trim().is_empty()||seat.bytes().any(|b|!(32..=126).contains(&b)||b==b'"'||b==b'\\'){return invalid("AI seat text must be1–31 printable ASCII characters without quotes/backslashes");}
 if encounter.is_empty()||encounter.len()>31||!encounter.as_bytes()[0].is_ascii_alphabetic()&&encounter.as_bytes()[0]!=b'_'||!encounter.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'){return invalid("AI seating needs an exact native encounter identifier");}
 let group=doc.campaign_encounters.iter().find(|g|g.name==encounter).ok_or_else(||crate::SparkError::Invalid("AI seating encounter is missing; its original spawning owner must create it".into()))?;
 let normal=group.difficulty.as_ref().map(|d|d.normal).unwrap_or(group.count);let insane=group.difficulty.as_ref().map(|d|d.insane).unwrap_or(group.count);
 if group.count==0||group.count>32||normal>group.count||insane>group.count||normal==0||insane==0{return invalid("AI seating encounter must have actors on every difficulty");}Ok(normal.max(insane) as usize)
}
/// Compare authored AI seating with independently read native seat labels.
pub fn verify_vehicle_crew_seats(doc:&QuickForgeDocument,vehicle_id:&str,labels:&[String])->Result<()> {
 validate(doc)?;if labels.len()>16{return invalid("Native vehicle exceeds16seats");}
 let mut reserved=BTreeSet::new();
 for rule in doc.logic.iter().flat_map(|l|&l.rules).filter(|r|r.enabled){for action in &rule.actions{if let Action::AiVehicleLoad{target_id,encounter_name,seat,..}=action{if target_id!=vehicle_id{continue;}
  let required=crew_population(doc,target_id,encounter_name,seat)?;
  let matches=labels.iter().enumerate().filter_map(|(i,label)|label.contains(seat).then_some(i)).collect::<Vec<_>>();
  if matches.len()<required{return invalid(format!("AI encounter {encounter_name} needs {required} seats matching '{seat}'. Available native labels: {}. No vehicle tag was changed",labels.join(", ")));}
  for i in matches{if !reserved.insert(i){return invalid("Enabled AI seating connections overlap the same vehicle seats. Use distinct labels or combine the crew into one encounter; no source was changed");}}
 }}}Ok(())
}
/// Boarding accepts a substring. Per-actor exit checks require a full passenger label.
pub fn verify_drop_seats(doc:&QuickForgeDocument, vehicle_id:&str, drivers:Option<&[String]>, labels:&[String])->Result<()> {
    for action in doc.logic.iter().flat_map(|l| &l.rules).filter(|r| r.enabled).flat_map(|r| &r.actions) {
        let Action::AiVehicleLoad{target_id,seat,unload_at:Some(_),..}=action else {continue};
        if target_id!=vehicle_id {continue;}
        let key=seat.to_ascii_lowercase();
        if !labels.contains(seat) || labels.iter().any(|label| label.to_ascii_lowercase().contains(key.as_str()) && label!=seat) {
            return invalid("For a drop-off choose a full passenger label that does not also match other seat types.");
        }
        let Some(drivers)=drivers else {return invalid("Cannot identify driver seats for this vehicle. Leave the crew aboard or choose a different vehicle.");};
        if drivers.iter().any(|s|s.eq_ignore_ascii_case(seat)) {
            return invalid("Choose a passenger seat for drop-off. Leave drivers aboard.");
        }
    }
    Ok(())
}

// Forerunner writes these groups on Team King snapshots. Only create outputs
// actually used by enabled visual rules. Device links follow the signal table.
#[derive(Default)]
struct ConquestBindings {
    awards: BTreeSet<String>,
    outputs: BTreeSet<String>,
    locks: std::collections::BTreeMap<u16, bool>,
}

fn conquest_bindings(doc: &QuickForgeDocument) -> Result<ConquestBindings> {
    let mut bindings = ConquestBindings::default();
    let Some(logic) = &doc.logic else { return Ok(bindings) };
    if !logic.rules.iter().any(|r| matches!(r.event, Event::Conquest { .. })
        || r.actions.iter().any(|a| matches!(a, Action::HillLock { .. } | Action::AwardTicket { .. }))) {
        return Ok(bindings);
    }
    if doc.native.is_some() || doc.game_mode != "king" || logic.manual_source.is_some()
        || !logic.handwritten_sources.iter().any(|s| s.filename == "gs_conquest.hsc"
            && s.content.lines().any(|line| line.trim() == "(script static boolean gs_conquest true)"))
    {
        return invalid("Enable Conquest on an editable King map in Creator Studio > Game modes before using Conquest rules.");
    }
    // The native flag writer exports all objectives, including hidden editor markers.
    let mut hills = std::collections::BTreeMap::new();
    for point in doc.objectives.iter().filter(|o| o.kind == "hill") {
        *hills.entry(crate::quickforge::objective_usage_id(point)).or_insert(0usize) += 1;
    }
    if !(2..=5).contains(&hills.len()) || hills.iter().any(|(&id,n)| id > 15 || !(3..=8).contains(n)) {
        return invalid("Conquest needs two to five hills with IDs 0–15 and three to eight corners each.");
    }
    for rule in &logic.rules {
        for action in &rule.actions {
            if let Action::AwardTicket { team } = action {
                if !matches!(team.as_str(), "red" | "blue") {
                    return invalid("Choose red or blue for the Conquest objective reward.");
                }
                if rule.enabled { bindings.awards.insert(team.clone()); }
            }
            let Action::HillLock { hill, initially_locked, .. } = action else { continue };
            if !hills.contains_key(hill) {
                return invalid(format!("Hill {hill} is missing. Choose another hill in '{}'.", rule.name));
            }
            if rule.enabled && bindings.locks.insert(*hill, *initially_locked).is_some_and(|old| old != *initially_locked) {
                return invalid(format!("Choose the same starting lock state for hill {hill} in all sequences."));
            }
        }
        let Event::Conquest { signal, percent } = &rule.event else { continue };
        if !matches!(signal.as_str(), "gs_tickets_red" | "gs_tickets_blue")
            && !hills.keys().any(|id| ["red","blue","contested","red_progress","blue_progress"]
                .iter().any(|suffix| signal == &format!("gs_hill_{id}_{suffix}")))
        {
            return invalid(format!("Choose a valid Conquest signal for '{}'. Its hill may have been removed.", rule.name));
        }
        if !(1..=99).contains(percent) {
            return invalid("Set the Conquest threshold between 1 and 99 percent.");
        }
        if rule.enabled { bindings.outputs.insert(signal.clone()); }
    }
    Ok(bindings)
}

pub fn conquest_features(doc: &QuickForgeDocument) -> Result<Vec<String>> {
    let ConquestBindings { outputs, locks, awards } = conquest_bindings(doc)?;
    let mut features = Vec::new();
    if !outputs.is_empty() { features.push("mode.conquest_outputs.v1".into()); }
    if outputs.iter().any(|s| s.ends_with("_progress")) {
        features.push("mode.conquest_progress.v1".into());
    }
    if !locks.is_empty() { features.push("mode.conquest_locks.v1".into()); }
    if !awards.is_empty() { features.push("mode.conquest_awards.v1".into()); }
    Ok(features)
}

fn signal_groups(doc: &QuickForgeDocument) -> Result<Vec<(String, f32)>> {
    let mut groups: Vec<_> = transport_signal_groups(doc).into_iter().map(|s| (s, 0.)).collect();
    let bindings = conquest_bindings(doc)?;
    for signal in bindings.outputs {
        let initial = if signal.starts_with("gs_tickets_") { 1. } else { 0. };
        groups.push((signal, initial));
    }
    for team in bindings.awards {
        groups.push((format!("gs_score_{team}"), 0.));
    }
    for (hill, locked) in bindings.locks {
        groups.push((format!("gs_hill_{hill}_locked"), if locked { 1. } else { 0. }));
    }
    Ok(groups)
}

fn conquest_condition(signal: &str, percent: u8) -> String {
    let op = if signal.starts_with("gs_tickets_") { "<=" } else { ">=" };
    format!("({op} (device_group_get {signal}) {})", real(f32::from(percent) / 100.))
}

pub fn validate(doc: &QuickForgeDocument) -> Result<()> {
    if scripted_ai(doc){
        if doc.logic.as_ref().is_some_and(|l|l.manual_source.is_some()){return invalid("Random and repeating spawners need generated logic. Keep your manual script separately before switching.");}
        for entry in &doc.campaign_encounters{
            if let Some(s)=&entry.spawner{
                s.validate(entry)?;
                if entry.name.is_empty()||entry.name.len()>31||!entry.name.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_')||!(1..=32).contains(&entry.count){return invalid("Review the squad name and actor count before generating logic.");}
            }
        }
    }
    if let Some(profile)=crate::quickforge::campaign_profile(doc) {
        crate::firefight::native_player_profile_arguments(profile,0,crate::quickforge::CAMPAIGN_PROFILE_NAME)?;
        if doc.logic.as_ref().is_some_and(|logic|logic.manual_source.is_some()) {
            return invalid("Campaign starting loadout needs generated startup logic. Preserve handwritten HaloScript separately and explicitly return to generated logic before enabling the loadout");
        }
    }
    let effective=effective_logic(doc);
    let Some(logic)=effective.as_deref() else{return Ok(());};
    if doc.placements.iter().any(|p|p.native_name.is_some()&&(p.tag_class!="vehi"||doc.native.is_some()||crate::quickforge::native_scenario_type(doc)!=0||!authored_name(&p.native_name))) {
        return invalid("Native placement names require editable solo vehicle source and lowercase identifiers of 1–31 characters; gs_ is reserved");
    }
    if doc.placements.iter().any(|p|p.transport_signals==Some(true)&&(p.tag_class!="vehi"||doc.native.is_some()||crate::quickforge::native_scenario_type(doc)!=0||
        !matches!(p.native_name.as_deref(),Some("extraction_pelican"|"extraction_spirit"))||logic.manual_source.is_some())) {
        return invalid("Transport signals need a uniquely named Pelican or Spirit in generated editable solo source; handwritten modules are preserved");
    }
    // Drafts may still contain a prepared mission from before a placement edit.
    validate_name_count(doc, logic, supply_ids(logic).count())?;
    if logic.schema_version != 1
        || logic.triggers.len() > 64
        || logic.devices.len() > 64
        || logic.rules.len() > 32
    {
        return invalid(
            "Logic / Events supports schema 1, 64 triggers/devices and 32 rules per level",
        );
    }
    let mut ids: BTreeSet<&str> = doc
        .geometry
        .iter()
        .map(|v| v.id.as_str())
        .chain(doc.placements.iter().map(|v| v.id.as_str()))
        .chain(doc.spawns.iter().map(|v| v.id.as_str()))
        .chain(doc.objectives.iter().map(|v| v.id.as_str()))
        .collect();
    if let Some(workshop) = &doc.workshop {
        ids.extend(workshop.brushes.iter().map(|v| v.id.as_str()));
    }
    let mut names: BTreeSet<String> = ["gs_logic_ready".to_owned(), "gs_logic_init".to_owned()]
        .into_iter().chain(logic.rules.iter().map(|r| native_name("evt", &r.id))).collect();
    let written = variables(logic);
    for name in &written {
        if !names.insert(native_name("var", name)) {
            return invalid("Two sequence variables share a native name. Rename one.");
        }
    }
    for placement in doc.placements.iter().filter(|p|p.native_name.is_some()) {
        if !names.insert(placement.native_name.clone().unwrap()){return invalid("Native vehicle, device and trigger names must be unique");}
    }
    for trigger in &logic.triggers {
        if !authored_name(&trigger.native_name) || !names.insert(trigger_name(trigger)) {
            return invalid("Native trigger names must be unique ASCII identifiers of 1–31 lowercase characters; gs_ is reserved");
        }
        if !text(&trigger.id, 72)
            || !ids.insert(&trigger.id)
            || !text(&trigger.name, 160)
            || trigger
                .position
                .iter()
                .any(|v| !v.is_finite() || v.abs() > 1500.)
            || trigger
                .rotation
                .iter()
                .any(|v| !v.is_finite() || v.abs() > 628.)
            || trigger.rotation[0].abs() > 0.00001
            || trigger.rotation[1].abs() > 0.00001
            || trigger
                .dimensions
                .iter()
                .any(|v| !v.is_finite() || !(0.1..=128.).contains(v))
        {
            return invalid(
                "Trigger volumes need unique identities, finite transforms and dimensions 0.1–128",
            );
        }
    }
    let mut devices = BTreeSet::new();
    for binding in &logic.devices {
        if !authored_name(&binding.native_name) || !names.insert(device_name(logic, &binding.placement_id)) {
            return invalid("Native device names must be unique ASCII identifiers of 1–31 lowercase characters; gs_ is reserved");
        }
        if !devices.insert(binding.placement_id.as_str())
            || !unit(binding.initial_position)
            || !doc
                .placements
                .iter()
                .any(|p| p.id == binding.placement_id && ["mach", "ctrl"].contains(&p.tag_class.as_str()))
        {
            return invalid("A logic device must reference one existing device_machine or device_control placement with position 0–1");
        }
    }
    for binding in logic.devices.iter().filter(|device| device.position_control_id.is_some()) {
        let target = binding.position_control_id.as_deref().unwrap();
        let control = logic.devices.iter().find(|device| device.placement_id == target);
        if doc.native.is_some() ||
            !doc.placements.iter().any(|p| p.id == binding.placement_id && p.tag_class == "mach") ||
            !doc.placements.iter().any(|p| p.id == target && p.tag_class == "ctrl") ||
            !control.is_some_and(|c| !c.native_name.as_deref().unwrap_or_default().starts_with("extraction_"))
        {
            return invalid("Native switch wiring needs an editable machine and a bound, non-Extraction control.");
        }
    }
    conquest_bindings(doc)?;
    let campaign_sequence = doc.native.is_none() && doc.game_mode == "campaign";
    let mut crew_owners=BTreeSet::new();
    let mut supply_owners=BTreeSet::new();
    for rule in &logic.rules {
        if !text(&rule.id, 72)
            || !ids.insert(&rule.id)
            || !text(&rule.name, 160)
            || rule.actions.is_empty()
            || rule.actions.len() > 16
        {
            return invalid("Logic rules need unique identities, a name and 1–16 typed actions");
        }
        let check_variable = |name: &str, read: bool| -> Result<()> {
            if !text(name, 128) || name.trim() != name {
                return invalid("Give the variable a name without leading or trailing spaces.");
            }
            if read && rule.enabled && !written.contains(name) {
                return invalid(format!("Sequence '{}' needs an enabled Set variable or Change variable step for '{}'.",rule.name,name));
            }
            Ok(())
        };
        if let Some(branch) = &rule.branch {
            check_variable(&branch.name, true)?;
            if branch.otherwise_from.is_some_and(|at| at == 0 || at >= rule.actions.len()) {
                return invalid("Keep at least one step on each side of Otherwise.");
            }
        }
        match &rule.event {
            Event::Variable { name, .. } => check_variable(name, true)?,
            Event::Enter{trigger_id}|Event::Exit{trigger_id} if !logic.triggers.iter().any(|t|&t.id==trigger_id)=>return invalid(format!("Logic rule '{}' references a missing trigger",rule.name)),
            Event::VehicleOccupied { target_id } | Event::VehicleEmpty { target_id }
                if !campaign_sequence || !doc.placements.iter().any(|p| p.id == *target_id && p.tag_class == "vehi" && p.native_name.is_some()) =>
                    return invalid("Vehicle occupancy events require a named vehicle in editable Campaign source"),
            Event::SurvivalEnded { .. } if doc.native.is_some()
                || !matches!(doc.game_mode.as_str(), "firefight" | "zombie") || !rule.once =>
                return invalid("A survival outcome needs editable Firefight or Zombie Survival source and Once enabled"),
            Event::WaveCleared { wave, round } if doc.native.is_some()
                || !matches!(doc.game_mode.as_str(), "firefight" | "zombie")
                || !rule.once || !(1..=32).contains(wave) || !(1..=32).contains(&round.unwrap_or(1)) =>
                return invalid("A wave-clear connection needs editable Firefight or Zombie Survival source, a wave and round from 1 to 32, and Once enabled"),
            Event::Timer{seconds:s} if !seconds(*s)||(!rule.once&&*s<1./30.)=>return invalid("A repeating timer must yield for at least one native tick; maximum delay is one hour"),
            _=>(),
        }
        for (index, action) in rule.actions.iter().enumerate() {
            match action {
                Action::FinishMission { .. } if !campaign_sequence || !rule.once || (index + 1 != rule.actions.len() && rule.branch.as_ref().and_then(|b| b.otherwise_from) != Some(index + 1)) =>
                    return invalid("Finish mission must be the last step of a campaign sequence with Once enabled."),
                Action::FinishMission { next_level: Some(level) } => {
                    if !matches!(doc.runtime_id, crate::runtime::RuntimeId::MccSteam |
                        crate::runtime::RuntimeId::HaloCustomEdition | crate::runtime::RuntimeId::ChupathingyCe)
                        || !crate::creative::valid_campaign_level(level) {
                        return invalid("Choose an MCC or Custom Edition campaign and enter a map name without the folder or .map extension.");
                    }
                    if level == &crate::quickforge::scenario_stem(&doc.name) {
                        return invalid("Choose another map. A mission cannot lead back to itself.");
                    }
                }
                Action::TimedEncounter { encounter_name, additional_groups, seconds } => {
                    if !campaign_sequence || !rule.once || !(1..=1092).contains(seconds) {
                        return invalid("A timed encounter needs a campaign sequence with Once enabled and a limit of 1–1092 seconds.");
                    }
                    let mut selected=std::collections::BTreeSet::new();
                    let (mut normal,mut insane)=(false,false);
                    for name in std::iter::once(encounter_name).chain(additional_groups) {
                        let Some(group)=doc.campaign_encounters.iter().find(|group| group.name == *name && !group.start_active)
                            .filter(|_| selected.insert(name) && crate::creative::script_ident(name)) else {
                            return invalid("Choose distinct groups and turn off Create actors when the map starts before using a timed encounter.");
                        };
                        normal |= group.difficulty.as_ref().map_or(group.count, |d| d.normal)>0;
                        insane |= group.difficulty.as_ref().map_or(group.count, |d| d.insane)>0;
                        if rule.enabled {
                            let owners = logic.rules.iter().filter(|r| r.enabled).flat_map(|r| &r.actions)
                                .filter(|a| match a {
                                    Action::TimedEncounter{encounter_name,additional_groups,..} =>
                                        encounter_name==name || additional_groups.contains(name),
                                    Action::AiPlace{encounter_name} => encounter_name==name,
                                    _=>false,
                                }).count();
                            if owners != 1 {
                                return invalid("Another step spawns a group used in this timed encounter. Choose a different group.");
                            }
                        }
                    }
                    if rule.enabled {
                        if !normal || !insane {
                            return invalid("Timed fights need at least one enemy on both Normal and Insane. Raise the squad counts or turn off Retry on timeout.");
                        }
                        if logic.rules.iter().any(|other| other.enabled && other.id != rule.id &&
                            other.actions.iter().any(|a| matches!(a, Action::Checkpoint | Action::SaveAndWait | Action::TimedEncounter{..}))) {
                            return invalid("Keep checkpoint steps in the timed encounter sequence so another sequence cannot replace its retry point.");
                        }
                    }
                }
                Action::Checkpoint | Action::SaveAndWait if !campaign_sequence =>
                    return invalid("Checkpoints require an editable campaign"),
                Action::Alliance { first, second, .. } => {
                    let valid = |team: &str| matches!(team, "player" | "human" | "covenant" | "flood" | "sentinel");
                    if !campaign_sequence || first == second || !valid(first) || !valid(second) {
                        return invalid("Choose two different supported campaign teams for an alliance");
                    }
                }
                Action::ChangeVariable { number: 0 | i16::MIN, .. } =>
                    return invalid("Change variable needs a nonzero amount from -32767 to 32767."),
                Action::SetVariable { name, .. } | Action::ChangeVariable { name, .. } => check_variable(name, false)?,
                Action::WaitForVariable { name, .. } => check_variable(name, true)?,
                Action::DevicePosition { target_id, value }
                | Action::DevicePower { target_id, value } => {
                    if !devices.contains(target_id.as_str()) || !unit(*value) {
                        return invalid(format!(
                            "Logic rule '{}' needs a bound device and value 0–1",
                            rule.name
                        ));
                    }
                }
                Action::AiVehicleLoad{target_id,encounter_name,seat,unload_at,minimum_ride_seconds}=>{
                    if minimum_ride_seconds.is_some_and(|duration| !seconds(duration) || unload_at.is_none()) {
                        return invalid("Choose a drop-off area and a minimum ride time from 0 to 3600 seconds.");
                    }
                    if unload_at.as_ref().is_some_and(|id| !logic.triggers.iter().any(|t| t.id==*id)) {
                        return invalid("Choose an existing area for passenger drop-off.");
                    }
                    crew_population(doc,target_id,encounter_name,seat)?;
                    if rule.enabled&&!crew_owners.insert(encounter_name){return invalid("One enabled AI seating owner per encounter; disable or edit the existing connection");}
                }
                Action::AiPlace { encounter_name } | Action::WaitForEncounterClear { encounter_name } => {
                    let group = doc.campaign_encounters.iter().find(|group| group.name == *encounter_name);
                    if !campaign_sequence || !crate::creative::script_ident(encounter_name) || group.is_none() {
                        return invalid("Choose an authored encounter in editable Campaign source");
                    }
                    if let Action::AiPlace { .. } = action {
                        if group.is_some_and(|group| group.start_active) {
                            return invalid("Turn off this encounter's Start active option before spawning it from Logic / Events");
                        }
                    }
                }
                Action::Objective { text } if !campaign_sequence || text.trim().is_empty()
                    || text.encode_utf16().count() > 254 || text.contains('%') || text.chars().any(char::is_control) =>
                    return invalid("An objective needs editable Campaign source and 1–254 characters without percent or control characters"),
                Action::WakeScript { script_name } if !crate::creative::script_ident(script_name)
                    || script_name.to_ascii_lowercase().starts_with("gs_") =>
                    return invalid("Start script requires a valid, non-reserved dormant script name"),
                Action::ReleaseSupplies {target_id} if rule.enabled => {
                    if !(matches!(rule.event,Event::WaveCleared{..} | Event::SurvivalEnded { victory: true }) || (campaign_sequence && rule.once))
                        || !doc.placements.iter().any(|p|
                        p.id==*target_id && matches!(p.tag_class.as_str(),"weap"|"eqip")) {
                        return invalid("Release supplies requires a placed weapon or equipment and a campaign event with Once enabled or a survival wave clear or victory");
                    }
                    if logic.manual_source.is_some() || !supply_owners.insert(target_id) {
                        return invalid("Use generated logic and one release action per supply placement");
                    }
                }
                Action::WaitForArea { trigger_id }
                    if !campaign_sequence || !logic.triggers.iter().any(|t| &t.id == trigger_id) =>
                    return invalid(format!("Choose a destination trigger in an editable campaign for '{}'", rule.name)),
                Action::Delay { seconds: s } if !seconds(*s) => {
                    return invalid("Logic delays must be finite within one hour")
                }
                _ => (),
            }
        }
        if rule
            .condition
            .as_ref()
            .is_some_and(|c| !devices.contains(c.target_id.as_str()) || !unit(c.at_least))
        {
            return invalid("A device condition needs a bound device and threshold 0–1");
        }
    }
    if logic
        .manual_source
        .as_ref()
        .is_some_and(|s| s.is_empty() || s.len() > 65536 || s.bytes().any(|b| b == 0 || b > 127))
    {
        return invalid("Manual HaloScript must be nonempty ASCII source within 64 KiB; native compilation still validates semantics");
    }
    validate_handwritten_sources(&logic.handwritten_sources)?;
    let (files, bytes) = if doc.runtime_id == crate::runtime::RuntimeId::MccSteam {
        (16, 1024 * 1024)
    } else {
        (8, 256 * 1024)
    };
    let generated = 1 + usize::from(doc.runtime_id == crate::runtime::RuntimeId::MccSteam);
    if logic.handwritten_sources.len() + generated > files
        || logic
            .handwritten_sources
            .iter()
            .any(|s| s.content.len() > bytes)
    {
        return invalid(format!("Selected target permits {files} script source files and {bytes} bytes per file; generated/global source counts toward that budget. No source was omitted or truncated"));
    }
    Ok(())
}
fn real(v: f32) -> String {
    format!("{v:.6}")
}
fn ticks(v: f32) -> u32 {
    ((v * 30.).round() as u32).max(1)
}
fn sleep_lines(seconds: f32) -> impl Iterator<Item = String> {
    // HaloScript sleep accepts a signed short. Preserve multi-minute timers.
    let ticks = ticks(seconds);
    (0..ticks).step_by(i16::MAX as usize).map(move |elapsed| {
        format!("  (sleep {})", (ticks - elapsed).min(i16::MAX as u32))
    })
}
fn objective_name(rule: &Rule, step: usize) -> String {
    format!("{}_{step}", native_name("obj", &rule.id))
}
pub(crate) fn objective_messages(doc: &QuickForgeDocument) -> Vec<crate::firefight::NativeRoundHudMessage> {
    doc.logic.iter().flat_map(|logic| &logic.rules).filter(|rule| rule.enabled)
        .flat_map(|rule| rule.actions.iter().enumerate().filter_map(move |(step, action)| {
            if let Action::Objective { text } = action {
                Some(crate::firefight::NativeRoundHudMessage { name: objective_name(rule, step), text: text.clone() })
            } else { None }
        })).collect()
}
fn vehicle_occupied(doc: &QuickForgeDocument, id: &str) -> String {
    let vehicle = doc.placements.iter().find(|p| p.id == id)
        .and_then(|p| p.native_name.as_deref()).expect("validated vehicle event");
    format!("(> (list_count (vehicle_riders (unit {vehicle}))) 0)")
}
fn volume(logic: &Document, id: &str) -> String {
    let name = logic.triggers.iter().find(|t| t.id == id).map(trigger_name)
        .unwrap_or_else(|| native_name("tv", id));
    format!("(volume_test_objects {name} (players))")
}
// Use stable names across rule reordering. Never interpolate a creator label into HSC.
fn variables(logic: &Document) -> BTreeSet<&str> {
    logic.rules.iter().filter(|r| r.enabled).flat_map(|r| &r.actions)
        .filter_map(|action| match action {
            Action::SetVariable { name, .. } | Action::ChangeVariable { name, .. } => Some(name.as_str()),
            _ => None,
        }).collect()
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Comparison {
    AtLeast, Above, Equal, NotEqual, Below, AtMost,
}

fn variable_condition(name: &str, threshold: i16, comparison: Option<Comparison>) -> String {
    let variable = native_name("var", name);
    let operator = match comparison.unwrap_or(Comparison::AtLeast) {
        Comparison::AtLeast => ">=",
        Comparison::Above => ">",
        Comparison::Equal => "=",
        Comparison::NotEqual => return format!("(not (= {variable} {threshold}))"),
        Comparison::Below => "<",
        Comparison::AtMost => "<=",
    };
    format!("({operator} {variable} {threshold})")
}

pub(crate) fn competing_mission_spawn<'a>(logic: &'a Document, name: &str, rescue: bool) -> Option<&'a Rule> {
    logic.rules.iter().find(|rule| rule.enabled && rule.actions.iter().any(|action| match action {
        Action::TimedEncounter { encounter_name, additional_groups, .. } =>
            encounter_name == name || additional_groups.iter().any(|group| group == name),
        Action::AiPlace { encounter_name } => rescue && encounter_name == name,
        _ => false,
    }))
}

fn scripted_ai(doc:&QuickForgeDocument)->bool {
    doc.game_mode=="campaign" && doc.campaign_encounters.iter().any(|e|e.spawner.as_ref().is_some_and(|s|s.scripted()))
}
pub fn has_source(doc:&QuickForgeDocument)->bool {
    scripted_ai(doc) || doc.logic.is_some() || crate::quickforge::campaign_profile(doc).is_some() || doc.placements.iter().any(|p|p.native_name.is_some()||p.transport_signals.is_some())
}
fn effective_logic(doc:&QuickForgeDocument)->Option<Cow<'_,Document>> {
    doc.logic.as_ref().map(Cow::Borrowed).or_else(||(scripted_ai(doc)||crate::quickforge::campaign_profile(doc).is_some()||doc.placements.iter().any(|p|p.native_name.is_some()||p.transport_signals.is_some())).then(||Cow::Owned(Document {
        schema_version:1,triggers:vec![],devices:vec![],rules:vec![],manual_source:None,handwritten_sources:vec![],
    })))
}
pub fn generate(doc: &QuickForgeDocument) -> Result<Option<Source>> {
    validate(doc)?;
    let effective=effective_logic(doc);
    let Some(logic) = effective.as_deref() else {
        return Ok(None);
    };
    let mut lines = vec![
        "; Generated from Spark Logic / Events; ordinary Halo 1 HaloScript.".into(),
        "; Native named objects and volumes are supplied by the scenario plan.".into(),
        "(global boolean gs_logic_ready false)".into(),
    ];
    for name in variables(logic) {
        lines.push(format!("(global short {} 0)", native_name("var", name)));
    }
    for team in conquest_bindings(doc)?.awards {
        lines.push(format!("(global boolean gs_scoring_{team} false)"));
    }
    lines.push("(script startup gs_logic_init".into());
    for device in &logic.devices {
        let name = device_name(logic, &device.placement_id);
        if doc.placements.iter().any(|p| p.id == device.placement_id && p.tag_class == "mach") {
            lines.push(format!("  (device_operates_automatically_set {name} false)"));
        }
        lines.push(format!(
            "  (device_set_power {name} {})",
            if device.powered { "1.0" } else { "0.0" }
        ));
        // The linked control owns the starting position of every machine on its group.
        if device.position_control_id.is_none() {
            lines.push(format!("  (device_set_position_immediate {name} {})", real(device.initial_position)));
        }
    }
    if crate::quickforge::campaign_profile(doc).is_some() {
        lines.extend([
            "  (sleep_until (> (unit_get_health (unit (list_get (players) 0))) 0) 1)".into(),
            format!("  (player_add_equipment (unit (list_get (players) 0)) {} true)",crate::quickforge::CAMPAIGN_PROFILE_NAME),
        ]);
    }
    lines.extend(["  (set gs_logic_ready true)".into(), ")".into()]);
    let mut regions = vec![];
    if doc.game_mode=="campaign" {
        for (i,entry) in doc.campaign_encounters.iter().enumerate() {
            let Some(s)=entry.spawner.as_ref().filter(|s|s.scripted()) else {continue};
            let first_line=lines.len()+1;
            let name=format!("gs_spawn_{i}");
            let target=format!("{}/source_squad",entry.name);
            if s.minimum.is_some(){lines.push(format!("(global short gs_size_{i} 0)"));}
            let mode=if s.respawn_seconds.is_some(){"continuous"}else{"startup"};
            lines.push(format!("(script {mode} {name}"));
            lines.push("  (sleep_until gs_logic_ready 1)".into());
            if let Some(low)=s.minimum{
                lines.push(format!("  (set gs_size_{i} (random_range {low} {}))",entry.count+1));
                for j in 0..entry.count{
                    lines.push(format!("  (if (> gs_size_{i} {j}) (ai_spawn_actor {target}))"));
                }
            }else{
                lines.push(format!("  (ai_place {})",entry.name));
            }
            if let Some(seconds)=s.respawn_seconds{
                lines.push("  (sleep 1)".into());
                lines.push(format!("  (sleep_until (= (ai_living_count {}) 0) 1)",entry.name));
                let mut ticks=u32::from(seconds)*30;
                while ticks>0 {let n=ticks.min(30000);lines.push(format!("  (sleep {n})"));ticks-=n;}
                lines.push(format!("  (sleep_until (= (ai_living_count {}) 0) 1)",entry.name));
            }
            lines.push(")".into());
            regions.push(SourceRegion{rule_id:format!("spawner-{}",entry.name),name:format!("AI spawner {}",entry.name),native_name:name,first_line,last_line:lines.len()});
        }
    }
    let groups = position_groups(doc, logic);
    for rule in logic.rules.iter().filter(|r| r.enabled) {
        let name = native_name("evt", &rule.id);
        let first_line = lines.len() + 1;
        lines.push(format!(
            "(script {} {name}",
            if rule.once { "startup" } else { "continuous" }
        ));
        lines.push("  (sleep_until gs_logic_ready 1)".into());
        match &rule.event {
            Event::Enter { trigger_id } => {
                lines.push(format!("  (sleep_until {} 1)", volume(logic, trigger_id)))
            }
            Event::Exit { trigger_id } => lines.extend([
                format!("  (sleep_until {} 1)", volume(logic, trigger_id)),
                format!("  (sleep_until (not {}) 1)", volume(logic, trigger_id)),
            ]),
            Event::Variable { name, at_least, comparison } =>
                lines.push(format!("  (sleep_until {} 1)", variable_condition(name, *at_least, *comparison))),
            Event::Conquest { signal, percent } => lines.push(format!("  (sleep_until {} 1)", conquest_condition(signal, *percent))),
            Event::Timer { seconds } => lines.extend(sleep_lines(*seconds)),
            Event::SurvivalEnded { victory } => {
                // gs_firefight sets 4 only after the last round and final player health check.
                let outcome = if *victory { 4 } else { 5 };
                lines.push(format!("  (sleep_until (= gs_ff_state {outcome}) 1)"));
            }
            Event::WaveCleared { wave, round } => {
                let round = round.unwrap_or(1);
                // The controller advances the round before replacing the old wave
                // and clear state. Let that transition finish, even for one-wave rounds.
                if round > 1 {
                    lines.push(format!("  (sleep_until (= gs_ff_round {round}) 1)"));
                    lines.push("  (sleep 1)".into());
                }
                lines.push(format!(
                    "  (sleep_until (and (= gs_ff_round {round}) (= gs_ff_wave {wave}) (= gs_ff_state 3)) 1)"
                ));
            }
            Event::VehicleOccupied { target_id } =>
                lines.push(format!("  (sleep_until {} 1)", vehicle_occupied(doc, target_id))),
            Event::VehicleEmpty { target_id } => {
                let occupied = vehicle_occupied(doc, target_id);
                lines.extend([format!("  (sleep_until {occupied} 1)"), format!("  (sleep_until (not {occupied}) 1)")]);
            }
        }
        if let Some(condition) = &rule.condition {
            lines.push(format!(
                "  (if (>= (device_get_position {}) {}) (begin",
                device_name(logic, &condition.target_id),
                real(condition.at_least)
            ));
        }
        // Evaluate exactly once. A step can change the tested variable or yield.
        if let Some(branch) = &rule.branch {
            let predicate = variable_condition(&branch.name, branch.value, Some(branch.comparison));
            lines.push(format!("  (if {predicate} (begin"));
        }
        for (step, action) in rule.actions.iter().enumerate() {
            if rule.branch.as_ref().and_then(|b| b.otherwise_from) == Some(step) {
                lines.push("  ) (begin".into());
            }
            if matches!(action, Action::SaveAndWait | Action::TimedEncounter{..}) {
                // Match Mission Director's retry checkpoint. Yield before querying the pending save.
                lines.extend(["  (game_save_no_timeout)".into(), "  (sleep 1)".into(),
                    "  (sleep_until (not (game_saving)) 1)".into()]);
                if let Action::TimedEncounter { encounter_name, additional_groups, seconds } = action {
                    // A normal revert restores this thread before the spawn. Forerunner
                    // can instead respawn only the players after three rapid losses.
                    // If this thread survives the 92-tick loss timer, reset just its
                    // reserved encounter and give the next attempt a fresh deadline.
                    lines.push("  (sleep_until (begin".into());
                    let names=std::iter::once(encounter_name).chain(additional_groups);
                    let mut alive=Vec::new();
                    let mut clear=Vec::new();
                    let mut erase=Vec::new();
                    for name in names {
                        lines.push(format!("    (ai_place {name})"));
                        alive.push(format!("(> (ai_living_count {name}) 0)"));
                        clear.push(format!("(= (ai_living_count {name}) 0)"));
                        erase.push(format!("(ai_erase {name})"));
                    }
                    let predicate=|op:&str,terms:Vec<String>| if terms.len()==1 {terms[0].clone()} else {format!("({op} {})", terms.join(" "))};
                    let started=predicate("or",alive);
                    let cleared=predicate("and",clear);
                    // A blocked spawn must neither hang this script nor count as a victory.
                    // Allow one configured interval to spawn, then the full fight interval.
                    let ticks=u32::from(*seconds)*30;
                    lines.push(format!("    (sleep_until {started} 1 {ticks})"));
                    lines.push(format!("    (if (if {started} (begin"));
                    lines.push(format!("      (sleep_until {cleared} 1 {ticks})"));
                    lines.push(format!("      {cleared}) false) true"));
                    lines.push(format!("      (begin (game_lost) (sleep 120) {} (sleep 1) false))) 1)",erase.join(" ")));
                }
                continue;
            }
            if let Action::AiVehicleLoad{target_id,encounter_name,seat,unload_at,minimum_ride_seconds}=action {
                let vehicle=doc.placements.iter().find(|p|p.id==*target_id).unwrap().native_name.as_deref().unwrap();
                lines.push(format!("  (sleep_until (and (> (ai_living_count {encounter_name}) 0) (> (unit_get_health (unit {vehicle})) 0)) 1)"));
                lines.push(format!("  (vehicle_load_magic (unit {vehicle}) \"{seat}\" (ai_actors {encounter_name}))"));
                if let Some(destination)=unload_at {
                    let area=logic.triggers.iter().find(|t|t.id==*destination)
                        .map(trigger_name).ok_or_else(||crate::SparkError::Invalid("Choose a passenger drop-off area.".into()))?;
                    let count=crew_population(doc,target_id,encounter_name,seat)?;
                    let alive=format!("(> (unit_get_health (unit {vehicle})) 0)");
                    let arrived=format!("(volume_test_object {area} {vehicle})");
                    // Existing drops wait one tick. Only test the area after the requested ride.
                    lines.extend(sleep_lines(minimum_ride_seconds.unwrap_or(0.0)));
                    lines.push(format!("  (sleep_until (or (not {alive}) (= (ai_living_count {encounter_name}) 0) {arrived}) 1)"));
                    // Exit only assigned actors still riding this vehicle. Never unload a whole seat range.
                    lines.push(format!("  (if (and {alive} {arrived}) (begin"));
                    for index in (0..count).rev() {
                        let actor=format!("(unit (list_get (ai_actors {encounter_name}) {index}))");
                        lines.push(format!("    (if (> (list_count (ai_actors {encounter_name})) {index}) (if (vehicle_test_seat {vehicle} \"{seat}\" {actor}) (unit_exit_vehicle {actor})))"));
                    }
                    lines.push("  ))".into());
                }
                continue;
            }
            if let Action::AwardTicket { team } = action {
                // The host consumes one rising edge and needs a low scoring tick
                // to rearm. Serialize overlapping objectives for each team.
                lines.extend([
                    format!("  (sleep_until (not gs_scoring_{team}) 1)"),
                    format!("  (set gs_scoring_{team} true)"),
                    format!("  (device_group_set gs_score_{team} 1.0)"),
                    "  (sleep 2)".into(),
                    format!("  (device_group_set gs_score_{team} 0.0)"),
                    "  (sleep 2)".into(),
                    format!("  (set gs_scoring_{team} false)"),
                ]);
                continue;
            }
            if let Action::Delay { seconds } = action {
                lines.extend(sleep_lines(*seconds));
                continue;
            }
            if let Action::DevicePosition { target_id, .. } = action {
                if matches!(rule.event, Event::VehicleOccupied { .. } | Event::VehicleEmpty { .. })
                    && groups.iter().any(|g| g.change_once && &g.owner.placement_id == target_id) {
                    lines.push(format!("  (device_group_change_only_once_more_set {} true)", native_name("dg", target_id)));
                }
            }
            lines.push(match action {
                Action::SaveAndWait | Action::TimedEncounter{..} => unreachable!("handled above"),
                Action::WaitForArea { trigger_id } =>
                    format!("  (sleep_until {} 1)", volume(logic, trigger_id)),
                Action::FinishMission { next_level: None } => "  (game_won)".into(),
                Action::FinishMission { next_level: Some(level) } => format!("  (map_name \"{level}\")"),
                Action::Checkpoint => "  (game_save)".into(),
                Action::Alliance { first, second, allied } =>
                    format!("  ({} {first} {second})", if *allied { "ai_allegiance" } else { "ai_allegiance_remove" }),
                Action::SetVariable { name, number } =>
                    format!("  (set {} {number})", native_name("var", name)),
                Action::ChangeVariable { name, number } => {
                    let id = native_name("var", name);
                    // Guard before arithmetic so a short never wraps past a threshold.
                    let (compare, limit, op) = if *number > 0 { (">", 32767, "+") } else { ("<", -32767, "-") };
                    let edge = limit - i32::from(*number);
                    let amount = number.unsigned_abs();
                    format!("  (if ({compare} {id} {edge}) (set {id} {limit}) (set {id} ({op} {id} {amount})))")
                }
                Action::WaitForVariable { name, at_least, comparison } =>
                    format!("  (sleep_until {} 1)", variable_condition(name, *at_least, *comparison)),
                Action::HillLock { hill, locked, .. } => format!("  (device_group_set gs_hill_{hill}_locked {})", if *locked { "1.0" } else { "0.0" }),
                Action::DevicePosition { target_id, value } => format!(
                    "  (device_set_position {} {})",
                    device_name(logic, target_id),
                    real(*value)
                ),
                Action::DevicePower { target_id, value } => format!(
                    "  (device_set_power {} {})",
                    device_name(logic, target_id),
                    real(*value)
                ),
                Action::AiPlace { encounter_name } => format!("  (ai_place {encounter_name})"),
                Action::WaitForEncounterClear { encounter_name } =>
                    format!("  (sleep_until (= (ai_living_count {encounter_name}) 0) 1)"),
                Action::Objective { .. } => format!("  (hud_set_objective_text {})", objective_name(rule, step)),
                Action::WakeScript { script_name } => format!("  (wake {script_name})"),
                Action::ReleaseSupplies { target_id } => format!("  (object_create {})", native_name("supply",target_id)),
                Action::AwardTicket { .. } | Action::Delay { .. } | Action::AiVehicleLoad { .. } => unreachable!("handled above"),
            });
        }
        if rule.branch.is_some() { lines.push("  ))".into()); }
        if rule.condition.is_some() {
            lines.push("  ))".into());
        }
        if !rule.once {
            let reset = match &rule.event {
                Event::Variable { name, at_least, comparison } => Some(variable_condition(name, *at_least, *comparison)),
                Event::Conquest { signal, percent } => Some(conquest_condition(signal, *percent)),
                Event::Enter { trigger_id } => Some(volume(logic, trigger_id)),
                Event::VehicleOccupied { target_id } => Some(vehicle_occupied(doc, target_id)),
                _ => None,
            };
            if let Some(active) = reset {
                lines.push(format!("  (sleep_until (not {active}) 1)"));
            }
        }
        lines.push(")".into());
        regions.push(SourceRegion {
            rule_id: rule.id.clone(),
            name: rule.name.clone(),
            native_name: name,
            first_line,
            last_line: lines.len(),
        });
    }
    let content = logic
        .manual_source
        .clone()
        .unwrap_or_else(|| lines.join("\n") + "\n");
    let mut refs = std::collections::BTreeSet::<String>::new();
    let campaign = doc.game_mode == "campaign" && logic.manual_source.is_none();
    if campaign {
        if crate::quickforge::campaign_profile(doc).is_some() {
            refs.insert(format!("starting_profile:{}", crate::quickforge::CAMPAIGN_PROFILE_NAME));
        }
        for device in &logic.devices {
            refs.insert(format!("device:{}", device_name(logic, &device.placement_id)));
        }
        for entry in &doc.campaign_encounters {
            if entry.spawner.as_ref().is_some_and(|s| s.scripted()) {
                refs.insert(format!("ai_encounter:{}/source_squad", entry.name));
            }
        }
        let area = |id: &str| logic.triggers.iter().find(|t| t.id == id)
            .map(|t| format!("trigger_volume:{}", trigger_name(t)));
        let vehicle = |id: &str| doc.placements.iter().find(|p| p.id == id)
            .and_then(|p| p.native_name.as_ref()).map(|name| format!("vehicle:{name}"));
        for rule in logic.rules.iter().filter(|r| r.enabled) {
            match &rule.event {
                Event::Enter { trigger_id } | Event::Exit { trigger_id } => refs.extend(area(trigger_id)),
                Event::VehicleOccupied { target_id } | Event::VehicleEmpty { target_id } => refs.extend(vehicle(target_id)),
                _ => {}
            }
            for (step, action) in rule.actions.iter().enumerate() {
                match action {
                    Action::WaitForArea { trigger_id } => refs.extend(area(trigger_id)),
                    Action::AiVehicleLoad { target_id, encounter_name, unload_at, .. } => {
                        refs.extend(vehicle(target_id));
                        refs.extend(unload_at.as_deref().and_then(area));
                        refs.insert(format!("ai_encounter:{encounter_name}"));
                    }
                    Action::AiPlace { encounter_name } | Action::WaitForEncounterClear { encounter_name } => {
                        refs.insert(format!("ai_encounter:{encounter_name}"));
                    }
                    Action::TimedEncounter { encounter_name, additional_groups, .. } => {
                        refs.extend(std::iter::once(encounter_name).chain(additional_groups).map(|n| format!("ai_encounter:{n}")));
                    }
                    Action::Objective { .. } => { refs.insert(format!("hud_message:{}", objective_name(rule, step))); }
                    Action::WakeScript { script_name } => { refs.insert(format!("script:{script_name}")); }
                    Action::ReleaseSupplies { target_id } => { refs.insert(format!("object:{}", native_name("supply", target_id))); }
                    Action::FinishMission { next_level: Some(level) } => { refs.insert(format!("map:{level}")); }
                    _ => {}
                }
            }
        }
    }
    Ok(Some(Source {
        filename: "gs_logic.hsc".into(),
        sha256: crate::studio_native::digest(content.as_bytes()),
        content,
        regions,
        dependencies: refs.into_iter().collect(),
        hud_messages: if campaign { objective_messages(doc) } else { vec![] },
        manual: logic.manual_source.is_some(),
    }))
}
fn set(args: &mut Vec<String>, field: impl Into<String>, value: impl Into<String>) {
    args.extend(["-S".into(), field.into(), value.into()]);
}
fn vector(v: [f32; 3]) -> String {
    v.map(real).join(",")
}
/// Invader operates on stock native fields; the sidecar never becomes tag data.
use crate::maps::ScenarioLogicVolumeGeometry as TriggerGeometry;
fn trigger_geometry(trigger:&Trigger)->Result<TriggerGeometry>{
    if trigger.rotation[0].abs()>0.00001||trigger.rotation[1].abs()>0.00001 {
        return invalid("Native trigger volumes currently support yaw rotation; X/Y tilt is not implemented");
    }
    let (s,c)=trigger.rotation[2].sin_cos();let [x,y,z]=trigger.dimensions.map(|value|-value/2.);
    Ok(TriggerGeometry{forward:[c,s,0.],up:[0.,0.,1.],corner:[trigger.position[0]+c*x-s*y,trigger.position[1]+s*x+c*y,trigger.position[2]+z],dimensions:trigger.dimensions})
}
/// Checks the same basis/corner used by source generation, without executing any script.
pub fn verify_marker_readback(doc:&QuickForgeDocument,read:&crate::maps::ScenarioLogicReadback)->Result<()> {
    validate(doc)?;
    let Some(logic)=effective_logic(doc) else{return Ok(());};
    if read.names.len()!=logic.devices.len()+doc.placements.iter().filter(|p|p.native_name.is_some()).count()+scheduled_supplies(doc,&logic)?.len()||read.volumes.len()!=logic.triggers.len(){return invalid("Compiled Logic marker inventory differs from authored source");}
    let signals = signal_groups(doc)?;
    let controls = position_groups(doc, &logic);
    let groups = signals.iter().map(|(name, value)| (name.clone(), *value, false))
        .chain(controls.iter().map(|g| (native_name("dg", &g.owner.placement_id), g.owner.initial_position, g.change_once)));
    if (!signals.is_empty() || doc.placements.iter().any(|p| p.transport_signals.is_some()) || !controls.is_empty()) &&
        (read.groups.len() != signals.len() + controls.len() ||
        read.groups.iter().zip(groups).any(|(actual, (name, value, once))| actual.name != name ||
            (actual.initial_value - value).abs() > 0.000001 || !actual.initial_value.is_finite() || actual.flags != u32::from(once)))
    {
        return invalid("Compiled device groups differ from the reviewed signals, switches, garage doors or Survival gates");
    }
    if !signals.is_empty() && read.devices.iter().any(|device|
        [device.power_group, device.position_group].into_iter().any(|group| match group {
            None => true, Some(index) => index >= 0 && (index as usize) < signals.len(),
        })
    ) {
        return invalid("Transport boarding/recall/landing groups must not drive any device power or position");
    }
    for (index,binding) in logic.devices.iter().enumerate(){
        let source=doc.placements.iter().find(|value|value.id==binding.placement_id).ok_or_else(||crate::SparkError::Invalid("Authored Logic device disappeared".into()))?;
        let array_index=doc.placements.iter().filter(|value|value.tag_class==source.tag_class).position(|value|value.id==source.id).unwrap();
        let name=&read.names[index];let native_type=if source.tag_class=="ctrl"{8}else{7};
        let compiled=read.devices.iter().find(|value|value.class==source.tag_class&&value.index==array_index)
            .ok_or_else(||crate::SparkError::Invalid("Compiled named device is unavailable".into()))?;
        if name.name!=device_name(&logic,&binding.placement_id)||name.object_type!=native_type||name.object_index<0||name.object_index as usize!=array_index||
            compiled.name_index<0||compiled.name_index as usize!=index||!compiled.tag_path.replace('\\',"/").eq_ignore_ascii_case(&source.tag_path.replace('\\',"/"))||
            !crate::native_operations::positions_close(source.position,compiled.position)
            || (!controls.is_empty() && (compiled.power_group != Some(-1)
                || compiled.position_group != Some(linked_position_group(binding, &controls, signals.len())))) {
            return invalid(format!("Compiled Logic device {} name/index/tag/position or wiring differs from source",source.name));
        }
        if (binding.position_control_id.is_some() || controls.iter().any(|g| g.change_once && g.owner.placement_id == binding.placement_id))
            && compiled.manual_activation != Some(true) {
            return invalid(format!("Compiled position switch target {} can operate automatically or its machine flag is unreadable", source.name));
        }
        if controls.iter().any(|g| !g.change_once && g.owner.placement_id == binding.placement_id)
            && compiled.interaction_disabled != Some(false)
        {
            return invalid(format!("Compiled position switch {} blocks player interaction or its placement flag is unreadable", source.name));
        }
    }
    for (offset,source) in doc.placements.iter().filter(|p|p.native_name.is_some()).enumerate(){
        let index=logic.devices.len()+offset;
        let vehicle_index=doc.placements.iter().filter(|p|p.tag_class=="vehi").position(|p|p.id==source.id).unwrap();
        let name=&read.names[index];let compiled=read.vehicles.iter().find(|p|p.index==vehicle_index)
            .ok_or_else(||crate::SparkError::Invalid("Compiled named vehicle is unavailable".into()))?;
        let rotation=crate::quickforge::scenario_rotation(source.rotation);
        if name.name!=source.native_name.as_deref().unwrap()||name.object_type!=1||name.object_index<0||name.object_index as usize!=vehicle_index||
            compiled.name_index<0||compiled.name_index as usize!=index||!compiled.tag_path.replace('\\',"/").eq_ignore_ascii_case(&source.tag_path.replace('\\',"/"))||
            !crate::native_operations::positions_close(source.position,compiled.position)||!crate::native_operations::positions_close(rotation,compiled.rotation_radians){
            return invalid(format!("Compiled vehicle {} name/index/tag/pose differs from source",source.name));
        }
    }
    for (source,compiled) in logic.triggers.iter().zip(&read.volumes){
        let expected=trigger_geometry(source)?;
        let actual=compiled.geometry.as_ref().ok_or_else(||crate::SparkError::Invalid("Compiled trigger has no oriented geometry; expected native rotational volume".into()))?;
        if compiled.name!=trigger_name(source)||compiled.kind!=1||
            ![(expected.forward,actual.forward),(expected.up,actual.up),(expected.corner,actual.corner),(expected.dimensions,actual.dimensions)]
                .into_iter().all(|(a,b)|crate::native_operations::positions_close(a,b)) {
            return invalid(format!("Compiled trigger {} name/type/basis/corner/dimensions differ from source",source.name));
        }
    }
    Ok(())
}

/// Authoritative source guard for Forerunner's existing native hub contract.
/// Collision/use distance and gameplay remain separate native acceptance gates.
pub fn validate_extraction_layout(doc:&QuickForgeDocument,activation_powered:bool)->Result<()> {
    let logic=doc.logic.as_ref().ok_or_else(||crate::SparkError::Invalid("Extraction needs native controls and volumes".into()))?;
    if logic.manual_source.is_some(){return invalid("Handwritten startup owns extraction power; reconcile it before preparing");}
    let zone=|name:&str|->Result<&Trigger>{let found=logic.triggers.iter().filter(|t|trigger_name(t)==name).collect::<Vec<_>>();if found.len()!=1{return invalid(format!("Extraction needs one named {name} volume"));}Ok(found[0])};
    let hub=zone("extraction_return")?;let field=zone("extraction_zone")?;
    let inside=|point:[f32;3],volume:&Trigger|trigger_geometry(volume).is_ok_and(|geometry|geometry.contains(point));
    for(name,powered)in[("extraction_deploy",true),("extraction_activate",activation_powered),("extraction_loadout",true),("extraction_debrief",true)] {
        let rows=logic.devices.iter().filter(|d|d.native_name.as_deref()==Some(name)).collect::<Vec<_>>();
        if rows.is_empty() && matches!(name, "extraction_loadout" | "extraction_debrief") { continue; }
        if rows.len()!=1||rows[0].powered!=powered||!rows[0].initial_position.is_finite()||!(0. ..0.5).contains(&rows[0].initial_position){return invalid("Extraction native control power/position is incomplete");}
        let placements=doc.placements.iter().filter(|p|p.id==rows[0].placement_id&&p.tag_class=="ctrl").collect::<Vec<_>>();if placements.len()!=1{return invalid("Extraction needs one native control placement per binding");}let p=placements[0].position;
        let valid = if name == "extraction_activate" { inside(p, field) } else { inside(p, hub) && !inside(p, field) };
        if !valid { return invalid(format!("Extraction control {name} is outside its required hub or activation area")); }
    }
    if doc.spawns.is_empty()||doc.spawns.iter().any(|spawn|!inside(spawn.position,hub)||inside(spawn.position,field)){return invalid("Every selectable native player start must be inside the safe hub and outside activation, including hidden or filtered starts");}
    Ok(())
}

pub(crate) fn bound_vehicle(read: &crate::maps::ScenarioLogicReadback, name: &str) -> bool {
    let mut ships = read.names.iter().enumerate().filter(|(_, row)| row.name == name);
    let Some((index, ship)) = ships.next() else { return false; };
    ships.next().is_none() && ship.object_type == 1 &&
        read.vehicles.iter().any(|vehicle| vehicle.class == "vehi" &&
            vehicle.name_index == index as i16 && i16::try_from(vehicle.index).ok() == Some(ship.object_index))
}

/// Read-only compiled marker/start admission for the existing Forerunner mode.
/// The engine still owns control-use behavior, collision, settlement and gameplay.
pub fn validate_compiled_extraction_layout(map: &crate::maps::MapInspection, read: &crate::maps::ScenarioLogicReadback) -> Result<bool> {
    if map.diagnostics.iter().any(|d| d.code == "PLAYER_SPAWNS_UNREADABLE") {
        return invalid("Compiled Extraction player starts are unreadable");
    }
    let has_name = |name: &str| read.names.iter().any(|row| row.name == name);
    let has_volume = |name: &str| read.volumes.iter().any(|row| row.name == name);
    let volume = |name: &str| -> Result<&TriggerGeometry> {
        let rows = read.volumes.iter().filter(|row| row.name == name).collect::<Vec<_>>();
        if rows.len() != 1 || rows[0].kind != 1 {
            return invalid(format!("Compiled Extraction needs one readable rotational {name} volume"));
        }
        rows[0].geometry.as_ref().filter(|geometry| geometry.valid())
            .ok_or_else(|| crate::SparkError::Invalid(format!("Compiled Extraction volume {name} has invalid geometry")))
    };
    let control = |name: &str| -> Result<[f32; 3]> {
        let rows = read.names.iter().enumerate().filter(|(_, row)| row.name == name).collect::<Vec<_>>();
        if rows.len() != 1 || rows[0].1.object_type != 8 || rows[0].1.object_index < 0 {
            return invalid(format!("Compiled Extraction control {name} is missing, ambiguous or has the wrong native type"));
        }
        let (index, binding) = rows[0];
        let devices = read.devices.iter().filter(|d| d.class == "ctrl"
            && d.index == binding.object_index as usize && d.name_index == index as i16).collect::<Vec<_>>();
        if devices.len() != 1 {
            return invalid(format!("Compiled Extraction control {name} has an invalid reverse binding"));
        }
        if devices[0].interaction_disabled != Some(false) {
            return invalid(format!("Compiled Extraction control {name} blocks player interaction or its placement flag is unreadable"));
        }
        Ok(devices[0].position)
    };
    let hub = volume("extraction_return")?;
    let deploy = control("extraction_deploy")?;
    let mut field_zones = Vec::new();
    let shared = has_name("extraction_activate") || has_volume("extraction_zone");
    if shared {
        let field = volume("extraction_zone")?;
        if !field.contains(control("extraction_activate")?) {
            return invalid("Compiled Extraction shared control is outside its activation area");
        }
        field_zones.push(field);
    }
    let mut faction_zones = false;
    for (ship, call, field) in [
        ("extraction_pelican", "extraction_pelican_activate", "extraction_pelican_zone"),
        ("extraction_spirit", "extraction_spirit_activate", "extraction_spirit_zone"),
    ] {
        let override_route = has_name(call) || has_volume(field);
        if !override_route && (shared || !has_name(ship)) { continue; }
        if !bound_vehicle(read, ship) {
            return invalid(format!("Compiled Extraction route {call} needs its named native vehicle {ship}"));
        }
        let zone = volume(field)?;
        if !zone.contains(control(call)?) {
            return invalid(format!("Compiled Extraction control {call} is outside {field}"));
        }
        field_zones.push(zone);
        faction_zones = true;
    }
    if field_zones.is_empty() {
        return invalid("Compiled Extraction needs a shared field route or a complete route for every named dropship");
    }
    if has_name("extraction_spirit") && has_volume("spirit_return") {
        let pad = volume("spirit_return")?;
        if field_zones.iter().any(|field| pad.intersects(field)) {
            return invalid("Compiled Spirit return pad intersects a field Extraction zone");
        }
        faction_zones = true;
    }
    if has_volume("pelican_return") {
        let pad = volume("pelican_return")?;
        if !bound_vehicle(read, "extraction_pelican") {
            return invalid("Compiled Pelican return pad needs one valid native extraction_pelican vehicle binding");
        }
        if field_zones.iter().any(|field| pad.intersects(field)) {
            return invalid("Compiled Pelican return pad intersects a field Extraction zone");
        }
    }
    let in_field = |point| field_zones.iter().any(|field| field.contains(point));
    if !hub.contains(deploy) || in_field(deploy) {
        return invalid("Compiled Extraction deployment control must be inside the hub and outside field zones");
    }
    for name in ["extraction_loadout", "extraction_debrief"] {
        if has_name(name) {
            let point = control(name)?;
            if !hub.contains(point) || in_field(point) {
                return invalid(format!("Compiled Extraction control {name} must be inside the safe hub and outside field zones"));
            }
        }
    }
    let mut starts = map.objects.iter().filter(|object| object.kind == "Player spawn").peekable();
    if starts.peek().is_none() || starts.any(|spawn| !hub.contains(spawn.position) || in_field(spawn.position)) {
        return invalid("Every compiled player start must be inside the safe hub and outside activation");
    }
    Ok(faction_zones)
}

/// Scenario-placed weapons use the scenario ammo fields, overriding the tag’s
/// default loadout even when the weapon is created later by HaloScript.
pub(crate) fn prepare_supply_ammunition(
    doc: &QuickForgeDocument,
    scenario: &str,
    stage: &std::path::Path,
    workspace: &std::path::Path,
    editor: &std::path::Path,
    runner: &crate::build::Runner<'_>,
) -> Result<()> {
    let Some(logic) = effective_logic(doc) else { return Ok(()); };
    let supplies: BTreeSet<_> = scheduled_supplies(doc,&logic)?.into_iter().map(|(id,_)|id).collect();
    let read = |field: &str, tag: &str, option: &str| {
        let args = vec!["-t".into(), stage.to_string_lossy().into_owned(), option.into(), field.into(), tag.into()];
        let value = runner.run(editor, &args, workspace, "logic-supply-ammo-read", 70)?;
        value.trim().parse::<i16>().ok().filter(|value| *value >= 0).ok_or_else(|| {
            crate::SparkError::Invalid(format!("Invalid native {field} in {tag}"))
        })
    };
    let mut magazines = std::collections::BTreeMap::new();
    let mut writes = Vec::new();
    for (row, placement) in doc.placements.iter().filter(|placement| placement.tag_class == "weap").enumerate() {
        if !supplies.contains(placement.id.as_str()) { continue; }
        let weapon = format!("{}.weapon", placement.tag_path.replace('\\', "/"));
        let (loaded, reserved) = if let Some(&ammo) = magazines.get(&weapon) {
            ammo
        } else {
            crate::reject_links(&stage.join(crate::safe_relative(&weapon)?))?;
            if read("magazines", &weapon, "-C")? == 0 { continue; }
            let initial = read("magazines[0].rounds_total_initial", &weapon, "-G")?;
            let reserve_limit = read("magazines[0].rounds_reserved_maximum", &weapon, "-G")?;
            let loaded = initial.min(read("magazines[0].rounds_loaded_maximum", &weapon, "-G")?);
            let ammo = (loaded, (initial - loaded).min(reserve_limit));
            magazines.insert(weapon, ammo);
            ammo
        };
        writes.push((row, loaded, reserved));
    }
    for batch in writes.chunks(48) {
        let mut args = vec!["-t".into(), stage.to_string_lossy().into_owned()];
        for &(row, loaded, reserved) in batch {
            set(&mut args, format!("weapons[{row}].rounds_loaded"), loaded.to_string());
            set(&mut args, format!("weapons[{row}].rounds_reserved"), reserved.to_string());
        }
        args.push(format!("{scenario}.scenario"));
        runner.run(editor, &args, workspace, "logic-supply-ammo", 70)?;
    }
    Ok(())
}

pub fn scenario_commands(doc: &QuickForgeDocument, scenario: &str) -> Result<Vec<ForgeCommand>> {
    validate(doc)?;
    let effective=effective_logic(doc);
    let Some(logic)=effective.as_deref() else{return Ok(vec![]);};
    let tag = format!("{scenario}.scenario");
    let mut commands = vec![];
    let command = |args| ForgeCommand {
        phase: "logic-scenario".into(),
        tool: "invaderEdit".into(),
        args,
        expected_outputs: vec![format!("tags/{}", tag.replace('\\', "/"))],
    };
    let signals = signal_groups(doc)?;
    let controls = position_groups(doc, logic);
    let groups = signals.iter().map(|(name, value)| (name.clone(), *value, false))
        .chain(controls.iter().map(|g| (native_name("dg", &g.owner.placement_id), g.owner.initial_position, g.change_once)));
    for (index, (name, initial_value, once)) in groups.enumerate() {
        let mut args=vec!["-I".into(),"device_groups".into(),"1".into(),"end".into()];
        set(&mut args,format!("device_groups[{index}].name"),name);
        set(&mut args,format!("device_groups[{index}].initial_value"),initial_value.to_string());
        set(&mut args,format!("device_groups[{index}].flags.can_change_only_once"),if once {"1"} else {"0"});
        args.push(tag.clone());let mut group=command(args);group.phase="logic-groups".into();commands.push(group);
    }
    for (i, device) in logic.devices.iter().enumerate() {
        let placement = doc.placements.iter().find(|p| p.id == device.placement_id).unwrap();
        let array = if placement.tag_class == "ctrl" { "controls" } else { "machines" };
        let device_index = doc.placements.iter().filter(|p| p.tag_class == placement.tag_class)
            .position(|p| p.id == device.placement_id).unwrap();
        // Invader marks this Sapien-authored table read-only. Use its documented
        // per-invocation authoring option only for this fresh generated table;
        // forge_build verifies emptiness first and every binding afterward.
        // Cache-only object type/index are deliberately left to the compiler.
        let mut args = vec![
            "-n".into(),
            "-I".into(),
            "object_names".into(),
            "1".into(),
            "end".into(),
        ];
        set(
            &mut args,
            format!("object_names[{i}].name"),
            device_name(logic, &device.placement_id),
        );
        set(
            &mut args,
            format!("{array}[{device_index}].name"),
            i.to_string(),
        );
        set(
            &mut args,
            format!("{array}[{device_index}].power_group"),
            "-1",
        );
        set(
            &mut args,
            format!("{array}[{device_index}].position_group"),
            linked_position_group(device, &controls, signals.len()).to_string(),
        );
        if placement.tag_class == "mach" {
            set(&mut args, format!("{array}[{device_index}].machine_flags.does_not_operate_automatically"), "1");
        } else if controls.iter().any(|g| !g.change_once && g.owner.placement_id == device.placement_id) {
            set(&mut args, format!("{array}[{device_index}].device_flags.not_usable_from_any_side"), "0");
        }
        args.push(tag.clone());
        let mut names = command(args);
        names.phase = "logic-names".into();
        commands.push(names);
    }
    for (offset,placement) in doc.placements.iter().filter(|p|p.native_name.is_some()).enumerate(){
        let index=logic.devices.len()+offset;
        let vehicle_index=doc.placements.iter().filter(|p|p.tag_class=="vehi").position(|p|p.id==placement.id).unwrap();
        let mut args=vec!["-n".into(),"-I".into(),"object_names".into(),"1".into(),"end".into()];
        set(&mut args,format!("object_names[{index}].name"),placement.native_name.clone().unwrap());
        set(&mut args,format!("vehicles[{vehicle_index}].name"),index.to_string());args.push(tag.clone());
        let mut names=command(args);names.phase="logic-names".into();commands.push(names);
    }
    let supply_start=logic.devices.len()+doc.placements.iter().filter(|p|p.native_name.is_some()).count();
    for (offset,(id,name)) in scheduled_supplies(doc,logic)?.into_iter().enumerate() {
        let index=supply_start+offset;
        let pickup=doc.placements.iter().find(|p|p.id==id).unwrap();
        let array=if pickup.tag_class=="weap" {"weapons"} else {"equipment"};
        let row=doc.placements.iter().filter(|p|p.tag_class==pickup.tag_class).position(|p|p.id==id).unwrap();
        let mut args=vec!["-n".into(),"-I".into(),"object_names".into(),"1".into(),"end".into()];
        set(&mut args,format!("object_names[{index}].name"),name);
        set(&mut args,format!("{array}[{row}].name"),index.to_string());
        set(&mut args,format!("{array}[{row}].not_placed.automatically"),"1");
        args.push(tag.clone());
        let mut names=command(args);names.phase="logic-names".into();commands.push(names);
    }
    for (i, trigger) in logic.triggers.iter().enumerate() {
        let mut args = vec![
            "-I".into(),
            "trigger_volumes".into(),
            "1".into(),
            "end".into(),
        ];
        let prefix = format!("trigger_volumes[{i}]");
        // A newly inserted native volume defaults to `fixed`, whose parameters
        // are axis-aligned bounds rather than this authored corner/basis. The
        // engine otherwise tests an empty box even though HSC compiles.
        set(&mut args, format!("{prefix}.type"), "rotational");
        set(
            &mut args,
            format!("{prefix}.name"),
            trigger_name(trigger),
        );
        let geometry=trigger_geometry(trigger)?;
        for (field,value) in [("rotation_vector_forward",geometry.forward),("rotation_vector_up",geometry.up),
            ("starting_corner",geometry.corner),("ending_corner_offset",geometry.dimensions)] {
            set(&mut args,format!("{prefix}.{field}"),vector(value));
        }
        args.push(tag.clone());
        commands.push(command(args));
    }
    Ok(commands)
}
pub fn merge(
    base: &Option<Document>,
    next: &Option<Document>,
    current: &Option<Document>,
) -> Result<Option<Document>> {
    if next == base {
        return Ok(current.clone());
    }
    if current != base && current != next {
        return invalid("Concurrent Logic / Events conflict; both drafts are retained for review");
    }
    Ok(next.clone())
}
/// H1A indexes its conventional globals source even when there are no global
/// definitions. Never replace authored source. Shared by native authored and
/// recovered-project preparation; this is a generated compiler support file.
pub(crate) const H1A_EMPTY_GLOBAL_SOURCE:&[u8]=b"; Spark generated level: no additional global script definitions.\r\n";
pub fn ensure_h1a_global_source(workspace: &std::path::Path) -> Result<std::path::PathBuf> {
    let globals = workspace.join("data/global_scripts.hsc");
    crate::reject_links(&globals)?;
    if !globals.exists() {
        std::fs::create_dir_all(workspace.join("data"))?;
        crate::project::atomic_write(
            &globals,
            H1A_EMPTY_GLOBAL_SOURCE,
            false,
        )?;
    }
    Ok(globals)
}
pub fn script_path(workspace: &std::path::Path, scenario: &str) -> Result<std::path::PathBuf> {
    let scenario = crate::safe_relative(scenario)?;
    Ok(workspace
        .join("data")
        .join(scenario.parent().unwrap())
        .join("scripts/gs_logic.hsc"))
}
/// The native compiler consumes these files as one scenario unit. It remains
/// authoritative for function types, declarations, dependencies and budgets.
pub fn source_modules(doc: &QuickForgeDocument) -> Result<Vec<Source>> {
    let Some(generated) = generate(doc)? else {
        return Ok(vec![]);
    };
    let mut modules = vec![generated];
    for module in doc.logic.iter().flat_map(|logic| &logic.handwritten_sources) {
        modules.push(Source {
            filename: module.filename.clone(),
            content: module.content.clone(),
            sha256: crate::studio_native::digest(module.content.as_bytes()),
            regions: vec![],
            dependencies: vec![],
            hud_messages: vec![],
            manual: true,
        });
    }
    Ok(modules)
}
pub fn export(doc: &QuickForgeDocument, workspace: &std::path::Path, scenario: &str) -> Result<()> {
    let modules = source_modules(doc)?;
    if modules.is_empty() {
        return Ok(());
    }
    let directory = script_path(workspace, scenario)?
        .parent()
        .unwrap()
        .to_owned();
    // Preflight every destination before writing even the generated module.
    // An existing manual file must never be replaced by a partial export.
    for source in &modules {
        let path = directory.join(&source.filename);
        crate::reject_links(&path)?;
        if path.exists() {
            return invalid(format!(
                "Logic export must not overwrite existing script {}; original source is unchanged",
                source.filename
            ));
        }
    }
    for source in &modules {
        let path = directory.join(&source.filename);
        std::fs::create_dir_all(path.parent().unwrap())?;
        crate::project::atomic_write(&path, source.content.as_bytes(), false)?;
    }
    if let Some(source) = modules.first() {
        crate::project::atomic_write(
            &workspace.join("logic-source-map.json"),
            &serde_json::to_vec_pretty(&source)?,
            false,
        )?;
    }
    if modules.len() > 1 {
        crate::project::atomic_write(
            &workspace.join("logic-sources.json"),
            &serde_json::to_vec_pretty(&modules)?,
            false,
        )?;
    }
    Ok(())
}
pub fn verify_exported_sources(
    doc: &QuickForgeDocument,
    workspace: &std::path::Path,
    scenario: &str,
) -> Result<()> {
    let directory = script_path(workspace, scenario)?
        .parent()
        .unwrap()
        .to_owned();
    for module in source_modules(doc)? {
        let input = directory.join(&module.filename);
        crate::reject_links(&input)?;
        if crate::maps::hash_file(&input)? != module.sha256 {
            return invalid(format!("HaloScript {} changed after export; reconcile the originating source before compiling. Edited files remain intact", module.filename));
        }
    }
    Ok(())
}
pub(crate) fn compile(
    doc: &QuickForgeDocument,
    workspace: &std::path::Path,
    scenario: &str,
    edit: &std::path::Path,
    engine: &str,
    runner: &crate::build::Runner<'_>,
) -> Result<()> {
    let Some(source) = generate(doc)? else {
        return Ok(());
    };
    let tag = format!("{scenario}.scenario");
    let tags = workspace.join("tags").to_string_lossy().into_owned();
    // Independently read through the native editor without -n. Names are not
    // trusted merely because a setter returned zero.
    let effective=effective_logic(doc);
    let logic = effective.as_deref().ok_or_else(||crate::SparkError::Invalid("Generated native startup has no source document".into()))?;
    if !source.manual {
        let mut seat_labels=std::collections::BTreeMap::new();let mut reviewed_vehicles=BTreeSet::new();
        for rule in logic.rules.iter().filter(|rule|rule.enabled){for action in &rule.actions{if let Action::AiVehicleLoad{target_id,..}=action{
            if !reviewed_vehicles.insert(target_id){continue;}
            let vehicle=doc.placements.iter().find(|p|p.id==*target_id).unwrap();
            if !seat_labels.contains_key(&vehicle.tag_path){let fields=runner.run(edit,&["-t".into(),tags.clone(),"-L".into(),format!("{}.vehicle",vehicle.tag_path)],workspace,"crew-seats-review",72)?;let labels=crate::native_operations::native_vehicle_seats(&fields)?;
                let drivers=crate::native_operations::native_vehicle_pilot_seats(&fields).ok();
                seat_labels.insert(vehicle.tag_path.clone(),(labels,drivers));}
            let (labels,drivers)=&seat_labels[&vehicle.tag_path];
            verify_vehicle_crew_seats(doc,target_id,labels)?;
            verify_drop_seats(doc,target_id,drivers.as_deref(),labels)?;
        }}}
    }
    let controls = position_groups(doc, logic);
    let signal_count = signal_groups(doc)?.len();
    for (i, binding) in logic.devices.iter().enumerate() {
        let placement = doc.placements.iter().find(|p| p.id == binding.placement_id).unwrap();
        let array = if placement.tag_class == "ctrl" { "controls" } else { "machines" };
        let index = doc.placements.iter().filter(|p| p.tag_class == placement.tag_class)
            .position(|p| p.id == binding.placement_id).unwrap();
        let position_group = linked_position_group(binding, &controls, signal_count);
        if placement.tag_class == "ctrl" && (position_group >= 0 ||
            matches!(binding.native_name.as_deref(), Some("extraction_deploy" | "extraction_activate" | "extraction_loadout" | "extraction_debrief"))) {
            let actual = runner.run(edit, &["-t".into(), tags.clone(), "-G".into(), "triggers_when".into(),
                format!("{}.device_control", placement.tag_path)], workspace, "logic-control-readback", 72)?;
            if actual.trim().replace('_', " ") != "touched by player" {
                return invalid("The linked switch or Extraction terminal must use a native touched-by-player control tag. Choose a compatible control.");
            }
        }
        if binding.position_control_id.is_some() {
            let machine_tag = format!("{}.device_machine", placement.tag_path);
            let machine_type = runner.run(edit,
                &["-t".into(), tags.clone(), "-G".into(), "machine_type".into(), machine_tag],
                workspace, "logic-machine-readback", 72)?;
            if !matches!(machine_type.trim(), "door" | "platform") {
                return invalid(format!(
                    "Position switch target {} uses native machine type {}. Choose a door or platform for a shared position switch.",
                    placement.name, machine_type.trim(),
                ));
            }
        }
        for (key, expected) in [
            (
                format!("object_names[{i}].name"),
                device_name(logic, &binding.placement_id),
            ),
            (format!("{array}[{index}].name"), i.to_string()),
            (format!("{array}[{index}].position_group"), if position_group < 0 {"65535".into()} else {position_group.to_string()}),
        ] {
            let actual = runner.run(
                edit,
                &["-t".into(), tags.clone(), "-G".into(), key, tag.clone()],
                workspace,
                "logic-readback",
                72,
            )?;
            let is_null_index = expected == "65535" && actual.trim() == "-1";
            if actual.trim() != expected && !is_null_index {
                return invalid("Native logic object-name or position group linkage failed independent readback");
            }
        }
    }
    for (i, trigger) in logic.triggers.iter().enumerate() {
        let actual_name = runner.run(edit, &["-t".into(), tags.clone(), "-G".into(),
            format!("trigger_volumes[{i}].name"), tag.clone()], workspace, "logic-readback", 72)?;
        if actual_name.trim() != trigger_name(trigger) {
            return invalid("Native trigger name failed independent readback");
        }
        let actual = runner.run(
            edit,
            &[
                "-t".into(),
                tags.clone(),
                "-G".into(),
                format!("trigger_volumes[{i}].type"),
                tag.clone(),
            ],
            workspace,
            "logic-readback",
            72,
        )?;
        if actual.trim() != "rotational" {
            return invalid("Native trigger representation differs from its authored corner/basis; refusing a nonfunctional trigger");
        }
    }
    let path = script_path(workspace, scenario)?;
    crate::reject_links(&path)?;
    let modules = source_modules(doc)?;
    verify_exported_sources(doc, workspace, scenario)?;
    // H1A recompiles source during build-cache-file. Its source indexing expects
    // the conventional globals file even when the level declares no globals.
    // Match the existing native machinima path, without replacing authored text.
    let globals = workspace.join("data/global_scripts.hsc");
    crate::reject_links(&globals)?;
    if engine == "mcc-cea" && !globals.exists() {
        ensure_h1a_global_source(workspace)?;
    }
    let limit = if engine == "mcc-cea" { 16 } else { 8 };
    let mut count = usize::from(globals.is_file());
    let source_limit = if engine == "mcc-cea" {
        1024 * 1024
    } else {
        256 * 1024
    };
    if globals.is_file() && std::fs::metadata(&globals)?.len() > source_limit {
        return invalid("Global HaloScript source exceeds the bounded source-file size");
    }
    for entry in std::fs::read_dir(path.parent().unwrap())? {
        let p = entry?.path();
        crate::reject_links(&p)?;
        if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("hsc")) {
            count += 1;
            if std::fs::metadata(&p)?.len() > source_limit {
                return invalid("A HaloScript source exceeds the bounded source-file size");
            }
        }
    }
    if count > limit {
        return invalid(format!("Selected target permits at most {limit} scenario script files; no source was silently omitted"));
    }
    let compiler = edit.parent().unwrap().join(if cfg!(windows) {
        "invader-script.exe"
    } else {
        "invader-script"
    });
    crate::reject_links(&compiler)?;
    if !compiler.is_file() {
        return invalid("Logic / Events requires the installed invader-script native compiler alongside invader-edit");
    }
    let mut args = vec![
        "-g".into(),
        engine.into(),
        "-t".into(),
        workspace.join("tags").to_string_lossy().into_owned(),
        "-d".into(),
        workspace.join("data").to_string_lossy().into_owned(),
    ];
    if !workspace.join("data/global_scripts.hsc").exists() {
        args.push("-E".into());
    }
    args.push(scenario.into());
    let diagnostics = std::sync::Mutex::new(Vec::<String>::new());
    let capture = |event: crate::build::JobEvent| {
        if event.phase == "logic-script" {
            if let Ok(mut lines) = diagnostics.lock() {
                if lines.len() < 64 {
                    lines.push(event.message.chars().take(2048).collect());
                }
            }
        }
        (runner.event)(event);
    };
    let linked_runner = crate::build::Runner {
        id: runner.id,
        project: runner.project,
        cancel: runner.cancel,
        event: &capture,
    };
    if let Err(error) = linked_runner.run(&compiler, &args, workspace, "logic-script", 73) {
        let details = diagnostics
            .lock()
            .map(|lines| compiler_diagnostic(&source, &lines))
            .unwrap_or_default();
        return invalid(format!("Logic / Events native compilation failed: {details}\n{error}. See gs_logic.hsc and logic-source-map.json; handwritten sources and the previous-good build remain unchanged"));
    }
    for module in &modules {
        let input = path.parent().unwrap().join(&module.filename);
        if crate::maps::hash_file(&input)? != module.sha256 {
            return invalid(format!("Native script compilation changed original source {}; previous-good output is retained", module.filename));
        }
    }
    Ok(())
}
/// Link an actual native compiler line to optional visual authoring metadata.
/// Manually edited files keep their real line number; generated regions may no
/// longer match, so no graph attribution is invented for them.
pub fn compiler_diagnostic(source: &Source, lines: &[String]) -> String {
    for message in lines {
        if let Some((_, location)) = message.split_once("gs_logic.hsc:") {
            if let Some(line) = location
                .split(':')
                .next()
                .and_then(|v| v.parse::<usize>().ok())
            {
                let rule = if source.manual {
                    None
                } else {
                    source
                        .regions
                        .iter()
                        .find(|r| line >= r.first_line && line <= r.last_line)
                };
                return format!(
                    "{}{}",
                    message,
                    rule.map(|r| format!(" · connection '{}' ({})", r.name, r.rule_id))
                        .unwrap_or_default()
                );
            }
        }
    }
    lines
        .iter()
        .filter(|line| line.to_ascii_lowercase().contains("error"))
        .take(3)
        .cloned()
        .collect::<Vec<_>>()
        .join("\n")
}
pub fn verify_compiled(doc: &QuickForgeDocument, map: &crate::maps::MapInspection, output:&std::path::Path) -> Result<Option<crate::maps::ScenarioLogicReadback>> {
    let Some(source) = generate(doc)? else {
        return Ok(None);
    };
    let pickups=match &doc.logic{Some(logic)=>scheduled_supplies(doc,logic)?,None=>vec![]};
    let read=if !pickups.is_empty() || !conquest_features(doc)?.is_empty() || effective_logic(doc).is_some_and(|logic|!logic.devices.is_empty()||!logic.triggers.is_empty()||doc.placements.iter().any(|p|p.native_name.is_some()||p.transport_signals.is_some())) {
        let read=crate::maps::scenario_logic_readback(output,map)?;
        verify_marker_readback(doc,&read)?;Some(read)
    }else{None};
    if !pickups.is_empty() {
        let placements=crate::maps::scenario_named_object_readback(output,map)?;
        let flags=crate::maps::scenario_pickup_flags(output,map)?;
        for (id,name) in pickups {
            let pickup=doc.placements.iter().find(|p|p.id==id).unwrap();
            let compiled=placements.iter().find(|object|object.name==name&&object.class==pickup.tag_class)
                .ok_or_else(||crate::SparkError::Invalid(format!("Compiled supply placement '{}' is missing",pickup.name)))?;
            let expected_tag=pickup.tag_path.replace('\\',"/");
            let dormant=flags.get(&(compiled.class.as_str(),compiled.index)).is_some_and(|value|value&1!=0);
            if !dormant || !compiled.tag_path.replace('\\',"/").eq_ignore_ascii_case(&expected_tag)
                || !crate::native_operations::positions_close(pickup.position,compiled.position) {
                return invalid(format!("Compiled supply placement '{}' differs in tag, position or automatic spawn flag",pickup.name));
            }
        }
    }
    verify_script_activation(&source, &map.scripts)?;
    Ok(read)
}

#[test]
fn campaign_activation_uses_names_and_rejects_wrong_or_duplicate_entries() {
    let mut doc = crate::quickforge::create_arena("Activation", "smallIndoorArena").unwrap();
    doc.game_mode = "campaign".into();
    doc.campaign_encounters = serde_json::from_value(serde_json::json!([
        {"name":"alpha","actorPath":"enemy","position":[0,0,0],"count":3,"startActive":true,
         "spawner":{"group":"a","minimum":2,"respawnSeconds":15}}
    ])).unwrap();
    let mut source = generate(&doc).unwrap().unwrap();
    assert!(source.content.contains("(script continuous gs_spawn_0"));
    let script = |name: &str, script_type| crate::maps::Script {
        name: name.into(), script_type, return_type: 4,
    };
    let mut entries = vec![script("gs_spawn_0", 2), script("gs_logic_init", 0)];
    verify_script_activation(&source, &entries).unwrap();
    source.dependencies.push("script:finish_gate".into());
    assert!(verify_script_activation(&source, &entries).is_err());
    entries.push(script("Finish_Gate", 1));
    verify_script_activation(&source, &entries).unwrap();
    entries.push(script("finish_gate", 1));
    assert!(verify_script_activation(&source, &entries).is_err());
    entries.pop();
    entries[2].script_type = 0;
    assert!(verify_script_activation(&source, &entries).is_err());
    entries[2].script_type = 1;
    entries[2].return_type = 5;
    assert!(verify_script_activation(&source, &entries).is_err());
    entries[2].return_type = 4;
    verify_script_activation(&source, &entries).unwrap();
    entries[0].script_type = 0;
    assert!(verify_script_activation(&source, &entries).is_err());
    entries[0].script_type = 2;
    entries[1].script_type = 1;
    assert!(verify_script_activation(&source, &entries).is_err());
    entries[1].script_type = 0;
    entries.push(script("gs_spawn_0", 2));
    assert!(verify_script_activation(&source, &entries).is_err());
}

// Native compilers may reorder files. Match each generated entry by name and
// activation instead of assuming that source indices survive compilation.
fn verify_script_activation(source: &Source, scripts: &[crate::maps::Script]) -> Result<()> {
    let mut expected = std::collections::BTreeMap::new();
    if !source.manual {
        for line in source.content.lines() {
            if let Some(name) = line.strip_prefix("(script startup ") {
                expected.insert(name.trim(), (0, "startup"));
            } else if let Some(name) = line.strip_prefix("(script continuous ") {
                expected.insert(name.trim(), (2, "continuous"));
            }
        }
    }
    for name in source.dependencies.iter().filter_map(|key| key.strip_prefix("script:")) {
        let mut matches = scripts.iter().filter(|script| script.name.eq_ignore_ascii_case(name));
        let Some(target) = matches.next().filter(|_| matches.next().is_none()) else {
            return invalid(format!("Missing or duplicate event target {name} in the compiled map. Select one unique script in Logic / Events and rebuild."));
        };
        if target.script_type != 1 || target.return_type != 4 {
            return invalid(format!("Event target {name} must be a dormant void script. Check its definition in Logic / Events and rebuild."));
        }
    }
    for name in std::iter::once("gs_logic_init")
        .chain(source.regions.iter().map(|r| r.native_name.as_str()))
    {
        let mut matches = scripts.iter().filter(|script| script.name == name);
        let Some(script) = matches.next() else {
            return invalid(format!("Compiled native cache omits required Logic / Events script {name}"));
        };
        if matches.next().is_some() {
            return invalid(format!("More than one compiled script is named {name}. Check Logic / Events for duplicate names."));
        }
        if let Some(&(kind, label)) = expected.get(name) {
            if script.script_type != kind {
                return invalid(format!("The compiled script {name} must be {label}. Check its repeat setting in Logic / Events and rebuild."));
            }
        }
    }
    Ok(())
}
