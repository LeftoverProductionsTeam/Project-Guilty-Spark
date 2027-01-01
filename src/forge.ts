import {assignCopiedObjectives,orderGameMarkers,hillAreas,linkedMarkers,netgameUsageId} from './haloGametypeScenario';
import {nextCampaignCopyName,campaignEncounterStarts,campaignStartId,campaignPatrolPoints,campaignPatrolId,campaignCombatPoints,campaignFiringId} from './nativeOperations';
import { workshopPlacement, duplicateWorkshopVolume, nextWorkshopName, pointInsideWorkshop, worldVertex, worldFaceNormal, workshopPivot, type BspBrush,
  type BspWorkshopSource, type WorkshopSetSelection, type transformWorkshopSet } from './bspWorkshop';
import type { BuildRecord, OpenProject, RuntimeId, Vec3 } from './types';
import type { EditorEnvironment } from './environment';
import type { HmvPlacementProperties } from './forgeHmv';
import { addLogicTrigger, collectDeviceLinks, attachDeviceLinks, copyWorkshopFight, removeLogicReferences } from './nativeLogic';
import type { LogicTrigger, NativeLogicDocument, NativeLogicSource } from './nativeLogic';

export type BrushKind = 'room' | 'box' | 'wall' | 'floor' | 'ramp' | 'stairs' | 'platform' | 'terrain' | 'caveTunnel';
export type ForgeMode =
  'slayer' | 'teamSlayer' | 'ctf' | 'king' | 'oddball' | 'race' | 'campaign' | 'firefight' | 'zombie';
interface ForgeEntity {
  id: string;
  name: string;
  position: Vec3;
  visible: boolean;
  locked: boolean;
}
export interface ForgeBrush extends ForgeEntity {
  kind: BrushKind;
  rotation: Vec3;
  dimensions: Vec3;
  materialId: string;
  steps: number;
  heights?: number[];
  /** Optional local top-cell material IDs in row order. Empty cells inherit materialId. */
  terrainMaterials?: string[];
}
export interface ForgeMaterial {
  id: string;
  name: string;
  shaderPath: string | null;
  color: Vec3;
}
export interface ForgePlacement extends ForgeEntity {
  /** Standard solo-scenario vehicle name, separate from the display label. */
  nativeName?: string;
  /** Compile dedicated zero-initialized boarding/recall/landing groups for a named Forerunner craft. */
  transportSignals?: boolean;
  publishedAssetId?: string;
  tagId: number | null;
  tagPath: string;
  tagClass: 'scen' | 'weap' | 'eqip' | 'vehi' | 'bipd' | 'itmc' | 'mach' | 'ctrl';
  sourceProjectId: string | null;
  sourceSha256: string | null;
  rotation: Vec3;
  team: number;
  respawnSeconds: number;
  /** Omit to follow the selected map mode on native multiplayer builds. */
  pickupModes?: string[];
  vehicleSpawnFlags?: number;
  /** Placement physics for HMV export only. */
  hmvPhysics?: HmvPlacementProperties['physics'];
}
export interface ForgeSpawn extends ForgeEntity {
  facing: number;
  team: number;
  gameModes: string[];
}
export interface ForgeObjective extends ForgeEntity {
  kind: 'ctfFlag' | 'hill' | 'oddball' | 'raceCheckpoint' | 'raceVehicle' | 'teleportFrom' | 'teleportTo';
  facing: number;
  team: number;
  sequence: number;
}
export interface StudioNativeSource {
  /** Omitted admissions are legacy MCC13; CE609 is explicit. */
  cacheVersion?: number;
  inventorySha256: string; fieldTag: string; fieldTagSha256: string; boundingRadius: number;
  templateTag: string; templateSha256: string; dependencies: Record<string,string>;
  previewSha256: string; previewTagId: number; previewTagPath: string;
}
export interface StudioNativeAsset { id: string; name: string; sha256: string; bytes: number[]; }
export interface StudioNativeDocument { source: StudioNativeSource; fields: {id: string; boundingRadius: number}[]; assets: StudioNativeAsset[]; }
export interface QuickForgeDocument {
  workshop?: import('./bspWorkshop').BspWorkshopSource;
  native?: StudioNativeDocument;
  logic?: NativeLogicDocument;
  schemaVersion: number;
  name: string;
  template: string;
  runtimeId: RuntimeId;
  gameMode: ForgeMode;
  startingProfile?: import('./firefight').NativePlayerProfile;
  campaignEncounters?: import('./nativeOperations').NativeEncounterAppend[];
  skyPath: string | null;
  /** Visual authoring intent only; never treated as compiled Halo sky/fog tags. */
  environment?: EditorEnvironment | null;
  nativeLighting?: import("./environment").NativeLighting | null;
  buildQuality: 'draft' | 'final';
  geometry: ForgeBrush[];
  materials: ForgeMaterial[];
  placements: ForgePlacement[];
  spawns: ForgeSpawn[];
  objectives: ForgeObjective[];
}
export interface ForgeMesh {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  parts: { brushId: string; materialId: string; indexStart: number; indexCount: number; faceId?: string }[];
}
export interface GeometryIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  brushIds: string[];
  triangleIndices: number[];
}
// A room can precede starts, objectives and connections. Keep those findings
// in the full native report for build preflight, including after every edit.
const incompleteLayout = new Set([
  'WORKSHOP_DISCONNECTED', 'WORKSHOP_SPAWN_CLEARANCE', 'SPAWN_MINIMUM',
  'CTF_SETUP', 'HILL_REQUIRED', 'ODDBALL_REQUIRED', 'RACE_CHECKPOINTS',
]);
export function blocksWorkshopEdit(issue: Pick<GeometryIssue,'severity'|'code'>) {
  return issue.severity === 'error' && !incompleteLayout.has(issue.code);
}

export interface GeometryReport {
  terrainStartHeights?:Record<string,number>;
  logicPreview?:NativeLogicSource;
  valid: boolean;
  issues: GeometryIssue[];
  vertices: number;
  triangles: number;
  closedComponents: number;
  sourceSha256: string;
}
export interface ForgeSourceExport {
  directory: string;
  documentPath: string;
  jmsPath: string;
  scenarioPlanPath: string;
  /** Source-only preview intent, not a compiled .sky or .fog tag. */
  environmentPlanPath?: string | null;
  sourceSha256: string;
  jmsSha256: string;
  scenarioPath: string;
  bspName: string;
  validation: GeometryReport;
  dependencies: unknown[];
  commands: unknown[];
  /** Native source recipes, not a runtime gameplay format. */
  nativeOperations?: import('./nativeOperations').NativeOperation[];
  blockers: string[];
}
export interface QuickForgeBuildReceipt {
  structureWrl?: string;
  retainedBuildId?: string;
  current?: boolean;
  sourceDocumentSha256?: string;
  schemaVersion: number;
  jobId: string;
  projectId: string;
  projectFingerprint: string;
  status: 'exported' | 'blocked' | 'failed' | 'validated' | 'cancelled';
  durationMs: number;
  sources: ForgeSourceExport | null;
  blockers: string[];
  warnings: string[];
  build: BuildRecord | null;
  toolIdentities: Record<string, string>;
}
export interface CampaignStartNode extends ForgeEntity {encounterName:string;startId:string;facing:number}
export type ForgeNode =
  | {type:'campaignStart';value:CampaignStartNode}
  | {type:'campaignFiring';value:CampaignStartNode&{group:string}}
  | {type:'campaignPatrol';value:CampaignStartNode&{waitSeconds:[number,number];weight:number}}
  | { type: 'trigger'; value: LogicTrigger }
  | { type: 'brush'; value: ForgeBrush }
  | { type: 'placement'; value: ForgePlacement }
  | { type: 'spawn'; value: ForgeSpawn }
  | { type: 'objective'; value: ForgeObjective };
export interface ForgeModel {
  tagId: number;
  name: string;
  path: string;
  class: ForgePlacement['tagClass'];
  sourceProjectId: string;
  sourceSha256: string;
}
export interface ForgeAsset extends ForgeModel {
  /** Optional exact native model variation for preview only. */
  modelVariant?: string;
  key: string;
  cacheVersion: number;
}
export const forgeModes: Record<ForgeMode, string> = {
  slayer: 'Slayer',
  teamSlayer: 'Team Slayer',
  ctf: 'Capture the Flag',
  king: 'King of the Hill',
  oddball: 'Oddball',
  race: 'Race',
  campaign: 'Campaign / scripted solo',
  firefight: 'Firefight',
  zombie: 'Zombie Apocalypse',
};
export const forgeTargets: Partial<Record<RuntimeId, string>> = {
  haloCustomEdition: 'Halo Custom Edition',
  mccSteam: 'Steam MCC / Halo 1',
  chupathingyCe: 'ChupathingyCE',
  openCe: 'OpenCE',
  haloPc: 'Halo PC Retail',
};
export const brushNames: Record<BrushKind, string> = {
  box: 'Cover box',
  wall: 'Wall',
  floor: 'Floor slab',
  ramp: 'Ramp',
  stairs: 'Stairs',
  platform: 'Platform',
  room: 'Sealed room',
  terrain: 'Sculptable terrain tile',
  caveTunnel: 'Hollow cave tunnel shell',
};
export function forgeNodes(doc: QuickForgeDocument): ForgeNode[] {
  return [
    ...(doc.gameMode==='campaign'?(doc.campaignEncounters??[]).flatMap(entry=>campaignEncounterStarts(entry).map((point,index)=>({type:'campaignStart' as const,value:{id:campaignStartId(entry.name,point.id),name:entry.name+' / Start '+index,encounterName:entry.name,startId:point.id,position:point.position,facing:point.facingRadians,visible:point.visible!==false,locked:!!point.locked}}))):[]),
    ...(doc.gameMode==='campaign'?(doc.campaignEncounters??[]).flatMap(entry=>campaignPatrolPoints(entry).map((point,index)=>({type:'campaignPatrol' as const,value:{id:campaignPatrolId(entry.name,point.id),name:entry.name+' / Patrol '+index,encounterName:entry.name,startId:point.id,position:point.position,facing:point.facingRadians,waitSeconds:point.waitSeconds,weight:point.weight,visible:point.visible!==false,locked:!!point.locked}}))):[]),
    ...(doc.gameMode==='campaign'?(doc.campaignEncounters??[]).flatMap(entry=>campaignCombatPoints(entry).map((p,index)=>({type:'campaignFiring' as const,value:{id:campaignFiringId(entry.name,p.id),name:entry.name+' / Firing '+index,encounterName:entry.name,startId:p.id,position:p.position,facing:0,group:p.group,visible:p.visible!==false,locked:!!p.locked}}))):[]),
    ...doc.geometry.map((value) => ({ type: 'brush' as const, value })),
    ...doc.placements.map((value) => ({ type: 'placement' as const, value })),
    ...doc.spawns.map((value) => ({ type: 'spawn' as const, value })),
    ...doc.objectives.map((value) => ({ type: 'objective' as const, value })),
    ...(doc.logic?.triggers??[]).map(value=>({type:'trigger' as const,value})),
  ];
}
export function nodeRotation(node: ForgeNode): Vec3 {
  return node.type === 'brush' || node.type === 'placement' || node.type==='trigger' ? node.value.rotation : [0, 0, node.value.facing];
}
export function patchForgeNode(node: ForgeNode, patch: Partial<ForgeEntity> & { team?: number }): ForgeNode {
  // These fields are shared by all variants; team is excluded for geometry.
  const { team, ...common } = patch;
  if (node.type === 'brush' || node.type==='trigger' || (node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring')) return { ...node, value: { ...node.value, ...common } } as ForgeNode;
  return { ...node, value: { ...node.value, ...common, ...(team === undefined ? {} : { team }) } } as ForgeNode;
}
export function nodeCategory(node: ForgeNode): string {
  if(node.type==='campaignFiring')return 'Campaign firing positions';
  if(node.type==='campaignPatrol')return 'Campaign patrol points';
  if(node.type==='campaignStart')return 'Campaign AI starts';
  if(node.type==='trigger')return 'Trigger volumes';
  return node.type === 'brush'
    ? 'Geometry'
    : node.type === 'spawn'
      ? 'Player spawns'
      : node.type === 'objective'
        ? 'Objectives'
        : {
            weap: 'Weapons',
            eqip: 'Equipment',
            vehi: 'Vehicles',
            bipd: 'Characters',
            scen: 'Scenery',
            itmc: 'Item collections',
            mach: 'Doors & devices',
            ctrl: 'Control terminals',
          }[node.value.tagClass];
}
export function mapForgeNodes(
  doc: QuickForgeDocument,
  update: (node: ForgeNode) => ForgeNode,
): QuickForgeDocument {
  return {
    ...doc,
    ...(doc.gameMode==='campaign'&&doc.campaignEncounters?{campaignEncounters:doc.campaignEncounters.map(entry=>{
      const old=campaignEncounterStarts(entry),starts=old.map((point,index)=>{
        const node:ForgeNode={type:'campaignStart',value:{id:campaignStartId(entry.name,point.id),name:entry.name+' / Start '+index,encounterName:entry.name,startId:point.id,position:point.position,facing:point.facingRadians,visible:point.visible!==false,locked:!!point.locked}};
        const revised=update(node);if(revised.type!=='campaignStart'||revised.value.encounterName!==entry.name||revised.value.startId!==point.id)throw Error('Campaign start ownership cannot be reassigned by a transform.');
        const v=revised.value;if(v.position.every((value,i)=>value===point.position[i])&&v.facing===point.facingRadians&&v.visible===(point.visible!==false)&&v.locked===!!point.locked)return point;
        return {...point,position:v.position,facingRadians:v.facing,visible:v.visible,locked:v.locked};
      });
      const oldPatrol=campaignPatrolPoints(entry),patrol=oldPatrol.map((point,index)=>{const node:ForgeNode={type:'campaignPatrol',value:{id:campaignPatrolId(entry.name,point.id),name:entry.name+' / Patrol '+index,encounterName:entry.name,startId:point.id,position:point.position,facing:point.facingRadians,waitSeconds:point.waitSeconds,weight:point.weight,visible:point.visible!==false,locked:!!point.locked}};const revised=update(node);if(revised.type!=='campaignPatrol'||revised.value.encounterName!==entry.name||revised.value.startId!==point.id)throw Error('Patrol ownership cannot be reassigned.');const v=revised.value;return v.position.every((n,i)=>n===point.position[i])&&v.facing===point.facingRadians&&v.visible===(point.visible!==false)&&v.locked===!!point.locked?point:{...point,position:v.position,facingRadians:v.facing,visible:v.visible,locked:v.locked};});
      const oldCombat=campaignCombatPoints(entry),firing=oldCombat.map((point,index)=>{const node:ForgeNode={type:'campaignFiring',value:{id:campaignFiringId(entry.name,point.id),name:entry.name+' / Firing '+index,encounterName:entry.name,startId:point.id,position:point.position,facing:0,group:point.group,visible:point.visible!==false,locked:!!point.locked}};const revised=update(node);if(revised.type!=='campaignFiring'||revised.value.encounterName!==entry.name||revised.value.startId!==point.id)throw Error('Firing position ownership cannot be reassigned.');const v=revised.value;return v.position.every((n,i)=>n===point.position[i])&&v.visible===(point.visible!==false)&&v.locked===!!point.locked?point:{...point,position:v.position,visible:v.visible,locked:v.locked};});
      const firingChanged=firing.some((p,i)=>p!==oldCombat[i]);const startChanged=starts.some((p,i)=>p!==old[i]),patrolChanged=patrol.some((p,i)=>p!==oldPatrol[i]);return startChanged||patrolChanged||firingChanged?{...entry,...(firingChanged?{combat:{...entry.combat!,points:firing}}:{}),...(startChanged?{starts,grid:undefined}:{}),...(patrolChanged?{patrol:{points:patrol}}:{})}:entry;
    })}:{}),
    geometry: doc.geometry.map((value) => update({ type: 'brush', value }).value as ForgeBrush),
    placements: doc.placements.map((value) => update({ type: 'placement', value }).value as ForgePlacement),
    spawns: doc.spawns.map((value) => update({ type: 'spawn', value }).value as ForgeSpawn),
    objectives: doc.objectives.map((value) => update({ type: 'objective', value }).value as ForgeObjective),
    ...(doc.logic?{logic:{...doc.logic,triggers:doc.logic.triggers.map(value=>update({type:'trigger',value}).value as LogicTrigger)}}:{}),
  };
}
export function transformForgeNode(
  node: ForgeNode,
  position: Vec3,
  rotation: Vec3,
  scale: Vec3 = [1, 1, 1],
): ForgeNode {
  if (node.value.locked) return node;
  if (
    ![...position, ...rotation, ...scale].every(Number.isFinite) ||
    position.some((n) => Math.abs(n) > 2048) ||
    scale.some((n) => n <= 0)
  )
    throw new Error('Use finite transforms and positive dimensions within ±2048 world units.');
  if(node.type==='campaignFiring'&&rotation.some(v=>Math.abs(v)>1e-6))throw Error('Native firing positions support XYZ only.');
  if((node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring')&&(Math.abs(rotation[0])>1e-6||Math.abs(rotation[1])>1e-6||scale.some(value=>Math.abs(value-1)>1e-6)))throw Error('Campaign AI points support XYZ position and Z facing only.');
  if (node.type === 'brush' || node.type==='trigger') {
    if (node.type === 'trigger' && (position.some(n => Math.abs(n) > 1500) || Math.abs(rotation[0]) > 0.00001 || Math.abs(rotation[1]) > 0.00001))
      throw new Error('Native trigger volumes support yaw rotation within ±1500 world units.');
    const dimensions = node.value.dimensions.map((value, i) => value * scale[i]) as Vec3;
    if (dimensions.some((n) => n < 0.1 || n > (node.type==='trigger'?128:512)))
      throw new Error(node.type === 'trigger' ? 'Trigger dimensions must stay between 0.1 and 128 world units.' : 'Brush dimensions must stay between 0.1 and 512 world units.');
    return { ...node, value: { ...node.value, position, rotation, dimensions } } as ForgeNode;
  }
  if (node.type === 'placement') return { ...node, value: { ...node.value, position, rotation } };
  if((node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring'))return {...node,value:{...node.value,position,facing:Math.atan2(Math.sin(rotation[2]),Math.cos(rotation[2]))}} as ForgeNode;
  if (node.type === 'spawn') return { ...node, value: { ...node.value, position, facing: rotation[2] } };
  return { ...node, value: { ...node.value, position, facing: rotation[2] } };
}
/** Pick by source room, only when requested. A marker in two rooms is
 * ambiguous if only one moves. Leave those for explicit selection. */
export function workshopRoomContents(source:BspWorkshopSource,selection:WorkshopSetSelection,nodes:readonly (ForgeNode|{type:"zone";value:import("./firefight").SpawnZone})[]){
  const ids=new Set([selection.anchorId,...selection.volumes]);
  const rooms=source.brushes.filter(b=>b.role==='space').map(b=>{
    const corners=b.vertices.map(p=>worldVertex(b,p));
    const min=[0,1,2].map(i=>Math.min(...corners.map(v=>v[i]))-1e-5);
    const max=[0,1,2].map(i=>Math.max(...corners.map(v=>v[i]))+1e-5);
    return {moves:ids.has(b.id),room:{...source,brushes:[b]},min,max};
  });
  const included:string[]=[],shared:string[]=[];
  for(const node of nodes){
    if(node.type==='brush'||(node.type!=='zone'&&(node.value.locked||!node.value.visible)))continue;
    const p=node.value.position;
    let moving=false,fixed=false;
    for(const {moves,room,min,max} of rooms){
      if(moves?moving:fixed)continue;
      if(p.some((n,i)=>n<min[i]||n>max[i])||!pointInsideWorkshop(room,p))continue;
      if(moves)moving=true;
      else fixed=true;
      if(moving&&fixed)break;
    }
    if(moving)(fixed?shared:included).push(node.value.id);
  }
  return {included,shared};
}

/** Existing QuickForge poses and Workshop hulls share one edit. Only the
 * trigger bounds scale. Models, AI and player starts keep native dimensions. */
export function applyWorkshopSet(doc:QuickForgeDocument,plan:ReturnType<typeof transformWorkshopSet>,
  ids:readonly string[]):QuickForgeDocument {
  if(plan.copyOnly)throw Error('Use Copy set here to join a copy to the original room.');
  return transformSetContents(doc,plan,ids);
}

function transformSetContents(doc:QuickForgeDocument,plan:ReturnType<typeof transformWorkshopSet>,
  ids:readonly string[]):QuickForgeDocument {
  if(!doc.workshop||doc.native||doc.workshop!==plan.basis)
    throw Error('The level changed. Select the Workshop set again.');
  const chosen=new Set(ids),pending=new Set(ids);
  if(chosen.size!==ids.length)throw Error('Choose each gameplay item once.');
  const next={...doc,workshop:plan.source};
  if(!chosen.size)return next;
  const result=mapForgeNodes(next,node=>{
    if(!chosen.has(node.value.id))return node;
    if(node.type==='brush'||!pending.delete(node.value.id))
      throw Error('The selected gameplay item is not unique. Review the selection.');
    if(node.value.locked||!node.value.visible)
      throw Error('Unlock and show '+node.value.name+' before moving it with this set.');
    const [x,y,z]=nodeRotation(node);
    const yaw=z+plan.radians;
    const rotation:Vec3=node.type==='campaignFiring'?[0,0,0]:[x,y,plan.radians===0?z:Math.atan2(Math.sin(yaw),Math.cos(yaw))];
    const k=node.type==='trigger'?plan.scale:1;
    return transformForgeNode(node,plan.point(node.value.position),rotation,[k,k,k]);
  });
  if(pending.size)throw Error('A gameplay item changed. Clear the list and choose the items again.');
  if(result.gameMode==='campaign'&&result.campaignEncounters){
    result.campaignEncounters=result.campaignEncounters.map(entry=>{
      const starts=campaignEncounterStarts(entry);
      if(!starts.every(p=>chosen.has(campaignStartId(entry.name,p.id))))return entry;
      const position=plan.point(entry.position);
      if(position.some(v=>!Number.isFinite(v)||Math.abs(v)>2048))
        throw Error('The center of '+entry.name+' would leave the map. Move it closer.');
      return {...entry,position};
    });
  }
  return result;
}

/** A mixed spawner has one encounter per enemy type, but moves as a unit. */
export function workshopSpawnerGroups(entries:QuickForgeDocument['campaignEncounters'],nodes:readonly ForgeNode[]){
  const groups=new Map<string,{names:string[];ids:string[];blocked?:string}>();
  const byName=new Map<string,string>();
  for(const entry of entries??[]){
    const key=entry.spawner?.group;
    if(!key)continue;
    if(!groups.has(key))groups.set(key,{names:[],ids:[]});
    groups.get(key)!.names.push(entry.name);
    byName.set(entry.name,key);
  }
  for(const node of nodes){
    if(node.type!=='campaignStart'&&node.type!=='campaignPatrol'&&node.type!=='campaignFiring')continue;
    const group=groups.get(byName.get(node.value.encounterName)??'');
    if(!group)continue;
    group.ids.push(node.value.id);
    if(node.value.locked||!node.value.visible)group.blocked??=node.value.name;
  }
  return [...groups.values()].filter(group=>group.ids.length);
}

export function remainingSquadPoints(nodes:readonly ForgeNode[],ids:ReadonlySet<string>){
  const points=nodes.flatMap(n=>n.type==='campaignStart'||n.type==='campaignPatrol'||n.type==='campaignFiring'?[n.value]:[]);
  const squads=new Set(points.filter(p=>ids.has(p.id)).map(p=>p.encounterName));
  return points.filter(p=>squads.has(p.encounterName)&&!ids.has(p.id));
}

export interface TeamCopy { swap?:boolean; omitFlags?:boolean }

function teamMarker(node:ForgeNode){
  return node.type==='objective'&&node.value.kind==='ctfFlag';
}

/** Only fields with team semantics. A hill index or a teleport channel can also be 0 or 1. */
export function planTeamCopy(existing:readonly ForgeObjective[],nodes:ForgeNode[],options:TeamCopy={}){
  const occupied=new Set(existing.filter(o=>o.kind==='ctfFlag').map(o=>o.team));
  const flags:number[]=[];
  let count=0,issue='';
  const result:ForgeNode[]=[];
  for(const node of nodes){
    const flag=teamMarker(node);
    if(node.type!=='spawn'&&!(node.type==='objective'&&flag)&&
       !(node.type==='placement'&&['vehi','weap','eqip','itmc'].includes(node.value.tagClass))){
      result.push(node);
      continue;
    }
    const original=node.value.team;
    if(original!==0&&original!==1){
      if(flag&&!options.omitFlags)issue='Assign each flag to Red or Blue before copying.';
      if(!flag||!options.omitFlags)result.push(node);
      continue;
    }
    const team=options.swap?1-original:original;
    count++;
    if(flag){
      flags.push(team);
      if(options.omitFlags)continue;
      if(occupied.has(team))issue=(team===0?'Red':'Blue')+' would have two flags. Swap teams or leave the flags out of the copy.';
      occupied.add(team);
    }
    if(team===original){result.push(node);continue;}
    const copy=structuredClone(node);
    if(copy.type==='spawn'||copy.type==='objective'||copy.type==='placement'){
      copy.value.team=team;
      const generated=flag?/^(Red|Blue) flag(?: copy)*$/:/^(Red|Blue) CTF start \d+(?: copy)*$/;
      if((flag||copy.type==='spawn')&&generated.test(copy.value.name))
        copy.value.name=copy.value.name.replace(/^(Red|Blue)/,team===0?'Red':'Blue');
    }
    result.push(copy);
  }
  return {nodes:result,issue,flags,count};
}

/** Reuse the move preview but keep the source and its script bindings intact.
 * Campaign points are scoped by squad name. Never append them to the original. */
export function copyWorkshopSet(doc:QuickForgeDocument,plan:ReturnType<typeof transformWorkshopSet>,
  ids:readonly string[],fightId?:string,wire=false,teams?:TeamCopy):QuickForgeDocument {
  const moved=transformSetContents(doc,plan,ids);
  let source=plan.basis;
  const volumes=plan.source.brushes.filter((b,i)=>b!==source.brushes[i]);
  if(source.brushes.length+volumes.length>64)throw Error('This copy would exceed 64 volumes. Select fewer pieces.');
  const standalone=plan.source.portals.filter((p,i)=>!p.fit&&p!==source.portals[i]);
  if(source.portals.length+plan.portalCount>32)throw Error('This copy would exceed 32 portals. Select fewer pieces.');
  for(const volume of volumes){
    const copy=structuredClone(volume);
    copy.id=crypto.randomUUID();
    copy.name=nextWorkshopName(source.brushes,volume.name+' copy');
    if(new TextEncoder().encode(copy.name).length>100)copy.name=nextWorkshopName(source.brushes,'Copy');
    source=duplicateWorkshopVolume(source,volume.id,copy);
  }
  source={...source,portals:[...source.portals,...standalone.map(p=>({...structuredClone(p),id:crypto.randomUUID()}))]};
  const chosen=new Set(ids),squads=new Set<string>(),ordinary:ForgeNode[]=[];
  const nodes=forgeNodes(moved);
  for(const node of nodes){
    if(!chosen.has(node.value.id))continue;
    if(node.type==='campaignStart'||node.type==='campaignFiring'||node.type==='campaignPatrol')
      squads.add(node.value.encounterName);
    else ordinary.push(node);
  }
  if((doc.logic?.triggers.length??0)+ordinary.filter(n=>n.type==='trigger').length>64)
    throw Error('This copy would exceed 64 trigger areas. Select fewer areas or remove unused ones.');
  const items=planTeamCopy(doc.objectives,ordinary,teams);
  if(items.issue)throw Error(items.issue);
  const appended=items.nodes.length?appendForgeNodes({...doc,workshop:source},items.nodes):undefined;
  const links=wire&&appended?collectDeviceLinks(doc,items.nodes):undefined;
  const result=appended&&links&&(links.devices.length||links.rules.length)
    ?attachDeviceLinks(appended.document,links,items.nodes,appended.ids)
    :appended?.document??{...doc,workshop:source};
  if(fightId&&!squads.size)throw Error('Include the squads used by this fight.');
  if(!squads.size)return result;
  const missing=remainingSquadPoints(nodes,chosen)[0];
  if(missing)throw Error('Include every start, patrol and firing point for '+missing.encounterName+' or deselect that squad.');
  const entries=doc.campaignEncounters??[],occupied=entries.flatMap(campaignEncounterStarts);
  if(entries.length+squads.size>16)throw Error('A campaign supports up to 16 squads. Choose fewer squads.');
  const taken=new Set(entries.map(e=>e.name.toLowerCase())),groups=new Map<string,string>();
  const names=new Map<string,string>();
  const copies=(moved.campaignEncounters??[]).filter(e=>squads.has(e.name)).map(e=>{
    const copy=structuredClone(e);
    copy.name=nextCampaignCopyName(e.name,taken);
    names.set(e.name,copy.name);
    if(copy.spawner){
      const group=copy.spawner.group;
      if(!groups.has(group))groups.set(group,crypto.randomUUID());
      copy.spawner.group=groups.get(group)!;
    }
    const starts=campaignEncounterStarts(copy);
    if(occupied.length+starts.length>128)throw Error('A campaign supports up to 128 starts. Choose fewer squads.');
    for(const p of [...starts,...campaignPatrolPoints(copy),...campaignCombatPoints(copy)]){
      const [x,y,z]=p.position;
      if(!pointInsideForgeRoom(result,[x,y,z+.05]))throw Error(e.name+' would have a point outside playable space. Include the connecting rooms or change the offset.');
    }
    for(const p of starts){
      if(occupied.some(q=>Math.hypot(...p.position.map((v,i)=>v-q.position[i]))<.1))
        throw Error(e.name+' would overlap another squad start. Move the copy farther away.');
      occupied.push(p);
    }
    return copy;
  });
  const combined={...result,campaignEncounters:[...entries,...copies]};
  if(!fightId)return combined;
  const areas=new Map<string,string>(),pickups=new Map<string,string>();
  ordinary.forEach((node,i)=>{
    if(node.type==='placement'&&appended)pickups.set(node.value.id,appended.ids[i]);
    if(node.type==='trigger'&&appended){
      if(!pointInsideForgeRoom(combined,node.value.position))
        throw Error(node.value.name+' would be centered outside playable space. Include its room or change the offset.');
      areas.set(node.value.id,appended.ids[i]);
    }
  });
  return copyWorkshopFight(combined,fightId,areas,names,pickups);
}

export function removeForgeNodes(doc: QuickForgeDocument, ids: string[]): QuickForgeDocument {
  const keep = (value: ForgeEntity) => value.locked || !ids.includes(value.id);
  const removed=new Set(forgeNodes(doc).filter(n=>!keep(n.value)).map(n=>n.value.id));
  let result:QuickForgeDocument={
    ...doc,
    ...(doc.gameMode==='campaign'&&doc.campaignEncounters?{campaignEncounters:doc.campaignEncounters.map(entry=>{
      const old=campaignEncounterStarts(entry),starts=old.filter(point=>point.locked||!ids.includes(campaignStartId(entry.name,point.id)));
      const oldPatrol=campaignPatrolPoints(entry),patrol=oldPatrol.filter(p=>p.locked||!ids.includes(campaignPatrolId(entry.name,p.id)));let revised=patrol.length===oldPatrol.length?entry:{...entry,patrol:patrol.length?{points:patrol}:undefined};campaignPatrolPoints(revised);const oldFiring=campaignCombatPoints(entry),firing=oldFiring.filter(p=>p.locked||!ids.includes(campaignFiringId(entry.name,p.id)));if(firing.length!==oldFiring.length){if(!firing.length)throw Error('Keep one firing position, or explicitly Reset firing source in Creator Studio.');revised={...revised,combat:{...entry.combat!,points:firing}};}
      if(starts.length===old.length)return revised;
      if(entry.spawner?.minimum && starts.length<entry.spawner.minimum)throw Error('Lower Minimum enemies in the AI inspector before removing these starts.');
      if(!starts.length||entry.difficulty&&[entry.difficulty.normal,entry.difficulty.insane].some(count=>count>starts.length))throw Error('Keep at least one campaign start and enough for both difficulty populations. Lower overrides first, or Remove encounter in Creator Studio.');
      return {...revised,starts,count:starts.length,grid:undefined};
    })}:{}),
    geometry: doc.geometry.filter(keep),
    placements: doc.placements.filter(keep),
    spawns: doc.spawns.filter(keep),
    objectives: doc.objectives.filter(keep),
    ...(doc.logic?{logic:removeLogicReferences(doc,removed)}:{}),
  };
  for(const kind of ['raceCheckpoint','oddball'] as const){
    if(!doc.objectives.some(o=>o.kind===kind&&removed.has(o.id)))continue;
    const remaining=result.objectives.find(o=>o.kind===kind);
    if(remaining)result=orderGameMarkers(result,remaining);
  }
  return result;
}
export function duplicateForgeNodes(
  doc: QuickForgeDocument,
  ids: string[],
): { document: QuickForgeDocument; ids: string[] } {
  const nodes=forgeNodes(doc).filter(n=>ids.includes(n.value.id)&&!n.value.locked);
  return appendForgeNodes(doc,nodes,hillCopyOffset(doc,nodes)??[1,1,0]);
}
/** Clone source references, never source instance identities. Used by copy/paste
 * and Alt-drag so the entire placement change is one authored transaction. */
export function appendForgeNodes(doc:QuickForgeDocument,nodes:ForgeNode[],offset:Vec3=[0,0,0]):{document:QuickForgeDocument;ids:string[]}{
  const result = structuredClone(doc),
    created: string[] = [];
  const unlocked=nodes.filter(n=>!n.value.locked);
  if(unlocked.some(teamMarker)&&planTeamCopy(doc.objectives,unlocked).issue)
    throw Error('Each team can have one flag. Copy and paste the selection to choose teams or leave flags out.');
  for (const node of unlocked) {
    if(node.type==='campaignFiring'){const group=result.campaignEncounters?.find(e=>e.name===node.value.encounterName);if(!group?.combat||result.gameMode!=='campaign')throw Error('Customize the owning encounter firing source first.');const points=campaignCombatPoints(group);if(points.length>=512)throw Error('Native firing position limit512 reached.');const id=crypto.randomUUID(),position=node.value.position.map((v,i)=>v+offset[i]) as Vec3;transformForgeNode(node,position,[0,0,0]);const combat={...group.combat,points:[...points,{id,position,group:node.value.group,visible:node.value.visible,locked:false}]};campaignCombatPoints({...group,combat});group.combat=combat;created.push(campaignFiringId(group.name,id));continue;}
    if(node.type==='campaignPatrol'){
      const group=result.campaignEncounters?.find(e=>e.name===node.value.encounterName);if(!group||result.gameMode!=='campaign')throw Error('Include the owning campaign encounter first.');const points=campaignPatrolPoints(group);if(points.length>=32)throw Error('Native patrol supports32points per group.');const position=node.value.position.map((v,i)=>v+offset[i]) as Vec3;transformForgeNode(node,position,nodeRotation(node));const id=crypto.randomUUID();const patrol={points:[...points,{id,position,facingRadians:node.value.facing,waitSeconds:node.value.waitSeconds,weight:node.value.weight,visible:node.value.visible,locked:false}]};campaignPatrolPoints({...group,patrol});group.patrol=patrol;created.push(campaignPatrolId(group.name,id));continue;
    }
    if(node.type==='campaignStart'){
      const group=result.campaignEncounters?.find(entry=>entry.name===node.value.encounterName);if(!group||result.gameMode!=='campaign')throw Error('Include this encounter and its actor in the destination campaign first.');
      const starts=campaignEncounterStarts(group);if(starts.length>=32||(result.campaignEncounters??[]).reduce((sum,entry)=>sum+(entry.count??1),0)>=128)throw Error('Campaign start capacity reached (32 per group,128 total).');
      const position=node.value.position.map((value,i)=>value+offset[i]) as Vec3;transformForgeNode(node,position,nodeRotation(node));
      const id=crypto.randomUUID();group.starts=[...starts,{id,position,facingRadians:node.value.facing,visible:node.value.visible,locked:false}];group.count=group.starts.length;delete group.grid;created.push(campaignStartId(group.name,id));continue;
    }
    const copy = structuredClone(node);
    copy.value.id = crypto.randomUUID();
    copy.value.name = `${copy.value.name || nodeCategory(node)} copy`;
    copy.value.position=copy.value.position.map((v,i)=>v+offset[i]) as Vec3;
    transformForgeNode(copy,copy.value.position,nodeRotation(copy),[1,1,1]);
    created.push(copy.value.id);
    if (copy.type === 'brush') result.geometry.push(copy.value);
    else if (copy.type === 'placement') {delete copy.value.nativeName;delete copy.value.transportSignals;result.placements.push(copy.value);}
    else if (copy.type === 'spawn') result.spawns.push(copy.value);
    else if(copy.type==='objective') result.objectives.push(copy.value);
    else {delete copy.value.nativeName;result.logic??={schemaVersion:1,triggers:[],devices:[],rules:[]};result.logic.triggers.push(copy.value);}
  }
  if(result.objectives.length>doc.objectives.length)
    assignCopiedObjectives(doc.objectives,result.objectives.slice(doc.objectives.length));
  return { document: result, ids: created };
}
export function snapPoint(position: Vec3, step: number): Vec3 {
  return step > 0 ? (position.map((n) => Math.round(n / step) * step) as Vec3) : [...position];
}
export function createBrush(kind: BrushKind, point: Vec3, materialId: string): ForgeBrush {
  const dimensions: Vec3 =
    kind === 'room'
      ? [16, 20, 6]
      : kind === 'terrain'
        ? [12, 12, 3]
        : kind === 'caveTunnel'
          ? [4, 12, 4]
      : kind === 'wall'
        ? [8, 0.5, 4]
        : kind === 'floor'
          ? [8, 8, 0.25]
          : kind === 'ramp' || kind === 'stairs'
            ? [4, 6, 2]
            : kind === 'platform'
              ? [6, 6, 0.75]
              : [2, 2, 2];
  return {
    id: crypto.randomUUID(),
    name: brushNames[kind],
    kind,
    position: [point[0], point[1], point[2] + dimensions[2] / 2 + 0.02],
    rotation: [0, 0, 0],
    dimensions,
    materialId,
    visible: true,
    locked: false,
    steps: kind === 'terrain' ? 8 : kind === 'caveTunnel' ? 12 : 4,
    heights: kind === 'terrain' ? Array(81).fill(0) : [],
  };
}
export function catalogAssets(open: OpenProject): ForgeAsset[] {
  if (!open.inspection || !open.project.source) return [];
  return open.inspection.tags
    .filter((tag) => ['scen', 'weap', 'eqip', 'vehi', 'bipd', 'itmc', 'mach', 'ctrl'].includes(tag.class))
    .map((tag) => ({
      key: `${open.project.id}:${tag.id}`,
      tagId: tag.id,
      name: tag.path.split(/[\\/]/).filter(Boolean).at(-1) ?? tag.path,
      path: tag.path,
      class: tag.class as ForgePlacement['tagClass'],
      sourceProjectId: open.project.id,
      sourceSha256: open.inspection!.sha256,
      cacheVersion: open.inspection!.header.version,
    }));
}
export type KitModel = Pick<ForgeModel,"name"|"path"|"class"> & {tagId:null;sourceProjectId:null;sourceSha256:null};
export function placeAsset(asset: ForgeModel | KitModel, position: Vec3): ForgePlacement {
  return {
    tagId: asset.tagId,
    id: crypto.randomUUID(),
    name: asset.name,
    tagPath: asset.path,
    tagClass: asset.class,
    sourceProjectId: asset.sourceProjectId,
    sourceSha256: asset.sourceSha256,
    position,
    rotation: [0, 0, 0],
    team: -1,
    respawnSeconds: 30,
    visible: true,
    locked: false,
  };
}

/** The compiled sky must always match the document's selected source.
 * Keep the editable preview available to bake onto a different sky. */
export function assignForgeSky(doc:QuickForgeDocument,skyPath:string|null):QuickForgeDocument {
  if(doc.skyPath===skyPath)return doc;
  const next={...doc,skyPath};
  delete next.nativeLighting;
  return next;
}

export function setForgeQuality(doc:QuickForgeDocument,buildQuality:QuickForgeDocument['buildQuality']):QuickForgeDocument {
  const next={...doc,buildQuality};
  if(doc.nativeLighting)next.nativeLighting={...doc.nativeLighting,quality:buildQuality};
  return next;
}

export function forgePlayerStart(mode:ForgeMode,index:number,point:Vec3,facing=0):ForgeSpawn {
  return {
    id:crypto.randomUUID(),name:`Player start ${index+1}`,
    position:[point[0],point[1],point[2]+0.1],facing,
    team:mode==='teamSlayer'||mode==='ctf'?index%2:0,
    gameModes:[mode],visible:true,locked:false,
  };
}

export function workshopStartCount(mode:ForgeMode) {
  return ['campaign','firefight','zombie'].includes(mode)?1:4;
}

function clearStart(doc:QuickForgeDocument,source:BspWorkshopSource,[x,y,z]:Vec3){
  if(doc.placements.some(other=>Math.hypot(other.position[0]-x,other.position[1]-y)<1))return false;
  if(pointInsideWorkshop(source,[x,y,z-0.15]))return false;
  return [-0.25,0.25].every(dx=>[-0.25,0.25].every(dy=>[0,0.35,0.7].every(dz=>
    pointInsideWorkshop(source,[x+dx,y+dy,z+dz]))));
}

/** Old room footprints can disappear when the creator replaces or moves geometry. */
export function strandedCampaignStarts(doc:QuickForgeDocument){
  const source=doc.workshop;
  if(!source||doc.native||doc.gameMode!=='campaign')return [];
  return doc.spawns.filter(({position:[x,y,z]})=>
    !pointInsideWorkshop(source,[x,y,z])||!pointInsideWorkshop(source,[x,y,z+.75]));
}

/** Place an editable destination on clear floor inside the selected volume. */
export function workshopArrivalArea(doc:QuickForgeDocument,room:BspBrush,moveId?:string){
  const source=doc.workshop;
  if(doc.native||doc.gameMode!=='campaign'||!source||room.role!=='space'||!source.brushes.includes(room))
    throw Error('Select a playable room in an editable campaign.');
  const floor=room.faces.find(face=>worldFaceNormal(room,face)[2]<-0.99999);
  if(!floor)throw Error('Choose a flat floor or place a trigger volume in the Level Editor.');
  const center=workshopPivot(room,floor.vertices);
  const selected={...source,brushes:[room]};
  const candidates=[center,...floor.vertices.map(index=>worldVertex(room,room.vertices[index]).map((v,i)=>(v+center[i])/2) as Vec3)];
  const position=candidates.find(([x,y,z])=>
    !doc.spawns.some(s=>Math.abs(s.position[2]-z)<1.5&&Math.hypot(s.position[0]-x,s.position[1]-y)<2)&&
    [-1,0,1].every(dx=>[-1,0,1].every(dy=>clearStart(doc,source,[x+dx,y+dy,z+.1])&&
      pointInsideWorkshop(selected,[x+dx,y+dy,z+.1])&&pointInsideWorkshop(selected,[x+dx,y+dy,z+.98])&&
      pointInsideWorkshop(source,[x+dx,y+dy,z+.98]))));
  if(!position)throw Error('Clear a 2 × 2 space away from player starts, or place a trigger volume by hand.');
  const [x,y,z]=position;
  if([x,y,z+.5].some(n=>!Number.isFinite(n)||Math.abs(n)>1500))
    throw Error('Move the destination within 1500 units of the map origin.');
  if(doc.logic?.triggers.some(t=>t.id!==moveId&&Math.hypot(t.position[0]-x,t.position[1]-y,t.position[2]-z-.5)<.01))
    throw Error('A trigger already occupies this spot. Select it in the Level Editor to edit its objective.');
  if(moveId!==undefined){
    const logic=doc.logic,targets=logic?.triggers.filter(t=>t.id===moveId);
    if(!logic||targets?.length!==1||!targets[0].visible||targets[0].locked||!targets[0].nativeName)
      throw Error('Select a named, visible and unlocked destination.');
    if(logic.manualSource!=null||targets[0].nativeName.startsWith('extraction_'))
      throw Error('Move this area in the Level Editor and review its scripted connections.');
    const moved:LogicTrigger={...targets[0],position:[x,y,z+.5],dimensions:[2,2,1],rotation:[0,0,0]};
    return {document:{...doc,logic:{...logic,triggers:logic.triggers.map(t=>t===targets[0]?moved:t)}},id:moveId};
  }
  const result=addLogicTrigger(doc,[x,y,z+.5]);
  const area=result.document.logic!.triggers.find(t=>t.id===result.id)!;
  area.name=room.name;
  area.dimensions=[2,2,1];
  return result;
}

/** Lay out one campaign room without renumbering starts used by other rooms. */
export function lineUpCampaignStarts(doc:QuickForgeDocument,room:BspBrush,count:number,degrees:number,spacing:number,recover=false):ForgeSpawn[]{
  const source=doc.workshop;
  if(doc.native||doc.gameMode!=='campaign'||!source||room.role!=='space'||!source.brushes.includes(room))
    throw Error('Select a room in an editable campaign.');
  if(!Number.isInteger(count)||count<(recover?1:2)||count>4||!Number.isFinite(degrees)||Math.abs(degrees)>360||!Number.isFinite(spacing)||spacing<1)
    throw Error('Choose 2–4 starts, a facing from −360° to 360° and spacing of at least 1 unit.');
  const floor=room.faces.find(face=>worldFaceNormal(room,face)[2]<-0.99999);
  if(!floor)throw Error('Choose a room with a flat floor.');
  const selected={...source,brushes:[room]};
  const members=recover?strandedCampaignStarts(doc):doc.spawns.filter(s=>pointInsideWorkshop(selected,s.position));
  if(recover&&members.length!==count)throw Error('The starts changed. Review the positions and try again.');
  if(members.some(s=>s.locked||!s.visible))throw Error(recover?'Show and unlock the stranded starts first.':'Show and unlock all starts in this room first.');
  const {shared}=workshopRoomContents(source,{anchorId:room.id,volumes:[],portals:[]},
    members.map(value=>({type:'spawn' as const,value})));
  if(shared.length)throw Error('Move starts out of overlapping rooms before lining them up.');
  if(members.length>count)throw Error('Choose at least '+members.length+' starts or move the extra starts out of this room.');
  const center=workshopPivot(room,floor.vertices);
  const angle=degrees*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  const fixed=doc.spawns.filter(other=>!members.includes(other));
  const clear=(point:Vec3)=>[0,0.5,1].every(step=>{
    const p:Vec3=[point[0]+c*step,point[1]+s*step,point[2]+.1];
    return pointInsideWorkshop(selected,p)&&clearStart(doc,source,p)&&
      !fixed.some(other=>Math.hypot(...other.position.map((n,j)=>n-p[j]))<1);
  });
  // Try the middle first, then either side of a central ramp or existing starts.
  const candidates=[center];
  if(recover)floor.vertices.forEach((vertex,i)=>{
    const corner=worldVertex(room,room.vertices[vertex]);
    const next=worldVertex(room,room.vertices[floor.vertices[(i+1)%floor.vertices.length]]);
    candidates.push([(center[0]+corner[0])/2,(center[1]+corner[1])/2,center[2]],
      [center[0]/2+(corner[0]+next[0])/4,center[1]/2+(corner[1]+next[1])/4,center[2]]);
  });
  const result=doc.spawns.slice();
  const row=candidates.map(origin=>Array.from({length:count},(_,i):Vec3=>{
    const offset=(i-(count-1)/2)*spacing;
    return [origin[0]-s*offset,origin[1]+c*offset,origin[2]];
  })).find(points=>points.every(clear));
  if(!row)throw Error('Starts need more room to walk forward. Turn the row, reduce spacing or move obstacles.');
  for(let i=0;i<count;i++){
    const point=row[i];
    const old=members[i];
    const start=old?{...old,position:[point[0],point[1],point[2]+0.1] as Vec3,facing:angle}
      :forgePlayerStart(doc.gameMode,result.length,point,angle);
    if(old)result[result.indexOf(old)]=start;
    else result.push(start);
  }
  return result;
}

/** Seed only an empty room. Existing starts and gameplay objects stay untouched. */
export function roomPlayerStarts(doc:QuickForgeDocument,room:BspBrush):ForgeSpawn[] {
  const source=doc.workshop;
  if(!source||doc.spawns.length||room.role!=='space'||!source.brushes.includes(room))
    throw Error('Select an empty room without player starts.');
  const floor=room.faces.find(face=>worldFaceNormal(room,face)[2]<-0.99999);
  if(!floor)throw Error('Choose a room with a flat floor or place starts in Objects & gameplay → Inspector → Palette.');
  const center=workshopPivot(room,floor.vertices);
  const starts:ForgeSpawn[]=[];
  const count=workshopStartCount(doc.gameMode);
  const corners=floor.vertices.map(index=>worldVertex(room,room.vertices[index]));
  const points:Vec3[]=count===1?[center]:corners.map(([x,y,z])=>[(center[0]+x)/2,(center[1]+y)/2,z]);
  for(const point of points){
    const start=forgePlayerStart(doc.gameMode,starts.length,point,
      count===1?0:Math.atan2(center[1]-point[1],center[0]-point[0]));
    const [x,y]=start.position;
    if(starts.some(other=>Math.hypot(other.position[0]-x,other.position[1]-y)<1))continue;
    if(!clearStart(doc,source,start.position))continue;
    starts.push(start);
    if(starts.length===count)return starts;
  }
  throw Error('No clear layout fits here. Choose a larger room or place starts in Objects & gameplay → Inspector → Palette.');
}

/** Snap horizontally. CE requires the marker itself to be inside the room,
 * even when the player clicked the exact floor plane. */
export function objectiveFloor(point:Vec3,step:number):Vec3{
  const [x,y]=snapPoint(point,step);
  return [x,y,point[2]];
}

export function raisedMarker([x,y,z]:Vec3):Vec3{
  return [x,y,z+.1];
}

/** Repair the exact boundary placement produced by older palette presets.
 * Never move a locked marker, an intentional height or a wall violation. */
export function floorMarkerRepair(doc:QuickForgeDocument,report:GeometryReport|null){
  if(!report||report.valid||doc.native||doc.workshop)return;
  const room=doc.geometry.find(b=>b.kind==='room');
  if(!room||room.rotation.some(n=>n!==0))return;
  const floor=room.position[2]-room.dimensions[2]/2;
  const outside=new Set(report.issues.filter(i=>i.code==='PLACEMENT_OUTSIDE_ROOM').flatMap(i=>i.brushIds));
  const ids:string[]=[];
  const objectives=doc.objectives.map(o=>{
    if(!outside.has(o.id)||o.locked||!['hill','teleportFrom','teleportTo'].includes(o.kind)||Math.abs(o.position[2]-floor)>.00001)return o;
    const position=raisedMarker(o.position);
    if(!pointInsideForgeRoom(doc,position))return o;
    ids.push(o.id);
    return {...o,position};
  });
  if(ids.length)return {ids,document:{...doc,objectives}};
}

/** Only complete channels and areas may move as a unit. Partial selections
 * keep the existing individual marker and gizmo controls. */
export function objectiveGroup(doc:QuickForgeDocument,nodes:ForgeNode[]){
  if(nodes.length<2||doc.native)return;
  const members=nodes.flatMap(n=>n.type==='objective'?[n.value]:[]);
  if(members.length!==nodes.length)return;
  const linked=linkedMarkers(doc.objectives,members[0]);
  const ids=new Set(members.map(o=>o.id));
  if(linked.length!==nodes.length||!linked.every(o=>ids.has(o.id)))return;
  const hill=linked[0].kind==='hill';
  if(hill?!hillAreas(linked)[0]?.valid:
    !linked.some(o=>o.kind==='teleportFrom')||!linked.some(o=>o.kind==='teleportTo'))return;
  const ranges=[0,1,2].map(i=>{
    const values=linked.map(o=>o.position[i]);
    return [Math.min(...values),Math.max(...values)];
  });
  const center=ranges.map(([a,b])=>(a+b)/2) as Vec3;
  const size=ranges.map(([a,b])=>b-a) as Vec3;
  const locked=linked.find(o=>o.locked);
  const index=netgameUsageId(linked[0]);
  function change(property:'center'|'size'|'facing',axis:number,value:number){
    if(locked)throw Error('Unlock '+locked.name+' before editing this group.');
    if(!Number.isFinite(value)||![0,1,2].includes(axis))throw Error('Choose a valid axis and a finite value.');
    if(property==='size'&&(!hill||axis===2||value<.1||!size[axis]))throw Error('Use a hill width and depth of at least 0.1 units.');
    if(property==='facing'&&(hill||linked.filter(o=>o.kind==='teleportTo').length!==1))
      throw Error('Select one exit to set its direction.');
    const objectives=doc.objectives.map(o=>{
      if(!ids.has(o.id))return o;
      if(property==='facing')return o.kind==='teleportTo'?{...o,facing:value*Math.PI/180}:o;
      const position:Vec3=[...o.position];
      position[axis]=property==='center'?position[axis]+value-center[axis]:
        center[axis]+(position[axis]-center[axis])*value/size[axis];
      if(!position.every(v=>Number.isFinite(v)&&Math.abs(v)<=2048)||!pointInsideForgeRoom(doc,position))
        throw Error('Keep '+o.name+' inside the room and above the floor.');
      return {...o,position};
    });
    if(hill&&!hillAreas(objectives.filter(o=>ids.has(o.id)))[0]?.valid)
      throw Error('Keep at least three distinct corners around the hill.');
    return {...doc,objectives};
  }
  const exits=linked.filter(o=>o.kind==='teleportTo');
  return {hill,index,center,size,locked,exit:exits.length===1?exits[0]:undefined,change};
}

/** A whole polygon needs room for its footprint. Preserve custom shapes and
 * heights and leave partial selections and mixed room copies unchanged. */
export function hillCopyOffset(doc:QuickForgeDocument,nodes:ForgeNode[]):Vec3|undefined{
  if(nodes.length<3||nodes.length>8)return;
  const hills=nodes.flatMap(n=>n.type==='objective'&&n.value.kind==='hill'?[n.value]:[]);
  if(hills.length!==nodes.length)return;
  const [area,...rest]=hillAreas(hills);
  if(!area?.valid||rest.length)return;
  const bounds=(points:Vec3[])=>{
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    return {x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys)};
  };
  const b=bounds(area.polygon);
  const occupied=hillAreas(doc.objectives).filter(h=>h.valid).map(h=>bounds(h.polygon));
  const w=b.x1-b.x0+.5,h=b.y1-b.y0+.5;
  for(const [dx,dy] of [[w,0],[-w,0],[0,h],[0,-h],[w,h],[-w,h],[w,-h],[-w,-h]]){
    if(occupied.some(o=>b.x1+dx>=o.x0&&b.x0+dx<=o.x1&&b.y1+dy>=o.y0&&b.y0+dy<=o.y1))continue;
    if(hills.every(({position:[x,y,z]})=>pointInsideForgeRoom(doc,[x+dx,y+dy,z])&&forgeAreaFits(doc,[x+dx,y+dy,z],0)))
      return [dx,dy,0];
  }
}

/** Only the sequence and facing change. Preserve map row order and object identities. */
export function editRaceCourse(doc:QuickForgeDocument,action:'reverse'|'aim'|'start',selected:string){
  const course=doc.objectives.filter(o=>o.kind==='raceCheckpoint').sort((a,b)=>a.sequence-b.sequence);
  if(course.length<2||course.length>32||course.some((o,i)=>o.sequence!==i))
    throw Error('Use 2–32 checkpoints and Fix numbering before editing the course.');
  const start=course.findIndex(o=>o.id===selected);
  if(start<0)throw Error('Select a checkpoint again.');
  if(action==='start')course.push(...course.splice(0,start));
  if(action==='reverse'){
    if(course.length===2)return doc;
    course.push(...course.splice(1).reverse());
  }
  const changes=new Map<ForgeObjective,ForgeObjective>();
  course.forEach((o,sequence)=>{
    let facing=o.facing;
    if(action!=='start'){
      const [x,y]=course[(sequence+1)%course.length].position;
      const dx=x-o.position[0],dy=y-o.position[1];
      if(!(Math.hypot(dx,dy)>0))throw Error('Move '+o.name+' apart from the next checkpoint first.');
      facing=Math.atan2(dy,dx);
    }
    if(o.sequence===sequence&&o.facing===facing)return;
    if(o.locked)throw Error('Unlock '+o.name+' to change the course.');
    changes.set(o,{...o,sequence,facing});
  });
  return changes.size?{...doc,objectives:doc.objectives.map(o=>changes.get(o)??o)}:doc;
}

export function placeRaceLoop(doc:QuickForgeDocument,center:Vec3,ids:()=>string=()=>crypto.randomUUID()){
  if(doc.objectives.some(o=>o.kind==='raceCheckpoint'))throw Error('This map already has a course. Add individual checkpoints to extend it.');
  if(doc.objectives.length>196)throw Error('Free four objective slots before placing a loop.');
  const [x,y,z]=center;
  const corners:Vec3[]=[[x-4,y-4,z],[x+4,y-4,z],[x+4,y+4,z],[x-4,y+4,z]];
  const solids=doc.workshop?[]:doc.geometry.filter(b=>b.kind!=='room');
  const decks=solids.filter(b=>['box','floor','platform'].includes(b.kind)&&
    b.rotation[0]===0&&b.rotation[1]===0&&Math.abs(b.position[2]+b.dimensions[2]/2-z)<.01);
  function supported([cx,cy]:Vec3){
    // Workshop containment already excludes solids. A QuickForge deck can
    // support a marker above the room floor, including a rotated platform.
    return [-.25,0,.25].every(dx=>[-.25,0,.25].every(dy=>{
      const px=cx+dx,py=cy+dy;
      if(solids.some(b=>insideBrushBounds(b,[px,py,z+.1])))return false;
      if(!doc.workshop&&!doc.geometry.length)return true;
      return !pointInsideForgeRoom(doc,[px,py,z-.05])||
        decks.some(b=>insideBrushBounds(b,[px,py,b.position[2]]));
    }));
  }
  if(!corners.every(p=>forgeAreaFits(doc,p,.25)&&supported(p)))
    throw Error('Drag the loop onto a flat floor with room for four corners 8 units apart, or place individual checkpoints.');
  const markers:ForgeObjective[]=corners.map((p,sequence)=>({
    id:ids(),kind:'raceCheckpoint',name:'Checkpoint '+['A','B','C','D'][sequence],
    position:raisedMarker(p),facing:0,team:-1,sequence,visible:true,locked:false,
  }));
  const next=editRaceCourse({...doc,objectives:[...doc.objectives,...markers]},'aim',markers[0].id);
  return {next,first:markers[0].id};
}

/** Check the complete group before adding any markers to history. These are
 * containment samples, not a substitute for native traversal checks. */
export function forgeAreaFits(doc:QuickForgeDocument,[x,y,z]:Vec3,radius:number):boolean {
  return [-radius,0,radius].every(dx=>[-radius,0,radius].every(dy=>
    pointInsideForgeRoom(doc,[x+dx,y+dy,z+.05])&&pointInsideForgeRoom(doc,[x+dx,y+dy,z+.35])&&pointInsideForgeRoom(doc,[x+dx,y+dy,z+.7])));
}

/** A single flag and its CTF starts can be aimed as a formation. Mixed
 * selections and saved rooms retain their own transform and wiring. */
export function copiedCtfAnchor(nodes:ForgeNode[]){
  const flags=nodes.filter(n=>n.type==='objective'&&n.value.kind==='ctfFlag');
  const flag=flags[0];
  if(flags.length!==1||flag.type!=='objective'||nodes.some(n=>n!==flag&&
    (n.type!=='spawn'||n.value.team!==flag.value.team||n.value.gameModes.length!==1||n.value.gameModes[0]!=='ctf')))return;
  return flag.value;
}

function clearBasePoint(doc:QuickForgeDocument,p:Vec3,ground:number,starts:ForgeSpawn[]){
  if([...doc.placements,...doc.spawns,...starts].some(o=>Math.hypot(...o.position.map((x,i)=>x-p[i]))<1))return false;
  if(!doc.workshop&&doc.geometry.some(brush=>brush.kind!=='room'&&
    [-.25,0,.25].some(dx=>[-.25,0,.25].some(dy=>[.05,.35,.7].some(dz=>
      insideBrushBounds(brush,[p[0]+dx,p[1]+dy,ground+dz]))))))return false;
  return [-.2,.2,0].every(dx=>[-.2,.2,0].every(dy=>!pointInsideForgeRoom(doc,[p[0]+dx,p[1]+dy,ground-.05])))
    &&forgeAreaFits(doc,[p[0],p[1],ground],.25);
}

export function positionCtfCopy(doc:QuickForgeDocument,anchor:ForgeObjective,nodes:ForgeNode[],floor:Vec3){
  if(doc.native||['campaign','firefight','zombie'].includes(doc.gameMode))
    throw Error('Open an editable multiplayer level to place a CTF base.');
  const first=nodes[0];
  if(!first||(first.type!=='spawn'&&first.type!=='objective'))throw Error('Choose a flag or team starts.');
  const team=first.value.team;
  const enemy=doc.objectives.find(o=>o.kind==='ctfFlag'&&o.team!==team);
  const target:Vec3=[floor[0],floor[1],floor[2]+.1];
  const angle=enemy?Math.atan2(enemy.position[1]-target[1],enemy.position[0]-target[0])-anchor.facing:0;
  const transform=workshopPlacement(anchor.position,target,angle,1);
  const starts:ForgeSpawn[]=[];
  const distance=(a:Vec3,b:Vec3)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  const own=doc.objectives.find(o=>o.kind==='ctfFlag'&&o.team===team)?.position??target;
  return nodes.map(node=>{
    if(node.type!=='spawn'&&node.type!=='objective')throw Error('Choose only team starts and a flag.');
    const p=transform.point(node.value.position);
    const yaw=node.value.facing+angle;
    if(node.type==='objective'&&enemy&&distance(p,enemy.position)<4)throw Error('Place the two flags at least four units apart.');
    if(!clearBasePoint(doc,p,p[2]-.1,starts))throw Error('Choose a flat floor with space for the whole formation.');
    if(node.type==='spawn'){
      if(enemy&&distance(p,enemy.position)<=distance(p,own))throw Error('Place these starts closer to their own flag.');
      starts.push({...node.value,position:p});
    }
    return transformForgeNode(node,p,[0,0,Math.atan2(Math.sin(yaw),Math.cos(yaw))]);
  });
}

/** One CE team flag and/or CTF-only starts. Sample the supported flat floor
 * before committing anything. Existing teams and mode filters remain untouched. */
export function placeCtfBase(doc:QuickForgeDocument,team:number,floor?:Vec3,count=4){
  if(doc.native||['campaign','firefight','zombie'].includes(doc.gameMode))
    throw Error('Open an editable multiplayer level to place a CTF base.');
  if(team!==0&&team!==1)throw Error('Choose Red or Blue.');
  if(!Number.isInteger(count)||count<1||count>16)throw Error('Choose 1–16 player starts.');
  if(!doc.workshop&&!doc.geometry.some(b=>b.kind==='room'))throw Error('Construct a room first.');
  const label=team===0?'Red':'Blue';
  const flags=doc.objectives.filter(o=>o.kind==='ctfFlag');
  const own=flags.filter(o=>o.team===team);
  if(own.length>1||flags.filter(o=>o.team!==team).length>1)throw Error('Keep one flag per team before placing starts.');
  if(floor&&own.length)throw Error(label+' already has a flag. Select it to add starts or move it with the arrows.');
  if(!floor&&!own.length)throw Error('Place the '+label+' flag first.');
  if(floor&&doc.objectives.length>=200)throw Error('Remove an objective to make room for the flag.');
  if(doc.spawns.length+count>256)throw Error('The map can hold 256 starts. Choose fewer or remove some first.');
  const enemy=flags.find(o=>o.team!==team);
  const [x,y,z]=floor??own[0].position;
  const ground=floor?z:z-.1;
  const distance=(a:Vec3,b:Vec3)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
  const flag:ForgeObjective=floor?{
    id:crypto.randomUUID(),name:label+' flag',kind:'ctfFlag',position:[x,y,ground+.1],
    facing:enemy?Math.atan2(enemy.position[1]-y,enemy.position[0]-x):team===0?0:Math.PI,
    team,sequence:0,visible:true,locked:false,
  }:own[0];
  if(enemy&&distance(flag.position,enemy.position)<4)throw Error('Place the two flags at least four units apart.');
  const starts:ForgeSpawn[]=[];
  const clear=(p:Vec3)=>clearBasePoint(doc,p,ground,starts);
  if(floor&&!clear(flag.position))throw Error('Drop the flag on a clear, flat floor away from objects and starts.');
  for(const radius of [1.5,2.75,4]){
    for(const step of [1,3,5,7,0,2,4,6]){
      const angle=flag.facing+step*Math.PI/4;
      const point:Vec3=[x+radius*Math.cos(angle),y+radius*Math.sin(angle),ground];
      const start=forgePlayerStart('ctf',doc.spawns.length+starts.length,point,enemy?
        Math.atan2(enemy.position[1]-point[1],enemy.position[0]-point[0]):flag.facing);
      if(enemy&&distance(start.position,enemy.position)<=radius)continue;
      if(!clear(start.position))continue;
      start.team=team;
      start.name=label+' CTF start '+(doc.spawns.length+starts.length+1);
      starts.push(start);
      if(starts.length===count)return {
        document:{...doc,spawns:[...doc.spawns,...starts],objectives:floor?[...doc.objectives,flag]:doc.objectives},
        ids:[...(floor?[flag.id]:[]),...starts.map(s=>s.id)],
      };
    }
  }
  throw Error('Only '+starts.length+' clear starts fit. Choose a larger flat floor or place individual starts near the flag.');
}

export function teleportPlacement(doc:QuickForgeDocument,requested?:Vec3):[Vec3,Vec3] {
  const used=doc.objectives.filter(o=>o.kind==='teleportFrom'||o.kind==='teleportTo');
  const clear=(p:Vec3)=>used.every(o=>Math.hypot(...p.map((v,i)=>v-o.position[i]))>=1)&&forgeAreaFits(doc,p,.25);
  const centers:Vec3[]=[];
  if(requested)centers.push(requested);
  else if(doc.workshop){
    for(const room of doc.workshop.brushes){
      if(room.role!=='space'||!room.vertices.length)continue;
      const floor=room.faces.find(face=>worldFaceNormal(room,face)[2]<-0.99999);
      if(floor)centers.push(workshopPivot(room,floor.vertices));
    }
  }else{
    const room=doc.geometry.find(b=>b.kind==='room');
    centers.push(room?[room.position[0],room.position[1],room.position[2]-room.dimensions[2]/2]:[0,0,0]);
  }
  const offsets=requested?[0]:[0,-2,2,-4,4];
  for(const [x,y,z] of centers)for(const dy of offsets)for(const dx of offsets){
    const start:Vec3=[x+dx,y+dy,z];
    if(!clear(start))continue;
    for(const [u,v] of [[4,0],[-4,0],[0,4],[0,-4]]){
      const end:Vec3=[start[0]+u,start[1]+v,z];
      if(clear(end))return [start,end];
    }
  }
  throw Error('No clear teleporter pair here. Place the entrance on open floor with space for an exit four units away, clear of other teleporters.');
}

/** Test source containment, including rotated rooms. */
export function pointInsideForgeRoom(document:QuickForgeDocument,point:Vec3):boolean {
  if(!point.every(Number.isFinite))return false;
  if(document.workshop)return pointInsideWorkshop(document.workshop,point);
  const room=document.geometry.find(brush=>brush.kind==='room');
  if(!room)return true; // Incomplete blank projects remain editable.
  return insideBrushBounds(room,point);
}
function insideBrushBounds(room:ForgeBrush,point:Vec3){
  const local=point.map((value,index)=>value-room.position[index]) as Vec3;
  for(let axis=2;axis>=0;axis--){
    const [a,b]=axis===0?[1,2]:axis===1?[2,0]:[0,1];
    const c=Math.cos(-room.rotation[axis]),s=Math.sin(-room.rotation[axis]);
    const value=local[a];local[a]=c*value-s*local[b];local[b]=s*value+c*local[b];
  }
  return local.every((value,index)=>Math.abs(value)<room.dimensions[index]/2);
}

/** Source inputs affecting mesh buffers. Shader/material bindings and gameplay are validated separately for every revision. */
export function forgeGeometryKey(document: QuickForgeDocument): string {
  return JSON.stringify([document.geometry, document.workshop ?? null]);
}

// WebXR reserves axes 0/1 for the pad and 2/3 for the stick.
// A Vive wand can report an idle stick pair. Never mix axes from two controls.
export function trackedMotionAxes(axes:readonly number[]):[number,number] {
  const read=(i:number)=>Number.isFinite(axes[i])?Math.max(-1,Math.min(1,axes[i])):0;
  const x=read(2),y=read(3);
  return Math.max(Math.abs(x),Math.abs(y))>0.22?[x,y]:[read(0),read(1)];
}
