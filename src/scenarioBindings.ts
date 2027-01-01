/** Cross-check HaloScript references against authored campaign intent or the
 * read-only imported cache. Neither proves native compilation or gameplay.
 * Imported camera/trigger indexes are separate from an explicitly read native-source inventory.
 */
import { competingMissionSpawn } from './nativeLogic.ts';
import { missionPickupSpawn, cameraPointIssue, insertMissionObjective } from './creatorStudio.ts';
import type { NativeCameraPoint, NativeEscortRoute, NativeTagContext } from './nativeOperations';
import type { MissionBeat } from './creatorStudio';
import { nativeGroupIssue } from './firefight.ts';
import type { MapInspection } from './types';
import type { FirefightScenarioPlan, ScriptExport } from './haloScript';
import type { QuickForgeDocument } from './forge';
export type BindingStatus = 'presentInImportedCache'|'absentInImportedCache'|'presentInAuthoringSource'|'absentInAuthoringSource'|'presentInNativeSource'|'absentInNativeSource'|'notInspectable';
export interface BindingResult { dependency: string; label?:string; status: BindingStatus; detail: string }
type Profile = NonNullable<FirefightScenarioPlan['startingProfile']>;
type Supplies = Omit<Profile,'name'|'primaryWeapon'|'secondaryWeapon'>;
function suppliesIssue(profile:Profile,actual:Supplies) {
  if(actual.primaryLoaded!==profile.primaryLoaded||actual.primaryReserved!==profile.primaryReserved)
    return 'Check the primary weapon’s loaded and reserve ammunition.';
  if(actual.secondaryLoaded!==profile.secondaryLoaded||actual.secondaryReserved!==profile.secondaryReserved)
    return 'Check the secondary weapon’s loaded and reserve ammunition.';
  if(Math.fround(actual.health)!==Math.fround(profile.health)||Math.fround(actual.shields)!==Math.fround(profile.shields))
    return 'Check starting health and shields.';
  if(actual.fragmentationGrenades!==profile.fragmentationGrenades||actual.plasmaGrenades!==profile.plasmaGrenades)
    return 'Check starting grenade counts.';
  return null;
}
const weaponKey=(path:string)=>path.replaceAll('\\','/').toLowerCase();
function inspectWorkingLoadout(profile:Profile,source:SourceReview):Review {
  const actual=source.firefightLoadout;
  if(source.firefightLoadoutIssue||!actual||profile.name!=='gs_firefight_start')
    return review(source.firefightLoadoutIssue||'Read the working solo scenario to check the starting loadout.');
  const issue=weaponKey(actual.primaryWeapon)!==weaponKey(profile.primaryWeapon)?'Check the primary weapon.':
    weaponKey(actual.secondaryWeapon??'')!==weaponKey(profile.secondaryWeapon??'')?'Check the secondary weapon.':
    suppliesIssue(profile,actual);
  return issue?{status:'absentInNativeSource',detail:issue+' Save and rebuild after editing Firefight rules.'}:
    {status:'presentInNativeSource',detail:'Weapon paths, ammunition, grenades, health and shields match the working scenario.'};
}
/** SOLO generates a single starting profile. Resolve weapon IDs in this map, never in the donor. */
export function inspectCompiledLoadout(profile:Profile, inspection:MapInspection): Pick<BindingResult,'status'|'detail'> {
  if(inspection.header&&inspection.header.scenarioType!==0)return review('Open the compiled solo map to check its starting loadout.');
  const profiles=inspection.playerStartingProfiles;
  if(!profiles)return {status:'notInspectable',detail:'Starting loadouts could not be read. Open the compiled map and check its diagnostics.'};
  const mismatch=(detail:string):Pick<BindingResult,'status'|'detail'>=>({status:'absentInImportedCache',detail:detail+' Rebuild and reopen the map to check again.'});
  const actual=profiles[0];
  if(profiles.length!==1||!actual||actual.name!==profile.name)
    return mismatch('The map needs exactly one starting loadout named '+profile.name+'.');
  if(!inspection.tags)return {status:'notInspectable',detail:'Open the compiled map to read its weapon list.'};
  for(const slot of ['primary','secondary'] as const){
    const path=slot==='primary'?profile.primaryWeapon:profile.secondaryWeapon;
    const id=slot==='primary'?actual.primaryWeaponTagId:actual.secondaryWeaponTagId;
    if(path===null){
      if(id!==null)return mismatch('Remove the extra secondary weapon from the starting loadout.');
      if(profile.secondaryLoaded||profile.secondaryReserved||actual.secondaryLoaded||actual.secondaryReserved)
        return mismatch('Set secondary ammunition to zero when no secondary weapon is selected.');
      continue;
    }
    const expected=weaponKey(path);
    const matches=inspection.tags.filter(tag=>tag.class==='weap'&&weaponKey(tag.path)===expected);
    const tag=matches[0];
    if(matches.length!==1||!tag||tag.external||tag.dataOffset==null)
      return mismatch('Include exactly one complete '+slot+' weapon in the map ('+path+').');
    if(tag.id!==id)return mismatch('Set the '+slot+' weapon to '+path+'.');
  }
  const issue=suppliesIssue(profile,actual);
  if(issue)return mismatch(issue);
  if(actual.grenadeType2!==0||actual.grenadeType3!==0)return mismatch('Clear the extra starting grenade slots.');
  return {status:'presentInImportedCache',detail:'Starting weapons, ammunition, grenades, health and shields match the imported map.'};
}

type Review = Pick<BindingResult, 'status'|'detail'>;
type Wave = FirefightScenarioPlan['encounters'][number];
type SourceReview = Pick<NativeTagContext, 'missionSource'|'missionSourceIssue'|'scenarioStartSquads'|'startEditIssue'|
  'scenarioFlags'|'flagEditIssue'|'guidanceObjects'|'guidanceObjectIssue'|'escortRoutes'|'protectedSquadEncounters'|'scenarioPlayerStarts'|'firefightLoadout'|'firefightLoadoutIssue'>;
const review = (detail:string):Review => ({status:'notInspectable',detail});

// Group starts share a grid when a wave sends multiple groups into one area.
// Match the source writer's native_group_grid. Do not assume that proximity
// to the center proves that two distinct starts were placed.
function waveLayout(plan: FirefightScenarioPlan, group: Wave, starts: {position:number[];facing?:number|null}[],
  playerStarts: readonly {position:number[]}[]) {
  const zone = group.zone;
  if (!zone) return 'Choose a spawn area in Firefight rules to check the starting positions.';
  let total=0, offset=0;
  for(const other of plan.encounters){
    if(other.wave!==group.wave||other.zone?.number!==zone.number)continue;
    if(other===group) offset=total;
    total+=other.count;
  }
  if(total<1||total>32||!Number.isInteger(total))return 'Use 1–32 enemies in this area per wave. Split larger groups between areas.';
  const side=Math.ceil(Math.sqrt(total)),half=(side-1)/2;
  const available=starts.slice(),angle=zone.facingDegrees==null?undefined:zone.facingDegrees*Math.PI/180;
  for(let k=offset;k<offset+group.count;k++){
    const dx=(k%side-half)*.75,dy=(Math.floor(k/side)-half)*.75;
    if(Math.fround(Math.hypot(dx,dy))>Math.fround(zone.radius))
      return 'Enlarge zone '+zone.number+' or split the groups. The formation extends beyond its radius.';
    const at=zone.position.map((v,i)=>Math.fround(Math.fround(v)+(i===0?dx:i===1?dy:0)));
    if(at.some(value=>Math.abs(value)>2048))return 'Move zone '+zone.number+' so every start stays within 2,048 units of the origin on each axis.';
    const index=available.findIndex(start=>at.every((value,i)=>Math.abs(start.position[i]-value)<=.0001));
    if(index<0)return 'Check zone '+zone.number+'. Expected an enemy start at '+at.map(v=>Number(v.toFixed(4))).join(', ')+'.';
    const [start]=available.splice(index,1);
    const nearby=playerStarts.findIndex(player=>player.position.reduce((sum,value,i)=>{
      const diff=Math.fround(value-start.position[i]);
      return Math.fround(sum+Math.fround(diff*diff));
    },0)<4);
    if(nearby!==-1)return 'Move zone '+zone.number+' so each enemy starts at least 2 world units from player start '+(nearby+1)+'.';
    if(angle!=null){
      if(start.facing==null||!Number.isFinite(start.facing))return 'The facing direction is unreadable. Check the starts in AI & scenario.';
      const delta=start.facing-angle;
      if(Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta)))>2e-6)
        return 'Turn the starts in zone '+zone.number+' to '+zone.facingDegrees+'°.';
    }
  }
  return available.length?'Extra starts can place enemies outside the planned formation. Review this group in AI & scenario.':null;
}

function inspectWaveGroup(plan:FirefightScenarioPlan,group:Wave,source:SourceReview|undefined,
  cache:MapInspection|null,actorPaths:ReadonlyMap<number,string|undefined>,playerStarts:readonly {position:number[]}[]):Review {
  const matches=(row:{name:string})=>row.name.toLowerCase()===group.name.toLowerCase();
  const mismatch=(detail:string):Review=>({status:source?'absentInNativeSource':'absentInImportedCache',detail});
  const check=(inactive:boolean, squads: {normalCount:number;insaneCount:number;starts?:readonly {
    position:number[];facing?:number|null;actor?:string|null}[]|null}[]):Review=>{
    if(!inactive)return mismatch('Turn off automatic creation. The wave needs to start this encounter.');
    if(!squads.length)return mismatch('Add a squad and '+group.count+' starts to this encounter.');
    if(squads.some(s=>!Number.isInteger(s.normalCount)||!Number.isInteger(s.insaneCount)||s.normalCount<0||s.insaneCount<0))
      return review('Set explicit Normal and Insane counts to check this group.');
    const normal=squads.reduce((total,s)=>total+s.normalCount,0);
    const insane=squads.reduce((total,s)=>total+s.insaneCount,0);
    const starts=squads.flatMap(s=>s.starts??[]);
    const paths=new Set(starts.flatMap(s=>s.actor?[s.actor.replaceAll('\\','/').toLowerCase()]:[]));
    const issue=nativeGroupIssue({name:group.name,notInitiallyCreated:inactive,normalCount:normal,
      insaneCount:insane,startingLocations:starts.length,actorVariantPaths:[...paths],issue:null},group.actorVariantPath,group.count);
    if(normal!==group.count||insane!==group.count)return mismatch(issue!);
    if(squads.some(s=>!s.starts))return review('Read the scenario again to check all squad starts.');
    if(starts.some(s=>!s.actor))return review('Check the actor on each start. One or more actor references could not be resolved.');
    if(issue)return mismatch(issue);
    if(squads.some(s=>s.starts!.length<Math.max(s.normalCount,s.insaneCount)))
      return mismatch('Give each squad enough starts for both difficulty counts. Another squad’s spare starts cannot be used.');
    const positionIssue=waveLayout(plan,group,starts,playerStarts);
    if(positionIssue)return review(positionIssue);
    return {status:source?'presentInNativeSource':'presentInImportedCache',
      detail:'Actor, counts, manual spawning and starting positions match. Check navigation in play.'};
  };
  if(source){
    if(!source.missionSource||!source.scenarioStartSquads||source.startEditIssue&&!source.scenarioStartSquads.length)
      return review(source.missionSourceIssue||source.startEditIssue||'Read the scenario to check the wave’s actors and starts.');
    const encounters=source.missionSource.encounters.filter(matches);
    if(encounters.length!==1)return mismatch(encounters.length?'Two encounters share this name. Give this group a unique name.':'Add this encounter to your working scenario.');
    const squads=source.scenarioStartSquads.filter(row=>matches({name:row.encounterName}));
    if(new Set(squads.map(s=>s.encounter)).size>1)return mismatch('Choose a unique encounter for this group.');
    return check(encounters[0].initiallyCreated===false,squads.map(s=>({...s,starts:s.starts?.map(p=>({
      position:p.position,actor:p.actorVariantPath,facing:p.facingRadians}))})));
  }
  if(!cache)return review('Create this encounter with automatic spawning off. Check its starting positions before compiling.');
  if(cache.header?.scenarioType!==0)return review('Open the compiled solo map to check this Firefight wave.');
  const parents=cache.encounters.filter(matches);
  if(parents.length!==1)return mismatch(parents.length?'Multiple encounters share this name. Choose a unique one.':'The map has no encounter with this name.');
  const details=parents[0].details;
  if(!details)return review('Only the name is available. Read the scenario to check the actor, counts and starts.');
  return check((details.flags&1)!==0,details.squads.map(s=>({normalCount:s.normalCount,insaneCount:s.insaneCount,
    starts:s.startingLocations.map(p=>({position:p.position,facing:p.facing,
      actor:p.actorVariantTagId==null?undefined:actorPaths.get(p.actorVariantTagId)}))})));
}

/** The menu, reference check and final working-source preparation use the
 * same native command-list endpoint, including non-axis-aligned volumes. */
export function escortRouteIssue(routes: readonly NativeEscortRoute[] | null | undefined, name: string,
  destination: string | null | undefined): string | null {
  if (!routes) return 'Read the scenario to check the last point on '+name+'.';
  const matches=routes.filter(route=>route.name.toLowerCase()===name.toLowerCase());
  if(matches.length!==1)return 'Escort route is missing or ambiguous: '+name+'. Choose one uniquely named route.';
  const route=matches[0];
  if (route.issue || !route.finalPosition || !route.finalPosition.every(Number.isFinite))
    return 'Escort route '+route.name+' needs a finite go-to command list. Review it in AI & scenario.';
  if(!destination)return 'Choose the rescue area so Spark can check where the route ends.';
  if(!route.arrivalVolumes.includes(destination))return 'Escort route '+route.name+' must finish inside '+destination+'. Move the last point in AI & scenario or choose another route.';
  return null;
}

export function waypointIssue(rows:readonly {name:string}[]|null|undefined, name:string, kind:'flag'|'object') {
  if(!rows) return 'Read the scenario to check the waypoint '+kind+'.';
  return rows.filter(row=>row.name.toLowerCase()===name.toLowerCase()).length===1
    ? null : 'Objective waypoint '+kind+' is missing or ambiguous. Choose one uniquely named '+kind+' in AI & scenario.';
}

// Keep exact source spelling, but never resolve an exact hit through a case collision.
type CampaignGroup=NonNullable<QuickForgeDocument['campaignEncounters']>[number];
export function missionPlacesGroup(missions:readonly MissionBeat[],name:string){
  return missions.some(beat=>['escort','encounterCleared'].includes(beat.trigger)&&
    (beat.encounterName===name||beat.encounterName===name+'/source_squad'));
}

function sceneActorConflict(missions:readonly MissionBeat[],names:readonly string[]){
  const selected=new Set(names.map(name=>name.toLowerCase()));
  const scene=missions.find(beat=>beat.cinematicCue?.actor&&selected.has(beat.cinematicCue.actor.encounter.toLowerCase()));
  return scene?'The camera scene in "'+scene.title+'" needs '+scene.cinematicCue!.actor!.encounter+' active at startup. Choose a different group or remove the scene animation first.':'';
}
export function missionFightConflict(missions:readonly MissionBeat[],names:readonly string[],includeScenes=true){
  const scene=includeScenes?sceneActorConflict(missions,names):'';
  if(scene)return scene;
  const selected=new Set(names.map(name=>name.toLowerCase()));
  const owner=missions.find(beat=>['escort','encounterCleared'].includes(beat.trigger)&&
    selected.has(beat.encounterName.split('/')[0].toLowerCase()));
  return owner?'“'+owner.title+'” already spawns '+owner.encounterName+'. Choose another group or change that objective first.':'';
}

/** Explicit transfer for one group. Keep its actor overrides and all authored positions. */
export function missionSpawnGroup(entry:CampaignGroup):CampaignGroup {
  const next={...entry,startActive:false};
  if(entry.spawner){
    const {minimum,respawnSeconds,...settings}=entry.spawner;
    next.spawner=settings;
  }
  return next;
}

/** Groups that need an external script or a new spawn choice. Never activate them implicitly. */
export function unassignedCampaignSpawns(doc:QuickForgeDocument|null|undefined,missions:readonly MissionBeat[]){
  if(!doc||doc.native||doc.gameMode!=='campaign')return [];
  const groups=doc.campaignEncounters??[];
  const rules=doc.logic?.rules??[];
  return groups.filter(group=>!group.startActive&&!missionFightConflict(missions,[group.name],false)&&
    !competingMissionSpawn(rules,group.name,true));
}

export function releasedCampaignGroup(doc:QuickForgeDocument|null|undefined,missions:readonly MissionBeat[],id:string){
  const beat=missions.find(row=>row.id===id);
  if(!beat||!['escort','encounterCleared'].includes(beat.trigger)||!beat.encounterName)return;
  const name=beat.encounterName.split('/')[0].toLowerCase();
  const matches=doc?.campaignEncounters?.filter(row=>row.name.toLowerCase()===name);
  if(matches?.length!==1)return;
  return unassignedCampaignSpawns(doc,missions.filter(row=>row.id!==id)).find(row=>row===matches[0]);
}

export function escortLabels(name:string,destination:string){
  const objective='Lead '+name.replaceAll('_',' ')+' to '+destination+'.';
  return {title:'Escort '+name,objective,hudText:objective};
}

function clearLabels(name:string){
  const label=name.replaceAll('_',' ');
  return {title:'Clear '+label,objective:'Defeat '+label+'.',hudText:'Defeat '+label+'.'};
}

/** Transfer placement without changing step order, conditions or custom briefing text. */
export function replaceClearGroup(doc:QuickForgeDocument,missions:readonly MissionBeat[],id:string,name:string){
  const current=missions.find(row=>row.id===id);
  if(!current||!['encounterCleared','escort'].includes(current.trigger))throw Error('Select a clear or escort objective first.');
  const oldName=current.encounterName.split('/')[0].toLowerCase();
  const originals=doc.campaignEncounters?.filter(group=>group.name.toLowerCase()===oldName);
  const previous=originals?.length===1?originals[0]:undefined;
  const {quickForge,missions:[assigned]}=addClearObjective(doc,[],name,id);
  const target=assigned.encounterName;
  const sameClear=current.trigger==='encounterCleared'&&current.squadNumber==null&&target.toLowerCase()===oldName;
  const conflict=sceneActorConflict(missions,[target])||missionFightConflict(missions.filter(row=>row!==current&&
    !(sameClear&&row.trigger==='encounterCleared'&&row.squadNumber==null)),[target]);
  if(conflict)throw Error(conflict);
  const group=quickForge.campaignEncounters.find(row=>row.name===target)!;
  if(current.trigger==='escort'&&(current.minimumSurvivors??1)>Math.min(group.count??1,group.difficulty?.normal??group.count??1,group.difficulty?.insane??group.count??1))
    throw Error('Lower the survivor minimum or add more actors on every difficulty.');
  const updated={...current,encounterName:target};
  if(!previous)return {quickForge,missions:missions.map(row=>row===current?updated:row)};
  const area=doc.logic?.triggers.find(row=>row.nativeName?.toLowerCase()===current.triggerRef?.toLowerCase());
  const labels=(name:string)=>current.trigger==='escort'?escortLabels(name,area?.name||current.triggerRef||''):clearLabels(name);
  const old=labels(previous.name),next=labels(target);
  if(current.title===old.title)updated.title=next.title;
  const wave=current.title.match(/^Reinforcements ([0-9]+) · (.+)$/);
  if(current.trigger==='encounterCleared'&&wave?.[2]===oldName.replaceAll('_',' '))
    updated.title='Reinforcements '+wave[1]+' · '+target.replaceAll('_',' ');
  if(current.objective===old.objective)updated.objective=next.objective;
  if(current.hudText===old.hudText)updated.hudText=next.hudText;
  return {quickForge,missions:missions.map(row=>row===current?updated:row)};
}

/** Add a single mission-owned encounter without changing other groups or active rules. */
export function addClearObjective(doc:QuickForgeDocument,missions:readonly MissionBeat[],name:string,id:string,escortTo?:string){
  if(doc.gameMode!=='campaign'||doc.native)throw Error('Choose an editable campaign map.');
  if(missions.length>=128)throw Error('Remove an objective before adding another.');
  const groups=doc.campaignEncounters??[];
  const matches=groups.filter(group=>group.name.toLowerCase()===name.toLowerCase());
  if(matches.length!==1)throw Error('Choose a uniquely named encounter.');
  const group=matches[0];
  const conflict=missionFightConflict(missions,[group.name]);
  if(conflict)throw Error(conflict);
  const rule=competingMissionSpawn(doc.logic?.rules??[],group.name,true);
  if(rule)throw Error('“'+rule.name+'” already starts this group. Choose another group or disable that rule.');
  if(group.spawner?.minimum!=null||group.spawner?.respawnSeconds!=null)
    throw Error('Turn off random amounts and respawning before assigning this group to an objective.');
  if(Math.min(group.count??1,group.difficulty?.normal??1,group.difficulty?.insane??1)<1)
    throw Error('Set at least one actor on every difficulty before adding this objective.');
  const destinations=escortTo===undefined?[]:doc.logic?.triggers.filter(area=>area.nativeName?.toLowerCase()===escortTo.toLowerCase())??[];
  if(escortTo!==undefined&&(!escortTo.trim()||destinations.length!==1))throw Error('Choose a uniquely named mission area for the escort.');
  const destination=destinations[0];
  const beat:MissionBeat=destination?{
    id,...escortLabels(group.name,destination.name||destination.nativeName!),
    trigger:'escort',encounterName:group.name,triggerRef:destination.nativeName,
    minimumSurvivors:1,escortRequiresPlayer:true,hudObjective:true
  }:{id,...clearLabels(group.name),hudObjective:true,trigger:'encounterCleared',encounterName:group.name};
  return {missions:insertMissionObjective(missions,beat),quickForge:{...doc,campaignEncounters:groups.map(row=>row===group?missionSpawnGroup(row):row)}};
}

/** Invader can bind the first case-insensitive match and still exit successfully.
 * Drafts may reference missing tags, but an ambiguous existing name is unsafe. */
export function requireUniqueCampaignBindings(doc:QuickForgeDocument,dependencies:readonly string[]){
  if(doc.native||doc.gameMode!=='campaign')return;
  const areas=new Map<string,string[]>(),groups=new Map<string,string[]>(),objects=new Map<string,string[]>();
  function add(index:Map<string,string[]>,name?:string|null){
    if(!name)return;
    const key=name.toLowerCase(),names=index.get(key);
    if(names)names.push(name);else index.set(key,[name]);
  }
  for(const area of doc.logic?.triggers??[])add(areas,area.nativeName);
  for(const group of doc.campaignEncounters??[])add(groups,group.name);
  for(const device of doc.logic?.devices??[])add(objects,device.nativeName);
  for(const placement of doc.placements??[])add(objects,placement.nativeName);
  for(const dependency of dependencies){
    const [kind,ref]=dependency.split(':');
    if(!ref)continue;
    const index=kind==='trigger_volume'?areas:kind==='ai_encounter'?groups:
      ['vehicle','device','device_control','device_machine','object','weapon_object','waypoint_object'].includes(kind)?objects:null;
    const matches=index?.get(ref.split('/')[0].toLowerCase());
    if(!matches||matches.length<2)continue;
    const label=index===areas?'Trigger volume is ambiguous':index===groups?'Multiple groups share this name':'Object name is ambiguous';
    throw Error(label+': '+matches.join(', ')+'. Give each a distinct name in '+(index===groups?'Campaign AI encounters':'Level Editor → Logic / Events')+' and update the reference. Capitalization alone does not distinguish names.');
  }
}

function referenceMatches(candidate:string|null|undefined,name:string){
  return !!name&&candidate?.toLowerCase()===name.toLowerCase();
}
function uniqueReference(names:readonly (string|null|undefined)[],name:string){
  const matches=names.filter(candidate=>referenceMatches(candidate,name));
  return matches.length===1&&matches[0]===name;
}

export function inspectScenarioBindings(scripts: ScriptExport[], inspection: MapInspection | null, source?:QuickForgeDocument|null,plannedCameras:readonly string[]=[],nativeVolumes?:readonly {name:string}[],nativeDevices?:readonly {name:string;class:string}[],nativeSquads?:readonly {encounter:number;encounterName:string;name:string}[],nativeWeapons?:readonly import('./nativeOperations').NativeMissionWeapon[],nativeCameras?:readonly NativeCameraPoint[],
  scenario?:SourceReview|null, missions:readonly MissionBeat[]=[]): BindingResult[] {
  // A generated loadout already checks both weapon references. Keep separate
  // collection goals even if they ask for the very same weapon.
  const dependencies=[...new Set(scripts.flatMap(script=>{
    const loadout=script.scenarioPlan?.startingProfile;
    if(!loadout||!script.dependencies.includes('starting_profile:'+loadout.name))return script.dependencies;
    const covered=new Set([loadout.primaryWeapon,loadout.secondaryWeapon].filter(Boolean).map(path=>'weapon:'+path));
    return script.dependencies.filter(value=>!covered.has(value));
  }))];
  const plan=scripts.find(s=>s.scenarioPlan)?.scenarioPlan;
  const campaignLoadout=scripts.find(script=>script.campaignLoadout)?.campaignLoadout;
  const cameraPoints=scripts.flatMap(script=>script.cameraPoints??[]);
  const messageText=new Map<string,string|null>();
  for(const script of scripts)for(const {name,text} of script.hudMessages??[])
    messageText.set(name,messageText.has(name)?null:text);
  const plannedGroups=new Map(plan?.encounters.map(group=>[group.name,group]));
  const playerStarts=!plan?[]:scenario?scenario.scenarioPlayerStarts??[]:
    nativeSquads?[]:inspection?.objects?.filter(object=>object.kind==='Player spawn')??[];
  const actorPaths=new Map<number,string|undefined>();
  if(plan&&!scenario&&!nativeSquads&&inspection)for(const tag of inspection.tags??[]){
    if(tag.class==='actv'&&!tag.external&&tag.dataOffset!=null)
      actorPaths.set(tag.id,actorPaths.has(tag.id)?undefined:tag.path);
  }
  const targets=new Map<string,{file:string;type:string}[]>(),unreadable:string[]=[];
  if(source&&!source.native&&dependencies.some(key=>key.startsWith('script:'))){
    for(const file of source.logic?.handwrittenSources??[]){
      try{
        for(const declaration of haloSourceDeclarations(file.content)){
          if(declaration.kind!=='script')continue;
          const key=declaration.name.toLowerCase();
          targets.set(key,[...targets.get(key)??[],{file:file.filename,type:declaration.type}]);
        }
      }catch{unreadable.push(file.filename);}
    }
  }
  const checks=dependencies.map<BindingResult>(dependency=>{
    const [kind,name]=dependency.split(':');
    if(kind==='script'&&name&&source&&!source.native){
      const label='Event target · '+name,found=targets.get(name.toLowerCase())??[];
      if(unreadable.length)return {dependency,label,status:'notInspectable',detail:'Review these files in Logic / Events before building: '+unreadable.join(', ')};
      if(found.length!==1||found[0].type!=='dormant')return {dependency,label,status:'absentInAuthoringSource',
        detail:!found.length?'Reconnect this step in Logic / Events or include its script.':found.length>1?
          'Use a unique script name. Found in '+found.map(row=>row.file).join(', ')+'.':
          'Select a dormant script in Logic / Events. '+found[0].file+' defines this one as '+found[0].type+'.'};
      return {dependency,label,status:'presentInAuthoringSource',detail:'Linked to '+found[0].file+'. Build to verify the map.'};
    }
    if(source?.gameMode==='campaign'&&!source.native&&(kind==='vehicle'||kind==='device')){
      const vehicle=kind==='vehicle';
      const label=(vehicle?'Vehicle':'Device')+' · '+name;
      const devices=source.logic?.devices.filter(d=>referenceMatches(d.nativeName,name))??[];
      if(!vehicle&&!devices.length&&/^gs_obj_[a-f0-9]{12}$/.test(name))
        return {dependency,label,status:'notInspectable',detail:'Spark assigns this device name during the build. Verify it in the compiled map.'};
      const matches=vehicle?source.placements.filter(p=>referenceMatches(p.nativeName,name)):
        source.placements.filter(p=>devices.some(d=>d.placementId===p.id));
      const valid=matches.length===1&&(vehicle?matches[0].tagClass==='vehi'&&matches[0].nativeName===name:
        devices.length===1&&devices[0].nativeName===name&&['ctrl','mach'].includes(matches[0].tagClass));
      return {dependency,label,status:valid?'presentInAuthoringSource':'absentInAuthoringSource',
        detail:valid?'Matches one placement in this project.':'In Level Editor, assign this exact name to one '+kind+' in Logic / Events.'};
    }
    if(plan&&kind==='ai_encounter'&&dependency.includes(':expectedActors=')){
      const group=plannedGroups.get(name);
      if(group){
        const label='Wave '+group.wave+' · '+name+' · '+group.count+' × '+group.actorVariantPath+
          (group.faction?' · '+group.faction:'')+(group.zone?' · Zone '+group.zone.number:' · Choose a spawn area');
        return {dependency,label,...inspectWaveGroup(plan,group,scenario??(nativeSquads?{}:undefined),inspection,actorPaths,playerStarts)};
      }
    }
    if(source?.gameMode==='campaign'&&!source.native&&kind==='command_list'){
      const owners=missions.filter(beat=>beat.trigger==='escort'&&beat.escortRoute?.toLowerCase()===name.toLowerCase());
      const group=owners[0]?.encounterName.split('/')[0];
      const points=source.campaignEncounters?.find(entry=>entry.name===group)?.patrol?.points;
      const area=source.logic?.triggers.find(row=>row.nativeName===owners[0]?.triggerRef);
      const end=points?.at(-1)?.position;
      let inside=false;
      if(area&&end){
        // Invert the yaw used by native_logic::trigger_geometry around the authored center.
        const [x,y,z]=end.map((v,i)=>v-area.position[i]);
        const c=Math.cos(area.rotation[2]),s=Math.sin(area.rotation[2]);
        inside=[c*x+s*y,c*y-s*x,z].every((v,i)=>Math.abs(v)<=area.dimensions[i]/2);
      }
      const issue=!/^gs_walk_[1-9]\d{0,2}$/.test(name)||owners.length!==1?'Choose a separate patrol route for each escort.':
        !points?.length?'Add patrol points in Campaign AI encounters. End inside the rescue area.':
        !inside?'Move the last patrol point inside the selected rescue area.':'';
      return {dependency,label:'Escort route · '+name,status:issue?'absentInAuthoringSource':'presentInAuthoringSource',
        detail:issue||'Uses patrol points in order. Build checks the final point against the rescue area.'};
    }
    if(scenario&&kind==='command_list'){
      const beats=missions.filter(beat=>beat.escortRoute?.toLowerCase()===name.toLowerCase());
      const issue=beats.length?beats.map(beat=>escortRouteIssue(scenario.escortRoutes,name,beat.triggerRef)).find(Boolean):
        'Choose a rescue area for this command list.';
      return {dependency,label:'Escort route · '+name,status:!scenario.escortRoutes||!beats.length?'notInspectable':issue?'absentInNativeSource':'presentInNativeSource',
        detail:issue??'The last point is inside '+[...new Set(beats.map(beat=>beat.triggerRef))].join(', ')+'. Check the path in play.'};
    }
    if(scenario&&(kind==='waypoint_object'||kind==='cutscene_flag')){
      const object=kind==='waypoint_object',rows=object?scenario.guidanceObjects:scenario.scenarioFlags;
      const problem=object?scenario.guidanceObjectIssue:scenario.flagEditIssue;
      const issue=problem||waypointIssue(rows,name,object?'object':'flag');
      return {dependency,label:'Waypoint · '+name,status:problem||!rows?'notInspectable':issue?'absentInNativeSource':'presentInNativeSource',
        detail:issue??(object?'One named object matches this waypoint.':'One location flag matches this waypoint.')};
    }
    const profile=campaignLoadout??plan?.startingProfile;
    if(profile&&dependency==='starting_profile:'+profile.name){
      const label='Starting loadout · '+[profile.primaryWeapon,profile.secondaryWeapon].filter(Boolean).join(' + ');
      if(scenario)return {dependency,label,...inspectWorkingLoadout(profile,scenario)};
      if(inspection&&nativeSquads===undefined)return {dependency,label,...inspectCompiledLoadout(profile,inspection)};
      if(campaignLoadout&&source?.startingProfile){
        const current=source.startingProfile;
        const issue=profile.primaryWeapon!==current.primaryWeapon||profile.secondaryWeapon!==current.secondaryWeapon?
          'Check both starting weapons.':suppliesIssue(profile,current);
        return {dependency,label,status:issue?'absentInAuthoringSource':'presentInAuthoringSource',
          detail:issue??'Matches the campaign weapons, ammunition, grenades, health and shields in Map properties.'};
      }
      return {dependency,label,...review('Check the working scenario or open the compiled solo map to compare this loadout.')};
    }
    if(source?.gameMode==='campaign'&&!source.native&&dependency.startsWith('weapon_object:')){
      const [,name,path]=dependency.split(':');
      const spawn=missionPickupSpawn(source,path);
      const valid=spawn.name===name;
      return {dependency,status:valid?'presentInAuthoringSource' as const:'absentInAuthoringSource' as const,
        detail:valid?'This placement appears when the collection objective starts.':spawn.issue??'The weapon placement changed. Select its appearance time again.'};
    }
    if(dependency.startsWith('weapon_object:')){
      const [,name,path]=dependency.split(':'),matches=(nativeWeapons??[]).filter(row=>row.tagPath===path&&!row.startingEquipment).flatMap(row=>(row.objects??[]).filter(object=>object.name===name&&object.notPlacedAutomatically&&!object.createIssue));
      return {dependency,status:matches.length===1?'presentInNativeSource' as const:'absentInNativeSource' as const,detail:matches.length===1?'Unique named source weapon with automatic placement disabled. Native compilation/readback and actual creation/pickup remain separate checks.':'Read current recovered mission source and choose one unique named weapon with automatic placement disabled and no starting-profile grant.'};
    }
    if(dependency.startsWith('device_machine:')){
      const name=dependency.slice('device_machine:'.length);
      if(source?.gameMode==='campaign'&&!source.native){
        const links=source.logic?.devices.filter(row=>referenceMatches(row.nativeName,name))??[];
        const placed=source.placements.filter(row=>row.id===links[0]?.placementId);
        const valid=links.length===1&&links[0].nativeName===name&&links[0].powered&&placed.length===1&&placed[0].tagClass==='mach';
        return {dependency,status:valid?'presentInAuthoringSource' as const:'absentInAuthoringSource' as const,
          detail:valid?'Powered machine linked.':'Place a machine, give it a unique name and enable power in Logic & Events.'};
      }
      const matches=nativeDevices?.filter(row=>referenceMatches(row.name,name))??[];
      const valid=matches.length===1&&matches[0].name===name&&matches[0].class==='mach';
      return {dependency,status:valid?'presentInNativeSource' as const:'absentInNativeSource' as const,
        detail:valid?'Named machine found. Check its power in the map.':'Select a unique machine in the inspected scenario.'};
    }
    if(nativeDevices&&dependency.startsWith('device_control:')&&!(source?.gameMode==='campaign'&&!source.native)){
      const name=dependency.slice('device_control:'.length),matches=nativeDevices.filter(row=>referenceMatches(row.name,name));
      const valid=matches.length===1&&matches[0].class==='ctrl'&&matches[0].name===name;
      return {dependency,status:valid?'presentInNativeSource' as const:'absentInNativeSource' as const,detail:valid?'Unique control in the inspected native source. Pose editing preserves flags/groups/scripts; real activation and mission progress require native/game validation.':'Native control is missing or ambiguous; read source again or reconcile references in the matching native editor.'};
    }
    if(nativeVolumes&&dependency.startsWith('trigger_volume:')&&!(source?.gameMode==='campaign'&&!source.native)){
      const name=dependency.slice('trigger_volume:'.length),matches=nativeVolumes.filter(area=>referenceMatches(area.name,name));
      const valid=matches.length===1&&matches[0].name===name;
      return {dependency,status:valid?'presentInNativeSource' as const:'absentInNativeSource' as const,
        detail:valid?'Name found uniquely in the inspected native scenario source. Source review, compilation/readback and gameplay remain separate checks.':matches.length<2?'Choose the exact area name from the current scenario.':'This name is ambiguous in native source. Reconcile the original references in the matching native editor; Spark does not choose an arbitrary index.'};
    }
    if(source?.gameMode==='campaign'&&!source.native&&dependency.startsWith('cutscene_camera_point:')) {
      const name=dependency.slice('cutscene_camera_point:'.length),present=uniqueReference(plannedCameras,name);
      return {dependency,status:present?'presentInAuthoringSource' as const:'absentInAuthoringSource' as const,
        detail:present?'Planned native camera point from the saved shots. Preparation, native compilation/readback and gameplay remain separate gates.':'No unique planned native camera point matches this scene. Review its saved shots and point names before preparing.'};
    }
    if(nativeCameras&&dependency.startsWith('cutscene_camera_point:')){
      const name=dependency.slice('cutscene_camera_point:'.length);
      const issue=cameraPointIssue(name,cameraPoints.filter(point=>point.name===name),nativeCameras);
      return {dependency,label:'Camera · '+name,status:issue?'absentInNativeSource':'presentInNativeSource',
        detail:issue??'Position, orientation and field of view match the current scenario.'};
    }
    if(source?.gameMode==='campaign'&&!source.native&&dependency.startsWith('ai_encounter:')) {
      const [name,squad,...extra]=dependency.slice('ai_encounter:'.length).split(':')[0].split('/');
      const found=(source.campaignEncounters??[]).filter(entry=>referenceMatches(entry.name,name));
      const present=extra.length===0&&found.length===1&&found[0].name===name&&(squad===undefined||squad==='source_squad');
      if(found.length>1)return {dependency,status:'absentInAuthoringSource',detail:'Multiple groups use this name. Rename one group. Changing only capital letters won’t resolve the conflict.'};
      const placed=present&&missionPlacesGroup(missions,name);
      if(placed){
        const rescue=missions.some(beat=>beat.trigger==='escort'&&beat.encounterName.split('/')[0]===name);
        const other=competingMissionSpawn(source.logic?.rules??[],name,rescue);
        if(other)return {dependency,status:'absentInAuthoringSource',detail:
          '“'+other.name+'” in Logic / Events also spawns '+name+'. Choose a separate group or disable that rule.'};
        const group=found[0];
        if(!rescue&&Math.min(group.count??1,group.difficulty?.normal??1,group.difficulty?.insane??1)<1)
          return {dependency,status:'absentInAuthoringSource',detail:
            'The mission waits for '+name+' to appear. In Campaign AI encounters, set at least one actor for every difficulty.'};
      }
      if(placed&&(found[0].startActive||found[0].spawner?.minimum!=null||found[0].spawner?.respawnSeconds!=null))
        return {dependency,status:'absentInAuthoringSource',detail:'The mission handles initial actor creation for '+name+'. Turn off automatic creation in Campaign AI encounters. Select the group and choose “Let the mission spawn this group”.'};
      return {dependency,status:present?'presentInAuthoringSource' as const:'absentInAuthoringSource' as const,
        detail:present?(found[0].startActive?'Authored group starts active; a mission ai_place call needs explicit ownership review. Native/game validation remains required.':
          'Name matches campaign encounter source. Native actor dependencies, compilation and gameplay remain separate checks.'):
          'No matching campaign source encounter/squad. Add or select a group below; the native source writer uses source_squad.'};
    }
    if(source?.gameMode==='campaign'&&!source.native&&dependency.startsWith('trigger_volume:')) {
      const name=dependency.slice('trigger_volume:'.length);
      const found=source.logic?.triggers.filter(trigger=>referenceMatches(trigger.nativeName,name))??[];
      if(found.length>1)return {dependency,status:'absentInAuthoringSource',detail:'This area name is ambiguous. Rename one of the trigger volumes in Level Editor.'};
      if(found.length===1&&found[0].nativeName!==name)return {dependency,status:'absentInAuthoringSource',detail:'Use the exact trigger name '+found[0].nativeName+'.'};
      return {dependency,status:found.length===1?'presentInAuthoringSource' as const:'notInspectable' as const,
        detail:found.length===1?'Name matches an explicitly named authoring volume. Native bounds, compilation and gameplay remain unverified.':
          'Choose an explicitly named volume from Level Editor → Logic / Events. Implicit generated names require native source review.'};
    }
    if(source?.gameMode==='campaign'&&!source.native&&dependency.startsWith('weapon:')) {
      const path=dependency.slice('weapon:'.length),present=source.placements.some(p=>p.tagClass==='weap'&&p.tagPath.replaceAll('\\','/')===path);
      const starting=[source.startingProfile?.primaryWeapon,source.startingProfile?.secondaryWeapon]
        .some(name=>name?.replaceAll('\\','/').toLowerCase()===path.toLowerCase());
      return {dependency,status:present&&!starting?'presentInAuthoringSource' as const:'absentInAuthoringSource' as const,detail:!present?'Place the included technology weapon in the map before preparing.':starting?'Choose technology that is absent from all authored starting equipment.':'Placed native weapon source; ownership, pickup reachability and gameplay require native testing.'};
    }
    if(source?.gameMode==='campaign'&&!source.native&&dependency.startsWith('forerunner_extraction:')) {
      const devices=source.logic?.devices??[],control=(name:string,powered:boolean)=>{const rows=devices.filter(d=>referenceMatches(d.nativeName,name));return rows.length===1&&rows[0].nativeName===name&&rows[0].powered===powered&&rows[0].initialPosition<.5&&source.placements.some(p=>p.id===rows[0].placementId&&p.tagClass==='ctrl');};
      const present=['haloCustomEdition','chupathingyCe'].includes(source.runtimeId)&&control('extraction_activate',false)&&control('extraction_deploy',true)&&['extraction_zone','extraction_return'].every(name=>uniqueReference((source.logic?.triggers??[]).map(t=>t.nativeName),name));
      return {dependency,status:present?'presentInAuthoringSource' as const:'absentInAuthoringSource' as const,detail:present?'Forerunner native controls/volumes bound; hub clearance, all starts, gameplay and durable settlement require independent runtime validation.':'Forerunner requires powered extraction_deploy, initially unpowered extraction_activate and unique extraction_zone/extraction_return volumes in standard CE campaign source.'};
    }
    if(source?.gameMode==='campaign'&&!source.native&&dependency.startsWith('device_control:')) {
      const name=dependency.slice('device_control:'.length),bindings=source.logic?.devices.filter(device=>referenceMatches(device.nativeName,name))??[];
      const placements=bindings.flatMap(device=>source.placements.filter(placement=>placement.id===device.placementId));
      const present=bindings.length===1&&bindings[0].nativeName===name&&placements.length===1&&placements[0].tagClass==='ctrl'&&bindings[0].powered&&
        Number.isFinite(bindings[0].initialPosition)&&bindings[0].initialPosition>=0&&bindings[0].initialPosition<0.5;
      return {dependency,status:present?'presentInAuthoringSource' as const:'absentInAuthoringSource' as const,
        detail:present?'One powered native control starts inactive. Native build verifies its source/name binding; actual use and mission execution still need testing.':
          'Choose one explicitly named native control in Level Editor → Logic / Events, enable startup power and set initial position below0.5. A machine, missing/duplicate binding or already-active control cannot supply this objective.'};
    }
    if(dependency.startsWith('command_list:'))return {dependency,status:'notInspectable' as const,detail:'Recovered mission preparation checks that the named native command list ends inside the selected rescue area.'};
    if(dependency.startsWith('transport_arrival:'))return {dependency,status:'notInspectable' as const,detail:'Recovered mission preparation matches passenger tracking against the generated dropship module and its field pad.'};
    if(dependency.startsWith('transport_insertion:'))return {dependency,status:'notInspectable' as const,detail:'Recovered mission preparation verifies the exact generated dropship module owns this disembarking group. Shared first-insertion handoff requires CE609 Forerunner; it does not create a second NPC spawn.'};
    if(dependency.startsWith('waypoint_object:'))return {dependency,status:'notInspectable' as const,detail:'Mission preparation requires one real named native placement and the build verifies its reverse name/type/tag binding. The marker does not create the target object.'};
    if(dependency.startsWith('cutscene_flag:'))return {dependency,status:'notInspectable' as const,detail:'Read current CE609 working source. Mission preparation requires one native location flag; compilation checks its binding. A flag is not an automatically authored trigger.'};
    if(dependency.startsWith('animation_graph:'))return {dependency,status:'notInspectable' as const,
      detail:'Build to check the scene animation against the compiled actor and its biped.'};
    if(dependency.startsWith('sound:'))return {dependency,status:'notInspectable' as const,
      detail:'Mission preparation checks the exact included one-shot sound; native staging rechecks its owned import receipt and compiled tag. Game playback, sound class and multiplayer delivery need separate testing.'};
    if(kind==='hud_message'){
      const text=messageText.get(name);
      const role=/^gs_mission_(obj|fail|cue)_(\d+)$/.exec(name);
      const label=role?'Objective '+role[2]+' · '+(role[1]==='cue'?'Radio caption':role[1]==='fail'?'Rescue failure':'HUD message'):'HUD message';
      return text?{dependency,label,status:'presentInAuthoringSource',detail:text+' (Message source only)'}:
        {dependency,label,...review('Check the message for '+name+'. The script needs one matching HUD entry before compilation.')};
    }
    if(nativeSquads&&dependency.startsWith('ai_encounter:')){
      const ref=dependency.slice('ai_encounter:'.length).split(':')[0],parts=ref.split('/');
      // Resolve the parent first. A unique squad cannot disambiguate two identically named encounters.
      const parents=nativeSquads.filter(row=>referenceMatches(row.encounterName,parts[0]));
      const owner=scenario?.missionSource?.encounters.filter(row=>row.name.toLowerCase()===parts[0].toLowerCase());
      const controlled=missions.some(beat=>(beat.trigger==='escort'||beat.trigger==='encounterCleared')&&beat.encounterName.split('/')[0]===parts[0]);
      if(controlled&&scenario){
        const label='Mission group · '+ref;
        if(!owner)return {dependency,label,...review(scenario.missionSourceIssue||'Read this scenario to check who starts the group.')};
        if(owner.length!==1)return {dependency,label,status:'absentInNativeSource',detail:'Choose one uniquely named encounter for this objective.'};
        if(owner[0].initiallyCreated)return {dependency,label,status:'absentInNativeSource',detail:'Turn off automatic creation so the objective can start this group.'};
        if(scenario.protectedSquadEncounters?.includes(parts[0].toLowerCase()))
          return {dependency,label,status:'absentInNativeSource',detail:'Another controller starts this group. Use a separate encounter for the mission.'};
      }
      const present=parts.length<=2&&parts.every(Boolean)&&new Set(parents.map(row=>row.encounter)).size===1&&parents.every(row=>row.encounterName===parts[0])&&
        (parts.length===1||uniqueReference(parents.map(row=>row.name),parts[1]));
      return {dependency,status:present?'presentInNativeSource' as const:'absentInNativeSource' as const,detail:present?'Encounter/squad read from current native scenario source. Source activation, compilation and gameplay are separate gates.':'Native encounter/squad is missing or ambiguous. Use the existing native encounter editor, then read source again.'};
    }
    if(!inspection) return {dependency,status:'notInspectable' as const,detail:'No imported source map; requires an editable scenario tag.'};
    if(dependency.startsWith('ai_encounter:')) {
      const full=dependency.slice('ai_encounter:'.length).split(':')[0];
      const [encounter,squad,...extras]=full.split('/');
      const matches=inspection.encounters.filter(entry=>referenceMatches(entry.name,encounter));
      const squads=matches.length===1&&squad?matches[0].squads.filter(name=>referenceMatches(name,squad)):[];
      const present=!!encounter&&extras.length===0&&matches.length===1&&matches[0].name===encounter&&(squad===undefined||(squads.length===1&&squads[0]===squad));
      return {dependency,status:present?'presentInImportedCache' as const:'absentInImportedCache' as const,
        detail:present?'Name found in imported cache index; editable scenario binding and compilation still required.':
          matches.length>1||squads.length>1?'This encounter or squad name is ambiguous. Choose a unique name in the editable scenario.':
          'Name not found in imported cache. Create or rename the encounter and squad in your editable scenario before compiling.'};
    }
    return {dependency,status:'notInspectable' as const,
      detail:'No native-source inventory is loaded for this reference. Read Recovered scenario areas in Mission director, or use the matching native camera/source editor.'};
  });
  return checks;
}

export interface HaloSourceDeclaration {kind:'script'|'global';type:string;name:string;start:number;end:number;headerEnd:number}
/** Bounded lossless source spans shared by campaign review and editing. */
export function haloSourceDeclarations(source:string,visitToken?:(start:number,end:number,token:string,head:boolean)=>void):HaloSourceDeclaration[]{
 let head=false;
 if(new TextEncoder().encode(source).length>256*1024)throw Error('Mission composition supports at most256KiB of original source. Use the manual source editor.');
 const rows:HaloSourceDeclaration[]=[];let depth=0,start=0,at=0,header:{text:string;end:number;quoted?:boolean}[]=[];
 while(at<source.length){
  const c=source[at];if(/\s|\uFEFF/.test(c)){at++;continue;}
  if(c===';'){
   if(source[at+1]==='*'){let comments=1;at+=2;while(at<source.length&&comments){if(source.slice(at,at+2)===';*'){comments++;at+=2;}else if(source.slice(at,at+2)==='*;'){comments--;at+=2;}else at++;}if(comments)throw Error('Unclosed native source block comment.');}
   else{while(at<source.length&&source[at]!=='\n')at++;}continue;
  }
  if(c==='('){head=true;if(!depth){start=at;header=[];}if(++depth>128)throw Error('Native source nesting exceeds the composition limit.');at++;continue;}
  if(c===')'){
   head=false;if(!depth)throw Error('Unbalanced native source parentheses.');at++;if(--depth)continue;
   const kind=header[0]?.text,type=header[1]?.text,nameIndex=kind==='script'&&type==='static'?3:2,name=header[nameIndex];
   if(!['script','global'].includes(kind)||!name||name.quoted||!/^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(name.text)||!type||header.slice(0,nameIndex).some(t=>t.quoted))throw Error('Unsupported source declaration. Preserve it through the manual source editor.');
   rows.push({kind:kind as 'script'|'global',type,name:name.text,start,end:at,headerEnd:name.end});if(rows.length>2048)throw Error('Native source declaration limit exceeded.');continue;
  }
  if(c==='"'){head=false;const begin=at++;let closed=false;while(at<source.length){if(source[at]==='\\'){at+=2;continue;}if(source[at++]==='"'){closed=true;break;}}if(!closed)throw Error('Unclosed native source string.');if(!depth)throw Error('Unexpected text outside native source declarations.');if(depth===1&&header.length<4)header.push({text:source.slice(begin,at),end:at,quoted:true});continue;}
  const begin=at;while(at<source.length&&!/[\s();"\uFEFF]/.test(source[at]))at++;if(at===begin)throw Error('Unsupported native source text.');if(!depth)throw Error('Unexpected text outside native source declarations.');visitToken?.(begin,at,source.slice(begin,at),head);head=false;if(depth===1&&header.length<4)header.push({text:source.slice(begin,at),end:at});
 }
 if(depth)throw Error('Unbalanced native source parentheses.');return rows;
}
