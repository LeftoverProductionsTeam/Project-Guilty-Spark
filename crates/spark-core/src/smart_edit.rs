//! Semantic edit routing over the existing project model. No renderer-provided
//! offsets, new Halo formats, or inferred cross-edition write permissions.
use crate::{
    invalid,
    maps::{MapInspection, SceneObject},
    project::Project,
    Result,
};
use serde::{Deserialize, Serialize};
pub const MAX_DIRECT_BYTES: u64 = 256 * 1024 * 1024;

/// A runtime choice never changes the source edition. CE609 and MCC13
/// each have their own reviewed native fields.
pub fn direct_runtime_compatible(runtime: crate::runtime::RuntimeId, version: u32) -> bool {
    use crate::runtime::RuntimeId;
    matches!((version,runtime),(13,RuntimeId::MccSteam)|(609,RuntimeId::HaloCustomEdition|RuntimeId::ChupathingyCe))
}
pub fn is_direct_target(target: &str) -> bool {
    matches!(target,"mcc-direct"|"ce-direct")
}


/// Only after a bounded native copy has passed its complete footprint/CRC
/// checks: keep the exact source resource pins, never re-admit different banks
/// beside a generated output or infer them from the selected hosting runtime.
pub fn bind_copy_resources(original: &Project, copy: &mut Project, map: &MapInspection) -> Result<()> {
    original.validate()?;
    copy.validate()?;
    let origin=original.source.as_ref().ok_or_else(||crate::SparkError::Invalid("Direct copy origin has no native source".into()))?;
    let target=copy.source.as_ref().ok_or_else(||crate::SparkError::Invalid("Direct copy has no native output".into()))?;
    crate::source_identity::validate(target,map)?;
    if ![13,609].contains(&map.header.version) || origin.cache_version!=map.header.version
        || origin.scenario_path.replace('\\',"/").to_lowercase()!=map.scenario_path.replace('\\',"/").to_lowercase()
        || map.header.compressed || map.header.extended || map.header.legacy_tag_size_repair {
        return invalid("Direct copy resource context requires the same reviewed cache edition and scenario");
    }
    let target=copy.source.as_mut().unwrap();
    target.resource_directory=origin.resource_directory.clone();
    target.resource_sha256=origin.resource_sha256.clone();
    target.audio_resources=origin.audio_resources.clone();
    Ok(())
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Preference {
    #[default]
    Automatic,
    DirectCache,
    NativeRebuild,
    WorkingTags,
    QuickForge,
    LiveSession,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Route {
    DirectCache,
    NativeRebuild,
    WorkingTags,
    QuickForge,
    LiveSession,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Intent {
    SetTagNumber {
        tag_id: u32,
        tag_path: String,
        class: String,
        field_key: String,
        before: f64,
        after: f64,
    },
    TransformPlacement {
        object_id: String,
        tag_id: Option<u32>,
        before_position: [f32; 3],
        position: [f32; 3],
        before_rotation: [f32; 3],
        rotation: [f32; 3],
    },
    NativeSourceRevision,
    MoveLiveObject {
        datum: u32,
        tag_datum: u32,
        expected_position: [f32; 3],
        position: [f32; 3],
    },
    GeneratedGeometry,
    StructuralSourceChange {
        category: String,
    },
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Cell {
    pub offset: usize,
    pub before: Vec<u8>,
    pub after: Vec<u8>,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Analysis {
    pub intents: Vec<Intent>,
    pub cells: Vec<Cell>,
    pub direct_blockers: Vec<String>,
}
/// Read one bounded, identity-checked source for the reviewed direct writer.
/// This is intentionally narrower than general cache inspection.
pub fn read_direct_source(project: &Project) -> Result<Vec<u8>> {
    project.validate()?;
    let source = project
        .source
        .as_ref()
        .ok_or_else(|| crate::SparkError::Invalid("Direct editing requires a source map".into()))?;
    if std::fs::metadata(&source.preserved_path)?.len() > MAX_DIRECT_BYTES {
        return invalid("Direct map copies are limited to 256 MiB; use the matching source workflow for larger maps");
    }
    let (header, bytes, sha) = crate::maps::read_cache_snapshot(&source.preserved_path)?;
    if ![13,609].contains(&header.version) || header.version != source.cache_version
        || header.compressed
        || header.extended
        || header.legacy_tag_size_repair
        || header.build.contains("synthetic parser fixture")
        || sha != source.sha256
    {
        return invalid(
            "Cache identity or format no longer matches the reviewed MCC13/CE609 direct writer",
        );
    }
    Ok(bytes)
}
fn same_placement_identity(a: &SceneObject, b: &SceneObject) -> bool {
    a.id == b.id
        && a.tag_id == b.tag_id
        && a.kind == b.kind
        && a.source_offset == b.source_offset
        && a.rotation_offset == b.rotation_offset
        && a.asset_id == b.asset_id
        && a.source_model == b.source_model
}
fn push_float(cells: &mut Vec<Cell>, offset: usize, before: f32, after: f32) {
    if before != after {
        cells.push(Cell {
            offset,
            before: before.to_le_bytes().to_vec(),
            after: after.to_le_bytes().to_vec(),
        });
    }
}
/// This deliberately narrower writer allowlist is independent of the inspector's
/// read schema. Being visible or float-sized does not grant cache write support.
// Only these embedded CE tag families have independently checked layouts.
// Keep all MCC-only fields out of the CE path, even when their names match.
fn ce_scalar_layout(class: &str, key: &str) -> Option<usize> {
    match (class, key) {
        ("weap" | "scen" | "vehi" | "bipd" | "eqip", "render-bounding-radius") => Some(0x104),
        ("weap" | "scen" | "vehi" | "bipd" | "eqip", "bounding-radius" | "acceleration-scale")
        | ("weap", "ready-time" | "autoaim-range") => scalar_layout(class, key),
        _ => None,
    }
}

fn scalar_layout(class: &str, key: &str) -> Option<usize> {
    match key {
        "maximum-body-vitality" if class == "coll" => Some(0x08),
        "maximum-shield-vitality" if class == "coll" => Some(0xcc),
        "bounding-radius"
            if [
                "weap", "scen", "vehi", "bipd", "eqip", "proj", "mach", "ctrl", "lifi", "garb",
                "ssce",
            ]
            .contains(&class) =>
        {
            Some(4)
        }
        "acceleration-scale"
            if [
                "weap", "scen", "vehi", "bipd", "eqip", "proj", "mach", "ctrl", "lifi", "garb",
                "ssce",
            ]
            .contains(&class) =>
        {
            Some(0x20)
        }
        "ready-time" if class == "weap" => Some(0x338),
        "autoaim-range" if class == "weap" => Some(0x3e8),
        "actor-variant-crouch-chance" if class == "actv" => Some(80),
        "actor-variant-firing-distance" if class == "actv" => Some(116),
        "actor-variant-fire-rate" if class == "actv" => Some(120),
        _ => None,
    }
}
const REGIONAL_SCENERY_REBUILD: &str =
    "Scenery moves in a multi-BSP map require Extract & rebuild to update native BSP membership.";

pub fn analyze(project: &Project, map: &MapInspection) -> Result<Analysis> {
    project.validate()?;
    crate::project::validate_edits(project, map)?;
    let mut a = Analysis::default();
    if map.header.file_size > MAX_DIRECT_BYTES {
        a.direct_blockers.push("Direct map copies are limited to 256 MiB; larger caches require a verified source workflow.".into());
    }
    if ![13,609].contains(&map.header.version)
        || map.header.compressed
        || map.header.extended
        || map.header.legacy_tag_size_repair
    {
        a.direct_blockers.push("Save a direct copy of an uncompressed, standard MCC or Custom Edition map. For other formats, use the matching source tools.".into());
    }
    if project.quick_forge.is_some() {
        a.intents.push(Intent::GeneratedGeometry);
        a.direct_blockers
            .push("Generated geometry requires its native BSP/cache build.".into());
    }
    for (present, category) in [
        (!project.tag_duplicates.is_empty(), "tag duplication"),
        (!project.tag_renames.is_empty(), "native tag renaming"),
        (!project.sound_replacements.is_empty(), "custom sound replacement"),
        (project.bsp_assembly.is_some(), "BSP assembly"),
        (project.require_compilable_bsp().is_err(), "BSP surface draft"),
        (
            !project.animation_assignments.is_empty(),
            "animation replacement",
        ),
        (!project.powerups.is_empty(), "custom power-ups"),
        (crate::native_audio::requested(project), "native sound emitters"),
        (project.firefight.is_some(), "Firefight wave rules"),
        (
            project
                .studio
                .as_ref()
                .and_then(|s| s.engine_machinima.as_ref())
                .is_some_and(|s| s.enabled),
            "engine camera scripts",
        ),
        (
            project
                .conversion_profile
                .as_deref()
                .is_some_and(|s| s != "faithful"),
            "format conversion",
        ),
    ] {
        if present {
            a.intents.push(Intent::StructuralSourceChange {
                category: category.into(),
            });
            a.direct_blockers.push(format!(
                "{category} requires a verified source/build operation."
            ));
        }
    }
    for edit in &project.tag_edits {
        let tag = map
            .tags
            .iter()
            .find(|t| t.id == edit.tag_id)
            .ok_or_else(|| crate::SparkError::Invalid("Tag identity changed".into()))?;
        let field = tag
            .fields
            .iter()
            .find(|f| f.key == edit.field_key)
            .ok_or_else(|| crate::SparkError::Invalid("Field identity changed".into()))?;
        if edit.value.as_f64() == field.value.as_f64() {
            continue;
        }
        // validate_placement_edits has already rebound every changed field to
        // its original scenario row and checked the final mode set.
        if tag.class == "scnr" && (field.key.starts_with("pickup-") || field.key.starts_with("start-")) {
            let word = |value: &serde_json::Value| -> Result<i64> {
                value.as_i64().filter(|n| match field.kind.as_str() {
                    "i16" => i16::try_from(*n).is_ok(),
                    "u16" => u16::try_from(*n).is_ok(),
                    _ => false,
                }).ok_or_else(|| crate::SparkError::Invalid("Invalid native placement setting".into()))
            };
            let before = word(&field.value)?;
            let after = word(&edit.value)?;
            a.intents.push(Intent::SetTagNumber {
                tag_id: tag.id, tag_path: tag.path.clone(), class: tag.class.clone(),
                field_key: field.key.clone(), before: before as f64, after: after as f64,
            });
            a.cells.push(Cell {
                offset: field.offset,
                before: (before as u16).to_le_bytes().to_vec(),
                after: (after as u16).to_le_bytes().to_vec(),
            });
            continue;
        }
        let unit_team = map.header.version == 13 && !tag.external && matches!(tag.class.as_str(), "bipd" | "vehi")
            && field.key == "unit-default-team" && field.kind == "u16"
            && tag.data_offset.and_then(|base| base.checked_add(0x180)) == Some(field.offset);
        // validate_edits already requires every reserved bit to match the original.
        // Independently tie the field to the vehicle's native scenario row.
        let vehicle_modes = matches!(map.header.version, 609 | 13)
            && map.header.scenario_type == 1 && tag.class == "scnr" && !tag.external
            && tag.path == map.scenario_path && field.kind == "u16"
            && field.key.strip_prefix(crate::maps::VEHICLE_SPAWN_FLAGS_KEY_PREFIX).is_some_and(|index| {
                let id = format!("Vehicle-{index}");
                map.objects.iter().any(|row| row.kind == "Vehicle" && row.id == id
                    && row.source_offset.and_then(|at| at.checked_sub(8))
                        .and_then(|base| base.checked_add(crate::maps::VEHICLE_SPAWN_FLAGS_OFFSET)) == Some(field.offset)
                    && map.tags.iter().any(|t| Some(t.id) == row.tag_id && !t.external && t.class == "vehi"))
            });
        if unit_team || vehicle_modes {
            let before = field.value.as_u64().and_then(|v| u16::try_from(v).ok())
                .filter(|v| !unit_team || *v <= 9)
                .ok_or_else(|| crate::SparkError::Invalid("Invalid original team or vehicle rules".into()))?;
            let after = edit.value.as_u64().and_then(|v| u16::try_from(v).ok())
                .filter(|v| !unit_team || *v <= 9)
                .ok_or_else(|| crate::SparkError::Invalid("Choose a native unit team or vehicle rules".into()))?;
            a.intents.push(Intent::SetTagNumber {
                tag_id: tag.id, tag_path: tag.path.clone(), class: tag.class.clone(),
                field_key: field.key.clone(), before: f64::from(before), after: f64::from(after),
            });
            a.cells.push(Cell { offset: field.offset, before: before.to_le_bytes().to_vec(), after: after.to_le_bytes().to_vec() });
            continue;
        }
        let layout = match map.header.version {
            609 => ce_scalar_layout(&tag.class, &field.key),
            13 => scalar_layout(&tag.class, &field.key),
            _ => None,
        };
        let supported = field.kind == "f32"
            && !tag.external
            && tag
                .data_offset
                .zip(layout)
                .is_some_and(|(base, relative)| base.checked_add(relative) == Some(field.offset));
        if !supported {
            a.intents.push(Intent::StructuralSourceChange {
                category: format!("{} · {}", tag.path, field.key),
            });
            a.direct_blockers.push(format!("{}: {} is outside the reviewed cache writer. References need dependency/asset compatibility review; a readable field alone is insufficient.",tag.path,field.key));
            continue;
        }
        let before = field
            .value
            .as_f64()
            .ok_or_else(|| crate::SparkError::Invalid("Native scalar is not numeric".into()))?;
        let after = edit
            .value
            .as_f64()
            .ok_or_else(|| crate::SparkError::Invalid("Requested scalar is not numeric".into()))?;
        if !before.is_finite() || !(after as f32).is_finite() {
            return invalid("Cache scalar must be finite in its native float32 representation");
        }
        if map.header.version == 609 && matches!(field.key.as_str(), "bounding-radius" | "render-bounding-radius") {
            // Match Invader compile/object.cpp fix_render_bounding_radius.
            // Include the companion cell in the reviewed plan and footprint.
            let paired = |key: &str| {
                let offset = tag.data_offset?.checked_add(ce_scalar_layout(&tag.class, key)?)?;
                let old = tag.fields.iter().find(|f| f.key == key && f.offset == offset && f.kind == "f32")?.value.as_f64()? as f32;
                let requested = project.tag_edits.iter().find(|e| e.tag_id == tag.id && e.field_key == key)
                    .and_then(|e| e.value.as_f64()).map(|v| v as f32);
                Some((offset, old, requested))
            };
            let (Some((_, radius, new_radius)), Some((offset, render, new_render))) =
                (paired("bounding-radius"), paired("render-bounding-radius")) else {
                a.direct_blockers.push(format!("{}: Reopen the original map to check both object radii before saving.", tag.path));
                continue;
            };
            let required = new_radius.unwrap_or(radius);
            if new_render.unwrap_or(render) < required {
                if new_render.is_some_and(|v| v != render) {
                    a.direct_blockers.push(format!("{}: Set Render radius to at least {required} or reset it to match Bounding radius automatically.", tag.path));
                    continue;
                }
                a.intents.push(Intent::SetTagNumber {
                    tag_id: tag.id, tag_path: tag.path.clone(), class: tag.class.clone(),
                    field_key: "render-bounding-radius".into(), before: render.into(), after: required.into(),
                });
                push_float(&mut a.cells, offset, render, required);
            }
        }
        a.intents.push(Intent::SetTagNumber {
            tag_id: tag.id,
            tag_path: tag.path.clone(),
            class: tag.class.clone(),
            field_key: field.key.clone(),
            before,
            after: after as f32 as f64,
        });
        push_float(&mut a.cells, field.offset, before as f32, after as f32);
    }
    if project.scene.len() != map.objects.len() {
        a.intents.push(Intent::StructuralSourceChange {
            category: "scenario array changes".into(),
        });
        a.direct_blockers.push("Adding/removing scenario entries changes native arrays and cannot use the fixed-cell writer.".into());
    }
    // Consume each source row once. Repeating a placement must never stand
    // in for a missing one, even if only one of the two rows was moved.
    let mut originals: std::collections::HashMap<_, _> =
        map.objects.iter().map(|o| (o.id.as_str(), o)).collect();
    let mut ce_bounds = None;
    for object in &project.scene {
        let Some(old) = originals.remove(object.id.as_str()) else {
            a.direct_blockers.push("New placements and imported preview assets require scenario/native import support.".into());
            continue;
        };
        if !same_placement_identity(object, old) || object.scale != old.scale {
            a.intents.push(Intent::StructuralSourceChange {
                category: format!("{} placement identity, model or scale", old.name),
            });
            a.direct_blockers.push(format!("{} changes placement identity, model or scale; these are not native fixed-cell transforms.",old.name));
            continue;
        }
        if object.position == old.position && object.rotation == old.rotation {
            continue;
        }
        if map.header.version == 609 {
            // Both CE scenario arrays store XYZ followed by yaw. Keep the
            // compiled team, mode, collection and BSP fields byte-identical.
            if map.header.scenario_type != 1 || map.mesh.parts.len() != 1
                || !match old.kind.as_str() {
                    "Player spawn" => old.tag_id.is_none(),
                    "Netgame item" => map.tags.iter().any(|tag|
                        Some(tag.id) == old.tag_id && tag.class == "itmc" && !tag.external),
                    _ => false,
                }
                || old.source_offset.and_then(|at| at.checked_add(12)) != old.rotation_offset
            {
                a.direct_blockers.push(format!(
                    "Rebuild the scenario to move {}. A direct Custom Edition copy can move player starts and pickups in a single multiplayer area.", old.name));
                continue;
            }
            if object.position != old.position {
                let bounds = ce_bounds.get_or_insert_with(|| {
                    let mut limits = [(f32::INFINITY, f32::NEG_INFINITY); 3];
                    for point in map.mesh.positions.chunks_exact(3) {
                        for i in 0..3 {
                            limits[i].0 = limits[i].0.min(point[i]);
                            limits[i].1 = limits[i].1.max(point[i]);
                        }
                    }
                    limits
                });
                if object.position.iter().zip(bounds.iter()).any(|(&v, &(lo, hi))|
                    !v.is_finite() || v < lo || v > hi)
                {
                    a.direct_blockers.push(format!("Place {} inside the map bounds before saving a copy.", old.name));
                    continue;
                }
            }
            if !object.rotation[0].is_finite() {
                return invalid("Choose a finite facing angle for the placement");
            }
        }
        if !["Scenery", "Vehicle", "Player spawn", "Netgame item"].contains(&old.kind.as_str())
            || old.source_offset.is_none()
            || old.rotation_offset.is_none()
        {
            a.direct_blockers.push(format!(
                "{} has no reviewed persistent placement transform.",
                old.name
            ));
            continue;
        }
        let yaw_only = matches!(old.kind.as_str(), "Player spawn" | "Netgame item");
        if yaw_only
            && (object.rotation[1] != old.rotation[1] || object.rotation[2] != old.rotation[2])
        {
            a.direct_blockers
                .push("This placement supports yaw only.".into());
            continue;
        }
        a.intents.push(Intent::TransformPlacement {
            object_id: object.id.clone(),
            tag_id: old.tag_id,
            before_position: old.position,
            position: object.position,
            before_rotation: old.rotation,
            rotation: object.rotation,
        });
        // MCC caches store compiler-derived BSP residency on scenery placements.
        // A fixed-cell transform would leave that membership at the old pose.
        if old.kind == "Scenery" && map.mesh.parts.len() > 1 {
            if !a.direct_blockers.iter().any(|issue| issue == REGIONAL_SCENERY_REBUILD) {
                a.direct_blockers.push(REGIONAL_SCENERY_REBUILD.into());
            }
            continue;
        }
        for i in 0..3 {
            push_float(
                &mut a.cells,
                old.source_offset.unwrap() + i * 4,
                old.position[i],
                object.position[i],
            );
        }
        for i in 0..if yaw_only { 1 } else { 3 } {
            push_float(
                &mut a.cells,
                old.rotation_offset.unwrap() + i * 4,
                old.rotation[i],
                object.rotation[i],
            );
        }
    }
    a.cells.sort_by_key(|c| c.offset);
    for cells in a.cells.windows(2) {
        if cells[0].offset + cells[0].before.len() > cells[1].offset {
            return invalid("Native edit cells overlap; the source layout cannot be certified");
        }
    }
    Ok(a)
}
pub fn apply(bytes: &[u8], cells: &[Cell]) -> Result<Vec<u8>> {
    validate_cells(bytes, cells)?;
    let mut output = bytes.to_vec();
    for cell in cells {
        output[cell.offset..cell.offset + cell.after.len()].copy_from_slice(&cell.after);
    }
    Ok(output)
}
fn validate_cells(bytes: &[u8], cells: &[Cell]) -> Result<()> {
    let mut end_of_previous = 2048;
    for cell in cells {
        let width = cell.before.len();
        if !matches!(width, 2 | 4) || cell.after.len() != width || cell.offset < end_of_previous {
            return invalid("Only ordered, disjoint native two- or four-byte cells may be patched");
        }
        let end = cell
            .offset
            .checked_add(width)
            .ok_or_else(|| crate::SparkError::Invalid("Cache cell overflow".into()))?;
        if bytes.get(cell.offset..end) != Some(cell.before.as_slice()) {
            return invalid("Cache cell no longer matches its planned original bytes");
        }
        end_of_previous = end;
    }
    Ok(())
}
/// Check every byte, including opaque structures. Only the reviewed MCC/CE header
/// checksum cell may additionally differ after the pinned native CRC utility.
pub fn verify_footprint(before: &[u8], after: &[u8], cells: &[Cell]) -> Result<usize> {
    if before.len() != after.len() {
        return invalid("Direct editing changed the cache size");
    }
    validate_cells(before, cells)?;
    let (mut changed, mut cell_index) = (0, 0);
    for i in 0..before.len() {
        if (0x64..0x68).contains(&i) {
            continue;
        }
        while cell_index < cells.len() && i >= cells[cell_index].offset + cells[cell_index].after.len() {
            cell_index += 1;
        }
        let expected = if cell_index < cells.len() && i >= cells[cell_index].offset {
            cells[cell_index].after[i - cells[cell_index].offset]
        } else {
            before[i]
        };
        if after[i] != expected {
            return invalid(format!(
                "Unexpected native byte change at 0x{i:X}; candidate retained, not published"
            ));
        }
        if before[i] != after[i] {
            changed += 1;
        }
    }
    Ok(changed)
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub route: Route,
    pub available: bool,
    pub reason: String,
    pub tools: Vec<String>,
}
pub fn choose(preference: Preference, choices: &[Choice]) -> Result<Route> {
    let desired = match preference {
        Preference::Automatic => None,
        Preference::DirectCache => Some(Route::DirectCache),
        Preference::NativeRebuild => Some(Route::NativeRebuild),
        Preference::WorkingTags => Some(Route::WorkingTags),
        Preference::QuickForge => Some(Route::QuickForge),
        Preference::LiveSession => Some(Route::LiveSession),
    };
    choices.iter().find(|c|c.available&&desired.is_none_or(|d|d==c.route)).map(|c|c.route).ok_or_else(||crate::SparkError::Invalid("No verified route is available for this edit and exact runtime; manual preference cannot override a hard gate".into()))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn changed_expected_bytes_and_opaque_writes_are_rejected() {
        let mut bytes = vec![0; 4096];
        bytes[2052..2056].copy_from_slice(&1f32.to_le_bytes());
        bytes[2062..2064].copy_from_slice(&[2, 1]);
        let cells = vec![
            Cell {
                offset: 2052,
                before: 1f32.to_le_bytes().to_vec(),
                after: 2f32.to_le_bytes().to_vec(),
            },
            Cell { offset: 2060, before: vec![0, 0], after: vec![4, 0] },
        ];
        let mut output = apply(&bytes, &cells).unwrap();
        assert_eq!(&output[2060..2064], &[4, 0, 2, 1]);
        output[0x64] = 123;
        assert!(verify_footprint(&bytes, &output, &cells).is_ok());
        output[3000] = 1;
        assert!(verify_footprint(&bytes, &output, &cells).is_err());
        bytes[2052] = 9;
        assert!(apply(&bytes, &cells).is_err());
    }
    #[test]
    #[ignore = "Requires the exact retained and rebuilt native Derelict caches"]
    fn derelict_scenery_repair_requires_native_bsp_membership_rebuild() {
        let original = std::path::PathBuf::from(std::env::var_os("SPARK_NATIVE_DERELICT_CACHE").unwrap());
        let revised = std::path::PathBuf::from(std::env::var_os("SPARK_NATIVE_DERELICT_REPAIR").unwrap());
        let before = crate::maps::inspect_map(&original, None).unwrap();
        let after = crate::maps::inspect_map(&revised, None).unwrap();
        assert_eq!(before.sha256, "cec966dc2c258bc37e2756c078fc8507d83bb6bb71c9bc3e4db1a27d52dc7df8");
        assert_eq!(after.sha256, "5df5d9ba0f7559da9de2a71b0eaf0e6bb22f8803dfd698ef4dc184fc86858b8e");
        let mut project = Project::new("Derelict scenery relocation");
        project.scene = before.objects.clone();
        let repaired = after.objects.iter().find(|row| row.id == "Scenery-550").unwrap();
        let row = project.scene.iter_mut().find(|row| row.id == repaired.id).unwrap();
        row.position = repaired.position;
        let plan = analyze(&project, &before).unwrap();
        assert_eq!(plan.direct_blockers, [REGIONAL_SCENERY_REBUILD]);
        assert!(plan.cells.is_empty());
        assert!(matches!(plan.intents.as_slice(), [Intent::TransformPlacement { object_id, .. }]
            if object_id == "Scenery-550"));

        // Invader ScenarioScenery contains its cache-only uint16 BSP mask
        // immediately after position and rotation (two twelve-byte fields).
        for (path, map, expected) in [(&original, &before, 0x000c), (&revised, &after, 0x0008)] {
            let row = map.objects.iter().find(|row| row.id == "Scenery-550").unwrap();
            let position = row.source_offset.unwrap();
            let bytes = std::fs::read(path).unwrap();
            assert_eq!(u16::from_le_bytes(bytes[position+24..position+26].try_into().unwrap()), expected);
        }
        let support = crate::maps::bsp_point_locations(&revised, &after, &[repaired.position], Some(0.5)).unwrap();
        assert_eq!(support[0].bsps, [3]);
        assert_eq!(support[0].ground[0].bsp, 3);
    }

    #[test]
    fn readable_fields_and_manual_preferences_do_not_grant_writes() {
        assert_eq!(scalar_layout("weap", "bounding-radius"), Some(4));
        assert_eq!(scalar_layout("vehi", "ready-time"), None);
        assert_eq!(scalar_layout("weap", "ref-40"), None);
        let choices = vec![
            Choice {
                route: Route::DirectCache,
                available: false,
                reason: "unsupported edition".into(),
                tools: vec![],
            },
            Choice {
                route: Route::NativeRebuild,
                available: true,
                reason: String::new(),
                tools: vec![],
            },
        ];
        assert_eq!(
            choose(Preference::Automatic, &choices).unwrap(),
            Route::NativeRebuild
        );
        assert!(choose(Preference::DirectCache, &choices).is_err());
    }
}
