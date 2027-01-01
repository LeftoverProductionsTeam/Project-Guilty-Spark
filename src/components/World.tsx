import { useBitmapChanges } from '../useBitmapChanges';
import { isModelDrop } from '../modelImport';
import OutlinerGroup, { useOutlinerFocus, matchesOutlinerSearch, modelLabels, outlinerFilter, outlinerRange } from './OutlinerGroup';
import { isReviewedCeSpatialSource } from '../sourcePreflight';
import {ambienceCluster,inspectAmbience} from '../editorAudio';
import type {AmbienceBsp} from '../editorAudio';
import {NATIVE_DEVICE_VIEW,deviceMatches,deviceIdentity,deviceScope,deviceTransform,deviceSceneObject,deviceObjectId,deviceDraft} from '../nativeDevicePlacement';
import type {NativeDeviceView} from '../nativeDevicePlacement';
import {NATIVE_COMMAND_VIEW,appendRoutePoint,nativeCommandPoint} from '../nativeOperations';
import type {NativeTagContext,NativeCommandDraft} from '../nativeOperations';
import NativeTriggerVolumeOverlay from './NativeTriggerVolumeOverlay';
import {NATIVE_VOLUME_VIEW,volumeCenter,volumeQuaternion} from '../nativeTriggerVolume';
import {transformAssembly, rotateAssemblyAtEntrance, assemblyGradeLimit, assemblyRouteSize, assemblyRoutePoints, assemblyRouteHandles, assemblyTunnelContainsPoint, isAppliedAssemblyRoute, canAutoRecutAssemblyRoute, canTranslateAssemblyRoute, translateAssemblyRoute, resizeAssemblyRoute, transformAssemblyRoute, editAssemblyRoutePoints, assemblySignature, BSP_REVIEW_POINT, NATIVE_BSP_SWITCH_PREVIEW} from '../bspAssembly';
import {BSP_STRUCTURE_WITNESS, type BspStructureWitness, type WrlDiagnostics} from '../haloWrl';
import {WrlErrorOverlay} from './ForgeViewport';
import type {AssemblyRouteKey, BspAssembly, BspReviewPoint, NativeBspSwitchPreview} from '../bspAssembly';
import type {NativeVolumeView} from '../nativeTriggerVolume';
import {NATIVE_CAMERA_VIEW,cameraPoint,nativeCameraPose} from '../nativeCutsceneCamera';
import type {NativeCameraView} from '../nativeCutsceneCamera';
import {applyCameraPose} from './MachinimaRig';
import NativeAiStartOverlay from './NativeAiStartOverlay';
import {NATIVE_AI_START_VIEW} from '../nativeAiStart';
import type {NativeAiStartView} from '../nativeAiStart';
import NativeObjectShadows from './NativeObjectShadows';
import GpuLightmapDraft,{GpuLightmapRenderer} from './GpuLightmapDraft';
import {useAssemblyDonor} from '../useAssemblyDonor';
import {assemblyBounds, assemblyMaterialOwner, paintTerrainJoin} from '../assemblyViewport';
import type {SourceTagIdentity} from '../editor';
import AssemblyMaterialSource from './AssemblyMaterialSource';
import type {AssemblyViewportSource} from '../assemblyViewport';
import { useReflectionTextures } from '../useReflectionTextures';
import {texturePreviewBudget} from '../resourceBudgets';
import {copySceneObject,readSceneObject,clipboardModel,cloneSceneObject} from '../sceneClipboard';
import { textureResourceScope,bitmapResourceSha256 } from '../textureResourceScope';
import {fillRuntimeTexturePreviews} from '../runtimeTexturePreview';
import { resolveIndexedAsset, type IndexedAsset } from '../viewportAssets';
import { useAssetLibrarySources } from '../useAssetLibrarySources';
import { prepareAssetImport, attachAssetImport, prepareSoundImport, useAssetImportGuard, useAssetPlacementFailures } from '../nativeAssetImport';
import Mesh, {LibraryModelPreview} from './HaloMesh';
import ImmersiveMapEditor,{VrPlaytestOptions} from './ImmersiveMapEditor';
import type {ImmersiveControl,ImmersivePlaytest} from './ImmersiveMapEditor';
import {isChromaSubject} from '../chromaKey';
import TransformControls from './HaloTransformControls';
import MaterialBitmapSwap, { materialBitmapFields, materialBitmapRole } from './MaterialBitmapSwap';
import TerrainMaterialDetails from './TerrainMaterialDetails';
import {BspRouteGizmo, TunnelDimensions} from './BspSourceHandles';
import {applyBspVertexEdits,extrudeBspFace,applyBspGapFill,selectedBspGap,bspVertexPoint,groupBspSelection,marqueeBspPicks,moveBspVertices,pickedBspVertices,selectBspSurface} from '../bspSurfaceEdit';
import { CollisionOverlay, type CollisionShape } from './ImportedMesh';
import useEndToFloor, {importedDropBody,useSelectionCollision} from '../useEndToFloor';
import type {DropBody} from '../useEndToFloor';
import {draggedAsset} from '../assetDragRegistry';
import {useRendererQuality} from './RendererQuality';
import { VehicleModeTable } from './TagFields';
import { missingArtwork, fillCeMaterials, assignCeShader, ceMapShaders, cePreviewMeshes, savedScenerySlots, sceneryTexturePlan, retainedSceneryTextures, ceSceneryLightingRadius, isCeSourceBuild } from '../ceScenery';
import CeSceneryMaterials from './CeSceneryMaterials';
import { assignNearModel, nearModelChoices } from '../ceSceneryLods';
import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode,MutableRefObject } from 'react';
import { Canvas, useThree,useFrame } from '@react-three/fiber';
import {
  OrbitControls,Line,

  OrthographicCamera,
  PerspectiveCamera,
} from '@react-three/drei';
import * as THREE from 'three';
import {
  Box,
  Copy,
  Eye,
  EyeOff,
  Focus,
  Glasses,
  Grid2X2,
  LayoutList,
  Move3D,
  Orbit,
  Rotate3D,
  Scaling,
  Settings2,
  Scan,
  ScanLine,
  Search,
  Trash2,
} from 'lucide-react';
import type { MapInspection, MeshData, Project, SceneObject, Tag, Vec3,ShaderPreview,RuntimeId } from '../types';
import { extraTextureKey } from '../haloMaterial';
import {nativeBumpedReflection,withEditedReflections} from '../nativeShaderTextures';
import {nativeEdgePick,donorPoint} from '../seamEdges';
import {nativeSurfacePicks,type NativeSurfacePick,type NativeSurfaceSelection} from '../nativeSurfacePick';
import {configureSourceTexture} from '../sourceTexture';
import {useReplacementTextures} from '../useReplacementTextures';
import {readOwnedBitmapMipmaps, readReplacementTexture} from '../ownedBitmapMipmaps';
import {frameModelCamera, playerStartCamera} from '../sourceCamera';
import {sourceSpartan} from '../sourceSpartan';
import SceneEnvironment from './SceneEnvironment';
import SceneEffects from './SceneEffects';
import RenderFeatures from './RenderFeatures';
import VisibilityZones,{VisibilityZoneOverlay} from './VisibilityZones';
import {useMapState,readMapSession,writeMapSession} from '../mapSession';
import ViewportSession,{hasViewportSession} from './ViewportSession';
import ViewportPerformance from './ViewportPerformance';
import {renderFeatures} from '../renderFeatures';
import MapDecals from './MapDecals';
import {decalTextureRequests} from '../mapDecals';
import { lookupTag, fieldValue, formatNumber, replaceVector, setTagValue } from '../editor';
import { hasRenderGeometry, levelSelection, resolveBspMesh, resolveObjectMesh, sceneModelMeshes, shaderLegend } from '../renderView';
import { createPreviewEvidence } from '../qaEvidence';
import { loadUserShaderTexture, withLocalImages } from '../haloTexture';
import { decodeBoundedBase64 } from '../boundedBase64';
import { decodeHaloDds, decodeSceneryMipmaps } from '../haloDds';
import { call, native } from '../api';
import RuntimeLiveRebuild from './RuntimeLiveRebuild';
import {PickupModeChoices} from './PowerupStudio';
import { MAX_OWNED_PREVIEWS_PER_CLICK, materialPreviewBatch,remainingMaterialTasks,canRequestBitmapMetadata } from '../ownedMaterialBatch';
import type { OwnedMaterialPreviewTask } from '../ownedMaterialBatch';
import {bitmapImageKey, groupBitmapSlots, decodeOwnedBitmapBatch, uniqueBitmapTargets, MAX_NATIVE_BATCH_RGBA_BYTES} from '../ownedBitmapBatch';
import type {OwnedBitmapBatchResponse} from '../ownedBitmapBatch';
import {summarizeTextureFailures} from '../textureDiagnostics';
import type {TextureFailure} from '../textureDiagnostics';
import HaloTextures from './HaloTextures';
import ViewportActivity from './ViewportActivity';
import { useViewportMarquee } from './useViewportMarquee';
import { useWorkspaceActivity } from './WorkspaceActivity';
import MapSounds from './MapSounds';
import SpatialAudioListener from './SpatialAudioListener';
import ViewportTelemetry from './ViewportTelemetry';
import type {OpenProject} from '../types';
import { verifyResourceAudit } from '../resourceAudit';
import type { ResourceMapAudit } from '../resourceAudit';
import { encodeHaloSourceTiff } from '../haloTiff';
import { matchLocalShaderTextures } from '../shaderTextureMatching';
import { buildMaterialAudit } from '../materialAudit';
import { auditHaloBspRender } from '../bspRenderAudit';
import { inspectLightmapPages, matchLocalLightmapPages, lightmapPageKey,objectLightingPoint,sampleIncidentRadiosity } from '../haloLightmap';
import type {SourceObjectLighting} from '../haloLightmap';
import {useNativeObjectLighting} from '../useNativeObjectLighting';
import {useIncidentSurfaceIndex} from '../useIncidentSurfaceIndex';
import { exportMeshObj } from '../haloObj';
import { downloadLocalText } from '../exportHelpers';
import { validateSceneTransform } from '../sourcePreflight';
import type { ViewMode } from '../renderView';
import RightMouseFly from './RightMouseFly';
import EnvironmentControls from './EnvironmentControls';
import{HeaderTools,defaultAssetShelfHeight,LevelPanelShortcuts,LevelToolbarSlot,WorkspacePanel,useRevealWorkspacePanel,useWorkspacePanelOpen}from'./WorkspacePanels';
import LevelInspector, { useFollowInspectedSelection, useLevelInspector } from './LevelInspector';
import NativeTagOperations from './NativeTagOperations';
import AtlasExtraction,{ExtractionSupply,PassengerFares} from './AtlasExtraction';
import {addOpenedAtlasBsp} from '../megaworldLayout';
import '../megaworldLayout.css';
import ForgeSidecarPanel, { supportsForgeLayout, type ForgeLivePreview } from './ForgeSidecarPanel';
import { addHmvPlacement, isHmvPlacement, removeHmvPlacement, inspectForgeSidecar, updateHmvPlacementProperties } from '../forgeSidecar';
import ViewportTags from './ViewportTags';
import ViewportAssetLibrary from './ViewportAssetLibrary';
import type {ViewportLibraryControls} from './ViewportAssetLibrary';
import {nativeStartAvailability,nativeStartGroup,editStartGroup,nativePickupGroup,editPickupGroup,nativePickupRule,editNativePickup,vehiclePlacementRule,createViewportCatalog,immersiveLibrary,sourcePlacement,placeLibraryModel,libraryModelDropPoint,librarySoundEmitters} from '../viewportAssets';
import type {ViewportAsset} from '../viewportAssets';
import {useOwnedForgeModels,useLibraryModelDrop,forgeModelKey} from '../useOwnedForgeModels';
import type {LibraryModelDrop,OwnedModelView} from '../useOwnedForgeModels';
import {useViewportAssetDrop} from '../useViewportAssetDrop';
import {emptySoundScene} from '../spatialAudio';
import SoundMixer from './SoundMixer';
import { DEFAULT_ENVIRONMENT, sunlightPosition, toHex } from '../environment';
import type { EditorEnvironment } from '../environment';
import { HelpTip, IconButton, Notice, NumberField, Pill } from './ui';

function matchesClassicBitmapRuntime(version: number) { return [6,7,609].includes(version); }
type ExtraTask={kind:'detail';shaderTagId:number;bitmapTagId:number;imageIndex:number;role:string;key:string};
type DecalTask=ReturnType<typeof decalTextureRequests>[number];
type MaterialTask=OwnedMaterialPreviewTask|ExtraTask|DecalTask;
interface SourceAppearance {sourceSha256:string;skyTagId:number|null;skyPath:string|null;skyReferenceCount:number;environment:EditorEnvironment|null;fogMaximumDensity:number;skyMesh:MeshData|null;warnings:string[]}
function planWorldMaterialPreviews(inspection:MapInspection,models:readonly MeshData[],shaders:ReadonlySet<number>,lightmaps:ReadonlySet<string>,sky?:MeshData|null,extras:ReadonlySet<string>=new Set(),features?:Project['renderFeatures']) {
  const batch=materialPreviewBatch(inspection);
  const plan=batch.plan(inspection.renderMesh,shaders,lightmaps);
  const seen=new Set(plan.shaderTasks.map(t=>t.shaderTagId));
  for(const model of [...models,...(sky?[sky]:[])]) {
    const modelPlan=batch.plan(model,shaders);
    for(const task of modelPlan.shaderTasks)if(!seen.has(task.shaderTagId)){seen.add(task.shaderTagId);plan.shaderTasks.push(task);}
  }
  const ids=new Set([...(inspection.renderMesh?.materialRanges??[]),...models.flatMap(m=>m.materialRanges??[]),...(sky?.materialRanges??[])].map(r=>r.shaderTagId));
  const detailTasks:ExtraTask[]=[];
  const {normalMaps}=renderFeatures(features);
  for(const tag of inspection.tags.filter(t=>ids.has(t.id)&&t.shaderPreview)){
    const roles:Record<string,string>={'Primary detail map':'primaryDetail','Detail map':'primaryDetail','Secondary detail map':'secondaryDetail','Micro detail map':'microDetail'};
    if(['senv','sgla'].includes(tag.class)&&(tag.shaderPreview?.alphaTest||tag.shaderPreview?.bumpIsSpecular||nativeBumpedReflection(tag.shaderPreview)||normalMaps))roles['Bump map']='normalMap';
    if(tag.class==='swat'){
      const ripple=tag.references.find(r=>r.label==='Ripple maps');
      const bitmap=ripple&&batch.tag(ripple.targetId);
      if(bitmap&&canRequestBitmapMetadata(bitmap,inspection.header.version)){
        tag.shaderPreview?.ripples?.forEach(({image},index)=>{
          const role=['normalMap','layer1','layer2','layer3'][index],key=extraTextureKey(tag.id,role);
          if(role&&!extras.has(key))detailTasks.push({kind:'detail',shaderTagId:tag.id,bitmapTagId:bitmap.id,imageIndex:image,role,key});
        });
      }
    }
    if(tag.class==='soso')roles['Multipurpose map']='multipurpose';
    for(const ref of tag.references){const role=roles[ref.label]??(/^(?:Chicago|Transparent) layer [1-3]$/.test(ref.label)?`layer${ref.label.at(-1)}`:null);if(!role)continue;
      const key=extraTextureKey(tag.id,role),bitmap=batch.tag(ref.targetId);
      if(!extras.has(key)&&bitmap&&canRequestBitmapMetadata(bitmap,inspection.header.version))detailTasks.push({kind:'detail',shaderTagId:tag.id,bitmapTagId:bitmap.id,imageIndex:0,role,key});
    }
  }
  return {...plan,detailTasks:[...groupBitmapSlots(detailTasks),...decalTextureRequests(inspection,extras)]};
}
const EMPTY_SHADER_TEXTURES: Record<number, THREE.Texture> = {};
// User-configurable estimate for this viewport's owned texture payloads.
function previewTextureBytes(texture:THREE.Texture){const image=texture.image as {width?:number;height?:number}|undefined;
  const raw=texture.userData.rgbaBytes??((image?.width??0)*(image?.height??0)*4);return Math.ceil(raw*(texture.generateMipmaps?4/3:1));}

export class ViewportBoundary extends Component<{ children: ReactNode }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <div className="empty">
        <h2>3D graphics unavailable</h2>
        <p>
          The graphics context could not start. Update your graphics driver or reopen this workspace. Map and
          tag inspection remain available.
        </p>
      </div>
    ) : (
      this.props.children
    );
  }
}
export const colors: Record<string, string> = {
  'Player spawn': '#8fe1bc',
  Biped: '#f1b073',
  Vehicle: '#81b5e8',
  Weapon: '#d9be76',
  Scenery: '#7d9bb4',
  Equipment: '#ba9eda',
  'Workshop mesh': '#62b9c8',
};
const yawOnlyKinds = ['Player spawn', 'Netgame item', 'Forge teleporter', 'Forge objective'];
const cePlacementClasses: Record<string,string> = {
  Scenery:'scen', Biped:'bipd', Vehicle:'vehi', Equipment:'eqip', Weapon:'weap',
  Machine:'mach', Control:'ctrl', 'Sound scenery':'ssce', 'Netgame item':'itmc',
};
function ObjectVisual({
  object,
  asset,
  selected,
  size,
  wireframe,
  shaderTextures,
  shaderMetadata,extraTextures,greenScreen=false,localLighting,onShaderClick,
}: {
  object: SceneObject;
  asset?: MeshData;
  selected: boolean;
  size: number;
  wireframe: boolean;
  greenScreen?: boolean;
  localLighting?:SourceObjectLighting|null;
  shaderTextures?:Record<number,THREE.Texture>;
  shaderMetadata?:Record<number,ShaderPreview>;extraTextures?:Record<string,THREE.Texture>;
  onShaderClick?: (shaderId: number) => void;
}) {
  if (asset) return <Mesh data={asset} sourceObject localLighting={localLighting} greenScreen={greenScreen} color={selected ? '#82ded0' : '#7098ab'} wireframe={wireframe} shaderTextures={shaderTextures} shaderMetadata={shaderMetadata} extraTextures={extraTextures} onShaderClick={onShaderClick}/>;
  if (object.kind === 'Forge objective' && !greenScreen) {
    const tint = selected ? '#fff5da' : '#f3bc67';
    return <group>
      <mesh position={[0, 0, 0.06]} rotation={[0, 0, Math.PI / 4]}><boxGeometry args={[0.55, 0.55, 0.06]} /><meshBasicMaterial color={tint} /></mesh>
      <mesh position={[0.30, 0, 0.13]} rotation={[0, 0, -Math.PI / 2]}><coneGeometry args={[0.12, 0.29, 8]} /><meshBasicMaterial color={tint} /></mesh>
    </group>;
  }
  if (object.kind === 'Forge teleporter' && !greenScreen) {
    const tint = selected ? '#c9fff8' : '#81b5e8';
    return <group>
      <mesh position={[0, 0, 0.04]}><torusGeometry args={[0.42, 0.035, 8, 24]} /><meshBasicMaterial color={tint} /></mesh>
      <mesh position={[0.38, 0, 0.08]} rotation={[0, 0, -Math.PI / 2]}><coneGeometry args={[0.13, 0.33, 8]} /><meshBasicMaterial color={tint} /></mesh>
    </group>;
  }
  return null;
}
function ViewportDropPoint({point,onReady}:{point:MutableRefObject<((x:number,y:number,bspOnly?:boolean)=>Vec3|null)|null>;onReady:(ready:boolean)=>void}){
  const {camera,gl,scene}=useThree();
  useEffect(()=>{point.current=(x,y,bspOnly)=>{const rect=gl.domElement.getBoundingClientRect(),ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((x-rect.x)/rect.width*2-1,-(y-rect.y)/rect.height*2+1),camera);const hit=ray.intersectObjects(scene.children,true).find(result=>{let object:THREE.Object3D|null=result.object;while(object){if(bspOnly?object.userData.lootSurface:object.userData.assetSurface)return true;object=object.parent;}return false;});return hit?.point.toArray() as Vec3|undefined??(bspOnly?null:ray.ray.at(5,new THREE.Vector3()).toArray() as Vec3);};onReady(true);return()=>{point.current=null;onReady(false);};},[camera,gl,scene,point,onReady]);
  return null;
}
function SceneObjectVisual({object,inspection,assetMeshes,ownedModels,spawnModel,greenScreen=false,...props}:{object:SceneObject;inspection:MapInspection|null;assetMeshes:Record<string,MeshData>;ownedModels:Record<string,OwnedModelView>;spawnModel?:MeshData}&Omit<Parameters<typeof ObjectVisual>[0],'object'|'asset'>){
  const source=sourcePlacement(object),view=source?ownedModels[forgeModelKey(source)]:undefined;
  const tag=greenScreen?lookupTag(inspection?.tags,object.tagId):undefined,matte=greenScreen&&!isChromaSubject(source?.tagClass??tag?.class,object.kind,tag?.references);
  if(source)return <ObjectVisual {...props} greenScreen={matte} object={object} asset={view?.mesh} shaderTextures={view?.shaderTextures} shaderMetadata={view?.shaderMetadata} extraTextures={view?.extraTextures}/>;
  return <ObjectVisual {...props} greenScreen={matte} object={object} asset={object.kind==='Player spawn'?spawnModel:resolveObjectMesh(inspection,object.tagId,object.assetId,assetMeshes)}/>;
}
function SourceCutsceneView({view}:{view:NativeCameraView|null}){
 const {camera,controls}=useThree();
 useEffect(()=>{if(!view?.active||!view.focus||!(camera instanceof THREE.PerspectiveCamera))return;const point=cameraPoint(view);if(!point)return;const pose=nativeCameraPose(point);const orbit=controls as unknown as {target?:THREE.Vector3;update?:()=>void;enableDamping?:boolean};if(orbit){const damping=orbit.enableDamping;orbit.enableDamping=false;orbit.update?.();orbit.enableDamping=damping;orbit.target?.fromArray(pose.lookAt);}camera.zoom=1;applyCameraPose(camera,pose);},[view?.focus,camera,controls]);
 return null;
}
function FrameCamera({
  mesh,
  objects,
  frame,
  playerView,
  startId,
  focus, focusMesh,
  director=false,
  sessionId,additionalBounds,focusBounds,bspPoint,
}: {
  mesh: MeshData | null;
  objects: SceneObject[];
  frame: number;
  playerView: boolean;
  startId: string;
  focus?:SceneObject|null;
  focusMesh:(object:SceneObject)=>MeshData|undefined;
  director?:boolean;
  sessionId?:string;
  additionalBounds?:{min:Vec3;max:Vec3}|null;
  focusBounds?:THREE.Box3|null;
  bspPoint?:Vec3;
}) {
  const { camera, controls } = useThree();
  const movingBsp=!!bspPoint;
  const request=useRef({frame,playerView,startId,movingBsp});
  useEffect(() => {
    const previous=request.current;request.current={frame,playerView,startId,movingBsp};
    if(sessionId&&previous.frame===frame&&previous.playerView===playerView&&previous.startId===startId&&previous.movingBsp===movingBsp&&hasViewportSession(sessionId,director?'machinima':'world',camera.type))return;
    const start = objects.find(o => o.id === startId && o.kind === 'Player spawn') ?? objects.find(o => o.kind === 'Player spawn');
    const orbit = controls as unknown as { target?: THREE.Vector3; update?: () => void; enableDamping?:boolean };
    // Clear a previous orbit gesture before teleporting to an authored camera.
    const damping=orbit?.enableDamping;
    if(orbit){orbit.enableDamping=false;orbit.update?.();orbit.enableDamping=damping;}
    if (bspPoint) {
      const center = new THREE.Vector3(...bspPoint);
      camera.up.set(0, 0, 1);
      camera.position.copy(center).add(new THREE.Vector3(26, -32, 26));
      camera.lookAt(center);
      if (camera instanceof THREE.OrthographicCamera) {
        camera.zoom = 10;
        camera.updateProjectionMatrix();
      }
      orbit?.target?.copy(center);
      orbit?.update?.();
      return;
    }
    if (playerView && start && camera instanceof THREE.PerspectiveCamera) {
      const pose = playerStartCamera(start);
      camera.up.set(0, 0, 1);
      camera.position.fromArray(pose.position);
      if(director){camera.position.add(new THREE.Vector3(-Math.cos(start.rotation[0])*4,-Math.sin(start.rotation[0])*4,2));pose.target=[start.position[0],start.position[1],start.position[2]+1];}
      camera.lookAt(new THREE.Vector3(...pose.target));
      orbit?.target?.fromArray(pose.target);
      orbit?.update?.();
      return;
    }
    if (!focusBounds && !playerView && frame > 0 && focus) {
      const model = focusMesh(focus);
      let center = model && frameModelCamera(camera, focus, model);
      if (!center) {
        center = new THREE.Vector3(...focus.position).add(new THREE.Vector3(0, 0, .3));
        const size = Math.max(1, ...focus.scale) * (focus.kind === 'Vehicle' ? 5 : 1.8);
        camera.up.set(0, 0, 1);
        camera.position.copy(center).add(new THREE.Vector3(size, -size, size * .7));
        camera.lookAt(center);
      }
      orbit?.target?.copy(center);
      orbit?.update?.();
      return;
    }
    const box = focusBounds?.clone() ?? new THREE.Box3();
    if (!focusBounds && mesh?.positions.length) {
      const p = mesh.positions, point = new THREE.Vector3();
      for (const index of mesh.indices) {
        const i = index * 3;
        box.expandByPoint(point.fromArray(p,i));
      }
    } else if (!focusBounds) {
      for (const o of objects) box.expandByPoint(new THREE.Vector3(...o.position));
    }
    if(!focusBounds&&additionalBounds)box.union(new THREE.Box3(new THREE.Vector3(...additionalBounds.min),new THREE.Vector3(...additionalBounds.max)));
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(10, 10, 10));
    const center = box.getCenter(new THREE.Vector3());
    const size = Math.max(...box.getSize(new THREE.Vector3()).toArray(), focusBounds ? 1.8 : 5);
    camera.up.set(0, 0, 1);
    camera.position.copy(center).add(new THREE.Vector3(size * 0.7, -size * 0.85, size * 0.65));
    camera.lookAt(center);
    if (camera instanceof THREE.OrthographicCamera) {
      camera.zoom = Math.max(0.1, 600 / size);
      camera.updateProjectionMatrix();
    }
    orbit?.target?.copy(center);
    orbit?.update?.();
  }, [camera, controls, mesh, frame, playerView, startId,additionalBounds,focusBounds,bspPoint,movingBsp]);
  return null;
}
function SkyGeometry({data,shaderTextures,shaderMetadata,extraTextures}:{data:MeshData;shaderTextures:Record<number,THREE.Texture>;shaderMetadata:Record<number,ShaderPreview>;extraTextures:Record<string,THREE.Texture>}){
  const group=useRef<THREE.Group>(null);const {camera}=useThree();useFrame(()=>{group.current?.position.copy(camera.position);});
  return <group ref={group} userData={{viewportDrawCategory:"sky"}}><Mesh data={data} shaderTextures={shaderTextures} shaderMetadata={shaderMetadata} extraTextures={extraTextures} sky/></group>;
}
type CameraSkyRegion = {key:string; projectId:string; hash:string; bspIndex:number};
type CameraSkySelection = {key:string; clusterIndex?:number};

function CameraSky({region,onChange}:{region:CameraSkyRegion;onChange:(selection:CameraSkySelection)=>void}) {
  const {camera} = useThree();
  const [partition,setPartition] = useState<AmbienceBsp>();
  const last = useRef<number|null>(null);
  const elapsed = useRef(0);
  const position = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    let live = true;
    void inspectAmbience(region.projectId,region.hash,region.bspIndex).then(result => {
      const bsp = result.bsps.find(candidate => candidate.index === region.bspIndex);
      if (live && result.sourceSha256 === region.hash && bsp?.listenerTree) setPartition(bsp);
    }).catch(() => {});
    return () => {live = false;};
  }, [region]);
  useFrame((_,delta) => {
    if (!partition || (elapsed.current += delta) < .15) return;
    elapsed.current = 0;
    camera.getWorldPosition(position);
    const clusterIndex = ambienceCluster(partition,[position.x,position.y,position.z]) ?? undefined;
    const slot = clusterIndex === undefined ? null : partition.clusters[clusterIndex]?.sky ?? null;
    if (last.current === slot) return;
    last.current = slot;
    onChange({key:region.key,clusterIndex});
  });
  return null;
}

type ObjectLightingInspection = {
  objectId: string;
  bspIndex?: number;
  page?: string;
  shader?: string;
  primary?: Vec3;
  message: string;
};

function Scene({
  project,
  inspection,
  assetMeshes,
  selected,
  setSelected,
  mapTranslation,
  onAddSelection,
  onTransform,
  onOpenTag, bspLens,
  shaderTextures, appliedBaseBitmaps,
  onPickSurface,
  lightmapTextures,
  mode,
  yawOnly,
  snap,
  grid,
  viewMode,
  previewMesh,
  floorBsp,
  ortho,
  fly,
  frame,
  playerView,startId,
  environment,
  sourceAppearance,extraTextures,cameraSkyRegion,onCameraSky,
  onSceneDragStart,onSceneDragEnd,
  onSnapError, onFloorSnapAction, floorSnapEnabled, selectedCollision,
  cinematic=false,cameraLocked=false,externalCameraAuthority=false,greenScreen=false,
  ownedModels,assembly,assemblyPlan,joinedPreview:checkedJoinedPreview,additionalBounds,focusBounds,pickTarget,surfacePicks,surfaceMode,bspMovePoints,surfaceMoveKey,onMoveSurface,sourceScope,transformLocked=false,
  onObjectLighting,
  routePoints,onRoutePoint,routeKey,routeMovingPath,routeGradeLimit,routeWidth,routeFixedEnds,routeFailure,routePointSelection=0,onSelectRoutePoint,moveDonor=false,movePassage=false,onSelectDonor,tunnelDimensions,groupSelection,onMarquee,onMarqueeEnd,
}: {
  project: Project;
  inspection: MapInspection | null;
  assetMeshes: Record<string, MeshData>;
  selected: string | null;
  setSelected: (s: string | null, shaderId?: number, showPanel?: boolean) => void;
  onAddSelection?: (id: string) => void;
  onTransform: (o: SceneObject,duplicate?:boolean,sourceScope?:string) => boolean | void;
  mapTranslation?: Vec3;
  onOpenTag?: (tagId: number, region: 'base'|'donor') => void;
  bspLens: boolean;
  onPickSurface?: (pick:NativeSurfacePick,additive:boolean)=>void;
  shaderTextures: Record<number, THREE.Texture>;
  appliedBaseBitmaps: Readonly<Record<number,number>>;
  lightmapTextures: Record<string, THREE.Texture>;
  onObjectLighting?: (report: ObjectLightingInspection) => void;
  mode: 'translate' | 'rotate' | 'scale';
  yawOnly: boolean;
  snap: boolean;
  grid: boolean;
  viewMode: ViewMode;
  previewMesh: MeshData | null;
  floorBsp: number;
  ortho: boolean;
  fly: boolean;
  frame: number;
  playerView:boolean;startId:string;
  environment: EditorEnvironment;
  sourceAppearance:SourceAppearance|null;extraTextures:Record<string,THREE.Texture>;
  cameraSkyRegion:CameraSkyRegion|null;onCameraSky:(selection:CameraSkySelection)=>void;
  onSceneDragStart?:()=>void;onSceneDragEnd?:()=>void;
  selectedCollision?:CollisionShape;
  onSnapError:(message:string)=>void;
  onFloorSnapAction: (action: (() => void) | null) => void;
  floorSnapEnabled: boolean;
  cinematic?:boolean;cameraLocked?:boolean;externalCameraAuthority?:boolean;greenScreen?:boolean;
  ownedModels:Record<string,OwnedModelView>;
  assembly:AssemblyViewportSource|null;
  assemblyPlan:Project['bspAssembly'];
  routePoints?:Vec3[];routeMovingPath?:Vec3[];onRoutePoint?:(index:number,point:Vec3)=>void;routeKey?:string;
  routeGradeLimit?:number;routeWidth?:number;routeFixedEnds?:boolean;routeFailure?:Vec3;moveDonor?:boolean;routePointSelection?:number;onSelectRoutePoint?:(index:number)=>void;
  onSelectDonor?: (point: Vec3) => void;
  movePassage?: boolean;
  groupSelection: readonly string[];
  onMarquee?: (contains: (position: Vec3) => boolean, additive: boolean) => void;
  onMarqueeEnd: () => void;
  tunnelDimensions?: (React.ComponentProps<typeof TunnelDimensions> & { route: AssemblyRouteKey })[];
  joinedPreview?:import('../bspAssembly').AssemblyReport['viewport'];
  additionalBounds:{min:Vec3;max:Vec3}|null;
  focusBounds?:THREE.Box3|null;
  pickTarget?:'base'|'donor'|null;surfacePicks:NativeSurfacePick[];surfaceMode:'face'|'edge'|'vertex';bspMovePoints:Vec3[];surfaceMoveKey:string;onMoveSurface?:(delta:Vec3)=>void;sourceScope?:string;transformLocked?:boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const sourceDragScope=useRef<string|undefined>(undefined);
  const dragSelection=useRef<{id:string;ids:readonly string[]}|null>(null);
  const viewportTransform = useRef(false);
  const [draggedDonor,setDraggedDonor]=useState<Vec3|null>(null);
  const joinedPreview=draggedDonor?undefined:checkedJoinedPreview;
  const altDrag=useRef(false),{gl}=useThree();
  useEffect(()=>{const begin=(event:PointerEvent)=>{altDrag.current=event.altKey;};gl.domElement.addEventListener('pointerdown',begin,true);return()=>gl.domElement.removeEventListener('pointerdown',begin,true);},[gl]);
  const chosen = project.scene.find((o) => o.id === selected);
  const all = useMemo(()=>project.scene.filter(o=>o.visible),[project.scene]);
  const selectedObjectIds = useMemo(() => new Set(groupSelection), [groupSelection]);
  useViewportMarquee(!!onMarquee && !fly && !cinematic && !cameraLocked && !pickTarget && !moveDonor,
    () => viewportTransform.current, (contains, additive) => onMarquee?.(contains, additive), onMarqueeEnd);
  const markerSize = inspection ? 0.22 : 0.15;
  const surfaceMovePivot = onMoveSurface && bspMovePoints.length
    ? [0,1,2].map(axis => bspMovePoints.reduce((sum, point) => sum + point[axis], 0) / bspMovePoints.length) as Vec3
    : null;
  const shaderMetadata=useMemo(()=>withEditedReflections(Object.fromEntries((inspection?.tags??[]).filter(t=>t.shaderPreview).map(t=>[t.id,t.shaderPreview!])),project.tagEdits),[inspection,project.tagEdits]);
  const spartan=sourceSpartan(inspection),spawnModel=spartan?inspection?.modelMeshes?.[spartan.id]:undefined;
  const lightPoints=useMemo(()=>{
    if(!inspection||![5,6,7,13,609].includes(inspection.header.version))return [];
    const points:{id:string;point:Vec3;brighten:boolean;radius?:number}[]=[];
    for(const object of project.scene){
      if(!object.visible)continue;
      const linked=sourcePlacement(object);if(linked&&linked.sourceSha256!==inspection.sha256)continue;
      const asset=linked?ownedModels[forgeModelKey(linked)]?.mesh:object.kind==='Player spawn'?spawnModel:resolveObjectMesh(inspection,object.tagId,object.assetId,assetMeshes);
      if(object.assetId&&object.kind==='Workshop mesh'&&asset?.source==='obj'&&!linked){
        const detail=project.ceSceneryLods?.[object.assetId];
        const near=detail?assetMeshes[detail.nearAssetId]:undefined;
        if(detail&&!near)continue;
        const radius=ceSceneryLightingRadius(asset,object.scale,near);
        if(radius!==null)points.push({id:object.id,point:object.position,brighten:false,radius});
        continue;
      }
      const info=asset?.objectLighting;
      if(!info||!['vehi','bipd','weap','eqip','scen'].includes(info.tagClass))continue;
      const point=objectLightingPoint(asset,object);if(!point)continue;
      points.push({id:object.id,point,brighten:!!info.brighten,
        radius:info.tagClass==='scen'?info.radius*Math.max(...object.scale):undefined});
    }
    return points;
  },[inspection,project.scene,project.ceSceneryLods,ownedModels,spawnModel,assetMeshes]);
  const hasLightPoints=lightPoints.length>0;
  const lightMesh=hasLightPoints?inspection?.renderMesh:null;
  const lightIndexPending=useIncidentSurfaceIndex(lightMesh);
  const lightBitmaps=useMemo(()=>{
    if(!inspection||!hasLightPoints)return new Map<number,number>();
    return new Map(buildMaterialAudit(inspection,inspection.renderMesh).shaders.filter(s=>s.status==='resolved'&&s.bitmapTagId!==null).map(s=>[s.shaderTagId,s.bitmapTagId!]));
  },[inspection,hasLightPoints]);
  const probeAt=useCallback((location:Vec3)=>{
    const sample=sampleIncidentRadiosity(lightMesh,location);
    if(!sample||shaderMetadata[sample.shaderTagId]?.kind!=='environment')return null;
    // Sample the same verified replacement as the floor. Pending or refused
    // edits leave the displayed native bitmap in place.
    const bitmapTagId=appliedBaseBitmaps[sample.shaderTagId]??lightBitmaps.get(sample.shaderTagId);
    return bitmapTagId===undefined?null:{sample,bitmapTagId};
  },[lightMesh,lightBitmaps,shaderMetadata,appliedBaseBitmaps]);
  const localLightState=useNativeObjectLighting(project.id,project.source?.sha256===inspection?.sha256?inspection?.sha256:undefined,
    bitmapResourceSha256(project.source),inspection?.header.version,lightPoints,lightMesh&&!lightIndexPending?probeAt:null);
  const nativeLights=localLightState.lights;
  useEffect(()=>{
    if(!onObjectLighting||!selected)return;
    const report:ObjectLightingInspection={objectId:selected,message:''};
    const point=lightPoints.find(candidate=>candidate.id===selected);
    const probe=localLightState.samples?.get(selected);
    const sample=probe ?? (point&&lightMesh&&!lightIndexPending&&!localLightState.pending
      ? sampleIncidentRadiosity(lightMesh,point.point) : null);
    const lighting=nativeLights?.get(selected);
    if(!point)report.message='Baked object lighting is available for supported scenery, vehicles, bipeds, weapons and equipment with loaded models.';
    else if(lightIndexPending||(!lighting&&localLightState.pending))report.message='Reading baked lighting…';
    else if(!sample)report.message='No baked sample found beneath this placement. Check its position and the BSP’s baked lighting.';
    else {
      report.bspIndex=sample.bspIndex;
      report.page=sample.lightmapKey.split(':page')[1];
      report.shader=lookupTag(inspection?.tags,sample.shaderTagId)?.path;
      if(lighting){
        report.primary=lighting.primary;
        if(lighting.scenerySamples){
          report.message=lighting.scenerySamples===1?'Baked light from one point on the ground.':
            `Baked light averaged across ${lighting.scenerySamples} points on the ground.`;
          // Different corners may fall on different pages.
          if(lighting.scenerySamples>1)delete report.bspIndex;
        }else report.message='Baked lighting sampled from the map.';
      }else if(!probe){
        report.message='The sampled surface has no resolved environment bitmap. Check its shader and bitmap reference.';
      }else{
        report.message='Could not read the baked page or diffuse bitmap. Check the map’s connected bitmap resources.';
      }
    }
    onObjectLighting(report);
  },[onObjectLighting,selected,lightPoints,localLightState.samples,lightMesh,lightIndexPending,
    localLightState.pending,nativeLights,inspection]);
  const materialRevision = useMemo(() => ({}), [previewMesh, viewMode, inspection, shaderTextures,
    lightmapTextures, extraTextures, ownedModels, assetMeshes, nativeLights, sourceAppearance?.skyMesh]);
  useEffect(()=>{gl.domElement.dataset.gsOriginalMips=JSON.stringify(Object.entries(shaderTextures).map(([shader,texture])=>({shader:Number(shader),levels:texture.userData.originalMipLevels??0,generated:texture.generateMipmaps})));},[gl,shaderTextures]);
  useEffect(()=>{gl.domElement.dataset.gsOriginalCubeMips=JSON.stringify(Object.entries(extraTextures).filter(([,texture])=>texture instanceof THREE.CubeTexture).map(([key,texture])=>({key,bitmapTagId:texture.userData.sourceTagId,levels:texture.userData.originalMipLevels??0,generated:texture.generateMipmaps,rgbaBytes:texture.userData.rgbaBytes})));},[gl,extraTextures]);
  useEffect(()=>{gl.domElement.dataset.gsObjectLighting=JSON.stringify({probed:localLightState.probed,applied:nativeLights?.size??0,sourceSha256:inspection?.sha256??null,method:'native-centre-and-scenery-bounds',sceneryProbes:localLightState.sceneryProbes,pending:lightIndexPending||localLightState.pending,reason:localLightState.reason,milliseconds:localLightState.milliseconds,lights:localLightState.pending?[]:[...(nativeLights??[])].map(([id,value])=>({id,...value}))});},[gl,localLightState.probed,localLightState.sceneryProbes,nativeLights,inspection?.sha256,lightIndexPending,localLightState.pending,localLightState.reason,localLightState.milliseconds]);
  const dropBody=(object:SceneObject):DropBody=>{
    if(object.assetId&&assetMeshes[object.assetId]?.linkedCollisionBounds)
      return importedDropBody(project,object,assetMeshes[object.assetId]);
    const linked=sourcePlacement(object),view=linked?ownedModels[forgeModelKey(linked)]:undefined;
    const preview=object.assetId?assetMeshes[object.assetId]:view?.mesh??(object.tagId!==null?inspection?.modelMeshes?.[object.tagId]:undefined);
    const source=object.sourceModel?{projectId:object.sourceModel.projectId,sourceSha256:object.sourceModel.sourceSha256,tagId:object.sourceModel.tagId}:project.source&&object.tagId!==null?{projectId:project.id,sourceSha256:project.source.sha256,tagId:object.tagId}:undefined;
    return {id:object.id,name:object.name,preview,source,collision:object.assetId?preview:undefined,matrix:new THREE.Matrix4().compose(new THREE.Vector3(...object.position),new THREE.Quaternion().setFromEuler(new THREE.Euler(object.rotation[2],object.rotation[1],object.rotation[0],'ZYX')),new THREE.Vector3(...object.scale))};
  };
  const floorTerrain=useMemo(()=>resolveBspMesh(inspection,'collision',floorBsp),[inspection,floorBsp]);
  useEndToFloor({
    enabled: floorSnapEnabled && !transformLocked,
    revision: [project.scene, project.assets, inspection, floorTerrain, sourceScope, ownedModels, assetMeshes],
    projectId: project.id,
    selectionKey: chosen?.id ?? '',
    onAction: onFloorSnapAction,
    readGeometry: () => ({
      selected: chosen ? [dropBody(chosen)] : [],
      others: all.filter(object => object.id !== selected && object.kind !== 'Player spawn').map(dropBody),
      terrain: floorTerrain,
    }),
    onDrop: delta => {
      if (chosen) return onTransform({...chosen, position: [chosen.position[0], chosen.position[1], chosen.position[2] + delta]}, false, sourceScope);
    },
    onError: onSnapError,
  });
  const cameraStartId=startId||project.scene.find(o=>o.kind==='Player spawn')?.id;
  // Keep placed meshes mounted through tool, status and panel changes.
  // Event handlers still use the latest committed editor selection state.
  const selectionActions = useRef({setSelected,onAddSelection});
  useLayoutEffect(()=>{selectionActions.current={setSelected,onAddSelection};},[setSelected,onAddSelection]);
  const pickShader = !cinematic && !onAddSelection;
  // Shader datum IDs are local to a cache. Joined geometry keeps the source
  // identity of each material, but has no baked lightmap of its own.
  const baseMaterials = {shaderTextures, lightmapTextures, shaderMetadata, extraTextures};
  function bspAppearance(region: 'base'|'donor', materials: Partial<typeof baseMaterials> | undefined, joined = false) {
    return {
      wireframe: viewMode === 'wireframe',
      flatShading: viewMode === 'solid',
      materialLens: bspLens,
      onShaderClick: bspLens && !cinematic && onOpenTag ? (id: number) => onOpenTag(id, region) : undefined,
      ...(viewMode === 'render' && materials ? {
        shaderTextures: materials.shaderTextures,
        shaderMetadata: materials.shaderMetadata,
        extraTextures: materials.extraTextures,
        lightmapTextures: joined ? undefined : materials.lightmapTextures,
      } : {}),
    };
  }
  const placements = useMemo(() => all
    .filter((o) => o.id !== selected&&!(playerView&&o.id===cameraStartId&&o.kind==='Player spawn'))
    .map((o) => (
      <group
        key={o.id}
        userData={{assetSurface:true,sceneObjectId:o.id,viewportDrawCategory:o.kind==="Scenery"?"scenery":"objects"}}
        position={o.position}
        rotation={[o.rotation[2], o.rotation[1], o.rotation[0], 'ZYX']}
        scale={o.scale}
        onClick={(e) => {
          if(e.button!==0||e.delta>5)return;
          e.stopPropagation();
          const {setSelected,onAddSelection}=selectionActions.current;
          if (onAddSelection && (e.shiftKey || e.ctrlKey || e.metaKey)) onAddSelection(o.id);
          else setSelected(o.id);
        }}
      >
        <SceneObjectVisual
          inspection={inspection} assetMeshes={assetMeshes} ownedModels={ownedModels} spawnModel={spawnModel}
          shaderMetadata={shaderMetadata} extraTextures={extraTextures}
          object={o} localLighting={nativeLights?.get(o.id)}
          onShaderClick={pickShader ? shader => selectionActions.current.setSelected(o.id,shader,true) : undefined}
          greenScreen={greenScreen}
          selected={selectedObjectIds.has(o.id)}
          size={markerSize}
          wireframe={viewMode === 'wireframe'}
          shaderTextures={viewMode==='render'?shaderTextures:EMPTY_SHADER_TEXTURES}
        />
      </group>
    )),
    [all,selected,playerView,cameraStartId,inspection,assetMeshes,ownedModels,spawnModel,
     shaderMetadata,extraTextures,nativeLights,pickShader,greenScreen,selectedObjectIds,
     markerSize,viewMode,shaderTextures]);
  return (
    <>
      <ViewportTelemetry/>
      <NativeObjectShadows terrain={previewMesh} enabled={viewMode==='render'&&!greenScreen&&!joinedPreview&&!assembly}/>
      <SpatialAudioListener mapId={project.id}/>
      {!cinematic&&<SceneEffects settings={bspLens?undefined:project.renderFeatures} materialRevision={inspection && viewMode==='render' ? materialRevision : undefined}/>}
      {ortho ? (
        <OrthographicCamera
          makeDefault
          userData={{gsEditorCamera:true}}
          position={[10, -10, 10]}
          near={0.01}
          far={100000}
          up={[0, 0, 1]}
          zoom={30}
        />
      ) : (
        <PerspectiveCamera
          makeDefault
          userData={{gsEditorCamera:true}}
          position={[10, -10, 10]}
          near={0.05}
          far={100000}
          up={[0, 0, 1]}
          fov={55}
        />
      )}
      {cameraSkyRegion&&<CameraSky key={cameraSkyRegion.key} region={cameraSkyRegion} onChange={onCameraSky}/>}
      <SceneEnvironment greenScreen={greenScreen} value={environment} maximumFogDensity={project.worldEnvironment?1:sourceAppearance?.fogMaximumDensity??1} overrideLighting={!!project.worldEnvironment} sourceObjectLighting={!!sourceAppearance?.environment}/>
      {!greenScreen&&sourceAppearance?.skyMesh&&viewMode==='render'&&<SkyGeometry data={sourceAppearance.skyMesh} shaderTextures={shaderTextures} shaderMetadata={shaderMetadata} extraTextures={extraTextures}/>}
      {grid && !cinematic && (
        <gridHelper
          userData={{viewportDrawCategory:"debug"}}
          args={[200, 100, '#354854', '#1b2b35']}
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, 0, -0.02]}
        />
      )}
      <group position={mapTranslation} name="compiled-world-preview">
      {(!joinedPreview || joinedPreview.retainsBase)&&previewMesh?.positions.length ? (
        <group userData={{assetSurface:true,lootSurface:true,immersiveBspSurface:true,viewportDrawCategory:"terrain"}}>
        <Mesh
          data={previewMesh}
          batchBsp
          greenScreen={greenScreen}
          {...bspAppearance('base', baseMaterials)}
          color={viewMode === 'collision' ? '#526e79' : '#8c9292'}
          onSurfaceClick={!cinematic&&inspection&&previewMesh&&onPickSurface&&pickTarget!=='donor'?(triangle,point,additive)=>{const pick=nativeEdgePick(previewMesh,inspection.sha256,triangle,point);if(pick)onPickSurface(pick,additive);}:undefined}
        />
        </group>
      ) : null}
      {(!joinedPreview || joinedPreview.retainsBase)&&!greenScreen&&viewMode==='render'&&previewMesh&&!!inspection?.decals?.length&&<MapDecals mesh={previewMesh} decals={inspection.decals} textures={extraTextures} lightmaps={lightmapTextures}/>}
      {assembly&&assemblyPlan&&!assemblyPlan.rebuildNativeConnector&&(()=>{
        const plan=assemblyPlan,source=assembly.open,identity={sourceProjectId:source.project.id,sourceSha256:source.inspection!.sha256,tagId:assembly.surfaces[0].tagId},view=ownedModels[forgeModelKey(identity)];
        const terrain = viewMode === 'collision'
          ? resolveBspMesh(source.inspection, 'collision', plan.donorBspIndex)
          : assembly.terrain;
        const anchor=routePoints?.[0];
        const position=anchor&&draggedDonor?plan.translation.map((axis,i)=>axis+draggedDonor[i]-anchor[i]) as Vec3:plan.translation;
        return <group name="gs-assembly-donor" userData={{assetSurface:true}} position={position} rotation={[0,0,plan.yawDegrees*Math.PI/180]}>
          {(!joinedPreview||joinedPreview.retainsDonor)&&terrain&&<group userData={{viewportDrawCategory:"terrain"}}>
            <Mesh greenScreen={greenScreen} data={terrain} {...bspAppearance('donor', view)}
              onSurfaceClick={!cinematic&&onPickSurface&&pickTarget==='donor'?(triangle,point)=>{
                const pick=nativeEdgePick(terrain,source.inspection!.sha256,triangle,donorPoint(point,plan,true));
                if(pick)onPickSurface(pick,false);
              }:!cinematic&&!pickTarget&&onSelectDonor?(_triangle,point)=>onSelectDonor(point):undefined}/>
          </group>}
          {(!joinedPreview||joinedPreview.retainsDonor)&&!greenScreen&&viewMode==='render'&&source.inspection?.decals?.length&&<MapDecals mesh={assembly.terrain} decals={source.inspection.decals} textures={view?.extraTextures??{}} lightmaps={view?.lightmapTextures??{}}/>}
          {assembly.placements.map(object=>{const model=object.tagId===null?undefined:ownedModels[forgeModelKey({...identity,tagId:object.tagId})];return <group key={object.id} userData={{viewportDrawCategory:object.kind==="Scenery"?"scenery":"objects"}}
            onClick={onSelectDonor&&!pickTarget&&!fly&&!cinematic&&!cameraLocked ? event=>{
              if(event.button!==0||event.delta>5||event.altKey)return;
              event.stopPropagation();
              onSelectDonor(event.point.toArray() as Vec3);
            }:undefined} position={object.position} rotation={[object.rotation[2],object.rotation[1],object.rotation[0],'ZYX']} scale={object.scale}><ObjectVisual greenScreen={greenScreen} object={object} asset={model?.mesh??(object.tagId===null?undefined:source.inspection?.modelMeshes?.[object.tagId])} selected={false} size={markerSize} wireframe={viewMode==='wireframe'} shaderTextures={viewMode==='render'?model?.shaderTextures:EMPTY_SHADER_TEXTURES} shaderMetadata={model?.shaderMetadata} extraTextures={model?.extraTextures}/></group>;})}
        </group>;
      })()}
      {joinedPreview&&assembly&&joinedPreview.surfaces.map(surface=>{
        const donor=surface.source===1, source=assembly.open;
        const materials=donor ? ownedModels[forgeModelKey({sourceProjectId:source.project.id,
          sourceSha256:source.inspection!.sha256,tagId:assembly.surfaces[0].tagId})] : baseMaterials;
        return <group key={surface.source} name="gs-joined-source" userData={{assetSurface:true,viewportDrawCategory:"terrain"}}>
          <Mesh data={surface.mesh} greenScreen={greenScreen}
            {...bspAppearance(donor ? 'donor' : 'base', materials, true)}
            onSurfaceClick={donor&&!cinematic&&!pickTarget&&onSelectDonor?(_triangle,point)=>onSelectDonor(point):undefined}/>
        </group>;
      })}
      {/* A material pick must reach the surface beneath an interactive route label. */}
      {!bspLens && !draggedDonor && !fly && !cinematic && !pickTarget && tunnelDimensions?.map(({route, ...props}) =>
        <TunnelDimensions key={route} {...props}/>)}
      {!bspLens && routePoints && onRoutePoint && onSelectRoutePoint && !cinematic && !pickTarget &&
        <BspRouteGizmo key={routeKey} points={routePoints} selected={routePointSelection} onSelect={onSelectRoutePoint} snap={snap} enabled={!fly && !cameraLocked} gradeLimit={routeGradeLimit} routeWidth={routeWidth} fixedEnds={routeFixedEnds}
          donor={moveDonor||movePassage} movingPath={routeMovingPath} squareLabel={movePassage?"Drag passage square":undefined} onPointPreview={moveDonor?setDraggedDonor:undefined}
          onChange={onRoutePoint} onDrag={moving=>moving ? onSceneDragStart?.() : onSceneDragEnd?.()} />}
      {routeFailure && !cinematic && <mesh userData={{viewportDrawCategory:"debug"}} position={routeFailure} renderOrder={1003} raycast={() => null}>
        <sphereGeometry args={[0.35, 12, 8]} /><meshBasicMaterial color="#ff617a" depthTest={false} />
      </mesh>}
      {!cinematic && joinedPreview?.terrainStartIssues?.map(issue => <Line
        userData={{viewportDrawCategory:"debug"}} key={"buried-spawn-" + issue.imported + "-" + issue.index}
        points={[issue.position, [issue.position[0], issue.position[1], issue.floorHeight + 0.3]]}
        color="#ff617a" raycast={() => null} lineWidth={5} depthTest={false} renderOrder={1002} />)}
      {!cinematic && joinedPreview?.terrainSceneryIssues?.map(issue => <Line
        userData={{viewportDrawCategory:"debug"}} key={"unsupported-scenery-" + issue.imported + "-" + issue.id}
        points={[issue.position, [issue.position[0], issue.position[1], issue.floorHeight ?? issue.position[2] - 1]]}
        color="#ffae64" raycast={() => null} lineWidth={4} depthTest={false} renderOrder={1002} />)}
      {!cinematic && joinedPreview?.sourcePreflight && (() => {
        const {examples, lightingExamples, facingExamples = []} = joinedPreview.sourcePreflight;
        const outline = (vertices: [Vec3, Vec3, Vec3], color: string, key: string) =>
          <Line userData={{viewportDrawCategory:"debug"}} key={key} points={[...vertices, vertices[0]]} color={color}
            raycast={() => null} lineWidth={3} depthTest={false} renderOrder={1000} />;
        return <>
          {facingExamples.map(issue => outline(issue.vertices, '#e798ff', `facing-${issue.triangle}`))}
          {lightingExamples.map(issue => outline(issue.vertices, '#ffe280', `lighting-${issue.triangle}`))}
          {examples.map(issue => outline(issue.vertices, '#ff617a', `blocked-${issue.triangle}`))}
          {examples.flatMap(issue => issue.overlappingVertices
            ? [outline(issue.overlappingVertices, '#ff9e68', `overlap-${issue.triangle}`)]
            : [])}
        </>;
      })()}
      {surfacePicks.map((pick, index) => {
        const plan = project.bspAssembly;
        const donor = plan?.donorSource.sha256 === pick.sourceHash;
        const part = pickTarget ? 'edge' : surfaceMode;
        const ids = !donor && viewMode !== 'collision' && previewMesh && part ? pickedBspVertices(pick,part) : [];
        const transform = (point:Vec3) => donor && plan ? donorPoint(point,plan) : point;
        const selected = ids.length && previewMesh ? ids.map(id => bspVertexPoint(previewMesh,id))
          : part === 'face' ? pick.faceVertices
          : part === 'vertex' && pick.faceVertices ? pickedBspVertices(pick,'vertex').map(id => pick.faceVertices![pick.vertexIds!.indexOf(id)])
          : pick.edge?.vertices.map(transform);
        if (!selected?.length) return null;
        const key = [pick.sourceHash, pick.bspIndex, pick.triangle, index].join(':');
        if (selected.length === 1) {
          // The gizmo already marks its pivot. Keep dots for other selected vertices.
          if (surfaceMovePivot && selected[0].every((value, axis) => value === surfaceMovePivot[axis])) return null;
          return <mesh userData={{viewportDrawCategory:"selection"}} key={key} position={selected[0]} renderOrder={1000} raycast={()=>{}}>
            <sphereGeometry args={[.11,10,8]} /><meshBasicMaterial color="#ffe280" depthTest={false} depthWrite={false}/>
          </mesh>;
        }
        return <Line userData={{viewportDrawCategory:"selection"}} key={key} points={part === 'face' ? [...selected,selected[0]] : selected}
          color="#ffe280" lineWidth={4} depthTest={false} renderOrder={1000} raycast={()=>null}/>;
      })}
      {onMoveSurface && surfaceMovePivot &&
        <BspRouteGizmo key={surfaceMoveKey} points={[surfaceMovePivot]} selected={0} snap={snap}
          enabled={!fly&&!cameraLocked&&!externalCameraAuthority}
          onDrag={moving=>moving ? onSceneDragStart?.() : onSceneDragEnd?.()}
          onChange={(_,point)=>onMoveSurface(point.map((axis,i)=>axis-surfaceMovePivot[i]) as Vec3)}/>}
      {placements}
      {chosen?.visible && (
        <>
          <group userData={{assetSurface:true,sceneObjectId:chosen.id,viewportDrawCategory:chosen.kind==="Scenery"?"scenery":"objects"}} ref={group} position={chosen.position} rotation={[chosen.rotation[2],chosen.rotation[1],chosen.rotation[0],'ZYX']} scale={chosen.scale} onClick={event=>{if(event.button!==0||event.delta>5)return;event.stopPropagation();if(onAddSelection&&(event.shiftKey||event.ctrlKey||event.metaKey))onAddSelection(chosen.id);else setSelected(chosen.id);}}>
            {selectedCollision&&<CollisionOverlay shape={selectedCollision}/>}
            <SceneObjectVisual greenScreen={greenScreen} inspection={inspection} assetMeshes={assetMeshes} ownedModels={ownedModels} spawnModel={spawnModel} shaderMetadata={shaderMetadata} extraTextures={extraTextures} object={chosen} localLighting={nativeLights?.get(chosen.id)}
              onShaderClick={cinematic || onAddSelection ? undefined : shader => setSelected(chosen.id,shader,true)}
              selected size={markerSize} wireframe={viewMode==='wireframe'} shaderTextures={viewMode==='render'?shaderTextures:EMPTY_SHADER_TEXTURES}/>
          </group>
        <TransformControls
          object={group as MutableRefObject<THREE.Group>}
          mode={mode}
          enabled={!fly&&!cameraLocked&&!transformLocked&&!routePoints}
          showX={mode!=='rotate'||!yawOnly} showY={mode!=='rotate'||!yawOnly} showZ
          space={mode === 'translate' ? 'world' : 'local'}
          translationSnap={snap ? 0.5 : null}
          rotationSnap={snap ? Math.PI / 12 : null}
          scaleSnap={snap ? 0.1 : null}
          onMouseDown={()=>{
            viewportTransform.current=true;
            sourceDragScope.current=sourceScope;
            dragSelection.current={id:chosen.id,ids:groupSelection};
            onSceneDragStart?.();
          }}
          onMouseUp={() => {
            viewportTransform.current=false;
            if (group.current) {
              const g = group.current;
              const unchanged = g.position.distanceTo(new THREE.Vector3(...chosen.position)) < 1e-6
                && g.scale.distanceTo(new THREE.Vector3(...chosen.scale)) < 1e-6
                && g.quaternion.angleTo(new THREE.Quaternion().setFromEuler(new THREE.Euler(chosen.rotation[2], chosen.rotation[1], chosen.rotation[0], 'ZYX'))) < 1e-6;
              if (unchanged) {onSceneDragEnd?.();return;}
              const start=dragSelection.current;
              const accepted=start?.id===chosen.id&&start.ids===groupSelection&&!transformLocked&&onTransform({
                ...chosen,
                position: g.position.toArray() as Vec3,
                rotation: [g.rotation.z, g.rotation.y, g.rotation.x],
                scale: g.scale.toArray() as Vec3,
              },altDrag.current,sourceDragScope.current);
              if(accepted===false){
                g.position.set(...chosen.position);
                g.rotation.set(chosen.rotation[2],chosen.rotation[1],chosen.rotation[0],'ZYX');
                g.scale.set(...chosen.scale);
              }
            }
            onSceneDragEnd?.();
          }}
        />
        </>
      )}
      </group>
      {cameraLocked ? null : cinematic ? <RightMouseFly speed={15}/> : fly ? (
        <RightMouseFly speed={15} />
      ) : (
        <OrbitControls makeDefault enablePan mouseButtons={{LEFT:THREE.MOUSE.ROTATE,MIDDLE:THREE.MOUSE.PAN,RIGHT:undefined}} enableDamping dampingFactor={0.1} />
      )}
      {!cameraLocked&&!cinematic&&!fly && <RightMouseFly speed={15} />}
      {!externalCameraAuthority&&<FrameCamera
        mesh={previewMesh ?? Object.values(assetMeshes)[0] ?? null}
        objects={project.scene}
        frame={frame}
        playerView={playerView} startId={startId} director={cinematic} sessionId={project.id}
        focus={chosen} focusMesh={object=>{
          const source=sourcePlacement(object);
          return source ? ownedModels[forgeModelKey(source)]?.mesh
            : object.kind==='Player spawn' ? spawnModel
            : resolveObjectMesh(inspection, object.tagId, object.assetId, assetMeshes);
        }} additionalBounds={additionalBounds} focusBounds={focusBounds} bspPoint={moveDonor?routePoints?.[0]:undefined}
      />}
    </>
  );
}
function PlayerStartFields({group,apply}:{
  group:NonNullable<ReturnType<typeof nativeStartGroup>>;
  apply:(change:Parameters<typeof editStartGroup>[2])=>void;
}) {
  const [modes,setModes]=useState<string[]>(['allGames']);
  const multi=group.count>1;
  const standard=group.team===0||group.team===1;
  return <fieldset className="forge-pickup-modes" style={{minWidth:0,display:'grid',gap:'var(--gs-ui-gap)'}}>
    <legend>{multi?'Selected player starts':'Player start'}</legend>
    {multi&&<small>Changes affect all {group.count} selected starts.</small>}
    <label>Spawn team
      <select aria-label="Spawn team" value={standard?String(group.team):''}
        onChange={event=>apply({team:Number(event.target.value)})}>
        {!standard&&<option value="" disabled>{group.team===null?'Mixed teams':'Original team '+group.team}</option>}
        <option value="0">Red</option>
        <option value="1">Blue</option>
      </select>
    </label>
    {group.lostCoverage.length>0&&<div role="status">
      {group.lostCoverage.map(({team,modes})=><div key={team}>{team} lost its last standard start for {modes.join(', ')}.</div>)}
      Assign another start to that team and enable the missing modes before team play.
    </div>}
    <span className="section-label">Player start game modes</span>
    {!group.modes&&<small>Current filters vary or use custom modes. Apply to replace them.</small>}
    <PickupModeChoices gameModes={group.modes??modes}
      onChange={next=>group.modes?apply({modes:next}):setModes(next)}/>
    {!group.modes&&<button type="button" onClick={()=>apply({modes})}>Apply game modes</button>}
    <button type="button" disabled={!group.changed} onClick={()=>apply('reset')}>
      {multi?'Reset selected player starts':'Reset player start'}
    </button>
  </fieldset>;
}

function SelectedPickupFields({group,apply}:{
  group:NonNullable<ReturnType<typeof nativePickupGroup>>;
  apply:(change:Parameters<typeof editPickupGroup>[2])=>void;
}) {
  const [delay,setDelay]=useState(30);
  const [modes,setModes]=useState<string[]>(['allGames']);
  const mixedDelay=group.respawnSeconds===null||group.respawnSeconds<0||group.respawnSeconds>3600;
  const mixedModes=group.pickupModes===null;
  return <fieldset className="forge-pickup-modes" style={{minWidth:0,display:'grid',gap:'var(--gs-ui-gap)'}}>
    <legend>Selected pickups</legend>
    <p className="subtle">Changes affect all {group.count} selected item spawns.</p>
    {mixedDelay&&<small>Current delays vary or use a custom value. Apply to replace them.</small>}
    <label>Respawn (seconds) · 0 uses the default
      <NumberField label="Selected pickup respawn (seconds)" min={0} max={3600} step={1}
        value={mixedDelay?delay:group.respawnSeconds!}
        validate={value=>Number.isInteger(value)?'':'Enter whole seconds.'}
        onCommit={respawnSeconds=>mixedDelay?setDelay(respawnSeconds):apply({respawnSeconds})}/>
    </label>
    {mixedDelay&&<button type="button" onClick={event=>{
      const invalid=event.currentTarget.closest('fieldset')?.querySelector<HTMLInputElement>('input[type="number"][aria-invalid="true"]');
      if(invalid)invalid.focus();
      else apply({respawnSeconds:delay});
    }}>Apply delay</button>}
    <label><input type="checkbox" aria-label="Float above ground" checked={group.levitate===true}
      ref={node=>{if(node)node.indeterminate=group.levitate===null;}}
      onChange={event=>apply({levitate:event.target.checked})}/> Float above ground{group.levitate===null?' · Mixed':''}</label>
    <span className="section-label">Pickup game modes</span>
    {mixedModes&&<small>Current modes vary or use a custom filter. Apply to replace them.</small>}
    <PickupModeChoices gameModes={group.pickupModes??modes}
      onChange={pickupModes=>mixedModes?setModes(pickupModes):apply({pickupModes})}/>
    {mixedModes&&<button type="button" onClick={()=>apply({pickupModes:modes})}>Apply game modes</button>}
    <button type="button" disabled={!group.changed} onClick={()=>apply('reset')}>Reset selected pickups</button>
  </fieldset>;
}

function TranslationFields({ action, value, onApply }: {
  action: string;
  value?: Vec3 | null;
  onApply: (offset: Vec3) => boolean;
}) {
  const [offset, setOffset] = useState<Vec3>(value ?? [0, 0, 0]);
  useEffect(() => {setOffset(value ?? [0, 0, 0]);}, [value]);
  return <div className="transform-field">
    <div className="vector-inputs">
      {(["X", "Y", "Z"] as const).map((axis, index) => <div key={axis}>
        <span>{axis}</span>
        <NumberField label={"Offset " + axis} value={offset[index]} min={-1500} max={1500} step={0.1}
          onCommit={next => setOffset(current => replaceVector(current, index, next))} />
      </div>)}
    </div>
    <div className="inspector-actions">
      <button type="button" disabled={offset.every((axis, index) => axis === (value?.[index] ?? 0))}
        onClick={() => {if (onApply(offset) && value === undefined) setOffset([0, 0, 0]);}}>{action}</button>
    </div>
  </div>;
}

export default function World({
  project,
  inspection,
  assetMeshes,
  edit,
  notify,
  onOpenTag,
  onDetachTags,
  onSelectMap,
  onReviewAiStart,
  nativeSourceDirty = false,
  savedSourceModifiedAt,
  nativeSourceEpoch = 0,
  onReviewCamera,
  onReviewTrigger,
  onReviewDevice,
  onBipedAnimations,
  onReviewCommand,
  onResourcesConnected,
  onBeforeResources,
  onBakeBuild,
  onBakeLighting,
  selectedId,
  onSelectObject,
  viewportChildren,
  onSceneDragStart,
  onSceneDragEnd,
  cinematic = false,
  greenScreen = false,
  cameraLocked = false,
  externalCameraAuthority = false,
  immersiveWritable = false,
  onImmersiveHistory,
  onImmersiveWorkspace,
  onImmersiveBuild,
  onSetupForerunner,
  activeJob,
  onImmersivePlaytest,
  library,
}: {
  project: Project;
  inspection: MapInspection | null;
  assetMeshes: Record<string, MeshData>;
  edit: (p: Project, description: string) => boolean | void;
  notify: (m: string) => void;
  onOpenTag?: (tagId: number, sourceProjectId?: string) => void;
  onDetachTags?: (sourceProjectId:string,tagId:number,anchor?:import('../detachedPanels').PanelDragAnchor)=>Promise<boolean>;
  onSelectMap?: (id:string)=>void;
  onReviewAiStart?:()=>void;
  nativeSourceDirty?:boolean;
  savedSourceModifiedAt?:string;
  nativeSourceEpoch?:number;
  onReviewCamera?:()=>void;
  onReviewTrigger?:()=>void;
  onReviewDevice?:()=>void;
  onBipedAnimations?:(tagId:number)=>void;
  onReviewCommand?:()=>void;
  onResourcesConnected?: (open: OpenProject) => Promise<void>;
  onBeforeResources?: (persist?:boolean) => Promise<void>;
  onBakeBuild?:()=>Promise<void>;
  onBakeLighting?:(projectId:string,lighting:import('../environment').NativeLighting)=>Promise<void>;
  selectedId?: string | null;
  onSelectObject?: (id: string | null) => void;
  viewportChildren?: React.ReactNode;
  onSceneDragStart?: () => void;
  onSceneDragEnd?: () => void;
  cinematic?: boolean;
  greenScreen?: boolean;
  cameraLocked?: boolean;
  externalCameraAuthority?: boolean;
  immersiveWritable?: boolean;
  onImmersiveHistory?: (kind:'undo'|'redo')=>void;
  onImmersiveWorkspace?:(workspace:import('../types').Workspace)=>void;
  onImmersiveBuild?:()=>void;
  onSetupForerunner?:()=>void;
  activeJob?:string|null;
  onImmersivePlaytest?:ImmersivePlaytest;
  library?: ViewportLibraryControls;
}) {
  const [localSelected,setLocalSelected]=useMapState<string|null>(project.id,'world.selection',null);
  const [groupSelection,setGroupSelection]=useMapState<string[]>(project.id,'world.marqueeSelection',()=>[]);
  const suppressMarqueeClick=useRef(0);
  const [selectedLevel, setSelectedLevel] = useState<number | null>(null);
  const [mapDrag, setMapDrag] = useState<{project: Project; offset: Vec3} | null>(null);
  const mapDragSource = useRef<Project | null>(null);
  const [boxBspParts, setBoxBspParts] = useState(false);
  const [terrainBitmapField, setTerrainBitmapField] = useState<string | null>(null);
  const [surfaceSelection,setSurfaceSelection]=useMapState<NativeSurfaceSelection>(project.id,'world.surface-selection',()=>null);
  const [surfaceMode, setSurfaceMode]=useMapState<'face'|'edge'|'vertex'>(project.id,'world.surface-mode','edge');
  const [pickTarget,setPickTarget]=useMapState<'base'|'donor'|null>(project.id,'bsp.edgeTarget',null);
  const [pickingLanding, setPickingLanding] = useMapState<'connector'|'ridge'|null>(project.id, 'bsp.pickingLanding', null);
  const activity=useWorkspaceActivity();
  const beginAssetImport=useAssetImportGuard(project.id,activity.active);
  const [tagRequest,setTagRequest]=useMapState<number|null>(project.id,'viewport.tags.request',null);
  const [tagSource,setTagSource]=useMapState(project.id,'viewport.tags.source',project.id);
  const [assemblyPick,setAssemblyPick]=useMapState<SourceTagIdentity|null>(project.id,'viewport.tags.assembly',()=>null);
  const [tagRevision,setTagRevision]=useState(0);
  const [requestedMaterial, setRequestedMaterial] = useState<number>();
  const revealPanel=useRevealWorkspacePanel();
  const outlinerOpen=useWorkspacePanelOpen('objects');
  // The active workspace supplies the panel layout. Preserve the last open
  // outliner only while its own editor is warm, including its marker meshes.
  const warmOutliner=useRef(false);
  useLayoutEffect(()=>{
    if(activity.active||!activity.graphicsResident)warmOutliner.current=outlinerOpen;
  },[activity.active,activity.graphicsResident,outlinerOpen]);
  const keepOutliner=activity.active?outlinerOpen:activity.graphicsResident&&warmOutliner.current;
  const inspector = useLevelInspector(project.id);
  const aiPanelOpen=useWorkspacePanelOpen('ai-encounters');
  const [encounterPick,setEncounterPick]=useState<((point:Vec3)=>void)|null>(null);
  const [encounterMarkers,setEncounterMarkers]=useState<Vec3[]>([]);
  useEffect(()=>{if(!aiPanelOpen){setEncounterPick(null);setEncounterMarkers([]);}},[aiPanelOpen]);
  const showAiPanel=!cinematic&&native&&!!project.source&&project.builds.some(build=>build.status==='validated'&&['mcc-cea','gbx-custom'].includes(build.target));
  const selectionShader = useRef<{id:string;shader:number}|null>(null);
  const openObjectTag=(tagId:number|null,sourceId=project.id,shaderId?:number,reveal=true)=>{
    const source=sourceId===project.id?inspection:library?.documents.find(document=>document.id===sourceId)?.inspection;
    if(tagId!==null&&source&&!source.tags.some(tag=>tag.id===tagId))return;
    if(assemblyPick)setAssemblyPick(null);
    setTagSource(sourceId);
    setRequestedMaterial(shaderId);
    setTagRequest(tagId);setTagRevision(value=>value+1);
    if (reveal) inspector.show('tag');
  };
  const [xrControl,setXrControl]=useState<ImmersiveControl|null>(null);
  const [xrAvailability,setXrAvailability]=useState<'checking'|'unsupported'|'disconnected'|'ready'|'error'>('checking');
  const [xrProbe,setXrProbe]=useState(0);
  const [xrOpening,setXrOpening]=useState(false);
  const [xrTesting,setXrTesting]=useState(false);
  const [xrError,setXrError]=useState('');
  const xrAvailable=xrAvailability==='ready';
  const [xrActive,setXrActive]=useState(false);
  const scopedXr=!!library&&!!onImmersiveHistory&&!cinematic&&!onSelectObject;
  useEffect(()=>{
    const xr=navigator.xr;
    if(!scopedXr)return;
    if(!xr){setXrAvailability('unsupported');return;}
    let revision=0;
    const check=()=>{
      const token=++revision;
      setXrAvailability('checking');
      void xr.isSessionSupported('immersive-vr').then(
        ready=>{if(token===revision)setXrAvailability(ready?'ready':'disconnected');},
        ()=>{if(token===revision)setXrAvailability('error');},
      );
    };
    check();xr.addEventListener('devicechange',check);
    return()=>{revision++;xr.removeEventListener('devicechange',check);};
  },[scopedXr,xrProbe]);
  const [,setZoneSelection]=useMapState<string|null>(project.id,'visibility.selected',null);
  const selected=selectedId!==undefined?selectedId:localSelected;
  const [inspectObjectLighting,setInspectObjectLighting]=useState(false);
  const [objectLighting,setObjectLighting]=useState<ObjectLightingInspection|null>(null);
  useEffect(()=>{
    if(!selected||cinematic){
      setInspectObjectLighting(false);
      setObjectLighting(null);
    }
  },[selected,cinematic]);
  const [nativeDevice,setNativeDevice]=useMapState<NativeDeviceView|null>(project.id,NATIVE_DEVICE_VIEW,()=>null);
  const [openingPlacement,setOpeningPlacement]=useState(false);
  const [verifiedDevice,setVerifiedDevice]=useState('');const nativeDeviceLatest=useRef(nativeDevice);nativeDeviceLatest.current=nativeDevice;
  const nativeDeviceIdentity=!cinematic&&nativeDevice?.active?deviceIdentity(nativeDevice):'';
  const nativeDeviceReady=!!nativeDeviceIdentity&&nativeDeviceIdentity===verifiedDevice&&project.builds.some(build=>build.id===nativeDevice?.buildId&&build.status==='validated');
  const sourceDevice=nativeDeviceReady&&nativeDevice?deviceSceneObject(nativeDevice,project,inspection):null;
  const [forgeLivePreview,setForgeLivePreview]=useState<ForgeLivePreview|null>(null);
  const renderProject=useMemo(()=>{
    if(!sourceDevice&&!forgeLivePreview)return project;
    return {...project,scene:project.scene.map(object=>{
      if(object.id===sourceDevice?.id)return sourceDevice;
      if(object.id===forgeLivePreview?.objectId){
        return {...object,position:forgeLivePreview.position,rotation:forgeLivePreview.rotation};
      }
      return object;
    })};
  },[project,sourceDevice,forgeLivePreview]);
  const nativeSourceScope=!cinematic&&nativeDevice?.active?deviceScope(nativeDevice):undefined;
  useEffect(()=>{let live=true;setVerifiedDevice('');if(!nativeDeviceIdentity||!nativeDevice||!native)return;const requested=nativeDevice;void call<NativeTagContext>('native_tag_context',{projectId:project.id}).then(context=>{if(!live)return;if(deviceMatches(requested,context)&&deviceSceneObject(requested,project,inspection))setVerifiedDevice(nativeDeviceIdentity);else{setNativeDevice(null);setLocalSelected(null);notify('Native device source/instance changed. Refresh source controls or rebuild/reopen its compiled map.');}}).catch(error=>{if(live){setNativeDevice(null);setLocalSelected(null);notify('Native device could not verify its source: '+String(error));}});return()=>{live=false;};},[nativeDeviceIdentity,project.id]);
  const keepTagReview = useRef(false);
  useEffect(() => {
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{projectId:string; reviewedTagId?:number|null}>).detail;
      if (detail?.projectId !== project.id) return;
      if (nativeDeviceLatest.current?.active) {
        // Invalidate the old placement, but leave the accepted tag open for review and restore.
        keepTagReview.current = inspector.view === 'tag' && tagSource === project.id &&
          detail.reviewedTagId != null && detail.reviewedTagId === readMapSession(project.id,'viewport.tags.selected',tagRequest);
        setLocalSelected(null);
      }
      setNativeDevice(null);
    };
    window.addEventListener('guilty-spark-native-source-changed',changed);
    return () => window.removeEventListener('guilty-spark-native-source-changed',changed);
  },[project.id, inspector.view, tagRequest, tagSource]);
  const [nativeVolume,setNativeVolume]=useMapState<NativeVolumeView|null>(project.id,NATIVE_VOLUME_VIEW,()=>null);
  const [nativeCamera,setNativeCamera]=useMapState<NativeCameraView|null>(project.id,NATIVE_CAMERA_VIEW,()=>null);
  const [nativeAiStart,setNativeAiStart]=useMapState<NativeAiStartView|null>(project.id,NATIVE_AI_START_VIEW,()=>null);
  const [nativeCommand,setNativeCommand]=useMapState<NativeCommandDraft|null>(project.id,NATIVE_COMMAND_VIEW,()=>null);
  const applySelection=(id:string|null, shaderId?:number, showPanel = false)=>{
    setSelectedLevel(null);
    setGroupSelection([]);
    if(id)setNativeCommand(value=>value?.active?{...value,active:false}:value);
    if(id!==null&&nativeDevice?.active&&id!==deviceObjectId(nativeDevice.original))setNativeDevice({...nativeDevice,active:false});
    if(id){
      setNativeVolume(value=>value?.active?{...value,active:false}:value);
      setNativeAiStart(value=>value?.active?{...value,active:false}:value);
      setZoneSelection(null);
    }
    selectionShader.current=id&&shaderId!==undefined?{id,shader:shaderId}:null;
    setSurfaceSelection(null);
    setTerrainBitmapField(null);
    setLocalSelected(id);
    if(showPanel&&!cinematic&&selectedId===undefined){
      const object=project.scene.find(row=>row.id===id);
      if(object?.sourceModel)openObjectTag(object.sourceModel.tagId,object.sourceModel.projectId,shaderId);
      else if(object?.tagId!=null)openObjectTag(object.tagId,project.id,shaderId);
    }
    onSelectObject?.(id);
  };
  const setSelected=(id:string|null, shaderId?:number, showPanel = false)=>{
    if(placingLoot||performance.now()<suppressMarqueeClick.current)return;
    applySelection(id,shaderId,showPanel);
  };
  const tagDocument=library?.documents.find(document=>document.id===tagSource);
  const tagContext=assemblyPick?null:tagSource===project.id?{project,inspection}:tagDocument?.history.current?{project:tagDocument.history.current,inspection:tagDocument.inspection}:null;
  const librarySources = useAssetLibrarySources(library?.documents ?? []);
  const catalogFor = useMemo(createViewportCatalog, []);
  const catalog = useMemo(() => catalogFor(librarySources), [catalogFor,librarySources]);
  const placementFailures = useAssetPlacementFailures(project.id);
  const [xrLibraryQuery,setXrLibraryQuery]=useMapState(project.id,'viewport.library.query','',xrActive||xrOpening);
  const [xrLibrarySource,setXrLibrarySource]=useMapState(project.id,'viewport.library.source','all',xrActive||xrOpening);
  const [xrLibraryKind,setXrLibraryKind]=useMapState(project.id,'viewport.library.kind','all',xrActive||xrOpening);
  const xrAssets=useMemo(()=>xrActive||xrOpening?immersiveLibrary(catalog.filter(asset=>!placementFailures.failures.has(asset.key)),xrLibrarySource,xrLibraryKind,xrLibraryQuery):[],
    [xrActive,xrOpening,catalog,placementFailures.failures,xrLibrarySource,xrLibraryKind,xrLibraryQuery]);
  useEffect(()=>{if((xrActive||xrOpening)&&(!activity.active||!immersiveWritable))void xrControl?.stop().catch(error=>notify(String(error)));},[xrActive,xrOpening,activity.active,immersiveWritable,xrControl,notify]);
  const [floorSnapAction, setFloorSnapAction] = useState<(() => void) | null>(null);
  const bindFloorSnapAction = useCallback((action: (() => void) | null) => setFloorSnapAction(() => action), []);
  const viewportElement=useRef<HTMLDivElement|null>(null),dropPoint=useRef<((x:number,y:number,bspOnly?:boolean)=>Vec3|null)|null>(null),projectValue=useRef(project),alive=useRef(true);
  projectValue.current=project;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[project.id]);
  const rendererQuality=useRendererQuality(project.id);
  const [assetBusy,setAssetBusy]=useState(false);
  const [libraryDrop,setLibraryDrop]=useState<LibraryModelDrop|null>(null);
  useEffect(()=>{setAssetBusy(false);setLibraryDrop(null);},[project.id,activity.active]);
  const [dropReady,setDropReady]=useState(false);
  const [lootPanel,setLootPanel]=useState(false);
  const [lootCategory,setLootCategory]=useState<'weap'|'eqip'|'vehi'>('weap');
  const [lootAsset,setLootAsset]=useState('');
  const [lootRegionId,setLootRegionId]=useState('');
  const [placingLoot,setPlacingLoot]=useState(false);
  const [checkingLoot,setCheckingLoot]=useState(false);
  const lootClick=useRef<{x:number;y:number}|null>(null);
  const lootAssets=useMemo(()=>catalog.filter(item=>item.kind==='model'&&item.sourceId===project.id&&item.asset.class===lootCategory),[catalog,project.id,lootCategory]);
  const lootAssetKey=lootAssets.find(item=>item.key===lootAsset)?.key??lootAssets[0]?.key??'';
  const linked=useMemo(()=>project.scene.map(sourcePlacement).filter((value):value is NonNullable<typeof value>=>!!value),[project.scene]);
  const modelSources=useMemo(()=>Object.fromEntries((library?.documents??[]).map(document=>[document.id,document.history.current??undefined])),[library?.documents]);
  const resourceScopes=useMemo(()=>Object.fromEntries((library?.documents??[]).map(document=>[document.id,JSON.stringify(document.history.current?.source?.resourceSha256??{})])),[library?.documents]);
  const [bspWitness, setBspWitness] = useMapState<BspStructureWitness | null>(project.id, BSP_STRUCTURE_WITNESS, () => null);
  const currentBspDiagnostics = bspWitness && bspWitness.sourceSha256 === project.source?.sha256 &&
    bspWitness.assemblySignature === assemblySignature(project.bspAssembly ?? null) ? bspWitness.diagnostics : null;
  const [routeHandles,setRouteHandles] = useMapState(project.id, 'bsp.view.handles', false);
  const [moveDonorHandle,setMoveDonorHandle] = useMapState(project.id, 'bsp.view.moveDonor', false);
  const [routePointSelection, setRoutePointSelection] = useMapState(project.id, 'bsp.view.routePoint', 0);
  const [routeKey, setRouteKey] = useMapState<AssemblyRouteKey>(project.id, 'bsp.route', 'primary');
  const [levelGrab, setLevelGrab] = useState<Vec3 | null>(null);
  const [selectedRoute, setSelectedRoute] = useState<AssemblyRouteKey | null>(null);
  const [movingRoute, setMovingRoute] = useState<AssemblyRouteKey | null>(null);
  const [routeDraft, setRouteDraft] = useMapState<BspAssembly|null>(project.id, 'bsp.draft', () => project.bspAssembly ?? null);
  const [routeBaseline] = useMapState(project.id, 'bsp.applied', () => assemblySignature(project.bspAssembly ?? null));
  const [selectedDonor] = useMapState(project.id, 'bsp.donor', project.bspAssembly?.donorProjectId ?? '');
  const [selectedDonorBsp] = useMapState(project.id, 'bsp.section', project.bspAssembly?.donorBspIndex ?? 0);
  const [selectedBaseBsp] = useMapState(project.id, 'bsp.baseSection', project.bspAssembly?.baseBspIndex ?? 0);
  const placementDraft = routeDraft
    && routeDraft.donorProjectId === selectedDonor
    && routeDraft.donorBspIndex === selectedDonorBsp
    && (routeDraft.baseBspIndex ?? 0) === selectedBaseBsp
    && routeBaseline === assemblySignature(project.bspAssembly ?? null) ? routeDraft : null;
  const currentRouteDraft = routeHandles ? placementDraft : null;
  const donorHandlePoint = moveDonorHandle && currentRouteDraft
    ? (levelGrab ? donorPoint(levelGrab, currentRouteDraft) : currentRouteDraft.tunnelPoints.at(-1)) : undefined;
  useEffect(() => { setLevelGrab(null); setSelectedRoute(null); setMovingRoute(null); }, [project.id, selectedDonor, selectedDonorBsp, selectedBaseBsp]);
  const revealConnection = () => {
    writeMapSession(project.id, 'bsp.open', true);
    revealPanel('construction');
  };
  const selectLevel = (point: Vec3) => {
    if (!placementDraft || placementDraft.rebuildNativeConnector) return;
    setLevelGrab(donorPoint(point, placementDraft, true));
    setRouteHandles(true);
    setMoveDonorHandle(true);
    setRoutePointSelection(0);
    setSelectedRoute(null);
    setMovingRoute(null);
    setSurfaceSelection(null);
    setSelected(null);
    revealConnection();
  };
  const selectRouteHandle = (key: AssemblyRouteKey, toggle = true) => {
    const enable = !toggle || selectedRoute !== key;
    setRouteKey(key);
    setMovingRoute(null);
    setSelectedRoute(enable ? key : null);
    setRouteHandles(enable);
    setMoveDonorHandle(false);
    setLevelGrab(null);
    setRoutePointSelection(0);
    setSurfaceSelection(null);
    setSelected(null);
    revealConnection();
  };
  const selectInheritedTunnel = (point: Vec3) => {
    if (routeDraft || !immersiveWritable || inspection?.header.version !== 13) return false;
    const matching = (project.inheritedBspConnections ?? []).filter(plan =>
      plan.preserveDonorBsp && assemblyTunnelContainsPoint(plan, point));
    if (matching.length !== 1) return false;
    const plan = matching[0];
    writeMapSession(project.id, 'bsp.donor', plan.donorProjectId);
    writeMapSession(project.id, 'bsp.section', plan.donorBspIndex);
    writeMapSession(project.id, 'bsp.baseSection', plan.baseBspIndex ?? 0);
    setRouteDraft({...plan, rebuildNativeConnector:true});
    selectRouteHandle('primary', false);
    return true;
  };
  const queueConnectionPreview = (next: BspAssembly, apply = false) => {
    const signature = assemblySignature(next);
    setRouteDraft(next);
    writeMapSession(project.id, 'bsp.view.needsDragReview', true);
    writeMapSession(project.id, 'bsp.view.autoApplyRequest', apply ? signature : null);
    writeMapSession(project.id, 'bsp.view.previewRequest', signature);
  };
  const rotateDonor = (yaw: number) => {
    const latest = readMapSession<BspAssembly | null>(project.id, 'bsp.draft', null);
    const current = projectValue.current;
    if (!currentRouteDraft || currentRouteDraft.rebuildNativeConnector || !latest ||
        assemblySignature(latest) !== assemblySignature(currentRouteDraft) ||
        assemblySignature(current.bspAssembly ?? null) !== routeBaseline || yaw === latest.yawDegrees) return;
    const next = rotateAssemblyAtEntrance(latest, yaw);
    queueConnectionPreview(next, isAppliedAssemblyRoute(next, current.bspAssembly));
  };
  const editTunnel = (key: AssemblyRouteKey, axis: 'width' | 'height' | 'length' | 'yaw', value: number) => {
    const current = projectValue.current;
    const latest = readMapSession<BspAssembly | null>(project.id, 'bsp.draft', null);
    if (!placementDraft || latest !== placementDraft ||
        assemblySignature(current.bspAssembly ?? null) !== routeBaseline) return;
    const next = axis === 'width' || axis === 'height'
      ? resizeAssemblyRoute(latest, key, axis, value)
      : transformAssemblyRoute(latest, key, axis, value);
    if (next !== latest) queueConnectionPreview(next, isAppliedAssemblyRoute(next, current.bspAssembly));
  };
  const tunnelHandles = useMemo(() => placementDraft ? assemblyRouteHandles(placementDraft) : [], [placementDraft]);
  const routePivot = currentRouteDraft && !moveDonorHandle && movingRoute === routeKey &&
    canTranslateAssemblyRoute(currentRouteDraft, routeKey) ? tunnelHandles.find(handle => handle.key === routeKey)?.pivot : undefined;
  const routePoints = donorHandlePoint ? [donorHandlePoint] : routePivot ? [routePivot]
    : currentRouteDraft ? assemblyRoutePoints(currentRouteDraft, routeKey) : undefined;
  const [routeIssue] = useMapState<{signature:string;point:Vec3}|null>(project.id, 'bsp.view.routeIssue', () => null);
  const routeFailure = routeIssue?.signature && routeIssue.signature === assemblySignature(routeDraft) ? routeIssue.point : undefined;
  const routeGradeLimit = assemblyGradeLimit(currentRouteDraft,routeKey);
  const changeRoutePoint = (index: number, point: Vec3) => {
    if (!currentRouteDraft || !routePoints) return;
    const signature = assemblySignature(currentRouteDraft);
    const latest = readMapSession<BspAssembly|null>(project.id, 'bsp.draft', null);
    if (!latest || assemblySignature(latest) !== signature) return;
    let next: BspAssembly;
    if (donorHandlePoint) {
      if (!point.every(axis => Number.isFinite(axis) && Math.abs(axis) <= 2048)) return;
      const position = latest.translation.map((axis, i) => axis + point[i] - donorHandlePoint[i]) as Vec3;
      next = transformAssembly(latest, position, latest.yawDegrees);
    } else if (routePivot) {
      next = translateAssemblyRoute(latest, routeKey, point.map((axis, i) => axis - routePivot[i]) as Vec3);
    } else {
      next = editAssemblyRoutePoints(latest, routeKey, routePoints.map((old, i) => i === index ? point : old));
    }
    const current = projectValue.current;
    if (assemblySignature(next) !== signature && assemblySignature(current.bspAssembly ?? null) === routeBaseline)
      queueConnectionPreview(next, canAutoRecutAssemblyRoute(next, current.bspAssembly, current.inheritedBspConnections));
  };
  const assemblyDonor = useAssemblyDonor(project, placementDraft, activity.active && activity.graphicsResident);
  const { source: assembly, plan: assemblyPlan } = assemblyDonor;
  function inspectMaterial(tagId:number,region:'base'|'donor') {
    if(region==='base')return openObjectTag(tagId);
    const owner=assembly && assemblyPlan && assemblyMaterialOwner(assembly,assemblyPlan,tagId);
    if(!owner){notify('The imported material could not be identified. Check the source map in BSP Connections.');return;}
    setAssemblyPick(owner);
    inspector.show('tag');
  }
  const donorBounds=useMemo(()=>assembly&&assemblyPlan?assemblyBounds(assembly.terrain,assemblyPlan.translation,assemblyPlan.yawDegrees):null,[assembly?.terrain,assemblyPlan?.translation,assemblyPlan?.yawDegrees]);
  const joinedBaseMesh=assemblyDonor.preview?.surfaces.find(surface=>surface.source===0)?.mesh;
  const joinedDonorMesh=assemblyDonor.preview?.surfaces.find(surface=>surface.source===1)?.mesh;
  const assemblySurfaces=useMemo(()=>{
    if(!assembly||!joinedDonorMesh?.materialRanges?.length)return assembly?.surfaces;
    const [terrain,...scenery]=assembly.surfaces;
    const regionShaders=new Set(terrain.mesh.materialRanges?.map(range=>range.shaderTagId));
    const additionalShaderIds=[...new Set(joinedDonorMesh.materialRanges.map(range=>range.shaderTagId))]
      .filter(id=>!regionShaders.has(id)).sort((a,b)=>a-b);
    return additionalShaderIds.length?[{...terrain,additionalShaderIds},...scenery]:assembly.surfaces;
  },[assembly,joinedDonorMesh]);
  const {models,failures:modelIssues}=useOwnedForgeModels(linked,resourceScopes,assemblySurfaces,false,modelSources);
  const drop=activity.active&&(!libraryDrop?.placedId||project.scene.some(object=>object.id===libraryDrop.placedId)) ? libraryDrop : null;
  const {preview:dropPreview,sceneModels:ownedModels}=useLibraryModelDrop(drop,models,resourceScopes,modelSources);
  const assemblyTerrainKey=assembly?forgeModelKey({sourceProjectId:assembly.open.project.id,sourceSha256:assembly.open.inspection!.sha256,tagId:assembly.surfaces[0].tagId}):'';
  async function dropAsset(key: string, position: Vec3, replaceId?: string | null, indexed?: IndexedAsset, repairMelee=false):Promise<boolean> {
    if(!activity.active||!library||library.busy||assetBusy)return false;
    if(replaceId&&ceSourceBuild&&originals.has(replaceId)){
      notify('CE source builds cannot replace original scenario rows. Drop the asset as a new placement or replace an added placement.');
      return false;
    }
    const valid=beginAssetImport();
    setAssetBusy(true);
    try {
      const item = indexed ? await resolveIndexedAsset(indexed) : catalog.find(value=>value.key===key) ?? draggedAsset(key);
      if(!valid())return false;
      placementFailures.dismiss(key);
      if(item)key=item.key;
      if(!item){notify('The source map is no longer open. Reopen it before placing this asset.');return false;}
      if(item.placementIssue){notify(item.placementIssue);return false;}
      if (item.kind === 'model') {
        if (!replaceId) setLibraryDrop({asset:item.asset,position:libraryModelDropPoint(projectValue.current,position)});
        const binding = await prepareAssetImport(projectValue.current, item.asset, repairMelee);
        if(!valid())return false;
        const placed = placeLibraryModel(
          attachAssetImport(projectValue.current, binding),
          item.asset,
          position,
          replaceId,
        );
        if(edit(placed.project,`${replaceId?'Replace':'Place'} source model ${item.name}`)===false)return false;
        if (!replaceId) setLibraryDrop(current=>current&&{...current,placedId:placed.selectedId});
        if(ceSourceBuild){
          applySelection(placed.selectedId);
          if(!xrActive)inspector.show('details');
        }else setLocalSelected(placed.selectedId);
      } else if (item.kind === 'mesh') {
        const id=await library.onPlaceMesh(item,position,replaceId);
        if(valid()&&id&&ceSourceBuild)showScenery(id);
      }
      else {
        const binding = await prepareSoundImport(projectValue.current, item);
        if(!valid())return false;
        const emitters=await librarySoundEmitters(item,position);
        if(!valid())return false;
        const latest = binding ? attachAssetImport(projectValue.current, binding) : projectValue.current,
          scene = latest.audioPreview ?? emptySoundScene();
        if(scene.emitters.length+emitters.length>64)throw Error('This sound group would exceed 64 emitters. Remove unused emitters first.');
        edit({...latest,audioPreview:{...scene,emitters:[...scene.emitters,...emitters]}},'Place sound '+item.name);
        writeMapSession(project.id,'sound-emitter-selection',emitters[0].id);
        revealPanel('map-sounds');
      }
      return valid();
    } catch (reason) {
      if (valid()) {
        placementFailures.record(key,reason,position,replaceId,key.startsWith('indexed:')?indexed:undefined);
      }
      return false;
    } finally {
      if(valid()){
        setLibraryDrop(current=>current?.placedId ? current : null);
        setAssetBusy(false);
      }
    }
  }
  function showScenery(id:string){
    applySelection(id);
    if(!xrActive)inspector.show('details');
  }
  async function importMesh(position?:Vec3,path?:string|import("../modelImport").CopiedModel){
    if(!library||library.busy)return;
    const valid=beginAssetImport();
    const id=await library.onImportModel(position,path);
    if(valid()&&id&&ceSourceBuild)showScenery(id);
  }
  async function dropFiles(paths:string[],position:Vec3){if(!library||library.busy)return;for(const path of paths){if(!alive.current)return;if(isModelDrop(path))await importMesh(position,path);else if(await library.onImportSound(position,path))revealPanel('map-sounds');}}
  const assetDrag=useViewportAssetDrop(project.id,viewportElement,dropPoint,(key,position,indexed)=>void dropAsset(key,position,undefined,indexed),library?(paths,position)=>void dropFiles(paths,position):undefined);
  const viewPoint=()=>{const rect=viewportElement.current?.getBoundingClientRect();return rect?dropPoint.current?.(rect.x+rect.width/2,rect.y+rect.height/2)??undefined:undefined;};
  const [query, setQuery] = useMapState(project.id,'world.query','');
  const [mode, setModeState] = useMapState<'translate' | 'rotate' | 'scale'>(project.id,'world.mode','translate');
  const [snap, setSnap] = useMapState(project.id,'world.snap',false);
  const [grid, setGrid] = useMapState(project.id,'world.grid',false);
  const [viewMode, setViewMode] = useMapState<ViewMode>(project.id,cinematic?'director.view':'world.view',hasRenderGeometry(inspection)?'render':'smooth');
  const [savedOrtho, setOrtho] = useMapState(project.id,'world.ortho',false);
  const ortho=!cinematic&&savedOrtho;
  function setMode(next:'translate'|'rotate'|'scale') {
    if(next!=='translate'&&ceGroup){notify('Move the selected placements together or select one to rotate it.');return;}
    if(next==='scale'&&ceOriginal){notify('CE builds keep the original placement scale.');return;}
    if (next === 'scale' && ceImportSelected) { notify('CE imports use the original tag scale. Move or rotate the placement instead.'); return; }
    if (next === 'scale' && hmvSelected) { notify('HMV placements use the base map’s object scale.'); return; }
    if(!cinematic&&nativeCommand?.active&&next!=='translate'){notify('Native command route points support XYZ movement only. Review action parameters separately in Native source controls.');return;}
    if(!cinematic&&nativeDevice?.active&&next==='scale'){notify('Native device source supports position/rotation; scale and structural edits need their own source workflow.');return;}
    if(nativeAiStart?.active&&(next==='scale'||next==='rotate'&&!Number.isFinite(nativeAiStart.originalFacingRadians))){notify(nativeAiStart.kind==='firing'?'Native firing positions support XYZ only; rotation and Scale are unavailable.':'Native AI points support position and available Z-facing only. Scale and unavailable heading telemetry cannot be edited.');return;}
    setModeState(next);setNativeVolume(v=>v?.active&&v.mode!==next?{...v,mode:next}:v);
    if(next!=='scale')setNativeAiStart(current=>current?.active&&current.mode!==next?{...current,mode:next}:current);
  }
  const [fly, setFly] = useMapState(project.id,'world.fly',false);
  useEffect(()=>{
    if(nativeAiStart?.active)setNativeCommand(v=>v?.active?{...v,active:false}:v);
    if(nativeAiStart?.active)setNativeDevice(v=>v?.active?{...v,active:false}:v);
    // An explicit source-handle request owns navigation, not a cinematic
    // camera. Later user flight toggles remain independent of the proposal.
    if(nativeAiStart?.active&&nativeAiStart.focus&&!cinematic&&!externalCameraAuthority&&!cameraLocked){
      setNativeVolume(null);setFly(false);setPlayerView(false);setMode(nativeAiStart.mode??'translate');
    }
  },[nativeAiStart?.focus,project.id,cinematic,externalCameraAuthority,cameraLocked]);
  useEffect(()=>{if(nativeCamera?.active&&nativeCamera.focus&&!cinematic&&!externalCameraAuthority&&!cameraLocked){setNativeCommand(v=>v?.active?{...v,active:false}:v);setNativeVolume(null);setOrtho(false);setFly(true);setPlayerView(false);setNativeAiStart(v=>v?.active?{...v,active:false}:v);}},[nativeCamera?.focus,project.id,cinematic,externalCameraAuthority,cameraLocked]);
  useEffect(()=>{if(nativeVolume?.active&&nativeVolume.focus&&!cinematic&&!externalCameraAuthority&&!cameraLocked){setNativeCommand(v=>v?.active?{...v,active:false}:v);setFly(false);setPlayerView(false);setNativeAiStart(null);setNativeCamera(null);setMode(nativeVolume.mode??"translate");}},[nativeVolume?.focus,project.id,cinematic,externalCameraAuthority,cameraLocked]);
  const [frame, setFrame] = useState(0);
  useEffect(()=>{if(nativeDeviceReady&&nativeDevice?.focus&&!cinematic&&!externalCameraAuthority&&!cameraLocked){setNativeCommand(v=>v?.active?{...v,active:false}:v);setNativeVolume(null);setNativeAiStart(null);setNativeCamera(null);setFly(false);setPlayerView(false);setLocalSelected(deviceObjectId(nativeDevice.original));setModeState('translate');setFrame(n=>n+1);}},[nativeDevice?.focus,nativeDeviceReady,project.id,cinematic,externalCameraAuthority,cameraLocked]);
  useEffect(()=>{if(!nativeCommand?.active||!nativeCommand.focus||cinematic||externalCameraAuthority||cameraLocked)return;setNativeDevice(v=>v?.active?{...v,active:false}:v);setNativeAiStart(null);setNativeCamera(null);setNativeVolume(null);setFly(false);setPlayerView(false);setLocalSelected(null);setModeState('translate');},[nativeCommand?.focus,nativeCommand?.active,project.id,cinematic,externalCameraAuthority,cameraLocked]);
  const [playerView,setPlayerView]=useMapState(project.id,'world.playerView',true);
  const [framedDiagnostics, setFramedDiagnostics] = useState<{diagnostics: WrlDiagnostics; frame: number} | null>(null);
  const diagnosticBounds = useMemo(() => {
    if (!framedDiagnostics || framedDiagnostics.diagnostics !== currentBspDiagnostics || framedDiagnostics.frame !== frame) return null;
    const {min, max} = framedDiagnostics.diagnostics.bounds;
    return new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));
  }, [framedDiagnostics, currentBspDiagnostics, frame]);
  useEffect(() => {
    if (!bspWitness?.frameRequested || !currentBspDiagnostics || cinematic || cameraLocked || externalCameraAuthority) return;
    setBspWitness(witness => witness === bspWitness ? { ...witness, frameRequested: false } : witness);
    setFramedDiagnostics({ diagnostics: currentBspDiagnostics, frame: frame + 1 });
    setFly(false);
    setPlayerView(false);
    setFrame(frame + 1);
  }, [bspWitness, currentBspDiagnostics, cinematic, cameraLocked, externalCameraAuthority, frame, setBspWitness, setFly, setPlayerView]);
  const [startId,setStartId]=useMapState(project.id,'world.start','');
  const [bsp, setBsp] = useMapState(project.id,'world.bsp',0);
  useEffect(()=>{
    const draft=nativeAiStart;
    const parts=inspection?.mesh.parts?.length??0;
    if(!native||cinematic||!draft?.active||draft.kind||parts<2)return;
    let live=true;
    void call<{buildId:string;tagSha256:string;points:{bsps:number[]}[]}>('native_scenario_geometry',{
      projectId:project.id,expectedBuildId:draft.buildId,expectedTagSha256:draft.sourceSha256,points:[draft.original],
    }).then(review=>{
      const slots=review.points[0]?.bsps;
      const selected=slots?.[0];
      if(live&&review.buildId===draft.buildId&&review.tagSha256===draft.sourceSha256&&slots?.length===1&&
        selected!==undefined&&Number.isInteger(selected)&&selected>=0&&selected<parts)setBsp(selected);
    }).catch(()=>{});
    return()=>{live=false;};
  },[cinematic,nativeAiStart?.key,nativeAiStart?.active,inspection?.mesh.parts?.length,project.id]);
  const sourceSha=inspection?.sha256;
  const bspCount=inspection?.mesh.parts?.length??0;
  const canAuthorLoot=native&&!!library&&!cinematic&&!project.quickForge&&!!inspection&&sourceSha===project.source?.sha256&&
    inspection.header.scenarioType===1&&[609,13].includes(inspection.header.version)&&bspCount>0;
  const [modeViewport,setModeViewport]=useMapState<'firefight'|'extraction'|'encounters'|'construction'|null>(project.id,'creator.modeViewport',null);
  useEffect(()=>{
    if(!activity.active||cinematic||!modeViewport)return;
    if(modeViewport==='extraction'&&canAuthorLoot){setLootPanel(true);revealPanel('extraction-loot');}
    if(modeViewport==='encounters'&&showAiPanel)revealPanel('ai-encounters');
    if(modeViewport==='construction'){
      writeMapSession(project.id,'bsp.open',true);
      revealPanel('construction');
    }
    setModeViewport(null);
  },[activity.active,cinematic,modeViewport,canAuthorLoot,showAiPanel,revealPanel,setModeViewport,project.id]);
  const lootLayout=project.megaworldLayout;
  const visibleLootRegionId=sourceSha+':'+bsp;
  const lootRegion=lootLayout?.regions.find(region=>region.regionId===(lootRegionId||visibleLootRegionId));
  useEffect(()=>setPlacingLoot(false),[project.id,bsp,lootRegionId,lootAssetKey,canAuthorLoot,activity.active,immersiveWritable]);
  async function placeExtractionLoot(x:number,y:number){
    if(!activity.active||!immersiveWritable||!canAuthorLoot||!lootLayout||!lootRegion||!lootAssetKey||checkingLoot||assetBusy)return;
    const position=dropPoint.current?.(x,y,true);
    if(!position){notify('Click the ground to place loot.');return;}
    position[2]+=0.05;
    const current=projectValue.current;
    const atlasOrigin=[...(current.inheritedBspConnections??[]),current.bspAssembly].find(route=>route?.atlasOrigin)?.atlasOrigin;
    const valid=beginAssetImport();
    setCheckingLoot(true);
    try{
      const report=await call<{authoredVehicleSupport?:boolean[]}>('review_atlas_extraction_points',{
        layout:lootLayout,regionId:lootRegion.regionId,atlasOrigin,authoredPositions:[position],
      });
      if(!valid()||projectValue.current!==current)return;
      if(!report.authoredVehicleSupport?.[0]){notify('Choose solid ground inside the selected region.');return;}
      if(await dropAsset(lootAssetKey,position))setPlacingLoot(false);
    }catch(error){if(valid())notify(String(error));}
    finally{if(alive.current)setCheckingLoot(false);}
  }
  const canReadRegions=native&&!!sourceSha&&bspCount>1&&bspCount<=16&&
    (inspection?.header.version===609||inspection?.header.version===13);
  const regionKey=canReadRegions?project.id+'@'+sourceSha:'';
  const [regionPlacements,setRegionPlacements]=useState<{
    key:string;memberships:Record<string,number>|null;
  }>();
  useEffect(()=>{
    if(!regionKey)return;
    let active=true;
    void call<{cacheSha256:string;bspCount:number;memberships:Record<string,number>}>(
      'inspect_native_bsp_placements',{projectId:project.id,sourceSha256:sourceSha}
    ).then(report=>{
      if(report.cacheSha256!==sourceSha||report.bspCount!==bspCount||!report.memberships||
        !Object.values(report.memberships).every(mask=>Number.isInteger(mask)&&mask>=0&&mask<2**bspCount)){
        throw Error('Regional placement report differs from the opened source');
      }
      if(active)setRegionPlacements({key:regionKey,memberships:report.memberships});
    }).catch(()=>{if(active)setRegionPlacements({key:regionKey,memberships:null});});
    return()=>{active=false;};
  },[regionKey,project.id,sourceSha,bspCount]);
  const regionView=!!regionKey&&bsp>=0&&bsp<bspCount&&!cinematic&&!pickTarget;
  const regionReport=regionView&&regionPlacements?.key===regionKey?regionPlacements:undefined;
  const originals=useMemo(()=>new Map(inspection?.objects.map(object=>[object.id,object])),[inspection]);
  const nativeRegionMask = useCallback((object: SceneObject) => {
    const memberships = regionReport?.memberships;
    if (!memberships || object === sourceDevice || object.sourceOffset == null) return undefined;
    const original = originals.get(object.id);
    // Moved drafts need a fresh readback before their original mask applies.
    if (original?.sourceOffset !== object.sourceOffset ||
      !original.position.every((value, index) => value === object.position[index])) return undefined;
    return memberships[String(object.sourceOffset)];
  }, [originals, regionReport, sourceDevice]);
  const viewportProject=useMemo(()=>{
    if (!regionReport?.memberships) return renderProject;
    const scene = renderProject.scene.filter(object => {
      const mask = nativeRegionMask(object);
      return mask === undefined || (mask & (1 << bsp)) !== 0;
    });
    return {...renderProject,scene};
  },[bsp,regionReport,renderProject,nativeRegionMask]);
  const [reviewPoint] = useMapState<BspReviewPoint|null>(project.id, BSP_REVIEW_POINT, () => null);
  const visibleReviewPoint = !cinematic && !xrActive && !pickTarget
    && reviewPoint?.sourceSha256 === inspection?.sha256 && reviewPoint?.bspIndex === bsp
    && (!reviewPoint.draftSignature || reviewPoint.draftSignature === assemblySignature(routeDraft))
    ? reviewPoint : null;
  const [outlinerFrame, setOutlinerFrame] = useState<{frame: number; bounds: THREE.Box3 | null} | null>(null);
  const frameOutliner = (position?: Vec3 | null, dimensions?: Vec3) => {
    if (cameraLocked || externalCameraAuthority || cinematic) return;
    setFly(false);
    setPlayerView(false);
    setNativeCamera(null);
    if (position === null) {
      // Object focus uses the same model and camera as Frame selection.
      setOutlinerFrame({frame: frame + 1, bounds: null});
    } else if (position) {
      setOutlinerFrame({frame: frame + 1, bounds: new THREE.Box3().setFromCenterAndSize(
        new THREE.Vector3(...position), new THREE.Vector3(...(dimensions ?? [3,3,3])),
      )});
    }
    setFrame(frame + 1);
  };
  const [framedReview, setFramedReview] = useState<{point: BspReviewPoint; frame: number}|null>(null);
  const lastFramedReview = useRef<BspReviewPoint|null>(null);
  useEffect(()=>{
    if(visibleReviewPoint?.editPoint||(visibleReviewPoint?.draftSignature&&routeFailure&&visibleReviewPoint.position.every((v,i)=>v===routeFailure[i])))
      setMovingRoute(null);
  },[visibleReviewPoint,routeFailure]);
  const reviewBounds = useMemo(() => {
    if (!framedReview || framedReview.point !== visibleReviewPoint || framedReview.frame !== frame) return null;
    return new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...framedReview.point.position), new THREE.Vector3(5,5,3));
  }, [framedReview,visibleReviewPoint,frame]);
  useEffect(() => {
    if (!visibleReviewPoint || visibleReviewPoint === lastFramedReview.current || cameraLocked || externalCameraAuthority) return;
    lastFramedReview.current = visibleReviewPoint;
    setFramedReview({point:visibleReviewPoint,frame:frame+1});
    setFly(false);
    setPlayerView(false);
    setFrame(frame+1);
  }, [visibleReviewPoint,cameraLocked,externalCameraAuthority,frame,setFly,setPlayerView]);
  const [compiledSwitch, setCompiledSwitch] = useMapState<NativeBspSwitchPreview|null>(project.id,NATIVE_BSP_SWITCH_PREVIEW,()=>null);
  const visibleSwitch = !cinematic && !pickTarget && !xrActive && compiledSwitch?.cacheSha256 === inspection?.sha256
    && compiledSwitch?.sourceBsp === bsp ? compiledSwitch : null;
  const switchPose = useMemo(()=>{
    if(!visibleSwitch)return null;
    const {geometry}=visibleSwitch;
    const center=volumeCenter(geometry),rotation=volumeQuaternion(geometry);
    const bounds=new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(),new THREE.Vector3(...geometry.dimensions));
    bounds.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...center),rotation,new THREE.Vector3(1,1,1)));
    return {center,rotation,bounds};
  },[visibleSwitch]);
  useEffect(()=>{
    if(!visibleSwitch||cameraLocked||externalCameraAuthority)return;
    setFly(false);setPlayerView(false);setFrame(value=>value+1);
  },[visibleSwitch,cameraLocked,externalCameraAuthority]);
  const [exportModelId, setExportModelId] = useState('');
  const [sourceAppearance,setSourceAppearance]=useState<SourceAppearance|null>(null);
  const [mapLighting,setMapLighting]=useState<SourceAppearance|null>(null);
  const nativeSky = sourceAppearance?.skyPath ? sourceAppearance : mapLighting;
  const environment: EditorEnvironment = project.worldEnvironment ?? sourceAppearance?.environment
    ?? mapLighting?.environment ?? DEFAULT_ENVIRONMENT;
  const skyBsp = regionView ? bsp : inspection?.header.version === 13 && bspCount === 1 ? 0 : undefined;
  const cameraSkyRegion = useMemo<CameraSkyRegion|null>(() =>
    native && !cinematic && !xrActive && sourceSha && skyBsp !== undefined
      ? {key: project.id+'@'+sourceSha+':'+skyBsp, projectId:project.id,hash:sourceSha,bspIndex:skyBsp}
      : null, [cinematic,project.id,sourceSha,skyBsp,xrActive]);
  const [cameraSky,setCameraSky] = useState<CameraSkySelection>();
  const clusterIndex = cameraSky && cameraSky.key === cameraSkyRegion?.key ? cameraSky.clusterIndex : undefined;
  useEffect(() => {
    setSourceAppearance(null);
    setMapLighting(null);
  }, [project.id,sourceSha,skyBsp]);
  useEffect(() => {
    let live = true;
    if (native && sourceSha) {
      void call<SourceAppearance>('inspect_source_appearance', {projectId: project.id, bspIndex: skyBsp, clusterIndex}).then(value => {
        if (live && value.sourceSha256 === sourceSha) {
          setSourceAppearance(value);
          if (!value.skyPath && value.skyReferenceCount === 1) {
            void call<SourceAppearance>('inspect_source_appearance', {projectId:project.id}).then(fallback=>{
              if(live&&fallback.sourceSha256===sourceSha)setMapLighting(fallback);
            }).catch(()=>{});
          }
        }
      }).catch(() => {});
    }
    return () => {live = false;};
  }, [native, project.id, sourceSha, skyBsp, clusterIndex]);
  const [shaderTextures, setShaderTextures] = useState<Record<number, THREE.Texture>>({});
  const [inspectorImages,setInspectorImages]=useState<Record<number,{file:File;texture:THREE.Texture}>>({});
  const inspectorImagesRef=useRef(inspectorImages);
  // A late decode must never replace a newer drop, a cleared preview, or another map.
  const localImageRequests=useRef(new Map<number,symbol>());
  useEffect(()=>{
    setInspectorImages({});
    return ()=>{
      localImageRequests.current.clear();
      Object.values(inspectorImagesRef.current).forEach(image=>image.texture.dispose());
      inspectorImagesRef.current={};
    };
  },[project.id,inspection?.sha256]);
  const [loadingOwnedBitmap, setLoadingOwnedBitmap] = useState<Record<number, boolean>>({});
  const [resourceAudit, setResourceAudit] = useState<ResourceMapAudit | null>(null);
  const [auditingResources, setAuditingResources] = useState(false);
  const[connectingTextures,setConnectingTextures]=useState(false),[textureSetupError,setTextureSetupError]=useState('');
  async function locateTextures(){setConnectingTextures(true);setTextureSetupError('');try{await onBeforeResources?.();const opened=await call<OpenProject|null>('connect_halo_textures',{projectId:project.id,mode:'file',path:''});if(opened)await onResourcesConnected?.(opened);}catch(e){setTextureSetupError(String(e));}finally{setConnectingTextures(false);}}
  const [textureFailures,setTextureFailures] = useState<TextureFailure[]>([]);
  const [automaticTextures,setAutomaticTextures]=useState(true);
  const automaticAttempts=useRef(new Set<string>());
  // A bitmap that exceeded a combined budget may fit by itself. Never
  // increase the pixel limit or retry a refusal from an isolated read.
  const isolatedPreviews=useRef(new Set<string>());
  const automaticScope=useRef('');
  const bitmapRequests = useRef(new Set<number>());
  const autoPreviewEpoch = useRef(0);
  const autoPreviewBusy = useRef(false);
  const [autoPreviewLocked,setAutoPreviewLocked] = useState(false);
  const [autoPreviewProgress, setAutoPreviewProgress] = useState<{
    kind: 'shader' | 'lightmap' | 'both'; done: number; total: number; failed: number; active: boolean;
  } | null>(null);
  const [textureNames, setTextureNames] = useState<Record<number, string>>({});
  const [lightmapTextures,setLightmapTextures] = useState<Record<string, THREE.Texture>>({});
  const [gpuDraftRenderer,setGpuDraftRenderer]=useState<THREE.WebGLRenderer|null>(null);
  const gpuDraftReservedBytes=useRef(0);
  const [detailTextures, setExtraTextures] = useState<Record<string, THREE.Texture>>({});
  const ceSource = isCeSourceBuild(project,inspection);
  const sceneryTags = ceSource && project.assets.some(asset => asset.kind==='obj') ? inspection?.tags : undefined;
  const sceneryShaders = useMemo(() => ceMapShaders(sceneryTags ?? []), [sceneryTags]);
  const savedSlots=useMemo(()=>savedScenerySlots(project.assets,assetMeshes,ceSource?project.ceSceneryMaterials:undefined),
    [project.assets,assetMeshes,ceSource,project.ceSceneryMaterials]);
  const bindScenery = useMemo(() => cePreviewMeshes(sceneryShaders,savedSlots), [sceneryShaders,savedSlots]);
  const previewAssets = useMemo(() => bindScenery(assetMeshes,project.ceSceneryMaterials),
    [bindScenery,assetMeshes,project.ceSceneryMaterials]);
  const materialModels=useMemo(()=>{
    const models=sceneModelMeshes(inspection,project.scene,previewAssets);
    return joinedBaseMesh?[...models,joinedBaseMesh]:models;
  },[inspection,project.scene,joinedBaseMesh,previewAssets]);
  const materialShaderIds=useMemo(()=>new Set([
    ...(inspection?.renderMesh?.materialRanges??[]),...materialModels.flatMap(mesh=>mesh.materialRanges??[]),
    ...(sourceAppearance?.skyMesh?.materialRanges??[]),
  ].map(range=>range.shaderTagId)),[inspection,materialModels,sourceAppearance]);
  const reflectionPreview = useReflectionTextures(project, inspection, shaderTextures,materialShaderIds);
  const sourceExtraTextures = useMemo(
    () => ({ ...detailTextures, ...reflectionPreview.textures }),
    [detailTextures, reflectionPreview.textures],
  );
  const extrasRef=useRef(sourceExtraTextures);
  const residentTextures=useRef(new Set<THREE.Texture>());
  useEffect(()=>()=>{Object.values(extrasRef.current).forEach(t=>t.dispose());},[]);
  const [lightmapNames,setLightmapNames] = useState<Record<string, string>>({});
  const lightmapsRef = useRef(lightmapTextures);
  lightmapsRef.current=lightmapTextures;
  useEffect(() => () => {Object.values(lightmapsRef.current).forEach(t=>t.dispose());}, []);
  const texturesRef = useRef(shaderTextures);
  texturesRef.current = shaderTextures;
  function residentTextureBytes(){
    const all=new Set([...residentTextures.current,...Object.values(texturesRef.current),...Object.values(lightmapsRef.current),...Object.values(extrasRef.current)]);
    return [...all].reduce((sum,t)=>sum+previewTextureBytes(t),0);
  }
  function reserveGpuDraftBytes(bytes:number){
    const resident=residentTextureBytes();
    if(!Number.isSafeInteger(bytes)||bytes<=0||gpuDraftReservedBytes.current+resident+bytes>texturePreviewBudget())
      throw Error('GPU draft exceeds the remaining Storage & Cache preview budget. Choose a smaller page or release unused previews.');
    gpuDraftReservedBytes.current+=bytes;
    let released=false;
    return ()=>{if(!released){released=true;gpuDraftReservedBytes.current-=bytes;}};
  }
  function withinTextureBudget(texture:THREE.Texture,replaced?:THREE.Texture,queued:THREE.Texture[]=[]){
    const all=[...new Set([...residentTextures.current,...Object.values(texturesRef.current),...Object.values(lightmapsRef.current),...Object.values(extrasRef.current),...queued])].filter(t=>t!==replaced&&t!==texture);
    admitTexture(texture,all.reduce((sum,t)=>sum+previewTextureBytes(t),0),texturePreviewBudget());
  }
  function admitTexture(texture:THREE.Texture,resident:number,limit:number){
    if(gpuDraftReservedBytes.current+resident+previewTextureBytes(texture)>limit){
      texture.dispose();throw new Error(`The ${limit/1024**2} MiB resident texture budget is full. Review Storage & Cache limits before loading more images.`);
    }
    residentTextures.current.add(texture);texture.addEventListener('dispose',()=>residentTextures.current.delete(texture));
  }
  useEffect(() => () => { Object.values(texturesRef.current).forEach(t => t.dispose()); }, []);
  useEffect(() => { setResourceAudit(null); }, [project.id, inspection?.sha256, bitmapResourceSha256(project.source)]);
  const bitmapSwaps = useMemo(() => {
    const desired = new Map<string, {shader:number;role:string;bitmap:number}>();
    if (inspection && project.source?.sha256 === inspection.sha256) {
      for (const edit of project.tagEdits) {
        const role = materialBitmapRole(edit.fieldKey);
        if (role && materialShaderIds.has(edit.tagId))
          desired.set(extraTextureKey(edit.tagId, role), {shader:edit.tagId, role, bitmap:edit.value});
      }
    }
    return Array.from(desired.values(),slot=>{
      const appearance=slot.role==='base'?lookupTag(inspection?.tags,slot.shader)?.shaderPreview:undefined;
      return {...slot,uvScale:appearance?.uvScale,alphaTest:appearance?.alphaTest};
    });
  }, [project.tagEdits, project.source?.sha256, inspection, materialShaderIds]);
  const {textures:replacements,extras:extraReplacements,status:bitmapSwapStatus,resolved:activeBitmapSwaps,baseCount:replacementCount} =
    useReplacementTextures(project,bitmapSwaps,withinTextureBudget);
  // Keep the request stable during transforms and unrelated changes to the Asset Library.
  const savedKey=native && viewMode==='render' && savedSlots.size
    ? JSON.stringify(sceneryTexturePlan(project.id,project.source?.sha256,savedSlots.values(),materialShaderIds)) : '[]';
  const savedPlan=useMemo(()=>JSON.parse(savedKey) as ReturnType<typeof sceneryTexturePlan>,[savedKey]);
  const uploads=useRef(new Map<string,THREE.Texture>());
  const [savedImages,setSavedImages]=useState<ReadonlyMap<string,THREE.Texture>>(()=>new Map());
  useEffect(()=>{
    const images=uploads.current;
    return ()=>{for(const image of images.values())image.dispose();images.clear();};
  },[]);
  useEffect(()=>{
    let active=true;
    const images=uploads.current;
    const needed=new Set(savedPlan.flatMap(s=>s.detail?[s.key,s.key+':detail']:[s.key]));
    const previous=images.size;
    for(const [key,image] of images){
      if(!needed.has(key)){images.delete(key);image.dispose();}
    }
    if(previous!==images.size)setSavedImages(new Map(images));
    void (async()=>{
      for(const {key,assetId,assetSha256,detail} of savedPlan){
        if(!active)return;
        if(images.has(key))continue;
        try{
          const [base,layer]=await call<import("../haloDds").SavedArtworkLayers>('asset_linked_artwork',{id:project.id,assetId,assetSha256,sourceSha256:project.source?.sha256??null,includeDetail:true});
          if(!active)return;
          function upload(encoded:string){
            const bytes=decodeBoundedBase64(encoded,16*1024*1024,129);
            const levels=decodeSceneryMipmaps(bytes.buffer);
            const top=levels[0];
            const image=new THREE.DataTexture(top.pixels,top.width,top.height,THREE.RGBAFormat);
            configureSourceTexture(image,'shader',levels);
            withinTextureBudget(image);
            return image;
          }
          const image=upload(base);
          try{
            if(detail){
              if(!layer)throw Error('Reopen the placement to reload the detail image.');
              images.set(key+':detail',upload(layer));
            }
          }catch(error){image.dispose();throw error;}
          images.set(key,image);
          setSavedImages(new Map(images));
        }catch(error){if(active)notify('Cannot preview the saved scenery texture. '+String(error));}
      }
    })();
    return ()=>{active=false;};
  },[savedPlan]);
  const renderedShaderTextures=useMemo(()=>{
    return withLocalImages({...shaderTextures,...replacements,...retainedSceneryTextures(savedPlan,savedImages)},inspectorImages);
  },[shaderTextures,replacements,inspectorImages,savedImages,savedPlan]);
  const extraTextures=useMemo(()=>{
    const extras={...sourceExtraTextures,...extraReplacements};
    for(const {key,id,detail} of savedPlan){
      const image=detail&&savedImages.get(key+':detail');
      if(image)extras[extraTextureKey(id,'primaryDetail')]=image;
    }
    return extras;
  },[sourceExtraTextures,extraReplacements,savedPlan,savedImages]);
  extrasRef.current = extraTextures;
  // Use the same pinned source, native mip levels and cancellation boundary as
  // Shared tag. A compatible runtime fallback is never an original bitmap.
  async function previewOriginalBitmap(shaderTagId:number,bitmapTagId:number) {
    if(!native || !inspection || inspection.sha256!==project.source?.sha256 ||
        !canRequestBitmapMetadata(lookupTag(inspection.tags,bitmapTagId),inspection.header.version))return;
    const resident=texturesRef.current[shaderTagId];
    if(resident?.userData.originalBitmapId===bitmapTagId && !resident.userData.runtimePreview){
      clearLocalImage(shaderTagId);
      setViewMode('render');
      notify('Showing the original map image.');
      return;
    }
    if(bitmapRequests.current.has(shaderTagId)){
      notify('This texture is already loading. Wait for the first preview to finish.');
      return;
    }
    const token=Symbol();
    localImageRequests.current.set(shaderTagId,token);
    const current=()=>localImageRequests.current.get(shaderTagId)===token &&
      currentInspectionRef.current===inspection.sha256 && currentProjectRef.current===project.id &&
      currentTextureScopeRef.current===textureScope;
    bitmapRequests.current.add(shaderTagId);
    setLoadingOwnedBitmap(old=>({...old,[shaderTagId]:true}));
    try {
      const result=await readReplacementTexture(project,bitmapTagId,current);
      if(!result||!current())return;
      const {image,levels,warning}=result;
      const texture=new THREE.DataTexture(image.pixels,image.width,image.height,THREE.RGBAFormat);
      configureSourceTexture(texture,'shader',levels);
      const metadata=lookupTag(inspection.tags,shaderTagId)?.shaderPreview;
      if(metadata){texture.userData.alphaTest=metadata.alphaTest;texture.repeat.set(...metadata.uvScale);}
      texture.userData.originalBitmapId=bitmapTagId;
      texture.name='Original bitmap '+bitmapTagId;
      withinTextureBudget(texture,texturesRef.current[shaderTagId]);
      clearLocalImage(shaderTagId);
      setShaderTextures(old=>{old[shaderTagId]?.dispose();return {...old,[shaderTagId]:texture};});
      setTextureNames(old=>({...old,[shaderTagId]:'Original · '+image.format}));
      setViewMode('render');
      notify(warning||'Showing the original map image.');
    }catch(error){
      if(current())notify('Cannot preview the original. '+String(error));
    }finally{
      if(localImageRequests.current.get(shaderTagId)===token)localImageRequests.current.delete(shaderTagId);
      bitmapRequests.current.delete(shaderTagId);
      setLoadingOwnedBitmap(old=>({...old,[shaderTagId]:false}));
    }
  }

  /** One exact-source read for the whole user-requested subset. Unlike the
   * earlier serial loop, one native SHA-verified snapshot and at most one
   * pinned shared-resource index serve up to 24 distinct bitmap images.
   * Per-image refusals never invent textures. Manual images always win.
   */
  async function previewVerifiedMaterialBatch(kind: 'shader' | 'lightmap' | 'both',automatic=false) {
    if (!inspection || !native || autoPreviewBusy.current || !inspection.renderMesh) return;
    const source = inspection.sha256;
    const projectAtStart = project.id;
    const resourceScopeAtStart = textureScope;
    const recordedResource = bitmapResourceSha256(project.source);
    let tasks: MaterialTask[];
    try {
      const plan = ownedPreviewPlan ?? planWorldMaterialPreviews(inspection, materialModels,
        new Set(Object.keys(shaderTextures).map(Number)),new Set(Object.keys(lightmapTextures)),sourceAppearance?.skyMesh,new Set(Object.keys(extraTextures)),project.renderFeatures);
      // Preserve BSP, lightmap, model and detail priority without rescanning
      // every material range for every shader on each successive batch.
      tasks=[];
      let isolated=false;
      const append=(group:readonly MaterialTask[],terrain?:boolean)=>{
        for(const task of group){
          if(isolated||tasks.length===MAX_OWNED_PREVIEWS_PER_CLICK)break;
          if(automatic&&automaticAttempts.current.has(task.key))continue;
          if(task.kind==='shader'&&(bitmapRequests.current.has(task.shaderTagId)||
            (terrain!==undefined&&terrainShaders.has(task.shaderTagId)!==terrain)))continue;
          if(automatic&&isolatedPreviews.current.has(task.key)){
            if(tasks.length)continue;
            isolated=true;
          }
          tasks.push(task);
        }
      };
      if(kind==='both'){
        append(plan.shaderTasks,true);
        append(plan.lightmapTasks);
        append(plan.shaderTasks,false);
        append(plan.detailTasks);
      }else append(kind==='shader'?plan.shaderTasks:plan.lightmapTasks);
    } catch (error) { notify(`Automatic material planning refused: ${String(error)}`); return; }
    if (!tasks.length) {notify(`No additional verified ${kind} images are eligible for direct cache preview.`);return;}
    tasks.forEach(task=>automaticAttempts.current.add(task.key));
    const epoch = ++autoPreviewEpoch.current;
    autoPreviewBusy.current = true;
    setAutoPreviewLocked(true);
    let done=0,failed=0;
    const failures:TextureFailure[]=[];
    if(!automatic)setTextureFailures([]);
    const reservedShaderIds = tasks.filter(t=>t.kind==='shader').map(t=>t.shaderTagId);
    reservedShaderIds.forEach(id=>bitmapRequests.current.add(id));
    if(reservedShaderIds.length) setLoadingOwnedBitmap(old=>{
      const next={...old};for(const id of reservedShaderIds)next[id]=true;return next;
    });
    setAutoPreviewProgress({kind,done,total:tasks.length,failed,active:true});
    const shaderLoaded=new Map<number,{texture:THREE.Texture;label:string}>();
    const lightmapLoaded=new Map<string,{texture:THREE.Texture;label:string}>();
    const extraLoaded=new Map<string,{texture:THREE.Texture;label:string}>();
    const discard=()=>{
      for(const item of shaderLoaded.values())item.texture.dispose();
      for(const item of lightmapLoaded.values())item.texture.dispose();
      for(const item of extraLoaded.values())item.texture.dispose();
      shaderLoaded.clear();lightmapLoaded.clear();
    };
    const isCurrent=()=>epoch===autoPreviewEpoch.current &&
      currentInspectionRef.current===source && currentProjectRef.current===projectAtStart &&
      currentTextureScopeRef.current===resourceScopeAtStart;
    try {
      const targets=uniqueBitmapTargets(tasks,source,recordedResource).map(t=>({...t,includeMips:true}));
      const response=await call<OwnedBitmapBatchResponse>('preview_owned_cache_bitmap_batch', {
        projectId:projectAtStart,includeMips:true,
        requests:targets.map(t=>({bitmapTagId:t.bitmapTagId,imageIndex:t.imageIndex??0})),
      });
      if(!isCurrent())return;
      // Reject the WHOLE payload on one stale ID, changed hash, unsolicited
      // image, oversized DDS, or malformed success/refusal pair.
      const baseImages=await fillRuntimeTexturePreviews(project,inspection,targets,decodeOwnedBitmapBatch(response,targets));
      const decoded=await readOwnedBitmapMipmaps(projectAtStart,targets,baseImages,isCurrent);
      if(!isCurrent())return;
      // No yields until commit. Count existing textures once, then charge each
      // admitted native mip chain to the running batch total.
      const resident=residentTextureBytes(),limit=texturePreviewBudget();
      let textureBytes=0;
      const defer=(key:string)=>{
        if(!automatic||tasks.length===1||isolatedPreviews.current.has(key))return false;
        isolatedPreviews.current.add(key);
        automaticAttempts.current.delete(key);
        return true;
      };
      for(const task of tasks){
        if(!isCurrent()){discard();return;}
        const found=decoded.get(bitmapImageKey(task.bitmapTagId,task.imageIndex));
        if(!found?.image&&found?.errorCode==='budget-exceeded'&&defer(task.key))continue;
        if (!found?.image) {failed++;failures.push({bitmapTagId:task.bitmapTagId,imageIndex:task.imageIndex,
          code:found?.errorCode??'verification-failed',reason:found?.error??'No image returned'});continue;}
        const image=found.image;
        const byteCount=(found.originalMipmaps??[image]).reduce((n,m)=>n+m.pixels.byteLength,0);
        if(found.mipError){failed++;failures.push({bitmapTagId:task.bitmapTagId,imageIndex:task.imageIndex,code:'incomplete-original-mips',reason:found.mipError});}
        if (byteCount > MAX_NATIVE_BATCH_RGBA_BYTES-textureBytes) {if(defer(task.key))continue;failed++;failures.push({bitmapTagId:task.bitmapTagId,imageIndex:task.imageIndex,code:'budget-exceeded',reason:'Decoded textures exceed the 64 MiB operation budget'});continue;}
        if (task.kind==='shader' && (texturesRef.current[task.shaderTagId] || shaderLoaded.has(task.shaderTagId))) {
          failed++;continue;
        }
        if (task.kind==='lightmap' && (lightmapsRef.current[task.key] || lightmapLoaded.has(task.key))) {
          failed++;continue;
        }
        const texture = new THREE.DataTexture(image.pixels,image.width,image.height,THREE.RGBAFormat);
        configureSourceTexture(texture,task.kind,found.originalMipmaps??[image]);
        try{admitTexture(texture,resident+textureBytes,limit);}catch(e){failed++;failures.push({bitmapTagId:task.bitmapTagId,imageIndex:task.imageIndex,code:'budget-exceeded',reason:String(e)});continue;}
        if(task.kind==='shader') {const metadata=lookupTag(inspection?.tags,task.shaderTagId)?.shaderPreview;
          if(metadata){texture.userData.alphaTest=metadata.alphaTest;texture.repeat.set(...metadata.uvScale);}}
        if(task.kind==='lightmap'&&!found.compatibleRuntime){
          texture.userData.nativeLightmapSource=inspection.sha256;
          texture.userData.nativeLightmapKey=task.key;
        }
        texture.userData.rgbaBytes=byteCount;
        if(task.kind==='shader'&&!found.compatibleRuntime)texture.userData.originalBitmapId=task.bitmapTagId;
        if(found.recoveredResourceProjectId)texture.userData.originalResourceProject=found.recoveredResourceProjectId;
        if(found.compatibleRuntime)texture.userData.runtimePreview={runtime:found.compatibleRuntime,sourceSha256:found.compatibleSourceSha256,bitmapTagId:found.compatibleBitmapTagId};
        texture.name=`Verified Halo ${task.kind} bitmap ${task.bitmapTagId} image ${task.imageIndex}`;
        const label=`Read-only ${found.compatibleRuntime?'compatible '+found.compatibleRuntime:found.sourceKind==='verified-resource'?'verified resource':'cache'} `+
          `#${task.bitmapTagId} image ${task.imageIndex} (${image.format})`;
        if(task.kind==='shader')shaderLoaded.set(task.shaderTagId,{texture,label});
        else if(task.kind==='lightmap')lightmapLoaded.set(task.key,{texture,label});
        else extraLoaded.set(task.key,{texture,label});
        textureBytes+=previewTextureBytes(texture);
        done++;
      }
      if(!isCurrent()){discard();return;}
      // Commit only once all requested source identities have been checked;
      // the state updater still refuses to replace an image added by hand.
      if(shaderLoaded.size){
        const originalAssignments = new Set(Object.keys(texturesRef.current).map(Number));
        setShaderTextures(previous=>{
          const next={...previous};
          for(const [id,item] of shaderLoaded){
            if(next[id])item.texture.dispose();else next[id]=item.texture;
          }
          return next;
        });
        setTextureNames(previous=>{
          const next={...previous};
          for(const [id,item] of shaderLoaded)if(!originalAssignments.has(id) && !next[id])next[id]=item.label;
          return next;
        });
      }
      if(lightmapLoaded.size){
        const originalAssignments = new Set(Object.keys(lightmapsRef.current));
        setLightmapTextures(previous=>{
          const next={...previous};
          for(const [key,item] of lightmapLoaded){
            if(next[key])item.texture.dispose();else next[key]=item.texture;
          }
          return next;
        });
        setLightmapNames(previous=>{
          const next={...previous};
          for(const [key,item] of lightmapLoaded)if(!originalAssignments.has(key) && !next[key])next[key]=item.label;
          return next;
        });
      }
      if(extraLoaded.size)setExtraTextures(previous=>({...previous,...Object.fromEntries([...extraLoaded].map(([key,item])=>[key,item.texture]))}));
      if(done&&!automatic)setViewMode('render');
      setTextureFailures(previous=>automatic?[...new Map([...previous,...failures].map(f=>[`${f.bitmapTagId}:${f.imageIndex}:${f.code}`,f])).values()]:failures);
      if(!automatic)notify(`${done} texture slots loaded${failures.length ? `; ${summarizeTextureFailures(failures)}` : ''}. More images can be loaded with another click.`);
    } catch(error) {
      discard();
      if(isCurrent())notify(`Verified material batch refused: ${String(error)}. No original Halo files changed.`);
    } finally {
      for(const id of reservedShaderIds)bitmapRequests.current.delete(id);
      if(reservedShaderIds.length)setLoadingOwnedBitmap(old=>{
        const next={...old};for(const id of reservedShaderIds)delete next[id];return next;
      });
      // Do not allow overlapping native map snapshots after cancel or a
      // project switch; release the lock only when the read has actually ended.
      autoPreviewBusy.current=false;
      setAutoPreviewLocked(false);
      if(isCurrent())setAutoPreviewProgress({kind,done,total:tasks.length,failed,active:false});
      else setAutoPreviewProgress(null);
    }
  }

  function cancelAutoPreview() {
    // The in-flight snapshot is read-only and cannot be interrupted via
    // Tauri, but its response and textures will be ignored. The busy flag
    // remains true until the already-started native command settles.
    autoPreviewEpoch.current++;
    setAutoPreviewProgress(old=>old?{...old,active:false}:old);
    notify('Automatic material preview canceled. The in-flight read will be discarded.');
  }

  /** Index-only resource audit. Does not extract pixels or modify a map. */
  async function checkResourceIndex() {
    if (!native || !project.source || auditingResources) return;
    setAuditingResources(true);
    setResourceAudit(null);
    const expectedProject = project.id;
    const expectedMap = inspection?.sha256;
    const expectedResource = bitmapResourceSha256(project.source);
    try {
      const report = await call<ResourceMapAudit>('audit_owned_bitmap_resources',{projectId:expectedProject});
      if (expectedProject !== currentProjectRef.current || expectedMap !== currentInspectionRef.current ||
          !expectedResource || report.resourceSha256 !== expectedResource.toLowerCase()) {
        notify('Project/map/resource changed during shared-resource audit; report discarded.'); return;
      }
      setResourceAudit(verifyResourceAudit(report, expectedResource));
      notify(`Verified bitmaps.map index: ${report.resourceCount} entries, ${report.exactBitmapPathMatches} unique exact bitmap-path matches. This does not prove external pixels are decodable.`);
    } catch (error) { notify(`Resource index audit unavailable: ${String(error)}. Choose the original source resources in Build.`); }
    finally { setAuditingResources(false); }
  }

  function clearLocalImage(id:number) {
    localImageRequests.current.delete(id);
    const previous=inspectorImagesRef.current[id];
    if(!previous)return;
    const next={...inspectorImagesRef.current};
    delete next[id];
    inspectorImagesRef.current=next;
    setInspectorImages(next);
    previous.texture.dispose();
  }

  // Scene and Shared tag use the same temporary layer. Keep the map's own pixels
  // underneath, so clearing a preview immediately reveals the current native edit.
  async function previewLocalImages(assignments: {shaderTagId:number;fileIndex:number}[], files:File[], valid?:()=>boolean) {
    const requests=localImageRequests.current, token=Symbol(), source=inspection?.sha256;
    const current=()=>source && currentInspectionRef.current===source && currentProjectRef.current===project.id && (!valid||valid());
    for(const {shaderTagId} of assignments)requests.set(shaderTagId,token);
    const loaded:typeof inspectorImages={}, decoded=new Map<number,THREE.Texture>();
    let failure='', failed=0;
    try {
      for(const {shaderTagId:id,fileIndex} of assignments) {
        if(!current())break;
        if(requests.get(id)!==token)continue;
        const file=files[fileIndex];
        try {
          const texture=decoded.get(fileIndex)?.clone() ?? await loadUserShaderTexture(file);
          if(!current()||requests.get(id)!==token){texture.dispose();continue;}
          const metadata=lookupTag(inspection?.tags,id)?.shaderPreview;
          texture.userData.alphaTest=!!metadata?.alphaTest;
          texture.repeat.set(...(metadata?.uvScale??[1,1] as const));
          withinTextureBudget(texture,inspectorImagesRef.current[id]?.texture);
          loaded[id]={file,texture};
          if(!decoded.has(fileIndex))decoded.set(fileIndex,texture);
        } catch(error) {
          if(valid)throw error;
          failure=error instanceof Error?error.message:String(error);
          failed++;
        }
      }
      const next={...inspectorImagesRef.current};
      const applied:number[]=[];
      for(const [key,image] of Object.entries(loaded)){
        const id=Number(key);
        if(!current()||requests.get(id)!==token){image.texture.dispose();continue;}
        next[id]?.texture.dispose();
        next[id]=image;
        applied.push(id);
      }
      if(applied.length){
        inspectorImagesRef.current=next;
        setInspectorImages(next);
        setViewMode('render');
      }
      return {applied,failed,failure};
    } finally {
      for(const {shaderTagId:id} of assignments)if(requests.get(id)===token)requests.delete(id);
    }
  }

  async function attachShaderTexture(id:number,file:File,valid?:()=>boolean) {
    const {applied,failure}=await previewLocalImages([{shaderTagId:id,fileIndex:0}],[file],valid);
    if(valid)return;
    if(failure)notify('Cannot preview image. '+failure);
    else if(applied.length)notify('Previewing '+file.name+'. Clear preview to restore the map image.');
  }

  function inspectorBitmapPreview(shader:Tag) {
    if(cinematic||!renderAvailable||!project.source)return undefined;
    return {
      file:inspectorImages[shader.id]?.file,
      load:(file:File,valid:()=>boolean)=>attachShaderTexture(shader.id,file,valid),
      clear:()=>clearLocalImage(shader.id),
    };
  }

  async function attachLightmapPage(bspIndex: number, page: number, file: File) {
    let key: string;
    try { key = lightmapPageKey(bspIndex, page); }
    catch (error) { notify(`Invalid lightmap address: ${String(error)}`); return; }
    const sourceHash = inspection?.sha256;
    const projectIdAtStart = project.id;
    if (!inspectLightmapPages(resolveBspMesh(inspection, 'render', -1)).some(p => p.key === key && p.withRealUvs)) {
      notify(`${key} has no validated secondary UV stream in this map; assignment refused.`); return;
    }
    try {
      const texture = await loadUserShaderTexture(file);
      if (!sourceHash || sourceHash !== currentInspectionRef.current || projectIdAtStart !== currentProjectRef.current) {
        texture.dispose(); notify('Source project or map changed during lightmap decoding; assignment discarded.'); return;
      }
      // This is a local preview, not a reproduction of Halo radiosity or shader blending.
      withinTextureBudget(texture,lightmapsRef.current[key]);
      texture.channel = 1;
      setLightmapTextures(old => {old[key]?.dispose();return {...old,[key]:texture};});
      setLightmapNames(old => ({...old,[key]:file.name}));
      setViewMode('render');
      notify(`Local lightmap attached to BSP ${bspIndex + 1}, page ${page}; game shader lighting remains approximate.`);
    } catch(error) { notify(`Cannot attach local lightmap image: ${String(error)}`); }
  }

  /** Assign only uniquely identified BSP+page files from user-supplied images.
   * Never carry an ambiguous page image across different BSPs.
   */
  async function attachLocalLightmapBatch(files: File[]) {
    if (!inspection || !files.length) return;
    const sourceHash = inspection.sha256;
    const projectIdAtStart = project.id;
    try {
      const matches = matchLocalLightmapPages(inspectLightmapPages(resolveBspMesh(inspection, 'render', -1)),files);
      if (!matches.assignments.length) {
        notify(`No unambiguous lightmap images matched: ${matches.skipped.length} skipped.`); return;
      }
      const loaded: Record<string,THREE.Texture> = {};
      const names: Record<string,string> = {};
      let failures = 0;
      for (const assignment of matches.assignments) {
        try {
          const texture = await loadUserShaderTexture(files[assignment.fileIndex]);
          texture.channel = 1;
          withinTextureBudget(texture,lightmapsRef.current[assignment.key],Object.values(loaded));
          loaded[assignment.key] = texture;
          names[assignment.key] = assignment.filename;
        } catch { failures++; }
      }
      if (sourceHash !== currentInspectionRef.current || projectIdAtStart !== currentProjectRef.current) {
        Object.values(loaded).forEach(t => t.dispose());
        notify('Source map changed during lightmap decoding; the batch was discarded.'); return;
      }
      setLightmapTextures(old => {
        for(const key of Object.keys(loaded)) old[key]?.dispose();
        return {...old,...loaded};
      });
      setLightmapNames(old => ({...old,...names}));
      if (Object.keys(loaded).length) setViewMode('render');
      notify(`${Object.keys(loaded).length} BSP-specific lightmaps paired; ${matches.skipped.length} skipped, ${failures} unreadable. Original cache unchanged.`);
    } catch (error) { notify(`Lightmap batch rejected: ${String(error)}`); }
  }

  /** Convert only a user-selected DDS image into a local, uncompressed TIFF source.
   * This is source preparation, not a verified H1 Tool/Invader bitmap compile.
   * No installed game files or project state are touched.
   */
  async function exportLocalDdsTiff(file: File) {
    if (!/\.dds$/i.test(file.name) || !file.size || file.size > 96*1024*1024) {
      notify('Select one local DDS file within the 96 MiB source preview limit.'); return;
    }
    try {
      const image = decodeHaloDds(await file.arrayBuffer());
      const output = encodeHaloSourceTiff(image);
      const copy = new Uint8Array(output.byteLength); copy.set(output);
      const stem = file.name.replace(/\.dds$/i, '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 50) || 'local_texture';
      const url = URL.createObjectURL(new Blob([copy.buffer], { type:'image/tiff' }));
      try {
        const link = document.createElement('a'); link.href = url;
        link.download = `${stem}.tif`; link.rel = 'noopener';
        document.body.appendChild(link); link.click(); link.remove();
      } finally { setTimeout(() => URL.revokeObjectURL(url), 2000); }
      notify(`Prepared ${image.width}×${image.height} local RGBA TIFF source. Import it into your own Editing Kit workspace; game/tool compilation is not verified.`);
    } catch (error) { notify(`DDS-to-TIFF source export rejected: ${String(error)}`); }
  }

  /** The user selects source image files; never enumerate Halo directories or guess a mapping. */
  async function attachLocalTextureBatch(files: File[]) {
    if (!inspection || !files.length) return;
    try {
      const ids = shaderLegend(resolveBspMesh(inspection, 'render', -1)).map(x => x.tagId);
      const {assignments} = matchLocalShaderTextures(inspection, ids, files);
      if (!assignments.length) {
        notify('No unique names matched. Select a material below and choose its image directly.');
        return;
      }
      const {applied,failed,failure}=await previewLocalImages(assignments,files);
      if (inspection.sha256!==currentInspectionRef.current || project.id!==currentProjectRef.current)return;
      const unused=files.length-new Set(assignments.map(match=>match.fileIndex)).size;
      if(applied.length)setMaterialId(applied.find(id=>materials.some(entry=>entry.tagId===id))??applied[0]);
      notify([applied.length+' material previews',unused?unused+' unmatched files':'',
        failed?failed+' could not load. '+failure:'','Original images unchanged.'].filter(Boolean).join(' · '));
    } catch (error) { notify('Cannot match textures. '+String(error)); }
  }

  const currentInspectionRef = useRef(inspection?.sha256);
  currentInspectionRef.current = inspection?.sha256;
  const currentProjectRef = useRef(project.id);
  currentProjectRef.current = project.id;
  const currentResourceRef = useRef(bitmapResourceSha256(project.source));
  currentResourceRef.current = bitmapResourceSha256(project.source);
  const textureScope=textureResourceScope(project.source);
  const currentTextureScopeRef=useRef(textureScope);
  currentTextureScopeRef.current=textureScope;
  const chosen = renderProject.scene.find((o) => o.id === selected);
  const collisionReadback=useSelectionCollision(native&&activity.active&&viewMode==='collision'&&!cinematic,project,chosen);
  const vrTag=useMemo(()=>{
    const object=project.scene.find(entry=>entry.id===selected&&entry.visible);
    if(!inspection||project.source?.sha256!==inspection.sha256||!object)return undefined;
    const model=object.sourceModel;
    if(model&&(model.projectId!==project.id||model.sourceSha256!==inspection.sha256))return undefined;
    const tag=lookupTag(inspection.tags,model?.tagId??object.tagId);
    return tag?.external?undefined:tag;
  },[inspection,project.id,project.scene,project.source?.sha256,selected]);
  const vrLayout=useMemo(()=>{
    if(!xrActive||!inspection||!project.forgeSidecar)return null;
    try{return inspectForgeSidecar(project.forgeSidecar,inspection);}
    catch{return null;}
  },[xrActive,project.forgeSidecar,inspection]);
  const placement=selected?vrLayout?.properties.get(selected):undefined;
  const vrFields=useMemo(()=>[
    ...(placement?[
      {key:'hmv-physics',label:'Forge physics',value:placement.physics,unit:''},
      {key:'hmv-team',label:'Forge team',value:placement.team===-1?'Unassigned':placement.team===0?'Red':placement.team===1?'Blue':'Team '+placement.team,unit:''},
      {key:'hmv-start',label:'Place at start',value:placement.placeAtStart?'Yes':'No',unit:''},
      {key:'hmv-delay',label:'Respawn delay',value:placement.respawnSeconds,unit:'s'},
    ]:[]),
    ...(vrTag?.fields
    .filter(field=>field.kind!=='reference'&&!field.key.startsWith('vehicle-spawn-flags-')&&!/^(?:pickup|start)-\d+-/.test(field.key)&&field.max>field.min)
    .map(field=>({key:field.key,label:field.label,value:fieldValue(project,vrTag,field),unit:field.unit}))??[])],[project,vrTag,placement]);
  const xrReview=!!(nativeSourceScope||nativeAiStart?.active||nativeVolume?.active||nativeCommand?.active||nativeCamera?.active||pickTarget);
  const vrMayEdit=()=>activity.active&&immersiveWritable&&!xrReview&&!forgeLivePreview&&!ortho;
  const previewTarget=project.buildTargets?.find(target=>target.id===project.activeBuildTarget);
  const cePreviewTarget=previewTarget?.builder==='invader-ce'&&['haloCustomEdition','chupathingyCe'].includes(previewTarget.runtimeId);
  const ceCopyPlay=!project.activeBuildTarget&&inspection?.header.version===609&&inspection.header.scenarioType===1;
  const ceSourceBuild=!cinematic&&ceSource;
  const sceneryAsset=ceSourceBuild&&!nativeSourceScope&&chosen?.assetId&&chosen.kind==='Workshop mesh'&&!originals.has(chosen.id)
    ?project.assets.find(asset=>asset.id===chosen.assetId&&asset.kind==='obj'):undefined;
  const sceneryPlacementIds=useMemo(()=>sceneryAsset&&chosen
    ?[chosen.id,...project.scene.filter(row=>row.assetId===sceneryAsset.id&&row.id!==chosen.id).map(row=>row.id)]
    :undefined,[project.scene,sceneryAsset,chosen?.id]);
  const nearChoices=useMemo(()=>sceneryAsset ? nearModelChoices(project,sceneryAsset) : [],[project,sceneryAsset]);
  function changeNearModel(near?:Project['assets'][number], pixels?:number){
    if(!sceneryAsset||!immersiveWritable||selectionChanged()||groupSelection.length>1)return;
    try {
      const next=assignNearModel(project,sceneryAsset,near,pixels);
      if(next!==project)edit(next,near?'Set CE near model and switch size':'Remove CE near model');
    } catch(error){notify(String(error));}
  }
  const missingSlots=native&&sceneryAsset&&assetMeshes[sceneryAsset.id]&&groupSelection.length<=1
    ?missingArtwork(sceneryAsset,assetMeshes[sceneryAsset.id],sceneryShaders,project.ceSceneryMaterials?.[sceneryAsset.id]):[];
  function changeSceneryShader(material:string,path:string,fill=false){
    if(!sceneryAsset||!immersiveWritable||selectionChanged()||groupSelection.length>1)return;
    try {
      if(fill){
        const filled=fillCeMaterials(project,sceneryAsset,material);
        if(filled!==project)edit(filled,'Fill unassigned materials from '+material);
        return;
      }
      const next=assignCeShader(project,sceneryAsset,material,path);
      if(next!==project)edit(next,(path?'Assign':'Clear')+' CE shader for '+material);
    } catch(error){notify(String(error));}
  }
  // Mirror native_asset_imports::find. A preview mesh alone is not a native placement.
  function ceImport(object:SceneObject) {
    const source=object.sourceModel;
    return ceSourceBuild&&!!source&&!originals.has(object.id)&&object.sourceOffset===null&&object.rotationOffset===null&&
      !object.assetId&&project.nativeAssetImports?.some(binding=>binding.sourceProjectId===source.projectId&&
        binding.sourceSha256===source.sourceSha256&&binding.tagId===source.tagId&&
        binding.tagClass===source.class&&binding.tagPath===source.path);
  }
  const ceImportSelected=!!chosen&&!!ceImport(chosen);
  const ceOriginal=ceSourceBuild&&!nativeSourceScope&&chosen?originals.get(chosen.id):undefined;
  // A mode toggle edits the original scenario row, independently of the
  // source-kit transform controls. Never attach it to a replacement vehicle.
  const vehicleOriginal=!cinematic&&!nativeSourceScope&&!project.quickForge&&chosen?.kind==='Vehicle'
    ? originals.get(chosen.id) : undefined;
  const vehicleRule=useMemo(()=>vehiclePlacementRule(project,inspection,vehicleOriginal,chosen,!!ceOriginal),
    [vehicleOriginal,chosen,ceOriginal,inspection,project.source,project.bspAssembly]);
  const ceGroup=!!ceSourceBuild&&!nativeSourceScope&&groupSelection.length>1&&groupSelection.some(id=>originals.has(id));
  const ceTags=useMemo(()=>ceSourceBuild?new Map(inspection?.tags.map(tag=>[tag.id,tag])):undefined,[ceSourceBuild,inspection]);
  function supportsCePose(original:SceneObject) {
    if(original.sourceOffset==null||original.rotationOffset==null)return false;
    if(original.kind==='Player spawn')return original.tagId==null;
    const tag=original.tagId==null?undefined:ceTags?.get(original.tagId);
    return !!tag&&tag.class===cePlacementClasses[original.kind]&&(original.kind!=='Netgame item'||!tag.external);
  }
  const cePoseLocked=!!ceOriginal&&!supportsCePose(ceOriginal)||ceGroup&&groupSelection.some(id=>{
    const original=originals.get(id);
    return !!original&&!supportsCePose(original);
  });
  const cePoseChanged=!!ceOriginal&&!!chosen&&(['position','rotation'] as const).some(key=>
    chosen[key].some((value,i)=>value!==ceOriginal[key][i]));
  const ceMetadataChanged=!!ceOriginal&&!!chosen&&(chosen.name!==ceOriginal.name||
    chosen.visible!==ceOriginal.visible||chosen.scale.some((value,i)=>value!==ceOriginal.scale[i]));
  function validateCePose(object:SceneObject) {
    if(ceSourceBuild&&object.assetId&&object.position.some(value=>Math.abs(value)>2048))
      throw Error('CE scenery coordinates must be between −2048 and 2048.');
    const original=ceSourceBuild&&originals.get(object.id);
    if(!original)return;
    if(!supportsCePose(original))throw Error('This original placement has no supported CE transform.');
    if(object.position.some(value=>Math.abs(value)>2048))throw Error('CE placement coordinates must be between −2048 and 2048.');
    if(yawOnlyKinds.includes(original.kind)&&object.rotation.slice(1).some(angle=>angle!==0))
      throw Error('Player spawns and netgame items support yaw only.');
  }
  function changeVehicleModes(value:number){
    if(!vehicleRule||!immersiveWritable||selectionChanged()||cePoseLocked||groupSelection.length>1)return;
    const {tag,field}=vehicleRule;
    try{edit(setTagValue(project,tag,field,value),'Change vehicle game modes');}
    catch(error){notify(String(error));}
  }
  function restorePlacement(){
    if(!ceOriginal||!chosen||!immersiveWritable||selectionChanged()||groupSelection.length>1)return;
    edit({...project,scene:project.scene.map(object=>object.id===chosen.id
      ? {...object,position:ceOriginal.position,rotation:ceOriginal.rotation,name:ceOriginal.name,
        visible:ceOriginal.visible,scale:ceOriginal.scale}:object)},'Restore placement');
  }
  const cePickup=ceImportSelected&&inspection?.header.scenarioType===1&&
    ['weap','eqip','itmc'].includes(chosen?.sourceModel?.class??'');
  const yawOnly=cePickup||!!chosen&&yawOnlyKinds.includes(chosen.kind);
  const originalPickup=!cinematic&&!nativeSourceScope&&chosen?.kind==='Netgame item'
    ? originals.get(chosen.id) : undefined;
  const pickupRule=useMemo(()=>groupSelection.length>1?undefined:nativePickupRule(project,inspection,originalPickup,chosen),
    [groupSelection.length,project,inspection,originalPickup,chosen]);
  const startGroup=useMemo(()=>{
    if(!chosen||chosen.kind!=='Player spawn'||cinematic||nativeSourceScope||cePoseLocked||!immersiveWritable)return;
    if(groupSelection.length<2)return nativeStartGroup(project,inspection,originals,[chosen]);
    const ids=new Set(groupSelection);
    if(!ids.has(chosen.id))return;
    const rows=project.scene.filter(row=>ids.has(row.id));
    if(rows.length!==groupSelection.length)return;
    return nativeStartGroup(project,inspection,originals,rows);
  },[groupSelection,cinematic,nativeSourceScope,cePoseLocked,immersiveWritable,chosen,project,inspection,originals]);
  function changeStarts(change:Parameters<typeof editStartGroup>[2]){
    if(!startGroup||selectionChanged()||!immersiveWritable)return;
    try{
      const next=editStartGroup(project,startGroup,change);
      if(next!==project)edit(next,change==='reset'?'Reset player starts':'Edit player starts');
    }catch(error){notify(String(error));}
  }
  const startFields=startGroup&&<PlayerStartFields key={JSON.stringify([chosen?.id,...groupSelection])}
    group={startGroup} apply={changeStarts}/>;
  const pickupGroup=useMemo(()=>{
    if(groupSelection.length<2||!originalPickup||cinematic||nativeSourceScope||cePoseLocked||
      !immersiveWritable||!chosen||!groupSelection.includes(chosen.id))return;
    const ids=new Set(groupSelection);
    const rows=project.scene.filter(row=>ids.has(row.id));
    if(rows.length!==groupSelection.length)return;
    return nativePickupGroup(project,inspection,originals,rows);
  },[groupSelection,originalPickup,cinematic,nativeSourceScope,cePoseLocked,immersiveWritable,chosen,project,inspection,originals]);
  function changeSelectedPickups(change:Parameters<typeof editPickupGroup>[2]){
    if(!pickupGroup||selectionChanged()||!immersiveWritable)return;
    try{
      const next=editPickupGroup(project,pickupGroup,change);
      if(next!==project)edit(next,change==='reset'?'Reset selected pickups':'Edit selected pickups');
    }catch(error){notify(String(error));}
  }
  const canSelectSpawnRules=!cinematic&&!nativeSourceScope&&immersiveWritable&&!project.bspAssembly&&
    !project.quickForge&&inspection?.header.scenarioType===1&&[609,13].includes(inspection.header.version)&&
    !inspection.header.compressed&&!inspection.header.extended&&!inspection.header.legacyTagSizeRepair&&
    project.source?.sha256===inspection.sha256;
  const spawnRows=useMemo(()=>{
    if(!canSelectSpawnRules||!inspection)return;
    const tag=inspection.tags.find(t=>t.class==='scnr'&&!t.external&&t.path===inspection.scenarioPath);
    if(!tag)return;
    const ids=new Map<string,string>();
    const starts=new Set<string>();
    for(const field of tag.fields){
      const start=/^start-(\d+)-team$/.exec(field.key);
      if(start)starts.add('spawn-'+start[1]);
      const row=/^pickup-(\d+)-flags$/.exec(field.key);
      if(!row)continue;
      const id='netgame-equipment-'+row[1];
      const collection=lookupTag(inspection.tags,originals.get(id)?.tagId);
      if(collection?.class==='itmc'&&!collection.external)ids.set(id,collection.path.replaceAll('\\','/'));
    }
    return {ids,starts,tagId:tag.id};
  },[canSelectSpawnRules,inspection,originals]);
  const pickupIds=spawnRows?.ids;
  const playStarts=useMemo(()=>ceCopyPlay&&spawnRows&&inspection
    ?nativeStartAvailability(project.tagEdits,inspection):undefined,
    [ceCopyPlay,spawnRows,inspection,project.tagEdits]);
  const startTeams=useMemo(()=>{
    const names=new Map<string,string>();
    if(spawnRows)for(const e of project.tagEdits){
      if(e.tagId!==spawnRows.tagId)continue;
      const match=/^start-(\d+)-team$/.exec(e.fieldKey);
      if(match&&(e.value===0||e.value===1))names.set('spawn-'+match[1],e.value===0?'Red':'Blue');
    }
    return names;
  },[spawnRows,project.tagEdits]);
  const importedSettings=cePickup?(chosen?.sourceModel?.pickup??{
    respawnSeconds:30,levitate:false,pickupModes:['allGames'],
  }):null;
  const pickupSettings=pickupRule??importedSettings;
  function editPickup(fields:'reset'|{respawnSeconds?:number;levitate?:boolean;pickupModes?:string[]}) {
    if(pickupRule){
      if(!immersiveWritable||selectionChanged()||cePoseLocked||groupSelection.length>1)return;
      try{edit(editNativePickup(project,pickupRule,fields),fields==='reset'?'Reset pickup':'Edit pickup settings');}
      catch(error){notify(String(error));}
      return;
    }
    if(fields==='reset')return;
    if(!importedSettings||!chosen?.sourceModel||!immersiveWritable||nativeSourceScope)return;
    const sourceModel={...chosen.sourceModel,pickup:{...importedSettings,...fields}};
    edit({...project,scene:project.scene.map(object=>object.id===chosen.id?{...object,sourceModel}:object)},
      'Edit imported pickup '+chosen.name);
  }
  const vrStatus=!xrAvailable
    ? ({checking:'Checking for a headset…',unsupported:'This editor window does not expose immersive WebXR.',
      disconnected:'No immersive headset detected. Wake it and check your active OpenXR runtime.',
      error:'The headset check failed. Check your OpenXR runtime and retry.'}[xrAvailability as Exclude<typeof xrAvailability,'ready'>])
    : !immersiveWritable ? 'Choose Edit here to take ownership of this map.'
    : ortho ? 'Switch the viewport to Perspective.'
    : xrReview||forgeLivePreview ? 'Close the placement, BSP, or Live Link review before entering.'
    : 'Headset detected. Use the left stick to fly, the right stick for turns and height, grip to recall the palette and trigger to select.';
  const authoredNames = inspection?.sha256 === project.source?.sha256
    ? inspection?.authoredObjectNames : undefined;
  function authoredName(object: SceneObject) {
    const name = authoredNames?.[object.id];
    const team=startTeams.get(object.id);
    if(team&&object.kind==='Player spawn'&&object.sourceOffset!=null&&
      originals.get(object.id)?.sourceOffset===object.sourceOffset&&!object.sourceModel&&!object.assetId)
      return (name??object.name).replace(/ · team \d+$/i,'')+' · '+team;
    if (!name || object.sourceModel || object.sourceOffset == null) return undefined;
    const original = originals.get(object.id);
    return original?.sourceOffset === object.sourceOffset && original.tagId === object.tagId
      ? name : undefined;
  }
  const selectedAuthoredName = chosen ? authoredName(chosen) : undefined;
  const nativeMarkers = useMemo(() => {
    if (!inspection || inspection.sha256 !== project.source?.sha256) return [];
    const ai = inspection.encounters.flatMap((encounter, encounterIndex) =>
      (encounter.details?.squads ?? []).flatMap((squad, squadIndex) =>
        squad.startingLocations.map((start, index) => ({
          id: `${inspection.sha256}:ai:${encounterIndex}:${squadIndex}:${index}`,
          label: `${encounter.name} / ${squad.name} / Start ${index + 1}`,
          category: 'AI spawns',
          position: start.position,
          rotation: undefined,
          dimensions: undefined,
        }))));
    const triggers = (inspection.triggerVolumes ?? []).map((volume, index) => ({
      id: `${inspection.sha256}:trigger:${index}`,
      label: volume.name || `Trigger ${index + 1}`,
      category: 'Trigger volumes',
      position: volume.geometry ? volumeCenter(volume.geometry) : undefined,
      rotation: volume.geometry ? volumeQuaternion(volume.geometry) : undefined,
      dimensions: volume.geometry?.dimensions,
    }));
    return [...ai, ...triggers];
  }, [inspection, project.source?.sha256]);
  const selectedMarker = nativeMarkers.find(marker => marker.id === selected);
  const selectOutlinerObjects = (ids: string[], additive = false) => {
    if (placingLoot || performance.now() < suppressMarqueeClick.current) return;
    const current = groupSelection.length ? groupSelection : chosen ? [chosen.id] : [];
    const next = additive ? (current.includes(ids[0]) ? current.filter(id => id !== ids[0]) : [...current, ...ids]) : ids;
    setSelected(next.includes(ids[0]) ? ids[0] : next.at(-1) ?? null, undefined, false);
    setGroupSelection(next.length > 1 ? next : []);
    if(next.length>1){
      const visibleIds=new Set(viewportProject.scene.map(object=>object.id));
      if(next.some(id=>!visibleIds.has(id)))setBsp(-1);
    }else if(next.length&&!viewportProject.scene.some(object=>object.id===next[0]))setBsp(-1);
  };
  const focusOutliner=useOutlinerFocus(project.id,'world',activity.active&&!cinematic&&!xrActive,(kind,id)=>{
    if(cameraLocked||externalCameraAuthority||cinematic||xrActive)return;
    if(kind==='object'){
      const object=project.scene.find(item=>item.id===id);
      if(!object)return;
      selectOutlinerObjects([id]);
      frameOutliner(null);
    }else if(kind==='marker'){
      const marker=nativeMarkers.find(item=>item.id===id);
      if(marker?.position){setSelected(id,undefined,false);frameOutliner(marker.position,marker.dimensions);}
    }else if(kind==='bsp'){
      const index=Number(id);
      if(!Number.isInteger(index)||index<0||index>=(inspection?.mesh.parts?.length??0))return;
      setSelected(null,undefined,false);setBsp(index);frameOutliner();
    }
  });

  const toggleOutlinerObject=(object:SceneObject)=>{
    if(ceSourceBuild&&originals.has(object.id))return;
    if(object.visible&&(ceImport(object)||ceSourceBuild&&object.assetId)){
      notify('CE imports must stay visible to compile. Use Remove in Details to omit this placement, then Undo to restore it.');
      return;
    }
    edit({...project,scene:project.scene.map(value =>
      value.id===object.id ? {...value,visible:!value.visible} : value)}, `Toggle visibility: ${object.name}`);
  };
  // Keep cached rows bound to current history, camera and selection actions.
  const outlinerActions=useRef({select:selectOutlinerObjects,focus:focusOutliner,toggle:toggleOutlinerObject,show:inspector.show});
  useLayoutEffect(()=>{
    outlinerActions.current={select:selectOutlinerObjects,focus:focusOutliner,toggle:toggleOutlinerObject,show:inspector.show};
  });
  const showPlacements=keepOutliner||!library;
  const placementLabel=useMemo(()=>modelLabels(project.assets),[project.assets]);
  const placementRows=useMemo(()=>{
    const matches=outlinerFilter(query);
    const placementGroups = new Map<string, SceneObject[]>();
    if (showPlacements) {
      for (const object of project.scene) {
        const category = ({'Player spawn':'Player spawns', Scenery:'Scenery', Vehicle:'Vehicles', Weapon:'Weapons',
          Equipment:'Equipment', Biped:'Bipeds', 'Netgame item':'Item spawns'} as Record<string,string>)[object.kind] ?? object.kind;
        if (!matches(category, object.kind, placementLabel(object), authoredName(object),
          object.kind==='Netgame item'?pickupIds?.get(object.id):undefined)) continue;
        const group = placementGroups.get(category);
        if (group) group.push(object);
        else placementGroups.set(category, [object]);
      }
    }
    const selectedIds=new Set(groupSelection);
    return [...placementGroups].map(([category, objects]) =>
      <OutlinerGroup projectId={project.id} searching={!!query.trim()} key={category} label={category} count={objects.length}
        select={() => outlinerActions.current.select(objects.map(object => object.id))}>
        {category==='Player spawns'&&spawnRows&&objects.length>1&&
          objects.every(row=>spawnRows.starts.has(row.id)&&originals.has(row.id)&&!row.sourceModel&&!row.assetId)&&
          <button type="button" className="small-button" onClick={()=>{
            outlinerActions.current.select(objects.map(object=>object.id));
            outlinerActions.current.show('details');
          }}>{query.trim()?'Edit matching player spawns':'Edit all player spawns'}</button>}
        {category==='Item spawns'&&pickupIds&&objects.length>1&&
          objects.every(row=>pickupIds.has(row.id)&&originals.has(row.id)&&!row.sourceModel&&!row.assetId)&&
          <button type="button" className="small-button" onClick={()=>{
            outlinerActions.current.select(objects.map(object=>object.id));
            outlinerActions.current.show('details');
          }}>{query.trim()?'Edit matching item spawns':'Edit all item spawns'}</button>}
        {objects.map(object => {
          const active = object.id === selected || selectedIds.has(object.id);
          return <div className={`object-row ${active ? 'selected' : ''}`} key={object.id}
            data-object-id={object.id} data-asset-id={object.assetId??undefined} data-import-tag-path={object.sourceModel?.path}>
            <button className="object-name" type="button" aria-pressed={active}
              title={placementLabel(object)+' - Double-click to frame in the viewport'}
              onClick={event => {
                const ids = event.shiftKey ? outlinerRange(objects.map(row => row.id), chosen?.id, object.id) : [object.id];
                outlinerActions.current.select(ids, !event.shiftKey && (event.ctrlKey || event.metaKey));
                if(query.trim()&&(pickupIds?.has(object.id)||spawnRows?.starts.has(object.id))&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey)
                  outlinerActions.current.show('details');
              }}
              onDoubleClick={() => outlinerActions.current.focus('object',object.id)}>
              <Box size={13} style={{color:colors[object.kind]}} />
              <span>{authoredName(object) ?? object.name}</span>
            </button>
            <button className="visibility" type="button" aria-label={`${object.visible ? 'Hide' : 'Show'} ${object.name}`}
              disabled={!!ceSourceBuild&&originals.has(object.id)}
              title={ceSourceBuild&&originals.has(object.id)?'CE builds keep the original visibility.':undefined}
              onClick={() => outlinerActions.current.toggle(object)}>
              {object.visible ? <Eye size={12} /> : <EyeOff size={12} />}
            </button>
          </div>;
        })}
      </OutlinerGroup>);
  },[showPlacements,placementLabel,project.scene,project.id,query,authoredNames,originals,selected,groupSelection,chosen?.id,ceSourceBuild,pickupIds,spawnRows,startTeams]);
  const selectNativeMarker = (id: string) => setSelected(id, undefined, false);

  const campaignForgeMap = inspection?.header.version === 5 && inspection.header.scenarioType === 0 &&
    !project.quickForge && project.source?.sha256 === inspection.sha256;
  const canOpenCampaignLink = campaignForgeMap && !!selectedAuthoredName && chosen?.kind === 'Scenery';
  const animationTagId = chosen?.sourceModel
    ? chosen.sourceModel.projectId === project.id && chosen.sourceModel.sourceSha256 === inspection?.sha256
      ? chosen.sourceModel.tagId : null
    : chosen?.tagId;
  const bipedAnimationTag = onBipedAnimations && inspection?.tags.find(tag => tag.id === animationTagId
    && tag.class === 'bipd' && !tag.external && tag.references.some(reference => reference.label === 'Animation graph'));
  const canEditForgeLayout = !!inspection && supportsForgeLayout(project, inspection);
  const canOpenForgeLive = canEditForgeLayout && inspection?.header.version === 5 && !!chosen && isHmvPlacement(project, chosen);
  const hmvSelected = !!chosen && isHmvPlacement(project, chosen);
  const fixedScale=hmvSelected||ceImportSelected||!!ceOriginal||ceGroup;
  const objectMode=ceGroup||fixedScale&&mode==='scale'?'translate':mode;
  const canReplace=!!chosen&&(!ceSourceBuild||(!originals.has(chosen.id)&&groupSelection.length<=1&&!nativeSourceScope));
  async function reviewObjectPlacement(object:SceneObject){
    if(!native||openingPlacement||!onReviewDevice)return;
    setOpeningPlacement(true);
    try{
      const context=await call<NativeTagContext>('native_tag_context',{projectId:project.id});
      if(context.deviceEditIssue)throw Error(context.deviceEditIssue);
      const original=context.scenarioDevices?.find(row=>deviceObjectId(row)===object.id);
      if(!original||!context.tagSha256||!project.builds.some(build=>build.id===context.buildId&&build.status==='validated'))throw Error('Build this map with matching source first, then reopen its validated native placements.');
      const view:NativeDeviceView={projectId:project.id,buildId:context.buildId,tag:context.tag,sourceSha256:context.tagSha256,original,...deviceDraft(original),active:false,focus:0};
      if(!deviceMatches(view,context)||!deviceSceneObject(view,project,inspection))throw Error('This object does not match the reviewed native placement. Rebuild and reopen the current compiled map.');
      const retained=nativeDeviceLatest.current;writeMapSession(project.id,NATIVE_DEVICE_VIEW,retained&&deviceMatches(retained,context)&&deviceObjectId(retained.original)===object.id?{...retained,active:false}:view);onReviewDevice();
    }catch(error){notify('Placement source unavailable: '+String(error)+' Use Build & playtest to connect matching source and complete a native build.');}
    finally{setOpeningPlacement(false);}
  }

  const renderAvailable = hasRenderGeometry(inspection);
  useEffect(()=>{
    setViewMode(renderAvailable ? 'render' : 'smooth');
    setBsp(0);
  },[inspection?.sha256,renderAvailable,project.id]);
  useEffect(() => {
    autoPreviewEpoch.current++;
    setAutoPreviewProgress(null);
    setLoadingOwnedBitmap({});
    setShaderTextures(previous => { Object.values(previous).forEach(t=>t.dispose()); return {}; });
    setTextureNames({});
    setLightmapTextures(previous=>{Object.values(previous).forEach(t=>t.dispose());return {};});
    setLightmapNames({});
    setExtraTextures(previous=>{Object.values(previous).forEach(t=>t.dispose());return {};});
    setTextureFailures([]);
  }, [inspection?.sha256, project.id, textureScope]);
  const gpuDraftMesh=useMemo(()=>resolveBspMesh(inspection,'render',bsp),[inspection,bsp]);
  const sourceMesh = useMemo(
    () => resolveBspMesh(inspection, viewMode, bsp, assemblyDonor.preview?.replacementSlot),
    [inspection, viewMode, bsp, assemblyDonor.preview?.replacementSlot],
  );
  const bspDraft = project.bspSurfaceDraft;
  const [extrusionDepth, setExtrusionDepth] = useState(0.35);
  const hasBspEdits = !!(bspDraft?.vertices.length || bspDraft?.extrusions?.length || bspDraft?.gaps?.length);
  const previewMesh = useMemo(() => {
    if (!sourceMesh || viewMode === 'collision' || !bspDraft || bspDraft.sourceSha256 !== inspection?.sha256) return sourceMesh;
    try {
      const edited = (bspDraft.extrusions ?? []).reduce(extrudeBspFace, applyBspVertexEdits(sourceMesh, bspDraft.vertices));
      return (bspDraft.gaps ?? []).reduce(applyBspGapFill, edited);
    }
    catch { return sourceMesh; }
  }, [sourceMesh,bspDraft,inspection?.sha256,viewMode]);
  const surfacePicks = nativeSurfacePicks(surfaceSelection).filter(pick => pickTarget ||
    (pick.sourceHash === inspection?.sha256 && (bsp < 0 || pick.bspIndex === bsp)));
  const surfacePick = surfacePicks.at(-1);
  const terrain = !cinematic && selectedId === undefined && !pickTarget && !chosen &&
    surfacePick?.sourceHash === inspection?.sha256 ? surfacePick : undefined;
  const terrainShader = terrain && lookupTag(inspection?.tags,terrain.shaderTagId);
  const selectedDefinition = !cinematic&&selectedId===undefined&&(selected||terrain||selectedLevel!==null) ? {
    key: selected ?? (terrain?'surface:'+terrain.bspIndex+':'+terrain.triangle:'bsp:'+selectedLevel),
    sourceId: chosen?.sourceModel?.projectId??project.id,
    tagId: groupSelection.length>1||surfacePicks.length>1 ? null
      : chosen?.sourceModel?.tagId??chosen?.tagId??terrainShader?.id??null,
  } : null;
  useFollowInspectedSelection(selectedDefinition, selection=>{
    const retain = keepTagReview.current;
    keepTagReview.current = false;
    if (retain && !selection) return;
    if(cinematic||selectedId!==undefined||new URLSearchParams(location.search).get('panel')==='object-tags')return;
    const picked=selectionShader.current;
    openObjectTag(selection?.tagId??null,selection?.sourceId??project.id,picked&&picked.id===selection?.key?picked.shader:undefined,false);
  });
  const materialDocument = selectedDefinition?.sourceId===project.id ? {project,inspection}
    : librarySources.flatMap(row=>row.history.current&&row.history.current.id===selectedDefinition?.sourceId
      ? [{project:row.history.current,inspection:row.inspection}]:[])[0];
  const terrainPart = terrain && (inspection?.mesh.parts ?? inspection?.renderMesh?.parts)?.[terrain.bspIndex];
  const terrainBitmap = terrain && surfacePicks.length === 1 && materialBitmapFields(terrainShader).find(field => field.key === terrainBitmapField);
  const editTerrainBitmap=useBitmapChanges({project,tags:inspection?.tags,edit,notify,
    writable:immersiveWritable && project.source?.sha256===inspection?.sha256,
    applied:(shader,field)=>{
      if(field.key==='shader-base-bitmap')inspectorBitmapPreview(shader)?.clear();
      if(renderAvailable)setViewMode('render');
    }});
  const selectRectangle = (contains: (position: Vec3) => boolean, additive: boolean) => {
    if (boxBspParts && surfacePick && previewMesh && inspection) {
      const next = marqueeBspPicks(previewMesh, inspection.sha256, surfaceMode, contains, additive ? surfacePicks : []);
      setSelectedLevel(null);
      setLocalSelected(null);
      setGroupSelection([]);
      setSurfaceSelection(next.length ? next : null);
      return;
    }
    setSelectedLevel(null);
    const visible = viewportProject.scene.filter(object => object.visible && contains(object.position)).map(object => object.id);
    const selection = additive ? [...new Set([...(selected ? [selected] : []), ...groupSelection, ...visible])] : visible;
    setSelected(selection[0] ?? null);
    setGroupSelection(selection);
  };
  const selectedLevelView = useMemo(() =>
    inspection && selectedLevel !== null ? levelSelection(inspection, project.scene, selectedLevel, nativeRegionMask) : null,
  [inspection, project.scene, selectedLevel, nativeRegionMask]);
  const selectedLevelBoxes = useMemo(() => (selectedLevelView?.bounds ?? []).map(({min, max}) =>
    new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max))), [selectedLevelView]);
  const selectedLevelBounds = useMemo(() => selectedLevelBoxes.reduce(
    (bounds, box) => bounds.union(box), new THREE.Box3()), [selectedLevelBoxes]);
  const selectCompiledLevel = (index: number) => {
    setSelected(null);
    setRouteHandles(false);
    setMoveDonorHandle(false);
    setSelectedLevel(index);
    setBsp(index);
    if (index === -1) {
      setPlayerView(false);
      setFrame(value => value + 1);
    }
  };
  const editableBsp = !cinematic && !pickTarget && !assemblyDonor.preview && viewMode !== 'collision' &&
    !!sourceMesh && !!inspection?.renderMesh && project.source?.sha256 === inspection.sha256;
  const canMoveBspSurface = editableBsp && surfacePicks.length > 0 &&
    surfacePicks.every(pick => pick.vertexIds?.every(id => id < sourceMesh.positions.length / 3));
  const groups = canMoveBspSurface && sourceMesh ? groupBspSelection(surfacePicks,surfaceMode,sourceMesh) : [];
  const bspMovePoints = previewMesh ? groups.flatMap(group => group.ids.map(id=>bspVertexPoint(previewMesh,id))) : [];
  const surfaceMoveKey = JSON.stringify([surfaceMode,groups]);
  function moveSurface(delta: Vec3):boolean {
    if (!canMoveBspSurface || !inspection?.renderMesh) return false;
    const mesh = inspection.renderMesh;
    try {
      const vertices=groups.reduce((edits, group) => moveBspVertices(edits,mesh,group.bspIndex,group.ids,delta),bspDraft?.vertices ?? []);
      const moved = new Set(vertices.map(point => point.original.join(',')));
      if (bspDraft?.extrusions?.some(face => face.original.some(point => moved.has(point.join(','))))) throw Error('These points anchor a face extrusion. Undo that extrusion before moving its edges.');
      applyBspVertexEdits(mesh,vertices);
      const extrusions = bspDraft?.extrusions, gaps = bspDraft?.gaps;
      if (gaps?.some(gap => gap.boundary.some(point => moved.has(point.join(','))))) throw Error('Undo the gap fill before moving its boundary.');
      return edit({...project,bspSurfaceDraft:vertices.length || extrusions?.length || gaps?.length ? {sourceSha256:inspection.sha256,vertices,extrusions,gaps} : null},
        surfacePicks.length === 1 ? 'Move BSP '+surfaceMode : 'Move BSP selection')!==false;
    } catch (reason) { notify(String(reason));return false; }
  }
  const canCloseGap = editableBsp && !project.bspAssembly && surfaceMode === 'edge' && surfacePicks.length >= 2;
  function closeSelectedGap() {
    if (!canCloseGap || !inspection || !previewMesh || !sourceMesh) return;
    try {
      const gap = selectedBspGap(sourceMesh, surfacePicks);
      const existing = bspDraft?.gaps ?? [];
      if (existing.length >= 16) throw Error('This BSP draft already contains 16 gap fills.');
      const key = (boundary: Vec3[]) => boundary.map(point => point.join(',')).sort().join(';');
      if (existing.some(fill => key(fill.boundary) === key(gap.boundary))) throw Error('This gap is already filled.');
      if (applyBspGapFill(previewMesh, gap) === previewMesh) throw Error('Close an unchanged boundary before moving or extruding it.');
      if (edit({...project,bspSurfaceDraft:{sourceSha256:inspection.sha256,vertices:bspDraft?.vertices ?? [],
        extrusions:bspDraft?.extrusions,gaps:[...existing,gap]}}, 'Close BSP gap') !== false) setSurfaceSelection(null);
    } catch (error) { notify(String(error)); }
  }
  const canExtrudeSurface = canMoveBspSurface && surfaceMode==='face' && surfacePicks.length===1 && !!surfacePick?.vertexIds;
  function extrudeSelectedFace():boolean {
    if (!canExtrudeSurface || !surfacePick?.vertexIds || !inspection?.renderMesh) return false;
    try {
      const original = surfacePick.vertexIds.map(id => bspVertexPoint(inspection.renderMesh!, id)) as [Vec3, Vec3, Vec3];
      const [a,b,c] = original;
      const u = b.map((v,i) => v-a[i]), v = c.map((n,i) => n-a[i]);
      const n = [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
      const length = Math.hypot(...n);
      if (!Number.isFinite(extrusionDepth) || Math.abs(extrusionDepth) < 0.01 || Math.abs(extrusionDepth) > 10 || length < 1e-8) throw Error('Use a depth between 0.01 and 10 world units in either direction.');
      if (bspDraft?.vertices.some(edit => original.some(point => point.join(',') === edit.original.join(',')))) throw Error('Undo the selected face’s vertex moves before extruding it.');
      const delta = n.map(axis => axis / length * extrusionDepth) as Vec3;
      const face = { bspIndex: surfacePick.bspIndex, original, delta };
      if ((bspDraft?.extrusions?.length ?? 0) >= 16) throw Error('This draft already has 16 extrusions.');
      if (!previewMesh || extrudeBspFace(previewMesh, face) === previewMesh) throw Error('Choose an unchanged stock face for extrusion.');
      if(edit({...project,bspSurfaceDraft:{sourceSha256:inspection.sha256,vertices:bspDraft?.vertices ?? [],extrusions:[...(bspDraft?.extrusions ?? []),face],gaps:bspDraft?.gaps}}, 'Extrude stock BSP face')===false)return false;
      setSurfaceSelection(null);
      return true;
    } catch (reason) { notify(String(reason));return false; }
  }
  const vrBspAnchor=bspMovePoints.length>0
    ? [0,1,2].map(axis=>bspMovePoints.reduce((sum,point)=>sum+point[axis],0)/bspMovePoints.length) as Vec3
    : null;
  function placeEncounterPoint(point:Vec3):boolean {
    if(!encounterPick)return false;
    if(point.some(value=>!Number.isFinite(value)||Math.abs(value)>2048)){
      notify('Choose a spawn center within the native encounter coordinate range.');
      return false;
    }
    encounterPick(point);
    setEncounterPick(null);
    return true;
  }
  function pickVrBspSurface(triangle:number,point:Vec3):boolean {
    if(!editableBsp||!vrMayEdit()||!previewMesh||!inspection)return false;
    const pick=nativeEdgePick(previewMesh,inspection.sha256,triangle,point);
    if(!pick)return false;
    setSelected(null);
    setSurfaceSelection([pick]);
    return true;
  }
  // The inspector keeps all tabs mounted. Build the large read-only reports
  // and assignment rows only when their Scene view is actually requested.
  // The renderer independently validates every texture and BSP page above.
  const showMaterials = inspector.view==='scene' && !chosen && (viewMode==='materials'||viewMode==='render');
  const materials = useMemo(() => showMaterials ? shaderLegend(previewMesh) : [], [showMaterials,previewMesh]);
  const [pageKey,setPageKey]=useState('');
  const [materialId,setMaterialId]=useState<number>();
  const selectedMaterial=materials.find(entry=>entry.tagId===materialId)??materials[0];
  const availableLightmapPages = useMemo(() => showMaterials ? inspectLightmapPages(previewMesh) : [], [showMaterials,previewMesh]);
  const selectedPage=availableLightmapPages.find(page=>page.key===pageKey)??availableLightmapPages[0];
  const terrainShaders=useMemo(()=>new Set(inspection?.renderMesh?.materialRanges?.map(r=>r.shaderTagId)),[inspection?.renderMesh]);
  const materialPlan = useMemo(() => {
    if (!inspection?.renderMesh) return null;
    try {
      return planWorldMaterialPreviews(inspection,materialModels,new Set(),new Set(),
        sourceAppearance?.skyMesh,new Set(),project.renderFeatures);
    } catch {return null;}
  }, [inspection,materialModels,sourceAppearance?.skyMesh,project.renderFeatures]);
  const ownedPreviewPlan = useMemo(() => materialPlan &&
    remainingMaterialTasks(materialPlan,shaderTextures,lightmapTextures,extraTextures),
    [materialPlan,shaderTextures,lightmapTextures,extraTextures]);
  useEffect(()=>{
    const scope=`${project.id}:${inspection?.sha256}:${textureScope}`;
    if(automaticScope.current!==scope){automaticScope.current=scope;automaticAttempts.current.clear();isolatedPreviews.current.clear();}
    if(!activity.active||!activity.graphicsResident||!native||!automaticTextures||autoPreviewLocked||!ownedPreviewPlan||!inspection?.renderMesh)return;
    const remaining=[...ownedPreviewPlan.shaderTasks,...ownedPreviewPlan.lightmapTasks,...ownedPreviewPlan.detailTasks].some(t=>!automaticAttempts.current.has(t.key));
    if(!remaining)return;let live=true;queueMicrotask(()=>{if(live)void previewVerifiedMaterialBatch('both',true);});return()=>{live=false;};
  },[project.id,inspection?.sha256,textureScope,automaticTextures,ownedPreviewPlan,autoPreviewLocked,activity.active,activity.graphicsResident]);
  const materialAudit = useMemo(() => {
    if(!showMaterials || !inspection || !previewMesh?.materialRanges?.length) return null;
    try { return buildMaterialAudit(inspection, previewMesh); }
    catch { return null; } // a malformed cache never takes down the World viewport
  }, [showMaterials,inspection,previewMesh]);
  // Always use the complete, source-attributed compiled BSP mesh, not only a
  // viewport-selected subset, so page and material conflicts are not hidden.
  const bspAudit = useMemo(() => {
    if (!showMaterials || !inspection?.renderMesh?.materialRanges?.length) return {review:null, error:null};
    try { return {review:auditHaloBspRender(inspection, inspection.renderMesh),error:null}; }
    catch (e) { return {review:null,error:String(e)}; }
  }, [showMaterials,inspection]);
  function exportBspReview() {
    try {
      if(!inspection || !bspAudit.review)throw new Error('No validated BSP render audit is available');
      if(bspAudit.review.sourceSha256!==inspection.sha256)throw new Error('BSP inspection changed during export');
      const name=(inspection.header.name??'halo_map').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,48)||'halo_map';
      downloadLocalText(`${name}_bsp_render_preflight.json`,JSON.stringify(bspAudit.review,null,2),'application/json;charset=utf-8');
      notify(`Read-only BSP diagnostics exported: ${bspAudit.review.checked.triangles} source-preview triangles. No pixel bytes or filesystem paths included.`);
    } catch(e) {notify(`BSP diagnostic report refused: ${String(e)}`);}
  }
  function exportMaterialAudit() {
    try {
      if(!materialAudit || !inspection)throw new Error('No validated material metadata for this map');
      const name=(inspection.header.name??'halo_map').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,48)||'halo_map';
      downloadLocalText(`${name}_material_audit.json`,JSON.stringify(materialAudit,null,2),'application/json;charset=utf-8');
      notify(`Saved a read-only report of ${materialAudit.shaders.length} shader regions. No bitmap pixels or local system paths are included.`);
    }catch(error){notify(`Material report rejected: ${String(error)}`);}
  }
  function exportInspectedMesh(mesh: MeshData | null | undefined, label:string) {
    try {
      if (!mesh?.indices?.length) throw new Error('No supported render geometry was resolved for this selection');
      const exported=exportMeshObj(mesh,label);
      const clean=label.replace(/[^A-Za-z0-9_-]+/g,'_').slice(0,60) || 'halo_geometry';
      downloadLocalText(`${clean}.obj`,exported.text,'text/plain;charset=utf-8');
      notify(`Exported ${exported.triangles} viewport triangles as OBJ. Native collision and lighting require a BSP rebuild.`);
    } catch (error) { notify(`OBJ export rejected: ${String(error)}`); }
  }
  const canSnapSelected = !!chosen?.visible && !cePoseLocked && groupSelection.length <= 1 && selectedLevel === null &&
    !cinematic && !fly && !cameraLocked && !externalCameraAuthority && !xrActive && !pickTarget &&
    !encounterPick && !placingLoot && !hasBspEdits && !assemblyDonor.preview &&
    (!nativeSourceScope || (nativeDeviceReady && !nativeDevice?.locked && mode !== 'scale')) &&
    forgeLivePreview?.objectId !== chosen.id && immersiveWritable;
  const canStageWholeMap = immersiveWritable && isReviewedCeSpatialSource(project.source) &&
    inspection?.sha256 === project.source?.sha256;
  const movingWholeMap = selectedLevel === -1 && canStageWholeMap && !selectedLevelBounds.isEmpty() &&
    !cinematic && !placingLoot && !encounterPick && !pickTarget && !nativeSourceScope &&
    !hasBspEdits && !project.bspAssembly && !placementDraft && !forgeLivePreview;
  const savedMapOffset = useMemo<Vec3>(() => project.ceWorldTranslation ?? [0, 0, 0], [project.ceWorldTranslation]);
  const mapPreviewOffset = movingWholeMap ? (mapDrag?.project === project ? mapDrag.offset : savedMapOffset) : undefined;
  // Explicit placement and edge tools still need triangle hits while the lens is selected.
  const bspLens = viewMode === 'materials' && renderAvailable && !pickTarget && !placingLoot && !encounterPick && !movingWholeMap;
  const inspectBspShader = bspLens && !cinematic && selectedId === undefined;
  const terrainPaint=useMemo(()=>{
    if(!inspectBspShader || !placementDraft?.terrainSeam || !inspection || !immersiveWritable)return null;
    if(assemblyPick){
      const next=assembly && paintTerrainJoin(placementDraft,assembly,assemblyPick);
      return next && {next,side:placementDraft.donorTitle,path:assemblyPick.path};
    }
    if(tagSource!==project.id)return null;
    const tag=lookupTag(inspection.tags,tagRequest);
    if(!tag)return null;
    const next=paintTerrainJoin(placementDraft,{project,inspection},{
      projectId:project.id,sha256:inspection.sha256,tagId:tag.id,tagClass:tag.class,path:tag.path,
    });
    return next && {next,side:inspection.header.name,path:tag.path};
  },[inspectBspShader,placementDraft,inspection,project,immersiveWritable,assemblyPick,assembly,tagSource,tagRequest]);
  const terrainMaterialAction=terrainPaint && <button type="button" className="assembly-paint" title={terrainPaint.path}
    disabled={terrainPaint.next===placementDraft || library?.busy}
    onClick={()=>{
      const draft=readMapSession<BspAssembly|null>(project.id,'bsp.draft',null);
      if(!draft || assemblySignature(draft)!==assemblySignature(placementDraft) ||
        assemblySignature(projectValue.current.bspAssembly??null)!==routeBaseline){
        notify('The connection changed. Select the surface again.');return;
      }
      queueConnectionPreview(terrainPaint.next);
      revealConnection();
      notify('Review the terrain preview, then choose Apply connection to keep the material.');
    }}>{terrainPaint.next===placementDraft?'Already on':'Preview on'} {terrainPaint.side} side of crossing</button>;
  const lensHint = !bspLens ? 'Material Lens paused while picking geometry'
    : inspectBspShader ? 'Material Lens · Click a colored surface to inspect its shader'
    : 'Material Lens · Colors identify shaders';
  const debugHint = viewMode === 'render' ? null : {
    smooth: 'Smooth geometry', solid: 'Flat geometry', wireframe: 'Wireframe',
    collision: 'Collision view', materials: lensHint,
  }[viewMode];
  const mapOrigin = useMemo(() => movingWholeMap ? selectedLevelBounds.getCenter(new THREE.Vector3()) : null,
    [movingWholeMap, selectedLevelBounds]);
  const mapPivot = useMemo(() => mapOrigin?.clone().add(new THREE.Vector3(...savedMapOffset)).toArray(),
    [mapOrigin, savedMapOffset]);
  const stagedMapBounds = useMemo(() => mapOrigin
    ? selectedLevelBounds.clone().translate(new THREE.Vector3(...savedMapOffset)) : null,
  [mapOrigin, selectedLevelBounds, savedMapOffset]);

  function stageWholeMap(offset: Vec3) {
    if (!canStageWholeMap || projectValue.current !== project) return false;
    if (offset.every((axis, index) => axis === savedMapOffset[index])) return false;
    if (offset.some((axis, index) => !Number.isFinite(axis) || Math.abs(axis) > 1500 ||
      selectedLevelBounds.min.getComponent(index) + axis < -1500 ||
      selectedLevelBounds.max.getComponent(index) + axis > 1500) ||
      project.scene.some(object => object.position.some((value, index) => Math.abs(value + offset[index]) > 1500))) {
      notify('Move the map and its placements within 1,500 world units of the origin.');
      return false;
    }
    return edit({...project, ceWorldTranslation: offset.some(axis => axis !== 0) ? offset : null},
      'Set whole-map translation') !== false;
  }
  const latestSelection=useRef({selected,groupSelection});
  latestSelection.current={selected,groupSelection};
  function selectionChanged(){
    return projectValue.current!==project||latestSelection.current.selected!==selected||
      latestSelection.current.groupSelection!==groupSelection;
  }
  function moveSelectedObjects(delta: Vec3): boolean {
    if(selectionChanged()||cePoseLocked||ceGroup&&!immersiveWritable)return false;
    const ids = new Set(groupSelection);
    if (forgeLivePreview && ids.has(forgeLivePreview.objectId)) {
      notify('Select the linked placement by itself to move it in Forerunner.');
      return false;
    }
    if (ids.size < 2 || project.scene.filter(object => ids.has(object.id)).length !== ids.size) return false;
    try {
      const scene = project.scene.map(value => {
        if (!ids.has(value.id)) return value;
        const moved = { ...value, position: value.position.map((axis, i) => axis + delta[i]) as Vec3 };
        validateSceneTransform(moved);
        validateCePose(moved);
        return moved;
      });
      return edit({ ...project, scene }, "Move selected objects") !== false;
    } catch (error) {
      notify("Group move was not saved: " + String(error));
      return false;
    }
  }
  function update(o: SceneObject,asCopy=false,sourceScope?:string): boolean | void {
    if(forgeLivePreview?.objectId===o.id){
      if (groupSelection.length > 1) {
        notify('Select the linked placement by itself to move it in Forerunner.');
        return false;
      }
      const original=project.scene.find(object=>object.id===o.id);
      if(asCopy||!original||o.rotation.some((value,axis)=>Math.abs(value-forgeLivePreview.rotation[axis])>.0001)
        ||o.scale.some((value,axis)=>value!==original.scale[axis])){
        notify('Live Link supports position changes for the linked placement.');
      }else forgeLivePreview.move(o.position);
      return false;
    }
    if(sourceScope||(!cinematic&&nativeDeviceLatest.current?.active&&o.id===deviceObjectId(nativeDeviceLatest.current.original))){const current=nativeDeviceLatest.current,proof=sourceScope??nativeSourceScope;const next=!asCopy&&proof&&nativeDeviceReady&&!fly&&!cameraLocked&&!externalCameraAuthority?deviceTransform(current,proof,o):null;if(next)setNativeDevice(next);else notify('Native device proposal retained: source/selection changed, handles are locked, or scale/duplicate is unsupported.');return;}
    try {
      validateSceneTransform(o);
      if(ceSourceBuild&&o.assetId)validateCePose(o);
      if(ceSourceBuild&&originals.has(o.id)){
        if(asCopy)throw Error('CE builds keep original placements. Add a new asset from the library instead.');
        if(selectionChanged()||!immersiveWritable||chosen?.id!==o.id||!!nativeSourceScope)return false;
        if(o.scale.some((value,i)=>value!==chosen.scale[i]))throw Error('CE builds keep the original placement scale.');
        validateCePose(o);
        // A viewport drag may only supply the pose of this existing scenario row.
        o={...chosen,position:o.position,rotation:o.rotation};
      }
      if(ceGroup&&(selectionChanged()||!groupSelection.includes(o.id)||asCopy||cePoseLocked))return false;
      if(ceImportSelected&&chosen?.id===o.id){
        if(o.scale.some((axis,i)=>axis!==1&&axis!==chosen.scale[i]))
          throw Error('CE imports must use the original tag scale.');
        if(cePickup&&o.rotation.some((axis,i)=>i>0&&axis!==0&&axis!==chosen.rotation[i]))
          throw Error('CE multiplayer pickups support yaw only.');
      }
      if (isHmvPlacement(project, o) && o.scale.some(value => Math.fround(value) !== 1)) {
        throw Error('HMV placements use the base map’s object scale.');
      }
      if (asCopy && inspection && isHmvPlacement(project, o)) { duplicateHmv(o, 0); return; }
      if(asCopy){const duplicate=cloneSceneObject(o);edit({...project,scene:[...project.scene,duplicate]},`Duplicate and move ${o.name}`);setSelected(duplicate.id);return;}
      if(!project.scene.some(sceneObject=>sceneObject.id===o.id))return false;
      if (objectMode === 'translate' && groupSelection.length > 1 && groupSelection.includes(o.id)) {
        const origin = project.scene.find(value => value.id === o.id)!;
        return moveSelectedObjects(o.position.map((axis, i) => axis - origin.position[i]) as Vec3);
      }
      return edit({ ...project, scene: project.scene.map((s) => (s.id === o.id ? o : s)) }, 'Transform '+o.name)!==false;
    } catch (error) { notify(`Scene transform was not saved: ${String(error)}`);return false; }
  }
  function duplicateHmv(object: SceneObject, offsetX: number) {
    if (!inspection) return;
    try {
      const result = addHmvPlacement(projectValue.current, inspection, object, offsetX);
      if(edit(result.project, `Duplicate ${object.name} in Forge layout`)===false)return false;
      setSelected(result.selectedId);
      return true;
    } catch (error) { notify(String(error)); }
  }
  function duplicate() {
    if(ceOriginal||ceGroup){notify('Add a new asset from the library to place another object in a CE build.');return false;}
    if(!cinematic&&nativeDevice?.active){notify('Native placement proposals do not duplicate source rows. Hide source handles before ordinary asset authoring.');return;}
    if (!chosen) return;
    if (forgeLivePreview?.objectId === chosen.id) {
      notify('Stop Live Link before duplicating the linked placement.');
      return;
    }
    if (inspection && isHmvPlacement(project, chosen)) return duplicateHmv(chosen, 1);
    const o = {
      ...structuredClone(chosen),
      id: crypto.randomUUID(),
      name: chosen.name + ' copy',
      position: [chosen.position[0] + 1, chosen.position[1], chosen.position[2]] as Vec3,
      sourceOffset: null,
      rotationOffset: null,
    };
    if(edit({ ...project, scene: [...project.scene, o] }, `Duplicate ${chosen.name} in editor`)===false)return false;
    setSelected(o.id);
    if (!chosen.assetId)
      notify(
        'Duplicated in the project. Build a validated map copy to use it in Halo; unsupported instance changes are reported by the build checks.',
      );
    return true;
  }
  function removeSelected():boolean {
    if(ceOriginal||ceGroup){notify('CE builds require the original scenario placements.');return false;}
    if(nativeSourceScope){notify('Native source row deletion is unavailable in pose preview.');return false;}
    if(!chosen)return false;
    if (forgeLivePreview?.objectId === chosen.id) {
      notify('Stop Live Link before removing the linked placement.');
      return false;
    }
    try {
      const layout=!!inspection&&isHmvPlacement(project,chosen);
      const next=layout&&inspection?removeHmvPlacement(project,inspection,chosen)
        : {...project,scene:project.scene.filter(object=>object.id!==chosen.id)};
      if(edit(next,layout?`Remove ${chosen.name} from Forge layout`:`Remove ${chosen.name} from editor`)===false)return false;
      setSelected(null);
      return true;
    }catch(error){notify(String(error));return false;}
  }
  function adjustVrField(key:string,direction:1|-1):boolean {
    if(key.startsWith('hmv-')){
      if(!vrMayEdit()||!inspection||!chosen||!placement||!supportsForgeLayout(project,inspection))return false;
      const next={...placement};
      const choices=['normal','fixed','phased'] as const;
      if(key==='hmv-physics')next.physics=choices[(choices.indexOf(next.physics)+direction+3)%3];
      else if(key==='hmv-team')next.team=(next.team+1+direction+9)%9-1;
      else if(key==='hmv-start')next.placeAtStart=!next.placeAtStart;
      else if(key==='hmv-delay')next.respawnSeconds=Math.max(0,Math.min(600,next.respawnSeconds+direction));
      else return false;
      try{
        const updated=updateHmvPlacementProperties(project,inspection,chosen,next);
        return updated!==project&&edit(updated,'Edit Forge placement in VR')!==false;
      }catch(error){notify(String(error));return false;}
    }
    const field=vrTag?.fields.find(entry=>entry.key===key&&entry.kind!=='reference');
    if(!vrMayEdit()||!vrTag||!field||!vrFields.some(entry=>entry.key===key))return false;
    const current=fieldValue(project,vrTag,field);
    const step=field.kind==='f32'?0.01:1;
    const value=Math.max(field.min,Math.min(field.max,Number((current+direction*step).toFixed(6))));
    if(value===current)return false;
    try{return edit(setTagValue(project,vrTag,field,value),field.label+' · VR')!==false;}
    catch(error){notify(String(error));return false;}
  }
  async function pasteSelection(){
    const copied=readSceneObject();if(!copied){notify('Copy a selected Spark asset first (Ctrl+C).');return;}
    const valid=beginAssetImport();
    try{
      const position=[copied.object.position[0]+1,copied.object.position[1],copied.object.position[2]] as Vec3;
      if(copied.sourceProjectId===project.id){
        if(ceSourceBuild&&originals.has(copied.object.id))throw Error('CE builds cannot duplicate an original placement. Add a new asset from the library instead.');
        const inForgeLayout=isHmvPlacement(projectValue.current,copied.object);
        if(copied.forgePlacement===true||inForgeLayout){
          if(!inspection||!inForgeLayout)throw Error('Open the original Forge layout before pasting this placement.');
          duplicateHmv(copied.object,1);
          return;
        }
        const object=cloneSceneObject(copied.object);
        object.position=position;
        if(edit({...projectValue.current,scene:[...projectValue.current.scene,object]},'Paste '+copied.object.name)!==false) setSelected(object.id);
        return;
      }
      const asset=clipboardModel(copied);
      if(!asset)throw Error('This object has no transferable native model. Copy it from its source map’s asset library.');
      setAssetBusy(true);
      const binding=await prepareAssetImport(projectValue.current,asset);
      if(!valid())return;
      const placed=placeLibraryModel(attachAssetImport(projectValue.current,binding),asset,position);
      const object=placed.project.scene.find(o=>o.id===placed.selectedId)!;
      object.rotation=[...copied.object.rotation];
      object.scale=[...copied.object.scale];
      if(edit(placed.project,'Paste imported '+copied.object.name)!==false) setSelected(placed.selectedId);
    }catch(reason){if(valid())notify(String(reason));}finally{if(valid())setAssetBusy(false);}
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if(!activity.active)return;
      if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]') || document.querySelector('canvas[data-gs-fly-active="true"]')) return;
      if(e.ctrlKey||e.metaKey){
        if(e.key.toLowerCase()==='c'&&chosen){
          e.preventDefault();
          const item=chosen.sourceModel ? undefined : catalog.find(item=>
            item.kind==='model'&&item.asset.tagId===chosen.tagId&&item.sourceId===project.id,
          );
          copySceneObject({
            version:1,sourceProjectId:project.id,object:chosen,asset:item?.kind==='model'?item.asset:undefined,
            ...(isHmvPlacement(project,chosen)?{forgePlacement:true}:{}),
          });
          notify('Asset copied. Ctrl+V pastes it into the active map.');
        }
        if(e.key.toLowerCase()==='v'&&!assetBusy){e.preventDefault();void pasteSelection();}
        return;
      }
      switch (e.key.toLowerCase()) {
        case 'w':
          if (!fly) setMode('translate');
          break;
        case 'e':
          if (!fly) setMode('rotate');
          break;
        case 'r':
          if (!fly) setMode('scale');
          break;
        case 'f':
          if (!fly) {setPlayerView(false);if(nativeVolume?.active)setNativeVolume({...nativeVolume,focus:Date.now()});else if(nativeAiStart?.active)setNativeAiStart({...nativeAiStart,focus:Date.now()});else if(nativeCommand?.active)setNativeCommand({...nativeCommand,focus:Date.now(),frameRoute:false});else setFrame((f) => f + 1);}
          break;
        case 'escape':
          setNativeCommand(v=>v?.active?{...v,active:false}:v);
          setNativeDevice(v=>v?.active?{...v,active:false}:v);
            setNativeVolume(v=>v?.active?{...v,active:false}:v);
          setNativeAiStart(value=>value?.active?{...value,active:false}:value);setSelected(null);
          setZoneSelection(null);
          break;
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [activity.active,fly,project.id,chosen,catalog,assetBusy,nativeAiStart,nativeVolume,nativeDevice,nativeCommand,ceImportSelected,ceSourceBuild,ceOriginal,ceGroup,originals]);
  const pendingMaterials=ownedPreviewPlan
    ? [ownedPreviewPlan.shaderTasks,ownedPreviewPlan.lightmapTasks,ownedPreviewPlan.detailTasks]
        .reduce((count,group)=>count+group.filter(task=>!automaticAttempts.current.has(task.key)).length,0)
    : 0;
  return (
    <div
      className="world-layout"
      data-green-screen={greenScreen||undefined}
      data-source-shaders={Object.keys(shaderTextures).length}
      data-compatible-shaders={Object.values(shaderTextures).filter(t=>t.userData.runtimePreview).length}
      data-source-shader-ids={Object.keys(shaderTextures).join(',')}
      data-source-lightmaps={Object.keys(lightmapTextures).length}
      data-source-details={Object.keys(extraTextures).length}
      data-saved-plan={[viewMode,savedSlots.size,savedPlan.length,savedImages.size].join(':')}
      data-saved-detail-count={savedPlan.filter(({detail,id})=>detail&&renderedShaderTextures[id]&&extraTextures[extraTextureKey(id,'primaryDetail')]).length}
      data-source-bump-maps={Object.keys(extraTextures).filter(key=>key.endsWith(':normalMap')).length}
      data-source-reflections={Object.keys(reflectionPreview.textures).length}
      data-reflection-issues={reflectionPreview.issues.join(' | ')}
      data-sky-triangles={(sourceAppearance?.skyMesh?.indices.length ?? 0) / 3}
      data-material-loading={!!autoPreviewProgress?.active}
      data-reflection-loading={reflectionPreview.loading}
      data-source-cubes={new Set(Object.values(reflectionPreview.textures)).size}
      data-pending-materials={pendingMaterials}
      data-loading-map={activity.active && activity.graphicsResident && automaticTextures &&
        (autoPreviewLocked || pendingMaterials>0 || reflectionPreview.loading)}
    >
      <WorkspacePanel id="objects" label="Objects" title="World Outliner" defaultDock={cinematic ? undefined : 'left'} defaultSize={300} defaultOpen={!cinematic}>
        <aside className="panel hierarchy" aria-label="World Outliner">
          <div className="panel-search">
            <Search size={14} />
            <input
              placeholder="Find an object…"
              aria-label="Search scene objects"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {!cinematic&&<button className="small-button" type="button" aria-label="Selected properties"
              title="Inspect selection. Double-click a row to frame it." disabled={!chosen&&!selectedMarker}
              onClick={() => inspector.show('details')}>Properties</button>}
          </div>
          <div className="object-list">
            {(() => {
              const parts = (inspection?.mesh.parts ?? []).map((part,index) => ({part,index}))
                .filter(({part,index}) => matchesOutlinerSearch(query,'Terrain BSP', part.name, `BSP ${index}`));
              return parts.length > 0 && <OutlinerGroup projectId={project.id} searching={!!query.trim()} label="Terrain / BSPs" count={parts.length}>
                {parts.map(({part,index}) => <button key={index} type="button" className="outliner-marker"
                  aria-pressed={bsp===index} onClick={() => {setSelected(null,undefined,false);setBsp(index);}}
                  onDoubleClick={() => focusOutliner('bsp',String(index))}>{part.name}</button>)}
                {parts.length > 1 && <button type="button" className="outliner-marker" aria-pressed={bsp===-1}
                  onClick={() => {setSelected(null,undefined,false);setBsp(-1);}}>All BSPs</button>}
              </OutlinerGroup>;
            })()}
            {placementRows}
            {!cinematic && ['AI spawns','Trigger volumes'].map(category => {
              const markers = nativeMarkers.filter(marker => marker.category===category && matchesOutlinerSearch(query,category,marker.label));
              return markers.length > 0 && <OutlinerGroup projectId={project.id} searching={!!query.trim()} key={category} label={category} count={markers.length}>
                {markers.map(marker => <button type="button" className="outliner-marker" key={marker.id}
                  aria-pressed={selected===marker.id} onClick={() => selectNativeMarker(marker.id)}
                  onDoubleClick={() => focusOutliner('marker',marker.id)}>{marker.label}</button>)}
              </OutlinerGroup>;
            })}
          </div>
        </aside>
      </WorkspacePanel>
      <section className="viewport-shell">
        <div className="viewport-toolbar">
          <LevelToolbarSlot />
          {native&&!cinematic&&!project.quickForge&&onSetupForerunner&&project.source?.cacheVersion===609&&
            inspection?.sha256===project.source.sha256&&inspection.header.version===609&&!inspection.header.extended&&
            [0,1].includes(inspection.header.scenarioType)&&!project.shapeDraft?.vehicleMount&&<>
            <RuntimeLiveRebuild project={project} runtimeId="openCe" toolbar={{
              sourceScenario:inspection.header.scenarioType,
              playStarts,
              editStart:id=>{
                selectOutlinerObjects([id]);
                inspector.show('details');
              },
              connect:onSetupForerunner,
              blocked:!cePreviewTarget&&!ceCopyPlay?'Choose Custom Edition under Build for in Build & playtest.':
                !immersiveWritable?'Start the playtest in the window editing this map.':
                activeJob||library?.busy||xrActive||xrOpening||xrTesting?'Finish the active operation before starting a desktop playtest.':''
            }}/>
            {!cePreviewTarget&&!ceCopyPlay&&onImmersiveBuild&&<button type="button" className="small-button"
              title="Choose Custom Edition under Build for to enable Play"
              onClick={()=>{writeMapSession(project.id,'build.view','build');onImmersiveBuild();}}>Set up CE build</button>}
          </>}
          {scopedXr&&<div className="viewport-vr-controls">
            <button type="button" className="small-button viewport-vr-toggle" aria-pressed={xrActive}
              aria-label={xrOpening?'Cancel VR request':xrActive?'Exit VR editing':'Enter VR editing'}
              disabled={!xrControl||(!xrActive&&!xrOpening&&(!xrAvailable||!vrMayEdit()))}
              title={xrOpening?'Cancel the pending headset request':vrStatus} onClick={()=>{
                if(!xrControl)return;
                if(xrOpening){void xrControl.stop().catch(error=>notify(String(error)));return;}
                setXrError('');
                setXrOpening(true);
                void xrControl.toggle().catch(error=>{
                  if(error instanceof DOMException&&error.name==='AbortError')return;
                  setXrError(String(error));notify(String(error));
                }).finally(()=>setXrOpening(false));
              }}>
                <Glasses className="viewport-vr-icon" size={15} aria-hidden="true" />
                <span className="viewport-vr-label">{xrOpening?'Cancel VR request':xrActive?'Exit VR editing':'Enter VR editing'}</span>
              </button>
            <details className="viewport-vr-setup">
              <summary aria-label="VR setup" title="VR setup · headset status and controls">
                <Settings2 className="viewport-vr-icon" size={15} aria-hidden="true" />
                <span className="viewport-vr-label">VR setup</span>
              </summary>
              <div className="viewport-vr-help">
                <p role="status">{xrOpening?'Waiting for the headset. Check for an approval prompt.':xrError||vrStatus}</p>
                <button type="button" className="small-button" disabled={xrActive||xrOpening||xrAvailability==='checking'}
                  onClick={()=>{setXrError('');setXrProbe(value=>value+1);}}>Check headset</button>
                {inspection?.header.scenarioType===0&&onImmersivePlaytest&&!xrActive&&(<>
                  <VrPlaytestOptions projectId={project.id} disabled={!vrMayEdit()||xrOpening||xrTesting}/>
                  <button type="button" className="small-button" disabled={!vrMayEdit()||xrOpening||xrTesting}
                    onClick={()=>{
                      setXrTesting(true);
                      void onImmersivePlaytest(async()=>{},setXrError,new AbortController().signal)
                        .catch(error=>setXrError(String(error))).finally(()=>setXrTesting(false));
                    }}>Build &amp; play in Forerunner VR</button>
                </>)}
              </div>
            </details>
          </div>}
          {!cinematic && canEditForgeLayout && <IconButton label="Forge layouts" onClick={() => inspector.show('forge')}><LayoutList size={15} /></IconButton>}
          {!cinematic&&immersiveWritable&&routeDraft&&!routeDraft.rebuildNativeConnector&&routeBaseline===assemblySignature(project.bspAssembly??null)&&
            <button className="small-button" aria-pressed={routeHandles&&moveDonorHandle} title="Move the imported level with the square or an axis. Its tunnel openings update when you release it."
              onClick={()=>{
                const enable=!(routeHandles&&moveDonorHandle);
                setLevelGrab(null);setSelectedRoute(null);setMovingRoute(null);
                setRouteHandles(enable);setMoveDonorHandle(enable);setRoutePointSelection(0);
                if(enable){setPickTarget(null);writeMapSession(project.id,"bsp.open",true);revealPanel("construction");}
              }}>Move level</button>}
          {!cinematic&&immersiveWritable&&moveDonorHandle&&currentRouteDraft&&!currentRouteDraft.rebuildNativeConnector&&
            <div className="viewport-level-yaw" title="Turn the imported level around its tunnel entrance. Yaw is in degrees.">
              <span aria-hidden="true">Yaw</span> <NumberField label="Level yaw" min={-360} max={360} step={1} value={currentRouteDraft.yawDegrees} onCommit={rotateDonor}/>
            </div>}
          {!cinematic&&immersiveWritable&&placementDraft?.preserveDonorBsp&&!placementDraft.rebuildNativeConnector&&!placementDraft.openRoad&&placementDraft.tunnelPoints.length===2&&
            routeBaseline===assemblySignature(project.bspAssembly??null)&&<button className="small-button" title="Preview an open, drivable connection between these BSPs."
              onClick={()=>{
                const next={...placementDraft,openRoad:true,archSegments:undefined,directionalDonorLanding:undefined,fitPassageFloor:undefined,
                  tunnelWidth:Math.max(6,placementDraft.tunnelWidth),tunnelHeight:Math.max(4,placementDraft.tunnelHeight)};
                setRouteDraft(next);writeMapSession(project.id,"bsp.open",true);revealPanel("construction");
                writeMapSession(project.id,"bsp.view.needsDragReview",true);
                writeMapSession(project.id,"bsp.view.previewRequest",assemblySignature(next));
              }}>Land bridge</button>}
          {!cinematic && immersiveWritable && inspection && (inspection.mesh.indices.length > 0 || project.scene.length > 0) && !pickTarget && !nativeSourceScope &&
            <div className="button-group">
              <button className="icon-button" type="button" aria-pressed={selectedLevel === -1}
                aria-label="Select whole map" title="Select whole map · all BSPs and placed objects"
                onClick={() => selectCompiledLevel(-1)}><Scan size={15} /></button>
              {bsp >= 0 && (inspection.mesh.parts?.length ?? 0) > 1 &&
                <button className="icon-button" type="button" aria-pressed={selectedLevel === bsp}
                  aria-label="Select visible region" title="Select visible region · the current BSP and its objects"
                  onClick={() => selectCompiledLevel(bsp)}><ScanLine size={15} /></button>}
            </div>}
          {showAiPanel&&<button className="small-button" aria-pressed={aiPanelOpen} onClick={()=>revealPanel('ai-encounters')}>AI encounters</button>}
          {canAuthorLoot&&<button className="small-button" onClick={()=>{setLootPanel(true);revealPanel("extraction-loot");}}>Extraction loot</button>}
          <div className="button-group">
            <IconButton
              label="Translate (W)"
              active={objectMode === 'translate'}
              onClick={() => setMode('translate')}
            >
              <Move3D size={17} />
            </IconButton>
            <IconButton label="Rotate (E)" active={objectMode === 'rotate'} disabled={ceGroup||cePoseLocked||!cinematic&&!!nativeCommand?.active||!!nativeAiStart?.active&&!Number.isFinite(nativeAiStart.originalFacingRadians)} onClick={() => setMode('rotate')}>
              <Rotate3D size={17} />
            </IconButton>
            <IconButton label="Scale (R)" active={objectMode === 'scale'} disabled={fixedScale || !!nativeAiStart?.active||!cinematic&&(!!nativeDevice?.active||!!nativeCommand?.active)} onClick={() => setMode('scale')}>
              <Scaling size={17} />
            </IconButton>
          </div>
          <span className="toolbar-divider" />
          <button
            title="Toggle 0.5-world-unit XYZ translation snapping. Disabling it permits precise free placement without editing the source map cache."
            aria-pressed={snap}
            className={snap ? 'small-button active' : 'small-button'}
            onClick={() => setSnap(!snap)}
          >
            Snap {snap ? '0.5' : 'off'}
          </button>
          <IconButton label="Toggle grid" active={grid} onClick={() => setGrid(!grid)}>
            <Grid2X2 size={16} />
          </IconButton>
          <span className="toolbar-spacer" />
          {project.scene.some((o) => o.kind === 'Player spawn') && (
            <select
              aria-label="View from player start"
              value={playerView ? startId || project.scene.find((o) => o.kind === 'Player spawn')!.id : ''}
              onChange={(event) => {
                setStartId(event.target.value);
                setOrtho(false);
                setPlayerView(!!event.target.value);
                setFrame((f) => f + 1);
              }}
            >
              <option value="">Map overview</option>
              {project.scene
                .filter((o) => o.kind === 'Player spawn')
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
            </select>
          )}
          <select
            aria-label="Camera projection"
            value={ortho ? 'ortho' : 'perspective'}
            disabled={xrActive||xrOpening}
            onChange={(e) => setOrtho(e.target.value === 'ortho')}
          >
            <option value="perspective">Perspective</option>
            <option value="ortho">Orthographic</option>
          </select>
          <button
            title="Orbit on: left-drag to orbit, wheel zoom. Orbit off: no automatic orbit while flying. In both modes, hold RIGHT MOUSE to look and hold WASD to fly, R/F ascend/descend, Shift boosts."
            aria-pressed={fly}
            className={fly ? 'icon-button active' : 'icon-button'}
            onClick={() => setFly(!fly)}
            aria-label={fly ? 'RMB flight · orbit off' : 'RMB flight · orbit on'}
          >
            <Orbit size={15} />
          </button>
          <select
            aria-label="Viewport display mode"
            value={viewMode}
            onChange={(e) => {
              const next=e.target.value as ViewMode;
              if ((viewMode === 'collision') !== (next === 'collision')) setSurfaceSelection(null);
              setViewMode(next);
            }}
          >
            <option value="render" disabled={!renderAvailable}>
              Textured
            </option>
            <option value="smooth">Smooth</option>
            <option value="solid">Flat</option>
            <option value="wireframe">Wireframe</option>
            <option value="collision">Collision</option>
            <option value="materials" disabled={!renderAvailable} title="Color surfaces by shader. Choose Textured to see map textures again.">
              Material Lens
            </option>
          </select>
          {viewMode==='materials' && renderAvailable && !cinematic &&
            <button type="button" className="small-button" onClick={()=>setViewMode('render')}>Back to Textured</button>}
          <HelpTip help="Select a placed object to see the translation gizmo. Red X, green Y, blue Z arrows move it on one world axis. W moves, E rotates, R scales. Hold RMB to look around, RMB+WASD to fly; changes are staged in the project, not written into original Halo caches." />
          <IconButton
            label={assembly&&!chosen?"Frame both regions (F)":"Frame scene (F)"}
            onClick={() => {
              setPlayerView(false);
              setFrame((f) => f + 1);
            }}
          >
            <Focus size={17} />
          </IconButton>
        </div>
        <div
          ref={viewportElement}
          tabIndex={-1}
          className={`viewport${assetDrag.dragging ? ' viewport-asset-drop-active' : ''}`}
          onPointerDownCapture={event=>{
            lootClick.current=placingLoot&&event.button===0?{x:event.clientX,y:event.clientY}:null;
          }}
          onClickCapture={event=>{
            if(!placingLoot||event.button!==0||(event.target as HTMLElement).closest(".viewport-placement-prompt,.level-drawer-rail"))return;
            event.stopPropagation();
            const down=lootClick.current;
            lootClick.current=null;
            if(down&&Math.hypot(event.clientX-down.x,event.clientY-down.y)<5)void placeExtractionLoot(event.clientX,event.clientY);
          }}
          data-testid="viewport"
          data-map-translation={mapPreviewOffset ? JSON.stringify(mapPreviewOffset) : undefined}
          data-viewport-local-textures={JSON.stringify(Object.fromEntries(Object.entries(inspectorImages).map(([id,image])=>[id,image.file.name])))}
          data-replacement-textures={replacementCount||undefined}
          data-viewport-bitmap-swaps={viewMode==='render'?JSON.stringify(activeBitmapSwaps):undefined}
          data-bsp-donor-target={activity.active && !cinematic && immersiveWritable ? project.id : undefined}
        >
          {donorHandlePoint&&!placingLoot&&<span className="viewport-placement-prompt bsp-move-prompt" role="status">Drag the square or an axis to move the BSP.</span>}
          {placingLoot&&<div className="viewport-placement-prompt" role="status">
            {checkingLoot?"Checking placement…":"Click the ground to place loot."}
            <button className="small-button" disabled={checkingLoot} onPointerDown={event=>event.stopPropagation()} onClick={()=>setPlacingLoot(false)}>Cancel</button>
          </div>}
          <ViewportBoundary>
            <Suspense fallback={<div className="loading">Preparing geometry…</div>}>
              {activity.graphicsResident&&<Canvas
                key={String(rendererQuality.antialias)}
                frameloop={activity.active?'always':'never'}
                dpr={rendererQuality.dpr}
                gl={{ antialias: rendererQuality.antialias, alpha: false, preserveDrawingBuffer: true }}
                onPointerMissed={(event) => {
                  if (!placingLoot && event.button === 0 && event.type === 'click' && !event.ctrlKey) {setSelected(null);setZoneSelection(null);}
                }}
              >
                <ViewportActivity continuous={cinematic||xrActive} />
                {scopedXr&&library&&onImmersiveHistory&&<ImmersiveMapEditor connect={setXrControl} onActive={setXrActive}
                  snapStep={snap?0.5:0} toggleSnap={()=>setSnap(!snap)}
                  rotationMode={nativeAiStart?.active?Number.isFinite(nativeAiStart.originalFacingRadians)?'yaw':'none':yawOnly?'yaw':'full'}
                  onStatus={notify} selected={selected} objects={project.scene} assets={xrAssets} fields={vrFields} onWorkspace={onImmersiveWorkspace}
                  desktop={terrainShader?{label:'Material on desktop',open:()=>inspector.show('details')}
                    : bipedAnimationTag?{label:'Animate on desktop',open:()=>onBipedAnimations?.(bipedAnimationTag.id)}
                    : canOpenCampaignLink||canOpenForgeLive?{label:'Live Link on desktop',open:()=>inspector.show('forge')}:undefined}
                  onResetAssetFilters={xrLibraryQuery||xrLibrarySource!=='all'||xrLibraryKind!=='all'?()=>{
                    setXrLibraryQuery('');setXrLibrarySource('all');setXrLibraryKind('all');
                  }:undefined}
                  onSelect={id=>setSelected(id)} onTransform={object=>{const original=project.scene.find(item=>item.id===object.id);return !!original&&vrMayEdit()&&update({...original,...object})===true;}}
                  onPlace={(key,position)=>vrMayEdit()?dropAsset(key,position):Promise.reject(Error('This window can no longer edit the map.'))}
                  bsp={editableBsp?{
                    mode:surfaceMode,anchor:vrBspAnchor,canExtrude:canExtrudeSurface,
                    choose:mode=>{if(vrMayEdit()){setSurfaceMode(mode);setSurfaceSelection(null);}},
                    pick:pickVrBspSurface,
                    move:point=>vrMayEdit()&&!!vrBspAnchor&&moveSurface(point.map((value,axis)=>value-vrBspAnchor[axis]) as Vec3),
                    extrude:()=>vrMayEdit()&&extrudeSelectedFace(),
                  }:undefined}
                  onEncounterPoint={encounterPick?(point=>vrMayEdit()&&placeEncounterPoint(point)):undefined}
                  onAdjust={adjustVrField} onDuplicate={()=>vrMayEdit()&&duplicate()===true}
                  onRemove={()=>vrMayEdit()&&removeSelected()} onBuild={onImmersiveBuild} onPlaytest={inspection?.header.scenarioType===0?onImmersivePlaytest:undefined}
                  onHistory={kind=>{if(vrMayEdit())onImmersiveHistory(kind);}} onSave={()=>library.onSaveMap(project.id)}/>}

                <GpuLightmapRenderer onRenderer={setGpuDraftRenderer}/>
                <Scene
                  {...{
                    project:viewportProject,
                    sourceScope:nativeSourceScope,transformLocked:cePoseLocked||!!nativeSourceScope&&(!nativeDeviceReady||nativeDevice?.locked||mode==='scale'),
                    assetMeshes:previewAssets,
                    selected,
                    setSelected,
                    onAddSelection:outlinerOpen ? id => selectOutlinerObjects([id],true) : undefined,
                    groupSelection:selectedLevelView?.ids ?? groupSelection,
                    mapTranslation:mapPreviewOffset,
                    onMarquee:immersiveWritable&&!placingLoot&&!encounterPick&&!nativeSourceScope&&!movingWholeMap ? selectRectangle : undefined,
                    onMarqueeEnd:()=>{suppressMarqueeClick.current=performance.now()+100;},
                    onObjectLighting:inspectObjectLighting&&!cinematic?setObjectLighting:undefined,
                    mode:objectMode,yawOnly,
                    snap,
                    grid,
                    viewMode, bspLens,
                    previewMesh,
                    floorBsp:bsp,
                    ortho,
                    fly,
                    frame,
                    playerView,
                    startId,
                    environment,
                    sourceAppearance,
                    cameraSkyRegion,onCameraSky:setCameraSky,
                    extraTextures,
                    onSceneDragStart,
                    onSceneDragEnd,
                    cinematic,greenScreen,
                    cameraLocked:cameraLocked||xrActive,
                    externalCameraAuthority:externalCameraAuthority||xrActive,
                    moveDonor:!!donorHandlePoint,movePassage:!!routePivot,routePoints,routeMovingPath:routePivot&&currentRouteDraft?assemblyRoutePoints(currentRouteDraft,routeKey):undefined,routeFailure:visibleReviewPoint?.editPoint?routeFailure:visibleReviewPoint?.position ?? routeFailure,routeGradeLimit,routeWidth:currentRouteDraft?assemblyRouteSize(currentRouteDraft,routeKey)?.width:undefined,routeFixedEnds:!!currentRouteDraft?.rebuildNativeConnector&&routeKey==='primary',routePointSelection,onSelectRoutePoint:setRoutePointSelection,onRoutePoint:changeRoutePoint,
                    onSelectDonor:immersiveWritable&&placementDraft&&!moveDonorHandle?selectLevel:undefined,
                    tunnelDimensions:immersiveWritable&&!moveDonorHandle?tunnelHandles.map(({key,label,point,points,size,transform,canResize})=>({
                      route:key,label,point,points,size,transform,canResize,selected:routeKey===key&&selectedRoute===key,
                      onSelect:()=>selectRouteHandle(key),onPick:()=>selectRouteHandle(key,false),onSize:(axis,value)=>editTunnel(key,axis,value),
                      onTransform:placementDraft&&canTranslateAssemblyRoute(placementDraft,key)
                        ? (axis,value)=>editTunnel(key,axis,value) : undefined,
                      moving:!!routePivot&&movingRoute===key,
                      onMove:placementDraft&&canTranslateAssemblyRoute(placementDraft,key) ? ()=>setMovingRoute(movingRoute===key?null:key) : undefined,
                    })):undefined,
                    routeKey:project.id+':'+(moveDonorHandle?'donor':routePivot?routeKey+':move':routeKey),ownedModels,assembly,assemblyPlan,joinedPreview:pickTarget||!assembly?undefined:assemblyDonor.preview,additionalBounds:donorBounds,focusBounds:outlinerFrame?.frame === frame ? outlinerFrame.bounds : diagnosticBounds ?? reviewBounds ?? switchPose?.bounds ?? stagedMapBounds ?? (selectedLevelBounds.isEmpty()?undefined:selectedLevelBounds),pickTarget,surfacePicks,surfaceMode,bspMovePoints,surfaceMoveKey,onMoveSurface:canMoveBspSurface ? moveSurface : undefined,
                  }}
                  inspection={inspection}
                  selectedCollision={collisionReadback?.mesh}
                  onSnapError={notify}
                  onFloorSnapAction={bindFloorSnapAction}
                  floorSnapEnabled={canSnapSelected}
                  onTransform={update}
                  onOpenTag={inspectBspShader ? inspectMaterial : undefined}
                  onPickSurface={movingWholeMap ? undefined : (pick,additive)=>{
                    if(encounterPick){placeEncounterPoint(pick.point);return;}
                    if(placingLoot)return;
                    if(!pickTarget&&!additive&&selectInheritedTunnel(pick.point))return;
                    const next=selectBspSurface(surfacePicks,pick,surfaceMode,additive&&!pickTarget,sourceMesh);
                    setSelected(null);
                    setSurfaceSelection(next);
                    if (!pickTarget && next.length && selectedId === undefined) inspector.show('details');
                  }}
                  shaderTextures={renderedShaderTextures}
                  appliedBaseBitmaps={activeBitmapSwaps}
                  lightmapTextures={lightmapTextures}
                />
                {drop && !drop.placedId && dropPreview && <LibraryModelPreview position={drop.position} model={dropPreview} wireframe={viewMode==='wireframe'}/>}
                {mapPivot && mapOrigin && <BspRouteGizmo
                  key={project.id + ':map-offset:' + savedMapOffset.join(',')}
                  points={[mapPivot]} selected={0} snap={snap} donor squareLabel="Drag whole map"
                  enabled={activity.active && !fly && !cameraLocked && !externalCameraAuthority && !xrActive && !assetDrag.dragging}
                  onDrag={moving=>{
                    if (moving) {
                      mapDragSource.current = project;
                      onSceneDragStart?.();
                    } else {
                      suppressMarqueeClick.current = performance.now() + 100;
                      onSceneDragEnd?.();
                    }
                  }}
                  onPointPreview={point=>setMapDrag(point && mapDragSource.current === project
                    ? {project, offset: new THREE.Vector3(...point).sub(mapOrigin).toArray()} : null)}
                  onChange={(_, point)=>{
                    const source = mapDragSource.current;
                    mapDragSource.current = null;
                    if (source === project) stageWholeMap(new THREE.Vector3(...point).sub(mapOrigin).toArray());
                  }}
                />}
                <group position={mapPreviewOffset}>
                {!cinematic && selectedLevelBoxes.map((box, index) =>
                  <box3Helper key={index} args={[box, 0x82ded0]} raycast={() => {}} />)}
                {!cinematic && keepOutliner && nativeMarkers.map(marker => marker.position && <mesh key={marker.id}
                  position={marker.position} quaternion={marker.rotation}
                  onClick={event => { if (event.button === 0 && event.delta <= 5 && !pickTarget && !placingLoot) {
                    event.stopPropagation(); selectNativeMarker(marker.id);
                  } }}>
                  {marker.dimensions ? <boxGeometry args={marker.dimensions} /> : <octahedronGeometry args={[0.28]} />}
                  <meshBasicMaterial color={selected===marker.id ? '#8df6d4' : '#77b2d5'}
                    wireframe={!!marker.dimensions} transparent opacity={selected===marker.id ? .95 : .45} />
                </mesh>)}
                {aiPanelOpen&&encounterMarkers.map((point,index)=><mesh key={index} name={'Proposed encounter spawn '+(index+1)} position={[point[0],point[1],point[2]+0.14]}>
                  <sphereGeometry args={[.14,10,6]}/><meshBasicMaterial color="#82ded0" depthTest={false}/>
                </mesh>)}
                {visibleSwitch && switchPose && <mesh position={switchPose.center} quaternion={switchPose.rotation} name="compiled-bsp-switch-volume">
                  <boxGeometry args={visibleSwitch.geometry.dimensions} />
                  <meshBasicMaterial color="#82ded0" wireframe depthTest={false} />
                </mesh>}
                </group>
                <ViewportSession
                  id={project.id}
                  channel={cinematic ? 'machinima' : 'world'}
                  paused={cameraLocked || externalCameraAuthority || xrActive}
                  requiresControls={!cinematic && !fly}
                />
                {!cinematic&&!cameraLocked&&!externalCameraAuthority&&!xrActive&&<SourceCutsceneView view={nativeCamera}/>}
                {library && !movingWholeMap && <ViewportDropPoint point={dropPoint} onReady={setDropReady} />}
                {!cinematic &&
                  project.audioPreview?.emitters
                    .filter((emitter) => emitter.spatial)
                    .map((emitter) => (
                      <mesh
                        key={emitter.id}
                        position={emitter.position}
                        onClick={(event) => {
                          event.stopPropagation();
                          writeMapSession(project.id, 'sound-emitter-selection', emitter.id);
                          revealPanel('map-sounds');
                        }}
                      >
                        <sphereGeometry args={[0.12, 10, 6]} />
                        <meshBasicMaterial color={emitter.enabled ? '#89e4ef' : '#777777'} wireframe />
                      </mesh>
                    ))}
                {!cinematic && (
                  <VisibilityZoneOverlay
                    project={project}
                    edit={edit}
                    enabled={!fly && !cameraLocked && !selected}
                    onSelectScene={() => setSelected(null)}
                    onSceneDragStart={onSceneDragStart}
                    onSceneDragEnd={onSceneDragEnd}
                  />
                )}
                {!cinematic && project.bspAssembly && currentBspDiagnostics && <WrlErrorOverlay diagnostics={currentBspDiagnostics} />}
                {!cinematic&&!externalCameraAuthority&&<NativeTriggerVolumeOverlay project={project} mode={mode} enabled={activity.active&&!fly&&!cameraLocked&&!pickTarget} snap={snap} onSelectScene={()=>{setPlayerView(false);setSelected(null);setZoneSelection(null);}} onStart={onSceneDragStart} onEnd={onSceneDragEnd} notify={notify}/>}
                {!cinematic&&!externalCameraAuthority&&<NativeAiStartOverlay project={project} command={nativeCommand} onCommandChange={setNativeCommand} mode={mode} enabled={activity.active&&!fly&&!cameraLocked&&!pickTarget} snap={snap}
                  onSelectScene={()=>{setPlayerView(false);setSelected(null);setZoneSelection(null);}} onStart={onSceneDragStart} onEnd={onSceneDragEnd} notify={notify}/>}
                {viewportChildren}
              </Canvas>}
            </Suspense>
          </ViewportBoundary>
          {!cinematic&&nativeDevice?.active&&<div className="viewport-object-actions native-device-actions" role="status"><strong>Native {nativeDevice.original.class==='vehi'?'vehicle':nativeDevice.original.class==='weap'?'weapon':'device'} · {nativeDevice.original.name||nativeDevice.original.tagPath}</strong><span>Source model pose proposal · Move (W) / Rotate (E), then review</span>{chosen?.tagId!=null&&<button onClick={()=>openObjectTag(chosen.tagId!)}>Object tags</button>}<button onClick={()=>inspector.show('details')}>Transform</button><button disabled={!nativeDeviceReady||fly||cameraLocked||!!externalCameraAuthority} onClick={()=>{setPlayerView(false);setFrame(n=>n+1);}}>{nativeDevice.original.class==='vehi'?'Frame native vehicle':nativeDevice.original.class==='weap'?'Frame native weapon':'Frame native device'}</button>{onReviewDevice&&<button onClick={onReviewDevice}>{nativeDevice.original.class==='vehi'?'Review vehicle source':nativeDevice.original.class==='weap'?'Review weapon source':'Review device source'}</button>}<button onClick={()=>setNativeDevice({...nativeDevice,locked:!nativeDevice.locked})}>{nativeDevice.locked?'Unlock device handles':'Lock device handles'}</button><button onClick={()=>{setNativeDevice({...nativeDevice,active:false});setLocalSelected(null);}}>Hide device handles</button></div>}
          {!cinematic&&nativeVolume?.active&&<div className="viewport-object-actions" role="status"><strong>Trigger area · {nativeVolume.original.name}</strong><span>Source box proposal · Move (W), Rotate (E), Size (R); F frames</span><button disabled={fly||cameraLocked||!!externalCameraAuthority} onClick={()=>setNativeVolume({...nativeVolume,focus:Date.now()})}>Frame trigger area</button>{onReviewTrigger&&<button onClick={onReviewTrigger}>Review trigger source</button>}<button onClick={()=>setNativeVolume({...nativeVolume,locked:!nativeVolume.locked})}>{nativeVolume.locked?"Unlock trigger handles":"Lock trigger handles"}</button><button onClick={()=>setNativeVolume({...nativeVolume,active:false})}>Hide trigger handles</button></div>}
          {!cinematic&&nativeCamera?.active&&<div className="viewport-object-actions"><strong>Cutscene camera · {nativeCamera.original.name||nativeCamera.original.index}</strong><span>Editor preview · fly/orbit, then return and capture the viewport pose</span>{onReviewCamera&&<button onClick={onReviewCamera}>Review cutscene camera source</button>}<button onClick={()=>setNativeCamera({...nativeCamera,active:false})}>Leave camera preview</button></div>}
          {!cinematic&&nativeAiStart?.active&&<div className="viewport-object-actions" role="status">
            <strong>{nativeAiStart.kind==='player'?'Player start draft':nativeAiStart.kind==='firing'?'AI firing draft':nativeAiStart.kind==='patrol'?'AI patrol draft':'AI start draft'} · {nativeAiStart.encounterName} / {nativeAiStart.kind==='firing'?'Group '+nativeAiStart.group?.toUpperCase():nativeAiStart.squadName} / {nativeAiStart.start}</strong>
            <span>{nativeAiStart.kind==='firing'?'Move (W)':'Move (W) / Rotate (E)'}</span>
            <button disabled={fly||cameraLocked||externalCameraAuthority} title="Frame the coordinate proposal. Release fly navigation or camera ownership first."
              onClick={()=>setNativeAiStart({...nativeAiStart,focus:Date.now()})}>{nativeAiStart.kind==='player'?'Frame player start':nativeAiStart.kind==='firing'?'Frame AI firing position':nativeAiStart.kind==='patrol'?'Frame AI patrol point':'Frame AI start'}</button>
            {onReviewAiStart&&<button onClick={showAiPanel&&!nativeAiStart.kind?()=>{setNativeAiStart({...nativeAiStart,reviewRequest:Date.now()});revealPanel('ai-encounters');}:onReviewAiStart}>{nativeAiStart.kind==='player'?'Review player start source':nativeAiStart.kind==='firing'?'Review AI firing source':nativeAiStart.kind==='patrol'?'Review AI patrol source':'Review AI start source'}</button>}
            <button onClick={()=>setNativeAiStart({...nativeAiStart,active:false})}>Hide handles</button>
          </div>}
          {visibleSwitch && <div className="viewport-object-actions" role="status">
            Compiled switch volume {visibleSwitch.triggerIndex} · BSP {visibleSwitch.sourceBsp} → {visibleSwitch.destinationBsp}
            <button type="button" onClick={()=>setCompiledSwitch(null)}>Hide switch volume</button>
          </div>}
          {encounterPick&&<div className="viewport-object-actions" role="status">Click a floor to center the encounter. <button onClick={()=>setEncounterPick(null)}>Cancel placement</button></div>}
          {pickTarget&&<div className="viewport-object-actions" role="status">Click {pickingLanding==='ridge'?'a walkable canyon-top floor':pickingLanding?'the landing floor':'an edge'} on {pickTarget==='base'?'this region':'the donor region'}. <button onClick={()=>{setPickTarget(null);setPickingLanding(null);}}>{pickingLanding==='ridge'?'Cancel ridge selection':pickingLanding?'Cancel landing selection':'Cancel edge selection'}</button></div>}
          {!cinematic && selectedLevel !== null && selectedLevelView &&
            <div className="viewport-object-actions" role="status" aria-label="Map selection">
              <strong>{selectedLevel === -1 ? 'Whole map' : inspection?.mesh.parts?.[selectedLevel]?.name ?? 'BSP region'} selected</strong>
              <span>{selectedLevelView.ids.length} placed objects</span>
              {mapPivot && <span>Drag the square or an axis to move the map</span>}
              {selectedLevel === -1 && canStageWholeMap &&
                <button type="button" onClick={() => inspector.show('details')}>Whole-map translation</button>}
              <button type="button" onClick={() => {setPlayerView(false);setFrame(n=>n+1);}}>Frame selection</button>
              <button type="button" onClick={() => setSelected(null)}>Deselect map</button>
            </div>}
          {assetDrag.target && <span className="viewport-asset-drop-target" aria-hidden="true"
            style={{left: assetDrag.target.x, top: assetDrag.target.y}} />}
          {assetDrag.dragging && (
            <div className="viewport-asset-drop-hint">
              {assetDrag.target ? 'Release to place' : 'Drag into the viewport'} · Esc cancels
            </div>
          )}
          {!cinematic &&
            inspection &&
            [6, 7, 609].includes(inspection.header.version) &&
            inspection.resources.some(resource => resource.name === 'bitmaps.map' && resource.required) &&
            !project.source?.resourceSha256?.['bitmaps.map'] && (
              <div className="gs-texture-setup" role="status">
                <strong>{Object.values(shaderTextures).some(t=>t.userData.runtimePreview)
                  ? 'Compatible runtime textures loaded. Original resources complete the remaining images.'
                  : 'Map textures need their original bitmaps.map.'}</strong>
                <button
                  disabled={!native || connectingTextures || !onResourcesConnected}
                  onClick={() => void locateTextures()}
                >
                  {connectingTextures ? 'Verifying textures…' : 'Locate Halo Textures'}
                </button>
                {textureSetupError && <span role="alert">{textureSetupError}</span>}
              </div>
            )}
          <div className="viewport-label">
            <span className="live-dot" />
            {collisionReadback?collisionReadback.label:previewMesh?.positions.length || assemblyDonor.preview?.surfaces.length
              ? !renderAvailable
                ? 'Collision view'
                : debugHint ?? (Object.keys(lightmapTextures).length
                    ? 'Map lighting preview'
                    : Object.keys(shaderTextures).length
                      ? 'Texture preview · lighting incomplete'
                      : 'Geometry preview · see Scene for textures')
              : project.assets.length
                ? 'Imported workshop geometry'
                : 'Empty project scene'}
          </div>
          {!!inspection?.mesh.parts?.length && (
            <select
              className="bsp-control"
              aria-label="Visible BSP"
              value={bsp}
              onChange={(e) => {setSurfaceSelection(null);setSelectedLevel(null);setBsp(Number(e.target.value));}}
            >
              {inspection.mesh.parts.map((p, i) => (
                <option key={i} value={i}>
                  {p.name}
                </option>
              ))}
              <option value={-1}>All BSPs</option>
            </select>
          )}
          <div
            className="axis-hint"
            aria-label="Gizmo axis colors: X red, Y green, Z blue"
            title="Select an asset to drag these axis-colored gizmo arrows: red X, green Y, blue Z. Hold RMB to navigate; release to transform."
          >
            <span className="gs-axis-x">X</span>
            <span className="gs-axis-y">Y</span>
            <span className="gs-axis-z">Z ↑</span>
          </div>
          <div className="viewport-help">
            {fly
              ? 'Hold RMB + drag to look · hold RMB + WASD to fly · R/F up/down · Shift boost'
              : 'Hold RMB + WASD to fly/look · left-drag orbit · wheel zoom · F frame scene'}
          </div>
          {!cinematic&&<LevelPanelShortcuts placement="viewport" />}
        </div>
        <HeaderTools target={!cinematic&&activity.active&&activity.scope?.startsWith('level:')?'gs-viewport-strip':''}>
        <footer className="viewport-footer">
          {!pickTarget&&!cinematic&&!chosen&&surfacePick&&inspection&&surfacePick.sourceHash===inspection.sha256&&<div className="viewport-bsp-actions" role="group" aria-label="BSP surface actions" data-native-surface={surfacePick.bspIndex} data-source-hash={surfacePick.sourceHash}
            data-move-pivot={bspMovePoints.length ? JSON.stringify(bspMovePoints) : undefined}>
            <strong title="Ctrl-click to add or remove a selection. Drag an axis to move the selection.">{surfacePicks.length > 1
              ? surfacePicks.length + ' ' + (surfaceMode === 'vertex' ? 'vertices' : surfaceMode + 's')
              : <>BSP {surfacePick.bspIndex+1} · {canMoveBspSurface ? "move geometry" : "inspect"}</>}</strong>
            {surfacePick.faceVertices && <div role="group" aria-label="Compiled BSP selection">
              {(['face','edge','vertex'] as const).map(mode =>
                <button key={mode} type="button" aria-pressed={surfaceMode === mode} onClick={() => {
                  if (mode !== surfaceMode && surfacePicks.length > 1) setSurfaceSelection([surfacePick]);
                  setSurfaceMode(mode);
                }}>
                  {mode==='face'?'Face':mode==='edge'?'Edge':'Vertex'}
                </button>)}
            </div>}
            <button type="button" title="Select this BSP and the objects placed in it."
              onClick={() => selectCompiledLevel(surfacePick.bspIndex)}>Select region</button>
            <button type="button" aria-pressed={boxBspParts} title="Alt-drag selects objects unless BSP box selection is on."
              onClick={() => setBoxBspParts(value => !value)}>Box BSP parts</button>
            <button onClick={()=>openObjectTag(surfacePick.shaderTagId)}>Surface shader</button>
            {canMoveBspSurface && surfaceMode === 'face' && surfacePicks.length === 1 && <>
              <NumberField label="Extrusion depth" value={extrusionDepth} onCommit={setExtrusionDepth} min={-10} max={10} step={0.05} />
              <button type="button" onClick={extrudeSelectedFace}>Extrude face</button>
            </>}
            {canCloseGap && <button type="button" title="Fill a flat, convex opening of up to 16 edges using its rim and material." onClick={closeSelectedGap}>Close edge gap</button>}
            {hasBspEdits && onBakeBuild && <button type="button" title="Build the edited geometry, collision and lighting through the selected Custom Edition target." onClick={()=>void onBakeBuild()}>Rebuild edited BSP</button>}
            {hasBspEdits && <button type="button" title="Export the edited render geometry as OBJ" onClick={()=>exportInspectedMesh(previewMesh,`${inspection.header.name}_bsp_draft`)}>Export geometry</button>}
            <button onClick={()=>{writeMapSession(project.id,'bsp.open',true);revealPanel('construction');}}>Connect / tunnel</button>
            <button onClick={()=>setSurfaceSelection(null)}>{surfacePicks.length > 1 ? 'Deselect all' : 'Deselect surface'}</button>
          </div>}
          <div className="viewport-status">
            {!cinematic && nativeCommand?.active && (
              <div className="viewport-object-actions viewport-footer-actions" role="group" aria-label="Command route actions">
                <strong title="Unsaved waypoint · Move (W), Frame (F)">Command route · {nativeCommand.list.name || nativeCommand.list.index} / Point {nativeCommand.point}</strong>
                <button type="button" title="Start at the selected point, then drag the new waypoint. Add a scripted hold after the last stop."
                  disabled={fly||cameraLocked||!!externalCameraAuthority||nativeCommand.locked||!nativeCommandPoint(nativeCommand)
                    ||nativeCommand.list.points.length>=64||nativeCommand.list.commands.length>=64
                    ||nativeCommand.list.commands.at(-1)?.atom==='wait'}
                  onClick={()=>setNativeCommand({...nativeCommand,
                    list:appendRoutePoint(nativeCommand.list,nativeCommand.point),
                    point:nativeCommand.list.points.length,
                  })}>Add waypoint</button>
                <button disabled={fly || cameraLocked || !!externalCameraAuthority}
                  onClick={() => setNativeCommand({ ...nativeCommand, focus: Date.now(), frameRoute: false })}>Frame command point</button>
                <button disabled={fly || cameraLocked || !!externalCameraAuthority}
                  onClick={() => setNativeCommand({ ...nativeCommand, focus: Date.now(), frameRoute: true })}>Frame command route</button>
                {onReviewCommand && <button onClick={onReviewCommand}>Review command source</button>}
                <button onClick={() => setNativeCommand({ ...nativeCommand, locked: !nativeCommand.locked })}>
                  {nativeCommand.locked ? 'Unlock command handles' : 'Lock command handles'}
                </button>
                <button onClick={() => setNativeCommand({ ...nativeCommand, active: false })}>Hide command handles</button>
              </div>
            )}
            {!cinematic && chosen && !nativeSourceScope && (
              <div className="viewport-object-actions viewport-footer-actions" role="group" aria-label="Selected object actions">
                <strong title={selectedAuthoredName ? chosen.name : undefined}>{groupSelection.length > 1 && groupSelection.includes(chosen.id) ? groupSelection.length + ' objects selected' : selectedAuthoredName ?? chosen.name}</strong>
                {(chosen.tagId !== null || chosen.sourceModel) && (
                  <button
                    onClick={() =>
                      chosen.sourceModel
                        ? openObjectTag(chosen.sourceModel.tagId, chosen.sourceModel.projectId)
                        : openObjectTag(chosen.tagId!)
                    }
                  >
                    Object tags
                  </button>
                )}
                <button onClick={() => inspector.show('details')}>Transform</button>
                {bipedAnimationTag && <button type="button" onClick={()=>onBipedAnimations?.(bipedAnimationTag.id)}>Edit biped animations</button>}
                {canOpenCampaignLink && <button type="button" onClick={()=>inspector.show('forge')}>Campaign Live Link</button>}
                {canOpenForgeLive && <button type="button" onClick={()=>inspector.show('forge')}>Forerunner Live Link</button>}
                <button onClick={() => setSelected(null)}>Deselect object</button>
              </div>
            )}
            {!cinematic&&<LevelPanelShortcuts placement="status" />}
            {assemblyPlan&&<span data-testid="assembly-source-status" data-joined-triangles={assemblyDonor.preview?.surfaces.reduce((n,s)=>n+s.mesh.indices.length/3,0)??0} data-source-sha={assembly?.open.inspection?.sha256??''} data-ready={!!ownedModels[assemblyTerrainKey]?.ready} data-preview-id={assembly?.open.project.id??''} data-texture-id={Object.values(ownedModels[assemblyTerrainKey]?.shaderTextures??{})[0]?.uuid??''} data-shaders={Object.keys(ownedModels[assemblyTerrainKey]?.shaderTextures??{}).length} data-lightmaps={Object.keys(ownedModels[assemblyTerrainKey]?.lightmapTextures??{}).length} title="Original regions and validated joined source share one renderer. Preview joined seam in Construction displays the rebuilt connection. New native lightmaps and gameplay still require compilation and a Halo test.">{assemblyDonor.error||assembly?.warning||modelIssues[assemblyTerrainKey]||(assemblyDonor.loading?'Reading verified donor source…':!ownedModels[assemblyTerrainKey]?.ready?'Loading donor native materials…':assemblyDonor.preview?'Joined source geometry · native rebuild required':'Source regions · Preview the connection in Construction')}</span>}
            <span className="viewport-status-detail">{formatNumber((previewMesh?.indices.length ?? 0) / 3)} triangles</span>
            <span className="viewport-status-detail">{Object.keys(inspection?.modelMeshes ?? {}).length} model types</span>
            <span aria-label="Viewport object count">{viewportProject.scene.length} objects</span>
            {drop && !drop.placedId && <span role="status" data-preview-triangles={(dropPreview?.mesh.indices.length??0)/3}>Placing {drop.asset.name}…</span>}
            {regionView&&!regionReport?.memberships&&<span role="status">
              {regionReport?'Placement regions unavailable · showing all objects':'Reading placement regions…'}
            </span>}
            {!!inspection?.decals?.length && <span className="viewport-status-detail">{inspection.decals.length} authored decals</span>}
            <ViewportPerformance projectId={project.id} viewport={viewportElement} active={activity.active && activity.graphicsResident} />

          </div>
        </footer>
        </HeaderTools>
      </section>
      {!cinematic && library && (
        <WorkspacePanel id="asset-library" label="Asset library" title="Asset Library" defaultDock="bottom" defaultSize={defaultAssetShelfHeight} defaultOpen>
          <ViewportAssetLibrary
            repairProject={immersiveWritable?project:undefined} onRepairBusy={setAssetBusy}
            documents={librarySources}
            openTag={library.onOpenSourceTag}
            projectId={project.id}
            assets={catalog}
            acceptClick={assetDrag.acceptClick}
            begin={assetDrag.begin}
            activate={assetDrag.activate}
            canReplace={canReplace}
            replace={(item) => {
              if (chosen&&canReplace) void dropAsset(item.key, chosen.position, chosen.id);
            }}
            importModel={copy => void importMesh(viewPoint(),copy)}
            importSound={() =>
              void library.onImportSound(viewPoint()).then((added) => {
                if (added) revealPanel('map-sounds');
              })
            }
            placementFailures={placementFailures.failures}
            retryAsset={key=>placementFailures.retry(key,dropAsset)}
            dismissFailure={placementFailures.dismiss}
            materialTools={terrainShader && terrainBitmap && immersiveWritable && <section className="terrain-material-inspector" aria-label="Replace shared material bitmap">
              <div className="terrain-material-actions">
                <strong title={terrainShader.path}>Replace shared bitmap</strong>
                <button type="button" className="small-button" onClick={() => setTerrainBitmapField(null)}>Done</button>
              </div>
              <p className="subtle">Applies to all surfaces using this shader. Choose a bitmap from this map.</p>
              <MaterialBitmapSwap key={terrainShader.id+':'+terrainBitmap.key} project={project}
                nativeEdit={{version:inspection!.header.version,dirty:nativeSourceDirty||!immersiveWritable}}
                localPreview={terrainBitmap.key==='shader-base-bitmap'?inspectorBitmapPreview(terrainShader):undefined}
                shader={terrainShader} field={terrainBitmap} tags={inspection!.tags} change={editTerrainBitmap} />
            </section>}
            importing={assetBusy}
            busy={library.busy || assetBusy || !dropReady}
          />
        </WorkspacePanel>
      )}
      {!cinematic && selectedId === undefined && (
        <WorkspacePanel id="map-sounds" label="Map sounds">
          {inspection ? (
            <MapSounds
              expanded
              key={project.source?.resourceSha256?.['sounds.map']}
              projectId={project.id}
              project={project}
              edit={edit}
              inspection={inspection}
              onOpenTag={openObjectTag}
              onResources={() =>
                void (async () => {
                  try {
                    await onBeforeResources?.();
                    const open = await call<OpenProject | null>('choose_project_resources', {
                      projectId: project.id,
                    });
                    if (open) await onResourcesConnected?.(open);
                  } catch (error) {
                    notify(String(error));
                  }
                })()
              }
            />
          ) : (
            <SoundMixer
              project={project}
              inspection={null}
              sourceProjectId={project.id}
              tagId={null}
              edit={edit}
            />
          )}
        </WorkspacePanel>
      )}
      {showAiPanel&&<WorkspacePanel id="ai-encounters" label="AI encounters">
        {aiPanelOpen&&<NativeTagOperations project={project} dirty={nativeSourceDirty||!immersiveWritable} epoch={nativeSourceEpoch}
          workspace viewportAi label="Encounter controls" onLevelEditor={()=>revealPanel('ai-encounters')}
          onEncounterMarkers={setEncounterMarkers} onPickEncounterCenter={place=>{
            setPickTarget(null);setNativeVolume(null);setNativeAiStart(null);setFly(false);setPlayerView(false);setSelected(null);
            setEncounterPick(()=>place);
          }}/>}
      </WorkspacePanel>}
      {canAuthorLoot&&lootPanel&&<WorkspacePanel id="extraction-loot" label="Extraction loot">
        <div className="extraction-loot-controls">
          {inspection?.header.version===13&&!inspection.header.extended&&<PassengerFares key={project.id} project={project} readOnly={!immersiveWritable} edit={edit}/>}
          {inspection?.header.version===13&&<ExtractionSupply key={project.id+inspection.sha256} projectId={project.id} inspection={inspection}
            stores={project.extractionSupply??[]} readOnly={!immersiveWritable}
            onChange={stores=>{
              const current=projectValue.current;
              if(current.id!==project.id||current.source?.sha256!==inspection.sha256||current.extractionSupply!==project.extractionSupply)return false;
              return edit({...current,extractionSupply:stores},'Configure Extraction supply store');
            }}/>}
          <label>Spawn pool<select aria-label="Spawn pool" disabled={checkingLoot} value={lootRegion?.regionId??""} onChange={event=>setLootRegionId(event.target.value)}>
            <option value="">Choose a region</option>
            {lootLayout?.regions.map(region=><option key={region.regionId} value={region.regionId}>
              {region.mapName} · BSP {region.bspIndex+1}{lootLayout.extraction?.[region.regionId]?" · Saved":""}
            </option>)}
          </select></label>
          {!lootLayout?.regions.some(region=>region.regionId===visibleLootRegionId)&&<button disabled={!immersiveWritable}
            onClick={()=>{
              try{
                const layout=addOpenedAtlasBsp(lootLayout,inspection!,bsp);
                if(edit({...project,megaworldLayout:layout},"Add visible Extraction region")!==false)setLootRegionId(visibleLootRegionId);
              }catch(error){notify(String(error));}
            }}>Add visible BSP</button>}
          {lootRegion&&lootLayout&&<>
            <label>Loot type<select disabled={checkingLoot} value={lootCategory} onChange={event=>setLootCategory(event.target.value as typeof lootCategory)}>
              <option value="weap">Weapon</option><option value="eqip">Equipment</option><option value="vehi">Vehicle</option>
            </select></label>
            <label>Loot item<select disabled={checkingLoot} value={lootAssetKey} onChange={event=>setLootAsset(event.target.value)}>
              {lootAssets.length===0&&<option value="">No matching items in this map</option>}
              {lootAssets.map(item=><option key={item.key} value={item.key} title={item.path}>{item.path}</option>)}
            </select></label>
            <button disabled={!immersiveWritable||!dropReady||!lootAssetKey||assetBusy||checkingLoot} aria-pressed={placingLoot}
              onClick={()=>setPlacingLoot(active=>!active)}>{placingLoot?"Cancel placement":"Place in viewport"}</button>
            {showAiPanel&&<button onClick={()=>{setPlacingLoot(false);revealPanel('ai-encounters');}}>Edit enemy encounters</button>}
            <AtlasExtraction key={lootRegion.regionId} inline layout={lootLayout} region={lootRegion} project={project} readOnly={!immersiveWritable}
              onLayout={(layout,description)=>edit({...projectValue.current,megaworldLayout:layout},description)}/>
          </>}
        </div>
      </WorkspacePanel>}
      <LevelInspector state={inspector} selectionKey={selectedDefinition?.key} emptyDetails={!selectedDefinition&&!cinematic&&selectedId===undefined&&!pickTarget}
        onDetachTag={onDetachTags&&tagContext?.inspection?anchor=>{
          const id=readMapSession<number|null>(tagContext.project.id,'viewport.tags.selected',tagRequest);
          return id===null?Promise.resolve(false):onDetachTags(tagContext.project.id,id,anchor);
        }:undefined}
          tag={!cinematic && selectedId === undefined ? <>{terrainMaterialAction}{assemblyPick ? (
            <AssemblyMaterialSource key={assemblyPick.projectId+':'+assemblyPick.sha256+':'+assemblyPick.tagId}
              selection={assemblyPick} source={assembly} plan={assemblyPlan} library={library}/>
          ) : tagContext?.inspection ? (
            <ViewportTags
                key={tagContext.project.id}
                project={tagContext.project}
                sourceTitle={tagContext.project.id !== project.id ? tagContext.project.title : undefined}
                dirty={tagDocument?.history.dirty??false}
                inspection={tagContext.inspection}
                requestedTagId={tagRequest}
                requestRevision={tagRevision}
                requestedMaterial={requestedMaterial}
                emptySelectionMessage={selectedDefinition?.tagId===null ? (chosen?.kind==='Player spawn'
                  ? 'Player spawns have no bitmap of their own. Use Details to edit the spawn point.'
                  : 'Select a single model or surface to edit its definition.') : undefined}
                onSelectMap={onSelectMap}
                localImages={tagContext.project.id===project.id && !cinematic && renderAvailable ? inspectorImages : undefined}
                localPreview={tagContext.project.id===project.id ? inspectorBitmapPreview : undefined}
                materialStatus={tagContext.project.id===project.id ? bitmapSwapStatus : undefined}
                onBitmapChange={tagContext.project.id===project.id && renderAvailable ? () => setViewMode('render') : undefined}
                instance={tagContext.project.id===project.id&&chosen&&!chosen.sourceModel&&chosen.tagId===tagRequest&&['Control','Machine','Vehicle'].includes(chosen.kind)&&onReviewDevice?{name:chosen.name,busy:openingPlacement,onEdit:()=>void reviewObjectPlacement(chosen)}:undefined}
                edit={edit}
                notify={notify}
                onFullEditor={(id) => onOpenTag?.(id, tagContext.project.id)}
                onSave={library ? () => library.onSaveMap(tagContext.project.id) : onBeforeResources}
              />
          ) : (
            <>
              <p>{tagRequest===null?'Select an object or surface to see its definition.':'Open the source map to edit its definition.'}</p>
              {library && tagRequest !== null && <button disabled={library.busy} onClick={() => void library.onOpenSourceTag(tagSource, tagRequest)}>Open source map in Tag editor</button>}
            </>
          )}</> : undefined}
        forge={!cinematic && inspection && (canEditForgeLayout || campaignForgeMap || project.forgeSidecar) ? (
          <ForgeSidecarPanel key={project.id} project={project} map={inspection} edit={edit} selected={chosen}
            onSelect={id => { setLocalSelected(id); onSelectObject?.(id); }}
            onLivePreview={setForgeLivePreview} sourceDirty={nativeSourceDirty} savedSourceModifiedAt={savedSourceModifiedAt} />
        ) : undefined}
        scene={<aside className="panel inspector gs-scene-inspector">
          <section className="gs-world-environment-panel">
            <h3 title={sourceAppearance?.skyPath??undefined}>Lighting &amp; fog</h3>
            {sourceAppearance?.warnings[0] && <p className="subtle">{sourceAppearance.warnings[0]}</p>}
            {chosen && !cinematic && <section className="gs-object-lighting-report">
              <button type="button" aria-pressed={inspectObjectLighting} onClick={() => {
                if (inspectObjectLighting) setObjectLighting(null);
                setInspectObjectLighting(!inspectObjectLighting);
              }}>{inspectObjectLighting ? 'Hide selected object lighting' : 'Inspect selected object lighting'}</button>
              {inspectObjectLighting && <div aria-live="polite">
                <strong>{chosen.name}</strong>
                {objectLighting?.objectId===chosen.id ? <>
                  <div>{objectLighting.message}</div>
                  {objectLighting.bspIndex!==undefined && <div title={objectLighting.shader}>
                    BSP {objectLighting.bspIndex+1} · Lightmap page {objectLighting.page}
                  </div>}
                  {objectLighting.primary && <div title="Incoming RGB sampled by the editor preview.">
                    Incoming RGB {objectLighting.primary.map(channel=>channel.toFixed(2)).join(' / ')}
                  </div>}
                </> : <div>Reading baked lighting…</div>}
                <div className="subtle">Editor preview at the object’s current placement.</div>
              </div>}
            </section>}
            <EnvironmentControls
              value={environment}
              persisted
              skyPath={nativeSky?.skyPath}
              bakedQuality={project.nativeLighting?.quality} bakedEnvironment={project.nativeLighting?.environment}
              bakeDisabled={!native?'Native baking requires the desktop application.':!project.bspAssembly&&![13,609].includes(inspection?.header.version??0)?'Preview only. Open an MCC or Custom Edition map to bake.':!nativeSky?.skyPath||nativeSky.skyReferenceCount!==1?'Choose a map with one sky to bake.':hasBspEdits?'Rebuild your geometry before baking.':undefined}
              onBake={onBakeLighting?async quality=>{
                if(!nativeSky?.skyPath||nativeSky.skyReferenceCount!==1)throw Error('A native bake needs one source sky.');
                await onBakeLighting(project.id,{skyPath:nativeSky.skyPath,environment:structuredClone(environment),quality});
              }:undefined}
              onChange={(next) => {
                edit({ ...project, worldEnvironment: next }, 'Change world lighting and fog');
              }}
            />
            {project.worldEnvironment && (
              <button
                className="small-button"
                onClick={() => {
                  edit({ ...project, worldEnvironment: null }, 'Use map-authored environment');
                }}
              >
                Use map lighting and fog
              </button>
            )}
            <details className="gs-scene-gpu"><summary>GPU lightmap preview</summary>
            {!cinematic&&inspection&&<GpuLightmapDraft extraReplacements={extraReplacements} replacements={replacements} lightmaps={lightmapTextures} textures={shaderTextures} extras={sourceExtraTextures} project={project} dirty={nativeSourceDirty||!immersiveWritable} epoch={nativeSourceEpoch} hasNativeSettings={!!onBakeLighting} renderer={gpuDraftRenderer} mesh={gpuDraftMesh} inspection={inspection}
              environment={environment} active={activity.active} reserveBytes={reserveGpuDraftBytes}/>}
            </details>
          </section>
          <RenderFeatures project={project} edit={edit} />
          {inspection && !cinematic && (
            <details className="scene-map-tools" aria-label="Map exports and report">
              <summary>Export &amp; map report</summary>
              <div className="button-row">
                <button type="button" className="small-button" onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(createPreviewEvidence(inspection, new Date().toISOString()));
                    notify('Map report copied.');
                  } catch {
                    notify('Clipboard access was unavailable.');
                  }
                }}>Copy map report</button>
                <button type="button" className="small-button" disabled={!previewMesh?.indices.length}
                  title="Export the viewed BSP as static geometry"
                  onClick={() => exportInspectedMesh(previewMesh, `${inspection.header.name}_bsp_${bsp}`)}>Export viewed BSP as OBJ</button>
              </div>
              {!!Object.keys(inspection.modelMeshes ?? {}).length && <div className="button-row">
                <select aria-label="Static model to export" value={exportModelId}
                  onChange={event => setExportModelId(event.currentTarget.value)}>
                  <option value="">Choose a static model…</option>
                  {Object.keys(inspection.modelMeshes ?? {}).map(id => <option key={id} value={id}>Tag model #{id}</option>)}
                </select>
                <button type="button" className="small-button" disabled={!exportModelId}
                  onClick={() => exportInspectedMesh(inspection.modelMeshes?.[exportModelId], `halo_model_${exportModelId}`)}>
                  Export selected model OBJ
                </button>
              </div>}
            </details>
          )}
          {!cinematic && (
            <VisibilityZones
              project={project}
              edit={edit}
              onSelectScene={() => setSelected(null)}
              onSave={onBeforeResources}
            />
          )}
          {showMaterials && materials.length > 0 && (
            <div className="material-lens">
              <details><summary>Texture sources &amp; loading</summary>
              {inspection?.header.version === 13 && (
                <div className="gs-resource-audit">
                  <p>
                    {project.source?.resourceSha256?.['mcc-textures']
                      ? 'MCC texture bundle pinned · exact imeta / ipak entries · original pixels'
                      : 'Connect the installed MCC texture packs to load external map materials.'}
                  </p>
                  <button
                    className="small-button"
                    disabled={autoPreviewLocked}
                    onClick={() =>
                      void (async () => {
                        try {
                          await onBeforeResources?.();
                          const opened = await call<OpenProject>('connect_mcc_texture_resources', {
                            projectId: project.id,
                          });
                          if (onResourcesConnected) await onResourcesConnected(opened);
                          else
                            notify(
                              'MCC resources reconnected. Reopen this map to refresh its texture identity.',
                            );
                        } catch (e) {
                          notify(String(e));
                        }
                      })()
                    }
                  >
                    Reconnect MCC texture packs
                  </button>
                </div>
              )}
              {native && inspection && matchesClassicBitmapRuntime(inspection.header.version) && (
                <div className="gs-resource-audit" role="status">
                  <button
                    type="button"
                    className="small-button"
                    disabled={
                      auditingResources ||
                      !(
                        bitmapResourceSha256(project.source)
                      )
                    }
                    title="Checks the original project-selected bitmaps.map hash, bounded header, index paths and resource offsets. Does not extract, copy, or alter textures. Select resources in Build first."
                    onClick={() => void checkResourceIndex()}
                  >
                    {auditingResources
                      ? 'Checking original resource index…'
                      : 'Verify selected bitmaps.map index'}
                  </button>
                  {!(
                    bitmapResourceSha256(project.source)
                  ) && (
                    <small>
                      Use Build → Choose source resources to select and hash the matching bitmaps.map first.
                    </small>
                  )}
                  {resourceAudit && (
                    <div>
                      <small>
                        {resourceAudit.resourceCount} indexed resources ·{' '}
                        {resourceAudit.exactBitmapPathMatches} exact bitmap paths ·{' '}
                        {resourceAudit.missingBitmapPathMatches} unmatched ·{' '}
                        {resourceAudit.ambiguousBitmapPaths} duplicate paths
                      </small>
                      <small>{resourceAudit.warning}</small>
                    </div>
                  )}
                </div>
              )}
              <label className="shader-file-pick">
                Convert DDS to TIFF
                <input
                  type="file"
                  accept=".dds"
                  aria-label="Convert selected DDS to TIFF source"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void exportLocalDdsTiff(file);
                    event.target.value = '';
                  }}
                />
              </label>

              {native && inspection?.renderMesh && (
                <div className="gs-owned-material-batch" role="status">
                  <label>
                    <input
                      type="checkbox"
                      checked={automaticTextures}
                      onChange={(e) => setAutomaticTextures(e.target.checked)}
                    />{' '}
                    Load map appearance automatically
                  </label>
                  <p title="One read-only SHA-verified cache snapshot per click and, if necessary, one exact pinned bitmaps.map index. Bounded output and decoded textures; nothing written to a Halo installation.">
                    Verified classic materials · one batch, up to {MAX_OWNED_PREVIEWS_PER_CLICK} image slots
                  </p>
                  <div className="gs-owned-material-actions">
                    <button
                      type="button"
                      className="small-button"
                      title="Preview verified shader_environment base maps and shader_model diffuse maps from one SHA-256-pinned batch. Manually selected images are preserved."
                      disabled={autoPreviewLocked || !ownedPreviewPlan?.shaderTasks.length}
                      onClick={() => void previewVerifiedMaterialBatch('shader')}
                    >
                      Preview verified diffuse ({ownedPreviewPlan?.shaderTasks.length ?? 0} eligible)
                    </button>
                    <button
                      type="button"
                      className="small-button"
                      title="Use each BSP's exact lightmap bitm dependency and its page index, only when secondary UVs are verified and all sections agree. Does not imply engine-authentic radiosity."
                      disabled={autoPreviewLocked || !ownedPreviewPlan?.lightmapTasks.length}
                      onClick={() => void previewVerifiedMaterialBatch('lightmap')}
                    >
                      Preview verified lightmaps ({ownedPreviewPlan?.lightmapTasks.length ?? 0} eligible)
                    </button>
                    <button
                      type="button"
                      className="small-button"
                      title="Auto-preview both exact diffuse maps and BSP-local lightmap pages using one source-verified batch. Halo lighting and shader blends remain approximate."
                      disabled={
                        autoPreviewLocked ||
                        !(
                          ownedPreviewPlan?.shaderTasks.length ||
                          ownedPreviewPlan?.lightmapTasks.length ||
                          ownedPreviewPlan?.detailTasks.length
                        )
                      }
                      onClick={() => void previewVerifiedMaterialBatch('both')}
                    >
                      Auto-preview verified materials
                    </button>
                    {autoPreviewProgress?.active && (
                      <button
                        type="button"
                        className="small-button"
                        title="Discard the pending results of the in-flight read-only batch. Another batch cannot begin until that native operation ends."
                        onClick={cancelAutoPreview}
                      >
                        Cancel queued previews
                      </button>
                    )}
                  </div>
                  <small>
                    {autoPreviewProgress
                      ? `${autoPreviewProgress.done}/${autoPreviewProgress.total} texture slots loaded${autoPreviewProgress.active ? ' · loading' : ' · finished'}${textureFailures.length ? ` · ${summarizeTextureFailures(textureFailures)}` : ''}`
                      : autoPreviewLocked
                        ? 'Finishing the canceled read-only native batch before another may start.'
                        : 'Exact source tag IDs only. Unavailable and unsupported formats are skipped, never replaced with guessed images.'}
                  </small>
                </div>
              )}
              {native && (
                <HaloTextures
                  project={project}
                  onConnected={onResourcesConnected}
                  onBeforeConnect={onBeforeResources}
                  notify={notify}
                />
              )}
              </details>
              <details><summary>Material checks{textureFailures.length ? " · "+textureFailures.length+" issues" : ""}</summary>
              {textureFailures.length > 0 && (
                <section className="forge-tool-diagnostics">
                  <h3>View texture details · Advanced Diagnostics</h3>
                  <p>{summarizeTextureFailures(textureFailures)}</p>
                  <button
                    className="small-button"
                    disabled={autoPreviewLocked}
                    onClick={() => void previewVerifiedMaterialBatch('both')}
                  >
                    Try again
                  </button>
                  <button
                    className="small-button"
                    onClick={() =>
                      downloadLocalText(
                        'halo-texture-diagnostics.json',
                        JSON.stringify(
                          {
                            sourceSha256: inspection?.sha256,
                            resourceSha256:
                              bitmapResourceSha256(project.source),
                            failures: textureFailures,
                          },
                          null,
                          2,
                        ),
                        'application/json',
                      )
                    }
                  >
                    Save diagnostics
                  </button>
                  <ul>
                    {textureFailures.map((item, i) => (
                      <li key={i}>
                        <code>
                          {item.bitmapTagId}:{item.imageIndex} · {item.code}
                        </code>{' '}
                        {item.reason}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {materialAudit && (
                <div className="gs-material-audit" role="status">
                  <p title="Bounded native cache-reader lookup of shader_environment base maps and shader_model diffuse maps. Does not extract pixel data or render game shaders.">
                    Bitmap references: {materialAudit.summary.resolved} exact primary maps,{' '}
                    {materialAudit.summary.missing} empty, {materialAudit.summary.invalid} invalid,{' '}
                    {materialAudit.summary.unavailable} unavailable, {materialAudit.summary.legacyUnverified}{' '}
                    from older metadata.
                  </p>
                  <button
                    className="small-button"
                    type="button"
                    onClick={exportMaterialAudit}
                    title="Save shader IDs, exact primary bitmap tag paths and lightmap sections as JSON. Read-only source metadata. This does not export game pixels or guarantee game shader compatibility."
                  >
                    Export material dependency report (.json)
                  </button>
                </div>
              )}
              {bspAudit.review && (
                <div className="gs-material-audit" aria-label="Compiled BSP render preflight">
                  <strong>Compiled BSP render preflight · source metadata</strong>
                  <p>
                    {bspAudit.review.checked.vertices} vertices / {bspAudit.review.checked.triangles}{' '}
                    triangles across {bspAudit.review.checked.materialRanges} material spans;{' '}
                    {bspAudit.review.checked.lightmapPages} BSP-specific lightmap pages.{' '}
                    {bspAudit.review.checked.degenerateTriangles} degenerate triangles.
                  </p>
                  <p>
                    {bspAudit.review.summary.errors} attribution errors / {bspAudit.review.summary.warnings}{' '}
                    cautions.
                    {bspAudit.review.summary.omittedFindings > 0
                      ? ` (${bspAudit.review.summary.omittedFindings} additional findings summarized but not listed)`
                      : ''}{' '}
                    This checks render-buffer consistency, <strong>not</strong> Halo collision, sealed
                    portals, radiosity or actual game loading.
                  </p>
                  <div className="analysis-actions">
                    <button
                      className="small-button"
                      type="button"
                      onClick={exportBspReview}
                      title="Export only source SHA-256, render counts, material tag IDs and bounded findings. Does not export source map paths, bitmap bytes, geometry or gameplay claims."
                    >
                      Export BSP preflight (.json)
                    </button>
                  </div>
                  {bspAudit.review.findings.length > 0 && (
                    <section className="forge-tool-diagnostics">
                      <h3>Inspect {bspAudit.review.findings.length} BSP preview findings</h3>
                      {bspAudit.review.findings.map((issue, i) => (
                        <p key={`${issue.code}-${i}`} className="forge-hint">
                          <strong>
                            {issue.severity} · {issue.code}
                          </strong>
                          : {issue.message}
                          {issue.bspIndex !== null ? ` (BSP ${issue.bspIndex + 1})` : ''}
                        </p>
                      ))}
                    </section>
                  )}
                </div>
              )}
              {bspAudit.error && (
                <Notice tone="warning">
                  BSP preflight unavailable: {bspAudit.error}. The source cache was not modified.
                </Notice>
              )}
              </details>
              {availableLightmapPages.length > 0 && (
                <details className="gs-lightmap-pages">
                  <summary>Lightmap images · {availableLightmapPages.length}</summary>
                  <small>Local preview only</small>
                  <label
                    className="shader-file-pick"
                    title="Use bsp_0_page_0.png and bsp_1_page_0.png when BSPs share a page number. A filename like page_3.png is accepted only if that page is unique across the entire map."
                  >
                    Match multiple pages by filename
                    <input
                      type="file"
                      multiple
                      accept=".dds,.png,.jpg,.jpeg,.webp"
                      aria-label="Batch attach extracted local lightmap page images"
                      onChange={(event) => {
                        const files = Array.from(event.target.files ?? []);
                        if (files.length) void attachLocalLightmapBatch(files);
                        event.target.value = '';
                      }}
                    />
                  </label>

                  <select aria-label="Lightmap image page" value={selectedPage?.key??''} onChange={event=>setPageKey(event.target.value)}>
                    {availableLightmapPages.map(page=><option key={page.key} value={page.key}>BSP {page.bspIndex+1} · Page {page.page}{lightmapTextures[page.key]?' · Loaded':''}</option>)}
                  </select>
                  {availableLightmapPages.filter(page=>page===selectedPage).map((page) => (
                    <div className="material-lens-assignment" key={page.key}>
                      <div>

                        <small>
                          {page.triangles} triangles · {page.materials} materials ·{' '}
                          {page.withRealUvs ? 'ready' : 'missing lightmap coordinates'}
                        </small>
                      </div>
                      <label className="shader-file-pick">
                        {lightmapNames[page.key] ?? `Choose image for bsp_${page.bspIndex}_page_${page.page}`}
                        <input
                          type="file"
                          disabled={!page.withRealUvs}
                          accept=".dds,.png,.jpg,.jpeg,.webp"
                          aria-label={`Local lightmap image for BSP ${page.bspIndex + 1} page ${page.page}`}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void attachLightmapPage(page.bspIndex, page.page, file);
                            event.target.value = '';
                          }}
                        />
                      </label>
                      {lightmapTextures[page.key] && (
                        <button
                          className="small-button"
                          onClick={() => {
                            setLightmapTextures((old) => {
                              const next={...old};
                              next[page.key]?.dispose();
                              delete next[page.key];
                              return next;
                            });
                            setLightmapNames((old) => {
                              const next={...old};
                              delete next[page.key];
                              return next;
                            });
                          }}
                        >
                          Clear page preview
                        </button>
                      )}
                    </div>
                  ))}
                </details>
              )}
              <details><summary>Material previews · {materials.length}</summary>
              <label className="shader-file-pick">
                Match multiple textures by filename
                <input
                  type="file"
                  multiple
                  accept=".dds,.png,.jpg,.jpeg,.webp"
                  aria-label="Choose local textures to auto match shader paths"
                  onChange={(event) => {
                    const files = Array.from(event.target.files ?? []);
                    if (files.length) void attachLocalTextureBatch(files);
                    event.target.value = '';
                  }}
                />
              </label>
              <div className="material-lens-list">
                <select aria-label="Preview material" value={selectedMaterial?.tagId??''} onChange={event=>setMaterialId(Number(event.target.value))}>
                  {materials.map(entry=><option key={entry.tagId} value={entry.tagId}>{lookupTag(inspection?.tags,entry.tagId)?.path??entry.tagId}{inspectorImages[entry.tagId]?' · '+inspectorImages[entry.tagId].file.name:''}</option>)}
                </select>
                {materials.filter(entry=>entry===selectedMaterial).map((entry) => {
                  const tag = lookupTag(inspection?.tags,entry.tagId);
                  const binding=materialAudit?.shaders.find(row=>row.shaderTagId===entry.tagId);
                  const target = lookupTag(inspection?.tags,binding?.bitmapTagId);
                  const bitmapTag = target?.class==='bitm'?target:undefined;
                  return (
                    <div className="material-lens-assignment" key={entry.tagId}>
                      <button
                        type="button"
                        disabled={!onOpenTag || !tag}
                        onClick={() => onOpenTag?.(entry.tagId)}
                        title="Open actual shader tag"
                      >
                        <span className="material-chip" style={{ backgroundColor: entry.color }} />
                        <span>
                          <strong>{tag?.path ?? `Tag 0x${entry.tagId.toString(16)}`}</strong>
                          <small>
                            {Math.round(entry.triangles)} triangles · {tag?.class ?? 'unresolved'}
                          </small>
                          <small title="The cache reader validates each primary bitmap datum against the original source tag table. You can still manually preview a texture for unsupported shaders.">
                            {tag?.primaryBitmapStatus === 'resolved' && bitmapTag
                              ? `Primary bitmap: ${bitmapTag.path}`
                              : tag?.primaryBitmapStatus
                                ? `Primary bitmap: ${tag.primaryBitmapStatus} (manual preview only)`
                                : tag && !tag.shaderPreview
                                  ? `Automatic ${tag.class} shader blending is unsupported; use a local exported image`
                                  : 'Primary bitmap: legacy/unverified (filename matching is not authoritative)'}
                          </small>
                        </span>
                      </button>
                      {native && bitmapTag && inspection && (
                        !canRequestBitmapMetadata(bitmapTag,inspection.header.version)
                          ? <small>This edition cannot preview that shared image. Choose a local file below.</small>
                          : bitmapTag.external && !bitmapResourceSha256(project.source)
                            ? <button type="button" disabled={connectingTextures} onClick={()=>void locateTextures()}>
                                {connectingTextures?'Connecting…':'Connect matching bitmaps.map'}
                              </button>
                            : bitmapSwaps.some(slot=>slot.shader===entry.tagId&&slot.role==='base')
                              ? <button type="button" title="Use Reset Bitmap in Shared tag to restore the original reference."
                                  onClick={()=>openObjectTag(entry.tagId)}>Review Bitmap change</button>
                              : <button className="small-button" type="button" disabled={!!loadingOwnedBitmap[entry.tagId]}
                                  title="Show the image from this map or its matching resources. Clears the local preview."
                                  onClick={()=>void previewOriginalBitmap(entry.tagId,bitmapTag.id)}>
                                  {loadingOwnedBitmap[entry.tagId]?'Loading original…':'Preview original texture'}
                                </button>
                      )}
                      <label className="shader-file-pick">
                        {inspectorImages[entry.tagId] ? 'Preview: '+inspectorImages[entry.tagId].file.name : textureNames[entry.tagId]
                          ? `Texture: ${textureNames[entry.tagId]}`
                          : 'Choose local DDS/image'}
                        <input
                          type="file"
                          accept=".dds,.png,.jpg,.jpeg,.webp"
                          aria-label={`Local texture for shader ${entry.tagId}`}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void attachShaderTexture(entry.tagId, file);
                            event.target.value = '';
                          }}
                        />
                      </label>
                      {inspectorImages[entry.tagId] ? <>
                        <button type="button" onClick={()=>clearLocalImage(entry.tagId)}>Clear preview</button>
                        {tag && !cinematic && materialBitmapFields(tag).some(field=>field.key==='shader-base-bitmap') && <button type="button" onClick={()=>openObjectTag(entry.tagId)}>Review in Shared tag</button>}
                      </> : shaderTextures[entry.tagId] && (
                        <button
                          type="button"
                          aria-label={`Remove shader texture ${entry.tagId}`}
                          onClick={() => {
                            setShaderTextures((previous) => {
                              const next={...previous};
                              next[entry.tagId]?.dispose();
                              delete next[entry.tagId];
                              return next;
                            });
                            setTextureNames((previous) => {
                              const next={...previous};
                              delete next[entry.tagId];
                              return next;
                            });
                          }}
                        >
                          Remove image
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              </details>
            </div>
          )}
        </aside>}>
        <aside className="panel inspector">
          <div className="selection-details-header" aria-live="polite">
            <strong>{chosen && groupSelection.length>1 ? `${groupSelection.length} objects selected`
              : selectedAuthoredName ?? chosen?.name ?? selectedMarker?.label ?? (selectedLevel === -1 ? 'Whole map' : terrain ? 'Terrain surface' : 'No selection')}</strong>
            {chosen && groupSelection.length<=1 && <small>Placed instance · {chosen.kind}</small>}
            {selectedMarker && <small>Compiled scenario · {selectedMarker.category}</small>}
            {chosen && groupSelection.length>1 && !pickupGroup && !startGroup && <small>Select one object to edit its properties.</small>}
          </div>
          {terrain && <section className="inspector-body" aria-label="Terrain surface">
            <div className="terrain-material-rows">
              <div><span>BSP</span><strong title={terrainPart?.name}>BSP {terrain.bspIndex + 1}{terrainPart?.name && ' · '+terrainPart.name}</strong></div>
              <div><span>Surface</span><strong>{surfacePicks.length > 1 ? surfacePicks.length+' selected' : 'Triangle '+(terrain.triangle + 1)}</strong></div>
            </div>
            {surfacePicks.length === 1
              ? <TerrainMaterialDetails project={project} inspection={inspection} shader={terrainShader}
                  onOpenShader={terrainShader && onOpenTag ? () => onOpenTag(terrainShader.id, project.id) : undefined}
                  onReplaceBitmap={library && immersiveWritable && project.source?.sha256 === terrain.sourceHash ? field => {
                    setTerrainBitmapField(field.key); revealPanel('asset-library');
                  } : undefined} />
              : <p className="subtle">Select one surface to inspect its material.</p>}
            {surfacePicks.length===1&&terrainShader&&inspection&&immersiveWritable&&<ViewportTags materialsOnly key={selectedDefinition?.key} project={project}
              inspection={inspection} requestedTagId={terrainShader.id} requestRevision={0} edit={edit} notify={notify}
              dirty={nativeSourceDirty} materialStatus={bitmapSwapStatus} localPreview={inspectorBitmapPreview} onBitmapChange={()=>setViewMode('render')}/>}
            <p className="subtle">Individual surface assignments are available on editable faces in BSP Workshop.</p>
          </section>}
          {selectedLevel === -1 && canStageWholeMap && <div className="inspector-body">
            <p>Drag in the viewport or set the offset from the original map. Use Build CE spatial copy to open the validated result.</p>
            <TranslationFields action="Set map offset" value={project.ceWorldTranslation ?? null} onApply={stageWholeMap} />
          </div>}
          {chosen && groupSelection.length > 1 && immersiveWritable && !nativeSourceScope && <div className="inspector-body">
            {startFields}
            {pickupGroup&&<SelectedPickupFields key={JSON.stringify(groupSelection)} group={pickupGroup} apply={changeSelectedPickups}/>}
            {cePoseLocked?<Notice>Select only placements with supported CE transforms to move them together.</Notice>
              :<TranslationFields action="Move selected objects" onApply={moveSelectedObjects} />}
          </div>}
          {selectedMarker && <div className="inspector-body">
            <p>{selectedMarker.position ? 'Position: '+selectedMarker.position.map(value => value.toFixed(3)).join(', ') : 'This compiled marker has no supported viewport geometry.'}</p>
            {selectedMarker.dimensions && <p>Size: {selectedMarker.dimensions.map(value => value.toFixed(3)).join(' × ')}</p>}
            {selectedMarker.category==='Trigger volumes' && onReviewTrigger && <button onClick={onReviewTrigger}>Review trigger source</button>}
            {selectedMarker.category==='AI spawns' && showAiPanel && <button onClick={() => revealPanel('ai-encounters')}>Review AI encounters</button>}
          </div>}
          {chosen && groupSelection.length<=1 && (
            <div className="inspector-body world-inspector-selection">
              {chosen.tagId!=null && !chosen.sourceModel && <button type="button" onClick={() => openObjectTag(chosen.tagId!)}>Edit object definition</button>}
              {chosen.sourceModel && (
                <>
                  <p className="subtle">
                    {hmvSelected
                      ? 'Forge placement from this base map. Export the HMV to use the placement in Forge.'
                      : 'Native import from a pinned source revision. Save a native copy of source tag edits, replace the affected placements, then build this map.'}
                  </p>
                  {modelIssues[forgeModelKey(sourcePlacement(chosen)!)] && (
                    <Notice>{modelIssues[forgeModelKey(sourcePlacement(chosen)!)]}</Notice>
                  )}
                  <button
                    onClick={() => openObjectTag(chosen.sourceModel!.tagId, chosen.sourceModel!.projectId)}
                  >
                    Edit object definition
                  </button>
                </>
              )}
              {chosen.tagId !== null &&
                !resolveObjectMesh(inspection, chosen.tagId, chosen.assetId, assetMeshes) && (
                  <Notice tone="warning">
                    This source model is unavailable in the current reader. Its item is not drawn. The
                    placement remains editable in the hierarchy.
                  </Notice>
                )}
              {selectedDefinition?.tagId!=null&&materialDocument?.inspection&&immersiveWritable&&<ViewportTags materialsOnly
                key={selectedDefinition.key} project={materialDocument.project} inspection={materialDocument.inspection}
                requestedTagId={selectedDefinition.tagId} requestRevision={0} edit={edit} notify={notify}
                dirty={materialDocument.project.id===project.id?nativeSourceDirty:library?.documents.find(document=>document.id===materialDocument.project.id)?.history.dirty}
                materialStatus={materialDocument.project.id===project.id?bitmapSwapStatus:undefined}
                localPreview={materialDocument.project.id===project.id?inspectorBitmapPreview:undefined}
                onBitmapChange={materialDocument.project.id===project.id?()=>setViewMode('render'):undefined}/>}
              <label className="field-label">
                Object name
                <input disabled={!!nativeSourceScope||!!ceOriginal} value={chosen.name} onChange={(e) => update({ ...chosen, name: e.target.value })} />
              </label>
              <div className="inspector-section">
                <div className="section-label">Transform</div>
                {(['position', 'rotation', 'scale'] as const).map((property) => (
                  <div className="transform-field" key={property}>
                    <label>
                      {property === 'rotation'
                        ? 'Yaw / pitch / roll'
                        : property[0].toUpperCase() + property.slice(1)}
                      {property === 'rotation' && <small>degrees</small>}
                    </label>
                    <div className="vector-inputs">
                      {chosen[property].map((value, i) => (
                        <div key={i}>
                          <span className={`axis-${i}`}>
                            {property === 'rotation' ? ['Y', 'P', 'R'][i] : ['X', 'Y', 'Z'][i]}
                          </span>
                          <NumberField
                            value={
                              property === 'rotation' ? Number(((value * 180) / Math.PI).toFixed(3)) : value
                            }
                            label={property === 'rotation' ? `Rotation ${['Yaw', 'Pitch', 'Roll'][i]}` : `${property === 'position' ? 'Position' : 'Scale'} ${['X', 'Y', 'Z'][i]}`}
                            disabled={
                              cePoseLocked || fixedScale && property === 'scale' || !!nativeSourceScope&&(property==='scale'||!!nativeDevice?.locked||!nativeDeviceReady) || property === 'rotation' &&
                              i > 0 &&
                              yawOnly
                            }
                            min={property === 'scale' ? 0.001 : (ceOriginal||sceneryAsset)&&property==='position'?-2048:-1e6}
                            max={(ceOriginal||sceneryAsset)&&property==='position'?2048:1e6}
                            step={property === 'rotation' ? 1 : property === 'scale' ? 0.01 : 0.1}
                            onCommit={(v) => {
                              try {
                                update({
                                  ...chosen,
                                  [property]: replaceVector(
                                    chosen[property],
                                    i,
                                    property === 'rotation' ? (v * Math.PI) / 180 : v,
                                  ),
                                },false,nativeSourceScope);
                              } catch (e) {
                                notify(String(e));
                              }
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              {ceImportSelected&&<>
                <p className="subtle">CE builds require visible placements at the original tag scale.
                  {cePickup?' Multiplayer pickups use position and yaw only.':' Position and rotation are saved in the scenario.'}</p>
                {(!chosen.visible||chosen.scale.some(axis=>axis!==1)||cePickup&&chosen.rotation.slice(1).some(axis=>axis!==0))&&
                  <button type="button" disabled={!immersiveWritable||!!nativeSourceScope}
                    onClick={()=>update({...chosen,visible:true,scale:[1,1,1],rotation:cePickup?[chosen.rotation[0],0,0]:chosen.rotation})}>
                    Restore CE visibility and scale{cePickup?' and clear tilt':''}
                  </button>}
              </>}
              {startFields}
              {pickupSettings&&<fieldset key={chosen.id} className="forge-pickup-modes" disabled={!immersiveWritable||!!nativeSourceScope||!!pickupRule&&cePoseLocked}
                style={{minWidth:0,display:'grid',gap:'var(--gs-ui-gap)'}}>
                <legend>{pickupRule?'Map pickup':'Imported pickup'}</legend>
                {pickupRule&&(pickupRule.respawnSeconds<0||pickupRule.respawnSeconds>3600)
                  ? <><span>Original respawn timing preserved.</span>
                    <button type="button" onClick={()=>editPickup({respawnSeconds:0})}>Use default timing</button></>
                  : <label>Respawn (seconds){pickupRule?' · 0 uses the default':''}
                  <NumberField label="Pickup respawn (seconds)" min={pickupRule?0:1} max={3600} step={1}
                    value={pickupSettings.respawnSeconds}
                    validate={value=>Number.isInteger(value)?'':'Enter whole seconds.'}
                    onCommit={respawnSeconds=>editPickup({respawnSeconds})}/>
                </label>}
                <label><input type="checkbox" checked={pickupSettings.levitate}
                  onChange={event=>editPickup({levitate:event.target.checked})}/> Float above ground</label>
                <span className="section-label">Pickup game modes</span>
                {pickupRule&&pickupRule.pickupModes===null
                  ? <><span>This map uses a custom mode filter. Keep it or replace it to choose modes.</span>
                    <button type="button" onClick={()=>editPickup({pickupModes:['allGames']})}>Replace filter with all games</button></>
                  : <PickupModeChoices gameModes={pickupSettings.pickupModes??['allGames']}
                    onChange={pickupModes=>editPickup({pickupModes})}/>}
                {pickupRule&&<button type="button" disabled={!pickupRule.changed}
                  onClick={()=>editPickup('reset')}>Reset pickup</button>}
              </fieldset>}
              {sceneryAsset&&!chosen.visible&&<button type="button" disabled={!immersiveWritable}
                onClick={()=>toggleOutlinerObject(chosen)}>Show scenery for CE build</button>}
              {sceneryAsset&&inspection&&previewTarget&&(project.bspAssembly?
                <Notice tone="warning">Use a single CE source map to build imported OBJ scenery.</Notice>:
                <CeSceneryMaterials key={chosen.id} asset={sceneryAsset} shaders={sceneryShaders}
                  lod={groupSelection.length<=1 ? {choices:nearChoices,
                    binding:project.ceSceneryLods?.[sceneryAsset.id],change:changeNearModel} : undefined}
                  placementIds={sceneryPlacementIds}
                  replaceTexture={library?.onReplaceTexture && groupSelection.length<=1 && !project.bspAssembly
                    ?(file,selected,ids)=>library.onReplaceTexture!(project.id,chosen.id,sceneryAsset.id,file,selected,ids):undefined}
                  onReduce={library?.onReduceModel && groupSelection.length<=1 ? (target,error,signal)=>
                    library.onReduceModel!(project.id,chosen.id,sceneryAsset.id,target,error,signal) : undefined}
                  textures={renderedShaderTextures} textured={viewMode==='render'} onOpenShader={onOpenTag}
                  localPreview={inspectorBitmapPreview}
                  artworkDigest={native ? assetMeshes[sceneryAsset.id]?.artworkSha256 ?? undefined : undefined}
                  readArtwork={native&&assetMeshes[sceneryAsset.id]?.artworkSha256
                    ?()=>call<import("../haloDds").SavedArtworkLayers>('asset_linked_artwork',{id:project.id,assetId:sceneryAsset.id,includeDetail:true,
                      assetSha256:sceneryAsset.sha256,sourceSha256:project.source?.sha256??null}):undefined}
                  nativeReview={native&&immersiveWritable&&inspection.header.version===609&&inspection.sha256===project.source?.sha256
                    ?{project,tags:inspection.tags,dirty:nativeSourceDirty,epoch:nativeSourceEpoch}:undefined}
                  restore={missingSlots.length?{count:missingSlots.length,apply:()=>{
                    if(!immersiveWritable||selectionChanged()||groupSelection.length>1)return;
                    const restored=missingSlots.reduce((next,[name,path])=>assignCeShader(next,sceneryAsset,name,path),project);
                    edit(restored,'Restore saved scenery materials');
                  }}:undefined}
                  paths={project.ceSceneryMaterials?.[sceneryAsset.id]} assign={changeSceneryShader}
                  disabled={!immersiveWritable} setupRequired={previewTarget.hekFlavor!=='h1aEk'||!previewTarget.hekDirectory||
                    !previewTarget.invaderDirectory||!previewTarget.tagsDirectory}/>)}
              {vehicleRule&&<fieldset className="vehicle-placement-rules" disabled={!immersiveWritable||cePoseLocked}>
                <legend>Vehicle game modes</legend>
                <VehicleModeTable value={fieldValue(project,vehicleRule.tag,vehicleRule.field)} change={changeVehicleModes}/>
                <p className="subtle">Default includes this vehicle in standard matches. Allowed lets custom match rules select it.</p>
                <button type="button" disabled={fieldValue(project,vehicleRule.tag,vehicleRule.field)===vehicleRule.field.value}
                  onClick={()=>changeVehicleModes(vehicleRule.field.value)}>Reset game modes</button>
              </fieldset>}
              {ceOriginal?<div>
                <p className="subtle">{cePoseLocked?'This original placement has no verified CE transform.':
                  'CE builds include saved changes to position and '+(yawOnly?'yaw only.':'rotation.')} Original models, names, scale and visibility stay fixed.</p>
                {ceMetadataChanged&&<Notice tone="warning">Earlier edits block this build. Restoring the placement also resets its name, scale and visibility.</Notice>}
                <button type="button" disabled={!(cePoseChanged||ceMetadataChanged)||!immersiveWritable} onClick={restorePlacement}>Restore placement</button>
              </div>
                :chosen.sourceOffset !== null && (
                <Notice>
                  {vehicleRule && inspection?.header.version===609
                    ? 'Save a map copy to apply vehicle game modes. Moving this vehicle requires a scenario rebuild.'
                    : vehicleRule ? 'Save a map copy to apply vehicle game modes, position and rotation. Scale and new instances are editor-only.'
                    : ceCopyPlay && bspCount===1 && (chosen.kind==='Player spawn'||chosen.kind==='Netgame item')
                    ? 'Move or turn this marker, then choose Play to check a private copy. New markers and size changes need a rebuild.'
                    : 'Native rebuild: position and rotation. Scale and new instances are editor-only.'}
                </Notice>
              )}
              <div className="inspector-actions">
                {canSnapSelected && <button type="button" title="Place this object on supporting collision (End)"
                  disabled={!floorSnapAction} onClick={floorSnapAction ?? undefined}>Snap to floor</button>}
                <button disabled={!!nativeSourceScope||!!ceOriginal} onClick={duplicate}>
                  <Copy size={14} />
                  Duplicate
                </button>
                <button
                  disabled={!!ceOriginal} onClick={removeSelected}
                >
                  <Trash2 size={14} />
                  Remove
                </button>
              </div>
              <div className="subtle">
                Source object ID <code>{chosen.id}</code>
              </div>
            </div>
          )}
        </aside>
      </LevelInspector>
    </div>
  );
}

export { default as Mesh } from './HaloMesh';
