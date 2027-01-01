//! Original source geometry and JMS 8200 export. No compiled BSP is patched.
//! Compiler execution and game deployment are separate, evidence-producing stages.
use crate::{
    invalid, maps, project::atomic_write, reject_links, runtime::RuntimeId, safe_relative, Result,
    SparkError,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashSet},
    fmt::Write as _,
    fs,
    path::{Path, PathBuf},
};

pub const SCHEMA_VERSION: u32 = 1;
pub const MAX_BRUSHES: usize = 256;
pub const MAX_TRIANGLES: usize = 32_000;
fn yes() -> bool {
    true
}
fn steps_default() -> u16 {
    4
}
fn draft() -> String {
    "draft".into()
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QuickForgeDocument {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workshop: Option<crate::bsp_workshop::Workshop>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native: Option<crate::studio_native::Document>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub logic: Option<crate::native_logic::Document>,
    pub schema_version: u32,
    pub name: String,
    pub template: String,
    pub runtime_id: RuntimeId,
    pub game_mode: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub starting_profile: Option<crate::firefight::NativePlayerProfile>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub campaign_encounters: Vec<crate::native_operations::EncounterAppend>,
    pub geometry: Vec<ForgeBrush>,
    pub materials: Vec<ForgeMaterial>,
    pub placements: Vec<ForgePlacement>,
    pub spawns: Vec<ForgeSpawn>,
    pub objectives: Vec<ForgeObjective>,
    #[serde(default)]
    pub sky_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub environment: Option<EditorEnvironment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_lighting:Option<crate::native_lighting::NativeLighting>,
    #[serde(default = "draft")]
    pub build_quality: String,
}
/// The native scenario writer and tool launcher must agree on game generation.
pub fn native_scenario_type(doc:&QuickForgeDocument)->u16 {
    if ["campaign","firefight","zombie"].contains(&doc.game_mode.as_str()){0}else{1}
}

pub const CAMPAIGN_PROFILE_NAME: &str = "gs_campaign_start";
/// Independent solo source uses the same native profile writer as Firefight.
/// Inactive authoring metadata survives mode switches and Undo.
pub fn campaign_profile(doc:&QuickForgeDocument)->Option<&crate::firefight::NativePlayerProfile> {
    if doc.game_mode == "campaign" {doc.starting_profile.as_ref()} else {None}
}
pub(crate) fn spawner_actor_path(entry:&crate::native_operations::EncounterAppend)->String{
    format!("gs_actor_{}",entry.name)
}
pub fn campaign_encounter_operation(doc:&QuickForgeDocument)->Option<crate::native_operations::Operation> {
    (doc.game_mode=="campaign" && !doc.campaign_encounters.is_empty()).then(||crate::native_operations::Operation::AppendEncounters {
        encounters:doc.campaign_encounters.iter().cloned().map(|mut e|{
            if let Some(spawner)=e.spawner.take(){
                if spawner.customized(){e.actor_path=spawner_actor_path(&e);}
                if spawner.scripted(){e.start_active=false;}
            }
            e
        }).collect(),source_rules:None,
    })
}
pub fn verify_campaign_encounters(doc:&QuickForgeDocument,map:&maps::MapInspection)->Result<()> {
    if let Some(operation)=campaign_encounter_operation(doc) {
        operation.validate("scnr","campaign.scenario")?;
        for entry in operation.encounter_appends()? {crate::native_operations::verify_compiled_append(&entry,map)?;}
        for entry in &doc.campaign_encounters {
            let Some(settings)=entry.spawner.as_ref().filter(|s|s.customized()) else {continue};
            let name=spawner_actor_path(entry);
            let actor=map.tags.iter().find(|t|t.class=="actv" && t.path.eq_ignore_ascii_case(&name))
                .ok_or_else(||crate::SparkError::Invalid(format!("{} is missing its custom enemy in the compiled map.",entry.name)))?;
            if let Some(health)=settings.health {
                let actual=actor.fields.iter().find(|f|f.key=="actor-variant-health").and_then(|f|f.value.as_f64());
                if actual!=Some(f64::from(health)){return invalid(format!("{} lost its custom health during compilation. Check the actor variant and rebuild.",entry.name));}
            }
            if let Some(path)=&settings.weapon {
                let weapon=actor.references.iter().find(|r|r.label=="Actor weapon" && r.class=="weap")
                    .and_then(|r|map.tags.iter().find(|t|t.id==r.target_id && t.class=="weap"));
                if !weapon.is_some_and(|t|t.path.replace('\\',"/").eq_ignore_ascii_case(&path.replace('\\',"/"))){
                    return invalid(format!("{} lost its selected weapon during compilation. Check {path}.weapon and rebuild.",entry.name));
                }
            }
        }
    }
    Ok(())
}
/// Fresh scenario source emits every authored spawn in order. Read the compiled
/// coordinates back before adopting or reusing output; editor visibility and
/// game-mode filters must not conceal an unexpected selectable solo start.
/// Preserved native shared-source maps retain their separate source validators.
pub fn verify_player_starts(doc:&QuickForgeDocument,objects:&[maps::SceneObject],diagnostics:&[maps::Diagnostic])->Result<()> {
    if doc.native.is_some(){return Ok(());}
    if diagnostics.iter().any(|issue|issue.code=="PLAYER_SPAWNS_UNREADABLE"){
        return invalid("Compiled player starts are unreadable; authored spawn parity is unproven");
    }
    let starts=objects.iter().filter(|object|object.kind=="Player spawn").collect::<Vec<_>>();
    if starts.len()!=doc.spawns.len(){return invalid("Compiled player-start count differs from authored source");}
    for (index,(source,compiled)) in doc.spawns.iter().zip(starts).enumerate(){
        if compiled.id!=format!("spawn-{index}")||source.position.iter().zip(compiled.position).any(|(a,b)|
            !a.is_finite()||!b.is_finite()||(f64::from(*a)-f64::from(b)).abs()>0.000001f64.max(f64::from(*a).abs()*f64::from(f32::EPSILON)*2.)) {
            return invalid(format!("Compiled player start {index} identity/coordinates differ from authored source"));
        }
    }
    Ok(())
}
/// Extend the existing coordinate check with native solo mode filters. A cache
/// with multiplayer-only starts can compile successfully but spawn no player.
pub fn verify_player_starts_in_cache(doc:&QuickForgeDocument,map:&maps::MapInspection,path:&Path)->Result<()> {
    verify_player_starts(doc,&map.objects,&map.diagnostics)?;
    if doc.native.is_none() && native_scenario_type(doc) == 1 {
        let scenario = map.tags.iter().find(|tag| tag.class == "scnr");
        for (row, vehicle) in doc.placements.iter().filter(|p| p.tag_class == "vehi").enumerate() {
            let Some(expected) = vehicle.vehicle_spawn_flags else { continue };
            let key = format!("{}{row}", maps::VEHICLE_SPAWN_FLAGS_KEY_PREFIX);
            let actual = scenario.and_then(|tag| tag.fields.iter().find(|field| field.key == key))
                .and_then(|field| field.value.as_u64());
            if actual != Some(u64::from(expected)) {
                return invalid(format!("The compiled map did not preserve multiplayer rules for {} (vehicle {}). Check its game modes and rebuild.", vehicle.name, row + 1));
            }
        }
    }
    if doc.native.is_some()||native_scenario_type(doc)!=0{return Ok(());}
    let (_,bytes,hash)=maps::read_cache_snapshot(path)?;
    if hash!=map.sha256{return invalid("Compiled map changed after player-start inspection");}
    for start in map.objects.iter().filter(|object|object.kind=="Player spawn") {
        let offset=start.source_offset.and_then(|at|at.checked_add(20)).and_then(|at|usize::try_from(at).ok())
            .ok_or_else(||SparkError::Invalid("Compiled solo start mode filters are unavailable".into()))?;
        let filters=bytes.get(offset..offset.checked_add(8).ok_or_else(||SparkError::Invalid("Compiled solo start offset overflow".into()))?)
            .ok_or_else(||SparkError::Invalid("Compiled solo start mode filters are truncated".into()))?;
        if filters.iter().any(|byte|*byte!=0){return invalid("Compiled solo player starts retain multiplayer mode filters; no playable solo spawn is established");}
    }
    // Reuse the same hash-checked native campaign snapshot for squad loadouts.
    maps::verify_ce_squad_weapons(&bytes,map,doc)
}
pub fn verify_starting_profile(doc:&QuickForgeDocument,map:&maps::MapInspection)->Result<()> {
    if let Some(profile)=campaign_profile(doc) {
        if map.header.scenario_type != 0 {return invalid("Campaign loadout output is not a native singleplayer scenario");}
        crate::firefight::verify_native_player_profile(profile,CAMPAIGN_PROFILE_NAME,0,map)?;
    }
    Ok(())
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SkyLight {
    pub color: [f32; 3],
    pub intensity: f32,
    pub azimuth: f32,
    pub elevation: f32,
}
impl SkyLight {
    fn valid(&self) -> bool {
        self.color.iter().all(|value| (0.0..=1.0).contains(value))
            && (0.0..=10.0).contains(&self.intensity)
            && (-180.0..=180.0).contains(&self.azimuth)
            && (-90.0..=90.0).contains(&self.elevation)
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
pub struct EditorEnvironment {
    pub preview_enabled: bool,
    pub sky_color: [f32; 3],
    pub ambient_color: [f32; 3],
    pub ambient_intensity: f32,
    pub sun_color: [f32; 3],
    pub sun_intensity: f32,
    pub sun_azimuth: f32,
    pub sun_elevation: f32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub additional_lights: Vec<SkyLight>,
    pub fog_enabled: bool,
    pub fog_color: [f32; 3],
    pub fog_near: f32,
    pub fog_far: f32,
}
impl Default for EditorEnvironment {
    fn default() -> Self { Self {
        preview_enabled:true, sky_color:[0.051,0.098,0.133],
        ambient_color:[0.69,0.83,0.91],ambient_intensity:0.75,
        sun_color:[1.0,0.92,0.77],sun_intensity:2.2,
        sun_azimuth:-35.0,sun_elevation:50.0, additional_lights:vec![],
        fog_enabled:false,fog_color:[0.30,0.43,0.51],fog_near:25.0,fog_far:180.0,
    } }
}
impl EditorEnvironment {
    pub fn validate(&self) -> Result<()> {
        for rgb in [self.sky_color,self.ambient_color,self.sun_color,self.fog_color] {
            if rgb.iter().any(|c| !c.is_finite() || !(0.0..=1.0).contains(c)) {
                return invalid("Environment RGB colors must be finite within 0..1");
            }
        }
        for (n,min,max) in [
            (self.ambient_intensity,0.0,5.0), (self.sun_intensity,0.0,10.0),
            (self.sun_azimuth,-180.0,180.0),(self.sun_elevation,-90.0,90.0),
            (self.fog_near,0.0,20000.0),(self.fog_far,1.0,20000.0),
        ] {
            if !n.is_finite() || n < min || n > max {return invalid("Environment brightness, sun or fog value out of bounds");}
        }
        if self.additional_lights.len() > 7 || self.additional_lights.iter().any(|light| !light.valid()) {
            return invalid("A sky supports seven additional directional lights with finite colors, power and directions");
        }
        if self.fog_far <= self.fog_near + 0.5 {return invalid("Fog far must exceed fog near by at least 0.5");}
        Ok(())
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BrushKind {
    Room,
    Box,
    Wall,
    Floor,
    Ramp,
    Stairs,
    Platform,
    /// Editable source-only heightfield; never edits a compiled BSP.
    Terrain,
    /// Manifold hollow shell with two open passages and closed rim walls.
    CaveTunnel,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ForgeBrush {
    pub id: String,
    pub name: String,
    pub kind: BrushKind,
    pub position: [f32; 3],
    pub rotation: [f32; 3],
    pub dimensions: [f32; 3],
    pub material_id: String,
    #[serde(default = "yes")]
    pub visible: bool,
    #[serde(default)]
    pub locked: bool,
    #[serde(default = "steps_default")]
    pub steps: u16,
    /// (steps + 1)^2 top-surface height offsets, terrain brushes only.
    #[serde(default)]
    pub heights: Vec<f32>,
    /// Local row-major top cells, one per quad. Empty entries use material_id.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub terrain_materials: Vec<String>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ForgeMaterial {
    pub id: String,
    pub name: String,
    pub shader_path: Option<String>,
    pub color: [f32; 3],
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ForgePlacement {
    /// Multiplayer default and allowed bits. Legacy vehicles use all modes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vehicle_spawn_flags: Option<u16>,
    /// Absent on legacy placements, which follow the map mode.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pickup_modes: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hmv_physics: Option<HmvPhysics>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transport_signals: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_asset_id: Option<String>,
    pub id: String,
    pub name: String,
    pub tag_path: String,
    pub tag_class: String,
    pub position: [f32; 3],
    pub rotation: [f32; 3],
    pub team: i16,
    pub respawn_seconds: u16,
    #[serde(default)]
    pub tag_id: Option<u32>,
    #[serde(default)]
    pub source_project_id: Option<String>,
    #[serde(default)]
    pub source_sha256: Option<String>,
    #[serde(default = "yes")]
    pub visible: bool,
    #[serde(default)]
    pub locked: bool,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HmvPhysics {
    Normal,
    Fixed,
    Phased,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ForgeSpawn {
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub position: [f32; 3],
    pub facing: f32,
    pub team: i16,
    pub game_modes: Vec<String>,
    #[serde(default = "yes")]
    pub visible: bool,
    #[serde(default)]
    pub locked: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ForgeObjective {
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub kind: String,
    pub position: [f32; 3],
    pub facing: f32,
    pub team: i16,
    pub sequence: u16,
    #[serde(default = "yes")]
    pub visible: bool,
    #[serde(default)]
    pub locked: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgeMesh {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
    pub indices: Vec<u32>,
    pub parts: Vec<ForgeMeshPart>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgeMeshPart {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub face_id: Option<String>,
    pub brush_id: String,
    pub material_id: String,
    pub index_start: usize,
    pub index_count: usize,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeometryIssue {
    pub severity: String,
    pub code: String,
    pub message: String,
    pub brush_ids: Vec<String>,
    pub triangle_indices: Vec<usize>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeometryReport {
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub terrain_start_heights: std::collections::BTreeMap<String, f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub logic_preview: Option<crate::native_logic::Source>,
    pub valid: bool,
    pub issues: Vec<GeometryIssue>,
    pub vertices: usize,
    pub triangles: usize,
    pub closed_components: usize,
    pub source_sha256: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgeDependency {
    pub kind: String,
    pub tag_path: String,
    pub tag_class: String,
    pub source_project_id: Option<String>,
    pub source_sha256: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgeCommand {
    pub phase: String,
    pub tool: String,
    pub args: Vec<String>,
    pub expected_outputs: Vec<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceExport {
    pub directory: PathBuf,
    pub document_path: PathBuf,
    pub jms_path: PathBuf,
    pub scenario_plan_path: PathBuf,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub environment_plan_path: Option<PathBuf>,
    pub source_sha256: String,
    pub jms_sha256: String,
    pub scenario_path: String,
    pub bsp_name: String,
    pub validation: GeometryReport,
    pub dependencies: Vec<ForgeDependency>,
    pub commands: Vec<ForgeCommand>,
    /// Existing native recipes resolved against actual staged scenario inventory.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub native_operations: Vec<crate::native_operations::Operation>,
    pub blockers: Vec<String>,
}

fn finite(v: &[f32]) -> bool {
    v.iter().all(|x| x.is_finite() && x.abs() <= 2048.0)
}
fn identifier(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.bytes()
            .all(|x| x.is_ascii_alphanumeric() || b"_-".contains(&x))
}
// A material's display label can have spaces ("Material 2"). Its key and
// the tag path used for compilation have separate, stricter validation.
fn material_label(s: &str) -> bool {
    !s.is_empty() && s.len() <= 31 && s.trim() == s
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b" _-".contains(&b))
}
fn mode(s: &str) -> bool {
    [
        "slayer",
        "teamSlayer",
        "ctf",
        "king",
        "oddball",
        "race",
        "campaign",
        "firefight",
        "zombie",
    ]
    .contains(&s)
}
/// Halo CE scenario `usage_id` (legacy HEK labels it team_index) is NOT
/// always a team: KOTH uses it to group polygon points, Oddball numbers ball
/// spawns, and Race numbers checkpoints. Older Guilty Spark projects wrote
/// the original sequence for hill/oddball while storing team=-1, so preserve
/// those records until explicitly migrated in the editor.
pub(crate) fn objective_usage_id(o: &ForgeObjective) -> u16 {
    if o.kind == "raceCheckpoint" || (o.team < 0 && (o.kind == "hill" || o.kind == "oddball")) {
        o.sequence
    } else {
        o.team.max(0) as u16
    }
}
fn netgame_flag_issues(doc: &QuickForgeDocument) -> Vec<GeometryIssue> {
    let mut findings = Vec::new();
    if doc.objectives.len() > 200 {
        findings.push(issue("CE_FLAG_LIMIT", "Classic HEK supports at most 200 netgame flags", vec![]));
    }
    let mut ctf = BTreeMap::<u16, Vec<&ForgeObjective>>::new();
    let mut balls = BTreeMap::<u16, Vec<&ForgeObjective>>::new();
    let mut race = BTreeMap::<u16, Vec<&ForgeObjective>>::new();
    let mut hills = BTreeMap::<u16, Vec<&ForgeObjective>>::new();
    let mut teleports_in = BTreeMap::<u16, Vec<&ForgeObjective>>::new();
    let mut teleports_out = BTreeMap::<u16, Vec<&ForgeObjective>>::new();
    let mut race_vehicle_count=0;
    for obj in &doc.objectives {
        if obj.kind == "ctfFlag" && !(0..=1).contains(&obj.team) {
            findings.push(issue("CE_CTF_TEAM_RANGE", "CTF flag usage ID must be team 0 or 1", vec![obj.id.clone()]));
        }
        if (obj.kind=="teleportFrom" || obj.kind=="teleportTo") && !(0..=15).contains(&obj.team) {
            findings.push(issue("CE_TELEPORT_CHANNEL_RANGE", "Teleporter channel must be 0..15; invalid indices are not silently mapped to zero", vec![obj.id.clone()]));
        }
        let id = objective_usage_id(obj);
        if obj.kind == "raceVehicle" {
            race_vehicle_count += 1;
            continue; // Halo ignores its usage_id; do not require uniqueness.
        }
        let (groups, max): (&mut BTreeMap<u16, Vec<&ForgeObjective>>, u16) = match obj.kind.as_str() {
            "ctfFlag" => (&mut ctf, 1),
            "oddball" => (&mut balls, 15),
            "raceCheckpoint" => (&mut race, 31),
            "hill" => (&mut hills, 15),
            "teleportFrom" => (&mut teleports_in, 15),
            "teleportTo" => (&mut teleports_out, 15),
            _ => continue,
        };
        if id > max {
            findings.push(issue("CE_USAGE_ID_RANGE", format!("{} usage ID {} exceeds {}", obj.kind, id, max), vec![obj.id.clone()]));
        }
        groups.entry(id).or_default().push(obj);
    }
    if race_vehicle_count > 16 {
        findings.push(issue("CE_RACE_VEHICLE_LIMIT", "Classic Halo CE supports at most 16 race vehicle markers", doc.objectives.iter().filter(|o|o.kind=="raceVehicle").map(|o|o.id.clone()).collect()));
    }
    // Teleporter channels link one or more entrances to one or more exits.
    // Never silently export an orphaned entrance that strands players.
    for channel in teleports_in.keys().chain(teleports_out.keys()).copied().collect::<std::collections::BTreeSet<_>>() {
        let entries = teleports_in.get(&channel).map(Vec::as_slice).unwrap_or(&[]);
        let exits = teleports_out.get(&channel).map(Vec::as_slice).unwrap_or(&[]);
        if entries.is_empty() || exits.is_empty() {
            findings.push(issue("CE_TELEPORT_CHANNEL_UNPAIRED", format!("Teleporter channel {channel} needs both an entrance and exit"), entries.iter().chain(exits.iter()).map(|o|o.id.clone()).collect()));
        }
    }
    // Halo 1 CTF validates team spawns by proximity to their own flag.
    // If every eligible start lies closer to the opposing flag, that team
    // can be left unable to respawn ("waiting for space to clear").
    if let (Some(a),Some(b))=(ctf.get(&0).and_then(|v|v.first()),ctf.get(&1).and_then(|v|v.first())) {
        for team in [0,1] {
            let (own,enemy)=if team==0 {(a.position,b.position)}else{(b.position,a.position)};
            let eligible:Vec<_>=doc.spawns.iter().filter(|s|
                s.team==team && s.game_modes.iter().any(|m|m=="allGames"||m=="ctf")
            ).collect();
            if !eligible.is_empty() && eligible.iter().all(|s| {
                let dist=|flag:[f32;3]| (0..3).map(|i|(s.position[i]-flag[i]).powi(2)).sum::<f32>();
                dist(own)>dist(enemy)
            }) {
                findings.push(issue("CE_CTF_SPAWN_PROXIMITY",format!("All team {team} CTF starts lie closer to the enemy flag; move starts or flags before export"),eligible.iter().map(|s|s.id.clone()).collect()));
            }
        }
    }
    for (group_name, groups) in [("ctf", &ctf), ("ball", &balls), ("race", &race)] {
        for (id, members) in groups {
            if members.len() > 1 {
                findings.push(issue("CE_DUPLICATE_USAGE_ID", format!("Duplicate {group_name} usage ID {id}"), members.iter().map(|o|o.id.clone()).collect()));
            }
        }
        if group_name != "ctf" {
            for (expected, id) in groups.keys().enumerate() {
                if *id != expected as u16 {
                    findings.push(issue("CE_INDEX_GAP", format!("{group_name} IDs must start at 0 and be consecutive"), vec![]));
                    break;
                }
            }
        }
    }
    // The game treats one flag as a 2x2 hill. Exactly two flags per usage ID
    // can crash Standalone; 3-8 flags define a convex XY polygon.
    for (id, members) in &hills {
        if members.len() == 2 || members.len() > 8 {
            findings.push(issue("CE_INVALID_HILL_COUNT", format!("Hill {id} has {} markers: only 1 or 3-8 are valid", members.len()), members.iter().map(|o|o.id.clone()).collect()));
        } else if members.len() >= 3 {
            let mut area_possible=false;
            let a=members[0].position;
            'triangles: for b in members.iter().skip(1) {
                for c in members.iter().skip(1) {
                    let cross=(b.position[0]-a[0])*(c.position[1]-a[1])-(b.position[1]-a[1])*(c.position[0]-a[0]);
                    if cross.abs()>0.001 {area_possible=true;break 'triangles;}
                }
            }
            let mut unique=true;
            for i in 0..members.len() {
                for j in i+1..members.len() {
                    let a=members[i].position;let b=members[j].position;
                    if (a[0]-b[0]).powi(2)+(a[1]-b[1]).powi(2)<1e-10 {unique=false;}
                }
            }
            if !area_possible || !unique {
                findings.push(issue("CE_DEGENERATE_HILL", format!("Hill {id} has collinear/duplicate polygon points"), members.iter().map(|o|o.id.clone()).collect()));
            }
        }
    }
    findings
}

fn hash<T: Serialize>(value: &T) -> Result<String> {
    Ok(crate::hex_bytes(Sha256::digest(serde_json::to_vec(value)?)))
}
/// Read only the portable SparkLink data. Never accept another creator's local
/// project IDs or file locations as authority to fetch a map.
pub fn read_sparklink_draft(raw: &str, sources: &std::collections::HashMap<String, String>) -> Result<QuickForgeDocument> {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Draft {
        kind: String,
        document: QuickForgeDocument,
    }
    let draft: Draft = serde_json::from_str(raw)
        .map_err(|e| SparkError::Invalid(format!("Choose a SparkLink draft exported by Spark. {e}")))?;
    if draft.kind != "guilty-spark-quickforge-draft" {
        return invalid("Choose a SparkLink draft exported by Spark.");
    }
    let mut doc = draft.document;
    validate_portable_document(&doc)?;
    let mut missing = std::collections::BTreeMap::new();
    for placement in &mut doc.placements {
        if let Some(sha) = &placement.source_sha256 {
            placement.source_project_id = sources.get(sha).cloned();
            if placement.source_project_id.is_none() {
                missing.entry(sha).or_insert(&placement.tag_path);
            }
        }
    }
    if !missing.is_empty() {
        let examples = missing.iter().take(4).map(|(sha, tag)| format!("{tag} ({sha})")).collect::<Vec<_>>();
        return invalid(format!("Import {} missing source map(s) in Map library, then reopen this draft. Required assets and map hashes: {}", missing.len(), examples.join(", ")));
    }
    validate_document(&doc)?;
    Ok(doc)
}

pub fn validate_document(doc: &QuickForgeDocument) -> Result<()> {
    validate_document_scope(doc, false)
}
/// Network references preserve native tag/source hashes, never another PC's
/// library UUID. This validator does not authorize local reads or compilation.
pub fn validate_portable_document(doc: &QuickForgeDocument) -> Result<()> {
    validate_document_scope(doc, true)
}
fn validate_document_scope(doc: &QuickForgeDocument, portable: bool) -> Result<()> {
    crate::bsp_workshop::validate_source(doc)?;
    crate::studio_native::validate(doc)?;
    if let Some(profile)=&doc.starting_profile {
        crate::firefight::native_player_profile_arguments(profile,0,CAMPAIGN_PROFILE_NAME)?;
    }
    if !doc.campaign_encounters.is_empty() {
        crate::native_operations::Operation::AppendEncounters {encounters:doc.campaign_encounters.clone(),source_rules:None}
            .validate("scnr","campaign.scenario")?;
        if doc.campaign_encounters.iter().any(|entry| !entry.name.as_bytes()[0].is_ascii_alphabetic() && !entry.name.starts_with('_')) {
            return invalid("Campaign encounter names must begin with an ASCII letter or underscore for HaloScript references");
        }
    }
    crate::native_logic::validate(doc)?;
    if doc.placements.iter().filter(|p| p.tag_class == "ctrl").count() > 100 {
        return invalid("Standard Halo scenarios support at most 100 control terminals");
    }
    if doc.schema_version != SCHEMA_VERSION
        || doc.name.trim().is_empty()
        || doc.name.len() > 100
        || doc.name.chars().any(char::is_control)
        || doc.template.len() > 64
        || !mode(&doc.game_mode)
        || !["draft", "final"].contains(&doc.build_quality.as_str())
    {
        return invalid("Unsupported QuickForge schema, name, mode or build quality");
    }
    if doc.geometry.len() > MAX_BRUSHES
        || doc.materials.len() > 64
        || doc.placements.len() > 1024
        || doc.spawns.len() > 256
        || doc.objectives.len() > 200
    {
        return invalid("QuickForge document exceeds supported authoring limits");
    }
    let mut ids = HashSet::new();
    for (id, name) in doc
        .geometry
        .iter()
        .map(|x| (&x.id, &x.name))
        .chain(doc.placements.iter().map(|x| (&x.id, &x.name)))
        .chain(doc.spawns.iter().map(|x| (&x.id, &x.name)))
        .chain(doc.objectives.iter().map(|x| (&x.id, &x.name)))
    {
        if !identifier(id)
            || !ids.insert(id)
            || name.len() > 160
            || name.chars().any(char::is_control)
        {
            return invalid("QuickForge entity IDs must be unique and names bounded");
        }
    }
    let mut material_ids = HashSet::new();
    for m in &doc.materials {
        if !identifier(&m.id)
            || !material_ids.insert(&m.id)
        {
            return invalid("Material IDs must be unique and use only letters, digits, underscores or hyphens");
        }
        if !material_label(&m.name) && !crate::bsp_workshop::special_material(doc, &m.id) {
            return invalid("Use a material name of 1–31 letters, digits, spaces, underscores or hyphens. Remove leading or trailing spaces.");
        }
        if m.color
                .iter()
                .any(|v| !v.is_finite() || !(0.0..=1.0).contains(v))
        {
            return invalid("Use a material preview color with each channel between 0 and 1");
        }
        if let Some(path) = &m.shader_path {
            safe_relative(path)?;
        }
    }
    if let Some(sky) = &doc.sky_path {
        safe_relative(sky)?;
    }
    if let Some(environment) = &doc.environment { environment.validate()?; }
    if let Some(lighting)=&doc.native_lighting {lighting.validate()?;if doc.sky_path.as_deref()!=Some(lighting.sky_path.as_str()){return invalid("Native lighting sky differs from the document sky; apply lighting again after changing sky");}}
    for b in &doc.geometry {
        if !finite(&b.position)
            || !finite(&b.rotation)
            || b.dimensions
                .iter()
                .any(|v| !v.is_finite() || *v < 0.1 || *v > 512.0)
            || !(1..=64).contains(&b.steps)
            || (b.kind == BrushKind::Terrain && (b.steps > 32 || !b.heights.is_empty() && b.heights.len() != (b.steps as usize + 1).pow(2)))
            || (b.kind != BrushKind::Terrain && !b.heights.is_empty())
            || (b.kind == BrushKind::CaveTunnel && b.steps < 8)
            || b.heights.iter().any(|h| !h.is_finite() || *h < -b.dimensions[2] + 0.1 || *h > 64.0)
        {
            return invalid("Brush transforms must be finite, dimensions 0.1–512 world units, and stairs 1–64 steps");
        }
        if !b.terrain_materials.is_empty() {
            if b.kind != BrushKind::Terrain || b.terrain_materials.len() != usize::from(b.steps).pow(2) {
                return invalid("Terrain material assignments require one entry per terrain grid cell");
            }
            if b.terrain_materials.iter().any(|id| !id.is_empty() && !material_ids.contains(id)) {
                return invalid(format!("Terrain '{}' uses an unknown cell material. Assign a project material or clear the cell.", b.name));
            }
        }
    }
    for p in &doc.placements {
        safe_relative(&p.tag_path)?;
        if [
            ".weapon",
            ".equipment",
            ".vehicle",
            ".scenery",
            ".biped",
            ".item_collection",
            ".device_control",
        ]
        .iter()
        .any(|suffix| p.tag_path.ends_with(suffix))
        {
            return invalid("Asset tag paths must omit the tag class extension");
        }
        if !["scen", "weap", "eqip", "vehi", "bipd", "itmc", "mach", "ctrl"].contains(&p.tag_class.as_str())
            || !finite(&p.position)
            || !finite(&p.rotation)
            || !(-1..=15).contains(&p.team)
            || p.respawn_seconds > 32767
        {
            return invalid("Invalid asset placement class, transform or scenario values");
        }
        if let Some(flags) = p.vehicle_spawn_flags {
            if p.tag_class != "vehi" || flags & !maps::VEHICLE_SPAWN_FLAGS_MASK != 0 {
                return invalid("Only vehicle placements can use the four supported multiplayer vehicle rules.");
            }
        }
        if let Some(modes) = &p.pickup_modes {
            if !matches!(p.tag_class.as_str(), "weap" | "eqip" | "itmc") {
                return invalid("Only weapons, equipment and item collections can use pickup mode filters.");
            }
            if !valid_pickup_modes(modes) {
                return invalid(format!("Choose one to four distinct pickup modes or all modes for '{}'.", p.name));
            }
        }
        if matches!(p.hmv_physics, Some(HmvPhysics::Fixed | HmvPhysics::Phased))
            && (!["scen", "weap", "eqip", "vehi", "mach", "ctrl"].contains(&p.tag_class.as_str())
                || p.tag_id.is_none()
                || p.source_sha256.is_none()
                || p.published_asset_id.is_some()
                || p.native_name.is_some()
                || p.transport_signals == Some(true))
        {
            return invalid("Fixed and Phased HMV placements need an ordinary object from an exact base map");
        }
        if portable && p.source_project_id.is_some() {
            return invalid("Portable source must not contain a local library identity");
        }
        if !portable && p.source_project_id.is_some() != p.source_sha256.is_some() {
            return invalid("Imported asset provenance needs both project ID and source SHA-256");
        }
        if portable && p.source_sha256.is_some() && p.tag_id.is_none() {
            return invalid("A portable source reference requires an exact native tag identity");
        }
        if let Some(id) = &p.source_project_id {
            uuid::Uuid::parse_str(id)
                .map_err(|_| SparkError::Invalid("Invalid source project UUID".into()))?;
        }
        if let Some(sha) = &p.source_sha256 {
            if sha.len() != 64 || !sha.bytes().all(|b| b.is_ascii_hexdigit()) {
                return invalid("Invalid source asset SHA-256");
            }
        }
    }
    for s in &doc.spawns {
        if !finite(&s.position)
            || !finite(&[s.facing])
            || !(-1..=15).contains(&s.team)
            || s.game_modes.is_empty()
            || s.game_modes.len() > 4
            || s.game_modes.iter().any(|s| !mode(s) && s != "allGames")
        {
            return invalid("Invalid player spawn position, team or game modes");
        }
    }
    for o in &doc.objectives {
        if !finite(&o.position)
            || !finite(&[o.facing])
            || !(-1..=15).contains(&o.team)
            || !["ctfFlag", "hill", "oddball", "raceCheckpoint", "raceVehicle", "teleportFrom", "teleportTo"].contains(&o.kind.as_str())
        {
            return invalid("Invalid objective kind, position or team");
        }
    }
    Ok(())
}
pub fn create_arena(name: &str, template: &str) -> Result<QuickForgeDocument> {
    if ![
        "smallIndoorArena",
        "sealedArena", // Original Phase 3 API name; retain descriptor/client compatibility.
        "emptyArena",
        "vrCampaign",
        "symmetricalCtfArena",
        "guiltySparkTestArena",
        "vehicleCombatArena",
        "customBlank",
        "firefightArena",
        "zombieArena",
    ]
    .contains(&template)
    {
        return invalid("Unsupported QuickForge template");
    }
    let mut doc = QuickForgeDocument {
        workshop: None,
        native: None,
        logic: None,
        schema_version: 1,
        name: name.into(),
        template: template.into(),
        runtime_id: RuntimeId::MccSteam,
        game_mode: "slayer".into(),
        starting_profile: None,
        campaign_encounters: vec![],
        geometry: vec![],
        materials: vec![ForgeMaterial {
            id: "surface".into(),
            name: "quickforge_surface".into(),
            shader_path: None,
            color: [0.25, 0.38, 0.48],
        }],
        placements: vec![],
        spawns: vec![],
        objectives: vec![],
        sky_path: None,
        environment: None,
        native_lighting:None,
        build_quality: draft(),
    };
    if ["customBlank", "blank"].contains(&template) {
        validate_document(&doc)?;
        return Ok(doc);
    }
    let (width, depth) = if template.to_ascii_lowercase().contains("vehicle") {
        (40.0, 48.0)
    } else {
        (24.0, 32.0)
    };
    let brush = |id: &str, name: &str, kind, position, dimensions| ForgeBrush {
        id: id.into(),
        name: name.into(),
        kind,
        position,
        rotation: [0.; 3],
        dimensions,
        material_id: "surface".into(),
        visible: true,
        locked: false,
        steps: 4,
        heights: vec![],
        terrain_materials: vec![],
    };
    doc.geometry.push(brush(
        "arena-room",
        "Arena shell",
        BrushKind::Room,
        [0., 0., 4.],
        [width, depth, 8.],
    ));
    if !["emptyArena", "empty"].contains(&template) {
        doc.geometry.push(brush(
            "ramp",
            "Central ramp",
            BrushKind::Ramp,
            [0., 2., 1.02],
            [3., 6., 2.],
        ));
        for (i, [x, y]) in [[-5., -4.], [5., 4.], [-5., 7.], [5., -7.]]
            .into_iter()
            .enumerate()
        {
            doc.geometry.push(brush(
                &format!("cover-{i}"),
                &format!("Cover {}", i + 1),
                BrushKind::Box,
                [x, y, 0.77],
                [2., 2., 1.5],
            ));
        }
    }
    for (i, [x, y]) in [
        [-width / 3., -depth / 3.],
        [width / 3., depth / 3.],
        [-width / 3., depth / 3.],
        [width / 3., -depth / 3.],
    ]
    .into_iter()
    .enumerate()
    {
        doc.spawns.push(ForgeSpawn {
            id: format!("spawn-{i}"),
            name: format!("Player start {}", i + 1),
            position: [x, y, 0.1],
            facing: if y < 0. {
                std::f32::consts::FRAC_PI_2
            } else {
                -std::f32::consts::FRAC_PI_2
            },
            team: (i % 2) as i16,
            game_modes: vec!["slayer".into()],
            visible: true,
            locked: false,
        });
    }
    if template.to_ascii_lowercase().contains("ctf") {
        doc.game_mode = "ctf".into();
        for s in &mut doc.spawns {
            s.game_modes = vec!["ctf".into()];
            s.team = if s.position[1] < 0. { 0 } else { 1 };
        }
        for (team, y) in [(0, -depth / 3.), (1, depth / 3.)] {
            doc.objectives.push(ForgeObjective {
                id: format!("flag-{team}"),
                name: format!("Team {team} flag"),
                kind: "ctfFlag".into(),
                position: [0., y, 0.1],
                facing: 0.,
                team,
                sequence: 0,
                visible: true,
                locked: false,
            });
        }
    } else if template == "guiltySparkTestArena" {
        // A direct native call (without a wizard-supplied target) should not
        // silently default this classic Halo CE scenario QA map to MCC.
        doc.runtime_id = RuntimeId::HaloCustomEdition;
        // Source-only, original geometry regression arena for every stock H1
        // multiplayer game mode. Halo Tool, correct source tags, and an actual
        // live engine test are still required before calling it playable.
        // Bungie's Halo PC editing guidance recommends 16 player starts per
        // team. This is an authoring capacity target, not game/clearance proof.
        // Preserve broad separation and avoid the arena's ramp / cover bounds.
        doc.spawns.clear();
        for (team, row_y) in [(0_i16, [-12.0_f32, -9.0, -6.0, -3.0]),
                              (1_i16, [3.0_f32, 6.0, 9.0, 12.0])] {
            for (row, y) in row_y.into_iter().enumerate() {
                for (column, x) in [-9.0_f32, -3.0, 3.0, 9.0].into_iter().enumerate() {
                    let index = row * 4 + column;
                    doc.spawns.push(ForgeSpawn {
                        id: format!("test-start-team-{team}-{index}"),
                        name: format!("Team {team} start {}", index + 1),
                        position: [x, y, 0.1],
                        facing: if team == 0 { std::f32::consts::FRAC_PI_2 }
                                else { -std::f32::consts::FRAC_PI_2 },
                        team,
                        game_modes: vec!["allGames".into()],
                        visible: true,
                        locked: false,
                    });
                }
            }
        }
        let mark = |id: &str, kind: &str, position: [f32; 3], usage: i16, sequence: u16| ForgeObjective {
            id: id.into(), name: id.replace('-', " "), kind: kind.into(), position,
            facing: 0., team: usage, sequence, visible: true, locked: false,
        };
        doc.objectives.push(mark("test-ctf-red", "ctfFlag", [0., -10.5, 0.15], 0, 0));
        doc.objectives.push(mark("test-ctf-blue", "ctfFlag", [0., 10.5, 0.15], 1, 0));
        // Two separate 4-corner convex hills also allow a Crazy King test.
        // Do NOT create a 2-marker hill: it can crash Halo CE Standalone.
        for (hill, cy) in [(0_i16, -3_f32), (1_i16, 8_f32)] {
            for (corner, (x,y)) in [(-1.5_f32,-1.5_f32),(1.5,-1.5),(1.5,1.5),(-1.5,1.5)].into_iter().enumerate() {
                doc.objectives.push(mark(&format!("test-hill-{hill}-{corner}"),"hill",[x,cy+y,0.15],hill,corner as u16));
            }
        }
        doc.objectives.push(mark("test-oddball-0", "oddball", [0.,-7.,0.15], 0, 0));
        for (i, (x,y)) in [(-8_f32,-8_f32),(-8.,8.),(8.,8.),(8.,-8.)].into_iter().enumerate() {
            doc.objectives.push(mark(&format!("test-race-{i}"),"raceCheckpoint",[x,y,0.15],0,i as u16));
        }
        // Race vehicle START flags are not the same thing as resolved vehicle
        // palette/tag data. No vehicle objects or licensed assets are shipped.
        for (i, (x,y)) in [(-8_f32,-10_f32),(-6.,-10.),(6.,10.),(8.,10.)].into_iter().enumerate() {
            doc.objectives.push(mark(&format!("test-race-vehicle-{i}"),"raceVehicle",[x,y,0.15],i as i16,0));
        }
        doc.objectives.push(mark("test-teleport-in", "teleportFrom", [-9.,0.,0.15], 0, 0));
        doc.objectives.push(mark("test-teleport-out", "teleportTo", [9.,0.,0.15], 0, 0));
        // Deliberately no stock-game asset or fake vehicle: real placements
        // must come from a provenance-checked user-owned Halo tag extraction.
    } else if template.to_ascii_lowercase().contains("firefight")
        || template.to_ascii_lowercase().contains("zombie")
    {
        doc.game_mode = if template.to_ascii_lowercase().contains("zombie") {
            "zombie"
        } else {
            "firefight"
        }
        .into();
        for s in &mut doc.spawns {
            s.game_modes = vec![doc.game_mode.clone()];
            s.team = 0;
        }
    }
    if template == "vrCampaign" {
        doc.game_mode = "campaign".into();
        // Use the same editable tag references as the native Workshop fixture.
        // The selected kit must still resolve them during compilation.
        doc.sky_path = Some("levels/test/bloodgulch/bloodgulch".into());
        doc.materials[0].name = "example_tutorial_metal_floor".into();
        doc.materials[0].shader_path =
            Some("levels/test/tutorial/shaders/example_tutorial_metal_floor".into());
        doc.starting_profile = Some(crate::firefight::NativePlayerProfile {
            primary_weapon: "weapons/pistol/pistol".into(),
            primary_loaded: 12,
            primary_reserved: 60,
            secondary_weapon: None,
            secondary_loaded: 0,
            secondary_reserved: 0,
            health: 1.0,
            shields: 1.0,
            fragmentation_grenades: 2,
            plasma_grenades: 0,
        });
        // Forerunner can select any eligible solo start. All four players
        // should face the same approach, even when entering alone.
        let [x, y, z] = doc.spawns[0].position;
        for (i, spawn) in doc.spawns.iter_mut().enumerate() {
            spawn.position = [x + (i as f32 - 1.5) * 0.9, y, z];
            spawn.facing = std::f32::consts::FRAC_PI_2;
            spawn.game_modes = vec!["campaign".into()];
            spawn.team = 0;
        }
    }
    validate_document(&doc)?;
    Ok(doc)
}

fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn rotate_axis(mut p: [f32; 3], axis: usize, angle: f32) -> [f32; 3] {
    let (a, b) = match axis {
        0 => (1, 2),
        1 => (2, 0),
        _ => (0, 1),
    };
    let (s, c) = angle.sin_cos();
    let x = p[a];
    p[a] = c * x - s * p[b];
    p[b] = s * x + c * p[b];
    p
}
fn transform(p: [f32; 3], b: &ForgeBrush) -> [f32; 3] {
    let mut v = p;
    for axis in (0..3).rev() {
        v = rotate_axis(v, axis, b.rotation[axis]);
    }
    for (i, x) in v.iter_mut().enumerate() {
        *x += b.position[i];
    }
    v
}
fn local(p: [f32; 3], b: &ForgeBrush) -> [f32; 3] {
    let mut v = sub(p, b.position);
    for axis in 0..3 {
        v = rotate_axis(v, axis, -b.rotation[axis]);
    }
    v
}
type Tri = [[f32; 3]; 3];
fn quad(out: &mut Vec<Tri>, vertices: &[[f32; 3]], q: [usize; 4]) {
    out.push([vertices[q[0]], vertices[q[1]], vertices[q[2]]]);
    out.push([vertices[q[0]], vertices[q[2]], vertices[q[3]]]);
}
// Geometry source primitives: each primitive forms a closed, oriented shell.
// Terrain edits adjust its top grid, with bottom and perimeter walls rebuilt.
// Tunnel is a hollow annulus with a traversable void at each end; the solid
// ring is manifold, but it is NOT unioned to another BSP or assigned portals.
fn quad_pts(out: &mut Vec<Tri>, a:[f32;3], c:[f32;3], d:[f32;3], e:[f32;3]) {
    quad(out, &[a,c,d,e], [0,1,2,3]);
}
fn terrain_point(b: &ForgeBrush, i: usize, j: usize, top: bool) -> [f32; 3] {
    let n=b.steps as usize;
    let [x,y,z]=b.dimensions.map(|v|v*0.5);
    let dx=i as f32/n as f32;
    let dy=j as f32/n as f32;
    let height = if top { z + b.heights.get(j*(n+1)+i).copied().unwrap_or(0.) } else { -z };
    [-x+2.*x*dx,-y+2.*y*dy,height]
}
fn terrain_tris(b:&ForgeBrush, out:&mut Vec<Tri>, joined:[bool;4]) {
    let n=b.steps as usize;
    let top=|i,j| terrain_point(b,i,j,true);
    let bottom=|i,j| terrain_point(b,i,j,false);
    for j in 0..n { for i in 0..n {
        quad_pts(out,top(i,j),top(i+1,j),top(i+1,j+1),top(i,j+1));
        quad_pts(out,bottom(i,j),bottom(i,j+1),bottom(i+1,j+1),bottom(i+1,j));
    }}
    for i in 0..n {
        if !joined[2] {quad_pts(out,bottom(i,0),bottom(i+1,0),top(i+1,0),top(i,0));}
        if !joined[3] {quad_pts(out,top(i,n),top(i+1,n),bottom(i+1,n),bottom(i,n));}
    }
    for j in 0..n {
        if !joined[0] {quad_pts(out,top(0,j),top(0,j+1),bottom(0,j+1),bottom(0,j));}
        if !joined[1] {quad_pts(out,bottom(n,j),bottom(n,j+1),top(n,j+1),top(n,j));}
    }
}
fn cave_ring_vertex(b:&ForgeBrush,i:usize,far:bool,inner:bool)->[f32;3] {
    let n=b.steps as usize;
    let [x,y,z]=b.dimensions.map(|v|v*0.5);
    let a=(i%n) as f32*std::f32::consts::TAU/n as f32;
    let ratio=if inner {0.75}else{1.};
    [x*ratio*a.cos(),if far {y} else {-y},z*ratio*a.sin()]
}
fn cave_tunnel_tris(b:&ForgeBrush,out:&mut Vec<Tri>,joined:[bool;2]) {
    let n=b.steps as usize;
    let ring=|i,far,inner|cave_ring_vertex(b,i,far,inner);
    for i in 0..n {
        let j=(i+1)%n;
        quad_pts(out,ring(i,false,false),ring(i,true,false),ring(j,true,false),ring(j,false,false));
        quad_pts(out,ring(j,false,true),ring(j,true,true),ring(i,true,true),ring(i,false,true));
        if !joined[0] {quad_pts(out,ring(i,false,false),ring(j,false,false),ring(j,false,true),ring(i,false,true));}
        if !joined[1] {quad_pts(out,ring(j,true,false),ring(i,true,false),ring(i,true,true),ring(j,true,true));}
    }
}
fn brush_triangles_with_joins(b: &ForgeBrush, joined:[bool;2], terrain_joined:[bool;4]) -> Result<Vec<Tri>> {
    let [x, y, z] = b.dimensions.map(|v| v * 0.5);
    let mut out = vec![];
    if b.kind == BrushKind::Terrain {
        terrain_tris(b,&mut out,terrain_joined);
    } else if b.kind == BrushKind::CaveTunnel {
        cave_tunnel_tris(b,&mut out,joined);
    } else if b.kind == BrushKind::Ramp {
        let v = [
            [-x, -y, -z],
            [x, -y, -z],
            [x, y, -z],
            [-x, y, -z],
            [x, y, z],
            [-x, y, z],
        ];
        for q in [[0, 3, 2, 1], [0, 1, 4, 5], [3, 5, 4, 2]] {
            quad(&mut out, &v, q);
        }
        out.push([v[0], v[5], v[3]]);
        out.push([v[1], v[2], v[4]]);
    } else if b.kind == BrushKind::Stairs {
        let n = b.steps as usize;
        let mut polygon = vec![[-y, -z], [y, -z], [y, z]];
        for step in (1..=n).rev() {
            let py = -y + 2. * y * (step - 1) as f32 / n as f32;
            polygon.push([py, -z + 2. * z * step as f32 / n as f32]);
            if step > 1 {
                polygon.push([py, -z + 2. * z * (step - 1) as f32 / n as f32]);
            }
        }
        let side = triangulate_polygon(&polygon)?;
        for t in side {
            let a = t.map(|i| [-x, polygon[i][0], polygon[i][1]]);
            out.push([a[2], a[1], a[0]]);
            out.push(t.map(|i| [x, polygon[i][0], polygon[i][1]]));
        }
        for i in 0..polygon.len() {
            let j = (i + 1) % polygon.len();
            let v = [
                [-x, polygon[i][0], polygon[i][1]],
                [-x, polygon[j][0], polygon[j][1]],
                [x, polygon[j][0], polygon[j][1]],
                [x, polygon[i][0], polygon[i][1]],
            ];
            quad(&mut out, &v, [0, 1, 2, 3]);
        }
    } else {
        let v = [
            [-x, -y, -z],
            [x, -y, -z],
            [x, y, -z],
            [-x, y, -z],
            [-x, -y, z],
            [x, -y, z],
            [x, y, z],
            [-x, y, z],
        ];
        for q in [
            [0, 3, 2, 1],
            [4, 5, 6, 7],
            [0, 1, 5, 4],
            [1, 2, 6, 5],
            [2, 3, 7, 6],
            [3, 0, 4, 7],
        ] {
            quad(&mut out, &v, q);
        }
        if b.kind == BrushKind::Room {
            for t in &mut out {
                t.swap(0, 2);
            }
        }
    }
    for t in &mut out {
        for p in t {
            *p = transform(*p, b);
        }
    }
    Ok(out)
}
fn triangulate_polygon(p: &[[f32; 2]]) -> Result<Vec<[usize; 3]>> {
    fn area(a: [f32; 2], b: [f32; 2], c: [f32; 2]) -> f32 {
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    }
    let mut active: Vec<_> = (0..p.len()).collect();
    let mut triangles = vec![];
    while active.len() > 3 {
        let mut found = None;
        for i in 0..active.len() {
            let a = active[(i + active.len() - 1) % active.len()];
            let b = active[i];
            let c = active[(i + 1) % active.len()];
            if area(p[a], p[b], p[c]) <= 1e-7 {
                continue;
            }
            if active.iter().copied().any(|j| {
                j != a
                    && j != b
                    && j != c
                    && area(p[a], p[b], p[j]) >= -1e-7
                    && area(p[b], p[c], p[j]) >= -1e-7
                    && area(p[c], p[a], p[j]) >= -1e-7
            }) {
                continue;
            }
            found = Some((i, [a, b, c]));
            break;
        }
        let (i, t) = found.ok_or_else(|| {
            SparkError::Invalid("Stair cross-section could not be triangulated".into())
        })?;
        triangles.push(t);
        active.remove(i);
    }
    triangles.push([active[0], active[1], active[2]]);
    Ok(triangles)
}
// Connect only exact, oppositely facing polygonal tunnel rims. This welds
// source triangles at a shared seam by removing their duplicate annular caps.
// It does NOT cut openings in imported BSPs/rooms or create Halo PVS, portals,
// navigation or collision tags. Uncertain, overlapping, or T-junction seams
// are deliberately left unmerged and subsequently rejected by validation.
fn brush_triangles(b: &ForgeBrush) -> Result<Vec<Tri>> {
    brush_triangles_with_joins(b,[false,false],[false;4])
}
#[derive(Clone)]
struct TunnelEnd {
    brush:usize,
    end:usize, // 0=near, 1=far
    center:[f32;3],
    outward:[f32;3],
    outer:Vec<[f32;3]>,
    inner:Vec<[f32;3]>,
}
fn tunnel_end(b:&ForgeBrush,brush:usize,end:usize)->TunnelEnd {
    let far=end==1;
    let sign=if far {1.} else {-1.};
    let center=transform([0.,sign*b.dimensions[1]*0.5,0.],b);
    let world_direction=transform([0.,sign,0.],b);
    let outward=sub(world_direction,b.position);
    let world_ring=|inner|(0..b.steps as usize)
        .map(|i|transform(cave_ring_vertex(b,i,far,inner),b)).collect();
    TunnelEnd{brush,end,center,outward,outer:world_ring(false),inner:world_ring(true)}
}

// Equal rotated rims can round to neighboring floating-point buckets. Match
// unique actual vertices, within source precision, before removing any cap.
fn match_cave_ring(left:&[[f32;3]],right:&[[f32;3]])->Option<Vec<usize>> {
    if left.len()!=right.len(){return None;}
    let mut used=vec![false;right.len()];
    left.iter().map(|&point|{
        let mut matches=right.iter().enumerate().filter(|(_,candidate)|{
            let delta=sub(point,**candidate);
            dot(delta,delta)<=4e-12
        });
        let (index,_)=matches.next()?;
        if matches.next().is_some() || used[index]{return None;}
        used[index]=true;
        Some(index)
    }).collect()
}
fn tunnel_weld_pairs(doc:&QuickForgeDocument)->Vec<(usize,usize,usize,usize)> {
    let mut ports=vec![];
    for (i,b) in doc.geometry.iter().enumerate() {
        if b.kind==BrushKind::CaveTunnel {
            ports.push(tunnel_end(b,i,0));ports.push(tunnel_end(b,i,1));
        }
    }
    let mut possible=vec![vec![];ports.len()];
    for i in 0..ports.len() {
        for j in i+1..ports.len() {
            let a=&ports[i];let b=&ports[j];
            if a.brush==b.brush {continue;}
            let delta=sub(a.center,b.center);
            if dot(delta,delta)>0.000001 {continue;}
            if dot(a.outward,b.outward)>-0.9999 {continue;}
            if match_cave_ring(&a.outer,&b.outer).is_none() || match_cave_ring(&a.inner,&b.inner).is_none(){continue;}
            possible[i].push(j);possible[j].push(i);
        }
    }
    // Exactly one counterpart on each side. Ambiguous 3-way joints must not
    // be silently merged: they would create non-manifold BSP geometry.
    let mut pairs=vec![];
    for i in 0..ports.len() {
        if possible[i].len()!=1 {continue;}
        let j=possible[i][0];
        if i>=j || possible[j].len()!=1 || possible[j][0]!=i {continue;}
        pairs.push((ports[i].brush,ports[i].end,ports[j].brush,ports[j].end));
    }
    pairs
}
// Compare horizontal edges in world space. Sample order is increasing local
// Y on X sides, increasing local X on Y sides, regardless of the outward normal.
const TERRAIN_EDGE_EPS: f64 = 0.0001;
type TerrainXY = [f64; 2];
struct TerrainSide {
    start: TerrainXY,
    end: TerrainXY,
    outward: TerrainXY,
}
fn terrain_offset(a: TerrainXY, b: TerrainXY) -> TerrainXY {
    [a[0] - b[0], a[1] - b[1]]
}
fn terrain_dot(a: TerrainXY, b: TerrainXY) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}
fn terrain_sides(b: &ForgeBrush) -> Option<[TerrainSide; 4]> {
    if b.kind != BrushKind::Terrain || b.rotation[0] != 0. || b.rotation[1] != 0. {
        return None;
    }
    let (sin, cos) = f64::from(b.rotation[2]).sin_cos();
    let axes = [[cos, sin], [-sin, cos]];
    Some(std::array::from_fn(|side| {
        let axis = side / 2;
        let sign = if side % 2 == 0 { -1. } else { 1. };
        let outward = axes[axis].map(|x| sign * x);
        let endpoint = |dir: f64| std::array::from_fn(|i|
            f64::from(b.position[i]) + outward[i] * f64::from(b.dimensions[axis]) * 0.5
                + dir * axes[1-axis][i] * f64::from(b.dimensions[1-axis]) * 0.5
        );
        TerrainSide { start: endpoint(-1.), end: endpoint(1.), outward }
    }))
}

enum TerrainContact {
    Partial,
    Full { reversed: bool },
}
impl TerrainSide {
    fn contact(&self, other: &Self) -> Option<TerrainContact> {
        if terrain_dot(self.outward, other.outward) > -0.999999 { return None; }
        let near = |a, b| {
            let v = terrain_offset(a, b);
            terrain_dot(v, v) <= TERRAIN_EDGE_EPS.powi(2)
        };
        if near(self.start, other.start) && near(self.end, other.end) { return Some(TerrainContact::Full { reversed: false }); }
        if near(self.start, other.end) && near(self.end, other.start) { return Some(TerrainContact::Full { reversed: true }); }
        let offsets = [other.start, other.end].map(|p| terrain_offset(p, self.start));
        if offsets.iter().any(|&v| terrain_dot(v, self.outward).abs() > TERRAIN_EDGE_EPS) {
            return None;
        }
        let edge = terrain_offset(self.end, self.start);
        let length = terrain_dot(edge, edge).sqrt();
        let [u, v] = offsets.map(|p| terrain_dot(p, edge) / length);
        (u.max(v).min(length) - u.min(v).max(0.) > TERRAIN_EDGE_EPS).then_some(TerrainContact::Partial)
    }
}

fn terrain_grid(side: usize, n: usize, k: usize) -> (usize, usize) {
    match side { 0 => (0, k), 1 => (n, k), 2 => (k, 0), _ => (k, n) }
}

struct TerrainJoin {
    a: usize, sa: usize, b: usize, sb: usize, reversed: bool,
}
impl TerrainJoin {
    fn samples(&self, n: usize) -> impl Iterator<Item = ((usize, usize), (usize, usize))> + '_ {
        (0..=n).map(move |k| (
            terrain_grid(self.sa, n, k),
            terrain_grid(self.sb, n, if self.reversed { n - k } else { k }),
        ))
    }
}

fn terrain_weld_pairs(doc: &QuickForgeDocument) -> Vec<TerrainJoin> {
    let mut candidates = Vec::new();
    let mut counts = vec![[0usize; 4]; doc.geometry.len()];
    let tiles: Vec<_> = doc.geometry.iter().enumerate()
        .filter_map(|(i, b)| Some((i, b, terrain_sides(b)?))).collect();
    for (at, (i, a, left)) in tiles.iter().enumerate() {
        for (j, b, right) in &tiles[at + 1..] {
            if (a.dimensions[2]-b.dimensions[2]).abs() > 1e-5
                || (a.position[2]-b.position[2]).abs() > 1e-5 { continue; }
            for (sa, side) in left.iter().enumerate() {
                for (sb, other) in right.iter().enumerate() {
                    let Some(contact) = side.contact(other) else { continue };
                    counts[*i][sa] += 1;
                    counts[*j][sb] += 1;
                    let TerrainContact::Full { reversed } = contact else { continue };
                    if a.steps != b.steps || a.steps < 2 { continue; }
                    let join = TerrainJoin { a: *i, sa, b: *j, sb, reversed };
                    let n = a.steps as usize;
                    let h = |brush: &ForgeBrush, (x, y): (usize, usize)| {
                        brush.heights.get(y*(n+1)+x).copied().unwrap_or(0.)
                    };
                    if join.samples(n).all(|(u,v)| (h(a,u)-h(b,v)).abs() < 1e-5) {
                        candidates.push(join);
                    }
                }
            }
        }
    }
    candidates.retain(|p| counts[p.a][p.sa] == 1 && counts[p.b][p.sb] == 1);
    candidates
}

// A corner can be shared by two, three or four tiles. Resolve the complete
// equivalence class before copying coordinates, independent of seam order.
type TerrainVertex = (usize, usize, usize);
fn terrain_root(parents: &BTreeMap<TerrainVertex, TerrainVertex>, mut v: TerrainVertex) -> TerrainVertex {
    while let Some(&parent) = parents.get(&v) { v = parent; }
    v
}
fn weld_terrain(
    doc: &QuickForgeDocument,
    vertices: &mut BTreeMap<usize, BTreeMap<[u32; 3], [f32; 3]>>,
) -> Vec<[bool; 4]> {
    let mut masks = vec![[false; 4]; doc.geometry.len()];
    let mut parents = BTreeMap::new();
    for join in terrain_weld_pairs(doc) {
        masks[join.a][join.sa] = true;
        masks[join.b][join.sb] = true;
        for ((x,y),(u,v)) in join.samples(doc.geometry[join.a].steps as usize) {
            let a = terrain_root(&parents, (join.a,x,y));
            let b = terrain_root(&parents, (join.b,u,v));
            if a != b { parents.insert(a.max(b), a.min(b)); }
        }
    }
    for &vertex in parents.keys() {
        let (tile, x, y) = vertex;
        let (root, u, v) = terrain_root(&parents, vertex);
        let from = &doc.geometry[tile];
        let to = &doc.geometry[root];
        for top in [true, false] {
            let key = transform(terrain_point(from,x,y,top), from).map(f32::to_bits);
            let point = transform(terrain_point(to,u,v,top), to);
            vertices.entry(tile).or_default().insert(key, point);
        }
    }
    masks
}

// A rotated rectangle can overlap its neighbor's world-axis bounding box
// even across a gap. Only excuse contact proven by an actual joined edge
// or a pair of perpendicular joins meeting at the same corner.
fn terrain_clear(a: &[TerrainSide; 4], b: &[TerrainSide; 4], joined: bool) -> bool {
    let limit = if joined { -2. * TERRAIN_EDGE_EPS } else { 0.001 };
    let separated = |left: &[TerrainSide; 4], right: &[TerrainSide; 4]| {
        left.iter().any(|edge| right[..2].iter().all(|side|
            [side.start, side.end].iter().all(|&p|
                terrain_dot(terrain_offset(p, edge.start), edge.outward) > limit
            )
        ))
    };
    separated(a,b) || separated(b,a)
}

pub fn preview_mesh(doc: &QuickForgeDocument) -> Result<ForgeMesh> {
    validate_document(doc)?;
    if doc.workshop.is_some() {return crate::bsp_workshop::mesh(doc);}
    let mut mesh = ForgeMesh {
        positions: vec![],
        normals: vec![],
        uvs: vec![],
        indices: vec![],
        parts: vec![],
    };
    let pairs=tunnel_weld_pairs(doc);
    let mut masks=vec![[false,false];doc.geometry.len()];
    let mut welded_vertices:BTreeMap<usize,BTreeMap<[u32;3],[f32;3]>>=BTreeMap::new();
    for (a,ea,b,eb) in pairs {
        let (left,right)=(tunnel_end(&doc.geometry[a],a,ea),tunnel_end(&doc.geometry[b],b,eb));
        for (from,to) in [(&left.outer,&right.outer),(&left.inner,&right.inner)] {
            let matched=match_cave_ring(from,to).ok_or_else(||SparkError::Invalid("Mismatched cave rim".into()))?;
            for (&point,index) in from.iter().zip(matched) {
                welded_vertices.entry(b).or_default().insert(to[index].map(f32::to_bits),point);
            }
        }
        masks[a][ea]=true;
        masks[b][eb]=true;
    }
    let terrain_masks = weld_terrain(doc, &mut welded_vertices);
    for (brush_index,b) in doc.geometry.iter().enumerate() {
        let start = mesh.indices.len();
        let welds=welded_vertices.get(&brush_index);
        let mut painted = BTreeMap::<&str, Vec<u32>>::new();
        for (triangle, mut tri) in brush_triangles_with_joins(b,masks[brush_index],terrain_masks[brush_index])?.into_iter().enumerate() {
            if let Some(welds)=welds {
                for point in &mut tri {
                    if let Some(position)=welds.get(&point.map(f32::to_bits)){*point=*position;}
                }
            }
            // Painted indices are appended after the base part. Every triangle
            // still emits three vertices in its original order.
            if mesh.positions.len() / 9 >= MAX_TRIANGLES {
                return invalid("QuickForge mesh exceeds 32,000-triangle compilation budget");
            }
            let n = cross(sub(tri[1], tri[0]), sub(tri[2], tri[0]));
            let len = dot(n, n).sqrt();
            if len < 1e-8 {
                return invalid("Primitive generated a degenerate triangle");
            }
            let n = n.map(|v| v / len);
            let axis = (0..3)
                .max_by(|a, b| n[*a].abs().total_cmp(&n[*b].abs()))
                .unwrap();
            // terrain_tris emits two top triangles and two bottom triangles
            // per cell, then any remaining perimeter walls after the grid.
            let indices = match b.terrain_materials.get(triangle / 4) {
                Some(id) if triangle % 4 < 2 && !id.is_empty() && id != &b.material_id =>
                    painted.entry(id.as_str()).or_default(),
                _ => &mut mesh.indices,
            };
            for v in tri {
                indices.push((mesh.positions.len() / 3) as u32);
                mesh.positions.extend(v);
                mesh.normals.extend(n);
                let uv = match axis {
                    0 => [v[1], v[2]],
                    1 => [v[0], v[2]],
                    _ => [v[0], v[1]],
                };
                mesh.uvs.extend(uv);
            }
        }
        mesh.parts.push(ForgeMeshPart {
            face_id: None,
            brush_id: b.id.clone(),
            material_id: b.material_id.clone(),
            index_start: start,
            index_count: mesh.indices.len() - start,
        });
        for (id, indices) in painted {
            mesh.parts.push(ForgeMeshPart {
                face_id: None,
                brush_id: b.id.clone(),
                material_id: id.into(),
                index_start: mesh.indices.len(),
                index_count: indices.len(),
            });
            mesh.indices.extend(indices);
        }
    }
    Ok(mesh)
}
fn issue(code: &str, message: impl Into<String>, brush_ids: Vec<String>) -> GeometryIssue {
    GeometryIssue {
        severity: "error".into(),
        code: code.into(),
        message: message.into(),
        brush_ids,
        triangle_indices: vec![],
    }
}
pub fn validate_mesh(mesh: &ForgeMesh) -> Vec<GeometryIssue> {
    let mut issues = vec![];
    let count = mesh.positions.len() / 3;
    if !mesh.positions.len().is_multiple_of(3)
        || mesh.normals.len() != mesh.positions.len()
        || mesh.uvs.len() != count * 2
        || !mesh.indices.len().is_multiple_of(3)
        || mesh.indices.len() / 3 > MAX_TRIANGLES
    {
        issues.push(issue(
            "MESH_LAYOUT",
            "Mesh array lengths or complexity are invalid",
            vec![],
        ));
        return issues;
    }
    if mesh
        .positions
        .iter()
        .chain(mesh.normals.iter())
        .chain(mesh.uvs.iter())
        .any(|v| !v.is_finite() || v.abs() > 2048.)
    {
        issues.push(issue(
            "MESH_BOUNDS",
            "Mesh has non-finite or unsupported coordinates",
            vec![],
        ));
        return issues;
    }
    type Point = (i64, i64, i64);
    let point = |i: usize| -> Point {
        let a = &mesh.positions[i * 3..i * 3 + 3];
        (
            (a[0] as f64 * 1e6).round() as i64,
            (a[1] as f64 * 1e6).round() as i64,
            (a[2] as f64 * 1e6).round() as i64,
        )
    };
    let mut edges: BTreeMap<(Point, Point), (usize, i32)> = BTreeMap::new();
    // QuickForge duplicates vertices across flat-shaded triangles. Detect
    // duplicate collidable faces by *quantized world coordinates*, not indices:
    // opposite winding alone cannot make two coincident triangles safe.
    let mut faces: BTreeMap<[Point; 3], usize> = BTreeMap::new();
    for (ti, t) in mesh.indices.as_chunks::<3>().0.iter().enumerate() {
        if t.iter().any(|i| *i as usize >= count) {
            let mut e = issue(
                "INVALID_INDEX",
                "Triangle references a missing vertex",
                vec![],
            );
            e.triangle_indices.push(ti);
            issues.push(e);
            continue;
        }
        let mut face = [point(t[0] as usize), point(t[1] as usize), point(t[2] as usize)];
        face.sort();
        if let Some(previous) = faces.insert(face, ti) {
            let mut e = issue(
                "DUPLICATE_COLLISION_FACE",
                "Two source faces occupy the same triangle; remove the duplicate before exporting Halo BSP collision",
                vec![],
            );
            e.triangle_indices.extend([previous, ti]);
            issues.push(e);
        }
        let a: [f32; 3] = mesh.positions[t[0] as usize * 3..t[0] as usize * 3 + 3]
            .try_into()
            .unwrap();
        let b: [f32; 3] = mesh.positions[t[1] as usize * 3..t[1] as usize * 3 + 3]
            .try_into()
            .unwrap();
        let c: [f32; 3] = mesh.positions[t[2] as usize * 3..t[2] as usize * 3 + 3]
            .try_into()
            .unwrap();
        let n = cross(sub(b, a), sub(c, a));
        if dot(n, n) < 1e-10 {
            let mut e = issue(
                "DEGENERATE_TRIANGLE",
                "Triangle has zero or negligible area",
                vec![],
            );
            e.triangle_indices.push(ti);
            issues.push(e);
        }
        for index in t {
            let normal: [f32; 3] = mesh.normals[*index as usize * 3..*index as usize * 3 + 3]
                .try_into()
                .unwrap();
            if (dot(normal, normal) - 1.).abs() > 0.01 || dot(normal, n) <= 0. {
                let mut e = issue(
                    "INVALID_NORMAL",
                    "Vertex normal disagrees with face winding",
                    vec![],
                );
                e.triangle_indices.push(ti);
                issues.push(e);
                break;
            }
        }
        for (i, j) in [(0, 1), (1, 2), (2, 0)] {
            let a = point(t[i] as usize);
            let b = point(t[j] as usize);
            let (key, dir) = if a < b { ((a, b), 1) } else { ((b, a), -1) };
            let entry = edges.entry(key).or_default();
            entry.0 += 1;
            entry.1 += dir;
        }
    }
    let open = edges.values().filter(|(n, _)| *n == 1).count();
    let nonmanifold = edges
        .values()
        .filter(|(n, d)| *n > 2 || (*n == 2 && *d != 0))
        .count();
    if open > 0 {
        issues.push(issue(
            "OPEN_EDGES",
            format!("{open} boundary edges leave the geometry unsealed"),
            vec![],
        ));
    }
    if nonmanifold > 0 {
        issues.push(issue(
            "NON_MANIFOLD",
            format!("{nonmanifold} edges have overlapping faces or inconsistent winding"),
            vec![],
        ));
    }
    issues
}
// Item origins need a point test, not the player-sized clearance envelope.
fn placement_inside_solid(position: [f32; 3], brush: &ForgeBrush) -> bool {
    if matches!(brush.kind, BrushKind::Room | BrushKind::CaveTunnel) {
        return false;
    }
    let p = local(position, brush);
    let [x, y, z] = brush.dimensions.map(|v| v * 0.5);
    if p[0].abs() >= x || p[1].abs() >= y || p[2] <= -z {
        return false;
    }
    let top = match brush.kind {
        BrushKind::Ramp => p[1] / y * z,
        BrushKind::Stairs => {
            let count = brush.steps as f32;
            let step = ((p[1] + y) / (2. * y) * count).ceil();
            -z + 2. * z * step / count
        }
        BrushKind::Terrain => terrain_support(brush, p).1.unwrap_or(-z),
        _ => z,
    };
    p[2] < top - 0.001
}

fn scenario_issues(doc:&QuickForgeDocument)->Vec<GeometryIssue> {
    let mut issues=vec![];
    // Detect the same player start twice in a mode where both may become active.
    // The old direct scenario editors could leave an MP player waiting for a
    // clear spawn. Disjoint game-mode records are allowed at the same point.
    for (i,a) in doc.spawns.iter().enumerate() {
        for b in doc.spawns.iter().skip(i+1) {
            if !a.game_modes.iter().any(|mode| b.game_modes.contains(mode)) {continue;}
            let distance_sq=(0..3).map(|axis|(a.position[axis]-b.position[axis]).powi(2)).sum::<f32>();
            if distance_sq < 0.0025 {
                issues.push(issue("DUPLICATE_SPAWN_POSITION",
                    "Two simultaneously eligible player starts occupy the same position; separate them to prevent an obvious spawn-clearance risk",
                    vec![a.id.clone(),b.id.clone()]));
            } else if distance_sq < 1.0 {
                let mut warning=issue("CROWDED_SPAWNS",
                    "Two player starts are less than one unit apart; check player collision and clearance inside Halo",
                    vec![a.id.clone(),b.id.clone()]);
                warning.severity="warning".into();issues.push(warning);
            }
        }
    }
    // A single destination tag path cannot resolve to two different binary
    // source identities. Import requires an explicit conflict resolution.
    let mut tag_origins=std::collections::BTreeMap::<String,Option<String>>::new();
    for placed in &doc.placements {
        let key=format!("{}:{}",placed.tag_class.to_ascii_lowercase(),placed.tag_path.replace('/', "\\").to_ascii_lowercase());
        if let Some(previous)=tag_origins.get(&key) {
            if previous != &placed.source_sha256 {
                issues.push(issue("CONFLICTING_TAG_ORIGINS",
                    format!("Tag path '{}' is used with incompatible source identities",placed.tag_path),vec![placed.id.clone()]));
            }
        } else {tag_origins.insert(key,placed.source_sha256.clone());}
    }
    // Campaign source is independent of survival controllers; unprepared
    // Firefight/Zombie source keeps the existing arena/controller guards.
    let solo_round = doc.game_mode == "campaign" || crate::firefight::has_native_round_source(doc);
    if doc.spawns.len() < if solo_round { 1 } else { 4 } {
        issues.push(issue(
            "SPAWN_MINIMUM",
            if solo_round { "A native solo scenario needs at least one player start. In Level Editor, open Objects & gameplay → Inspector → Palette and place a Player start." }
            else { "A QuickForge arena needs at least four player starts" },
            vec![],
        ));
    }
    if doc.game_mode == "ctf" {
        for team in [0, 1] {
            if !doc.spawns.iter().any(|s| s.team == team)
                || !doc
                    .objectives
                    .iter()
                    .any(|o| o.kind == "ctfFlag" && o.team == team)
            {
                issues.push(issue(
                    "CTF_SETUP",
                    format!("CTF team {team} needs a player start and flag"),
                    vec![],
                ));
            }
        }
    }
    if doc.game_mode == "king" && doc.logic.as_ref().is_some_and(|logic|
        logic.handwritten_sources.iter().any(|s| s.filename == "gs_conquest.hsc"
            && s.content.lines().any(|line| line.trim() == "(script static boolean gs_conquest true)"))) {
        for (team, name) in [(0, "red"), (1, "blue")] {
            if !doc.spawns.iter().any(|s| s.team == team &&
                s.game_modes.iter().any(|m| m == "king" || m == "allGames")) {
                issues.push(issue("CONQUEST_TEAM_START",
                    format!("No {name} King start. In Creator Studio > Game modes, allow King at player starts and assign both teams."),
                    doc.spawns.iter().map(|s| s.id.clone()).collect()));
            }
        }
    }
    if doc.game_mode == "king" && !doc.objectives.iter().any(|o| o.kind == "hill") {
        issues.push(issue(
            "HILL_REQUIRED",
            "King of the Hill needs a hill objective",
            vec![],
        ));
    }
    if doc.game_mode == "oddball" && !doc.objectives.iter().any(|o| o.kind == "oddball") {
        issues.push(issue(
            "ODDBALL_REQUIRED",
            "Oddball needs a ball spawn",
            vec![],
        ));
    }
    if doc.game_mode == "race"
        && doc
            .objectives
            .iter()
            .filter(|o| o.kind == "raceCheckpoint")
            .count()
            < 2
    {
        issues.push(issue(
            "RACE_CHECKPOINTS",
            "Race needs at least two checkpoints",
            vec![],
        ));
    }
    for material in &doc.materials {
        if material.shader_path.is_none() && !crate::bsp_workshop::special_material(doc, &material.id) {
            let mut i = issue(
                "SHADER_UNRESOLVED",
                format!(
                    "Material '{}' needs an actual shader tag before compilation",
                    material.name
                ),
                vec![],
            );
            i.severity = "warning".into();
            issues.push(i);
        }
    }
    if native_scenario_type(doc) != 0 {
        for placement in &doc.placements {
            if ["weap", "eqip", "itmc"].contains(&placement.tag_class.as_str())
                && (placement.rotation[0].abs() > 0.00001 || placement.rotation[1].abs() > 0.00001)
            {
                let mut warning=issue("ITEM_FACING_ONLY","Multiplayer netgame equipment supports yaw only; remove pitch/roll before compilation",vec![placement.id.clone()]);
                warning.severity = "warning".into();
                issues.push(warning);
            }
        }
    }
    issues
}

// Sample the same SW-to-NE triangle diagonal as terrain_tris. The maximum
// under a player's footprint occurs at a clipped cell corner or where that
// diagonal meets the footprint. Only visit cells touched by the footprint.
fn terrain_support(b: &ForgeBrush, p: [f32; 3]) -> (f32, Option<f32>) {
    let n = b.steps as usize;
    let mut limits = [[0.; 3]; 2];
    for axis in 0..2 {
        for (slot, offset) in [-0.3, 0., 0.3].iter().enumerate() {
            limits[axis][slot] = (((p[axis] + offset) / b.dimensions[axis] + 0.5) * n as f32)
                .clamp(0., n as f32);
        }
    }
    let [lx, cx, hx] = limits[0];
    let [ly, cy, hy] = limits[1];
    let vertex = |i: usize, j: usize| b.heights.get(j * (n + 1) + i).copied().unwrap_or(0.);
    let mut highest = f32::NEG_INFINITY;
    let mut center = None;
    // Inverse yaw can put a point on a welded edge just outside either
    // source rectangle. The sample coordinates above clamp it to the rim.
    let inside = (0..2).all(|i| p[i].abs() <= b.dimensions[i] * 0.5 + TERRAIN_EDGE_EPS as f32);
    for j in (ly as usize).min(n-1)..=(hy as usize).min(n-1) {
        for i in (lx as usize).min(n-1)..=(hx as usize).min(n-1) {
            let [a, east, north, d] = [vertex(i,j), vertex(i+1,j), vertex(i,j+1), vertex(i+1,j+1)];
            let sample = |u: f32, v: f32| {
                b.dimensions[2] * 0.5 + a * (1. - u.max(v)) + d * u.min(v)
                    + east * (u-v).max(0.) + north * (v-u).max(0.)
            };
            let x = (lx - i as f32).max(0.);
            let y = (ly - j as f32).max(0.);
            let r = (hx - i as f32).min(1.);
            let t = (hy - j as f32).min(1.);
            for (u,v) in [(x,y),(x,t),(r,y),(r,t)] {
                highest = highest.max(sample(u,v));
            }
            let (low, high) = (x.max(y), r.min(t));
            if low <= high {
                highest = highest.max(sample(low,low)).max(sample(high,high));
            }
            if inside && i == (cx as usize).min(n-1) && j == (cy as usize).min(n-1) {
                center = Some(sample(cx - i as f32, cy - j as f32));
            }
        }
    }
    (highest, center)
}

fn spawn_in_room(p: [f32; 3], room: &ForgeBrush) -> bool {
    let p = local(p, room);
    p[0].abs() <= room.dimensions[0] * 0.5 - 0.5
        && p[1].abs() <= room.dimensions[1] * 0.5 - 0.5
        && p[2] >= -room.dimensions[2] * 0.5 + 0.01
        && p[2] <= room.dimensions[2] * 0.5 - 0.8
}

fn spawn_near(p: [f32; 3], solid: &ForgeBrush) -> bool {
    p[0].abs() < solid.dimensions[0] * 0.5 + 0.3
        && p[1].abs() < solid.dimensions[1] * 0.5 + 0.3
        && p[2] > -solid.dimensions[2] * 0.5 - 0.7
}

pub fn validate(doc: &QuickForgeDocument) -> Result<GeometryReport> {
    validate_document(doc)?;
    if doc.workshop.is_some() {
        let mut r=crate::bsp_workshop::report(doc)?;
        r.issues.extend(netgame_flag_issues(doc));
        r.issues.extend(scenario_issues(doc));
        r.valid=!r.issues.iter().any(|i|i.severity=="error");
        r.logic_preview=crate::native_logic::generate(doc)?;
        return Ok(r);
    }
    let mesh = preview_mesh(doc)?;
    let mut issues = validate_mesh(&mesh);
    issues.extend(netgame_flag_issues(doc));
    for item in &mut issues {
        for part in &mesh.parts {
            if item
                .triangle_indices
                .iter()
                .any(|t| *t * 3 >= part.index_start && *t * 3 < part.index_start + part.index_count)
                && !item.brush_ids.contains(&part.brush_id)
            {
                item.brush_ids.push(part.brush_id.clone());
            }
        }
    }
    let rooms: Vec<_> = doc
        .geometry
        .iter()
        .filter(|b| b.kind == BrushKind::Room)
        .collect();
    if rooms.len() != 1 {
        issues.push(issue("SEALED_ROOM_REQUIRED","The first BSP pipeline requires exactly one sealed Room shell; joined-room CSG is not implemented",rooms.iter().map(|b|b.id.clone()).collect()));
    }
    for b in &doc.geometry {
        if !doc.materials.iter().any(|m| m.id == b.material_id) {
            issues.push(issue(
                "MISSING_MATERIAL",
                format!("Brush '{}' has no matching material", b.name),
                vec![b.id.clone()],
            ));
        }
    }
    let mut terrain_start_heights = std::collections::BTreeMap::new();
    if let Some(room) = rooms.first() {
        for b in doc.geometry.iter().filter(|b| b.kind != BrushKind::Room) {
            if brush_triangles(b)?.iter().flatten().any(|v| {
                let p = local(*v, room);
                (0..3).any(|i| p[i].abs() >= room.dimensions[i] * 0.5 - 0.001)
            }) {
                issues.push(issue(
                    "BRUSH_OUTSIDE_ROOM",
                    "Solid brush touches or crosses the sealed shell; CSG welding is required",
                    vec![b.id.clone(), room.id.clone()],
                ));
            }
        }
        for spawn in &doc.spawns {
            if !spawn_in_room(spawn.position, room) {
                issues.push(issue("UNSAFE_SPAWN", format!("Spawn '{}' lacks room clearance", spawn.id),
                    vec![spawn.id.clone()]));
            }
            let mut support = f32::NEG_INFINITY;
            let mut center = None;
            let mut ambiguous = false;
            for solid in doc.geometry.iter().filter(|b| b.kind != BrushKind::Room) {
                let p = local(spawn.position, solid);
                if !spawn_near(p, solid) { continue; }
                let terrain = solid.kind == BrushKind::Terrain;
                let top = if terrain && solid.rotation[0] == 0. && solid.rotation[1] == 0. {
                    let (peak, floor) = terrain_support(solid, p);
                    support = support.max(peak + solid.position[2]);
                    if let Some(z) = floor {
                        let height = z + solid.position[2];
                        if let Some(previous) = center.replace(height) {
                            ambiguous |= (previous - height).abs() > 0.001;
                        }
                    }
                    peak
                } else if terrain {
                    ambiguous = true;
                    solid.dimensions[2] * 0.5 + solid.heights.iter().copied().fold(0., f32::max)
                } else {
                    solid.dimensions[2] * 0.5
                };
                if p[2] < top + 0.01 {
                    let message = if terrain {
                        format!("{} intersects {}. Move the start to clear ground or align it in the terrain Inspector.", spawn.name, solid.name)
                    } else {
                        format!("{} overlaps {}. Move the start clear of the solid.", spawn.name, solid.name)
                    };
                    issues.push(issue("SPAWN_SOLID_COLLISION", message,
                        vec![spawn.id.clone(), solid.id.clone()]));
                }
            }
            if let Some(z) = center.filter(|_| !spawn.locked && !ambiguous) {
                let mut proposed = spawn.position;
                proposed[2] = (z + 0.1).max(support + 0.02);
                // Avoid lifting a player over a cliff, across a platform, or into the ceiling.
                if (proposed[2] - spawn.position[2]).abs() < 0.001 || proposed[2] - z > 0.3
                    || !spawn_in_room(proposed, room) { continue; }
                let blocked = doc.geometry.iter().filter(|b| b.kind != BrushKind::Room).any(|b| {
                    let p = local(proposed, b);
                    if b.kind == BrushKind::Terrain {
                        if !spawn_near(p, b) { return false; }
                        return b.rotation[0] != 0. || b.rotation[1] != 0. || p[2] < terrain_support(b,p).0 + 0.01;
                    }
                    let before = local(spawn.position, b);
                    (0..3).all(|axis| {
                        let margin = if axis == 2 { 0.7 } else { 0.3 };
                        p[axis].max(before[axis]) > -b.dimensions[axis] * 0.5 - margin
                            && p[axis].min(before[axis]) < b.dimensions[axis] * 0.5 + if axis == 2 { 0.01 } else { margin }
                    })
                });
                if !blocked {
                    terrain_start_heights.insert(spawn.id.clone(), proposed[2]);
                }
            }
        }
        for item in doc.placements.iter().filter(|p| matches!(p.tag_class.as_str(), "weap" | "eqip" | "mach" | "ctrl")) {
            if let Some(solid) = doc.geometry.iter().find(|b| placement_inside_solid(item.position, b)) {
                let (code, advice) = match item.tag_class.as_str() {
                    "mach" => ("DEVICE_INSIDE_SOLID", "Move the machine to clear ground and check the path through it."),
                    "ctrl" => ("DEVICE_INSIDE_SOLID", "Move the switch to an exposed surface where players can reach it."),
                    _ => ("PICKUP_INSIDE_SOLID", "Move it above the surface or onto clear ground so players can reach it."),
                };
                let mut warning = issue(code,
                    format!("{} is inside {}. {advice}", item.name, solid.name),
                    vec![item.id.clone(), solid.id.clone()]);
                warning.severity = "warning".into();
                issues.push(warning);
            }
        }
        for p in doc
            .placements
            .iter()
            .map(|p| (&p.id, p.position))
            .chain(doc.objectives.iter().map(|p| (&p.id, p.position)))
        {
            let v = local(p.1, room);
            if (0..3).any(|i| v[i].abs() >= room.dimensions[i] * 0.5) {
                issues.push(issue(
                    "PLACEMENT_OUTSIDE_ROOM",
                    "Scenario element is outside the sealed space",
                    vec![p.0.clone()],
                ));
            }
        }
    }
    // Contact exemptions apply only to proven welds, not entire components.
    let welded=tunnel_weld_pairs(doc);
    let joined_terrain=terrain_weld_pairs(doc);
    // Two diagonal tiles can share the vertical corner of a welded L or grid.
    // A continuous pair of perpendicular seams proves the shared corner.
    // Mere proximity, or membership in a distant connected region, does not.
    let mut neighbors = vec![[None; 4]; doc.geometry.len()];
    let mut terrain_contacts = std::collections::HashSet::new();
    for &TerrainJoin {a, sa, b, sb, ..} in &joined_terrain {
        neighbors[a][sa] = Some(b);
        neighbors[b][sb] = Some(a);
        terrain_contacts.insert((a, b));
    }
    for sides in neighbors {
        for &x in sides[..2].iter().flatten() {
            for &y in sides[2..].iter().flatten() {
                terrain_contacts.insert((x.min(y), x.max(y)));
            }
        }
    }
    for &TerrainJoin {a,b,..} in &joined_terrain {
        let mut note=issue("TERRAIN_SOURCE_SEAM", "Matched sculpted terrain heightfield edges; removed duplicate internal walls from source mesh. Final Halo collision must be compiled/tested",vec![doc.geometry[a].id.clone(),doc.geometry[b].id.clone()]);
        note.severity="warning".into(); issues.push(note);
    }
    for &(a,_,b,_) in &welded {
        let mut note=issue("TUNNEL_SOURCE_SEAM", "Joined a matching cave seam in source geometry. Halo structure/portal/PVS/nav/collision still require compiler validation",vec![doc.geometry[a].id.clone(),doc.geometry[b].id.clone()]);
        note.severity="warning".into();issues.push(note);
    }
    let solid_indices: Vec<_> = doc.geometry.iter().enumerate()
        .filter_map(|(i, b)| (b.kind != BrushKind::Room).then_some(i)).collect();
    let solids: Vec<_> = solid_indices.iter().map(|&i| &doc.geometry[i]).collect();
    let footprints: Vec<_> = solids.iter().map(|b| terrain_sides(b)).collect();
    let mut bounds = vec![];
    for b in &solids {
        let mut lo = [f32::INFINITY; 3];
        let mut hi = [f32::NEG_INFINITY; 3];
        for v in brush_triangles(b)?.iter().flatten() {
            for i in 0..3 {
                lo[i] = lo[i].min(v[i]);
                hi[i] = hi[i].max(v[i]);
            }
        }
        bounds.push((lo, hi));
    }
    for i in 0..solids.len() {
        for j in i + 1..solids.len() {
            if (0..3).all(|axis| {
                bounds[i].0[axis] <= bounds[j].1[axis] + 0.001
                    && bounds[j].0[axis] <= bounds[i].1[axis] + 0.001
            }) {
                let joined_tunnel=welded.iter().any(|&(a,_,b,_)| {
                    (doc.geometry[a].id==solids[i].id && doc.geometry[b].id==solids[j].id)
                        || (doc.geometry[b].id==solids[i].id && doc.geometry[a].id==solids[j].id)
                });
                let joined_terrain_pair = terrain_contacts.contains(&(solid_indices[i], solid_indices[j]));
                let clear_terrain = match (&footprints[i], &footprints[j]) {
                    (Some(a), Some(b)) => terrain_clear(a, b, joined_terrain_pair),
                    _ => false,
                };
                // Matching cave rims prove a common plane, with the straight
                // extrusions on opposite sides. An angled seam can have
                // overlapping world-axis boxes even with zero shared volume.
                if !joined_tunnel && !clear_terrain {
                    issues.push(issue("BRUSH_OVERLAP","Solid brush bounds overlap or touch without a proven source seam. Separate unsupported brushes before BSP export",vec![solids[i].id.clone(),solids[j].id.clone()]));
                }
            }
        }
    }
    issues.extend(scenario_issues(doc));
    let valid = !issues.iter().any(|i| i.severity == "error");
    let mut roots=(0..doc.geometry.len()).collect::<Vec<_>>();
    for (a,b) in welded.iter().map(|&(a,_,b,_)| (a,b)).chain(joined_terrain.iter().map(|p| (p.a,p.b))) {
        let ra=roots[a];let rb=roots[b];
        for root in &mut roots {if *root==rb {*root=ra;}}
    }
    let components=roots.iter().collect::<std::collections::BTreeSet<_>>().len();
    Ok(GeometryReport {
        terrain_start_heights,
        logic_preview: crate::native_logic::generate(doc)?,
        valid,
        issues,
        vertices: mesh.positions.len() / 3,
        triangles: mesh.indices.len() / 3,
        closed_components: if valid { components } else { 0 },
        source_sha256: hash(doc)?,
    })
}

#[cfg(test)]
mod terrain_seams {
    use super::*;

    #[test]
    fn device_clearance_identifies_the_blocking_brush_and_clears_after_moving() {
        let mut doc = create_arena("Gate", "vrCampaign").unwrap();
        for class in ["mach","ctrl"] {
            doc.placements = vec![serde_json::from_value(serde_json::json!({
                "id":"gate","name":"Airlock","tagPath":"devices/door","tagClass":class,
                "position":[-1,0,0.1],"rotation":[0,0,0],"team":0,"respawnSeconds":0
            })).unwrap()];
            let report = validate(&doc).unwrap();
            let issue = report.issues.iter().find(|i|i.code=="DEVICE_INSIDE_SOLID").unwrap();
            assert_eq!(issue.severity,"warning");
            assert_eq!(issue.brush_ids,["gate","ramp"]);
            assert!(issue.message.contains("Airlock is inside Central ramp"));
            doc.placements[0].position=[-3.,0.,0.1];
            assert!(!validate(&doc).unwrap().issues.iter().any(|i|i.code=="DEVICE_INSIDE_SOLID"));
        }
    }

    #[test]
    fn pickup_clearance_follows_the_ramp_surface() {
        let doc = create_arena("Collection", "vrCampaign").unwrap();
        let ramp = doc.geometry.iter().find(|b| b.kind == BrushKind::Ramp).unwrap();
        assert!(placement_inside_solid([0., 0., 0.25], ramp));
        assert!(!placement_inside_solid([0., 0., 0.4], ramp));
        assert!(!placement_inside_solid([-3., 0., 0.12], ramp));
        assert!(!placement_inside_solid([0., 0., 0.25], &doc.geometry[0]));
    }

    const YAW: f32 = 0.47;
    fn tile(id: &str, x: f32, y: f32, width: f32, depth: f32) -> ForgeBrush {
        ForgeBrush {
            id: id.into(), name: id.into(), kind: BrushKind::Terrain,
            position: rotate_axis([x, y, 0.], 2, YAW), rotation: [0., 0., YAW],
            dimensions: [width, depth, 2.], material_id: "surface".into(),
            visible: true, locked: false, steps: 3, heights: vec![0.; 16],
            terrain_materials: vec![],
        }
    }
    fn pair() -> QuickForgeDocument {
        let mut doc = create_arena("Terrain seams", "emptyArena").unwrap();
        doc.geometry[0].position = [0.; 3];
        doc.geometry[0].dimensions = [64., 64., 20.];
        for start in &mut doc.spawns { start.position[2] = 6.; }
        let mut west = tile("west", -3., 0., 6., 8.);
        let mut east = tile("east", 5., 0., 10., 8.);
        east.rotation[2] += std::f32::consts::PI;
        for k in 0..4 {
            west.heights[4*k+3] = k as f32 * 0.125;
            east.heights[4*(3-k)+3] = west.heights[4*k+3];
        }
        doc.geometry.extend([west, east]);
        doc
    }

    fn exact_shell(doc: &QuickForgeDocument, seams: usize) {
        let report = validate(doc).unwrap();
        assert!(report.valid, "{:?}", report.issues);
        assert_eq!(report.closed_components, 2);
        assert_eq!(report.issues.iter().filter(|i| i.code == "TERRAIN_SOURCE_SEAM").count(), seams);
        let mesh = preview_mesh(doc).unwrap();
        let mut edges = BTreeMap::new();
        for tri in mesh.indices.chunks_exact(3) {
            let vertex = |i: usize| -> [u32; 3] {
                std::array::from_fn(|k| mesh.positions[tri[i] as usize * 3 + k].to_bits())
            };
            for i in 0..3 {
                let (a,b) = (vertex(i), vertex((i+1)%3));
                *edges.entry((a.min(b), a.max(b))).or_insert(0) += 1;
            }
        }
        assert!(edges.values().all(|&count| count == 2), "unwelded f32 edges");
        export_jms(doc).unwrap();
    }

    #[test]
    fn reversed_samples_and_unequal_rotated_depths_have_exact_top_and_bottom() {
        let mut doc = pair();
        doc.geometry[2].position[0] += 0.00004;
        exact_shell(&doc, 1);
        doc.spawns[0].position = [0., 0., 0.5];
        let report = validate(&doc).unwrap();
        assert!((report.terrain_start_heights[&doc.spawns[0].id] - 1.2875).abs() < 0.001);
        doc.geometry[2].heights.swap(3, 15);
        assert!(terrain_weld_pairs(&doc).is_empty());
        assert!(!validate(&doc).unwrap().valid);
    }

    #[test]
    fn rotated_grid_welds_corners_transitively_across_perpendicular_local_axes() {
        let mut doc = pair();
        doc.geometry.truncate(1);
        let mut ne = tile("ne", 5., 11., 14., 10.);
        ne.rotation[2] += std::f32::consts::FRAC_PI_2;
        ne.position[1] += 0.00003;
        doc.geometry.extend([
            tile("sw", -3., 0., 6., 8.), ne,
            tile("se", 5., 0., 10., 8.), tile("nw", -3., 11., 6., 14.),
        ]);
        exact_shell(&doc, 4);
    }

    #[test]
    fn material_labels_allow_spaces_without_changing_shader_identity_or_opening_reserved_names() {
        let mut doc = pair();
        doc.materials.push(ForgeMaterial {
            id: "grass".into(), name: "Material 2".into(), shader_path: None, color: [0.5; 3],
        });
        validate_document(&doc).unwrap();
        doc.materials[1].name = "Ridge grass".into();
        doc.materials[1].shader_path = Some("levels/test/bloodgulch/shaders/blood ground".into());
        doc.geometry[2].terrain_materials = vec!["grass".into(); 9];
        let reopened: QuickForgeDocument = serde_json::from_slice(&serde_json::to_vec(&doc).unwrap()).unwrap();
        let jms = export_jms(&reopened).unwrap();
        assert!(jms.contains("\nblood ground\n<none>\n"));
        assert!(!jms.contains("Ridge grass"));
        for label in ["", " ", " x", "x ", "a\tb", "a\nb", "../c", "+sky", "01234567890123456789012345678901"] {
            doc.materials[1].name = label.into();
            assert!(validate_document(&doc).is_err(), "accepted {label:?}");
        }
        doc.materials[1].name = "Ridge grass".into();
        doc.materials[1].id = "bad key".into();
        assert!(validate_document(&doc).is_err());
        doc.materials[1].id = "grass".into();
        doc.materials[1].shader_path = Some("../x".into());
        assert!(validate_document(&doc).is_err());
    }

    #[test]
    fn painted_cells_keep_welded_vertices_and_assign_only_top_triangles_in_jms() {
        let mut doc = pair();
        for id in ["rock", "grass"] {
            doc.materials.push(ForgeMaterial {
                id: id.into(), name: id.into(), shader_path: None, color: [0.5; 3],
            });
        }
        let plain = preview_mesh(&doc).unwrap();
        let original = plain.parts.iter().find(|p| p.brush_id == "east").unwrap();
        let cells = &mut doc.geometry[2].terrain_materials;
        *cells = vec![String::new(); 9];
        for i in [2, 8] { cells[i] = "rock".into(); }
        cells[3] = "grass".into();
        cells[4] = "surface".into();
        let saved = serde_json::to_vec(&doc).unwrap();
        assert_eq!(serde_json::from_slice::<QuickForgeDocument>(&saved).unwrap(), doc);
        exact_shell(&doc, 1);
        let painted = preview_mesh(&doc).unwrap();
        assert_eq!(plain.positions, painted.positions);
        assert_eq!(plain.normals, painted.normals);
        assert_eq!(plain.uvs, painted.uvs);
        assert_eq!(plain.indices.len(), painted.indices.len());
        let east: Vec<_> = painted.parts.iter().filter(|p| p.brush_id == "east").collect();
        assert_eq!(east.len(), 3);
        assert_eq!(east[0].material_id, "surface");
        assert_eq!(east[0].index_count, original.index_count - 18);
        let jms = export_jms(&doc).unwrap();
        let lines: Vec<_> = jms.lines().collect();
        let triangles = &lines[lines.len() - painted.indices.len()..];
        let mut seen = std::collections::BTreeSet::new();
        for (triangle, row) in triangles.chunks_exact(3).enumerate() {
            let vertices: Vec<usize> = row[2].split_whitespace().map(|s| s.parse().unwrap()).collect();
            let first = vertices[0];
            assert_eq!(vertices, [first, first + 1, first + 2]);
            assert!(seen.insert(first));
            let material = match first.checked_sub(original.index_start).map(|n| n / 3) {
                Some(8 | 9 | 32 | 33) => 1,
                Some(12 | 13) => 2,
                _ => 0,
            };
            assert_eq!(row[1].parse::<usize>().unwrap(), material);
            assert_eq!(painted.indices[triangle * 3] as usize, first);
        }
    }

    #[test]
    fn unpainted_terrain_keeps_legacy_encoding_and_rejects_bad_cell_references() {
        let mut doc = pair();
        let legacy = serde_json::to_string(&doc).unwrap();
        assert!(!legacy.contains("terrainMaterials"));
        assert_eq!(serde_json::from_str::<QuickForgeDocument>(&legacy).unwrap(), doc);
        let original = export_jms(&doc).unwrap();
        doc.geometry[1].terrain_materials = vec![String::new(); 9];
        assert_eq!(export_jms(&doc).unwrap(), original);
        assert_eq!(preview_mesh(&doc).unwrap().parts.len(), doc.geometry.len());
        for id in ["missing", "Surface", " "] {
            doc.geometry[1].terrain_materials[0] = id.into();
            assert!(validate_document(&doc).is_err());
        }
        doc.geometry[1].terrain_materials = vec![String::new(); 8];
        assert!(validate_document(&doc).is_err());
        doc.geometry[1].terrain_materials.clear();
        doc.geometry[0].terrain_materials = vec!["surface".into(); usize::from(doc.geometry[0].steps).pow(2)];
        assert!(validate_document(&doc).is_err());
    }

    #[test]
    fn partial_or_competing_contacts_preserve_walls_even_if_heights_differ() {
        for depth in [4., 8.] {
            let mut doc = pair();
            doc.geometry.push(tile("third", 2., 0., 4., depth));
            assert!(terrain_weld_pairs(&doc).is_empty());
            let report = validate(&doc).unwrap();
            assert!(report.issues.iter().any(|i| i.code == "BRUSH_OVERLAP"));
        }
        for alter in [
            (|b: &mut ForgeBrush| b.rotation[0] = 0.1) as fn(&mut ForgeBrush),
            |b| b.position[2] += 0.1,
            |b| b.dimensions[2] += 0.1,
            |b| { b.steps = 4; b.heights.clear(); },
            |b| b.position = rotate_axis([5., 1., 0.], 2, YAW),
        ] {
            let mut doc = pair();
            alter(&mut doc.geometry[2]);
            assert!(terrain_weld_pairs(&doc).is_empty());
            assert!(!validate(&doc).unwrap().valid);
        }
    }
}

pub fn export_jms(doc: &QuickForgeDocument) -> Result<String> {
    let report = validate(doc)?;
    if !report.valid {
        return invalid(
            report
                .issues
                .iter()
                .filter(|i| i.severity == "error")
                .map(|i| i.message.as_str())
                .collect::<Vec<_>>()
                .join("\n"),
        );
    }
    let mesh = preview_mesh(doc)?;
    let mut out = String::from("8200\n0\n1\nframe\n-1\n-1\n0\t0\t0\t1\n0\t0\t0\n");
    writeln!(out, "{}", doc.materials.len()).unwrap();
    for m in &doc.materials {
        let name = m
            .shader_path
            .as_deref()
            .and_then(|p| p.rsplit(['\\', '/']).next())
            .unwrap_or(&m.name);
        writeln!(out, "{name}\n<none>").unwrap();
    }
    writeln!(out, "0\n1\n__unnamed\n{}", mesh.positions.len() / 3).unwrap();
    for i in 0..mesh.positions.len() / 3 {
        let p = &mesh.positions[i * 3..i * 3 + 3];
        let n = &mesh.normals[i * 3..i * 3 + 3];
        let uv = &mesh.uvs[i * 2..i * 2 + 2];
        writeln!(
            out,
            "0\n{:.6}\t{:.6}\t{:.6}\n{:.8}\t{:.8}\t{:.8}\n-1\n0\n{:.6}\n{:.6}\n0",
            p[0] * 100.,
            p[1] * 100.,
            p[2] * 100.,
            n[0],
            n[1],
            n[2],
            uv[0],
            uv[1]
        )
        .unwrap();
    }
    writeln!(out, "{}", mesh.indices.len() / 3).unwrap();
    for part in &mesh.parts {
        let material = doc
            .materials
            .iter()
            .position(|m| m.id == part.material_id)
            .unwrap();
        for triangle in
            mesh.indices[part.index_start..part.index_start + part.index_count].as_chunks::<3>().0
        {
            writeln!(
                out,
                "0\n{material}\n{}\t{}\t{}",
                triangle[0], triangle[1], triangle[2]
            )
            .unwrap();
        }
    }
    Ok(out)
}

pub(crate) fn scenario_stem(name: &str) -> String {
    let slug = name
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect::<String>();
    slug.trim_matches('_').chars().take(31).collect()
}

pub fn scenario_path(doc: &QuickForgeDocument) -> Result<String> {
    validate_document(doc)?;
    let slug = scenario_stem(&doc.name);
    if slug.is_empty() {
        return invalid(
            "QuickForge name needs at least one ASCII letter or number for the Halo scenario path",
        );
    }
    Ok(format!("levels\\quickforge\\{slug}\\{slug}"))
}
pub(crate) fn class_extension(class: &str) -> Result<&'static str> {
    match class {
        "scen" => Ok("scenery"),
        "weap" => Ok("weapon"),
        "eqip" => Ok("equipment"),
        "vehi" => Ok("vehicle"),
        "bipd" => Ok("biped"),
        "itmc" => Ok("item_collection"),
        "mach" => Ok("device_machine"),
        "ctrl" => Ok("device_control"),
        _ => invalid("Unsupported scenario asset class"),
    }
}
pub(crate) fn valid_pickup_modes(modes: &[String]) -> bool {
    !(modes.is_empty() || modes.len() > 4 || modes.iter().enumerate().any(|(index, mode)| {
        modes[..index].contains(mode) || !matches!(mode.as_str(), "slayer" | "king" | "ctf" | "oddball" | "race" | "allGames")
            || (mode == "allGames" && modes.len() != 1)
    }))
}

pub(crate) fn spawn_type(mode: &str) -> &'static str {
    match mode {
        "ctf" => "ctf",
        "king" => "king_of_the_hill",
        "oddball" => "oddball",
        "race" => "race",
        "slayer" | "teamSlayer" => "slayer",
        "allGames" => "all_games",
        _ => "none",
    }
}
fn vector(v: [f32; 3]) -> String {
    format!("{:.6},{:.6},{:.6}", v[0], v[1], v[2])
}
fn angle(v: f32) -> String {
    format!("{v:.8}")
}
/// Convert the editor's intrinsic XYZ rotation to Halo's yaw/pitch/roll order.
/// Reordering components alone is incorrect when multiple axes are rotated.
pub(crate) fn scenario_rotation(xyz: [f32; 3]) -> [f32; 3] {
    let basis = |mut v: [f32; 3]| {
        for axis in (0..3).rev() {
            v = rotate_axis(v, axis, xyz[axis]);
        }
        v
    };
    let x = basis([1., 0., 0.]);
    let y = basis([0., 1., 0.]);
    let z = basis([0., 0., 1.]);
    let pitch = (-x[2]).clamp(-1., 1.).asin();
    if pitch.cos().abs() > 0.00001 {
        [x[1].atan2(x[0]), pitch, y[2].atan2(z[2])]
    } else {
        [(-y[0]).atan2(y[1]), pitch, 0.]
    }
}
fn add_set(args: &mut Vec<String>, key: impl Into<String>, value: impl Into<String>) {
    args.extend(["-S".into(), key.into(), value.into()]);
}
fn edit_command(commands: &mut Vec<ForgeCommand>, tag: &str, mut args: Vec<String>) {
    args.push(tag.into());
    commands.push(ForgeCommand {
        phase: "scenario".into(),
        tool: "invaderEdit".into(),
        args,
        expected_outputs: vec![format!("tags/{}", tag.replace('\\', "/"))],
    });
}

/// Commands target a new scenario produced by Tool structure in an isolated root.
/// invader-edit setters take raw radians even though its getters display degrees.
pub fn scenario_commands(doc: &QuickForgeDocument) -> Result<Vec<ForgeCommand>> {
    validate_document(doc)?;
    let flag_errors = netgame_flag_issues(doc);
    if !flag_errors.is_empty() {
        return invalid(format!("Unsafe multiplayer netgame flags: {}", flag_errors.iter().map(|i| i.message.as_str()).collect::<Vec<_>>().join("; ")));
    }
    let scenario = scenario_path(doc)?;
    let scenario_tag = format!("{scenario}.scenario");
    let bsp_name = scenario.rsplit('\\').next().unwrap();
    let scenario_dir = scenario.rsplit_once('\\').unwrap().0;
    let mut commands = vec![ForgeCommand {
        phase: "structure".into(),
        tool: "haloTool".into(),
        args: vec!["structure".into(), scenario_dir.into(), bsp_name.into()],
        expected_outputs: vec![
            format!(
                "tags/{}.scenario_structure_bsp",
                scenario.replace('\\', "/")
            ),
            format!("tags/{}.scenario", scenario.replace('\\', "/")),
        ],
    }];
    let campaign = native_scenario_type(doc) == 0;
    let mut initial = vec![];
    add_set(
        &mut initial,
        "type",
        if campaign {
            "singleplayer"
        } else {
            "multiplayer"
        },
    );
    if let Some(sky) = &doc.sky_path {
        initial.extend(["-I".into(), "skies".into(), "1".into(), "end".into()]);
        add_set(&mut initial, "skies[0].sky", format!("{sky}.sky"));
    }
    edit_command(&mut commands, &scenario_tag, initial);
    if let Some(profile)=campaign_profile(doc) {
        edit_command(&mut commands,&scenario_tag,
            crate::firefight::native_player_profile_arguments(profile,0,CAMPAIGN_PROFILE_NAME)?);
    }
    for (i, spawn) in doc.spawns.iter().enumerate() {
        let mut args = vec![
            "-I".into(),
            "player_starting_locations".into(),
            "1".into(),
            "end".into(),
        ];
        let prefix = format!("player_starting_locations[{i}]");
        add_set(
            &mut args,
            format!("{prefix}.position"),
            vector(spawn.position),
        );
        add_set(&mut args, format!("{prefix}.facing"), angle(spawn.facing));
        add_set(
            &mut args,
            format!("{prefix}.team_index"),
            spawn.team.to_string(),
        );
        add_set(&mut args, format!("{prefix}.bsp_index"), "0");
        for j in 0..4 {
            add_set(
                &mut args,
                format!("{prefix}.type_{j}"),
                if campaign { "none" } else { spawn.game_modes.get(j).map_or("none", |m| spawn_type(m)) },
            );
        }
        edit_command(&mut commands, &scenario_tag, args);
    }
    let mut palette_counts: BTreeMap<&str, usize> = BTreeMap::new();
    let mut netgame = 0;
    for (i, p) in doc.placements.iter().enumerate() {
        let reference = format!("{}.{}", p.tag_path, class_extension(&p.tag_class)?);
        if !campaign && ["weap", "eqip", "itmc"].contains(&p.tag_class.as_str()) {
            let collection = if p.tag_class == "itmc" {
                reference
            } else {
                let tag = format!("{scenario_dir}\\items\\item_{i}.item_collection");
                let mut args = vec![
                    "-N".into(),
                    "-I".into(),
                    "permutations".into(),
                    "1".into(),
                    "end".into(),
                ];
                add_set(&mut args, "permutations[0].weight", "1");
                add_set(&mut args, "permutations[0].item", reference);
                add_set(
                    &mut args,
                    "default_spawn_time",
                    p.respawn_seconds.to_string(),
                );
                edit_command(&mut commands, &tag, args);
                tag
            };
            let mut args = vec![
                "-I".into(),
                "netgame_equipment".into(),
                "1".into(),
                "end".into(),
            ];
            let prefix = format!("netgame_equipment[{netgame}]");
            netgame += 1;
            add_set(&mut args, format!("{prefix}.position"), vector(p.position));
            add_set(&mut args, format!("{prefix}.facing"), angle(p.rotation[2]));
            add_set(
                &mut args,
                format!("{prefix}.team_index"),
                p.team.to_string(),
            );
            add_set(
                &mut args,
                format!("{prefix}.spawn_time"),
                p.respawn_seconds.to_string(),
            );
            if let Some(modes) = &p.pickup_modes {
                for slot in 0..4 {
                    let filter = modes.get(slot).map_or("none", |mode| spawn_type(mode));
                    add_set(&mut args, format!("{prefix}.type_{slot}"), filter);
                }
            } else {
                add_set(&mut args, format!("{prefix}.type_0"), spawn_type(&doc.game_mode));
            }
            add_set(&mut args, format!("{prefix}.item_collection"), collection);
            edit_command(&mut commands, &scenario_tag, args);
        } else {
            let (array,palette)=match p.tag_class.as_str(){"scen"=>("scenery","scenery_palette"),"vehi"=>("vehicles","vehicle_palette"),"bipd"=>("bipeds","biped_palette"),"weap"=>("weapons","weapon_palette"),"eqip"=>("equipment","equipment_palette"),"mach"=>("machines","machine_palette"),"ctrl"=>("controls","control_palette"),_=>return invalid("Campaign item_collection placement needs an encounter/equipment translation that is not implemented")};
            let index = *palette_counts.entry(array).or_default();
            *palette_counts.get_mut(array).unwrap() += 1;
            let mut args = vec![
                "-I".into(),
                palette.into(),
                "1".into(),
                "end".into(),
                "-I".into(),
                array.into(),
                "1".into(),
                "end".into(),
            ];
            add_set(&mut args, format!("{palette}[{index}].name"), reference);
            let prefix = format!("{array}[{index}]");
            if p.tag_class == "mach" || p.tag_class == "ctrl" {
                add_set(&mut args, format!("{prefix}.power_group"), "-1");
                add_set(&mut args, format!("{prefix}.position_group"), "-1");
            }
            if p.tag_class == "ctrl" {
                add_set(&mut args, format!("{prefix}.control_flags.usable_from_both_sides"), "1");
            }
            add_set(&mut args, format!("{prefix}.type"), index.to_string());
            add_set(&mut args, format!("{prefix}.name"), "-1");
            add_set(&mut args, format!("{prefix}.position"), vector(p.position));
            add_set(
                &mut args,
                format!("{prefix}.rotation"),
                vector(scenario_rotation(p.rotation)),
            );
            if p.tag_class == "vehi" {
                add_set(&mut args, format!("{prefix}.body_vitality"), "1");
                add_set(
                    &mut args,
                    format!("{prefix}.multiplayer_team_index"),
                    p.team.to_string(),
                );
                let flags = p.vehicle_spawn_flags.filter(|_| native_scenario_type(doc) == 1 && doc.native.is_none())
                    .unwrap_or(maps::VEHICLE_SPAWN_FLAGS_MASK);
                for (bit, key) in ["slayer", "ctf", "king", "oddball"].into_iter().enumerate() {
                    add_set(
                        &mut args,
                        format!("{prefix}.multiplayer_spawn_flags.{key}_default"),
                        ((flags >> bit) & 1).to_string(),
                    );
                    add_set(
                        &mut args,
                        format!("{prefix}.multiplayer_spawn_flags.{key}_allowed"),
                        ((flags >> (bit + 8)) & 1).to_string(),
                    );
                }
            }
            edit_command(&mut commands, &scenario_tag, args);
        }
    }
    commands.extend(crate::native_logic::scenario_commands(doc, &scenario)?);
    for (i, o) in doc.objectives.iter().enumerate() {
        let mut args = vec![
            "-I".into(),
            "netgame_flags".into(),
            "1".into(),
            "end".into(),
        ];
        let prefix = format!("netgame_flags[{i}]");
        add_set(&mut args, format!("{prefix}.position"), vector(o.position));
        add_set(&mut args, format!("{prefix}.facing"), angle(o.facing));
        add_set(
            &mut args,
            format!("{prefix}.type"),
            match o.kind.as_str() {
                "ctfFlag" => "ctf_flag",
                "hill" => "hill_flag",
                "oddball" => "oddball_ball_spawn",
                "raceCheckpoint" => "race_track",
                "raceVehicle" => "race_vehicle",
                "teleportFrom" => "teleport_from",
                "teleportTo" => "teleport_to",
                _ => return invalid("Unrecognized Halo CE netgame marker; refusing fallback mapping"),
            },
        );
        add_set(
            &mut args,
            format!("{prefix}.usage_id"),
            objective_usage_id(o).to_string(),
        );
        edit_command(&mut commands, &scenario_tag, args);
    }
    commands.push(ForgeCommand {
        phase: "lightmaps".into(),
        tool: "haloTool".into(),
        args: vec![
            "lightmaps".into(),
            scenario.clone(),
            bsp_name.into(),
            if doc.build_quality == "final" {
                "1"
            } else {
                "0"
            }
            .into(),
            if doc.build_quality == "final" {
                "0.01"
            } else {
                "0.1"
            }
            .into(),
        ],
        expected_outputs: vec![format!(
            "tags/{}.scenario_structure_bsp",
            scenario.replace('\\', "/")
        )],
    });
    Ok(commands)
}

/// The same read-only dependency requirements used by export and edit routing.
pub fn source_requirements(doc: &QuickForgeDocument) -> Result<(Vec<ForgeDependency>, Vec<String>)> {
    validate_document(doc)?;
    let mut dependencies = vec![];
    let mut blockers = vec![];
    for m in &doc.materials {
        if crate::bsp_workshop::special_material(doc, &m.id) {continue;}
        if let Some(path) = &m.shader_path {
            dependencies.push(ForgeDependency {
                kind: "shader".into(),
                tag_path: path.clone(),
                tag_class: "shader_environment".into(),
                source_project_id: None,
                source_sha256: None,
            });
        } else {
            blockers.push(format!(
                "Material '{}' needs an actual legal shader_environment tag",
                m.name
            ));
        }
    }
    if doc.native_lighting.is_none()&&doc.environment.as_ref().is_some_and(|env| env != &EditorEnvironment::default()) {
        blockers.push("The custom environment preview has NOT been applied to Halo sky/fog tags or radiosity; compile and verify authored lighting before claiming gameplay parity".into());
    }
    if let Some(path) = &doc.sky_path {
        dependencies.push(ForgeDependency {
            kind: "sky".into(),
            tag_path: path.clone(),
            tag_class: "sky".into(),
            source_project_id: None,
            source_sha256: None,
        });
    } else {
        blockers.push("Select a legal sky tag for ambient lighting before compilation; emitted lighting is not inferred from preview colors".into());
    }
    if doc.game_mode == "campaign" {
        for encounter in &doc.campaign_encounters {
            if let Some(path)=encounter.spawner.as_ref().and_then(|s|s.weapon.as_ref()){
                dependencies.push(ForgeDependency{kind:"campaignWeapon".into(),tag_path:path.replace('\\',"/"),tag_class:"weapon".into(),source_project_id:None,source_sha256:None});
            }
            dependencies.push(ForgeDependency {kind:"campaignActor".into(),tag_path:encounter.actor_path.replace('\\',"/"),
                tag_class:"actor_variant".into(),source_project_id:None,source_sha256:None});
        }
        if doc.native.is_some() {blockers.push("Independent campaign source requires an editable geometry project; shared native-cache sources retain their separate preserving build workflow".into());}
        if let Some(profile)=campaign_profile(doc) {
            for path in std::iter::once(&profile.primary_weapon).chain(profile.secondary_weapon.iter()) {
                dependencies.push(ForgeDependency {kind:"playerLoadout".into(),tag_path:path.replace('\\',"/"),
                    tag_class:"weapon".into(),source_project_id:None,source_sha256:None});
            }
        } else {blockers.push("Campaign source needs a starting loadout. In Map properties, open Campaign starting loadout and review the weapon paths before building".into());}
        if doc.logic.as_ref().is_some_and(|logic|logic.handwritten_sources.iter().any(|source|
            source.filename.eq_ignore_ascii_case("gs_firefight.hsc"))) {
            blockers.push("Campaign source still contains gs_firefight.hsc. Review and explicitly remove the survival module in Logic / Events before building an independent campaign; the original module and Firefight rules were retained".into());
        }
    }
    for p in &doc.placements {
        dependencies.push(ForgeDependency {
            kind: "placement".into(),
            tag_path: p.tag_path.clone(),
            tag_class: class_extension(&p.tag_class)?.into(),
            source_project_id: p.source_project_id.clone(),
            source_sha256: p.source_sha256.clone(),
        });
        if native_scenario_type(doc) != 0
            && ["weap", "eqip", "itmc"].contains(&p.tag_class.as_str())
            && (p.rotation[0].abs() > 0.00001 || p.rotation[1].abs() > 0.00001)
        {
            blockers.push(format!("Multiplayer item '{}' supports facing only; set pitch and roll to zero before compilation",p.name));
        }
        if p.tag_class == "bipd" && native_scenario_type(doc) != 0 {
            blockers.push(format!(
                "Biped '{}' does not establish synchronized multiplayer AI",
                p.name
            ));
        }
    }
    if doc.geometry.iter().any(|brush| brush.kind == BrushKind::CaveTunnel) {
        blockers.push("Cave tunnel source geometry (including joined tunnel seams) has not been connected to the enclosing Halo BSP using verified CSG, collision, portals, PVS, lighting or AI navigation. JMS source export is permitted, but a playable QuickForge cache build is blocked until these systems are implemented and tested.".into());
    }
    if ["firefight", "zombie"].contains(&doc.game_mode.as_str()) && !crate::firefight::has_native_round_source(doc) {
        blockers.push("Firefight campaign geometry is exportable; encounter/script integration and runtime wave execution must be validated before a playable build is claimed".into());
    }
    Ok((dependencies, blockers))
}

pub fn export_sources(doc: &QuickForgeDocument, output: &Path) -> Result<SourceExport> {
    let validation = validate(doc)?;
    if !validation.valid {
        let mut errors = validation.issues.iter().filter(|issue| issue.severity == "error");
        let mut reasons = errors.by_ref().take(4).map(|issue| issue.message.as_str())
            .collect::<Vec<_>>().join("\n");
        if errors.next().is_some() {
            reasons.push_str("\nReview remaining issues in the Level Editor.");
        }
        return invalid(format!("QuickForge geometry validation failed. {reasons}"));
    }
    reject_links(output)?;
    if output.exists() {
        return invalid("QuickForge source export requires a fresh isolated output directory");
    }
    let scenario = scenario_path(doc)?;
    let bsp_name = scenario.rsplit('\\').next().unwrap().to_string();
    let scenario_dir = scenario.rsplit_once('\\').unwrap().0;
    let jms = export_jms(doc)?;
    let commands = scenario_commands(doc)?;
    let document_path = output.join("quickforge-document.json");
    let jms_path = output
        .join("data")
        .join(safe_relative(scenario_dir)?)
        .join("models")
        .join(format!("{bsp_name}.jms"));
    let scenario_plan_path = output.join("scenario-plan.json");
    let environment_plan_path = output.join("environment-intent.json");
    let (dependencies, blockers) = source_requirements(doc)?;
    let export = SourceExport {
        directory: output.to_path_buf(),
        document_path,
        jms_path,
        scenario_plan_path,
        environment_plan_path:Some(environment_plan_path),
        source_sha256: validation.source_sha256.clone(),
        jms_sha256: crate::hex_bytes(Sha256::digest(jms.as_bytes())),
        scenario_path: scenario,
        bsp_name,
        validation,
        dependencies,
        commands,
        native_operations: campaign_encounter_operation(doc).into_iter().collect(),
        blockers,
    };
    // A source export is a small transaction: write and verify EVERYTHING in
    // a new sibling folder before making the requested output visible. Broken
    // source packs must never masquerade as finished exports.
    let parent=output.parent().ok_or_else(||SparkError::Invalid("Export destination has no parent".into()))?;
    reject_links(parent)?;
    if !parent.is_dir() {return invalid("Export parent directory must already exist");}
    let staging=parent.join(format!(".spark-forge-export-{}",uuid::Uuid::new_v4()));
    reject_links(&staging)?;
    fs::create_dir(&staging)?;
    let attempt=(|| -> Result<()> {
        fs::create_dir(staging.join("tags"))?;
        let stage_path=|final_path:&Path|->Result<PathBuf>{
            Ok(staging.join(final_path.strip_prefix(output).map_err(|_|SparkError::Invalid("Export path escapes its destination".into()))?))
        };
        let staged_doc=stage_path(&export.document_path)?;
        let staged_jms=stage_path(&export.jms_path)?;
        let staged_commands=stage_path(&export.scenario_plan_path)?;
        let staged_environment=stage_path(export.environment_plan_path.as_ref().ok_or_else(||SparkError::Invalid("Environment intent path missing".into()))?)?;
        let env=doc.environment.clone().unwrap_or_default();
        let environment_intent=serde_json::json!({
            "schemaVersion":1,
            "kind":"guilty-spark-environment-intent",
            "status":"AUTHORING_ONLY_NOT_COMPILED",
            "haloSkyTag":doc.sky_path,
            "environment":env,
            "note":"Three.js lighting and linear fog are approximations. Use real Halo sky/fog tags and rebuild radiosity."
        });
        atomic_write(&staged_doc,&serde_json::to_vec_pretty(doc)?,false)?;
        atomic_write(&staged_jms,jms.as_bytes(),false)?;
        atomic_write(&staged_commands,&serde_json::to_vec_pretty(&export.commands)?,false)?;
        atomic_write(&staged_environment,&serde_json::to_vec_pretty(&environment_intent)?,false)?;
        crate::native_logic::export(doc,&staging,&export.scenario_path)?;
        atomic_write(&staging.join("source-export.json"),&serde_json::to_vec_pretty(&export)?,false)?;
        let roundtrip: QuickForgeDocument=serde_json::from_slice(&fs::read(&staged_doc)?)?;
        if roundtrip!=*doc || maps::hash_file(&staged_jms)?!=export.jms_sha256 {
            return invalid("Generated project or JMS failed source round-trip/hash verification");
        }
        let commands: Vec<ForgeCommand>=serde_json::from_slice(&fs::read(&staged_commands)?)?;
        if commands.len()!=export.commands.len() {return invalid("Export command plan failed readback");}
        let _: serde_json::Value=serde_json::from_slice(&fs::read(&staged_environment)?)?;
        if output.exists() {return invalid("Export output appeared while staging; refusing to overwrite it");}
        reject_links(output)?;
        fs::rename(&staging,output)?;
        Ok(())
    })();
    if attempt.is_err() && staging.is_dir() {
        // Only the random staging directory created by this invocation.
        // It is never an installed Halo path or an existing user folder.
        let _=fs::remove_dir_all(&staging);
    }
    attempt?;
    Ok(export)
}
