import { describe, expect, it } from 'vitest';
import {
  BufferGeometry,
  Float32BufferAttribute,
  FrontSide,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Vector3,
} from 'three';
import { batchBspGeometry, batchOpaqueObjectGeometry, renderIndices } from './haloGeometry';
import type { MeshData } from './types';

const source: MeshData = {
  source: 'halo-model-untextured',
  label: 'cached exterior',
  positions: [-1, -1, 0, 1, -1, 0, 0, 1, 0],
  normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
  uvs: [0, 0, 1, 0, 0.5, 1],
  indices: [0, 2, 1],
  materialRanges: [{ shaderTagId: 12, bspIndex: 0, lightmapIndex: 0, indexStart: 0, indexCount: 3 }],
};
describe('Halo front faces', () => {
  it('picks the exterior with single-sided culling and leaves the back unpickable', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(source.positions, 3));
    geometry.setIndex(renderIndices(source));
    const material = new MeshBasicMaterial({ side: FrontSide }),
      mesh = new Mesh(geometry, material);
    const front = new Raycaster(new Vector3(0, 0, 1), new Vector3(0, 0, -1));
    const back = new Raycaster(new Vector3(0, 0, -1), new Vector3(0, 0, 1));
    expect(front.intersectObject(mesh)).toHaveLength(1);
    expect(back.intersectObject(mesh)).toHaveLength(0);
    expect(source.indices).toEqual([0, 2, 1]);
    expect(source.normals).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    geometry.dispose();
    material.dispose();
  });
  it('preserves correct faces, material slots and workshop-authored winding', () => {
    expect(renderIndices({ ...source, indices: [0, 1, 2, 0, 2, 1] })).toEqual([0, 1, 2, 0, 1, 2]);
    expect(renderIndices({ ...source, source: 'obj' })).toBe(source.indices);
    expect(renderIndices({ ...source, normals: [] })).toBe(source.indices);
    expect(renderIndices({ ...source, positions: Array(9).fill(0) })).toEqual(source.indices);
  });
});

it('culls by BSP-local bounds, batches opaque draws and preserves source picks and blend order', () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([
    0, 0, 0, 1, 0, 0, 0, 1, 0, 100, 0, 0, 101, 0, 0, 100, 1, 0,
  ], 3));
  geometry.setIndex([0, 1, 2, 0, 1, 2, 0, 1, 2, 3, 4, 5]);
  geometry.addGroup(0, 3, 0);
  geometry.addGroup(3, 3, 1);
  geometry.addGroup(6, 3, 0);
  geometry.addGroup(6, 3, 2);
  geometry.addGroup(9, 3, 0);
  const parts = [{name:'first',indexStart:0,indexCount:9},{name:'second',indexStart:9,indexCount:3}];
  const batches = batchBspGeometry(geometry, parts, [true, false, false])!;
  expect(batches.map(batch => [...batch.sourceFaces])).toEqual([[0, 2], [3], [1, 2]]);
  expect(batches.map(batch => batch.geometry.groups.map(group => group.materialIndex))).toEqual([[0], [0], [1, 2]]);
  expect(batches[0].geometry.boundingBox!.max.x).toBe(1);
  expect(batches[1].geometry.boundingBox!.min.x).toBe(100);
  expect(batches[1].geometry.getAttribute('position')).toBe(geometry.getAttribute('position'));
  expect(batchBspGeometry(geometry, parts.slice(1), [true])).toBeNull();
  for (const batch of batches) batch.geometry.dispose();
  geometry.dispose();
});

it('reduces opaque model draws and keeps blended passes and shader picks intact', () => {
  const geometry = new BufferGeometry();
  const positions = new Float32BufferAttribute([
    0, 0, 0, 1, 0, 0, 0, 1, 0, 100, 0, 0,
  ], 3);
  geometry.setAttribute('position', positions);
  geometry.setIndex([0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2]);
  for (const [face, slot] of [0, 1, 0, 1].entries()) geometry.addGroup(face * 3, 3, slot);
  expect(batchOpaqueObjectGeometry(geometry, [false, false])).toBeNull();

  const batch = batchOpaqueObjectGeometry(geometry, [true, false])!;
  expect(batch.geometry.groups).toEqual([
    { start: 0, count: 6, materialIndex: 0 },
    { start: 6, count: 3, materialIndex: 1 },
    { start: 9, count: 3, materialIndex: 1 },
  ]);
  expect([...batch.sourceFaces]).toEqual([0, 2, 1, 3]);
  expect(batch.geometry.getAttribute('position')).toBe(positions);
  expect(batch.geometry.boundingSphere).toBe(geometry.boundingSphere);
  expect(geometry.groups).toHaveLength(4);
  batch.geometry.dispose();
  geometry.dispose();
});
