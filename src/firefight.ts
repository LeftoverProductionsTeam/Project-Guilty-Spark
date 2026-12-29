import type { Vec3 } from './types';
export function isSoloSurvivalMode(mode: string | undefined): boolean {
  return mode === 'firefight' || mode === 'zombie';
}

export interface EnemyType {
  id: string;
  name: string;
  actorVariantPath: string;
  points: number;
}
export interface SpawnZone {
  id: string;
  position: Vec3;
  radius: number;
  enabled: boolean;
  facingDegrees?: number;
}
export interface WorkshopZones {ids:string[];waves:string[]}

/** Match native_group_grid's automatic placement before adding any enabled zones. */
export function nativeZoneAssignments(config:FirefightConfig){
  const active=config.spawnZones.filter(z=>z.enabled);
  return config.waves.map((wave,w)=>wave.groups.map((group,g)=>
    group.spawnZoneId??active[(w+g)%active.length]?.id));
}

export function transformWorkshopZones(config:FirefightConfig,selection:WorkshopZones,
  plan:{point:(p:Vec3)=>Vec3;scale:number;turn:number},copy:boolean):FirefightConfig{
  const ids=new Set(selection.ids),waves=new Set(copy?selection.waves:[]);
  if(!ids.size)return config;
  if(copy&&config.spawnZones.length+ids.size>64)throw Error('Copy fewer zones. A survival plan supports 64.');
  const selected=config.spawnZones.filter(z=>ids.has(z.id));
  if(selected.length!==ids.size||ids.size!==selection.ids.length)throw Error('The zones changed. Select them again.');
  const assignments=nativeZoneAssignments(config);
  const routed=new Set<string>();
  for(const id of waves){
    const w=config.waves.findIndex(wave=>wave.id===id);
    const matches=assignments[w]?.filter(zone=>zone&&ids.has(zone));
    if(!matches?.length)throw Error('A wave no longer uses the selected zones. Review its groups.');
    for(const zone of matches)if(zone)routed.add(zone);
  }
  const changed=new Map<string,SpawnZone>();
  for(const zone of selected){
    const position=plan.point(zone.position),radius=zone.radius*plan.scale;
    if(position.some(n=>!Number.isFinite(n)||Math.abs(n)>1500)||!Number.isFinite(radius)||radius<0||radius>10000)
      throw Error('Move the enemy zones closer or reduce the room size.');
    const angle=zone.facingDegrees==null?undefined:zone.facingDegrees+plan.turn;
    const facingDegrees=angle==null?undefined:((angle+540)%360+360)%360-180;
    changed.set(zone.id,{...zone,position,radius,facingDegrees,
      ...(copy?{id:crypto.randomUUID(),enabled:routed.has(zone.id)&&zone.enabled}:{})});
  }
  const spawnZones=copy?[...config.spawnZones,...changed.values()]:config.spawnZones.map(z=>changed.get(z.id)??z);
  if(!routed.size)return {...config,spawnZones};
  const after=nativeZoneAssignments({...config,spawnZones});
  return {...config,spawnZones,waves:config.waves.map((wave,w)=>({...wave,groups:wave.groups.map((group,g)=>{
    const before=assignments[w][g];
    if(!before)return group;
    const destination=waves.has(wave.id)?changed.get(before):undefined;
    if(destination&&!destination.enabled)throw Error('Enable the selected spawn zone before routing a wave to it.');
    // Keep automatic groups automatic unless the new zone count changes their native location.
    return destination||before!==after[w][g]?{...group,spawnZoneId:destination?.id??before}:group;
  })}))};
}

export interface WaveDefinition {
  id: string;
  name: string;
  boss: boolean;
  scoreMultiplierMilli: number;
  timeLimitMs?: number;
  breakAfterMs?: number;
  resetLoadout?: boolean;
  hudMessage?: string;
  groups: { enemyId: string; count: number; faction?: 'human'|'covenant'|'flood'; spawnZoneId?: string | null }[];
}
export interface NativePlayerProfile {
  primaryWeapon:string; primaryLoaded:number; primaryReserved:number;
  secondaryWeapon:string|null; secondaryLoaded:number; secondaryReserved:number;
  health:number; shields:number; fragmentationGrenades:number; plasmaGrenades:number;
}
export const defaultNativePlayerProfile=():NativePlayerProfile=>({primaryWeapon:'weapons/pistol/pistol',primaryLoaded:12,primaryReserved:60,
  secondaryWeapon:null,secondaryLoaded:0,secondaryReserved:0,health:1,shields:1,fragmentationGrenades:2,plasmaGrenades:0});
export interface FirefightConfig {
  schemaVersion: number;
  title: string;
  sourceSha256: string | null;
  seed: number;
  playerCount: number;
  teamLives: number;
  allowRevives: boolean;
  /** Total rounds, including all sets. Existing plans use a single set. */
  rounds: number;
  setCount?: number;
  endless: boolean;
  preparationMs: number;
  countdownMs: number;
  intermissionMs: number;
  spawnIntervalMs: number;
  spawnTimeoutMs: number;
  stuckTimeoutMs: number;
  maxSpawnAttempts: number;
  maxAlive: number;
  maxTotalPerWave: number;
  difficultyStepPercent: number;
  extraPlayerCountPercent: number;
  enemies: EnemyType[];
  spawnZones: SpawnZone[];
  waves: WaveDefinition[];
  startingEquipment: string[];
  replenishAmmoEachWave: boolean;
  supplyDropTags: string[];
  nativePlayerProfile?: NativePlayerProfile;
  nativeHudMessages?: boolean;
  hudReady?: string;
  hudVictory?: string;
  showVictoryScore?: boolean;
  hudDefeated?: string;
  hudTimedOut?: string;
}
/** Match spark-core's wave ticket allocation. Scaling rounds each group up,
 * reserving at least one ticket for every subsequent group. */
export function wavePopulation(config:FirefightConfig,wave:WaveDefinition,round:number){
  const scale=100+config.difficultyStepPercent*(round-1);
  const players=100+config.extraPlayerCountPercent*(config.playerCount-1);
  let budget=config.maxTotalPerWave,base=0,requested=0,total=0;
  for(const [i,group] of wave.groups.entries()){
    const scaled=Math.ceil(group.count*scale*players/10000);
    const count=Math.max(1,Math.min(scaled,budget-(wave.groups.length-i-1)));
    base+=group.count;requested+=scaled;total+=count;budget-=count;
  }
  return {base,total,requested};
}

/** Native scripts address waves by position. Keep the selected encounter when
 * the timeline changes, including disabled rules that can be enabled later. */
export function editWaveTimeline(project:import('./types').Project, next:FirefightConfig) {
  const before=project.firefight?.waves, doc=project.quickForge, logic=doc?.logic;
  const updated={...project,firefight:next};
  if(project.firefight&&next.rounds<project.firefight.rounds){
    for(const rule of logic?.rules??[])if(rule.enabled&&rule.event.kind==='waveCleared'&&(rule.event.round??1)>next.rounds)
      throw Error('Move “'+rule.name+'” from round '+rule.event.round+' to an earlier round before reducing the count.');
  }
  if(!before || !doc || !logic || !logic.rules.some(rule=>rule.event.kind==='waveCleared') ||
    (before.length===next.waves.length && before.every((wave,i)=>wave.id===next.waves[i].id)))return updated;
  const positions=new Map(next.waves.map((wave,i)=>[wave.id,i+1]));
  if(positions.size!==next.waves.length || new Set(before.map(w=>w.id)).size!==before.length)
    throw Error('Two waves have the same identity. Restore the previous round before rearranging it.');
  let changed=false;
  const rules=logic.rules.map(rule=>{
    if(rule.event.kind!=='waveCleared')return rule;
    const previous=before[rule.event.wave-1];
    const wave=previous && positions.get(previous.id);
    if(!wave){
      if(!previous&&rule.event.wave>next.waves.length)return rule;
      throw Error('In Logic / Events, reassign or remove “'+rule.name+'” before changing wave '+rule.event.wave+'.');
    }
    if(wave===rule.event.wave)return rule;
    if(logic.manualSource!=null)throw Error('Restore generated Logic / Events before moving a wave used by “'+rule.name+'”.');
    if(wave>32)throw Error('“'+rule.name+'” needs a wave in the first 32. Move it earlier or change its trigger in Logic / Events.');
    changed=true;
    return {...rule,event:{...rule.event,wave}};
  });
  if(!changed)return updated;
  const quickForge={...doc,logic:{...logic,rules}};
  return {...updated,quickForge};
}

export function resizeFirefightWaves(config:FirefightConfig,count:number):FirefightConfig{
  if(!Number.isInteger(count)||count<1||count>64)throw Error('Choose 1–64 waves per round.');
  const waves=config.waves.slice(0,count);
  while(waves.length<count){
    const last=waves.at(-1);
    const groups=last?.groups.length?last.groups.map(group=>({...group})):
      config.enemies.length?[{enemyId:config.enemies[0].id,count:Math.min(6,config.maxTotalPerWave,config.maxAlive)}]:[];
    waves.push({id:crypto.randomUUID(),name:'Wave '+(waves.length+1),boss:false,scoreMultiplierMilli:1000,groups});
  }
  return {...config,waves};
}

export interface NativeFirefightHudMessage {name:string;text:string}
/** Standard HMT source for the opt-in fresh-scenario controller, not engine HUD RPC. */
export const hudDefaults={
  hudReady: 'Firefight: prepare for combat. One life.',
  hudVictory: 'Victory! Pause menu: restart to replay, or quit to leave.',
  hudDefeated: 'Defeat. Pause menu: restart to replay, or quit to leave.',
  hudTimedOut: 'Wave timed out. Pause to restart.',
};
function hudText(value:string|undefined, fallback:string){
  const text=value?.trim()||fallback;
  if(text.length>100||/[^ -~]|[%=]/.test(text))throw Error('HUD messages need up to 100 printable English characters without % or =');
  return text;
}
export function nativeFirefightHudMessages(config:FirefightConfig):NativeFirefightHudMessage[] {
  if(config.nativeHudMessages!==true)return [];
  if(!Number.isSafeInteger(config.rounds)||config.rounds<1||config.rounds>32||!config.waves.length||config.waves.length>32)
    throw Error('Native HUD messages require 1–32 finite rounds and waves.');
  const messages:NativeFirefightHudMessage[]=[
    {name:'gs_ff_ready',text:hudText(config.hudReady,hudDefaults.hudReady)},
    {name:'gs_ff_victory',text:hudText(config.hudVictory,hudDefaults.hudVictory)},
    {name:'gs_ff_no_player',text:'Round stopped: no living player. Pause to restart or quit.'},
    {name:'gs_ff_spawn_failed',text:'Round stopped: enemy wave not ready. Pause to restart or quit.'},
    {name:'gs_ff_defeated',text:hudText(config.hudDefeated,hudDefaults.hudDefeated)},
    {name:'gs_ff_timed_out',text:hudText(config.hudTimedOut,hudDefaults.hudTimedOut)},
  ];
  const enemies=new Map(config.enemies.map(enemy=>[enemy.id,enemy]));
  const scores=new Set<number>([0]);let score=0;
  for(let r=0;r<config.rounds;r++){
    messages.push({name:'gs_ff_round_'+(r+1),text:'Round '+(r+1)+' of '+config.rounds});
    for(let w=0;w<config.waves.length;w++){
      const wave=config.waves[w];let count=0,points=0;
      if(!Number.isSafeInteger(wave.scoreMultiplierMilli)||wave.scoreMultiplierMilli<1||wave.scoreMultiplierMilli>10000)throw Error('Native HUD score multiplier is invalid.');
      for(const group of wave.groups){const enemy=enemies.get(group.enemyId);
        if(!enemy||!Number.isSafeInteger(group.count)||group.count<1||group.count>32||!Number.isSafeInteger(enemy.points)||enemy.points<0||enemy.points>100000)throw Error('Native HUD needs valid finite actor counts and point values.');
        count+=group.count;points+=Math.floor(group.count*enemy.points*wave.scoreMultiplierMilli/1000);
      }
      if(r===0)messages.push({name:'gs_ff_wave_'+(w+1),text:hudText(wave.hudMessage,'Wave '+(w+1)+' of '+config.waves.length+': eliminate '+count+' hostiles.')});
      score+=points;if(!Number.isSafeInteger(score)||score>2147483647)throw Error('Native HUD score exceeds Halo long range.');scores.add(score);
    }
  }
  if(config.showVictoryScore){
    const victory=hudText(config.hudVictory,'Victory!');
    const text=victory+' Team score: '+score;
    if(text.length>100)throw Error('Shorten the victory message by '+(text.length-100)+' characters to fit the team score.');
    messages.push({name:'gs_ff_victory_score',text});
  }
  for(const value of scores)messages.push({name:'gs_ff_score_'+value,text:'Team wave-clear score: '+value});
  if(messages.length>1024||messages.reduce((sum,message)=>sum+(message.text.length+1)*2,0)>65536)
    throw Error('Native HUD messages exceed the standard tag limits. Reduce finite rounds/waves or leave HUD generation off; the rules were retained.');
  return messages;
}
/** Generated plain text uses one native text panel per message. Match the
 * tag writer's UTF-16 and name checks even when two scripts share the tag. */
export function validateScenarioHud(messages:readonly NativeFirefightHudMessage[]) {
  const names=new Set<string>();
  let units=0;
  for(const {name,text} of messages){
    const key=name.toLowerCase();
    if(!/^[a-z0-9_]{1,31}$/i.test(name)||names.has(key))
      throw Error('Each HUD message needs a unique name. Check '+name+'.');
    if(!text||text.length>254||/[%\x00-\x1f\x7f-\x9f]/.test(text)||/[\ud800-\udfff]/u.test(text))
      throw Error('Check '+name+'. Use 1–254 characters without percent signs, broken characters or control codes.');
    units+=text.length+1;
    names.add(key);
  }
  if(names.size>1024||units*2>65536)
    throw Error('The combined HUD exceeds Halo’s message limit. Shorten the messages or reduce the number of objectives or waves.');
}

export function nativeFirefightHudSource(messages:NativeFirefightHudMessage[]):Uint8Array {
  validateScenarioHud(messages);
  const text=messages.map(message=>message.name+'='+message.text+'\r\n').join('');
  const bytes=new Uint8Array(2+text.length*2);bytes[0]=255;bytes[1]=254;
  const view=new DataView(bytes.buffer);for(let i=0;i<text.length;i++)view.setUint16(2+i*2,text.charCodeAt(i),true);
  return bytes;
}
export interface FirefightPreset {
  id: string;
  name: string;
  config: FirefightConfig | null;
  missingActorVariants: string[];
  detail: string;
}
export interface NativeEncounterCandidate {
  name:string;actorVariantPaths:string[];normalCount:number|null;insaneCount:number|null;startingLocations:number|null;notInitiallyCreated:boolean|null;issue:string|null;
}

/** Used by the Wave editor's cache binding and Creator Studio. An encounter
 * name alone cannot establish which enemies will appear. */
export function nativeGroupIssue(found: NativeEncounterCandidate, actorPath: string | undefined, count: number) {
  if (found.issue) return found.issue;
  if (found.notInitiallyCreated !== true) return 'Turn off automatic creation so this wave can start the encounter.';
  if (found.normalCount !== count || found.insaneCount !== count)
    return 'Set Normal and Insane counts to '+count+'. Found '+(found.normalCount??'unknown')+' and '+(found.insaneCount??'unknown')+'.';
  if (found.startingLocations == null || found.startingLocations < count)
    return 'Place at least '+count+' enemy starts. Found '+(found.startingLocations??'no confirmed starts')+'.';
  const key = (p:string) => p.replaceAll('\\','/').toLowerCase();
  if (!actorPath || found.actorVariantPaths.length !== 1 || key(found.actorVariantPaths[0]) !== key(actorPath))
    return 'Check the enemy assigned to every start. Found '+(found.actorVariantPaths.join(', ')||'no confirmed actor')+'.';
  return null;
}
export interface FirefightCatalog {
  sourceScenarioType?:number;
  encounters?:NativeEncounterCandidate[];
  enemies: EnemyType[];
  weapons?: string[];
  equipment?: string[];
  presets: FirefightPreset[];
  defaultConfig: FirefightConfig;
}
/** Explicit authoring reconciliation, not native conversion or tag extraction.
 * Keep authored IDs, scores, waves and zones. Every replacement must be selected
 * from this exact source catalog; source changes are never inferred from tag IDs. */
export function reconcileFirefightSource(
  config: FirefightConfig,
  catalog: FirefightCatalog,
  actors: Record<string,string> = {},
  weapons: Record<string,string> = {},
): FirefightConfig {
  const hash=catalog.defaultConfig.sourceSha256;
  if(!hash||!/^[0-9a-f]{64}$/i.test(hash))throw Error('The selected source has no verified map identity. Reopen its catalog.');
  const key=(path:string)=>path.replaceAll('\\','/').toLowerCase();
  const actorPaths=new Map(catalog.enemies.map(enemy=>[key(enemy.actorVariantPath),enemy.actorVariantPath]));
  const weaponPaths=new Map((catalog.weapons??[]).map(path=>[key(path),path]));
  const enemies=config.enemies.map(enemy=>{
    const path=actorPaths.get(key(actors[enemy.id]??enemy.actorVariantPath));
    if(!path)throw Error(`Choose a replacement in the selected source for ${enemy.name}. Its original definition was retained.`);
    return {...enemy,actorVariantPath:path};
  });
  const weapon=(path:string)=>{
    const replacement=weaponPaths.get(key(weapons[key(path)]??path));
    if(!replacement)throw Error(`Choose a starting weapon from the selected source for ${path}. The loadout was retained.`);
    return replacement;
  };
  const profile=config.nativePlayerProfile;
  return {...config,sourceSha256:hash,enemies,...(profile?{nativePlayerProfile:{...profile,
    primaryWeapon:weapon(profile.primaryWeapon),secondaryWeapon:profile.secondaryWeapon?weapon(profile.secondaryWeapon):null}}:{})};
}
export interface FirefightValidation {
  valid: boolean;
  sourceMatches: boolean;
  missingActorVariants: string[];
  missingEquipment: string[];
  runtimeIntegrated: false;
  diagnostics: string[];
}
export interface FirefightSimulation {
  schemaVersion: number;
  scope: 'authoringSimulationOnly';
  runtimeIntegrated: false;
  gameplayVerified: false;
  configSha256: string;
  state: {
    phase: string;
    elapsedMs: number;
    waveNumber: number;
    roundNumber: number;
    kills: number;
    score: number;
    teamLives: number;
    reason: string | null;
  };
  events: { atMs: number; kind: string; detail: string }[];
  diagnostics: string[];
}

// Only encounter data travels between maps. Zone numbers are prompts, never coordinates.
export interface EncounterPreset {
  name:string;
  waves:WaveDefinition[];
  enemies:EnemyType[];
  zones:{id:string;number:number}[];
}
export function encounterPreset(config:FirefightConfig, name:string, waveId='',rememberAutomatic=false):EncounterPreset {
  const assignments=rememberAutomatic?nativeZoneAssignments(config):undefined;
  const waves=config.waves.flatMap((wave,w)=>{
    if(waveId&&wave.id!==waveId)return [];
    if(!assignments)return [wave];
    return [{...wave,groups:wave.groups.map((group,g)=>{
      const spawnZoneId=assignments[w][g];
      if(!spawnZoneId)throw Error('Enable a zone to remember automatic spawn locations.');
      return {...group,spawnZoneId};
    })}];
  });
  const groups=waves.flatMap(w=>w.groups);
  const enemies=config.enemies.filter(e=>groups.some(g=>g.enemyId===e.id));
  const zones=config.spawnZones.map((z,i)=>({id:z.id,number:i+1})).filter(z=>groups.some(g=>g.spawnZoneId===z.id));
  if(!name.trim()||name.trim().length>80)throw Error('Enter a preset name up to 80 characters.');
  if(!waves.length||waves.some(w=>!w.groups.length||!w.name.trim()))throw Error('Give each wave a name and at least one enemy group.');
  if(groups.some(g=>!enemies.some(e=>e.id===g.enemyId)||g.spawnZoneId&&!zones.some(z=>z.id===g.spawnZoneId)))
    throw Error('Choose an enemy and a valid spawn area for each group.');
  return structuredClone({name:name.trim(),waves,enemies,zones});
}

export const actorKey=(path:string)=>path.replaceAll('\\','/').toLowerCase();
function destinationZone(id:string|null|undefined,zones:ReadonlyMap<string,string>,available:SpawnZone[]){
  if(!id)return undefined;
  const target=zones.get(id);
  if(!available.some(z=>z.enabled&&z.id===target))throw Error('Choose a destination for each spawn zone.');
  return target;
}

/** Reuse the receiving level's spatial layout without changing the imported wave identities. */
export function useMapSpawnZones(plan:FirefightConfig,spawnZones:SpawnZone[],zones:ReadonlyMap<string,string>){
  if(!spawnZones.some(z=>z.enabled))throw Error('Enable a map zone or use the imported positions.');
  return {...plan,spawnZones,waves:plan.waves.map(wave=>({...wave,groups:wave.groups.map(group=>
    group.spawnZoneId?{...group,spawnZoneId:destinationZone(group.spawnZoneId,zones,spawnZones)}:group)}))};
}

export function applyEncounter(config:FirefightConfig,preset:EncounterPreset,available:EnemyType[],
  actors:Map<string,string>,zones:Map<string,string>,placement:boolean|{waveId:string;replace:boolean}):FirefightConfig {
  const enemies=[...config.enemies],ids=new Map<string,string>();
  if(!preset.waves.length)throw Error('Choose a preset with at least one wave.');
  const index=typeof placement==='boolean'?-1:config.waves.findIndex(w=>w.id===placement.waveId);
  if(typeof placement!=='boolean'&&index<0)throw Error('The destination wave changed. Select a wave again.');
  const kept=placement===false?0:config.waves.length-(typeof placement!=='boolean'&&placement.replace?1:0);
  if(preset.waves.length+kept>64)throw Error('A round can have up to 64 waves. Remove waves or replace the round.');
  for(const original of preset.enemies){
    const path=actors.get(original.id)??actorKey(original.actorVariantPath);
    const match=available.find(e=>actorKey(e.actorVariantPath)===path);
    if(!match)throw Error('Choose a replacement for '+original.name+'.');
    let enemy=enemies.find(e=>actorKey(e.actorVariantPath)===path&&e.points===original.points);
    if(!enemy){
      if(enemies.length>=64)throw Error('Remove an unused enemy type to stay within 64 types.');
      enemy={...match,id:crypto.randomUUID(),points:original.points};
      enemies.push(enemy);
    }
    ids.set(original.id,enemy.id);
  }
  if(!config.spawnZones.some(z=>z.enabled))throw Error('Enable a spawn zone before placing these waves.');
  const waves:WaveDefinition[]=preset.waves.map(w=>{
    const count=w.groups.reduce((sum,g)=>sum+g.count,0);
    if(count>config.maxTotalPerWave)throw Error('Raise Wave enemy limit to at least '+count+' for '+w.name+'.');
    return {...w,id:crypto.randomUUID(),groups:w.groups.map(g=>{
      const enemyId=ids.get(g.enemyId);
      if(!enemyId)throw Error('Save the preset again with a valid enemy for each group.');
      const spawnZoneId=destinationZone(g.spawnZoneId,zones,config.spawnZones);
      return {...g,enemyId,spawnZoneId};
    })};
  });
  if(typeof placement==='boolean')return {...config,enemies,waves:placement?[...config.waves,...waves]:waves};
  // The original wave's clear event belongs to the end of its replacement sequence.
  if(placement.replace)waves[waves.length-1].id=config.waves[index].id;
  const tail=index+(placement.replace?1:0);
  const ordered=[...config.waves.slice(0,index),...waves,...config.waves.slice(tail)];
  const before=nativeZoneAssignments(config),after=nativeZoneAssignments({...config,waves:ordered});
  for(let old=tail;old<config.waves.length;old++){
    const next=index+waves.length+old-tail;
    const current=config.waves[old];
    ordered[next]={...current,groups:current.groups.map((group,g)=>
      before[old][g]===after[next][g]?group:{...group,spawnZoneId:before[old][g]})};
  }
  return {...config,enemies,waves:ordered};
}
