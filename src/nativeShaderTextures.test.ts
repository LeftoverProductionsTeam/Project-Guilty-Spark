import { Texture } from 'three';
import { withLocalImages } from './haloTexture';
import { expect, it } from 'vitest';
import { inactivePlasma, linkedShaderEdits,materialBitmapRole,nativeShaderTextureRole,unassignedNativeTriangles,nativeMeterInputs,nativeBumpedReflection } from './nativeShaderTextures';
it('loads every decoded generic and Chicago layer without accepting fabricated stages',()=>{
  for(const prefix of ['Chicago','Transparent'])for(let index=1;index<=3;index++)
    expect(nativeShaderTextureRole(`${prefix} layer ${index}`)).toBe(`layer${index}`);
  expect(nativeShaderTextureRole('Multipurpose map')).toBe('multipurpose');
  expect(nativeShaderTextureRole('Diffuse map')).toBe('base');
  expect(nativeShaderTextureRole('Background tint map')).toBe('glassTintMap');
  for(const label of ['Transparent layer 0','Transparent layer 4','Chicago layer 999','Reflection cube map','unknown'])
    expect(nativeShaderTextureRole(label)).toBeUndefined();
});

it('reports unsupported and partially attributed source geometry without mutating it',()=>{
  const indices=[0,1,2,2,3,0,0,3,4,4,5,0],range=(indexStart:number,indexCount:number)=>({shaderTagId:7,bspIndex:0,lightmapIndex:0,indexStart,indexCount});
  const mesh={indices,materialRanges:[range(6,3),range(0,3)]},original=structuredClone(mesh);
  expect(unassignedNativeTriangles(mesh)).toBe(2);expect(mesh).toEqual(original);
  expect(unassignedNativeTriangles({indices,materialRanges:[]})).toBe(4);
  expect(unassignedNativeTriangles({indices})).toBe(4);
  expect(unassignedNativeTriangles({indices,materialRanges:[range(0,12)]})).toBe(0);
  expect(unassignedNativeTriangles({indices:[]})).toBe(0);
});
it('counts overlapping attribution only once instead of concealing uncovered triangles',()=>{
  const range=(indexStart:number,indexCount:number)=>({shaderTagId:7,bspIndex:0,lightmapIndex:0,indexStart,indexCount});
  expect(unassignedNativeTriangles({indices:Array(12).fill(0),materialRanges:[range(0,6),range(3,6)]})).toBe(1);
});
it('does not call malformed material attribution complete',()=>{
  const range=(indexStart:number,indexCount:number)=>({shaderTagId:7,bspIndex:0,lightmapIndex:0,indexStart,indexCount});
  for(const r of[range(-3,3),range(0,4),range(1,3),range(0,15),range(NaN,3),range(0,0)])expect(unassignedNativeTriangles({indices:Array(12).fill(0),materialRanges:[r]})).toBeNull();
  expect(unassignedNativeTriangles({indices:[0,1]})).toBeNull();
  expect(unassignedNativeTriangles({indices:[0,1,2],materialRanges:Array(16385).fill(range(0,3))})).toBeNull();
});

it('resolves native meter sources without inventing unavailable engine values',()=>{
 const shader={kind:'meter',alphaTest:false,twoSided:false,uvScale:[1,1] as [number,number],meter:{flags:17,gradientMin:[0,1,0] as [number,number,number],gradientMax:[1,0,0] as [number,number,number],background:[0,0,0] as [number,number,number],flash:[1,1,1] as [number,number,number],tint:[1,1,1] as [number,number,number],meterTransparency:0,backgroundTransparency:0,sources:[0,0,3,0,3] as [number,number,number,number,number]}};
 expect(nativeMeterInputs(shader,[null,null,0,null])).toEqual([1,1,0,1,0]);
 expect(nativeMeterInputs(shader,[null,null,null,null])).toBeNull();expect(nativeMeterInputs(shader,null)).toBeNull();
 expect(nativeMeterInputs(shader,undefined)).toEqual([1,1,1,1,1]);
 for(const bad of[NaN,Infinity,-1,2])expect(nativeMeterInputs(shader,[0,0,bad,0])).toBeNull();
 expect(nativeMeterInputs({...shader,meter:{...shader.meter,sources:[0,0,5,0,0]}},undefined)).toBeNull();
 expect(nativeMeterInputs({...shader,kind:'model'},[0,0,0,0])).toBeNull();
});

it('keeps declared bumped environment reflection independent of optional enhancements',()=>{
 const reflection={bitmapTagId:7,nativeType:0,perpendicularBrightness:1,parallelBrightness:1,perpendicularTint:[1,1,1] as [number,number,number],parallelTint:[1,1,1] as [number,number,number],falloff:0,cutoff:0};
 const shader={kind:'environment',alphaTest:false,twoSided:false,uvScale:[1,1] as [number,number],reflection};
 expect(nativeBumpedReflection(shader)).toBe(true);
 for(const nativeType of [undefined,1,2,99])expect(nativeBumpedReflection({...shader,reflection:{...reflection,nativeType}})).toBe(false);
 for(const kind of ['model','glass','chicago'])expect(nativeBumpedReflection({...shader,kind})).toBe(false);
 expect(nativeBumpedReflection(null)).toBe(false);
});

it('keeps linked bitmap and reflection changes within a matching source revision',()=>{
  const tagEdits=['shader-base-bitmap','shader-multipurpose-bitmap','shader-primary-detail-bitmap',
    'shader-layer-2-bitmap','shader-reflection-face-strength','bounding-radius']
    .map((fieldKey,index)=>({tagId:12,fieldKey,value:index+1}));
  const project={source:{sha256:'revision-A'} as NonNullable<import('./types').Project['source']>,tagEdits};
  expect(linkedShaderEdits(project,'revision-B')).toEqual([]);
  expect(linkedShaderEdits(undefined,'revision-A')).toEqual([]);
  expect(linkedShaderEdits(project,'revision-A')).toEqual(tagEdits.slice(0,5));
  expect(tagEdits.slice(0,4).map(e=>materialBitmapRole(e.fieldKey))).toEqual(['base','multipurpose','primaryDetail','layer2']);
});

it('omits only a verified zero-intensity plasma pass for an undamaged model',()=>{
 const plasma={kind:'plasma',plasmaIntensitySource:1,uvScale:[1,1] as [number,number],alphaTest:false,twoSided:true};
 expect(inactivePlasma(plasma,[0,null,null,1])).toBe(true);
 expect(inactivePlasma(plasma,[0.01,0,0,0])).toBe(false);
 expect(inactivePlasma(plasma,[null,0,0,0])).toBe(false);
 expect(inactivePlasma(plasma,undefined)).toBe(false);
 expect(inactivePlasma({...plasma,kind:'model'},[0,0,0,0])).toBe(false);
 for(const index of [0,1.5,5])expect(inactivePlasma({...plasma,plasmaIntensitySource:index},[0,0,0,0])).toBe(false);
});

it('shares local artwork only on the preview mesh and restores the staged map texture on clear',()=>{
  const staged={1:new Texture(),2:new Texture()};
  const image={file:{} as File,texture:new Texture()};
  const images={1:image,3:image};
  const visible=new Set([1,2]);
  const preview=withLocalImages(staged,images,visible);
  expect(preview[1]).toBe(image.texture);
  expect(preview[2]).toBe(staged[2]);
  expect(preview[3]).toBeUndefined();
  expect(withLocalImages(staged,images,new Set([2]))).toBe(staged);
  expect(withLocalImages(staged,{},visible)).toBe(staged);
  expect(staged[1]).not.toBe(image.texture);
  expect(withLocalImages(staged,images)[1]).toBe(preview[1]);
});
