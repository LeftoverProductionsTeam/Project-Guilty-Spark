use super::*;
/// The hosting selector is deliberately absent. A temporary compiler binding
/// must prove the preserved source's resource graph and never changes its
/// compatible viewer resources or writes a new project revision.
pub(super) fn for_project(
    state: &AppState,
    project: &Project,
    inspection: &MapInspection,
) -> Reply<Project> {
    let Some(source) = &project.source else {
        return Ok(project.clone());
    };
    if ![6, 7, 609].contains(&source.cache_version)
        || !inspection.resources.iter().any(|r| r.required)
    {
        return Ok(project.clone());
    }
    let roots = texture_resources_native::resource_roots(state, project)?
        .into_iter()
        .map(|(root, _)| root);
    let binding = core::native_resources::resolve(source, inspection, roots).map_err(error)?;
    let mut copy = project.clone();
    let source = copy.source.as_mut().unwrap();
    source.resource_directory = Some(binding.directory);
    source.resource_sha256 = binding.hashes;
    Ok(copy)
}

/// A runtime may contain a copy of a stock MCC map without the adjacent
/// bitmap bank. Match the complete donor bytes before borrowing that bank.
/// Preserve any resource pins, including the separate MCC preview pack.
pub(super) fn for_extraction(state:&AppState, project:&Project, inspection:&MapInspection) -> Reply<Project> {
    let mut resolved = for_project(state, project, inspection)?;
    let Some(source) = resolved.source.as_mut() else { return Ok(resolved); };
    if source.cache_version != 13 || inspection.header.version != 13
        || source.sha256 != inspection.sha256 || !source.resource_sha256.is_empty()
        || source.resource_directory.as_ref().is_some_and(|directory| directory.join("bitmaps.map").is_file())
        || !inspection.resources.iter().any(|r| r.name == "bitmaps.map" && r.required) {
        return Ok(resolved);
    }
    let installation = lock(&state.installation)?.mcc_path.clone();
    let Some(root) = installation else { return Ok(resolved); };
    let directory = root.join("halo1/maps");
    let Ok(file) = core::safe_relative(&format!("{}.map", inspection.header.name)) else { return Ok(resolved); };
    if file.components().count() != 1 { return Ok(resolved); }
    let stock = directory.join(file);
    if core::reject_links(&stock).is_err() || !stock.is_file()
        || maps::hash_file(&stock).ok().as_ref() != Some(&source.sha256) {
        return Ok(resolved);
    }
    let pins = core::project::resource_hashes(&directory).map_err(error)?;
    if pins.contains_key("bitmaps.map") {
        source.resource_directory = Some(directory);
        source.resource_sha256 = pins;
    }
    Ok(resolved)
}
