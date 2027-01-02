import PowerupStudio, { PickupModeChoices } from './PowerupStudio';
import { isModelDrop } from '../modelImport';
import HaloTransformControls from './HaloTransformControls';
import {placePowerup,POWERUP_EFFECTS,duplicatePowerup,validatePowerups,type CustomPowerup} from '../powerups';
import { VehicleModeTable } from './TagFields';
import {useOutlinerFocus} from './OutlinerGroup';
import OutlinerGroup, { matchesOutlinerSearch, modelLabels, outlinerFilter, outlinerRange } from './OutlinerGroup';
import NativeTriggerVolumeOverlay from './NativeTriggerVolumeOverlay';
import {NATIVE_VOLUME_VIEW} from '../nativeTriggerVolume';
import type {NativeVolumeView} from '../nativeTriggerVolume';
import NativeAiStartOverlay from './NativeAiStartOverlay';
import {NATIVE_AI_START_VIEW} from '../nativeAiStart';
import type {NativeAiStartView} from '../nativeAiStart';
import {missionEnding} from '../creatorStudio';
import {updatePreparedSurvival,addCampaignArrival,moveCampaignArrival,attachedMissionSettings,attachNativeCampaignMission,nativeMissionBinding,reorderCampaignMission} from '../haloScript';
import {beginProjectMutation} from '../projectMutation';
import {PREFERRED_RUNTIME, runtimeNames, type OpenCeFlavor} from '../runtimeWorkbench';
import HeaderRuntime from './HeaderRuntime';
import { isHmvPlacementGroup, type HmvPlacementProperties } from '../forgeHmv';
import { loadAssetSource } from '../assetSources';
import { buildTagFolder, readKits } from '../kitAssets';
import { matchingAssetSource, kitActorKey, kitActorPath, resolveIndexedAsset, type IndexedAsset } from '../viewportAssets';
import { useAssetLibrarySources } from '../useAssetLibrarySources';
import {openMapPreviewSource} from '../mapPreviewSource';
import { publishTextureResources, useTextureResourceScope } from '../textureResourceScope';
import { prepareCampaignActor, prepareAssetImport, attachAssetImport, prepareSoundImport, useAssetImportGuard, useAssetPlacementFailures } from '../nativeAssetImport';
import { draggedAsset } from '../assetDragRegistry';
import {PlacementImportError,missingVolumeMaterials,type ForgeClipboard,pastePlacementOptions,pasteMaterialOptions,copyForgeSelection,readForgeSelection,saveVolumeItems,saveVolumeZones,validateVolumeZones,zoneGroupKey,type ZoneDrop,validateVolumeItems,prepareSavedVolume,prepareForgePaste,applyForgePaste} from '../forgeClipboard';
import MapExport from './MapExport';
import BuildTargets from './BuildTargets';
import {CampaignLoadout} from './NativePlayerProfileEditor';
import { defaultNativePlayerProfile, isSoloSurvivalMode, transformWorkshopZones, type FirefightConfig } from '../firefight';
import TerrainMaterialDetails from './TerrainMaterialDetails';
import { resolveWorkshopShader } from '../useWorkshopTextures';
import { defaultAssetShelfHeight, LevelPanelShortcuts, LevelToolbarSlot, WorkspacePanel, WorkspacePanelAddon, useWorkspaceFileActions, useRevealWorkspacePanel, useMapFirst, useWorkspacePanelOpen } from './WorkspacePanels';
import LevelInspector, { useFollowInspectedSelection, useLevelInspector } from './LevelInspector';
import { useWorkspaceActivity } from './WorkspaceActivity';
import SmartEditPanel from './SmartEditPanel';
import { workshopTextureSource, defaultPreviewMaterials, usesRuntimeDefaultPreview } from '../runtimeTexturePreview';
import { blocksWorkshopEdit } from '../forge';
import type { ForgeMaterial } from '../forge';
import { retainAssetSource } from '../assetSources';
import RenderFeatures from './RenderFeatures';
import LiveForge from './LiveForge';
import MapSounds from './MapSounds';
import type { ViewportLibraryControls } from './ViewportAssetLibrary';
import ViewportAssetLibrary from './ViewportAssetLibrary';
import type {LibraryModelDrop} from '../useOwnedForgeModels';
import ViewportTags from './ViewportTags';
import WorkshopScene, { WorkshopObjectFields } from './WorkshopScene';
import { createViewportCatalog, immersiveLibrary, sameKitFolder, placeKitObject, checkModelReplacement, matchingForgeModels, replaceForgeModels, placeLibraryModel, libraryModelDropPoint, librarySoundEmitters } from '../viewportAssets';
import { useViewportAssetDrop } from '../useViewportAssetDrop';
import { emptySoundScene } from '../spatialAudio';
import SoundMixer from './SoundMixer';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHostingRuntime,useMapState, writeMapSession, readMapSession } from '../mapSession';
import {
  Box,
  Cuboid, Mountain, Square, Triangle, BrickWall, DoorOpen, Circle, CircleDashed, SquareDashed, ChartNoAxesColumnIncreasing,
  Copy,
  Download,
  Eye,
  EyeOff,
  Flag,
  Focus,
  Grid2X2,
  Hammer,
  Layers3,
  Lock,
  Move3D,
  Plus,
  Rotate3D,
  Scaling,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import type { Bootstrap, JobEvent, OpenProject, Project, RuntimeId, Vec3 } from '../types';
import { call, native } from '../api';
import RuntimeLiveRebuild from './RuntimeLiveRebuild';
import { sourceSpartan } from '../sourceSpartan';
import {
  brushNames,
  catalogAssets,
  createBrush,
  duplicateForgeNodes,planTeamCopy,objectiveGroup,floorMarkerRepair,hillCopyOffset,objectiveFloor,raisedMarker,copiedCtfAnchor,positionCtfCopy,type TeamCopy,
  appendForgeNodes,
  forgeModes,
  forgeGeometryKey,
  forgeNodes,
  forgeTargets,
  mapForgeNodes, applyWorkshopSet, copyWorkshopSet,
  nodeCategory,
  nodeRotation,
  forgePlayerStart,
  placeAsset,
  pointInsideForgeRoom, workshopArrivalArea, forgeAreaFits, placeRaceLoop, editRaceCourse, teleportPlacement, placeCtfBase,
  patchForgeNode,
  removeForgeNodes,
  snapPoint,
  transformForgeNode,
} from '../forge';
import type {
  BrushKind,
  ForgeAsset,
  ForgeMesh,
  ForgeMode,
  ForgeNode,
  ForgeObjective,
  GeometryReport,
  QuickForgeBuildReceipt,
  QuickForgeDocument,
} from '../forge';
import { HelpTip, IconButton, Notice, NumberField, PageTitle, Pill } from './ui';
import {WorkshopLighting} from './GpuLightmapDraft';
import ForgeViewport from './ForgeViewport';
import ImmersiveMapEditor,{VrPlaytestOptions} from './ImmersiveMapEditor';
import type {ImmersiveControl,ImmersivePlaytest} from './ImmersiveMapEditor';
import CampaignEncounters, {addEncounterStart,checkedEncounters,newEncounter,stockEnemies} from './CampaignEncounters';
import {campaignStartId} from '../nativeOperations';
import BspWorkshop, {PassageFinishes,WORKSHOP_SHAPES} from './BspWorkshop';
import VolumeSetPicker,{CopyTeams} from './VolumeSetPicker';

import LogicEvents from './LogicEvents';
import { copiedWaveSlots,retargetWaves,type WaveTargets,pasteWiringIssue, addLogicTrigger, type NativeLogicSource } from '../nativeLogic';
import {workshopSurfaceSelection, worldVertex, workshopPivot, moveWorkshopVertices, workshopPartFace,
  finishWorkshopSpaces, type PassageMaterials, addWorkshopPortal, updateWorkshopVolume, workshopPortalSection, extrudeFace, placeWorkshopPrimitive, placeLibrarySection, nextWorkshopName, saveVolumePrefab, sectionNames, tunnelDefaults, tunnelRings, SavedSurfaceError, type VolumePrefab} from '../bspWorkshop';
import type {BspBrush,WorkshopPrimitive,WorkshopSelection,WorkshopSetSelection} from '../bspWorkshop';
import {nearestWorkshopPart} from '../bspPicking';
import type {BspTool} from '../bspWorkshop';
import EnvironmentControls from './EnvironmentControls';
import { assignForgeSky, setForgeQuality } from '../forge';
import { environmentValue, validateEnvironment } from '../environment';
import { inspectScenarioRisks } from '../scenarioSafety';
import {
  CLASSIC_GAME_MODES, validSpawnForMode, spawnModeFilters, pickupModeFilter,
  auditClassicNetgame,
  classicModeChecklist,
  hillAreas,
  makeFourPointHill,
  linkedMarkers,orderGameMarkers,
  makeTeleporterPair,
  netgameUsageId,
  nextFreeUsageId,
  nextFreeTeleportChannel,
  nextFreeRaceCheckpointId,
} from '../haloGametypeScenario';
import { makeFiveModeTestPlan } from '../haloModeTestPlan';
import { auditMultiplayerSpawns } from '../multiplayerSpawnAudit';
import type { ForgeCamera, ForgeSnapshot } from './ForgeViewport';
import Firefight from './Firefight';
import { sculptJoinedTerrain, terrainGridAt, terrainRefinementPlan, refineTerrain, terrainSideName, paintTerrain, terrainCellAt } from '../terrain';
import { analyzeCaveJoins } from '../caveJoinAnalysis';
import { addCaveEntranceSteps, auditCaveExtensions, applyCaveSeamSnap, type CaveSeamSnap } from '../caveSeamRepair';
import { exactTerrainJoins, describeTerrainJoins, terrainBlendTargets, blendTerrainBorder, stitchTerrain, extendTerrain, type TerrainSide } from '../terrainJoinAnalysis';
import { preflightSourceExport, roomPlacementProblem } from '../sourcePreflight';
import { makeHaloBspSourceReport } from '../haloBspSourceReport';
import { parseHaloWrl } from '../haloWrl';
import { matchWrlToSourceBrushes } from '../haloWrlSourceMatch';
import type { WrlDiagnostics } from '../haloWrl';
import { analyzeHaloToolLog } from '../haloToolDiagnostics';
import { makeCompilerTriageReport } from '../haloCompilerTriage';
import type { ToolLogReview } from '../haloToolDiagnostics';
import { snapBrushToAuthoredMesh } from '../snapGeometry';
import { createTagExchangeBundle, parseTagExchangeBundle, resolveTagExchangeBundle } from '../haloExchange';
import { downloadLocalText } from '../exportHelpers';
import type { TerrainTool } from '../terrain';
import '../forge.css';

function TunnelPlan({options}:{options:typeof tunnelDefaults}){
  try{
    const rings=tunnelRings(options,true);
    const side=(d:number)=>rings.map(({x,y,yaw})=>[x+d*Math.cos(yaw),-y-d*Math.sin(yaw)]);
    const edge=[...side(options.width/2),...side(-options.width/2).reverse()];
    const extent=Math.max(...edge.flat().map(Math.abs))*1.2;
    return <svg width={78} height={54} viewBox={[-extent,-extent,extent*2,extent*2].join(' ')} role="img" aria-label="Curved tunnel plan, dot marks entrance">
      <title>Curved tunnel from above · dot marks entrance · straight ignores bend</title>
      <polygon points={edge.join(' ')} fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke"/>
      <circle cx={rings[0].x} cy={-rings[0].y} r={extent*.105} fill="var(--accent)"/>
    </svg>;
  }catch(error){return <span role="alert">{(error as Error).message}</span>;}
}

const prefabStorage='spark.workshop.volumes.v1';
function readVolumePrefabs():VolumePrefab[]{
  try{
    const saved=JSON.parse(localStorage.getItem(prefabStorage)??'[]');
    return Array.isArray(saved)?saved.filter(p=>typeof p?.id==='string'&&typeof p.brush?.name==='string'&&Array.isArray(p.materials)):[];
  }catch{return [];}
}
const shapeIcons = {ceiling:Layers3,bridge:Layers3,cliff:Mountain,corridor:Cuboid,doorway:DoorOpen,gallery:DoorOpen,bend:DoorOpen,floor:Square,room:Cuboid,box:Cuboid,wall:BrickWall,stairs:ChartNoAxesColumnIncreasing,ramp:Triangle,
  archedTunnel:DoorOpen,cavern:Mountain,sphere:Circle,sphereCut:CircleDashed,boxCut:SquareDashed,
  caveTunnel:DoorOpen,terrain:Mountain,platform:Layers3};

const templates = [
  {
    id:'vrCampaign',
    name:'Solo campaign · desktop or VR',
    detail:'Start with a pistol, metal floor and outdoor sky. Connect Forerunner and set up CE build tools once, then press Play. No headset required.',
    glyph:'VR',
  },
  {
    id: 'smallIndoorArena',
    name: 'Small Indoor Arena',
    detail: 'An original sealed room, a ramp, four cover pieces and four player starts.',
    glyph: '01',
  },
  {
    id: 'emptyArena',
    name: 'Empty Arena',
    detail: 'A sealed shell and four starts, ready for your own layout.',
    glyph: '02',
  },
  {
    id: 'symmetricalCtfArena',
    name: 'Symmetrical CTF Arena',
    detail: 'Original arena geometry with team starts and two flag positions.',
    glyph: '03',
  },
  {
    id: 'vehicleCombatArena',
    name: 'Vehicle Combat Arena',
    detail: 'A larger 40 × 48 shell. Add real vehicle tags and validate clearances.',
    glyph: '04',
  },
  {
    id: 'guiltySparkTestArena',
    name: 'Guilty Spark · Five-mode Test Arena',
    detail:
      'Original arena with 32 all-mode starts (16/team), both CTF flags, two four-corner hills, Oddball, Race checkpoints and vehicle markers, paired teleporters. Source only.',
    glyph: 'QA',
  },
  {
    id: 'customBlank',
    name: 'Custom Blank Project',
    detail: 'Start from nothing. Add a sealed room and starts before building.',
    glyph: '05',
  },
];
const objectiveItems = [
  ['ctfFlag','CTF flag'], ['hill','Hill'], ['oddball','Oddball'], ['raceCheckpoint','Race checkpoint'],
  ['raceVehicle','Race vehicle start'], ['teleportFrom','Teleporter entrance'], ['teleportTo','Teleporter exit'],
] as const;
type PaletteItem =
  | { type: 'brush'; kind: BrushKind }
  | { type: 'spawn' }
  | { type: 'trigger' }
  | { type: 'spawner' }
  | { type:'powerup'; choice:string }
  | { type: 'raceLoop' }
  | { type: 'hillPolygon' }
  | { type: 'ctfBase'; team: number }
  | { type: 'teleportPair' }
  | { type: 'objective'; kind: ForgeObjective['kind'] }
  | { type: 'asset'; key: string }
  | { type: 'zone' };
const dragType = 'application/x-guiltyspark-forge';
interface Props {
  library?: ViewportLibraryControls;
  shareBuild?: boolean;
  buildWorkspace?: boolean;
  project: Project | null;
  data: Bootstrap;
  edit: (project: Project, description: string) => boolean | void;
  onDefaultMaterials: (materials: ForgeMaterial[]) => void;
  onSharedDocument: (document: QuickForgeDocument) => void;
  onCreate: (title: string, template: string, target: RuntimeId) => Promise<void>;
  onSave: (persist?:boolean) => Promise<void>;
  onBuild: (immersiveProjectId?:string) => Promise<void>;
  onConnectBuild?: (projectId:string,buildId:string) => unknown;
  onBakeLighting: (projectId: string, lighting: import('../environment').NativeLighting) => Promise<void>;
  onImmersivePlaytest?:ImmersivePlaytest;
  onImmersiveHistory?:(kind:'undo'|'redo')=>void;
  onImmersiveWorkspace?:(workspace:import('../types').Workspace)=>void;
  immersiveWritable?:boolean;
  onRuntimes: () => void;
  onSettings: () => void;
  onSetupFlavor: (flavor: OpenCeFlavor) => void;
  onLive?: () => void;
  onReviewAiStart?:()=>void;
  onReviewTrigger?:()=>void;
  notify: (message: string, tone?: string) => void;
  logs: JobEvent[];
  activeJob: string | null;
  epoch: number;
  dirty: boolean;
}
function PickupMarker({item,active,mode,snap,choose,change,start,end}:{
  item:CustomPowerup;active:boolean;mode:'translate'|'rotate'|'scale';snap:number;
  choose:()=>void;change:(next:CustomPowerup)=>boolean;start:()=>void;end:()=>void;
}){
  const ref=useRef<import('three').Group>(null);
  const drag=useRef<CustomPowerup|null>(null);
  useEffect(()=>()=>{if(drag.current)end()},[]);
  const yaw=item.facingDegrees*Math.PI/180;
  const color=active?'#fcdb75':item.effect==='health'?'#ffa098':'#60e7da';
  return <>
    <group ref={ref} position={item.position} rotation={[0,0,yaw]} name={'powerup:'+item.id}
      onClick={e=>{e.stopPropagation();choose()}}>
      <mesh position={[0,0,.12]}><octahedronGeometry args={[.12]}/><meshBasicMaterial color={color}/></mesh>
      <mesh position={[.16,0,.12]} rotation={[0,0,-Math.PI/2]}><coneGeometry args={[.04,.12,6]}/><meshBasicMaterial color={color}/></mesh>
    </group>
    {active&&<HaloTransformControls object={ref as React.MutableRefObject<import('three').Group>}
      mode={mode==='rotate'?'rotate':'translate'} space="world" size={.8}
      showX={mode!=='rotate'} showY={mode!=='rotate'} showZ translationSnap={snap||null} rotationSnap={snap?Math.PI/12:null}
      onMouseDown={()=>{drag.current=item;start()}}
      onMouseUp={()=>{
        const group=ref.current,original=drag.current;
        drag.current=null;end();
        if(!group||!original)return;
        const next=mode==='rotate'?{...item,facingDegrees:group.rotation.z*180/Math.PI}:{...item,position:group.position.toArray() as Vec3};
        if(original!==item||!change(next)){
          group.position.set(...item.position);group.rotation.set(0,0,yaw);
        }
      }}/>}
  </>;
}

export default function QuickForge(props: Props) {
  const [wizard, setWizard] = useState(false);
  if (!props.project?.quickForge || wizard)
    return (
      <NewMapWizard
        preferredHalo={props.data.settings.preferredHalo}
        onCreate={async (...args) => {
          await props.onCreate(...args);
          setWizard(false);
        }}
        onCancel={props.project?.quickForge ? () => setWizard(false) : undefined}
      />
    );
  return (
    <ForgeEditor
      key={props.project.id}
      {...props}
      project={props.project}
      document={props.project.quickForge}
      onNew={() => setWizard(true)}
    />
  );
}
export function NewMapWizard({
  onCreate,
  onCancel,
  preferredHalo,
  compact = false,
  initialTemplate = 'guiltySparkTestArena',
  initialTitle = 'Guilty Spark Test Arena',
  workshop = false,
}: {
  onCreate: Props['onCreate'];
  onCancel?: () => void;
  preferredHalo?: RuntimeId | null;
  compact?: boolean;
  initialTemplate?: string;
  initialTitle?: string;
  workshop?: boolean;
}) {
  const [title, setTitle] = useState(initialTitle),
    [template, setTemplate] = useState(initialTemplate),
    [target, setTarget] = useState<RuntimeId>(
      preferredHalo && forgeTargets[preferredHalo] ? preferredHalo : PREFERRED_RUNTIME,
    );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <div className={`analysis-page forge-wizard ${compact ? 'forge-wizard-compact' : ''}`}>
      <PageTitle
        eyebrow="QUICKFORGE / NEW MAP"
        title={workshop ? "Create a BSP Workshop level" : "Make a place to play."}
        description={workshop ? "Choose a layout for a separate editable level. The Workshop opens when you create it." : "Start with original editable geometry. Your map, asset references and game rules live in one Guilty Spark project."}
      />
      <div className="forge-wizard-fields">
        <label>
          Map name
          <input
            aria-label="New map name"
            disabled={busy}
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          First runtime target
          <select
            aria-label="New map runtime"
            disabled={busy||template==='vrCampaign'}
            value={template==='vrCampaign'?'haloCustomEdition':target}
            onChange={(e) => setTarget(e.target.value as RuntimeId)}
          >
            {Object.entries(forgeTargets).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {compact ? <label>Starting geometry<select aria-label="New map template" value={template} disabled={busy} onChange={event=>setTemplate(event.target.value)}>{templates.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select><small>{templates.find(item=>item.id===template)?.detail}</small></label> : <div className="forge-template-grid">
        {templates.map((item) => (
          <button
            className={`forge-template ${template === item.id ? 'selected' : ''}`}
            aria-pressed={template === item.id}
            key={item.id}
            onClick={() => setTemplate(item.id)}
          >
            <span className="forge-template-art">
              <Box size={38} />
              <small>{item.glyph}</small>
            </span>
            <strong>{item.name}</strong>
            <span>{item.detail}</span>
            {template === item.id && <Pill tone="green">Selected</Pill>}
          </button>
        ))}
      </div>}
      <Notice tone="info">
        Templates contain original geometry, not redistributed Halo levels. Place tags from your imported
        maps, assign compatible shaders and configure Halo Tool before compiling. An editor preview is not a
        playable cache.
      </Notice>
      {error && <Notice>{error}</Notice>}
      <div className="analysis-actions">
        {onCancel && <button disabled={busy} onClick={onCancel}>Back to current map</button>}
        <button
          className="primary"
          disabled={busy || !native || !title.trim()}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              await onCreate(title.trim(), template, template==='vrCampaign'?'haloCustomEdition':target);
            } catch (e) {
              setError(String(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Plus size={16} />
          {busy ? 'Creating map…' : 'Create editable map'}
        </button>
      </div>
      {!native && (
        <p className="subtle">
          Creating persistent projects and generating geometry require the desktop application.
        </p>
      )}
    </div>
  );
}
type SavedItems={zones?:ZoneDrop;assets:Map<string,string>;wire:boolean;teams?:TeamCopy;waves?:WaveTargets};
type SurfaceRetry={
  source:VolumePrefab;message:string;ids:string[];canRetry:boolean;destination:QuickForgeDocument;
  choices:Map<string,string>;retry:(choices:Map<string,string>)=>void;
};

function SavedSurfaceFields({source,choices,change,doc,only}:{
  source:VolumePrefab;choices:Map<string,string>;change:(value:Map<string,string>)=>void;
  doc:QuickForgeDocument;only?:string[];
}){
  const missing=new Set(missingVolumeMaterials(source).map(m=>m.id));
  const available=doc.materials.filter(d=>!d.name.startsWith('+'));
  return <>{source.materials.filter(m=>(!only||only.includes(m.id))&&!m.name.startsWith('+')&&
    !source.portals?.some(p=>p.materialId===m.id)).map(m=>{
    const target=choices.get(m.id);
    return <label key={m.id}><span title={m.shaderPath??m.name}>{m.name}</span>
      <select value={target??''} onChange={event=>{
        const materials=new Map(choices);
        if(event.target.value)materials.set(m.id,event.target.value);else materials.delete(m.id);
        change(materials);
      }}>
        <option value="">{missing.has(m.id)||only?'Choose a replacement':'Keep saved material'}</option>
        {target&&!available.some(d=>d.id===target)&&<option disabled value={target}>Choose again</option>}
        {available.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
    </label>;
  })}</>;
}

function RecoverSavedSurfaces({request,cancel}:{request:SurfaceRetry;cancel:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element=dialog.current!;
    element.showModal();
    return ()=>element.close();
  },[]);
  const [choices,change]=useState(request.choices);
  const {destination,ids,source}=request;
  const available=destination.materials.filter(m=>!m.name.startsWith('+'));
  const ready=ids.every(id=>available.some(m=>m.id===choices.get(id)));
  return <dialog className="forge-paste-materials" ref={dialog} aria-label="Replace missing materials"
    onCancel={cancel} onKeyDown={e=>e.stopPropagation()}>
    <h3>Replace missing materials</h3>
    <p role="alert">{request.message}</p>
    <p>{available.length?'Choose surfaces from this map. Your drop position, rotation and item choices are held for this placement.':'Add a surface material to this map before placing the set.'}</p>
    <div className="volume-materials">
      <SavedSurfaceFields source={source} doc={destination} only={ids} choices={choices} change={change}/>
    </div>
    <div className="button-row">
      <button type="button" className="primary" disabled={!ready} onClick={()=>request.retry(choices)}>Place with replacements</button>
      {request.canRetry&&<button type="button" onClick={()=>request.retry(request.choices)}>Retry original</button>}
      <button type="button" onClick={cancel}>Cancel</button>
    </div>
  </dialog>;
}

type PasteRecovery=SavedItems & {error:PlacementImportError;choices?:Map<string,string>};
function PasteMaterials({project,clip,onPaste,onCancel,shapesOnly,recovery,zones}:{
  zones?:VolumePrefab['zones'];
  recovery?:PasteRecovery;
  shapesOnly?:()=>void;
  project:Project;clip:ForgeClipboard;onPaste:(choices:Map<string,string>,assets:Map<string,string>,wire:boolean,teams:TeamCopy,waves:WaveTargets,zones?:ZoneDrop)=>void;onCancel:()=>void;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [choices,setChoices]=useState(()=>recovery?.choices??new Map<string,string>());
  useEffect(()=>{
    const element=dialog.current!;
    element.showModal();
    return ()=>element.close();
  },[]);
  const available=project.quickForge!.materials.filter(m=>!m.name.startsWith('+'));
  const rows=pasteMaterialOptions(project,clip);
  const assets=useMemo(()=>pastePlacementOptions(project,clip),[project,clip]);
  const [replacements,setReplacements]=useState(()=>recovery?.assets??new Map<string,string>());
  const [focusKey,setFocusKey]=useState(recovery?.error.key??'');
  const unresolved=assets.filter(row=>row.issue&&!replacements.has(row.key));
  const active=assets.find(row=>row.key===focusKey)??unresolved[0]??assets[0];
  const repeatedPaths=useMemo(()=>{
    const seen=new Set<string>(),duplicates=new Set<string>();
    for(const [,p] of active?.alternatives??[]){
      if(seen.has(p.tagPath))duplicates.add(p.tagPath);
      seen.add(p.tagPath);
    }
    return duplicates;
  },[active]);
  const [wire,setWire]=useState(recovery?.wire??true);
  const [teams,setTeams]=useState<TeamCopy>(recovery?.teams??{});
  const teamPlan=useMemo(()=>planTeamCopy(project.quickForge!.objectives,clip.nodes,teams),[project,clip,teams]);
  const links=clip.wiring;
  const [waves,setWaves]=useState<WaveTargets>(()=>recovery?.waves??new Map());
  const slots=copiedWaveSlots(links),plan=project.firefight;
  const canPlaceZones=!!zones?.length&&!!plan&&isSoloSurvivalMode(project.quickForge?.gameMode)&&plan.spawnZones.length+zones.length<=64;
  const [keepZones,setKeepZones]=useState(!recovery||!!recovery.zones);
  const [routes,setRoutes]=useState<Map<string,string>>(()=>recovery?.zones?.routes??new Map());
  const [initialPlan]=useState(()=>recovery?.zones?.plan??plan);
  const changedPlan=!!zones?.length&&initialPlan!==plan;
  const zoneDrop=canPlaceZones&&keepZones&&plan&&!changedPlan?{plan,routes}:undefined;
  const wiringIssue=wire&&links?pasteWiringIssue(project.quickForge!,retargetWaves(links,waves),project):'';
  const title=shapesOnly?'Place saved set':teamPlan.flags.length?'Paste team base':links?'Paste objects and connections':assets.length?rows.length?'Paste assets and materials':'Paste assets':'Paste with materials';
  const needs=rows.filter(({material,required})=>required&&!choices.has(material.id));
  const total=project.quickForge!.materials.length+rows.filter(({material,same})=>!same&&!choices.has(material.id)).length;
  return <dialog ref={dialog} role="dialog" aria-label={title} className="forge-paste-materials"
    onCancel={onCancel} onKeyDown={event=>event.stopPropagation()}>
    <h3>{title}</h3>
    {recovery&&<p role="alert">{recovery.error.message} Choose another asset below or restore its source and retry.</p>}
    <CopyTeams options={teams} plan={teamPlan} change={setTeams}/>
    {!!zones?.length&&<fieldset className="studio-fields">
      <legend>Enemy zones · {zones.length}</legend>
      {changedPlan?<small role="alert">The wave plan changed. Cancel and drop the room again to assign enemy groups.</small>:canPlaceZones&&plan?<><label><input type="checkbox" checked={keepZones} onChange={e=>setKeepZones(e.target.checked)}/> Include enemy zones</label>
        {keepZones&&<>
          <small>Choose which groups spawn here. Unused new zones stay disabled. Unchanged prepared round scripts update automatically.</small>
          {plan.waves.map((wave,w)=><details key={wave.id}>
            <summary>Wave {w+1} · {wave.name}</summary>
            {wave.groups.map((group,g)=>{
              const key=zoneGroupKey(wave.id,g);
              return <label key={key}>Group {g+1} · {group.count} × {plan.enemies.find(enemy=>enemy.id===group.enemyId)?.name??group.enemyId}
                <select value={routes.get(key)??''} onChange={e=>{
                  const next=new Map(routes);
                  if(e.target.value)next.set(key,e.target.value);else next.delete(key);
                  setRoutes(next);
                }}>
                  <option value="">Keep current zone</option>
                  {zones.map((z,i)=><option key={z.id} value={z.id}>Room zone {i+1} · {z.position.map(n=>+n.toFixed(1)).join(', ')}</option>)}
                </select>
              </label>;
            })}
          </details>)}
        </>}
      </>:<small>{plan&&isSoloSurvivalMode(project.quickForge?.gameMode)?'This room would exceed 64 zones.':'Choose Firefight or Zombie Survival and set up waves first.'} You can place the room without enemy zones.</small>}
    </fieldset>}
    {shapesOnly&&teamPlan.nodes.length>0&&<small>{teamPlan.nodes.length} gameplay item{teamPlan.nodes.length===1?'':'s'} will move and rotate with the set.</small>}
    {links&&<>
      {!!(links.devices.length||links.rules.length)&&<label><input type="checkbox" checked={wire} onChange={e=>setWire(e.target.checked)}/>
        Keep connections and independent counters ({links.devices.length} devices · {links.rules.length} sequences)
      </label>}
      {wire&&plan&&!!slots.size&&['firefight','zombie'].includes(project.quickForge!.gameMode)&&
        Array.from(slots,([key,source])=>{
          const slot=waves.get(key)??source;
          const change=(patch:Partial<typeof source>)=>setWaves(new Map(waves).set(key,{...slot,...patch}));
          return <fieldset key={key} className="studio-fields">
            <legend>After round {source.round}, wave {source.wave} in the original</legend>
            <label>New round<select value={slot.round} onChange={e=>change({round:Number(e.target.value)})}>
              {slot.round>plan.rounds&&<option disabled value={slot.round}>Choose a round</option>}
              {Array.from({length:Math.min(plan.rounds,32)},(_,i)=><option key={i} value={i+1}>Round {i+1}</option>)}
            </select></label>
            <label>New wave<select value={slot.wave} onChange={e=>change({wave:Number(e.target.value)})}>
              {slot.wave>plan.waves.length&&<option disabled value={slot.wave}>Choose a wave</option>}
              {plan.waves.slice(0,32).map((wave,i)=><option key={wave.id} value={i+1}>{i+1} · {wave.name}</option>)}
            </select></label>
          </fieldset>;
        })}
      {!!links.omitted&&<p role="status">{links.omitted} links or settings left out. Include every device, vehicle, pickup and area used by the same sequence. Custom scripts and campaign fights stay in the source map.</p>}
      {wiringIssue&&<p role="alert">{wiringIssue}</p>}
    </>}
    {active&&<p>Choose a placed or imported asset of the same type. Copies keep their layout and settings.</p>}
    {active&&<div className="volume-materials">
      <label>Copied asset
        <select value={active.key} onChange={event=>setFocusKey(event.target.value)}>
          {assets.map(row=><option key={row.key} value={row.key}>
            {replacements.has(row.key)?'Replaced · ':row.issue?'Needs choice · ':''}{row.placement.name} × {row.count} · {row.placement.tagPath}
          </option>)}
        </select>
      </label>
      <label>Use for {active.count===1?'this object':active.count+' objects'}
        <select value={replacements.get(active.key)??''} onChange={event=>{
          const next=new Map(replacements);
          if(event.target.value)next.set(active.key,event.target.value);else next.delete(active.key);
          setFocusKey(active.key);setReplacements(next);
        }}>
          <option value="">{active.issue||'Keep original asset'}</option>
          {active.alternatives.map(([id,p])=><option key={id} value={id}>{id===active.key?'This map · ':''}{p.name} · {p.tagPath}{repeatedPaths.has(p.tagPath)&&p.sourceSha256?' · '+p.sourceSha256.slice(0,8):''}</option>)}
        </select>
      </label>
      {!active.alternatives.length&&<small>Import or place another asset of this type in the destination map to use it here.</small>}
      {unresolved.length>0&&unresolved[0]!==active&&<button type="button" onClick={()=>setFocusKey(unresolved[0].key)}>Next unresolved asset</button>}
    </div>}
    {!!rows.length&&<p>Choose a surface for each material. Painted terrain keeps its pattern. Only the new objects change.</p>}
    <div className="volume-materials">
      {rows.map(({material,required,same})=><label key={material.id}>
        <span title={material.shaderPath??material.name}>{material.name}</span>
        <select value={choices.get(material.id)??''} onChange={event=>{
          const next=new Map(choices);
          if(event.target.value)next.set(material.id,event.target.value);else next.delete(material.id);
          setChoices(next);
        }}>
          <option value="">{required?'Choose a replacement':same?'Keep current material':'Copy original'}</option>
          {!material.name.startsWith('+')&&available.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </label>)}
    </div>
    <p role="status">{unresolved.length?unresolved.length+' asset choices remaining.':!rows.length?(!clip.nodes.length?'':clip.nodes.length+' objects ready to paste.'):needs.length?available.length?'Choose replacements for materials without a verified source.':'Add a surface material to this map first.':
      total>64?'Reuse '+(total-64)+' more materials to fit this map.':total+' of 64 material slots after paste.'}</p>
    <div className="button-row">
      <button type="button" className="primary" disabled={changedPlan||!!teamPlan.issue||(!teamPlan.nodes.length&&!zoneDrop)||!!wiringIssue||!!unresolved.length||!!needs.length||total>64} onClick={()=>onPaste(choices,replacements,wire,teams,waves,zoneDrop)}>{recovery?'Retry placement':zoneDrop?'Place with zones':shapesOnly?'Place with items':copiedCtfAnchor(clip.nodes)?'Choose floor position':'Paste'}</button>
      {shapesOnly&&<button type="button" onClick={shapesOnly}>Place shapes only</button>}
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
  </dialog>;
}

function ForgeEditor(props: Props & { project: Project; document: QuickForgeDocument; onNew: () => void }) {
  const activity=useWorkspaceActivity();
  const { project, document: doc, data, edit, notify } = props;
  const [xrControl,setXrControl]=useState<ImmersiveControl|null>(null);
  const [xrActive,setXrActive]=useState(false);
  const [xrOpening,setXrOpening]=useState(false);
  const [xrMessage,setXrMessage]=useState('');
  const [xrTesting,setXrTesting]=useState(false);
  const [xrSupported,setXrSupported]=useState(false);
  useEffect(()=>{
    const xr=navigator.xr;
    if(!xr)return;
    let generation=0;
    const probe=()=>{
      const request=++generation;
      void xr.isSessionSupported('immersive-vr').then(ready=>{
        if(request===generation)setXrSupported(ready);
      },()=>{if(request===generation)setXrSupported(false);});
    };
    probe();
    xr.addEventListener('devicechange',probe);
    return()=>{generation++;xr.removeEventListener('devicechange',probe);};
  },[]);
  const activeBuildTarget = project.buildTargets?.find((target) => target.id === project.activeBuildTarget);
  const [playRuntime,setPlayRuntime]=useHostingRuntime(project,props.document.runtimeId);
  const configureBuildTools=() => {
    if (!activeBuildTarget) { props.onSettings(); return; }
    writeMapSession(project.id, 'tools.open', true);
    writeMapSession(project.id, 'tools.targetsOpen', true);
    revealPanel('project-setup');
  };
  const kitTarget=buildTagFolder(project,data.settings);
  const kitHistory=props.library?.documents.find(d=>d.id===project.id)?.history;
  const saved=kitHistory?.saved;
  const savedRoot=saved ? buildTagFolder(saved,data.settings) : kitTarget;
  const pendingKit=!!kitTarget&&!sameKitFolder(savedRoot,kitTarget);
  const previewRoot=doc.native||pendingKit?null:kitTarget;
  const buildRuntime = activeBuildTarget?.runtimeId ?? props.document.runtimeId;
  const beginAssetImport=useAssetImportGuard(project.id,activity.active);
  const outlinerOpen = useWorkspacePanelOpen('forge-palette');
  const [outlinerQuery, setOutlinerQuery] = useMapState(project.id, 'forge.outliner.query', '');
  const [workshopSelection,setWorkshopSelection] = useMapState<import('../bspWorkshop').WorkshopSelection | null>(project.id, 'bsp.selection', () => null);
  const [,setWorkshopView] = useMapState<import('../bspWorkshop').BspView | null>(project.id,'bsp.maximized',null);
  const [frameBrush, setFrameBrush] = useState(0);
  const [bspMode, setBspMode] = useMapState(project.id, 'forge.bspWorkshop', !!doc.workshop);
  const [surfaceSelection, setSurfaceSelection] = useMapState<{brushId:string;faceId?:string;point?:Vec3}|null>(project.id, 'forge.sourceSurface', () => null);
  const [surfaceMode, setSurfaceMode] = useMapState<'face' | 'edge' | 'vertex'>(project.id, 'forge.surfaceMode', 'face');
  const surfaceEditing = useRef(false);
  const [floorSnapAction, setFloorSnapAction] = useState<(() => void) | null>(null);
  const bindFloorSnapAction = useCallback((action: (() => void) | null) => setFloorSnapAction(() => action), []);
  const [surfaceBusy, setSurfaceBusy] = useState(false);
  const [bspBusy, setBspBusy] = useState(false);
  const [nativeVolume,setNativeVolume]=useMapState<NativeVolumeView|null>(project.id,NATIVE_VOLUME_VIEW,()=>null);
  const [nativeAiStart,setNativeAiStart]=useMapState<NativeAiStartView|null>(project.id,NATIVE_AI_START_VIEW,()=>null);
  const nativeAiSelectionGuard=useRef(0);
  const [selected, setSelected] = useMapState<string[]>(project.id, 'forge.selection', []),
    [selectedZone, setSelectedZone] = useMapState<string | null>(project.id, 'forge.zone', null);
  const [mode, setModeState] = useMapState<'translate' | 'rotate' | 'scale'>(
      project.id,
      'forge.mode',
      'translate',
    ),
    [snap, setSnap] = useMapState(project.id, 'forge.snap', 0.5),
    [gridSnap, setGridSnap] = useMapState(project.id, 'forge.gridSnap', true),
    [meshSnap, setMeshSnap] = useMapState(project.id, 'forge.meshSnap', false),
    [grid, setGrid] = useMapState(project.id, 'forge.grid', true),
    [wireframe, setWireframe] = useMapState(project.id, 'forge.wireframe', false),
    [showHillAreas, setShowHillAreas] = useMapState(project.id, 'forge.hills', true),
    [showGameRoutes, setShowGameRoutes] = useMapState(project.id, 'forge.routes', true),
    [walkCollision, setWalkCollision] = useMapState(project.id, 'forge.collision', true),
    [cutaway, setCutaway] = useMapState(project.id, 'forge.cutaway', true),
    [cameraMode, setCameraMode] = useMapState<ForgeCamera>(project.id, 'forge.cameraMode', 'orbit'),
    [frame, setFrame] = useMapState(project.id,'forge.frame',0);
  const [tab, setTab] = useMapState<'palette' | 'properties' | 'firefight' | 'sound' | 'encounters'>(
    project.id,
    'forge.inspector',
    'properties',
  );
  const [actorId, setActorId] = useState('');
  const [encounterPlacement,setEncounterPlacement] = useState<{place:(position:Vec3)=>boolean;repeatHint?:string;base?:QuickForgeDocument}|null>(null);
  const [pendingSpawner,setPendingSpawner]=useState<{point:Vec3;source:QuickForgeDocument;kitAlternative?:string;actor?:{key:string;indexed?:IndexedAsset}}|null>(null);
  const [encounterMessage,setEncounterMessage] = useState('');
  const encounterPointer = useRef<[number,number]|null>(null);
  useEffect(()=>{if(activity.active&&nativeVolume?.active&&nativeVolume.focus){setBspMode(false);setCameraMode("orbit");setMode(nativeVolume.mode??"translate");setSelected([]);setSelectedZone(null);setWorkshopSelected(null);setNativeAiStart(null);}},[activity.active,nativeVolume?.focus]);
  useEffect(()=>{
    nativeAiSelectionGuard.current=0;
    if(!activity.active||!nativeAiStart?.active)return;
    // Source proposals use the shared world-coordinate viewport, including
    // maps whose geometry was authored in the four-view BSP Workshop.
    setNativeVolume(null);setBspMode(false);setCameraMode('orbit');setMode(nativeAiStart.mode??'translate');setSelected([]);setSelectedZone(null);setWorkshopSelected(null);
  },[activity.active,nativeAiStart?.key,nativeAiStart?.active,nativeAiStart?.focus]);
  function setMode(next:'translate'|'rotate'|'scale') {
    if(next==='rotate'&&forgeNodes(doc).some(node=>selected.includes(node.value.id)&&node.type==='campaignFiring')){notify('Native firing positions support XYZ movement only.','info');return;}
    if(next==='scale'&&forgeNodes(doc).some(node=>selected.includes(node.value.id)&&(node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring'))){notify('Native AI points cannot be scaled. Starts and patrol points support Move and Z facing; firing positions support XYZ only.','info');return;}
    if(nativeAiStart?.active&&(next==='scale'||next==='rotate'&&!Number.isFinite(nativeAiStart.originalFacingRadians))){notify(nativeAiStart.kind==='firing'?'Native firing positions support XYZ only; rotation and Scale are unavailable.':'Native AI points support position and available Z-facing only. Scale and unavailable heading telemetry cannot be edited.','info');return;}
    setModeState(next);setNativeVolume(v=>v?.active&&v.mode!==next?{...v,mode:next}:v);
    if(next!=='scale')setNativeAiStart(current=>current?.active&&current.mode!==next?{...current,mode:next}:current);
  }
  const [query, setQuery] = useMapState(project.id, 'forge.query', ''),
    [category, setCategory] = useMapState(project.id, 'forge.category', 'all');
  const sources = data.entries.filter((entry) => entry.version !== null);
  const [sourceId, setSourceId] = useMapState(
      project.id,
      'forge.assetSource',
      project.nativeAssetImports?.find((binding) => binding.tagClass === 'senv')?.sourceProjectId ??
        sources[0]?.id ??
        '',
    ),
    [assets, setAssets] = useState<ForgeAsset[]>([]),
    [assetError, setAssetError] = useState('');
  const [sourceOpen, setSourceOpen] = useState<OpenProject | null>(null);
  const [materialSourceId, setMaterialSourceId] = useMapState(
    project.id,
    'forge.materialSource',
    project.nativeAssetImports?.find((binding) => binding.tagClass === 'senv')?.sourceProjectId ?? sourceId,
  );
  const [separateMaterialSource, setSeparateMaterialSource] = useState<OpenProject | null>(null);
  const materialResourceScope = useTextureResourceScope(materialSourceId);
  const materialOpen = materialSourceId === sourceId ? sourceOpen : separateMaterialSource;
  const defaultPreviewAttempt = useRef('');
  const previewSelection=useRef({sourceId,materialSourceId});previewSelection.current={sourceId,materialSourceId};
  const sourceResourceScope = useTextureResourceScope(sourceId);
  const lastLoadedSource = useRef('');
  const [referenceFilter, setReferenceFilter] = useState<Set<number> | null>(null);
  const exchangePicker = useRef<HTMLInputElement>(null);
  const currentSourceId = useRef(sourceId);
  currentSourceId.current = sourceId;
  const [snapshot, setSnapshot] = useState<ForgeSnapshot | null>(null),
    [report, setReport] = useState<GeometryReport | null>(null),
    [validatedDoc, setValidatedDoc] = useState<QuickForgeDocument | null>(null),
    [geometryError, setGeometryError] = useState(''),
    [previewBusy, setPreviewBusy] = useState(false);
  // Imported compiler evidence is memory-only, not part of saved source maps.
  const wrlPicker = useRef<HTMLInputElement>(null),
    toolLogPicker = useRef<HTMLInputElement>(null);
  const [wrlSource, setWrlSource] = useState<string | null>(null);
  const [wrlCentimetres, setWrlCentimetres] = useState(true);
  const [wrlVisible, setWrlVisible] = useState(true);
  const [wrlFocus, setWrlFocus] = useState(false);
  const [wrlLoadedSourceHash, setWrlLoadedSourceHash] = useState<string | null>(null);
  const [wrlJobId, setWrlJobId] = useState<string | null>(null);
  const [toolLog, setToolLog] = useState<ToolLogReview | null>(null);
  const [toolLogLoadedSourceHash, setToolLogLoadedSourceHash] = useState<string | null>(null);
  const [diagnosticError, setDiagnosticError] = useState('');
  const wrlParse = useMemo<{ value: WrlDiagnostics | null; error: string }>(() => {
    if (!wrlSource) return { value: null, error: '' };
    try {
      return { value: parseHaloWrl(wrlSource, wrlCentimetres), error: '' };
    } catch (e) {
      return { value: null, error: String(e) };
    }
  }, [wrlSource, wrlCentimetres]);
  const [ghost, setGhost] = useState<Vec3 | null>(null),
    [dragging, setDragging] = useState<PaletteItem | null>(null);
  const floorPoint=useRef<((hit:import("three").Intersection)=>Vec3|null)|null>(null);
  const dropPoint = useRef<((x: number, y: number, floorOnly?: boolean) => Vec3 | null) | null>(null);
  const library = props.library,
    revealPanel = useRevealWorkspacePanel(),
    viewportElement = useRef<HTMLDivElement | null>(null),
    assetAlive = useRef(true);
  const [studioRole, setStudioRole] = useState<string | null>(null);
  useEffect(() => {
    const status = (event: Event) => {
      const value = (event as CustomEvent<{ projectId: string; view?: { role?: string } | null }>).detail;
      if (value?.projectId === project.id) setStudioRole(value.view?.role ?? null);
    };
    const open = (event: Event) => {
      if ((event as CustomEvent<{ projectId: string }>).detail?.projectId === project.id)
        revealPanel('sparklink');
    };
    window.addEventListener('guilty-spark-studio-status', status);
    window.addEventListener('guilty-spark-live-studio-open', open);
    if (readMapSession(project.id, 'studio.openRequest', false)) {
      revealPanel('sparklink');
      requestAnimationFrame(() => writeMapSession(project.id, 'studio.openRequest', false));
    }
    return () => {
      window.removeEventListener('guilty-spark-studio-status', status);
      window.removeEventListener('guilty-spark-live-studio-open', open);
    };
  }, [project.id, revealPanel]);
  const librarySources = useAssetLibrarySources(library?.documents ?? []);
  const catalogFor = useMemo(createViewportCatalog, []);
  const catalog = useMemo(() => catalogFor(librarySources), [catalogFor,librarySources]);
  const placementFailures = useAssetPlacementFailures(project.id);
  const [xrQuery,setXrQuery]=useMapState(project.id,'viewport.library.query','',xrActive||xrOpening);
  const [xrSource,setXrSource]=useMapState(project.id,'viewport.library.source','all',xrActive||xrOpening);
  const [xrKind,setXrKind]=useMapState(project.id,'viewport.library.kind','all',xrActive||xrOpening);
  const [nextActivation,setNextActivation]=useMapState<'source'|'manual'|'startup'>(project.id,'campaign-next-start','source');
  const missionActivation=useMemo(()=>nextActivation==='source'?attachedMissionSettings(project.quickForge).activation:nextActivation,
    [nextActivation,project.quickForge]);
  const [missionIntro,setMissionIntro]=useMapState<'source'|'enabled'|'disabled'>(project.id,'native-mission-intro','source');
  const xrLibrary=useMemo(()=>immersiveLibrary(catalog.filter(asset=>!placementFailures.failures.has(asset.key)),xrSource,xrKind,xrQuery),
    [catalog,placementFailures.failures,xrSource,xrKind,xrQuery]);
  const [assetBusy, setAssetBusy] = useState(false),
    [workshopSelected, setWorkshopSelected] = useMapState<string | null>(
      project.id,
      'forge.workshopSelection',
      null,
    );
  const inspector = useLevelInspector(project.id);
  const [tagSource, setTagSource] = useMapState(project.id, 'viewport.tags.source', ''),
    [tagRequest, setTagRequest] = useMapState<number | null>(project.id, 'viewport.tags.request', null),
    [tagRevision, setTagRevision] = useState(0);
  const tagDocument = library?.documents.find((document) => document.id === tagSource),
    tagProject = tagDocument?.history.current;
  const workshop = project.scene.find((object) => object.id === workshopSelected && object.assetId),
    workshopMeshes = library?.documents.find((document) => document.id === project.id)?.meshes ?? {};
  useEffect(() => {
    assetAlive.current = true;
    return () => {
      assetAlive.current = false;
    };
  }, [project.id]);
  const [sceneryProject,setSceneryProject]=useState<string|null>(null);
  const asScenery=sceneryProject===project.id && !doc.native;
  const [libraryDrop,setLibraryDrop]=useState<LibraryModelDrop|null>(null);
  useEffect(()=>{setAssetBusy(false);setLibraryDrop(null);},[project.id,activity.active]);
  function openPlacementTag(id: string) {
    const placement = latestProject.current.quickForge?.placements.find((value) => value.id === id);
    if (!placement?.sourceProjectId || placement.tagId === null) return;
    setTagSource(placement.sourceProjectId);
    setTagRequest(placement.tagId);
    setTagRevision((value) => value + 1);
    inspector.show('tag');
  }
  async function dropLibraryAsset(key: string, point: Vec3, replaceId?: string | null, indexed?: IndexedAsset, repairMelee=false, switchMode=false,targets?:readonly import('../forge').ForgePlacement[]) {
    if (!activity.active || !library || assetBusy || library.busy) return;
    const valid=beginAssetImport();
    setAssetBusy(true);
    try {
      if(indexed?.tag.class==='actv'||key.startsWith('actor-map:')||key.startsWith('actor-kit:')){
        if(doc.native||studioRole==='viewer'||bspMode||bspBusy||surfaceBusy)throw Error('Use Objects & gameplay in an editable level to place a spawner.');
        const position=snapPoint(point,gridSnap?snap:0);
        if(!pointInsideForgeRoom(doc,[position[0],position[1],position[2]+.1]))throw Error('Drop the actor on a floor inside the playable area.');
        if(doc.gameMode!=='campaign'&&!switchMode){
          setPendingSpawner({point,source:doc,actor:{key,indexed}});
          return;
        }
        const release=beginProjectMutation(project.id);
        // A cancelled import or a suggested kit replacement has not placed a spawner yet.
        let placed=false;
        try{
          let actor:string;
          let binding;
          if(key.startsWith('actor-kit:'))actor=kitActorPath(previewRoot,key);
          else{
            const [id,tagId,path]=indexed?[indexed.map.id,indexed.tag.id,indexed.tag.path] as const:
              JSON.parse(key.slice('actor-map:'.length)) as [string,number,string];
            const loaded=librarySources.find(row=>row.history.current?.id===id);
            const sources=indexed?await loadAssetSource(id):loaded?.history.current?[{project:loaded.history.current,inspection:loaded.inspection}]:[];
            const source=matchingAssetSource(sources,{class:'actv',id:tagId,path});
            if(!valid()||latestProject.current.quickForge!==doc)return false;
            try{
              binding=await prepareCampaignActor({...latestProject.current,quickForge:{...doc,gameMode:'campaign'}},source,tagId);
            }catch(reason){
              if(!valid()||latestProject.current.quickForge!==doc)return false;
              if(!previewRoot||!/original sound permutations|original MCC classic ADPCM bank/i.test(String(reason)))throw reason;
              const kits=await readKits(project.id,previewRoot).catch(()=>[]);
              if(!valid()||latestProject.current.quickForge!==doc)return false;
              const expected=path.replaceAll('\\','/').toLowerCase()+'.actor_variant';
              const choices=kits.flatMap(([root,listing])=>listing.tags.flatMap(([id,file])=>{
                if(file.toLowerCase()!==expected)return [];
                const choice=kitActorKey(previewRoot,root,id,file);
                return choice?[choice]:[];
              }));
              if(choices.length!==1)throw reason;
              setPendingSpawner({point:position,source:doc,kitAlternative:path,actor:{key:choices[0]}});
              return false;
            }
            actor=binding.nativePath;
          }
          if(!valid()||latestProject.current.quickForge!==doc)throw Error('The map changed during import. Drop the actor again.');
          const entries=doc.campaignEncounters??[];
          const {entry,point:start}=newEncounter(entries,actor,position,{direct:true,active:true});
          const campaignEncounters=checkedEncounters([...entries,{...entry,spawner:{group:crypto.randomUUID()}}]);
          const target=binding?attachAssetImport(latestProject.current,binding):latestProject.current;
          if(edit({...target,quickForge:{...doc,gameMode:'campaign',campaignEncounters,startingProfile:doc.startingProfile??defaultNativePlayerProfile()}},'Place AI spawner')===false)return false;
          placed=true;
          placementFailures.dismiss(key);
          selectEncounterStart(campaignStartId(entry.name,start.id),false);
          inspector.show('details');
          return true;
        }finally{release(placed?undefined:Error('Save stopped because the AI spawner was not placed. Check its actor and try again.'));}
      }
      const item = indexed ? await resolveIndexedAsset(indexed) : catalog.find(value=>value.key===key) ?? draggedAsset(key);
      if(!valid())return false;
      placementFailures.dismiss(key);
      if(item)key=item.key;
      if (!item) {
        notify('Reopen the source map before placing this asset.', 'error');
        return;
      }
      if(item.placementIssue){notify(item.placementIssue,'error');return;}
      if (item.kind === 'model') {
        const position=snapPoint(point, gridSnap ? snap : 0);
        const convert=asScenery&&!replaceId&&!targets&&['weap','eqip','bipd','vehi','mach','ctrl'].includes(item.asset.class);
        const asset=convert?{...item.asset,class:'scen' as const}:item.asset;
        if (!replaceId) setLibraryDrop({asset,position:libraryModelDropPoint(latestProject.current,position)});
        if(targets){
          try{checkModelReplacement(latestProject.current,item.asset,targets);}
          catch(error){notify(String(error),'error');return false;}
        }
        const binding = await prepareAssetImport(latestProject.current, item.asset, repairMelee, convert);
        if (!valid()) return;
        const destination=attachAssetImport(latestProject.current,binding);
        const placed=targets?replaceForgeModels(destination,item.asset,targets):
          placeLibraryModel(destination,asset,position,replaceId);
        const description=targets&&targets.length>1?'Replace '+targets.length+' models with '+item.name:
          (replaceId?'Replace ':convert?'Place as scenery ':'Place ')+item.name;
        if(edit(placed.project,description)===false)return;
        if (!replaceId) setLibraryDrop(current=>current&&{...current,placedId:placed.selectedId});
        setSelected(targets?targets.map(t=>t.id):[placed.selectedId]);
        setWorkshopSelected(null);
        setTab('properties');
        inspector.show('details');
      } else if (item.kind === 'mesh') {
        await library.onPlaceMesh(item, point, replaceId);
        setSelected([]);
      } else {
        const binding = await prepareSoundImport(latestProject.current, item);
        if (!valid()) return;
        const emitters = await librarySoundEmitters(item, point);
        if (!valid()) return;
        const latest = binding ? attachAssetImport(latestProject.current, binding) : latestProject.current,
          scene = latest.audioPreview ?? emptySoundScene();
        if (scene.emitters.length + emitters.length > 64)
          throw Error('This sound group would exceed 64 emitters. Remove unused emitters first.');
        edit(
          { ...latest, audioPreview: { ...scene, emitters: [...scene.emitters, ...emitters] } },
          'Place sound ' + item.name,
        );
        writeMapSession(project.id, 'sound-emitter-selection', emitters[0].id);
        revealPanel('map-sounds');
      }
      return true;
    } catch (reason) {
      if (valid()) {
        if(key.startsWith('actor-'))notify(String(reason),'error');
        else placementFailures.record(key,reason,point,replaceId,key.startsWith('indexed:')?indexed:undefined,targets);
      }
    } finally {
      if (valid()) {
        setLibraryDrop(current=>current?.placedId ? current : null);
        setAssetBusy(false);
      }
    }
  }
  async function dropFiles(paths: string[], point: Vec3) {
    if (!library || library.busy) return;
    for (const path of paths) {
      if (!assetAlive.current) return;
      if (isModelDrop(path)) await library.onImportModel(point, path);
      else if (await library.onImportSound(point, path)) revealPanel('map-sounds');
    }
  }
  const [tunnel,setTunnel]=useMapState(project.id,'bsp.tunnelOptions',()=>({...tunnelDefaults}));
  const [prefabs,setPrefabs]=useState(readVolumePrefabs);
  const [lastSet,setLastSet]=useState<WorkshopSetSelection & {itemIds?:string[];zoneIds?:string[]}>();
  function rememberPlacedSet(next:QuickForgeDocument,anchorId:string,itemIds:string[]=[],zoneIds:string[]=[]){
    if(!next.workshop||!doc.workshop)return;
    const volumes=next.workshop.brushes.slice(doc.workshop.brushes.length).map(b=>b.id).filter(id=>id!==anchorId);
    const portals=next.workshop.portals.slice(doc.workshop.portals.length).map(p=>p.id);
    setLastSet(volumes.length||portals.length||itemIds.length||zoneIds.length?{anchorId,volumes,portals,itemIds,zoneIds}:undefined);
  }
  const [prefabHeading,setPrefabHeading]=useMapState(project.id,'bsp.prefabHeading',0);
  const [materialPlan,setMaterialPlan]=useState<{projectId:string;prefabId:string;materials:Map<string,string>}>();
  const replacements=materialPlan?.projectId===project.id?materialPlan:undefined;
  const editingPrefab=replacements&&prefabs.find(p=>p.id===replacements.prefabId);
  const [passageMaterials,setPassageMaterials]=useMapState<PassageMaterials>(project.id,'bsp.passageMaterials',()=>({}));
  const construction=useMemo(()=>({tunnel,prefabs,prefabHeading,replacements,passageMaterials}),[tunnel,prefabs,prefabHeading,replacements,passageMaterials]);
  const rememberPrefabs=(next:VolumePrefab[])=>{
    try{localStorage.setItem(prefabStorage,JSON.stringify(next));setPrefabs(next);return true;}
    catch{notify('Could not save volumes on this device. Free local storage and try again.','error');return false;}
  };
  const selectedVolume=doc.workshop?.brushes.find(b=>b.id===(bspMode?workshopSelection:surfaceSelection)?.brushId);
  function saveSelectedVolume(volumes:string[]=[],portals?:string[],name="",items:string[]=[],wire=false,zones:string[]=[]){
    if(!selectedVolume)return false;
    try{
      const included=portals??doc.workshop?.portals.filter(p=>p.fit?.brushId===selectedVolume.id).map(p=>p.id)??[];
      const prefab=saveVolumePrefab(doc,selectedVolume.id,volumes,included,project.nativeAssetImports);
      if(zones.length)prefab.zones=saveVolumeZones(project,zones);
      if(items.length)prefab.items=saveVolumeItems(project,items,wire);
      const saved=readVolumePrefabs();
      const labels=saved.map(p=>({...p.brush,name:p.label??p.brush.name}));
      if(volumes.length||portals?.length||items.length||zones.length||name){
        const label=name||selectedVolume.name.slice(0,24)+' set';
        prefab.label=labels.some(b=>b.name.toLowerCase()===label.toLowerCase())?nextWorkshopName(labels,label):label;
      }else prefab.brush.name=nextWorkshopName(labels,selectedVolume.name.slice(0,26)+' copy');
      return rememberPrefabs([prefab,...saved]);
    }catch(error){notify(String(error),'error');return false;}
  }
  const libraryShapes=useRef<ReturnType<typeof useViewportAssetDrop>|null>(null);
  const assetDrag = useViewportAssetDrop(
    project.id,
    viewportElement,
    dropPoint,
    (key,point,indexed)=>{
      if(!indexed&&key.startsWith('kit:')){
        if(!activity.active||!library||studioRole==='viewer'||assetBusy||library.busy||bspBusy||surfaceBusy)return;
        try {
          const placed=placeKitObject(latestProject.current,previewRoot,key,snapPoint(point,gridSnap?snap:0));
          if(edit(placed.project,'Place editing kit object')===false)return;
          setSelected([placed.selectedId]);
          setWorkshopSelected(null);
          setTab('properties');
          inspector.show('details');
          notify('Placed a tag reference. Build with this tags folder to check dependencies and see the model in game.','success');
        } catch(error){notify(String(error),'error');}
        return;
      }
      const shape=!indexed&&doc.workshop&&key.startsWith('shape:')&&key.slice(6);
      if(!shape){void dropLibraryAsset(key,point,undefined,indexed);return;}
      if(doc.native||studioRole==='viewer'||assetBusy||library?.busy||bspBusy||surfaceBusy)return;
      const material=doc.materials.find(m=>!m.name.startsWith('+'));
      if(!material){notify('Choose a BSP material before placing shapes.','error');return;}
      try {
        if(shape.startsWith('prefab:')){
          void placeSavedVolume(shape,snapPoint(point,gridSnap?snap:0),material.id).then(brushId=>{
            if(brushId)setSurfaceSelection({brushId});
          });
          return;
        }
        const placed=placeLibrarySection(doc,shape,snapPoint(point,gridSnap?snap:0),material.id,construction);
        void applyWorkshopSource(placed.document,'Place Workshop '+shape).then(ok=>{
          if(!ok||!assetAlive.current)return;
          rememberPlacedSet(placed.document,placed.brushId);
          setSurfaceSelection({brushId:placed.brushId});
        });
      }catch(error){notify(String(error),'error');}
    },
    library ? (paths, point) => void dropFiles(paths, point) : undefined,
  );
  const viewPoint = () => {
    const rect = viewportElement.current?.getBoundingClientRect();
    return rect
      ? (dropPoint.current?.(rect.x + rect.width / 2, rect.y + rect.height / 2) ?? undefined)
      : undefined;
  };
  const pointerDrag = useRef<{
    item: PaletteItem;
    x: number;
    y: number;
    pointerId: number;
    moved: boolean;
  } | null>(null);
  const suppressPaletteClick = useRef(0);
  const cancelledPointer = useRef<number | null>(null);
  const pointerDrop = useRef<(item: PaletteItem, point: Vec3 | null) => void>(() => {});
  pointerDrop.current = (item, point) => {
    if(item.type==='powerup'&&!point){notify('Drop the power-up on a playable floor.','error');return;}
    if(item.type==='spawner'&&!point){notify('Drop the AI spawner on a playable floor.','error');return;}
    if ((item.type==='raceLoop'||item.type === 'hillPolygon'||item.type === 'teleportPair'||item.type==='ctfBase') && !point) {
      notify('Point to an editable map surface to place this objective.', 'error');
      return;
    }
    add(item, point ?? [0, 0, 0]);
  };
  useEffect(() => {
    // Tauri's Windows file-drop handler replaces WebView2 HTML5 drag/drop.
    // Pointer-driven internal drags keep OS map/archive drops working too.
    const inside = (x: number, y: number) => {
      const rect = window.document.querySelector('.forge-viewport')?.getBoundingClientRect();
      return !!rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    };
    const clear = () => {
      pointerDrag.current = null;
      setDragging(null);
      setGhost(null);
    };
    const move = (event: PointerEvent) => {
      const drag = pointerDrag.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      drag.moved = true;
      event.preventDefault();
      setDragging(drag.item);
      setGhost(
        inside(event.clientX, event.clientY)
          ? (dropPoint.current?.(event.clientX, event.clientY) ?? null)
          : null,
      );
    };
    const up = (event: PointerEvent) => {
      if (cancelledPointer.current === event.pointerId) {
        suppressPaletteClick.current = Date.now() + 250;
        cancelledPointer.current = null;
        return;
      }
      const drag = pointerDrag.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      if (drag.moved) {
        suppressPaletteClick.current = Date.now() + 250;
        if (inside(event.clientX, event.clientY))
          pointerDrop.current(drag.item, dropPoint.current?.(event.clientX, event.clientY) ?? null);
      }
      clear();
    };
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && pointerDrag.current) {
        event.preventDefault();
        cancelledPointer.current = pointerDrag.current.pointerId;
        clear();
      }
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', clear);
    window.addEventListener('keydown', cancel);
    return () => {
      pointerDrag.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', clear);
      window.removeEventListener('keydown', cancel);
    };
  }, []);
  const modelLabel = useMemo(() => modelLabels(project.assets), [project.assets]);
  const customRows = useMemo(() => {
    const matches = outlinerFilter(outlinerQuery);
    return project.scene.filter(row => row.assetId && matches('Custom models',modelLabel(row)));
  }, [project.scene, outlinerQuery, modelLabel]);
  const nodes = useMemo(() => forgeNodes(doc), [doc]);
  const spawnModelSource = useMemo(() => {
    const biped = sourceSpartan(sourceOpen?.inspection);
    const asset =
      biped && sourceOpen ? catalogAssets(sourceOpen).find((asset) => asset.tagId === biped.id) : null;
    return asset ? { ...placeAsset(asset, [0, 0, 0]), id: 'spawn-preview' } : null;
  }, [sourceOpen]);
  const caveReview = useMemo(() => analyzeCaveJoins({ geometry: doc.geometry }), [doc.geometry]);
  const caveSafety = useMemo(() => {
    try {
      return { result: auditCaveExtensions({ geometry: doc.geometry }), error: '' };
    } catch (error) {
      return { result: null, error: String(error) };
    }
  }, [doc.geometry]);
  const scenarioRisks = useMemo(
    () => inspectScenarioRisks(doc, project.firefight, sourceOpen?.inspection),
    [doc, project.firefight, sourceOpen],
  );
  const scenarioRiskErrors = scenarioRisks.some((r) => r.severity === 'error');
  const netgameIssues = useMemo(() => auditClassicNetgame(doc), [doc]);
  const netgameBlocked = netgameIssues.some((i) => i.severity === 'error');
  const gameChecklist = useMemo(() => classicModeChecklist(doc), [doc]);
  const spawnReview = useMemo(() => auditMultiplayerSpawns(doc), [doc]);
  const terrainJoins = useMemo(() => exactTerrainJoins(doc.geometry), [doc.geometry]);
  const chosen=useMemo(()=>{
    const ids=new Set(selected);
    return nodes.filter(node=>ids.has(node.value.id));
  },[nodes,selected]);
  const group=useMemo(()=>objectiveGroup(doc,chosen),[doc,chosen]);
  function groupEdit(property:'center'|'size'|'facing',axis:number){
    let next:QuickForgeDocument|undefined;
    return {
      validate:(value:number)=>{
        next=undefined;
        if(!group||latestProject.current.quickForge!==doc)return 'Select the group again.';
        try{next=group.change(property,axis,value);return '';}
        catch(error){return error instanceof Error?error.message:String(error);}
      },
      onCommit:()=>{
        if(next&&group&&latestProject.current.quickForge===doc)
          commit(next,group.hill?'Edit hill area':'Edit teleporter link');
      },
    };
  }
  const selectedModels=useMemo(()=>chosen.flatMap(n=>n.type==='placement'?[n.value]:[]),[chosen]);
  const replaceGroup=useMemo(()=>{
    const tagClass=selectedModels[0]?.tagClass;
    return selectedModels.length>1&&selectedModels.length===selected.length&&
      selectedModels.every(p=>!p.publishedAssetId&&p.tagClass===tagClass)?
        {count:selectedModels.length,tagClass}:false;
  },[selectedModels,selected.length]);
  const selectedNativePlacement = chosen.length === 1 && chosen[0].type === 'placement' ? chosen[0].value : null;
  const selectedDefinition=chosen.length?{
    key:chosen.map(node=>node.value.id).join(','),
    sourceId:selectedNativePlacement?.sourceProjectId??project.id,
    tagId:selectedNativePlacement?.tagId??null,
  }:null;
  useFollowInspectedSelection(selectedDefinition,selection=>{
    setTagSource(selection?.sourceId??project.id);
    setTagRequest(selection?.tagId??null);
    setTagRevision(value=>value+1);
  });
  const selectedMaterialDocument=librarySources.find(row=>row.history.current?.id===selectedDefinition?.sourceId);
  const nativeSelectionSource = selectedNativePlacement?.sourceProjectId;
  const nativeSelectionTag = selectedNativePlacement?.tagId;
  useEffect(() => {
    if (!activity.active || !nativeSelectionSource || nativeSelectionTag == null) return;
    setTagSource(nativeSelectionSource);
    setTagRequest(nativeSelectionTag);
    setTagRevision(value => value + 1);
  }, [activity.active, nativeSelectionSource, nativeSelectionTag, selectedNativePlacement?.id]);
  const [terrainRadius, setTerrainRadius] = useState(2);
  const [terrainStrength, setTerrainStrength] = useState(0.75);
  const [paintChoice,setPaintChoice]=useState<string|null>(null);
  const [sculptError, setSculptError] = useState('');
  const [viewportSculpt, setViewportSculpt] = useState<{id: string; mode: TerrainTool} | null>(null);
  const terrainTile = chosen.length === 1 && chosen[0].type === 'brush' &&
    chosen[0].value.kind === 'terrain' && !chosen[0].value.locked ? chosen[0].value : null;
  const paintOptions=useMemo(()=>doc.materials.filter(m=>!m.name.startsWith('+')),[doc.materials]);
  const paintId=paintChoice===''||paintOptions.some(m=>m.id===paintChoice)?paintChoice!:
    paintOptions.find(m=>m.id!==terrainTile?.materialId)?.id??'';
  const paintName=paintOptions.find(m=>m.id===paintId)?.name??'Restore tile material';
  const startHeights = validatedDoc === doc && !doc.native ? report?.terrainStartHeights : undefined;
  function alignTerrainStarts(id?:string){
    if(!startHeights||latestProject.current.quickForge!==doc||studioRole==='viewer')return;
    let count=0;
    const spawns=doc.spawns.map(start=>{
      const z=startHeights[start.id];
      if(start.locked||(id!==undefined&&start.id!==id)||!Number.isFinite(z))return start;
      count++;
      const position:Vec3=[start.position[0],start.position[1],z];
      return {...start,position};
    });
    if(count&&commit({...doc,spawns},'Align player starts to terrain'))
      notify(count===1?'Aligned one player start.':'Aligned '+count+' player starts.','success');
  }
  const activeSculpt = terrainTile && viewportSculpt?.id === terrainTile.id && !bspMode &&
    !xrActive && !assetBusy && !encounterPlacement && tab === 'properties' && activity.active &&
    cameraMode === 'orbit' && studioRole !== 'viewer' ? viewportSculpt : null;
  useEffect(() => {
    if (viewportSculpt && !activeSculpt) setViewportSculpt(null);
  }, [viewportSculpt, activeSculpt]);
  const preflight = useMemo(
    () => preflightSourceExport(doc, snapshot, report, validatedDoc, previewBusy || bspBusy),
    [doc, snapshot, report, validatedDoc, previewBusy, bspBusy],
  );
  const floorRepair=useMemo(()=>validatedDoc===doc?floorMarkerRepair(doc,report):undefined,[doc,validatedDoc,report]);
  const meshReview = preflight.meshIntegrity;
  const [buildReview, setBuildReview] = useState<{ epoch: number; receipt: QuickForgeBuildReceipt } | null>(null);
  const receipt = buildReview?.receipt ?? null;
  // Failed builds are never marked current. Verify the input independently.
  const structureMatches = !!receipt?.structureWrl && !!receipt.jobId && receipt.projectId === project.id &&
    !props.activeJob && buildReview?.epoch === props.epoch && preflight.sameDocument && !!report?.sourceSha256 &&
    (receipt.sourceDocumentSha256 ?? receipt.sources?.sourceSha256) === report.sourceSha256;
  // A WRL describes the geometry of one compiler attempt; never present it as
  // diagnostic evidence for edited geometry without an explicit new import.
  const wrlStale =
    !!wrlSource &&
    (wrlLoadedSourceHash == null || !preflight.sameDocument || report?.sourceSha256 !== wrlLoadedSourceHash ||
      (wrlJobId !== null && (!structureMatches || receipt?.jobId !== wrlJobId || receipt.structureWrl !== wrlSource)));
  const toolLogStale =
    !!toolLog &&
    (toolLogLoadedSourceHash == null ||
      !preflight.sameDocument ||
      report?.sourceSha256 !== toolLogLoadedSourceHash);
  const wrlBrushMatch = useMemo<{
    value: ReturnType<typeof matchWrlToSourceBrushes> | null;
    error: string;
  }>(() => {
    if (wrlStale || !wrlParse.value || !preflight.sameDocument || !snapshot)
      return { value: null, error: '' };
    try {
      return { value: matchWrlToSourceBrushes(snapshot.mesh, wrlParse.value), error: '' };
    } catch (e) {
      return { value: null, error: String(e) };
    }
  }, [wrlStale, wrlParse.value, preflight.sameDocument, snapshot]);
  const nearbyShapes = useMemo(()=>{
    if(!wrlBrushMatch.value)return [];
    const shapes=new Map([...doc.geometry,...(doc.workshop?.brushes ?? [])].map(b=>[b.id,b.name]));
    return wrlBrushMatch.value.candidates.filter(c=>shapes.has(c.brushId)).map(c=>({...c,name:shapes.get(c.brushId)}));
  },[wrlBrushMatch.value,doc.geometry,doc.workshop]);
  const compilerTriage = useMemo(() => {
    if (
      !preflight.sameDocument ||
      !report?.sourceSha256 ||
      ((!toolLog || toolLogStale) && (!wrlParse.value || wrlStale))
    )
      return null;
    try {
      return makeCompilerTriageReport({
        sourceSha256: report.sourceSha256,
        preflight,
        toolLog: toolLogStale ? null : toolLog,
        toolLogLoadedSourceHash: toolLogStale ? null : toolLogLoadedSourceHash,
        wrl: wrlStale ? null : wrlParse.value,
        wrlLoadedSourceHash: wrlStale ? null : wrlLoadedSourceHash,
        brushAssociation: wrlStale ? null : wrlBrushMatch.value,
      });
    } catch {
      return null;
    } // Imported evidence is optional, never bypasses source export guards.
  }, [
    preflight,
    report?.sourceSha256,
    toolLog,
    toolLogStale,
    toolLogLoadedSourceHash,
    wrlParse.value,
    wrlStale,
    wrlLoadedSourceHash,
    wrlBrushMatch.value,
  ]);

  const [buildError, setBuildError] = useState(''),
    [receiptError, setReceiptError] = useState(''),
    [exporting, setExporting] = useState(false),
    [expandedBuild, setExpandedBuild] = useState(false);
  const mapFirst=useMapFirst();
  const shelfOpen=useWorkspacePanelOpen('asset-library');
  const shelfTools=!!library && shelfOpen && !bspMode;
  const buildPanel = useRef<HTMLElement>(null);
  useEffect(()=>{if(mapFirst)setExpandedBuild(false);},[mapFirst]);
  useEffect(() => {
    if (!activity.active||!(props.buildWorkspace||props.shareBuild)) return;
    setExpandedBuild(true);
    buildPanel.current?.scrollIntoView({block: 'start'});
  }, [activity.active,props.buildWorkspace,props.shareBuild]);
  const latestProject = useRef(project);
  latestProject.current = project;
  const needsDefaultBindings=doc.materials.some(material=>!material.shaderPath&&!material.name.startsWith('+'));
  const runtimeDefaultPreview=!project.source&&!doc.native&&usesRuntimeDefaultPreview(doc.materials)&&!project.nativeAssetImports?.some(binding=>binding.tagClass==='senv');
  useEffect(() => {
    if(!native||(!needsDefaultBindings&&!runtimeDefaultPreview)||(needsDefaultBindings&&studioRole!=null)||defaultPreviewAttempt.current===project.id)return;
    defaultPreviewAttempt.current=project.id;
    const releaseSource=needsDefaultBindings?beginProjectMutation(project.id,{history:false}):()=>{};
    const requestedSelection={...previewSelection.current};let alive=true;
    void workshopTextureSource(doc.runtimeId,()=>alive).then(open=>{
      if(!alive||previewSelection.current.sourceId!==requestedSelection.sourceId||previewSelection.current.materialSourceId!==requestedSelection.materialSourceId)return;
      const materials=defaultPreviewMaterials(open);if(!materials.some(material=>material.id==='surface'))return;
      if(!latestProject.current.quickForge)return;
      // A process-local preview UUID cannot be reopened after restart. Resolve
      // factory pixels through the existing owned-runtime provider instead.
      // Authored/imported shader bindings and project history stay untouched.
      if(needsDefaultBindings)props.onDefaultMaterials(materials);
      writeMapSession(project.id,'forge.materialSource',open.project.id);
      if(!requestedSelection.sourceId||(runtimeDefaultPreview&&requestedSelection.sourceId===requestedSelection.materialSourceId))writeMapSession(project.id,'forge.assetSource',open.project.id);
      retainAssetSource(open);
    }).catch(reason=>{if(alive)notify('Default material preview needs an owned runtime map: '+String(reason),'info');}).finally(releaseSource);
    return()=>{alive=false;releaseSource();if(defaultPreviewAttempt.current===project.id)defaultPreviewAttempt.current='';};
  },[studioRole,project.id,doc.runtimeId,needsDefaultBindings,runtimeDefaultPreview]);
  useEffect(() => {
    let alive = true;
    setSeparateMaterialSource(null);
    if (!materialSourceId || materialSourceId === sourceId) return;
    void openMapPreviewSource(materialSourceId).then(
      (open) => {
        if (alive) {
          publishTextureResources(open.project);
          setSeparateMaterialSource(open);
        }
      },
      (reason) => {
        if (alive) setAssetError(String(reason));
      },
    );
    return () => {
      alive = false;
    };
  }, [materialSourceId, materialResourceScope, sourceId]);

  const mutableNodes = chosen.filter((node) => !node.value.locked);
  const errors = useMemo(
    () =>
      new Set(
        report?.issues.filter((issue) => issue.severity === 'error').flatMap((issue) => issue.brushIds) ?? [],
      ),
    [report],
  );
  const previewMeshCache = useRef<{ key: string; mesh: ForgeMesh } | null>(null);
  useEffect(() => {
    let alive = true;
    const geometryKey = forgeGeometryKey(doc);
    setPreviewBusy(true);
    setGeometryError('');
    setReport(null);
    setValidatedDoc(null);
    const timer = setTimeout(() => {
      void Promise.allSettled([
        previewMeshCache.current?.key === geometryKey
          ? Promise.resolve(previewMeshCache.current.mesh)
          : call<ForgeMesh>('quickforge_preview', { document: doc }),
        call<GeometryReport>('quickforge_validate', { document: doc }),
      ]).then(([mesh, validation]) => {
        if (!alive) return;
        if (mesh.status === 'fulfilled') {
          previewMeshCache.current = { key: geometryKey, mesh: mesh.value };
          setSnapshot({ mesh: mesh.value, document: doc });
        }
        if (validation.status === 'fulfilled') {
          setReport(validation.value);
          setValidatedDoc(doc);
        }
        const failures = [mesh, validation]
          .filter((result) => result.status === 'rejected')
          .map((result) => String((result as PromiseRejectedResult).reason));
        setGeometryError(failures.join(' '));
        setPreviewBusy(false);
      });
    }, 100);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [doc]);
  useEffect(() => {
    let alive = true;
    if (lastLoadedSource.current !== sourceId) {
      lastLoadedSource.current = sourceId;
      setAssets([]);
      setSourceOpen(null);
      setReferenceFilter(null);
    }
    setAssetError('');
    if (!sourceId) return;
    openMapPreviewSource(sourceId)
      .then((open) => {
        if (alive) {
          publishTextureResources(open.project);
          setSourceOpen(open);
          setAssets(catalogAssets(open));
        }
      })
      .catch((e) => {
        if (alive) setAssetError(String(e));
      });
    return () => {
      alive = false;
    };
  }, [sourceId, sourceResourceScope]);
  useEffect(() => {
    if (props.activeJob) {
      // Wait for the next report before offering the previous attempt's WRL again.
      setBuildReview(previous => previous?.receipt.structureWrl ? null : previous);
      return;
    }
    let alive = true;
    call<QuickForgeBuildReceipt | null>('quickforge_build_report', { projectId: project.id })
      .then((value) => {
        if (alive) {
          setBuildReview(value ? { epoch: props.epoch, receipt: value } : null);
          setReceiptError('');
        }
      })
      .catch((e) => {
        if (alive) { setBuildReview(null); setReceiptError(String(e)); }
      });
    return () => {
      alive = false;
    };
  }, [project.id, props.epoch, props.activeJob]);
  async function includeShader(materialId:string,tagId:number){
    const source=materialOpen, basis=latestProject.current.quickForge;
    if(!source?.inspection||!source.project.source||source.inspection.sha256!==source.project.source.sha256)
      throw Error('Open the original texture source in Map library before importing.');
    const shader=resolveWorkshopShader(basis?.materials.find(m=>m.id===materialId)?.shaderPath??null,source,latestProject.current.nativeAssetImports);
    if(!basis||basis.native||studioRole==='viewer'||!shader||shader.id!==tagId)
      throw Error('Select the source shader again in an editable Workshop project.');
    const valid=beginAssetImport();
    const binding=await prepareAssetImport(latestProject.current,{class:'senv',path:shader.path,tagId,
      sourceProjectId:source.project.id,sourceSha256:source.inspection.sha256});
    if(!valid()||latestProject.current.quickForge!==basis)throw Error('Workshop changed during import. Select the shader again.');
    const next={...basis,materials:basis.materials.map(m=>m.id===materialId?{...m,shaderPath:binding.nativePath}:m)};
    if(edit({...attachAssetImport(latestProject.current,binding),quickForge:next},'Include source shader and dependencies')===false)
      throw Error('The shader could not be applied. Check project access and try again.');
  }
  const pickups=project.powerups??[];
  const pickup=selected.length===1?pickups.find(p=>'pickup:'+p.id===selected[0]):undefined;
  const pickupRows=pickups.filter(p=>matchesOutlinerSearch(outlinerQuery,'Power-ups',p.name));
  function selectPickup(id:string){
    if(!id){setSelected([]);setTab('properties');return}
    setBspMode(false);setNativeVolume(null);setNativeAiStart(null);setSurfaceSelection(null);
    setWorkshopSelected(null);setSelectedZone(null);setSelected(['pickup:'+id]);setTab('properties');
    setMode('translate');inspector.show('details');writeMapSession(project.id,'custom-powerup-selection',id);
  }
  function savePickups(items:CustomPowerup[],label:string){
    if(studioRole!==null||latestProject.current.powerups!==project.powerups){
      notify('Edit power-ups outside Live Studio on the current map revision.','error');return false;
    }
    const errors=validatePowerups(items);
    if(errors.length){notify(errors[0],'error');return false}
    return edit({...latestProject.current,powerups:items},label)!==false;
  }
  function movePickup(next:CustomPowerup){
    if(!pointInsideForgeRoom(doc,[next.position[0],next.position[1],next.position[2]+.1])){
      notify('Move the power-up inside the playable space.','error');return false;
    }
    return savePickups(pickups.map(p=>p.id===next.id?next:p),'Transform power-up');
  }
  function commit(next: QuickForgeDocument, description: string) {
    if (studioRole === 'viewer') {
      notify('This Live Studio participant is a viewer. Camera and selection remain available.', 'info');
      return false;
    }
    return edit({ ...latestProject.current, quickForge: next }, description)!==false;
  }
  function sculptAt(gx: number, gy: number, mode: TerrainTool) {
    if (!terrainTile) return;
    try {
      const geometry = mode==='paint'
        ? paintTerrain(doc.geometry,terrainTile.id,Math.min(gx,terrainTile.steps-1),Math.min(gy,terrainTile.steps-1),terrainRadius,paintId)
        : sculptJoinedTerrain(doc.geometry, terrainTile.id,
        Math.min(gx, terrainTile.steps), Math.min(gy, terrainTile.steps),
        terrainRadius, terrainStrength, mode);
      if (geometry !== doc.geometry && !commit({...doc, geometry}, `Terrain ${mode}`))return false;
      setSculptError('');
      return true;
    } catch (error) {
      setSculptError(String(error));
    }
  }
  async function bakeLighting(quality:'draft'|'final') {
    if(studioRole==='viewer')throw Error('Only the editing participant can bake native lighting.');
    if(!doc.skyPath)throw Error('Select an existing native sky tag before baking.');
    await props.onBakeLighting(project.id,{skyPath:doc.skyPath,environment:environmentValue(doc.environment),quality});
  }
  function selectMeshDiagnosticTriangle(triangles: number[]) {
    const triangle = triangles[0];
    if (!snapshot || !preflight.sameDocument || !Number.isSafeInteger(triangle)) return;
    const indexOffset = triangle * 3;
    const affected = snapshot.mesh.parts.find(
      (part) => indexOffset >= part.indexStart && indexOffset < part.indexStart + part.indexCount,
    );
    if (!affected) {
      notify(
        'This triangle has no corresponding editable source brush. Inspect the geometry diagnostic report.',
        'error',
      );
      return;
    }
    setSelected([affected.brushId]);
    setTab('properties');
    notify(
      `Selected source brush for diagnostic triangle ${triangle}. Fix its geometry and regenerate the preview before rerunning Tool.`,
    );
  }
  function cancelEncounterPlacement() {
    setEncounterPlacement(null);
    setEncounterMessage('');
    encounterPointer.current=null;
  }
  function selectEncounterStart(id:string,frameStart=true) {
    setNativeVolume(null);setNativeAiStart(null);setSurfaceSelection(null);
    setWorkshopSelected(null);setSelectedZone(null);setSelected([id]);
    setTab('encounters');setMode('translate');
    if(frameStart){setWrlFocus(false);setFrame(value=>value+1);}
  }
  function focusWorkshopBrush(id:string) {
    setWrlFocus(false);
    setWorkshopSelection({brushId:id});
    setBspMode(true);
    setWorkshopView(view=>view ? 'perspective' : null);
    setFrameBrush(value=>value+1);
  }
  const frameFromTree=useOutlinerFocus(project.id,'forge',activity.active,(kind,id)=>{
    if(kind==='brush'&&doc.workshop?.brushes.some(item=>item.id===id)){
      focusWorkshopBrush(id);return;
    }
    if(kind==='node'&&nodes.some(item=>item.value.id===id))select(id,false,false);
    else if(kind==='mesh'&&project.scene.some(item=>item.id===id&&item.assetId)){
      setWorkshopSelected(id);setSelected([]);setSelectedZone(null);
    }else if(kind==='zone'&&project.firefight?.spawnZones.some(item=>item.id===id)){
      setWorkshopSelected(null);setSelectedZone(id);setSelected([]);
    }else return;
    setBspMode(false);setCameraMode('orbit');setWrlFocus(false);setFrame(value=>value+1);
  });
  function select(id: string | null, additive: boolean, showPanel = true, range?: string[]) {
    if(performance.now()<nativeAiSelectionGuard.current)return;
    if(id)setNativeVolume(v=>v?.active?{...v,active:false}:v);if(id)setNativeAiStart(value=>value?.active?{...value,active:false}:value);
    setSurfaceSelection(null);
    setWorkshopSelected(null);
    setSelectedZone(null);
    setSelected((items) =>
      !id
        ? []
        : additive
          ? items.includes(id)
            ? items.filter((item) => item !== id)
            : [...items, id]
          : range ?? [id],
    );
    if (id) {
      const encounterPoint=id.startsWith('campaign:')||id.startsWith('campaignPatrol:')||id.startsWith('campaignFiring:');
      setTab(encounterPoint?'encounters':'properties');
      if (!additive && (showPanel||encounterPoint)) {
        const placement = doc.placements.find((value) => value.id === id);
        if (placement?.sourceProjectId && placement.tagId != null) openPlacementTag(id);
        else inspector.show('details');
      }
    }
  }
  useEffect(()=>{
    const base=encounterPlacement?.base;
    if(bspMode||studioRole==='viewer'||cameraMode!=='orbit'||!activity.active||
      (base?base!==doc:tab!=='encounters'||doc.gameMode!=='campaign'))cancelEncounterPlacement();
  },[bspMode,tab,doc,studioRole,cameraMode,activity.active,encounterPlacement?.base]);
  function changeNode(update: (node: ForgeNode) => ForgeNode, description: string) {
    try {
      return commit(
        mapForgeNodes(doc, (node) => (selected.includes(node.value.id) ? update(node) : node)),
        description,
      );
    } catch (e) {
      notify(String(e), 'error');
    }
  }
  function duplicate() {
    if(pickup){
      const copy=duplicatePowerup(pickup,gridSnap?snap||.5:.5);
      if(!pointInsideForgeRoom(doc,[copy.position[0],copy.position[1],copy.position[2]+.1]))copy.position=[...pickup.position];
      if(!savePickups([...pickups,copy],'Duplicate power-up'))return false;
      selectPickup(copy.id);return true;
    }
    let copy:ReturnType<typeof duplicateForgeNodes>;
    try{copy=duplicateForgeNodes(doc,selected);}
    catch(error){notify(String(error),'error');return false;}
    if (copy.ids.length) {
      commit(copy.document, `Duplicate ${copy.ids.length} QuickForge object(s)`);
      setSelected(copy.ids);
      return true;
    }
    return false;
  }
  const [surfaceRetry,setSurfaceRetry]=useState<SurfaceRetry>();
  const [pasteRequest,setPasteRequest]=useState<{clip:ForgeClipboard;destination:QuickForgeDocument;recovery?:PasteRecovery;saved?:{key:string;point:Vec3;material:string;zones?:VolumePrefab['zones'];override?:Map<string,string>}}>();
  useEffect(()=>{setPasteRequest(undefined);setSurfaceRetry(undefined);},[doc,project.id,activity.active,studioRole,bspMode]);
  function copySelection(){
    try{
      const count=copyForgeSelection(latestProject.current,selected);
      notify(count?count+' object(s) copied. Ctrl+V to paste. Ctrl+Shift+V to choose assets and materials.':'Select unlocked objects in QuickForge first.','info');
    }catch(error){notify(String(error),'error');}
  }
  function pasteSelection(choose=false){
    if(assetBusy||studioRole==='viewer')return;
    const copied=readForgeSelection();if(!copied){notify('Copy compatible QuickForge objects first (Ctrl+C).','info');return;}
    const rows=pasteMaterialOptions(project,copied);
    const assets=pastePlacementOptions(project,copied,false);
    const teamPlan=planTeamCopy(doc.objectives,copied.nodes);
    if(teamPlan.issue||teamPlan.flags.length||copied.wiring||(choose&&(teamPlan.count||rows.length||assets.length))||assets.some(a=>a.issue)||rows.some(row=>row.required)||doc.materials.length+rows.filter(row=>!row.same).length>64){
      setPasteRequest({clip:copied,destination:doc});
      return;
    }
    void commitPaste(copied);
  }
  async function commitPaste(copied:ForgeClipboard,choices?:Map<string,string>,assets?:Map<string,string>,wire=true,teams?:TeamCopy,waves?:WaveTargets){
    setPasteRequest(undefined);
    if(assetBusy||studioRole==='viewer'||!activity.active||latestProject.current.quickForge!==doc)return;
    setAssetBusy(true);
    const valid=beginAssetImport();
    try{const prepared=await prepareForgePaste(latestProject.current,copied,undefined,choices,assets,wire,teams,waves);if(!valid())return;
      const anchor=copiedCtfAnchor(copied.nodes);
      if(anchor){
        if(latestProject.current.quickForge!==doc)throw Error('The map changed. Paste the base again.');
        setCameraMode('orbit');setEncounterMessage('');
        setEncounterPlacement({base:doc,place:floor=>{
          if(latestProject.current.quickForge!==doc)return false;
          try{
            const nodes=positionCtfCopy(doc,anchor,prepared.nodes,floor);
            const pasted=applyForgePaste(latestProject.current,{...prepared,nodes},[0,0,0]);
            if(edit(pasted.project,'Place copied CTF formation')===false)return false;
            setSelected(pasted.ids);setWorkshopSelected(null);return true;
          }catch(error){setEncounterMessage(error instanceof Error?error.message:String(error));return false;}
        }});
        return;
      }
      const pasted=applyForgePaste(latestProject.current,prepared,hillCopyOffset(doc,prepared.nodes));edit(pasted.project,`Paste ${pasted.ids.length} QuickForge object(s)`);setSelected(pasted.ids);setWorkshopSelected(null);}
    catch(error){
      if(!valid())return;
      if(error instanceof PlacementImportError&&latestProject.current.quickForge===doc){
        setPasteRequest({clip:copied,destination:doc,recovery:{error,choices,assets:assets??new Map(),wire,teams,waves}});
      }else notify(String(error),'error');
    }finally{if(valid())setAssetBusy(false);}
  }
  function commitZoneEdit(base:Project,config:FirefightConfig,description:string){
    const change=updatePreparedSurvival(base,config);
    if(edit(change.project,description)===false)return false;
    if(change.warning)notify('Zones updated. Round script unchanged. '+change.warning,'info');
    return true;
  }
  function remove() {
    if(pickup){
      if(savePickups(pickups.filter(p=>p.id!==pickup.id),'Remove power-up'))selectPickup('');
      return;
    }
    if (selectedZone && project.firefight) {
      if(project.firefight.waves.some(w=>w.groups.some(g=>g.spawnZoneId===selectedZone))){
        notify('Reassign the groups using this zone in Firefight rules before deleting it.','error');
        return;
      }
      if(commitZoneEdit(project,{
        ...project.firefight,
        spawnZones:project.firefight.spawnZones.filter(zone=>zone.id!==selectedZone),
      },'Delete AI spawn zone'))setSelectedZone(null);
    } else if (mutableNodes.length) {
      try{
        if(commit(removeForgeNodes(doc,selected),`Delete ${mutableNodes.length} QuickForge object(s)`))setSelected([]);
      }catch(error){notify(String(error),'error');}
    }
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if(!activity.active)return;
      if (bspMode) return;
      if(event.key==='Escape'&&encounterPlacement){event.preventDefault();cancelEncounterPlacement();return;}
      if(event.key==='Escape'&&activeSculpt){event.preventDefault();setViewportSculpt(null);return;}
      if (
        (event.target as HTMLElement)?.closest(
          'input,textarea,select,[contenteditable="true"],[role="dialog"]',
        )
      )
        return;
      if (document.querySelector('canvas[data-gs-fly-active="true"]')) return;
      if (event.ctrlKey || event.metaKey) {
        if(event.key.toLowerCase()==='c'){event.preventDefault();copySelection();}
        if(event.key.toLowerCase()==='v'&&!assetBusy){event.preventDefault();pasteSelection(event.shiftKey);}
        if (event.key.toLowerCase() === 'd') {
          event.preventDefault();
          duplicate();
        }
        if (event.key.toLowerCase() === 'a') {
          event.preventDefault();
          setSelected(
            nodes.filter((node) => !node.value.locked && node.value.visible).map((node) => node.value.id),
          );
        }
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        remove();
      }
      if (event.key === 'Escape') {
        setNativeVolume(v=>v?.active?{...v,active:false}:v);
        setNativeAiStart(value=>value?.active?{...value,active:false}:value);
        setSelected([]);
        setSelectedZone(null);
      }
      if (cameraMode !== 'orbit') return;
      if (event.key.toLowerCase() === 'w') setMode('translate');
      if (event.key.toLowerCase() === 'e') setMode('rotate');
      if (
        event.key.toLowerCase() === 'r' &&
        (nativeVolume?.active || workshop || (mutableNodes.length === 1 && mutableNodes[0].type === 'brush'))
      )
        setMode('scale');
      if (event.key.toLowerCase() === 'f') {
        setWrlFocus(false);
        if(nativeVolume?.active)setNativeVolume({...nativeVolume,focus:Date.now()});else if(nativeAiStart?.active)setNativeAiStart({...nativeAiStart,focus:Date.now()});else setFrame((value) => value + 1);
      }
      if (event.key.toLowerCase() === 'g') setGridSnap((value) => !value);
      if (event.key.toLowerCase() === 'm') setMeshSnap((value) => !value);
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [activity.active,doc, selected, selectedZone, project.firefight, project.powerups, snap, gridSnap, cameraMode, bspMode, workshop,assetBusy,studioRole,nativeAiStart,nativeVolume,encounterPlacement,activeSculpt]);
  function nextHillCenter(): Vec3 {
    const occupied=hillAreas(doc.objectives).map(({polygon})=>({
      left:Math.min(...polygon.map(p=>p[0])),right:Math.max(...polygon.map(p=>p[0])),
      bottom:Math.min(...polygon.map(p=>p[1])),top:Math.max(...polygon.map(p=>p[1])),
    }));
    const source=doc.workshop;
    const sealed=doc.geometry.find(b=>b.kind==='room');
    const rooms=source?.brushes.filter(b=>b.role==='space')??[];
    const offsets=[0,5.5,-5.5];
    for(const room of rooms.length?rooms:[null]){
      const [cx,cy]=room?workshopPivot(room):sealed?.position??[0,0];
      const floor=room?Math.min(...room.vertices.map(v=>worldVertex(room,v)[2])):sealed?sealed.position[2]-sealed.dimensions[2]/2:0;
      for(const dy of offsets)for(const dx of offsets){
        const [x,y,z]=objectiveFloor([cx+dx,cy+dy,floor],gridSnap?snap:0);
        if(occupied.some(b=>x+2.5>=b.left&&x-2.5<=b.right&&y+2.5>=b.bottom&&y-2.5<=b.top))continue;
        if(!forgeAreaFits(doc,[x,y,z],2.5))continue;
        return [x,y,z];
      }
    }
    throw Error('No clear preset position. Drag Add four-corner hill onto an open area in the map.');
  }
  function addRaceLoop(rawPoint?:Vec3){
    if(!multiplayer||doc.native||studioRole==='viewer'||assetBusy||bspMode)return false;
    const space=doc.workshop?.brushes.find(b=>b.role==='space');
    const room=doc.geometry.find(b=>b.kind==='room');
    const [x,y]=space?workshopPivot(space):room?.position??[0,0];
    const floor=space?Math.min(...space.vertices.map(v=>worldVertex(space,v)[2])):room?room.position[2]-room.dimensions[2]/2:0;
    try{
      const {next,first}=placeRaceLoop(doc,objectiveFloor(rawPoint??[x,y,floor],gridSnap?snap:0));
      if(!commit(next,'Add Race loop'))return false;
      setSelected([first]);setTab('properties');setShowGameRoutes(true);
      notify('Move each checkpoint to shape the route. Add vehicle starts and check the driving path before racing.','info');
      return true;
    }catch(error){notify(String(error),'error');return false;}
  }
  function addPolygonHill(rawPoint?: Vec3) {
    const usageId = nextFreeUsageId(doc, 'hill');
    if (usageId === null || doc.objectives.length + 4 > 200) {
      notify('No free hill index or not enough Halo CE netgame flag slots (200 maximum).', 'error');
      return;
    }
    try {
      const center=rawPoint?objectiveFloor(rawPoint, gridSnap ? snap : 0):nextHillCenter();
      if(rawPoint&&!forgeAreaFits(doc,center,2.5))throw Error('The hill crosses a wall or solid. Choose a clear 5 × 5 area or place individual corners.');
      const markers = makeFourPointHill(raisedMarker(center), usageId, 2.5, 2.5);
      if(!commit({ ...doc, objectives: [...doc.objectives, ...markers] }, `Add polygonal King hill ${usageId}`))return false;
      setSelected([markers[0].id]);
      setTab('properties');
      notify(
        `Added hill ${usageId}: 4 convex-hull corner markers, 5×5 world units. Check the corners, then compile in Build & playtest.`,
      );
      return true;
    } catch (e) {
      notify(String(e), 'error');
    }
  }
  function addTeleportPair(rawPoint?: Vec3) {
    const channel = nextFreeTeleportChannel(doc);
    if (channel === null || doc.objectives.length + 2 > 200) {
      notify('No free teleporter channel (0–15) or netgame flag capacity.', 'error');
      return;
    }
    try {
      const [start,end] = teleportPlacement(doc,rawPoint?objectiveFloor(rawPoint, gridSnap ? snap : 0):undefined);
      const markers = makeTeleporterPair(raisedMarker(start), raisedMarker(end), channel);
      if(!commit(
        { ...doc, objectives: [...doc.objectives, ...markers] },
        `Add paired CE teleporter channel ${channel}`,
      ))return false;
      setSelected([markers[0].id]);
      setTab('properties');
      notify(
        `Created linked teleporter channel ${channel}. Move BOTH endpoints with XYZ handles; confirm terrain clearance in Halo.`,
      );
      return true;
    } catch (e) {
      notify(String(e), 'error');
    }
  }
  function enableAllGameStarts() {
    if (!doc.spawns.length) {
      notify('Add player starting markers first.', 'error');
      return;
    }
    commit(
      { ...doc, spawns: doc.spawns.map((s) => s.locked?s:({ ...s, gameModes: ['allGames'] })) },
      'Allow existing player starts for all five Halo CE modes',
    );
    notify(
      'Enabled all five modes for unlocked starts. Check team assignments and spawn clearance before playtesting.',
    );
  }
  function add(item: PaletteItem, rawPoint: Vec3 = [0, 0, 0],switchToCampaign=false) {
    if(item.type==='raceLoop')return addRaceLoop(rawPoint);
    const point = item.type==='objective'?objectiveFloor(rawPoint,gridSnap?snap:0):snapPoint(rawPoint, gridSnap ? snap : 0);
    if (item.type === 'brush' && doc.workshop) {
      if (item.kind === 'floor' && studioRole !== 'viewer' && !doc.native) {
        writeMapSession(project.id, 'bsp.dropSquare', point);
        setBspMode(true);
        return;
      }
      notify(
        'Use BSP Workshop to add or reshape volumes. Objects & gameplay places assets, starts and objectives on that geometry.',
        'error',
      );
      return;
    }
    if (item.type !== 'brush' && !pointInsideForgeRoom(doc, [point[0], point[1], point[2] + 0.1])) {
      notify(
        'Choose a surface inside the playable source space and outside solid volumes. No object was added.',
        'error',
      );
      return;
    }
    if(item.type==='powerup'){
      if(doc.native||!multiplayer||assetBusy||bspMode||studioRole!==null)return false;
      let next:CustomPowerup;
      try{next=placePowerup(pickups,item.choice,point);}
      catch(error){notify(String(error),'error');return false;}
      if(!savePickups([...pickups,next],'Place custom power-up'))return false;
      selectPickup(next.id);return true;
    }
    if(item.type==='spawner'){
      if(doc.native||assetBusy||studioRole==='viewer'||bspMode)return false;
      if(doc.gameMode!=='campaign'&&!switchToCampaign){setPendingSpawner({point,source:doc});return false;}
      try{
        const entries=doc.campaignEncounters??[];
        const {entry,point:start}=newEncounter(entries,stockEnemies[0][1],point,{direct:true,active:true});
        const campaignEncounters=checkedEncounters([...entries,{...entry,spawner:{group:crypto.randomUUID()}}]);
        if(!commit({...doc,gameMode:'campaign',campaignEncounters,startingProfile:doc.startingProfile??defaultNativePlayerProfile()},'Place AI spawner'))return false;
        selectEncounterStart(campaignStartId(entry.name,start.id),false);inspector.show('details');return true;
      }catch(problem){notify(String(problem),'error');return false;}
    }
    if(item.type==='ctfBase'){
      try{
        const base=placeCtfBase(doc,item.team,point);
        if(!commit(base.document,'Place CTF flag and team starts'))return false;
        setSelected(base.ids);setTab('properties');
        notify('Flag and four CTF starts placed. Select a flag to add more starts.','info');
        return true;
      }catch(error){notify(String(error),'error');return false;}
    }
    if (item.type === 'hillPolygon') {
      return addPolygonHill(rawPoint);
    }
    if (item.type === 'teleportPair') {
      return addTeleportPair(rawPoint);
    }
    let next = structuredClone(doc),
      id = '';
    if (item.type === 'trigger') {
      if ((doc.logic?.triggers.length ?? 0) >= 64) {
        notify('This map already has 64 trigger volumes.', 'error');
        return;
      }
      const added=addLogicTrigger(doc,[point[0],point[1],point[2]+1.5]);
      next=added.document;
      id=added.id;
    }
    if (item.type === 'brush') {
      if (doc.geometry.length >= 256) {
        notify('QuickForge currently supports at most 256 brushes.', 'error');
        return;
      }
      let brush = createBrush(
        item.kind,
        point,
        item.kind === 'terrain' && doc.materials.some((m) => m.id === 'grass')
          ? 'grass'
          : (doc.materials[0]?.id ?? 'default'),
      );
      if (meshSnap) {
        try {
          const hit = snapBrushToAuthoredMesh(brush, doc.geometry);
          if (hit) {
            brush = { ...brush, position: hit.position };
            notify(
              `Snapped ${hit.kind === 'cave-rim' ? 'matching tunnel rims' : hit.kind === 'terrain-edge' ? 'matching terrain heightfield edges' : 'brush faces'} to authored source geometry. Game collision is not compiled.`,
            );
          }
        } catch (error) {
          notify(`Mesh snap skipped: ${String(error)}`, 'error');
        }
      }
      next.geometry.push(brush);
      id = brush.id;
    }
    if (item.type === 'spawn') {
      const start=forgePlayerStart(doc.gameMode,doc.spawns.length,point);
      id=start.id;
      next.spawns.push(start);
    }
    if (item.type === 'objective') {
      if (doc.objectives.length >= 200) {
        notify('Classic Halo CE supports at most 200 netgame flags.', 'error');
        return;
      }
      if (
        item.kind === 'raceVehicle' &&
        doc.objectives.filter((o) => o.kind === 'raceVehicle').length >= 16
      ) {
        notify('Halo CE allows at most 16 Race vehicle spawn markers.', 'error');
        return;
      }
      const orphanEntry = doc.objectives.find(
        (o) =>
          o.kind === 'teleportFrom' &&
          !doc.objectives.some((x) => x.kind === 'teleportTo' && netgameUsageId(x) === netgameUsageId(o)),
      );
      const orphanExit = doc.objectives.find(
        (o) =>
          o.kind === 'teleportTo' &&
          !doc.objectives.some((x) => x.kind === 'teleportFrom' && netgameUsageId(x) === netgameUsageId(o)),
      );
      const nextId =
        item.kind === 'raceCheckpoint'
          ? nextFreeRaceCheckpointId(doc)
          : item.kind === 'raceVehicle'
            ? 0
            : item.kind === 'teleportFrom'
              ? orphanExit
                ? netgameUsageId(orphanExit)
                : nextFreeTeleportChannel(doc)
              : item.kind === 'teleportTo'
                ? orphanEntry
                  ? netgameUsageId(orphanEntry)
                  : nextFreeTeleportChannel(doc)
                : nextFreeUsageId(doc, item.kind);
      if (nextId === null || nextId > (item.kind === 'raceCheckpoint' ? 31 : 15)) {
        notify(
          `There is no free valid ${item.kind} usage ID. Edit or remove an existing marker first.`,
          'error',
        );
        return;
      }
      id = crypto.randomUUID();
      next.objectives.push({
        id,
        name: `${item.kind} ${doc.objectives.length + 1}`,
        kind: item.kind,
        position: [point[0], point[1], point[2] + 0.1],
        facing: 0,
        team: item.kind === 'raceCheckpoint' ? -1 : nextId,
        sequence: item.kind === 'raceCheckpoint' ? nextId : 0,
        visible: true,
        locked: false,
      });
    }
    if (item.type === 'asset') {
      const asset = assets.find((a) => a.key === item.key);
      if (!asset) {
        notify('This asset source is no longer selected. Choose it in the palette again.', 'error');
        return;
      }
      const placement = placeAsset(asset, [point[0], point[1], point[2] + 0.1]);
      next.placements.push(placement);
      id = placement.id;
    }
    if (item.type === 'zone') {
      if (!project.firefight) {
        notify('Create Firefight rules from an imported actor source first.');
        setTab('firefight');
        return;
      }
      if(project.firefight.spawnZones.length>=64){notify('Remove a zone first. A survival plan supports 64 zones.','error');return;}
      id = crypto.randomUUID();
      if(!commitZoneEdit(project,{
        ...project.firefight,
        spawnZones:[...project.firefight.spawnZones,{id,position:[point[0],point[1],point[2]+0.1],radius:2,enabled:true}],
      },'Place AI spawn zone'))return;
      setSelectedZone(id);
      setSelected([]);
      setTab('firefight');
      return true;
    }
    if(!commit(next, `Place ${item.type === 'brush' ? brushNames[item.kind] : item.type}`))return false;
    setSelected([id]);
    setSelectedZone(null);
    setTab('properties');
    if(item.type==='trigger'||item.type==='asset')inspector.show('details');
    return true;
  }
  const xrEditable=activity.active&&props.immersiveWritable!==false&&studioRole!=='viewer'&&!bspMode&&cameraMode==='orbit';
  useEffect(()=>{
    if(!xrEditable&&(xrActive||xrOpening))void xrControl?.stop().catch(error=>notify(String(error),'error'));
  },[xrEditable,xrActive,xrOpening,xrControl,notify]);
  const multiplayer=!['campaign','firefight','zombie'].includes(doc.gameMode);
  const [savedChoice,setPickupChoice]=useMapState(project.id,'powerup.shelf.choice','camouflage');
  const choice=savedChoice.startsWith('copy:')&&!pickups.some(p=>p.id===savedChoice.slice(5))?'camouflage':savedChoice;
  const pickupItem:PaletteItem={type:'powerup',choice};
  const pickupDisabled=studioRole!==null||assetBusy||pickups.length>=64||library?.busy;
  const pickupTool=!doc.native&&multiplayer&&!bspMode&&<span style={{display:'inline-flex',alignItems:'center',gap:3,maxWidth:'100%'}}>
    <button type="button" disabled={pickupDisabled} {...draggable(pickupItem)}
      title={pickups.length>=64?'This map has the maximum of 64 custom pickups.':'Choose an effect or copy a pickup, then drag Power-up onto a floor. Edit the diamond in the Inspector.'}
      onClick={()=>pointerDrop.current(pickupItem,viewPoint()??null)}><Box size={15}/>Power-up</button>
    <select aria-label="Power-up to place" value={choice} disabled={pickupDisabled}
      style={{width:'16ch',minWidth:0}} onChange={e=>setPickupChoice(e.target.value)}>
      <optgroup label="New effect">{POWERUP_EFFECTS.map(e=><option key={e.value} value={e.value}>{e.label}</option>)}</optgroup>
      {!!pickups.length&&<optgroup label="Copy from this map">{pickups.map((p,i)=>
        <option key={p.id} value={'copy:'+p.id}>{i+1} · {p.name}</option>)}</optgroup>}
    </select>
  </span>;
  const vrCanPlay=!!props.onImmersivePlaytest&&['campaign','firefight','zombie'].includes(doc.gameMode);
  const vrCampaign=doc.gameMode==='campaign'&&!doc.native&&!encounterPlacement;
  const actors=new Map<string,string>(stockEnemies.map(([name,path])=>[path,name]));
  for(const binding of project.nativeAssetImports??[])if(binding.tagClass==='actv'&&!actors.has(binding.nativePath))
    actors.set(binding.nativePath,binding.nativePath.split(/[\\/]/).pop()||binding.nativePath);
  const workshopShapes: readonly [WorkshopPrimitive,string][] = [
    ['room','Room'], ['ramp','Ramp'], ['archedTunnel','Arched tunnel'], ['cavern','Cavern'], ['boxCut','Cut opening'],
  ];
  const vrPalette: {key:string; workshopShape?:WorkshopPrimitive; item?:PaletteItem; name:string; group:string; floorOnly?:boolean; actor?:string; squad?:string}[]=[
    ...(!doc.workshop?(Object.entries(brushNames) as [BrushKind,string][]).filter(([kind])=>kind!=='room')
      .map(([kind,name])=>({key:'brush:'+kind,item:{type:'brush',kind} as const,name,group:'Geometry'})):[]),
    ...(doc.workshop?workshopShapes.map(([workshopShape,name])=>({key:'bsp:'+workshopShape,workshopShape,name,group:'BSP shapes'})):[]),
    {key:'start',item:{type:'spawn'},name:'Player start',group:'Gameplay'},
    {key:'trigger',item:{type:'trigger'},name:'Trigger volume',group:'Gameplay'},
    ...(project.firefight?[{key:'zone',item:{type:'zone'} as const,name:'AI spawn zone',group:'Gameplay'}]:[]),
    ...(multiplayer?[
      ...(!doc.native?['Red','Blue'].map((label,team)=>({key:'ctfBase:'+team,item:{type:'ctfBase',team} as const,name:label+' CTF base',group:'Objectives',floorOnly:true})):[]),
      ...(!doc.native&&!doc.objectives.some(o=>o.kind==='raceCheckpoint')?[{key:'raceLoop',item:{type:'raceLoop'} as const,name:'Race loop',group:'Objectives',floorOnly:true}]:[]),
      {key:'hillPolygon',item:{type:'hillPolygon'} as const,name:'Four-corner hill',group:'Objectives'},
      {key:'teleportPair',item:{type:'teleportPair'} as const,name:'Teleporter pair',group:'Objectives'},
    ]:[]),
    ...(multiplayer?objectiveItems.map(([kind,name])=>({
      key:'objective:'+kind,item:{type:'objective',kind} as const,name,group:'Objectives',
    })):[]),
    ...(vrCampaign?[...actors].map(([actor,name])=>({key:'actor:'+actor,actor,name,group:'AI · active at start',floorOnly:true})):[]),
    ...(vrCampaign?(doc.campaignEncounters??[]).map(({name})=>({key:'squad:'+name,squad:name,name,group:'Add to squad',floorOnly:true})):[]),
    ...(library?xrLibrary:assets.map(asset=>({key:'asset:'+asset.key,item:{type:'asset',key:asset.key} as const,name:asset.name,group:'Models'}))),
  ];
  const xrWriter=useRef(xrEditable);
  xrWriter.current=xrEditable;
  const workshopWriter=useRef(false);
  workshopWriter.current=activity.active&&studioRole!=='viewer'&&bspMode&&!assetBusy&&!props.activeJob;
  async function changeCampaignMission(change:(input:Project)=>Promise<Project>,description:string,prepare=false,workshop=false) {
    const writer=workshop?workshopWriter:xrWriter;
    const input=latestProject.current;
    if(!writer.current||assetBusy||props.activeJob)throw Error('Finish the current edit or build first.');
    const release=beginProjectMutation(input.id);
    let saveFailure:Error|undefined;
    try{
      const candidate=await change(input);
      if(!assetAlive.current||!writer.current||latestProject.current!==input)
        throw Error('The map changed. Review the mission again.');
      if(candidate!==input&&edit(candidate,description)===false)throw Error('This window can no longer edit the map.');
      if(prepare){setNextActivation('source');setMissionIntro('source');}
    }catch(error){
      saveFailure=Error('Save stopped because the mission change could not be applied. Check the objective and try again.');
      throw error;
    }finally{release(saveFailure);}
  }
  const vrNode=chosen.length===1&&!chosen[0].value.locked?chosen[0]:undefined;
  const vrPickup=vrNode?.type==='placement'?pickupModeFilter(doc,vrNode.value):null;
  const missionEnds=missionEnding(project.studio?.missions??[]);
  const campaignMission=doc.gameMode==='campaign'&&!doc.native&&['mccSteam','haloCustomEdition','chupathingyCe'].includes(doc.runtimeId)?{
    objectives:project.studio?.missions??[],hasEnding:!!missionEnds,
    loadout:!doc.startingProfile&&doc.logic?.manualSource==null?()=>{
      if(xrEditable)commit({...doc,startingProfile:defaultNativePlayerProfile()},'Use campaign starting loadout');
    }:undefined,
    add:vrNode?.type==='trigger'?(finish:boolean)=>changeCampaignMission(input=>addCampaignArrival(input,vrNode.value.id,finish,
      missionActivation,missionIntro==='source'?undefined:missionIntro==='enabled'),'Add campaign arrival'):undefined,
    move:(id:string,direction:-1|1)=>changeCampaignMission(input=>reorderCampaignMission(input,id,direction),'Reorder mission objective'),
    prepare:()=>changeCampaignMission(input=>attachNativeCampaignMission(input,missionActivation,
      missionIntro==='source'?undefined:missionIntro==='enabled'),'Prepare native campaign mission source',true),
  }:undefined;
  const selectedArrival=vrNode?.type==='trigger'&&vrNode.value.nativeName
    ?campaignMission?.objectives.find(beat=>beat.triggerRef===vrNode.value.nativeName):undefined;
  const [addingArrival,setAddingArrival]=useState(false);
  async function addArrival(finish:boolean) {
    if(!campaignMission?.add||addingArrival)return;
    setAddingArrival(true);
    try {await campaignMission.add(finish);}
    catch(error){notify(error instanceof Error?error.message:String(error),'error');}
    finally {setAddingArrival(false);}
  }
  const pickupIssue=!multiplayer&&pickups.length?'Custom power-ups require multiplayer. Switch modes or remove them in the Outliner.':'';
  const sourceBlocked=exporting||!!props.activeJob||!preflight.ready||scenarioRiskErrors||netgameBlocked;
  const ceReview=activeBuildTarget&&['haloCustomEdition','chupathingyCe'].includes(buildRuntime)&&!activeBuildTarget.ceCompatibleTagset
    ?'Review the Custom Edition source tags for '+activeBuildTarget.name+' before building.':'';
  const buildBlocked=!!ceReview||!!pickupIssue||sourceBlocked;
  function showCeReview(){
    setExpandedBuild(true);
    requestAnimationFrame(()=>{
      const panel=buildPanel.current?.querySelector<HTMLDetailsElement>('.gs-build-targets');
      if(!panel)return;
      panel.open=true;
      const check=panel.querySelector<HTMLInputElement>('.build-target-profile[data-active="true"] .build-target-check input');
      check?.focus();
      check?.scrollIntoView({block:'center'});
    });
  }
  const vrSquad=vrCampaign&&vrNode?.type==='campaignStart'
    ?doc.campaignEncounters?.find(row=>row.name===vrNode.value.encounterName):undefined;
  const vrDims=vrNode&&(vrNode.type==='brush'||vrNode.type==='trigger')?vrNode.value.dimensions:undefined;

  function draggable(item: PaletteItem) {
    return {
      draggable: false,
      onPointerDown: (event: React.PointerEvent) => {
        if (event.button !== 0 || event.pointerType === 'touch') return;
        cancelledPointer.current = null;
        pointerDrag.current = {
          item,
          x: event.clientX,
          y: event.clientY,
          pointerId: event.pointerId,
          moved: false,
        };
      },
      onClickCapture: (event: React.MouseEvent) => {
        if (Date.now() < suppressPaletteClick.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      onDragStart: (event: React.DragEvent) => {
        event.preventDefault();
      },
      onDragEnd: () => {
        setDragging(null);
        setGhost(null);
      },
    };
  }
  function frameToolErrors() {
    setWrlVisible(true);
    setWrlFocus(true);
    if(bspMode){
      setWorkshopView(view=>view ? 'perspective' : null);
      setFrameBrush(value=>value+1);
    }
    setFrame(value=>value+1);
  }
  function showToolGeometry(raw:string,centimetres:boolean,jobId:string|null=null) {
    const overlay=parseHaloWrl(raw,centimetres);
    if(!overlay.faces.length&&!overlay.segments.length)throw Error('No supported error edges or faces in this file.');
    setWrlCentimetres(centimetres);
    setWrlSource(raw);
    setWrlJobId(jobId);
    setWrlLoadedSourceHash(preflight.sameDocument && report ? report.sourceSha256 : null);
    frameToolErrors();
    setDiagnosticError('');
  }
  async function loadWrl(file: File) {
    if (!/\.wrl$/i.test(file.name) || file.size === 0 || file.size > 2 * 1024 * 1024) {
      setDiagnosticError('Select a local .wrl Halo Tool file under 2 MiB.');
      return;
    }
    try {
      const expectedDocument = doc;
      const raw = await file.text();
      if (latestProject.current.quickForge !== expectedDocument)
        throw new Error(
          'Editor geometry changed during WRL import; reselect the diagnostic after your edit.',
        );
      showToolGeometry(raw,wrlCentimetres);
      notify(
        'Loaded local Halo Tool error geometry as a read-only overlay; it is not source geometry or compiled collision.',
      );
    } catch (e) {
      setDiagnosticError(`WRL rejected: ${String(e)}`);
    }
  }
  async function loadToolLog(file: File) {
    if (file.size === 0 || file.size > 512 * 1024 || !/\.(txt|log)$/i.test(file.name)) {
      setDiagnosticError('Select a .txt or .log Halo Tool report under 512 KiB.');
      return;
    }
    try {
      const expectedDocument = doc;
      const raw = await file.text();
      if (latestProject.current.quickForge !== expectedDocument)
        throw new Error(
          'Source geometry changed during Tool log import; select the log after the current edit completes.',
        );
      const result = analyzeHaloToolLog(raw);
      setToolLog(result);
      setToolLogLoadedSourceHash(preflight.sameDocument && report ? report.sourceSha256 : null);
      setDiagnosticError('');
    } catch (e) {
      setDiagnosticError(`Tool log rejected: ${String(e)}`);
    }
  }
  const hillTool=useRef<HTMLButtonElement>(null);
  const areaTool=useRef<HTMLButtonElement>(null);
  const [modeViewport,setModeViewport]=useMapState<'firefight'|'extraction'|'encounters'|'properties'|'areas'|'hills'|null>(project.id,'creator.modeViewport',null);
  useEffect(()=>{
    if(!activity.active||!modeViewport)return;
    if(modeViewport==='hills'){
      setBspMode(false);
      setCameraMode('orbit');
      setTab('palette');
      inspector.show('details');
      requestAnimationFrame(()=>hillTool.current?.focus());
    }else if(modeViewport==='areas'){
      setBspMode(false);
      setCameraMode('orbit');
      revealPanel('asset-library');
      requestAnimationFrame(()=>areaTool.current?.focus());
    }else if(modeViewport==='firefight'||modeViewport==='encounters'||modeViewport==='properties'){
      setBspMode(false);
      setCameraMode('orbit');
      setTab(modeViewport);
      inspector.show('details');
    }
    setModeViewport(null);
  },[activity.active,modeViewport,revealPanel,setModeViewport,setBspMode,setCameraMode,setTab]);
  useWorkspaceFileActions('geometry:'+project.id,[{id:'export-jms',label:'Export native JMS sources…',hint:'Validated source export; the native compiler still creates the playable cache.',disabled:exporting||!!props.activeJob||!preflight.ready||scenarioRiskErrors||netgameBlocked,run:()=>void exportSources()}]);
  async function exportSources() {
    if (!preflight.ready) {
      setExpandedBuild(true);
      setBuildError(`Source preflight blocked export: ${preflight.blockers.join(' | ')}`);
      return;
    }
    if (netgameBlocked) {
      setExpandedBuild(true);
      setBuildError(
        `Unsafe netgame flag data: ${netgameIssues
          .filter((i) => i.severity === 'error')
          .map((i) => i.message)
          .join(' | ')}`,
      );
      return;
    }
    const expectedDoc = doc;
    setExporting(true);
    setBuildError('');
    setExpandedBuild(true);
    try {
      await props.onSave();
      if (latestProject.current.quickForge !== expectedDoc)
        throw new Error('QuickForge changed while saving; rerun preflight before exporting.');
      const exported = await call<QuickForgeBuildReceipt>('quickforge_export', { projectId: project.id, expectedProject: project });
      setBuildReview({ epoch: props.epoch, receipt: exported });
    } catch (e) {
      setBuildError(String(e));
    } finally {
      setExporting(false);
    }
  }
  const filteredAssets = assets.filter(
    (asset) =>
      (!referenceFilter || referenceFilter.has(asset.tagId)) &&
      (category === 'all' || asset.class === category) &&
      `${asset.name} ${asset.path} ${asset.class}`.toLowerCase().includes(query.toLowerCase()),
  );
  const projectLogs = props.logs.filter((log) => log.projectId === project.id),
    lastLog = projectLogs.at(-1);
  const staleReceipt =
    !!buildReview &&
    (props.dirty ||
      buildReview.epoch !== props.epoch ||
      buildReview.receipt.current === false ||
      // The native review checks the saved project and output together. Compiler
      // preparation can change the source hash without changing the saved project.
      (buildReview.receipt.current !== true &&
        !!buildReview.receipt.sources &&
        !!report &&
        (buildReview.receipt.sourceDocumentSha256 ?? buildReview.receipt.sources.sourceSha256) !== report.sourceSha256));
  const retainedId = !props.dirty && buildReview?.epoch===props.epoch && receipt?.projectId===project.id
    ? receipt.retainedBuildId : undefined;
  const attemptProblem = !props.activeJob && receipt?.projectId===project.id && buildReview?.epoch===props.epoch &&
    (receipt.status==='failed'||receipt.status==='blocked'||receipt.status==='cancelled') ? receipt : null;
  const playableId = retainedId ?? (receipt?.status==='validated' && !staleReceipt ? receipt.build?.id : undefined);
  const [lastLighting,setLastLighting]=useState<{buildId:string;key:string;message:string}>();
  const [gpuBuild,setGpuBuild]=useState<string>();
  const [lightingRenderer,setLightingRenderer]=useState<import('three').WebGLRenderer|null>(null);
  const lightingId=native&&!props.activeJob&&!props.dirty&&!staleReceipt&&!project.source&&studioRole!=='viewer'&&
    receipt?.status==='validated'?playableId:undefined;
  const showLighting=!!lightingId&&gpuBuild===lightingId&&expandedBuild;
  const buriedPlacement = report?.issues.find(issue=>issue.code==='PICKUP_INSIDE_SOLID'||issue.code==='DEVICE_INSIDE_SOLID');
  function focusBlockedPlacement(id?:string){
    if(!id||!doc.placements.some(p=>p.id===id))return;
    select(id,false,false);
    setBspMode(false);setCameraMode('orbit');setWrlFocus(false);
    setMode('translate');setFrame(value=>value+1);
    inspector.show('details');setExpandedBuild(false);
  }
  const showBuildContent = expandedBuild || !!geometryError || !!buildError || !!receiptError;
  const showStructureErrors = receipt?.structureWrl && (
    <button type="button" className="small-button" disabled={!structureMatches}
      onClick={() => {
        if (!structureMatches || !receipt.structureWrl) return;
        try { showToolGeometry(receipt.structureWrl, true, receipt.jobId); }
        catch (error) { setDiagnosticError(String(error)); setExpandedBuild(true); }
      }}>Show last build errors in viewport</button>
  );
  const editableGeometryCurrent = !!snapshot && forgeGeometryKey(snapshot.document) === forgeGeometryKey(doc);
  const canSnapSelection = studioRole !== 'viewer' && props.immersiveWritable !== false &&
    editableGeometryCurrent && cameraMode === 'orbit' && !xrActive && !activeSculpt &&
    !bspMode && !encounterPlacement && !assetBusy && !nativeAiStart?.active;
  const sourceSurface = editableGeometryCurrent ? workshopSurfaceSelection(doc.workshop, surfaceSelection) : null;
  const sourceBrush = doc.workshop?.brushes.find(b => b.id === sourceSurface?.brushId);
  const pickedFace = sourceBrush?.faces.find(face => face.id === sourceSurface?.faceId);
  const pickedMaterial = pickedFace && doc.materials.find(material => material.id === pickedFace.materialId);
  const pickedShader = pickedMaterial && resolveWorkshopShader(pickedMaterial.shaderPath, materialOpen, project.nativeAssetImports);
  const partVertices = sourceBrush && pickedFace && sourceSurface
    ? nearestWorkshopPart(sourceBrush, pickedFace, surfaceMode,
        surfaceSelection?.point ?? worldVertex(sourceBrush, sourceBrush.vertices[pickedFace.vertices[0]]))
    : undefined;
  function workshopWithBrush(brush: BspBrush): QuickForgeDocument {
    const source = doc.workshop!;
    return {...doc, workshop:updateWorkshopVolume(source,brush)};
  }
  function finishSavedDrop(assets?:Map<string,string>,wire=false,teams?:TeamCopy,waves?:WaveTargets,zones?:ZoneDrop){
    const request=pasteRequest?.saved;
    setPasteRequest(undefined);
    if(!request||!activity.active||latestProject.current.quickForge!==doc)return;
    void placeSavedVolume(request.key,request.point,request.material,assets?{assets,wire,teams,waves,zones}:null,request.override).then(brushId=>{
      if(!brushId||!assetAlive.current)return;
      if(bspMode)setWorkshopSelection({brushId});else setSurfaceSelection({brushId});
    });
  }
  async function placeSavedVolume(key:string,point:Vec3,material:string,items?:SavedItems|null,override?:Map<string,string>){
    if(!doc.workshop||doc.native||studioRole==='viewer'||surfaceEditing.current||bspBusy||assetBusy)return;
    const source=construction.prefabs.find(p=>'prefab:'+p.id===key);
    if(!source){notify('This saved volume is no longer available.','error');return;}
    if((source.items||source.zones)&&items===undefined){
      try{if(source.items)validateVolumeItems(source.items);}
      catch(error){notify(String(error),'error');return;}
      let zones=source.zones;
      try{if(zones)validateVolumeZones(zones);}
      catch(error){zones=undefined;notify(String(error),'error');}
      const clip:ForgeClipboard=source.items??{version:1,sourceProjectId:project.id,runtimeId:doc.runtimeId,nodes:[],materials:[],nativeImports:[]};
      setPasteRequest({clip,destination:doc,saved:{key,point,material,zones,override}});
      return;
    }
    surfaceEditing.current=true;
    setSurfaceBusy(true);
    const release=beginProjectMutation(project.id);
    let failure:Error|undefined;
    try{
      const plan=override?{...construction,replacements:{prefabId:source.id,materials:override}}:construction;
      const placed=await prepareSavedVolume(latestProject.current,source,point,material,plan,items??undefined);
      if(!assetAlive.current||latestProject.current.quickForge!==doc)throw Error('The map changed while loading the set. Drop it again.');
      await validateWorkshopEdit(placed.document,items?'Place saved set with items':'Place saved volume',placed.bindings,placed.survival);
      rememberPlacedSet(placed.document,placed.brushId,placed.itemIds,placed.zoneIds);
      return placed.brushId;
    }catch(error){
      failure=new Error('The saved volume could not be placed.');
      if(error instanceof PlacementImportError&&source.items&&items&&assetAlive.current&&latestProject.current.quickForge===doc){
        setPasteRequest({clip:source.items,destination:doc,saved:{key,point,material,override,zones:items.zones?source.zones:undefined},recovery:{...items,error}});
      }else if(error instanceof SavedSurfaceError&&assetAlive.current&&latestProject.current.quickForge===doc&&
          error.ids.every(id=>source.materials.some(m=>m.id===id&&!m.name.startsWith('+'))&&!source.portals?.some(p=>p.materialId===id))){
        setSurfaceRetry({
          source,destination:doc,message:error.message,ids:error.ids,canRetry:error.canRetry,
          choices:override??new Map(construction.replacements?.prefabId===source.id?construction.replacements.materials:undefined),
          retry:choices=>{
            setSurfaceRetry(undefined);
            if(!assetAlive.current||latestProject.current.quickForge!==doc)return;
            void placeSavedVolume(key,point,material,items,choices).then(brushId=>{
              if(!brushId||!assetAlive.current)return;
              if(bspMode)setWorkshopSelection({brushId});else setSurfaceSelection({brushId});
            });
          },
        });
      }else notify(String(error),'error');
    }finally{release(failure);surfaceEditing.current=false;setSurfaceBusy(false);}
  }
  async function validateWorkshopEdit(candidate:QuickForgeDocument,description:string,bindings:import('../types').NativeAssetImport[]=[],survival?:FirefightConfig){
    const result=await call<GeometryReport>('quickforge_validate',{document:candidate});
    if(!assetAlive.current||latestProject.current.quickForge!==doc)
      throw Error('The map changed during validation. Select the geometry again.');
    if((survival||candidate.logic?.rules.some(r=>r.event.kind==='waveCleared'||r.event.kind==='survivalEnded'))&&project.firefight!==latestProject.current.firefight)
      throw Error('The wave plan changed during placement. Review the destination waves and try again.');
    const blockers=result.issues.filter(blocksWorkshopEdit);
    if(blockers.length)throw Error(blockers.map(issue=>issue.message).join('\n'));
    const target=bindings.reduce(attachAssetImport,latestProject.current);
    const next={...target,quickForge:candidate};
    if(studioRole==='viewer'||(survival?!commitZoneEdit(next,survival,description):edit(next,description)===false))
      throw Error('The current window can no longer edit the map.');
  }
  async function applyWorkshopSource(candidate: QuickForgeDocument, description: string, survival?:FirefightConfig) {
    if (!doc.workshop || surfaceEditing.current || bspBusy || studioRole === 'viewer') return false;
    surfaceEditing.current = true;
    setSurfaceBusy(true);
    const release = beginProjectMutation(project.id);
    let failure: Error | undefined;
    try {
      await validateWorkshopEdit(candidate,description,[],survival);
      return true;
    } catch (error) {
      failure = new Error('The BSP edit could not be saved.');
      notify(String(error), 'error');
      return false;
    } finally {
      release(failure);
      surfaceEditing.current = false;
      setSurfaceBusy(false);
    }
  }
  async function moveSurface(brush: BspBrush) {
    if (!doc.workshop) return false;
    let candidate: QuickForgeDocument;
    try { candidate = workshopWithBrush(brush); }
    catch (error) { notify(String(error), 'error'); return false; }
    if (!await applyWorkshopSource(candidate, 'Move BSP ' + surfaceMode)) return false;
    if (sourceBrush && partVertices) {
      const before = workshopPivot(sourceBrush, partVertices);
      const after = workshopPivot(brush, partVertices);
      const faceId = workshopPartFace(brush, partVertices, pickedFace?.id);
      setSurfaceSelection(current => current === surfaceSelection && current
        ? {...current, faceId, point:current.point?.map((value, axis) => value + after[axis] - before[axis]) as Vec3 | undefined}
        : current);
    }
    return true;
  }
  function pickWorkshopInVr(selection: WorkshopSelection | undefined, point: Vec3) {
    if (!xrEditable || !editableGeometryCurrent || !selection?.faceId ||
        !workshopSurfaceSelection(doc.workshop,selection)) return false;
    setSelected([]);
    setSurfaceSelection({...selection,point});
    return true;
  }
  const vrWorkshopBrush = !vrNode ? sourceBrush ?? doc.workshop?.brushes.find(brush=>brush.id===surfaceSelection?.brushId) : undefined;
  const vrWorkshopAnchor = vrWorkshopBrush && partVertices ? workshopPivot(vrWorkshopBrush,partVertices) : null;
  async function addPortalInVr() {
    if (!xrEditable || !vrWorkshopBrush || !pickedFace || surfaceMode!=='face') return false;
    const section = workshopPortalSection(vrWorkshopBrush,pickedFace.id,0.5);
    return applyWorkshopSource(addWorkshopPortal(doc,section,{brushId:vrWorkshopBrush.id,faceId:pickedFace.id,fraction:0.5}),'Place fitted passage portal');
  }
  function editSurface(tool: BspTool) {
    const selection = workshopSurfaceSelection(doc.workshop, surfaceSelection);
    if (!selection || !editableGeometryCurrent) return;
    writeMapSession(project.id, 'bsp.selection', {...selection, vertices: tool === 'face' ? selection.vertices : undefined});
    writeMapSession(project.id, 'bsp.tool', tool);
    setBspMode(true);
  }
  const caveBusy = bspBusy || assetBusy || surfaceBusy || library?.busy || exporting || !!props.activeJob;
  const caveReadOnly = caveBusy || studioRole === 'viewer' || !!doc.native || !!doc.workshop;
  const selectedCave = chosen.length === 1 && chosen[0].type === 'brush' && chosen[0].value.kind === 'caveTunnel'
    ? chosen[0].value : null;
  function snapCaveButton(proposal: CaveSeamSnap, index: number) {
    const moving = doc.geometry.find(b => b.id === proposal.movingBrushId);
    const target = doc.geometry.find(b => b.id === proposal.targetBrushId);
    return (
      <button
        key={`${proposal.movingBrushId}-${proposal.targetBrushId}-${index}`}
        type="button"
        className="small-button"
        title={`Move ${moving?.name} to meet ${target?.name}. The other tunnel stays in place.`}
        disabled={caveReadOnly || !moving?.visible || moving.locked || !target?.visible}
        onClick={() => {
          try {
            const next = applyCaveSeamSnap(doc, proposal);
            if (!commit(next, `Snap tunnel ${proposal.movingBrushId} to exact source rim`)) return;
            setSelected([proposal.movingBrushId]);
            setTab('properties');
            notify('Tunnel ends aligned. Build the map to check collision.');
          } catch (e) {
            notify(`Could not align tunnel ends: ${String(e)}`, 'error');
          }
        }}
      >
        Align tunnel ends · {proposal.distance.toFixed(3)} units
      </button>
    );
  }
  const caveConversion = !doc.workshop && (
    <button type="button" disabled={caveBusy}
      onClick={() => { setExpandedBuild(false); setBspMode(true); }}>
      Review cave conversion in BSP Workshop
    </button>
  );
  const caveControls = selectedCave && <>
    {caveSafety.result?.corrections.filter(p =>
      p.movingBrushId === selectedCave.id || p.targetBrushId === selectedCave.id
    ).map(snapCaveButton)}
    <button type="button" disabled={caveReadOnly || selectedCave.locked || !selectedCave.visible}
      title="Add steps at clear entrances to a level tunnel in a flat room."
      onClick={() => {
        try {
          const next = addCaveEntranceSteps(doc, selectedCave.id);
          if (!commit(next, 'Add cave entrance steps')) {
            notify('Could not save the entrance steps to this map.', 'error');
            return;
          }
          notify('Entrance steps added. Undo removes them together.');
        } catch (e) {
          notify(e instanceof Error ? e.message : String(e), 'error');
        }
      }}>
      Add entrance steps
    </button>
    {caveConversion}
  </>;
  function sectionButton(kind:string,label:string,hint?:string){
    const Icon=Object.hasOwn(shapeIcons,kind)?shapeIcons[kind as keyof typeof shapeIcons]:Cuboid;
    const item={key:(bspMode?'library:':'shape:')+kind};
    const drop=()=>bspMode?libraryShapes.current:assetDrag;
    return <button key={kind} type="button" disabled={studioRole==='viewer'||library?.busy||bspBusy||assetBusy||surfaceBusy}
      title={hint??'Drag into a BSP view or click to add at the origin. Move and resize in BSP Workshop.'}
      onPointerDown={event=>drop()?.begin(item,event)}
      onClick={event=>drop()?.activate(item,event,[0,0,0])}>
      <Icon size={15}/>{kind==='floor'?'Flat BSP square':label}
    </button>;
  }
  const inspectorTag = library ? <>
          {tagProject && tagDocument?.inspection ? (
            <>
              <ViewportTags
                project={tagProject}
                dirty={tagDocument.history.dirty}
                inspection={tagDocument.inspection}
                requestedTagId={tagRequest}
                requestRevision={tagRevision}
                emptySelectionMessage={selectedDefinition?.tagId===null?'Select a single model to edit its definition.':undefined}
                edit={edit}
                notify={notify}
                onSave={() => library.onSaveMap(tagProject.id)}
                onFullEditor={id => void library.onOpenSourceTag(tagProject.id, id)}
              />
            </>
          ) : (
            <>
              <p>{tagRequest===null?'Select an object to see its definition.':'Open the source map to edit its definition.'}</p>
              {tagRequest !== null && <button disabled={library.busy} onClick={() => void library.onOpenSourceTag(tagSource, tagRequest)}>Open source map in Tag editor</button>}
            </>
          )}
  </> : undefined;
  return (
    <div className={`forge-workspace ${bspMode ? 'bsp-active' : ''}`}>
      {surfaceRetry?.destination===doc&&activity.active&&studioRole!=='viewer'&&
        <RecoverSavedSurfaces request={surfaceRetry} cancel={()=>setSurfaceRetry(undefined)}/>}
      {pasteRequest?.destination===doc&&activity.active&&<PasteMaterials project={project} zones={pasteRequest.saved?.zones} clip={pasteRequest.clip} recovery={pasteRequest.recovery}
        shapesOnly={pasteRequest.saved?()=>finishSavedDrop():undefined}
        onCancel={()=>setPasteRequest(undefined)} onPaste={(choices,assets,wire,teams,waves,zones)=>pasteRequest.saved?finishSavedDrop(assets,wire,teams,waves,zones):void commitPaste(pasteRequest.clip,choices,assets,wire,teams,waves)}/>}
      <div className="bsp-editor-switch" role="group" aria-label="Geometry authoring mode">
        <LevelToolbarSlot />
        <button
          className={!bspMode ? 'selected' : ''}
          title="Place assets, player starts and objectives against the same editable geometry. Both views share this map and undo history."
          disabled={bspBusy} onClick={() => setBspMode(false)}
        >
          {doc.workshop ? 'Objects & gameplay' : 'QuickForge'}
        </button>
        <button className={bspMode ? 'selected' : ''} onClick={() => setBspMode(true)}>
          BSP Workshop
        </button>
        {doc.gameMode==='campaign'&&<button type="button" className={!bspMode&&tab==='encounters'?'selected':''}
          disabled={bspBusy} onClick={()=>{setBspMode(false);setCameraMode('orbit');setTab('encounters');inspector.show('details');}}>AI encounters</button>}
      </div>
      <WorkspacePanelAddon id="connection">
        {props.onLive && (
          <button className="small-button" onClick={props.onLive}>
            Open live 3D mode
          </button>
        )}
        <LiveForge project={project} document={doc} selected={selected} />
      </WorkspacePanelAddon>
      <WorkspacePanelAddon id="forge-palette">
        <SmartEditPanel project={project} onSave={props.onSave} notify={notify} />
      </WorkspacePanelAddon>
      {library && (
        <WorkspacePanel id="asset-library" label="Asset library" title="Asset Library" defaultDock="bottom" defaultSize={defaultAssetShelfHeight} defaultOpen>
          <ViewportAssetLibrary
            repairProject={studioRole!=='viewer'?project:undefined} onRepairBusy={setAssetBusy}
            actorDrops={!doc.native&&!bspMode&&studioRole!=='viewer'}
            kitTarget={previewRoot}
            pendingKit={pendingKit ? kitTarget : null}
            kitSaveBlocked={studioRole==='viewer'||props.immersiveWritable===false
              ? 'Save in the window editing this map.'
              : !activity.active||kitHistory?.current!==project||!props.dirty
                ? 'Return to the current map and check its build folder.'
                : props.activeJob||bspBusy||surfaceBusy||exporting
                  ? 'Wait for the current operation to finish.' : undefined}
            onSaveKit={()=>library.onSaveMap(project.id)}
            documents={librarySources}
            openTag={library.onOpenSourceTag}
            projectId={project.id}
            assets={catalog}
            scenarioTools={<><div className="button-row forge-logic-drop-tools">
              {bspMode?<button type="button" onClick={()=>setBspMode(false)}>Gameplay objects</button>:<button ref={areaTool} {...draggable({type:'trigger'})} title="Drag onto a floor to create a resizable trigger box. Its Logic / Events controls open in the Inspector."
                onClick={()=>add({type:'trigger'},chosen[0]?.value.position??doc.spawns[0]?.position??[0,0,0])}>
                <Box size={15}/>Trigger volume
              </button>}
              {!doc.native&&doc.workshop&&WORKSHOP_SHAPES.map(([kind,label,,hint])=>sectionButton(kind,label,hint))}
              {!doc.native&&doc.workshop&&Object.entries(sectionNames).map(([kind,label])=>sectionButton(kind,label))}
              {!bspMode&&<>
                {pickupTool}
                {!doc.native&&<button type="button" disabled={studioRole==='viewer'||assetBusy||library.busy} {...draggable({type:'spawner'})} title="Drag onto a floor. Select the marker to set enemies, group size, weapons and respawning in the Inspector." onClick={()=>add({type:'spawner'},viewPoint())}><Box size={15}/>AI spawner</button>}
                <button type="button" {...draggable({type:'spawn'})} onClick={()=>add({type:'spawn'},viewPoint())}>Player start</button>
                {project.firefight&&<button type="button" {...draggable({type:'zone'})} onClick={()=>add({type:'zone'},viewPoint())}>AI spawn zone</button>}
              </>}
              {!doc.native&&!doc.workshop&&!bspMode&&(Object.keys(brushNames) as BrushKind[]).map(kind=>{
                const Icon=shapeIcons[kind];
                return <button key={kind} type="button" disabled={studioRole==='viewer'||library.busy||assetBusy} {...draggable({type:'brush',kind})}
                  title={'Drag into the level or click to add '+brushNames[kind]+'.'}
                  onClick={()=>add({type:'brush',kind},chosen[0]?.value.position??doc.spawns[0]?.position??[0,0,0])}>
                  <Icon size={15}/>{kind==='floor'?'Flat BSP square':kind==='caveTunnel'?'Cave tunnel':kind==='terrain'?'Terrain':brushNames[kind]}
                </button>;
              })}
              {!doc.native&&<label title="Convert new map weapons, equipment, vehicles, bipeds, machines and controls into static scenery with Invader. The source stays unchanged.">
                <input type="checkbox" checked={asScenery} disabled={assetBusy||library.busy||studioRole==='viewer'}
                  onChange={e=>setSceneryProject(e.target.checked?project.id:null)}/>Place map objects as scenery
              </label>}
              {!doc.native&&!doc.workshop&&bspMode&&<button type="button" onClick={()=>setBspMode(false)}>Show construction shapes</button>}
            </div>
            {doc.workshop&&!doc.native&&<details className="construction-options" onToggle={event=>{if(event.currentTarget.open)setPrefabs(readVolumePrefabs());}}>
              <summary>Tunnel settings &amp; saved volumes · {prefabs.length}{selectedVolume&&studioRole!=='viewer'?' · Move, copy or join':''}</summary>
              <PassageFinishes materials={doc.materials} finish={passageMaterials} change={setPassageMaterials}/>
              {selectedVolume&&studioRole!=='viewer'&&<VolumeSetPicker encounters={doc.campaignEncounters} survival={!doc.native&&isSoloSurvivalMode(doc.gameMode)?project.firefight??undefined:undefined}
                logic={doc.native?undefined:doc.logic} rules={doc.gameMode==='campaign'&&doc.logic?.manualSource==null?doc.logic?.rules:undefined} key={project.id+':'+selectedVolume.id}
                paint={Object.values(passageMaterials).some(Boolean)?async ids=>{
                  try{
                    const workshop=finishWorkshopSpaces(doc.workshop!,doc.materials,ids,passageMaterials);
                    if(workshop===doc.workshop){notify('No room surfaces need changing. Choose different passage materials.','info');return;}
                    await applyWorkshopSource({...doc,workshop},'Apply passage materials to rooms');
                  }catch(error){notify(String(error),'error');}
                }:undefined}
                anchor={selectedVolume} source={doc.workshop} nodes={nodes} save={saveSelectedVolume} recent={lastSet}
                faceId={(bspMode?workshopSelection:surfaceSelection)?.faceId}
                disabled={studioRole!==null||caveBusy||!activity.active}
                apply={(plan,ids,label,copy,fight,wire,teams,zones)=>applyWorkshopSource(copy?copyWorkshopSet(doc,plan,ids,fight,wire,teams):applyWorkshopSet(doc,plan,ids),label,
                  zones&&project.firefight?transformWorkshopZones(project.firefight,zones,plan,copy):undefined)}/>}
              <div className="construction-dimensions">
                <TunnelPlan options={tunnel}/>
                {([['width','Width',1,100],['height','Height',1,100],['length','Length',1,500],['heading','Entrance °',-360,360],['bend','Bend °',-180,180]] as const).map(([field,name,min,max])=>
                  <label key={field}>{name}<NumberField label={'Tunnel '+field} value={tunnel[field]} min={min} max={max} onCommit={value=>setTunnel({...tunnel,[field]:value})}/></label>)}
                <button type="button" onClick={()=>setTunnel({...tunnelDefaults})}>Reset tunnel</button>
              </div>
              <small>Next drop · 0° points along +Y. Bend applies to Curved tunnel only. Overlap both ends with rooms. Each bend section is editable.</small>
              <div className="button-row forge-logic-drop-tools">
                {sectionButton('archedTunnel','Straight')}{sectionButton('bend','Bend')}
                <button type="button" disabled={!selectedVolume||studioRole==='viewer'} onClick={()=>saveSelectedVolume()}>
                  {selectedVolume?'Save volume · '+selectedVolume.name:'Select a volume to save'}
                </button>
                {!!prefabs.length&&<label>Rotate saved shapes °<NumberField label="Saved shape rotation" value={prefabHeading}
                  min={-360} max={360} step={15} onCommit={setPrefabHeading}/></label>}
                {prefabs.map(({brush,id,label,companions,items,zones})=><span className="volume-prefab" key={id}>
                  {sectionButton('prefab:'+id,(label?label+' · '+(1+(companions?.length??0)):brush.name)+(items?.nodes?.length?' · '+items.nodes.length+' items':'')+(zones?.length?' · '+zones.length+' enemy zone'+(zones.length===1?'':'s'):''),'Drag to reuse the shape and its materials. Building needs the referenced Halo shaders.')}
                  <button type="button" disabled={surfaceBusy} aria-pressed={editingPrefab?.id===id}
                    aria-label={'Materials for '+(label??brush.name)}
                    onClick={()=>setMaterialPlan(editingPrefab?.id===id?undefined:{projectId:project.id,prefabId:id,materials:new Map()})}>
                    Materials{editingPrefab?.id===id&&replacements?.materials.size?' · '+replacements.materials.size:''}</button>
                  <button type="button" aria-label={'Remove saved volume '+(label??brush.name)} title="Remove from this library only" onClick={()=>rememberPrefabs(readVolumePrefabs().filter(p=>p.id!==id))}>×</button>
                </span>)}
              </div>
              {editingPrefab&&replacements&&<fieldset className="volume-materials" disabled={surfaceBusy}>
                <legend>{editingPrefab.label??editingPrefab.brush.name} · Materials</legend>
                <small>Applies to new drops of this set until you close Materials or choose another set. Portal surfaces stay unchanged.</small>
                <SavedSurfaceFields source={editingPrefab} doc={doc} choices={replacements.materials}
                  change={materials=>setMaterialPlan({...replacements,materials})}/>
                <button type="button" disabled={!replacements.materials.size} onClick={()=>setMaterialPlan({...replacements,materials:new Map()})}>Reset to saved materials</button>
              </fieldset>}
            </details>}
            </>}
            acceptClick={assetDrag.acceptClick}
            begin={assetDrag.begin}
            activate={assetDrag.activate}
            canReplace={studioRole!=='viewer'&&(replaceGroup||!!workshop||!!selectedNativePlacement&&!selectedNativePlacement.publishedAssetId)}
            replace={(item) => {
              const placement = doc.placements.find((value) => value.id === selected[0]);
              if (item.kind === 'mesh' && workshop)
                void dropLibraryAsset(item.key, workshop.position, workshop.id);
              else if (item.kind === 'model' && placement)
                void dropLibraryAsset(item.key, placement.position, placement.id,undefined,false,false,selectedModels);
              else
                notify(
                  'Choose a placed Halo model or a custom mesh of the same placement kind.',
                  'error',
                );
            }}
            importModel={copy => void library.onImportModel(viewPoint(),copy)}
            importSound={() =>
              void library.onImportSound(viewPoint()).then((added) => {
                if (added) revealPanel('map-sounds');
              })
            }
            placementFailures={placementFailures.failures}
            retryAsset={key=>placementFailures.retry(key,(k,p,id,indexed,repair,targets)=>dropLibraryAsset(k,p,id,indexed,repair,false,targets))}
            dismissFailure={placementFailures.dismiss}
            importing={assetBusy}
            busy={library.busy || assetBusy}
          />
        </WorkspacePanel>
      )}
      <WorkspacePanel id="forge-palette" label="Build tools" title="World Outliner" defaultDock="left" defaultSize={300} defaultOpen>
        <aside className="forge-hierarchy" aria-label="World Outliner">
          <input type="search" aria-label="Search scene objects" placeholder="Find an object…" value={outlinerQuery}
            onChange={event => setOutlinerQuery(event.target.value)} />
          <p className="forge-hint">Shift-click a category to select its objects.</p>
          {(chosen.length > 0 || selectedZone || workshop) && <button type="button" className="small-button"
            onClick={() => {
              setBspMode(false);
              if (workshop) inspector.show('details');
              else inspector.show('details');
            }}>Selected properties</button>}
          {(() => {
            const brushes = (doc.workshop?.brushes ?? []).filter(brush => matchesOutlinerSearch(outlinerQuery,'Terrain BSP',brush.name));
            return brushes.length > 0 && <OutlinerGroup projectId={project.id} searching={!!outlinerQuery.trim()} label="Terrain / BSPs" count={brushes.length}>
              {brushes.map(brush => <button key={brush.id} type="button" className="outliner-marker"
                aria-pressed={bspMode && workshopSelection?.brushId===brush.id}
                onClick={() => {setWorkshopSelection({brushId:brush.id});setBspMode(true);}}
                onDoubleClick={() => frameFromTree('brush',brush.id)}>{brush.name}</button>)}
            </OutlinerGroup>;
          })()}
          {[...new Set(nodes.map(nodeCategory))].map(group => {
            const matches = nodes.filter(node => nodeCategory(node)===group && matchesOutlinerSearch(outlinerQuery,group,node.value.name));
            return matches.length > 0 && <OutlinerGroup projectId={project.id} searching={!!outlinerQuery.trim()} key={group} label={group} count={matches.length}
              select={() => {
                setBspMode(false);
                select(matches[0].value.id,false,false);
                setSelected(matches.map(node => node.value.id));
              }}>
              {matches.map((node) => (
                  <div
                    className={`forge-tree-row ${!bspMode && selected.includes(node.value.id) ? 'selected' : ''} ${errors.has(node.value.id) ? 'invalid' : ''}`}
                    key={node.value.id}
                  >
                    <button
                      className="forge-tree-select"
                      aria-pressed={!bspMode && selected.includes(node.value.id)}
                      onClick={event => {
                        setBspMode(false);
                        if (event.shiftKey) {
                          const range = outlinerRange(matches.map(row => row.value.id), selected[0], node.value.id);
                          select(range[0], false, false, range);
                        } else select(node.value.id,event.ctrlKey || event.metaKey,false);
                      }}
                      onDoubleClick={() => frameFromTree('node',node.value.id)}
                      title={node.value.name}
                    >
                      <span>
                        {node.type === 'brush' ? (
                          <Box size={13} />
                        ) : node.type === 'spawn' ? (
                          <Users size={13} />
                        ) : (
                          <Flag size={13} />
                        )}
                      </span>
                      <span>{node.value.name || node.value.id.slice(0, 8)}</span>
                    </button>
                    <button
                      aria-label={`${node.value.visible ? 'Hide' : 'Show'} ${node.value.name}`}
                      onClick={() =>
                        commit(
                          mapForgeNodes(doc, (n) =>
                            n.value.id === node.value.id
                              ? patchForgeNode(n, { visible: !n.value.visible })
                              : n,
                          ),
                          'Toggle editor visibility',
                        )
                      }
                    >
                      {node.value.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                    </button>
                    <button
                      aria-label={`${node.value.locked ? 'Unlock' : 'Lock'} ${node.value.name}`}
                      onClick={() =>
                        commit(
                          mapForgeNodes(doc, (n) =>
                            n.value.id === node.value.id
                              ? patchForgeNode(n, { locked: !n.value.locked })
                              : n,
                          ),
                          'Toggle object lock',
                        )
                      }
                    >
                      {node.value.locked ? <Lock size={12} /> : <Unlock size={12} />}
                    </button>
                  </div>
                ))}
            </OutlinerGroup>;
          })}
          {pickupRows.length>0&&<OutlinerGroup projectId={project.id} searching={!!outlinerQuery.trim()} label="Power-ups" count={pickupRows.length}>
            {pickupRows.map(item=><button key={item.id} className={'forge-tree-row'+(pickup===item?' selected':'')} aria-pressed={pickup===item}
              onClick={()=>selectPickup(item.id)} onDoubleClick={()=>{setCameraMode('orbit');setFrame(v=>v+1)}}>{item.name}</button>)}
          </OutlinerGroup>}
          {customRows.length>0 && (
            <OutlinerGroup projectId={project.id} searching={!!outlinerQuery.trim()} label="Custom models" count={customRows.length}>
              {customRows.map((object) => (
                  <div
                    className={`forge-tree-row ${!bspMode && workshopSelected === object.id ? 'selected' : ''}`}
                    key={object.id}
                  >
                    <button
                      className="forge-tree-select"
                      title={modelLabel(object)}
                      aria-pressed={!bspMode && workshopSelected===object.id}
                      onDoubleClick={() => frameFromTree('mesh',object.id)}
                      onClick={() => {
                        setBspMode(false);
                        setWorkshopSelected(object.id);
                        setSelected([]);
                        setSelectedZone(null);
                        setTab('properties');
                      }}
                    >
                      <Box size={13} />
                      <span>{object.name}</span>
                    </button>
                    <button
                      aria-label={`${object.visible ? 'Hide' : 'Show'} ${object.name}`}
                      onClick={() =>
                        edit(
                          {
                            ...latestProject.current,
                            scene: latestProject.current.scene.map((value) =>
                              value.id === object.id ? { ...value, visible: !value.visible } : value,
                            ),
                          },
                          'Toggle custom model visibility',
                        )
                      }
                    >
                      {object.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                    </button>
                  </div>
                ))}
            </OutlinerGroup>
          )}
          {!!project.firefight?.spawnZones.length && (
            <OutlinerGroup projectId={project.id} searching={!!outlinerQuery.trim()} label="AI spawn zones" count={project.firefight.spawnZones.length}>
              {project.firefight.spawnZones.map((zone, i) => matchesOutlinerSearch(outlinerQuery,'AI spawn zones',`Zone ${i+1}`) && (
                <button
                  className={`forge-tree-select ${selectedZone === zone.id ? 'selected' : ''}`}
                  key={zone.id}
                  aria-pressed={!bspMode && selectedZone===zone.id}
                  onDoubleClick={() => frameFromTree('zone',zone.id)}
                  onClick={() => {
                    setBspMode(false);
                    setWorkshopSelected(null);
                    setSelectedZone(zone.id);
                    setSelected([]);
                    setTab('firefight');
                  }}
                >
                  <Flag size={13} />
                  Zone {i + 1}
                </button>
              ))}
            </OutlinerGroup>
          )}
          {!nodes.length && <p className="forge-hint">Add a sealed room from the palette to begin.</p>}
          <div className="forge-hierarchy-footer">
            {!bspMode&&<>
              <button type="button" className="small-button" title="Copy selected objects (Ctrl+C)" disabled={!mutableNodes.length} onClick={copySelection}>Copy</button>
              <button type="button" className="small-button" title="Paste and choose assets and materials (Ctrl+Shift+V)" disabled={assetBusy||studioRole==='viewer'} onClick={()=>pasteSelection(true)}>Paste…</button>
            </>}
            <button className="small-button" disabled={!mutableNodes.length&&!pickup} onClick={duplicate}>
              <Copy size={13} />
              Duplicate
            </button>
            <button
              className="small-button"
              disabled={!mutableNodes.length && !selectedZone&&!pickup}
              onClick={remove}
            >
              <Trash2 size={13} />
              Delete
            </button>
          </div>
        </aside>
      </WorkspacePanel>
      <div className="forge-main">
        {bspMode ? (
          <>
          <BspWorkshop
            arrivals={campaignMission?.objectives}
            onArrival={campaignMission?(room,moveId)=>changeCampaignMission(async input=>{
              const {document,id}=workshopArrivalArea(input.quickForge!,room,moveId);
              if(moveId)return moveCampaignArrival(input,document,id,room.name);
              return addCampaignArrival({...input,quickForge:document.startingProfile?document:{...document,startingProfile:defaultNativePlayerProfile()}},id,false,missionActivation,
                missionIntro==='source'?undefined:missionIntro==='enabled',{showObjective:true});
            },moveId?'Move mission destination':'Add room objective',false,true):undefined}
            libraryShapes={libraryShapes} construction={construction} onPassageMaterials={setPassageMaterials} onPlacePrefab={placeSavedVolume} onPlacedSet={rememberPlacedSet}
            projectId={project.id}
            frameBrush={frameBrush}
            frameErrors={wrlFocus}
            atlasLayout={project.megaworldLayout}
            onAtlasLayout={(layout,description)=>{if(studioRole!=='viewer')props.edit({...project,megaworldLayout:layout},description);}}
            document={doc}
            mesh={snapshot?.document === doc ? snapshot.mesh : null}
            report={validatedDoc === doc ? report : null}
            onCommit={commit}
            onBusy={setBspBusy}
            onBack={() => setBspMode(false)}
            onOutdoor={()=>{
              if(doc.workshop||doc.native||studioRole==='viewer')return;
              setBspMode(false);
              setCameraMode('orbit');
              add({type:'brush',kind:'terrain'});
            }}
            onAssets={() => {setBspMode(false); revealPanel('asset-library');}}
            onBuildSettings={() => setExpandedBuild(true)}
            onBakeLighting={bakeLighting}
            readOnly={studioRole === 'viewer'}
            materialSource={materialOpen}
            onImportShader={doc.native||!native?undefined:includeShader}
            materialBindings={project.nativeAssetImports}
            textureSources={sources.map((s) => ({ id: s.id, title: s.title }))}
            onTextureSource={setMaterialSourceId}
            wrlOverlay={wrlVisible && !wrlStale ? wrlParse.value : null}
          />
          {library && <LevelInspector selectionKey={selectedDefinition?.key} state={inspector} tag={inspectorTag} />}
          </>
        ) : (
          <>

            <section className="forge-center">
              <div className="forge-toolbar">
                {props.onImmersiveHistory&&<>
                  <button type="button" className="small-button"
                    disabled={!xrControl||(!xrOpening&&!xrActive&&(!xrSupported||!xrEditable))}
                    title={xrMessage||(!xrSupported?'Connect a WebXR headset first.':'Left stick to fly. Right stick to turn or change height. Grip recalls tools.')}
                    onClick={()=>{
                      if(xrOpening){void xrControl?.stop();return;}
                      setXrOpening(true);setXrMessage('');
                      void xrControl?.toggle().catch(error=>{
                        if(error instanceof DOMException&&error.name==='AbortError')return;
                        setXrMessage(String(error));notify(String(error),'error');
                      }).finally(()=>setXrOpening(false));
                    }}>{xrOpening?'Cancel VR request':xrActive?'Exit VR editing':'Enter VR editing'}</button>
                  {vrCanPlay&&!xrActive&&<>
                    <VrPlaytestOptions projectId={project.id} disabled={!xrEditable||xrOpening||xrTesting||!!props.activeJob}/>
                    <button type="button" className="small-button"
                    disabled={!xrEditable||xrOpening||xrTesting||!!props.activeJob}
                    onClick={()=>{
                      setXrTesting(true);
                      void props.onImmersivePlaytest?.(async()=>{},setXrMessage,new AbortController().signal)
                        .catch(error=>setXrMessage(String(error))).finally(()=>setXrTesting(false));
                    }}>Build &amp; play in Forerunner VR</button></>}
                  {xrMessage&&<span role="status">{xrMessage}</span>}
                </>}
                <span
                  className="forge-source-summary"
                  title="Shared level source · geometry, Halo references, custom models and player starts"
                >
                  <Layers3 size={14} />
                  <strong>QuickForge</strong>
                  <span>
                    {doc.workshop
                      ? `${doc.workshop.brushes.length} volumes`
                      : `${doc.geometry.length} brushes`}{' '}
                    · {doc.placements.length} references
                    {project?.scene.some((o) => o.assetId)
                      ? ` · ${project.scene.filter((o) => o.assetId).length} custom models`
                      : ''}{' '}
                    · {doc.spawns.length} starts
                  </span>
                </span>
                <IconButton
                  label="Translate (W)"
                  active={mode === 'translate'}
                  onClick={() => setMode('translate')}
                >
                  <Move3D size={17} />
                </IconButton>
                <IconButton label="Rotate (E)" active={mode === 'rotate'} disabled={!!nativeAiStart?.active&&!Number.isFinite(nativeAiStart.originalFacingRadians)} onClick={() => setMode('rotate')}>
                  <Rotate3D size={17} />
                </IconButton>
                <IconButton
                  label={nativeVolume?.active?"Resize trigger area (R)":"Resize brush (R)"}
                  active={mode === 'scale'}
                  disabled={!!nativeAiStart?.active||!nativeVolume?.active&&(mutableNodes.length !== 1 || mutableNodes[0]?.type !== 'brush')}
                  onClick={() => setMode('scale')}
                >
                  <Scaling size={17} />
                </IconButton>
                <span className="toolbar-divider" />
                <IconButton label="Show grid" active={grid} onClick={() => setGrid(!grid)}>
                  <Grid2X2 size={16} />
                </IconButton>
                <IconButton
                  label="Frame arena (F)"
                  onClick={() => {
                    setWrlFocus(false);
                    setFrame((v) => v + 1);
                  }}
                >
                  <Focus size={16} />
                </IconButton>
                <button
                  type="button"
                  className={gridSnap ? 'small-button active' : 'small-button'}
                  aria-label="Toggle grid snapping (G)"
                  aria-pressed={gridSnap}
                  title="G: snap placements and transforms to an adjustable world-coordinate grid. Turn off for unrestricted positioning. Mesh Snap is independent."
                  onClick={() => setGridSnap(!gridSnap)}
                >
                  Grid snap {gridSnap ? 'on' : 'off'}
                </button>
                <select
                  aria-label="Grid snap spacing"
                  title="Distance between grid lines, in Halo world units. Applies only while Grid Snap is on."
                  value={snap}
                  onChange={(e) => setSnap(Number(e.target.value))}
                >
                  <option value={0}>No grid interval</option>
                  <option value={0.25}>¼ unit</option>
                  <option value={0.5}>½ unit</option>
                  <option value={1}>1 unit</option>
                  <option value={2}>2 units</option>
                </select>
                <button
                  type="button"
                  className={meshSnap ? 'small-button active' : 'small-button'}
                  aria-label="Toggle source mesh face, cave rim, and terrain edge snapping (M)"
                  aria-pressed={meshSnap}
                  title="M: align rectangular brush faces, matching cave rings and equal-height terrain borders. Exact cave and terrain seams lose duplicate source walls. No compiled Halo collision is created."
                  onClick={() => setMeshSnap(!meshSnap)}
                >
                  Mesh snap {meshSnap ? 'on' : 'off'}
                </button>
                <HelpTip help="Select an asset or brush to show the transform gizmo: red X, green Y and blue Z arrows. W move, E rotate, R resize brush. Hold RIGHT MOUSE to look; RMB + WASD flies; R/F up/down, Shift boost. Grid Snap and Mesh Snap are independent. Terrain/cave joints only qualify when exact; Halo Tool remains authoritative." />
                <select
                  title="Hold RMB to look and use WASD to fly (R/F up/down, Shift boost) in Orbit and Free fly. First person previews your map with optional collision based on regenerated source triangles—not Halo engine physics."
                  aria-label="QuickForge camera"
                  value={cameraMode}
                  onChange={(e) => setCameraMode(e.target.value as ForgeCamera)}
                >
                  <option value="orbit">Orbit</option>
                  <option value="fly">Free fly</option>
                  <option value="walk">First person</option>
                  <option value="machinima">Machinima director</option>
                </select>
                {cameraMode === 'machinima' && (
                  <select
                    aria-label="Machinima actor starting point"
                    value={actorId || doc.spawns[0]?.id || ''}
                    onChange={(event) => setActorId(event.target.value)}
                  >
                    {doc.spawns.map((spawn) => (
                      <option key={spawn.id} value={spawn.id}>
                        {spawn.name}
                      </option>
                    ))}
                  </select>
                )}
                {cameraMode === 'walk' && (
                  <label title="Walk uses source triangle surfaces for bounded body collision and gravity. Changes are rebuilt during editing; this is not compiled Halo collision.">
                    <input
                      type="checkbox"
                      checked={walkCollision}
                      onChange={(e) => setWalkCollision(e.target.checked)}
                    />
                    Source collision
                  </label>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={wireframe}
                    onChange={(e) => setWireframe(e.target.checked)}
                  />
                  Wire
                </label>
                <label title="Show actual authored 1-point (2×2) or 3–8-point convex King-of-the-Hill zones as NON-COLLIDING editor overlays. Halo compiles the actual netgame flag records.">
                  <input
                    type="checkbox"
                    checked={showHillAreas}
                    onChange={(event) => setShowHillAreas(event.target.checked)}
                  />
                  Hill zones
                </label>
                <label title="Visualize ordered Race checkpoint paths and source-only teleporter channel links. These lines are never exported as Halo geometry or collision.">
                  <input
                    type="checkbox"
                    checked={showGameRoutes}
                    onChange={(event) => setShowGameRoutes(event.target.checked)}
                  />
                  Race / teleport paths
                </label>
                <label>
                  <input type="checkbox" checked={cutaway} onChange={(e) => setCutaway(e.target.checked)} />
                  Cutaway roof
                </label>
              </div>
              <div
                ref={viewportElement}
                tabIndex={0}
                className={`forge-viewport ${dragging || assetDrag.dragging ? 'drag-active' : ''}`}
                onPointerDownCapture={event=>{
                  if(encounterPlacement&&event.button===0&&event.target instanceof HTMLCanvasElement)
                    encounterPointer.current=[event.clientX,event.clientY];
                }}
                onPointerCancelCapture={()=>{encounterPointer.current=null;}}
                onClickCapture={event=>{
                  if(!encounterPlacement||!activity.active||studioRole==='viewer'||cameraMode!=='orbit'||event.button!==0||
                    !(event.target instanceof HTMLCanvasElement))return;
                  event.stopPropagation();
                  const start=encounterPointer.current;
                  encounterPointer.current=null;
                  if(!start||Math.hypot(event.clientX-start[0],event.clientY-start[1])>5)return;
                  const point=dropPoint.current?.(event.clientX,event.clientY,true);
                  if(!point){setEncounterMessage(encounterPlacement.base?'Click a clear, flat floor for the formation.':encounterPlacement.repeatHint?'Choose a floor or gentle slope.':'Click a floor or gentle slope to place the start.');return;}
                  if(encounterPlacement.place(point)){
                    if(encounterPlacement.repeatHint)setEncounterMessage('');
                    else cancelEncounterPlacement();
                  }else if(encounterPlacement.repeatHint)setEncounterMessage('Check the squad settings or choose another point.');
                }}
                onDragOver={(event) => {
                  if (!dragging && !event.dataTransfer.types.includes(dragType)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'copy';
                  const point = dropPoint.current?.(event.clientX, event.clientY);
                  if (point) {
                    const gridPoint = snapPoint(point, gridSnap ? snap : 0);
                    if (meshSnap && dragging?.type === 'brush') {
                      const ghostBrush = createBrush(
                        dragging.kind,
                        gridPoint,
                        doc.materials[0]?.id ?? 'default',
                      );
                      try {
                        const hit = snapBrushToAuthoredMesh(ghostBrush, doc.geometry);
                        setGhost(hit?.position ?? gridPoint);
                      } catch {
                        setGhost(gridPoint);
                      }
                    } else setGhost(gridPoint);
                  }
                }}
                onDragLeave={() => setGhost(null)}
                onDrop={(event) => {
                  event.preventDefault();
                  try {
                    const text = event.dataTransfer.getData(dragType);
                    const item: PaletteItem = text ? JSON.parse(text) : dragging;
                    if (
                      item &&
                      [
                        'brush',
                        'spawn',
                        'trigger',
                        'spawner',
                        'powerup',
                        'objective',
                        'asset',
                        'zone',
                        'raceLoop',
                        'hillPolygon',
                        'teleportPair',
                        'ctfBase',
                      ].includes(item.type)
                    ) {
                      const hit = dropPoint.current?.(event.clientX, event.clientY) ?? ghost;
                      if(item.type==='powerup'&&!hit)throw Error('Drop the power-up on a playable floor.');
                      if(item.type==='spawner'&&!hit)throw Error('Drop the AI spawner on a playable floor.');
                      if ((item.type==='raceLoop'||item.type === 'hillPolygon'||item.type === 'teleportPair'||item.type==='ctfBase') && !hit)
                        throw new Error(
                          'Point to an editable map surface to place this objective. No geometry is changed.',
                        );
                      add(item, hit ?? [0, 0, 0]);
                    }
                  } catch (e) {
                    notify(`Drop could not be applied: ${String(e)}`, 'error');
                  } finally {
                    setGhost(null);
                    setDragging(null);
                  }
                }}
              >
                {pendingSpawner?.source===doc&&!bspMode&&<div className="forge-source-actions" role="status">
                  {pendingSpawner.kitAlternative?<span>Some sounds couldn’t be copied. Your editing kit has <strong>{pendingSpawner.kitAlternative}</strong>. Its equipment and sounds may differ from the map.{doc.gameMode!=='campaign'?' This switches the map to Campaign.':''}</span>:'AI spawners use Campaign rules. The current mode will change. Undo restores it.'}
                  <button onClick={()=>{setPendingSpawner(null);if(pendingSpawner.actor)void dropLibraryAsset(pendingSpawner.actor.key,pendingSpawner.point,undefined,pendingSpawner.actor.indexed,false,true);else add({type:'spawner'},pendingSpawner.point,true);}}>{pendingSpawner.kitAlternative?'Place kit version':'Switch to Campaign and place'}</button>
                  <button onClick={()=>setPendingSpawner(null)}>Cancel</button>
                </div>}
                {encounterPlacement&&<div className="forge-source-actions" role="status">
                  <span>{encounterMessage||encounterPlacement.repeatHint||(encounterPlacement.base?'Click the floor to position the copied base. Esc cancels.':'Click the floor to place the AI start.')}</span>
                  <button type="button" onClick={cancelEncounterPlacement}>{encounterPlacement.repeatHint?'Done placing':'Cancel placement'}</button>
                </div>}
                {activeSculpt&&<div className="forge-source-actions" role="status">
                  <span>{activeSculpt.mode==='paint'?'Click terrain · '+paintName:'Click terrain to '+activeSculpt.mode}</span>
                  <button type="button" onClick={()=>setViewportSculpt(null)}>Done sculpting</button>
                </div>}
                <ForgeViewport
                  onLightingRenderer={showLighting?setLightingRenderer:undefined}
                  libraryDrop={libraryDrop}
                  onFloorSnapAction={bindFloorSnapAction}
                  floorSnapEnabled={canSnapSelection}
                  terrainSculpt={activeSculpt ? {id:activeSculpt.id, apply:(x,y,local)=>activeSculpt.mode==='paint' && terrainTile
                    ? sculptAt(...terrainCellAt(terrainTile,local),'paint') : sculptAt(x,y,activeSculpt.mode)} : undefined}
                  selectionGuard={nativeAiSelectionGuard}
                  onSelectMany={bspMode || encounterPlacement || assetBusy || studioRole === 'viewer' ? undefined : (ids, additive) => {
                    setSurfaceSelection(null);
                    setWorkshopSelected(null);
                    setSelectedZone(null);
                    setSelected(current => additive ? [...new Set([...current, ...ids])] : ids);
                    if (ids.length) { setTab(ids[0].startsWith('campaign:')?'encounters':'properties'); inspector.show('details'); }
                  }}
                  materialSource={materialOpen}
                  materialBindings={project.nativeAssetImports}
                  sessionId={project.id}
                  kitTarget={previewRoot}
                  modelSources={Object.fromEntries((library?.documents??[]).map(d=>[d.id,d.history.current??undefined]))}
                  resourceScopes={Object.fromEntries(
                    (library?.documents ?? []).map((document) => [
                      document.id,
                      JSON.stringify(document.history.current?.source?.resourceSha256 ?? {}),
                    ]),
                  )}
                  renderFeatures={project.renderFeatures}
                  document={doc}
                  cameraLocked={xrActive}
                  externalCameraAuthority={xrActive}
                  viewportChildren={(textures) => (
                    <>
                      {props.onImmersiveHistory&&<ImmersiveMapEditor connect={setXrControl} onActive={setXrActive}
                        snapStep={gridSnap?snap:0} toggleSnap={()=>setGridSnap(!gridSnap)}
                        onStatus={status=>setXrMessage(status)} selected={vrNode?.value.id??vrWorkshopBrush?.id??null}
                        rotationMode={vrNode?.type==='campaignFiring'?'none':vrWorkshopBrush||vrNode?.type==='brush'||vrNode?.type==='placement'?'full':'yaw'}
                        objects={[
                          ...nodes.map(node=>({...node.value,kind:nodeCategory(node),rotation:[nodeRotation(node)[2],nodeRotation(node)[1],nodeRotation(node)[0]] as Vec3})),
                          ...(doc.workshop?.brushes??[]).map(brush=>({id:brush.id,name:brush.name,kind:'BSP volumes',position:brush.position,
                            rotation:[brush.rotation[2],brush.rotation[1],brush.rotation[0]] as Vec3,visible:true})),
                        ]}
                        bsp={doc.workshop?{
                          mode:surfaceMode, anchor:vrWorkshopAnchor, canExtrude:!!vrWorkshopBrush&&!!pickedFace&&surfaceMode==='face',
                          choose:setSurfaceMode, pick:(_triangle,point,face)=>pickWorkshopInVr(face,point),
                          move:position=>{
                            if (!xrEditable || !vrWorkshopBrush || !partVertices || !vrWorkshopAnchor) return false;
                            const snapped=snapPoint(position,gridSnap?snap:0);
                            const delta=snapped.map((n,i)=>n-vrWorkshopAnchor[i]) as Vec3;
                            return moveSurface(moveWorkshopVertices(vrWorkshopBrush,partVertices,delta));
                          },
                          extrude:async()=>{
                            if(!xrEditable||!vrWorkshopBrush||!pickedFace||surfaceMode!=='face')return false;
                            const brush=extrudeFace(vrWorkshopBrush,pickedFace.id,gridSnap?snap:0.5,crypto.randomUUID());
                            const source=doc.workshop!;
                            return applyWorkshopSource({...doc,workshop:{...source,brushes:[...source.brushes,brush]}},'Extrude BSP face');
                          },
                          portal:vrWorkshopBrush?.role==='space'&&pickedFace&&surfaceMode==='face'?addPortalInVr:undefined,
                        }:undefined}
                        assets={vrPalette} mission={campaignMission} onWorkspace={props.onImmersiveWorkspace}
                        onResetAssetFilters={library&&(xrQuery||xrSource!=='all'||xrKind!=='all')?()=>{
                          setXrQuery('');setXrSource('all');setXrKind('all');
                        }:undefined}
                        desktop={doc.gameMode==='campaign'?{label:'AI on desktop',open:()=>{
                          setTab('encounters');inspector.show('details');
                        }}:undefined}
                        terrainReady={editableGeometryCurrent}
                        onSculpt={terrainTile?(hit,mode)=>{
                          if(!xrEditable||!editableGeometryCurrent||
                            (hit.face?.normal.z??0)<=0||hit.object.userData.brushId!==terrainTile.id)return false;
                          const local=hit.object.worldToLocal(hit.point.clone());
                          const point=mode==='paint'?terrainCellAt(terrainTile,local):terrainGridAt(terrainTile,local);
                          return sculptAt(...point,mode)===true;
                        }:undefined}
                        encounterFloor={hit=>floorPoint.current?.(hit)??null}
                        encounterDrawing={!!encounterPlacement?.repeatHint}
                        onEncounterPoint={encounterPlacement?point=>{
                          if(!xrEditable||!encounterPlacement.place(point))return false;
                          cancelEncounterPlacement();return true;
                        }:undefined}
                        onCompile={async()=>{
                          if(!xrEditable||buildBlocked||assetBusy)throw Error(ceReview||preflight.blockers[0]||'Resolve Build & playtest checks or wait for the active job.');
                          await props.onBuild(project.id);
                        }}
                        fields={[
                          ...(vrWorkshopBrush&&pickedMaterial?[{key:'bsp-material',label:'Face material',value:pickedMaterial.name,unit:''}]:[]),
                          ...(vrPickup?CLASSIC_GAME_MODES.map(mode=>({key:'pickup-'+mode,label:mode==='slayer'?'Slayer / Team':forgeModes[mode],
                            value:validSpawnForMode(vrPickup,mode)?'On':'Off',unit:''})):[]),
                          ...(vrNode?.type==='spawn'&&multiplayer?[
                            {key:'spawn-team',label:'Team',value:vrNode.value.team===0?'Red':vrNode.value.team===1?'Blue':String(vrNode.value.team),unit:''},
                            ...CLASSIC_GAME_MODES.map(mode=>({key:'spawn-'+mode,label:mode==='slayer'?'Slayer / Team':forgeModes[mode],
                              value:validSpawnForMode(vrNode.value,mode)?'On':'Off',unit:''})),
                          ]:[]),
                          ...(vrSquad?[{key:'activation',label:'Squad appears',value:vrSquad.startActive?'At map start':'When called',unit:''}]:[]),
                          ...(vrDims?vrDims.map((value,index)=>({key:String(index),label:['Width','Depth','Height'][index],value,unit:'units'})):[]),
                          ...(terrainTile?[
                            {key:'terrain-paint',label:'Paint material',value:paintName,unit:''},
                            {key:'terrain-radius',label:'Brush radius',value:terrainRadius,unit:'cells'},
                          ]:[]),
                          ...(vrNode?.type==='brush'&&doc.materials.length>1?[{
                            key:'material',label:'Material',value:doc.materials.find(row=>row.id===vrNode.value.materialId)?.name??'Unassigned',unit:'',
                          }]:[]),
                        ]}
                        onSelect={(id,face,point)=>{
                          if(!xrEditable)return;
                          if(point&&pickWorkshopInVr(face,point))return;
                          select(id,false);
                          if(id&&doc.workshop?.brushes.some(brush=>brush.id===id))setSurfaceSelection({brushId:id});
                        }}
                        onTransform={(object,mode)=>{
                          if(!xrEditable)return false;
                          const [yaw,pitch,roll]=object.rotation;
                          if(vrWorkshopBrush?.id===object.id){
                            const position=object.position;
                            return applyWorkshopSource(workshopWithBrush({...vrWorkshopBrush,position,rotation:[roll,pitch,yaw]}),'Transform BSP volume');
                          }
                          if(!vrNode||vrNode.value.id!==object.id)return false;
                          const point=object.position;
                          const position=vrNode.type==='brush'&&mode==='surface'
                            ?[point[0],point[1],point[2]+vrNode.value.dimensions[2]/2] as Vec3:point;
                          const transformed=transformForgeNode(vrNode,position,[roll,pitch,yaw]);
                          return changeNode(node=>node.value.id===transformed.value.id?transformed:node,'Transform in VR')===true;
                        }}
                        onPlace={async(key,position)=>{
                          const entry=vrPalette.find(row=>row.key===key);
                          if(!xrEditable||!entry||assetBusy)return false;
                          if(entry.workshopShape){
                            const material=doc.materials.find(item=>!item.name.startsWith('+'));
                            if(!material)return false;
                            const point=snapPoint(position,gridSnap?snap:0);
                            const placed=placeWorkshopPrimitive(doc,entry.workshopShape,point,material.id);
                            return applyWorkshopSource(placed.document,'Place BSP '+entry.name);
                          }
                          if(entry.floorOnly){
                            const entries=doc.campaignEncounters??[];
                            const squad=entries.find(row=>row.name===entry.squad);
                            if(!vrCampaign||(!squad&&!entry.actor))return false;
                            const {entry:next,point}=squad?addEncounterStart(squad,position):
                              newEncounter(entries,entry.actor!,position,{direct:true,active:true});
                            const campaignEncounters=checkedEncounters(squad?entries.map(row=>row===squad?next:row):[...entries,next]);
                            commit({...doc,campaignEncounters},squad?'Place campaign AI start':'Add campaign encounter source');
                            selectEncounterStart(campaignStartId(next.name,point.id),false);
                            return true;
                          }
                          if(!entry.item)return await dropLibraryAsset(key,position)===true;
                          return add(entry.item,position)===true;
                        }}
                        onAdjust={(key,direction)=>{
                          if(!xrEditable)return false;
                          if(key==='bsp-material'&&vrWorkshopBrush&&pickedFace){
                            const materials=doc.materials.filter(material=>!material.name.startsWith('+'));
                            const index=materials.findIndex(material=>material.id===pickedFace.materialId);
                            const material=materials[(index+direction+materials.length)%materials.length];
                            if(!material||material.id===pickedFace.materialId)return false;
                            return applyWorkshopSource(workshopWithBrush({...vrWorkshopBrush,faces:vrWorkshopBrush.faces.map(face=>
                              face.id===pickedFace.id?{...face,materialId:material.id}:face)}),'Paint BSP face material');
                          }
                          if(!vrNode)return false;
                          if(key==='activation'&&vrSquad&&doc.campaignEncounters){
                            const startActive=direction>0;
                            if(startActive===vrSquad.startActive)return false;
                            const campaignEncounters=checkedEncounters(doc.campaignEncounters.map(row=>
                              row===vrSquad?{...row,startActive}:row));
                            commit({...doc,campaignEncounters},'Edit campaign encounter source');
                            return true;
                          }
                          if(vrPickup&&vrNode.type==='placement'){
                            const mode=CLASSIC_GAME_MODES.find(m=>key==='pickup-'+m);
                            if(!mode||validSpawnForMode(vrPickup,mode)===(direction>0))return false;
                            const pickupModes=spawnModeFilters(vrPickup,mode,direction>0);
                            if(!pickupModes.length)return false;
                            return changeNode(n=>n.type==='placement'?{...n,value:{...n.value,pickupModes}}:n,'Set pickup modes')===true;
                          }
                          if(vrNode.type==='spawn'&&multiplayer){
                            const start=vrNode.value;
                            if(key==='spawn-team'){
                              const team=direction>0?1:0;
                              if(start.team===team)return false;
                              return changeNode(n=>n.type==='spawn'?{...n,value:{...n.value,team}}:n,'Set spawn team')===true;
                            }
                            const mode=CLASSIC_GAME_MODES.find(m=>key==='spawn-'+m);
                            if(!mode||validSpawnForMode(start,mode)===(direction>0))return false;
                            const gameModes=spawnModeFilters(start,mode,direction>0);
                            if(!gameModes.length)return false;
                            return changeNode(n=>n.type==='spawn'?{...n,value:{...n.value,gameModes}}:n,'Set spawn modes')===true;
                          }
                          if(!vrDims)return false;
                          if(terrainTile&&key==='terrain-paint'){
                            const choices=['',...paintOptions.map(m=>m.id)];
                            setPaintChoice(choices[(choices.indexOf(paintId)+direction+choices.length)%choices.length]);
                            return true;
                          }
                          if(terrainTile&&key==='terrain-radius'){
                            setTerrainRadius(r=>Math.max(0,Math.min(32,r+direction)));
                            return true;
                          }
                          if(key==='material'&&vrNode.type==='brush'){
                            const index=doc.materials.findIndex(row=>row.id===vrNode.value.materialId);
                            const material=doc.materials[(index+direction+doc.materials.length)%doc.materials.length];
                            if(!material)return false;
                            return changeNode(node=>node.type==='brush'?{...node,value:{...node.value,materialId:material.id}}:node,'Assign brush material')===true;
                          }
                          const axis=Number(key);
                          if(!Number.isInteger(axis)||axis<0||axis>2)return false;
                          const scale:Vec3=[1,1,1];
                          scale[axis]=(vrDims[axis]+direction*(gridSnap?snap:.1))/vrDims[axis];
                          if(scale[axis]<=0)return false;
                          const transformed=transformForgeNode(vrNode,vrNode.value.position,nodeRotation(vrNode),scale);
                          return changeNode(node=>node.value.id===transformed.value.id?transformed:node,'Resize in VR')===true;
                        }}
                        onDuplicate={()=>!!(xrEditable&&vrNode&&duplicate())}
                        onRemove={()=>{if(!xrEditable||!vrNode)return false;remove();return true;}}
                        onHistory={kind=>{if(xrEditable)props.onImmersiveHistory?.(kind);}}
                        onSave={()=>props.onSave(true)}
                        onPlaytest={vrCanPlay?props.onImmersivePlaytest:undefined}
                      />}
                      <NativeTriggerVolumeOverlay project={project} mode={mode} enabled={activity.active&&cameraMode==='orbit'&&!assetBusy&&studioRole==null} snap={gridSnap?snap:0} onSelectScene={()=>{setSelected([]);setSelectedZone(null);setWorkshopSelected(null);}} onStart={()=>{nativeAiSelectionGuard.current=Infinity;}} onEnd={()=>{nativeAiSelectionGuard.current=performance.now()+250;}} notify={message=>notify(message,'info')}/>
                      <NativeAiStartOverlay project={project} mode={mode} enabled={cameraMode==='orbit'&&!assetBusy&&studioRole==null} snap={gridSnap?snap:0}
                        onSelectScene={()=>{setSelected([]);setSelectedZone(null);setWorkshopSelected(null);}}
                        onStart={()=>{nativeAiSelectionGuard.current=Infinity;}} onEnd={()=>{nativeAiSelectionGuard.current=performance.now()+250;}}
                        notify={message=>notify(message,'info')}/>
                      <WorkshopScene
                        textures={textures}
                        project={project}
                        snapshot={snapshot}
                        onError={(message) => notify(message, 'error')}
                        meshes={workshopMeshes}
                        selected={workshopSelected}
                        onSelect={(id) => {
                          setNativeAiStart(value=>value?.active?{...value,active:false}:value);
                          setWorkshopSelected(id);
                          setSelected([]);
                          inspector.show('details');
                        }}
                        onTransform={(object) =>
                          edit(
                            {
                              ...latestProject.current,
                              scene: latestProject.current.scene.map((value) =>
                                value.id === object.id ? object : value,
                              ),
                            },
                            'Transform custom model',
                          )
                        }
                        mode={mode}
                        snap={gridSnap ? snap : 0}
                      />
                      {!xrActive&&pickups.map(item=><PickupMarker key={item.id} item={item} active={pickup===item&&studioRole===null&&cameraMode==='orbit'&&!assetBusy&&activity.active}
                        mode={mode} snap={gridSnap?snap:0} choose={()=>selectPickup(item.id)} change={movePickup}
                        start={()=>{nativeAiSelectionGuard.current=Infinity}} end={()=>{nativeAiSelectionGuard.current=performance.now()+250}}/>)}
                      {project.audioPreview?.emitters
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
                            <meshBasicMaterial color="#89e4ef" wireframe />
                          </mesh>
                        ))}
                    </>
                  )}
                  showHillAreas={showHillAreas}
                  showGameRoutes={showGameRoutes}
                  snapshot={snapshot}
                  selected={selected}
                  framePoint={pickup?.position ?? workshop?.position ?? project.firefight?.spawnZones.find(zone => zone.id===selectedZone)?.position}
                  onSelect={(id,additive) => select(id,additive,!outlinerOpen)}
                  geometrySelection={sourceSurface}
                  geometryPart={sourceBrush && partVertices && !surfaceBusy && !bspBusy && studioRole !== 'viewer'
                    ? {brush:sourceBrush, vertices:partVertices} : undefined}
                  onGeometryMove={moveSurface}
                  onGeometrySelect={(selection, point) => {
                    if (performance.now() < nativeAiSelectionGuard.current) return;
                    if (!editableGeometryCurrent || !workshopSurfaceSelection(doc.workshop, selection)) return;
                    setSurfaceSelection({...selection, point});
                    setSelected([]);
                    setSelectedZone(null);
                    setWorkshopSelected(null);
                    setTab('properties');
                    inspector.show('details');
                  }}
                  onTransform={(updated,asCopy) => {
                    try {
                      let snapped: ForgeNode[] = updated;
                      const only = updated[0];
                      if (meshSnap && mode === 'translate' && updated.length === 1 && only.type === 'brush') {
                        const hit = snapBrushToAuthoredMesh(only.value, doc.geometry);
                        if (hit) {
                          notify(
                            `Aligned ${hit.kind === 'cave-rim' ? 'matching cave rims' : hit.kind === 'terrain-edge' ? 'matching terrain tile edges' : 'source brush faces'}; exact matching cave rims and terrain borders are joined by the source generator. Halo collision remains unverified.`,
                          );
                          snapped = [{ type: 'brush', value: { ...only.value, position: hit.position } }];
                        }
                      }
                      const byId = new Map(snapped.map((node) => [node.value.id, node]));
                      if(asCopy){const copied=appendForgeNodes(doc,snapped);commit(copied.document,`Duplicate and move ${copied.ids.length} object(s)`);setSelected(copied.ids);return;}
                      commit(
                        mapForgeNodes(doc, (node) => byId.get(node.value.id) ?? node),
                        `Transform ${updated.length} object(s)`,
                      );
                    } catch (e) {
                      notify(String(e), 'error');
                    }
                  }}
                  mode={mode}
                  snap={gridSnap ? snap : 0}
                  grid={grid}
                  wireframe={wireframe}
                  cutaway={cutaway}
                  cameraMode={cameraMode}
                  spawnModelSource={spawnModelSource ?? undefined}
                  actorId={actorId}
                  walkCollision={walkCollision}
                  wrlOverlay={wrlStale ? null : wrlParse.value}
                  showWrlOverlay={wrlVisible && !wrlStale}
                  focusWrlOverlay={wrlFocus && !wrlStale}
                  frame={frame}
                  errors={errors}
                  dropPoint={dropPoint} floorPoint={floorPoint}
                  ghost={ghost}
                  zones={project.firefight?.spawnZones ?? []}
                  selectedZone={selectedZone}
                  onZoneSelect={(id) => {
                    setSelectedZone(id);
                    setSelected([]);
                    setTab('firefight');
                  }}
                  onZoneMove={(id, position) => {
                    if (project.firefight)
                      commitZoneEdit(project,{
                        ...project.firefight,
                        spawnZones:project.firefight.spawnZones.map(zone=>zone.id===id?{...zone,position}:zone),
                      },'Move AI spawn zone');
                  }}
                  onError={(message) => notify(message, 'error')}
                />
                {nativeVolume?.active&&<div className="viewport-object-actions" role="status"><strong>Trigger area · {nativeVolume.original.name}</strong><span>Source geometry proposal · Move/Rotate/Size, then review</span><button disabled={cameraMode!=="orbit"||assetBusy} onClick={()=>setNativeVolume({...nativeVolume,focus:Date.now()})}>Frame trigger area</button>{props.onReviewTrigger&&<button onClick={props.onReviewTrigger}>Review trigger source</button>}<button onClick={()=>setNativeVolume({...nativeVolume,locked:!nativeVolume.locked})}>{nativeVolume.locked?"Unlock trigger handles":"Lock trigger handles"}</button><button onClick={()=>setNativeVolume({...nativeVolume,active:false})}>Hide trigger handles</button></div>}
                {nativeAiStart?.active&&<div className="viewport-object-actions" role="status">
                  <strong>{nativeAiStart.kind==='firing'?'AI firing draft':nativeAiStart.kind==='patrol'?'AI patrol draft':'AI start draft'} · {nativeAiStart.encounterName} / {nativeAiStart.kind==='firing'?'Group '+nativeAiStart.group?.toUpperCase():nativeAiStart.squadName} / {nativeAiStart.start}</strong>
                  <span>{nativeAiStart.kind==='firing'?'Unsaved XYZ/group proposal · Move (W), then review in Native source controls':'Unsaved pose · Move (W) / Rotate (E), then review in Native source controls'}</span>
                  <button disabled={cameraMode!=='orbit'||assetBusy} onClick={()=>setNativeAiStart({...nativeAiStart,focus:Date.now()})}>{nativeAiStart.kind==='firing'?'Frame AI firing position':nativeAiStart.kind==='patrol'?'Frame AI patrol point':'Frame AI start'}</button>
                  {props.onReviewAiStart&&<button onClick={props.onReviewAiStart}>{nativeAiStart.kind==='firing'?'Review AI firing source':nativeAiStart.kind==='patrol'?'Review AI patrol source':'Review AI start source'}</button>}
                  <button onClick={()=>setNativeAiStart({...nativeAiStart,active:false})}>Hide handles</button>
                </div>}
                {assetDrag.target && <span className="viewport-asset-drop-target" aria-hidden="true"
                  style={{left: assetDrag.target.x, top: assetDrag.target.y}} />}
                {assetDrag.dragging && (
                  <div className="viewport-asset-drop-hint">
                    {assetDrag.target ? 'Release to place' : 'Drag into the viewport'} · Esc cancels
                  </div>
                )}
                <div className="forge-viewport-badges">
                  {libraryDrop && !libraryDrop.placedId && <span role="status">Placing {libraryDrop.asset.name}…</span>}
                  <Pill tone={preflight.ready ? 'green' : 'amber'}>
                    {previewBusy
                      ? 'Updating geometry…'
                      : preflight.ready
                        ? 'Current geometry validated'
                        : 'Source preflight pending / blocked'}
                  </Pill>
                  {wrlSource && (
                    <Pill tone={wrlStale ? 'amber' : 'green'}>
                      Halo Tool WRL{' '}
                      {wrlStale
                        ? 'STALE · reimport after build'
                        : `${wrlParse.value?.segments.length ?? 0} edges / ${wrlParse.value?.faces.length ?? 0} faces`}
                    </Pill>
                  )}
                  {cutaway && <Pill>Roof hidden in editor only</Pill>}
                  {cameraMode === 'walk' && (
                    <Pill tone={walkCollision && snapshot ? 'green' : 'amber'}>
                      Source collision {walkCollision && snapshot ? 'simulation ON' : 'OFF / pending'} · NOT
                      Halo physics
                    </Pill>
                  )}
                  <Pill>
                    Grid snap {gridSnap ? `${snap}u` : 'off'} · Mesh snap {meshSnap ? 'on' : 'off'}
                  </Pill>
                  <span
                    className="forge-axis-legend"
                    aria-label="Move gizmo: X red, Y green, Z blue"
                    title="Select a brush or asset, choose Move (W), and drag one colored arrow to adjust a single coordinate. Changes update source geometry and the next live collision preview."
                  >
                    <b className="gs-axis-x">X</b>
                    <b className="gs-axis-y">Y</b>
                    <b className="gs-axis-z">Z</b> gizmo
                  </span>
                  {terrainJoins.length > 0 && (
                    <>
                      <Pill tone="green">
                        {terrainJoins.length} terrain source seam{terrainJoins.length === 1 ? '' : 's'}
                      </Pill>
                      <HelpTip help={describeTerrainJoins(doc)} />
                    </>
                  )}
                </div>
                {cameraMode === 'walk' && (
                  <button
                    className="forge-enter-walk"
                    title="Click to lock mouse and walk on locally generated source mesh. W/A/S/D moves; Shift sprints; Escape releases. No live connection to Halo."
                  >
                    Enter walk sandbox · Esc releases
                  </button>
                )}
                {sourceSurface && cameraMode !== 'walk' && cameraMode !== 'machinima' && <div className="forge-source-actions" data-source-face={sourceSurface.faceId}>
                  <strong>{sourceBrush?.name}</strong>
                  <div role="group" aria-label="BSP selection">
                    {(['face', 'edge', 'vertex'] as const).map(mode =>
                      <button key={mode} type="button" aria-pressed={surfaceMode === mode} disabled={surfaceBusy}
                        onClick={() => setSurfaceMode(mode)}>{mode === 'face' ? 'Face' : mode === 'edge' ? 'Edge' : 'Vertex'}</button>)}
                  </div>
                  <select aria-label="Edit selected source geometry" value="" onChange={e => editSurface(e.target.value as BspTool)}>
                    <option value="" disabled>Edit geometry…</option>
                    <optgroup label="Reshape editable source">
                      <option value="face">Extrude face</option>
                      <option value="clip">Cut / clip volume</option>
                    </optgroup>
                    <optgroup label="Construct and finish">
                      <option value="drawSpace">Tunnel / cave passage</option>
                      <option value="drawSolid">Road / bridge slab</option>
                      <option value="material">Assign material / UVs</option>
                    </optgroup>
                  </select>
                  <button onClick={()=>setSurfaceSelection(null)}>Deselect surface</button>

                </div>}
                <div className="forge-viewport-note">
                  {cameraMode === 'fly'
                    ? 'Hold RMB + drag to look · RMB + WASD fly · R/F up/down · Shift boost'
                    : cameraMode === 'walk'
                      ? walkCollision
                        ? 'WASD walk · Shift sprint · Esc releases pointer · source mesh collision/gravity simulated (not Halo runtime).'
                        : 'WASD move · Source collision disabled: free camera translation.'
                      : 'Orbit: left-drag · Hold RMB + WASD to fly/look · wheel zoom · Shift-click multi-select'}
                  <br />
                  G: grid snap · M: mesh snap. Mesh snapping moves source geometry only; it never recompiles
                  collision or portals.
                  <br />
                  Halo placements load their actual world models from the preserved source map. Unavailable
                  model dependencies appear in the viewport status.
                </div>
                <LevelPanelShortcuts placement="viewport" />
              </div>
            </section>
            {library && (
              <WorkspacePanel id="map-sounds" label="Map sounds">
                <label>
                  Sound source map
                  <select
                    aria-label="QuickForge sound source map"
                    value={sourceId}
                    onChange={(event) => setSourceId(event.target.value)}
                  >
                    <option value="">Choose an imported source map</option>
                    {sources.map((source) => (
                      <option key={source.id} value={source.id}>
                        {source.title}
                      </option>
                    ))}
                  </select>
                </label>
                {sourceId && !sourceOpen ? (
                  <p className="subtle" role="status">
                    Loading source sound library…
                  </p>
                ) : sourceOpen?.inspection ? (
                  <MapSounds
                    expanded
                    key={sourceOpen.project.id}
                    project={project}
                    edit={edit}
                    projectId={sourceOpen.project.id}
                    inspection={sourceOpen.inspection}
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
            <LevelInspector state={inspector} tag={inspectorTag} scene={<RenderFeatures project={project} edit={props.edit} inline />}>
              {workshop ? (
                <WorkshopObjectFields
                  key={workshop.id}
                  object={workshop}
                  project={project}
                  onMaterialBinding={(name, materialId) => {
                    const current = latestProject.current,
                      doc = current.quickForge,
                      material = doc?.materials.find((m) => m.id === materialId);
                    if (!doc || !material?.shaderPath) return;
                    const existing = doc.materials.find((m) => m.name.toLowerCase() === name.toLowerCase());
                    edit(
                      {
                        ...current,
                        quickForge: {
                          ...doc,
                          materials: existing
                            ? doc.materials.map((m) =>
                                m.id === existing.id
                                  ? { ...m, shaderPath: material.shaderPath, color: material.color }
                                  : m,
                              )
                            : [...doc.materials, { ...material, id: crypto.randomUUID(), name }],
                        },
                      },
                      'Bind imported model material',
                    );
                  }}
                  update={(object) =>
                    edit(
                      {
                        ...latestProject.current,
                        scene: latestProject.current.scene.map((value) =>
                          value.id === object.id ? object : value,
                        ),
                      },
                      'Edit custom model',
                    )
                  }
                  remove={() => {
                    edit(
                      {
                        ...latestProject.current,
                        scene: latestProject.current.scene.filter((value) => value.id !== workshop.id),
                      },
                      'Remove custom model',
                    );
                    setWorkshopSelected(null);
                  }}
                />
              ) : (
              <aside className="forge-inspector">
                <div className="selection-details-header" aria-live="polite">
                  <strong>{chosen.length>1 ? `${chosen.length} objects selected` : pickup?.name ?? chosen[0]?.value.name ?? (selectedZone ? 'AI spawn zone' : pickedFace ? 'Terrain surface' : 'Map properties')}</strong>
                  {chosen.length===1 && <small>Placed instance · {nodeCategory(chosen[0])}</small>}
                  {chosen.length>1 && !group && <small>Select one object to edit its properties.</small>}
                  {canSnapSelection && chosen.some(node => node.value.visible && !node.value.locked) &&
                    <button type="button" title="Place the unlocked selection on supporting collision (End)"
                      disabled={!floorSnapAction} onClick={floorSnapAction ?? undefined}>Snap to floor</button>}
                  {chosen.length===1 && chosen[0].type==='placement' && chosen[0].value.sourceProjectId &&
                    <button type="button" onClick={() => openPlacementTag(chosen[0].value.id)}>Edit object definition</button>}
                </div>
                {tab==='properties'&&selectedDefinition?.tagId!=null&&selectedMaterialDocument?.history.current&&selectedMaterialDocument.inspection&&
                  <ViewportTags materialsOnly key={selectedDefinition.key} project={selectedMaterialDocument.history.current}
                    inspection={selectedMaterialDocument.inspection} requestedTagId={selectedDefinition.tagId} requestRevision={0} edit={edit} notify={notify}/>}
                <div className="forge-panel-tabs">
                  <button className={tab === 'palette' ? 'selected' : ''} onClick={() => setTab('palette')}>
                    Palette
                  </button>
                  <button
                    className={tab === 'properties' ? 'selected' : ''}
                    onClick={() => setTab('properties')}
                  >
                    Properties
                  </button>
                  <button
                    className={tab === 'firefight' ? 'selected' : ''}
                    onClick={() => setTab('firefight')}
                  >
                    Firefight
                  </button>
                  {doc.gameMode==='campaign'&&<button className={tab==='encounters'?'selected':''}
                    onClick={()=>{setCameraMode('orbit');setTab('encounters');}}>AI</button>}
                  <button
                    className={tab === 'sound' ? 'selected' : ''}
                    onClick={() => {
                      setTab('sound');
                      if (library) revealPanel('map-sounds');
                    }}
                  >
                    Sound
                  </button>
                </div>
                <div className="forge-inspector-scroll">
                  {tab === 'properties' && sourceBrush && pickedFace && <section className="terrain-material-inspector" aria-label="Terrain surface">
                    <div className="terrain-material-rows">
                      <div><span>BSP brush</span><strong>{sourceBrush.name}</strong></div>
                      <div><span>Surface</span><strong title={pickedFace.id}>Face {sourceBrush.faces.indexOf(pickedFace) + 1}</strong></div>
                      <div><span>Assigned material</span><strong>{pickedMaterial?.name ?? 'Unavailable'}</strong></div>
                      <div><span>Face UV tiling</span><strong>{pickedFace.uvScale.join(' × ')}</strong></div>
                    </div>
                    <button type="button" disabled={studioRole==='viewer'||bspBusy}
                      onClick={() => editSurface('material')}>Assign material to this surface</button>
                    <TerrainMaterialDetails project={materialOpen?.project ?? project} inspection={materialOpen?.inspection}
                      shader={pickedShader} shaderPath={pickedMaterial?.shaderPath}
                      onOpenShader={library && materialOpen && pickedShader
                        ? () => void library.onOpenSourceTag(materialOpen.project.id, pickedShader.id)
                        : undefined} />
                  </section>}
                  {tab==='encounters'&&(doc.gameMode!=='campaign'||studioRole==='viewer'
                    ?<p>{doc.gameMode!=='campaign'?'Choose Campaign in Map properties to place encounters.':'Only the editing participant can place AI starts.'}</p>
                    :<CampaignEncounters focusBrush={focusWorkshopBrush} sources={data.entries} documents={library?.documents} kitTarget={previewRoot} project={project} edit={edit} onSelectStart={selectEncounterStart} placing={!!encounterPlacement}
                      onPlaceStart={(place,repeatHint)=>{setEncounterMessage('');setEncounterPlacement({place,repeatHint});}}/>)}
                  {tab === 'sound' && !library && (
                    <>
                      <label>
                        Sound source map
                        <select
                          aria-label="QuickForge sound source map"
                          value={sourceId}
                          onChange={(e) => setSourceId(e.target.value)}
                        >
                          <option value="">Choose an imported source map</option>
                          {sources.map((source) => (
                            <option key={source.id} value={source.id}>
                              {source.title}
                            </option>
                          ))}
                        </select>
                      </label>
                      {sourceOpen?.inspection ? (
                        <MapSounds
                          key={sourceOpen.project.id}
                          project={project}
                          edit={props.edit}
                          projectId={sourceOpen.project.id}
                          inspection={sourceOpen.inspection}
                        />
                      ) : (
                        <p>
                          Open an imported map as a sound source. Emitter positions belong to this QuickForge
                          map; original audio stays in its preserved source project.
                        </p>
                      )}
                    </>
                  )}
                  {tab === 'palette' && (
                    <>
                      {!shelfTools&&pickupTool}
                      {(!shelfTools||doc.native||doc.workshop)&&<>
                      <div className="forge-panel-heading">
                        <strong>{doc.workshop ? 'Workshop geometry' : 'Original geometry'}</strong>
                        <Pill>Editable</Pill>
                        <HelpTip help="Drag to place a source brush, or click to add at the origin. Snap G/M governs alignment. All primitives regenerate a source mesh and undergo bounded validation; only Halo Tool/Invader can create verified game collision." />
                      </div>
                      {doc.workshop && (
                        <button onClick={() => setBspMode(true)}>Edit volumes in BSP Workshop</button>
                      )}
                      <div className="forge-brush-palette">
                        {(doc.workshop ? [] : (Object.keys(brushNames) as BrushKind[])).map((kind) => (
                          <button
                            key={kind}
                            {...draggable({ type: 'brush', kind })}
                            title={
                              kind === 'terrain'
                                ? 'Editable gridded terrain. Sculpt hills and align identical boundary samples with Mesh Snap (M). The walk sandbox uses its generated triangles; Halo collision needs Tool.'
                                : kind === 'caveTunnel'
                                  ? 'Hollow annular cave tunnel. Matching opposite-facing rims can source-weld. A cave-to-room entrance still needs CSG, portals and collision compilation.'
                                  : `${brushNames[kind]}: editable source geometry; choose this brush, then use Properties or the transform gizmo. Build requires compatible Halo Tool.`
                            }
                            onClick={() => add({ type: 'brush', kind })}
                          >
                            <Box size={19} />
                            <span>{brushNames[kind]}</span>
                          </button>
                        ))}
                      </div>
                      <p className="forge-hint">
                        Click to add at the origin, or drag onto a floor or surface. Resize using Properties
                        or the scale gizmo.
                      </p>
                      </>}
                      <div className="forge-panel-heading">
                        <strong>Scenario tools</strong>
                        <HelpTip help="Spawn points, objective markers and AI zones author scenario metadata. They do not create game entities until the scenario/tag pipeline compiles them." />
                      </div>
                      <div className="forge-brush-palette">
                        {!shelfTools&&<>
                        <button
                          {...draggable({ type: 'trigger' })}
                          title="Drag a trigger box onto the map. Resize it with the gizmo or Inspector, then choose a door action or edit its HaloScript in Logic / Events."
                          onClick={() => add({type:'trigger'},chosen[0]?.value.position??doc.spawns[0]?.position??[0,0,0])}
                        >
                          <Box size={18} />Trigger volume
                        </button>
                        <button
                          title="Add a player starting marker to the scenario source; the Halo scenario must be compiled and tested for spawn validity."
                          {...draggable({ type: 'spawn' })}
                          onClick={() => add({ type: 'spawn' })}
                        >
                          <Users size={18} />
                          Player start
                        </button>
                        </>}
                        {objectiveItems.map(([kind, title]) => (
                          <button
                            key={kind}
                            {...draggable({ type: 'objective', kind })}
                            title={`Add a ${title} objective marker to the source scenario. Requires a compatible gametype and engine validation.`}
                            onClick={() => add({ type: 'objective', kind })}
                          >
                            <Flag size={17} />
                            {title}
                          </button>
                        ))}
                        {(!shelfTools||!project.firefight)&&<button
                          title="Place an editor Firefight AI zone. Actual AI encounters, navigation and networking must be built into the Halo scenario and verified in-game."
                          {...draggable({ type: 'zone' })}
                          onClick={() => add({ type: 'zone' })}
                        >
                          <Flag size={17} />
                          AI spawn zone
                        </button>}
                      </div>
                      <div className="forge-gametype-panel">
                        <div className="forge-panel-heading">
                          <strong>Halo CE game modes</strong>
                          <HelpTip help="A Halo 1 multiplayer scenario can support all five classic modes simultaneously. Map objective flags define actual gameplay areas; selection of a game type alone does not add flags or native game rules." />
                        </div>
                        <p className="forge-hint">
                          Click a mode to work on it. These checks reflect EDITABLE source only; Sapien, Tool
                          and real gameplay must still confirm the netgame records.
                        </p>
                        <button
                          type="button"
                          className="small-button"
                          title="Create a read-only five-mode manual QA checklist for Sapien, Tool, live map loading and two-client tests. Every test is NOT RUN; no game results are invented."
                          onClick={() => {
                            try {
                              const plan = makeFiveModeTestPlan(doc);
                              const name =
                                doc.name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'guilty_spark';
                              downloadLocalText(
                                `${name}_five_mode_test_plan.json`,
                                JSON.stringify(plan, null, 2),
                                'application/json;charset=utf-8',
                              );
                              notify(
                                'Five stock Halo 1 game-mode QA plan exported. All 20 live checks are NOT RUN; use Creator Studio to record real evidence.',
                              );
                            } catch (e) {
                              notify(`Five-mode QA plan refused: ${String(e)}`, 'error');
                            }
                          }}
                        >
                          Export five-mode manual QA plan (.json)
                        </button>
                        <div className="forge-panel-heading">
                          <strong>Spawn layout · source review</strong>
                          <HelpTip help="Reclaimers/Bungie spawn design guidance, not a simulation of Halo spawn collision or CTF scoring. Historic recommendation: 16 per team, with real game testing required." />
                        </div>
                        <p className="forge-hint">
                          {doc.spawns.length} authored starts · CTF red {spawnReview.ctfTeamEligible.red} /
                          blue {spawnReview.ctfTeamEligible.blue} · {spawnReview.totalFindings} advisory
                          finding(s). <strong>Not tested in Halo.</strong>
                        </p>
                        <button
                          type="button"
                          className="small-button"
                          title="Export a bounded, non-executable source-only spawn layout review; does not include coordinates or copied game content."
                          onClick={() => {
                            try {
                              const filename =
                                doc.name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'guilty_spark';
                              downloadLocalText(
                                `${filename}_spawn_review.json`,
                                JSON.stringify(spawnReview, null, 2),
                                'application/json;charset=utf-8',
                              );
                              notify(
                                'Spawn source-review JSON exported; validate real spawns and CTF team safety in Halo before signoff.',
                              );
                            } catch (e) {
                              notify(`Spawn review export failed: ${String(e)}`, 'error');
                            }
                          }}
                        >
                          Export spawn layout review (.json)
                        </button>
                        {spawnReview.findings.length > 0 && (
                          <details>
                            <summary>Spawn design cautions · {spawnReview.totalFindings}</summary>
                            {spawnReview.findings.map((finding, index) => (
                              <button
                                type="button"
                                className="forge-issue"
                                key={`${finding.code}-${index}`}
                                title="Focus the source marker(s), then manually verify in Sapien and Halo"
                                onClick={() => {
                                  if (finding.ids.length) {
                                    setSelected(finding.ids);
                                    setTab('properties');
                                  }
                                }}
                              >
                                <strong>
                                  {finding.severity}: {finding.code}
                                </strong>
                                <span>{finding.message}</span>
                              </button>
                            ))}
                            {spawnReview.omittedFindings > 0 && (
                              <p className="forge-hint">
                                {spawnReview.omittedFindings} additional cautions not displayed.
                              </p>
                            )}
                          </details>
                        )}
                        <div className="forge-gametype-matrix">
                          {gameChecklist.map((entry) => (
                            <button
                              type="button"
                              key={entry.mode}
                              className={doc.gameMode === entry.mode ? 'active' : ''}
                              title={
                                entry.notes.length
                                  ? entry.notes.join('; ')
                                  : 'Source-only marker checklist passes; game not yet tested.'
                              }
                              onClick={() =>
                                commit({ ...doc, gameMode: entry.mode }, `Select ${entry.label} map rules`)
                              }
                            >
                              <span>{entry.label}</span>
                              <span>{entry.ready ? 'Source checks ✓' : `${entry.notes.length} checks`}</span>
                            </button>
                          ))}
                        </div>
                        <div className="forge-brush-palette">
                          {!doc.native&&multiplayer&&['Red','Blue'].map((label,team)=>
                            <button type="button" key={team} {...draggable({type:'ctfBase',team})}
                              title="Drag to a flat floor for a flag and four CTF starts. Click to use the center of the view."
                              onClick={()=>pointerDrop.current({type:'ctfBase',team},viewPoint()??null)}>
                              <Flag size={17}/> {label} CTF base
                            </button>)}
                          {multiplayer&&!doc.native&&!doc.objectives.some(o=>o.kind==='raceCheckpoint')&&
                            <button type="button" {...draggable({type:'raceLoop'})} onClick={()=>addRaceLoop()}
                              title="Place four movable checkpoints on a flat floor, 8 units apart">
                              <Flag size={17}/> Add Race loop · drag into map
                            </button>}
                          <button
                            type="button"
                            title="Place four editable hill boundary markers as a 5×5 convex square with one shared usage ID. Each corner is movable with XYZ arrows. Compiled Halo CE King game rules read these flags."
                            ref={hillTool}
                            {...draggable({ type: 'hillPolygon' })}
                            onClick={() => addPolygonHill()}
                          >
                            <Flag size={17} /> Add four-corner hill · drag into map
                          </button>
                          <button
                            type="button"
                            title="Create one entrance and one exit on a fresh Halo CE teleporter channel, in a single undoable project edit. Endpoints must be moved and verified for collision and loop safety."
                            {...draggable({ type: 'teleportPair' })}
                            onClick={() => addTeleportPair()}
                          >
                            <Flag size={17} /> Add linked teleporter pair
                          </button>
                          <button
                            type="button"
                            title="Opt unlocked player starts into the five stock Halo CE multiplayer modes. Review teams/locations; this does not validate engine spawn clearance."
                            disabled={!doc.spawns.some(s=>!s.locked&&!s.gameModes.includes('allGames'))}
                            onClick={enableAllGameStarts}
                          >
                            <Users size={17} /> Starts: all five modes
                          </button>
                        </div>
                        <p className="forge-hint">
                          King: one marker = 2×2 zone; 3–8 markers with the same hill ID = convex area.{' '}
                          <strong>Never use exactly two.</strong> Crazy King needs multiple hill groups. Race
                          checkpoints use consecutive IDs (0–31); Race vehicle markers are separate (maximum
                          16). Teleporter entrances/exits share channel 0–15; both ends are required.
                        </p>
                        {hillAreas(doc.objectives).map((a) => (
                          <p key={a.usageId} className="forge-hint">
                            Hill {a.usageId}: {a.markerIds.length} point{a.markerIds.length === 1 ? '' : 's'}{' '}
                            ·{' '}
                            {a.valid
                              ? a.shape === 'single'
                                ? '2×2 single point'
                                : 'convex polygon'
                              : 'INVALID / cannot export'}
                          </p>
                        ))}
                        {netgameIssues.length > 0 && (
                          <details open={netgameBlocked}>
                            <summary title="Review engine-critical netgame flag integrity. Severe errors block safe export.">
                              Netgame check · {netgameIssues.filter((i) => i.severity === 'error').length}{' '}
                              blockers / {netgameIssues.filter((i) => i.severity === 'warning').length}{' '}
                              cautions
                            </summary>
                            {netgameIssues.map((i, n) => (
                              <button
                                type="button"
                                key={`${i.code}-${n}`}
                                className={`forge-issue ${i.severity}`}
                                onClick={() => {
                                  if (i.ids.length) {
                                    setSelected(i.ids);
                                    setTab('properties');
                                  }
                                }}
                              >
                                <strong>
                                  {i.severity}: {i.code}
                                </strong>
                                <span>{i.message}</span>
                              </button>
                            ))}
                          </details>
                        )}
                      </div>
                      <div className="forge-panel-heading">
                        <strong>Imported Halo tag references</strong>
                        <HelpTip help="Imported .map cache references identify real weapon, vehicle, character and scenery tag paths. A tag reference is not a .tag file; use verified extraction and build workflows to transfer game assets." />
                      </div>
                      <label className="forge-field">
                        Source project
                        <select
                          aria-label="Asset source project"
                          value={sourceId}
                          onChange={(e) => setSourceId(e.target.value)}
                        >
                          <option value="">Import a Halo map first</option>
                          {sources.map((entry) => (
                            <option key={entry.id} value={entry.id}>
                              {entry.title} · cache {entry.version}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="forge-source-transfer">
                        <p className="forge-hint">
                          Transfer references between compatible local maps. Exact source SHA-256, cache
                          version, class, path, and tag ID are checked. This does <strong>not</strong> extract
                          binary Halo tags.
                        </p>
                        <div className="forge-transfer-buttons">
                          <button
                            title="Export tag identities and dependency metadata, not the .tag bytes. Compatible maps must verify the original source SHA-256."
                            type="button"
                            className="small-button"
                            disabled={!sourceOpen || !filteredAssets.length}
                            onClick={() => {
                              try {
                                if (!sourceOpen) throw new Error('Select an imported map');
                                const bundle = createTagExchangeBundle(
                                  sourceOpen,
                                  filteredAssets.slice(0, 128).map((asset) => asset.tagId),
                                );
                                downloadLocalText(
                                  `gs_tag_refs_${sourceOpen.inspection!.sha256.slice(0, 10)}.json`,
                                  JSON.stringify(bundle, null, 2),
                                  'application/json',
                                );
                                notify(
                                  `Exported ${bundle.tags.length} tag identities and dependencies (references only, not game data).`,
                                );
                              } catch (e) {
                                notify(`Export rejected: ${String(e)}`, 'error');
                              }
                            }}
                          >
                            Export visible refs
                          </button>
                          <button
                            title="Load a previously exported tag-reference JSON and verify it against this exact source map. Does not import model/tag binaries."
                            type="button"
                            className="small-button"
                            disabled={!sourceOpen}
                            onClick={() => exchangePicker.current?.click()}
                          >
                            Import refs
                          </button>
                          {referenceFilter && (
                            <button
                              type="button"
                              className="small-button"
                              onClick={() => setReferenceFilter(null)}
                            >
                              Clear filter
                            </button>
                          )}
                        </div>
                        <input
                          ref={exchangePicker}
                          type="file"
                          accept=".json,application/json"
                          hidden
                          aria-label="Import tag reference JSON"
                          onChange={(event) => {
                            const file = event.currentTarget.files?.[0];
                            event.currentTarget.value = '';
                            if (!file) return;
                            if (!sourceOpen || file.size > 524288 || !file.size) {
                              notify('Select a source map and a JSON manifest under 512 KiB.', 'error');
                              return;
                            }
                            const expected = sourceOpen.inspection?.sha256;
                            void file
                              .text()
                              .then((text) => {
                                if (
                                  currentSourceId.current !== sourceOpen.project.id ||
                                  sourceOpen.inspection?.sha256 !== expected
                                )
                                  throw new Error('Map source changed during import');
                                const bundle = parseTagExchangeBundle(text);
                                const resolved = resolveTagExchangeBundle(bundle, sourceOpen);
                                if (resolved.missing.length)
                                  throw new Error(
                                    `${resolved.missing.length} tag identities could not be verified against this exact map`,
                                  );
                                const allowable = new Set(
                                  resolved.matched
                                    .filter((tag) => assets.some((a) => a.tagId === tag.id))
                                    .map((tag) => tag.id),
                                );
                                if (!allowable.size)
                                  throw new Error('No placeable tag references in this bundle');
                                setReferenceFilter(allowable);
                                notify(
                                  `${allowable.size} exact source tag references available in the palette. ${resolved.unresolvedDependencies} dependencies need extraction/review; game content was not imported.`,
                                );
                              })
                              .catch((error) =>
                                notify(`Reference import rejected: ${String(error)}`, 'error'),
                              );
                          }}
                        />
                        {referenceFilter && (
                          <p className="forge-hint">
                            Reference shelf: {referenceFilter.size} verified tags. Click or drag a tag below
                            to place its source reference.
                          </p>
                        )}
                      </div>
                      <div className="search-input">
                        <Search size={13} />
                        <input
                          aria-label="Search asset palette"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder="Search actual tag paths…"
                        />
                      </div>
                      <select
                        aria-label="Asset class"
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                      >
                        <option value="all">All placeable classes</option>
                        {(
                          [
                            ['weap', 'Weapons'],
                            ['eqip', 'Equipment / powerups'],
                            ['vehi', 'Vehicles'],
                            ['scen', 'Scenery'],
                            ['mach', 'Doors & devices'],
                            ['ctrl', 'Control terminals'],
                            ['bipd', 'Characters'],
                            ['itmc', 'Item collections'],
                          ] as const
                        ).map(([id, name]) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                      </select>
                      {assetError && <Notice>{assetError}</Notice>}
                      <p className="forge-hint">
                        These are real source tag references. Extraction, dependencies and target
                        compatibility are checked by the build; no Halo model is substituted.
                      </p>
                      <div className="forge-asset-palette">
                        {filteredAssets.slice(0, 150).map((asset) => (
                          <button
                            key={asset.key}
                            {...draggable({ type: 'asset', key: asset.key })}
                            onClick={() => add({ type: 'asset', key: asset.key })}
                            title={asset.path}
                          >
                            <span className="tag-class">{asset.class}</span>
                            <span>
                              <strong>{asset.name}</strong>
                              <small>{asset.path}</small>
                              <em>Cache {asset.cacheVersion} · source world model</em>
                            </span>
                          </button>
                        ))}
                      </div>
                      {filteredAssets.length > 150 && (
                        <p className="forge-hint">
                          Showing 150 of {filteredAssets.length}. Narrow the search to find another tag.
                        </p>
                      )}
                      {!filteredAssets.length && (
                        <p className="forge-hint">
                          No matching placeable tags. Select an imported source with the required content.
                        </p>
                      )}
                    </>
                  )}
                  {tab==='properties'&&campaignMission&&vrNode?.type==='trigger'&&vrNode.value.visible&&(
                    <section className="inspector-section" aria-label="Campaign objective">
                      <strong>Campaign objective</strong>
                      {selectedArrival?<p>Used by {selectedArrival.title}</p>
                        :missionEnds?.trigger==='manual'?<p>Change the final manual trigger before inserting an objective. Its script number must stay fixed.</p>
                        :doc.logic?.manualSource!=null?<p>Custom script source is active. Review it before generating objectives.</p>
                        :!xrEditable?<p>Use the editing window in orbit view to add objectives.</p>
                        :campaignMission.loadout?<button type="button" disabled={assetBusy||!!props.activeJob}
                          onClick={campaignMission.loadout}>Use campaign starting loadout</button>
                        :<>
                          <p>Complete this step when a player enters the area. {doc.logic?.handwrittenSources?.some(source=>source.content.startsWith(nativeMissionBinding))
                            ?'Keeps the current mission start.':missionActivation==='manual'?'The mission starts by script.':'The mission starts with the map.'}</p>
                          <div className="button-row">
                            <button type="button" disabled={addingArrival||assetBusy||!!props.activeJob} onClick={()=>void addArrival(false)}>{missionEnds?'Add before ending':'Add objective'}</button>
                            {!missionEnds&&<button type="button" disabled={addingArrival||assetBusy||!!props.activeJob} onClick={()=>void addArrival(true)}>End mission here</button>}
                          </div>
                        </>}
                      {props.onImmersiveWorkspace&&<button type="button" disabled={addingArrival} onClick={()=>{
                        writeMapSession(project.id,'creator-studio-pane','mission');
                        if(selectedArrival)writeMapSession(project.id,'creator-mission-expanded',{
                          ...readMapSession<Record<string,boolean>>(project.id,'creator-mission-expanded',{}),[selectedArrival.id]:true});
                        props.onImmersiveWorkspace?.('creator');
                      }}>Open Mission Director</button>}
                    </section>
                  )}
                  {tab==='properties'&&pickup&&<>
                    {!multiplayer&&<p role="alert">Power-ups need a multiplayer scenario. Switch modes or remove these pickups before building.</p>}
                    {studioRole!==null?<p>Edit power-ups outside Live Studio.</p>:<PowerupStudio kitTarget={kitTarget} pendingKit={pendingKit} inlineId={pickup.id} onDuplicate={duplicate} project={project} onSelect={selectPickup}
                      inspection={library?.documents.find(d=>d.id===project.id)?.inspection??null}
                      edit={(next,label)=>savePickups(next.powerups??[],label)} onBuild={configureBuildTools}/>}
                  </>}
                  {tab==='properties'&&!pickup&&group&&(
                    <fieldset key={chosen.map(n=>n.value.id).join('|')} disabled={!!group.locked||studioRole==='viewer'||props.immersiveWritable===false||assetBusy||!!encounterPlacement}>
                      <legend>{group.hill?'Hill':'Teleporter channel'} {group.index}</legend>
                      <h4>Group center</h4>
                      <div className="forge-vector">
                        {['X','Y','Z'].map((axis,i)=><label key={axis}>{axis}
                          <NumberField label={'Group center '+axis} value={group.center[i]} min={-2048} max={2048}
                            {...groupEdit('center',i)}/>
                        </label>)}
                      </div>
                      {group.hill?<div className="forge-vector">
                        {['Width','Depth'].map((name,i)=><label key={name}>{name}
                          <NumberField label={'Hill '+name.toLowerCase()} value={group.size[i]} min={.1} max={4096}
                            {...groupEdit('size',i)}/>
                        </label>)}
                      </div>:group.exit&&<label className="forge-field">Exit facing (degrees)
                        <NumberField label="Exit facing (degrees)" value={group.exit.facing*180/Math.PI}
                          min={-36000} max={36000} {...groupEdit('facing',2)}/>
                      </label>}
                      <p className="forge-hint">{group.locked?'Unlock '+group.locked.name+' to edit this group.':
                        group.hill?'Fixed King uses hill 0. Enable Moving hill in custom King rules to use multiple areas.':
                        'Moving the center keeps both ends linked. Select one end to move it separately.'}</p>
                    </fieldset>
                  )}
                  {tab === 'properties' && !pickup && chosen.length <= 1 && (
                    <ForgeProperties campaignEdit={studioRole==='viewer'?undefined:{project,edit}} projectId={project.id} waves={project.firefight?.waves} rounds={project.firefight?.rounds}
                      caveControls={caveControls}
                      readOnly={studioRole === 'viewer'}
                      missions={project.studio?.missions}
                      missionGatedExtraction={project.studio?.missions.some(beat=>beat.trigger==='forerunnerExtractionSettled')}
                      document={doc}
                      weaponPaths={project.nativeAssetImports?.filter(binding=>binding.tagClass==='weap').map(binding=>binding.nativePath)}
                      onBakeNative={bakeLighting}
                      chosen={chosen}
                      sculpt={{
                        radius:terrainRadius,setRadius:setTerrainRadius,
                        paintId,paintOptions,setPaintChoice,
                        strength:terrainStrength,setStrength:setTerrainStrength,
                        startHeights,alignTerrainStarts,
                        refine:steps=>{
                          if(!terrainTile)return false;
                          try{
                            const geometry=refineTerrain(doc.geometry,terrainTile.id,steps);
                            if(!commit({...doc,geometry},'Refine terrain grid'))return false;
                            setSculptError('');
                            return true;
                          }catch(error){setSculptError(String(error));return false;}
                        },
                        extend:(side,rise)=>{
                          if(!terrainTile)return;
                          try{
                            const tile=extendTerrain(doc.geometry,terrainTile.id,side,rise);
                            const room=doc.geometry.find(b=>b.kind==='room');
                            if(room&&room.rotation.every(v=>v===0)&&(
                              [0,1].some(i=>Math.abs(tile.position[i]-room.position[i])+
                                (Math.abs(Math.cos(tile.rotation[2]))*tile.dimensions[i]+Math.abs(Math.sin(tile.rotation[2]))*tile.dimensions[1-i])/2>=room.dimensions[i]/2-.001)
                              ||tile.position[2]+tile.dimensions[2]/2+Math.max(...tile.heights!)>=room.position[2]+room.dimensions[2]/2-.001))
                              throw Error('Enlarge the room on this side before extending the terrain.');
                            if(commit({...doc,geometry:[...doc.geometry,tile]},'Extend terrain')){
                              setSculptError('');select(tile.id,false,false);
                            }
                          }catch(error){setSculptError(String(error));}
                        },
                        stitch:()=>{
                          if(!terrainTile)return;
                          try{
                            const result=stitchTerrain(doc.geometry,terrainTile.id,terrainRadius);
                            setSculptError('');
                            if(result.geometry.every((t,i)=>t===doc.geometry[i])){
                              notify('All adjoining borders already match.','success');
                            }else if(commit({...doc,geometry:result.geometry},'Stitch connected terrain')){
                              notify('Joined '+result.borders+' borders across '+result.tiles+' terrain tiles.','success');
                            }
                          }catch(error){setSculptError(String(error));}
                        },
                        blend:target=>{
                          if(!terrainTile)return;
                          try {
                            const geometry=blendTerrainBorder(doc.geometry,terrainTile.id,target,terrainRadius);
                            commit({...doc,geometry},'Blend terrain border');
                            setSculptError('');
                          }catch(error){setSculptError(String(error));}
                        },
                        error:sculptError,apply:sculptAt,mode:activeSculpt?.mode,
                        setMode:mode=>setViewportSculpt(terrainTile&&mode?{id:terrainTile.id,mode}:null),
                      }}
                      changeNode={changeNode}
                      commit={commit}
                      notify={notify}
                      logicSource={validatedDoc === doc ? report?.logicPreview : undefined}
                      selectMarkers={ids=>setSelected(ids)}
                      onSelectLogic={id => { setSelected([id]); setTab('properties'); }}
                    />
                  )}
                  {tab === 'firefight' && (
                    <Firefight
                      project={project}
                      entries={data.entries}
                      edit={edit}
                      onSave={props.activeJob?undefined:()=>props.onSave()}
                      compact
                      selectedZone={selectedZone}
                      onSelectZone={(id) => {
                        setSelectedZone(id);
                        setSelected([]);
                      }}
                    />
                  )}
                </div>
              </aside>
              )}
            </LevelInspector>
          </>
        )}
      </div>
      <section ref={buildPanel} aria-label="QuickForge build & playtest" className={`forge-build-panel ${expandedBuild ? 'expanded' : ''}`}>
        <div className="forge-build-heading">
          <button className="forge-build-summary" title={expandedBuild?"Hide build details":"Show build details"} aria-expanded={expandedBuild} onClick={() => setExpandedBuild(!expandedBuild)}>
            <Hammer size={17} />
            <strong>{project.title}</strong>
            <Pill tone={attemptProblem ? 'amber' : playableId ? 'green' : 'muted'}>
              {props.activeJob
                ? (lastLog?.phase ?? 'Building')
                : staleReceipt && props.dirty
                  ? 'Last result · edits changed'
                  : receipt?.status === 'validated' && staleReceipt
                    ? 'Rebuild required'
                    : attemptProblem ? (attemptProblem.status==='cancelled' ? 'Build cancelled' : 'Build stopped')
                    : retainedId ? 'Map ready' : (receipt?.status ?? 'Not built')}
            </Pill>
            <span>
              {report
                ? `${report.vertices} vertices · ${report.triangles} triangles`
                : 'Geometry validation pending'}
            </span>
          </button>
          <LevelPanelShortcuts placement="status" />
          <div className="forge-build-actions">
            {buriedPlacement&&<button type="button" title={buriedPlacement.message}
              onClick={()=>focusBlockedPlacement(buriedPlacement.brushIds[0])}>{buriedPlacement.code==='DEVICE_INSIDE_SOLID'?'Locate buried device':'Locate buried pickup'}</button>}
            {!showBuildContent && attemptProblem?.status === 'failed' && structureMatches && showStructureErrors}
            {floorRepair&&<button type="button" disabled={assetBusy||studioRole==='viewer'||props.immersiveWritable===false||previewBusy||bspBusy}
              title="Lift unlocked hill and teleporter markers just above the floor. Undo restores their positions."
              onClick={()=>{if(latestProject.current.quickForge===doc&&commit(floorRepair.document,'Lift markers above the floor'))setSelected(floorRepair.ids);}}>
              Fix floor markers ({floorRepair.ids.length})
            </button>}
            {pickupIssue&&<button type="button" onClick={()=>selectPickup(pickups[0].id)} title={pickupIssue}>Review multiplayer pickups</button>}
            {['mccSteam','haloCustomEdition','chupathingyCe'].includes(buildRuntime)&&
              <RuntimeLiveRebuild project={project} runtimeId="openCe" toolbar={{
                allowCombat:buildRuntime==='mccSteam'&&!doc.native&&doc.gameMode==='campaign'&&!!doc.campaignEncounters?.length,
                connect:()=>props.onSetupFlavor('forerunner'),
                blocked:buildBlocked||assetBusy||studioRole==='viewer'?
                  (pickupIssue||ceReview||preflight.blockers[0]||'Finish active edits and resolve build checks in the editing window.'):''
              }}/>}

            {doc.template==='vrCampaign' && doc.gameMode==='campaign' && !activeBuildTarget && (
              <button onClick={()=>{
                writeMapSession(project.id,'tools.targetsOpen',true);
                setExpandedBuild(true);
                requestAnimationFrame(()=>buildPanel.current?.querySelector<HTMLSelectElement>('.gs-build-targets select')?.focus());
              }}>Set up campaign build</button>
            )}
            <button
              disabled={sourceBlocked}
              title={
                preflight.ready && !scenarioRiskErrors && !netgameBlocked
                  ? 'Export validated JMS sources in an isolated staging folder; not a playable Halo cache.'
                  : preflight.blockers.join(' ')
              }
              onClick={() => void exportSources()}
            >
              <Download size={14} />
              {exporting ? 'Exporting…' : 'Export JMS sources'}
            </button>
            {ceReview?<button type="button" title={ceReview} onClick={showCeReview}>Review CE source tags</button>:<button
              className={multiplayer?'primary':undefined}
              disabled={buildBlocked}
              title={
                pickupIssue ? pickupIssue : preflight.ready && !scenarioRiskErrors && !netgameBlocked
                  ? 'Run the configured Halo Tool against an isolated build; compiler and game evidence remain required.'
                  : preflight.blockers.join(' ')
              }
              onClick={() => {
                if (!preflight.ready || scenarioRiskErrors || netgameBlocked) {
                  setBuildError(
                    [
                      ...preflight.blockers,
                      ...scenarioRisks.filter((x) => x.severity === 'error').map((x) => x.message),
                    ].join(' | '),
                  );
                  return;
                }
                setBuildError('');
                if(!mapFirst)setExpandedBuild(true);
                void props.onBuild().catch((e) => setBuildError(String(e)));
              }}
            >
              <Hammer size={14} />
              {props.activeJob ? 'Build running…' : 'Build map'}
            </button>}
            {lightingId&&<button type="button" className="small-button" aria-expanded={showLighting}
              onClick={()=>{setGpuBuild(showLighting?undefined:lightingId);setExpandedBuild(true);}}>
              GPU lightmaps
            </button>}
            {props.onConnectBuild && playableId && (
              <button type="button" className="small-button" disabled={!!props.activeJob}
                title="Open this validated cache in its own map tab. Use it as a base or donor in Construction."
                onClick={()=>props.onConnectBuild?.(project.id,playableId)}>
                Connect this build
              </button>
            )}
          </div>
        </div>
        {props.activeJob && (
          <div className="progress-track">
            <div style={{ width: `${Math.max(lastLog?.progress ?? 0, 2)}%` }} />
          </div>
        )}
        {showBuildContent && (
          <div className="forge-build-content">
            {showLighting&&lastLighting?.buildId===lightingId&&<small role="status">{lastLighting?.message}</small>}
            {showLighting&&<WorkshopLighting key={'lighting-'+lightingId} buildId={lightingId} project={project}
              previousPage={lastLighting?.buildId===lightingId?lastLighting?.key:undefined}
              onPageApplied={(key,label,restore)=>setLastLighting({buildId:lightingId,key,
                message:label+(restore?' restored.':' accepted.')+' Rebuild working tags after the last page.'})}
              epoch={props.epoch} active={activity.active} renderer={lightingRenderer} environment={doc.environment}/>}
            {attemptProblem && <div role="status" className="forge-attempt-problem" style={{overflowWrap:'anywhere'}}>
              <Notice>
                <strong>{attemptProblem.status==='cancelled'?'Last build cancelled':'Last build stopped'}</strong>
                {attemptProblem.blockers[0] && <div>{attemptProblem.blockers[0]}</div>}
                {attemptProblem.blockers[0]?.includes('Native dependency is missing') &&
                  <div>Restore the missing file in your editable tags folder or select the matching folder in Engine build targets. Then choose Build &amp; check playtest.</div>}
                {retainedId && <div>The previous verified map still matches this saved project. You can export it below.</div>}
              </Notice>
            </div>}
            <div className="forge-build-toolbar">
            {project && (
              <BuildTargets
                project={project}
                defaults={data.settings}
                onSave={props.onSave}
                onChange={(p) => props.edit(p, 'Configure engine build targets')}
              />
            )}
              <div className="forge-build-config">
                <label>
                  Build target
                  <select
                    aria-label="Build runtime target"
                    disabled={!!activeBuildTarget}
                    value={buildRuntime}
                    onChange={(e) =>
                      commit(
                        { ...doc, runtimeId: e.target.value as RuntimeId },
                        'Change QuickForge runtime target',
                      )
                    }
                  >
                    {!forgeTargets[buildRuntime] && <option value={buildRuntime}>{runtimeNames[buildRuntime]}</option>}
                    {Object.entries(forgeTargets).map(([id, title]) => (
                      <option key={id} value={id}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Quality
                  <select
                    aria-label="Map build quality" value={doc.nativeLighting?.quality??doc.buildQuality}
                    onChange={(e) =>
                      commit(
                        setForgeQuality(doc,e.target.value as 'draft' | 'final'),
                        'Change build quality',
                      )
                    }
                  >
                    <option value="draft">Draft</option>
                    <option value="final">Final</option>
                  </select>
                </label>
                <HeaderRuntime label="Play / host" ariaLabel="QuickForge play and host runtime"
                  className="forge-play-runtime" value={playRuntime} onChange={setPlayRuntime} onSetupFlavor={props.onSetupFlavor}/>
              </div>
              <div className="analysis-actions">
                <button className="small-button" aria-label="Configure build tools" onClick={configureBuildTools}>
                  Build tools
                </button>
                <button className="small-button" aria-label="Runtime & host options" onClick={props.onRuntimes}>
                  Runtime &amp; host
                </button>
                {props.activeJob && (
                  <button
                    className="small-button"
                    onClick={() =>
                      void call('cancel_build', { jobId: props.activeJob }).catch((e) =>
                        notify(String(e), 'error'),
                      )
                    }
                  >
                    Cancel build
                  </button>
                )}
              </div>
            </div>
            {retainedId && !attemptProblem && <Notice tone="info">{receipt?.status==='validated'
              ? 'Lighting, export and Connect this build use the latest verified map revision.'
              : receipt?.status==='exported'
              ? 'JMS sources exported. Your verified map is still available below.'
              : 'The latest attempt did not produce a map. The previous verified build matches this saved project.'}</Notice>}
            {playableId ? (
              <MapExport key={'export-'+playableId} projectId={project.id} buildId={playableId} runtimeId={buildRuntime}
                onSave={props.shareBuild ? undefined : props.onSave} inline={props.shareBuild} />
            ) : props.shareBuild ? (
              <Notice tone="info">Save and build this map to create a mod ZIP.</Notice>
            ) : null}
            <details className="forge-build-details">
              <summary>Build details</summary>
              <div className="forge-hint" role="group" aria-label="Build tool paths">
                Halo Tool: {(activeBuildTarget ? activeBuildTarget.hekDirectory : data.settings.hekDirectory) || 'not configured'}
                <br />
                Source tag root: {kitTarget || 'not configured'}
                <br />
                Invader: {(activeBuildTarget ? activeBuildTarget.invaderDirectory : data.settings.invaderDirectory) || 'not configured'}
              </div>
              {doc.geometry.some(b => b.kind === 'caveTunnel') && (
                <Notice tone="info">
                  {caveReview.ports.length} tunnel ends · {caveReview.weldedPairs} {caveReview.weldedPairs === 1 ? 'joined pair' : 'joined pairs'} · {caveReview.unpaired.length} open ends
                  <p>Check both entrances before converting. Build and play to test the passage.</p>
                  {caveConversion}
                </Notice>
              )}
              {(caveSafety.error || (caveSafety.result?.issues.length ?? 0) > 0) && (
                <details className="forge-tool-diagnostics" open>
                  <summary>Check tunnel connections · {caveSafety.result?.issues.length ?? 0}</summary>
                  {caveSafety.error && (
                    <Notice tone="warning">Could not check tunnel connections. {caveSafety.error}</Notice>
                  )}
                  {caveSafety.result?.issues.slice(0, 16).map((issue, index) => (
                    <div key={`${issue.code}-${index}`} className={`forge-issue ${issue.severity}`}>
                      <span>{issue.message}</span>
                      <button
                        type="button"
                        className="small-button"
                        onClick={() => {
                          setSelected(issue.brushIds);
                          setTab('properties');
                        }}
                      >
                        Select affected pieces
                      </button>
                    </div>
                  ))}
                  {caveSafety.result?.corrections.map(snapCaveButton)}
                </details>
              )}
              <p className="forge-hint">
                Source export is not a compiled BSP or playable map. Packaging and launch require a validated
                target output. No host or lobby is simulated.
              </p>
            </details>
            <details className="forge-build-diagnostics" open={!!geometryError || !!buildError || !!receiptError || !preflight.ready || scenarioRiskErrors || receipt?.status === 'failed' || receipt?.status === 'blocked'}>
              <summary>Build checks &amp; diagnostics</summary>
              <Notice tone={preflight.ready ? 'info' : 'warning'}>
                Source integrity preflight:{' '}
                {preflight.ready
                  ? `${preflight.triangles} validated source triangles; editing session matches current Rust geometry report. Export is permitted, but playability is not verified.`
                  : preflight.blockers.join(' | ')}
              </Notice>
              {scenarioRisks.length > 0 && (
                <details className="forge-tool-diagnostics" open={scenarioRiskErrors}>
                  <summary title="Conservative checks against old scenario-editor failure modes: colliding player starts, conflicting tag origins, AI budgets and missing resources. Real game validation is still required.">
                    Legacy scenario safety · {scenarioRisks.filter((r) => r.severity === 'error').length}{' '}
                    blockers / {scenarioRisks.filter((r) => r.severity === 'warning').length} cautions
                  </summary>
                  {scenarioRisks.map((risk, index) => (
                    <div key={`${risk.code}-${index}`} className={`forge-issue ${risk.severity}`}>
                      <strong>
                        {risk.severity} · {risk.code}
                      </strong>
                      <span>{risk.message}</span>
                    </div>
                  ))}
                </details>
              )}
              {preflight.warnings.length > 0 && (
                <p className="forge-hint" title={preflight.warnings.join(' | ')}>
                  Source cautions: {preflight.warnings.length} · hover to read
                </p>
              )}
              {meshReview && (
                <details className="forge-tool-diagnostics" aria-label="BSP source topology review">
                  <summary title="Position-based seam analysis of current QuickForge source mesh; the Halo BSP compiler remains the authority.">
                    BSP source topology · {meshReview.boundaryEdges} open / {meshReview.nonManifoldEdges}{' '}
                    non-manifold / {meshReview.windingConflicts} winding-conflicted /{' '}
                    {meshReview.tJunctionEdges} possible T-junction edges
                  </summary>
                  <p className="forge-hint">
                    {meshReview.checkedTriangles} triangles across {meshReview.connectedShellCandidates}{' '}
                    connected source shell candidates ({meshReview.edgeClosedShellCandidates} edge-closed;{' '}
                    {meshReview.openShellCandidates} with exposed edges). {meshReview.degenerateTriangles}{' '}
                    collapsed triangles; {meshReview.duplicateFaces} duplicate faces; {meshReview.shortEdges}{' '}
                    short edges. Vertex-on-edge T-junction scan:{' '}
                    {meshReview.tJunctionScanComplete
                      ? 'complete within bounded budget'
                      : 'INCOMPLETE — do not interpret zero as clean'}{' '}
                    ({meshReview.tJunctionCandidatesChecked.toLocaleString()} point candidates checked).
                  </p>
                  <p className="forge-hint">
                    Flat-shaded vertices are matched by position for this read-only check. Open edges can be
                    intentional with special Halo materials; even an edge-closed source is NOT proven
                    watertight, collision-safe, portal-valid or playable. Inspect actual Halo Tool structure
                    logs and WRL results.
                  </p>
                  <div className="analysis-actions">
                    <button
                      className="small-button"
                      title="Export source-only counts and triangle indices tied to the current Rust source SHA-256. No map, coordinates, tag paths or game data are included."
                      onClick={() => {
                        try {
                          const payload = makeHaloBspSourceReport(report?.sourceSha256 ?? '', preflight);
                          const safeName =
                            (doc.name || 'source').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'source';
                          downloadLocalText(
                            `${safeName}_bsp_topology_review.json`,
                            JSON.stringify(payload, null, 2),
                            'application/json;charset=utf-8',
                          );
                        } catch (e) {
                          notify(String(e), 'error');
                        }
                      }}
                    >
                      Export BSP topology review
                    </button>
                    {(
                      [
                        ['Open edge', meshReview.exampleBoundaryTriangles],
                        ['Non-manifold edge', meshReview.exampleNonManifoldTriangles],
                        ['Winding conflict', meshReview.exampleWindingTriangles],
                        ['Possible T-junction', meshReview.exampleTJunctionTriangles],
                        ['Degenerate triangle', meshReview.exampleDegenerateTriangles],
                        ['Duplicate face', meshReview.exampleDuplicateTriangles],
                      ] as [string, number[]][]
                    ).map(([label, examples]) =>
                      examples.length ? (
                        <button
                          className="small-button"
                          key={label}
                          title={`Select the editable brush containing source triangle ${examples[0]}. No geometry is modified.`}
                          onClick={() => selectMeshDiagnosticTriangle(examples)}
                        >
                          Select {label.toLowerCase()} brush
                        </button>
                      ) : null,
                    )}
                  </div>
                </details>
              )}
              <div className="forge-tool-diagnostics">
                <div className="forge-panel-heading">
                  <strong>Halo Tool error geometry</strong>
                  <HelpTip help="Load a .wrl produced by Halo 1 Tool after a structure build. Its red/green/yellow error edges and faces appear on top of QuickForge. This is independent of the editor's simulated collision; repair source geometry and rerun Tool. Halo 2+ VRML 2 is not supported." />
                </div>
                <div className="analysis-actions">
                  {receipt?.structureWrl&&<>
                    {showStructureErrors}
                    {!structureMatches&&<small>Build again to see errors for the current geometry.</small>}
                  </>}
                  <button
                    className="small-button"
                    title="Read a local Halo 1 Tool .wrl (VRML 1.0). Never writes to source maps or runs Tool."
                    onClick={() => wrlPicker.current?.click()}
                  >
                    Import Tool .wrl
                  </button>
                  <button
                    className="small-button"
                    title="Read a saved local Halo Tool stdout/stderr log and associate it with the currently validated source revision. Editing the source invalidates this association."
                    onClick={() => toolLogPicker.current?.click()}
                  >
                    Inspect Tool log
                  </button>
                  {wrlSource && (
                    <>
                      <button
                        className="small-button"
                        title="Show or hide the read-only compiler error overlay."
                        disabled={wrlStale}
                        onClick={() => setWrlVisible((v) => !v)}
                      >
                        {wrlVisible ? 'Hide errors' : 'Show errors'}
                      </button>
                      <button
                        className="small-button"
                        title="Move the camera to imported compiler error geometry; press Frame arena to return."
                        disabled={wrlStale || !wrlParse.value}
                        onClick={frameToolErrors}
                      >
                        Frame errors
                      </button>
                      <button
                        className="small-button"
                        title="Forget local compiler diagnostic geometry, not the actual source files."
                        onClick={() => {
                          setWrlSource(null);
                          setWrlJobId(null);
                          setWrlFocus(false);
                          setWrlLoadedSourceHash(null);
                          setFrame((v) => v + 1);
                        }}
                      >
                        Clear WRL
                      </button>
                    </>
                  )}
                  {toolLog && (
                    <button
                      className="small-button"
                      onClick={() => {
                        setToolLog(null);
                        setToolLogLoadedSourceHash(null);
                      }}
                      title="Clear in-memory log classification and its source association only."
                    >
                      Clear log
                    </button>
                  )}
                </div>
                <input
                  hidden
                  type="file"
                  accept=".wrl"
                  ref={wrlPicker}
                  aria-label="Import Halo 1 Tool WRL diagnostic"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) void loadWrl(file);
                  }}
                />
                <input
                  hidden
                  type="file"
                  accept=".txt,.log,text/plain"
                  ref={toolLogPicker}
                  aria-label="Import Halo Tool log"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) void loadToolLog(file);
                  }}
                />
                {wrlSource && (
                  <label
                    className="forge-hint"
                    title="Halo 1 Tool WRL coordinates normally use source centimetres, while Guilty Spark works in world metres."
                  >
                    <input
                      type="checkbox"
                      checked={wrlCentimetres}
                      onChange={(event) => setWrlCentimetres(event.target.checked)}
                    />{' '}
                    Convert WRL centimetres into editor units (÷100)
                  </label>
                )}
                {wrlSource && !wrlStale && (
                  <p className="forge-hint">
                    {structureMatches && wrlJobId === receipt?.jobId
                      ? 'These errors came from the build for the current geometry.'
                      : 'Check that this file came from your current build before editing nearby shapes.'}
                  </p>
                )}
                {wrlStale && (
                  <Notice tone="warning">
                    {wrlJobId !== null
                      ? 'This overlay is hidden. Show errors again when the latest build report matches the current geometry.'
                      : 'The source geometry has changed since this WRL was loaded. Its overlay is hidden until you recompile and import fresh error geometry.'}
                  </Notice>
                )}
                {toolLogStale && (
                  <Notice tone="warning">
                    The source geometry changed after importing this Tool log (or validation was still
                    pending). Its findings are hidden until you recompile and import a current log.
                  </Notice>
                )}
                {wrlBrushMatch.value && (
                  <details className="forge-tool-diagnostics" aria-label="WRL source brush association">
                    <summary title="Approximate match of imported Tool WRL error geometry to current authored brush bounds; does not identify an exact fault or repair a BSP.">
                      Nearby shapes · {nearbyShapes.length}
                    </summary>
                    <p className="forge-hint">
                      Reviewed {wrlBrushMatch.value.sampledPrimitives} of{' '}
                      {wrlBrushMatch.value.totalPrimitives} Tool error primitives.{' '}
                      {wrlBrushMatch.value.ambiguousPrimitives} ambiguous and{' '}
                      {wrlBrushMatch.value.unmatchedPrimitives} outside the 0.25-unit search radius. Matching
                      is an unverified proximity hint, not source attribution; reimport after every geometry
                      change.
                    </p>
                    <div className="analysis-actions">
                      {nearbyShapes.map((candidate) => (
                        <button
                          type="button"
                          className="small-button"
                          key={candidate.brushId}
                          title={`Select probable source brush. ${candidate.diagnosticSamples} diagnostic samples; nearest ${candidate.closestDistance.toFixed(3)} editor units. This does not edit geometry.`}
                          onClick={() => {
                            if(doc.workshop?.brushes.some(b=>b.id===candidate.brushId)){
                              focusWorkshopBrush(candidate.brushId);
                              return;
                            }
                            setBspMode(false);
                            setSelected([candidate.brushId]);
                            setTab('properties');
                            notify(
                              'Selected a source brush near imported Tool WRL geometry. Check the actual Tool error and verify the source and units before editing.',
                            );
                          }}
                        >
                          Inspect{' '}
                          {candidate.name}{' '}
                          ({candidate.diagnosticSamples})
                        </button>
                      ))}
                    </div>
                  </details>
                )}
                {wrlBrushMatch.error && (
                  <Notice tone="warning">WRL-to-brush matching skipped: {wrlBrushMatch.error}</Notice>
                )}
                {wrlParse.error && <Notice>{wrlParse.error}</Notice>}
                {diagnosticError && <Notice>{diagnosticError}</Notice>}
                {toolLog && !toolLogStale && (
                  <>
                    <p className="forge-hint">
                      Tool log: {toolLog.diagnostics.length} known geometry messages; {toolLog.unclassified}{' '}
                      other warnings/errors. No parsed output establishes a playable map.
                    </p>
                    {toolLog.diagnostics.slice(0, 40).map((item, index) => (
                      <div className={`forge-issue ${item.level}`} key={`${item.line}-${index}`}>
                        <strong>
                          Line {item.line} · {item.code}
                        </strong>
                        <span>{item.message}</span>
                        <small>{item.action}</small>
                      </div>
                    ))}
                  </>
                )}
                {compilerTriage && (
                  <details className="forge-tool-diagnostics" aria-label="Halo Tool compiler attempt triage">
                    <summary title="User-associated local diagnostics; this report is NOT a verified build receipt or game-success certificate.">
                      Compiler triage ·{' '}
                      {compilerTriage.status === 'source-export-blocked'
                        ? 'Source blocked'
                        : compilerTriage.status === 'compiler-errors-observed'
                          ? 'Tool errors observed'
                          : 'Needs compiler/game verification'}
                    </summary>
                    <p className="forge-hint">
                      Source SHA-256: {compilerTriage.sourceSha256.slice(0, 12)}… ·{' '}
                      {compilerTriage.toolLog.knownMessages} recognized Tool messages ·{' '}
                      {compilerTriage.toolLog.unclassifiedMessages} unclassified ·{' '}
                      {compilerTriage.wrl.errorEdges} WRL edges / {compilerTriage.wrl.errorFaces} WRL faces.
                      Imported files are associated with the source by your selection, NOT cryptographically
                      linked to one native compiler run.
                    </p>
                    {compilerTriage.nextActions.map((action, i) => (
                      <p key={i} className="forge-hint">
                        {i + 1}. {action}
                      </p>
                    ))}
                    <div className="analysis-actions">
                      <button
                        className="small-button"
                        title="Export bounded failure counts and classifier codes, current source hash and next review actions. Excludes raw logs, filenames, paths, WRL coordinates, map bytes and assets. Does not claim the BSP compiled."
                        onClick={() => {
                          try {
                            const safeName =
                              (doc.name || 'source').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'source';
                            downloadLocalText(
                              `${safeName}_compiler_triage.json`,
                              JSON.stringify(compilerTriage, null, 2),
                              'application/json;charset=utf-8',
                            );
                          } catch (e) {
                            notify(String(e), 'error');
                          }
                        }}
                      >
                        Export sanitized compiler triage
                      </button>
                    </div>
                  </details>
                )}
              </div>

              {geometryError && <Notice>{geometryError}</Notice>}
              {(buildError || receiptError) && <Notice>{buildError || receiptError}</Notice>}
              {report?.issues.map((issue, i) => (
                <button
                  className={`forge-issue ${issue.severity}`}
                  key={`${issue.code}-${i}`}
                  onClick={() => {
                    if(issue.code==='PICKUP_INSIDE_SOLID'||issue.code==='DEVICE_INSIDE_SOLID'||(issue.code==='PLACEMENT_OUTSIDE_ROOM'&&doc.placements.some(p=>p.id===issue.brushIds[0]))){
                      focusBlockedPlacement(issue.brushIds[0]);
                      return;
                    }
                    const volume=doc.workshop?.brushes.find(b=>issue.brushIds.includes(b.id));
                    if(volume) {
                      focusWorkshopBrush(volume.id);
                      setExpandedBuild(false);
                      return;
                    }
                    setSelected(issue.brushIds);
                    setTab('properties');
                  }}
                  title={issue.code}
                >
                  <strong>
                    {issue.severity==='error'?'Fix before building':'Check before building'}
                  </strong>
                  <span>{roomPlacementProblem(doc,issue)??issue.message}</span>
                </button>
              ))}
              {receipt && (
                <>
                  <h3>Last native job · {receipt.status}</h3>
                  <p>
                    {(receipt.durationMs / 1000).toFixed(2)} seconds · {receipt.jobId}
                  </p>
                  {receipt.blockers.map((message, i) => (
                    <Notice key={i}>{message}</Notice>
                  ))}
                  {receipt.warnings.map((message, i) => (
                    <p className="forge-hint" key={i}>
                      {message}
                    </p>
                  ))}
                  {receipt.sources && (
                    <details>
                      <summary>Generated source paths and dependencies</summary>
                      <code>{receipt.sources.jmsPath}</code>
                      <code>{receipt.sources.scenarioPlanPath}</code>
                      <button onClick={()=>void call('reveal_folder',{kind:'quickforgeSources',id:project.id+':'+receipt.jobId}).catch(problem=>setBuildError(String(problem)))}>Open exported source folder</button>
                      <pre>
                        {JSON.stringify(
                          {
                            dependencies: receipt.sources.dependencies,
                            commands: receipt.sources.commands,
                            sourceSha256: receipt.sources.sourceSha256,
                            toolIdentities: receipt.toolIdentities,
                          },
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                  )}
                </>
              )}
              {projectLogs.length > 0 && (
                <div className="forge-job-log" role="log" aria-label="QuickForge build log">
                  {projectLogs.slice(-80).map((log, i) => (
                    <div key={i} className={log.severity}>
                      <strong>{log.phase}</strong> {log.message}
                    </div>
                  ))}
                </div>
              )}
            </details>
          </div>
        )}
      </section>
    </div>
  );
}

// Commit only complete words and tag paths. A trailing slash while typing
// is not a valid recovery snapshot. Save blurs focused fields before capture.
function ForgeSourceText({value,onCommit,placeholder,materialName=false}:{
  value:string;onCommit:(value:string)=>void;placeholder?:string;materialName?:boolean;
}) {
  const [draft,setDraft]=useState(value);
  const [warning,setWarning]=useState('');
  useEffect(()=>{setDraft(value);setWarning('');},[value]);
  function finish() {
    const next=draft.trim();
    setDraft(value);
    if(next===value)return;
    const invalid=materialName
      ? !/^[a-z0-9 _-]{1,31}$/i.test(next)
      : !!next&&(new TextEncoder().encode(next).length>240||next.split(/[\\/]/).some(part=>
          !part||/[. ]$|[<>:"|?*\x00-\x1f\x7f]/.test(part)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)));
    if(invalid){
      setWarning(materialName
        ? 'Name unchanged. Use 1–31 letters, digits, spaces, underscores or hyphens.'
        : 'Path unchanged. Enter a complete path relative to the tags folder, or clear the field.');
      return;
    }
    onCommit(next);
  }
  return <>
    <input value={draft} placeholder={placeholder} onChange={e=>{setDraft(e.target.value);setWarning('');}}
      onBlur={finish} onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setDraft(value);setWarning('');}
      }}/>
    {warning&&<small role="alert">{warning}</small>}
  </>;
}

function ForgeProperties({
  projectId,waves,rounds,
  caveControls,
  document: doc,
  weaponPaths,
  onBakeNative,
  chosen,
  changeNode,
  commit,
  notify,
  logicSource,
  onSelectLogic,selectMarkers,
  missions,missionGatedExtraction=false,campaignEdit,
  sculpt,
  readOnly,
}: {
  projectId:string;
  document: QuickForgeDocument;
  caveControls: import('react').ReactNode;
  readOnly: boolean;
  rounds?: number;
  waves?: readonly import('../firefight').WaveDefinition[];
  weaponPaths?: string[];
  onBakeNative:(quality:"draft"|"final")=>Promise<void>;
  chosen: ForgeNode[];
  changeNode: (update: (node: ForgeNode) => ForgeNode, description: string) => void;
  commit: (doc: QuickForgeDocument, description: string) => void;
  notify: Props['notify'];
  logicSource?: NativeLogicSource;
  campaignEdit?:import('./LogicEvents').CampaignAreaEdit;
  missions?:readonly import('../creatorStudio').MissionBeat[];
  missionGatedExtraction?:boolean;
  onSelectLogic: (id: string) => void;
  selectMarkers:(ids:string[])=>void;
  sculpt: {
    radius:number; setRadius:(value:number)=>void;
    strength:number; setStrength:(value:number)=>void;
    paintId:string; paintOptions:QuickForgeDocument['materials']; setPaintChoice:(id:string)=>void;
    error:string; mode?:TerrainTool;
    setMode:(mode:TerrainTool|null)=>void;
    startHeights?:Record<string,number>;
    alignTerrainStarts:(id?:string)=>void;
    refine:(steps:number)=>boolean;
    extend:(side:TerrainSide,rise:number)=>void;
    stitch:()=>void;
    blend:(target:string)=>void;
    apply:(x:number,y:number,mode:TerrainTool)=>void;
  };
}) {
  const node = chosen.length === 1 ? chosen[0] : null;
  const orderedMarker=node?.type==='objective'&&(node.value.kind==='raceCheckpoint'||node.value.kind==='oddball')?node.value:undefined;
  const orderedMarkers=orderedMarker?doc.objectives.filter(o=>o.kind===orderedMarker.kind)
    .sort((a,b)=>netgameUsageId(a)-netgameUsageId(b)):[];
  const orderedCount=orderedMarkers.length;
  function changeCourse(action:'reverse'|'aim'|'start'){
    if(!orderedMarker||readOnly)return;
    try{
      const next=editRaceCourse(doc,action,orderedMarker.id);
      if(next!==doc)commit(next,{reverse:'Reverse Race course',aim:'Aim checkpoints',start:'Move lap start'}[action]);
      else notify('The course already matches.','info');
    }catch(error){notify(String(error),'error');}
  }
  function changeOrder(index?:number){
    if(!orderedMarker||readOnly)return;
    try{
      const next=orderGameMarkers(doc,orderedMarker,index);
      if(next!==doc)commit(next,orderedMarker.kind==='raceCheckpoint'?'Reorder race checkpoints':'Reorder Oddball starts');
      else notify('The markers are already in order.','info');
    }catch(error){notify(String(error),'error');}
  }
  const linked=node?.type==='objective'?linkedMarkers(doc.objectives,node.value):[];
  const pickup=node?.type==='placement'?pickupModeFilter(doc,node.value):null;
  const terrainId=node?.type==='brush'&&node.value.kind==='terrain'?node.value.id:null;
  const blends=useMemo(()=>terrainId?terrainBlendTargets(doc.geometry,terrainId):[],[doc.geometry,terrainId]);
  const refinement=useMemo(()=>terrainId?terrainRefinementPlan(doc.geometry,terrainId):null,[doc.geometry,terrainId]);
  const [terrainX, setTerrainX] = useState(4);
  const [terrainY, setTerrainY] = useState(4);
  const [extensionSide,setExtensionSide]=useState<TerrainSide>(1);
  const [extensionRise,setExtensionRise]=useState(0);
  const position = node?.value.position ?? [0, 0, 0],
    rotation = node ? nodeRotation(node) : [0, 0, 0];
  function transform(axis: number, value: number, property: 'position' | 'rotation' | 'dimensions') {
    if (!node) return;
    changeNode((current) => {
      if (current.value.locked) return current;
      const pos = [...current.value.position] as Vec3,
        rot = [...nodeRotation(current)] as Vec3,
        scale: Vec3 = [1, 1, 1];
      if (property === 'position') pos[axis] = value;
      else if (property === 'rotation') rot[axis] = (value * Math.PI) / 180;
      else if (current.type === 'brush' || current.type === 'trigger') scale[axis] = value / current.value.dimensions[axis];
      return transformForgeNode(current, pos, rot, scale);
    }, `Edit ${property}`);
  }
  return (
    <>
      <div className="forge-panel-heading">
        <strong>{chosen.length ? `${chosen.length} selected` : 'Map properties'}</strong>
        <Pill>{node ? nodeCategory(node) : doc.gameMode}</Pill>
      </div>
      <LogicEvents campaignEdit={campaignEdit} missions={missions} projectId={projectId} waves={waves} rounds={rounds} missionGatedExtraction={missionGatedExtraction} document={doc} node={node} source={logicSource} commit={commit} onSelect={onSelectLogic} />
      {node ? (
        <fieldset disabled={node.value.locked}>
          <label className="forge-field">
            Name
            <input
              aria-label="Selected object name"
              readOnly={(node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring')}
              value={node.value.name}
              maxLength={160}
              onChange={(e) =>
                changeNode((n) => patchForgeNode(n, { name: e.target.value }), 'Rename QuickForge object')
              }
            />
          </label>
          <h4>Position · world units</h4>
          <div className="forge-vector">
            {['X', 'Y', 'Z'].map((axis, i) => (
              <label key={axis}>
                {axis}
                <NumberField
                  label={`Position ${axis}`}
                  value={position[i]}
                  min={-2048}
                  max={2048}
                  onCommit={(value) => transform(i, value, 'position')}
                />
              </label>
            ))}
          </div>
          <h4>Rotation · degrees</h4>
          {node.type==='placement'&&['mach','ctrl'].includes(node.value.tagClass)&&
            <small className="forge-hint">Turn with Z. Set X and Y to 0° to keep the {node.value.tagClass==='ctrl'?'switch':'machine'} upright.</small>}
          <div className="forge-vector">
            {['X', 'Y', 'Z'].map((axis, i) => (
              <label key={axis}>
                {axis}
                <NumberField
                  label={`Rotation ${axis}`}
                  value={(rotation[i] * 180) / Math.PI}
                  min={-36000}
                  max={36000}
                  disabled={node.type==='campaignFiring'||(node.type === 'spawn' || node.type === 'objective' || node.type === 'trigger'||node.type==='campaignStart'||node.type==='campaignPatrol') && i !== 2}
                  onCommit={(value) => transform(i, value, 'rotation')}
                />
              </label>
            ))}
          </div>
          {(node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring')&&<p className="forge-hint">Authored campaign AI point in {node.value.encounterName}. {node.type==='campaignFiring'?'XYZ and the selected native group feed the encounter recipe; firing positions have no heading.':'XYZ and Z facing feed the existing native encounter recipe.'} Visibility/locking affect only this editor; hidden points still compile. This marker is not an actor model or navigation proof.</p>}
          {node.type === 'trigger' && <>
            <h4>Trigger size · world units</h4>
            <div className="forge-vector">{['Width', 'Depth', 'Height'].map((axis, i) => <label key={axis}>
              {axis}<NumberField label={`Trigger ${axis.toLowerCase()}`} value={node.value.dimensions[i]} min={0.1} max={128} onCommit={value => transform(i, value, 'dimensions')} />
            </label>)}</div>
          </>}
          {node.type === 'brush' && (
            <>
              <h4>Dimensions · world units</h4>
              <div className="forge-vector">
                {['Width', 'Depth', 'Height'].map((axis, i) => (
                  <label key={axis}>
                    {axis}
                    <NumberField
                      label={`Brush ${axis.toLowerCase()}`}
                      value={node.value.dimensions[i]}
                      min={0.1}
                      max={512}
                      onCommit={(value) => transform(i, value, 'dimensions')}
                    />
                  </label>
                ))}
              </div>
              <label className="forge-field">
                Material
                <select
                  value={node.value.materialId}
                  onChange={(e) =>
                    changeNode(
                      (n) =>
                        n.type === 'brush' ? { ...n, value: { ...n.value, materialId: e.target.value } } : n,
                      'Assign brush material',
                    )
                  }
                >
                  {doc.materials.map((material) => (
                    <option key={material.id} value={material.id}>
                      {material.name}
                    </option>
                  ))}
                </select>
              </label>
              {node.value.kind === 'stairs' && (
                <label className="forge-field">
                  Steps
                  <NumberField
                    label="Stair steps"
                    value={node.value.steps}
                    min={1}
                    max={64}
                    step={1}
                    onCommit={(value) =>
                      changeNode(
                        (n) =>
                          n.type === 'brush' ? { ...n, value: { ...n.value, steps: Math.round(value) } } : n,
                        'Change stair count',
                      )
                    }
                  />
                </label>
              )}
              {node.value.kind === 'terrain' && (
                <div className="forge-sculpt-panel">
                  <h4>Terrain sculpt</h4>
                  <p className="forge-hint">
                    Brushes carry across joined edges. Refine to add detail without changing the slope.
                  </p>
                  {refinement?.error && <p className="forge-hint">{refinement.error}</p>}
                  {refinement && refinement.steps>0 && <button type="button" disabled={readOnly||node.value.locked}
                    title={'Subdivide '+refinement.tiles.length+' terrain tile(s) together. Keep existing heights, materials and joins.'}
                    onClick={()=>{
                      const n=node.value.steps;
                      if(sculpt.refine(refinement.steps)){
                        setTerrainX(Math.min(terrainX,n)*refinement.steps/n);
                        setTerrainY(Math.min(terrainY,n)*refinement.steps/n);
                      }
                    }}>Refine terrain to {refinement.steps} × {refinement.steps}</button>}
                  <div className="forge-vector">
                    <label>
                      Grid X
                      <NumberField
                        label="Terrain grid X"
                        value={Math.min(terrainX, node.value.steps)}
                        min={0}
                        max={node.value.steps}
                        step={1}
                        onCommit={(n) => setTerrainX(Math.round(n))}
                      />
                    </label>
                    <label>
                      Grid Y
                      <NumberField
                        label="Terrain grid Y"
                        value={Math.min(terrainY, node.value.steps)}
                        min={0}
                        max={node.value.steps}
                        step={1}
                        onCommit={(n) => setTerrainY(Math.round(n))}
                      />
                    </label>
                    <label>
                      Radius
                      <NumberField
                        label="Terrain brush radius"
                        value={sculpt.radius}
                        min={0}
                        max={32}
                        step={1}
                        onCommit={(n) => sculpt.setRadius(Math.round(n))}
                      />
                    </label>
                  </div>
                  <label className="forge-field">
                    Sculpt strength
                    <NumberField
                      label="Terrain sculpt strength"
                      value={sculpt.strength}
                      min={0.01}
                      max={16}
                      step={0.25}
                      onCommit={sculpt.setStrength}
                    />
                  </label>
                  <div className="forge-brush-palette">
                    {(['raise', 'lower', 'flatten', 'smooth'] as const).map((mode) => (
                      <button key={mode} type="button" disabled={readOnly||node.value.locked} onClick={() => sculpt.apply(terrainX,terrainY,mode)}>
                        {mode}
                      </button>
                    ))}
                  </div>
                  <div className="button-row">
                    {sculpt.paintOptions.length<2 && <small>Add a second surface in Materials &amp; world settings to paint.</small>}
                    <select aria-label="Paint material" value={sculpt.paintId}
                      disabled={readOnly||node.value.locked} onChange={e=>sculpt.setPaintChoice(e.target.value)}
                      title={(sculpt.paintOptions.find(m=>m.id===sculpt.paintId)?.name??'Restore tile material')+' · Add surfaces in Materials & world settings.'}>
                      <option value="">Restore tile material</option>
                      {sculpt.paintOptions.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                    <button type="button" disabled={readOnly||node.value.locked}
                      onClick={()=>sculpt.apply(terrainX,terrainY,'paint')}
                      title="Paint around X and Y. Set radius to 0 for one cell, or use the viewport brush to click the terrain.">
                      {sculpt.paintId?'Paint terrain':'Erase paint'}
                    </button>
                  </div>
                  <div className="button-row">
                    <select aria-label="Extend from edge" value={extensionSide} disabled={readOnly}
                      onChange={e=>setExtensionSide(Number(e.target.value) as TerrainSide)}>
                      {([0,1,2,3] as const).map(i=><option key={i} value={i}>{terrainSideName(i,node.value.rotation[2])}</option>)}
                    </select>
                    <label>Height change<NumberField label="Terrain height change" value={extensionRise} step={0.25} onCommit={setExtensionRise}/></label>
                    <button type="button" disabled={readOnly||node.value.locked} onClick={()=>sculpt.extend(extensionSide,extensionRise)}
                      title="Add a matching tile on this edge. Positive heights climb, negative heights descend. Use 0 to bridge a gap.">Extend terrain</button>
                  </div>
                  <button type="button" disabled={readOnly||node.value.locked} onClick={sculpt.stitch}
                    title="Average all touching borders on this grid. The brush radius controls the blend. Locked tiles stay fixed.">Stitch connected terrain</button>
                  {sculpt.startHeights&&Object.keys(sculpt.startHeights).length>0&&
                    <button type="button" disabled={readOnly} onClick={()=>sculpt.alignTerrainStarts()}
                      title="Adjust the height of unlocked player starts across the map. Skip steep or obstructed ground. Undo restores all heights.">
                      Align starts to terrain · {Object.keys(sculpt.startHeights).length}
                    </button>}
                  {blends.length>0 && <>
                    <small>Match a border and fade the change over the brush radius. Only this tile changes.</small>
                    {blends.map(({target,side,difference})=><button key={target.id} disabled={readOnly}
                      onClick={()=>sculpt.blend(target.id)}>
                      Blend {['−X','+X','−Y','+Y'][side]} to {target.name} · {difference.toFixed(3)} max height difference
                    </button>)}
                  </>}
                  <label className="forge-field">Viewport brush
                    <select aria-label="Viewport terrain brush" value={sculpt.mode??''} disabled={readOnly||node.value.locked}
                      onChange={event=>sculpt.setMode((event.target.value || null) as TerrainTool | null)}>
                      <option value="">Off</option>
                      <option value="raise">Raise</option>
                      <option value="lower">Lower</option>
                      <option value="flatten">Flatten</option>
                      <option value="smooth">Smooth</option>
                      <option value="paint">Paint material</option>
                    </select>
                  </label>
                  {sculpt.error && <Notice>{sculpt.error}</Notice>}
                </div>
              )}
              {node.value.kind === 'caveTunnel' && (
                <div className="forge-sculpt-panel">
                  <h4>Hollow cave tunnel</h4>
                  <label className="forge-field">
                    Radial subdivisions
                    <NumberField
                      label="Cave radial subdivisions"
                      value={node.value.steps}
                      min={8}
                      max={64}
                      step={1}
                      onCommit={(value) =>
                        changeNode(
                          (current) =>
                            current.type === 'brush'
                              ? { ...current, value: { ...current.value, steps: Math.round(value) } }
                              : current,
                          'Resize cave tube subdivisions',
                        )
                      }
                    />
                  </label>
                  <p className="forge-hint">Keep the tunnel inside one room. Align nearby ends and add
                    steps before converting to BSP Workshop. Walls stay closed.</p>
                  {caveControls}
                </div>
              )}
              <p className="forge-hint">
                This edits source geometry. Hidden and locked flags affect the editor only; all authored
                geometry is exported.
              </p>
            </>
          )}
          {node.type === 'placement' && (
            <>
              <div className="forge-tag-reference">
                {!node.value.publishedAssetId&&<button type="button" title="Select every copy from the same map and tag. Use Replace in the Asset Library to change them together." onClick={()=>{
                  const matches=matchingForgeModels(doc.placements,node.value);
                  if(matches.length<2){notify('This is the only placement of this tag.','info');return;}
                  selectMarkers(matches.map(p=>p.id));
                  notify('Selected '+matches.length+' objects. Choose Replace on an Asset Library model of the same type.','info');
                }}>Select matching objects</button>}
                <Pill>{node.value.tagClass}</Pill>
                <code>{node.value.tagPath}</code>
                {node.value.sourceProjectId ? <>
                  <small>Source project · {node.value.sourceProjectId}</small>
                  <code>{node.value.sourceSha256 ?? 'Missing source hash'}</code>
                </> : <small>Editing kit · uses the saved build tags folder</small>}
              </div>
              <label className="forge-field">
                {node.value.tagClass==='vehi'?'HMV respawn (seconds)':'Respawn (seconds)'}
                <NumberField
                  label="Respawn seconds"
                  value={node.value.respawnSeconds}
                  min={0}
                  max={3600}
                  step={1}
                  onCommit={(value) =>
                    changeNode(
                      (n) =>
                        n.type === 'placement'
                          ? { ...n, value: { ...n.value, respawnSeconds: Math.round(value) } }
                          : n,
                      'Set respawn time',
                    )
                  }
                />
              </label>
              {node.value.tagClass==='vehi'&&!doc.native&&!['campaign','zombie','firefight'].includes(doc.gameMode)&&
                <fieldset className="vehicle-placement-rules" disabled={readOnly||node.value.locked}>
                  <legend>Vehicle game modes</legend>
                  <small>Default places this vehicle in standard games. Allowed lets custom variants use it.</small>
                  <VehicleModeTable value={node.value.vehicleSpawnFlags??0x0f0f} change={vehicleSpawnFlags=>
                    changeNode(n=>n.type==='placement'?{...n,value:{...n.value,vehicleSpawnFlags}}:n,'Set vehicle modes')} />
                  {node.value.vehicleSpawnFlags!==undefined&&<button type="button" onClick={()=>changeNode(n=>{
                    if(n.type!=='placement')return n;
                    const value={...n.value};
                    delete value.vehicleSpawnFlags;
                    return {...n,value};
                  },'Reset vehicle modes')}>Reset to all modes</button>}
                </fieldset>}
              {pickup&&<fieldset className="forge-pickup-modes" disabled={readOnly}>
                <legend>Pickup game modes</legend>
                <PickupModeChoices gameModes={pickup.gameModes} onChange={pickupModes=>
                  changeNode(n=>n.type==='placement'?{...n,value:{...n.value,pickupModes}}:n,'Set pickup modes')}/>
                {!validSpawnForMode(pickup,pickup.current)&&<small role="status">Hidden in {forgeModes[doc.gameMode]} matches.</small>}
                {node.value.pickupModes?<button type="button" onClick={()=>changeNode(n=>{
                  if(n.type!=='placement')return n;
                  const value={...n.value};
                  delete value.pickupModes;
                  return {...n,value};
                },'Follow map mode')}>Follow map mode</button>:<small>Follows the map mode until you choose a custom list.</small>}
              </fieldset>}
              {isHmvPlacementGroup(node.value.tagClass) && node.value.tagId != null && node.value.sourceSha256
                && !node.value.publishedAssetId && !node.value.nativeName && !node.value.transportSignals && <>
                <label className="forge-field">HMV physics
                  <select value={node.value.hmvPhysics ?? 'normal'} disabled={readOnly}
                    onChange={event => {
                      const physics = event.target.value as HmvPlacementProperties['physics'];
                      changeNode(current => current.type === 'placement' && current.value.id === node.value.id
                        ? { ...current, value: { ...current.value, hmvPhysics: physics } } : current, 'Set HMV placement physics');
                    }}>
                    <option value="normal">Normal</option>
                    <option value="fixed">Fixed</option>
                    <option value="phased">Phased</option>
                  </select>
                </label>
                {node.value.hmvPhysics && node.value.hmvPhysics !== 'normal' && <p className="forge-hint">
                  Applies to shared HMV exports. Forerunner layouts require a zero respawn delay.
                </p>}
              </>}
              <p className="forge-hint">
                Build the map to check this object and its required files.
              </p>
            </>
          )}
          {(node.type === 'spawn' ||
            node.type === 'placement' ||
            (node.type === 'objective' && node.value.kind === 'ctfFlag')) && (
            <label className="forge-field">
              {node.type === 'objective' ? 'CTF flag team' : 'Team'}
              <select
                value={node.value.team}
                onChange={(e) =>
                  changeNode(
                    (n) => (n.type !== 'brush' ? patchForgeNode(n, { team: Number(e.target.value) }) : n),
                    'Assign team',
                  )
                }
              >
                {node.type!=='objective'&&<option value={-1}>Neutral / none</option>}
                {['Red','Blue'].map((label,team)=><option key={team} value={team}
                  disabled={node.type==='objective'&&node.value.team!==team&&doc.objectives.some(o=>o.kind==='ctfFlag'&&o.team===team)}>
                  {label} / team {team}
                </option>)}
              </select>
            </label>
          )}
          {node.type==='objective'&&node.value.kind==='ctfFlag'&&!doc.native&&
            <div className="button-row">
              <button type="button" onClick={()=>{
                const starts=doc.spawns.filter(s=>s.team===node.value.team&&s.gameModes?.length===1&&s.gameModes[0]==='ctf');
                if(!starts.length){notify('This team has no CTF-only starts yet.','info');return;}
                if(node.value.locked||starts.some(s=>s.locked)){notify('Unlock the flag and its team starts before moving them together.','info');return;}
                selectMarkers([node.value.id,...starts.map(s=>s.id)]);
              }}>Select flag + team’s CTF-only starts</button>
              {[1,2,4].map(count=><button type="button" disabled={readOnly} key={count} onClick={()=>{
                try{commit(placeCtfBase(doc,node.value.team,undefined,count).document,'Add CTF team starts');}
                catch(error){notify(String(error),'error');}
              }}>+{count} CTF start{count===1?'':'s'}</button>)}
            </div>}
          {node.type === 'objective' &&
            node.value.kind !== 'ctfFlag' &&
            node.value.kind !== 'raceVehicle' && (
              <div className="forge-sculpt-panel">
                {orderedMarker&&orderedCount>1&&<label className="forge-field">
                  {orderedMarker.kind==='raceCheckpoint'?'Checkpoint':'Ball start'}
                  <select aria-label={orderedMarker.kind==='raceCheckpoint'?'Select checkpoint':'Select ball start'}
                    value={orderedMarker.id} onChange={e=>selectMarkers([e.currentTarget.value])}>
                    {orderedMarkers.map(o=><option key={o.id} value={o.id} disabled={!!o.locked}>
                      {netgameUsageId(o)} · {o.name}{o.locked?' (locked)':''}
                    </option>)}
                  </select>
                </label>}
                <label
                  className="forge-field"
                  title={
                    node.value.kind === 'hill'
                      ? 'Hill usage ID groups 1 or 3–8 markers into the same area. 0 is the initial hill for King and Crazy King.'
                      : node.value.kind === 'oddball'
                        ? 'Oddball markers have consecutive indices starting at 0; at most 16.'
                        : node.value.kind === 'teleportFrom' || node.value.kind === 'teleportTo'
                          ? 'Teleporter entry and exit markers with the same channel are linked. An unpaired channel is blocked from export.'
                          : 'Race checkpoint indices must begin at 0, follow the course and have no gaps; maximum is 32.'
                  }
                >
                  {node.value.kind === 'hill'
                    ? 'Hill grouping ID'
                    : node.value.kind === 'oddball'
                      ? 'Ball spawn index'
                      : node.value.kind === 'teleportFrom' || node.value.kind === 'teleportTo'
                        ? 'Teleporter channel'
                        : 'Race checkpoint order'}
                  <NumberField
                    label={orderedMarker?'Position in order':node.value.kind==='hill'?'Hill number':'Teleporter channel'}
                    value={netgameUsageId(node.value)}
                    min={0}
                    max={orderedMarker?Math.max(0,orderedCount-1):15}
                    step={1}
                    onCommit={(value) => orderedMarker?changeOrder(Math.round(value)):
                      changeNode(
                        (current) =>
                          current.type === 'objective'
                            ? {
                                ...current,
                                value: {...current.value,team:Math.round(value)},
                              }
                            : current,
                        'Edit Halo netgame usage ID',
                      )
                    }
                  />
                </label>
                <p className="forge-hint">
                  {orderedMarker&&<button type="button" disabled={readOnly} onClick={()=>changeOrder()}>Fix numbering</button>}
                  {orderedMarker?.kind==='raceCheckpoint'&&orderedCount>=2&&<>
                    {orderedMarker.sequence!==0&&<button type="button" disabled={readOnly} onClick={()=>changeCourse('start')}>Start lap here</button>}
                    {orderedCount>2&&<button type="button" disabled={readOnly} title="Keep the start and face each checkpoint toward the next one" onClick={()=>changeCourse('reverse')}>Reverse course</button>}
                    <button type="button" disabled={readOnly} onClick={()=>changeCourse('aim')}>Aim along course</button>
                  </>}
                  {orderedMarker&&orderedCount>1&&<button type="button" onClick={()=>{
                    const locked=orderedMarkers.find(o=>o.locked);
                    if(locked){notify('Unlock '+locked.name+' to select the group.','info');return;}
                    selectMarkers(orderedMarkers.map(o=>o.id));
                  }}>{orderedMarker.kind==='raceCheckpoint'?'Select whole course':'Select all ball starts'}</button>}
                  {linked.length>1&&<button type="button" onClick={()=>{
                    const locked=linked.find(o=>o.locked);
                    if(locked){notify('Unlock '+locked.name+' before selecting the entire group.','info');return;}
                    selectMarkers(linked.map(o=>o.id));
                  }}>
                    {node.value.kind==='hill'?'Select whole hill':'Select linked teleporters'} ({linked.length})
                  </button>}
                  {node.value.kind === 'hill'
                    ? 'Use one marker for a 2×2 hill or 3–8 corners for a larger hill. Never use two. Copy the whole hill to make a separate area.'
                    : node.value.kind === 'raceCheckpoint'
                      ? 'Checkpoint 0 starts the lap. After moving checkpoints, use Aim along course to face each one toward the next.'
                      : node.value.kind === 'teleportFrom' || node.value.kind === 'teleportTo'
                        ? 'Copy both ends for a separate link. Copy one end to share this channel. Check exit direction to avoid loops.'
                        : 'Start 0 spawns first. Changing the order shifts the other starts automatically.'}
                </p>
              </div>
            )}
          {node.type === 'objective' && node.value.kind === 'raceVehicle' && (
            <p className="forge-hint">
              Race vehicle marker: Halo uses this for Race-mode vehicle starting positions. Face it down the
              course and test vehicle clearance in-game. Its native usage ID is ignored.
            </p>
          )}
          {node.type==='spawn'&&Number.isFinite(sculpt.startHeights?.[node.value.id])&&
            <button type="button" disabled={readOnly||node.value.locked} onClick={()=>sculpt.alignTerrainStarts(node.value.id)}>
              Align to terrain · Z {sculpt.startHeights![node.value.id].toFixed(2)}
            </button>}
          {node.type === 'spawn' && (
            <fieldset disabled={node.value.locked||['campaign','firefight','zombie'].includes(doc.gameMode)}>
              <legend>Spawn game modes</legend>
              {['campaign','firefight','zombie'].includes(doc.gameMode)
                ?<small>Solo maps use unfiltered starts. Multiplayer filters are kept for a mode change.</small>
                :CLASSIC_GAME_MODES.map(mode=>{
                  const current=CLASSIC_GAME_MODES.filter(m=>validSpawnForMode(node.value,m));
                  const checked=current.includes(mode);
                  return <label key={mode}><input type="checkbox" checked={checked}
                    disabled={checked&&current.length===1}
                    onChange={e=>{
                      const gameModes=spawnModeFilters(node.value,mode,e.target.checked);
                      changeNode(n=>n.type==='spawn'?{...n,value:{...n.value,gameModes}}:n,'Set spawn modes');
                    }}/>{mode==='slayer'?'Slayer / Team Slayer':forgeModes[mode]}</label>;
                })}
            </fieldset>
          )}
        </fieldset>
      ) : chosen.length > 1 ? (
        <p className="forge-hint">
          Use the translate/rotate gizmo to transform this group. Duplicate and delete preserve undo history;
          locked items are excluded. Resize one brush at a time.
        </p>
      ) : (
        <>
          <label className="forge-field">
            Game mode
            <select
              aria-label="QuickForge game mode"
              value={doc.gameMode}
              onChange={(e) =>
                commit({ ...doc, gameMode: e.target.value as ForgeMode }, 'Change map game mode')
              }
            >
              {Object.entries(forgeModes).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <p className="forge-hint">
            Changing mode does not invent supported runtime behavior. Review starts/objectives and native
            build diagnostics for the selected target.
          </p>
          <CampaignLoadout doc={doc} commit={commit} weaponPaths={weaponPaths} disabled={readOnly} expanded/>
        </>
      )}
      {node?.value.locked && <Notice>This object is locked. Unlock it in the hierarchy to edit it.</Notice>}
      <details className="forge-details" open={!chosen.length}>
        <summary>Materials &amp; world settings</summary>
        {doc.materials.map((material) => (
          <div className="forge-material" key={material.id}>
            <label className="forge-field">
              Material name
              <ForgeSourceText materialName
                value={material.name}
                onCommit={(value) =>
                  commit(
                    {
                      ...doc,
                      materials: doc.materials.map((m) =>
                        m.id === material.id ? { ...m, name: value } : m,
                      ),
                    },
                    'Rename material',
                  )
                }
              />
            </label>
            <label className="forge-field">
              Existing shader tag path
              <ForgeSourceText
                placeholder="levels\...\shader_name"
                value={material.shaderPath ?? ''}
                onCommit={(value) =>
                  commit(
                    {
                      ...doc,
                      materials: doc.materials.map((m) =>
                        m.id === material.id ? { ...m, shaderPath: value || null } : m,
                      ),
                    },
                    'Assign source shader',
                  )
                }
              />
            </label>
            <label className="forge-field">
              Preview color
              <input
                type="color"
                value={`#${material.color
                  .map((n) =>
                    Math.round(Math.max(0, Math.min(1, n)) * 255)
                      .toString(16)
                      .padStart(2, '0'),
                  )
                  .join('')}`}
                onChange={(e) => {
                  const value = e.target.value;
                  const color = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as Vec3;
                  commit(
                    {
                      ...doc,
                      materials: doc.materials.map((m) => (m.id === material.id ? { ...m, color } : m)),
                    },
                    'Change material preview color',
                  );
                }}
              />
            </label>
          </div>
        ))}
        <button
          className="small-button full"
          onClick={() =>
            commit(
              {
                ...doc,
                materials: [
                  ...doc.materials,
                  {
                    id: crypto.randomUUID(),
                    name: `Material ${doc.materials.length + 1}`,
                    shaderPath: null,
                    color: [0.35, 0.5, 0.6],
                  },
                ],
              },
              'Add material',
            )
          }
        >
          Add material
        </button>
        <label className="forge-field">
          Existing sky tag path
          <ForgeSourceText
            value={doc.skyPath ?? ''}
            onCommit={(value) => commit(assignForgeSky(doc,value || null), 'Assign sky tag')}
            placeholder="sky tag path (build dependency)"
          />
        </label>
        <details className="forge-details gs-environment-panel">
          <summary title="Adjust the preview, then choose Bake lighting & rebuild to write separate native sky settings and lightmaps.">
            Environment lighting &amp; fog
          </summary>
          <EnvironmentControls
            value={environmentValue(doc.environment)}
            persisted
            skyPath={doc.skyPath}
            onBake={onBakeNative}
            buildQuality={doc.nativeLighting?.quality??doc.buildQuality}
            onQuality={quality=>commit(setForgeQuality(doc,quality),'Change lighting quality')}
            bakedQuality={doc.nativeLighting?.quality} bakedEnvironment={doc.nativeLighting?.environment}
            bakeDisabled={!native?"Native baking requires the desktop application.":!doc.skyPath?"Select an existing Halo sky tag before baking.":undefined}
            onChange={(next) => {
              try {
                validateEnvironment(next);
                commit({ ...doc, environment: next }, 'Change environment lighting/fog preview');
              } catch (e) {
                notify(`Environment change rejected: ${String(e)}`, 'error');
              }
            }}
          />
        </details>
        <p className="forge-hint">
          Changing the sky keeps your preview. Bake again to use these lights and fog with the new sky.
        </p>
      </details>
    </>
  );
}
