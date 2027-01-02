//! Managed recursive native tag imports. Never merge into an original tag tree.
use crate::{
    build::{self, Runner, Toolchain},
    invalid, maps,
    project::{self, Project},
    quickforge, reject_links, safe_relative,
    tag_exchange::{self, ExtractedFile, TagExtractReceipt},
    Result, SparkError,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Binding {
    pub id: String,
    pub source_project_id: String,
    pub source_sha256: String,
    pub tag_id: u32,
    pub tag_class: String,
    pub tag_path: String,
    pub native_path: String,
    pub receipt_sha256: String,
    pub file_count: usize,
}
/// Per-placement CE multiplayer fields. Absence preserves the original project fingerprint.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PickupSettings {
    pub respawn_seconds: u16,
    pub levitate: bool,
    pub pickup_modes: Vec<String>,
}
impl Default for PickupSettings {
    fn default() -> Self {
        Self { respawn_seconds: 30, levitate: false, pickup_modes: vec!["allGames".into()] }
    }
}
impl PickupSettings {
    pub(crate) fn validate(&self) -> Result<()> {
        if !(1..=3600).contains(&self.respawn_seconds) {
            return invalid("Choose a pickup respawn time between 1 and 3600 seconds.");
        }
        if !crate::quickforge::valid_pickup_modes(&self.pickup_modes) {
            return invalid("Choose All games or up to four different game modes for this pickup.");
        }
        Ok(())
    }

    fn slots(&self) -> [&'static str; 4] {
        std::array::from_fn(|i| self.pickup_modes.get(i)
            .map_or("none", |mode| crate::quickforge::spawn_type(mode)))
    }

    fn matches_staged(&self, output: &str, object: &maps::SceneObject, collection: &str) -> bool {
        let values = output.lines().map(str::trim).collect::<Vec<_>>();
        let [position, facing, "0", seconds, levitate, a, b, c, d, item] = values.as_slice() else {
            return false;
        };
        let axes = position.split(',').collect::<Vec<_>>();
        // Invader -G prints angles in degrees and individual flag bits as 0/1.
        axes.len() == 3 && axes.into_iter().zip(object.position).all(|(axis, expected)|
            axis.parse::<f32>().is_ok_and(|actual| (actual - expected).abs() <= 0.000002))
            && facing.parse::<f32>().is_ok_and(|degrees| same_pickup_facing(object.rotation[0], degrees.to_radians()))
            && seconds.parse::<u16>() == Ok(self.respawn_seconds)
            && *levitate == if self.levitate { "1" } else { "0" }
            && [*a, *b, *c, *d] == self.slots()
            && item.replace('\\', "/").eq_ignore_ascii_case(&collection.replace('\\', "/"))
    }

    fn matches(&self, row: &maps::NativeNetgamePickup, object: &maps::SceneObject) -> bool {
        row.position.iter().zip(object.position).all(|(a,b)| (*a-b).abs() <= 0.0001)
            && same_pickup_facing(object.rotation[0], row.facing)
            && row.spawn_time == self.respawn_seconds as i16
            && row.flags & 1 == u32::from(self.levitate)
            && row.team_index == 0
            && row.spawn_types.map(|code| maps::NATIVE_SPAWN_TYPES.get(code as usize).copied().flatten())
                == self.slots().map(Some)
    }
}

/// Extraction reads the preserved native cache, not the editor's overlay.
/// Refuse draft tag changes instead of silently importing the previous bytes.
pub fn require_native_source(source: &Project) -> Result<()> {
    if !source.tag_edits.is_empty()
        || !source.tag_renames.is_empty()
        || !source.tag_duplicates.is_empty()
    {
        return invalid("This source has tag changes that are not in its native map yet. In Tag editor, open Native Output, save a validated map copy, and open that copy before dragging the edited asset. The original map and existing imports are unchanged.");
    }
    Ok(())
}
/// An already imported closure may be reused before another extraction, but
/// only after checking current source state and the immutable owned receipt.
pub fn reuse(
    target:&Project, source:&Project, inspection:&maps::MapInspection, binding:&Binding, root:&Path,
) -> Result<Binding> {
    reusable_import(target,source,inspection,binding,root)?.ok_or_else(||
        SparkError::Invalid("Imported files are missing. Choose Repair import in the Asset Library.".into()))
}

pub fn scenery_conversion(from:&str,to:&str)->bool {
    to=="scen" && matches!(from,"weap"|"eqip"|"bipd"|"vehi"|"mach"|"ctrl")
}

/// A missing file can be reconstructed. A changed or unexpected file cannot.
pub fn reusable_import(
    target: &Project,
    source: &Project,
    inspection: &maps::MapInspection,
    binding: &Binding,
    root: &Path,
) -> Result<Option<Binding>> {
    require_native_source(source)?;
    let tag = inspection.tags.iter().find(|tag| tag.id == binding.tag_id)
        .ok_or_else(|| SparkError::Invalid("Imported source tag is unavailable".into()))?;
    if binding.source_project_id != source.id
        || binding.source_sha256 != inspection.sha256
        || source.source.as_ref().map(|s| s.sha256.as_str()) != Some(inspection.sha256.as_str())
        || (binding.tag_class != tag.class && !scenery_conversion(&tag.class,&binding.tag_class)) || binding.tag_path != tag.path
    {
        return invalid("The existing asset import belongs to another source revision");
    }
    let (tags, saved) = read_manifest(root, target, binding)?;
    let existing = if tags.try_exists()? { tag_exchange::inventory(&tags)?.0 } else { vec![] };
    if existing == saved.files { return Ok(Some(binding.clone())); }
    missing_files(&saved.files, &existing)?;
    Ok(None)
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Receipt {
    schema_version: u32,
    target_project_id: String,
    source_project_id: String,
    source_sha256: String,
    source_tag_id: u32,
    source_tag_path: String,
    source_tag_class: String,
    native_path: String,
    extraction_job_id: String,
    files: Vec<ExtractedFile>,
    tools: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    compatibility: Option<String>,
}
fn folder(root: &Path, target: &str, id: &str) -> Result<PathBuf> {
    for id in [target, id] {
        uuid::Uuid::parse_str(id)
            .map_err(|_| SparkError::Invalid("Invalid native asset import identity".into()))?;
    }
    let folder = root.join("asset-imports").join(target).join(id);
    reject_links(&folder)?;
    Ok(folder)
}
fn native_path(id: &str, path: &str, class: &str) -> String {
    let original = bounded_native_path(id, path, class);
    // Tool treats trailing digits as material permutation numbers, even within a UUID.
    if class == "senv" && original.ends_with(|c: char| c.is_ascii_digit()) {
        let (parent, _) = original.rsplit_once('/').unwrap();
        return format!("{parent}/gs_{}z", &id.replace('-', "")[..27]);
    }
    original
}

fn bounded_native_path(id: &str, path: &str, class: &str) -> String {
    let original = legacy_native_path(id, path, class);
    // Tool matches JMS materials by leaf and silently truncates at 31 bytes.
    if class == "senv" {
        if let Some((parent, name)) = original.rsplit_once('/') {
            if name.len() > 31 {
                return format!("{parent}/gs_{}", &id.replace('-', "")[..28]);
            }
        }
    }
    original
}

fn legacy_native_path(id: &str, path: &str, class: &str) -> String {
    let original = path.replace('\\', "/").to_ascii_lowercase();
    let prefix = format!("gs_assets_{}", id.replace('-', ""));
    if class == "senv" {
        let (directory, name) = original.rsplit_once('/').unwrap_or(("", &original));
        format!(
            "{prefix}/{directory}/gs_{}_{}",
            &id.replace('-', "")[..12],
            name
        )
    } else {
        format!("{prefix}/{original}")
    }
}
pub fn validate(bindings: &[Binding]) -> Result<()> {
    if bindings.len() > 128 {
        return invalid("Native asset imports are limited to 128 distinct assets per project");
    }
    let mut seen = BTreeSet::new();
    for b in bindings {
        for id in [&b.id, &b.source_project_id] {
            uuid::Uuid::parse_str(id)
                .map_err(|_| SparkError::Invalid("Invalid native asset import UUID".into()))?;
        }
        if !seen.insert(&b.id) || b.file_count == 0 || b.file_count > 4096 {
            return invalid("Invalid or duplicate native asset import");
        }
        for hash in [&b.source_sha256, &b.receipt_sha256] {
            if hash.len() != 64 || !hash.bytes().all(|c| c.is_ascii_hexdigit()) {
                return invalid("Native asset import is missing its content hash");
            }
        }
        safe_relative(&b.tag_path)?;
        safe_relative(&b.native_path)?;
        tag_exchange::extension(&b.tag_class)?;
        let expected = native_path(&b.id, &b.tag_path, &b.tag_class);
        let stored = b.native_path.replace('\\', "/");
        if stored != expected && !(b.tag_class == "senv"
            && (stored == legacy_native_path(&b.id, &b.tag_path, &b.tag_class)
                || stored == bounded_native_path(&b.id, &b.tag_path, &b.tag_class))) {
            return invalid("Native asset import namespace differs from its identity");
        }
    }
    Ok(())
}
pub fn root_file(binding: &Binding) -> Result<String> {
    Ok(format!(
        "{}.{}",
        binding.native_path.replace('\\', "/"),
        tag_exchange::extension(&binding.tag_class)?
    ))
}
pub(crate) fn netgame_collection_name(project: &Project, object_id: &str, binding: &Binding) -> Result<String> {
    if binding.tag_class == "itmc" { return root_file(binding); }
    uuid::Uuid::parse_str(object_id).map_err(|_| SparkError::Invalid("Imported placement UUID is invalid".into()))?;
    let project = project.id.replace('-', "");
    let placement = object_id.replace('-', "");
    Ok(format!("spark_placements/{project}/{placement}.item_collection"))
}

pub(crate) fn netgame_collection_path(project: &Project, object_id: &str, binding: &Binding) -> Result<String> {
    let name = netgame_collection_name(project, object_id, binding)?;
    Ok(name.trim_end_matches(".item_collection").to_ascii_lowercase())
}

pub fn find<'a>(
    project: &'a Project,
    source: &crate::maps::SourceModelReference,
) -> Option<&'a Binding> {
    project.native_asset_imports.iter().find(|b| {
        b.source_project_id == source.project_id
            && b.source_sha256 == source.source_sha256
            && b.tag_id == source.tag_id
            && b.tag_class == source.class
            && b.tag_path == source.path
    })
}
/// One immutable source identity can be opened under several library IDs.
/// Choose its first retained closure consistently for source-driven references;
/// placements still retain their own exact binding IDs.
pub fn find_source<'a>(project: &'a Project, sha256: &str, class: &str, path: &str) -> Option<&'a Binding> {
    let key = |value: &str| value.replace('\\',"/").to_ascii_lowercase();
    project.native_asset_imports.iter().find(|binding|
        binding.source_sha256 == sha256 && binding.tag_class == class && key(&binding.tag_path) == key(path))
}
/// The same exact cue identity drives origin checks and working-source staging.
pub fn mission_sound_used(project:&Project,binding:&Binding)->bool {
    (project.quick_forge.as_ref().is_some_and(|doc|doc.game_mode=="campaign")||project.quick_forge.is_none()&&project.source.is_some())&&
        binding.tag_class=="snd!"&&project.studio.as_ref().is_some_and(|studio|studio.missions.iter().any(|beat|beat.sounds().any(|cue|
            cue.import_id==binding.id&&cue.sound_path==binding.native_path.replace('\\',"/"))))
}
/// Current placements select immutable imports; older unused receipts remain
/// available to Undo but must not block a replacement's newer source revision.
pub fn is_used(project: &Project, binding: &Binding) -> bool {
    let key = |path: &str| path.replace('\\',"/").to_ascii_lowercase();
    let firefight = project.quick_forge.as_ref().is_none_or(|doc|doc.game_mode!="campaign")
        && project.firefight.as_ref().is_some_and(|config| {
        if config.source_sha256.as_deref() != Some(binding.source_sha256.as_str()) {return false;}
        if find_source(project,&binding.source_sha256,&binding.tag_class,&binding.tag_path)
            .is_none_or(|selected|selected.id != binding.id) {return false;}
        let path = key(&binding.tag_path);
        match binding.tag_class.as_str() {
            "actv" => config.waves.iter().flat_map(|wave| &wave.groups).any(|group|
                config.enemies.iter().any(|enemy|enemy.id == group.enemy_id && key(&enemy.actor_variant_path) == path)),
            "weap" => config.native_player_profile.as_ref().is_some_and(|profile|
                key(&profile.primary_weapon) == path || profile.secondary_weapon.as_ref().is_some_and(|weapon|key(weapon) == path)),
            _ => false,
        }
    });
    let mission=mission_sound_used(project,binding);
    firefight || mission || project.scene.iter().any(|object| {
        object.source_model.as_ref().and_then(|source| find(project, source))
            .is_some_and(|value| value.id == binding.id)
    }) || project.quick_forge.as_ref().is_some_and(|document| {
        if binding.tag_class == "senv" {
            return document.materials.iter().any(|material| material.shader_path.as_deref()
                .is_some_and(|path| key(path) == key(&binding.native_path)));
        }
        if binding.tag_class=="actv" && document.game_mode=="campaign" &&
            document.campaign_encounters.iter().any(|entry|key(&entry.actor_path)==key(&binding.native_path)) {return true;}
        if binding.tag_class == "weap" && document.game_mode == "campaign" {
            let path = key(&binding.native_path);
            if document.campaign_encounters.iter().any(|entry| {
                entry.spawner.as_ref().and_then(|s| s.weapon.as_deref())
                    .is_some_and(|weapon| key(weapon) == path)
            }) {
                return true;
            }
        }
        if binding.tag_class == "weap" && crate::quickforge::campaign_profile(document).is_some_and(|profile| {
            let path=key(&binding.native_path);
            key(&profile.primary_weapon)==path || profile.secondary_weapon.as_ref().is_some_and(|weapon|key(weapon)==path)
        }) {return true;}
        document.placements.iter().any(|placement| {
            placement.source_project_id.as_ref() == Some(&binding.source_project_id)
                && placement.source_sha256.as_ref() == Some(&binding.source_sha256)
                && placement.tag_id == Some(binding.tag_id)
                && placement.tag_class == binding.tag_class
                && (key(&placement.tag_path)==key(&binding.tag_path) || key(&placement.tag_path)==key(&binding.native_path))
        })
    })
}
/// A known editable origin cannot silently supersede its extracted native bytes.
pub fn require_origin_revision(binding: &Binding, source: &Project) -> Result<()> {
    if source.id != binding.source_project_id
        || source.source.as_ref().map(|value| value.sha256.as_str()) != Some(binding.source_sha256.as_str())
    {
        return invalid("Imported asset origin no longer matches its pinned source revision");
    }
    require_native_source(source).map_err(|_| SparkError::Invalid(
        "Imported asset source has tag changes newer than its extracted revision. In Tag editor → Native Output, save a validated map copy and open it. Use Asset library → Replace selected for affected placements, or review the Firefight actor source and choose Include source actors & weapons again. Existing imports and previous-good builds are unchanged.".into()
    ))
}

pub fn allowed_addition(
    project: &Project,
    object: &crate::maps::SceneObject,
    inspection: &maps::MapInspection,
) -> bool {
    object.source_offset.is_none()
        && object.rotation_offset.is_none()
        && object.asset_id.is_none()
        && object.scale == [1.; 3]
        && object.visible
        && !inspection.objects.iter().any(|old| old.id == object.id)
        && object
            .source_model
            .as_ref()
            .and_then(|s| find(project, s))
            .is_some_and(|b| {
                matches!(
                    b.tag_class.as_str(),
                    "scen" | "vehi" | "bipd" | "weap" | "eqip" | "itmc" | "mach" | "ctrl"
                )
            })
}
pub fn rewrite_document(
    project: &Project,
    document: &mut quickforge::QuickForgeDocument,
) -> Result<()> {
    validate(&project.native_asset_imports)?;
    for placement in &mut document.placements {
        if let Some(binding) = project.native_asset_imports.iter().find(|b| {
            placement.source_project_id.as_ref() == Some(&b.source_project_id)
                && placement.source_sha256.as_ref() == Some(&b.source_sha256)
                && placement.tag_id == Some(b.tag_id)
                && placement.tag_class == b.tag_class
                && placement.tag_path.replace('\\',"/").eq_ignore_ascii_case(&b.tag_path.replace('\\',"/"))
        }) {
            placement.tag_path = binding.native_path.replace('/', "\\");
        }
    }
    Ok(())
}
fn copy_new(source: &Path, target: &Path, files: &[ExtractedFile]) -> Result<()> {
    for file in files {
        let relative = safe_relative(&file.path)?;
        let from = source.join(&relative);
        let to = target.join(&relative);
        reject_links(&from)?;
        reject_links(&to)?;
        if maps::hash_file(&from)? != file.sha256 || fs::metadata(&from)?.len() != file.bytes {
            return invalid("An extracted native tag changed; import refused");
        }
        fs::create_dir_all(to.parent().unwrap())?;
        crate::native_staging::copy_file(
            &from,
            &to,
            file.bytes,
            Some(&file.sha256),
            &AtomicBool::new(false),
        )?;
    }
    Ok(())
}
/// Copies extracted source before native refactoring. All tool recipes are local and fixed.
const ZOMBIE_PISTOL_CACHE: &str = "a203742eb8fcf20bd88ef3aa71c6e5410df809858da2a98a0ef760ed8af1c285";
const ZOMBIE_PISTOL_PATH: &str = "mgm/fonzie/sparky/tags/weapons/pistol";
const PISTOL_MELEE: &str = "weapons/pistol/melee.damage_effect";
const PISTOL_MELEE_BRIDGE: &str = "weapons/fuel rod gun/explosion.damage_effect";
const PISTOL_MELEE_SOUND: &str = "sound/dialog/flood/pain.sound";
const REVIEWED_CE: &str = "Reused approved CE corrections for ";

// Keep the creator's selected, reviewed CE target authoritative. Never search
// other kits or synthesize defaults when a copied dependency needs recovery.
fn reviewed_ce_tags(project: &Project) -> Option<&Path> {
    let id = project.active_build_target.as_ref()?;
    let target = project.build_targets.iter().find(|t| &t.id == id)?;
    if !target.ce_compatible_tagset || target.open_sauce || target.builder != "invader-ce"
        || !matches!(target.runtime_id, crate::runtime::RuntimeId::HaloCustomEdition | crate::runtime::RuntimeId::ChupathingyCe)
    {
        return None;
    }
    target.tags_directory.as_deref().filter(|dir| dir.is_absolute())
}

fn reuse_ce_dependencies(
    tags: &Path, reviewed: &Path, files: &[ExtractedFile], runner: &Runner<'_>,
) -> Result<Option<String>> {
    let mut corrected = Vec::new();
    for correction in crate::ce_source_recovery::corrections() {
        if !files.iter().any(|file| file.path == correction.tag && file.sha256 == correction.before_sha256) {
            continue;
        }
        if !crate::ce_source_recovery::reuse_reviewed_copy(tags, reviewed, &correction)? {
            return invalid(format!(
                "The selected CE tags do not have the reviewed correction for {}. In Build & playtest, review the stock CE corrections and select the corrected copy before importing again.",
                correction.tag
            ));
        }
        runner.emit("asset-compatibility", format!("{}: {}", correction.tag, correction.explanation), 73, "info");
        corrected.push(correction.tag);
    }
    Ok((!corrected.is_empty()).then(|| format!("{REVIEWED_CE}{}", corrected.join(", "))))
}

const PISTOL_SOUND_REPAIR: &str =
    "Connected the copied pistol melee effect directly to its original Flood pain sound.";

fn pistol_sound_field(runner: &Runner<'_>, edit: &Path, directory: &Path, tag: &str) -> Result<String> {
    let tags = fs::canonicalize(directory.join("tags"))?;
    Ok(runner.run(edit, &["-t".into(), tags.to_string_lossy().into_owned(), "-G".into(), "sound".into(), tag.into()],
        directory, "asset-compatibility", 73)?.trim().replace('\\', "/"))
}

fn repair_legacy_pistol_sound(runner: &Runner<'_>, edit: &Path, directory: &Path) -> Result<()> {
    // The original CE recovery uses this same typed sound, but also caps flash
    // and vibration for Invader's CE compiler. This copy keeps the MCC values.
    let effect = directory.join("tags").join(PISTOL_MELEE);
    if maps::hash_file(&effect)? != "bdb1283b28fd9d0c1071e4682c3c5e6665bcbd84d8440d60eb4fcc4246b12e6b"
        || pistol_sound_field(runner, edit, directory, PISTOL_MELEE)? != PISTOL_MELEE_BRIDGE
        || pistol_sound_field(runner, edit, directory, PISTOL_MELEE_BRIDGE)? != PISTOL_MELEE_SOUND
    {
        return invalid("The original pistol's reviewed melee and sound references differ.");
    }
    let list = || runner.run(edit, &["-t".into(), "tags".into(), "-L".into(), PISTOL_MELEE.into()],
        directory, "asset-compatibility", 73);
    let unchanged = |text: String| text.lines().filter(|line| !line.trim_start().starts_with("sound "))
        .map(str::to_owned).collect::<Vec<_>>();
    let before = unchanged(list()?);
    runner.run(edit, &["-t".into(), "tags".into(), "-S".into(), "sound".into(), PISTOL_MELEE_SOUND.into(), PISTOL_MELEE.into()],
        directory, "asset-compatibility", 73)?;
    if pistol_sound_field(runner, edit, directory, PISTOL_MELEE)? != PISTOL_MELEE_SOUND ||
        unchanged(list()?) != before
    {
        return invalid("The copied pistol's melee sound change failed native field readback.");
    }
    Ok(())
}

pub fn prepare(
    target: &Project,
    source: &Project,
    inspection: &maps::MapInspection,
    extracted: &TagExtractReceipt,
    tools: &Toolchain,
    root: &Path,
    id: &str,
    tag_id: u32,
    cancel: &std::sync::atomic::AtomicBool,
    on_event: impl Fn(build::JobEvent) + Send + Sync,
) -> Result<Binding> {
    prepare_with_legacy_pistol_sound(target, source, inspection, extracted, tools, root, id, tag_id,
        cancel, false, on_event)
}

pub fn prepare_with_legacy_pistol_sound(
    target: &Project,
    source: &Project,
    inspection: &maps::MapInspection,
    extracted: &TagExtractReceipt,
    tools: &Toolchain,
    root: &Path,
    id: &str,
    tag_id: u32,
    cancel: &std::sync::atomic::AtomicBool,
    repair_pistol_sound: bool,
    on_event: impl Fn(build::JobEvent) + Send + Sync,
) -> Result<Binding> {
    require_native_source(source)?;
    let runner = Runner {
        id,
        project: &target.id,
        cancel,
        event: &on_event,
    };
    target.validate()?;
    let tag = inspection
        .tags
        .iter()
        .find(|t| t.id == tag_id)
        .ok_or_else(|| SparkError::Invalid("Import source tag is missing".into()))?;
    let checked = tag_exchange::load_receipt(root, &extracted.job_id)?;
    let class=tag_exchange::reference_class(&checked.requested_tag)
        .ok_or_else(||SparkError::Invalid("Unknown extracted root class".into()))?;
    let expected=format!("{}.{}",tag.path.replace('/',"\\"),tag_exchange::extension(class)?);
    if !checked.requested_tag.eq_ignore_ascii_case(&expected)
        || (class!=tag.class && !scenery_conversion(&tag.class,class))
        || checked.source_project_id!=source.id || checked.source_sha256!=inspection.sha256
        || checked.requested_tag!=extracted.requested_tag {
        return invalid("The extracted root does not match this map object");
    }
    let reviewed_pistol = inspection.sha256 == ZOMBIE_PISTOL_CACHE && tag.class == "weap"
        && tag.path.replace('\\', "/").eq_ignore_ascii_case(ZOMBIE_PISTOL_PATH);
    if repair_pistol_sound && !reviewed_pistol {
        return invalid("This melee sound repair applies only to the reviewed original Zombie Apocalypse pistol.");
    }
    if reviewed_pistol && !repair_pistol_sound {
        return invalid("The original Zombie Apocalypse pistol needs a melee sound repair. Choose Import with repaired melee sound to use a compatible copy.");
    }
    if !matches!(
        tag.class.as_str(),
        "scen" | "vehi" | "bipd" | "weap" | "eqip" | "itmc" | "mach" | "ctrl" | "snd!" | "lsnd" | "senv" | "actv"
    ) {
        return invalid("This native asset class has no verified automatic import workflow yet");
    }
    if extracted.source_project_id != source.id || extracted.source_sha256 != inspection.sha256 {
        return invalid("Extraction does not belong to the selected source asset");
    }
    if checked.files != extracted.files
        || tag_exchange::inventory(&checked.tag_root)?.0 != checked.files
    {
        return invalid("Recursive extraction inventory changed before native import");
    }
    let directory = folder(root, &target.id, id)?;
    if directory.exists() {
        return invalid("Native import folder already exists");
    }
    crate::native_staging::destination(&checked.tag_root, &directory)?;
    let lease = crate::storage::Store::for_output(&directory)?.reserve(
        &directory,
        Some(&checked.tag_root),
        crate::storage::estimate_copy(checked.files.len(), checked.total_bytes)
            .saturating_mul(2)
            .saturating_add(16 * 1024 * 1024),
        crate::storage::Category::Staging,
        "Namespaced native asset source and reference readback",
    )?;
    fs::create_dir_all(&directory)?;
    lease.mark_owned()?;
    let reviewed = if inspection.header.version == 609 && !inspection.header.extended {
        reviewed_ce_tags(target)
    } else { None };
    let (native_path, files, identities, compatibility) = refactor_files(
        &directory, &checked, id, &tag.path, class, tools, &runner, repair_pistol_sound, reviewed, class!=tag.class,
    )?;
    let receipt = Receipt {
        schema_version: 1,
        target_project_id: target.id.clone(),
        source_project_id: source.id.clone(),
        source_sha256: inspection.sha256.clone(),
        source_tag_id: tag_id,
        source_tag_path: tag.path.clone(),
        source_tag_class: class.into(),
        native_path: native_path.clone(),
        extraction_job_id: checked.job_id,
        files,
        tools: identities,
        compatibility,
    };
    let bytes = serde_json::to_vec_pretty(&receipt)?;
    project::atomic_write(&directory.join("import.json"), &bytes, false)?;
    let binding = Binding {
        id: id.into(),
        source_project_id: source.id.clone(),
        source_sha256: inspection.sha256.clone(),
        tag_id,
        tag_class: class.into(),
        tag_path: tag.path.clone(),
        native_path,
        receipt_sha256: crate::hex_bytes(Sha256::digest(&bytes)),
        file_count: receipt.files.len(),
    };
    validate(std::slice::from_ref(&binding))?;
    lease.finish(true, Some(binding.receipt_sha256.clone()))?;
    Ok(binding)
}
fn refactor_files(directory: &Path, checked: &TagExtractReceipt, id: &str, tag_path: &str, class: &str,
    tools: &Toolchain, runner: &Runner<'_>, repair_pistol_sound: bool, reviewed: Option<&Path>, converted: bool,
) -> Result<(String, Vec<ExtractedFile>, BTreeMap<String, String>, Option<String>)> {
    let tags = directory.join("tags");
    fs::create_dir(&tags)?;
    let prefix = format!("gs_assets_{}", id.replace('-', ""));
    let refactor = build::tool_path(tools, "invader-refactor").ok_or_else(|| {
        SparkError::Invalid(
            "Install Invader with invader-refactor for recursive native asset imports".into(),
        )
    })?;
    let dependency = build::tool_path(tools, "invader-dependency").ok_or_else(|| {
        SparkError::Invalid(
            "invader-dependency is required to verify recursive native asset imports".into(),
        )
    })?;
    let edit = build::tool_path(tools, "invader-edit").ok_or_else(|| {
        SparkError::Invalid("invader-edit is required to read back the imported tag".into())
    })?;
    let mut identities = BTreeMap::new();
    for (name, path) in [
        ("refactor", &refactor),
        ("dependencies", &dependency),
        ("reader", &edit),
    ] {
        reject_links(path)?;
        identities.insert(name.into(), maps::hash_file(path)?);
    }
    // Export keeps both classes. Only the converted root owns the placement.
    // Older imports must reproduce their full inventory during repair.
    let selected;
    let inputs=if converted {
        let query=&checked.requested_tag;
        let expected=format!("{}.{}",tag_path.replace('/',"\\"),tag_exchange::extension(class)?);
        if !query.eq_ignore_ascii_case(&expected){return invalid("Converted import root changed");}
        let listing=runner.run(&dependency,&["-t".into(),checked.tag_root.to_string_lossy().into_owned(),
            "-r".into(),query.clone()],directory,"asset-dependencies",71)?;
        let wanted=tag_exchange::checked_asset_closure(query,&listing,&checked.files,tag_exchange::MAX_FILES)?;
        selected=checked.files.iter().filter(|file|wanted.contains(&file.path)).cloned().collect::<Vec<_>>();
        identities.insert("converted-dependencies".into(),maps::hash_file(&dependency)?);
        &selected
    }else{&checked.files};
    if inputs.iter().any(|file| file.path.len() + 43 > 254) {
        return invalid("This dependency path is too long for a namespaced native Halo tag; shorten the editable source path before importing");
    }
    copy_new(&checked.tag_root, &tags, inputs)?;
    let compatibility = if repair_pistol_sound {
        repair_legacy_pistol_sound(runner, &edit, directory)?;
        Some(PISTOL_SOUND_REPAIR.into())
    } else if let Some(reviewed) = reviewed {
        reuse_ce_dependencies(&tags, reviewed, inputs, runner)?
    } else { None };
    let original_native = format!("{prefix}/{}", tag_path.replace('\\', "/").to_ascii_lowercase());
    let native_path = native_path(id, tag_path, class);
    let ext = tag_exchange::extension(class)?;
    let original_tag_file = format!("{original_native}.{ext}");
    let renamed_tag_file = format!("{native_path}.{ext}");
    let destinations = inputs.iter().map(|file| {
        let prefixed = format!("{prefix}/{}", file.path);
        if prefixed == original_tag_file { renamed_tag_file.clone() } else { prefixed }
    }).collect::<Vec<_>>();
    let long_destinations = cfg!(windows) && destinations.iter().any(|file| {
        tags.join(file).to_string_lossy().encode_utf16().count() >= 248
    });
    if long_destinations {
        // Let Invader rewrite references while the names are short. Rust moves
        // the reviewed files only after the parser has finished with them.
        let base = vec!["-M".into(), "no-move".into(), "-U".into(), "-t".into(), tags.to_string_lossy().into_owned()];
        let mut args = base.clone();
        let mut chars = 0;
        for (file, destination) in inputs.iter().zip(&destinations) {
            let size = file.path.len() + destination.len() + 12;
            if chars + size > 12_000 {
                runner.run(&refactor, &args, directory, "asset-references", 74)?;
                args = base.clone();
                chars = 0;
            }
            args.extend(["-T".into(), file.path.clone(), destination.clone()]);
            chars += size;
        }
        if chars != 0 { runner.run(&refactor, &args, directory, "asset-references", 74)?; }
        for (file, destination) in inputs.iter().zip(&destinations) {
            let original = tags.join(safe_relative(&file.path)?);
            let destination = tags.join(safe_relative(destination)?);
            reject_links(&original)?;
            reject_links(&destination)?;
            if destination.exists() { return invalid("Native asset staging destination already exists"); }
            fs::create_dir_all(destination.parent().unwrap())?;
            fs::rename(original, destination)?;
        }
    } else {
        // Top-level directory moves rewrite all dependent references with Invader's parser.
        // One bounded argument per source directory avoids Windows command-line length limits.
        let roots = inputs
            .iter()
            .map(|file| file.path.split('/').next().unwrap().to_string())
            .collect::<BTreeSet<_>>();
        if roots.len() > 128 {
            return invalid("Recursive import has too many independent source roots");
        }
        for file in inputs {
            let destination = tags.join(safe_relative(&format!("{prefix}/{}", file.path))?);
            reject_links(&destination)?;
            fs::create_dir_all(destination.parent().unwrap())?;
        }
        for top in roots {
            let destination = format!("{prefix}/{top}");
            let args = if tags.join(&top).is_dir() {
                vec![
                    "-M".into(),
                    "move".into(),
                    "-t".into(),
                    tags.to_string_lossy().into_owned(),
                    "-r".into(),
                    top,
                    destination,
                ]
            } else {
                vec![
                    "-M".into(),
                    "move".into(),
                    "-t".into(),
                    tags.to_string_lossy().into_owned(),
                    "-T".into(),
                    top,
                    destination,
                ]
            };
            let output = runner.run(&refactor, &args, directory, "asset-references", 74)?;
            if output
                .lines()
                .any(|line| line.trim().to_ascii_lowercase().starts_with("error:"))
            {
                return invalid("Native refactoring reported a per-tag error despite its exit status; no placement was committed");
            }
        }
        if native_path != original_native {
            let ext = tag_exchange::extension(class)?;
            let output = runner.run(
                &refactor,
                &[
                    "-M".into(),
                    "move".into(),
                    "-t".into(),
                    tags.to_string_lossy().into_owned(),
                    "-T".into(),
                    format!("{original_native}.{ext}"),
                    format!("{native_path}.{ext}"),
                ],
                directory,
                "asset-references",
                78,
            )?;
            if output
                .lines()
                .any(|line| line.trim().to_ascii_lowercase().starts_with("error:"))
            {
                return invalid("Native shader rename reported a per-tag error");
            }
        }
    }
    if repair_pistol_sound &&
        pistol_sound_field(runner, &edit, directory, &format!("{prefix}/{PISTOL_MELEE}"))?
            != format!("{prefix}/{PISTOL_MELEE_SOUND}")
    {
        return invalid("The repaired melee sound was lost during native import.");
    }
    let relative = format!("{native_path}.{}", tag_exchange::extension(class)?);
    let fields = runner.run(
        &edit,
        &[
            "-t".into(),
            fs::canonicalize(&tags)?.to_string_lossy().into_owned(),
            "-L".into(),
            relative.clone(),
        ],
        directory,
        "asset-native-readback",
        80,
    )?;
    if fields.trim().is_empty() {
        return invalid("The native reader returned no tag fields");
    }
    let listed = runner.run(
        &dependency,
        &[
            "-t".into(),
            fs::canonicalize(&tags)?.to_string_lossy().into_owned(),
            "-r".into(),
            relative,
        ],
        directory,
        "asset-dependencies",
        83,
    )?;
    let closure = crate::native_operations::dependency_lines(&listed)?;
    if closure.iter().any(|row| row.reported_broken || !destinations.contains(&row.path)) {
        return invalid("Native import still has unresolved or unreviewed dependencies");
    }
    let (files, _) = tag_exchange::inventory(&tags)?;
    if files.len() != inputs.len()
        || files
            .iter()
            .any(|file| !file.path.starts_with(&format!("{prefix}/")))
    {
        return invalid(
            "Native refactoring changed the closure inventory or escaped its namespace",
        );
    }
    if tag_exchange::inventory(&checked.tag_root)?.0 != checked.files {
        return invalid("Original extracted tags changed during native refactoring");
    }
    if maps::hash_file(&dependency)?!=identities["dependencies"] || maps::hash_file(&refactor)?!=identities["refactor"]
        || maps::hash_file(&edit)?!=identities["reader"] { return invalid("Invader changed during native import"); }
    Ok((native_path, files, identities, compatibility))
}
/// A repeat drop may recover the original import from a new verified extraction.
/// Keep the old namespace and receipt, including any reviewed compatibility repair.
pub fn restore_from_extraction(
    root: &Path, project: &Project, binding: &Binding, tools: &Toolchain,
    job_id: &str, cancel: &AtomicBool, extracted: &TagExtractReceipt,
    on_event: impl Fn(build::JobEvent) + Send + Sync,
) -> Result<Binding> {
    let runner = Runner { id:job_id, project:&project.id, cancel, event:&on_event };
    let checked = tag_exchange::load_receipt(root, &extracted.job_id)?;
    restore_import(root, project, binding, tools, &runner, Some(&checked))?;
    Ok(binding.clone())
}

fn restore_import(root:&Path, project:&Project, binding:&Binding, tools:&Toolchain,
    runner:&Runner<'_>, replacement:Option<&TagExtractReceipt>) -> Result<usize> {
    let (tags, saved) = read_manifest(root, project, binding)?;
    let existing = if tags.try_exists()? { tag_exchange::inventory(&tags)?.0 } else { vec![] };
    if existing == saved.files { return Ok(0); }
    let missing = missing_files(&saved.files, &existing)?;
    let original;
    let checked = if let Some(receipt) = replacement { receipt } else {
        original = tag_exchange::load_receipt(root, &saved.extraction_job_id)
            .map_err(|error| SparkError::Invalid(format!("Cannot restore {}. In the Asset Library, choose Repair import with the original map available. {error}", binding.tag_path)))?;
        &original
    };
    if checked.source_project_id != binding.source_project_id || checked.source_sha256 != binding.source_sha256
        || checked.inventory(&checked.tag_root)? != (checked.files.clone(), checked.total_bytes)
    {
        return invalid("The original extraction changed. Choose Repair import in the Asset Library with the original map available.");
    }
    // Keep Invader's scratch paths short even under a deeply nested Windows library.
    let scratch = root.join(format!("restore-{}", uuid::Uuid::new_v4().simple()));
    let lease = crate::storage::Store::for_output(&scratch)?.reserve(
        &scratch, Some(&checked.tag_root),
        crate::storage::estimate_copy(checked.files.len(), checked.total_bytes).saturating_mul(3).saturating_add(16 * 1024 * 1024),
        crate::storage::Category::Staging, "Restore missing imported tags from verified extraction",
    )?;
    fs::create_dir(&scratch)?;
    lease.mark_owned()?;
    runner.emit("asset-recovery", format!("Restoring {} missing files for {}", missing.len(), binding.tag_path), 4, "info");
    let result = (|| -> Result<()> {
        // Older imports retain their original bytes even if the target now has corrected tags.
        let reviewed = if saved.compatibility.as_deref().is_some_and(|s| s.starts_with(REVIEWED_CE)) {
            Some(reviewed_ce_tags(project).ok_or_else(|| SparkError::Invalid(
                "Select the corrected Custom Edition build target used for this import, then retry Repair import.".into()
            ))?)
        } else { None };
        let (path, files, _, compatibility) = refactor_files(&scratch, checked, &binding.id, &binding.tag_path, &binding.tag_class,
            tools, runner, saved.compatibility.as_deref() == Some(PISTOL_SOUND_REPAIR), reviewed, saved.tools.contains_key("converted-dependencies"))
            .map_err(|err| SparkError::Invalid(format!("Could not reconstruct {} with Invader: {err}", binding.tag_path)))?;
        if path != binding.native_path || files != saved.files || compatibility != saved.compatibility {
            return invalid("The recovered tags differ from the original import. Restore the matching extraction and Invader version.");
        }
        let prefix = format!("gs_assets_{}/", binding.id.replace('-', ""));
        for file in &missing {
            if runner.cancel.load(std::sync::atomic::Ordering::Relaxed) { return invalid("Import recovery cancelled"); }
            if !file.path.starts_with(&prefix) { return invalid("Recovered tag is outside this import"); }
            restore_missing_file(&scratch.join("tags"), &tags, file)
                .map_err(|err| SparkError::Invalid(format!("Could not restore {}: {err}", file.path)))?;
        }
        receipt(root, project, binding)?;
        Ok(())
    })();
    let cleanup = lease.finish_disposable();
    result?;
    cleanup.map_err(|err| SparkError::Invalid(format!("Could not retire temporary recovery files: {err}")))?;
    Ok(missing.len())
}

/// Read-only inspection and retained build checks never write.
pub(crate) fn build_inventory(root: &Path, project: &Project, tools: &Toolchain, runner: &Runner<'_>) -> Result<crate::native_staging::Inventory> {
    let original = match staging_inventory(root, project) {
        Ok(inventory) => return Ok(inventory),
        Err(error) => error,
    };
    let mut restored = 0;
    for binding in &project.native_asset_imports {
        restored += restore_import(root, project, binding, tools, runner, None)?;
    }
    if restored == 0 { return Err(original); }
    runner.emit("asset-recovery", format!("Restored and verified {restored} missing import files."), 5, "success");
    staging_inventory(root, project)
}

fn missing_files<'a>(expected: &'a [ExtractedFile], present: &[ExtractedFile]) -> Result<Vec<&'a ExtractedFile>> {
    let expected_by_path: BTreeMap<_, _> = expected.iter().map(|file| (&file.path, file)).collect();
    for file in present {
        if expected_by_path.get(&file.path).copied() != Some(file) {
            return invalid(format!("Imported file {} was added or modified. Preserve your changes separately and restore the original import before building.", file.path));
        }
    }
    let paths: BTreeSet<_> = present.iter().map(|file| &file.path).collect();
    Ok(expected.iter().filter(|file| !paths.contains(&file.path)).collect())
}

fn restore_missing_file(source: &Path, target: &Path, file: &ExtractedFile) -> Result<()> {
    let path = safe_relative(&file.path)?;
    let from = source.join(&path);
    let to = target.join(path);
    reject_links(&from)?;
    reject_links(&to)?;
    let parent = to.parent().unwrap();
    fs::create_dir_all(parent)?;
    // Windows tempfile publication calls MoveFileExW directly. Canonicalize
    // the existing parent so long dependency paths retain the verbatim prefix.
    let parent = fs::canonicalize(parent)?;
    let to = parent.join(to.file_name().unwrap());
    let mut copy = tempfile::NamedTempFile::new_in(&parent)?;
    if std::io::copy(&mut fs::File::open(from)?, &mut copy)? != file.bytes || maps::hash_file(copy.path())? != file.sha256 {
        return invalid("The recovered tag changed before restoration");
    }
    copy.persist_noclobber(to).map_err(|error| error.error)?;
    Ok(())
}

fn read_manifest(root: &Path, project: &Project, binding: &Binding) -> Result<(PathBuf, Receipt)> {
    validate(std::slice::from_ref(binding))?;
    let directory = folder(root, &project.id, &binding.id)?;
    let path = directory.join("import.json");
    reject_links(&path)?;
    if fs::metadata(&path)?.len() > 2 * 1024 * 1024
        || maps::hash_file(&path)? != binding.receipt_sha256
    {
        return invalid("Native import receipt changed; no map build is allowed");
    }
    let receipt: Receipt = serde_json::from_slice(&fs::read(&path)?)?;
    if receipt.schema_version != 1
        || receipt.target_project_id != project.id
        || receipt.source_project_id != binding.source_project_id
        || receipt.source_sha256 != binding.source_sha256
        || receipt.source_tag_id != binding.tag_id
        || receipt.source_tag_path != binding.tag_path
        || receipt.source_tag_class != binding.tag_class
        || receipt.native_path != binding.native_path
        || receipt.files.len() != binding.file_count
    {
        return invalid("Native asset import receipt identity mismatch");
    }
    let tags = directory.join("tags");
    reject_links(&tags)?;
    Ok((tags, receipt))
}
fn receipt(root: &Path, project: &Project, binding: &Binding) -> Result<(PathBuf, Receipt)> {
    let (tags, receipt) = read_manifest(root, project, binding)?;
    if tag_exchange::inventory(&tags)?.0 != receipt.files {
        return invalid("Imported native tags changed or are incomplete; rebuild the asset import before compiling");
    }
    Ok((tags, receipt))
}
/// Native encounter review can consume the same immutable actor closure without
/// adding a placed editor object or changing the original map. Ownership, receipt
/// identity and every payload byte are checked by the existing import reader.
pub fn checked_actor_source(root:&Path,project:&Project,binding:&Binding)->Result<PathBuf> {
    if binding.tag_class!="actv" {return invalid("Choose an imported actor variant for native encounter source");}
    receipt(root,project,binding).map(|(tags,_)|tags)
}
pub fn available_files(root: &Path, project: &Project) -> Result<BTreeSet<String>> {
    Ok(source_hashes(root, project)?.into_keys().collect())
}
/// Revalidate project-owned import receipts and every immutable native input.
/// The returned hashes authorize reuse, never a timestamp or source filename.
fn validated_inputs(root: &Path, project: &Project) -> Result<BTreeMap<String, ExtractedFile>> {
    let mut files = BTreeMap::new();
    for binding in &project.native_asset_imports {
        let (_, receipt) = receipt(root, project, binding)?;
        let prefix = format!("gs_assets_{}/", binding.id.replace('-', ""));
        for file in receipt.files {
            if !file.path.starts_with(&prefix) || files.insert(file.path.clone(), file).is_some() {
                return invalid(
                    "Native import source escaped its identity or repeats an owned path",
                );
            }
        }
    }
    Ok(files)
}
pub fn source_hashes(root: &Path, project: &Project) -> Result<BTreeMap<String, String>> {
    Ok(validated_inputs(root, project)?.into_iter().map(|(path, file)| (path, file.sha256)).collect())
}
/// The exact receipt- and payload-verified imports that `stage` will copy.
/// Admission can count these bytes without copying tags or repeating private paths.
pub fn staging_inventory(root: &Path, project: &Project) -> Result<crate::native_staging::Inventory> {
    let mut bytes = 0u64;
    let mut files = vec![];
    for (path, file) in validated_inputs(root, project)? {
        bytes = bytes.checked_add(file.bytes).ok_or_else(|| SparkError::Invalid("Native import staging size overflow".into()))?;
        files.push(crate::native_staging::File { path, bytes: file.bytes });
    }
    Ok(crate::native_staging::Inventory { files, bytes })
}
pub fn stage(root:&Path,project:&Project,destination:&Path)->Result<BTreeMap<String,String>> {stage_impl(root,project,destination,false)}
/// New reviewed imports may reuse byte-identical staged inputs. Never overwrite
/// an edited or unrelated tag, including inside the import's owned namespace.
pub(crate) fn stage_working(root:&Path,project:&Project,destination:&Path)->Result<BTreeMap<String,String>> {stage_impl(root,project,destination,true)}
fn stage_impl(root:&Path,project:&Project,destination:&Path,reuse_exact:bool)->Result<BTreeMap<String,String>> {
    let mut hashes = BTreeMap::new();
    for binding in &project.native_asset_imports {
        let (tags, receipt) = receipt(root, project, binding)?;
        let prefix = format!("gs_assets_{}", binding.id.replace('-', ""));
        if receipt
            .files
            .iter()
            .any(|file| !file.path.starts_with(&format!("{prefix}/")))
        {
            return invalid("Native import files escaped their owned namespace");
        }
        if reuse_exact {
            for file in &receipt.files {let to=destination.join(safe_relative(&file.path)?);reject_links(&to)?;if to.try_exists()?&&(fs::metadata(&to)?.len()!=file.bytes||maps::hash_file(&to)?!=file.sha256){return invalid("A staged native import differs from its reviewed bytes; edited tags were preserved");}}
            // The storage store requires a NEW owned output. Existing identical
            // files need no reservation; each missing file gets its own lease.
            for file in &receipt.files {let relative=safe_relative(&file.path)?;let to=destination.join(&relative);if to.try_exists()?{continue;}let from=tags.join(relative);
                let lease=crate::storage::Store::for_output(&to)?.reserve(&to,Some(&from),crate::storage::estimate_copy(1,file.bytes),crate::storage::Category::Staging,"Reviewed missing native mission sound input")?;
                copy_new(&tags,destination,std::slice::from_ref(file))?;lease.finish(false,Some(file.sha256.clone()))?;
            }
        }else{
            let path=destination.join(&prefix);let bytes=receipt.files.iter().map(|file|file.bytes).sum();
            let lease=crate::storage::Store::for_output(&path)?.reserve(&path,Some(&tags),crate::storage::estimate_copy(receipt.files.len(),bytes),crate::storage::Category::Staging,"Native asset compiler inputs")?;
            copy_new(&tags,destination,&receipt.files)?;if tag_exchange::inventory(&tags)?.0!=receipt.files{return invalid("Native asset import changed during build staging");}lease.finish(false,Some(binding.receipt_sha256.clone()))?;
        }
        for file in &receipt.files {
            hashes.insert(file.path.clone(), file.sha256.clone());
        }
        if reuse_exact&&tag_exchange::inventory(&tags)?.0 != receipt.files {
            return invalid("Native asset import changed during build staging");
        }
    }
    Ok(hashes)
}
fn same_pickup_facing(expected: f32, actual: f32) -> bool {
    let delta = actual - expected;
    let wrapped = (delta + std::f32::consts::PI).rem_euclid(std::f32::consts::TAU) - std::f32::consts::PI;
    wrapped.abs() <= 0.000002
}

/// Read the compiled spawn slots and follow each generated item collection to
/// the exact donor tag. A matching weapon elsewhere in the cache is insufficient.
pub(crate) fn verify_compiled_pickups(project: &Project, path: &Path, compiled: &maps::MapInspection) -> Result<()> {
    if compiled.header.scenario_type != 1 { return Ok(()); }
    let mut requested = Vec::new();
    let mut generated = BTreeSet::new();
    for object in &project.scene {
        let Some(source) = &object.source_model else { continue };
        if !matches!(source.class.as_str(), "weap" | "eqip" | "itmc") { continue; }
        let Some(binding) = find(project, source) else { continue };
        let name = netgame_collection_path(project, &object.id, binding)?;
        if binding.tag_class != "itmc" { generated.insert(name.clone()); }
        requested.push((object, binding, name, source.pickup.as_ref()));
    }
    if requested.is_empty() { return Ok(()); }
    let mut rows = maps::scenario_netgame_pickups(path, compiled)?;
    let definitions = if generated.is_empty() { BTreeMap::new() }
        else { maps::native_item_collections(path, compiled, &generated)? };
    let defaults = PickupSettings::default();
    for (object, binding, name, settings) in requested {
        let settings = settings.unwrap_or(&defaults);
        let index = rows.iter().position(|row| row.collection == name && settings.matches(row, object))
            .ok_or_else(|| SparkError::Invalid(format!("Compiled pickup '{}' changed its position, facing, respawn time, levitation or game modes.", object.name)))?;
        rows.swap_remove(index);
        if binding.tag_class != "itmc" {
            let expected = root_file(binding)?.to_ascii_lowercase();
            if !definitions.get(&name).is_some_and(|c| c.spawn_seconds == settings.respawn_seconds as i16
                && c.permutations == [(1f32.to_bits(), expected)]) {
                return invalid(format!("Compiled pickup '{}' no longer spawns the selected item with the requested delay.", object.name));
            }
        }
    }
    Ok(())
}

pub fn verify_compiled(project: &Project, compiled: &maps::MapInspection) -> Result<()> {
    if compiled.header.scenario_type == 1 {
        let mut pickups = BTreeMap::<String, Vec<&maps::SceneObject>>::new();
        for object in &project.scene {
            let Some(binding) = object.source_model.as_ref().and_then(|source| find(project, source)) else { continue };
            if matches!(binding.tag_class.as_str(), "weap" | "eqip" | "itmc") {
                pickups.entry(netgame_collection_path(project, &object.id, binding)?).or_default().push(object);
            }
        }
        for (collection, authored) in pickups {
            let native = compiled.tags.iter().find(|tag| {
                tag.class == "itmc" && !tag.external && tag.path.replace('\\', "/").eq_ignore_ascii_case(&collection)
            }).ok_or_else(|| SparkError::Invalid(format!("Compiled map omitted imported item collection {collection}")))?;
            let mut placed: Vec<_> = compiled.objects.iter().filter(|object| {
                object.kind == "Netgame item" && object.tag_id == Some(native.id)
            }).collect();
            if placed.len() != authored.len() {
                return invalid(format!("Compiled scenario lost an imported pickup from {collection}"));
            }
            for object in authored {
                let Some(index) = placed.iter().position(|output| {
                    output.position.iter().zip(object.position).all(|(a,b)| (*a-b).abs() <= 0.0001)
                        && same_pickup_facing(object.rotation[0], output.rotation[0])
                }) else {
                    return invalid(format!("Compiled pickup pose differs from its authored placement for {}", object.name));
                };
                placed.remove(index);
            }
        }
    }
    for binding in &project.native_asset_imports {
        let used = is_used(project, binding);
        if !used {
            continue;
        }
        let pickup = compiled.header.scenario_type == 1 && matches!(binding.tag_class.as_str(), "weap" | "eqip");
        if !pickup && matches!(binding.tag_class.as_str(), "mach" | "ctrl" | "scen" | "vehi" | "bipd" | "weap" | "eqip") {
            let requested:Vec<_>=project.scene.iter().filter(|object|object.source_model.as_ref().and_then(|source|find(project,source)).is_some_and(|value|value.id==binding.id)).collect();
            if !requested.is_empty() {
                let kind = match binding.tag_class.as_str() {
                    "mach" => "Machine", "ctrl" => "Control", "vehi" => "Vehicle",
                    "bipd" => "Biped", "weap" => "Weapon", "eqip" => "Equipment", _ => "Scenery",
                };
                let native=compiled.tags.iter().find(|tag|!tag.external&&tag.class==binding.tag_class&&tag.path.replace('\\',"/").eq_ignore_ascii_case(&binding.native_path));
                let placed:Vec<_>=compiled.objects.iter().filter(|object|object.kind==kind&&object.tag_id==native.map(|tag|tag.id)).collect();
                if native.is_none()||placed.len()!=requested.len() {
                    return invalid(format!("Compiled scenario lost an imported native {} placement", binding.tag_class));
                }
                // Match each output at most once, including coincident copies.
                let mut remaining=placed;
                for object in requested {
                    let Some(index)=remaining.iter().position(|output|output.position.iter().zip(object.position).all(|(a,b)|(*a-b).abs()<=0.0001)&&output.rotation.iter().zip(object.rotation).all(|(a,b)|((*a-b+std::f32::consts::PI).rem_euclid(std::f32::consts::TAU)-std::f32::consts::PI).abs()<=0.0001)) else {
                        return invalid(format!("Compiled native {} transform differs from its authored placement", binding.tag_class));
                    };
                    remaining.remove(index);
                }
            }
        }
        if !compiled.tags.iter().any(|tag| {
            tag.class == binding.tag_class
                && tag
                    .path
                    .replace('\\', "/")
                    .eq_ignore_ascii_case(&binding.native_path)
        }) {
            // Unplaced sound source tags are retained in the project, not falsely certified as in-game emitters.
            let mission=project.studio.as_ref().is_some_and(|studio|studio.missions.iter().any(|beat|
                beat.sounds().any(|cue|cue.import_id==binding.id)));
            if matches!(binding.tag_class.as_str(), "snd!" | "lsnd") && !mission {
                continue;
            }
            return invalid(format!(
                "The compiled cache omitted imported native asset {}",
                binding.tag_path
            ));
        }
    }
    Ok(())
}
/// Add source-bound placements through the native scenario schema, never cache offsets.
pub(crate) fn append_scenario(
    project: &Project,
    inspection: &maps::MapInspection,
    tags: &Path,
    edit: &Path,
    workspace: &Path,
    runner: &Runner,
) -> Result<()> {
    let scenario = format!("{}.scenario", inspection.scenario_path);
    let run = |tag: &str, mut args: Vec<String>| -> Result<String> {
        let mut command = vec![
            "-t".into(),
            fs::canonicalize(tags)?.to_string_lossy().into_owned(),
        ];
        command.append(&mut args);
        command.push(tag.into());
        runner.run(edit, &command, workspace, "asset-placement", 70)
    };
    let count = |array: &str| -> Result<usize> {
        let output = run(&scenario, vec!["-C".into(), array.into()])?;
        let value = output.trim().parse::<usize>().map_err(|_| {
            SparkError::Invalid("Native scenario reader returned an invalid array count".into())
        })?;
        if value >= 4096 {
            return invalid("Scenario placement array reached its checked limit");
        }
        Ok(value)
    };
    let set = |args: &mut Vec<String>, field: String, value: String| {
        args.extend(["-S".into(), field, value]);
    };
    let vector = |v: [f32; 3]| format!("{:.6},{:.6},{:.6}", v[0], v[1], v[2]);
    for object in project.scene.iter().filter(|o| o.source_model.is_some()) {
        if !allowed_addition(project, object, inspection) {
            return invalid("Only unchanged, visible, unit-scale imported source placements can be compiled into this map; replacements need a separate native removal plan");
        }
        let source = object.source_model.as_ref().unwrap();
        let binding = find(project, source).unwrap();
        if source.pickup.is_some() && inspection.header.scenario_type != 1 {
            return invalid("Pickup respawn and game modes require a multiplayer scenario.");
        }
        let reference = root_file(binding)?.replace('/', "\\");
        if inspection.header.scenario_type == 1
            && matches!(binding.tag_class.as_str(), "weap" | "eqip" | "itmc")
        {
            let settings = source.pickup.clone().unwrap_or_default();
            settings.validate()?;
            let collection = if binding.tag_class == "itmc" { reference.clone() } else {
                netgame_collection_name(project, &object.id, binding)?
            };
            if binding.tag_class != "itmc" {
                let tag = &collection;
                let file = tags.join(safe_relative(tag)?);
                reject_links(&file)?;
                if file.exists() {
                    return invalid("Generated native item namespace already exists");
                }
                fs::create_dir_all(file.parent().unwrap())?;
                run(
                    tag,
                    vec![
                        "-N".into(),
                        "-I".into(),
                        "permutations".into(),
                        "1".into(),
                        "end".into(),
                        "-S".into(),
                        "permutations[0].weight".into(),
                        "1".into(),
                        "-S".into(),
                        "permutations[0].item".into(),
                        reference,
                        "-S".into(),
                        "default_spawn_time".into(),
                        settings.respawn_seconds.to_string(),
                    ],
                )?;
            }
            let index = count("netgame_equipment")?;
            let prefix = format!("netgame_equipment[{index}]");
            let mut args = vec![
                "-I".into(),
                "netgame_equipment".into(),
                "1".into(),
                "end".into(),
            ];
            set(
                &mut args,
                format!("{prefix}.position"),
                vector(object.position),
            );
            set(
                &mut args,
                format!("{prefix}.facing"),
                object.rotation[0].to_string(),
            );
            set(&mut args, format!("{prefix}.team_index"), "0".into());
            set(&mut args, format!("{prefix}.spawn_time"), settings.respawn_seconds.to_string());
            set(&mut args, format!("{prefix}.flags.levitate"), u8::from(settings.levitate).to_string());
            for (index, mode) in settings.slots().iter().enumerate() {
                set(&mut args, format!("{prefix}.type_{index}"), (*mode).into());
            }
            set(&mut args, format!("{prefix}.item_collection"), collection.clone());
            run(&scenario, args)?;
            let fields = ["position", "facing", "team_index", "spawn_time", "flags.levitate",
                "type_0", "type_1", "type_2", "type_3", "item_collection"];
            let output = run(&scenario, fields.into_iter().flat_map(|field| ["-G".into(), format!("{prefix}.{field}")]).collect())?;
            if !settings.matches_staged(&output, object, &collection) || count("netgame_equipment")? != index + 1 {
                return invalid(format!("Invader could not read back the pickup placement for {}", object.name));
            }
        } else {
            let (array, palette) =
                match binding.tag_class.as_str() {
                    "scen" => ("scenery", "scenery_palette"),
                    "vehi" => ("vehicles", "vehicle_palette"),
                    "bipd" => ("bipeds", "biped_palette"),
                    "weap" => ("weapons", "weapon_palette"),
                    "eqip" => ("equipment", "equipment_palette"),
                    "mach" => ("machines", "machine_palette"),
                    "ctrl" => ("controls", "control_palette"),
                    _ => return invalid(
                        "This asset needs a native scenario translation that is not implemented",
                    ),
                };
            let pi = count(palette)?;
            let index = count(array)?;
            let prefix = format!("{array}[{index}]");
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
            set(&mut args, format!("{palette}[{pi}].name"), reference);
            set(&mut args, format!("{prefix}.type"), pi.to_string());
            set(&mut args, format!("{prefix}.name"), "-1".into());
            if binding.tag_class == "mach" || binding.tag_class == "ctrl" {
                // Same standard native device defaults as QuickForge: no
                // inherited group index from an unrelated source scenario.
                set(&mut args, format!("{prefix}.power_group"), "-1".into());
                set(&mut args, format!("{prefix}.position_group"), "-1".into());
            }
            set(
                &mut args,
                format!("{prefix}.position"),
                vector(object.position),
            );
            if binding.tag_class == "ctrl" {
                set(&mut args, format!("{prefix}.control_flags.usable_from_both_sides"), "1".into());
            }
            // Imported World SceneObject rotations already use Halo Y/P/R,
            // as read by maps.rs and displayed by World's native ZYX basis.
            // QuickForge placements have an independent intrinsic XYZ format.
            set(
                &mut args,
                format!("{prefix}.rotation"),
                vector(object.rotation),
            );
            if binding.tag_class == "vehi" {
                set(&mut args, format!("{prefix}.body_vitality"), "1".into());
                set(
                    &mut args,
                    format!("{prefix}.multiplayer_team_index"),
                    "0".into(),
                );
                for mode in ["slayer", "ctf", "king", "oddball"] {
                    for flag in ["default", "allowed"] {
                        set(
                            &mut args,
                            format!("{prefix}.multiplayer_spawn_flags.{mode}_{flag}"),
                            "1".into(),
                        );
                    }
                }
            }
            run(&scenario, args)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imported_pickup_rules_round_trip_and_validate_native_slots() {
        let mut rule = PickupSettings::default();
        assert_eq!(rule.slots(), ["all_games","none","none","none"]);
        rule.respawn_seconds=45;
        rule.levitate=true;
        rule.pickup_modes=vec!["king".into(),"race".into()];
        rule.validate().unwrap();
        let reference = maps::SourceModelReference {
            project_id:uuid::Uuid::new_v4().to_string(),source_sha256:"a".repeat(64),tag_id:12,
            path:"weapons/shotgun/shotgun".into(),class:"weap".into(),pickup:Some(rule.clone()),
        };
        let json=serde_json::to_value(&reference).unwrap();
        assert_eq!(json["pickup"]["respawnSeconds"],45);
        assert_eq!(serde_json::from_value::<maps::SourceModelReference>(json).unwrap(),reference);
        let mut old=reference.clone();
        old.pickup=None;
        assert!(serde_json::to_value(&old).unwrap().get("pickup").is_none());
        let object=maps::SceneObject{
            id:uuid::Uuid::new_v4().to_string(), name:"Shotgun".into(),kind:"Source model".into(),
            tag_id:None, position:[1.,2.,3.],rotation:[0.75,0.,0.],scale:[1.;3],visible:true,
            source_offset:None,rotation_offset:None,asset_id:None,source_model:Some(reference)
        };
        let staged = "1.000000,2.000000,3.000000\n42.971835\n0\n45\n1\nking_of_the_hill\nrace\nnone\nnone\nitems\\test.item_collection\n";
        let collection = "items/test.item_collection";
        assert!(rule.matches_staged(staged, &object, collection));
        for (from, to) in [("\n45\n", "\n30\n"), ("\n1\n", "\n0\n"), ("race", "none"), ("none\nnone", "none\nctf")] {
            assert!(!rule.matches_staged(&staged.replace(from, to), &object, collection));
        }
        let mut actual=maps::NativeNetgamePickup {
            collection:"test".into(), flags:1,spawn_types:[4,5,0,0],team_index:0,spawn_time:45,
            position:object.position,facing:object.rotation[0]+std::f32::consts::TAU,
        };
        assert!(rule.matches(&actual,&object));
        actual.spawn_types[1]=3;
        assert!(!rule.matches(&actual,&object));
        actual.spawn_types[1]=5;
        actual.spawn_time=30;
        assert!(!rule.matches(&actual,&object));
        actual.spawn_time=45;
        actual.flags=0;
        assert!(!rule.matches(&actual,&object));
        for modes in [vec![],vec!["king","king"],vec!["allGames","race"],vec!["unknown"]] {
            rule.pickup_modes=modes.into_iter().map(String::from).collect();
            assert!(rule.validate().is_err());
        }
        for seconds in [0,3601] {
            assert!(PickupSettings { respawn_seconds:seconds,..Default::default() }.validate().is_err());
        }
    }

    #[test]
    fn shader_leaves_fit_tool_without_renaming_other_imports() {
        let id = uuid::Uuid::new_v4().to_string();
        let name = "levels/b40/b40_metal plate floor ext";
        let path = native_path(&id, name, "senv");
        assert!(!path.ends_with(|c: char| c.is_ascii_digit()));
        assert!(native_path(&id, "shaders/rock1", "senv").ends_with('z'));
        assert_eq!(path.rsplit('/').next().unwrap().len(), 31);
        assert_eq!(native_path(&id, "rock", "senv"), legacy_native_path(&id, "rock", "senv"));
        assert_eq!(native_path(&id, name, "scen"), legacy_native_path(&id, name, "scen"));
    }

    #[test]
    fn converted_scenery_does_not_require_an_unused_pickup_from_the_same_tag() {
        let mut project=Project::new("Converted copy");
        let mut doc=crate::quickforge::create_arena("Converted copy","smallIndoorArena").unwrap();
        let source=uuid::Uuid::new_v4().to_string();
        let hash="a".repeat(64);
        let mut binding=Binding{id:uuid::Uuid::new_v4().to_string(),source_project_id:source.clone(),
            source_sha256:hash.clone(),tag_id:42,tag_class:"weap".into(),tag_path:"weapons/rifle".into(),
            native_path:"unused".into(),receipt_sha256:"b".repeat(64),file_count:1};
        doc.placements.push(serde_json::from_value(serde_json::json!({
            "id":uuid::Uuid::new_v4().to_string(),"name":"Prop","tagId":42,"tagClass":"scen",
            "tagPath":"weapons/rifle","sourceProjectId":source,"sourceSha256":hash,
            "position":[0,0,1],"rotation":[0,0,0],"team":0,"respawnSeconds":0
        })).unwrap());
        project.quick_forge=Some(doc);
        assert!(!is_used(&project,&binding));
        binding.tag_class="scen".into();
        assert!(is_used(&project,&binding));
    }

    #[test]
    fn campaign_weapon_used_only_by_a_squad_requires_import_verification() {
        let mut project = Project::new("Squad weapon");
        let id = uuid::Uuid::new_v4().to_string();
        let binding = Binding {
            native_path: format!("gs_assets_{}/weapons/rifle", id.replace('-', "")),
            id, source_project_id: uuid::Uuid::new_v4().to_string(),
            source_sha256: "a".repeat(64), tag_id: 42, tag_class: "weap".into(),
            tag_path: "weapons/rifle".into(), receipt_sha256: "b".repeat(64), file_count: 1,
        };
        let mut doc = crate::quickforge::create_arena("Squad", "smallIndoorArena").unwrap();
        doc.game_mode = "campaign".into();
        doc.campaign_encounters = serde_json::from_value(serde_json::json!([{
            "name":"guard","actorPath":"enemy","position":[0,0,0],"startActive":true,
            "spawner":{"group":"a","weapon":binding.native_path.to_uppercase().replace('/', "\\")}
        }])).unwrap();
        project.quick_forge = Some(doc);
        project.native_asset_imports.push(binding.clone());
        assert!(is_used(&project, &binding));
        project.quick_forge.as_mut().unwrap().campaign_encounters.clear();
        assert!(!is_used(&project, &binding));
    }

    #[test]
    fn used_imports_require_their_actual_origin_revision_while_unused_history_stays_independent() {
        let mut source=Project::new("Owned native source");
        source.source=Some(project::Source{original_path:"owned.map".into(),preserved_path:"owned.map".into(),sha256:"a".repeat(64),cache_version:609,engine:"Custom Edition".into(),scenario_path:"levels/test".into(),archive:None,resource_directory:None,resource_sha256:BTreeMap::new(),audio_resources:None});
        let id=uuid::Uuid::new_v4().to_string();
        let binding=Binding{id:id.clone(),source_project_id:source.id.clone(),source_sha256:"a".repeat(64),tag_id:42,tag_class:"scen".into(),tag_path:"scenery/rock".into(),native_path:format!("gs_assets_{}/scenery/rock",id.replace('-',"")),receipt_sha256:"b".repeat(64),file_count:1};
        require_origin_revision(&binding,&source).unwrap();
        let mut target=Project::new("Independent destination");target.native_asset_imports.push(binding.clone());
        assert!(!is_used(&target,&binding));
        target.scene.push(maps::SceneObject{id:uuid::Uuid::new_v4().to_string(),name:"Rock".into(),kind:"Source model".into(),tag_id:None,position:[0.;3],rotation:[0.;3],scale:[1.;3],visible:true,source_offset:None,rotation_offset:None,asset_id:None,source_model:Some(maps::SourceModelReference{pickup: None,project_id:source.id.clone(),source_sha256:binding.source_sha256.clone(),tag_id:binding.tag_id,path:binding.tag_path.clone(),class:binding.tag_class.clone()})});
        assert!(is_used(&target,&binding));
        source.tag_edits.push(project::TagEdit{tag_id:42,field_key:"bounding-radius".into(),value:serde_json::json!(0.75)});
        assert!(require_origin_revision(&binding,&source).unwrap_err().to_string().contains("Replace selected"));
        target.scene[0].source_model.as_mut().unwrap().source_sha256="c".repeat(64);
        assert!(!is_used(&target,&binding),"An older unused receipt must not invalidate a deliberately replaced placement");
        source.tag_edits.clear();source.source.as_mut().unwrap().sha256="c".repeat(64);
        assert!(require_origin_revision(&binding,&source).is_err());
        source.source.as_mut().unwrap().sha256=binding.source_sha256.clone();source.id=uuid::Uuid::new_v4().to_string();
        assert!(require_origin_revision(&binding,&source).is_err(),"Equal bytes never grant another project's ownership");
    }

    #[test]
    fn recovery_requires_the_selected_reviewed_standard_ce_target() {
        use crate::runtime::RuntimeId;
        let dir = tempfile::tempdir().unwrap();
        let mut project = Project::new("Vehicle import");
        let mut target = project::EngineBuildTarget {
            id: uuid::Uuid::new_v4().to_string(), name: "CE".into(),
            runtime_id: RuntimeId::HaloCustomEdition, builder: "invader-ce".into(),
            hek_directory: None, hek_flavor: None, tags_directory: Some(dir.path().to_owned()),
            invader_directory: None, ce_compatible_tagset: true, open_sauce: false,
        };
        project.build_targets.push(target.clone());
        assert!(reviewed_ce_tags(&project).is_none());
        project.active_build_target = Some(target.id.clone());
        assert_eq!(reviewed_ce_tags(&project), Some(dir.path()));
        target.id = uuid::Uuid::new_v4().to_string();
        project.active_build_target = Some(target.id.clone());
        target.ce_compatible_tagset = false;
        project.build_targets.push(target);
        assert!(reviewed_ce_tags(&project).is_none());
        project.build_targets[1].ce_compatible_tagset = true;
        project.build_targets[1].open_sauce = true;
        assert!(reviewed_ce_tags(&project).is_none());
        project.build_targets[1].open_sauce = false;
        project.build_targets[1].runtime_id = RuntimeId::MccSteam;
        assert!(reviewed_ce_tags(&project).is_none());
    }

    #[test]
    fn native_import_never_silently_discards_authored_tag_changes() {
        let clean=Project::new("Native cache source");
        require_native_source(&clean).unwrap();
        let mut edited=clean.clone();
        edited.tag_edits.push(project::TagEdit{tag_id:42,field_key:"bounding-radius".into(),value:serde_json::json!(0.75)});
        assert!(require_native_source(&edited).unwrap_err().to_string().contains("validated map copy"));
        let mut renamed=clean.clone();
        renamed.tag_renames.push(crate::tag_renames::TagRename{source_tag_id:42,path:"my/door".into()});
        assert!(require_native_source(&renamed).is_err());
        let mut duplicated=clean.clone();
        duplicated.tag_duplicates.push(crate::tag_duplicates::TagDuplicate{id:uuid::Uuid::new_v4().to_string(),source_tag_id:42,owner_tag_id:43,path:"my/door".into()});
        assert!(require_native_source(&duplicated).is_err());
        assert_eq!(edited.tag_edits[0].value,serde_json::json!(0.75));
        require_native_source(&clean).unwrap();
    }
    #[test]
    #[ignore = "Requires owned CE Blood Gulch, matching resources, Invader and a guarded disposable workspace"]
    fn recover_native_asset_build_inputs() {
        let output = PathBuf::from(std::env::var_os("SPARK_GENERATED_ROOT").unwrap());
        let map = PathBuf::from(std::env::var_os("SPARK_RECOVERY_MAP").unwrap());
        let original = maps::hash_file(&map).unwrap();
        let tmp = tempfile::tempdir_in(output).unwrap();
        let root = tmp.path();
        let library = crate::library::Library::open(root).unwrap();
        let (source, inspection) = library.import_map(&map, map.parent()).unwrap();
        let tag = inspection.tags.iter().find(|t| t.class == "weap" && t.path.replace('\\', "/") == "weapons/pistol/pistol").unwrap();
        let mut target = Project::new("Restore imported pistol");
        let tools = Toolchain { invader_directory: Some(PathBuf::from(std::env::var_os("SPARK_TEST_INVADER").unwrap())), ..Default::default() };
        let cancel = std::sync::Arc::new(AtomicBool::new(false));
        let job = || uuid::Uuid::new_v4().to_string();
        let extracted = tag_exchange::extract_selected_tag(&source, &inspection, &tools, root, &job(), tag.id, cancel.clone(), |_|{}).unwrap();
        let binding = prepare(&target, &source, &inspection, &extracted, &tools, root, &job(), tag.id, &cancel, |_|{}).unwrap();
        target.native_asset_imports.push(binding.clone());
        let (tags, saved) = receipt(root, &target, &binding).unwrap();
        let expected = source_hashes(root, &target).unwrap();
        let weapon = tags.join(root_file(&binding).unwrap());
        let bitmap = tags.join(&saved.files.iter().find(|f| f.path.ends_with(".bitmap")).unwrap().path);
        let runner = Runner { id: &job(), project: &target.id, cancel: &cancel, event: &|e|if e.phase == "asset-recovery" { println!("{}", e.message) } };
        fs::remove_file(&weapon).unwrap();
        fs::remove_file(&bitmap).unwrap();
        assert!(staging_inventory(root, &target).is_err());
        let result = build_inventory(root, &target, &tools, &runner).unwrap();
        assert_eq!(result.files.len(), expected.len());
        assert_eq!(source_hashes(root, &target).unwrap(), expected);
        let stage_dir = root.join("test-stage");
        fs::create_dir(&stage_dir).unwrap();
        assert_eq!(stage(root, &target, &stage_dir).unwrap(), expected);
        assert!(restore_missing_file(&tags, &tags, &saved.files[0]).is_err());
        fs::remove_file(&bitmap).unwrap();
        fs::write(&weapon, b"preserve changes").unwrap();
        assert!(build_inventory(root, &target, &tools, &runner).is_err());
        assert!(!bitmap.exists());
        assert_eq!(fs::read(&weapon).unwrap(), b"preserve changes");
        assert_eq!(original, maps::hash_file(&map).unwrap());
        println!("Verified {} files after restoring weapon and bitmap, staging and conflict refusal. Source {original}", expected.len());
    }

    #[test]
    fn reusable_import_inputs_require_exact_receipt_bytes_owned_paths_and_fresh_file_hashes() {
        // Identity fixture only. Real Invader extraction/compilation is covered
        // by qa_native_asset_storage, never inferred from these payload bytes.
        let root = tempfile::tempdir().unwrap();
        let mut project = Project::new("Import identity");
        let id = uuid::Uuid::new_v4().to_string();
        let path = native_path(&id, "scenery/rock", "scen");
        let directory = folder(root.path(), &project.id, &id).unwrap();
        let tags = directory.join("tags");
        let file = tags.join(format!("{path}.scenery"));
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, b"source identity").unwrap();
        let mut receipt = Receipt {
            schema_version: 1,
            target_project_id: project.id.clone(),
            source_project_id: uuid::Uuid::new_v4().to_string(),
            source_sha256: "a".repeat(64),
            source_tag_id: 42,
            source_tag_path: "scenery/rock".into(),
            source_tag_class: "scen".into(),
            native_path: path.clone(),
            extraction_job_id: uuid::Uuid::new_v4().to_string(),
            files: tag_exchange::inventory(&tags).unwrap().0,
            tools: BTreeMap::new(),
            compatibility: None,
        };
        let receipt_file = directory.join("import.json");
        let bytes = serde_json::to_vec(&receipt).unwrap();
        fs::write(&receipt_file, &bytes).unwrap();
        project.native_asset_imports.push(Binding {
            id,
            source_project_id: receipt.source_project_id.clone(),
            source_sha256: receipt.source_sha256.clone(),
            tag_id: 42,
            tag_class: "scen".into(),
            tag_path: "scenery/rock".into(),
            native_path: path,
            receipt_sha256: crate::hex_bytes(Sha256::digest(&bytes)),
            file_count: 1,
        });
        let expected = BTreeMap::from([(
            receipt.files[0].path.clone(),
            receipt.files[0].sha256.clone(),
        )]);
        assert_eq!(source_hashes(root.path(), &project).unwrap(), expected);
        let planned = staging_inventory(root.path(), &project).unwrap();
        assert_eq!(planned.files.len(), 1);
        assert_eq!(planned.bytes, b"source identity".len() as u64);
        assert_eq!(planned.files[0].path, receipt.files[0].path);
        let staged=root.path().join("working-tags");fs::create_dir(&staged).unwrap();
        assert_eq!(stage_working(root.path(),&project,&staged).unwrap(),expected);assert_eq!(stage_working(root.path(),&project,&staged).unwrap(),expected);
        let edited=staged.join(&receipt.files[0].path);fs::write(&edited,b"edited source must stay").unwrap();assert!(stage_working(root.path(),&project,&staged).is_err());assert_eq!(fs::read(&edited).unwrap(),b"edited source must stay");assert_eq!(fs::read(&file).unwrap(),b"source identity");
        fs::write(&file, b"changed payload").unwrap();
        assert!(source_hashes(root.path(), &project).is_err());
        assert!(staging_inventory(root.path(), &project).is_err(), "Admission must rehash payloads, not trust old receipt sizes");
        fs::write(&file, b"source identity").unwrap();
        fs::write(&receipt_file, b"changed receipt").unwrap();
        assert!(source_hashes(root.path(), &project).is_err());
        assert!(staging_inventory(root.path(), &project).is_err());
        fs::write(&receipt_file, &bytes).unwrap();
        assert_eq!(source_hashes(root.path(), &project).unwrap(), expected);
        project
            .native_asset_imports
            .push(project.native_asset_imports[0].clone());
        assert!(source_hashes(root.path(), &project).is_err());
        assert!(staging_inventory(root.path(), &project).is_err());
        project.native_asset_imports.pop();
        fs::rename(&file, tags.join("outside.scenery")).unwrap();
        receipt.files = tag_exchange::inventory(&tags).unwrap().0;
        let bytes = serde_json::to_vec(&receipt).unwrap();
        fs::write(&receipt_file, &bytes).unwrap();
        project.native_asset_imports[0].receipt_sha256 = crate::hex_bytes(Sha256::digest(bytes));
        assert!(source_hashes(root.path(), &project).is_err());
    }
    #[test]
    fn namespaces_identity_and_receipt_content_are_required_and_fingerprinted() {
        let mut project = Project::new("Native import");
        let before = project.fingerprint().unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let mut binding = Binding {
            id: id.clone(),
            source_project_id: uuid::Uuid::new_v4().to_string(),
            source_sha256: "a".repeat(64),
            tag_id: 42,
            tag_class: "scen".into(),
            tag_path: "scenery/rock".into(),
            native_path: format!("gs_assets_{}/scenery/rock", id.replace('-', "")),
            receipt_sha256: "b".repeat(64),
            file_count: 5,
        };
        validate(std::slice::from_ref(&binding)).unwrap();
        project.native_asset_imports.push(binding.clone());
        assert_ne!(before, project.fingerprint().unwrap());
        binding.native_path = "scenery/rock".into();
        assert!(validate(&[binding]).is_err());
        let root = tempfile::tempdir().unwrap();
        assert!(available_files(root.path(), &project).is_err());
    }
}
