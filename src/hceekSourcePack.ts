/** H1A/HCEEK data-layout authoring handoff; no disk writes or runtime actions.
 * Source layout follows the Halo 1 Sapien `data/levels/.../scripts/*.hsc`
 * convention. Only the user's OWN editable scenario may be compiled.
 */
import type { Project } from './types';
import type { ScriptExport } from './haloScript.ts';
import {addHandwrittenSource,logicDocument,sequenceStepLimit,type LogicAction} from './nativeLogic.ts';
import { haloSourceDeclarations, objectiveEventSource, connectObjectiveEvent,objectiveEvent,reviewNativeCampaignMission, attachNativeCampaignMission, nativeMissionModule, readNativeMissionModule, sameCinematicData, nativeMissionBinding, requireCampaignReferences, nativeRoundBootstrap, attachedMissionSettings, cinematicMarker, exportHaloCeMission, exportHaloCeCinematic, exportProjectFirefight, scriptHudFilename, scriptManifest } from './haloScript.ts';
import {replaceClearGroup,requireUniqueCampaignBindings} from './scenarioBindings.ts';
import { missionPickupSpawn, missionPickupChoices, missionSoundCueForImport, missionSoundImport, emptyCreatorStudio, validateCreatorStudio, requireMissionCameraNames } from './creatorStudio.ts';
import { nativeFirefightHudSource, validateScenarioHud } from './firefight.ts';
import { readSourceTree, sourceTreeZip, sourceZip, type SourceFile } from './sourceZip.ts';
export type Activation = 'none' | 'mission' | 'firefight';
export interface HceekSourcePack {
  scenarioPath: string;
  scriptDirectory: string;
  files: SourceFile[];
  bytes: Uint8Array;
  bootstrap: Activation;
  gameplayVerified: false;
}
/** This slug must match spark-core::quickforge::scenario_path. */
export function scenarioSlug(name:string):string {
  if(typeof name!=='string'||!name.length||name.length>120)throw new Error('Invalid QuickForge source name');
  const slug=Array.from(name, ch=>/^[A-Za-z0-9]$/.test(ch)?ch.toLowerCase():'_').join('').replace(/^_+|_+$/g,'').slice(0,31);
  if(!slug)throw new Error('QuickForge name has no usable ASCII scenario slug');
  return slug;
}
type ScriptProject=Pick<Project,'quickForge'|'studio'|'firefight'>;
export type ScriptReview={scripts:ScriptExport[];errors:string[];plannedCameras:string[]};

function authoredCampaign(project:ScriptProject):boolean {
  return project.quickForge?.gameMode==='campaign'&&!project.quickForge.native;
}

/** This is only a default for the editor checkbox. Never copy code from the attached module. */
export function attachedMissionIntro(project:ScriptProject):boolean {
  return attachedMissionSettings(project.quickForge).intro;
}

export function projectMission(project:ScriptProject,forerunner=false,includeIntro=attachedMissionIntro(project)):ScriptExport {
  const studio=project.studio;
  if(!studio?.missions.length)throw Error('Add a mission objective first.');
  const authored=authoredCampaign(project);
  if(includeIntro&&!authored)throw Error('Use the existing camera controls in native source to choose a recovered campaign intro.');
  const scenes=studio.missions.some(beat=>beat.cinematicCue!=null);
  if(!authored&&scenes)requireMissionCameraNames(studio);
  if(authored&&(scenes||includeIntro)){
    if(studio.engineMachinima?.enabled)throw Error('Disable in-game recording in Machinima before exporting a mission scene. Both use the game camera.');
    if(!studio.shots.length)throw Error('Add camera shots or turn off the mission intro.');
    const names=studio.shots.map(cinematicMarker);
    if(new Set(names.map(name=>name.toLowerCase())).size!==names.length)
      throw Error('Give each saved shot a unique camera point name.');
  }
  const mission=exportHaloCeMission(studio,{forerunner,preparedCinematics:authored,cinematicIntro:includeIntro});
  if(project.quickForge)requireUniqueCampaignBindings(project.quickForge,mission.dependencies);
  return mission;
}

export function projectCinematic(project:ScriptProject):ScriptExport {
  const studio=project.studio;
  if(!studio?.shots.length)throw Error('Add at least one cinematic shot.');
  // New campaigns use the same saved shot indices as native mission preparation.
  // On recovered scenarios require the actual, explicitly chosen marker names.
  if(!authoredCampaign(project))return exportHaloCeCinematic(studio);
  const shots=studio.shots.map((shot,i)=>({...shot,cameraMarker:cinematicMarker(shot,i)}));
  const source=exportHaloCeCinematic({...studio,shots},{prepared:true});
  return {...source,warnings:[
    'Create the camera points from this manifest in your scenario before compiling.',
    'Call gs_cinematic from a campaign script. The first shot and cuts snap to their markers. Subtitles remain rehearsal notes.',
  ]};
}

/** The review and both pack formats must select the same active scenario systems. */
export function reviewCreatorScripts(project:ScriptProject,forerunner=false,includeIntro=attachedMissionIntro(project)):ScriptReview {
  const scripts:ScriptExport[]=[],errors:string[]=[];
  const add=(label:string,generate:()=>ScriptExport)=>{
    try{scripts.push(generate());}
    catch(error){errors.push(label+' — '+(error instanceof Error?error.message:String(error)));}
  };
  const studio=project.studio;
  if(studio?.missions.length||includeIntro)add('Mission',()=>projectMission(project,forerunner,includeIntro));
  // A selected intro already defines the complete gs_cinematic in gs_mission.hsc.
  if(studio?.shots.length&&!includeIntro)add('Cinematic',()=>projectCinematic(project));
  const plannedCameras=studio&&authoredCampaign(project)&&scripts.some(s=>s.filename==='gs_mission.hsc'&&s.cameraPoints?.length)
    ?studio.shots.map(cinematicMarker):[];
  if(project.firefight&&project.quickForge?.gameMode!=='campaign')
    add('Firefight',()=>exportProjectFirefight(project));
  try{validateScenarioHud(scripts.flatMap(script=>script.hudMessages??[]));}
  catch(error){errors.push(error instanceof Error?error.message:String(error));}
  return {scripts,errors,plannedCameras};
}

function checkedScripts(review:ScriptReview):ScriptExport[]{
  if(review.errors.length)throw Error(review.errors.join(' '));
  if(!review.scripts.length)throw Error('Create a mission, camera timeline or finite Firefight wave configuration first');
  return review.scripts;
}

// Halo 1 scenarios reference one HUD tag. The files handed to both exporters
// must contain all generated lines, without copying an original scenario tag.
function hudSourceFiles(scripts:ScriptExport[]):SourceFile[]{
  const withMessages=scripts.filter(script=>script.hudMessages?.length);
  const messages=withMessages.flatMap(script=>script.hudMessages??[]);
  const included=new Set(messages.map(row=>row.name));
  for(const script of scripts)for(const ref of script.dependencies)
    if(ref.startsWith('hud_message:')&&!included.has(ref.slice('hud_message:'.length)))
      throw Error('HUD message '+ref.slice('hud_message:'.length)+' is missing. Check the objective and export again.');
  if(!messages.length)return [];
  const name=withMessages.length===1?scriptHudFilename(withMessages[0]):'gs_scenario_messages.hmt';
  return [{name,contents:nativeFirefightHudSource(messages)}];
}

import {nativeMissionHash} from './haloScript.ts';
import type {GeometryReport,QuickForgeDocument} from './forge';

export function campaignScriptIds(doc?:QuickForgeDocument|null):string[]{
  if(!doc||doc.native||doc.gameMode!=='campaign'||doc.logic?.manualSource!=null)return [];
  return [
    ...(doc.campaignEncounters??[]).filter(e=>e.spawner?.minimum!=null||e.spawner?.respawnSeconds!=null).map(e=>'spawner-'+e.name),
    ...(doc.logic?.rules??[]).filter(rule=>rule.enabled).map(rule=>rule.id),
  ];
}

export function hasCampaignStartup(doc?:QuickForgeDocument|null){
  return !!doc&&!doc.native&&doc.gameMode==='campaign'&&doc.logic?.manualSource==null&&
    (!!doc.startingProfile||!!doc.logic?.devices?.length||campaignScriptIds(doc).length>0);
}

export async function withCampaignScripts(review:ScriptReview,doc:QuickForgeDocument,report:GeometryReport):Promise<ScriptReview>{
  const ids=campaignScriptIds(doc);
  const source=report.logicPreview;
  if(!report.valid)throw Error(report.issues.find(i=>i.severity==='error')?.message??'Check the level before exporting campaign events.');
  if(!source||source.manual||source.filename!=='gs_logic.hsc'||!source.content.trim()||
    source.regions.length!==ids.length||source.regions.some((region,index)=>region.ruleId!==ids[index])||
    await nativeMissionHash(source.content)!==source.sha256)
    throw Error('Campaign events could not be verified. Review Logic / Events and export again.');
  if(!source.dependencies||!source.hudMessages)throw Error('Update Spark to include campaign references and objective messages.');
  requireUniqueCampaignBindings(doc,source.dependencies);
  const campaignLoadout=doc.startingProfile?{...doc.startingProfile,name:'gs_campaign_start'}:undefined;
  if(!!campaignLoadout!==source.dependencies.includes('starting_profile:gs_campaign_start'))
    throw Error('The starting loadout changed. Check the campaign again.');
  return {...review,scripts:[...review.scripts,{campaignLoadout,filename:source.filename,content:source.content,generatedOnly:true,
    scenarioType:'singleplayer',activation:'startup',dependencies:source.dependencies,hudMessages:source.hudMessages,
    warnings:['Use the matching scenario with its encounters, triggers, devices and named objects. Handwritten modules are separate.']}]};
}

/** Only exact Spark event bridges can travel without selecting a custom source. */
function eventFiles(project:ScriptProject,events:ScriptExport|'pending',selected:readonly string[],scripts:ScriptExport[]){
  const needed=new Set<string>();
  for(const rule of project.quickForge?.logic?.rules??[]){
    if(rule.enabled)for(const action of rule.actions)if(action.kind==='wakeScript')needed.add(action.scriptName.toLowerCase());
  }
  if(events!=='pending')for(const dependency of events.dependencies)
    if(dependency.startsWith('script:'))needed.add(dependency.slice(7).toLowerCase());
  if(!needed.size)return [];
  const files=campaignExtras(project),automatic:typeof files=[];
  const declarations=new Map<string,typeof files>();
  for(const file of files){
    try{
      for(const row of haloSourceDeclarations(file.content)){
        const key=row.name.toLowerCase();
        if(row.kind==='script'&&row.type==='dormant'&&needed.has(key))
          declarations.set(key,[...declarations.get(key)??[],file]);
      }
    }catch{
      if(selected.includes(file.filename))throw Error('Check the script declarations in '+file.filename+' before exporting events.');
    }
  }
  const mission=scripts.find(row=>row.filename==='gs_mission.hsc');
  const callbacks=new Set(mission?haloSourceDeclarations(mission.content).filter(row=>row.type==='static').map(row=>row.name):[]);
  for(const name of needed){
    const matches=declarations.get(name)??[];
    if(matches.length!==1)throw Error('Choose one available dormant script for '+name+' in Logic / Events.');
    const file=matches[0];
    const bridge=/^finish_[a-z0-9_]{1,24}$/.test(name)&&file.filename===name+'.hsc'&&
      project.studio?.missions.some((beat,index)=>beat.trigger==='manual'&&!beat.squadNumber&&
        file.content===objectiveEventSource(name,'gs_complete_'+(index+1))&&callbacks.has('gs_complete_'+(index+1)));
    if(bridge)automatic.push(file);
    else if(!selected.includes(file.filename))throw Error('Campaign events need '+file.filename+'. Select it under Custom scripts in Export & compile setup and export the Editing Kit ZIP.');
  }
  return automatic;
}

export function creatorScriptZip(review:ScriptReview,project?:ScriptProject):Uint8Array {
  const scripts=checkedScripts(review);
  const hudFiles=hudSourceFiles(scripts);
  const events=scripts.find(script=>script.filename==='gs_logic.hsc');
  const linked=events&&project?eventFiles(project,events,[],scripts):[];
  if(linked.length&&scripts.length+linked.length>8)throw Error('Classic Halo HEK supports at most eight HSC source files per scenario');
  const metadata={schemaVersion:1,kind:'guilty-spark-h1-authoring-pack',objectiveEvents:linked.map(file=>file.filename),
    compileStatus:'notCompiled',gameplayVerified:false,gameFilesIncluded:false,messageSources:hudFiles.map(file=>file.name),
    scripts:scripts.map(s=>({name:s.filename,activation:s.activation??null,dependencies:s.dependencies,warnings:s.warnings}))};
  return sourceZip([{name:'READ_ME_FIRST.json',contents:JSON.stringify(metadata,null,2)},...scripts.flatMap(script=>[
    {name:script.filename,contents:script.content},
    {name:script.filename+'.manifest.json',contents:scriptManifest(script,hudFiles[0]?.name)},
  ]),...linked.map(file=>({name:file.filename,contents:file.content})),...hudFiles]);
}

/** Restore only explicitly included originals. Never install generated controllers as custom code. */
export function reviewCampaignScriptImport(doc:QuickForgeDocument,bytes:Uint8Array,compare=false){
  if(doc.native||doc.gameMode!=='campaign')throw Error('Choose an editable campaign map first.');
  return reviewCampaignFiles(doc,readSourceTree(bytes),compare);
}
function reviewCampaignFiles(doc:QuickForgeDocument,files:Map<string,Uint8Array>,compare=false){
  const replacements:{filename:string;before:string;after:string}[]=[];
  const metadata=files.get('READ_ME_FIRST.json');
  const invalid=()=>Error('Choose an Editing Kit ZIP exported from Spark with custom scripts selected.');
  if(!metadata)throw invalid();
  const manifest=JSON.parse(new TextDecoder().decode(metadata));
  if(manifest?.kind!=='guilty-spark-h1a-hceek-script-tree'||manifest.schemaVersion!==1||
     typeof manifest.scriptDirectory!=='string'||!/^data\/levels\/quickforge\/[a-z0-9_]{1,31}\/scripts$/.test(manifest.scriptDirectory)||
     !Array.isArray(manifest.customSources)||!manifest.customSources.length||manifest.customSources.length>8||
     !Array.isArray(manifest.sourceFiles)||manifest.sourceFiles.length>8)throw invalid();
  const added:string[]=[],skipped:string[]=[],seen=new Set<string>();
  let next=doc;
  for(const name of manifest.customSources){
    if(typeof name!=='string'||!/^[a-z0-9][a-z0-9_.-]*\.hsc$/.test(name.toLowerCase())||
       !manifest.sourceFiles.includes(name)||seen.has(name.toLowerCase()))throw invalid();
    seen.add(name.toLowerCase());
    const data=files.get(manifest.scriptDirectory+'/'+name);
    if(!data||data.some(b=>b===0||b>127))throw invalid();
    const content=new TextDecoder().decode(data);
    if(content.startsWith(nativeMissionBinding))throw invalid();
    const current=doc.logic?.handwrittenSources?.find(row=>row.filename.toLowerCase()===name.toLowerCase());
    if(current){
      if(current.content===content){skipped.push(name);continue;}
      if(!compare)throw Error(name+' already contains different code. Review the ZIP in Logic & Events before importing. No scripts were changed.');
      const logic=next.logic!,rows=logic.handwrittenSources!;
      const matches=rows.filter(row=>row.filename.toLowerCase()===name.toLowerCase());
      if(matches.length!==1||current.content.startsWith(nativeMissionBinding)||/^gs_(mission|bootstrap|firefight|logic)\.hsc$/i.test(name))
        throw Error('Cannot replace '+name+'. Keep generated and duplicate files separate from custom scripts.');
      // Apply the same filename, encoding and target limits as a fresh import.
      addHandwrittenSource({...next,logic:{...logic,handwrittenSources:rows.filter(row=>row!==matches[0])}},current.filename,content);
      replacements.push({filename:current.filename,before:current.content,after:content});
      next={...next,logic:{...logic,handwrittenSources:rows.map(row=>row===matches[0]?{...row,content}:row)}};
    }else{
      next=addHandwrittenSource(next,name,content);
      added.push(name);
    }
  }
  return {original:doc,next,added,skipped,replacements};
}

export function campaignExtras(project:ScriptProject){
  return authoredCampaign(project)?(project.quickForge?.logic?.handwrittenSources??[])
    .filter(row=>!row.content.startsWith(nativeMissionBinding)):[];
}

export function planHceekSourcePack(
  project:ScriptProject,
  activation:Activation='none',
  includeIntro=attachedMissionIntro(project),
  events?:ScriptExport|'pending',
  selected:readonly string[]=[],
) {
  const forge=project.quickForge;
  if(!forge)throw new Error('Open a QuickForge source project before staging scenario scripts');
  if(!['mccSteam','haloCustomEdition','chupathingyCe'].includes(forge.runtimeId))
    throw new Error('Script staging targets an editable H1A/Custom Edition scenario, not a Demo/retail/native cache');
  if(!['campaign','firefight','zombie'].includes(forge.gameMode))
    throw new Error('Choose a QuickForge Campaign / scripted solo, Firefight or Zombie source scenario before staging mission/AI scripts');
  const slug=scenarioSlug(forge.name);
  const scriptDirectory=`data/levels/quickforge/${slug}/scripts`;
  const scenarioPath=`levels\\quickforge\\${slug}\\${slug}`;
  const review=reviewCreatorScripts(project,false,includeIntro);
  if(events){
    if(!hasCampaignStartup(forge))throw Error('Choose a campaign with a starting loadout, devices, visual events or AI spawners.');
    if(events!=='pending'){
      if(events.filename!=='gs_logic.hsc'||events.activation!=='startup'||!events.generatedOnly)
        throw Error('Review the generated campaign events before staging.');
      review.scripts.push(events);
    }
  }
  const extras=campaignExtras(project).filter(row=>selected.includes(row.filename));
  if(extras.length!==selected.length||new Set(selected).size!==selected.length)
    throw Error('The custom script selection changed. Select the files again.');
  const scripts=(extras.length||events==='pending')&&!review.errors.length?review.scripts:checkedScripts(review);
  const linked=events?eventFiles(project,events,selected,scripts):[];
  for(const file of linked)if(!extras.includes(file))extras.push(file);
  if(extras.length){
    let checked:QuickForgeDocument={...forge,logic:undefined};
    for(const {filename,content} of extras){
      if(!/^[a-z0-9][a-z0-9_.-]*\.hsc$/i.test(filename))
        throw Error('Rename '+filename+' using letters, numbers, dots, underscores or hyphens before exporting.');
      if(scripts.some(script=>script.filename.toLowerCase()===filename.toLowerCase())||
         (activation!=='none'&&filename.toLowerCase()==='gs_bootstrap.hsc'))
        throw Error(filename+' conflicts with a generated file. Deselect it or rename your script.');
      checked=addHandwrittenSource(checked,filename,content);
    }
  }
  const mission=scripts.find(s=>s.filename==='gs_mission.hsc');
  if(activation==='mission'&&mission&&authoredCampaign(project)){
    requireCampaignReferences(mission,forge,review.plannedCameras,project.studio?.missions??[]);
  }
  if(activation==='mission'&&!mission)throw new Error('No mission script to start');
  if(activation==='firefight'&&!scripts.some(s=>s.filename==='gs_firefight.hsc'))throw new Error('Choose Firefight source mode and configured rules before starting its controller; independent campaign source keeps saved Firefight rules inactive');
  if(!['none','mission','firefight'].includes(activation))throw new Error('Invalid script activation mode');
  const hudFiles=hudSourceFiles(scripts);
  let startCommand:string|null=null;
  if(activation!=='none'){
    // Finite sequences sleep until woken. The continuous round waits on a boolean.
    const selected=scripts.find(s=>s.filename==='gs_'+activation+'.hsc');
    startCommand=selected?.activation??null;
    const supported=activation==='mission'?['(wake gs_mission)']:['(wake gs_firefight)','(set gs_ff_start true)'];
    if(!startCommand||!supported.includes(startCommand))throw Error('Review the selected script before enabling automatic startup.');
  }
  if(scripts.length+extras.length+Number(events==='pending')+Number(activation!=='none')>8)
    throw new Error('Classic Halo HEK supports at most eight HSC source files per scenario');
  return {scripts,scriptDirectory,scenarioPath,hudFiles,startCommand,extras,linked};
}

const editableMissionPath='manifests/mission.spark';

/** Keep editor data outside the script directory. Never execute a file from a ZIP. */
export async function editableCampaignSource(project:Project,activation:Activation,intro:boolean){
  if(!authoredCampaign(project)||!project.studio?.missions.length)throw Error('Add a campaign objective first.');
  const {missions,shots}=project.studio;
  const cinematic=intro||missions.some(row=>row.cinematicCue!=null)?shots:undefined;
  const content=await nativeMissionModule(missions,activation==='mission'?'startup':'manual',cinematic,intro);
  await readNativeMissionModule({filename:'gs_mission.hsc',content});
  return content;
}

type MissionMatch={kind:'Area'|'Door'|'Control'|'Group'|'Weapon';source:string;target:string;choices:string[];scope?:string;context?:string};
function missionMatches(doc:QuickForgeDocument,missions:NonNullable<Project['studio']>['missions']){
  const controls=new Set(doc.placements.filter(row=>row.tagClass==='ctrl').map(row=>row.id));
  const choices={
    Area:(doc.logic?.triggers??[]).map(row=>row.nativeName),
    Door:(doc.logic?.devices??[]).filter(row=>row.powered&&doc.placements.some(p=>p.id===row.placementId&&p.tagClass==='mach')).map(row=>row.nativeName),
    Control:(doc.logic?.devices??[]).filter(row=>controls.has(row.placementId)).map(row=>row.nativeName),
    Group:(doc.campaignEncounters??[]).map(row=>row.name),
    Weapon:missionPickupChoices(doc),
  };
  const matches=new Map<string,MissionMatch>();
  function add(kind:MissionMatch['kind'],source?:string|null){
    if(!source||matches.has(kind+source))return;
    const names=choices[kind].flatMap(name=>name?[name]:[]);
    matches.set(kind+source,{kind,source,target:'',choices:[...new Set(names)]});
  }
  for(const beat of missions){
    add('Area',beat.conditionVolume);
    if(beat.trigger==='weaponOwned')add('Weapon',beat.weaponPath);
    if(beat.trigger==='triggerVolume'||beat.trigger==='escort')add('Area',beat.triggerRef);
    if(beat.doorAction)add('Door',beat.doorAction.name);
    if(beat.trigger==='deviceActivated')add('Control',beat.triggerRef);
    if(beat.trigger==='escort'||beat.trigger==='encounterCleared')add('Group',beat.encounterName.split('/')[0]);
  }
  return [...matches.values()];
}

/** Resolve all names against the original draft so A → B and B → A work together. */
export function applyEditableCampaign(project:Project,review:Awaited<ReturnType<typeof reviewEditableCampaign>>){
  if(review.original!==project||!project.quickForge)throw Error('The map changed. Open the mission ZIP again.');
  if(review.revision&&!review.confirmRevision)throw Error('Review the current objectives before applying this revision.');
  let doc=project.quickForge;
  if(review.includeScripts){
    if(!review.scripts||review.scripts.original!==doc)throw Error('Review the custom scripts again.');
    doc=review.scripts.next;
  }
  const names=new Map<string,string>();
  for(const {kind,source,target,choices,scope=''} of review.matches){
    if(!target)continue;
    if(!choices.includes(target))throw Error('Choose an existing '+kind.toLowerCase()+' for '+source+'.');
    if(kind==='Weapon'){
      if(!missionPickupChoices(doc).includes(target))throw Error('Choose a placed weapon outside the starting loadout.');
      names.set(scope+kind+source,target);
      continue;
    }
    const prefix=kind==='Area'?'trigger_volume':kind==='Door'?'device_machine':kind==='Control'?'device_control':'ai_encounter';
    requireUniqueCampaignBindings(doc,[prefix+':'+target]);
    names.set(scope+kind+source,target);
  }
  const claimed=new Set<string>();
  const soundTargets=new Map(review.sounds.map(row=>[row.id,row.target]));
  const keepCues=new Set(review.localCues.filter(row=>row.keep).map(row=>row.id));
  const missions=review.studio.missions.map((beat,i)=>{
    const next={...beat};
    const binding=(key:string,role='trigger')=>names.get(i+':'+role+':'+key)??names.get(key);
    if(review.revision&&!beat.soundCue&&keepCues.has(beat.id)){
      const cue=project.studio?.missions[i]?.soundCue;
      if(!cue||!missionSoundImport(project,cue))
        throw Error('Reconnect the local recording for '+beat.title+' or remove it from the revision.');
      next.soundCue={...cue};
    }
    const track=soundTargets.get('music:'+beat.id);
    if(beat.cinematicCue?.music&&track){
      const matches=project.nativeAssetImports?.filter(row=>row.id===track);
      if(matches?.length!==1)throw Error('Choose a unique backing track for '+beat.title+'.');
      next.cinematicCue={...beat.cinematicCue,music:missionSoundCueForImport(matches[0],beat.cinematicCue.music)};
    }
    const sound=soundTargets.get(beat.id);
    if(beat.soundCue&&sound){
      const candidates=project.nativeAssetImports?.filter(row=>row.id===sound);
      if(candidates?.length!==1)throw Error('Choose a unique included recording for '+beat.title+'.');
      next.soundCue=missionSoundCueForImport(candidates[0],beat.soundCue);
    }
    if(beat.trigger==='weaponOwned'&&beat.weaponPath){
      const weapon=binding('Weapon'+beat.weaponPath)??(beat.createWeaponObject?.startsWith('gs_pick_')?beat.weaponPath:undefined);
      if(weapon){
        if(beat.createWeaponObject){
          if(!beat.createWeaponObject.startsWith('gs_pick_'))throw Error('Review the named native weapon in Mission Director before transferring it.');
          const spawn=missionPickupSpawn(doc,weapon);
          if(!spawn.name)throw Error(spawn.issue);
          next.createWeaponObject=spawn.name;
        }
        next.weaponPath=weapon;
      }
    }
    if(beat.conditionVolume)next.conditionVolume=binding('Area'+beat.conditionVolume,'condition')??beat.conditionVolume;
    if(beat.trigger==='triggerVolume'||beat.trigger==='escort')next.triggerRef=binding('Area'+beat.triggerRef)??beat.triggerRef;
    if(beat.doorAction)next.doorAction={...beat.doorAction,name:binding('Door'+beat.doorAction.name)??beat.doorAction.name};
    if(beat.trigger==='deviceActivated')next.triggerRef=binding('Control'+beat.triggerRef)??beat.triggerRef;
    if(beat.trigger==='escort'||beat.trigger==='encounterCleared'){
      const [source,...suffix]=beat.encounterName.split('/');
      const target=binding('Group'+source);
      const key=(target??source).toLowerCase();
      if(claimed.has(key))throw Error('Choose separate groups for objectives that spawn '+key+'.');
      claimed.add(key);
      if(target){
        if(suffix.length&&(suffix.length!==1||suffix[0]!=='source_squad'))throw Error('Choose a starting squad in Mission Director before remapping '+source+'.');
        doc=replaceClearGroup(doc,[beat],beat.id,target).quickForge;
        next.encounterName=[target,...suffix].join('/');
      }
    }
    return next;
  });
  const localShots=project.studio?.shots??[];
  const keepShots=new Set(review.cameraChanges.filter(row=>!row.replace).map(row=>row.index));
  const shots=review.studio.shots.map((shot,i)=>keepShots.has(i)?localShots[i]:shot);
  if(review.shotCount){
    const markers=shots.map((shot,i)=>cinematicMarker(shot,i).toLowerCase());
    if(new Set(markers).size!==markers.length)
      throw Error('Two selected shots use the same camera marker. Choose another combination of local and ZIP shots.');
  }
  const studio={...review.studio,missions,shots};
  const issues=validateCreatorStudio(studio);
  if(issues.length)throw Error(issues.join(' '));
  return {...project,quickForge:doc,studio};
}

function matchRevisionTargets(matches:MissionMatch[],prior:NonNullable<Project['studio']>['missions'],incoming:typeof prior){
  return matches.flatMap(row=>{
    const uses:{name:string;scope:string;context:string}[]=[];
    incoming.forEach((beat,i)=>{
      const local=prior[i];
      const add=(name:string,role='trigger')=>uses.push({name,scope:i+':'+role+':',
        context:(i+1)+'. '+beat.title+(role==='condition'?' · Start condition':' · Objective')});
      if(row.kind==='Area'&&beat.conditionVolume===row.source)add(local.conditionVolume??'','condition');
      if(row.kind==='Area'&&(beat.trigger==='triggerVolume'||beat.trigger==='escort')&&beat.triggerRef===row.source)add(local.triggerRef??'');
      if(row.kind==='Door'&&beat.doorAction?.name===row.source)add(local.doorAction?.name??'');
      if(row.kind==='Control'&&beat.trigger==='deviceActivated'&&beat.triggerRef===row.source)add(local.triggerRef??'');
      if(row.kind==='Group'&&['escort','encounterCleared'].includes(beat.trigger)&&beat.encounterName.split('/')[0]===row.source)add(local.encounterName.split('/')[0]);
      if(row.kind==='Weapon'&&beat.trigger==='weaponOwned'&&beat.weaponPath===row.source )add(local.weaponPath??'');
    });
    const target=(name:string)=>name!==row.source&&row.choices.includes(name)?name:'';
    // A shared source can have different local destinations, even within one objective.
    if(new Set(uses.map(use=>use.name)).size>1)
      return uses.map(({scope,context,name})=>({...row,scope,context,target:target(name)}));
    return [{...row,target:target(uses[0]?.name??'')}];
  });
}

type CompletionStep={objective:string}|{delay:number};
type CompletionSequence={name:string;start:'timer'|'enter'|'exit';seconds?:number;area?:string;steps:CompletionStep[]};
export function campaignCompletionSequences(project:ScriptProject){
  const logic=project.quickForge?.logic,events=new Map<string,string>(),sequences:CompletionSequence[]=[],excluded:string[]=[];
  const local=new Map<string,{id:string;target:string;sequence:CompletionSequence}|undefined>();
  if(!logic||logic.manualSource!=null)return {sequences,excluded,local};
  project.studio?.missions.forEach((beat,i)=>{
    const name=beat.trigger==='manual'&&!beat.squadNumber&&objectiveEvent(project,'gs_complete_'+(i+1));
    if(name)events.set(name,beat.id);
  });
  for(const rule of logic.rules){
    if(!rule.enabled||!rule.actions.some(a=>a.kind==='wakeScript'&&events.has(a.scriptName)))continue;
    const event=rule.event,steps:CompletionStep[]=[],before=sequences.length;
    for(const action of rule.actions){
      if(action.kind==='delay')steps.push({delay:action.seconds});
      if(action.kind==='wakeScript'&&events.has(action.scriptName))steps.push({objective:events.get(action.scriptName)!});
    }
    if(!rule.once||rule.branch||rule.condition||steps.length!==rule.actions.length)excluded.push(rule.name);
    else if(event.kind==='timer')sequences.push({name:rule.name,start:'timer',seconds:event.seconds,steps});
    else if(event.kind==='enter'||event.kind==='exit'){
      const area=logic.triggers.find(row=>row.id===event.triggerId);
      if(area)sequences.push({name:rule.name,start:event.kind,area:area.nativeName||area.name,steps});
      else excluded.push(rule.name);
    }else excluded.push(rule.name);
    if(sequences.length>before){
      const sequence=sequences[before],key=completionTargets(sequence);
      const target=event.kind==='enter'||event.kind==='exit'?event.triggerId:'';
      local.set(key,local.has(key)?undefined:{id:rule.id,target,sequence});
    }
  }
  return {sequences,excluded,local};
}

function completionTargets(row:CompletionSequence){
  return JSON.stringify(row.steps.flatMap(step=>'objective' in step?[step.objective]:[]));
}

function reviewCompletionSequences(input:unknown,doc:QuickForgeDocument,missions:NonNullable<Project['studio']>['missions']){
  if(input===undefined)return [];
  const invalid=()=>Error('Invalid objective sequence. Export the editable mission again.');
  if(!Array.isArray(input)||input.length>32)throw invalid();
  const validTime=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=3600;
  const validName=(s:unknown)=>typeof s==='string'&&!!s.trim()&&new TextEncoder().encode(s).length<=160&&!/[\x00-\x1f]/.test(s);
  return input.map((row:CompletionSequence)=>{
    if(!row||!validName(row.name)||!Array.isArray(row.steps)||row.steps.length>sequenceStepLimit||
      !['enter','exit','timer'].includes(row.start)||(row.start==='timer'?!validTime(row.seconds):!validName(row.area)))throw invalid();
    const steps=row.steps.map((step):CompletionStep=>{
      if(!step||typeof step!=='object'||Object.keys(step).length!==1)throw invalid();
      if('delay' in step&&validTime(step.delay))return {delay:step.delay};
      if('objective' in step&&missions.some(beat=>beat.trigger==='manual'&&!beat.squadNumber&&beat.id===step.objective))
        return {objective:step.objective};
      throw invalid();
    });
    if(!steps.some(step=>'objective' in step))throw invalid();
    const matches=doc.logic?.triggers.filter(area=>(area.nativeName||area.name)===row.area)??[];
    return {name:row.name,start:row.start,seconds:row.start==='timer'?row.seconds:undefined,
      area:row.start==='timer'?undefined:row.area,steps,include:false,target:matches.length===1?matches[0].id:''};
  });
}

export async function reviewEditableCampaign(project:Project,bytes:Uint8Array,allowRevision=false){
  if(!authoredCampaign(project))throw Error('Open an editable campaign to import objectives.');
  const files=readSourceTree(bytes);
  const data=files.get(editableMissionPath);
  if(!data)throw Error('Export the Editing Kit ZIP with “Include editable objectives” selected.');
  const {missions,cinematic,cinematicIntro,activation}=await readNativeMissionModule({
    filename:'gs_mission.hsc',content:new TextDecoder('utf-8',{fatal:true}).decode(data),
  });
  const manifest=JSON.parse(new TextDecoder().decode(files.get('READ_ME_FIRST.json')??new Uint8Array()));
  const intro=!!cinematic&&cinematicIntro!==false;
  const expected=exportHaloCeMission({...emptyCreatorStudio(),missions,shots:cinematic??[]},
    {forerunner:false,preparedCinematics:true,cinematicIntro:intro});
  const script=files.get(manifest?.scriptDirectory+'/gs_mission.hsc');
  if(manifest?.kind!=='guilty-spark-h1a-hceek-script-tree'||manifest.schemaVersion!==1||
     manifest.activation!==(activation==='startup'?'mission':'none')||!script||
     new TextDecoder('utf-8',{fatal:true}).decode(script)!==expected.content)
    throw Error('The objectives do not match the exported mission script. Export the ZIP again.');
  const local=project.studio??emptyCreatorStudio();
  const revision=allowRevision&&local.missions.length>0&&local.missions.length===missions.length&&
    missions.every((beat,i)=>beat.id===local.missions[i].id&&beat.trigger===local.missions[i].trigger&&beat.squadNumber===local.missions[i].squadNumber);
  const attached=project.quickForge?.logic?.handwrittenSources?.some(row=>
    row.filename.toLowerCase()==='gs_mission.hsc'||row.content.startsWith(nativeMissionBinding));
  if(revision&&attached)await reviewNativeCampaignMission(project);
  if(!revision&&(local.missions.length||attached))
    throw Error('This map already has a mission. Open a campaign without objectives to keep both versions.');
  // Named takes and objective cutscenes depend on ordered shot identities.
  if(cinematic&&local.shots.length&&!sameCinematicData(local.shots,cinematic)&&
    (!revision||cinematic.length!==local.shots.length||cinematic.some((shot,i)=>shot.id!==local.shots[i].id)))
    throw Error('This map has a different camera timeline. Use a revision with the same shots in the same order, or open a campaign with an empty timeline.');
  const cameraChanges=cinematic&&local.shots.length?cinematic.flatMap((shot,index)=>
    sameCinematicData([local.shots[index]],[shot])?[]:[{index,replace:false}]):[];
  const studio={...local,missions,...(cinematic?{shots:cinematic}:{})};
  const errors=validateCreatorStudio(studio);
  if(errors.length)throw Error(errors.join(' '));
  const localCues=missions.flatMap((beat,i)=>{
    const cue=revision?local.missions[i].soundCue:null;
    if(!cue||beat.soundCue)return [];
    const available=!!missionSoundImport(project,cue);
    return [{id:beat.id,title:beat.title,path:cue.soundPath,available,keep:available}];
  });
  const sounds=missions.flatMap((beat,i)=>{
    return [beat.soundCue,beat.cinematicCue?.music].flatMap((cue,channel)=>{
      if(!cue)return [];
      const current=revision?(channel?local.missions[i].cinematicCue?.music:local.missions[i].soundCue):null;
      const recording=current&&missionSoundImport(project,current);
      const target=recording&&(recording.id!==cue.importId||current?.soundPath!==cue.soundPath)?recording.id:'';
      return [{id:channel?'music:'+beat.id:beat.id,title:beat.title+(channel?' · Scene music':''),source:cue.soundPath,target,
        resolved:!!missionSoundImport(project,cue)}];
    });
  });
  let scripts:ReturnType<typeof reviewCampaignFiles>|undefined,scriptIssue='';
  if(manifest.customSources?.length){
    try{scripts=reviewCampaignFiles(project.quickForge!,files,revision)}
    catch(error){scriptIssue=error instanceof Error?error.message:String(error)}
  }
  const sources=missionMatches(project.quickForge!,missions);
  const matches=revision?matchRevisionTargets(sources,local.missions,missions):sources;
  const incoming=reviewCompletionSequences(manifest.completionSequences,project.quickForge!,missions);
  const current=revision?campaignCompletionSequences(project).local:undefined;
  const completionSequences=incoming.map(row=>{
    const existing=revision&&incoming.filter(other=>completionTargets(other)===completionTargets(row)).length===1
      ?current?.get(completionTargets(row)):undefined;
    return {...row,existing,replace:false,target:row.start!=='timer'&&existing?.target||row.target};
  });
  return {completionSequences,original:project,studio,cameraChanges,localCues,sounds,scripts,scriptIssue,includeScripts:false,matches,activation,intro,shotCount:cinematic?.length??0,revision,confirmRevision:false};
}

export async function prepareEditableCampaign(project:Project,review:Awaited<ReturnType<typeof reviewEditableCampaign>>){
  const imported=applyEditableCampaign(project,review);
  let next=await attachNativeCampaignMission(imported,review.activation,review.intro);
  const current=review.revision?campaignCompletionSequences(imported).local:undefined;
  for(const row of review.completionSequences.filter(item=>item.include)){
    const actions:LogicAction[]=[];
    for(const step of row.steps){
      if('delay' in step){actions.push({kind:'delay',seconds:step.delay});continue;}
      next=await connectObjectiveEvent(next,step.objective);
      const index=next.studio!.missions.findIndex(beat=>beat.id===step.objective);
      const scriptName=objectiveEvent(next,'gs_complete_'+(index+1));
      if(!scriptName)throw Error('Reconnect the objective for '+row.name+'.');
      actions.push({kind:'wakeScript',scriptName});
    }
    const doc=next.quickForge!,logic=logicDocument(doc);
    if(row.start!=='timer'&&(!row.target||logic.triggers.filter(area=>area.id===row.target).length!==1))
      throw Error('Choose a local area for '+row.name+'.');
    const existing=row.replace&&review.revision?row.existing:undefined;
    if(row.replace&&(!existing||current?.get(completionTargets(row))?.id!==existing.id))
      throw Error('The local objective sequence changed. Review the mission ZIP again.');
    if((!existing&&logic.rules.length>=32)||logic.manualSource!=null)throw Error('Enable visual events and make room for '+row.name+'.');
    if(imported.quickForge?.logic?.rules.some(rule=>rule.id!==existing?.id&&rule.actions.some(a=>a.kind==='wakeScript'&&actions.some(b=>b.kind==='wakeScript'&&a.scriptName.toLowerCase()===b.scriptName))))
      throw Error('A local sequence already completes an objective in '+row.name+'. Keep the local sequence or remove it before importing.');
    const updated:typeof logic.rules[number]={id:existing?.id??crypto.randomUUID(),name:row.name,enabled:true,once:true,actions,
      event:row.start==='timer'?{kind:'timer',seconds:row.seconds!}:{kind:row.start,triggerId:row.target}};
    if(existing)logic.rules=logic.rules.map(rule=>rule.id===existing.id?updated:rule);
    else logic.rules.push(updated);
    next={...next,quickForge:{...doc,logic}};
  }
  return next;
}

export function assembleHceekSourcePack(
  project: Pick<Project,'quickForge'|'studio'|'firefight'|'title'|'id'>,
  activation:Activation='none',
  includeIntro=attachedMissionIntro(project),
  events?:ScriptExport,
  selected:readonly string[]=[],
  editable?:string,
):HceekSourcePack {
  const {scripts,scriptDirectory,scenarioPath,hudFiles,startCommand,extras,linked}=planHceekSourcePack(project,activation,includeIntro,events,selected);
  const files:SourceFile[]=scripts.flatMap(script=>[
    {name:`${scriptDirectory}/${script.filename}`,contents:script.content},
    {name:`manifests/${script.filename}.json`,contents:scriptManifest(script,hudFiles[0]?.name)},
  ]);
  if(startCommand){
    files.push({name:`${scriptDirectory}/gs_bootstrap.hsc`,contents:startCommand==='(set gs_ff_start true)'?nativeRoundBootstrap:[
      '; REVIEW: opt-in Guilty Spark singleplayer bootstrap.',
      '; Loaded only when compiled into YOUR editable scenario.',
      '(script startup gs_bootstrap',
      ...(events?['  (sleep_until gs_logic_ready 1)']:[]),
      activation==='mission'?'  (sleep_until (> (list_count (players)) 0) 1)':'  (sleep 1)',
      '  '+startCommand,
      ')','',
    ].join('\r\n')});
  }
  for(const row of extras)files.push({name:scriptDirectory+'/'+row.filename,contents:row.content});
  const sourceFiles=files.filter(file=>file.name.endsWith('.hsc')).map(file=>file.name.slice(scriptDirectory.length+1));
  files.push(...hudFiles);
  if(editable)files.push({name:editableMissionPath,contents:editable});
  const manifest={schemaVersion:1,kind:'guilty-spark-h1a-hceek-script-tree',scenarioPath,
    completionSequences:editable?campaignCompletionSequences(project).sequences:undefined,
    scriptDirectory,activation,startCommand,campaignEventsOnLoad:!!events,sourceFiles,customSources:extras.filter(file=>!linked.includes(file)).map(row=>row.filename),objectiveEvents:linked.map(row=>row.filename),messageSources:hudFiles.map(file=>file.name),
    dependencies:scripts.flatMap(s=>s.dependencies),compiled:false,gameplayVerified:false,
    requires:['owner-provided editable tags','valid authored scenario AI encounters/camera points/trigger volumes',
      'Sapien legacy Compile Scripts or H1A auto script compile','actual cache build/game load'],
    safety:'Source files and review notes only. This download makes no changes to your game.'};
  files.push({name:'READ_ME_FIRST.json',contents:JSON.stringify(manifest,null,2)});
  files.push({name:'STAGING_INSTRUCTIONS.txt',contents:[
    'GUILTY SPARK - HALO 1 SCRIPT STAGING (SOURCE ONLY)',
    `Editable scenario: tags\\${scenarioPath}.scenario`,
    `Scripts source directory: ${scriptDirectory}`,
    ...(extras.length?['Custom files may start automatically and have additional dependencies. Review: '+extras.map(row=>row.filename).join(', ')]:[]),
    '1. Review ALL script sources and dependencies. Do not copy into an installed game.',
    '2. In your separate, backed-up Editing Kit workspace, place script files beneath the matching data/ directory.',
    '3. Create the referenced AI encounters, camera points and trigger volumes in the editable scenario first.',
    ...(scripts.some(script=>script.cameraPoints?.length)?[
      '   Use cameraPoints in each script manifest for positions and field of view. Orientation is yaw, pitch, roll in radians.',
      '   The source does not create the points. Keep one point per name.',
      ...(scripts.some(script=>script.playsIntro)?['   gs_mission.hsc includes gs_cinematic. Remove duplicate definitions from earlier script exports before compiling.']:[]),
    ]:[]),
    ...(events?.campaignLoadout?['   Set the starting loadout to gs_campaign_start using the weapons, ammunition and player settings in manifests/gs_logic.hsc.json.']:[]),
    ...(scripts.some(script=>script.scenarioPlan)?[
      '   Check scenarioPlan in manifests/gs_firefight.hsc.json for actors, counts, spawn areas and any required starting loadout.',
      '   Turn off automatic creation for these encounters. Place each group on navigable ground and check its firing positions.',
      '   Spawn area centers are placement guides. This ZIP does not create encounters or starting positions.',
    ]:[]),
    ...(hudFiles.length?['   Include '+hudFiles[0].name+' in the scenario HUD before compiling. Preserve existing messages and their order. Resolve any name conflicts first.']:[]),
    '4. Use a campaign or single-player scenario. Check for existing startup scripts before adding a new one.',
    ...(startCommand?['   gs_bootstrap.hsc starts the selected script when the level loads. Do not add a second automatic start.']:
      [events?'   Mission and cinematic scripts wait for manual activation.':'   Manual activation adds no startup script. See each script manifest for its start command.']),
    ...(events?['   gs_logic.hsc starts automatically. Match the scenario references in manifests/gs_logic.hsc.json before compiling.']:[]),
    '5. Legacy HEK: compile scripts through Sapien File > Compile Scripts; H1A toolset compiles during scenario processing.',
    '6. Run Tool/Invader build against a disposable build workspace, and test only a managed copy.',
    '7. A successful script parse or generated .map is NOT a game test. Preserve original hashes and collect evidence.',
    'NOT INCLUDED: scenario/HUD tags, bitmap/shader assets, compiled BSP, runtime, AI syncing or gameplay verification.',
    '',
  ].join('\r\n')});
  return {scenarioPath,scriptDirectory,files,bytes:sourceTreeZip(files),bootstrap:activation,gameplayVerified:false};
}
