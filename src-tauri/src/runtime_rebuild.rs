//! Native rebuild/restart for a window-owned private playtest, not live BSP writes.
//! Reuses the Workbench registry, native compilers, verified builds and storage ledger.
use super::*;
use std::io::Write;
#[path = "runtime_rebuild/private_rules.rs"]
mod private_rules;
#[path = "runtime_rebuild/private_pair.rs"]
mod private_pair;
#[path = "runtime_rebuild/crossing.rs"]
mod crossing;
use private_rules::PrivateRules;

const RESERVATION: u64 = 1536 * 1024 * 1024;
const COPY_LIMIT: u64 = 512 * 1024 * 1024;
const RUNTIME_ROOTS: [(&str, &str); 4] = [
    ("HALO_DATA_ROOT", "data"), ("HALO_SAVE_ROOT", "save"),
    ("HALO_LOG_ROOT", "logs"), ("HALO_CACHE_ROOT", "cache"),
];
fn prepare_runtime_roots(root: &Path) -> Reply<()> {
    // process_path validates an existing directory's Windows filesystem identity.
    // Create only this owned stage's roots before asking the engine to use them.
    for (_, folder) in RUNTIME_ROOTS {
        let directory = root.join(folder);
        core::reject_links(&directory).map_err(error)?;
        fs::create_dir_all(&directory).map_err(|problem|format!("Cannot prepare private {folder} directory: {problem}"))?;
        runtime::process_path(&directory).map_err(|problem|format!("Cannot validate private {folder} directory: {problem}"))?;
    }
    Ok(())
}

// Keep only the active native player identity in the existing Spark settings DB.
#[derive(Serialize, serde::Deserialize)]
struct PlaytestProfile {
    id: String,
    player: Vec<u8>,
    display_name: Vec<u8>,
}

impl PlaytestProfile {
    fn valid(&self) -> bool {
        Self::valid_id(&self.id) && self.player.len() == 512 &&
            (2..=128).contains(&self.display_name.len()) && self.display_name.len() % 2 == 0
    }
    fn valid_id(id: &str) -> bool {
        id.len() == 12 && id.bytes().all(|byte| byte.is_ascii_hexdigit())
    }
    fn read(saves: &Path) -> Reply<Option<Self>> {
        let last = saves.join("z/lastprof.txt");
        core::reject_links(&last).map_err(error)?;
        if !last.exists() { return Ok(None); }
        let pointer = bounded_read(&last, 256)?;
        let directory = pointer.split(|&byte| byte == 0).next().unwrap_or_default();
        let id = std::str::from_utf8(directory).ok()
            .and_then(|value| value.strip_prefix(r"u:\UDATA\"))
            .and_then(|value| value.strip_suffix('\\'))
            .filter(|id| Self::valid_id(id))
            .ok_or("Unrecognized native playtest profile path")?;
        let path = saves.join("u/UDATA").join(id);
        let profile = Self {
            id: id.into(),
            player: bounded_read(&path.join("blam.sav"), 512)?,
            display_name: bounded_read(&path.join("SaveMeta.xbx"), 128)?,
        };
        if !profile.valid() { return Err("Unrecognized native playtest profile format".into()); }
        Ok(Some(profile))
    }
    // Play Halo and Play use different save roots. Seed only a new private
    // player from this registration, never the global saves or a checkpoint.
    fn for_launch(cached: Option<Self>, root: &Path, registration: &str) -> Reply<Option<Self>> {
        if let Some(profile) = cached.filter(Self::valid) {
            return Ok(Some(profile));
        }
        core::safe_relative(registration).map_err(error)?;
        if Path::new(registration).components().count() != 1 {
            return Err("Invalid runtime profile identifier".into());
        }
        let saves = root.join("runtime-state").join(registration).join("saves");
        core::reject_links(&saves).map_err(error)?;
        // An unfinished player setup must still allow native profile creation.
        Ok(Self::read(&saves).unwrap_or_default())
    }
    fn restore(&self, saves: &Path) -> Reply<()> {
        if !self.valid() { return Err("Unrecognized saved playtest profile format".into()); }
        let directory = saves.join("u/UDATA").join(&self.id);
        let selector = saves.join("z/lastprof.txt");
        core::reject_links(&directory).map_err(error)?;
        core::reject_links(&selector).map_err(error)?;
        fs::create_dir_all(&directory).map_err(error)?;
        fs::create_dir_all(selector.parent().ok_or("Missing profile selector parent")?).map_err(error)?;
        project::atomic_write(&directory.join("blam.sav"), &self.player, false).map_err(error)?;
        project::atomic_write(&directory.join("SaveMeta.xbx"), &self.display_name, false).map_err(error)?;
        let mut pointer = format!(r"u:\UDATA\{}\", self.id).into_bytes();
        pointer.resize(256, 0);
        project::atomic_write(&selector, &pointer, false).map_err(error)?;
        Ok(())
    }
}

fn playtest_profile_key(reg: &runtime::RuntimeRegistration) -> String {
    format!("forerunnerPlaytestProfile.{}", reg.id)
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CombatGroup {
    name:String,
    first_active_tick:Option<u32>,
    last_active_tick:Option<u32>,
    #[serde(skip)]
    first_actor:Option<u32>,
    #[serde(skip)]
    actor_start:Option<u32>,
    first_actor_death_tick:Option<u32>,
    host_sample:Option<BodySample>,
    guest_sample:Option<BodySample>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all="camelCase")]
struct BodySample {
    tick:u32,
    health:f32,
    dead:bool,
}

// Only compare the unit selected by the host's active encounter record.
// Console tails overlap. Ignore stale ticks and never infer a death from absence.
fn observe_bodies(groups:&mut [CombatGroup],text:&str,guest:bool) {
    for row in text.lines().filter_map(|line|line.split_once("network test: actor ").map(|(_,r)|r)) {
        let mut fields=row.split_ascii_whitespace();
        let Some(tick)=fields.next().and_then(|v|v.parse::<u32>().ok()) else {continue};
        match (guest,fields.next()) {
            (true,Some("client")) | (false,Some("host"|"local")) => {},
            _=>continue,
        }
        let Some(id)=fields.next().filter(|s|s.len()==8).and_then(|s|u32::from_str_radix(s,16).ok()) else {continue};
        let Some(health)=fields.nth(4).and_then(|v|v.parse::<f32>().ok()).filter(|v|v.is_finite()) else {continue};
        let dead=match fields.nth(1){Some("1")=>true,Some("0")=>false,_=>continue};
        if fields.count()!=3 {continue;}
        let Some(group)=groups.iter_mut().find(|g|g.first_actor==Some(id)&&g.actor_start.is_some_and(|start|tick>=start)) else {continue};
        let sample=if guest {&mut group.guest_sample} else {&mut group.host_sample};
        if sample.as_ref().is_some_and(|last|last.tick>=tick){continue;}
        *sample=Some(BodySample{tick,health:health.max(0.0),dead});
        if dead&&!guest {group.first_actor_death_tick.get_or_insert(tick);}
    }
}

// A runtime actor points at a compiled scenario index. Never infer activity from
// the authored start flag, an objective change, or a missing actor sample.
fn observe_combat(groups:&mut [CombatGroup],text:&str,restore:Option<u32>) {
    // A retry can replace units or reuse a handle. Keep group history, but only
    // pair host and guest readings from the first active unit of this attempt.
    if let Some(boundary)=restore {
        for group in groups.iter_mut().filter(|g|g.actor_start.is_some_and(|t|t<=boundary)) {
            group.first_actor=None;
            group.actor_start=None;
            group.first_actor_death_tick=None;
            group.host_sample=None;
            group.guest_sample=None;
        }
    }
    for line in text.lines() {
        let Some((_,row))=line.split_once("network test: ai control ") else {continue};
        let Some((sample,index))=row.rsplit_once(" encounter ") else {continue};
        let Some(group)=index.trim().parse::<usize>().ok().and_then(|i|groups.get_mut(i)) else {continue};
        let mut fields=sample.split_ascii_whitespace();
        let Some(tick)=fields.next().and_then(|value|value.parse::<u32>().ok()) else {continue};
        let Some(handle)=fields.next() else {continue};
        let Ok(id)=u32::from_str_radix(handle,16) else {continue};
        if handle.len()!=8 || id==u32::MAX ||
            !fields.take(4).eq(["active","1","dormant","0"]) {continue;}
        group.first_active_tick.get_or_insert(tick);
        group.last_active_tick=Some(group.last_active_tick.unwrap_or_default().max(tick));
        if restore.is_some_and(|boundary|tick<=boundary){continue;}
        group.first_actor.get_or_insert(id);
        group.actor_start.get_or_insert(tick);
    }
    observe_bodies(groups,text,false);
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CheckpointReload {
    at_tick:u32,
    rewound_ticks:u32,
    count:u32,
}

// Forerunner reports the actual item datum's definition, distinct from the
// scenario's requested item collection. Several placements can share a tag.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PickupType {
    name: String,
    native_path: String,
    #[serde(skip_serializing_if="Option::is_none")]
    supply_position: Option<[f32;3]>,
    guest_first_tick: Option<u32>,
    first_tick: Option<u32>,
}

fn fight_supplies(project:&Project)->Vec<PickupType> {
    let Some(doc)=project.quick_forge.as_ref() else {return vec![]};
    let Some(logic)=doc.logic.as_ref() else {return vec![]};
    let ids:std::collections::BTreeSet<_>=core::native_logic::supply_ids(logic).collect();
    let mut supplies:Vec<_>=doc.placements.iter()
        .filter(|p|ids.contains(p.id.as_str()) && matches!(p.tag_class.as_str(),"weap"|"eqip"))
        .map(|p|PickupType{name:p.name.clone(),native_path:p.tag_path.replace('\\',"/").to_ascii_lowercase(),
            supply_position:Some(p.position),guest_first_tick:None,first_tick:None}).collect();
    supplies.sort_by(|a,b|a.native_path.cmp(&b.native_path));
    supplies
}

fn imported_pickup_types(project: &Project) -> Vec<PickupType> {
    let mut types = std::collections::BTreeMap::new();
    for source in project.scene.iter().filter_map(|object| object.source_model.as_ref()) {
        if !matches!(source.class.as_str(), "weap" | "eqip") { continue; }
        let Some(binding) = core::native_asset_imports::find(project, source) else { continue };
        let native_path = binding.native_path.replace('\\', "/").to_ascii_lowercase();
        types.entry(native_path.clone()).or_insert_with(|| PickupType {
            name: binding.tag_path.replace('\\', "/"), native_path, supply_position: None, guest_first_tick: None, first_tick: None,
        });
    }
    types.into_values().collect()
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct VehicleType {
    native_path: String,
    first_tick: Option<u32>,
    count: Option<u32>,
}

// Match edited scenario rows to the *compiled* vehicle palette. Tag IDs may
// change during compilation. The runtime item trace reports paths, not classes.
fn direct_vehicle_check(project: &Project) -> bool {
    project.quick_forge.is_none() && project.bsp_assembly.is_none()
        && project.source.as_ref().is_some_and(|s| s.cache_version == 609)
        && project.native_asset_imports.is_empty()
        && project.tag_edits.iter().any(|edit| edit.field_key.starts_with("vehicle-spawn-flags-"))
}

fn direct_spawn_check(project: &Project) -> bool {
    direct_vehicle_check(project) || (project.quick_forge.is_none() && project.bsp_assembly.is_none()
        && project.source.as_ref().is_some_and(|s| s.cache_version == 609)
        && project.native_asset_imports.is_empty()
        && project.tag_edits.iter().any(|e| e.field_key.starts_with("pickup-")))
}

#[derive(Clone, Serialize)]
struct PickupRule {
    index: usize,
    name: String,
    seconds: i16,
    confirmed: bool,
    #[serde(skip)]
    collection: String,
    #[serde(skip)]
    position: [f32; 3],
    #[serde(skip)]
    flags: u16,
    #[serde(skip)]
    modes: [u16; 4],
}

fn edited_pickup_rules(project: &Project, map: &MapInspection) -> Reply<Vec<PickupRule>> {
    let edits: Vec<_> = project.tag_edits.iter().filter(|e| e.field_key.starts_with("pickup-")).collect();
    if edits.is_empty() { return Ok(Vec::new()); }
    let scenario = map.tags.iter().find(|tag| tag.class == "scnr" && !tag.external && tag.path == map.scenario_path)
        .ok_or("The built map is missing its pickup scenario.")?;
    let fields: std::collections::HashMap<_,_> = scenario.fields.iter()
        .map(|field| (field.key.as_str(), &field.value)).collect();
    let mut indices = std::collections::BTreeSet::new();
    for edit in edits {
        if fields.get(edit.field_key.as_str()).copied() != Some(&edit.value) {
            return Err("The built pickup settings differ from the saved map. Build again before testing.".into());
        }
        let index = edit.field_key[7..].split_once('-').and_then(|(idx,_)|idx.parse::<usize>().ok())
            .ok_or("Invalid pickup row. Reopen the map.")?;
        indices.insert(index);
    }
    indices.into_iter().map(|index| {
        let id = format!("netgame-equipment-{index}");
        let item = map.objects.iter().find(|o| o.id == id && o.kind == "Netgame item")
            .ok_or("A saved pickup is missing from the built map.")?;
        let collection = map.tags.iter().find(|t| Some(t.id) == item.tag_id && !t.external && t.class == "itmc")
            .ok_or("The built pickup has no item collection.")?;
        let read = |key: &str| fields.get(format!("pickup-{index}-{key}").as_str())
            .and_then(|value|value.as_i64()).ok_or("Missing compiled pickup setting.");
        let word = |key: &str| u16::try_from(read(key)?).map_err(|_|"Invalid pickup rules.");
        Ok(PickupRule {
            index, name:item.name.clone(), position:item.position, confirmed:false,
            collection:collection.path.replace('\\',"/").to_ascii_lowercase(),
            flags:word("flags")?, seconds:i16::try_from(read("seconds")?).map_err(error)?,
            modes:[word("mode-0")?,word("mode-1")?,word("mode-2")?,word("mode-3")?],
        })
    }).collect()
}

// Forerunner's CE host logs one spawn row at match start. These are
// configuration receipts, separate from subsequent loose-item sightings.
fn observe_pickup_rules(rules: &mut [PickupRule], output: &str) {
    if rules.iter().all(|r| r.confirmed) { return; }
    for line in output.lines() {
        let Some((_, payload)) = line.split_once("network test: spawn ") else {continue};
        let mut tokens = payload.splitn(9, ' ');
        let Some(index) = tokens.next().and_then(|v|v.parse::<usize>().ok()) else {continue};
        let Ok(i) = rules.binary_search_by_key(&index, |r|r.index) else {continue};
        let rule = &mut rules[i];
        if rule.confirmed {continue}
        let Some(flags) = tokens.next().and_then(|v|u32::from_str_radix(v,16).ok()) else {continue};
        if flags as u16 != rule.flags {continue}
        let Some(slots) = tokens.next() else {continue};
        if !slots.split(',').map(|v|v.parse::<u16>().ok()).eq(rule.modes.map(Some)) {continue}
        if tokens.next().and_then(|v|v.parse::<i16>().ok()) != Some(rule.seconds) {continue}
        if !rule.position.iter().all(|n| tokens.next().and_then(|v|v.parse::<f32>().ok())
            .is_some_and(|value| (value - *n).abs() <= 0.0051)) {continue}
        if tokens.next().and_then(|v|v.parse::<u16>().ok()).is_none() {continue}
        rule.confirmed = tokens.next().is_some_and(|name| name.trim().replace('\\',"/").eq_ignore_ascii_case(&rule.collection));
    }
}

fn verify_direct_vehicle_modes(project: &Project, inspection: &MapInspection) -> Reply<()> {
    if !direct_vehicle_check(project) { return Ok(()); }
    let scenario = inspection.tags.iter().find(|t| t.class == "scnr" && !t.external
        && t.path == inspection.scenario_path).ok_or("The edited copy has no multiplayer scenario.")?;
    for edit in project.tag_edits.iter().filter(|e| e.field_key.starts_with("vehicle-spawn-flags-")) {
        if scenario.id != edit.tag_id || !scenario.fields.iter().any(|f| f.key == edit.field_key
            && f.kind == "u16" && f.value == edit.value)
        {
            return Err("The copied vehicle rules differ from the saved map. Save a new map copy before playing.".into());
        }
    }
    Ok(())
}

fn edited_vehicle_types(project: &Project, inspection: &MapInspection) -> Reply<Vec<VehicleType>> {
    if project.quick_forge.is_some() || !project.source.as_ref().is_some_and(|s| s.cache_version == 609) {
        return Ok(Vec::new());
    }
    let ids: std::collections::BTreeSet<_> = project.tag_edits.iter()
        .filter_map(|edit| edit.field_key.strip_prefix("vehicle-spawn-flags-"))
        .map(|row| format!("Vehicle-{row}")).collect();
    if ids.is_empty() { return Ok(Vec::new()); }
    let tags: std::collections::BTreeMap<_, _> = inspection.tags.iter()
        .filter(|tag| tag.class == "vehi" && !tag.external).map(|tag| (tag.id, tag)).collect();
    let mut paths = std::collections::BTreeSet::new();
    let mut matched = 0;
    for object in &inspection.objects {
        if object.kind != "Vehicle" || !ids.contains(&object.id) { continue; }
        let tag = object.tag_id.and_then(|id| tags.get(&id))
            .ok_or("An edited vehicle has no compiled vehicle tag. Rebuild the map.")?;
        paths.insert(tag.path.replace('\\', "/").to_ascii_lowercase());
        matched += 1;
    }
    if matched != ids.len() {
        return Err("The compiled map is missing an edited vehicle row. Rebuild the map.".into());
    }
    if inspection.tags.iter().any(|tag| matches!(tag.class.as_str(), "weap" | "eqip")
        && paths.contains(&tag.path.replace('\\', "/").to_ascii_lowercase())) {
        return Err("A vehicle and a pickup share a tag path. The game log cannot distinguish them.".into());
    }
    Ok(paths.into_iter().map(|native_path| VehicleType { native_path, first_tick: None, count: None }).collect())
}

struct TracedItem<'a> {
    tick:u32, slot:u32, position:[f32;3], holder:i32, path:&'a str,
}
fn traced_item(row: &str) -> Option<TracedItem<'_>> {
    // tick, object slot, xyz, holder, rest bit, complete tag path (may contain spaces).
    let mut fields = row.splitn(8, ' ');
    let tick = fields.next()?.parse().ok()?;
    let slot = fields.next()?.parse().ok()?;
    let mut position=[0.0;3];
    for axis in &mut position {
        *axis=fields.next()?.parse::<f32>().ok().filter(|v|v.is_finite())?;
    }
    let holder=fields.next()?.parse::<i32>().ok()?;
    if !matches!(fields.next(), Some("0" | "1")) { return None; }
    let path = fields.next()?.trim_end();
    (!path.is_empty()).then_some(TracedItem{tick,slot,position,holder,path})
}

fn observe_pickups(types: &mut [PickupType], output: &str) {
    observe_player_pickups(types,output,false);
}

fn observe_player_pickups(types:&mut [PickupType],output:&str,guest:bool) {
    if types.iter().all(|item| if guest {item.guest_first_tick.is_some()} else {item.first_tick.is_some()}) {return;}
    for row in output.lines().filter_map(|line| line.split_once("network test: item ").map(|(_, row)| row)) {
        let Some(TracedItem{tick,path,position,holder,..}) = traced_item(row) else { continue };
        let key = path.replace('\\', "/").to_ascii_lowercase();
        let start=types.partition_point(|item|item.native_path<key);
        // One item cannot establish two overlapping drops. Include previously
        // seen rows in ambiguity checks as native console tails overlap.
        let mut candidates=types[start..].iter_mut().take_while(|p|p.native_path==key)
            .filter(|p|p.supply_position.is_none_or(|xyz|holder == -1 &&
                xyz.iter().zip(position).map(|(a,b)|(a-b).powi(2)).sum::<f32>()<=0.25*0.25));
        if let Some(item)=candidates.next(){
            if candidates.next().is_none(){
                let reading=if guest {&mut item.guest_first_tick} else {&mut item.first_tick};
                reading.get_or_insert(tick);
            }
        }
    }
}

// Console and debug tails overlap. Never assemble a snapshot across either
// boundary or polls. Only the native "items <tick> <total>" closes a sample.
fn observe_vehicles(types: &mut [VehicleType], output: &str) {
    if types.is_empty() || types[0].first_tick.is_some() { return; }
    const MAX_ITEMS: usize = 4096;
    for source in output.split("\n--- Private ") {
        let mut slots = std::collections::BTreeSet::new();
        let mut counts = vec![0u32; types.len()];
        let mut tick = None;
        let mut invalid = false;
        for line in source.split_inclusive('\n').filter(|line| line.ends_with('\n')) {
            let Some((_, row)) = line.split_once("network test: ") else { continue };
            if let Some(item) = row.strip_prefix("item ") {
                let Some(TracedItem{tick:time,slot,path,..}) = traced_item(item) else { invalid = true; continue };
                if tick.is_some_and(|t| t != time) {
                    slots.clear();
                    counts.fill(0);
                    invalid = false;
                }
                tick = Some(time);
                if slots.len() >= MAX_ITEMS || !slots.insert(slot) { invalid = true; continue; }
                let key = path.replace('\\', "/").to_ascii_lowercase();
                if let Ok(index) = types.binary_search_by(|kind| kind.native_path.cmp(&key)) {
                    counts[index] += 1;
                }
            } else if let Some(total) = row.strip_prefix("items ") {
                let mut fields = total.split_ascii_whitespace();
                let time = fields.next().and_then(|n| n.parse::<u32>().ok());
                let count = fields.next().and_then(|n| n.parse::<usize>().ok());
                if !invalid && time.is_some() && (time == tick || tick.is_none() && count == Some(0))
                    && count == Some(slots.len()) && fields.next().is_none() {
                    for (kind, count) in types.iter_mut().zip(counts) {
                        kind.first_tick = time;
                        kind.count = Some(count);
                    }
                    return;
                }
                slots.clear();
                counts.fill(0);
                tick = None;
                invalid = false;
            }
        }
    }
}

// A timeout, respawn or map restart is not evidence of a restored save.
// The co-op host keeps a forward clock across rewinds. Polls overlap.
fn observe_reload(last:&mut Option<CheckpointReload>,output:&str){
    for row in output.lines().filter_map(|line|line.split_once("co-op: reverted ").map(|(_,row)|row)){
        let Some((delta,at))=row.split_once(" ticks, clock kept at ") else {continue};
        let (Ok(rewound_ticks),Ok(at_tick))=(delta.parse::<u32>(),at.trim().parse::<u32>()) else {continue};
        if rewound_ticks==0 || rewound_ticks>at_tick || last.as_ref().is_some_and(|old|old.at_tick>=at_tick){continue;}
        let count=last.as_ref().map_or(1,|old|old.count.saturating_add(1));
        *last=Some(CheckpointReload{at_tick,rewound_ticks,count});
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct View {
    crossing: Option<CrossingTest>,
    tracing_status:Option<String>,
    checkpoint_reload:Option<CheckpointReload>,
    pickup_types: Vec<PickupType>,
    pickup_rules: Vec<PickupRule>,
    vehicle_types: Vec<VehicleType>,
    id: String,
    runtime_id: runtime::RuntimeId,
    staged_map: String,
    startup_map:Option<String>,
    vehicle_test: bool,
    local_match: bool,
    local_pair: bool,
    campaign_pair: bool,
    guest_process_id: Option<u32>,
    game_type_id: Option<String>,
    stock_mode: Option<String>,
    game_type_name: Option<String>,
    game_type_sha256: Option<String>,
    combat_groups: Vec<CombatGroup>,
    required_native_features:Vec<String>,
    engine_sha256: std::collections::BTreeMap<String,String>,
    project_id: String,
    phase: String,
    source_fingerprint: String,
    compiled_build_id: String,
    compiled_sha256: String,
    game_build_id: Option<String>,
    game_sha256: Option<String>,
    process_id: Option<u32>,
    pending_job_id: Option<String>,
    detail: String,
    error: Option<String>,
    console_tail: String,
    ce_resource_sha256: std::collections::BTreeMap<String,String>,
}
pub(crate) struct Pending { pub(crate) job_id: String, pub(crate) fingerprint: String }
pub(super) struct Session {
    view: Mutex<View>,
    pending: Mutex<Option<Pending>>,
    stopping: AtomicBool,
}
impl Session {
    pub(super) fn stop(&self) { self.stopping.store(true, Ordering::Relaxed); }
}
#[derive(Debug, Clone, Serialize, serde::Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CrossingStart {
    route: String,
    from_donor: bool,
    #[serde(default)]
    drive: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CrossingTest {
    choice: CrossingStart,
    label: String,
    warthog: Option<usize>,
    player: [f32; 3],
    path: Vec<[f32; 3]>,
    starts: usize,
    map_sha256: String,
    progress: crossing::Progress,
}

impl CrossingStart {
    fn route_index(&self, plan: &core::bsp_assembly::BspAssembly) -> Reply<usize> {
        if plan.separate_native_bsps {
            return Err("Use regular starts for worlds with separate regional BSPs.".into());
        }
        let mut index = 0;
        if self.route == "primary" { return Ok(index); }
        if plan.infantry_tunnel.is_some() {
            index += 1;
            if self.route == "infantry" { return Ok(index); }
        }
        if plan.high_ground.is_some() {
            index += 1;
            if self.route == "highGround" { return Ok(index); }
        }
        if let Some(id) = self.route.strip_prefix("section:") {
            if let Some(slot) = plan.sections.iter().position(|s| s.id == id) {
                return Ok(index + 1 + slot);
            }
        }
        Err("This crossing changed. Choose another start or use the map's normal spawns.".into())
    }
}

// Build the private variant directly into a new file. The release cache,
// validated receipt and scenario tags remain byte-for-byte unchanged.
fn stage_crossing(
    source: &Path, target: &Path, expected: &str, total: &mut u64,
    choice: &CrossingStart, project: &Project,
) -> Reply<CrossingTest> {
    use spark_core::bsp_assembly::rehearsal;
    let plan = project.bsp_assembly.as_ref().ok_or("Apply a connection before testing it.")?;
    let index = choice.route_index(plan)?;
    core::reject_links(source).map_err(error)?;
    core::reject_links(target).map_err(error)?;
    let size = fs::metadata(source).map_err(error)?.len();
    *total = total.checked_add(size).ok_or("Playtest copy size overflow")?;
    if *total > COPY_LIMIT { return Err("Private playtest inputs exceed the staging limit.".into()); }
    let rehearsal::Rehearsal { bytes, path, yaw, starts, player, warthog } =
        rehearsal::prepare(source, expected, plan, index, choice.from_donor, choice.drive).map_err(error)?;
    if bytes.len() as u64 != size { return Err("The map changed while preparing the crossing.".into()); }
    let map_sha256 = core::hex_bytes(sha2::Sha256::digest(&bytes));
    fs::create_dir_all(target.parent().ok_or("Missing playtest parent")?).map_err(error)?;
    let mut out = fs::OpenOptions::new().write(true).create_new(true).open(target).map_err(error)?;
    out.write_all(&bytes).map_err(error)?;
    out.sync_all().map_err(error)?;
    drop(out);
    drop(bytes);
    rehearsal::verify(target, &map_sha256, player, yaw, starts, warthog.map(|slot| (slot, path[0]))).map_err(error)?;
    if maps::hash_file(source).map_err(error)? != expected {
        return Err("The saved build changed while preparing the crossing.".into());
    }
    Ok(CrossingTest {
        choice: choice.clone(), label: plan.route_label(index).to_owned(),
        path, player, warthog, starts, map_sha256, progress: crossing::Progress::default(),
    })
}

struct Stage {
    linked_campaign: bool,
    missing_missions: Vec<String>,
    crossing: Option<CrossingTest>,
    root: PathBuf,
    lease: Option<core::storage::Lease>,
    budget: core::storage::ToolBudget,
    build: BuildRecord,
    map: String,
    ce_resource_sha256: std::collections::BTreeMap<String,String>,
    executable_name: String,
    staged_sha256: std::collections::BTreeMap<String,String>,
    forerunner_extraction:bool,
    combat_test:bool,
    fast_samples:bool,
    check_pickups:bool,
    rules: Option<PrivateRules>,
    local_variant:Option<&'static str>,
    forerunner_startup:Option<String>,
    forerunner_vr:bool,
    tracing:Option<WorldTracing>,
    vr_controls:VrPlaytestControls,
}
impl Drop for Stage {
    fn drop(&mut self) {
        if let Some(lease) = self.lease.take() {
            if let Err(problem) = lease.finish_disposable() { eprintln!("Playtest cleanup pending: {problem}"); }
        }
    }
}
struct Running {
    // Drop both child jobs before the shared map and profiles are retired.
    guest: Option<PlayClient>,
    host: PlayClient,
    stage: Stage,
    started: Instant,
}
// Remember a departure even when a burst of engine output rolls the original
// line out of the diagnostic tail between UI updates.
struct CampaignWatch {
    start: String,
    departed: AtomicBool,
    loaded: std::sync::OnceLock<String>,
}
impl CampaignWatch {
    fn observe(&self, log: &str) {
        for line in log.lines() {
            if let Some((_, rest)) = line.split_once("the scripts end ") {
                if let Some((_, next)) = rest.split_once(", with ") {
                    if next.contains("@ce next") { self.departed.store(true, Ordering::Relaxed); }
                }
            }
            let Some((name, details)) = line.split_once("Custom Edition map ")
                .and_then(|(_, rest)| rest.split_once("@ce: ")) else { continue };
            let Some((tags, parts)) = details.split_once(" tags, ") else { continue };
            if !name.eq_ignore_ascii_case(&self.start) && (1..=31).contains(&name.len())
                && name.bytes().all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
                && tags.parse::<u32>().is_ok_and(|v|v>0) && parts.contains(" model parts (") {
                let _ = self.loaded.set(name.to_ascii_lowercase());
                self.departed.store(true, Ordering::Relaxed);
            }
        }
    }
}

// JoshRob's ChupathingyCE stats_log protocol (#435, see CONTRIBUTORS.md).
// Count samples in one stream, never repeated polls or console/debug copies.
fn campaign_rendered(log: &str, name: &str) -> bool {
    let selector = format!("map={name}@ce");
    log.split("\n--- Private ").any(|stream| {
        let mut samples = 0;
        for line in stream.split_inclusive('\n').filter(|s| s.ends_with('\n')) {
            let Some((_, record)) = line.split_once("STATS fps=") else { continue };
            let mut fields = record.split_ascii_whitespace();
            let positive = fields.next().and_then(|s| s.parse::<f32>().ok())
                .is_some_and(|n| n.is_finite() && n > 0.0);
            let matching = fields.next() == Some("mode=campaign")
                && fields.next().is_some_and(|field| field.eq_ignore_ascii_case(&selector));
            let visible = record.rsplit_once(" res=").and_then(|(_, size)| size.trim().split_once('x'))
                .is_some_and(|(w,h)| [w,h].iter().all(|n| n.parse::<u32>().is_ok_and(|v| v > 0)));
            if positive && matching && visible { samples += 1; } else { samples = 0; }
        }
        samples >= 2
    })
}

struct PlayClient {
    spawn_rows: Option<Arc<Mutex<String>>>,
    campaign: Option<Arc<CampaignWatch>>,
    process: ce_host_native::OwnedProcess,
    tail: Arc<Mutex<Vec<u8>>>,
    captures:Vec<std::thread::JoinHandle<()>>,
}
impl PlayClient {
    fn drain_console(&mut self)->bool{
        let began=Instant::now();
        while self.captures.iter().any(|reader|!reader.is_finished())&&began.elapsed()<Duration::from_millis(500){std::thread::sleep(Duration::from_millis(10));}
        let mut complete=true;
        for reader in self.captures.drain(..){if reader.is_finished(){complete&=reader.join().is_ok();}else{complete=false;}}
        complete
    }
    fn close(&mut self) -> bool {
        if let Ok(Some(status)) = self.process.child.try_wait() { return status.success(); }
        #[cfg(windows)]
        {
            // Only windows owned by this Child are sent the standard close event.
            use windows_sys::Win32::{Foundation::{HWND, LPARAM}, UI::WindowsAndMessaging::*};
            unsafe extern "system" fn close_window(window: HWND, pid: LPARAM) -> i32 {
                let mut owner = 0;
                GetWindowThreadProcessId(window, &mut owner);
                if owner == pid as u32 { PostMessageW(window, WM_CLOSE, 0, 0); }
                1
            }
            unsafe { EnumWindows(Some(close_window), self.process.child.id() as LPARAM); }
            for _ in 0..30 {
                if let Ok(Some(status)) = self.process.child.try_wait() { return status.success(); }
                std::thread::sleep(Duration::from_millis(100));
            }
        }
        let _ = self.process.child.kill();
        let _ = self.process.child.wait();
        false
    }
}
impl Drop for PlayClient { fn drop(&mut self) { self.close();self.drain_console(); } }

fn registration(state: &AppState) -> Reply<runtime::RuntimeRegistration> {
    if !cfg!(all(windows, target_arch="x86_64")) { return Err("Live Rebuild currently supports the verified Windows x64 Chupathingy playtest adapter".into()); }
    let registration = runtime_registration(state, runtime::RuntimeId::ChupathingyCe)?;
    let installed = runtime::inspect_registration(&registration).map_err(error)?;
    let pin = core::runtime_packages::package("chupathingy").map_err(error)?;
    if installed.executable_sha256.as_deref() != Some(pin.executable_sha256) {
        return Err(format!("Live Rebuild requires the reviewed Chupathingy {} executable; this build has no validated restart adapter", pin.version));
    }
    Ok(registration)
}
pub(crate) fn checked_build(state: &AppState, project: &Project, build_id: Option<&str>) -> Reply<BuildRecord> {
    checked_build_for(state,project,build_id,1,false,None).map(|(build,_,_,_)|build)
}

fn require_custom_match(reg: &runtime::RuntimeRegistration, game: Option<&core::creative::GameTypeDesign>) -> Reply<()> {
    let review = reg.reviewed_companion.as_ref().ok_or("Review the connected Forerunner build first.")?;
    let catalog = runtime_connections::authoring_catalog(&reg.executable, &review.capabilities)?;
    private_rules::check_catalog(catalog.as_ref(), game)
}

impl PrivateRules {
    fn hash(&self) -> String {
        core::hex_bytes(sha2::Sha256::digest(self.text.as_bytes()))
    }

    fn relative_path(&self) -> String {
        format!("profile/saves/gametypes/{}.toml", self.stem)
    }

    fn stage(self, stage: &mut Stage) -> Reply<()> {
        let relative = self.relative_path();
        let path = stage.root.join(&relative);
        core::reject_links(&path).map_err(error)?;
        fs::create_dir_all(path.parent().ok_or("Missing private game type folder.")?).map_err(error)?;
        core::reject_links(&path).map_err(error)?;
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(error)?;
        file.write_all(self.text.as_bytes()).map_err(error)?;
        file.sync_all().map_err(error)?;
        stage.budget.check().map_err(error)?;
        stage.staged_sha256.insert(relative, self.hash());
        stage.rules = Some(self);
        Ok(())
    }
}

// Startup and player ticks can arrive in different console reads. Bind both
// native messages to this file before reporting a successful custom match.
#[derive(Default)]
struct MatchReceipt {
    loaded: bool,
    chosen: bool,
}

impl MatchReceipt {
    fn observe(&mut self, rules: &PrivateRules, output: &str) -> bool {
        let load = format!("game types: loaded {}.toml as {} (engine {}, score {})",
            rules.stem, rules.name, rules.engine, rules.score);
        let choice = format!("network test: game 1, file:{}", rules.stem);
        let goal = format!(" | playing to {} |", rules.score);
        let mut playing = false;
        for line in output.lines().map(str::trim_end) {
            self.loaded |= line.ends_with(&load);
            self.chosen |= line.ends_with(&choice);
            playing |= line.contains("network test: tick ") && line.contains(" player 0: (") && line.contains(&goal);
        }
        self.loaded && self.chosen && playing
    }
}

fn editable_campaign(project: &Project) -> bool {
    project.quick_forge.as_ref().is_some_and(|doc| doc.game_mode == "campaign" && doc.native.is_none())
}

// Keep built-in playtest choices separate from authored rules and the saved scenario.
fn stock_match_mode(request:Option<&str>,custom:bool,crossing:bool) -> Reply<Option<&'static str>> {
    let Some(mode)=request else { return Ok(None) };
    if custom || crossing {
        return Err("Choose either built-in rules, a saved game type or a crossing test.".into());
    }
    match mode {
        "slayer" => Ok(Some("slayer")),
        "team_slayer" => Ok(Some("team_slayer")),
        "oddball" => Ok(Some("oddball")),
        "ctf" => Ok(Some("ctf")),
        "race" => Ok(Some("race")),
        "king" => Ok(Some("king")),
        _ => Err("Choose a built-in Custom Edition multiplayer mode.".into()),
    }
}

fn workshop_variant(project:&Project) -> Reply<Option<&'static str>> {
    match project.quick_forge.as_ref().map(|doc|doc.game_mode.as_str()) {
        None if project.source.as_ref().is_some_and(|s|s.cache_version==609) => {
            let source=project.source.as_ref().ok_or("Open a Custom Edition map first.")?;
            let header=maps::inspect_header(&source.preserved_path).map_err(error)?;
            Ok((header.version==609 && header.scenario_type==1 && !header.extended).then_some("slayer"))
        }
        None | Some("campaign" | "firefight" | "zombie") => Ok(None),
        Some("teamSlayer") => Ok(Some("team_slayer")),
        Some("slayer") => Ok(Some("slayer")),
        Some("ctf") => Ok(Some("ctf")),
        Some("king") => Ok(Some("king")),
        Some("oddball") => Ok(Some("oddball")),
        Some("race") => Ok(Some("race")),
        _ => Err("Choose a supported game type before starting a private match.".into()),
    }
}

fn ce_playtest_target(target:&str)->bool {
    matches!(target,"gbx-custom"|"ce-existing"|"ce-spatial"|"ce-direct")
}

// Only reuse a current, self-contained copy. Editable tag trees, linked
// worlds and Forge source have their own verification and rebuild paths.
fn current_ce_copy(state:&AppState, project:&Project)->Reply<Option<String>> {
    if project.quick_forge.is_some() || project.bsp_assembly.is_some() { return Ok(None); }
    let Some(source)=project.source.as_ref().filter(|s|s.cache_version==609) else {return Ok(None)};
    let Some(latest)=project.builds.last().filter(|b|b.status=="validated"
        && matches!(b.target.as_str(),"ce-existing"|"ce-spatial"|"ce-direct")) else {return Ok(None)};
    let fingerprint=project.fingerprint().map_err(error)?;
    if latest.project_fingerprint!=fingerprint {return Ok(None)}
    let original=inspect(state,project)?;
    if original.header.extended || original.header.compressed || original.header.scenario_type!=1
        || original.resources.iter().any(|r|r.required)
        || original.tags.iter().any(|t|t.external) {return Ok(None)}
    core::reject_links(&source.preserved_path).map_err(error)?;
    if maps::hash_file(&source.preserved_path).map_err(error)?!=source.sha256 {
        return Err("The preserved CE map changed. Reopen the original map before testing.".into());
    }
    let receipt=verify_build_for_revision(state,project,&latest.id,&fingerprint)?;
    if receipt.target!=latest.target || receipt.sha256!=latest.sha256
        || (receipt.target=="ce-existing" && receipt.sha256.as_ref()!=Some(&source.sha256)) {
        return Err("The saved CE copy does not match its build record. Validate the map again.".into());
    }
    Ok(Some(receipt.id))
}

fn checked_build_for(state: &AppState, project: &Project, build_id: Option<&str>, scenario_type:u16, desktop:bool, checks:Option<(&mut Vec<VehicleType>, &mut Vec<PickupRule>)>) -> Reply<(BuildRecord,bool,Vec<String>,Vec<String>)> {
    let build = if let Some(id) = build_id { verified_build(state, project, id)? } else { current_build(state, project)? };
    if build.target=="ce-direct" {
        if !desktop || scenario_type!=1 || !core::build::ce_direct_play_candidate(project,inspect(state,project)?.as_ref()) {
            return Err("Use an edited Custom Edition multiplayer map for this desktop playtest.".into());
        }
        smart_edit_native::verify_ce_play_copy(state,project,&build)?;
    }
    let mcc = desktop && build.target == "mcc-cea";
    if mcc && project.quick_forge.is_none() {
        // Only the current converted multiplayer cache may bypass CE copy planning.
        // verified_build above authenticates the job, saved fingerprint and output.
        if scenario_type != 1 || checks.is_some() || project.bsp_assembly.is_some()
            || project.shape_draft.as_ref().is_some_and(|d| d.vehicle_mount.is_some())
            || project.conversion_profile.as_deref() != Some("mcc-multiplayer-ui")
            || !project.source.as_ref().is_some_and(|s| s.cache_version == 609)
            || !project.builds.iter().rev().find(|b| b.status == "validated" && b.project_fingerprint == build.project_fingerprint)
                .is_some_and(|b| Some(b.id.as_str()) == build_id && b.target == build.target && b.sha256 == build.sha256)
        {
            return Err("Save and convert the current multiplayer map to MCC before playing.".into());
        }
    }
    if !mcc && !ce_playtest_target(&build.target) { return Err(if scenario_type==0{"Build the saved project as standard Custom Edition solo content for Forerunner first"}else{"Build the saved project as standard Custom Edition content for Chupathingy first"}.into()); }
    let output = build.output.as_ref().ok_or("Validated native output is missing")?;
    let inspection = maps::inspect_map(output, None).map_err(error)?;
    let header = &inspection.header;
    if scenario_type == 1 && header.version == 609 && header.scenario_type == 0
        && core::creative::compiled_extraction_mode(output, &inspection).map_err(error)?
    {
        return Err("This compiled mission uses Forerunner’s native Extraction settlement. Select the reviewed Forerunner profile and Start staged solo test.".into());
    }
    let version = if mcc { 13 } else { 609 };
    if header.version != version || header.scenario_type != scenario_type || header.extended
        || !core::ce_host::map_selector(&header.name)
        || output.file_stem().and_then(|n|n.to_str()) != Some(header.name.as_str()) {
        return Err(format!("This private playtest needs a standard version-{version} {} cache with its native filename; no header rewriting is performed",if scenario_type==0{"solo"}else{"multiplayer"}));
    }
    if inspection.resources.iter().any(|r|r.required) || inspection.tags.iter().any(|t|t.external) {
        return Err("This playtest needs a self-contained build. Rebuild with native embedded resources; no unrelated bitmap/sound bank is substituted".into());
    }
    if build.sha256.as_deref() != Some(inspection.sha256.as_str()) { return Err("Native output changed during inspection; the running game was left alone".into()); }
    if build.target == "ce-direct" {
        verify_direct_vehicle_modes(project, &inspection)?;
    }
    if let Some((vehicles, rules)) = checks {
        *rules = edited_pickup_rules(project, &inspection)?;
        *vehicles = edited_vehicle_types(project, &inspection)?;
    }
    let requirements=core::creative::compiled_extraction_requirements(output,&inspection).map_err(error)?;
    let extraction=requirements.is_some();
    if mcc && extraction { return Err("Use the reviewed Extraction launch workflow for this mission. Local co-op cannot settle a deployment.".into()); }
    Ok((build,extraction,requirements.unwrap_or_default(),inspection.encounters.into_iter().map(|e|e.name).collect()))
}
const VEHICLE_TEST_MAP: &str = "spark_vehicle_playtest";

fn checked_vehicle_build(state: &AppState, project: &Project, build_id: &str) -> Reply<BuildRecord> {
    let build = verified_build(state, project, build_id)?;
    if build.target != "mcc-cea" || !project.shape_draft.as_ref().is_some_and(|draft| draft.vehicle_mount.is_some()) {
        return Err("Build the saved vehicle attachment before starting this playtest".into());
    }
    let receipt: serde_json::Value = serde_json::from_slice(&bounded_read(
        &state.root.join("jobs").join(build_id).join("vehicle-attachment.json"), 1024 * 1024,
    )?).map_err(error)?;
    let output = build.output.as_ref().ok_or("Missing vehicle attachment output")?;
    let inspection = maps::inspect_map(output, None).map_err(error)?;
    if inspection.header.version != 13 || inspection.header.scenario_type != 1 || inspection.header.extended
        || inspection.resources.iter().any(|resource| resource.required) || inspection.tags.iter().any(|tag| tag.external)
        || build.sha256.as_deref() != Some(inspection.sha256.as_str())
        || receipt["privateMap"]["sha256"].as_str() != Some(inspection.sha256.as_str())
        || receipt["privateMap"]["vehicleReferencesVerified"].as_bool() != Some(true)
    {
        return Err("This playtest needs the verified, self-contained MCC multiplayer attachment build".into());
    }
    Ok(build)
}

fn copy_pin(source: &Path, target: &Path, expected: &str, total: &mut u64) -> Reply<()> {
    copy_pin_bounded(source,target,expected,total,COPY_LIMIT)
}
pub(crate) fn copy_pin_bounded(source: &Path, target: &Path, expected: &str, total: &mut u64, limit:u64) -> Reply<()> {
    core::reject_links(source).map_err(error)?;
    core::reject_links(target).map_err(error)?;
    let size = fs::metadata(source).map_err(error)?.len();
    *total = total.checked_add(size).ok_or("Playtest copy size overflow")?;
    if *total > limit { return Err(format!("Playtest inputs exceed {} MiB; originals were not changed", limit/1024/1024)); }
    if maps::hash_file(source).map_err(error)? != expected { return Err("Playtest input changed before staging".into()); }
    fs::create_dir_all(target.parent().ok_or("Missing playtest parent")?).map_err(error)?;
    let mut input = fs::File::open(source).map_err(error)?;
    let mut out = fs::OpenOptions::new().write(true).create_new(true).open(target).map_err(error)?;
    let copied = std::io::copy(&mut std::io::Read::by_ref(&mut input).take(size + 1), &mut out).map_err(error)?;
    out.flush().map_err(error)?; out.sync_all().map_err(error)?; drop(out);
    if copied != size || maps::hash_file(target).map_err(error)? != expected || maps::hash_file(source).map_err(error)? != expected {
        return Err("Playtest copy failed identity readback; originals and previous-good build were retained".into());
    }
    Ok(())
}
fn forerunner_registration(state:&AppState,expected:Option<&runtime::RuntimeRegistration>,expected_sha256:Option<&str>)->Reply<runtime::RuntimeRegistration>{
    if !cfg!(all(windows,target_arch="x86_64")){return Err("The Forerunner solo playtest source currently targets Windows x64 Spark with a reviewed x86 or x64 engine".into());}
    let reg=runtime_registration(state,runtime::RuntimeId::OpenCe)?;
    let plan=runtime::prepare_launch(&reg).map_err(error)?;
    let expected=expected.ok_or("Inspect the selected Forerunner profile before starting its playtest")?;
    if serde_json::to_value(expected).map_err(error)?!=serde_json::to_value(&reg).map_err(error)? || expected_sha256!=Some(plan.executable_sha256.as_str()) || plan.profile_interface.as_deref()!=Some("forerunner") {
        return Err("Select and inspect the recorded Forerunner profile before starting this solo playtest; a newer filename or changed profile is not admitted".into());
    }
    Ok(reg)
}
const VR_RELOAD_FEATURE:&str="vr.weapon_reload_marker.v1";
#[derive(Default)]
struct VrPlaytestControls {
    manual_reload: bool,
    two_hands: bool,
    world_grip: bool,
}
impl VrPlaytestControls {
    fn enabled(&self) -> bool {
        self.manual_reload || self.two_hands || self.world_grip
    }
    fn apply(&self, command: &mut Command) {
        for (name, enabled) in [
            ("HALO_VR_MANUAL_RELOAD", self.manual_reload),
            ("HALO_VR_TWO_HANDED", self.two_hands),
            ("HALO_VR_WORLD_GRIP", self.world_grip),
        ] {
            command.env(name, if enabled { "true" } else { "false" });
        }
    }
}
const REVIEWED_OPENXR_LOADER:&str="66946ea6e9cc2649e299ec412521c5eafe56c635d05055097fe4db81e11932df";
fn require_forerunner_vr(reg:&runtime::RuntimeRegistration,sha:&str,controls:&VrPlaytestControls)->Reply<()> {
    let review=reg.reviewed_companion.as_ref().ok_or(
        "Review and save the OpenXR-enabled Forerunner Windows64 profile before starting a VR playtest",
    )?;
    let capabilities=&review.capabilities;
    // Forerunner advertises authored reload only in an OpenXR build. Older
    // builds without discovery still use the reviewed binary check below.
    let authored_reload = capabilities.native_features.iter().any(|feature|feature==VR_RELOAD_FEATURE);
    let vr_capable=if authored_reload || capabilities.process_entrypoints.iter().any(|entry|entry=="--vr") {true} else {
        let bytes=bounded_read(&reg.executable,128*1024*1024)?;
        core::hex_bytes(sha2::Sha256::digest(&bytes))==sha &&
            [b"Windows64 OpenXR/Vulkan mode".as_slice(),b"OpenXR: Vulkan session and Touch/Index action sets created".as_slice()]
                .iter().all(|marker|bytes.windows(marker.len()).any(|window|window==*marker))
    };
    if capabilities.profile_machine().map_err(error)?!=0x8664 || !vr_capable || capabilities.startup_map.is_none() {
        return Err("This reviewed Forerunner build cannot start a staged CE solo map in VR. Select the OpenXR-enabled Windows64 build in Runtime folders".into());
    }
    for (requested, feature, label) in [
        (controls.manual_reload, VR_RELOAD_FEATURE, "authored reload points"),
        (controls.two_hands, "vr.support_grip.v1", "authored two-handed grips"),
        (controls.world_grip, "vr.world_grip.v1", "world grips"),
    ] {
        if requested && !capabilities.native_features.iter().any(|available| available == feature) {
            return Err(format!("This test needs a Forerunner build that supports {label}. Review a compatible OpenXR build in Runtime folders."));
        }
    }
    let loader=reg.executable.parent().ok_or("Missing Forerunner folder")?.join("openxr_loader.dll");
    core::reject_links(&loader).map_err(error)?;
    if maps::hash_file(&loader).ok().as_deref()!=Some(REVIEWED_OPENXR_LOADER) {
        return Err("Connect the reviewed OpenXR loader beside the Forerunner Windows64 executable".into());
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(untagged, rename_all_fields = "camelCase")]
pub(crate) enum VrWorkingSource {
    WorkingTags { expected_build_id: String, expected_source_directory: PathBuf },
    CompiledCrossing { reuse_build_id: String },
    CompiledCopy { verified_copy_id: String },
    UnchangedCe { copy_revision: String },
    EditedCe { edit_plan_id: String },
}

#[tauri::command]
pub(crate) async fn runtime_rebuild_check_vr(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    expected_registration: runtime::RuntimeRegistration,
    expected_executable_sha256: String,
    project_id: Option<String>,
    vr_build_id: Option<String>,
    desktop: Option<bool>,
    game_type_id: Option<String>,
    stock_mode: Option<String>,
    check_pickups: Option<bool>,
    local_pair: Option<bool>,
    crossing_start: Option<CrossingStart>,
    vr_manual_reload: Option<bool>,
    vr_two_hands: Option<bool>,
    vr_world_grip: Option<bool>,
) -> Reply<Option<VrWorkingSource>> {
    let owner = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let reg = forerunner_registration(&state, Some(&expected_registration), Some(&expected_executable_sha256))?;
        let controls = VrPlaytestControls {
            manual_reload: vr_manual_reload.unwrap_or(false),
            two_hands: vr_two_hands.unwrap_or(false),
            world_grip: vr_world_grip.unwrap_or(false),
        };
        if desktop == Some(true) {
            if controls.enabled() { return Err("Tracked controls require a VR test".into()); }
        } else {
            require_forerunner_vr(&reg, &expected_executable_sha256, &controls)?;
        }
        let stock=stock_match_mode(stock_mode.as_deref(),game_type_id.is_some(),crossing_start.is_some())?;
        if stock.is_some() && desktop!=Some(true) { return Err("Built-in rules require desktop CE multiplayer.".into()); }
        if local_pair == Some(true) && desktop != Some(true) {
            return Err("Two players on this computer requires desktop play.".into());
        }
        if game_type_id.is_some() {
            if desktop != Some(true) { return Err("Custom matches require desktop multiplayer.".into()); }
            if project_id.is_none() { require_custom_match(&reg, None)?; }
        }
        let Some(project_id) = project_id else { return Ok(None); };
        check_document_owner(&state, &project_id, &owner)?;
        let project = lock(&state.library)?.get(&project_id).map_err(error)?;
        let local = desktop == Some(true) && workshop_variant(&project)?.is_some();
        if stock.is_some() && !local { return Err("Choose a Custom Edition multiplayer map.".into()); }
        if local_pair == Some(true) && !local && !editable_campaign(&project) {
            return Err("Choose an editable CE campaign or a CE multiplayer map.".into());
        }
        if game_type_id.is_some() {
            if !local { return Err("Choose a Custom Edition multiplayer map for these rules.".into()); }
            private_rules::for_runtime(&project, game_type_id.as_deref(), &reg)?;
        }
        if let Some(choice) = &crossing_start {
            if !local || game_type_id.is_some() || project.quick_forge.is_some()
                || !core::megaworld_build::selected(&project)
                || baboon_native::has_accepted_source(&state, &project_id)? {
                return Err("Use a merged Custom Edition world and Map default to rehearse a crossing.".into());
            }
            choice.route_index(project.bsp_assembly.as_ref().ok_or("Apply a connection before testing it.")?)?;
            if vr_build_id.is_none() {
                // Rehearse either landing of the unchanged saved project without
                // rebuilding geometry or lighting. Always validate again at launch.
                if let Ok(build) = current_build_matching(&state, &project, Some("gbx-custom")) {
                    if core::megaworld_build::has_connected_receipt(&state.root.join("jobs").join(&build.id), &build).map_err(error)? {
                        return Ok(Some(VrWorkingSource::CompiledCrossing { reuse_build_id: build.id }));
                    }
                }
                return Ok(None);
            }
        }
        if let Some(build_id) = vr_build_id {
            checked_build_for(&state, &project, Some(&build_id), u16::from(local), desktop == Some(true), None)?;
        } else if (!local || project.quick_forge.is_none()) && baboon_native::has_accepted_source(&state, &project_id)? {
            let (parent, tags) = runtime_workbench::native_operation_source(&state, &project)?;
            checked_build_for(&state, &project, Some(&parent.id), u16::from(local), false, None)?;
            return Ok(Some(VrWorkingSource::WorkingTags {
                expected_build_id: parent.id,
                expected_source_directory: tags,
            }));
        } else if local && crossing_start.is_none() && (check_pickups!=Some(true)
            || (direct_spawn_check(&project) && project.active_build_target.is_none())) {
            if let Some(id)=current_ce_copy(&state,&project)? {
                return Ok(Some(VrWorkingSource::CompiledCopy { verified_copy_id:id }));
            }
            if project.quick_forge.is_none() && project.source.as_ref().is_some_and(|s|s.cache_version==609) {
                let revision=project.fingerprint().map_err(error)?;
                // Never substitute the original for a native build of the same revision.
                if !project.builds.iter().any(|b|b.status=="validated" && b.project_fingerprint==revision) {
                    let map=inspect(&state,&project)?;
                    if core::build::can_play_unchanged_ce(&project,&map) {
                        return Ok(Some(VrWorkingSource::UnchangedCe {copy_revision:revision}));
                    }
                    if core::build::ce_direct_play_candidate(&project,&map) {
                        if let Some(edit_plan_id)=smart_edit_native::private_ce_plan(&state,&owner,&project,&revision)? {
                            return Ok(Some(VrWorkingSource::EditedCe {edit_plan_id}));
                        }
                    }
                }
            }
        }
        Ok(None)
    }).await.map_err(error)?
}

// Forerunner port_config.c display.world_tracing. Keep private launches isolated
// from debug provider overrides and never alter the player's config.toml.
#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all="lowercase")]
pub(crate) enum WorldTracing { Ray, Path }
impl WorldTracing {
    fn apply(self, command: &mut Command) {
        command.env_remove("HALO_PATHTRACE_PROVIDER")
            .env("HALO_WORLD_TRACING",match self {Self::Ray=>"ray",Self::Path=>"path"})
            .env("HALO_RENDERER","vulkan")
            .env("HALO_DISPLAY_MODE","windowed").env("HALO_WINDOW_SIZE","1280x720")
            .env("HALO_MAX_FPS","60").env("HALO_CONSOLE_LOG","all");
    }
    fn status(self, log:&str) -> Option<String> {
        let active=log.rfind("OpenRemix preview: live BSP composited before the HUD");
        let fallback=["OpenRemix preview: continuing with the native raster view",
            "keeping native rendering","keeping native baked lighting (no traceable lights)"].iter().filter_map(|s|log.rfind(*s)).max();
        if fallback>active {
            return Some("Using standard lighting. Check NVIDIA Vulkan support and scene lights.".into());
        }
        active.map(|_| {
            let mode=match self {Self::Ray=>"direct ray tracing",Self::Path=>"path tracing"};
            if log.contains(&format!("OpenRemix preview: the Vulkan renderer imported the shared frame ({mode})")){
                format!("World rendered with {mode}")
            }else{"Traced frame observed · mode unconfirmed".into()}
        })
    }
}
const PREVIEW_FILES:[(&str,&str);3]=[
    ("remix.dll","d3cfd526259e727fd38b4b1277ab68aaa60e901a6b84de6d743ab52a57b53959"),
    ("OpenRemix-LICENSE.txt","c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4"),
    ("OpenRemix-ThirdPartyLicenses.txt","33308fc8e037c3fde849eb06092535096a70f209e8059e212be00bb198eb8e59"),
];

fn stage_campaign_links(
    root: &Path, installed: &Path, start: &str, levels: &[String],
    total: &mut u64, pins: &mut std::collections::BTreeMap<String, String>,
) -> Reply<Vec<String>> {
    let wanted: Vec<_> = levels.iter().filter(|name| !name.eq_ignore_ascii_case(start)).cloned().collect();
    let files = core::runtime_content::installed_ce_links(installed, &wanted).map_err(error)?;
    for (name, source) in files {
        let relative = format!("data/maps_ce/{name}.map");
        let target = root.join(&relative);
        core::reject_links(&source).map_err(error)?;
        if fs::metadata(&source).map_err(error)?.len() > COPY_LIMIT.saturating_sub(*total) {
            return Err(format!("Adding {name}.map exceeds the private Play limit of 512 MiB. Test this campaign from its installed maps."));
        }
        let hash = maps::hash_file(&source).map_err(error)?;
        copy_pin(&source, &target, &hash, total)?;
        let header = maps::inspect_header(&target).map_err(error)?;
        if header.version != 609 || header.extended || header.scenario_type != 0 || !header.name.eq_ignore_ascii_case(&name) {
            return Err(format!("{name}.map changed while preparing Play. Check the installed CE campaign."));
        }
        pins.insert(relative, hash);
    }
    Ok(wanted.into_iter().filter(|name|
        !pins.contains_key(&format!("data/maps_ce/{}.map",name.to_ascii_lowercase()))
    ).collect())
}

fn stage_forerunner(state:&AppState,reg:&runtime::RuntimeRegistration,build:BuildRecord,vr:bool,desktop:bool,tracing:Option<WorldTracing>,pair:bool,crossing:Option<(&CrossingStart, &Project)>,levels:&[String])->Reply<Stage>{
    let installed=runtime::inspect_registration(reg).map_err(error)?;
    let executable_sha=installed.executable_sha256.as_deref().ok_or("Forerunner identity is missing")?;
    let machine=runtime::forerunner_registration_machine(reg,executable_sha).map_err(error)?.ok_or("Forerunner changed or has no reviewed Windows profile; inspect the build before staging")?;
    let executable=installed.executable.as_deref().ok_or("Forerunner executable is missing")?;
    let package=executable.parent().ok_or("Forerunner package folder is missing")?;
    let library=package.join("SDL3.dll");core::reject_links(&library).map_err(error)?;
    // The reviewed Windows source links one adjacent SDL3 library. Pin the
    // installed architecture-matched member; never borrow another runtime's DLLs.
    let bytes=bounded_read(&library,64*1024*1024)?;
    if bytes.len()<64 || &bytes[..2]!=b"MZ"{return Err("Forerunner needs its own architecture-matched installed SDL3.dll".into());}
    let pe=u32::from_le_bytes(bytes[60..64].try_into().map_err(error)?) as usize;
    let dll_header=bytes.get(pe..pe.saturating_add(24)).ok_or("SDL3.dll has an invalid PE header")?;
    if &dll_header[..4]!=b"PE\0\0" || dll_header[4..6]!=machine.to_le_bytes() || u16::from_le_bytes([dll_header[22],dll_header[23]])&0x2000==0{return Err("Forerunner's SDL3.dll must match the admitted executable architecture".into());}
    let library_sha=core::hex_bytes(sha2::Sha256::digest(&bytes));drop(bytes);
    let output=build.output.as_ref().ok_or("Build output is missing")?;
    let header=maps::inspect_header(output).map_err(error)?;
    let mcc = build.target == "mcc-cea" && header.version == 13;
    let vehicle_test = mcc && !desktop && header.scenario_type == 1;
    let mcc_local = mcc && desktop && !vr && header.scenario_type <= 1;
    let local = !vr && header.version == 609 && (header.scenario_type == 1 || ((pair || desktop) && header.scenario_type == 0));
    if !vehicle_test && !mcc_local && !local && (header.version != 609 || header.scenario_type != 0) {
        return Err("Forerunner needs a validated CE solo, CE multiplayer or MCC multiplayer vehicle build".into());
    }
    let map = if vehicle_test { VEHICLE_TEST_MAP.into() } else { header.name.clone() };
    let startup = if mcc || local { None } else { runtime::forerunner_registration_startup_selector(reg, executable_sha, &map).map_err(error)? };
    let root=state.root.join("runtime-playtests").join(uuid::Uuid::new_v4().to_string());
    let store=core::storage::Store::for_output(&root).map_err(error)?;
    if pair && (!local || tracing.is_some()) {
        return Err("Two players require a desktop CE build and the default renderer.".into());
    }
    // Both clients read one pinned map, engine and resource set. Each writes a
    // separate cache, profile and log tree. A single-client reservation stopped
    // the first CE pair during startup before either player reached the map.
    let reservation = if pair { RESERVATION + (RESERVATION - COPY_LIMIT) } else { RESERVATION };
    let lease=store.reserve(&root,Some(&installed.data_root),reservation,core::storage::Category::Staging,
        if pair {"Private two-player CE playtest"} else {"Bounded Forerunner authored playtest"}).map_err(error)?;
    fs::create_dir_all(&root).map_err(error)?;lease.mark_owned().map_err(error)?;
    let budget=store.tool_budget(&root).map_err(error)?.ok_or("Missing playtest storage owner")?;
    let name=executable.file_name().and_then(|n|n.to_str()).ok_or("Invalid Forerunner executable name")?.to_owned();
    let mut result=Stage{linked_campaign:false,missing_missions:Vec::new(),crossing:None,tracing,check_pickups:false,combat_test:false,fast_samples:false,rules:None,local_variant:None,forerunner_startup:startup,forerunner_vr:vr,vr_controls:VrPlaytestControls::default(),forerunner_extraction:false,root,lease:Some(lease),budget,build:build.clone(),map,ce_resource_sha256:Default::default(),executable_name:name.clone(),staged_sha256:Default::default()};
    prepare_runtime_roots(&result.root)?;let mut total=0;
    for(source,relative,sha)in[(executable.to_path_buf(),format!("engine/{name}"),executable_sha.to_owned()),(library,"engine/SDL3.dll".into(),library_sha)]{
        copy_pin(&source,&result.root.join(&relative),&sha,&mut total)?;result.staged_sha256.insert(relative,sha);
    }
    if tracing.is_some() {
        if vr || machine!=0x8664 {return Err("Tracing needs desktop Forerunner for Windows x64.".into());}
        for (name,sha) in PREVIEW_FILES {
            let relative=format!("engine/{name}");
            copy_pin(&package.join(name),&result.root.join(&relative),sha,&mut total)
                .map_err(|e|format!("Cannot verify {name}. Choose Default renderer or install the matching Forerunner OpenRemix package. {e}"))?;
            result.staged_sha256.insert(relative,sha.into());
        }
    }
    if vr {
        let name="engine/openxr_loader.dll";
        copy_pin(&package.join("openxr_loader.dll"),&result.root.join(name),REVIEWED_OPENXR_LOADER,&mut total)?;
        result.staged_sha256.insert(name.into(),REVIEWED_OPENXR_LOADER.into());
    }
    for name in ["ui.map","carousel.map"]{
        let ui=installed.data_root.join("maps").join(name);core::reject_links(&ui).map_err(error)?;
        if name=="carousel.map"&&!ui.try_exists().map_err(error)?{continue;}
        if maps::inspect_header(&ui).map_err(error)?.version!=5{return Err("Forerunner needs matching original Xbox UI data; CE/MCC UI is not a substitute".into());}
        let sha=maps::hash_file(&ui).map_err(error)?;let relative=format!("data/maps/{name}");
        copy_pin(&ui,&result.root.join(&relative),&sha,&mut total)?;result.staged_sha256.insert(relative,sha);
    }
    let directory = if mcc { "mcc_maps" } else { "maps_ce" };
    let relative = format!("data/{directory}/{}.map", result.map);
    let sha = build.sha256.clone().ok_or("Build has no SHA-256")?;
    let target = result.root.join(&relative);
    let staged_hash = if let Some((choice, project)) = crossing {
        if !local || pair || vr || build.target != "gbx-custom" {
            return Err("Select a single-player test of a merged Custom Edition multiplayer build.".into());
        }
        let test = stage_crossing(output, &target, &sha, &mut total, choice, project)?;
        let hash = test.map_sha256.clone();
        result.crossing = Some(test);
        hash
    } else {
        copy_pin(output, &target, &sha, &mut total)?;
        sha
    };
    result.staged_sha256.insert(relative, staged_hash);
    if mcc {
        result.budget.check().map_err(error)?;
        return Ok(result);
    }
    let ce=runtime_connections::ce_resource_source(state)?;
    for name in ["bitmaps.map","sounds.map","loc.map"]{total=total.checked_add(fs::metadata(ce.join("maps").join(name)).map_err(error)?.len()).ok_or("Playtest resource size overflow")?;}
    if total>COPY_LIMIT{return Err("Private playtest inputs exceed 512 MiB; no original resource was changed".into());}
    if header.scenario_type == 0 && !levels.is_empty() {
        result.linked_campaign = true;
        result.missing_missions = stage_campaign_links(&result.root, &installed.data_root, &result.map,
            levels, &mut total, &mut result.staged_sha256)?;
    }
    result.ce_resource_sha256=core::runtime_content::prepare_ce_resources(&result.root.join("data"),&ce).map_err(error)?.resource_sha256;
    for(name,sha)in &result.ce_resource_sha256{result.staged_sha256.insert(format!("data/maps_ce/{name}"),sha.clone());}
    result.budget.check().map_err(error)?;Ok(result)
}
fn seal_vehicle_mode(stage: &mut Stage, project: &Project) -> Reply<()> {
    let relative = format!("data/mcc_maps/{}.map", stage.map);
    let sha256 = stage.staged_sha256.get(&relative).ok_or("Missing verified staged map")?.clone();
    let output = stage.root.join(&relative);
    let bytes = fs::metadata(&output).map_err(error)?.len();
    let export = core::build::MapExport {
        project_id: project.id.clone(), build_id: stage.build.id.clone(),
        project_fingerprint: stage.build.project_fingerprint.clone(), output, sha256, bytes,
        cache_version: 13, runtime_id: runtime::RuntimeId::OpenCe, reused: false,
    };
    let mode = core::build::write_vehicle_playtest_mode(&export, project).map_err(error)?;
    stage.staged_sha256.insert(format!("data/mcc_maps/{}.spark-mode.json", stage.map), maps::hash_file(&mode).map_err(error)?);
    stage.budget.check().map_err(error)
}

fn apply_forerunner_startup(command:&mut Command,selector:Option<String>)->Reply<Option<String>>{
    command.env_remove("HALO_START_MAP");
    if let Some(selector)=&selector{command.env("HALO_START_MAP",selector);}
    Ok(selector)
}
fn forerunner_command(state:&AppState,reg:&runtime::RuntimeRegistration,stage:&Stage)->Reply<Command>{
    Ok(forerunner_commands(state,reg,stage,false)?.0)
}
fn forerunner_commands(state:&AppState,reg:&runtime::RuntimeRegistration,stage:&Stage,pair:bool)->Reply<(Command,Option<Command>)>{
    let original=runtime::prepare_launch(reg).map_err(error)?;
    if original.profile_interface.as_deref()!=Some("forerunner"){return Err("Forerunner identity changed; no playtest was started".into());}
    for(relative,sha)in &stage.staged_sha256{
        let file=stage.root.join(relative);core::reject_links(&file).map_err(error)?;
        if maps::hash_file(&file).map_err(error)?!=*sha{return Err(format!("Private playtest member {relative} changed before launch"));}
    }
    if stage.staged_sha256.get(&format!("engine/{}",stage.executable_name))!=Some(&original.executable_sha256){return Err("Forerunner executable changed after staging; the private copy was not launched".into());}
    let mut isolated=reg.clone();isolated.root=stage.root.join("engine");isolated.executable=isolated.root.join(&stage.executable_name);isolated.data_root=Some(stage.root.join("data"));
    let plan=runtime::prepare_launch(&isolated).map_err(error)?;
    let mut command=registered_runtime_command_at(state,&isolated,&plan,Some(&stage.root.join("profile")))?;
    // Native HaloScript owns these waves. A reviewed CE startup request uses
    // only this staged cache; no debug/test startup is inherited.
    for(key,value)in[("HALO_NET_ONLINE","false"),("HALO_NET_PUBLIC_LOBBY","false"),("HALO_NET_JOIN_FROM_CLIPBOARD","never"),("HALO_NET_FIREFIGHT_ENCOUNTER","false"),("HALO_CUSTOM_EDITION","true"),("HALO_CRASH_REPORTS","no"),("HALO_DISCORD_PRESENCE","off")]{command.env(key,value);}
    if stage.forerunner_extraction&&runtime::forerunner_registration_machine(reg,&original.executable_sha256).map_err(error)?!=Some(0x8664){return Err("This older Forerunner build is not reviewed for native Extraction settlement; select the current verified x64 profile".into());}
    let vehicle_test = stage.build.target == "mcc-cea" && stage.local_variant.is_none();
    let startup = if vehicle_test || stage.local_variant.is_some() { None } else {
        runtime::forerunner_registration_startup_selector(reg, &original.executable_sha256, &stage.map).map_err(error)?
    };
    if startup!=stage.forerunner_startup{return Err("Forerunner startup contract changed after staging; no process was launched".into());}
    apply_forerunner_startup(&mut command,startup)?;
    if stage.linked_campaign && !pair && stage.local_variant.is_none() {
        // Request per-map rendering evidence in this private session only.
        command.env("HALO_CONSOLE_LOG","all").env("HALO_STATS_LOG","true");
    }
    if let Some(variant) = stage.local_variant {
        if vehicle_test || stage.forerunner_vr || stage.forerunner_extraction || !core::ce_host::map_selector(&stage.map) {
            return Err("This map cannot start as a private local match.".into());
        }
        // Forerunner's local match selector, with normal player input and no public host.
        let selector = if stage.build.target == "mcc-cea" {
            command.env("HALO_MCC_CAMPAIGNS","true").env("HALO_NET_COOP_SCRIPT_ADAPTATIONS","false");
            format!("mcc_maps\\{}",stage.map)
        } else {
            format!("{}@ce", stage.map)
        };
        if stage.combat_test {
            if variant!="coop" || !matches!(stage.build.target.as_str(),"mcc-cea"|"gbx-custom") {
                return Err("Use a private CE or MCC campaign for AI combat tests.".into());
            }
            command.env("HALO_NETWORK_TEST_ACTORS",if stage.fast_samples {"0.1"} else {"0.5"}).env("HALO_NETWORK_TEST_AIM_AI","1");
        }
        if stage.check_pickups {
            command.env("HALO_NETWORK_TEST_ITEMS", "3");
        }
        let variant = match &stage.rules {
            Some(rules) => {
                command.env("HALO_NETWORK_TEST_SCORE", "0");
                format!("file:{}", rules.stem)
            }
            None => variant.to_owned(),
        };
        command.env("HALO_NETWORK_TEST", format!("local:{selector}:{variant}"))
            .env("HALO_NETWORK_TEST_START","2").env("HALO_TEST_INPUT","")
            .env("HALO_NETWORK_TEST_KILL","0").env("HALO_NETWORK_TEST_SHOOT","0")
            .env("HALO_NET_HOST_PUBLIC","false").env("HALO_NET_ALLOW_UPNP","false")
            .env("HALO_CONSOLE_LOG","all").env("HALO_MAX_FPS","60")
            .env("HALO_DISPLAY_MODE","windowed").env("HALO_WINDOW_SIZE","1280x720");
    }
    if let Some(crossing) = &stage.crossing {
        if pair || stage.rules.is_some() || stage.local_variant != Some("slayer") {
            return Err("A crossing rehearsal requires one local player and the map default.".into());
        }
        if crossing.choice.drive {
            command.env("HALO_NETWORK_TEST_ITEMS", "1").env("HALO_NETWORK_TEST_ACTORS", "0.5");
        }
        command.env("HALO_NETWORK_TEST_LOCAL_PLAYERS", "1")
            .env("HALO_NET_MAP_SHARE", "false").env("HALO_NET_MAP_SEED", "false")
            .env("HALO_NET_MAP_DOWNLOAD", "false");
    }
    if let Some(mode)=stage.tracing {mode.apply(&mut command);}
    if stage.forerunner_vr {
        command.arg("--vr").env("HALO_WORLD_TRACING","off").env("HALO_HDR","false");
        stage.vr_controls.apply(&mut command);
    }
    command.env("HALO_EXTRACTION",if stage.forerunner_extraction{"true"}else{"false"});
    if vehicle_test {
        command.env("HALO_MENUS", "chupathingy")
            .env("HALO_NET_HOST_PUBLIC", "false")
            .env("HALO_NET_ALLOW_UPNP", "false");
    }
    if stage.forerunner_extraction {
        // A fresh private profile can otherwise use the classic menu, which has no Extraction entry.
        command.env("HALO_MENUS", "chupathingy")
            .env("HALO_NET_COOP_SCRIPT_ADAPTATIONS", "false");
    }
    if runtime::forerunner_registration_machine(reg,&original.executable_sha256).map_err(error)?==Some(0x014c){command.env("HALO_RENDERER","gl");}
    command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let guest = if pair {
        if stage.local_variant.is_none() || !ce_playtest_target(&stage.build.target) || stage.forerunner_vr || stage.tracing.is_some() || stage.forerunner_extraction {
            return Err("Two-player tests require a desktop Custom Edition build.".into());
        }
        let mut second = registered_runtime_command_at(state,&isolated,&plan,Some(&stage.root.join("guest/profile")))?;
        second.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        match (&stage.rules, stage.local_variant) {
            (None, Some("coop")) => private_pair::configure_campaign(&mut command,&mut second,&stage.map)?,
            (Some(rules), Some(mode)) if mode != "coop" => private_pair::configure(&mut command,&mut second,&stage.map,rules)?,
            (None, Some(mode)) => private_pair::configure_default(&mut command,&mut second,&stage.map,mode)?,
            _ => return Err("Choose a CE campaign or multiplayer map.".into()),
        }
        if stage.combat_test {
            if stage.check_pickups {second.env("HALO_NETWORK_TEST_ITEMS","3");}
            second.env("HALO_NETWORK_TEST_ACTORS",if stage.fast_samples {"0.1"} else {"0.5"})
                .env("HALO_NETWORK_TEST_AIM_AI","1");
        }
        Some(second)
    } else { None };
    Ok((command,guest))
}
fn stage(state: &AppState, reg: &runtime::RuntimeRegistration, build: BuildRecord, vr:bool) -> Reply<Stage> {
    if reg.runtime_id==runtime::RuntimeId::OpenCe{return stage_forerunner(state,reg,build,vr,false,None,false,None,&[]);}
    let installed = runtime::inspect_registration(reg).map_err(error)?;
    let output = build.output.as_ref().ok_or("Build output is missing")?;
    let header = maps::inspect_header(output).map_err(error)?;
    let root = state.root.join("runtime-playtests").join(uuid::Uuid::new_v4().to_string());
    let store = core::storage::Store::for_output(&root).map_err(error)?;
    let lease = store.reserve(&root, Some(&installed.data_root), RESERVATION, core::storage::Category::Staging, "Bounded Chupathingy native rebuild/playtest").map_err(error)?;
    fs::create_dir_all(&root).map_err(error)?;
    lease.mark_owned().map_err(error)?;
    let budget = store.tool_budget(&root).map_err(error)?.ok_or("Missing playtest storage owner")?;
    let mut result = Stage { linked_campaign:false,missing_missions:Vec::new(),crossing:None,tracing:None,check_pickups:false,combat_test:false,fast_samples:false,rules:None,local_variant:None,forerunner_startup:None,forerunner_vr:false,vr_controls:VrPlaytestControls::default(),forerunner_extraction:false, root, lease: Some(lease), budget, build: build.clone(), map: header.name.clone(), ce_resource_sha256: Default::default(), executable_name: String::new(), staged_sha256: Default::default() };
    prepare_runtime_roots(&result.root)?;
    let mut total = 0;
    let engine_source=installed.executable.as_deref().and_then(Path::parent).ok_or("Runtime executable has no package folder")?;
    for &(name,sha,size) in core::runtime_packages::chupathingy_playtest_members() {
        let source=engine_source.join(name);
        if fs::metadata(&source).map_err(|problem|format!("Chupathingy package member {name} is missing: {problem}"))?.len()!=size {
            return Err(format!("Chupathingy package member {name} differs from the reviewed release; reconnect the correct package"));
        }
        copy_pin(&source,&result.root.join("engine").join(name),sha,&mut total).map_err(|problem|format!("Chupathingy package member {name}: {problem}"))?;
    }
    for name in ["ui.map", "carousel.map"] {
        let file = installed.data_root.join("maps").join(name);
        if name == "carousel.map" && !file.try_exists().map_err(error)? { continue; }
        core::reject_links(&file).map_err(error)?;
        if maps::inspect_header(&file).map_err(error)?.version != 5 { return Err("Connect the matching Xbox UI assets for Chupathingy; CE/MCC UI cannot substitute".into()); }
        copy_pin(&file, &result.root.join("data/maps").join(name), &maps::hash_file(&file).map_err(error)?, &mut total)?;
    }
    copy_pin(output, &result.root.join("data/maps_ce").join(format!("{}.map", header.name)), build.sha256.as_deref().ok_or("Build has no SHA-256")?, &mut total)?;
    // Chupathingy requires CE banks even when the selected map embeds its own
    // tag payloads. Reuse the existing validated CE-bank preparation, always
    // into this disposable data root and never into the original installation.
    let ce=runtime_connections::ce_resource_source(state)?;
    for name in ["bitmaps.map","sounds.map","loc.map"] {
        total=total.checked_add(fs::metadata(ce.join("maps").join(name)).map_err(error)?.len()).ok_or("Playtest resource size overflow")?;
    }
    if total>COPY_LIMIT{return Err("Private playtest inputs exceed 512 MiB; original resources were not changed".into());}
    let resources=core::runtime_content::prepare_ce_resources(&result.root.join("data"),&ce).map_err(error)?;
    result.ce_resource_sha256=resources.resource_sha256;
    result.budget.check().map_err(error)?;
    Ok(result)
}
fn play_command(state:&AppState, reg: &runtime::RuntimeRegistration, stage: &Stage) -> Reply<Command> {
    if reg.runtime_id==runtime::RuntimeId::OpenCe{return forerunner_command(state,reg,stage);}
    let installed = runtime::prepare_launch(reg).map_err(error)?;
    let pin = core::runtime_packages::package("chupathingy").map_err(error)?;
    if maps::hash_file(&installed.executable).map_err(error)? != pin.executable_sha256 { return Err("Chupathingy changed before launch; no process was restarted".into()); }
    for &(name,sha,_) in core::runtime_packages::chupathingy_playtest_members() {
        if maps::hash_file(&stage.root.join("engine").join(name)).map_err(error)?!=sha{return Err(format!("Private engine member {name} changed before launch"));}
    }
    let mut command = Command::new(runtime::process_path(&stage.root.join("engine").join(pin.executable)).map_err(error)?);
    command.arg("--play"); // Documented one-run mode choice; native missing-resource checks remain active.
    command.current_dir(runtime::process_path(&stage.root).map_err(error)?).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    // Do not inherit debugging, online hosting, capture or download overrides.
    for (key, _) in std::env::vars_os().filter(|(key,_)|key.to_string_lossy().to_ascii_uppercase().starts_with("HALO_")) { command.env_remove(key); }
    for (key, value) in [
        ("HALO_NET_ONLINE","false"),("HALO_NET_PUBLIC_LOBBY","false"),("HALO_NET_HOST_PUBLIC","false"),("HALO_NET_COOP_PUBLIC","false"),
        ("HALO_NET_ALLOW_UPNP","false"),("HALO_NET_LIST_GAMES","false"),("HALO_NET_REPORT_HOSTED","false"),("HALO_NET_REPORT_GAMES","false"),
        ("HALO_NET_REPORT_EVENTS","false"),("HALO_NET_SHARE_PROFILE","false"),("HALO_NET_BROWSER",""),("HALO_NET_COPY_TO_CLIPBOARD","false"),
        ("HALO_NET_JOIN_FROM_CLIPBOARD","never"),("HALO_NET_MAP_DOWNLOADS","never"),("HALO_UPDATE_AUTO","false"),("HALO_MOVE_OLD_MAP_FOLDERS","no"),
        ("HALO_CRASH_REPORTS","no"),("HALO_DISCORD_PRESENCE","off"),("HALO_NETWORK_TEST_START","2"),("HALO_TEST_INPUT",""),
        ("HALO_DISPLAY_MODE","windowed"),("HALO_WINDOW_SIZE","1280x720"),("HALO_LAUNCHER_MODE_CHOICE","default"),("HALO_LAUNCHER_DEFAULT_MODE","vanilla"),
        ("HALO_CONSOLE_LOG","all"),("HALO_NETWORK_TEST_SHOOT","0"),("HALO_NETWORK_TEST_KILL","0"),("HALO_NET_ADDRESS","127.0.0.210"),("HALO_NET_BROADCAST","127.0.0.210"),
    ] { command.env(key,value); }
    command.env("HALO_NETWORK_TEST", format!("host:{}@ce:slayer",stage.map));
    for (key, folder) in RUNTIME_ROOTS {
        command.env(key, runtime::process_path(&stage.root.join(folder)).map_err(error)?);
    }
    #[cfg(windows)] { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
    Ok(command)
}
fn capture(mut pipe: impl Read + Send + 'static, tail: Arc<Mutex<Vec<u8>>>, drive: bool, campaign: Option<Arc<CampaignWatch>>, spawn_rows: Option<Arc<Mutex<String>>>) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let mut bytes = [0;4096];
        let mut recent = Vec::new();
        let mut partial = Vec::new();
        let mut oversized = false;
        while let Ok(n) = pipe.read(&mut bytes) {
            if n==0 { break; }
            // The host prints the spawn table once. A busy map can roll
            // those rows out of the console before map identity is confirmed.
            // Each pipe owns its partial line. Never join two different pipes.
            if let Some(rows) = &spawn_rows {
                for part in bytes[..n].split_inclusive(|b| *b == b'\n') {
                    oversized |= partial.len() + part.len() > 1024;
                    if !oversized { partial.extend_from_slice(part); }
                    if part.last() == Some(&b'\n') {
                        if !oversized {
                            if let Ok(line) = std::str::from_utf8(&partial) {
                                if line.contains("network test: spawn ") {
                                    if let Ok(mut pending) = rows.lock() {
                                        if pending.len() + line.len() <= 256 * 1024 { pending.push_str(line); }
                                    }
                                }
                            }
                        }
                        partial.clear();
                        oversized = false;
                    }
                }
            }
            if let Some(watch) = campaign.as_ref().filter(|w| w.loaded.get().is_none()) {
                recent.extend_from_slice(&bytes[..n]);
                watch.observe(&String::from_utf8_lossy(&recent));
                let discard = recent.len().saturating_sub(256);
                recent.drain(..discard);
            }
            if let Ok(mut out) = tail.lock() {
                out.extend_from_slice(&bytes[..n]);
                // Drive observations need complete item tables from consecutive
                // seconds. Trim them in blocks instead of shifting on each row.
                if drive && out.len() <= 1024 * 1024 { continue; }
                let keep = if drive { 768 * 1024 } else { 32768 };
                let extra = out.len().saturating_sub(keep);
                out.drain(..extra);
            }
        }
    })
}
// Keep the useful end of this owned session's log in the existing UI before
// Stage disposes scratch. Never enumerate a runtime install or follow a link.
const DEBUG_TAIL_BYTES:usize=16*1024;
fn bounded_log_text(bytes:&[u8],limit:usize)->String {
    let mut text=String::from_utf8_lossy(bytes).replace('\0', "");
    if text.len()>limit {let mut start=text.len()-limit;while !text.is_char_boundary(start){start+=1;}text.drain(..start);}
    text
}
fn private_debug_tail(root:&Path,runtime_id:runtime::RuntimeId)->Reply<String>{
    use std::io::{Seek,SeekFrom};
    let relative=if runtime_id==runtime::RuntimeId::OpenCe{"profile/logs/debug.txt"}else{"logs/debug.txt"};
    let file=root.join(relative);core::reject_links(&file).map_err(error)?;
    let mut input=match fs::File::open(&file){Ok(file)=>file,Err(e)if e.kind()==std::io::ErrorKind::NotFound=>return Ok(String::new()),Err(e)=>return Err(error(e))};
    let metadata=input.metadata().map_err(error)?;
    if !metadata.is_file(){return Err("Private debug log is not a regular file".into());}
    let begin=metadata.len().saturating_sub(DEBUG_TAIL_BYTES as u64);
    input.seek(SeekFrom::Start(begin)).map_err(error)?;let mut bytes=Vec::new();
    std::io::Read::by_ref(&mut input).take(DEBUG_TAIL_BYTES as u64).read_to_end(&mut bytes).map_err(error)?;
    let text=bounded_log_text(&bytes,DEBUG_TAIL_BYTES);
    if text.is_empty(){return Ok(String::new());}
    Ok(format!("\n--- Private {relative}{} ---\n{text}",if begin>0{" (earlier bytes omitted)"}else{""}))
}
fn diagnostic_tail(root:&Path,runtime_id:runtime::RuntimeId,console:&[u8])->String{
    let mut text=bounded_log_text(console,32768);
    match private_debug_tail(root,runtime_id){Ok(debug)=>text.push_str(&debug),Err(problem)=>{text.push_str("\n--- Private debug log unavailable: ");text.extend(problem.chars().take(300));text.push_str(" ---\n");}}
    text
}
fn fatal_native_line(text:&str)->Option<String>{
    // A conservative stop guard, not the offline QA health classifier or a
    // claim that an unclassified/missing log proves healthy gameplay.
    text.lines().find(|line|{let line=line.to_ascii_lowercase();["exception halt","exception assert","exception access violation","unhandled exception","crash: exception"].iter().any(|fatal|line.contains(fatal))}).map(|line|line.chars().take(512).collect())
}
fn finish_session(session:&Session,result:Reply<()>){
    if let Ok(mut view)=session.view.lock(){
        let result=match fatal_native_line(&view.console_tail){Some(fault)=>Err(format!("Native playtest failed: {fault}. Copy diagnostic tail for the full retained log. Source and previous-good builds remain available.")),None=>result};
        view.guest_process_id=None;view.process_id=None;view.game_build_id=None;view.game_sha256=None;view.pending_job_id=None;
        view.phase=if result.is_ok(){"stopped"}else{"failed"}.into();view.error=result.as_ref().err().cloned();
        view.detail=result.err().unwrap_or_else(||"Private playtest stopped; diagnostic tail, source and build history remain. Owned scratch cleanup was requested.".into());
    }
}
fn launch_client(command: Command) -> Reply<PlayClient> {
    launch_with_telemetry(command, false, None, false)
}
fn launch_with_telemetry(mut command: Command, drive: bool, campaign: Option<Arc<CampaignWatch>>, collect_spawns:bool) -> Reply<PlayClient> {
    // Reuse the existing kill-on-owner-exit native process lifetime guard.
    let mut process=ce_host_native::OwnedProcess::spawn(&mut command)?;
    let tail=Arc::new(Mutex::new(Vec::new()));
    let mut captures=Vec::new();
    let spawn_rows=collect_spawns.then(||Arc::new(Mutex::new(String::new())));
    if let Some(pipe)=process.child.stdout.take(){captures.push(capture(pipe,tail.clone(),drive,campaign.clone(),spawn_rows.clone()));}
    if let Some(pipe)=process.child.stderr.take(){captures.push(capture(pipe,tail.clone(),drive,campaign.clone(),spawn_rows.clone()));}
    Ok(PlayClient{process,tail,captures,campaign,spawn_rows})
}
fn prepare_clients(state:&AppState, reg:&runtime::RuntimeRegistration, stage:&Stage, pair:bool) -> Reply<(Command,Option<Command>)> {
    if pair {
        if reg.runtime_id!=runtime::RuntimeId::OpenCe {return Err("Connect Forerunner before testing with two players.".into());}
        return forerunner_commands(state,reg,stage,true);
    }
    Ok((play_command(state,reg,stage)?,None))
}
fn launch_command((command,second): (Command,Option<Command>), stage: Stage) -> Reply<Running> {
    let campaign = stage.linked_campaign.then(|| Arc::new(CampaignWatch { start: stage.map.clone(), departed: AtomicBool::new(false), loaded:Default::default() }));
    let host=launch_with_telemetry(command,stage.crossing.as_ref().is_some_and(|c| c.choice.drive),campaign.clone(),stage.check_pickups)?;
    let guest=second.map(|command| launch_with_telemetry(command,false,campaign,false)).transpose()?;
    Ok(Running{guest,host,stage,started:Instant::now()})
}
fn owned_session(workbench: &WorkbenchState, owner: &str, id: &str) -> Reply<Arc<Session>> {
    workbench.rebuilds.get(owner).filter(|s|s.view.lock().is_ok_and(|v|v.id==id)).cloned().ok_or("This playtest belongs to another window or has ended".into())
}
fn owned(state: &AppState, owner: &str, id: &str) -> Reply<Arc<Session>> {
    owned_session(&*lock(&state.runtime_workbench)?,owner,id)
}
fn publish_forerunner(view:&mut View,startup:Option<String>,map:&str)->Reply<()>{
        view.game_build_id=None;view.game_sha256=None;
        view.startup_map=startup;
        if let Some(selector)=view.startup_map.clone(){view.phase="awaitingMapStartup".into();view.detail=format!("Forerunner was asked to start the staged CE solo map {selector} fresh. Create a playtest player profile if prompted. Map confirmation depends on the reviewed runtime. A normal exit keeps the playtest profile and removes staged files.");}
        else{view.phase="awaitingMapSelection".into();view.detail=format!("Forerunner opened with an isolated CE solo cache: {}. This reviewed build uses its native custom campaign chooser; create a playtest player profile if prompted. A normal exit keeps the playtest profile and removes staged files.",map);}
    Ok(())
}
fn publish(session: &Session, run: &Running) -> Reply<()> {
    let mut view=lock(&session.view)?;
    view.console_tail.clear(); // The next staged revision must not display the old child's log.
    view.guest_process_id=run.guest.as_ref().map(|guest|guest.process.child.id());
    view.process_id=Some(run.host.process.child.id()); view.compiled_build_id=run.stage.build.id.clone(); view.compiled_sha256=run.stage.build.sha256.clone().ok_or("Missing map hash")?;
    view.crossing = run.stage.crossing.clone();
    view.ce_resource_sha256=run.stage.ce_resource_sha256.clone();
    view.staged_map=run.stage.map.clone();view.engine_sha256=run.stage.staged_sha256.iter().filter(|(name,_)|name.starts_with("engine/")).map(|(name,sha)|(name.clone(),sha.clone())).collect();
    if view.vehicle_test {
        view.phase = "awaitingMapSelection".into();
        view.detail = format!("In Forerunner, choose Zombies → Play Solo → {}. Create a temporary profile if prompted. Spark is waiting for your in-game check.", run.stage.map);
        view.game_build_id = None;
        view.game_sha256 = None;
        return Ok(());
    }
    if view.runtime_id==runtime::RuntimeId::OpenCe{
        if run.stage.local_variant.is_some() {
            view.phase="loading".into();
            view.detail=if view.local_pair {format!("Joining both players on {}…",run.stage.map)}
                else {format!("Starting a private match on {}…",run.stage.map)};
            return Ok(());
        }
        publish_forerunner(&mut view,run.stage.forerunner_startup.clone(),&run.stage.map)?;
        if run.stage.forerunner_vr {
            view.detail=format!("Forerunner VR was requested for {}. Headset output and map entry are awaiting confirmation.",run.stage.map);
        }
        return Ok(());
    }
    view.game_build_id=None; view.game_sha256=None; view.phase="loading".into();
    view.detail="Private native playtest started; waiting for an actual engine gameplay tick. Rebuild restarts this round and does not replace live geometry.".into();
    Ok(())
}
fn confirm_forerunner_startup(
    view: &mut View, receipt_kind: Option<&str>, output: &str,
) {
    if view.runtime_id != runtime::RuntimeId::OpenCe || view.vehicle_test ||
        view.phase != "awaitingMapStartup" || view.process_id.is_none() ||
        receipt_kind != Some(runtime::FORERUNNER_STARTUP_RECEIPT)
    {
        return;
    }
    let Some(selector) = view.startup_map.as_deref() else { return; };
    if runtime::forerunner_startup_receipt(output, selector, &view.compiled_sha256) {
        view.game_build_id = Some(view.compiled_build_id.clone());
        view.game_sha256 = Some(view.compiled_sha256.clone());
        view.phase = "running".into();
        view.detail = format!("Forerunner entered {selector} and ran its first gameplay tick.");
    } else if output.contains("startup map waiting for a player profile") {
        view.detail = "Choose or create a player in Forerunner to start this map. Spark will remember the player for future tests.".into();
    }
}

fn drive(app: tauri::AppHandle, owner: String, reg: runtime::RuntimeRegistration, session: Arc<Session>, mut run: Running) -> Reply<()> {
    let began=Instant::now(); let mut checked=Instant::now();
    let mut local_map_loaded=false;
    let mut receipt = MatchReceipt::default();
    let mut pair_receipt = private_pair::PairReceipt::default();
    let mut guest_map_loaded=false;
    let mut departed=false;
    let mut confirmed_before_departure=false;
    let mut reported_destination=false;
    let mut checked_destination=None;
    let mut rendered_destination=false;
    // The diagnostic file and console tail update on separate passes. Publish
    // a restore only alongside the corresponding per-attempt combat samples.
    let mut observed_reload=None;
    let mut combat=if run.stage.combat_test {lock(&session.view)?.combat_groups.clone()} else {Vec::new()};
    let map_marker=format!("mcc: loaded mcc_maps\\{} (",run.stage.map);
    let ready_log = reg.reviewed_companion.as_ref()
        .and_then(|review| review.capabilities.startup_map.as_ref())
        .and_then(|startup| startup.ready_log.as_deref());
    let result=(||{loop {
        if session.stopping.load(Ordering::Relaxed) || app.get_webview_window(&owner).is_none() { return Ok(()); }
        if began.elapsed()>Duration::from_secs(8*60*60) { return Err("Private playtest reached its eight-hour lifetime; source and builds stay saved".into()); }
        if !departed && run.host.campaign.as_ref().is_some_and(|watch| watch.departed.load(Ordering::Relaxed)) {
            departed=true;
            let mut view=lock(&session.view)?;
            confirmed_before_departure=view.game_build_id.take().is_some();
            view.game_sha256=None;
            view.phase="campaignTransition".into();
            view.detail="Mission changed. The starting build no longer identifies the current map. Check the next mission in Forerunner.".into();
        }
        if departed && !reported_destination {
            if let Some(name) = run.host.campaign.as_ref().and_then(|watch| watch.loaded.get()) {
                let relative = format!("data/maps_ce/{name}.map");
                if let Some(pin) = run.stage.staged_sha256.get(&relative) {
                    let path = run.stage.root.join(&relative);
                    core::reject_links(&path).map_err(error)?;
                    if maps::hash_file(&path).map_err(error)? != *pin {
                        return Err(format!("{name}.map changed during the mission transition. Stop and play again."));
                    }
                    checked_destination=Some((name.clone(),pin.clone()));
                    lock(&session.view)?.detail=format!(
                        "Forerunner read the tags for {name}. Private copy {:.8} matches the installed mission at launch. Check gameplay in Forerunner.", pin);
                }
                reported_destination=true;
            }
        }
        if let Some(guest)=&mut run.guest {
            if let Some(exit)=guest.process.child.try_wait().map_err(error)? {
                if exit.success() && (confirmed_before_departure || lock(&session.view)?.game_build_id.is_some()) { return Ok(()); }
                return Err(format!("Player two exited ({exit}). Check both game windows or try Play with two players turned off."));
            }
        }
        if let Some(exit)=run.host.process.child.try_wait().map_err(error)? { if reg.runtime_id==runtime::RuntimeId::OpenCe&&exit.success()&&(run.guest.is_none()||confirmed_before_departure||lock(&session.view)?.game_build_id.is_some()){return Ok(());} return Err(format!("Private playtest exited ({exit}); source and previous-good native builds remain available")); }
        if checked.elapsed()>Duration::from_secs(2) {
            run.stage.budget.check().map_err(error)?;checked=Instant::now();
            let (output, drive_trace) = {
                let tail=lock(&run.host.tail)?;
                let trace=run.stage.crossing.as_ref().filter(|c| c.choice.drive)
                    .map(|_|bounded_log_text(&tail,1024*1024));
                // The user-facing diagnostics stay bounded to the normal tail.
                (diagnostic_tail(&run.stage.root,reg.runtime_id,&tail),trace)
            };
            let guest_output=if let Some(guest)=&run.guest {
                let log=diagnostic_tail(&run.stage.root.join("guest"),reg.runtime_id,&lock(&guest.tail)?);
                if let Some(fault)=fatal_native_line(&log){return Err(format!("Player two reported: {fault}"));}
                Some(log)
            } else { None };
            if let Some(watch) = run.host.campaign.as_ref().filter(|w| w.loaded.get().is_none()) {
                watch.observe(&output);
                if let Some(guest) = &guest_output { watch.observe(guest); }
            }
            if !rendered_destination && run.guest.is_none() && run.stage.local_variant.is_none() {
                if let Some((name,pin)) = &checked_destination {
                    if campaign_rendered(&output, name) {
                        lock(&session.view)?.detail = format!("Forerunner rendered {name} in campaign mode. Private copy {:.8} matched the installed mission. Test the player controls in the game.", pin);
                        rendered_destination=true;
                    }
                }
            }
            let fault=fatal_native_line(&output);
            let mut view=lock(&session.view)?;
            if let Some(mode)=run.stage.tracing {
                if let Some(status)=mode.status(&output) {view.tracing_status=Some(status);}
                else if run.started.elapsed()>Duration::from_secs(45) && view.tracing_status.as_deref().is_some_and(|s|s.starts_with("Tracing requested")) {
                    view.tracing_status=Some("Tracing unconfirmed. Check Vulkan and NVIDIA support.".into());
                }
            }
            if run.stage.forerunner_vr {
                if output.contains("OpenXR: first stereo layer submitted") {
                    view.detail="Forerunner submitted stereo frames. Confirm you entered the authored map and controls track correctly.".into();
                } else if output.contains("flat-screen fallback") || output.contains("flat-screen Vulkan remains available") {
                    view.detail="Forerunner fell back to the desktop. Check the active OpenXR runtime and headset before retrying.".into();
                }
            }
            if !departed && run.stage.local_variant.is_some() && view.game_build_id.is_none() && fault.is_none() {
                let mcc = run.stage.build.target == "mcc-cea";
                let prefix = if mcc {
                    format!("mcc: loaded mcc_maps\\{} (", run.stage.map)
                } else {
                    format!("Custom Edition map {}@ce: ",run.stage.map)
                };
                let loaded = |log:&str| log.lines().any(|line|line.split_once(&prefix).is_some_and(|(_,rest)|
                    rest.split_once(" tags, ").is_some_and(|(count,parts)|count.parse::<u32>().is_ok_and(|n|n>0) && if mcc { parts.ends_with(" bytes of runtime tags)") } else { parts.contains(" model parts (") })));
                local_map_loaded |= loaded(&output) || drive_trace.as_deref().is_some_and(loaded);
                let joined = if let Some(guest)=guest_output.as_deref() {
                    guest_map_loaded |= loaded(guest);
                    let both=match &run.stage.rules {
                        Some(rules) => pair_receipt.observe(&output,guest,rules),
                        None if run.stage.local_variant==Some("coop") => pair_receipt.campaign(&output,guest),
                        None => pair_receipt.map_default(&output, guest, run.stage.local_variant.ok_or("Missing map game mode.")?),
                    };
                    guest_map_loaded && both
                } else if let Some(mode)=view.stock_mode.as_deref() {
                    pair_receipt.selected_stock(&output,mode)
                } else { true };
                let playing = match &run.stage.rules {
                    Some(rules) => receipt.observe(rules, &output),
                    None => drive_trace.as_deref().unwrap_or(&output).lines().any(|line|line.contains("network test: tick ") && line.contains(" player 0: (")),
                };
                if local_map_loaded && playing && joined {
                    let path=run.stage.root.join(if mcc { "data/mcc_maps" } else { "data/maps_ce" }).join(format!("{}.map",run.stage.map));
                    core::reject_links(&path).map_err(error)?;
                    let played = view.crossing.as_ref().map(|c| &c.map_sha256).unwrap_or(&view.compiled_sha256).clone();
                    if maps::hash_file(&path).map_err(error)? != played {
                        return Err("The private map changed while loading. Build and play again.".into());
                    }
                    view.detail = if let Some(rules) = &run.stage.rules {
                        let path = run.stage.root.join(rules.relative_path());
                        core::reject_links(&path).map_err(error)?;
                        if maps::hash_file(&path).map_err(error)? != rules.hash() {
                            return Err("The game type changed while loading. Check its rules and play again.".into());
                        }
                        if view.local_pair {
                            format!("Two players · {} · {} · score goal {}.",run.stage.map,rules.name,rules.score)
                        } else { format!("Playing {} · {} · score goal {}.",run.stage.map,rules.name,rules.score) }
                    } else if view.local_pair && !view.campaign_pair {
                        format!("Two players · {} · {} · build {:.8} verified.",run.stage.map,run.stage.local_variant.unwrap_or_default().replace('_'," "),view.compiled_sha256)
                    } else if view.local_pair {
                        format!("Two-player co-op · {} · build {:.8} verified.",run.stage.map,view.compiled_sha256)
                    } else if let Some(test) = &view.crossing {
                        format!("{} · temporary starts · copy {:.8}.", test.label, played)
                    } else if let Some(mode)=view.stock_mode.as_deref() {
                        format!("Playing {} · {} · build {:.8} verified.",run.stage.map,mode.replace('_'," "),view.compiled_sha256)
                    } else { format!("Playing {} · build {:.8} verified.",run.stage.map,view.compiled_sha256) };
                    view.game_build_id=Some(view.compiled_build_id.clone());
                    view.game_sha256=Some(played);
                    view.phase="running".into();
                }
            }
            if run.stage.local_variant.is_none() && fault.is_none() { confirm_forerunner_startup(&mut view, ready_log, &output); }

            if view.game_sha256.is_some() && fault.is_none() {
                if let Some(test) = view.crossing.as_mut() {
                    if test.choice.drive {
                        crossing::observe_drive(&mut test.progress, &test.path, drive_trace.as_deref().unwrap_or(&output));
                    } else {
                        crossing::observe(&mut test.progress, &test.path, &output);
                    }
                }
            }
            if run.stage.combat_test && view.game_sha256.is_some() && fault.is_none(){
                observe_reload(&mut observed_reload,&output);
            }
            if run.stage.check_pickups && fault.is_none() && view.game_sha256.is_some() {
                if let Some(rows) = &run.host.spawn_rows {
                    let pending = std::mem::take(&mut *lock(rows)?);
                    if !pending.is_empty() { observe_pickup_rules(&mut view.pickup_rules, &pending); }
                }
                observe_pickups(&mut view.pickup_types, &output);
                if let Some(log)=guest_output.as_deref().filter(|_|guest_map_loaded){
                    observe_player_pickups(&mut view.pickup_types,log,true);
                }
                observe_vehicles(&mut view.vehicle_types, &output);
            }
            if !departed && !run.stage.missing_missions.is_empty() {
                let warning = format!(" Install these next missions in Forerunner before testing the transition: {}.", run.stage.missing_missions.join(", "));
                if !view.detail.ends_with(&warning) { view.detail.push_str(&warning); }
            }
            view.console_tail=output;
            if let Some(guest)=guest_output {
                view.console_tail.push_str("\n--- Private second player ---\n");
                view.console_tail.push_str(&guest);
            }
            if let Some(fault)=fault{return Err(format!("Native playtest reported: {fault}"));}
        }
        if !departed && run.stage.local_variant.is_some() && run.started.elapsed()>Duration::from_secs(180) && lock(&session.view)?.game_build_id.is_none() {
            if run.guest.is_some(){
                return Err("The two players did not join the same match within three minutes. Check both logs or turn off Two players on this PC.".into());
            }
            if let Some(rules) = &run.stage.rules {
                return Err(format!("Forerunner did not confirm {} with score goal {} and a live player. Check the match log or try Map default.", rules.name, rules.score));
            }
            return Err("Forerunner did not confirm the map and player spawn within three minutes. Check player starts and the playtest log.".into());
        }
        if reg.runtime_id==runtime::RuntimeId::ChupathingyCe && run.started.elapsed()>Duration::from_secs(180) && lock(&session.view)?.game_build_id.is_none() {
            return Err("Chupathingy did not report gameplay ticks within three minutes. Review its native log; the compiled source and prior builds remain intact".into());
        }
        let tail=String::from_utf8_lossy(&lock(&run.host.tail)?).to_string();
        {
            if let Some(fault)=fatal_native_line(&tail){return Err(format!("Native playtest reported: {fault}"));}
            let mut view=lock(&session.view)?;
            if !departed && run.stage.combat_test {
                local_map_loaded |= tail.lines().any(|line|line.split_once(&map_marker).is_some_and(|(_,rest)|
                    rest.split_once(" tags, ").is_some_and(|(count,parts)|count.parse::<u32>().is_ok_and(|n|n>0) && parts.ends_with(" bytes of runtime tags)"))));
                if local_map_loaded {
                    if view.game_sha256.is_some(){observe_reload(&mut observed_reload,&tail);}
                    if run.stage.check_pickups && view.game_sha256.is_some(){
                        observe_pickups(&mut view.pickup_types,&tail);
                    }
                    observe_combat(&mut combat,&tail,observed_reload.as_ref().map(|r|r.at_tick));
                    if let Some(guest)=run.guest.as_ref().filter(|_|guest_map_loaded) {
                        let samples=String::from_utf8_lossy(&lock(&guest.tail)?).to_string();
                        observe_bodies(&mut combat,&samples,true);
                        if run.stage.check_pickups && view.game_sha256.is_some(){
                            observe_player_pickups(&mut view.pickup_types,&samples,true);
                        }
                    }
                    if view.game_sha256.is_some() {
                        view.checkpoint_reload.clone_from(&observed_reload);
                        view.combat_groups.clone_from(&combat);
                    }
                }
            }
            // Preserve the last bounded file tail between its two-second reads.
            if !view.console_tail.contains("--- Private "){view.console_tail=tail.clone();}
            if reg.runtime_id==runtime::RuntimeId::ChupathingyCe && tail.lines().any(|line|line.contains("network test: tick ") && line.contains(" player ")) {
                view.game_build_id=Some(run.stage.build.id.clone()); view.game_sha256=run.stage.build.sha256.clone();
                if view.pending_job_id.is_none() { view.phase="running".into(); view.detail="Native engine gameplay ticks observed for this staged revision. Human traversal and multiplayer acceptance remain separate.".into(); }
            }
        }
        let pending={let mut pending=lock(&session.pending)?;if pending.as_ref().is_some_and(|p|!p.job_id.is_empty()&&!app.state::<AppState>().jobs.lock().is_ok_and(|jobs|jobs.contains_key(&p.job_id))) { pending.take() } else { None }};
        if let Some(pending)=pending {
            let state=app.state::<AppState>();
            let replacement=(||{
                check_document_owner(&state,&lock(&session.view)?.project_id,&owner)?;
                let project=lock(&state.library)?.get(&lock(&session.view)?.project_id).map_err(error)?;
                if project.fingerprint().map_err(error)?!=pending.fingerprint { return Err("Source changed during compilation. The running revision was kept; save and rebuild the latest source".into()); }
                let current=registration(&state)?;
                if current.id!=reg.id || current.executable!=reg.executable || current.root!=reg.root || current.data_root!=reg.data_root { return Err("Runtime profile changed while building; the original playtest was kept".into()); }
                let build=checked_build(&state,&project,Some(&pending.job_id))?;
                let candidate=stage(&state,&reg,build,false)?;
                let command=play_command(&state,&reg,&candidate)?; // Validate everything before closing the old child.
                if session.stopping.load(Ordering::Relaxed) { return Err("Playtest stopped before restart".into()); }
                run.host.close();run.host.drain_console();
                match launch_command((command,None),candidate) {
                    Ok(next)=>{run=next;publish(&session,&run)?;}
                    Err(problem)=>{
                        // The previous isolated map still exists. Restart only its owned process.
                        if let Ok(host)=launch_client(play_command(&state,&reg,&run.stage)?) {
                            run.host=host;run.started=Instant::now();publish(&session,&run)?;
                        }
                        return Err(format!("New playtest could not start: {problem}. The previous-good native build remains available"));
                    }
                }
                Ok::<_,String>(())
            })();
            let mut view=lock(&session.view)?;view.pending_job_id=None;
            match replacement { Ok(())=>view.error=None, Err(problem)=>{view.error=Some(problem);view.phase=if view.game_build_id.is_some(){"running"}else{"loading"}.into();view.detail="Live Rebuild did not adopt an output. Source and previous-good native builds were retained; check the private playtest status before continuing.".into();} }
        }
        std::thread::sleep(Duration::from_millis(200));
    }})();
    if let Some(guest)=&mut run.guest { guest.close(); }
    let clean_exit = run.host.close();
    let mut complete=run.host.drain_console();
    let mut output=diagnostic_tail(&run.stage.root,reg.runtime_id,&lock(&run.host.tail)?);
    if let Some(guest)=&mut run.guest {
        complete &= guest.drain_console();
        output.push_str("\n--- Private second player ---\n");
        output.push_str(&diagnostic_tail(&run.stage.root.join("guest"),reg.runtime_id,&lock(&guest.tail)?));
    }
    if !complete{output.push_str("\n--- Console readers did not finish within 500 ms; this diagnostic tail may be incomplete. ---\n");}
    if clean_exit && result.is_ok() && fatal_native_line(&output).is_none() &&
        reg.runtime_id == runtime::RuntimeId::OpenCe && run.stage.local_variant.is_none() && run.stage.build.target != "mcc-cea"
    {
        let retained = (|| {
            if let Some(profile) = PlaytestProfile::read(&run.stage.root.join("profile/saves"))? {
                lock(&app.state::<AppState>().library)?
                    .set_setting(&playtest_profile_key(&reg), &profile).map_err(error)?;
            }
            Ok::<_, String>(())
        })();
        if let Err(problem) = retained {
            output.push_str(&format!("\n--- Could not retain the private playtest profile: {problem} ---\n"));
        }
    }
    let mut view=lock(&session.view)?;
    if let Some(mode)=run.stage.tracing {
        if let Some(status)=mode.status(&output) {view.tracing_status=Some(status);}
        else if view.tracing_status.as_deref().is_some_and(|s|s.starts_with("Tracing requested")) {
            view.tracing_status=Some("No traced frame confirmed before exit.".into());
        }
    }
    view.console_tail=output;
    result
}

#[tauri::command]
pub(crate) async fn runtime_rebuild_start(app: tauri::AppHandle, window: tauri::WebviewWindow, project_id: String, confirmed_restart: bool, runtime_id:Option<runtime::RuntimeId>, expected_registration:Option<runtime::RuntimeRegistration>, expected_executable_sha256:Option<String>, vehicle_build_id: Option<String>, vr_build_id:Option<String>, desktop_build_id:Option<String>, replace_session_id:Option<String>, combat_test:Option<bool>, vr_manual_reload:Option<bool>, vr_two_hands:Option<bool>, vr_world_grip:Option<bool>, world_tracing:Option<WorldTracing>, game_type_id:Option<String>, stock_mode:Option<String>, local_pair:Option<bool>, check_pickups:Option<bool>, crossing_start:Option<CrossingStart>) -> Reply<View> {
    let owner=window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move||{
        if !confirmed_restart { return Err("Confirm the window-owned private playtest before starting".into()); }
        let state=app.state::<AppState>();check_document_owner(&state,&project_id,&owner)?;
        let runtime_id=runtime_id.unwrap_or(runtime::RuntimeId::ChupathingyCe);
        let reg=match runtime_id{runtime::RuntimeId::ChupathingyCe=>registration(&state)?,runtime::RuntimeId::OpenCe=>forerunner_registration(&state,expected_registration.as_ref(),expected_executable_sha256.as_deref())?,_=>return Err("No owned playtest adapter is admitted for this runtime".into())};
        let project=lock(&state.library)?.get(&project_id).map_err(error)?;
        let mission_extraction=project.studio.as_ref().is_some_and(|studio|studio.missions.iter().any(|beat|beat.trigger=="forerunnerExtractionSettled"));
        if mission_extraction&&runtime_id!=runtime::RuntimeId::OpenCe{return Err("This saved mission requires Forerunner native settled extraction; another engine cannot complete its objective".into());}
        let controls = VrPlaytestControls {
            manual_reload: vr_manual_reload.unwrap_or(false),
            two_hands: vr_two_hands.unwrap_or(false),
            world_grip: vr_world_grip.unwrap_or(false),
        };
        if controls.enabled() && vr_build_id.is_none() {
            return Err("Tracked test controls are only available during a Forerunner VR playtest".into());
        }
        if desktop_build_id.is_some() && (runtime_id != runtime::RuntimeId::OpenCe || vehicle_build_id.is_some() || vr_build_id.is_some()) {
            return Err("Choose a single Forerunner solo playtest type".into());
        }
        if vr_build_id.is_some() {
            if runtime_id!=runtime::RuntimeId::OpenCe || vehicle_build_id.is_some() {
                return Err("Forerunner VR requires a private CE solo playtest".into());
            }
            require_forerunner_vr(&reg,expected_executable_sha256.as_deref().unwrap_or_default(),&controls)?;
        }
        let local_variant = if desktop_build_id.is_some() { workshop_variant(&project)? } else { None };
        let vehicle_test = vehicle_build_id.is_some();
        if world_tracing.is_some() && (runtime_id!=runtime::RuntimeId::OpenCe || vr_build_id.is_some() || vehicle_test) {
            return Err("Tracing is only available in desktop Forerunner map playtests.".into());
        }
        let check_pickups = check_pickups.unwrap_or(false);
        let mut vehicle_types = Vec::new();
        let mut pickup_rules = Vec::new();
        let (build, compiled_extraction, required_native_features, encounter_names) = if let Some(id) = vehicle_build_id {
            let sha = expected_executable_sha256.as_deref().ok_or("Inspect Forerunner before starting the vehicle playtest")?;
            if runtime_id != runtime::RuntimeId::OpenCe || mission_extraction
                || runtime::forerunner_registration_machine(&reg, sha).map_err(error)? != Some(0x8664) {
                return Err("The MCC vehicle playtest needs a reviewed Windows x64 Forerunner profile".into());
            }
            let capability = runtime_connections::query_companion_capabilities(&reg.executable, sha)?;
            if !capability.map_targets.iter().any(|target| target.cache_version == 13) {
                return Err("This Forerunner build does not advertise MCC13 map support".into());
            }
            (checked_vehicle_build(&state, &project, &id)?, false, vec![],vec![])
        } else if runtime_id == runtime::RuntimeId::OpenCe {
            checked_build_for(&state, &project, vr_build_id.as_deref().or(desktop_build_id.as_deref()), u16::from(local_variant.is_some()), desktop_build_id.is_some(), check_pickups.then_some((&mut vehicle_types, &mut pickup_rules)))?
        } else {
            (checked_build(&state, &project, None)?, false, vec![],vec![])
        };
        let mcc_desktop = desktop_build_id.is_some() && build.target == "mcc-cea";
        let stock=stock_match_mode(stock_mode.as_deref(),game_type_id.is_some(),crossing_start.is_some())?;
        if stock.is_some() && (runtime_id!=runtime::RuntimeId::OpenCe || !ce_playtest_target(&build.target) || local_variant.is_none()) {
            return Err("Choose a Forerunner desktop Custom Edition multiplayer build for built-in rules.".into());
        }
        let local_variant=stock.or(local_variant);
        if game_type_id.is_some() && (local_variant.is_none() || mcc_desktop) {
            return Err("Custom matches require a desktop CE multiplayer build.".into());
        }
        let rules = private_rules::for_runtime(&project, game_type_id.as_deref(), &reg)?;
        let local_pair = local_pair.unwrap_or(false);
        if let Some(choice) = &crossing_start {
            if desktop_build_id.is_none() || build.target != "gbx-custom" || local_variant != Some("slayer")
                || rules.is_some() || local_pair || check_pickups || combat_test == Some(true)
                || project.quick_forge.is_some() || !core::megaworld_build::selected(&project)
                || baboon_native::has_accepted_source(&state, &project_id)? {
                return Err("Choose a merged CE build, Map default and one player to test a crossing.".into());
            }
            choice.route_index(project.bsp_assembly.as_ref().ok_or("Apply the connection before testing it.")?)?;
            if !core::megaworld_build::has_connected_receipt(&state.root.join("jobs").join(&build.id), &build).map_err(error)? {
                return Err("Build this connected world before testing a crossing.".into());
            }
        }
        let mut pickup_types = if check_pickups {
            let checked_copy = build.target == "ce-direct" && direct_spawn_check(&project)
                && (!vehicle_types.is_empty() || !pickup_rules.is_empty());
            if local_pair || desktop_build_id.is_none() || local_variant.is_none()
                || (build.target != "gbx-custom" && !checked_copy) {
                return Err("Check pickups and vehicles in a local CE multiplayer match with one player.".into());
            }
            let types = imported_pickup_types(&project);
            if types.is_empty() && vehicle_types.is_empty() && pickup_rules.is_empty() {
                return Err("Edit a pickup, import an item or change a vehicle’s game modes before checking spawns.".into());
            }
            types
        } else { Vec::new() };
        let ce_campaign = desktop_build_id.is_some() && runtime_id==runtime::RuntimeId::OpenCe
            && build.target=="gbx-custom" && local_variant.is_none() && !compiled_extraction && !mission_extraction
            && game_type_id.is_none() && editable_campaign(&project);
        let ce_test = ce_campaign && (local_pair || combat_test == Some(true));
        let ce_multiplayer = local_variant.is_some() && ce_playtest_target(&build.target)
            && !compiled_extraction && !mission_extraction && combat_test != Some(true);
        if local_pair && ((!ce_campaign && !ce_multiplayer) || world_tracing.is_some()) {
            return Err("Use an editable CE campaign or CE multiplayer map with the default renderer.".into());
        }
        let combat_test = combat_test.unwrap_or(false);
        let combat_groups = if combat_test {
            if !(mcc_desktop || ce_campaign) || local_variant.is_some() || compiled_extraction || encounter_names.is_empty()
                || !project.quick_forge.as_ref().is_some_and(|doc|doc.game_mode=="campaign" &&
                    doc.native.is_none() && !doc.campaign_encounters.is_empty()) {
                return Err("AI combat tests require a CE or MCC campaign with authored AI spawners.".into());
            }
            encounter_names.into_iter().map(|name|CombatGroup{name,first_active_tick:None,last_active_tick:None,first_actor:None,actor_start:None,host_sample:None,guest_sample:None,first_actor_death_tick:None}).collect()
        } else {Vec::new()};
        let local_variant = if mcc_desktop {
            let sha = expected_executable_sha256.as_deref().ok_or("Review Forerunner before starting this map.")?;
            let capabilities = runtime_connections::query_companion_capabilities(&reg.executable, sha)?;
            if capabilities.profile_machine().map_err(error)? != 0x8664 ||
                !capabilities.map_targets.iter().any(|target| target.cache_version == 13) {
                return Err("Connect a reviewed Windows 64-bit Forerunner build with MCC map support.".into());
            }
            Some(local_variant.unwrap_or("coop"))
        } else if ce_test { Some("coop") } else { local_variant };
        if !required_native_features.is_empty(){
            let sha=expected_executable_sha256.as_deref().ok_or("Inspect the required Forerunner build before starting")?;
            runtime_connections::query_companion_capabilities(&reg.executable,sha)?.require_native_features(&required_native_features).map_err(error)?;
        }
        if mission_extraction&&!compiled_extraction{return Err("The saved mission requires native settled Extraction, but this compiled revision has no admitted callback and hub layout. Rebuild the reviewed mission first".into());}
        // Reserve the existing owned playtest slot before staging; retain the single Chupathingy loopback-host restriction.
        let mut workbench=lock(&state.runtime_workbench)?;
        let previous=if let Some(id)=replace_session_id {
            if desktop_build_id.is_none() || local_variant.is_none() {
                return Err("Stop the current match before switching to a different playtest type.".into());
            }
            let prior=owned_session(&workbench,&owner,&id)?;
            {
                let old=lock(&prior.view)?;
                if !old.local_match || old.project_id!=project_id || old.phase!="running"
                    || old.game_build_id.as_ref()!=Some(&old.compiled_build_id)
                    || old.engine_sha256.get(&format!("engine/{}",reg.executable.file_name().unwrap_or_default().to_string_lossy())).map(String::as_str)!=expected_executable_sha256.as_deref()
                    || prior.stopping.load(Ordering::Acquire) {
                    return Err("The active map or Forerunner build changed. Check the current playtest before restarting.".into());
                }
            }
            Some(prior)
        }else{None};
        if workbench.rebuilds.values().any(|s|!previous.as_ref().is_some_and(|old|Arc::ptr_eq(old,s)) && s.view.lock().is_ok_and(|v|!matches!(v.phase.as_str(),"stopped"|"failed"))) { return Err("Stop the existing Live Rebuild playtest before starting another; other windows keep their own work".into()); }
        if combat_test {pickup_types=fight_supplies(&project);}
        let report_items=check_pickups || !pickup_types.is_empty();
        let view=View{crossing:None,pickup_types,pickup_rules,vehicle_types,local_pair,campaign_pair:local_pair && ce_campaign,guest_process_id:None,game_type_id:game_type_id.clone(),stock_mode,game_type_name:rules.as_ref().map(|r|r.name.clone()),game_type_sha256:rules.as_ref().map(PrivateRules::hash),tracing_status:world_tracing.map(|_|"Tracing requested · waiting for a rendered frame".into()),local_match:desktop_build_id.is_some() && local_variant.is_some(),checkpoint_reload:None,combat_groups,id:uuid::Uuid::new_v4().to_string(),runtime_id,staged_map:String::new(),startup_map:None,vehicle_test,required_native_features,engine_sha256:Default::default(),project_id,phase:"preparing".into(),source_fingerprint:project.fingerprint().map_err(error)?,compiled_build_id:build.id.clone(),compiled_sha256:build.sha256.clone().ok_or("Missing build hash")?,game_build_id:None,game_sha256:None,process_id:None,pending_job_id:None,detail:"Preparing an isolated native playtest".into(),error:None,console_tail:String::new(),ce_resource_sha256:Default::default()};
        let session=Arc::new(Session{view:Mutex::new(view),pending:Mutex::new(None),stopping:AtomicBool::new(false)});
        if previous.is_none(){workbench.rebuilds.insert(owner.clone(),session.clone());}
        drop(workbench);
        let levels = if runtime_id == runtime::RuntimeId::OpenCe && editable_campaign(&project) && build.target == "gbx-custom" {
            runtime_workbench::campaign_links(&project)
        } else { Vec::new() };
        let result=(||{let mut staged=if !levels.is_empty() || local_pair || ce_test || mcc_desktop || world_tracing.is_some() || crossing_start.is_some() {
                stage_forerunner(&state,&reg,build,vr_build_id.is_some(),mcc_desktop || ce_test,world_tracing,local_pair,crossing_start.as_ref().map(|choice| (choice, &project)),&levels)?
            } else { stage(&state,&reg,build,vr_build_id.is_some())? };staged.forerunner_extraction=compiled_extraction;
            staged.local_variant=local_variant;
            staged.check_pickups=report_items;
            if let Some(rules) = rules { rules.stage(&mut staged)?; }
            staged.combat_test=combat_test;
            staged.fast_samples=combat_test && project.quick_forge.as_ref().is_some_and(|doc|
                doc.campaign_encounters.iter().map(|e|usize::from(e.count)).sum::<usize>()<=8);
            staged.vr_controls=controls;
            if vehicle_test { seal_vehicle_mode(&mut staged, &project)?; }
            if runtime_id == runtime::RuntimeId::OpenCe && !vehicle_test && local_variant.is_none() {
                let profile = lock(&state.library)?.setting::<Option<PlaytestProfile>>(&playtest_profile_key(&reg)).map_err(error)?;
                if let Some(profile) = PlaytestProfile::for_launch(profile, &state.root, &reg.id)? {
                    profile.restore(&staged.root.join("profile/saves"))?;
                }
            }
            if app.get_webview_window(&owner).is_none()||session.stopping.load(Ordering::Relaxed){return Err("The requesting window closed".into());}
            let verify_saved = || -> Reply<()> {
                check_document_owner(&state,&project.id,&owner)?;
                let current = lock(&state.library)?.get(&project.id).map_err(error)?;
                if current.fingerprint().map_err(error)? != lock(&session.view)?.source_fingerprint ||
                    private_rules::selected(&current, game_type_id.as_deref())? != staged.rules {
                    return Err("The map or game type changed. Save and play the latest edits.".into());
                }
                Ok(())
            };
            verify_saved()?;
            if runtime_id==runtime::RuntimeId::OpenCe{forerunner_registration(&state,expected_registration.as_ref(),expected_executable_sha256.as_deref())?;}
            if let Some(old)=previous {
                // The old session stays visible and stoppable until all candidate checks pass.
                prepare_clients(&state,&reg,&staged,local_pair)?;
                let verify_source=||->Reply<()>{
                    if app.get_webview_window(&owner).is_none(){return Err("The editing window closed.".into());}
                    verify_saved()
                };
                verify_source()?;
                {
                    let mut view=lock(&old.view)?;
                    if view.phase!="running" || old.stopping.swap(true,Ordering::AcqRel){
                        return Err("The previous match already stopped. Choose Play to start again.".into());
                    }
                    view.phase="restarting".into();
                    view.detail="Map checked. Closing the previous match…".into();
                }
                let deadline=Instant::now()+Duration::from_secs(12);
                while !matches!(lock(&old.view)?.phase.as_str(),"stopped"|"failed"){
                    if Instant::now()>=deadline{return Err("The previous match is still closing. Wait for it to stop before playing again.".into());}
                    std::thread::sleep(Duration::from_millis(50));
                }
                verify_source()?;
                {
                    let mut workbench=lock(&state.runtime_workbench)?;
                    if !workbench.rebuilds.get(&owner).is_some_and(|s|Arc::ptr_eq(s,&old))
                        || workbench.rebuilds.values().any(|s|!s.view.lock().is_ok_and(|v|matches!(v.phase.as_str(),"stopped"|"failed"))){
                        return Err("A different playtest started. Stop it before playing this revision.".into());
                    }
                    workbench.rebuilds.insert(owner.clone(),session.clone());
                }
                if session.stopping.load(Ordering::Acquire){return Err("Restart cancelled.".into());}
                forerunner_registration(&state,expected_registration.as_ref(),expected_executable_sha256.as_deref())?;
            }
            let run=launch_command(prepare_clients(&state,&reg,&staged,local_pair)?,staged)?;
            publish(&session,&run)?;
            Ok::<_,String>(run)
        })();
        match result {
            Ok(run)=>{let answer=lock(&session.view)?.clone();std::thread::spawn(move||{let result=drive(app,owner,reg,session.clone(),run);finish_session(&session,result);});Ok(answer)}
            Err(problem)=>{let mut view=lock(&session.view)?;view.phase="failed".into();view.error=Some(problem.clone());Err(problem)}
        }
    }).await.map_err(error)?
}
/// One native build entrypoint for both owned client and dedicated playtests.
/// Callers reserve their own pending slot before entering; source ownership and
/// the selected edition are always checked here, never supplied by a peer.
pub(crate) fn begin_saved_build(app: &tauri::AppHandle, owner: &str, project_id: &str) -> Reply<Pending> {
    let state=app.state::<AppState>();
    check_document_owner(&state,project_id,owner)?;
    let project=lock(&state.library)?.get(project_id).map_err(error)?;
    let selected=project.active_build_target.as_ref().and_then(|id|project.build_targets.iter().find(|t|&t.id==id));
    if !selected.is_some_and(|target|target.runtime_id==runtime::RuntimeId::ChupathingyCe&&target.builder=="invader-ce") {
        return Err("Select the Chupathingy native CE build target in Project setup before Live Rebuild".into());
    }
    let fingerprint=project.fingerprint().map_err(error)?;
    let job_id=if project.quick_forge.is_some(){quickforge_build(app.clone(),project_id.into())}else{begin_build(app.clone(),project_id.into())}?;
    Ok(Pending{job_id,fingerprint})
}
#[tauri::command]
pub(crate) async fn runtime_rebuild_begin(app: tauri::AppHandle, window: tauri::WebviewWindow, session_id: String) -> Reply<View> {
    let owner=window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<AppState>();let session=owned(&state,&owner,&session_id)?;
        if lock(&session.view)?.runtime_id!=runtime::RuntimeId::ChupathingyCe{return Err("Forerunner has no admitted Live Rebuild restart interface. Stop this owned test, rebuild saved source and start a fresh private test; game revision remains unconfirmed".into());}
        let project_id=lock(&session.view)?.project_id.clone();
        let mut pending=lock(&session.pending)?;
        if pending.is_some()||session.stopping.load(Ordering::Relaxed)||matches!(lock(&session.view)?.phase.as_str(),"failed"|"stopped") {
            return Err("The playtest is stopped or already rebuilding".into());
        }
        let next=begin_saved_build(&app,&owner,&project_id)?;
        let mut view=lock(&session.view)?;
        view.source_fingerprint=next.fingerprint.clone();view.pending_job_id=Some(next.job_id.clone());
        *pending=Some(next);view.phase="rebuilding".into();view.error=None;
        view.detail="Compiling saved source while the previous-good playtest remains active. Only validated matching output will restart it.".into();
        Ok(view.clone())
    }).await.map_err(error)?
}
#[tauri::command]
pub(crate) fn runtime_rebuild_status(state: State<AppState>, window: tauri::WebviewWindow) -> Reply<Option<View>> {
    let session=lock(&state.runtime_workbench)?.rebuilds.get(window.label()).cloned();
    session.map(|session|{let mut view=lock(&session.view)?.clone();
        // Saved source can advance independently from the compiled and game revisions.
        view.source_fingerprint=lock(&state.library)?.get(&view.project_id).map_err(error)?.fingerprint().map_err(error)?;
        Ok(view)
    }).transpose()
}
#[tauri::command]
pub(crate) fn runtime_rebuild_stop(state: State<AppState>, window: tauri::WebviewWindow, session_id: String) -> Reply<()> {
    owned(&state,window.label(),&session_id)?.stop();Ok(())
}

#[cfg(test)]
#[path = "../../crates/spark-core/tests/common/mod.rs"]
mod campaign_fixture;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stock_match_auto_copy_never_substitutes_for_edited_source() {
        // Exercise routing only. No cache is validated or launched here.
        let (temp,_state,mut project,_build)=super::super::readiness_tests::fixture();
        let path=temp.path().join("routing.map");
        fs::write(&path,super::super::readiness_fixture::fixture(609)).unwrap();
        let mut info=maps::inspect_map(&path,None).unwrap();
        project.source=Some(project::Source{
            original_path:path.clone(),preserved_path:path,sha256:info.sha256.clone(),
            cache_version:609,engine:"Halo Custom Edition".into(),scenario_path:info.scenario_path.clone(),
            archive:None,resource_directory:None,resource_sha256:Default::default(),audio_resources:None,
        });
        project.scene=info.objects.clone();
        let eligible=core::build::can_play_unchanged_ce;
        assert!(!eligible(&project,&info));
        info.header.build="synthetic routing test".into();
        assert!(eligible(&project,&info));
        project.tag_edits.push(project::TagEdit{tag_id:0xe0000001,field_key:"bounding-radius".into(),value:0.75.into()});
        assert!(!eligible(&project,&info));
        assert!(core::build::ce_direct_play_candidate(&project,&info));
        project.ce_world_translation=Some([1.,0.,0.]);
        assert!(!core::build::ce_direct_play_candidate(&project,&info));
        project.ce_world_translation=None;
        project.tag_edits.clear();
        let start=project.scene.iter_mut().find(|row|row.kind=="Player spawn").unwrap();
        start.position[0]+=0.25;
        assert!(!eligible(&project,&info));
        assert!(core::build::ce_direct_play_candidate(&project,&info));
        project.scene=info.objects.clone();

        let key="vehicle-spawn-flags-0";
        assert!(!direct_vehicle_check(&project));
        let scenario_id=info.tags[0].id;
        project.tag_edits.push(project::TagEdit{tag_id:scenario_id,field_key:key.into(),value:257.into()});
        assert!(direct_vehicle_check(&project));
        assert!(verify_direct_vehicle_modes(&project,&info).is_err());
        info.tags[0].fields.push(maps::TagField {
            key:key.into(),label:"Vehicle".into(),kind:"u16".into(),offset:0,
            value:257.into(),min:0.,max:65535.,unit:String::new(),target_class:None,
        });
        assert!(verify_direct_vehicle_modes(&project,&info).is_ok());
        project.tag_edits[0].value=256.into();
        assert!(verify_direct_vehicle_modes(&project,&info).is_err());
        info.tags[0].fields.pop();
        project.tag_edits.clear();
        info.tags[0].external=true;
        assert!(!eligible(&project,&info));
        info.tags[0].external=false;
        info.header.scenario_type=0;
        assert!(!eligible(&project,&info));
        info.header.scenario_type=1;
        project.ce_world_translation=Some([1.,0.,0.]);
        assert!(!eligible(&project,&info));
        project.ce_world_translation=None;
        project.source.as_mut().unwrap().sha256.clear();
        assert!(!eligible(&project,&info));
    }

    #[test]
    fn stock_match_reuses_only_the_current_intact_ce_copy() {
        // Parser and receipt fixture only. No simulated runtime acceptance.
        let (_temp,state,mut project,mut build)=super::super::readiness_tests::fixture();
        let source=state.root.join("fixture.map");
        let bytes=super::super::readiness_fixture::fixture(609);
        fs::write(&source,&bytes).unwrap();
        let output=build.output.clone().unwrap();
        fs::write(&output,&bytes).unwrap();
        let info=maps::inspect_map(&source,None).unwrap();
        project.source=Some(project::Source{
            original_path:source.clone(),preserved_path:source.clone(),sha256:info.sha256.clone(),
            cache_version:609,engine:"Halo Custom Edition".into(),scenario_path:info.scenario_path,
            archive:None,resource_directory:None,resource_sha256:Default::default(),audio_resources:None,
        });
        build.sha256=Some(info.sha256);
        build.target="ce-existing".into();
        build.project_fingerprint=project.fingerprint().unwrap();
        let receipt=state.root.join("jobs").join(&build.id).join("receipt.json");
        fs::write(&receipt,serde_json::to_vec(&build).unwrap()).unwrap();
        project.builds=vec![build.clone()];
        assert_eq!(current_ce_copy(&state,&project).unwrap(),Some(build.id.clone()));
        project.builds[0].project_fingerprint.clear();
        assert!(current_ce_copy(&state,&project).unwrap().is_none());
        project.builds[0]=build.clone();
        fs::write(&output,b"changed output").unwrap();
        assert!(current_ce_copy(&state,&project).is_err());
        fs::write(&output,&bytes).unwrap();
        fs::write(&source,b"changed source").unwrap();
        assert!(current_ce_copy(&state,&project).is_err());
        assert_eq!(fs::read(&output).unwrap(),bytes);
        assert!(ce_playtest_target("ce-spatial"));
        assert!(ce_playtest_target("ce-direct"));
        assert!(!ce_playtest_target("mcc-direct"));
        assert!(!ce_playtest_target("mcc-existing"));
    }

    #[test]
    fn stock_match_selectors_are_exclusive_and_bounded() {
        let mut receipt=private_pair::PairReceipt::default();
        assert!(!receipt.selected_stock("network test: game 1, slayer","race"));
        assert!(receipt.selected_stock("network test: game 1, race\r\n","race"));
        assert!(receipt.selected_stock("network test: tick 42","race"));
        assert!(!receipt.selected_stock("network test: game 1, race\nnetwork test: game 1, king","race"));
        assert_eq!(stock_match_mode(None,true,false).unwrap(),None);
        for mode in ["slayer","team_slayer","ctf","king","oddball","race"] {
            assert_eq!(stock_match_mode(Some(mode),false,false).unwrap(),Some(mode));
            assert!(stock_match_mode(Some(mode),true,false).is_err());
            assert!(stock_match_mode(Some(mode),false,true).is_err());
        }
        for bad in ["", "coop", "file:custom", "race:slayer"] {
            assert!(stock_match_mode(Some(bad),false,false).is_err());
        }
    }

    #[test]
    fn campaign_link_pins_only_direct_missions_under_the_shared_budget() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("maps_ce/fixture.map");
        fs::create_dir(source.parent().unwrap()).unwrap();
        let mut data = super::campaign_fixture::fixture(609);
        data[0x60..0x62].fill(0);
        fs::write(&source, &data).unwrap();
        let levels = vec!["start".into(), "fixture".into(), "missing".into()];
        let root = dir.path().join("play");
        let mut pins = std::collections::BTreeMap::new();
        let mut used = COPY_LIMIT - 1;
        assert!(stage_campaign_links(&root, dir.path(), "start", &levels, &mut used, &mut pins).is_err());
        assert!(!root.exists() && pins.is_empty());
        used = 42;
        let missing = stage_campaign_links(&root, dir.path(), "start", &levels, &mut used, &mut pins).unwrap();
        assert_eq!(missing, vec!["missing"]);
        assert_eq!(used, 42 + data.len() as u64);
        assert_eq!(pins.len(), 1);
        let relative = "data/maps_ce/fixture.map";
        assert_eq!(pins[relative], maps::hash_file(&source).unwrap());
        assert_eq!(fs::read(root.join(relative)).unwrap(), data);
        assert_eq!(fs::read(source).unwrap(), data);
    }

    #[test]
    fn campaign_link_requires_two_visible_samples_from_the_same_stream() {
        let row = "STATS fps=59.9 mode=campaign map=second@ce gpu=\"Test device\" res=640x480\r\n";
        assert!(campaign_rendered(&row.repeat(2), "second"));
        assert!(!campaign_rendered(&row.repeat(2), "first"));
        assert!(!campaign_rendered(&format!("{row}\n--- Private profile/logs/debug.txt ---\n{row}"), "second"));
        assert!(!campaign_rendered(&format!("{row}{}",row.trim_end()), "second"));
        for bad in [row.replace("campaign","menus"), row.replace("59.9","0"),
            row.replace("59.9","inf"), row.replace("640x480","0x480"), row.replace("second","second2")] {
            assert!(!campaign_rendered(&format!("{row}{bad}{row}"), "second"));
        }
    }

    #[test]
    fn campaign_link_departure_survives_split_and_evicted_messages() {
        let watch = Arc::new(CampaignWatch { start:"first".into(), departed:AtomicBool::new(false), loaded:Default::default() });
        watch.observe("Custom Edition map first@ce: 42 tags, 1 model parts (ok)");
        assert!(!watch.departed.load(Ordering::Relaxed));
        let bytes = format!("{}the scripts end first@ce, with second@ce next\n{}", " ".repeat(4088), " ".repeat(40000));
        let tail = Arc::new(Mutex::new(Vec::new()));
        capture(std::io::Cursor::new(bytes.into_bytes()),tail.clone(),false,Some(watch.clone()),None).join().unwrap();
        assert!(watch.departed.load(Ordering::Relaxed));
        assert_eq!(tail.lock().unwrap().len(),32768);
        watch.departed.store(false, Ordering::Relaxed);
        assert!(watch.loaded.get().is_none());
        watch.observe("Custom Edition map second@ce: 42 tags, 1 model parts (ok)");
        assert_eq!(watch.loaded.get().unwrap(),"second");
        assert!(watch.departed.load(Ordering::Relaxed));
    }
    #[test]
    fn tracing_requires_a_live_frame_and_uses_only_the_selected_child() {
        let mut command=Command::new("forerunner.exe");
        WorldTracing::Path.apply(&mut command);
        let env:std::collections::HashMap<_,_>=command.get_envs().map(|(k,v)|(k.to_string_lossy().into_owned(),v.map(|v|v.to_string_lossy().into_owned()))).collect();
        assert_eq!(env["HALO_RENDERER"].as_deref(),Some("vulkan"));
        assert_eq!(env["HALO_WORLD_TRACING"].as_deref(),Some("path"));
        assert!(env["HALO_PATHTRACE_PROVIDER"].is_none());
        assert!(WorldTracing::Ray.status("Path tracing scene capture: beavercreek@ce BSP 0").is_none());
        let log="OpenRemix preview: the Vulkan renderer imported the shared frame (path tracing)\nOpenRemix preview: live BSP composited before the HUD";
        assert_eq!(WorldTracing::Path.status(log).as_deref(),Some("World rendered with path tracing"));
        assert!(WorldTracing::Ray.status(log).unwrap().contains("unconfirmed"));
        assert!(WorldTracing::Path.status(&format!("{log}\nOpenRemix preview: keeping native rendering")).unwrap().contains("standard"));
    }

    #[test]
    fn reload_counts_only_distinct_native_rewinds(){
        let mut last=None;
        observe_reload(&mut last,"co-op: a third revert in a minute: the players respawn at the checkpoint instead\nco-op: reverted 101 ticks, clock kept at 100");
        assert!(last.is_none());
        for tick in [219,219,390,219] {
            observe_reload(&mut last,&format!("time  co-op: reverted 154 ticks, clock kept at {tick}"));
        }
        let last=last.unwrap();
        assert_eq!((last.count,last.at_tick,last.rewound_ticks),(2,390,154));
    }
    #[test]
    fn combat_readback_needs_an_active_controller_in_the_compiled_encounter(){
        let mut groups=[CombatGroup{name:"gate".into(),first_active_tick:None,last_active_tick:None,first_actor:None,actor_start:None,host_sample:None,guest_sample:None,first_actor_death_tick:None}];
        for row in ["1 abcd1234 active 0 dormant 0 encounter 0","2 abcd1234 active 1 dormant 1 encounter 0",
            "3 abcd1234 active 1 dormant 0 encounter -1","4 abcd1234 active 1 dormant 0 encounter 1"] {
            observe_combat(&mut groups,&format!("network test: ai control {row}"),None);
        }
        assert_eq!(groups[0].first_active_tick,None);
        for tick in [30,45] {
            observe_combat(&mut groups,&format!("prefix network test: ai control {tick} abcd1234 active 1 dormant 0 action 7 encounter 0"),None);
        }
        assert_eq!(groups[0].first_active_tick,Some(30));
        for (id,dead) in [("abcd1235",1),("abcd1234",0)] {
            observe_combat(&mut groups,&format!("network test: actor 45 host {id} e2840110 0 0 0 0 0 {dead} ffffffff -1 0"),None);
        }
        assert_eq!(groups[0].first_actor_death_tick,None);
        observe_combat(&mut groups,"network test: actor 60 host abcd1234 e2840110 0 0 0 -0.1 0 1 ffffffff -1 0",None);
        assert_eq!(groups[0].first_actor_death_tick,Some(60));
        let host=groups[0].host_sample.as_ref().unwrap();
        assert!(host.dead && host.health==0.0);
        observe_bodies(&mut groups,"network test: actor 60 host abcd1234 e2840110 0 0 0 1 0 0 ffffffff -1 1",true);
        assert!(groups[0].guest_sample.is_none());
        for (tick,health) in [(57,"0.58"),(54,"1"),(60,"NaN")] {
            observe_bodies(&mut groups,&format!("network test: actor {tick} client abcd1234 e2840110 0 0 0 {health} 0 0 ffffffff -1 1"),true);
        }
        let guest=groups[0].guest_sample.as_ref().unwrap();
        assert_eq!((guest.tick,guest.health,guest.dead),(57,0.58,false));
        let old="network test: ai control 45 abcd1234 active 1 dormant 0 encounter 0";
        observe_combat(&mut groups,old,Some(75));
        assert!(groups[0].guest_sample.is_none() && groups[0].host_sample.is_none());
        assert_eq!(groups[0].first_actor_death_tick,None);
        let new="network test: ai control 90 abcd1235 active 1 dormant 0 encounter 0";
        observe_combat(&mut groups,&format!("{old}\n{new}"),Some(75));
        assert_eq!(groups[0].first_active_tick,Some(30));
        assert_eq!(groups[0].last_active_tick,Some(90));
        for tick in [60,90] {
            observe_bodies(&mut groups,&format!("network test: actor {tick} client abcd1235 e2840110 0 0 0 1 0 0 ffffffff -1 1"),true);
            observe_combat(&mut groups,old,Some(75));
            assert_eq!(groups[0].guest_sample.as_ref().map(|s|s.tick),(tick==90).then_some(90));
        }
    }
    fn session(id: &str, project: &str) -> Arc<Session> {
        Arc::new(Session { view:Mutex::new(View{crossing:None,pickup_types:vec![],pickup_rules:vec![],vehicle_types:vec![],local_pair:false,campaign_pair:false,guest_process_id:None,game_type_id:None,stock_mode:None,game_type_name:None,game_type_sha256:None,tracing_status:None,local_match:false,checkpoint_reload:None,combat_groups:vec![],id:id.into(),runtime_id:runtime::RuntimeId::ChupathingyCe,staged_map:String::new(),startup_map:None,vehicle_test:false,required_native_features:vec![],engine_sha256:Default::default(),project_id:project.into(),phase:"running".into(),source_fingerprint:"synthetic".into(),compiled_build_id:"old-good-build".into(),compiled_sha256:"old-good-sha".into(),game_build_id:Some("old-good-build".into()),game_sha256:Some("old-good-sha".into()),process_id:None,pending_job_id:None,detail:String::new(),error:None,console_tail:String::new(),ce_resource_sha256:Default::default()}),pending:Mutex::new(None),stopping:AtomicBool::new(false) })
    }
    #[test]
    fn stock_match_pickup_capture_survives_a_split_line_and_console_rollover() {
        let tail = Arc::new(Mutex::new(Vec::new()));
        let rows = Arc::new(Mutex::new(String::new()));
        let row = "network test: spawn 7 0 12,0,0,0 13 1.00 2.00 3.00 1 items/active camo\r\n";
        let text = format!("{}\n{row}{}\n{}network test: spawn 8\n{}", "x".repeat(4089),
            "y".repeat(65536), "z".repeat(1024), "network test: spawn 9");
        capture(std::io::Cursor::new(text.into_bytes()),tail.clone(),false,None,Some(rows.clone())).join().unwrap();
        assert_eq!(lock(&rows).unwrap().as_str(),row);
        assert!(!String::from_utf8_lossy(&lock(&tail).unwrap()).contains("spawn 7"));
    }

    #[test]
    fn stock_match_pickup_receipt_matches_every_native_setting() {
        let mut rows = [PickupRule{index:4, name:"Rocket".into(), flags:0x8001,
            position:[1.,2.,3.], modes:[2,4,0,0], seconds:17, collection:"items/rocket launcher".into(),confirmed:false}];
        let receipt = "network test: spawn 4 8001 2,4,0,0 17 1.00 2.00 3.00 1 ITEMS\\Rocket Launcher";
        for (key, wrong) in [("spawn 4","spawn 3"),("8001","8000"),("2,4","4,2"),("17","18"),
            ("1.00","1.01"),("2.00","NaN"),("Launcher","Launcher copy")] {
            observe_pickup_rules(&mut rows,&receipt.replace(key,wrong));
            assert!(!rows[0].confirmed);
        }
        observe_pickup_rules(&mut rows,receipt);
        assert!(rows[0].confirmed);
    }

    #[test]
    fn pickup_report_requires_an_actual_item_with_the_exact_imported_path() {
        let mut entries = [PickupType { name: "rifle".into(), native_path: "import/a rifle".into(), supply_position: None, guest_first_tick: None, first_tick: None }];
        observe_pickups(&mut entries, "network test: spawn 1 0 12,0,0,0 45 1 2 3 1 import/a rifle\nnetwork test: item 14 2 0 0 0 -1 0 import/a rifle copy\nnetwork test: item 16 2 NaN 0 0 -1 0 import/a rifle");
        assert_eq!(entries[0].first_tick, None);
        observe_pickups(&mut entries, "[host] network test: item 60 1 1.00 2.00 -3.25 -1 0 IMPORT\\a rifle\r\nnetwork test: item 90 1 2 3 4 0 1 import/a rifle");
        assert_eq!(entries[0].first_tick, Some(60));
    }

    #[test]
    fn fight_pickup_report_ignores_held_distant_and_ambiguous_items() {
        let supply=|x|PickupType{name:"Kit".into(),native_path:"items/health kit".into(),
            supply_position:Some([x,2.,3.]),guest_first_tick:None,first_tick:None};
        let mut rows=[supply(1.),supply(1.4),supply(9.)];
        for invalid in ["1 2 3 0", "1.2 2 3 -1", "1 2 4 -1","NaN 2 3 -1"] {
            observe_pickups(&mut rows,&format!("network test: item 15 1 {invalid} 0 items/health kit"));
            assert!(rows.iter().all(|p|p.first_tick.is_none()));
        }
        observe_pickups(&mut rows,"network test: item 30 1 1.01 2 3 -1 0 ITEMS/health kit");
        observe_pickups(&mut rows,"network test: item 45 1 1.2 2 3 -1 0 items/health kit");
        observe_pickups(&mut rows,"network test: item 60 2 9 2 3 -1 1 items/health kit");
        assert!(rows.iter().all(|p|p.guest_first_tick.is_none()));
        observe_player_pickups(&mut rows,"network test: item 34 5 9 2 3 -1 0 items/health kit",true);
        observe_player_pickups(&mut rows,"network test: item 74 5 9 2 3 -1 1 items/health kit",true);
        assert_eq!(rows.each_ref().map(|p|p.guest_first_tick),[None,None,Some(34)]);
        assert_eq!(rows.map(|p|p.first_tick),[Some(30),None,Some(60)]);
    }

    fn vehicle_sample(path: &str) -> VehicleType {
        VehicleType { native_path: path.into(), first_tick: None, count: None }
    }

    #[test]
    fn vehicles_report_first_complete_tick_including_zero_and_ignore_repeated_tails() {
        let mut types = [vehicle_sample("vehicles/ghost"), vehicle_sample("vehicles/rocket hog")];
        let log = "network test: item 30 4 1 2 3 -1 1 vehicles/ghost\n\
                   network test: items 30 2\n\
                   [host] network test: item 120 4 1 2 3 -1 1 VEHICLES\\Rocket Hog\r\n\
                   network test: item 120 7 -1 0 5 2 0 weapons/pistol\n\
                   network test: item 120 8 1 2 3 -1 0 vehicles/ghost copy\n\
                   network test: item 120 9 1 2 3 -1 1 vehicles/rocket hog\n\
                   network test: items 120 4\n\
                   network test: item 210 3 1 2 3 -1 0 vehicles/ghost\n\
                   network test: items 210 1\n";
        observe_vehicles(&mut types, log);
        observe_vehicles(&mut types, "network test: items 300 0\n");
        assert_eq!((types[0].first_tick, types[0].count), (Some(120), Some(0)));
        assert_eq!((types[1].first_tick, types[1].count), (Some(120), Some(2)));
    }

    #[test]
    fn vehicle_counts_require_unique_slots_one_tick_and_a_complete_terminator() {
        let mut types = [vehicle_sample("vehicles/ghost")];
        let row = "network test: item 90 1 1 2 3 -1 0 vehicles/ghost\n";
        for sample in [
            format!("{row}network test: items 90 1"),
            format!("{row}network test: items 91 1\n"),
            format!("{row}{row}network test: items 90 2\n"),
            format!("{row}\n--- Private profile/logs/debug.txt ---\nnetwork test: items 90 1\n"),
            format!("{row}network test: item 90 2 1 NaN 3 -1 0 vehicles/ghost\nnetwork test: items 90 2\n"),
            "network test: spawn 1 0 12,0,0,0 45 1 2 3 1 vehicles/ghost\nnetwork test: items 90 1\n".into(),
            row.into(),
            "network test: items 90 1\n".into(),
        ] {
            observe_vehicles(&mut types, &sample);
            assert_eq!((types[0].first_tick, types[0].count), (None, None), "{sample}");
        }
    }
    #[test]fn console_reader_retains_final_fatal_bytes_and_keeps_its_original_bound(){
        let tail=Arc::new(Mutex::new(Vec::new()));let mut bytes=vec![b'x';65536];bytes.extend_from_slice(b"\nEXCEPTION halt final native diagnostic\n");
        let reader=capture(std::io::Cursor::new(bytes),tail.clone(),false,None,None);reader.join().unwrap();let output=lock(&tail).unwrap();
        assert_eq!(output.len(),32768);assert!(String::from_utf8_lossy(&output).ends_with("EXCEPTION halt final native diagnostic\n"));
    }
    #[test]
    fn private_diagnostic_tail_survives_cleanup_and_zero_exit_cannot_hide_native_halt(){
        let dir=tempfile::tempdir().unwrap();let root=dir.path();fs::create_dir_all(root.join("profile/logs")).unwrap();
        let path=root.join("profile/logs/debug.txt");let fault="EXCEPTION halt in c:\\halo\\SOURCE\\cache\\cache_files.c,#298: expected tag group 'DeLa' but got 'schi' for e1234567";
        let mut bytes=vec![b'x';2*DEBUG_TAIL_BYTES];bytes.extend_from_slice(format!("\n{fault}\nwindow closed\n").as_bytes());fs::write(&path,&bytes).unwrap();
        let output=diagnostic_tail(root,runtime::RuntimeId::OpenCe,b"native startup request only\n");
        assert!(output.contains(fault));assert!(output.contains("earlier bytes omitted"));assert!(output.len()<DEBUG_TAIL_BYTES+512);
        assert_eq!(fs::read(&path).unwrap(),bytes);fs::remove_file(path).unwrap();
        let session=session("owned","native");{let mut view=lock(&session.view).unwrap();view.console_tail=output;view.process_id=Some(123);}
        finish_session(&session,Ok(()));let view=lock(&session.view).unwrap();
        assert_eq!(view.phase,"failed");assert!(view.error.as_ref().unwrap().contains("e1234567"));assert!(view.console_tail.contains(fault));
        assert!(view.process_id.is_none()&&view.game_build_id.is_none()&&view.game_sha256.is_none());
        assert_eq!(view.compiled_build_id,"old-good-build");assert_eq!(view.compiled_sha256,"old-good-sha");
    }
    #[test]
    fn diagnostic_capture_uses_only_fixed_owned_paths_and_bounds_invalid_utf8(){
        let dir=tempfile::tempdir().unwrap();let root=dir.path();
        assert_eq!(private_debug_tail(root,runtime::RuntimeId::OpenCe).unwrap(),"");assert_eq!(fs::read_dir(root).unwrap().count(),0);
        fs::create_dir_all(root.join("logs")).unwrap();fs::write(root.join("logs/debug.txt"),"normal shutdown").unwrap();
        assert!(diagnostic_tail(root,runtime::RuntimeId::ChupathingyCe,b"last console message").contains("normal shutdown"));
        assert!(!diagnostic_tail(root,runtime::RuntimeId::OpenCe,b"last console message").contains("normal shutdown"));
        fs::create_dir_all(root.join("profile/logs/debug.txt")).unwrap();let unavailable=diagnostic_tail(root,runtime::RuntimeId::OpenCe,b"kept console");
        assert!(unavailable.contains("kept console")&&unavailable.contains("Private debug log unavailable"));
        assert!(bounded_log_text(&vec![255;65536],32768).len()<=32768);assert!(!bounded_log_text(b"a\0b",16).contains('\0'));
        let session=session("owned","native");lock(&session.view).unwrap().console_tail="optional intro warning\nwindow closed".into();finish_session(&session,Ok(()));
        assert_eq!(lock(&session.view).unwrap().phase,"stopped");assert!(lock(&session.view).unwrap().error.is_none());
        lock(&session.view).unwrap().console_tail="no fatal record".into();finish_session(&session,Err("native child exited unsuccessfully".into()));assert_eq!(lock(&session.view).unwrap().phase,"failed");
    }
    #[cfg(unix)]
    #[test]fn diagnostic_capture_refuses_a_link_outside_owned_output(){
        let dir=tempfile::tempdir().unwrap();let root=dir.path().join("owned");fs::create_dir_all(root.join("logs")).unwrap();
        let protected=dir.path().join("protected");fs::write(&protected,b"private external bytes").unwrap();std::os::unix::fs::symlink(&protected,root.join("logs/debug.txt")).unwrap();
        let output=diagnostic_tail(&root,runtime::RuntimeId::ChupathingyCe,b"owned console");assert!(!output.contains("private external bytes"));assert!(output.contains("unavailable"));assert_eq!(fs::read(protected).unwrap(),b"private external bytes");
    }
    #[test]
    fn playtest_profile_reuses_selected_player_and_leaves_old_checkpoint_behind() {
        let owned = tempfile::tempdir().unwrap();
        let first = owned.path().join("runtime-state/first/saves");
        let next = owned.path().join("next");
        let original = PlaytestProfile {
            id: "0123456789AB".into(),
            player: vec![7; 512],
            display_name: vec![b'T', 0],
        };
        original.restore(&first).unwrap();
        fs::write(first.join("z/savegame.bin"), b"compiled map checkpoint").unwrap();
        assert!(PlaytestProfile::for_launch(None, owned.path(), "other").unwrap().is_none());
        assert!(PlaytestProfile::for_launch(None, owned.path(), "../first").is_err());
        let captured = PlaytestProfile::for_launch(None, owned.path(), "first").unwrap().unwrap();
        let persisted = serde_json::to_vec(&captured).unwrap();
        let reloaded: PlaytestProfile = serde_json::from_slice(&persisted).unwrap();
        reloaded.restore(&next).unwrap();
        let restored = PlaytestProfile::read(&next).unwrap().unwrap();
        assert_eq!(restored.id, original.id);
        assert_eq!(restored.player, original.player);
        assert_eq!(restored.display_name, original.display_name);
        assert!(!next.join("z/savegame.bin").exists());
        fs::write(first.join("z/lastprof.txt"), br"u:\UDATA\..\other\").unwrap();
        assert!(PlaytestProfile::read(&first).is_err());
        assert!(PlaytestProfile::for_launch(None, owned.path(), "first").unwrap().is_none());
        assert_eq!(PlaytestProfile::for_launch(Some(reloaded), owned.path(), "first").unwrap().unwrap().id, original.id);
        assert_eq!(PlaytestProfile::read(&next).unwrap().unwrap().player, original.player);
    }

    #[test]
    fn vr_playtest_controls_set_the_private_process_preferences() {
        let mut command = Command::new("halo");
        command.env("HALO_VR_WORLD_GRIP", "true");
        let controls = VrPlaytestControls {
            manual_reload: true,
            two_hands: true,
            world_grip: false,
        };
        controls.apply(&mut command);
        let environment: std::collections::BTreeMap<_, _> = command.get_envs()
            .map(|(key, value)| (key.to_str().unwrap(), value.unwrap().to_str().unwrap()))
            .collect();
        assert_eq!(environment["HALO_VR_MANUAL_RELOAD"], "true");
        assert_eq!(environment["HALO_VR_TWO_HANDED"], "true");
        assert_eq!(environment["HALO_VR_WORLD_GRIP"], "false");
    }

    #[test]
    fn forerunner_receipt_confirms_only_the_owned_selector_and_revision() {
        let session = session("owned", "native");
        let mut view = lock(&session.view).unwrap();
        view.runtime_id = runtime::RuntimeId::OpenCe;
        publish_forerunner(&mut view, Some("be_native@ce".into()), "be_native").unwrap();
        view.process_id = Some(123);
        view.compiled_sha256 = "a".repeat(64);
        let kind = Some(runtime::FORERUNNER_STARTUP_RECEIPT);
        let marker = format!("chupathingyce: spark-playtest-ready-v1 be_native@ce {}", view.compiled_sha256);
        confirm_forerunner_startup(&mut view, kind, "startup map waiting for a player profile");
        assert!(view.detail.contains("Choose or create"));
        assert!(view.game_sha256.is_none());
        confirm_forerunner_startup(&mut view, kind, &marker);
        confirm_forerunner_startup(&mut view, None, &format!("{marker}\n"));
        confirm_forerunner_startup(&mut view, kind, &format!("{}\n", marker.replace("be_native", "other")));
        confirm_forerunner_startup(&mut view, kind, &format!("{}\n", marker.replace(&"a".repeat(64), &"b".repeat(64))));
        assert!(view.game_sha256.is_none());
        confirm_forerunner_startup(&mut view, kind, &format!("{marker}\r\n"));
        assert_eq!(view.game_sha256.as_deref(), Some("a".repeat(64).as_str()));
        assert_eq!(view.phase, "running");

        publish_forerunner(&mut view, Some("be_native@ce".into()), "be_native").unwrap();
        view.compiled_sha256 = "b".repeat(64);
        confirm_forerunner_startup(&mut view, kind, &format!("{marker}\n"));
        assert!(view.game_sha256.is_none());
        let replacement = marker.replace(&"a".repeat(64), &"b".repeat(64));
        confirm_forerunner_startup(&mut view, kind, &format!("{replacement}\n"));
        assert_eq!(view.game_sha256.as_deref(), Some("b".repeat(64).as_str()));
    }

    #[test]
    fn forerunner_startup_is_pinned_scoped_and_not_a_game_acknowledgement(){
        let mut command=Command::new("unused-no-process-created");command.env("HALO_START_MAP","inherited_unrelated@ce");
        assert_eq!(apply_forerunner_startup(&mut command,runtime::forerunner_solo_startup_selector(runtime::FORERUNNER_WINDOWS_X64_CURRENT_SHA256,"be_native").unwrap()).unwrap().as_deref(),Some("be_native@ce"));
        let value=command.get_envs().find(|(key,_)|*key=="HALO_START_MAP").unwrap().1.unwrap();assert_eq!(value,"be_native@ce");assert_eq!(command.get_args().count(),0);
        assert_eq!(apply_forerunner_startup(&mut command,runtime::forerunner_solo_startup_selector(runtime::FORERUNNER_WINDOWS_X64_SHA256,"be_native").unwrap()).unwrap(),None);assert!(command.get_envs().find(|(key,_)|*key=="HALO_START_MAP").unwrap().1.is_none());
        assert!(runtime::forerunner_solo_startup_selector(&"0".repeat(64),"be_native").is_err());assert!(runtime::forerunner_solo_startup_selector(runtime::FORERUNNER_WINDOWS_X64_CURRENT_SHA256,"../other").is_err());
        let session=session("owned","map");let mut view=lock(&session.view).unwrap();view.runtime_id=runtime::RuntimeId::OpenCe;
        publish_forerunner(&mut view,runtime::forerunner_solo_startup_selector(runtime::FORERUNNER_WINDOWS_X64_CURRENT_SHA256,"be_native").unwrap(),"be_native").unwrap();assert_eq!(view.startup_map.as_deref(),Some("be_native@ce"));assert_eq!(view.phase,"awaitingMapStartup");assert!(view.game_build_id.is_none()&&view.game_sha256.is_none());
        publish_forerunner(&mut view,runtime::forerunner_solo_startup_selector(runtime::FORERUNNER_WINDOWS_X64_SHA256,"be_native").unwrap(),"be_native").unwrap();assert_eq!(view.phase,"awaitingMapSelection");assert!(view.startup_map.is_none()&&view.game_build_id.is_none()&&view.game_sha256.is_none());
    }
    #[test]
    fn fresh_playtest_roots_exist_before_windows_process_path_validation() {
        let parent=tempfile::tempdir().unwrap();let root=parent.path().join("private-stage");
        prepare_runtime_roots(&root).unwrap();
        for (_, folder) in RUNTIME_ROOTS {
            let directory=root.join(folder);
            assert!(directory.is_dir());
            assert_eq!(fs::canonicalize(runtime::process_path(&directory).unwrap()).unwrap(),fs::canonicalize(&directory).unwrap());
            assert_eq!(fs::read_dir(directory).unwrap().count(),0);
        }
        fs::write(root.join("save/profile"),b"owned saved profile").unwrap();
        prepare_runtime_roots(&root).unwrap();
        assert_eq!(fs::read(root.join("save/profile")).unwrap(),b"owned saved profile");
    }
    #[test]
    fn old_window_or_session_cannot_take_over_another_playtest() {
        let mut workbench=WorkbenchState::default();let a=session("a","map-a");let b=session("b","map-b");
        workbench.rebuilds.insert("one".into(),a.clone());workbench.rebuilds.insert("two".into(),b.clone());
        assert!(owned_session(&workbench,"two","a").is_err());assert!(owned_session(&workbench,"one","old-id").is_err());
        owned_session(&workbench,"one","a").unwrap().stop();
        assert!(a.stopping.load(Ordering::Relaxed));assert!(!b.stopping.load(Ordering::Relaxed));
        assert_eq!(lock(&b.view).unwrap().game_build_id.as_deref(),Some("old-good-build"));
    }
    #[test]
    fn staging_never_replaces_an_existing_file_or_an_input_that_changed() {
        let dir=tempfile::tempdir().unwrap();let source=dir.path().join("source.map");let target=dir.path().join("copy.map");
        fs::write(&source,b"exact original data").unwrap();let hash=maps::hash_file(&source).unwrap();
        copy_pin(&source,&target,&hash,&mut 0).unwrap();assert_eq!(maps::hash_file(&target).unwrap(),hash);
        fs::write(&target,b"previous-good output").unwrap();
        assert!(copy_pin(&source,&target,&hash,&mut 0).is_err());assert_eq!(fs::read(&target).unwrap(),b"previous-good output");
        fs::write(&source,b"changed input").unwrap();
        assert!(copy_pin(&source,&dir.path().join("late.map"),&hash,&mut 0).is_err());assert!(!dir.path().join("late.map").exists());
        assert_eq!(fs::read(&source).unwrap(),b"changed input");
    }
    #[test]
    fn copy_budget_failure_happens_before_target_creation() {
        let dir=tempfile::tempdir().unwrap();let source=dir.path().join("source");fs::write(&source,b"bounded").unwrap();
        let target=dir.path().join("no-output");let mut total=COPY_LIMIT-1;
        assert!(copy_pin(&source,&target,&maps::hash_file(&source).unwrap(),&mut total).unwrap_err().contains("512 MiB"));
        assert!(!target.exists());assert_eq!(fs::read(source).unwrap(),b"bounded");
    }
    #[test]
    #[ignore="Explicit installed Forerunner/owned CE content; stage and command inspection only, never launches"]
    fn installed_forerunner_staging_verifies_real_banks_and_leaves_originals_unchanged(){
        let (_temporary,state,_project,mut build)=super::super::readiness_tests::fixture();
        let executable=PathBuf::from(std::env::var_os("SPARK_NATIVE_FORERUNNER_EXE").expect("Explicit runtime"));
        let data=PathBuf::from(std::env::var_os("SPARK_NATIVE_FORERUNNER_DATA").expect("Explicit Xbox UI data"));
        let ce=PathBuf::from(std::env::var_os("SPARK_NATIVE_CE_INSTALLATION").expect("Explicit owned CE installation"));
        let map=PathBuf::from(std::env::var_os("SPARK_NATIVE_SOLO_MAP").expect("Explicit independently compiled solo map"));
        let mut registration=runtime::RuntimeRegistration{reviewed_companion:None,id:"native-forerunner-stage".into(),runtime_id:runtime::RuntimeId::OpenCe,root:executable.parent().unwrap().into(),executable:executable.clone(),data_root:Some(data.clone()),version:None,network_version:None};
        let original=maps::hash_file(&executable).unwrap();
        if let Ok(expected)=std::env::var("SPARK_NATIVE_FORERUNNER_REVIEW_SHA256"){
            assert_eq!(original,expected,"Explicit owner-selected snapshot identity");let capabilities=runtime_connections::query_companion_capabilities(&executable,&original).unwrap();let dependency_sha256=runtime::companion_dependency_sha256(&executable,&capabilities).unwrap();registration.reviewed_companion=Some(runtime::CompanionReview{executable_sha256:original.clone(),dependency_sha256,capabilities});runtime_connections::verify_companion_review(&executable,registration.reviewed_companion.as_ref().unwrap()).unwrap();
        }else{assert_eq!(original,runtime::FORERUNNER_WINDOWS_X64_CURRENT_SHA256);}
        let ce_registration=runtime::RuntimeRegistration{reviewed_companion:None,id:"native-ce-source".into(),runtime_id:runtime::RuntimeId::HaloCustomEdition,root:ce.clone(),executable:ce.join("haloce.exe"),data_root:Some(ce.clone()),version:None,network_version:None};
        lock(&state.library).unwrap().set_setting("runtimeRegistrations",&vec![ce_registration]).unwrap();
        let mut protected=vec![executable.clone(),executable.with_file_name("SDL3.dll"),data.join("maps/ui.map"),map.clone()];for name in ["bitmaps.map","sounds.map","loc.map","ui.map"]{protected.push(ce.join("maps").join(name));}
        let hashes=protected.iter().map(|file|maps::hash_file(file).unwrap()).collect::<Vec<_>>();
        build.output=Some(map);build.sha256=Some(hashes[3].clone());build.target="gbx-custom".into();
        let inspection=maps::inspect_map(build.output.as_ref().unwrap(),None).unwrap();assert_eq!((inspection.header.version,inspection.header.scenario_type,inspection.header.extended),(609,0,false));assert!(!inspection.resources.iter().any(|r|r.required)&&!inspection.tags.iter().any(|tag|tag.external),"Real candidate must meet the production self-contained-cache gate");let required=core::creative::compiled_extraction_requirements(build.output.as_ref().unwrap(),&inspection).unwrap().unwrap();
        runtime_connections::query_companion_capabilities(&executable,&original).unwrap().require_native_features(&required).unwrap();
        let mut staged=stage_forerunner(&state,&registration,build,false,false,None,false,None,&[]).unwrap();let root=staged.root.clone();
        assert_eq!(staged.ce_resource_sha256.len(),3);for (name,sha) in &staged.ce_resource_sha256{assert_eq!(*sha,maps::hash_file(&staged.root.join("data/maps_ce").join(name)).unwrap());}
        staged.forerunner_extraction=true;let command=forerunner_command(&state,&registration,&staged).unwrap();
        let environment=command.get_envs().filter_map(|(key,value)|value.map(|value|(key.to_string_lossy().into_owned(),value.to_string_lossy().into_owned()))).collect::<std::collections::BTreeMap<_,_>>();
        assert_eq!(environment.get("HALO_START_MAP").map(String::as_str),Some("be_native@ce"));assert_eq!(environment.get("HALO_EXTRACTION").map(String::as_str),Some("true"));assert_eq!(environment.get("HALO_NET_COOP_SCRIPT_ADAPTATIONS").map(String::as_str),Some("false"));assert_eq!(environment.get("HALO_NET_FIREFIGHT_ENCOUNTER").map(String::as_str),Some("false"));
        for key in ["HALO_DATA_ROOT","HALO_SAVE_ROOT","HALO_LOG_ROOT","HALO_CACHE_ROOT"]{assert!(Path::new(&environment[key]).canonicalize().unwrap().starts_with(root.canonicalize().unwrap()));}
        assert!(command.get_program().to_string_lossy().contains("runtime-playtests"));assert_eq!(command.get_args().count(),2);assert_eq!(command.get_args().next().unwrap(),"--config");assert!(Path::new(command.get_args().nth(1).unwrap()).canonicalize().unwrap().starts_with(root.canonicalize().unwrap()));
        let staged_map=staged.root.join(format!("data/maps_ce/{}.map",staged.map));fs::write(&staged_map,b"changed owned candidate").unwrap();assert!(forerunner_command(&state,&registration,&staged).unwrap_err().contains("changed before launch"));
        drop(staged);assert!(!root.exists());assert_eq!(hashes,protected.iter().map(|file|maps::hash_file(file).unwrap()).collect::<Vec<_>>());
        eprintln!("Native Forerunner staging/command/refusal/disposal PASS: current exact executable, independent SDL3,3 real CE banks and original hashes unchanged; no process/game launched");
    }

}
