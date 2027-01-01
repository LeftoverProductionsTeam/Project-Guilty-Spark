//! Read-only, bounded native Halo 1 animation previews. Compressed streams are
//! refused explicitly; no guessed frame or synthetic idle replaces native data.
use super::{object_model_mesh, tag_space, Region};
use crate::{
    animations::{AnimationClip, AnimationNode},
    binary::Reader,
    invalid,
    maps::{MapHeader, ModelRig, Tag},
    Result, SparkError,
};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeAnimations {
    pub object_tag_id: u32,
    pub graph_tag_id: u32,
    pub clips: Vec<AnimationClip>,
    pub base_clips: Vec<NativeBaseClip>,
    pub unavailable: Vec<String>,
}
#[derive(Serialize)]
pub struct NativeBaseClip { pub name:String, pub frames:u16 }
fn data<'a>(r: &Reader<'a>, region: Region, at: usize, maximum: usize) -> Result<&'a [u8]> {
    let length = r.u32(at)? as usize;
    if length > maximum {
        return invalid("Native animation data exceeds its preview budget");
    }
    if r.u32(at + 4)? != 0 {
        return invalid("External native animation data is unsupported");
    }
    if length == 0 {
        return Ok(&[]);
    }
    r.bytes(region.pointer(r.u32(at + 12)?, length)?, length)
}
fn flags(r: &Reader, at: usize, count: usize) -> Result<u64> {
    let value = r.u32(at)? as u64 | ((r.u32(at + 4)? as u64) << 32);
    if count < 64 && value >> count != 0 {
        return invalid("Animation channels refer to a missing bone");
    }
    Ok(value)
}
fn rotation(r: &Reader, cursor: &mut usize) -> Result<[f32; 4]> {
    let mut q = [0.; 4];
    for (i, v) in q.iter_mut().enumerate() {
        *v = r.u16(*cursor + i * 2)? as i16 as f32 / 32767.;
    }
    *cursor += 8;
    let length = q.iter().map(|v| v * v).sum::<f32>().sqrt();
    if !(0.98..=1.02).contains(&length) {
        return invalid("Native animation quaternion is invalid");
    }
    for v in &mut q {
        *v /= length;
    }
    for v in &mut q[..3]{*v = -*v;}
    Ok(q)
}
fn translation(r: &Reader, cursor: &mut usize) -> Result<[f32; 3]> {
    let result = [r.f32(*cursor)?, r.f32(*cursor + 4)?, r.f32(*cursor + 8)?];
    *cursor += 12;
    Ok(result)
}
fn decode(
    r: &Reader, region: Region, at: usize, nodes: &[AnimationNode], expected_checksum: Option<u32>,
) -> Result<AnimationClip> {
    let frames = r.u16(at + 34)? as usize;
    let stride = r.u16(at + 36)? as usize;
    let count = r.u16(at + 44)? as usize;
    if count == 0
        || count != nodes.len()
        || count > 64
        || frames == 0
        || frames > 9000
        || frames * count * 8 > 2_000_000
    {
        return invalid("Native animation frame/bone count is invalid or excessive");
    }
    let clip_flags = r.u16(at + 58)?;
    if clip_flags & 1 != 0 || r.u32(at + 136)? != 0 {
        return invalid("Compressed native animation playback is not implemented");
    }
    if clip_flags & !7 != 0 || clip_flags & 2 != 0 {
        return invalid("World-relative or unknown native animation flags are unsupported");
    }
    let checksum = r.u32(at + 40)?;
    if expected_checksum.is_some_and(|expected| checksum != expected) {
        return invalid("Native animation and model skeleton checksums differ");
    }
    let t = flags(r, at + 92, count)?;
    let q = flags(r, at + 108, count)?;
    let s = flags(r, at + 124, count)?;
    let animated = (q.count_ones() * 8 + t.count_ones() * 12 + s.count_ones() * 4) as usize;
    if animated != stride {
        return invalid("Native animation channel sizes disagree with its frame stride");
    }
    let defaults = data(r, region, at + 140, 16384)?;
    let frames_data = data(r, region, at + 160, 1024 * 1024)?;
    if defaults.len() != count * 24 - stride || frames_data.len() != frames * stride {
        return invalid("Native animation frame/default data is truncated or inconsistent");
    }
    let mut pose = vec![[0., 0., 0., 0., 0., 0., 1., 1.]; count];
    let dr = Reader(defaults);
    let mut cursor = 0;
    for (i, node) in pose.iter_mut().enumerate() {
        if q & (1 << i) == 0 {
            node[3..7].copy_from_slice(&rotation(&dr, &mut cursor)?);
        }
        if t & (1 << i) == 0 {
            node[..3].copy_from_slice(&translation(&dr, &mut cursor)?);
        }
        if s & (1 << i) == 0 {
            node[7] = dr.f32(cursor)?;
            cursor += 4;
        }
    }
    let fr = Reader(frames_data);
    let mut transforms = Vec::with_capacity(frames * count * 8);
    for frame in 0..frames {
        let mut cursor = frame * stride;
        for (i, default) in pose.iter().enumerate() {
            let mut node = *default;
            if q & (1 << i) != 0 {
                node[3..7].copy_from_slice(&rotation(&fr, &mut cursor)?);
            }
            if t & (1 << i) != 0 {
                node[..3].copy_from_slice(&translation(&fr, &mut cursor)?);
            }
            if s & (1 << i) != 0 {
                node[7] = fr.f32(cursor)?;
                cursor += 4;
            }
            transforms.extend(node);
        }
    }
    let clip = AnimationClip {
        canonical_rotations: true,
        name: r.string(at, 32)?,
        fps: if clip_flags & 4 != 0 { 25. } else { 30. },
        frame_count: frames,
        checksum,
        nodes: nodes.to_vec(),
        transforms,
    };
    clip.validate()?;
    Ok(clip)
}
fn multiply(a: &[f32], b: &[f32]) -> [f32; 4] {
    [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}
fn compose_pose(base: &[f32], node: &[f32]) -> [f32; 8] {
    let rotation = multiply(&base[3..7], &node[3..7]);
    let vector = multiply(
        &multiply(&base[3..7], &[node[0], node[1], node[2], 0.]),
        &[-base[3], -base[4], -base[5], base[6]],
    );
    [
        base[0] + vector[0] * base[7], base[1] + vector[1] * base[7], base[2] + vector[2] * base[7],
        rotation[0], rotation[1], rotation[2], rotation[3], node[7] * base[7],
    ]
}
fn apply_overlay(clip: &mut AnimationClip, basis: &[f32]) -> Result<()> {
    let count = clip.nodes.len();
    for (i, node) in clip.transforms.chunks_exact_mut(8).enumerate() {
        let base = &basis[(i % count) * 8..(i % count + 1) * 8];
        node.copy_from_slice(&compose_pose(base, node));
    }
    clip.validate()
}

fn rig_nodes(rig: &ModelRig) -> Vec<AnimationNode> {
    rig.nodes.iter().map(|bone| AnimationNode { name: bone.name.clone(), parent: bone.parent }).collect()
}

// The first-person graph shares nodes between the hands and the weapon mesh.
// Preserve the graph pose of each matched model bone, including any ancestors
// between it and the nearest parent represented in the weapon mesh.
fn first_person_paths(graph: &[AnimationNode], model: &[AnimationNode]) -> Result<Vec<Vec<usize>>> {
    let mut names = std::collections::HashMap::new();
    for (index, bone) in graph.iter().enumerate() {
        if names.insert(bone.name.to_ascii_lowercase(), index).is_some() {
            return invalid("First-person graph contains duplicate bone names");
        }
    }
    let matches = model.iter().map(|bone| {
        names.get(&bone.name.to_ascii_lowercase()).copied().ok_or_else(||
            SparkError::Invalid(format!("First-person graph is missing model bone {}", bone.name)))
    }).collect::<Result<Vec<_>>>()?;
    model.iter().enumerate().map(|(index, bone)| {
        let parent = if bone.parent < 0 { -1 } else {
            *matches.get(bone.parent as usize).ok_or_else(|| SparkError::Invalid("Invalid first-person model hierarchy".into()))? as i16
        };
        let mut current = matches[index] as i16;
        let mut path = Vec::new();
        while current != parent {
            if current < 0 || path.len() >= graph.len() {
                return invalid("First-person model parent is not an ancestor in its animation graph");
            }
            let node = graph.get(current as usize)
                .ok_or_else(|| SparkError::Invalid("Invalid first-person animation hierarchy".into()))?;
            path.push(current as usize);
            current = node.parent;
        }
        path.reverse();
        Ok(path)
    }).collect()
}

fn project_first_person_clip(
    clip: &mut AnimationClip, nodes: &[AnimationNode], checksum: u32, paths: &[Vec<usize>],
) -> Result<()> {
    let mut projected = Vec::with_capacity(clip.frame_count * paths.len() * 8);
    for frame in clip.transforms.chunks_exact(clip.nodes.len() * 8) {
        for path in paths {
            let pose = path.iter().fold([0., 0., 0., 0., 0., 0., 1., 1.], |pose, index| {
                compose_pose(&pose, &frame[index * 8..(index + 1) * 8])
            });
            projected.extend(pose);
        }
    }
    clip.nodes = nodes.to_vec();
    clip.checksum = checksum;
    clip.transforms = projected;
    clip.validate()
}
pub fn object_animation_clips(
    bytes: &[u8],
    header: &MapHeader,
    tags: &[Tag],
    object_id: u32,
    first_person_model_id: Option<u32>,
) -> Result<NativeAnimations> {
    if !matches!(header.version, 5 | 6 | 7 | 609 | 13) {
        return invalid("Native animation preview requires a supported Halo 1 cache");
    }
    let object = tags
        .iter()
        .find(|t| t.id == object_id && !t.external)
        .ok_or_else(|| SparkError::Invalid("Animation object is absent".into()))?;
    let (model_id, graph_label) = if let Some(model_id) = first_person_model_id {
        if object.class != "weap" || !object.references.iter().any(|reference|
            reference.label == "First-person model" && reference.target_id == model_id
        ) {
            return invalid("The selected first-person model is not the weapon's native dependency");
        }
        (model_id, "First-person animation graph")
    } else {
        (object_id, "Animation graph")
    };
    let graph = object
        .references
        .iter()
        .filter(|reference| reference.label == graph_label)
        .find_map(|reference| {
            tags.iter()
                .find(|t| t.id == reference.target_id && t.class == "antr" && !t.external)
        })
        .ok_or_else(|| {
            SparkError::Invalid("This object has no internal native animation graph".into())
        })?;
    let (_, model) = object_model_mesh(bytes, header, tags, model_id, 0)?;
    let rig = model.rig.ok_or_else(|| {
        SparkError::Invalid("The model has no verified native skeleton and skin weights".into())
    })?;
    let r = Reader(bytes);
    let region = tag_space(&r, header)?;
    let at = graph
        .data_offset
        .ok_or_else(|| SparkError::Invalid("Animation graph body is absent".into()))?;
    if at < region.begin || at.checked_add(128).is_none_or(|end| end > region.end) {
        return invalid("Native graph header escapes its tag region");
    }
    let (nodes, count) = region.block(&r, at + 104, 64, 64)?;
    let model_nodes = rig_nodes(&rig);
    let (clip_nodes, paths) = if first_person_model_id.is_some() {
        let graph_nodes = (0..count).map(|index| {
            let node = nodes + index * 64;
            let parent = r.u16(node + 36)? as i16;
            Ok(AnimationNode {
                name: r.string(node, 32)?,
                // MCC uses zero for the first node's root link in some graphs.
                parent: if index == 0 && parent == 0 { -1 } else { parent },
            })
        }).collect::<Result<Vec<_>>>()?;
        let paths = first_person_paths(&graph_nodes, &model_nodes)?;
        (graph_nodes, Some(paths))
    } else {
        if count != model_nodes.len() || count == 0 {
            return invalid("Native graph skeleton size differs from its model");
        }
        for (i, node) in model_nodes.iter().enumerate() {
            if r.string(nodes + i * 64, 32)? != node.name {
                return invalid("Native graph skeleton names/order differ from the exact model");
            }
        }
        // World graph hierarchy links may be stripped, so the exact model
        // supplies its verified hierarchy as before.
        (model_nodes.clone(), None)
    };
    let (animations, count) = region.block(&r, at + 116, 180, 2048)?;
    let mut candidates = (0..count)
        .map(|i| {
            let row = animations + i * 180;
            Ok((row, r.string(row, 32)?))
        })
        .collect::<Result<Vec<_>>>()?;
    candidates.sort_by_key(|(row,name)|preview_priority(name,r.u16(*row+32).unwrap_or(u16::MAX)));
    // Native playback can use compressed base clips without CPU preview decoding.
    let mut base_clips=Vec::new();
    for (row,name) in &candidates {
        let frames=r.u16(*row+34)?;
        if r.u16(*row+32)?==0 && frames>0 {base_clips.push(NativeBaseClip{name:name.clone(),frames});}
    }
    let mut clips = vec![];
    let mut unavailable = vec![];
    let mut kinds = vec![];
    let mut values = 0;
    for (row, name) in candidates {
        if clips.len()>=16{break;}
        let kind = r.u16(row + 32)?;
        if kind > 1 || (paths.is_some() && kind != 0) {
            unavailable.push(format!(
                "{name}: this clip requires native channel blending"
            ));
            continue;
        }
        match decode(&r, region, row, &clip_nodes, paths.is_none().then_some(rig.checksum)).and_then(|mut clip| {
            if let Some(paths) = &paths {
                project_first_person_clip(&mut clip, &model_nodes, rig.checksum, paths)?;
            }
            Ok(clip)
        }) {
            Ok(clip) => {
                values += clip.transforms.len();
                if values > 2_000_000 {
                    unavailable.push("Additional clips exceed the animation preview budget".into());
                    break;
                }
                kinds.push(kind);
                clips.push(clip);
            }
            Err(error) => unavailable.push(format!("{name}: {error}")),
        }
    }
    let basis = clips
        .iter()
        .zip(&kinds)
        .find(|(_, kind)| **kind == 0)
        .map(|(clip, _)| clip.transforms[..rig.nodes.len() * 8].to_vec())
        .unwrap_or_else(|| {
            rig.nodes
                .iter()
                .flat_map(|node| node.position.into_iter().chain(node.rotation).chain([1.]))
                .collect()
        });
    for (clip, kind) in clips.iter_mut().zip(kinds) {
        if kind == 1 {
            apply_overlay(clip, &basis)?;
        }
    }
    Ok(NativeAnimations {
        object_tag_id: object_id,
        graph_tag_id: graph.id,
        base_clips,
        clips,
        unavailable,
    })
}
/// Idle vehicle seats are valid clips but are unsuitable as a standing Home
/// pose. Full standing clips precede overlays, seats and cinematic gestures.
fn preview_priority(name:&str,kind:u16)->u8{
    let name=name.to_ascii_lowercase();let base=name.split('%').next().unwrap_or(&name);
    if kind==0&&base=="stand unarmed idle"{0}
    else if kind==0&&base.starts_with("stand ")&&base.ends_with(" idle"){1}
    else if kind==0&&base=="idle"{2}
    else if name=="idle overlay"{3}
    else if kind==0{4}else{5}
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]fn standing_source_idles_precede_seats_and_additive_controls(){
        assert!(preview_priority("stand unarmed idle%1",0)<preview_priority("stand emotions",1));
        assert!(preview_priority("stand rifle idle",0)<preview_priority("G-driver unarmed idle",0));
        assert!(preview_priority("idle overlay",1)<preview_priority("left turn",0));
    }
    fn fixture() -> (Vec<u8>, ModelRig, Region) {
        let mut b = vec![0; 512];
        let put16 =
            |b: &mut [u8], at: usize, v: u16| b[at..at + 2].copy_from_slice(&v.to_le_bytes());
        let put32 =
            |b: &mut [u8], at: usize, v: u32| b[at..at + 4].copy_from_slice(&v.to_le_bytes());
        b[..11].copy_from_slice(b"native idle");
        for (at, v) in [(34, 2), (36, 20), (44, 2)] {
            put16(&mut b, at, v);
        }
        put32(&mut b, 40, 123);
        put32(&mut b, 92, 1);
        put32(&mut b, 108, 1);
        for (at, length, offset) in [(140, 28, 200), (160, 40, 300)] {
            put32(&mut b, at, length);
            put32(&mut b, at + 12, 4096 + offset);
        }
        // Static node-zero scale, then node-one quaternion/position/scale.
        put32(&mut b, 200, 1f32.to_bits());
        put16(&mut b, 210, 32767);
        for (at, v) in [(212, 4f32), (216, 5.), (220, 6.), (224, 2.)] {
            put32(&mut b, at, v.to_bits());
        }
        for (frame, p) in [[1f32, 2., 3.], [7., 8., 9.]].iter().enumerate() {
            let at = 300 + frame * 20;
            put16(&mut b, at + 6, 32767);
            for i in 0..3 {
                put32(&mut b, at + 8 + i * 4, p[i].to_bits());
            }
        }
        let rig = ModelRig {
            checksum: 123,
            nodes: vec![
                crate::maps::ModelBone {
                    name: "root".into(),
                    parent: -1,
                    position: [0.; 3],
                    rotation: [0., 0., 0., 1.],
                },
                crate::maps::ModelBone {
                    name: "child".into(),
                    parent: 0,
                    position: [4., 5., 6.],
                    rotation: [0., 0., 0., 1.],
                },
            ],
            indices: vec![],
            weights: vec![],
        };
        let region = Region {
            begin: 0,
            end: b.len(),
            address: 4096,
        };
        (b, rig, region)
    }
    #[test]
    fn uncompressed_channels_keep_static_bones_and_exact_native_motion() {
        let (b, rig, region) = fixture();
        let clip = decode(&Reader(&b), region, 0, &rig_nodes(&rig), Some(rig.checksum)).unwrap();
        assert_eq!(clip.frame_count, 2);
        assert_eq!(clip.fps, 30.);
        assert_eq!(&clip.transforms[..3], &[1., 2., 3.]);
        assert_eq!(&clip.transforms[8..11], &[4., 5., 6.]);
        assert_eq!(&clip.transforms[16..19], &[7., 8., 9.]);
        assert_eq!(&clip.transforms[24..27], &[4., 5., 6.]);
        assert_eq!(clip.transforms[31], 2.);
        for (at, bytes) in [
            (160, 39u32.to_le_bytes()),
            (172, 4600u32.to_le_bytes()),
            (108, 4u32.to_le_bytes()),
            (40, 124u32.to_le_bytes()),
            (212, f32::NAN.to_bits().to_le_bytes()),
        ] {
            let mut changed = b.clone();
            changed[at..at + 4].copy_from_slice(&bytes);
            assert!(
                decode(&Reader(&changed), region, 0, &rig_nodes(&rig), Some(rig.checksum)).is_err(),
                "offset {at}"
            );
        }
        let mut compressed = b;
        compressed[58] = 1;
        assert!(decode(&Reader(&compressed), region, 0, &rig_nodes(&rig), Some(rig.checksum))
            .unwrap_err()
            .to_string()
            .contains("Compressed"));
    }
    #[test]
    #[ignore = "requires the local Halo 1 Blood Gulch fixture"]
    fn installed_first_person_weapons() {
        let path = std::path::PathBuf::from(std::env::var_os("SPARK_FP_FIXTURE").unwrap());
        let map = crate::maps::inspect_map(&path, path.parent()).unwrap();
        let (header, bytes, actual) = crate::maps::read_cache_snapshot_shared(&path).unwrap();
        assert_eq!(actual, map.sha256);
        let mut total = 0;
        let mut animated = 0;
        let mut graphs = std::collections::HashSet::new();
        for weapon in map.tags.iter().filter(|t| t.class == "weap") {
            let Some(model) = weapon.references.iter().find(|r| r.label == "First-person model") else {continue};
            let id = model.target_id;
            let (_, mesh) = object_model_mesh(&bytes, &header, &map.tags, id, 0).unwrap();
            assert!(!mesh.indices.is_empty());
            total += 1;
            assert!(object_animation_clips(&bytes,&header,&map.tags,weapon.id,Some(weapon.id)).is_err());
            match object_animation_clips(&bytes,&header,&map.tags,weapon.id,Some(id)) {
                Ok(a) => {
                    graphs.insert(a.graph_tag_id);
                    println!("{} {} clips {:?}", weapon.path, a.clips.len(), a.unavailable.first());
                    if a.clips.iter().any(|c| c.frame_count > 1 && c.transforms.iter().all(|v| v.is_finite())) {
                        animated += 1;
                    }
                }
                Err(error) => println!("{} unavailable {}", weapon.path, error),
            }
        }
        println!("Halo {} {} meshes {} animated {}", header.version, actual, total, animated);
        assert!(total > 0);
        if actual == "81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c" {
            // The multiplayer Needler reuses the Needler graph.
            assert_eq!((total, animated, graphs.len()), (13, 13, 12));
        }
    }

    #[test]
    fn first_person_projection_retains_motion_from_the_separate_hands_rig() {
        let bone = |name: &str, parent| AnimationNode { name: name.into(), parent };
        let graph = vec![bone("root", -1), bone("wrist", 0), bone("gun", 1),
            bone("mechanism", 2), bone("slide", 3)];
        let model = vec![bone("gun", -1), bone("slide", 0)];
        let paths = first_person_paths(&graph, &model).unwrap();
        assert_eq!(paths, [vec![0, 1, 2], vec![3, 4]]);
        let mut clip = AnimationClip {
            canonical_rotations: true, name: "Test".into(), fps: 30., frame_count: 1,
            checksum: 55, nodes: graph,
            transforms: (1..=5).flat_map(|x| [x as f32, 0., 0., 0., 0., 0., 1., 1.]).collect(),
        };
        project_first_person_clip(&mut clip, &model, 7, &paths).unwrap();
        assert_eq!(clip.checksum, 7);
        assert_eq!(clip.transforms[0], 6.);
        assert_eq!(clip.transforms[8], 9.);
        assert!(first_person_paths(&[bone("root", -1), bone("root", 0)], &model).is_err());
    }

    #[test]
    fn overlays_use_the_base_pose_rotation_translation_and_scale() {
        let mut clip = AnimationClip {
            canonical_rotations: true,
            name: "overlay".into(),
            fps: 30.,
            frame_count: 1,
            checksum: 1,
            nodes: vec![AnimationNode {
                name: "root".into(),
                parent: -1,
            }],
            transforms: vec![1., 0., 0., 0., 0., 0., 1., 1.],
        };
        let v = std::f32::consts::FRAC_1_SQRT_2;
        apply_overlay(&mut clip, &[3., 4., 5., 0., 0., v, v, 2.]).unwrap();
        for (a, b) in clip.transforms[..3].iter().zip([3., 6., 5.]) {
            assert!((*a - b).abs() < 0.00001);
        }
        assert!((clip.transforms[5] - v).abs() < 0.00001);
        assert_eq!(clip.transforms[7], 2.);
    }
}
