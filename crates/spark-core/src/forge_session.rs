//! Private QuickForge source sessions; SparkLink extends this existing transport. Only typed source documents cross
//! this transport; no game files, local paths, executables or memory addresses.
use crate::{
    invalid,
    quickforge::{self, QuickForgeDocument},
    Result,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub fn portable(mut doc: QuickForgeDocument) -> QuickForgeDocument {
    for placement in &mut doc.placements {
        placement.source_project_id = None;
    }
    doc
}
/// Rebase independent property edits; a competing edit to the same property,
/// or a deletion of a changed entity, is refused before any shared mutation.
pub fn merge(
    base: &QuickForgeDocument,
    next: &QuickForgeDocument,
    current: &QuickForgeDocument,
) -> Result<QuickForgeDocument> {
    let native = crate::studio_native::merge(&base.native, &next.native, &current.native)?;
    let workshop =
        crate::studio_workshop::merge(&base.workshop, &next.workshop, &current.workshop)?;
    let logic = crate::native_logic::merge(&base.logic, &next.logic, &current.logic)?;
    // A reviewed bake is one atomic source recipe. Removing an optional recipe
    // (including author Undo) must propagate even though serde omits its key.
    let native_lighting = if base.native_lighting == next.native_lighting {
        current.native_lighting.clone()
    } else {
        if current.native_lighting != base.native_lighting
            && current.native_lighting != next.native_lighting
        {
            return invalid("Concurrent edit conflict: nativeLighting. Your local draft was retained.");
        }
        next.native_lighting.clone()
    };
    // Loadout is an atomic recipe: weapon slots and their ammunition must not
    // be merged from conflicting drafts. Explicit removal/Undo must propagate.
    let starting_profile = if base.starting_profile == next.starting_profile {
        current.starting_profile.clone()
    } else {
        if current.starting_profile != base.starting_profile && current.starting_profile != next.starting_profile {
            return invalid("Concurrent edit conflict: startingProfile. Your local draft was retained.");
        }
        next.starting_profile.clone()
    };
    let campaign_encounters = if base.campaign_encounters == next.campaign_encounters {
        current.campaign_encounters.clone()
    } else {
        if current.campaign_encounters != base.campaign_encounters && current.campaign_encounters != next.campaign_encounters {
            return invalid("Concurrent edit conflict: campaignEncounters. Your local draft was retained.");
        }
        next.campaign_encounters.clone()
    };
    let b = serde_json::to_value(base)?;
    let n = serde_json::to_value(next)?;
    let mut c = serde_json::to_value(current)?;
    for (key, value) in n.as_object().unwrap() {
        if b.get(key) == Some(value) {
            continue;
        }
        if key == "native" || key == "workshop" || key == "logic" || key == "nativeLighting" || key == "startingProfile" || key == "campaignEncounters" {
            continue;
        }
        if [
            "geometry",
            "materials",
            "placements",
            "spawns",
            "objectives",
        ]
        .contains(&key.as_str())
        {
            let old = b[key].as_array().unwrap();
            let new = value.as_array().unwrap();
            let result = c[key].as_array_mut().unwrap();
            let keys: BTreeSet<String> = old
                .iter()
                .chain(new)
                .map(|v| v["id"].as_str().unwrap().to_owned())
                .collect();
            for id in keys {
                let before = old.iter().find(|v| v["id"] == id);
                let after = new.iter().find(|v| v["id"] == id);
                if before == after {
                    continue;
                }
                let index = result.iter().position(|v| v["id"] == id);
                match(before,after,index){
                    (None,Some(a),None)=>result.push(a.clone()),
                    (None,Some(a),Some(i))if result[i]==*a=>{},
                    (Some(b),None,Some(i))if result[i]==*b=>{result.remove(i);},
                    (Some(_),None,None)=>{},
                    (Some(b), Some(a), Some(i)) => {
                        let fields = b.as_object().unwrap().keys()
                            .chain(a.as_object().unwrap().keys()).collect::<BTreeSet<_>>();
                        for k in fields {
                            let old = b.get(k);
                            let new = a.get(k);
                            if old == new { continue; }
                            let live = result[i].get(k);
                            if let (Some(before), Some(after), Some(current)) = (
                                old.and_then(|v| v.as_array()), new.and_then(|v| v.as_array()),
                                live.and_then(|v| v.as_array()),
                            ) {
                                if ["position", "rotation", "dimensions", "color"].contains(&k.as_str())
                                    && before.len() == 3 && after.len() == 3 && current.len() == 3
                                    && before.iter().chain(after).chain(current).all(|v| v.is_number())
                                {
                                    let mut merged = current.clone();
                                    for axis in 0..3 {
                                        if before[axis] == after[axis] { continue; }
                                        if current[axis] != before[axis] && current[axis] != after[axis] {
                                            return invalid(format!("Concurrent edit conflict: {key}/{id}/{k}/{axis}. Your local draft was retained."));
                                        }
                                        merged[axis] = after[axis].clone();
                                    }
                                    result[i][k] = serde_json::Value::Array(merged);
                                    continue;
                                }
                            }
                            if live != old && live != new {
                                return invalid(format!("Concurrent edit conflict: {key}/{id}/{k}. Your local draft was retained."));
                            }
                            if let Some(value) = new {
                                result[i][k] = value.clone();
                            } else {
                                result[i].as_object_mut().unwrap().remove(k);
                            }
                        }
                    },
                    _=>return invalid(format!("Concurrent edit/delete conflict: {key}/{id}. Your local draft was retained.")),
                }
            }
        } else if key == "environment"
            && b[key].is_object()
            && value.is_object()
            && c[key].is_object()
        {
            for (k, v) in value.as_object().unwrap() {
                if b[key].get(k) == Some(v) {
                    continue;
                }
                if c[key].get(k) != b[key].get(k) && c[key].get(k) != Some(v) {
                    return invalid(format!(
                        "Concurrent edit conflict: environment/{k}. Your local draft was retained."
                    ));
                }
                c[key][k] = v.clone();
            }
        } else {
            if c.get(key) != b.get(key) && c.get(key) != Some(value) {
                return invalid(format!(
                    "Concurrent edit conflict: {key}. Your local draft was retained."
                ));
            }
            c[key] = value.clone();
        }
    }
    let mut doc: QuickForgeDocument = serde_json::from_value(c)?;
    doc.native = native;
    doc.workshop = workshop;
    doc.logic = logic;
    doc.native_lighting = native_lighting;
    doc.starting_profile = starting_profile;
    doc.campaign_encounters = campaign_encounters;
    quickforge::validate_portable_document(&doc)?;
    Ok(doc)
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameBinding {
    pub runtime_id: String,
    pub scenario: String,
    pub checksum: u32,
    pub tag_count: u32,
}
impl GameBinding {
    pub fn validate(&self) -> Result<()> {
        if self.runtime_id != "mccSteam"
            || self.scenario.len() > 256
            || self.tag_count == 0
            || self.tag_count > 65536
        {
            return invalid("Unsupported loaded-game binding");
        }
        crate::safe_relative(&self.scenario)?;
        Ok(())
    }
}
pub use crate::studio_session::{
    private_endpoint, private_ipv4, read_frame, write_frame, Guest, Host, Peer, View,
    MAX_FRAME_BYTES, MAX_PARTICIPANTS, PROTOCOL_VERSION,
};
/// Generated terrain/topology stays atomic within one brush. This is not a
/// merge of native BSP bytes, polygon indices or imported binary assets.
pub fn structural_targets(before: &QuickForgeDocument, after: &QuickForgeDocument) -> Vec<String> {
    let ids: BTreeSet<_> = before
        .geometry
        .iter()
        .chain(&after.geometry)
        .map(|b| b.id.clone())
        .collect();
    ids.into_iter()
        .filter(|id| {
            match (
                before.geometry.iter().find(|b| &b.id == id),
                after.geometry.iter().find(|b| &b.id == id),
            ) {
                (Some(a), Some(b)) => {
                    a.kind != b.kind || a.steps != b.steps || a.heights != b.heights
                        || a.terrain_materials != b.terrain_materials
                }
                (None, None) => false,
                _ => true,
            }
        })
        .map(|id| format!("geometry/{id}/structure"))
        .chain(crate::studio_workshop::structural_targets(
            &before.workshop,
            &after.workshop,
        ))
        .collect()
}

#[cfg(test)]
mod terrain_tests {
    use super::*;

    #[test]
    fn paint_uses_the_terrain_lease_and_merges_as_one_property() {
        let mut base = quickforge::create_arena("Shared terrain", "emptyArena").unwrap();
        let mut grass = base.materials[0].clone();
        grass.id = "grass".into();
        grass.name = "grass".into();
        base.materials.push(grass);
        let mut tile = base.geometry[0].clone();
        tile.kind = quickforge::BrushKind::Terrain;
        tile.id = "tile".into();
        tile.steps = 2;
        tile.heights = vec![0.; 9];
        base.geometry.push(tile);

        let mut painted = base.clone();
        let cells = vec!["grass".to_owned(), String::new(), String::new(), String::new()];
        painted.geometry[1].terrain_materials = cells.clone();
        assert_eq!(structural_targets(&base, &painted), vec!["geometry/tile/structure"]);
        assert_eq!(structural_targets(&painted, &base), structural_targets(&base, &painted));
        let mut peer = base.clone();
        peer.geometry[1].name = "West".into();
        assert!(structural_targets(&base, &peer).is_empty());
        let merged = merge(&base, &painted, &peer).unwrap();
        assert_eq!(merged.geometry[1].terrain_materials, cells);
        assert_eq!(merged.geometry[1].name, "West");
        assert_eq!(merge(&painted, &base, &merged).unwrap(), peer);
        peer.geometry[1].terrain_materials = cells;
        peer.geometry[1].terrain_materials.swap(0, 1);
        assert!(merge(&base, &painted, &peer).unwrap_err().to_string().contains("terrainMaterials"));
    }
}
