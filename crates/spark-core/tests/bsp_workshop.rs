use spark_core::{bsp_workshop as w, quickforge as q};
#[test]
fn world_sized_uvs_tile_when_scaled_and_legacy_local_layout_stays_unchanged() {
    let mut doc = w::example().unwrap();
    let source = doc.workshop.as_ref().unwrap().brushes[0].clone();
    doc.workshop.as_mut().unwrap().brushes = vec![source];
    doc.spawns[2].position = [5., -4., 0.1];
    doc.spawns[3].position = [5., 4., 0.1];
    doc.workshop.as_mut().unwrap().brushes[0].scale = [2., 3., 1.];
    let legacy_json = serde_json::to_vec(&doc).unwrap();
    assert!(!String::from_utf8_lossy(&legacy_json).contains("worldUv"));
    let legacy = q::preview_mesh(&doc).unwrap();
    doc.workshop.as_mut().unwrap().brushes[0].world_uv = true;
    let world = q::preview_mesh(&doc).unwrap();
    assert_eq!(world.positions, legacy.positions);
    assert_eq!(world.normals, legacy.normals);
    for part in world.parts.iter().filter(|p| p.face_id.as_deref() == Some("face-0")) {
        for index in &world.indices[part.index_start as usize..(part.index_start + part.index_count) as usize] {
            let i = *index as usize;
            assert!((world.uvs[i * 2] - world.positions[i * 3]).abs() < 0.0001);
            assert!((world.uvs[i * 2 + 1] - world.positions[i * 3 + 1]).abs() < 0.0001);
        }
    }
    assert_ne!(world.uvs, legacy.uvs);
    assert_ne!(q::export_jms(&doc).unwrap(), q::export_jms(&serde_json::from_slice(&legacy_json).unwrap()).unwrap());
    doc.workshop.as_mut().unwrap().brushes[0].world_uv = false;
    assert_eq!(serde_json::to_vec(&doc).unwrap(), legacy_json);
    assert_eq!(serde_json::to_vec(&q::preview_mesh(&doc).unwrap()).unwrap(), serde_json::to_vec(&legacy).unwrap());
}
#[test]
fn two_rooms_corridor_and_ramp_export_closed_inward_structure_with_exact_faces() {
    let d = w::example().unwrap();
    let r = q::validate(&d).unwrap();
    assert!(r.valid, "{:?}", r.issues);
    let m = q::preview_mesh(&d).unwrap();
    assert!(r.triangles > 40);
    assert!(m.parts.iter().all(|p| p.face_id.is_some()));
    for id in ["room-a", "room-b", "corridor", "ramp"] {
        assert!(m.parts.iter().any(|p| p.brush_id == id), "{id}");
    }
    let j = q::export_jms(&d).unwrap();
    assert!(j.starts_with("8200\n"));
    let round: q::QuickForgeDocument =
        serde_json::from_slice(&serde_json::to_vec(&d).unwrap()).unwrap();
    assert_eq!(round, d);
    assert_eq!(j, q::export_jms(&round).unwrap());
    assert_eq!(r.source_sha256, q::validate(&round).unwrap().source_sha256);
    let volume: m64::Number = m
        .indices
        .chunks_exact(3)
        .map(|t| {
            let p = t.map_array(&m.positions);
            dot(p[0], cross(p[1], p[2])) / 6.
        })
        .sum();
    assert!(volume < -1000.);
}
// Small independent arithmetic avoids using the Workshop's triangulation code as
// its own normal-orientation oracle.
mod m64 {
    pub type Number = f64;
}
trait Points {
    fn map_array(&self, p: &[f32]) -> [[f64; 3]; 3];
}
impl Points for [u32] {
    fn map_array(&self, p: &[f32]) -> [[f64; 3]; 3] {
        std::array::from_fn(|i| std::array::from_fn(|k| p[self[i] as usize * 3 + k] as f64))
    }
}
fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    (0..3).map(|k| a[k] * b[k]).sum()
}
fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
#[test]
fn rejects_corrupt_topology_nonfinite_short_edges_bad_material_and_unsafe_spawn() {
    let d = w::example().unwrap();
    for corrupt in 0..9 {
        let mut bad = d.clone();
        let b = &mut bad.workshop.as_mut().unwrap().brushes[0];
        match corrupt {
            0 => {
                b.faces.remove(0);
            }
            1 => b.faces[0].vertices.reverse(),
            2 => b.vertices[0][0] = f64::NAN,
            3 => b.faces[0].vertices[0] = 999,
            4 => b.faces[0].material_id = "missing".into(),
            5 => b.faces[0].uv_scale[0] = 0.,
            6 => b.vertices[0] = b.vertices[1],
            8 => b.id = "start-0".into(),
            _ => b.vertices[0][0] += 0.5,
        }
        assert!(q::validate(&bad).is_err(), "corruption {corrupt}");
        assert_eq!(
            q::export_jms(&d).unwrap(),
            q::export_jms(&d.clone()).unwrap()
        );
    }
    let mut bad = d.clone();
    bad.spawns[0].position = [100., 100., 0.1];
    assert!(!q::validate(&bad).unwrap().valid);
    let mut bad = d;
    bad.geometry.push(
        q::create_arena("old", "smallIndoorArena")
            .unwrap()
            .geometry
            .remove(0),
    );
    assert!(q::validate_document(&bad).is_err());
}
#[test]
fn authored_portal_seals_actual_corridor_and_invalid_plane_never_exports() {
    let mut d = w::example().unwrap();
    d.materials.push(q::ForgeMaterial {
        id: "portal".into(),
        name: "+exactportal".into(),
        shader_path: None,
        color: [0., 1., 1.],
    });
    d.workshop.as_mut().unwrap().portals.push(w::Portal {
        fit: None,
        id: "door-a".into(),
        material_id: "portal".into(),
        points: vec![[8., -2., 0.], [8., 2., 0.], [8., 2., 3.], [8., -2., 3.]],
    });
    assert!(q::validate(&d).unwrap().valid);
    assert!(q::export_jms(&d).unwrap().contains("+exactportal"));
    let mut clipped = d.clone();
    clipped.workshop.as_mut().unwrap().brushes.push(w::box_brush(
        "short-obstruction", "solid", [7.8, 0.3, -0.1], [8.2, 0.55, 0.5], "surface",
    ));
    let error = q::export_jms(&clipped).unwrap_err();
    assert!(error.to_string().contains("unsealed edge"), "{error}");
    let original_jms = q::export_jms(&d).unwrap();
    for (start, end) in [(7.8, 8.2), (8., 8.2)] {
        let mut blocked = d.clone();
        blocked.workshop.as_mut().unwrap().brushes.push(w::box_brush(
            "interior-obstruction", "solid", [start, -0.3, 0.9], [end, 0.3, 1.6], "surface",
        ));
        let preview_error = q::preview_mesh(&blocked).unwrap_err();
        let export_error = q::export_jms(&blocked).unwrap_err();
        for error in [preview_error, export_error] {
            assert!(error.to_string().contains("inside its opening"), "{error}");
        }
    }
    let mut nearby = d.clone();
    nearby.workshop.as_mut().unwrap().brushes.push(w::box_brush(
        "nearby-structure", "solid", [8.1, -0.3, 0.9], [8.3, 0.3, 1.6], "surface",
    ));
    assert!(q::preview_mesh(&nearby).is_ok());
    assert_eq!(q::export_jms(&d).unwrap(), original_jms);
    d.workshop.as_mut().unwrap().portals[0].points[0][1] = -1.9;
    assert!(q::export_jms(&d).is_err());
}
#[test]
fn fractional_workshop_coordinates_survive_exact_source_export() {
    let mut doc = w::example().unwrap();
    doc.workshop.as_mut().unwrap().brushes[0].scale[0] = 1.8371173070873839;
    let temp = tempfile::tempdir().unwrap();
    let export = q::export_sources(&doc, &temp.path().join("fractional")).unwrap();
    let saved = std::fs::read(&export.document_path).unwrap();
    assert_eq!(serde_json::from_slice::<q::QuickForgeDocument>(&saved).unwrap(), doc);
    assert_eq!(std::fs::read_to_string(export.jms_path).unwrap(), q::export_jms(&doc).unwrap());
}

#[test]
fn edits_change_identity_failed_export_preserves_previous_good_and_legacy_shape() {
    let temp = tempfile::tempdir().unwrap();
    let d = w::example().unwrap();
    let good = q::export_sources(&d, &temp.path().join("good")).unwrap();
    let bytes = std::fs::read(&good.jms_path).unwrap();
    let mut bad = d.clone();
    bad.workshop.as_mut().unwrap().brushes[0].faces[0]
        .vertices
        .reverse();
    assert!(q::export_sources(&bad, &temp.path().join("bad")).is_err());
    assert!(!temp.path().join("bad").exists());
    assert_eq!(std::fs::read(good.jms_path).unwrap(), bytes);
    let mut edit = d.clone();
    edit.workshop.as_mut().unwrap().brushes[0].faces[0].uv_scale = [2., 3.];
    assert_ne!(
        q::validate(&d).unwrap().source_sha256,
        q::validate(&edit).unwrap().source_sha256
    );
    let legacy = q::create_arena("old", "smallIndoorArena").unwrap();
    assert!(!serde_json::to_string(&legacy).unwrap().contains("workshop"));
    assert!(!serde_json::to_string(&q::preview_mesh(&legacy).unwrap())
        .unwrap()
        .contains("faceId"));
}
#[test]
fn sky_seals_world_and_disconnected_drafts_never_export_as_valid_structure() {
    let mut d = w::example().unwrap();
    d.materials.push(q::ForgeMaterial {
        id: "sky".into(),
        name: "+sky".into(),
        shader_path: None,
        color: [0.2, 0.4, 0.8],
    });
    d.workshop.as_mut().unwrap().brushes[0].faces[1].material_id = "sky".into();
    assert!(q::validate(&d).unwrap().valid);
    assert!(q::export_jms(&d).unwrap().contains("+sky"));
    d.workshop.as_mut().unwrap().brushes[2].position[0] += 30.;
    let report = q::validate(&d).unwrap();
    assert!(!report.valid);
    assert!(report
        .issues
        .iter()
        .any(|i| i.code == "WORKSHOP_DISCONNECTED"));
    assert_eq!(report.closed_components, 2);
    assert!(q::export_jms(&d).is_err());
}
#[test]
fn enclosed_solids_keep_collision_without_counting_as_disconnected_rooms() {
    let mut doc = w::example().unwrap();
    let obstacle = w::box_brush("boulder", "solid", [25., 1., 1.], [27., 3., 3.], "surface");
    doc.workshop.as_mut().unwrap().brushes.push(obstacle);
    let report = q::validate(&doc).unwrap();
    assert!(report.valid, "{:?}", report.issues);
    assert_eq!(report.closed_components, 2);
    let mesh = q::preview_mesh(&doc).unwrap();
    assert_eq!(mesh.parts.iter().filter(|part| part.brush_id == "boulder").count(), 12);
    assert!(q::export_jms(&doc).is_ok());

    let pocket = w::box_brush("enclosed-air", "cut", [25.5, 1.5, 1.5], [26.5, 2.5, 2.5], "surface");
    doc.workshop.as_mut().unwrap().brushes.push(pocket);
    let report = q::validate(&doc).unwrap();
    assert!(!report.valid);
    assert_eq!(report.closed_components, 3);
    assert!(report.issues.iter().any(|issue| issue.code == "WORKSHOP_DISCONNECTED"));
    assert!(q::export_jms(&doc).is_err());
}

#[test]
fn sphere_cut_opens_overlapping_solids_and_preserves_room_shell() {
    let mut doc = w::example().unwrap();
    doc.spawns[0].position = [4., 0., 0.5];
    let brushes = &mut doc.workshop.as_mut().unwrap().brushes;
    brushes.extend([
        w::box_brush("wall-one", "solid", [3.75, -5., -1.], [4.25, 5., 4.5], "surface"),
        w::box_brush("wall-two", "solid", [3.5, -0.5, 0.], [4.5, 0.5, 1.7], "surface"),
    ]);
    assert!(q::validate(&doc).unwrap().issues.iter().any(|i| i.code == "WORKSHOP_SPAWN_CLEARANCE"));

    // A low-poly spherical cut with outward source windings. It removes the
    // small enclosed blocker and opens the wider wall at Z 0.
    let mut cut = w::box_brush("sphere-cut", "cut", [-1., -1., -1.], [1., 1., 1.], "surface");
    cut.position = [4., 0., 1.];
    cut.vertices = vec![[0., 0., -3.], [3., 0., 0.], [0., 3., 0.], [-3., 0., 0.], [0., -3., 0.], [0., 0., 3.]];
    let face = cut.faces[0].clone();
    cut.faces.clear();
    for i in 0..4 {
        let current = i + 1;
        let next = (i + 1) % 4 + 1;
        for vertices in [[0, next, current], [5, current, next]] {
            let mut triangle = face.clone();
            triangle.id = format!("cut-{}", cut.faces.len());
            triangle.vertices = vertices.to_vec();
            cut.faces.push(triangle);
        }
    }
    doc.workshop.as_mut().unwrap().brushes.push(cut);
    let report = q::validate(&doc).unwrap();
    assert!(report.valid, "{:?}", report.issues);
    let mesh = q::preview_mesh(&doc).unwrap();
    assert!(mesh.parts.iter().any(|p| p.brush_id == "sphere-cut" && p.face_id.is_some()));
    assert!(mesh.parts.iter().any(|p| p.brush_id == "wall-one"));
    assert!(!mesh.parts.iter().any(|p| p.brush_id == "wall-two"));
    assert!(mesh.positions.chunks_exact(3).all(|p| p[2] >= 0.));
    assert!(q::export_jms(&doc).unwrap().starts_with("8200\n"));
}

#[test]
fn workshop_keeps_existing_scenario_and_spawn_guards() {
    let mut d = w::example().unwrap();
    d.game_mode = "ctf".into();
    let report = q::validate(&d).unwrap();
    assert!(!report.valid);
    assert!(report.issues.iter().any(|i| i.code == "CTF_SETUP"));
    assert!(q::export_jms(&d).is_err());
    let mut d = w::example().unwrap();
    d.spawns[1].position = d.spawns[0].position;
    let report = q::validate(&d).unwrap();
    assert!(!report.valid);
    assert!(report
        .issues
        .iter()
        .any(|i| i.code == "DUPLICATE_SPAWN_POSITION"));
}
#[test]
fn boolean_floor_keeps_distinct_material_and_authored_uv_coordinates() {
    let mut d = w::example().unwrap();
    d.materials.push(q::ForgeMaterial {
        id: "floor-two".into(),
        name: "floor_two".into(),
        shader_path: None,
        color: [0.1, 0.5, 0.9],
    });
    let f = &mut d.workshop.as_mut().unwrap().brushes[0].faces[0];
    f.material_id = "floor-two".into();
    f.uv_scale = [2., 3.];
    f.uv_offset = [0.125, 0.375];
    let m = q::preview_mesh(&d).unwrap();
    let mut checked = 0;
    for part in &m.parts {
        if part.brush_id != "room-a" || part.face_id.as_deref() != Some("face-0") {
            continue;
        }
        assert_eq!(part.material_id, "floor-two");
        for i in &m.indices[part.index_start..part.index_start + part.index_count] {
            let i = *i as usize;
            assert!(m.positions[i * 3 + 2].abs() < 0.00001);
            assert!((m.uvs[i * 2] - (2. * m.positions[i * 3] + 0.125)).abs() < 0.00001);
            assert!((m.uvs[i * 2 + 1] - (3. * m.positions[i * 3 + 1] + 0.375)).abs() < 0.00001);
            checked += 1;
        }
    }
    assert!(
        checked >= 6,
        "The room floor must survive corridor union and ramp subtraction"
    );
    assert!(m
        .parts
        .iter()
        .filter(|p| p.material_id == "floor-two")
        .all(|p| p.brush_id == "room-a" && p.face_id.as_deref() == Some("face-0")));
}

#[test]
fn derived_geometry_reuse_never_reuses_scenario_validation_or_corrupt_topology() {
    let d=w::example().unwrap();let mesh=q::preview_mesh(&d).unwrap();let old=q::validate(&d).unwrap();let mut edited=d.clone();
    edited.spawns[0].position=[999.,999.,1.];
    assert_eq!(serde_json::to_vec(&mesh).unwrap(),serde_json::to_vec(&q::preview_mesh(&edited).unwrap()).unwrap());
    let report=q::validate(&edited).unwrap();assert!(!report.valid);assert!(report.issues.iter().any(|i|i.code=="WORKSHOP_SPAWN_CLEARANCE"));assert_ne!(old.source_sha256,report.source_sha256);
    edited=d.clone();edited.workshop.as_mut().unwrap().brushes[0].position[0]+=0.25;assert_ne!(mesh.positions,q::preview_mesh(&edited).unwrap().positions);
    let mut corrupt=d.clone();corrupt.spawns[0].id=corrupt.workshop.as_ref().unwrap().brushes[0].id.clone();assert!(q::preview_mesh(&corrupt).is_err());
    assert_eq!(mesh.positions,q::preview_mesh(&d).unwrap().positions);
}

#[test]
fn material_only_edits_reuse_geometry_but_never_bypass_material_validation() {
    let mut d=w::example().unwrap();let original=q::preview_mesh(&d).unwrap();
    d.materials[0].name="assigned_surface".into();d.materials[0].color=[0.8,0.2,0.1];d.materials[0].shader_path=Some("levels/test/tutorial/shaders/example_tutorial_metal_floor".into());
    assert_eq!(serde_json::to_vec(&original).unwrap(),serde_json::to_vec(&q::preview_mesh(&d).unwrap()).unwrap());
    d.materials.clear();assert!(q::preview_mesh(&d).is_err());
}
