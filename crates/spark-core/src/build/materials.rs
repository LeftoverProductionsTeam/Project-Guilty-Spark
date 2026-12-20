//! Native bitmap references for matching CE source builds. A cache datum is
//! meaningful only in its own map. Invader consumes paths and allocates new
//! datums when compiling, so both source and output checks use tag identity.
use super::*;
use std::collections::{BTreeMap, BTreeSet};

fn identity(value: &str) -> String {
    value.replace('\\', "/").to_ascii_lowercase()
}

fn relative(tag: &maps::Tag) -> Result<String> {
    let path = identity(&format!(
        "{}.{}",
        tag.path,
        crate::tag_exchange::extension(&tag.class)?
    ));
    crate::native_staging::admitted_relative(&path)?;
    if path.starts_with('-') || path.trim() != path || path.chars().any(char::is_control) {
        return invalid("Invalid CE material tag path");
    }
    Ok(path)
}

// Invader HEK shader definitions. Never pass a project-supplied field name
// through to invader-edit. Extended Chicago uses the same first nonempty
// array as maps::chicago_bitmap_references.
fn slot(class: &str, key: &str, four_stage: bool) -> Option<String> {
    Some(
        match (class, key) {
            ("senv" | "soso" | "swat", "shader-base-bitmap") => "base_map",
            ("sgla", "shader-base-bitmap") => "diffuse_map",
            ("sgla", "shader-primary-detail-bitmap") => "diffuse_detail_map",
            ("sgla" | "senv", "shader-bump-bitmap") => "bump_map",
            ("soso", "shader-multipurpose-bitmap") => "multipurpose_map",
            ("soso", "shader-primary-detail-bitmap") => "detail_map",
            ("senv", "shader-primary-detail-bitmap") => "primary_detail_map",
            ("senv", "shader-secondary-detail-bitmap") => "secondary_detail_map",
            ("senv", "shader-micro-detail-bitmap") => "micro_detail_map",
            ("sotr" | "schi" | "scex", _) => {
                let index = match key {
                    "shader-base-bitmap" => 0,
                    "shader-layer-1-bitmap" => 1,
                    "shader-layer-2-bitmap" => 2,
                    "shader-layer-3-bitmap" => 3,
                    _ => return None,
                };
                let array = match class {
                    "scex" if four_stage => "maps_4_stage",
                    "scex" => "maps_2_stage",
                    _ => "maps",
                };
                return Some(format!("{array}[{index}].map"));
            }
            _ => return None,
        }
        .into(),
    )
}

pub(super) struct Change<'a> {
    shader: &'a maps::Tag,
    key: &'a str,
    before: String,
    after: String,
}

#[derive(Default)]
pub(super) struct Materials<'a>(BTreeMap<String, Vec<Change<'a>>>);

fn bitmap<'a>(map: &'a MapInspection, id: &serde_json::Value) -> Result<&'a maps::Tag> {
    let tag = id
        .as_u64()
        .and_then(|v| u32::try_from(v).ok())
        .and_then(|datum| {
            map.tags
                .get((datum & 0xffff) as usize)
                .filter(|t| t.id == datum)
                .or_else(|| map.tags.iter().find(|t| t.id == datum))
        })
        .filter(|tag| tag.class == "bitm")
        .ok_or_else(|| {
            SparkError::Invalid("Choose a bitmap from this map before rebuilding".into())
        })?;
    Ok(tag)
}

impl<'a> Materials<'a> {
    pub(super) fn add(
        &mut self,
        map: &MapInspection,
        shader: &'a maps::Tag,
        field: &'a maps::TagField,
        value: &serde_json::Value,
    ) -> Result<()> {
        if map.header.version != 609
            || field.target_class.as_deref() != Some("bitm")
            || slot(&shader.class, &field.key, true).is_none()
        {
            return invalid(format!("{} in {} requires a matching native tag edit. This CE build supports texture swaps from the same Custom Edition map.", field.label, shader.path));
        }
        let before = relative(bitmap(map, &field.value)?)?;
        let after = relative(bitmap(map, value)?)?;
        let changes = self.0.entry(relative(shader)?).or_default();
        if changes
            .iter()
            .any(|c| c.shader.id != shader.id || c.key == field.key)
        {
            return invalid(format!(
                "Ambiguous edits to {}. Choose one texture for each layer.",
                shader.path
            ));
        }
        changes.push(Change {
            shader,
            key: &field.key,
            before,
            after,
        });
        Ok(())
    }

    pub(super) fn select(&self, base: &Path, selected: &mut BTreeSet<String>) -> Result<()> {
        for (shader, changes) in &self.0 {
            if !selected.contains(shader) {
                return invalid(format!(
                    "The selected scenario does not use {shader}. Choose matching editable tags."
                ));
            }
            // Bitmap tags are leaves. Reuse the staged copy when already present.
            for change in changes {
                let file = base.join(crate::native_staging::admitted_relative(&change.after)?);
                crate::reject_links(&file)?;
                if !file.is_file() {
                    return invalid(format!(
                        "Restore {} in your editable tags folder to build {shader}.",
                        change.after
                    ));
                }
                selected.insert(change.after.clone());
            }
        }
        Ok(())
    }

    pub(super) fn stage(&self, mut run: impl FnMut(Vec<String>) -> Result<String>) -> Result<()> {
        for (shader, changes) in &self.0 {
            let four_stage = if changes[0].shader.class == "scex" {
                let count = run(vec!["-C".into(), "maps_4_stage".into(), shader.clone()])?;
                count.trim().parse::<usize>().map_err(|_| {
                    SparkError::Invalid(format!(
                        "Cannot identify the active texture layers in {shader}"
                    ))
                })? > 0
            } else {
                false
            };
            let mut read = Vec::new();
            let mut keys = Vec::new();
            for change in changes {
                let key = slot(&change.shader.class, change.key, four_stage)
                    .ok_or_else(|| SparkError::Invalid("Unsupported shader layer".into()))?;
                read.extend(["-G".into(), key.clone()]);
                keys.push(key);
            }
            read.push(shader.clone());
            let baseline = run(read.clone())?;
            let mut values = baseline.lines();
            let mut write = Vec::new();
            for (change, key) in changes.iter().zip(keys) {
                let value = identity(values.next().unwrap_or_default().trim());
                if value == change.after {
                    continue;
                }
                if value != change.before {
                    return invalid(format!("{} in {shader} differs from the map. Expected {}, found {value}. Select matching tags or restore that texture.", key, change.before));
                }
                write.extend(["-S".into(), key, change.after.clone()]);
            }
            if values.next().is_some() {
                return invalid(format!("Ambiguous source texture values in {shader}"));
            }
            if !write.is_empty() {
                write.push(shader.clone());
                run(write)?;
                let verified = run(read)?;
                if !verified
                    .lines()
                    .map(|v| identity(v.trim()))
                    .eq(changes.iter().map(|c| c.after.clone()))
                {
                    return invalid(format!(
                        "Could not verify the staged textures in {shader}. No map was published."
                    ));
                }
            }
        }
        Ok(())
    }

    pub(super) fn verify(&self, compiled: &MapInspection, output: &Path) -> Result<()> {
        if self.0.is_empty() {
            return Ok(());
        }
        let (header, bytes, sha) = maps::read_cache_snapshot(output)?;
        if sha != compiled.sha256 {
            return invalid("Map changed during material verification");
        }
        let mut checked = BTreeSet::new();
        let mut found = BTreeSet::new();
        for tag in &compiled.tags {
            if !matches!(
                tag.class.as_str(),
                "soso" | "senv" | "sgla" | "swat" | "sotr" | "schi" | "scex"
            ) {
                continue;
            }
            let path = identity(&format!(
                "{}.{}",
                tag.path,
                crate::tag_exchange::extension(&tag.class)?
            ));
            let Some(changes) = self.0.get(&path) else {
                continue;
            };
            if !found.insert(path.clone()) {
                return invalid(format!("Duplicate compiled material {path}"));
            }
            for change in changes {
                let field = tag
                    .fields
                    .iter()
                    .find(|f| f.key == change.key && f.target_class.as_deref() == Some("bitm"))
                    .ok_or_else(|| {
                        SparkError::Invalid(format!(
                            "Missing compiled layer {} in {path}",
                            change.key
                        ))
                    })?;
                let target = bitmap(compiled, &field.value)?;
                let actual = relative(target)?;
                if actual != change.after {
                    return invalid(format!(
                        "{} in {path} compiled with {actual} instead of {}",
                        field.label, change.after
                    ));
                }
                if checked.insert(target.id) {
                    let offset = target.data_offset.ok_or_else(|| {
                        SparkError::Invalid(format!("Missing embedded artwork for {actual}"))
                    })?;
                    crate::bitmap_preview::validate_shader_bitmap(&bytes, &header, offset)
                        .map_err(|e| {
                            SparkError::Invalid(format!(
                                "Choose a compatible 2D texture for {path}. {actual}: {e}"
                            ))
                        })?;
                }
            }
        }
        if let Some(missing) = self.0.keys().find(|p| !found.contains(*p)) {
            return invalid(format!("Missing compiled material {missing}"));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_supported_native_layers_only() {
        for (class, key, native) in [
            ("soso", "shader-base-bitmap", "base_map"),
            ("soso", "shader-primary-detail-bitmap", "detail_map"),
            ("soso", "shader-multipurpose-bitmap", "multipurpose_map"),
            ("sgla", "shader-base-bitmap", "diffuse_map"),
            ("sgla", "shader-primary-detail-bitmap", "diffuse_detail_map"),
            ("sgla", "shader-bump-bitmap", "bump_map"),
            ("senv", "shader-bump-bitmap", "bump_map"),
            ("swat", "shader-base-bitmap", "base_map"),
            ("senv", "shader-primary-detail-bitmap", "primary_detail_map"),
            (
                "senv",
                "shader-secondary-detail-bitmap",
                "secondary_detail_map",
            ),
            ("senv", "shader-micro-detail-bitmap", "micro_detail_map"),
            ("schi", "shader-base-bitmap", "maps[0].map"),
            ("sotr", "shader-layer-3-bitmap", "maps[3].map"),
            ("scex", "shader-layer-1-bitmap", "maps_4_stage[1].map"),
        ] {
            assert_eq!(slot(class, key, true).as_deref(), Some(native));
        }
        assert_eq!(
            slot("scex", "shader-base-bitmap", false).unwrap(),
            "maps_2_stage[0].map"
        );
        assert!(slot("weap", "shader-base-bitmap", true).is_none());
        assert!(slot("soso", "shader-layer-1-bitmap", true).is_none());
        assert!(slot("schi", "shader-layer-4-bitmap", true).is_none());
    }

    #[test]
    fn verifies_all_layers_before_any_write_and_checks_source_again_afterwards() {
        let shader = maps::Tag {
            id: 1,
            index: 0,
            class: "soso".into(),
            path: "paint".into(),
            data_offset: Some(0),
            external: false,
            fields: vec![],
            references: vec![],
            primary_bitmap_status: None,
            shader_preview: None,
        };
        let mut materials = Materials::default();
        materials.0.insert(
            "paint.shader_model".into(),
            vec![
                Change {
                    shader: &shader,
                    key: "shader-base-bitmap",
                    before: "a/paint.bitmap".into(),
                    after: "b/paint.bitmap".into(),
                },
                Change {
                    shader: &shader,
                    key: "shader-multipurpose-bitmap",
                    before: "a/mask.bitmap".into(),
                    after: "b/mask.bitmap".into(),
                },
            ],
        );
        let before = "A\\Paint.bitmap\nA\\Mask.bitmap\n";
        let after = "B\\Paint.bitmap\nB\\Mask.bitmap\n";
        for stale in [
            "a/paint.bitmap\nconflict.bitmap",
            "a/paint.bitmap",
            "a/paint.bitmap\na/mask.bitmap\nextra",
        ] {
            assert!(materials
                .stage(|args| {
                    assert_eq!(args[0], "-G");
                    Ok(stale.into())
                })
                .is_err());
        }
        materials
            .stage(|args| {
                assert_eq!(args[0], "-G");
                Ok(after.into())
            })
            .unwrap();
        for (readback, ok) in [(before, false), (after, true)] {
            let mut calls = 0;
            let result = materials.stage(|args| {
                calls += 1;
                match calls {
                    1 => Ok(before.into()),
                    2 => {
                        assert_eq!(
                            args,
                            [
                                "-S",
                                "base_map",
                                "b/paint.bitmap",
                                "-S",
                                "multipurpose_map",
                                "b/mask.bitmap",
                                "paint.shader_model"
                            ]
                        );
                        Ok(String::new())
                    }
                    3 => Ok(readback.into()),
                    _ => panic!(),
                }
            });
            assert_eq!(calls, 3);
            assert_eq!(result.is_ok(), ok);
        }
    }
}
