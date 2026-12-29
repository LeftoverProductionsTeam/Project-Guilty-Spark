// Real embedded Windows application + owner-installed native Halo toolchain.
// Fixture setup is source authoring. Preparation, history, Save, restart and
// Build actions use visible controls; IPC below reads state, not simulated game.
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import {createReadStream} from 'node:fs';
import {spawn,execFile} from 'node:child_process';
import {chromium,expect as assertion} from '@playwright/test';
import {campaignProfileArgs,checkCampaignProfile,readExportPayload} from './native-qa-export.mjs';
import {chooseTool,openMissionBeats,openStudioMenu,openDrawer,revealPagedControl} from '../tests/ui/helpers/navigation.ts';
import {assertQaOutputPath,withDevelopmentWorkspace,waitForQaExit,stopQaProcess} from './native-qa-storage.mjs';
import {nativeStandaloneBaseline,nativeTagPath} from './native-standalone-baseline.mjs';
import {campaignEncounterStarts} from '../src/nativeOperations.ts';
const [appArg,outputArg,kitArg,archiveArg,invaderArg]=process.argv.slice(2);
if(!invaderArg)throw Error('test-firefight-native <source-matched app> <fresh output> <owned H1A kit> <owned SDK archive> <Invader>');
const app=path.resolve(appArg),output=path.resolve(outputArg),kit=path.resolve(kitArg),archive=path.resolve(archiveArg),invader=path.resolve(invaderArg);
const airliftReview=!!process.env.SPARK_NATIVE_AIRLIFT_MAP;
const zombieModeReview=process.env.SPARK_NATIVE_ZOMBIE_AUTHORING==='1';
const zombieActorSource=process.env.SPARK_NATIVE_ZOMBIE_ACTOR_SOURCE;
const enhancedZombieReview=!!zombieActorSource;
if(enhancedZombieReview&&zombieModeReview)throw Error('Run the legacy survival supply review separately');
const creatorModeReview=enhancedZombieReview||zombieModeReview||process.env.SPARK_NATIVE_MODE_CREATOR==='1';
const originalZombieActor='mgm/fonzie/sparky/tags/zombies/zombie';
const originalPistolReview=process.env.SPARK_NATIVE_ZOMBIE_PISTOL_REVIEW==='1';
if(originalPistolReview&&!enhancedZombieReview)throw Error('The pistol review needs the preserved Zombie source');
const originalPistol='mgm/fonzie/sparky/tags/weapons/pistol';
const enhancedResupplyReview=process.env.SPARK_NATIVE_ZOMBIE_RESUPPLY_REVIEW==='1';
if(enhancedResupplyReview&&!originalPistolReview)throw Error('Enhanced resupply needs the reviewed original pistol');
const originalShotgun='mgm/fonzie/sparky/tags/weapons/shotgun';
const wavePickup=process.env.SPARK_NATIVE_WAVE_PICKUP==='1';
const sets=process.env.SPARK_NATIVE_SURVIVAL_SETS==='1';
const timeoutReview=process.env.SPARK_NATIVE_SURVIVAL_TIMEOUT==='1';
const resultReview=sets||timeoutReview;
if(resultReview&&(!wavePickup||!zombieModeReview||(sets&&timeoutReview)))throw Error('Choose a single result for the Survival pickup fixture');
if(wavePickup&&(!creatorModeReview||enhancedZombieReview))throw Error('Use a stock actor fixture for the wave pickup check');
const supplyReview=zombieModeReview||enhancedResupplyReview||wavePickup;
const enhancedTitle=enhancedResupplyReview?'Zombie Apocalypse Enhanced Kit':originalPistolReview?'Zombie Apocalypse Enhanced Original Pistol':'Zombie Apocalypse Enhanced';
const nativeRoundHud=creatorModeReview||process.env.SPARK_NATIVE_FIREFIGHT_HUD==='1';
const moveRoom=process.env.SPARK_NATIVE_MOVE_ROUND==='1';
const transferRoom=process.env.SPARK_NATIVE_ROOM_TRANSFER==='1';
const carryShader=transferRoom&&process.env.SPARK_NATIVE_ROOM_SURFACE==='carry';
const midPreset=process.env.SPARK_NATIVE_WAVE_PRESET==='middle';
const lateJoin=midPreset&&process.env.SPARK_NATIVE_LATE_JOIN==='1';
if(midPreset&&(!wavePickup||!zombieModeReview||resultReview||transferRoom||moveRoom))throw Error('Mid-round preset placement needs the stock Survival supply fixture.');
const groupWeapon=carryShader&&process.env.SPARK_NATIVE_ROOM_WEAPON==='1';
const pasteWeapon=carryShader&&process.env.SPARK_NATIVE_ROOM_WEAPON==='paste';
const roomPair=(carryShader||midPreset)&&process.env.SPARK_NATIVE_ROOM_PAIR==='1';
const surfaceRecovery=transferRoom&&process.env.SPARK_NATIVE_ROOM_SURFACE==='1';
const sourceShader=surfaceRecovery||carryShader;
if(transferRoom&&(!zombieModeReview||!wavePickup||resultReview||moveRoom))throw Error('Room transfer needs the two-wave Survival supply fixture');
if(moveRoom&&(!creatorModeReview||zombieModeReview||enhancedZombieReview||process.env.SPARK_NATIVE_WAVE_ZONES!=='1'))throw Error('Room movement requires a two-zone Firefight creator round');
const nativeRoundFacing=process.env.SPARK_NATIVE_FIREFIGHT_FACING==='1'?-135:null;
const ceMissionReview=process.env.SPARK_NATIVE_CE_MISSION_REVIEW==='1';
const ceMissionRecoveryBuild=process.env.SPARK_NATIVE_CE_MISSION_RECOVERY_BUILD==='1';
if(ceMissionRecoveryBuild&&!ceMissionReview)throw Error('Script recovery build needs the owned CE mission source workflow');
const ceMissionHudReview=process.env.SPARK_NATIVE_CE_MISSION_HUD_REVIEW==='1';
const ceCampaignTimelineReview=process.env.SPARK_NATIVE_CE_CAMPAIGN_TIMELINE_REVIEW==='1';
if(ceCampaignTimelineReview&&!ceMissionReview)throw Error('Campaign timeline review requires the owned CE campaign source workflow');
const cePatrolReview=process.env.SPARK_NATIVE_CE_MISSION_PATROL_REVIEW==='1';
const ceVolumeReview=process.env.SPARK_NATIVE_CE_MISSION_VOLUME_REVIEW==='1';
const ceDeviceReview=process.env.SPARK_NATIVE_CE_MISSION_DEVICE_REVIEW==='1';
if(ceDeviceReview&&(!ceMissionReview||ceMissionHudReview||ceVolumeReview||cePatrolReview||process.env.SPARK_NATIVE_CE_MISSION_CAMERA_REVIEW==='1'||process.env.SPARK_NATIVE_CE_MISSION_COMMAND_REVIEW==='1'||process.env.SPARK_NATIVE_CE_MISSION_CINEMATIC_REVIEW==='1'||process.env.SPARK_NATIVE_CE_MISSION_RESUME))throw Error('Device placement requires a fresh isolated CE source workflow');
if(ceVolumeReview&&(!ceMissionReview||ceMissionHudReview||cePatrolReview||process.env.SPARK_NATIVE_CE_MISSION_CAMERA_REVIEW==='1'||process.env.SPARK_NATIVE_CE_MISSION_COMMAND_REVIEW==='1'||process.env.SPARK_NATIVE_CE_MISSION_CINEMATIC_REVIEW==='1'))throw Error('Trigger geometry uses its isolated CE source variant');
const ceCameraReview=process.env.SPARK_NATIVE_CE_MISSION_CAMERA_REVIEW==='1';
const ceCinematicReview=process.env.SPARK_NATIVE_CE_MISSION_CINEMATIC_REVIEW==='1';
const ceCinematicTriggerReview=process.env.SPARK_NATIVE_CE_MISSION_CINEMATIC_TRIGGER_REVIEW==='1';
if(ceCinematicTriggerReview&&(!ceCinematicReview||process.env.SPARK_NATIVE_CE_MISSION_RESUME))throw Error('Cinematic area trigger acceptance requires the fresh isolated cinematic source workflow');
if(ceCinematicReview&&(!ceMissionReview||ceCameraReview||ceMissionHudReview||cePatrolReview||process.env.SPARK_NATIVE_CE_MISSION_COMMAND_REVIEW==='1'))throw Error('Timed cinematic requires its isolated CE source variant');
if(ceCameraReview&&(!ceMissionReview||ceMissionHudReview||cePatrolReview||process.env.SPARK_NATIVE_CE_MISSION_COMMAND_REVIEW==='1'))throw Error('Recovered camera review requires its isolated CE source variant');
const ceCommandReview=process.env.SPARK_NATIVE_CE_MISSION_COMMAND_REVIEW==='1';
const ceCommandContentReview=process.env.SPARK_NATIVE_CE_MISSION_COMMAND_CONTENT_REVIEW==='1';
if(ceCommandContentReview&&!ceCommandReview)throw Error('Command contents require a fresh isolated command binding workflow');
if(ceCommandReview&&(!ceMissionReview||ceMissionHudReview||cePatrolReview))throw Error('Recovered command binding requires its isolated CE source variant');
if(cePatrolReview&&(!ceMissionReview||ceMissionHudReview))throw Error('Recovered patrol review uses its isolated CE source variant');
if(ceMissionHudReview&&!ceMissionReview)throw Error('Campaign HUD native UI requires the CE mission review');
const ceMissionHudSteps=[
 {
  "title": "Deployment",
  "marker": "awaiting deployment terminal",
  "text": "Use the deployment terminal to begin Operation Black Echo."
 },
 {
  "title": "Marine rescue",
  "marker": "native hostile encounter active",
  "text": "Reach the Marines and eliminate the facility defenders."
 },
 {
  "title": "Technology recovery",
  "marker": "collect classified technology",
  "text": "Recover the classified technology. Keep the Marines alive."
 },
 {
  "title": "Flood outbreak",
  "marker": "optional flood outbreak active",
  "text": "Contain the Flood outbreak before evacuation."
 },
 {
  "title": "Extraction defense",
  "marker": "defend extraction",
  "text": "Defend the extraction point."
 },
 {
  "title": "Return to hub",
  "marker": "activate extraction and return to hub",
  "text": "Activate extraction and return all survivors to the hub."
 },
 {
  "title": "Operation complete",
  "marker": "equipment banked and survivors returned",
  "text": "Equipment banked. Survivors extracted. Redeployment is available."
 }
];
const blackEchoReview=process.env.SPARK_NATIVE_BLACK_ECHO_REVIEW==='1',marineTag='characters/marine_armored/marine_armored assault rifle',floodTag='characters/floodcombat_human/floodcombat_human assault rifle';
const blackEchoCombatReview=process.env.SPARK_NATIVE_BLACK_ECHO_COMBAT_REVIEW==='1';
if(ceMissionReview&&(blackEchoReview||process.env.SPARK_FIREFIGHT_GAME_REVIEW==='1'||process.env.SPARK_NATIVE_AI_START_REVIEW==='1'))throw Error('CE source mission review is isolated and never launches a game');
if(blackEchoCombatReview&&!blackEchoReview)throw Error('Native combat authoring requires Black Echo workflow');
const blackEchoPatrolReview=process.env.SPARK_NATIVE_BLACK_ECHO_PATROL_REVIEW==='1';
if(blackEchoPatrolReview&&!blackEchoReview)throw Error('Native patrol authoring requires Black Echo workflow');
const blackEchoStartReview=process.env.SPARK_NATIVE_BLACK_ECHO_START_REVIEW==='1';
if(blackEchoStartReview&&!blackEchoReview)throw Error('Native authored poses require the Black Echo workflow');
const blackEchoDifficultyReview=process.env.SPARK_NATIVE_BLACK_ECHO_DIFFICULTY_REVIEW==='1';
if(blackEchoDifficultyReview&&!blackEchoReview)throw Error('Native campaign population review requires the Black Echo workflow');
const blackEchoIntroReview=process.env.SPARK_NATIVE_BLACK_ECHO_INTRO_REVIEW==='1';
const blackEchoSceneReview=process.env.SPARK_NATIVE_BLACK_ECHO_SCENE_REVIEW==='1';
const blackEchoStoryReview=blackEchoIntroReview||blackEchoSceneReview;
const blackEchoCameraReview=process.env.SPARK_NATIVE_BLACK_ECHO_CAMERA_REVIEW==='1'||blackEchoStoryReview;
if(blackEchoCameraReview&&!blackEchoReview)throw Error('The native camera variant requires the Black Echo native authoring workflow.');
const saveOnly=process.env.SPARK_NATIVE_WORKSHOP_SAVE_ONLY==='1',terminalReview=process.env.SPARK_NATIVE_TERMINAL_REVIEW==='1',controlTag='levels/b40/devices/holo control/b40_holo control';
if(blackEchoReview&&(terminalReview||saveOnly||process.env.SPARK_NATIVE_AI_START_RESUME||process.env.SPARK_FIREFIGHT_ENCOUNTER_REVIEW==='1'||process.env.SPARK_FIREFIGHT_GAME_REVIEW==='1'))throw Error('Run Black Echo native authoring separately from other feature variants.');
if(process.env.SPARK_NATIVE_AI_START_REVIEW==='1'&&(blackEchoReview||terminalReview||process.env.SPARK_FIREFIGHT_ENCOUNTER_REVIEW==='1'||process.env.SPARK_FIREFIGHT_GAME_REVIEW==='1'))throw Error('Run the recovered-start UI variant separately from terminal, append and game variants.');
const aiBehaviorReview=process.env.SPARK_NATIVE_AI_BEHAVIOR_REVIEW==='1';
if(aiBehaviorReview&&process.env.SPARK_NATIVE_AI_START_REVIEW!=='1')throw Error('Native behavior review requires the recovered-source workflow');
const aiCombatReview=process.env.SPARK_NATIVE_AI_COMBAT_REVIEW==='1';
if(aiCombatReview&&process.env.SPARK_NATIVE_AI_START_REVIEW!=='1')throw Error('Native firing/tactics review requires the recovered-source workflow');
const aiFacingReview=process.env.SPARK_NATIVE_AI_FACING_REVIEW==='1';
if(aiFacingReview&&process.env.SPARK_NATIVE_AI_START_REVIEW!=='1')throw Error('Native facing review requires the original AI start source workflow');
const expect=assertion.configure({timeout:60000});

// Inspect the actual reopened campaign ZIP while the editor is already in Mission director.
async function verifyReopenedCampaignExport(page,studio,hasIntro,hasScenes,startingProfile){
 const {unzipSync}=await import('three/addons/libs/fflate.module.js');
 const setup=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Export & compile setup$/})});
 const selection=setup.getByRole('combobox',{name:'HCEEK startup selection',exact:true});
 const opened=await selection.isVisible();
 if(!opened)await setup.locator('summary').click();
 const previous=await selection.inputValue();
 await selection.selectOption('mission');
 const includeStartup=process.env.SPARK_NATIVE_STORY_ZIP==='1';
 const startupToggle=setup.getByRole('checkbox',{name:/Include loadout, devices and campaign events/});
 if(includeStartup){
  await expect(startupToggle).not.toBeChecked();
  await startupToggle.check();
 }
 const bytes=await readExportPayload(page,setup.getByRole('button',{name:'Export HCEEK source tree ZIP',exact:true}),'guilty-spark-h1a-hceek-staging.zip',true);
 if(includeStartup)await startupToggle.uncheck();
 await selection.selectOption(previous);
 if(!opened)await setup.locator('summary').click();
 if(process.env.SPARK_NATIVE_STORY_ZIP==='1')await fs.writeFile(path.join(output,'mission.zip'),bytes,{flag:'wx'});
 const files=unzipSync(bytes),text=name=>Buffer.from(files[name]).toString('utf8');
 const info=JSON.parse(text('READ_ME_FIRST.json'));
 expect(info.campaignEventsOnLoad).toBe(includeStartup);
 if(includeStartup){
  const eventManifest=JSON.parse(text('manifests/gs_logic.hsc.json'));
  expect(startingProfile).toBeTruthy();
  expect(eventManifest.campaignLoadout).toEqual({...startingProfile,name:'gs_campaign_start'});
  expect(eventManifest.dependencies).toContain('starting_profile:gs_campaign_start');
  expect(text(info.scriptDirectory+'/gs_logic.hsc')).toContain('(player_add_equipment (unit (list_get (players) 0)) gs_campaign_start true)');
  expect(text(info.scriptDirectory+'/gs_bootstrap.hsc')).toMatch(/sleep_until gs_logic_ready[\s\S]+wake gs_mission/);
 }
 const mission=text(info.scriptDirectory+'/gs_mission.hsc');
 const manifest=JSON.parse(text('manifests/gs_mission.hsc.json'));
 const hud=manifest.hudMessages;
 expect(info.messageSources).toEqual(['gs_mission_messages.hmt']);
 expect(hud.sourceFile).toBe(info.messageSources[0]);
 const entries=hud.messages;
 for(const [index,beat] of studio.missions.entries()){
  if(beat.hudObjective)expect(entries).toContainEqual({name:'gs_mission_obj_'+(index+1),text:beat.hudText});
  if(beat.soundCue?.caption)expect(entries).toContainEqual({name:'gs_mission_cue_'+(index+1),text:beat.soundCue.caption});
 }
 expect(entries).toContainEqual({name:'gs_mission_fail_2',text:'Rescue failed: not enough survivors. Continuing the operation.'});
 expect(Buffer.from(files[hud.sourceFile])).toEqual(Buffer.from('\ufeff'+entries.map(row=>row.name+'='+row.text+'\r\n').join(''),'utf16le'));
 const standalone=unzipSync(await readExportPayload(page,page.getByRole('button',{name:'Export mission ZIP',exact:true}),
   'guilty-spark-mission-sources.zip',true));
 expect(standalone[hud.sourceFile]).toEqual(files[hud.sourceFile]);
 expect(standalone['gs_mission.hsc']).toEqual(files[info.scriptDirectory+'/gs_mission.hsc']);
 expect(JSON.parse(Buffer.from(standalone['gs_mission.hsc.manifest.json']).toString('utf8'))).toEqual(manifest);
 expect(info.startCommand).toBe('(wake gs_mission)');
 expect(info.sourceFiles.includes('gs_cinematic.hsc')).toBe(!hasIntro);
 expect(manifest.playsIntro===true).toBe(hasIntro);
 expect((mission.match(/^  \(gs_cinematic\)\r?$/gm)??[]).length).toBe(Number(hasIntro));
 expect(mission.includes('(gs_scene_2)')).toBe(hasScenes);
 expect(mission.includes('(gs_scene_5)')).toBe(hasScenes);
 expect(manifest.cameraPoints).toHaveLength(studio.shots.length);
 for(const [i,shot] of studio.shots.entries()){
  const name=shot.cameraMarker||'gs_cs_'+String(i+1).padStart(3,'0');
  const point=manifest.cameraPoints.find(item=>item.name===name);
  expect(point.position).toEqual(shot.cameraPosition);
  expect(point.orientationRadians[2]*180/Math.PI).toBeCloseTo(shot.roll??0,4);
  expect(point.fovRadians*180/Math.PI).toBeCloseTo(shot.fov,4);
 }
 return {sha256:crypto.createHash('sha256').update(bytes).digest('hex'),intro:hasIntro,scenes:hasScenes,
   hudNames:entries.map(row=>row.name),hudTextSha256:crypto.createHash('sha256').update(entries.map(row=>row.text+'\0').join(''),'utf16le').digest('hex'),
   cameraCount:manifest.cameraPoints.length,zipCompiled:false,gameplayVerified:false};
}

// Reuse the reopened Relay Sweep project and inspect the real downloads in memory.
async function verifyReopenedRoundExports(page,prepared,rules,modules){
 const {unzipSync}=await import('three/addons/libs/fflate.module.js');
 const action=name=>page.getByRole('button',{name,exact:true});
 const download=async(name,filename)=>unzipSync(await readExportPayload(page,action(name),filename,true));
 const flat=await download('Export CE script pack','guilty-spark-ce-script-sources.zip');
 const unpack=(files,path)=>Buffer.from(files[path]).toString('utf8');
 const body=unpack(flat,'gs_firefight.hsc');
 const manifest=JSON.parse(unpack(flat,'gs_firefight.hsc.manifest.json'));
 expect(manifest.activation).toBe('(set gs_ff_start true)');
 expect(body).toContain('(script continuous gs_firefight');
 expect(body).not.toContain('(script startup');
 expect(prepared).toContain('\r\n'+body+'\r\n(script startup gs_ff_bootstrap');
 const plan=manifest.scenarioPlan;
 const groups=rules.waves.flatMap(w=>w.groups);
 expect(plan.encounters.map(g=>[g.actorVariantPath,g.count])).toEqual(groups.map(g=>[
   rules.enemies.find(enemy=>enemy.id===g.enemyId).actorVariantPath,g.count]));
 if(rules.nativePlayerProfile)expect(plan.startingProfile.primaryWeapon).toBe(rules.nativePlayerProfile.primaryWeapon);
 const hud=manifest.hudMessages.sourceFile;
 expect(Buffer.from(flat[hud]).toString('utf16le')).toContain('gs_ff_victory=');
 const setup=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Export & compile setup$/})});
 const selection=page.getByRole('combobox',{name:'HCEEK startup selection',exact:true});
 if(!await selection.isVisible())await setup.locator('summary').click();
 await expect(selection).toHaveValue('none');
 for(const mode of ['none','firefight']){
  await selection.selectOption(mode);
  const bytes=await readExportPayload(page,action('Export HCEEK source tree ZIP'),'guilty-spark-h1a-hceek-staging.zip',true);
  const files=unzipSync(bytes);
  if(mode==='none'&&process.env.SPARK_NATIVE_MANUAL_ZIP==='1')await fs.writeFile(path.join(output,'manual.zip'),bytes,{flag:'wx'});
  const info=JSON.parse(unpack(files,'READ_ME_FIRST.json'));
  expect(info.activation).toBe(mode);
  expect(info.startCommand).toBe(mode==='none'?null:manifest.activation);
  const prefix=info.scriptDirectory+'/';
  expect(unpack(files,prefix+'gs_firefight.hsc')).toBe(body);
  expect(JSON.parse(unpack(files,'manifests/gs_firefight.hsc.json'))).toEqual(manifest);
  expect(Buffer.from(files[hud]).equals(Buffer.from(flat[hud]))).toBe(true);
  const startups=Object.keys(files).filter(name=>name.endsWith('.hsc')).flatMap(name=>
   unpack(files,name).match(/\(script startup [^\s)]+/g)??[]);
  expect(startups).toEqual(mode==='none'?[]:['(script startup gs_ff_bootstrap']);
  if(mode==='firefight'){
   const startup=unpack(files,prefix+'gs_bootstrap.hsc');
   expect(prepared.endsWith(startup)).toBe(true);
   if(modules){
    expect([...info.sourceFiles].sort()).toEqual(['gs_bootstrap.hsc','gs_firefight.hsc']);
    for(const name of info.sourceFiles)modules.set(name,files[prefix+name]);
   }
   expect(startup.match(/\((?:set|wake) [^)]*\)/g)).toEqual([manifest.activation]);
  }else expect(files[prefix+'gs_bootstrap.hsc']).toBeUndefined();
 }
 await selection.selectOption('none');
 await setup.locator('summary').click();
 return {bodySha256:crypto.createHash('sha256').update(body).digest('hex'),groups:groups.length,
   hudBytes:flat[hud].length,manual:true,startup:manifest.activation,zipCompiled:false};
}
const hash=async file=>{const digest=crypto.createHash('sha256');for await(const b of createReadStream(file))digest.update(b);return digest.digest('hex');};
await fs.mkdir(await assertQaOutputPath(output));
const workshopHistory=process.env.SPARK_NATIVE_WORKSHOP_HISTORY==='1';
const missionSaveStress=process.env.SPARK_NATIVE_MISSION_SAVE_STRESS==='1';
const recoveryFailure=process.env.SPARK_NATIVE_SAVE_RECOVERY_FAILURE==='1';
const snapshotRestore=process.env.SPARK_NATIVE_SNAPSHOT_RESTORE==='1';
const snapshotSchedule=process.env.SPARK_NATIVE_SNAPSHOT_SCHEDULE==='1';
if(snapshotSchedule&&(!saveOnly||workshopHistory||snapshotRestore||recoveryFailure||missionSaveStress||ceMissionReview||moveRoom))throw Error('Snapshot scheduling requires the isolated Workshop save profile.');
if(workshopHistory&&(!saveOnly||missionSaveStress||recoveryFailure||snapshotRestore||moveRoom))throw Error('Workshop history needs the two-room Save-only profile.');
if((missionSaveStress||recoveryFailure||snapshotRestore)&&(!saveOnly||ceMissionReview))throw Error('Save stress and recovery checks require the isolated no-SDK Save workflow');
const report={scope:snapshotSchedule?'native-snapshot-schedule':snapshotRestore?'native-project-snapshot-restore':recoveryFailure?'native-save-recovery-failure':missionSaveStress?'native-seven-objective-save-stress':saveOnly?'native-workshop-immediate-save-only':'native-solo-creator',schemaVersion:1,complete:false,mockedIpc:false,gameplayVerified:false,appSha256:await hash(app),sourcePreparation:{},errors:[],normalRestarts:0};
let browser,page,child,call,ceScenario;
try{await withDevelopmentWorkspace('firefight-native-ui',async context=>{
 // Legacy Invader resolves the SDK's longest Unicode tag paths within MAX_PATH.
 const fixtureRoot=creatorModeReview&&!process.env.SPARK_BASELINE_PREPARED_TAGS
   ?path.join(context.directory,'src'):path.join(output,'native-fixture');await fs.mkdir(fixtureRoot);
 const exercise=async ({root:sourceRoot,run,tags})=>{
   const resumeFile=ceMissionReview?process.env.SPARK_NATIVE_CE_MISSION_RESUME:process.env.SPARK_NATIVE_AI_START_RESUME;
   let prior;
   if(resumeFile){
    if((!ceMissionReview&&process.env.SPARK_NATIVE_AI_START_REVIEW!=='1')||saveOnly)throw Error('Resume requires its matching native source workflow');
    await assertQaOutputPath(resumeFile,{reservationBytes:0});const info=await fs.lstat(resumeFile);
    if(!info.isFile()||info.isSymbolicLink()||info.size>2*1024**2)throw Error('Invalid recovered-start continuation receipt');
    prior=JSON.parse(await fs.readFile(resumeFile,'utf8'));
    if(ceMissionReview){const mission=prior.ceMission,commandRecovery=ceCommandContentReview&&mission?.stage==='edit native command contents'&&mission.nativeCommandContents?.restoreReaccept===true&&mission.nativeCommandContents.afterSha256===mission.acceptedSourceSha256,compiledStage=mission?.stage==='compile reviewed mission and accepted AI',cinematicRecovery=ceCinematicReview&&mission?.stage==='compile timed cinematic first'&&(prior.normalRestarts>=3||mission?.cinematic?.first?.compiledIndependentReadback===true)&&typeof prior.failedNativeJobId==='string',hudRecovery=ceMissionHudReview&&mission?.stage==='author campaign HUD through Creator Studio'&&(prior.saveFailure?.projectId===mission.projectId||!prior.saveFailure&&mission.hud?.messages?.length===7&&String(prior.error).includes('native-script-attachment'));if(prior.complete||prior.errors?.length||(!commandRecovery&&!compiledStage&&!hudRecovery&&!cinematicRecovery&&mission?.stage!=='edit reviewed mission module')||!mission?.acceptedSourceSha256||mission.parent?.status!=='validated'||prior.normalRestarts<1||(compiledStage&&(!mission.saveRestart||prior.normalRestarts<2||! /^[a-f0-9]{64}$/.test(mission.projectDraftSha256??''))))throw Error('CE continuation lacks its actual saved edit, successful restart and complete source build');}
    else if(prior.complete||prior.errors?.length||prior.originalAiStart?.stage!=='build accepted native starts'||!prior.sourcePreparation?.originalInputsUnchanged||prior.normalRestarts<2)throw Error('Continuation lacks the completed UI/source/restart gate');
   }
   const resumedRoot=prior?.ceMission?.resumedFrom?path.dirname(prior.ceMission.resumedFrom):prior?path.dirname(resumeFile):output;await assertQaOutputPath(resumedRoot,{reservationBytes:0});const library=path.join(resumedRoot,'library'),webview=path.join(resumedRoot,'webview');
   // Share only the device-local shelf between two isolated project libraries.
   let activeLibrary=library;
   async function start(){
    const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));
    const log=await fs.open(path.join(output,'native-ipc-'+report.normalRestarts+'.log'),'wx');
    try{child=spawn(app,[],{windowsHide:true,stdio:['ignore',log.fd,log.fd],env:{...context.env,SPARK_DIAGNOSTICS_IPC_TIMING:'1',GUILTY_SPARK_DATA_DIR:activeLibrary,WEBVIEW2_USER_DATA_FOLDER:webview,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+port}});}finally{await log.close();}
    await context.trackProcess(child);
    await expect.poll(()=>fetch('http://127.0.0.1:'+port+'/json/version').then(r=>r.ok,()=>false)).toBe(true);
    browser=await chromium.connectOverCDP('http://127.0.0.1:'+port);
    await expect.poll(()=>browser.contexts().flatMap(c=>c.pages()).some(p=>p.url().includes('tauri.localhost'))).toBe(true);
    page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('tauri.localhost'));
    page.on('pageerror',error=>report.errors.push(String(error)));
    call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
   }
   async function close(){
    await page.getByRole('button',{name:'Close window',exact:true}).click();
    const saveChanges=page.getByRole('dialog',{name:'Save changes before closing?',exact:true}).getByRole('button',{name:'Save changes',exact:true});await expect.poll(async()=>child.exitCode!==null||child.signalCode!==null?'exited':await saveChanges.isVisible().catch(()=>false)?'save':'waiting').not.toBe('waiting');if(child.exitCode===null&&child.signalCode===null&&await saveChanges.isVisible())await saveChanges.click();
    await waitForQaExit(child);expect(child.exitCode).toBe(0);await browser.close();browser=null;child=null;report.normalRestarts++;
   }
   const state=async id=>{const status=await call('read_workspace_history',{projectId:id});return {...status,project:status.history?.snapshots.find(snapshot=>snapshot.key===status.history.head.current)?.project};};
   const save=async (id,afterRevision)=>{
    await page.evaluate(()=>{
     const began=performance.now(),frame={ran:false};
     window.__sparkSaveFrame=frame;
     window.addEventListener('keydown',function capture(event){
      if(event.key.toLowerCase()!=='s'||!event.ctrlKey)return;
      window.removeEventListener('keydown',capture,true);
      frame.keyTarget=event.target?.tagName;
      setTimeout(()=>{frame.handled=event.defaultPrevented;},0);
     },true);
     requestAnimationFrame(()=>{frame.ran=true;frame.milliseconds=performance.now()-began;});
    });
    try{await page.keyboard.press('Control+s');await expect.poll(async()=>{const head=(await state(id)).history?.head;return !!head&&!head.dirty&&(afterRevision===undefined||head.current!==afterRevision);}).toBe(true);}
    catch(error){
     const current=await state(id),stored=await call('open_project',{id});
     report.saveFailure={projectId:id,currentBrushes:current.project?.quickForge?.workshop?.brushes?.length??0,storedBrushes:stored.project?.quickForge?.workshop?.brushes?.length??0,head:current.history?.head,history:current.project?.history?.slice(-5),currentMaterials:current.project?.quickForge?.materials,storedMaterials:stored.project?.quickForge?.materials,
      controls:await page.evaluate(()=>({hasFocus:document.hasFocus(),visibility:document.visibilityState,animationFrame:window.__sparkSaveFrame,focus:document.activeElement?.outerHTML.slice(0,500),dialogs:[...document.querySelectorAll('[role="dialog"]')].map(e=>e.textContent?.slice(0,500))})),statuses:(await page.getByRole('status').allTextContents()).map(text=>text.slice(-700)).slice(-8)};
     console.log('NATIVE_SAVE_FAILURE',JSON.stringify(report.saveFailure));throw error;
    }
   };
   // Reuse the same42-edit native workflow without preparing an SDK when
   // investigating Save/history responsiveness independently of compilation.
   const exerciseMissionSave=async(fork,record)=>{
     await chooseTool(page,'Creator Studio');await openMissionBeats(page);
     // Reproduce the rapid multi-field load that exposed the original timeout,
     // retaining each authored Undo snapshot and restoring every saved value.
     for(const [i,step]of ceMissionHudSteps.entries()){
      const item=page.locator('.studio-record').filter({has:page.getByRole('button',{name:'Remove beat '+(i+1),exact:true})});
      for(const [name,value]of [['Title',step.title],['Objective / direction',step.text]]){const field=item.getByRole('textbox',{name,exact:true});await revealPagedControl(field);await field.fill(value+' review');await field.fill(value);}
      const panel=item.locator('.studio-native-objective');if(await panel.getAttribute('open')===null){const summary=panel.locator('> summary');await revealPagedControl(summary);await summary.click();}const field=item.getByRole('textbox',{name:'HUD objective '+(i+1),exact:true});await revealPagedControl(field);await field.fill(step.text+' Review.');await field.fill(step.text);await field.blur();
     }
     record.hud.rapidFieldEdits=42;
     const beatRows=page.locator('.studio-mission-record');
     for(let i=0;i<await beatRows.count();i++){const item=beatRows.nth(i);if(await item.getAttribute('open')!==null){const summary=item.locator(':scope > summary');await revealPagedControl(summary);await summary.click();}}
     await expect(page.locator('.studio-beat-body')).toHaveCount(0);
     record.hud.compactBeatList=await beatRows.evaluateAll(rows=>rows.map(row=>({height:row.getBoundingClientRect().height,width:row.clientWidth,scrollWidth:row.scrollWidth})));
     for(const row of record.hud.compactBeatList){expect(row.height).toBeLessThanOrEqual(40);expect(row.scrollWidth).toBeLessThanOrEqual(row.width+1);}
     await page.screenshot({path:path.join(output,'campaign-beat-list.png')});
     const seventh=beatRows.nth(6).locator(':scope > summary');await revealPagedControl(seventh);await seventh.focus();await page.keyboard.press('Enter');await expect(page.locator('.studio-beat-body')).toHaveCount(1);

     const row=page.locator('.studio-record').filter({has:page.getByRole('button',{name:'Remove beat 7',exact:true})});const completion=row.getByText('Native objective & completion',{exact:true});await revealPagedControl(completion);if(await row.locator('.studio-native-objective').getAttribute('open')===null)await completion.click();
     const text=row.getByRole('textbox',{name:'HUD objective 7',exact:true});await revealPagedControl(text);await text.fill(ceMissionHudSteps[6].text+' Ready.');await text.blur();await page.keyboard.press('Control+z');await expect(text).toHaveValue(ceMissionHudSteps[6].text);await page.keyboard.press('Control+y');await expect(text).toHaveValue(ceMissionHudSteps[6].text+' Ready.');await page.keyboard.press('Control+z');await expect(text).toHaveValue(ceMissionHudSteps[6].text);
     const saving=save(fork.id),latency=[];
     const responsiveness=(async()=>{for(let i=0;i<3;i++){const started=Date.now();await Promise.race([call('startup_status'),new Promise((_,reject)=>setTimeout(()=>reject(Error('Windows command loop stopped responding during Save')),5000))]);latency.push(Date.now()-started);}})();
     // Preserve a failed responsiveness gate, but collect the actual Save result
     // before closing its app. Do not abandon a pending Save on a timer rejection.
     const settled=await Promise.allSettled([saving,responsiveness]);
     record.hud.nativeCommandLatencyMs=latency;record.hud.saveSettled=settled[0].status;
     report.saveIpcTraceFile='native-ipc-'+report.normalRestarts+'.log';
     for(const result of settled)if(result.status==='rejected')throw result.reason;
     record.hud.objectiveUndoRedo=true;record.hud.recoverySave=true;record.hud.nativeCommandLatencyMs=latency;
     record.hud.nativePaint=await page.evaluate(()=>window.__sparkSaveFrame);expect(record.hud.nativePaint.ran).toBe(true);expect(record.hud.nativePaint.milliseconds).toBeLessThan(5000);
     const panel=row.locator('.studio-native-objective');record.hud.compactPanel=await panel.evaluate(el=>({height:el.getBoundingClientRect().height,width:el.getBoundingClientRect().width,clientWidth:el.clientWidth,scrollWidth:el.scrollWidth,checkboxes:[...el.querySelectorAll('input[type=checkbox]')].length}));expect(record.hud.compactPanel.checkboxes).toBe(3);expect(record.hud.compactPanel.height).toBeLessThan(210);expect(record.hud.compactPanel.scrollWidth).toBeLessThanOrEqual(record.hud.compactPanel.clientWidth+1);await panel.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'campaign-hud-compact.png')});
   };
   const open=async title=>{await page.locator('.map-card').filter({has:page.getByRole('heading',{name:title,exact:true})}).click();};
   async function dragYawRing(canvas){
    await expect.poll(()=>canvas.evaluate(element=>JSON.parse(element.dataset.gsGizmo).mode)).toBe('rotate');
    const ring=await canvas.evaluate(element=>{const r=element.getBoundingClientRect(),g=JSON.parse(element.dataset.gsGizmo);return {rect:{x:r.x,y:r.y,width:r.width,height:r.height},points:g.rotationHandles.Z,origin:g.origin,gizmo:g};});
    expect(ring.points?.length).toBeGreaterThan(2);let selected;const trials=[];
    for(const point of ring.points){const x=ring.rect.x+(point[0]+1)*ring.rect.width/2,y=ring.rect.y+(1-point[1])*ring.rect.height/2;if(x<ring.rect.x||y<ring.rect.y||x>ring.rect.x+ring.rect.width||y>ring.rect.y+ring.rect.height)continue;await page.mouse.move(x,y);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));const axis=await canvas.evaluate(element=>JSON.parse(element.dataset.gsGizmo).axis);trials.push({x,y,axis});if(axis==='Z'){selected={x,y};break;}}
    (report.gizmoPicking??=[]).push({ring,trials});expect(selected,'the actual projected Z rotation picker must be selectable').toBeTruthy();await page.mouse.down();const cx=ring.rect.x+(ring.origin[0]+1)*ring.rect.width/2,cy=ring.rect.y+(1-ring.origin[1])*ring.rect.height/2,dx=selected.x-cx,dy=selected.y-cy;
    for(let step=1;step<=12;step++){const angle=step*Math.PI/36;await page.mouse.move(cx+dx*Math.cos(angle)-dy*Math.sin(angle),cy+dx*Math.sin(angle)+dy*Math.cos(angle));}await page.mouse.up();
   }
   async function compileAiStart(fork,record,scenario,map,parent,proposal,acceptedHash,squad,point){
    const beforeBuilds=(await call('open_project',{id:fork.id})).project.builds.map(row=>row.id);
    await openStudioMenu(page);const runtime=page.getByRole('combobox',{name:'Active Halo runtime',exact:true,includeHidden:true});await revealPagedControl(runtime);await runtime.selectOption('mccSteam');await page.keyboard.press('Escape');
    await page.locator('.runtime-dock').getByRole('button',{name:'Runtime and tool details',exact:true}).click();
    record.stage='build accepted native starts';await page.getByRole('button',{name:'Build working tag edits',exact:true}).click();
    let changed,compileIssue;await expect.poll(async()=>{changed=(await call('open_project',{id:fork.id})).project.builds.find(row=>!beforeBuilds.includes(row.id));if(changed)report.failedNativeJobId=changed.id;if(!changed)compileIssue=(await page.locator('.toast.error').allTextContents()).find(text=>text.trim())?.slice(-1800);return !!compileIssue||['validated','failed','blocked'].includes(changed?.status);},{timeout:300000,intervals:[1000,2000]}).toBe(true);
    if(compileIssue){record.compilerIssue=compileIssue;throw Error(compileIssue);}expect(changed.status).toBe('validated');
    const folder=path.join(output,'ai-start-independent-readback');await fs.mkdir(folder);await run(path.join(invader,'invader-extract.exe'),['-s',scenario+'.scenario','-t',folder,changed.output]);
    const startKey='encounters['+squad.encounter+'].squads['+squad.squad+'].starting_locations['+point.index+']',key=startKey+'.position';
    const query=await run(path.join(invader,'invader-edit.exe'),['-t',folder,'-G',key,scenario+'.scenario']);const compiledPosition=query.stdout.trim().split(',').map(Number);
    proposal.forEach((value,index)=>expect(compiledPosition[index]).toBeCloseTo(value,5));
    if(record.proposedFacingRadians!==undefined){const result=await run(path.join(invader,'invader-edit.exe'),['-t',folder,'-G',startKey+'.facing',scenario+'.scenario']);const degrees=Number(result.stdout.trim()),radians=degrees*Math.PI/180;expect(Math.abs(Math.atan2(Math.sin(radians-record.proposedFacingRadians),Math.cos(radians-record.proposedFacingRadians)))).toBeLessThan(.000002);record.compiledFacingDegrees=degrees;record.compiledFacingRadians=radians;}expect(await hash(map)).toBe(record.originalCacheSha256);expect(await hash(parent.output)).toBe(record.parentCacheSha256);
    if(record.nativeCombat){const c=record.nativeCombat,prefix='encounters['+c.encounter+']',firing=prefix+'.firing_positions['+c.point+']';const position=(await run(path.join(invader,'invader-edit.exe'),['-t',folder,'-G',firing+'.position',scenario+'.scenario'])).stdout.trim().split(',').map(Number);c.position.forEach((v,i)=>expect(position[i]).toBeCloseTo(v,5));expect((await run(path.join(invader,'invader-edit.exe'),['-t',folder,'-G',firing+'.group_index',scenario+'.scenario'])).stdout.trim()).toBe(c.group);const args=['-t',folder],fields=['attacking','attackingSearch','attackingGuard','defending','defendingSearch','defendingGuard'];for(const field of fields)for(let i=0;i<26;i++)args.push('-G',prefix+'.squads['+c.squad+'].'+field.replace(/[A-Z]/g,c=>'_'+c.toLowerCase())+'.'+String.fromCharCode(97+i));args.push(scenario+'.scenario');const bits=(await run(path.join(invader,'invader-edit.exe'),args)).stdout.trim().split(/\r?\n/).map(Number);expect(bits).toHaveLength(156);fields.forEach((f,k)=>{for(let i=0;i<26;i++)expect(bits[k*26+i]).toBe(Number(c.groups[f].includes(String.fromCharCode(97+i))));});const snapshot=JSON.parse(await fs.readFile(path.join(library,'jobs',changed.id,'working-tags-receipt.json'),'utf8')).scenarioSquadReadback;expect(snapshot.combat).toHaveLength(2+(record.nativeBehavior?1:0));expect(snapshot.includeStarts).toBe(true);expect(snapshot.combat.every(op=>op.sourceSha256===snapshot.sourceSha256)).toBe(true);c.compiled={position,group:c.group,masks:fields.map(f=>c.groups[f].reduce((m,g)=>m+(1<<(g.charCodeAt(0)-97)),0)),readbackTargets:snapshot.combat.length};}
    if(record.nativeBehavior){const b=record.nativeBehavior,prefix='encounters['+b.encounter+'].squads['+b.squad+']';const read=async key=>(await run(path.join(invader,'invader-edit.exe'),['-t',folder,'-G',key,scenario+'.scenario'])).stdout.trim();expect(await read(prefix+'.initial_state')).toBe(b.source.initialState);expect(await read(prefix+'.return_state')).toBe(b.source.returnState);const values=[];for(const p of b.source.starts){const key=prefix+'.starting_locations['+p.index+']';const initialState=await read(key+'.initial_state'),returnState=await read(key+'.return_state');expect(initialState).toBe(p.initialState);expect(returnState).toBe(p.returnState);values.push({index:p.index,initialState,returnState});}const snapshot=JSON.parse(await fs.readFile(path.join(library,'jobs',changed.id,'working-tags-receipt.json'),'utf8')).scenarioSquadReadback;expect(snapshot.combat).toHaveLength((record.nativeCombat?2:0)+1);expect(snapshot.combat.some(op=>op.kind==='encounterSquadBehavior')).toBe(true);b.compiled={initialState:b.source.initialState,returnState:b.source.returnState,starts:values};}
    Object.assign(record,{stage:'passed',complete:true,realUi:true,mouseAxisDrag:true,flightReleased:true,reviewNavigation:true,previewAcceptRestore:true,saveRestart:true,beforePosition:record.beforePosition,proposal,compiledPosition,sourceTagSha256:acceptedHash,cacheSha256:await hash(changed.output),scenarioSha256:await hash(path.join(folder,scenario+'.scenario')),originalAndPreviousGoodUnchanged:true});
    await page.screenshot({path:path.join(output,'ai-start-accepted.png')});await save(fork.id);console.log('ORIGINAL_AI_START_NATIVE',JSON.stringify(record));
   }
   try{
   await start();
   const boot=await call('bootstrap');await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,walkthroughEnabled:false,autoBuild:false,hekDirectory:kit,hekTagsDirectory:tags,invaderDirectory:invader,hekFlavor:ceMissionReview?'legacyHek':'h1aEk',preferredHalo:ceMissionReview?'chupathingyCe':boot.settings.preferredHalo}});
   if(airliftReview){
    const record=report.airlift={stage:'import campaign',gameplayVerified:false};
    const source=path.resolve(process.env.SPARK_NATIVE_AIRLIFT_MAP);
    const original=await hash(source),tag=path.join(tags,'levels/a30/a30.scenario'),stock=await hash(tag);
    const [imported]=await call('import_paths',{paths:[source]});
    expect(imported.inspection.header.version).toBe(13);
    expect(imported.inspection.scenarioPath.replaceAll('\\','/')).toBe('levels/a30/a30');
    const fork=imported.project;
    fork.title='Airlift review';fork.activeBuildTarget=crypto.randomUUID();
    fork.buildTargets=[{id:fork.activeBuildTarget,name:'Airlift MCC',runtimeId:'mccSteam',builder:'h1a-tool',hekDirectory:kit,hekFlavor:'h1aEk',tagsDirectory:tags,invaderDirectory:invader,ceCompatibleTagset:false,openSauce:false}];
    await call('save_project',{project:fork});await page.reload();await chooseTool(page,'Map library');await open(fork.title);
    const build=async(previous=[])=>{
     let row;
     await expect.poll(async()=>{
      row=(await call('project_build_history',{id:fork.id})).builds.find(b=>!previous.includes(b.id));
      if(row)report.failedNativeJobId=row.id;
      if(['failed','blocked','cancelled'].includes(row?.status))throw Error(row.message);
      const error=await page.locator('.toast.error').first().textContent({timeout:100}).catch(()=>null);
      if(!row&&error)throw Error(error);
      return row?.status;
     },{timeout:300000,intervals:[1000,2000]}).toBe('validated');
     return row;
    };
    record.stage='compile source';
    await chooseTool(page,'Build & playtest');
    await page.getByRole('button',{name:'Convert map to MCC',exact:true}).click();
    const parent=await build();record.parent=await hash(parent.output);
    const job=path.join(library,'jobs',parent.id);
    const staged=await fs.stat(path.join(job,'input-sdk-tags.json'));
    const started=await fs.stat(path.join(job,'tags'));
    record.stagingMs=Math.round(staged.birthtimeMs-started.birthtimeMs);
    record.inventory=await hash(path.join(job,'input-sdk-tags.json'));
    record.tagCount=Object.keys(JSON.parse(await fs.readFile(path.join(job,'input-sdk-tags.json'),'utf8'))).length;
    record.stage='open aircraft editor';
    await chooseTool(page,'AI & scenario');
    const pane=page.locator('.native-source-workspace');
    await expect(pane).toBeVisible();
    if(await pane.getAttribute('open')===null)await pane.locator(':scope > summary').click();
    const read=()=>call('native_tag_context',{projectId:fork.id});
    const originalContext=await read();
    record.issue=originalContext.airliftIssue??originalContext.editIssue;
    expect(originalContext.canAppendAirlift).toBe(true);
    for(const [role,vehicle,arrival,departure] of [['ff_pelican','foehammer_first','foehammer_first_in','foehammer_first_exit'],['ff_spirit','lz_cship','lz_cship_enter','lz_cship_landing_exit']]){
     record.stage='choose '+role;
     const current=await read(),start=current.vehicleStarts.find(s=>s.name===vehicle);
     expect(start).toBeTruthy();
     const form=pane.locator('.native-transport-append');
     if(await form.getAttribute('open')===null)await form.locator('> summary').click();
     await form.getByLabel('New native transport role').selectOption(role);
     await form.getByLabel('Copy vehicle and starting pose',{exact:true}).selectOption(String(start.index));
     await expect(form.getByLabel('Native aircraft tag path')).toHaveValue(start.tagPath);
     await expect(form.getByLabel('New aircraft yaw')).toHaveValue(String(start.rotationDegrees[0]));
     await form.getByLabel('Approach recording',{exact:true}).selectOption(arrival);
     await form.getByLabel('Departure recording',{exact:true}).selectOption(departure);
     record.stage='preview '+role;
     await form.getByRole('button',{name:'Preview native aircraft append'}).click();
     const preview=pane.locator('.native-source-preview');
     await expect(preview).toContainText(arrival);
     await expect(preview).toContainText(departure);
     record.stage='accept '+role;
     await preview.getByRole('button',{name:'Accept as new source revision'}).click();
     await expect(pane.getByText(/native files retained/)).toBeVisible({timeout:240000});
     record[role]=(await read()).tagSha256;
     expect(record[role]).not.toBe(current.tagSha256);
    }
    record.stage='save and reopen';await save(fork.id);await close();await start();
    await chooseTool(page,'Map library');await open(fork.title);
    expect((await read()).tagSha256).toBe(record.ff_spirit);
    record.stage='compile aircraft';
    await openStudioMenu(page);const runtime=page.getByRole('combobox',{name:'Active Halo runtime',exact:true,includeHidden:true});await revealPagedControl(runtime);await runtime.selectOption('mccSteam');await page.keyboard.press('Escape');
    await page.locator('.runtime-dock').getByRole('button',{name:'Runtime and tool details',exact:true}).click();
    await page.getByRole('button',{name:'Build working tag edits',exact:true}).click();
    const changed=await build([parent.id]);
    record.output=await hash(changed.output);expect(record.output).not.toBe(record.parent);
    const evidence=JSON.parse(await fs.readFile(path.join(library,'jobs',changed.id,'native-squad-readback.json'),'utf8'));
    expect(evidence.outputSha256).toBe(record.output);
    expect(evidence.reviewedSourceSha256).toBe(record.ff_spirit);
    record.stage='open rebuilt source';
    expect((await read()).tagSha256).toBe(record.ff_spirit);
    expect(evidence.firefightAirlifts.map(a=>a.name).sort()).toEqual(['ff_pelican','ff_spirit']);
    expect(await hash(source)).toBe(original);expect(await hash(tag)).toBe(stock);
    record.aircraft=evidence.firefightAirlifts;
    record.compiledMap=await assertQaOutputPath(changed.output,{reservationBytes:0});
    record.stage='compiled';await close();return;
   }
   if(ceMissionReview){
    const source=path.resolve(process.env.SPARK_NATIVE_CE_MISSION_SOURCE??'');
    if(!process.env.SPARK_NATIVE_CE_MISSION_SOURCE||!tags)throw Error('Select an owned CE mission source and prepared matching tags');
    const originalSha=await hash(source),scenario=ceScenario;expect(scenario).toBeTruthy();
    let fork,record,parent,flood,safe;
    const context=()=>call('native_tag_context',{projectId:fork.id});
    const waitBuild=async(previous)=>{let build;await expect.poll(async()=>{build=(await call('project_build_history',{id:fork.id})).builds.find(row=>!previous.includes(row.id));if(build)report.failedNativeJobId=build.id;if(['failed','blocked','cancelled'].includes(build?.status))throw Error(build.message);if(!build){const latest=(await call('bootstrap')).logs.filter(row=>row.projectId===fork.id&&!previous.includes(row.jobId)).at(-1);if(latest?.phase==='failed'||latest?.phase==='blocked')throw Error(latest.message);}const admission=(await page.locator('.runtime-details-dialog > [role=alert]').allTextContents()).find(text=>text.trim());const issue=admission??(await page.locator('.toast.error,.toast.warning').allTextContents()).find(text=>/blocked compilation|Error:|refused|changed after/i.test(text));if(issue)throw Error(issue);return build?.status;},{timeout:300000,intervals:[1000,2000]}).toBe('validated');return build;};

    if(!prior){
    const [imported]=await call('import_paths',{paths:[source]});expect(imported.inspection.header.version).toBe(609);expect(imported.inspection.header.scenarioType).toBe(0);expect(imported.inspection.scenarioPath.replaceAll('\\','/')).toBe(scenario);
    fork=imported.project;const target=crypto.randomUUID();fork.title='Black Echo CE mission source acceptance';fork.activeBuildTarget=null;
    fork.buildTargets=[{id:target,name:'Reviewed Black Echo CE source',runtimeId:'chupathingyCe',builder:'invader-ce',hekDirectory:null,hekFlavor:null,tagsDirectory:tags,invaderDirectory:invader,ceCompatibleTagset:true,openSauce:false}];
    await call('save_project',{project:fork});await page.reload();await chooseTool(page,'Map library');await open(fork.title);
    record=report.ceMission={projectId:fork.id,originalSha,scenarioPath:scenario,stage:'select CE source target',gameplayVerified:false};
    await chooseTool(page,'Build & playtest');const inputs=page.locator('.build-conversion');await expect(inputs).toBeVisible();const targets=inputs.locator('.gs-build-targets');if(await targets.getAttribute('open')===null)await targets.locator(':scope > summary').click();await targets.getByRole('button',{name:'Use this target',exact:true}).click();await save(fork.id);
    expect((await state(fork.id)).project.activeBuildTarget).toBe(target);
    await page.getByRole('button',{name:'Build for Chupathingy',exact:true}).click();parent=await waitBuild([]);expect(parent.target).toBe('gbx-custom');record.parent=parent;
    if(ceMissionRecoveryBuild){
     const manifest=JSON.parse(await fs.readFile(path.join(library,'jobs',parent.id,'conversion-manifest.json'),'utf8'));
     expect(manifest.recoveredScriptModules).toBeGreaterThan(0);
     const built=await call('open_built_map',{projectId:fork.id,buildId:parent.id});
     expect(built.inspection.scripts.map(({name,scriptType,returnType})=>({name,scriptType,returnType}))).toEqual(imported.inspection.scripts.map(({name,scriptType,returnType})=>({name,scriptType,returnType})));
     expect(await hash(source)).toBe(originalSha);
     Object.assign(record,{stage:'passed',complete:true,outputSha256:await hash(parent.output),recoveredScriptModules:manifest.recoveredScriptModules});
     await close();return;
    }
    if(ceCampaignTimelineReview){
     record.stage='author campaign timeline';
     await chooseTool(page,'Creator Studio');await openMissionBeats(page);
     const rows=page.locator('.studio-mission-record');
     for(const [index,title] of ['Regroup at the Black Echo hub','Depart for the next chapter'].entries()){
      const add=page.getByRole('button',{name:'Add beat',exact:true});await revealPagedControl(add);await add.click();
      const row=rows.nth(index);await row.getByRole('textbox',{name:'Title',exact:true}).fill(title);
      await row.getByRole('combobox',{name:'Mission trigger '+(index+1),exact:true}).selectOption('timer');
      await row.getByText('Native objective & completion',{exact:true}).click();
      if(index===0)await row.getByRole('checkbox',{name:'Save a checkpoint after this objective',exact:true}).check();
      else {
       await row.getByRole('checkbox',{name:'Request native level completion after this beat',exact:true}).check();
       await row.getByRole('combobox',{name:'Campaign destination 2',exact:true}).selectOption('named');
       const destination=row.getByRole('textbox',{name:'Next map 2',exact:true});await destination.fill('be_campaign_next');await destination.press('Tab');
      }
     }
     await save(fork.id);await close();await start();await chooseTool(page,'Map library');await open(fork.title);
     let reopened=(await state(fork.id)).project;
     expect(reopened.studio.missions[0].timerSeconds).toBe(5);expect(reopened.studio.missions[0].checkpoint).toBe(true);expect(reopened.studio.missions[1].nextLevel).toBe('be_campaign_next');
     record.stage='review original controller ownership';
     await chooseTool(page,'Creator Studio');await openMissionBeats(page);
     const buildReview=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Native mission build$/})});
     await revealPagedControl(buildReview.locator(':scope > summary'));if(await buildReview.getAttribute('open')===null)await buildReview.locator(':scope > summary').click();
     await buildReview.getByRole('combobox',{name:'Native mission activation',exact:true}).selectOption('startup');
     await buildReview.getByRole('button',{name:'Prepare recovered mission source…',exact:true}).click();
     const form=page.locator('.native-recovered-mission-source');
     const read=form.getByRole('button',{name:'Read native mission source',exact:true});await revealPagedControl(read);await read.click();
     const destination=form.getByRole('combobox',{name:'Mission source destination',exact:true});await expect(destination.locator('option[value="extracted.hsc"]')).toHaveCount(1);await destination.selectOption('extracted.hsc');
     await form.getByRole('button',{name:'Read original mission module',exact:true}).click();
     const ownership=form.getByRole('checkbox',{name:'Replace the existing mission controller and its startup with this mission timeline.',exact:true});await expect(ownership).toBeEnabled();await ownership.check();
     await form.getByRole('checkbox',{name:'Retire startup body · be_operation',exact:true}).check();
     await form.getByRole('checkbox',{name:'Confirm original mission ownership',exact:true}).check();
     await form.getByRole('button',{name:'Prepare recovered mission draft',exact:true}).click();
     const editor=page.locator('.native-script-attachment').filter({has:form}), text=editor.getByRole('textbox',{name:'Edit source',exact:true});
     await expect(text).toContainText('(map_name "be_campaign_next")');
     await expect(text).toContainText('(game_save)');
     await expect(text).toContainText('(script continuous gs_spirit_trip');
     await expect(text).toContainText('(script continuous gs_pelican_trip');
     await editor.getByRole('button',{name:'Save project draft',exact:true}).click();
     await editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true}).check();
     record.stage='compile recovered campaign timeline';
     const previous=(await call('project_build_history',{id:fork.id})).builds.map(row=>row.id);
     await editor.getByRole('button',{name:'Build reviewed script revision',exact:true}).click();
     const built=await waitBuild(previous);
     const outputTags=path.join(output,'campaign-timeline-readback');await fs.mkdir(outputTags);
     const scenarioPath=(await run(path.join(invader,'invader-info.exe'),['-T','scenario_path',built.output])).stdout.trim();
     await run(path.join(invader,'invader-extract.exe'),['-t',outputTags,'-s',scenarioPath+'.scenario',built.output]);
     const names=(await run(path.join(invader,'invader-edit.exe'),['-t',outputTags,'-G','scripts[*].name',scenarioPath+'.scenario'])).stdout.trim().split(/\r?\n/);
     for(const name of ['gs_mission','gs_mission_bootstrap','gs_spirit_trip','gs_pelican_trip'])expect(names.filter(row=>row===name)).toHaveLength(1);
     expect(await hash(source)).toBe(originalSha);
     await save(fork.id);await close();await start();await chooseTool(page,'Map library');await open(fork.title);
     reopened=(await state(fork.id)).project;expect(reopened.studio.missions[1].nextLevel).toBe('be_campaign_next');
     expect((await call('project_build_history',{id:fork.id})).builds.find(row=>row.id===built.id)).toEqual(built);
     Object.assign(record,{stage:'passed',complete:true,realUi:true,saveRestart:true,outputSha256:await hash(built.output),nativeScripts:names});await close();return;
    }
    const before=await context();expect(before.startEditIssue).toBeNull();
    flood=before.scenarioStartSquads.find(row=>row.encounterName==='be_flood');expect(flood?.starts?.[0]).toBeTruthy();
    // Current admitted candidates may already have the old Covenant position.
    // Move to another actual native start; never invent a position or turn
    // this into an accepted no-op source-edit/readback test.
    const sourceTarget=['be_covenant','be_defense','be_marines'].flatMap(name=>before.scenarioStartSquads.filter(row=>row.encounterName===name).flatMap(row=>(row.starts??[]).map(point=>({row,point})))).find(({point})=>point.position.some((value,axis)=>Math.abs(value-flood.starts[0].position[axis])>1e-5));
    expect(sourceTarget,'The source fixture needs a distinct existing encounter start').toBeTruthy();safe=sourceTarget.point;expect(safe.position).not.toEqual(flood.starts[0].position);
    record.stage='edit native Flood start';record.beforeFlood=flood.starts[0].position;record.safeSourcePoint=safe.position;record.safeSourceBinding={encounter:sourceTarget.row.encounter,squad:sourceTarget.row.squad,encounterName:sourceTarget.row.encounterName,start:sourceTarget.point.index};
    await chooseTool(page,'Tag editor');await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('scnr');await page.locator('.tag-row').click();await page.getByRole('tab',{name:'Native Output',exact:true}).click();
    const panel=page.locator('.native-tag-operations');await panel.locator('> summary').click();await panel.locator('.native-ai-starts > summary').click();await panel.getByRole('combobox',{name:'AI starting-position squad',exact:true}).selectOption(flood.encounter+':'+flood.squad);
    for(const [i,axis]of ['X','Y','Z'].entries())await panel.getByRole('spinbutton',{name:'AI start '+axis,exact:true}).fill(String(safe.position[i]));
    await panel.getByRole('button',{name:'Preview AI starting position',exact:true}).click();const accept=panel.getByRole('button',{name:'Accept as new source revision',exact:true});await expect(accept).toBeEnabled();expect((await context()).tagSha256).toBe(before.tagSha256);await accept.click();
    let accepted;await expect.poll(async()=>{accepted=await context();return accepted.tagSha256;},{timeout:180000}).not.toBe(before.tagSha256);record.acceptedSourceSha256=accepted.tagSha256;
    expect(accepted.scenarioStartSquads.find(row=>row.encounter===flood.encounter&&row.squad===flood.squad).starts[0].position).toEqual(safe.position);await save(fork.id);
    if(ceDeviceReview){
     record.stage='edit native control placement';const original=await context();expect(original.deviceEditIssue).toBeNull();const device=original.scenarioDevices.find(row=>row.class==='ctrl'&&row.name==='extraction_loadout');expect(device).toBeTruthy();const scene=JSON.stringify((await state(fork.id)).project.scene);
     await chooseTool(page,'Creator Studio');await page.getByRole('button',{name:'Add beat',exact:true}).click();const beat=page.locator('.studio-mission-record').last();await beat.getByRole('textbox',{name:'Title',exact:true}).fill('Recovered native loadout terminal');await beat.getByRole('combobox',{name:/^Mission trigger \d+$/,exact:true}).selectOption('deviceActivated');const controls=page.locator('.studio-native-areas');await controls.locator('> summary').click();await controls.getByRole('button',{name:'Read native controls',exact:true}).click();await beat.getByRole('combobox',{name:'Mission terminal 1',exact:true}).selectOption(device.name);await save(fork.id);
     await beat.getByRole('button',{name:'Select objective terminal in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame native device',exact:true})).toBeEnabled();await expect(page.getByRole('button',{name:'Scale (R)',exact:true})).toBeDisabled();await expect(page.locator('.viewport-object-actions:visible')).toHaveCount(1);expect(await page.locator('.native-device-actions').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);const canvas=page.locator('canvas[data-gs-gizmo]');await expect.poll(()=>canvas.getAttribute('data-gs-gizmo').then(v=>v?JSON.parse(v).mode:null)).toBe('translate');
     const h=await canvas.evaluate(e=>{const r=e.getBoundingClientRect(),g=JSON.parse(e.dataset.gsGizmo);return{x:r.x+(g.handles.X[0]+1)*r.width/2,y:r.y+(1-g.handles.X[1])*r.height/2,dx:(g.handles.X[0]-g.origin[0])*r.width/2,dy:-(g.handles.X[1]-g.origin[1])*r.height/2};});const length=Math.hypot(h.dx,h.dy);expect(length).toBeGreaterThan(1);await page.mouse.move(h.x,h.y);await page.mouse.down();await page.mouse.move(h.x+h.dx/length*45,h.y+h.dy/length*45,{steps:12});await page.mouse.up();await page.keyboard.press('e');await dragYawRing(canvas);await page.screenshot({path:path.join(output,'native-device-model.png')});
     expect(JSON.stringify((await state(fork.id)).project.scene)).toBe(scene);expect((await context()).tagSha256).toBe(original.tagSha256);await page.getByRole('button',{name:'Review device source',exact:true}).click();const form=page.locator('.native-device-placements:visible');await expect(form.getByRole('spinbutton',{name:'Device position X',exact:true})).toBeFocused();expect(Number(await form.getByRole('spinbutton',{name:'Device position X',exact:true}).inputValue())).not.toBe(device.position[0]);expect(Number(await form.getByRole('spinbutton',{name:'Device yaw',exact:true}).inputValue())).not.toBe(device.rotationRadians[0]*180/Math.PI);await form.getByRole('button',{name:'Preview device placement',exact:true}).click();const accept=page.getByRole('button',{name:'Accept as new source revision',exact:true});await expect(accept).toBeEnabled();await accept.click();let revised;await expect.poll(async()=>{revised=await context();return revised.tagSha256;}).not.toBe(original.tagSha256);
     const selected=revised.scenarioDevices.find(row=>row.class===device.class&&row.index===device.index);expect({...selected,position:device.position,rotationRadians:device.rotationRadians}).toEqual(device);await page.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(async()=>(await context()).tagSha256).toBe(original.tagSha256);await accept.click();await expect.poll(async()=>(await context()).tagSha256).toBe(revised.tagSha256);record.nativeDevice={original,device:selected,beforeSha256:original.tagSha256,afterSha256:revised.tagSha256,realMouseMoveRotate:true,cacheSceneUnchanged:true,restoreReaccept:true,gameplayVerified:false};record.acceptedSourceSha256=revised.tagSha256;await save(fork.id);
    }
    if(ceVolumeReview){
     record.stage='edit native trigger geometry';const original=await context();expect(original.triggerEditIssue).toBeNull();const index=original.scenarioVolumes.findIndex(v=>v.name==='be_containment'),point=original.scenarioVolumes[index];expect(index).toBeGreaterThanOrEqual(0);expect(point.geometry).toBeTruthy();
     await chooseTool(page,'Creator Studio');const add=page.getByRole('button',{name:'Add beat',exact:true});await revealPagedControl(add);await add.click();const beat=page.locator('.studio-mission-record').last();await beat.getByRole('textbox',{name:'Title',exact:true}).fill('Native containment area');await beat.getByRole('combobox',{name:/^Mission trigger \d+$/,exact:true}).selectOption('triggerVolume');
     const areas=page.locator('.studio-native-areas');await areas.locator('> summary').click();await areas.getByRole('button',{name:'Read native scenario areas',exact:true}).click();await expect(areas).toContainText(original.scenarioVolumes.length+' native areas');await beat.getByLabel('Scenario trigger-volume identifier',{exact:true}).fill(point.name);await save(fork.id);await page.screenshot({path:path.join(output,'campaign-native-areas.png')});
     await beat.getByRole('button',{name:'Select objective area in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame trigger area',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Review trigger source',exact:true}).click();let form=page.locator('.native-trigger-volumes:visible');await expect(form.getByRole('combobox',{name:'Native trigger area',exact:true})).toHaveValue(String(index));record.missionNativeAreaRoute=true;

     const oldSize=Number(await form.getByRole('spinbutton',{name:'Trigger size X',exact:true}).inputValue());await form.getByRole('spinbutton',{name:'Trigger size X',exact:true}).fill(String(oldSize+2));await form.getByRole('spinbutton',{name:'Trigger rotation Z',exact:true}).fill('15');await form.getByRole('button',{name:'Show trigger area in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame trigger area',exact:true})).toBeEnabled();
     const canvas=page.locator('canvas[data-gs-gizmo]');await expect.poll(()=>canvas.getAttribute('data-gs-gizmo').then(s=>s?JSON.parse(s).mode:null)).toBe('translate');const dragAxis=async(pixels)=>{const frame=await canvas.evaluate(e=>{const r=e.getBoundingClientRect(),g=JSON.parse(e.dataset.gsGizmo);return{x:r.x,y:r.y,w:r.width,h:r.height,handle:g.handles.X,origin:g.origin};});const px=frame.x+(frame.handle[0]+1)*frame.w/2,py=frame.y+(1-frame.handle[1])*frame.h/2,dx=(frame.handle[0]-frame.origin[0])*frame.w/2,dy=-(frame.handle[1]-frame.origin[1])*frame.h/2,len=Math.hypot(dx,dy);expect(len).toBeGreaterThan(1);await page.mouse.move(px,py);await page.mouse.down();await page.mouse.move(px+dx/len*pixels,py+dy/len*pixels,{steps:12});await page.mouse.up();};await dragAxis(45);
     await page.keyboard.press('e');await dragYawRing(canvas);await page.keyboard.press('r');await expect.poll(()=>canvas.getAttribute('data-gs-gizmo').then(s=>s?JSON.parse(s).mode:null)).toBe('scale');await dragAxis(24);await page.keyboard.press('w');expect((await context()).tagSha256).toBe(original.tagSha256);await page.getByRole('button',{name:'Review trigger source',exact:true}).click();form=page.locator('.native-trigger-volumes');await expect(form.getByRole('spinbutton',{name:'Trigger center X',exact:true})).toBeFocused();const scaledSize=Number(await form.getByRole('spinbutton',{name:'Trigger size X',exact:true}).inputValue());expect(scaledSize).toBeGreaterThan(0);expect(Math.abs(scaledSize-(oldSize+2))).toBeGreaterThan(.001);await form.getByRole('button',{name:'Preview trigger geometry',exact:true}).click();const accept=page.getByRole('button',{name:'Accept as new source revision',exact:true});await expect(accept).toBeEnabled();expect((await context()).tagSha256).toBe(original.tagSha256);await accept.click();let after;await expect.poll(async()=>{after=await context();return after.tagSha256;}).not.toBe(original.tagSha256);expect(after.scenarioVolumes[index].geometry.dimensions[0]).toBeCloseTo(scaledSize,4);expect(after.scenarioVolumes[index].geometry.corner).not.toEqual(point.geometry.corner);
     await page.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(async()=>(await context()).tagSha256).toBe(original.tagSha256);await accept.click();await expect.poll(async()=>(await context()).tagSha256).toBe(after.tagSha256);record.nativeVolume={index,name:point.name,geometry:after.scenarioVolumes[index].geometry,beforeSha256:original.tagSha256,afterSha256:after.tagSha256,realMouseMoveRotateScale:true,restoreReaccept:true,gameplayVerified:false};record.acceptedSourceSha256=after.tagSha256;await save(fork.id);await page.screenshot({path:path.join(output,'native-trigger-source.png')});
    }
    if(ceCameraReview){
     record.stage='edit recovered native camera';const before=await context();expect(before.cameraEditIssue).toBeNull();const original=before.scenarioCameras.find(p=>p.name==='gs_camera_fixture_b');expect(original).toBeTruthy();let staleError;try{await call('native_operation_preview',{projectId:fork.id,tagId:null,operation:{kind:'cutsceneCamera',point:{...original,position:[original.position[0]+.5,...original.position.slice(1)]},sourceSha256:'0'.repeat(64)}});}catch(error){staleError=String(error);}expect(staleError).toContain('Native source changed after selection');expect((await context()).tagSha256).toBe(before.tagSha256);record.cameraStalePreviewRefused=true;let cameras=panel.locator('.native-cutscene-cameras');await cameras.locator('> summary').click();await cameras.getByRole('combobox',{name:'Native cutscene camera',exact:true}).selectOption(String(original.index));
     await cameras.getByRole('spinbutton',{name:'Cutscene camera X',exact:true}).fill(String(original.position[0]+.5));for(const [axis,value]of [['yaw',60],['pitch',-10],['roll',15],['FOV',80]])await cameras.getByRole('spinbutton',{name:'Cutscene camera '+axis,exact:true}).fill(String(value));await cameras.getByRole('button',{name:'View cutscene camera in Level Editor',exact:true}).click();
     const canvas=page.locator('canvas[data-gs-camera-pose]');await expect.poll(()=>canvas.getAttribute('data-gs-camera-pose').then(s=>s?JSON.parse(s).fov:null)).toBeCloseTo(80,3);let pose=JSON.parse(await canvas.getAttribute('data-gs-camera-pose'));expect(pose.position[0]).toBeCloseTo(original.position[0]+.5,4);record.nativeCamera={index:original.index,name:original.name,beforeSha256:before.tagSha256,viewportBefore:pose,gameplayVerified:false};
     const rect=await canvas.boundingBox();await page.mouse.move(rect.x+rect.width*.55,rect.y+rect.height*.55);await page.mouse.down({button:'right'});await page.keyboard.down('w');try{await expect.poll(()=>canvas.getAttribute('data-gs-camera-pose').then(s=>Math.hypot(...JSON.parse(s).position.map((v,i)=>v-pose.position[i])))).toBeGreaterThan(.1);}finally{await page.keyboard.up('w');await page.mouse.up({button:'right'});}
     record.nativeCamera.viewportAfter=JSON.parse(await canvas.getAttribute('data-gs-camera-pose'));await page.getByRole('button',{name:'Review cutscene camera source',exact:true}).click();cameras=page.locator('.native-cutscene-cameras');await expect(cameras.getByRole('spinbutton',{name:'Cutscene camera X',exact:true})).toBeFocused();await cameras.getByRole('button',{name:'Use Level Editor camera',exact:true}).click();
     const position=[];for(const axis of ['X','Y','Z'])position.push(Number(await cameras.getByRole('spinbutton',{name:'Cutscene camera '+axis,exact:true}).inputValue()));const orientationRadians=[];for(const axis of ['yaw','pitch','roll'])orientationRadians.push(Number(await cameras.getByRole('spinbutton',{name:'Cutscene camera '+axis,exact:true}).inputValue())*Math.PI/180);const fovRadians=Number(await cameras.getByRole('spinbutton',{name:'Cutscene camera FOV',exact:true}).inputValue())*Math.PI/180;expect(Math.hypot(...position.map((v,i)=>v-pose.position[i]))).toBeGreaterThan(.1);expect((await context()).tagSha256).toBe(before.tagSha256);
     await cameras.getByRole('button',{name:'Preview native camera edit',exact:true}).click();const accept=panel.getByRole('button',{name:'Accept as new source revision',exact:true});await expect(accept).toBeEnabled();await accept.click();await expect.poll(async()=>(await context()).tagSha256).not.toBe(before.tagSha256);const after=await context();await panel.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(async()=>(await context()).tagSha256).toBe(before.tagSha256);await accept.click();await expect.poll(async()=>(await context()).tagSha256).toBe(after.tagSha256);record.nativeCamera={...record.nativeCamera,afterSha256:after.tagSha256,position,orientationRadians,fovRadians,restoreReaccept:true,realMouseKeyboardCamera:true};record.acceptedSourceSha256=after.tagSha256;await save(fork.id);
    }
    if(ceCommandReview){
     record.stage='bind native starting command list';const original=await context();expect(original.commandListIssue).toBeNull();const list=original.scenarioCommandLists.find(list=>list.name==='gs_command_fixture_b');expect(list).toBeTruthy();
     const starts=panel.locator('.native-ai-starts'),binding=starts.getByRole('combobox',{name:'AI start command list',exact:true});await expect(binding).toHaveValue('-1');await binding.selectOption(String(list.index));await starts.getByRole('button',{name:'Preview AI start command binding',exact:true}).click();const accept=panel.getByRole('button',{name:'Accept as new source revision',exact:true});await expect(accept).toBeEnabled();expect((await context()).tagSha256).toBe(original.tagSha256);await accept.click();await expect.poll(async()=>(await context()).tagSha256).not.toBe(original.tagSha256);const after=await context();expect(after.scenarioStartSquads.find(row=>row.encounter===flood.encounter&&row.squad===flood.squad).starts[0].commandList).toBe(list.index);expect(after.scenarioCommandLists).toEqual(original.scenarioCommandLists);
     await panel.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(async()=>(await context()).tagSha256).toBe(original.tagSha256);await accept.click();await expect.poll(async()=>(await context()).tagSha256).toBe(after.tagSha256);record.nativeCommand={encounter:flood.encounter,squad:flood.squad,start:0,index:list.index,name:list.name,beforeSha256:original.tagSha256,afterSha256:after.tagSha256,restoreReaccept:true,gameplayVerified:false};record.acceptedSourceSha256=after.tagSha256;await save(fork.id);
    }
    if(ceCommandContentReview){
     record.stage='edit native command contents';const original=await context();expect(original.commandSourceIssue).toBeNull();const list=original.commandSource.lists.find(list=>list.name==='gs_command_fixture_b');expect(list.commands).toHaveLength(2);expect(list.points).toHaveLength(2);
     const form=panel.locator('.native-command-lists');await form.locator(':scope > summary').click();await form.getByRole('combobox',{name:'Native command source list',exact:true}).selectOption(String(list.index));await form.getByRole('combobox',{name:'Native command action',exact:true}).selectOption('go_to');await form.getByRole('spinbutton',{name:'Command Parameter 1',exact:true}).fill('1.25');await form.getByRole('spinbutton',{name:'Command point X',exact:true}).fill(String(safe.position[0]+.25));await form.getByRole('checkbox',{name:'Allow targeting',exact:true}).check();await form.getByText('Native references',{exact:true}).click();await form.getByRole('spinbutton',{name:'Command Point 1',exact:true}).fill('0');await form.getByRole('button',{name:'Preview command list',exact:true}).click();const accept=panel.getByRole('button',{name:'Accept as new source revision',exact:true});await expect(accept).toBeEnabled();expect((await context()).tagSha256).toBe(original.tagSha256);await accept.click();await expect.poll(async()=>(await context()).tagSha256).not.toBe(original.tagSha256);const after=await context(),revised=after.commandSource.lists[list.index];expect(revised.commands[0]).toMatchObject({atom:'go_to',parameters:[1.25,0],point1:0});expect(revised.flags[1]).toBe(true);expect(revised.points[0][0]).toBeCloseTo(safe.position[0]+.25,4);expect(after.scenarioStartSquads).toEqual(original.scenarioStartSquads);
     await panel.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(async()=>(await context()).tagSha256).toBe(original.tagSha256);await accept.click();await expect.poll(async()=>(await context()).tagSha256).toBe(after.tagSha256);record.nativeCommandContents={list:revised,beforeSha256:original.tagSha256,afterSha256:after.tagSha256,restoreReaccept:true,gameplayVerified:false};record.acceptedSourceSha256=after.tagSha256;await save(fork.id);await page.screenshot({path:path.join(output,'native-command-source.png')});
    }
    if(cePatrolReview){
     record.stage='edit recovered native patrol';const original=await context(),encounter=original.scenarioCombat.find(r=>r.name==='be_covenant'),member=encounter?.squads[0];expect(member?.patrol).toBeTruthy();expect(member.patrolIssue??null).toBeNull();
     const difficulty=panel.locator('.native-squad-difficulty');await difficulty.locator('> summary').click();await difficulty.getByRole('combobox',{name:'Native source squad',exact:true}).selectOption(encounter.encounter+':'+member.index);
     let patrol=panel.locator('.native-squad-patrol');await patrol.locator('> summary').click();
     for(let i=member.patrol.points.length;i<2;i++)await patrol.getByRole('button',{name:'Add patrol point',exact:true}).click();
     for(let point=0;point<2;point++){await patrol.getByRole('combobox',{name:'Native patrol point',exact:true}).selectOption(String(point));for(const [i,axis]of ['X','Y','Z'].entries())await patrol.getByRole('spinbutton',{name:'Native patrol '+axis,exact:true}).fill(String(safe.position[i]+(i===0?point*.25:0)));}
     await patrol.getByRole('combobox',{name:'Native patrol point',exact:true}).selectOption('0');
     await patrol.getByRole('button',{name:'Duplicate patrol point',exact:true}).click();await patrol.getByRole('button',{name:'Move point earlier',exact:true}).click();
     await patrol.getByRole('spinbutton',{name:'Native patrol weight',exact:true}).fill('2.5');await patrol.getByRole('spinbutton',{name:'Native patrol minimum wait',exact:true}).fill('0.25');await patrol.getByRole('spinbutton',{name:'Native patrol maximum wait',exact:true}).fill('1.5');await patrol.getByRole('spinbutton',{name:'Native patrol facing degrees',exact:true}).fill('45');
     await patrol.getByRole('button',{name:'Show patrol handles in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame AI patrol point',exact:true})).toBeEnabled();
     const canvas=page.locator('canvas[data-gs-gizmo]');await expect.poll(()=>canvas.getAttribute('data-gs-gizmo').then(s=>s?JSON.parse(s).mode:null)).toBe('translate');
     const frame=await canvas.evaluate(e=>{const r=e.getBoundingClientRect(),g=JSON.parse(e.dataset.gsGizmo);return{x:r.x,y:r.y,w:r.width,h:r.height,handle:g.handles.X,origin:g.origin};});const px=frame.x+(frame.handle[0]+1)*frame.w/2,py=frame.y+(1-frame.handle[1])*frame.h/2,dx=(frame.handle[0]-frame.origin[0])*frame.w/2,dy=-(frame.handle[1]-frame.origin[1])*frame.h/2,len=Math.hypot(dx,dy);expect(len).toBeGreaterThan(1);
     await page.mouse.move(px,py);await page.mouse.down();await page.mouse.move(px+dx/len*40,py+dy/len*40,{steps:12});await page.mouse.up();expect((await context()).tagSha256).toBe(original.tagSha256);await page.screenshot({path:path.join(output,'native-patrol-viewport.png')});
     await page.getByRole('button',{name:'Review AI patrol source',exact:true}).click();patrol=page.locator('.native-squad-patrol');await expect(patrol.getByRole('spinbutton',{name:'Native patrol X',exact:true})).toBeFocused();expect(Math.abs(Number(await patrol.getByRole('spinbutton',{name:'Native patrol X',exact:true}).inputValue())-safe.position[0])).toBeGreaterThan(.001);
     await patrol.getByRole('button',{name:'Preview native patrol',exact:true}).click();const accept=page.getByRole('button',{name:'Accept as new source revision',exact:true});await expect(accept).toBeEnabled();expect((await context()).tagSha256).toBe(original.tagSha256);await accept.click();await expect.poll(async()=>(await context()).tagSha256).not.toBe(original.tagSha256);const after=await context();
     await page.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(async()=>(await context()).tagSha256).toBe(original.tagSha256);await accept.click();await expect.poll(async()=>(await context()).tagSha256).toBe(after.tagSha256);
     record.nativePatrol={encounter:encounter.encounter,squad:member.index,source:after.scenarioCombat.find(r=>r.encounter===encounter.encounter).squads.find(r=>r.index===member.index).patrol,beforeSha256:original.tagSha256,afterSha256:after.tagSha256,realMouseViewport:true,restoreReaccept:true,gameplayVerified:false};record.acceptedSourceSha256=after.tagSha256;await save(fork.id);
    }
    if(ceMissionHudReview){
     record.stage='author campaign HUD through Creator Studio';await chooseTool(page,'Creator Studio');await openMissionBeats(page);
     for(const [i,step]of ceMissionHudSteps.entries()){
      const add=page.getByRole('button',{name:'Add beat',exact:true});await revealPagedControl(add);await add.click();
      const row=page.locator('.studio-record').filter({has:page.getByRole('button',{name:'Remove beat '+(i+1),exact:true})});
      const title=row.getByRole('textbox',{name:'Title',exact:true});await revealPagedControl(title);await title.fill(step.title);
      const direction=row.getByRole('textbox',{name:'Objective / direction',exact:true});await revealPagedControl(direction);await direction.fill(step.text);
      const completion=row.getByText('Native objective & completion',{exact:true});await revealPagedControl(completion);await completion.click();
      await row.getByRole('checkbox',{name:'Author native HUD objective text for this beat',exact:true}).check();
      const text=row.getByRole('textbox',{name:'HUD objective '+(i+1),exact:true});await revealPagedControl(text);await text.fill(step.text);await text.blur();
     }
     const last=page.getByRole('textbox',{name:'HUD objective 7',exact:true});await page.keyboard.press('Control+z');await expect(last).not.toHaveValue(ceMissionHudSteps[6].text);await page.keyboard.press('Control+y');await expect(last).toHaveValue(ceMissionHudSteps[6].text);await save(fork.id);
     record.hud={messages:ceMissionHudSteps.map((step,i)=>({name:'gs_mission_obj_'+(i+1),text:step.text})),objectiveUndoRedo:true};
    }
    }else{
     record=report.ceMission={...prior.ceMission,resumedFrom:resumeFile};parent=record.parent;fork=(await call('open_project',{id:record.projectId})).project;
     expect(await hash(source)).toBe(record.originalSha);expect(await hash(parent.output)).toBe(parent.sha256);await chooseTool(page,'Map library');await open(fork.title);
     const current=await context();if(ceCinematicReview&&prior.ceMission.cinematic?.first){const first=prior.ceMission.cinematic.first;expect(current.buildId).toBe(first.built.id);expect(first.built.status).toBe('validated');expect(await hash(first.built.output)).toBe(first.mapSha256);}else expect(current.tagSha256).toBe(record.acceptedSourceSha256);flood=current.scenarioStartSquads.find(row=>row.encounterName==='be_flood');safe={position:record.safeSourcePoint};expect(flood.starts[0].position).toEqual(safe.position);
    }
    if(ceCinematicReview){
     record.stage='author existing-camera cinematic take';
     const originalCameras=(await context()).scenarioCameras;
     const points=['gs_camera_fixture_a','gs_camera_fixture_b'].map(name=>originalCameras.find(p=>p.name===name));points.forEach(point=>expect(point).toBeTruthy());
     const takePanel=async()=>{
      const dialog=page.locator('[role=dialog].runtime-details-dialog');if(!await dialog.isVisible())await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();
      const editor=page.locator('.native-script-attachment');await revealPagedControl(editor.locator('> summary'));if(await editor.getAttribute('open')===null)await editor.locator('> summary').click();
      const take=editor.locator('.native-cinematic-source');await revealPagedControl(take.locator('> summary'));if(await take.getAttribute('open')===null)await take.locator('> summary').click();
      const read=take.getByRole('button',{name:'Read native cameras & modules',exact:true});await read.click();await expect(read).toBeEnabled();await expect(take.getByRole('combobox',{name:'Existing cinematic camera',exact:true})).toBeVisible();return {editor,take};
     };
     let take;if(!prior){({take}=await takePanel());
     for(const point of points){await take.getByRole('combobox',{name:'Existing cinematic camera',exact:true}).selectOption(String(point.index));await take.getByRole('button',{name:'Add native camera to take',exact:true}).click();}
     await expect.poll(async()=>(await state(fork.id)).project.studio?.shots?.length).toBe(2);
     await page.keyboard.press('Control+z');await expect.poll(async()=>(await state(fork.id)).project.studio?.shots?.length).toBe(1);
     await page.keyboard.press('Control+y');await expect.poll(async()=>(await state(fork.id)).project.studio?.shots?.length).toBe(2);await save(fork.id);}
     const setDuration=async(seconds)=>{
      ({take}=await takePanel());await take.getByRole('button',{name:'Edit take timing in Machinima',exact:true}).click();
      await expect(page.locator('[role=dialog].runtime-details-dialog')).toHaveCount(0);
      await page.getByRole('button',{name:points[1].name,exact:true}).click();await openDrawer(page,'Lens & composition');
      const duration=page.getByRole('spinbutton',{name:'Key duration (seconds)',exact:true});await revealPagedControl(duration);await duration.fill(String(seconds));await duration.press('Tab');
      await expect.poll(async()=>(await state(fork.id)).project.studio.shots[1].durationMs).toBe(seconds*1000);
      return duration;
     };
     if(!prior){await setDuration(3);await page.keyboard.press('Control+z');await expect.poll(async()=>(await state(fork.id)).project.studio.shots[1].durationMs).toBe(2000);
     await page.keyboard.press('Control+y');await expect.poll(async()=>(await state(fork.id)).project.studio.shots[1].durationMs).toBe(3000);
     record.stage='match existing shot without changing timing';
     await chooseTool(page,'Creator Studio');await page.getByRole('tab',{name:'Cinematic timeline',exact:true}).click();
     const loadCameras=page.getByRole('button',{name:'Read camera points',exact:true});
     await revealPagedControl(loadCameras);await loadCameras.click();
     const usePose=page.getByRole('button',{name:'Use scenario camera pose for shot 2',exact:true});
     await expect(usePose).toBeEnabled();
     const savedShot=async()=>(await state(fork.id)).project.studio.shots[1];
     const beforePose=await savedShot(),degrees=points[1].orientationRadians[2]*180/Math.PI;
     const changedRoll=degrees>0?-15:15;
     const field=page.locator('.studio-record').nth(1).getByRole('spinbutton',{name:'Roll',exact:true});
     await revealPagedControl(field);await field.fill(String(changedRoll));await field.press('Tab');
     await expect.poll(async()=>(await savedShot()).roll).toBe(changedRoll);
     await usePose.click();
     await expect.poll(async()=>(await savedShot()).roll).toBeCloseTo(degrees,4);
     const repaired=await savedShot();
     expect(repaired).toMatchObject({id:beforePose.id,durationMs:3000,cameraMarker:points[1].name,cameraPosition:points[1].position});
     await usePose.focus();await page.keyboard.press('Control+z');
     await expect.poll(async()=>(await savedShot()).roll).toBe(changedRoll);
     await page.keyboard.press('Control+y');await expect.poll(savedShot).toEqual(repaired);
     await save(fork.id);await close();await start();await chooseTool(page,'Map library');await open(fork.title);
     expect(await savedShot()).toEqual(repaired);
     record.cameraPoseMatch={name:repaired.cameraMarker,durationMs:repaired.durationMs,undoRedo:true,savedRestart:true};}
     const prepare=async()=>{const panels=await takePanel();const button=panels.take.getByRole('button',{name:'Prepare timed cinematic source',exact:true});await revealPagedControl(button);await button.click();await expect.poll(async()=>(await state(fork.id)).project.scenarioScriptDraft?.filename).toBe('gs_cinematic.hsc');return panels;};
     let panels;if(!prior){panels=await prepare();await save(fork.id);const savedDraft=(await state(fork.id)).project.scenarioScriptDraft;
     await close();await start();await chooseTool(page,'Map library');await open(fork.title);expect((await state(fork.id)).project.scenarioScriptDraft).toEqual(savedDraft);
     panels=await prepare();await save(fork.id);}
     const compile=async(panels,ticks,label)=>{
      const draft=(await state(fork.id)).project.scenarioScriptDraft;expect(draft.content).toContain('(camera_set '+points[1].name+' '+ticks+')');if(!ceCinematicTriggerReview||label==='first')expect(draft.content).not.toContain('(script startup');else expect(draft.content).toContain('(script startup gs_cinematic_start');
      const review=panels.editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(review);await review.check();
      const button=panels.editor.getByRole('button',{name:label==='first'?'Attach source & compile':'Build reviewed script revision',exact:true});await revealPagedControl(button);await expect(button).toBeEnabled();
      const beforeBuilds=(await call('project_build_history',{id:fork.id})).builds.map(row=>row.id);record.stage='compile timed cinematic '+label;await button.click();const built=await waitBuild(beforeBuilds);const currentMessage=page.locator('.build-history').getByText(built.message,{exact:true});await revealPagedControl(page.locator('.build-history > summary'));if(await page.locator('.build-history').getAttribute('open')===null)await page.locator('.build-history > summary').click();await expect(currentMessage).toBeVisible();await save(fork.id);
      const receiptPath=path.join(library,'jobs',built.id,'working-tags-receipt.json'),receipt=JSON.parse(await fs.readFile(receiptPath,'utf8'));
      expect(receipt.scenarioSquadReadback.cameras).toEqual(originalCameras);
      const readback=path.join(output,'cinematic-readback-'+label);await fs.mkdir(readback);await run(path.join(invader,'invader-extract.exe'),['-t',readback,'-s',scenario+'.scenario',built.output]);
      const data=path.join(readback,'data');await fs.mkdir(data);await run(path.join(invader,'invader-recover.exe'),['-t',readback,'-d',data,scenario+'.scenario']);
      const hsc=path.join(data,path.posix.dirname(scenario),'scripts/extracted.hsc'),compiled=await fs.readFile(hsc,'utf8');expect(compiled).toContain('(camera_set '+points[1].name+' '+ticks+')');expect(compiled).toContain('(player_enable_input 1)');expect(compiled).toContain('(script static void gs_cinematic');expect(compiled).toContain('(script dormant forerunner_extraction_complete');expect(compiled).toContain('(unit_has_weapon');
      if(ceCinematicTriggerReview&&label!=='first'){const controller=compiled.slice(compiled.indexOf('(script startup gs_cinematic_start'));expect(controller.startsWith('(script startup gs_cinematic_start')).toBe(true);if(label==='disabled'){expect(controller).toContain('(sleep_until 0 15)');expect(controller).not.toContain('(gs_cinematic)');expect(controller).not.toContain('(volume_test_objects');}else{expect(controller).toContain('(volume_test_objects be_containment (players))');expect(controller).toContain('(gs_cinematic)');}}
      const read=async key=>(await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-G',key,scenario+'.scenario'])).stdout.trim();
      for(const point of points){const key='cutscene_camera_points['+point.index+']';expect(await read(key+'.name')).toBe(point.name);const position=(await read(key+'.position')).split(',').map(Number);point.position.forEach((v,i)=>expect(position[i]).toBeCloseTo(v,5));}
      expect(await hash(built.output)).toBe(built.sha256);await save(fork.id);return {built,ticks,mapSha256:built.sha256,receiptSha256:await hash(receiptPath),scenarioSha256:await hash(path.join(readback,scenario+'.scenario')),recoveredSourceSha256:await hash(hsc),compiledIndependentReadback:true};
     };
     if(prior){expect(prior.appSha256).toBe(report.appSha256);expect(fork.studio.shots.map(s=>s.cameraMarker)).toEqual(points.map(p=>p.name));expect(fork.studio.shots[1].durationMs).toBe(prior.ceMission.cinematic?.first?4000:3000);record.priorCinematicUiEvidence={receiptSha256:await hash(resumeFile),appSha256:prior.appSha256,normalRestarts:prior.normalRestarts,scope:prior.ceMission.cinematic?.first?'Earlier actual native take/history/Save/restarts and first compiled readback are linked by the prior receipt; its changed-draft confirmation was automatically dismissed. This run accepts that explicit confirmation, reviews/rebuilds the timing revision, reads it back and restarts.':'Earlier Add/timing Undo/Redo, Save/three restarts and native compile passed; independent Invader boolean-encoding assertion failed before explicit build Save. Saved source is verified unchanged; this continuation reprepares and compiles its saved take, then saves the result before readback.'};if(!prior.ceMission.cinematic?.first){panels=await prepare();await save(fork.id);}}
     record.cinematic=prior?.ceMission.cinematic??{first:await compile(panels,90,'first'),takeUndoRedo:true,timingUndoRedo:true,takeAndDraftRestart:true,gameplayVerified:false};
     await setDuration(4);await save(fork.id);if(ceCinematicTriggerReview){panels=await takePanel();const activation=panels.take.getByRole('combobox',{name:'Cinematic activation',exact:true});await activation.selectOption('area');await panels.take.getByRole('combobox',{name:'Cinematic trigger area',exact:true}).selectOption('be_containment');await page.keyboard.press('Control+z');await page.keyboard.press('Control+y');await expect(panels.take.getByRole('combobox',{name:'Cinematic trigger area',exact:true})).toHaveValue('be_containment');await panels.take.getByRole('button',{name:'Save take settings',exact:true}).click();await expect.poll(async()=>(await state(fork.id)).history.head.dirty).toBe(false);}page.once('dialog',async dialog=>{expect(dialog.type()).toBe('confirm');expect(dialog.message()).toContain('Replace the current project script draft');await dialog.accept();});panels=await prepare();const originalModule=panels.take.getByText('Original module retained for review',{exact:true});await revealPagedControl(originalModule);await originalModule.click();await expect(panels.take.getByRole('textbox',{name:'Original cinematic module',exact:true})).toHaveValue(/camera_set gs_camera_fixture_b 90/);
     expect((await state(fork.id)).project.scenarioScriptDraft.replaceExisting).toBe(true);await save(fork.id);record.cinematic.revision=await compile(panels,120,'revision');
     await close();await start();await chooseTool(page,'Map library');await open(fork.title);const restored=(await state(fork.id)).project;expect(restored.builds.find(b=>b.id===record.cinematic.revision.built.id)).toEqual(record.cinematic.revision.built);expect((await context()).buildId).toBe(record.cinematic.revision.built.id);expect(restored.studio.shots[1].durationMs).toBe(4000);expect(restored.scenarioScriptDraft.content).toContain('(camera_set '+points[1].name+' 120)');
     if(ceCinematicTriggerReview){expect(restored.studio.cinematicTriggerVolume).toBe('be_containment');record.cinematic.areaTrigger={volume:'be_containment',history:true,saveRestart:true};panels=await takePanel();await panels.take.getByRole('combobox',{name:'Cinematic activation',exact:true}).selectOption('manual');await panels.take.getByRole('button',{name:'Save take settings',exact:true}).click();await expect.poll(async()=>(await state(fork.id)).history.head.dirty).toBe(false);page.once('dialog',async dialog=>{expect(dialog.type()).toBe('confirm');expect(dialog.message()).toContain('Replace the current project script draft');await dialog.accept();});panels=await prepare();const original=panels.take.getByText('Original module retained for review',{exact:true});await revealPagedControl(original);await original.click();await expect(panels.take.getByRole('textbox',{name:'Original cinematic module',exact:true})).toHaveValue(/volume_test_objects be_containment/);await save(fork.id);record.cinematic.disabled=await compile(panels,120,'disabled');await close();await start();await chooseTool(page,'Map library');await open(fork.title);const disabled=(await state(fork.id)).project;expect(disabled.studio.cinematicTriggerVolume??null).toBeNull();expect(disabled.builds.find(b=>b.id===record.cinematic.disabled.built.id)).toEqual(record.cinematic.disabled.built);expect((await context()).buildId).toBe(record.cinematic.disabled.built.id);expect(await hash(record.cinematic.revision.built.output)).toBe(record.cinematic.revision.mapSha256);record.cinematic.areaTrigger.disabledSaveRestart=true;}
     expect(await hash(source)).toBe(originalSha);expect(await hash(parent.output)).toBe(parent.sha256);expect(await hash(record.cinematic.first.built.output)).toBe(record.cinematic.first.mapSha256);expect(report.errors).toEqual([]);
     panels=await takePanel();await page.screenshot({path:path.join(output,'native-cinematic-take.png')});Object.assign(record,{stage:'passed',complete:true,realUi:true,originalAndPreviousGoodUnchanged:true});await close();return;
    }
    const compileResume=!!prior&&prior.ceMission.stage==='compile reviewed mission and accepted AI';
    const hudRecovery=!!prior&&ceMissionHudReview&&prior.ceMission.stage==='author campaign HUD through Creator Studio';
    if(hudRecovery){
     expect(fork.studio.missions.map(beat=>beat.hudText)).toEqual(ceMissionHudSteps.map(step=>step.text));
     record.hud={messages:ceMissionHudSteps.map((step,i)=>({name:'gs_mission_obj_'+(i+1),text:step.text})),recoveredFromSaveTimeout:!!prior.saveFailure,continuedAfterSourcePanelTimeout:!prior.saveFailure};
    }
    if(ceMissionHudReview&&!compileResume)await exerciseMissionSave(fork,record);

    if(compileResume){const draft=(await state(fork.id)).project.scenarioScriptDraft;expect(draft).toBeTruthy();expect(crypto.createHash('sha256').update(draft.content).digest('hex')).toBe(record.projectDraftSha256);}
    await openStudioMenu(page);const runtime=page.getByRole('combobox',{name:'Active Halo runtime',exact:true,includeHidden:true});await revealPagedControl(runtime);await runtime.selectOption('chupathingyCe');await page.keyboard.press('Escape');
    await page.locator('.runtime-dock').getByRole('button',{name:'Runtime and tool details',exact:true}).click();const editor=page.locator('.native-script-attachment');await expect(editor).toBeVisible();await editor.locator('> summary').click();if(!prior||hudRecovery||ceCommandContentReview){await expect(editor.getByRole('button',{name:'List recovered modules',exact:true})).toBeEnabled();await editor.getByRole('button',{name:'List recovered modules',exact:true}).click();await editor.getByRole('button',{name:'Edit selected module',exact:true}).click();}
    if(!compileResume){
    const text=editor.getByRole('textbox',{name:'Edit source',exact:true});await expect(text).toBeVisible();
    // Optimistic UI may render before its serialized native history commit.
    // Require the exact displayed source (textarea LF line endings) in the
    // journal before reading it; the original native bytes stay untouched.
    const displayed=await text.inputValue();await expect.poll(async()=>(await state(fork.id)).project?.scenarioScriptDraft?.content.replaceAll('\r\n','\n')).toBe(displayed);
    const original=(await state(fork.id)).project.scenarioScriptDraft.content;expect(await text.inputValue()).toBe(original.replaceAll('\r\n','\n')); expect(original).toContain('(unit_has_weapon');expect(original).toContain('(script dormant forerunner_extraction_complete');
    const needle='    (ai_place be_defense)';expect(original.split(needle)).toHaveLength(2);let revised=original.replaceAll('\r\n','\n').replace(needle,'    ; Spark-authored three-second evacuation-defense preparation.\n    (sleep 90)\n'+needle);
    if(ceMissionHudReview){for(const [i,step]of ceMissionHudSteps.entries()){const marker='(print '+JSON.stringify('be stage: '+step.marker)+')';expect(revised.split(marker)).toHaveLength(2);revised=revised.replace(marker,marker+'\n  (hud_set_objective_text gs_mission_obj_'+(i+1)+')');}}
    record.stage='edit reviewed mission module';await text.fill(revised);await editor.locator('> summary').click();await page.keyboard.press('Control+z');await expect.poll(async()=>(await state(fork.id)).project.scenarioScriptDraft?.content).toBe(original);await page.keyboard.press('Control+y');await expect.poll(async()=>(await state(fork.id)).project.scenarioScriptDraft?.content).toBe(revised);await save(fork.id);
    record.projectDraftSha256=crypto.createHash('sha256').update(revised).digest('hex');await close();await start();await chooseTool(page,'Map library');await open(fork.title);expect((await state(fork.id)).project.scenarioScriptDraft.content).toBe(revised);expect((await context()).tagSha256).toBe(record.acceptedSourceSha256);record.saveRestart=true;if(ceMissionHudReview){expect((await state(fork.id)).project.studio.missions.map(beat=>beat.hudText)).toEqual(ceMissionHudSteps.map(step=>step.text));record.hud.objectiveSaveRestart=true;await chooseTool(page,'Creator Studio');const rows=page.locator('.studio-mission-record');await expect(rows).toHaveCount(7);await expect(rows.first()).not.toHaveAttribute('open');await expect(rows.nth(6)).toHaveAttribute('open');await expect(page.locator('.studio-beat-body')).toHaveCount(1);record.hud.compactExpansionRestart=true;}
    }
    if(!compileResume){await page.locator('.runtime-dock').getByRole('button',{name:'Runtime and tool details',exact:true}).click();await page.locator('.native-script-attachment > summary').click();}
    await page.locator('.native-script-attachment').getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true}).check();
    const beforeBuilds=(await call('open_project',{id:fork.id})).project.builds.map(row=>row.id);record.stage='compile reviewed mission and accepted AI';
    if(ceMissionHudReview){
     const hud=page.locator('.native-mission-hud');await revealPagedControl(hud.locator('> summary'));await hud.locator('> summary').click();await hud.getByRole('button',{name:'Prepare mission HUD messages',exact:true}).click();
     const list=hud.getByRole('list',{name:'Campaign HUD message review',exact:true});await expect(list.getByRole('listitem')).toHaveCount(7);for(const step of ceMissionHudSteps)await expect(list).toContainText(step.text);
     const build=hud.getByRole('button',{name:'Build script & mission HUD',exact:true});await expect(build).toBeDisabled();const review=hud.getByRole('checkbox',{name:'I reviewed the mission messages and their HaloScript references.',exact:true});await revealPagedControl(review);await review.check();await expect(build).toBeEnabled();await page.screenshot({path:path.join(output,'campaign-hud-native-review.png')});await build.click();record.hud.reviewedNativeUi=true;
    }else await page.getByRole('button',{name:'Build reviewed script revision',exact:true}).click();
    const built=await waitBuild(beforeBuilds);record.build=built;
    record.stage='save and reopen compiled source revision';await save(fork.id);await close();await start();await chooseTool(page,'Map library');await open(fork.title);
    const reopenedBuilds=(await call('project_build_history',{id:fork.id})).builds;expect(reopenedBuilds.find(row=>row.id===built.id)).toEqual(built);record.compiledBuildRestart=true;
    const readback=path.join(output,'ce-mission-readback');await fs.mkdir(readback);await run(path.join(invader,'invader-extract.exe'),['-t',readback,'-s',scenario+'.scenario',built.output]);
    const position=(await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-G','encounters['+flood.encounter+'].squads['+flood.squad+'].starting_locations[0].position',scenario+'.scenario'])).stdout.trim().split(',').map(Number);safe.position.forEach((v,i)=>expect(position[i]).toBeCloseTo(v,5));
    if(ceDeviceReview){const p=record.nativeDevice,d=p.device,key=(d.class==='ctrl'?'controls':'machines')+'['+d.index+']',get=async field=>(await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-G',key+'.'+field,scenario+'.scenario'])).stdout.trim();(await get('position')).split(',').map(Number).forEach((v,i)=>expect(v).toBeCloseTo(d.position[i],4));(await get('rotation')).split(',').map(v=>Number(v)*Math.PI/180).forEach((v,i)=>expect(Math.abs(Math.atan2(Math.sin(v-d.rotationRadians[i]),Math.cos(v-d.rotationRadians[i])))).toBeLessThan(.000002));expect(Number(await get('name'))).toBe(d.nameIndex);const receipt=JSON.parse(await fs.readFile(path.join(library,'jobs',built.id,'working-tags-receipt.json'),'utf8'));expect(receipt.scenarioSquadReadback.devices.find(row=>row.class===d.class&&row.index===d.index)).toEqual(d);expect((await state(fork.id)).project.studio.missions[0].triggerRef).toBe(d.name);p.compiledIndependentReadback=true;p.referenceSaveRestart=true;}
    if(ceVolumeReview){const p=record.nativeVolume,key='trigger_volumes['+p.index+']',field=async name=>(await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-G',key+'.'+name,scenario+'.scenario'])).stdout.trim();expect(await field('name')).toBe(p.name);expect(await field('type')).toBe('rotational');for(const [name,expected]of [['rotation_vector_forward',p.geometry.forward],['rotation_vector_up',p.geometry.up],['starting_corner',p.geometry.corner],['ending_corner_offset',p.geometry.dimensions]])(await field(name)).split(',').map(Number).forEach((v,i)=>expect(v).toBeCloseTo(expected[i],4));const receipt=JSON.parse(await fs.readFile(path.join(library,'jobs',built.id,'working-tags-receipt.json'),'utf8'));expect(receipt.scenarioSquadReadback.volumes[p.index]).toEqual({name:p.name,kind:1,geometry:p.geometry});p.compiledIndependentReadback=true;}
    if(ceCameraReview){const p=record.nativeCamera,key='cutscene_camera_points['+p.index+']',read=async field=>(await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-G',key+'.'+field,scenario+'.scenario'])).stdout.trim();expect(await read('name')).toBe(p.name);const position=(await read('position')).split(',').map(Number),orientationRadians=(await read('orientation')).split(',').map(n=>Number(n)*Math.PI/180),fovRadians=Number(await read('field_of_view'))*Math.PI/180;p.position.forEach((v,i)=>expect(position[i]).toBeCloseTo(v,4));p.orientationRadians.forEach((v,i)=>expect(Math.abs(Math.atan2(Math.sin(v-orientationRadians[i]),Math.cos(v-orientationRadians[i])))).toBeLessThan(.000002));expect(fovRadians).toBeCloseTo(p.fovRadians,5);record.nativeCamera.compiledIndependentReadback={position,orientationRadians,fovRadians};}
    if(ceCommandReview){const p=record.nativeCommand,key='encounters['+p.encounter+'].squads['+p.squad+'].starting_locations['+p.start+'].command_list';const index=Number((await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-G',key,scenario+'.scenario'])).stdout.trim());expect(index).toBe(p.index);const name=(await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-G','command_lists['+index+'].name',scenario+'.scenario'])).stdout.trim();expect(name).toBe(p.name);const commands=Number((await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-C','command_lists['+index+'].commands',scenario+'.scenario'])).stdout.trim());expect(commands).toBe(ceCommandContentReview?2:0);record.nativeCommand.compiledIndependentReadback={index,name,commands};}
    if(ceCommandContentReview){const p=record.nativeCommandContents,l=p.list,prefix='command_lists['+l.index+']',get=async field=>(await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-G',prefix+'.'+field,scenario+'.scenario'])).stdout.trim();expect(await get('commands[0].atom_type')).toBe(l.commands[0].atom);expect(Number(await get('commands[0].parameter1'))).toBeCloseTo(l.commands[0].parameters[0],5);expect(Number(await get('commands[0].point_1'))).toBe(0);expect(Number(await get('flags.allow_targeting'))).toBe(1);(await get('points[0].position')).split(',').map(Number).forEach((v,i)=>expect(v).toBeCloseTo(l.points[0][i],4));const receipt=JSON.parse(await fs.readFile(path.join(library,'jobs',built.id,'working-tags-receipt.json'),'utf8'));expect(receipt.scenarioSquadReadback.commandLists[l.index]).toEqual(l);p.compiledIndependentReadback=true;}
    if(cePatrolReview){const p=record.nativePatrol,key='encounters['+p.encounter+'].squads['+p.squad+'].move_positions';const field=async name=>(await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-G',name,scenario+'.scenario'])).stdout.trim();
     const count=Number((await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-C',key,scenario+'.scenario'])).stdout.trim());expect(count).toBe(p.source.points.length);
     for(const [i,point]of p.source.points.entries()){const prefix=key+'['+i+']',position=(await field(prefix+'.position')).split(',').map(Number),wait=(await field(prefix+'.time')).split(',').map(Number);point.position.forEach((v,j)=>expect(position[j]).toBeCloseTo(v,4));expect(Number(await field(prefix+'.weight'))).toBeCloseTo(point.weight,5);wait.forEach((v,j)=>expect(v).toBeCloseTo(point.waitSeconds[j],5));expect(Number(await field(prefix+'.facing'))).toBeCloseTo(point.facingRadians*180/Math.PI,3);const animation=Number(await field(prefix+'.animation'));expect(animation>32767?animation-65536:animation).toBe(point.animation);expect(Number(await field(prefix+'.sequence_id'))).toBe(point.sequenceId);}
     const receipt=JSON.parse(await fs.readFile(path.join(library,'jobs',built.id,'working-tags-receipt.json'),'utf8'));expect(receipt.scenarioSquadReadback.combat.some(op=>op.kind==='encounterSquadPatrol')).toBe(true);p.compiledIndependentReadback=true;
    }
    const recovered=path.join(readback,'data');await fs.mkdir(recovered);await run(path.join(invader,'invader-recover.exe'),['-t',readback,'-d',recovered,scenario+'.scenario']);const compiledSource=await fs.readFile(path.join(recovered,path.posix.dirname(scenario),'scripts/extracted.hsc'),'utf8');expect(compiledSource).toMatch(/\(sleep 90\)\s*\(ai_place be_defense\)/);expect(compiledSource).toContain('(unit_has_weapon');expect(compiledSource).toContain('(script dormant forerunner_extraction_complete');
    if(ceMissionHudReview){
     const receipt=JSON.parse(await fs.readFile(path.join(library,'jobs',built.id,'working-tags-receipt.json'),'utf8')),hud=receipt.generatedMissionHud;expect(hud.messages).toHaveLength(7);expect(hud.ownedNames).toEqual(record.hud.messages.map(row=>row.name));
     await run(path.join(invader,'invader-extract.exe'),['-t',readback,'-s','gs_hud*',built.output]);const nativeHud=path.join(readback,hud.tagPath+'.hud_message_text');expect(await hash(nativeHud)).toBe(hud.tagSha256);
     for(const [i,step]of ceMissionHudSteps.entries()){expect(compiledSource).toContain('(hud_set_objective_text gs_mission_obj_'+(i+1)+')');expect(hud.messages[i]).toEqual({name:'gs_mission_obj_'+(i+1),panels:[{kind:'text',value:step.text}]});}
     record.hud.nativeTagSha256=await hash(nativeHud);record.hud.compiledIndependentReadback=true;record.hud.compiledSaveRestart=true;
    }
    expect(await hash(source)).toBe(originalSha);expect(await hash(parent.output)).toBe(parent.sha256);record.compiledFloodPosition=position;record.outputSha256=await hash(built.output);expect(record.outputSha256).toBe(built.sha256);record.independentScenarioSha256=await hash(path.join(readback,scenario+'.scenario'));record.independentSourceSha256=await hash(path.join(recovered,path.posix.dirname(scenario),'scripts/extracted.hsc'));
    const nativeLog=await fs.readFile(path.join(library,'logs',built.id+'.jsonl'),'utf8');expect(Buffer.byteLength(nativeLog)).toBeLessThan(16*1024**2);const nativeEvents=nativeLog.trim().split(/\r?\n/).map(JSON.parse).filter(row=>row.jobId===built.id);expect(nativeEvents.some(row=>row.phase==='validated')).toBe(true);expect(nativeEvents.some(row=>row.severity==='tool')).toBe(true);record.nativeWarnings=nativeEvents.filter(row=>row.severity==='warning'||/^WARNING\b|Built successfully with .* warnings/.test(row.message)).map(row=>row.message);expect(nativeEvents.map(row=>row.message).join('\n')).not.toMatch(/be_flood.*outside|outside.*be_flood|starting location\[0-0\]/i);
    await chooseTool(page,'Build & playtest');await expect(page.locator('.build-target')).toContainText('Ready to build');await expect(page.getByRole('button',{name:'Build for Chupathingy',exact:true})).toBeEnabled();const history=page.locator('.build-history');await revealPagedControl(history.locator('> summary'));if(await history.getAttribute('open')===null)await history.locator('> summary').click();const message=history.getByText(built.message,{exact:true});await expect(message).toBeVisible();await message.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'ce-mission-built.png')});Object.assign(record,{stage:'passed',complete:true,realUi:true,sourceUnchangedUntilAccept:true,scriptUndoRedo:true,originalAndPreviousGoodUnchanged:true});await close();return;
   }
   if(prior){
    const original=prior.originalAiStart;await chooseTool(page,'Map library');await open('Recovered native AI start acceptance');
    const fork=(await call('open_project',{id:original.sourceProjectId})).project;
    const context=await call('native_tag_context',{projectId:fork.id});
    const squad=context.scenarioStartSquads.find(row=>row.encounterName==='gs_w01_g01'),point=squad?.starts?.[0];expect(point).toBeTruthy();
    expect(context.tagSha256).toBe(original.sourceTagSha256);const proposal=original.proposal;expect(proposal).toHaveLength(3);proposal.forEach((v,i)=>expect(point.position[i]).toBeCloseTo(v,5));
    if(original.nativeCombat){const c=original.nativeCombat,row=context.scenarioCombat.find(r=>r.encounter===c.encounter),p=row?.points.find(p=>p.index===c.point);expect(p?.group).toBe(c.group);c.position.forEach((v,i)=>expect(p.position[i]).toBeCloseTo(v,5));expect(row.squads.find(s=>s.index===c.squad).groups).toEqual(c.groups);}
    if(original.nativeBehavior){const b=original.nativeBehavior,row=context.scenarioCombat.find(r=>r.encounter===b.encounter)?.squads.find(r=>r.index===b.squad);expect(row?.behavior).toEqual(b.source);}
    const beforePosition=original.beforePosition??prior.independentReadback.nativePositions[0];expect(proposal).not.toEqual(beforePosition);
    report.priorUiEvidence={sha256:await hash(resumeFile),appSha256:prior.appSha256,scope:'Earlier actual handle/accept/Restore/reapply/Save/restart actions; this run resumes the retained source build without repeating SDK/project preparation'};
    const record=report.originalAiStart={...original,beforePosition,proposal,sourceTagSha256:context.tagSha256,previewAcceptRestore:true,saveRestart:true};
    const map=prior.nativeBuild.build.output,parent=prior.nativeSourceForkBuild;
    expect(await hash(map)).toBe(record.originalCacheSha256);expect(await hash(parent.output)).toBe(record.parentCacheSha256);
    const scenario=prior.nativeBuild.sources.scenarioPath.replaceAll('\\','/');
    await compileAiStart(fork,record,scenario,map,parent,proposal,context.tagSha256,squad,point);
    await close();return;
   }
   // A fresh project from the existing creator API, then the actual Workshop
   // example button. These are not recovered proprietary scenario/tag bytes.
   const created=await call('create_quickforge_project',{title:'Native solo Firefight fixture',template:'customBlank',target:'mccSteam'});
   await page.reload();await open(created.project.title);
   await page.getByRole('button',{name:'BSP Workshop',exact:true}).click();
   await expect.poll(async()=>(await state(created.project.id)).history?.head?.current).toBeTruthy();
   const beforeWorkshop=(await state(created.project.id)).history.head.current;
   await page.getByRole('button',{name:moveRoom||transferRoom?'Start with one room':'Two rooms + corridor + ramp',exact:true}).click();
   // The dedicated save reproduction still sends Ctrl+S immediately. For a
   // gameplay fixture wait for the async Workshop edit to reach the editor.
   if(!saveOnly){
    await expect.poll(async()=>{
     const head=(await state(created.project.id)).history?.head;
     return head?.dirty&&head.current!==beforeWorkshop;
    }).toBe(true);
    await expect(page.getByRole('status').filter({hasText:'Unsaved changes'}).first()).toBeVisible();
   }
   await save(created.project.id,beforeWorkshop);
   const p=(await state(created.project.id)).project;
   expect(p.quickForge.workshop.brushes).toHaveLength(moveRoom||transferRoom?1:4);
   report.immediateWorkshopSave={realUi:true,immediate:saveOnly,brushes:p.quickForge.workshop.brushes.length,dirty:(await state(created.project.id)).history.head.dirty};
   if(saveOnly){
    report.sourcePreparation={scope:'No SDK/tag staging or native compilation required for this Save reproduction'};
    if(snapshotSchedule){
     const id=created.project.id,record=report.snapshotSchedule={};
     const list=()=>call('list_project_snapshots',{projectId:id});
     const preview=row=>call('preview_project_snapshot',{projectId:id,snapshotId:row.id,sha256:row.sha256});
     const automatic=async()=>(await list()).filter(r=>r.reason==='periodic');
     const press=async button=>{await revealPagedControl(button);await button.click();};
     const settings=()=>chooseTool(page,'Settings & tools');
     const tab=name=>page.getByRole('tab',{name,exact:true}).click();
     await settings();await tab('Storage & Cache');
     const storage=page.getByRole('region',{name:'Storage and cache settings',exact:true});
     const limit=storage.getByLabel('Maximum automatic map backups',{exact:true});
     await revealPagedControl(limit);await limit.selectOption('1');
     await press(storage.getByRole('button',{name:'Save limit',exact:true}));
     await expect.poll(async()=>(await call('open_project',{id})).project.automaticBackupRetention).toBe(1);
     await press(storage.getByRole('button',{name:'Back up now',exact:true}));
     await expect.poll(async()=>(await list()).filter(r=>r.reason==='manual').length).toBe(1);
     const manual=(await list()).find(r=>r.reason==='manual');
     expect((await preview(manual)).quickForge.workshop.brushes).toHaveLength(4);
     record.manual=manual.sha256;
     console.log('SCHEDULE_MANUAL',manual.sha256);
     await chooseTool(page,'Level editor');
     const build=page.getByRole('button',{name:'Build map',exact:true});
     await press(build);
     await expect.poll(async()=>(await list()).filter(r=>r.reason==='before-build').length,{timeout:14000}).toBe(1);
     const safety=(await list()).find(r=>r.reason==='before-build');
     expect((await preview(safety)).quickForge.workshop.brushes).toHaveLength(4);
     record.beforeBuild=safety.sha256;
     console.log('SCHEDULE_BUILD',safety.sha256);
     await settings();await tab('Games & tools');await tab('Preferences');
     const interval=page.getByRole('spinbutton',{name:'Interval in minutes',exact:true});
     await revealPagedControl(interval);await interval.fill('1');
     await press(page.getByRole('button',{name:'Apply preferences',exact:true}));
     await expect.poll(async()=>(await call('bootstrap')).settings.snapshotIntervalMinutes,{timeout:10000}).toBe(1);
     const started=Date.now();
     await chooseTool(page,'Creator Studio');await openMissionBeats(page);
     await press(page.getByRole('button',{name:'Add beat',exact:true}));
     const title=page.locator('.studio-mission-record').first().getByRole('textbox',{name:'Title',exact:true});
     await revealPagedControl(title);await title.fill('Timed objective');
     await expect.poll(async()=>(await state(id)).history.head.dirty).toBe(true);
     expect(await automatic()).toHaveLength(0);
     console.log('SCHEDULE_WAIT',await title.inputValue());
     await expect.poll(async()=>(await automatic()).length,{intervals:[55000,2500,2500,5000],timeout:85000}).toBe(1);
     record.elapsedMs=Date.now()-started;
     const timed=(await automatic())[0];
     expect((await preview(timed)).studio.missions[0].title).toBe('Timed objective');
     record.timed=timed.sha256;
     await title.fill('Next objective');await save(id);
     // Exercise the same native cap with a genuinely different saved revision.
     expect((await call('open_project',{id})).project.studio.missions[0].title).toBe('Next objective');
     expect(await call('create_project_snapshot',{projectId:id,reason:'periodic'})).toBeNull();
     const kept=async()=>{const rows=await list();expect(rows.filter(r=>r.reason==='periodic')).toHaveLength(1);
      for(const row of [manual,safety,timed])expect(rows.find(r=>r.id===row.id)?.sha256).toBe(row.sha256);};
     await kept();record.capRefused=true;
     await close();await start();await chooseTool(page,'Map library');await open(created.project.title);
     await kept();expect((await preview(timed)).studio.missions[0].title).toBe('Timed objective');
     expect((await call('open_project',{id})).project.studio.missions[0].title).toBe('Next objective');
     record.reopened=true;
     await close();return;
    }
    if(snapshotRestore){
     const id=created.project.id,record=report.snapshotRestore={};
     const projectDir=await assertQaOutputPath(path.join(library,'projects',id),{reservationBytes:0});
     const descriptor=path.join(projectDir,'project.gsproject');
     const readTitle=async()=>(await state(id)).project.studio?.missions[0]?.title;
     const savedTitle=async()=>JSON.parse(await fs.readFile(descriptor,'utf8')).studio?.missions[0]?.title;
     const openDirector=async()=>{await chooseTool(page,'Creator Studio');await openMissionBeats(page);};
     const title=()=>page.locator('.studio-mission-record').first().getByRole('textbox',{name:'Title',exact:true});
     const writeTitle=async value=>{const field=title();await revealPagedControl(field);await field.fill(value);await expect.poll(readTitle).toBe(value);};
     await openDirector();
     const add=page.getByRole('button',{name:'Add beat',exact:true});
     await revealPagedControl(add);await add.click();
     await writeTitle('Snapshotted objective');await save(id);
     const snapshots=page.locator('.gs-snapshots');
     const list=()=>call('list_project_snapshots',{projectId:id});
     await chooseTool(page,'Preservation record');
     const create=snapshots.getByRole('button',{name:'Create snapshot now',exact:true});
     await revealPagedControl(create);await create.click();
     await expect.poll(async()=>(await list()).filter(row=>row.reason==='manual').length).toBe(1);
     const manual=(await list()).find(row=>row.reason==='manual');
     record.snapshotSha256=manual.sha256;
     await openDirector();await writeTitle('Later saved objective');await save(id);
     record.beforeDescriptorSha256=await hash(descriptor);
     await writeTitle('Unsaved before restore');
     expect(await savedTitle()).toBe('Later saved objective');
     const before=(await state(id)).history.head;
     await chooseTool(page,'Preservation record');
     const preview=snapshots.getByRole('button',{name:'Preview restore',exact:true});
     await revealPagedControl(preview);await preview.click();
     const review=snapshots.getByRole('region',{name:'Snapshot restore preview',exact:true});
     const confirm=review.getByRole('button',{name:'Confirm restore',exact:true});
     await expect(confirm).toBeDisabled();
     const acknowledge=review.getByRole('checkbox');
     await revealPagedControl(acknowledge);await acknowledge.check();await revealPagedControl(confirm);await confirm.click();
     await expect(review).toHaveCount(0,{timeout:12000});
     const restored=await state(id);
     record.workingAfterConfirm=await readTitle();record.descriptorAfterConfirm=await savedTitle();
     expect(record.workingAfterConfirm).toBe('Snapshotted objective');
     expect(record.descriptorAfterConfirm).toBe('Snapshotted objective');
     expect(restored.history.head.dirty).toBe(false);
     expect(restored.history.head.past.at(-1)).toBe(before.current);
     record.restoredDescriptorSha256=await hash(descriptor);
     const preserved=(await list()).find(row=>row.reason==='before-restore');
     expect(preserved).toBeTruthy();
     const safety=await call('preview_project_snapshot',{projectId:id,snapshotId:preserved.id,sha256:preserved.sha256});
     expect(safety.studio.missions[0].title).toBe('Unsaved before restore');
     expect((await list()).find(row=>row.id===manual.id).sha256).toBe(manual.sha256);
     record.safetySha256=preserved.sha256;
     const beforeStale=await list();
     const stale=await call('prepare_project_snapshot_restore',{projectId:id,snapshotId:manual.id,sha256:manual.sha256,
      confirmed:true,expectedRevision:restored.history.revision-1}).then(()=>'',String);
     expect(stale).toContain('Project edits changed after restore began');
     expect(await list()).toEqual(beforeStale);
     expect(await hash(descriptor)).toBe(record.restoredDescriptorSha256);
     record.staleRevisionRefused=true;
     await close();await start();await chooseTool(page,'Map library');await open(created.project.title);
     await openDirector();await expect(title()).toHaveValue('Snapshotted objective');
     expect((await state(id)).history.head).toEqual(restored.history.head);
     const director=page.getByRole('tab',{name:'Mission director',exact:true});
     await director.focus();await page.keyboard.press('Control+z');
     await expect(title()).toHaveValue('Unsaved before restore');
     await director.focus();await page.keyboard.press('Control+y');
     await expect(title()).toHaveValue('Snapshotted objective');
     await save(id);expect(await savedTitle()).toBe('Snapshotted objective');
     record.undoRedoAfterRestart=true;record.savedAgain=true;
     await close();return;
    }
    if(recoveryFailure){
     const id=created.project.id,record=report.recoveryFailure={};
     await chooseTool(page,'Settings & tools');
     await page.getByRole('tab',{name:'Storage & Cache',exact:true}).click();
     const storage=page.getByRole('region',{name:'Storage and cache settings',exact:true});
     const limit=storage.getByLabel('Maximum automatic map backups',{exact:true});
     await revealPagedControl(limit);await limit.selectOption('3');
     const saveLimit=storage.getByRole('button',{name:'Save limit',exact:true});
     await revealPagedControl(saveLimit);await saveLimit.click();
     const projectDir=await assertQaOutputPath(path.join(library,'projects',id),{reservationBytes:0});
     const descriptor=path.join(projectDir,'project.gsproject');
     await expect.poll(async()=>JSON.parse(await fs.readFile(descriptor,'utf8')).automaticBackupRetention).toBe(3);
     await expect.poll(async()=>(await state(id)).history.head.dirty).toBe(false);
     const lastSaved=await state(id),head=path.join(projectDir,'window-history','head.json');
     const before={descriptor:await hash(descriptor),head:await hash(head)};
     const obstruction=await assertQaOutputPath(path.join(path.dirname(head),'qa-checkpoint-obstruction'),{reservationBytes:0});
     await fs.mkdir(obstruction);
     try{
      await chooseTool(page,'Creator Studio');await openMissionBeats(page);
      const add=page.getByRole('button',{name:'Add beat',exact:true});await revealPagedControl(add);await add.click();
      const title=page.locator('.studio-mission-record').first().getByRole('textbox',{name:'Title',exact:true});
      await revealPagedControl(title);await title.fill('First retained edit');
      const warning=page.locator('.toast.error').filter({hasText:'Automatic recovery could not be updated'});
      await expect(warning).toContainText('Unexpected history directory entry');
      const titleAtHead=async()=>(await state(id)).project.studio?.missions[0]?.title;
      await expect.poll(titleAtHead).toBe('First retained edit');
      const first=(await state(id)).history.revision;
      await title.fill('Second retained edit');
      await expect.poll(titleAtHead).toBe('Second retained edit');
      const second=(await state(id)).history.revision;
      expect(first).toBeGreaterThan(lastSaved.history.revision);expect(second).toBeGreaterThan(first);
      const director=page.getByRole('tab',{name:'Mission director',exact:true});
      await director.focus();await page.keyboard.press('Control+z');await expect.poll(titleAtHead).toBe('First retained edit');
      await director.focus();await page.keyboard.press('Control+y');await expect.poll(titleAtHead).toBe('Second retained edit');
      await page.keyboard.press('Control+s');
      await expect(page.locator('.toast.error')).toContainText('Unexpected history directory entry');
      await expect(warning).toHaveCount(0);
      expect((await state(id)).history.head.dirty).toBe(true);
      expect(await hash(descriptor)).toBe(before.descriptor);
      expect(await hash(head)).toBe(before.head);
      Object.assign(record,{first,second,acceptedWhileBlocked:true,undoRedo:true,explicitSaveRefused:true,previousDiskHashes:before});
     }finally{await fs.rmdir(obstruction);}
     await save(id);
     const final=await state(id);record.savedHead=final.history.head;
     record.savedDescriptorSha256=await hash(descriptor);expect(record.savedDescriptorSha256).not.toBe(before.descriptor);
     await close();await start();await chooseTool(page,'Map library');await open(created.project.title);
     const resumed=await state(id);
     expect(resumed.history.head).toEqual(record.savedHead);
     expect(resumed.project.studio.missions[0].title).toBe('Second retained edit');
     expect(await hash(descriptor)).toBe(record.savedDescriptorSha256);
     record.restart=true;
     await close();return;
    }
    if(missionSaveStress){
     const record=report.missionSaveStress={hud:{},actualControls:true,gameplayVerified:false};
     await chooseTool(page,'Creator Studio');
     for(const [i,step]of ceMissionHudSteps.entries()){
      const add=page.getByRole('button',{name:'Add beat',exact:true});await revealPagedControl(add);await add.click();
      const row=page.locator('.studio-mission-record').nth(i);
      for(const [name,value]of [['Title',step.title],['Objective / direction',step.text]]){const field=row.getByRole('textbox',{name,exact:true});await revealPagedControl(field);await field.fill(value);}
      const summary=row.locator('.studio-native-objective > summary');await revealPagedControl(summary);await summary.click();
      const show=row.getByRole('checkbox',{name:'Show native HUD objective while this beat is active',exact:true});await revealPagedControl(show);await show.check();
      const text=row.getByRole('textbox',{name:'HUD objective '+(i+1),exact:true});await revealPagedControl(text);await text.fill(step.text);
     }
     await exerciseMissionSave(created.project,record);
     const saved=await state(created.project.id);expect(saved.history.head.dirty).toBe(false);expect(saved.history.head.past.length).toBeGreaterThan(0);
     const previous=saved.history.snapshots.find(row=>row.key===saved.history.head.past.at(-1)).project;
     record.savedHead=saved.history.head;record.savedStudioSha256=crypto.createHash('sha256').update(JSON.stringify(saved.project.studio)).digest('hex');
     const descriptor=path.join(library,'projects',created.project.id,'project.gsproject');
     const recovery=descriptor+'.bak';
     const revision=async file=>({sha256:await hash(file),fileId:String((await fs.stat(file,{bigint:true})).ino)});
     const expected={descriptor:await revision(descriptor),recovery:await revision(recovery)};
     expect(expected.recovery.sha256).not.toBe(expected.descriptor.sha256);
     const savedMessage=page.locator('.toast.success').filter({hasText:'Project saved.'});
     await expect(savedMessage).toBeVisible();
     await savedMessage.getByRole('button',{name:'Dismiss message',exact:true}).click();
     await page.keyboard.press('Control+s');
     await expect(savedMessage).toBeVisible();
     expect(await revision(descriptor)).toEqual(expected.descriptor);
     expect(await revision(recovery)).toEqual(expected.recovery);
     expect((await state(created.project.id)).history.head).toEqual(saved.history.head);
     record.repeatedSavePreserved=expected;
     await close();await start();await chooseTool(page,'Map library');await open(created.project.title);await chooseTool(page,'Creator Studio');await openMissionBeats(page);
     const resumed=await state(created.project.id);expect(resumed.history.head).toEqual(saved.history.head);expect(resumed.project.studio).toEqual(saved.project.studio);
     for(const [i,step]of ceMissionHudSteps.entries()){
      const row=page.locator('.studio-mission-record').nth(i);await expect(row.getByRole('textbox',{name:'Title',exact:true})).toHaveValue(step.title);await expect(row.getByRole('textbox',{name:'Objective / direction',exact:true})).toHaveValue(step.text);
      const summary=row.locator('.studio-native-objective > summary');if(await row.locator('.studio-native-objective').getAttribute('open')===null){await revealPagedControl(summary);await summary.click();}await expect(row.getByRole('textbox',{name:'HUD objective '+(i+1),exact:true})).toHaveValue(step.text);
     }
     const tab=page.getByRole('tab',{name:'Mission director',exact:true});await tab.focus();await page.keyboard.press('Control+z');await expect.poll(async()=>(await state(created.project.id)).project.studio).toEqual(previous.studio);
     await tab.focus();await page.keyboard.press('Control+y');await expect.poll(async()=>(await state(created.project.id)).project.studio).toEqual(saved.project.studio);await save(created.project.id);
     record.fullProcessRestart=true;record.retainedUndoRedo=true;record.savedStateRestored=true;record.recoveredNativeMissionAcceptance=false;
     await page.screenshot({path:path.join(output,'mission-save-restarted.png')});console.log('NATIVE_MISSION_SAVE_STRESS',JSON.stringify(record));
    }
    if(!missionSaveStress){
     const id=created.project.id,record=report.immediateWorkshopSave;
     const descriptor=await assertQaOutputPath(path.join(library,'projects',id,'project.gsproject'),{reservationBytes:0});
     const disk=async()=>JSON.parse(await fs.readFile(descriptor,'utf8')).quickForge;
     const compareSaved=async()=>{
      const current=await state(id);
      expect(current.history.head.dirty).toBe(false);
      expect(current.history.head.savedKey).toBe(current.history.head.current);
      expect(current.project.quickForge.workshop).toEqual(p.quickForge.workshop);
      const persisted=await disk();
      expect(persisted.workshop).toEqual(p.quickForge.workshop);
      expect(persisted.materials).toEqual(p.quickForge.materials);
     };
     await compareSaved();
     record.firstDescriptor=await hash(descriptor);
     await close();await start();await chooseTool(page,'Map library');await open(created.project.title);
     await expect(page.getByRole('button',{name:'BSP Workshop',exact:true})).toBeVisible();
     await compareSaved();
     expect(await hash(descriptor)).toBe(record.firstDescriptor);
     record.fullProcessRestart=true;
     // No intervening wait between the history shortcut and Save.
     await page.keyboard.press('Control+z');await save(id);
     expect((await disk()).workshop??null).toBeNull();
     record.undoDescriptor=await hash(descriptor);
     expect(record.undoDescriptor).not.toBe(record.firstDescriptor);
     await page.keyboard.press('Control+y');await save(id);
     await compareSaved();
     record.redoDescriptor=await hash(descriptor);
     record.retainedUndoRedo=true;
     if(workshopHistory){
      async function workshopField(){
       const room=page.locator('.bsp-source-list button').filter({hasText:'Room B'});
       if(!await room.isVisible())await page.getByRole('button',{name:'BSP Workshop',exact:true}).click();
       await room.click();
       return page.locator('.bsp-source-fields').getByRole('group',{name:'Position',exact:true}).getByRole('spinbutton',{name:'Y',exact:true});
      }
      async function preference(){
       await chooseTool(page,'Settings & tools');
       await page.getByRole('tab',{name:'Games & tools',exact:true}).click();
       await page.getByRole('tab',{name:'Preferences',exact:true}).click();
       const input=page.getByRole('spinbutton',{name:'Undo history limit',exact:true});
       await revealPagedControl(input);
       return input;
      }
      const y=doc=>doc.workshop.brushes.find(b=>b.id==='room-b').position[1];
      let field=await workshopField();
      await expect(field).toHaveValue('0');
      const change=async value=>{
       await field.fill(String(value));await field.press('Tab');
       await expect(field).toBeEnabled();
       await expect(field).toHaveValue(String(value));
      };
      const shortcut=async (keys,value)=>{
       await field.focus();await page.keyboard.press(keys);
       await expect(field).toHaveValue(String(value));
      };
      // Exercise real numeric edits beyond the default bound. Check every
      // retained coordinate rather than inferring success from the input.
      const edits=Array.from({length:101},(_,i)=>(i+1)/64);
      for(const value of edits)await change(value);
      await save(id);
      const full=(await state(id)).history;
      expect(full.head.limit).toBe(100);expect(full.head.past).toHaveLength(100);
      const saved=new Map(full.snapshots.map(s=>[s.key,s.project.quickForge]));
      expect(full.head.past.map(k=>y(saved.get(k)))).toEqual(edits.slice(0,-1));
      expect(y(await disk())).toBe(edits.at(-1));
      record.defaultHistory={limit:full.head.limit,edits:edits.length,retained:full.head.past.length};
      const limit=await preference();await expect(limit).toHaveValue('100');
      await limit.fill('3');await limit.press('Tab');
      await expect.poll(async()=>(await state(id)).history.head.limit).toBe(3);
      expect((await state(id)).history.head.past).toEqual(full.head.past.slice(-3));
      await chooseTool(page,'Level editor');field=await workshopField();
      await expect(field).toHaveValue(String(edits.at(-1)));
      await change(2);await save(id);expect(y(await disk())).toBe(2);
      for(const offset of [-1,-2,-3,-3])await shortcut('Control+z',edits.at(offset));
      await expect.poll(async()=>(await state(id)).history.head.past.length).toBe(0);
      await shortcut('Control+Shift+z',edits.at(-2));
      await shortcut('Control+y',edits.at(-1));
      await shortcut('Control+y',2);await save(id);
      const after=(await state(id)).history.head;
      expect(after.past).toHaveLength(3);expect(after.future).toHaveLength(0);
      expect(after.savedKey).toBe(after.current);
      const finalHash=await hash(descriptor);
      await close();await start();await chooseTool(page,'Map library');await open(created.project.title);
      field=await workshopField();await expect(field).toHaveValue('2');
      expect((await state(id)).history.head).toEqual(after);
      expect(await hash(descriptor)).toBe(finalHash);
      await expect(await preference()).toHaveValue('3');
      record.customHistory={limit:after.limit,retained:after.past.length,finalY:y(await disk()),finalHash,fullProcessRestart:true};
     }
    }
    await page.screenshot({path:path.join(output,'workshop-save.png')});await close();return;
   }
   p.title=enhancedZombieReview?enhancedTitle:zombieModeReview?'Survival Supply Gate':creatorModeReview?'Relay Sweep':'Native solo Firefight acceptance';p.quickForge.name=p.title;p.quickForge.gameMode=creatorModeReview?'slayer':'firefight';
   p.quickForge.materials[0].shaderPath='levels/test/tutorial/shaders/example_tutorial_metal_floor';p.quickForge.skyPath='levels/test/bloodgulch/bloodgulch';
   p.quickForge.spawns=p.quickForge.spawns.slice(0,1);p.quickForge.spawns[0].position=[-5,-4,0.1];p.quickForge.placements=[];p.quickForge.objectives=[];
   p.firefight={schemaVersion:1,title:'Native solo round',sourceSha256:null,seed:1,playerCount:2,teamLives:5,allowRevives:false,rounds:1,endless:false,preparationMs:1000,countdownMs:1000,intermissionMs:1000,spawnIntervalMs:500,spawnTimeoutMs:5000,stuckTimeoutMs:60000,maxSpawnAttempts:3,maxAlive:4,maxTotalPerWave:4,difficultyStepPercent:25,extraPlayerCountPercent:50,startingEquipment:[],replenishAmmoEachWave:false,supplyDropTags:[],
    enemies:[{id:'grunt',name:'Grunt',actorVariantPath:'characters/grunt/grunt minor plasma pistol',points:100}],spawnZones:[{id:'enemy-zone',position:[4,3,0.1],radius:2,enabled:true}],
    waves:[{id:'first',name:'First wave',boss:false,scoreMultiplierMilli:1000,groups:[{enemyId:'grunt',count:1}]},{id:'second',name:'Second wave',boss:false,scoreMultiplierMilli:1000,groups:[{enemyId:'grunt',count:2}]}]};
   if(supplyReview){
    const fixture=JSON.parse(await fs.readFile(new URL('../docs/fixtures/source-only-native-door.json',import.meta.url),'utf8')).quickForge;
    const [door]=fixture.placements;
    const {tagId,sourceProjectId,sourceSha256,...placement}=door;
    p.quickForge.placements=[
      ...(zombieModeReview?[{...placement,name:'Supply barricade',position:timeoutReview?[0,3,0]:[-3,-4,0.1],rotation:[0,0,0]}]:[]),
      {...placement,id:crypto.randomUUID(),name:'Supply shotgun',tagClass:'weap',tagPath:'weapons/shotgun/shotgun',position:enhancedResupplyReview?[-2.9,-3,0.2]:[-3.9,-4,0.2],rotation:[0,0,0]},
      ...(sets?[{...placement,id:crypto.randomUUID(),name:'Victory rifle',tagClass:'weap',tagPath:'weapons/assault rifle/assault rifle',position:[-4,2,0.2],rotation:[0,0,0]}]:[]),
      ...(enhancedResupplyReview?[
       {...placement,id:crypto.randomUUID(),name:'Pistol ammo south',tagClass:'weap',tagPath:'weapons/pistol/pistol',position:[-3.9,-4,0.2],rotation:[0,0,0]},
       {...placement,id:crypto.randomUUID(),name:'Pistol ammo west',tagClass:'weap',tagPath:'weapons/pistol/pistol',position:[-5,-2,0.2],rotation:[0,0,0]},
      ]:[]),
    ];
   }
   const countReview=creatorModeReview&&!zombieModeReview&&!enhancedZombieReview;
   if(countReview||zombieModeReview){
    // Pin the disposable tags to this project across discovery and restart.
    p.activeBuildTarget=crypto.randomUUID();
    p.buildTargets=[{id:p.activeBuildTarget,name:zombieModeReview?'Survival Supply H1A':'Relay Sweep H1A',runtimeId:'mccSteam',builder:'h1a-tool',hekDirectory:kit,hekFlavor:'h1aEk',tagsDirectory:tags,invaderDirectory:invader,ceCompatibleTagset:false,openSauce:false}];
   }
   if(wavePickup&&zombieModeReview)p.quickForge.spawns[0].position=[-1,3,0.1];
   if(timeoutReview)p.quickForge.spawns[0].facing=0;
   if(countReview||roomPair){
    // Keep the ramp out of the line of sight for the native combat check.
    p.quickForge.spawns[0].position=[-1,3,0.1];
    // Separate firing lanes for co-op. A single start stacks the joining player
    // directly behind the host with friendly fire enabled.
    p.quickForge.spawns.push({...p.quickForge.spawns[0],id:crypto.randomUUID(),name:'North start',position:[-1,4.5,0.1]});
    if(countReview){
     p.firefight.waves[0].groups[0].count=2;
     p.firefight.waves[1].groups[0].count=1;
    }
   }
   // Loose tags do not prove a matching source across projects. Substitute a
   // destination weapon explicitly, then remove its reference placement.
   const supply=transferRoom?{...p.quickForge.placements[1],id:crypto.randomUUID(),
    name:'Room reward',tagPath:surfaceRecovery?'weapons/shotgun/shotgun':'weapons/pistol/pistol'}:null;
   if(transferRoom)p.quickForge.placements[1].name='Local shotgun';
   const seed=path.join(output,'authored-round.gsproject');await fs.writeFile(seed,JSON.stringify(p),{flag:'wx'});
   await page.getByRole('button',{name:'Close map '+created.project.title,exact:true}).click();
   const presetReview=countReview&&process.env.SPARK_NATIVE_WAVE_PRESET==='1';
   const zoneReview=process.env.SPARK_NATIVE_WAVE_ZONES==='1';
   if(zoneReview&&(!countReview||presetReview||nativeRoundFacing===null))throw Error('Use the Relay Sweep creator and facing checks without a preset for manual wave routing.');
   async function expandSection(section){
    const summary=section.locator(':scope > summary');
    await revealPagedControl(summary);
    if(!await section.evaluate(el=>el.open))await summary.click();
   }
   async function roomShelf(room){
    await chooseTool(page,'Level editor');
    const mode=page.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:'BSP Workshop',exact:true});
    if(await mode.getAttribute('aria-pressed')!=='true')await mode.click();
    const shelf=page.locator('details.construction-options:visible');
    if(room&&!await shelf.locator('.volume-set-picker').count()){
     const toggle=page.getByRole('button',{name:'World Outliner',exact:true});
     if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
     const tree=page.getByRole('complementary',{name:'World Outliner',exact:true});
     await tree.getByLabel('Search scene objects').fill(room);
     await tree.getByRole('button',{name:room,exact:true}).click();
     if(await toggle.getAttribute('aria-expanded')==='true')await toggle.click();
    }
    await expandSection(shelf);
    return shelf;
   }
   const prefabButton=shelf=>shelf.locator('.volume-prefab').getByRole('button',{name:/^Supply room · /});
   let donorId,donorSource;
   const sourceMap=sourceShader?path.resolve(process.env.SPARK_MCC_PLACEMENT_ROOT||'D:/Games/SteamLibrary/steamapps/common/Halo The Master Chief Collection','halo1/maps/b40.map'):null;
   if(transferRoom){
    const donor=structuredClone(p);
    donor.id=crypto.randomUUID();donor.title=donor.quickForge.name='Source Firefight';
    donor.quickForge.gameMode='firefight';
    donor.quickForge.placements=[{...supply,position:[1,-4,0.2]}];
    donor.firefight.spawnZones=[{id:'room-zone',enabled:true,position:[0,3,0.1],radius:2,facingDegrees:-135}];
    const file=path.join(output,'source-room.gsproject');
    await fs.writeFile(file,JSON.stringify(donor),{flag:'wx'});
    const [from]=await call('import_paths',{paths:[file]});
    donorId=from.project.id;
    let texture,shader;
    if(sourceShader){
     report.recovery={mapSha256:await hash(sourceMap)};
     [texture]=await call('import_paths',{paths:[sourceMap]});
     expect(texture.inspection.header.version).toBe(13);
     if(groupWeapon){
      const weapon=texture.inspection.tags.find(t=>t.class==='weap'&&t.path.replaceAll('\\','/').toLowerCase()==='weapons/needler/needler');
      expect(weapon).toBeTruthy();
      report.groupWeapon={sourceTitle:texture.project.title,tagId:weapon.id};
     }
     expect(texture.inspection.sha256).toBe(report.recovery.mapSha256);
     shader=texture.inspection.tags.find(t=>t.class==='senv'&&t.path.replaceAll('\\','/').endsWith('/b40_metal plate floor ext'));
     expect(shader).toBeTruthy();
    }
    await page.reload();await chooseTool(page,'Map library');await open(from.project.title);await chooseTool(page,'Firefight rules');
    const pickups=page.locator('details').filter({has:page.locator('summary').filter({hasText:/^Map pickups · /})}).last();
    await expandSection(pickups);
    const release=page.getByLabel('Release wave for Room reward',{exact:true});
    await revealPagedControl(release);await release.selectOption('second');
    await expect.poll(async()=>(await state(donorId)).project.quickForge.logic?.rules[0]?.event).toEqual({kind:'waveCleared',wave:2});
    await save(donorId);
    donorSource=(await state(donorId)).project.quickForge;
    const shelf=await roomShelf(donorSource.workshop.brushes[0].name);
    if(sourceShader){
     const materials=page.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})});
     await expandSection(materials);
     await page.getByLabel('Workshop texture source',{exact:true}).selectOption(texture.project.id,{timeout:12000});
     const field=page.getByLabel('Assign source-map shader',{exact:true});
     await field.selectOption(shader.path,{timeout:30000});
     const include=page.getByRole('button',{name:'Include shader & dependencies',exact:true});
     await expect(include).toBeEnabled({timeout:15000});
     await include.click();
     await expect(materials).toContainText('Shader included',{timeout:90000});
     await save(donorId);
     const prepared=(await state(donorId)).project;
     const binding=prepared.nativeAssetImports.find(b=>b.tagClass==='senv'&&b.tagId===shader.id);
     expect(binding.sourceSha256).toBe(report.recovery.mapSha256);
     expect(binding.sourceProjectId).toBe(texture.project.id);
     expect(binding.fileCount).toBeGreaterThan(1);
     donorSource=prepared.quickForge;
     expect(donorSource.materials[0].shaderPath).toBe(binding.nativePath);
     const receipt=path.join(library,'asset-imports',donorId,binding.id,'import.json');
     expect(await hash(receipt)).toBe(binding.receiptSha256);
     Object.assign(report.recovery,{shader:shader.path,fileCount:binding.fileCount,receipt:binding.receiptSha256,
      sourceId:binding.sourceProjectId,tag:binding.tagId,donorPath:binding.nativePath});
     console.log('Included saved surface',JSON.stringify(report.recovery));
    }
    const set=shelf.locator('.volume-set-picker');
    await expandSection(set);
    const zones=set.locator('details.volume-contents').filter({hasText:'Enemy spawn zones'});
    await expandSection(zones);
    await zones.getByRole('button',{name:'Select zones inside rooms'}).click();
    await expect(zones.getByRole('checkbox',{name:/^Zone 1/})).toBeChecked();
    const items=set.locator('details.volume-contents').filter({hasText:'Gameplay items'});
    await expandSection(items);
    if(!pasteWeapon){
     await items.getByRole('checkbox',{name:/Room reward/}).check();
     await set.getByRole('checkbox',{name:/Copy connections and independent counters/}).check();
     await expect(set.getByRole('checkbox',{name:/Copy connections and independent counters.*1 sequences/})).toBeChecked({timeout:5000});
    }
    await set.getByLabel('Set name',{exact:true}).fill('Supply room');
    await set.getByRole('button',{name:pasteWeapon?'Save set with 1 zone':'Save set with 1 item and 1 zone',exact:true}).click();
    await expect(prefabButton(shelf)).toBeVisible();
    console.log(pasteWeapon?'Saved Firefight room with zone only':'Saved Firefight room with zone and linked pickup');
    await close();
    if(surfaceRecovery)activeLibrary=path.join(output,'recipient-library');
    await start();await chooseTool(page,'Map library');
   }
   if(presetReview||midPreset){
    const donor=structuredClone(p);donor.id=crypto.randomUUID();donor.title=donor.quickForge.name='Preset source';donor.quickForge.gameMode='firefight';
    donor.firefight.spawnZones[0]={id:'west',position:[-3,-1,0.1],radius:1,enabled:true};
    donor.firefight.enemies[0].id='minor';
    for(const [i,w] of donor.firefight.waves.entries()){
      w.groups[0]={count:i+1,enemyId:'minor',spawnZoneId:'west'};
      w.name=i?'Reinforcements':'First contact';
    }
    donor.firefight.waves[0].groups[0].faction='covenant';donor.firefight.waves[1].scoreMultiplierMilli=1500;
    const file=path.join(output,'preset-source.gsproject');await fs.writeFile(file,JSON.stringify(donor),{flag:'wx'});
    const [from]=await call('import_paths',{paths:[file]});report.presetSourceId=from.project.id;
    await page.reload();await chooseTool(page,'Map library');await open(from.project.title);await chooseTool(page,'Firefight rules');
    const summary=page.getByText('Saved waves · reuse across maps',{exact:true});
    await revealPagedControl(summary);await summary.click();
    await page.getByLabel('Wave preset name',{exact:true}).fill('Two patrols');
    await page.getByRole('button',{name:'Save as new preset',exact:true}).click();
    await expect(page.getByText('Saved on this device.',{exact:true})).toBeVisible();
    await close();await start();await chooseTool(page,'Map library');
   }
   const [imported]=await call('import_paths',{paths:[seed]});const id=imported.project.id,title=imported.project.title;
   if(moveRoom||wavePickup){
    // Imported portable projects may omit machine-specific kit bindings.
    // Bind the isolated local target once, before editing or saving the round.
    if(imported.project.activeBuildTarget!==p.activeBuildTarget){
     await call('save_project',{project:{...imported.project,activeBuildTarget:p.activeBuildTarget,buildTargets:p.buildTargets}});
    }
    expect((await call('open_project',{id})).project.activeBuildTarget).toBe(p.activeBuildTarget);
   }
   if(presetReview||midPreset)expect(report.presetSourceId).not.toBe(id);
   let originalZombie;
   if(enhancedZombieReview){
    originalZombie=(await call('import_paths',{paths:[path.resolve(zombieActorSource)]}))[0];
    expect(originalZombie.inspection.sha256).toBe(await hash(zombieActorSource));
    expect(originalZombie.inspection.header.version).toBe(13);
    expect(originalZombie.inspection.header.scenarioType).toBe(1);
    report.originalZombie={sourceSha256:originalZombie.inspection.sha256,scenarioPath:originalZombie.inspection.scenarioPath};
   }
   await page.reload();
   if(presetReview){await chooseTool(page,'Map library');console.log('Round projects',title,await page.locator('.map-card').allTextContents(),(await call('bootstrap')).entries.map(e=>e.title));}
   async function objectTree(){
    await chooseTool(page,'Level editor');
    await page.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:'Objects & gameplay',exact:true}).click({timeout:8000});
    const toggle=page.getByRole('button',{name:'World Outliner',exact:true});
    if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
    return page.getByRole('complementary',{name:'World Outliner',exact:true});
   }
   if(pasteWeapon){
    await chooseTool(page,'Map library');await open('Source Firefight');
    const tree=await objectTree();
    await tree.getByLabel('Search scene objects').fill('Room reward');
    await tree.getByRole('button',{name:'Room reward',exact:true}).click({timeout:6000});
    await tree.getByRole('button',{name:'Copy',exact:true}).click({timeout:6000});
    await chooseTool(page,'Map library');
    console.log('Copied wave 2 pistol from Source Firefight');
   }
   if(groupWeapon){
    await chooseTool(page,'Map library');await open(report.groupWeapon.sourceTitle);
    await chooseTool(page,'Map library');
   }
   await open(title);await chooseTool(page,creatorModeReview?'Creator Studio':'Firefight rules');
   if(creatorModeReview){
    await page.getByRole('tab',{name:'Game modes',exact:true}).click();
    const panel=page.getByRole('region',{name:'Game mode authoring',exact:true});
    await panel.getByLabel('Map mode',{exact:true}).selectOption(zombieModeReview?'zombie':'firefight');
    const titleField=panel.getByRole('textbox',{name:'Rules title',exact:true});
    if(countReview){
      for(const [i,count] of [1,2].entries()){
        const field=panel.getByRole('spinbutton',{name:'Wave '+(i+1)+' enemy 1 count',exact:true});
        await revealPagedControl(field);await field.fill(String(count));await field.press('Tab');
        p.firefight.waves[i].groups[0].count=count;
      }
      const faction=panel.getByLabel('Wave 1 enemy 1 faction',{exact:true});
      await revealPagedControl(faction);await faction.selectOption('covenant');
      p.firefight.waves[0].groups[0].faction='covenant';
    }
    if(originalZombie){
     await panel.getByRole('combobox',{name:'Firefight actor source',exact:true}).selectOption(originalZombie.project.id);
     const preset=panel.getByRole('button',{name:'Standard Zombie Waves',exact:true});
     await revealPagedControl(preset);await preset.click();
     for(const [i,count] of [1,2].entries()){
      const field=panel.getByRole('spinbutton',{name:'Wave '+(i+1)+' enemy 1 count',exact:true});
      await revealPagedControl(field);await field.fill(String(count));await field.press('Tab');
     }
     for(const [axis,position] of [[0,4],[1,3],[2,0.1]]){
      const field=panel.getByRole('spinbutton',{name:'AI zone 1 '+['X','Y','Z'][axis],exact:true});
      await revealPagedControl(field);await field.fill(String(position));await field.press('Tab');
     }
    }
    await titleField.fill(originalZombie?enhancedTitle:'Relay Sweep');await titleField.press('Tab');
    await panel.getByRole('textbox',{name:'Wave 1 name',exact:true}).fill('First contact');
    const multiplier=panel.getByRole('spinbutton',{name:'Wave 2 score multiplier (%)',exact:true});
    await multiplier.fill('150');await multiplier.press('Tab');
    await expect.poll(async()=>(await state(id)).project.firefight.waves[1].scoreMultiplierMilli).toBe(1500);
    p.firefight.title=originalZombie?enhancedTitle:'Relay Sweep';p.firefight.waves[0].name='First contact';p.firefight.waves[1].scoreMultiplierMilli=1500;
    if(resultReview||(supplyReview&&!(wavePickup&&zombieModeReview))){
     await panel.getByRole('tab',{name:'Logic / Events',exact:true}).click();
     await panel.getByRole('button',{name:'Add sequence',exact:true}).click();
     const sequence=panel.getByRole('region',{name:'Logic connection New sequence',exact:true});
     await sequence.getByLabel('Logic event',{exact:true}).selectOption(resultReview?'survivalEnded':'waveCleared');
     if(sets)await expect(sequence.getByLabel('Survival match result',{exact:true})).toHaveValue('victory');
     if(timeoutReview){
      await sequence.getByLabel('Survival match result',{exact:true}).selectOption('failure');
      const step=sequence.getByLabel('Sequence step 1',{exact:true});
      await expect(step.locator('option[value="releaseSupplies"]')).toHaveCount(0);
      await step.selectOption('devicePosition:1');
     }
     if(zombieModeReview&&!resultReview){
      await sequence.getByLabel('Sequence step 1',{exact:true}).selectOption('devicePosition:1');
      await sequence.getByRole('button',{name:'Add step',exact:true}).click();
     }
     const supplies=timeoutReview?[]:p.quickForge.placements.filter(placement=>sets?placement.name==='Victory rifle':placement.tagClass==='weap');
     for(const [index,supply] of supplies.entries()){
      if(index)await sequence.getByRole('button',{name:'Add step',exact:true}).click();
      await sequence.getByLabel('Sequence step '+(index+(zombieModeReview&&!resultReview?2:1)),{exact:true}).selectOption('releaseSupplies');
      await sequence.getByLabel('Supply pickup',{exact:true}).nth(index).selectOption(supply.id);
     }
     await panel.getByRole('tab',{name:'Rules',exact:true}).click();
    }
    await panel.getByRole('button',{name:'Save mode',exact:true}).click();
   }
   if(originalZombie){
    const summary=page.getByText(/Native source actors & weapons ·/);
    if(await summary.count()){await revealPagedControl(summary);await summary.click();}
    const enemiesOnly=page.getByRole('button',{name:'Import enemies',exact:true});
    const include=await enemiesOnly.count()?enemiesOnly:page.getByRole('button',{name:'Include source actors & weapons',exact:true});
    await revealPagedControl(include);await include.click();
    const imports=async()=>(await state(id)).project.nativeAssetImports??[];
    await expect.poll(async()=>(await imports()).length,{timeout:180000}).toBe(1);
    const bindings=await imports();
    expect(bindings.map(binding=>binding.tagClass)).toEqual(['actv']);
    expect(bindings.every(binding=>binding.sourceSha256===originalZombie.inspection.sha256)).toBe(true);
    await include.focus();await page.keyboard.press('Control+z');await expect.poll(async()=>(await imports()).length).toBe(0);
    await include.focus();await page.keyboard.press('Control+y');await expect.poll(imports).toEqual(bindings);
    report.originalZombie.bindings=bindings;
   }
   if(presetReview){
    const summary=page.getByText('Saved waves · reuse across maps',{exact:true});
    await revealPagedControl(summary);await summary.click();
    const shelf=summary.locator('..');
    await shelf.getByRole('combobox',{name:'Saved on this device'}).selectOption('Two patrols');
    await shelf.getByRole('combobox',{name:'Original zone 1'}).selectOption('enemy-zone');
    const replace=shelf.getByRole('button',{name:'Replace waves',exact:true});
    const waves=async()=>(await state(id)).project.firefight.waves;
    const before=await waves();
    await replace.click();await expect.poll(async()=>(await waves())[1].name).toBe('Reinforcements');
    const after=await waves();
    for(const [i,w] of after.entries()){
      expect(w.id).not.toBe(before[i].id);
      expect(w.groups[0]).toMatchObject({enemyId:'grunt',count:i+1,spawnZoneId:'enemy-zone'});
    }
    await replace.focus();await page.keyboard.press('Control+z');await expect.poll(waves).toEqual(before);
    await replace.focus();await page.keyboard.press('Control+y');await expect.poll(waves).toEqual(after);
    p.firefight.waves=after;
    report.wavePreset={restarted:true,remapped:true,undoRedo:true,waves:after};
   }
   const prepare=()=>page.getByRole('button',{name:'Prepare native solo round',exact:true});
   await page.getByRole('button',{name:'Use solo native rules',exact:true}).click();
   await expect.poll(async()=>(await state(id)).project.firefight.maxSpawnAttempts).toBe(1);
   await page.getByText('Player loadout',{exact:true}).click();
   if(originalPistolReview){
    const weapon=page.locator('label').filter({hasText:'Starting weapon from this map'}).locator('select');
    await revealPagedControl(weapon);await weapon.selectOption(originalPistol);
    const importWeapons=page.getByRole('button',{name:'Import starting weapons',exact:true});
    await revealPagedControl(importWeapons);await importWeapons.click();
    const repair=page.getByRole('button',{name:'Import with repaired melee sound',exact:true});
    await expect(repair).toBeVisible({timeout:120000});
    await revealPagedControl(repair);await repair.click();
    const imports=async()=>(await state(id)).project.nativeAssetImports??[];
    await expect.poll(async()=>(await imports()).length,{timeout:180000}).toBe(2);
    const bindings=await imports();
    expect(bindings.find(binding=>binding.tagClass==='weap').tagPath.replaceAll('\\','/')).toBe(originalPistol);
    await importWeapons.focus();await page.keyboard.press('Control+z');
    await expect.poll(async()=>(await imports()).length).toBe(1);
    await importWeapons.focus();await page.keyboard.press('Control+y');
    await expect.poll(imports).toEqual(bindings);
    report.originalZombie.bindings=bindings;
   }
   if(enhancedResupplyReview){
    // The Asset Library lists open source maps. The actor-source selector also
    // supports stored maps, so explicitly open the same preserved source here.
    await chooseTool(page,'Map library');
    await open(originalZombie.project.title);
    await chooseTool(page,'Map library');
    await open(title);
    await chooseTool(page,'Level editor');
    const outliner=page.getByRole('complementary',{name:'World Outliner',exact:true});
    await openDrawer(page,'Asset library');
    const assets=page.getByRole('region',{name:'Asset library panel',exact:true});
    await assets.getByRole('combobox',{name:'Asset library map',exact:true}).selectOption(originalZombie.project.id);
    await assets.getByRole('combobox',{name:'Asset library type',exact:true}).selectOption('weap');
    for(const [index,placement] of p.quickForge.placements.entries()){
     const [weapon,originalPath]=index?['pistol',originalPistol]:['shotgun',originalShotgun];
     await outliner.getByRole('searchbox',{name:'Search scene objects',exact:true}).fill(placement.name);
     await outliner.getByRole('button',{name:placement.name,exact:true}).click();
     await assets.getByPlaceholder('Search assets…').fill(weapon);
     await assets.getByRole('button',{name:'Replace selected with '+weapon,exact:true}).click();
     const supplyPath=async()=>(await state(id)).project.quickForge.placements.find(item=>item.id===placement.id).tagPath.replaceAll('\\','/');
     await expect.poll(supplyPath,{timeout:180000}).toBe(originalPath);
     if(index===0){
      await page.keyboard.press('Control+z');
      await expect.poll(supplyPath).toBe('weapons/shotgun/shotgun');
      await page.keyboard.press('Control+y');
      await expect.poll(supplyPath).toBe(originalPath);
     }
    }
    report.originalZombie.bindings=(await state(id)).project.nativeAssetImports;
    expect(report.originalZombie.bindings.filter(binding=>binding.tagClass==='weap').map(binding=>binding.tagPath.replaceAll('\\','/'))).toEqual([originalPistol,originalShotgun]);
    await chooseTool(page,'Creator Studio');
    await page.getByRole('tab',{name:'Game modes',exact:true}).click();
    const loadout=page.getByText('Player loadout',{exact:true});
    if(await loadout.evaluate(element=>!element.parentElement.open))await loadout.click();
   }
   const reserve=page.getByRole('spinbutton',{name:'Primary rounds reserved',exact:true});
   await reserve.fill('72');await reserve.press('Tab');
   await expect.poll(async()=>(await state(id)).project.firefight.nativePlayerProfile.primaryReserved).toBe(72);
   await page.keyboard.press('Control+z');await expect.poll(async()=>(await state(id)).project.firefight.nativePlayerProfile.primaryReserved).toBe(60);
   await page.keyboard.press('Control+y');await expect.poll(async()=>(await state(id)).project.firefight.nativePlayerProfile.primaryReserved).toBe(72);
   if(countReview){
    const reset=page.getByRole('checkbox',{name:'Reset starting loadout for wave 2',exact:true,includeHidden:true});
    await revealPagedControl(reset);await reset.check();
    await expect.poll(async()=>(await state(id)).project.firefight.waves[1].resetLoadout).toBe(true);
    await page.keyboard.press('Control+z');await expect(reset).not.toBeChecked();
    await page.keyboard.press('Control+y');await expect(reset).toBeChecked();
    p.firefight.waves[1].resetLoadout=true;
   }
   if(nativeRoundFacing!==null){
    const facing=page.getByRole('spinbutton',{name:'AI zone 1 facing (degrees)',exact:true});
    await revealPagedControl(facing);await facing.fill(String(nativeRoundFacing));await facing.press('Tab');
    await expect.poll(async()=>(await state(id)).project.firefight.spawnZones[0].facingDegrees).toBe(nativeRoundFacing);
    await page.keyboard.press('Control+z');await expect(facing).toHaveValue('0');
    await page.keyboard.press('Control+y');await expect(facing).toHaveValue(String(nativeRoundFacing));
   }
   if(nativeRoundHud){
    const hud=page.getByRole('checkbox',{name:'Native Firefight HUD messages',exact:true});
    await revealPagedControl(hud);await hud.check();
    if(countReview){
     const score=page.getByRole('checkbox',{name:'Show team score on victory',exact:true});
     await revealPagedControl(score);await score.check();
     await page.keyboard.press('Control+z');await expect(score).not.toBeChecked();
     await page.keyboard.press('Control+y');await expect(score).toBeChecked();
    }
    await expect.poll(async()=>(await state(id)).project.firefight.nativeHudMessages).toBe(true);
   }
   if(zoneReview){
    if(moveRoom){
     for(const [axis,value] of [['X',3],['Y',-1]]){
      const field=page.getByRole('spinbutton',{name:'AI zone 1 '+axis,exact:true});
      await revealPagedControl(field);await field.fill(String(value));await field.press('Tab');
      await expect(field).toHaveValue(String(value));
     }
    }
    const add=page.locator('.firefight-zones').getByRole('button',{name:'Zone',exact:true});
    await revealPagedControl(add);await add.click();
    for(const [key,value] of [['X',3],['Y',-3],['Z',0.1],['radius',1.5],['facing (degrees)',90]]){
     const field=page.getByRole('spinbutton',{name:'AI zone 2 '+key,exact:true});
     await revealPagedControl(field);await field.fill(String(value));await field.press('Tab');
     await expect(field).toHaveValue(String(value));
    }
    const choice=i=>page.getByLabel('Wave '+i+' enemy 1 spawn zone',{exact:true});
    const second=await choice(1).locator('option',{hasText:/^Zone 2$/}).getAttribute('value');
    expect(second).toBeTruthy();expect(second).not.toBe('enemy-zone');
    const ids=[second,'enemy-zone'];
    for(const [i,value] of ids.entries()){
     await revealPagedControl(choice(i+1));await choice(i+1).selectOption(value);
     p.firefight.waves[i].groups[0].spawnZoneId=value;
    }
    await page.keyboard.press('Control+z');await expect(choice(2)).toHaveValue('');
    await page.keyboard.press('Control+y');await expect(choice(2)).toHaveValue('enemy-zone');
    await expect(choice(1)).toHaveValue(second);
    await expect.poll(async()=>(await state(id)).project.firefight.waves.map(w=>w.groups[0].spawnZoneId)).toEqual(ids);
    await save(id);
    const config=(await state(id)).project.firefight;
    expect(config.waves.map(w=>w.groups[0].spawnZoneId)).toEqual(ids);
    expect(config.spawnZones).toHaveLength(2);
    expect(config.spawnZones[1]).toMatchObject({id:second,position:[3,-3,0.1],radius:1.5,enabled:true,facingDegrees:90});
    report.zoneRouting={ids,zones:config.spawnZones,undoRedo:true};
   }
   const timeline=wavePickup&&zombieModeReview;
   if(lateJoin){
    const pause=page.getByRole('spinbutton',{name:'Intermission (ms)',exact:true});
    await revealPagedControl(pause);await pause.fill('12000');await pause.press('Tab');
    await expect(pause).toHaveValue('12000');
   }
   if(timeoutReview){
    const limit=page.getByRole('spinbutton',{name:'Wave time limit (ms)',exact:true});
    await revealPagedControl(limit);await limit.fill('3000');await limit.press('Tab');
    await expect(limit).toHaveValue('3000');
   }
   if(sets){
    for(const [name,value] of [['Waves per round','1'],['Rounds','2'],['Sets','2'],['Intermission (ms)','900']]){
     const field=page.getByRole('spinbutton',{name,exact:true});
     await revealPagedControl(field);await field.fill(value);await field.press('Tab');
     await expect(field).toHaveValue(value);
    }
    await expect(page.locator('.wave-total[role="status"]')).toContainText('4 rounds · 4 waves total');
    p.firefight.waves=p.firefight.waves.slice(0,1);
   }
   async function timelineFields(reopen){
    const wave=p.firefight.waves[midPreset&&reopen?3:0].id;
    for(const [section,label] of [[/^Doors and machines · /,'Opening wave for Supply barricade'],[/^Map pickups · /,'Release wave for Supply shotgun']]){
     if(timeoutReview&&label.startsWith('Opening wave'))continue;
     if(transferRoom&&!groupWeapon&&!reopen&&label.startsWith('Release wave'))continue;
     const heading=page.locator('summary').filter({hasText:section});
     await revealPagedControl(heading);
     if(!await heading.evaluate(el=>el.parentElement.open))await heading.click();
     const control=transferRoom&&label.startsWith('Release wave')?groupWeapon?page.getByLabel('Release wave for Local shotgun',{exact:true}):page.getByLabel(/^Release wave for Room reward/):page.getByLabel(label,{exact:true});
     await revealPagedControl(control);
     if(!reopen){
      await expect(control).toHaveValue('');
      await control.selectOption(wave);
      await expect(control).toHaveValue(wave);
      await control.focus();await page.keyboard.press('Control+z');
      await expect(control).toHaveValue('');
      await control.focus();await page.keyboard.press('Control+y');
     }
     await expect(control).toHaveValue(wave);
     if(sets){
      const round=page.getByLabel(label.replace('wave for','round for'),{exact:true});
      await revealPagedControl(round);
      if(!reopen){
       await round.selectOption({label:'Set 2 · Round 1'});
       await expect(round).toHaveValue('3');
       await round.focus();await page.keyboard.press('Control+z');await expect(round).toHaveValue('1');
       await round.focus();await page.keyboard.press('Control+y');
      }
      await expect(round).toHaveValue('3');
     }
    }
   }
   if(timeline)await timelineFields(false);
   if(transferRoom){
    const snapshot=async()=>{
     const q=(await state(id)).project;
     return {workshop:q.quickForge.workshop,items:q.quickForge.placements,rules:q.quickForge.logic.rules,
      ...(carryShader?{materials:q.quickForge.materials,imports:q.nativeAssetImports??[]} : {}),
      zones:q.firefight.spawnZones,waves:q.firefight.waves};
    };
    const before=await snapshot();
    console.log('Opening recipient Workshop');
    const shelf=await roomShelf();
    const scene=page.getByLabel('top orthographic editing view',{exact:true});
    const button=prefabButton(shelf);
    async function placeRoom(){
     await expect(button).toBeVisible({timeout:8000});await expect(scene).toBeVisible({timeout:8000});
     await button.hover();
     const from=await button.boundingBox(),to=await scene.boundingBox();
     await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
     await page.mouse.down();
     try{
      await page.mouse.move(to.x+to.width*.68,to.y+to.height/2,{steps:14});
      await expect(page.getByText('Drop shape into a BSP view',{exact:true})).toBeVisible();
     }finally{await page.mouse.up();}
     const dialog=page.locator('dialog.forge-paste-materials[open]');
     await expect(dialog).toBeVisible({timeout:8000});
     if(!pasteWeapon)await expect(dialog.getByRole('button',{name:'Place with zones',exact:true})).toBeDisabled();
     if(!pasteWeapon)await choosePickup(dialog);
     await dialog.getByRole('checkbox',{name:'Include enemy zones'}).check();
     const second=dialog.locator('details').filter({hasText:'Wave 2 ·'});
     await expandSection(second);
     await second.locator('select').selectOption({index:1});
     if(!pasteWeapon)await retargetReward(dialog);
     const commit=dialog.getByRole('button',{name:'Place with zones',exact:true});
     await expect(commit).toBeEnabled({timeout:5000});
     await commit.click();
     await page.waitForFunction(()=>!document.querySelector('dialog.forge-paste-materials[open]'),null,{timeout:10000});
    }
    async function choosePickup(dialog){
     const local=dialog.getByLabel('Use for this object');
     await expect(local.locator('option')).toHaveCount(2,{timeout:4000});
     await expect(local).toHaveValue('');
     if(surfaceRecovery)await expect(local.locator('option').last()).toContainText('This map · Local shotgun');
     await expect(local.locator('option').last()).toContainText('weapons/shotgun/shotgun');
     await local.selectOption({index:1});
    }
    async function retargetReward(dialog){
     const links=dialog.getByRole('checkbox',{name:/Keep connections and independent counters/});
     if(pasteWeapon)await links.check();
     await expect(links).toBeChecked();
     await dialog.getByLabel('New wave',{exact:false}).selectOption('1');
    }
    if(surfaceRecovery){
     // Try a replacement, cancel and check the full project, including the
     // history cursor. Redrop and confirm the previous wave choices survive
     // a retry while the original shader source is still unavailable.
     const baseline=await state(id);
     const untouched=async()=>{
      const current=await state(id);
      expect(current.history.head).toEqual(baseline.history.head);
      expect(current.project).toEqual(baseline.project);
     };
     const recovery=page.getByRole('dialog',{name:'Replace missing materials'});
     const replace=recovery.getByRole('button',{name:'Place with replacements'});
     const choice=recovery.locator('select');
     const material=baseline.project.quickForge.materials[0];
     const unavailable=async()=>{
      await expect(recovery).toBeVisible({timeout:15000});
      await expect(recovery.getByRole('alert')).toContainText('b40_metal plate floor ext');
      await expect(recovery.getByRole('alert')).toContainText('A source file is missing');
      await expect(recovery.getByRole('alert')).not.toContainText('os error');
      await expect(replace).toBeDisabled();
      await untouched();
     };
     await placeRoom();await unavailable();
     console.log('Missing shader notice',await recovery.getByRole('alert').innerText());
     await choice.selectOption(material.id);
     await expect(replace).toBeEnabled();
     await recovery.getByRole('button',{name:'Cancel',exact:true}).click();
     await expect(recovery).toBeHidden();
     await untouched();
     await placeRoom();await unavailable();
     const message=await recovery.getByRole('alert').elementHandle();
     await recovery.getByRole('button',{name:'Retry original',exact:true}).click();
     await message.waitForElementState('hidden',{timeout:10000});
     await unavailable();
     await choice.selectOption(material.id);
     await replace.click();
     await expect(recovery).toBeHidden();
     Object.assign(report.recovery,{cancelled:true,retried:true,replacement:material.shaderPath});
    }else await placeRoom();
    await expect.poll(async()=>(await snapshot()).workshop.brushes.length,{timeout:carryShader?90000:15000}).toBe(2);
    const placed=await snapshot();
    expect(placed.zones).toHaveLength(2);expect(placed.items).toHaveLength(pasteWeapon?2:3);
    const newZone=placed.zones[1].id;
    expect(newZone).not.toBe('room-zone');
    expect(placed.waves[1].groups[0].spawnZoneId).toBe(newZone);
    function checkReward({items,rules}){
     const reward=items[2];
     expect(reward.tagPath).toBe('weapons/shotgun/shotgun');
     expect(reward.id).not.toBe(supply.id);
     expect(rules.flatMap(r=>r.actions)).toContainEqual({kind:'releaseSupplies',targetId:reward.id});
    }
    if(pasteWeapon)expect(placed.items).toEqual(before.items);
    else checkReward(placed);
    console.log('Placed set',placed.zones,placed.items[2]?.position);
    const set=shelf.locator('.volume-set-picker');
    await expandSection(set);
    await set.getByRole('button',{name:'Select last drop',exact:true}).click({timeout:6000});
    const target=[10,3,0.1];
    for(const [axis,key] of ['Move X','Move Y','Lift Z'].entries())
     await set.getByLabel(key,{exact:true}).fill(String(target[axis]-placed.zones[1].position[axis]));
    await set.getByRole('button',{name:'Apply to set',exact:true}).click();
    await expect.poll(async()=>(await snapshot()).zones[1].position[0]).toBeCloseTo(10,4);
    const moved=await snapshot();
    console.log('Repositioned room',moved.items.map(i=>[i.name,i.position]),moved.zones.map(z=>z.position));
    expect(moved.workshop.brushes[0]).toEqual(before.workshop.brushes[0]);
    expect(moved.workshop.brushes[1]).not.toEqual(placed.workshop.brushes[1]);
    expect(moved.items[0]).toEqual(before.items[0]);expect(moved.zones[0]).toEqual(before.zones[0]);
    expect(moved.zones[1]).toMatchObject({id:newZone,enabled:true,facingDegrees:-135});
    if(!pasteWeapon)expect(moved.items[2].id).toBe(placed.items[2].id);
    target.forEach((v,k)=>expect(moved.zones[1].position[k]).toBeCloseTo(v,4));
    if(!pasteWeapon)[11,-4,.2].forEach((v,k)=>expect(moved.items[2].position[k]).toBeCloseTo(v,4));
    for(const [key,expected] of [['z',placed],['z',before],['y',placed],['y',moved]]){
     await page.keyboard.press('Control+'+key);await expect.poll(snapshot).toEqual(expected);
    }
    if(pasteWeapon){
     const outliner=await objectTree();
     const options=outliner.getByTitle('Paste and choose assets and materials',{exact:false});
     const dialog=page.getByRole('dialog',{name:'Paste objects and connections'});
     const original=(await state(id)).history.head;
     for(const confirm of [false,true]){
      await options.click({timeout:8000});
      await expect(dialog).toBeVisible({timeout:8000});
      await expect(dialog).toContainText('weapons/pistol/pistol');
      await choosePickup(dialog);await retargetReward(dialog);
      await dialog.getByRole('button',{name:confirm?'Paste':'Cancel',exact:true}).click();
      await expect(dialog).toBeHidden();
      if(!confirm){
       expect((await state(id)).history.head).toEqual(original);
       expect(await snapshot()).toEqual(moved);
      }
     }
     await expect.poll(async()=>(await snapshot()).items.length).toBe(3);
     const next=await snapshot();
     checkReward(next);
     expect(next.items.slice(0,2)).toEqual(moved.items);
     expect(next.items[2].id).not.toBe(moved.items[1].id);
     expect(next.items[2].position).toEqual([2,-3,.2]);
     expect(next.rules.find(r=>r.actions.some(a=>a.targetId===next.items[2].id))?.event).toEqual({kind:'waveCleared',wave:1});
     expect(next.zones).toEqual(moved.zones);
     expect(next.waves).toEqual(moved.waves);
     await page.evaluate(()=>document.activeElement?.blur());
     await page.keyboard.press('Control+z');await expect.poll(snapshot).toEqual(moved);
     await page.keyboard.press('Control+y');await expect.poll(snapshot).toEqual(next);
     Object.assign(moved,next);
     report.clipboardReward={cancelled:true,undoRedo:true,source:donorSource.placements[0].tagPath,target:next.items[2].tagPath,position:next.items[2].position};
     console.log('Pasted linked reward',JSON.stringify(report.clipboardReward));
    }else if(groupWeapon){
     await page.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:'Objects & gameplay',exact:true}).click({timeout:8000});
    }
    const toggle=page.getByRole('button',{name:'World Outliner',exact:true});
    if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
    const tree=page.getByRole('complementary',{name:'World Outliner',exact:true});
    await tree.getByLabel('Search scene objects').fill('Local shotgun');
    await tree.getByRole('button',{name:'Local shotgun',exact:true}).click({timeout:6000});
    if(groupWeapon){
     const match=page.getByRole('button',{name:'Select matching objects',exact:true});
     if(!await match.isVisible())await openDrawer(page,'Inspector');
     await match.click({timeout:8000});
     await openDrawer(page,'Asset library');
     const assets=page.getByRole('region',{name:'Asset library panel',exact:true});
     const sourceProjectId=report.recovery.sourceId,sourceSha256=report.recovery.mapSha256;
     await assets.getByLabel('Asset library map',{exact:true}).selectOption(sourceProjectId,{timeout:12000});
     await assets.getByLabel('Asset library type',{exact:true}).selectOption('weap');
     await assets.getByLabel('Search loaded assets',{exact:true}).fill('needler');
     await assets.getByRole('button',{name:/^Replace 2 selected objects with needler$/i}).click({timeout:12000});
     const {tagId}=report.groupWeapon;
     await expect.poll(async()=>(await snapshot()).items.filter(i=>i.sourceProjectId===sourceProjectId&&i.tagId===tagId).length,{timeout:90000}).toBe(2);
     const next=await snapshot();
     const imports=next.imports.filter(b=>b.tagClass==='weap');
     expect(imports).toHaveLength(1);
     const [binding]=imports;
     expect(binding).toMatchObject({sourceProjectId,sourceSha256,tagId});
     expect(binding.fileCount).toBeGreaterThan(1);
     expect(binding.nativePath).toMatch(/^gs_assets_/);
     expect(await hash(path.join(library,'asset-imports',id,binding.id,'import.json'))).toBe(binding.receiptSha256);
     const tagPath=next.items[1].tagPath;
     expect(tagPath.replaceAll('\\','/')).toBe('weapons/needler/needler');
     expect(next).toEqual({...moved,imports:[...moved.imports,binding],items:moved.items.map(i=>
      i.tagClass==='weap'?{...i,tagId,tagPath,sourceProjectId,sourceSha256}:i)});
     await page.evaluate(()=>document.activeElement?.blur());
     await page.keyboard.press('Control+z');await expect.poll(snapshot).toEqual(moved);
     await page.keyboard.press('Control+y');await expect.poll(snapshot).toEqual(next);
     Object.assign(moved,next);
     Object.assign(report.groupWeapon,{nativePath:binding.nativePath,fileCount:binding.fileCount,receipt:binding.receiptSha256,undoRedo:true});
     console.log('Replaced two linked pickups',JSON.stringify(report.groupWeapon));
    }else{
     await tree.getByRole('button',{name:'Delete',exact:true}).click({timeout:6000});
     moved.items.splice(1,1);
    }
    await expect.poll(snapshot).toEqual(moved);
    await save(id);
    p.quickForge.placements=moved.items;
    p.firefight.waves=moved.waves;
    report.roomTransfer={moved,undoRedo:true,source:donorId,destination:id};
    await chooseTool(page,'Firefight rules');
    await timelineFields(true);
    console.log('Undo, Redo and transfer choices passed');
   }
   await revealPagedControl(prepare());await prepare().click();await expect(page.getByRole('status').filter({hasText:'Native solo source attached'})).toBeVisible();
   const source=async()=>(await state(id)).project?.quickForge.logic?.handwrittenSources?.find(source=>source.filename==='gs_firefight.hsc')?.content;
   await expect.poll(source).toContain('(script startup gs_ff_bootstrap');
   let expected=await source();
   if(timeoutReview)expect(expected.match(/sleep_until .*unit_get_health gs_ff_player\) 0\)\) 1 90\)/g)).toHaveLength(2);
   if(nativeRoundHud){
    expect(expected).toContain('(hud_set_help_text gs_ff_timed_out)');
    expect(expected).toContain('(hud_set_help_text gs_ff_victory)');
    if(sets){
     expect(expected.match(/\(gs_wave_01\)/g)).toHaveLength(4);
     expect(expected).not.toContain('gs_wave_02');
     for(const r of [1,2,3,4])expect(expected).toContain('(set gs_ff_round '+r+')');
    }else if(creatorModeReview)expect(expected).toContain('(set gs_ff_score (+ gs_ff_score 300))');
   }
   await page.keyboard.press('Control+z');await expect.poll(source).toBeUndefined();
   await page.keyboard.press('Control+y');await expect.poll(source).toBe(expected);await save(id);
   if(midPreset){
    // Insert a cross-map pair before the linked wave, then replace that
    // same wave in the middle. The last incoming wave owns both rewards.
    const summary=page.getByText('Saved waves · reuse across maps',{exact:true});
    await revealPagedControl(summary);
    const shelf=summary.locator('..');
    if(!await shelf.evaluate(el=>el.open))await summary.click();
    await shelf.getByRole('combobox',{name:'Saved on this device'}).selectOption('Two patrols');
    await shelf.getByRole('combobox',{name:'Original zone 1'}).selectOption('enemy-zone');
    const pick=shelf.getByRole('combobox',{name:'Place in this round'});
    const snapshot=async()=>{
     const {firefight,quickForge}= (await state(id)).project;
     const logic=quickForge.logic;
     const modules=logic.handwrittenSources.filter(s=>s.filename==='gs_firefight.hsc');
     expect(modules).toHaveLength(1);
     return {waves:firefight.waves,links:logic.rules,script:modules[0].content,zones:firefight.spawnZones};
    };
    const base=await snapshot(),target=base.waves[0].id;
    expect(base.links.map(l=>l.event)).toEqual(Array(2).fill({kind:'waveCleared',wave:1}));
    const stages=[];
    for(const [label,counts,number] of [['Insert before wave',[1,2,1,2],3],['Replace selected wave',[1,2,1,2,2],4]]){
     const before=await snapshot();
     await pick.selectOption(target);
     const apply=shelf.getByRole('button',{name:label,exact:true});
     await revealPagedControl(apply);await apply.click();
     await expect.poll(async()=>(await snapshot()).waves.length).toBe(counts.length);
     const after=await snapshot();
     expect(after.waves.map(w=>w.groups[0].count)).toEqual(counts);
     expect(new Set(after.waves.map(w=>w.id)).size).toBe(counts.length);
     expect(after.waves[number-1].id).toBe(target);
     expect(after.waves.at(-1)).toEqual(base.waves.at(-1));
     expect(after.zones).toEqual(base.zones);
     expect(after.links).toEqual(base.links.map(r=>({...r,event:{...r.event,wave:number}})));
     expect(after.script).not.toBe(before.script);
     expect(after.script).toContain('(gs_wave_0'+counts.length+')');
     const added=number===3?0:2;
     for(const [i,w] of after.waves.slice(added,added+2).entries()){
      expect(w.groups[0]).toMatchObject({enemyId:'grunt',count:i+1,spawnZoneId:'enemy-zone'});
      expect(w.name).toBe(i?'Reinforcements':'First contact');
     }
     await apply.focus();await page.keyboard.press('Control+z');await expect.poll(snapshot).toEqual(before);
     await apply.focus();await page.keyboard.press('Control+y');await expect.poll(snapshot).toEqual(after);
     stages.push({label,counts,clear:number,script:crypto.createHash('sha256').update(after.script).digest('hex')});
     console.log('Prepared preset placement',JSON.stringify(stages.at(-1)));
    }
    const revised=await snapshot();
    expected=revised.script;
    p.firefight.waves=revised.waves;
    report.midPreset={stages,undoRedo:true};
    if(lateJoin)expect(expected.split('(sleep 360)')).toHaveLength(5);
    await save(id);
   }
   const reviseLimit=timeoutReview&&process.env.SPARK_NATIVE_REVISE_LIMIT==='1';
   if(reviseLimit){
    const digest=content=>crypto.createHash('sha256').update(content).digest('hex');
    report.limitChanges=[{ms:3000,sha256:digest(expected)}];
    const limit=page.getByRole('spinbutton',{name:'Wave time limit (ms)',exact:true});
    for(const ms of [7000,5000]){
     await revealPagedControl(limit);await limit.fill(String(ms));await limit.press('Tab');
     await expect(limit).toHaveValue(String(ms));
     await revealPagedControl(prepare());await prepare().click();
     // The separate spawn-ready deadline checks for a full wave, not zero living enemies.
     const waveLimits=async()=>[...(await source()??'').matchAll(/sleep_until \(or \(= .* 0\) \(<= \(unit_get_health gs_ff_player\) 0\)\) 1 (\d+)\)/g)]
       .map(match=>Number(match[1]));
     const ticks=ms*30/1000;
     await expect.poll(waveLimits).toEqual([ticks,ticks]);
     const next=await source();
     expect(next).not.toBe(expected);
     await page.keyboard.press('Control+z');await expect.poll(source).toBe(expected);
     await page.keyboard.press('Control+z');await expect(limit).toHaveValue(String(report.limitChanges.at(-1).ms));
     await page.keyboard.press('Control+y');await expect(limit).toHaveValue(String(ms));
     await page.keyboard.press('Control+y');await expect.poll(source).toBe(next);
     await save(id);expected=next;
     report.limitChanges.push({ms,sha256:digest(next)});
    }
   }
   const savedRules=(await state(id)).project.firefight;
   if(countReview){
    expect(savedRules.showVictoryScore).toBe(true);
    expect(expected).toContain('(if (= gs_ff_score 400) (hud_set_help_text gs_ff_victory_score)');
    expect(savedRules.waves[1].resetLoadout).toBe(true);
    expect(expected.split('(if (= gs_ff_state 3) (player_add_equipment gs_ff_player gs_firefight_start true))')).toHaveLength(2);
    expect(savedRules.waves.map(w=>w.groups[0].count)).toEqual([1,2]);expect(expected).toContain('(ai_set_team gs_w01_g01 covenant)');}
   if(originalZombie){
    const normalize=value=>value.replaceAll('\\','/').toLowerCase();
    expect(savedRules.enemies.map(enemy=>normalize(enemy.actorVariantPath))).toEqual([originalZombieActor]);
    expect(savedRules.waves.map(wave=>wave.groups)).toEqual([1,2].map(count=>[{enemyId:savedRules.enemies[0].id,count}]));
    expect(savedRules.spawnZones[0].position).toEqual([4,3,0.1]);
   }
   report.preparation={realUi:true,undo:true,redo:true,sourceSha256:crypto.createHash('sha256').update(expected).digest('hex'),scriptBytes:Buffer.byteLength(expected)};
   await page.screenshot({path:path.join(output,'firefight-prepared.png')});
   await close();await start();
   await chooseTool(page,'Map library');await open(title);
   await expect.poll(source).toBe(expected);const rules=(await state(id)).project.firefight;expect(rules.playerCount).toBe(1);expect(rules.teamLives).toBe(1);expect(rules.waves).toEqual(originalZombie?savedRules.waves:p.firefight.waves);const initialZones=originalZombie?savedRules.spawnZones:p.firefight.spawnZones;expect(rules.spawnZones).toEqual(transferRoom?report.roomTransfer.moved.zones:zoneReview?report.zoneRouting.zones:nativeRoundFacing===null?initialZones:[{...initialZones[0],facingDegrees:nativeRoundFacing}]);
   if(nativeRoundHud)expect(rules.nativeHudMessages).toBe(true);
   if(transferRoom){
    const savedRoom=(await state(id)).project;
    const restored=savedRoom.quickForge;
    if(surfaceRecovery){
     expect(restored.materials).toEqual(p.quickForge.materials);
     expect(savedRoom.nativeAssetImports??[]).toEqual([]);
     expect([...new Set(restored.workshop.brushes[1].faces.map(face=>face.materialId))]).toEqual([restored.materials[0].id]);
    }
    if(carryShader){
     const origin=report.recovery;
     expect(restored.materials).toEqual(report.roomTransfer.moved.materials);
     expect(savedRoom.nativeAssetImports).toEqual(report.roomTransfer.moved.imports);
     const imports=savedRoom.nativeAssetImports.filter(b=>b.tagClass==='senv');
     expect(imports).toHaveLength(1);
     const [copy]=imports;
     expect(copy).toMatchObject({sourceSha256:origin.mapSha256,sourceProjectId:origin.sourceId,tagId:origin.tag,fileCount:origin.fileCount});
     expect(copy.nativePath).not.toBe(origin.donorPath);
     expect(await hash(path.join(library,'asset-imports',id,copy.id,'import.json'))).toBe(copy.receiptSha256);
     const paths=brush=>[...new Set(brush.faces.map(face=>restored.materials.find(m=>m.id===face.materialId)?.shaderPath))];
     const [base,added]=restored.workshop.brushes;
     expect(paths(base)).toEqual([p.quickForge.materials[0].shaderPath]);
     expect(paths(added)).toEqual([copy.nativePath]);
     Object.assign(origin,{localShader:paths(base)[0],importedShader:copy.nativePath,importedReceipt:copy.receiptSha256});
     console.log('Restored room shader',JSON.stringify(origin));
    }
    expect(restored.workshop).toEqual(report.roomTransfer.moved.workshop);
    expect(restored.placements).toEqual(report.roomTransfer.moved.items);
    expect(restored.logic.rules).toEqual(report.roomTransfer.moved.rules);
    report.roomTransfer.reopened=true;
    if(!sourceShader){
     expect((await call('open_project',{id:donorId})).project.quickForge).toEqual(donorSource);
     report.roomTransfer.sourceUnchanged=true;
    }
   }
   if(wavePickup)expect((await state(id)).project.activeBuildTarget).toBe(p.activeBuildTarget);
   if(supplyReview){
    const rules=(await state(id)).project.quickForge.logic.rules;
    const [connection]=rules;
    if(timeline){
     await chooseTool(page,'Firefight rules');
     await timelineFields(true);
     expect(rules).toHaveLength(sets||groupWeapon?3:2);
     expect(rules.every(r=>r.enabled&&r.once&&r.actions.length===1)).toBe(true);
    }
    if(sets){
     expect((await state(id)).project.firefight).toMatchObject({rounds:4,setCount:2,intermissionMs:900});
    }
    if(lateJoin)expect((await state(id)).project.firefight.intermissionMs).toBe(12000);
    if(timeoutReview)expect((await state(id)).project.firefight.stuckTimeoutMs).toBe(reviseLimit?5000:3000);
    if(reviseLimit)expect((await state(id)).project.quickForge.logic.handwrittenSources.filter(s=>s.filename==='gs_firefight.hsc')).toHaveLength(1);
    if(resultReview){
     expect(connection.event).toEqual({kind:'survivalEnded',victory:sets});
     expect(connection.actions).toEqual(timeoutReview?[{kind:'devicePosition',targetId:p.quickForge.placements[0].id,value:1}]:
       [{kind:'releaseSupplies',targetId:p.quickForge.placements[2].id}]);
    }
    const links=resultReview?rules.slice(1):timeline?rules:[connection];
    for(const rule of links)expect(rule.event).toEqual({kind:'waveCleared',wave:midPreset?4:1,...(sets?{round:3}:{})});
    expect(links.flatMap(r=>r.actions)).toEqual([
     ...(zombieModeReview&&!timeoutReview?[{kind:'devicePosition',targetId:p.quickForge.placements[0].id,value:1}]:[]),
     ...p.quickForge.placements.filter(placement=>placement.tagClass==='weap'&&(!sets||placement.name!=='Victory rifle')).map(placement=>({kind:'releaseSupplies',targetId:placement.id})),
    ]);
    report.survivalConnection={saveReopen:true,connection,...(timeline?{timeline:true,undoRedo:true,links}:{})};
   }
   if(moveRoom){
    const prepared=await source();
    const oldRoom=(await state(id)).project.quickForge.workshop.brushes[0];
    await chooseTool(page,'Level editor');
    const workshop=page.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:'BSP Workshop',exact:true});
    if(await workshop.getAttribute('aria-pressed')!=='true')await workshop.click();
    const construction=page.locator('details.construction-options:visible');
    const set=construction.locator('.volume-set-picker');
    if(!await set.count()){
     const toggle=page.getByRole('button',{name:'World Outliner',exact:true});
     if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
     const tree=page.getByRole('complementary',{name:'World Outliner',exact:true});
     await tree.getByLabel('Search scene objects').fill(oldRoom.name);
     await tree.getByRole('button',{name:oldRoom.name,exact:true}).click();
     if(await toggle.getAttribute('aria-expanded')==='true')await toggle.click();
    }
    const zones=set.locator('details.volume-contents').filter({hasText:'Enemy spawn zones'});
    for(const section of [construction,set,zones]){
     const summary=section.locator(':scope > summary');
     await revealPagedControl(summary);
     if(!await section.evaluate(el=>el.open))await summary.click();
    }
    await zones.getByRole('button',{name:'Select zones inside rooms',exact:true}).click();
    for(const i of [1,2])await expect(zones.getByRole('checkbox',{name:new RegExp('^Zone '+i+' ')})).toBeChecked();
    for(const [key,value] of [['Move X',1],['Turn °',90]])await set.getByLabel(key,{exact:true}).fill(String(value));
    await set.getByRole('button',{name:'Apply to set',exact:true}).click();
    const snapshot=async()=>{
     const q=(await state(id)).project;
     return {room:q.quickForge.workshop.brushes[0],zones:q.firefight.spawnZones,
      assignments:q.firefight.waves.map(w=>w.groups[0].spawnZoneId)};
    };
    const before={room:oldRoom,zones:report.zoneRouting.zones,assignments:report.zoneRouting.ids};
    await expect.poll(async()=>(await snapshot()).zones.map(z=>z.facingDegrees),{timeout:15000}).toEqual([-45,-180]);
    const moved=await snapshot();
    expect(moved.room).not.toEqual(oldRoom);
    expect(moved.assignments).toEqual(before.assignments);
    expect(moved.zones.map(z=>z.position)).toEqual([[2,3,0.1],[4,3,0.1]]);
    const changed=await source();
    expect(changed).toContain('(script startup gs_ff_bootstrap');
    expect(changed).not.toBe(prepared);
    await page.keyboard.press('Control+z');await expect.poll(snapshot).toEqual(before);expect(await source()).toBe(prepared);
    await page.keyboard.press('Control+y');await expect.poll(snapshot).toEqual(moved);expect(await source()).toBe(changed);
    await save(id);
    report.zoneRouting={...report.zoneRouting,zones:moved.zones,roomMove:true};
    await close();await start();await chooseTool(page,'Map library');await open(title);
    await expect.poll(snapshot).toEqual(moved);await expect.poll(source).toBe(changed);
    const reopened=(await state(id)).project;
    expect(reopened.activeBuildTarget).toBe(p.activeBuildTarget);
    expect(reopened.buildTargets.find(t=>t.id===reopened.activeBuildTarget)).toMatchObject({hekFlavor:'h1aEk',hekDirectory:kit,tagsDirectory:tags});
    report.roomSourceSha256=crypto.createHash('sha256').update(changed).digest('hex');
    console.log('Workshop room and both assigned zones restored',report.roomSourceSha256);
   }
   report.savedRestart=true;report.savedProjectReopenedThroughLibrary=true;
   const modules=process.env.SPARK_NATIVE_EXPORT_ROUND==='1'?new Map():null;
   if(modules&&(!zoneReview||!creatorModeReview||zombieModeReview))throw Error('Exported scripts require Relay Sweep');
   if(creatorModeReview){
    await chooseTool(page,'Creator Studio');
    if(!zombieModeReview&&!enhancedZombieReview){
     const beforeExport=await source();
     report.scriptExports=await verifyReopenedRoundExports(page,beforeExport,(await state(id)).project.firefight,modules);
     expect(await source()).toBe(beforeExport);
    }
    await page.getByRole('tab',{name:'Game modes',exact:true}).click();
    const panel=page.getByRole('region',{name:'Game mode authoring',exact:true});
    await expect(panel.getByRole('textbox',{name:'Rules title',exact:true})).toHaveValue(p.firefight.title);
    if(originalZombie)expect((await state(id)).project.nativeAssetImports).toEqual(report.originalZombie.bindings);
    if(sets)await expect(panel.getByRole('spinbutton',{name:'Wave 2 score multiplier (%)',exact:true})).toHaveCount(0);
    else await expect(panel.getByRole('spinbutton',{name:'Wave 2 score multiplier (%)',exact:true})).toHaveValue('150');
    await panel.getByRole('button',{name:'Place AI spawn zones',exact:true}).click();
    await expect(page.getByRole('region',{name:'Map viewer',exact:true}).locator('canvas')).toBeVisible();
    await expect(page.getByRole('region',{name:'Inspector panel',exact:true}).getByText('AI spawn zones',{exact:true})).toBeVisible();
   }
   await chooseTool(page,'Level editor');
   const button=page.getByRole('button',{name:'Build map',exact:true});await expect(button).toBeEnabled();await button.click();
   const toolbar=page.locator('.forge-build-toolbar');await expect(toolbar).toBeVisible();
   report.buildPanelLayout=await toolbar.evaluate(element=>{const box=element.getBoundingClientRect(),panel=element.closest('.forge-build-panel').getBoundingClientRect();return {viewport:[innerWidth,innerHeight],toolbarHeight:box.height,panelHeight:panel.height,horizontalOverflow:element.scrollWidth>element.clientWidth+1,pathsCollapsed:!document.querySelector('.forge-build-details').open};});
   expect(report.buildPanelLayout.toolbarHeight).toBeLessThan(120);expect(report.buildPanelLayout.horizontalOverflow).toBe(false);expect(report.buildPanelLayout.pathsCollapsed).toBe(true);
   await page.screenshot({path:path.join(output,'firefight-build-controls.png')});
   let compiled;await expect.poll(async()=>{compiled=await call('quickforge_build_report',{projectId:id});if(compiled)report.nativeBuild=compiled;if(compiled&&['failed','blocked'].includes(compiled.status))throw Error('Native round rejected: '+JSON.stringify(compiled.blockers));return compiled?.status;},{timeout:300000,intervals:[1000,2000]}).toBe('validated');
   report.nativeBuild=compiled;
   const parent=compiled.build;
   let revision=parent;
   if(modules||process.env.SPARK_NATIVE_WORKING_START==='1'){
    if(!modules&&(!creatorModeReview||!wavePickup||!zombieModeReview||sets||timeoutReview||originalZombie))
      throw Error('Use the private two-wave Survival supply case for the working player start.');
    // Only edit the freshly compiled job's private replica, never the SDK or a saved project.
    const jobs=await fs.realpath(path.join(library,'jobs'));
    const tagRoot=await fs.realpath(path.join(compiled.sources.directory,'tags'));
    const relative=nativeTagPath(compiled.sources.scenarioPath+'.scenario');
    const scenarioFile=await fs.realpath(path.join(tagRoot,relative));
    const owned=path.join(jobs,parent.id)+path.sep;
    if(!tagRoot.startsWith(owned)||scenarioFile!==path.join(tagRoot,relative)||(await fs.stat(scenarioFile)).nlink!==1)
      throw Error('The scenario must be a private file under the accepted round job.');
    await assertQaOutputPath(scenarioFile,{reservationBytes:0});
    const before=await hash(scenarioFile),editor=path.join(invader,'invader-edit.exe');
    const key='player_starting_locations[0].position';
    const readStart=async()=>(await run(editor,['-t',tagRoot,'-G',key,relative])).stdout.trim().split(',').map(Number);
    const initial=await readStart();
    if(!modules)expect(initial).toEqual([-1,3,0.1]);
    const revised=[-2.5,3,0.1];
    await page.locator('.runtime-dock').getByRole('button',{name:'Runtime and tool details',exact:true}).click();
    const changes=page.getByRole('region',{name:'Saved tool tag changes',exact:true});
    await expect(changes).toContainText(/Watching [\d,]+ tag files/,{timeout:45000});
    if(modules){
     expect(modules.size).toBe(2);
     const data=await fs.mkdtemp(path.join(output,'zip-data-'));
     const scripts=path.join(data,path.dirname(relative),'scripts');
     if(!scripts.startsWith(data+path.sep))throw Error('Unexpected scenario folder');
     await fs.mkdir(scripts,{recursive:true});
     for(const [name,bytes] of modules)await fs.writeFile(path.join(scripts,name),bytes,{flag:'wx'});
     const compiler=path.join(invader,'invader-script.exe');
     await run(compiler,['-t',tagRoot,'-d',data,'-E','-g','mcc-cea',compiled.sources.scenarioPath]);
     const names=(await run(editor,['-t',tagRoot,'-G','source_files[*].name',relative])).stdout.trim().split(/\r?\n/);
     expect(names.map(n=>n.replace(/\.hsc$/i,'')).sort()).toEqual(['gs_bootstrap','gs_firefight']);
     report.scriptExports.modules=names;
     report.scriptExports.compiler=await hash(compiler);
    }else await run(editor,['-t',tagRoot,'-S',key,revised.join(','),relative]);
    const saved=await hash(scenarioFile);
    expect(saved).not.toBe(before);expect(await readStart()).toEqual(modules?initial:revised);
    await expect(changes).toContainText('1 changed tag file',{timeout:30000});
    const review=changes.locator('details').filter({hasText:'Review 1 changed file'});
    if(!await review.evaluate(el=>el.open))await review.locator('summary').click();
    await expect(review).toContainText(relative);
    const rebuild=page.getByRole('button',{name:'Build working tag edits',exact:true});
    console.log('Working scenario edit detected',JSON.stringify({relative,before,saved}));
    const started=performance.now();
    await rebuild.click({timeout:30000});
    await expect.poll(async()=>{
      const row=(await call('project_build_history',{id})).builds.at(-1);
      if(!row||row.id===parent.id)return 'waiting';
      if(['blocked','failed','cancelled'].includes(row.status))throw Error(row.message);
      revision=row;return row.status;
    },{timeout:210000,intervals:[1200,2000]}).toBe('validated');
    const durationMs=Math.round(performance.now()-started);
    const receipt=JSON.parse(await fs.readFile(path.join(jobs,revision.id,'working-tags-receipt.json'),'utf8'));
    expect(receipt).toMatchObject({status:'validated',projectId:id,parentBuildId:parent.id,parentOutputSha256:parent.sha256,
      scenarioType:0,build:{id:revision.id,sha256:revision.sha256}});
    expect(revision.sha256).not.toBe(parent.sha256);
    expect(await hash(parent.output)).toBe(parent.sha256);
    expect(await hash(scenarioFile)).toBe(saved);
    expect((await call('open_project',{id})).project.quickForge.spawns[0].position).toEqual(initial);
    const evidence={before,saved,editor:await hash(editor),durationMs,parent:parent.sha256,copy:revision.sha256};
    if(modules)Object.assign(report.scriptExports,evidence,{zipCompiled:true});
    else report.workingStart={initial,revised,...evidence};
    console.log('Rebuilt working scenario',JSON.stringify(report.workingStart??report.scriptExports));
   }
   const map=revision.output;expect(await hash(map)).toBe(revision.sha256);
   if(zoneReview){
    // Reuse this exact routed Relay Sweep build. The working scenario must
    // agree with the saved rules before we independently open the map below.
    await chooseTool(page,'Creator Studio');
    const beforeCheck=await source();
    const panel=page.locator('details.studio-bindings');
    await expect(panel).toBeVisible();
    if(!await panel.evaluate(node=>node.open))await panel.locator('summary').click();
    await panel.getByRole('button',{name:'Check working scenario',exact:true}).click();
    await expect(panel.getByRole('button',{name:'Recheck working scenario',exact:true})).toBeVisible({timeout:60000});
    const matching=panel.locator('.squad-row').filter({hasText:'In native source'});
    await expect(matching.filter({hasText:/Wave \d+ · /})).toHaveCount(report.scriptExports.groups);
    await expect(matching.filter({hasText:'Starting loadout · '})).toHaveCount(1);
    expect(await source()).toBe(beforeCheck);
    report.workingScenario={mapSha256:revision.sha256,groups:report.scriptExports.groups,loadout:true};
   }
   let modeFiles;
   if(creatorModeReview){
    const exported=await call('storage_export_map',{projectId:id,buildId:revision.id,runtimeId:'mccSteam'});
    expect(exported.gameplayMode).toBe(zombieModeReview?'zombieSurvival':'firefight');expect(await hash(exported.output)).toBe(revision.sha256);
    const mode=JSON.parse(await fs.readFile(exported.modeMetadata,'utf8'));
    expect(mode.cacheSha256).toBe(revision.sha256);
    expect(mode.runtimeSettings['network.firefight_encounter']).toBe(false);
    report.modeExport={mapSha256:mode.cacheSha256,receiptSha256:await hash(exported.modeMetadata),mode};
    modeFiles=exported;

   }
   const readback=path.join(output,'independent-readback');await fs.mkdir(readback);
   const scenario=compiled.sources.scenarioPath.replaceAll('\\','/');
   const extract=await run(path.join(invader,'invader-extract.exe'),['-s',scenario+'.scenario','-t',readback,map]);
   expect(extract.stdout+'\n'+extract.stderr).not.toMatch(/ERROR:|Failed to extract/i);
   const query=await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-G','encounters[*].name','-G','encounters[*].squads[*].normal_diff_count','-G','encounters[*].squads[*].starting_locations[*].position','-G','scripts[*].name',scenario+'.scenario']);
   const text=query.stdout.trim();expect(text).toContain('gs_w01_g01');if(sets)expect(text).not.toContain('gs_w02_g01');else expect(text).toContain('gs_w02_g01');expect(text).toContain('gs_ff_bootstrap');expect(text).toContain('gs_firefight');
   const field=async(key,flag='-G')=>(await run(path.join(invader,'invader-edit.exe'),['-t',readback,flag,key,scenario+'.scenario'])).stdout.trim();
   if(roomPair){
    const starts=(await field('player_starting_locations[*].position')).split(/\r?\n/).map(p=>p.split(',').map(Number));
    expect(starts).toHaveLength(2);
    for(const [i,start] of starts.entries()){
     expect(start).toHaveLength(3);
     start.forEach((v,j)=>expect(v).toBeCloseTo(p.quickForge.spawns[i].position[j],4));
    }
    report.playerStarts=starts;
   }
   if(sourceShader){
    const bsp=(await field('structure_bsps[0].structure_bsp')).replaceAll('\\','/');
    expect(bsp).toMatch(/^levels\/quickforge\/[a-z0-9_/]+\.scenario_structure_bsp$/i);
    const out=await run(path.join(invader,'invader-extract.exe'),['-s',bsp,'-t',readback,map]);
    expect(out.stdout+'\n'+out.stderr).not.toMatch(/ERROR:|Failed to extract/i);
    const lookup=await run(path.join(invader,'invader-edit.exe'),['-t',readback,'-G','lightmaps[*].materials[*].shader',bsp]);
    const shaders=lookup.stdout.trim().split(/\r?\n/).map(path=>path.replaceAll('\\','/'));
    console.log('Compiled surfaces',bsp,shaders.length,[...new Set(shaders)]);
    const expectedPaths=carryShader?[report.recovery.localShader,report.recovery.importedShader]:[report.recovery.replacement];
    expect([...new Set(shaders)].sort()).toEqual(expectedPaths.map(p=>p+'.shader_environment').sort());
    Object.assign(report.recovery,{bsp,compiled:shaders.length,bspSha256:await hash(path.join(readback,bsp))});
   }
   if(report.workingStart){
    const compiledStart=(await field('player_starting_locations[0].position')).split(',').map(Number);
    expect(compiledStart).toEqual(report.workingStart.revised);
    report.workingStart.compiledStart=compiledStart;
   }
   if(nativeRoundHud){
    expect(text).toContain('gs_ff_show_score');
    const reference=(await field('hud_messages')).replaceAll('\\','/');
    expect(reference).toBe(scenario+'/gs_firefight_messages.hud_message_text');
    const receipt=await run(path.join(invader,'invader-extract.exe'),['-s',reference,'-t',readback,map]);
    expect(receipt.stdout+'\n'+receipt.stderr).not.toMatch(/ERROR:|Failed to extract/i);
    report.nativeRoundHud={reference,sha256:await hash(path.join(readback,reference)),savedRestart:true,gameplayVerified:false};
   }
   // Report the standard singleplayer loadout independently of successful
   // encounter compilation. An empty profile is not a playable round.
   if(supplyReview){
    const names=(await field('object_names[*].name')).split(/\r?\n/);
    const placed=p.quickForge.placements.filter(placement=>placement.tagClass==='weap');
    expect(names).toHaveLength(placed.length+(zombieModeReview?1:0));
    expect(Number(await field('weapons','-C'))).toBe(placed.length);
    if(zombieModeReview)expect(await field('machines[0].machine_flags.does_not_operate_automatically')).toBe('1');
    if(timeoutReview){
     const doorPosition=(await field('machines[0].position')).split(',').map(Number);
     expect(doorPosition).toEqual([0,3,0]);
     report.survivalConnection.doorPosition=doorPosition;
     const doorName=names[Number(await field('machines[0].name'))];
     expect(doorName).toMatch(/^[a-zA-Z][a-zA-Z0-9_]{0,30}$/);
     report.survivalConnection.doorName=doorName;
     expect(await field('machines[0].position_group')).toBe('0');
     expect(await field('device_groups[0].flags.can_change_only_once')).toBe('1');
     report.survivalConnection.gateGroup=0;
    }
    const pickups=[];
    for(const [index,expectedPickup] of placed.entries()){
     const row='weapons['+index+']';
     const name=names[Number(await field(row+'.name'))];
     expect(name).toMatch(/^gs_supply_/);
     expect(await field(row+'.not_placed.automatically')).toBe('1');
     const paletteIndex=Number(await field(row+'.type'));
     const tag=(await field('weapon_palette['+paletteIndex+'].name')).replaceAll('\\','/');
     const position=(await field(row+'.position')).split(',').map(Number);
     expectedPickup.position.forEach((coordinate,axis)=>expect(position[axis]).toBeCloseTo(coordinate,4));
     if(groupWeapon)expect(tag).toBe(report.groupWeapon.nativePath.replaceAll('\\','/')+'.weapon');
     if(enhancedResupplyReview){
      const expectedPath=index?originalPistol:originalShotgun;
      const binding=report.originalZombie.bindings.find(item=>item.tagPath.replaceAll('\\','/')===expectedPath);
      expect(tag).toBe(binding.nativePath.replaceAll('\\','/')+'.weapon');
     }
     const ammunition={loaded:Number(await field(row+'.rounds_loaded')),reserved:Number(await field(row+'.rounds_reserved'))};
     if(enhancedResupplyReview){
      expect(ammunition.loaded).toBeGreaterThan(0);
      expect(ammunition.reserved).toBeGreaterThanOrEqual(0);
     }
     pickups.push({name,tag,position,startsHidden:true,ammunition});
    }
    expect(text).toMatch(/gs_evt_/);
    Object.assign(report.survivalConnection,{nativeReadback:true,supplyName:pickups[0].name,pickups});
   }
   const profileCount=Number(await field('player_starting_profile','-C'));
   expect(Number.isSafeInteger(profileCount)&&profileCount>=0&&profileCount<=256).toBe(true);
   const playerProfiles=[];
   for(let i=0;i<profileCount;i++){
    const prefix='player_starting_profile['+i+']';
    playerProfiles.push({name:await field(prefix+'.name'),primaryWeapon:await field(prefix+'.primary_weapon'),
     primaryLoaded:Number(await field(prefix+'.primary_rounds_loaded')),primaryReserved:Number(await field(prefix+'.primary_rounds_reserved')),
     secondaryWeapon:await field(prefix+'.secondary_weapon'),secondaryLoaded:Number(await field(prefix+'.secondary_rounds_loaded')),
     secondaryReserved:Number(await field(prefix+'.secondary_rounds_reserved'))});
   }
   report.playerLoadout={nativeReadback:true,profileCount,profiles:playerProfiles,gameplayVerified:false};
   const expectedWeapon=originalPistolReview?report.originalZombie.bindings.find(binding=>binding.tagClass==='weap').nativePath.replaceAll('/','\\')+'.weapon':'weapons\\pistol\\pistol.weapon';
   expect(profileCount).toBe(1);expect(playerProfiles[0]).toMatchObject({name:'gs_firefight_start',primaryWeapon:expectedWeapon,primaryLoaded:12,primaryReserved:72,secondaryLoaded:0,secondaryReserved:0});
   expect(Number(await field('player_starting_profile[0].starting_health_modifier'))).toBe(1);
   expect(Number(await field('player_starting_profile[0].starting_shield_modifier'))).toBe(1);
   if(originalPistolReview){
    const prefix=expectedWeapon.split('\\')[0];
    const effect=prefix+'/weapons/pistol/melee.damage_effect';
    const extracted=await run(path.join(invader,'invader-extract.exe'),['-s',effect,'-t',readback,map]);
    expect(extracted.stdout+'\n'+extracted.stderr).not.toMatch(/ERROR:|Failed to extract/i);
    const names=['type','maximum_intensity','damage_lower_bound','damage_upper_bound','radius','duration','sound'];
    const result=await run(path.join(invader,'invader-edit.exe'),['-t',readback,...names.flatMap(name=>['-G',name]),effect]);
    const values=result.stdout.trim().replaceAll('\\','/').split(/\r?\n/);
    expect(values).toEqual(['lighten','3.000000','400.000000','400.000000,400.000000','4.000000,4.000000','3.000000',prefix+'/sound/dialog/flood/pain.sound']);
    report.originalZombie.pistolReadback=Object.fromEntries(names.map((name,i)=>[name,values[i]]));
   }
   const nativeCounts=[],nativePositions=[],nativeFacings=[];
   const expectedCounts=midPreset?[1,2,1,2,2]:sets?[1]:[1,2];
   for(const [i,count] of expectedCounts.entries()){
    const prefix='encounters['+i+']';
    expect(Number(await field(prefix+'.flags.not_initially_created'))).toBe(1);
    expect(Number(await field(prefix+'.flags.respawn_enabled'))).toBe(0);
    expect(Number(await field(prefix+'.squads[0].normal_diff_count'))).toBe(count);
    expect(Number(await field(prefix+'.squads[0].insane_diff_count'))).toBe(count);
    expect(Number(await field(prefix+'.squads[0].starting_locations','-C'))).toBe(count);
    expect(Number(await field(prefix+'.firing_positions','-C'))).toBe(count);
    nativeCounts.push(count);
    for(let j=0;j<count;j++){
      const position=(await field(prefix+'.squads[0].starting_locations['+j+'].position')).split(',').map(Number);
      const expected=moveRoom?(i===0?[4,3,0.1]:[1.625+j*0.75,2.625,0.1]):
        count===1?(zoneReview?[3,-3,0.1]:[4,3,0.1]):[(transferRoom?9.625:3.625)+j*0.75,2.625,0.1];
      expect(position).toHaveLength(3);position.forEach((value,k)=>expect(value).toBeCloseTo(expected[k],5));nativePositions.push(position);
      const facing=Number(await field(prefix+'.squads[0].starting_locations['+j+'].facing'));
      const expectedFacing=moveRoom?(i===0?-180:-45):zoneReview&&i===0?90:nativeRoundFacing??0;
      const angleError=((facing-expectedFacing+540)%360)-180;
      expect(angleError).toBeCloseTo(0,3);nativeFacings.push(facing);
    }
   }
   const nativeActor=report.originalZombie?.bindings.find(binding=>binding.tagClass==='actv').nativePath?.replaceAll('\\','/');
   expect((await field('actor_palette[0].reference')).replaceAll('\\','/')).toBe(nativeActor?nativeActor+'.actor_variant':'characters/grunt/grunt minor plasma pistol.actor_variant');
   if(originalZombie){
    expect(Number(await field('vehicles','-C'))).toBe(0);
    expect(await hash(zombieActorSource)).toBe(report.originalZombie.sourceSha256);
   }
   const [opened]=await call('import_paths',{paths:[map]});expect(opened.inspection.header.scenarioType).toBe(0);expect(opened.inspection.encounters.map(e=>e.name)).toEqual(expectedCounts.map((_,i)=>'gs_w0'+(i+1)+'_g01'));
   report.independentReadback={nativeCounts,nativePositions,nativeFacings,scenarioSha256:await hash(path.join(readback,scenario+'.scenario')),text,cacheSha256:await hash(map),encounters:opened.inspection.encounters,scripts:opened.inspection.scripts,originalSdkUnchanged:true};
   if(zoneReview){
    const {exportProjectFirefight}=await import('../src/haloScript.ts');
    const {inspectScenarioBindings}=await import('../src/scenarioBindings.ts');
    const script=exportProjectFirefight((await state(id)).project);
    const checked=inspectScenarioBindings([script],opened.inspection)
      .filter(row=>/^(ai_encounter|starting_profile):/.test(row.dependency));
    expect(checked).toHaveLength(report.scriptExports.groups+1);
    expect(checked.filter(row=>row.status!=='presentInImportedCache')).toEqual([]);
    expect(report.workingScenario.mapSha256).toBe(report.independentReadback.cacheSha256);
    report.workingScenario.compiledReadback=true;
   }
   if(countReview)console.log('Relay Sweep native readback',report.independentReadback.cacheSha256,nativeCounts);
   if(modeFiles){
    const handoff=process.env.SPARK_PRIVATE_MODE_HANDOFF;
    if(handoff){
     const destination=await fs.realpath(handoff);
     for(const file of [modeFiles.output,modeFiles.modeMetadata])await fs.copyFile(file,path.join(destination,path.basename(file)),1);
     if(originalZombie)await fs.writeFile(path.join(destination,report.modeExport.mode.fileName.replace(/\.map$/,'-authoring-readback.json')),JSON.stringify({originalZombie:report.originalZombie,preparation:report.preparation,modeExport:report.modeExport,playerLoadout:report.playerLoadout,independentReadback:report.independentReadback,...(enhancedResupplyReview?{resupply:report.survivalConnection}:{})},null,2)+'\n',{flag:'wx'});
     console.log('CREATOR_MODE_HANDOFF',JSON.stringify({destination,fileName:report.modeExport.mode.fileName,...report.modeExport}));
    }
   }
   // The actual stale-rules guard must retain the previous-good compiled cache.
   await chooseTool(page,'Firefight rules');
   const editedField=countReview?page.getByRole('spinbutton',{name:'Wave 2 enemy 1 count',exact:true}):page.getByRole('textbox',{name:'Rules title',exact:true});
   await revealPagedControl(editedField);await editedField.fill(countReview?'3':'Changed after prepare');await editedField.press('Tab');await save(id);
   await chooseTool(page,'Level editor');await button.click();
   let refused;await expect.poll(async()=>{refused=await call('quickforge_build_report',{projectId:id});return refused?.status;},{timeout:60000}).toBe('blocked');
   expect(refused.blockers.join(' ')).toContain('rules changed after');expect(refused.toolIdentities).toEqual({});expect(await hash(map)).toBe(revision.sha256);
   if(report.workingStart)expect(await hash(parent.output)).toBe(parent.sha256);
   report.staleConfig={blocked:true,noCompilerStarted:true,previousGoodMapUnchanged:true,blockers:refused.blockers};
   await chooseTool(page,'Firefight rules');await page.keyboard.press('Control+z');await save(id);
   expect((await state(id)).project.firefight.title).toBe(p.firefight.title);
   if(countReview)expect((await state(id)).project.firefight.waves[1].groups[0].count).toBe(2);
   await page.screenshot({path:path.join(output,'firefight-built.png')});
   if(process.env.SPARK_NATIVE_AI_START_REVIEW==='1'){
    // Reopen an owned compiled map as separate source. Its original authoring
    // project/recipes stay intact; no ownership metadata or guard is removed.
    const fork=opened.project,originalCacheSha256=await hash(map),targetId=crypto.randomUUID();
    fork.title='Recovered native AI start acceptance';fork.activeBuildTarget=targetId;
    fork.buildTargets=[{id:targetId,name:'Matching owned MCC source',runtimeId:'mccSteam',builder:'h1a-tool',hekDirectory:kit,hekFlavor:'h1aEk',tagsDirectory:path.join(compiled.sources.directory,'tags'),invaderDirectory:invader,ceCompatibleTagset:false,openSauce:false}];
    await call('save_project',{project:fork});await page.reload();await open(fork.title);
    const record=report.originalAiStart={stage:'rebuild recovered source',scope:'Existing native starts in a separately imported owned test cache, not stock campaign or gameplay acceptance',sourceProjectId:fork.id,originalCacheSha256,gameplayVerified:false};
    await chooseTool(page,'Build & playtest');const rebuild=page.getByRole('button',{name:'Convert map to MCC',exact:true});await expect(rebuild).toBeEnabled();await rebuild.click();
    let parent;await expect.poll(async()=>{parent=(await call('open_project',{id:fork.id})).project.builds.at(-1);if(parent)report.failedNativeJobId=parent.id;if(parent?.status==='failed')throw Error('Recovered source rebuild failed: '+JSON.stringify(parent));return parent?.status;},{timeout:300000,intervals:[1000,2000]}).toBe('validated');
    report.nativeSourceForkBuild=parent;record.parentCacheSha256=await hash(parent.output);
    const context=()=>call('native_tag_context',{projectId:fork.id});const baseline=await context();
    record.beforeSourceTagSha256=baseline.tagSha256;expect(baseline.startEditIssue).toBeNull();expect(baseline.protectedSquadEncounters).not.toContain('gs_w01_g01');
    const squad=baseline.scenarioStartSquads.find(row=>row.encounterName==='gs_w01_g01'),point=squad?.starts?.[0];expect(point).toBeTruthy();
    record.stage='show handles from Tags while flight is enabled';
    await chooseTool(page,'Level editor');await page.getByRole('button',{name:'RMB flight · orbit on',exact:true}).click();
    await chooseTool(page,'Tag editor');await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('scnr');
    await page.locator('.tag-row').click();await page.getByRole('tab',{name:'Native Output',exact:true}).click();
    let panel=page.locator('.native-tag-operations');await panel.locator('> summary').click();
    await panel.locator('.native-ai-starts > summary').click();await panel.getByRole('combobox',{name:'AI starting-position squad',exact:true}).selectOption(squad.encounter+':'+squad.squad);
    await panel.getByRole('button',{name:'Show handles in Level Editor',exact:true}).click();
    await expect(page.getByRole('button',{name:'Frame AI start',exact:true})).toBeEnabled();await expect(page.getByRole('button',{name:'RMB flight · orbit on',exact:true})).toBeVisible();
    const canvas=page.locator('canvas[data-gs-gizmo]');await expect(canvas).toHaveCount(1);
    const geometry=await canvas.evaluate(element=>{const r=element.getBoundingClientRect();return {rect:{x:r.x,y:r.y,width:r.width,height:r.height},gizmo:JSON.parse(element.dataset.gsGizmo)};});
    expect(geometry.gizmo.mode).toBe('translate');const handle=geometry.gizmo.handles.X,origin=geometry.gizmo.origin;expect(handle).toBeTruthy();
    const x=geometry.rect.x+(handle[0]+1)*geometry.rect.width/2,y=geometry.rect.y+(1-handle[1])*geometry.rect.height/2;
    const dx=(handle[0]-origin[0])*geometry.rect.width/2,dy=-(handle[1]-origin[1])*geometry.rect.height/2,length=Math.hypot(dx,dy);expect(length).toBeGreaterThan(1);
    record.stage='drag native X handle';await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx/length*55,y+dy/length*55,{steps:12});await page.mouse.up();
    if(aiFacingReview){
     expect(Number.isFinite(point.facingRadians)).toBe(true);record.beforeFacingRadians=point.facingRadians;record.stage='rotate native Z facing handle';
     await page.keyboard.press('e');await dragYawRing(canvas);record.mouseRotation=true;
    }
    expect((await context()).tagSha256).toBe(baseline.tagSha256);
    await page.screenshot({path:path.join(output,'ai-start-dragged.png')});await page.getByRole('button',{name:'Review AI start source',exact:true}).click();
    panel=page.locator('.native-tag-operations');const input=panel.getByRole('spinbutton',{name:aiFacingReview?'AI start facing degrees':'AI start X',exact:true});await expect(input).toBeFocused();
    if(aiFacingReview){record.proposedFacingRadians=Number(await input.inputValue())*Math.PI/180;expect(Math.abs(Math.atan2(Math.sin(record.proposedFacingRadians-point.facingRadians),Math.cos(record.proposedFacingRadians-point.facingRadians)))).toBeGreaterThan(.01);}
    const proposal=await Promise.all(['X','Y','Z'].map(axis=>panel.getByRole('spinbutton',{name:'AI start '+axis,exact:true}).inputValue().then(Number)));
    expect(Math.abs(proposal[0]-point.position[0])).toBeGreaterThan(.001);expect(proposal[1]).toBeCloseTo(point.position[1],5);expect(proposal[2]).toBeCloseTo(point.position[2],5);
    record.stage='review accept restore and reaccept';await panel.getByRole('button',{name:aiFacingReview?'Preview AI starting pose':'Preview AI starting position',exact:true}).click();
    const accept=()=>panel.getByRole('button',{name:'Accept as new source revision',exact:true});await expect(accept()).toBeEnabled();await accept().click();
    await expect.poll(async()=>(await context()).tagSha256).not.toBe(baseline.tagSha256);const accepted=await context();
    await panel.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(async()=>(await context()).tagSha256).toBe(baseline.tagSha256);
    await expect(accept()).toBeEnabled();await accept().click();await expect.poll(async()=>(await context()).tagSha256).toBe(accepted.tagSha256);await save(fork.id);
    let finalAccepted=accepted;
    if(aiCombatReview){
     record.stage='original firing source handles';const source=await context(),encounter=source.scenarioCombat.find(r=>r.encounter===squad.encounter),original=encounter?.points?.[0];expect(original).toBeTruthy();expect(source.combatEditIssue).toBeNull();const form=panel.locator('.native-ai-firing');await form.locator(':scope > summary').click();await form.getByRole('combobox',{name:'AI firing-position encounter',exact:true}).selectOption(encounter.encounter+':-1');await form.getByRole('button',{name:'Show handles in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame AI firing position',exact:true})).toBeEnabled();const viewport=page.locator('canvas[data-gs-gizmo]');await expect.poll(()=>viewport.getAttribute('data-gs-gizmo').then(raw=>raw?JSON.parse(raw).mode:null)).toBe('translate');const frame=await viewport.evaluate(e=>{const r=e.getBoundingClientRect(),g=JSON.parse(e.dataset.gsGizmo);return {x:r.x,y:r.y,w:r.width,h:r.height,handle:g.handles.X,origin:g.origin};});const px=frame.x+(frame.handle[0]+1)*frame.w/2,py=frame.y+(1-frame.handle[1])*frame.h/2,dx=(frame.handle[0]-frame.origin[0])*frame.w/2,dy=-(frame.handle[1]-frame.origin[1])*frame.h/2,len=Math.hypot(dx,dy);expect(len).toBeGreaterThan(1);await page.mouse.move(px,py);await page.mouse.down();await page.mouse.move(px+dx/len*55,py+dy/len*55,{steps:12});await page.mouse.up();await page.keyboard.press('e');await expect(viewport).toHaveAttribute('data-gs-gizmo',/"mode":"translate"/);expect((await context()).tagSha256).toBe(source.tagSha256);await page.screenshot({path:path.join(output,'native-firing-dragged.png')});await page.getByRole('button',{name:'Review AI firing source',exact:true}).click();panel=page.locator('.native-tag-operations');const firing=panel.locator('.native-ai-firing');await expect(firing.getByRole('spinbutton',{name:'AI firing X',exact:true})).toBeFocused();const positions=await Promise.all(['X','Y','Z'].map(a=>firing.getByRole('spinbutton',{name:'AI firing '+a,exact:true}).inputValue().then(Number)));expect(Math.abs(positions[0]-original.position[0])).toBeGreaterThan(.001);positions.slice(1).forEach((v,i)=>expect(v).toBeCloseTo(original.position[i+1],5));await firing.getByRole('combobox',{name:'AI firing native group',exact:true}).selectOption('b');await firing.getByRole('button',{name:'Preview AI firing position',exact:true}).click();await expect(accept()).toBeEnabled();await accept().click();await expect.poll(async()=>(await context()).tagSha256).not.toBe(source.tagSha256);const afterFiring=await context();await panel.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(async()=>(await context()).tagSha256).toBe(source.tagSha256);await accept().click();await expect.poll(async()=>(await context()).tagSha256).toBe(afterFiring.tagSha256);
     const difficulty=panel.locator('.native-squad-difficulty');if(!await difficulty.getByRole('combobox',{name:'Native source squad',exact:true}).isVisible())await difficulty.locator(':scope > summary').click();await difficulty.getByRole('combobox',{name:'Native source squad',exact:true}).selectOption(squad.encounter+':'+squad.squad);const tactics=difficulty.locator('.native-tactical-groups');await tactics.locator(':scope > summary').click();const requested={attacking:['a','z'],attackingSearch:['b'],attackingGuard:['z'],defending:['a'],defendingSearch:[],defendingGuard:['b','z']};for(const[mode,enabled]of Object.entries(requested)){await tactics.getByRole('combobox',{name:'Native tactical context',exact:true}).selectOption(mode);const title=mode.replace(/[A-Z]/g,c=>' '+c.toLowerCase()).replace(/^./,c=>c.toUpperCase());for(let i=0;i<26;i++){const g=String.fromCharCode(97+i);await tactics.getByRole('checkbox',{name:'Native firing group '+g.toUpperCase()+' for '+title,exact:true}).setChecked(enabled.includes(g));}}await expect(tactics.getByRole('button',{name:'Preview native tactical groups',exact:true})).toBeDisabled();const review=tactics.locator('details').filter({has:page.locator('summary').filter({hasText:'MCC search-group compatibility'})});await review.locator(':scope > summary').click();await review.getByRole('button',{name:'Include attacking groups in both search contexts',exact:true}).click();const groups={...requested,attackingSearch:['a','b','z'],defendingSearch:['a','z']};await expect(tactics.getByRole('button',{name:'Preview native tactical groups',exact:true})).toBeEnabled();expect((await context()).tagSha256).toBe(afterFiring.tagSha256);await tactics.getByRole('button',{name:'Preview native tactical groups',exact:true}).click();await expect(accept()).toBeEnabled();await accept().click();await expect.poll(async()=>(await context()).tagSha256).not.toBe(afterFiring.tagSha256);finalAccepted=await context();await panel.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(async()=>(await context()).tagSha256).toBe(afterFiring.tagSha256);await accept().click();await expect.poll(async()=>(await context()).tagSha256).toBe(finalAccepted.tagSha256);record.nativeCombat={realMouseTranslation:true,rotationRefused:true,sourceUnchangedUntilAccept:true,previewAcceptRestore:true,explicitMccDraftReview:true,encounter:encounter.encounter,point:original.index,squad:squad.squad,position:positions,group:'b',groups,startsUnchanged:JSON.stringify(finalAccepted.scenarioStartSquads)===JSON.stringify(accepted.scenarioStartSquads)};expect(record.nativeCombat.startsUnchanged).toBe(true);await save(fork.id);
    }
    if(aiBehaviorReview){
     record.stage='native squad and starting behavior';const beforeBehavior=await context(),row=beforeBehavior.scenarioCombat.find(r=>r.encounter===squad.encounter)?.squads.find(r=>r.index===squad.squad);expect(row?.behaviorIssue??null).toBeNull();expect(row?.behavior).toBeTruthy();const difficulty=panel.locator('.native-squad-difficulty');if(!await difficulty.getByRole('combobox',{name:'Native source squad',exact:true}).isVisible())await difficulty.locator(':scope > summary').click();await difficulty.getByRole('combobox',{name:'Native source squad',exact:true}).selectOption(squad.encounter+':'+squad.squad);const editor=difficulty.locator('.native-squad-behavior');await editor.locator(':scope > summary').click();await editor.getByRole('combobox',{name:'Native squad initial state',exact:true}).selectOption('sleeping');await editor.getByRole('combobox',{name:'Native squad return state',exact:true}).selectOption('guarding');await editor.getByRole('button',{name:'Preview native behavior',exact:true}).click();await expect(accept()).toBeEnabled();expect((await context()).tagSha256).toBe(beforeBehavior.tagSha256);await editor.getByRole('button',{name:'Use squad behavior on all starts',exact:true}).click();await editor.getByRole('button',{name:'Preview native behavior',exact:true}).click();await expect(accept()).toBeEnabled();await accept().click();await expect.poll(async()=>(await context()).tagSha256).not.toBe(beforeBehavior.tagSha256);finalAccepted=await context();const behavior=finalAccepted.scenarioCombat.find(r=>r.encounter===squad.encounter).squads.find(r=>r.index===squad.squad).behavior;expect(behavior.initialState).toBe('sleeping');expect(behavior.returnState).toBe('guarding');expect(behavior.starts.length).toBe(row.behavior.starts.length);expect(behavior.starts.every(p=>p.initialState==='sleeping'&&p.returnState==='guarding')).toBe(true);await panel.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(async()=>(await context()).tagSha256).toBe(beforeBehavior.tagSha256);await accept().click();await expect.poll(async()=>(await context()).tagSha256).toBe(finalAccepted.tagSha256);record.nativeBehavior={encounter:squad.encounter,squad:squad.squad,source:behavior,separateStartReview:true,explicitAllStarts:true,previewAcceptRestore:true};await page.screenshot({path:path.join(output,'native-behavior-reviewed.png')});await save(fork.id);
    }
    record.stage='full restart';await close();await start();await chooseTool(page,'Map library');await open(fork.title);
    const restarted=await context();expect(restarted.tagSha256).toBe(finalAccepted.tagSha256);if(aiCombatReview||aiBehaviorReview)expect(restarted.scenarioCombat).toEqual(finalAccepted.scenarioCombat);expect(restarted.scenarioStartSquads).toEqual(accepted.scenarioStartSquads);
    Object.assign(record,{beforePosition:point.position,proposal,sourceTagSha256:restarted.tagSha256,previewAcceptRestore:true,saveRestart:true});
    await compileAiStart(fork,record,scenario,map,parent,proposal,restarted.tagSha256,squad,point);
   }
   if(blackEchoReview){
    const record=report.nativeBlackEcho={stage:'create source fixture',scope:'Actual native authoring/cache/readback; geometry/area fixture seeded, no gameplay or Forerunner acceptance',gameplayVerified:false};
    const base=(await state(id)).project,created=await call('create_quickforge_project',{title:'Black Echo native fixture',template:'customBlank',target:'mccSteam'}),seed=created.project,doc=seed.quickForge;
    seed.activeBuildTarget=base.activeBuildTarget;seed.buildTargets=structuredClone(base.buildTargets);
    seed.title='Operation Black Echo native acceptance';doc.name=seed.title;doc.gameMode='campaign';
    for(const field of ['workshop','geometry','materials','skyPath','spawns'])doc[field]=structuredClone(base.quickForge[field]);doc.startingProfile=structuredClone(base.firefight.nativePlayerProfile);doc.placements=[];doc.campaignEncounters=[];
    doc.logic={schemaVersion:1,triggers:[['be_insert',-5,-4],['be_survivors',3,-4],['be_artifact',24,-2],['be_containment',28,2],['be_extract',32,0]].map(([name,x,y])=>({id:crypto.randomUUID(),name,nativeName:name,position:[x,y,1.6],rotation:[0,0,0],dimensions:[2,2,3],visible:true,locked:false})),devices:[],rules:[]};
    if(process.env.SPARK_NATIVE_STORY_ZIP==='1'){
     // Start inside the briefing volume so mission activation is observable through the rescue group.
     const [x,y]=doc.spawns[0].position;
     doc.logic.triggers[0].position=[x,y,1];
     doc.logic.triggers[0].dimensions=[4,4,4];
    }
    const file=path.join(output,'black-echo-campaign.gsproject');await fs.writeFile(file,JSON.stringify(seed),{flag:'wx'});const [candidate]=await call('import_paths',{paths:[file]}),campaignId=candidate.project.id;
    await page.reload();await chooseTool(page,'Map library');await open(seed.title);await chooseTool(page,'Creator Studio');await openMissionBeats(page);
    const create=page.getByRole('button',{name:'Create Black Echo draft',exact:true,includeHidden:true});await revealPagedControl(create);await create.click();await expect(page.locator('.studio-record')).toHaveCount(7);
    const ai=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Campaign AI encounters/})});await ai.locator(':scope > summary').click();
    const actors=[['be_marines',marineTag,[-4,-2,.1]],['be_covenant','characters/grunt/grunt minor plasma pistol',[4,3,.1]],['be_flood',floodTag,[26,2,.1]],['be_defense','characters/grunt/grunt minor plasma pistol',[30,-2,.1]]];
    record.stage='author actor groups';
    for(const [name,actor,position] of actors){
     await ai.getByRole('textbox',{name:'New campaign encounter name',exact:true}).fill(name);await ai.getByRole('combobox',{name:'New campaign actor tag',exact:true}).fill(actor);await ai.getByRole('button',{name:'Add encounter',exact:true}).click();
     const count=ai.getByRole('spinbutton',{name:'Campaign starting position count',exact:true});await count.fill('2');await count.press('Tab');
     for(const [index,axis] of ['X','Y','Z'].entries()){const input=ai.getByRole('spinbutton',{name:'Campaign encounter '+axis,exact:true});await input.fill(String(position[index]));await input.press('Tab');}
    }
    if(blackEchoDifficultyReview){
     record.stage='scale native campaign populations';const batch=ai.locator('.campaign-difficulty-batch');await batch.locator('summary').click();
     await batch.getByRole('spinbutton',{name:'Campaign normal population factor',exact:true}).fill('.5');
     await expect(batch.getByRole('table',{name:'Campaign population preview',exact:true})).toContainText('2 → 1');
     await batch.getByRole('button',{name:'Apply campaign population scaling',exact:true}).click();
     const counts=async()=>(await state(campaignId)).project.quickForge.campaignEncounters.map(entry=>entry.difficulty?.normal??entry.count);
     await expect.poll(counts).toEqual([1,1,1,1]);await page.keyboard.press('Control+z');await expect.poll(counts).toEqual([2,2,2,2]);await page.keyboard.press('Control+y');await expect.poll(counts).toEqual([1,1,1,1]);record.populationUndoRedo=true;
    }
    if(blackEchoStartReview){
     record.stage='author individual start source';await ai.getByRole('combobox',{name:'Campaign encounter',exact:true}).selectOption('be_marines');const poses=ai.locator('.campaign-start-poses');await poses.locator('summary').click();
     const input=poses.getByRole('spinbutton',{name:'Campaign start X',exact:true});await input.fill('-4.5');await input.press('Tab');const facing=poses.getByRole('spinbutton',{name:'Campaign start facing degrees',exact:true});await facing.fill('90');await facing.press('Tab');
     const current=async()=>campaignEncounterStarts((await state(campaignId)).project.quickForge.campaignEncounters.find(entry=>entry.name==='be_marines'));
     await expect.poll(async()=>(await current())[0].position[0]).toBe(-4.5);await poses.getByRole('button',{name:'Select AI start in Level Editor',exact:true}).click();
     const canvas=page.locator('canvas[data-gs-gizmo]');await expect(canvas).toHaveCount(1);await expect.poll(()=>canvas.evaluate(element=>JSON.parse(element.dataset.gsGizmo).mode)).toBe('translate');
     const geometry=await canvas.evaluate(element=>{const r=element.getBoundingClientRect();return {rect:{x:r.x,y:r.y,width:r.width,height:r.height},gizmo:JSON.parse(element.dataset.gsGizmo)};});const handle=geometry.gizmo.handles.X,origin=geometry.gizmo.origin;expect(handle).toBeTruthy();
     const x=geometry.rect.x+(handle[0]+1)*geometry.rect.width/2,y=geometry.rect.y+(1-handle[1])*geometry.rect.height/2,dx=(handle[0]-origin[0])*geometry.rect.width/2,dy=-(handle[1]-origin[1])*geometry.rect.height/2,length=Math.hypot(dx,dy);expect(length).toBeGreaterThan(1);
     record.stage='drag authored start X and Z yaw';await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx/length*55,y+dy/length*55,{steps:12});await page.mouse.up();await expect.poll(async()=>(await current())[0].position[0]).not.toBe(-4.5);
     const moved=await current();await page.keyboard.press('e');await dragYawRing(canvas);await expect.poll(async()=>Math.abs((await current())[0].facingRadians-Math.PI/2)).toBeGreaterThan(.01);const rotated=await current();
     await page.keyboard.press('Control+z');await expect.poll(async()=>(await current())[0].facingRadians).toBeCloseTo(moved[0].facingRadians,6);await page.keyboard.press('Control+y');await expect.poll(async()=>(await current())[0].facingRadians).toBeCloseTo(rotated[0].facingRadians,6);
     await page.screenshot({path:path.join(output,'black-echo-ai-poses.png')});await chooseTool(page,'Creator Studio');await openMissionBeats(page);if(!await poses.isVisible())await ai.locator(':scope > summary').click();if(!await facing.isVisible())await poses.locator('summary').click();
     await poses.getByRole('combobox',{name:'Campaign starting location',exact:true}).selectOption('grid-1');await poses.getByRole('checkbox',{name:'Show start marker (editor only)',exact:true}).uncheck();await poses.getByRole('checkbox',{name:'Lock start editing',exact:true}).check();await expect(input).toBeDisabled();await expect(poses.getByRole('button',{name:'Reset AI starts to grid',exact:true})).toBeDisabled();
     record.authoredStartPoses={realMouseTranslation:true,realMouseRotation:true,poseUndoRedo:true,hiddenLockedStartRetained:true,sourcePoses:await current()};
    }
    if(blackEchoPatrolReview){
     record.stage='author native patrol';await ai.getByRole('combobox',{name:'Campaign encounter',exact:true}).selectOption('be_covenant');const route=ai.locator('.campaign-patrol');await route.locator('summary').click();const add=route.getByRole('button',{name:'Add patrol point',exact:true});await add.click();
     const set=async(name,value)=>{const field=route.getByRole('spinbutton',{name,exact:true});await field.fill(String(value));await field.press('Tab');};await set('Campaign patrol X',3);await set('Campaign patrol Y',2);await set('Campaign patrol maximum wait',1.5);await set('Campaign patrol minimum wait',.25);await set('Campaign patrol weight',2.5);await add.click();await set('Campaign patrol X',5);await set('Campaign patrol facing degrees',90);
     const current=async()=>(await state(campaignId)).project.quickForge.campaignEncounters.find(e=>e.name==='be_covenant');await expect.poll(async()=>(await current()).patrol?.points?.[1]?.facingRadians).toBeCloseTo(Math.PI/2,6);await route.getByRole('button',{name:'Select patrol point in Level Editor',exact:true}).click();const canvas=page.locator('canvas[data-gs-gizmo]');await expect.poll(()=>canvas.evaluate(e=>JSON.parse(e.dataset.gsGizmo).mode)).toBe('translate');const handle=await canvas.evaluate(e=>{const r=e.getBoundingClientRect(),g=JSON.parse(e.dataset.gsGizmo);return {x:r.x+(g.handles.X[0]+1)*r.width/2,y:r.y+(1-g.handles.X[1])*r.height/2,dx:(g.handles.X[0]-g.origin[0])*r.width/2,dy:-(g.handles.X[1]-g.origin[1])*r.height/2};});const length=Math.hypot(handle.dx,handle.dy);expect(length).toBeGreaterThan(1);await page.mouse.move(handle.x,handle.y);await page.mouse.down();await page.mouse.move(handle.x+handle.dx/length*45,handle.y+handle.dy/length*45,{steps:10});await page.mouse.up();await expect.poll(async()=>(await current()).patrol.points[1].position[0]).not.toBe(5);const moved=(await current()).patrol.points;await page.keyboard.press('Control+z');await expect.poll(async()=>(await current()).patrol.points[1].position[0]).toBe(5);await page.keyboard.press('Control+y');await expect.poll(async()=>(await current()).patrol.points).toEqual(moved);await page.screenshot({path:path.join(output,'black-echo-patrol-viewport.png')});
     await chooseTool(page,'Creator Studio');await openMissionBeats(page);if(!await route.isVisible())await ai.locator(':scope > summary').click();if(!await add.isVisible())await route.locator('summary').click();await route.getByRole('button',{name:'Move patrol point earlier',exact:true}).click();await expect.poll(async()=>(await current()).patrol.points.map(p=>p.id)).toEqual(moved.map(p=>p.id).reverse());await page.keyboard.press('Control+z');await expect.poll(async()=>(await current()).patrol.points).toEqual(moved);await page.keyboard.press('Control+y');await ai.getByRole('combobox',{name:'Campaign initial AI state',exact:true}).selectOption('moving_loop');await ai.getByRole('combobox',{name:'Campaign return AI state',exact:true}).selectOption('moving_loop_back_and_forth');
     await route.getByRole('checkbox',{name:'Show patrol marker (editor only)',exact:true}).uncheck();await route.getByRole('checkbox',{name:'Lock patrol point editing',exact:true}).check();await expect(route.getByRole('spinbutton',{name:'Campaign patrol X',exact:true})).toBeDisabled();record.nativePatrol={realMouseTranslation:true,undoRedo:true,orderUndoRedo:true,source:(await current()).patrol,behavior:(await current()).behavior};
    }
    if(blackEchoCombatReview){
     record.stage='author firing positions';await ai.getByRole('combobox',{name:'Campaign encounter',exact:true}).selectOption('be_covenant');const combat=ai.locator('.campaign-combat');await combat.locator(':scope > summary').click();await combat.getByRole('button',{name:'Customize firing source',exact:true}).click();const set=async(name,value)=>{const field=combat.getByRole('spinbutton',{name,exact:true});await field.fill(String(value));await field.press('Tab');};await set('Campaign firing X',2);await set('Campaign firing Y',-1);await combat.getByRole('combobox',{name:'Campaign firing position',exact:true}).selectOption('grid-1');await set('Campaign firing X',4);await set('Campaign firing Y',-1);await combat.getByRole('combobox',{name:'Campaign firing group',exact:true}).selectOption('z');await combat.getByRole('button',{name:'Add firing position',exact:true}).click();await set('Campaign firing X',6);await combat.getByRole('combobox',{name:'Campaign firing group',exact:true}).selectOption('b');
     const current=async()=>(await state(campaignId)).project.quickForge.campaignEncounters.find(e=>e.name==='be_covenant');await expect.poll(async()=>(await current()).combat?.points?.[2]?.position[0]).toBe(6);const startsBefore=campaignEncounterStarts(await current());await combat.getByRole('button',{name:'Select firing position in Level Editor',exact:true}).click();const canvas=page.locator('canvas[data-gs-gizmo]');await expect.poll(()=>canvas.evaluate(e=>JSON.parse(e.dataset.gsGizmo).mode)).toBe('translate');const handle=await canvas.evaluate(e=>{const r=e.getBoundingClientRect(),g=JSON.parse(e.dataset.gsGizmo);return{x:r.x+(g.handles.X[0]+1)*r.width/2,y:r.y+(1-g.handles.X[1])*r.height/2,dx:(g.handles.X[0]-g.origin[0])*r.width/2,dy:-(g.handles.X[1]-g.origin[1])*r.height/2};});const length=Math.hypot(handle.dx,handle.dy);expect(length).toBeGreaterThan(1);await page.mouse.move(handle.x,handle.y);await page.mouse.down();await page.mouse.move(handle.x+handle.dx/length*35,handle.y+handle.dy/length*35,{steps:10});await page.mouse.up();await expect.poll(async()=>(await current()).combat.points[2].position[0]).not.toBe(6);const moved=(await current()).combat.points;await page.keyboard.press('Control+z');await expect.poll(async()=>(await current()).combat.points[2].position[0]).toBe(6);await page.keyboard.press('Control+y');await expect.poll(async()=>(await current()).combat.points).toEqual(moved);await page.keyboard.press('e');await expect.poll(()=>canvas.evaluate(e=>JSON.parse(e.dataset.gsGizmo).mode)).toBe('translate');await page.screenshot({path:path.join(output,'black-echo-firing-viewport.png')});
     await chooseTool(page,'Creator Studio');await openMissionBeats(page);if(!await combat.isVisible())await ai.locator(':scope > summary').click();if(!await combat.getByRole('combobox',{name:'Campaign firing group',exact:true}).isVisible())await combat.locator(':scope > summary').click();const groups={attacking:['a','z'],attackingSearch:['b'],attackingGuard:['z'],defending:['a'],defendingSearch:[],defendingGuard:['b','z']};for(const[mode,enabled]of Object.entries(groups)){await combat.getByRole('combobox',{name:'Campaign tactical context',exact:true}).selectOption(mode);const label=mode.replace(/[A-Z]/g,c=>' '+c.toLowerCase()).replace(/^./,c=>c.toUpperCase());for(const g of ['a','b','z'])await combat.getByRole('checkbox',{name:'Include firing group '+g.toUpperCase()+' for '+label,exact:true}).setChecked(enabled.includes(g));}await expect.poll(async()=>(await current()).combat.groups).toEqual(groups);await page.keyboard.press('Control+z');await expect.poll(async()=>(await current()).combat.groups.defendingGuard).toEqual(['b']);await page.keyboard.press('Control+y');await expect.poll(async()=>(await current()).combat.groups).toEqual(groups);
     const compatibility=combat.locator('details').filter({has:page.locator('summary').filter({hasText:'MCC search-group compatibility'})});await compatibility.locator(':scope > summary').click();await compatibility.getByRole('button',{name:'Include attacking groups in both search contexts',exact:true}).click();const compatible={...groups,attackingSearch:['a','b','z'],defendingSearch:['a','z']};await expect.poll(async()=>(await current()).combat.groups).toEqual(compatible);await page.keyboard.press('Control+z');await expect.poll(async()=>(await current()).combat.groups).toEqual(groups);await page.keyboard.press('Control+y');await expect.poll(async()=>(await current()).combat.groups).toEqual(compatible);
     await combat.getByRole('checkbox',{name:'Show firing marker (editor only)',exact:true}).uncheck();await combat.getByRole('checkbox',{name:'Lock firing position editing',exact:true}).check();await expect(combat.getByRole('spinbutton',{name:'Campaign firing X',exact:true})).toBeDisabled();await expect(combat.getByRole('button',{name:'Reset firing source to native defaults',exact:true})).toBeDisabled();await expect.poll(async()=>(await current()).combat.points[2].locked).toBe(true);expect(campaignEncounterStarts(await current())).toEqual(startsBefore);record.nativeCombat={realMouseTranslation:true,undoRedo:true,tacticalUndoRedo:true,compilerCompatibilityUndoRedo:true,startsUnchanged:true,source:(await current()).combat};
    }
    await openMissionBeats(page);
    const rows=page.locator('.studio-record');await rows.nth(1).getByRole('combobox',{name:'On rescue failure 2',exact:true}).selectOption('continue');
    record.stage='author conditional routes';
    for(const index of [2,3,4,5,6]){const row=rows.nth(index);if(index!==4)await row.getByRole('checkbox',{name:/^Optional step/}).check();await row.getByRole('combobox',{name:'Mission condition source '+(index+1),exact:true}).selectOption(index===4?'both':'result');}
    await rows.nth(4).getByRole('combobox',{name:'Mission branch decision 5',exact:true}).selectOption('new');
    const add=page.getByRole('button',{name:'Add beat',exact:true,includeHidden:true});await revealPagedControl(add);await add.click();
    const fallback=rows.nth(7);await fallback.getByRole('textbox',{name:'Title',exact:true}).fill('Fall back to evacuation');await fallback.getByRole('combobox',{name:/^Mission trigger \d+$/,exact:true}).selectOption('triggerVolume');await fallback.getByLabel('Scenario trigger-volume identifier',{exact:true}).fill('be_extract');
    await fallback.getByRole('checkbox',{name:/^Optional step/}).check();await fallback.getByRole('combobox',{name:'Mission condition source 8',exact:true}).selectOption('result');await fallback.getByRole('combobox',{name:'Mission rescue outcome 8',exact:true}).selectOption('failure');
    await fallback.locator('summary').filter({hasText:'Native objective & completion'}).click();await fallback.getByRole('checkbox',{name:'Show native HUD objective while this beat is active',exact:true}).check();
    const review=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Native mission build$/})});await revealPagedControl(review.locator(':scope > summary'));await review.locator(':scope > summary').click();await review.getByRole('combobox',{name:'Native mission activation',exact:true}).selectOption('startup');
    record.stage='prepare save and restart';await review.getByRole('button',{name:'Prepare mission for native build',exact:true}).click();
    const mission=async()=>(await state(campaignId)).project.quickForge.logic.handwrittenSources?.find(source=>source.filename==='gs_mission.hsc')?.content;
    await expect.poll(mission).toContain('(set gs_result_2_failed true)');let prepared=await mission();await page.keyboard.press('Control+z');await expect.poll(mission).toBeUndefined();await page.keyboard.press('Control+y');await expect.poll(mission).toBe(prepared);await save(campaignId);
    if(blackEchoCameraReview){
     record.stage='author shared camera take';await page.getByRole('tab',{name:'Cinematic timeline',exact:true}).click();
     for(const [index,position] of [[0,[0,-4,3]],[1,[25,0,3]]]){
      await page.getByRole('button',{name:'Add shot',exact:true}).click();const row=page.locator('.studio-record').nth(index);await row.getByRole('textbox',{name:'Name',exact:true}).fill('Black Echo camera '+(index+1));
      for(const [label,values] of [['Camera XYZ',position],['Look at XYZ',index===0?[4,0,1]:[29,0,1]]])for(const [axisIndex,axis] of ['X','Y','Z'].entries()){const input=row.getByRole('spinbutton',{name:label+' '+axis,exact:true});await input.fill(String(values[axisIndex]));await input.press('Tab');}
      const fov=row.getByRole('spinbutton',{name:'FOV',exact:true});await fov.fill(String(60+index*10));await fov.press('Tab');
     }
     await page.getByRole('button',{name:'Edit cameras visually',exact:true}).click();await openDrawer(page,'Lens & composition');await expect(page.getByRole('textbox',{name:'Camera key name',exact:true})).toHaveValue('Black Echo camera 1');
     const roll=page.getByRole('spinbutton',{name:'Camera roll (degrees)',exact:true});await roll.fill('12');await roll.press('Tab');await page.getByRole('button',{name:'Level editor',exact:true}).focus();await page.keyboard.press('Control+z');await expect(roll).toHaveValue('0');await page.keyboard.press('Control+y');await expect(roll).toHaveValue('12');
     if(blackEchoStoryReview){
      record.stage='prepare native story scenes';await chooseTool(page,'Creator Studio');await openMissionBeats(page);await page.getByRole('tab',{name:'Mission director',exact:true}).click();
      const intro=review.getByRole('checkbox',{name:'Play saved camera shots as the mission intro',exact:true});if(!await intro.isVisible())await review.locator(':scope > summary').click();await intro.setChecked(blackEchoIntroReview);
      if(blackEchoSceneReview){
       for(const [index,shot,phase] of [[1,0,'complete'],[4,1,'start']]){
        const scene=page.locator('.studio-record').nth(index).locator('details').filter({has:page.locator('summary').filter({hasText:/^Camera scene$/})});await revealPagedControl(scene.locator(':scope > summary'));await scene.locator(':scope > summary').click();
        await scene.getByRole('checkbox',{name:'Play a camera scene for this objective',exact:true}).check();await scene.getByRole('combobox',{name:'Mission first shot '+(index+1),exact:true}).selectOption({index:shot});await scene.getByRole('combobox',{name:'Mission last shot '+(index+1),exact:true}).selectOption({index:shot});await scene.getByRole('combobox',{name:'Mission scene timing '+(index+1),exact:true}).selectOption(phase);
       }
      }
      if(process.env.SPARK_NATIVE_STORY_ZIP==='1'){
       const panel=page.locator('details.forge-details').filter({has:page.locator('summary').filter({hasText:/^Campaign starting loadout/})});
       const ammo=panel.getByRole('spinbutton',{name:'Primary rounds loaded',exact:true});
       if(!await ammo.isVisible())await panel.locator(':scope > summary').click();
       const before=(await state(campaignId)).project.quickForge.startingProfile;
       const revised={...before,primaryLoaded:before.primaryLoaded===7?8:7};
       const current=async()=>(await state(campaignId)).project.quickForge.startingProfile;
       await ammo.fill(String(revised.primaryLoaded));await ammo.press('Tab');
       await expect.poll(current).toEqual(revised);
       await panel.locator(':scope > summary').click();
       await page.keyboard.press('Control+z');await expect.poll(current).toEqual(before);
       await page.keyboard.press('Control+y');await expect.poll(current).toEqual(revised);
       record.revisedLoadout=revised;
      }
      const old=prepared;await review.getByRole('button',{name:'Prepare mission for native build',exact:true}).click();await expect.poll(mission).toContain('(camera_set gs_cs_001 0)');prepared=await mission();
      await review.getByRole('button',{name:'Prepare mission for native build',exact:true}).focus();await page.keyboard.press('Control+z');await expect.poll(mission).toBe(old);await page.keyboard.press('Control+y');await expect.poll(mission).toBe(prepared);
     }else{await openDrawer(page,'In-game recording');await page.getByRole('checkbox',{name:'Include native engine camera controls in the next MCC build',exact:true}).check();await page.getByRole('combobox',{name:'Engine playback',exact:true}).selectOption('sequence');}
     await save(campaignId);
    }
    const frozen=(await state(campaignId)).project;expect(frozen.studio.missions).toHaveLength(8);expect(frozen.studio.missions[4].conditionVolume).toBe('be_containment');expect(frozen.studio.missions[4].conditionResult.failed).toBe(false);
    await page.screenshot({path:path.join(output,'black-echo-prepared.png')});await close();await start();await chooseTool(page,'Map library');await open(seed.title);expect((await state(campaignId)).project.studio).toEqual(frozen.studio);if(blackEchoStartReview||blackEchoPatrolReview||blackEchoCombatReview)expect((await state(campaignId)).project.quickForge.campaignEncounters).toEqual(frozen.quickForge.campaignEncounters);await expect.poll(mission).toBe(prepared);
    if(blackEchoStoryReview){await chooseTool(page,'Creator Studio');await openMissionBeats(page);await page.getByRole('tab',{name:'Mission director',exact:true}).click();const currentReview=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Native mission build$/})});const intro=currentReview.getByRole('checkbox',{name:'Play saved camera shots as the mission intro',exact:true});if(!await intro.isVisible())await currentReview.locator(':scope > summary').click();if(blackEchoIntroReview)await expect(intro).toBeChecked();else await expect(intro).not.toBeChecked();if(blackEchoSceneReview){const reopened=(await state(campaignId)).project;expect(reopened.studio.missions[1].cinematicCue.phase).toBe('complete');expect(reopened.studio.missions[4].cinematicCue.phase).toBe('start');}}
    if(blackEchoStoryReview){
     record.stage='check reopened story export';
     if(record.revisedLoadout){
      expect(frozen.quickForge.startingProfile).toEqual(record.revisedLoadout);
      expect((await state(campaignId)).project.quickForge.startingProfile).toEqual(record.revisedLoadout);
     }
     record.storyZip=await verifyReopenedCampaignExport(page,frozen.studio,blackEchoIntroReview,blackEchoSceneReview,frozen.quickForge.startingProfile);
     expect(await mission()).toBe(prepared);
     expect((await state(campaignId)).project.studio).toEqual(frozen.studio);
    }
    if(blackEchoCameraReview&&!blackEchoStoryReview){await chooseTool(page,'Machinima');await openDrawer(page,'In-game recording');await expect(page.getByRole('checkbox',{name:'Include native engine camera controls in the next MCC build',exact:true})).toBeChecked();await expect(page.getByRole('combobox',{name:'Engine playback',exact:true})).toHaveValue('sequence');}
    record.stage='native compile';await chooseTool(page,'Level editor');await page.getByRole('button',{name:'Build map',exact:true}).click();
    let build;await expect.poll(async()=>{build=await call('quickforge_build_report',{projectId:campaignId});report.nativeBlackEchoBuild=build;if(build?.jobId)report.failedNativeJobId=build.jobId;return ['validated','failed','blocked'].includes(build?.status);},{timeout:300000,intervals:[1000,2000]}).toBe(true);expect(build.status,JSON.stringify(build.blockers)).toBe('validated');
    record.stage='independent compiled readback';const map=build.build.output,scenario=build.sources.scenarioPath.replaceAll('\\','/'),folder=path.join(output,'black-echo-readback');await fs.mkdir(folder);await run(path.join(invader,'invader-extract.exe'),['-s',scenario+'.scenario','-t',folder,map]);
    const read=async(key,root=folder)=>(await run(path.join(invader,'invader-edit.exe'),['-t',root,'-G',key,scenario+'.scenario'])).stdout.trim();
    expect(await read('type')).toBe('singleplayer');const groups=[];
    if(record.revisedLoadout){
     const data=await run(path.join(invader,'invader-edit.exe'),['-t',folder,...campaignProfileArgs,scenario+'.scenario']);
     record.compiledLoadout=checkCampaignProfile(data.stdout.trim().split(/\r?\n/),record.revisedLoadout);
    }
    for(const [index,[name,actor]] of actors.entries()){
     const prefix='encounters['+index+'].squads[0]';expect(await read('encounters['+index+'].name')).toBe(name);expect(Number(await read(prefix+'.normal_diff_count'))).toBe(blackEchoDifficultyReview?1:2);expect(Number(await read(prefix+'.insane_diff_count'))).toBe(2);
     const actorIndex=Number(await read(prefix+'.actor_type'));expect((await read('actor_palette['+actorIndex+'].reference')).replaceAll('\\','/')).toBe(actor+'.actor_variant');
     const expectedGroup=frozen.quickForge.campaignEncounters[index];if(expectedGroup.combat){const fields=['attacking','attackingSearch','attackingGuard','defending','defendingSearch','defendingGuard'],args=['-t',folder];for(const key of fields)for(let i=0;i<26;i++)args.push('-G',prefix+'.'+key.replace(/[A-Z]/g,c=>'_'+c.toLowerCase())+'.'+String.fromCharCode(97+i));args.push(scenario+'.scenario');const flags=(await run(path.join(invader,'invader-edit.exe'),args)).stdout.trim().split(/\r?\n/).map(Number);expect(flags).toHaveLength(156);fields.forEach((key,k)=>{for(let i=0;i<26;i++)expect(flags[k*26+i]).toBe(Number(expectedGroup.combat.groups[key].includes(String.fromCharCode(97+i))));});const points=[];expect(Number((await run(path.join(invader,'invader-edit.exe'),['-t',folder,'-C','encounters['+index+'].firing_positions',scenario+'.scenario'])).stdout.trim())).toBe(expectedGroup.combat.points.length);for(const[i,p]of expectedGroup.combat.points.entries()){const root='encounters['+index+'].firing_positions['+i+']',position=(await read(root+'.position')).split(',').map(Number),group=await read(root+'.group_index');p.position.forEach((v,a)=>expect(position[a]).toBeCloseTo(v,4));expect(group).toBe(p.group);points.push({position,group});}record.nativeCombat.compiled=points;record.nativeCombat.groupMasks=fields.map(key=>expectedGroup.combat.groups[key].reduce((mask,g)=>mask+(1<<(g.charCodeAt(0)-97)),0));}
     expect(await read(prefix+'.initial_state')).toBe(expectedGroup.behavior?.initialState??'alert');expect(await read(prefix+'.return_state')).toBe(expectedGroup.behavior?.returnState??'alert');const movement=[];if(expectedGroup.patrol){expect(Number(await run(path.join(invader,'invader-edit.exe'),['-t',folder,'-C',prefix+'.move_positions',scenario+'.scenario']).then(v=>v.stdout.trim()))).toBe(expectedGroup.patrol.points.length);for(const [i,p]of expectedGroup.patrol.points.entries()){const root=prefix+'.move_positions['+i+']',position=(await read(root+'.position')).split(',').map(Number),facing=Number(await read(root+'.facing'))*Math.PI/180,wait=(await read(root+'.time')).split(',').map(Number),weight=Number(await read(root+'.weight'));p.position.forEach((v,a)=>expect(position[a]).toBeCloseTo(v,4));expect(Math.abs(Math.atan2(Math.sin(facing-p.facingRadians),Math.cos(facing-p.facingRadians)))).toBeLessThan(.000002);expect(weight).toBeCloseTo(p.weight,4);p.waitSeconds.forEach((v,a)=>expect(wait[a]).toBeCloseTo(v,4));expect(Number(await read(root+'.sequence_id'))).toBe(0);expect([-1,65535]).toContain(Number(await read(root+'.animation')));movement.push({position,facing,wait,weight,sequenceId:0});}if(blackEchoPatrolReview)record.nativePatrol.compiled=movement;}
     const positions=await read(prefix+'.starting_locations[*].position');expect(positions).toBe(await read(prefix+'.starting_locations[*].position',path.join(build.sources.directory,'tags')));const expectedPoses=campaignEncounterStarts(frozen.quickForge.campaignEncounters[index]),compiledPoses=[];for(const [start,expected]of expectedPoses.entries()){const point=prefix+'.starting_locations['+start+']';const position=(await read(point+'.position')).split(',').map(Number),degrees=Number(await read(point+'.facing')),radians=degrees*Math.PI/180;expected.position.forEach((value,axis)=>expect(position[axis]).toBeCloseTo(value,4));expect(Math.abs(Math.atan2(Math.sin(radians-expected.facingRadians),Math.cos(radians-expected.facingRadians)))).toBeLessThan(.000002);compiledPoses.push({position,facingRadians:radians});}groups.push({name,actor,positions,compiledPoses,normalCount:Number(await read(prefix+'.normal_diff_count')),insaneCount:Number(await read(prefix+'.insane_diff_count'))});
    }
    const globals=(await read('globals[*].name')).split(/\r?\n/),scripts=(await read('scripts[*].name')).split(/\r?\n/);for(const name of ['gs_result_2_done','gs_result_2_failed','gs_branch_1_ready','gs_branch_1_inside'])expect(globals).toContain(name);for(const name of ['gs_mission','gs_mission_bootstrap','gs_complete_4','gs_complete_7'])expect(scripts).toContain(name);
    const hud=(await read('hud_messages')).replaceAll('\\','/');await run(path.join(invader,'invader-extract.exe'),['-s',hud,'-t',folder,map]);const names=(await run(path.join(invader,'invader-edit.exe'),['-t',folder,'-G','messages[*].name',hud])).stdout.trim().split(/\r?\n/);for(const name of ['gs_mission_fail_2',...Array.from({length:8},(_,i)=>'gs_mission_obj_'+(i+1))])expect(names).toContain(name);
    if(blackEchoStoryReview){
     // This new campaign has no stock HUD rows. Compare the exported strings
     // with the separately built scenario's extracted HUD, not a second ZIP.
     const tag=await fs.readFile(path.join(folder,nativeTagPath(hud)));
     expect(tag.toString('ascii',36,40)).toBe('hmt ');
     const length=tag.readUInt32BE(64);
     expect(length).toBeGreaterThan(0);expect(length).toBeLessThanOrEqual(65536);
     expect(names).toEqual(record.storyZip.hudNames);
     expect(crypto.createHash('sha256').update(tag.subarray(192,192+length)).digest('hex')).toBe(record.storyZip.hudTextSha256);
     record.storyZip.matchesIndependentHud=true;
    }
    if(blackEchoCameraReview){
     record.stage='independent camera and mission readback';const camera=record.nativeCamera={complete:false,gameplayVerified:false,launchTested:false};
     let meta,metaFile,cameraNames;
     if(blackEchoStoryReview){const {sameCinematicData}=await import('../src/haloScript.ts');if(blackEchoIntroReview)expect(scripts).toContain('gs_cinematic');else expect(scripts).not.toContain('gs_cinematic');if(blackEchoSceneReview)for(const name of ['gs_scene_2','gs_scene_5'])expect(scripts).toContain(name);expect(scripts).not.toContain('gs_record_start');const binding=JSON.parse(prepared.split('\n')[0].slice('; Spark native mission configuration: '.length));expect(binding.cinematicIntro??true).toBe(blackEchoIntroReview);expect(sameCinematicData(binding.cinematic,frozen.studio.shots)).toBe(true);cameraNames=frozen.studio.shots.map((shot,i)=>shot.cameraMarker||'gs_cs_'+String(i+1).padStart(3,'0'));}
     else{
      for(const name of ['gs_record_start','gs_record_stop','gs_mc_initialize','gs_mc_controls','gs_mc_sequence'])expect(scripts).toContain(name);for(const name of ['gs_mc_active','gs_mc_ready','gs_mc_flash'])expect(globals).toContain(name);
      metaFile=path.join(build.sources.directory,'engine-machinima.json');meta=JSON.parse(await fs.readFile(metaFile,'utf8'));expect(meta.sourceMode).toBe('authored');expect(meta.sourceRecoveryToolSha256).toBeNull();expect(meta.projectFingerprint).toBe(build.projectFingerprint);expect(meta.inheritedScripts).toEqual(expect.arrayContaining(['gs_logic_init','gs_mission','gs_mission_bootstrap','gs_complete_4','gs_complete_7']));cameraNames=meta.cameras;
     }
     expect(cameraNames).toHaveLength(2);const points=[];
     for(const [index,shot] of frozen.studio.shots.entries()){
      const prefix='cutscene_camera_points['+index+']';expect(await read(prefix+'.name')).toBe(cameraNames[index]);const position=(await read(prefix+'.position')).split(',').map(Number);shot.cameraPosition.forEach((value,axis)=>expect(position[axis]).toBeCloseTo(value,5));expect(Number(await read(prefix+'.field_of_view'))).toBeCloseTo(shot.fov,4);
      const delta=shot.lookAt.map((value,axis)=>value-shot.cameraPosition[axis]),length=Math.hypot(...delta),expected=[Math.atan2(delta[1],delta[0])*180/Math.PI,Math.asin(delta[2]/length)*180/Math.PI,shot.roll??0],orientation=(await read(prefix+'.orientation')).split(',').map(Number);expected.forEach((value,axis)=>expect(orientation[axis]).toBeCloseTo(value,4));points.push({name:cameraNames[index],position,orientation,fov:shot.fov});
     }
     const workbench=await call('runtime_workbench_report',{runtimeId:'mccSteam',projectId:campaignId});expect(workbench.sourceIssue).toBeNull();expect(await fs.realpath(workbench.workingSource.tagsDirectory)).toBe(await fs.realpath(path.join(build.sources.directory,'tags')));if(meta)expect(meta.scenarioSha256).toBe(await hash(path.join(workbench.workingSource.tagsDirectory,scenario+'.scenario')));
     Object.assign(camera,{complete:true,storyIntro:blackEchoIntroReview,objectiveScenes:blackEchoSceneReview,points,...(meta?{metadataSha256:await hash(metaFile),sourceHashes:meta.recoveredSourceHashes}:{}),verifiedSourceTags:workbench.workingSource.tagsDirectory});
    }
    expect(await hash(report.nativeBuild.build.output)).toBe(report.nativeBuild.build.sha256);const after=(await state(campaignId)).project;expect(after.studio).toEqual(frozen.studio);expect(await mission()).toBe(prepared);await save(campaignId);await page.screenshot({path:path.join(output,'black-echo-built.png')});
    Object.assign(record,{stage:'passed',complete:true,realUi:true,geometryAndAreasSeeded:true,actorGroupsAuthored:true,undoRedo:true,saveRestart:true,missionSourceSha256:crypto.createHash('sha256').update(prepared).digest('hex'),cacheSha256:await hash(map),scenarioSha256:await hash(path.join(folder,scenario+'.scenario')),groups,globals,scripts,hud,names,manualSettlementGates:[4,7],gameplayVerified:false});console.log('BLACK_ECHO_NATIVE',JSON.stringify(record));
   }
   if(terminalReview){
    // Fixture geometry/control placement reuses the verified source baseline.
    // The workflow under test authors/prepares/saves/builds through actual UI.
    const base=(await state(id)).project,created=await call('create_quickforge_project',{title:'Native terminal mission fixture',template:'customBlank',target:'mccSteam'});
    const seed=created.project,doc=seed.quickForge;seed.title='Native terminal mission acceptance';doc.name=seed.title;
    doc.gameMode='campaign';doc.workshop=structuredClone(base.quickForge.workshop);doc.geometry=structuredClone(base.quickForge.geometry);doc.materials=structuredClone(base.quickForge.materials);doc.skyPath=base.quickForge.skyPath;
    doc.spawns=structuredClone(base.quickForge.spawns);doc.startingProfile=structuredClone(base.firefight.nativePlayerProfile);
    const placementId=crypto.randomUUID();doc.placements=[{id:placementId,name:'Mission terminal',tagClass:'ctrl',tagPath:controlTag,position:[0,0,.1],rotation:[0,0,0],team:0,respawnSeconds:0,visible:true,locked:false}];
    doc.logic={schemaVersion:1,triggers:[],devices:[{placementId,nativeName:'mission_terminal',initialPosition:0,powered:true}],rules:[]};
    const seedPath=path.join(output,'terminal-campaign.gsproject');await fs.writeFile(seedPath,JSON.stringify(seed),{flag:'wx'});
    const [candidate]=await call('import_paths',{paths:[seedPath]});const campaignId=candidate.project.id,campaignTitle=candidate.project.title;
    await page.reload();await chooseTool(page,'Map library');await open(campaignTitle);await chooseTool(page,'Creator Studio');await openMissionBeats(page);
    const add=page.getByRole('button',{name:'Add beat',exact:true,includeHidden:true});await revealPagedControl(add);await add.click();
    const beat=page.locator('.studio-record').first();await beat.getByRole('textbox',{name:'Title',exact:true}).fill('Restore communications');
    await beat.getByRole('combobox',{name:/^Mission trigger \d+$/,exact:true}).selectOption('deviceActivated');
    await beat.getByRole('combobox',{name:'Mission terminal 1',exact:true}).selectOption('mission_terminal');
    const review=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Native mission build$/})});await revealPagedControl(review.locator(':scope > summary'));await review.locator(':scope > summary').click();
    await review.getByRole('combobox',{name:'Native mission activation',exact:true}).selectOption('startup');
    await review.getByRole('button',{name:'Prepare mission for native build',exact:true}).click();
    const mission=async()=>(await state(campaignId)).project.quickForge.logic.handwrittenSources?.find(source=>source.filename==='gs_mission.hsc')?.content;
    await expect.poll(mission).toContain('(device_get_position mission_terminal)');const prepared=await mission();
    await page.keyboard.press('Control+z');await expect.poll(mission).toBeUndefined();await page.keyboard.press('Control+y');await expect.poll(mission).toBe(prepared);await save(campaignId);
    await close();await start();await chooseTool(page,'Map library');await open(campaignTitle);await expect.poll(mission).toBe(prepared);
    await chooseTool(page,'Creator Studio');await openMissionBeats(page);const select=page.getByRole('button',{name:'Select objective terminal in Level Editor',exact:true,includeHidden:true});await revealPagedControl(select);await select.click();
    await expect(page.getByRole('button',{name:'Build map',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Build map',exact:true}).click();
    let build;await expect.poll(async()=>{build=await call('quickforge_build_report',{projectId:campaignId});report.nativeTerminalBuild=build;if(build&&['failed','blocked'].includes(build.status))throw Error('Terminal campaign native build rejected: '+JSON.stringify(build.blockers));return build?.status;},{timeout:300000,intervals:[1000,2000]}).toBe('validated');
    const compiledMap=build.build.output,scenarioPath=build.sources.scenarioPath,folder=path.join(output,'terminal-independent-readback');await fs.mkdir(folder);
    const cacheHash=await hash(compiledMap);expect(cacheHash).toBe(build.build.sha256);
    await run(path.join(invader,'invader-extract.exe'),['-s',scenarioPath+'.scenario','-t',folder,compiledMap]);
    const read=async(key,flag='-G')=>(await run(path.join(invader,'invader-edit.exe'),['-t',folder,flag,key,scenarioPath+'.scenario'])).stdout.trim();
    expect(await read('type')).toBe('singleplayer');expect(Number(await read('controls','-C'))).toBe(1);
    expect(await read('object_names[0].name')).toBe('mission_terminal');expect(await read('controls[0].name')).toBe('0');
    const palette=Number(await read('controls[0].type'));expect(Number.isInteger(palette)&&palette>=0).toBe(true);
    expect((await read('control_palette['+palette+'].name')).replaceAll('\\','/')).toBe(controlTag+'.device_control');
    const count=Number(await read('scripts','-C')),scriptNames=[];for(let i=0;i<count;i++)scriptNames.push(await read('scripts['+i+'].name'));
    expect(scriptNames).toContain('gs_mission');expect(scriptNames).toContain('gs_mission_bootstrap');
    const afterBuild=await state(campaignId),validatedAfterBuild=await call('quickforge_validate',{document:afterBuild.project.quickForge});
    const expectedSource=build.sourceDocumentSha256??build.sources.sourceSha256;
    report.terminalSourceAfterBuild={dirty:afterBuild.history.head.dirty,expectedSource,actualSource:validatedAfterBuild.sourceSha256,history:afterBuild.project.history.slice(-5).map(entry=>entry.description)};
    console.log('TERMINAL_SOURCE_AFTER_BUILD',JSON.stringify(report.terminalSourceAfterBuild));
    expect(validatedAfterBuild.sourceSha256,'Compilation must not silently change the authored document').toBe(expectedSource);
    await save(campaignId);expect(await mission()).toBe(prepared);
    expect((await call('quickforge_validate',{document:(await state(campaignId)).project.quickForge})).sourceSha256).toBe(expectedSource);
    await page.screenshot({path:path.join(output,'terminal-built.png')});
    report.nativeTerminalMission={scope:'Owned fixture placement; actual mission objective selection/preparation/Undo/Redo/Save/full restart/native build/independent readback',realUi:true,placementSeeded:true,sourceRestart:true,sourceSha256:crypto.createHash('sha256').update(prepared).digest('hex'),cacheSha256:cacheHash,scenarioSha256:await hash(path.join(folder,scenarioPath+'.scenario')),controlPath:controlTag,controlCount:1,scriptNames,gameplayVerified:false};
   }
   if(process.env.SPARK_FIREFIGHT_ENCOUNTER_REVIEW==='1'){
    await page.evaluate(()=>{window.__sparkEncounterClicks=[];window.addEventListener('click',event=>{
      const control=event.target instanceof Element?event.target.closest('button,summary,a'):null;
      window.__sparkEncounterClicks.push({target:control?.getAttribute('aria-label')??control?.textContent?.trim().slice(0,100),
        workspace:document.querySelector('[aria-label="Current workspace"]')?.textContent});
      if(window.__sparkEncounterClicks.length>32)window.__sparkEncounterClicks.shift();
    },true);});
    // Exercise the existing native source UI on a real authored singleplayer
    // parent. Only read state through IPC; preview/accept/restore/build are clicks.
    await chooseTool(page,'Tag editor');
    const panel=page.locator('.native-tag-operations');await panel.locator('> summary').click();
    await expect(panel.locator('.native-encounter-authoring')).toBeVisible();
    await panel.locator('.native-encounter-authoring > summary').click();
    const context=()=>call('native_tag_context',{projectId:id,reviewMission:true});
    const baseline=await context();expect(baseline.canAppendEncounter).toBe(true);
    await panel.getByRole('textbox',{name:'Native encounter name',exact:true}).fill('gs_native_review');
    await panel.getByRole('combobox',{name:'Native encounter actor',exact:true}).selectOption('characters/grunt/grunt minor plasma pistol');
    await panel.getByRole('spinbutton',{name:'Native squad actor count',exact:true}).fill('2');
    for(const [axis,value] of [['X','2'],['Y','-2'],['Z','0.1']])await panel.getByRole('spinbutton',{name:'Native actor '+axis,exact:true}).fill(value);
    await panel.getByRole('button',{name:'Preview encounter append',exact:true}).click();
    const accept=()=>panel.getByRole('button',{name:'Accept as new source revision',exact:true});
    await expect(accept()).toBeEnabled();await accept().click();
    await expect.poll(async()=>(await context()).scenarioStartSquads.some(row=>row.encounterName==='gs_native_review'),{timeout:180000,intervals:[1000,2000]}).toBe(true);
    const appended=await context(),squad=appended.scenarioStartSquads.find(row=>row.encounterName==='gs_native_review');
    expect(squad.starts).toHaveLength(2);
    expect(squad.starts.map(start=>start.actorVariantPath)).toEqual(Array(2).fill('characters/grunt/grunt minor plasma pistol'));
    // Manually appended groups retain a source recipe. Direct start/count
    // edits must remain blocked until that recipe can be reconciled; this is
    // not an original-campaign coordinate-edit acceptance fixture.
    await panel.locator('.native-ai-starts > summary').click();
    await panel.getByRole('combobox',{name:'AI starting-position squad',exact:true}).selectOption(squad.encounter+':'+squad.squad);
    await expect(panel.getByRole('spinbutton',{name:'AI start X',exact:true})).toBeDisabled();
    await expect(panel.getByRole('button',{name:'Show handles in Level Editor',exact:true})).toBeDisabled();
    await panel.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();
    await expect.poll(async()=>(await context()).tagSha256,{timeout:180000,intervals:[1000,2000]}).toBe(baseline.tagSha256);
    await expect(accept()).toBeEnabled();await accept().click();
    await expect.poll(async()=>(await context()).tagSha256,{timeout:180000,intervals:[1000,2000]}).toBe(appended.tagSha256);
    const selected=await context();await save(id);await close();await start();await chooseTool(page,'Map library');await open(title);
    const restarted=await context();expect(restarted.tagSha256).toBe(selected.tagSha256);expect(restarted.scenarioStartSquads).toEqual(selected.scenarioStartSquads);
    const previousBuilds=(await call('open_project',{id})).project.builds.map(build=>build.id);
    await openStudioMenu(page);const activeRuntime=page.getByRole('combobox',{name:'Active Halo runtime',exact:true,includeHidden:true});await revealPagedControl(activeRuntime);await activeRuntime.selectOption('mccSteam');await page.keyboard.press('Escape');
    const dock=page.locator('.runtime-dock');await dock.getByRole('button',{name:'Runtime and tool details',exact:true}).click();
    await page.getByRole('button',{name:'Build working tag edits',exact:true}).click();
    let changed;await expect.poll(async()=>{changed=(await call('open_project',{id})).project.builds.find(build=>!previousBuilds.includes(build.id));if(changed?.status==='failed')throw Error('Encounter native build failed: '+JSON.stringify(changed));return changed?.status;},{timeout:300000,intervals:[1000,2000]}).toBe('validated');
    const folder=path.join(output,'encounter-independent-readback');await fs.mkdir(folder);
    await run(path.join(invader,'invader-extract.exe'),['-s',scenario+'.scenario','-t',folder,changed.output]);
    const query=async key=>(await run(path.join(invader,'invader-edit.exe'),['-t',folder,'-G',key,scenario+'.scenario'])).stdout.trim();
    const prefix='encounters['+squad.encounter+'].squads['+squad.squad+']';
    expect(Number(await query(prefix+'.normal_diff_count'))).toBe(2);expect(Number(await query(prefix+'.insane_diff_count'))).toBe(2);
    const compiledPosition=(await query(prefix+'.starting_locations[0].position')).split(',').map(Number);
    selected.scenarioStartSquads.find(row=>row.encounterName==='gs_native_review').starts[0].position.forEach((value,index)=>expect(compiledPosition[index]).toBeCloseTo(value,5));
    expect(await hash(map)).toBe(compiled.build.sha256); // previous-good cache remains untouched
    report.nativeEncounterReview={scope:'manual encounter append, recovery, source persistence, native build and independent readback',realUi:true,sourceRestore:true,sourceRestart:true,recipeGuardPreserved:true,originalCoordinateWorkflow:'not exercised; manually appended recipes require reconciliation',sourceTagSha256:selected.tagSha256,cacheSha256:await hash(changed.output),compiledPosition,normalCount:2,insaneCount:2,gameplayVerified:false};
   }
   if(process.env.SPARK_FIREFIGHT_GAME_REVIEW==='1'){
    await chooseTool(page,'Level editor');await openStudioMenu(page);
    const runtime=page.getByRole('combobox',{name:'Active Halo runtime',exact:true,includeHidden:true});await revealPagedControl(runtime);await runtime.selectOption('mccSteam');await page.keyboard.press('Escape');
    const testScene=page.locator('.runtime-dock').getByRole('button',{name:/^Test Scene/});await expect(testScene).toContainText('Ready');await testScene.click();
    const dialog=page.getByRole('dialog',{name:'Open Standalone scene test',exact:true});await expect(dialog).toBeVisible();
    const tagsPath=(await dialog.locator('dt').filter({hasText:/^Working tags$/}).locator('+dd').innerText()).trim();
    const realTags=(await fs.realpath(tagsPath)).toLowerCase(),realRoot=(await fs.realpath(context.directory)).toLowerCase();
    expect(realTags.startsWith(realRoot+path.sep)).toBe(true);
    await dialog.getByRole('checkbox').check();await dialog.getByRole('button',{name:'Open tool',exact:true}).click();
    let game;await expect.poll(async()=>{game=(await call('runtime_tool_processes')).find(p=>p.projectId===id&&p.actionId==='testScene');return !!game;}).toBe(true);
    report.nativeGame={projectId:id,processId:game.processId,executable:game.executable,executableSha256:game.executableSha256,tagsDirectory:game.tagsDirectory,startedAt:new Date().toISOString(),gameLoaded:null,gameplayVerified:false};
    console.log('FIREFIGHT_NATIVE_GAME_REVIEW',JSON.stringify(report.nativeGame));
    const reviewSeconds=Number(process.env.SPARK_FIREFIGHT_REVIEW_SECONDS??180);
    if(!Number.isSafeInteger(reviewSeconds)||reviewSeconds<10||reviewSeconds>900)throw Error('Native review requires a bounded10-900second window');
    report.nativeGame.reviewSeconds=reviewSeconds;
    try{await expect.poll(async()=>{game=(await call('runtime_tool_processes')).find(p=>p.processId===report.nativeGame.processId);return game?.status;},{timeout:reviewSeconds*1000,intervals:[1000,2000]}).not.toBe('running');}
    finally{
     report.nativeGame.status=game?.status??'unknown';report.nativeGame.exitCode=game?.exitCode??null;report.nativeGame.diagnostics=[];
     for(const name of ['debug.txt','reports/debug.txt','exception.txt','reports/exception.txt']){
      const file=path.join(path.dirname(tagsPath),name),info=await fs.lstat(file).catch(()=>null);
      if(info?.isFile()&&!info.isSymbolicLink()&&info.size<4*1024**2){const bytes=await fs.readFile(file);report.nativeGame.diagnostics.push({file:name,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),tail:bytes.subarray(-65536).toString('utf8')});}
     }
    }
    expect(report.nativeGame.exitCode).toBe(0);
   }
   expect(report.errors).toEqual([]);await close();
   if(sourceShader){
    activeLibrary=library;await start();
    const original=(await call('open_project',{id:donorId})).project;
    expect(original.quickForge).toEqual(donorSource);
    const binding=original.nativeAssetImports.find(b=>b.receiptSha256===report.recovery.receipt);
    expect(await hash(path.join(library,'asset-imports',donorId,binding.id,'import.json'))).toBe(report.recovery.receipt);
    expect(await hash(sourceMap)).toBe(report.recovery.mapSha256);
    expect(report.errors).toEqual([]);await close();
    report.roomTransfer.sourceUnchanged=true;
    report.recovery.originalVerified=true;
   }
   }catch(error){
    report.error=String(error);report.stack=error.stack;
    // Capture while the owned app is alive; shutdown below closes its IPC.
    const failedJob=report.failedNativeJobId??report.nativeTerminalBuild?.jobId??report.nativeBuild?.jobId;
    if(call&&failedJob){const boot=await call("bootstrap").catch(()=>null);report.nativeCompilerEvents=boot?.logs?.filter(row=>row.jobId===failedJob).slice(-300);}
    report.nativeInputTrace=await page?.evaluate(()=>window.__sparkEncounterClicks??[]).catch(()=>[]);
    report.nativePanelDiagnostic=await page?.locator('.native-tag-operations').innerText().then(text=>text.slice(-16384),()=>null);
    await page?.screenshot({path:path.join(output,'firefight-failure.png')}).catch(()=>{});
    throw error;
   }finally{
    // Close the owned app BEFORE the source/storage callbacks unwind. Its
    // normal window shutdown releases the exact Standalone child and alias.
    // Killing only the app here would orphan its game and leave active writers
    // behind while the parent attempts to dispose the native tag workspace.
    if(child&&child.exitCode===null&&child.signalCode===null){
     try{await close();report.shutdown={normal:true,ownedPreviewClosedWithApp:true};}
     catch(error){report.shutdown={normal:false,error:String(error),ownedProcessTreeStopped:true};await stopQaProcess(child);child=null;}
    }
    if(report.nativeGame){
     const reports=path.join(path.dirname(report.nativeGame.tagsDirectory),'reports');
     const dirs=await fs.readdir(reports,{withFileTypes:true}).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
     if(dirs.length>128)throw Error('Native report directory exceeds its diagnostic bound');
     for(const dir of dirs.filter(row=>row.isDirectory()&&!row.isSymbolicLink()&&/^reports_[0-9]{2}$/.test(row.name))){
      const file=path.join(reports,dir.name,'debug_primary.txt'),info=await fs.lstat(file).catch(()=>null);
      if(info?.isFile()&&!info.isSymbolicLink()&&info.size<4*1024**2){const bytes=await fs.readFile(file);(report.nativeGame.diagnostics??=[]).push({file:'reports/'+dir.name+'/debug_primary.txt',bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),tail:bytes.subarray(-65536).toString('utf8')});}
     }
    }
    await browser?.close().catch(()=>{});browser=null;
   }
  };
 if(ceMissionReview){
  const tags=path.resolve(process.env.SPARK_NATIVE_CE_MISSION_TAGS??'');if(!process.env.SPARK_NATIVE_CE_MISSION_TAGS)throw Error('Prepared CE tags required');await assertQaOutputPath(tags,{reservationBytes:0});
  const globals=await fs.lstat(path.join(tags,'globals','globals.globals')).catch(()=>null);if(!globals?.isFile()||globals.isSymbolicLink())throw Error('Prepared CE source requires its matching globals/globals.globals. Singleplayer cache extraction skips it by default; explicitly review and extract it with Invader --non-mp-globals. No source was replaced.');
  report.sourcePreparation={scope:'Reuse prepared matching CE tags; no SDK copy/extraction, no game launch'};
  const run=async(binary,args)=>{const result=await new Promise((resolve,reject)=>{const process=execFile(binary,args,{windowsHide:true,maxBuffer:4*1024**2,timeout:120000},(error,stdout,stderr)=>error?reject(Object.assign(error,{stdout,stderr})):resolve({stdout,stderr}));context.trackProcess(process).catch(reject);});return result;};
  const source=process.env.SPARK_NATIVE_CE_MISSION_SOURCE;if(!source)throw Error('Select an owned native CE mission cache');
  const nativePath=(await run(path.join(invader,'invader-info.exe'),['-T','scenario_path',path.resolve(source)])).stdout.trim();
  ceScenario=nativeTagPath(nativePath+'.scenario').replace(/[.]scenario$/,'');
  report.sourcePreparation.scenarioPath=ceScenario;
  const scenarioTag=await assertQaOutputPath(path.join(tags,ceScenario+'.scenario'),{reservationBytes:0}),scenarioInfo=await fs.lstat(scenarioTag);
  if(!scenarioInfo.isFile()||scenarioInfo.isSymbolicLink())throw Error('Prepared tags do not contain the exact imported native scenario');
  if((ceCameraReview||ceCinematicReview)&&!process.env.SPARK_NATIVE_CE_MISSION_RESUME){const scenario=ceScenario+'.scenario',file=path.join(tags,scenario),beforeSha256=await hash(file),count=Number((await run(path.join(invader,'invader-edit.exe'),['-t',tags,'-C','cutscene_camera_points',scenario])).stdout.trim());if(count>510)throw Error('No safe camera fixture slots');const args=['-t',tags,'-I','cutscene_camera_points','2','end'];for(const [i,name]of ['gs_camera_fixture_a','gs_camera_fixture_b'].entries())for(const [field,value]of [['name',name],['position','58.84561,-89.47212,2.5'],['orientation','0.7853982,-0.1,0.2'],['field_of_view',String(70*Math.PI/180)]])args.push('-S','cutscene_camera_points['+(count+i)+'].'+field,value);args.push(scenario);await run(path.join(invader,'invader-edit.exe'),args);report.sourcePreparation.cameraFixture={beforeSha256,afterSha256:await hash(file),firstIndex:count};}
  if(ceCommandReview&&!process.env.SPARK_NATIVE_CE_MISSION_RESUME){const scenario=ceScenario+'.scenario',file=path.join(tags,scenario);const beforeSha256=await hash(file),count=Number((await run(path.join(invader,'invader-edit.exe'),['-t',tags,'-C','command_lists',scenario])).stdout.trim());if(count>254)throw Error('No safe fixture command slots');await run(path.join(invader,'invader-edit.exe'),['-t',tags,'-I','command_lists','2','end','-S','command_lists['+count+'].name','gs_command_fixture_a','-S','command_lists['+(count+1)+'].name','gs_command_fixture_b',scenario]);if(ceCommandContentReview){const prefix='command_lists['+(count+1)+']';await run(path.join(invader,'invader-edit.exe'),['-t',tags,'-I',prefix+'.commands','2','end','-I',prefix+'.points','2','end','-S',prefix+'.commands[1].atom_type','loop','-S',prefix+'.commands[1].command','0','-S',prefix+'.points[0].position','58.845612,-89.472122,0.078429','-S',prefix+'.points[1].position','59.845612,-89.472122,0.078429',scenario]);}report.sourcePreparation.commandListFixture={beforeSha256,afterSha256:await hash(file),firstIndex:count,emptyLists:!ceCommandContentReview,gameplayVerified:false};}
  await exercise({root:fixtureRoot,tags,run});
 }
 else if(airliftReview){
  const tags=await assertQaOutputPath(path.join(output,'..','tags'),{reservationBytes:0});
  await exercise({root:fixtureRoot,tags});
 }
 else if(saveOnly)await exercise({root:fixtureRoot,tags:null});
 else await nativeStandaloneBaseline({context:{...context,directory:fixtureRoot},archive,kit,invader,report:report.sourcePreparation,prepareOnly:true,
  additionalRoots:['characters/grunt/grunt minor plasma pistol.actor_variant','ui/ui_tags_loaded_solo_scenario_type.tag_collection',...(wavePickup?['weapons/shotgun/shotgun.weapon']:[]),...(terminalReview?[controlTag+'.device_control']:[]),...(blackEchoReview?[marineTag+'.actor_variant',floodTag+'.actor_variant']:[])],onPrepared:exercise});
 report.complete=true;
});}catch(error){report.error=String(error);report.stack=error.stack;if(call){const boot=await call('bootstrap').catch(()=>null);report.failedSaveDocuments=boot?.entries?.map(entry=>({id:entry.id,title:entry.title}));}
 const failedJob=report.failedNativeJobId??report.nativeTerminalBuild?.jobId??report.nativeBuild?.jobId;
 if(call&&failedJob&&!report.nativeCompilerEvents){const boot=await call('bootstrap').catch(()=>null);report.nativeCompilerEvents=boot?.logs?.filter(row=>row.jobId===failedJob).slice(-300);}
 await page?.screenshot({path:path.join(output,'firefight-failure.png')}).catch(()=>{});throw error;}
finally{if(child&&child.exitCode===null&&child.signalCode===null){await stopQaProcess(child);}await browser?.close().catch(()=>{});await fs.writeFile(path.join(output,'acceptance.json'),JSON.stringify(report,null,2));}
