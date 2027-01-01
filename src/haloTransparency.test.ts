import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyHaloBlend, genericCombiner } from './haloTransparency';
import { savedModelShader, savedSceneryShader, resolveHaloPasses, createHaloMaterial, createHaloMaterialPasses, updateHaloMaterial } from './haloMaterial';
import { planOwnedMaterialPreviews } from './ownedMaterialBatch';
import type { MapHeader, Tag } from './types';
import type { ShaderPreview, ShaderStage } from './types';

const stage: ShaderStage = {
  flags: 0,
  constant0Source: 0,
  constant0Function: 0,
  constant0Period: 1,
  constant0Lower: [1, 1, 1, 1],
  constant0Upper: [1, 1, 1, 1],
  constant1: [0, 0, 0, 0],
  colorInputs: [5, 0, 6, 0, 0, 0, 0, 0],
  colorOutputs: [0, 0, 0, 0, 1, 0],
  alphaInputs: [5, 0, 1, 0, 0, 0, 0, 0],
  alphaOutputs: [0, 0, 1, 0],
};
const metadata: ShaderPreview = {
  alphaTest: false,
  twoSided: true,
  uvScale: [1, 1],
  kind: 'generic',
  framebufferBlend: 3,
  stages: [stage],
};
describe('native material repeats',()=>{
  it('refreshes saved model detail and tiling without replacing the base',()=>{
    const base=new THREE.Texture(),detail=new THREE.Texture();
    const first=resolveHaloPasses(undefined,base,null,savedModelShader(),{});
    const next=resolveHaloPasses(first,base,null,savedModelShader(6),{primaryDetail:detail});
    try {
      const {uniforms}=next.passes[0] as THREE.ShaderMaterial;
      expect(uniforms.hasPrimary.value).toBe(true);
      expect(uniforms.primaryDetail.value).toBe(detail);
      expect(uniforms.primaryRepeat.value.toArray()).toEqual([6,6]);
    } finally {
      for(const pass of new Set([...first.passes,...next.passes]))pass.dispose();
      base.dispose();detail.dispose();
    }
  });
  it('renders saved scenery as a one-sided CE model with alpha cutouts',()=>{
    const base=new THREE.DataTexture(null,128,256);
    const binding=resolveHaloPasses(undefined,base,null,savedSceneryShader,{});
    try {
      const material=binding.passes[0] as THREE.ShaderMaterial;
      expect(material.uniforms.kind.value).toBe(1);
      expect(material.uniforms.alphaTest.value).toBe(true);
      expect(material.side).toBe(THREE.FrontSide);
      expect(resolveHaloPasses(binding,base,null,savedSceneryShader,{})).toBe(binding);
    } finally {
      binding.passes.forEach(pass=>pass.dispose());
      base.dispose();
    }
  });
  it('applies independent U/V ratios and updates only changed bindings',()=>{
    const base=new THREE.DataTexture(null,256,128),primaryDetail=new THREE.DataTexture(null,32,64);
    const secondaryDetail=new THREE.DataTexture(null,128,128),microDetail=new THREE.DataTexture(null,128,32);
    const env:ShaderPreview={...metadata,kind:'environment',rescaleDetailMaps:true,detailScales:[2,4,3],bumpScale:4,bumpRepeat:[2,8]};
    const extra={primaryDetail,secondaryDetail,microDetail};
    const binding=resolveHaloPasses(undefined,base,null,env,extra);
    expect(resolveHaloPasses(binding,base,null,env,{...extra})).toBe(binding);
    const uniforms=binding.passes[0].uniforms;
    expect(uniforms.primaryRepeat.value.toArray()).toEqual([16,4]);
    expect(uniforms.secondaryRepeat.value.toArray()).toEqual([8,4]);
    expect(uniforms.microRepeat.value.toArray()).toEqual([6,12]);
    expect(uniforms.normalScale.value.toArray()).toEqual([2,8]);
    const swap=resolveHaloPasses(binding,base,null,env,{...extra,primaryDetail:microDetail});
    expect(swap.passes[0].uniforms.primaryRepeat.value.toArray()).toEqual([4,8]);
    const legacy=createHaloMaterial(base,null,{...env,rescaleDetailMaps:false,bumpRepeat:undefined},extra);
    expect(legacy.uniforms.primaryRepeat.value.toArray()).toEqual([2,2]);
    expect(legacy.uniforms.normalScale.value.toArray()).toEqual([4,4]);
    const model=createHaloMaterial(base,null,{...env,kind:'model',detailVScale:3},extra);
    expect(model.uniforms.primaryRepeat.value.toArray()).toEqual([2,6]);
    for(const resource of [...binding.passes,...swap.passes,legacy,model,base,...Object.values(extra)])resource.dispose();
  });
});
describe('source transparent materials', () => {
  it('renders explicitly absent glass diffuse as zero contribution while retaining the authored tint and reflection',()=>{
    const cube=new THREE.CubeTexture(),passes=createHaloMaterialPasses(null,null,{...metadata,kind:'glass',glassDiffuseAbsent:true,glassTint:[.4,.5,.6],reflection:{bitmapTagId:7,perpendicularBrightness:.1,parallelBrightness:.7,perpendicularTint:[1,1,1],parallelTint:[1,1,1],falloff:0,cutoff:0}},{reflectionCube:cube}),[tint,material]=passes;
    expect(passes).toHaveLength(2);expect(tint.blendSrc).toBe(THREE.ZeroFactor);expect(tint.blendDst).toBe(THREE.SrcColorFactor);
    expect(tint.uniforms.glassTint.value.toArray()).toEqual([.4,.5,.6]);expect(tint.uniforms.reflectionCube.value).toBe(cube);
    expect(material.blendSrc).toBe(THREE.OneFactor);expect(material.blendDst).toBe(THREE.OneMinusSrcAlphaFactor);
    expect(material.uniforms.hasBase.value).toBe(false);expect(material.uniforms.baseMap.value).toBeNull();expect(material.uniforms.hasReflection.value).toBe(true);expect(material.uniforms.alphaBlended.value).toBe(true);
    expect(()=>createHaloMaterial(null,null,{...metadata,kind:'model'},{})).toThrow(/actual diffuse/);passes.forEach(pass=>pass.dispose());cube.dispose();
  });
  it('uses one neutral glass pass and shares source images with a non-neutral tint pass',()=>{
    const base=new THREE.Texture(),map=new THREE.Texture();
    const neutral=createHaloMaterialPasses(base,null,{...metadata,kind:'glass',glassTint:[1,1,1]},{});
    expect(neutral).toHaveLength(1);expect(neutral[0].uniforms.alphaTest.value).toBe(false);
    const textured=createHaloMaterialPasses(base,null,{...metadata,kind:'glass',glassTint:[1,1,1],glassTintScale:2},{glassTintMap:map});
    expect(textured).toHaveLength(2);
    expect(textured[0].uniforms.glassTintMap.value).toBe(map);expect(textured[1].uniforms.glassTintMap.value).toBe(map);
    expect(textured[0].uniforms.baseMap.value).toBe(base);expect(textured[0].uniforms.glassTintScale.value).toBe(2);
    for(const pass of [...neutral,...textured])pass.dispose();base.dispose();map.dispose();
  });
  it('continues visible native shader animation while static materials need no idle frames', () => {
    const base = new THREE.Texture(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const staticMaterial=createHaloMaterial(base,null,metadata,{});
    let frames=0;
    updateHaloMaterial(staticMaterial,scene,camera,()=>frames++);
    expect(frames).toBe(0);
    const animated=createHaloMaterial(base,null,{...metadata,stages:[{...stage,constant0Function:6,constant0Lower:[0,0,0,0]}]},{});
    expect(animated.userData.haloAnimated).toBe(true);
    updateHaloMaterial(animated,scene,camera,()=>frames++);
    updateHaloMaterial(animated,scene,camera,()=>frames++);
    expect(frames).toBe(2);
    const constant=createHaloMaterial(base,null,{...metadata,stages:[{...stage,constant0Function:6}]},{});
    expect(constant.userData.haloAnimated).toBe(false);
    staticMaterial.dispose();animated.dispose();constant.dispose();base.dispose();
  });
  it('routes native transparent-generic dependencies into the viewport texture planner', () => {
    const tags: Tag[] = [
      {
        id: 1,
        index: 0,
        class: 'sotr',
        path: 'scenery/portal',
        dataOffset: 64,
        external: false,
        fields: [],
        primaryBitmapStatus: 'resolved',
        shaderPreview: metadata,
        references: [{ label: 'Base map', targetId: 2, class: 'bitm', offset: 128 }],
      },
      {
        id: 2,
        index: 1,
        class: 'bitm',
        path: 'scenery/portal mask',
        dataOffset: 256,
        external: false,
        fields: [],
        references: [],
      },
    ];
    const plan = planOwnedMaterialPreviews(
      { sha256: 'a'.repeat(64), header: { version: 13, engine: 'synthetic' } as MapHeader, tags },
      {
        source: 'halo-render-untextured',
        label: 'actual material slot',
        positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        indices: [0, 1, 2],
        materialRanges: [{ shaderTagId: 1, bspIndex: 0, lightmapIndex: 0, indexStart: 0, indexCount: 3 }],
      },
    );
    expect(plan.shaderTasks).toHaveLength(1);
    expect(plan.shaderTasks[0].bitmapTagId).toBe(2);
    expect(plan.skipped).toEqual([]);
  });
  it('distinguishes additive glow from alpha-multiply-add and uses neutral transparent depth', () => {
    const m = new THREE.ShaderMaterial();
    applyHaloBlend(m, 3);
    expect(m.blendSrc).toBe(THREE.OneFactor);
    expect(m.blendDst).toBe(THREE.OneFactor);
    applyHaloBlend(m, 7);
    expect(m.blendSrc).toBe(THREE.SrcAlphaFactor);
    applyHaloBlend(m, 0);
    expect(m.blendDst).toBe(THREE.OneMinusSrcAlphaFactor);
    m.dispose();
    const t = new THREE.Texture(),
      halo = createHaloMaterial(t, null, metadata, {});
    expect(halo.transparent).toBe(true);
    expect(halo.depthWrite).toBe(false);
    expect(halo.uniforms.kind.value).toBe(3);
    halo.dispose();
    t.dispose();
  });
  it('retains parallel combiner operations and rejects malformed programs', () => {
    const glsl = genericCombiner(metadata);
    expect(glsl.indexOf('float aab')).toBeLessThan(glsl.indexOf('reg[6].rgb='));
    expect(glsl).toContain('base=clamp(reg[6]');
    expect(() =>
      genericCombiner({ ...metadata, stages: [{ ...stage, colorInputs: [25, 0, 0, 0, 0, 0, 0, 0] }] }),
    ).toThrow('Unsupported');
    expect(genericCombiner({ ...metadata, stages: [] })).toBe('base=maps[0];');
  });
  it('uses authored model decal alpha rather than forcing an opaque rectangle', () => {
    const t = new THREE.Texture(),
      m = createHaloMaterial(
        t,
        null,
        { ...metadata, kind: 'model', stages: [], alphaTest: true, alphaBlended: true, decal: true },
        {},
      );
    expect(m.depthWrite).toBe(false);
    expect(m.polygonOffset).toBe(true);
    expect(m.uniforms.alphaBlended.value).toBe(true);
    expect(m.uniforms.alphaTest.value).toBe(false);
    m.dispose();
    t.dispose();
  });
});

it('keeps unchanged passes through other page uploads and invalidates every changed shader input',()=>{
  const base=new THREE.Texture(),light=new THREE.Texture(),detail=new THREE.Texture();
  const original=resolveHaloPasses(undefined,base,light,undefined,{detail});
  expect(resolveHaloPasses(original,base,light,undefined,{detail})).toBe(original);
  for(const next of [
    resolveHaloPasses(original,detail,light,undefined,{detail}),
    resolveHaloPasses(original,base,null,undefined,{detail}),
    resolveHaloPasses(original,base,light,undefined,{}),
    resolveHaloPasses(original,base,light,undefined,{detail:base}),
    resolveHaloPasses(original,base,light,undefined,{detail},true),
  ]){
    expect(next.passes[0]).not.toBe(original.passes[0]);
    next.passes.forEach(p=>p.dispose());
  }
  original.passes.forEach(p=>p.dispose());
  for(const texture of [base,light,detail])texture.dispose();
});
