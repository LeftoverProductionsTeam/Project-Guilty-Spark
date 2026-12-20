import {createPortal} from 'react-dom';
import { texturePreviewBudget } from '../resourceBudgets';
import SceneEffects, {useShaderPreparation} from './SceneEffects';
import {native} from '../api';
import {readReplacementTexture} from '../ownedBitmapMipmaps';
import type { Project } from '../types';
import { DEFAULT_RENDER_FEATURES } from '../renderFeatures';
const showcaseFeatures = {
  ...DEFAULT_RENDER_FEATURES,
  // Render the transparent Home model in one pass. Native materials still
  // supply the Monitor eye color and reflections.
  enabled: false,
  exposureEv: -0.15,
  normalMaps:false,
  specular:false,
  selfIllumination:false,
  toneMapping: 'source' as const,
};
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentRef, RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {OrbitControls} from '@react-three/drei';
import { configureSourceTexture } from '../sourceTexture';
import { extraTextureKey } from '../haloMaterial';
import * as THREE from 'three';
import type { ForgeAsset } from '../forge';

import { useOwnedForgeModels, forgeModelKey } from '../useOwnedForgeModels';
import type { OwnedModelView } from '../useOwnedForgeModels';
import type { EditorEnvironment } from '../environment';
import { sourceSurfaceEnvironment } from '../environment';
import {modelSourceAppearance} from '../modelSourceAppearance';
import {nativeMeterInputs,glassWithoutDiffuse,unassignedNativeTriangles,withEditedReflections} from '../nativeShaderTextures';
import type {ModelSourceAppearance} from '../modelSourceAppearance';
import HaloMesh from './HaloMesh';
import AnimatedBiped from './AnimatedBiped';
import { useNativeModelAnimations } from '../useNativeModelAnimations';
import { animationDeformer, modelBindTransform } from '../animation';
import TransformControls from './HaloTransformControls';
import type { VrPointPreview } from './NativeModelMarkers';
import type { AnimationClip, AnimationPreview } from '../animation';
import SceneEnvironment from './SceneEnvironment';
import '../nativeModelPreview.css';
import { useWorkspaceActivity } from './WorkspaceActivity';
import { readMapSession, writeMapSession } from '../mapSession';
import { frameThumbnail, modelFitPosition, validModelPreviewCamera } from '../modelPreviewCamera';
import ShieldLoading from './ShieldLoading';
import ViewportActivity from './ViewportActivity';
import type { ModelViewPreset } from '../modelPreviewCamera';
import type { MeshData } from '../types';
import { loadOwnedCollision } from '../useEndToFloor';

type ThumbnailFrame = {current: ReturnType<typeof frameThumbnail>};
function capturePreview(canvas: HTMLCanvasElement, frame?: ThumbnailFrame) {
  // Trim the unused axis once so object-fit can adapt to any card size, even
  // when the user moves Preview size after the thumbnail is already cached.
  if (!frame?.current) return canvas.toDataURL('image/png');
  const x = Math.floor(canvas.width * (1 - frame.current.width) / 2);
  const y = Math.floor(canvas.height * (1 - frame.current.height) / 2);
  const crop = document.createElement('canvas');
  crop.width = Math.max(1, canvas.width - 2 * x);
  crop.height = Math.max(1, canvas.height - 2 * y);
  const ctx = crop.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/png');
  ctx.drawImage(canvas, -x, -y);
  return crop.toDataURL('image/png');
}

function Snapshot({ ready, onSnapshot, thumbnail, frame }: { frame?: ThumbnailFrame; ready: boolean; onSnapshot: (url: string) => void; thumbnail?: object }) {
  const prepared=useShaderPreparation(thumbnail);
  const { gl,scene,camera } = useThree(),
    frames = useRef(0),
    done = useRef(false);
  useFrame(() => {
    if (!ready || done.current || !prepared()) return;
    // A thumbnail owns this canvas. Do not draw partially loaded materials
    // or count frames spent waiting for their programs to link.
    if(thumbnail)gl.render(scene,camera);
    if (++frames.current > (thumbnail ? 1 : 3)) {
      done.current = true;
      requestAnimationFrame(() => onSnapshot(capturePreview(gl.domElement, frame)));
    }
  },thumbnail?1:0);
  return null;
}
function FirstUsableFrame({ready,onReady}:{ready:boolean;onReady:()=>void}){
  const sent=useRef(false);
  useFrame(()=>{if(ready&&!sent.current){sent.current=true;requestAnimationFrame(onReady);}});
  return null;
}
function Model({
  thumbnailFrame,
  view,
  live,
  showcase,
  corner,
  monitor,
  headPortrait,
  portrait,
  animation,
  framingClip,
  onAnimationError,
  identity,
  framing,
  surface,
  collision,
  vrPoint,
}: {
  thumbnailFrame?: ThumbnailFrame;
  view: OwnedModelView;
  live: boolean;
  showcase: boolean;
  corner:boolean;
  monitor:boolean;
  headPortrait:boolean;
  portrait: boolean;
  animation?: AnimationPreview;
  framingClip?: AnimationClip;
  onAnimationError: (error: string) => void;
  identity:{projectId:string;sourceHash:string;tagId:number};
  framing:{preset:ModelViewPreset;revision:number};
  surface: 'render' | 'collision';
  collision: MeshData | null;
  vrPoint?: VrPointPreview;
}) {
  const group = useRef<THREE.Group>(null),
    { camera, gl, invalidate } = useThree();
  const pointer=useRef({x:0,y:0});
  const showcaseRestYaw = useRef(0);
  const mouse=useRef<{x:number;y:number}|null>(null);
  const manipulating=useRef(false);
  const interactiveShowcase=showcase&&!portrait;
  const {active}=useWorkspaceActivity();
  const controls=useRef<ComponentRef<typeof OrbitControls>>(null);
  const sessionKey=`preview.camera.${identity.tagId}`;
  const remember=()=>{
    const target=controls.current?.target??new THREE.Vector3();
    const value={sourceHash:identity.sourceHash,position:camera.position.toArray(),target:target.toArray()};
    if(!showcase&&validModelPreviewCamera(value,identity.sourceHash,fit.radius))writeMapSession(identity.projectId,sessionKey,value);
    gl.domElement.dataset.gsPreviewCamera=JSON.stringify(value);invalidate();
  };
  const lastPoseReport = useRef(0);
  const poseVectors = useMemo(() => ({ origin: new THREE.Vector3(), front: new THREE.Vector3(), up: new THREE.Vector3() }), []);
  const [smoothMotion, setSmoothMotion] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const changed = () => { setSmoothMotion(!preference.matches); invalidate(); };
    preference.addEventListener('change', changed);
    return () => preference.removeEventListener('change', changed);
  }, [invalidate]);
  useEffect(() => {
    if (!interactiveShowcase || !live) return;
    const follow = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || manipulating.current || document.hidden) return;
      mouse.current = {x: event.clientX, y: event.clientY};
      invalidate();
    };
    // Orbit controls and overlaid buttons may consume the same pointer event.
    window.addEventListener('pointermove', follow, { passive: true, capture: true });
    return () => window.removeEventListener('pointermove', follow, true);
  }, [interactiveShowcase, live, invalidate]);
  const pivot = useRef<THREE.Group>(null);
  const fit = useMemo(() => {
    let positions: ArrayLike<number> = view.mesh.positions;
    if (interactiveShowcase && framingClip) {
      try {
        positions = animationDeformer(view.mesh, framingClip).sample(0, false).positions;
      } catch {
        // Keep this model viewable while AnimatedBiped reports an invalid clip.
      }
    }
    const box = new THREE.Box3(), vertex = new THREE.Vector3();
    for (let i = 0; i < positions.length; i += 3)
      box.expandByPoint(vertex.set(positions[i], positions[i + 1], positions[i + 2]));
    if (headPortrait && !box.isEmpty()) {
      // Track the skinned head, even when a pose moves it away from the body axis.
      const rig = view.mesh.rig;
      const heads = rig?.nodes.map(node => /(?:^|[ _-])head(?:$|[ _-])/i.test(node.name));
      const offsets: number[] = [];
      if (rig && heads?.some(Boolean)) {
        for (let i = 0, w = 0; i < positions.length; i += 3, w += 2) {
          const influence = (heads[rig.indices[w]] ? rig.weights[w] : 0)
            + (heads[rig.indices[w + 1]] ? rig.weights[w + 1] : 0);
          if (influence >= .5) offsets.push(i);
        }
      }
      // Without a head joint, frame the whole model instead of guessing from the tallest spike.
      const bounds = new THREE.Box3();
      const follow = (pose: ArrayLike<number>, target: THREE.Vector3) => {
        bounds.makeEmpty();
        for (const i of offsets) bounds.expandByPoint(vertex.set(pose[i], pose[i + 1], pose[i + 2]));
        bounds.getCenter(target);
      };
      const center = new THREE.Vector3();
      follow(positions, center);
      const size = bounds.getSize(new THREE.Vector3());
      const radius = Math.max(size.z, size.y, size.x * .85) * .57;
      if (radius > .001) return { center, radius, follow, offsets };
    }
    const center = box.getCenter(new THREE.Vector3());
    let radius = 0.01;
    for (let i = 0; i < positions.length; i += 3)
      radius = Math.max(radius, vertex.set(positions[i], positions[i + 1], positions[i + 2]).distanceTo(center));
    return { center, radius };
  }, [interactiveShowcase, framingClip, view.mesh, headPortrait]);
  // The Monitor idle clip turns the shell inside the pointer-controlled group.
  // Estimate its planar rotation from corresponding bind/pose vertices. Keep
  // hover, pitch and roll while leaving horizontal aim to the pointer alone.
  const stabilize = useMemo(() => {
    if (!monitor && !fit.offsets) return;
    const bind = view.mesh.positions;
    const countVertices=fit.offsets?.length??Math.floor(bind.length/3);
    const step=Math.max(1,Math.ceil(countVertices/128));
    const samples:number[]=[];
    for(let i=0;i<countVertices;i+=step)samples.push(fit.offsets?.[i]??i*3);
    let cx=0, cy=0, cz=0, count=0;
    for (const i of samples) {
      cx+=bind[i]; cy+=bind[i+1]; cz+=bind[i+2]; count++;
    }
    if (!count) return;
    cx/=count; cy/=count; cz/=count;
    return (pose:Float32Array) => {
      const node=pivot.current;
      if (!node || pose.length!==bind.length) return;
      let dot=0, cross=0, x=0, y=0, z=0;
      for (const i of samples) {
        const a=bind[i]-cx, b=bind[i+1]-cy;
        x+=pose[i]; y+=pose[i+1]; z+=pose[i+2];
        dot+=a*pose[i]+b*pose[i+1];
        cross+=a*pose[i+1]-b*pose[i];
      }
      const angle=-Math.atan2(cross,dot);
      node.rotation.z=angle;
      // Keep a little hover, but keep long idle translations inside the icon.
      const lift=z/count-cz;
      node.position.z=-fit.center.z-lift+THREE.MathUtils.clamp(lift,-fit.radius*.025,fit.radius*.025);
      node.position.x=cx-fit.center.x-(x*Math.cos(angle)-y*Math.sin(angle))/count;
      node.position.y=cy-fit.center.y-(x*Math.sin(angle)+y*Math.cos(angle))/count;
    };
  }, [monitor,view.mesh,fit]);

  useEffect(() => {
    camera.up.set(0, 0, 1);
    const aspect=camera instanceof THREE.PerspectiveCamera?camera.aspect:1;
    const stored=thumbnailFrame?null:readMapSession<unknown>(identity.projectId,sessionKey,null);
    const restore=!showcase&&framing.revision===0&&validModelPreviewCamera(stored,identity.sourceHash,fit.radius)?stored:null;
    camera.position.fromArray(restore?.position??(portrait?[fit.radius*3.15,0,0]:modelFitPosition(corner?fit.radius*(fit.follow ? 1.04 : monitor ? .94 : .99):fit.radius,aspect,42,corner?'front':framing.preset)));
    const target=new THREE.Vector3().fromArray(restore?.target??[0,0,0]);
    controls.current?.target.copy(target);camera.lookAt(target);controls.current?.update();
    showcaseRestYaw.current = Math.atan2(camera.position.y - target.y, camera.position.x - target.x);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.near = Math.max(0.001, fit.radius / 100);
      camera.far = fit.radius * 60;
      camera.updateProjectionMatrix();
      if (thumbnailFrame) thumbnailFrame.current = frameThumbnail(camera, view.mesh.positions, fit.center);
    }
    invalidate();
    if(!portrait&&!thumbnailFrame)remember();
  }, [camera, fit, thumbnailFrame, view.mesh, invalidate, showcase,portrait,identity.projectId,identity.sourceHash,sessionKey,framing,corner,monitor]);
  useFrame((_, dt) => {
    const model = group.current;
    if (!model || !active || manipulating.current || !interactiveShowcase) return;
    if (mouse.current) {
      const bounds=gl.domElement.getBoundingClientRect();
      const dx=mouse.current.x-bounds.left-bounds.width/2;
      const dy=bounds.top+bounds.height/2-mouse.current.y;
      // Aim from the eye. A shared radius preserves direction far from the corner.
      const radius=Math.max(1,bounds.width/2,Math.hypot(dx,dy));
      pointer.current.x=corner?(Math.abs(dx)<bounds.width*.08?0:dx/radius):THREE.MathUtils.clamp(dx/Math.max(1,bounds.width/2),-1,1);
      pointer.current.y=corner?dy/radius:THREE.MathUtils.clamp(dy/Math.max(1,bounds.height/2),-1,1);
      mouse.current = null;
    }
    const yaw = showcaseRestYaw.current + (live ? pointer.current.x * 0.46 : 0);
    const pitch = live ? -pointer.current.y * (corner ? 0.36 : 0.13) : 0;
    // Halo models face +X with Z up. Pitch about their side axis so following the pointer cannot roll the body.
    const yawChange = Math.atan2(Math.sin(yaw - model.rotation.z), Math.cos(yaw - model.rotation.z));
    const changed = Math.abs(yawChange) + Math.abs(model.rotation.y - pitch);
    const settling = smoothMotion && live && changed > 0.001;
    const delta = Math.min(dt, 1 / 30);
    const nextYaw = settling ? model.rotation.z + THREE.MathUtils.damp(0, yawChange, 10, delta) : yaw;
    const nextPitch = settling ? THREE.MathUtils.damp(model.rotation.y, pitch, 10, delta) : pitch;
    model.rotation.set(0, nextPitch, nextYaw, 'ZYX');
    if (settling) invalidate();
    const now = performance.now();
    if (!gl.domElement.dataset.gsShowcasePose || !settling || now - lastPoseReport.current >= 100) {
      if (!gl.domElement.dataset.gsShowcasePose || changed > 0) {
        model.updateWorldMatrix(true, false);
        const origin = poseVectors.origin.set(0, 0, 0).project(camera);
        const front = poseVectors.front.set(fit.radius, 0, 0).applyMatrix4(model.matrixWorld).project(camera);
        const up = poseVectors.up.set(0, 0, fit.radius).applyMatrix4(model.matrixWorld).project(camera);
        const aspect = camera instanceof THREE.PerspectiveCamera ? camera.aspect : 1;
        gl.domElement.dataset.gsShowcasePose = JSON.stringify({
          yaw: model.rotation.z, pitch: model.rotation.y, screenHeading: front.x - origin.x, screenElevation: front.y - origin.y,
          screenRoll: Math.atan2((up.x - origin.x) * aspect, up.y - origin.y),
        });
      }
      lastPoseReport.current = now;
    }
  });
  const markerBinding = useMemo(() => {
    const rig = view.mesh.rig;
    return rig && vrPoint && !animation && surface === 'render'
      ? modelBindTransform(rig, vrPoint.node, vrPoint.nodeName) : null;
  }, [view.mesh.rig, vrPoint, animation, surface]);
  const markerPosition = useMemo(() => markerBinding && vrPoint
    ? new THREE.Vector3(...vrPoint.translation).applyQuaternion(markerBinding.rotation).add(markerBinding.position)
    : null, [markerBinding, vrPoint]);
  const markerGroup = useRef<THREE.Group>(null);
  const markerVertices = useMemo(() => {
    const r = fit.radius * 0.045;
    return new Float32Array([-r,0,0,r,0,0,0,-r,0,0,r,0,0,0,-r,0,0,r]);
  }, [fit.radius]);
  useEffect(() => {
    if (!markerPosition || !vrPoint) return;
    const marker = vrPoint.name === 'vr_reload' ? 'reloadPoint' : 'supportGrip';
    gl.domElement.dataset[marker] = vrPoint.nodeName;
    invalidate();
    return () => { delete gl.domElement.dataset[marker]; };
  }, [markerPosition, vrPoint, gl, invalidate]);
  return (
    <><group ref={group}>
      <group ref={pivot} position={fit.center.clone().multiplyScalar(-1)}>
        {surface === 'collision' ? (
          collision && <HaloMesh data={collision} wireframe color="#84dddb" />
        ) : animation ? (
          <AnimatedBiped model={view} animation={animation} onError={onAnimationError}
            onPose={stabilize} />
        ) : (
          <HaloMesh
            data={view.mesh}
            shaderTextures={view.shaderTextures}
            shaderMetadata={view.shaderMetadata}
            extraTextures={view.extraTextures}
          />
        )}
        {markerPosition && <group ref={markerGroup} position={markerPosition} quaternion={markerBinding?.rotation}>
          <lineSegments renderOrder={2}>
            <bufferGeometry><bufferAttribute attach="attributes-position" args={[markerVertices, 3]}/></bufferGeometry>
            <lineBasicMaterial color="#00edff" depthTest={false} depthWrite={false} toneMapped={false}/>
          </lineSegments>
        </group>}
      </group>
    </group>
    {markerPosition && markerBinding && vrPoint?.move && live &&
      <TransformControls object={markerGroup as RefObject<THREE.Group>} mode="translate" space="local" size={0.65}
        onMouseUp={() => {
          const marker = markerGroup.current;
          if (!marker) return;
          const local = marker.position.clone().sub(markerBinding.position)
            .applyQuaternion(markerBinding.rotation.clone().invert());
          marker.position.copy(markerPosition);
          vrPoint.move?.(local.toArray());
          invalidate();
        }}/>}
    {!corner&&!thumbnailFrame&&(!showcase||interactiveShowcase)&&<OrbitControls ref={controls} makeDefault enabled={live}
      enablePan enableDamping enableZoom minDistance={fit.radius*(interactiveShowcase?1.4:.15)}
      maxDistance={fit.radius*(interactiveShowcase?7:25)}
      onStart={()=>{if(interactiveShowcase)manipulating.current=true;}}
      onEnd={()=>{manipulating.current=false;remember();}}/>}</>
  );
}
/** Uses the exact same native geometry, texture decoder and shader as the map viewport. */
export default function NativeModelPreview({
  asset,
  live = true,
  environment,
  onSnapshot,
  thumbnail = false,
  cornerControls,
  headPortrait = false,
  monitor = false,
  showcase = false,
  portrait = false,
  animate = showcase,
  requireAnimation = false,
  surface = 'render',
  onMaterials,
  bitmapPreview, reflectionEdits, firstPersonWeaponId, vrPoint,
}: {
  asset: Pick<ForgeAsset, 'tagId' | 'sourceProjectId' | 'sourceSha256' | 'modelVariant'>;
  live?: boolean;
  firstPersonWeaponId?: number;
  vrPoint?: VrPointPreview;
  cornerControls?:HTMLElement;
  headPortrait?:boolean;
  monitor?:boolean;
  showcase?: boolean;
  portrait?: boolean;
  animate?: boolean;
  requireAnimation?: boolean;
  surface?: 'render' | 'collision';
  onMaterials?: (shaderIds:number[]) => void;
  reflectionEdits?: Project['tagEdits'];
  bitmapPreview?: {project:Pick<Project,'id'|'source'>;swaps:ReadonlyArray<{shader:number;bitmap:number;role:string}>};
  environment?: EditorEnvironment | null;
  onSnapshot?: (url: string, completeMaterials?: boolean) => void;
  thumbnail?: boolean;
}) {
  const placement = useMemo(
    () => ({ tagId: asset.tagId, sourceProjectId: asset.sourceProjectId, sourceSha256: asset.sourceSha256,modelVariant:asset.modelVariant }),
    [asset.sourceProjectId, asset.sourceSha256, asset.tagId,asset.modelVariant],
  );
  const activity=useWorkspaceActivity();
  const thumbnailFrame = useRef<ReturnType<typeof frameThumbnail>>(null);
  const [framing,setFraming]=useState<{preset:ModelViewPreset;revision:number}>({preset:'fit',revision:0});
  const identity=useMemo(()=>({projectId:asset.sourceProjectId??'',sourceHash:asset.sourceSha256??'',tagId:asset.tagId??0}),[asset.sourceProjectId,asset.sourceSha256,asset.tagId]);
  const [retry,setRetry]=useState(0);
  const { models, failures } = useOwnedForgeModels([placement],{[placement.sourceProjectId??'']:`preview:${retry}`},[],thumbnail);
  const animations = useNativeModelAnimations(placement, animate, firstPersonWeaponId);
  const [pose, setPose] = useState({ frame: 0, revision: 0 });
  const [selectedClip, setClipIndex] = useState<number>();
  const clipIndex=useMemo(()=>{
    if(selectedClip!==undefined)return selectedClip;
    const clips=animations.value?.clips;
    if(!cornerControls||!clips)return 0;
    for(const pattern of [/^stand unarmed idle/i,/^stand .*idle/i,/idle/i]){
      const index=clips.findIndex(c=>pattern.test(c.name)&&!/passenger|exit|death|enter/i.test(c.name));
      if(index>=0)return index;
    }
    return 0;
  },[animations.value,selectedClip,cornerControls]);
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [animationError, setAnimationError] = useState('');
  useEffect(() => {
    setClipIndex(undefined);
    setPose({ frame: 0, revision: 0 });
    setAnimationError('');
    setFraming({preset:'fit',revision:0});
  }, [asset.sourceProjectId, asset.sourceSha256, asset.tagId, firstPersonWeaponId]);
  const framingClip = showcase && !portrait ? animations.value?.clips[clipIndex] : undefined;
  const clip = animations.value?.clips[clipIndex];
  const animation = useMemo<AnimationPreview | undefined>(
    () =>
      animate && clip && !animationError
        ? {
            clip,
            targetTagId: asset.tagId ?? 0,
            playing: playing && live && activity.active,
            loop: true,
            speed: 1,
            seek: pose.revision,
            time: pose.frame / clip.fps,
            rootMotion: firstPersonWeaponId != null,
          }
        : undefined,
    [animate,clip, playing, live, activity.active,asset.tagId, animationError, pose, firstPersonWeaponId],
  );
  const key = forgeModelKey(placement),
    original = models[key];
  const [bitmapSwap,setBitmapSwap]=useState<{request:typeof bitmapPreview;textures:Record<number,THREE.Texture>;extras:Record<string,THREE.Texture>;resolved:Record<number,number>;failed:boolean}|null>(null);
  useEffect(()=>{
    if(!bitmapPreview || !activity.active || !original) return;
    const request = bitmapPreview, model = original;
    let active=true, failed=false, bytes=0;
    const textures: Record<number, THREE.Texture> = {};
    const extras: Record<string, THREE.Texture> = {};
    const used = new Set(model.mesh.materialRanges?.map(range => range.shaderTagId));
    const resolved: Record<number,number> = {};
    async function load() {
      for (const {shader,bitmap,role} of request.swaps) {
        if (!active) return;
        if (!used.has(shader)) continue;
        try {
          const result=await readReplacementTexture(request.project,bitmap,()=>active);
          if (!active||!result) return;
          const {image,levels,warning}=result;
          if(warning)failed=true;
          const size=levels.reduce((total,level)=>total+level.pixels.byteLength,0);
          if (bytes + size > texturePreviewBudget()) throw Error('Texture preview budget exceeded');
          bytes += size;
          const texture = new THREE.DataTexture(image.pixels,image.width,image.height,THREE.RGBAFormat);
          configureSourceTexture(texture, role==='base'?'shader':'detail', levels);
          if (role === 'base') {
            const metadata = model.shaderMetadata[shader];
            if (metadata) texture.repeat.set(...metadata.uvScale);
            textures[shader]?.dispose();
            textures[shader] = texture;
            resolved[shader] = bitmap;
          } else {
            const key = extraTextureKey(shader, role);
            extras[key]?.dispose();
            extras[key] = texture;
          }
        } catch {
          failed = true;
        }
      }
      if (active) setBitmapSwap({request,textures,extras,resolved,failed});
    }
    void load();
    return()=>{active=false;[...Object.values(textures), ...Object.values(extras)].forEach(texture => texture.dispose());};
  },[bitmapPreview,activity.active,original]);
  const swap=activity.active&&bitmapSwap?.request===bitmapPreview?bitmapSwap:null;
  const view=useMemo(()=>{
    if (!original) return original;
    let shaderMetadata = withEditedReflections(original.shaderMetadata, reflectionEdits);
    const visor=original.visorShaderId;
    if(cornerControls&&visor!==undefined&&shaderMetadata[visor]){
      shaderMetadata={...shaderMetadata,[visor]:{...shaderMetadata[visor],portraitVisor:true}};
    }
    if (!swap && shaderMetadata === original.shaderMetadata) return original;
    return {...original, shaderMetadata,
      shaderTextures: swap ? {...original.shaderTextures,...swap.textures} : original.shaderTextures,
      extraTextures: swap ? {...original.extraTextures,...swap.extras} : original.extraTextures};
  },[original,swap,reflectionEdits,cornerControls]);
  const materialIds=useMemo(()=>view?[...new Set(view.mesh.materialRanges?.map(range=>range.shaderTagId)??[])]:[],[view?.mesh]);
  const unassignedTriangles=useMemo(()=>view?unassignedNativeTriangles(view.mesh):null,[view?.mesh]);
  const missingShaderCount=view?materialIds.filter(id=>!view.shaderMetadata[id]||!view.shaderTextures[id]&&!glassWithoutDiffuse(view.shaderMetadata[id])||view.shaderMetadata[id]?.kind==='meter'&&!nativeMeterInputs(view.shaderMetadata[id],view.mesh.stationaryFunctionValues)).length:0;
  const incompleteAttribution=!!view&&(unassignedTriangles===null||unassignedTriangles>0);
  useEffect(()=>{if(view)onMaterials?.(materialIds);},[view?.mesh,materialIds,onMaterials]);
  const [collision, setCollision] = useState<{key:string;mesh:MeshData|null;error?:string}|null>(null);
  const [collisionRetry, setCollisionRetry] = useState(0);
  useEffect(() => {
    if (surface !== 'collision') return;
    let active = true;
    setCollision(null);
    void loadOwnedCollision({projectId:identity.projectId,sourceSha256:identity.sourceHash,tagId:identity.tagId})
      .then(mesh => { if (active) setCollision({key,mesh}); }, error => {
        if (active) setCollision({key,mesh:null,error:String(error)});
      });
    return () => { active = false; };
  }, [surface,identity.projectId,identity.sourceHash,identity.tagId,key,collisionRetry]);
  const collisionValue = collision?.key === key ? collision : null;
  const [sourceLighting,setSourceLighting]=useState<{key:string;value:ModelSourceAppearance|null}|null>(null);
  useEffect(()=>{let alive=true;setSourceLighting(null);if(thumbnail||showcase&&environment||!native||!identity.projectId||!identity.sourceHash){setSourceLighting({key,value:null});return;}
    void modelSourceAppearance(identity.projectId,identity.sourceHash).then(value=>{if(alive)setSourceLighting({key,value});},()=>{if(alive)setSourceLighting({key,value:null});});return()=>{alive=false;};
  },[identity.projectId,identity.sourceHash,key,showcase,environment,thumbnail]);
  const [visible, setVisible] = useState(false),
    host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver((rows) => setVisible(rows.some((row) => row.isIntersecting)));
    if (host.current) observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  const value = useMemo<EditorEnvironment>(
    () =>
      environment ?? (sourceLighting?.key===key?sourceLighting.value?.environment:null) ?? sourceSurfaceEnvironment(),
    [environment,sourceLighting,key],
  );
  const [firstFrame,setFirstFrame]=useState('');
  // Decoded data may stay warm while its actual GPU context is retired. A new
  // context must paint before reporting readiness, just like the initial one.
  useEffect(()=>{if(!activity.graphicsResident)setFirstFrame('');},[activity.graphicsResident]);
  const lightingReady=!!environment||sourceLighting?.key===key;
  const animationReady=surface==='collision'||!animate||!!animations.value||!!animations.error;
  const waitingForPose = requireAnimation && surface === "render" && !animation;
  const poseFailure = waitingForPose ? animations.error || animationError : "";
  const frameKey = `${key}:${surface}`;
  useEffect(()=>{
    if(thumbnail&&!view&&failures[key])onSnapshot?.('');
  },[thumbnail,view,failures,key,onSnapshot]);
  const continuousFrames = !!onSnapshot || (!cornerControls && surface === 'render' && !!animation?.playing);
  const usable=!!view?.ready&&(!failures[key]||!!cornerControls&&view.mesh.indices.length>0)&&lightingReady&&animationReady&&!waitingForPose&&(surface!=='collision'||!!collisionValue?.mesh);
  const pendingPhase=failures[key]||poseFailure?null:!view?'Reading native geometry':surface==='collision'&&!collisionValue?'Reading native collision':surface==='collision'&&!collisionValue?.mesh?null:!view.ready?'Loading source textures & reflections':!lightingReady?'Reading source lighting':!animationReady?'Reading native animation':firstFrame!==frameKey?'Preparing first viewport frame':null;
  const animationControls=animate && surface==='render' && (
        <div className="native-model-animation-controls" onClick={cornerControls?e=>e.stopPropagation():undefined} onKeyDown={cornerControls?e=>e.stopPropagation():undefined}>
          {!!animations.value?.clips.length && !animationError ? (
            <>
              <button
                onClick={() => setPlaying((value) => !value)}
                aria-label={showcase?(playing?'Pause showcase animation':'Play showcase animation'):(playing?'Pause model animation':'Play model animation')}
              >
                {playing ? 'Ⅱ' : '▶'}
              </button>
              <select
                aria-label={showcase?'Showcase animation':'Model animation'}
                value={clipIndex}
                onChange={(event) => {
                  setClipIndex(Number(event.target.value));
                  setPose(current => ({ frame: 0, revision: current.revision + 1 }));
                }}
              >
                {animations.value.clips.map((clip, index) => (
                  <option key={clip.name} value={index}>
                    {clip.name}
                  </option>
                ))}
              </select>
              {firstPersonWeaponId != null && clip && clip.frameCount > 1 && (
                <input type="range" aria-label="Seek first-person animation frame" min={1} max={clip.frameCount}
                  title="Pause and inspect a frame of the first-person clip"
                  value={pose.frame + 1} onChange={event => {
                    const frame = Number(event.target.value) - 1;
                    setPlaying(false);
                    setPose(current => ({ frame, revision: current.revision + 1 }));
                  }}/>
              )}
            </>
          ) : (
            (animationError || animations.error) && (
              <span title={animationError || animations.error}>Native animation unavailable</span>
            )
          )}
        </div>
      );
  return (
    <div
      className={`native-model-preview${showcase ? ' native-model-showcase' : ''}`}
      data-transparent-background={showcase||thumbnail}
      data-model-portrait={portrait?'front':undefined}
      data-showcase-interactive={showcase&&!portrait&&live?'true':undefined}
      title={showcase&&!portrait&&live?'Drag to rotate · Scroll to zoom · Right-drag to move':undefined}
      ref={host}
      data-model-tag={asset.tagId ?? undefined}
      data-model-source={asset.sourceProjectId ?? undefined}
      data-model-source-hash={asset.sourceSha256 ?? undefined}
      data-model-variant={asset.modelVariant}
      data-model-triangles={view ? view.mesh.indices.length / 3 : 0}
      data-model-shader-ids={materialIds.join(',')}
      data-model-ready={!!view?.ready}
      data-head-portrait={headPortrait}
      data-model-first-frame={firstFrame===frameKey}
      data-model-surface={surface}
      data-collision-triangles={surface==='collision'&&collisionValue?.mesh?collisionValue.mesh.indices.length/3:undefined}
      data-collision-status={surface==='collision'?collisionValue?.error?'rejected':collisionValue?.mesh?'ready':collisionValue?'absent':'loading':undefined}
      data-model-loading-phase={pendingPhase??undefined}
      data-native-animation-count={animations.value?.clips.length ?? 0}
      data-native-self-illumination={view?Object.values(view.shaderMetadata).filter(m=>m.selfIllumination?.source===0&&[...m.selfIllumination.lower,...m.selfIllumination.upper].some(v=>v>0)).length:0}
      data-model-lighting={environment?'custom':sourceLighting?.key===key&&sourceLighting.value?.environment?'source':'inspection'}
      data-model-lighting-ready={!!environment||sourceLighting?.key===key}
      data-model-preview-bitmap={swap ? Object.values(swap.resolved)[0] : undefined}
      data-model-bitmap-swaps={swap ? JSON.stringify(swap.resolved) : undefined}
      data-model-textures={view ? Object.keys(view.shaderTextures).length : 0}
      data-model-original-mips={view?JSON.stringify(Object.entries(view.shaderTextures).map(([shader,texture])=>({shader:Number(shader),levels:texture.userData.originalMipLevels??0,generated:texture.generateMipmaps}))):undefined}
      data-model-original-cube-mips={view?JSON.stringify(Object.entries(view.extraTextures).filter(([,texture])=>texture instanceof THREE.CubeTexture).map(([key,texture])=>({key,bitmapTagId:texture.userData.sourceTagId,levels:texture.userData.originalMipLevels??0,generated:texture.generateMipmaps,rgbaBytes:texture.userData.rgbaBytes}))):undefined}
      data-model-meter-inputs={view?JSON.stringify(materialIds.filter(id=>view.shaderMetadata[id]?.kind==='meter').map(id=>({shader:id,inputs:nativeMeterInputs(view.shaderMetadata[id],view.mesh.stationaryFunctionValues),scope:'stationary-source-preview'}))):undefined}
      data-model-missing-shaders={missingShaderCount}
      data-model-texture-warnings={view?.textureWarnings?.length??0}
      data-model-unassigned-triangles={view?(unassignedTriangles??'unknown'):undefined}
      data-model-material-gaps={missingShaderCount+(incompleteAttribution?1:0)}
      data-model-reflections={
        view
          ? Object.values(view.extraTextures).filter((texture) => texture instanceof THREE.CubeTexture).length
          : 0
      }
    >
      {swap?.failed && <p className="subtle" role="status">A replacement bitmap could not be drawn.</p>}
      {poseFailure && <span className="model-preview-loading" role="status">Standing animation unavailable.</span>}
      {view && !waitingForPose && (visible||live||onSnapshot) && activity.graphicsResident ? (
        <Canvas
          camera={{ fov: 42, up: [0, 0, 1] }}
          dpr={portrait || thumbnail ? 1 : [1, 1.5]}
          gl={{
            antialias: !thumbnail,
            alpha: true,
            premultipliedAlpha: false,
            preserveDrawingBuffer: !!onSnapshot,
          }}
          frameloop={activity.active && (visible || onSnapshot) && continuousFrames ? 'always' : 'demand'}
          onCreated={({ gl }) => {
            gl.outputColorSpace = THREE.SRGBColorSpace;
            gl.toneMapping = THREE.NoToneMapping;
          }}
        >
          <ViewportActivity continuous={continuousFrames && visible}/>
          {cornerControls && visible && animation?.playing && <CornerClock/>}
          <Suspense fallback={null}>
            <SceneEnvironment value={value} maximumFogDensity={sourceLighting?.key===key?sourceLighting.value?.fogMaximumDensity??1:1} overrideLighting transparentBackground={showcase||thumbnail} />
            {showcase && <SceneEffects settings={showcaseFeatures} transparentBackground />}
            <Model
              thumbnailFrame={thumbnail?thumbnailFrame:undefined}
              view={view}
              live={live&&visible&&activity.active}
              showcase={showcase}
              corner={!!cornerControls}
              monitor={!!cornerControls && monitor}
              headPortrait={headPortrait}
              portrait={portrait}
              animation={animation}
              framingClip={framingClip}
              onAnimationError={setAnimationError}
              identity={identity}
              framing={framing}
              surface={surface}
              collision={collisionValue?.mesh??null}
              vrPoint={vrPoint}
            />
            <FirstUsableFrame key={frameKey} ready={usable} onReady={()=>setFirstFrame(frameKey)}/>
            {onSnapshot && <Snapshot frame={thumbnail?thumbnailFrame:undefined} ready={!!view.ready&&lightingReady} onSnapshot={url=>onSnapshot(url,!view.textureWarnings?.length)} thumbnail={thumbnail?view:undefined} />}
          </Suspense>
        </Canvas>
      ) : (
        failures[key]?<span className="model-preview-loading">Model unavailable</span>:null
      )}
      <ShieldLoading phase={pendingPhase} active={activity.active&&visible}/>
      {failures[key] && <small role="status">{failures[key]} <button type="button" onClick={()=>{setFirstFrame('');setRetry(n=>n+1);}}>Retry preview</button></small>}
      {!!view?.textureWarnings?.length&&<small className="model-material-coverage" role="status" aria-label="Original texture detail warning">{view.textureWarnings.join(' ')}</small>}
      {surface==='collision'&&collisionValue&&<small className="model-collision-status" role="status">
        {collisionValue.error?<>Native collision rejected: {collisionValue.error} <button onClick={()=>setCollisionRetry(n=>n+1)}>Retry collision</button></>:collisionValue.mesh?`${collisionValue.mesh.indices.length/3} native collision triangles · default pose`:'No native collision geometry is attached to this object.'}
      </small>}
      {!showcase&&surface==='render'&&materialIds.some(id=>view?.shaderMetadata[id]?.kind==='meter')&&<small className="model-lighting-status">Dashboard: stationary source preview · live speed is not connected</small>}
      {surface==='render'&&incompleteAttribution&&<small className="model-material-coverage" role="status" aria-label="Model material coverage">
        {unassignedTriangles===null?'Source material coverage unavailable.':
          `Source materials incomplete · ${unassignedTriangles} ${unassignedTriangles===1?'triangle uses':'triangles use'} inspection shading.`}
      </small>}
      {!showcase&&sourceLighting?.key===key&&!sourceLighting.value?.environment&&!environment&&<small className="model-lighting-status">Source lighting unavailable · inspection lighting</small>}
      {!showcase&&live&&<div className="native-model-view-controls" aria-label="Model preview controls">
        <button type="button" title="Fit the complete model to this preview" onClick={()=>setFraming(value=>({preset:'fit',revision:value.revision+1}))}>Fit / Reset</button>
        <select aria-label="Model view" value={framing.preset} onChange={event=>setFraming(value=>({preset:event.target.value as ModelViewPreset,revision:value.revision+1}))}>
          <option value="fit">Perspective</option><option value="front">Front</option><option value="side">Side</option><option value="top">Top</option>
        </select>
        <span>Drag orbit · wheel zoom · right-drag pan</span>
      </div>}
      {cornerControls?createPortal(<>{animationControls}{failures[key]&&<small role="status" title={failures[key]}>{usable?'Some materials unavailable':'Preview unavailable'} <button onClick={()=>{setFirstFrame('');setRetry(n=>n+1);}}>Retry</button></small>}</>,cornerControls):animationControls}
    </div>
  );
}

function CornerClock(){
  const invalidate=useThree(state=>state.invalidate);
  useEffect(()=>{
    const timer=window.setInterval(()=>{if(!document.hidden)invalidate();},1000/24);
    return()=>clearInterval(timer);
  },[invalidate]);
  return null;
}
