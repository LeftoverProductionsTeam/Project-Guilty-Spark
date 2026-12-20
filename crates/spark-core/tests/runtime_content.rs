mod common;
use spark_core::{runtime::*, runtime_content::prepare_ce_resources};
use std::{fs, path::Path};
fn bank(kind: u32) -> Vec<u8> {
    let mut b = vec![0; 80];
    common::put_u32(&mut b, 0, kind);
    common::put_u32(&mut b, 4, 16);
    common::text(&mut b, 16, "sound/test");
    common::put_u32(&mut b, 8, 64);
    common::put_u32(&mut b, 12, 1);
    common::put_u32(&mut b, 64, 0);
    common::put_u32(&mut b, 68, 8);
    common::put_u32(&mut b, 72, 48);
    b
}
fn content(root: &Path, version: u32) {
    fs::create_dir_all(root.join("maps")).unwrap();
    fs::write(root.join("maps/ui.map"), common::fixture(version)).unwrap();
}
fn source(root: &Path) {
    content(root, 609);
    for (name, kind) in [("bitmaps.map", 1), ("sounds.map", 2), ("loc.map", 3)] {
        fs::write(root.join("maps").join(name), bank(kind)).unwrap();
    }
}
#[test]
fn ce_banks_publish_once_with_independent_bytes_and_preserved_sources() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    source(a.path());
    content(b.path(), 5);
    let first = prepare_ce_resources(b.path(), a.path()).unwrap();
    assert_eq!(first.copied.len(), 3);
    assert_eq!(first.bytes_copied, 240);
    let next = prepare_ce_resources(b.path(), a.path()).unwrap();
    assert_eq!(next.reused.len(), 3);
    assert_eq!(next.bytes_copied, 0);
    fs::write(b.path().join("maps_ce/sounds.map"), b"changed output").unwrap();
    assert_eq!(fs::read(a.path().join("maps/sounds.map")).unwrap(), bank(2));
    assert!(prepare_ce_resources(b.path(), a.path())
        .unwrap_err()
        .to_string()
        .contains("not overwritten"));
    assert!(fs::read_dir(b.path().join("maps_ce"))
        .unwrap()
        .all(|item| !item
            .unwrap()
            .file_name()
            .to_string_lossy()
            .ends_with(".part")));
}
#[test]
fn wrong_native_source_and_corrupted_index_never_create_target_banks() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    source(a.path());
    content(b.path(), 5);
    fs::write(a.path().join("maps/ui.map"), common::fixture(13)).unwrap();
    assert!(prepare_ce_resources(b.path(), a.path()).is_err());
    fs::write(a.path().join("maps/ui.map"), common::fixture(609)).unwrap();
    let mut broken = bank(3);
    common::put_u32(&mut broken, 72, u32::MAX);
    fs::write(a.path().join("maps/loc.map"), broken).unwrap();
    assert!(prepare_ce_resources(b.path(), a.path()).is_err());
    assert!(!b.path().join("maps_ce").exists());
}
#[test]
fn conflicting_target_bank_and_wrong_ui_are_preserved_without_partial_setup() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    source(a.path());
    content(b.path(), 5);
    fs::create_dir(b.path().join("maps_ce")).unwrap();
    fs::write(b.path().join("maps_ce/loc.map"), b"user resource").unwrap();
    assert!(prepare_ce_resources(b.path(), a.path()).is_err());
    assert!(!b.path().join("maps_ce/bitmaps.map").exists());
    assert_eq!(
        fs::read(b.path().join("maps_ce/loc.map")).unwrap(),
        b"user resource"
    );
    content(b.path(), 609);
    assert!(prepare_ce_resources(b.path(), a.path()).is_err());
}
fn profile(root: &Path, id: &str, exe: &str) -> RuntimeRegistration {
    let path = root.join(exe);
    let signature: &[u8] = if cfg!(windows) {
        b"MZ\0\0synthetic-test"
    } else if cfg!(target_os = "macos") {
        b"\xcf\xfa\xed\xfesynthetic-test"
    } else {
        b"\x7fELFsynthetic-test"
    };
    fs::write(&path, signature).unwrap();
    RuntimeRegistration {reviewed_companion:None,
        id: id.into(),
        runtime_id: RuntimeId::OpenCe,
        root: root.into(),
        executable: path,
        data_root: None,
        version: None,
        network_version: None,
    }
}
#[test]
fn alternate_engines_survive_activation_and_failed_switches() {
    let t = tempfile::tempdir().unwrap();
    let a = profile(t.path(), "upstream", "upstream.exe");
    let b = profile(t.path(), "faber", "faber.exe");
    let mut items = vec![];
    remember_registration(&mut items, a.clone()).unwrap();
    remember_registration(&mut items, b.clone()).unwrap();
    assert_eq!(items.len(), 2);
    assert_eq!(items[0].id, "faber");
    activate_registration(&mut items, "upstream").unwrap();
    assert_eq!(items[0].id, "upstream");
    assert_eq!(items[1].id, "faber");
    fs::remove_file(&b.executable).unwrap();
    assert!(activate_registration(&mut items, "faber").is_err());
    assert_eq!(items[0].id, "upstream");
    assert_eq!(items.len(), 2);
    let mut other = a.clone();
    other.runtime_id = RuntimeId::ChupathingyCe;
    assert!(remember_registration(&mut items, other).is_err());
    assert_eq!(items.len(), 2);
}
#[test]
fn shared_launch_cannot_trust_names_versions_or_wrong_runtime_families() {
    let t = tempfile::tempdir().unwrap();
    let shared = tempfile::tempdir().unwrap();
    content(shared.path(), 5);
    let mut p = profile(t.path(), "faber", "halo.exe");
    p.data_root = Some(shared.path().into());
    p.version = Some("234".into());
    assert!(prepare_launch(&p)
        .unwrap_err()
        .to_string()
        .contains("no verified shared-folder"));
    assert_eq!(
        shared_content_interface(
            RuntimeId::OpenCe,
            "5c7368529b3ab0856f3987b1a03c62aa34c18e63ab833d35e385c8b61e2597e3"
        ),
        Some("openCe")
    );
    assert_eq!(
        shared_content_interface(
            RuntimeId::ChupathingyCe,
            "5c7368529b3ab0856f3987b1a03c62aa34c18e63ab833d35e385c8b61e2597e3"
        ),
        None
    );
}
#[test]
fn redirected_shared_content_is_rejected() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    let external = tempfile::tempdir().unwrap();
    source(a.path());
    content(b.path(), 5);
    #[cfg(windows)]
    assert!(std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(b.path().join("maps_ce"))
        .arg(external.path())
        .output()
        .unwrap()
        .status
        .success());
    #[cfg(unix)]
    std::os::unix::fs::symlink(external.path(), b.path().join("maps_ce")).unwrap();
    assert!(prepare_ce_resources(b.path(), a.path()).is_err());
    assert_eq!(fs::read_dir(external.path()).unwrap().count(), 0);
}

#[test]
fn downloaded_map_installation_checks_native_identity_and_never_overwrites() {
    let root = tempfile::tempdir().unwrap();
    content(root.path(), 5);
    let source = tempfile::tempdir().unwrap();
    let path = source.path().join("fixture.map");
    fs::write(&path, common::fixture(609)).unwrap();
    let hash = spark_core::maps::hash_file(&path).unwrap();
    let first = spark_core::runtime_content::install_map(root.path(), &path, &hash, "fixture", 609)
        .unwrap();
    assert!(!first.reused);
    assert_eq!(first.relative_path, "maps_ce/fixture.map");
    assert!(
        spark_core::runtime_content::install_map(root.path(), &path, &hash, "fixture", 609)
            .unwrap()
            .reused
    );
    for (name, version, h) in [
        ("../fixture", 609, hash.clone()),
        ("other", 609, hash.clone()),
        ("fixture", 5, hash.clone()),
        ("fixture", 609, "0".repeat(64)),
    ] {
        assert!(
            spark_core::runtime_content::install_map(root.path(), &path, &h, name, version)
                .is_err()
        );
    }
    fs::write(
        root.path().join("maps_ce/fixture.map"),
        b"different user map",
    )
    .unwrap();
    assert!(
        spark_core::runtime_content::install_map(root.path(), &path, &hash, "fixture", 609)
            .is_err()
    );
    assert_eq!(
        fs::read(root.path().join("maps_ce/fixture.map")).unwrap(),
        b"different user map"
    );
    assert_eq!(spark_core::maps::hash_file(&path).unwrap(), hash);
}

#[test]
fn imported_ce_map_validates_identity_before_copying_resources() {
    use spark_core::runtime_content::install_map_with_resources;

    let root = tempfile::tempdir().unwrap();
    let ce = tempfile::tempdir().unwrap();
    content(root.path(), 5);
    source(ce.path());
    let map = ce.path().join("fixture.map");
    fs::write(&map, common::fixture(609)).unwrap();
    let hash = spark_core::maps::hash_file(&map).unwrap();
    let bitmap_bank = root.path().join("maps_ce/bitmaps.map");

    assert!(
        install_map_with_resources(root.path(), &map, &hash, "other", 609, Some(ce.path()))
            .is_err()
    );
    assert!(!bitmap_bank.exists());
    assert!(!root.path().join("maps_ce/other.map").exists());

    let installed =
        install_map_with_resources(root.path(), &map, &hash, "fixture", 609, Some(ce.path()))
            .unwrap();
    assert!(!installed.reused);
    assert_eq!(installed.sha256, hash);
    assert_eq!(
        spark_core::maps::hash_file(&root.path().join(&installed.relative_path)).unwrap(),
        hash
    );
    assert_eq!(fs::read(bitmap_bank).unwrap(), bank(1));
    assert_eq!(spark_core::maps::hash_file(&map).unwrap(), hash);
}

#[cfg(windows)]
#[test]
fn native_runtime_paths_keep_source_identity_and_allow_engine_slash_joins() {
    let root = tempfile::tempdir().unwrap();
    let source = root.path().join("shared Halo content");
    fs::create_dir_all(source.join("maps")).unwrap();
    let bytes=common::fixture(5);
    fs::write(source.join("maps/ui.map"), &bytes).unwrap();
    let canonical=fs::canonicalize(&source).unwrap();
    assert!(canonical.to_string_lossy().starts_with(r"\\?\"));
    let native=process_path(&canonical).unwrap();
    assert!(!native.to_string_lossy().starts_with(r"\\?\"));
    assert_eq!(fs::canonicalize(&native).unwrap(), canonical);
    assert_eq!(fs::read(format!("{}/maps/ui.map", native.display())).unwrap(), bytes);
    assert_eq!(fs::read(source.join("maps/ui.map")).unwrap(), bytes);
}

#[test]
fn ce_campaign_setup_is_distinct_from_invitation_setup_and_never_overwrites() {
    use spark_core::runtime_content::{install_ce_campaign, install_map_with_resources};
    let root = tempfile::tempdir().unwrap();
    let ce = tempfile::tempdir().unwrap();
    content(root.path(), 5);
    source(ce.path());
    let map = ce.path().join("fixture.map");
    let mut bytes = common::fixture(609);
    fs::write(&map, &bytes).unwrap();
    let install = |hash: &str| install_ce_campaign(root.path(), &map, hash, "fixture", ce.path());
    let multiplayer = spark_core::maps::hash_file(&map).unwrap();
    assert!(install(&multiplayer).is_err());
    bytes[0x60..0x62].fill(0);
    fs::write(&map, &bytes).unwrap();
    let solo = spark_core::maps::hash_file(&map).unwrap();
    assert!(install(&multiplayer).is_err());
    assert!(install_map_with_resources(root.path(), &map, &solo, "fixture", 609, Some(ce.path())).is_err());
    assert!(!root.path().join("maps_ce/bitmaps.map").exists());
    assert!(!install(&solo).unwrap().reused);
    assert!(install(&solo).unwrap().reused);
    bytes[0x40] ^= 1;
    fs::write(&map, &bytes).unwrap();
    assert!(install(&spark_core::maps::hash_file(&map).unwrap()).is_err());
    assert_eq!(spark_core::maps::hash_file(&root.path().join("maps_ce/fixture.map")).unwrap(), solo);
}

#[test]
fn shared_mcc_campaign_respects_the_active_folder_and_originals() {
    use spark_core::runtime_content::{install_mcc_campaign, install_map_with_resources};
    for folder in ["mcc_maps", "maps_mcc"] {
        let root = tempfile::tempdir().unwrap();
        content(root.path(), 5);
        fs::create_dir_all(root.path().join("mcc_maps")).unwrap();
        fs::create_dir_all(root.path().join(folder)).unwrap();
        let map = root.path().join("incoming.map");
        let mut bytes = common::fixture(13);
        fs::write(&map, &bytes).unwrap();
        let check = |hash: &str| spark_core::runtime_content::check_campaign_target(root.path(), "fixture", 13, hash);
        assert!(spark_core::runtime_content::check_campaign_target(root.path(), "../fixture", 13, "").is_err());
        let install = |hash: &str| install_mcc_campaign(root.path(), &map, hash, "fixture");
        let multiplayer = spark_core::maps::hash_file(&map).unwrap();
        assert!(install(&multiplayer).is_err());
        bytes[0x60..0x62].fill(0);
        fs::write(&map, &bytes).unwrap();
        let solo = spark_core::maps::hash_file(&map).unwrap();
        assert!(install(&multiplayer).is_err());
        assert!(install_map_with_resources(root.path(), &map, &solo, "fixture", 13, None).is_err());
        check(&solo).unwrap();
        assert!(!root.path().join(folder).join("fixture.map").exists());
        let result = install(&solo).unwrap();
        assert_eq!(result.relative_path, format!("{folder}/fixture.map"));
        check(&solo).unwrap();
        assert!(check(&multiplayer).is_err());
        assert!(!result.reused);
        assert!(install(&solo).unwrap().reused);
        bytes[0x40] ^= 1;
        fs::write(&map, &bytes).unwrap();
        assert!(install(&spark_core::maps::hash_file(&map).unwrap()).is_err());
        assert_eq!(spark_core::maps::hash_file(&root.path().join(result.relative_path)).unwrap(), solo);
    }
}

#[test]
fn campaign_picker_reads_only_matching_installed_campaign_headers() {
    use spark_core::runtime_content::campaign_destinations;
    let root = tempfile::tempdir().unwrap();
    for (folder, version) in [("maps_ce",609),("mcc_maps",13)] {
        let dir = root.path().join(folder);
        fs::create_dir(&dir).unwrap();
        let path = dir.join("fixture.map");
        let mut map = common::fixture(version);
        fs::write(&path,&map).unwrap();
        assert!(campaign_destinations(root.path(),version).unwrap().is_empty());
        map[0x60..0x62].fill(0);
        fs::write(&path,&map).unwrap();
        fs::write(dir.join("renamed.map"), &map).unwrap();
        fs::write(dir.join("broken.map"), b"bad").unwrap();
        assert_eq!(campaign_destinations(root.path(),version).unwrap(),["fixture"]);
    }
    fs::create_dir(root.path().join("maps_mcc")).unwrap();
    assert!(campaign_destinations(root.path(),13).unwrap().is_empty());
    assert!(campaign_destinations(root.path(),5).is_err());
}

#[test]
fn ordered_campaign_publishes_once_after_all_chapters_match() {
    use spark_core::runtime_content::install_campaign_set;
    let root = tempfile::tempdir().unwrap();
    content(root.path(), 5);
    let mut maps = Vec::new();
    for name in ["chapter", "another"] {
        let mut bytes = common::fixture(13);
        bytes[0x60..0x62].fill(0);
        bytes[0x20..0x27].copy_from_slice(name.as_bytes());
        let path = root.path().join(format!("{name}.map"));
        fs::write(&path, &bytes).unwrap();
        maps.push((name.to_owned(), path.clone(), spark_core::maps::hash_file(&path).unwrap()));
    }
    let dest = root.path().join("mcc_maps/night_shift");
    let mut bad = maps.clone();
    bad[1].2.clear();
    assert!(install_campaign_set(root.path(), "Night shift", &bad).is_err());
    assert!(!dest.exists());
    assert!(install_campaign_set(root.path(), "../night", &maps).is_err());
    assert!(install_campaign_set(root.path(), "Night shift", &[maps[0].clone(), maps[0].clone()]).is_err());
    assert_eq!(install_campaign_set(root.path(), "Night shift", &maps).unwrap(), "night_shift");
    maps.reverse();
    assert!(install_campaign_set(root.path(), "Night shift", &maps).is_err());
    let read = |file: &str| -> serde_json::Value {
        serde_json::from_slice(&fs::read(dest.join(file)).unwrap()).unwrap()
    };
    assert_eq!(read("ModInfo.json")["GameModContents"]["HasCampaign"], true);
    let order = read("CampaignInfo.json");
    for (index, (name, _, hash)) in maps.iter().rev().enumerate() {
        assert_eq!(read(order["CampaignMaps"][index].as_str().unwrap())["ScenarioFile"], name.as_str());
        assert_eq!(&spark_core::maps::hash_file(&dest.join(format!("{name}.map"))).unwrap(), hash);
    }
}
