use spark_core::{maps, native_operations::{self, EncounterAppend, Operation}};
use std::{env, fs, path::Path, process::Command};

fn invoke(tool: &str, args: &[String]) -> String {
    let mut args = args.to_vec();
    let root = args[1].replace('\\', "/");
    assert_eq!(root.as_bytes().get(1), Some(&b':'), "Use the owned Windows tag tree");
    args[1] = format!("/mnt/{}{}", root[..1].to_ascii_lowercase(), &root[2..]);
    let output = Command::new("wsl.exe").args(["--exec", tool]).args(args).output().unwrap();
    assert!(output.status.success(), "Invader: {}", String::from_utf8_lossy(&output.stderr));
    String::from_utf8(output.stdout).unwrap()
}

fn main() {
    let mut argv: Vec<_> = env::args().skip(1).collect();
    let survey = argv.last().is_some_and(|arg| arg == "--survey");
    if survey { argv.pop(); }
    let [tool, tag_root, map_path, recipe] = argv.as_slice() else {
        panic!("Pass the approved Invader edit path, owned tags, pinned passenger map and recipe")
    };
    let tags = Path::new(tag_root);
    let source = Path::new(map_path);
    let recipe: serde_json::Value = serde_json::from_slice(&fs::read(recipe).unwrap()).unwrap();
    let entries: Vec<EncounterAppend> = recipe["encounters"].as_array().unwrap().iter().map(|entry| serde_json::from_value(entry["native"].clone()).unwrap()).collect();
    let map = maps::inspect_map(source, None).unwrap();
    assert_eq!(map.sha256, recipe["parentSha256"].as_str().unwrap());
    let tag = format!("{}.scenario", map.scenario_path.replace('\\', "/"));
    for encounter in &entries {
        let bsp = encounter.regional_bsp.unwrap();
        let starts = encounter.positions().unwrap();
        let floor = maps::bsp_point_locations(source, &map, &starts, Some(1.)).unwrap();
        if survey { println!("{floor:?}"); continue; }
        assert!(floor.iter().all(|row| row.bsps == [bsp] && row.ground.iter().any(|g| g.bsp == bsp)),
            "{}: {floor:?}", encounter.name);
        assert!(tags.join(format!("{}.actor_variant", encounter.actor_path)).is_file());
        println!("{}: BSP {bsp}, {} grounded starts", encounter.name, starts.len());
    }

    if survey { return; }
    let operation = Operation::AppendEncounters { encounters: entries, source_rules: None };
    let listing = ["-t".into(), tag_root.clone(), "-L".into(), tag.clone()];
    let before = invoke(tool, &listing);
    let args = operation.arguments_with_fields(tags, "scnr", &tag, &before).unwrap();
    for batch in operation.argument_batches(args, false).unwrap() {
        invoke(tool, &batch);
    }
    let after = invoke(tool, &listing);
    native_operations::reviewed_difference(&before, &after, &operation).unwrap();
    if let Some(args) = operation.readback_arguments(tags, "scnr", &tag, &before).unwrap() {
        let readback: String = operation.argument_batches(args, true).unwrap().iter()
            .map(|args| invoke(tool, args)).collect();
        operation.verify_readback(tags, "scnr", &tag, &before, &readback).unwrap();
    }
}
