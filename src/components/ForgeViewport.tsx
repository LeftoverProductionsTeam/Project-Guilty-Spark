import {terrainGridAt} from '../terrain';
import { createHaloMaterialPasses, updateHaloMaterial } from '../haloMaterial';
import type { WorkshopMaterialView } from '../useWorkshopTextures';
import Mesh, {LibraryModelPreview} from './HaloMesh';
import {createChromaMaterial,isChromaSubject} from '../chromaKey';
import TransformControls from './HaloTransformControls';
import BspSurfaces from './BspSurfaces';
import { useWorkshopTextures } from '../useWorkshopTextures';
import { forgeGeometryKey } from '../forge';
import type { OpenProject } from '../types';
import useEndToFloor from '../useEndToFloor';
import type {DropBody} from '../useEndToFloor';
import {useRendererQuality} from './RendererQuality';
import SceneEnvironment from './SceneEnvironment';
import SceneEffects from './SceneEffects';
import ViewportLabel from './ViewportLabel';
import ViewportTelemetry from './ViewportTelemetry';
import ViewportActivity from './ViewportActivity';
import { useWorkspaceActivity } from './WorkspaceActivity';
import SpatialAudioListener from './SpatialAudioListener';
import { Suspense, useEffect, useMemo, useRef,useState } from 'react';
import MachinimaActor from './MachinimaActor';
import ViewportSession, {StudioCameraLines,useStudioCameras} from './ViewportSession';
import type {RehearsalActorControl,RehearsalFrame} from './MachinimaActor';
import {downloadLocalText} from '../exportHelpers';
import type { MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  Edges,
  OrbitControls,
  PerspectiveCamera,
  PointerLockControls,
  } from '@react-three/drei';
import * as THREE from 'three';
import type { ForgeBrush, ForgeMesh, ForgeNode, ForgePlacement,QuickForgeDocument } from '../forge';
import { forgeNodes, nodeRotation, transformForgeNode } from '../forge';
import { hillAreas, raceCoursePoints, teleporterLinks } from '../haloGametypeScenario';
import type { SpawnZone } from '../firefight';
import type { Vec3 } from '../types';
import { worldVertex, type BspBrush } from '../bspWorkshop';
import { BspPartGizmo } from './BspSourceHandles';
import { sourceSurfaceEnvironment, sunlightPosition, toHex } from '../environment';
import { ViewportBoundary } from './World';
import {forgeModelKey,useOwnedForgeModels,useLibraryModelDrop} from '../useOwnedForgeModels';
import type {LibraryModelDrop,OwnedModelView} from '../useOwnedForgeModels';
import RightMouseFly from './RightMouseFly';
import { createSourceCollisionWorld, resolveSourceBody, stepSourceWalk, WALK_EYE_HEIGHT } from '../liveCollision';
import type { WalkState } from '../liveCollision';
import type { WrlDiagnostics } from '../haloWrl';

export interface ForgeSnapshot {
  mesh: ForgeMesh;
  document: QuickForgeDocument;
}
export type ForgeCamera = 'orbit' | 'fly' | 'walk' | 'machinima';
import { useViewportMarquee } from './useViewportMarquee';

import {GpuLightmapRenderer} from './GpuLightmapDraft';
export interface ForgeViewportProps {
  onLightingRenderer?:(renderer:THREE.WebGLRenderer|null)=>void;
  onFloorSnapAction?: (action: (() => void) | null) => void;
  floorSnapEnabled?: boolean;
  materialSource?: OpenProject | null;
  materialBindings?: import('../types').NativeAssetImport[];
  surfaceViews?: Record<string, WorkshopMaterialView>;
  surfaceTextures?: Record<string, THREE.Texture>;
  resourceScopes?: Record<string, string>;
  modelSources?: import('../useOwnedForgeModels').ModelSources;
  sessionId?: string;
  kitTarget?: string|null;
  actorAnimation?: import('../animation').AnimationPreview | null;
  renderFeatures?: import('../renderFeatures').RenderFeatures | null;
  ownedModels?: Record<string, OwnedModelView>;
  libraryDrop?: LibraryModelDrop | null;
  spawnModelSource?: ForgePlacement;
  actorId?: string;
  recording?: boolean;
  rehearsalTake?: MutableRefObject<RehearsalFrame[]>;
  rehearsalActor?: MutableRefObject<RehearsalActorControl | null>;
  selectionGuard?: MutableRefObject<number>;
  document: QuickForgeDocument;
  snapshot: ForgeSnapshot | null;
  selected: string[];
  onSelect: (id: string | null, additive: boolean) => void;
  onSelectMany?: (ids: string[], additive: boolean) => void;
  terrainSculpt?: {id:string; apply:(x:number,y:number,local:{x:number;y:number})=>void};
  onGeometrySelect?: (selection: {brushId:string;faceId?:string}, point: Vec3) => void;
  geometryPart?: {brush:BspBrush;vertices:number[]};
  onGeometryMove?: (brush:BspBrush) => void;
  geometrySelection?: {brushId:string;faceId?:string} | null;
  onTransform: (nodes: ForgeNode[],duplicate?:boolean) => void;
  mode: 'translate' | 'rotate' | 'scale';
  snap: number;
  grid: boolean;
  wireframe: boolean;
  cutaway: boolean;
  walkCollision: boolean;
  cameraMode: ForgeCamera;
  frame: number;
  framePoint?: Vec3;
  errors: Set<string>;
  floorPoint?: MutableRefObject<((hit:THREE.Intersection)=>Vec3|null)|null>;
  dropPoint: MutableRefObject<((x: number, y: number, floorOnly?: boolean) => Vec3 | null) | null>;
  ghost: Vec3 | null;
  /** Source-only, non-colliding visualization of Halo CE King hill flag convex hulls. */
  showHillAreas?: boolean;
  /** Non-colliding source preview of ordered Race routes and teleporter channels. */
  showGameRoutes?: boolean;
  zones: SpawnZone[];
  selectedZone: string | null;
  onZoneSelect: (id: string) => void;
  onZoneMove: (id: string, position: Vec3) => void;
  onError: (message: string) => void;
  wrlOverlay?: WrlDiagnostics | null;
  showWrlOverlay?: boolean;
  focusWrlOverlay?: boolean;
  viewportChildren?: React.ReactNode | ((textures: Record<string, THREE.Texture>) => React.ReactNode);
  cameraLocked?: boolean;
  cinema?: boolean;
  greenScreen?:boolean;
  externalCameraAuthority?: boolean;
}
type BrushPart = ForgeMesh['parts'][number];
function brushGeometry(snapshot: ForgeSnapshot, brush: ForgeBrush, part: BrushPart, cutaway: boolean): THREE.BufferGeometry | null {
  if (!part.indexCount) return null;
  const matrix = new THREE.Matrix4()
    .compose(
      new THREE.Vector3(...brush.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...brush.rotation, 'XYZ')),
      new THREE.Vector3(1, 1, 1),
    )
    .invert();
  const coordinates: number[] = [],
    uvs: number[] = [];
  for (let i = part.indexStart; i < part.indexStart + part.indexCount; i += 3) {
    const triangle = [0, 1, 2].map((n) => {
      const index = snapshot.mesh.indices[i + n];
      return new THREE.Vector3(
        ...(snapshot.mesh.positions.slice(index * 3, index * 3 + 3) as Vec3),
      ).applyMatrix4(matrix);
    });
    if (
      cutaway &&
      brush.kind === 'room' &&
      triangle.every((point) => Math.abs(point.z - brush.dimensions[2] / 2) < 0.001)
    )
      continue;
    triangle.forEach((point, n) => {
      coordinates.push(...point.toArray());
      const index = snapshot.mesh.indices[i + n];
      uvs.push(snapshot.mesh.uvs[index * 2] ?? 0, snapshot.mesh.uvs[index * 2 + 1] ?? 0);
    });
  }
  if (!coordinates.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(coordinates, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute(
    'uv1',
    new THREE.Float32BufferAttribute(new Float32Array((coordinates.length / 3) * 2), 2),
  );
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}
function BrushPartVisual({
  brush, original, snapshot, part, materialId, document, surfaceView, cutaway, selected, wireframe, error, greenScreen,
}: {
  brush: ForgeBrush;
  original: ForgeBrush;
  snapshot: ForgeSnapshot;
  part: BrushPart;
  materialId: string;
  document: QuickForgeDocument;
  surfaceView?: WorkshopMaterialView;
  cutaway: boolean;
  selected: boolean;
  wireframe: boolean;
  error: boolean;
  greenScreen: boolean;
}) {
  const {invalidate}=useThree();
  const matte=useMemo(()=>greenScreen?createChromaMaterial():null,[greenScreen]);
  useEffect(()=>()=>matte?.dispose(),[matte]);
  const geometry = useMemo(
    () => brushGeometry(snapshot, original, part, cutaway),
    [original, snapshot, part, cutaway],
  );
  useEffect(() => () => geometry?.dispose(), [geometry]);
  const nativeMaterial = useMemo(
    () =>
      surfaceView && !wireframe && !error
        ? createHaloMaterialPasses(surfaceView.base, null, surfaceView.metadata, surfaceView.extra)
        : null,
    [surfaceView, wireframe, error],
  );
  useEffect(() => () => nativeMaterial?.forEach(material=>material.dispose()), [nativeMaterial]);
  const materialGeometry=useMemo(()=>{
    if(!geometry||!nativeMaterial||nativeMaterial.length<2)return geometry;
    const grouped=geometry.clone();grouped.clearGroups();
    nativeMaterial.forEach((_,slot)=>grouped.addGroup(0,grouped.index?.count??grouped.getAttribute('position').count,slot));
    return grouped;
  },[geometry,nativeMaterial]);
  useEffect(()=>()=>{if(materialGeometry!==geometry)materialGeometry?.dispose();},[materialGeometry,geometry]);
  if (!geometry) return null;
  const material = document.materials.find((m) => m.id === materialId);
  const color = error
    ? '#e97e72'
    : selected && brush.kind !== 'terrain'
      ? '#a8e5cf'
      : new THREE.Color(...(material?.color ?? [0.3, 0.48, 0.52]));
  const ratio = brush.dimensions.map((dimension, i) => dimension / original.dimensions[i]) as Vec3;
  return (
    <mesh
      geometry={materialGeometry??geometry}
      material={matte??(nativeMaterial?.length===1?nativeMaterial[0]:nativeMaterial) ?? undefined}
      onBeforeRender={(_gl, scene, camera, _geo, material) => updateHaloMaterial(material, scene, camera, invalidate)}
      scale={ratio}
      userData={{ dropSurface: true, assetSurface: true, brushId: brush.id, materialId }}
    >
      {!matte&&!nativeMaterial && (
        <meshStandardMaterial
          color={color}
          roughness={0.86}
          metalness={0.08}
          side={THREE.DoubleSide}
          wireframe={wireframe}
        />
      )}
      {selected && <Edges raycast={()=>null} threshold={20} color="#b9ffe1" />}
    </mesh>
  );
}

function NodeVisual({
  node,
  snapshot,
  document,
  selected,
  wireframe,
  cutaway,
  error,
  ownedModel,
  surfaceViews,
  greenScreen=false,
}: {
  node: ForgeNode;
  snapshot: ForgeSnapshot | null;
  document: QuickForgeDocument;
  selected: boolean;
  wireframe: boolean;
  cutaway: boolean;
  error: boolean;
  ownedModel?: OwnedModelView;
  surfaceViews?: ForgeViewportProps['surfaceViews'];
  greenScreen?:boolean;
}) {
  if (node.type === 'brush') {
    const brush = node.value;
    const original = snapshot?.document.geometry.find(b => b.id === brush.id);
    if (!snapshot || !original) return null;
    // Each material owns its passes and UV range. All ranges stay in the
    // same local brush frame for the gizmo, desktop clicks and VR rays.
    return <>{snapshot.mesh.parts.filter(part => part.brushId === brush.id).map((part, index) => {
      const materialId = index === 0 ? brush.materialId : part.materialId;
      return <BrushPartVisual key={index + ':' + part.materialId} brush={brush} original={original}
        snapshot={snapshot} part={part} materialId={materialId} document={document}
        surfaceView={surfaceViews?.[materialId]} cutaway={cutaway} selected={selected}
        wireframe={wireframe} error={error} greenScreen={greenScreen}/>;
    })}</>;
  }
  if(greenScreen&&(node.type==='trigger'||node.type==='objective'||(node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring')))return null;
  if(node.type==='trigger')return <mesh>
    <boxGeometry args={node.value.dimensions}/>
    <meshBasicMaterial color={selected?'#b3ffe5':'#5dd0a7'} transparent opacity={selected?0.12:0.04} depthWrite={false}/>
    <Edges color={selected?'#b3ffe5':'#5dd0a7'}/>
    {selected&&<ViewportLabel position={[0,0,node.value.dimensions[2]/2+0.2]} text={node.value.name}/>}
  </mesh>;
  if(node.type==='placement'||node.type==='spawn')return ownedModel?<Mesh greenScreen={greenScreen&&!isChromaSubject(node.type==='placement'?node.value.tagClass:'bipd','')} data={ownedModel.mesh} shaderTextures={ownedModel.shaderTextures} shaderMetadata={ownedModel.shaderMetadata} extraTextures={ownedModel.extraTextures} wireframe={wireframe}/>:null;
  if((node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring'))return <group><mesh position={[0,0,.15]}><sphereGeometry args={[.13,10,6]}/><meshBasicMaterial color={selected?'#c2fff0':'#70cdb9'}/></mesh>{node.type!=='campaignFiring'&&<mesh position={[.4,0,.15]} rotation={[0,0,-Math.PI/2]}><coneGeometry args={[.08,.25,6]}/><meshBasicMaterial color="#70cdb9"/></mesh>}{selected&&<ViewportLabel position={[0,0,.65]} text={node.value.name+(node.type==='campaignFiring'?' · firing group '+node.value.group.toUpperCase():node.type==='campaignPatrol'?' · patrol point':' · authored AI start')}/>}</group>;
  const spawn = false, objective = node.type === 'objective';
  const color = error
    ? '#ff9d8d'
    : selected
      ? '#d3fff1'
      : spawn
        ? '#80e6ad'
        : objective
          ? ({ctfFlag:'#e5a4c6',hill:'#83f0d6',oddball:'#deb7ff',raceCheckpoint:'#ffd07f',raceVehicle:'#85c9f9',teleportFrom:'#f4a8ef',teleportTo:'#a9dfff'} as Record<string,string>)[node.value.kind] ?? '#dba6ff'
          : '#efcb81';
  return (
    <group>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.08]}>
        <torusGeometry args={[spawn ? 0.45 : 0.32, 0.035, 6, 24]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position={[0, 0, 0.3]}>
        <boxGeometry args={[0.025, 0.025, 0.5]} />
        <meshBasicMaterial color={color} />
      </mesh>
      {spawn && (
        <mesh position={[0.5, 0, 0.08]} rotation={[0, 0, -Math.PI / 2]}>
          <coneGeometry args={[0.12, 0.35, 8]} />
          <meshBasicMaterial color={color} />
        </mesh>
      )}
      {selected && (
        <ViewportLabel position={[0,0,1.1]} text={node.value.name || (spawn ? "Player start" : "Objective")}/>
      )}
    </group>
  );
}
/** Halo CE King uses 1 marker for a 2x2 area or 3-8 for the XY convex
 * hull. This translucent region is informative only and NEVER participates in
 * source mesh collision, selection, Tool export or runtime game rules. */
function HillRegions({objectives}:{objectives:QuickForgeDocument['objectives']}) {
  const renderAreas = useMemo(() => hillAreas(objectives).filter(area=>area.valid).map(area=>{
    const plane=new THREE.BufferGeometry(), border=new THREE.BufferGeometry();
    const vertices=area.polygon.map(p=>[p[0],p[1],p[2]+0.035] as Vec3);
    plane.setAttribute('position',new THREE.Float32BufferAttribute(vertices.flat(),3));
    const triangles:number[]=[];
    for(let i=1;i+1<vertices.length;i++)triangles.push(0,i,i+1);
    plane.setIndex(triangles);
    plane.computeVertexNormals();
    border.setAttribute('position',new THREE.Float32BufferAttribute(vertices.flat(),3));
    const center=vertices.reduce((sum,p)=>sum.add(new THREE.Vector3(...p)),new THREE.Vector3()).divideScalar(vertices.length);
    return {id:area.usageId,plane,border,center};
  }),[objectives]);
  useEffect(()=>()=>renderAreas.forEach(a=>{a.plane.dispose();a.border.dispose();}),[renderAreas]);
  return <group>
    {renderAreas.map(a=><group key={a.id}>
      <mesh geometry={a.plane} raycast={()=>null} renderOrder={4}>
        <meshBasicMaterial color="#62dbce" transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide}/>
      </mesh>
      <lineLoop geometry={a.border} raycast={()=>null} renderOrder={5}>
        <lineBasicMaterial color="#82fce4" depthWrite={false}/>
      </lineLoop>
      <ViewportLabel position={[a.center.x,a.center.y,a.center.z+0.45]} text={`King hill ${a.id} · source guide`}/>
    </group>)}
  </group>;
}
/** Source-only multiplayer editor guides. Never add these non-colliding guide
 * lines to JMS geometry, or treat them as verified runtime vehicle/teleport behavior. */
function NetgameRoutes({objectives}:{objectives:QuickForgeDocument['objectives']}) {
  const lines=useMemo(()=>{
    const result:{id:string;geometry:THREE.BufferGeometry;color:string;label:string;midpoint:Vec3}[]=[];
    const course=raceCoursePoints(objectives);
    if(course.length>=2&&course.length<=32){
      // Two checkpoints share a single outbound and return segment.
      for(let i=0;i<(course.length===2?1:course.length);i++){
        const a=course[i],b=course[(i+1)%course.length];
        const geom=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a[0],a[1],a[2]+0.2),new THREE.Vector3(b[0],b[1],b[2]+0.2)]);
        result.push({id:`race-${i}`,geometry:geom,color:'#ffd07f',label:course.length===2?'Race 0 ↔ 1':`Race ${i} → ${(i+1)%course.length}`,midpoint:[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2+0.3]});
      }
    }
    for(const [i,link] of teleporterLinks(objectives).entries()){
      const a=link.start,b=link.end;
      const geom=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a[0],a[1],a[2]+0.3),new THREE.Vector3(b[0],b[1],b[2]+0.3)]);
      result.push({id:`tele-${i}`,geometry:geom,color:'#d09fff',label:`Teleporter channel ${link.channel}`,midpoint:[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2+0.4]});
    }
    return result;
  },[objectives]);
  useEffect(()=>()=>lines.forEach(line=>line.geometry.dispose()),[lines]);
  return <group>
    {lines.map(line=><group key={line.id}>
      <lineSegments geometry={line.geometry} raycast={()=>null} renderOrder={6}>
        <lineBasicMaterial color={line.color} depthTest={false} transparent opacity={0.8} depthWrite={false}/>
      </lineSegments>
      <ViewportLabel position={line.midpoint} text={`${line.label} · source guide`}/>
    </group>)}
  </group>;
}
function CameraFrame({ document, frame, mode, diagnosticBounds, selected, point }: { document: QuickForgeDocument; frame: number; mode: ForgeCamera;selected:string[]; diagnosticBounds?: WrlDiagnostics['bounds'] | null; point?: Vec3 }) {
  const { camera, controls } = useThree();
  useEffect(() => {
    if (mode === 'walk') { const start = document.spawns[0]; camera.up.set(0, 0, 1); camera.position.set(...(start?.position ?? [0, 0, 0])); camera.position.z += 1.6; camera.lookAt(camera.position.clone().add(new THREE.Vector3(Math.cos(start?.facing ?? 0), Math.sin(start?.facing ?? 0), 0))); return; }
    const bounds = new THREE.Box3();
    const selection=diagnosticBounds?[]:forgeNodes(document).filter(node=>selected.includes(node.value.id)&&node.value.visible);
    for(const node of selection){const point=new THREE.Vector3(...node.value.position),half=node.type==='brush'||node.type==='trigger'?new THREE.Vector3(...node.value.dimensions).multiplyScalar(.5):new THREE.Vector3(.5,.5,.5);bounds.expandByPoint(point.clone().sub(half));bounds.expandByPoint(point.clone().add(half));}
    if (diagnosticBounds) {
      bounds.expandByPoint(new THREE.Vector3(...diagnosticBounds.min));
      bounds.expandByPoint(new THREE.Vector3(...diagnosticBounds.max));
    }
    for (const brush of (diagnosticBounds||selection.length||point&&frame>0 ? [] : document.geometry)) {
      const p = new THREE.Vector3(...brush.position),
        half = new THREE.Vector3(...brush.dimensions).multiplyScalar(0.5);
      bounds.expandByPoint(p.clone().add(half));
      bounds.expandByPoint(p.clone().sub(half));
    }
    if (point && frame > 0 && !diagnosticBounds && !selection.length) {
      bounds.setFromCenterAndSize(new THREE.Vector3(...point), new THREE.Vector3(2, 2, 2));
    } else if (!diagnosticBounds && !selection.length) {
      const point = new THREE.Vector3();
      for (const brush of document.workshop?.brushes ?? [])
        for (const vertex of brush.vertices)
          bounds.expandByPoint(point.fromArray(worldVertex(brush, vertex)));
    }
    if (bounds.isEmpty()) bounds.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(16, 20, 6));
    const center = bounds.getCenter(new THREE.Vector3()),
      size = Math.max(...bounds.getSize(new THREE.Vector3()).toArray(), 8);
    camera.up.set(0, 0, 1);
    camera.position.copy(center).add(new THREE.Vector3(size * 0.72, -size * 0.85, size * 0.72));
    camera.lookAt(center);
    const orbit = controls as unknown as { target?: THREE.Vector3; update?: () => void };
    orbit?.target?.copy(center);
    orbit?.update?.();
  }, [frame, camera, controls, mode, diagnosticBounds]);
  return null;
}
/** Overlay a local Halo Tool diagnostic WRL without making it selectable,
 * a drop surface, or a source mesh. Colors are supplied by Tool's VRML file.
 */
export function WrlErrorOverlay({ diagnostics }: {diagnostics: WrlDiagnostics}) {
  const geometry = useMemo(() => {
    const linePosition: number[] = [], lineColor: number[] = [];
    const facePosition: number[] = [], faceColor: number[] = [];
    const segment = (a: Vec3, b: Vec3, color: Vec3) => {
      linePosition.push(...a, ...b);
      lineColor.push(...color, ...color);
    };
    for (const s of diagnostics.segments) segment(s.start,s.end,s.color);
    for (const f of diagnostics.faces) {
      facePosition.push(...f.a,...f.b,...f.c);
      faceColor.push(...f.color,...f.color,...f.color);
      segment(f.a,f.b,f.color);segment(f.b,f.c,f.color);segment(f.c,f.a,f.color);
    }
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position',new THREE.Float32BufferAttribute(linePosition,3));
    lines.setAttribute('color',new THREE.Float32BufferAttribute(lineColor,3));
    const faces = new THREE.BufferGeometry();
    faces.setAttribute('position',new THREE.Float32BufferAttribute(facePosition,3));
    faces.setAttribute('color',new THREE.Float32BufferAttribute(faceColor,3));
    return {lines,faces};
  }, [diagnostics]);
  useEffect(() => () => {geometry.lines.dispose();geometry.faces.dispose();}, [geometry]);
  return <group>
    <lineSegments geometry={geometry.lines} renderOrder={100} raycast={() => null}>
      <lineBasicMaterial vertexColors depthTest={false} depthWrite={false} transparent opacity={0.95} />
    </lineSegments>
    <mesh geometry={geometry.faces} renderOrder={99} raycast={() => null}>
      <meshBasicMaterial vertexColors side={THREE.DoubleSide} depthTest={false} depthWrite={false} transparent opacity={0.25} />
    </mesh>
  </group>;
}

/** First-person, edit-time source-mesh walk sandbox. No live Halo hooks. */
function WalkCamera({ document: doc, snapshot, collisionEnabled, onError }: {
  document: QuickForgeDocument;
  snapshot: ForgeSnapshot | null;
  collisionEnabled: boolean;
  onError: (message: string) => void;
}) {
  const { camera } = useThree();
  const activity=useWorkspaceActivity();
  // Avoid retriggering collider re-projection/diagnostics when the parent
  // supplies a new notification callback after a render.
  const errorHandler = useRef(onError);
  errorHandler.current = onError;
  const keys = useRef(new Set<string>());
  useEffect(()=>{if(!activity.active)keys.current.clear();},[activity.active]);
  const start = doc.spawns[0]?.position ?? [0, 0, 0];
  const state = useRef<WalkState>({ feet: [...start] as Vec3, grounded: false, verticalSpeed: 0, contacts: 0 });
  const collider = useMemo(() => {
    if (!snapshot || !collisionEnabled) return { world: null, error: '' };
    try { return { world: createSourceCollisionWorld(snapshot.mesh), error: '' }; }
    catch (error) { return { world: null, error: String(error) }; }
  }, [snapshot, collisionEnabled]);
  useEffect(() => {
    if (collider.error) errorHandler.current(`Walk preview collision unavailable: ${collider.error}`);
    if (collider.world) {
      const repaired = resolveSourceBody(collider.world, state.current.feet);
      state.current = { ...state.current, ...repaired };
    }
  }, [collider]);
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if(!activity.active)return;
      if (document.pointerLockElement) {
        if (['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight'].includes(event.code)) event.preventDefault();
        keys.current.add(event.code);
      }
    };
    const up = (event: KeyboardEvent) => keys.current.delete(event.code);
    const clear = () => keys.current.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
    };
  }, []);
  useFrame((_, delta) => {
    if (!document.pointerLockElement || delta <= 0) return;
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.z = 0;
    if (forward.lengthSq() < 1e-7) forward.set(1, 0, 0);
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 0, 1)).normalize();
    const input = new THREE.Vector3();
    if (keys.current.has('KeyW')) input.add(forward);
    if (keys.current.has('KeyS')) input.sub(forward);
    if (keys.current.has('KeyD')) input.add(right);
    if (keys.current.has('KeyA')) input.sub(right);
    if (input.lengthSq() > 0) input.normalize();
    const speed = keys.current.has('ShiftLeft') || keys.current.has('ShiftRight') ? 9 : 5;
    const velocity = input.multiplyScalar(speed).toArray() as Vec3;
    const dt = Math.min(delta, 0.05);
    if (collider.world) {
      state.current = stepSourceWalk(collider.world, state.current, velocity, dt);
    } else {
      // Clearly identified no-collision source preview fallback, not game physics.
      state.current = { ...state.current, feet: state.current.feet.map((v, i) => v + velocity[i] * dt) as Vec3 };
    }
    camera.position.set(state.current.feet[0],state.current.feet[1],state.current.feet[2]+WALK_EYE_HEIGHT);
  });
  return <PointerLockControls selector=".forge-enter-walk" />;
}

function ForgeScene(props: ForgeViewportProps) {
  const peerCameras = useStudioCameras(props.cinema || props.recording ? undefined : props.sessionId);
  const altDrag=useRef(false);
  const {
    document: doc,
    snapshot,
    selected,
    onSelect,
    onTransform,
    mode,
    snap,
    cutaway,
    wireframe,
    cameraMode,
    errors,
    ghost,
  } = props;
  const { camera, gl, scene } = useThree();
  useEffect(()=>{const begin=(event:PointerEvent)=>{altDrag.current=event.altKey;};gl.domElement.addEventListener('pointerdown',begin,true);return()=>gl.domElement.removeEventListener('pointerdown',begin,true);},[gl]);
  const group = useRef<THREE.Group>(null);
  const zoneGroup = useRef<THREE.Group>(null);
  const sourceActivity=useWorkspaceActivity();
  useViewportMarquee(!props.terrainSculpt && !!props.onSelectMany && sourceActivity.active && cameraMode === 'orbit' &&
    !props.cameraLocked && !props.cinema && !props.geometrySelection, () => props.selectionGuard?.current === Infinity,
    (contains, additive) => props.onSelectMany?.(forgeNodes(doc).filter(node =>
      node.value.visible && contains(node.value.position)).map(node => node.value.id), additive),
    () => { if (props.selectionGuard) props.selectionGuard.current = performance.now() + 250; });
  const poseDrag=useRef<{document:QuickForgeDocument;mode:string;ids:string}|null>(null);
  useEffect(()=>()=>{if(poseDrag.current){poseDrag.current=null;if(props.selectionGuard)props.selectionGuard.current=performance.now()+250;}},[doc,mode,cameraMode,selected.join('|'),sourceActivity.active]);
  useEffect(()=>{const cancel=()=>{if(!poseDrag.current)return;poseDrag.current=null;if(props.selectionGuard)props.selectionGuard.current=performance.now()+250;if(group.current){group.current.position.copy(origin);group.current.rotation.copy(baseRotation);group.current.scale.set(1,1,1);}};window.addEventListener('blur',cancel);gl.domElement.addEventListener('pointercancel',cancel);return()=>{window.removeEventListener('blur',cancel);gl.domElement.removeEventListener('pointercancel',cancel);};},[doc,mode,cameraMode,selected.join('|'),gl]);
  const nodes = forgeNodes(doc).filter((node) => node.value.visible);
  const chosen = nodes.filter((node) => selected.includes(node.value.id) && !node.value.locked);
  const geometryCurrent=!!snapshot && forgeGeometryKey(snapshot.document)===forgeGeometryKey(doc);
  const brushMesh=(id:string)=>snapshot?{positions:snapshot.mesh.positions,indices:snapshot.mesh.parts.filter(p=>p.brushId===id).flatMap(p=>snapshot.mesh.indices.slice(p.indexStart,p.indexStart+p.indexCount))}:undefined;
  const selectedBrushes=new Set(chosen.filter(n=>n.type==='brush').map(n=>n.value.id));
  const dropBody=(node:ForgeNode):DropBody=>{
    const placement=node.type==='placement'?node.value:undefined,preview=node.type==='brush'?brushMesh(node.value.id):placement?props.ownedModels?.[forgeModelKey(placement)]?.mesh:{positions:[0,0,node.type==='spawn'?-.2:node.type==='objective'?-.1:0],indices:[]};
    return {id:node.value.id,name:node.value.name,preview,collision:node.type==='brush'?preview:undefined,source:placement?.sourceProjectId&&placement.sourceSha256&&placement.tagId!=null?{projectId:placement.sourceProjectId,sourceSha256:placement.sourceSha256,tagId:placement.tagId}:undefined,matrix:node.type==='brush'?new THREE.Matrix4():new THREE.Matrix4().compose(new THREE.Vector3(...node.value.position),new THREE.Quaternion().setFromEuler(new THREE.Euler(...nodeRotation(node),'XYZ')),new THREE.Vector3(1,1,1))};
  };
  useEndToFloor({
    enabled: props.floorSnapEnabled !== false && !props.terrainSculpt &&
      !props.cameraLocked && !props.cinema && cameraMode === 'orbit' && geometryCurrent,
    revision: [doc, snapshot, props.ownedModels],
    projectId: props.sessionId,
    selectionKey: chosen.map(node => node.value.id).join('|'),
    onAction: props.onFloorSnapAction,
    readGeometry: () => ({
      selected: chosen.map(dropBody),
      others: nodes.filter(node => node.type === 'placement' && !selected.includes(node.value.id)).map(dropBody),
      terrain: snapshot ? {
        positions: snapshot.mesh.positions,
        indices: snapshot.mesh.parts
          .filter(part => !selectedBrushes.has(part.brushId) && !snapshot.document.workshop?.portals.some(portal => portal.id === part.brushId))
          .flatMap(part => snapshot.mesh.indices.slice(part.indexStart, part.indexStart + part.indexCount)),
      } : null,
    }),
    onDrop: delta => onTransform(chosen.map(node => ({
      ...node, value: {...node.value, position: [node.value.position[0], node.value.position[1], node.value.position[2] + delta]},
    } as ForgeNode))),
    onError: props.onError,
  });
  const selectionBasis=chosen.map(node=>[node.value.id,...node.value.position,...nodeRotation(node)].join(':')).join('|');
  // Keep the gizmo's declarative basis stable while preview/material state
  // changes. New Vector3/Euler props would reset an in-progress native drag.
  const origin = useMemo(()=>chosen
    .reduce((point, node) => point.add(new THREE.Vector3(...node.value.position)), new THREE.Vector3())
    .divideScalar(chosen.length || 1),[selectionBasis]);
  const base = useMemo(()=>new THREE.Quaternion().setFromEuler(
    new THREE.Euler(...(chosen.length === 1 ? nodeRotation(chosen[0]) : ([0, 0, 0] as Vec3)), 'XYZ'),
  ),[selectionBasis]);
  const baseRotation = useMemo(()=>new THREE.Euler().setFromQuaternion(base, 'XYZ'),[base]);
  useEffect(() => {
    const floorPoint=(hit:THREE.Intersection):Vec3|null=>{
      if(!geometryCurrent||!hit.object.userData.dropSurface||!hit.face)return null;
      const normal=hit.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld));
      return normal.z < .45 ? null : [hit.point.x,hit.point.y,hit.point.z+.05];
    };
    if(props.floorPoint)props.floorPoint.current=floorPoint;
    props.dropPoint.current = (x, y, floorOnly) => {
      const rect = gl.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(
        new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, (-(y - rect.top) / rect.height) * 2 + 1),
        camera,
      );
      const hit = ray
        .intersectObjects(scene.children, true)
        .find((result) => result.object.userData.dropSurface);
      if (floorOnly) return hit ? floorPoint(hit) : null;
      if (hit) return hit.point.toArray() as Vec3;
      const target = new THREE.Vector3();
      return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), target)
        ? (target.toArray() as Vec3)
        : null;
    };
    return () => {
      if(props.floorPoint)props.floorPoint.current=null;
      props.dropPoint.current = null;
    };
  }, [camera, gl, scene, props.dropPoint, props.floorPoint, geometryCurrent]);
  function visual(node: ForgeNode, anchored = false) {
    if(cameraMode==='machinima'&&node.type==='spawn')return null;
    const pos = new THREE.Vector3(...node.value.position),
      rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(...nodeRotation(node), 'XYZ'));
    if (anchored) {
      pos.sub(origin).applyQuaternion(base.clone().invert());
      rotation.premultiply(base.clone().invert());
    }
    const euler = new THREE.Euler().setFromQuaternion(rotation, 'XYZ');
    return (
      <group
        key={node.value.id}
        userData={node.type==='brush'&&node.value.kind==='room'?undefined:{sceneObjectId:node.value.id}}
        position={pos}
        rotation={euler}
        onClick={(event) => {
          event.stopPropagation();
          if(performance.now()<(props.selectionGuard?.current??0))return;
          const sculpt = props.terrainSculpt;
          if (sculpt) {
            if (!geometryCurrent || node.type !== 'brush' || node.value.kind !== 'terrain' ||
                node.value.id !== sculpt.id || event.button !== 0 || event.delta > 5 ||
                event.altKey || altDrag.current || (event.face?.normal.z ?? 0) <= 0) return;
            const brush = node.value;
            const local = event.object.worldToLocal(event.point.clone());
            sculpt.apply(...terrainGridAt(brush,local),local);
            return;
          }
          onSelect(node.value.id, event.shiftKey || event.ctrlKey || event.metaKey);
        }}
      >
        <NodeVisual
          node={node}
          greenScreen={props.greenScreen}
          document={doc}
          snapshot={snapshot}
          selected={selected.includes(node.value.id)}
          wireframe={wireframe}
          cutaway={cutaway}
          error={errors.has(node.value.id)}
          surfaceViews={props.surfaceViews}
          ownedModel={
            node.type === 'placement'
              ? props.ownedModels?.[forgeModelKey(node.value)]
              : node.type === 'spawn' && props.spawnModelSource
                ? props.ownedModels?.[forgeModelKey(props.spawnModelSource)]
                : undefined
          }
        />
      </group>
    );
  }
  const transformable =
    sourceActivity.active&&!props.cameraLocked&&!props.terrainSculpt&&cameraMode === 'orbit' &&
    (mode==='translate'||!chosen.some(n=>n.type==='campaignFiring'))&&
    chosen.length > 0 &&
    (mode !== 'scale' || (chosen.length === 1 && (chosen[0].type === 'brush' || chosen[0].type === 'trigger')));
  return (
    <>
      <PerspectiveCamera
        makeDefault
        userData={{ gsEditorCamera: true }}
        up={[0, 0, 1]}
        near={0.03}
        far={20000}
        fov={55}
        position={[25, -30, 25]}
      />
      <ViewportTelemetry />
      {!props.cinema && !props.recording && <StudioCameraLines peers={peerCameras}/>}
      {props.sessionId && <SpatialAudioListener mapId={props.sessionId} />}
      <SceneEnvironment value={sourceSurfaceEnvironment(doc.environment)} overrideLighting greenScreen={props.greenScreen}/>
      {!props.cinema && <SceneEffects settings={props.renderFeatures} />}
      {props.grid && (
        <gridHelper
          args={[200, 200, '#55747b', '#24434c']}
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, 0, 0.025]}
        />
      )}
      {doc.workshop && snapshot && geometryCurrent && (
        <BspSurfaces
          mesh={snapshot.mesh}
          greenScreen={props.greenScreen}
          doc={doc}
          wire={wireframe}
          textures={props.surfaceTextures ?? {}}
          views={props.surfaceViews}
          onSelect={props.onGeometrySelect}
          selection={props.geometrySelection}
        />
      )}
      {props.geometryPart && props.onGeometryMove && cameraMode === 'orbit' && sourceActivity.active &&
        <BspPartGizmo key={props.geometryPart.brush.id + ':' + props.geometryPart.vertices.join(',')}
          brush={props.geometryPart.brush} vertices={props.geometryPart.vertices} snap={snap}
          onChange={props.onGeometryMove} onDrag={dragging => {
            if (props.selectionGuard) props.selectionGuard.current = dragging ? Infinity : performance.now() + 250;
          }} />}
      {props.showHillAreas && <HillRegions objectives={doc.objectives} />}
      {props.showGameRoutes && <NetgameRoutes objectives={doc.objectives} />}
      {nodes.filter((node) => !chosen.includes(node)).map((node) => visual(node))}
      {cameraMode === 'machinima' &&
        props.spawnModelSource &&
        props.rehearsalTake &&
        (() => {
          const actor=doc.spawns.find(s=>s.id===props.actorId)??doc.spawns[0],model=props.ownedModels?.[forgeModelKey(props.spawnModelSource!)];
          return actor&&model?<MachinimaActor actor={actor} model={model} sessionId={props.sessionId} animation={props.actorAnimation} snapshot={snapshot} recording={!!props.recording} take={props.rehearsalTake!} rehearsalActor={props.rehearsalActor} onError={props.onError}/>:null;
        })()}
      {chosen.length > 0 && (
        <>
          <group ref={group} position={origin} rotation={baseRotation}>
            {chosen.map((node) => visual(node, true))}
          </group>
          <TransformControls
            object={group as MutableRefObject<THREE.Group>}
            mode={mode}
            enabled={transformable}
            space={mode === 'translate' ? 'world' : chosen.length === 1 ? 'local' : 'world'}
            showX={mode !== 'rotate' || chosen.every((n) => n.type === 'brush' || n.type === 'placement')}
            showY={mode !== 'rotate' || chosen.every((n) => n.type === 'brush' || n.type === 'placement')}
            translationSnap={snap || null}
            rotationSnap={snap ? Math.PI / 12 : null}
            scaleSnap={snap ? 0.1 : null}
            onMouseDown={() => {
              poseDrag.current=chosen.some(node=>(node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring'))?{document:doc,mode,ids:chosen.map(node=>node.value.id).join('|')}:null;
              if(props.selectionGuard)props.selectionGuard.current=Infinity;
            }}
            onMouseUp={() => {
              if(props.selectionGuard)props.selectionGuard.current=performance.now()+250;
              if (!group.current) return;
              try {
            const target = group.current;
            const original=poseDrag.current;poseDrag.current=null;
            if((original||chosen.some(node=>(node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring')))&&(!original||original.document!==doc||original.mode!==mode||original.ids!==chosen.map(node=>node.value.id).join('|'))){target.position.copy(origin);target.rotation.copy(baseRotation);target.scale.set(1,1,1);props.onError('Campaign start drag was canceled because its source or selection changed.');return;}
            if(target.position.distanceTo(origin)<1e-6&&target.quaternion.angleTo(base)<1e-6&&target.scale.distanceTo(new THREE.Vector3(1,1,1))<1e-6)return;
            target.updateMatrix();
            const deltaRotation = target.quaternion.clone().multiply(base.clone().invert());
            const changed = chosen.map((node) => {
              const position = new THREE.Vector3(...node.value.position)
                .sub(origin)
                .applyQuaternion(base.clone().invert())
                .applyMatrix4(target.matrix)
                .toArray() as Vec3;
              const rotation = new THREE.Euler().setFromQuaternion(
                new THREE.Quaternion()
                  .setFromEuler(new THREE.Euler(...nodeRotation(node), 'XYZ'))
                  .premultiply(deltaRotation),
                'XYZ',
              );
              return transformForgeNode(
                node,
                position,
                [rotation.x, rotation.y, rotation.z],
                chosen.length === 1 ? (target.scale.toArray() as Vec3) : [1, 1, 1],
              );
            });
            onTransform(changed,altDrag.current);
            target.scale.set(1, 1, 1);
            } catch (error) { props.onError(String(error)); group.current.position.copy(origin); group.current.rotation.copy(baseRotation); group.current.scale.set(1, 1, 1); }
            }}
          />
        </>
      )}
      {props.zones
        .filter((zone) => zone.enabled)
        .map((zone) => {
          const visual = <group onClick={(event) => { event.stopPropagation(); props.onZoneSelect(zone.id); }}>
            <mesh>
              <torusGeometry args={[zone.radius, 0.04, 6, 48]} />
              <meshBasicMaterial color="#e2a374" />
            </mesh>
            <group position={[0,0,0.06]} rotation={[0,0,THREE.MathUtils.degToRad(zone.facingDegrees ?? 0)]}>
              <mesh position={[zone.radius * 0.35,0,0]}>
                <boxGeometry args={[zone.radius * 0.7,0.08,0.04]} />
                <meshBasicMaterial color="#e2a374" />
              </mesh>
              <mesh position={[zone.radius * 0.8,0,0]} rotation={[0,0,-Math.PI / 2]}>
                <coneGeometry args={[0.13,zone.radius * 0.25,8]} />
                <meshBasicMaterial color="#e2a374" />
              </mesh>
            </group>
            <ViewportLabel position={[0,0,0.6]} text={`AI zone · ${zone.id.slice(0,8)}`}/>
          </group>;
          return zone.id === props.selectedZone ? <TransformControls key={zone.id} object={zoneGroup as MutableRefObject<THREE.Group>} mode="translate" enabled={cameraMode === 'orbit'} translationSnap={snap || null} onMouseUp={() => { if (zoneGroup.current) props.onZoneMove(zone.id, zoneGroup.current.position.toArray() as Vec3); }}><group ref={zoneGroup} position={zone.position}>{visual}</group></TransformControls> : <group key={zone.id} position={zone.position}>{visual}</group>;
        })}
      {props.showWrlOverlay && props.wrlOverlay && <WrlErrorOverlay diagnostics={props.wrlOverlay} />}
      {ghost && (
        <group position={ghost}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.4, 0.045, 6, 24]} />
            <meshBasicMaterial color="#baffdf" depthTest={false} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.04, 0.04, 1.2]} />
            <meshBasicMaterial color="#baffdf" depthTest={false} />
          </mesh>
        </group>
      )}
      {!props.cameraLocked &&
        (cameraMode === 'orbit' ? (
          <OrbitControls
            makeDefault
            enableDamping
            enablePan
            mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: undefined }}
            dampingFactor={0.12}
          />
        ) : cameraMode === 'fly' || cameraMode === 'machinima' ? (
          <RightMouseFly speed={12} />
        ) : (
          <WalkCamera
            document={doc}
            snapshot={snapshot}
            collisionEnabled={props.walkCollision}
            onError={props.onError}
          />
        ))}
      {!props.cameraLocked && cameraMode === 'orbit' && <RightMouseFly speed={12} />}
      {doc.gameMode==='campaign'&&(doc.campaignEncounters??[]).map(entry=>{const points=(entry.patrol?.points??[]);if(points.length<2||props.greenScreen)return null;const coordinates=points.map(p=>new THREE.Vector3(...p.position));if(entry.behavior?.initialState==='moving_loop'||entry.behavior?.returnState==='moving_loop')coordinates.push(coordinates[0]);return <line key={'patrol:'+entry.name}><bufferGeometry><bufferAttribute attach="attributes-position" args={[new Float32Array(coordinates.flatMap(p=>p.toArray())),3]}/></bufferGeometry><lineBasicMaterial color="#e5bd72"/></line>;})}
      {!props.externalCameraAuthority && (
        <CameraFrame
          document={doc}
          selected={selected}
          frame={props.frame}
          point={props.framePoint}
          mode={cameraMode}
          diagnosticBounds={props.focusWrlOverlay ? props.wrlOverlay?.bounds : null}
        />
      )}
    </>
  );
}
export default function ForgeViewport(props: ForgeViewportProps) {
  const activity=useWorkspaceActivity();
  const localSelectionGuard=useRef(0);
  const selectionGuard=props.selectionGuard??localSelectionGuard;
  const surfacePreview = useWorkshopTextures(props.document, props.materialSource, props.materialBindings);
  const {models,failures}=useOwnedForgeModels([...props.document.placements,...(props.spawnModelSource?[props.spawnModelSource]:[])],props.resourceScopes,[],false,props.modelSources,
    props.sessionId && props.kitTarget ? {projectId:props.sessionId,expectedRoot:props.kitTarget} : undefined);
  const drop=activity.active&&(!props.libraryDrop?.placedId||props.document.placements.some(object=>object.id===props.libraryDrop?.placedId)) ? props.libraryDrop??null : null;
  const {preview:dropPreview,sceneModels}=useLibraryModelDrop(drop,models,props.resourceScopes,props.modelSources);
  const [recording,setRecording]=useState(false),take=useRef<RehearsalFrame[]>([]);
  useEffect(()=>{if(props.cameraMode!=='machinima')setRecording(false);},[props.cameraMode]);
  const rendererQuality=useRendererQuality(props.sessionId??'forge-preview');
  const missing=Object.keys(failures).length;
  return (
    <>
      <span hidden data-native-material-count={Object.keys(surfacePreview.views).length} data-native-material-source={props.materialSource?.project.id??''}>
        {surfacePreview.status}
      </span>
      {props.document.materials.some(material=>material.shaderPath)&&!Object.keys(surfacePreview.views).length&&<div className="forge-material-status" role="status">{surfacePreview.status}</div>}
      <ViewportBoundary>
        {activity.graphicsResident&&<Canvas
          key={String(rendererQuality.antialias)}
          frameloop={activity.active?'always':'never'}
          dpr={rendererQuality.dpr}
          gl={{ antialias: rendererQuality.antialias, preserveDrawingBuffer: !!props.cinema }}
          onPointerMissed={(event) => {
            if (!props.terrainSculpt && event.type === 'click' && event.button === 0&&performance.now()>=selectionGuard.current) props.onSelect(null, false);
          }}
        >
          <ViewportActivity continuous={!!props.cinema} />
          {props.onLightingRenderer&&<GpuLightmapRenderer onRenderer={props.onLightingRenderer}/> }
          <Suspense fallback={null}>
            <ForgeScene
              {...props}
              surfaceTextures={surfacePreview.textures}
              surfaceViews={surfacePreview.views}
              ownedModels={sceneModels}
              recording={recording}
              rehearsalTake={take}
              selectionGuard={selectionGuard}
            />
            {drop && !drop.placedId && dropPreview && <LibraryModelPreview position={drop.position} model={dropPreview} wireframe={props.wireframe}/>}
            {props.sessionId && (
              <ViewportSession
                id={props.sessionId}
                channel={props.cinema ? 'machinima' : 'forge'}
                paused={props.cameraLocked || props.externalCameraAuthority}
                ready={!!props.snapshot}
                requiresControls={props.cameraMode === 'orbit'}
              />
            )}
            {typeof props.viewportChildren === 'function'
              ? props.viewportChildren(surfacePreview.textures)
              : props.viewportChildren}
          </Suspense>
        </Canvas>}
      </ViewportBoundary>
      {props.cameraMode === 'machinima' && (
        <div className="forge-director-controls">
          <strong>Director rehearsal · source preview</strong>
          <span>Camera: hold RMB + WASD, Q/E down/up · Actor: arrows, Q/E turn · Shift speeds up</span>
          {!props.spawnModelSource ? (
            <span>Connect a map containing a Spartan model to rehearse.</span>
          ) : (
            <>
              <button className="small-button" onClick={() => setRecording(!recording)}>
                {recording ? 'Stop rehearsal recording' : 'Record rehearsal'}
              </button>
              <button
                className="small-button"
                disabled={recording}
                onClick={() => {
                  if (!take.current.length) {
                    props.onError('Record a rehearsal before exporting it.');
                    return;
                  }
                  downloadLocalText(
                    'spark-director-rehearsal.json',
                    JSON.stringify(
                      {
                        schemaVersion: 1,
                        kind: 'editorRehearsal',
                        gamePlaybackVerified: false,
                        sourceSha256: props.spawnModelSource?.sourceSha256,
                        frames: take.current,
                      },
                      null,
                      2,
                    ),
                    'application/json',
                  );
                }}
              >
                Export rehearsal
              </button>
            </>
          )}
          <small>
            Bind-pose model rehearsal. Live Halo acting and animation require a verified runtime adapter.
          </small>
        </div>
      )}
      {Object.keys(models).some(key=>key.startsWith("kit:")) && !missing && <small className="forge-model-status">Kit preview · no reflections · collections show the first item</small>}
      {missing > 0 && (
        <details className="forge-model-status">
          <summary>{missing} model dependencies unavailable</summary>
          {Object.entries(failures).map(([key, reason]) => (
            <p key={key}>
              {props.document.placements.find((p) => forgeModelKey(p) === key)?.name}: {reason}
            </p>
          ))}
        </details>
      )}
      <span
        className="forge-model-evidence"
        data-kit-materials={Object.entries(models).reduce((n,[key,m])=>key.startsWith("kit:")?n+Object.keys(m.shaderTextures).length:n,0)}
        data-kit-masks={Object.entries(models).reduce((n,[key,m])=>key.startsWith("kit:")?n+Object.keys(m.extraTextures).length:n,0)}
        data-kit-vertices={Object.entries(models).reduce((n,[key,m])=>key.startsWith("kit:")?n+m.mesh.positions.length/3:n,0)}
        data-model-types={Object.keys(models).length}
        data-model-triangles={Object.values(models).reduce((n, m) => n + m.mesh.indices.length / 3, 0)}
        data-placement-models={props.document.placements.filter((p) => models[forgeModelKey(p)]).length}
        data-spartan-triangles={
          props.spawnModelSource
            ? (models[forgeModelKey(props.spawnModelSource)]?.mesh.indices.length ?? 0) / 3
            : 0
        }
        aria-hidden="true"
      />
    </>
  );
}
