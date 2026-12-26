//! Static glTF geometry. Only the caller can resolve a separate binary buffer.
use crate::{invalid, Result, SparkError};
use base64::{engine::general_purpose::STANDARD, Engine};
use gltf::{
    accessor::{DataType, Dimensions},
    mesh::{Mode, Semantic},
    Document,
};
use std::{
    collections::{HashMap, HashSet},
    fmt::Write,
};

const MAX_BYTES: usize = 64 * 1024 * 1024;
const MAX_VERTICES: usize = 1_000_000;
const MAX_INDICES: usize = 6_000_000;
const MAX_NODES: usize = 16_384;
const MAX_PARTS: usize = 8192;

fn bad(message: &str) -> SparkError {
    SparkError::Invalid(format!("glTF: {message}"))
}

// Bound the container before handing the JSON to the typed glTF parser. The
// binary chunk stays borrowed and padding is never visible to an accessor.
fn chunks(bytes: &[u8]) -> Result<(&[u8], Option<&[u8]>)> {
    if bytes.is_empty() || bytes.len() > MAX_BYTES {
        return invalid("Choose a nonempty GLB or glTF file up to 64 MiB");
    }
    if !bytes.starts_with(b"glTF") {
        return Ok((bytes, None));
    }
    let word = |at: usize| -> Result<usize> {
        let raw = bytes
            .get(at..at + 4)
            .and_then(|v| v.try_into().ok())
            .ok_or_else(|| bad("truncated GLB header"))?;
        Ok(u32::from_le_bytes(raw) as usize)
    };
    if word(4)? != 2 || word(8)? != bytes.len() {
        return invalid("Expected a complete GLB version 2 file");
    }
    let chunk = |at: usize, kind: &[u8]| -> Result<&[u8]> {
        let size = word(at)?;
        if bytes.get(at + 4..at + 8) != Some(kind) || size % 4 != 0 {
            return invalid("Invalid GLB chunk type or alignment");
        }
        bytes
            .get(at + 8..)
            .and_then(|v| v.get(..size))
            .ok_or_else(|| bad("truncated GLB chunk"))
    };
    let json = chunk(12, b"JSON")?;
    let next = 20 + json.len();
    if next == bytes.len() {
        return Ok((json, None));
    }
    let bin = chunk(next, b"BIN\0")?;
    if next + 8 + bin.len() != bytes.len() {
        return invalid("Unexpected data after the GLB binary buffer");
    }
    Ok((json, Some(bin)))
}

fn document(json: &[u8]) -> Result<Document> {
    // Bound JSON structure independently of large inline base64 strings.
    if json
        .iter()
        .filter(|&&c| matches!(c, b'{' | b'[' | b',' | b':'))
        .take(262145)
        .count()
        > 262144
    {
        return invalid("glTF metadata is too complex. Export a smaller static scene");
    }
    let raw: serde_json::Value = serde_json::from_slice(json).map_err(|_| bad("invalid scene JSON"))?;
    // gltf-json 1.4 narrows unsigned index values to u32 during deserialization.
    // Reject overflows before a malicious reference can wrap to a valid slot.
    fn oversized(value: &serde_json::Value) -> bool {
        match value {
            serde_json::Value::Array(items) => items.iter().any(oversized),
            serde_json::Value::Object(map) => map.values().any(oversized),
            _ => value.as_u64().is_some_and(|n| n > u32::MAX as u64),
        }
    }
    if oversized(&raw) {
        return invalid("glTF integer exceeds the supported 32-bit range");
    }
    if raw["asset"]["version"] != "2.0" || raw["asset"].get("minVersion").is_some_and(|v| v != "2.0") {
        return invalid("Export glTF 2.0 geometry");
    }
    // The names/utils build discards extension payloads. Refuse geometry
    // extensions before that happens, even if an exporter omitted extensionsUsed.
    for table in ["bufferViews", "nodes", "meshes"] {
        for row in raw[table].as_array().into_iter().flatten() {
            if row.get("extensions").is_some_and(|ext| {
                ext.get("EXT_meshopt_compression").is_some()
                    || ext.get("KHR_meshopt_compression").is_some()
                    || ext.get("EXT_mesh_gpu_instancing").is_some()
            }) || row["primitives"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|p| p["extensions"].get("KHR_draco_mesh_compression").is_some())
            {
                return invalid("Export uncompressed glTF geometry with instances applied");
            }
        }
    }
    for image in raw["images"].as_array().into_iter().flatten() {
        match (image.get("uri"), image.get("bufferView")) {
            (Some(uri), None) if uri.as_str().is_some_and(|s| s.starts_with("data:")) => (),
            (None, Some(_)) if image["mimeType"].is_string() => (),
            _ => return invalid("Embed or remove external images before importing glTF"),
        }
    }
    for node in raw["nodes"].as_array().into_iter().flatten() {
        if node.get("matrix").is_some()
            && ["rotation", "translation", "scale"]
                .iter()
                .any(|k| node.get(*k).is_some())
            || node.get("skin").is_some()
            || node.get("weights").is_some()
        {
            return invalid("Bake each glTF node to one static transform");
        }
        if let Some(rotation) = node["rotation"].as_array() {
            let norm: f64 = rotation.iter().filter_map(|v| v.as_f64()).map(|v| v * v).sum();
            if (norm - 1.).abs() > 0.001 {
                return invalid("Normalize glTF rotation quaternions before exporting");
            }
        }
    }
    for accessor in raw["accessors"].as_array().into_iter().flatten() {
        for key in ["min", "max"] {
            if let Some(bounds) = accessor.get(key) {
                if !bounds
                    .as_array()
                    .is_some_and(|a| a.len() <= 16 && a.iter().all(|v| v.is_number()))
                {
                    return invalid("Invalid glTF accessor bounds");
                }
            }
        }
    }
    let root: gltf::json::Root = serde_json::from_value(raw).map_err(|_| bad("invalid scene fields"))?;
    if root.nodes.len() > MAX_NODES || root.meshes.len() > MAX_PARTS || root.buffers.len() > 256 {
        return invalid("glTF has too many nodes, meshes or buffers");
    }
    if !root.animations.is_empty() || !root.skins.is_empty() {
        return invalid("Bake animation and skinning into a static mesh before importing");
    }
    if !root.extensions_required.is_empty()
        || root.extensions_used.iter().any(|s| {
            matches!(
                s.as_str(),
                "KHR_draco_mesh_compression"
                    | "EXT_meshopt_compression"
                    | "KHR_meshopt_compression"
                    | "EXT_mesh_gpu_instancing"
            )
        })
    {
        return invalid("Export uncompressed static geometry without required glTF extensions");
    }
    for mesh in &root.meshes {
        for primitive in &mesh.primitives {
            if primitive.attributes.len() > 32
                || primitive
                    .attributes
                    .values()
                    .any(|a| a.value() >= root.accessors.len())
            {
                return invalid("glTF primitive references a missing vertex stream");
            }
        }
    }
    Document::from_json(root).map_err(|_| bad("invalid scene references or missing position bounds"))
}

fn buffers<'a>(
    doc: &Document,
    bin: Option<&'a [u8]>,
    mut resolve: impl FnMut(&str, usize) -> Result<Vec<u8>>,
) -> Result<Vec<std::borrow::Cow<'a, [u8]>>> {
    use std::borrow::Cow;
    let mut data = Vec::new();
    let mut total = 0;
    for buffer in doc.buffers() {
        let size = buffer.length();
        if size == 0 || size > MAX_BYTES - total {
            return invalid("glTF buffer data must fit within 64 MiB");
        }
        total += size;
        match buffer.source() {
            gltf::buffer::Source::Bin => {
                let bytes = bin
                    .filter(|b| buffer.index() == 0 && b.len() >= size && b.len() - size <= 3)
                    .ok_or_else(|| bad("missing or mismatched GLB binary buffer"))?;
                data.push(Cow::Borrowed(&bytes[..size]));
            }
            gltf::buffer::Source::Uri(uri) if !uri.starts_with("data:") => {
                let bytes = resolve(uri, size)?;
                if bytes.len() != size {
                    return invalid("The separate glTF buffer size differs from its declared byteLength");
                }
                data.push(Cow::Owned(bytes));
            }
            gltf::buffer::Source::Uri(uri) => {
                let encoded = uri
                    .strip_prefix("data:application/octet-stream;base64,")
                    .or_else(|| uri.strip_prefix("data:application/gltf-buffer;base64,"))
                    .ok_or_else(|| bad("embed all buffers as base64 data or export a GLB"))?;
                if encoded.len() != size.div_ceil(3) * 4 {
                    return invalid("glTF data URI length does not match its buffer");
                }
                let bytes = STANDARD
                    .decode(encoded)
                    .map_err(|_| bad("invalid base64 buffer"))?;
                if bytes.len() != size {
                    return invalid("glTF decoded buffer has the wrong size");
                }
                data.push(Cow::Owned(bytes));
            }
        }
    }
    for view in doc.views() {
        let len = view.buffer().length();
        if view.offset() > len
            || view.length() == 0
            || view.length() > len - view.offset()
            || view
                .stride()
                .is_some_and(|n| !(4..=252).contains(&n) || n % 4 != 0)
        {
            return invalid("Invalid glTF buffer view bounds or stride");
        }
    }
    // Check the entire strided span before the glTF utility iterators perform
    // any count arithmetic. Sparse expansion is intentionally unsupported.
    for a in doc.accessors() {
        let view = a
            .view()
            .ok_or_else(|| bad("expected dense vertex and index buffers"))?;
        let stride = view.stride().unwrap_or(a.size());
        let width = a.data_type().size();
        if a.sparse().is_some()
            || !(1..=MAX_INDICES).contains(&a.count())
            || a.offset() > view.length()
            || a.offset() % width != 0
            || view.offset() % width != 0
            || stride < a.size()
            || stride % width != 0
            || (a.count() - 1)
                .checked_mul(stride)
                .and_then(|n| n.checked_add(a.size()))
                .is_none_or(|n| n > view.length() - a.offset())
        {
            return invalid("Invalid or sparse glTF accessor. Export dense, aligned mesh data");
        }
    }
    Ok(data)
}

// Column-major, like glTF. Apply the up-axis rotation and unit conversion
// once, above the scene roots, so node translations are converted too.
type Matrix = [[f64; 4]; 4];
const UNIT: f64 = 1.0 / 3.048;
const WORLD: Matrix = [
    [UNIT, 0., 0., 0.],
    [0., 0., UNIT, 0.],
    [0., -UNIT, 0., 0.],
    [0., 0., 0., 1.],
];

fn compose(parent: Matrix, node: &gltf::Node<'_>) -> Result<Matrix> {
    let local = node.transform().matrix();
    if [local[0][3], local[1][3], local[2][3], local[3][3]] != [0., 0., 0., 1.] {
        return invalid("glTF nodes require affine transforms");
    }
    let world: Matrix = std::array::from_fn(|c| {
        std::array::from_fn(|r| (0..4).map(|i| parent[i][r] * f64::from(local[c][i])).sum())
    });
    if world.iter().flatten().any(|v| !v.is_finite()) {
        return invalid("Non-finite glTF scene transform");
    }
    Ok(world)
}

struct Part<'a> {
    primitive: gltf::mesh::Primitive<'a>,
    world: Matrix,
    count: usize,
    uv: bool,
    normal: bool,
}

fn geometry(doc: &Document) -> Result<Vec<Part<'_>>> {
    let nodes: Vec<_> = doc.nodes().collect();
    let mut parent = vec![false; nodes.len()];
    for node in &nodes {
        for child in node.children() {
            if std::mem::replace(&mut parent[child.index()], true) {
                return invalid("A glTF node has multiple parents. Export a tree of static instances");
            }
        }
    }
    // Iterative walk of all trees rejects cycles even in disconnected nodes.
    let mut stack: Vec<_> = (0..nodes.len()).filter(|&i| !parent[i]).collect();
    let mut visited = 0;
    while let Some(i) = stack.pop() {
        visited += 1;
        stack.extend(nodes[i].children().map(|n| n.index()));
    }
    if visited != nodes.len() {
        return invalid("Cycle in glTF node hierarchy");
    }
    for scene in doc.scenes() {
        let mut roots = HashSet::new();
        if scene
            .nodes()
            .any(|n| parent[n.index()] || !roots.insert(n.index()))
        {
            return invalid("Invalid or repeated glTF scene root");
        }
    }
    let scene = doc
        .default_scene()
        .or_else(|| doc.scenes().next())
        .ok_or_else(|| bad("export a scene with at least one static mesh"))?;
    let mut pending: Vec<_> = scene.nodes().map(|n| (n.index(), WORLD)).collect();
    pending.reverse();
    let mut parts = Vec::new();
    let (mut vertices, mut indices, mut minimum_bytes) = (0, 0, 0);
    while let Some((i, parent)) = pending.pop() {
        let node = &nodes[i];
        let world = compose(parent, node)?;
        let start = pending.len();
        pending.extend(node.children().map(|child| (child.index(), world)));
        pending[start..].reverse();
        let Some(mesh) = node.mesh() else { continue };
        if mesh.weights().is_some() {
            return invalid("Apply morph weights before exporting a static mesh");
        }
        for primitive in mesh.primitives() {
            if parts.len() >= MAX_PARTS || primitive.morph_targets().next().is_some() {
                return invalid("Export at most 8192 static primitives without morph targets");
            }
            let position = primitive
                .get(&Semantic::Positions)
                .ok_or_else(|| bad("missing vertex positions"))?;
            let count = position.count();
            if count > MAX_VERTICES - vertices {
                return invalid("Expanded glTF scene exceeds one million vertices");
            }
            vertices += count;
            let (mut normal, mut uv) = (false, false);
            for (kind, a) in primitive.attributes() {
                if a.count() != count {
                    return invalid("Mismatched glTF vertex attribute counts");
                }
                let valid = match kind {
                    Semantic::Positions | Semantic::Normals => {
                        normal |= kind == Semantic::Normals;
                        a.data_type() == DataType::F32
                            && a.dimensions() == Dimensions::Vec3
                            && !a.normalized()
                    }
                    Semantic::TexCoords(0) => {
                        uv = true;
                        a.dimensions() == Dimensions::Vec2
                            && matches!(
                                (a.data_type(), a.normalized()),
                                (DataType::F32, false) | (DataType::U8 | DataType::U16, true)
                            )
                    }
                    Semantic::Joints(_) | Semantic::Weights(_) => false,
                    _ => true,
                };
                if !valid {
                    return invalid(
                        "Export static float positions and normals with standard TEXCOORD_0 UVs",
                    );
                }
            }
            let corners = if let Some(a) = primitive.indices() {
                if a.dimensions() != Dimensions::Scalar
                    || a.normalized()
                    || !matches!(a.data_type(), DataType::U8 | DataType::U16 | DataType::U32)
                    || a.view().is_some_and(|v| v.stride().is_some())
                {
                    return invalid("Expected unsigned scalar glTF triangle indices");
                }
                a.count()
            } else {
                count
            };
            if primitive.mode() != Mode::Triangles || corners % 3 != 0 {
                return invalid("Triangulate glTF geometry before importing it");
            }
            if corners > MAX_INDICES - indices {
                return invalid("Expanded glTF scene exceeds two million triangles");
            }
            indices += corners;
            minimum_bytes += count * (8 + 7 * uv as usize + 9 * normal as usize)
                + corners * (2 + 2 * uv as usize + 2 * normal as usize);
            if minimum_bytes > MAX_BYTES {
                return invalid("Expanded glTF geometry exceeds the 64 MiB OBJ limit");
            }
            parts.push(Part {
                primitive,
                world,
                count,
                uv,
                normal,
            });
        }
    }
    if parts.is_empty() {
        return invalid("The selected glTF scene contains no static triangles");
    }
    Ok(parts)
}

// Check each write before growing the output. In particular a file with many
// instanced meshes must not allocate an unbounded expanded OBJ first.
#[derive(Default)]
struct Obj(String);

impl std::fmt::Write for Obj {
    fn write_str(&mut self, text: &str) -> std::fmt::Result {
        if text.len() > MAX_BYTES - self.0.len() {
            return Err(std::fmt::Error);
        }
        self.0.try_reserve(text.len()).map_err(|_| std::fmt::Error)?;
        self.0.push_str(text);
        Ok(())
    }
}

fn number(v: f64) -> Result<f32> {
    if !v.is_finite() || v.abs() > 1e7 {
        return invalid("A transformed glTF coordinate is outside the OBJ import range");
    }
    Ok(v as f32)
}

fn material_names(
    doc: &Document,
    parts: &[Part<'_>],
    out: &mut Obj,
) -> Result<HashMap<Option<usize>, String>> {
    let used: HashSet<_> = parts.iter().map(|p| p.primitive.material().index()).collect();
    if used.len() > 256 {
        return invalid("Consolidate glTF materials to at most 256 slots");
    }
    // Reserve authored names before generating any labels. A duplicate or
    // unnamed material must never consume a later material's shader name.
    let reserved: HashSet<_> = doc.materials().filter_map(|m| m.name().map(str::trim)).collect();
    let mut slots = HashMap::new();
    let mut assigned = HashSet::new();
    let mut suffix = 1;
    let authored = doc.materials().map(|m| (m.index(), m.name().unwrap_or("").trim()));
    for (id, name) in authored.chain(std::iter::once((None, ""))) {
        if !used.contains(&id) {
            continue;
        }
        if name.len() > 128
            || name.contains(char::is_control)
            || name.contains('#')
            || name.ends_with('\\')
        {
            return invalid(
                "Use glTF material names up to 128 bytes without comments or control characters",
            );
        }
        let mut label = if name.is_empty() {
            id.map_or_else(|| "default".into(), |i| format!("Material_{}", i + 1))
        } else {
            name.to_owned()
        };
        while assigned.contains(&label) || (label != name && reserved.contains(label.as_str())) {
            label = format!("Material_{suffix}");
            suffix += 1;
        }
        // parse_obj records slot order at first declaration, independently of face order.
        writeln!(out, "usemtl {label}").map_err(|_| bad("could not declare material slots"))?;
        assigned.insert(label.clone());
        slots.insert(id, label);
    }
    Ok(slots)
}

fn cross(a: [f64; 4], b: [f64; 4]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[cfg(test)]
pub fn static_gltf_to_obj(bytes: &[u8]) -> Result<String> {
    static_gltf_with_buffer(bytes, |_, _| invalid("Expected an embedded glTF buffer"))
}

/// Flatten the default scene (or the first scene when no default is specified).
/// Preserve primitive material slots for later Halo shader assignment. Only
/// UV set 0 is transferred; image files and glTF shading are never imported.
/// For text glTF, the caller must validate the original URI before resolving it.
pub fn static_gltf_with_buffer(
    bytes: &[u8],
    mut resolve: impl FnMut(&str, usize) -> Result<Vec<u8>>,
) -> Result<String> {
    let (json, bin) = chunks(bytes)?;
    let doc = document(json)?;
    let data = buffers(&doc, bin, |uri, size| {
        // A GLB may contain just a JSON chunk, so bin.is_none() is insufficient.
        if bytes.starts_with(b"glTF") {
            return invalid("Embed all binary buffers in the GLB file");
        }
        resolve(uri, size)
    })?;
    let parts = geometry(&doc)?;
    let mut out = Obj::default();
    let slots = material_names(&doc, &parts, &mut out)?;
    let limit = |_| bad("expanded OBJ exceeds 64 MiB. Export fewer triangles or instances");
    let (mut vertex, mut tex, mut normal) = (1usize, 1usize, 1usize);
    for part in parts {
        let m = part.world;
        let cof = [cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1])];
        let det: f64 = (0..3).map(|i| m[0][i] * cof[0][i]).sum();
        if !det.is_finite() || det == 0. {
            return invalid("Apply a finite, nonzero scale to every glTF mesh");
        }
        let reader = part
            .primitive
            .reader(|buffer| data.get(buffer.index()).map(|b| b.as_ref()));
        let positions = reader
            .read_positions()
            .ok_or_else(|| bad("unreadable positions"))?;
        for p in positions {
            let axis =
                |r: usize| number(m[3][r] + (0..3).map(|i| m[i][r] * f64::from(p[i])).sum::<f64>());
            writeln!(out, "v {} {} {}", axis(0)?, axis(1)?, axis(2)?).map_err(limit)?;
        }
        if part.uv {
            let coords = reader
                .read_tex_coords(0)
                .ok_or_else(|| bad("unreadable texture coordinates"))?;
            for [u, v] in coords.into_f32() {
                writeln!(out, "vt {} {}", number(f64::from(u))?, number(1. - f64::from(v))?)
                    .map_err(limit)?;
            }
        }
        if part.normal {
            let normals = reader.read_normals().ok_or_else(|| bad("unreadable normals"))?;
            for n in normals {
                // Inverse transpose, including non-uniform scale and reflection.
                let world: [f64; 3] = std::array::from_fn(|r| {
                    (0..3).map(|i| cof[i][r] * f64::from(n[i])).sum::<f64>() / det
                });
                let len = world[0].hypot(world[1]).hypot(world[2]);
                if len == 0. || !len.is_finite() {
                    return invalid("Repair invalid glTF vertex normals or remove the normal stream");
                }
                let [x, y, z] = world.map(|v| (v / len) as f32);
                writeln!(out, "vn {x} {y} {z}").map_err(limit)?;
            }
        }
        let name = slots
            .get(&part.primitive.material().index())
            .ok_or_else(|| bad("missing material slot"))?;
        writeln!(out, "usemtl {name}").map_err(limit)?;
        let mut triangle = [0usize; 3];
        let mut emit = |(i, index): (usize, u32)| -> Result<()> {
            let index = index as usize;
            if index >= part.count {
                return invalid("glTF triangle references a vertex outside its primitive");
            }
            triangle[i % 3] = index;
            if i % 3 == 2 {
                if det < 0. {
                    triangle.swap(1, 2);
                }
                out.write_char('f').map_err(limit)?;
                for corner in triangle {
                    write!(out, " {}", vertex + corner).map_err(limit)?;
                    if part.uv || part.normal {
                        out.write_char('/').map_err(limit)?;
                    }
                    if part.uv {
                        write!(out, "{}", tex + corner).map_err(limit)?;
                    }
                    if part.normal {
                        write!(out, "/{}", normal + corner).map_err(limit)?;
                    }
                }
                out.write_char('\n').map_err(limit)?;
            }
            Ok(())
        };
        if part.primitive.indices().is_some() {
            reader
                .read_indices()
                .ok_or_else(|| bad("unreadable triangle indices"))?
                .into_u32()
                .enumerate()
                .try_for_each(&mut emit)?;
        } else {
            (0..part.count as u32).enumerate().try_for_each(&mut emit)?;
        }
        vertex += part.count;
        if part.uv {
            tex += part.count;
        }
        if part.normal {
            normal += part.count;
        }
    }
    Ok(out.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn scene() -> (Value, Vec<u8>) {
        let mut bin = Vec::new();
        for v in [
            0_f32, 0., 0., 3.048, 0., 0., 0., 3.048, 0., 0., 0., 1., 0., 0., 1., 0., 0., 1., 0., 0., 4.,
            0., 0., 2.,
        ] {
            bin.extend(v.to_le_bytes());
        }
        bin.extend([0, 0, 1, 0, 2, 0]);
        let root = json!({
            "asset":{"version":"2.0"}, "scene":0, "scenes":[{"nodes":[0]}],
            "nodes":[{"translation":[3.048,6.096,9.144],"children":[1]}, {"mesh":0,"scale":[-2,1,1]}],
            "materials":[{"name":"Floor"}],
            "meshes":[{"primitives":[{"attributes":{"POSITION":0,"NORMAL":1,"TEXCOORD_0":2},
                "indices":3,"material":0}]}],
            "buffers":[{"byteLength":bin.len()}],
            "bufferViews":[{"buffer":0,"byteLength":96},{"buffer":0,"byteOffset":96,"byteLength":6}],
            "accessors":[
                {"bufferView":0,"componentType":5126,"count":3,"type":"VEC3","min":[0,0,0],"max":[3.048,3.048,0]},
                {"bufferView":0,"byteOffset":36,"componentType":5126,"count":3,"type":"VEC3"},
                {"bufferView":0,"byteOffset":72,"componentType":5126,"count":3,"type":"VEC2"},
                {"bufferView":1,"componentType":5123,"count":3,"type":"SCALAR"}
            ]
        });
        (root, bin)
    }

    fn embedded(mut root: Value, bin: &[u8]) -> Vec<u8> {
        root["buffers"][0]["uri"] = json!(format!(
            "data:application/octet-stream;base64,{}",
            STANDARD.encode(bin)
        ));
        serde_json::to_vec(&root).unwrap()
    }

    fn glb(root: Value, mut bin: Vec<u8>) -> Vec<u8> {
        let mut json = serde_json::to_vec(&root).unwrap();
        while json.len() % 4 != 0 {
            json.push(b' ');
        }
        while bin.len() % 4 != 0 {
            bin.push(0);
        }
        let mut bytes = b"glTF".to_vec();
        bytes.extend(2u32.to_le_bytes());
        bytes.extend(((28 + json.len() + bin.len()) as u32).to_le_bytes());
        for (kind, payload) in [(b"JSON", json), (b"BIN\0", bin)] {
            bytes.extend((payload.len() as u32).to_le_bytes());
            bytes.extend(kind);
            bytes.extend(payload);
        }
        bytes
    }

    #[test]
    fn separate_buffer_matches_embedded_geometry_and_requires_exact_size() {
        let (mut root, bin) = scene();
        let expected = static_gltf_to_obj(&embedded(root.clone(), &bin)).unwrap();
        root["buffers"][0]["uri"] = json!("Landing%20Pad.bin");
        let json = serde_json::to_vec(&root).unwrap();
        let mut calls = 0;
        let obj = static_gltf_with_buffer(&json, |uri, size| {
            calls += 1;
            assert_eq!(uri, "Landing%20Pad.bin");
            assert_eq!(size, bin.len());
            Ok(bin.clone())
        })
        .unwrap();
        assert_eq!(calls, 1);
        assert_eq!(obj, expected);
        for len in [bin.len() - 1, bin.len() + 1] {
            assert!(static_gltf_with_buffer(&json, |_, _| Ok(vec![0; len])).is_err());
        }
        let mut binary = glb(root, bin);
        assert!(static_gltf_with_buffer(&binary, |_, _| panic!("external GLB buffer")).is_err());
        let end = 20 + u32::from_le_bytes(binary[12..16].try_into().unwrap()) as usize;
        binary.truncate(end);
        binary[8..12].copy_from_slice(&(end as u32).to_le_bytes());
        assert!(static_gltf_with_buffer(&binary, |_, _| panic!("JSON-only GLB buffer")).is_err());
    }

    #[test]
    fn binary_and_inline_scenes_match_world_units_mirrors_and_uvs() {
        let (root, bin) = scene();
        let obj = static_gltf_to_obj(&embedded(root.clone(), &bin)).unwrap();
        assert_eq!(obj, static_gltf_to_obj(&glb(root, bin)).unwrap());
        let imported = crate::assets::parse_obj(&obj).unwrap();
        assert_eq!(imported.materials, ["Floor"]);
        assert!(imported.complete_uvs);
        let m = imported.mesh;
        assert_eq!(m.indices, [0, 1, 2]);
        for (got, want) in m.positions.iter().zip([1., -3., 2., 1., -3., 3., -1., -3., 2.]) {
            assert!((got - want).abs() < 1e-5);
        }
        assert_eq!(m.normals, [0., -1., 0., 0., -1., 0., 0., -1., 0.]);
        assert_eq!(m.uvs, [0., 1., 0., -1., 4., 1.]);
    }

    #[test]
    fn duplicate_labels_reserve_authored_names_and_follow_material_order() {
        for order in [[0, 1, 2], [2, 1, 0]] {
            let (mut root, bin) = scene();
            root["materials"] = json!([
                {"name":"Floor"}, {"name":"Floor"}, {"name":"Material_1"}, {"name":"Unused"}
            ]);
            root["meshes"][0]["primitives"] = json!(order.map(|id| {
                json!({"attributes":{"POSITION":0},"material":id})
            }));
            let obj = static_gltf_to_obj(&embedded(root, &bin)).unwrap();
            let imported = crate::assets::parse_obj(&obj).unwrap();
            let names = ["Floor", "Material_2", "Material_1"];
            assert_eq!(imported.materials, names);
            let faces: Vec<_> = imported.mesh.parts.iter().map(|p| p.name.as_str()).collect();
            assert_eq!(faces, order.map(|id| names[id]));
        }
    }

    #[test]
    fn preserves_instances_and_distinct_materials_with_mixed_streams() {
        let (mut root, bin) = scene();
        root["nodes"][0]["mesh"] = json!(0);
        root["materials"]
            .as_array_mut()
            .unwrap()
            .push(json!({"name":"Floor"}));
        root["meshes"][0]["primitives"]
            .as_array_mut()
            .unwrap()
            .push(json!({"attributes":{"POSITION":0},"material":1}));
        let obj = static_gltf_to_obj(&embedded(root, &bin)).unwrap();
        let imported = crate::assets::parse_obj(&obj).unwrap();
        assert_eq!(imported.materials.len(), 2);
        assert_eq!(imported.mesh.parts.len(), 4);
        assert_eq!(imported.mesh.indices.len(), 12);
        assert!(!imported.complete_uvs);
    }

    #[test]
    fn rejects_bad_graphs_ranges_extensions_and_external_dependencies() {
        let (root, bin) = scene();
        for (path, value) in [
            ("/nodes/0/children", json!([0])),
            ("/nodes/0/children", json!([1, 1])),
            ("/nodes/0/children", json!([999])),
            ("/nodes/0/children", json!([4294967297_u64])),
            ("/nodes/1/scale", json!([1, 0, 1])),
            ("/bufferViews/0/byteLength", json!(1)),
            ("/accessors/0/count", json!(0)),
            ("/accessors/0/count", json!(u64::MAX)),
            ("/accessors/1/type", json!("SCALAR")),
            ("/accessors/2/count", json!(2)),
            ("/meshes/0/primitives/0/attributes/POSITION", json!(999)),
            ("/materials/0/name", json!("Floor\nf 1 2 3")),
        ] {
            let mut bad = root.clone();
            *bad.pointer_mut(path).unwrap() = value;
            assert!(static_gltf_to_obj(&embedded(bad, &bin)).is_err(), "{path}");
        }
        let mut bad = root.clone();
        bad["nodes"][1]["weights"] = json!([1]);
        assert!(static_gltf_to_obj(&embedded(bad, &bin)).is_err());
        let mut bad = root.clone();
        bad["meshes"][0]["primitives"][0]["extensions"] = json!({"KHR_draco_mesh_compression":{}});
        assert!(static_gltf_to_obj(&embedded(bad, &bin)).is_err());
        for uri in [
            "../mesh.bin",
            "https://example.invalid/mesh.bin",
            "data:application/octet-stream;base64,?",
        ] {
            let mut bad = root.clone();
            bad["buffers"][0]["uri"] = json!(uri);
            assert!(static_gltf_to_obj(&serde_json::to_vec(&bad).unwrap()).is_err());
        }
        let mut damaged = bin.clone();
        damaged[96] = 3;
        assert!(static_gltf_to_obj(&embedded(root.clone(), &damaged)).is_err());
        let bytes = glb(root, bin);
        for length in [0, 4, 11, 19, bytes.len() - 1] {
            assert!(static_gltf_to_obj(&bytes[..length]).is_err());
        }
    }
}
