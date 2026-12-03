use spark_core::{creative::{CameraShot,CreatorStudio,EngineMachinima},project::Project};
mod common;
#[test]
fn existing_cache_validation_refuses_pending_native_take_before_any_job_or_copy(){
    use spark_core::{build::{self,Toolchain},maps};
    use std::sync::{Arc,atomic::AtomicBool};
    let dir=tempfile::tempdir().unwrap();let path=dir.path().join("fixture.map");std::fs::write(&path,common::fixture(13)).unwrap();
    let mut inspection=maps::inspect_map(&path,None).unwrap();inspection.header.build="synthetic gate fixture".into();
    let mut p=Project::new("Pending camera");p.scene=inspection.objects.clone();
    p.studio=Some(serde_json::from_value(serde_json::json!({"schemaVersion":1,"missions":[],"shots":[],"server":{"name":"Test","runtime":"mcc","maxPlayers":1,"publicListing":false,"rotation":[]},"playtests":[],"engineMachinima":{"enabled":true,"playback":"fixed","autoStart":false}})).unwrap());
    let jobs=dir.path().join("jobs");
    let result=build::validate_existing_cache(&p,&inspection,&Toolchain::default(),&jobs,&uuid::Uuid::new_v4().to_string(),Arc::new(AtomicBool::new(false)),|_|{});
    assert!(result.unwrap_err().to_string().contains("changes require extraction and rebuilding"));assert!(!jobs.exists());
}
#[test]
fn build_receipts_track_native_camera_and_recovery_inputs_but_preserve_old_metadata_hashes(){
    let mut p=Project::new("Native fingerprint test");let original=p.fingerprint().unwrap();p.conversion_profile=Some("faithful".into());assert_eq!(p.fingerprint().unwrap(),original);p.conversion_profile=Some("zombie-recovery".into());assert_ne!(p.fingerprint().unwrap(),original);p.conversion_profile=None;
    let mut studio:CreatorStudio=serde_json::from_value(serde_json::json!({"schemaVersion":1,"missions":[],"shots":[],"server":{"name":"Test","runtime":"mcc","maxPlayers":1,"publicListing":false,"rotation":[]},"playtests":[]})).unwrap();
    studio.shots.push(CameraShot{id:"one".into(),name:"Camera".into(),duration_ms:1000,camera_position:[0.,-5.,2.],look_at:[0.,0.,1.],fov:70.,subtitle:String::new(),camera_marker:None,roll:None,easing:None});p.studio=Some(studio);assert_eq!(p.fingerprint().unwrap(),original);
    p.studio.as_mut().unwrap().engine_machinima=Some(EngineMachinima{enabled:true,playback:"fixed".into(),camera_id:Some("one".into()),take_id:None,auto_start:false});let take=p.fingerprint().unwrap();assert_ne!(take,original);p.studio.as_mut().unwrap().shots[0].camera_position[0]=-0.;assert_eq!(p.fingerprint().unwrap(),take);p.studio.as_mut().unwrap().shots[0].camera_position[0]=3.;assert_ne!(p.fingerprint().unwrap(),take);let moved=p.fingerprint().unwrap();p.studio.as_mut().unwrap().server.name="Only authoring metadata changed".into();assert_eq!(p.fingerprint().unwrap(),moved);

    let studio = p.studio.as_mut().unwrap();
    studio.shots.push(CameraShot { id: "outside".into(), ..studio.shots[0].clone() });
    studio.camera_takes.push(spark_core::creative::CameraTake {
        id: "range".into(), name: "Arrival".into(), first_shot_id: "one".into(), last_shot_id: "one".into(),
    });
    let options = studio.engine_machinima.as_mut().unwrap();
    options.take_id = Some("range".into());
    options.playback = "sequence".into();
    let named = p.fingerprint().unwrap();
    let studio = p.studio.as_mut().unwrap();
    studio.shots[1].camera_position[0] = 9.;
    studio.camera_takes[0].name = "Renamed take".into();
    studio.camera_notes.insert("one".into(), "Wait for the door cue".into());
    assert_eq!(p.fingerprint().unwrap(), named);
    let reopened: Project = serde_json::from_slice(&serde_json::to_vec(&p).unwrap()).unwrap();
    let notes = &reopened.studio.unwrap().camera_notes;
    assert_eq!(notes.get("one").map(String::as_str), Some("Wait for the door cue"));
    let marker = spark_core::creative::CameraTimelineMarker {
        id: "cue".into(), label: "Door cue".into(), at_ms: 350,
    };
    p.studio.as_mut().unwrap().camera_markers.push(marker);
    p.studio.as_ref().unwrap().validate().unwrap();
    assert_eq!(p.fingerprint().unwrap(), named);
    let reopened: Project = serde_json::from_slice(&serde_json::to_vec(&p).unwrap()).unwrap();
    assert_eq!(reopened.studio.unwrap().camera_markers[0].at_ms, 350);
    p.studio.as_mut().unwrap().actor_pose_cues.push(spark_core::creative::ActorPoseCue {
        at_ms: 200, position: [1.0, 2.0, 3.0], yaw: 1.2,
    });
    p.studio.as_ref().unwrap().validate().unwrap();
    assert_eq!(p.fingerprint().unwrap(), named);
    let reopened: Project = serde_json::from_slice(&serde_json::to_vec(&p).unwrap()).unwrap();
    assert_eq!(reopened.studio.unwrap().actor_pose_cues[0].position, [1.0, 2.0, 3.0]);
    p.studio.as_mut().unwrap().actor_animation_cues.push(spark_core::creative::ActorAnimationCue {
        at_ms: 350, asset_id: "10000000-0000-4000-8000-000000000001".into(),
    });
    p.studio.as_ref().unwrap().validate().unwrap();
    assert_eq!(p.fingerprint().unwrap(), named);
    let reopened: Project = serde_json::from_slice(&serde_json::to_vec(&p).unwrap()).unwrap();
    assert_eq!(reopened.studio.unwrap().actor_animation_cues[0].at_ms, 350);
    let dialogue = spark_core::creative::DialogueCue {
        id: "hold".into(), start_ms: 250, end_ms: 750, text: "Hold your position.".into(), sound_emitter_id: None,
    };
    p.studio.as_mut().unwrap().dialogue_cues.push(dialogue.clone());
    p.studio.as_ref().unwrap().validate().unwrap();
    assert_eq!(p.fingerprint().unwrap(), named);
    let reopened: Project = serde_json::from_slice(&serde_json::to_vec(&p).unwrap()).unwrap();
    assert_eq!(reopened.studio.unwrap().dialogue_cues[0].text, "Hold your position.");
    let studio = p.studio.as_mut().unwrap();
    studio.dialogue_cues.push(spark_core::creative::DialogueCue {
        id: "overlap".into(), start_ms: 500, ..dialogue
    });
    assert!(studio.validate().is_err());
    studio.dialogue_cues.pop();
    p.studio.as_mut().unwrap().shots[0].camera_position[0] = 12.;
    assert_ne!(p.fingerprint().unwrap(), named);
}

#[test]
fn existing_cache_validation_refuses_unbuilt_rules_and_changed_inspection_without_creating_jobs(){
    use spark_core::{build::{self,Toolchain},maps,project::Source};
    use std::sync::{Arc,atomic::AtomicBool};
    let dir=tempfile::tempdir().unwrap();let path=dir.path().join("fixture.map");std::fs::write(&path,common::fixture(609)).unwrap();
    let mut inspection=maps::inspect_map(&path,None).unwrap();inspection.header.build="synthetic gate fixture".into();
    let mut p=Project::new("Existing CE");p.scene=inspection.objects.clone();
    p.source=Some(Source{original_path:path.clone(),preserved_path:path.clone(),sha256:inspection.sha256.clone(),cache_version:609,engine:inspection.header.engine.clone(),scenario_path:inspection.scenario_path.clone(),archive:None,resource_directory:None,resource_sha256:Default::default(),audio_resources:None});
    let jobs=dir.path().join("jobs");
    let check=|p:&Project,i:&maps::MapInspection|build::validate_existing_cache(p,i,&Toolchain::default(),&jobs,&uuid::Uuid::new_v4().to_string(),Arc::new(AtomicBool::new(false)),|_|{}).unwrap_err().to_string();
    let mut changed=p.clone();changed.firefight=Some(spark_core::firefight::default_config());
    assert!(check(&changed,&inspection).contains("changes require extraction and rebuilding"));
    inspection.sha256="f".repeat(64);assert!(check(&p,&inspection).contains("source identity"));
    inspection.header.compressed=true;assert!(check(&p,&inspection).contains("standard MCC13 or CE609"));
    inspection.header.compressed=false;inspection.header.version=7;assert!(check(&p,&inspection).contains("standard MCC13 or CE609"));
    assert!(!jobs.exists());
}
#[test]
#[ignore="Requires an explicitly owned real CE cache, installed Invader and disposable jobs"]
fn installed_existing_ce_cache_validates_exact_output_and_preserves_source(){
    use spark_core::{build::{self,Toolchain},maps,project::Source};
    use std::{path::PathBuf,sync::{Arc,atomic::AtomicBool}};
    let source=PathBuf::from(std::env::var_os("SPARK_NATIVE_CE_SOURCE_CACHE").expect("Owned CE cache"));
    let jobs=PathBuf::from(std::env::var_os("SPARK_NATIVE_CE_SOURCE_JOBS").expect("Disposable jobs"));
    let invader=PathBuf::from(std::env::var_os("SPARK_NATIVE_CE_SOURCE_INVADER").expect("Installed Invader"));
    let before=maps::hash_file(&source).unwrap();let inspection=maps::inspect_map(&source,None).unwrap();assert_eq!(inspection.header.version,609);
    let mut p=Project::new("Unchanged native CE");p.scene=inspection.objects.clone();
    p.source=Some(Source{original_path:source.clone(),preserved_path:source.clone(),sha256:before.clone(),cache_version:609,engine:inspection.header.engine.clone(),scenario_path:inspection.scenario_path.clone(),archive:None,resource_directory:None,resource_sha256:Default::default(),audio_resources:None});
    let record=build::validate_existing_cache(&p,&inspection,&Toolchain{invader_directory:Some(invader),..Default::default()},&jobs,&uuid::Uuid::new_v4().to_string(),Arc::new(AtomicBool::new(false)),|e|println!("{}",e.message)).unwrap();
    assert_eq!(record.target,"ce-existing");assert_eq!(record.status,"validated");assert_eq!(record.sha256.as_deref(),Some(before.as_str()));
    assert_eq!(maps::hash_file(record.output.as_ref().unwrap()).unwrap(),before);assert_eq!(maps::hash_file(&source).unwrap(),before);
    println!("Existing CE609 validation exact readback: {before}; original unchanged; no compilation/gameplay claim");
}
