import {inspectScenarioBindings,missionPlacesGroup,missionSpawnGroup} from '../src/scenarioBindings.ts';
import {createHash} from 'node:crypto';
import {unzipSync} from 'three/addons/libs/fflate.module.js';
import {defaultNativePlayerProfile} from '../src/firefight.ts';
import {projectMission,hasCampaignStartup,campaignScriptIds,withCampaignScripts,assembleHceekSourcePack,reviewCreatorScripts,creatorScriptZip} from '../src/hceekSourcePack.ts';
import assert from 'node:assert/strict';
import { blackEchoMission, connectBlackEchoObjectives, defaultBlackEchoOptions, emptyCreatorStudio } from '../src/creatorStudio.ts';
import { attachedMissionSettings, recoveredCampaignMission, exportHaloCeTransport, readNativeTransportSource, attachNativeCampaignMission, exportHaloCeMission, exportHaloCeCinematic, exportHaloCeFirefight, scriptManifest } from '../src/haloScript.ts';
{
 const doc={gameMode:'campaign',campaignEncounters:[{name:'guards',spawner:{respawnSeconds:10}}],
   logic:{rules:[{id:'fight',enabled:true,actions:[]},{id:'disabled',enabled:false,actions:[]}]}};
 const ids=campaignScriptIds(doc);
 assert.deepEqual(ids,['spawner-guards','fight']);
 assert.deepEqual(campaignScriptIds({...doc,logic:null}),['spawner-guards']);
 assert.deepEqual(campaignScriptIds({...doc,logic:{manualSource:'custom'}}),[]);
 const content='(script startup gs_logic_init (sleep 1))\n';
 const source={filename:'gs_logic.hsc',content,manual:false,dependencies:['ai_encounter:guards/source_squad','hud_message:gs_obj_test_0'],
   hudMessages:[{name:'gs_obj_test_0',text:'Secure the bridge'}],regions:ids.map(ruleId=>({ruleId})),sha256:createHash('sha256').update(content).digest('hex')};
 const pack=(override={})=>withCampaignScripts({scripts:[],errors:[],plannedCameras:[]},doc,{valid:true,logicPreview:{...source,...override}});
 doc.logic.devices=[{nativeName:'switch'}];doc.placements=[{nativeName:'SWITCH'}];
 await assert.rejects(pack({dependencies:['device_control:switch']}),/switch, SWITCH/);
 doc.placements=[];
 const zip=unzipSync(creatorScriptZip(await pack()));
 assert.equal(new TextDecoder().decode(zip[source.filename]),content);
 assert.equal(JSON.parse(new TextDecoder().decode(zip['READ_ME_FIRST.json'])).scripts[0].activation,'startup');
 const decode=bytes=>new TextDecoder('utf-16le').decode(bytes);
 assert.equal(decode(zip['gs_logic_messages.hmt']),'gs_obj_test_0=Secure the bridge\r\n');
 assert.deepEqual(JSON.parse(new TextDecoder().decode(zip['gs_logic.hsc.manifest.json'])).dependencies,source.dependencies);
 const loadoutDoc={gameMode:'campaign',name:'Landing',runtimeId:'mccSteam',startingProfile:defaultNativePlayerProfile()};
 assert.ok(hasCampaignStartup(loadoutDoc));
 assert.ok(!hasCampaignStartup({...loadoutDoc,logic:{manualSource:'manual'}}));
 assert.ok(hasCampaignStartup({...loadoutDoc,startingProfile:null,logic:{devices:[{}],rules:[]}}));
 const profileReport={valid:true,logicPreview:{...source,regions:[],dependencies:['starting_profile:gs_campaign_start'],hudMessages:[]}};
 const profileReview=await withCampaignScripts({scripts:[],errors:[],plannedCameras:[]},loadoutDoc,profileReport);
 const checkProfile=profile=>inspectScenarioBindings(profileReview.scripts,null,{...loadoutDoc,startingProfile:profile})[0];
 assert.equal(checkProfile(loadoutDoc.startingProfile).status,'presentInAuthoringSource');
 assert.equal(checkProfile({...loadoutDoc.startingProfile,primaryLoaded:1}).status,'absentInAuthoringSource');
 const profileFiles=unzipSync(assembleHceekSourcePack({quickForge:loadoutDoc},'none',false,profileReview.scripts[0]).bytes);
 assert.deepEqual(JSON.parse(new TextDecoder().decode(profileFiles['manifests/gs_logic.hsc.json'])).campaignLoadout,
  {...loadoutDoc.startingProfile,name:'gs_campaign_start'});
 await assert.rejects(withCampaignScripts({scripts:[]},{...loadoutDoc,startingProfile:null},profileReport),/loadout changed/);
 const kitProject={quickForge:{...doc,name:'Bridge',runtimeId:'haloCustomEdition'}};
 assert.throws(()=>assembleHceekSourcePack(kitProject),/Create a mission/);
 const events=(await pack()).scripts[0];
 const kit=unzipSync(assembleHceekSourcePack(kitProject,'none',false,events).bytes);
 assert.equal(new TextDecoder().decode(kit['data/levels/quickforge/bridge/scripts/gs_logic.hsc']),content);
 assert.equal(JSON.parse(new TextDecoder().decode(kit['READ_ME_FIRST.json'])).campaignEventsOnLoad,true);
 assert.equal(Object.keys(kit).some(n=>n.endsWith('gs_bootstrap.hsc')),false);
 assert.deepEqual(kit['gs_logic_messages.hmt'],zip['gs_logic_messages.hmt']);
 assert.throws(()=>assembleHceekSourcePack(kitProject,'none',false,{...events,activation:'manual'}),/Review the generated/);
 const missionKit={...kitProject,studio:{...emptyCreatorStudio(),missions:[{id:'go',title:'Go',objective:'Advance',trigger:'timer',timerSeconds:1,encounterName:''}]}};
 const staged=unzipSync(assembleHceekSourcePack(missionKit,'mission',false,events).bytes);
 const boot=new TextDecoder().decode(staged['data/levels/quickforge/bridge/scripts/gs_bootstrap.hsc']);
 assert.match(boot,/sleep_until gs_logic_ready[\s\S]+wake gs_mission/);
 assert.ok(staged['data/levels/quickforge/bridge/scripts/gs_mission.hsc']);
 assert.ok(staged['data/levels/quickforge/bridge/scripts/gs_logic.hsc']);
 const combined=await pack();
 combined.scripts.push({...combined.scripts[0],filename:'gs_mission.hsc',dependencies:['hud_message:gs_start'],hudMessages:[{name:'gs_start',text:'Deploy'}]});
 const mixed=unzipSync(creatorScriptZip(combined));
 assert.deepEqual(Object.keys(mixed).filter(name=>name.endsWith('.hmt')),['gs_scenario_messages.hmt']);
 assert.equal(decode(mixed['gs_scenario_messages.hmt']),'gs_obj_test_0=Secure the bridge\r\ngs_start=Deploy\r\n');
 const missing=await pack({hudMessages:[]});
 assert.throws(()=>creatorScriptZip(missing),/gs_obj_test_0 is missing/);
 for(const change of [{manual:true},{content:content+' '},{regions:[]}])await assert.rejects(pack(change),/could not be verified/);
}
const studio=emptyCreatorStudio();
studio.missions=[
  {id:'one',title:'First Contact',objective:'Move to the bridge',trigger:'triggerVolume',triggerRef:'gs_bridge',encounterName:''},
  {id:'two',title:'Elites',objective:'Clear',trigger:'encounterCleared',encounterName:'bridge/elites'},
  {id:'three',title:'Wait',objective:'Next',trigger:'timer',timerSeconds:2,encounterName:''},
  {id:'four',title:'Manually continue',objective:'Next',trigger:'manual',encounterName:''},
];
let exportResult=exportHaloCeMission(studio);
assert.ok(exportResult.content.includes('(script dormant gs_mission'));
assert.ok(exportResult.content.includes('(volume_test_objects gs_bridge (players))'));
assert.ok(exportResult.content.includes('(sleep_until (> (ai_living_count bridge/elites) 0) 15)'));
assert.ok(exportResult.content.includes('(sleep 60)'));
assert.ok(exportResult.content.includes('(global boolean gs_manual_4_done false)'));
assert.ok(exportResult.content.includes('(sleep_until gs_manual_4_done 15)'));
assert.ok(exportResult.content.includes('(script static void gs_complete_4'));
assert.equal(exportResult.dependencies.length,2);
assert.equal(exportResult.activation,'(wake gs_mission)');
assert.ok(!exportResult.content.includes('script startup void')); 
assert.equal(JSON.parse(scriptManifest(exportResult)).gameplayVerified,false);
studio.missions[1].encounterName='pwn" ) (ai_erase_all)';
assert.throws(()=>exportHaloCeMission(studio),/identifier/);
studio.missions[1].encounterName='bridge/elites';
studio.shots=[{id:'shot1',name:'Look',durationMs:1500,cameraPosition:[0,0,0],lookAt:[0,1,0],fov:60,subtitle:'',cameraMarker:'gs_intro'}];
const camera=exportHaloCeCinematic(studio);
assert.ok(camera.content.includes('(camera_set gs_intro 45)'));
assert.ok(camera.content.includes('(camera_control false)'));
studio.shots[0].cameraMarker=undefined;
assert.throws(()=>exportHaloCeCinematic(studio),/cutscene camera point/);
const config={schemaVersion:1,waves:[{id:'w',name:'Test',groups:[{enemyId:'elite',count:2}],boss:false,scoreMultiplierMilli:1000}],
  enemies:[{id:'elite',name:'Elite',actorVariantPath:'characters/elite',points:100}],rounds:2,endless:false,maxAlive:8,intermissionMs:2000};
const firefight=exportHaloCeFirefight(config);
assert.ok(firefight.content.includes('(ai_place gs_w01_g01)'));
assert.equal(firefight.content.split('(gs_wave_01)').length,3);
assert.equal(firefight.dependencies.length,1);
assert.ok(firefight.content.includes('(script dormant gs_firefight'));
assert.equal(firefight.activation,'(wake gs_firefight)');
assert.throws(()=>exportHaloCeFirefight({...config,endless:true}),/Endless/);
assert.throws(()=>exportHaloCeFirefight({...config,waves:[{...config.waves[0],groups:[{enemyId:'elite',count:9}]}]}),/starting actors/);
console.log('PASS: CE HaloScript authoring, validated scenario refs, cutscene points, finite AI waves, anti-injection, dependency manifest');

// Optional objectives must gate the actual native AI/HUD/wait instructions,
// not merely annotate a mission plan. Required native bindings stay explicit.
const operation=emptyCreatorStudio();let beatId=0;operation.missions=blackEchoMission(()=>`black_echo_${++beatId}`);
const optional=exportHaloCeMission(operation),gate=optional.content.indexOf('(if (volume_test_objects be_containment (players)) (begin'),spawn=optional.content.indexOf('(ai_place be_flood)'),end=optional.content.indexOf('  ))',spawn),next=optional.content.indexOf('(ai_place be_defense)');
assert.ok(gate>=0&&gate<spawn&&spawn<end&&end<next);assert.ok(optional.content.indexOf('(hud_set_objective_text gs_mission_obj_5)',gate)<spawn);
assert.ok(optional.dependencies.includes('trigger_volume:be_containment'));
assert.ok(optional.content.includes('(ai_set_team be_marines human)'));assert.ok(optional.content.includes('(ai_follow_target_players be_marines)'));
assert.ok(optional.content.includes('(sleep_until (or (< (ai_living_count be_marines) 1) (and (volume_test_objects_all be_survivors (ai_actors be_marines)) (volume_test_objects be_survivors (players)))) 15)'));
assert.ok(optional.content.includes('(hud_set_objective_text gs_mission_fail_2)'));assert.ok(optional.content.includes('(sleep_until false 15)'));assert.ok(optional.content.includes('(sleep_until gs_manual_4_done 15)'));assert.ok(optional.content.includes('(sleep_until gs_manual_7_done 15)'));assert.ok(!optional.content.includes('(volume_test_objects be_artifact (players))'));
operation.missions[1].escortRequiresPlayer=undefined;
assert.ok(!exportHaloCeMission(operation).content.includes('(volume_test_objects be_survivors (players))'));
assert.ok(optional.dependencies.includes('ai_encounter:be_marines'));assert.ok(optional.dependencies.includes('trigger_volume:be_survivors'));assert.ok(!optional.content.includes('(volume_test_objects be_extract (players))'));
assert.ok(!optional.content.includes('(game_won)'));assert.ok(!optional.content.includes('(sleep 18000)'));
const body=optional.content.split(/\r?\n/).filter(line=>!line.trimStart().startsWith(';')).join('');assert.equal([...body].filter(c=>c==='(').length,[...body].filter(c=>c===')').length);
operation.missions[4].conditionVolume='';assert.throws(()=>exportHaloCeMission(operation),/condition volume/);
operation.missions[4].conditionVolume='be_containment';operation.missions[6].conditionVolume='be_exit_choice';operation.missions[6].completeMission=true;assert.throws(()=>exportHaloCeMission(operation),/final beat/);
console.log('PASS: Black Echo starter, optional native objective guard, HUD/AI gating, source bindings and safe conditional completion');

// Cues are actual native instructions inside the optional branch. Completion
// audio must follow its guarded encounter wait and precede native progression.
const radio=emptyCreatorStudio();radio.missions=[{id:'radio',title:'Evac',objective:'Defend',trigger:'encounterCleared',encounterName:'defense',conditionVolume:'evac',
 soundCue:{importId:'owned_sound',soundPath:'gs_assets_owned/sound/radio distress',phase:'complete',gain:.5,delayMs:500,caption:'Evac is ready.'}}];
const cue=exportHaloCeMission(radio),cleared=cue.content.indexOf('(sleep_until (= (ai_living_count defense) 0) 15)'),audio=cue.content.indexOf('(sound_impulse_start "gs_assets_owned\\sound\\radio distress" none 0.5)');
assert.ok(audio>cleared);assert.ok(cue.content.indexOf('(hud_set_help_text gs_mission_cue_1)')>cleared);
assert.ok(cue.content.includes('(sleep 15)'));assert.ok(cue.content.includes('(sleep_until (<= (sound_impulse_time "gs_assets_owned\\sound\\radio distress") 0) 1 18000)'));
assert.ok(cue.dependencies.includes('sound:gs_assets_owned/sound/radio distress'));assert.ok(cue.dependencies.includes('hud_message:gs_mission_cue_1'));
assert.ok(cue.content.indexOf('(show_hud_help_text false)',audio)<cue.content.indexOf('  ))',audio));
radio.missions[0].soundCue.soundPath='sound/" ) (quit)';assert.throws(()=>exportHaloCeMission(radio),/Invalid mission beat/);
console.log('PASS: native mission radio timing, captions, optional branch, exact sound dependencies and unsafe-path refusal');


// Same authored campaign for the offline archive checks and optional native compiler pass.
const shots=[{id:'intro_a',name:'Approach',durationMs:1000,cameraPosition:[1,2,3],lookAt:[4,6,3],fov:60,subtitle:'Rehearsal notes',roll:12},
 {id:'intro_b',name:'Ridge',durationMs:1500,cameraPosition:[25,0,3],lookAt:[29,0,1],fov:70,subtitle:'',easing:'cut'}];
const prepared=await attachNativeCampaignMission({studio:{...emptyCreatorStudio(),shots,missions:[{id:'move',title:'Move out',objective:'Advance',trigger:'timer',timerSeconds:1,encounterName:''}]},
 quickForge:{gameMode:'campaign',runtimeId:'haloCustomEdition',startingProfile:{},logic:{schemaVersion:1,triggers:[],devices:[],rules:[],handwrittenSources:[]}}},'startup',true);
{
 const saved=JSON.parse(JSON.stringify(await attachNativeCampaignMission(prepared,'manual',true)));
 const settings=attachedMissionSettings(saved.quickForge);
 assert.deepEqual(settings,{activation:'manual',intro:true});
 const revised=await attachNativeCampaignMission(saved,settings.activation,settings.intro);
 const content=project=>project.quickForge.logic.handwrittenSources[0].content;
 assert.equal(content(revised),content(saved));
 assert(!content(revised).includes('(script startup gs_mission_bootstrap'));
 assert.deepEqual(attachedMissionSettings(prepared.quickForge),{activation:'startup',intro:true});
 assert(content(prepared).includes('(script startup gs_mission_bootstrap'));
 const doc=structuredClone(prepared.quickForge);
 doc.logic.handwrittenSources.push(doc.logic.handwrittenSources[0]);
 assert.deepEqual(attachedMissionSettings(doc),{activation:'manual',intro:false});
 doc.logic.handwrittenSources=[];
 assert.equal(attachedMissionSettings(doc).activation,'startup');
 assert.equal(attachedMissionSettings({...doc,native:true}).activation,'manual');
 console.log('PASS: manual campaign and intro survive project serialization and re-preparation');
}
{
 const source={studio:{...emptyCreatorStudio(),missions:[{id:'start',title:'Enter',objective:'Go to the dock',trigger:'triggerVolume',triggerRef:'dock',encounterName:''},
   {id:'clear',title:'Defend',objective:'Clear the dock',trigger:'encounterCleared',encounterName:'guards'}]},
   quickForge:{gameMode:'campaign',runtimeId:'haloCustomEdition',startingProfile:{},campaignEncounters:[{name:'guards',startActive:false}],
     logic:{schemaVersion:1,triggers:[{nativeName:'dock'}],devices:[],rules:[],handwrittenSources:[]}}};
 const prepare=()=>attachNativeCampaignMission(source,'startup',false);
 const startup=()=>missionArchive(source,'mission',false);
 assert.match(startup().source('gs_bootstrap.hsc'),/sleep_until .*list_count .*players.*\r\n  \(wake gs_mission\)/);
 const [area]=source.quickForge.logic.triggers.splice(0);
 assert.throws(startup,/trigger_volume:dock/);
 assert.equal(missionArchive(source,'none',false).info.startCommand,null);
 source.quickForge.logic.triggers.push(area);
 await prepare();
 source.quickForge.logic.triggers.push({nativeName:'DOCK'});
 assert.throws(startup,/ambiguous/i);
 assert.throws(()=>projectMission(source),/dock, DOCK/);
 assert.throws(()=>creatorScriptZip(reviewCreatorScripts(source)),/dock, DOCK/);
 assert.throws(()=>missionArchive(source,'none',false),/dock, DOCK/);
 source.quickForge.logic.triggers[1].nativeName='dock';
 assert.throws(()=>projectMission(source),/dock, dock/);
 source.quickForge.logic.triggers[1].nativeName='DOCK';
 await assert.rejects(prepare,/ambiguous/i);
 source.quickForge.logic.triggers.pop();
 source.quickForge.campaignEncounters.push({name:'Guards'});
 assert.throws(startup,/Multiple groups/);
 assert.throws(()=>projectMission(source),/guards, Guards/);
 assert.throws(()=>missionArchive(source,'none',false),/guards, Guards/);
 await assert.rejects(prepare,/Multiple groups/);
 source.quickForge.campaignEncounters.pop();
 source.quickForge.campaignEncounters[0].startActive=true;
 assert.throws(startup,/automatic creation/);
 await assert.rejects(prepare,/automatic creation/);
 const group=source.quickForge.campaignEncounters[0];
 group.spawner={group:'patrol',minimum:1,respawnSeconds:15,health:2,weapon:'weapons/pistol/pistol'};
 assert(missionPlacesGroup(source.studio.missions,'guards'));
 assert(!missionPlacesGroup(source.studio.missions,'guard'));
 assert.throws(startup,/Let the mission spawn/);
 const original=structuredClone(group);
 const transferred=missionSpawnGroup(group);
 assert.deepEqual(group,original);
 assert.deepEqual(transferred,{...group,startActive:false,spawner:{group:'patrol',health:2,weapon:'weapons/pistol/pistol'}});
 Object.assign(group,transferred);
 await prepare();
 startup();
 Object.assign(group,{count:2,difficulty:{normal:1,insane:2}});
 const rule={id:'other',name:'East gate',enabled:true,once:true,event:{kind:'timer',seconds:5},
   actions:[{kind:'timedEncounter',encounterName:'sentries',additionalGroups:['guards'],seconds:30}]};
 source.quickForge.logic.rules.push(rule);
 assert.throws(startup,/East gate/);
 await assert.rejects(prepare,/East gate/);
 rule.enabled=false;
 await prepare();
 rule.enabled=true;
 rule.actions=[{kind:'waitForEncounterClear',encounterName:'guards'}];
 await prepare();
 group.difficulty.insane=0;
 assert.throws(startup,/every difficulty/);
 await assert.rejects(prepare,/every difficulty/);
 group.difficulty.insane=2;
 const rescue=source.studio.missions[1];
 Object.assign(rescue,{trigger:'escort',triggerRef:'dock',minimumSurvivors:2,escortFailure:'continue',escortRequiresPlayer:true});
 assert.throws(startup,/Survivor minimum/);
 await assert.rejects(prepare,/Survivor minimum/);
 rescue.minimumSurvivors=1;
 startup();
 rule.actions=[{kind:'aiPlace',encounterName:'guards'}];
 await assert.rejects(prepare,/East gate/);
 assert.throws(startup,/East gate/);
 source.quickForge.logic.rules.pop();
 await prepare();
 console.log('PASS: mission spawn ownership, timed secondary groups, rescue respawns and empty difficulty checks');
 source.studio.missions.push({...rescue,id:'duplicate'});
 assert.throws(startup,/one mission spawn owner/);
 await assert.rejects(prepare,/one mission spawn owner/);
 assert.deepEqual(source.quickForge.logic.handwrittenSources,[]);
 console.log('PASS: campaign preparation refuses conflicting areas and encounters without modifying source');
}
const introSource=prepared.quickForge.logic.handwrittenSources[0].content;
assert.equal(createHash('sha256').update(introSource).digest('hex'),'cfb4e7abfba97c77d48d8fb6c7821421ba9311fdc61bf9e9727050a473c32be9','Legacy reviewed intro must remain byte-identical');
const sceneProject=structuredClone(prepared);sceneProject.studio.missions[0].cinematicCue={firstShotId:'intro_a',lastShotId:'intro_b',phase:'complete'};sceneProject.studio.missions[0].completeMission=true;
const scenes=await attachNativeCampaignMission(sceneProject,'startup',false),sceneSource=scenes.quickForge.logic.handwrittenSources[0].content;
assert.ok(!sceneSource.includes('(script static void gs_cinematic'));assert.ok(sceneSource.indexOf('(gs_scene_1)')<sceneSource.indexOf('(game_won)'));
const combinedProject=structuredClone(scenes);combinedProject.studio.shots[0].name='  (sleep_until gs_logic_ready 1)';
const combined=await attachNativeCampaignMission(combinedProject,'startup',true),combinedSource=combined.quickForge.logic.handwrittenSources[0].content;
assert.ok(combinedSource.slice(combinedSource.indexOf('(script dormant gs_mission')).includes('  (sleep_until gs_logic_ready 1)\r\n  (sleep_until (> (list_count (players)) 0) 1)\r\n  (gs_cinematic)'));

// Inspect the bytes handed to the creator, independent of the ZIP writer.
function missionArchive(project,mode,includeIntro){
 const pack=assembleHceekSourcePack({...project,quickForge:{...project.quickForge,name:'Intro'}},mode,includeIntro);
 const files=unzipSync(pack.bytes);
 const parse=name=>JSON.parse(Buffer.from(files[name]).toString('utf8'));
 const source=name=>Buffer.from(files[pack.scriptDirectory+'/'+name]).toString('utf8');
 return {files,manifest:parse('manifests/gs_mission.hsc.json'),info:parse('READ_ME_FIRST.json'),source};
}
for(const [project,hasIntro,hasScene] of [[prepared,true,false],[scenes,false,true],[combined,true,true]]){
 const snapshot=JSON.stringify(project),studioReview=reviewCreatorScripts(project);
 assert.deepEqual(studioReview.errors,[]);
 const flat=unzipSync(creatorScriptZip(studioReview));
 for(const mode of ['none','mission']){
  const {files,manifest,info,source}=missionArchive(project,mode);
  const mission=source('gs_mission.hsc');
  assert.equal(mission,Buffer.from(flat['gs_mission.hsc']).toString('utf8'));
  assert.deepEqual(manifest,JSON.parse(Buffer.from(flat['gs_mission.hsc.manifest.json']).toString('utf8')));
  assert.equal(info.sourceFiles.includes('gs_cinematic.hsc'),!hasIntro);
  assert.equal(Object.hasOwn(flat,'gs_cinematic.hsc'),!hasIntro);
  assert.equal(info.sourceFiles.includes('gs_bootstrap.hsc'),mode==='mission');
  if(mode==='mission')assert.match(source('gs_bootstrap.hsc'),/\(wake gs_mission\)/);
  assert(!mission.includes('(script startup'));
  assert(!/^  \(sleep_until gs_logic_ready/m.test(mission));
  assert.equal(manifest.playsIntro===true,hasIntro);
  assert.deepEqual(manifest.cameraPoints.map(point=>point.name),['gs_cs_001','gs_cs_002']);
  assert.deepEqual(manifest.cameraPoints[0].position,[1,2,3]);
  const degrees=n=>n*180/Math.PI;
  const [yaw,pitch,roll]=manifest.cameraPoints[0].orientationRadians.map(degrees);
  assert(Math.abs(yaw-53.13010235)<.000001&&pitch===0&&Math.abs(roll-12)<.000001);
  assert(Math.abs(degrees(manifest.cameraPoints[1].fovRadians)-70)<.000001);
  assert.equal(Object.keys(files).filter(name=>name.endsWith('.hsc')).length,info.sourceFiles.length);
  assert.equal((mission.match(/\(script static void gs_cinematic\b/g)??[]).length,Number(hasIntro));
  assert.equal((mission.match(/^  \(gs_cinematic\)\r?$/gm)??[]).length,Number(hasIntro));
  if(hasIntro)assert.match(mission,/\(script dormant gs_mission\r\n  \(sleep 1\)\r\n  \(sleep_until \(> \(list_count \(players\)\) 0\) 1\)\r\n  \(gs_cinematic\)/);
  if(hasScene)assert(mission.indexOf('(gs_scene_1)')>=0&&mission.indexOf('(gs_scene_1)')<mission.indexOf('(game_won)'));
  const sequences=Number(hasIntro)+Number(hasScene);
  for(const instruction of ['(camera_set gs_cs_001 0)','(camera_set gs_cs_002 0)','(player_enable_input false)','(player_enable_input true)'])
    assert.equal(mission.split(instruction).length-1,sequences,instruction);
 }
 assert.equal(JSON.stringify(project),snapshot);
}
assert.equal(missionArchive(combined,'mission',false).manifest.playsIntro,undefined);
assert.equal(missionArchive(scenes,'mission',true).manifest.playsIntro,true);
for(const [patch,issue] of [
 [{shots:[]},/camera shots/],
 [{shots:shots.map(shot=>({...shot,cameraMarker:'same'}))},/unique/],
 [{shots:[{...shots[0],lookAt:shots[0].cameraPosition}]},/distinct/],
 [{engineMachinima:{enabled:true}},/Disable in-game recording/],
]){
 const project={...prepared,studio:{...prepared.studio,...patch}};
 assert.throws(()=>missionArchive(project,'mission'),issue);
 assert.throws(()=>creatorScriptZip(reviewCreatorScripts(project)),issue);
}
assert.throws(()=>missionArchive({...scenes,quickForge:{...scenes.quickForge,native:{}}},'mission'),/existing cutscene camera point/);
console.log('PASS: preserved native intro bytes, six mission archive variants, exact camera points and shot controls, recovered marker refusal');

// Explicit opt-in native syntax/readback smoke using installed tools and an
// original generated tone. No SDK, existing tags or game runtime are modified.
if(["1","scene"].includes(process.env.SPARK_NATIVE_MISSION_AUDIO)) {
 const fs=await import('node:fs/promises'),sync=await import('node:fs'),path=await import('node:path'),crypto=await import('node:crypto');
 const {withDevelopmentWorkspace,runDevelopmentCommand}=await import('./native-qa-storage.mjs');
 const tools=path.resolve(process.env.SPARK_QA_INVADER??'tools/invader');
 await withDevelopmentWorkspace('frontend-native-mission-audio',async context=>{
  const work=await fs.mkdtemp(path.join(context.directory,'native-mission-')),tags=path.join(work,'tags'),data=path.join(work,'data'),scenario='levels/radio/radio';
  await fs.mkdir(path.join(tags,'levels/radio'),{recursive:true});await fs.mkdir(path.join(data,path.dirname(scenario),'scripts'),{recursive:true});await fs.mkdir(path.join(data,'sound/radio'),{recursive:true});
  const run=async(tool,args,capture=false)=>{
   const output=path.join(work,'readback.txt');let fd;
   try{if(capture)fd=sync.openSync(output,'w');await runDevelopmentCommand(path.join(tools,tool+'.exe'),['-t',tags,...args],context,capture?{stdio:['ignore',fd,'inherit']}:{ });}
   finally{if(fd!==undefined)sync.closeSync(fd);}
   return capture?(await fs.readFile(output,'utf8')).trim():'';
  };
  const samples=4410,wave=Buffer.alloc(44+samples*2);wave.write('RIFF');wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(22050,24);wave.writeUInt32LE(44100,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(samples*2,40);
  for(let i=0;i<samples;i++)wave.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*440/22050)*1000),44+i*2);
  await fs.writeFile(path.join(data,'sound/radio/tone.wav'),wave);
  await run('invader-sound',['-d',data,'-c','scripted_dialog_force_unspatialized','-F','16-bit_pcm','-j','1','sound/radio']);
  const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex'),results=[];
  const introScenario='levels/intro/intro';await fs.mkdir(path.join(tags,'levels/intro'),{recursive:true});await fs.mkdir(path.join(data,'levels/intro/scripts'),{recursive:true});
  await fs.writeFile(path.join(data,'levels/intro/scripts/gs_logic.hsc'),'(global boolean gs_logic_ready true)\n');
  await run('invader-edit',['-N','-S','type','singleplayer',introScenario+'.scenario']);
  for(const [i,shot] of shots.entries()){
   const d=shot.lookAt.map((value,axis)=>value-shot.cameraPosition[axis]),length=Math.hypot(...d),angles=[Math.atan2(d[1],d[0]),Math.asin(d[2]/length),(shot.roll??0)*Math.PI/180],prefix='cutscene_camera_points['+i+']';
   await run('invader-edit',['-I','cutscene_camera_points','1','end','-S',prefix+'.name','gs_cs_'+String(i+1).padStart(3,'0'),'-S',prefix+'.position',shot.cameraPosition.join(','),'-S',prefix+'.orientation',angles.join(','),'-S',prefix+'.field_of_view',String(shot.fov*Math.PI/180),introScenario+'.scenario']);
  }
  const voiced=structuredClone(sceneProject);
  voiced.nativeAssetImports=[{id:'owned_sound',tagClass:'snd!',nativePath:'sound/radio'}];
  voiced.studio.missions[0].soundCue={importId:'owned_sound',soundPath:'sound/radio',phase:'scene',gain:.5,delayMs:500,caption:''};
  const synced=await attachNativeCampaignMission(voiced,'startup',false);
  const syncedSource=synced.quickForge.logic.handwrittenSources.find(file=>file.filename==='gs_mission.hsc').content;
  assert.match(syncedSource,/sound_impulse_start "sound\\radio" none 0.5\)\s+\(gs_scene_1\)\s+\(sleep_until \(<= \(sound_impulse_time/);
  await fs.writeFile(path.join(data,'levels/intro/scripts/gs_mission.hsc'),syncedSource);
  for(const engine of ['gbx-custom','mcc-cea','xbox-ntsc']){
   await run('invader-script',['-d',data,'-E','-g',engine,introScenario]);
   const names=await run('invader-edit',['-G','scripts[*].name',introScenario+'.scenario'],true);
   assert.deepEqual(new Set(names.split(/\r?\n/)),new Set(['gs_scene_1','gs_mission','gs_mission_bootstrap']));
   console.log('Scene audio compiled',engine,await hash(path.join(tags,introScenario+'.scenario')));
  }
  if(process.env.SPARK_NATIVE_MISSION_AUDIO==="scene")return;
  const template=process.env.SPARK_NATIVE_MISSION_TEMPLATE;if(!template)throw Error('Provide an owned authored scenario containing extraction_activate for this opt-in native compiler test; read-only name-table safeguards remain enabled.');
  const templateInfo=await fs.lstat(template);assert.ok(templateInfo.isFile()&&!templateInfo.isSymbolicLink()&&templateInfo.size<=2*1024*1024);
  const templateHash=crypto.createHash('sha256').update(await fs.readFile(template)).digest('hex');
  await fs.copyFile(template,path.join(tags,scenario+'.scenario'),sync.constants.COPYFILE_EXCL);
  await run('invader-edit',['-S','type','singleplayer','-I','trigger_volumes','1','end','-S','trigger_volumes[0].name','radio_area','-I','encounters','1','end','-S','encounters[0].name','survivors',scenario+'.scenario']);
  // Reuse existing authored names; never disable the native table safeguard.
  const nativeNames=(await run('invader-edit',['-G','object_names[*].name',scenario+'.scenario'],true)).split(/\r?\n/),activationNameIndex=nativeNames.indexOf('extraction_activate');
  assert.ok(activationNameIndex>=0&&nativeNames.lastIndexOf('extraction_activate')===activationNameIndex);
  const nativeControls=(await run('invader-edit',['-G','controls[*].name',scenario+'.scenario'],true)).split(/\r?\n/).map(Number),activationControlIndex=nativeControls.indexOf(activationNameIndex);
  assert.ok(activationControlIndex>=0&&nativeControls.lastIndexOf(activationNameIndex)===activationControlIndex);
  const routePosition='2,2,2',routeName='gs_test_rescue_route';
  const routeIndex=Number(await run('invader-edit',['-C','command_lists',scenario+'.scenario'],true));
  assert.ok(Number.isInteger(routeIndex)&&routeIndex>=0&&routeIndex<256);
  const commandList='command_lists['+routeIndex+']';
  await run('invader-edit',['-I','command_lists','1','end','-S',commandList+'.name',routeName,
   '-I',commandList+'.commands','1','end','-I',commandList+'.points','1','end',
   '-S',commandList+'.commands[0].atom_type','go_to','-S',commandList+'.commands[0].atom_modifier','1',
   '-S',commandList+'.commands[0].point_1','0','-S',commandList+'.points[0].position',routePosition,scenario+'.scenario']);
  const native=emptyCreatorStudio();native.missions=[{id:'native_radio',title:'Native cue',objective:'Native syntax only',trigger:'manual',encounterName:'',conditionVolume:'radio_area',conditionGroup:'native_route',
   soundCue:{importId:'owned_sound',soundPath:'sound/radio',phase:'start',gain:.5,delayMs:500,caption:'Radio: native cue.'}},
   {id:'escort',title:'Native escort',objective:'Native syntax only',trigger:'escort',encounterName:'survivors',triggerRef:'radio_area',minimumSurvivors:1,escortFailure:'continue',escortRequiresPlayer:true,escortRoute:routeName},
   {id:'native_complete',title:'Complete',objective:'Manual gate',trigger:'manual',encounterName:'',conditionVolume:'radio_area',conditionGroup:'native_route',conditionOutside:true,soundCue:{importId:'owned_sound',soundPath:'sound/radio',phase:'complete',gain:1,delayMs:0,caption:''}},
   {id:'terminal',title:'Restore communications',objective:'Native syntax only',trigger:'deviceActivated',encounterName:'',triggerRef:'extraction_activate'},
   {id:'rescue_success',title:'Success path',objective:'Native syntax only',trigger:'manual',encounterName:'',conditionVolume:'radio_area',conditionGroup:'native_route',conditionResult:{beatId:'escort',failed:false}},
   {id:'rescue_failure',title:'Failure path',objective:'Native syntax only',trigger:'manual',encounterName:'',conditionResult:{beatId:'escort',failed:true}}];
  // Compile the bytes a creator receives. Expectations below never supply compiler inputs.
  const review=reviewCreatorScripts({studio:native});assert.deepEqual(review.errors,[]);
  const exported=unzipSync(creatorScriptZip(review)),hudFile='gs_mission_messages.hmt';
  const source=Buffer.from(exported['gs_mission.hsc']),hudSource=Buffer.from(exported[hudFile]);
  const manifest=JSON.parse(Buffer.from(exported['gs_mission.hsc.manifest.json']).toString('utf8'));
  const expectedMessages=[
   {name:'gs_mission_cue_1',text:'Radio: native cue.'},
   {name:'gs_mission_fail_2',text:'Rescue failed: not enough survivors. Continuing the operation.'},
  ];
  assert.deepEqual(JSON.parse(Buffer.from(exported['READ_ME_FIRST.json']).toString('utf8')).messageSources,[hudFile]);
  assert.equal(manifest.hudMessages.sourceFile,hudFile);
  assert.deepEqual(manifest.hudMessages.messages,expectedMessages);
  assert.equal(hudSource.readUInt16LE(0),0xfeff);
  assert.deepEqual(hudSource.subarray(2).toString('utf16le').split('\r\n'),[...expectedMessages.map(({name,text})=>name+'='+text),'']);
  for(const {name} of expectedMessages)assert.ok(source.includes(name),'Mission script missing '+name);
  await fs.writeFile(path.join(data,path.dirname(scenario),'scripts/gs_mission.hsc'),source);
  await fs.writeFile(path.join(data,'levels/radio_messages.hmt'),hudSource);
  await run('invader-string',['-d',data,'-T','hud_message_text','levels/radio_messages']);
  await run('invader-edit',['-S','hud_messages','levels/radio_messages.hud_message_text',scenario+'.scenario']);
  for(const engine of ['gbx-custom','mcc-cea','xbox-ntsc']){
   await run('invader-script',['-d',data,'-E','-g',engine,scenario]);
   assert.equal(await run('invader-edit',['-G',commandList+'.name',scenario+'.scenario'],true),routeName);
   assert.equal(await run('invader-edit',['-G',commandList+'.commands[0].atom_modifier',scenario+'.scenario'],true),'1');
   assert.deepEqual((await run('invader-edit',['-G',commandList+'.points[0].position',scenario+'.scenario'],true)).split(',').map(Number),routePosition.split(',').map(Number));
   const count=await run('invader-edit',['-C','scripts',scenario+'.scenario'],true);assert.equal(count,'5');
   const names=await run('invader-edit',['-G','scripts[*].name',scenario+'.scenario'],true);
   for(const name of ['gs_complete_1','gs_complete_3','gs_complete_5','gs_complete_6','gs_mission'])assert.ok(names.split(/\r?\n/).includes(name));
   const globals=await run('invader-edit',['-G','globals[*].name',scenario+'.scenario'],true);
   assert.deepEqual(new Set(globals.split(/\r?\n/)),new Set(['gs_branch_1_ready','gs_branch_1_inside','gs_result_2_done','gs_result_2_failed','gs_manual_1_done','gs_manual_3_done','gs_manual_5_done','gs_manual_6_done']));
   results.push({engine,scriptCount:Number(count),names:names.split(/\r?\n/),globals:globals.split(/\r?\n/),scenarioSha256:await hash(path.join(tags,scenario+'.scenario'))});
  }
  // Same owned native fixture: compile real ownership and the documented dormant callback.
  await fs.mkdir(path.join(tags,'weapons'),{recursive:true});await run('invader-edit',['-N','weapons/technology.weapon']);
  const settled=emptyCreatorStudio();settled.missions=[{id:'collect',title:'Collect',objective:'Owned weapon',trigger:'weaponOwned',weaponPath:'weapons/technology',encounterName:''},{id:'return',title:'Return',objective:'Native settlement',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:''}];
  assert.throws(()=>exportHaloCeMission(settled),/Forerunner/);
  await fs.writeFile(path.join(data,path.dirname(scenario),'scripts/gs_mission.hsc'),exportHaloCeMission(settled,{forerunner:true}).content);
  await run('invader-script',['-d',data,'-E','-g','gbx-custom',scenario]);
  const settledNames=await run('invader-edit',['-G','scripts[*].name',scenario+'.scenario'],true);assert.deepEqual(new Set(settledNames.split(/\r?\n/)),new Set(['gs_mission','forerunner_extraction_complete']));
  const settledGlobals=await run('invader-edit',['-G','globals[*].name',scenario+'.scenario'],true);assert.deepEqual(new Set(settledGlobals.split(/\r?\n/)),new Set(['gs_collector_1','gs_collected_1','gs_extraction_armed','gs_settled_2']));
  console.log('PASS: native CE ownership/settled callback syntax and independent script/global readback',await hash(path.join(tags,scenario+'.scenario')));
  await fs.writeFile(path.join(data,path.dirname(scenario),'scripts/gs_mission.hsc'),source);
  // Compile the actual prepared mission body, including its player wait and intro.
  // Reuse this bounded native fixture; no SDK or playable-map claim.
  await fs.writeFile(path.join(data,'levels/intro/scripts/gs_mission.hsc'),introSource);
  const introResults=[];
  for(const engine of ['gbx-custom','mcc-cea','xbox-ntsc']){
   await run('invader-script',['-d',data,'-E','-g',engine,introScenario]);
   const names=(await run('invader-edit',['-G','scripts[*].name',introScenario+'.scenario'],true)).split(/\r?\n/);assert.deepEqual(new Set(names),new Set(['gs_cinematic','gs_mission','gs_mission_bootstrap']));
   const values=await run('invader-edit',['-G','cutscene_camera_points[0].position','-G','cutscene_camera_points[1].position','-G','cutscene_camera_points[0].field_of_view',introScenario+'.scenario'],true);const parts=values.split(/\r?\n/);assert.deepEqual(parts.slice(0,2),['1.000000,2.000000,3.000000','25.000000,0.000000,3.000000']);assert.ok(Math.abs(Number(parts[2])-60)<.0001);
   introResults.push({engine,names,scenarioSha256:await hash(path.join(tags,introScenario+'.scenario'))});
  }
  await fs.writeFile(path.join(data,'levels/intro/scripts/gs_mission.hsc'),sceneSource);const sceneResults=[];
  for(const engine of ['gbx-custom','mcc-cea','xbox-ntsc']){
   await run('invader-script',['-d',data,'-E','-g',engine,introScenario]);const names=(await run('invader-edit',['-G','scripts[*].name',introScenario+'.scenario'],true)).split(/\r?\n/);assert.deepEqual(new Set(names),new Set(['gs_scene_1','gs_mission','gs_mission_bootstrap']));
   sceneResults.push({engine,names,scenarioSha256:await hash(path.join(tags,introScenario+'.scenario'))});
  }
  await fs.writeFile(path.join(data,'levels/intro/scripts/gs_mission.hsc'),combinedSource);const combinedResults=[];
  for(const engine of ['gbx-custom','mcc-cea','xbox-ntsc']){
   await run('invader-script',['-d',data,'-E','-g',engine,introScenario]);const names=(await run('invader-edit',['-G','scripts[*].name',introScenario+'.scenario'],true)).split(/\r?\n/);assert.deepEqual(new Set(names),new Set(['gs_cinematic','gs_scene_1','gs_mission','gs_mission_bootstrap']));
   combinedResults.push({engine,names,scenarioSha256:await hash(path.join(tags,introScenario+'.scenario'))});
  }
  // Compile precisely the two script files unpacked from the creator's ZIP.
  // No project global or retained QuickForge script can satisfy a missing reference here.
  const staged=missionArchive(combined,'mission'),archiveData=path.join(work,'archive-data');
  const scriptFolder=path.join(archiveData,'levels/intro/scripts');
  await fs.mkdir(scriptFolder,{recursive:true});
  assert.deepEqual(staged.info.sourceFiles.sort(),['gs_bootstrap.hsc','gs_mission.hsc']);
  for(const filename of ['gs_mission.hsc','gs_bootstrap.hsc'])
    await fs.writeFile(path.join(scriptFolder,filename),staged.files[staged.info.scriptDirectory+'/'+filename],{flag:'wx'});
  const archiveResults=[];
  for(const engine of ['gbx-custom','mcc-cea']){
   await run('invader-script',['-d',archiveData,'-E','-g',engine,introScenario]);
   const names=(await run('invader-edit',['-G','scripts[*].name',introScenario+'.scenario'],true)).trim().split(/\r?\n/);
   assert.deepEqual(names.sort(),['gs_bootstrap','gs_cinematic','gs_mission','gs_scene_1']);
   archiveResults.push({engine,names,scenarioSha256:await hash(path.join(tags,introScenario+'.scenario'))});
  }
  console.log(JSON.stringify({exportedCampaignZipSyntax:'pass',archiveResults,cacheBuilt:false,gameplayVerified:false}));
  console.log(JSON.stringify({nativeCombinedSceneSyntax:'pass',sourceSha256:crypto.createHash('sha256').update(combinedSource).digest('hex'),combinedResults,cacheBuilt:false,gameplayVerified:false}));
  console.log(JSON.stringify({nativeObjectiveSceneSyntax:'pass',sourceSha256:crypto.createHash('sha256').update(sceneSource).digest('hex'),sceneResults,cacheBuilt:false,gameplayVerified:false}));
  console.log(JSON.stringify({nativePreparedCinematicSyntax:'pass',introSourceSha256:crypto.createHash('sha256').update(introSource).digest('hex'),introResults,cacheBuilt:false,gameplayVerified:false}));
  const controlName=await run('invader-edit',['-G','object_names['+activationNameIndex+'].name','-G','controls['+activationControlIndex+'].name',scenario+'.scenario'],true);assert.deepEqual(controlName.split(/\r?\n/),['extraction_activate',String(activationNameIndex)]);
  const hudTag='levels/radio_messages.hud_message_text',nativeHud=await fs.readFile(path.join(tags,hudTag));
  // Halo 1 loose HMT has a 64-byte tag header, a 128-byte root and the UTF-16 blob.
  const textStart=192;
  assert.equal(nativeHud.readUInt32BE(64),expectedMessages.reduce((sum,m)=>sum+2*(m.text.length+1),0));
  const readMessage=async index=>{
   const field='messages['+index+'].',expected=expectedMessages[index];
   const [name,start]=(await run('invader-edit',['-G',field+'name','-G',field+'start_index_into_text_blob',hudTag],true)).split(/\r?\n/);
   assert.equal(name,expected.name);
   assert.equal(Number(start),index===0?0:expectedMessages[0].text.length+1);
   const offset=textStart+2*Number(start);
   assert.equal(nativeHud.toString('utf16le',offset,offset+2*(expected.text.length+1)),expected.text+'\0',name);
   return name;
  };
  const caption=await readMessage(0),failure=await readMessage(1);
  assert.equal(crypto.createHash('sha256').update(await fs.readFile(template)).digest('hex'),templateHash);
  console.log(JSON.stringify({templateHash,nativeMissionAudioSyntax:'pass',nativeEscortSyntax:'pass',nativeTerminalSyntax:'pass',nativeSharedBranchSyntax:'pass',nativeRescueOutcomeSyntax:'pass',controlName,failure,sourceSha256:crypto.createHash('sha256').update(source).digest('hex'),hudSourceSha256:crypto.createHash('sha256').update(hudSource).digest('hex'),soundSha256:await hash(path.join(tags,'sound/radio.sound')),hudSha256:await hash(path.join(tags,hudTag)),caption,results,cacheBuilt:false,gameplayVerified:false}));
 },{reservationBytes:32*1024*1024});
}


if(process.env.SPARK_NATIVE_TRANSPORT==='1'||process.env.SPARK_NATIVE_ARRIVALS==='1'||process.env.SPARK_NATIVE_CONQUEST==='1'){
 const fs=await import('node:fs/promises'),path=await import('node:path'),crypto=await import('node:crypto');
 const {promisify}=await import('node:util'),{execFile}=await import('node:child_process'),exec=promisify(execFile);
 const {withDevelopmentWorkspace}=await import('./native-qa-storage.mjs');
 await withDevelopmentWorkspace('native-transport-source',async context=>{
  const root=await fs.mkdtemp(path.join(context.directory,'transport-syntax-'));
  const tags=path.join(root,'tags'),data=path.join(root,'data');await fs.mkdir(tags);await fs.mkdir(path.join(data,'scripts'),{recursive:true});
  const invader=path.resolve(process.env.SPARK_QA_INVADER??'tools/invader');
  const run=async(tool,args)=>{const value=await exec(path.join(invader,tool+'.exe'),['-t',tags,...args],{cwd:root,windowsHide:true,maxBuffer:1024*1024});assert.ok(!/ERROR:|Failed to/i.test(value.stdout+'\n'+value.stderr),value.stderr);return value.stdout.trim();};
  const scenario='transport.scenario',encounters=['pilot_pelican','pilot_spirit','be_covenant','be_marines','be_flood','be_defense'];
  const volumes=['extraction_return','extraction_zone','spirit_zone','be_survivors','be_containment','pelican_return','spirit_return'],devices=['extraction_deploy','extraction_activate'];
  if(process.env.SPARK_NATIVE_CONQUEST==='1'){
   const {makeFourPointHill}=await import('../src/haloGametypeScenario.ts');
   const {setConquest}=await import('../src/nativeLogic.ts');
   const objectives=[...makeFourPointHill([0,0,1],0),...makeFourPointHill([20,0,1],1)];
   const flags=['-N','-S','type','multiplayer','-I','netgame_flags',String(objectives.length),'end'];
   for(const [i,hill] of objectives.entries()){
    const field='netgame_flags['+i+'].';
    flags.push('-S',field+'type','hill_flag','-S',field+'usage_id',String(hill.team),'-S',field+'position',hill.position.join(','));
   }
   await run('invader-edit',[...flags,'king.scenario']);
   const scriptDir=path.join(data,'scripts');
   const module=setConquest({gameMode:'king',runtimeId:'haloCustomEdition',objectives},true).logic.handwrittenSources[0];
   await fs.writeFile(path.join(scriptDir,module.filename),module.content);
   for(const engine of ['gbx-custom','mcc-cea']){
    await run('invader-script',['-d',data,'-g',engine,'-E','king']);
    assert.equal(await run('invader-edit',['-G','scripts[*].name','king.scenario']),'gs_conquest');
    assert.deepEqual((await run('invader-edit',['-G','netgame_flags[*].usage_id','king.scenario'])).split(/\r?\n/).map(Number),objectives.map(o=>o.team));
    console.log('PASS: Conquest declaration and two native hill IDs',engine);
   }
   if(process.env.SPARK_NATIVE_TRANSPORT!=='1'&&process.env.SPARK_NATIVE_ARRIVALS!=='1')return;
   await fs.unlink(path.join(scriptDir,module.filename));
  }
  await run('invader-edit',['-N',scenario]);
  await run('invader-edit',['-n','-S','type','singleplayer','-I','vehicles','2','end','-I','controls','2','end','-I','object_names','4','end','-I','encounters',String(encounters.length),'end','-I','command_lists','3','end','-I','trigger_volumes',String(volumes.length),'end','-I','device_groups','6','end',scenario]);
  const args=[];
  for(const [i,role]of ['pelican','spirit'].entries()){
   args.push('-S','object_names['+i+'].name','extraction_'+role,'-S','vehicles['+i+'].name',String(i));
   for(const [j,suffix]of ['boarded','called','landed'].entries())args.push('-S','device_groups['+(i*3+j)+'].name','extraction_'+role+'_'+suffix,'-S','device_groups['+(i*3+j)+'].initial_value','0');
  }
  for(const[i,name]of ['field_route','hub_route','hub_empty'].entries())args.push('-S','command_lists['+i+'].name',name);
  for(const [i,name]of volumes.entries())args.push('-S','trigger_volumes['+i+'].name',name);
  for(const [i,name]of encounters.entries())args.push('-S','encounters['+i+'].name',name);
  for(const [i,name]of devices.entries())args.push('-S','object_names['+(i+2)+'].name',name,'-S','controls['+i+'].name',String(i+2));
  await run('invader-edit',['-n',...args,scenario]);
  if(process.env.SPARK_NATIVE_ARRIVALS==='1'){
   const {addCampaignArrival}=await import('../src/haloScript.ts');
   const {defaultNativePlayerProfile}=await import('../src/firefight.ts');
   const {addLogicTrigger}=await import('../src/nativeLogic.ts');
   const first=addLogicTrigger({gameMode:'campaign',runtimeId:'haloCustomEdition',startingProfile:defaultNativePlayerProfile(),
     placements:[],campaignEncounters:[]},[0,0,1.5]);
   const last=addLogicTrigger(first.document,[10,0,1.5]);
   const start=await addCampaignArrival({quickForge:last.document},first.id,false,'startup');
   const finished=await addCampaignArrival(start,last.id,true,'manual');
   const module=finished.quickForge.logic.handwrittenSources.find(item=>item.filename==='gs_mission.hsc');
   const names=finished.studio.missions.map(beat=>beat.triggerRef);
   assert.match(module.content,/\(game_won\)/);
   await run('invader-edit',['-n','-S','trigger_volumes[0].name',names[0],'-S','trigger_volumes[1].name',names[1],scenario]);
   await fs.writeFile(path.join(data,'scripts',module.filename),module.content);
   await fs.writeFile(path.join(data,'scripts','gs_logic.hsc'),'(global boolean gs_logic_ready true)\n');
   for(const engine of ['gbx-custom','mcc-cea']){
    await run('invader-script',['-d',data,'-g',engine,'-E','transport']);
    const scripts=(await run('invader-edit',['-G','scripts[*].name',scenario])).split(/\r?\n/);
    assert.deepEqual(new Set(scripts),new Set(['gs_mission','gs_mission_bootstrap']));
    assert.deepEqual((await run('invader-edit',['-G','trigger_volumes[*].name',scenario])).split(/\r?\n/).slice(0,2),names);
    console.log('PASS: two arrival triggers and native mission startup',engine,scripts);
   }
   if(process.env.SPARK_NATIVE_TRANSPORT!=='1')return;
   await fs.unlink(path.join(data,'scripts','gs_logic.hsc'));
   await run('invader-edit',['-n','-S','trigger_volumes[0].name',volumes[0],'-S','trigger_volumes[1].name',volumes[1],scenario]);
  }
  const shared=emptyCreatorStudio();
  shared.missions=[
   {id:'deploy',title:'Deploy',objective:'Report to the field terminal',trigger:'deviceActivated',triggerRef:'extraction_deploy',encounterName:'',guidance:{object:'extraction_deploy',height:0.35}},
   {id:'return',title:'Return',objective:'Extract and bank gear',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:'',guidance:{object:'extraction_activate',height:0.35}},
  ];
  await fs.mkdir(path.join(tags,'globals'));
  await fs.mkdir(path.join(tags,'ui'));
  await run('invader-edit',['-N','-I','waypoint_arrows','1','end','-S','waypoint_arrows[0].name','default','ui/test.hud_globals']);
  await run('invader-edit',['-N','-I','interface_bitmaps','1','end','-S','interface_bitmaps[0].hud_globals','ui/test.hud_globals','globals/globals.globals']);
  const mission=exportHaloCeMission(shared,{forerunner:true});
  const missionFile=path.join(data,'scripts',mission.filename);
  await fs.writeFile(missionFile,mission.content);
  await run('invader-script',['-d',data,'-g','gbx-custom','-E','transport']);
  const missionNames=(await run('invader-edit',['-G','scripts[*].name',scenario])).split(/\r?\n/);
  assert.deepEqual(new Set(missionNames),new Set(['forerunner_extraction_complete','gs_nav_hide','gs_nav_show','gs_nav_update','gs_guard','gs_mission']));
  const missionGlobals=(await run('invader-edit',['-G','globals[*].name',scenario])).split(/\r?\n/);
  for(const name of ['gs_nav_members','gs_nav_previous','gs_nav_stage','gs_settled_2'])assert.ok(missionGlobals.includes(name),name);
  const early=structuredClone(shared);
  Object.assign(early.missions[0],{trigger:'triggerVolume',triggerRef:'extraction_zone'});
  early.missions.splice(1,0,{id:'optional',title:'Optional contract',objective:'Wait for contact',trigger:'manual',encounterName:''});
  early.missions[2].earlyExtraction=true;
  const earlySource=exportHaloCeMission(early,{forerunner:true}).content;
  const main=earlySource.slice(earlySource.indexOf('(script dormant gs_mission'));
  const gate=main.indexOf('(device_set_power extraction_activate 1)'),entry=main.indexOf('(volume_test_objects extraction_zone (players))');
  assert.ok(entry>=0&&entry<gate&&gate<main.indexOf('(wake gs_optional_contracts)'));
  assert.ok(main.indexOf('(sleep_until gs_settled_3 1)')<main.indexOf('(sleep -1 gs_optional_contracts)'));
  assert.ok(!main.includes('(sleep_until gs_manual_2_done 15)'));
  assert.ok(earlySource.slice(earlySource.indexOf('(script dormant gs_optional_contracts')).includes('(sleep_until gs_manual_2_done 15)'));
  const invalid=structuredClone(early);invalid.missions[0].conditionVolume='be_containment';
  assert.throws(()=>exportHaloCeMission(invalid,{forerunner:true}),/unconditional first arrival volume/);
  await fs.writeFile(missionFile,earlySource);
  await run('invader-script',['-d',data,'-g','gbx-custom','-E','transport']);
  const earlyNames=(await run('invader-edit',['-G','scripts[*].name',scenario])).split(/\r?\n/);
  const earlyTypes=(await run('invader-edit',['-G','scripts[*].script_type',scenario])).split(/\r?\n/);
  assert.equal(earlyTypes[earlyNames.indexOf('gs_optional_contracts')],'dormant');
  console.log('PASS: native early evacuation and independent optional script type readback');
  await run('invader-edit',['-I','device_groups','1','end','-S','device_groups[6].name','extraction_squad_01_ready',scenario]);
  const repeat=emptyCreatorStudio();
  repeat.missions=[
   {id:'guard',title:'Guards',objective:'Clear the guards',trigger:'encounterCleared',encounterName:'be_defense',squadNumber:1},
   {id:'return',title:'Return',objective:'Bank gear',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:'',squadNumber:1,resetOnDeployment:true},
  ];
  const repeatSource=exportHaloCeMission(repeat,{forerunner:true}).content;
  assert.ok(repeatSource.includes('(sleep_until (and gs_sq01_enabled gs_sq01_begin_pending) 1)'));
  assert.ok(repeatSource.indexOf('(ai_erase be_defense)')<repeatSource.indexOf('(ai_place be_defense)'));
  assert.ok(repeatSource.includes('(sleep_until (or gs_sq01_aborted gs_sq01_begin_pending gs_sq01_settled_2) 1)'));
  assert.ok(!repeatSource.includes('gs_sq01_guard'));
  await fs.writeFile(missionFile,repeatSource);
  await run('invader-script',['-d',data,'-g','gbx-custom','-E','transport']);
  const callbacks=(await run('invader-edit',['-G','scripts[*].name',scenario])).split(/\r?\n/);
  const kinds=(await run('invader-edit',['-G','scripts[*].script_type',scenario])).split(/\r?\n/);
  const returns=(await run('invader-edit',['-G','scripts[*].return_type',scenario])).split(/\r?\n/);
  for(const name of ['forerunner_squad_01_begin','forerunner_squad_01_aborted','forerunner_squad_01_complete']){
   const index=callbacks.indexOf(name);assert.ok(index>=0,name);
   assert.equal(kinds[index],'continuous');assert.equal(returns[index],'void');
  }
  console.log('PASS: generated per-squad deployment and abort callback signatures');
  await fs.unlink(missionFile);
  console.log('PASS: shared mission object guidance native CE compile and independent script/global readback');
  await fs.writeFile(path.join(data,'scripts/cues.hsc'),'(script static void depart_cue (sleep 1))\n(script static void arrive_cue (sleep 1))\n');
  const results=[];
  for(const [returnAfterInsertion,holdParkedPilot,checkPlayerSeats,emptyRoute] of [[false,false,false],[true,false,false],[false,true,false],[true,true,false],[true,true,true],[true,true,true,true]]){
   const sources=[];
   for(const faction of ['unsc','covenant']){
    const role=faction==='unsc'?'pelican':'spirit';const options={faction,pilot:'pilot_'+role,pilotSeat:faction==='unsc'?'P-driver':'CD-driver',outbound:'field_route',inbound:'hub_route',hub:'extraction_return',field:faction==='covenant'?'spirit_zone':'extraction_zone',departureCue:'depart_cue',arrivalCue:'arrive_cue',...(returnAfterInsertion?{returnAfterInsertion:true,trackPlayerInsertion:true}:{}),...(holdParkedPilot?{createPilot:true,holdParkedPilot:true}:{})};
    if(checkPlayerSeats)options.occupancySeats=[options.pilotSeat,...Array.from({length:faction==='unsc'?7:12},(_,i)=>'passenger'+i),'gunseat'];
    if(emptyRoute)options.emptyInbound='hub_empty';
    const source=exportHaloCeTransport(options);
    if(emptyRoute){
     const trip=source.content.slice(source.content.indexOf('(script continuous gs_'+role+'_trip'));
     const flights=[...trip.matchAll(/\(ai_command_list [^ ]+ ([^ )]+)\)/g)].map(match=>match[1]);
     assert.deepEqual(flights,['field_route','hub_empty','field_route','hub_route']);
     assert.ok(source.dependencies.includes('command_list:hub_empty'));
     assert.deepEqual(readNativeTransportSource(source.content),options);
     assert.throws(()=>exportHaloCeTransport({...options,returnAfterInsertion:false,trackPlayerInsertion:false}),/empty return route requires/i);
     assert.throws(()=>exportHaloCeTransport({...options,emptyInbound:'field_route'}),/must be distinct/);
    }
    if(holdParkedPilot&&!checkPlayerSeats){
     assert.throws(()=>exportHaloCeTransport({...options,createPilot:false}),/dedicated deferred pilot/);
     const pilot=options.pilot,freeze='(ai_braindead '+pilot+' true)',resume='(ai_braindead '+pilot+' false)';
     const lines=source.content.split('\n'),flights=lines.map((line,i)=>line.includes('(ai_command_list '+pilot+' ')?i:-1).filter(i=>i>=0);
     assert.equal(flights.length,returnAfterInsertion?4:2);
     for(const i of flights){assert.equal(lines[i-1].trim(),resume);assert.ok(lines.slice(i-4,i).some(line=>line.includes('(sleep_until (and')&&line.includes('volume_test_object')&&line.includes('_landed')));}
     assert.equal(lines.filter(line=>line.trim()===freeze).length,flights.length+1);
     const pilotStart=source.content.indexOf('(script startup gs_'+role+'_pilot'),tripStart=source.content.indexOf('(script continuous gs_'+role+'_trip');
     const startup=source.content.slice(pilotStart,tripStart);
     const trip=source.content.slice(tripStart);
     assert.ok(!startup.includes(freeze)&&startup.includes('(vehicle_load_magic')&&startup.includes('(sleep 1)'));
     const initialPause=trip.indexOf(freeze),initialLanding=trip.indexOf('volume_test_object extraction_return extraction_'+role);
     assert.ok(initialLanding>=0&&initialPause>initialLanding&&initialPause<trip.indexOf('(unit_set_enterable_by_player'));
     const previous=source.content.replace('  (sleep 1)\n  (set gs_'+role+'_ready true)','  (set gs_'+role+'_ready true)')
      .replace('  '+freeze+'\n  (unit_set_enterable_by_player','  (unit_set_enterable_by_player')
      .replace('  (vehicle_load_magic','  '+freeze+'\n  (vehicle_load_magic');
     const previousSha=crypto.createHash('sha256').update(previous).digest('hex');
     const parkedV1=returnAfterInsertion?{pelican:'06e255b10415f365afaf411a19b3964425a342614d8f7dcee2f15261e576fa2e',spirit:'1496943def62d63582a679fc36ca4e9877cd0e4e29f37d392cde97849ed00a0b'}:{pelican:'dd1410ff6a23421cb60314b5c823d582c00b31f4fa7350f6113106896cdc4ecb',spirit:'be6952e932e6241fff0af7f28c2e560a2cfbc8558d01621d23b3f8341291219a'};
     assert.equal(previousSha,parkedV1[role]);
     assert.deepEqual(readNativeTransportSource(previous),options);
     assert.deepEqual(readNativeTransportSource(source.content),options);
     assert.throws(()=>readNativeTransportSource(previous.replace('(depart_cue)','(arrive_cue)')), /was edited/);
     const afterCue=source.content.slice(source.content.indexOf('(depart_cue)'));
     const departureRead=afterCue.indexOf('_boarded'),lock=afterCue.indexOf('(unit_set_enterable_by_player (unit extraction_'+role+') false)');
     assert.ok(departureRead>=0&&lock>departureRead,'After a departure cue, native boarding is rechecked before locking the craft');
    }
    const sha256=crypto.createHash('sha256').update(source.content).digest('hex');
    if(!holdParkedPilot&&returnAfterInsertion)assert.equal(sha256,role==='pelican'?'27493fc955364ef3b3988310959df0a2a50e627e8c9ab4d8b45431e680aac9c3':'928a10b3b6a5995ca3c3b237cdadf95e4c3568ce7cfad4bbaa65367a204c2d39','Existing controllers must keep their exact bytes');
    await fs.writeFile(path.join(data,'scripts',source.filename),source.content);sources.push({filename:source.filename,sha256});
   }
   await run('invader-script',['-d',data,'-g','gbx-custom','-E','transport']);
   const names=(await run('invader-edit',['-G','scripts[*].name',scenario])).split(/\r?\n/),types=(await run('invader-edit',['-G','scripts[*].script_type',scenario])).split(/\r?\n/);
   for(const role of ['pelican','spirit']){
    for(const name of ['gs_'+role+'_pilot','gs_'+role+'_trip','forerunner_'+role+'_complete'])assert.ok(names.includes(name),name);
    assert.equal(types[names.indexOf('forerunner_'+role+'_complete')],'continuous');
   }
   if(checkPlayerSeats){
    const globals=(await run('invader-edit',['-G','globals[*].name',scenario])).split(/\r?\n/);
    for(const role of ['pelican','spirit'])assert.ok(globals.includes('gs_'+role+'_occupancy_players'));
   }
   results.push({returnAfterInsertion,holdParkedPilot,checkPlayerSeats,scripts:names,source:sources,scenarioSha256:crypto.createHash('sha256').update(await fs.readFile(path.join(tags,scenario))).digest('hex')});
  }
  const transportFiles=['gs_pelican_transport.hsc','gs_spirit_transport.hsc'].map(filename=>path.join(data,'scripts',filename));
  const priorTransport=await Promise.all(transportFiles.map(file=>fs.readFile(file)));
  const hoverTransports=[], airborneTransports=[], aiHoverTransports=[];
  const recordedNames=['approach_pelican','land_pelican','return_pelican','empty_pelican','approach_spirit','land_spirit','return_spirit','empty_spirit'];
  await run('invader-edit',['-I','recorded_animations',String(recordedNames.length),'end',...recordedNames.flatMap((name,index)=>['-S','recorded_animations['+index+'].name',name]),scenario]);
  for(const [faction,role,seat] of [['unsc','pelican','P-driver'],['covenant','spirit','CD-driver']]){
   const options={faction,pilot:'pilot_'+role,pilotSeat:seat,outbound:'',inbound:'',hub:'extraction_return',field:'extraction_zone',
    createPilot:true,holdParkedPilot:true,returnAfterInsertion:true,
    recordings:{outbound:{hover:'approach_'+role,landing:'land_'+role},inbound:{landing:'return_'+role},emptyInbound:{landing:'empty_'+role}}};
   const source=exportHaloCeTransport(options);
   assert.deepEqual(readNativeTransportSource(source.content),options);
   assert.ok(!source.content.includes('(ai_command_list '));
   assert.ok(source.dependencies.includes('cutscene_recording:empty_'+role));
   assert.throws(()=>exportHaloCeTransport({...options,holdParkedPilot:false}),/held pilot/);
   assert.throws(()=>exportHaloCeTransport({...options,recordings:{...options.recordings,outbound:{hover:'land_'+role,landing:'land_'+role}}}),/separate approach/);
   const start=source.content.indexOf('(recording_play_and_hover extraction_'+role+' approach_'+role+')');
   const vent=source.content.indexOf('(vehicle_hover extraction_'+role+' false)',start);
   const touchdown=source.content.indexOf('(recording_play extraction_'+role+' land_'+role+')',vent);
   for(const clip of ['land','return','empty']){
    assert.ok(source.content.includes('(recording_play extraction_'+role+' '+clip+'_'+role+')'));
    assert.ok(!source.content.includes('(recording_play_and_hover extraction_'+role+' '+clip+'_'+role+')'));
   }
   const previousGround=source.content.replaceAll('(recording_play extraction_', '(recording_play_and_hover extraction_');
   assert.deepEqual(readNativeTransportSource(previousGround),options);
   assert.ok(start>=0&&vent>start&&touchdown>vent);
   assert.ok(source.content.indexOf('(volume_test_object extraction_zone extraction_'+role+')',touchdown)>touchdown);
   const {inbound:ignored,...mixedRecordings}=options.recordings;
   const mixed=exportHaloCeTransport({...options,inbound:'hub_route',recordings:mixedRecordings});
   assert.ok(mixed.content.includes('(vehicle_hover extraction_'+role+' false)\n  (ai_braindead pilot_'+role+' false)\n  (ai_command_list pilot_'+role+' hub_route)'));
   const hoverOptions={...options,hoverFieldTransfer:true,pickupCue:'gs_pickup_'+role,occupancySeats:[seat,'passenger_1','player_1'],
    crew:[{group:faction==='unsc'?'be_marines':'be_covenant',seat:'passenger_1',releaseAtInsertion:true}]};
   const hover=exportHaloCeTransport(hoverOptions);
   assert.deepEqual(readNativeTransportSource(hover.content),hoverOptions);
   const previousHover=hover.content.replaceAll('(recording_play extraction_', '(recording_play_and_hover extraction_');
   assert.deepEqual(readNativeTransportSource(previousHover),hoverOptions);
   assert.ok(hover.content.includes('(script static boolean gs_'+role+'_hover_field true)'));
   const recordCall=(command,clip)=>'('+command+' extraction_'+role+' '+clip+'_'+role+')';
   assert.ok(hover.content.includes(recordCall('recording_play','approach')));
   assert.equal(hover.content.split(recordCall('recording_play_and_hover','land')).length,3);
   for(const clip of ['approach','return','empty']){
    assert.ok(hover.content.includes(recordCall('recording_play',clip)));
    assert.ok(!hover.content.includes(recordCall('recording_play_and_hover',clip)));
   }
   assert.ok(hover.content.includes('(vehicle_unload extraction_'+role+' "passenger_1")'));
   assert.ok(hover.content.includes('(gs_pickup_'+role+')'));
   assert.ok(!hover.content.includes('(vehicle_unload extraction_'+role+' "rider")'));
   assert.throws(()=>exportHaloCeTransport({...hoverOptions,occupancySeats:undefined}),/reviewed native seat labels/);
   const ambiguous=exportHaloCeTransport({...hoverOptions,occupancySeats:[...hoverOptions.occupancySeats,'passenger_10']});
   assert.ok(!ambiguous.content.includes('(vehicle_unload '));
   await fs.writeFile(path.join(data,'scripts',source.filename),source.content);
   hoverTransports.push(hover);
   const airborneOptions={...hoverOptions,hoverHomeTransfer:true,hub:role+'_return'};
   const airborne=exportHaloCeTransport(airborneOptions);
   assert.deepEqual(readNativeTransportSource(airborne.content),airborneOptions);
   assert.ok(airborne.content.includes('(script static boolean gs_'+role+'_hover_home true)'));
   const initialHover=airborne.content.indexOf('(vehicle_hover extraction_'+role+' true)');
   assert.ok(initialHover>=0 && initialHover<airborne.content.indexOf('(vehicle_load_magic '));
   for(const clip of ['land','return','empty'])
    assert.ok(airborne.content.includes(recordCall('recording_play_and_hover',clip)));
   assert.ok(airborne.content.includes(recordCall('recording_play','approach')));
   assert.throws(()=>exportHaloCeTransport({...airborneOptions,hub:'extraction_return'}),/dedicated aircraft return volume/);
   assert.throws(()=>exportHaloCeTransport({...airborneOptions,recordings:{...airborneOptions.recordings,inbound:undefined}}),/Invalid recorded flight leg|requires a final recording/);
   airborneTransports.push(airborne);
   const {recordings:unused,...aiHover}=airborneOptions;
   const ai=exportHaloCeTransport({...aiHover,outbound:'field_route',inbound:'hub_route',emptyInbound:'hub_empty'});
   const wait='(= (ai_command_list_status (ai_actors pilot_'+role+')) 2)';
   assert.equal(ai.content.split(wait).length,5);
   assert.ok(ai.content.indexOf(wait)<ai.content.indexOf('(vehicle_hover extraction_'+role+' true)',ai.content.indexOf(wait)));
   assert.ok(!ai.content.includes('(recording_play '));
   aiHoverTransports.push(ai);
  }
  await run('invader-script',['-d',data,'-g','gbx-custom','-E','transport']);
  for(const hover of hoverTransports)
   await fs.writeFile(path.join(data,'scripts',hover.filename),hover.content);
  const cuesFile=path.join(data,'scripts','test_hover_cues.hsc');
  await fs.writeFile(cuesFile,'(script static void gs_pickup_pelican (sleep 1))\n(script static void gs_pickup_spirit (sleep 1))\n');
  await run('invader-script',['-d',data,'-g','gbx-custom','-E','transport']);
  await run('invader-edit',['-S','type','multiplayer',scenario]);
  await run('invader-script',['-d',data,'-g','mcc-cea','-E','transport']);
  await fs.unlink(cuesFile);
  const compiledTransport=(await run('invader-edit',['-G','scripts[*].name',scenario])).split(/\r?\n/);
  assert.ok(['gs_pelican_trip','gs_spirit_trip','gs_pelican_hover_field','gs_spirit_hover_field'].every(name=>compiledTransport.includes(name)));
  for(const airborne of airborneTransports)
   await fs.writeFile(path.join(data,'scripts',airborne.filename),airborne.content);
  await fs.writeFile(cuesFile,'(script static void gs_pickup_pelican (sleep 1))\n(script static void gs_pickup_spirit (sleep 1))\n');
  await run('invader-script',['-d',data,'-g','mcc-cea','-E','transport']);
  const airborneScripts=(await run('invader-edit',['-G','scripts[*].name',scenario])).split(/\r?\n/);
  for(const role of ['pelican','spirit']) assert.ok(airborneScripts.includes('gs_'+role+'_hover_home'));
  await fs.unlink(cuesFile);
  await run('invader-edit',['-E','recorded_animations[*]',scenario]);
  for(const ai of aiHoverTransports)
   await fs.writeFile(path.join(data,'scripts',ai.filename),ai.content);
  await fs.writeFile(cuesFile,'(script static void gs_pickup_pelican (sleep 1))\n(script static void gs_pickup_spirit (sleep 1))\n');
  await run('invader-script',['-d',data,'-g','mcc-cea','-E','transport']);
  await fs.unlink(cuesFile);
  // Restore the established AI-route fixture for recovery and mission composition below.
  await run('invader-edit',['-S','type','singleplayer',scenario]);
  await Promise.all(transportFiles.map((file,index)=>fs.writeFile(file,priorTransport[index])));
  await run('invader-script',['-d',data,'-g','gbx-custom','-E','transport']);
  console.log('PASS: installed Invader compiled recorded and AI hover controllers and preserved grounded pad guards');
  const buildId='reviewed_source',project={id:'transport',quickForge:null,studio:emptyCreatorStudio(),builds:[{id:buildId,status:'validated'}]};
  const native={projectId:project.id,buildId,class:'scnr',sourceTarget:'gbx-custom',canAppendEncounter:true,tagSha256:'a'.repeat(64),
   scenarioVolumes:[...new Set([...volumes,'be_insert','be_artifact','be_extract'])].map(name=>({name,kind:1,geometry:{forward:[1,0,0],up:[0,0,1],corner:[0,0,0],dimensions:[4,4,4]}})),
   scenarioDevices:devices.map(name=>({name,class:'ctrl'})),scenarioSquads:encounters.map((encounterName,encounter)=>({encounterName,encounter})),
   missionSource:{encounters:encounters.map(name=>({name,initiallyCreated:false})),weapons:[]}};
  let next=0;const {studio:recoveredStudio}=connectBlackEchoObjectives(project,()=> 'covenant_'+(++next),native,defaultBlackEchoOptions('covenant'));
  assert.equal(recoveredStudio.missions.length,7);
  recoveredStudio.missions[3].weaponPath='technology';
  await run('invader-edit',['-N','technology.weapon']);
  const hud=recoveredStudio.missions.map((beat,index)=>'gs_mission_obj_'+(index+1)+'='+beat.hudText).join('\r\n');
  await fs.writeFile(path.join(data,'transport_messages.hmt'),Buffer.concat([Buffer.from([255,254]),Buffer.from(hud+'\r\n'+'gs_mission_fail_2=Rescue failed.\r\n','utf16le')]));
  await run('invader-string',['-d',data,'-T','hud_message_text','transport_messages']);
  await run('invader-edit',['-n','-S','hud_messages','transport_messages.hud_message_text',scenario]);
  const recovered=[];for(const activation of ['manual','startup']){const source=recoveredCampaignMission(recoveredStudio,activation,true);await fs.writeFile(path.join(data,'scripts',source.filename),source.content);await run('invader-script',['-d',data,'-g','gbx-custom','-E','transport']);const scripts=(await run('invader-edit',['-G','scripts[*].name',scenario])).split(/\r?\n/),globals=(await run('invader-edit',['-G','globals[*].name',scenario])).split(/\r?\n/);assert.ok(scripts.includes('gs_mission_bootstrap')&&scripts.includes('gs_mission'));assert.ok(!globals.includes('gs_logic_ready'));assert.ok(globals.includes('gs_spirit_player_arrived')&&globals.includes('gs_pelican_player_arrived'));assert.ok(source.content.includes('(sleep_until gs_spirit_player_arrived 1)'));assert.ok(scripts.includes('forerunner_extraction_complete')&&globals.includes('gs_visit_5')&&globals.includes('gs_settled_7'));assert.ok(source.content.indexOf('(sleep_until gs_spirit_player_arrived 1)')<source.content.indexOf('(ai_place be_covenant)'));recovered.push({activation,sourceSha256:crypto.createHash('sha256').update(source.content).digest('hex'),scenarioSha256:crypto.createHash('sha256').update(await fs.readFile(path.join(tags,scenario))).digest('hex'),scripts});}
  console.log(JSON.stringify({nativeTransportSyntax:'pass',results,recoveredMissionSyntax:recovered,cacheBuilt:false,gameplayVerified:false}));
 },{reservationBytes:32*1024*1024});
}
