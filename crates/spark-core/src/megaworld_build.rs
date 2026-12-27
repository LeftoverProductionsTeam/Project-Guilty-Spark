//! Native CE609 and MCC13 acceptance for connected CE-authored regions. Reuses the existing
//! native assembly exporter, namespace/dependency checks and collision verifier.
//! It never treats scenario BSP references as streaming.
use crate::{build::{self,JobEvent,Runner,Toolchain},maps::{self,MapInspection},project::{self,Project,BuildRecord},invalid,Result,SparkError};
use std::{fs,path::Path,sync::{Arc,atomic::{AtomicBool,Ordering}},time::Instant};
use crate::runtime::RuntimeId;

#[derive(Clone, Copy)]
struct CacheTarget {
    engine: &'static str,
    version: u32,
    tag_base: u32,
    tag_capacity: u32,
    name: &'static str,
}

const CLASSIC: CacheTarget = CacheTarget {
    engine: "gbx-custom", version: 609, tag_base: 0x4044_0000,
    tag_capacity: 23 * 1024 * 1024, name: "Custom Edition CE609",
};
const MCC: CacheTarget = CacheTarget {
    engine: "mcc-cea", version: 13, tag_base: 0x5000_0000,
    tag_capacity: 64 * 1024 * 1024, name: "MCC Halo 1 cache 13",
};

pub(crate) const STANDARD_SKY_SLOTS: usize = 8;
const REVIEWED_MCC13_SKY_SLOTS: usize = 16;

const EXPANDED_TAG_MEMORY_FEATURE: &str = "maps.mcc13_tag_space_64m.v1";

pub(crate) fn expanded_tag_memory_requirement(path: &Path, map: &MapInspection) -> Result<Option<&'static str>> {
    if map.header.version != MCC.version {
        return Ok(None);
    }
    let memory = maps::verify_resident_tag_window(path, map, MCC.tag_base, MCC.tag_capacity)?;
    Ok((memory.resident_bytes > CLASSIC.tag_capacity).then_some(EXPANDED_TAG_MEMORY_FEATURE))
}

#[derive(Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameplayLimits {
    pub(crate) starts: usize,
    pub(crate) pickups: usize,
    pub(crate) flags: usize,
    pub(crate) skies: usize,
}

impl GameplayLimits {
    pub(crate) fn native(version: u32) -> Self {
        Self {
            starts: maps::player_start_limit(version),
            pickups: maps::netgame_equipment_limit(version),
            skies: STANDARD_SKY_SLOTS,
            flags: if version == 13 { maps::MCC13_REGIONAL_FLAG_LIMIT } else { maps::CLASSIC_NETGAME_FLAG_LIMIT },
        }
    }

    fn partition(version: u32) -> Self {
        // The classic build retains only base flags; probes still review the donor list for MCC.
        Self { flags: maps::MCC13_REGIONAL_FLAG_LIMIT, ..Self::native(version) }
    }

    pub fn for_review(review: &crate::runtime::CompanionReview) -> Result<Self> {
        let capabilities = &review.capabilities;
        capabilities.validate()?;
        let target = capabilities.map_targets.iter().find(|row| {
            row.cache_version == MCC.version && row.invader_engine == MCC.engine && row.tag_space_bytes == MCC.tag_capacity
                && row.required_feature.as_deref() == Some(EXPANDED_TAG_MEMORY_FEATURE)
                && capabilities.native_features.iter().any(|name| name == EXPANDED_TAG_MEMORY_FEATURE)
        }).ok_or_else(|| SparkError::Invalid("This Forerunner profile does not advertise native 64 MiB MCC13 support".into()))?;
        let native = Self::native(MCC.version);
        let bound = |value: Option<u16>, fallback: usize, verified: usize| value.map_or(fallback, usize::from).min(verified);
        Ok(Self {
            starts: bound(target.max_player_starts, native.starts, maps::player_start_read_limit(MCC.version)),
            pickups: bound(target.max_netgame_equipment, native.pickups, maps::netgame_equipment_read_limit(MCC.version)),
            flags: bound(target.max_netgame_flags, native.flags, native.flags),
            skies: bound(target.max_sky_references, native.skies, REVIEWED_MCC13_SKY_SLOTS),
        })
    }
}

fn cache_target(project: &Project) -> Option<CacheTarget> {
    project.bsp_assembly.as_ref()?;
    let profile = project.build_targets.iter().find(|t| Some(&t.id) == project.active_build_target.as_ref())?;
    match profile.runtime_id {
        RuntimeId::HaloCustomEdition | RuntimeId::ChupathingyCe => Some(CLASSIC),
        RuntimeId::MccSteam if project.source.as_ref().is_some_and(|source| {
            source.cache_version == 609 || (source.cache_version == 13 && !project.inherited_bsp_connections.is_empty())
        }) => Some(MCC),
        _ => None,
    }
}

pub fn selected(project: &Project) -> bool {
    cache_target(project).is_some()
}

pub fn needs_runtime_review(project: &Project) -> bool {
    cache_target(project).is_some_and(|target| target.version == 13) && project.megaworld_runtime_registration_id.is_some()
}

pub fn compatibility(project: &Project, inspection: &MapInspection) -> build::CompatibilityReport {
    let target = cache_target(project).expect("selected connected-region target");
    let blockers = preflight(project, inspection).and_then(|tools| check_preserved_sky_compiler(project, inspection, &tools))
        .err().map(|error| vec![error.to_string()]).unwrap_or_default();
    let separate = project.bsp_assembly.as_ref().is_some_and(|plan| plan.separate_native_bsps);
    let mut warnings = vec![if separate {
        "Native BSPs with paired corridor switches. Independent regional occupancy requires runtime verification.".into()
    } else {
        "One resident BSP. Painted detail requires native preservation support.".into()
    }];
    if separate {
        warnings.push("Review region ambience after rebuilding. Sky, fog and mixed per-cluster assignments need a verified mapping.".into());
    }
    if separate && target.version == CLASSIC.version {
        warnings.push("CE609 retains the base player starts and netgame flags. Choose MCC13 to include the donor starts and teleporters.".into());
    }
    let readers: Vec<_> = RuntimeId::ALL.into_iter()
        .filter(|&id| crate::runtime::supports_map_version(id, target.version))
        .map(RuntimeId::name)
        .collect();
    warnings.push(format!(
        "{} builds have a {} MiB resident tag limit. Declared cache-family readers are {}. The build result reports actual memory use.",
        target.name, target.tag_capacity / (1024 * 1024), readers.join(", "),
    ));
    if target.version == 13 {
        warnings.push("Forerunner can be tested with its native MCC loader. Its current Spark startup contract is CE609 solo only. Check the exact runtime build and map in a private session.".into());
    }
    build::CompatibilityReport {
        target: target.engine.into(),
        pipeline: format!("Authored CE regions → H1A structure and lightmaps → Invader {} → native readback", target.name),
        ready: blockers.is_empty(), blockers, warnings, bitmap_dependencies: None,
    }
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExtensionSource {
    schema_version: u32,
    build: BuildRecord,
    #[serde(default)]
    compiled_tag_hashes: Option<std::collections::BTreeMap<String, String>>,
}

fn connected_receipt(job: &Path, build: &BuildRecord) -> Result<Option<ExtensionSource>> {
    use std::io::Read;
    const MAX_RECEIPT_BYTES: u64 = 4 * 1024 * 1024;
    let receipt = job.join("megaworld-receipt.json");
    if !receipt.try_exists()? { return Ok(None); }
    crate::reject_links(&receipt)?;
    let mut bytes = Vec::new();
    fs::File::open(&receipt)?.take(MAX_RECEIPT_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_RECEIPT_BYTES {
        return invalid("Connected-world source receipt exceeds its size limit");
    }
    let source: ExtensionSource = serde_json::from_slice(&bytes)?;
    if source.schema_version != 1 || source.build.id != build.id
        || !matches!(build.target.as_str(), "gbx-custom" | "mcc-cea") || source.build.target != build.target
        || source.build.status != "validated" || build.status != "validated"
        || source.build.sha256.is_none() || source.build.sha256 != build.sha256
        || source.build.project_fingerprint != build.project_fingerprint
    {
        return invalid("Connected-world source receipt differs from the selected validated cache");
    }
    Ok(Some(source))
}

/// A playtest reuses the exact compiled file, without reading or accepting
/// the editable tag tree. The caller independently verifies its hash.
pub fn has_connected_receipt(job: &Path, build: &BuildRecord) -> Result<bool> {
    Ok(connected_receipt(job, build)?.is_some())
}

/// Check the loose tags sealed by the same native job as the selected map.
pub fn extension_tags(job: &Path, build: &BuildRecord) -> Result<Option<std::path::PathBuf>> {
    let Some(source) = connected_receipt(job, build)? else { return Ok(None); };
    let Some(expected) = source.compiled_tag_hashes else { return Ok(None); };
    let tags = job.join("tags");
    if crate::tool_transaction::inventory(&tags)? != expected {
        return invalid("Connected-world editable tags differ from the native build");
    }
    Ok(Some(tags))
}

pub fn preflight(project:&Project,inspection:&MapInspection)->Result<Toolchain>{
    project.validate()?;
    let cache = cache_target(project).ok_or_else(|| {
        SparkError::Invalid("Select an explicit Custom Edition, Chupathingy or MCC target for the connected regions".into())
    })?;
    let target = crate::forge_build::tools_for_target(project, Default::default())?;
    if target.hek_flavor.as_deref() != Some("h1aEk") {
        return invalid("Connected regions require the reviewed H1A authoring kit and matching editable base tags");
    }
    let plan=project.bsp_assembly.as_ref().ok_or_else(||SparkError::Invalid("Author a connected BSP plan first".into()))?;plan.validate()?;
    crate::bsp_assembly::verify_atlas_plan(project, inspection, plan)?;
    let source=project.source.as_ref().ok_or_else(||SparkError::Invalid("Import an original CE map first".into()))?;
    if source.sha256!=inspection.sha256||source.scenario_path!=inspection.scenario_path{return invalid("The base inspection belongs to another source revision");}
    let supported_base = source.cache_version == 609
        || (source.cache_version == 13 && cache.version == 13 && !project.inherited_bsp_connections.is_empty());
    let retaining = plan.separate_native_bsps && cache.version == 13
        && if plan.preserve_donor_bsp {
            plan.rebuild_native_connector || crate::bsp_assembly::can_preserve_connector_parent(project, inspection, plan)
        } else {
            crate::bsp_assembly::can_extend_partitions(project, inspection)
        };
    if !supported_base || plan.donor_source.cache_version != 609 || inspection.header.version != source.cache_version
        || (!retaining && inspection.mesh.parts.len() != 1) || inspection.header.scenario_type != 1
    {
        return invalid("Use a single-BSP CE multiplayer base or its eligible compiled MCC13 extension with the matching build tags. Choose a CE donor and keep multi-BSP extensions on MCC13");
    }
    if plan.rebuild_native_connector {
        crate::bsp_assembly::inherited_connector_slots(project, inspection)?;
    }
    if plan.preserve_donor_bsp && (!retaining || (!plan.rebuild_native_connector && inspection.mesh.parts.len() > 14)) {
        return invalid("Preserving both regions requires an MCC13 target, a retained Atlas seed or regional parent, and two available BSP slots");
    }
    if retaining && project.native_lighting.is_some() {
        return invalid("Save and compile lighting changes in the existing world before extending it");
    }
    crate::bsp_compile::base_transforms(project,inspection)?;
    if !project.tag_edits.is_empty()||!project.tag_renames.is_empty()||!project.tag_duplicates.is_empty()||!project.powerups.is_empty()||!project.animation_assignments.is_empty()||!crate::native_audio::fingerprint_inputs(project).is_empty()||project.conversion_profile.is_some(){return invalid("Connected CE builds support original scenario position/rotation edits and validated scenery imports. Tag edits, other structural placement/asset/audio changes and conversion profiles still require their validated native authoring path; nothing is silently omitted");}
    let tools=Toolchain{h1a_directory:target.hek_directory,base_tags_directory:target.hek_tags_directory,invader_directory:target.invader_directory,..Default::default()};
    if tools.base_tags_directory.as_ref().is_none_or(|p|!p.is_dir())||crate::conversion::native_tool(&tools).is_none(){return invalid("Select matching extracted CE source tags and the installed H1A authoring kit");}
    for name in ["invader-edit","invader-build","invader-info","invader-dependency","invader-refactor"]{if build::tool_path(&tools,name).is_none(){return invalid(format!("{name} is required for connected CE source"));}}
    if !plan.preserve_donor_bsp {
        if plan.donor_tags_directory.as_os_str().is_empty() {
            if plan.donor_source.resource_directory.is_none() || build::tool_path(&tools,"invader-extract").is_none() {
                return invalid("Connect the original CE resource maps and Invader, or choose matching editable donor tags in BSP Connections");
            }
        } else if !plan.donor_tags_directory.is_dir() {
            return invalid("The selected donor tags folder is unavailable. Reconnect it or clear it to recover the original CE region");
        }
    }
    if plan.separate_native_bsps {
        if build::tool_path(&tools, "invader-extract").is_none() {
            return invalid("Separate native BSPs require Invader extraction for placement and ambience readback");
        }
        if crate::bsp_compile::connected_additions(project, inspection)?.iter()
            .any(|object| cache_target(project).is_none_or(|target| target.version != 13) || object.source_model.as_ref().is_none_or(|model| model.class == "scen")) {
            return invalid("Save new scenery imports in the source region before compiling separate native BSPs");
        }
    }
    Ok(tools)
}
fn check_preserved_sky_compiler(project: &Project, inspection: &MapInspection, tools: &Toolchain) -> Result<()> {
    if inspection.header.version != MCC.version || !project.bsp_assembly.as_ref().is_some_and(|plan| plan.separate_native_bsps) {
        return Ok(());
    }
    let compiler = build::tool_path(tools, "invader-build").expect("compiler checked by preflight");
    // Scope the limit to the exact executable that produced the native
    // eight-sky rejection. A filename or platform is not capability evidence.
    if maps::hash_file(&compiler)? != "5606801ebea1677bbb22387717fc3cb8cb2606f445ae674630f91604b2c92b1a" {
        return Ok(());
    }
    let source = &project.source.as_ref().expect("source checked by preflight").preserved_path;
    let count = maps::mcc13_sky_reference_count(source, inspection)?;
    if count > STANDARD_SKY_SLOTS {
        return invalid(format!(
            "The selected Invader compiler supports {STANDARD_SKY_SLOTS} sky references and this source uses {count}. Select a verified expanded-sky compiler in Build & playtest to preserve the existing skies."
        ));
    }
    Ok(())
}

/// Compile partition structure tags for owner review without publishing a map.
pub fn preview_partitions(
    project: &Project, inspection: &MapInspection, jobs: &Path, id: &str,
    cancel: Arc<AtomicBool>, event: impl Fn(JobEvent) + Send + Sync,
) -> Result<serde_json::Value> {
    partition_preview(project, inspection, jobs, id, cancel, event, crate::bsp_compile::PartitionStage::Structure, false)
}

/// Test native structure compilation without retaining a build or baking lighting.
pub fn check_partition_structure(
    project: &Project, inspection: &MapInspection, jobs: &Path,
    cancel: Arc<AtomicBool>, event: impl Fn(JobEvent) + Send + Sync,
) -> Result<()> {
    let id = uuid::Uuid::new_v4().to_string();
    partition_preview(project, inspection, jobs, &id, cancel, event,
        crate::bsp_compile::PartitionStage::StructureCheck, true).map(|_| ())
}

/// Compile and inspect the staged scenario without advertising it as a playable build.
pub fn probe_partition_scenario(
    project: &Project, inspection: &MapInspection, jobs: &Path, id: &str, bake: bool,
    cancel: Arc<AtomicBool>, event: impl Fn(JobEvent) + Send + Sync,
) -> Result<serde_json::Value> {
    use crate::bsp_compile::PartitionStage;
    let stage = if bake { PartitionStage::Lighting } else { PartitionStage::Collision };
    partition_preview(project, inspection, jobs, id, cancel, event, stage, false)
}

fn preflight_retained_connector(
    project: &Project, inspection: &MapInspection, cancel: &AtomicBool,
) -> Result<Option<crate::bsp_assembly::PreservedConnector>> {
    if !project.bsp_assembly.as_ref().is_some_and(|plan| plan.rebuild_native_connector) {
        return Ok(None);
    }
    let connector = crate::bsp_assembly::generate_editor_connector(project, inspection, cancel)?;
    connector.geometry.source_preflight()?.require_buildable()?;
    Ok(Some(connector))
}

fn partition_preview(
    project: &Project, inspection: &MapInspection, jobs: &Path, id: &str,
    cancel: Arc<AtomicBool>, event: impl Fn(JobEvent) + Send + Sync, stage: crate::bsp_compile::PartitionStage,
    disposable: bool,
) -> Result<serde_json::Value> {
    use crate::bsp_compile::PartitionStage;
    let bind = matches!(stage, PartitionStage::Collision | PartitionStage::Lighting);
    let bake = stage == PartitionStage::Lighting;
    uuid::Uuid::parse_str(id).map_err(|_| SparkError::Invalid("Invalid build identity".into()))?;
    let tools = preflight(project, inspection)?;
    if bind { check_preserved_sky_compiler(project, inspection, &tools)?; }
    if bind && build::tool_path(&tools, "invader-extract").is_none() {
        return invalid("Native partition environment readback requires invader-extract");
    }
    let source_tags = tools.base_tags_directory.as_ref().unwrap();
    let source = project.source.as_ref().unwrap();
    let plan = project.bsp_assembly.as_ref().unwrap();
    let retained_connector = preflight_retained_connector(project, inspection, &cancel)?;
    crate::reject_links(jobs)?;
    fs::create_dir_all(jobs)?;
    let workspace = jobs.join(id);
    let budget = if disposable {
        // Each shader dependency closure has its own byte cap. Budget for
        // both closures, their staging copies, and native output.
        6 * 1024 * 1024 * 1024
    } else {
        let inputs = crate::native_staging::inventory(source_tags, &cancel)?;
        crate::storage::estimate_copy(inputs.files.len(), inputs.bytes).saturating_add(2 * 1024 * 1024 * 1024)
    };
    let lease = crate::storage::Store::for_output(&workspace)?.reserve(&workspace, Some(source_tags), budget,
        crate::storage::Category::Staging, "Owned native partition structure preview")?;
    fs::create_dir(&workspace)?;
    lease.mark_owned()?;
    let result = (|| {
        let workspace = fs::canonicalize(&workspace)?;
        let tags = workspace.join("tags");
        let input_hashes = if disposable {
            fs::create_dir(&tags)?;
            None
        } else {
            Some(crate::forge_build::stage_tags(source_tags, &tags, &cancel, |_, _, _, _| {})?)
        };
        let runner = Runner { id, project: &project.id, cancel: &cancel, event: &event };
        if bind {
            if !crate::bsp_compile::connected_additions(project, inspection)?.is_empty() {
                return invalid("Partition probes require an unchanged import list. Keep new authored assets in the source project.");
            }
            let edit = build::tool_path(&tools, "invader-edit").unwrap();
            crate::bsp_compile::apply_base_transforms(project, inspection, &edit, &runner, &workspace, &tags)?;
        }
        let prepared = crate::bsp_compile::prepare_partition_structure(project, inspection, &tools, &runner, &workspace, &tags, stage, cache_target(project).unwrap().version, GameplayLimits::partition(cache_target(project).unwrap().version), retained_connector, None)?;
        let receipt = if bind {
            let caches = build_partition_probes(project, inspection, &prepared, &tools, &runner, &workspace, &tags, bake)?;
            serde_json::json!({"partitions": prepared.receipt, "caches": caches, "lightingBaked": bake,
                "donorEnvironment": prepared.donor_environment, "allRegionEnvironmentsVerified": false,
                "donorPickups": prepared.pickups.as_ref().map(|pickups| pickups.donor_count()),
                "pickupDependencies": prepared.pickups.as_ref().map(|pickups| pickups.dependency_summary()),
                "gameplayVerified": false})
        } else { prepared.receipt };
        for input in [source, &plan.donor_source] {
            if maps::hash_file(&input.preserved_path)? != input.sha256 {
                return invalid("An original region changed during partition compilation");
            }
        }
        if let Some(input_hashes) = input_hashes {
            if crate::tool_transaction::inventory(source_tags)? != input_hashes {
                return invalid("Editable input tags changed during partition compilation");
            }
        }
        if !disposable {
            project::atomic_write(&workspace.join("partition-structure.json"), &serde_json::to_vec_pretty(&receipt)?, false)?;
        }
        Ok(receipt)
    })();
    if disposable {
        let disposal = lease.finish_disposable();
        return match result {
            Ok(receipt) => disposal.map(|_| receipt),
            Err(error) if disposal.is_ok() => Err(error),
            Err(error) => invalid(format!("{error}. Scratch cleanup also failed: {}", disposal.unwrap_err())),
        };
    }
    let receipt = result?;
    lease.finish(true, Some(project.fingerprint()?))?;
    Ok(receipt)
}

fn build_partition_probes(
    project: &Project, source: &MapInspection, prepared: &crate::bsp_compile::PreparedPartitions,
    tools: &Toolchain, runner: &Runner, workspace: &Path, tags: &Path, bake: bool,
) -> Result<Vec<serde_json::Value>> {
    // Keep the classic cache before the staged scenario receives the MCC rows.
    let extended_items = prepared.pickups.as_ref().is_some_and(|items| items.total_count() > maps::NETGAME_EQUIPMENT_LIMIT);
    let targets: &[CacheTarget] = if source.mesh.parts.len() > 1 || extended_items { &[MCC] } else { &[CLASSIC, MCC] };
    targets.iter().copied().map(|target| {
        let output = workspace.join(target.engine);
        Ok(build_partition_cache(project, source, prepared, tools, runner, workspace, tags, &output, target, bake)?.receipt)
    }).collect()
}

struct PartitionCache {
    path: std::path::PathBuf,
    sha256: String,
    resident_bytes: u32,
    receipt: serde_json::Value,
}

fn build_partition_cache(
    project: &Project, source: &MapInspection, prepared: &crate::bsp_compile::PreparedPartitions,
    tools: &Toolchain, runner: &Runner, workspace: &Path, tags: &Path, output: &Path,
    target: CacheTarget, bake: bool,
) -> Result<PartitionCache> {
    let plan = project.bsp_assembly.as_ref().unwrap();
    let preserved_path = &project.source.as_ref().unwrap().preserved_path;
    let existing = maps::scenario_volume_readback(preserved_path, source)?;
    let old_switches = maps::scenario_bsp_transitions(preserved_path, source)?.transitions;
    let old_count = source.mesh.parts.len();
    let expected_count = old_count + if prepared.replacement_slots.is_some() { 0 } else if prepared.intact_overlaps.is_some() { 2 } else { 1 };
    let compiler = build::tool_path(tools, "invader-build").unwrap();
    let info = build::tool_path(tools, "invader-info").unwrap();
    let name = source.scenario_path.rsplit(['\\', '/']).next().ok_or_else(|| SparkError::Invalid("Missing scenario filename".into()))?;
    fs::create_dir(output)?;
    let regional = target.version == MCC.version;
    if regional {
        if let Some(flags) = &prepared.netgame_flags {
            flags.append(&source.scenario_path, tools, runner, workspace)?;
        }
        if let Some(starts) = &prepared.player_starts {
            starts.append(&source.scenario_path, tools, runner, workspace)?;
        }
    }
    if regional && !crate::bsp_compile::connected_additions(project, source)?.is_empty() {
        let edit = build::tool_path(tools, "invader-edit").unwrap();
        crate::native_asset_imports::append_scenario(project, source, tags, &edit, workspace, runner)?;
    }
    runner.run(&compiler, &["-g".into(), target.engine.into(), "-t".into(), tags.to_string_lossy().into_owned(),
        "-m".into(), output.to_string_lossy().into_owned(), "--resource-usage".into(), "none".into(), source.scenario_path.clone()],
        workspace, "partition-cache", 75)?;
    let path = output.join(format!("{name}.map"));
    let map = maps::inspect_map(&path, None)?;
    if map.header.version != target.version || map.header.scenario_type != source.header.scenario_type
        || map.scenario_path != source.scenario_path || map.mesh.parts.len() != expected_count
        || map.tags.iter().any(|tag| tag.external) || map.resources.iter().any(|resource| resource.required) {
        return invalid("Native partition probe differs from the authored scenario, format or self-contained resource policy");
    }
    for field in ["crc32_mismatched", "is_protected", "stub_count"] {
        let value = runner.run(&info, &["-T".into(), field.into(), path.to_string_lossy().into_owned()],
            workspace, "partition-cache-check", 90)?;
        if !["0", "false"].contains(&value.trim().to_lowercase().as_str()) {
            return invalid(format!("Partition probe {field} failed: {value}"));
        }
    }
    crate::bsp_compile::verify_compiled_base(project, source, &map)?;
    if regional && !crate::bsp_compile::connected_additions(project, source)?.is_empty() {
        crate::native_asset_imports::verify_compiled_pickups(project, &path, &map)?;
    }
    let staged_scenario = tags.join(crate::safe_relative(&format!("{}.scenario", source.scenario_path))?);
    crate::native_operations::verify_compiled_vehicle_bsp_masks(&staged_scenario, &path, &map)?;
    let sky_splits = crate::bsp_assembly::verify_compiled_outdoor_sky_splits(project, &path, &map)?;
    let sky_doors = crate::bsp_assembly::verify_compiled_inherited_sky_portals(project, &path, &map)?;
    if sky_splits > 0 || sky_doors > 0 {
        runner.emit("partition-sky-readback", format!("{sky_splits} distinct stock sky split(s), {sky_doors} restored doorway cuts"), 92, "success");
    }
    if !prepared.scenery.is_empty() {
        crate::bsp_scenery::verify_compiled(source, &map, &path, &prepared.scenery, &format!("gsbsp_{}_1", &runner.id[..8]), 0)?;
    }
    let volumes = maps::scenario_volume_readback(&path, &map)?;
    let transitions = maps::scenario_bsp_transitions(&path, &map)?;
    if transitions.bsp_tag_paths.len() != prepared.structure_tags.len() || transitions.bsp_tag_paths.iter()
        .zip(&prepared.structure_tags).any(|(compiled, expected)| !compiled.eq_ignore_ascii_case(expected))
    {
        return invalid("Compiled native BSP slots differ from the staged structure tag identities");
    }
    if bake && map.header.version == 13 {
        let structures = prepared.receipt["structures"].as_array()
            .ok_or_else(|| SparkError::Invalid("Missing compiled structure identities for visibility readback".into()))?;
        let slots = structures.iter().map(|row| {
            let tag = row["nativeTag"].as_str()
                .ok_or_else(|| SparkError::Invalid("Missing native structure tag for visibility readback".into()))?;
            transitions.bsp_tag_paths.iter().position(|path| path.eq_ignore_ascii_case(tag))
                .ok_or_else(|| SparkError::Invalid(format!("Could not find compiled structure {tag} for visibility readback")))
        }).collect::<Result<Vec<_>>>()?;
        maps::verify_mcc_bsp_render_coverage(&path, &map, &slots)?;
        runner.emit("partition-visibility-readback", format!(
            "{} rebuilt BSP(s) have complete environment render membership", slots.len()
        ), 92, "success");
    }
    if volumes.len() != existing.len() + prepared.switches.len() || volumes[..existing.len()] != existing[..]
        || transitions.bsp_count != expected_count
        || transitions.transitions.len() != old_switches.len() + prepared.switches.len()
        || old_switches.iter().any(|row| !transitions.transitions.contains(row)) {
        return invalid("Partition probe lost original volumes or compiled an unexpected BSP switch set");
    }
    for (index, expected) in prepared.switches.iter().enumerate() {
        let volume_index = existing.len() + index;
        let volume = &volumes[volume_index];
        let (from, to) = maps::native_bsp_switch_name(&expected.name).unwrap();
        if volume.name != expected.name || volume.kind != 1 || volume.geometry.as_ref().is_none_or(|geometry| {
            !crate::native_operations::volume_geometry_close(geometry, &expected.geometry)
        }) || !transitions.transitions.iter().any(|row| row.trigger_index == volume_index
            && row.trigger_name == expected.name && row.source_bsp == from && row.destination_bsp == to && row.arrival_marker.is_none()) {
            return invalid("Compiled partition switch differs from the reviewed markerless volume");
        }
    }
    let added_pickups = crate::megaworld::verify_authored_pickups(project, &path, &map)?;
    let pickups = if prepared.pickups.is_some() {
        let mut pickups = maps::scenario_netgame_pickups(&path, &map)?;
        pickups.truncate(pickups.len() - added_pickups);
        pickups
    } else { Vec::new() };
    let flags = if prepared.netgame_flags.is_some() { maps::scenario_netgame_flags(&path, &map)? } else { Vec::new() };
    let starts = if prepared.player_starts.is_some() { maps::scenario_region_starts(&path, &map)? } else { Vec::new() };
    let positions = pickups.iter().map(|row| row.position)
        .chain(flags.iter().map(|row| row.position))
        .chain(starts.iter().map(|row| row.position));
    let (world, regions) = crate::bsp_audio::inspect_placement_regions(&path, &map.sha256, positions)?;
    if regions.len() != expected_count { return invalid("Unexpected number of compiled placement collision trees"); }
    let donor_pickups_in_region = prepared.pickups.as_ref().map(|review| review.verify(&path, &map, &pickups, &regions)).transpose()?;
    let native_flags = prepared.netgame_flags.as_ref().map(|review| review.verify(&flags, regional, &regions)).transpose()?;
    let native_starts = prepared.player_starts.as_ref().map(|review| review.verify(&starts, regional, &regions)).transpose()?;
    let collision = if let Some(overlaps) = prepared.intact_overlaps {
        if let Some(slots) = prepared.replacement_slots {
            crate::bsp_assembly::verify_rebuilt_connector_collision(&path, &map, plan, overlaps, slots, prepared.retained_entrance_caps, [None; 2])?
        } else {
            crate::bsp_assembly::verify_intact_connector_collision(&path, &map, plan, overlaps, old_count)?
        }
    } else {
        crate::bsp_assembly::verify_bound_partition_collision(
            &path, &map, plan, &project.inherited_bsp_connections, prepared.overlap, old_count,
        )?
    };
    let retain_collision = old_count > 1 || prepared.intact_overlaps.is_some();
    let replaced_slot = prepared.replacement_slots.map(|slots| slots[0]);
    if retain_collision {
        verify_retained_collision(preserved_path, source, &path, &map, replaced_slot)?;
    }
    if let Some(slot) = replaced_slot {
        let original = crate::bsp_audio::inspect(preserved_path, &source.sha256)?;
        for (index, (before, after)) in original.bsps.iter().zip(&world.bsps).enumerate() {
            if index != slot { crate::bsp_audio::verify_intact_region(before, after, [0.; 3], "", 0)?; }
        }
    }
    let memory = maps::verify_resident_tag_window(&path, &map, target.tag_base, target.tag_capacity)?;
    let replacement_tag = replaced_slot.map(|slot| format!("{}.scenario_structure_bsp", prepared.structure_tags[slot]));
    let reviewed_environment = prepared.replacement_environment.as_ref().zip(replacement_tag.as_deref())
        .or_else(|| prepared.donor_environment.as_ref().map(|environment| (environment, prepared.donor_tag.as_str())));
    if let Some((environment, tag)) = reviewed_environment {
        let readback = output.join("environment-tags");
        fs::create_dir(&readback)?;
        let extract = build::tool_path(tools, "invader-extract").unwrap();
        runner.run(&extract, &["-t".into(), readback.to_string_lossy().into_owned(), "-s".into(),
            tag.into(), path.to_string_lossy().into_owned()], workspace, "partition-environment-readback", 91)?;
        let edit = build::tool_path(tools, "invader-edit").unwrap();
        environment.verify(|fields| {
            let mut args = vec!["-t".into(), readback.to_string_lossy().into_owned()];
            args.extend(fields);
            args.push(tag.into());
            runner.run(&edit, &args, workspace, "partition-environment-readback", 91)
        })?;
    }
    if let Some(sky_offset) = prepared.intact_sky_offset {
        let base_environment = crate::bsp_audio::inspect(preserved_path, &source.sha256)?;
        let donor_environment = crate::bsp_audio::inspect(&plan.donor_source.preserved_path, &plan.donor_source.sha256)?;
        if base_environment.bsps.len() != old_count || donor_environment.bsps.len() != 1 {
            return invalid("Intact environmental readback did not find the reviewed source regions");
        }
        for (original, compiled) in base_environment.bsps.iter().zip(&world.bsps) {
            crate::bsp_audio::verify_intact_region(original, compiled, [0.; 3], "", 0)?;
        }
        let namespace = format!("gsbsp_{}_1/", &runner.id[..8]);
        crate::bsp_audio::verify_intact_region(
            &donor_environment.bsps[0], &world.bsps[expected_count - 1],
            plan.translation, &namespace, sky_offset,
        )?;
    }
    let lightmap_pages = if bake {
        crate::native_lighting::verify_environment(project, &path, &map)?;
        Some(crate::native_lighting::verify_pages(&path, &map, 0..expected_count)?)
    } else { None };
    if maps::hash_file(&path)? != map.sha256 { return invalid("Compiled partition cache changed during validation"); }
    let receipt = serde_json::json!({"target": target.engine, "path": path, "sha256": map.sha256,
        "collision": collision, "tagMemory": memory, "nativeSwitches": transitions.transitions, "bspTagPaths": transitions.bsp_tag_paths, "lightmapPages": lightmap_pages,
        "donorEnvironmentVerified": prepared.donor_environment.is_some() || prepared.intact_sky_offset.is_some(),
        "replacementEnvironmentVerified": prepared.replacement_environment.is_some(),
        "retainedEnvironmentsVerified": prepared.intact_sky_offset.is_some(), "donorPickupsInRegion": donor_pickups_in_region,
        "netgameFlags": native_flags, "playerStarts": native_starts,
        "pickupRowCount": prepared.pickups.as_ref().map(|items| items.total_count()), "retainedBspCollisionVerified": if retain_collision { old_count - usize::from(replaced_slot.is_some()) } else { 0 }});
    Ok(PartitionCache { path, sha256: map.sha256, resident_bytes: memory.resident_bytes, receipt })
}

fn verify_retained_collision(source_path: &Path, source: &MapInspection, output_path: &Path, output: &MapInspection, replaced_slot: Option<usize>) -> Result<()> {
    let (before, before_faces) = maps::collision_source(source_path, source)?;
    let (after, after_faces) = maps::collision_source(output_path, output)?;
    let before_tags: std::collections::HashMap<_, _> = source.tags.iter()
        .map(|tag| (tag.id, (&tag.class, &tag.path))).collect();
    let after_tags: std::collections::HashMap<_, _> = output.tags.iter()
        .map(|tag| (tag.id, (&tag.class, &tag.path))).collect();
    for (slot, (old, new)) in before.parts.iter().zip(&after.parts).enumerate() {
        if Some(slot) == replaced_slot { continue; }
        let old_range = old.index_start..old.index_start + old.index_count;
        let new_range = new.index_start..new.index_start + new.index_count;
        if old.index_count != new.index_count
            || before.indices[old_range.clone()].iter().zip(&after.indices[new_range.clone()])
                .any(|(&a, &b)| {
                    let a = a as usize * 3;
                    let b = b as usize * 3;
                    before.positions[a..a + 3] != after.positions[b..b + 3]
                })
            || before_faces[old_range.start / 3..old_range.end / 3].iter()
                .zip(&after_faces[new_range.start / 3..new_range.end / 3]).any(|(a, b)| {
                    a.flags != b.flags || a.normal != b.normal
                        || a.shader.and_then(|id| before_tags.get(&id)) != b.shader.and_then(|id| after_tags.get(&id))
                })
        {
            return invalid(format!("Compiled collision or material binding changed in retained BSP {slot}"));
        }
    }
    Ok(())
}

pub fn run(project:&Project,inspection:&MapInspection,jobs:&Path,id:&str,cancel:Arc<AtomicBool>,event:impl Fn(JobEvent)+Send+Sync)->Result<BuildRecord>{
    run_with_reviewed_runtime(project, inspection, jobs, id, cancel, event, None)
}

pub fn run_with_reviewed_runtime(
    project: &Project, inspection: &MapInspection, jobs: &Path, id: &str, cancel: Arc<AtomicBool>,
    event: impl Fn(JobEvent) + Send + Sync, review: Option<&crate::runtime::CompanionReview>,
) -> Result<BuildRecord> {
    uuid::Uuid::parse_str(id).map_err(|_|SparkError::Invalid("Invalid build identity".into()))?;
    let tools = preflight(project,inspection)?;
    check_preserved_sky_compiler(project, inspection, &tools)?;
    let started = Instant::now();
    let target = cache_target(project).expect("preflight checked the connected-region target");
    let limits = if needs_runtime_review(project) {
        GameplayLimits::for_review(review.ok_or_else(|| SparkError::Invalid("Review the selected Forerunner profile before building".into()))?)?
    } else { GameplayLimits::native(target.version) };
    let source=project.source.as_ref().unwrap();let plan=project.bsp_assembly.as_ref().unwrap();
    for s in [source,&plan.donor_source]{if maps::hash_file(&s.preserved_path)?!=s.sha256{return invalid("An original region changed after planning");}}
    let retained_connector = preflight_retained_connector(project, inspection, &cancel)?;
    crate::reject_links(jobs)?;fs::create_dir_all(jobs)?;let dir=jobs.join(id);
    let base=tools.base_tags_directory.as_ref().unwrap();let inputs=crate::native_staging::inventory(base,&cancel)?;
    let import_root=jobs.parent().ok_or_else(||SparkError::Invalid("Managed import root is missing".into()))?;
    let runner=Runner{id,project:&project.id,cancel:&cancel,event:&event};
    let imported=crate::native_asset_imports::build_inventory(import_root,project,&tools,&runner)?;
    let additions=crate::bsp_compile::connected_additions(project,inspection)?;
    let added_scenery=additions.iter().filter(|object|object.source_model.as_ref().is_some_and(|model|model.class=="scen")).count();
    let additions=additions.len();
    let storage_lease=crate::storage::Store::for_output(&dir)?.reserve(&dir,Some(base),crate::storage::estimate_copy(inputs.files.len(),inputs.bytes).saturating_add(crate::storage::estimate_copy(imported.files.len(),imported.bytes)).saturating_add(2*1024*1024*1024),crate::storage::Category::Staging,"Connected native BSP build; source copy and bounded dependency/compiler allowance")?;
    crate::reject_links(&dir)?;fs::create_dir(&dir)?;storage_lease.mark_owned()?;let dir=fs::canonicalize(dir)?;

    let edit=build::tool_path(&tools,"invader-edit").unwrap();let base_tags=tools.base_tags_directory.as_ref().unwrap();
    // Rebuilding painted detail transforms is not implemented. Refuse before
    // generating replacement geometry rather than dropping authored instances.
    let donor=maps::inspect_map(&plan.donor_source.preserved_path,plan.donor_source.resource_directory.as_deref())?;
    let donor_tags=crate::bsp_compile::connected_donor_tags(plan,&donor,&tools,&runner,&dir)?;
    let mut detail=vec![];
    for (cache,i,root,index) in [(&source.preserved_path,inspection,base_tags,0),(&plan.donor_source.preserved_path,&donor,&donor_tags,plan.donor_bsp_index)]{
        if plan.preserve_donor_bsp { continue; }
        if inspection.mesh.parts.len() > 1 && i.sha256 == inspection.sha256 { continue; }
        let path=maps::scenario_bsp_tag_paths(cache,i)?.into_iter().nth(index).ok_or_else(||SparkError::Invalid("Native source BSP slot is unavailable".into()))?;
        let relative=format!("{path}.scenario_structure_bsp");let file=root.join(crate::safe_relative(&relative)?);
        if !file.is_file(){return invalid(format!("Matching editable source BSP is missing: {}. Extract this exact region and its dependencies before rebuilding",file.display()));}
        let snapshot=crate::bsp_detail::snapshot(&file,&edit,|args|{let mut a=vec!["-t".into(),root.to_string_lossy().into_owned()];a.extend_from_slice(args);a.push(relative.clone());runner.run(&edit,&a,&dir,"detail-preflight",8)})?;
        if snapshot.has_payload(){return invalid(format!("{} contains {} painted detail instances. Their transformed native rebuild is not implemented; originals and prior builds were retained",path,snapshot.instances));}detail.push(snapshot);
    }
    let tags=dir.join("tags");let hashes=crate::forge_build::stage_tags(base_tags,&tags,&cancel,|done,total,_,_|{if done==total{runner.emit("stage",format!("Verified {total} isolated CE source tags"),20,"info");}})?;
    fs::create_dir(dir.join("data"))?;
    let authored=crate::bsp_compile::apply_base_transforms(project,inspection,&build::tool_path(&tools,"invader-edit").unwrap(),&runner,&dir,&tags)?;
        project::atomic_write(&dir.join("authored-scenario.json"),&serde_json::to_vec_pretty(&authored)?,false)?;
    if plan.separate_native_bsps {
        let import_hashes = crate::native_asset_imports::stage(import_root, project, &tags)?;
        let parts = crate::bsp_compile::prepare_partition_structure(project, inspection, &tools, &runner, &dir, &tags,
            crate::bsp_compile::PartitionStage::Lighting, target.version,
            if target.version == 609 { GameplayLimits::partition(target.version) } else { limits }, retained_connector, Some(&donor_tags))?;
        let cache = build_partition_cache(project, inspection, &parts, &tools, &runner, &dir, &tags, &dir.join("output"), target, true)?;
        if cancel.load(Ordering::Relaxed) { return invalid("Build cancelled"); }
        if crate::tool_transaction::inventory(base_tags)? != hashes {
            return invalid("Editable source tags changed during partition compilation");
        }
        for original in [source, &plan.donor_source] {
            if maps::hash_file(&original.preserved_path)? != original.sha256 {
                return invalid("Original region identity changed during build");
            }
        }
        if crate::native_asset_imports::source_hashes(import_root, project)? != import_hashes {
            return invalid("Imported native inputs changed during partition compilation");
        }
        let fingerprint = project.fingerprint()?;
        let record = BuildRecord {
            id: id.into(), timestamp: chrono::Utc::now().to_rfc3339(), status: "validated".into(),
            target: target.engine.into(), output: Some(cache.path), sha256: Some(cache.sha256),
            message: format!("{} · {} native BSPs · {:.2} / {:.2} MiB resident tag space · physical corridor clearance checked. Runtime traversal remains unverified.",
                target.name, parts.structure_tags.len(), f64::from(cache.resident_bytes) / 1048576., f64::from(target.tag_capacity) / 1048576.),
            project_fingerprint: fingerprint,
        };
        let compiled_tag_hashes = crate::tool_transaction::inventory(&tags)?;
        let receipt = serde_json::json!({"schemaVersion": 1, "build": record, "compiledTagHashes": compiled_tag_hashes,
            "residentBsps": parts.structure_tags.len(), "partitions": parts.receipt, "cache": cache.receipt, "detailSources": detail,
            "gameplayLimits": limits, "reviewedForerunnerSha256": review.map(|review| &review.executable_sha256),
            "authoredScenario": authored, "originalHashesVerified": true, "gameplayVerified": false, "streaming": false});
        project::atomic_write(&dir.join("megaworld-receipt.json"), &serde_json::to_vec_pretty(&receipt)?, false)?;
        project::atomic_write(&dir.join("receipt.json"), &serde_json::to_vec_pretty(&record)?, false)?;
        storage_lease.finish(true, Some(record.project_fingerprint.clone()))?;
        runner.emit("validated", "Native BSPs, corridor switches and lightmaps passed readback", 100, "success");
        return Ok(record);
    }
    let import_hashes=crate::native_asset_imports::stage(import_root,project,&tags)?;
    crate::bsp_compile::prepare_native_with_limits(project,inspection,&tools,&runner,&dir,&tags,target.version,limits,Some(&donor_tags))?;
    // Donor scenery keeps its stable native array slots. Append authored rows
    // afterward through the existing Invader schema, never cache offsets.
    crate::native_asset_imports::append_scenario(project,inspection,&tags,&edit,&dir,&runner)?;
    let output=dir.join("output");fs::create_dir(&output)?;
    let build=build::tool_path(&tools,"invader-build").unwrap();
    let compile_output = runner.run(&build,&["-g".into(),target.engine.into(),"-t".into(),tags.to_string_lossy().into_owned(),"-m".into(),output.to_string_lossy().into_owned(),"--resource-usage".into(),"none".into(),inspection.scenario_path.clone()],&dir,"compile-cache",80)?;
    // Use Invader’s native total, which includes the largest BSP. The
    // tag-data length in the cache header alone omits that memory.
    let tag_space = compile_output.lines().find_map(|line| {
        line.trim().strip_prefix("Tag space:").map(str::trim).filter(|value| !value.is_empty())
    });
    let name=inspection.scenario_path.rsplit(['\\','/']).next().ok_or_else(||SparkError::Invalid("No native scenario filename".into()))?;
    let file=output.join(format!("{name}.map"));let compiled=maps::inspect_map(&file,None)?;crate::bsp_compile::verify_compiled_base(project,inspection,&compiled)?;crate::native_asset_imports::verify_compiled(project,&compiled)?;
    crate::native_asset_imports::verify_compiled_pickups(project, &file, &compiled)?;
    if compiled.header.version!=target.version||compiled.header.scenario_type!=1||compiled.mesh.parts.len()!=1||compiled.scenario_path!=inspection.scenario_path{return invalid("Native output has the wrong cache identity or resident BSP count");}
    if compiled.tags.iter().any(|tag| tag.external) || compiled.resources.iter().any(|resource| resource.required) {
        return invalid("The connected build references external resource banks. Rebuild with embedded resources");
    }
    let memory = maps::verify_resident_tag_window(&file, &compiled, target.tag_base, target.tag_capacity)?;
    let info=build::tool_path(&tools,"invader-info").unwrap();for field in ["crc32_mismatched","is_protected","stub_count"]{let value=runner.run(&info,&["-T".into(),field.into(),file.to_string_lossy().into_owned()],&dir,"validate-cache",90)?;if !["0","false"].contains(&value.trim().to_lowercase().as_str()){return invalid(format!("{} cache {field} failed: {value}", target.name));}}
    let mut connection_plans = project.inherited_bsp_connections.clone();
    connection_plans.push(plan.clone());
    let routes = crate::bsp_assembly::verify_compiled_routes(&file, &connection_plans)?;
    let manifest:serde_json::Value=serde_json::from_slice(&fs::read(dir.join("bsp-assembly.json"))?)?;
    let verified_sky_portals = crate::bsp_assembly::verify_compiled_sky_portals(&manifest, &file, &compiled)?;
    let verified_splits = crate::bsp_assembly::verify_compiled_outdoor_sky_splits(project, &file, &compiled)?;
    if verified_splits > 0 {
        runner.emit("outdoor-sky-readback", format!("{verified_splits} complete outdoor cuts separated native road clusters"), 92, "success");
    }
    if verified_sky_portals > 0 {
        runner.emit("sky-portal-readback", format!("{verified_sky_portals} restored doorway outlines matched the compiled cluster boundaries"), 92, "success");
    }
    let imported_teleporters = crate::bsp_netgame_flags::verify_merged_manifest(&manifest,&file,&compiled)?;
    if let Some(report)=imported_teleporters { project::atomic_write(&dir.join("teleporter-readback.json"), &serde_json::to_vec_pretty(&report)?, false)?; }
    let added_pickups = crate::megaworld::verify_authored_pickups(project, &file, &compiled)?;
    if let Some(report) = crate::bsp_pickups::verify_merged_manifest(&manifest, &file, &compiled, added_pickups)? {
        project::atomic_write(&dir.join("pickup-readback.json"), &serde_json::to_vec_pretty(&report)?, false)?;
    }
    if let Some(report) = crate::bsp_player_starts::verify_merged_manifest(&manifest, &file, &compiled)? {
        project::atomic_write(&dir.join("player-start-readback.json"), &serde_json::to_vec_pretty(&report)?, false)?;
    }
    let structure = crate::bsp_audio::inspect(&file, &compiled.sha256)?;
    let bsp = structure.bsps.first().ok_or_else(|| SparkError::Invalid("Native visibility metadata is missing".into()))?;
    let visibility = serde_json::json!({
        "clusters": bsp.clusters.len(), "portals": bsp.portal_count, "maxClusterSubclusters": bsp.max_cluster_subclusters,
    });
    let materials:Vec<crate::bsp_assembly::AssemblyMaterial>=serde_json::from_value(manifest["materials"].clone())?;
    let expected:std::collections::BTreeMap<_,_>=materials.iter().filter(|m|m.collision_only).map(|m|(m.name.as_str(),m.flags&15)).collect();
    let (_,faces)=maps::collision_source(&file,&compiled)?;
    for face in &faces{if let Some(id)=face.shader{let tag=compiled.tags.iter().find(|t|t.id==id).ok_or_else(||SparkError::Invalid("Compiled collision shader is not indexed".into()))?;let name=tag.path.rsplit(['\\','/']).next().unwrap_or("");if expected.get(name).copied()!=Some(face.flags&15){return invalid("Compiled CE collision flags differ from the source surface identities");}}}
    let scenery:Vec<crate::bsp_scenery::Placement>=serde_json::from_value(manifest["donorScenery"].clone())?;
    if plan.include_donor_scenery{crate::bsp_scenery::verify_compiled(inspection,&compiled,&file,&scenery,&format!("gsbsp_{}_1",&id[..8]),added_scenery)?;}
    for (relative,sha) in &hashes{if cancel.load(Ordering::Relaxed){return invalid("Build cancelled");}if maps::hash_file(&base_tags.join(crate::safe_relative(relative)?))?!=*sha{return invalid("CE source changed while the world was compiling");}}
    for s in [source,&plan.donor_source]{if maps::hash_file(&s.preserved_path)?!=s.sha256{return invalid("Original region identity changed during build");}}
    if crate::native_asset_imports::source_hashes(import_root,project)?!=import_hashes{return invalid("Imported scenery source changed while the world was compiling; the previous-good build was retained");}
    crate::native_lighting::verify_cache(project,&file,&compiled)?;
    let sha=maps::hash_file(&file)?;if sha!=compiled.sha256{return invalid("Compiled connected cache changed during validation");}
    let message = format!(
        "{} · one resident BSP · {:.2} / {:.2} MiB tag space · {} clusters, {} portals, {} max subclusters per cluster. All {} connections passed native collision checks. Runtime traversal remains unverified.",
        target.name, f64::from(memory.resident_bytes) / 1048576.0, f64::from(target.tag_capacity) / 1048576.0,
        bsp.clusters.len(), bsp.portal_count, bsp.max_cluster_subclusters, connection_plans.len(),
    );
    let record=BuildRecord{id:id.into(),timestamp:chrono::Utc::now().to_rfc3339(),status:"validated".into(),target:target.engine.into(),output:Some(file),sha256:Some(sha),message,project_fingerprint:project.fingerprint()?};
    let compiled_tag_hashes = crate::tool_transaction::inventory(&tags)?;
    project::atomic_write(&dir.join("megaworld-receipt.json"),&serde_json::to_vec_pretty(&serde_json::json!({"schemaVersion":1,"build":record,"durationMs":started.elapsed().as_millis(),"routes":routes,"ceTagSpace":if target.version == 609 { tag_space } else { None },"compilerTagSpace":tag_space,"tagMemory":memory,"visibility":visibility,"compiledTagHashes":compiled_tag_hashes,"detailSources":detail,"gameplayLimits":limits,"reviewedForerunnerSha256":review.map(|review| &review.executable_sha256),"originalHashesVerified":true,"inputTags":hashes.len(),"residentBsps":compiled.mesh.parts.len(),"donorScenery":scenery.len(),"authoredScenario":authored,"originalPlacementsVerified":inspection.objects.len(),"importedPlacementsVerified":additions,"importedTagFiles":import_hashes.len(),"gameplayVerified":false,"streaming":false}))?,false)?;
    project::atomic_write(&dir.join("receipt.json"),&serde_json::to_vec_pretty(&record)?,false)?;
    storage_lease.finish(true,Some(record.project_fingerprint.clone()))?;
    runner.emit("validated","Native compilation and readback passed; player walkthrough is still required",100,"success");Ok(record)
}


#[cfg(test)]
mod tests {
    use super::extension_tags;
    use crate::{project::BuildRecord, tool_transaction};
    use std::fs;

    #[test]
    fn extension_source_requires_the_exact_build_and_unchanged_tags() {
        let job = tempfile::tempdir().unwrap();
        let tags = job.path().join("tags");
        fs::create_dir(&tags).unwrap();
        let scenario = tags.join("test.scenario");
        fs::write(&scenario, b"original stage").unwrap();
        let mut build = BuildRecord {
            id: uuid::Uuid::new_v4().to_string(),
            timestamp: String::new(),
            status: "validated".into(),
            target: "gbx-custom".into(),
            output: None,
            sha256: Some("1".repeat(64)),
            message: String::new(),
            project_fingerprint: "2".repeat(64),
        };
        assert!(extension_tags(job.path(), &build).unwrap().is_none());
        let receipt = serde_json::json!({
            "schemaVersion": 1,
            "build": build,
            "compiledTagHashes": tool_transaction::inventory(&tags).unwrap(),
        });
        fs::write(job.path().join("megaworld-receipt.json"), receipt.to_string()).unwrap();
        assert_eq!(extension_tags(job.path(), &build).unwrap(), Some(tags.clone()));
        build.target = "mcc-cea".into();
        assert!(extension_tags(job.path(), &build).is_err());
        let mut mcc_receipt = receipt;
        mcc_receipt["build"] = serde_json::to_value(&build).unwrap();
        fs::write(job.path().join("megaworld-receipt.json"), mcc_receipt.to_string()).unwrap();
        assert_eq!(extension_tags(job.path(), &build).unwrap(), Some(tags));
        build.sha256 = Some("3".repeat(64));
        assert!(extension_tags(job.path(), &build).is_err());
        build.sha256 = Some("1".repeat(64));
        fs::write(&scenario, b"changed stage").unwrap();
        assert!(extension_tags(job.path(), &build).is_err());
    }
}
