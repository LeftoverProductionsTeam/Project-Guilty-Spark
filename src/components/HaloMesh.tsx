import { useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { MeshData, ShaderPreview } from '../types';
import { shaderLegend, shaderForTriangle } from '../renderView';
import { batchBspGeometry, batchOpaqueObjectGeometry, renderIndices } from '../haloGeometry';
import { materialLightmapKey } from '../haloLightmap';
import type {SourceObjectLighting} from '../haloLightmap';
import { savedModelShader, resolveHaloPasses, type HaloPassBinding, updateHaloMaterial } from '../haloMaterial';
import {glassWithoutDiffuse,inactivePlasma,nativeMeterInputs} from '../nativeShaderTextures';
import {createChromaMaterial} from '../chromaKey';
const EMPTY_SHADER_TEXTURES: Record<number, THREE.Texture> = {};
const EMPTY_LIGHTMAP_TEXTURES: Record<string, THREE.Texture> = {};
const EMPTY_SHADER_METADATA: Record<number, ShaderPreview> = {};
const EMPTY_EXTRA_TEXTURES: Record<string, THREE.Texture> = {};
// Positions, winding and UVs are independent of streamed materials. Placed
// copies of a model can also share the immutable CPU arrays. Keep each mesh's
// GPU attributes, draw groups, picking indices and disposal independent.
function prepareBuffers(data: MeshData, secondUvs: boolean) {
  const indices=renderIndices(data);
  const index=indices.some(i=>i>=65535)?new Uint32Array(indices):new Uint16Array(indices);
  return {
    index,
    position:new Float32Array(data.positions),
    normal:data.normals?.length===data.positions.length ? new Float32Array(data.normals) : null,
    uv:data.uvs?.length===data.positions.length/3*2 ? new Float32Array(data.uvs) : null,
    uv1:secondUvs && data.lightmapUvs ? new Float32Array(data.lightmapUvs) : new Float32Array(data.positions.length/3*2),
  };
}
// Placement transforms are applied by the group. All instances of the same
// source mesh have identical local bounds, even across material changes.
const modelSpheres = new WeakMap<MeshData,THREE.Sphere>();
const modelBuffers = new WeakMap<MeshData, ReturnType<typeof prepareBuffers>>();
// Shader slots share one read-only texture dictionary per update. Index it
// once instead of scanning every detail texture for every placed model.
const shaderExtras = new WeakMap<Record<string, THREE.Texture>, Map<string, Record<string, THREE.Texture>>>();
function extraForShader(textures: Record<string, THREE.Texture>, tag: number) {
  let index=shaderExtras.get(textures);
  if(!index){
    index=new Map<string,Record<string,THREE.Texture>>();
    for(const [key,texture] of Object.entries(textures)){
      const separator=key.indexOf(':');
      if(separator<1)continue;
      const id=key.slice(0,separator);
      let roles=index.get(id);
      if(!roles)index.set(id,roles={});
      roles[key.slice(separator+1)]=texture;
    }
    shaderExtras.set(textures,index);
  }
  return index.get(String(tag))??EMPTY_EXTRA_TEXTURES;
}
export default function HaloMesh({
  data,
  wireframe = false,
  flatShading = false,
  color = '#526e79',
  materialLens = false,
  shaderTextures: suppliedShaderTextures = EMPTY_SHADER_TEXTURES,
  lightmapTextures: suppliedLightmapTextures = EMPTY_LIGHTMAP_TEXTURES,
  onShaderClick,
  onSurfaceClick,
  shaderMetadata: suppliedShaderMetadata = EMPTY_SHADER_METADATA,
  extraTextures: suppliedExtraTextures = EMPTY_EXTRA_TEXTURES,
  sky = false,
  sourceObject = false,
  localLighting,
  greenScreen = false,
  batchBsp = false,
  pickable = true,
}: {
  data: MeshData;
  wireframe?: boolean;
  flatShading?: boolean;
  color?: string;
  materialLens?: boolean;
  shaderTextures?: Record<number, THREE.Texture>;
  lightmapTextures?: Record<string, THREE.Texture>;
  onShaderClick?: (tagId: number) => void;
  onSurfaceClick?: (triangle:number,point:[number,number,number],additive:boolean)=>void;
  shaderMetadata?: Record<number, ShaderPreview>;
  extraTextures?: Record<string, THREE.Texture>;
  sky?: boolean;
  sourceObject?: boolean;
  localLighting?:SourceObjectLighting|null;
  greenScreen?: boolean;
  batchBsp?: boolean;
  pickable?: boolean;
}) {
  // The lens uses only shader IDs. Texture batches must not replace its palette or rebuild its groups.
  const shaderTextures = materialLens ? EMPTY_SHADER_TEXTURES : suppliedShaderTextures;
  const shaderMetadata = materialLens ? EMPTY_SHADER_METADATA : suppliedShaderMetadata;
  const lightmapTextures = materialLens ? EMPTY_LIGHTMAP_TEXTURES : suppliedLightmapTextures;
  const savedShader=useMemo(()=>savedModelShader(data.artworkDetailRepeat),[data.artworkDetailRepeat]);
  const extraTextures = materialLens ? EMPTY_EXTRA_TEXTURES : suppliedExtraTextures;
  const invalidate=useThree(state=>state.invalidate);
  const matte=useMemo(()=>greenScreen?createChromaMaterial():null,[greenScreen]);
  useEffect(()=>()=>matte?.dispose(),[matte]);
  const fallback = useMemo(() => new THREE.MeshStandardMaterial({
    color, side: THREE.DoubleSide, roughness: 0.85, metalness: 0.1,
    wireframe, flatShading, transparent: wireframe, opacity: wireframe ? 0.65 : 1,
  }), [color, wireframe, flatShading]);
  useEffect(() => () => fallback.dispose(), [fallback]);
  const needsMaterialLegend=useMemo(()=>materialLens||Object.keys(shaderTextures).length>0||
    Object.keys(lightmapTextures).length>0||Object.values(shaderMetadata).some(s=>glassWithoutDiffuse(s)||inactivePlasma(s,data.stationaryFunctionValues)),
    [materialLens,shaderTextures,lightmapTextures,shaderMetadata,data.stationaryFunctionValues]);
  const legend=useMemo(()=>needsMaterialLegend?shaderLegend(data):[],[data,needsMaterialLegend]);
  const hasSecondUvs = useMemo(() =>
    !!data.lightmapUvs &&
    data.lightmapUvs.length === (data.positions.length / 3) * 2 &&
    data.lightmapUvs.every((value) => Number.isFinite(value) && Math.abs(value) <= 32), [data.lightmapUvs, data.positions.length]);
  const materialKey = (range: NonNullable<MeshData['materialRanges']>[number]) => {
    const pageKey = materialLightmapKey(range, hasSecondUvs, lightmapTextures) ?? '';
    return `${range.shaderTagId}|${pageKey}`;
  };
  const materialKeys = useMemo(
    () => [...new Set((data.materialRanges ?? []).map(materialKey))],
    [data, lightmapTextures, hasSecondUvs],
  );
  // A batch updates the shared dictionaries for the whole level. Only
  // rebuild this mesh's materials when one of its own bindings changes.
  // Texture IDs are unique within the renderer, including manual swaps.
  const bindings = useMemo(() => {
    let signature='';
    for(const {tagId} of legend){
      signature+='|'+tagId+'='+(shaderTextures[tagId]?.id??'-');
      for(const [role,texture] of Object.entries(extraForShader(extraTextures,tagId))){
        signature+=';'+role+'='+texture.id;
      }
    }
    return signature;
  },[legend,shaderTextures,extraTextures]);
  const committed = useRef<{sourceObject:boolean;values:THREE.Material[]; native:Map<string,HaloPassBinding>} | null>(null);
  const materials = useMemo(() => {
    if(!legend.length)return null;
    const slots=new Map<string,number[]>();
    const native=new Map<string,HaloPassBinding>();
    if (materialLens) {
      const swatch = (color: string) => new THREE.MeshBasicMaterial({
        color, side: THREE.DoubleSide, toneMapped: false, fog: false,
      });
      const values = [swatch('#526e79')];
      for (const {tagId, color} of legend) slots.set(tagId + '|', [values.push(swatch(color)) - 1]);
      return {values, slots, native, sourceObject};
    }
    const values:THREE.Material[]=[new THREE.MeshStandardMaterial({color:'#526e79',side:THREE.DoubleSide,roughness:0.85})];
    let untexturedSlot: number[] | undefined;
    for(const key of materialKeys){
      const [tagText,lightPageKey]=key.split('|'),tag=Number(tagText);
      const lightMap=lightPageKey?(lightmapTextures[lightPageKey]??null):null;
      let passes:THREE.Material[];
      const metadata=tag<0 && data.source==='obj' && data.artworkSha256
        ? savedShader : shaderMetadata[tag];
      const meterInputs=nativeMeterInputs(metadata,data.stationaryFunctionValues),meterUnavailable=metadata?.kind==='meter'&&!meterInputs;
      // Retain the source range for selection, wireframe and material inspection.
      // An inactive additive shield must not write the gray fallback or depth.
      if(!wireframe&&inactivePlasma(metadata,data.stationaryFunctionValues)){
        slots.set(key,[]);
        continue;
      }
      if(!meterUnavailable&&(shaderTextures[tag]||glassWithoutDiffuse(metadata))&&!wireframe){
        const layers=extraForShader(extraTextures,tag);
        const extra=tag<0&&data.artworkDetailRepeat&&!data.artworkDetailSha256
          ? {...layers,primaryDetail:shaderTextures[tag]}:layers;
        const source=metadata,change=source?.changeColorSource?data.changeColors?.[source.changeColorSource-1]:undefined;
        const resolved=resolveHaloPasses(committed.current?.sourceObject===sourceObject?committed.current.native.get(key):undefined,shaderTextures[tag]??null,lightMap,
          source?.kind==='meter'?{...source,meterInputs:meterInputs!}:change?{...source,changeColor:change}:source,extra,sky);
        native.set(key,resolved);
        passes=resolved.passes;
      }else if (!shaderTextures[tag] && !lightMap) {
        if (!untexturedSlot) {
          const material = new THREE.MeshStandardMaterial({
            color: '#8c9292', side: THREE.DoubleSide, roughness: 0.85,
          });
          material.userData.haloSourceObject = sourceObject;
          untexturedSlot = [values.push(material) - 1];
        }
        slots.set(key, untexturedSlot);
        continue;
      }else passes=[new THREE.MeshStandardMaterial({
        color:'#ffffff',
        map:meterUnavailable?null:shaderTextures[tag]??null,lightMap,lightMapIntensity:1,
        alphaTest:shaderTextures[tag]?.userData.alphaTest?0.5:0,side:THREE.DoubleSide,roughness:0.85,
      })];
      for(const material of passes)material.userData.haloSourceObject=sourceObject;
      slots.set(key,passes.map((_,i)=>values.length+i));values.push(...passes);
    }
    return{values,slots,native,sourceObject};
  },[legend,materialKeys,bindings,lightmapTextures,materialLens,shaderMetadata,savedShader,data.artworkDetailSha256,data.changeColors,data.stationaryFunctionValues,sky,sourceObject,wireframe]);
  // Bind a changed placement before its first draw with these materials.
  useLayoutEffect(()=>{
    for(const material of materials?.values??[])material.userData.haloObjectLighting=localLighting??null;
    invalidate();
  },[materials,localLighting,invalidate]);
  // Texture completion may replace a material without rebuilding its geometry.
  // Rebuild groups only if the ordered native pass layout actually changes.
  const materialLayout=useMemo(()=>materials?[...materials.slots].map(([key,slots])=>key+':'+slots.join(',')).join(';'):'',[materials]);
  const opaqueLayout = useMemo(()=>(materials?.values ?? [fallback]).map(material => material.transparent ? '0' : '1').join(''),[materials,fallback]);
  const buffers = useMemo(()=>{
    if (!sourceObject) return prepareBuffers(data,hasSecondUvs);
    let prepared=modelBuffers.get(data);
    if(!prepared){
      prepared=prepareBuffers(data,hasSecondUvs);
      modelBuffers.set(data,prepared);
    }
    return prepared;
  },[data,sourceObject,hasSecondUvs]);
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(buffers.position,3));
    g.setIndex(new THREE.BufferAttribute(buffers.index,1));
    if(buffers.normal) g.setAttribute('normal',new THREE.BufferAttribute(buffers.normal,3));
    else g.computeVertexNormals();
    if(buffers.uv) g.setAttribute('uv',new THREE.BufferAttribute(buffers.uv,2));
    g.setAttribute('uv1',new THREE.BufferAttribute(buffers.uv1,2));
    if(hasSecondUvs) g.setAttribute('uv2',new THREE.BufferAttribute(buffers.uv1,2));
    if (legend.length && data.materialRanges?.length) {
      const materialIndex = materials?.slots;
      let next = 0;
      for (const range of [...data.materialRanges].sort((a, b) => a.indexStart - b.indexStart)) {
        const start = Math.max(next, range.indexStart);
        const end = Math.min(data.indices.length, range.indexStart + range.indexCount);
        if (start > next) g.addGroup(next, start - next, 0);
        if (end > start) for(const slot of materialIndex?.get(materialKey(range))??[0])g.addGroup(start,end-start,slot);
        next = Math.max(next, end);
      }
      if (next < data.indices.length) g.addGroup(next, data.indices.length - next, 0);
    }
    if (sourceObject) {
      const sphere=modelSpheres.get(data);
      if (sphere) g.boundingSphere=sphere.clone();
      else {
        g.computeBoundingSphere();
        if(g.boundingSphere)modelSpheres.set(data,g.boundingSphere.clone());
      }
    }
    return g;
  }, [buffers, data, legend, materialLayout, hasSecondUvs, sourceObject]);
  const batches = useMemo(() => {
    if (wireframe || sky || greenScreen) return null;
    const opaque = Array.from(opaqueLayout, bit => bit === '1');
    if (sourceObject) {
      const batch = batchOpaqueObjectGeometry(geometry, opaque);
      return batch ? [batch] : null;
    }
    return batchBsp ? batchBspGeometry(geometry, data.parts, opaque) : null;
  }, [geometry, data.parts, batchBsp, wireframe, sky, sourceObject, greenScreen, opaqueLayout]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => batches?.forEach(batch => batch.geometry.dispose()), [batches]);
  // Retire only displaced materials after a commit. Interrupted renders never
  // evict the live set. Texture lifetime remains with the owning map.
  useLayoutEffect(()=>{
    const previous=committed.current;
    if(previous && previous!==materials){
      const retained=new Set(materials?.values);
      for(const material of previous.values)if(!retained.has(material))material.dispose();
    }
    committed.current=materials;
  },[materials]);
  useLayoutEffect(()=>()=>{
    committed.current?.values.forEach(material=>material.dispose());
    committed.current=null;
  },[]);
  return <>
    {(batches ?? [{geometry, sourceFaces: undefined}]).map(({geometry: drawGeometry, sourceFaces}, index) => <mesh
      key={index}
      userData={{haloNativeShadow:sourceObject&&!greenScreen&&!wireframe?{data,localLighting}:null}}
      geometry={drawGeometry}
      material={matte ?? materials?.values ?? fallback}
      frustumCulled={!sky}
      onBeforeRender={(_renderer, scene, camera, _geometry, material) =>
        updateHaloMaterial(material, scene, camera, invalidate)
      }
      raycast={sky || !pickable ? () => null : undefined}
      onClick={(event) => {
        const triangle = event.faceIndex == null ? null : sourceFaces?.[event.faceIndex] ?? event.faceIndex;
        if(onSurfaceClick&&!materialLens&&triangle!=null&&event.button===0&&event.delta<=5){event.stopPropagation();onSurfaceClick(triangle,event.point.toArray(),event.ctrlKey);return;}
        if (
          !onShaderClick ||
          (!materialLens && !sourceObject) ||
          triangle == null ||
          event.button !== 0 ||
          event.delta > 5
        )
          return;
        const tagId = shaderForTriangle(data, triangle);
        if (tagId === null) return;
        event.stopPropagation();
        onShaderClick(tagId);
      }}
    />)}
  </>;
}

export function LibraryModelPreview({position,model,wireframe}:{
  position: import('../types').Vec3;
  model: import('../useOwnedForgeModels').OwnedModelView;
  wireframe?: boolean;
}) {
  return <group position={position}>
    <HaloMesh data={model.mesh} shaderTextures={model.shaderTextures} shaderMetadata={model.shaderMetadata}
      extraTextures={model.extraTextures} wireframe={wireframe} pickable={false}/>
  </group>;
}
