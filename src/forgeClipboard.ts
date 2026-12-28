import {isSoloSurvivalMode,nativeZoneAssignments,type FirefightConfig,type SpawnZone} from './firefight';
import {SavedSurfaceError,type VolumePrefab,type ConstructionOptions,placeLibrarySection,baseOfBrush,workshopPlacement,checkVolumeReplacements,workshopShaderKey} from './bspWorkshop';
import {type WaveTargets,retargetWaves,copiedWaveSlots,type DeviceLinks,collectDeviceLinks,validateDeviceLinks,pasteWiringIssue,attachDeviceLinks,campaignPickups,fightAreas,combatStages,campaignStageRange,readCampaignFight,insertCampaignFightCopy,logicDocument} from './nativeLogic';
import {copyCampaignFormation,campaignEncounterStarts,campaignPatrolPoints,campaignCombatPoints,campaignTacticalModes} from './nativeOperations';
import { type TeamCopy, planTeamCopy, pointInsideForgeRoom, appendForgeNodes, brushNames, forgeNodes, nodeRotation, transformForgeNode } from './forge';
import type { ForgePlacement, ForgeNode, ForgeMaterial, ForgeAsset } from './forge';
import type { Project, NativeAssetImport, RuntimeId, Vec3 } from './types';
import { prepareAssetImport, attachAssetImport } from './nativeAssetImport';

export interface ForgeClipboard {
  wiring?:DeviceLinks;
  version: 1;
  sourceProjectId: string;
  runtimeId: RuntimeId;
  nodes: ForgeNode[];
  materials: ForgeMaterial[];
  nativeImports: NativeAssetImport[];
}
const key = 'guilty-spark:forge-clipboard-v1',
  limit = 256 * 1024;
let fallback: ForgeClipboard | null = null;
const text = (v: unknown, max = 256): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max && !/[\x00-\x1f]/.test(v);
function validate(value: unknown): asserts value is ForgeClipboard {
  if (!value || typeof value !== 'object') throw Error('Copy compatible QuickForge objects first (Ctrl+C).');
  const clip = value as ForgeClipboard;
  if (
    clip.version !== 1 ||
    !text(clip.sourceProjectId, 128) ||
    !['mccSteam', 'haloCustomEdition', 'openCe', 'chupathingyCe', 'haloPc'].includes(clip.runtimeId) ||
    !Array.isArray(clip.nodes) ||
    clip.nodes.length < 1 ||
    clip.nodes.length > 128 ||
    !Array.isArray(clip.materials) ||
    clip.materials.length > 128 ||
    !Array.isArray(clip.nativeImports) ||
    clip.nativeImports.length > 128
  )
    throw Error('The copied QuickForge selection is invalid or too large.');
  if(new Set(clip.materials.map(m=>m.id)).size!==clip.materials.length)throw Error('Copied material IDs must be unique.');
  const ids = new Set<string>();
  for (const node of clip.nodes) {
    if (
      !node ||
      !['brush', 'placement', 'spawn', 'objective', 'trigger','campaignStart','campaignPatrol','campaignFiring'].includes(node.type) ||
      !node.value ||
      !text(node.value.id, 128) ||
      ids.has(node.value.id) ||
      !text(node.value.name) ||
      node.value.locked !== false ||
      typeof node.value.visible !== 'boolean' ||
      !Array.isArray(node.value.position) ||
      node.value.position.length !== 3
    )
      throw Error('The copied selection contains an invalid or locked object.');
    if((node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring')&&(!text(node.value.encounterName,31)||!text(node.value.startId,64)))throw Error('Copied campaign AI point lacks its source encounter identity.');
    if(node.type==='campaignFiring'){const v=node.value;campaignCombatPoints({name:v.encounterName,actorPath:'clipboard',position:[0,0,0],startActive:false,combat:{points:[{id:v.startId,position:v.position,group:v.group}],groups:Object.fromEntries(campaignTacticalModes.map(m=>[m,[] as string[]])) as import('./nativeOperations').NativeCombatSource['groups']}});}
    if(node.type==='campaignPatrol'){const v=node.value;campaignPatrolPoints({name:v.encounterName,actorPath:'clipboard',position:[0,0,0],startActive:false,patrol:{points:[{id:v.startId,position:v.position,facingRadians:v.facing,waitSeconds:v.waitSeconds,weight:v.weight}]}});}
    ids.add(node.value.id);
    transformForgeNode(node, node.value.position, nodeRotation(node), [1, 1, 1]);
    if(node.type==='brush'&&node.value.terrainMaterials!==undefined){
      const {kind,steps,terrainMaterials:cells}=node.value;
      if(!Array.isArray(cells)||(cells.length&&(kind!=='terrain'||!Number.isInteger(steps)||steps<1||
        cells.length!==steps**2||cells.some(id=>id!==''&&!text(id,128)))))
        throw Error('The painted cells do not match the terrain grid. Repair the terrain before copying.');
    }
    if (node.type === 'brush' && !Object.hasOwn(brushNames, node.value.kind))
      throw Error('The copied geometry kind is unsupported.');
    if (
      node.type === 'placement' &&
      (!['scen', 'weap', 'eqip', 'vehi', 'bipd', 'itmc', 'mach', 'ctrl'].includes(node.value.tagClass) ||
        !text(node.value.tagPath))
    )
      throw Error('The copied asset class or native tag path is unsupported.');
  }
  if(clip.wiring!=null)validateDeviceLinks(clip.wiring,clip.nodes);
  for (const m of clip.materials)
    if (
      !text(m.id, 128) ||
      !text(m.name) ||
      !Array.isArray(m.color) ||
      m.color.length !== 3 ||
      !m.color.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) ||
      (m.shaderPath !== null && !text(m.shaderPath))
    )
      throw Error('The copied material is invalid.');
}
function forgeSelection(project: Project, ids: string[]): {value:ForgeClipboard;serialized:string}|undefined {
  if (!project.quickForge) return;
  const nodes = forgeNodes(project.quickForge).filter((n) => ids.includes(n.value.id) && !n.value.locked);
  if (!nodes.length) return;
  const materialIds=new Set<string>();
  for(const node of nodes)if(node.type==='brush'){
    materialIds.add(node.value.materialId);
    for(const id of node.value.terrainMaterials??[])if(id)materialIds.add(id);
  }
  const materials = project.quickForge.materials.filter((m) => materialIds.has(m.id));
  if(materials.length!==materialIds.size)throw Error('Repair missing terrain or surface materials before copying.');
  const value: ForgeClipboard = {
    wiring:collectDeviceLinks(project.quickForge,nodes),
    version: 1,
    sourceProjectId: project.id,
    runtimeId: project.quickForge.runtimeId,
    nodes: structuredClone(nodes),
    materials: structuredClone(materials),
    nativeImports: structuredClone(
      (project.nativeAssetImports ?? []).filter(
        (b) =>
          materials.some((m) => m.shaderPath && workshopShaderKey(m.shaderPath)===workshopShaderKey(b.nativePath)) ||
          nodes.some(
            (n) =>
              n.type === 'placement' &&
              [b.tagPath, b.nativePath].some(
                (path) =>
                  n.value.tagPath.replaceAll('\\', '/').toLowerCase() ===
                  path.replaceAll('\\', '/').toLowerCase(),
              ) &&
              n.value.tagId === b.tagId &&
              n.value.tagClass === b.tagClass &&
              n.value.sourceProjectId === b.sourceProjectId &&
              n.value.sourceSha256 === b.sourceSha256,
          ),
      ),
    ),
  };
  validate(value);
  const serialized = JSON.stringify(value);
  if (serialized.length > limit)
    throw Error('Copy fewer objects; this selection exceeds the clipboard budget.');
  return {value,serialized};
}
/** Use the ordinary paste contract without replacing the user's clipboard. */
export function saveVolumeItems(project:Project,ids:string[],wire:boolean):ForgeClipboard{
  const clip=forgeSelection(project,ids)?.value;
  if(!clip||clip.nodes.length!==ids.length||clip.nodes.some(n=>!n.value.visible))
    throw Error('Show and unlock all selected items before saving this set.');
  if(clip.nodes.some(n=>n.type.startsWith('campaign')))
    throw Error('Save the room without AI points. Use Bring a squad or fight in AI encounters to keep the full squad.');
  if(clip.nodes.some(n=>n.type==='placement'&&n.value.publishedAssetId))
    throw Error('Leave shared assets out of the saved set. Add them through SparkLink in the destination.');
  if(!wire)delete clip.wiring;
  validateVolumeItems(clip);
  return clip;
}

export function validateVolumeItems(clip:ForgeClipboard){
  validate(clip);
  if(clip.materials.length||clip.nodes.some(n=>!['spawn','objective','placement','trigger'].includes(n.type)))
    throw Error('Save this set again with only placements, player starts, objectives and trigger areas.');
}

export type ZoneDrop={plan:FirefightConfig;routes:Map<string,string>};
export const zoneGroupKey=(wave:string,index:number)=>JSON.stringify([wave,index]);

export function saveVolumeZones(project:Project,ids:string[]){
  const zones=project.firefight?.spawnZones.filter(z=>ids.includes(z.id));
  if(!zones||!isSoloSurvivalMode(project.quickForge?.gameMode)||zones.length!==ids.length)
    throw Error('The spawn zones changed. Select the zones again.');
  return structuredClone(zones);
}

export function validateVolumeZones(zones:SpawnZone[]){
  if(!Array.isArray(zones)||!zones.length||zones.length>64||zones.some(z=>!text(z?.id,128)||
    !Array.isArray(z.position)||z.position.length!==3||!z.position.every(Number.isFinite)||
    !Number.isFinite(z.radius)||z.radius<0||z.radius>10000||
    (z.facingDegrees!=null&&(!Number.isFinite(z.facingDegrees)||Math.abs(z.facingDegrees)>180)))||
    new Set(zones.map(z=>z.id)).size!==zones.length)
    throw Error('Invalid saved enemy zones. Save the room again or place just the shapes.');
}

function placeVolumeZones(project:Project,prefab:VolumePrefab,point:Vec3,heading:number,drop:ZoneDrop){
  const config=project.firefight,zones=prefab.zones;
  if(!zones||!config||config!==drop.plan||!isSoloSurvivalMode(project.quickForge?.gameMode))
    throw Error('The survival plan changed. Drop the room again and review the enemy groups.');
  validateVolumeZones(zones);
  if(config.spawnZones.length+zones.length>64)throw Error('This room would exceed 64 spawn zones. Place it without enemy zones.');
  const transform=workshopPlacement(baseOfBrush(prefab.brush),point,heading*Math.PI/180,1);
  const enabled=new Set(drop.routes.values());
  const additions=zones.map(z=>{
    const position=transform.point(z.position);
    if(position.some(n=>!Number.isFinite(n)||Math.abs(n)>1500))throw Error('Place the room closer to the map center to fit its enemy zones.');
    return {id:crypto.randomUUID(),position,radius:z.radius,enabled:enabled.has(z.id),
      facingDegrees:z.facingDegrees==null?undefined:((z.facingDegrees+heading+540)%360+360)%360-180};
  });
  const targets=new Map(zones.map((z,i)=>[z.id,additions[i].id]));
  const spawnZones=[...config.spawnZones,...additions];
  const before=nativeZoneAssignments(config),after=nativeZoneAssignments({...config,spawnZones});
  let assigned=0;
  const waves=config.waves.map((wave,w)=>({...wave,groups:wave.groups.map((group,g)=>{
    const route=drop.routes.get(zoneGroupKey(wave.id,g));
    if(route&&targets.has(route)){
      assigned++;
      return {...group,spawnZoneId:targets.get(route)!};
    }
    const original=before[w][g];
    if(original===after[w][g])return group;
    if(!original)throw Error('Assign every automatic group or enable a zone in Firefight rules first.');
    return {...group,spawnZoneId:original};
  })}));
  if(assigned!==drop.routes.size)throw Error('A group or zone changed. Review the room placement again.');
  return {...config,waves,spawnZones};
}

/** Use exactly the geometry anchor and heading, without normal paste's nudge. */
export function positionVolumeItems(prefab:VolumePrefab,point:Vec3,heading:number){
  if(!prefab.items)throw Error('Choose a set with gameplay items.');
  validateVolumeItems(prefab.items);
  const clip=structuredClone(prefab.items);
  const angle=heading*Math.PI/180;
  const transform=workshopPlacement(baseOfBrush(prefab.brush),point,angle,1);
  clip.nodes=clip.nodes.map(node=>{
    const [x,y,z]=nodeRotation(node),yaw=z+angle;
    return transformForgeNode(node,transform.point(node.value.position),[x,y,angle===0?z:Math.atan2(Math.sin(yaw),Math.cos(yaw))]);
  });
  return clip;
}

export function copyForgeSelection(project: Project, ids: string[]): number {
  const selected=forgeSelection(project,ids);
  if(!selected)return 0;
  const {value,serialized}=selected;
  fallback = value;
  try {
    localStorage.setItem(key, serialized);
  } catch {
    /* This window still has its independent copy. */
  }
  return value.nodes.length;
}
export function readForgeSelection(): ForgeClipboard | null {
  try {
    const stored = localStorage.getItem(key);
    if (stored && stored.length > limit) return null;
    const value = stored ? JSON.parse(stored) : fallback;
    validate(value);
    return structuredClone(value);
  } catch {
    return null;
  }
}
function importResolver(project:Project,bindings:NativeAssetImport[],prepare:typeof prepareAssetImport) {
  let staged = project;
  return async (asset: Omit<ForgeAsset, 'class'> & { class: string }) => {
    if (
      !text(asset.sourceProjectId, 128) ||
      !text(asset.sourceSha256) ||
      !/^[a-f0-9]{64}$/i.test(asset.sourceSha256) ||
      !Number.isSafeInteger(asset.tagId) ||
      asset.tagId < 0 ||
      asset.tagId > 0xffffffff
    )
      throw Error(
        'This copied asset has no verified original native identity. Load its source in Asset library.',
      );
    const binding = await prepare(staged, asset);
    const path = (value: string) => value.replaceAll('\\', '/').toLowerCase();
    if (
      binding.sourceProjectId !== asset.sourceProjectId ||
      binding.sourceSha256 !== asset.sourceSha256 ||
      binding.tagId !== asset.tagId ||
      binding.tagClass !== asset.class ||
      path(binding.tagPath) !== path(asset.path)
    )
      throw Error(
        'The admitted native dependency differs from the copied asset identity. No objects were pasted.',
      );
    staged = attachAssetImport(staged, binding);
    if (!bindings.some((b) => b.id === binding.id)) bindings.push(binding);
    return binding;
  };
}

const sameSource=(a:NativeAssetImport,b:NativeAssetImport)=>a.tagClass===b.tagClass&&a.sourceProjectId===b.sourceProjectId&&
  a.sourceSha256===b.sourceSha256&&a.tagId===b.tagId&&workshopShaderKey(a.tagPath)===workshopShaderKey(b.tagPath);

/** Resolve dependencies before entering floor placement. Keep the target
 * unchanged until the whole formation fits and its single edit is accepted. */
type SquadSource=Pick<Project,'id'|'title'|'quickForge'|'nativeAssetImports'>;
function placementAsset(v:ForgePlacement,imports:readonly NativeAssetImport[]){
  const path=workshopShaderKey(v.tagPath);
  const source=imports.find(b=>workshopShaderKey(b.nativePath)===path&&b.tagClass===v.tagClass&&
    b.tagId===v.tagId&&b.sourceProjectId===v.sourceProjectId&&b.sourceSha256===v.sourceSha256);
  return {key:'clipboard',name:v.name,path:source?.tagPath??v.tagPath,class:v.tagClass,
    tagId:v.tagId!,sourceProjectId:v.sourceProjectId!,sourceSha256:v.sourceSha256!,cacheVersion:0};
}

function rewardOption(origin:SquadSource,id:string){
  const item=origin.quickForge?.placements.find(p=>p.id===id);
  if(!item||!['weap','eqip'].includes(item.tagClass))return {issue:'Source pickup missing'};
  if(item.publishedAssetId)return {issue:'Choose a local replacement for this shared item'};
  const asset=placementAsset(item,origin.nativeAssetImports??[]);
  if(!asset.path.trim()||workshopShaderKey(asset.path).startsWith('gs_assets_'))
    return {issue:'Original tag unavailable'};
  if(item.sourceProjectId==null&&item.sourceSha256==null&&item.tagId==null)
    return {item,kitPath:item.tagPath};
  if(!asset.sourceProjectId||!asset.sourceSha256||!/^[a-f0-9]{64}$/i.test(asset.sourceSha256)||
    !Number.isSafeInteger(asset.tagId)||asset.tagId<0||asset.tagId>0xffffffff)
    return {issue:'Missing original map identity'};
  return {item,asset};
}

type SquadReplacements={
  stages?:{from:number;through:number};
  links:ReadonlyMap<string,string>;
  kit?:{actors:readonly string[];weapons:readonly string[];equipment?:readonly string[]};
};

export function planSquadTransfer(origin:SquadSource,name:string,allTypes:boolean,fightId?:string,pickupLinks:ReadonlyMap<string,string>=new Map(),
  review?: SquadReplacements & Pick<Project,'nativeAssetImports'>){
  const doc=origin.quickForge;
  if(!doc||doc.native||doc.gameMode!=='campaign')throw Error('Choose a QuickForge campaign with editable squads.');
  const rule=doc.logic?.rules.find(r=>r.id===fightId);
  const original=rule&&doc.logic?.manualSource==null?readCampaignFight(rule):undefined;
  const fight=original&&review?.stages?campaignStageRange(original,review.stages.from,review.stages.through):original;
  if(fightId&&!fight)throw Error('Choose a fight created in the campaign editor.');
  const entries=doc.campaignEncounters??[],base=entries.find(row=>row.name===(fight?.first??name));
  if(!base)throw Error('Choose a squad from the source campaign.');
  const groups=fight?new Set(combatStages(fight).flatMap(s=>s.groups)):undefined;
  const members=entries.filter(row=>groups?groups.has(row.name):row===base||(allTypes&&base.spawner&&row.spawner?.group===base.spawner.group));
  if(groups&&members.length!==groups.size)throw Error('Repair the missing groups in the source fight first.');
  const starts=members.flatMap(campaignEncounterStarts);
  const dependencies=new Map<string,NativeAssetImport>(),loose=new Set<string>();
  const requiredFiles=new Map<string,string>();
  function requireKit(kind:string,path:string){
    loose.add(path);
    const ext=kind==='actv'?'actor_variant':kind==='weap'?'weapon':'equipment';
    requiredFiles.set(workshopShaderKey(path)+'.'+ext,path+'.'+ext);
  }
  const tags=new Map<string,{path:string;kind:'actv'|'weap';issue?:string}>();
  const paths=new Map<string,string>();
  const choices={actv:new Map<string,string>(),weap:new Map<string,string>()};
  for(const b of review?.nativeAssetImports??[]){
    if(b.tagClass!=='actv'&&b.tagClass!=='weap')continue;
    const pool=choices[b.tagClass],key=workshopShaderKey(b.nativePath);
    pool.set(key,pool.has(key)?'':b.nativePath);
  }
  for(const kind of ['actv','weap'] as const){
    for(const path of (kind==='actv'?review?.kit?.actors:review?.kit?.weapons)??[]){
      const key=workshopShaderKey(path);
      if(!key.startsWith('gs_assets_')&&!choices[kind].has(key))choices[kind].set(key,path);
    }
  }
  function inspect(path:string,kind:'actv'|'weap'){
    const key=workshopShaderKey(path),id=kind+':'+key;
    if(tags.has(id))return;
    const tag:{path:string;kind:typeof kind;issue?:string}={path,kind};
    tags.set(id,tag);
    const replacement=review?.links.get(id);
    if(replacement){
      const found=choices[kind].get(workshopShaderKey(replacement));
      if(found){paths.set(id,found);return;}
      tag.issue='Replacement unavailable. Choose another tag or keep the original.';
      return;
    }
    const matches=origin.nativeAssetImports?.filter(b=>b.tagClass===kind&&workshopShaderKey(b.nativePath)===key)??[];
    const source=matches[0];
    if(matches.some(b=>!sameSource(b,source)))tag.issue='Multiple source tags use '+path+'. Choose a replacement or repair the source.';
    else if(source)dependencies.set(id,source);
    else if(key.startsWith('gs_assets_'))tag.issue='Reimport '+path+' in the original campaign or choose a replacement.';
    else requireKit(kind,path);
    if(tag.issue&&!review)throw Error(tag.issue);
  }
  for(const row of members){
    inspect(row.actorPath,'actv');
    if(row.spawner?.weapon)inspect(row.spawner.weapon,'weap');
  }
  const rewardOptions=new Map((fight?.rewards?.flat()??[]).map(id=>[id,rewardOption(origin,id)] as const));
  for(const [id,option] of rewardOptions)if(!pickupLinks.get(id)&&option.kitPath&&option.item)requireKit(option.item.tagClass,option.kitPath);
  const unmatched=new Map(requiredFiles);
  if(review?.kit){
    for(const file of review.kit.actors)unmatched.delete(workshopShaderKey(file)+'.actor_variant');
    for(const file of review.kit.weapons)unmatched.delete(workshopShaderKey(file)+'.weapon');
    for(const file of review.kit.equipment??[])unmatched.delete(workshopShaderKey(file)+'.equipment');
  }
  const alternatives={actv:[...choices.actv.values()].filter(Boolean),weap:[...choices.weap.values()].filter(Boolean)};
  return {members,tags,paths,alternatives,issue:[...tags.values()].find(t=>t.issue)?.issue,starts:starts.length,dependencies,loose:[...loose],kitFiles:requiredFiles.size,unmatched:[...unmatched.values()],fight,rewardOptions};
}

export async function prepareSquadTransfer(target:Project,origin:SquadSource,name:string,allTypes:boolean,
  useKit:boolean,prepare=prepareAssetImport,fightId?:string,pickupLinks:ReadonlyMap<string,string>=new Map(),
  replacements?:SquadReplacements){
  const doc=target.quickForge;
  if(!doc||doc.native||doc.gameMode!=='campaign'||!['mccSteam','haloCustomEdition','chupathingyCe'].includes(doc.runtimeId))
    throw Error('Open an editable Halo 1 campaign before bringing in a squad.');
  const plan=planSquadTransfer(origin,name,allTypes,fightId,pickupLinks,
    replacements&&{...replacements,nativeAssetImports:target.nativeAssetImports});
  if(plan.issue)throw Error(plan.issue);
  const options=plan.rewardOptions;
  const available=new Set(campaignPickups(doc).map(p=>p.id));
  const pending:ForgePlacement[]=[];
  for(const [id,option] of options){
    const linked=pickupLinks.get(id);
    if(linked){
      if(!available.delete(linked))throw Error('Choose a different unused pickup for each reward.');
      continue;
    }
    if(!option.item)throw Error(option.issue+'. Choose a pickup in this map.');
    const copy=structuredClone(option.item);
    if(option.asset)copy.tagPath=option.asset.path;
    if([...doc.placements,...pending].some(p=>p.tagClass===copy.tagClass&&
      workshopShaderKey(p.tagPath)===workshopShaderKey(copy.tagPath)&&p.sourceSha256!==copy.sourceSha256))
      throw Error(copy.name+' uses a different version of a tag in this map. Choose a local reward instead.');
    pending.push(copy);
  }
  if(doc.placements.length+pending.length>1024)throw Error('This map supports 1024 placements. Use existing pickups for the rewards.');

  if(plan.fight&&doc.logic?.manualSource!=null)throw Error('This campaign uses a custom script. Switch to visual rules or bring the squad alone.');
  if(plan.loose.length&&!useKit)throw Error('Confirm that the destination editing kit contains the listed tags.');
  const current=doc.campaignEncounters??[];
  if(current.length+plan.members.length>16||current.flatMap(campaignEncounterStarts).length+plan.starts>128)
    throw Error('This map has room for 16 groups and 128 starts. Copy fewer types or remove unused groups.');
  const bindings:NativeAssetImport[]=[],resolve=importResolver(target,bindings,prepare);
  const paths=plan.paths;
  async function admit(asset:Parameters<typeof resolve>[0]){
    const prior=bindings.find(b=>b.tagClass===asset.class&&b.sourceProjectId===asset.sourceProjectId&&
      b.sourceSha256===asset.sourceSha256&&b.tagId===asset.tagId&&workshopShaderKey(b.tagPath)===workshopShaderKey(asset.path));
    if(prior)return prior;
    const admitted=await resolve(asset);
    if([...(target.nativeAssetImports??[]),...bindings].some(b=>
      (b.id===admitted.id||b.tagClass===admitted.tagClass&&workshopShaderKey(b.nativePath)===workshopShaderKey(admitted.nativePath))&&
      (!sameSource(b,admitted)||workshopShaderKey(b.nativePath)!==workshopShaderKey(admitted.nativePath))))
      throw Error('Another asset uses the destination path for '+asset.path+'. Resolve the import conflict first.');
    return admitted;
  }
  for(const [key,source] of plan.dependencies){
    const admitted=await admit({key,name:source.tagPath,path:source.tagPath,class:source.tagClass,
      tagId:source.tagId,sourceProjectId:source.sourceProjectId,sourceSha256:source.sourceSha256,cacheVersion:0});
    paths.set(key,admitted.nativePath);
  }
  for(const item of pending){
    const asset=options.get(item.id)?.asset;
    if(asset)item.tagPath=(await admit(asset)).tagPath;
  }
  const members=structuredClone(plan.members);
  for(const row of members){
    row.actorPath=paths.get('actv:'+workshopShaderKey(row.actorPath))??row.actorPath;
    if(row.spawner?.weapon)row.spawner.weapon=paths.get('weap:'+workshopShaderKey(row.spawner.weapon))??row.spawner.weapon;
  }
  return {bindings,members,fight:plan.fight,pending};
}

/** Keep all stages in a single rigid transform, even when their squads
 * belong to separate spawners. Only the selected fight enters the new map. */
export function placeTransferredFight(target:Project,origin:SquadSource,
  prepared:Awaited<ReturnType<typeof prepareSquadTransfer>>,position:Vec3,degrees:number,
  destinations:ReadonlyMap<string,string>,pickups:ReadonlyMap<string,string>=new Map(),startOverride?:string,edits?:import('./nativeLogic').FightCopyEdits){
  const doc=target.quickForge, {members,bindings,fight}=prepared;
  if(!doc||doc.native||doc.gameMode!=='campaign'||!fight)throw Error('Select an editable campaign fight.');
  const entries=doc.campaignEncounters??[];
  const {copies,move,turn}=copyCampaignFormation(entries,members,fight.first,position,degrees,p=>pointInsideForgeRoom(doc,p));
  const names=new Map(members.map((member,i)=>[member.name,copies[i].name]));
  const logic=logicDocument(doc),areas=new Map<string,string>();
  if(startOverride&&!logic.triggers.some(t=>t.id===startOverride))throw Error('Choose an existing starting area again.');
  for(const id of fightAreas(startOverride===undefined?fight:{...fight,triggerId:''})){
    const existing=destinations.get(id);
    if(existing){
      if(!doc.logic?.triggers.some(t=>t.id===existing))throw Error('Choose an existing destination area again.');
      areas.set(id,existing);
      continue;
    }
    const source=origin.quickForge?.logic?.triggers.find(t=>t.id===id);
    if(!source)throw Error('The source area is missing. Choose an area in this map.');
    if(logic.triggers.length>=64)throw Error('This map has 64 areas. Choose an existing area instead.');
    const center=move(source.position);
    if(center.some(v=>!Number.isFinite(v)||Math.abs(v)>1500)||!pointInsideForgeRoom(doc,center))
      throw Error(source.name+' would land outside playable space. Choose another position or use an existing area.');
    const copy=structuredClone(source);
    delete copy.nativeName;
    copy.id=crypto.randomUUID();
    copy.position=center;
    copy.rotation[2]=turn(copy.rotation[2]);
    copy.visible=true;
    copy.locked=false;
    logic.triggers.push(copy);
    areas.set(id,copy.id);
  }
  const rewardIds=new Map(pickups);
  let placed=doc;
  if(prepared.pending.length){
    const nodes=prepared.pending.map(item=>{
      const center=move(item.position);
      if(!pointInsideForgeRoom(doc,center))
        throw Error(item.name+' would land outside playable space. Move the formation or choose a local pickup.');
      const value=structuredClone(item);
      value.position=center;
      value.rotation[2]=turn(value.rotation[2]);
      value.visible=true;
      value.locked=false;
      return {type:'placement' as const,value};
    });
    const added=appendForgeNodes(doc,nodes);
    placed=added.document;
    prepared.pending.forEach((item,i)=>rewardIds.set(item.id,added.ids[i]));
  }
  const next=insertCampaignFightCopy({...placed,logic,campaignEncounters:[...entries,...copies]},fight,areas,names,rewardIds,startOverride,edits);
  return {project:{...bindings.reduce(attachAssetImport,target),quickForge:next},first:copies[members.findIndex(e=>e.name===fight.first)]};
}

export function missingVolumeMaterials(prefab:VolumePrefab,choices?:ReadonlyMap<string,string>){
  const paths=new Set(prefab.shaderSources?.filter(s=>s.tagClass==='senv').map(s=>workshopShaderKey(s.nativePath)));
  return prefab.materials.filter(m=>!choices?.has(m.id)&&m.shaderPath&&/^gs_assets_/i.test(m.shaderPath)&&
    !paths.has(workshopShaderKey(m.shaderPath)));
}

// The saved paths belong to the original project. Only destination receipts can authorize staging.
export async function prepareVolumeMaterials(project:Project, prefab:import('./bspWorkshop').VolumePrefab,
  prepare=prepareAssetImport,choices?:ReadonlyMap<string,string>) {
  const bindings:NativeAssetImport[]=[];
  const resolve=importResolver(project,bindings,prepare);
  if(!Array.isArray(prefab.materials)||prefab.materials.length>64)throw Error('Save this volume again from its original map.');
  if(choices){
    if(!project.quickForge)throw Error('Open the destination map first.');
    checkVolumeReplacements(project.quickForge,prefab,choices);
  }
  const missing=missingVolumeMaterials(prefab,choices);
  if(missing.length)throw new SavedSurfaceError('Choose replacements for '+missing.map(m=>m.name).join(', ')+' or save this set again from the original map.',missing.map(m=>m.id),false);
  const imports=project.nativeAssetImports??[];
  const byId=new Map(imports.map(b=>[b.id,b]));
  const byPath=new Map(imports.filter(b=>b.tagClass==='senv').map(b=>[workshopShaderKey(b.nativePath),b]));
  const materials=structuredClone(prefab.materials);
  const replacements=new Map<string,string>();
  for(const material of materials){
    const path=material.shaderPath;
    if(choices?.has(material.id)||!path||!/^gs_assets_/i.test(path))continue;
    const key=workshopShaderKey(path);
    const source=prefab.shaderSources?.find(b=>b.tagClass==='senv'&&workshopShaderKey(b.nativePath)===key);
    if(!source)throw Error('Choose a replacement for '+material.name+' under Materials or save the volume again from the original map.');
    if(!replacements.has(key)){
      const affected=()=>materials.filter(m=>!choices?.has(m.id)&&m.shaderPath&&workshopShaderKey(m.shaderPath)===key).map(m=>m.id);
      let admitted:NativeAssetImport;
      try{
        admitted=await resolve({key:'saved-shader',name:material.name,path:source.tagPath,class:'senv',
          tagId:source.tagId,sourceProjectId:source.sourceProjectId,sourceSha256:source.sourceSha256,cacheVersion:0});
      }catch(error){
        throw new SavedSurfaceError(importFailure(source.tagPath,error),affected());
      }
      const destination=workshopShaderKey(admitted.nativePath);
      const existing=byPath.get(destination),receipt=byId.get(admitted.id);
      if((existing&&!sameSource(existing,admitted))||
        (receipt&&(!sameSource(receipt,admitted)||workshopShaderKey(receipt.nativePath)!==destination)))
        throw new SavedSurfaceError('A different shader already uses this path. Choose a replacement for '+material.name+'.',affected());
      byPath.set(destination,admitted);
      byId.set(admitted.id,admitted);
      replacements.set(key,admitted.nativePath);
    }
    material.shaderPath=replacements.get(key)!;
  }
  return {prefab:{...prefab,materials},bindings};
}

/** Stage one complete library drop before the editor's geometry check and history edit. */
export async function prepareSavedVolume(project:Project,source:VolumePrefab,point:Vec3,material:string,
  options:ConstructionOptions,items?:{assets:ReadonlyMap<string,string>;wire:boolean;teams?:TeamCopy;waves?:WaveTargets;zones?:ZoneDrop},prepare=prepareAssetImport){
  const doc=project.quickForge;
  if(!doc?.workshop||doc.native)throw Error('Open an editable Workshop level first.');
  const survival=items?.zones?placeVolumeZones(project,source,point,options.prefabHeading??0,items.zones):undefined;
  const zoneIds=survival?.spawnZones.slice(project.firefight!.spawnZones.length).map(z=>z.id)??[];
  const clip=items&&source.items?positionVolumeItems(source,point,options.prefabHeading??0):undefined;
  if(clip){
    const plan=planTeamCopy(doc.objectives,clip.nodes,items?.teams);
    if(plan.issue)throw Error(plan.issue);
    clip.nodes=plan.nodes;
    if(items?.wire&&clip.wiring)checkWavePlan(project,clip.wiring,items.waves);
  }
  const {prefab,bindings}=await prepareVolumeMaterials(project,source,prepare,
    options.replacements?.prefabId===source.id?options.replacements.materials:undefined);
  const placed=placeLibrarySection(doc,'prefab:'+source.id,point,material,{...options,prefabs:[prefab]});
  if(!clip?.nodes.length||!items)return {...placed,survival,zoneIds,bindings,itemIds:[] as string[]};
  const target={...bindings.reduce(attachAssetImport,project),quickForge:placed.document};
  const paste=await prepareForgePaste(target,clip,prepare,undefined,items.assets,items.wire,undefined,items.waves);
  const result=applyForgePaste(target,paste,[0,0,0]);
  return {...placed,survival,zoneIds,itemIds:result.ids,document:result.project.quickForge!,bindings:[...bindings,...paste.bindings]};
}

export function pasteMaterialOptions(project:Project,clip:ForgeClipboard){
  const destination=project.quickForge?.materials??[];
  return clip.materials.map(material=>{
    const exact=project.id===clip.sourceProjectId&&destination.find(m=>JSON.stringify(m)===JSON.stringify(material));
    const path=material.shaderPath&&workshopShaderKey(material.shaderPath);
    const source=path?clip.nativeImports.find(b=>b.tagClass==='senv'&&workshopShaderKey(b.nativePath)===path):undefined;
    const same=exact||destination.find(m=>{
      if(m.name!==material.name||!m.color.every((v,i)=>v===material.color[i]))return false;
      if(!path)return !m.shaderPath;
      if(!m.shaderPath||!source)return false;
      const localKey=workshopShaderKey(m.shaderPath);
      return project.nativeAssetImports?.some(b=>workshopShaderKey(b.nativePath)===localKey&&sameSource(b,source));
    });
    return {material,source,same,required:!!path&&!same&&!source};
  });
}

type PlacementSource=Pick<ForgePlacement,'tagPath'|'tagClass'|'sourceProjectId'|'sourceSha256'|'tagId'|'name'>;

function importFailure(name:string,error:unknown){
  const reason=error instanceof Error?error.message:String(error);
  const message=/\(os error [23]\)/i.test(reason)
    ?'A source file is missing. Restore it and retry, or choose a replacement.'
    :reason;
  return 'Could not load '+name.replaceAll('\\','/')+'. '+message;
}

export class PlacementImportError extends Error {
  readonly key:string;
  constructor(key:string,name:string,error:unknown){
    super(importFailure(name,error));
    this.key=key;
  }
}

function importIdentity(item:NativeAssetImport){
  return JSON.stringify([item.id,item.nativePath,item.receiptSha256,item.fileCount]);
}
function importedChoices(project:Project){
  const choices=new Map<string,PlacementSource & {receipt:string}>();
  for(const item of project.nativeAssetImports??[]){
    if(!['scen','weap','eqip','vehi','itmc','bipd','mach','ctrl'].includes(item.tagClass))continue;
    const source:PlacementSource={
      name:'Imported',tagPath:item.tagPath,tagClass:item.tagClass as ForgePlacement['tagClass'],
      sourceProjectId:item.sourceProjectId,sourceSha256:item.sourceSha256,tagId:item.tagId,
    };
    choices.set(placementIdentity(source),{...source,receipt:importIdentity(item)});
  }
  return choices;
}

function placementPath(p:PlacementSource){
  return p.tagClass+':'+workshopShaderKey(p.tagPath);
}
function placementIdentity(p:PlacementSource){
  return JSON.stringify([placementPath(p),p.sourceProjectId,p.sourceSha256,p.tagId]);
}
function placementConflicts(project:Project,nodes:ForgeNode[]){
  const origins=new Map<string,Set<string|null>>();
  for(const p of project.quickForge?.placements??[]){
    const key=placementPath(p);
    if(!origins.has(key))origins.set(key,new Set());
    origins.get(key)!.add(p.sourceSha256);
  }
  const conflicts=new Set<string>();
  for(const node of nodes){
    if(node.type!=='placement'||node.value.publishedAssetId)continue;
    const p=node.value,key=placementPath(p),existing=origins.get(key);
    if(existing&&(existing.size>1||!existing.has(p.sourceSha256)))conflicts.add(placementIdentity(p));
    else if(!existing)origins.set(key,new Set([p.sourceSha256]));
  }
  return conflicts;
}

/** One decision per original tag. A replacement supplies only the asset
 * identity. Copied transforms, team and placement settings stay independent. */
export function pastePlacementOptions(project:Project,clip:ForgeClipboard,includeChoices=true){
  const groups=new Map<string,{placement:ForgePlacement;count:number}>();
  for(const node of clip.nodes){
    if(node.type!=='placement'||node.value.publishedAssetId)continue;
    const p={...node.value,tagPath:placementAsset(node.value,clip.nativeImports).path};
    const key=placementIdentity(p),group=groups.get(key);
    if(group)group.count++;
    else groups.set(key,{placement:p,count:1});
  }
  if(!groups.size)return [];
  const local:Map<string,PlacementSource>=includeChoices?importedChoices(project):new Map();
  const occupied=new Map<string,Set<string|null>>();
  if(includeChoices)for(const p of project.quickForge?.placements??[]){
    if(!p.publishedAssetId)local.set(placementIdentity(p),p);
    const path=placementPath(p);
    if(!occupied.has(path))occupied.set(path,new Set());
    occupied.get(path)!.add(p.sourceSha256);
  }
  const byClass=new Map<string,[string,PlacementSource][]>();
  for(const entry of local){
    const p=entry[1],origins=occupied.get(placementPath(p));
    if(origins&&(origins.size>1||!origins.has(p.sourceSha256)))continue;
    if(!byClass.has(p.tagClass))byClass.set(p.tagClass,[]);
    byClass.get(p.tagClass)!.push(entry);
  }
  const conflicts=placementConflicts(project,[...groups.values()].map(g=>({type:'placement',value:g.placement})));
  const crossMap=clip.sourceProjectId!==project.id;
  return [...groups].map(([key,{placement,count}])=>{
    const issue=conflicts.has(key)?'Different source at this path':
      crossMap&&(!placement.sourceProjectId||!placement.sourceSha256||placement.tagId==null)?'Needs a local tag':'';
    // Loose tags can share a path without sharing their contents. Offer the
    // destination copy explicitly, while keeping the required choice above.
    const sameLoosePath=crossMap&&placement.sourceProjectId==null&&placement.sourceSha256==null&&placement.tagId==null;
    const alternatives=(byClass.get(placement.tagClass)??[]).filter(([id,p])=>(id!==key||sameLoosePath)&&
      (!(placement.hmvPhysics==='fixed'||placement.hmvPhysics==='phased')||(p.tagId!=null&&!!p.sourceSha256)));
    return {key,placement,count,issue,alternatives};
  });
}

function checkWavePlan(project:Project,links:DeviceLinks,targets?:WaveTargets){
  const wiring=retargetWaves(links,targets);
  const issue=pasteWiringIssue(project.quickForge!,wiring,project);
  if(issue)throw Error(issue);
  return wiring;
}

function checkPastePlacements(project:Project,paste:PreparedForgePaste){
  const doc=project.quickForge!;
  if(paste.wavePlan&&paste.wavePlan!==project.firefight)throw Error('The wave plan changed. Review the destination waves and paste again.');
  const issue=pasteWiringIssue(doc,paste.wiring,project);
  if(issue)throw Error(issue);
  if((doc.logic?.triggers.length??0)+paste.nodes.filter(n=>n.type==='trigger').length>64)
    throw Error('This paste would exceed 64 trigger areas. Select fewer areas.');
  if(doc.placements.length+paste.nodes.filter(n=>n.type==='placement').length>1024)
    throw Error('This paste would exceed 1024 placements. Copy fewer objects.');
  if(paste.importedAssets.size){
    const imports=importedChoices(project);
    for(const [key,receipt] of paste.importedAssets)if(imports.get(key)?.receipt!==receipt)
      throw Error('An imported replacement changed. Select another asset before pasting.');
  }
  if(paste.localAssets.size){
    const local=new Set(doc.placements.filter(p=>!p.publishedAssetId).map(placementIdentity));
    for(const key of paste.localAssets)if(!local.has(key))
      throw Error('A replacement asset changed. Choose it again with Ctrl+Shift+V.');
  }
  if(placementConflicts(project,paste.nodes).size)
    throw Error('Two different sources use the same tag path. Choose a replacement with Ctrl+Shift+V.');
}

export interface PreparedForgePaste {
  wavePlan?:Project["firefight"];
  wiring?:DeviceLinks;
  localAssets:Set<string>;
  importedAssets:Map<string,string>;
  targetId: string;
  targetRuntime: RuntimeId;
  nodes: ForgeNode[];
  materials: ForgeMaterial[];
  reusedMaterials: ForgeMaterial[];
  bindings: NativeAssetImport[];
}
/** Resolve only original source identities through the existing local native
 * import recipe. Foreign receipt IDs never authorize a target dependency. */
export async function prepareForgePaste(
  project: Project,
  clip: ForgeClipboard,
  prepare = prepareAssetImport,
  choices:ReadonlyMap<string,string>=new Map(),
  assets:ReadonlyMap<string,string>=new Map(),
  includeWiring=true,
  teams?:TeamCopy,waves?:WaveTargets,
): Promise<PreparedForgePaste> {
  validate(clip);
  if (!project.quickForge) throw Error('Open an editable QuickForge map before pasting.');
  const plan=planTeamCopy(project.quickForge.objectives,clip.nodes,teams);
  if(plan.issue)throw Error(plan.issue);
  if(!plan.nodes.length)throw Error('No items remain after excluding flags.');
  const result: PreparedForgePaste = {
    wavePlan:includeWiring&&(copiedWaveSlots(clip.wiring).size||clip.wiring?.rules.some(r=>r.event.kind==='survivalEnded'))?project.firefight:undefined,
    wiring:includeWiring&&clip.wiring&&(clip.wiring.devices.length||clip.wiring.rules.length)?structuredClone(checkWavePlan(project,clip.wiring,waves)):undefined,
    localAssets:new Set(),importedAssets:new Map(),
    targetId: project.id,
    targetRuntime: project.quickForge.runtimeId,
    nodes: structuredClone(plan.nodes),
    materials: [],
    reusedMaterials: [],
    bindings: [],
  };
  const sameMap = clip.sourceProjectId === project.id;
  if(!sameMap&&clip.nodes.some(node=>(node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring')))throw Error('Campaign AI points belong to their source encounter. Include the actor and create a campaign encounter in the other map first; same-map Copy/Paste and Duplicate remain available.');
  const materialMap=new Map<string,string>();
  const pending=new Map<string,NativeAssetImport>();
  for(const {material,source,same,required} of pasteMaterialOptions(project,clip)){
    const choice=choices.get(material.id);
    const target=choice!==undefined?project.quickForge.materials.find(m=>m.id===choice):same;
    if(choice!==undefined&&(!target||target.name.startsWith('+')||material.name.startsWith('+')))
      throw Error('Choose an available surface material for '+material.name+'.');
    if(target){
      materialMap.set(material.id,target.id);
      if(!result.reusedMaterials.some(m=>m.id===target.id))result.reusedMaterials.push(structuredClone(target));
      continue;
    }
    if(required)throw Error('Material “'+material.name+'” has no verified recursive source binding. Choose a destination material when pasting.');
    const next={...structuredClone(material),id:crypto.randomUUID()};
    if(source)pending.set(next.id,source);
    materialMap.set(material.id,next.id);
    result.materials.push(next);
  }
  if(project.quickForge.materials.length+result.materials.length>64)
    throw Error('This paste would exceed 64 materials. Use Ctrl+Shift+V to reuse materials from this map.');
  const remap=(id:string)=>{
    const target=materialMap.get(id);
    if(!target)throw Error('A painted surface is missing its source material. Copy the terrain again.');
    return target;
  };
  for(const node of result.nodes)if(node.type==='brush'){
    node.value.materialId=remap(node.value.materialId);
    if(node.value.terrainMaterials?.length)
      node.value.terrainMaterials=node.value.terrainMaterials.map(id=>id?remap(id):'');
  }
  const localCopies=new Set<ForgePlacement>();
  const imports=assets.size?importedChoices(project):undefined;
  const originalKeys=new Map<ForgePlacement,string>();
  for(const node of result.nodes){
    if(node.type!=='placement')continue;
    const v=node.value;
    if(v.publishedAssetId){
      if(sameMap&&project.quickForge.native?.assets.some(a=>a.id===v.publishedAssetId))continue;
      throw Error('Shared published assets require destination admission through SparkLink; raw clipboard copies cannot grant it.');
    }
    v.tagPath=placementAsset(v,clip.nativeImports).path;
    const originalKey=placementIdentity(v);
    originalKeys.set(v,originalKey);
    const chosen=assets.get(originalKey);
    if(!chosen){
      if(!sameMap&&(!v.sourceProjectId||!v.sourceSha256||v.tagId==null))
        throw Error('Choose a local tag for '+v.name+' with Ctrl+Shift+V.');
      continue;
    }
    const placed=project.quickForge.placements.find(p=>!p.publishedAssetId&&p.tagClass===v.tagClass&&placementIdentity(p)===chosen);
    const imported=imports?.get(chosen);
    const local=placed??imported;
    if(!local||local.tagClass!==v.tagClass)throw Error('Choose an existing '+v.tagClass+' replacement for '+v.name+'.');
    if((v.hmvPhysics==='fixed'||v.hmvPhysics==='phased')&&(local.tagId==null||!local.sourceSha256))throw Error('Choose a map asset for '+v.name+' to retain its physics settings.');
    v.tagPath=local.tagPath;
    v.tagId=local.tagId;
    v.sourceProjectId=local.sourceProjectId;
    v.sourceSha256=local.sourceSha256;
    if(placed){
      result.localAssets.add(chosen);
      localCopies.add(v);
    }else if(imported)result.importedAssets.set(chosen,imported.receipt);
  }
  checkPastePlacements(project,result);
  const resolve=importResolver(project,result.bindings,prepare);
  const admittedPaths=new Map<string,string>();
  for(const node of result.nodes){
    if(node.type!=='placement')continue;
    const v=node.value;
    if(localCopies.has(v)||v.publishedAssetId)continue;
    if(sameMap&&v.sourceProjectId===null&&v.sourceSha256===null&&v.tagId===null)continue;
    const key=placementIdentity(v);
    if(!admittedPaths.has(key)){
      try{
        const admitted=await resolve(placementAsset(v,[]));
        if(result.importedAssets.has(key)&&result.importedAssets.get(key)!==importIdentity(admitted))
          throw Error('The imported tag changed. Refresh its source before using it.');
        admittedPaths.set(key,admitted.tagPath);
      }catch(error){
        throw new PlacementImportError(originalKeys.get(v)??key,v.name,error);
      }
    }
    v.tagPath=admittedPaths.get(key)!;
  }
  const resolved=new Map<string,string>();
  for(const material of result.materials){
    const original=pending.get(material.id);
    if(!original)continue;
    const key=workshopShaderKey(original.nativePath);
    if(!resolved.has(key)){
      const binding=await resolve({
        key:'clipboard-material', name:material.name, path:original.tagPath, class:original.tagClass,
        tagId:original.tagId,sourceProjectId:original.sourceProjectId,sourceSha256:original.sourceSha256,cacheVersion:0,
      });
      resolved.set(key,binding.nativePath);
    }
    material.shaderPath=resolved.get(key)!;
  }
  return result;
}
/** Rebase the prepared closure onto the current document, preserving edits
 * made while extraction was running. One caller edit means one Undo. */
export function applyForgePaste(
  current: Project,
  paste: PreparedForgePaste,
  offset:Vec3=[1,1,0],
): { project: Project; ids: string[] } {
  if (
    current.id !== paste.targetId ||
    !current.quickForge ||
    current.quickForge.runtimeId !== paste.targetRuntime
  )
    throw Error('The destination map changed during paste; no objects were added.');
  if (
    paste.reusedMaterials.some(
      (material) =>
        !current.quickForge!.materials.some((m) => JSON.stringify(m) === JSON.stringify(material)),
    )
  )
    throw Error(
      'A copied material changed during paste. Paste again to resolve its current source; no objects were added.',
    );
  checkPastePlacements(current,paste);
  if(current.quickForge.materials.length+paste.materials.length>64)
    throw Error('The material list changed. Paste again and reuse more materials.');
  let project = current;
  for (const binding of paste.bindings){
    if(project.nativeAssetImports?.some(b=>
      (b.id===binding.id||b.tagClass===binding.tagClass&&workshopShaderKey(b.nativePath)===workshopShaderKey(binding.nativePath))&&
      (!sameSource(b,binding)||workshopShaderKey(b.nativePath)!==workshopShaderKey(binding.nativePath))))
      throw Error(binding.tagClass==='senv'?'A different shader now uses this path. Paste with Ctrl+Shift+V to choose another material.':'A different asset now uses this path. Choose another tag with Ctrl+Shift+V.');
    project=attachAssetImport(project,binding);
  }
  const doc = { ...project.quickForge!, materials: [...project.quickForge!.materials, ...paste.materials] };
  const copied = appendForgeNodes(doc, paste.nodes, offset);
  const quickForge=paste.wiring?attachDeviceLinks(copied.document,paste.wiring,paste.nodes,copied.ids):copied.document;
  return { project: { ...project, quickForge }, ids: copied.ids };
}
