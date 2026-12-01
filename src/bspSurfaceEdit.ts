import type { MeshData, Vec3 } from './types';
import type { NativeSurfacePick } from './nativeSurfacePick';

export interface BspVertexEdit {
  bspIndex: number;
  original: Vec3;
  delta: Vec3;
}

export type BspSurfacePart = 'face' | 'edge' | 'vertex';

export function pickedBspVertices(pick: NativeSurfacePick, part: BspSurfacePart): number[] {
  if (!pick.vertexIds || !pick.faceVertices) return [];
  if (part === 'face') return pick.vertexIds;
  if (part === 'edge') return pick.edgeIds ?? [];
  const distance = (point: Vec3) => point.reduce((n, value, axis) => n + (value - pick.point[axis]) ** 2, 0);
  let nearest = 0;
  for (let i = 1; i < 3; i++) if (distance(pick.faceVertices[i]) < distance(pick.faceVertices[nearest])) nearest = i;
  return [pick.vertexIds[nearest]];
}

export function bspVertexPoint(mesh: MeshData, id: number): Vec3 {
  return mesh.positions.slice(id * 3, id * 3 + 3) as Vec3;
}

const key = (bsp: number, point: Vec3) => bsp + ':' + point.join(',');

export function selectBspSurface(picks: readonly NativeSurfacePick[], pick: NativeSurfacePick,
  part: BspSurfacePart, additive: boolean, source: MeshData | null): NativeSurfacePick[] {
  if (!additive) return [pick];
  const identity = (entry: NativeSurfacePick) => {
    if (part === 'face' || !source) return String(entry.triangle);
    return pickedBspVertices(entry, part).map(id => bspVertexPoint(source, id).join(',')).sort().join(';');
  };
  const candidates = picks.filter(entry => entry.sourceHash === pick.sourceHash);
  const selected = identity(pick);
  const index = candidates.findIndex(entry => entry.bspIndex === pick.bspIndex && identity(entry) === selected);
  if (index < 0) return [...candidates, pick];
  return candidates.filter((_, i) => i !== index);
}

// Same-position vertices in one BSP move together even when a UV seam duplicates their IDs.
export function groupBspSelection(picks: readonly NativeSurfacePick[], part: BspSurfacePart, source: MeshData) {
  const groups = new Map<number, Map<string, number>>();
  for (const pick of picks) {
    const vertices = groups.get(pick.bspIndex) ?? new Map<string, number>();
    for (const id of pickedBspVertices(pick, part)) vertices.set(bspVertexPoint(source, id).join(','), id);
    groups.set(pick.bspIndex, vertices);
  }
  return [...groups].map(([bspIndex, vertices]) => ({bspIndex, ids: [...vertices.values()]}));
}

export function moveBspVertices(edits: BspVertexEdit[], source: MeshData, bspIndex: number, ids: number[], delta: Vec3) {
  const next = new Map(edits.map(edit => [key(edit.bspIndex, edit.original), edit]));
  const points = new Map(ids.map(id => {
    const point = bspVertexPoint(source, id);
    return [key(bspIndex, point), point];
  }));
  for (const [id, original] of points) {
    if (original.length !== 3 || !original.every(Number.isFinite)) throw Error('The selected BSP vertex is unavailable.');
    const prior = next.get(id)?.delta ?? [0, 0, 0];
    const value = prior.map((axis, i) => Math.round((axis + delta[i]) * 1e5) / 1e5) as Vec3;
    if (value.some(axis => !Number.isFinite(axis) || Math.abs(axis) > 1024)) throw Error('The BSP move exceeds the draft geometry limits.');
    if (Math.hypot(...value) > 1e-5) next.set(id, { bspIndex, original, delta: value });
    else next.delete(id);
  }
  if (next.size > 4096) throw Error('This BSP draft already has 4096 moved points.');
  return [...next.values()];
}

function normal(mesh: MeshData, triangle: number) {
  const [a,b,c] = mesh.indices.slice(triangle, triangle + 3).map(id => bspVertexPoint(mesh,id));
  const u = b.map((axis,i) => axis - a[i]), v = c.map((axis,i) => axis - a[i]);
  return [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
}

export function applyBspVertexEdits(mesh: MeshData, edits: readonly BspVertexEdit[]): MeshData {
  if (!edits.length) return mesh;
  const positions = mesh.positions.slice();
  const next = { ...mesh, positions };
  const byBsp = new Map<number, Map<string, Vec3>>();
  for (const edit of edits) {
    const group = byBsp.get(edit.bspIndex) ?? new Map<string, Vec3>();
    group.set(edit.original.join(','), edit.delta);
    byBsp.set(edit.bspIndex, group);
  }
  const moved = new Set<number>();
  const visited = new Set<number>();
  for (const range of mesh.materialRanges ?? []) {
    const group = byBsp.get(range.bspIndex ?? -1);
    if (!group) continue;
    for (let i = range.indexStart; i < range.indexStart + range.indexCount; i++) {
      const id = mesh.indices[i];
      if (visited.has(id)) continue;
      visited.add(id);
      const point = bspVertexPoint(mesh, id), displacement = group.get(point.join(','));
      if (!displacement) continue;
      for (let axis = 0; axis < 3; axis++) positions[id*3+axis] = point[axis] + displacement[axis];
      moved.add(id);
    }
  }
  if (!moved.size) return mesh;
  const adjustedNormals = mesh.normals?.slice();
  const sums = new Map<number, number[]>();
  for (let at = 0; at + 2 < mesh.indices.length; at += 3) {
    const triangle = mesh.indices.slice(at, at + 3);
    if (!triangle.some(id => moved.has(id))) continue;
    const before = normal(mesh,at), after = normal(next,at);
    if (Math.hypot(...before) > 1e-8 &&
        (Math.hypot(...after) <= 1e-8 || before.reduce((dot,axis,i) => dot + axis*after[i],0) <= 0))
      throw Error('That move would flatten or flip a BSP face.');
    if (!adjustedNormals) continue;
    const orientation = triangle.reduce((dot,id) =>
      dot + before.reduce((sum,axis,i) => sum + axis*mesh.normals![id*3+i],0),0) < 0 ? -1 : 1;
    for (const id of triangle) {
      const prior = sums.get(id) ?? [0,0,0];
      sums.set(id, prior.map((axis,i) => axis + after[i]*orientation));
    }
  }
  if (adjustedNormals) for (const [id, value] of sums) {
    const length = Math.hypot(...value);
    if (length > 1e-8) for (let axis = 0; axis < 3; axis++) adjustedNormals[id*3+axis] = value[axis]/length;
  }
  return { ...next, normals: adjustedNormals };
}
