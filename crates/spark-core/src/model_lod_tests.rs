use super::*;

// Split one bottom face at its interior barycentric point (1/4, 1/4, 1/2).
// Its interpolated UV and the three original boundary edges stay unchanged.
fn near_wedge() -> String {
    WEDGE
        .replace("vt 0 0", "v 1 0.75 0\nvt 0 0")
        .replace("usemtl ", "vt 0.5 0.75\nusemtl ")
        .replace("f 1/1 4/4 3/3", "f 1/1 4/4 7/5\nf 4/4 3/3 7/5\nf 3/3 1/1 7/5")
}

fn paired_scene(root: &Path) -> Project {
    let mut p = scene(root);
    let far = &p.assets[0];
    let text = near_wedge();
    let imported = assets::parse_obj(&text).unwrap();
    assert!(imported.complete_uvs);
    assert_eq!(imported.materials, far.materials);
    assert_eq!(imported.mesh.indices.len(), 30);
    let path = root.join("near.obj");
    fs::write(&path, text).unwrap();
    let near = Asset {
        id: uuid::Uuid::new_v4().to_string(),
        name: "Near wedge".into(),
        kind: "obj".into(),
        sha256: maps::hash_file(&path).unwrap(),
        path,
        vertices: imported.mesh.positions.len() / 3,
        triangles: imported.mesh.indices.len() / 3,
        has_uvs: true,
        materials: imported.materials,
    };
    p.ce_scenery_materials
        .insert(near.id.clone(), p.ce_scenery_materials[&far.id].clone());
    p.ce_scenery_lods.insert(
        far.id.clone(),
        project::SceneryLod {
            near_asset_id: near.id.clone(),
            near_sha256: near.sha256.clone(),
            far_sha256: far.sha256.clone(),
            switch_pixels: 128,
        },
    );
    p.assets.push(near);
    p.validate().unwrap();
    p
}

#[test]
fn ce_lod_exports_near_and_far_with_only_far_collision() {
    let temp = tempfile::tempdir().unwrap();
    let p = paired_scene(temp.path());
    let plan = plan_ce(&p).unwrap();
    assert!(plan.needs_invader_model());
    assert_eq!((plan.models.len(), plan.document.len()), (1, 1));
    let model = &plan.models[0];
    let mut single = p.clone();
    single.ce_scenery_lods.clear();
    let far = plan_ce(&single).unwrap();
    single.scene[0].asset_id = Some(p.assets[1].id.clone());
    let near = plan_ce(&single).unwrap();
    assert_eq!(model.jms, far.models[0].jms);
    assert_ne!(model.jms, near.models[0].jms);
    let job = temp.path().join("job");
    plan.export(&job).unwrap();
    let folder = model.tag.rsplit_once('/').unwrap().0;
    let data = job.join("data").join(folder);
    assert_eq!(
        fs::read_to_string(data.join("models/base superhigh.jms")).unwrap(),
        near.models[0].jms
    );
    assert_eq!(
        fs::read_to_string(data.join("models/base high.jms")).unwrap(),
        model.jms
    );
    assert_eq!(
        fs::read_to_string(data.join("physics/base superhigh.jms")).unwrap(),
        model.jms
    );
    assert_eq!(fs::read_dir(data.join("physics")).unwrap().count(), 1);
    assert_eq!(
        model.invader_render_args(&job).unwrap(),
        ["-T", "gbxmodel", "-d", "data", "-t", "tags", folder]
    );
    for branch in ["models", "physics"] {
        let extra = data.join(branch).join("base low.jms");
        fs::write(&extra, &model.jms).unwrap();
        assert!(
            model.invader_render_args(&job).is_err(),
            "{branch} admitted an extra JMS"
        );
        fs::remove_file(extra).unwrap();
    }
    for path in [
        "models/base superhigh.jms",
        "models/base high.jms",
        "physics/base superhigh.jms",
    ] {
        let file = data.join(path);
        let original = fs::read(&file).unwrap();
        let mut altered = original.clone();
        altered[0] ^= 1;
        fs::write(&file, altered).unwrap();
        assert!(model.invader_render_args(&job).is_err(), "unverified {path}");
        fs::write(file, original).unwrap();
    }
    model.invader_render_args(&job).unwrap();
}

#[test]
fn ce_lod_both_source_pins_survive_planning_and_detect_changed_files() {
    for index in [0, 1] {
        let temp = tempfile::tempdir().unwrap();
        let mut p = paired_scene(temp.path());
        let plan = plan_ce(&p).unwrap();
        plan.verify_sources().unwrap();
        let asset = &mut p.assets[index];
        let text = fs::read_to_string(&asset.path).unwrap();
        fs::write(&asset.path, format!("{text}\n# replacement\n")).unwrap();
        assert!(plan.verify_sources().is_err(), "missed changed source {index}");
        assert!(plan_ce(&p).is_err(), "planned a stale file at {index}");
        p.assets[index].sha256 = maps::hash_file(&p.assets[index].path).unwrap();
        assert!(plan_ce(&p).is_err(), "accepted a stale pair pin at {index}");
    }
}

#[test]
fn ce_lod_rejects_a_rehashed_near_model_with_different_bounds() {
    let temp = tempfile::tempdir().unwrap();
    let mut p = paired_scene(temp.path());
    let near = &mut p.assets[1];
    fs::write(&near.path, near_wedge().replace("v 2 ", "v 3 ")).unwrap();
    near.sha256 = maps::hash_file(&near.path).unwrap();
    p.ce_scenery_lods.values_mut().next().unwrap().near_sha256 = near.sha256.clone();
    p.validate().unwrap();
    assert!(plan_ce(&p).is_err());
    p.ce_scenery_lods.clear();
    p.scene[0].asset_id = Some(p.assets[1].id.clone());
    plan_ce(&p).expect("the larger wedge alone must still be valid");
}

#[cfg(windows)]
#[test]
#[ignore = "requires the guarded workspace, SPARK_DIRECT_PLAY_HEK and SPARK_CE_INVADER"]
fn owned_ce_lod() {
    use std::sync::atomic::AtomicBool;
    let dir = |key: &str| PathBuf::from(std::env::var_os(key).expect(key));
    let invader = dir("SPARK_CE_INVADER");
    let edit = invader.join("invader-edit.exe");
    let compiler = invader.join("invader-model.exe");
    let tool = dir("SPARK_DIRECT_PLAY_HEK").join("tool.exe");
    let temp = tempfile::tempdir_in(dir("SPARK_GENERATED_ROOT")).unwrap();
    let root = temp.path();
    let p = paired_scene(root);
    let plan = plan_ce(&p).unwrap();
    let stage = root.join("tags");
    fs::create_dir_all(stage.join("objects")).unwrap();
    plan.export(root).unwrap();
    let runner = Runner {
        id: "ce-lod",
        project: &p.id,
        cancel: &AtomicBool::new(false),
        event: &|event| eprintln!("{}", event.message),
    };
    let query = |args: &[&str]| {
        let mut flags = vec!["-t".into(), "tags".into()];
        flags.extend(args.iter().map(|s| s.to_string()));
        runner.run(&edit, &flags, root, "custom-model", 25).unwrap()
    };
    query(&["-N", "objects/metal.shader_model"]);
    let prefix = crate::forge_build::halo_tool_prefix(Some("h1aEk"), root, &stage).unwrap();
    plan.compile(root, &tool, &prefix, &edit, Some(&compiler), &runner)
        .unwrap();
    plan.verify_sources().unwrap();
    let tag = &plan.models[0].tag;
    let name = format!("{tag}.gbxmodel");
    let count = |field: &str| query(&["-C", field, &name]).trim().parse::<usize>().unwrap();
    assert_eq!(count("geometries"), 2);
    let cutoff = query(&["-G", "super_high_detail_cutoff", &name]);
    assert_eq!(cutoff.trim().parse::<f32>().unwrap(), 128.0);
    let indices = ["super_high", "high", "medium", "low", "super_low"].map(|level| {
        let field = format!("regions[0].permutations[0].{level}");
        query(&["-G", &field, &name]).trim().parse::<usize>().unwrap()
    });
    assert_eq!(indices, [0, 1, 1, 1, 1]);
    let vertices = [0, 1].map(|id| count(&format!("geometries[{id}].parts[0].uncompressed_vertices")));
    assert!(
        vertices[0] > vertices[1],
        "near and far vertex counts {vertices:?}"
    );
    let collision = format!("{tag}.model_collision_geometry");
    let surfaces = query(&["-C", "nodes[0].bsps[0].surfaces", &collision])
        .trim()
        .parse::<usize>()
        .unwrap();
    // Tool may merge coplanar triangles on the wedge's three quadrilateral faces.
    assert!(
        (5..=8).contains(&surfaces),
        "unexpected wedge surface count {surfaces}"
    );
    eprintln!("CE LOD cutoff {} px, geometry {indices:?}, vertices {vertices:?}, {surfaces} collision surfaces",
        cutoff.trim());
}
