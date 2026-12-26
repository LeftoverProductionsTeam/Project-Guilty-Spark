import type { MapInspection, MeshData, SceneObject, Vec3 } from './types';
import {sourceSpartan} from './sourceSpartan.ts';

export type ViewMode = 'render' | 'smooth' | 'solid' | 'wireframe' | 'collision' | 'materials';

/** Pick only real imported mesh data. Never produce geometry from a placeholder. */
export function resolveBspMesh(
  inspection: MapInspection | null,
  mode: ViewMode,
  bspIndex: number,
  omitBspIndex?: number,
): MeshData | null {
  if (!inspection) return null;
  const render = inspection.renderMesh?.indices.length ? inspection.renderMesh : null;
  const original = mode === 'collision' ? inspection.mesh : render ?? inspection.mesh;
  if (!original.indices.length || !original.positions.length) return null;
  if (bspIndex === omitBspIndex) return null;
  if (bspIndex < 0 && omitBspIndex !== undefined) {
    const omitted = original.parts?.[omitBspIndex];
    if (!omitted) return original;
    const start = omitted.indexStart, end = start + omitted.indexCount;
    const materialRanges = original.materialRanges?.flatMap(range => {
      const last = range.indexStart + range.indexCount;
      const before = Math.min(last, start) - range.indexStart;
      const afterStart = Math.max(range.indexStart, end);
      return [
        ...(before > 0 ? [{...range, indexCount: before}] : []),
        ...(last > afterStart ? [{...range, indexStart: afterStart - omitted.indexCount, indexCount: last - afterStart}] : []),
      ];
    });
    return {...original, indices: original.indices.slice(0, start).concat(original.indices.slice(end)), materialRanges,
      parts: original.parts!.map((part, index) => index === omitBspIndex ? {...part, indexCount: 0}
        : {...part, indexStart: part.indexStart >= end ? part.indexStart - omitted.indexCount : part.indexStart})};
  }
  if (bspIndex < 0 || !original.parts?.length) return original;
  const part = original.parts[bspIndex];
  if (!part) return original;
  const start = part.indexStart;
  const end = start + part.indexCount;
  if (start < 0 || end > original.indices.length || !Number.isInteger(start) || !Number.isInteger(end)) {
    return original;
  }
  // Preserve the provenance of shader/material ranges while rebasing them
  // into the selected BSP's local index array. Raw material data is never
  // reinterpreted as a texture or used to invent missing render geometry.
  const materialRanges = original.materialRanges?.flatMap((m) => {
    const from = Math.max(m.indexStart, start);
    const to = Math.min(m.indexStart + m.indexCount, end);
    return to > from ? [{ ...m, indexStart: from - start, indexCount: to - from }] : [];
  });
  return { ...original, indices: original.indices.slice(start, end), materialRanges };
}

type RegionBounds = { min: Vec3; max: Vec3 };
const regionBounds = new WeakMap<MeshData, (RegionBounds | null)[]>();

/** A stable region selection uses native placement masks where present.
 * Unassigned placements can join only when they fit exactly one region. */
export function levelSelection(inspection: MapInspection, scene: SceneObject[], bsp: number,
  nativeMask: (object: SceneObject) => number | undefined) {
  const mesh = inspection.renderMesh?.indices.length ? inspection.renderMesh : inspection.mesh;
  const parts = mesh.parts?.length ? mesh.parts : [{indexStart: 0, indexCount: mesh.indices.length}];
  let bounds = regionBounds.get(mesh);
  if (!bounds) {
    bounds = parts.map(part => {
      const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
      for (let i = part.indexStart; i < part.indexStart + part.indexCount; i++) {
        const offset = mesh.indices[i] * 3;
        for (let axis = 0; axis < 3; axis++) {
          const value = mesh.positions[offset + axis];
          min[axis] = Math.min(min[axis], value);
          max[axis] = Math.max(max[axis], value);
        }
      }
      return [...min, ...max].every(Number.isFinite) ? {min, max} : null;
    });
    regionBounds.set(mesh, bounds);
  }
  const selectedBounds = bsp < 0 ? bounds.filter(box => box !== null) : [bounds[bsp]].filter(box => box != null);
  const ids = scene.filter(object => {
    if (bsp < 0 || parts.length === 1) return true;
    const assigned = nativeMask(object);
    if (assigned !== undefined) return bsp < 16 && !!(assigned & (1 << bsp));
    const contains = (box: RegionBounds | null) => !!box && object.position.every((value, axis) =>
      value >= box.min[axis] - 0.05 && value <= box.max[axis] + 0.05);
    return contains(selectedBounds[0] ?? null) && !bounds.some((box, index) => index !== bsp && contains(box));
  }).map(object => object.id);
  return {bounds: selectedBounds, ids};
}

/** One project object, one actual asset; caller renders a diagnostic marker if unresolved. */
export function resolveObjectMesh(
  inspection: MapInspection | null,
  tagId: number | null,
  assetId: string | null,
  assets: Record<string, MeshData>,
): MeshData | undefined {
  if (assetId) return assets[assetId];
  if (tagId === null) return undefined;
  return inspection?.modelMeshes?.[String(tagId)];
}

/** Match SceneObjectVisual's source ownership and visibility. The parsed tag
 * index includes unplaced objects; their materials belong to their own asset
 * previews, not every world load. Camera/BSP changes never evict loaded data. */
export function sceneModelMeshes(inspection:MapInspection|null,objects:readonly SceneObject[],
  assets: Readonly<Record<string,MeshData>> = {}):MeshData[]{
  if(!inspection)return [];
  const meshes=new Set<MeshData>(),spartan=sourceSpartan(inspection);
  for(const object of objects){
    if(!object.visible||object.sourceModel)continue;
    const mesh=object.kind==='Player spawn'
      ?spartan?inspection.modelMeshes?.[spartan.id]:undefined
      :resolveObjectMesh(inspection,object.tagId,object.assetId,assets);
    if(object.assetId && !mesh?.materialRanges?.length)continue;
    if(mesh)meshes.add(mesh);
  }
  return [...meshes];
}

export function hasRenderGeometry(inspection: MapInspection | null): boolean {
  return Boolean(inspection?.renderMesh?.indices.length && inspection.renderMesh.positions.length);
}

/** Debug-only colors keyed by actual shader datum IDs; not imported bitmap colors. */
const shaderDebugColors = [
  '#719bb8', '#ca9a73', '#8bbf9e', '#c4b57f', '#ae91c4',
  '#7ab8b3', '#c5858d', '#9baa72', '#6fa9ce', '#d3a27b',
  '#b1b6c6', '#89aa89', '#d1b18a', '#8b9ec7', '#acb799',
];
export function shaderDebugColor(tagId: number): string {
  const hash = Math.imul(tagId ^ (tagId >>> 16), 0x45d9f3b) >>> 0;
  return shaderDebugColors[hash % shaderDebugColors.length];
}
export function shaderForTriangle(mesh: MeshData, faceIndex: number): number | null {
  if (!Number.isSafeInteger(faceIndex) || faceIndex < 0) return null;
  const indexOffset = faceIndex * 3;
  const range = mesh.materialRanges?.find(
    (r) => indexOffset >= r.indexStart && indexOffset + 3 <= r.indexStart + r.indexCount,
  );
  return range?.shaderTagId ?? null;
}
export function shaderLegend(mesh: MeshData | null): { tagId: number; color: string; triangles: number }[] {
  if (!mesh?.materialRanges?.length) return [];
  const counts = new Map<number, number>();
  for (const range of mesh.materialRanges) {
    if (!Number.isSafeInteger(range.shaderTagId) || range.indexCount < 0 || range.indexStart < 0) continue;
    counts.set(range.shaderTagId, (counts.get(range.shaderTagId) ?? 0) + range.indexCount / 3);
  }
  return [...counts].map(([tagId, triangles]) => ({ tagId, triangles, color: shaderDebugColor(tagId) }));
}
