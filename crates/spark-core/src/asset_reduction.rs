//! A simplifier may propose topology only. Reconstruct all attributes from the
//! registered, hash-pinned source, then validate the exact OBJ we will preserve.
use crate::{
    assets, invalid,
    library::Library,
    model_build,
    project::{Asset, Project},
    Result, SparkError,
};

use std::{
    collections::{HashMap, HashSet},
    fmt::Write,
    fs,
    path::Path,
};

fn reduced_obj(
    source: &assets::ObjImport,
    indices: &[u32],
    part_counts: &[usize],
) -> Result<(String, assets::ObjImport)> {
    let mesh = &source.mesh;
    if !source.complete_uvs {
        return invalid("Simplification requires texture coordinates on every source corner");
    }
    if indices.is_empty()
        || indices.len() > 4096 * 3
        || indices.len() >= mesh.indices.len()
        || part_counts.len() != mesh.parts.len()
    {
        return invalid(
            "Reduce the OBJ to fewer triangles, at most 4096, keeping every material group",
        );
    }

    let mut vertices = String::new();
    let mut faces = String::new();
    let mut remap = HashMap::new();
    let mut remaining = indices;
    for (part, &count) in mesh.parts.iter().zip(part_counts) {
        if count == 0 || count % 3 != 0 || count > part.index_count || count > remaining.len() {
            return invalid("Invalid reduced triangle count for an OBJ material group");
        }
        let (selected, rest) = remaining.split_at(count);
        remaining = rest;
        // Bound the lookup to the reduced size even on large source meshes.
        let mut missing: HashSet<_> = selected.iter().copied().collect();
        for id in &mesh.indices[part.index_start..part.index_start + part.index_count] {
            missing.remove(id);
            if missing.is_empty() {
                break;
            }
        }
        if !missing.is_empty() {
            return invalid("Reduced face references a vertex outside its source material group");
        }
        if part.name.contains(char::is_control)
            || part.name.contains('#')
            || part.name.ends_with('\\')
        {
            return invalid("Rename the unsafe OBJ material before simplifying");
        }
        writeln!(faces, "usemtl {}", part.name).unwrap();
        for triangle in selected.chunks_exact(3) {
            faces.push('f');
            for &id in triangle {
                // The parsed vertex identity includes the UV and normal seams.
                let next = remap.len() + 1;
                let n = *remap.entry(id).or_insert_with(|| {
                    let i = id as usize;
                    let p = &mesh.positions[3 * i..];
                    let uv = &mesh.uvs[2 * i..];
                    let normal = &mesh.normals[3 * i..];
                    writeln!(vertices, "v {} {} {}", p[0], p[1], p[2]).unwrap();
                    writeln!(vertices, "vt {} {}", uv[0], uv[1]).unwrap();
                    writeln!(vertices, "vn {} {} {}", normal[0], normal[1], normal[2]).unwrap();
                    next
                });
                write!(faces, " {n}/{n}/{n}").unwrap();
            }
            faces.push('\n');
        }
    }
    if !remaining.is_empty() {
        return invalid("Reduced indices exceed the declared OBJ groups");
    }
    vertices.push_str(&faces);
    let imported = assets::parse_obj(&vertices)?;
    model_build::checked_shape(&imported, [1.; 3], [0.; 3], "Reduced OBJ")?;
    Ok((vertices, imported))
}

/// Register a second library asset. The editor owns the undoable placement swap.
pub fn reduce_obj(
    lib: &Library,
    project_id: &str,
    asset_id: &str,
    expected_sha256: &str,
    indices: Vec<u32>,
    part_counts: Vec<usize>,
) -> Result<(Project, Asset, assets::ObjImport)> {
    uuid::Uuid::parse_str(asset_id).map_err(|_| SparkError::Invalid("Invalid asset ID".into()))?;
    let p = lib.get(project_id)?;
    let original =
        p.assets.iter().find(|a| a.id == asset_id).ok_or_else(|| {
            SparkError::Invalid("Save the source OBJ in this project first".into())
        })?;
    if original.sha256 != expected_sha256 || lib.is_preview(project_id)? {
        return invalid("Open the editable project and review the current source OBJ first");
    }
    let dir = lib.project_dir(project_id)?.join("assets");
    if lib.is_memory_first() {
        crate::library::validate_local_input_path(&original.path)?;
    } else {
        let expected = dir.join(format!("{asset_id}.obj"));
        crate::reject_links(&expected)?;
        crate::reject_links(&original.path)?;
        if fs::canonicalize(&original.path)? != fs::canonicalize(expected)? {
            return invalid("The original OBJ must be the registered project copy");
        }
    }
    let original_text=model_build::read_source_text(original)?;
    let source=assets::parse_obj(&original_text)?;
    let (mut text, mut imported)=reduced_obj(&source, &indices, &part_counts)?;
    let mut slots=String::new();
    for name in &imported.materials {
        if let Some(id)=source.mesh.artwork_materials.get(name) {
            writeln!(slots,"# CE texture {id} {name}").unwrap();
        }
    }
    text.insert_str(0,&slots);
    if let Some(impact)=&source.mesh.artwork_impact {text.insert_str(0,&format!("# CE impact {impact}\n"));}
    if let Some(origin)=&source.mesh.transfer_origin {text.insert_str(0,origin);}
    if source.mesh.artwork_sha256.is_some() {
        let (prefix,_)=original_text.split_once("# end-spark-dds").ok_or_else(||crate::SparkError::Invalid("Missing model artwork boundary".into()))?;
        text.insert_str(0,&format!("{prefix}# end-spark-dds\n"));
    }
    if let Some((_, block))=assets::split_collision(&original_text) {
        text.push_str(assets::COLLISION_MARKER);
        text.push_str(block);
    }
    if source.collision.is_some() || source.mesh.artwork_sha256.is_some() {
        imported=assets::parse_obj(&text)?;
    }
    let name = format!(
        "{} reduced.obj",
        Path::new(&original.name)
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
    );
    crate::asset_sources::store_obj(lib, p, name, text.as_bytes(), imported, None, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project;

    // Outward tetrahedron, base split into three triangles. Tuple 2 is the
    // omitted center. Tuple 4 belongs only to Side.
    const SOURCE: &str = "v 0 0 0
v 1 0 0
v 0 1 0
v 0 0 1
v 0.25 0.25 0
vt 0 0
vt 1 0
vt 0 1
vt 0.5 0.5
vt 0.25 0.25
usemtl Base
f 1/1 3/3 5/5
f 3/3 2/2 5/5
f 2/2 1/1 5/5
usemtl Side
f 1/1 2/2 4/4
f 1/1 4/4 3/3
f 2/2 3/3 4/4
";
    const KEEP: [u32; 12] = [0, 1, 3, 0, 3, 4, 0, 4, 1, 3, 1, 4];

    #[test]
    fn preserves_corner_attributes_and_rejects_invalid_topology() -> Result<()> {
        let source = assets::parse_obj(SOURCE)?;
        let (_, reduced) = reduced_obj(&source, &KEEP, &[3, 9])?;
        assert_eq!(reduced.materials, source.materials);
        assert!(reduced.complete_uvs);
        for (before, &after) in KEEP.into_iter().zip(&reduced.mesh.indices) {
            let (i, j) = (before as usize, after as usize);
            assert_eq!(
                source.mesh.positions[i * 3..i * 3 + 3],
                reduced.mesh.positions[j * 3..j * 3 + 3]
            );
            assert_eq!(
                source.mesh.normals[i * 3..i * 3 + 3],
                reduced.mesh.normals[j * 3..j * 3 + 3]
            );
            assert_eq!(
                source.mesh.uvs[i * 2..i * 2 + 2],
                reduced.mesh.uvs[j * 2..j * 2 + 2]
            );
        }
        for counts in [&[3, 6][..], &[3, usize::MAX], &[0, 12], &[4, 8], &[12]] {
            assert!(reduced_obj(&source, &KEEP, counts).is_err());
        }
        for bad in [4, u32::MAX, 1] {
            let mut changed = KEEP;
            changed[0] = bad;
            assert!(reduced_obj(&source, &changed, &[3, 9]).is_err());
        }
        assert!(reduced_obj(&source, &KEEP[..9], &[3, 6]).is_err());
        assert!(reduced_obj(&source, &source.mesh.indices, &[9, 9]).is_err());
        let partial = assets::parse_obj(&SOURCE.replace("5/5", "5"))?;
        assert!(reduced_obj(&partial, &KEEP, &[3, 9]).is_err());
        Ok(())
    }

    #[test]
    fn registration_preserves_original_and_reopens_both_assets() -> Result<()> {
        for memory_first in [true, false] {
            let temp = tempfile::tempdir()?;
            let root = temp.path().join("library");
            let lib = if memory_first {
                Library::workspace(&root)?
            } else {
                Library::open(&root)?
            };
            let mut p = lib.create("Reduced scenery")?;
            let id = uuid::Uuid::new_v4().to_string();
            let dir = lib.project_dir(&p.id)?.join("assets");
            let path = if memory_first {
                temp.path().join("source.obj")
            } else {
                dir.join(format!("{id}.obj"))
            };
            project::atomic_write(&path, SOURCE.as_bytes(), false)?;
            let hash = crate::maps::hash_file(&path)?;
            p.assets.push(Asset {
                id: id.clone(),
                name: "source.obj".into(),
                kind: "obj".into(),
                path: path.clone(),
                sha256: hash.clone(),
                vertices: 5,
                triangles: 6,
                has_uvs: true,
                materials: vec!["Base".into(), "Side".into()],
            });
            p.scene.push(crate::maps::SceneObject {
                id: format!("asset-{}", uuid::Uuid::new_v4()),
                name: "Original".into(),
                kind: "Workshop mesh".into(),
                asset_id: Some(id.clone()),
                tag_id: None,
                position: [0.; 3],
                rotation: [0.; 3],
                scale: [1.; 3],
                visible: true,
                source_offset: None,
                rotation_offset: None,
                source_model: None,
            });
            lib.save(&p, None)?;
            if memory_first {
                lib.save_explicit(&p, None)?;
            }
            let reduce =
                |expected: &str| reduce_obj(&lib, &p.id, &id, expected, KEEP.to_vec(), vec![3, 9]);
            assert!(reduce("stale").is_err());
            fs::write(&path, "# replaced")?;
            assert!(reduce(&hash).is_err());
            fs::write(&path, SOURCE)?;
            assert_eq!(lib.get(&p.id)?.assets.len(), 1);
            let (updated, copy, _) = reduce(&hash)?;
            assert_ne!(copy.id, id);
            assert_eq!(copy.triangles, 4);
            assert_eq!(lib.get(&p.id)?.assets.len(), 2);
            assert_eq!(
                dir.join(format!("{}.mesh.json", copy.id)).exists(),
                !memory_first
            );
            if memory_first {
                assert_eq!(lib.saved_project(&p.id)?.assets.len(), 1);
                lib.save_explicit(&updated, None)?;
            }
            drop(lib);
            let reopened = Library::workspace(&root)?.get(&p.id)?;
            assert_eq!(reopened.assets.len(), 2);
            assert_eq!(reopened.scene.len(), 1);
            assert_eq!(reopened.scene[0].asset_id.as_ref(), Some(&id));
            assert_eq!(fs::read_to_string(&reopened.assets[0].path)?, SOURCE);
            assert_eq!(reopened.assets[1].id, copy.id);
            for asset in &reopened.assets {
                model_build::read_source(asset)?;
            }
        }
        Ok(())
    }
}
