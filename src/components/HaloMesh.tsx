import { useMemo, useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { MeshData, ShaderPreview } from '../types';
import { shaderLegend, shaderForTriangle } from '../renderView';
import { batchBspGeometry, batchOpaqueObjectGeometry, renderIndices } from '../haloGeometry';
import { materialLightmapKey } from '../haloLightmap';
import type {SourceObjectLighting} from '../haloLightmap';
import { createHaloMaterialPasses, updateHaloMaterial } from '../haloMaterial';
import {glassWithoutDiffuse,nativeMeterInputs} from '../nativeShaderTextures';
import {createChromaMaterial} from '../chromaKey';
const EMPTY_SHADER_TEXTURES: Record<number, THREE.Texture> = {};
const EMPTY_LIGHTMAP_TEXTURES: Record<string, THREE.Texture> = {};
const EMPTY_SHADER_METADATA: Record<number, ShaderPreview> = {};
const EMPTY_EXTRA_TEXTURES: Record<string, THREE.Texture> = {};
export default function HaloMesh({
  data,
  wireframe = false,
  flatShading = false,
  color = '#526e79',
  materialLens = false,
  shaderTextures = EMPTY_SHADER_TEXTURES,
  lightmapTextures = EMPTY_LIGHTMAP_TEXTURES,
  onShaderClick,
  onSurfaceClick,
  shaderMetadata = EMPTY_SHADER_METADATA,
  extraTextures = EMPTY_EXTRA_TEXTURES,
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
  const {invalidate}=useThree();
  const matte=useMemo(()=>greenScreen?createChromaMaterial():null,[greenScreen]);
  useEffect(()=>()=>matte?.dispose(),[matte]);
  const fallback = useMemo(() => new THREE.MeshStandardMaterial({
    color, side: THREE.DoubleSide, roughness: 0.85, metalness: 0.1,
    wireframe, flatShading, transparent: wireframe, opacity: wireframe ? 0.65 : 1,
  }), [color, wireframe, flatShading]);
  useEffect(() => () => fallback.dispose(), [fallback]);
  const needsMaterialLegend=materialLens||Object.keys(shaderTextures).length>0||Object.keys(lightmapTextures).length>0||Object.values(shaderMetadata).some(glassWithoutDiffuse);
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
  const materials = useMemo(() => {
    if(!legend.length)return null;
    const values:THREE.Material[]=[new THREE.MeshStandardMaterial({color:'#526e79',side:THREE.DoubleSide,roughness:0.85})];
    const slots=new Map<string,number[]>();
    let untexturedSlot: number[] | undefined;
    for(const key of materialKeys){
      const [tagText,lightPageKey]=key.split('|'),tag=Number(tagText);
      const entry=legend.find(item=>item.tagId===tag),lightMap=lightPageKey?(lightmapTextures[lightPageKey]??null):null;
      let passes:THREE.Material[];
      const metadata=shaderMetadata[tag],meterInputs=nativeMeterInputs(metadata,data.stationaryFunctionValues),meterUnavailable=metadata?.kind==='meter'&&!meterInputs;
      if(!meterUnavailable&&(shaderTextures[tag]||glassWithoutDiffuse(metadata))&&!materialLens&&!wireframe){
        const extra:Record<string,THREE.Texture>={};
        for(const [key,texture] of Object.entries(extraTextures))if(key.startsWith(`${tag}:`))extra[key.slice(key.indexOf(':')+1)]=texture;
        const source=shaderMetadata[tag],change=source?.changeColorSource?data.changeColors?.[source.changeColorSource-1]:undefined;
        passes=createHaloMaterialPasses(shaderTextures[tag]??null,lightMap,source?.kind==='meter'?{...source,meterInputs:meterInputs!}:change?{...source,changeColor:change}:source,extra,sky);
      }else if (!shaderTextures[tag] && !lightMap && !materialLens) {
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
        color:shaderTextures[tag]||lightMap?'#ffffff':materialLens?(entry?.color??'#8c9292'):'#8c9292',
        map:meterUnavailable?null:shaderTextures[tag]??null,lightMap,lightMapIntensity:1,
        alphaTest:shaderTextures[tag]?.userData.alphaTest?0.5:0,side:THREE.DoubleSide,roughness:0.85,
      })];
      for(const material of passes)material.userData.haloSourceObject=sourceObject;
      slots.set(key,passes.map((_,i)=>values.length+i));values.push(...passes);
    }
    return{values,slots};
  },[legend,materialKeys,shaderTextures,lightmapTextures,materialLens,shaderMetadata,data.changeColors,data.stationaryFunctionValues,extraTextures,sky,sourceObject,wireframe]);
  useEffect(()=>{
    for(const material of materials?.values??[])material.userData.haloObjectLighting=localLighting??null;
    invalidate();
  },[materials,localLighting,invalidate]);
  // Texture completion may replace a material without rebuilding its geometry.
  // Rebuild groups only if the ordered native pass layout actually changes.
  const materialLayout=materials?[...materials.slots].map(([key,slots])=>key+':'+slots.join(',')).join(';'):'';
  const opaqueLayout = (materials?.values ?? [fallback]).map(material => material.transparent ? '0' : '1').join('');
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
    g.setIndex(renderIndices(data));
    if (data.normals?.length === data.positions.length) {
      g.setAttribute('normal', new THREE.Float32BufferAttribute(data.normals, 3));
    } else {
      g.computeVertexNormals();
    }
    if (data.uvs?.length === (data.positions.length / 3) * 2) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(data.uvs, 2));
    }
    if (hasSecondUvs && data.lightmapUvs) {
      // Modern Three uses channel=1/uv1 for lightMap; also set uv2 for
      // older renderer integrations. These are original cached UVs.
      g.setAttribute('uv1', new THREE.Float32BufferAttribute(data.lightmapUvs, 2));
      g.setAttribute('uv2', new THREE.Float32BufferAttribute(data.lightmapUvs, 2));
    } else
      g.setAttribute(
        'uv1',
        new THREE.Float32BufferAttribute(new Float32Array((data.positions.length / 3) * 2), 2),
      );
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
    return g;
  }, [data, legend, materialLayout, hasSecondUvs]);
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
  useEffect(() => () => materials?.values.forEach((material) => material.dispose()), [materials]);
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
