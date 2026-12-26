import { expect, it, vi } from 'vitest';
import { workshopPlacement } from './useViewportAssetDrop';
import { viewportAssetCatalog } from './viewportAssets';
import type { Project, Vec3 } from './types';

const map = {
  id: 'level',
  assets: ['first', 'selected'].map(id => ({
    id, kind: 'obj', name: 'pad.glb', sha256: id.repeat(8), path: id + '.obj',
    vertices: 8, triangles: 12, hasUvs: true, materials: ['metal'],
  })),
} as Project;
const selected = map.assets[1];
const hit: Vec3 = [4, 5, 6];

it('places the selected same-name model once using its actual shelf key and the active view hit', () => {
  const shelf = viewportAssetCatalog([{ history: { current: map }, inspection: null }]);
  const drop = vi.fn(), finish = vi.fn();
  const request = workshopPlacement(map, selected, () => map, finish);
  request.place('parked-level', hit, drop);
  expect(drop).not.toHaveBeenCalled();
  request.place(map.id, hit, drop);
  request.place(map.id, hit, drop);
  expect(drop).toHaveBeenCalledTimes(1);
  expect(drop).toHaveBeenCalledWith(shelf[1].key, hit);
  expect(finish).toHaveBeenCalledTimes(1);
});

it('never replays cancelled, switched or replaced selections after returning to the editor', () => {
  for (const changed of [null, { ...map, id: 'other' }, { ...map, assets: [] },
    { ...map, assets: [{ ...selected, sha256: 'changed' }] }]) {
    let current: Project | null = changed;
    const drop = vi.fn(), finish = vi.fn();
    const request = workshopPlacement(map, selected, () => current, finish);
    request.place(map.id, hit, drop);
    current = map;
    request.place(map.id, hit, drop);
    expect(drop).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledTimes(1);
  }
  const drop = vi.fn();
  const request = workshopPlacement(map, selected, () => map, vi.fn());
  request.cancel();
  request.place(map.id, hit, drop);
  expect(drop).not.toHaveBeenCalled();
});
