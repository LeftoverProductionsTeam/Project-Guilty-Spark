//! Parser/layout contracts, not native game acceptance. The real desktop test
//! uses owned MCC caches, pinned Invader validators and actual H1A Tool.
mod common;
use spark_core::{library::Library, maps, project::TagEdit, smart_edit};

#[test]
fn scalar_and_existing_placement_roundtrip_without_changing_opaque_bytes() {
    let root = tempfile::tempdir().unwrap();
    let input = root.path().join("fixture.map");
    common::write_map(&input, 13);
    let lib = Library::open(&root.path().join("library")).unwrap();
    let (mut project, inspection) = lib.import_map(&input, None).unwrap();
    let before = std::fs::read(&input).unwrap();
    project.tag_edits.push(TagEdit {
        tag_id: 0xe0000001,
        field_key: "bounding-radius".into(),
        value: 0.75.into(),
    });
    let object = project
        .scene
        .iter_mut()
        .find(|o| o.kind == "Scenery")
        .unwrap();
    let id = object.id.clone();
    object.position = [2., 4., 6.];
    object.rotation = [0.2, 0.3, 0.4];
    let analysis = smart_edit::analyze(&project, &inspection).unwrap();
    assert!(
        analysis.direct_blockers.is_empty(),
        "{:?}",
        analysis.direct_blockers
    );
    let output = smart_edit::apply(&before, &analysis.cells).unwrap();
    assert!(smart_edit::verify_footprint(&before, &output, &analysis.cells).unwrap() > 0);
    let copy = root.path().join("edited.map");
    std::fs::write(&copy, &output).unwrap();
    let reopened = maps::inspect_map(&copy, None).unwrap();
    assert!(smart_edit::analyze(&project, &reopened)
        .unwrap()
        .cells
        .is_empty());
    let placement = reopened.objects.iter().find(|o| o.id == id).unwrap();
    assert_eq!(placement.position, [2., 4., 6.]);
    assert_eq!(placement.rotation, [0.2, 0.3, 0.4]);
    assert_eq!(std::fs::read(input).unwrap(), before);
    assert!(
        smart_edit::read_direct_source(&project).is_err(),
        "Synthetic fixtures never count as playable direct outputs"
    );
}
#[test]
fn references_structural_changes_and_spoofed_read_offsets_do_not_gain_direct_support() {
    let root = tempfile::tempdir().unwrap();
    let input = root.path().join("fixture.map");
    common::write_map(&input, 13);
    let lib = Library::open(&root.path().join("library")).unwrap();
    let (mut project, mut inspection) = lib.import_map(&input, None).unwrap();
    let tag = inspection.tags.iter().find(|t| t.id == 0xe0000001).unwrap();
    let reference = tag
        .fields
        .iter()
        .find(|f| f.kind == "reference" && f.target_class.as_deref() == Some("proj"))
        .unwrap();
    project.tag_edits = vec![TagEdit {
        tag_id: tag.id,
        field_key: reference.key.clone(),
        value: serde_json::json!(0xe0000003u32),
    }];
    let report = smart_edit::analyze(&project, &inspection).unwrap();
    assert!(!report.direct_blockers.is_empty());
    assert!(report.cells.is_empty());
    project.tag_edits = vec![TagEdit {
        tag_id: tag.id,
        field_key: "bounding-radius".into(),
        value: 0.75.into(),
    }];
    inspection
        .tags
        .iter_mut()
        .find(|t| t.id == 0xe0000001)
        .unwrap()
        .fields
        .iter_mut()
        .find(|f| f.key == "bounding-radius")
        .unwrap()
        .offset += 8;
    assert!(!smart_edit::analyze(&project, &inspection)
        .unwrap()
        .direct_blockers
        .is_empty());
    project.tag_edits.clear();
    project.scene[0].scale = [2.; 3];
    assert!(!smart_edit::analyze(&project, &inspection)
        .unwrap()
        .direct_blockers
        .is_empty());
    project.scene.pop();
    assert!(!smart_edit::analyze(&project, &inspection)
        .unwrap()
        .direct_blockers
        .is_empty());
}


#[test]
fn ce609_scenery_radius_uses_exact_native_layout_and_preserves_every_other_byte() {
    let root=tempfile::tempdir().unwrap();let input=root.path().join("ce-fixture.map");
    let mut bytes=common::fixture(609);
    // Synthetic parser/layout evidence only. The real Windows acceptance uses
    // an owned CE map, pinned Invader CRC/info and independent rebuilt readback.
    common::fourcc(&mut bytes,0x800+0x28+32,"scen");
    std::fs::write(&input,&bytes).unwrap();
    let library=Library::open(&root.path().join("library")).unwrap();
    let(mut project,inspection)=library.import_map(&input,None).unwrap();
    project.tag_edits=vec![TagEdit{tag_id:0xe0000001,field_key:"bounding-radius".into(),value:0.75.into()}];
    let analysis=smart_edit::analyze(&project,&inspection).unwrap();
    assert!(analysis.direct_blockers.is_empty(),"{:?}",analysis.direct_blockers);
    assert_eq!(analysis.cells.iter().map(|cell| cell.offset).collect::<Vec<_>>(),[0x1804,0x1904]);
    assert_eq!(analysis.cells[1].after,0.75f32.to_le_bytes());
    let copied=smart_edit::apply(&bytes,&analysis.cells).unwrap();
    assert!(smart_edit::verify_footprint(&bytes,&copied,&analysis.cells).unwrap()>0);
    let output=root.path().join("copy.map");std::fs::write(&output,&copied).unwrap();
    let readback=maps::inspect_map(&output,None).unwrap();
    assert_eq!(readback.header.version,609);assert_eq!(readback.tags.len(),inspection.tags.len());
    assert!(smart_edit::analyze(&project,&readback).unwrap().cells.is_empty());
    assert_eq!(std::fs::read(&input).unwrap(),bytes);
    assert!(smart_edit::read_direct_source(&project).is_err(),"Synthetic maps never become native output acceptance");
    let mut bad=copied;bad[0x1800]^=1;assert!(smart_edit::verify_footprint(&bytes,&bad,&analysis.cells).is_err());
    let mut external=inspection.clone();external.tags.iter_mut().find(|tag|tag.id==0xe0000001).unwrap().external=true;
    assert!(!smart_edit::analyze(&project,&external).unwrap().direct_blockers.is_empty());
    let mut spoof=inspection.clone();spoof.tags.iter_mut().find(|tag|tag.id==0xe0000001).unwrap().fields.iter_mut().find(|field|field.key=="bounding-radius").unwrap().offset+=8;
    assert!(!smart_edit::analyze(&project,&spoof).unwrap().direct_blockers.is_empty());
    for version in [5,6,7,14] {
        let mut other=inspection.clone();other.header.version=version;
        assert!(!smart_edit::analyze(&project,&other).unwrap().direct_blockers.is_empty());
    }
    for flag in ["compressed","extended","repair"] {
        let mut altered=inspection.clone();
        match flag{"compressed"=>altered.header.compressed=true,"extended"=>altered.header.extended=true,_=>altered.header.legacy_tag_size_repair=true}
        assert!(!smart_edit::analyze(&project,&altered).unwrap().direct_blockers.is_empty());
    }
    project.tag_edits[0].field_key="acceleration-scale".into();
    let accepted=smart_edit::analyze(&project,&inspection).unwrap();
    assert!(accepted.direct_blockers.is_empty());
    assert_eq!(accepted.cells.len(),1);
    assert_eq!(accepted.cells[0].offset,0x1820);
    project.tag_edits.clear();project.scene[0].position[0]+=1.;
    let rejected=smart_edit::analyze(&project,&inspection).unwrap();assert!(!rejected.direct_blockers.is_empty());assert!(rejected.cells.is_empty());
}
#[test]
fn ce_direct_copy_checks_render_bounds_and_never_inherits_mcc_or_hosting_permissions() {
    use spark_core::runtime::RuntimeId;
    let root=tempfile::tempdir().unwrap();let input=root.path().join("weapon-fixture.map");common::write_map(&input,609);
    let library=Library::open(&root.path().join("library")).unwrap();let(mut project,inspection)=library.import_map(&input,None).unwrap();
    project.tag_edits=vec![TagEdit{tag_id:0xe0000001,field_key:"bounding-radius".into(),value:0.75.into()}];
    let mut wider=inspection.clone();
    let field=wider.tags.iter_mut().find(|t|t.id==0xe0000001).unwrap().fields.iter_mut().find(|f|f.key=="render-bounding-radius").unwrap();
    field.value=1.5.into();
    let plan=smart_edit::analyze(&project,&wider).unwrap();
    assert!(plan.direct_blockers.is_empty());
    assert_eq!(plan.cells.len(),1,"Keep the larger native render radius");
    let mut spoof=wider.clone();
    spoof.tags.iter_mut().find(|t|t.id==0xe0000001).unwrap().fields.iter_mut().find(|f|f.key=="render-bounding-radius").unwrap().offset+=8;
    assert!(!smart_edit::analyze(&project,&spoof).unwrap().direct_blockers.is_empty());
    project.tag_edits.push(TagEdit{tag_id:0xe0000001,field_key:"render-bounding-radius".into(),value:0.25.into()});
    assert!(!smart_edit::analyze(&project,&wider).unwrap().direct_blockers.is_empty());
    project.tag_edits[1].value=1.25.into();
    project.tag_edits.reverse();
    let plan=smart_edit::analyze(&project,&wider).unwrap();
    assert!(plan.direct_blockers.is_empty());
    assert_eq!(plan.cells.len(),2,"Explicit radius edits are order independent");
    project.tag_edits.pop();
    let mut unrelated=inspection.clone();
    unrelated.tags.iter_mut().find(|t|t.id==0xe0000001).unwrap().class="proj".into();
    assert!(!smart_edit::analyze(&project,&unrelated).unwrap().direct_blockers.is_empty());
    for (runtime,version,accepted) in [(RuntimeId::MccSteam,13,true),(RuntimeId::MccSteam,609,false),(RuntimeId::ChupathingyCe,609,true),(RuntimeId::HaloCustomEdition,609,true),(RuntimeId::ChupathingyCe,13,false),(RuntimeId::OpenCe,609,false),(RuntimeId::HaloPc,7,false),(RuntimeId::HaloXbox,5,false)]{
        assert_eq!(smart_edit::direct_runtime_compatible(runtime,version),accepted);
    }
    assert!(smart_edit::is_direct_target("mcc-direct"));assert!(smart_edit::is_direct_target("ce-direct"));
    assert!(!smart_edit::is_direct_target("mcc-cea"));assert!(!smart_edit::is_direct_target("gbx-custom"));
}


#[test]
fn direct_copy_retains_original_resource_pins_without_rebinding_its_native_identity() {
    let temp=tempfile::tempdir().unwrap();let original_dir=temp.path().join("original");let generated=temp.path().join("generated");
    std::fs::create_dir_all(&original_dir).unwrap();std::fs::create_dir_all(&generated).unwrap();
    let sounds=original_dir.join("sounds.map");std::fs::write(&sounds,[2u8,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]).unwrap();
    let file=original_dir.join("source.map");let mut bytes=common::fixture(609);common::fourcc(&mut bytes,0x800+0x28+32,"scen");std::fs::write(&file,&bytes).unwrap();
    let library=Library::open(&temp.path().join("library")).unwrap();let(mut origin,inspection)=library.import_map(&file,None).unwrap();
    let pins=origin.source.as_ref().unwrap().resource_sha256.clone();assert_eq!(pins["sounds.map"],maps::hash_file(&sounds).unwrap());
    origin.source.as_mut().unwrap().audio_resources=Some(spark_core::mcc_audio::Binding{kind:"classic".into(),directory:original_dir.clone(),sha256:pins.clone()});
    origin.tag_edits=vec![TagEdit{tag_id:0xe0000001,field_key:"bounding-radius".into(),value:0.75.into()}];
    let cells=smart_edit::analyze(&origin,&inspection).unwrap().cells;let changed=smart_edit::apply(&bytes,&cells).unwrap();
    let output=generated.join("copy.map");std::fs::write(&output,changed).unwrap();
    let(mut copy,map)=library.import_map(&output,None).unwrap();assert!(copy.source.as_ref().unwrap().resource_sha256.is_empty());
    let identity=copy.source.clone().unwrap();smart_edit::bind_copy_resources(&origin,&mut copy,&map).unwrap();
    let bound=copy.source.as_ref().unwrap();assert_eq!(bound.resource_directory,origin.source.as_ref().unwrap().resource_directory);
    assert_eq!(bound.resource_sha256,pins);assert_eq!(serde_json::to_value(&bound.audio_resources).unwrap(),serde_json::to_value(&origin.source.as_ref().unwrap().audio_resources).unwrap());
    assert_eq!(bound.sha256,identity.sha256);assert_ne!(bound.sha256,origin.source.as_ref().unwrap().sha256);
    assert_eq!(bound.original_path,identity.original_path);assert_eq!(bound.preserved_path,identity.preserved_path);assert_eq!(bound.scenario_path,identity.scenario_path);assert_eq!(bound.cache_version,609);
    library.save(&copy,Some(&map)).unwrap();let reopened=library.get(&copy.id).unwrap();assert_eq!(reopened.source.as_ref().unwrap().resource_sha256,pins);
    // A subsequently changed bank must not be silently re-admitted by a map copy.
    std::fs::write(&sounds,b"changed source bank").unwrap();smart_edit::bind_copy_resources(&origin,&mut copy,&map).unwrap();
    assert_eq!(copy.source.as_ref().unwrap().resource_sha256["sounds.map"],pins["sounds.map"]);assert_ne!(maps::hash_file(&sounds).unwrap(),pins["sounds.map"]);
    let expected=serde_json::to_value(&copy).unwrap();
    let mut wrong=map.clone();wrong.header.version=13;assert!(smart_edit::bind_copy_resources(&origin,&mut copy,&wrong).is_err());assert_eq!(serde_json::to_value(&copy).unwrap(),expected);
    let mut wrong=map.clone();wrong.sha256="f".repeat(64);assert!(smart_edit::bind_copy_resources(&origin,&mut copy,&wrong).is_err());
    let mut wrong=map.clone();wrong.scenario_path="different/scenario".into();assert!(smart_edit::bind_copy_resources(&origin,&mut copy,&wrong).is_err());
    let mut wrong=map.clone();wrong.header.compressed=true;assert!(smart_edit::bind_copy_resources(&origin,&mut copy,&wrong).is_err());
    assert_eq!(serde_json::to_value(&copy).unwrap(),expected);assert_eq!(std::fs::read(&file).unwrap(),bytes);
}

#[test]
fn ce609_and_mcc13_player_start_rules_preserve_bsp_and_other_starts() {
    const START: usize = 0x3200;
    let edit = |suffix: &str, value: u16| TagEdit {
        tag_id: 0xe0000000,
        field_key: format!("start-0-{suffix}"),
        value: value.into(),
    };
    let changes = [("team", 16, 1), ("mode-0", 20, 1), ("mode-1", 22, 2),
        ("mode-2", 24, 4), ("mode-3", 26, 5)];
    for version in [609, 13] {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("starts.map");
        let mut bytes = common::fixture(version);
        common::put_u32(&mut bytes, 0x1354, 2);
        for row in [START, START + 52] {
            common::put_u16(&mut bytes, row + 18, 3); // BSP index, independent of team.
            common::put_u16(&mut bytes, row + 20, 12);
        }
        std::fs::write(&input, &bytes).unwrap();
        let library = Library::open(&root.path().join("library")).unwrap();
        let (mut project, mut inspection) = library.import_map(&input, None).unwrap();
        let start = project.scene.iter().find(|o| o.id == "spawn-0").unwrap();
        assert_eq!(start.source_offset, Some(START));
        // The first slot switches away from All games after the other three
        // edits in this batch. Only the final selection must be validated.
        project.tag_edits = changes.iter().rev().map(|&(key, _, value)| edit(key, value)).collect();
        let plan = smart_edit::analyze(&project, &inspection).unwrap();
        assert!(plan.direct_blockers.is_empty(), "{:?}", plan.direct_blockers);
        assert_eq!(plan.cells.len(), changes.len());
        let mut expected = bytes.clone();
        for (cell, (_, relative, value)) in plan.cells.iter().zip(changes) {
            assert_eq!(cell.offset, START + relative);
            assert_eq!(cell.after.len(), 2);
            common::put_u16(&mut expected, START + relative, value);
        }
        let output = smart_edit::apply(&bytes, &plan.cells).unwrap();
        assert_eq!(output, expected);
        let copy = root.path().join("edited.map");
        std::fs::write(&copy, output).unwrap();
        let reopened = maps::inspect_map(&copy, None).unwrap();
        let scenario = reopened.tags.iter().find(|tag| tag.class == "scnr").unwrap();
        for (suffix, relative, value) in changes {
            let key = format!("start-0-{suffix}");
            let field = scenario.fields.iter().find(|f| f.key == key).unwrap();
            assert_eq!(field.offset, START + relative);
            assert_eq!(field.value.as_u64(), Some(value.into()));
        }
        let revised = reopened.objects.iter().find(|o| o.id == "spawn-0").unwrap();
        assert_eq!(revised.position, start.position);
        assert_eq!(revised.rotation, start.rotation);
        assert!(smart_edit::analyze(&project, &reopened).unwrap().cells.is_empty());
        // Interleave an ordinary tag change with indexed scenario cells.
        // The writer must bind by tag and field even in reverse edit order.
        let mut mixed = project.clone();
        mixed.tag_edits.insert(2, TagEdit {
            tag_id: 0xe0000001, field_key: "bounding-radius".into(), value: 0.75.into(),
        });
        let combined = smart_edit::analyze(&mixed, &inspection).unwrap();
        assert!(combined.direct_blockers.is_empty(), "{:?}", combined.direct_blockers);
        let patched = smart_edit::apply(&bytes, &combined.cells).unwrap();
        assert_eq!(&patched[START..START + 104], &expected[START..START + 104]);
        std::fs::write(&copy, patched).unwrap();
        let combined_map = maps::inspect_map(&copy, None).unwrap();
        assert!(smart_edit::analyze(&mixed, &combined_map).unwrap().cells.is_empty());
        assert_eq!(std::fs::read(&input).unwrap(), bytes);

        let refused = |edits, map: &maps::MapInspection| {
            let mut invalid = project.clone();
            invalid.tag_edits = edits;
            if let Ok(plan) = smart_edit::analyze(&invalid, map) {
                assert!(!plan.direct_blockers.is_empty(), "accepted {:?}", invalid.tag_edits);
            }
        };
        refused(vec![edit("team", 2)], &inspection);
        refused(vec![edit("mode-0", 0)], &inspection);
        refused(vec![edit("mode-0", 8)], &inspection);
        refused(vec![edit("mode-1", 3)], &inspection);
        refused(vec![edit("mode-0", 2), edit("mode-1", 2)], &inspection);
        refused(vec![edit("mode-0", 3), edit("mode-2", 4)], &inspection);
        // Same original red team in both rows. Matching old bytes alone
        // cannot authorize a write to another player's team.
        let scenario = inspection.tags.iter_mut().find(|tag| tag.class == "scnr").unwrap();
        scenario.fields.iter_mut().find(|f| f.key == "start-0-team").unwrap().offset += 52;
        refused(vec![edit("team", 1)], &inspection);
    }
}

fn pickup_fixture(version: u32) -> Vec<u8> {
    let mut bytes = common::fixture(version);
    // Two placements share a collection, but their scenario rules are independent.
    common::fourcc(&mut bytes, 0x828 + 3 * 32, "itmc");
    common::put_u32(&mut bytes, 0x1384, 2);
    common::put_u32(&mut bytes, 0x1388, common::pointer(version, 0x3300));
    for row in [0x3300, 0x3300 + 144] {
        common::put_u32(&mut bytes, row, 0xabcd_8140);
        common::put_u16(&mut bytes, row + 4, 12);
        common::put_u16(&mut bytes, row + 12, 1);
        common::put_f32(&mut bytes, row + 64, 2.0);
        common::fourcc(&mut bytes, row + 80, "itmc");
        common::put_u32(&mut bytes, row + 92, 0xe0000003);
    }
    bytes
}

#[test]
fn ce609_and_mcc13_pickup_rules_roundtrip_as_one_placement_edit() {
    const ROW: usize = 0x3300;
    let changes = [
        ("flags", 0, 0x8141u16),
        ("mode-0", 4, 1),
        ("mode-1", 6, 2),
        ("mode-2", 8, 3),
        ("mode-3", 10, 5),
        ("seconds", 14, 3600),
    ];
    let edit = |suffix: &str, value: i32| TagEdit {
        tag_id: 0xe0000000,
        field_key: format!("pickup-0-{suffix}"),
        value: value.into(),
    };
    for version in [609, 13] {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("pickups.map");
        let bytes = pickup_fixture(version);
        std::fs::write(&input, &bytes).unwrap();
        let library = Library::open(&root.path().join("library")).unwrap();
        let (mut project, mut inspection) = library.import_map(&input, None).unwrap();
        let pickup = project.scene.iter().find(|o| o.id == "netgame-equipment-0").unwrap();
        assert_eq!(pickup.source_offset, Some(ROW + 64));

        // Start with All games. Validate the resulting four slots together,
        // even if the edit clearing All games is encountered last.
        project.tag_edits = changes.iter().rev().map(|&(key, _, value)| edit(key, value.into())).collect();
        let plan = smart_edit::analyze(&project, &inspection).unwrap();
        assert!(plan.direct_blockers.is_empty(), "{:?}", plan.direct_blockers);
        assert_eq!(plan.cells.len(), changes.len());
        let mut expected = bytes.clone();
        for (cell, (_, offset, value)) in plan.cells.iter().zip(changes) {
            assert_eq!(cell.offset, ROW + offset);
            assert_eq!(cell.after.len(), 2);
            common::put_u16(&mut expected, ROW + offset, value);
        }
        let output = smart_edit::apply(&bytes, &plan.cells).unwrap();
        assert_eq!(output, expected, "team, upper flags, other placements and opaque data must survive");
        let copy = root.path().join("edited.map");
        std::fs::write(&copy, output).unwrap();
        let (mut restored, reopened) = library.import_map(&copy, None).unwrap();
        assert_eq!(reopened.objects, inspection.objects);
        let scenario = reopened.tags.iter().find(|tag| tag.class == "scnr").unwrap();
        for (suffix, offset, value) in changes {
            let key = format!("pickup-0-{suffix}");
            let field = scenario.fields.iter().find(|field| field.key == key).unwrap();
            assert_eq!(field.offset, ROW + offset);
            assert_eq!(field.value.as_u64(), Some(value.into()));
        }
        assert_eq!(std::fs::read(&input).unwrap(), bytes);

        // Selecting All games again must clear every secondary mode. A zero
        // delay restores the original native default, including after reopening.
        restored.tag_edits = vec![
            edit("mode-0", 12), edit("mode-1", 0), edit("mode-2", 0), edit("mode-3", 0),
            edit("seconds", 0), edit("flags", 0x8140),
        ];
        let undo = smart_edit::analyze(&restored, &reopened).unwrap();
        assert!(undo.direct_blockers.is_empty(), "{:?}", undo.direct_blockers);
        assert_eq!(smart_edit::apply(&expected, &undo.cells).unwrap(), bytes);

        let refused = |edits, map: &maps::MapInspection| {
            let mut invalid = project.clone();
            invalid.tag_edits = edits;
            if let Ok(plan) = smart_edit::analyze(&invalid, map) {
                assert!(!plan.direct_blockers.is_empty(), "accepted {:?}", invalid.tag_edits);
            }
        };
        refused(vec![edit("flags", 0x8142)], &inspection);
        refused(vec![edit("seconds", -1)], &inspection);
        refused(vec![edit("seconds", 3601)], &inspection);
        refused(vec![edit("mode-1", 1)], &inspection); // All games plus CTF
        refused(vec![edit("mode-0", 0)], &inspection);
        refused(vec![edit("mode-0", 1), edit("mode-2", 4)], &inspection);
        refused(vec![edit("mode-0", 2), edit("mode-1", 2)], &inspection);
        refused(vec![edit("mode-0", 7)], &inspection);
        let scenario = inspection.tags.iter_mut().find(|tag| tag.class == "scnr").unwrap();
        scenario.fields.iter_mut().find(|f| f.key == "pickup-0-seconds").unwrap().offset += 144;
        refused(vec![edit("seconds", 45)], &inspection);
    }
}

#[test]
fn ce609_single_bsp_starts_and_pickups_roundtrip_only_position_and_yaw() {
    let root = tempfile::tempdir().unwrap();
    let input = root.path().join("ce-markers.map");
    let bytes = pickup_fixture(609);
    std::fs::write(&input, &bytes).unwrap();
    let library = Library::open(&root.path().join("library")).unwrap();
    let (original, mut inspection) = library.import_map(&input, None).unwrap();
    // The synthetic cache has no compiled BSP. Supply bounds for planning only.
    inspection.mesh.positions = vec![-8., -8., 0., 8., -8., 0., 0., 8., 0., 0., 0., 4.];
    inspection.mesh.indices = vec![0, 1, 2, 0, 2, 3];
    let part = maps::MeshPart {
        name: "Room".into(),
        index_start: 0,
        index_count: 6,
    };
    inspection.mesh.parts = vec![part.clone()];
    for (kind, base) in [("Player spawn", 0x3200), ("Netgame item", 0x3340)] {
        let mut project = original.clone();
        let index = project.scene.iter().position(|o| o.kind == kind).unwrap();
        let marker = &mut project.scene[index];
        assert_eq!(marker.source_offset, Some(base));
        assert_eq!(marker.rotation_offset, Some(base + 12));
        marker.position = [1., 1., 0.25];
        marker.rotation[0] = 1.25;
        let plan = smart_edit::analyze(&project, &inspection).unwrap();
        assert!(plan.direct_blockers.is_empty(), "{:?}", plan.direct_blockers);
        assert_eq!(
            plan.cells.iter().map(|cell| cell.offset).collect::<Vec<_>>(),
            [base, base + 4, base + 8, base + 12]
        );
        let copied = smart_edit::apply(&bytes, &plan.cells).unwrap();
        assert_eq!(&copied[..base], &bytes[..base]);
        assert_eq!(&copied[base + 16..], &bytes[base + 16..]);
        let output = root.path().join("copy.map");
        std::fs::write(&output, copied).unwrap();
        let reopened = maps::inspect_map(&output, None).unwrap();
        assert_eq!(reopened.objects, project.scene);
        inspection.mesh.parts.push(part.clone());
        let regional = smart_edit::analyze(&project, &inspection).unwrap();
        assert!(!regional.direct_blockers.is_empty() && regional.cells.is_empty());
        inspection.mesh.parts.pop();
        project.scene[index].position[0] = 9.;
        let outside = smart_edit::analyze(&project, &inspection).unwrap();
        assert!(!outside.direct_blockers.is_empty() && outside.cells.is_empty());
        project.scene[index].position[0] = 1.;
        project.scene[index].rotation[1] = 0.25;
        let pitched = smart_edit::analyze(&project, &inspection).unwrap();
        assert!(!pitched.direct_blockers.is_empty() && pitched.cells.is_empty());
    }
    let mut scenery = original;
    scenery.scene.iter_mut().find(|o| o.kind == "Scenery").unwrap().position = [1., 1., 1.];
    let unsupported = smart_edit::analyze(&scenery, &inspection).unwrap();
    assert!(!unsupported.direct_blockers.is_empty() && unsupported.cells.is_empty());
    assert_eq!(std::fs::read(input).unwrap(), bytes);
}

#[test]
fn ce609_and_mcc13_vehicle_modes_modify_only_the_bound_scenario_word() {
    const KEY: &str = "vehicle-spawn-flags-0";
    const FLAGS: usize = 0x3300 + 90;
    for version in [609, 13] {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("vehicle.map");
        let mut bytes = common::fixture(version);
        // A vehicle palette and two placements. Pointing the first field at
        // the second identical word must fail even though the old value fits.
        common::fourcc(&mut bytes, 0x828 + 3 * 32, "vehi");
        common::text(&mut bytes, 0xa80, "vehicles\\warthog\\warthog\0");
        common::put_u32(&mut bytes, 0x1240, 2);
        common::put_u32(&mut bytes, 0x1244, common::pointer(version, 0x3300));
        common::put_u32(&mut bytes, 0x124c, 1);
        common::put_u32(&mut bytes, 0x1250, common::pointer(version, 0x3400));
        common::fourcc(&mut bytes, 0x3400, "vehi");
        common::put_u32(&mut bytes, 0x340c, 0xe0000003);
        for row in [0x3300, 0x3300 + 120] {
            common::put_u16(&mut bytes, row + 2, u16::MAX);
            common::put_u16(&mut bytes, row + 90, 0x8141);
        }
        std::fs::write(&input, &bytes).unwrap();
        let library = Library::open(&root.path().join("library")).unwrap();
        let (mut project, mut inspection) = library.import_map(&input, None).unwrap();
        project.tag_edits.push(TagEdit {
            tag_id: 0xe0000000,
            field_key: KEY.into(),
            value: 0x8743u16.into(),
        });
        let plan = smart_edit::analyze(&project, &inspection).unwrap();
        assert!(plan.direct_blockers.is_empty(), "{:?}", plan.direct_blockers);
        assert_eq!(plan.cells.len(), 1);
        assert_eq!(plan.cells[0].offset, FLAGS);
        let output = smart_edit::apply(&bytes, &plan.cells).unwrap();
        let mut expected = bytes.clone();
        common::put_u16(&mut expected, FLAGS, 0x8743);
        assert_eq!(output, expected);
        let copy = root.path().join("edited.map");
        std::fs::write(&copy, &output).unwrap();
        let reopened = maps::inspect_map(&copy, None).unwrap();
        let scenario = reopened.tags.iter().find(|tag| tag.class == "scnr").unwrap();
        let flags = scenario.fields.iter().find(|field| field.key == KEY).unwrap();
        assert_eq!(flags.value.as_u64(), Some(0x8743));
        assert_eq!(reopened.objects, inspection.objects);
        assert_eq!(std::fs::read(input).unwrap(), bytes);

        let rejected = |project: &spark_core::project::Project, inspection: &maps::MapInspection| match smart_edit::analyze(project, inspection) {
            Ok(plan) => !plan.direct_blockers.is_empty() && plan.cells.is_empty(),
            Err(_) => true,
        };
        project.tag_edits[0].value = 0x0743u16.into();
        assert!(rejected(&project, &inspection), "reserved flag bit cleared");
        project.tag_edits[0].value = 0x8743u16.into();
        let scenario = inspection.tags.iter_mut().find(|tag| tag.class == "scnr").unwrap();
        scenario.fields.iter_mut().find(|field| field.key == KEY).unwrap().offset += 120;
        assert!(rejected(&project, &inspection), "wrong vehicle row accepted");
    }
}
