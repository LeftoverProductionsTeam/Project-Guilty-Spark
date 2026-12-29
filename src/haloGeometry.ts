import { Box3, BufferGeometry, EdgesGeometry, Float32BufferAttribute, Sphere, Uint32BufferAttribute, Vector3 } from 'three';
import type { MeshData } from './types';

/** Outline creases without shifting collision relative to its render model. */
export function collisionEdges(shape:Pick<MeshData,'positions'|'indices'>) {
  const source=new BufferGeometry();
  source.setAttribute('position',new Float32BufferAttribute(shape.positions,3));
  source.setIndex(shape.indices);
  try{return new EdgesGeometry(source,1);}
  finally{source.dispose();}
}

/** Convert cached Halo faces to the renderer's front-face convention. Keep the
 * authored normals, vertex/UV order and triangle slots (material/pick IDs).
 * Workshop geometry already uses its author's convention and is left alone. */
export function renderIndices(mesh: MeshData): number[] {
  if (!/^halo-(?:render|model)/.test(mesh.source) || mesh.normals?.length !== mesh.positions.length)
    return mesh.indices;
  const result = mesh.indices.slice(),
    p = mesh.positions,
    n = mesh.normals;
  const valid = (v: number) => Number.isSafeInteger(v) && v >= 0 && v + 2 < p.length;
  for (let i = 0; i + 2 < result.length; i += 3) {
    const a = result[i]*3, b = result[i+1]*3, c = result[i+2]*3;
    if (!valid(a) || !valid(b) || !valid(c)) continue;
    const ux = p[b] - p[a],
      uy = p[b + 1] - p[a + 1],
      uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a],
      vy = p[c + 1] - p[a + 1],
      vz = p[c + 2] - p[a + 2];
    const dot =
      (uy * vz - uz * vy) * (n[a] + n[b] + n[c]) +
      (uz * vx - ux * vz) * (n[a + 1] + n[b + 1] + n[c + 1]) +
      (ux * vy - uy * vx) * (n[a + 2] + n[b + 2] + n[c + 2]);
    if (dot < -1e-12) [result[i + 1], result[i + 2]] = [result[i + 2], result[i + 1]];
  }
  return result;
}

type BspMeshPart = { geometry: BufferGeometry; sourceFaces: Uint32Array };
type IndexRange = { start: number; count: number };
type MaterialDraw = { slot: number; ranges: IndexRange[] };

const validRange = (start: number, count: number, limit: number) =>
  Number.isSafeInteger(start) && Number.isSafeInteger(count) && start >= 0 &&
  count >= 0 && start % 3 === 0 && count % 3 === 0 && start + count <= limit;

function materialDrawGeometry(source: BufferGeometry, draws: MaterialDraw[]): BspMeshPart {
  const indices = source.getIndex()!;
  const positions = source.getAttribute('position');
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  const size = draws.reduce((total, {ranges}) =>
    ranges.reduce((sum, range) => sum + range.count, total), 0);
  const ordered = new Uint32Array(size);
  const sourceFaces = new Uint32Array(size / 3);
  const bounds = new Box3();
  const point = new Vector3();
  let next = 0;
  for (const {slot, ranges} of draws) {
    const start = next;
    for (const range of ranges) {
      for (let index = range.start; index < range.start + range.count; index += 3) {
        sourceFaces[next / 3] = index / 3;
        for (let lane = 0; lane < 3; lane++) {
          const vertex = indices.getX(index + lane);
          ordered[next++] = vertex;
          bounds.expandByPoint(point.fromBufferAttribute(positions, vertex));
        }
      }
    }
    geometry.addGroup(start, next - start, slot);
  }
  geometry.setIndex(new Uint32BufferAttribute(ordered, 1));
  geometry.boundingBox = bounds;
  geometry.boundingSphere = bounds.getBoundingSphere(new Sphere());
  return {geometry, sourceFaces};
}

/** Merge repeated opaque material submissions within one object. Separate
 * blended draws keep their order and the object's original sort position. */
export function batchOpaqueObjectGeometry(
  source: BufferGeometry,
  opaque: readonly boolean[],
): BspMeshPart | null {
  const index = source.getIndex();
  if (!index || !source.getAttribute('position') || source.groups.length < 2) return null;
  const draws: MaterialDraw[] = [];
  const bySlot = new Map<number, MaterialDraw>();
  let combined = false;
  for (const { start, count, materialIndex: slot = 0 } of source.groups) {
    if (!validRange(start, count, index.count)) return null;
    if (!count) continue;
    const range = { start, count };
    const repeat = opaque[slot] ? bySlot.get(slot) : undefined;
    if (repeat) {
      repeat.ranges.push(range);
      combined = true;
    } else {
      const draw = { slot, ranges: [range] };
      draws.push(draw);
      if (opaque[slot]) bySlot.set(slot, draw);
    }
  }
  if (!combined) return null;
  const batch = materialDrawGeometry(source, draws);
  // Native shadows still use one drawable per object. Preserve its previous
  // sort position, including any vertices excluded by the material groups.
  if (!source.boundingSphere) source.computeBoundingSphere();
  batch.geometry.boundingSphere = source.boundingSphere;
  return batch;
}

/**
 * Draw opaque terrain in BSP-local material batches. Every mesh shares the
 * original vertex streams. Preserve ordered translucent draws in one mesh,
 * and retain the original triangle number for selection and shader picks.
 */
export function batchBspGeometry(
  source: BufferGeometry,
  parts: MeshData['parts'],
  opaque: readonly boolean[],
): BspMeshPart[] | null {
  const indices = source.getIndex();
  const positions = source.getAttribute('position');
  if (!indices || !positions || !parts || parts.length === 0) return null;

  let boundary = 0;
  for (const part of parts) {
    if (part.indexStart !== boundary || !validRange(part.indexStart, part.indexCount, indices.count)) return null;
    boundary += part.indexCount;
  }
  if (boundary !== indices.count) return null;

  const groups = source.groups.length ? source.groups : [{start: 0, count: indices.count, materialIndex: 0}];
  if (groups.some(group => !validRange(group.start, group.count, indices.count))) return null;
  const output: BspMeshPart[] = [];
  const append = (draws: MaterialDraw[]) => output.push(materialDrawGeometry(source, draws));
  for (const part of parts) {
    const batches = new Map<number, IndexRange[]>();
    for (const group of groups) {
      const slot = group.materialIndex ?? 0;
      if (!opaque[slot]) continue;
      const start = Math.max(part.indexStart, group.start);
      const end = Math.min(part.indexStart + part.indexCount, group.start + group.count);
      if (end <= start) continue;
      const ranges = batches.get(slot);
      const range = {start, count: end - start};
      if (ranges) ranges.push(range);
      else batches.set(slot, [range]);
    }
    if (batches.size) append([...batches].map(([slot, ranges]) => ({slot, ranges})));
  }
  const translucent = groups.filter(group => group.count && !opaque[group.materialIndex ?? 0]);
  if (translucent.length) {
    append(translucent.map(group => ({slot: group.materialIndex ?? 0, ranges: [group]})));
    // Keep the old sort position for blends across different regions.
    if (!source.boundingSphere) source.computeBoundingSphere();
    output.at(-1)!.geometry.boundingSphere = source.boundingSphere;
  }
  return output.length ? output : null;
}
