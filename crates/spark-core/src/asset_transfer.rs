//! Hash-verified copies between registered projects. No installed game path is writable.
use crate::{
    assets, invalid,
    library::{validate_local_input_path, Library},
    maps,
    project::{self, Asset, FileRevision, Project, SceneryLod},
    Result, SparkError,
};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};

pub fn copy_obj(
    lib: &Library,
    source_id: &str,
    asset_id: &str,
    target_id: &str,
) -> Result<(Project, Asset, assets::ObjImport)> {
    let (project, asset, imported, _) =
        copy_obj_with_detail(lib, source_id, asset_id, target_id, None, None)?;
    Ok((project, asset, imported))
}

struct CopyInput {
    asset: Asset,
    bytes: Vec<u8>,
    imported: assets::ObjImport,
}

fn prepare(
    lib: &Library,
    source: &Project,
    asset_id: &str,
    expected: Option<&str>,
    paired: bool,
    dir: &Path,
) -> Result<CopyInput> {
    uuid::Uuid::parse_str(asset_id)
        .map_err(|_| SparkError::Invalid("Invalid asset identity".into()))?;
    let mut matches = source.assets.iter().filter(|a| a.id == asset_id);
    let (Some(original), None) = (matches.next(), matches.next()) else {
        return invalid("Choose a unique registered model from the source map");
    };
    if original.kind != "obj"
        || !original
            .path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("obj"))
    {
        return invalid("Only registered OBJ assets can be copied by this operation");
    }
    if expected.is_some_and(|sha| sha != original.sha256) {
        return invalid(
            "Source model changed since selection. Review the current model before copying",
        );
    }
    validate_local_input_path(&original.path)?;
    crate::reject_links(&original.path)?;
    let path = fs::canonicalize(&original.path)?;
    if !lib.is_memory_first() {
        let managed = lib
            .project_dir(&source.id)?
            .join("assets")
            .join(format!("{asset_id}.obj"));
        crate::reject_links(&managed)?;
        if path != fs::canonicalize(managed)? {
            return invalid("Source OBJ must be the registered project copy");
        }
    }
    let file = fs::File::open(&path)?;
    let meta = file.metadata()?;
    if !meta.is_file() || meta.len() > 64 * 1024 * 1024 {
        return invalid("Source OBJ exceeds 64 MiB");
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.take(meta.len() + 1).read_to_end(&mut bytes)?;
    let hash = crate::hex_bytes(Sha256::digest(&bytes));
    if bytes.len() as u64 != meta.len() || hash != original.sha256 {
        return invalid("Source asset changed since import; transfer refused");
    }
    let imported = assets::parse_obj(
        std::str::from_utf8(&bytes)
            .map_err(|_| crate::SparkError::Invalid("OBJ must be UTF-8".into()))?,
    )?;
    if paired
        && (!imported.complete_uvs
            || original.vertices != imported.mesh.positions.len() / 3
            || original.vertices > 65535
            || original.triangles != imported.mesh.indices.len() / 3
            || original.materials != imported.materials
            || original.has_uvs != imported.has_uvs)
    {
        return invalid(
            "Both detail models need complete UVs and matching registered geometry and materials",
        );
    }
    let id = uuid::Uuid::new_v4().to_string();
    let asset = Asset {
        path: if lib.is_memory_first() {
            path
        } else {
            dir.join(format!("{id}.obj"))
        },
        id,
        name: original.name.clone(),
        kind: "obj".into(),
        sha256: hash,
        vertices: imported.mesh.positions.len() / 3,
        triangles: imported.mesh.indices.len() / 3,
        has_uvs: imported.has_uvs,
        materials: imported.materials.clone(),
    };
    Ok(CopyInput {
        asset,
        bytes,
        imported,
    })
}

// FileRevision::capture is bounded to 32 MiB metadata. OBJ sources may be
// larger, so retain the same identity and digest checks for the full payload.
struct Published {
    path: PathBuf,
    identity: (u64, u64),
    hash: String,
    len: u64,
}

impl Published {
    fn verify(&self) -> Result<()> {
        crate::reject_links(&self.path)?;
        if crate::storage::unique_file_identity(&self.path) != Some(self.identity)
            || fs::metadata(&self.path)?.len() != self.len
            || maps::hash_file(&self.path)? != self.hash
            || crate::storage::unique_file_identity(&self.path) != Some(self.identity)
        {
            return invalid("Transferred file changed outside Spark. External revision retained");
        }
        Ok(())
    }
}

fn publish(path: &Path, bytes: &[u8], created: &mut Vec<Published>) -> Result<()> {
    project::atomic_write_checked(path, bytes, false, Some(&FileRevision::default()))?;
    let identity = crate::storage::unique_file_identity(path)
        .ok_or_else(|| SparkError::Invalid("Cannot verify transferred file ownership".into()))?;
    let file = Published {
        path: path.to_owned(),
        identity,
        hash: crate::hex_bytes(Sha256::digest(bytes)),
        len: bytes.len() as u64,
    };
    file.verify()?;
    created.push(file);
    Ok(())
}

/// Register both inputs in one save. The caller owns the undoable placement,
/// shader bindings and detail assignment, including any unsaved source pairing.
pub fn copy_obj_with_detail(
    lib: &Library,
    source_id: &str,
    asset_id: &str,
    target_id: &str,
    expected_sha256: Option<&str>,
    detail: Option<&SceneryLod>,
) -> Result<(Project, Asset, assets::ObjImport, Option<Asset>)> {
    if source_id == target_id || lib.is_preview(target_id)? {
        return invalid("Choose a different editable target map");
    }
    let mut source = lib.get(source_id)?;
    let mut target = lib.get(target_id)?;
    if source.id != source_id || target.id != target_id {
        return invalid("Source or target project identity changed");
    }
    if let Some(pair) = detail {
        source.ce_scenery_lods.insert(asset_id.into(), pair.clone());
        source.validate_scenery_lods()?;
    }
    let dir = lib.project_dir(target_id)?.join("assets");
    let far = prepare(
        lib,
        &source,
        asset_id,
        expected_sha256,
        detail.is_some(),
        &dir,
    )?;
    let near = detail
        .map(|pair| {
            prepare(
                lib,
                &source,
                &pair.near_asset_id,
                Some(&pair.near_sha256),
                true,
                &dir,
            )
        })
        .transpose()?;
    let mut total = far.bytes.len() as u64 + near.as_ref().map_or(0, |n| n.bytes.len() as u64);
    for input in &target.assets {
        validate_local_input_path(&input.path)?;
        crate::reject_links(&input.path)?;
        total = total.saturating_add(fs::metadata(&input.path)?.len());
        if total > 128 * 1024 * 1024 {
            return invalid(
                "Transferred models would exceed the target project's 128 MiB asset budget",
            );
        }
    }
    target.assets.push(far.asset.clone());
    if let (Some(near), Some(pair)) = (&near, detail) {
        target.assets.push(near.asset.clone());
        target.ce_scenery_lods.insert(
            far.asset.id.clone(),
            SceneryLod {
                near_asset_id: near.asset.id.clone(),
                ..pair.clone()
            },
        );
        target.validate_scenery_lods()?;
        target.ce_scenery_lods.remove(&far.asset.id);
    }
    target.modified_at = chrono::Utc::now().to_rfc3339();
    target.history.push(project::HistoryEntry {
        id: uuid::Uuid::new_v4().to_string(),
        timestamp: chrono::Utc::now().to_rfc3339(),
        description: format!(
            "Copied verified OBJ {}{} from project {}",
            far.asset.name,
            if near.is_some() {
                " with near model"
            } else {
                ""
            },
            source_id
        ),
    });
    target.validate()?;
    let mut created = Vec::new();
    let save = (|| -> Result<()> {
        for input in std::iter::once(&far).chain(near.iter()) {
            if lib.is_memory_first() {
                crate::reject_links(&input.asset.path)?;
                if fs::metadata(&input.asset.path)?.len() != input.bytes.len() as u64
                    || maps::hash_file(&input.asset.path)? != input.asset.sha256
                {
                    return invalid("Source model changed during transfer");
                }
            } else {
                publish(&input.asset.path, &input.bytes, &mut created)?;
                publish(
                    &dir.join(format!("{}.mesh.json", input.asset.id)),
                    &serde_json::to_vec(&input.imported.mesh)?,
                    &mut created,
                )?;
            }
        }
        lib.save(&target, None)?;
        Ok(())
    })();
    if let Err(error) = save {
        // A descriptor can reach disk before the index commit fails. Never
        // remove its backing files or a replacement belonging to another writer.
        if !created.is_empty()
            && lib.get(target_id).is_ok_and(|p| {
                !p.assets.iter().any(|a| {
                    a.id == far.asset.id || near.as_ref().is_some_and(|n| n.asset.id == a.id)
                })
            })
        {
            for file in created.into_iter().rev() {
                file.verify()?;
                fs::remove_file(file.path)?;
            }
        }
        return Err(error);
    }
    Ok((target, far.asset, far.imported, near.map(|n| n.asset)))
}
