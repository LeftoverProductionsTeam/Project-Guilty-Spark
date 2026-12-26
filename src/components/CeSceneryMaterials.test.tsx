import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { Asset } from '../types';
import CeSceneryMaterials from './CeSceneryMaterials';

const asset: Asset = {
  id:'cliff', name:'Cliff.obj', path:'Cliff.obj', kind:'obj', sha256:'a'.repeat(64),
  vertices:3000, triangles:4097, hasUvs:true, materials:['Rock'],
};
const props = {
  asset, shaders:new Map(), textures:{}, textured:true, disabled:false, setupRequired:false, assign:()=>{},
};

it('offers an explicit copy for oversized CE scenery without starting the reduction', () => {
  const onReduce = vi.fn(async () => {});
  const html = renderToStaticMarkup(<CeSceneryMaterials {...props} onReduce={onReduce}/>);
  expect(html).toContain('Create simplified copy');
  expect(html).toContain('value="4096"');
  expect(html).toContain('value="1"');
  expect(html).toContain('Asset Library');
  expect(html).toContain('Halo shader for Rock');
  expect(onReduce).not.toHaveBeenCalled();
});

it('keeps the existing import guidance if reduction is unavailable or UVs are missing', () => {
  for (const panel of [
    <CeSceneryMaterials {...props}/>,
    <CeSceneryMaterials {...props} asset={{...asset,hasUvs:false}} onReduce={async()=>{}}/>,
  ]) {
    const html = renderToStaticMarkup(panel);
    expect(html).toContain('Reimport a closed mesh');
    expect(html).not.toContain('Create simplified copy');
  }
});

it('leaves a model at the CE limit alone', () => {
  const html = renderToStaticMarkup(<CeSceneryMaterials {...props} asset={{...asset,triangles:4096}} onReduce={async()=>{}}/>);
  expect(html).not.toContain('Create simplified copy');
  expect(html).not.toContain('Reimport a closed mesh');
});
