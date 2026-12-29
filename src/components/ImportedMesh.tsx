import { useEffect, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { collisionEdges } from '../haloGeometry';
import { modelFitPosition } from '../modelPreviewCamera';
import type { DdsImage } from '../haloDds';
import { Edges, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { MeshData } from '../types';
import type { QuickForgeDocument } from '../forge';

/** Preserved OBJ normals/UV seams with the same explicitly bound Halo surfaces
 * used by native compilation. Textures arrive only from the pinned source hook. */
export default function ImportedMesh({
  data,
  document,
  textures,
  selected,
  previewTexture,
}: {
  data: MeshData;
  document?: QuickForgeDocument;
  textures: Record<string, THREE.Texture>;
  selected: boolean;
  previewTexture?: THREE.Texture;
}) {
  const source = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
    geometry.setIndex(data.indices);
    if (data.normals?.length === data.positions.length)
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(data.normals, 3));
    else geometry.computeVertexNormals();
    if (data.uvs?.length) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(data.uvs, 2));
    const parts = data.parts?.length
      ? data.parts
      : [{ name: 'default', indexStart: 0, indexCount: data.indices.length }];
    const names = new Set(parts.map((p) => p.name));
    const assigned = document?.materials.filter((m) => m.shaderPath) ?? [];
    const materials = parts.map((part, index) => {
      const matches = assigned.filter((m) => m.name.toLowerCase() === part.name.toLowerCase());
      const surface =
        matches.length === 1
          ? matches[0]
          : matches.length === 0 && part.name === 'default' && names.size === 1 && assigned.length === 1
            ? assigned[0]
            : null;
      const texture = surface ? textures[surface.id] : null;
      geometry.addGroup(part.indexStart, part.indexCount, index);
      if (previewTexture) return new THREE.MeshBasicMaterial({map:previewTexture,side:THREE.DoubleSide});
      return new THREE.MeshStandardMaterial({
        color: texture ? '#ffffff' : surface ? new THREE.Color(...surface.color) : '#9eacb4',
        map: texture ?? null,
        roughness: 0.85,
        side: THREE.FrontSide,
      });
    });
    return { geometry, materials };
  }, [data, document?.materials, textures, previewTexture]);
  useEffect(
    () => () => {
      source.geometry.dispose();
      source.materials.forEach((m) => m.dispose());
    },
    [source],
  );
  return (
    <mesh geometry={source.geometry} material={source.materials}>
      {selected && <Edges color="#a1e6ed" threshold={25} />}
    </mesh>
  );
}

export type CollisionShape=Pick<MeshData,'positions'|'indices'>;

// Keep the source origin and scale. Fitting each mesh independently hides offsets.
export function CollisionOverlay({shape}:{shape:CollisionShape}){
  const edges=useMemo(()=>collisionEdges(shape),[shape]);
  useEffect(()=>()=>edges.dispose(),[edges]);
  return <lineSegments geometry={edges} renderOrder={10} raycast={()=>{}}>
    <lineBasicMaterial color="#ffbf49" depthTest={false} depthWrite={false} transparent opacity={0.95} toneMapped={false}/>
  </lineSegments>;
}

// Reuse the imported mesh renderer and camera fit for a single selected material.
export function RigidPreview({data,image,collision}:{data:MeshData;image:DdsImage;collision?:CollisionShape}) {
  const {center,radius}=useMemo(()=>{
    const box=new THREE.Box3().setFromArray(data.positions);
    const sphere=box.getBoundingSphere(new THREE.Sphere());
    return {center:sphere.center.negate(),radius:Math.max(.01,sphere.radius)};
  },[data]);
  const material=useMemo(()=>{
    const value=new THREE.DataTexture(image.pixels,image.width,image.height,THREE.RGBAFormat);
    value.colorSpace=THREE.SRGBColorSpace;
    value.flipY=true;
    value.wrapS=value.wrapT=THREE.RepeatWrapping;
    value.magFilter=THREE.LinearFilter;
    value.minFilter=THREE.LinearFilter;
    value.needsUpdate=true;
    return value;
  },[image]);
  useEffect(()=>()=>material.dispose(),[material]);
  const camera=useMemo(()=>({position:modelFitPosition(radius,1,40,'front'),up:new THREE.Vector3(0,0,1),
    fov:40,near:radius/100,far:radius*50}),[radius]);
  return <div style={{width:'100%',maxWidth:'min(420px, 42vh)',aspectRatio:'1'}} aria-label="Textured model">
    <Canvas frameloop="demand" dpr={[1,1.5]} camera={camera} fallback={<p>3D preview requires WebGL.</p>}>
      <group position={center}>
        <ImportedMesh data={data} textures={emptyTextures} selected={false} previewTexture={material}/>
        {collision&&<CollisionOverlay shape={collision}/>}
      </group>
      <OrbitControls makeDefault enableDamping={false} minDistance={radius*.1} maxDistance={radius*20}/>
    </Canvas>
  </div>;
}
const emptyTextures:Record<string,THREE.Texture>={};
