//! Rigid translation of stock CE609 and retained MCC13 BSPs for native tag extraction.
//! Topology, directions, lightmap coordinates and non-spatial data stay intact.
use super::{cache_tag_space, read_cache_snapshot_shared, vec3, MapHeader, MapInspection, Space};
use crate::{binary::Reader, invalid, Result, SparkError};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BspRelocation {
    pub source_sha256: String,
    pub translation: [f64; 3],
    pub spatial_writes: usize,
    pub projected_nodes: usize,
    pub render_vertices: usize,
}

#[derive(Clone, PartialEq)]
struct Write {
    at: usize,
    size: usize,
    bytes: [u8; 4],
}

struct Relocator<'a> {
    reader: Reader<'a>,
    region: Space,
    render_pool: Option<std::ops::Range<usize>>,
    delta: [f64; 3],
    writes: Vec<Write>,
}

impl Relocator<'_> {
    fn block(&self, at: usize, stride: usize, limit: usize) -> Result<impl Iterator<Item = usize>> {
        let (begin, count) = self.region.block(&self.reader, at, stride, limit)?;
        Ok((0..count).map(move |index| begin + index * stride))
    }

    fn push(&mut self, write: Write) -> Result<()> {
        let end = write.at.checked_add(write.size)
            .ok_or_else(|| SparkError::Invalid("Translated BSP write overflows its file range".into()))?;
        let in_metadata = write.at >= self.region.begin && end <= self.region.end;
        let in_pool = self.render_pool.as_ref().is_some_and(|pool| write.at >= pool.start && end <= pool.end);
        if !in_metadata && !in_pool {
            return invalid("A BSP translation would leave the selected structure");
        }
        if self.writes.len() >= 2_000_000 {
            return invalid("BSP relocation exceeds its coordinate budget");
        }
        self.writes.push(write);
        Ok(())
    }

    fn scalar(&mut self, at: usize, delta: f64) -> Result<()> {
        if delta == 0. {
            return Ok(());
        }
        let value = (f64::from(self.reader.f32(at)?) + delta) as f32;
        if !value.is_finite() {
            return invalid("A translated BSP coordinate is not finite");
        }
        self.push(Write {
            at,
            size: 4,
            bytes: value.to_le_bytes(),
        })
    }

    fn point(&mut self, at: usize) -> Result<()> {
        for (axis, delta) in self.delta.into_iter().enumerate() {
            self.scalar(at + axis * 4, delta)?;
        }
        Ok(())
    }

    fn bounds(&mut self, at: usize) -> Result<()> {
        for (axis, delta) in self.delta.into_iter().enumerate() {
            for edge in [0, 4] {
                self.scalar(at + axis * 8 + edge, delta)?;
            }
        }
        Ok(())
    }

    fn plane(&mut self, at: usize) -> Result<()> {
        let normal = vec3(&self.reader, at)?;
        let shift = normal
            .into_iter()
            .zip(self.delta)
            .map(|(n, d)| f64::from(n) * d)
            .sum();
        self.scalar(at + 12, shift)
    }

    fn point_block(
        &mut self,
        at: usize,
        stride: usize,
        limit: usize,
        point_offset: usize,
    ) -> Result<()> {
        for row in self.block(at, stride, limit)? {
            self.point(row + point_offset)?;
        }
        Ok(())
    }

    fn collision(&mut self, root: usize) -> Result<usize> {
        let planes: Vec<_> = self.block(root + 12, 16, 262_144)?.collect();
        let projected: Vec<_> = self.block(root + 48, 20, 262_144)?.collect();
        self.point_block(root + 84, 16, 131_072, 0)?;
        for &at in &planes {
            self.plane(at)?;
        }
        let mut shifts = vec![None::<f64>; projected.len()];
        let mut visited = vec![0u8; projected.len()];
        // A 2D cut is expressed in the coordinates selected by its parent
        // reference plane. Keep that projection when moving its distance.
        for reference in self.block(root + 36, 8, 262_144)? {
            let child = self.reader.u32(reference + 4)?;
            if child & 0x8000_0000 != 0 {
                continue;
            }
            let designator = self.reader.u32(reference)?;
            let at = planes
                .get((designator & 0x7fff_ffff) as usize)
                .ok_or_else(|| {
                    SparkError::Invalid("BSP projection references an invalid plane".into())
                })?;
            let (u, v) = projection_axes(vec3(&self.reader, *at)?, designator);
            let projection = 1u8 << (u * 3 + v);
            let mut stack = vec![child];
            while let Some(index) = stack.pop() {
                if index & 0x8000_0000 != 0 {
                    continue;
                }
                let index = index as usize;
                let at = *projected.get(index).ok_or_else(|| {
                    SparkError::Invalid("BSP projection references an invalid child".into())
                })?;
                if visited[index] & projection != 0 {
                    continue;
                }
                visited[index] |= projection;
                let shift = f64::from(self.reader.f32(at)?) * self.delta[u]
                    + f64::from(self.reader.f32(at + 4)?) * self.delta[v];
                let prior = &mut shifts[index];
                if prior.is_some_and(|known| (known - shift).abs() > 1e-5) {
                    return invalid("Shared BSP projection nodes require different translations");
                }
                *prior = Some(shift);
                stack.extend([self.reader.u32(at + 12)?, self.reader.u32(at + 16)?]);
            }
        }
        let mut count = 0;
        for (index, shift) in shifts.into_iter().enumerate() {
            if let Some(shift) = shift {
                self.scalar(projected[index] + 8, shift)?;
                count += 1;
            }
        }
        Ok(count)
    }

    fn render(&mut self, root: usize) -> Result<usize> {
        let mut total = 0;
        for lightmap in self.block(root + 0x104, 32, 128)? {
            for material in self.block(lightmap + 20, 256, 2048)? {
                self.point(material + 28)?;
                self.plane(material + 156)?;
                let count = self.reader.u32(material + 180)? as usize;
                if count == 0 {
                    continue;
                }
                if count > 100_000 || self.reader.u16(material + 176)? != 0 {
                    return invalid("Relocation requires a checked uncompressed BSP render stream");
                }
                let required = count * 56;
                let start = if let Some(pool) = &self.render_pool {
                    let offset = self.reader.u32(material + 184)? as usize;
                    if offset.checked_add(required).is_none_or(|end| end > pool.len()) {
                        return invalid("Relocated MCC vertices escape the selected BSP pool");
                    }
                    pool.start + offset
                } else {
                    let length = self.reader.u32(material + 216)? as usize;
                    if self.reader.u32(material + 236)? != 0 || length < required {
                        return invalid("Relocation requires a checked uncompressed CE render stream");
                    }
                    self.region.pointer(self.reader.u32(material + 228)?, length)?
                };
                for index in 0..count {
                    self.point(start + index * 56)?;
                }
                total += count;
                if total > 500_000 {
                    return invalid("BSP relocation exceeds its render vertex budget");
                }
            }
        }
        Ok(total)
    }

    fn detail_cells(&mut self, root: usize) -> Result<()> {
        for detail in self.block(root + 0x24c, 64, 1)? {
            for cell in self.block(detail, 32, 262_144)? {
                // Instance positions and height references are relative to this grid.
                for (axis, delta) in self.delta.into_iter().enumerate() {
                    if delta == 0. {
                        continue;
                    }
                    let cells = delta / 8.;
                    if cells.fract() != 0. {
                        return invalid("Painted BSP details require an 8-world-unit translation");
                    }
                    let at = cell + axis * 2;
                    let current = self.reader.u16(at)? as i16;
                    let relocated =
                        i16::try_from(i32::from(current) + cells as i32).map_err(|_| {
                            SparkError::Invalid(
                                "Translated detail cell exceeds native bounds".into(),
                            )
                        })?;
                    let [low, high] = relocated.to_le_bytes();
                    self.push(Write {
                        at,
                        size: 2,
                        bytes: [low, high, 0, 0],
                    })?;
                }
            }
        }
        Ok(())
    }

    fn environment(&mut self, root: usize) -> Result<()> {
        self.point_block(root + 0x128, 16, 65_536, 0)?;
        for cluster in self.block(root + 0x134, 104, 8192)? {
            for subcluster in self.block(cluster + 52, 36, 4096)? {
                self.bounds(subcluster)?;
            }
            for mirror in self.block(cluster + 80, 64, 16)? {
                self.plane(mirror)?;
                self.point_block(mirror + 52, 12, 512, 0)?;
            }
        }
        for portal in self.block(root + 0x154, 64, 512)? {
            self.point(portal + 8)?;
            self.point_block(portal + 52, 12, 128, 0)?;
        }
        self.point_block(root + 0x16c, 48, 256, 0)?;
        for fog in self.block(root + 0x178, 32, 32)? {
            self.plane(fog + 4)?;
            self.point_block(fog + 20, 12, 4096, 0)?;
        }
        for volume in self.block(root + 0x1c0, 32, 32)? {
            self.point(volume)?;
            for plane in self.block(volume + 20, 16, 16)? {
                self.plane(plane)?;
            }
        }
        self.point_block(root + 0x240, 60, 1024, 48)?;
        self.detail_cells(root)?;
        self.point_block(root + 0x258, 16, 6144, 0)
    }
}

fn projection_axes(normal: [f32; 3], designator: u32) -> (usize, usize) {
    let [x, y, z] = normal.map(f32::abs);
    let major = if z >= x && z >= y {
        2
    } else {
        usize::from(y >= x)
    };
    let next = (major + 1) % 3;
    let last = (major + 2) % 3;
    if (normal[major] > 0.) != (designator & 0x8000_0000 != 0) {
        (next, last)
    } else {
        (last, next)
    }
}

pub(crate) fn preflight_bsp_relocation(path: &Path, inspection: &MapInspection, delta: [f64; 3]) -> Result<()> {
    let (header, bytes, hash) = read_cache_snapshot_shared(path)?;
    checked_relocation_root(&Reader(&bytes), &header, &hash, inspection, delta, None)?;
    Ok(())
}

fn checked_relocation_root(
    reader: &Reader<'_>, header: &MapHeader, source_sha256: &str,
    inspection: &MapInspection, delta: [f64; 3], retained_slot: Option<usize>,
) -> Result<(Space, usize, Option<std::ops::Range<usize>>)> {
    if delta.iter().any(|v| !v.is_finite() || v.abs() > 1500.) || delta == [0.; 3] {
        return invalid("Choose a finite nonzero BSP translation within 1500 world units");
    }
    let expected_version = if retained_slot.is_some() { 13 } else { 609 };
    if header.version != expected_version || header.extended || inspection.header.extended
        || inspection.sha256 != source_sha256
        || retained_slot.is_some() && header.scenario_type != 1
    {
        return invalid("Select the exact inspected standard CE609 donor or MCC13 multiplayer world for BSP relocation");
    }
    let tags = cache_tag_space(reader, header)?;
    let scenario = inspection
        .tags
        .iter()
        .find(|tag| tag.class == "scnr" && tag.path == inspection.scenario_path)
        .and_then(|tag| tag.data_offset)
        .ok_or_else(|| SparkError::Invalid("Stock scenario tag is unavailable".into()))?
        as usize;
    let (table, count) = tags.block(reader, scenario + 0x5a4, 32, 16)?;
    if retained_slot.is_none() && count != 1 {
        return invalid("This relocation requires a single donor BSP");
    }
    let slot = retained_slot.unwrap_or(0);
    if slot >= count { return invalid("The selected native BSP is missing"); }
    let (region, pool) = if retained_slot.is_some() {
        retained_regions(reader, tags, table, count)?.swap_remove(slot)
    } else {
        let begin = reader.u32(table)? as usize;
        let size = reader.u32(table + 4)? as usize;
        reader.bytes(begin, size)?;
        (Space { begin, end: begin + size, address: reader.u32(table + 8)? }, None)
    };
    let begin = region.begin;
    let root = region.pointer(reader.u32(begin)?, 648)?;
    if reader.u32(root + 0x270)? != 0 || reader.u32(root + 0x27c)? != 0 {
        return invalid(
            "Editor-only leaf map coordinates require a source format that supports relocation",
        );
    }
    for (axis, delta) in delta.into_iter().enumerate() {
        let low = f64::from(reader.f32(root + 0xc8 + axis * 8)?) + delta;
        let high = f64::from(reader.f32(root + 0xcc + axis * 8)?) + delta;
        if low > high || low < -1500. || high > 1500. {
            return invalid("Relocated structure bounds exceed the reviewed 1500-world-unit limit");
        }
    }
    Ok((region, root, pool))
}

type FileRange = std::ops::Range<usize>;

fn retained_regions(
    reader: &Reader<'_>, tags: Space, table: usize, count: usize,
) -> Result<Vec<(Space, Option<FileRange>)>> {
    let mut occupied = vec![0..2048, tags.begin..tags.end];
    let mut regions = Vec::with_capacity(count);
    for index in 0..count {
        let row = table + index * 32;
        let begin = reader.u32(row)? as usize;
        let size = reader.u32(row + 4)? as usize;
        if size < 24 { return invalid("MCC structure BSP metadata is incomplete"); }
        reader.bytes(begin, size)?;
        let metadata = begin..begin + size;
        let pool_size = reader.u32(begin + 4)? as usize;
        let pool_begin = reader.u32(begin + 8)? as usize;
        let pool = if pool_size == 0 {
            // MCC can use an empty render pool for an unrendered partition.
            Some(begin..begin)
        } else {
            if pool_size > 128 * 1024 * 1024 || pool_begin < 2048
                || pool_begin.checked_add(pool_size).is_none_or(|end| end > begin)
            {
                return invalid("MCC raw BSP vertex pool is outside its structure region");
            }
            reader.bytes(pool_begin, pool_size)?;
            let range = pool_begin..pool_begin + pool_size;
            occupied.push(range.clone());
            Some(range)
        };
        occupied.push(metadata.clone());
        regions.push((Space { begin, end: metadata.end, address: reader.u32(row + 8)? }, pool));
    }
    occupied.sort_unstable_by_key(|range| range.start);
    if occupied.windows(2).any(|pair| pair[0].end > pair[1].start) {
        return invalid("Native map shares file ranges between BSPs or tag data");
    }
    Ok(regions)
}

/// Returns a derived extractor input. Its scenario placements and cache
/// checksum are untouched, so the returned bytes are not a playable export.
pub fn translate_bsp_extraction_input(
    path: &Path,
    inspection: &MapInspection,
    delta: [f64; 3],
) -> Result<(Vec<u8>, BspRelocation)> {
    translate_input(path, inspection, delta, None)
}

/// Derive a file for extracting one moved MCC multiplayer structure. The
/// selected BSP and its raw vertices move together. The compiler must rebuild
/// the scenario placements and transitions before any game uses the result.
pub fn translate_retained_bsp_extraction_input(
    path: &Path, inspection: &MapInspection, slot: usize, delta: [f64; 3],
) -> Result<(Vec<u8>, BspRelocation)> {
    translate_input(path, inspection, delta, Some(slot))
}

fn translate_input(
    path: &Path, inspection: &MapInspection, delta: [f64; 3], slot: Option<usize>,
) -> Result<(Vec<u8>, BspRelocation)> {
    let (header, bytes, source_sha256) = read_cache_snapshot_shared(path)?;
    let reader = Reader(&bytes);
    let (region, root, render_pool) = checked_relocation_root(
        &reader, &header, &source_sha256, inspection, delta, slot,
    )?;
    let (collision, count) = region.block(&reader, root + 0xb0, 96, 1)?;
    if count != 1 {
        return invalid("Donor does not have one checked native collision BSP");
    }
    let mut relocate = Relocator {
        reader,
        region,
        render_pool,
        delta,
        writes: vec![],
    };
    let projected_nodes = relocate.collision(collision)?;
    let render_vertices = relocate.render(root)?;
    relocate.scalar(root + 16, delta[2])?;
    relocate.scalar(root + 20, delta[2])?;
    relocate.bounds(root + 0xc8)?;
    relocate.environment(root)?;
    relocate.writes.sort_by_key(|write| write.at);
    relocate.writes.dedup();
    if relocate
        .writes
        .windows(2)
        .any(|pair| pair[0].at + pair[0].size > pair[1].at)
    {
        return invalid("Native BSP fields overlap with incompatible coordinate writes");
    }
    let mut output = bytes.to_vec();
    for write in &relocate.writes {
        output[write.at..write.at + write.size].copy_from_slice(&write.bytes[..write.size]);
    }
    Ok((
        output,
        BspRelocation {
            source_sha256,
            translation: delta,
            spatial_writes: relocate.writes.len(),
            projected_nodes,
            render_vertices,
        },
    ))
}


/// This revision has a single checked structure, a complete placement inventory
/// and no authored AI routes, volume unions, or script coordinate expressions.
/// Additional cache revisions need their own scenario spatial coverage.
const REVIEWED_CE_SPATIAL_SOURCE: &str =
    "81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c";

pub(crate) fn reviewed_spatial_source(sha256: &str, version: u32) -> bool {
    version == 609 && sha256 == REVIEWED_CE_SPATIAL_SOURCE
}

fn spatial_point(position: [f32; 3], delta: [f64; 3]) -> [f32; 3] {
    std::array::from_fn(|axis| (f64::from(position[axis]) + delta[axis]) as f32)
}

pub(crate) fn ce_spatial_copy(
    project: &crate::project::Project,
    inspection: &MapInspection,
    source: &Path,
) -> Result<Vec<u8>> {
    if !reviewed_spatial_source(&inspection.sha256, inspection.header.version)
        || inspection.header.scenario_type != 1 || inspection.mesh.parts.len() != 1
        || !inspection.scripts.is_empty() || !inspection.encounters.is_empty()
        || !inspection.trigger_volumes.is_empty() || inspection.objects.len() != project.scene.len()
    {
        return invalid("Build CE spatial copy requires the reviewed stock Blood Gulch scenario inventory");
    }
    let delta = project.ce_world_translation.unwrap_or([0.; 3]);
    let mut bytes = if delta != [0.; 3] {
        translate_bsp_extraction_input(source, inspection, delta)?.0
    } else {
        let (_, bytes, sha256) = read_cache_snapshot_shared(source)?;
        if sha256 != inspection.sha256 {
            return invalid("Source cache changed before building the spatial copy");
        }
        bytes.to_vec()
    };
    let writes = {
        let reader = Reader(&bytes);
        let tags = cache_tag_space(&reader, &inspection.header)?;
        let scenario = inspection.tags.iter().find(|tag| tag.class == "scnr" && tag.path == inspection.scenario_path)
            .and_then(|tag| tag.data_offset)
            .ok_or_else(|| SparkError::Invalid("Native scenario is unavailable".into()))?;
        let mut placement = Relocator { reader, region: tags, render_pool: None, delta, writes: Vec::new() };
        for (original, edited) in inspection.objects.iter().zip(&project.scene) {
            let mut expected = original.clone();
            expected.position = edited.position;
            if &expected != edited {
                return invalid("This native spatial build accepts only position edits to the original placement rows");
            }
            let at = original.source_offset
                .ok_or_else(|| SparkError::Invalid("A placement has no native position".into()))?;
            let position = spatial_point(edited.position, delta);
            if position.iter().any(|axis| !axis.is_finite() || axis.abs() > 1500.) {
                return invalid("A relocated placement exceeds the reviewed 1500-world-unit bounds");
            }
            for axis in 0..3 {
                if position[axis] != original.position[axis] {
                    placement.push(Write { at: at + axis * 4, size: 4, bytes: position[axis].to_le_bytes() })?;
                }
            }
        }
        // Whole-world translation also moves the native multiplayer markers
        // and authored decals. The BSP mover handles compiled decals.
        placement.point_block(scenario + 0x378, 148, 512, 0)?;
        placement.point_block(scenario + 0x3a8, 16, 512, 4)?;
        placement.writes.sort_by_key(|write| write.at);
        if placement.writes.windows(2).any(|pair| pair[0].at + pair[0].size > pair[1].at) {
            return invalid("Scenario spatial writes overlap");
        }
        placement.writes
    };
    if delta == [0.; 3] && writes.is_empty() {
        return invalid("Move a placement or set a whole-map offset before building a CE spatial copy");
    }
    for write in writes {
        bytes[write.at..write.at + write.size].copy_from_slice(&write.bytes[..write.size]);
    }
    let checksum = super::ce_cache_checksum(&inspection.header, &bytes, inspection)?;
    bytes[0x64..0x68].copy_from_slice(&checksum.to_le_bytes());
    Ok(bytes)
}

pub(crate) fn verify_ce_spatial_copy(
    project: &crate::project::Project,
    input: &MapInspection,
    output: &MapInspection,
    source: &Path,
    candidate: &Path,
) -> Result<()> {
    let delta = project.ce_world_translation.unwrap_or([0.; 3]);
    let mesh_matches = |original: &super::MeshData, moved: &super::MeshData| {
        !original.positions.is_empty() && moved.indices == original.indices
            && moved.positions.len() == original.positions.len()
            && original.positions.chunks_exact(3).zip(moved.positions.chunks_exact(3)).all(|(a, b)| {
                spatial_point([a[0], a[1], a[2]], delta).as_slice() == b
            })
    };
    if !mesh_matches(&input.mesh, &output.mesh)
        || !input.render_mesh.as_ref().zip(output.render_mesh.as_ref())
            .is_some_and(|(original, moved)| mesh_matches(original, moved))
        || output.objects.len() != project.scene.len()
        || !output.objects.iter().zip(&project.scene).all(|(actual, edited)| {
            let mut expected = edited.clone();
            expected.position = spatial_point(edited.position, delta);
            actual == &expected
        })
    {
        return invalid("Spatial copy readback did not match the expected BSP geometry and placement poses");
    }
    let flags_before = super::scenario_netgame_flags(source, input)?;
    let flags_after = super::scenario_netgame_flags(candidate, output)?;
    if flags_before.len() != flags_after.len()
        || !flags_before.iter().zip(&flags_after).all(|(a, b)| {
            b.position == spatial_point(a.position, delta) && b.facing == a.facing
                && b.kind == a.kind && b.usage_id == a.usage_id && b.weapon_group == a.weapon_group
        })
        || input.decals.len() != output.decals.len()
        || !input.decals.iter().zip(&output.decals).all(|(a, b)| {
            b.position == spatial_point(a.position, delta) && b.id == a.id
                && b.yaw == a.yaw && b.pitch == a.pitch && b.decal_tag_id == a.decal_tag_id
        })
    {
        return invalid("Spatial copy readback did not preserve the multiplayer marker and decal inventories");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::maps::{hash_file, inspect_map};
    use sha2::{Digest, Sha256};

    #[test]
    #[ignore = "requires the reviewed owner-installed Death Island CE609 cache"]
    fn installed_translation_preserves_the_reviewed_stock_structure() {
        let source = std::path::PathBuf::from(
            std::env::var_os("SPARK_STOCK_PORTAL_MAP").expect("Set the exact owned fixture"),
        );
        let inspection = inspect_map(&source, source.parent()).unwrap();
        assert_eq!(
            inspection.sha256,
            "f9684cb7e5436fd2901b7ea226726a6089957b91459923421264a5436f743244"
        );
        preflight_bsp_relocation(&source, &inspection, [-104., 0., 72.]).unwrap();
        let (translated, report) =
            translate_bsp_extraction_input(&source, &inspection, [-104., 0., 72.]).unwrap();
        assert_eq!(
            crate::hex_bytes(Sha256::digest(&translated)),
            "d55c9e5840d64bfec3b46412441d8ede14415cf34b74b7031b4437b3c8ce3144"
        );
        assert_eq!(
            (
                report.projected_nodes,
                report.render_vertices,
                report.spatial_writes
            ),
            (2_358, 23_427, 86_378)
        );
        assert!(translate_bsp_extraction_input(&source, &inspection, [1500., 0., 0.]).is_err());
        assert!(preflight_bsp_relocation(&source, &inspection, [1500., 0., 0.]).is_err());
        assert_eq!(hash_file(&source).unwrap(), inspection.sha256);
    }
}
