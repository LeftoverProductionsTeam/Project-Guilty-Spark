import type { CeMeshReduction, ReductionInput } from './ceModelReduction';
// @ts-expect-error Three r186 bundles meshoptimizer 1.1 (MIT) without a simplifier declaration.
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

const optimizer: {
  supported: boolean;
  ready: Promise<unknown>;
  generatePositionRemap(positions: Float32Array, stride: number): Uint32Array;
  simplifyWithAttributes(
    indices: Uint32Array, positions: Float32Array, stride: number, attributes: Float32Array,
    attrStride: number, weights: number[], locks: Uint8Array, target: number, error: number,
    flags: string[],
  ): [Uint32Array, number];
} = MeshoptSimplifier;

function checkFaces(p: Float32Array, indices: Float64Array | Uint32Array) {
  for (const i of indices) {
    if (!Number.isInteger(i) || i < 0 || i >= p.length / 3) throw new Error('Invalid OBJ vertex index.');
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2];
    const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2];
    const u = p[c] - p[a], v = p[c + 1] - p[a + 1], w = p[c + 2] - p[a + 2];
    if (y * w === z * v && z * u === x * w && x * v === y * u) {
      throw new Error('OBJ reduction encountered a zero-area triangle.');
    }
  }
}

export async function reducePacked(input: ReductionInput): Promise<CeMeshReduction> {
  const { positions, uvs, indices, partCounts, targetTriangles, maxError } = input;
  if (!optimizer.supported) throw new Error('OBJ reduction requires WebAssembly support.');
  await optimizer.ready;
  for (const stream of [positions, uvs]) {
    for (const value of stream) {
      if (!Number.isFinite(value) || Math.abs(value) > 1e7) throw new Error('Invalid OBJ position or UV coordinate.');
    }
  }
  checkFaces(positions, indices);

  // Split UV/normal vertices and vertices shared between materials must stay in place.
  const representative = optimizer.generatePositionRemap(positions, 3);
  const locked = new Uint8Array(representative.length);
  for (let i = 0; i < representative.length; i++) {
    if (representative[i] !== i) locked[representative[i]] = locked[i] = 1;
  }
  const owner = new Uint16Array(locked.length);
  let start = 0;
  for (const [part, count] of partCounts.entries()) {
    for (const id of indices.subarray(start, start + count)) {
      if (owner[id] && owner[id] !== part + 1) locked[id] = 1;
      owner[id] = part + 1;
    }
    start += count;
  }

  // Compact each part independently so many small materials never rescan the entire vertex buffer.
  const local = new Uint32Array(locked.length);
  const result: CeMeshReduction = { indices: [], partCounts: [], error: 0 };
  const extra = targetTriangles - partCounts.length;
  const total = indices.length / 3 - partCounts.length;
  let cumulative = 0, allocated = 0;
  start = 0;
  for (const count of partCounts) {
    // Reserve one triangle per part, then divide the rest proportionally without rounding drift.
    cumulative += count / 3 - 1;
    const next = Math.floor(extra * cumulative / total);
    const budget = 3 * (1 + next - allocated);
    allocated = next;
    const source = indices.subarray(start, start + count);
    start += count;
    if (budget === count) {
      for (const id of source) result.indices.push(id);
      result.partCounts.push(count);
      continue;
    }
    const ids = new Uint32Array(Math.min(count, locked.length));
    const faces = new Uint32Array(count);
    let size = 0;
    for (let i = 0; i < count; i++) {
      const id = source[i];
      if (!local[id]) {
        ids[size++] = id;
        local[id] = size;
      }
      faces[i] = local[id] - 1;
    }
    const p = new Float32Array(3 * size), uv = new Float32Array(2 * size), locks = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      const id = ids[i];
      local[id] = 0;
      locks[i] = locked[id];
      for (let j = 0; j < 3; j++) p[3 * i + j] = positions[3 * id + j];
      for (let j = 0; j < 2; j++) uv[2 * i + j] = uvs[2 * id + j];
    }
    // Penalize long thin triangles when many coplanar collapses have the
    // same surface error. Flat grids can otherwise produce collinear faces.
    const [reduced, error] = optimizer.simplifyWithAttributes(
      faces, p, 3, uv, 2, [0.1, 0.1], locks, budget, maxError, ['LockBorder', 'RegularizeLight'],
    );
    if (!reduced.length || reduced.length % 3 || reduced.length > count ||
        !Number.isFinite(error) || error < 0 || error > Math.fround(maxError)) {
      throw new Error('Reduction could not preserve every material within the chosen error limit.');
    }
    if (result.indices.length + reduced.length > targetTriangles * 3) {
      throw new Error('Cannot reach the triangle target while preserving seams. Increase the target or maximum error.');
    }
    checkFaces(p, reduced);
    for (const id of reduced) result.indices.push(ids[id]);
    result.partCounts.push(reduced.length);
    result.error = Math.max(result.error, error);
  }
  if (result.indices.length > targetTriangles * 3) {
    throw new Error('Cannot reach the triangle target. Increase the target or maximum error.');
  }
  return result;
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  self.onmessage = async ({ data }: MessageEvent<ReductionInput>) => {
    try {
      self.postMessage(await reducePacked(data));
    } catch (error) {
      self.postMessage({ failure: error instanceof Error ? error.message : 'OBJ reduction failed.' });
    }
  };
}
