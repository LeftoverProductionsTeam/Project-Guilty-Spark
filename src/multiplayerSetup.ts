/** Safe Halo 1 multiplayer planning with verifiable local-map evidence.
 * Native Halo gametypes are binary assets. Editing settings here NEVER writes
 * blam.lst, starts a server, publishes a map, or synchronizes AI.
 */
import type { CreatorStudioDocument, GameTypeDesign, ServerPlan } from './creatorStudio';
import type { EngineBuildTarget, RuntimeInventory } from './types';
import type { QuickForgeDocument } from './forge';
import { downloadLocalText } from './exportHelpers.ts';
import { CE_MATCH_OPTIONS, matchOptionsIssue } from './ceMatchOptions.ts';

export const HALO_CE_STOCK_VARIANTS = [
  'slayer', 'team slayer', 'ctf', 'assault', 'oddball', 'team oddball',
  'juggernaut', 'king', 'crazy king', 'race', 'team race',
  'classic_rockets', 'classic_snipers',
] as const;
export const HALO_CE_BASE_FAMILIES = ['slayer','ctf','oddball','king','race','juggernaut','assault'] as const;
export type BaseFamily = typeof HALO_CE_BASE_FAMILIES[number];
export type LocalMapProof = { map: string; sha256: string; cacheVersion: number; relativePath: string };
export type SessionFinding = { severity: 'blocker'|'warning'|'info'; code: string; message: string };
export type SessionReadiness = { verifiedMaps: LocalMapProof[]; findings: SessionFinding[]; canExportReviewConfig: boolean; readyForManualLocalTest: boolean };
const token = /^[A-Za-z0-9_-]{1,64}$/;
const safeGameName = /^[A-Za-z0-9_ -]{1,64}$/;
const validEvidence = (text:string) => typeof text==='string' && text.length<=180 && !/[\x00-\x1f\x7f<>]/.test(text);
const builtIn = new Set<string>(HALO_CE_STOCK_VARIANTS);
const lower = (s:string) => s.trim().toLowerCase();
export function stockVariant(name:string):boolean {return builtIn.has(lower(name));}

export function defaultGameTypeDesign(id:string, name='My custom Slayer', baseVariant:BaseFamily='slayer'):GameTypeDesign {
  return {id,name,baseVariant,teamPlay:false,scoreLimit:25,timeLimitMinutes:15,respawnSeconds:5,
    friendlyFire:false,startingEquipment:'mapDefault',specialRules:'standard',
    nativeStatus:'draft',nativeEvidence:'',notes:''};
}
export function gameTypeValidation(gameTypes:GameTypeDesign[]|undefined):string[] {
  if(gameTypes===undefined)return [];
  if(!Array.isArray(gameTypes)||gameTypes.length>64)return ['Game type collection exceeds 64 entries'];
  const ids=new Set<string>(), names=new Set<string>(), problems:string[]=[];
  for(const t of gameTypes) {
    if(!t||typeof t!=='object'){problems.push('Invalid game type record');continue;}
    if(typeof t.id!=='string'||!token.test(t.id)||ids.has(t.id))problems.push('Invalid or duplicate game type ID');
    else ids.add(t.id);
    if(typeof t.name!=='string'||!safeGameName.test(t.name)||!t.name.trim()||names.has(lower(t.name)))problems.push('Invalid or duplicate game type name');
    else names.add(lower(t.name));
    if(!HALO_CE_BASE_FAMILIES.includes(t.baseVariant)) problems.push(`Unknown base family for ${t.name}`);
    if(typeof t.teamPlay!=='boolean'||typeof t.friendlyFire!=='boolean')problems.push(`Invalid boolean game rules for ${t.name}`);
    if(!Number.isInteger(t.scoreLimit)||t.scoreLimit<0||t.scoreLimit>1000 || !Number.isInteger(t.timeLimitMinutes)||t.timeLimitMinutes<0||t.timeLimitMinutes>180 || !Number.isInteger(t.respawnSeconds)||t.respawnSeconds<0||t.respawnSeconds>120)
      problems.push(`Out-of-range score, time, or respawn for ${t.name}`);
    if(!['mapDefault','rockets','snipers','custom'].includes(t.startingEquipment)) problems.push(`Unsupported equipment intent for ${t.name}`);
    const issue=matchOptionsIssue(t);
    if(issue)problems.push(issue);
    if(!['standard','infectionConcept','firefightConcept'].includes(t.specialRules))problems.push(`Unsupported special rule intent for ${t.name}`);
    if(!['draft','userConfirmedInGame'].includes(t.nativeStatus) || !validEvidence(t.nativeEvidence) || (typeof t.notes!=='string'||t.notes.length>1000||/[\x00-\x1f\x7f]/.test(t.notes)))problems.push(`Unsafe game type metadata for ${t.name}`);
    if(t.nativeStatus==='userConfirmedInGame' && (typeof t.nativeEvidence!=='string' || !t.nativeEvidence.trim()))problems.push(`Provide a non-secret local savegame reference for ${t.name} before confirming`);
  }
  return problems;
}
type LocalCeTarget=Pick<EngineBuildTarget,'runtimeId'|'builder'|'openSauce'>|undefined;
function localCeTarget(target:LocalCeTarget, fallback?:QuickForgeDocument['runtimeId']):boolean {
  if(target&&(target.builder!=='invader-ce'||target.openSauce))return false;
  const runtime=target?.runtimeId??fallback;
  return runtime==='haloCustomEdition'||runtime==='chupathingyCe';
}

/** Campaign pairs use the compiled mission directly. Native imports and other solo modes
 * have separate launch paths and must never inherit this option. */
export function localCeCampaign(
  target:LocalCeTarget,
  forge:Pick<QuickForgeDocument,'runtimeId'|'gameMode'|'native'>|null|undefined,
):boolean {
  return forge?.gameMode==='campaign'&&!forge.native&&localCeTarget(target,forge.runtimeId);
}

/** The scenario comes from the inspection or library, never from the map name. */
export function localCeMultiplayer(
  target:LocalCeTarget,
  forge:Pick<QuickForgeDocument,'runtimeId'|'gameMode'>|null|undefined,
  sourceVersion?:number, sourceScenario?:number|null,
):boolean {
  if(!forge&&!target)return sourceVersion===609&&sourceScenario===1;
  if(!localCeTarget(target,forge?.runtimeId))return false;
  return forge?['slayer','teamSlayer','ctf','king','oddball','race'].includes(forge.gameMode):
    sourceVersion===609&&sourceScenario===1;
}

export const privateMatchModes=[
  ['slayer','Slayer'],['team_slayer','Team Slayer'],['ctf','Capture the Flag'],
  ['king','King of the Hill'],['oddball','Oddball'],['race','Race'],
] as const;

export function localGameTypeIssue(server:ServerPlan|undefined,id:string):string {
  if(!id)return '';
  const matches=server?.gameTypes?.filter(game=>game.id===id);
  if(matches?.length!==1)return 'The selected game type is missing or duplicated. Choose another game type or the map default.';
  const rules=forerunnerGameType(matches[0],server?.runtime);
  return 'error' in rules?rules.error:'';
}

/** Forerunner 56a3a96e65 server/src/server_config.c. Separate from CE savegames and init.txt. */
type GameTypeFile = {stem:string;text:string};
export function forerunnerGameType(game:GameTypeDesign, runtime:ServerPlan['runtime']='haloCustomEdition'):{error:string}|GameTypeFile {
  if(runtime!=='haloCustomEdition')return {error:'Choose Halo Custom Edition as the target for these CE rules.'};
  const [error]=gameTypeValidation([game]);
  if(error)return {error};
  if(game.specialRules!=='standard')return {error:'Choose stock-mode rules for a Forerunner game type.'};
  const issue=matchOptionsIssue(game,true);
  if(issue)return {error:issue};
  if(game.name.length>11||game.name!==game.name.trim()||!/[A-Za-z0-9]/.test(game.name))
    return {error:'Use up to 11 characters with a letter or digit and no outer spaces.'};
  if(game.scoreLimit<1)return {error:'Forerunner requires a score goal of at least 1.'};
  const ctf=game.baseVariant==='ctf'||game.baseVariant==='assault';
  if(ctf&&!game.teamPlay)return {error:'Enable Teams for CTF or Assault.'};
  if(game.friendlyFire&&!game.teamPlay)return {error:'Enable Teams or turn off Friendly fire for a free-for-all match.'};

  const family=game.baseVariant==='juggernaut'?'oddball':game.baseVariant;
  const base=ctf?'ctf':(game.teamPlay?'team_':'')+family;
  const lines=[
    `base = "${base}"`, `name = "${game.name}"`,
    `score_limit = ${game.scoreLimit}`, `time_limit = ${game.timeLimitMinutes}`, `teams = ${game.teamPlay}`,
  ];
  const items=game.startingEquipment==='mapDefault'
    ? ['starting_equipment = "map"', 'loadout = "weapon_set"'] : ['loadout = "custom"'];
  if(game.startingEquipment==='rockets'||game.startingEquipment==='snipers')
    items.push(`primary_weapon = "${game.startingEquipment==='rockets'?'rocket_launcher':'sniper_rifle'}"`, 'secondary_weapon = "none"');
  const sections=new Map<string,string[]>([
    ['players',[`respawn_time = ${game.respawnSeconds}`]],
    ['team_play',[`friendly_fire = "${game.friendlyFire?'on':'off'}"`]],
    ['items',items],
  ]);
  function sectionFields(section:string){
    const fields=sections.get(section)??[];
    sections.set(section,fields);
    return fields;
  }
  for(const {key} of CE_MATCH_OPTIONS){
    if(!game.matchOptions||!Object.hasOwn(game.matchOptions,key))continue;
    const [section,field]=key.split('.');
    sectionFields(section).push(`${field} = ${JSON.stringify(game.matchOptions[key])}`);
  }
  if(game.baseVariant==='assault')sectionFields('ctf').unshift('assault = true');
  if(game.baseVariant==='juggernaut')sectionFields('oddball').unshift('ball_type = "juggernaut"');
  for(const [section,fields] of sections)lines.push('',`[${section}]`,...fields);
  // Prefix to avoid Windows device names and stock variants. Preserve distinguishing separators.
  const stem='gs_'+game.name.toLowerCase().replaceAll('_','_u').replaceAll(' ','_s');
  return {stem,text:lines.join('\n')+'\n'};
}

type GameTypePicker = {
  showSaveFilePicker?: (options:{
    suggestedName:string;
    types:{description:string;accept:Record<string,string[]>}[];
    excludeAcceptAllOption:boolean;
  })=>Promise<{
    name:string;
    getFile():Promise<Blob>;
    createWritable():Promise<Pick<FileSystemWritableFileStream,'write'|'close'|'abort'>>;
  }>;
};

/** WebView2 support varies. A browser download request has no completion receipt. */
export async function saveGameTypeFile(rules:GameTypeFile, host:GameTypePicker=window as GameTypePicker) {
  const schedule=rules.stem==='spark-coop';
  const filename=rules.stem+'.toml';
  if(!host.showSaveFilePicker){
    downloadLocalText(filename,rules.text,'application/toml');
    return 'requested';
  }
  let handle;
  try {
    handle=await host.showSaveFilePicker({
      suggestedName:filename,excludeAcceptAllOption:true,
      types:[{description:schedule?'Forerunner co-op schedule':'Forerunner game type',accept:{'application/toml':['.toml']}}],
    });
  } catch(error) {
    if(error instanceof DOMException&&error.name==='AbortError')return 'cancelled';
    throw error;
  }
  if(handle.name!==filename)throw new Error(`Keep the filename ${filename} so the host can find these rules.`);
  if((await handle.getFile()).size)throw new Error(schedule?'This file already contains data. Choose an empty folder for the new schedule.':'That file already contains data. Choose a fresh private folder or rename the game type.');
  const writer=await handle.createWritable();
  try {
    await writer.write(rules.text);
    await writer.close();
  } catch(error) {
    await writer.abort().catch(()=>{});
    throw error;
  }
  if(await (await handle.getFile()).text()!==rules.text)throw new Error('The saved rules differ from the preview. Check the file before hosting.');
  return 'saved';
}

/** Halo CE resolves a rotation by filename, so conflicting copies have no safe default. */
function ceInventory(inventory:RuntimeInventory|null|undefined) {
  const verified=new Map<string,LocalMapProof>();
  const rejected=new Set<string>(),conflicts=new Set<string>(),versions=new Map<string,number>();
  const entries=inventory?.runtimeId==='haloCustomEdition'&&Array.isArray(inventory.maps)?inventory.maps:[];
  for(const entry of entries){
    if(!entry||typeof entry.relativePath!=='string')continue;
    const path=entry.relativePath.replace(/\\/g,'/');
    const match=/^(?:maps\/)?([A-Za-z0-9_-]{1,64})\.map$/i.exec(path);
    if(!match)continue;
    const map=match[1],key=lower(map);
    if(entry.valid===true&&typeof entry.cacheVersion==='number')versions.set(key,entry.cacheVersion);
    const existing=verified.get(key);
    if(entry.valid!==true||entry.scenarioType!==1||entry.cacheVersion!==609||
        typeof entry.sha256!=='string'||!/^[a-f\d]{64}$/i.test(entry.sha256)){
      rejected.add(key);
      if(existing)conflicts.add(key);
      continue;
    }
    const sha256=entry.sha256.toLowerCase();
    if(rejected.has(key)||(existing&&existing.sha256!==sha256))conflicts.add(key);
    else if(!existing)verified.set(key,{map,sha256,cacheVersion:609,relativePath:path});
  }
  for(const key of conflicts)verified.delete(key);
  return {verified,conflicts,versions};
}
export function installedHaloCeMaps(inventory:RuntimeInventory|null|undefined):LocalMapProof[] {
  return [...ceInventory(inventory).verified.values()].sort((a,b)=>a.map.localeCompare(b.map));
}

/** Compare only the maps about to be shared with the creator's full scan. */
export function checkCeRotationFiles(server:ServerPlan,scan:RuntimeInventory,current:RuntimeInventory):void {
  if(!scan.registrationId||scan.registrationId!==current.registrationId||current.runtimeId!=='haloCustomEdition')
    throw new Error('The Halo CE installation changed. Scan installed CE maps again.');
  const before=ceInventory(scan).verified,now=ceInventory(current).verified;
  for(const {map} of server.rotation){
    const key=lower(map),prior=before.get(key),fresh=now.get(key);
    if(!prior||!fresh||prior.sha256!==fresh.sha256||prior.relativePath.toLowerCase()!==fresh.relativePath.toLowerCase())
      throw new Error("The map '"+map+"' changed or is unavailable. Scan installed CE maps and check your rotation again.");
  }
}

export function ceVariantIssue(name:string,custom:GameTypeDesign|undefined):SessionFinding|null {
  if(stockVariant(name))return custom?{severity:'blocker',code:'STOCK_NAME_CONFLICT',
    message:"'"+name+"' also names a built-in game type. Rename the custom design and select the version you want."}:null;
  if(!custom)return {severity:'blocker',code:'CUSTOM_VARIANT_UNREGISTERED',message:"Choose a built-in game type or create '"+name+"' in Game Type Workshop."};
  if(custom.specialRules!=='standard')return {severity:'blocker',code:'UNSUPPORTED_SCRIPTED_MODE',message:"Stock CE cannot run scripted AI or infection rules from '"+name+"' in init.txt."};
  if(custom.nativeStatus!=='userConfirmedInGame'||!validEvidence(custom.nativeEvidence)||!custom.nativeEvidence.trim())
    return {severity:'blocker',code:'NATIVE_VARIANT_NOT_SAVED',message:"Save '"+name+"' in Halo CE and confirm the name in Game Type Workshop."};
  return null;
}
/** Confirm intended rotation is possible to stage, NOT that actual gameplay works. */
export function analyzeHaloCeSession(server:ServerPlan,inventory:RuntimeInventory|null|undefined):SessionReadiness {
  const findings:SessionFinding[]=[];
  const add=(severity:SessionFinding['severity'],code:string,message:string)=>findings.push({severity,code,message});
  // Native IPC and imported project JSON are untrusted at the boundary.
  // Readiness must not contradict the stricter server-config exporter.
  if(!server || typeof server!=='object'){
    add('blocker','SERVER_INVALID','No valid server profile was supplied.');
    return {verifiedMaps:[],findings,canExportReviewConfig:false,readyForManualLocalTest:false};
  }
  if(typeof server.name!=='string'||!server.name.trim()||server.name.length>63||/[\x00-\x1f\x7f\"\\]/.test(server.name)||
      !Number.isInteger(server.maxPlayers)||server.maxPlayers<1||server.maxPlayers>16||typeof server.publicListing!=='boolean' ||
      !Array.isArray(server.rotation)||server.rotation.length>128)
    add('blocker','INVALID_SERVER_PROFILE','Server name, player count, visibility or rotation size is invalid.');
  if(!Array.isArray(server.rotation))return {verifiedMaps:[],findings,canExportReviewConfig:false,readyForManualLocalTest:false};
  const rotationIds=new Set<string>();
  for(const entry of server.rotation){
    if(!entry||typeof entry.id!=='string'||!token.test(entry.id)||rotationIds.has(entry.id))
      add('blocker','INVALID_ROTATION_ID','Rotation IDs must be unique safe tokens.');
    else rotationIds.add(entry.id);
  }
  const {verified:known,conflicts,versions}=ceInventory(inventory);
  const maps=[...known.values()].sort((a,b)=>a.map.localeCompare(b.map));
  const designs=new Map((Array.isArray(server.gameTypes)?server.gameTypes:[]).filter(t=>t&&typeof t.name==='string').map(t=>[lower(t.name),t]));
  if(server.runtime!=='haloCustomEdition')add('blocker','TARGET_UNSUPPORTED','The validated init.txt generator only supports stock Halo Custom Edition dedicated servers.');
  if(server.publicListing)add('warning','PUBLIC_LISTING','Public listing was enabled manually; review network, privacy and firewall settings outside Spark before use.');
  if(!server.rotation.length)add('blocker','EMPTY_ROTATION','Choose at least one multiplayer map and a game type.');
  if(!inventory)add('blocker','NO_LOCAL_SCAN','Choose Scan installed CE maps to check your rotation.');
  else if(inventory.runtimeId!=='haloCustomEdition'||typeof inventory.registrationId!=='string'||!inventory.registrationId.trim())
    add('blocker','INVENTORY_MISMATCH','Choose your Halo Custom Edition installation and scan its maps again.');
  for(let i=0;i<server.rotation.length;i++){
    const entry=server.rotation[i];
    if(typeof entry?.map!=='string'||!token.test(entry.map)||typeof entry.gameVariant!=='string'||!safeGameName.test(entry.gameVariant)||!entry.gameVariant.trim()){
      add('blocker','UNSAFE_ROTATION',`Match ${i+1} needs a map filename without spaces or .map, and a game type.`);
      continue;
    }
    const map=entry.map,key=lower(map),variant=entry.gameVariant.trim();
    if(inventory&&!known.has(key)){
      const version=versions.get(key);
      if(conflicts.has(key))add('blocker','AMBIGUOUS_MAP',`Different files share the map name '${map}'. Choose an installation with one copy and scan again.`);
      else if(version!==undefined&&version!==609)add('blocker','INCOMPATIBLE_CE_CACHE',`'${map}' is version ${version}. Choose a Custom Edition map (609).`);
      else add('blocker','MAP_NOT_VERIFIED',`Choose a multiplayer map from the scanned list. Spark could not verify '${map}'.`);
    }
    const issue=ceVariantIssue(variant,designs.get(lower(variant)));
    if(issue)findings.push(issue);
    else if(!stockVariant(variant))add('warning','NATIVE_VARIANT_USER_DECLARED',`Check that the host has your saved '${variant}' game type.`);
  }
  const validDesigns=gameTypeValidation(server.gameTypes);
  for(const error of validDesigns)add('blocker','INVALID_DESIGN',error);
  const hasBlocker=findings.some(f=>f.severity==='blocker');
  return {verifiedMaps:maps,findings,canExportReviewConfig:!hasBlocker,
    readyForManualLocalTest:!hasBlocker};
}
/** Keep stock map entries independent when an older design has a built-in name. */
export function renamedCeRotation(server:ServerPlan,id:string,name:string):ServerPlan['rotation'] {
  const current=server.gameTypes?.find(game=>game.id===id)?.name;
  if(!current||stockVariant(current))return server.rotation;
  return server.rotation.map(row=>lower(row.gameVariant)===lower(current)?{...row,gameVariant:name}:row);
}

/** Only share the game rules. Save references and personal notes stay in the project. */
export function sharedCeDesigns(gameTypes:ServerPlan['gameTypes']) {
  return (gameTypes??[]).map(game=>({
    id:game.id,name:game.name,baseVariant:game.baseVariant,teamPlay:game.teamPlay,
    scoreLimit:game.scoreLimit,timeLimitMinutes:game.timeLimitMinutes,respawnSeconds:game.respawnSeconds,
    friendlyFire:game.friendlyFire,startingEquipment:game.startingEquipment,
    matchOptions:matchOptionsIssue(game)?undefined:game.matchOptions,
    specialRules:game.specialRules,nativeStatus:game.nativeStatus,
    nativeEvidence:game.nativeEvidence?'[local declaration omitted]':''
  }));
}
/** Sanitized portable plan: no passwords, absolute paths, native files or changes. */
export function exportSessionHandoff(studio:CreatorStudioDocument,inventory:RuntimeInventory|null|undefined):string {
  const report=analyzeHaloCeSession(studio.server,inventory);
  const {name,runtime,maxPlayers,publicListing,rotation,gameTypes}=studio.server;
  return JSON.stringify({schemaVersion:1,kind:'guilty-spark-ce-session-handoff',
    engine:'haloCustomEdition',source:'user-project-plan',status:report.readyForManualLocalTest?'READY_FOR_MANUAL_CHECK':'BLOCKED',
    nativeGameTypeFilesWritten:false,serverStarted:false,firewallModified:false,aiNetworkingImplemented:false,
    // Only CE planning fields travel with a session. Keep co-op missions, notes and local evidence private.
    server:{name,runtime,maxPlayers,publicListing,
      rotation:rotation.map(({id,map,gameVariant})=>({id,map,gameVariant})),
      gameTypes:sharedCeDesigns(gameTypes)},
    verifiedMaps:report.verifiedMaps.filter(map=>rotation.some(row=>lower(row.map)===lower(map.map))),
    findings:report.findings,
    steps:['Install the exact map cache in the intended Halo CE maps folder yourself and verify its SHA-256.',
      'For custom variants, save matching names in the native Halo CE client, then verify the savegame data on the hosting machine.',
      'Review the exported init.txt and configure a private, authorized test server separately.',
      'Have a second player join on the same runtime version; record a real gameplay result. Do not assume AI synchronizes.'],
  },null,2);
}
