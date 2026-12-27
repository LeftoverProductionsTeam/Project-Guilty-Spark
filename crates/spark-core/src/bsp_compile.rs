//! Isolated native compiler integration for a source-bound BSP assembly.
use crate::{
    bsp_assembly::{self, AssemblyGeometry},
    build::{self, Runner, Toolchain},
    invalid,
    maps::{self, MapInspection},
    project::{self, Project},
    reject_links, safe_relative, Result, SparkError,
};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::Read,
    path::{Path, PathBuf},
};
fn find_tool(tools: &Toolchain, name: &str) -> Result<PathBuf> {
    build::tool_path(tools, name)
        .ok_or_else(|| SparkError::Invalid(format!("{name} is required for BSP assembly")))
}
fn extension(class: &str) -> Result<&'static str> {
    match class {
        "senv" => Ok("shader_environment"),
        "soso" => Ok("shader_model"),
        "sotr" => Ok("shader_transparent_generic"),
        "schi" => Ok("shader_transparent_chicago"),
        "scex" => Ok("shader_transparent_chicago_extended"),
        "swat" => Ok("shader_transparent_water"),
        "sgla" => Ok("shader_transparent_glass"),
        "smet" => Ok("shader_transparent_meter"),
        "spla" => Ok("shader_transparent_plasma"),
        _ => invalid(format!("Unsupported BSP shader class {class}")),
    }
}
fn bsp_tag(path: &Path, map: &MapInspection, index: usize) -> Result<String> {
    maps::scenario_bsp_tag_paths(path, map)?.into_iter().nth(index)
        .ok_or_else(|| SparkError::Invalid("Selected scenario BSP slot is unavailable".into()))
}
struct NamespacedDependencies {
    hashes: BTreeMap<String, String>,
    model_reference_changes: Vec<serde_json::Value>,
}
fn dependency_paths(output: &str) -> Result<Vec<String>> {
    output.lines().map(str::trim).filter(|s|!s.is_empty()).map(|line|{
        if let Some(path)=line.strip_suffix(" [BROKEN]") {
            return invalid(format!("BSP source dependency is broken: {path}. Supply matching editable tags before rebuilding"));
        }
        safe_relative(line)?;Ok(line.replace('\\',"/"))
    }).collect()
}
#[cfg(test)]
#[test]
fn broken_dependencies_report_the_actual_tag_before_filesystem_staging() {
    let error = dependency_paths("scenery/rock.scenery\nscenery/rock.model [BROKEN]\n")
        .unwrap_err()
        .to_string();
    assert!(error.contains("scenery/rock.model"));
    assert!(error.contains("matching editable tags"));
}
// Prefer authored tags; recover only missing, explicitly selected donor roots
// into this build's private staging. Never write into an editing kit or game.
fn dependency_input(source:&Path,recovered:&Path,relative:&str)->Result<PathBuf>{
    let relative_path=safe_relative(relative)?;
    for root in [source,recovered] {let input=root.join(&relative_path);crate::reject_links(&input)?;if input.is_file(){return Ok(input);}}
    invalid(format!("Missing native BSP/scenery dependency {relative}. Select matching editable donor tags or recover this tag from the original source map; no original was changed"))
}
fn recover_missing_roots(source:&Path,recovered:&Path,bsp:&str,scenery:&[crate::bsp_scenery::Placement],recovery:Option<(&project::Source,&MapInspection)>,tools:&Toolchain,runner:&Runner,workspace:&Path)->Result<()>{
    let mut roots=vec![format!("{bsp}.scenario_structure_bsp")];roots.extend(scenery.iter().map(|p|format!("{}.scenery",p.tag_path)));roots.sort();roots.dedup();
    for root in &roots {safe_relative(root)?;}
    let missing:Vec<_>=roots.into_iter().filter(|p|!source.join(p.replace('\\',"/")).is_file()).collect();
    fs::create_dir(recovered)?;
    if missing.is_empty(){return Ok(());}
    let (cache,inspection)=recovery.ok_or_else(||SparkError::Invalid(format!("Missing native source tag {} in {}. Choose matching editable tags; no build was accepted",missing[0],source.display())))?;
    if ![6,7,609].contains(&cache.cache_version)||inspection.sha256!=cache.sha256{return invalid("Missing donor dependencies require matching editable tags; automatic source recovery is not verified for this cache format");}
    let resources=cache.resource_directory.as_deref().ok_or_else(||SparkError::Invalid("Connect the donor's original resource maps before recovering missing scenery".into()))?;
    crate::tag_exchange::verify_source_snapshot(cache,Some(resources))?;
    crate::native_resources::review(cache,inspection,resources)?;
    let extract=find_tool(tools,"invader-extract")?;
    let mut indexed = BTreeMap::<String, usize>::new();
    for tag in &inspection.tags {
        let ext = match tag.class.as_str() {
            "sbsp" => "scenario_structure_bsp",
            "scen" => "scenery",
            _ => continue,
        };
        let path = format!("{}.{ext}", tag.path.replace('\\', "/")).to_ascii_lowercase();
        *indexed.entry(path).or_default() += 1;
    }
    for root in &missing {
        let key = root.replace('\\', "/").to_ascii_lowercase();
        if indexed.get(&key) != Some(&1) {
            return invalid(format!("Requested missing donor tag is not indexed by the exact source map: {root}"));
        }
    }
    // Invader accepts repeated -s patterns and resolves their dependency closure
    // in one pass. Bound each invocation's argument length for Windows.
    for batch in missing.chunks(24) {
        let mut args = vec!["-m".into(), resources.to_string_lossy().into_owned(), "-r".into(),
            "-t".into(), recovered.to_string_lossy().into_owned()];
        for root in batch {
            let relative = safe_relative(root)?;
            if !recovered.join(relative).is_file() {
                args.extend(["-s".into(), root.clone()]);
            }
        }
        if args.len() == 5 { continue; }
        args.push(cache.preserved_path.to_string_lossy().into_owned());
        runner.run(&extract, &args, workspace, "extract", 38)?;
        crate::tag_exchange::inventory(recovered)?;
        for root in batch {
            dependency_input(source, recovered, root)?;
        }
    }
    crate::tag_exchange::verify_source_snapshot(cache,Some(resources))?;
    let(files,bytes)=crate::tag_exchange::inventory(recovered)?;
    project::atomic_write(&workspace.join("bsp-donor-recovery.json"),&serde_json::to_vec_pretty(&serde_json::json!({"sourceSha256":cache.sha256,"files":files,"bytes":bytes,"authoredTagsPreferred":true,"originalsChanged":false}))?,false)?;
    runner.emit("bsp-recovery",format!("Recovered only missing donor dependencies: {} files, {bytes} bytes; existing editable tags take precedence",files.len()),38,"info");
    Ok(())
}
fn native_reference_matches(observed: &str, expected: &str) -> bool {
    observed.trim().replace('\\', "/").eq_ignore_ascii_case(&expected.replace('\\', "/"))
}

fn namespace_materials(
    source: &Path,
    bsp: &str,
    source_index: usize,
    geometry: &AssemblyGeometry,
    scenery: &[crate::bsp_scenery::Placement],
    tools: &Toolchain,
    runner: &Runner,
    workspace: &Path,
    destination: &Path,
    recovery: Option<(&project::Source,&MapInspection)>,
    extra_roots: &[String],
    preserve_shader_paths: bool,
) -> Result<NamespacedDependencies> {
    if source.as_os_str().is_empty() || !source.is_dir() {
        return invalid(
            "Select the matching editable donor tags directory before compiling a BSP assembly",
        );
    }
    crate::reject_links(source)?;
    let source_arg=source.to_string_lossy().into_owned();
    let dependency = find_tool(tools, "invader-dependency")?;
    let reuse_base = source_index == 0 && source == destination && scenery.is_empty() && recovery.is_none();
    let working = workspace.join(format!("bsp-dependencies-{source_index}"));
    // Invader's recursive renamer does not handle Windows verbatim roots
    // consistently. Its cwd is the owned job, so keep these paths relative.
    let working_arg = format!("bsp-dependencies-{source_index}");
    fs::create_dir(&working)?;
    let recovered=workspace.join(format!("bsp-recovered-{source_index}"));
    recover_missing_roots(source,&recovered,bsp,scenery,recovery,tools,runner,workspace)?;
    let mut prepared = BTreeMap::new();
    let mut model_reference_changes = vec![];
    let mut prepared_bytes = 0u64;
    for row in scenery {
        let relative = format!("{}.scenery", row.tag_path.replace('\\', "/"));
        if prepared.contains_key(&relative) {
            continue;
        }
        let input = dependency_input(source,&recovered,&relative)?;
        crate::reject_links(&input)?;
        let size = fs::metadata(&input)?.len();
        prepared_bytes = prepared_bytes
            .checked_add(size)
            .ok_or_else(|| SparkError::Invalid("Scenery staging size overflow".into()))?;
        if size > 128 * 1024 * 1024 || prepared_bytes > 1024 * 1024 * 1024 {
            return invalid("Scenery dependency staging exceeds its file or total byte budget");
        }
        let source_hash = maps::hash_file(&input)?;
        let output = working.join(safe_relative(&relative)?);
        fs::create_dir_all(output.parent().unwrap()).map_err(|e| SparkError::Invalid(format!("Cannot prepare BSP destination directory {}: {e}",output.parent().unwrap().display())))?;
        fs::copy(&input, &output)?;
        let mut permissions = fs::metadata(&output)?.permissions();
        permissions.set_readonly(false);
        fs::set_permissions(&output, permissions)?;
        let edit = find_tool(tools, "invader-edit")?;
        let observed = runner.run(
            &edit,
            &[
                "-t".into(),
                working_arg.clone(),
                "-G".into(),
                "model".into(),
                relative.clone(),
            ],
            workspace,
            "bsp-scenery-model",
            39,
        )?;
        let reference = crate::bsp_scenery::model_reference(&row.model_path, &observed)?;
        let model = dependency_input(source,&recovered,&reference)?;
        crate::reject_links(&model)?;
        if !model.is_file() {
            return invalid(format!("Donor source GBX model is missing: {reference}"));
        }
        if !native_reference_matches(&observed, &reference) {
            runner.run(
                &edit,
                &[
                    "-t".into(),
                    working_arg.clone(),
                    "-S".into(),
                    "model".into(),
                    reference.clone(),
                    relative.clone(),
                ],
                workspace,
                "bsp-scenery-model",
                39,
            )?;
            let readback = runner.run(
                &edit,
                &[
                    "-t".into(),
                    working_arg.clone(),
                    "-G".into(),
                    "model".into(),
                    relative.clone(),
                ],
                workspace,
                "bsp-scenery-model-check",
                39,
            )?;
            if !native_reference_matches(&readback, &reference) {
                return invalid("Prepared scenery model reference readback failed");
            }
            model_reference_changes.push(serde_json::json!({"tag":relative,"beforeReference":observed.trim(),"afterReference":reference,"sourceSha256":source_hash,"preparedTagSha256":maps::hash_file(&output)?}));
        }
        if maps::hash_file(&input)? != source_hash {
            return invalid("Donor scenery source changed while preparing its model reference");
        }
        prepared.insert(relative, (source_hash, maps::hash_file(&output)?));
    }
    let mut required = BTreeSet::new();
    let mut roots = vec![format!("{bsp}.scenario_structure_bsp")];
    for m in geometry
        .materials
        .iter()
        .filter(|m| m.source == source_index)
    {
        if let (Some(path), Some(class)) = (&m.shader_path, &m.shader_class) {
            roots.push(format!("{path}.{}", extension(class)?));
        }
    }
    roots.extend(scenery.iter().map(|p| format!("{}.scenery", p.tag_path)));
    roots.extend(extra_roots.iter().cloned());
    roots.sort();
    roots.dedup();
    let bsp_root = format!("{bsp}.scenario_structure_bsp");
    // One recursive BSP inventory normally covers every source shader. Only the
    // user-selected tunnel material may need an additional recursive traversal.
    let output = runner.run(
        &dependency,
        &[
            "-t".into(),
            working_arg.clone(),
            "-t".into(),
            source_arg.clone(),
            "-t".into(),recovered.to_string_lossy().into_owned(),
            "-r".into(),
            bsp_root,
        ],
        workspace,
        "bsp-dependencies",
        40,
    )?;
    required.extend(dependency_paths(&output)?);
    for root in roots {
        let root = root.replace('\\', "/");
        if !required.contains(&root) {
            let output = runner.run(
                &dependency,
                &[
                    "-t".into(),
                    working_arg.clone(),
                    "-t".into(),
                    source_arg.clone(),
                    "-t".into(),recovered.to_string_lossy().into_owned(),
                    "-r".into(),
                    root.clone(),
                ],
                workspace,
                "bsp-dependencies",
                40,
            )?;
            required.extend(dependency_paths(&output)?);
            required.insert(root);
        }
    }
    if required.len() > 8192 {
        return invalid("BSP dependency closure exceeds 8192 files");
    }
    let mut hashes = BTreeMap::new();
    let mut bytes = 0u64;
    for relative in required {
        let input = dependency_input(source,&recovered,&relative)?;
        crate::reject_links(&input)?;
        let size = fs::metadata(&input)?.len();
        bytes = bytes
            .checked_add(size)
            .ok_or_else(|| SparkError::Invalid("BSP dependency size overflow".into()))?;
        if size > 128 * 1024 * 1024 || bytes > 1024 * 1024 * 1024 {
            return invalid("BSP material dependencies exceed 128 MiB per file or 1 GiB total");
        }
        let hash = maps::hash_file(&input)?;
        if reuse_base {
            hashes.insert(relative, hash);
            continue;
        }
        let output = working.join(safe_relative(&relative)?);
        fs::create_dir_all(output.parent().unwrap()).map_err(|e| SparkError::Invalid(format!("Cannot prepare BSP destination directory {}: {e}",output.parent().unwrap().display())))?;
        let expected = if let Some((source_hash, prepared_hash)) = prepared.get(&relative) {
            if *source_hash != hash {
                return invalid("Scenery source changed during dependency staging");
            }
            prepared_hash.clone()
        } else {
            fs::copy(&input, &output)?;
            hash.clone()
        };
        if maps::hash_file(&input)? != hash || maps::hash_file(&output)? != expected {
            return invalid("BSP dependency changed during staging");
        }
        let mut permissions = fs::metadata(&output)?.permissions();
        permissions.set_readonly(false);
        fs::set_permissions(&output, permissions)?;
        hashes.insert(relative, hash);
    }
    let namespace = format!("gsbsp_{}_{}", &runner.id[..8], source_index);
    if reuse_base {
        // The destination already owns the entire verified base tag tree.
        // Halo references those paths from the tag root, so only the shaders
        // named by the JMS need aliases. Renaming the rest at each extension
        // repeatedly lengthens the same inherited dependency paths.
        let alias_root = destination.join(&namespace);
        crate::reject_links(&alias_root)?;
        fs::create_dir(&alias_root)?;
        let aliases = alias_root.join("materials");
        fs::create_dir(&aliases)?;
        for material in geometry.materials.iter().filter(|m| m.source == source_index) {
            let (Some(path), Some(class)) = (&material.shader_path, &material.shader_class) else {
                continue;
            };
            let ext = extension(class)?;
            let relative = format!("{path}.{ext}").replace('\\', "/");
            let expected = hashes.get(&relative).ok_or_else(|| {
                SparkError::Invalid(format!("Base shader is missing from the verified dependency closure: {relative}"))
            })?;
            let original = source.join(safe_relative(&relative)?);
            let alias = aliases.join(safe_relative(&format!("{}.{ext}", material.name))?);
            crate::reject_links(&original)?;
            {
                let mut input = fs::File::open(&original)?;
                let mut output = fs::OpenOptions::new().create_new(true).write(true).open(&alias)?;
                std::io::copy(&mut input, &mut output)?;
            }
            if maps::hash_file(&original)? != *expected || maps::hash_file(&alias)? != *expected {
                return invalid("Base shader changed while preparing its native material alias");
            }
        }
        runner.emit("bsp-shaders", "Reused verified base dependency paths and staged only the native shader aliases", 44, "info");
        return Ok(NamespacedDependencies { hashes, model_reference_changes });
    }

    let refactor = find_tool(tools, "invader-refactor")?;
    if working.join(&namespace).exists() {
        return invalid("BSP dependency namespace collides with an input path");
    }
    let entries = fs::read_dir(&working).map_err(|e| SparkError::Invalid(format!("Cannot inspect BSP staging directory {}: {e}",working.display())))?.collect::<std::io::Result<Vec<_>>>()?;
    for entry in entries {
        let name = entry.file_name().to_string_lossy().into_owned();
        let mut args = vec!["-t".into(), working_arg.clone(), "-M".into(), "move".into()];
        if entry.file_type()?.is_dir() {
            args.extend(["-r".into(), name.clone(), format!("{namespace}\\{name}")]);
        } else {
            args.extend(["-T".into(), name.clone(), format!("{namespace}\\{name}")]);
        }
        runner.run(&refactor, &args, workspace, "bsp-namespace", 42)?;
    }
    for m in geometry
        .materials
        .iter()
        .filter(|m| m.source == source_index)
    {
        if let (Some(path), Some(class)) = (&m.shader_path, &m.shader_class) {
            let ext = extension(class)?;
            let original = format!("{namespace}\\{}.{}", path.replace('/', "\\"), ext);
            let alias = format!("{namespace}\\materials\\{}.{}", m.name, ext);
            let original_file = working.join(safe_relative(&original)?);
            if preserve_shader_paths && original_file.is_file() {
                // A structure check has no published scenario references to migrate. Keep
                // the namespaced dependency graph intact and give Tool a JMS shader alias.
                let alias_file = working.join(safe_relative(&alias)?);
                crate::reject_links(&original_file)?;
                crate::reject_links(&alias_file)?;
                if alias_file.exists() {
                    return invalid("BSP shader alias collides with an existing dependency");
                }
                fs::create_dir_all(alias_file.parent().unwrap())?;
                let expected = maps::hash_file(&original_file)?;
                fs::copy(&original_file, &alias_file)?;
                if maps::hash_file(&alias_file)? != expected {
                    return invalid("BSP shader alias differs from its namespaced source");
                }
            } else if !original_file.is_file() {
                // Repeated material flags can share a shader but need distinct JMS aliases.
                let previous = geometry
                    .materials
                    .iter()
                    .find(|other| {
                        other.source == source_index
                            && other.shader_path == m.shader_path
                            && working
                                .join(format!("{namespace}/materials/{}.{}", other.name, ext))
                                .is_file()
                    })
                    .ok_or_else(|| {
                        SparkError::Invalid("Namespaced BSP shader disappeared".into())
                    })?;
                let previous_file =
                    working.join(format!("{namespace}/materials/{}.{}", previous.name, ext));
                let alias_file = working.join(safe_relative(&alias)?);
                fs::copy(&previous_file, &alias_file).map_err(|e| SparkError::Invalid(format!(
                    "Cannot prepare repeated BSP shader alias {} from {}: {e}", alias_file.display(), previous_file.display()
                )))?;
            } else {
                runner.run(
                    &refactor,
                    &[
                        "-t".into(),
                        working_arg.clone(),
                        "-M".into(),
                        "move".into(),
                        "-T".into(),
                        original,
                        alias,
                    ],
                    workspace,
                    "bsp-shaders",
                    44,
                )?;
            }
        }
    }
    // Native rename tools can exit successfully after skipping long paths.
    // Check each input's expected destination before accepting the namespace.
    for relative in hashes.keys() {
        let material = geometry
            .materials
            .iter()
            .filter(|m| m.source == source_index)
            .find(|m| {
                if let (Some(path), Some(class)) = (&m.shader_path, &m.shader_class) {
                    extension(class).is_ok_and(|ext| {
                        format!("{path}.{ext}")
                            .replace('\\', "/")
                            .eq_ignore_ascii_case(relative)
                    })
                } else {
                    false
                }
            });
        let target = if let Some(m) = material {
            format!(
                "{namespace}/materials/{}.{}",
                m.name,
                extension(m.shader_class.as_ref().unwrap())?
            )
        } else {
            format!("{namespace}/{relative}")
        };
        if !working.join(safe_relative(&target)?).is_file() {
            return invalid(format!("BSP dependency did not reach its namespace: {relative}. The rename output is incomplete; no map was accepted"));
        }
    }
    let root = working.join(&namespace);
    let mut stack = vec![root.clone()];
    while let Some(folder) = stack.pop() {
        for e in fs::read_dir(&folder).map_err(|e| SparkError::Invalid(format!("Cannot read namespaced BSP directory {}: {e}",folder.display())))? {
            let e = e?;
            let path = e.path();
            crate::reject_links(&path)?;
            if e.file_type()?.is_dir() {
                stack.push(path);
                continue;
            }
            let relative = path
                .strip_prefix(&working)
                .map_err(|_| SparkError::Invalid("BSP namespace escaped working tree".into()))?;
            let output = destination.join(relative);
            crate::reject_links(&output)?;
            if output.exists() {
                return invalid("BSP dependency would overwrite a destination tag");
            }
            fs::create_dir_all(output.parent().unwrap()).map_err(|e| SparkError::Invalid(format!("Cannot prepare BSP destination directory {}: {e}",output.parent().unwrap().display())))?;
            let hash = maps::hash_file(&path).map_err(|e| SparkError::Invalid(format!("Cannot verify namespaced BSP dependency {}: {e}",path.display())))?;
            fs::copy(&path, &output).map_err(|e| SparkError::Invalid(format!("Cannot stage namespaced BSP dependency {} to {}: {e}",path.display(),output.display())))?;
            if maps::hash_file(&path)? != hash || maps::hash_file(&output)? != hash {
                return invalid("Namespaced dependency changed while copying into the native job");
            }
        }
    }
    Ok(NamespacedDependencies {
        hashes,
        model_reference_changes,
    })
}
pub(crate) fn append_scenery(
    rows: &[crate::bsp_scenery::Placement],
    scenario: &str,
    base_count: usize,
    namespace: Option<&str>,
    edit: &Path,
    runner: &Runner,
    workspace: &Path,
    tags: &Path,
) -> Result<()> {
    if rows.is_empty() {
        return Ok(());
    }
    if rows.iter().any(|row| row.not_placed & !0x0f != 0) {
        return invalid("Scenery placement flags exceed the native writer scope");
    }
    let counts = runner.run(
        edit,
        &[
            "-t".into(),
            tags.to_string_lossy().into_owned(),
            "-C".into(),
            "scenery".into(),
            "-C".into(),
            "scenery_palette".into(),
            scenario.into(),
        ],
        workspace,
        "bsp-scenery-check",
        51,
    )?;
    let counts: Vec<usize> = counts
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| {
            s.parse()
                .map_err(|_| SparkError::Invalid("Native scenery count was not an integer".into()))
        })
        .collect::<Result<_>>()?;
    if counts.len() != 2 || counts[0] != base_count || counts[0] + rows.len() > 4096 {
        return invalid("Destination scenery count differs from its preserved source or exceeds the import budget");
    }
    let mut palette = BTreeMap::new();
    for row in rows {
        if palette.contains_key(&row.tag_path) {
            continue;
        }
        let index = counts[1] + palette.len();
        if index > 32766 {
            return invalid("Scenery palette exceeds the signed placement-index limit");
        }
        let stem = row.tag_path.replace('/', "\\");
        let reference = namespace.map_or_else(|| format!("{stem}.scenery"), |namespace| format!("{namespace}\\{stem}.scenery"));
        if !tags.join(safe_relative(&reference)?).is_file() {
            return invalid("The scenery tag is missing from the staged build");
        }
        runner.run(
            edit,
            &[
                "-t".into(),
                tags.to_string_lossy().into_owned(),
                "-I".into(),
                "scenery_palette".into(),
                "1".into(),
                "end".into(),
                "-S".into(),
                format!("scenery_palette[{index}].name"),
                reference,
                scenario.into(),
            ],
            workspace,
            "bsp-scenery-palette",
            52,
        )?;
        palette.insert(row.tag_path.clone(), index);
    }
    let vector = |v: [f32; 3]| v.map(|n| format!("{n:.9}")).join(",");
    for (index, row) in rows.iter().enumerate() {
        let prefix = format!("scenery[{}]", base_count + index);
        let mut args = vec![
            "-t".into(),
            tags.to_string_lossy().into_owned(),
            "-I".into(),
            "scenery".into(),
            "1".into(),
            "end".into(),
        ];
        let mut set =
            |key: &str, value: String| args.extend(["-S".into(), format!("{prefix}.{key}"), value]);
        set("type", palette[&row.tag_path].to_string());
        set("name", "-1".into());
        set("position", vector(row.position));
        // Setters use native radians even though Invader prints degrees.
        set("rotation", vector(row.rotation));
        set("desired_permutation", row.permutation.to_string());
        for (bit, name) in ["automatically", "on_easy", "on_normal", "on_hard"]
            .iter()
            .enumerate()
        {
            set(
                &format!("not_placed.{name}"),
                ((row.not_placed >> bit) & 1).to_string(),
            );
        }
        args.push(scenario.into());
        runner.run(edit, &args, workspace, "bsp-scenery", 52)?;
    }
    let count = runner.run(
        edit,
        &[
            "-t".into(),
            tags.to_string_lossy().into_owned(),
            "-C".into(),
            "scenery".into(),
            scenario.into(),
        ],
        workspace,
        "bsp-scenery-readback",
        52,
    )?;
    if count.trim().parse::<usize>().ok() != Some(base_count + rows.len()) {
        return invalid("Native scenery count readback failed");
    }
    runner.emit("bsp-scenery",&format!("Staged {} scenery placements; compiled tag, transform and flag readback is required",rows.len()),52,"info");
    Ok(())
}
fn native_step(
    tool: &Path,
    runner: &Runner,
    workspace: &Path,
    args: &[String],
    phase: &str,
) -> Result<String> {
    let mut command = vec![
        "-data_dir".into(),
        "data".into(),
        "-tags_dir".into(),
        "tags".into(),
        "-game_root_dir".into(),
        ".".into(),
    ];
    command.extend_from_slice(args);
    let log = runner.run(tool, &command, workspace, phase, 48)?;
    check_lightmap_target(phase, &log)?;
    let lower = log.to_ascii_lowercase();
    let isolated_lighting = phase == "bsp-isolated-lightmaps";
    let diagnostic = lower.lines().filter(|line| {
        !isolated_lighting || !isolated_lightmaps_shell_warning(line.trim())
    }).collect::<Vec<_>>().join("\n");
    if diagnostic.contains("### error")
        || diagnostic.contains("exception halt")
        || diagnostic.contains("exception_breakpoint")
        || diagnostic.contains("couldn't create")
        || diagnostic.contains("couldn't open")
        || diagnostic.contains("failed to load")
        || diagnostic.contains("radiosity error:")
        || diagnostic
            .lines()
            .any(|line| line.trim_start().starts_with("failed "))
    {
        return invalid(format!(
            "Halo Tool rejected {phase}; inspect the isolated build log"
        ));
    }
    Ok(log)
}
fn check_lightmap_target(phase: &str, log: &str) -> Result<()> {
    if matches!(phase, "bsp-lightmaps" | "bsp-isolated-lightmaps") {
        for line in log.lines().map(str::trim) {
            let normalized = line.to_ascii_lowercase();
            if normalized.starts_with("warning: did not find any bsps by the name ") {
                return invalid(format!("Halo Tool skipped the lighting target: {line}"));
            }
        }
    }
    Ok(())
}

fn isolated_lightmaps_shell_warning(line: &str) -> bool {
    // These shell assets are not inputs to radiosity. Native output is
    // independently required before accepting an isolated lighting run.
    const PATHS: [&str; 9] = [
        "ui/ui_tags_loaded_all_scenario_types.tag_collection",
        "ui/ui_tags_loaded_multiplayer_scenario_type.tag_collection",
        "ui/shell/bitmaps/background.bitmap",
        "ui/shell/bitmaps/trouble_brewing.bitmap",
        "ui/shell/strings/loading.unicode_string_list",
        "ui/shell/main_menu/mp_map_list.unicode_string_list",
        "sound/sfx/ui/cursor.sound",
        "sound/sfx/ui/forward.sound",
        "sound/sfx/ui/back.sound",
    ];
    if matches!(line, "failed to load ui tags not tied to any scenario"
        | "failed to load ui tags tied to multiplayer scenarios"
        | "failed to load ui cursor sound tag" | "failed to load ui forward sound tag"
        | "failed to load ui back sound tag") {
        return true;
    }
    line.starts_with("couldn't open ")
        && line.rsplit_once(" tag '").and_then(|(_, name)| name.strip_suffix("'."))
            .is_some_and(|name| PATHS.iter().any(|path| path.rsplit('/').next() == Some(name)))
}

fn restore_collision_flags(
    geometry: &AssemblyGeometry,
    edit: &Path,
    runner: &Runner,
    workspace: &Path,
    tags: &Path,
    bsp: &str,
) -> Result<usize> {
    let tag = format!("{bsp}.scenario_structure_bsp");
    let query = |field: &str| {
        runner.run(
            edit,
            &[
                "-t".into(),
                tags.to_string_lossy().into_owned(),
                "-G".into(),
                field.into(),
                tag.clone(),
            ],
            workspace,
            "bsp-index",
            53,
        )
    };
    let aliases: BTreeMap<_, _> = geometry
        .materials
        .iter()
        .filter(|m| m.collision_only)
        .map(|m| (m.name.as_str(), m.flags))
        .collect();
    let rows = query("collision_materials[*].shader")?;
    let expected: Vec<Option<u8>> = rows
        .lines()
        .map(|s| {
            let name = s
                .trim()
                .rsplit(['\\', '/'])
                .next()
                .unwrap_or("")
                .rsplit_once('.')
                .map(|v| v.0)
                .unwrap_or("");
            aliases.get(name).copied()
        })
        .collect();
    let rows = query("collision_bsp[0].surfaces[*].material")?;
    let mut values = vec![];
    for value in rows.lines() {
        let material = value.trim().parse::<usize>().map_err(|_| {
            SparkError::Invalid("Collision material index readback was malformed".into())
        })?;
        let flags = if material == 65535 {
            0
        } else {
            expected.get(material).copied().flatten().ok_or_else(|| {
                SparkError::Invalid("Compiled collision has an untracked material".into())
            })?
        };
        values.push((flags & 2) != 0);
    }
    if values.is_empty() || values.len() > 262144 {
        return invalid("Compiled collision surface count is unsupported");
    }
    let mut ranges = vec![];
    let mut start = 0;
    for n in 1..=values.len() {
        if n == values.len() || values[n] != values[start] {
            ranges.push((start, n - 1, values[start]));
            start = n;
        }
    }
    for batch in ranges.chunks(64) {
        let mut args = vec![
            "-t".into(),
            tags.to_string_lossy().into_owned(),
            "-n".into(),
        ];
        for (first, last, value) in batch {
            args.extend([
                "-S".into(),
                format!("collision_bsp[0].surfaces[{first}-{last}].flags.invisible"),
                if *value { "1" } else { "0" }.into(),
            ]);
        }
        args.push(tag.clone());
        runner.run(edit, &args, workspace, "bsp-flags", 54)?;
    }
    let readback = query("collision_bsp[0].surfaces[*].flags.invisible")?;
    let actual: Vec<_> = readback.lines().map(str::trim).collect();
    if actual.len() != values.len()
        || actual
            .iter()
            .zip(&values)
            .any(|(actual, expected)| *actual != if *expected { "1" } else { "0" })
    {
        return invalid(
            "Compiled collision surface flag readback differed; output was not accepted",
        );
    }
    Ok(values.len())
}
pub(crate) fn read_tool_wrl(path: &Path) -> Option<String> {
    const MAX_BYTES: u64 = 256 * 1024;
    reject_links(path).ok()?;
    let file = fs::File::open(path).ok()?;
    let metadata = file.metadata().ok()?;
    if !metadata.is_file() || metadata.len() > MAX_BYTES {
        return None;
    }
    let mut text = String::new();
    file.take(MAX_BYTES + 1).read_to_string(&mut text).ok()?;
    if text.len() as u64 > MAX_BYTES || !text.starts_with("#VRML V1.0") && !text.starts_with("#VRML 1.0") {
        return None;
    }
    Some(text)
}
fn structure_witness(path:&Path)->Option<String>{
    let text=read_tool_wrl(path)?;
    Some(serde_json::json!({"name": path.file_name()?.to_str()?, "text": text}).to_string())
}

fn compile_structure(
    tool: &Path, runner: &Runner, workspace: &Path, tags: &Path,
    parent: &str, name: &str, geometry: &AssemblyGeometry,
) -> Result<(String, PathBuf, PathBuf)> {
    let source = workspace.join("data").join(safe_relative(&format!("{parent}/models/{name}.jms"))?);
    fs::create_dir_all(source.parent().unwrap())?;
    project::atomic_write(&source, bsp_assembly::export_jms(geometry)?.as_bytes(), false)?;
    if let Err(error) = native_step(tool, runner, workspace, &["structure".into(), parent.into(), name.into(), "true".into()], "bsp-structure") {
        // Read only the witness for this invocation before the owned job is retired.
        let witness = source.with_file_name(format!("{name}_errors.wrl"));
        if let Some(payload) = structure_witness(&witness) {
            runner.emit("bsp-structure-witness", payload, 90, "info");
        }
        return Err(error);
    }
    let bsp = format!("{parent}\\{name}");
    let compiled = tags.join(safe_relative(&format!("{bsp}.scenario_structure_bsp"))?);
    if !compiled.is_file() || fs::metadata(&compiled)?.len() < 648 {
        return invalid("Tool did not produce a complete structure BSP");
    }
    Ok((bsp, source, compiled))
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum PartitionStage {
    Structure,
    StructureCheck,
    Collision,
    Lighting,
}

// H1A's lighting tool reads classic scenario block bounds, even when the
// final MCC cache supports more skies and placements. Only the bake copy is trimmed.
fn with_native_bake_scenario<'a>(
    scenario_path: &str, edit: &Path, runner: &Runner, workspace: &Path, tags: &Path,
    bake_bsps: impl IntoIterator<Item = &'a str>, bake: impl FnOnce(&str) -> Result<()>,
) -> Result<()> {
    let sky_limit = crate::megaworld_build::STANDARD_SKY_SLOTS;
    let blocks = [
        ("skies", sky_limit),
        ("netgame_flags", maps::CLASSIC_NETGAME_FLAG_LIMIT),
        ("player_starting_locations", maps::PLAYER_START_LIMIT),
        ("netgame_equipment", maps::NETGAME_EQUIPMENT_LIMIT),
    ];
    let tags_arg = tags.to_string_lossy().into_owned();
    let query_counts = |tag: &str| -> Result<Vec<usize>> {
        let mut args = vec!["-t".into(), tags_arg.clone()];
        for (key, _) in blocks {
            args.extend(["-C".into(), key.into()]);
        }
        args.push(tag.into());
        let readback = runner.run(edit, &args, workspace, "bsp-bake-scenario", 64)?;
        let counts = readback.lines().map(|line| line.trim().parse::<usize>())
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(|_| SparkError::Invalid("Unreadable native lighting scenario counts".into()))?;
        if counts.len() != blocks.len() {
            return invalid("Native lighting scenario counts are incomplete");
        }
        Ok(counts)
    };
    let scenario_tag = format!("{scenario_path}.scenario");
    let counts = query_counts(&scenario_tag)?;
    if counts[0] > sky_limit {
        for bsp in bake_bsps {
            let slots = runner.run(edit, &[
                "-t".into(), tags_arg.clone(), "-G".into(), "clusters[*].sky".into(),
                format!("{bsp}.scenario_structure_bsp"),
            ], workspace, "bsp-bake-scenario", 64)?;
            if slots.trim().is_empty() || !slots.lines().all(|slot| {
                slot.trim().parse::<i32>().is_ok_and(|slot| {
                    matches!(slot, -1 | 65535) || (0..sky_limit as i32).contains(&slot)
                })
            }) {
                return invalid(format!("The lighting tool cannot bake {bsp} with its expanded or unreadable sky assignments"));
            }
        }
    }
    if blocks.iter().zip(&counts).all(|((_, limit), count)| count <= limit) {
        return bake(scenario_path);
    }

    let source = tags.join(safe_relative(&scenario_tag)?);
    let original_hash = maps::hash_file(&source)?;
    let copy = safe_relative(scenario_path)?.with_file_name(format!("gsbake_{}", &runner.id[..8]));
    // Invader joins save-as to the host filesystem root. Windows verbatim
    // tag roots require backslashes even though tag IDs accept either spelling.
    let copy_tag = copy.with_extension("scenario").to_string_lossy()
        .replace(['\\', '/'], std::path::MAIN_SEPARATOR_STR);
    let file = tags.join(copy.with_extension("scenario"));
    reject_links(&file)?;
    if file.try_exists()? {
        return invalid("The bake-only scenario path already exists");
    }
    let mut args = vec!["-t".into(), tags_arg.clone()];
    for ((key, limit), &count) in blocks.iter().zip(&counts) {
        if count > *limit {
            args.extend(["-E".into(), format!("{key}[{limit}-{}]", count - 1)]);
        }
    }
    args.extend(["-O".into(), copy_tag.clone(), scenario_tag]);
    runner.run(edit, &args, workspace, "bsp-bake-scenario", 64)?;
    if maps::hash_file(&source)? != original_hash {
        return invalid("Native lighting changed the original gameplay scenario");
    }
    reject_links(&file)?;
    if !file.is_file() {
        return invalid(format!("Invader did not write the bake-only scenario at {copy_tag}"));
    }
    let operation = (|| {
        let expected = blocks.iter().zip(&counts).map(|((_, limit), count)| (*count).min(*limit));
        if !query_counts(&copy_tag)?.into_iter().eq(expected) || maps::hash_file(&source)? != original_hash {
            return invalid("The bake-only scenario differs from the reviewed scenario copy");
        }
        bake(&copy.to_string_lossy().replace('/', "\\"))
    })();
    if maps::hash_file(&source)? != original_hash {
        return invalid("Native lighting changed the original gameplay scenario");
    }
    reject_links(&file)?;
    fs::remove_file(&file)?;
    operation
}

// Resolve both the authored staging tree and the preserved cache through the
// same native dependency reader. Existing authored files always take precedence.
fn prepare_connector_scenery_dependencies(
    scenery: &[crate::bsp_scenery::Placement], source: &project::Source, tools: &Toolchain,
    runner: &Runner, workspace: &Path, tags: &Path,
) -> Result<()> {
    if scenery.is_empty() {
        return Ok(());
    }
    let dependency = find_tool(tools, "invader-dependency")?;
    let roots: BTreeSet<_> = scenery.iter().map(|row|
        format!("{}.scenery", row.tag_path.replace('\\', "/"))).collect();
    let read = |root: &str, recovered: Option<&Path>| {
        let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
        if let Some(directory) = recovered {
            args.extend(["-t".into(), directory.to_string_lossy().into_owned()]);
        }
        args.extend(["-r".into(), root.into()]);
        runner.run(&dependency, &args, workspace, "bsp-bake-dependencies", 63)
    };
    let mut incomplete = Vec::new();
    let mut results = BTreeMap::new();
    for root in &roots {
        let staged = tags.join(safe_relative(root)?);
        reject_links(&staged)?;
        if !staged.is_file() {
            incomplete.push(root);
            continue;
        }
        let log = read(root, None)?;
        let mut complete = true;
        for row in crate::native_operations::dependency_lines(&log)? {
            let staged = tags.join(safe_relative(&row.path)?);
            reject_links(&staged)?;
            complete &= !row.reported_broken && staged.is_file();
        }
        if complete {
            results.insert(root.clone(), log);
        } else {
            incomplete.push(root);
        }
    }

    let mut copied = 0;
    if !incomplete.is_empty() {
        let extractor = find_tool(tools, "invader-extract")?;
        let resources = source.resource_directory.as_deref().or_else(|| source.preserved_path.parent())
            .ok_or_else(|| SparkError::Invalid("Missing source directory for connector dependency recovery".into()))?;
        crate::tag_exchange::verify_source_snapshot(source, Some(resources))?;
        let recovered = workspace.join("connector-bake-dependencies");
        fs::create_dir(&recovered)?;
        for batch in incomplete.chunks(24) {
            let mut args = vec!["-G".into(), "-m".into(), resources.to_string_lossy().into_owned(),
                "-t".into(), recovered.to_string_lossy().into_owned(), "-r".into()];
            for root in batch {
                args.extend(["-s".into(), (*root).clone()]);
            }
            args.push(source.preserved_path.to_string_lossy().into_owned());
            runner.run(&extractor, &args, workspace, "bsp-bake-dependencies", 63)?;
        }
        crate::tag_exchange::verify_source_snapshot(source, Some(resources))?;
        let mut required = BTreeSet::new();
        for root in incomplete {
            let log = read(root, Some(&recovered))?;
            required.insert(root.clone());
            required.extend(dependency_paths(&log)?);
            results.insert(root.clone(), log);
        }
        if required.len() > 8192 {
            return invalid("Connector lighting scenery dependency closure exceeds 8192 files");
        }
        // Check every input before staging any recovered file. The overlay
        // read includes hidden descendants of files absent on the first pass.
        let mut additions = Vec::new();
        for path in required {
            let target = tags.join(safe_relative(&path)?);
            reject_links(&target)?;
            if target.is_file() {
                continue;
            }
            let input = dependency_input(tags, &recovered, &path)?;
            additions.push((input.metadata()?.len(), maps::hash_file(&input)?, input, target));
        }
        for (size, hash, input, target) in additions {
            crate::native_staging::copy_file(&input, &target, size, Some(&hash), runner.cancel)?;
            copied += 1;
        }
    }
    let (verified, _) = crate::native_staging::collect_dependency_files(tags, roots, false, 8192, 8192,
        |root| results.remove(root).ok_or_else(|| SparkError::Invalid(format!("Missing dependency readback for {root}"))))?;
    runner.emit("bsp-bake-dependencies",
        format!("Verified {} scenery dependency files for lighting, recovered {copied} from the exact cache", verified.len()),
        63, "info");
    Ok(())
}

fn with_isolated_connector_bake(
    project: &Project, inspection: &MapInspection, tools: &Toolchain, edit: &Path, runner: &Runner,
    workspace: &Path, bsp: &str, replacement_slot: usize,
    mut bake: impl FnMut(&str, bool) -> Result<()>,
) -> Result<()> {
    let tags = workspace.join("tags");
    let query = |tag: &str, fields: &[&str]| {
        let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
        args.extend(fields.iter().map(|field| (*field).into()));
        args.push(tag.into());
        runner.run(edit, &args, workspace, "bsp-bake-scenario", 64)
    };

    let bake_ordinary = |bake: &mut dyn FnMut(&str, bool) -> Result<()>| with_native_bake_scenario(&inspection.scenario_path, edit, runner,
        workspace, &tags, [bsp], |scenario| bake(scenario, false));
    // Only use the isolated scenario for the explicitly filled, fully covered
    // connector. Keep the full context when local scenario objects may light it.
    let plan = project.bsp_assembly.as_ref().expect("retained connector plan");
    let structure = format!("{bsp}.scenario_structure_bsp");
    let object_can_affect_lighting = |object: &maps::SceneObject| matches!(object.kind.as_str(),
        "Scenery" | "Light fixture" | "Machine" | "Control" | "Source model");
    if !plan.tunnel_bake_fill {
        return bake_ordinary(&mut bake);
    }
    // A compiled-map project carries its original objects in the editor scene.
    // Only additions and edits require the full scenario at this stage.
    let original_objects: BTreeMap<_, _> = inspection.objects.iter()
        .filter(|object| object_can_affect_lighting(object))
        .map(|object| (object.id.as_str(), object)).collect();
    let edited_light_context = project.scene.iter().filter(|object| object_can_affect_lighting(object))
        .any(|object| original_objects.get(object.id.as_str()).copied() != Some(object));
    if edited_light_context {
        runner.emit("bsp-bake-scenario", "Using authored scenario lighting after a scene object edit", 64, "info");
        return bake_ordinary(&mut bake);
    }
    let skies = query(&structure, &["-G", "clusters[*].sky"])?;
    if skies.trim().is_empty() || !skies.lines().all(|line| matches!(line.trim(), "-1" | "65535")) {
        runner.emit("bsp-bake-scenario", "Using authored scenario lighting for sky-linked clusters", 64, "info");
        return bake_ordinary(&mut bake);
    }
    let source = project.source.as_ref().expect("retained connector source");
    let membership = maps::native_bsp_placements(&source.preserved_path, inspection)?;
    let mut local_scenery = Vec::new();
    for object in inspection.objects.iter().filter(|object| object_can_affect_lighting(object)) {
        let Some(mask) = object.source_offset.and_then(|offset| membership.memberships.get(&offset)) else {
            return bake_ordinary(&mut bake);
        };
        if mask & (1u16 << replacement_slot) == 0 {
            continue;
        }
        if object.kind != "Scenery" {
            runner.emit("bsp-bake-scenario", "Using authored scenario lighting for connector-local devices", 64, "info");
            return bake_ordinary(&mut bake);
        }
        local_scenery.push(object);
    }
    let scenery = crate::bsp_scenery::source_rows(&source.preserved_path, inspection, local_scenery)?;
    prepare_connector_scenery_dependencies(&scenery, source, tools, runner, workspace, &tags)?;

    let parent = safe_relative(bsp)?.with_file_name(format!("gsbake_{}", &runner.id[..8]));
    let tag = parent.with_extension("scenario").to_string_lossy()
        .replace(['\\', '/'], std::path::MAIN_SEPARATOR_STR);
    let file = tags.join(parent.with_extension("scenario"));
    reject_links(&file)?;
    if file.try_exists()? {
        return invalid("The isolated bake scenario path already exists");
    }
    let gameplay = tags.join(safe_relative(&format!("{}.scenario", inspection.scenario_path))?);
    let gameplay_hash = maps::hash_file(&gameplay)?;
    let structure_file = tags.join(safe_relative(&structure)?);
    let structure_hash = maps::hash_file(&structure_file)?;
    let operation = (|| {
        query(&tag, &["-N", "-S", "type", "multiplayer", "-I", "structure_bsps", "1", "end",
            "-S", "structure_bsps[0].structure_bsp", &structure])?;
        if query(&tag, &["-C", "structure_bsps"])?.trim() != "1"
            || !native_reference_matches(&query(&tag, &["-G", "structure_bsps[0].structure_bsp"])?, &structure)
        {
            return invalid("The isolated lighting scenario did not bind exactly the reviewed connector");
        }
        append_scenery(&scenery, &tag, 0, None, edit, runner, workspace, &tags)?;
        bake(&parent.to_string_lossy().replace('/', "\\"), true)?;
        let bitmap = query(&structure, &["-G", "lightmaps_bitmap"])?;
        let pages = query(&structure, &["-C", "lightmaps"])?;
        let bitmap = tags.join(safe_relative(bitmap.trim())?);
        reject_links(&bitmap)?;
        if pages.trim().parse::<usize>().unwrap_or_default() == 0
            || bitmap.extension().and_then(|ext| ext.to_str()) != Some("bitmap")
            || !bitmap.is_file() || maps::hash_file(&structure_file)? == structure_hash
        {
            return invalid("Halo Tool did not write native connector lightmap pages and bitmap");
        }
        Ok(())
    })();
    reject_links(&file)?;
    if file.try_exists()? {
        fs::remove_file(&file)?;
    }
    if maps::hash_file(&gameplay)? != gameplay_hash {
        return invalid("Native lighting changed the original gameplay scenario");
    }
    operation
}

fn bake_structure_lightmaps(
    project: &Project, tool: &Path, runner: &Runner, workspace: &Path, scenario: &str, bsp: &str, isolated: bool,
) -> Result<()> {
    let quality = crate::native_lighting::request(project).map(|request| request.lightmap_quality()).unwrap_or(["0", "0.1"]);
    let result = native_step(tool, runner, workspace,
        &["lightmaps".into(), scenario.into(), bsp.into(), quality[0].into(), quality[1].into()],
        if isolated { "bsp-isolated-lightmaps" } else { "bsp-lightmaps" });
    if let Err(error) = result {
        // Halo Tool puts the bake witness at the game root, with the scenario
        // and structure names rather than a path from the log.
        if let (Some(scenario), Some(bsp)) = (scenario.rsplit(['\\', '/']).next(), bsp.rsplit(['\\', '/']).next()) {
            if let Ok(relative) = safe_relative(&format!("{scenario}_{bsp}_lightmaps_errors.wrl")) {
                if let Some(payload) = structure_witness(&workspace.join(relative)) {
                    runner.emit("bsp-structure-witness", payload, 90, "info");
                }
            }
        }
        return Err(error);
    }
    Ok(())
}

// Temporarily make the connector's private shader alias emit neutral light.
// Restore the unmodified material before cache compilation, even on failure.
fn bake_enclosed_connector(
    project: &Project, tool: &Path, runner: &Runner<'_>, workspace: &Path, edit: &Path,
    scenario: &str, bsp: &str, geometry: &AssemblyGeometry, isolated: bool,
) -> Result<()> {
    let material = geometry.materials.first()
        .filter(|material| material.source == 0 && material.shader_class.as_deref() == Some("senv"))
        .ok_or_else(|| SparkError::Invalid("The enclosed connector has no native environment shader".into()))?;
    let tag = format!("gsbsp_{}_0\\materials\\{}.shader_environment", &runner.id[..8], material.name);
    let tags = workspace.join("tags");
    let alias = tags.join(safe_relative(&tag)?);
    reject_links(&alias)?;
    let original = fs::read(&alias)?;
    let before = maps::hash_file(&alias)?;
    let run = |fields: &[&str]| {
        let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
        args.extend(fields.iter().map(|value| value.to_string()));
        args.push(tag.clone());
        runner.run(edit, &args, workspace, "tunnel-lighting", 65)
    };
    let value = run(&["-G", "power"])?;
    let power = value.trim().parse::<f32>().ok().filter(|value| value.is_finite() && *value >= 0.)
        .ok_or_else(|| SparkError::Invalid("The connector shader power is invalid".into()))?;
    if power > 0. {
        return bake_structure_lightmaps(project, tool, runner, workspace, scenario, bsp, isolated);
    }
    let bake = (|| {
        run(&["-S", "power", "1", "-S", "color_of_emitted_light", "1,1,1"])?;
        if run(&["-G", "power"])?.trim().parse::<f32>().ok() != Some(1.) {
            return invalid("The tunnel lighting fill did not reach the staged shader");
        }
        bake_structure_lightmaps(project, tool, runner, workspace, scenario, bsp, isolated)
    })();
    project::atomic_write(&alias, &original, false)?;
    if maps::hash_file(&alias)? != before {
        return invalid("The original staged connector shader could not be restored");
    }
    bake
}

pub(crate) struct PreparedPartitions {
    pub receipt: serde_json::Value,
    pub switches: Vec<bsp_assembly::PartitionSwitch>,
    pub intact_overlaps: Option<[[[f64; 3]; 2]; 2]>,
    pub intact_sky_offset: Option<u8>,
    pub replacement_slots: Option<[usize; 2]>,
    pub retained_entrance_caps: [bool; 2],
    pub overlap: [[f64; 3]; 2],
    pub structure_tags: Vec<String>,
    pub scenery: Vec<crate::bsp_scenery::Placement>,
    pub donor_tag: String,
    pub donor_environment: Option<crate::bsp_audio::DonorEnvironment>,
    pub replacement_environment: Option<crate::bsp_audio::DonorEnvironment>,
    pub pickups: Option<crate::bsp_pickups::PreparedPickups>,
    pub netgame_flags: Option<crate::bsp_netgame_flags::PreparedFlags>,
    pub player_starts: Option<crate::bsp_player_starts::PreparedStarts>,
}

fn bind_partition_scenario(
    inspection: &MapInspection, edit: &Path, runner: &Runner, workspace: &Path, tags: &Path,
    original_structures: &[String], structures: &[String], switches: &[bsp_assembly::PartitionSwitch],
) -> Result<()> {
    let scenario = format!("{}.scenario", inspection.scenario_path);
    let scenario_file = tags.join(safe_relative(&scenario)?);
    let tags_arg = tags.to_string_lossy().into_owned();
    let run = |mut fields: Vec<String>| {
        let mut args = vec!["-t".into(), tags_arg.clone()];
        args.append(&mut fields);
        args.push(scenario.clone());
        runner.run(edit, &args, workspace, "partition-scenario", 58)
    };
    let bsp_count = || run(vec!["-C".into(), "structure_bsps".into()])?.trim().parse::<usize>()
        .map_err(|_| SparkError::Invalid("Native scenario BSP count is unreadable".into()));
    let verify_slots = |paths: &[String]| {
        if bsp_count()? != paths.len() { return invalid("Native scenario BSP count differs from the reviewed source"); }
        for (index, path) in paths.iter().enumerate() {
            let observed = run(vec!["-G".into(), format!("structure_bsps[{index}].structure_bsp")])?;
            if !native_reference_matches(&observed, &format!("{path}.scenario_structure_bsp")) {
                return invalid(format!("Native scenario BSP slot {index} differs from the reviewed structure"));
            }
        }
        Ok(())
    };
    let additions = structures.len().checked_sub(original_structures.len())
        .filter(|count| (1..=2).contains(count) && structures.len() <= 16)
        .ok_or_else(|| SparkError::Invalid("Invalid native BSP extension size".into()))?;
    if additions == 2 && (!structures.starts_with(original_structures) || switches.len() != 4) {
        return invalid("An intact extension must retain the original BSP slots and bind four switches");
    }
    let mut reviewed = BTreeSet::new();
    for transition in switches {
        if maps::native_bsp_switch_name(&transition.name)
            .is_none_or(|(from, to)| from >= structures.len() || to >= structures.len())
            || !reviewed.insert(transition.name.as_str())
        {
            return invalid("Native BSP extension has an invalid or duplicate directional switch");
        }
    }
    verify_slots(original_structures)?;
    let mut args = vec!["-I".into(), "structure_bsps".into(), additions.to_string(), "end".into()];
    for (index, bsp) in structures.iter().enumerate().filter(|(index, bsp)| original_structures.get(*index) != Some(*bsp)) {
        args.extend(["-S".into(), format!("structure_bsps[{index}].structure_bsp"), format!("{bsp}.scenario_structure_bsp")]);
    }
    run(args)?;
    verify_slots(structures)?;
    let mut before = run(vec!["-L".into()])?;
    for transition in switches {
        let count = crate::native_operations::scenario_volume_choices(&before)?.len();
        let index = u16::try_from(count).map_err(|_| SparkError::Invalid("Too many native trigger volumes".into()))?;
        let operation = crate::native_operations::Operation::TriggerVolume {
            append: true, index, name: transition.name.clone(), geometry: transition.geometry.clone(),
            source_sha256: maps::hash_file(&scenario_file)?,
        };
        operation.validate("scnr", &scenario)?;
        let args = operation.arguments_with_fields(tags, "scnr", &scenario, &before)?;
        runner.run(edit, &args, workspace, "partition-switches", 59)?;
        let after = run(vec!["-L".into()])?;
        crate::native_operations::reviewed_difference(&before, &after, &operation)?;
        before = after;
    }
    Ok(())
}

// Return only loose immutable-layout input from the reviewed cache. Native
// dependency extraction and the existing namespacer handle all tag references.
/// Recover a blank donor selection before the painted-detail check. Only use
/// a fresh job-owned root, never the process directory or the base tagset.
pub(crate) fn connected_donor_tags(
    plan: &bsp_assembly::BspAssembly, donor: &MapInspection,
    tools: &Toolchain, runner: &Runner, workspace: &Path,
) -> Result<PathBuf> {
    if plan.preserve_donor_bsp || !plan.donor_tags_directory.as_os_str().is_empty() {
        return Ok(plan.donor_tags_directory.clone());
    }
    let source = &plan.donor_source;
    if source.cache_version != 609 || donor.sha256 != source.sha256 {
        return invalid("Automatic BSP recovery needs the original Custom Edition donor map");
    }
    let bsp = bsp_tag(&source.preserved_path, donor, plan.donor_bsp_index)?;
    let scenery = crate::bsp_scenery::plan(plan, donor)?;
    let empty = workspace.join("empty-donor-input");
    let tags = workspace.join("connected-donor-tags");
    fs::create_dir(&empty)?;
    recover_missing_roots(&empty, &tags, &bsp, &scenery, Some((source, donor)), tools, runner, workspace)?;
    Ok(tags)
}

fn extract_intact_donor(
    plan: &bsp_assembly::BspAssembly, donor: &MapInspection, donor_bsp: &str,
    tools: &Toolchain, runner: &Runner, workspace: &Path,
) -> Result<(PathBuf, Vec<String>)> {
    let source = &plan.donor_source;
    let resources = source.resource_directory.as_deref().ok_or_else(||
        SparkError::Invalid("Connect the original CE donor resource banks before preserving its BSP".into()))?;
    crate::tag_exchange::verify_source_snapshot(source, Some(resources))?;
    crate::native_resources::review(source, donor, resources)?;
    let root = workspace.join("intact-donor-tags");
    fs::create_dir(&root)?;
    let scenario = format!("{}.scenario", donor.scenario_path);
    let edit = find_tool(tools, "invader-edit")?;
    let extract = find_tool(tools, "invader-extract")?;
    let extract_tags = |cache: &Path, roots: &[String], recursive: bool| {
        let mut args = vec!["-t".into(), root.to_string_lossy().into_owned(),
            "-m".into(), resources.to_string_lossy().into_owned()];
        for tag in roots { args.extend(["-s".into(), tag.clone()]); }
        if recursive { args.push("-r".into()); }
        args.push(cache.to_string_lossy().into_owned());
        runner.run(&extract, &args, workspace, "extract", 38)
    };
    extract_tags(&source.preserved_path, std::slice::from_ref(&scenario), false)?;
    let sky_count = runner.run(&edit, &["-t".into(), root.to_string_lossy().into_owned(), "-C".into(),
        "skies".into(), scenario.clone()], workspace, "partition-environment", 39)?
        .trim().parse::<usize>().ok().filter(|&count| count <= 8)
        .ok_or_else(|| SparkError::Invalid("Native donor sky count is unreadable".into()))?;
    let mut skies = Vec::with_capacity(sky_count);
    for index in 0..sky_count {
        let sky = runner.run(&edit, &["-t".into(), root.to_string_lossy().into_owned(), "-G".into(),
            format!("skies[{index}].sky"), scenario.clone()], workspace, "partition-environment", 39)?;
        let sky = sky.trim();
        safe_relative(sky)?;
        if !sky.ends_with(".sky") { return invalid("Donor has an unsupported empty or non-native sky reference"); }
        skies.push(sky.to_owned());
    }
    let mut dependencies = vec![format!("{donor_bsp}.scenario_structure_bsp")];
    dependencies.extend_from_slice(&skies);
    if plan.translation == [0.; 3] {
        extract_tags(&source.preserved_path, &dependencies, true)?;
    } else {
        let (cache, _) = maps::translate_bsp_extraction_input(&source.preserved_path, donor, plan.translation)?;
        let input = workspace.join("intact-donor-extract.map");
        project::atomic_write(&input, &cache, false)?;
        let result = extract_tags(&input, &dependencies, true);
        fs::remove_file(&input)?;
        result?;
    }
    for tag in &dependencies {
        if !root.join(safe_relative(tag)?).is_file() { return invalid(format!("Intact donor extraction is missing {tag}")); }
    }
    crate::tag_exchange::verify_source_snapshot(source, Some(resources))?;
    Ok((root, skies))
}

fn intact_sky_span(existing: &[String], used: &BTreeSet<usize>, donor_count: usize, limit: usize) -> Result<usize> {
    if existing.len() > limit || used.iter().any(|&slot| slot >= existing.len()) {
        return invalid("Retained BSP references an invalid native sky slot");
    }
    if donor_count <= limit - existing.len() {
        return Ok(existing.len());
    }
    // Keep the first native reference for each sky even if no cluster uses it.
    // Only a later, unused copy of the same sky may be overwritten.
    if donor_count > limit { return invalid(format!("The donor exceeds the reviewed {limit}-slot sky budget")); }
    let mut names = BTreeSet::new();
    let mut available = vec![true; limit];
    for (slot, name) in existing.iter().enumerate() {
        let name = name.replace('/', "\\").to_ascii_lowercase();
        available[slot] = name.ends_with(".sky") && !names.insert(name) && !used.contains(&slot);
    }
    available.windows(donor_count).position(|span| span.iter().all(|&slot| slot))
        .ok_or_else(|| SparkError::Invalid(format!("The intact extension exceeds the reviewed {limit}-slot sky budget after checking unused duplicate slots")))
}

#[test]
fn intact_sky_binding_uses_only_unused_duplicate_slots_when_full() {
    let skies = ["a.sky", "b.sky", "c.sky", "night.sky", "dusk.sky", "dusk.sky", "dusk.sky", "ice.sky"].map(str::to_owned);
    let used = BTreeSet::from([0, 1, 2, 3, 7]);
    assert_eq!(intact_sky_span(&skies, &used, 1, 8).unwrap(), 5);
    assert_eq!(intact_sky_span(&skies, &used, 2, 8).unwrap(), 5);
    assert_eq!(intact_sky_span(&skies, &used, 8, 16).unwrap(), 8);
    assert!(intact_sky_span(&skies, &used, 9, 16).is_err());
    assert!(intact_sky_span(&skies, &used, 3, 8).is_err());
    assert!(intact_sky_span(&skies, &BTreeSet::from([0, 1, 2, 3, 5, 6, 7]), 1, 8).is_err());
    assert_eq!(intact_sky_span(&skies[..6], &used.iter().copied().filter(|&n| n < 6).collect(), 1, 8).unwrap(), 6);
}

fn bind_intact_skies(
    edit: &Path, runner: &Runner, workspace: &Path, tags: &Path,
    scenario: &str, retained: &[String], donor: &str, donor_skies: &[String], limit: usize,
) -> Result<u8> {
    let run = |tag: &str, fields: Vec<String>| {
        let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
        args.extend(fields);
        args.push(tag.into());
        runner.run(edit, &args, workspace, "partition-environment", 57)
    };
    let base_count = run(scenario, vec!["-C".into(), "skies".into()])?.trim()
        .parse::<usize>().ok().filter(|&count| count <= limit)
        .ok_or_else(|| SparkError::Invalid(format!("Retained scenario exceeds the reviewed {limit}-slot sky budget")))?;
    if donor_skies.len() > limit { return invalid(format!("Donor exceeds the reviewed {limit}-slot sky budget")); }
    let read_slots = || -> Result<Vec<String>> {
        Ok(run(scenario, vec!["-G".into(), "skies[*].sky".into()])?
            .lines().map(str::trim).map(str::to_owned).collect())
    };
    let original = if base_count == 0 { Vec::new() } else { read_slots()? };
    if original.len() != base_count { return invalid("Retained native sky slots are unreadable"); }
    let read_clusters = |tag: &str, slot_count| -> Result<Vec<usize>> {
        run(tag, vec!["-G".into(), "clusters[*].sky".into()])?.lines().map(|value| {
            value.trim().parse::<usize>().ok().filter(|&index| index == 65535 || index < slot_count)
                .ok_or_else(|| SparkError::Invalid(format!("A cluster in {tag} references an invalid sky slot")))
        }).collect()
    };
    let indices = read_clusters(donor, donor_skies.len())?;
    if donor_skies.is_empty() { return Ok(0); }
    let mut used = BTreeSet::new();
    if base_count + donor_skies.len() > limit {
        for structure in retained {
            used.extend(read_clusters(&format!("{structure}.scenario_structure_bsp"), base_count)?
                .into_iter().filter(|&index| index != 65535));
        }
    }
    let offset = intact_sky_span(&original, &used, donor_skies.len(), limit)?;
    let append = (offset + donor_skies.len()).saturating_sub(base_count);
    let mut expected_slots = original;
    expected_slots.resize(base_count + append, String::new());
    let mut args = Vec::new();
    if append != 0 { args.extend(["-I".into(), "skies".into(), append.to_string(), "end".into()]); }
    for (index, sky) in donor_skies.iter().enumerate() {
        let slot = offset + index;
        let sky = format!("gsbsp_{}_1\\{sky}", &runner.id[..8]);
        expected_slots[slot] = sky.clone();
        args.extend(["-S".into(), format!("skies[{slot}].sky"), sky]);
    }
    run(scenario, args)?;
    let actual_slots = read_slots()?;
    let normalize = |path: &str| path.replace('/', "\\").to_ascii_lowercase();
    if !actual_slots.iter().map(|path| normalize(path)).eq(expected_slots.iter().map(|path| normalize(path))) {
        return invalid("Native scenario sky slots differ from the reviewed bindings");
    }
    if offset != 0 {
        let mut args = Vec::new();
        for (cluster, &index) in indices.iter().enumerate().filter(|(_, i)| **i != 65535) {
            args.extend(["-S".into(), format!("clusters[{cluster}].sky"), (offset + index).to_string()]);
            // Bound Windows native command lines on highly partitioned donors.
            if args.len() >= 600 { run(donor, std::mem::take(&mut args))?; }
        }
        if !args.is_empty() { run(donor, args)?; }
    }
    let after = run(donor, vec!["-G".into(), "clusters[*].sky".into()])?;
    let expected = indices.into_iter().map(|i| if i == 65535 { i } else { offset + i }).collect::<Vec<_>>();
    if !after.lines().map(|s| s.trim().parse::<usize>().ok()).eq(expected.into_iter().map(Some)) {
        return invalid("Intact donor sky remap did not survive native readback");
    }
    Ok(offset as u8)
}

fn native_sky_listener(
    mut query: impl FnMut(&str) -> Result<String>,
    cluster_count: usize,
) -> Result<crate::bsp_audio::ListenerTree> {
    let integers = |text: String, max: usize| -> Result<Vec<u32>> {
        let rows = text.lines().take(max + 1).map(|row| {
            let row = row.trim();
            row.parse::<u32>().or_else(|_| row.parse::<i32>().map(|value| value as u32))
                .map_err(|_| SparkError::Invalid("Native sky BSP index is unreadable".into()))
        }).collect::<Result<Vec<_>>>()?;
        if rows.is_empty() || rows.len() > max { return invalid("Native sky BSP index exceeds its bounds"); }
        Ok(rows)
    };
    let nodes = "collision_bsp[0].bsp3d_nodes[*]";
    let planes_at = integers(query(&format!("{nodes}.plane"))?, 131072)?;
    let back = integers(query(&format!("{nodes}.back_child"))?, 131072)?;
    let front = integers(query(&format!("{nodes}.front_child"))?, 131072)?;
    if planes_at.len() != back.len() || planes_at.len() != front.len() {
        return invalid("Native sky BSP node fields disagree about their size");
    }
    let planes = query("collision_bsp[0].planes[*].plane")?.lines().take(65537).map(|line| {
        let mut plane = [0.; 4];
        let fields = line.split(',').collect::<Vec<_>>();
        if fields.len() != 4 { return invalid("Native sky BSP plane has the wrong dimension"); }
        for (value, field) in plane.iter_mut().zip(fields) {
            *value = field.trim().parse::<f32>().ok().filter(|value| value.is_finite())
                .ok_or_else(|| SparkError::Invalid("Native sky BSP plane is unreadable".into()))?;
        }
        Ok(plane)
    }).collect::<Result<Vec<_>>>()?;
    if planes.is_empty() || planes.len() > 65536 { return invalid("Native sky BSP plane count exceeds its bounds"); }
    let leaf_clusters = integers(query("leaves[*].cluster")?, 65536)?.into_iter().map(|slot| {
        if slot == u16::MAX as u32 || slot == u32::MAX { return Ok(None); }
        if (slot as usize) < cluster_count { return Ok(Some(slot as usize)); }
        invalid("Native sky BSP leaf references an invalid cluster")
    }).collect::<Result<Vec<_>>>()?;
    let node_count = planes_at.len();
    let nodes = planes_at.into_iter().zip(back).zip(front).map(|((plane, back), front)| {
        let valid = |child: u32| {
            let count = if child >> 31 == 0 { node_count } else { leaf_clusters.len() };
            child == u32::MAX || ((child & 0x7fff_ffff) as usize) < count
        };
        if plane as usize >= planes.len() || !valid(back) || !valid(front) {
            return invalid("Native sky BSP node references invalid geometry");
        }
        Ok([plane, back, front])
    }).collect::<Result<Vec<_>>>()?;
    Ok(crate::bsp_audio::ListenerTree { nodes, planes, leaf_clusters })
}

#[test]
fn native_sky_listener_keeps_unsigned_and_signed_leaf_addresses() {
    let leaf_row = "0\n1\n";
    let mut source = |field: &str| -> Result<String> {
        let value = match field {
            "collision_bsp[0].bsp3d_nodes[*].plane" => "0\n",
            "collision_bsp[0].bsp3d_nodes[*].back_child" => "-2147483648\n",
            "collision_bsp[0].bsp3d_nodes[*].front_child" => "2147483649\n",
            "collision_bsp[0].planes[*].plane" => "1.0,0.0,0.0,0.0\n",
            "leaves[*].cluster" => leaf_row,
            _ => panic!("unexpected native field: {field}"),
        };
        Ok(value.into())
    };
    let tree = native_sky_listener(&mut source, 2).unwrap();
    assert_eq!(tree.cluster_at([-1., 0., 0.]), Some(0));
    assert_eq!(tree.cluster_at([1., 0., 0.]), Some(1));
    assert!(native_sky_listener(source, 1).is_err());
}

fn apply_outdoor_stock_skies(
    project: &Project, structure: &str, scenario: &str, edit: &Path,
    tools: &Toolchain, runner: &Runner, workspace: &Path, tags: &Path, limit: usize,
) -> Result<()> {
    let bindings = project.inherited_bsp_connections.iter().chain(project.bsp_assembly.iter())
        .filter_map(|plan| bsp_assembly::outdoor_sky_witnesses(plan).map(|witnesses| (plan, witnesses)))
        .collect::<Vec<_>>();
    if bindings.is_empty() { return Ok(()); }
    let run = |root: &Path, tag: &str, fields: &[String]| {
        let mut args = vec!["-t".into(), root.to_string_lossy().into_owned()];
        args.extend_from_slice(fields);
        args.push(tag.to_owned());
        let phase = if fields.first().is_some_and(|field| field == "-G")
            && fields.get(1).is_some_and(|field| field.starts_with("collision_bsp[") || field.starts_with("leaves["))
        { "outdoor-sky-tree" } else { "outdoor-sky-source" };
        runner.run(edit, &args, workspace, phase, 65)
    };
    let get = |root: &Path, tag: &str, key: &str| run(root, tag, &["-G".into(), key.into()]);
    let structure = format!("{structure}.scenario_structure_bsp");
    let count = run(tags, &structure, &["-C".into(), "clusters".into()])?.trim().parse::<usize>()
        .ok().filter(|&count| (1..=8192).contains(&count))
        .ok_or_else(|| SparkError::Invalid("Native outdoor BSP has an invalid cluster count".into()))?;
    let listener = native_sky_listener(|key| get(tags, &structure, key), count)?;
    let normalize = |name: &str| name.replace('/', "\\").to_ascii_lowercase();
    let scenario = format!("{scenario}.scenario");
    let mut slots = get(tags, &scenario, "skies[*].sky")?.lines()
        .map(str::trim).filter(|name| !name.is_empty()).map(normalize).collect::<Vec<_>>();
    let extract = find_tool(tools, "invader-extract")?;
    let mut bound = BTreeSet::new();
    for (index, (plan, [base, donor])) in bindings.into_iter().enumerate() {
        let cluster = listener.cluster_at(donor).filter(|&cluster| {
            listener.cluster_at(base).is_some_and(|other| other != cluster)
        }).ok_or_else(|| SparkError::Invalid(format!("{} outdoor sky needs separate native road clusters", plan.donor_title)))?;
        if !bound.insert(cluster) {
            return invalid("Two regional sky assignments target the same outdoor BSP cluster");
        }
        let source = &plan.donor_source;
        let resources = source.resource_directory.as_deref().or_else(|| source.preserved_path.parent())
            .ok_or_else(|| SparkError::Invalid("Stock sky source has no resource directory".into()))?;
        crate::tag_exchange::verify_source_snapshot(source, Some(resources))?;
        let sky = normalize(&format!("{}.sky", bsp_assembly::outdoor_stock_sky(plan)?));
        let input = workspace.join(format!("outdoor-sky-source-{index}"));
        let slot = match slots.iter().position(|existing| *existing == sky) {
            Some(slot) => slot,
            None => {
                if slots.len() >= limit { return invalid(format!("Regional sky would exceed the reviewed {limit}-slot sky budget")); }
                let destination = tags.join(safe_relative(&sky)?);
                if !destination.is_file() {
                    fs::create_dir(&input)?;
                    runner.run(&extract, &["-t".into(), input.to_string_lossy().into_owned(), "-m".into(),
                        resources.to_string_lossy().into_owned(), "-s".into(), sky.clone(), "-r".into(),
                        source.preserved_path.to_string_lossy().into_owned()], workspace, "extract", 65)?;
                    let inventory = crate::native_staging::inventory(&input, runner.cancel)?;
                    for entry in inventory.files {
                        let relative = safe_relative(&entry.path)?;
                        let from = input.join(&relative);
                        let to = tags.join(relative);
                        reject_links(&to)?;
                        let hash = maps::hash_file(&from)?;
                        if to.is_file() {
                            if maps::hash_file(&to)? != hash {
                                return invalid(format!("Original outdoor sky dependency conflicts with an authored tag: {}", entry.path));
                            }
                        } else {
                            fs::create_dir_all(to.parent().unwrap())?;
                            crate::native_staging::copy_file(&from, &to, entry.bytes, Some(&hash), runner.cancel)?;
                        }
                    }
                    if !destination.is_file() { return invalid("Original outdoor sky dependency extraction did not produce its root"); }
                }
                let slot = slots.len();
                run(tags, &scenario, &["-I".into(), "skies".into(), "1".into(), "end".into(),
                    "-S".into(), format!("skies[{slot}].sky"), sky.clone()])?;
                slots.push(sky.clone());
                slot
            }
        };
        run(tags, &structure, &["-S".into(), format!("clusters[{cluster}].sky"), slot.to_string()])?;
        let assigned = get(tags, &structure, &format!("clusters[{cluster}].sky"))?;
        let bound_sky = get(tags, &scenario, &format!("skies[{slot}].sky"))?;
        if assigned.trim().parse::<usize>().ok() != Some(slot) || normalize(bound_sky.trim()) != sky {
            return invalid("Native outdoor sky binding failed readback");
        }
        crate::tag_exchange::verify_source_snapshot(source, Some(resources))?;
        runner.emit("outdoor-sky-source", format!("{} stock sky bound to cluster {cluster}", plan.donor_title), 65, "success");
    }
    Ok(())
}

/// Stage each native structure. Only the explicit scenario probe binds the
/// pair and appends the reviewed switches to the owned scenario copy.
fn prepare_retained_connector(
    project: &Project, inspection: &MapInspection, tools: &Toolchain,
    runner: &Runner, workspace: &Path, tags: &Path, base_tags: &Path, stage: PartitionStage,
    intact: bsp_assembly::PreservedConnector,
) -> Result<PreparedPartitions> {
    let plan = project.bsp_assembly.as_ref().unwrap();
    let source = project.source.as_ref().unwrap();
    let [slot, island] = intact.replacement_slots.ok_or_else(|| SparkError::Invalid("Missing reviewed connector slots".into()))?;
    let geometry = &intact.geometry;
    let mut structure_tags = maps::scenario_bsp_tag_paths(&source.preserved_path, inspection)?;
    let donor_tag = format!("{}.scenario_structure_bsp", structure_tags[island]);
    let structure_check = stage == PartitionStage::StructureCheck;
    let retained = if structure_check { Vec::new() } else {
        structure_tags.iter().enumerate().filter(|(index, _)| *index != slot).map(|(_, path)| {
            let file = tags.join(safe_relative(&format!("{path}.scenario_structure_bsp"))?);
            let hash = maps::hash_file(&file)?;
            Ok((file, hash))
        }).collect::<Result<Vec<_>>>()?
    };
    namespace_materials(base_tags, &structure_tags[plan.base_bsp_index], 0, geometry,
        &[], tools, runner, workspace, tags, None, &[], structure_check)?;
    if geometry.materials.iter().any(|material| material.source == 1 && material.shader_path.is_some()) {
        let donor = maps::inspect_map(&plan.donor_source.preserved_path, plan.donor_source.resource_directory.as_deref())?;
        let donor_bsp = bsp_tag(&plan.donor_source.preserved_path, &donor, plan.donor_bsp_index)?;
        let (donor_tags, _) = extract_intact_donor(plan, &donor, &donor_bsp, tools, runner, workspace)?;
        namespace_materials(&donor_tags, &donor_bsp, 1, geometry,
            &[], tools, runner, workspace, tags, Some((&plan.donor_source, &donor)), &[], structure_check)?;
    }
    let parent = format!("levels\\spark\\assembly_{}", &project.id[..8]);
    let name = "retained_connector";
    let tool = crate::conversion::native_tool(tools).ok_or_else(|| SparkError::Invalid("Missing H1A tool".into()))?;
    let (bsp, jms, compiled) = compile_structure(&tool, runner, workspace, tags, &parent, name, geometry)?;
    let edit = find_tool(tools, "invader-edit")?;
    let bound = matches!(stage, PartitionStage::Collision | PartitionStage::Lighting);
    if bound {
        let scenario = format!("{}.scenario", inspection.scenario_path);
        let key = format!("structure_bsps[{slot}].structure_bsp");
        let invoke = |fields: &[String]| {
            let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
            args.extend_from_slice(fields);
            args.push(scenario.clone());
            runner.run(&edit, &args, workspace, "partition-scenario", 58)
        };
        let old_tag = format!("{}.scenario_structure_bsp", structure_tags[slot]);
        let new_tag = format!("{bsp}.scenario_structure_bsp");
        if !native_reference_matches(&invoke(&["-G".into(), key.clone()])?, &old_tag) {
            return invalid("Editable scenario no longer has the reviewed connector in its native slot");
        }
        invoke(&["-S".into(), key.clone(), new_tag.clone()])?;
        if !native_reference_matches(&invoke(&["-G".into(), key])?, &new_tag) {
            return invalid("Editable scenario did not retain the replacement connector in its native slot");
        }
    }
    if stage == PartitionStage::Lighting {
        with_isolated_connector_bake(project, inspection, tools, &edit, runner, workspace, &bsp, slot,
            |scenario, isolated| {
                if plan.tunnel_bake_fill {
                    bake_enclosed_connector(project, &tool, runner, workspace, &edit, scenario, name, geometry, isolated)
                } else {
                    bake_structure_lightmaps(project, &tool, runner, workspace, scenario, name, isolated)
                }
            })?;
    }
    let flags = restore_collision_flags(geometry, &edit, runner, workspace, tags, &bsp)?;
    let replacement_environment = if bound {
        let original = format!("{}.scenario_structure_bsp", structure_tags[slot]);
        let replacement = format!("{bsp}.scenario_structure_bsp");
        let original_file = tags.join(safe_relative(&original)?);
        let original_hash = maps::hash_file(&original_file)?;
        let invoke = |tag: &str, fields: Vec<String>| {
            let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
            args.extend(fields);
            args.push(tag.into());
            runner.run(&edit, &args, workspace, "partition-environment", 68)
        };
        let environment = crate::bsp_audio::stage_replacement_environment(
            |args| invoke(&original, args), |args| invoke(&replacement, args),
        )?;
        if maps::hash_file(&original_file)? != original_hash {
            return invalid("Staged original structure changed during ambience transfer");
        }
        if environment.is_none() {
            runner.emit("partition-environment", "Mixed or spatial ambience needs a reviewed cluster mapping", 68, "info");
        }
        environment
    } else { None };
    for (file, hash) in &retained {
        if maps::hash_file(file)? != *hash { return invalid("Connector rebuild changed a retained BSP tag"); }
    }
    structure_tags[slot] = bsp.clone();
    let receipt = serde_json::json!({"schemaVersion": 1, "baseSha256": inspection.sha256, "donorSha256": plan.donor_source.sha256,
        "replacementSlot": slot, "donorSlot": island, "switchesRetained": intact.switches,
        "retainedEntranceCaps": intact.retained_entrance_caps,
        "scenarioBound": bound, "structures": [{"name": name, "nativeTag": bsp, "jmsSha256": maps::hash_file(&jms)?,
            "bspSha256": maps::hash_file(&compiled)?, "restoredCollisionSurfaces": flags, "report": geometry.report}]});
    Ok(PreparedPartitions { receipt, switches: vec![], intact_overlaps: Some(intact.overlaps),
        intact_sky_offset: None, replacement_slots: Some([slot, island]), retained_entrance_caps: intact.retained_entrance_caps, overlap: intact.overlaps[0],
        structure_tags, scenery: vec![], donor_tag, donor_environment: None, replacement_environment, pickups: None, netgame_flags: None, player_starts: None })
}

pub(crate) fn prepare_partition_structure(
    project: &Project, inspection: &MapInspection, tools: &Toolchain,
    runner: &Runner, workspace: &Path, tags: &Path, stage: PartitionStage, cache_version: u32, limits: crate::megaworld_build::GameplayLimits,
    retained_connector: Option<bsp_assembly::PreservedConnector>,
    prepared_donor: Option<&Path>,
) -> Result<PreparedPartitions> {
    let bind = matches!(stage, PartitionStage::Collision | PartitionStage::Lighting);
    let base_tags = if stage == PartitionStage::StructureCheck {
        tools.base_tags_directory.as_deref().ok_or_else(|| SparkError::Invalid("Missing editable base tags".into()))?
    } else {
        tags
    };
    let plan = project.bsp_assembly.as_ref().ok_or_else(|| SparkError::Invalid("Author a connection first".into()))?;
    let tool = crate::conversion::native_tool(tools).ok_or_else(|| SparkError::Invalid("BSP structures require the H1A editing kit".into()))?;
    if plan.rebuild_native_connector {
        let intact = retained_connector.ok_or_else(|| SparkError::Invalid("Missing preflight result for the retained connector".into()))?;
        return prepare_retained_connector(project, inspection, tools, runner, workspace, tags, base_tags, stage, intact);
    }
    let (base_geometry, added_geometry, switches, overlap, overlap_samples, max_floor_delta, intact_overlaps) =
        if plan.preserve_donor_bsp {
            let intact = bsp_assembly::generate_preserved_connector(project, inspection, runner.cancel)?;
            (None, intact.geometry, Vec::from(intact.switches), intact.overlaps[0], None, None, Some(intact.overlaps))
        } else {
            let parts = bsp_assembly::generate_partitioned_project(project, inspection, runner.cancel)?;
            (parts.base, parts.donor, Vec::from(parts.switches), parts.overlap, Some(parts.overlap_samples), Some(parts.max_floor_delta), None)
        };
    if let Some(base) = &base_geometry {
        base.source_preflight()?.require_buildable()?;
    }
    added_geometry.source_preflight()?.require_buildable()?;
    let donor = maps::inspect_map(&plan.donor_source.preserved_path, plan.donor_source.resource_directory.as_deref())?;
    let base_source = project.source.as_ref().ok_or_else(|| SparkError::Invalid("Missing partition base source".into()))?;
    let original_structures = maps::scenario_bsp_tag_paths(&base_source.preserved_path, inspection)?;
    if original_structures.len() != inspection.mesh.parts.len() {
        return invalid("A native source BSP is missing from its collision inspection");
    }
    let preserve_shader_paths = stage == PartitionStage::StructureCheck;
    let mut retained = Vec::new();
    if let Some(base) = &base_geometry {
        namespace_materials(base_tags, &original_structures[0], 0, base, &[], tools, runner, workspace, tags, None, &[], preserve_shader_paths)?;
    } else {
        for bsp in &original_structures {
            let file = base_tags.join(safe_relative(&format!("{bsp}.scenario_structure_bsp"))?);
            let sha = maps::hash_file(&file)?;
            retained.push((file, sha));
        }
        namespace_materials(base_tags, &original_structures[plan.base_bsp_index], 0, &added_geometry, &[], tools, runner, workspace, tags, None, &[], preserve_shader_paths)?;
    }
    let scenery = if bind { crate::bsp_scenery::plan(plan, &donor)? } else { vec![] };
    let donor_source_bsp = bsp_tag(&plan.donor_source.preserved_path, &donor, plan.donor_bsp_index)?;
    let extracted = plan.preserve_donor_bsp.then(||
        extract_intact_donor(plan, &donor, &donor_source_bsp, tools, runner, workspace)).transpose()?;
    let probe_tags;
    let root = if let Some(root) = prepared_donor { root } else {
        probe_tags = connected_donor_tags(plan, &donor, tools, runner, workspace)?;
        &probe_tags
    };
    let (donor_root, skies) = extracted.as_ref().map_or(
        (root, &[][..]), |(root, skies)| (root.as_path(), skies.as_slice()));
    namespace_materials(donor_root, &donor_source_bsp, 1, &added_geometry, &scenery,
        tools, runner, workspace, tags, Some((&plan.donor_source, &donor)), skies, preserve_shader_paths)?;
    let parent = format!("levels\\spark\\assembly_{}", &project.id[..8]);
    let edit = find_tool(tools, "invader-edit")?;
    let donor_name = if base_geometry.is_some() { "donor".into() } else { format!("region_{}", original_structures.len()) };
    if original_structures.iter().any(|tag| tag.rsplit(['\\', '/']).next().is_some_and(|name| name.eq_ignore_ascii_case(&donor_name)))
        && base_geometry.is_none()
    {
        return invalid("The generated donor BSP name already exists in the retained source");
    }
    let mut regions = Vec::with_capacity(2);
    if let Some(base) = &base_geometry { regions.push(("base", base)); }
    regions.push((donor_name.as_str(), &added_geometry));
    let built = regions.iter().map(|(name, geometry)| compile_structure(&tool, runner, workspace, tags, &parent, name, geometry))
        .collect::<Result<Vec<_>>>()?;
    let mut structure_tags = if base_geometry.is_some() {
        built.iter().map(|(tag, _, _)| tag.clone()).collect::<Vec<_>>()
    } else {
        original_structures.iter().cloned().chain(built.iter().map(|(tag, _, _)| tag.clone())).collect()
    };
    let mut intact_sky_offset = None;
    if plan.preserve_donor_bsp {
        let donor_path = format!("gsbsp_{}_1\\{}", &runner.id[..8], donor_source_bsp);
        let donor_tag = format!("{donor_path}.scenario_structure_bsp");
        if bind {
            intact_sky_offset = Some(bind_intact_skies(&edit, runner, workspace, tags,
                &format!("{}.scenario", inspection.scenario_path), &original_structures, &donor_tag, skies, limits.skies)?);
        }
        let file = tags.join(safe_relative(&donor_tag)?);
        retained.push((file.clone(), maps::hash_file(&file)?));
        structure_tags.push(donor_path);
    }
    let netgame_flags = if bind {
        Some(crate::bsp_netgame_flags::PreparedFlags::from_sources(base_source, inspection, plan, &donor, limits.flags)?)
    } else { None };
    let player_starts = if bind {
        Some(crate::bsp_player_starts::PreparedStarts::from_sources(project, inspection, plan, &donor, limits.starts)?)
    } else { None };
    let pickups = if bind {
        bind_partition_scenario(inspection, &edit, runner, workspace, tags, &original_structures, &structure_tags, &switches)?;
        append_scenery(&scenery, &format!("{}.scenario", inspection.scenario_path),
            inspection.objects.iter().filter(|row| row.kind == "Scenery").count(),
            Some(&format!("gsbsp_{}_1", &runner.id[..8])), &edit, runner, workspace, tags)?;
        Some(crate::bsp_pickups::stage(
            project, inspection, plan, &donor, tools, runner, workspace, tags, cache_version, limits.pickups,
        )?)
    } else { None };
    if stage == PartitionStage::Lighting {
        crate::native_lighting::apply(project, tags, &inspection.scenario_path, &edit, runner, workspace)?;
        if base_geometry.is_some() {
            apply_outdoor_stock_skies(project, &structure_tags[0], &inspection.scenario_path, &edit, tools, runner, workspace, tags, limits.skies)?;
        }
        with_native_bake_scenario(&inspection.scenario_path, &edit, runner, workspace, tags,
            built.iter().map(|(bsp, _, _)| bsp.as_str()), |scenario| {
            for (name, geometry) in &regions {
                if plan.tunnel_bake_fill {
                    bake_enclosed_connector(project, &tool, runner, workspace, &edit, scenario, name, geometry, false)?;
                } else {
                    bake_structure_lightmaps(project, &tool, runner, workspace, scenario, name, false)?;
                }
            }
            Ok(())
        })?;
    }
    let donor_tag = format!("{}.scenario_structure_bsp", structure_tags.last().unwrap());
    let donor_environment = if bind && !plan.preserve_donor_bsp {
        let source = format!("gsbsp_{}_1\\{}.scenario_structure_bsp", &runner.id[..8], donor_source_bsp);
        let invoke = |tag: &str, fields: Vec<String>| {
            let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
            args.extend(fields);
            args.push(tag.into());
            runner.run(&edit, &args, workspace, "partition-environment", 65)
        };
        let source_path = tags.join(safe_relative(&source)?);
        let source_hash = maps::hash_file(&source_path)?;
        let environment = crate::bsp_audio::stage_donor_environment(
            |args| invoke(&source, args), |args| invoke(&donor_tag, args), plan.yaw_degrees)?;
        if maps::hash_file(&source_path)? != source_hash {
            return invalid("Staged original donor BSP changed during ambience transfer");
        }
        if environment.is_none() {
            runner.emit("partition-environment", "Donor sky, fog or mixed ambience needs a reviewed cluster mapping", 66, "info");
        }
        environment
    } else { None };
    let structures = regions.into_iter().zip(built).map(|((name, geometry), (bsp, jms, compiled))| {
        let restored = restore_collision_flags(geometry, &edit, runner, workspace, tags, &bsp)?;
        Ok(serde_json::json!({"name": name, "nativeTag": bsp, "jmsSha256": maps::hash_file(&jms)?,
            "bspSha256": maps::hash_file(&compiled)?, "restoredCollisionSurfaces": restored, "report": geometry.report}))
    }).collect::<Result<Vec<_>>>()?;
    for (file, sha) in &retained {
        if maps::hash_file(file)? != *sha { return invalid("A retained native BSP tag was modified by the extension build"); }
    }
    let receipt = serde_json::json!({"schemaVersion": 1, "baseSha256": inspection.sha256, "donorSha256": donor.sha256,
        "retainedStructureTags": retained.len(),
        "overlap": overlap, "overlapSamples": overlap_samples, "maxFloorDelta": max_floor_delta, "intactOverlaps": intact_overlaps,
        "switches": switches, "structures": structures, "scenarioBound": bind, "donorScenery": scenery.len()});
    Ok(PreparedPartitions { receipt, switches, overlap, intact_overlaps, intact_sky_offset, replacement_slots: None, retained_entrance_caps: [false; 2], structure_tags, scenery, donor_tag, donor_environment, replacement_environment: None, pickups, netgame_flags, player_starts })
}


pub(crate) fn prepare_stock_surface_edit(
    project: &Project, inspection: &MapInspection, tools: &Toolchain,
    runner: &Runner, workspace: &Path, tags: &Path,
) -> Result<()> {
    let Some((slot, geometry, permutations)) = bsp_assembly::stock_surface_source(project, inspection, runner.cancel)? else {
        return Ok(());
    };
    let source = project.source.as_ref().ok_or_else(|| SparkError::Invalid("Stock BSP source is missing".into()))?;
    let original = bsp_tag(&source.preserved_path, inspection, slot)?;
    let tool = crate::conversion::native_tool(tools)
        .ok_or_else(|| SparkError::Invalid("Select the installed H1A Map Builder for this stock BSP rebuild".into()))?;
    let edit = find_tool(tools, "invader-edit")?;
    namespace_materials(tags, &original, 0, &geometry, &[], tools, runner, workspace, tags, None, &[], true)?;
    let parent = format!("levels\\spark\\bsp_edit_{}", &runner.id[..8]);
    let name = "stock_edit";
    let (bsp, jms, _) = compile_structure(&tool, runner, workspace, tags, &parent, name, &geometry)?;
    let scenario = format!("{}.scenario", inspection.scenario_path);
    let field = format!("structure_bsps[{slot}].structure_bsp");
    let old = format!("{original}.scenario_structure_bsp");
    let new = format!("{bsp}.scenario_structure_bsp");
    let invoke = |fields: &[String], tag: &str| {
        let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
        args.extend_from_slice(fields);
        args.push(tag.to_owned());
        runner.run(&edit, &args, workspace, "stock-bsp-source", 51)
    };
    if !native_reference_matches(&invoke(&["-G".into(), field.clone()], &scenario)?, &old) {
        return invalid("The editable scenario does not contain the original BSP in the edited slot");
    }
    invoke(&["-S".into(), field.clone(), new.clone()], &scenario)?;
    if !native_reference_matches(&invoke(&["-G".into(), field], &scenario)?, &new) {
        return invalid("The native scenario did not retain the replacement BSP");
    }
    let restored = restore_collision_flags(&geometry, &edit, runner, workspace, tags, &bsp)?;
    restore_stock_shader_permutations(&permutations, |fields| invoke(fields, &new))?;
    if crate::bsp_audio::stage_replacement_environment(
        |args| invoke(&args, &old), |args| invoke(&args, &new),
    )?.is_none() {
        return invalid("This stock BSP has spatial sky, fog or ambience assignments that require editable source geometry");
    }
    with_native_bake_scenario(&inspection.scenario_path, &edit, runner, workspace, tags, [&*bsp],
        |scenario| bake_structure_lightmaps(project, &tool, runner, workspace, scenario, name, false))?;
    project::atomic_write(&workspace.join("stock-bsp-rebuild.json"), &serde_json::to_vec_pretty(&serde_json::json!({
        "sourceSha256": inspection.sha256, "slot": slot, "original": original, "replacement": bsp,
        "sourceGeometrySha256": maps::hash_file(&jms)?, "restoredCollisionSurfaces": restored, "report": geometry.report
    }))?, false)?;
    Ok(())
}

// Material aliases allow Tool to keep stock shader variants distinct during
// structure creation. Reapply their native permutation selectors to the
// rebuilt material table before lighting it.
fn restore_stock_shader_permutations(
    permutations: &BTreeMap<String, u16>,
    invoke: impl Fn(&[String]) -> Result<String>,
) -> Result<()> {
    if permutations.is_empty() { return Ok(()); }
    let counts = invoke(&["-C".into(), "lightmaps[*].materials".into()])?;
    let paths = invoke(&["-G".into(), "lightmaps[*].materials[*].shader".into()])?;
    let mut paths = paths.lines();
    let mut restored = BTreeSet::new();
    let mut commands = Vec::new();
    let mut checks = Vec::new();
    for (page, count) in counts.lines().enumerate() {
        let count: usize = count.trim().parse()
            .map_err(|_| SparkError::Invalid("Unreadable stock BSP shader material count".into()))?;
        for material in 0..count {
            let path = paths.next()
                .ok_or_else(|| SparkError::Invalid("Native stock shader material list is incomplete".into()))?;
            let name = path.trim().rsplit(['\\', '/']).next().unwrap_or("").split('.').next().unwrap_or("");
            if let Some(&value) = permutations.get(name) {
                let field = format!("lightmaps[{page}].materials[{material}].shader_permutation");
                commands.extend(["-S".into(), field.clone(), value.to_string()]);
                checks.push((field, value));
                restored.insert(name);
            }
        }
    }
    if paths.next().is_some() || restored.len() != permutations.len() {
        return invalid("The rebuilt BSP lost a stock shader permutation group");
    }
    for batch in commands.chunks(96) { invoke(batch)?; }
    for (field, value) in checks {
        if invoke(&["-G".into(), field])?.trim().parse::<u16>().ok() != Some(value) {
            return invalid("The rebuilt BSP shader permutation did not read back");
        }
    }
    Ok(())
}

pub(crate) fn verify_stock_surface_edit(
    project: &Project, inspection: &MapInspection, output: &Path, compiled: &MapInspection,
) -> Result<()> {
    let Some(draft) = project.bsp_surface_draft.as_ref().filter(|draft| !draft.is_empty()) else {
        return Ok(());
    };
    let slot = draft.slot().ok_or_else(|| SparkError::Invalid("BSP draft is empty".into()))?;
    let part = compiled.mesh.parts.get(slot).filter(|part| part.index_count > 0)
        .ok_or_else(|| SparkError::Invalid("Rebuilt BSP has no compiled collision".into()))?;
    if compiled.mesh.parts.len() != inspection.mesh.parts.len() {
        return invalid("Stock BSP rebuild changed the scenario's BSP count");
    }
    let source = project.source.as_ref().ok_or_else(|| SparkError::Invalid("Stock BSP source is missing".into()))?;
    let from = maps::scenario_bsp_tag_paths(&source.preserved_path, inspection)?;
    let to = maps::scenario_bsp_tag_paths(output, compiled)?;
    if from.len() != to.len() || from.iter().zip(&to).enumerate().any(|(index, (a, b))|
        if index == slot { a == b || !b.ends_with("\\stock_edit") && !b.ends_with("/stock_edit") }
        else { a != b })
    {
        return invalid("Native compilation did not preserve untouched BSP slots");
    }
    let positions = &compiled.mesh.positions;
    let indices = &compiled.mesh.indices[part.index_start..part.index_start + part.index_count];
    let render = maps::render_bsp_source(output, compiled, slot)?;
    let peaks = draft.vertices.iter().map(|edit| (edit.original, edit.delta))
        .chain(draft.extrusions.iter().flat_map(|face| face.original.map(|point| (point, face.delta))));
    for (point, delta) in peaks {
        let expected = std::array::from_fn::<_, 3, _>(|i| point[i] + delta[i]);
        if !indices.iter().any(|&id| (0..3).all(|i| (f64::from(positions[id as usize * 3 + i]) - expected[i]).abs() < 0.002)) {
            return invalid("A moved surface point was missing from the rebuilt native collision");
        }
        if !render.positions.chunks_exact(3).any(|position| (0..3).all(|i| (f64::from(position[i]) - expected[i]).abs() < 0.002)) {
            return invalid("A moved surface point was missing from the rebuilt render geometry");
        }
    }
    if !draft.gaps.is_empty() {
        let collision = crate::bsp_clearance::RouteChecker::for_part(&compiled.mesh, slot)?;
        let render = crate::bsp_clearance::RouteChecker::new(&render)?;
        for gap in &draft.gaps {
            for triangle in crate::bsp_visibility::exact_outline_triangles(&gap.boundary)? {
                let center = std::array::from_fn(|axis|
                    triangle.iter().map(|&point| gap.boundary[point][axis]).sum::<f64>() / 3.);
                if !render.has_surface_near(center, 0.0025) || !collision.has_surface_near(center, 0.025) {
                    return invalid("The rebuilt gap fill is missing a render or native collision surface");
                }
            }
        }
    }
    crate::native_lighting::verify_bsp_lightmaps(output, compiled, slot)?;
    verify_compiled_base(project, inspection, compiled)
}

/// Relight the recovered stock BSP tags in place inside the disposable build.
pub(crate) fn prepare_stock_relight(
    project: &Project, inspection: &MapInspection, tools: &Toolchain,
    runner: &Runner, workspace: &Path, tags: &Path,
) -> Result<()> {
    if project.native_lighting.is_none() || project.bsp_assembly.is_some() { return Ok(()); }
    if !matches!(inspection.header.version, 13 | 609) || inspection.header.extended ||
        project.bsp_surface_draft.as_ref().is_some_and(|draft| !draft.is_empty()) {
        return invalid("Stock lighting needs an unchanged BSP from a standard MCC or Custom Edition map");
    }
    let source = project.source.as_ref().ok_or_else(|| SparkError::Invalid("Stock lighting requires a source cache".into()))?;
    let bsps = maps::scenario_bsp_tag_paths(&source.preserved_path, inspection)?;
    if bsps.is_empty() { return invalid("The source has no BSP to relight"); }
    let tool = crate::conversion::native_tool(tools)
        .ok_or_else(|| SparkError::Invalid("Set the installed H1A Map Builder to bake stock lightmaps".into()))?;
    let edit = find_tool(tools, "invader-edit")?;
    let scenario_tag = format!("{}.scenario",inspection.scenario_path);
    let paths = runner.run(&edit, &["-t".into(),tags.to_string_lossy().into_owned(),"-G".into(),
        "structure_bsps[*].structure_bsp".into(),scenario_tag],workspace,"stock-lighting-source",63)?;
    if paths.lines().count() != bsps.len() || !paths.lines().zip(&bsps).all(|(actual,expected)|
        native_reference_matches(actual, &format!("{expected}.scenario_structure_bsp"))) {
        return invalid("Editable BSP slots differ from the indexed stock map");
    }
    crate::native_lighting::apply(project,tags,&inspection.scenario_path,&edit,runner,workspace)?;
    with_native_bake_scenario(&inspection.scenario_path,&edit,runner,workspace,tags,bsps.iter().map(String::as_str),|scenario| {
        for bsp in &bsps {
            let stem = bsp.rsplit(['\\','/']).next().ok_or_else(|| SparkError::Invalid("Missing native BSP name".into()))?;
            bake_structure_lightmaps(project,&tool,runner,workspace,scenario,stem,false)?;
        }
        Ok(())
    })
}

pub fn prepare_native(
    project: &Project,
    inspection: &MapInspection,
    tools: &Toolchain,
    runner: &Runner,
    workspace: &Path,
    tags: &Path,
    cache_version: u32,
) -> Result<()> {
    prepare_native_with_limits(project, inspection, tools, runner, workspace, tags, cache_version,
        crate::megaworld_build::GameplayLimits::native(cache_version), None)
}

pub(crate) fn prepare_native_with_limits(
    project: &Project, inspection: &MapInspection, tools: &Toolchain, runner: &Runner,
    workspace: &Path, tags: &Path, cache_version: u32, limits: crate::megaworld_build::GameplayLimits,
    prepared_donor: Option<&Path>,
) -> Result<()> {
    let Some(assembly) = &project.bsp_assembly else { return Ok(()); };
    assembly.validate()?;
    if assembly.separate_native_bsps {
        return invalid("Use the BSP Assembly connected-region build for separate native BSPs");
    }
    let tool = crate::conversion::native_tool(tools).ok_or_else(|| {
        SparkError::Invalid("BSP assemblies require the MCC H1A editing kit".into())
    })?;
    runner.emit(
        "bsp-assembly",
        "Rebuilding the destination, imported BSP and tunnel into one connected world",
        36,
        "info",
    );
    let donor = maps::inspect_map(
        &assembly.donor_source.preserved_path,
        assembly.donor_source.resource_directory.as_deref(),
    )?;
    let base_source = project.source.as_ref().ok_or_else(|| SparkError::Invalid("Missing assembled base source".into()))?;
    let import_gameplay = [inspection, &donor].into_iter().all(|map| {
        matches!(map.header.version, 609 | 13) && !map.header.extended && map.header.scenario_type == 1
    });
    if import_gameplay {
        let budget = maps::scenario_gameplay_merge_budget(
            &base_source.preserved_path, inspection, &assembly.donor_source.preserved_path, &donor,
        )?;
        let counts = [
            ("native item placements", budget.netgame_equipment, limits.pickups),
            ("native player starts", budget.player_starts, limits.starts),
            ("native vehicle placements", budget.vehicles, crate::bsp_vehicles::limit(cache_version)),
        ];
        for (kind, count, limit) in counts {
            let total = count.existing + count.donor;
            if total > limit {
                return invalid(format!("The merged world needs {total} {kind}. Cache version {cache_version} supports {limit}. Choose a compatible target before building."));
            }
        }
    }
    let restored_starts = import_gameplay.then(|| crate::bsp_player_starts::PreparedStarts::from_sources(
        project, inspection, assembly, &donor, limits.starts,
    )).transpose()?;
    let restored_teleporters = crate::bsp_netgame_flags::PreparedFlags::from_merged_teleporters(
        &base_source.preserved_path, inspection, 0, &[crate::bsp_netgame_flags::MergedTeleporterDonor {
            path: &assembly.donor_source.preserved_path, map: &donor,
            translation: assembly.translation, yaw: assembly.yaw_degrees,
        }], cache_version,
    )?;
    if restored_teleporters.total_count() > limits.flags {
        return invalid(format!("Combined teleporter markers exceed the {} slots for the selected target", limits.flags));
    }
    let geometry = bsp_assembly::generate_project(project, inspection, runner.cancel)?;
    let source_preflight = geometry.source_preflight()?;
    source_preflight.require_buildable()?;
    if let Some(starts) = &restored_starts {
        if let Some(issue) = starts.generated_terrain_issues(&geometry)?.first() {
            let region = if issue.imported { "Imported" } else { "Destination" };
            let [x, y, z] = issue.position;
            return invalid(format!(
                "{region} player start {} at ({x:.3}, {y:.3}, {z:.3}) is covered by the new landing at Z {:.3}. Adjust the landing or review the spawn position in Level Editor before building.",
                issue.index, issue.floor_height,
            ));
        }
    }
    let terrain_scenery = bsp_assembly::preview_terrain_scenery_issues(project, inspection, &donor, &geometry)?;
    if !terrain_scenery.is_empty() {
        let names = terrain_scenery.iter().take(8).map(|issue| issue.name.as_str()).collect::<Vec<_>>().join(", ");
        runner.emit("bsp-scenery-support", format!(
            "The terrain join lowers or removes the ground under {} scenery placements. Review them in Construction. Affected scenery includes {names}.", terrain_scenery.len(),
        ), 35, "warning");
    }
    let scenery = crate::bsp_scenery::plan(assembly, &donor)?;
    let base_bsp = bsp_tag(&base_source.preserved_path, inspection, 0)?;
    let donor_bsp = bsp_tag(&assembly.donor_source.preserved_path, &donor, assembly.donor_bsp_index)?;
    let base_hashes = namespace_materials(
        tags,
        &base_bsp,
        0,
        &geometry,
        &[],
        tools,
        runner,
        workspace,
        tags,
        None,
        &[],
        false,
    )?;
    let donor_hashes = namespace_materials(
        prepared_donor.unwrap_or(&assembly.donor_tags_directory),
        &donor_bsp,
        1,
        &geometry,
        &scenery,
        tools,
        runner,
        workspace,
        tags,
        Some((&assembly.donor_source,&donor)),
        &[],
        false,
    )?;
    let parent = format!("levels\\spark\\assembly_{}", &project.id[..8]);
    let name = "connected";
    let (bsp, source, compiled) = compile_structure(&tool, runner, workspace, tags, &parent, name, &geometry)?;
    let edit = find_tool(tools, "invader-edit")?;
    let scenario = format!("{}.scenario", inspection.scenario_path);
    runner.run(
        &edit,
        &[
            "-t".into(),
            tags.to_string_lossy().into_owned(),
            "-E".into(),
            "structure_bsps[*]".into(),
            "-I".into(),
            "structure_bsps".into(),
            "1".into(),
            "end".into(),
            "-S".into(),
            "structure_bsps[0].structure_bsp".into(),
            format!("{bsp}.scenario_structure_bsp"),
            scenario.clone(),
        ],
        workspace,
        "bsp-bind",
        50,
    )?;
    let bound = runner.run(
        &edit,
        &[
            "-t".into(),
            tags.to_string_lossy().into_owned(),
            "-C".into(),
            "structure_bsps".into(),
            "-G".into(),
            "structure_bsps[0].structure_bsp".into(),
            scenario,
        ],
        workspace,
        "bsp-bind-check",
        51,
    )?;
    if !bound.lines().any(|s| s.trim() == "1")
        || !bound
            .to_ascii_lowercase()
            .contains(&bsp.to_ascii_lowercase())
    {
        return invalid("Scenario did not bind exactly one rebuilt BSP");
    }
    append_scenery(&scenery, &format!("{}.scenario", inspection.scenario_path),
            inspection.objects.iter().filter(|row| row.kind == "Scenery").count(),
            Some(&format!("gsbsp_{}_1", &runner.id[..8])), &edit, runner, workspace, tags)?;
    crate::native_lighting::apply(project,tags,&inspection.scenario_path,&edit,runner,workspace)?;
    apply_outdoor_stock_skies(project, &bsp, &inspection.scenario_path, &edit, tools, runner, workspace, tags, limits.skies)?;
    // Use Halo Tool's alternate chart mode only for generated terrain
    // aliases flagged by the existing source check. Restore the original
    // native tag bytes before cache compilation, even when the bake fails.
    let mut aliases = Vec::new();
    for index in source_preflight.narrow_terrain_materials {
        let material = &geometry.materials[index];
        let tag = format!("gsbsp_{}_{}\\materials\\{}.shader_environment", &runner.id[..8], material.source, material.name);
        let path = tags.join(safe_relative(&tag)?);
        reject_links(&path)?;
        let original = fs::read(&path)?;
        let value = runner.run(&edit, &["-t".into(), tags.to_string_lossy().into_owned(),
            "-G".into(), "shader_flags.simple_parameterization".into(), tag.clone()], workspace, "bsp-terrain-lightmap-chart", 65)?;
        match value.trim() {
            "0" => {}
            "1" => aliases.push((tag, path, original)),
            _ => return invalid("Native terrain shader did not report its lightmap chart mode"),
        }
    }
    let baked = (|| {
        for (tag, _, _) in &aliases {
            runner.run(&edit, &["-t".into(), tags.to_string_lossy().into_owned(),
                "-S".into(), "shader_flags.simple_parameterization".into(), "0".into(), tag.clone()], workspace, "bsp-terrain-lightmap-chart", 65)?;
            let value = runner.run(&edit, &["-t".into(), tags.to_string_lossy().into_owned(),
                "-G".into(), "shader_flags.simple_parameterization".into(), tag.clone()], workspace, "bsp-terrain-lightmap-chart", 65)?;
            if value.trim() != "0" {
                return invalid("Native terrain shader did not enter the bake chart mode");
            }
        }
        with_native_bake_scenario(&inspection.scenario_path, &edit, runner, workspace, tags, [bsp.as_str()], |scenario| {
            bake_structure_lightmaps(project, &tool, runner, workspace, scenario, name, false)
        })
    })();
    for (_, path, original) in aliases {
        project::atomic_write(&path, &original, false)?;
        if fs::read(&path)? != original {
            return invalid("Could not restore the staged terrain shader after baking");
        }
    }
    baked?;
    if let Some(starts) = &restored_starts {
        starts.append(&inspection.scenario_path, tools, runner, workspace)?;
    }
    restored_teleporters.append(&inspection.scenario_path, tools, runner, workspace)?;
    let restored_pickups = import_gameplay.then(|| crate::bsp_pickups::stage(
        project, inspection, assembly, &donor, tools, runner, workspace, tags, cache_version, limits.pickups,
    )).transpose()?;
    let restored_flags = restore_collision_flags(&geometry, &edit, runner, workspace, tags, &bsp)?;
    project::atomic_write(
        &workspace.join("bsp-assembly.json"),
        &serde_json::to_vec_pretty(
            &serde_json::json!({"schemaVersion":1,"projectFingerprint":project.fingerprint()?,"baseSourceSha256":inspection.sha256,"donorSourceSha256":donor.sha256,"baseBsp":base_bsp,"donorBsp":donor_bsp,"compiledBsp":bsp,"jmsSha256":maps::hash_file(&source)?,"bspSha256":maps::hash_file(&compiled)?,"restoredCollisionSurfaces":restored_flags,"report":geometry.report,"materials":geometry.materials,"exactSkyPortals":geometry.exact_sky_portals,"donorScenery":scenery,"mergedNetgameFlags":(restored_teleporters.added()>0).then_some(restored_teleporters),"mergedNetgamePickups":restored_pickups,"mergedPlayerStarts":restored_starts,"modelReferenceChanges":donor_hashes.model_reference_changes,"inputTagHashes":{"base":base_hashes.hashes,"donor":donor_hashes.hashes},"gameLoad":"pending","manualWalkthrough":"pending"}),
        )?,
        false,
    )?;
    Ok(())
}

#[cfg(test)] mod source_precedence_tests {
 use super::*;
 #[test]
 #[ignore="Requires owned Timberland and Sidewinder CE caches, Invader and supervised scratch"]
 fn recovers_selected_ce_region_before_detail_check(){
    let generated=PathBuf::from(std::env::var_os("SPARK_GENERATED_ROOT").unwrap());
    let maps=PathBuf::from(std::env::var_os("SPARK_CE_MAPS").unwrap());
    let tools=Toolchain{invader_directory:Some(PathBuf::from(std::env::var_os("SPARK_NATIVE_WIRING_INVADER").unwrap())),..Default::default()};
    let temp=tempfile::tempdir_in(generated).unwrap();
    let root=temp.path();
    let library=crate::library::Library::open(&root.join("library")).unwrap();
    let (base,first)=library.import_map(&maps.join("timberland.map"),Some(&maps)).unwrap();
    let (donor,second)=library.import_map(&maps.join("sidewinder.map"),Some(&maps)).unwrap();
    let mut plan=bsp_assembly::plan(&base,&first,&donor,&second,0,PathBuf::new()).unwrap();
    let cancel=std::sync::atomic::AtomicBool::new(false);
    let runner=Runner{id:"donor-test",project:&base.id,cancel:&cancel,event:&|_|{}};
    let tags=connected_donor_tags(&plan,&second,&tools,&runner,root).unwrap();
    let bsp=bsp_tag(&plan.donor_source.preserved_path,&second,0).unwrap();
    let file=tags.join(safe_relative(&format!("{bsp}.scenario_structure_bsp")).unwrap());
    assert!(file.is_file());
    assert!(crate::tag_exchange::inventory(&tags).unwrap().0.len()>1);
    let edit=find_tool(&tools,"invader-edit").unwrap();
    crate::bsp_detail::snapshot(&file,&edit,|args|{
        let mut a=vec!["-t".into(),tags.to_string_lossy().into_owned()];
        a.extend_from_slice(args);a.push(format!("{bsp}.scenario_structure_bsp"));
        runner.run(&edit,&a,root,"detail-preflight",8)
    }).unwrap();
    plan.donor_tags_directory=root.join("explicit");
    fs::create_dir(&plan.donor_tags_directory).unwrap();
    assert_eq!(connected_donor_tags(&plan,&second,&tools,&runner,root).unwrap(),plan.donor_tags_directory);
    crate::tag_exchange::verify_source_snapshot(&plan.donor_source,Some(&maps)).unwrap();
 }
 #[test] fn recovery_uses_authored_tags_first_and_reports_the_exact_missing_dependency(){
  let root=tempfile::tempdir().unwrap();let source=root.path().join("authored");let recovered=root.path().join("recovered");fs::create_dir(&source).unwrap();fs::create_dir(&recovered).unwrap();
  fs::write(source.join("boulder.scenery"),b"authored edit").unwrap();fs::write(recovered.join("boulder.scenery"),b"original").unwrap();
  assert_eq!(fs::read(dependency_input(&source,&recovered,"boulder.scenery").unwrap()).unwrap(),b"authored edit");
  fs::write(recovered.join("model.gbxmodel"),b"native model").unwrap();assert_eq!(dependency_input(&source,&recovered,"model.gbxmodel").unwrap(),recovered.join("model.gbxmodel"));
  let error=dependency_input(&source,&recovered,"missing.bitmap").unwrap_err().to_string();assert!(error.contains("missing.bitmap")&&error.contains("no original was changed"));
  assert!(dependency_input(&source,&recovered,"../escape.bitmap").is_err());
 }
}

/// A bounded edit of an existing source placement, never a new native object.
#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BaseTransform {
    object_id: String,
    block: String,
    source_count: usize,
    index: usize,
    before_position: [f32; 3],
    position: [f32; 3],
    before_rotation: [f32; 3],
    rotation: [f32; 3],
    yaw_only: bool,
    tag: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    vehicle_rules: Option<VehicleRules>,
    #[serde(skip_serializing_if = "Option::is_none")]
    spawn_rules: Option<SpawnRules>,
}
#[derive(Clone, Copy, Debug, serde::Serialize)]
struct VehicleRules {
    before: u16,
    after: u16,
}
#[derive(Clone, Copy, Debug, serde::Serialize)]
struct SpawnWords {
    #[serde(skip_serializing_if = "Option::is_none")]
    team: Option<u16>,
    flags: u16,
    seconds: i16,
    modes: [u16; 4],
}
impl SpawnWords {
    fn fields(self) -> Vec<(&'static str, String)> {
        let mut fields = match self.team {
            Some(team) => vec![("team_index", (team as i16).to_string())],
            None => vec![
                ("flags.levitate", (self.flags & 1).to_string()),
                ("spawn_time", self.seconds.to_string()),
            ],
        };
        for (name, code) in ["type_0", "type_1", "type_2", "type_3"].into_iter().zip(self.modes) {
            if let Some(mode) = maps::NATIVE_SPAWN_TYPES.get(code as usize).copied().flatten() {
                fields.push((name, mode.into()));
            }
        }
        fields
    }
    fn matches_start(self, row: &maps::NativeRegionStart) -> bool {
        self.team == Some(row.team_index as u16) && self.modes == row.spawn_types
    }
    fn matches(self, row: &maps::NativeNetgamePickup) -> bool {
        self.flags == row.flags as u16 && self.seconds == row.spawn_time && self.modes == row.spawn_types
    }
}
#[derive(Clone, Copy, Debug, serde::Serialize)]
struct SpawnRules {
    before: SpawnWords,
    after: SpawnWords,
}
impl SpawnRules {
    fn read(project: &Project, base: &MapInspection) -> Result<BTreeMap<String, Self>> {
        let mut rules = BTreeMap::new();
        let mut edits = project.tag_edits.iter().filter(|e|
            e.field_key.starts_with("pickup-") || e.field_key.starts_with("start-")).peekable();
        if edits.peek().is_none() { return Ok(rules); }
        // Shared validation binds the scenario, collection, offsets and editable bits.
        crate::project::validate_edits(project, base)?;
        let tag = base.tags.iter().find(|tag| tag.class == "scnr" && !tag.external
            && tag.path == base.scenario_path && base.header.version == 609)
            .ok_or_else(|| SparkError::Invalid("Choose a Custom Edition multiplayer scenario for spawn rules".into()))?;
        let fields: BTreeMap<_, _> = tag.fields.iter().map(|field| (field.key.as_str(), field)).collect();
        let mut changed = BTreeMap::new();
        let mut indices = BTreeSet::new();
        for edit in edits {
            let mut parts = edit.field_key.splitn(3, '-');
            let (Some(kind), Some(index), Some(_)) = (parts.next(), parts.next(), parts.next()) else {
                return invalid("Invalid spawn placement key");
            };
            indices.insert((kind, index));
            changed.insert(edit.field_key.as_str(), &edit.value);
        }
        for (kind, index) in indices {
            let (id, cells) = if kind == "start" {
                (format!("spawn-{index}"), maps::START_CELLS.as_slice())
            } else {
                (format!("netgame-equipment-{index}"), maps::PICKUP_CELLS.as_slice())
            };
            let mut before = SpawnWords { team: None, flags: 0, seconds: 0, modes: [0; 4] };
            let mut after = before;
            for &(suffix, _) in cells {
                let key = format!("{kind}-{index}-{suffix}");
                let field = fields.get(key.as_str())
                    .ok_or_else(|| SparkError::Invalid(format!("Missing original spawn field {key}")))?;
                let value = changed.get(key.as_str()).copied().unwrap_or(&field.value);
                for (words, raw) in [(&mut before, &field.value), (&mut after, value)] {
                    let number = raw.as_i64().ok_or_else(|| SparkError::Invalid("Invalid spawn value".into()))?;
                    let invalid_value = |_| SparkError::Invalid(format!("Invalid spawn setting {key}"));
                    match suffix {
                        "flags" => words.flags = u16::try_from(number).map_err(invalid_value)?,
                        "seconds" => words.seconds = i16::try_from(number).map_err(invalid_value)?,
                        "team" => words.team = Some(u16::try_from(number).map_err(invalid_value)?),
                        _ => {
                            let slot = suffix.strip_prefix("mode-").and_then(|s| s.parse::<usize>().ok())
                                .and_then(|i| words.modes.get_mut(i))
                                .ok_or_else(|| SparkError::Invalid(format!("Unknown spawn field {key}")))?;
                            *slot = u16::try_from(number).map_err(invalid_value)?;
                        }
                    }
                }
            }
            if (before.flags ^ after.flags) & !1 != 0
                || before.modes.iter().zip(after.modes).any(|(&a,b)| a != b &&
                    [a,b].iter().any(|code| maps::NATIVE_SPAWN_TYPES.get(*code as usize).copied().flatten().is_none())) {
                return invalid("Rebuilding cannot replace unknown spawn flags or mode codes. Save a direct map copy instead.");
            }
            rules.insert(id, Self { before, after });
        }
        Ok(rules)
    }
}
/// Partition the existing scenario from reviewed, namespaced scenery additions.
/// These rows still need receipt/hash staging and independent compiled readback.
pub(crate) fn connected_additions<'a>(project: &'a Project, base: &MapInspection) -> Result<Vec<&'a maps::SceneObject>> {
    project.validate()?;
    let originals: BTreeSet<_> = base.objects.iter().map(|row| row.id.as_str()).collect();
    if originals.len() != base.objects.len() || project.scene.iter().filter(|row| originals.contains(row.id.as_str())).count() != originals.len() {
        return invalid("Connected-world original placements were removed or have invalid identities; no source object will be silently omitted");
    }
    let mut additions = vec![];
    for object in project.scene.iter().filter(|row| !originals.contains(row.id.as_str())) {
        let binding = object.source_model.as_ref().and_then(|source| crate::native_asset_imports::find(project, source));
        if uuid::Uuid::parse_str(&object.id).is_err() || object.kind != "Source model" || object.tag_id.is_some()
            || !crate::native_asset_imports::allowed_addition(project, object, base)
            || binding.is_none_or(|binding| binding.tag_class != "scen" && !(base.header.version == 13
                && base.header.scenario_type == 1 && matches!(binding.tag_class.as_str(), "weap" | "eqip")))
            || object.position.iter().any(|value| !value.is_finite() || value.abs() > 2048.) {
            return invalid("Connected worlds require visible, unit-scale native scenery or supported MCC13 weapon and equipment pickups");
        }
        additions.push(object);
    }
    Ok(additions)
}
/// Resolve native fields from the trusted inspection, not renderer offsets.
/// Structural removals and editor-only metadata cannot be ignored.
pub(crate) fn base_transforms(project: &Project, base: &MapInspection) -> Result<Vec<BaseTransform>> {
    connected_additions(project, base)?;
    original_transforms(project, base, BTreeMap::new(), BTreeMap::new())
}

/// Standard CE builds also allow bound vehicles, weapons and devices. Keep
/// this admission separate from connected-world region and palette limits.
pub(crate) fn ce_transforms(project: &Project, base: &MapInspection) -> Result<Vec<BaseTransform>> {
    project.validate()?;
    if !project.scene.iter()
        .filter(|object| !crate::native_asset_imports::allowed_addition(project, object, base)
            && !crate::model_build::ce_object(object))
        .map(|row| &row.id).eq(base.objects.iter().map(|row| &row.id)) {
        return invalid("Restore removed or replaced original objects. Add new objects through the Asset Library.");
    }
    let mut modes = BTreeMap::new();
    for edit in &project.tag_edits {
        let Some(index) = edit.field_key.strip_prefix(maps::VEHICLE_SPAWN_FLAGS_KEY_PREFIX) else { continue };
        let field = base.tags.iter().find(|tag| tag.id == edit.tag_id && tag.class == "scnr"
            && !tag.external && base.header.scenario_type == 1)
            .and_then(|tag| tag.fields.iter().find(|field| field.key == edit.field_key && field.kind == "u16"))
            .ok_or_else(|| SparkError::Invalid("This map has no matching multiplayer vehicle placement".into()))?;
        let word = |v: &serde_json::Value| v.as_u64().and_then(|n| u16::try_from(n).ok())
            .ok_or_else(|| SparkError::Invalid("Invalid vehicle mode selection".into()));
        let rules = VehicleRules { before: word(&field.value)?, after: word(&edit.value)? };
        if (rules.before ^ rules.after) & !maps::VEHICLE_SPAWN_FLAGS_MASK != 0
            || modes.insert(format!("Vehicle-{index}"), rules).is_some() {
            return invalid("Only one set of standard game modes may change per vehicle");
        }
    }
    original_transforms(project, base, modes, SpawnRules::read(project, base)?)
}

fn original_transforms(project: &Project, base: &MapInspection, mut modes: BTreeMap<String, VehicleRules>,
    mut spawns: BTreeMap<String, SpawnRules>) -> Result<Vec<BaseTransform>> {
    let originals: BTreeMap<_,_> = base.objects.iter().map(|row|(row.id.as_str(),row)).collect();
    let mut counts = BTreeMap::new();for row in &base.objects { *counts.entry(row.kind.as_str()).or_insert(0usize) += 1; }
    let mut result = vec![];
    for object in &project.scene {
        let Some(old) = originals.get(object.id.as_str()).copied() else { continue; };
        let mut expected = old.clone(); expected.position = object.position; expected.rotation = object.rotation;
        if *object != expected {
            return invalid(format!("{} has unsupported changes. Restore the original placement before changing its position or rotation.", object.id));
        }
        let vehicle_rules = modes.remove(&old.id);
        if vehicle_rules.is_some() && old.kind != "Vehicle" { return invalid("The selected vehicle has changed"); }
        let spawn_rules = spawns.remove(&old.id);
        if object == old && vehicle_rules.is_none() && spawn_rules.is_none() { continue; }
        let (block, prefix, yaw_only) = match old.kind.as_str() {
            "Player spawn" => ("player_starting_locations", "spawn", true),
            "Netgame item" => ("netgame_equipment", "netgame-equipment", true),
            "Scenery" => ("scenery", "Scenery", false),
            "Biped" => ("bipeds", "Biped", false),
            "Vehicle" => ("vehicles", "Vehicle", false),
            "Equipment" => ("equipment", "Equipment", false),
            "Weapon" => ("weapons", "Weapon", false),
            "Machine" => ("machines", "Machine", false),
            "Control" => ("controls", "Control", false),
            "Sound scenery" => ("sound_scenery", "Sound scenery", false),
            _ => return invalid(format!("{} cannot be moved in this native build", old.kind)),
        };
        let index = old.id.strip_prefix(&format!("{prefix}-")).and_then(|v| v.parse::<usize>().ok())
            .filter(|i| old.id == format!("{prefix}-{i}"))
            .ok_or_else(|| SparkError::Invalid("Original native placement index is invalid".into()))?;
        if old.source_offset.is_none() || old.rotation_offset.is_none()
            || object.position.iter().any(|v| !v.is_finite() || v.abs() > 2048.)
            || object.rotation.iter().any(|v| !v.is_finite())
            || (yaw_only && (object.rotation[1] != 0. || object.rotation[2] != 0.)) {
            return invalid(format!("{} exceeds the supported native position/rotation bounds", object.id));
        }
        let tag = old.tag_id.map(|id| {
            let tag = base.tags.iter().find(|t| t.id == id)
                .ok_or_else(|| SparkError::Invalid("Source placement tag is missing".into()))?;
            let extension = match (old.kind.as_str(), tag.class.as_str()) {
                ("Scenery", "scen") => "scenery", ("Biped", "bipd") => "biped",
                ("Vehicle", "vehi") => "vehicle", ("Equipment", "eqip") => "equipment",
                ("Weapon", "weap") => "weapon", ("Machine", "mach") => "device_machine",
                ("Control", "ctrl") => "device_control",
                ("Sound scenery", "ssce") => "sound_scenery",
                ("Netgame item", "itmc") if !tag.external => "item_collection",
                _ => return invalid("Source placement class does not match its native scenario reference"),
            };
            let path = format!("{}.{}", tag.path, extension); safe_relative(&path)?; Ok(path)
        }).transpose()?;
        if tag.is_none() && block != "player_starting_locations" { return invalid("Native placement has no verified source tag"); }
        result.push(BaseTransform { object_id: old.id.clone(), block: block.into(), source_count: counts[old.kind.as_str()], index,
            before_position: old.position, position: object.position, before_rotation: old.rotation,
            rotation: object.rotation, yaw_only, tag, vehicle_rules, spawn_rules });
    }
    if !spawns.is_empty() { return invalid("The selected start or pickup is missing from this map"); }
    if !modes.is_empty() { return invalid("The selected vehicle is missing from this map"); }
    Ok(result)
}
fn transform_numbers(text: &str, expected: &[f32], degrees: bool) -> Result<()> {
    let values = text.trim().split(',').map(|s| s.trim().parse::<f32>())
        .collect::<std::result::Result<Vec<_>, _>>().map_err(|_| SparkError::Invalid("Native placement readback is not numeric".into()))?;
    if values.len() != expected.len() || values.iter().zip(expected).any(|(a,b)| {
        let a = if degrees { a.to_radians() } else { *a };
        !a.is_finite() || if degrees { (a-b).sin().atan2((a-b).cos()).abs() > 0.0001 } else { (a-b).abs() > 0.0002 }
    }) { return invalid("Native placement differs from its reviewed source transform"); }
    Ok(())
}
/// Mutate only this build's private scenario. A divergent external tag is a
/// conflict, not permission to overwrite the author's source edits.
pub(crate) fn apply_base_transforms(project: &Project, base: &MapInspection, edit: &Path, runner: &Runner,
    workspace: &Path, tags: &Path) -> Result<serde_json::Value> {
    let rows = base_transforms(project, base)?;
    stage_original_transforms(&rows, base, edit, runner, workspace, tags)
}

pub(crate) fn stage_original_transforms(rows: &[BaseTransform], base: &MapInspection, edit: &Path,
    runner: &Runner, workspace: &Path, tags: &Path) -> Result<serde_json::Value> {
    let scenario = format!("{}.scenario", base.scenario_path);
    let file = tags.join(safe_relative(&scenario)?); crate::reject_links(&file)?;
    let before = maps::hash_file(&file)?;
    // Invader prints one line per scalar, vector or dependency, in request
    // order. Never shift a later value into a missing field or ignore extras.
    let query = |flag: &str, fields: &[String]| -> Result<Vec<String>> {
        if fields.is_empty() { return Ok(Vec::new()); }
        let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
        for field in fields {
            args.extend([flag.to_owned(), field.clone()]);
        }
        args.push(scenario.clone());
        let output = runner.run(edit, &args, workspace, "bsp-gameplay-source", 30)?;
        let values: Vec<_> = output.lines().map(|line| line.trim().to_owned()).collect();
        if values.len() != fields.len() || values.iter().any(String::is_empty) {
            return invalid("Invader returned an incomplete or ambiguous placement readback");
        }
        Ok(values)
    };
    let counts: BTreeMap<_, _> = rows.iter().map(|row| (row.block.clone(), row.source_count)).collect();
    let blocks: Vec<_> = counts.keys().cloned().collect();
    for (block, value) in blocks.iter().zip(query("-C", &blocks)?) {
        let count = value.parse::<usize>()
            .map_err(|_| SparkError::Invalid("Native placement count is invalid".into()))?;
        if count != counts[block] {
            return invalid(format!("{block} native array differs from its original cache; reconcile external edits before rebuilding"));
        }
    }
    let read_transforms = |original: bool| -> Result<()> {
        for batch in rows.chunks(24) {
            let mut fields = Vec::new();
            for row in batch {
                let prefix = format!("{}[{}]", row.block, row.index);
                fields.push(format!("{prefix}.position"));
                fields.push(format!("{prefix}.{}", if row.yaw_only { "facing" } else { "rotation" }));
                if original && row.tag.is_some() {
                    fields.push(format!("{prefix}.{}", if row.block == "netgame_equipment" { "item_collection" } else { "type" }));
                }
            }
            let values = query("-G", &fields)?;
            let mut cursor = 0;
            let mut palette_fields = Vec::new();
            let mut palette_rows = Vec::new();
            let check = |row: &BaseTransform, actual: &str| -> Result<()> {
                if !row.tag.as_ref().is_some_and(|expected| native_reference_matches(actual, expected)) {
                    return invalid(format!("{} native tag reference differs from the source; reconcile it before rebuilding", row.object_id));
                }
                Ok(())
            };
            for row in batch {
                let (position, rotation) = if original { (&row.before_position, &row.before_rotation) }
                    else { (&row.position, &row.rotation) };
                transform_numbers(&values[cursor], position, false)
                    .and_then(|_| transform_numbers(&values[cursor+1], if row.yaw_only { &rotation[..1] } else { &rotation[..] }, true))
                    .map_err(|e| SparkError::Invalid(format!("{} {}: {e}", row.object_id, if original { "source conflict" } else { "readback mismatch" })))?;
                cursor += 2;
                if !original || row.tag.is_none() { continue; }
                let reference = &values[cursor];
                cursor += 1;
                if row.block == "netgame_equipment" {
                    check(row, reference)?;
                } else {
                    let slot = reference.parse::<usize>()
                        .map_err(|_| SparkError::Invalid("Native placement palette index is invalid".into()))?;
                    let palette = format!("{}_palette", row.block.trim_end_matches('s'));
                    palette_fields.push(format!("{palette}[{slot}].name"));
                    palette_rows.push(row);
                }
            }
            for (row, actual) in palette_rows.into_iter().zip(query("-G", &palette_fields)?) {
                check(row, &actual)?;
            }
        }
        Ok(())
    };
    let read_rules = |original: bool| -> Result<()> {
        for batch in rows.chunks(24) {
            let mut fields = Vec::new();
            let mut expected = Vec::new();
            for row in batch {
                if let Some(rules) = row.spawn_rules {
                    let words = if original { rules.before } else { rules.after };
                    for (key, value) in words.fields() {
                        fields.push(format!("{}[{}].{key}", row.block, row.index));
                        expected.push(value);
                    }
                }
                let Some(rules) = row.vehicle_rules else { continue };
                let flags = if original { rules.before } else { rules.after };
                for (mask, key) in crate::bsp_vehicles::mode_bits() {
                    fields.push(format!("vehicles[{}].{key}", row.index));
                    expected.push(u8::from(flags & mask != 0).to_string());
                }
            }
            let actual = query("-G", &fields)?;
            for ((field, value), target) in fields.iter().zip(actual).zip(expected) {
                if value != target {
                    return invalid(format!("Placement rules differ at {field}. Check the selected scenario and map."));
                }
            }
        }
        Ok(())
    };
    read_transforms(true)?;
    read_rules(true)?;
    for batch in rows.chunks(24) {
        let mut args = vec!["-t".into(),tags.to_string_lossy().into_owned()];
        for row in batch {
            let prefix = format!("{}[{}]",row.block,row.index);
            if let Some(rules) = row.spawn_rules {
                for ((key, old), (_, value)) in rules.before.fields().into_iter().zip(rules.after.fields()) {
                    if old != value {
                        args.extend(["-S".into(), format!("{prefix}.{key}"), value]);
                    }
                }
            }
            if let Some(rules) = row.vehicle_rules {
                for (mask, key) in crate::bsp_vehicles::mode_bits() {
                    if (rules.before ^ rules.after) & mask != 0 {
                        args.extend(["-S".into(), format!("{prefix}.{key}"), u8::from(rules.after & mask != 0).to_string()]);
                    }
                }
            }
            if row.position != row.before_position { args.extend(["-S".into(),format!("{prefix}.position"),row.position.map(|v|v.to_string()).join(",")]); }
            if row.rotation != row.before_rotation { args.extend(["-S".into(),format!("{prefix}.{}",if row.yaw_only {"facing"} else {"rotation"}),if row.yaw_only {row.rotation[0].to_string()} else {row.rotation.map(|v|v.to_string()).join(",")}]); }
        }
        if args.len() == 2 { continue; }
        args.push(scenario.clone()); runner.run(edit,&args,workspace,"bsp-gameplay-author",31)?;
    }
    read_transforms(false)?;
    read_rules(false)?;
    Ok(serde_json::json!({"schemaVersion":1,"sourceSha256":base.sha256,"scenario":scenario,"beforeSha256":before,
        "afterSha256":maps::hash_file(&file)?,"transforms":rows,"scope":"Staged placement fields checked. Compiled map and gameplay checks are separate."}))
}
/// Use the reviewed pickup poses as the expected output of the partitioned build.
pub(crate) fn apply_expected_pickup_poses(
    project: &Project,
    base: &MapInspection,
    pickups: &mut [maps::NativeNetgamePickup],
) -> Result<Vec<usize>> {
    let mut moved = vec![];
    for row in base_transforms(project, base)?.into_iter().filter(|row| row.block == "netgame_equipment") {
        let pickup = pickups.get_mut(row.index)
            .ok_or_else(|| SparkError::Invalid(format!("{} is missing from native pickup readback", row.object_id)))?;
        if pickup.position != row.before_position || pickup.facing != row.before_rotation[0] {
            return invalid(format!("{} differs from the reviewed native pickup", row.object_id));
        }
        if row.position != row.before_position {
            moved.push(row.index);
        }
        pickup.position = row.position;
        pickup.facing = row.rotation[0];
    }
    Ok(moved)
}

/// Check every original placement, including untouched rows, against the
/// compiled cache. Native datum IDs may change; class/path identities may not.
pub(crate) fn verify_compiled_base(project: &Project, base: &MapInspection, compiled: &MapInspection) -> Result<()> {
    base_transforms(project,base)?;
    verify_original_poses(project, base, compiled, base.objects.iter().map(|row| row.id.as_str()).collect())
}

// A matched CE tagset can contain unrelated edits. Check only the rows Spark
// changed, including team, mode filters and spawn rules absent from SceneObject.
pub(crate) fn verify_ce_transforms(project: &Project, base: &MapInspection, source: &Path,
    compiled: &MapInspection, output: &Path, rows: &[BaseTransform]) -> Result<()> {
    if rows.is_empty() { return Ok(()); }
    verify_original_poses(project, base, compiled, rows.iter().map(|row| row.object_id.as_str()).collect())?;
    if rows.iter().any(|row| row.vehicle_rules.is_some()) {
        let original = maps::scenario_vehicles(source, base)?;
        let built = maps::scenario_vehicles(output, compiled)?;
        for row in rows {
            let Some(rules) = row.vehicle_rules else { continue };
            if !original.get(row.index).zip(built.get(row.index)).is_some_and(|(a,b)| {
                a.spawn_flags == rules.before && b.spawn_flags == rules.after && a.team == b.team &&
                    a.tag == b.tag && a.name == b.name && a.not_placed == b.not_placed
            }) {
                return invalid(format!("{} changed team, identity or spawn rules. Check the matching CE scenario.", row.object_id));
            }
        }
    }
    if rows.iter().any(|row| row.block == "player_starting_locations") {
        let original = maps::scenario_region_starts(source, base)?;
        let built = maps::scenario_region_starts(output, compiled)?;
        for row in rows.iter().filter(|row| row.block == "player_starting_locations") {
            if !original.get(row.index).zip(built.get(row.index)).is_some_and(|(a,b)| {
                a.bsp_index == b.bsp_index && match row.spawn_rules {
                    Some(rules) => rules.before.matches_start(a) && rules.after.matches_start(b),
                    None => a.team_index == b.team_index && a.spawn_types == b.spawn_types,
                }
            }) {
                return invalid(format!("{} changed team, BSP or game modes. Select matching CE scenario tags.", row.object_id));
            }
        }
    }
    if rows.iter().any(|row| row.block == "netgame_equipment") {
        let original = maps::scenario_netgame_pickups(source, base)?;
        let built = maps::scenario_netgame_pickups(output, compiled)?;
        for row in rows.iter().filter(|row| row.block == "netgame_equipment") {
            if !original.get(row.index).zip(built.get(row.index)).is_some_and(|(a,b)| {
                a.collection == b.collection && a.team_index == b.team_index && match row.spawn_rules {
                    Some(rules) => (a.flags ^ b.flags) & !1 == 0 && rules.before.matches(a) && rules.after.matches(b),
                    None => a.flags == b.flags && a.spawn_types == b.spawn_types && a.spawn_time == b.spawn_time,
                }
            }) {
                return invalid(format!("{} changed pickup or spawn rules. Select matching CE scenario tags.", row.object_id));
            }
        }
    }
    Ok(())
}

fn verify_original_poses(project: &Project, base: &MapInspection, compiled: &MapInspection,
    originals: BTreeSet<&str>) -> Result<()> {
    let tag = |inspection: &MapInspection,id: Option<u32>| id.and_then(|id|inspection.tags.iter().find(|t|t.id==id))
        .map(|t|(t.class.clone(),t.path.replace('/',"\\").to_ascii_lowercase()));
    let objects: BTreeMap<_,_> = compiled.objects.iter().map(|row|(row.id.as_str(),row)).collect();
    for expected in project.scene.iter().filter(|row| originals.contains(row.id.as_str())) {
        let actual = objects.get(expected.id.as_str()).copied()
            .ok_or_else(||SparkError::Invalid(format!("Compiled base placement {} is missing",expected.id)))?;
        if actual.kind != expected.kind || tag(base,expected.tag_id) != tag(compiled,actual.tag_id)
            || actual.position.iter().zip(expected.position).any(|(a,b)|!a.is_finite() || (a-b).abs()>0.0002)
            || actual.rotation.iter().zip(expected.rotation).any(|(a,b)|!a.is_finite() || (a-b).sin().atan2((a-b).cos()).abs()>0.0001) {
            return invalid(format!("Compiled base placement {} differs from the authored source",expected.id));
        }
    }
    Ok(())
}

#[cfg(test)]
mod base_transform_tests {
    use super::*;
    fn source() -> (Project, MapInspection) {
        let object = maps::SceneObject {id:"spawn-0".into(),name:"Player spawn 1".into(),kind:"Player spawn".into(),tag_id:None,
            position:[1.,2.,3.],rotation:[0.,0.,0.],scale:[1.;3],visible:true,source_offset:Some(100),rotation_offset:Some(112),asset_id:None,source_model:None};
        let base = MapInspection { authored_object_names: Default::default(), trigger_volumes: vec![],header:maps::MapHeader {version:609,engine:"synthetic".into(),name:"fixture".into(),build:"fixture".into(),scenario_type:1,
            file_size:2048,declared_size:2048,tag_offset:0,tag_size:0,crc32:0,flags:0,demo_layout:false,compressed:false,extended:false,legacy_tag_size_repair:false},
            sha256:"0".repeat(64),tag_checksum:None,tags:vec![],objects:vec![object.clone()],decals:vec![],mesh:Default::default(),render_mesh:None,
            model_meshes:Default::default(),player_starting_profiles:None,encounters:vec![],scripts:vec![],resources:vec![],diagnostics:vec![],scenario_path:"levels/fixture/fixture".into()};
        let mut project=Project::new("Synthetic placement source");project.scene=vec![object];(project,base)
    }
    #[test]
    fn existing_spawn_moves_in_native_axes_without_granting_structural_changes() {
        let (mut project,base)=source();assert!(base_transforms(&project,&base).unwrap().is_empty());
        project.scene[0].position[0]=1.25;project.scene[0].rotation[0]=std::f32::consts::FRAC_PI_2;
        let plan=base_transforms(&project,&base).unwrap();assert_eq!(plan.len(),1);assert_eq!(plan[0].block,"player_starting_locations");
        assert_eq!(plan[0].index,0);assert_eq!(plan[0].position,[1.25,2.,3.]);assert_eq!(plan[0].before_position,[1.,2.,3.]);assert!(plan[0].yaw_only);
        let expected=project.scene.clone();
        for change in 0..7 {project.scene=expected.clone();match change {
            0=>project.scene[0].rotation[1]=0.2,1=>project.scene[0].scale=[2.;3],2=>project.scene[0].tag_id=Some(5),
            3=>project.scene[0].source_offset=Some(200),4=>project.scene[0].visible=false,5=>project.scene[0].name="Unintegrated rename".into(),_=>project.scene[0].position[0]=2049.,
        }assert!(base_transforms(&project,&base).is_err(),"unsafe change {change}");}
        project.scene=expected;project.scene.clear();assert!(base_transforms(&project,&base).is_err());
    }
    #[test]
    fn native_readback_handles_degree_output_and_rejects_stale_or_nonfinite_values() {
        assert!(transform_numbers("90",&[std::f32::consts::FRAC_PI_2],true).is_ok());
        assert!(transform_numbers("450",&[std::f32::consts::FRAC_PI_2],true).is_ok());
        for value in ["NaN","inf","0","90,90"] {assert!(transform_numbers(value,&[std::f32::consts::FRAC_PI_2],true).is_err());}
        assert!(transform_numbers("1,2,3",&[1.,2.,3.],false).is_ok());
        assert!(transform_numbers("1,2,3.1",&[1.,2.,3.],false).is_err());
    }
    #[test]
    fn compiled_readback_requires_authored_transform_and_all_untouched_placements() {
        let (mut project,base)=source();project.scene[0].position[0]=1.25;
        assert!(verify_compiled_base(&project,&base,&base).is_err());
        let mut compiled=base.clone();compiled.objects=project.scene.clone();assert!(verify_compiled_base(&project,&base,&compiled).is_ok());
        compiled.objects[0].position[0]=f32::NAN;assert!(verify_compiled_base(&project,&base,&compiled).is_err());
        compiled.objects.clear();assert!(verify_compiled_base(&project,&base,&compiled).is_err());
        project.scene=base.objects.clone();let mut compiled=base.clone();compiled.objects[0].rotation[0]=0.1;
        assert!(verify_compiled_base(&project,&base,&compiled).is_err());
    }
    // Identity-only fixtures. Native receipt payloads and the real Halo compiler
    // are independently exercised by the connected-world desktop acceptance.
    fn imported_source() -> (Project, MapInspection) {
        let (mut project,base)=source();let id=uuid::Uuid::new_v4().to_string();
        let binding=crate::native_asset_imports::Binding{id:id.clone(),source_project_id:uuid::Uuid::new_v4().to_string(),
            source_sha256:"a".repeat(64),tag_id:42,tag_class:"scen".into(),tag_path:"scenery/rock".into(),
            native_path:format!("gs_assets_{}/scenery/rock",id.replace('-',"")),receipt_sha256:"b".repeat(64),file_count:5};
        let object=maps::SceneObject{id:uuid::Uuid::new_v4().to_string(),name:"Imported rock".into(),kind:"Source model".into(),tag_id:None,
            position:[4.,5.,6.],rotation:[0.3,-0.2,0.1],scale:[1.;3],visible:true,source_offset:None,rotation_offset:None,asset_id:None,
            source_model:Some(maps::SourceModelReference{pickup: None,project_id:binding.source_project_id.clone(),source_sha256:binding.source_sha256.clone(),
                tag_id:binding.tag_id,path:binding.tag_path.clone(),class:binding.tag_class.clone()})};
        project.native_asset_imports.push(binding);project.scene.push(object);(project,base)
    }
    #[test]
    fn ce_edits_coexist_with_imports_and_require_native_pose_readback() {
        let (mut project, mut base) = imported_source();
        let mut second = base.objects[0].clone();
        second.id = "spawn-1".into();
        base.objects.push(second.clone());
        project.scene.push(second);
        assert!(ce_transforms(&project, &base).unwrap().is_empty());
        project.scene[0].position[1] += 2.;
        project.scene[0].rotation[0] = 0.4;
        let rows = ce_transforms(&project, &base).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].source_count, 2);
        let ids = || rows.iter().map(|row| row.object_id.as_str()).collect();
        let mut compiled = base.clone();
        assert!(verify_original_poses(&project, &base, &compiled, ids()).is_err());
        compiled.objects[0] = project.scene[0].clone();
        compiled.objects[1].position[1] += 1.;
        verify_original_poses(&project, &base, &compiled, ids()).unwrap();
        assert!(verify_compiled_base(&project, &base, &compiled).is_err());
        for change in 0..7 {
            let mut bad = project.clone();
            match change {
                0 => bad.scene.swap(0, 2),
                1 => bad.scene[0].scale[2] = 3.,
                2 => bad.scene[0].rotation[1] = 0.2,
                3 => bad.scene[0].rotation[0] = f32::NAN,
                4 => bad.scene[1].source_model = None,
                5 => { bad.scene.remove(0); },
                _ => bad.scene[0].source_offset = Some(7),
            }
            assert!(ce_transforms(&bad, &base).is_err(), "unsafe CE edit {change}");
        }
    }
    #[test]
    fn connected_scenery_keeps_originals_and_rejects_unbound_replacement_and_editor_only_changes() {
        let (project,base)=imported_source();assert_eq!(connected_additions(&project,&base).unwrap().len(),1);
        assert!(base_transforms(&project,&base).unwrap().is_empty());
        let mut moved=project.clone();moved.scene[0].position[0]+=0.25;
        assert_eq!(base_transforms(&moved,&base).unwrap().len(),1);
        for change in 0..9 {let mut bad=project.clone();match change {
            0=>{bad.scene.remove(0);},1=>bad.scene[1].scale=[2.;3],2=>bad.scene[1].visible=false,
            3=>bad.scene[1].source_model=None,4=>bad.scene[1].position[0]=2049.,5=>bad.scene[1].source_offset=Some(500),
            6=>bad.scene[1].tag_id=Some(42),7=>bad.scene[1].source_model.as_mut().unwrap().source_sha256="c".repeat(64),
            _=>bad.scene[1].kind="Scenery".into(),
        }assert!(base_transforms(&bad,&base).is_err(),"unsafe addition {change}");}
        let mut replaced=project.clone();replaced.scene[1].id=replaced.scene[0].id.clone();assert!(base_transforms(&replaced,&base).is_err());
        let mut unsupported=project.clone();unsupported.native_asset_imports[0].tag_class="vehi".into();unsupported.scene[1].source_model.as_mut().unwrap().class="vehi".into();
        assert!(base_transforms(&unsupported,&base).is_err());
    }
    #[test]
    fn compiled_scenery_requires_every_copy_transform_and_original_including_coincident_copies() {
        let (mut project,base)=imported_source();let mut copy=project.scene[1].clone();copy.id=uuid::Uuid::new_v4().to_string();project.scene.push(copy);
        let binding=&project.native_asset_imports[0];let mut compiled=base.clone();
        compiled.tags.push(maps::Tag{id:100,index:0,class:"scen".into(),path:binding.native_path.clone(),data_offset:Some(1000),external:false,
            fields:vec![],references:vec![],primary_bitmap_status:None,shader_preview:None});
        for (index,object) in project.scene[1..].iter().enumerate(){let mut native=object.clone();native.id=format!("Scenery-{index}");
            native.kind="Scenery".into();native.tag_id=Some(100);native.source_model=None;compiled.objects.push(native);}
        let verify=|output:&MapInspection|{verify_compiled_base(&project,&base,output)?;crate::native_asset_imports::verify_compiled(&project,output)};
        verify(&compiled).unwrap();
        let mut changed=compiled.clone();changed.objects[1].position[0]+=0.25;assert!(verify(&changed).is_err());
        changed=compiled.clone();changed.objects[1].rotation[1]+=0.1;assert!(verify(&changed).is_err());
        changed=compiled.clone();changed.objects.pop();assert!(verify(&changed).is_err());
        changed=compiled.clone();changed.objects.push(compiled.objects[1].clone());assert!(verify(&changed).is_err());
        changed=compiled.clone();changed.objects[0].position[0]+=0.25;assert!(verify(&changed).is_err());
        changed=compiled.clone();changed.objects[1].position[0]=f32::NAN;assert!(verify(&changed).is_err());
        changed=compiled.clone();changed.tags[0].path="unrelated/rock".into();assert!(verify(&changed).is_err());
    }
    #[test]
    fn ce_vehicle_modes_always_bind_the_original_even_when_not_moved() {
        let (mut project, mut base) = source();
        base.objects[0].id = "Vehicle-0".into();
        base.objects[0].kind = "Vehicle".into();
        base.objects[0].tag_id = Some(42);
        project.scene = base.objects.clone();
        base.tags.push(maps::Tag { id: 42, index: 0, class: "vehi".into(), path: "vehicles/ghost".into(),
            data_offset: Some(1000), external: false, fields: vec![], references: vec![],
            primary_bitmap_status: None, shader_preview: None });
        let key = format!("{}0", maps::VEHICLE_SPAWN_FLAGS_KEY_PREFIX);
        let field = maps::TagField { key: key.clone(), label: "Ghost".into(), offset: 182, kind: "u16".into(),
            value: serde_json::json!(0x8001), min: 0., max: 65535., unit: String::new(), target_class: None };
        base.tags.push(maps::Tag { id: 43, index: 1, class: "scnr".into(), path: base.scenario_path.clone(),
            data_offset: Some(1200), external: false, fields: vec![field], references: vec![],
            primary_bitmap_status: None, shader_preview: None });
        project.tag_edits.push(crate::project::TagEdit { tag_id: 43, field_key: key, value: serde_json::json!(0x8201) });
        let plan = ce_transforms(&project, &base).unwrap();
        assert_eq!(plan.len(), 1);
        assert_eq!(plan[0].vehicle_rules.unwrap().after, 0x8201);
        assert_eq!(plan[0].tag.as_deref(), Some("vehicles/ghost.vehicle"));
        assert_eq!(crate::bsp_vehicles::mode_bits().fold(0, |word, (mask, _)| word | mask), maps::VEHICLE_SPAWN_FLAGS_MASK);
        project.scene[0].position[0] += 1.;
        assert_eq!(ce_transforms(&project, &base).unwrap().len(), 1);
        let valid = project.clone();
        for value in [0x0201, 0x8011, 65536, -1] {
            project.tag_edits[0].value = serde_json::json!(value);
            assert!(ce_transforms(&project, &base).is_err());
        }
        project = valid.clone();
        project.tag_edits[0].tag_id = 42;
        assert!(ce_transforms(&project, &base).is_err());
        base.header.scenario_type = 0;
        assert!(ce_transforms(&valid, &base).is_err());
    }
    #[test]
    fn ce_start_rules_bind_existing_team_and_modes_with_optional_pose() {
        let (mut project, mut base) = source();
        let fields = maps::START_CELLS.into_iter().map(|(suffix, offset)| maps::TagField {
            key: format!("start-0-{suffix}"), label: suffix.into(), offset: 100 + offset,
            kind: "u16".into(), value: if suffix == "mode-0" { 12.into() } else { 0.into() },
            min: 0., max: 65535., unit: String::new(), target_class: None,
        }).collect();
        base.tags.push(maps::Tag { id: 43, index: 0, class: "scnr".into(), path: base.scenario_path.clone(),
            data_offset: Some(1200), external: false, fields, references: vec![],
            primary_bitmap_status: None, shader_preview: None });
        for (name, value) in [("team", 1), ("mode-0", 1), ("mode-1", 2)] {
            project.tag_edits.push(crate::project::TagEdit {
                tag_id: 43, field_key: format!("start-0-{name}"), value: value.into(),
            });
        }
        let plan = ce_transforms(&project, &base).unwrap();
        assert_eq!(plan.len(), 1);
        assert_eq!(plan[0].block, "player_starting_locations");
        let rules = plan[0].spawn_rules.unwrap();
        assert_eq!(rules.before.fields()[1].1, "all_games");
        assert_eq!(rules.after.fields(), [
            ("team_index", "1".to_string()), ("type_0", "ctf".into()),
            ("type_1", "slayer".into()), ("type_2", "none".into()), ("type_3", "none".into()),
        ]);
        project.scene[0].position[0] += 1.;
        project.scene[0].rotation[0] = 0.5;
        let moved = ce_transforms(&project, &base).unwrap();
        assert_eq!(moved[0].spawn_rules.unwrap().after.team, Some(1));
        let mut compiled = base.clone();
        compiled.objects = project.scene.clone();
        compiled.objects[0].name = "Player spawn 1 · team 1".into();
        verify_original_poses(&project, &base, &compiled, ["spawn-0"].into_iter().collect()).unwrap();
        let mut actual = maps::NativeRegionStart { position: moved[0].position, facing: 0.5,
            team_index: 1, bsp_index: 3, spawn_types: [1,2,0,0] };
        assert!(rules.after.matches_start(&actual));
        actual.team_index = 0;
        assert!(!rules.after.matches_start(&actual));
        project.tag_edits[0].value = 2.into();
        assert!(ce_transforms(&project, &base).is_err());
    }
    #[test]
    fn ce_pickup_rules_bind_stationary_and_moved_rows() {
        let (mut project, mut base) = source();
        let row = &mut base.objects[0];
        row.id = "netgame-equipment-0".into();
        row.kind = "Netgame item".into();
        row.tag_id = Some(42);
        project.scene = base.objects.clone();
        base.tags.push(maps::Tag { id: 42, index: 0, class: "itmc".into(), path: "items/rockets".into(),
            data_offset: Some(1000), external: false, fields: vec![], references: vec![],
            primary_bitmap_status: None, shader_preview: None });
        let fields = maps::PICKUP_CELLS.into_iter().map(|(suffix, offset)| {
            let time = suffix == "seconds";
            let value = match suffix { "flags" => 0x8000, "mode-0" => 12, _ => 0 };
            maps::TagField {
                key: format!("pickup-0-{suffix}"), label: suffix.into(), offset: 36 + offset,
                kind: if time { "i16" } else { "u16" }.into(), value: value.into(),
                min: 0., max: 65535., unit: String::new(), target_class: None,
            }
        }).collect();
        base.tags.push(maps::Tag { id: 43, index: 1, class: "scnr".into(), path: base.scenario_path.clone(),
            data_offset: Some(1200), external: false, fields, references: vec![],
            primary_bitmap_status: None, shader_preview: None });
        for (name, value) in [("flags", 0x8001), ("seconds", 60), ("mode-0", 4), ("mode-1", 5)] {
            project.tag_edits.push(crate::project::TagEdit {
                tag_id: 43, field_key: format!("pickup-0-{name}"), value: value.into(),
            });
        }
        let plan = ce_transforms(&project, &base).unwrap();
        assert_eq!(plan.len(), 1);
        let rules = plan[0].spawn_rules.unwrap();
        assert_eq!(rules.before.fields()[2].1, "all_games");
        assert_eq!(rules.after.fields(), [
            ("flags.levitate", "1".to_string()), ("spawn_time", "60".into()),
            ("type_0", "king_of_the_hill".into()), ("type_1", "race".into()),
            ("type_2", "none".into()), ("type_3", "none".into()),
        ]);
        project.scene[0].position[0] += 1.;
        let moved = ce_transforms(&project, &base).unwrap();
        assert_eq!(moved[0].spawn_rules.unwrap().after.flags, 0x8001);
        assert_eq!(moved[0].position[0], 2.);
        project.tag_edits[0].value = 1.into();
        assert!(ce_transforms(&project, &base).is_err());
    }
    #[test]
    fn pickup_moves_preserve_collection_and_spawn_rules() {
        let (mut project, mut base) = source();
        let object = &mut base.objects[0];
        object.id = "netgame-equipment-0".into();
        object.kind = "Netgame item".into();
        object.tag_id = Some(42);
        base.tags.push(maps::Tag { id: 42, index: 0, class: "itmc".into(), path: "items/rockets".into(),
            data_offset: Some(1000), external: false, fields: vec![], references: vec![],
            primary_bitmap_status: None, shader_preview: None });
        project.scene = base.objects.clone();
        project.scene[0].position[2] = 2.5;
        project.scene[0].rotation[0] = 0.25;
        assert_eq!(base_transforms(&project, &base).unwrap()[0].tag.as_deref(), Some("items/rockets.item_collection"));
        let mut pickups = [maps::NativeNetgamePickup { collection: "items/rockets".into(),
            flags: 1, spawn_types: [12, 0, 0, 0], team_index: -1, spawn_time: 45,
            position: [1., 2., 3.], facing: 0. }];
        assert_eq!(apply_expected_pickup_poses(&project, &base, &mut pickups).unwrap(), vec![0]);
        let [item] = pickups;
        assert_eq!((item.position, item.facing), ([1., 2., 2.5], 0.25));
        assert_eq!((item.collection.as_str(), item.flags, item.spawn_types, item.team_index, item.spawn_time),
            ("items/rockets", 1, [12, 0, 0, 0], -1, 45));
        let mut compiled = base.clone();
        compiled.objects = project.scene.clone();
        verify_compiled_base(&project, &base, &compiled).unwrap();
        assert!(verify_compiled_base(&project, &base, &base).is_err());
        project.scene[0].rotation[1] = 0.25;
        assert!(base_transforms(&project, &base).is_err());
    }


    #[test]
    fn lightmap_target_must_be_selected_even_after_successful_tool_exit() {
        let skipped = "WARNING: Did NOT find any bsps by the name 'levels\\spark\\entrance' to light\r\ndone";
        for phase in ["bsp-lightmaps", "bsp-isolated-lightmaps"] {
            let error = check_lightmap_target(phase, skipped).unwrap_err().to_string();
            assert!(error.contains("skipped the lighting target"));
            assert!(error.contains(r"levels\spark\entrance"));
            assert!(check_lightmap_target(phase, "lightmap 0: 128 by 128\ndone").is_ok());
        }
    }

    #[test]
    fn missing_native_spans_and_unreviewed_source_kinds_cannot_be_transformed() {
        let (mut project,mut base)=source();base.objects[0].source_offset=None;project.scene=base.objects.clone();project.scene[0].position[0]+=0.25;
        assert!(base_transforms(&project,&base).is_err());
        let (mut project,mut base)=source();base.objects[0].kind="Netgame item".into();project.scene=base.objects.clone();
        assert!(base_transforms(&project,&base).unwrap().is_empty());project.scene[0].position[0]+=0.25;
        assert!(base_transforms(&project,&base).is_err());
    }
}
