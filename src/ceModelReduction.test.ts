import { expect, it, vi } from 'vitest';
import { reduceCeMesh, reduceCeMeshInWorker } from './ceModelReduction';
import type { MeshData } from './types';

// Adjacent grids with separate UV islands. Every island maps the full unit square.
function grids(side: number, parts: number): MeshData {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const ranges: NonNullable<MeshData['parts']> = [];
  for (let part = 0; part < parts; part++) {
    const base = positions.length / 3, indexStart = indices.length;
    for (let y = 0; y <= side; y++) {
      for (let x = 0; x <= side; x++) {
        positions.push(part * side + x, y, 0);
        uvs.push(x / side, y / side);
        if (x && y) {
          const d = base + y * (side + 1) + x, b = d - side - 1;
          indices.push(b - 1, b, d, b - 1, d, d - 1);
        }
      }
    }
    ranges.push({ name: 'surface' + part, indexStart, indexCount: indices.length - indexStart });
  }
  return { source: 'obj', label: 'grid', positions, uvs, indices, parts: ranges };
}

it('reduces a high-poly OBJ within CE limits using original vertices without mutating its streams', async () => {
  const mesh = grids(48, 1);
  const before = structuredClone(mesh);
  const result = await reduceCeMesh(mesh, 1024, 0.01);
  expect(mesh).toEqual(before);
  expect(result.indices.length).toBeGreaterThan(0);
  expect(result.indices.length).toBeLessThanOrEqual(3072);
  expect(result.indices.length % 3).toBe(0);
  expect(result.indices.every(id => Number.isInteger(id) && id >= 0 && id < 49 * 49)).toBe(true);
  expect(result.partCounts).toEqual([result.indices.length]);
  expect(result.error).toBeGreaterThanOrEqual(0);
  expect(result.error).toBeLessThanOrEqual(0.01);
});

it('keeps both sides of a split UV seam and preserves material membership and outer borders', async () => {
  const mesh = grids(8, 2);
  const result = await reduceCeMesh(mesh, 128, 0.05);
  const [a, b] = result.partCounts;
  expect(a + b).toBe(result.indices.length);
  expect(a + b).toBeLessThanOrEqual(384);
  const left = result.indices.slice(0, a), right = result.indices.slice(a);
  expect(left.every(i => i < 81)).toBe(true);
  expect(right.every(i => i >= 81 && i < 162)).toBe(true);
  for (let row = 0; row < 9; row++) {
    expect(left).toContain(9 * row);
    expect(left).toContain(9 * row + 8);
    expect(right).toContain(81 + 9 * row);
    expect(right).toContain(81 + 9 * row + 8);
  }
});

it('rejects unreachable budgets without dropping material parts or cutting faces', async () => {
  await expect(reduceCeMesh(grids(1, 5), 4, 1)).rejects.toThrow(/one triangle per/);
  await expect(reduceCeMesh(grids(1, 4), 4, 1)).rejects.toThrow(/triangle target/);
  await expect(reduceCeMesh(grids(2, 1), 8, 0.01)).rejects.toThrow(/below/);
});

it('rejects malformed OBJ streams before passing indices to WebAssembly', async () => {
  const mesh = grids(2, 1);
  await expect(reduceCeMesh(mesh, 4097, 1)).rejects.toThrow(/4096/);
  await expect(reduceCeMesh(mesh, 4, NaN)).rejects.toThrow(/error/);
  await expect(reduceCeMesh({ ...mesh, uvs: [] }, 4, 1)).rejects.toThrow(/UV/);
  for (const bad of [NaN, -1, 0.5, 9, 2 ** 32]) {
    mesh.indices[0] = bad;
    await expect(reduceCeMesh(mesh, 4, 1)).rejects.toThrow(/vertex index/);
  }
  mesh.indices[0] = mesh.indices[1];
  await expect(reduceCeMesh(mesh, 4, 1)).rejects.toThrow(/zero-area/);
  mesh.positions[0] = Infinity;
  await expect(reduceCeMesh(mesh, 4, 1)).rejects.toThrow(/position/);
  mesh.parts![0].indexStart = 3;
  await expect(reduceCeMesh(mesh, 4, 1)).rejects.toThrow(/consecutive/);
});

it('terminates an in-flight worker on abort and timeout and releases the active slot', async () => {
  const terminate = vi.fn();
  vi.useFakeTimers();
  vi.stubGlobal('Worker', class {
    terminate = terminate;
    postMessage() {}
  });
  try {
    const controller = new AbortController();
    const mesh = grids(2, 1);
    const first = reduceCeMeshInWorker(mesh, 4, 1, controller.signal);
    await expect(reduceCeMeshInWorker(mesh, 4, 1)).rejects.toThrow(/cancel/);
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await expect(reduceCeMeshInWorker(mesh, 4, 1, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    const second = reduceCeMeshInWorker(mesh, 4, 1);
    vi.advanceTimersByTime(60_000);
    await expect(second).rejects.toThrow(/timed out/);
    expect(terminate).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
