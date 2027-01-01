//! Original, bounds-checked cache reader. Format references are recorded in docs/RESEARCH.md.
//! Known field offsets are deliberately a small audited subset, never guessed from tag names.
#[path = "scenario_logic_readback.rs"]
mod scenario_logic_readback;
pub(crate) use scenario_logic_readback::verify_scene_actors;
mod rehearsal;
pub(crate) use rehearsal::{ce_rehearsal_bytes, ce_rehearsal_drive_bytes, verify_rehearsal_vehicle};
pub(crate) use scenario_logic_readback::{scenario_pickup_flags, scenario_vehicle_bsp_mask, scenario_vehicle_bsp_masks, NAMED_OBJECT_BLOCKS, VEHICLE_SPAWN_FLAGS_KEY_PREFIX, VEHICLE_SPAWN_FLAGS_MASK, VEHICLE_SPAWN_FLAGS_OFFSET};
pub use scenario_logic_readback::scenario_gameplay_merge_budget;
pub(crate) use scenario_logic_readback::{pickup_equipment, PickupEquipment, mcc13_sky_reference_count, native_item_collections, netgame_equipment_limit, netgame_equipment_read_limit, scenario_netgame_flags, scenario_netgame_pickups,
    NativeItemCollection, NativeNetgameFlag, NativeNetgamePickup, CLASSIC_NETGAME_FLAG_LIMIT, MCC13_REGIONAL_FLAG_LIMIT, NETGAME_EQUIPMENT_LIMIT};
pub(crate) use scenario_logic_readback::{scenario_vehicles, NativeVehicle, player_start_limit, player_start_read_limit, scenario_region_starts, NativeRegionStart, NATIVE_SPAWN_TYPES, PLAYER_START_LIMIT};
pub use scenario_logic_readback::{review_regional_transfer_log, RegionalTransferReport, native_bsp_switch_name, scenario_bsp_tag_paths, scenario_bsp_transitions, NativeBspTransition, NativeBspTransitions, scenario_recording_readback, NativeScenarioRecording};
pub use scenario_logic_readback::{scenario_placement_readback,scenario_weapon_readback,scenario_faction_body_readback,ScenarioLogicWeapon,scenario_command_readback,scenario_volume_readback,scenario_camera_readback,NativeCameraPoint,scenario_flag_readback,NativeCutsceneFlag,scenario_named_object_readback,NativeNamedObject,scenario_global_readback,NativeScriptGlobal,scenario_logic_readback,ScenarioLogicReadback,ScenarioLogicName,ScenarioLogicDevice,ScenarioLogicGroup,ScenarioLogicVolume,ScenarioLogicVolumeGeometry};
use crate::{binary::Reader, invalid, Result, SparkError};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
    sync::{Arc, Mutex, OnceLock},
};
#[path = "map_decals.rs"]
mod decals;
#[path = "ui_tags.rs"]
mod ui_tags;
pub(crate) use ui_tags::hud_crosshair_array_limits;
pub use ui_tags::{owned_font_preview,OwnedFontPreview};
pub use ui_tags::{verify_hud_edits,HudEditReadback,HudTagReadback,hud_root_arrays,HudRootArray};
#[path = "shader_transparent.rs"]
mod shader_transparent;
pub use shader_transparent::{ShaderAnimation, ShaderStage};
pub use decals::SceneDecal;
#[path = "bsp_relocation.rs"]
mod bsp_relocation;
pub(crate) use bsp_relocation::preflight_bsp_relocation;
pub use bsp_relocation::{translate_bsp_extraction_input, translate_retained_bsp_extraction_input, BspRelocation};
pub(crate) use bsp_relocation::{reviewed_spatial_source, ce_spatial_copy, verify_ce_spatial_copy};

pub const MAX_CACHE_BYTES: u64 = 768 * 1024 * 1024;
pub const MAX_TAGS: usize = 65_535;
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub severity: String,
    pub code: String,
    pub message: String,
}
impl Diagnostic {
    pub fn warning(code: &str, message: impl Into<String>) -> Self {
        Self {
            severity: "warning".into(),
            code: code.into(),
            message: message.into(),
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MapHeader {
    pub version: u32,
    pub engine: String,
    pub name: String,
    pub build: String,
    pub scenario_type: u16,
    pub file_size: u64,
    pub declared_size: u32,
    pub tag_offset: u32,
    pub tag_size: u32,
    pub crc32: u32,
    pub flags: u16,
    pub demo_layout: bool,
    pub compressed: bool,
    pub extended: bool,
    pub legacy_tag_size_repair: bool,
}
pub fn parse_header(bytes: &[u8], actual_size: u64) -> Result<MapHeader> {
    if actual_size < 2048 {
        return invalid("Not a Halo cache: the file is smaller than the 2048-byte header");
    }
    let r = Reader(bytes);
    r.bytes(0, 2048)?;
    // FourCCs are stored as little-endian integers, so disk bytes are reversed.
    let demo = r.u32(0x2c0)? == 0x45686564 && r.u32(0x5f0)? == 0x47666f74;
    if !demo && (r.u32(0)? != 0x68656164 || r.u32(0x7fc)? != 0x666f6f74) {
        return invalid("Unrecognized cache signatures. Expected daeh/toof, or the reordered Halo Demo header. Resource caches (bitmaps/sounds/loc), archives, and Saber-compressed files are not scenario maps.");
    }
    let version = r.u32(if demo { 0x588 } else { 4 })?;
    if (version == 13 && r.bytes(892, 4)? == b"toof")
        || (version == 8 && r.bytes(2044, 4)? == b"toof")
    {
        return invalid("Use Map library → Halo 2 & Stubbs to browse and edit a separate copy of this map.");
    }
    let engine = match version {
        5 => "Halo Xbox",
        6 => "Halo Demo / Trial",
        7 => "Halo PC / Mac / HaloMD",
        13 => "Halo MCC — Halo 1",
        609 => "Halo Custom Edition",
        _ => {
            return invalid(format!(
            "Unsupported Halo cache version {version}; this reader recognizes 5, 6, 7, 13 and 609"
        ))
        }
    };
    if demo && version != 6 {
        return invalid("The Demo header signature conflicts with its cache version");
    }
    if !demo && version == 6 {
        return invalid(
            "Version 6 without the reordered Demo header is not a supported Demo cache",
        );
    }
    let declared = r.u32(if demo { 0x5e8 } else { 8 })?;
    let compressed = version == 5 && declared as u64 > actual_size;
    let tag_offset = r.u32(if demo { 0x5ec } else { 0x10 })?;
    let mut tag_size = r.u32(if demo { 0x2c4 } else { 0x14 })?;
    // Some historical Demo-to-PC/Pearl exports wrote whole-file length into
    // this field. Recognize only that exact self-consistent signature; every
    // pointer and BSP is still checked against the actual remaining bytes.
    let legacy_tag_size_repair = version == 7
        && declared as u64 == actual_size
        && tag_size == declared
        && tag_offset >= 2048
        && tag_offset < declared;
    if legacy_tag_size_repair {
        tag_size = declared - tag_offset;
    }
    let logical_size = if compressed {
        declared as u64
    } else {
        actual_size
    };
    if tag_offset < 2048
        || tag_size < (if version == 5 { 0x24 } else { 0x28 })
        || tag_size > 128 * 1024 * 1024
        || tag_offset as u64 + tag_size as u64 > logical_size
    {
        return invalid(format!("Tag region 0x{tag_offset:X} + 0x{tag_size:X} is outside this {logical_size}-byte cache; it may be compressed, truncated, extended or protected"));
    }
    let scenario_type = r.u16(if demo { 2 } else { 0x60 })?;
    if scenario_type > 2 {
        return invalid(format!("Invalid scenario type {scenario_type}"));
    }
    let name = r.string(if demo { 0x58c } else { 0x20 }, 32)?;
    if name.is_empty() {
        return invalid("Cache scenario name is empty");
    }
    // OpenSauce's marker belongs to the classic cache header. Searching model,
    // bitmap or sound payload bytes falsely classified stock MCC campaign maps.
    let extended = matches!(version,7|609) && bytes[..2048].windows(4).any(|w|w==b"yelo"||w==b"oley");
    Ok(MapHeader {
        version,
        engine: engine.into(),
        name,
        build: r.string(if demo { 0x2c8 } else { 0x40 }, 32)?,
        scenario_type,
        file_size: actual_size,
        declared_size: declared,
        tag_offset,
        tag_size,
        crc32: r.u32(if demo { 0x5b0 } else { 0x64 })?,
        flags: if version == 13 { r.u16(0x68)? } else { 0 },
        demo_layout: demo,
        compressed,
        extended,
        legacy_tag_size_repair,
    })
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagField {
    pub key: String,
    pub label: String,
    pub offset: usize,
    pub kind: String,
    pub value: serde_json::Value,
    pub min: f64,
    pub max: f64,
    pub unit: String,
    pub target_class: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagReference {
    pub label: String,
    pub target_id: u32,
    pub class: String,
    pub offset: usize,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: u32,
    pub index: usize,
    pub class: String,
    pub path: String,
    pub data_offset: Option<usize>,
    pub external: bool,
    pub fields: Vec<TagField>,
    pub references: Vec<TagReference>,
    /// Classic PC shader base/diffuse bitmap provenance for read-only previews.
    /// Known values: resolved, missing, invalid, unavailable. Old project caches
    /// without this field are still readable (None).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub primary_bitmap_status: Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub shader_preview:Option<ShaderPreview>,
}
#[derive(Clone,Debug,Default,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct ShaderPreview {
    /// Native A-D input for plasma intensity. Only exposed for a positive
    /// exponent and verified bitmap references.
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub plasma_intensity_source:Option<u16>,
    #[serde(default,skip_serializing_if="Vec::is_empty")] pub ripples:Vec<WaterRipple>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub emitted_radiance:Option<[f32;3]>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub meter:Option<ShaderMeter>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub self_illumination:Option<ShaderSelfIllumination>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub glass_diffuse_absent:Option<bool>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub change_color_source:Option<u16>,
    #[serde(default)] pub first_map_screenspace:bool,
    #[serde(default)] pub scale_first_map_with_distance:bool,
    #[serde(default)] pub detail_mask:u16,
    #[serde(default)] pub detail_after_reflection:bool,
    #[serde(default)] pub detail_v_scale:f32,
    #[serde(default)] pub bump_is_specular:bool,
    #[serde(default,skip_serializing_if="Option::is_none")] pub glass_tint:Option<[f32;3]>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub glass_tint_scale:Option<f32>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub reflection:Option<ShaderReflection>,
    #[serde(default)] pub multipurpose_xbox:bool,
    #[serde(default)] pub bump_scale:f32,
    pub alpha_test:bool,pub two_sided:bool,pub uv_scale:[f32;2],
    #[serde(default)] pub kind:String,
    #[serde(default)] pub shader_type:u16,
    #[serde(default)] pub detail_function:u16,
    #[serde(default)] pub micro_detail_function:u16,
    #[serde(default)] pub detail_scales:[f32;3],
    #[serde(default)] pub rescale_detail_maps: bool,
    #[serde(default, skip_serializing_if="Option::is_none")] pub bump_repeat: Option<[f32; 2]>,
    #[serde(default)] pub framebuffer_blend:u16,
    #[serde(default)] pub layers:Vec<ShaderLayer>,
    #[serde(default)] pub stages:Vec<ShaderStage>,
    #[serde(default)] pub decal:bool,
    #[serde(default)] pub alpha_blended:bool,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct ShaderMeter {pub flags:u16,pub gradient_min:[f32;3],pub gradient_max:[f32;3],pub background:[f32;3],pub flash:[f32;3],pub tint:[f32;3],pub meter_transparency:f32,pub background_transparency:f32,pub sources:[u16;5]}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct ShaderSelfIllumination {pub source:u16,pub function:u16,pub period:f32,pub lower:[f32;3],pub upper:[f32;3]}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct WaterRipple {
    pub image:u16,
    pub scale:f32,
    pub strength:f32,
    pub offset:[f32;2],
    pub velocity:[f32;2],
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct ShaderReflection {
    pub bitmap_tag_id:u32,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub native_type:Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lightmap_brightness_scale: Option<f32>,
    pub perpendicular_brightness:f32,
    pub parallel_brightness:f32,
    pub perpendicular_tint:[f32;3],
    pub parallel_tint:[f32;3],
    pub falloff:f32,
    pub cutoff:f32,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct ShaderLayer {pub bitmap_tag_id:u32,pub uv_scale:[f32;2],pub uv_offset:[f32;2],pub rotation:f32,
    pub color_function:u16,pub alpha_function:u16,
    #[serde(default)] pub flags:u16,
    #[serde(default)] pub animations:Vec<ShaderAnimation>,
    #[serde(default)] pub rotation_center:[f32;2]}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SceneObject {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub tag_id: Option<u32>,
    pub position: [f32; 3],
    pub rotation: [f32; 3],
    pub scale: [f32; 3],
    pub visible: bool,
    pub source_offset: Option<usize>,
    pub rotation_offset: Option<usize>,
    pub asset_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_model: Option<SourceModelReference>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceModelReference {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pickup: Option<crate::native_asset_imports::PickupSettings>,
    pub project_id: String,
    pub source_sha256: String,
    pub tag_id: u32,
    pub path: String,
    pub class: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshPart {
    pub name: String,
    pub index_start: usize,
    pub index_count: usize,
}
/// Source shader identities for BSP triangle ranges; not decoded textures.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshMaterialRange {
    pub shader_tag_id: u32,
    /// Original BSP signed-short permutation bits, distinct from the shader datum.
    #[serde(default)]
    pub shader_permutation: u16,
    pub bsp_index: usize,
    pub lightmap_index: usize,
    /// Actual bitmap page index in the BSP lightmap block, -1 when unlit.
    #[serde(default)]
    pub lightmap_page: i32,
    /// The bounded raw stream provided real secondary UVs, not default coordinates.
    #[serde(default)]
    pub has_lightmap_uvs: bool,
    /// The bounded secondary stream also contains finite authored radiosity vectors.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub has_incident_radiosity: bool,
    /// The compiled sbsp header references the bitmap tag containing its
    /// lightmap pages. This is candidate provenance only; callers must match
    /// it against a real bitm tag ID in the inspected cache before reading.
    #[serde(default)]
    pub lightmap_bitmap_tag_id: Option<u32>,
    pub index_start: usize,
    pub index_count: usize,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshData {
    /// Broad phase only. Read the pinned hull again before snapping to it.
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub linked_collision_bounds: Option<[[f32;3];2]>,
    /// Only populated after verifying the embedded OBJ texture payload.
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub artwork_sha256: Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub artwork_detail_repeat: Option<f32>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub artwork_detail_sha256: Option<String>,
    /// Optional placement default, never an override for an existing assignment.
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub artwork_impact: Option<String>,
    #[serde(default,skip_serializing_if="std::collections::BTreeMap::is_empty")]
    pub artwork_materials: std::collections::BTreeMap<String,String>,
    /// Original transfer identifiers from OBJ comments, never a trusted map lookup.
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub transfer_origin: Option<String>,
    /// Preview-only outputs for a stationary vehicle; unknown engine inputs stay null.
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub stationary_function_values:Option<[Option<f32>;4]>,
    /// Read-only native object bounds used by static source-lighting previews.
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub object_lighting:Option<ObjectLighting>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub change_colors:Option<Vec<[f32;3]>>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub rig:Option<ModelRig>,
    pub positions: Vec<f32>,
    pub indices: Vec<u32>,
    #[serde(default)]
    pub normals: Vec<f32>,
    #[serde(default)]
    pub uvs: Vec<f32>,
    /// Second UV channel sourced from the compiled BSP uncompressed lightmap stream.
    #[serde(default)]
    pub lightmap_uvs: Vec<f32>,
    /// Source incident-radiosity vectors, with magnitude retained (not unit normals).
    /// Zero padding is unavailable unless the material declares validated data.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub incident_radiosity: Vec<f32>,
    pub label: String,
    pub source: String,
    #[serde(default)]
    pub parts: Vec<MeshPart>,
    #[serde(default)]
    pub material_ranges: Vec<MeshMaterialRange>,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct ObjectLighting{pub tag_class:String,pub offset:[f32;3],pub radius:f32,pub brighten:bool,#[serde(default)]pub casts_shadow:Option<bool>}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct ModelBone{pub name:String,pub parent:i16,pub position:[f32;3],pub rotation:[f32;4]}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct ModelRig{pub checksum:u32,pub nodes:Vec<ModelBone>,pub indices:Vec<u16>,pub weights:Vec<f32>}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Encounter {
    pub name: String,
    pub squads: Vec<String>,
    pub team: u16,
    /// None means unavailable/unreadable, including old inspection caches.
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub details: Option<EncounterDetails>,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct EncounterDetails {
    pub flags:u32,
    pub manual_bsp_index:i16,
    pub squads:Vec<EncounterSquad>,
    pub firing_positions:Vec<AiFiringPosition>,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct AiMovePosition {pub position:[f32;3],pub facing:f32,pub weight:f32,pub wait_seconds:[f32;2],pub animation:i16,pub sequence_id:i8}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct SquadFiringGroups {pub attacking:u32,pub attacking_search:u32,pub attacking_guard:u32,pub defending:u32,pub defending_search:u32,pub defending_guard:u32}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct EncounterSquad {
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub major_upgrade:Option<u16>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub automatic_migration:Option<bool>,
    pub name:String,
    pub actor_palette_index:i16,
    pub actor_variant_tag_id:Option<u32>,
    pub normal_count:i16,
    pub insane_count:i16,
    pub initial_state:u16,
    pub return_state:u16,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub move_positions:Option<Vec<AiMovePosition>>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub firing_groups:Option<SquadFiringGroups>,
    pub starting_locations:Vec<AiStartingLocation>,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct AiStartingLocation {
    pub position:[f32;3],
    pub facing:f32,
    pub flags:u8,
    pub initial_state:u16,
    pub return_state:u16,
    pub actor_palette_index:i16,
    pub actor_variant_tag_id:Option<u32>,
    pub command_list:i16,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct AiFiringPosition {
    pub position:[f32;3],
    pub group_index:u16,
    pub cluster_index:i16,
    pub surface_index:u32,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Script {
    pub name: String,
    pub script_type: u16,
    pub return_type: u16,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Resource {
    pub name: String,
    pub required: bool,
    pub found: bool,
    pub reason: String,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct PlayerStartingProfile {
    pub name:String,
    pub health:f32,
    pub shields:f32,
    pub primary_weapon_tag_id:Option<u32>,
    pub primary_loaded:i16,
    pub primary_reserved:i16,
    pub secondary_weapon_tag_id:Option<u32>,
    pub secondary_loaded:i16,
    pub secondary_reserved:i16,
    pub fragmentation_grenades:i8,
    pub plasma_grenades:i8,
    pub grenade_type2:i8,
    pub grenade_type3:i8,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapInspection {
    /// None means an older inspection or unreadable native data, not an empty loadout.
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub player_starting_profiles: Option<Vec<PlayerStartingProfile>>,
    pub header: MapHeader,
    /// Tag-data checksum, distinct from the cache-header CRC used by the game loader.
    #[serde(default)]
    pub tag_checksum: Option<u32>,
    pub sha256: String,
    pub tags: Vec<Tag>,
    pub objects: Vec<SceneObject>,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub authored_object_names: std::collections::BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub trigger_volumes: Vec<ScenarioLogicVolume>,
    #[serde(default)]
    pub decals: Vec<SceneDecal>,
    pub mesh: MeshData,
    #[serde(default)]
    pub render_mesh: Option<MeshData>,
    #[serde(default)]
    pub model_meshes: std::collections::HashMap<u32, MeshData>,
    pub encounters: Vec<Encounter>,
    pub scripts: Vec<Script>,
    pub resources: Vec<Resource>,
    pub diagnostics: Vec<Diagnostic>,
    pub scenario_path: String,
}

pub fn hash_file(path: &Path) -> Result<String> {
    let f = File::open(path)?;
    const MAX_HASH_BYTES: u64 = 2 * 1024 * 1024 * 1024;
    if f.metadata()?.len() > MAX_HASH_BYTES {
        return invalid("File exceeds the 2 GiB hashing safety limit");
    }
    let mut f = f.take(MAX_HASH_BYTES + 1);
    let mut hash = Sha256::new();
    let mut buf = [0u8; 65536];
    let mut total = 0u64;
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        total += n as u64;
        if total > MAX_HASH_BYTES {
            return invalid("File grew beyond the 2 GiB hashing safety limit");
        }
        hash.update(&buf[..n]);
    }
    Ok(crate::hex_bytes(hash.finalize()))
}
pub fn inspect_header(path: &Path) -> Result<MapHeader> {
    let mut f = File::open(path)?;
    let size = f.metadata()?.len();
    let mut b = [0; 2048];
    f.read_exact(&mut b)
        .map_err(|_| SparkError::Invalid("Map is shorter than its header".into()))?;
    parse_header(&b, size)
}

pub fn read_cache(path: &Path) -> Result<(MapHeader, Vec<u8>)> {
    let (header, bytes, _) = read_cache_snapshot(path)?;
    Ok((header, bytes))
}
/// Parse and hash the same bounded file snapshot before any working-buffer normalization.
pub(crate) fn read_cache_snapshot(path: &Path) -> Result<(MapHeader, Vec<u8>, String)> {
    let (header,bytes,sha256)=read_original_cache_snapshot(path)?;
    let bytes=normalize_cache_snapshot(&header,bytes)?;
    Ok((header,bytes,sha256))
}
/// Share the Vec itself. Converting Vec<u8> into Arc<[u8]> allocates and
/// copies every map byte for each independent texture, model or sound batch.
/// One bounded immutable decompression cache. Every caller still reads and
/// hashes the entire original file; a timestamp or path never proves identity.
/// Serializing normalization also prevents simultaneous texture batches from
/// each inflating the same Xbox campaign into another hundreds-of-MiB buffer.
pub(crate) fn read_cache_snapshot_shared(path: &Path) -> Result<(MapHeader, Arc<Vec<u8>>, String)> {
    static XBOX: OnceLock<Mutex<Option<(String, Arc<Vec<u8>>)>>> = OnceLock::new();
    let (header, original, hash) = read_original_cache_snapshot(path)?;
    if header.version != 5 || !header.compressed || header.declared_size > 320 * 1024 * 1024 {
        let bytes = normalize_cache_snapshot(&header, original)?;
        return Ok((header, Arc::new(bytes), hash));
    }
    let mut cached = XBOX.get_or_init(|| Mutex::new(None)).lock()
        .map_err(|_| SparkError::Invalid("Xbox snapshot cache lock failed".into()))?;
    if let Some((identity, bytes)) = cached.as_ref().filter(|(identity, _)| identity == &hash) {
        return Ok((header, Arc::clone(bytes), identity.clone()));
    }
    let bytes = Arc::new(normalize_cache_snapshot(&header, original)?);
    *cached = Some((hash.clone(), Arc::clone(&bytes)));
    Ok((header, bytes, hash))
}
/// A metadata cache hit verifies all original bytes without decompressing a
/// payload which will not be inspected. The original SHA remains the identity.
pub(crate) fn read_original_cache_snapshot(path:&Path)->Result<(MapHeader,Vec<u8>,String)>{
    let file = File::open(path)?;
    let length = file.metadata()?.len();
    if length > MAX_CACHE_BYTES {
        return invalid(format!("Cache exceeds this reader's {} MiB memory safety limit. Use installed tool adapters for larger maps.",MAX_CACHE_BYTES/1024/1024));
    }
    // One extra byte detects a growing source without doubling a large allocation.
    let mut bytes = Vec::new();
    bytes.try_reserve_exact(length as usize + 1)
        .map_err(|_| SparkError::Invalid("Insufficient memory to read this map. Close unused maps and retry.".into()))?;
    file.take(length + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 != length {
        return invalid("Map size changed while reading. Wait for the map to finish saving and reopen it.");
    }
    let header = parse_header(&bytes, bytes.len() as u64)?;
    if header.declared_size as u64 > MAX_CACHE_BYTES {
        return invalid("Declared cache size exceeds the memory safety limit");
    }
    let sha256 = crate::hex_bytes(Sha256::digest(&bytes));
    Ok((header,bytes,sha256))
}
pub(crate) fn normalize_cache_snapshot(header:&MapHeader,mut bytes:Vec<u8>)->Result<Vec<u8>>{
    if header.legacy_tag_size_repair {
        bytes[0x14..0x18].copy_from_slice(&header.tag_size.to_le_bytes());
    }
    if header.compressed {
        let mut decoded = bytes[..2048].to_vec();
        let mut z = flate2::read::ZlibDecoder::new(&bytes[2048..]);
        z.by_ref()
            .take(header.declared_size as u64 - 2048 + 1)
            .read_to_end(&mut decoded)?;
        if decoded.len() != header.declared_size as usize {
            return invalid("Xbox decompression length does not match its header");
        }
        bytes = decoded;
    }
    Ok(bytes)
}
struct Space {
    begin: usize,
    end: usize,
    address: u32,
}
impl Space {
    fn pointer(&self, value: u32, len: usize) -> Result<usize> {
        let delta = value.checked_sub(self.address).ok_or_else(|| {
            SparkError::Invalid(format!("Pointer 0x{value:X} precedes its tag region"))
        })? as usize;
        let offset = self
            .begin
            .checked_add(delta)
            .ok_or_else(|| SparkError::Invalid("Pointer overflow".into()))?;
        if offset.checked_add(len).is_none_or(|end| end > self.end) {
            return invalid(format!(
                "Pointer 0x{value:X} points outside its tag/BSP region"
            ));
        }
        Ok(offset)
    }
    fn block(&self, r: &Reader, at: usize, stride: usize, max: usize) -> Result<(usize, usize)> {
        let count = r.u32(at)? as usize;
        if count > max {
            return invalid(format!("Reflexive count {count} exceeds {max}"));
        }
        if count == 0 {
            return Ok((0, 0));
        }
        let len = count
            .checked_mul(stride)
            .ok_or_else(|| SparkError::Invalid("Reflexive length overflow".into()))?;
        let o = self.pointer(r.u32(at + 4)?, len)?;
        r.bytes(o, len)?;
        Ok((o, count))
    }
}

/// A compiled scenario's actual HUD dependency and ordered native messages.
/// Panels retain button icons separately; converting them to text would lose data.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all="camelCase")]
pub struct ScenarioHudMessages {
    pub tag_id: u32,
    pub tag_path: String,
    pub messages: Vec<NativeHudMessage>,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all="camelCase")]
pub struct NativeHudMessage {
    pub name: String,
    pub panels: Vec<NativeHudPanel>,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag="kind",content="value",rename_all="camelCase")]
pub enum NativeHudPanel { Text(String), Button(u8) }

fn cache_tag_space(r:&Reader,header:&MapHeader)->Result<Space> {
    let begin=header.tag_offset as usize;
    let end=begin.checked_add(header.tag_size as usize)
        .ok_or_else(||SparkError::Invalid("Tag region length overflow".into()))?;
    r.bytes(begin,header.tag_size as usize)?;
    let tag_header=if header.version==5 {0x24}else{0x28};
    if r.u32(begin+tag_header-4)?!=0x74616773 {return invalid("Invalid native tag-index signature");}
    let address=match header.version {
        5=>0x803a6000,6=>0x4bf10000,
        13=>r.u32(begin)?.checked_sub(0x28).ok_or_else(||SparkError::Invalid("Invalid MCC tag index pointer".into()))?,
        _=>0x40440000,
    };
    Ok(Space{begin,end,address})
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LinkedBspRange {
    file_offset: u32,
    linked_address: u32,
    bytes: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ResidentTagMemory {
    base_address: u32,
    end_address: u32,
    capacity_bytes: u32,
    tag_data_bytes: u32,
    largest_bsp_bytes: u32,
    pub(crate) resident_bytes: u32,
    linked_bsp_ranges_overlap: bool,
    bsp_ranges: Vec<LinkedBspRange>,
}

/// Verify the exact Invader cache's linked address window and resident cost.
/// External banks must already have been excluded by the caller.
pub(crate) fn verify_resident_tag_window(
    path: &Path,
    inspection: &MapInspection,
    base: u32,
    capacity: u32,
) -> Result<ResidentTagMemory> {
    let (header, bytes, hash) = read_cache_snapshot_shared(path)?;
    if hash != inspection.sha256 {
        return invalid("Cache changed before tag memory validation");
    }
    let scenario = inspection.tags.iter()
        .find(|tag| tag.class == "scnr" && tag.path == inspection.scenario_path)
        .and_then(|tag| tag.data_offset)
        .ok_or_else(|| SparkError::Invalid("Resident scenario data is unavailable".into()))?;
    resident_tag_window(&Reader(&bytes), &header, scenario as usize, base, capacity)
}

fn resident_tag_window(
    reader: &Reader,
    header: &MapHeader,
    scenario: usize,
    base: u32,
    capacity: u32,
) -> Result<ResidentTagMemory> {
    let tags = cache_tag_space(reader, header)?;
    let end = base.checked_add(capacity)
        .ok_or_else(|| SparkError::Invalid("Tag window address overflow".into()))?;
    let static_end = base.checked_add(header.tag_size)
        .ok_or_else(|| SparkError::Invalid("Tag data address overflow".into()))?;
    if tags.address != base || static_end > end || scenario < tags.begin
        || scenario.checked_add(0x5b0).is_none_or(|offset| offset > tags.end)
    {
        return invalid("Tag data or scenario is outside the target's linked address window");
    }

    let (table, count) = tags.block(reader, scenario + 0x5a4, 32, 16)?;
    if count == 0 {
        return invalid("Connected cache has no resident structure BSP");
    }
    let mut largest_bsp_bytes = 0;
    let mut bsp_ranges: Vec<LinkedBspRange> = Vec::with_capacity(count);
    for index in 0..count {
        let row = table + index * 32;
        let file_offset = reader.u32(row)?;
        let begin = file_offset as usize;
        let size = reader.u32(row + 4)?;
        let address = reader.u32(row + 8)?;
        let bsp_end = begin.checked_add(size as usize)
            .ok_or_else(|| SparkError::Invalid("Structure BSP file range overflow".into()))?;
        if size < 24 || begin < 2048 || (begin < tags.end && bsp_end > tags.begin)
            || address < static_end || address.checked_add(size) != Some(end)
        {
            return invalid("Structure BSP crosses tag data or its linked address window");
        }
        if bsp_ranges.iter().any(|previous| {
            let previous_start = u64::from(previous.file_offset);
            u64::from(file_offset) < previous_start + u64::from(previous.bytes)
                && previous_start < bsp_end as u64
        }) {
            return invalid("Structure BSP file ranges overlap");
        }
        reader.bytes(begin, size as usize)?;
        let bsp = Space { begin, end: bsp_end, address };
        bsp.pointer(reader.u32(begin)?, 648)?;
        largest_bsp_bytes = largest_bsp_bytes.max(size);
        bsp_ranges.push(LinkedBspRange { file_offset, linked_address: address, bytes: size });
    }
    Ok(ResidentTagMemory {
        base_address: base,
        end_address: end,
        capacity_bytes: capacity,
        tag_data_bytes: header.tag_size,
        largest_bsp_bytes,
        resident_bytes: header.tag_size + largest_bsp_bytes,
        // Every validated Invader BSP is linked against the same window end.
        linked_bsp_ranges_overlap: bsp_ranges.len() > 1,
        bsp_ranges,
    })
}

#[cfg(test)]
mod resident_tag_window_tests {
    use super::*;

    #[test]
    fn native_tag_windows_reject_overlap_wrong_layout_and_escaping_pointers() {
        const NEW_BSP: usize = 4096;
        const BSP_SIZE: u32 = 1024;
        const TAGS: usize = 2048;
        const SCENARIO: usize = TAGS + 0x40;
        const REF: usize = 3904;
        for (version, base, capacity) in [(609u32, 0x4044_0000u32, 23 << 20), (13, 0x5000_0000, 64 << 20)] {
            let mut bytes = vec![0u8; NEW_BSP + BSP_SIZE as usize];
            let put = |bytes: &mut [u8], at, value: u32| bytes[at..at + 4].copy_from_slice(&value.to_le_bytes());
            put(&mut bytes, 0, 0x6865_6164);
            put(&mut bytes, 4, version);
            put(&mut bytes, 0x10, TAGS as u32);
            put(&mut bytes, 0x14, (NEW_BSP - TAGS) as u32);
            bytes[0x20..0x23].copy_from_slice(b"map");
            put(&mut bytes, 0x7fc, 0x666f_6f74);
            put(&mut bytes, TAGS, base + 40);
            put(&mut bytes, TAGS + 36, 0x7461_6773);
            put(&mut bytes, SCENARIO + 0x5a4, 1);
            put(&mut bytes, SCENARIO + 0x5a8, base + (REF - TAGS) as u32);
            put(&mut bytes, REF, NEW_BSP as u32);
            put(&mut bytes, REF + 4, BSP_SIZE);
            let address = base + capacity - BSP_SIZE;
            put(&mut bytes, REF + 8, address);
            put(&mut bytes, NEW_BSP, address + 24);
            let header = parse_header(&bytes, bytes.len() as u64).unwrap();
            let validated = resident_tag_window(&Reader(&bytes), &header, SCENARIO, base, capacity).unwrap();
            assert_eq!(validated.resident_bytes, (NEW_BSP - TAGS) as u32 + BSP_SIZE);
            assert!(!validated.linked_bsp_ranges_overlap);

            let mut pair = bytes.clone();
            let second = NEW_BSP + BSP_SIZE as usize;
            pair.resize(second + BSP_SIZE as usize, 0);
            put(&mut pair, SCENARIO + 0x5a4, 2);
            put(&mut pair, REF + 32, second as u32);
            put(&mut pair, REF + 36, BSP_SIZE);
            put(&mut pair, REF + 40, address);
            put(&mut pair, second, address + 24);
            let pair_header = parse_header(&pair, pair.len() as u64).unwrap();
            let validated_pair = resident_tag_window(&Reader(&pair), &pair_header, SCENARIO, base, capacity).unwrap();
            assert_eq!(validated_pair.bsp_ranges.len(), 2);
            assert_eq!(validated_pair.bsp_ranges[1].file_offset, second as u32);
            assert_eq!(validated_pair.bsp_ranges[1].linked_address, address);
            assert_eq!(validated_pair.resident_bytes, validated.resident_bytes);
            assert!(validated_pair.linked_bsp_ranges_overlap);
            put(&mut pair, REF + 32, NEW_BSP as u32);
            assert!(resident_tag_window(&Reader(&pair), &pair_header, SCENARIO, base, capacity)
                .err().unwrap().to_string().contains("file ranges overlap"));
            assert!(resident_tag_window(&Reader(&bytes), &header, SCENARIO, base, 32 << 20).is_err());
            for (at, invalid) in [(REF, TAGS as u32), (REF + 4, u32::MAX), (REF + 8, base + 1), (NEW_BSP, address + 800)] {
                let mut broken = bytes.clone();
                put(&mut broken, at, invalid);
                assert!(resident_tag_window(&Reader(&broken), &header, SCENARIO, base, capacity).is_err());
            }
        }
    }
}

/// Read the clip-plane portals of an exact, single-BSP connected cache.
/// Layout follows the native ScenarioStructureBSPClusterPortal definition.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompiledPortal {
    pub front_cluster: i16,
    pub back_cluster: i16,
    pub flags: u32,
    pub ring: Vec<[f64; 3]>,
}

/// Reads cluster adjacency and the exact compiled polygons of one native BSP.
/// Layout follows the pinned Invader ScenarioStructureBSPClusterPortal schema.
pub fn compiled_portals(
    path: &Path,
    inspection: &MapInspection,
    bsp_index: usize,
) -> Result<Vec<CompiledPortal>> {
    Ok(read_compiled_portals(path, inspection, bsp_index, false)?.0)
}

/// Keep doorway outlines and visibility bits bound to one inspected snapshot.
/// Portal-only callers need neither a PVS copy nor a visibility requirement.
pub(crate) fn compiled_portals_with_pvs(
    path: &Path,
    inspection: &MapInspection,
    bsp_index: usize,
) -> Result<(Vec<CompiledPortal>, usize, Vec<u8>)> {
    read_compiled_portals(path, inspection, bsp_index, true)
}

fn read_compiled_portals(
    path: &Path,
    inspection: &MapInspection,
    bsp_index: usize,
    include_visibility: bool,
) -> Result<(Vec<CompiledPortal>, usize, Vec<u8>)> {
    let (header, bytes, sha) = read_cache_snapshot_shared(path)?;
    if sha != inspection.sha256 {
        return invalid("Connected cache changed before its visibility cuts were read");
    }
    let reader = Reader(&bytes);
    let tags = cache_tag_space(&reader, &header)?;
    let scenario = inspection.tags.iter()
        .find(|tag| tag.class == "scnr" && tag.path == inspection.scenario_path)
        .and_then(|tag| tag.data_offset)
        .ok_or_else(|| SparkError::Invalid("Scenario is missing from the connected cache".into()))? as usize;
    let (reference, count) = tags.block(&reader, scenario + 0x5a4, 32, 16)?;
    if bsp_index >= count {
        return invalid("Selected native BSP is missing");
    }
    let reference = reference + bsp_index * 32;
    let begin = reader.u32(reference)? as usize;
    let size = reader.u32(reference + 4)? as usize;
    reader.bytes(begin, size)?;
    let bsp = Space { begin, end: begin + size, address: reader.u32(reference + 8)? };
    let root = bsp.pointer(reader.u32(begin)?, 648)?;
    // The 128-reference limit applies to one cluster, not the BSP portal table.
    let (portals, count) = bsp.block(&reader, root + 0x154, 64, 512)?;
    let mut rings = Vec::with_capacity(count);
    for index in 0..count {
        let row = portals + index * 64;
        let flags = reader.u32(row + 24)?;
        let (vertices, count) = bsp.block(&reader, row + 52, 12, 128)?;
        let mut ring = Vec::with_capacity(count);
        for vertex in 0..count {
            let at = vertices + vertex * 12;
            ring.push(vec3(&reader, at)?.map(f64::from));
        }
        rings.push(CompiledPortal {
            front_cluster: reader.u16(row)? as i16,
            back_cluster: reader.u16(row + 2)? as i16,
            flags,
            ring,
        });
    }
    if !include_visibility {
        return Ok((rings, 0, Vec::new()));
    }
    // Same compiled cluster block and data descriptor as bsp_audio::inspect.
    let (_, clusters) = bsp.block(&reader, root + 0x134, 104, 8192)?;
    let length = reader.u32(root + 0x140)? as usize;
    if length > 16 * 1024 * 1024 {
        return invalid("The built map's visibility data exceeds 16 MiB");
    }
    let visibility = if length == 0 {
        Vec::new()
    } else {
        let at = bsp.pointer(reader.u32(root + 0x140 + 12)?, length)?;
        reader.bytes(at, length)?.to_vec()
    };
    Ok((rings, clusters, visibility))
}

/// Read the real scenario HUD reference and resident HMT payload from the same
/// content identity as inspection. No resource-map guessing or fallback strings.
/// Native layout: scenario dependency 0x594; HMT root128, elements2, messages64.
/// Format provenance: pinned Invader HUD/scenario definitions, not engine code.
pub fn scenario_hud_messages(path:&Path,inspection:&MapInspection)->Result<Option<ScenarioHudMessages>> {
    let (header,bytes,hash)=read_cache_snapshot_shared(path)?;
    if hash!=inspection.sha256 {return invalid("HUD source changed after map inspection");}
    let r=Reader(&bytes);
    let space=cache_tag_space(&r,&header)?;
    let scenario_id=r.u32(space.begin+4)?;
    let scenarios=inspection.tags.iter().filter(|tag|tag.id==scenario_id&&tag.class=="scnr"&&tag.path==inspection.scenario_path).collect::<Vec<_>>();
    if scenarios.len()!=1||scenarios[0].external {return invalid("Native HUD scenario identity is missing or ambiguous");}
    let body=|tag:&Tag,size:usize|->Result<usize>{
        let at=tag.data_offset.ok_or_else(||SparkError::Invalid("Native HUD tag body is unavailable".into()))?;
        if at<space.begin||at.checked_add(size).is_none_or(|end|end>space.end){return invalid("Native HUD body escapes the tag region");}
        r.bytes(at,size)?;Ok(at)
    };
    let scenario=body(scenarios[0],0x5b0)?;
    let reference=scenario+0x594;
    let id=r.u32(reference+12)?;
    if id==u32::MAX {return Ok(None);}
    if r.fourcc(reference)?!="hmt " {return invalid("Scenario HUD dependency is not native hud_message_text");}
    let tags=inspection.tags.iter().filter(|tag|tag.id==id&&tag.class=="hmt ").collect::<Vec<_>>();
    if tags.len()!=1||tags[0].external {return invalid("Scenario HUD dependency is missing, ambiguous or external; resident readback is required");}
    let at=body(tags[0],128)?;
    let text_bytes=r.u32(at)? as usize;
    if text_bytes>65536||text_bytes%2!=0 {return invalid("Native HUD UTF-16 blob has an invalid byte length");}
    // HUD text is compiled resident TagDataOffset data, not a file-offset bank.
    // Pointer64 reserves the high word; current native cache address spaces are32-bit.
    if r.u32(at+4)?!=0||r.u32(at+16)?!=0 {return invalid("Native HUD text uses unsupported external or wide-pointer data");}
    let text_at=if text_bytes==0 {0}else{space.pointer(r.u32(at+12)?,text_bytes)?};
    let text=if text_bytes==0 {&[][..]}else{r.bytes(text_at,text_bytes)?};
    let units=text.chunks_exact(2).map(|pair|u16::from_le_bytes([pair[0],pair[1]])).collect::<Vec<_>>();
    let (elements,element_count)=space.block(&r,at+20,2,8192)?;
    let (rows,count)=space.block(&r,at+32,64,1024)?;
    let messages=decode_hud_messages(&r,&units,elements,element_count,rows,count,false)?;
    Ok(Some(ScenarioHudMessages{tag_id:id,tag_path:tags[0].path.clone(),messages}))
}

// Shared semantic decoder: cache indices are little-endian, HEK source indices
// big-endian. UTF-16 text blobs remain little-endian in both formats.
fn decode_hud_messages(r:&Reader,units:&[u16],elements:usize,element_count:usize,rows:usize,count:usize,big_endian:bool)->Result<Vec<NativeHudMessage>> {
    let index_at=|at|->Result<usize>{let bytes=r.bytes(at,2)?;let value=if big_endian {u16::from_be_bytes([bytes[0],bytes[1]])}else{u16::from_le_bytes([bytes[0],bytes[1]])};Ok(value as usize)};
    let mut messages=Vec::with_capacity(count);
    let mut names=std::collections::HashSet::new();
    let mut decoded_units=0usize;
    let mut decoded_panels=0usize;
    for index in 0..count {
        let row=rows+index*64;
        let name=r.string(row,32)?;
        if name.is_empty()||!names.insert(name.clone()){return invalid("Native HUD message names are empty or duplicated");}
        let mut cursor=index_at(row+32)?;
        let first=index_at(row+34)?;
        let panels=r.bytes(row+36,1)?[0] as usize;
        if first.checked_add(panels).is_none_or(|end|end>element_count)||cursor>units.len(){return invalid("Native HUD message indices escape their declared data");}
        decoded_panels+=panels;
        if decoded_panels>8192 {return invalid("Native HUD repeated panel references exceed bounded readback");}
        let mut decoded=Vec::with_capacity(panels);
        for panel in first..first+panels {
            let element=r.bytes(elements+panel*2,2)?;
            match element[0] {
                0=>{
                    let length=element[1] as usize;
                    if length==0||cursor.checked_add(length).is_none_or(|end|end>units.len()){return invalid("Native HUD text panel escapes its UTF-16 blob");}
                    let part=&units[cursor..cursor+length];
                    if part[length-1]!=0||part[..length-1].contains(&0){return invalid("Native HUD text panel has an invalid terminator");}
                    decoded_units+=length;
                    if decoded_units>65536 {return invalid("Native HUD repeated text references exceed bounded readback");}
                    let text=String::from_utf16(&part[..length-1]).map_err(|_|SparkError::Invalid("Native HUD text contains invalid UTF-16".into()))?;
                    decoded.push(NativeHudPanel::Text(text));cursor+=length;
                },
                1=>decoded.push(NativeHudPanel::Button(element[1])),
                _=>return invalid("Native HUD message contains an unsupported panel type"),
            }
        }
        messages.push(NativeHudMessage{name,panels:decoded});
    }
    Ok(messages)
}

/// Read-only native HEK HMT source, with a hash over the exact bytes decoded.
/// Serialization provenance is the pinned Invader HEK reader/generator. This
/// never writes a native tag and does not establish compiler acceptance.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all="camelCase")]
pub struct HudSourceTag { pub sha256:String, pub messages:Vec<NativeHudMessage> }
pub fn read_hud_source_tag(path:&Path)->Result<HudSourceTag> {
    const MAX:usize=64+128+65536+8192*2+1024*64;
    crate::reject_links(path)?;
    let file=File::open(path)?;
    if file.metadata()?.len()>MAX as u64 {return invalid("Native HUD source exceeds its format capacity");}
    let mut bytes=vec![];file.take(MAX as u64+1).read_to_end(&mut bytes)?;
    if bytes.len()>MAX {return invalid("Native HUD source grew beyond its format capacity");}
    let r=Reader(&bytes);r.bytes(0,192)?;
    let be32=|at|->Result<usize>{Ok(u32::from_be_bytes(r.bytes(at,4)?.try_into().unwrap())as usize)};
    if r.bytes(36,4)?!=b"hmt "||r.bytes(60,4)?!=b"blam"||be32(44)?!=64||r.bytes(56,2)?!=[0,1] {
        return invalid("Expected a standard version1 big-endian HEK hud_message_text tag");
    }
    let text_bytes=be32(64)?;let element_count=be32(64+20)?;let count=be32(64+32)?;
    if text_bytes>65536||text_bytes%2!=0||element_count>8192||count>1024 {return invalid("Native HUD source counts exceed format capacity");}
    // This root has no dependencies/nested arrays: serialized children follow
    // the128-byte body as text blob, element records, then message records.
    let elements=192+text_bytes;let rows=elements+element_count*2;
    if rows+count*64!=bytes.len(){return invalid("Native HUD source is truncated or contains unrecognized trailing data");}
    let units=r.bytes(192,text_bytes)?.chunks_exact(2).map(|pair|u16::from_le_bytes([pair[0],pair[1]])).collect::<Vec<_>>();
    let messages=decode_hud_messages(&r,&units,elements,element_count,rows,count,true)?;
    Ok(HudSourceTag{sha256:crate::hex_bytes(Sha256::digest(&bytes)),messages})
}

/// Read standard loose HEK Unicode strings in native index order.
pub fn read_unicode_string_source_tag(path: &Path) -> Result<Vec<String>> {
    const MAX: usize = 2 * 1024 * 1024;
    crate::reject_links(path)?;
    let mut bytes = Vec::new();
    File::open(path)?.take(MAX as u64 + 1).read_to_end(&mut bytes)?;
    let r = Reader(&bytes);
    let be32 = |offset| -> Result<usize> {
        Ok(u32::from_be_bytes(r.bytes(offset, 4)?.try_into().unwrap()) as usize)
    };
    if bytes.len() > MAX || r.bytes(36, 4)? != b"ustr" || r.bytes(60, 4)? != b"blam"
        || be32(44)? != 64 || r.bytes(56, 2)? != [0, 1] {
        return invalid("Expected a bounded version 1 HEK unicode_string_list tag");
    }
    let count = be32(64)?;
    if count > i16::MAX as usize { return invalid("Native object-name list exceeds the control index range"); }
    let mut data = 76 + count * 20;
    r.bytes(0, data)?;
    let mut strings = Vec::with_capacity(count);
    for index in 0..count {
        let size = be32(76 + index * 20)?;
        if size < 2 || size % 2 != 0 { return invalid("Native Unicode string has an invalid size"); }
        let units: Vec<_> = r.bytes(data, size)?.chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
        let text = units.strip_suffix(&[0]).ok_or_else(|| crate::SparkError::Invalid("Native Unicode string is missing its terminator".into()))?;
        if text.contains(&0) { return invalid("Native Unicode string contains an embedded terminator"); }
        strings.push(String::from_utf16(text).map_err(|_| crate::SparkError::Invalid("Native Unicode string contains invalid UTF-16".into()))?);
        data += size;
    }
    if data != bytes.len() { return invalid("Native object-name list contains unrecognized trailing data"); }
    Ok(strings)
}

/// Verify standard CE cache bytes with the same bounded tag and BSP readers
/// used by the editor. This check does not include external resource banks.
pub(crate) fn verify_ce_cache(path: &Path, inspection: &MapInspection) -> Result<()> {
    let (header, bytes, sha256) = read_cache_snapshot_shared(path)?;
    if sha256 != inspection.sha256 {
        return invalid("CE cache changed after inspection");
    }
    verify_ce_cache_snapshot(&header, &bytes, inspection)
}

fn verify_ce_cache_snapshot(header: &MapHeader, bytes: &[u8], inspection: &MapInspection) -> Result<()> {
    if ce_cache_checksum(header, bytes, inspection)? != header.crc32 {
        return invalid("CE cache checksum mismatch");
    }
    Ok(())
}

fn ce_cache_checksum(header: &MapHeader, bytes: &[u8], inspection: &MapInspection) -> Result<u32> {
    if header.version != 609 || header.compressed || header.extended
        || header.legacy_tag_size_repair || header.declared_size as usize != bytes.len()
    {
        return invalid("Native validation requires a complete standard CE609 cache");
    }
    let reader = Reader(bytes);
    let space = cache_tag_space(&reader, header)?;
    let table = space.pointer(reader.u32(space.begin)?, inspection.tags.len() * 32)?;
    let mut identities = std::collections::HashSet::new();
    for tag in &inspection.tags {
        let name = tag.path.replace('\\', "/").to_ascii_lowercase();
        if !identities.insert((&tag.class, name)) || crate::tag_exchange::extension(&tag.class).is_err() {
            return invalid(format!("Unsupported or ambiguous CE tag identity: {} ({})", tag.path, tag.class));
        }
        if reader.u32(table + tag.index * 32 + 20)? == u32::MAX {
            return invalid(format!("CE cache contains an unresolved tag stub: {}", tag.path));
        }
    }
    let scenario = inspection.tags.iter()
        .find(|tag| tag.class == "scnr" && tag.path == inspection.scenario_path)
        .and_then(|tag| tag.data_offset)
        .ok_or_else(|| crate::SparkError::Invalid("Compiled CE scenario is missing".into()))? as usize;
    if scenario.checked_add(0x5b0).is_none_or(|end| end > space.end) {
        return invalid("Compiled CE scenario runs outside its tag region");
    }
    let (references, count) = space.block(&reader, scenario + 0x5a4, 32, 16)?;
    if count == 0 {
        return invalid("Compiled CE scenario has no structure BSP");
    }
    // The CE checksum covers scenario-order BSP spans, the model span, then the
    // tag region. Use the existing CRC primitive without hashing padding gaps.
    let mut crc = flate2::Crc::new();
    for slot in 0..count {
        let row = references + slot * 32;
        let offset = reader.u32(row)? as usize;
        let size = reader.u32(row + 4)? as usize;
        if offset < 2048 || size < 24 || offset.checked_add(size).is_none_or(|end| end > space.begin) {
            return invalid("CE structure BSP span falls outside the compiled data region");
        }
        crc.update(reader.bytes(offset, size)?);
    }
    let model_offset = reader.u32(space.begin + 20)? as usize;
    let model_size = reader.u32(space.begin + 32)? as usize;
    if model_size > 0 {
        if model_offset < 2048 || model_offset.checked_add(model_size).is_none_or(|end| end > space.begin) {
            return invalid("CE model span falls outside the compiled data region");
        }
        crc.update(reader.bytes(model_offset, model_size)?);
    }
    crc.update(reader.bytes(space.begin, space.end - space.begin)?);
    Ok(!crc.sum())
}

#[test]
fn native_ce_validation_checks_a_real_cache_without_invader() {
    let Some(path) = std::env::var_os("SPARK_QA_NATIVE_CE_CACHE").map(std::path::PathBuf::from) else {
        return;
    };
    let (header, bytes, sha256) = read_cache_snapshot_shared(&path).unwrap();
    let original = inspect_snapshot(&path, None, header.clone(), &bytes, sha256, false).unwrap();
    verify_ce_cache(&path, &original).unwrap();

    let mut damaged = bytes.to_vec();
    let position = header.tag_offset as usize + header.tag_size as usize - 1;
    damaged[position] ^= 0x80;
    let error = verify_ce_cache_snapshot(&header, &damaged, &original).unwrap_err();
    assert!(error.to_string().contains("checksum mismatch"), "{error}");
}

pub fn inspect_map(path: &Path, resource_directory: Option<&Path>) -> Result<MapInspection> {
    let (header, bytes, sha256) = read_cache_snapshot_shared(path)?;
    inspect_snapshot(path,resource_directory,header,&bytes,sha256,true)
}
// Native loose-tag extraction collapses duplicate separators and appends the
// tag class extension, including for a cache path with an empty basename.
pub(crate) fn validate_cache_tag_path(name: &str) -> Result<()> {
    let normalized = name.replace('\\', "/");
    if normalized.starts_with('/') {
        return invalid("An absolute cache tag path cannot be extracted");
    }
    let collapsed = normalized.split('/').filter(|part| !part.is_empty()).collect::<Vec<_>>().join("/");
    let validation_path = if name.ends_with(['\\', '/']) {
        format!("{collapsed}/__unnamed")
    } else {
        collapsed
    };
    crate::safe_relative(&validation_path)?;
    Ok(())
}

#[test]
fn cache_tag_path_admits_legacy_separators_without_admitting_unsafe_paths() {
    assert!(validate_cache_tag_path(r"levels\test\icefields\scenery\\mp_tree_pine_snow_tall\mp_tree_pine_snow_tall").is_ok());
    assert!(validate_cache_tag_path("effects/particles/").is_ok());
    for unsafe_path in [r"\levels\test", r"C:\levels\test", r"levels\\..\test", "levels/aux/test", "levels/bad./test"] {
        assert!(validate_cache_tag_path(unsafe_path).is_err(), "{unsafe_path:?}");
    }
}

/// Metadata consumers can reuse one verified immutable file snapshot. The map
/// viewer always uses inspect_map, including every supported object model.
fn read_cache_tag_directory(r: &Reader<'_>, header: &MapHeader) -> Result<(Space, Vec<Tag>)> {
    let start = header.tag_offset as usize;
    let tag_header = if header.version == 5 { 0x24 } else { 0x28 };
    if header.version == 5 && r.u32(start)? == 0x40440028 { return invalid("Open Stubbs maps in Map library → Halo 2 & Stubbs."); }
    if r.u32(start + tag_header - 4)? != 0x74616773 {
        return invalid("Tag index signature is invalid. Protected/extended maps and compressed MCC chunks require an external decoder; no tags were guessed.");
    }
    let array_ptr = r.u32(start)?;
    let space=cache_tag_space(r,header)?;
    let count = r.u32(start + 0xc)? as usize;
    if count == 0 || count > MAX_TAGS {
        return invalid(format!("Invalid tag count {count}; maximum {MAX_TAGS}"));
    }
    let table = space.pointer(array_ptr, count * 32)?;
    let mut tags = Vec::with_capacity(count);
    let mut ids = std::collections::HashSet::new();
    for i in 0..count {
        let at = table + i * 32;
        let class = r.fourcc(at)?;
        let id = r.u32(at + 12)?;
        if !ids.insert(id) {
            return invalid("Duplicate tag identifiers indicate a protected or corrupt cache");
        }
        let path_at = space.pointer(r.u32(at + 16)?, 1)?;
        let name = r.string(path_at, (space.end - path_at).min(1024))?;
        validate_cache_tag_path(&name).map_err(|_| {
            SparkError::Invalid(format!("Unsafe or protected tag path at index {i}: {name:?}"))
        })?;
        let external_flag = r.u32(at + 24)?;
        if header.version != 5 && external_flag > 1 {
            return invalid(format!(
                "Invalid resource flag {external_flag} at tag index {i}"
            ));
        }
        let external = header.version != 5 && external_flag == 1;
        let data_offset = if external || class == "sbsp" {
            None
        } else {
            Some(space.pointer(r.u32(at + 20)?, 1)?)
        };
        let shader_class = matches!(class.as_str(), "senv" | "soso" | "schi" | "scex" | "sotr" | "sgla" | "smet" | "swat");
        tags.push(Tag {
            id,
            index: i,
            class,
            path: name,
            data_offset,
            external,
            shader_preview:None,
            fields: vec![],
            references: vec![],
            primary_bitmap_status: if shader_class {
                Some("unavailable".into())
            } else { None },
        });
    }
    Ok((space, tags))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetIndexEntry {
    pub id: u32,
    pub class: String,
    pub path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetIndexHit {
    pub source_id: String,
    pub tag: AssetIndexEntry,
}

/// Search needs only the verified tag directory. It never decodes models,
/// reads texture banks, hashes the entire map, or admits an authoring source.
pub fn inspect_asset_index(path: &Path) -> Result<Vec<AssetIndexEntry>> {
    let mut header = inspect_header(path)?;
    if header.tag_size as u64 > 128 * 1024 * 1024 || header.declared_size as u64 > MAX_CACHE_BYTES {
        return invalid("Tag metadata exceeds the Asset Library search budget. Open the map to inspect it.");
    }
    let data = if header.compressed {
        let mut file = File::open(path)?;
        file.seek(SeekFrom::Start(2048))?;
        let mut decoder = flate2::read::ZlibDecoder::new(file);
        let skip = u64::from(header.tag_offset).saturating_sub(2048);
        if std::io::copy(&mut decoder.by_ref().take(skip), &mut std::io::sink())? != skip {
            return invalid("Compressed tag metadata is incomplete");
        }
        let mut data = vec![0; header.tag_size as usize];
        decoder.read_exact(&mut data)?;
        data
    } else {
        let mut file = File::open(path)?;
        file.seek(SeekFrom::Start(u64::from(header.tag_offset)))?;
        let mut data = vec![0; header.tag_size as usize];
        file.read_exact(&mut data)?;
        data
    };
    header.tag_offset = 0;
    let (_, tags) = read_cache_tag_directory(&Reader(&data), &header)?;
    Ok(tags.into_iter().map(|tag| AssetIndexEntry {
        id: tag.id, class: tag.class, path: tag.path
    }).collect())
}

pub(crate) fn inspect_snapshot(path:&Path,resource_directory:Option<&Path>,mut header:MapHeader,bytes:&[u8],sha256:String,object_models:bool)->Result<MapInspection>{
    header.extended |= path
        .extension()
        .is_some_and(|x| x.eq_ignore_ascii_case("yelo"));
    let r = Reader(&bytes);
    let (space, mut tags) = read_cache_tag_directory(&r, &header)?;
    let start = header.tag_offset as usize;
    let mut diagnostics = vec![];
    if header.legacy_tag_size_repair {
        diagnostics.push(Diagnostic::warning("LEGACY_TAG_SIZE", "The legacy header declares whole-file length as tag-data length. Inspection bounds it to the actual remaining bytes; a build normalizes only its working copy before full extraction and recompilation. This is not MCC conversion."));
    }
    if header.extended
        || path
            .extension()
            .is_some_and(|x| x.eq_ignore_ascii_case("yelo"))
    {
        diagnostics.push(Diagnostic::warning("EXTENDED_CACHE","OpenSauce/extended cache detected. Read-only inspection is available; MCC conversion is blocked because engine extensions are not portable."));
    }
    if header.declared_size as u64 != header.file_size && !header.compressed {
        diagnostics.push(Diagnostic::warning("SIZE_MISMATCH","Header size differs from actual size. Export requires rebuilding and validating all tags."));
    }
    let tag_ids: std::collections::HashMap<u32, String> =
        tags.iter().map(|t| (t.id, t.class.clone())).collect();
    let mut failed_fields = 0;
    for tag in &mut tags {
        if read_fields(&r, &space, tag, &tag_ids, header.version).is_err() {
            failed_fields += 1;
            tag.fields.clear();
            tag.references.clear();
            tag.shader_preview=None;
            // A failed tag read must NEVER enable basename shader guessing.
            if matches!(tag.class.as_str(), "senv" | "soso" | "schi" | "scex" | "sotr" | "sgla" | "smet" | "swat") {
                tag.primary_bitmap_status = Some("invalid".into());
            }
        }
    }
    if failed_fields > 0 {
        diagnostics.push(Diagnostic::warning("UNSUPPORTED_FIELDS",format!("{failed_fields} tags have structures outside the audited schema or unresolved pointers; those tags are inspection-only.")));
    }
    let legacy_spawners = tags
        .iter()
        .filter(|t| {
            t.references
                .iter()
                .any(|r| r.label.contains("legacy object spawner"))
        })
        .count();
    if legacy_spawners > 0 {
        diagnostics.push(Diagnostic::warning("LEGACY_OBJECT_SPAWNERS", format!("{legacy_spawners} weapon tags instantiate non-projectile objects. Verified vehicle references can be retargeted to another vehicle in an edited cache copy. Ordinary editing-kit compilers may reject legacy spawner tags. Verify runtime behavior on the selected target.")));
    }
    let scenario_id = r.u32(start + 4)?;
    let scenario = tags
        .iter()
        .find(|t| t.id == scenario_id && t.class == "scnr")
        .ok_or_else(|| {
            SparkError::Invalid("The tag index does not reference a valid scenario tag".into())
        })?;
    let scenario_path = scenario.path.clone();
    let scenario_at = scenario
        .data_offset
        .ok_or_else(|| SparkError::Invalid("Scenario is external".into()))?;
    let mut objects = vec![];
    for (offset, palette, stride, kind) in [
        (0x210, 0x21c, 72, "Scenery"),
        (0x228, 0x234, 120, "Biped"),
        (0x240, 0x24c, 120, "Vehicle"),
        (0x258, 0x264, 40, "Equipment"),
        (0x270, 0x27c, 92, "Weapon"),
        (0x294, 0x2a0, 64, "Machine"),
        // Standard control + palette reflexives follow the machine palette.
        (0x2ac, 0x2b8, 64, "Control"),
        (0x2dc, 0x2e8, 40, "Sound scenery"),
    ] {
        match placements(
            &r,
            &space,
            scenario_at,
            (offset, palette, stride, kind),
            &tags,
            &mut diagnostics,
        ) {
            Ok(mut rows) => objects.append(&mut rows),
            Err(e) => diagnostics.push(Diagnostic::warning(
                "SCENARIO_BLOCK",
                format!("{kind}: {e}"),
            )),
        }
    }
    let authored_object_names = if header.version == 5 {
        match scenario_logic_readback::xbox_scene_names(&r, &space, scenario_at, &tags) {
            Ok(names) => names,
            Err(error) => {
                diagnostics.push(Diagnostic::warning("SCENARIO_NAMES", error.to_string()));
                Default::default()
            }
        }
    } else {
        Default::default()
    };
    if header.scenario_type == 1 && matches!(header.version, 6 | 7 | 13 | 609) {
        // These offsets come from the validated native placement rows above.
        let vehicles: std::collections::HashMap<_, _> = tags.iter()
            .filter(|tag| tag.class == "vehi" && !tag.external)
            .map(|tag| (tag.id, &tag.path)).collect();
        let fields: Vec<_> = objects.iter().filter_map(|object| {
            let row = object.id.strip_prefix("Vehicle-")?;
            let target = vehicles.get(&object.tag_id?)?;
            let offset = object.source_offset? - 8 + VEHICLE_SPAWN_FLAGS_OFFSET;
            let value = r.u16(offset).ok()?;
            Some(TagField {
                key: format!("{VEHICLE_SPAWN_FLAGS_KEY_PREFIX}{row}"),
                label: format!("{} ({target})", object.name),
                offset,
                kind: "u16".into(),
                value: serde_json::json!(value),
                min: 0.,
                max: f64::from(u16::MAX),
                unit: String::new(),
                target_class: None,
            })
        }).collect();
        if let Some(scenario) = tags.iter_mut().find(|tag| tag.id == scenario_id) {
            scenario.fields.extend(fields);
        }
    }
    let mut placement_fields = Vec::new();
    let editable_placements = header.scenario_type == 1 && matches!(header.version, 609 | 13)
        && !header.extended && !header.compressed && !header.legacy_tag_size_repair;
    match space.block(&r, scenario_at + 0x354, 52, 4096) {
        Ok((at, n)) => {
            for i in 0..n {
                let row = at + i * 52;
                objects.push(player_start_object(&r, row, i)?);
                if editable_placements {
                    placement_rule_fields(&r, &mut placement_fields, "start", "Player start", i, row, &START_CELLS)?;
                }
            }
        }
        Err(e) => diagnostics.push(Diagnostic::warning(
            "PLAYER_SPAWNS_UNREADABLE",
            format!("Player spawns could not be read: {e}"),
        )),
    }
    let mut encounters = vec![];
    // Multiplayer pickups live in a different scenario block from ordinary
    // placed equipment. Each references an item collection, not a model.
    match space.block(&r, scenario_at + 0x384, 144, netgame_equipment_read_limit(header.version)) {
        Ok((table,count))=>for index in 0..count {
            let row=table+index*144;let datum=r.u32(row+92)?;
            let Some(collection)=tags.iter().find(|t|t.id==datum&&t.class=="itmc")else{continue};
            if r.fourcc(row+80)?!="itmc"{continue;}
            if editable_placements && !collection.external {
                placement_rule_fields(&r, &mut placement_fields, "pickup", "Pickup", index, row, &PICKUP_CELLS)?;
            }
            objects.push(SceneObject{id:format!("netgame-equipment-{index}"),name:format!("{} · pickup {}",collection.path.rsplit('\\').next().unwrap_or(&collection.path),index+1),
                kind:"Netgame item".into(),tag_id:Some(datum),position:vec3(&r,row+64)?,rotation:[r.f32(row+76)?,0.,0.],scale:[1.;3],visible:true,
                source_offset:Some(row+64),rotation_offset:Some(row+76),asset_id:None,source_model:None});
        },
        Err(error)=>diagnostics.push(Diagnostic::warning("NETGAME_ITEMS_UNREADABLE",error.to_string())),
    }
    if !placement_fields.is_empty() {
        if let Some(scenario) = tags.iter_mut().find(|tag| tag.id == scenario_id && !tag.external) {
            scenario.fields.extend(placement_fields);
        }
    }
    // Standard scenario player profiles precede player-start locations.
    // Keep raw signed counts, and require each non-null dependency to resolve.
    let player_starting_profiles=(|| -> Result<Vec<PlayerStartingProfile>> {
        let (at,count)=space.block(&r,scenario_at+0x348,104,256)?;
        let weapon=|at:usize| -> Result<Option<u32>> {
            let id=r.u32(at+12)?;
            if id==u32::MAX {return Ok(None);}
            if r.fourcc(at)?!="weap" || !tags.iter().any(|tag|tag.id==id&&tag.class=="weap") {
                return invalid("Player starting-profile weapon does not resolve to its native weapon tag");
            }
            Ok(Some(id))
        };
        (0..count).map(|index| {
            let p=at+index*104;
            Ok(PlayerStartingProfile {name:r.string(p,32)?,health:r.f32(p+32)?,shields:r.f32(p+36)?,
                primary_weapon_tag_id:weapon(p+40)?,primary_loaded:r.u16(p+56)? as i16,primary_reserved:r.u16(p+58)? as i16,
                secondary_weapon_tag_id:weapon(p+60)?,secondary_loaded:r.u16(p+76)? as i16,secondary_reserved:r.u16(p+78)? as i16,
                fragmentation_grenades:r.bytes(p+80,1)?[0] as i8,plasma_grenades:r.bytes(p+81,1)?[0] as i8,
                grenade_type2:r.bytes(p+82,1)?[0] as i8,grenade_type3:r.bytes(p+83,1)?[0] as i8})
        }).collect()
    })();
    let player_starting_profiles=match player_starting_profiles {
        Ok(profiles)=>Some(profiles),
        Err(problem)=>{diagnostics.push(Diagnostic::warning("PLAYER_PROFILES_UNREADABLE",problem.to_string()));None},
    };
    let actor_palette = (|| -> Result<Vec<Option<u32>>> {
        let (at,count)=space.block(&r,scenario_at+0x420,16,64)?;
        (0..count).map(|index| {
            let id=r.u32(at+index*16+12)?;
            if id==u32::MAX {return Ok(None);}
            if r.fourcc(at+index*16)?!="actv" || !tags.iter().any(|tag|tag.id==id&&tag.class=="actv") {return invalid(format!("Actor palette entry {index} does not resolve to an actor variant"));}
            Ok(Some(id))
        }).collect()
    })();
    if let Err(problem)=&actor_palette {diagnostics.push(Diagnostic::warning("AI_ACTOR_PALETTE_UNREADABLE",problem.to_string()));}
    match space.block(&r, scenario_at + 0x42c, 176, 128) {
        Ok((at, n)) => {
            for i in 0..n {
                let p = at + i * 176;
                let mut squads = vec![];
                match space.block(&r, p + 128, 232, 64) {
                    Ok((s, c)) => {
                        for j in 0..c {
                            squads.push(r.string(s + j * 232, 32)?);
                        }
                    }
                    Err(e) => diagnostics.push(Diagnostic::warning(
                        "AI_SQUADS_UNREADABLE",
                        format!("Encounter {i} squads could not be read: {e}"),
                    )),
                }
                let details=actor_palette.as_ref().map_err(|problem|SparkError::Invalid(problem.to_string()))
                    .and_then(|palette|encounter_details(&r,&space,p,palette));
                let details=match details {
                    Ok(details)=>Some(details),
                    Err(problem)=>{diagnostics.push(Diagnostic::warning("AI_ENCOUNTER_DETAILS_UNREADABLE",format!("Encounter {i}: {problem}")));None},
                };
                encounters.push(Encounter {
                    name: r.string(p, 32)?,
                    squads,
                    team: r.u16(p + 36)?,
                    details,
                });
            }
        }
        Err(e) => diagnostics.push(Diagnostic::warning(
            "AI_ENCOUNTERS_UNREADABLE",
            format!("AI encounters could not be read: {e}"),
        )),
    }
    let mut scripts = vec![];
    match space.block(&r, scenario_at + 0x49c, 92, 4096) {
        Ok((at, n)) => {
            for i in 0..n {
                let p = at + i * 92;
                scripts.push(Script {
                    name: r.string(p, 32)?,
                    script_type: r.u16(p + 32)?,
                    return_type: r.u16(p + 34)?,
                });
            }
        }
        Err(e) => diagnostics.push(Diagnostic::warning(
            "SCRIPTS_UNREADABLE",
            format!("Scripts could not be read: {e}"),
        )),
    }
    let decals = decals::inspect(&r, &space, scenario_at, &tags, header.version, &mut diagnostics);
    let mesh = match collision_mesh(&r, &space, scenario_at, &tags) {
        Ok(m) => m,
        Err(e) => {
            diagnostics.push(Diagnostic::warning("BSP_UNAVAILABLE",format!("Collision geometry unavailable: {e}. Object markers are shown at actual placements; no replacement environment is generated.")));
            MeshData::default()
        }
    };
    // Read-only render preview is independent of the existing collision mesh.
    // Unsupported or malformed render data never invalidates source inspection.
    let render_mesh = match crate::render::bsp_render_geometry(&bytes, &header, scenario_at) {
        Ok(mesh) => Some(mesh),
        Err(e) => {
            diagnostics.push(Diagnostic::warning("BSP_RENDER_UNAVAILABLE", format!("Render surfaces unavailable: {e}. Only the actual collision geometry can be previewed.")));
            None
        }
    };
    let (model_meshes, model_notes) = if object_models{crate::render::static_object_models(&bytes, &header, &tags, &objects)}else{(Default::default(),vec![])};
    for note in model_notes {
        diagnostics.push(Diagnostic::warning("MODEL_RENDER_UNAVAILABLE", note));
    }
    let folder = resource_directory
        .or_else(|| path.parent())
        .unwrap_or(Path::new("."));
    let mut resources = vec![];
    // A resident tag body can still reference raw pixels/samples outside the
    // cache. The index's external-tag bit alone missed Demo/PC dependencies
    // and let thousands of doomed extractions run with an empty maps folder.
    let mut raw_resources = std::collections::BTreeSet::new();
    if matches!(header.version,6|7|609|13) {
        for tag in tags.iter().filter(|t|matches!(t.class.as_str(),"bitm"|"snd!")) {
            match external_raw_resource(&r,&space,tag,header.version) {
                Ok(Some(name))=>{raw_resources.insert(name);},
                Ok(None)=>(),
                Err(problem)=>{
                    raw_resources.insert(if tag.class=="bitm"{"bitmaps.map"}else{"sounds.map"});
                    diagnostics.push(Diagnostic::warning("RESOURCE_LAYOUT_UNVERIFIED",format!("{}: {problem}. Native extraction needs a verified source dependency review.",tag.path)));
                }
            }
        }
    }
    for (name, classes) in [
        ("bitmaps.map", vec!["bitm"]),
        ("sounds.map", vec!["snd!"]),
        ("loc.map", vec!["font", "ustr", "hmt "]),
    ] {
        let required = tags
            .iter()
            .any(|t| t.external && classes.contains(&t.class.as_str()))
            || raw_resources.contains(name)
            || (header.version == 7 && name == "bitmaps.map");
        let found = folder.join(name).is_file();
        if required && !found {
            diagnostics.push(Diagnostic::warning("MISSING_RESOURCE",format!("{name} is required. Choose the original runtime's resource-map folder in Settings; MCC resources are not interchangeable with Demo/PC resources.")));
        }
        resources.push(Resource{name:name.into(),required,found,reason:if required{"Referenced by native tag or raw-data descriptors"}else{"No external reference observed in supported native descriptors; extraction still validates dependencies"}.into()});
    }
    diagnostics.push(Diagnostic::warning("RUNTIME_TEST_PENDING","Structural inspection is complete. Playability is only established by loading the resulting map in the target game. Multiplayer AI synchronization is a separate runtime capability."));
    let trigger_volumes = match scenario_logic_readback::parse_volumes(&r, &space, scenario_at) {
        Ok(volumes) => volumes,
        Err(error) => {
            diagnostics.push(Diagnostic::warning("TRIGGER_VOLUMES", error.to_string()));
            Vec::new()
        }
    };
    Ok(MapInspection {
        player_starting_profiles,
        tag_checksum:Some(r.u32(start+8)?),
        header,
        sha256,
        tags,
        objects,
        authored_object_names,
        trigger_volumes,
        decals,
        mesh,
        render_mesh,
        model_meshes,
        encounters,
        scripts,
        resources,
        diagnostics,
        scenario_path,
    })
}
fn external_raw_resource(r:&Reader,space:&Space,tag:&Tag,version:u32)->Result<Option<&'static str>> {
    let resource=if tag.class=="bitm"{"bitmaps.map"}else{"sounds.map"};
    if tag.external{return Ok(Some(resource));}
    let at=tag.data_offset.ok_or_else(||SparkError::Invalid("Native resource tag has no resident body".into()))? as usize;
    let size=if tag.class=="bitm"{108}else{164};
    if at<space.begin||at.checked_add(size).is_none_or(|end|end>space.end){return invalid("Native resource body exceeds its tag region");}
    if tag.class=="bitm" {
        let (images,count)=space.block(r,at+0x60,48,2048)?;
        for index in 0..count {
            let image=images+index*48;
            if r.fourcc(image)?!="bitm"{return invalid("Invalid native bitmap record signature");}
            if r.u16(image+14)?&0x100!=0{return Ok(Some(resource));}
        }
    }else{
        let (pitches,count)=space.block(r,at+152,72,8)?;
        let mut total=0usize;
        for index in 0..count {
            let (samples,n)=space.block(r,pitches+index*72+60,124,256)?;
            total+=n;if total>2048{return invalid("Sound permutation budget exceeded");}
            for sample in 0..n {
                if crate::audio::native_sound_sample_external(version,r.u32(samples+sample*124+68)?)? {
                    return Ok(Some(resource));
                }
            }
        }
    }
    Ok(None)
}
// Netgame equipment uses a 32-bit flags field. Only the low word is
// exposed, and the project validator permits changing bit zero alone.
pub(crate) const PICKUP_CELLS: [(&str, usize); 6] = [
    ("flags", 0), ("seconds", 14), ("mode-0", 4), ("mode-1", 6), ("mode-2", 8), ("mode-3", 10),
];

pub(crate) const START_CELLS: [(&str, usize); 5] = [
    ("team", 16), ("mode-0", 20), ("mode-1", 22), ("mode-2", 24), ("mode-3", 26),
];

fn placement_rule_fields(
    r: &Reader, fields: &mut Vec<TagField>, prefix: &str, label: &str,
    index: usize, row: usize, cells: &[(&str, usize)],
) -> Result<()> {
    for &(suffix, relative) in cells {
        let offset = row + relative;
        let word = r.u16(offset)?;
        let time = suffix == "seconds";
        fields.push(TagField {
            key: format!("{prefix}-{index}-{suffix}"),
            label: format!("{label} {} · {suffix}", index + 1),
            offset,
            kind: if time { "i16" } else { "u16" }.into(),
            value: if time { (word as i16).into() } else { word.into() },
            min: if time { i16::MIN.into() } else { 0. },
            max: if time { 3600. } else { u16::MAX.into() },
            unit: if time { "seconds".into() } else { String::new() },
            target_class: None,
        });
    }
    Ok(())
}

fn player_start_object(r: &Reader, p: usize, i: usize) -> Result<SceneObject> {
    Ok(SceneObject {
        id: format!("spawn-{i}"),
        name: format!("Player spawn {} · team {}", i + 1, r.u16(p + 16)?),
        kind: "Player spawn".into(),
        tag_id: None,
        position: vec3(r, p)?,
        rotation: [r.f32(p + 12)?, 0.0, 0.0],
        scale: [1.0; 3],
        visible: true,
        source_offset: Some(p),
        rotation_offset: Some(p + 12),
        asset_id: None,
        source_model: None,
    })
}

fn vec3(r: &Reader, at: usize) -> Result<[f32; 3]> {
    Ok([r.f32(at)?, r.f32(at + 4)?, r.f32(at + 8)?])
}
// Published H1 scenario structures: Invader696830ff scenario.json.
// The existing Space/Reader enforce cache pointers, counts and finite floats.
fn encounter_details(r:&Reader,space:&Space,at:usize,palette:&[Option<u32>])->Result<EncounterDetails> {
    let actor=|index:i16| -> Result<Option<u32>> {
        if index == -1 {return Ok(None);}
        if index < 0 {return invalid("Invalid negative actor-palette index");}
        palette.get(index as usize).copied().ok_or_else(||SparkError::Invalid("Actor-palette index is out of bounds".into()))
    };
    let (squad_at,squad_count)=space.block(r,at+128,232,64)?;
    let mut squads=vec![];
    for index in 0..squad_count {
        let p=squad_at+index*232;
        let actor_index=r.u16(p+32)? as i16;
        let default_actor=actor(actor_index)?;
        let (locations,count)=space.block(r,p+208,28,32)?;
        let mut starting_locations=vec![];
        for index in 0..count {
            let q=locations+index*28;
            let override_index=r.u16(q+24)? as i16;
            starting_locations.push(AiStartingLocation {
                position:vec3(r,q)?,facing:r.f32(q+12)?,flags:r.bytes(q+19,1)?[0],
                return_state:r.u16(q+20)?,initial_state:r.u16(q+22)?,actor_palette_index:override_index,
                actor_variant_tag_id:if override_index == -1 {default_actor} else {actor(override_index)?},
                command_list:r.u16(q+26)? as i16,
            });
        }
        let(move_at,move_count)=space.block(r,p+196,80,64)?;let mut move_positions=vec![];for i in 0..move_count{let q=move_at+i*80;move_positions.push(AiMovePosition{position:vec3(r,q)?,facing:r.f32(q+12)?,weight:r.f32(q+16)?,wait_seconds:[r.f32(q+20)?,r.f32(q+24)?],animation:r.u16(q+28)? as i16,sequence_id:r.bytes(q+30,1)?[0] as i8});}
        squads.push(EncounterSquad {major_upgrade:Some(r.u16(p+128)?),automatic_migration:Some(r.u32(p+40)?&(1<<5)!=0),firing_groups:Some(SquadFiringGroups{attacking:r.u32(p+84)?,attacking_search:r.u32(p+88)?,attacking_guard:r.u32(p+92)?,defending:r.u32(p+96)?,defending_search:r.u32(p+100)?,defending_guard:r.u32(p+104)?}),move_positions:Some(move_positions),name:r.string(p,32)?,actor_palette_index:actor_index,actor_variant_tag_id:default_actor,
            normal_count:r.u16(p+124)? as i16,insane_count:r.u16(p+126)? as i16,initial_state:r.u16(p+36)?,return_state:r.u16(p+38)?,starting_locations});
    }
    let (firing_at,firing_count)=space.block(r,at+152,24,512)?;
    let mut firing_positions=vec![];
    for index in 0..firing_count {
        let p=firing_at+index*24;
        firing_positions.push(AiFiringPosition {position:vec3(r,p)?,group_index:r.u16(p+12)?,cluster_index:r.u16(p+14)? as i16,surface_index:r.u32(p+20)?});
    }
    Ok(EncounterDetails {flags:r.u32(at+32)?,manual_bsp_index:r.u16(at+42)? as i16,squads,firing_positions})
}
fn numeric(
    r: &Reader,
    tag: &mut Tag,
    at: usize,
    key: &str,
    label: &str,
    max: f64,
    unit: &str,
) -> Result<()> {
    let min = 0.0;
    let value = r.f32(at)? as f64;
    if !(min..=max).contains(&value) {
        return Ok(());
    }
    tag.fields.push(TagField {
        key: key.into(),
        label: label.into(),
        offset: at,
        kind: "f32".into(),
        value: serde_json::json!(value),
        min,
        max,
        unit: unit.into(),
        target_class: None,
    });
    Ok(())
}
fn reference(
    r: &Reader,
    tag: &mut Tag,
    at: usize,
    label: &str,
    expected: Option<&str>,
    ids: &std::collections::HashMap<u32, String>,
) -> Result<()> {
    let id = r.u32(at + 12)?;
    if id == u32::MAX {
        return Ok(());
    }
    let class = r.fourcc(at)?;
    if ids.get(&id).is_none_or(|v| v != &class) || expected.is_some_and(|v| v != class) {
        return Ok(());
    }
    tag.references.push(TagReference {
        label: label.into(),
        target_id: id,
        class: class.clone(),
        offset: at,
    });
    if let Some(class) = expected {
        tag.fields.push(TagField {
            key: format!("ref-{at}"),
            label: label.into(),
            offset: at,
            kind: "reference".into(),
            value: serde_json::json!(id),
            min: 0.0,
            max: u32::MAX as f64,
            unit: String::new(),
            target_class: Some(class.into()),
        });
    }
    Ok(())
}
/// Read-only classic Halo shader dependency discovery. The byte offsets are
/// independently calculated from the published shader structures, not copied
/// from third-party parser code. See docs/CONTINUATION_16_ENGINEERING.md.
/// In compiled caches, TagDependency is 16 bytes, with class at +0 and datum
/// at +12. Only a matching bitmap tag in THIS cache is trusted.
///
/// Layout: shader parent 40 bytes. senv base=0x88, details=0xB8/0xCC/0xFC,
/// bump=0x128. soso diffuse=0xA4, multipurpose=0xBC, detail=0xDC.
/// Other maps remain unsupported rather than guessed.
fn shader_bitmap_references(
    r: &Reader,
    space: &Space,
    tag: &mut Tag,
    ids: &std::collections::HashMap<u32, String>,
    at: usize,
) -> Result<()> {
    let (body_len, bitmap_refs): (usize, &[(usize, &str)]) = match tag.class.as_str() {
        "senv" => (836, &[
            (0x88, "Base map"),
            (0xB8, "Primary detail map"),
            (0xCC, "Secondary detail map"),
            (0xFC, "Micro detail map"),
            (0x128, "Bump map"),
            (0x324, "Reflection cube map"),
        ]),
        "soso" => (440, &[
            (0xA4, "Diffuse map"),
            (0xBC, "Multipurpose map"),
            (0xDC, "Detail map"),
            (0x164, "Reflection cube map"),
        ]),
        "swat" => (0x140, &[(0x4c,"Base map"),(0x9c,"Reflection cube map"),(0xc8,"Ripple maps")]),
        "spla" => (0x14c, &[(0xd4,"Primary noise volume"),(0x11c,"Secondary noise volume")]),
        "smet" => (260, &[(76,"Base map")]),
        "sgla" => (480, &[(0x158,"Diffuse map"),(0x16c,"Detail map"),(0xc0,"Bump map"),(0xac,"Reflection cube map"),(0x64,"Background tint map")]),
        _ => return Ok(()),
    };
    // Check the entire known structure before reading any individual field.
    r.bytes(at, body_len)?;
    if at < space.begin || at.checked_add(body_len).is_none_or(|end| end > space.end) {
        return invalid("Shader metadata escapes its bounded cache tag region");
    }
    let mut primary_status = "missing";
    for (index, (offset, label)) in bitmap_refs.iter().enumerate() {
        let field_at = at.checked_add(*offset).ok_or_else(|| {
            SparkError::Invalid("Shader bitmap reference address overflow".into())
        })?;
        let datum = r.u32(field_at + 12)?;
        if datum == u32::MAX { continue; }
        let class = r.fourcc(field_at)?;
        if class != "bitm" || ids.get(&datum).is_none_or(|c| c != "bitm") {
            if index == 0 { primary_status = "invalid"; }
            continue;
        }
        let key = match (tag.class.as_str(), *label) {
            ("soso" | "sgla", "Diffuse map") | ("senv" | "swat", "Base map") => Some("shader-base-bitmap"),
            ("soso", "Multipurpose map") => Some("shader-multipurpose-bitmap"),
            ("senv" | "sgla", "Bump map") => Some("shader-bump-bitmap"),
            ("soso" | "sgla", "Detail map") | ("senv", "Primary detail map") => Some("shader-primary-detail-bitmap"),
            ("senv", "Secondary detail map") => Some("shader-secondary-detail-bitmap"),
            ("senv", "Micro detail map") => Some("shader-micro-detail-bitmap"),
            _ => None,
        };
        reference(r, tag, field_at, label, key.map(|_| "bitm"), ids)?;
        if let Some(key) = key {
            if let Some(field) = tag.fields.last_mut() {
                field.key = key.into();
            }
        }
        if index == 0 { primary_status = "resolved"; }
    }
    // A null diffuse dependency is legal for native glass: its authored tint
    // and reflection still contribute. An invalid/non-null bitmap never gains
    // this exception. Keep absence distinct from a successfully decoded image.
    let glass_diffuse_absent=tag.class=="sgla"&&r.u32(at+0x158+12)?==u32::MAX;
    tag.primary_bitmap_status = Some(if glass_diffuse_absent{"not-required"}else{primary_status}.into());
    if tag.class=="spla" {
        // Invader ShaderTransparentPlasma and Forerunner tag_schema_render.c.
        // These are 3D noise volumes, never a 2D diffuse image.
        let source=r.u16(at+0x2c)?;
        let exponent=r.f32(at+0x30)?;
        let complete=tag.references.iter().any(|v|v.label=="Primary noise volume")
            && tag.references.iter().any(|v|v.label=="Secondary noise volume");
        if complete && (1..=4).contains(&source) && exponent.is_finite() && exponent>0. {
            tag.shader_preview=Some(ShaderPreview{kind:"plasma".into(),plasma_intensity_source:Some(source),
                uv_scale:[1.,1.],two_sided:true,alpha_blended:true,..Default::default()});
        }
        return Ok(());
    }
    if tag.class=="swat" && primary_status=="resolved" {
        // Forerunner tag_schema_render.c water table and rasterizer_xbox_water.c
        // ripple transforms. The map index selects an image inside one bitmap.
        let mut ripples=Vec::new();
        let count=r.u32(at+0x124)? as usize;
        if count>4{return invalid("Water has more than four ripple layers");}
        if count>0 && tag.references.iter().any(|v|v.label=="Ripple maps"){
            let table=space.pointer(r.u32(at+0x128)?,count*0x4c)?;
            r.bytes(table,count*0x4c)?;
            let angle=r.f32(at+0xbc)?;
            let speed=r.f32(at+0xc0)?;
            let scale=shader_scale(r,at+0xc4)?;
            for i in 0..count{
                let row=table+i*0x4c;
                let local_angle=r.f32(row+0x28)?;
                let local_speed=r.f32(row+0x2c)?;
                let repeats=r.u16(row+0x38)? as f32;
                let image=r.u16(row+0x3a)?;
                let strength=r.f32(row+4)?;
                let offset=[r.f32(row+0x30)?,r.f32(row+0x34)?];
                let velocity=[angle.cos()*speed*repeats+local_angle.cos()*local_speed,
                              angle.sin()*speed*repeats+local_angle.sin()*local_speed];
                if image>=2048||repeats>32767.||!strength.is_finite()||strength<0.||
                    offset.iter().chain(&velocity).any(|v|!v.is_finite()){return invalid("Invalid water ripple");}
                if strength>0. {ripples.push(WaterRipple{image,offset,velocity,strength,scale:scale*repeats});}
            }
        }
        let reflection=if let Some(reference)=tag.references.iter().find(|v|v.label=="Reflection cube map"){
            let tint=|offset:usize|->Result<[f32;4]>{
                let rgba=[r.f32(at+offset)?,r.f32(at+offset+4)?,r.f32(at+offset+8)?,r.f32(at+offset+12)?];
                if rgba.iter().any(|v|!(0.0..=1.0).contains(v)){return invalid("Invalid water tint");}
                Ok(rgba)
            };
            let [face,r1,g1,b1]=tint(0x6c)?;
            let [edge,r2,g2,b2]=tint(0x7c)?;
            Some(ShaderReflection{bitmap_tag_id:reference.target_id,perpendicular_brightness:face,
                parallel_brightness:edge,perpendicular_tint:[r1,g1,b1],parallel_tint:[r2,g2,b2],
                native_type:None,lightmap_brightness_scale:None,falloff:0.,cutoff:0.})
        }else{None};
        tag.shader_preview=Some(ShaderPreview{kind:"water".into(),uv_scale:[1.,1.],
            alpha_blended:true,ripples,reflection,..Default::default()});
        return Ok(());
    }
    if primary_status!="resolved"&&!glass_diffuse_absent{tag.shader_preview=None;return Ok(());}
    let flags=r.u16(at+40)?;
    if tag.class=="smet" {
        if flags&!31!=0{return invalid("Unsupported native meter flags");}
        let color=|offset:usize|->Result<[f32;3]>{let rgb=[r.f32(at+offset)?,r.f32(at+offset+4)?,r.f32(at+offset+8)?];if rgb.iter().any(|v|!v.is_finite()||!(0.0..=1.0).contains(v)){return invalid("Native meter color is invalid");}Ok(rgb)};
        let meter_transparency=r.f32(at+184)?;let background_transparency=r.f32(at+188)?;
        let sources=[r.u16(at+216)?,r.u16(at+218)?,r.u16(at+220)?,r.u16(at+222)?,r.u16(at+224)?];
        if sources.iter().any(|v|*v>4)||[meter_transparency,background_transparency].iter().any(|v|!v.is_finite()||!(0.0..=1.0).contains(v)){return invalid("Native meter inputs are invalid");}
        tag.shader_preview=Some(ShaderPreview{kind:"meter".into(),two_sided:flags&2!=0,decal:flags&1!=0,alpha_blended:true,uv_scale:[1.,1.],meter:Some(ShaderMeter{flags,gradient_min:color(124)?,gradient_max:color(136)?,background:color(148)?,flash:color(160)?,tint:color(172)?,meter_transparency,background_transparency,sources}),..Default::default()});return Ok(());
    }
    let uv_scale=if tag.class=="soso" {
        let u=r.f32(at+0x9c)?;let v=r.f32(at+0xa0)?;
        if !u.is_finite() || !v.is_finite() || u.abs()>1024. || v.abs()>1024. {return invalid("Unsupported model shader UV scale");}
        [if u==0.{1.}else{u},if v==0.{1.}else{v}]
    }else{[1.,1.]};
    let reflection=if let Some(reference)=tag.references.iter().find(|v|v.label=="Reflection cube map"){
        let model=tag.class=="soso";let glass=tag.class=="sgla";let perpendicular=r.f32(at+if model{0x144}else if glass{0x8c}else{0x2f4})?;let parallel=r.f32(at+if model{0x154}else if glass{0x9c}else{0x2f8})?;
        let tint=|offset:usize|->[f32;3]{std::array::from_fn(|i|r.f32(at+offset+i*4).unwrap_or(f32::NAN))};
        let perp=if model{tint(0x148)}else if glass{tint(0x90)}else{tint(0x2a8)};let para=if model{tint(0x158)}else if glass{tint(0xa0)}else{tint(0x2b4)};
        let falloff=if model{r.f32(at+0x13c)?}else{0.};let cutoff=if model{r.f32(at+0x140)?}else{0.};
        if [perpendicular,parallel].iter().all(|v|v.is_finite()&&(0.0..=1.0).contains(v))&&perp.iter().chain(&para).all(|v|v.is_finite()&&(0.0..=1.0).contains(v))&&[falloff,cutoff].iter().all(|v|v.is_finite()&&(0.0..=1e6).contains(v)){
            let environment = tag.class == "senv";
            Some(ShaderReflection {
                bitmap_tag_id: reference.target_id,
                native_type: if environment { Some(r.u16(at + 0x2d2)?).filter(|mode| *mode <= 2) } else { None },
                lightmap_brightness_scale: if environment {
                    r.f32(at + 0x2d4).ok().filter(|scale| (0.0..=1.0).contains(scale))
                } else { None },
                perpendicular_brightness: perpendicular,
                parallel_brightness: parallel,
                perpendicular_tint: perp,
                parallel_tint: para,
                falloff,
                cutoff,
            })
        }else{None}
    }else{None};
    let glass=tag.class=="sgla";
    let glass_tint=if glass {let rgb=[r.f32(at+0x54)?,r.f32(at+0x58)?,r.f32(at+0x5c)?];if rgb.iter().any(|v|!(0.0..=1.0).contains(v)){return invalid("Glass background tint is invalid");}Some(rgb)}else{None};
    let model_detail=tag.class=="soso"&&tag.references.iter().any(|v|v.label=="Detail map");
    let self_illumination=if tag.class=="soso"&&tag.references.iter().any(|v|v.label=="Multipurpose map"){
        let source=r.u16(at+0x70)?;let function=r.u16(at+0x72)?;let period=r.f32(at+0x74)?;
        let lower=[r.f32(at+0x78)?,r.f32(at+0x7c)?,r.f32(at+0x80)?];let upper=[r.f32(at+0x84)?,r.f32(at+0x88)?,r.f32(at+0x8c)?];
        if source>4||function>11||!period.is_finite()||!(0.0..=86400.).contains(&period)||lower.iter().chain(&upper).any(|v|!v.is_finite()||!(0.0..=1.0).contains(v)){return invalid("Model self-illumination metadata is invalid");}
        Some(ShaderSelfIllumination{source,function,period:if period==0.{1.}else{period},lower,upper})
    }else{None};
    let emitted_radiance = if tag.class=="senv" { shader_radiance(r,at) } else { None };
    tag.shader_preview=Some(ShaderPreview{emitted_radiance,self_illumination,glass_diffuse_absent:glass_diffuse_absent.then_some(true),change_color_source:if tag.class=="soso"{Some(r.u16(at+76)?).filter(|v|*v<=4)}else{None},reflection,glass_tint,glass_tint_scale:if glass&&tag.references.iter().any(|v|v.label=="Background tint map"){Some(shader_scale(r,at+0x60)?)}else{None},detail_after_reflection:tag.class=="soso"&&flags&1!=0,detail_mask:if model_detail{r.u16(at+0xd6)?}else{0},detail_v_scale:if model_detail{shader_scale(r,at+0xec)?}else{1.},bump_is_specular:if glass{flags&8!=0}else{tag.class=="senv"&&flags&2!=0},alpha_test:if tag.class=="soso"{flags&12==0}else{flags&1!=0},
        multipurpose_xbox:tag.class=="soso"&&flags&64!=0,bump_scale:if tag.class=="senv"{r.f32(at+0x124).ok().filter(|v|v.abs()<=1024.&&*v!=0.).unwrap_or(1.)}else{1.},
        two_sided:if glass{flags&4!=0}else{tag.class=="soso"&&flags&2!=0},uv_scale:if glass{[shader_scale(r,at+0x154)?;2]}else{uv_scale},
        alpha_blended:glass||tag.class=="soso"&&flags&8!=0,decal:if glass{flags&2!=0}else{tag.class=="soso"&&flags&8!=0},
        kind:if tag.class=="senv"{"environment"}else if glass{"glass"}else{"model"}.into(),
        shader_type:if tag.class=="senv"{r.u16(at+0x2a)?}else{0},
        // The diffuse flags are distinct from the environment flags at 0x28.
        // The compiled bump repeat is a pair, even when the authoring scale is scalar.
        rescale_detail_maps: tag.class == "senv" && r.u16(at + 0x6c)? & 1 != 0,
        bump_repeat: if tag.class == "senv" && tag.references.iter().any(|v| v.label == "Bump map") {
            r.f32(at + 0x138).ok().zip(r.f32(at + 0x13c).ok())
                .filter(|(u,v)| u.is_finite() && v.is_finite() && *u > 0. && *v > 0.)
                .map(|(u,v)| [u,v])
        } else { None },
        detail_function:if !glass&&tag.references.iter().any(|v|matches!(v.label.as_str(),"Primary detail map"|"Secondary detail map"|"Detail map")){r.u16(at+if tag.class=="senv"{0xb0}else{0xd4})?}else{0},
        micro_detail_function:if tag.references.iter().any(|v|v.label=="Micro detail map"){r.u16(at+0xf4)?}else{0},
        detail_scales:if tag.class=="senv"{[
            if tag.references.iter().any(|v|v.label=="Primary detail map"){shader_scale(r,at+0xb4)?}else{1.},
            if tag.references.iter().any(|v|v.label=="Secondary detail map"){shader_scale(r,at+0xc8)?}else{1.},
            if tag.references.iter().any(|v|v.label=="Micro detail map"){shader_scale(r,at+0xf8)?}else{1.}]}
            else{[if tag.references.iter().any(|v|v.label=="Detail map"){shader_scale(r,at+if glass{0x168}else{0xd8})?}else{1.},1.,1.]},..Default::default()});
    Ok(())
}
pub(crate) fn read_kit_shader(body:&[u8],tag:&mut Tag,ids:&std::collections::HashMap<u32,String>)->Result<()> {
    shader_bitmap_references(&Reader(body),&Space{begin:0,end:body.len(),address:0},tag,ids,0)
}
fn shader_scale(r:&Reader,at:usize)->Result<f32>{let v=r.f32(at)?;if v.abs()>1024.{return invalid("Shader UV scale exceeds supported range");}Ok(if v==0.{1.}else{v})}
// Invader shader.json: the common Shader header stores radiosity power and
// linear RGB separately from the animated texture and framebuffer controls.
fn shader_radiance(r: &Reader, at: usize) -> Option<[f32; 3]> {
    let power = r.f32(at + 4).ok()?;
    if !power.is_finite() || power <= 0.0 { return None; }
    let rgb = [8, 12, 16].map(|offset| r.f32(at + offset).unwrap_or(f32::NAN) * power);
    (rgb.iter().all(|c| c.is_finite() && *c >= 0.0) && rgb.iter().any(|c| *c > 0.0)).then_some(rgb)
}
fn chicago_bitmap_references(r:&Reader,space:&Space,tag:&mut Tag,ids:&std::collections::HashMap<u32,String>,at:usize)->Result<()> {
    let body=if tag.class=="schi"{108}else{120};
    if at<space.begin||at.checked_add(body).is_none_or(|end|end>space.end){return invalid("Chicago shader body escapes tag region");}
    r.bytes(at,body)?;
    if r.u16(at+0x2a)?!=0 {return invalid("Chicago cube-map stages need a distinct decoder");}
    let block=if tag.class=="scex"&&r.u32(at+0x54)?==0 {at+0x60}else{at+0x54};
    let count=r.u32(block)? as usize;if count==0||count>4{return invalid("Chicago map count outside supported 1–4 stages");}
    let table=space.pointer(r.u32(block+4)?,count*220)?;
    if table.checked_add(count*220).is_none_or(|end|end>space.end){return invalid("Chicago stage array escapes tag region");}
    r.bytes(table,count*220)?;
    let mut layers=Vec::with_capacity(count);
    let mut references=Vec::with_capacity(count);
    for index in 0..count {let p=table+index*220;let reference=p+0x6c;let datum=r.u32(reference+12)?;
        if r.fourcc(reference)?!="bitm"||ids.get(&datum).is_none_or(|c|c!="bitm"){return invalid("Chicago bitmap stage has invalid class or datum");}
        let color_function=r.u16(p+0x2c)?;let alpha_function=r.u16(p+0x2e)?;
        if color_function>12||alpha_function>12{return invalid("Chicago colour/alpha function is unsupported");}
        layers.push(ShaderLayer{bitmap_tag_id:datum,uv_scale:[shader_scale(r,p+0x54)?,shader_scale(r,p+0x58)?],
            uv_offset:[r.f32(p+0x5c)?,r.f32(p+0x60)?],rotation:r.f32(p+0x64)?,color_function,alpha_function,
            flags:r.u16(p)?,animations:shader_transparent::animations(r,p+164)?,
            rotation_center:[r.f32(p+212)?,r.f32(p+216)?]});
        references.push(TagReference{label:if index==0{"Base map".into()}else{format!("Chicago layer {index}")},target_id:datum,class:"bitm".into(),offset:reference});
    }
    add_editable_shader_layers(tag, references);
    tag.primary_bitmap_status=Some("resolved".into());tag.shader_preview=Some(ShaderPreview{kind:"chicago".into(),emitted_radiance:shader_radiance(r,at),
        alpha_test:r.bytes(at+0x29,1)?[0]&1!=0,uv_scale:[1.,1.],two_sided:r.bytes(at+0x29,1)?[0]&4!=0,decal:r.bytes(at+0x29,1)?[0]&2!=0,framebuffer_blend:r.u16(at+0x2c)?,layers,..Default::default()});Ok(())
}

fn add_editable_shader_layers(tag: &mut Tag, references: Vec<TagReference>) {
    for (index, reference) in references.iter().enumerate() {
        let (key, label) = if index == 0 {
            ("shader-base-bitmap".to_owned(), "Base map".to_owned())
        } else {
            (format!("shader-layer-{index}-bitmap"), format!("Layer {} bitmap", index + 1))
        };
        tag.fields.push(TagField {
            key, label, offset: reference.offset, kind: "reference".into(),
            value: serde_json::json!(reference.target_id), min: 0.0, max: u32::MAX as f64,
            unit: String::new(), target_class: Some("bitm".into()),
        });
    }
    tag.references.extend(references);
}

fn read_fields(
    r: &Reader,
    space: &Space,
    tag: &mut Tag,
    ids: &std::collections::HashMap<u32, String>,
    version: u32,
) -> Result<()> {
    let Some(at) = tag.data_offset else {
        return Ok(());
    };
    // The same bounded ModelShaderReference block used by the native model
    // renderer. Expose exact identities for inspection, never editable offsets:
    // a model's geometry-part shader index belongs to this 32-byte table.
    if matches!(version,5|6|7|13|609)&&matches!(tag.class.as_str(),"mode"|"mod2") {
        space.pointer(space.address+(at-space.begin)as u32,232)?;
        let (shaders,count)=space.block(r,at+220,32,32)?;
        for index in 0..count {
            let reference_at=shaders+index*32;
            if matches!(r.fourcc(reference_at)?.as_str(),"senv"|"soso"|"schi"|"scex"|"sotr"|"sgla"|"swat"|"spla"|"smet") {
                reference(r,tag,reference_at,&format!("Shader {}",index+1),None,ids)?;
            }
        }
    }
    if matches!(version,6|7|13|609) && matches!(tag.class.as_str(),"DeLa"|"tagc"|"Soul"|"unhi"|"wphi"|"grhi"|"hudg"|"hud#"|"font"|"matg") {
        ui_tags::read(r,space,tag,ids,version)?;
    }
    if matches!(version,5|6|7|13|609)&&tag.class=="snd!" {
        space.pointer(space.address+(at-space.begin)as u32,164)?;
        for (offset,key,label,max,unit) in [(8,"sound-min-distance","Minimum audible distance",20000.,"world units"),
            (12,"sound-max-distance","Maximum audible distance",20000.,"world units"),
            (16,"sound-skip-fraction","Skip fraction",1.,""),(20,"sound-pitch-min","Minimum playback pitch",16.,"rate"),
            (24,"sound-pitch-max","Maximum playback pitch",16.,"rate"),(36,"sound-outer-gain","Outer cone gain",1.,""),
            (40,"sound-random-gain","Random gain modifier",1.,"")] {
            numeric(r,tag,at+offset,key,label,max,unit)?;
        }
        reference(r,tag,at+112,"Promotion sound",Some("snd!"),ids)?;
    }
    if matches!(version,5|6|7|13|609)&&tag.class=="lsnd" {
        space.pointer(space.address+(at-space.begin)as u32,84)?;
        let (tracks,count)=space.block(r,at+60,160,4)?;
        for index in 0..count {let track=tracks+index*160;
            for (offset,key,label,max) in [(4,"gain","Gain",1.),(8,"fade-in","Fade in duration",600.),(12,"fade-out","Fade out duration",600.)]{
                numeric(r,tag,track+offset,&format!("loop-{index}-{key}"),&format!("Track {} · {label}",index+1),max,if offset==4{""}else{"seconds"})?;
            }
            for (offset,label) in [(48,"Start"),(64,"Loop"),(80,"End"),(128,"Alternate loop"),(144,"Alternate end")]{
                reference(r,tag,track+offset,&format!("Track {} · {label}",index+1),Some("snd!"),ids)?;
            }
        }
        let (details,count)=space.block(r,at+72,104,32)?;
        for index in 0..count {reference(r,tag,details+index*104,&format!("Detail sound {}",index+1),Some("snd!"),ids)?;}
    }
    // PC-derived layouts, including the verified MCC v13 classic shader bodies.
    if matches!(tag.class.as_str(), "senv" | "soso" | "sgla" | "smet" | "swat" | "spla") && matches!(version, 5 | 6 | 7 | 13 | 609) {
        shader_bitmap_references(r, space, tag, ids, at)?;
        if tag.shader_preview.as_ref().and_then(|shader| shader.reflection.as_ref()).is_some() {
            let (face_strength, edge_strength, face_tint, edge_tint) = match tag.class.as_str() {
                "soso" => (0x144, 0x154, 0x148, 0x158),
                "swat" => (0x6c, 0x7c, 0x70, 0x80),
                "sgla" => (0x8c, 0x9c, 0x90, 0xa0),
                _ => (0x2f4, 0x2f8, 0x2a8, 0x2b4),
            };
            for (name, label, strength, tint) in [
                ("face", "Face", face_strength, face_tint),
                ("edge", "Edge", edge_strength, edge_tint),
            ] {
                numeric(r, tag, at + strength, &format!("shader-reflection-{name}-strength"),
                    &format!("{label} reflection strength"), 1.0, "")?;
                for (channel, color) in ["red", "green", "blue"].into_iter().enumerate() {
                    numeric(r, tag, at + tint + 4 * channel, &format!("shader-reflection-{name}-{color}"),
                        &format!("{label} reflection · {color}"), 1.0, "")?;
                }
            }
        }
        if version==5&&tag.class=="soso"{if let Some(preview)=tag.shader_preview.as_mut(){preview.multipurpose_xbox=true;}}
    }
    if matches!(tag.class.as_str(),"schi"|"scex")&&matches!(version,5|6|7|13|609){chicago_bitmap_references(r,space,tag,ids,at)?;}
    if tag.class=="sotr"&&matches!(version,5|6|7|13|609){shader_transparent::inspect(r,space,tag,ids,at)?;}
    if tag.class == "coll" && matches!(version, 5 | 6 | 7 | 13 | 609) {
        // Native collision damage resistance contains the maximum body and shield pools.
        space.pointer(space.address + (at - space.begin) as u32, 0xd0)?;
        numeric(r, tag, at + 0x08, "maximum-body-vitality", "Body health", 1_000_000.0, "hit points")?;
        numeric(r, tag, at + 0xcc, "maximum-shield-vitality", "Shield health", 1_000_000.0, "hit points")?;
    }
    if tag.class == "jpt!" && matches!(version, 5 | 6 | 7 | 13 | 609) {
        // Damage-effect header and damage definition, before material modifiers.
        space.pointer(space.address + (at - space.begin) as u32, 0x1dc)?;
        for (offset, key, label, unit) in [
            (0x00, "damage-falloff-radius", "Inner damage radius", "world units"),
            (0x04, "damage-cutoff-radius", "Outer damage radius", "world units"),
            (0x1d0, "damage-minimum", "Minimum damage", "hit points"),
            (0x1d4, "damage-lower-bound", "Damage lower bound", "hit points"),
            (0x1d8, "damage-upper-bound", "Damage upper bound", "hit points"),
        ] {
            numeric(r, tag, at + offset, key, label, 1_000_000.0, unit)?;
        }
        reference(r, tag, at + 0x114, "Damage sound", Some("snd!"), ids)?;
    }
    if tag.class == "actv" {
        space.pointer(space.address + (at - space.begin) as u32, 568)?;
        // Multiplayer spawners can reach these tags through carrier seats
        // even when the native scenario has no encounters.
        let editable = matches!(version, 6 | 7 | 13 | 609);
        let unit_class = r.fourcc(at + 20)?;
        for (offset, label, class) in [
            (4, "Actor definition", Some("actr")),
            (20, "Actor unit", matches!(unit_class.as_str(), "bipd" | "vehi").then_some(unit_class.as_str())),
            (36, "Major actor variant", None),
            (100, "Actor weapon", Some("weap")),
            (448, "Actor equipment", Some("eqip")),
        ] {
            reference(r, tag, at + offset, label, if editable { class } else { None }, ids)?;
        }
        if editable {
            for (offset, key, label, max, unit) in [
                (80, "actor-variant-crouch-chance", "Initial crouch chance", 1.0, "fraction"),
                (116, "actor-variant-firing-distance", "Maximum firing distance", 100_000.0, "world units"),
                (120, "actor-variant-fire-rate", "Actor firing rate", 100_000.0, ""),
                (512, "actor-variant-health", "Body health", 10_000.0, "points"),
            ] {
                numeric(r, tag, at + offset, key, label, max, unit)?;
            }
        }
    }
    if tag.class == "itmc" {
        space.pointer(space.address + (at - space.begin) as u32, 92)?;
        let (permutations, count) = space.block(r, at, 84, 32)?;
        for i in 0..count {
            reference(
                r,
                tag,
                permutations + i * 84 + 36,
                &format!("Item permutation {}", i + 1),
                None,
                ids,
            )?;
        }
    }
    if matches!(version, 5 | 6 | 7 | 13 | 609) && tag.class == "phys" {
        // Only independent runtime coefficients. Mass and moment edits also
        // require rebuilding the inertia matrices and per-point values.
        space.pointer(space.address + (at - space.begin) as u32, 0x80)?;
        for (offset, key, label, maximum) in [
            (0x1c, "physics-gravity-scale", "Gravity scale", 1000.0),
            (0x20, "physics-ground-friction", "Ground friction", 1000.0),
            (0x28, "physics-ground-damping", "Ground damping fraction", 1.0),
            (0x38, "physics-water-friction", "Water friction", 1000.0),
            (0x48, "physics-air-friction", "Air friction", 1.0),
        ] {
            numeric(r, tag, at + offset, key, label, maximum, "")?;
        }
    }
    if matches!(version,5|6|7|13|609) && tag.class=="vehi" {
        // Native Vehicle inherits Unit (0x2f0); these fields are in the common
        // pinned HEK layout. Standard source fields, not runtime extensions.
        space.pointer(space.address+(at-space.begin)as u32,0x3f0)?;
        for(offset,key,label,max)in [(0x388,"vehicle-ai-avoidance","AI avoidance distance",1e6),
            (0x38c,"vehicle-ai-pathfinding","AI pathfinding radius",1e6),
            (0x3a4,"vehicle-ai-throttle","AI throttle maximum",1e6)]{
            numeric(r,tag,at+offset,key,label,max,if offset==0x3a4{""}else{"world units"})?;
        }
    }
    if ["bipd", "vehi"].contains(&tag.class.as_str()) {
        space.pointer(space.address + (at - space.begin) as u32, 752)?;
        let editable = matches!(version, 6 | 7 | 13 | 609);
        reference(r, tag, at + 588, "Spawned actor", editable.then_some("actv"), ids)?;
        if editable {
            // Unit inherits the 0x17c-byte Object header, followed by flags and
            // the native UnitDefaultTeam short.
            let team_at = at + 0x180;
            let team = r.u16(team_at)?;
            if team <= 9 {
                tag.fields.push(TagField {
                    key: "unit-default-team".into(), label: "Default AI team".into(),
                    offset: team_at, kind: "u16".into(), value: serde_json::json!(team),
                    min: 0.0, max: 9.0, unit: "Unit team".into(), target_class: None,
                });
            }
        }
        let (seats, count) = space.block(r, at + 740, 284, 16)?;
        let editable_seat_actor = (tag.class == "vehi" && matches!(version, 5 | 6 | 7 | 13 | 609)).then_some("actv");
        for i in 0..count {
            reference(
                r,
                tag,
                seats + i * 284 + 248,
                &format!("Seat {} · built-in actor", i + 1),
                editable_seat_actor,
                ids,
            )?;
        }
        let (weapons, count) = space.block(r, at + 728, 36, 4)?;
        for i in 0..count {
            reference(
                r,
                tag,
                weapons + i * 36,
                &format!("Unit weapon {}", i + 1),
                None,
                ids,
            )?;
        }
    }
    if [
        "weap", "proj", "scen", "bipd", "vehi", "eqip", "mach", "ctrl", "lifi", "garb", "ssce",
    ]
    .contains(&tag.class.as_str())
    {
        space.pointer(space.address + (at - space.begin) as u32, 0x17c)?;
        numeric(
            r,
            tag,
            at + 4,
            "bounding-radius",
            "Bounding radius",
            10000.0,
            "world units",
        )?;
        numeric(
            r,
            tag,
            at + 0x20,
            "acceleration-scale",
            "Acceleration scale",
            1000.0,
            "",
        )?;
        // Invader HEK Object::render_bounding_radius. A CE object can use
        // a larger visibility bound than its gameplay bound.
        if version == 609 && matches!(tag.class.as_str(), "weap" | "scen" | "vehi" | "bipd" | "eqip") {
            numeric(r, tag, at + 0x104, "render-bounding-radius", "Render radius", 10000.0, "world units")?;
        }
        for (o, label) in [
            (0x28, "Model"),
            (0x38, "Animation graph"),
            (0x70, "Collision model"),
            (0x80, "Physics"),
            (0x90, "Modifier shader"),
            (0xa0, "Creation effect"),
        ] {
            reference(r, tag, at + o, label, None, ids)?;
        }
        // Object attachments include the actual looping sounds used by placed
        // sound-scenery emitters. Keep tag identity instead of name guessing.
        let (attachments,count)=space.block(r,at+0x140,72,8)?;
        for i in 0..count{reference(r,tag,attachments+i*72,&format!("Attachment {}",i+1),None,ids)?;}
    }
    if tag.class == "eqip" && matches!(version, 5 | 6 | 7 | 13 | 609) {
        space.pointer(space.address + (at - space.begin) as u32, 0x320)?;
        numeric(r, tag, at + 0x30c, "equipment-powerup-time", "Power-up duration", 86_400.0, "seconds")?;
        reference(r, tag, at + 0x310, "Pickup sound", Some("snd!"), ids)?;
    }
    if tag.class == "weap" {
        space.pointer(space.address + (at - space.begin) as u32, 0x508)?;
        if matches!(version, 5 | 6 | 7 | 13 | 609) {
            reference(r, tag, at + 0x394, "Melee damage", Some("jpt!"), ids)?;
            reference(r, tag, at + 0x3a4, "Melee response damage", Some("jpt!"), ids)?;
        }
        if version == 13 {
            reference(r, tag, at + 0x45c, "First-person model", Some("mod2"), ids)?;
            reference(r, tag, at + 0x46c, "First-person animation graph", None, ids)?;
        } else if matches!(version, 5 | 6 | 7 | 609) {
            // Verify dependency class and datum before exposing read-only preview links.
            for (offset, class, label) in [
                (0x45c, if version == 5 { "mode" } else { "mod2" }, "First-person model"),
                (0x46c, "antr", "First-person animation graph"),
            ] {
                if r.fourcc(at + offset)? == class {
                    reference(r, tag, at + offset, label, None, ids)?;
                }
            }
        }
        numeric(
            r,
            tag,
            at + 0x338,
            "ready-time",
            "Ready time",
            300.0,
            "seconds",
        )?;
        numeric(
            r,
            tag,
            at + 0x3e8,
            "autoaim-range",
            "Autoaim range",
            10000.0,
            "world units",
        )?;
        // The magazine reflexive immediately precedes the trigger reflexive.
        // Its native loaded limit is the signed short at byte 10.
        if let Ok((magazines, magazine_count)) = space.block(r, at + 0x4f0, 112, 2) {
            for i in 0..magazine_count {
                let magazine = magazines + i * 112;
                let capacity = r.u16(magazine + 10)? as i16;
                if capacity <= 0 {
                    continue;
                }
                let total = r.u16(magazine + 8)? as i16;
                tag.fields.push(TagField {
                    key: format!("magazine-capacity-{i}"),
                    label: if magazine_count == 1 { "Magazine size".into() } else { format!("Magazine {} · size", i + 1) },
                    offset: magazine + 10,
                    kind: "i16".into(),
                    value: serde_json::json!(capacity),
                    min: 1.0,
                    max: f64::from(total.max(capacity)),
                    unit: "rounds".into(),
                    target_class: None,
                });
            }
        }
        let (triggers, count) = space.block(r, at + 0x4fc, 276, 2)?;
        for i in 0..count {
            let t = triggers + i * 276;
            numeric(
                r,
                tag,
                t + 4,
                &format!("fire-min-{i}"),
                &format!("Trigger {} · minimum fire rate", i + 1),
                1000.0,
                "rounds / second",
            )?;
            numeric(
                r,
                tag,
                t + 8,
                &format!("fire-max-{i}"),
                &format!("Trigger {} · maximum fire rate", i + 1),
                1000.0,
                "rounds / second",
            )?;
            reference(
                r,
                tag,
                t + 0x94,
                &format!("Trigger {} · projectile", i + 1),
                Some("proj"),
                ids,
            )?;
            let trigger_class = r.fourcc(t + 0x94)?;
            if trigger_class != "proj" {
                // A same-class edit keeps an existing legacy vehicle spawner.
                // It does not turn a normal projectile trigger into an object spawner.
                let carrier = (trigger_class == "vehi" && matches!(version, 5 | 6 | 7 | 13 | 609)).then_some("vehi");
                let description = if carrier.is_some() { "legacy object spawner · vehicle" }
                    else { "legacy object spawner (read-only)" };
                reference(r, tag, t + 0x94, &format!("Trigger {} · {description}", i + 1), carrier, ids)?;
            }
        }
    }
    if tag.class == "proj" {
        space.pointer(space.address + (at - space.begin) as u32, 0x24c)?;
        if matches!(version, 5 | 6 | 7 | 13 | 609) {
            for (offset, label, class) in [
                (0x18c, "Super detonation effect", "effe"),
                (0x1ac, "Detonation effect", "effe"),
                (0x1f4, "Detonation start effect", "effe"),
                (0x204, "Flyby sound", "snd!"),
                (0x214, "Attached detonation damage", "jpt!"),
                (0x224, "Impact damage", "jpt!"),
            ] {
                reference(r, tag, at + offset, label, Some(class), ids)?;
            }
        }
        for (o, key, label, max, unit) in [
            (
                0x1a0,
                "collision-radius",
                "Collision radius",
                100.0,
                "world units",
            ),
            (0x1a4, "arming-time", "Arming time", 300.0, "seconds"),
            (
                0x1c8,
                "maximum-range",
                "Maximum range",
                100000.0,
                "world units",
            ),
            (0x1cc, "air-gravity", "Air gravity scale", 100.0, ""),
            (
                0x1e4,
                "initial-velocity",
                "Initial velocity",
                100000.0,
                "cached world units / tick",
            ),
            (
                0x1e8,
                "final-velocity",
                "Final velocity",
                100000.0,
                "cached world units / tick",
            ),
        ] {
            numeric(r, tag, at + o, key, label, max, unit)?;
        }
    }
    Ok(())
}
fn placements(
    r: &Reader,
    space: &Space,
    sc: usize,
    block: (usize, usize, usize, &str),
    tags: &[Tag],
    diagnostics: &mut Vec<Diagnostic>,
) -> Result<Vec<SceneObject>> {
    let (offset, palette, stride, kind) = block;
    let (at, n) = space.block(r, sc + offset, stride, 4096)?;
    let (pal, pn) = space.block(r, sc + palette, 48, 4096)?;
    let mut rows = vec![];
    for i in 0..n {
        let p = at + i * stride;
        let idx = r.u16(p)? as usize;
        if idx >= pn && idx != u16::MAX as usize {
            diagnostics.push(Diagnostic::warning("INVALID_PLACEMENT_TYPE", format!("{kind} placement {i} has palette index {idx}, outside {pn} entries. Its intended object cannot be established.")));
        }
        let tid = if idx < pn {
            Some(r.u32(pal + idx * 48 + 12)?)
        } else {
            None
        };
        let name = tid
            .and_then(|id| tags.iter().find(|t| t.id == id))
            .map(|t| t.path.rsplit('\\').next().unwrap_or(&t.path).to_string())
            .unwrap_or_else(|| kind.into());
        let expected_class = match kind {
            "Scenery" => "scen",
            "Biped" => "bipd",
            "Vehicle" => "vehi",
            "Equipment" => "eqip",
            "Weapon" => "weap",
            "Machine" => "mach",
            "Control" => "ctrl",
            "Sound scenery" => "ssce",
            "Light fixture" => "lifi",
            _ => "",
        };
        if let Some(target) = tid.and_then(|id| tags.iter().find(|t| t.id == id)) {
            if target.class != expected_class {
                diagnostics.push(Diagnostic::warning("LEGACY_PLACEMENT_CLASS", format!("{kind} placement {i} references {} tag '{}'. This legacy cross-class placement may be rejected by the target compiler.", target.class, target.path)));
            }
        }
        rows.push(SceneObject {
            id: format!("{kind}-{i}"),
            name: format!("{name} · {}", i + 1),
            kind: kind.into(),
            tag_id: tid,
            position: vec3(r, p + 8)?,
            rotation: vec3(r, p + 20)?,
            scale: [1.0; 3],
            visible: true,
            source_offset: Some(p + 8),
            rotation_offset: Some(p + 20),
            asset_id: None,
            source_model: None,
        });
    }
    Ok(rows)
}
#[derive(Clone,Copy,Debug)]
pub(crate) struct CollisionFace { pub shader:Option<u32>,pub flags:u8,pub normal:[f32;3] }
// Collision surfaces can be concave. A fan creates overlapping source faces;
// use a bounded planar ear clipping pass when recovering editable geometry.
pub(crate) fn source_polygon_triangles(poly:&[u32],positions:&[f32])->Result<Vec<[u32;3]>>{
    if poly.len()<3{return Ok(vec![]);}let p:Vec<[f64;3]>=poly.iter().map(|v|std::array::from_fn(|k|positions[*v as usize*3+k] as f64)).collect();let mut normal=[0.;3];for n in 0..p.len(){let(a,b)=(p[n],p[(n+1)%p.len()]);normal[0]+=(a[1]-b[1])*(a[2]+b[2]);normal[1]+=(a[2]-b[2])*(a[0]+b[0]);normal[2]+=(a[0]-b[0])*(a[1]+b[1]);}
    let drop=(0..3).max_by(|a,b|normal[*a].abs().total_cmp(&normal[*b].abs())).unwrap();if normal[drop].abs()<1e-12{return Ok(vec![]);}let axes:Vec<_>=(0..3).filter(|v|*v!=drop).collect();let q:Vec<[f64;2]>=p.iter().map(|p|[p[axes[0]],p[axes[1]]]).collect();let cross=|a:[f64;2],b:[f64;2],c:[f64;2]|(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);let area=(0..q.len()).map(|i|q[i][0]*q[(i+1)%q.len()][1]-q[(i+1)%q.len()][0]*q[i][1]).sum::<f64>();let sign=area.signum();let mut remaining:Vec<_>=(0..poly.len()).collect();let mut out=vec![];
    while remaining.len()>3{let mut found=false;for at in 0..remaining.len(){let a=remaining[(at+remaining.len()-1)%remaining.len()];let b=remaining[at];let c=remaining[(at+1)%remaining.len()];if cross(q[a],q[b],q[c])*sign<=1e-12{continue;}if remaining.iter().copied().filter(|v|*v!=a&&*v!=b&&*v!=c).any(|p|cross(q[a],q[b],q[p])*sign>=-1e-12&&cross(q[b],q[c],q[p])*sign>=-1e-12&&cross(q[c],q[a],q[p])*sign>=-1e-12){continue;}out.push([poly[a],poly[b],poly[c]]);remaining.remove(at);found=true;break;}if !found{return invalid("Collision polygon cannot be triangulated without overlapping source faces");}}
    if remaining.len()==3&&cross(q[remaining[0]],q[remaining[1]],q[remaining[2]]).abs()>1e-12{out.push([poly[remaining[0]],poly[remaining[1]],poly[remaining[2]]]);}Ok(out)
}
fn source_active_surfaces(r:&Reader,space:&Space,root:usize,surfaces:usize)->Result<Vec<bool>>{
    let (nodes,nodes_count)=space.block(r,root,12,262144)?;let(leaves,leaf_count)=space.block(r,root+0x18,8,262144)?;let(references,ref_count)=space.block(r,root+0x24,8,262144)?;let(nodes2d,count2d)=space.block(r,root+0x30,20,262144)?;
    let mut active=vec![false;surfaces];let mut visited=vec![false;nodes_count];let mut leaves_seen=vec![false;leaf_count];let mut nodes2d_seen=vec![false;count2d];let mut stack=vec![if nodes_count==0{0x80000000}else{0}];let mut references_to_walk=vec![];
    while let Some(child)=stack.pop(){if child==u32::MAX{continue;}if child&0x80000000!=0{let index=(child&0x7fffffff) as usize;if index>=leaf_count{return invalid("Source BSP3D leaf index is invalid");}if leaves_seen[index]{continue;}leaves_seen[index]=true;let row=leaves+index*8;let count=r.u16(row+2)? as usize;if count==0{continue;}let first=r.u32(row+4)? as usize;if first.checked_add(count).is_none_or(|end|end>ref_count){return invalid("Source BSP2D reference range is invalid");}for index in first..first+count{references_to_walk.push(r.u32(references+index*8+4)?);}}else{let index=child as usize;if index>=nodes_count{return invalid("Source BSP3D node index is invalid");}if visited[index]{continue;}visited[index]=true;stack.push(r.u32(nodes+index*12+4)?);stack.push(r.u32(nodes+index*12+8)?);}}
    while let Some(child)=references_to_walk.pop(){if child==u32::MAX{continue;}if child&0x80000000!=0{let index=(child&0x7fffffff) as usize;if index>=surfaces{return invalid("Source BSP2D surface index is invalid");}active[index]=true;}else{let index=child as usize;if index>=count2d{return invalid("Source BSP2D node index is invalid");}if nodes2d_seen[index]{continue;}nodes2d_seen[index]=true;references_to_walk.push(r.u32(nodes2d+index*20+12)?);references_to_walk.push(r.u32(nodes2d+index*20+16)?);}}
    Ok(active)
}
// A native cache may leave genuine shell faces out of its runtime search
// tree. Assembly needs the complete connected shell to perform a solid join.
// Follow stored topology without welding, inventing faces or editing the cache.
fn include_connected_shell_faces(r: &Reader, edges: usize, edge_count: usize, active: &mut [bool]) -> Result<()> {
    if !active.contains(&false) { return Ok(()); }
    let mut neighbors = vec![vec![]; active.len()];
    for index in 0..edge_count {
        let at = edges + index * 24;
        let left = r.u32(at + 16)? as usize;
        let right = r.u32(at + 20)? as usize;
        if left == right || left >= active.len() || right >= active.len() {
            // This native block does not describe a closed edge graph.
            // Keep the runtime selection and let the solid validator report it.
            return Ok(());
        }
        neighbors[left].push(right);
        neighbors[right].push(left);
    }
    let mut pending: Vec<_> = active.iter().enumerate()
        .filter_map(|(index, selected)| selected.then_some(index))
        .collect();
    while let Some(face) = pending.pop() {
        for &neighbor in &neighbors[face] {
            if !active[neighbor] {
                active[neighbor] = true;
                pending.push(neighbor);
            }
        }
    }
    Ok(())
}

/// Membership in the compiled collision BSP; this is not aircraft clearance,
/// ground contact, pathfinding or gameplay. Standard format: c20 sbsp BSP3D fields.
#[derive(Clone,Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct BspPointLocation {pub point:[f32;3],pub bsps:Vec<u16>,pub near_partition:bool,pub supports:Vec<BspPointSupport>,pub ground:Vec<BspPointSupport>}
#[derive(Clone,Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct BspPointSupport {pub bsp:u16,pub z:f32}
fn collision_leaf_at(r:&Reader,space:&Space,root:usize,point:[f32;3],budget:&mut usize)->Result<(bool,bool)>{
 let (leaf,near)=collision_leaf_index(r,space,root,point,budget)?;
 Ok((leaf.is_some(),near))
}

fn collision_leaf_index(r:&Reader,space:&Space,root:usize,point:[f32;3],budget:&mut usize)->Result<(Option<usize>,bool)>{
 let(nodes,n)=space.block(r,root,12,262144)?;let(planes,pn)=space.block(r,root+12,16,262144)?;let(_,leaves)=space.block(r,root+24,8,262144)?;
 if n==0||pn==0||leaves==0{return invalid("Compiled BSP has no usable partition tree");}
 let mut child=0u32;let mut near=false;
 for _ in 0..=n.min(4096){
  if *budget==0{return invalid("Native BSP point review exceeds its traversal budget");}*budget-=1;
  if child==u32::MAX{return Ok((None,near));}
  if child&0x80000000!=0{
   let index=(child&0x7fffffff) as usize;
   if index>=leaves{return invalid("Compiled BSP leaf index is invalid");}
   return Ok((Some(index),near));
  }
  let index=child as usize;if index>=n{return invalid("Compiled BSP node index is invalid");}let node=nodes+index*12;let plane=r.u32(node)? as usize;
  if plane>=pn{return invalid("Compiled BSP partition plane index is invalid");}
  let at=planes+plane*16;let normal=vec3(r,at)?;let distance=r.f32(at+12)?;
  if normal.iter().any(|v|!v.is_finite())||!distance.is_finite()||normal.iter().map(|v|v*v).sum::<f32>()<1e-12{return invalid("Compiled BSP partition plane is nonfinite or degenerate");}
  let side=normal[0]*point[0]+normal[1]*point[1]+normal[2]*point[2]-distance;
  if !side.is_finite(){return invalid("Native BSP point plane test overflowed");}near|=side.abs()<=1e-5;
  child=r.u32(node+if side>=0.{8}else{4})?;
 }
 invalid("Compiled BSP tree is cyclic or exceeds the supported traversal depth")
}

type VolumePoint = [f64; 3];

fn retain_volume_hull(points: &mut Vec<VolumePoint>) {
    use manifold_rust::{linalg::Vec3, manifold::Manifold};

    let vertices: Vec<_> = points.iter().map(|&[x, y, z]| Vec3::new(x, y, z)).collect();
    let hull = Manifold::hull(&vertices);
    // Degenerate hulls can represent a tangential contact. Keep their
    // original witnesses so precision never turns a contact into empty air.
    if hull.is_empty() {
        return;
    }
    let mesh = hull.get_mesh_gl64(-1);
    let stride = mesh.num_prop as usize;
    if stride < 3 {
        return;
    }
    let boundary: Vec<VolumePoint> = mesh.vert_properties.chunks_exact(stride)
        .map(|vertex| [vertex[0], vertex[1], vertex[2]])
        .collect();
    if !boundary.is_empty() && boundary.len() < points.len() {
        *points = boundary;
    }
}

fn occupied_collision_volume(
    corners: [VolumePoint; 8], nodes: usize, leaves: usize,
    mut branch: impl FnMut(usize) -> Result<([f32; 3], f32, [u32; 2])>,
) -> Result<Option<VolumePoint>> {
    const OUTSIDE: u32 = u32::MAX;
    const LEAF_BIT: u32 = 0x8000_0000;
    const POINT_LIMIT: usize = 192;
    let mut budget = 2_000_000usize;
    let mut pending = vec![(0, corners.to_vec(), 0)];
    while let Some((child, points, depth)) = pending.pop() {
        if child == OUTSIDE || points.is_empty() { continue; }
        if child & LEAF_BIT != 0 {
            if (child & !LEAF_BIT) as usize >= leaves { return invalid("Compiled BSP leaf index is invalid"); }
            return Ok(Some(std::array::from_fn(|axis| points.iter().map(|p| p[axis]).sum::<f64>() / points.len() as f64)));
        }
        if child as usize >= nodes || depth >= nodes.min(4096) {
            return invalid("Compiled BSP volume path is invalid or cyclic");
        }
        budget = budget.checked_sub(points.len())
            .ok_or_else(|| SparkError::Invalid("Native BSP volume review exceeds its traversal budget".into()))?;
        let (normal, offset, [back, front]) = branch(child as usize)?;
        let normal_length = normal.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>().sqrt();
        if !offset.is_finite() || !normal_length.is_finite() || normal_length < 1e-6 {
            return invalid("Compiled BSP partition plane is nonfinite or degenerate");
        }
        let distances: Vec<_> = points.iter().map(|point|
            normal.into_iter().zip(*point).map(|(axis, value)| f64::from(axis) * value).sum::<f64>() - f64::from(offset)
        ).collect();
        // Preserve both branches in the rounding margin of the native f32 plane.
        let margin = normal_length * 0.001;
        if distances.iter().all(|&d| d > margin) {
            pending.push((front, points, depth + 1));
        } else if distances.iter().all(|&d| d < -margin) {
            pending.push((back, points, depth + 1));
        } else {
            for (target, sign) in [(back, 1.), (front, -1.)] {
                if target == OUTSIDE { continue; }
                let plane: Vec<_> = distances.iter().map(|distance| sign * distance - margin).collect();
                let mut clipped: Vec<_> = points.iter().zip(&plane).filter_map(|(&point, &distance)|
                    (distance <= 0.).then_some(point)).collect();
                // Including all straddling chords also includes every true
                // hull edge. The extra points remain in the convex volume.
                for (i, &a) in plane.iter().enumerate() {
                    for (j, &b) in plane.iter().enumerate().skip(i + 1) {
                        budget = budget.checked_sub(1)
                            .ok_or_else(|| SparkError::Invalid("Native BSP volume review exceeds its clipping budget".into()))?;
                        if !((a < 0. && b > 0.) || (a > 0. && b < 0.)) { continue; }
                        let fraction = a / (a - b);
                        let point = std::array::from_fn(|axis| points[i][axis] + fraction * (points[j][axis] - points[i][axis]));
                        if !clipped.contains(&point) { clipped.push(point); }
                        if clipped.len() > POINT_LIMIT {
                            retain_volume_hull(&mut clipped);
                            if clipped.len() > POINT_LIMIT {
                                return invalid("Native BSP volume review exceeds its clipped point budget");
                            }
                        }
                    }
                }
                // Later cuts only need the clipped hull. Carrying every
                // interior chord intersection grows quadratically at each cut.
                if clipped.len() > 32 {
                    retain_volume_hull(&mut clipped);
                }
                pending.push((target, clipped, depth + 1));
            }
        }
    }
    Ok(None)
}

pub(crate) fn occupied_bsp_volume(
    path: &Path, inspection: &MapInspection, queries: &[(usize, [VolumePoint; 8])],
) -> Result<Option<(usize, VolumePoint)>> {
    if queries.is_empty() { return Ok(None); }
    if queries.len() > 256 || queries.iter().flat_map(|(_, corners)| corners.iter().flatten())
        .any(|coord| !coord.is_finite() || coord.abs() > 1e6)
    {
        return invalid("Native BSP volume review exceeds its input budget");
    }
    let (header, bytes, hash) = read_cache_snapshot_shared(path)?;
    if hash != inspection.sha256 { return invalid("Compiled map changed after BSP inspection"); }
    let r = Reader(&bytes);
    let space = cache_tag_space(&r, &header)?;
    let mut scenarios = inspection.tags.iter().filter(|tag| tag.class == "scnr" && tag.path == inspection.scenario_path);
    let scenario = scenarios.next().and_then(|tag| tag.data_offset)
        .ok_or_else(|| SparkError::Invalid("Compiled scenario data is unavailable".into()))? as usize;
    if scenarios.next().is_some() { return invalid("Compiled scenario is ambiguous"); }
    let (table, count) = space.block(&r, scenario + 0x5a4, 32, 16)?;
    for (query, &(slot, corners)) in queries.iter().enumerate() {
        if slot >= count { return invalid("Native volume review refers to an unavailable BSP"); }
        let entry = table + slot * 32;
        let begin = r.u32(entry)? as usize;
        let size = r.u32(entry + 4)? as usize;
        r.bytes(begin, size)?;
        if size < 24 { return invalid("Compiled BSP region is too small"); }
        let region = Space { begin, end: begin + size, address: r.u32(entry + 8)? };
        let bsp = region.pointer(r.u32(begin)?, 648)?;
        let (tree, tree_count) = region.block(&r, bsp + 0xb0, 96, 16)?;
        if tree_count != 1 { return invalid("Volume review requires one standard native collision tree"); }
        let (nodes, node_count) = region.block(&r, tree, 12, 262144)?;
        let (planes, plane_count) = region.block(&r, tree + 12, 16, 262144)?;
        let (_, leaves) = region.block(&r, tree + 24, 8, 262144)?;
        if node_count == 0 || plane_count == 0 || leaves == 0 { return invalid("Compiled BSP has no usable partition tree"); }
        let occupied = occupied_collision_volume(corners, node_count, leaves, |index| {
            let row = nodes + index * 12;
            let plane = r.u32(row)? as usize;
            if plane >= plane_count { return invalid("Compiled BSP partition plane index is invalid"); }
            let field = planes + plane * 16;
            Ok((vec3(&r, field)?, r.f32(field + 12)?, [r.u32(row + 4)?, r.u32(row + 8)?]))
        })?;
        if let Some(point) = occupied { return Ok(Some((query, point))); }
    }
    Ok(None)
}

#[cfg(test)]
#[test]
fn partition_volume_finds_a_thin_leaf_between_clear_corners() {
    const OUTSIDE: u32 = u32::MAX;
    const LEAF: u32 = 0x8000_0000;
    let corners = |min, max| std::array::from_fn(|i| [if i & 1 == 0 { min } else { max },
        (i & 2) as f64 * 0.5, (i & 4) as f64 * 0.25]);
    let branch = |i| Ok(([1., 0., 0.], if i == 0 { 0.1 } else { 0.15 },
        if i == 0 { [OUTSIDE, 1] } else { [LEAF, OUTSIDE] }));
    let point = occupied_collision_volume(corners(-1., 1.), 2, 1, branch).unwrap().unwrap();
    assert!((0.099..=0.151).contains(&point[0]));
    assert!(occupied_collision_volume(corners(-3., -2.), 2, 1, branch).unwrap().is_none());
    assert!(occupied_collision_volume(corners(2., 3.), 2, 1, branch).unwrap().is_none());
}

#[cfg(test)]
#[test]
fn partition_volume_keeps_clearance_across_many_oblique_cuts() {
    const OUTSIDE: u32 = u32::MAX;
    const LEAF: u32 = 0x8000_0000;
    let corners = std::array::from_fn(|i| std::array::from_fn(|axis| {
        if i & (1 << axis) == 0 { -1. } else { 1. }
    }));
    let normals = [
        [1., 0.31, 0.2], [0.1, 1., -0.2], [0.2, -0.3, 1.],
        [-0.8, 1., 0.2], [0.1, -1., 0.8], [-0.2, 0.3, -1.],
        [-1., -0.31, 0.2], [0.25, -0.4, 1.],
    ];
    let branch = |index: usize, end: f32| {
        if let Some(&normal) = normals.get(index) {
            Ok((normal, -0.4, [OUTSIDE, (index + 1) as u32]))
        } else {
            Ok(([1., 0., 0.], end, [OUTSIDE, LEAF]))
        }
    };
    assert!(occupied_collision_volume(corners, normals.len() + 1, 1, |i| branch(i, 2.))
        .unwrap().is_none());
    let witness = occupied_collision_volume(corners, normals.len() + 1, 1, |i| branch(i, 0.05))
        .unwrap().unwrap();
    assert!(witness[0] >= 0.049);
    for n in normals {
        assert!(n.into_iter().zip(witness).map(|(a, b)| f64::from(a) * b).sum::<f64>() >= -0.402);
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeBspPlacements {
    pub cache_sha256: String,
    pub bsp_count: usize,
    pub memberships: std::collections::BTreeMap<usize, u16>,
}

/// Index original scenario positions for viewport isolation using the native
/// collision leaf and its structure cluster. A placement can belong to several
/// overlapping BSPs. Zero means no cluster admitted its origin.
pub fn native_bsp_placements(path:&Path, inspection:&MapInspection) -> Result<NativeBspPlacements> {
    let (header, bytes, hash) = read_cache_snapshot_shared(path)?;
    if hash != inspection.sha256 || !matches!(header.version, 609 | 13) {
        return invalid("BSP placement review needs the same compiled CE or MCC source");
    }
    let reader = Reader(&bytes);
    let space = cache_tag_space(&reader, &header)?;
    let mut scenarios = inspection.tags.iter().filter(|tag| tag.class=="scnr" && tag.path==inspection.scenario_path);
    let scenario = scenarios.next().and_then(|tag| tag.data_offset)
        .ok_or_else(|| SparkError::Invalid("Compiled scenario data is unavailable".into()))? as usize;
    if scenarios.next().is_some() { return invalid("Compiled scenario is ambiguous"); }
    let (table, bsp_count) = space.block(&reader, scenario+0x5a4, 32, 16)?;
    if bsp_count < 2 || bsp_count != inspection.mesh.parts.len() {
        return invalid("Native placement regions require all compiled BSPs");
    }

    let placements: Vec<_> = inspection.objects.iter().filter_map(|object| {
        object.source_offset.map(|offset| (offset, object.position))
    }).filter(|(_,position)| position.iter().all(|value| value.is_finite() && value.abs() <= 1e6)).collect();
    if placements.len() > 32_768 { return invalid("Native placement review exceeds its object budget"); }
    let mut memberships: std::collections::BTreeMap<_,_> = placements.iter().map(|(offset,_)| (*offset,0u16)).collect();
    if memberships.len()!=placements.len() { return invalid("Native placements contain duplicate offsets"); }
    let mut budget = 12_000_000;
    for index in 0..bsp_count {
        let entry = table + index*32;
        let begin = reader.u32(entry)? as usize;
        let size = reader.u32(entry+4)? as usize;
        reader.bytes(begin, size)?;
        if size < 24 { return invalid("Compiled BSP region is too small"); }
        let region = Space { begin, end:begin+size, address:reader.u32(entry+8)? };
        let bsp = region.pointer(reader.u32(begin)?,648)?;
        let (tree, trees) = region.block(&reader,bsp+0xb0,96,16)?;
        if trees != 1 { return invalid("BSP placement review requires one native collision tree"); }
        let (leaves, leaf_count) = region.block(&reader,bsp+0xe0,16,262_144)?;
        let (_, clusters) = region.block(&reader,bsp+0x134,104,8192)?;

        let in_cluster = |point, budget: &mut usize| -> Result<bool> {
            let (leaf,_) = collision_leaf_index(&reader,&region,tree,point,budget)?;
            let Some(leaf) = leaf.filter(|&leaf| leaf < leaf_count) else { return Ok(false) };
            let cluster = reader.u16(leaves+leaf*16+8)? as i16;
            Ok(cluster >= 0 && (cluster as usize) < clusters)
        };
        for &(offset, position) in &placements {
            let mut above = position;
            above[2] += 0.05;
            if in_cluster(position,&mut budget)? || in_cluster(above,&mut budget)? {
                *memberships.get_mut(&offset).expect("placement membership initialized") |= 1u16 << index;
            }
        }
    }
    Ok(NativeBspPlacements { cache_sha256: hash, bsp_count, memberships })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BspGeometryReview {
    pub points: Vec<BspPointLocation>,
    pub route: Option<BspFlightReview>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BspFlightReview {
    pub origin: Option<[f32; 3]>,
    pub issue: Option<String>,
    pub legs: Vec<BspFlightLeg>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BspFlightLeg {
    pub action: usize,
    pub from: Option<usize>,
    pub to: usize,
    pub shared_bsps: Vec<u16>,
    pub crossing: Option<BspFlightCrossing>,
    pub obstructed_bsps: Option<Vec<u16>>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BspFlightCrossing {
    pub bsp: u16,
    pub fraction: f64,
    pub point: [f64; 3],
}
/// The native CE609 and MCC13 biped starts with the 752-byte Unit, then a
/// 4-byte moving turn speed followed by BipedFlags (Invader HEK definitions).
pub fn compiled_biped_uses_player_physics(
    path: &Path, map: &MapInspection, biped: &str,
) -> Result<bool> {
    let (bytes, offset) = compiled_biped_span(path, map, biped, 760)?;
    Ok(Reader(&bytes).u32(offset + 756)? & 2 != 0)
}

// CE cache layout reference: SnowyMouse/Invader 696830ff80af227e84e7237c2ef26eb2301ed110
// weapon.json and model_animations.json. Original Spark readback, see CONTRIBUTORS.md.
fn ce_standing_weapons(r: &Reader, space: &Space, graph: usize) -> Result<Option<Vec<Vec<u8>>>> {
    let (seats, n) = space.block(r, graph + 12, 100, 2048)?;
    let mut labels = None;
    for seat in (0..n).map(|i| seats + 100 * i) {
        if !ce_tag_label(r, seat)?.eq_ignore_ascii_case(b"stand") { continue; }
        let list = labels.get_or_insert_with(Vec::new);
        let (groups, count) = space.block(r, seat + 88, 188, 64)?;
        for group in (0..count).map(|i| groups + 188 * i) {
            let (types, size) = space.block(r, group + 176, 60, 64)?;
            for at in (0..size).map(|i| types + 60 * i) {
                if list.len() >= 4096 { return invalid("Too many standing weapon animations in this character."); }
                list.push(ce_tag_label(r, at)?.to_vec());
            }
        }
    }
    Ok(labels)
}

fn ce_tag_label<'a>(r: &'a Reader, at: usize) -> Result<&'a [u8]> {
    let bytes = r.bytes(at, 32)?;
    Ok(bytes.split(|b| *b == 0).next().unwrap_or_default())
}

// A valid actor weapon reference alone does not mean a biped can equip it.
// Keep unknown non-standing rigs outside this check. Never change shared animations.
pub(crate) fn verify_ce_squad_weapons(
    bytes: &[u8], map: &MapInspection, doc: &crate::quickforge::QuickForgeDocument,
) -> Result<()> {
    if map.header.version != 609 || map.header.extended || doc.game_mode != "campaign" { return Ok(()); }
    let mut custom = doc.campaign_encounters.iter()
        .filter(|e| e.spawner.as_ref().is_some_and(|s| s.weapon.is_some())).peekable();
    if custom.peek().is_none() { return Ok(()); }
    let r = Reader(bytes);
    let space = cache_tag_space(&r, &map.header)?;
    let linked = |tag: &Tag, label: &str, class: &str| {
        let id = tag.references.iter().find(|v| v.label == label)?.target_id;
        map.tags.iter().find(|t| t.id == id && t.class == class)
    };
    let mut graphs = std::collections::HashMap::new();
    for entry in custom {
        let name = crate::quickforge::spawner_actor_path(entry);
        let Some(actor) = map.tags.iter().find(|t| t.class == "actv" && t.path.eq_ignore_ascii_case(&name)) else { continue };
        let Some(unit) = linked(actor, "Actor unit", "bipd") else { continue };
        let Some(weapon) = linked(actor, "Actor weapon", "weap") else { continue };
        let Some(graph) = linked(unit, "Animation graph", "antr").and_then(|t| t.data_offset) else { continue };
        let Some(offset) = weapon.data_offset else { continue };
        let label = ce_tag_label(&r, offset + 780)?;
        if label.is_empty() || label.eq_ignore_ascii_case(b"unarmed") { continue; }
        if let std::collections::hash_map::Entry::Vacant(slot) = graphs.entry(graph) {
            slot.insert(ce_standing_weapons(&r, &space, graph)?);
        }
        if let Some(labels) = &graphs[&graph] {
            if !labels.iter().any(|l| l.eq_ignore_ascii_case(label)) {
                return invalid(format!("{} cannot equip {}. {} has no standing animation for this weapon. In AI encounters, choose Enemy default under Spawns with, or choose another weapon or character and rebuild.", entry.name, weapon.path, unit.path));
            }
        }
    }
    Ok(())
}

#[test]
#[ignore = "requires the private CE campaign fixture"]
fn ce_squad_weapon_kit() {
    let path = std::path::PathBuf::from(std::env::var_os("SPARK_SQUAD_DONOR").unwrap());
    let map = inspect_map(&path, path.parent()).unwrap();
    assert_eq!(map.sha256, "bce7a0a352338c9e34b94cfae0cf84bcd950b4d5052dff33887369f8a41f4d90");
    let (header, bytes, _) = read_cache_snapshot_shared(&path).unwrap();
    let r = Reader(&bytes);
    let space = cache_tag_space(&r, &header).unwrap();
    let offset = |class: &str, path: &str| map.tags.iter().find(|t| t.class == class &&
        t.path.replace('\\', "/") == path).unwrap().data_offset.unwrap();
    let pistol = ce_tag_label(&r, offset("weap", "weapons/pistol/pistol") + 780).unwrap();
    assert_eq!(pistol, b"hp");
    for (graph, expected) in [("characters/grunt/grunt", false), ("characters/marine/marine", true)] {
        let labels = ce_standing_weapons(&r, &space, offset("antr", graph)).unwrap().unwrap();
        assert_eq!(labels.iter().any(|l| l.eq_ignore_ascii_case(pistol)), expected);
    }
    // Redirect only the inspected references in memory to exercise both
    // outcomes against real graph data, without writing to the donor.
    let mut doc = crate::quickforge::create_arena("patrol", "sealedArena").unwrap();
    doc.game_mode = "campaign".into();
    doc.campaign_encounters.push(serde_json::from_value(serde_json::json!({
        "name":"test", "position":[0,0,0], "startActive":true, "actorPath":"characters/test",
        "spawner":{"group":"group","weapon":"weapons/pistol/pistol"}
    })).unwrap());
    let mut map = map;
    let weapon_id = map.tags.iter().find(|t| t.class == "weap" &&
        t.path.replace('\\', "/") == "weapons/pistol/pistol").unwrap().id;
    for (path, expected) in [("characters/grunt/grunt major plasma pistol", false),
                             ("characters/marine_armored/marine_armored assault rifle", true)] {
        let i = map.tags.iter().position(|t| t.class == "actv" && t.path.replace('\\', "/") == path).unwrap();
        let original = map.tags[i].clone();
        map.tags[i].path = "gs_actor_test".into();
        map.tags[i].references.iter_mut().find(|v| v.label == "Actor weapon").unwrap().target_id = weapon_id;
        let result = verify_ce_squad_weapons(&bytes, &map, &doc);
        if expected { result.unwrap(); }
        else { assert!(result.unwrap_err().to_string().contains("no standing animation")); }
        map.tags[i] = original;
    }
}

fn compiled_biped_span(path: &Path, map: &MapInspection, biped: &str, size: usize)
    -> Result<(Arc<Vec<u8>>, usize)> {
    if !matches!(map.header.version, 609 | 13) || map.header.extended {
        return invalid("Compiled player physics readback requires standard CE609 or MCC13");
    }
    let (header, bytes, hash) = read_cache_snapshot_shared(path)?;
    if hash != map.sha256 || header.version != map.header.version {
        return invalid("Compiled cache changed after biped inspection");
    }
    let mut tags = map.tags.iter().filter(|tag| tag.class == "bipd" && !tag.external
        && tag.path.replace('\\', "/").eq_ignore_ascii_case(biped));
    let offset = tags.next().and_then(|tag| tag.data_offset)
        .ok_or_else(|| SparkError::Invalid("Compiled playable biped data is unavailable".into()))? as usize;
    if tags.next().is_some() { return invalid("Compiled playable biped path is ambiguous"); }
    let reader = Reader(&bytes);
    let space = cache_tag_space(&reader, &header)?;
    if offset < space.begin || offset.checked_add(size).is_none_or(|end| end > space.end) {
        return invalid("Compiled playable biped data is outside native tag space");
    }
    Ok((bytes, offset))
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeStandingPill {
    pub origin_offset: f64,
    pub axis_height: f64,
    pub radius: f64,
}

/// Read the same standing segment and radius used by Forerunner's player pill.
pub fn compiled_biped_standing_pill(
    path: &Path, map: &MapInspection, biped: &str,
) -> Result<NativeStandingPill> {
    let (bytes, offset) = compiled_biped_span(path, map, biped, 1072)?;
    let reader = Reader(&bytes);
    let flags = reader.u32(offset + 756)?;
    let standing = f64::from(reader.f32(offset + 1060)?);
    let radius = f64::from(reader.f32(offset + 1068)?);
    if !standing.is_finite() || standing <= 0. || !radius.is_finite() || radius <= 0. {
        return invalid("Compiled playable biped has invalid standing collision dimensions");
    }
    Ok(NativeStandingPill {
        origin_offset: if flags & 8 == 0 { radius } else { 0. },
        axis_height: if flags & 16 == 0 { (standing - 2. * radius).max(0.) } else { 0. },
        radius,
    })
}

pub fn bsp_point_locations(path:&Path,inspection:&MapInspection,points:&[[f32;3]],ground_drop:Option<f32>)->Result<Vec<BspPointLocation>>{
 Ok(bsp_geometry_review(path,inspection,points,ground_drop,None,None)?.points)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BspWallMount {
    pub bsp: usize,
    pub position: [f32; 3],
    pub approach: [f32; 3],
}

pub fn bsp_control_wall_mount(
    path: &Path, map: &MapInspection, object_id: u32, origin: [f32; 3], yaw: f32,
) -> Result<BspWallMount> {
    if origin.iter().any(|v| !v.is_finite() || v.abs() > 4096.)
        || !yaw.is_finite() || yaw.abs() > std::f32::consts::TAU {
        return invalid("Wall review needs finite XYZ and a facing within ±360 degrees");
    }
    let (_, render) = crate::render::preview_owned_object_model(path, &map.sha256, map, object_id)?;
    let collision = crate::render::preview_owned_object_collision(path, &map.sha256, map, object_id)?
        .ok_or_else(|| SparkError::Invalid("Choose a control with native collision geometry".into()))?;
    let mut min = [f32::INFINITY; 3];
    let mut max = [f32::NEG_INFINITY; 3];
    for mesh in [&render, &collision] {
        for &index in &mesh.indices {
            let start = index as usize * 3;
            let p = mesh.positions.get(start..start + 3)
                .ok_or_else(|| SparkError::Invalid("Control has an invalid vertex reference".into()))?;
            for axis in 0..3 {
                if !p[axis].is_finite() || p[axis].abs() > 2. {
                    return invalid("The control exceeds the supported wall mount footprint");
                }
                min[axis] = min[axis].min(p[axis]);
                max[axis] = max[axis].max(p[axis]);
            }
        }
    }
    if (0..3).any(|axis| max[axis] - min[axis] <= 0.002) {
        return invalid("The control has an incomplete wall mount footprint");
    }
    let (header, bytes, hash) = read_cache_snapshot_shared(path)?;
    if hash != map.sha256 { return invalid("Compiled map changed after BSP inspection"); }
    let (mesh, _) = collision_snapshot(&header, &bytes, map)?;
    let mut result = None;
    for bsp in 0..mesh.parts.len() {
        let checker = crate::bsp_clearance::RouteChecker::for_part(&mesh, bsp)?;
        if let Some((position, approach)) = checker.terminal_wall_position(origin, yaw, [min, max])? {
            if result.is_some() { return invalid("More than one BSP supports this wall mount"); }
            result = Some(BspWallMount { bsp, position, approach });
        }
    }
    let result = result.ok_or_else(|| SparkError::Invalid(
        "No matching flat wall and clear standing approach. Move the control near a wall and point its front into the room.".into()
    ))?;
    let points = [result.position, [result.approach[0], result.approach[1], result.approach[2] + 0.6]];
    if bsp_point_locations(path, map, &points, None)?.iter().any(|row| !row.bsps.contains(&(result.bsp as u16))) {
        return invalid("The wall mount and its approach must remain inside the same BSP");
    }
    Ok(result)
}

pub fn bsp_geometry_review(
    path: &Path, inspection: &MapInspection, points: &[[f32; 3]], ground_drop: Option<f32>,
    route: Option<&crate::native_operations::NativeCommandList>, origin: Option<[f32; 3]>,
) -> Result<BspGeometryReview> {
    bsp_geometry_clearance(path, inspection, points, ground_drop, route, origin, None)
}

pub fn bsp_geometry_clearance(
    path: &Path, inspection: &MapInspection, points: &[[f32; 3]], ground_drop: Option<f32>,
    route: Option<&crate::native_operations::NativeCommandList>, origin: Option<[f32; 3]>,
    flight_radii: Option<[f32; 2]>,
) -> Result<BspGeometryReview> {
 if flight_radii.is_some_and(|r| route.is_none() || r.iter().any(|v| !v.is_finite() || !(0.01..=64.).contains(v))) {
     return invalid("Flight clearance needs a route and horizontal and vertical radii of 0.01 to 64 world units");
 }
 if origin.is_some_and(|p| p.iter().any(|v| !v.is_finite() || v.abs() > 1e6)) || origin.is_some() && route.is_none() {
     return invalid("A flight start needs finite world coordinates and a command route");
 }
 if route.is_some_and(|list| list.points.as_slice() != points) {
     return invalid("Flight command route and reviewed point coordinates differ");
 }
 let mut route_review = route.map(|list| {
     let mut review = BspFlightReview { origin, issue: None, legs: Vec::new() };
     match list.movement_destinations() {
         Ok(destinations) => {
             let mut previous = None;
             for (action, point) in destinations {
                 if previous.is_some() || origin.is_some() {
                     review.legs.push(BspFlightLeg { action, from: previous, to: point, shared_bsps: Vec::new(), obstructed_bsps: flight_radii.map(|_| Vec::new()), crossing: None });
                 }
                 previous = Some(point);
             }
         }
         Err(error) => review.issue = Some(error.to_string()),
     }
     review
 });
 if ground_drop.is_some_and(|value|!value.is_finite()||!(0.5..=64.).contains(&value)){return invalid("Ground search needs a finite downward distance from0.5to64 world units");}
 if points.is_empty()||points.len()>1024||points.iter().flatten().any(|v|!v.is_finite()||v.abs()>1e6){return invalid("Review needs1–1024 finite native BSP points within supported bounds");}
 let(header,bytes,hash)=read_cache_snapshot_shared(path)?;if hash!=inspection.sha256{return invalid("Compiled map changed after BSP inspection");}
 let r=Reader(&bytes);let space=cache_tag_space(&r,&header)?;
 let scenarios=inspection.tags.iter().filter(|tag|tag.class=="scnr"&&tag.path==inspection.scenario_path).collect::<Vec<_>>();
 if scenarios.len()!=1{return invalid("Compiled scenario is missing or ambiguous");}let sc=scenarios[0].data_offset.ok_or_else(||SparkError::Invalid("Compiled scenario data is unavailable".into()))? as usize;
 let(table,count)=space.block(&r,sc+0x5a4,32,16)?;if count==0{return invalid("Compiled scenario has no structure BSP");}
 let manual_bsp = route.filter(|list| list.flags[5]).map(|list| list.bsp);
 if manual_bsp.is_some_and(|index| index < 0 || index as usize >= count) {
     return invalid("The route's manual BSP is unavailable in this compiled reference");
 }
 let mut scratch = Vec::new();
 let mut crossing_budget = 4_000_000;
 let mut rows=points.iter().map(|point|BspPointLocation{point:*point,bsps:vec![],near_partition:false,supports:vec![],ground:vec![]}).collect::<Vec<_>>();let mut budget=1_000_000usize;
 let(mesh,_)=collision_snapshot(&header,&bytes,inspection)?;
 for index in 0..count{
  let entry=table+index*32;let begin=r.u32(entry)? as usize;let size=r.u32(entry+4)? as usize;r.bytes(begin,size)?;
  if size<24{return invalid("Compiled BSP region is too small");}let bsp_space=Space{begin,end:begin+size,address:r.u32(entry+8)?};let bsp=bsp_space.pointer(r.u32(begin)?,648)?;
  let(blocks,n)=bsp_space.block(&r,bsp+0xb0,96,16)?;if n!=1{return invalid("Point membership requires one standard collision tree per native BSP");}
  let checker=crate::bsp_clearance::RouteChecker::for_part(&mesh,index)?;
  for row in &mut rows{
   if let Some(z)=checker.native_surface_z(row.point){row.supports.push(BspPointSupport{bsp:index as u16,z});}
   if let Some(z)=ground_drop.and_then(|drop|checker.native_ground_z(row.point,drop)){row.ground.push(BspPointSupport{bsp:index as u16,z});}
  }
  for row in &mut rows{let(inside,near)=collision_leaf_at(&r,&bsp_space,blocks,row.point,&mut budget)?;if inside{row.bsps.push(index as u16);}row.near_partition|=near;}
  if let Some(review) = route_review.as_mut().filter(|review| !review.legs.is_empty() && manual_bsp.is_none_or(|bsp| bsp as usize == index)) {
      let bsp = index as u16;
      let origin_inside = match origin {
          Some(point) => collision_leaf_at(&r, &bsp_space, blocks, point, &mut budget)?.0,
          None => false,
      };
      for leg in &mut review.legs {
          let Some(from) = leg.from.map(|point| points[point]).or(origin) else {
              return invalid("Flight leg is missing its starting point");
          };
          let to = points[leg.to];
          let from_inside = leg.from.map_or(origin_inside, |point| rows[point].bsps.contains(&bsp));
          if from_inside && rows[leg.to].bsps.contains(&bsp) {
              leg.shared_bsps.push(bsp);
          }
          if let (Some(radii), Some(blocked)) = (flight_radii, &mut leg.obstructed_bsps) {
              if checker.flight_obstructed(from, to, radii, &mut scratch, &mut crossing_budget)? {
                  blocked.push(bsp);
              }
          }
          if let Some(fraction) = checker.native_route_crossing(from, to, &mut scratch, &mut crossing_budget)? {
              if leg.crossing.as_ref().is_none_or(|hit| fraction < hit.fraction) {
                  let point = std::array::from_fn(|axis| f64::from(from[axis]) + fraction * (f64::from(to[axis]) - f64::from(from[axis])));
                  leg.crossing = Some(BspFlightCrossing { bsp, fraction, point });
              }
          }
      }
  }
 }
 Ok(BspGeometryReview { points: rows, route: route_review })
}
pub(crate) fn collision_source(path:&Path,inspection:&MapInspection)->Result<(MeshData,Vec<CollisionFace>)>{
    read_collision_source(path, inspection, false)
}
pub(crate) fn collision_shell_source(path: &Path, inspection: &MapInspection) -> Result<(MeshData, Vec<CollisionFace>)> {
    read_collision_source(path, inspection, true)
}
/// Keep paired stock climbable sheets separate from the closed Boolean input.
pub(crate) fn entrance_collision_source(
    path: &Path, inspection: &MapInspection, slot: usize,
) -> Result<(MeshData, Vec<CollisionFace>, CollisionSheets)> {
    let (header, bytes, hash) = read_cache_snapshot(path)?;
    if hash != inspection.sha256 { return invalid("BSP source changed after inspection"); }
    let mut sheets = Vec::new();
    let (mesh, faces) = collision_snapshot_recover(&header, &bytes, inspection, true, Some((slot, &mut sheets)))?;
    Ok((mesh, faces, sheets))
}

type CollisionSheets = Vec<([u32; 3], CollisionFace)>;

fn read_collision_source(path: &Path, inspection: &MapInspection, include_shell_faces: bool) -> Result<(MeshData, Vec<CollisionFace>)> {
    let (header, bytes, hash) = read_cache_snapshot(path)?;
    if hash != inspection.sha256 { return invalid("BSP source changed after inspection"); }
    collision_snapshot_recover(&header, &bytes, inspection, include_shell_faces, None)
}
pub(crate) fn collision_snapshot(header:&MapHeader,bytes:&[u8],inspection:&MapInspection)->Result<(MeshData,Vec<CollisionFace>)>{
    collision_snapshot_recover(header, bytes, inspection, false, None)
}
fn collision_snapshot_recover(header:&MapHeader,bytes:&[u8],inspection:&MapInspection,include_shell_faces:bool,sheets:Option<(usize,&mut CollisionSheets)>)->Result<(MeshData,Vec<CollisionFace>)>{
    let r=Reader(&bytes);let start=header.tag_offset as usize;let array=r.u32(start)?;
    let address=match header.version{5=>0x803a6000,6=>0x4bf10000,13=>array.checked_sub(0x28).ok_or_else(||SparkError::Invalid("Invalid MCC index".into()))?,_=>0x40440000};
    let space=Space{begin:start,end:start+header.tag_size as usize,address};
    let sc=inspection.tags.iter().find(|t|t.class=="scnr"&&t.path==inspection.scenario_path).and_then(|t|t.data_offset).ok_or_else(||SparkError::Invalid("BSP scenario is unavailable".into()))? as usize;
    let mut faces=vec![];let mesh=collision_mesh_record(&r,&space,sc,&inspection.tags,Some(&mut faces),include_shell_faces,sheets)?;Ok((mesh,faces))
}
/// Read the scenery entry's authored native BSP membership bitset from the
/// cache. Collision-derived membership of the same point is a separate check.
pub fn compiled_scenery_bsp_mask(path: &Path, inspection: &MapInspection, id: &str) -> Result<u16> {
    let (header, bytes, hash) = read_cache_snapshot_shared(path)?;
    if hash != inspection.sha256 || !matches!(header.version, 13 | 609) {
        return invalid("Scenery BSP membership needs the same compiled MCC or CE cache");
    }
    let object = inspection.objects.iter().find(|object| object.id == id && object.kind == "Scenery")
        .ok_or_else(|| SparkError::Invalid(format!("Compiled scenery {id} is missing")))?;
    let offset = object.source_offset
        .ok_or_else(|| SparkError::Invalid("Scenery has no native placement record".into()))?;
    let reader = Reader(&bytes);
    if vec3(&reader, offset)? != object.position {
        return invalid("Native scenery position differs from its inspection");
    }
    // The mask follows position and rotation (six floats) in scenario_object_datum.
    reader.u16(offset + 24)
}

pub(crate) fn scenery_parameters(path: &Path, inspection: &MapInspection) -> Result<std::collections::BTreeMap<String, (u16, i16)>> {
    let (_, bytes, hash) = read_cache_snapshot(path)?;
    if hash != inspection.sha256 { return invalid("Scenery source changed after inspection"); }
    let r = Reader(&bytes);
    let mut parameters = std::collections::BTreeMap::new();
    for object in inspection.objects.iter().filter(|o| o.kind == "Scenery") {
        let position = object.source_offset.ok_or_else(|| SparkError::Invalid("Scenery has no source placement record".into()))?;
        let flags = position.checked_sub(4).ok_or_else(|| SparkError::Invalid("Invalid scenery placement offset".into()))?;
        if vec3(&r, position)? != object.position { return invalid("Scenery source position differs from its inspection"); }
        parameters.insert(object.id.clone(), (r.u16(flags)?, r.u16(flags + 2)? as i16));
    }
    Ok(parameters)
}
pub(crate) fn verify_mcc_bsp_render_coverage(path: &Path, inspection: &MapInspection, slots: &[usize]) -> Result<()> {
    if inspection.header.version != 13 || slots.is_empty() {
        return Ok(());
    }
    let (header, bytes, hash) = read_cache_snapshot(path)?;
    if hash != inspection.sha256 {
        return invalid("Compiled render source changed after inspection");
    }
    let scenario = inspection.tags.iter()
        .find(|tag| tag.class == "scnr" && tag.path == inspection.scenario_path)
        .and_then(|tag| tag.data_offset)
        .ok_or_else(|| SparkError::Invalid("Compiled scenario is unavailable for render readback".into()))?;
    crate::render::verify_mcc_subcluster_surfaces(&bytes, &header, scenario as usize, slots, &inspection.tags)
}

pub(crate) fn render_bsp_source(path:&Path,inspection:&MapInspection,index:usize)->Result<MeshData>{
    let (header,bytes,hash)=read_cache_snapshot(path)?;
    if hash!=inspection.sha256{return invalid("BSP source changed after inspection");}
    render_bsp_snapshot(&bytes,&header,inspection,index)
}
pub(crate) fn render_bsp_snapshot(bytes:&[u8],header:&MapHeader,inspection:&MapInspection,index:usize)->Result<MeshData>{
    let scenario=inspection.tags.iter().find(|t|t.class=="scnr"&&t.path==inspection.scenario_path)
        .and_then(|t|t.data_offset).ok_or_else(||SparkError::Invalid("BSP scenario is unavailable".into()))?;
    crate::render::bsp_render_geometry_selected(bytes,header,scenario,Some(index))
}
fn collision_mesh(r: &Reader, space: &Space, sc: usize, tags: &[Tag]) -> Result<MeshData> {
    collision_mesh_record(r,space,sc,tags,None,false,None)
}
fn collision_mesh_record(r: &Reader, space: &Space, sc: usize, tags: &[Tag],mut records:Option<&mut Vec<CollisionFace>>,include_shell_faces:bool,mut sheets:Option<(usize,&mut CollisionSheets)>) -> Result<MeshData> {
    let (bsps, count) = space.block(r, sc + 0x5a4, 32, 16)?;
    let mut mesh = MeshData {
        label: "Imported BSP collision geometry".into(),
        source: "halo-collision".into(),
        ..Default::default()
    };
    for i in 0..count {
        let index_start = mesh.indices.len();
        let row = bsps + i * 32;
        let begin = r.u32(row)? as usize;
        let size = r.u32(row + 4)? as usize;
        let address = r.u32(row + 8)?;
        r.bytes(begin, size)?;
        if size < 24 {
            return invalid("BSP block is too small");
        }
        let bsp_space = Space {
            begin,
            end: begin + size,
            address,
        };
        let bsp = bsp_space.pointer(r.u32(begin)?, 648)?;
        let mut material_ids=vec![];
        if records.is_some(){let (at,n)=bsp_space.block(r,bsp+0xa4,20,512)?;for m in 0..n{material_ids.push(r.u32(at+m*20+12)?);}}
        let (blocks, bn) = bsp_space.block(r, bsp + 0xb0, 96, 16)?;
        for b in 0..bn {
            let root = blocks + b * 96;
            let(planes,plane_count)=if records.is_some(){bsp_space.block(r,root+0xc,16,262144)?}else{(0,0)};
            let (surfaces, sn) = bsp_space.block(r, root + 0x3c, 12, 131072)?;
            let mut active=if records.is_some(){Some(source_active_surfaces(r,&bsp_space,root,sn)?)}else{None};
            let native_active = active.as_ref().filter(|_| sheets.as_ref().is_some_and(|(slot, _)| *slot == i)).cloned();
            let (edges, en) = bsp_space.block(r, root + 0x48, 24, 262144)?;
            if let Some(active) = active.as_mut().filter(|_| include_shell_faces) {
                include_connected_shell_faces(r, edges, en, active)?;
            }
            let (vertices, vn) = bsp_space.block(r, root + 0x54, 16, 131072)?;
            if mesh.positions.len() / 3 + vn > 500000 {
                return invalid("Collision mesh exceeds 500000 vertices");
            }
            let base = (mesh.positions.len() / 3) as u32;
            for v in 0..vn {
                mesh.positions
                    .extend_from_slice(&vec3(r, vertices + v * 16)?);
            }
            let mut climbable = std::collections::BTreeMap::<_, Vec<_>>::new();
            for s in 0..sn {
                if active.as_ref().is_some_and(|used|!used[s]){continue;}
                let first = r.u32(surfaces + s * 12 + 4)? as usize;
                let mut edge = first;
                let mut poly = vec![];
                for _ in 0..128 {
                    if edge >= en {
                        return invalid("Collision edge is outside its reflexive");
                    }
                    let at = edges + edge * 24;
                    let left = r.u32(at + 16)? as usize == s;
                    if !left && r.u32(at + 20)? as usize != s {
                        return invalid("Collision surface edge has no matching side");
                    }
                    let v = r.u32(at + if left { 0 } else { 4 })?;
                    if v as usize >= vn {
                        return invalid("Collision vertex index is out of range");
                    }
                    poly.push(base + v);
                    edge = r.u32(at + if left { 8 } else { 12 })? as usize;
                    if edge == first {
                        break;
                    }
                }
                if edge != first {
                    return invalid("Collision surface did not form a bounded closed polygon");
                }
                let Some(rows) = records.as_deref_mut() else {
                    for v in 1..poly.len().saturating_sub(1) {
                        mesh.indices.extend([poly[0], poly[v], poly[v + 1]]);
                    }
                    if mesh.indices.len() > 3000000 {
                        return invalid("Collision mesh triangle limit exceeded");
                    }
                    continue;
                };
                let at = surfaces + s * 12;
                let material = r.u16(at + 10)?;
                let shader = if material == u16::MAX {
                    None
                } else {
                    Some(*material_ids.get(material as usize)
                        .ok_or_else(|| SparkError::Invalid("BSP collision material index is invalid".into()))?)
                };
                let plane = r.u32(at)?;
                let plane_index = (plane & 0x7fffffff) as usize;
                if plane_index >= plane_count {
                    return invalid("BSP collision surface plane is invalid");
                }
                let mut normal = vec3(r, planes + plane_index * 16)?;
                if plane & 0x80000000 != 0 {
                    normal = normal.map(|coordinate| -coordinate);
                }
                let flags = r.bytes(at + 8, 1)?[0];
                let face = CollisionFace { shader, flags, normal };
                let triangles = source_polygon_triangles(&poly, &mesh.positions)?;
                if flags & 5 == 5 && native_active.as_ref().is_some_and(|used| used[s]) {
                    // Opposing native polygons can use distinct vertex records
                    // and triangulation diagonals. Match before comparing triangles.
                    let mut points = poly.iter().map(|&vertex| {
                        std::array::from_fn::<_, 3, _>(|axis| {
                            let value = mesh.positions[vertex as usize * 3 + axis];
                            if value == 0. { 0 } else { value.to_bits() }
                        })
                    }).collect::<Vec<_>>();
                    points.sort_unstable();
                    climbable.entry((shader, flags, points)).or_default().push((triangles, face));
                } else {
                    for triangle in triangles {
                        mesh.indices.extend(triangle);
                        rows.push(face);
                    }
                }
                if mesh.indices.len() > 3000000 {
                    return invalid("Collision mesh triangle limit exceeded");
                }
            }
            for mut faces in climbable.into_values() {
                let opposing = faces.len() == 2 && faces[0].1.normal.iter().zip(faces[1].1.normal)
                    .map(|(a, b)| a * b).sum::<f32>() < -0.999;
                if opposing {
                    let (triangles, face) = faces.swap_remove(0);
                    let (_, sheets) = sheets.as_mut().unwrap();
                    sheets.extend(triangles.into_iter().map(|triangle| (triangle, face)));
                } else if let Some(rows) = records.as_deref_mut() {
                    for (triangles, face) in faces {
                        for triangle in triangles {
                            mesh.indices.extend(triangle);
                            rows.push(face);
                        }
                    }
                }
            }
            if mesh.indices.len() + sheets.as_ref().map_or(0, |(_, sheets)| sheets.len() * 3) > 3000000 {
                return invalid("Collision mesh triangle limit exceeded");
            }
        }
        let tag_id = r.u32(row + 28)?;
        let name = tags
            .iter()
            .find(|t| t.id == tag_id)
            .map(|t| {
                t.path
                    .rsplit(['\\', '/'])
                    .next()
                    .unwrap_or(&t.path)
                    .to_string()
            })
            .unwrap_or_else(|| format!("BSP {}", i + 1));
        mesh.parts.push(MeshPart {
            name,
            index_start,
            index_count: mesh.indices.len() - index_start,
        });
    }
    if mesh.positions.is_empty() {
        return invalid("No readable collision BSP vertices");
    }
    Ok(mesh)
}

pub fn read_range(path: &Path, offset: u64, len: usize) -> Result<Vec<u8>> {
    if len > 4096 {
        return invalid("Range view is limited to 4096 bytes");
    }
    let mut f = File::open(path)?;
    if offset
        .checked_add(len as u64)
        .is_none_or(|n| n > f.metadata().map(|m| m.len()).unwrap_or(0))
    {
        return invalid("Range exceeds the source cache");
    }
    f.seek(SeekFrom::Start(offset))?;
    let mut b = vec![0; len];
    f.read_exact(&mut b)?;
    Ok(b)
}
pub(crate) fn validate_ui_layout(project:&crate::project::Project,inspection:&MapInspection)->Result<()> {
    ui_tags::validate_layout(project,inspection)
}

#[cfg(test)]
mod portal_readback_tests {
    use super::*;

    #[test]
    #[ignore = "requires the verified owner-installed Death Island CE609 cache"]
    fn installed_structure_reads_portals_above_the_per_cluster_limit() {
        let path = std::path::PathBuf::from(std::env::var_os("SPARK_STOCK_PORTAL_MAP").expect("Set the exact owned fixture"));
        let source_sha = "f9684cb7e5436fd2901b7ea226726a6089957b91459923421264a5436f743244";
        let map = inspect_map(&path, path.parent()).unwrap();
        assert_eq!(map.sha256, source_sha);
        let portals = compiled_portals(&path, &map, 0).unwrap();
        assert_eq!(portals.len(), 240);
        assert_eq!(portals.iter().map(|portal| portal.ring.len()).sum::<usize>(), 2183);
        assert!(portals.iter().all(|portal| portal.flags == 0 && (3..=27).contains(&portal.ring.len())));
        assert!(portals.iter().any(|portal| portal.front_cluster >= 0
            && portal.back_cluster >= 0 && portal.front_cluster != portal.back_cluster));
        assert!(compiled_portals(&path, &map, 1).is_err());
        assert_eq!(hash_file(&path).unwrap(), source_sha);
    }
}

#[cfg(test)]
mod shader_dependency_tests {
    use super::*;
    #[test]
    fn native_plasma_needs_valid_noise_references_and_intensity() {
        let at=64;
        let mut b=vec![0u8;512];
        install_ref(&mut b,at+0xd4,21,b"mtib");
        install_ref(&mut b,at+0x11c,21,b"mtib");
        b[at+0x2c..at+0x2e].copy_from_slice(&1u16.to_le_bytes());
        b[at+0x30..at+0x34].copy_from_slice(&1f32.to_le_bytes());
        let ids=std::collections::HashMap::from([(21,"bitm".into())]);
        let region=Space{begin:0,end:b.len(),address:0};
        let mut tag=shader_fixture("spla");
        read_fields(&Reader(&b),&region,&mut tag,&ids,13).unwrap();
        assert_eq!(tag.shader_preview.unwrap().plasma_intensity_source,Some(1));
        assert_eq!(tag.references.len(),2);
        assert!(tag.fields.is_empty());
        for (offset,invalid) in [(0x2c,5),(0x30,0),(0x128,u32::MAX)] {
            let mut corrupt=b.clone();
            corrupt[at+offset..at+offset+4].copy_from_slice(&invalid.to_le_bytes());
            let mut bad=shader_fixture("spla");
            read_fields(&Reader(&corrupt),&region,&mut bad,&ids,13).unwrap();
            assert!(bad.shader_preview.is_none());
        }
        let short=Space{end:at+0x14b,..region};
        assert!(shader_bitmap_references(&Reader(&b),&short,&mut shader_fixture("spla"),&ids,at).is_err());
    }
    #[test]
    fn native_meter_shader_is_bounded_exact_and_read_only(){
        let at=64;let mut b=vec![0u8;512];b[at+40..at+42].copy_from_slice(&17u16.to_le_bytes());install_ref(&mut b,at+76,21,b"mtib");
        for (i,v) in [0.45f32,0.9,0.07].iter().enumerate(){b[at+124+i*4..at+128+i*4].copy_from_slice(&v.to_le_bytes());}
        b[at+220..at+222].copy_from_slice(&3u16.to_le_bytes());b[at+224..at+226].copy_from_slice(&3u16.to_le_bytes());
        let ids=std::collections::HashMap::from([(21,"bitm".into())]);let region=Space{begin:0,end:b.len(),address:0};let original=b.clone();
        for version in [5,6,7,13,609]{let mut tag=shader_fixture("smet");read_fields(&Reader(&b),&region,&mut tag,&ids,version).unwrap();assert!(tag.fields.is_empty());assert_eq!(tag.references.len(),1);assert_eq!(tag.references[0].target_id,21);let p=tag.shader_preview.unwrap();assert_eq!(p.kind,"meter");assert!(!p.two_sided);assert!(p.decal&&p.alpha_blended);let m=p.meter.unwrap();assert_eq!(m.flags,17);assert_eq!(m.sources,[0,0,3,0,3]);assert_eq!(m.gradient_min,[0.45,0.9,0.07]);}
        assert_eq!(b,original);
        let short=Space{end:at+259,..region};assert!(shader_bitmap_references(&Reader(&b),&short,&mut shader_fixture("smet"),&ids,at).is_err());
        for (offset,value)in [(124,f32::NAN),(184,1.1),(188,-0.1)]{let mut corrupt=b.clone();corrupt[at+offset..at+offset+4].copy_from_slice(&value.to_le_bytes());assert!(shader_bitmap_references(&Reader(&corrupt),&region,&mut shader_fixture("smet"),&ids,at).is_err());}
        b[at+220..at+222].copy_from_slice(&5u16.to_le_bytes());assert!(shader_bitmap_references(&Reader(&b),&region,&mut shader_fixture("smet"),&ids,at).is_err());
        let mut bad=shader_fixture("smet");shader_bitmap_references(&Reader(&original),&region,&mut bad,&std::collections::HashMap::new(),at).unwrap();assert_eq!(bad.primary_bitmap_status.as_deref(),Some("invalid"));assert!(bad.shader_preview.is_none());
    }
    #[test]
    fn native_model_shader_links_are_bounded_exact_and_read_only() {
        let mut bytes=vec![0u8;640];
        bytes[64+220..64+224].copy_from_slice(&3u32.to_le_bytes());
        bytes[64+224..64+228].copy_from_slice(&400u32.to_le_bytes());
        install_ref(&mut bytes,400,17,b"osos");
        install_ref(&mut bytes,432,18,b"algs");
        install_ref(&mut bytes,464,19,b"!dns");
        let original=bytes.clone();
        let ids=std::collections::HashMap::from([(17,"soso".into()),(18,"sgla".into()),(19,"snd!".into())]);
        let region=Space{begin:0,end:bytes.len(),address:0};
        for (version,class) in [(5,"mode"),(6,"mod2"),(7,"mod2"),(13,"mod2"),(609,"mod2")] {
            let mut tag=shader_fixture(class);read_fields(&Reader(&bytes),&region,&mut tag,&ids,version).unwrap();
            assert_eq!(tag.references.len(),2);assert!(tag.fields.is_empty());
            assert_eq!((tag.references[0].target_id,tag.references[1].target_id),(17,18));
            assert_eq!(tag.references[1].offset,432);
        }
        assert_eq!(bytes,original);
        let wrong=std::collections::HashMap::from([(17,"bitm".into())]);
        let mut tag=shader_fixture("mod2");read_fields(&Reader(&bytes),&region,&mut tag,&wrong,13).unwrap();assert!(tag.references.is_empty());
        for (count,pointer) in [(33u32,400u32),(2,620),(1,32)] {
            bytes[64+220..64+224].copy_from_slice(&count.to_le_bytes());bytes[64+224..64+228].copy_from_slice(&pointer.to_le_bytes());
            let bounded=Space{begin:64,end:bytes.len(),address:64};
            assert!(read_fields(&Reader(&bytes),&bounded,&mut shader_fixture("mod2"),&ids,13).is_err());
        }
    }
    #[test]
    fn recovered_concave_collision_preserves_area_and_winding() {
        let positions = [0.,0.,0.,2.,0.,0.,2.,1.,0.,1.,1.,0.,1.,2.,0.,0.,2.,0.];
        for polygon in [vec![2,3,4,5,0,1],vec![1,0,5,4,3,2]] {
            let triangles = source_polygon_triangles(&polygon,&positions).unwrap();
            assert_eq!(triangles.len(),4);
            let areas: Vec<_> = triangles.iter().map(|t| {
                let p:Vec<_> = t.iter().map(|i| &positions[*i as usize*3..*i as usize*3+2]).collect();
                ((p[1][0]-p[0][0])*(p[2][1]-p[0][1])-(p[1][1]-p[0][1])*(p[2][0]-p[0][0]))/2.
            }).collect();
            assert!(areas.iter().all(|a| a.signum()==areas[0].signum()));
            assert!((areas.iter().sum::<f32>().abs()-3.).abs()<1e-6);
        }
    }
    fn shader_fixture(class: &str) -> Tag {
        Tag {
            id: 1,
            index: 0,
            class: class.into(),
            path: "test/shaders/fixture".into(),
            data_offset: Some(64),
            external: false,
            fields: vec![],
            references: vec![],
            primary_bitmap_status:Some("unavailable".into()),shader_preview:None,
        }
    }
    fn install_ref(bytes: &mut [u8], field: usize, datum: u32, class: &[u8; 4]) {
        // FourCC on disk is byte-reversed by the cache Reader.
        bytes[field..field + 4].copy_from_slice(class);
        bytes[field + 12..field + 16].copy_from_slice(&datum.to_le_bytes());
    }
    #[test]
    fn water_preview_checks_ripple_bounds_and_keeps_source_motion() {
        let mut bytes=vec![0;512];
        let at=64;
        let region=Space{begin:0,end:bytes.len(),address:0};
        let ids=std::collections::HashMap::from([(1,"bitm".into()),(2,"bitm".into()),(3,"bitm".into())]);
        for (i,offset) in [0x4c,0x9c,0xc8].into_iter().enumerate(){install_ref(&mut bytes,at+offset,i as u32+1,b"mtib");}
        bytes[at+0x124..at+0x128].copy_from_slice(&1u32.to_le_bytes());
        bytes[at+0x128..at+0x12c].copy_from_slice(&400u32.to_le_bytes());
        for (pos,value) in [(at+0xc0,0.25f32),(at+0xc4,3.),(404,0.7),(400+0x2c,0.5)]{
            bytes[pos..pos+4].copy_from_slice(&value.to_le_bytes());
        }
        bytes[400+0x38]=2;
        bytes[400+0x3a]=3;
        let mut tag=shader_fixture("swat");
        read_fields(&Reader(&bytes),&region,&mut tag,&ids,609).unwrap();
        let shader=tag.shader_preview.unwrap();
        assert_eq!(shader.kind,"water");
        assert_eq!(shader.reflection.unwrap().bitmap_tag_id,2);
        assert_eq!(shader.ripples[0].scale,6.);
        assert_eq!(shader.ripples[0].image,3);
        assert_eq!(shader.ripples[0].velocity,[1.,0.]);
        bytes[at+0x124]=5;
        assert!(read_fields(&Reader(&bytes),&region,&mut shader_fixture("swat"),&ids,609).is_err());
    }
    #[test]
    fn classic_environment_base_is_distinct_from_detail_and_bump() {
        let mut bytes = vec![0xff; 1200];
        install_ref(&mut bytes, 64 + 0x88, 44, b"mtib");
        install_ref(&mut bytes, 64 + 0xB8, 45, b"mtib");
        install_ref(&mut bytes, 64 + 0x128, 46, b"mtib");
        let ids = std::collections::HashMap::from([
            (44, "bitm".to_string()),
            (45, "bitm".to_string()),
            (46, "bitm".to_string()),
        ]);
        let region = Space {begin: 0, end: bytes.len(), address: 0};
        bytes[64+0xb4..64+0xb8].copy_from_slice(&1f32.to_le_bytes());
        for (i,v) in [2f32,0.5,0.25,0.].into_iter().enumerate(){
            bytes[68+i*4..72+i*4].copy_from_slice(&v.to_le_bytes());
        }
        let mut tag = shader_fixture("senv");
        shader_bitmap_references(&Reader(&bytes), &region, &mut tag, &ids, 64).unwrap();
        assert_eq!(tag.primary_bitmap_status.as_deref(), Some("resolved"));
        assert_eq!(tag.references.len(), 3);
        assert_eq!(tag.references[0].target_id, 44);
        assert_eq!(tag.references[0].label, "Base map");
        assert_eq!(tag.references[1].label, "Primary detail map");
        assert_eq!(tag.references[2].label, "Bump map");
        assert_eq!(tag.shader_preview.as_ref().unwrap().emitted_radiance,Some([1.,0.5,0.]));
        assert!(!tag.shader_preview.as_ref().unwrap().two_sided,"environment shaders must not invent a two-sided flag");
        assert_eq!(tag.fields.len(), 3);
        assert_eq!(tag.fields[2].key, "shader-bump-bitmap");
        assert_eq!(tag.fields[2].offset, 64 + 0x128);
        assert_eq!(tag.fields[0].key, "shader-base-bitmap");
        assert_eq!(tag.fields[0].offset, 64 + 0x88);
        assert_eq!(tag.fields[0].target_class.as_deref(), Some("bitm"));
        assert_eq!(tag.fields[1].key, "shader-primary-detail-bitmap");
        assert_eq!(tag.fields[1].offset, 64 + 0xb8);
    }
    #[test]
    fn environment_reflection_preserves_authored_lightmap_brightness_scale() {
        let at = 64;
        let mut bytes = vec![0u8; 1200];
        install_ref(&mut bytes, at + 0x88, 44, b"mtib");
        install_ref(&mut bytes, at + 0x324, 45, b"mtib");
        let ids = std::collections::HashMap::from([(44, "bitm".into()), (45, "bitm".into())]);
        let space = Space { begin: 0, end: bytes.len(), address: 0 };
        for (scale, expected) in [(0.0f32, Some(0.0)), (0.7, Some(0.7)), (1.0, Some(1.0)), (1.5, None), (f32::NAN, None)] {
            bytes[at + 0x2d4..at + 0x2d8].copy_from_slice(&scale.to_le_bytes());
            let mut tag = shader_fixture("senv");
            shader_bitmap_references(&Reader(&bytes), &space, &mut tag, &ids, at).unwrap();
            let reflection = tag.shader_preview.unwrap().reflection.unwrap();
            assert_eq!(reflection.bitmap_tag_id, 45);
            assert_eq!(reflection.lightmap_brightness_scale, expected);
        }
    }
    #[test]
    fn glass_detail_and_bump_are_distinct_from_reflections() {
        let mut bytes = vec![0u8; 1200];
        let at = 64;
        let mut ids = std::collections::HashMap::new();
        for (offset, id) in [(0x158, 11), (0x16c, 12), (0xc0, 13), (0xac, 14)] {
            install_ref(&mut bytes, at + offset, id, b"mtib");
            ids.insert(id, "bitm".to_owned());
        }
        let region = Space { begin: 0, end: bytes.len(), address: 0 };
        let mut tag = shader_fixture("sgla");
        shader_bitmap_references(&Reader(&bytes), &region, &mut tag, &ids, at).unwrap();
        for (key, offset) in [("shader-primary-detail-bitmap", 0x16c), ("shader-bump-bitmap", 0xc0)] {
            let field = tag.fields.iter().find(|f| f.key == key).unwrap();
            assert_eq!(field.offset, at + offset);
            assert_eq!(field.target_class.as_deref(), Some("bitm"));
        }
        assert!(!tag.fields.iter().any(|f| f.offset == at + 0xac));
    }
    #[test]
    fn model_shader_uses_diffuse_not_multipurpose() {
        let mut bytes = vec![0xff; 1200];
        install_ref(&mut bytes, 64 + 0xA4, 88, b"mtib");
        install_ref(&mut bytes, 64 + 0xBC, 89, b"mtib");
        let ids = std::collections::HashMap::from([
            (88, "bitm".to_string()),
            (89, "bitm".to_string()),
        ]);
        let region = Space {begin: 0, end: bytes.len(), address: 0};
        bytes[0x40+0x9c..0x40+0xa4].copy_from_slice(&[0,0,128,63,0,0,128,63]);
        bytes[64+0x70..64+0x90].fill(0);
        bytes[64+0x72..64+0x74].copy_from_slice(&2u16.to_le_bytes());
        bytes[64+0x74..64+0x78].copy_from_slice(&2f32.to_le_bytes());
        bytes[64+0x84..64+0x88].copy_from_slice(&0.75f32.to_le_bytes());
        let mut tag = shader_fixture("soso");
        shader_bitmap_references(&Reader(&bytes), &region, &mut tag, &ids, 64).unwrap();
        assert_eq!(tag.primary_bitmap_status.as_deref(), Some("resolved"));
        assert_eq!(tag.references.len(), 2);
        assert_eq!(tag.references[0].label, "Diffuse map");
        assert_eq!(tag.references[1].label, "Multipurpose map");
        let glow=tag.shader_preview.unwrap().self_illumination.unwrap();assert_eq!(glow.function,2);assert_eq!(glow.period,2.);assert_eq!(glow.upper,[0.75,0.,0.]);
        bytes[64+0x84..64+0x88].copy_from_slice(&f32::NAN.to_le_bytes());let mut bad=shader_fixture("soso");assert!(shader_bitmap_references(&Reader(&bytes),&region,&mut bad,&ids,64).is_err());
    }
    #[test]
    fn model_detail_order_preserves_the_native_flag_without_reinterpreting_environment_alpha() {
        let mut bytes=vec![0u8;1200];let at=64;
        install_ref(&mut bytes,at+0xa4,88,b"mtib");
        let ids=std::collections::HashMap::from([(88,"bitm".into())]);
        let region=Space{begin:0,end:bytes.len(),address:0};
        for flags in [0u16,1,4,64,65] {
            bytes[at+40..at+42].copy_from_slice(&flags.to_le_bytes());
            let original=bytes.clone();let mut tag=shader_fixture("soso");
            shader_bitmap_references(&Reader(&bytes),&region,&mut tag,&ids,at).unwrap();
            let preview=tag.shader_preview.unwrap();assert_eq!(preview.detail_after_reflection,flags&1!=0);
            assert_eq!(tag.fields.len(), 1);assert_eq!(tag.fields[0].offset, at + 0xa4);assert_eq!(bytes,original);
            let mut old=serde_json::to_value(&preview).unwrap();old.as_object_mut().unwrap().remove("detailAfterReflection");
            assert!(!serde_json::from_value::<ShaderPreview>(old).unwrap().detail_after_reflection);
        }
        install_ref(&mut bytes,at+0x88,88,b"mtib");bytes[at+40..at+42].copy_from_slice(&1u16.to_le_bytes());
        let mut environment=shader_fixture("senv");shader_bitmap_references(&Reader(&bytes),&region,&mut environment,&ids,at).unwrap();
        let preview=environment.shader_preview.unwrap();assert!(preview.alpha_test);assert!(!preview.detail_after_reflection);
    }
    #[test]fn environment_reflection_mode_survives_source_inspection_without_editing_bytes(){
        let mut bytes=vec![0u8;1200];let at=64;install_ref(&mut bytes,at+0x88,17,b"mtib");install_ref(&mut bytes,at+0x324,18,b"mtib");let ids=std::collections::HashMap::from([(17,"bitm".into()),(18,"bitm".into())]);let region=Space{begin:0,end:bytes.len(),address:0};
        for mode in [0u16,1,2,3,u16::MAX]{bytes[at+0x2d2..at+0x2d4].copy_from_slice(&mode.to_le_bytes());let before=bytes.clone();let mut tag=shader_fixture("senv");shader_bitmap_references(&Reader(&bytes),&region,&mut tag,&ids,at).unwrap();let reflection=tag.shader_preview.unwrap().reflection.unwrap();assert_eq!(reflection.native_type,Some(mode).filter(|v|*v<=2));assert_eq!(bytes,before);let mut old=serde_json::to_value(&reflection).unwrap();old.as_object_mut().unwrap().remove("nativeType");assert_eq!(serde_json::from_value::<ShaderReflection>(old).unwrap().native_type,None);}
    }
    #[test]
    fn native_model_decals_disable_cutout_without_changing_opaque_or_environment_flags(){
        let mut bytes=vec![0u8;1200];let at=64;
        install_ref(&mut bytes,at+0xa4,88,b"mtib");
        let ids=std::collections::HashMap::from([(88,"bitm".into())]);
        let region=Space{begin:0,end:bytes.len(),address:0};
        for flags in [0u16,1,2,4,8,9,12,64,72] {
            bytes[at+40..at+42].copy_from_slice(&flags.to_le_bytes());
            let original=bytes.clone();let mut tag=shader_fixture("soso");
            shader_bitmap_references(&Reader(&bytes),&region,&mut tag,&ids,at).unwrap();
            let preview=tag.shader_preview.unwrap();
            assert_eq!(preview.alpha_test,flags&12==0,"native model flags {flags:#x}");
            assert_eq!(preview.alpha_blended,flags&8!=0);assert_eq!(preview.decal,flags&8!=0);
            assert_eq!(tag.fields.len(), 1);assert_eq!(tag.fields[0].offset, at + 0xa4);assert_eq!(bytes,original);
        }
    }
    #[test]
    fn native_glass_keeps_tint_reflection_and_transparency_instead_of_an_opaque_shell(){
        let mut bytes=vec![0u8;1200];let at=64;
        install_ref(&mut bytes,at+0x158,17,b"mtib");install_ref(&mut bytes,at+0xac,18,b"mtib");
        bytes[at+40..at+42].copy_from_slice(&4u16.to_le_bytes());
        for(offset,value)in [(0x54,0.65f32),(0x58,0.7),(0x5c,1.),(0x8c,0.25),(0x9c,1.),(0x154,1.)]{bytes[at+offset..at+offset+4].copy_from_slice(&value.to_le_bytes());}
        for offset in [0x90,0x94,0x98,0xa0,0xa4,0xa8]{bytes[at+offset..at+offset+4].copy_from_slice(&1f32.to_le_bytes());}
        let region=Space{begin:0,end:bytes.len(),address:0};let ids=std::collections::HashMap::from([(17,"bitm".into()),(18,"bitm".into())]);let mut tag=shader_fixture("sgla");
        shader_bitmap_references(&Reader(&bytes),&region,&mut tag,&ids,at).unwrap();let preview=tag.shader_preview.unwrap();
        assert_eq!(preview.kind,"glass");assert!(preview.alpha_blended&&preview.two_sided);assert_eq!(preview.glass_tint,Some([0.65,0.7,1.]));assert_eq!(preview.reflection.unwrap().bitmap_tag_id,18);
        // Xbox Pelican glass intentionally has no diffuse image. Keep its
        // exact reflection/tint rather than discarding the material or using
        // the reflection cube as if it were an ordinary 2D base map.
        bytes[at+0x158+12..at+0x158+16].copy_from_slice(&u32::MAX.to_le_bytes());
        let mut absent=shader_fixture("sgla");shader_bitmap_references(&Reader(&bytes),&region,&mut absent,&ids,at).unwrap();
        assert_eq!(absent.primary_bitmap_status.as_deref(),Some("not-required"));
        let absent=absent.shader_preview.unwrap();assert_eq!(absent.glass_diffuse_absent,Some(true));assert_eq!(absent.reflection.unwrap().bitmap_tag_id,18);
        install_ref(&mut bytes,at+0x158,999,b"mtib");let mut invalid=shader_fixture("sgla");shader_bitmap_references(&Reader(&bytes),&region,&mut invalid,&ids,at).unwrap();assert_eq!(invalid.primary_bitmap_status.as_deref(),Some("invalid"));assert!(invalid.shader_preview.is_none());
        install_ref(&mut bytes,at+0x158,17,b"mtib");
        let mut corrupt=shader_fixture("sgla");bytes[at+0x54..at+0x58].copy_from_slice(&f32::NAN.to_le_bytes());assert!(shader_bitmap_references(&Reader(&bytes),&region,&mut corrupt,&ids,at).is_err());
    }
    #[test]
    fn glass_tint_map_has_its_own_exact_dependency_scale_and_bounds() {
        let mut bytes=vec![0u8;1200];let at=64;
        for offset in [0x158,0x16c,0xc0,0xac]{bytes[at+offset+12..at+offset+16].copy_from_slice(&u32::MAX.to_le_bytes());}
        install_ref(&mut bytes,at+0x64,88,b"mtib");
        bytes[at+0x60..at+0x64].copy_from_slice(&2f32.to_le_bytes());
        let ids=std::collections::HashMap::from([(88,"bitm".into())]);let region=Space{begin:0,end:bytes.len(),address:0};
        let original=bytes.clone();let mut tag=shader_fixture("sgla");
        shader_bitmap_references(&Reader(&bytes),&region,&mut tag,&ids,at).unwrap();
        assert_eq!(tag.references.len(),1);assert_eq!(tag.references[0].label,"Background tint map");assert_eq!(tag.references[0].target_id,88);
        let preview=tag.shader_preview.unwrap();assert_eq!(preview.glass_tint_scale,Some(2.));assert_eq!(preview.glass_diffuse_absent,Some(true));
        assert!(tag.fields.is_empty());assert_eq!(bytes,original);
        bytes[at+0x60..at+0x64].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(shader_bitmap_references(&Reader(&bytes),&region,&mut shader_fixture("sgla"),&ids,at).is_err());
        let truncated=Space{begin:0,end:at+479,address:0};
        assert!(shader_bitmap_references(&Reader(&original),&truncated,&mut shader_fixture("sgla"),&ids,at).is_err());
    }
    #[test]
    fn environment_repeat_flags_and_bump_axes_follow_the_compiled_shader() {
        let at = 64;
        let mut bytes = vec![0u8; 1200];
        let region = Space {begin: 0, end: bytes.len(), address: 0};
        let ids = std::collections::HashMap::from([(17, "bitm".to_string())]);
        for offset in [0x88, 0xcc, 0x128] {
            install_ref(&mut bytes, at + offset, 17, b"mtib");
        }
        bytes[at + 0x6c] = 1;
        bytes[at + 0xb0] = 2;
        for (offset, repeat) in [(0x124, 3f32), (0x138, 6.), (0x13c, 1.5)] {
            bytes[at + offset..at + offset + 4].copy_from_slice(&repeat.to_le_bytes());
        }
        let read = |data: &[u8]| {
            let mut tag = shader_fixture("senv");
            shader_bitmap_references(&Reader(data), &region, &mut tag, &ids, at).unwrap();
            tag.shader_preview.unwrap()
        };
        let env = read(&bytes);
        assert!(env.rescale_detail_maps && !env.alpha_test);
        assert_eq!(env.bump_repeat, Some([6.,1.5]));
        assert_eq!(env.detail_function, 2);
        bytes[at + 0x6c] = 2;
        bytes[at + 0x13c..at + 0x140].fill(0);
        let fallback = read(&bytes);
        assert!(!fallback.rescale_detail_maps);
        assert_eq!(fallback.bump_repeat, None);
        assert_eq!(fallback.bump_scale, 3.);
    }
    #[test]
    fn shader_bitmap_id_mismatch_is_not_resolved() {
        let mut bytes = vec![0xff; 1200];
        install_ref(&mut bytes, 64 + 0x88, 17, b"mtib");
        let region = Space {begin: 0, end: bytes.len(), address: 0};
        let mut tag = shader_fixture("senv");
        let wrong_class = std::collections::HashMap::from([(17, "snd!".to_string())]);
        shader_bitmap_references(&Reader(&bytes), &region, &mut tag, &wrong_class, 64).unwrap();
        assert_eq!(tag.primary_bitmap_status.as_deref(), Some("invalid"));
        assert!(tag.references.is_empty());
        let mut empty_tag = shader_fixture("senv");
        shader_bitmap_references(&Reader(&vec![0xff; 1200]), &region, &mut empty_tag, &wrong_class, 64).unwrap();
        assert_eq!(empty_tag.primary_bitmap_status.as_deref(), Some("missing"));
    }
    #[test]
    fn shader_data_cannot_escape_the_tag_region() {
        let bytes = vec![0xff; 1200];
        let too_short = Space {begin: 0, end: 128, address: 0};
        let mut tag = shader_fixture("senv");
        assert!(shader_bitmap_references(&Reader(&bytes), &too_short, &mut tag,
            &std::collections::HashMap::new(), 64).is_err());
        assert!(tag.references.is_empty());
    }
    #[test]
    fn collision_health_fields_use_native_body_and_shield_cells() {
        let mut bytes = vec![0u8; 512];
        let at = 64;
        bytes[at + 8..at + 12].copy_from_slice(&0.25f32.to_le_bytes());
        bytes[at + 0xcc..at + 0xd0].copy_from_slice(&125.0f32.to_le_bytes());
        let space = Space { begin: 0, end: bytes.len(), address: 0 };
        let mut tag = shader_fixture("coll");
        read_fields(&Reader(&bytes), &space, &mut tag, &Default::default(), 5).unwrap();
        assert_eq!(tag.fields.iter().map(|f| (f.key.as_str(),f.offset,f.value.as_f64().unwrap())).collect::<Vec<_>>(), vec![
            ("maximum-body-vitality", at + 8, 0.25), ("maximum-shield-vitality", at + 0xcc, 125.0),
        ]);
    }
    #[test]
    fn chicago_stages_keep_exact_image_id_and_uv_transform() {
        let mut bytes=vec![0u8;1200];
        bytes[64+0x54..64+0x58].copy_from_slice(&2u32.to_le_bytes());
        bytes[64+0x58..64+0x5c].copy_from_slice(&512u32.to_le_bytes());
        bytes[64+0x29]=5;
        bytes[68..72].copy_from_slice(&35f32.to_le_bytes());
        bytes[72..76].copy_from_slice(&0.25f32.to_le_bytes());
        bytes[80..84].copy_from_slice(&1f32.to_le_bytes());
        for (index,id) in [44u32,45].into_iter().enumerate(){
            let at=512+index*220;install_ref(&mut bytes,at+0x6c,id,b"mtib");
            bytes[at+0x54..at+0x58].copy_from_slice(&(if index==0{1f32}else{6f32}).to_le_bytes());
            bytes[at+0x58..at+0x5c].copy_from_slice(&2f32.to_le_bytes());
        }
        let ids=std::collections::HashMap::from([(44,"bitm".into()),(45,"bitm".into())]);
        let region=Space{begin:0,end:1200,address:0};let mut tag=shader_fixture("schi");
        chicago_bitmap_references(&Reader(&bytes),&region,&mut tag,&ids,64).unwrap();
        let metadata=tag.shader_preview.unwrap();assert_eq!(metadata.layers.len(),2);
        assert_eq!(metadata.layers[1].bitmap_tag_id,45);assert_eq!(metadata.layers[1].uv_scale,[6.,2.]);
        assert!(metadata.alpha_test&&metadata.two_sided);
        assert_eq!(metadata.emitted_radiance, Some([8.75, 0., 35.]));
        // An unsupported array size or stage datum cannot authorize a bitmap.
        bytes[64+0x54..64+0x58].copy_from_slice(&5u32.to_le_bytes());
        assert!(chicago_bitmap_references(&Reader(&bytes),&region,&mut shader_fixture("schi"),&ids,64).is_err());
        bytes[64+0x54..64+0x58].copy_from_slice(&2u32.to_le_bytes());
        install_ref(&mut bytes,512+0x6c,99,b"mtib");
        assert!(chicago_bitmap_references(&Reader(&bytes),&region,&mut shader_fixture("schi"),&ids,64).is_err());
    }
}

#[cfg(test)]
mod bsp_point_tests {
 use super::*;

 #[test]
 #[ignore = "requires the reviewed predecessor and revised Black Echo CE609 caches"]
 fn black_echo_compiled_bsp_flight_crossings() {
     let cases = [
         ("SPARK_BLACK_ECHO_PREDECESSOR", "dee2d9a79a6e9ca3cb13828852c340896d6ceba7985f798f6e97a9c5efb8dc94", Some([54.075, -111.809, 1.900])),
         ("SPARK_BLACK_ECHO_REVISED", "0ec05e4139e4f9a910eaee0527c6c25574ab363ee21b0aa4e8f49acb62d8bfd6", None),
     ];
     for (env, hash, previous_origin) in cases {
         let cache = std::path::PathBuf::from(std::env::var_os(env).expect(env));
         let inspection = inspect_map(&cache, None).unwrap();
         assert_eq!(inspection.sha256, hash);
         let routes = scenario_command_readback(&cache, &inspection).unwrap();
         let field = routes.iter().find(|route| route.name == "field_route").unwrap();
         let revised_starts = if previous_origin.is_none() {
             let logic = scenario_logic_readback(&cache, &inspection).unwrap();
             let name_index = logic.names.iter().position(|name| name.name == "extraction_pelican").unwrap();
             let aircraft = logic.vehicles.iter().find(|vehicle| vehicle.name_index == name_index as i16).unwrap();
             let (_, arrival) = field.movement_destinations().unwrap().into_iter().last().unwrap();
             Some([aircraft.position, field.points[arrival]])
         } else {
             None
         };
         for (index, name) in ["field_route", "hub_route"].into_iter().enumerate() {
             let route = routes.iter().find(|route| route.name == name).expect(name);
             let origin = revised_starts.map(|starts| starts[index]).or(previous_origin.filter(|_| index == 0));
             let review = bsp_geometry_review(&cache, &inspection, &route.points, None, Some(route), origin)
                 .unwrap().route.unwrap();
             eprintln!("{hash} {name}: {}", serde_json::to_string(&review).unwrap());
             assert!(review.issue.is_none());
             if previous_origin.is_some() && index == 0 {
                 let first = &review.legs[0];
                 let hit = first.crossing.as_ref().expect("The reported Pelican takeoff crossed terrain");
                 assert_eq!(hit.bsp, 0);
                 assert!(hit.fraction > 0.15 && hit.fraction < 0.35);
                 assert!((hit.point[0] - 57.241).abs() < 0.25);
             } else if previous_origin.is_none() {
                 assert_eq!(review.legs.len(), [3, 6][index]);
                 assert_eq!(review.legs[0].from, None);
                 assert!(review.legs.iter().all(|leg| leg.crossing.is_none() && leg.shared_bsps == [0]));
             }
         }
         assert_eq!(hash_file(&cache).unwrap(), hash);
     }
 }

 #[test]
 #[ignore = "requires the reviewed original and revised Black Echo Spirit CE609 caches"]
 fn black_echo_spirit_departure_and_return_crossings() {
     let load = |env, sha| {
         let path = std::path::PathBuf::from(std::env::var_os(env).expect(env));
         let inspection = inspect_map(&path, None).unwrap();
         assert_eq!(inspection.sha256, sha);
         let routes = scenario_command_readback(&path, &inspection).unwrap();
         (path, inspection, routes)
     };
     // Measured after the pilot resumed with two living players aboard.
     let departure = [57.281, -87.291, 1.416];
     let (old, old_inspection, prior) = load(
         "SPARK_BLACK_ECHO_SPIRIT_PREDECESSOR",
         "88ff10400e68b6e6773bdcf20f90f7228c0392c2d591d0721190e79e07a0091d",
     );
     let field = prior.iter().find(|route| route.name == "spirit_field").unwrap();
     for (destination, impact_x) in [(0, 61.185), (1, 62.436)] {
         // The pilot rejected both movements from the same parked pose.
         let mut attempt = field.clone();
         attempt.commands.retain(|action| action.point1 == destination);
         let route = bsp_geometry_review(
             &old, &old_inspection, &attempt.points, None, Some(&attempt), Some(departure),
         ).unwrap().route.unwrap();
         let hit = route.legs[0].crossing.as_ref().expect("The previous leg passed through terrain");
         assert_eq!(hit.bsp, 0);
         assert!((hit.point[0] - impact_x).abs() < 0.02);
     }

     let (new, inspection, routes) = load(
         "SPARK_BLACK_ECHO_SPIRIT_REVISED",
         "8e8d33127c1ca3936e9f0c907f894884ccec3f8ba4d843ae3e55bb2d180e3121",
     );
     // The field return starts just above the authored pad for this geometry check.
     for (name, start, length) in [
         ("spirit_field", departure, 8),
         ("spirit_home", [94.0, -128.0, 2.7], 9),
     ] {
         let route = routes.iter().find(|route| route.name == name).unwrap();
         assert!(route.flags[5]);
         assert_eq!(route.bsp, 0);
         let review = bsp_geometry_review(&new, &inspection, &route.points, None, Some(route), Some(start))
             .unwrap().route.unwrap();
         assert_eq!(review.origin, Some(start));
         assert!(review.issue.is_none());
         assert_eq!(review.legs.len(), length);
         assert_eq!(review.legs[0].from, None);
         for leg in &review.legs {
             assert_eq!(leg.shared_bsps, [0], "{name}: {leg:?}");
             assert!(leg.crossing.is_none(), "{name}: {leg:?}");
         }
     }
     assert_eq!(hash_file(&old).unwrap(), old_inspection.sha256);
     assert_eq!(hash_file(&new).unwrap(), inspection.sha256);
 }

 fn tree()->Vec<u8>{let mut b=vec![0u8;256];for(at,n,p)in[(0,1u32,128u32),(12,1,144),(24,1,160)]{b[at..at+4].copy_from_slice(&n.to_le_bytes());b[at+4..at+8].copy_from_slice(&p.to_le_bytes());}b[132..136].copy_from_slice(&u32::MAX.to_le_bytes());b[136..140].copy_from_slice(&0x80000000u32.to_le_bytes());b[144..148].copy_from_slice(&1f32.to_le_bytes());b}
 #[test]fn follows_native_front_back_and_leaf_flags_without_changing_bytes(){
  let b=tree();let original=b.clone();let space=Space{begin:0,end:b.len(),address:0};let mut budget=64;
  assert_eq!(collision_leaf_at(&Reader(&b),&space,0,[2.,0.,0.],&mut budget).unwrap(),(true,false));assert_eq!(collision_leaf_at(&Reader(&b),&space,0,[-2.,0.,0.],&mut budget).unwrap(),(false,false));assert_eq!(collision_leaf_at(&Reader(&b),&space,0,[0.,0.,0.],&mut budget).unwrap(),(true,true));assert_eq!(b,original);
 }
 #[test]fn malformed_partitions_and_cycles_cannot_claim_native_membership(){
  for fault in 0..7{let mut b=tree();match fault{0=>b[128..132].copy_from_slice(&1u32.to_le_bytes()),1=>b[136..140].copy_from_slice(&0x80000001u32.to_le_bytes()),2=>b[136..140].copy_from_slice(&0u32.to_le_bytes()),3=>b[4..8].copy_from_slice(&4096u32.to_le_bytes()),4=>b[144..148].copy_from_slice(&f32::NAN.to_le_bytes()),5=>b[0..4].fill(0),_=>b[144..148].fill(0)}let space=Space{begin:0,end:b.len(),address:0};assert!(collision_leaf_at(&Reader(&b),&space,0,[2.,0.,0.],&mut 64).is_err(),"Fault{fault}");}
  let b=tree();assert!(collision_leaf_at(&Reader(&b),&Space{begin:0,end:b.len(),address:0},0,[2.,0.,0.],&mut 0).is_err());
 }
}
