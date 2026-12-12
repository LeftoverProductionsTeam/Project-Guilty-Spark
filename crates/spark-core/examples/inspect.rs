use std::path::Path;

fn extraction_controls(path: &Path, positions: &[String]) -> spark_core::Result<()> {
    use spark_core::{maps, render};
    use std::collections::BTreeMap;

    let map = maps::inspect_map(path, None)?;
    let logic = maps::scenario_logic_readback(path, &map)?;
    let options = positions.iter().map(|value| {
        let (name, xyz) = value.split_once('=').unwrap_or_default();
        let axes = xyz.split(',').map(str::parse::<f32>).collect::<Result<Vec<_>, _>>();
        match axes.as_deref() {
            Ok([x, y, z]) if [x, y, z].iter().all(|axis| axis.is_finite()) =>
                Ok((name, [*x, *y, *z], None)),
            Ok([x, y, z, yaw]) if [x, y, z, yaw].iter().all(|axis| axis.is_finite()) =>
                Ok((name, [*x, *y, *z], Some(*yaw))),
            _ => spark_core::invalid("Review a position as name=x,y,z or name=x,y,z,yawRadians"),
        }
    }).collect::<spark_core::Result<Vec<_>>>()?;
    let mut models = BTreeMap::new();
    let mut controls = Vec::new();
    let mut probes = Vec::new();
    for device in &logic.devices {
        let Some(name) = usize::try_from(device.name_index).ok().and_then(|index| logic.names.get(index)) else { continue };
        if device.class != "ctrl" || !name.name.starts_with("extraction_") { continue; }
        let Some(tag) = map.tags.iter().find(|tag| tag.class == "ctrl" && tag.path == device.tag_path) else {
            return spark_core::invalid(format!("Missing native control tag for {}", name.name));
        };
        let model = match models.entry(tag.id) {
            std::collections::btree_map::Entry::Occupied(entry) => entry.into_mut(),
            std::collections::btree_map::Entry::Vacant(entry) => {
                let (_, mesh) = render::preview_owned_object_model(path, &map.sha256, &map, tag.id)?;
                let bottom = -render::upright_model_base_offset(&mesh)?;
                let mut foot = Vec::new();
                for &index in &mesh.indices {
                    let i = index as usize * 3;
                    let point = [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]];
                    if point[2] <= bottom + 0.012 && !foot.contains(&point) {
                        foot.push(point);
                    }
                }
                entry.insert((bottom, foot))
            }
        };
        let [yaw, pitch, roll] = device.rotation_radians;
        let upright = pitch.abs() < 0.001 && roll.abs() < 0.001;
        let reviewed = std::iter::once((device.position, yaw)).chain(options.iter()
            .filter(|(control, _, _)| *control == name.name)
            .map(|(_, position, bearing)| (*position, bearing.unwrap_or(yaw))));
        for (position, yaw) in reviewed {
            let start = probes.len();
            let [x, y, z] = position;
            probes.push([x, y, z + 0.25]);
            if upright {
                let (sin, cos) = yaw.sin_cos();
                for &[u, v, _] in &model.1 {
                    probes.push([x + cos * u - sin * v, y + sin * u + cos * v, z + 0.25]);
                }
            }
            controls.push((&name.name, device, position, [yaw, pitch, roll], upright.then_some(model.0), start..probes.len()));
        }
    }
    let supports = maps::bsp_point_locations(path, &map, &probes, Some(4.))?;
    let rows = controls.into_iter().map(|(name, device, position, rotation, model_base, range)| {
        let support = &supports[range];
        let center = &support[0];
        let clearances: Vec<_> = support.iter().skip(1).flat_map(|probe| &probe.ground)
            .filter(|ground| center.bsps.contains(&ground.bsp))
            .filter_map(|ground| model_base.map(|base| position[2] + base - ground.z))
            .collect();
        serde_json::json!({
            "name":name, "index":device.index, "tag":device.tag_path, "position":position,
            "rotation":rotation, "bsps":center.bsps, "ground":center.ground,
            "modelBase":model_base, "footSamples":support.len()-1, "supportedSamples":clearances.len(),
            "minClearance":clearances.iter().copied().reduce(f32::min),
            "maxClearance":clearances.iter().copied().reduce(f32::max),
        })
    }).collect::<Vec<_>>();
    println!("{}", serde_json::json!({"sha256":map.sha256, "controls":rows}));
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if let [_, mode, path, probes] = args.as_slice() {
        if mode == "--bsp-points" {
            let result = (|| -> spark_core::Result<()> {
                let path = Path::new(path);
                let points: Vec<[f32; 3]> = serde_json::from_slice(&std::fs::read(probes)?)?;
                let map = spark_core::maps::inspect_map(path, None)?;
                let review = spark_core::maps::bsp_point_locations(path, &map, &points, Some(3.))?;
                println!("{}", serde_json::json!({"sha256": map.sha256, "points": review}));
                Ok(())
            })();
            if let Err(error) = result {
                eprintln!("{error}");
                std::process::exit(1);
            }
            return;
        }
    }
    if let [_, mode, path, positions @ ..] = args.as_slice() {
        if mode == "--extraction-controls" {
            if let Err(error) = extraction_controls(Path::new(path), positions) {
                eprintln!("{error}");
                std::process::exit(1);
            }
            return;
        }
    }
    let Some(path) = args.get(1) else {
        eprintln!("Usage: cargo run -p spark-core --example inspect -- <map> [resources folder]\n  --extraction-controls <map> [terminal=x,y,z[,yawRadians] ...]\n  --bsp-points <map> <points.json>");
        std::process::exit(2)
    };
    match spark_core::maps::inspect_map(Path::new(path),args.get(2).map(Path::new)){Ok(i)=>println!("{}",serde_json::to_string_pretty(&serde_json::json!({"header":i.header,"sha256":i.sha256,"scenario":i.scenario_path,"tags":i.tags.len(),"editableFields":i.tags.iter().map(|t|t.fields.len()).sum::<usize>(),"objects":i.objects.len(),"geometryVertices":i.mesh.positions.len()/3,"geometryTriangles":i.mesh.indices.len()/3,"encounters":i.encounters.len(),"scripts":i.scripts.len(),"diagnostics":i.diagnostics})).unwrap()),Err(e)=>{eprintln!("{e}");std::process::exit(1)}}
}
