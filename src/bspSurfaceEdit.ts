import { Vector3 } from 'three';
import type { MeshData, Vec3 } from './types';
import type { NativeSurfacePick } from './nativeSurfacePick';
import { nativeEdgePick } from './seamEdges';

export interface BspVertexEdit {
  bspIndex: number;
  original: Vec3;
  delta: Vec3;
}


export interface BspFaceExtrusion {
  bspIndex: number;
  original: [Vec3, Vec3, Vec3];
  delta: Vec3;
}


export interface BspGapFill {
  bspIndex: number;
  boundary: Vec3[];
}

const MAX_GAP_EDGES = 16;

// Match the native outline fan: keep every rim segment and prefer the
// diagonal that gives the thinnest triangle the most clearance.
function gapTriangles(boundary: Vec3[]): number[][] | null {
  if (boundary.length < 3 || boundary.length > MAX_GAP_EDGES ||
      boundary.some(point => point.some(axis => !Number.isFinite(axis)))) return null;
  const points = boundary.map(point => new Vector3(...point));
  const origin = points[0];
  const plane = new Vector3();
  for (let i = 1; i < points.length - 1; i++) {
    plane.add(points[i].clone().sub(origin).cross(points[i + 1].clone().sub(origin)));
  }
  if (plane.length() < 1e-8) return null;
  plane.normalize();
  const tolerance = Math.max(1, ...boundary.flat().map(Math.abs)) * 8 * 2 ** -23;
  if (points.some(point => Math.abs(point.clone().sub(origin).dot(plane)) > tolerance)) return null;
  for (let i = 0; i < points.length; i++) {
    const start = points[i];
    const edge = points[(i + 1) % points.length].clone().sub(start);
    const length = edge.length();
    if (length <= 1e-8 || points.some(point =>
      edge.clone().cross(point.clone().sub(start)).dot(plane) < -tolerance * length,
    )) return null;
  }
  let best: number[][] | null = null;
  let bestAltitude = 0;
  for (let start = 0; start < points.length; start++) {
    const triangles: number[][] = [];
    let altitude = Infinity;
    for (let i = 1; i < points.length - 1; i++) {
      const b = (start + i) % points.length, c = (b + 1) % points.length;
      const ab = points[b].clone().sub(points[start]), ac = points[c].clone().sub(points[start]);
      const area = ab.clone().cross(ac).dot(plane);
      if (area <= 1e-8) { altitude = 0; break; }
      altitude = Math.min(altitude, area / Math.sqrt(Math.max(
        ab.lengthSq(), ac.lengthSq(), points[b].distanceToSquared(points[c]),
      )));
      triangles.push([start, b, c]);
    }
    if (altitude > bestAltitude + 1e-10) {
      bestAltitude = altitude;
      best = triangles;
    }
  }
  return best;
}

function gapEdge(a: Vec3, b: Vec3) {
  return [a.join(','), b.join(',')].sort().join(';');
}

/** Find the single small open rim through the highlighted native edges. */
export function selectedBspGap(mesh: MeshData, picks: readonly NativeSurfacePick[]): BspGapFill {
  const bspIndex = picks[0]?.bspIndex;
  if (picks.length < 2 || picks.some(pick => pick.bspIndex !== bspIndex || !pick.edgeIds)) {
    throw Error('Select at least two edges of one BSP opening.');
  }
  const rim = new Map<string, { from: Vec3; to: Vec3; count: number }>();
  for (const range of mesh.materialRanges?.filter(range => range.bspIndex === bspIndex) ?? []) {
    for (let i = range.indexStart; i + 2 < range.indexStart + range.indexCount; i += 3) {
      const points = mesh.indices.slice(i, i + 3).map(id => bspVertexPoint(mesh, id));
      points.forEach((from, j) => {
        const to = points[(j + 1) % 3], key = gapEdge(from, to);
        const prior = rim.get(key);
        if (prior) prior.count++;
        else rim.set(key, { from, to, count: 1 });
      });
    }
  }
  const selected = picks.map(pick => {
    const [a, b] = pick.edgeIds!;
    return gapEdge(bspVertexPoint(mesh, a), bspVertexPoint(mesh, b));
  });
  const incoming = new Map<string, Vec3 | null>(), outgoing = new Set<string>(), branches = new Set<string>();
  for (const edge of rim.values()) {
    if (edge.count !== 1) continue;
    const to = edge.to.join(','), from = edge.from.join(',');
    incoming.set(to, incoming.has(to) ? null : edge.from);
    if (outgoing.has(from)) branches.add(from);
    outgoing.add(from);
  }
  const first = rim.get(selected[0]);
  const failure = 'Select edges on one open rim of up to 16 edges. Shared or branching edges cannot close a gap.';
  if (!first || selected.some(key => rim.get(key)?.count !== 1)) throw Error(failure);
  const boundary = [first.to, first.from];
  const matched = new Set([selected[0]]);
  while (boundary.length <= MAX_GAP_EDGES) {
    const last = boundary.at(-1)!;
    const next = incoming.get(last.join(','));
    if (!next || branches.has(last.join(','))) throw Error(failure);
    matched.add(gapEdge(next, last));
    if (next.join(',') === boundary[0].join(',')) {
      if (branches.has(next.join(',')) || selected.some(key => !matched.has(key))) throw Error(failure);
      if (!gapTriangles(boundary)) throw Error('The gap needs a flat, convex rim with usable edges.');
      return { bspIndex, boundary };
    }
    if (boundary.some(point => point.join(',') === next.join(','))) throw Error(failure);
    boundary.push(next);
  }
  throw Error(failure);
}

export function applyBspGapFill(mesh: MeshData, fill: BspGapFill): MeshData {
  const triangles = gapTriangles(fill.boundary)?.flat();
  if (!triangles) return mesh;
  const key = (from: Vec3, to: Vec3) => from.join(',') + ';' + to.join(',');
  const directed = new Map(fill.boundary.map((point, index) =>
    [key(fill.boundary[(index + 1) % fill.boundary.length], point), index],
  ));
  const ids: (number | undefined)[] = fill.boundary.map(() => undefined);
  let material: NonNullable<MeshData['materialRanges']>[number] | undefined;
  for (const range of mesh.materialRanges ?? []) {
    if (range.bspIndex !== fill.bspIndex) continue;
    for (let at = range.indexStart; at + 2 < range.indexStart + range.indexCount; at += 3) {
      for (let edge = 0; edge < 3; edge++) {
        const from = bspVertexPoint(mesh, mesh.indices[at + edge]);
        const toId = mesh.indices[at + (edge + 1) % 3];
        const to = bspVertexPoint(mesh, toId);
        if (directed.has(key(to, from))) return mesh;
        const index = directed.get(key(from, to));
        if (index === undefined) continue;
        if (ids[index] !== undefined) return mesh;
        ids[index] = toId;
        if (index === 0) material = range;
      }
    }
  }
  if (!material || ids.some(id => id === undefined)) return mesh;
  return { ...mesh, indices: [...mesh.indices, ...triangles.map(index => ids[index]!)],
    materialRanges: [...(mesh.materialRanges ?? []), {
      ...material, indexStart: mesh.indices.length, indexCount: triangles.length,
      lightmapPage: -1, hasLightmapUvs: false, hasIncidentRadiosity: false,
    }] };
}

export function extrudeBspFace(mesh: MeshData, face: BspFaceExtrusion): MeshData {
  const key = (points: Vec3[]) => points.map(point => point.join(',')).sort().join(';');
  const wanted = key(face.original);
  const range = mesh.materialRanges?.find(range => range.bspIndex === face.bspIndex &&
    Array.from({length: range.indexCount / 3}, (_, i) => range.indexStart + i * 3).some(at =>
      key(mesh.indices.slice(at, at + 3).map(id => bspVertexPoint(mesh, id))) === wanted));
  if (!range) return mesh;
  let at = range.indexStart;
  while (key(mesh.indices.slice(at, at + 3).map(id => bspVertexPoint(mesh, id))) !== wanted) at += 3;
  const ids = mesh.indices.slice(at, at + 3);
  const old = ids.map(id => bspVertexPoint(mesh, id));
  const cap = old.map(point => point.map((axis, i) => axis + face.delta[i]) as Vec3);
  const next = { ...mesh, indices: mesh.indices.slice(), positions: mesh.positions.slice(),
    normals: mesh.normals?.slice(), uvs: mesh.uvs?.slice(), lightmapUvs: mesh.lightmapUvs?.slice() };
  const emit = (points: Vec3[], uv: number[][]) => {
    const n = [points[1].map((axis, i) => axis - points[0][i]), points[2].map((axis, i) => axis - points[0][i])];
    const cross = [n[0][1]*n[1][2]-n[0][2]*n[1][1], n[0][2]*n[1][0]-n[0][0]*n[1][2], n[0][0]*n[1][1]-n[0][1]*n[1][0]];
    const length = Math.hypot(...cross);
    if (length < 1e-8) throw Error('That extrusion collapses a BSP wall.');
    const first = next.positions.length / 3;
    for (const [i, point] of points.entries()) {
      next.positions.push(...point);
      next.normals?.push(...cross.map(value => value / length));
      next.uvs?.push(...uv[i]);
      next.lightmapUvs?.push(0, 0);
    }
    return [first, first + 1, first + 2];
  };
  const capUv = ids.map(id => mesh.uvs?.slice(id*2, id*2+2) ?? [0, 0]);
  next.indices.splice(at, 3, ...emit(cap, capUv));
  const sideStart = next.indices.length;
  const depth = Math.hypot(...face.delta);
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3;
    const width = Math.hypot(...old[a].map((axis, i) => axis - old[b][i]));
    next.indices.push(...emit([old[a], old[b], cap[b]], [[0,0], [width,0], [width,depth]]),
      ...emit([old[a], cap[b], cap[a]], [[0,0], [width,depth], [0,depth]]));
  }
  next.materialRanges = [...(mesh.materialRanges ?? []),
    {...range, indexStart: sideStart, indexCount: 18, lightmapPage: -1, hasLightmapUvs: false, hasIncidentRadiosity: false}];
  return next;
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

export function marqueeBspPicks(mesh: MeshData, hash: string, part: BspSurfacePart,
  contains: (position: Vec3) => boolean, initial: NativeSurfacePick[] = []): NativeSurfacePick[] {
  const picks = new Map<string, NativeSurfacePick>();
  const identify = (pick: NativeSurfacePick) => pick.bspIndex + ':' +
    (part === 'face' ? pick.triangle : pickedBspVertices(pick, part).map(id => bspVertexPoint(mesh, id).join(',')).sort().join(';'));
  for (const pick of initial) picks.set(identify(pick), pick);
  for (let index = 0; index + 2 < mesh.indices.length && picks.size < 1024; index += 3) {
    const [a, b, c] = mesh.indices.slice(index, index + 3).map(id => bspVertexPoint(mesh, id));
    const midpoint = (left: Vec3, right: Vec3) => left.map((value, i) => (value + right[i]) / 2) as Vec3;
    const points = part === 'edge' ? [midpoint(a, b), midpoint(b, c), midpoint(c, a)]
      : part === 'vertex' ? [a, b, c] : [a.map((value, i) => (value + b[i] + c[i]) / 3) as Vec3];
    for (const point of points) {
      if (!contains(point)) continue;
      const pick = nativeEdgePick(mesh, hash, index / 3, point);
      if (pick) picks.set(identify(pick), pick);
    }
  }
  return [...picks.values()];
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
  let positions: MeshData['positions'] | undefined;
  const editedX = new Set<number>();
  const byBsp = new Map<number, Map<string, Vec3>>();
  for (const edit of edits) {
    const group = byBsp.get(edit.bspIndex) ?? new Map<string, Vec3>();
    editedX.add(edit.original[0]);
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
      if (!editedX.has(mesh.positions[id*3]) || visited.has(id)) continue;
      visited.add(id);
      const point = bspVertexPoint(mesh, id), displacement = group.get(point.join(','));
      if (!displacement) continue;
      positions ??= mesh.positions.slice();
      for (let axis = 0; axis < 3; axis++) positions[id*3+axis] = point[axis] + displacement[axis];
      moved.add(id);
    }
  }
  if (!positions) return mesh;
  const next = { ...mesh, positions };
  const adjustedNormals = mesh.normals?.slice();
  const sums = new Map<number, number[]>();
  for (let at = 0; at + 2 < mesh.indices.length; at += 3) {
    if (!moved.has(mesh.indices[at]) && !moved.has(mesh.indices[at+1]) && !moved.has(mesh.indices[at+2])) continue;
    const before = normal(mesh,at), after = normal(next,at);
    if (Math.hypot(...before) > 1e-8 &&
        (Math.hypot(...after) <= 1e-8 || before.reduce((dot,axis,i) => dot + axis*after[i],0) <= 0))
      throw Error('That move would flatten or flip a BSP face.');
    if (!adjustedNormals) continue;
    const triangle = mesh.indices.slice(at, at + 3);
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
