//! Owner-run end-to-end Workshop build, using the production isolated compiler.
use spark_core::{
    bsp_workshop as w,
    forge_build::{self, ForgeToolchain},
    project::{self, Project},
    quickforge as q,
};
use std::{
    fs,
    path::Path,
    sync::{atomic::AtomicBool, Arc},
};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let a: Vec<_> = std::env::args().collect();
    if a.len() < 5 {
        return Err("qa_bsp_workshop <H1A kit> <owned source tags> <Invader> <fresh acceptance directory> [--ce] [--logic | --campaign-draft [--include-sound MAP TAG] [--include-machine MAP TAG]] [--snapshot frozen-project.gsproject]".into());
    }
    let mut sound=None;
    let mut backing=None;
    let mut machine=None;
    let mut snapshot=None;let mut i=5;
    while i<a.len(){match a[i].as_str(){
        "--include-machine" if i+2<a.len()&&machine.is_none()=>{machine=Some((&a[i+1],&a[i+2]));i+=3;},
        "--include-backing" if i+2<a.len()&&backing.is_none()=>{backing=Some((&a[i+1],&a[i+2]));i+=3;},
        "--include-sound" if i+2<a.len()&&sound.is_none()=>{sound=Some((&a[i+1],&a[i+2]));i+=3;},
        "--ce"|"--logic"|"--campaign-draft"=>i+=1,"--snapshot" if i+1<a.len()&&snapshot.is_none()=>{snapshot=Some(Path::new(&a[i+1]));i+=2;},_=>return Err("Unknown or incomplete acceptance argument".into())}}
    if snapshot.is_some()&&a.iter().any(|flag|flag=="--ce"||flag=="--logic"){return Err("A frozen snapshot is rebuilt exactly; do not combine it with template modifiers".into());}
    let ce = a.iter().any(|flag|flag=="--ce");
    let campaign = a.iter().any(|flag|flag=="--campaign-draft");
    if (sound.is_some()||backing.is_some()||machine.is_some())&&!campaign{return Err("Use asset imports only with --campaign-draft".into());}
    if campaign && (!ce || a.iter().any(|flag|flag=="--logic")) {
        return Err("Campaign draft requires --ce and cannot include the corridor fixture".into());
    }
    let root = Path::new(&a[4]);
    if root.exists() {
        return Err("Acceptance directory must be fresh".into());
    }
    fs::create_dir_all(root)?;
    let mut p = Project::new(if campaign {"VR Campaign"} else {"BSP Workshop two rooms"});
    let mut d = if campaign {q::create_arena("VR Campaign","vrCampaign")?} else {w::example()?};
    d.name = format!("bsp_workshop_{}", &p.id[..8]);
    d.sky_path = Some("levels/test/bloodgulch/bloodgulch".into());
    d.materials[0].name = "example_tutorial_metal_floor".into();
    d.materials[0].shader_path =
        Some("levels/test/tutorial/shaders/example_tutorial_metal_floor".into());
    if a.iter().any(|flag|flag=="--logic") {
        // Exact owned door mesh/collision readback is ±0.675 wide, 1.05 high,
        // with its closed face in the Y/Z plane. Fit the real corridor rather
        // than stretching the device or leaving a walk-around gap.
        let corridor=d.workshop.as_mut().unwrap().brushes.iter_mut().find(|b|b.id=="corridor").unwrap();
        corridor.scale=[1.,0.3375,0.35];
        for (i,start) in d.spawns.iter_mut().enumerate(){start.position=[4.+i as f32,0.,0.1];start.facing=0.;}
        // Owned stock SDK reference, not a synthetic native asset. All compiler
        // inputs are copied and hashed by the existing isolated build pipeline.
        d.placements.push(q::ForgePlacement { vehicle_spawn_flags: None, pickup_modes: None, hmv_physics:None, transport_signals:None, native_name: None,
            id:"benchmark-door".into(),name:"Corridor door".into(),
            tag_path:"levels/a10/devices/doors/door small/door small".into(),tag_class:"mach".into(),
            position:[14.,0.,0.],rotation:[0.,0.,0.],
            team:0,respawn_seconds:0,tag_id:None,source_project_id:None,source_sha256:None,
            visible:true,locked:false,published_asset_id:None,
        });
        d.logic=Some(serde_json::from_value(serde_json::json!({
            "schemaVersion":1,
            "triggers":[{"id":"benchmark-trigger","name":"Open corridor door","position":[14.,0.,1.5],"rotation":[0.,0.,0.],"dimensions":[6.,3.,3.],"visible":true,"locked":false}],
            "devices":[{"placementId":"benchmark-door","initialPosition":0.,"powered":true}],
            "rules":[{"id":"benchmark-open","name":"Enter → open corridor door","enabled":true,"once":false,
                "event":{"kind":"enter","triggerId":"benchmark-trigger"},
                "actions":[{"kind":"devicePosition","targetId":"benchmark-door","value":1.}]}]
        }))?);
    }
    if ce {
        d.runtime_id = spark_core::runtime::RuntimeId::HaloCustomEdition;
        d.materials[0].name = "cap_metal".into();
        d.materials[0].shader_path = Some("levels/test/bloodgulch/shaders/cap_metal".into());
        let target_id = uuid::Uuid::new_v4().to_string();
        p.active_build_target = Some(target_id.clone());
        p.build_targets.push(project::EngineBuildTarget {
            id: target_id,
            name: "Owner-extracted CE acceptance tagset".into(),
            runtime_id: d.runtime_id,
            builder: "invader-ce".into(),
            hek_directory: Some(a[1].clone().into()),
            hek_flavor: Some("h1aEk".into()),
            tags_directory: Some(a[2].clone().into()),
            invader_directory: Some(a[3].clone().into()),
            ce_compatible_tagset: true,
            open_sauce: false,
        });
    }
    if campaign {
        // Start with the editor's real template, then accept visual edits
        // through --snapshot. Never compile an unedited draft by accident.
        d.name = format!("vr_{}", &p.id[..8]);
        p.quick_forge = Some(d);
        for (class,source_tag) in [("snd!",sound),("snd!",backing),("mach",machine)] {
            let Some((map,path))=source_tag else {continue};
            use spark_core::{library::Library,build::Toolchain,tag_exchange,native_asset_imports};
            let library=Library::open(root)?;
            let (source,inspection)=library.import_map(Path::new(map),None)?;
            let names=inspection.tags.iter().filter(|tag|tag.class==class&&tag.path.replace('\\',"/").eq_ignore_ascii_case(path)).collect::<Vec<_>>();
            let [tag]=names.as_slice() else{return Err("Expected one matching native asset".into())};
            let tools=Toolchain{invader_directory:Some(a[3].clone().into()),base_tags_directory:Some(a[2].clone().into()),
                h1a_directory:Some(a[1].clone().into()),..Default::default()};
            let extracted=tag_exchange::extract_selected_tag(&source,&inspection,&tools,root,&uuid::Uuid::new_v4().to_string(),
                tag.id,Arc::new(AtomicBool::new(false)),|_|{})?;
            let binding=native_asset_imports::prepare(&p,&source,&inspection,&extracted,&tools,root,
                &uuid::Uuid::new_v4().to_string(),tag.id,&AtomicBool::new(false),|_|{})?;
            p.native_asset_imports.push(binding);
        }
        project::save_project(&root.join("campaign.gsproject"), &p)?;
        return Ok(());
    }
    d.materials.push(q::ForgeMaterial {
        id: "portal".into(),
        name: "+exactportal".into(),
        shader_path: None,
        color: [0., 1., 1.],
    });
    let (portal_width,portal_height)=if d.logic.is_some(){(0.675,1.05)}else{(2.,3.)};
    d.workshop.as_mut().unwrap().portals = [8., 20.]
        .iter()
        .enumerate()
        .map(|(i, x)| w::Portal {
        fit: None,
            id: format!("door-{i}"),
            material_id: "portal".into(),
            points: vec![[*x, -portal_width, 0.], [*x, portal_width, 0.], [*x, portal_width, portal_height], [*x, -portal_width, portal_height]],
        })
        .collect();
    let snapshot_hash=if let Some(path)=snapshot {
        // Rebuild the frozen pre-handoff source into a fresh diagnostic job.
        // Never replace the live project or its accepted external revisions.
        spark_core::reject_links(path)?;
        let hash=spark_core::maps::hash_file(path)?;
        p=project::load_project(path)?;
        d=p.quick_forge.clone().ok_or("Snapshot has no QuickForge source")?;
        if d.workshop.is_none() && !(d.template=="vrCampaign" && d.game_mode=="campaign"){
            return Err("Expected a BSP Workshop or VR campaign snapshot".into());
        }
        Some(hash)
    }else{None};
    let ce = d.runtime_id == spark_core::runtime::RuntimeId::HaloCustomEdition;
    let report = q::validate(&d)?;
    if !report.valid {
        return Err(format!("{:?}", report.issues).into());
    }
    p.quick_forge = Some(d.clone());
    let saved = root.join("workshop.gsproject");
    project::save_project(&saved, &p)?;
    let reopened = project::load_project(&saved)?;
    if reopened.quick_forge != p.quick_forge {
        return Err("Saved Workshop source changed on reopen".into());
    }
    let tools = ForgeToolchain {
        hek_directory: Some(a[1].clone().into()),
        hek_tags_directory: Some(a[2].clone().into()),
        invader_directory: Some(a[3].clone().into()),
        hek_flavor: Some("h1aEk".into()),
    };
    // Reuse only the owned QA draft's import library, never a live project folder.
    let mut build_root=root.to_path_buf();
    if !reopened.native_asset_imports.is_empty() {
        let managed=std::path::PathBuf::from(std::env::var("SPARK_GENERATED_ROOT")?).canonicalize()?;
        let draft=snapshot.and_then(Path::parent).ok_or("Missing source draft")?;
        let owned=managed.join("draft");
        spark_core::reject_links(&owned)?;
        if draft.canonicalize()?!=owned||root.canonicalize()?.parent()!=Some(managed.as_path()){
            return Err("Native imports require the isolated campaign draft and a sibling output".into());
        }
        let original=project::load_project(&draft.join("campaign.gsproject"))?;
        if original.id!=reopened.id||original.native_asset_imports!=reopened.native_asset_imports {
            return Err("The imported campaign source changed".into());
        }
        build_root=draft.join("jobs");
    }
    let receipt = forge_build::run_job(
        &reopened,
        &tools,
        &build_root,
        &uuid::Uuid::new_v4().to_string(),
        false,
        vec![],
        Arc::new(AtomicBool::new(false)),
        |e| eprintln!("{}: {}", e.phase, e.message),
    )?;
    fs::write(
        root.join("acceptance.json"),
        serde_json::to_vec_pretty(
            &serde_json::json!({"schemaVersion":1,"kind":if d.workshop.is_some(){"native-bsp-workshop-acceptance"}else{"native-campaign-acceptance"},"geometry":report,"receipt":receipt,"sourceReopenedExactly":true,"snapshotSourceSha256":snapshot_hash,"gameplayVerified":false,"runtime":if ce{"halo-custom-edition"}else{"mcc-h1a"},"customEditionBuildVerified":ce&&receipt.status=="validated"}),
        )?,
    )?;
    if let (Some(path),Some(expected))=(snapshot,snapshot_hash){if spark_core::maps::hash_file(path)?!=expected{return Err("Frozen input changed during diagnostic rebuild".into());}}
    if receipt.status != "validated" {
        return Err(receipt.blockers.join("\n").into());
    }
    println!("{}", serde_json::to_string_pretty(&receipt)?);
    Ok(())
}
