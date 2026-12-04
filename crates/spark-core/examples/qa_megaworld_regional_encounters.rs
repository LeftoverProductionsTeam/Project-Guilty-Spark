use spark_core::{maps, megaworld::{self, LayoutRegion}, native_operations::{self, EncounterAppend, Operation}};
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
    if let [mode, map_path, recipe] = argv.as_slice() {
        if mode == "--verify-compiled" {
            let source = Path::new(map_path);
            let map = maps::inspect_map(source, None).unwrap();
            let operation = Operation::AppendEncounters { encounters: read_encounters(recipe).1, source_rules: None };
            operation.verify_compiled_encounter(&map).unwrap();
            println!("Compiled patrols match the reviewed native source: {}", map.sha256);
            return;
        }
    }
    if let [mode, map_path, slots @ ..] = argv.as_slice() {
        if mode == "--pool-candidates" {
            let source = Path::new(map_path);
            let map = maps::inspect_map(source, None).unwrap();
            let candidates = slots.iter().map(|slot| {
                let bsp_index = slot.parse().expect("Use a compiled BSP index");
                let region = LayoutRegion {
                    region_id: format!("{}:{bsp_index}", map.sha256),
                    cache_sha256: map.sha256.clone(),
                    cache_version: map.header.version,
                    bsp_index,
                    map_name: map.scenario_path.clone(),
                    bsp_name: String::new(),
                    minimum: [0.; 3], maximum: [0.; 3],
                    translation: [0.; 3], yaw_degrees: 0.,
                    hex_slot: None, underground: false, sky: false, campaign: false, surface_access: None,
                };
                let points = megaworld::review_extraction_points(&region, source, &map).unwrap();
                let points = serde_json::to_value(points).unwrap();
                serde_json::json!({"bsp":bsp_index,"equipment":points["equipment"],"encounters":points["encounters"]})
            }).collect::<Vec<_>>();
            println!("{}", serde_json::json!({"cacheSha256":map.sha256,"regions":candidates}));
            return;
        }
    }
    let survey = argv.last().is_some_and(|arg| arg == "--survey");
    if survey { argv.pop(); }
    let [tool, tag_root, map_path, recipe] = argv.as_slice() else {
        panic!("Pass the approved Invader edit path, owned tags, pinned passenger map and recipe")
    };
    let tags = Path::new(tag_root);
    let source = Path::new(map_path);
    let (parent_hash, entries) = read_encounters(recipe);
    let map = maps::inspect_map(source, None).unwrap();
    assert_eq!(map.sha256, parent_hash);
    let tag = format!("{}.scenario", map.scenario_path.replace('\\', "/"));
    for encounter in &entries {
        let bsp = encounter.regional_bsp.unwrap();
        let starts = encounter.positions().unwrap();
        let mut points = starts.clone();
        if let Some(patrol) = &encounter.patrol {
            for pair in patrol.points.windows(2) {
                let [from, to] = [pair[0].position, pair[1].position];
                let length = (0..3).map(|axis| (to[axis] - from[axis]).powi(2)).sum::<f32>().sqrt();
                let steps = (length / 0.25).ceil().max(1.) as usize;
                for step in 0..steps {
                    let t = step as f32 / steps as f32;
                    points.push(std::array::from_fn(|axis| from[axis] + (to[axis] - from[axis]) * t));
                }
            }
            if let Some(last) = patrol.points.last() { points.push(last.position); }
        }
        let patrol_samples = points.len() - starts.len();
        if let Some(combat) = &encounter.combat {
            points.extend(combat.points.iter().map(|point| point.position));
        }
        let floor = maps::bsp_point_locations(source, &map, &points, Some(1.)).unwrap();
        if survey { println!("{floor:?}"); continue; }
        assert!(floor.iter().all(|row| row.bsps == [bsp] && row.ground.iter().any(|g| g.bsp == bsp)),
            "{}: {floor:?}", encounter.name);
        assert!(tags.join(format!("{}.actor_variant", encounter.actor_path)).is_file());
        println!("{}: BSP {bsp}, {} grounded starts, {patrol_samples} patrol samples and {} firing points", encounter.name, starts.len(), points.len() - starts.len() - patrol_samples);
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

fn read_encounters(file: &str) -> (String, Vec<EncounterAppend>) {
    let recipe: serde_json::Value = serde_json::from_slice(&fs::read(file).unwrap()).unwrap();
    let entries = recipe["encounters"].as_array().unwrap().iter()
        .map(|entry| serde_json::from_value(entry["native"].clone()).unwrap()).collect();
    (recipe["parentSha256"].as_str().unwrap().to_owned(), entries)
}
