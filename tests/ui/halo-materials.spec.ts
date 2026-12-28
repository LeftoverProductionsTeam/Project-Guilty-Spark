import { test, expect } from '@playwright/test';
import type { MeshData, Vec3 } from '../../src/types';
test('WebGL renders Halo exterior faces and source transparency without black occluders', async ({
  page,
}) => {
  await page.goto('/tests/ui/fixtures/haloMaterials.html');
  const result = await page.evaluate(async () => {
    const { renderMaterialChecks } = await import('/tests/ui/fixtures/haloMaterials.ts' /* @vite-ignore */);
    return renderMaterialChecks();
  });
  console.log('HALO_MATERIAL_PIXELS',JSON.stringify({detailOrder:result.detailOrder,noReflectionDetail:result.noReflectionDetail,maskedDetailOrder:result.maskedDetailOrder,glassAlpha:result.glassAlpha,glassTintSamples:result.glassTintSamples,glassNoDiffuse:result.glassNoDiffuse,glassNativeAngular:result.glassNativeAngular,glassNativeBack:result.glassNativeBack,decal:result.decal,cutout:result.cutout}));
  console.log('HALO_MODEL_VERTEX_REFLECTION',JSON.stringify({tint:result.vertexTint,expected:result.vertexTintExpected,direction:result.vertexDirection,back:result.vertexBack,saturated:result.vertexSaturated,saturatedExpected:result.vertexSaturatedExpected,glError:result.reflectionGlError}));
  expect(result.reflectionGlError).toBe(0);
  expect(result.detailSizing).toEqual([[255,255,0,255],[0,0,255,255]]);
  expect(result.terrainBlend).toEqual([[0,255,0,255],[255,0,0,255],[255,0,0,255]]);
  expect(result.bumpedMatte[0]).toBeGreaterThan(result.flatMatte[0]+5);
  expect(result.reversedMatte[0]).toBeLessThan(result.flatMatte[0]-5);
  expect(result.rolledMatte).toEqual(result.bumpedMatte);
  expect(result.flatReflectionWithBumpEnabled).toEqual(result.nativeBumped[1]);
  console.log('HALO_ENVIRONMENT_NATIVE_BUMP',JSON.stringify({pixels:result.nativeBumped,rolled:result.nativeBumpedRolled,diffuse:result.nativeNoReflection}));
  console.log('HALO_ENVIRONMENT_APPROACH',JSON.stringify({pixels:result.nativeBumpedApproach,degenerateUv:result.degenerateUvReflection}));
  for (const pixel of result.nativeBumpedApproach) expect(pixel).toEqual([255,0,0,255]);
  expect(result.degenerateUvReflection).toEqual([0,0,255,255]);
  expect(result.nativeBumped[0]).toEqual([255,0,0,255]);expect(result.nativeBumped[1]).toEqual([0,0,255,255]);expect(result.nativeBumped[2]).toEqual(result.nativeBumped[1]);expect(result.nativeBumpedRolled).toEqual(result.nativeBumped[0]);expect(result.nativeNoReflection).toEqual([0,128,0,255]);
  for(const [channel,expected]of result.vertexTintExpected.entries())expect(Math.abs(result.vertexTint[channel]-expected)).toBeLessThanOrEqual(1);
  expect(result.vertexDirection).toEqual([240,16,32,255]);
  for(const [channel,expected]of result.vertexTintExpected.entries())expect(Math.abs(result.vertexBack[channel]-expected)).toBeLessThanOrEqual(1);
  for(const [channel,expected]of result.vertexSaturatedExpected.entries())expect(Math.abs(result.vertexSaturated[channel]-expected)).toBeLessThanOrEqual(1);
  expect(result.errors).toEqual([]);
  for (const pixel of [result.neutral, result.alphaAdded, result.back]) {
    expect(Math.abs(pixel[0] - 26)).toBeLessThanOrEqual(1);
    expect(pixel[1]).toBe(51);
    expect(Math.abs(pixel[2] - 77)).toBeLessThanOrEqual(1);
  }
  expect(Math.abs(result.added[0] - 90)).toBeLessThanOrEqual(1);
  expect(Math.abs(result.combined[1] - 115)).toBeLessThanOrEqual(1);
  expect(result.model).toEqual([0, 128, 0, 255]);
  for(const [index,expected] of [80,58,62,255].entries())expect(Math.abs(result.decal[index]-expected)).toBeLessThanOrEqual(1);
  for(const [index,expected] of [26,51,77,255].entries())expect(Math.abs(result.cutout[index]-expected)).toBeLessThanOrEqual(1);
  for(const [index,expected] of [[90,115,141],[128,106,110],[165,97,78],[240,80,16]].entries())
    for(const channel of [0,1,2])expect(Math.abs(result.glassAlpha[index][channel]-expected[channel])).toBeLessThanOrEqual(1);
  for(const pixel of result.glassTintSamples)for(const [channel,expected] of [118,78,110,255].entries())expect(Math.abs(pixel[channel]-expected)).toBeLessThanOrEqual(1);
  for(const [channel,expected] of [77,77,141,255].entries())expect(Math.abs(result.glassNoDiffuse[channel]-expected)).toBeLessThanOrEqual(1);
  for(const [sample,expected]of [[result.glassNativeAngular[0],[112,112,112,255]],[result.glassNativeAngular[1],[1,29,112,255]],[result.glassNativeBack,[128,128,128,255]]] as const)
    for(const channel of [0,1,2,3])expect(Math.abs(sample[channel]-expected[channel])).toBeLessThanOrEqual(1);
  expect(result.nativeGlow).toEqual([128,64,32,255]);
  expect(result.advancedGlow).toEqual(result.nativeGlow);
  expect(result.unmasked).toEqual([0,0,0,255]);
  expect(result.blackGlow).toEqual([0,0,0,255]);
  for(const [index,expected] of [[0,[88,56]],[1,[76,28]],[2,[145,177]]] as const){
    for(const order of [0,1]){const pixel=result.detailOrder[index][order];for(const channel of pixel.slice(0,3))expect(Math.abs(channel-expected[order])).toBeLessThanOrEqual(1);expect(pixel[3]).toBe(255);}
  }
  for(const pixel of result.noReflectionDetail)expect(pixel).toEqual([24,24,24,255]);
  for(const channels of result.maskedDetailOrder)for(const order of[0,1]){
    for(const channel of channels[order].slice(0,3))expect(Math.abs(channel-[68,60][order])).toBeLessThanOrEqual(1);
    expect(channels[order][3]).toBe(255);
  }
});

test('shared model and BSP components preserve glass pass order, chroma mode and geometry reuse',async({page})=>{
  await page.goto('/tests/ui/fixtures/haloMaterials.html');
  const result=await page.evaluate(async()=>{const {renderComponentGlassChecks}=await import('/tests/ui/fixtures/haloMaterials.ts' /* @vite-ignore */);return renderComponentGlassChecks();});
  console.log('HALO_COMPONENT_GLASS',JSON.stringify(result));
  expect(result.errors).toEqual([]);
  expect(result.meterState).toEqual({inputs:[1,1,1,1,1],scope:'source-preview',samplerOwned:true,nearest:true,originalUnchanged:true});
  expect(result.disposedSampler).toBe(true);expect(result.unknownMaps).toBe(0);
  // 0.1/0.3 lie at half-byte boundaries (25.5/76.5). GPUs may
  // quantize either way; no material may change the independently cleared pixel.
  for(const [channel,value] of [.1,.2,.3].entries())
    expect(Math.abs(result.meterEmpty.clearPixel[channel]-value*255)).toBeLessThanOrEqual(.5);
  expect(result.meterEmpty.clearPixel[3]).toBe(255);
  expect(result.meterEmpty.pixel).toEqual(result.meterEmpty.clearPixel);
  expect(result.meterFilled.pixel).not.toEqual(result.meterEmpty.clearPixel);
  for(const [i,value]of[96,188,105,255].entries())expect(Math.abs(result.meterFilled.pixel[i]-value)).toBeLessThanOrEqual(1);
  for(const frame of [result.model,result.completed,result.bsp]){
    for(const [channel,expected]of[118,78,110,255].entries())expect(Math.abs(frame.pixel[channel]-expected)).toBeLessThanOrEqual(1);
    expect(frame.groups).toBe(2);expect(frame.draws).toBe(2);expect(frame.triangles).toBe(4);
  }
  expect(result.completed.geometry).toBe(result.model.geometry);
  expect(result.model.materialIds.length).toBeGreaterThan(0);
  expect(result.completed.materialIds).toEqual(result.model.materialIds);
  expect(result.changed.materialIds).not.toEqual(result.model.materialIds);
  for(const [channel,expected]of[128,106,110,255].entries())expect(Math.abs(result.neutral.pixel[channel]-expected)).toBeLessThanOrEqual(1);
  expect(result.neutral.groups).toBe(1);expect(result.neutral.draws).toBe(1);
  for(const frame of[result.modelGreen,result.bspGreen]){expect(frame.pixel).toEqual([0,255,0,255]);expect(frame.draws).toBe(1);expect(frame.triangles).toBe(2);}
});

test('source-sky lighting reaches placed objects without relighting baked BSPs or reflection',async({page})=>{
  await page.goto('/tests/ui/fixtures/haloMaterials.html');const result=await page.evaluate(async()=>{const {renderObjectLightingChecks}=await import('/tests/ui/fixtures/haloMaterials.ts' /* @vite-ignore */);return renderObjectLightingChecks();});console.log('HALO_OBJECT_LIGHTING',JSON.stringify(result));
  expect(result.errors).toEqual([]);for(const [frame,value]of[[result.object,64],[result.unavailable,160],[result.baked,96],[result.bakedObject,96],[result.override,48]] as const){for(const channel of[0,1,2])expect(Math.abs(frame.pixel[channel]-value)).toBeLessThanOrEqual(1);expect(frame.pixel[3]).toBe(255);expect(frame.draws).toBe(1);expect(frame.triangles).toBe(2);}
  expect(result.object.geometry).toBe(result.unavailable.geometry);expect(result.green.pixel).toEqual([0,255,0,255]);
  for(const [i,expected]of[32,60,75,255].entries())expect(Math.abs(result.scenery.pixel[i]-expected)).toBeLessThanOrEqual(1);
  expect(result.scenery.geometry).toBe(result.localBaseline.geometry);
  expect(result.afterDisable.pixel).toEqual(result.scenery.pixel);
  for(const [i,expected]of[27,50,60,255].entries())expect(Math.abs(result.localZero.pixel[i]-expected)).toBeLessThanOrEqual(1);
  for(const frame of[result.local,result.localNoSky])for(const [i,expected]of[53,101,137,255].entries())expect(Math.abs(frame.pixel[i]-expected)).toBeLessThanOrEqual(1);
  for(const [frame,value]of[[result.localOverride,64],[result.localBaked,96],[result.localNonObject,160],[result.removed,64]] as const)for(const i of[0,1,2])expect(Math.abs(frame.pixel[i]-value)).toBeLessThanOrEqual(1);
  expect(result.glError).toBe(0);
  for(const [i,expected]of[160,122,160,255].entries())expect(Math.abs(result.localBright.pixel[i]-expected)).toBeLessThanOrEqual(1);
  expect(result.artistHdr.pixel).toEqual([255,255,255,255]);expect(result.localBright.geometry).toBe(result.removed.geometry);
  expect(result.localGreen.pixel).toEqual([0,255,0,255]);expect(result.local.geometry).toBe(result.localBaseline.geometry);expect(result.localNoSky.geometry).toBe(result.local.geometry);expect(result.removed.geometry).toBe(result.beforeRemove.geometry);
});

test('native authored mip colours reach GPU sampling without generated replacement levels',async({page})=>{
 await page.goto('/tests/ui/fixtures/haloMaterials.html');
 const result=await page.evaluate(async()=>{const {renderAuthoredMipChecks}=await import('/tests/ui/fixtures/haloMaterials.ts' /* @vite-ignore */);return renderAuthoredMipChecks();});
 console.log('HALO_AUTHORED_GPU_MIPS',JSON.stringify(result));
 expect(result.errors).toEqual([]);expect(result.glError).toBe(0);expect(result.base).toEqual([240,16,32,255]);
 expect(result.authored).toEqual([24,208,56,255]);expect(result.last).toEqual(result.authored);expect(result.generated).toBe(false);expect(result.levels).toBe(2);
});

test('original reflection levels and zero-alpha RGB survive native cube GPU upload',async({page})=>{
 await page.goto('/tests/ui/fixtures/haloMaterials.html');const result=await page.evaluate(async()=>{const {renderAuthoredCubeChecks}=await import('/tests/ui/fixtures/haloMaterials.ts' /* @vite-ignore */);return renderAuthoredCubeChecks();});console.log('HALO_ORIGINAL_CUBE_MIPS',JSON.stringify(result));
 expect(result.errors).toEqual([]);expect(result.glError).toBe(0);expect(result.base).toEqual([240,16,32,255]);expect(result.authored).toEqual([24,208,56,255]);expect(result.last).toEqual(result.authored);expect(result.transparent).toEqual([80,160,224,255]);expect(result.generated).toBe(false);expect(result.levels).toBe(2);
});

test('native object silhouettes shadow original BSPs with cutouts and bounded retained GPU ownership',async({page})=>{
 await page.goto('/tests/ui/fixtures/haloMaterials.html');const result=await page.evaluate(async()=>{const {renderNativeShadowChecks}=await import('/tests/ui/fixtures/haloMaterials.ts' /* @vite-ignore */);return renderNativeShadowChecks();});console.log('HALO_NATIVE_SHADOWS',JSON.stringify(result));
 expect(result.errors).toEqual([]);expect(result.glError).toBe(0);
 for(const frame of[result.before,result.outside,result.oldPosition,result.hidden,result.disabled,result.oldMetadata,result.cutout,result.green])expect(frame.pixel).toEqual([200,150,100,255]);
 for(const frame of[result.shadow,result.cached,result.moved,result.opaque]){for(const[i,value]of[40,60,60,255].entries())expect(Math.abs(frame.pixel[i]-value)).toBeLessThanOrEqual(1);expect(frame.drawn).toBe(1);expect(frame.textureBytes).toBe(128*128*4);expect(frame.targetRestored).toBe(true);}
 for(const[i,expected]of[40,60,60,255].entries())expect(Math.abs(result.contextRestored.pixel[i]-expected)).toBeLessThanOrEqual(1);
 expect(result.contextRestored.updated).toBe(1);expect(result.contextRestored.drawn).toBe(1);expect(result.contextRestored.cached).toBe(1);
 expect(result.paused.cached).toBe(1);expect(result.paused.textureBytes).toBe(65536);expect(result.paused.updated).toBe(0);expect(result.shadow.updated).toBe(1);expect(result.cached.updated).toBe(0);expect(result.moved.updated).toBe(1);expect(result.disabled.drawn).toBe(0);expect(result.oldMetadata.drawn).toBe(0);expect(result.disposedReceivers).toBe(0);expect(result.bounded.visible).toBe(13);expect(result.bounded.drawn).toBe(8);expect(result.bounded.cached).toBe(8);expect(result.bounded.textureBytes).toBe(524288);expect(result.retained.cached).toBe(8);
});


test('native vehicle meters interpret encoded channels, flash and both framebuffer tint modes',async({page})=>{
 await page.goto('/tests/ui/fixtures/haloMaterials.html');
 const r=await page.evaluate(async()=>{const {renderMaterialChecks}=await import('/tests/ui/fixtures/haloMaterials.ts' /* @vite-ignore */);return renderMaterialChecks();});
 // Independently evaluate the four saturated native register stages, including
 // packed 8-bit constants and original blue/alpha channels. Never plain RGB.
 const q=(v:number)=>{const x=v*255,n=Math.floor(x);return (x-n===.5?(n%2?n+1:n):Math.round(x))/255;};
 const clamp=(v:number,lo=-1,hi=1)=>Math.max(lo,Math.min(hi,v));
 const expected=r.meterCases.map(c=>{const b=c.blue/255,a=c.alpha/255,[brightness,flash,value,gradient,extension]=c.inputs,mode2=!!(c.flags&8);
  if(!a)return[26,51,77,255];
  const ramp=clamp(8*q(1/Math.max(gradient*8,1))*b),edge=clamp(1-2*Math.max(0,clamp(4*(q(extension)-b))));
  const bg=clamp(b+.5-q(value))>=.5;
  const tint=[.7,.8,.9].map(v=>q(v*(mode2?brightness:1)));
  const color=[.2,.6,.1].map((v,i)=>{const mixed=clamp(q(v)*(1-clamp(ramp,0,1))+q([.8,.1,.2][i])*Math.max(0,ramp));return bg?q([.05,.1,.15][i]):clamp(mixed+Math.max(0,edge)*q([.1,.2,.3][i]*flash)*(c.flags&4?-1:1));});
  const out=color.map((v,i)=>Math.round(clamp(Math.max(0,v)*a*(mode2?tint[i]:q(brightness))+[.1,.2,.3][i]*(mode2?q(bg?.75:.25):tint[i]),0,1)*255));return [...out,255];
 });console.log('HALO_METER_PIXELS',JSON.stringify({actual:r.meters,expected}));
 expect(r.errors).toEqual([]);expect(r.reflectionGlError).toBe(0);
 for(const [i,pixel]of expected.entries())for(const[channel,v]of pixel.entries())expect(Math.abs(r.meters[i][channel]-v),'meter case '+i+' channel '+channel).toBeLessThanOrEqual(1);
});

test('dense BSP lighting prepares in a worker and preserves exact surface samples', async({page})=>{
  await page.goto('/tests/ui/fixtures/haloMaterials.html');
  const workerPaths:string[]=[];
  page.on('worker',worker=>workerPaths.push(worker.url()));
  const result=await page.evaluate(async()=>{
    const {hasIncidentSurfaceIndex,sampleIncidentRadiosity}=await import('/src/haloLightmap.ts' /* @vite-ignore */);
    const {prepareIncidentSurfaceIndex}=await import('/src/useIncidentSurfaceIndex.ts' /* @vite-ignore */);
    const positions:number[]=[],indices:number[]=[],normals:number[]=[],uvs:number[]=[],lightmapUvs:number[]=[],incidentRadiosity:number[]=[];
    const materialRanges:NonNullable<MeshData['materialRanges']>=[];
    const mesh:MeshData={positions,indices,normals,uvs,lightmapUvs,incidentRadiosity,materialRanges,
      label:'Dense lighting test',source:'synthetic'};
    function vertex(x:number,y:number,z:number){
      positions.push(x,y,z);normals.push(0,0,1);
      uvs.push(x/2,y/2);lightmapUvs.push((x%2)/2,(y%2)/2);
      incidentRadiosity.push(0.1,0.2,0.3+(x%2)*0.1);
    }
    // Replace four of the reference grid's triangles with stacked surfaces
    // and a coincident second BSP so the baseline remains 39,200 triangles.
    for(let y=0;y<=140;y++)for(let x=0;x<=140;x++)vertex(x,y,(x+y)*0.001);
    for(let y=0;y<140;y++)for(let x=0;x<140;x++){
      if(y===139&&x>=138)continue;
      const a=y*141+x,b=a+1,c=a+141,d=c+1;
      mesh.indices.push(a,b,d,a,d,c);
    }
    const baseCount=mesh.indices.length;
    for(let i=0;i<2;i++){
      const a=mesh.positions.length/3;
      vertex(0,0,0.5+i*0.5);vertex(1,0,0.5+i*0.5);
      vertex(1,1,0.5+i*0.5);vertex(0,1,0.5+i*0.5);
      mesh.indices.push(a,a+1,a+2,a,a+2,a+3);
    }
    const coincidentStart=mesh.indices.length-3;
    const coincident=mesh.indices.slice(0,3);
    mesh.indices.splice(coincidentStart,3,...coincident);
    const range={shaderTagId:42,bspIndex:0,lightmapIndex:0,lightmapPage:0,
      lightmapBitmapTagId:12,hasLightmapUvs:true,hasIncidentRadiosity:true,indexStart:0,indexCount:baseCount};
    materialRanges.push(range,{...range,indexStart:baseCount,indexCount:9,hasIncidentRadiosity:false},
      {...range,bspIndex:1,indexStart:coincidentStart,indexCount:3});
    const probes=Array.from({length:237},(_,i):{point:Vec3;bsp?:number}=>({point:[1.25+(i*7)%138,1.5+(i*11)%138,2]}));
    probes.push({point:[0.75,0.25,2],bsp:undefined},{point:[0.75,0.25,0.1],bsp:undefined},
      {point:[0.75,0.25,0.1],bsp:1});
    const read=(source:typeof mesh)=>probes.map(({point,bsp})=>sampleIncidentRadiosity(source,point,10,bsp));
    const workerMesh={...mesh},abortedMesh={...mesh};
    const groundTruth=read(mesh);
    const controller=new AbortController();
    const abandoned=prepareIncidentSurfaceIndex(abortedMesh,controller.signal);
    controller.abort();
    await abandoned;
    const cancelled=!hasIncidentSurfaceIndex(abortedMesh);
    const start=performance.now();
    const pending=prepareIncidentSurfaceIndex(workerMesh);
    const dispatchMs=performance.now()-start;
    const responsive=await Promise.race([
      pending.then(()=>false),new Promise<boolean>(resolve=>setTimeout(()=>resolve(true),0)),
    ]);
    await pending;
    const readyMs=performance.now()-start;
    return {cancelled,responsive,dispatchMs,readyMs,indexReady:hasIncidentSurfaceIndex(workerMesh),
      triangles:mesh.indices.length/3,samples:read(workerMesh),groundTruth};
  });
  expect(workerPaths.some(path=>path.includes('incidentSurface.worker'))).toBe(true);
  expect(result.cancelled).toBe(true);
  expect(result.responsive).toBe(true);
  expect(result.indexReady).toBe(true);
  expect(result.triangles).toBe(39200);
  expect(result.samples).toHaveLength(240);
  expect(result.samples.slice(0,237).every(sample=>sample?.bspIndex===0)).toBe(true);
  expect(result.samples.slice(237,239)).toEqual([null,null]);
  expect(result.samples[239]?.bspIndex).toBe(1);
  expect(result.samples).toEqual(result.groundTruth);
  console.log('DENSE_BSP_LIGHTING_WORKER',JSON.stringify({dispatchMs:result.dispatchMs,readyMs:result.readyMs,
    triangles:result.triangles,exactSamples:result.samples.length}));
});

test('GPU surface lighting crosses pages and stops at an opaque wall', async ({page})=>{
  await page.goto('/tests/ui/fixtures/haloMaterials.html');
  const values=await page.evaluate(async()=>{
    const {measureEmission}=await import('/tests/ui/fixtures/haloMaterials.ts');
    return measureEmission();
  });
  expect(values[0].lights).toBe(1);
  expect(values[0].red).toBeGreaterThan(.01);
  expect(values[0].green).toBe(0);
  expect(values[1].red).toBe(0);
});
