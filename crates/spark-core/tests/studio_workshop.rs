use spark_core::{bsp_workshop, forge_session, studio_journal::Journal};
fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}
#[test]
fn separate_brushes_and_transform_axes_merge_and_author_undo_preserves_peers() {
    let base = bsp_workshop::example().unwrap();
    let journal = Journal::new(base.clone()).unwrap();
    let a = id();
    let b = id();
    let mut first = base.clone();
    let mut second = base.clone();
    first.workshop.as_mut().unwrap().brushes[0].faces[0].uv_offset[0] = 0.25;
    second.workshop.as_mut().unwrap().brushes[1].faces[0].uv_scale[0] = 0.5;
    let first = journal.propose(&id(), &a, 0, first).unwrap();
    let second = first.propose(&id(), &b, 0, second).unwrap();
    let undone = second.reverse(&id(), &a, false).unwrap();
    assert_eq!(
        undone.document.workshop.as_ref().unwrap().brushes[0],
        base.workshop.as_ref().unwrap().brushes[0]
    );
    assert_eq!(
        undone.document.workshop.as_ref().unwrap().brushes[1],
        second.document.workshop.as_ref().unwrap().brushes[1]
    );
    assert_eq!(
        undone.reverse(&id(), &a, true).unwrap().document,
        second.document
    );
    let mut x = base.clone();
    let mut y = base.clone();
    x.workshop.as_mut().unwrap().brushes[0].position[0] += 1.;
    y.workshop.as_mut().unwrap().brushes[0].position[1] += 2.;
    let merged = forge_session::merge(&base, &x, &y).unwrap();
    assert_eq!(merged.workshop.unwrap().brushes[0].position, [1., 2., 0.]);
}
#[test]
fn tiling_undo_preserves_another_authors_face_edits() {
    let mut base = bsp_workshop::example().unwrap();
    base.workshop.as_mut().unwrap().brushes[0].world_uv = false;
    let mut tiled = base.clone();
    tiled.workshop.as_mut().unwrap().brushes[0].world_uv = true;
    let mut painted = base.clone();
    painted.workshop.as_mut().unwrap().brushes[0].faces[0].uv_offset[1] = 0.25;
    let author = id();
    let journal = Journal::new(base).unwrap();
    let first = journal.propose(&id(), &author, 0, tiled).unwrap();
    let both = first.propose(&id(), &id(), 0, painted.clone()).unwrap();
    let room = &both.document.workshop.as_ref().unwrap().brushes[0];
    assert!(room.world_uv);
    assert_eq!(room.faces[0].uv_offset[1], 0.25);
    let undone = both.reverse(&id(), &author, false).unwrap();
    assert_eq!(undone.document, painted);
    let redone = undone.reverse(&id(), &author, true).unwrap();
    assert_eq!(redone.document, both.document);
}

fn corridor(dx: f64, dy: f64, fraction: Option<f64>) -> spark_core::quickforge::QuickForgeDocument {
    let mut doc = bsp_workshop::example().unwrap();
    doc.materials.push(spark_core::quickforge::ForgeMaterial {
        id: "door".into(),
        name: "+exactportal".into(),
        shader_path: None,
        color: [0., 1., 0.],
    });
    let workshop = doc.workshop.as_mut().unwrap();
    workshop.brushes[1].position = [dx, dy, 0.];
    if let Some(fraction) = fraction {
        // The example runs from X=7 to X=21. Face 3 points toward positive X.
        let x = 21. + dx - 14. * fraction;
        workshop.portals.push(bsp_workshop::Portal {
            id: "gate".into(),
            material_id: "door".into(),
            fit: Some(bsp_workshop::PortalFit {
                brush_id: "corridor".into(),
                face_id: "face-3".into(),
                fraction,
            }),
            points: vec![
                [x, dy - 2., 0.],
                [x, dy + 2., 0.],
                [x, dy + 2., 3.],
                [x, dy - 2., 3.],
            ],
        });
    }
    doc
}

fn assert_corridor(doc: &spark_core::quickforge::QuickForgeDocument, dx: f64, dy: f64, f: f64) {
    let mut expected = corridor(dx, dy, Some(f));
    let ring = &mut expected.workshop.as_mut().unwrap().portals[0].points;
    let first = doc.workshop.as_ref().unwrap().portals[0].points[0];
    // Changing the first corner is fine. Reversing the portal is not.
    let index = ring.iter().position(|p| *p == first).unwrap();
    ring.rotate_left(index);
    assert_eq!(doc, &expected);
}

#[test]
fn attaching_a_portal_and_moving_the_passage_merge_in_either_order() {
    let base = corridor(0., 0., None);
    let attached = corridor(0., 0., Some(0.5));
    let moved = corridor(0.5, 0., None);
    for (a, b) in [(&attached, &moved), (&moved, &attached)] {
        assert_corridor(&forge_session::merge(&base, a, b).unwrap(), 0.5, 0., 0.5);
    }
    let x = corridor(0.5, 0., Some(0.5));
    let y = corridor(0., 1., Some(0.5));
    assert_corridor(&forge_session::merge(&attached, &x, &y).unwrap(), 0.5, 1., 0.5);
    let mut reversed = attached.clone();
    reversed.workshop.as_mut().unwrap().portals[0].points.reverse();
    assert!(forge_session::merge(&attached, &x, &reversed).is_err());
    assert!(forge_session::merge(&attached, &reversed, &x).is_err());
}

#[test]
fn grouped_doorways_keep_authored_order_and_undo_restores_the_original_slot() {
    let base = corridor(0., 0., None);
    let mut rooms = corridor(0., 0., Some(0.5));
    let mut second = rooms.workshop.as_ref().unwrap().portals[0].clone();
    second.id = "a-second".into();
    second.fit.as_mut().unwrap().fraction = 0.75;
    for point in &mut second.points {
        point[0] = 10.5;
    }
    rooms.workshop.as_mut().unwrap().portals.push(second);
    let author = id();
    let journal = Journal::new(base).unwrap();
    let added = journal.propose(&id(), &author, 0, rooms.clone()).unwrap();
    assert_eq!(added.document, rooms);
    let mut removed = rooms.clone();
    removed.workshop.as_mut().unwrap().portals.remove(0);
    let deleted = added.propose(&id(), &author, 1, removed.clone()).unwrap();
    let restored = deleted.reverse(&id(), &author, false).unwrap();
    assert_eq!(restored.document, rooms);
    assert_eq!(restored.reverse(&id(), &author, true).unwrap().document, removed);
}

#[test]
fn fitted_portal_position_undo_preserves_peer_translation_and_rejects_competing_slides() {
    let journal = Journal::new(corridor(0., 0., Some(0.5))).unwrap();
    let author = id();
    let first = journal
        .propose(&id(), &author, 0, corridor(0., 0., Some(0.25)))
        .unwrap();
    let both = first
        .propose(&id(), &id(), 0, corridor(0.5, 0., Some(0.5)))
        .unwrap();
    assert!(both.propose(&id(), &id(), 0, corridor(0., 0., Some(0.75))).is_err());
    assert_corridor(&both.document, 0.5, 0., 0.25);
    let undo = both.reverse(&id(), &author, false).unwrap();
    assert_corridor(&undo.document, 0.5, 0., 0.5);
    let redo = undo.reverse(&id(), &author, true).unwrap();
    assert_corridor(&redo.document, 0.5, 0., 0.25);
}

#[test]
fn live_doorway_lease_tracks_authored_changes_in_both_orders() {
    use spark_core::studio_session::{Guest, Host, Peer};
    use std::{net::Ipv4Addr, time::Duration};
    for slide_first in [true, false] {
        let root = tempfile::tempdir().unwrap();
        let base = corridor(0., 0., Some(0.5));
        let host = Host::persistent(
            base.clone(), Ipv4Addr::LOCALHOST, None, &root.path().join("session"), "Owner", true,
        ).unwrap();
        let join = |name| {
            let (guest, view) = Guest::join_studio(
                &host.endpoint.to_string(), &host.key(), host.certificate.as_deref(),
                name, None, Duration::from_secs(3),
            ).unwrap();
            assert!(view.encrypted && view.durable);
            Peer::Guest(guest)
        };
        let slider = join("Door");
        let mover = join("Passage");
        let slide = || slider.propose(0, corridor(0., 0., Some(0.51))).unwrap();
        let translate = || mover.propose(0, corridor(0., 0.5, Some(0.5))).unwrap();
        if slide_first {
            slide();
            translate();
        } else {
            translate();
            slide();
        }
        let merged = mover.poll().unwrap();
        assert_eq!(merged.revision, 2);
        assert_corridor(&merged.document, 0., 0.5, 0.51);
        assert_eq!(slider.poll().unwrap().document, merged.document);
        let undo = slider.reverse(&id(), false).unwrap();
        assert_corridor(&undo.document, 0., 0.5, 0.5);
        let redo = slider.reverse(&id(), true).unwrap();
        assert_eq!(mover.poll().unwrap().document, redo.document);
        assert_corridor(&redo.document, 0., 0.5, 0.51);
        mover.leave();
        slider.leave();
        host.close();
    }
}

#[test]
fn fixed_rings_and_direct_door_edits_remain_exclusive() {
    let mut base = corridor(0., 0., Some(0.5));
    let target = ["workshop/portals/gate/structure"];
    let mut next = corridor(0., 0., Some(0.51));
    assert_eq!(forge_session::structural_targets(&base, &next), target);
    assert_eq!(forge_session::structural_targets(&base, &corridor(0., 0., None)), target);
    base.workshop.as_mut().unwrap().portals[0].fit = None;
    next.workshop.as_mut().unwrap().portals[0].fit = None;
    assert_eq!(forge_session::structural_targets(&base, &next), target);
}

#[test]
fn topology_is_atomic_and_edit_delete_conflicts_do_not_mutate_accepted_source() {
    let base = bsp_workshop::example().unwrap();
    let mut a = base.clone();
    let mut b = base.clone();
    for p in &mut a.workshop.as_mut().unwrap().brushes[0].vertices {
        p[0] *= 1.1;
    }
    b.workshop.as_mut().unwrap().brushes[0].faces[0].uv_offset[0] = 0.25;
    assert!(forge_session::merge(&base, &a, &b)
        .unwrap_err()
        .to_string()
        .contains("topology/material"));
    let preserved = b.clone();
    assert!(forge_session::merge(&base, &a, &b).is_err());
    assert_eq!(b, preserved);
    b.workshop.as_mut().unwrap().brushes.remove(0);
    assert!(forge_session::merge(&base, &a, &b).is_err());
    let targets = forge_session::structural_targets(&base, &a);
    assert_eq!(targets, vec!["workshop/brushes/room-a/structure"]);
}
#[test]
fn invalid_combined_material_references_are_rejected_before_a_shared_commit() {
    let base = bsp_workshop::example().unwrap();
    let mut a = base.clone();
    a.workshop.as_mut().unwrap().brushes[0].faces[0].material_id = "absent".into();
    assert!(forge_session::merge(&base, &a, &base).is_err());
    assert_eq!(forge_session::merge(&base, &base, &base).unwrap(), base);
}
#[test]
fn sustained_workshop_edits_bound_history_and_recover_acknowledged_author_undo() {
    use spark_core::studio_journal::Storage;
    let base = bsp_workshop::example().unwrap();
    let mut journal = Journal::new(base.clone()).unwrap();
    let a = id();
    let b = id();
    let first_id = id();
    let mut first = base.clone();
    first.workshop.as_mut().unwrap().brushes[0].position[0] = 0.125;
    journal = journal.propose(&first_id, &a, 0, first.clone()).unwrap();
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("session");
    let mut storage = Storage::create(&root, &journal).unwrap();
    for i in 1..1100 {
        let mut next = journal.document.clone();
        let (author, brush) = if i % 2 == 0 { (&a, 0) } else { (&b, 2) };
        next.workshop.as_mut().unwrap().brushes[brush].faces[0].uv_offset[0] = i as f64 / 4096.;
        journal = journal
            .propose(&id(), author, journal.revision, next)
            .unwrap();
        if i % 100 == 0 {
            storage.store(&journal).unwrap();
        }
        assert!(journal.transactions.len() <= 100);
    }
    storage.store(&journal).unwrap();
    drop(storage);
    let (_, restored) = Storage::open(&root).unwrap();
    assert_eq!(restored.document, journal.document);
    assert_eq!(restored.revision, 1100);
    assert_eq!(restored.transactions.len(), 100);
    assert_eq!(restored.acknowledged_operations(), 1100);
    assert_eq!(
        restored.propose(&first_id, &a, 0, first).unwrap().document,
        journal.document
    );
    let peer_brush = restored.document.workshop.as_ref().unwrap().brushes[2].clone();
    let undone = restored.reverse(&id(), &a, false).unwrap();
    assert_eq!(
        undone.document.workshop.as_ref().unwrap().brushes[2],
        peer_brush
    );
    assert_eq!(
        undone.reverse(&id(), &a, true).unwrap().document,
        restored.document
    );
}
