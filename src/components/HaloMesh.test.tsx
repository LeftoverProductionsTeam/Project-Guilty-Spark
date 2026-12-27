import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { lightmapPageKey } from '../haloLightmap';
import { shaderDebugColor } from '../renderView';
import type { MeshData } from '../types';
import HaloMesh from './HaloMesh';

type Draw = {
  geometry: THREE.BufferGeometry;
  material: THREE.Material[];
  onClick(event: { faceIndex: number; button: number; delta: number; stopPropagation(): void }): void;
};

// Capture the host element instead of serializing Three objects as HTML attributes.
// React still renders HaloMesh and runs its real geometry and material selection.
const { capture, intercept } = vi.hoisted(() => {
  const capture = vi.fn((_props: Draw) => null);
  function intercept<T extends unknown[]>(factory: (...args: T) => unknown) {
    return (...args: T) => args[0] === 'mesh' ? capture(args[1] as Draw) : factory(...args);
  }
  return { capture, intercept };
});
vi.mock('react/jsx-runtime', async original => {
  const runtime = await original<typeof import('react/jsx-runtime')>();
  return { ...runtime, jsx: intercept(runtime.jsx), jsxs: intercept(runtime.jsxs) };
});
vi.mock('react/jsx-dev-runtime', async original => {
  const runtime = await original<typeof import('react/jsx-dev-runtime')>();
  return { ...runtime, jsxDEV: intercept(runtime.jsxDEV) };
});
vi.mock('@react-three/fiber', () => ({ useThree: () => () => {} }));

it('isolates the picked BSP shader color from both textures and restores their textured bindings', () => {
  const tagId = 5678;
  const data: MeshData = {
    label: 'BSP surfaces', source: 'halo-render-untextured',
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], indices: [0, 1, 2, 1, 3, 2],
    uvs: [0, 0, 1, 0, 0, 1, 1, 1], lightmapUvs: [0, 0, .5, 0, 0, .5, .5, .5],
    parts: [{ name: 'BSP 0', indexStart: 0, indexCount: 6 }],
    materialRanges: [
      { shaderTagId: 1234, bspIndex: 0, lightmapIndex: 0, indexStart: 0, indexCount: 3 },
      { shaderTagId: tagId, bspIndex: 0, lightmapIndex: 1, indexStart: 3, indexCount: 3,
        lightmapPage: 2, hasLightmapUvs: true },
    ],
  };
  const base = new THREE.Texture(), light = new THREE.Texture();
  const props = { data, shaderTextures: { [tagId]: base }, lightmapTextures: { [lightmapPageKey(0, 2)]: light },
    onShaderClick: vi.fn() };
  function draw(materialLens: boolean) {
    capture.mockClear();
    renderToStaticMarkup(<HaloMesh {...props} materialLens={materialLens} />);
    expect(capture).toHaveBeenCalledTimes(1);
    const [{ geometry, material, onClick }] = capture.mock.calls[0];
    const group = geometry.groups.find(g => g.start === 3 && g.count === 3);
    if (group?.materialIndex == null) throw Error('Missing draw group for the second source triangle');
    return { surface: material[group.materialIndex], onClick };
  }
  const lens = draw(true);
  expect(lens.surface).toBeInstanceOf(THREE.MeshBasicMaterial);
  expect(lens.surface).toMatchObject({ map: null, lightMap: null, fog: false, toneMapped: false });
  expect((lens.surface as THREE.MeshBasicMaterial).color.getHexString())
    .toBe(new THREE.Color(shaderDebugColor(tagId)).getHexString());
  const stopPropagation = vi.fn();
  lens.onClick({ faceIndex: 1, button: 0, delta: 0, stopPropagation });
  expect(stopPropagation).toHaveBeenCalledOnce();
  expect(props.onShaderClick).toHaveBeenCalledOnce();
  expect(props.onShaderClick).toHaveBeenCalledWith(tagId);

  const textured = draw(false).surface;
  expect(textured).toBeInstanceOf(THREE.ShaderMaterial);
  const { uniforms } = textured as THREE.ShaderMaterial;
  expect(uniforms.baseMap.value).toBe(base);
  expect(uniforms.lightMap.value).toBe(light);
});
