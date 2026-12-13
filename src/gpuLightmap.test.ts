import { expect, it } from 'vitest';
import { nativePageTarget, nativePageBitmap, nativeLightmapRgba, encodeAetherLightmapPage, gpuPageHasCompleteUvs, gpuPageOptions } from './gpuLightmap';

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
