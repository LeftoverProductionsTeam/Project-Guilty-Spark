use spark_core::quickforge::{self, BrushKind, ForgeMesh};

#[test]
fn vr_campaign_starts_share_an_approach_without_overlapping() {
    let doc = quickforge::create_arena("Arrival", "vrCampaign").unwrap();
    assert_eq!(doc.sky_path.as_deref(), Some("levels/test/bloodgulch/bloodgulch"));
    assert!(doc.materials[0].shader_path.is_some());
    assert_eq!(doc.starting_profile.as_ref().unwrap().primary_weapon, "weapons/pistol/pistol");
    assert_eq!(doc.spawns.len(), 4);
    for start in &doc.spawns {
        assert_eq!(start.game_modes, ["campaign"]);
        assert_eq!(start.team, 0);
        assert_eq!(start.facing, std::f32::consts::FRAC_PI_2);
        assert!((start.position[0] + 8.).abs() < 1.5);
        assert_eq!(start.position[1], doc.spawns[0].position[1]);
    }
    for pair in doc.spawns.windows(2) {
        assert!(pair[1].position[0] - pair[0].position[0] > 0.8);
    }
    assert_ne!(arena().spawns[0].position[1], arena().spawns[1].position[1]);
}

fn arena() -> quickforge::QuickForgeDocument {
    quickforge::create_arena("Guilty Spark Test Arena", "smallIndoorArena").unwrap()
}
fn has(doc: &quickforge::QuickForgeDocument, code: &str) -> bool {
    quickforge::validate(doc)
        .unwrap()
        .issues
        .iter()
        .any(|i| i.code == code)
}
fn signed_volume(mesh: &ForgeMesh, start: usize, count: usize) -> f64 {
    mesh.indices[start..start + count]
        .as_chunks::<3>().0.iter()
        .map(|t| {
            let v = t
                .iter()
                .map(|i| {
                    let p = &mesh.positions[*i as usize * 3..*i as usize * 3 + 3];
                    [p[0] as f64, p[1] as f64, p[2] as f64]
                })
                .collect::<Vec<_>>();
            (v[0][0] * (v[1][1] * v[2][2] - v[1][2] * v[2][1])
                + v[0][1] * (v[1][2] * v[2][0] - v[1][0] * v[2][2])
                + v[0][2] * (v[1][0] * v[2][1] - v[1][1] * v[2][0]))
                / 6.
        })
        .sum()
}
#[test]
fn arena_is_closed_inward_shell_with_outward_solids() {
    let doc = arena();
    let report = quickforge::validate(&doc).unwrap();
    assert!(report.valid, "{:?}", report.issues);
    assert_eq!(report.triangles, 68);
    assert_eq!(doc.spawns.len(), 4);
    let mesh = quickforge::preview_mesh(&doc).unwrap();
    for (i, p) in mesh.parts.iter().enumerate() {
        let volume = signed_volume(&mesh, p.index_start, p.index_count);
        assert!(
            if i == 0 { volume < 0. } else { volume > 0. },
            "{}: {volume}",
            p.brush_id
        );
    }
}
#[test]
fn stairs_and_rotations_preserve_manifold_winding() {
    for steps in [1, 4, 64] {
        let mut doc = arena();
        doc.geometry.truncate(2);
        let b = &mut doc.geometry[1];
        b.kind = BrushKind::Stairs;
        b.steps = steps;
        b.rotation = [0.01, 0.02, 0.3];
        b.position = [0., 2., 2.];
        let mesh = quickforge::preview_mesh(&doc).unwrap();
        assert!(quickforge::validate_mesh(&mesh).is_empty());
        let p = &mesh.parts[1];
        let volume = signed_volume(&mesh, p.index_start, p.index_count);
        assert!(volume > 0.);
        let expected = 3. * 6. * 2. * (steps as f64 + 1.) / (2. * steps as f64);
        assert!((volume - expected).abs() < 0.0001, "{volume} != {expected}");
    }
}
#[test]
fn topology_diagnostics_reject_open_degenerate_and_invalid_meshes() {
    let mesh = quickforge::preview_mesh(&arena()).unwrap();
    let mut open = mesh.clone();
    open.indices.truncate(open.indices.len() - 3);
    assert!(quickforge::validate_mesh(&open)
        .iter()
        .any(|i| i.code == "OPEN_EDGES"));
    let mut duplicate = mesh.clone();
    duplicate.indices.extend_from_slice(&mesh.indices[..3]);
    assert!(quickforge::validate_mesh(&duplicate)
        .iter()
        .any(|i| i.code == "NON_MANIFOLD"));
    let mut degenerate = mesh.clone();
    degenerate.indices[1] = degenerate.indices[0];
    assert!(quickforge::validate_mesh(&degenerate)
        .iter()
        .any(|i| i.code == "DEGENERATE_TRIANGLE"));
    let mut index = mesh;
    index.indices[0] = u32::MAX;
    assert!(quickforge::validate_mesh(&index)
        .iter()
        .any(|i| i.code == "INVALID_INDEX"));
}
#[test]
fn unsafe_placement_overlap_and_unsealed_world_are_actionable() {
    let mut doc = arena();
    doc.geometry.remove(0);
    assert!(has(&doc, "SEALED_ROOM_REQUIRED"));
    let mut doc = arena();
    doc.geometry[2].position = doc.geometry[3].position;
    assert!(has(&doc, "BRUSH_OVERLAP"));
    let mut doc = arena();
    doc.spawns[0].position = doc.geometry[2].position;
    assert!(has(&doc, "SPAWN_SOLID_COLLISION"));
    let mut doc = arena();
    doc.geometry[1].position[0] = 50.;
    assert!(has(&doc, "BRUSH_OUTSIDE_ROOM"));
    let mut doc = arena();
    doc.geometry[0].material_id = "missing".into();
    assert!(has(&doc, "MISSING_MATERIAL"));
}
#[test]
fn document_persistence_and_identity_include_geometry_and_provenance() {
    let doc = arena();
    let round: quickforge::QuickForgeDocument =
        serde_json::from_slice(&serde_json::to_vec(&doc).unwrap()).unwrap();
    assert_eq!(doc, round);
    let hash = quickforge::validate(&doc).unwrap().source_sha256;
    let mut changed = doc.clone();
    changed.geometry[1].dimensions[0] += 0.1;
    assert_ne!(hash, quickforge::validate(&changed).unwrap().source_sha256);
    changed.geometry[1].dimensions[0] = f32::NAN;
    assert!(quickforge::validate_document(&changed).is_err());
    changed = doc;
    changed.materials[0].shader_path = Some("..\\outside".into());
    assert!(quickforge::validate_document(&changed).is_err());
}
#[test]
fn sources_are_real_jms_with_hashes_and_explicit_dependencies() {
    let temp = tempfile::tempdir().unwrap();
    let output = temp.path().join("export");
    let doc = arena();
    let receipt = quickforge::export_sources(&doc, &output).unwrap();
    assert_eq!(
        receipt.scenario_path,
        "levels\\quickforge\\guilty_spark_test_arena\\guilty_spark_test_arena"
    );
    assert_eq!(
        spark_core::maps::hash_file(&receipt.jms_path).unwrap(),
        receipt.jms_sha256
    );
    assert_eq!(receipt.blockers.len(), 2);
    assert!(quickforge::export_sources(&doc, &output).is_err());
    let jms = std::fs::read_to_string(receipt.jms_path).unwrap();
    let mut lines = jms.lines();
    assert_eq!(lines.next(), Some("8200"));
    assert_eq!(lines.next(), Some("0"));
    assert_eq!(lines.next(), Some("1"));
    assert_eq!(lines.next(), Some("frame"));
    for _ in 0..4 {
        lines.next().unwrap();
    }
    let materials: usize = lines.next().unwrap().parse().unwrap();
    assert_eq!(materials, 1);
    for _ in 0..materials * 2 {
        lines.next().unwrap();
    }
    assert_eq!(lines.next(), Some("0"));
    assert_eq!(lines.next(), Some("1"));
    assert_eq!(lines.next(), Some("__unnamed"));
    let count: usize = lines.next().unwrap().parse().unwrap();
    assert_eq!(count, 204);
    let mesh = quickforge::preview_mesh(&doc).unwrap();
    for i in 0..count {
        assert_eq!(lines.next(), Some("0"));
        let xyz = lines
            .next()
            .unwrap()
            .split_whitespace()
            .map(|s| s.parse::<f32>().unwrap())
            .collect::<Vec<_>>();
        for (j, v) in xyz.iter().enumerate() {
            assert!((*v / 100. - mesh.positions[i * 3 + j]).abs() < 0.0001);
        }
        for _ in 0..6 {
            lines.next().unwrap();
        }
    }
    let triangles: usize = lines.next().unwrap().parse().unwrap();
    assert_eq!(triangles, 68);
    for _ in 0..triangles {
        assert_eq!(lines.next(), Some("0"));
        assert_eq!(lines.next(), Some("0"));
        let indices = lines
            .next()
            .unwrap()
            .split_whitespace()
            .map(|s| s.parse::<usize>().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(indices.len(), 3);
        assert!(indices.iter().all(|i| *i < count));
    }
    assert!(lines.next().is_none());
}
#[test]
fn mode_templates_provide_required_starts_and_objectives() {
    let ctf = quickforge::create_arena("CTF", "symmetricalCtfArena").unwrap();
    assert!(quickforge::validate(&ctf).unwrap().valid);
    assert_eq!(ctf.objectives.len(), 2);
    let blank = quickforge::create_arena("Blank", "customBlank").unwrap();
    assert!(!quickforge::validate(&blank).unwrap().valid);
    let mut doc = arena();
    doc.build_quality = "final".into();
    let plan = quickforge::scenario_commands(&doc).unwrap();
    let lightmaps = plan.last().unwrap();
    assert_eq!(&lightmaps.args[3..], ["1", "0.01"]);
}


#[test]
fn solo_source_starts_discard_multiplayer_filters_without_rewriting_the_document() {
    let mut doc=arena();doc.spawns[0].game_modes=vec!["allGames".into(),"ctf".into()];
    for mode in ["campaign","firefight","zombie","slayer"] {
        doc.game_mode=mode.into();
        let plan=quickforge::scenario_commands(&doc).unwrap();
        for (index,spawn) in doc.spawns.iter().enumerate() {
            for filter in 0..4 {
                let field=format!("player_starting_locations[{index}].type_{filter}");
                let value=plan.iter().find_map(|command|command.args.windows(3)
                    .find(|args|args[0]=="-S"&&args[1]==field).map(|args|args[2].clone())).unwrap();
                if mode!="slayer"{assert_eq!(value,"none");}
                else if index==0&&filter==0{assert_eq!(value,"all_games");}
                else if index==0&&filter==1{assert_eq!(value,"ctf");}
            }
            assert!(!spawn.game_modes.is_empty());
        }
        assert_eq!(doc.spawns[0].game_modes,["allGames","ctf"]);
    }
}
#[test]
fn compiled_player_starts_reject_extra_missing_changed_and_unreadable_coordinates() {
    use spark_core::maps::{Diagnostic,SceneObject};
    let mut doc=arena();doc.spawns[0].visible=false;
    let starts=doc.spawns.iter().enumerate().map(|(index,spawn)|SceneObject{
        id:format!("spawn-{index}"),name:String::new(),kind:"Player spawn".into(),tag_id:None,position:spawn.position,
        rotation:[spawn.facing,0.,0.],scale:[1.;3],visible:true,source_offset:None,rotation_offset:None,asset_id:None,source_model:None,
    }).collect::<Vec<_>>();
    quickforge::verify_player_starts(&doc,&starts,&[]).unwrap();
    let mut changed=starts.clone();changed[0].position[0]+=1.;
    assert!(quickforge::verify_player_starts(&doc,&changed,&[]).is_err());
    let mut extra=starts.clone();extra.push(starts[0].clone());
    assert!(quickforge::verify_player_starts(&doc,&extra,&[]).is_err());
    assert!(quickforge::verify_player_starts(&doc,&starts[1..],&[]).is_err());
    assert!(quickforge::verify_player_starts(&doc,&starts,&[Diagnostic::warning("PLAYER_SPAWNS_UNREADABLE","fixture")]).is_err());
    changed=starts.clone();changed[0].id="spawn-999".into();assert!(quickforge::verify_player_starts(&doc,&changed,&[]).is_err());
    changed=starts.clone();changed[0].position[0]=f32::NAN;assert!(quickforge::verify_player_starts(&doc,&changed,&[]).is_err());
    assert_eq!(doc.spawns[0].visible,false,"verification must not modify authored visibility");
}

#[test]
fn forge_exchange_checks_map_and_preserves_both_sides_of_a_revision() {
    use spark_core::project::{forge_import_revision,send_forge_import};
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().join("forge").join("wizard");
    let create = forge_import_revision(&folder).unwrap();
    let mut bytes = vec![0u8;116];
    bytes[..4].copy_from_slice(b"HFRG");
    bytes[4]=7; bytes[6]=64; bytes[12..18].copy_from_slice(b"wizard");
    bytes[44]=42; bytes[52]=1; bytes[54]=4; bytes[56]=52;
    let sign = |b:&mut [u8]| {
        let mut crc = flate2::Crc::new();
        crc.update(&b[64..]);
        b[60..64].copy_from_slice(&crc.sum().to_le_bytes());
    };
    sign(&mut bytes);
    assert!(send_forge_import(&folder,&bytes,"longest",42,&create).is_err());
    assert!(send_forge_import(&folder,&bytes,"wizard",43,&create).is_err());
    std::fs::create_dir_all(&folder).unwrap();
    let saved = folder.join("forerunner.hmv");
    std::fs::write(&saved,b"game save").unwrap();
    assert_eq!(send_forge_import(&folder,&bytes,"wizard",42,&create).unwrap(),None);
    let first=bytes.clone();
    let checked=forge_import_revision(&folder).unwrap();
    bytes[72]=1;
    assert!(send_forge_import(&folder,&bytes,"wizard",42,&checked).is_err());
    sign(&mut bytes);
    assert!(send_forge_import(&folder,&bytes,"wizard",42,&create).is_err());
    let backup=send_forge_import(&folder,&bytes,"wizard",42,&checked).unwrap().unwrap();
    assert_eq!(std::fs::read(backup).unwrap(),first);
    assert!(send_forge_import(&folder,&first,"wizard",42,&checked).is_err());
    assert_eq!(std::fs::read(folder.join("import.hmv")).unwrap(),bytes);
    assert_eq!(std::fs::read(saved).unwrap(),b"game save");
}

#[test]
fn sparklink_draft_roundtrip_validates_source_and_resolves_only_local_ids() {
    use serde_json::json;
    let mut doc = arena();
    let sources = std::collections::HashMap::new();
    let encode = |d: &quickforge::QuickForgeDocument| json!({
        "kind": "guilty-spark-quickforge-draft", "document": d
    }).to_string();
    assert_eq!(quickforge::read_sparklink_draft(&encode(&doc), &sources).unwrap(), doc);
    assert!(quickforge::read_sparklink_draft(&encode(&doc).replace("quickforge-draft", "unknown"), &sources).is_err());
    let sha = "ab".repeat(32);
    doc.placements.push(serde_json::from_value(json!({
        "id":"placed_1", "name":"Pistol", "tagPath":"weapons/pistol/pistol", "tagClass":"weap",
        "team":0, "respawnSeconds":30, "position":[0,0,0], "rotation":[0,0,0],
        "tagId":123, "sourceSha256":sha
    })).unwrap());
    let raw = encode(&doc);
    let err = quickforge::read_sparklink_draft(&raw, &sources).unwrap_err().to_string();
    assert!(err.contains(&sha), "{err}");
    let id = uuid::Uuid::new_v4().to_string();
    let sources = [(sha, id.clone())].into_iter().collect();
    doc.placements.last_mut().unwrap().source_project_id = Some(id);
    assert_eq!(quickforge::read_sparklink_draft(&raw, &sources).unwrap(), doc);
    assert!(quickforge::read_sparklink_draft(&encode(&doc), &sources).is_err());
    doc.placements.clear();
    doc.schema_version = 0;
    assert!(quickforge::read_sparklink_draft(&encode(&doc), &sources).is_err());
}
