use spark_core::{
    asset_transfer,
    library::Library,
    maps,
    project::{self, Asset, Project, SceneryLod},
};
use std::fs;
fn setup() -> (tempfile::TempDir, Library, Project, Project, String) {
    let root = tempfile::tempdir().unwrap();
    let lib = Library::open(root.path()).unwrap();
    let mut a = Project::new("Source");
    let b = Project::new("Target");
    let id = uuid::Uuid::new_v4().to_string();
    let dir = lib.project_dir(&a.id).unwrap().join("assets");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join(format!("{id}.obj"));
    fs::write(&path, b"v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n").unwrap();
    a.assets.push(Asset {
        id: id.clone(),
        name: "Authored triangle".into(),
        kind: "obj".into(),
        sha256: maps::hash_file(&path).unwrap(),
        path,
        vertices: 3,
        triangles: 1,
        has_uvs: false,
        materials: vec![],
    });
    lib.save(&a, None).unwrap();
    lib.save(&b, None).unwrap();
    (root, lib, a, b, id)
}
#[test]
fn copies_verified_mesh_without_mutating_source_or_reusing_asset_identity() {
    let (_root, lib, a, b, id) = setup();
    let before = fs::read(&a.assets[0].path).unwrap();
    let (target, asset, parsed) = asset_transfer::copy_obj(&lib, &a.id, &id, &b.id).unwrap();
    assert_ne!(asset.id, id);
    assert_eq!(asset.sha256, a.assets[0].sha256);
    assert_eq!(parsed.mesh.indices.len(), 3);
    assert_eq!(target.assets.len(), 1);
    assert_eq!(fs::read(&a.assets[0].path).unwrap(), before);
    assert_eq!(maps::hash_file(&asset.path).unwrap(), asset.sha256);
    assert!(target.scene.is_empty());
}
#[test]
fn rejects_modified_source_unknown_identity_and_same_map_without_target_changes() {
    let (_root, lib, a, b, id) = setup();
    fs::write(&a.assets[0].path, "changed").unwrap();
    assert!(asset_transfer::copy_obj(&lib, &a.id, &id, &b.id).is_err());
    assert!(asset_transfer::copy_obj(&lib, &a.id, "../bad", &b.id).is_err());
    assert!(asset_transfer::copy_obj(&lib, &a.id, &id, &a.id).is_err());
    assert!(lib.get(&b.id).unwrap().assets.is_empty());
}

// Explicit detail settings live in the editor until Save. Only the two verified
// assets have been registered when this transfer starts.
fn detail_setup(memory: bool) -> (tempfile::TempDir, Library, Project, Project, SceneryLod) {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("library");
    let lib = if memory {
        Library::workspace(&root)
    } else {
        Library::open(&root)
    }
    .unwrap();
    let mut source = lib.create("Source").unwrap();
    let target = lib.create("Destination").unwrap();
    let dir = if memory {
        temp.path().to_path_buf()
    } else {
        lib.project_dir(&source.id).unwrap().join("assets")
    };
    for (name, extra) in [("far", ""), ("near", "f 1/1 3/3 4/4\n")] {
        let text = format!("v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nusemtl Steel trim\nf 1/1 2/2 3/3\n{extra}");
        let id = uuid::Uuid::new_v4().to_string();
        let path = dir.join(format!("{id}.obj"));
        project::atomic_write(&path, text.as_bytes(), false).unwrap();
        let parsed = spark_core::assets::parse_obj(&text).unwrap();
        source.assets.push(Asset {
            id,
            name: format!("{name}.obj"),
            kind: "obj".into(),
            sha256: maps::hash_file(&path).unwrap(),
            path,
            vertices: parsed.mesh.positions.len() / 3,
            triangles: parsed.mesh.indices.len() / 3,
            has_uvs: parsed.has_uvs,
            materials: parsed.materials,
        });
    }
    lib.save(&source, None).unwrap();
    let pair = SceneryLod {
        near_asset_id: source.assets[1].id.clone(),
        near_sha256: source.assets[1].sha256.clone(),
        far_sha256: source.assets[0].sha256.clone(),
        switch_pixels: 192,
    };
    (temp, lib, source, target, pair)
}

#[test]
fn transfers_unsaved_pair_together_without_applying_placement_or_shader_edits() {
    for memory in [false, true] {
        let (_temp, lib, source, target, pair) = detail_setup(memory);
        let (copied, far, imported, near) = asset_transfer::copy_obj_with_detail(
            &lib,
            &source.id,
            &source.assets[0].id,
            &target.id,
            Some(&pair.far_sha256),
            Some(&pair),
        )
        .unwrap();
        let near = near.unwrap();
        assert!(imported.complete_uvs);
        assert_eq!(imported.mesh.indices.len(), 3);
        assert_ne!(near.id, far.id);
        assert_eq!(copied.assets.len(), 2);
        for (new, old) in [(&far, &source.assets[0]), (&near, &source.assets[1])] {
            assert_ne!(new.id, old.id);
            assert_eq!(new.materials, old.materials);
            assert_eq!(new.triangles, old.triangles);
            assert_eq!(new.sha256, old.sha256);
            assert_eq!(maps::hash_file(&new.path).unwrap(), old.sha256);
            assert_eq!(
                fs::canonicalize(&new.path).unwrap() == fs::canonicalize(&old.path).unwrap(),
                memory
            );
            let mesh = lib
                .project_dir(&target.id)
                .unwrap()
                .join("assets")
                .join(format!("{}.mesh.json", new.id));
            assert_eq!(mesh.exists(), !memory);
        }
        let mut registered = lib.get(&target.id).unwrap();
        assert!(registered.scene.is_empty());
        assert!(registered.ce_scenery_materials.is_empty());
        assert!(registered.ce_scenery_lods.is_empty());
        assert_eq!(registered.assets.len(), 2);
        assert!(lib.get(&source.id).unwrap().ce_scenery_lods.is_empty());
        registered.ce_scenery_lods.insert(
            far.id,
            SceneryLod {
                near_asset_id: near.id,
                ..pair
            },
        );
        registered.validate().unwrap();
    }
}

#[test]
fn stale_or_changed_near_dependency_leaves_both_models_unregistered() {
    for memory in [false, true] {
        let (_temp, lib, source, target, pair) = detail_setup(memory);
        let copy = |hash: &str, detail: &SceneryLod| {
            asset_transfer::copy_obj_with_detail(
                &lib,
                &source.id,
                &source.assets[0].id,
                &target.id,
                Some(hash),
                Some(detail),
            )
        };
        assert!(copy("wrong", &pair).is_err());
        assert!(copy(
            &pair.far_sha256,
            &SceneryLod {
                near_sha256: "0".repeat(64),
                ..pair.clone()
            }
        )
        .is_err());
        fs::write(&source.assets[1].path, "modified outside Spark").unwrap();
        assert!(copy(&pair.far_sha256, &pair).is_err());
        assert!(lib.get(&target.id).unwrap().assets.is_empty());
        assert!(!lib.project_dir(&target.id).unwrap().join("assets").exists());
    }
}

#[test]
fn refused_descriptor_save_retires_both_new_payloads_and_preserves_existing_files() {
    let (_temp, lib, source, target, pair) = detail_setup(false);
    let root = lib.project_dir(&target.id).unwrap();
    let assets = root.join("assets");
    fs::create_dir_all(&assets).unwrap();
    fs::write(assets.join("existing.obj"), "keep").unwrap();
    let backup = project::project_recovery_path(&root.join("project.gsproject")).unwrap();
    project::atomic_write(&backup, b"invalid recovery", false).unwrap();
    let result = asset_transfer::copy_obj_with_detail(
        &lib,
        &source.id,
        &source.assets[0].id,
        &target.id,
        Some(&pair.far_sha256),
        Some(&pair),
    );
    assert!(result.unwrap_err().to_string().contains("recovery"));
    assert!(lib.get(&target.id).unwrap().assets.is_empty());
    assert_eq!(fs::read_dir(&assets).unwrap().count(), 1);
    assert_eq!(
        fs::read_to_string(assets.join("existing.obj")).unwrap(),
        "keep"
    );
}
