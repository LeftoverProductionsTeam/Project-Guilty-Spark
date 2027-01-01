//! Imported OBJ -> native static scenery. Recipes are generated locally from
//! pinned source bytes; neither executable input nor binary patches are accepted.
use crate::{
    assets,
    build::Runner,
    invalid, maps,
    project::{self, Asset, Project},
    quickforge::{ForgePlacement, QuickForgeDocument},
    safe_relative, Result, SparkError,
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fmt::Write,
    fs,
    path::{Path, PathBuf},
};
#[path = "model_fidelity.rs"]
mod fidelity;
pub use fidelity::{compare_render, FidelityReport, SourceMaterialRange};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    pub tag: String,
    pub source: PathBuf,
    pub source_sha256: String,
    pub jms_sha256: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    physics: Option<PhysicsSource>,
    pub triangles: usize,
    pub radius: f32,
    pub bounds: [[f32; 3]; 2],
    pub shader_paths: Vec<String>,
    #[serde(skip)]
    artwork_header: Option<[u8;128]>,
    #[serde(skip)]
    artwork_bytes: usize,
    #[serde(skip)]
    detail: Option<(String,[u8;128])>,
    #[serde(skip)]
    expected_mesh: maps::MeshData,
    #[serde(skip)]
    expected_materials: Vec<SourceMaterialRange>,
    #[serde(skip)]
    pub jms: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    near: Option<NearDetail>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PhysicsSource {
    #[serde(skip)]
    expected_materials:Vec<SourceMaterialRange>,
    #[serde(skip)]
    expected_mesh: maps::MeshData,
    #[serde(skip)]
    jms: String,
    jms_sha256: String,
    bounds: [[f32;3];2],
}

// The placed asset supplies distant appearance, materials and collision.
// Only the additional close-up geometry can exceed the collision budget.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct NearDetail {
    switch_pixels: u16,
    source: PathBuf,
    source_sha256: String,
    jms_sha256: String,
    triangles: usize,
    #[serde(skip)]
    jms: String,
    #[serde(skip)]
    expected_mesh: maps::MeshData,
    #[serde(skip)]
    expected_materials: Vec<SourceMaterialRange>,
}
#[derive(Debug)]
pub struct Plan<T = QuickForgeDocument> {
    pub document: T,
    pub models: Vec<Model>,
    // Identical bytes can share a model even when the source files differ.
    sources: BTreeMap<PathBuf, String>,
}
pub trait ModelPlacements {
    const CE: bool;
    fn model_placements(&self) -> &[ForgePlacement];
}
impl ModelPlacements for QuickForgeDocument {
    const CE: bool = false;
    fn model_placements(&self) -> &[ForgePlacement] { &self.placements }
}
impl ModelPlacements for Vec<ForgePlacement> {
    const CE: bool = true;
    fn model_placements(&self) -> &[ForgePlacement] { self }
}
fn fail(message: impl Into<String>) -> SparkError {
    SparkError::Invalid(message.into())
}
fn transform(v: [f32; 3], scale: [f32; 3], ypr: [f32; 3], normal: bool) -> [f32; 3] {
    let mut p = std::array::from_fn::<_, 3, _>(|k| {
        if normal {
            v[k] as f64 / scale[k] as f64
        } else {
            v[k] as f64 * scale[k] as f64
        }
    });
    for (axis, angle) in [ypr[2], ypr[1], ypr[0]].into_iter().enumerate() {
        let (a, b) = ((axis + 1) % 3, (axis + 2) % 3);
        let (s, c) = (angle as f64).sin_cos();
        (p[a], p[b]) = (p[a] * c - p[b] * s, p[a] * s + p[b] * c);
    }
    if normal {
        let length = p.iter().map(|x| x * x).sum::<f64>().sqrt();
        p = p.map(|x| x / length);
    }
    p.map(|x| x as f32)
}
/// A single unnamed OBJ material may use the one explicitly assigned surface.
/// Multi-material meshes require an exact material-name binding, never a guessed shader.
fn shaders(doc: &QuickForgeDocument, names: &[String]) -> Result<Vec<String>> {
    let surfaces = doc
        .materials
        .iter()
        .filter(|m| m.shader_path.is_some())
        .collect::<Vec<_>>();
    names.iter().map(|name| {
        let matches=surfaces.iter().filter(|m|m.name.eq_ignore_ascii_case(name)).collect::<Vec<_>>();
        let material=if matches.len()==1 {matches[0]} else if matches.is_empty() && names.len()==1 && name=="default" && surfaces.iter().any(|m|m.id=="surface") {surfaces.iter().find(|m|m.id=="surface").unwrap()} else if matches.is_empty() && names.len()==1 && name=="default" && surfaces.len()==1 {&surfaces[0]} else {
            return invalid(format!("OBJ material '{name}' needs one matching named surface with an assigned Halo shader in Build tools → Materials. No native files were changed"));
        };
        shader_path(material.shader_path.as_ref().unwrap())
    }).collect()
}
fn shader_path(path: &str) -> Result<String> {
    safe_relative(path)?;
    let name = path.rsplit(['/', '\\']).next().unwrap();
    if name.is_empty() || name.len() > 100 || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b"_ -".contains(&b)) {
        return invalid("Imported model shader needs a safe native material basename");
    }
    Ok(path.replace('\\', "/"))
}
pub(crate) fn read_source(asset: &Asset) -> Result<assets::ObjImport> {
    assets::parse_obj(&read_source_text(asset)?)
}

pub(crate) fn read_source_text(asset: &Asset) -> Result<String> {
    if asset.kind != "obj"
        || !asset
            .path
            .extension()
            .is_some_and(|x| x.eq_ignore_ascii_case("obj"))
    {
        return invalid("Native custom scenery accepts preserved OBJ source only");
    }
    pinned_obj(&asset.path,&asset.sha256,&asset.name)
}

fn pinned_obj(path:&Path, digest:&str, name:&str)->Result<String>{
    crate::reject_links(path)?;
    let meta = fs::metadata(path)?;
    if !meta.is_file() || meta.len() > 64 * 1024 * 1024 {
        return invalid("Imported OBJ exceeds 64 MiB");
    }
    // Read once with a hard limit. Hash and parse the exact same bytes.
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(
        &mut std::io::Read::take(fs::File::open(path)?, 64 * 1024 * 1024 + 1),
        &mut bytes,
    )?;
    if bytes.len() > 64 * 1024 * 1024 || crate::hex_bytes(Sha256::digest(&bytes)) != digest {
        return invalid(format!(
            "Imported OBJ '{}' changed; restore or re-import it before building",
            name
        ));
    }
    String::from_utf8(bytes).map_err(|_| fail("OBJ source must be UTF-8"))
}
pub(crate) fn checked_shape(
    imported: &assets::ObjImport,
    scale: [f32; 3],
    rotation: [f32; 3],
    name: &str,
) -> Result<(Vec<[f32; 3]>, Vec<[f32; 3]>)> {
    transformed_shape(imported, scale, rotation, name, false)
}

fn transformed_shape(
    imported: &assets::ObjImport,
    scale: [f32; 3],
    rotation: [f32; 3],
    name: &str,
    near: bool,
) -> Result<(Vec<[f32; 3]>, Vec<[f32; 3]>)> {
    if scale.iter().any(|v| !v.is_finite() || *v <= 0.) || rotation.iter().any(|v| !v.is_finite()) {
        return invalid("Source collision transform must be finite with positive scale");
    }
    if near {
        if imported.mesh.indices.len() / 3 > 32768 || imported.mesh.positions.len() / 3 > 65535 {
            return invalid("Use a visible model with at most 32768 triangles and 65535 vertices");
        }
    } else if imported.mesh.indices.len() / 3 > 4096 || imported.mesh.positions.len() / 3 > 65535 {
        return invalid("Custom collision source exceeds 4096 triangles or 65535 vertices; simplify it before compiling");
    }
    let positions = imported
        .mesh
        .positions
        .chunks_exact(3)
        .map(|p| transform([p[0], p[1], p[2]], scale, rotation, false))
        .collect::<Vec<_>>();
    if positions
        .iter()
        .flatten()
        .any(|v| !v.is_finite() || v.abs() > 64.)
    {
        return invalid("Transformed scenery extends beyond ±64 Halo units; reduce/recenter the model before collision generation");
    }
    let normals = imported
        .mesh
        .normals
        .chunks_exact(3)
        .map(|p| transform([p[0], p[1], p[2]], scale, rotation, true))
        .collect::<Vec<_>>();
    // The original may include open details. Never use those as physics.
    if near {
        if normals.iter().flatten().any(|n| !n.is_finite()) {
            return invalid("Repair invalid normal vectors in the visible model");
        }
        return Ok((positions, normals));
    }
    let audit = crate::quickforge::ForgeMesh {
        positions: positions.iter().flatten().copied().collect(),
        normals: normals.iter().flatten().copied().collect(),
        uvs: imported.mesh.uvs.clone(),
        indices: imported.mesh.indices.clone(),
        parts: vec![],
    };
    if crate::quickforge::validate_mesh(&audit)
        .iter()
        .any(|i| i.severity == "error" && i.code != "INVALID_NORMAL")
    {
        return invalid(format!(
            "{} needs closed, consistently wound collision geometry. Original OBJ remains intact",
            name
        ));
    }

    // Smooth authored normals may be perpendicular at hard corners; do
    // not replace them with BSP flat normals. Closure/winding is checked
    // by edges, and the signed source volume must face outward.
    let volume = imported
        .mesh
        .indices
        .chunks_exact(3)
        .map(|t| {
            let a = positions[t[0] as usize];
            let b = positions[t[1] as usize];
            let c = positions[t[2] as usize];
            (a[0] as f64 * (b[1] as f64 * c[2] as f64 - b[2] as f64 * c[1] as f64)
                + a[1] as f64 * (b[2] as f64 * c[0] as f64 - b[0] as f64 * c[2] as f64)
                + a[2] as f64 * (b[0] as f64 * c[1] as f64 - b[1] as f64 * c[0] as f64))
                / 6.
        })
        .sum::<f64>();
    if volume <= 1e-6 {
        return invalid("Custom collision needs positive outward volume; repair inverted faces in the original model editor");
    }

    Ok((positions, normals))
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceCollision {
    pub linked: bool,
    pub positions: Vec<f32>,
    pub indices: Vec<u32>,
}
/// Reads the pinned original source again for every snap. A cached visual mesh
/// cannot establish current source integrity or supply invented box collision.
pub fn source_collision(
    project: &Project,
    asset_id: &str,
    source_sha256: &str,
    scale: [f32; 3],
    rotation: [f32; 3],
) -> Result<SourceCollision> {
    let mut matches = project.assets.iter().filter(|a| a.id == asset_id);
    let asset = matches
        .next()
        .ok_or_else(|| fail("Source collision asset does not belong to this project"))?;
    if matches.next().is_some() || asset.sha256 != source_sha256 {
        return invalid("Source collision identity changed; reload the selected model");
    }
    let source = read_source(asset)?;
    let linked = source.collision.is_some();
    let imported = match source { assets::ObjImport { collision: Some(h), .. } => *h, other => other };
    let _ = checked_shape(&imported, scale, rotation, &asset.name)?;
    if maps::hash_file(&asset.path)? != asset.sha256 {
        return invalid("Imported OBJ changed while its source collision was checked");
    }
    Ok(SourceCollision {
        linked,
        positions: imported.mesh.positions,
        indices: imported.mesh.indices,
    })
}

pub fn plan(project: &Project) -> Result<Plan> {
    if project.scene.iter().any(|o| o.source_model.is_some()) {
        return invalid("Recovered compiled-map previews need extracted, compiled Halo model and scenario tags. Preserve the source and use a verified native tag placement");
    }
    let mut doc = project
        .quick_forge
        .clone()
        .ok_or_else(|| fail("Custom scenery builds need a QuickForge/Workshop source map"))?;
    crate::native_asset_imports::rewrite_document(project,&mut doc)?;
    let Plan { document, models, sources } = plan_models(project, Some(&doc))?;
    doc.placements.extend(document);
    if !models.is_empty() {
        // The source palette also contains model-only shader bindings. Keep the
        // original project intact, but do not export those as BSP materials.
        let used = crate::quickforge::preview_mesh(&doc)?.parts.into_iter()
            .map(|part| part.material_id).collect::<BTreeSet<_>>();
        doc.materials.retain(|material| used.contains(&material.id));
    }
    crate::quickforge::validate_document(&doc)?;
    Ok(Plan { document: doc, models, sources })
}

pub(crate) fn ce_object(object: &maps::SceneObject) -> bool {
    // Import creates asset-UUID, while library drops use a bare UUID.
    object.asset_id.is_some() && object.kind == "Workshop mesh" && object.visible
        && uuid::Uuid::parse_str(object.id.strip_prefix("asset-").unwrap_or(&object.id)).is_ok()
        && object.source_model.is_none() && object.tag_id.is_none()
        && object.source_offset.is_none() && object.rotation_offset.is_none()
        && object.position.iter().all(|v| v.is_finite() && v.abs() <= 2048.)
        && object.rotation.iter().all(|v| v.is_finite())
        && object.scale.iter().all(|v| v.is_finite() && *v > 0.)
}

fn placement_asset<'a>(project: &'a Project, id: &str) -> Result<&'a Asset> {
    let mut matches = project.assets.iter().filter(|a| a.id == id);
    match (matches.next(), matches.next()) {
        (Some(asset), None) => Ok(asset),
        _ => invalid("Custom placement references a missing or ambiguous imported asset"),
    }
}

const MAX_SCENERY_MODELS: usize = 64;
const SCENERY_MODEL_LIMIT: &str = "This build needs more than 64 custom scenery models. Reuse the same model, rotation, scale, materials and detail settings. Moving a copy to another position is fine.";

// Preserve existing tag names. A position change only affects the scenario row.
fn scenery_recipe(asset: &Asset, object: &maps::SceneObject, bindings: &[String], lod: Option<&project::SceneryLod>) -> Result<String> {
    let recipe = crate::hex_bytes(Sha256::digest(serde_json::to_vec(&(
        &asset.sha256, object.scale, object.rotation, bindings,
    ))?));
    Ok(match lod {
        Some(binding) => crate::hex_bytes(Sha256::digest(serde_json::to_vec(&(
            "scenery-lod-v1", recipe, &binding.near_sha256, binding.switch_pixels,
        ))?)),
        None => recipe,
    })
}

/// Compatibility runs while editing. Only a build opens and verifies the OBJ.
pub(crate) fn validate_ce(project: &Project) -> Result<()> {
    project.validate_scenery_lods()?;
    if project.quick_forge.is_some() || !matches!(project.source.as_ref().map(|s| s.cache_version), Some(6 | 7 | 609)) {
        return invalid("Custom CE scenery requires a matching imported CE, retail or demo source map");
    }
    let mut ids = BTreeSet::new();
    let mut assets = BTreeMap::new();
    for object in project.scene.iter().filter(|o| o.asset_id.is_some()) {
        if !ce_object(object) || !ids.insert(&object.id) {
            return invalid("Custom CE scenery must be a new, visible Workshop mesh with a unique identity, positive scale and position within ±2048 Halo units");
        }
        if ids.len() > 128 {
            return invalid("Custom static scenery is limited to 128 placements per build");
        }
        let id = object.asset_id.as_ref().unwrap();
        if assets.contains_key(id) { continue; }
        let asset = placement_asset(project, id)?;
        if asset.kind != "obj" || !asset.path.is_absolute()
            || !asset.path.extension().is_some_and(|x| x.eq_ignore_ascii_case("obj"))
            || asset.sha256.len() != 64 || !asset.sha256.bytes().all(|c| c.is_ascii_hexdigit())
            || !asset.has_uvs || !(1..=32768).contains(&asset.triangles)
            || !(3..=65535).contains(&asset.vertices) || !(1..=256).contains(&asset.materials.len()) {
            return invalid(format!("{} needs a preserved OBJ with UVs, materials and at most 32768 visible triangles", asset.name));
        }
        assets.insert(id, (asset, ce_shaders(project, asset)?));
    }
    if ids.len() > MAX_SCENERY_MODELS {
        let mut recipes = BTreeSet::new();
        for object in &project.scene {
            let Some(id) = &object.asset_id else { continue };
            let (asset, bindings) = &assets[id];
            recipes.insert(scenery_recipe(asset, object, bindings, project.ce_scenery_lods.get(id))?);
            if recipes.len() > MAX_SCENERY_MODELS { return invalid(SCENERY_MODEL_LIMIT); }
        }
    }
    Ok(())
}

pub(crate) fn plan_ce(project: &Project) -> Result<Plan<Vec<ForgePlacement>>> {
    validate_ce(project)?;
    plan_models(project, None)
}

fn ce_shaders(project: &Project, asset: &Asset) -> Result<Vec<String>> {
    let bindings = project.ce_scenery_materials.get(&asset.id)
        .ok_or_else(|| fail(format!("Assign native shaders to the OBJ materials for {}", asset.name)))?;
    if bindings.len() != asset.materials.len() {
        return invalid(format!("{} needs exactly one shader per OBJ material", asset.name));
    }
    asset.materials.iter().map(|name| {
        let path = bindings.get(name)
            .ok_or_else(|| fail(format!("{} needs a shader for OBJ material '{name}'", asset.name)))?;
        shader_path(path)
    }).collect()
}

// H1A Tool's model importer truncates JMS shader names to 31 bytes.
fn long_shader(path: &str) -> bool {
    path.rsplit('/').next().unwrap().len() > 31
}

fn prepare_model(
    tag: &str,
    asset: &Asset,
    imported: &assets::ObjImport,
    object: &maps::SceneObject,
    bindings: &[String],
    ce: bool,
    use_invader: bool,
    near: bool,
) -> Result<Model> {
    let (positions, normals) =
        transformed_shape(imported, object.scale, object.rotation, &asset.name, near)?;
    let mut jms = String::from("8200\n0\n1\nframe\n-1\n-1\n0\t0\t0\t1\n0\t0\t0\n");
    // Preserve first-use order. Several independently editable OBJ groups can
    // share one native material without duplicating its JMS definition.
    if bindings.len() != imported.materials.len() {
        return invalid("Model material slots changed. Refresh the model and its shader assignments.");
    }
    let mut shader_paths = Vec::new();
    let mut indices = BTreeMap::new();
    let mut slots = BTreeMap::new();
    for (name, path) in imported.materials.iter().zip(bindings) {
        let slot = *indices.entry(path.as_str()).or_insert_with(|| {
            shader_paths.push(path.clone());
            shader_paths.len() - 1
        });
        slots.insert(name.as_str(), slot);
    }
    writeln!(jms, "{}", shader_paths.len()).unwrap();
    let invader = use_invader || (ce && shader_paths.iter().any(|path| long_shader(path)))
        || (ce && imported.mesh.uvs.chunks_exact(2)
        .any(|uv| uv[0].abs() > 1. || (1. - uv[1]).abs() > 1.));
    for shader in &shader_paths {
        let name = shader.rsplit('/').next().unwrap();
        // Invader interprets a trailing number as the permutation. Give
        // numbered shader names an explicit default permutation so the
        // filename survives the JMS reader (Invader model.cpp:293).
        let permutation = if invader && name.ends_with(|c: char| c.is_ascii_digit()) { " 0" } else { "" };
        writeln!(jms, "{name}{permutation}\n<none>").unwrap();
    }
    writeln!(jms, "0\n1\n__unnamed\n{}", positions.len()).unwrap();
    let mut bounds = [[f32::INFINITY; 3], [f32::NEG_INFINITY; 3]];
    let mut radius = 0f32;
    for (i, p) in positions.iter().enumerate() {
        for k in 0..3 {
            bounds[0][k] = bounds[0][k].min(p[k]);
            bounds[1][k] = bounds[1][k].max(p[k]);
        }
        radius = radius.max(p.iter().map(|v| v * v).sum::<f32>().sqrt());
        let n = normals[i];
        let uv = &imported.mesh.uvs[i * 2..i * 2 + 2];
        writeln!(
            jms,
            "0\n{:.6}\t{:.6}\t{:.6}\n{:.8}\t{:.8}\t{:.8}\n-1\n0\n{:.6}\n{:.6}\n0",
            p[0] * 100.,
            p[1] * 100.,
            p[2] * 100.,
            n[0],
            n[1],
            n[2],
            uv[0],
            uv[1]
        )
        .unwrap();
    }
    writeln!(jms, "{}", imported.mesh.indices.len() / 3).unwrap();
    let mut expected_materials = Vec::with_capacity(imported.mesh.parts.len());
    for part in &imported.mesh.parts {
        let &slot = slots.get(part.name.as_str())
            .ok_or_else(|| fail(format!("Unknown OBJ material group {}", part.name)))?;
        expected_materials.push(SourceMaterialRange {
            index_start: part.index_start,
            index_count: part.index_count,
            shader_path: shader_paths[slot].clone(),
        });
        for t in imported.mesh.indices
            [part.index_start..part.index_start + part.index_count]
            .chunks_exact(3)
        {
            writeln!(jms, "0\n{slot}\n{}\t{}\t{}", t[0], t[1], t[2]).unwrap();
        }
    }
    let jms_sha256 = crate::hex_bytes(Sha256::digest(jms.as_bytes()));
    let mut expected_mesh=imported.mesh.clone();
    expected_mesh.positions=positions.iter().flatten().copied().collect();
    expected_mesh.normals=normals.iter().flatten().copied().collect();
    // JMS -> Halo native convention: reverse the second/third corner
    // and invert V. Independently checked against pinned Invader
    // 696830ff src/model/jms.cpp Triangle::from_string / Vertex::from_string.
    // Compare in cache space, not by accepting either winding/UV layout.
    for triangle in expected_mesh.indices.chunks_exact_mut(3){triangle.swap(1,2);}
    for uv in expected_mesh.uvs.chunks_exact_mut(2){uv[1]=1.-uv[1];}
    Ok(Model {
        near: None,
        physics: None,
        tag: tag.to_owned(),
        source: asset.path.clone(),
        source_sha256: asset.sha256.clone(),
        jms_sha256,
        jms,
        triangles: imported.mesh.indices.len() / 3,
        radius,
        bounds,
        shader_paths,
        artwork_header: imported.artwork_header,
        artwork_bytes: imported.artwork_bytes,
        detail: imported.detail.clone(),
        expected_mesh,
        expected_materials,
    })
}

fn plan_models(project: &Project, forge: Option<&QuickForgeDocument>) -> Result<Plan<Vec<ForgePlacement>>> {
    let objects = project
        .scene
        .iter()
        .filter(|o| o.asset_id.is_some())
        .collect::<Vec<_>>();
    if !objects.is_empty() && forge.is_some_and(|doc| doc.native.is_some()) {
        return invalid("Custom OBJ compilation is local source authoring. Publish native assets through the reviewed SparkLink workflow; OBJ transfer is not yet negotiated");
    }
    if objects.len() > 128 {
        return invalid("Custom static scenery is limited to 128 placements per build");
    }
    let mut models = Vec::new();
    let mut placements = Vec::new();
    let mut sources = BTreeMap::new();
    let mut parsed = BTreeMap::new();
    let mut near_sources = BTreeMap::new();
    let mut recipes = BTreeMap::<String, String>::new();
    let mut total = 0;
    for object in objects {
        let id = object.asset_id.as_ref().unwrap();
        let asset = placement_asset(project, id)?;
        let imported = match parsed.entry(id) {
            std::collections::btree_map::Entry::Occupied(entry) => entry.into_mut(),
            std::collections::btree_map::Entry::Vacant(entry) => {
                if forge.is_none() {
                    crate::library::validate_local_input_path(&asset.path)?;
                }
                entry.insert(read_source(asset)?)
            }
        };
        if sources.insert(asset.path.clone(), asset.sha256.clone()).is_some_and(|old| old != asset.sha256) {
            return invalid("The same OBJ path references two different source revisions");
        }
        if !imported.complete_uvs {
            return invalid(format!(
                "{} needs complete UV coordinates before native scenery compilation",
                asset.name
            ));
        }
        // Only the pinned OBJ can establish whether collision is independent.
        // Keep both limits in force even for a reused model recipe.
        let hull = imported.collision.as_deref().unwrap_or(imported);
        if hull.mesh.indices.len() / 3 > 4096 || hull.mesh.positions.len() / 3 > 65535 {
            return invalid("Collision exceeds 4096 triangles or 65535 vertices. Include a simpler closed collision shape or simplify the model before compiling.");
        }
        if imported.mesh.indices.len() / 3 > 32768 || imported.mesh.positions.len() / 3 > 65535 {
            return invalid("Use a visible model with at most 32768 triangles and 65535 vertices");
        }
        let bindings = match forge {
            Some(doc) => shaders(doc, &imported.materials)?,
            None => {
                if asset.materials != imported.materials || asset.has_uvs != imported.has_uvs
                    || asset.vertices != imported.mesh.positions.len() / 3 || asset.triangles != imported.mesh.indices.len() / 3 {
                    return invalid(format!("{} no longer matches its imported OBJ metadata. Re-import the source.", asset.name));
                }
                ce_shaders(project, asset)?
            }
        };
        let lod = project.ce_scenery_lods.get(id);
        if lod.is_some() && forge.is_some() { return invalid("Distance detail needs a Custom Edition map"); }
        let recipe = scenery_recipe(asset, object, &bindings, lod)?;
        let tag = if let Some(tag) = recipes.get(&recipe) {
            tag.clone()
        } else {
            if models.len() >= MAX_SCENERY_MODELS {
                return invalid(SCENERY_MODEL_LIMIT);
            }
            total += hull.mesh.indices.len() / 3;
            if total > 32768 {
                return invalid(
                    "Custom scenery exceeds the total 32768-triangle collision source budget",
                );
            }
            let name = format!("mesh_{}", &recipe[..20]);
            let project_id = project.id.replace('-', "");
            let namespace = project_id.get(..12).ok_or_else(|| fail("Invalid scenery project identity"))?;
            let tag = format!("scenery/spark_{namespace}/{name}/{name}");
            if recipes.values().any(|other| other == &tag) {
                return invalid("Two different model recipes generated the same native scenery path");
            }
            let mut model = prepare_model(&tag, asset, imported, object, &bindings, forge.is_none(), lod.is_some(), imported.collision.is_some())?;
            if let Some(hull)=imported.collision.as_deref() {
                let physical_paths=collision_paths(&hull.materials,&bindings,imported.mesh.artwork_sha256.as_deref(),forge.is_none())?;
                // Physics JMS is consumed by Tool alone. Invader permutation suffixes
                // would become part of Tool's collision material names.
                let physics=prepare_model(&tag,asset,hull,object,&physical_paths,false,false,false)?;
                for path in physics.shader_paths {
                    if !model.shader_paths.contains(&path){model.shader_paths.push(path);}
                }
                model.radius=model.radius.max(physics.radius);
                model.physics=Some(PhysicsSource{expected_materials:physics.expected_materials,expected_mesh:physics.expected_mesh,jms:physics.jms,jms_sha256:physics.jms_sha256,bounds:physics.bounds});
            }
            if let Some(lod) = lod {
                let original = placement_asset(project, &lod.near_asset_id)?;
                let mesh = match near_sources.entry(&original.id) {
                    std::collections::btree_map::Entry::Occupied(e) => e.into_mut(),
                    std::collections::btree_map::Entry::Vacant(e) => {
                        crate::library::validate_local_input_path(&original.path)?;
                        e.insert(read_source(original)?)
                    }
                };
                if !mesh.complete_uvs || original.materials != mesh.materials
                    || original.vertices != mesh.mesh.positions.len() / 3
                    || original.triangles != mesh.mesh.indices.len() / 3 {
                    return invalid(format!("Re-import {} with complete UVs and matching material names", original.name));
                }
                if sources.insert(original.path.clone(), original.sha256.clone()).is_some_and(|old| old != original.sha256) {
                    return invalid("The same near model references conflicting source revisions");
                }
                let near = prepare_model(&tag, original, mesh, object, &bindings, true, true, true)?;
                // A simplified curved surface may lose the extreme vertex.
                // Keep the two envelopes within 2% of each axis' span.
                for k in 0..3 {
                    let tolerance = (0.02 * (model.bounds[1][k] - model.bounds[0][k])).max(0.002);
                    if (0..2).any(|end| (near.bounds[end][k] - model.bounds[end][k]).abs() > tolerance) {
                        return invalid(format!("{} does not fit {}. Choose its original model with the same origin and size, or use a less aggressive reduction", original.name, asset.name));
                    }
                }
                model.radius = model.radius.max(near.radius);
                model.near = Some(NearDetail {
                    switch_pixels: lod.switch_pixels,
                    source: near.source,
                    source_sha256: near.source_sha256,
                    jms_sha256: near.jms_sha256,
                    triangles: near.triangles,
                    jms: near.jms,
                    expected_mesh: near.expected_mesh,
                    expected_materials: near.expected_materials,
                });
            }
            models.push(model);
            recipes.insert(recipe, tag.clone());
            tag
        };
        // Rotation and nonuniform scale are baked into BOTH native meshes. Halo
        // scenario placement uses the preserved origin, with unit transform.
        placements.push(ForgePlacement { vehicle_spawn_flags: None, pickup_modes: None, hmv_physics:None, transport_signals:None, native_name: None,
            id: format!(
                "obj_{}",
                &crate::hex_bytes(Sha256::digest(object.id.as_bytes()))[..24]
            ),
            name: object.name.clone(),
            tag_id: None,
            tag_path: tag,
            tag_class: "scen".into(),
            source_project_id: None,
            source_sha256: None,
            position: object.position,
            rotation: [0.; 3],
            team: -1,
            respawn_seconds: 0,
            visible: object.visible,
            locked: false,
            published_asset_id: None,
        });
    }
    Ok(Plan { document: placements, models, sources })
}
// A placement can match several nearby rows. Reassign earlier choices when
// necessary so Tool's output order cannot turn a valid build into a failure.
// One bit per compiled row, bounded by the existing 128-placement build limit.
const fn unmatched_instance(candidates: &[u128]) -> Option<usize> {
    let mut owners = [usize::MAX;128];
    let mut assigned = [usize::MAX;128];
    let mut parent = [usize::MAX;128];
    let mut free = u128::MAX;
    let mut i = 0;
    while i < candidates.len() {
        let mut pending = 1u128 << i;
        let mut seen = 0;
        let mut row = loop {
            if pending == 0 { return Some(i); }
            let current = pending.trailing_zeros() as usize;
            pending &= pending - 1;
            let mut choices = candidates[current] & !seen;
            let available = choices & free;
            if available != 0 {
                let slot = available.trailing_zeros() as usize;
                parent[slot] = current;
                free &= !(1u128 << slot);
                break slot;
            }
            seen |= choices;
            while choices != 0 {
                let slot = choices.trailing_zeros() as usize;
                choices &= choices - 1;
                parent[slot] = current;
                pending |= 1u128 << owners[slot];
            }
        };
        // Walk back from the free row, moving each displaced owner once.
        while row != usize::MAX {
            let current = parent[row];
            owners[row] = current;
            let previous = assigned[current];
            assigned[current] = row;
            row = previous;
        }
        i += 1;
    }
    None
}

// All CE rotation is baked into JMS. Consume each native row once, even when
// multiple instances of the same model share an origin.
fn verify_model_instances(placements: &[ForgePlacement], tag: &str, id: u32, objects: &[maps::SceneObject], ce:bool) -> Result<usize> {
    let expected: Vec<_> = placements.iter().filter(|p| p.tag_path == tag).collect();
    let actual: Vec<_> = objects.iter().filter(|o| o.tag_id == Some(id)).take(129).collect();
    let count=actual.len();
    if count==0 || count>128 || count!=expected.len() {
        return invalid(format!("Compiled scenery count differs from the placements for {tag}"));
    }
    let mut candidates = [0u128;128];
    for (i,placement) in expected.iter().enumerate() {
        for (j,row) in actual.iter().enumerate() {
            if row.kind == "Scenery" && row.rotation == [0.; 3]
                && row.position.iter().zip(placement.position).all(|(a, b)| {
                    let delta=(a-b).abs();
                    if ce {delta<=0.0002} else {delta<0.001}
                }) {
                candidates[i] |= 1u128 << j;
            }
        }
    }
    if let Some(i)=unmatched_instance(&candidates[..count]) {
        return invalid(format!("Missing or changed scenery placement for {}. Check its position and rotation.",expected[i].name));
    }
    Ok(count)
}

impl Model {
    // One manifest is shared by the storage guard, export and compiler input
    // checks. No other file may be picked up by invader-model's folder scan.
    fn staged_sources(&self) -> Vec<(&'static str, &'static str, &str, &str)> {
        let (body,hash)=self.physics.as_ref().map(|p|(&p.jms,&p.jms_sha256)).unwrap_or((&self.jms,&self.jms_sha256));
        let mut entries = vec![("physics", "base superhigh.jms", body.as_str(), hash.as_str())];
        if let Some(near) = &self.near {
            entries.push(("models", "base superhigh.jms", &near.jms, &near.jms_sha256));
            entries.push(("models", "base high.jms", &self.jms, &self.jms_sha256));
        } else {
            entries.push(("models", "base superhigh.jms", &self.jms, &self.jms_sha256));
        }
        entries
    }

    pub(crate) fn staged_source_bytes(&self) -> u64 {
        self.staged_sources().iter().map(|(_, _, data, _)| data.len() as u64).sum::<u64>()
    }

    fn invader_render_args(&self, workspace: &Path) -> Result<Vec<String>> {
        // invader-model scans every JMS in data/<folder>/models and adds
        // the folder basename itself when writing tags/<folder>/<name>.gbxmodel.
        let (folder, stem) = self.tag.rsplit_once('/').ok_or_else(|| fail("Missing CE model folder"))?;
        if folder.rsplit('/').next() != Some(stem) {
            return invalid("Generated scenery tag does not match its model folder");
        }
        let directory = workspace.join("data").join(safe_relative(folder)?);
        let manifest = self.staged_sources();
        for branch in ["models", "physics"] {
            let root = directory.join(branch);
            crate::reject_links(&root)?;
            let expected = manifest.iter().filter(|item| item.0 == branch);
            if fs::read_dir(&root)?.take(3).count() != expected.clone().count() {
                return invalid("Unexpected file in the custom model or collision folder. Rebuild in a clean staging folder");
            }
            for (_, name, data, sha) in expected {
                let file = root.join(name);
                crate::reject_links(&file)?;
                if !file.is_file() || fs::metadata(&file)?.len() != data.len() as u64 || maps::hash_file(&file)? != *sha {
                    return invalid("Custom scenery source changed in staging. Rebuild from the saved models");
                }
            }
        }
        Ok(vec!["-T".into(), "gbxmodel".into(), "-d".into(), "data".into(),
            "-t".into(), "tags".into(), folder.into()])
    }
}

const ART_ROOT:&str="scenery/spark_art/";

// MaterialType order from SnowyMouse/Invader, Aerocatia, 696830ff80af227e84e7237c2ef26eb2301ed110, src/tag/hek/definition/enum.json.
pub(crate) const IMPACTS:[&str;33]=["dirt","sand","stone","snow","wood","metal_hollow","metal_thin","metal_thick","rubber","glass",
    "force_field","grunt","hunter_armor","hunter_skin","elite","jackal","jackal_energy_shield","engineer_skin","engineer_force_field","flood_combat_form","flood_carrier_form","cyborg_armor","cyborg_energy_shield","human_armor","human_skin","sentinel","monitor","plastic","water","leaves","elite_energy_shield","ice","hunter_shield"];
fn collision_paths(names:&[String],bindings:&[String],digest:Option<&str>,ce:bool)->Result<Vec<String>>{
    if bindings.is_empty() { return invalid("Assign a visible material before building linked collision."); }
    names.iter().map(|name|{
        if name=="collision" {
            let [visual]=bindings else {
                return invalid("Choose an explicit impact for every collision group when using multiple visible materials.");
            };
            return Ok(visual.clone());
        }
        if !ce {return invalid("Use a CE map to build collision group materials.");}
        let Some(slot)=name.strip_prefix("collision_").and_then(|id|IMPACTS.iter().position(|&key|key==id)) else{
            return invalid("Choose a supported CE collision group material.");
        };
        match digest {
            None => Ok(format!("{ART_ROOT}gs_collision_art_{slot}")),
            Some(hash) if hash.len()==64 && hash.bytes().all(|b|b.is_ascii_hexdigit()) =>
                // Collision tags store only 31 bytes. Keep the impact suffix independent of artwork.
                Ok(format!("{ART_ROOT}gs_collision_art_{slot}")),
            _ => invalid("Copy the original CE texture again"),
        }
    }).collect()
}

#[test]
fn linked_collision_uses_default_and_overridden_materials(){
    let hash="b".repeat(64);
    let names=["collision".into(),"collision_ice".into()];
    let visual=["props/steel".into()];
    let paths=collision_paths(&names,&visual,Some(&hash),true).unwrap();
    assert_eq!(paths[0],visual[0]);
    assert_eq!(paths[1],format!("{ART_ROOT}gs_collision_art_31"));
    let bare=collision_paths(&names,&visual,None,true).unwrap();
    assert_eq!(bare[0],visual[0]);
    assert_eq!(bare[1],format!("{ART_ROOT}gs_collision_art_31"));
    assert_eq!(explicit_impact(&bare[1]),Some(31));
    let split=["props/steel".into(),"props/glass".into()];
    assert!(collision_paths(&names,&split,None,true).is_err());
    assert_eq!(collision_paths(&names[1..],&split,None,true).unwrap(),bare[1..]);
    assert_eq!(collision_paths(&names[1..],&split,Some(&hash),true).unwrap(),paths[1..]);
    assert!(collision_paths(&names[1..],&split,None,false).is_err());
    assert!(collision_paths(&names,&visual,Some("bad"),true).is_err());
    assert!(collision_paths(&names,&visual,None,false).is_err());
    assert!(collision_paths(&names,&visual,Some(&hash),false).is_err());
    assert!(collision_paths(&["collision_invalid".into()],&visual,Some(&hash),true).is_err());
}

fn saved_impact(path:&str)->Option<&'static str>{
    if path.ends_with("_art"){return Some("dirt")}
    let (_,suffix)=path.rsplit_once("_art_")?;
    if suffix.len()>2 || suffix.starts_with('0') && suffix.len()>1 || !suffix.bytes().all(|b|b.is_ascii_digit()){return None}
    IMPACTS.get(suffix.parse::<usize>().ok()?).copied()
}
fn explicit_impact(path:&str)->Option<u16>{
    if path.ends_with("_art"){return None}
    let key=saved_impact(path)?;
    IMPACTS.iter().position(|&item|item==key).map(|id|id as u16)
}
#[test]
fn saved_impact_uses_canonical_material_numbers(){
    for (i,name) in IMPACTS.iter().enumerate(){
        let path=format!("gs_test_art_{i}");
        assert_eq!(saved_impact(&path),Some(*name));
        assert_eq!(explicit_impact(&path),Some(i as u16));
    }
    for id in ["00","01","+1","33","99","999",""] {
        assert_eq!(saved_impact(&format!("gs_test_art_{id}")),None);
    }
}
fn verify_saved_shader(fields:&str,path:&str)->Result<()> {
    let mut rows=fields.lines().map(str::trim);
    let expected=format!("{path}.bitmap");
    let linked=rows.next().is_some_and(|s|s.replace('\\',"/")==expected);
    // Halo interprets the default zero scales as one.
    let unit=(0..2).all(|_|rows.next().and_then(|s|s.parse::<f32>().ok())
        .is_some_and(|scale|scale==0. || scale==1.));
    if !linked || !unit || rows.next()!=Some("0") || rows.next()!=Some("0") || rows.next()!=saved_impact(path) || rows.next().is_some(){
        return invalid(format!("Invader could not confirm the texture, impact material, scale or transparency for {path}. Check the connected Invader version before rebuilding"));
    }
    Ok(())
}
impl Plan<Vec<ForgePlacement>> {
    /// CE stages only the dependency closure. A similarly named tag outside
    /// that closure cannot compete for the shader when Tool reads the JMS.
    /// The caller must still check shader_dependencies on the selected files.
    pub(crate) fn ce_shader_roots(&self, all: &crate::native_staging::Inventory)
        -> Result<Vec<crate::quickforge::ForgeDependency>>
    {
        let wanted = self.models.iter().flat_map(|model| &model.shader_paths)
            .map(|path| path.to_ascii_lowercase()).collect::<BTreeSet<_>>();
        let exact = all.files.iter().filter_map(|file| {
            let (path, _) = file.path.rsplit_once('.')?;
            wanted.contains(&path.replace('\\', "/").to_ascii_lowercase()).then_some(&file.path)
        });
        self.shader_dependencies(exact)
    }
}

impl<T: ModelPlacements> Plan<T> {
    // Collision uses MaterialType directly (Invader model_collision_geometry.json,
    // same pin as IMPACTS). Only visible shaders require a bitmap dependency.
    fn visible_shaders(&self)->BTreeSet<&str>{
        self.models.iter().flat_map(|model|model.expected_materials.iter()
            .chain(model.near.iter().flat_map(|near|near.expected_materials.iter())))
            .map(|range|range.shader_path.as_str()).collect()
    }
    pub(crate) fn staged_artwork_bytes(&self)->Result<u64> {
        // Each unique bitmap is written once. Allow for its HEK envelope,
        // the generated shader, and allocation rounding for both files.
        let visible=self.visible_shaders();
        Ok(self.private_art()?.iter().fold(0u64,|total,(path,model)|{
            let payload=if visible.contains(path.as_str()){model.artwork_bytes as u64}else{0};
            total.saturating_add(payload).saturating_add(16*1024)
        }))
    }
    fn private_art(&self)->Result<BTreeMap<String,&Model>> {
        let mut result=BTreeMap::new();
        let visible=self.visible_shaders();
        for model in &self.models {
            for path in &model.shader_paths {
                if !T::CE || !path.to_ascii_lowercase().starts_with(ART_ROOT) {continue}
                if path.starts_with("scenery/spark_art/gs_collision_art_") {
                    if visible.contains(path.as_str()) || explicit_impact(path).is_none() {
                        return invalid("Choose a visible shader for the model. Collision materials are for physics only.");
                    }
                    result.entry(path.clone()).or_insert(model);
                    continue;
                }
                let digest=model.expected_mesh.artwork_sha256.as_deref().ok_or_else(||fail("Copy this model with its texture or choose an existing shader"))?;
                if digest.len()!=64 || !digest.bytes().all(|b|b.is_ascii_hexdigit()){
                    return invalid("Copy the original CE texture again");
                }
                let base=format!("{ART_ROOT}gs_{}_art",&digest[..32]);
                if path!=&base && !(path.strip_prefix(&base).is_some_and(|tail|tail.starts_with('_') && (2..=3).contains(&tail.len())) && explicit_impact(path).is_some()){
                    return invalid("Choose this model's saved texture again before building");
                }
                if model.artwork_header.is_none() {
                    return invalid("Copy the model again with its original texture header");
                }
                if let Some(previous)=result.insert(path.clone(),model) {
                    if previous.detail!=model.detail || previous.expected_mesh.artwork_detail_repeat!=model.expected_mesh.artwork_detail_repeat {
                        return invalid("Two placements use the same saved shader with different detail scales. Use matching detail settings or assign a different shader to one.");
                    }
                    if previous.artwork_header!=model.artwork_header ||
                        previous.expected_mesh.artwork_sha256!=model.expected_mesh.artwork_sha256 {
                        return invalid("Two saved textures have conflicting image data. Assign a different material to one model");
                    }
                }
            }
        }
        Ok(result)
    }
    // Invader normalizes each axis using the peak absolute coordinate after
    // the JMS V flip, then stores both factors on the generated GBX model.
    fn invader_render(model: &Model) -> bool {
        T::CE && (model.near.is_some() || model.expected_materials.iter().any(|part| long_shader(&part.shader_path))
            || model.expected_mesh.uvs.iter().any(|uv| uv.abs() > 1.))
    }

    pub(crate) fn needs_invader_model(&self) -> bool {
        self.models.iter().any(Self::invader_render)
    }

    /// Resolve exact native shader classes before staging. Tool resolves JMS
    /// basenames, so even an otherwise valid full path must be unambiguous.
    pub fn shader_dependencies(&self, files: impl IntoIterator<Item = impl AsRef<str>>) -> Result<Vec<crate::quickforge::ForgeDependency>> {
        let mut inventory = BTreeMap::<String, BTreeSet<String>>::new();
        for (index, file) in files.into_iter().enumerate() {
            if index >= 200000 { return invalid("Model shader inventory exceeds 200000 files"); }
            let file = file.as_ref().replace('\\', "/").to_ascii_lowercase();
            safe_relative(&file)?;
            let Some((tag, extension)) = file.rsplit_once('.') else { continue };
            if extension == "shader" || extension.starts_with("shader_") {
                inventory.entry(tag.rsplit('/').next().unwrap().into()).or_default().insert(file);
            }
        }
        let private=self.private_art()?;
        let paths = self.models.iter().flat_map(|model| &model.shader_paths).collect::<BTreeSet<_>>();
        let mut dependencies = Vec::new();
        for path in paths {
            let normalized = path.to_ascii_lowercase();
            let basename = normalized.rsplit('/').next().unwrap();
            if private.contains_key(path) {
                if inventory.contains_key(basename){return invalid("Saved texture conflicts with an existing shader. Choose a different material")}
                continue;
            }
            let candidates = inventory.get(basename).ok_or_else(|| fail(format!("Missing model shader '{path}'; select its native tag source before compiling")))?;
            if candidates.len() != 1 {
                let examples = candidates.iter().take(3).cloned().collect::<Vec<_>>().join(", ");
                return invalid(format!("The model compiler found {} shaders named '{basename}' ({examples}). Choose a different shader in the model's material settings.", candidates.len()));
            }
            let file = candidates.first().unwrap();
            let (tag, class) = file.rsplit_once('.').unwrap();
            if tag != normalized || !matches!(class, "shader_model" | "shader_environment") {
                return invalid(format!("Model shader '{path}' needs an exact shader_model or shader_environment source; no class substitution is allowed"));
            }
            dependencies.push(crate::quickforge::ForgeDependency { kind: "modelShader".into(), tag_path: path.clone(), tag_class: class.into(), source_project_id: None, source_sha256: None });
        }
        Ok(dependencies)
    }
    pub fn generated(&self) -> BTreeSet<String> {
        self.models
            .iter()
            .map(|m| format!("{}.scenery", m.tag))
            .collect()
    }
    pub fn export(&self, workspace: &Path) -> Result<()> {
        for model in &self.models {
            let folder = model.tag.rsplit_once('/').unwrap().0;
            for (directory, name, data, _) in model.staged_sources() {
                project::atomic_write(
                    &workspace
                        .join("data")
                        .join(safe_relative(folder)?)
                        .join(directory)
                        .join(name),
                    data.as_bytes(),
                    false,
                )?;
            }
        }
        if !self.models.is_empty() {
            project::atomic_write(
                &workspace.join("custom-model-sources.json"),
                &serde_json::to_vec_pretty(&self.models)?,
                false,
            )?;
        }
        Ok(())
    }
    pub(crate) fn compile(
        &self,
        workspace: &Path,
        tool: &Path,
        prefix: &[String],
        edit: &Path,
        invader_model: Option<&Path>,
        runner: &Runner<'_>,
    ) -> Result<()> {
        let stage = workspace.join("tags");
        let visible=self.visible_shaders();
        for (path,model) in self.private_art()? {
            if !visible.contains(path.as_str()) {
                let material=saved_impact(&path).ok_or_else(||fail("Choose a collision material again"))?;
                let shader=stage.join(safe_relative(&format!("{path}.shader_model"))?);
                crate::reject_links(&shader)?;
                if shader.try_exists()? {return invalid("Collision material would overwrite an existing shader");}
                fs::create_dir_all(shader.parent().unwrap())?;
                let fields=runner.run(edit,&["-t".into(),stage.to_string_lossy().into_owned(),"-N".into(),
                    "-S".into(),"material_type".into(),material.into(),"-G".into(),"material_type".into(),
                    format!("{}.shader_model",path.replace('/',"\\") )],workspace,"scenery-collision-material",24)?;
                crate::reject_links(&shader)?;
                if !shader.is_file() || fields.trim()!=material {
                    return invalid(format!("Could not verify {material} on the collision model. Check the connected Invader version."));
                }
                continue;
            }
            let text=pinned_obj(&model.source,&model.source_sha256,&model.tag)?;
            let (body,_,_,bytes)=assets::read_artwork(&text)?.ok_or_else(||fail("Missing saved model texture"))?;
            let layer=assets::read_detail(body)?;
            let detail_bytes=match (&model.detail,layer){
                (Some((expected,_)),Some((_,_,digest,bytes))) if expected==digest=>Some(bytes),
                (None,None)=>None,
                _=>return invalid("The saved detail texture changed. Reopen the placement.")
            };
            drop(text);
            let bitmap=crate::native_operations::lightmap_page::scenery_bitmap(&bytes)?;
            let target=stage.join(safe_relative(&format!("{path}.bitmap"))?);
            let shader=stage.join(safe_relative(&format!("{path}.shader_model"))?);
            for file in [&target,&shader] {
                crate::reject_links(file)?;
                if file.try_exists()? {return invalid("Generated scenery artwork would overwrite an existing tag")}
            }
            fs::create_dir_all(target.parent().unwrap())?;
            let mut file=fs::File::options().write(true).create_new(true).open(&target)?;
            std::io::Write::write_all(&mut file,&bitmap)?;
            drop(file);
            let tag=path.replace('/',"\\");
            let mut args=vec!["-t".into(),stage.to_string_lossy().into_owned(),"-N".into()];
            // Invader shader_model.json (same pin as the material type below).
            if let Some(scale)=model.expected_mesh.artwork_detail_repeat {
                let detail_tag=if let Some(data)=detail_bytes {
                    let detail_path=stage.join(safe_relative(&format!("{path}_detail.bitmap"))?);
                    crate::reject_links(&detail_path)?;
                    let detail=crate::native_operations::lightmap_page::scenery_bitmap(&data)?;
                    let mut output=fs::File::options().write(true).create_new(true).open(detail_path)?;
                    std::io::Write::write_all(&mut output,&detail)?;
                    format!("{tag}_detail.bitmap")
                }else{format!("{tag}.bitmap")};
                args.extend(["-S".into(),"detail_map".into(),detail_tag,
                    "-S".into(),"detail_map_scale".into(),scale.to_string(),
                    "-S".into(),"detail_map_v_scale".into(),"1".into()]);
            }
            args.extend(["-S".into(),"base_map".into(),format!("{tag}.bitmap"),
                "-S".into(),"material_type".into(),saved_impact(&path).ok_or_else(||fail("Select a CE impact material again"))?.into(),
                "-G".into(),"base_map".into(),"-G".into(),"map_u_scale".into(),"-G".into(),"map_v_scale".into(),
                "-G".into(),"shader_model_flags.two_sided".into(),"-G".into(),"shader_model_flags.not_alpha_tested".into(),
                "-G".into(),"material_type".into(),format!("{tag}.shader_model")]);
            let fields=runner.run(edit,&args,workspace,"scenery-artwork",24)?;
            verify_saved_shader(&fields,&path)?;
            crate::reject_links(&shader)?;
            if !shader.is_file(){return invalid("Invader did not create the saved texture shader")}
        }
        let render_tool = if self.needs_invader_model() {
            let path = invader_model.ok_or_else(|| fail("CE scenery with long shader names, repeating textures or distance detail requires invader-model in the selected Invader suite"))?;
            crate::reject_links(path)?;
            if !path.is_absolute() || !path.is_file() {
                return invalid("Choose the installed invader-model executable for CE scenery");
            }
            Some(path)
        } else { None };
        for model in &self.models {
            for ext in ["gbxmodel", "model_collision_geometry", "scenery"] {
                let p = stage.join(safe_relative(&format!("{}.{ext}", model.tag))?);
                crate::reject_links(&p)?;
                if p.exists() {
                    return invalid(
                        "Generated custom model namespace already exists; no tag is overwritten",
                    );
                }
            }
            let folder = model.tag.rsplit_once('/').unwrap().0.replace('/', "\\");
            for verb in ["model", "collision-geometry"] {
                if verb == "model" && Self::invader_render(model) {
                    let compiler = render_tool.ok_or_else(|| fail("Missing CE render compiler"))?;
                    runner.run(compiler, &model.invader_render_args(workspace)?, workspace, "custom-model", 24)?;
                    continue;
                }
                let mut args = prefix.to_vec();
                args.extend([verb.into(), folder.clone()]);
                let log = runner.run(tool, &args, workspace, "custom-model", 24)?;
                if log.lines().any(|line| {
                    let s = line.to_ascii_lowercase();
                    s.contains("### error")
                        || s.contains("exception halt")
                        || s.contains("exception_breakpoint")
                }) {
                    return invalid(format!("Halo Tool rejected {verb} for {}. Review custom-model logs/WRL; original OBJ is unchanged",model.tag));
                }
            }
            for ext in ["gbxmodel", "model_collision_geometry"] {
                let p = stage.join(safe_relative(&format!("{}.{ext}", model.tag))?);
                crate::reject_links(&p)?;
                if !p.is_file() || fs::metadata(p)?.len() < 64 {
                    return invalid(
                        "The model build did not generate complete custom render and collision tags",
                    );
                }
            }
            let tag = model.tag.replace('/', "\\");
            // Tool initializes collision material types to dirt, even when the
            // matching shader has an explicit impact. Bind by name, never row order.
            let physical = model.physics.as_ref().map_or(&model.expected_materials, |p| &p.expected_materials);
            let mut impacts = BTreeMap::new();
            for part in physical {
                let path = &part.shader_path;
                if !T::CE || !path.starts_with(ART_ROOT) || explicit_impact(path).is_none() { continue; }
                let name = path.rsplit('/').next().unwrap();
                let key = &name[..name.len().min(31)];
                let material = saved_impact(path).unwrap();
                if impacts.insert(key, material).is_some_and(|old| old != material) {
                    return invalid("Two collision materials share a shortened name. Assign distinct collision groups.");
                }
            }
            if !impacts.is_empty() {
                let collision = format!("{tag}.model_collision_geometry");
                let base = vec!["-t".into(), stage.to_string_lossy().into_owned()];
                let mut args = base.clone();
                args.extend(["-G".into(), "materials[*].name".into(), collision.clone()]);
                let names = runner.run(edit, &args, workspace, "custom-model", 24)?;
                let mut write = base.clone();
                let mut read = base;
                let mut expected = Vec::new();
                for (index, name) in names.lines().enumerate() {
                    let Some(material) = impacts.remove(name.trim()) else { continue };
                    let field = format!("materials[{index}].material_type");
                    write.extend(["-S".into(), field.clone(), material.into()]);
                    read.extend(["-G".into(), field]);
                    expected.push(material);
                }
                if !impacts.is_empty() {
                    return invalid(format!("Halo Tool omitted collision material {}. Found {}. Check the collision groups.", impacts.keys().next().unwrap(), names.replace('\n', ", ")));
                }
                write.push(collision.clone());
                read.push(collision);
                runner.run(edit, &write, workspace, "custom-model", 24)?;
                let actual = runner.run(edit, &read, workspace, "custom-model", 24)?;
                if !actual.lines().eq(expected) {
                    return invalid("The collision tag did not retain the assigned impact materials.");
                }
            }
            if let Some(near) = &model.near {
                // Invader stores the five cutoffs in reversed order in CE609.
                // Forerunner compares projected size against cache slot 4.
                // Leave slot 0 at zero so the distant mesh stays visible.
                let mut args = vec!["-t".into(), stage.to_string_lossy().into_owned()];
                for (field, value) in [("super_high", near.switch_pixels), ("high", 0),
                    ("medium", 0), ("low", 0), ("super_low", 0)] {
                    args.extend(["-S".into(), format!("{field}_detail_cutoff"), value.to_string()]);
                }
                args.push(format!("{tag}.gbxmodel"));
                runner.run(edit, &args, workspace, "custom-model-detail", 24)?;
            }
            runner.run(
                edit,
                &[
                    "-t".into(),
                    stage.to_string_lossy().into_owned(),
                    "-N".into(),
                    "-S".into(),
                    "model".into(),
                    format!("{tag}.gbxmodel"),
                    "-S".into(),
                    "collision_model".into(),
                    format!("{tag}.model_collision_geometry"),
                    "-S".into(),
                    "bounding_radius".into(),
                    format!("{:.8}", model.radius + 0.01),
                    format!("{tag}.scenery"),
                ],
                workspace,
                "custom-scenery",
                24,
            )?;
        }
        Ok(())
    }
    pub fn verify_sources(&self) -> Result<()> {
        for (path, sha) in &self.sources {
            crate::reject_links(path)?;
            if &maps::hash_file(path)? != sha {
                return invalid("Imported OBJ source changed during compilation; build rejected");
            }
        }
        Ok(())
    }
    pub fn inspect_cache(&self, inspection: &maps::MapInspection, output: &Path) -> Result<Vec<serde_json::Value>> {
        if self.models.is_empty() {
            return Ok(vec![]);
        }
        let (_, bytes, hash) = maps::read_cache_snapshot(output)?;
        if hash != inspection.sha256 {
            return invalid("Compiled content changed during custom model verification");
        }
        let mut verified_art=BTreeMap::new();
        let visible=self.visible_shaders();
        let private=self.private_art()?;
        let impact_paths=private.keys().cloned().collect::<BTreeSet<_>>();
        for (path,model) in private {
            if !visible.contains(path.as_str()){continue}
            let find=|class:&str| inspection.tags.iter().find(|t| !t.external && t.class==class && t.path.replace('\\',"/").eq_ignore_ascii_case(&path));
            let bitmap=find("bitm").ok_or_else(||fail("Compiled scenery is missing its saved texture"))?;
            let texture=crate::bitmap_preview::validate_scenery_art(&bytes,&inspection.header,
                bitmap.data_offset.ok_or_else(||fail("Missing scenery bitmap data"))?,
                model.artwork_header.as_ref().ok_or_else(||fail("Missing scenery texture header"))?,
                model.expected_mesh.artwork_sha256.as_deref().ok_or_else(||fail("Missing scenery texture identity"))?)?;
            let shader=find("soso").ok_or_else(||fail("Compiled scenery is missing its model shader"))?;
            if !shader.shader_preview.as_ref().is_some_and(|preview|
                preview.alpha_test && !preview.two_sided && preview.uv_scale==[1.0,1.0]) {
                return invalid("The saved model material changed its transparency, visible sides or texture scale during compilation");
            }
            if !shader.fields.iter().any(|f|f.key=="shader-base-bitmap" && f.value.as_u64()==Some(u64::from(bitmap.id))) {
                return invalid("The compiled scenery shader does not use its saved texture");
            }
            let detail=model.expected_mesh.artwork_detail_repeat;
            let (detail_id,detail_image)=if let Some((digest,header))=&model.detail {
                let target=format!("{path}_detail");
                let tag=inspection.tags.iter().find(|t|!t.external&&t.class=="bitm"&&t.path.replace('\\',"/").eq_ignore_ascii_case(&target))
                    .ok_or_else(||fail("Compiled scenery lost its detail bitmap"))?;
                let image=crate::bitmap_preview::validate_scenery_art(&bytes,&inspection.header,
                    tag.data_offset.ok_or_else(||fail("Missing detail image data"))?,header,digest)?;
                (tag.id,Some(image))
            }else{(bitmap.id,None)};
            if let Some(scale)=detail {
                if !shader.fields.iter().any(|f|f.key=="shader-primary-detail-bitmap" && f.value.as_u64()==Some(u64::from(detail_id)))
                    || !shader.shader_preview.as_ref().is_some_and(|p|p.detail_scales[0]==scale && p.detail_v_scale==1.) {
                    return invalid("The compiled detail texture or scale changed. Review the material before playing.");
                }
            }
            let impact=explicit_impact(&path);
            if let Some(expected)=impact {
                // Native Shader base, MaterialType (Invader shader.json, same revision as haloObj.ts).
                let offset=shader.data_offset.and_then(|at|at.checked_add(34))
                    .ok_or_else(||fail("Missing compiled scenery shader data"))?;
                if crate::binary::Reader(&bytes).u16(offset)?!=expected {
                    return invalid(format!("The compiled shader {path} lost its CE impact material. Rebuild with the selected material."));
                }
            }
            verified_art.insert(path.clone(),serde_json::json!({
                "detailRepeat":detail,"detailBitmapId":detail.map(|_|detail_id),"detailImage":detail_image,"verifiedShaderImpact":impact.map(|id|IMPACTS[id as usize]),
                "path":path,"shaderId":shader.id,"bitmapId":bitmap.id,"image":texture
            }));
        }
        let mut evidence = Vec::new();
        for model in &self.models {
            let tag = inspection
                .tags
                .iter()
                .find(|t| {
                    t.class == "scen" && t.path.replace('\\', "/").eq_ignore_ascii_case(&model.tag)
                })
                .ok_or_else(|| fail("Compiled cache omits custom scenery tag"))?;
            let (mesh, near_evidence) = if let Some(near) = &model.near {
                let (detailed, distant) = crate::render::gbxmodel_lod_pair(
                    &bytes, &inspection.header, &inspection.tags, tag.id, near.switch_pixels,
                )?;
                let fidelity = compare_render(&near.expected_mesh, &near.expected_materials, &detailed, &inspection.tags)?;
                (distant, Some(serde_json::json!({
                    "sourceSha256":near.source_sha256, "jmsSha256":near.jms_sha256,
                    "renderTriangles":detailed.indices.len()/3, "switchPixels":near.switch_pixels,
                    "fidelity":fidelity,
                })))
            } else {
                (crate::render::object_model_mesh(&bytes, &inspection.header, &inspection.tags, tag.id, 0)?.1, None)
            };
            let impact_id=match model.shader_paths.as_slice(){
                [path] if verified_art.contains_key(path)=>explicit_impact(path),
                _=>None,
            };
            // Match by surface position, since Tool may split or reorder polygons.
            let physical_ranges=model.physics.as_ref().map_or(&model.expected_materials,|p|&p.expected_materials);
            let mixed=model.shader_paths.len()>1 && physical_ranges.iter().any(|range|
                impact_paths.contains(&range.shader_path)&&explicit_impact(&range.shader_path).is_some());
            let mut compiled_impacts=crate::render::CollisionImpacts::default();
            let collision = crate::render::collision_with_impacts(
                &bytes,
                &inspection.header,
                &inspection.tags,
                tag.id,
                impact_id,
                mixed.then_some(&mut compiled_impacts),
            )?
            .ok_or_else(|| fail("Compiled custom scenery has no native collision"))?;
            if mesh.indices.len() / 3 != model.triangles || collision.indices.is_empty() {
                return invalid(
                    "Compiled custom render/collision geometry differs from imported source",
                );
            }
            let fidelity=compare_render(&model.expected_mesh,&model.expected_materials,&mesh,&inspection.tags)?;
            let collision_bounds=model.physics.as_ref().map_or(model.bounds,|p|p.bounds);
            for (actual,bounds) in [(&mesh,model.bounds),(&collision,collision_bounds)] {
                for k in 0..3 {
                    let lo = actual
                        .positions
                        .chunks_exact(3)
                        .map(|p| p[k])
                        .fold(f32::INFINITY, f32::min);
                    let hi = actual
                        .positions
                        .chunks_exact(3)
                        .map(|p| p[k])
                        .fold(f32::NEG_INFINITY, f32::max);
                    if (lo - bounds[0][k]).abs() > 0.002
                        || (hi - bounds[1][k]).abs() > 0.002
                    {
                        return invalid("Compiled custom model/collision bounds do not match the authored transform");
                    }
                }
            }
            let placements = self.document.model_placements();
            let instances=verify_model_instances(placements,&model.tag,tag.id,&inspection.objects,T::CE)?;
            let mut row = serde_json::json!({"tag":model.tag,"sourceSha256":model.source_sha256,"jmsSha256":model.jms_sha256,"renderTriangles":mesh.indices.len()/3,"collisionTriangles":collision.indices.len()/3,"bounds":model.bounds,"fidelity":fidelity});
            if let Some(origin)=&model.expected_mesh.transfer_origin {
                row["declaredTransferOrigin"]=serde_json::Value::String(origin.clone());
            }
            let artwork=model.shader_paths.iter().filter_map(|path|verified_art.get(path)).collect::<Vec<_>>();
            if let Some(&art)=artwork.first(){
                row["savedArtwork"]=art.clone();
                if artwork.len()>1 {
                    row["savedArtworkByShader"]=serde_json::json!(artwork);
                }
                row["cacheSha256"]=inspection.sha256.clone().into();
            }
            row["verifiedPlacements"]=instances.into();
            // Match staged_sources: absent a linked hull the base model JMS
            // supplies collision, even when a higher-detail visual model exists.
            let physical=model.physics.as_ref().map_or(&model.expected_mesh,|p|&p.expected_mesh);
            let mut checked_faces=0;
            let mut impact_counts=BTreeMap::<&str,usize>::new();
            let (samples,max_distance)=if mixed {
                let mut expected=vec![None;physical.indices.len()/3];
                for range in physical_ranges {
                    if !impact_paths.contains(&range.shader_path){continue}
                    let Some(id)=explicit_impact(&range.shader_path) else{continue};
                    let start=range.index_start/3;
                    let end=start+range.index_count/3;
                    expected.get_mut(start..end).ok_or_else(||fail("Invalid scenery material range"))?.fill(Some(id));
                    checked_faces+=end-start;
                    *impact_counts.entry(IMPACTS[id as usize]).or_default()+=end-start;
                }
                if checked_faces==0{return invalid("No physical faces use the selected scenery impact materials.");}
                crate::bsp_clearance::verify_scenery_impacts(physical,&collision,Some((&expected,&compiled_impacts.triangles)))?
            }else{
                crate::bsp_clearance::verify_scenery_collision(physical,&collision)?
            };
            row["physics"]=match &model.physics {
                Some(hull)=>serde_json::to_value(hull)?,
                None=>serde_json::json!({"jmsSha256":model.jms_sha256}),
            };
            if mixed {
                row["physics"]["verifiedImpactTriangles"]=checked_faces.into();
                row["physics"]["compiledSurfaceMaterials"]=serde_json::json!(compiled_impacts.partitions);
                row["physics"]["verifiedSourceTrianglesByImpact"]=serde_json::json!(impact_counts);
            }
            if let Some(id)=impact_id{
                row["physics"]["verifiedImpactMaterial"]=IMPACTS[id as usize].into();
            }
            row["physics"]["linked"]=model.physics.is_some().into();
            row["physics"]["sourceTriangles"]=(physical.indices.len()/3).into();
            row["physics"]["surfaceSamples"]=samples.into();
            row["physics"]["maxSurfaceDistance"]=max_distance.into();
            if let Some(near) = near_evidence { row["near"] = near; }
            evidence.push(row);
        }
        Ok(evidence)
    }
    pub fn verify_cache(&self, inspection: &maps::MapInspection, output: &Path) -> Result<()> {
        let evidence=self.inspect_cache(inspection,output)?;
        if evidence.is_empty(){return Ok(());}
        project::atomic_write(
            &output
                .parent()
                .unwrap()
                .join("custom-model-verification.json"),
            &serde_json::to_vec_pretty(&evidence)?,
            false,
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod ce_tests {
    use super::*;
    mod lod_tests { include!("model_lod_tests.rs"); }
    const WEDGE: &str = include_str!("../tests/fixtures/static_wedge.obj");


    #[test]
    #[ignore = "Requires the guarded workspace, Blender 5.2, H1A Tool and Invader"]
    fn owned_ce_static_formats() -> Result<()> {
        use crate::{asset_sources, build::Toolchain, library::Library};
        use std::sync::atomic::AtomicBool;
        let dir = |key: &str| PathBuf::from(std::env::var_os(key).expect(key));
        let tools=Toolchain{h1a_directory:Some(dir("SPARK_DIRECT_PLAY_HEK")), ..Default::default()};
        let temp=tempfile::tempdir_in(dir("SPARK_GENERATED_ROOT"))?;
        let root=temp.path();
        let blender=dir("SPARK_GEOMETRY_BLENDER");
        let invader=dir("SPARK_CE_INVADER");
        let edit=invader.join("invader-edit.exe");
        let compiler=invader.join("invader-model.exe");
        let kit=crate::conversion::native_tool(&tools).unwrap();
        let script=root.join("export.py");
        fs::write(&script, r#"import bpy, pathlib
out = pathlib.Path.cwd()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.mesh.primitive_cube_add(size=3.048)
cube=bpy.context.object
cube.name="platform"
cube.data.materials.append(bpy.data.materials.new("metal2"))
bpy.ops.export_scene.gltf(filepath=str(out/'platform.glb'), export_format="GLB", export_animations=False)
bpy.ops.export_scene.gltf(filepath=str(out/'platform.gltf'), export_format="GLTF_SEPARATE", export_animations=False)
root=bpy.data.objects.new("frame",None)
bpy.context.collection.objects.link(root)
cube.parent=root
bpy.ops.export_scene.fbx(filepath=str(out/'platform.fbx'), object_types={'EMPTY','MESH'}, bake_anim=False, use_triangles=True, axis_up='Z',axis_forward='-Y')
"#)?;
        let runner=Runner{id:"static-formats",project:"formats",cancel:&AtomicBool::new(false),event:&|e|eprintln!("{}",e.message)};
        runner.run(&blender,&["--background","--factory-startup","--disable-autoexec","--threads","1","--python-exit-code","1","--python","export.py"].map(String::from),root,"export-fixture",10)?;
        let source=scene(root).source.unwrap();
        let mut previous=None;
        for ext in ["glb","gltf","fbx","jms"] {
            let file=root.join(format!("platform.{ext}"));
            let hash=maps::hash_file(&file)?;
            let workspace=root.join(ext);
            let library=workspace.join("lib");
            let lib=Library::workspace(&library)?;
            let id=lib.create("Static source model")?.id;
            let model=asset_sources::prepare(&library,&file,None,&tools,&id,|e|eprintln!("{}",e.message))?;
            let (mut p,asset,imported)=asset_sources::register(&lib,&id,model,false)?;
            assert_eq!(asset.triangles,12,"{ext}");
            assert!(imported.complete_uvs);
            assert_eq!(asset.materials,["metal2"]);
            if ext=="glb"{previous=Some(imported.mesh.positions.clone());}
            if ext=="gltf"{assert_eq!(Some(&imported.mesh.positions),previous.as_ref());}
            lib.save_explicit(&p,None)?;
            // Exercise a saved placement revision in the existing glTF pass.
            // Keep the GLB, FBX and JMS passes on ordinary kit materials.
            let (placed,material)=if ext=="gltf" {
                let mut dds=crate::bitmap_preview::dds_top_mip(8,4,"DXT1",&[7;16])?;
                dds[10]|=2;
                dds[28]=2;
                dds[108..112].copy_from_slice(&0x401008u32.to_le_bytes());
                dds.extend_from_slice(&[9;8]);
                let hash=crate::hex_bytes(Sha256::digest(&dds[128..]));
                let revision=asset_sources::revise_artwork(&asset.path,&asset.sha256,&crate::bitmap_preview::base64(&dds))?;
                let (mut changed,copy,_)=asset_sources::register(&lib,&id,revision,true)?;
                let placement=changed.scene.iter_mut().find(|row|row.asset_id.as_ref()==Some(&asset.id)).unwrap();
                placement.asset_id=Some(copy.id.clone());
                p=changed;
                (copy.id,format!("{ART_ROOT}gs_{}_art",&hash[..32]))
            }else{(asset.id.clone(),"objects/metal".to_owned())};
            // Compile the saved binding. Reapplying it after reopen would conceal a lost edit.
            p.ce_scenery_materials.insert(placed.clone(),[("metal2".into(),material.clone())].into());
            lib.save_explicit(&p,None)?;
            drop(lib);
            p=Library::workspace(&library)?.get(&id)?;
            assert_eq!(p.ce_scenery_materials[&placed]["metal2"],material);
            assert!(p.scene.iter().any(|row|row.asset_id.as_ref()==Some(&placed)));
            assert_eq!(maps::hash_file(&asset.path)?,asset.sha256);
            p.source=Some(source.clone());
            let plan=plan_ce(&p)?;
            let stage=workspace.join("tags");
            fs::create_dir_all(stage.join("objects"))?;
            plan.export(&workspace)?;
            let model=&plan.models[0];
            for (axis,min) in model.bounds[0].iter().enumerate() {
                assert!((min+0.5).abs()<0.00001 && (model.bounds[1][axis]-0.5).abs()<0.00001,"{ext} {:?}",model.bounds);
            }
            if ext=="glb"{
                // The next native JMS input has its own authored material slot.
                fs::write(root.join("platform.jms"),model.jms.replace("\nmetal\n","\nmetal2\n"))?;
            }
            let query = |args:&[&str]| {
                let mut flags=vec!["-t".into(),"tags".into()];
                flags.extend(args.iter().map(|s|s.to_string()));
                runner.run(&edit,&flags,&workspace,"custom-model",25)
            };
            query(&["-N","objects/metal.shader_model"])?;
            let prefix=crate::forge_build::halo_tool_prefix(Some("h1aEk"),&workspace,&stage)?;
            plan.compile(&workspace,&kit,&prefix,&edit,Some(&compiler),&runner)?;
            plan.verify_sources()?;
            let shader=query(&["-G","shaders[0].shader",&format!("{}.gbxmodel",model.tag)])?;
            assert_eq!(shader.trim().replace('\\',"/"),format!("{material}.shader_model"));
            if ext=="gltf" {
                let bitmap=format!("{material}.bitmap");
                assert_eq!(query(&["-V",&bitmap])?.trim(),"matched");
                let values=query(&["-G","bitmap_data[0].width","-G","bitmap_data[0].height","-G","bitmap_data[0].mipmap_count",&bitmap])?;
                assert_eq!(values.lines().collect::<Vec<_>>(),["8","4","1"]);
            }
            let surfaces=query(&["-C","nodes[0].bsps[0].surfaces",&format!("{}.model_collision_geometry",model.tag)])?;
            assert_eq!(surfaces.trim(),"6");
            assert_eq!(maps::hash_file(&file)?,hash);
            eprintln!("CE format passed {ext} {hash} 12 triangles, 6 surfaces, bounds {:?}",model.bounds);
        }
        Ok(())
    }

    fn scene(root: &Path) -> Project {
        let mut p = Project::new("CE custom scenery");
        p.source = Some(project::Source {
            original_path: root.join("base.map"), preserved_path: root.join("base.map"),
            sha256: "a".repeat(64), cache_version: 609, engine: "Custom Edition".into(),
            scenario_path: "levels/test".into(), archive: None, resource_directory: None,
            resource_sha256: Default::default(), audio_resources: None,
        });
        let path = root.join("wedge.obj");
        fs::write(&path, WEDGE).unwrap();
        let imported = assets::parse_obj(WEDGE).unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        p.ce_scenery_materials.insert(id.clone(), [(imported.materials[0].clone(), "objects/metal".into())].into());
        p.assets.push(Asset {
            id: id.clone(), name: "Wedge".into(), kind: "obj".into(),
            sha256: maps::hash_file(&path).unwrap(), path, vertices: imported.mesh.positions.len() / 3,
            triangles: 8, has_uvs: true, materials: imported.materials,
        });
        p.scene.push(maps::SceneObject {
            id: format!("asset-{}", uuid::Uuid::new_v4()), name: "Wedge".into(), kind: "Workshop mesh".into(),
            asset_id: Some(id), position: [1., 2., 3.], rotation: [std::f32::consts::FRAC_PI_2, 0., 0.],
            scale: [2., 1., 0.5], visible: true, tag_id: None, source_offset: None,
            rotation_offset: None, source_model: None,
        });
        p
    }

    #[test]
    fn linked_collision_keeps_separate_transformed_physics_and_hash() -> Result<()> {
        let temp=tempfile::tempdir()?;
        let mut p=scene(temp.path());
        let hull=WEDGE.replace("example_tutorial_metal_floor","collision").replace("v 2 ","v 1 ");
        let mut source=format!("{}\n# spark-collision-v1\n",WEDGE.trim_end());
        for line in hull.lines() { writeln!(source,"#|{line}").unwrap(); }
        assert_eq!(assets::parse_obj(&source)?.mesh.linked_collision_bounds,Some([[0.;3],[1.;3]]));
        let split=source.replacen("f 1/1 5/2", "usemtl glass\nf 1/1 5/2", 1);
        assert!(assets::parse_obj(&split).is_err());
        let parsed=assets::parse_obj(&split.replace("#|usemtl collision","#|usemtl collision_ice"))?;
        assert_eq!(parsed.materials.len(),2);
        assert_eq!(parsed.collision.unwrap().materials,["collision_ice"]);
        let path=&p.assets[0].path;
        fs::write(path,&source)?;
        let hash=maps::hash_file(path)?;
        p.assets[0].sha256=hash;
        let preview=source_collision(&p,&p.assets[0].id,&p.assets[0].sha256,[1.;3],[0.;3])?;
        assert!(preview.linked);
        assert_eq!(preview.positions,assets::parse_obj(&hull)?.mesh.positions);
        let plan=plan_ce(&p)?;
        let model=&plan.models[0];
        let physics=model.physics.as_ref().unwrap();
        assert_ne!(physics.bounds,model.bounds);
        assert_ne!(physics.jms_sha256,model.jms_sha256);
        assert_eq!(model.staged_sources()[0].2,physics.jms);
        assert_eq!(model.staged_sources()[1].2,model.jms);
        assert!(assets::parse_obj(&source.replace("#|v ","v ")).is_err());
        assert!(assets::parse_obj(&format!("{source}#|# spark-collision-v1\n")).is_err());
        Ok(())
    }

    #[test]
    fn detailed_surface_requires_a_separate_small_collision_shape() -> Result<()> {
        let temp=tempfile::tempdir()?;
        let mut p=scene(temp.path());
        let mut source=String::from("usemtl example_tutorial_metal_floor\nvt 0 0\nvt 1 0\nvt 0 1\n");
        for i in 0..4097 {
            let x=(i%65) as f32/10.;
            let y=(i/65) as f32/10.;
            let v=3*i+1;
            writeln!(source,"v {x} {y} 0\nv {} {y} 0\nv {x} {} 0\nf {v}/1 {}/2 {}/3",x+0.05,y+0.05,v+1,v+2).unwrap();
        }
        let asset=&mut p.assets[0];
        asset.triangles=4097;
        asset.vertices=4097*3;
        fs::write(&asset.path,&source)?;
        asset.sha256=maps::hash_file(&asset.path)?;
        assert!(plan_ce(&p).err().unwrap().to_string().contains("Collision exceeds"));
        source.push_str(assets::COLLISION_MARKER);
        for line in WEDGE.replace("example_tutorial_metal_floor","collision").lines() {
            writeln!(source,"#|{line}").unwrap();
        }
        let asset=&mut p.assets[0];
        fs::write(&asset.path,&source)?;
        asset.sha256=maps::hash_file(&asset.path)?;
        let plan=plan_ce(&p)?;
        assert_eq!(plan.models[0].triangles,4097);
        assert!(plan.models[0].physics.is_some());
        Ok(())
    }

    #[test]
    fn ce_shared_shader_preserves_separate_face_ranges() {
        let temp = tempfile::tempdir().unwrap();
        let mut project = scene(temp.path());
        let source = WEDGE.replace("f 1/1 5/2", "usemtl sides\nf 1/1 5/2")
            .replace("f 2/1 3/2", "usemtl back\nf 2/1 3/2");
        let parsed = assets::parse_obj(&source).unwrap();
        let asset = &mut project.assets[0];
        fs::write(&asset.path, &source).unwrap();
        asset.sha256 = maps::hash_file(&asset.path).unwrap();
        asset.vertices = parsed.mesh.positions.len() / 3;
        asset.materials = parsed.materials;
        let paths = project.ce_scenery_materials.get_mut(&asset.id).unwrap();
        paths.insert("sides".into(), "objects/rock".into());
        paths.insert("back".into(), "objects/metal".into());
        let plan = plan_ce(&project).unwrap();
        let model = &plan.models[0];
        assert_eq!(model.shader_paths.len(), 2);
        assert_eq!(model.jms.matches("\nmetal\n<none>").count(), 1);
        let ranges = model.expected_materials.iter().map(|part|
            (part.index_start, part.index_count, part.shader_path.as_str())).collect::<Vec<_>>();
        assert_eq!(ranges, [(0, 6, "objects/metal"), (6, 6, "objects/rock"), (12, 12, "objects/metal")]);
        let lines = model.jms.lines().rev().take(24).collect::<Vec<_>>();
        for (face, part) in lines.chunks_exact(3).enumerate() {
            assert_eq!(part[1], if (4..6).contains(&face) { "1" } else { "0" });
        }
    }

    #[test]
    fn ce_preflight_counts_baked_variants_without_opening_sources() {
        let temp = tempfile::tempdir().unwrap();
        let mut p = scene(temp.path());
        let mut row = p.scene[0].clone();
        p.assets[0].path = temp.path().join("not-on-disk.obj");
        p.scene.clear();
        for i in 0..128 {
            row.id = uuid::Uuid::new_v4().to_string();
            row.position[0] = i as f32;
            row.scale[0] = 1. + (i % 64) as f32 / 128.;
            p.scene.push(row.clone());
        }
        validate_ce(&p).unwrap();
        p.scene[127].rotation[2] += 0.25;
        assert!(validate_ce(&p).unwrap_err().to_string().contains("64 custom scenery"));
        p.scene[127].rotation = row.rotation;
        validate_ce(&p).unwrap();
    }

    #[test]
    fn instance_matching_handles_full_build_and_missing_rows() {
        let mut chain = [1u128;128];
        for (i,mask) in chain.iter_mut().take(127).enumerate() {
            *mask = 3u128 << i;
        }
        assert_eq!(unmatched_instance(&chain), None);
        assert_eq!(unmatched_instance(&[u128::MAX;128]), None);
        assert_eq!(unmatched_instance(&[u128::MAX >> 1;128]), Some(127));
    }

    #[test]
    fn ce_bakes_yaw_and_scale_and_counts_coincident_placements_once_each() {
        let temp = tempfile::tempdir().unwrap();
        let mut p = scene(temp.path());
        let mut duplicate = p.scene[0].clone();
        duplicate.id = uuid::Uuid::new_v4().to_string();
        p.scene.push(duplicate);
        let plan = plan_ce(&p).unwrap();
        assert_eq!((plan.models.len(), plan.document.len()), (1, 2));
        let model = &plan.models[0];
        assert!((model.bounds[1][1] - 4.).abs() < 0.0001);
        assert!((model.bounds[1][2] - 0.5).abs() < 0.0001);
        assert_eq!(plan.document[0].rotation, [0.; 3]);
        plan.shader_dependencies(["objects/metal.shader_model"]).unwrap();
        let inventory = |paths: &[&str]| crate::native_staging::Inventory {
            files: paths.iter().map(|path| crate::native_staging::File {
                path: path.to_string(), bytes: 1,
            }).collect(),
            bytes: paths.len() as u64,
        };
        let all = inventory(&["Objects\\Metal.shader_model", "other/metal.shader_environment"]);
        let roots = plan.ce_shader_roots(&all).unwrap();
        assert_eq!(roots.len(), 1);
        assert_eq!(roots[0].tag_path, "objects/metal");
        assert_eq!(roots[0].tag_class, "shader_model");
        assert!(plan.ce_shader_roots(&inventory(&["other/metal.shader_model"])).is_err());
        assert!(plan.ce_shader_roots(&inventory(&["objects/metal.shader_model", "objects/metal.shader_environment"])).is_err());
        assert!(plan.shader_dependencies(["objects/metal.shader_model", "other/metal.shader_environment"]).is_err());
        let mut rows = p.scene.clone();
        for row in &mut rows {
            row.kind = "Scenery".into();
            row.tag_id = Some(42);
            row.rotation = [0.; 3];
        }
        for ce in [true,false] {
            let verify = |rows: &[maps::SceneObject]| verify_model_instances(&plan.document, &model.tag, 42, rows,ce);
            assert_eq!(verify(&rows).unwrap(),2);
            assert!(verify(&rows[..1]).is_err());
            let mut extra=rows.clone();
            extra.push(rows[0].clone());
            assert!(verify(&extra).is_err());
            let mut rotated=rows.clone();
            rotated[1].rotation[2]=0.1;
            assert!(verify(&rotated).is_err());
            let mut close=plan.document.clone();
            let mut reordered=rows.clone();
            let tolerance=if ce {0.0002} else {0.001};
            close[1].position[0]+=tolerance*1.5;
            reordered[0].position[0]+=tolerance*0.75;
            let check=|items:&[maps::SceneObject]|verify_model_instances(&close,&model.tag,42,items,ce);
            assert_eq!(check(&reordered).unwrap(),2);
            reordered.reverse();
            assert_eq!(check(&reordered).unwrap(),2);
            assert!(check(&rows).is_err());
        }
        p.scene[1].scale[0] = 1.;
        assert_eq!(plan_ce(&p).unwrap().models.len(), 2);
    }

    #[test]
    fn ce_tiled_render_uses_the_model_folder_and_preserves_unwrapped_uvs() {
        let temp = tempfile::tempdir().unwrap();
        let mut p = scene(temp.path());
        assert!(!plan_ce(&p).unwrap().needs_invader_model());
        let tiled = WEDGE.replace("vt 1 0", "vt 192 0")
            .replace("vt 1 1", "vt 192 232").replace("vt 0 1", "vt 0 232");
        let mut asset = p.assets[0].clone();
        asset.id = uuid::Uuid::new_v4().to_string();
        asset.path = temp.path().join("tiled.obj");
        fs::write(&asset.path, tiled).unwrap();
        asset.sha256 = maps::hash_file(&asset.path).unwrap();
        let mut instance = p.scene[0].clone();
        instance.id = uuid::Uuid::new_v4().to_string();
        instance.asset_id = Some(asset.id.clone());
        let bindings = p.ce_scenery_materials[&p.assets[0].id].clone();
        p.ce_scenery_materials.insert(asset.id.clone(), bindings);
        p.assets.push(asset);
        p.scene.push(instance);
        let plan = plan_ce(&p).unwrap();
        assert!(plan.needs_invader_model());
        assert!(!Plan::<Vec<ForgePlacement>>::invader_render(&plan.models[0]));
        let model = &plan.models[1];
        assert!(Plan::<Vec<ForgePlacement>>::invader_render(model));
        assert!(!Plan::<QuickForgeDocument>::invader_render(model));
        assert!(model.expected_mesh.uvs.chunks_exact(2).any(|uv| uv == [192., -231.]));
        let job = temp.path().join("job");
        plan.export(&job).unwrap();
        let folder = model.tag.rsplit_once('/').unwrap().0;
        assert_eq!(model.invader_render_args(&job).unwrap(),
            ["-T", "gbxmodel", "-d", "data", "-t", "tags", folder]);
        let root = job.join("data").join(folder);
        fs::write(root.join("models/extra.jms"), WEDGE).unwrap();
        assert!(model.invader_render_args(&job).is_err());
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "requires the guarded workspace, SPARK_DIRECT_PLAY_HEK and SPARK_CE_INVADER"]
    fn owned_ce_tiled_render_and_collision() {
        compile_wedge(true);
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "requires the guarded workspace, SPARK_DIRECT_PLAY_HEK and SPARK_CE_INVADER"]
    fn owned_ce_long_shader_and_linked_collision() {
        compile_wedge(false);
    }

    #[cfg(windows)]
    fn compile_wedge(tiled: bool) {
        use std::sync::atomic::AtomicBool;
        let dir = |key: &str| PathBuf::from(std::env::var_os(key).expect(key));
        let invader = dir("SPARK_CE_INVADER");
        let edit = invader.join("invader-edit.exe");
        let compiler = invader.join("invader-model.exe");
        let tool = dir("SPARK_DIRECT_PLAY_HEK").join("tool.exe");
        let temp = tempfile::tempdir_in(dir("SPARK_GENERATED_ROOT")).unwrap();
        let root = temp.path();
        let mut p = scene(root);
        let dds = crate::bitmap_preview::dds_top_mip(8, 4, "DXT1", &[7; 16]).unwrap();
        let hash = crate::hex_bytes(Sha256::digest(&dds[128..]));
        let shader_name = format!("gs_{}_art_6", &hash[..32]);
        let path = if tiled { "objects/metal2".to_owned() } else { format!("{ART_ROOT}{shader_name}") };
        *p.ce_scenery_materials.get_mut(&p.assets[0].id).unwrap().values_mut().next().unwrap() = path.clone();
        let obj = WEDGE.replace("vt 1 0", "vt 192 0")
            .replace("vt 1 1", "vt 192 232").replace("vt 0 1", "vt 0 232");
        let hull = WEDGE.replace("example_tutorial_metal_floor", "collision")
            .replacen("f 1/1 5/2", "usemtl collision_ice\nf 1/1 5/2", 1);
        let mut linked = format!("{}\n# spark-collision-v1\n", WEDGE.trim_end());
        for line in hull.lines() { writeln!(linked, "#|{line}").unwrap(); }
        let source = if tiled { obj } else {
            format!("# spark-dds-v1 {hash}\n#:{}\n# end-spark-dds\n{linked}", crate::bitmap_preview::base64(&dds))
        };
        fs::write(&p.assets[0].path, source).unwrap();
        p.assets[0].sha256 = maps::hash_file(&p.assets[0].path).unwrap();
        let plan = plan_ce(&p).unwrap();
        let stage = root.join("tags");
        fs::create_dir_all(stage.join("objects")).unwrap();
        plan.export(root).unwrap();
        let runner = Runner {
            id: "tiled-render", project: &p.id, cancel: &AtomicBool::new(false),
            event: &|event| eprintln!("{}", event.message),
        };
        let query = |args: &[&str]| {
            let mut flags = vec!["-t".into(), "tags".into()];
            flags.extend(args.iter().map(|s| s.to_string()));
            runner.run(&edit, &flags, root, "custom-model", 25).unwrap()
        };
        let expected_shader = format!("{path}.shader_model");
        if tiled { query(&["-N", &expected_shader]); }
        let prefix = crate::forge_build::halo_tool_prefix(Some("h1aEk"), root, &stage).unwrap();
        plan.compile(root, &tool, &prefix, &edit, Some(&compiler), &runner).unwrap();
        plan.verify_sources().unwrap();
        let model = &plan.models[0];
        let name = format!("{}.gbxmodel", model.tag);
        let shader = query(&["-G", "shaders[0].shader", &name]);
        assert_eq!(shader.trim().replace('\\', "/"), expected_shader);
        let raw = query(&["-G", "base_map_u_scale", "-G", "base_map_v_scale",
            "-G", "geometries[0].parts[0].uncompressed_vertices[*].texture_coords", &name]);
        let mut lines = raw.lines();
        let u = lines.next().unwrap().parse::<f32>().unwrap();
        let v = lines.next().unwrap().parse::<f32>().unwrap();
        assert_eq!([u, v], if tiled { [192., 231.] } else { [1., 1.] });
        let restored: Vec<_> = lines.map(|line| {
            let (x, y) = line.split_once(',').unwrap();
            [x.parse::<f32>().unwrap() * u, y.parse::<f32>().unwrap() * v]
        }).collect();
        // invader-edit prints six decimals before the per-axis scales are restored.
        // Final cache comparisons still use the unrounded vertex data and UV_EPS.
        let matches = |a: &[f32], b: &[f32]| (a[0]-b[0]).abs() < 0.0002 && (a[1]-b[1]).abs() < 0.0002;
        let expected = model.expected_mesh.uvs.chunks_exact(2);
        assert!(expected.clone().all(|pair| restored.iter().any(|uv| matches(uv, pair))));
        assert!(restored.iter().all(|uv| expected.clone().any(|pair| matches(uv, pair))));
        let collision = format!("{}.model_collision_geometry", model.tag);
        if !tiled {
            let fields = query(&["-G", "materials[*].name", "-G", "materials[*].material_type", &collision]);
            eprintln!("impact fields {fields:?}");
            assert_eq!(fields, format!("{}\ngs_collision_art_31\nmetal_thin\nice", &shader_name[..31]));
        }
        let surfaces = query(&["-C", "nodes[0].bsps[0].surfaces", &collision]);
        assert!(surfaces.trim().parse::<usize>().unwrap() >= 5);
        eprintln!("CE native model {path} {u} × {v}, {} UV pairs, {} collision surfaces, compiler {}",
            restored.len(), surfaces.trim(), maps::hash_file(&compiler).unwrap());
    }

    #[test]
    fn ce_tiled_render_preserves_numbered_shaders_and_rejects_modified_collision_source() {
        let temp = tempfile::tempdir().unwrap();
        let mut p = scene(temp.path());
        fs::write(&p.assets[0].path, WEDGE.replace("vt 0 1", "vt 0 232")).unwrap();
        p.assets[0].sha256 = maps::hash_file(&p.assets[0].path).unwrap();
        *p.ce_scenery_materials.get_mut(&p.assets[0].id).unwrap().values_mut().next().unwrap() = "objects/metal2".into();
        let plan = plan_ce(&p).unwrap();
        assert!(plan.needs_invader_model());
        let job = temp.path().join("job");
        plan.export(&job).unwrap();
        let model = &plan.models[0];
        assert!(model.jms.contains("\nmetal2 0\n<none>"));
        model.invader_render_args(&job).unwrap();
        let folder = model.tag.rsplit_once('/').unwrap().0;
        fs::write(job.join("data").join(folder).join("physics/base superhigh.jms"), b"changed").unwrap();
        assert!(model.invader_render_args(&job).is_err());
    }

    #[test]
    fn ce_requires_new_workshop_rows_exact_bindings_and_pinned_bytes() {
        let temp = tempfile::tempdir().unwrap();
        let mut p = scene(temp.path());
        p.scene[0].source_offset = Some(12);
        assert!(validate_ce(&p).is_err());
        p.scene[0].source_offset = None;
        p.scene[0].visible = false;
        assert!(validate_ce(&p).is_err());
        p.scene[0].visible = true;
        let bindings = p.ce_scenery_materials.clone();
        p.ce_scenery_materials.insert(p.assets[0].id.clone(), [("wrong".into(), "objects/metal".into())].into());
        assert!(validate_ce(&p).is_err());
        p.ce_scenery_materials = bindings;
        let plan = plan_ce(&p).unwrap();
        fs::write(&p.assets[0].path, b"changed").unwrap();
        validate_ce(&p).unwrap();
        assert!(plan_ce(&p).is_err());
        assert!(plan.verify_sources().is_err());
    }
}
