//! Author only native model markers consumed by reviewed gameplay paths.
use super::{array_items, array_listing, direct_struct_fields, native_index, native_name, FieldDifference};
use crate::{invalid, Result, SparkError};
use serde::{Deserialize, Serialize};
use std::ops::Range;

const SOCKETS: [&str; 3] = ["weapon_hip", "weapon_back", "weapon_holster"];
const WEAPON_MARKERS: [&str; 5] = ["primary trigger", "secondary trigger", "primary ejection", "left hand cyborg", "left hand marine"];
const SEAT_MARKERS: [&str; 3] = ["driver", "passenger", "gunner"];
const MAX_MARKERS: usize = 256;
// Optional native first-person point in the Forerunner VR content contract v1.
const VR_POINTS: [&str; 2] = ["vr_reload", "vr_support"];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ModelMarkerEdit {
    pub region: usize,
    pub permutation: usize,
    pub name: String,
    pub node: usize,
    pub translation: [f32; 3],
    pub rotation: [f32; 4],
}

impl ModelMarkerEdit {
    pub fn is_vr_interaction_point(&self) -> bool {
        VR_POINTS.contains(&self.name.as_str())
    }

    pub(super) fn validate(&self) -> Result<()> {
        let length = self.rotation.iter().map(|value| value * value).sum::<f32>();
        let offset_limit = if self.is_vr_interaction_point() { 1. } else { 256. };
        if !supported(&self.name) || self.region >= 64 || self.permutation >= 64 || self.node >= 256
            || self.translation.iter().any(|value| !value.is_finite() || value.abs() > offset_limit)
            || !length.is_finite() || (length - 1.).abs() > 0.0001
        {
            return invalid("Choose a supported native marker, an existing node, finite XYZ and a unit rotation quaternion");
        }
        Ok(())
    }

    pub(super) fn arguments(&self, before: &str, mut args: Vec<String>, tag: &str) -> Result<Vec<String>> {
        let model = read_model(before)?;
        let group = model.group(self)?;
        let row = group.index_for(self)?;
        let key = format!("regions[{}].permutations[{}].markers", self.region, self.permutation);
        // Invader marks this fixed native block read-only. Keep the override scoped
        // to these exact fields on the isolated candidate, then review the full listing.
        args.push("-n".into());
        if row == group.rows.len() {
            args.extend(["-I".into(), key.clone(), "1".into(), "end".into()]);
        }
        let key = format!("{key}[{row}]");
        for (field, value) in [
            ("name", self.name.clone()),
            ("node_index", self.node.to_string()),
            ("translation", csv(self.translation)),
            ("rotation", csv(self.rotation)),
        ] {
            args.extend(["-S".into(), format!("{key}.{field}"), value]);
        }
        args.push(tag.into());
        Ok(args)
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelMarkerSource {
    pub nodes: Vec<String>,
    pub groups: Vec<ModelMarkerGroup>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelMarkerGroup {
    pub region: usize,
    pub permutation: usize,
    pub label: String,
    pub markers: Vec<ModelMarkerEdit>,
}

struct MarkerGroup {
    region: usize,
    permutation: usize,
    label: String,
    scope: Range<usize>,
    rows: Vec<Vec<String>>,
    names: Vec<String>,
}

struct Model {
    nodes: Vec<String>,
    groups: Vec<MarkerGroup>,
}

impl Model {
    fn group(&self, edit: &ModelMarkerEdit) -> Result<&MarkerGroup> {
        edit.validate()?;
        if edit.node >= self.nodes.len() {
            return invalid("The marker node is not in the reviewed model");
        }
        let group = self.groups.iter().find(|group| group.region == edit.region && group.permutation == edit.permutation)
            .ok_or_else(|| SparkError::Invalid("The reviewed marker permutation is missing".into()))?;
        if edit.is_vr_interaction_point() && self.groups.iter().any(|other| {
            (other.region, other.permutation) != (group.region, group.permutation)
                && other.names.iter().any(|name| name.eq_ignore_ascii_case(&edit.name))
        }) {
            return invalid("The first-person model can have only one point of this kind");
        }
        Ok(group)
    }
}

impl MarkerGroup {
    fn index_for(&self, edit: &ModelMarkerEdit) -> Result<usize> {
        let matches = self.names.iter().enumerate().filter(|(_, name)| name.eq_ignore_ascii_case(&edit.name))
            .map(|(index, _)| index).collect::<Vec<_>>();
        match matches.as_slice() {
            [index] => Ok(*index),
            [] if (SOCKETS.contains(&edit.name.as_str()) || edit.is_vr_interaction_point()) && self.rows.len() < MAX_MARKERS => Ok(self.rows.len()),
            _ => invalid("Choose an unambiguous marker or a supported empty socket"),
        }
    }

    fn pose(&self, index: usize) -> Result<ModelMarkerEdit> {
        let fields = direct_struct_fields(&self.rows[index])?;
        let node = usize::try_from(native_index(&fields, "node_index")?)
            .map_err(|_| SparkError::Invalid("Native marker is not attached to a model node".into()))?;
        Ok(ModelMarkerEdit {
            region: self.region, permutation: self.permutation, name: self.names[index].clone(), node,
            translation: native_vector(&fields, "translation")?, rotation: native_vector(&fields, "rotation")?,
        })
    }
}

fn supported(name: &str) -> bool {
    SOCKETS.contains(&name) || WEAPON_MARKERS.contains(&name) || SEAT_MARKERS.contains(&name) || VR_POINTS.contains(&name)
}

fn csv<const N: usize>(values: [f32; N]) -> String {
    values.iter().map(f32::to_string).collect::<Vec<_>>().join(",")
}

pub(super) fn native_vector<const N: usize>(fields: &str, name: &str) -> Result<[f32; N]> {
    let prefix = format!("{name} (");
    let mut rows = fields.lines().filter_map(|line| line.strip_prefix(&prefix));
    let text = rows.next().filter(|_| rows.next().is_none()).and_then(|line| line.split_once(')'))
        .ok_or_else(|| SparkError::Invalid(format!("Native vector {name} is missing or ambiguous")))?.0;
    let values = text.split(',').map(str::parse::<f32>).collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|_| SparkError::Invalid(format!("Invalid native vector {name}")))?;
    if values.iter().any(|value| !value.is_finite()) { return invalid("Native vector is nonfinite"); }
    values.try_into().map_err(|_| SparkError::Invalid(format!("Invalid native vector {name} length")))
}

fn read_model(fields: &str) -> Result<Model> {
    let nodes = array_listing(fields, "nodes")?;
    let regions = array_listing(fields, "regions")?;
    if nodes.count > 256 || regions.count > 64 { return invalid("Native model exceeds marker authoring bounds"); }
    let nodes = array_items(&nodes, "nodes")?.iter().map(|row| native_name(&direct_struct_fields(row)?))
        .collect::<Result<Vec<_>>>()?;
    let mut groups = Vec::new();
    let mut region_offset = regions.start + 1;
    for (region, item) in array_items(&regions, "regions")?.into_iter().enumerate() {
        let fields = direct_struct_fields(item)?;
        let region_name = native_name(&fields)?;
        let permutations = array_listing(&fields, "permutations")?;
        if permutations.count > 64 { return invalid("Native model has too many permutations to review"); }
        let mut permutation_offset = region_offset + permutations.start + 2;
        for (permutation, item) in array_items(&permutations, "permutations")?.into_iter().enumerate() {
            let fields = direct_struct_fields(item)?;
            let permutation_name = native_name(&fields)?;
            let markers = array_listing(&fields, "markers")?;
            if markers.count > MAX_MARKERS || groups.len() >= 256 { return invalid("Native model marker inventory exceeds its review bounds"); }
            let rows = array_items(&markers, "markers")?.into_iter().map(<[String]>::to_vec).collect::<Vec<_>>();
            let names = rows.iter().map(|row| native_name(&direct_struct_fields(row)?)).collect::<Result<Vec<_>>>()?;
            groups.push(MarkerGroup {
                region, permutation, label: format!("{region_name} / {permutation_name}"),
                scope: (permutation_offset + 1 + markers.start)..(permutation_offset + 1 + markers.end), rows, names,
            });
            permutation_offset += item.len();
        }
        region_offset += item.len();
    }
    Ok(Model { nodes, groups })
}

pub fn native_model_marker_source(fields: &str) -> Result<ModelMarkerSource> {
    let model = read_model(fields)?;
    let groups = model.groups.iter().map(|group| {
        let markers = group.names.iter().enumerate().filter(|(_, name)| supported(name)).map(|(index, _)| group.pose(index))
            .collect::<Result<Vec<_>>>()?;
        Ok(ModelMarkerGroup { region: group.region, permutation: group.permutation, label: group.label.clone(), markers })
    }).collect::<Result<Vec<_>>>()?;
    Ok(ModelMarkerSource { nodes: model.nodes, groups })
}

pub(super) fn reviewed(before: &str, after: &str, edit: &ModelMarkerEdit) -> Result<Vec<FieldDifference>> {
    let old = read_model(before)?;
    let new = read_model(after)?;
    let original = old.group(edit)?;
    let revised = new.group(edit)?;
    let index = original.index_for(edit)?;
    let appended = index == original.rows.len();
    let outside = |fields: &str, range: Range<usize>| fields.lines().enumerate()
        .filter(|(index, _)| !range.contains(index)).map(|(_, line)| line.to_owned()).collect::<Vec<_>>();
    if revised.rows.len() != original.rows.len() + usize::from(appended)
        || outside(before, original.scope.clone()) != outside(after, revised.scope.clone())
        || original.rows.iter().enumerate().any(|(row, value)| row != index && value != &revised.rows[row])
    {
        return invalid("Native marker edit changed unrelated model fields or markers");
    }
    let actual = revised.pose(index)?;
    let close = |a: f32, b: f32| (a-b).abs() <= 0.000002 * a.abs().max(1.);
    if revised.rows[index].len() != 5 || (!appended && original.rows[index].len() != 5)
        || actual.name != edit.name || actual.node != edit.node
        || !actual.translation.into_iter().zip(edit.translation).all(|(a,b)| close(a,b))
        || !actual.rotation.into_iter().zip(edit.rotation).all(|(a,b)| close(a,b))
    {
        return invalid("Native marker readback differs from the reviewed pose");
    }
    let summary = |pose: &ModelMarkerEdit| format!("{} · node {} · XYZ {} · rotation {}", pose.name, pose.node, csv(pose.translation), csv(pose.rotation));
    let before = if appended { format!("{} in {} is unused", edit.name, original.label) }
        else { summary(&original.pose(index)?) };
    let after = summary(&actual);
    if before == after { return invalid("Native marker already has this pose"); }
    Ok(vec![FieldDifference { before, after }])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_operations::Operation;
    use std::{fs, path::Path, process::Command};

    #[test]
    #[ignore = "requires the repository's Windows Invader and owned CE Blood Gulch"]
    fn native_marker_source_roundtrip_preserves_model_fields() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let stock = root.join("Runtimes/Halo Custom Edition/maps/bloodgulch.map");
        let source_hash = crate::maps::hash_file(&stock).unwrap();
        let scratch = tempfile::tempdir().unwrap();
        let tags = scratch.path().join("tags");
        fs::create_dir(&tags).unwrap();
        let run = |tool: &str, args: Vec<String>| {
            let output = Command::new(root.join(format!("tools/invader/invader-{tool}.exe"))).args(args).output().unwrap();
            assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
            String::from_utf8(output.stdout).unwrap()
        };
        let tag = "weapons/pistol/pistol.gbxmodel";
        let body = "characters/cyborg/cyborg.gbxmodel";
        let first_person = "weapons/assault rifle/fp/fp.gbxmodel";
        let vehicle = "vehicles/warthog/warthog.gbxmodel";
        let shader = "levels/test/bloodgulch/shaders/cap_metal.shader_environment";
        let mut extract = vec!["-t".into(), tags.to_string_lossy().into()];
        for tag in [tag, body, vehicle, shader, first_person] { extract.extend(["-s".into(), tag.into()]); }
        extract.push(stock.to_string_lossy().into());
        run("extract", extract);
        let fields = |tag: &str| run("edit", vec!["-t".into(), tags.to_string_lossy().into(), "-L".into(), tag.into()]);
        for (tag, socket) in [(tag, "weapon_holster"), (body, "weapon_hip"), (first_person, "vr_support")] {
            let file = tags.join(tag);
            let original = fs::read(&file).unwrap();
            let before = fields(tag);
            let source = native_model_marker_source(&before).unwrap();
            assert!(!source.nodes.is_empty());
            let mut marker = ModelMarkerEdit { region: 0, permutation: 0, name: socket.into(), node: 0,
                translation: [0.1, 0.2, 0.3], rotation: [0., 0., 0., 1.] };
            let operation = Operation::ModelMarker { marker: marker.clone(), source_sha256: crate::maps::hash_file(&file).unwrap() };
            assert!(operation.arguments_with_fields(&tags, "mode", tag, &before).is_err());
            run("edit", operation.arguments_with_fields(&tags, "mod2", tag, &before).unwrap());
            let appended = fields(tag);
            assert_eq!(reviewed(&before, &appended, &marker).unwrap().len(), 1);
            assert!(reviewed(&before, &appended.replace("nodes[", "unexpected_nodes["), &marker).is_err());
            marker.translation = [0.2, 0.3, 0.4];
            let edit = Operation::ModelMarker { marker: marker.clone(), source_sha256: crate::maps::hash_file(&file).unwrap() };
            run("edit", edit.arguments_with_fields(&tags, "mod2", tag, &appended).unwrap());
            let revised = fields(tag);
            assert_eq!(reviewed(&appended, &revised, &marker).unwrap().len(), 1);
            assert!(native_model_marker_source(&revised).unwrap().groups[0].markers.contains(&marker));
            fs::write(&file, &original).unwrap();
            assert_eq!(fields(tag), before);
        }
        let before = fields(vehicle);
        let mut driver = native_model_marker_source(&before).unwrap().groups.into_iter()
            .flat_map(|group| group.markers).find(|marker| marker.name == "driver").unwrap();
        driver.translation[0] += 0.05;
        let edit = Operation::ModelMarker { marker: driver.clone(), source_sha256: crate::maps::hash_file(&tags.join(vehicle)).unwrap() };
        run("edit", edit.arguments_with_fields(&tags, "mod2", vehicle, &before).unwrap());
        assert_eq!(reviewed(&before, &fields(vehicle), &driver).unwrap().len(), 1);

        let before = fields(shader);
        let emission = super::super::MaterialEmission { power: 1.5, color: [0.15, 0.6, 0.9] };
        let edit = Operation::MaterialEmission { emission: emission.clone(), source_sha256: crate::maps::hash_file(&tags.join(shader)).unwrap() };
        run("edit", edit.arguments_with_fields(&tags, "senv", shader, &before).unwrap());
        let after = fields(shader);
        assert_eq!(super::super::reviewed_emission(&before, &after, &emission).unwrap().len(), 2);
        assert_eq!(super::super::native_material_emission(&after).unwrap(), emission);
        assert_eq!(crate::maps::hash_file(&stock).unwrap(), source_hash);
    }
}
