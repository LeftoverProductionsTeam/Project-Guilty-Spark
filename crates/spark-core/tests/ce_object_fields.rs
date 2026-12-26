//! Owned stock CE cache only. The edited map and extracted tags stay in this job's scratch.
use spark_core::{library::Library, maps, project::TagEdit, safe_relative, smart_edit};
use std::{
    fs,
    io::{Read, Seek},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};

fn invader(tools: &Path, work: &Path, tool: &str, args: &[String]) -> String {
    let exe = tools.join(format!("invader-{tool}.exe"));
    spark_core::reject_links(&exe).unwrap();
    // Same validators as the desktop direct-save path.
    let pin = match tool {
        "crc" => Some("b15603c344c590760a81816866d3834dbb117504a2c935e39c380d3c9ab391e9"),
        "info" => Some("e53229f0d65c0ec0df5ce70f77ab690776fc9e2eb720ba0c221dd4470f8deef4"),
        "extract" | "edit" => None,
        _ => unreachable!(),
    };
    if let Some(pin) = pin {
        assert_eq!(maps::hash_file(&exe).unwrap(), pin, "{tool}");
    }
    let mut output = tempfile::tempfile_in(work).unwrap();
    let mut child = Command::new(exe)
        .current_dir(work)
        .args(args)
        .stdin(Stdio::null())
        .stdout(output.try_clone().unwrap())
        .spawn()
        .unwrap();
    let start = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().unwrap() {
            break status;
        }
        if start.elapsed() > Duration::from_secs(30) {
            let _ = child.kill();
            let _ = child.wait();
            panic!("invader-{tool} timed out");
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    output.rewind().unwrap();
    let mut text = String::new();
    output.take(65537).read_to_string(&mut text).unwrap();
    assert!(
        status.success() && text.len() <= 65536,
        "invader-{tool}: {text}"
    );
    text
}

#[test]
#[ignore = "requires owned SPARK_CE_OBJECT_MAP and SPARK_POWERUP_INVADER in guarded QA"]
fn owned_ce_object_fields() {
    let path = |key| {
        PathBuf::from(std::env::var_os(key).expect(key))
            .canonicalize()
            .unwrap()
    };
    let input = path("SPARK_CE_OBJECT_MAP");
    let tools = path("SPARK_POWERUP_INVADER");
    let scratch = tempfile::tempdir_in(path("SPARK_GENERATED_ROOT")).unwrap();
    let work = scratch.path();
    let run = |tool, args: &[String]| invader(&tools, work, tool, args);
    let banks = input.parent().unwrap();
    let lib = Library::memory(work).unwrap();
    let (mut project, map) = lib.import_map(&input, Some(banks)).unwrap();
    assert_eq!(map.header.version, 609);
    assert!(matches!(
        map.header.name.to_ascii_lowercase().as_str(),
        "sidewinder" | "bloodgulch"
    ));
    let before = smart_edit::read_direct_source(&project).unwrap();

    // An exposed but unsupported scalar must not create any writable cells.
    let vehicle = map
        .tags
        .iter()
        .find(|t| {
            t.class == "vehi"
                && !t.external
                && t.fields.iter().any(|f| f.key == "vehicle-ai-throttle")
        })
        .expect("stock vehicle");
    let throttle = vehicle
        .fields
        .iter()
        .find(|f| f.key == "vehicle-ai-throttle")
        .unwrap();
    project.tag_edits.push(TagEdit {
        tag_id: vehicle.id,
        field_key: throttle.key.clone(),
        value: if throttle.value.as_f64() == Some(0.5) {
            0.75
        } else {
            0.5
        }
        .into(),
    });
    let blocked = smart_edit::analyze(&project, &map).unwrap();
    assert!(!blocked.direct_blockers.is_empty() && blocked.cells.is_empty());
    assert_eq!(
        smart_edit::verify_footprint(&before, &before, &blocked.cells).unwrap(),
        0
    );
    project.tag_edits.clear();

    let mut queries = Vec::new();
    let mut expected = Vec::new();
    for (class, extension) in [
        ("scen", "scenery"),
        ("weap", "weapon"),
        ("vehi", "vehicle"),
        ("bipd", "biped"),
        ("eqip", "equipment"),
    ] {
        // Lower an existing positive radius so the render radius never needs
        // the independent clamp applied by Invader's object compiler.
        let tag = map
            .tags
            .iter()
            .filter(|t| {
                t.class == class
                    && !t.external
                    && t.fields.iter().any(|f| {
                        f.key == "bounding-radius" && f.value.as_f64().is_some_and(|v| v > 0.0625)
                    })
            })
            .min_by_key(|t| {
                class == "weap"
                    && !t
                        .path
                        .replace('\\', "/")
                        .eq_ignore_ascii_case("weapons/shotgun/shotgun")
            })
            .unwrap_or_else(|| panic!("missing stock embedded {class} with positive radius"));
        let file = safe_relative(&format!("{}.{extension}", tag.path)).unwrap();
        let mut fields = vec![
            ("bounding-radius", 0x04, 0.0625f32),
            ("render-bounding-radius", 0x104, 3.125),
            ("acceleration-scale", 0x20, 0.625),
        ];
        if class == "weap" {
            fields.extend([("ready-time", 0x338, 0.875), ("autoaim-range", 0x3e8, 7.25)]);
        }
        let mut query = Vec::new();
        for (key, offset, desired) in fields {
            let field = tag.fields.iter().find(|f| f.key == key).unwrap();
            assert_eq!(field.kind, "f32");
            assert_eq!(field.offset, tag.data_offset.unwrap() + offset);
            let old = field.value.as_f64().unwrap() as f32;
            let new = if desired == old {
                desired + 0.125
            } else {
                desired
            };
            project.tag_edits.push(TagEdit {
                tag_id: tag.id,
                field_key: key.into(),
                value: f64::from(new).into(),
            });
            expected.push((field.offset, old, new));
            query.push((key.replace('-', "_"), new));
        }
        queries.push((file, query));
    }
    let plan = smart_edit::analyze(&project, &map).unwrap();
    assert!(
        plan.direct_blockers.is_empty(),
        "{:?}",
        plan.direct_blockers
    );
    assert_eq!(plan.cells.len(), 17);
    expected.sort_by_key(|entry| entry.0);
    for (cell, (offset, old, new)) in plan.cells.iter().zip(expected) {
        assert_eq!(cell.offset, offset);
        assert_eq!(cell.before, old.to_le_bytes());
        assert_eq!(cell.after, new.to_le_bytes());
    }
    let mut edited = smart_edit::apply(&before, &plan.cells).unwrap();
    let changed = smart_edit::verify_footprint(&before, &edited, &plan.cells).unwrap();
    assert!(changed >= plan.cells.len());
    edited[throttle.offset] ^= 1;
    assert!(smart_edit::verify_footprint(&before, &edited, &plan.cells).is_err());
    edited[throttle.offset] ^= 1;

    let output = work.join(input.file_name().unwrap());
    spark_core::project::atomic_write(&output, &edited, false).unwrap();
    drop(edited);
    let candidate = output.display().to_string();
    run("crc", &["--fix-header".into(), candidate.clone()]);
    for check in ["crc32_mismatched", "is_protected", "stub_count"] {
        let value = run("info", &["-T".into(), check.into(), candidate.clone()]);
        assert!(matches!(value.trim(), "0" | "false"), "{check}: {value}");
    }
    let after = fs::read(&output).unwrap();
    assert_eq!(
        smart_edit::verify_footprint(&before, &after, &plan.cells).unwrap(),
        changed
    );
    assert_ne!(&before[0x64..0x68], &after[0x64..0x68]);
    drop(after);
    drop(before);
    let reopened = maps::inspect_map(&output, Some(banks)).unwrap();
    assert_eq!(reopened.header.version, 609);
    assert_eq!(reopened.tags.len(), map.tags.len());
    let checked = smart_edit::analyze(&project, &reopened).unwrap();
    assert!(checked.cells.is_empty() && checked.direct_blockers.is_empty());

    // One nonrecursive extraction, restricted to exactly the five edited tags.
    fs::create_dir(work.join("tags")).unwrap();
    let mut extract = vec![
        "-m".into(),
        banks.display().to_string(),
        "-t".into(),
        "tags".into(),
    ];
    for (file, _) in &queries {
        extract.extend(["-s".into(), file.display().to_string().replace('/', "\\")]);
    }
    extract.push(candidate);
    run("extract", &extract);
    for (file, query) in queries {
        assert!(
            work.join("tags").join(&file).is_file(),
            "{}",
            file.display()
        );
        let mut args = vec!["-t".into(), "tags".into()];
        for (key, _) in &query {
            args.extend(["-G".into(), key.clone()]);
        }
        args.push(file.display().to_string().replace('/', "\\"));
        let text = run("edit", &args);
        assert_eq!(text.lines().count(), query.len(), "{text}");
        for ((key, expected), line) in query.iter().zip(text.lines()) {
            assert_eq!(
                line.trim().parse::<f32>().unwrap(),
                *expected,
                "{} {key}",
                file.display()
            );
        }
        eprintln!("{} {query:?}", file.display());
    }
    assert_eq!(maps::hash_file(&input).unwrap(), map.sha256);
    assert_eq!(maps::hash_file(&output).unwrap(), reopened.sha256);
    eprintln!(
        "CE609 {} -> {} (17 scalar fields, {changed} payload bytes, CRC {:08x})",
        map.sha256, reopened.sha256, reopened.header.crc32
    );
}
