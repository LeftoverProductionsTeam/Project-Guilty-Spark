import { expect, it } from 'vitest';
import { Texture } from 'three';
import { viewportCutoutMasks, workshopMaskSlots, nativePageTarget, nativePageBitmap, nativeLightmapRgba, encodeAetherLightmapPage, gpuPageHasCompleteUvs, gpuPageOptions } from './gpuLightmap';

it('preserves rectangular page dimensions and the last row in both native and Aether output',()=>{
  for(const [size,height] of [[256,128],[64,128],[32,8]]){
    const pixels=new Float32Array(size*height*4);
    pixels.set([1,.5,0,1],pixels.length-4);
    const draft={size,height,pixels};
    const tga=encodeAetherLightmapPage(draft),view=new DataView(tga.buffer);
    expect([view.getUint16(12,true),view.getUint16(14,true)]).toEqual([size,height]);
    expect([...tga.slice(-3)]).toEqual([0,128,255]);
    const rgba=nativeLightmapRgba(draft);
    expect(rgba.length).toBe(pixels.length);
    expect([...rgba.slice(-4)]).toEqual([255,128,0,255]);
    expect(()=>encodeAetherLightmapPage({...draft,height:size})).toThrow();
  }
});

it('exports a bottom-origin BGR source page with padding and unchanged bake values', () => {
  const size = 256;
  const pixels = new Float32Array(size*size*4);
  pixels.set([0.25,0.5,1,1]);
  const bytes = encodeAetherLightmapPage({size,pixels});
  const header = new DataView(bytes.buffer);
  expect([bytes[2],header.getUint16(12,true),header.getUint16(14,true),bytes[16],bytes[17]])
    .toEqual([2,size,size,24,0]);
  expect([...bytes.subarray(18,30)]).toEqual([255,128,64,255,128,64,255,128,64,0,0,0]);
  expect([...bytes.subarray(18+size*3,21+size*3)]).toEqual([255,128,64]);
  expect([...bytes.subarray(18+(size-1)*3,18+size*3)]).toEqual([0,0,0]);
  expect([...pixels.subarray(0,8)]).toEqual([0.25,0.5,1,1,0,0,0,0]);
});

it('requires every receiver on the selected BSP page to have verified UVs',()=>{
  const surface={shaderTagId:1,bspIndex:0,lightmapIndex:0,lightmapPage:0,indexStart:0,indexCount:3,hasLightmapUvs:true};
  const mesh={materialRanges:[surface,{...surface,bspIndex:1,hasLightmapUvs:false},{...surface,lightmapPage:1,hasLightmapUvs:false}]};
  expect(gpuPageHasCompleteUvs(mesh,0,0)).toBe(true);
  expect(gpuPageHasCompleteUvs(mesh,0,2)).toBe(false);
  mesh.materialRanges.push({...surface,indexStart:3,hasLightmapUvs:false});
  expect(gpuPageHasCompleteUvs(mesh,0,0)).toBe(false);
});

it('chooses a complete page in a compatible BSP without dropping unsupported shadow casters',()=>{
  const range={shaderTagId:1,bspIndex:0,lightmapIndex:0,lightmapPage:0,indexStart:0,indexCount:3,hasLightmapUvs:true};
  const mesh={materialRanges:[range,{...range,shaderTagId:0,lightmapPage:-1},
    {...range,bspIndex:1,hasLightmapUvs:false},{...range,bspIndex:1,lightmapPage:1}]};
  const options=gpuPageOptions(mesh,{1:{kind:'environment'} as import('./types').ShaderPreview});
  const first={bspIndex:0,page:0,withRealUvs:true};
  const good={...first,bspIndex:1,page:1};
  expect(options.blocked.get(0)).toBe(0);
  expect([first,{...first,bspIndex:1},good].find(options.compatible)).toBe(good);
});

it('keeps padding precedence, page edges and invalid color checks',()=>{
  const size=256,pixels=new Float32Array(size*size*4);
  pixels.set([1,0,0,1],4);
  pixels.set([0,1,0,1],4*size);
  const out=encodeAetherLightmapPage({size,pixels});
  expect([...out.slice(18,21)]).toEqual([0,255,0]);
  expect([...out.slice(18+3*(size-1),18+3*size)]).toEqual([0,0,0]);
  pixels[5]=NaN;
  expect(()=>encodeAetherLightmapPage({size,pixels})).toThrow(/color/);
});

it('keeps native V=0 on row zero with opaque padded RGB and no preview tone mapping',()=>{
  const pixels=new Float32Array(256*256*4);
  pixels.set([.25,.5,1.7,1]);
  pixels.set([.9,0,.1,1],255*256*4);
  const rgba=nativeLightmapRgba({pixels,size:256});
  expect(Array.from(rgba.slice(0,8))).toEqual([64,128,255,255,64,128,255,255]);
  expect(Array.from(rgba.slice(255*256*4,255*256*4+4))).toEqual([229,0,26,255]);
});
it('never routes a shared atlas, a second page, or ambiguous receivers through whole bitmap replacement',()=>{
  const r={shaderTagId:1,bspIndex:0,lightmapIndex:0,lightmapPage:0,indexStart:0,indexCount:3,hasLightmapUvs:true,lightmapBitmapTagId:45};
  const mesh={materialRanges:[r,{...r,lightmapPage:1}]};
  expect(nativePageTarget(mesh,0,1)).toEqual({id:45,page:1,indexed:true});
  expect(nativePageTarget(mesh,0,0)?.indexed).toBe(true);
  expect(nativePageTarget(mesh,0,2)).toBeUndefined();
  expect(nativePageTarget({materialRanges:[r,{...r,bspIndex:1}]},0,0)).toBeUndefined();
  expect(nativePageBitmap({materialRanges:[r]},0,0)).toBe(45);
  for(const mismatch of [{bspIndex:1},{lightmapPage:1},{hasLightmapUvs:false},{lightmapBitmapTagId:46}]){
    expect(nativePageBitmap({materialRanges:[r,{...r,...mismatch}]},0,0)).toBeUndefined();
  }
  expect(nativePageBitmap({materialRanges:[{...r,lightmapPage:1}]},0,1)).toBeUndefined();
});

it('distinguishes additive unlit overlays from receivers, cutouts and other blending',()=>{
  const surface={shaderTagId:1,bspIndex:0,lightmapIndex:0,lightmapPage:0,indexStart:0,indexCount:3,hasLightmapUvs:true,lightmapBitmapTagId:55};
  const range={...surface,shaderTagId:2,indexStart:3,lightmapPage:-1,hasLightmapUvs:false};
  const mesh={materialRanges:[surface,range]};
  const shader={kind:'chicago',framebufferBlend:3,alphaTest:false};
  const options=()=>gpuPageOptions(mesh,{1:{kind:'environment'},2:shader} as unknown as Record<number,import('./types').ShaderPreview>);
  expect(options().blocked.size).toBe(0);
  expect(nativePageBitmap(mesh,0,0)).toBe(55);
  shader.alphaTest=true;
  expect(options().blocked.get(0)).toBe(2);
  shader.alphaTest=false;shader.framebufferBlend=0;
  expect(options().blocked.get(0)).toBe(2);
  Object.assign(shader,{kind:'glass',alphaBlended:true});
  expect(options().blocked.size).toBe(0);
  range.lightmapPage=0;
  expect(options().blocked.size).toBe(0);
  expect(gpuPageHasCompleteUvs(mesh,0,0)).toBe(false);
  range.hasLightmapUvs=true;
  expect(gpuPageHasCompleteUvs(mesh,0,0)).toBe(true);
  shader.alphaTest=true;
  expect(options().blocked.get(0)).toBe(2);
  shader.alphaTest=false;
  shader.kind='chicago';shader.framebufferBlend=3;range.lightmapPage=0;
  expect(options().blocked.get(0)).toBe(2);
});

import {sampleBspLights} from './gpuLightmap';
import {createHaloMaterial} from './haloMaterial';
import * as THREE from 'three';

it('integrates area once, rejects shadowed sun bounce and keeps native emission',async()=>{
  const shader={kind:'environment',emittedRadiance:[1,.5,.25]} as import('./types').ShaderPreview;
  const input:Parameters<typeof sampleBspLights>[0]={
    positions:new Float32Array([0,0,0,1,0,0,0,1,0]),
    normals:new Float32Array([0,0,1,0,0,1,0,0,1]),indices:[0,1,2],
    ranges:[{shaderTagId:1,bspIndex:0,lightmapIndex:0,lightmapPage:1,indexStart:0,indexCount:3}],
    shaders:{1:shader},emission:2,bounce:.5,sun:new THREE.Vector3(0,0,1),sunlight:new THREE.Vector3(1,1,1),
    depth:new Float32Array([0]),size:1,projection:new THREE.Matrix4(),bias:0,count:8,signal:new AbortController().signal
  };
  const blocked=await sampleBspLights(input);
  expect(blocked).toHaveLength(1);
  expect(blocked[0].area).toBe(.5);
  expect(blocked[0].color.toArray()).toEqual([2,1,.5]);
  expect(await sampleBspLights({...input,emission:0})).toEqual([]);
  input.depth[0]=1;
  expect((await sampleBspLights(input))[0].color.toArray()).toEqual([2.5,1.5,1]);
  expect(await sampleBspLights({...input,shaders:{1:{...shader,alphaTest:true}}})).toEqual([]);
  for(const kind of ['chicago','generic']){
    const lamp={...shader,kind,framebufferBlend:3,twoSided:true,decal:true};
    const scene={...input,shaders:{1:lamp},ranges:[{...input.ranges[0],lightmapPage:-1}]};
    const samples=await sampleBspLights(scene);
    expect(samples.map(s=>s.axis.z)).toEqual([1,-1]);
    expect(samples.map(s=>s.area)).toEqual([.5,.5]);
    expect(samples[0].color.toArray()).toEqual([2,1,.5]);
    expect(await sampleBspLights({...scene,emission:0})).toEqual([]);
    expect(await sampleBspLights({...scene,shaders:{1:{...lamp,alphaTest:true}}})).toEqual([]);
    expect(gpuPageOptions({materialRanges:input.ranges},scene.shaders).blocked.size).toBe(0);
  }
});

it('reuses live sampler variants and disposes only the last reference',()=>{
  const base=new THREE.Texture();
  base.wrapS=base.wrapT=THREE.RepeatWrapping;
  const make=()=>createHaloMaterial(base,null,{kind:'chicago',uvScale:[1,1],alphaTest:false,twoSided:false,
    layers:[{flags:4,bitmapTagId:3,uvScale:[1,1],uvOffset:[0,0],rotation:0,colorFunction:0,alphaFunction:0}]},{});
  const first=make(),version=base.source.version,second=make();
  const clone=first.uniforms.baseMap.value as THREE.Texture;
  expect(clone).not.toBe(base);
  expect(second.uniforms.baseMap.value).toBe(clone);
  expect(base.source.version).toBe(version);
  let disposed=0;
  clone.addEventListener('dispose',()=>disposed++);
  first.dispose();first.dispose();expect(disposed).toBe(0);
  second.dispose();expect(disposed).toBe(1);
  expect(base.wrapS).toBe(THREE.RepeatWrapping);
  base.dispose();
});

it('uses only active BSP cutout masks and prefers a separate bump alpha to base alpha',()=>{
  const refs=(id:number,label:string)=>({targetId:id,label,class:'bitm',offset:0});
  const tags=[1,2,3,4].map(id=>({id,path:String(id),class:'senv',dataOffset:null,index:id,external:false,fields:[],
    references:[refs(10,'Base map'),...(id===1?[refs(11,'Bump map')]:[])],
    shaderPreview:{kind:'environment' as const,alphaTest:id!==3,twoSided:false,uvScale:[2,2] as [number,number]}}));
  const materialRanges=[1,1,2,3,4].map(shaderTagId=>({bspIndex:shaderTagId===4?1:0,shaderTagId,lightmapIndex:0,indexStart:0,indexCount:3}));
  const base=new Texture(),bump=new Texture(),replacement=new Texture();
  const edits=[1,2].map(tagId=>({tagId,fieldKey:'shader-base-bitmap'}));
  const source={1:base,2:base};
  expect(viewportCutoutMasks(tags,source,{},edits,{})).toEqual({});
  const masks=viewportCutoutMasks(tags,source,{'1:normalMap':bump},edits,{1:replacement,2:replacement});
  const bumpEdit=[{tagId:1,fieldKey:'shader-bump-bitmap'}];
  expect(viewportCutoutMasks(tags,source,{'1:normalMap':bump},bumpEdit,{})[1]).toBeUndefined();
  expect(viewportCutoutMasks(tags,source,{'1:normalMap':bump},bumpEdit,{}, {'1:normalMap':replacement})[1].texture).toBe(replacement);
  expect(masks[1].texture).toBe(bump);
  expect(masks[1].scale).toEqual([1,1]);
  expect(masks[2].texture).toBe(replacement);
  expect(masks[2].scale).toEqual([2,2]);
  expect(viewportCutoutMasks(tags,source,{},[],{})[2].texture).toBe(base);
  expect(workshopMaskSlots({materialRanges},tags,0)).toEqual([
    {shaderId:1,bitmapTagId:11,imageIndex:0,separate:true},
    {shaderId:2,bitmapTagId:10,imageIndex:0,separate:false},
  ]);
});
