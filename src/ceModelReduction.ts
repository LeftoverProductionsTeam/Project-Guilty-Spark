import type { MeshData } from './types';

export interface CeMeshReduction {
  indices: number[];
  /** Index counts in original OBJ part order. */
  partCounts: number[];
  /** Largest relative meshoptimizer error across parts. */
  error: number;
}

export interface ReductionInput {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Float64Array;
  partCounts: number[];
  targetTriangles: number;
  maxError: number;
}

function prepare(mesh: MeshData, targetTriangles: number, maxError: number): ReductionInput {
  const { positions, uvs, indices, parts } = mesh;
  if (!Number.isInteger(targetTriangles) || targetTriangles < 4 || targetTriangles > 4096 ||
      !(maxError > 0 && maxError <= 1) || !Number.isFinite(maxError)) {
    throw new Error('Choose 4–4096 triangles and a maximum error above 0% and up to 100%.');
  }
  if (mesh.source !== 'obj' || mesh.rig || !positions.length || positions.length % 3 ||
      positions.length > 3_000_000 || indices.length > 6_000_000 || indices.length % 3 ||
      !uvs || uvs.length !== positions.length / 3 * 2) {
    throw new Error('Reduction requires a static OBJ with complete UVs and valid mesh streams within import limits.');
  }
  if (indices.length <= targetTriangles * 3) throw new Error('Choose a target below the original triangle count.');
  if (!parts?.length || parts.length > 8192) throw new Error('Invalid OBJ material parts.');
  if (parts.length > targetTriangles) throw new Error('Allow at least one triangle per OBJ material part.');
  let offset = 0;
  const partCounts = parts.map(({ indexStart, indexCount }) => {
    if (indexStart !== offset || !Number.isSafeInteger(indexCount) || indexCount <= 0 || indexCount % 3) {
      throw new Error('OBJ material parts must cover consecutive complete triangles.');
    }
    offset += indexCount;
    return indexCount;
  });
  if (offset !== indices.length) throw new Error('OBJ material parts do not cover the index stream.');

  // Transfer private copies only. Keep fractional and out-of-range indices intact for worker validation.
  return { positions: new Float32Array(positions), uvs: new Float32Array(uvs),
    indices: new Float64Array(indices), partCounts, targetTriangles, maxError };
}

export async function reduceCeMesh(mesh: MeshData, targetTriangles: number, maxError: number): Promise<CeMeshReduction> {
  const input = prepare(mesh, targetTriangles, maxError);
  const { reducePacked } = await import('./ceModelReduction.worker');
  return reducePacked(input);
}

let running = false;

export async function reduceCeMeshInWorker(
  mesh: MeshData, targetTriangles: number, maxError: number, signal?: AbortSignal,
): Promise<CeMeshReduction> {
  signal?.throwIfAborted();
  if (running) throw new Error('Finish or cancel the current OBJ reduction first.');
  const input = prepare(mesh, targetTriangles, maxError);
  const worker = new Worker(new URL('./ceModelReduction.worker.ts', import.meta.url), { type: 'module' });
  running = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: () => void;
  try {
    return await new Promise<CeMeshReduction>((resolve, reject) => {
      abort = () => reject(signal?.reason ?? new DOMException('Reduction cancelled.', 'AbortError'));
      signal?.addEventListener('abort', abort, { once: true });
      timer = setTimeout(() => reject(new Error('OBJ reduction timed out after 60 seconds. Try a smaller source mesh.')), 60_000);
      worker.onerror = worker.onmessageerror = () => reject(new Error('Could not run the OBJ reduction worker.'));
      worker.onmessage = ({ data }: MessageEvent<CeMeshReduction | { failure: string }>) => {
        if ('failure' in data) reject(new Error(data.failure));
        else resolve(data);
      };
      worker.postMessage(input, [input.positions.buffer, input.uvs.buffer, input.indices.buffer]);
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort!);
    worker.terminate();
    running = false;
  }
}
