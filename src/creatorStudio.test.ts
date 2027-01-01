import {CampaignLoadout} from './components/NativePlayerProfileEditor';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {NativeTagContext} from './nativeOperations';
import {addClearObjective,replaceClearGroup,releasedCampaignGroup,unassignedCampaignSpawns,inspectScenarioBindings,missionFightConflict} from './scenarioBindings';
import {historyReducer,initialHistory} from './editor';
import type {Project} from './types';
import {disconnectObjectiveEvent,connectObjectiveEvent,objectiveEvent,detachEmptyCampaignMission,refreshPreparedObjectives,missionCallbackUsers,assignCampaignGroup,prepareCampaignBuild,prepareCampaignPlay,addCampaignArrival,reorderCampaignMission,applyNativeCampaignMission,attachNativeCampaignMission,reviewNativeCampaignMission,reviewRecoveredCampaignMission,recoveredCampaignMission,composeRecoveredCampaignMission,readRecoveredMissionSource,sameMissionData,exportHaloCeMission,nativeMissionBinding,validateRegionalMission} from './haloScript';
import {defaultNativePlayerProfile} from './firefight';
import { describe, expect, it } from 'vitest';
import regionalRepair from '../docs/fixtures/megaworld-infinity-regional-repair.json';

it('resolves campaign event references against the current placements and refuses ambiguous names',()=>{
 const source={gameMode:'campaign',placements:[{id:'door',tagClass:'mach'},{id:'hog',tagClass:'vehi',nativeName:'ride'}],
  logic:{devices:[{placementId:'door',nativeName:'gate'}],triggers:[]}} as unknown as NonNullable<Project['quickForge']>;
 const events={filename:'gs_logic.hsc',generatedOnly:true as const,content:'',warnings:[],
  dependencies:['device:gate','vehicle:ride','device:gs_obj_123456789abc','vehicle:missing','hud_message:orders'],
  hudMessages:[{name:'orders',text:'Board the vehicle'}]};
 const statuses=()=>Object.fromEntries(inspectScenarioBindings([events],null,source).map(r=>[r.dependency,r.status]));
 expect(statuses()).toMatchObject({'device:gate':'presentInAuthoringSource','vehicle:ride':'presentInAuthoringSource',
  'device:gs_obj_123456789abc':'notInspectable','vehicle:missing':'absentInAuthoringSource','hud_message:orders':'presentInAuthoringSource'});
 source.placements.push({...source.placements[1],id:'second',nativeName:'RIDE'});
 source.placements.shift();
 expect(statuses()).toMatchObject({'device:gate':'absentInAuthoringSource','vehicle:ride':'absentInAuthoringSource'});
});

it('prevents duplicate fight ownership across mission steps and squad sequences',async()=>{
  const beat={id:'hold',title:'Hold the gate',objective:'Defend',trigger:'encounterCleared' as const,encounterName:'reserve/source_squad'};
  expect(missionFightConflict([beat],['scouts','RESERVE'])).toContain('Hold the gate');
  expect(missionFightConflict([{...beat,trigger:'escort'}],['reserve'])).toContain('reserve/source_squad');
  expect(missionFightConflict([{...beat,trigger:'manual'}],['reserve'])).toBe('');
  expect(missionFightConflict([beat],['reserve_2'])).toBe('');
  const scene={...beat,trigger:'timer' as const,cinematicCue:{firstShotId:'one',lastShotId:'one',phase:'start' as const,actor:{encounter:'guide',graph:'characters/grunt/grunt',clip:'stand pistol idle%0'}}};
  expect(missionFightConflict([scene],['GUIDE'])).toContain('active at startup');
  expect(missionFightConflict([scene],['guards'])).toBe('');
  expect(missionFightConflict([scene],['guide'],false)).toBe('');
  const {CampaignFightSetup}=await import('./components/LogicEvents');
  const doc={gameMode:'campaign',campaignEncounters:[]} as unknown as NonNullable<Project['quickForge']>;
  const html=renderToStaticMarkup(createElement(CampaignFightSetup,{doc,missions:[beat],standalone:true,commit:()=>{}}));
  expect(html).toContain('Build a combat objective');
});

it('transfers a campaign spawn to one HUD objective and preserves actor settings',()=>{
  const group={name:'bridge_guards',position:[0,0,0] as [number,number,number],actorPath:'characters/guard',startActive:true,count:2,spawner:{group:'bridge',health:80}};
  const doc={gameMode:'campaign',campaignEncounters:[group]} as unknown as NonNullable<Project['quickForge']>;
  const [draft]=addMissionStep([],'rescue','escort');
  const rescue={...draft,triggerRef:'landing',minimumSurvivors:2};
  const assigned=replaceClearGroup(doc,[rescue],'rescue','BRIDGE_GUARDS');
  expect(assigned.missions[0]).toEqual({...rescue,encounterName:group.name});
  expect(assigned.quickForge.campaignEncounters[0]).toEqual({...group,startActive:false});
  expect(()=>replaceClearGroup(doc,[{...rescue,minimumSurvivors:3}],'rescue',group.name)).toThrow(/survivor minimum/);
  const [clear]=addMissionStep([],'clear','encounterCleared');
  expect(replaceClearGroup(doc,[clear],'clear',group.name).missions[0]).toEqual({...clear,encounterName:group.name});
  const areas={...doc,logic:{triggers:[{name:'Landing pad',nativeName:'landing'}]}} as typeof doc;
  const escorted=addClearObjective(areas,[],group.name,'escort','LANDING');
  expect(escorted.missions[0]).toMatchObject({trigger:'escort',triggerRef:'landing',encounterName:group.name,
    escortRequiresPlayer:true,minimumSurvivors:1,hudText:'Lead bridge guards to Landing pad.'});
  expect(escorted.quickForge.campaignEncounters[0]).toEqual({...group,startActive:false});
  const switched=replaceClearGroup({...escorted.quickForge,campaignEncounters:[...escorted.quickForge.campaignEncounters,{...group,name:'relay_team'}]},
    [{...escorted.missions[0],objective:'Protect the medics.'}],'escort','relay_team');
  expect(switched.missions[0]).toMatchObject({title:'Escort relay_team',objective:'Protect the medics.',
    hudText:'Lead relay team to Landing pad.',triggerRef:'landing',encounterName:'relay_team'});
  expect(()=>addClearObjective(doc,[],group.name,'escort','missing')).toThrow(/mission area/);
  expect(()=>addClearObjective(areas,escorted.missions,group.name,'again','landing')).toThrow(/already spawns/);
  const next=addClearObjective(doc,[],group.name,'clear');
  expect(next.missions[0]).toMatchObject({trigger:'encounterCleared',encounterName:group.name,hudObjective:true,hudText:'Defeat bridge guards.'});
  expect(next.quickForge.campaignEncounters[0]).toEqual({...group,startActive:false});
  expect(group.startActive).toBe(true);
  const replacement={...group,name:'tower_guards',spawner:{group:'tower',health:80}};
  const source={...next.quickForge,campaignEncounters:[...next.quickForge.campaignEncounters,replacement]};
  const ending={...next.missions[0],id:'end',trigger:'manual' as const,encounterName:'',completeMission:true};
  const revised=replaceClearGroup(source,[{...next.missions[0],hudText:'Hold the line'},ending],'clear',replacement.name);
  expect(revised.missions[0]).toMatchObject({id:'clear',title:'Clear tower guards',objective:'Defeat tower guards.',hudText:'Hold the line',encounterName:replacement.name});
  expect(revised.missions[1]).toBe(ending);
  expect(unassignedCampaignSpawns(revised.quickForge,revised.missions)).toEqual(next.quickForge.campaignEncounters);
  expect(revised.quickForge.campaignEncounters[1].startActive).toBe(false);
  expect(replacement.startActive).toBe(true);
  expect(()=>replaceClearGroup(source,[...next.missions,{...next.missions[0],id:'other',encounterName:replacement.name}],'clear',replacement.name)).toThrow(/already spawns/);
  const wave={...next.missions[0],id:'again',title:'Reinforcements 2 · bridge guards'};
  const series=[next.missions[0],wave];
  expect(releasedCampaignGroup(source,series,'again')).toBeUndefined();
  const moved=replaceClearGroup(source,series,'again',replacement.name);
  expect(moved.missions[0]).toBe(series[0]);
  expect(moved.missions[1]).toMatchObject({title:'Reinforcements 2 · tower guards',hudText:'Defeat tower guards.'});
  expect(replaceClearGroup(source,series,'again',group.name).missions).toEqual(series);
  expect(()=>replaceClearGroup(source,[{...series[0],squadNumber:1},wave],'again',group.name)).toThrow(/already spawns/);
  expect(unassignedCampaignSpawns(next.quickForge,next.missions)).toEqual([]);
  const inactive=next.quickForge.campaignEncounters[0];
  expect(releasedCampaignGroup(next.quickForge,next.missions,'clear')).toBe(inactive);
  expect(unassignedCampaignSpawns(next.quickForge,[])).toEqual([inactive]);
  expect(releasedCampaignGroup(next.quickForge,[...next.missions,{...next.missions[0],id:'other'}],'clear')).toBeUndefined();
  const sequence={...next.quickForge,logic:{rules:[{enabled:true,actions:[
    {kind:'timedEncounter',encounterName:'scouts',additionalGroups:['bridge_guards'],seconds:60}]}]}} as unknown as typeof doc;
  expect(releasedCampaignGroup(sequence,next.missions,'clear')).toBeUndefined();
  sequence.logic!.rules[0].enabled=false;
  expect(releasedCampaignGroup(sequence,next.missions,'clear')).toBe(inactive);
  expect(releasedCampaignGroup(doc,next.missions,'clear')).toBeUndefined();
  expect(()=>addClearObjective(doc,next.missions,group.name,'again')).toThrow(/already spawns/);
  const timed=structuredClone(doc);
  timed.campaignEncounters![0].spawner!.respawnSeconds=10;
  expect(()=>addClearObjective(timed,[],group.name,'clear')).toThrow(/respawning/);
  expect(timed.campaignEncounters![0].spawner!.respawnSeconds).toBe(10);
});

it('offers squad settings in Mission Director without duplicating placement controls',async()=>{
  const {default:CampaignEncounters}=await import('./components/CampaignEncounters');
  const encounter={name:'guard',actorPath:'characters/guard',startActive:true,count:2,position:[0,0,0],
    spawner:{group:'team',health:80,minimum:1,respawnSeconds:30}};
  const project={id:'mission',quickForge:{gameMode:'campaign',placements:[],campaignEncounters:[encounter]}} as unknown as Project;
  const html=renderToStaticMarkup(createElement(CampaignEncounters,{project,kitTarget:'tags',edit:()=>true,onClearObjective:()=>{}}));
  expect(html).toContain('Add clear objective');
  for(const field of ['Enemy type','Spawn weapon','Squad faction','Spawn health','Respawn time','Minimum enemies','Campaign starting position count'])
    expect(html.split('aria-label="'+field+'"')).toHaveLength(2);
  expect(html.split('Create actors when the map starts')).toHaveLength(2);
  expect(html).toContain('Load kit enemies &amp; weapons');
  expect(html).toContain('Add enemy type to squad');
  expect(html).not.toContain('Place squad copy');
  expect(html).not.toContain('Place another start');
});
import { validCampaignLevel, type MissionBeat } from './creatorStudio';

it('keeps CE resource filenames out of linked missions without changing MCC names',()=>{
  for(const name of ['loc','sounds','bitmaps']){
    expect(validCampaignLevel(name,609)).toBe(false);
    expect(validCampaignLevel(name,13)).toBe(true);
  }
  expect(validCampaignLevel('sounds_2',609)).toBe(true);
  expect(validCampaignLevel('../sounds_2',609)).toBe(false);
});
import { campaignRetryCheckpoints, missionTriggerChange, addMissionStep, extractionTerminalReview, connectBlackEchoObjectives, addBlackEchoDraft, blackEchoMission, defaultBlackEchoOptions, emptyCreatorStudio, exportHaloCeServerInit, exportStudioEvidence, validateCreatorStudio, missionSoundProblems, copySceneEffects, missionCinematicShots, missionCameraUsers, moveMissionObjective } from './creatorStudio';

describe('Project-integrated Creator Studio', () => {
  it('counts continuous occupancy for timed area objectives and resets broken holds',()=>{
    const studio=emptyCreatorStudio();
    const [step]=addMissionStep([],'hold','triggerVolume');
    const solo={...step,triggerRef:'pad',areaRule:'hold' as const,timerSeconds:1};
    const all={...solo,id:'all',areaRule:'holdAll' as const,timerSeconds:600};
    studio.missions=[solo,all];
    const body=exportHaloCeMission(studio).content;
    expect(body).toContain('(set gs_hold_1 (if (volume_test_objects pad (players)) (+ gs_hold_1 1) 0)) (> gs_hold_1 30)');
    expect(body).toContain('(set gs_hold_2 (if (and (> (list_count (players)) 0) (volume_test_objects_all pad (players))) (+ gs_hold_2 1) 0)) (> gs_hold_2 18000)');
    expect({...solo,...missionTriggerChange(solo,'timer')}).toMatchObject({timerSeconds:5,areaRule:undefined});
    for(const timerSeconds of [0,-1,2.5,601,undefined])
      expect(()=>exportHaloCeMission({...studio,missions:[{...solo,timerSeconds}]})).toThrow(/hold time/);
  });

  it('arms area evacuation on entry and requires a nonempty player list for regrouping and exit',()=>{
    const studio=emptyCreatorStudio();
    const [step]=addMissionStep([],'rally','triggerVolume');
    const rally={...step,triggerRef:'rally',areaRule:'all' as const};
    const leave={...step,id:'leave',triggerRef:'pad',areaRule:'leave' as const};
    studio.missions=[rally,leave];
    const restored=JSON.parse(JSON.stringify(studio));
    const text=exportHaloCeMission(restored).content;
    expect(text).toContain('(and (> (list_count (players)) 0) (volume_test_objects_all rally (players)))');
    const entered=text.indexOf('(sleep_until (volume_test_objects pad (players)) 1)');
    expect(entered).toBeGreaterThan(0);
    expect(text.indexOf('(and (> (list_count (players)) 0) (not (volume_test_objects pad (players))))')).toBeGreaterThan(entered);
    expect(sameMissionData([rally],[leave])).toBe(false);
    expect(sameMissionData([rally],[{...rally,areaRule:undefined}])).toBe(false);
    expect({...rally,...missionTriggerChange(rally,'escort')}.areaRule).toBeUndefined();
    expect(()=>exportHaloCeMission({...studio,missions:[{...rally,transportInsertion:'pelican'}]})).toThrow();
  });

  it('keeps compatible destinations but never reuses a terminal as a volume',()=>{
    const [exit]=addMissionStep([],'exit','forerunnerExtractionSettled');
    const area={...exit,...missionTriggerChange(exit,'triggerVolume')};
    expect(area.triggerRef).toBeUndefined();
    const escort=missionTriggerChange({...area,triggerRef:'landing'},'escort');
    expect(escort.triggerRef).toBe('landing');
    expect(missionTriggerChange({...area,...escort,minimumSurvivors:3},'timer'))
      .toMatchObject({timerSeconds:5,minimumSurvivors:undefined,triggerRef:undefined});
  });
  it('creates a timed step without requiring a manual script and keeps explicit callbacks available',()=>{
    const studio=emptyCreatorStudio();
    studio.missions=addMissionStep([],'wait','timer');
    const automatic=exportHaloCeMission(studio).content;
    expect(automatic).toContain('(sleep 150)');
    expect(automatic).not.toContain('gs_complete_1');
    studio.missions=addMissionStep(studio.missions,'custom','manual');
    expect(exportHaloCeMission(studio).content).toContain('gs_complete_2');
  });
  it('inserts steps before their own squad extraction and preserves other routes',()=>{
    const first=addMissionStep([],'end1','forerunnerExtractionSettled',1);
    const both=addMissionStep(first,'end2','forerunnerExtractionSettled',2);
    const steps=addMissionStep(both,'wait','timer',1);
    expect(steps.map(step=>step.id)).toEqual(['wait','end1','end2']);
    expect(steps[0]).toMatchObject({squadNumber:1,timerSeconds:5});
    expect(steps[1].triggerRef).toBe('extraction_activate');
    expect(()=>addMissionStep(steps,'again','forerunnerExtractionSettled',2)).toThrow(/ending/);
    const locked=addMissionStep(steps,'callback','manual');
    expect(()=>addMissionStep(locked,'earlier','timer',1)).toThrow(/renumber/);
  });
  it('reorders automatic objectives in native source and preserves objective identities', () => {
    const studio = emptyCreatorStudio();
    const insertion = { id: 'insertion', title: 'Insertion', objective: 'Rally at the beach', trigger: 'timer', encounterName: '', timerSeconds: 2 } as const;
    const defense = { ...insertion, id: 'defense', title: 'Defense', objective: 'Hold the beach' };
    const finish = { ...insertion, id: 'finish', title: 'Finish', completeMission: true };
    const original = [insertion, defense, finish];

    studio.missions = moveMissionObjective(original, 1, -1);
    expect(studio.missions).toEqual([defense, insertion, finish]);
    expect(original).toEqual([insertion, defense, finish]);
    expect(moveMissionObjective(studio.missions, 0, -1)).toBe(studio.missions);
    const native = exportHaloCeMission(studio).content;
    expect(native).toMatch(/Hold the beach[\s\S]*Rally at the beach[\s\S]*game_won/);

    expect(() => moveMissionObjective(studio.missions, 2, -1)).toThrow('stay last');
    expect(() => moveMissionObjective([insertion, { ...defense, trigger: 'manual' }], 0, 1)).toThrow('script callbacks');
    const checkpoint = { ...insertion, checkpoint: true };
    const rescue = { ...defense, trigger: 'escort', escortFailure: 'retryCheckpoint' } as const;
    expect(() => moveMissionObjective([checkpoint, rescue], 1, -1)).toThrow('earlier unconditional checkpoint');
  });

  it('reviews both factions on regional maps with aircraft or ground evacuation', () => {
    const review = (names: string[]) => extractionTerminalReview(names.map((name,index)=>({
      class:'ctrl', name, nameIndex:index, index, tagPath:'devices/holo control',
      position:[0,0,0], rotationRadians:[0,0,0],
    })));
    const deploy = ['extraction_unsc_deploy','extraction_covenant_deploy'];
    const aircraft = ['extraction_pelican_activate','extraction_spirit_activate'];
    const ground = ['extraction_unsc_ground_call','extraction_cov_ground_call'];
    expect(review([...deploy,...aircraft])).toMatchObject({regional:true,missing:[]});
    expect(review([...deploy,...ground,...aircraft]).missing).toEqual([]);
    expect(review([...deploy,aircraft[0]]).missing).toEqual([aircraft[1]]);
    expect(review([...deploy,...aircraft,ground[0]]).missing).toEqual([ground[1]]);
  });
  it('surfaces runtime terminal actions, duplicate bindings and unassigned monitor controls', () => {
    const base = {nameIndex:0,tagPath:'devices/holo control',position:[0,0,0] as [number,number,number],
      rotationRadians:[0,0,0] as [number,number,number]};
    const review = extractionTerminalReview([
      {...base,class:'ctrl',index:0,name:'extraction_deploy'},
      {...base,class:'mach',index:0,name:'extraction_deploy'},
      {...base,class:'ctrl',index:1,name:'extraction_loadout'},
      {...base,class:'ctrl',index:2,name:'debug_monitor',interactionDisabled:true},
      {...base,class:'ctrl',index:3,name:'extraction_squad_22'},
      {...base,class:'ctrl',index:4,name:'extraction_squad_23'},
    ]);
    expect(review.missing).toEqual(['evacuation control']);
    expect(extractionTerminalReview([{...base,class:'ctrl',index:1,name:'extraction_deploy'},{...base,class:'ctrl',index:2,name:'extraction_spirit_activate'}]).missing).toEqual([]);
    expect(review.terminals.map(row=>[row.purpose,row.issue,row.canLocate])).toEqual([
      ['Deploy','Duplicate scenario name',false],
      ['Review loadout',null,true],
      ['Unassigned monitor','Player interaction is disabled',true],
      ['Select squad 22',null,true],
      ['Unassigned monitor','Review script or device links before enabling this control',true],
    ]);
  });

  it('waits for a safe save only on selected objectives and preserves the choice on import',async()=>{
    const studio=emptyCreatorStudio();
    studio.missions=[{id:'arrival',title:'Arrival',objective:'Land',trigger:'timer',timerSeconds:2,encounterName:'',checkpoint:true,waitForCheckpoint:true},
      {id:'exit',title:'Exit',objective:'Leave',trigger:'timer',timerSeconds:3,encounterName:'',checkpoint:true}];
    const source=recoveredCampaignMission(studio,'startup',true);
    expect(source.content).toMatch(/\(game_save_no_timeout\)\s*\(sleep 1\)\s*\(sleep_until \(not \(game_saving\)\) 1\)[\s\S]*\(game_save\)/);
    expect((await readRecoveredMissionSource(source.content)).missions).toEqual(studio.missions);
    studio.missions[0].checkpoint=false;
    expect(()=>exportHaloCeMission(studio)).toThrow(/Enable a checkpoint/);
  });
  it('generates scoped native campaign retry and sequel calls and rejects unsafe routes', async () => {
    const studio=emptyCreatorStudio();
    studio.missions=[
      {id:'insertion',title:'Insertion',objective:'Regroup',trigger:'timer',timerSeconds:2,encounterName:'',checkpoint:true},
      {id:'rescue',title:'Rescue',objective:'Reach the rally',trigger:'escort',triggerRef:'be_survivors',encounterName:'be_marines',escortFailure:'retryCheckpoint'},
      {id:'departure',title:'Departure',objective:'Leave for the next chapter',trigger:'timer',timerSeconds:2,encounterName:'',completeMission:true,nextLevel:'black_echo_chapter_2'},
    ];
    const source=recoveredCampaignMission(studio,'startup',true);
    expect(source.content).toMatch(/\(sleep 60\)\s*\(game_revert\)\s*\(sleep_until false 15\)/);
    expect(source.content).toMatch(/\(game_save_no_timeout\)\s*\(sleep 1\)\s*\(sleep_until \(not \(game_saving\)\) 1\)[\s\S]*\(ai_place be_marines\)/);
    expect(source.content).toContain('(map_name "black_echo_chapter_2")');
    expect(source.content).not.toContain('(game_won)');
    expect((await readRecoveredMissionSource(source.content)).missions).toEqual(studio.missions);
    const missing=structuredClone(studio);missing.missions[0].checkpoint=false;
    expect(()=>exportHaloCeMission(missing)).toThrow(/earlier unconditional checkpoint/);
    const twoCheckpoints=structuredClone(studio);
    twoCheckpoints.missions.unshift({...studio.missions[0],id:'arrival',title:'Arrival'});
    expect(campaignRetryCheckpoints(twoCheckpoints.missions).fallback.get(2)).toBe(1);
    const optional=structuredClone(twoCheckpoints);
    optional.missions[1].conditionVolume='landing_zone';
    expect(campaignRetryCheckpoints(optional.missions)).toEqual({required:new Set([0]),fallback:new Map([[2,0]])});
    const twoCheckpointScript=exportHaloCeMission(twoCheckpoints).content;
    expect(twoCheckpointScript).toMatch(/; 1: Arrival[^\n]*[\s\S]*?\(game_save\)\s*; 2: Insertion[^\n]*[\s\S]*?\(game_save_no_timeout\)/);
    expect(twoCheckpointScript.match(/\(game_save_no_timeout\)/g)).toHaveLength(1);
    const blank=structuredClone(studio);blank.missions[2].nextLevel='';
    expect(validateCreatorStudio(blank)).toEqual([]);
    expect(()=>exportHaloCeMission(blank)).toThrow(/valid next map/);
    blank.missions[2].nextLevel='levels/other';
    expect(()=>exportHaloCeMission(blank)).toThrow(/valid next map/);
  });

  it('only replaces the selected Black Echo campaign controller in a recovered module',async()=>{
    const studio=emptyCreatorStudio();
    studio.missions=[{id:'next',title:'Depart',objective:'Continue',trigger:'timer',timerSeconds:2,encounterName:'',completeMission:true,nextLevel:'black_echo_chapter_2'}];
    const original='; Original flight notes\n(script startup be_operation (wake gs_mission))\n(script dormant gs_mission (sleep -1))\n(script startup gs_mission_bootstrap (sleep -1))\n(script continuous gs_pelican_trip (sleep 30))\n';
    const sha=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
    const options={filename:'extracted.hsc',sourceSha256:await sha(original),retiredStartups:['be_operation'],replaceExtractionCallback:false};
    await expect(composeRecoveredCampaignMission(studio,'startup',true,original,options)).rejects.toThrow(/retained source/);
    const accepted=await composeRecoveredCampaignMission(studio,'startup',true,original,{...options,replaceMissionController:true});
    expect(accepted.content.match(/\(script dormant gs_mission\b/g)).toHaveLength(1);
    expect(accepted.content).toContain('(script continuous gs_pelican_trip (sleep 30))');
    expect(accepted.content).toContain('; Original flight notes');
    expect(accepted.content).toContain('(script startup be_operation\n  (sleep -1)\n)');
    expect(accepted.content).toContain('(map_name "black_echo_chapter_2")');
    expect((await readRecoveredMissionSource(accepted.content)).composition?.replaceMissionController).toBe(true);
    studio.missions[0].nextLevel='black_echo_chapter_3';
    const revised=await composeRecoveredCampaignMission(studio,'startup',true,accepted.content,{...options,sourceSha256:await sha(accepted.content),replaceMissionController:true});
    expect(revised.content).toContain('(map_name "black_echo_chapter_3")');
    expect(revised.content).not.toContain('(map_name "black_echo_chapter_2")');
  });

  it('starts private without fabricated gameplay evidence', () => {
    const doc = emptyCreatorStudio();
    expect(validateCreatorStudio(doc)).toEqual([]);
    expect(doc.server.publicListing).toBe(false);
    expect(doc.playtests).toEqual([]);
  });
  it('builds safe, reviewable CE-only map rotation and not a live server', () => {
    const doc = emptyCreatorStudio();
    doc.server.rotation.push({ id: 'r1', map: 'bloodgulch', gameVariant: 'slayer' });
    const text = exportHaloCeServerInit(doc);
    expect(text).toContain('sv_public 0');
    expect(text).toContain('sv_mapcycle_add bloodgulch slayer');
    expect(text).not.toContain('sv_rcon_password');
    doc.server.rotation[0].gameVariant = 'Team Slayer';
    expect(exportHaloCeServerInit(doc)).toContain('sv_mapcycle_add bloodgulch "Team Slayer"');
    doc.server.runtime = 'mcc';
    expect(() => exportHaloCeServerInit(doc)).toThrow(/no verified/);
  });
  it('refuses control-character and newline command injection', () => {
    const doc = emptyCreatorStudio();
    doc.server.rotation.push({ id: 'r1', map: 'bloodgulch\nsv_public 1', gameVariant: 'slayer' });
    expect(validateCreatorStudio(doc).length).toBeGreaterThan(0);
    expect(() => exportHaloCeServerInit(doc)).toThrow(/Unsafe/);
    doc.server.rotation[0].map = 'bloodgulch';
    doc.server.name = 'LAN"\nsv_public 1';
    expect(() => exportHaloCeServerInit(doc)).toThrow(/Unsafe/);
  });
  it('refuses PASS without manually reported evidence', () => {
    const doc = emptyCreatorStudio();
    doc.playtests.push({id: 'test1', caseId: 'NET-001', target:'Halo CE', verdict:'pass', performedAt:'', evidence:'', notes:'', manuallyReported:true});
    expect(validateCreatorStudio(doc)).not.toEqual([]);
    doc.playtests[0].evidence = 'Observed 2-client session, recording #abc';
    expect(validateCreatorStudio(doc)).toEqual([]);
    const report = JSON.parse(exportStudioEvidence(doc,{id:'one',title:'Test',source:null},'2026-10-25T00:00:00Z'));
    expect(report.liveGameVerifiedAutomatically).toBe(false);
    expect(report.server.status).toBe('draftNotDeployed');
  });
  it('rejects out-of-range camera coordinates and duplicate IDs', () => {
    const doc = emptyCreatorStudio();
    doc.shots.push({id:'a',name:'intro',durationMs:4000,cameraPosition:[1,2,10000],lookAt:[0,0,0],fov:60,subtitle:''});
    expect(validateCreatorStudio(doc).length).toBeGreaterThan(0);
    doc.shots[0].cameraPosition = [1,2,3];
    doc.missions.push({id:'a',title:'Start',objective:'Go',trigger:'manual',encounterName:''});
    expect(validateCreatorStudio(doc).length).toBeGreaterThan(0);
  });
  it('accepts the native optional camera-marker null on save/reopen',()=>{const doc=emptyCreatorStudio();doc.shots.push({id:'native',name:'Shot',durationMs:3000,cameraPosition:[1,2,3],lookAt:[0,0,0],fov:60,subtitle:'',cameraMarker:null});expect(validateCreatorStudio(doc)).toEqual([]);});
});


it('retains the Black Echo objective bindings through saved-data serialization without a timer or forced level exit',()=>{
 let index=0;const studio=emptyCreatorStudio();studio.missions=blackEchoMission(()=>`echo_${++index}`);
 expect(validateCreatorStudio(studio)).toEqual([]);
 const restored=JSON.parse(JSON.stringify(studio));expect(validateCreatorStudio(restored)).toEqual([]);
 expect(restored.missions).toEqual(studio.missions);
 expect(studio.missions.some(beat=>beat.trigger==='timer'||beat.completeMission)).toBe(false);
 expect(studio.missions[1]).toMatchObject({trigger:'escort',encounterName:'be_marines',triggerRef:'be_survivors',minimumSurvivors:1});expect(studio.missions[3]).toMatchObject({trigger:'manual',triggerRef:'be_artifact'});expect(studio.missions[6].trigger).toBe('manual');
 expect(studio.missions[4]).toMatchObject({conditionVolume:'be_containment',encounterName:'be_flood',trigger:'encounterCleared'});
 restored.missions[4].conditionVolume='unsafe volume';expect(validateCreatorStudio(restored)).not.toEqual([]);
});

it('reorders a prepared controller mission with the matching native module in one undoable edit',async()=>{
 const project=campaignDraft();project.history=[];
 const first={id:'landing',title:'Landing',objective:'Land here',trigger:'timer',encounterName:'',timerSeconds:2} as const;
 project.studio!.missions=[first,{...first,id:'meet',title:'Rally',objective:'Meet here'}];
 const prepared=await attachNativeCampaignMission(project,'manual');
 const next=await reorderCampaignMission(prepared,'meet',-1);
 const history=historyReducer({...initialHistory,current:prepared},{type:'edit',project:next,description:'Reorder mission objective'});
 const back=historyReducer(history,{type:'undo'});
 expect(back.current).toEqual(prepared);
 const reopened=JSON.parse(JSON.stringify(historyReducer(back,{type:'redo'}).current));
 const {binding,module}=await reviewNativeCampaignMission(reopened);
 expect(binding.activation).toBe('manual');
 expect(binding.missions.map(row=>row.id)).toEqual(['meet','landing']);
 expect(reopened.studio.missions).toEqual(binding.missions);
 expect(module.content).toMatch(/Meet here[\s\S]*Land here/);
 expect(reopened.quickForge.logic.handwrittenSources[0]).toEqual(project.quickForge!.logic!.handwrittenSources![0]);
 module.content+='\n; authored change';
 await expect(reorderCampaignMission(reopened,'landing',-1)).rejects.toThrow('differs from its checksum');
 await expect(reorderCampaignMission(project,'unknown',-1)).rejects.toThrow('no longer');
});
it('renames linked campaign areas and conditions without changing custom source or stale bindings',async()=>{
 const {renameCampaignArea}=await import('./haloScript');
 const project=campaignDraft();
 project.quickForge!.logic!.triggers=[{id:'a',name:'Yard',nativeName:'yard',position:[2,3,1],rotation:[0,0,0],dimensions:[2,2,2],visible:true,locked:false}];
 project.studio!.missions=[{id:'enter',title:'Enter',objective:'Enter',trigger:'triggerVolume',triggerRef:'yard',encounterName:''},
  {id:'pause',title:'Wait',objective:'Wait',trigger:'timer',timerSeconds:3,conditionVolume:'yard',encounterName:''}];
 const before=await attachNativeCampaignMission(project,'manual');
 const mixed=structuredClone(project);
 mixed.studio!.missions[0].triggerRef='YARD';
 mixed.studio!.missions[1].conditionVolume='Yard';
 const revised=await renameCampaignArea(mixed,'a','garden');
 expect(revised.studio!.missions[0].triggerRef).toBe('garden');
 expect(revised.studio!.missions[1].conditionVolume).toBe('garden');
 await expect(renameCampaignArea(mixed,'a','')).rejects.toThrow(/unlink/);
 const after=await renameCampaignArea(before,'a','courtyard');
 const {binding,module}=await reviewNativeCampaignMission(after);
 expect(binding.activation).toBe('manual');
 expect(binding.missions[0].triggerRef).toBe('courtyard');
 expect(binding.missions[1].conditionVolume).toBe('courtyard');
 expect(module.content).not.toMatch(/\byard\b/);
 expect(before.quickForge!.logic!.triggers[0].nativeName).toBe('yard');
 await expect(renameCampaignArea(before,'a','')).rejects.toThrow(/unlink/);
 before.quickForge!.logic!.handwrittenSources![0].content='(script dormant radio (volume_test_objects yard (players)))';
 await expect(renameCampaignArea(before,'a','outside')).rejects.toThrow(/owned.hsc/);
});
it('turns selected controller trigger volumes into a native arrival and mission finish without renaming existing areas',async()=>{
 const draft=campaignDraft();
 const area={id:'a',name:'Courtyard',position:[2,3,1] as [number,number,number],rotation:[0,0,0] as [number,number,number],dimensions:[2,2,2] as [number,number,number],visible:true,locked:false};
 draft.quickForge!.logic!.triggers=[area,{...area,id:'b',name:'Exit',nativeName:'owned_exit'}];
 const arrival=await addCampaignArrival(draft,'a',false,'startup');
 expect(draft.studio!.missions).toHaveLength(0);
 expect(arrival.studio!.missions[0].triggerRef).toBe(arrival.quickForge!.logic!.triggers[0].nativeName);
 await expect(addCampaignArrival(arrival,'a',false,'startup')).rejects.toThrow('already');
 const finish=await addCampaignArrival(arrival,'b',true,'manual');
 expect((await reviewNativeCampaignMission(finish)).binding.activation).toBe('startup');
 const {binding,module}=await reviewNativeCampaignMission(finish);
 const {moveCampaignArrival}=await import('./haloScript');
 const edited=structuredClone(finish);
 Object.assign(edited.studio!.missions[1],{objective:'Escape the ship',hudObjective:true,hudText:'Board the shuttle'});
 const customFinish=await attachNativeCampaignMission(edited,'startup');
 const movedDoc=structuredClone(customFinish.quickForge!);
 movedDoc.logic!.triggers[1].position=[12,4,.5];
 const moved=await moveCampaignArrival(customFinish,movedDoc,'b','Shuttle bay');
 const movedSource=await reviewNativeCampaignMission(JSON.parse(JSON.stringify(moved)));
 expect(movedSource.binding.missions[1]).toMatchObject({title:'Shuttle bay',objective:'Escape the ship',hudText:'Board the shuttle',triggerRef:'owned_exit',completeMission:true});
 expect(customFinish.quickForge!.logic!.triggers[1].name).toBe('Exit');
 expect(binding.missions[1]).toMatchObject({triggerRef:'owned_exit',completeMission:true});
 expect(module.content).toMatch(/volume_test_objects[\s\S]*owned_exit[\s\S]*game_won/);
 await expect(reorderCampaignMission(finish,finish.studio!.missions[1].id,-1)).rejects.toThrow('stay last');
 const extended=structuredClone(finish);
 extended.quickForge!.logic!.triggers.push({...area,id:'c',name:'Depot',nativeName:'depot'});
 await expect(addCampaignArrival(extended,'c',true,'startup')).rejects.toThrow('already has an ending');
 const revised=await addCampaignArrival(extended,'c',false,'manual');
 const review=await reviewNativeCampaignMission(revised);
 expect(review.binding.activation).toBe('startup');
 expect(review.binding.missions.map(row=>row.title)).toEqual(['Courtyard','Depot','Exit']);
 expect(review.binding.missions[2].id).toBe(binding.missions[1].id);
 expect(review.module.content).toMatch(/volume_test_objects[\s\S]*depot[\s\S]*owned_exit[\s\S]*game_won/);
 const group={name:'bridge',count:2,startActive:true,actorPath:'characters/guard',position:[1,2,3] as [number,number,number]};
 const doc={...extended.quickForge!,campaignEncounters:[group]};
 const {addCampaignClearObjective}=await import('./haloScript');
 const escort=(await addCampaignClearObjective({...extended,quickForge:doc},'bridge','guide','depot')).project;
 const relocated=await moveCampaignArrival(escort,escort.quickForge!,'c','Hangar');
 expect(relocated.studio!.missions.find(b=>b.id==='guide')).toMatchObject({triggerRef:'depot',hudText:'Lead bridge to Hangar.'});
 const step=escort.studio!.missions.find(row=>row.id==='guide')!;
 step.escortRoute='gs_walk_1';
 await expect(attachNativeCampaignMission(escort,'startup')).rejects.toThrow(/Add patrol points/);
 escort.quickForge!.campaignEncounters![0].patrol={points:[{id:'p1',position:[2,3,1],weight:1,waitSeconds:[0,0],facingRadians:0}]};
 const end=escort.quickForge!.campaignEncounters![0].patrol!.points[0];
 end.position=[8,3,1];
 await expect(attachNativeCampaignMission(escort,'startup')).rejects.toThrow(/last patrol point/);
 end.position=[2,3,1];
 const routed=await attachNativeCampaignMission(escort,'startup');
 const reopened=await reviewNativeCampaignMission(JSON.parse(JSON.stringify(routed)));
 expect(reopened.module.content).toContain('(ai_command_list bridge gs_walk_1)');
 expect(reopened.module.content).toMatch(/ai_command_list bridge gs_walk_1[\s\S]*volume_test_objects_all depot[\s\S]*ai_follow_target_players bridge/);
 const linked=await addCampaignClearObjective({...extended,quickForge:doc},'bridge','clear');
 expect(linked.warning).toBe('');
 const saved=JSON.parse(JSON.stringify(linked.project));
 const {addCampaignReinforcements}=await import('./haloScript');
 const again=await addCampaignReinforcements(saved,'clear','return');
 expect(again.warning).toBe('');
 const replay=await reviewNativeCampaignMission(JSON.parse(JSON.stringify(again.project)));
 expect(replay.module.content.split('(sleep_until (> (ai_living_count bridge) 0) 1)')).toHaveLength(3);
 expect(replay.module.content).toMatch(/ai_place bridge[\s\S]*= \(ai_living_count bridge\) 0[\s\S]*ai_place bridge[\s\S]*owned_exit[\s\S]*game_won/);
 expect(again.project.quickForge!.campaignEncounters).toHaveLength(saved.quickForge.campaignEncounters.length);
 await expect(addCampaignReinforcements(escort,'guide','wrong')).rejects.toThrow(/enemy group/);
 const checked=await reviewNativeCampaignMission(saved);
 expect(checked.binding.activation).toBe('startup');
 expect(checked.module.content).toMatch(/ai_place bridge[\s\S]*ai_living_count bridge[\s\S]*owned_exit[\s\S]*game_won/);
 expect(saved.quickForge.campaignEncounters[0].startActive).toBe(false);
 expect(doc.campaignEncounters[0].startActive).toBe(true);
 const custom=structuredClone(doc);
 custom.logic!.handwrittenSources!.find(s=>s.filename==='gs_mission.hsc')!.content+='; preserve custom edit';
 const draftOnly=await addCampaignClearObjective({...extended,quickForge:custom},'bridge','clear');
 expect(draftOnly.warning).toContain('draft only');
 expect(draftOnly.project.quickForge!.logic!.handwrittenSources).toEqual(custom.logic!.handwrittenSources);
 const added=addClearObjective(doc,extended.studio!.missions,'bridge','clear');
 expect(added.missions.map(row=>row.trigger)).toEqual(['triggerVolume','encounterCleared','triggerVolume']);
 expect(added.missions.at(-1)?.completeMission).toBe(true);
 expect(()=>addClearObjective(doc,[{...binding.missions[1],trigger:'manual'}],'bridge','clear')).toThrow(/renumber/);
 expect(extended.studio!.missions).toHaveLength(2);
});
it('rebinds ZIP dialogue by explicit recipient selection while keeping cue timing',async()=>{
 const {assembleHceekSourcePack,editableCampaignSource,reviewEditableCampaign,applyEditableCampaign}=await import('./hceekSourcePack');
 const sender=campaignDraft();sender.quickForge!.name='Radio';
 const cue={importId:'original',soundPath:'sound/arrival',phase:'complete' as const,gain:.65,delayMs:500,caption:'Landing now'};
 sender.studio!.missions=[{...addMissionStep([],'radio','timer')[0],soundCue:cue}];
 const source=await editableCampaignSource(sender,'none',false);
 const zip=assembleHceekSourcePack(sender,'none',false,undefined,[],source);
 const receiver=campaignDraft();
 const local={id:'local',tagClass:'snd!',nativePath:'sound/arrival',tagPath:'sound/arrival',sourceSha256:'a'.repeat(64),sourceProjectId:'local_map',tagId:1,receiptSha256:'b'.repeat(64),fileCount:1};
 receiver.nativeAssetImports=[local,{...local,id:'alternate',nativePath:'sound/landing'},{...local,id:'music',tagClass:'lsnd'}];
 const review=await reviewEditableCampaign(receiver,zip.bytes);
 expect(review.sounds[0].resolved).toBe(false);
 expect(missionSoundProblems(applyEditableCampaign(receiver,review))).toHaveLength(1);
 review.sounds[0].target='music';
 expect(()=>applyEditableCampaign(receiver,review)).toThrow(/one-shot/);
 review.sounds[0].target='alternate';
 const next=applyEditableCampaign(receiver,review);
 expect(next.studio.missions[0].soundCue).toEqual({...cue,importId:'alternate',soundPath:'sound/landing'});
 expect(missionSoundProblems(next)).toEqual([]);
 const prepared=await attachNativeCampaignMission(next,'manual');
 const {module}=await reviewNativeCampaignMission(prepared);
 expect(module.content).toContain('sound_impulse_start "sound\\landing" none 0.65');
 expect(review.studio.missions[0].soundCue).toEqual(cue);
 const scored=structuredClone(sender);
 scored.studio!.shots=[{id:'cam',name:'Arrival',durationMs:2000,cameraPosition:[-4,-4,2],lookAt:[-3,0,1],fov:60,subtitle:''}];
 scored.studio!.missions[0].cinematicCue={firstShotId:'cam',lastShotId:'cam',phase:'complete',music:{...cue,phase:'scene',caption:'',delayMs:0,gain:.3,stopWithScene:true,importId:'score',soundPath:'sound/score'}};
 const scoreZip=assembleHceekSourcePack(scored,'none',false,undefined,[],await editableCampaignSource(scored,'none',false));
 const tracks=await reviewEditableCampaign(receiver,scoreZip.bytes);
 expect(tracks.sounds).toHaveLength(2);
 tracks.sounds[0].target='alternate';
 tracks.sounds[1].target='local';
 const mixed=applyEditableCampaign(receiver,tracks);
 expect(mixed.studio.missions[0].cinematicCue?.music).toMatchObject({gain:.3,importId:'local',stopWithScene:true});
 expect(missionSoundProblems(mixed)).toEqual([]);
 const {prepareEditableCampaign}=await import('./hceekSourcePack');
 const both={...prepared,nativeAssetImports:[...receiver.nativeAssetImports!,{...local,id:'original'}]};
 const update=await reviewEditableCampaign(both,zip.bytes,true);
 expect(update.sounds[0]).toMatchObject({resolved:true,target:'alternate'});
 update.confirmRevision=true;
 expect(applyEditableCampaign(both,update).studio.missions[0].soundCue?.importId).toBe('alternate');
 update.sounds[0].target='';
 expect(applyEditableCampaign(both,update).studio.missions[0].soundCue?.importId).toBe('original');
 delete sender.studio!.missions[0].soundCue;
 const silent=assembleHceekSourcePack(sender,'none',false,undefined,[],await editableCampaignSource(sender,'none',false));
 const omitted=await reviewEditableCampaign(both,silent.bytes,true);
 expect(omitted.localCues[0]).toMatchObject({keep:true,path:'sound/landing'});
 omitted.confirmRevision=true;
 const kept=await prepareEditableCampaign(both,omitted);
 expect((await reviewNativeCampaignMission(kept)).module.content).toContain('sound_impulse_start');
 omitted.localCues[0].keep=false;
 const removed=await prepareEditableCampaign(both,omitted);
 expect((await reviewNativeCampaignMission(removed)).module.content).not.toContain('sound_impulse_start');
 expect(removed.nativeAssetImports).toEqual(both.nativeAssetImports);
});
it('rebinds pickup objectives to placed weapons without granting a starting weapon',async()=>{
 const {assembleHceekSourcePack,editableCampaignSource,reviewEditableCampaign,prepareEditableCampaign}=await import('./hceekSourcePack');
 const sender=campaignDraft(),recipient=campaignDraft();
 const add=(project:Project,tagPath:string)=>project.quickForge!.placements.push({tagClass:'weap',tagPath} as NonNullable<Project['quickForge']>['placements'][number]);
 sender.quickForge!.name='Depot';
 sender.studio!.missions=[{id:'get',title:'Collect',objective:'Collect the item',trigger:'weaponOwned',weaponPath:'weapons/old',encounterName:''}];
 add(sender,'weapons/old');
 const source=await editableCampaignSource(sender,'none',false);
 const zip=assembleHceekSourcePack(sender,'none',false,undefined,[],source);
 add(recipient,'Weapons/Pistol/Pistol');add(recipient,'weapons\\rifle');add(recipient,'weapons/rifle');
 const review=await reviewEditableCampaign(recipient,zip.bytes);
 expect(review.matches).toEqual([{kind:'Weapon',source:'weapons/old',choices:['weapons/rifle'],target:''}]);
 review.matches[0].target='weapons/pistol/pistol';
 await expect(prepareEditableCampaign(recipient,review)).rejects.toThrow(/existing weapon/);
 review.matches[0].target='weapons/rifle';
 const next=await prepareEditableCampaign(recipient,review);
 expect(next.studio!.missions[0].weaponPath).toBe('weapons/rifle');
 expect(review.studio.missions[0].weaponPath).toBe('weapons/old');
 expect((await reviewNativeCampaignMission(next)).module.content).toContain('"weapons\\rifle"');
});
it('matches imported areas, conditions and squads in one undoable transfer',async()=>{
 const {assembleHceekSourcePack,editableCampaignSource,reviewEditableCampaign,applyEditableCampaign}=await import('./hceekSourcePack');
 const sender=campaignDraft();sender.quickForge!.name='Bridge';
 sender.studio!.missions=[
   {id:'go',title:'Go',objective:'Enter',trigger:'triggerVolume',triggerRef:'entry',encounterName:''},
   {id:'fight',title:'Fight',objective:'Clear',trigger:'encounterCleared',encounterName:'tower/source_squad',conditionVolume:'entry'},
 ];
 const source=await editableCampaignSource(sender,'none',false);
 const zip=assembleHceekSourcePack(sender,'none',false,undefined,[],source);
 const recipient=campaignDraft();recipient.history=[];
 recipient.quickForge!.logic!.triggers.push({id:'landing',nativeName:'landing',name:'Landing',position:[0,0,0],rotation:[0,0,0],dimensions:[2,2,3],visible:true,locked:false});
 recipient.quickForge!.campaignEncounters=[{name:'patrol',actorPath:'characters/guard',startActive:true,position:[1,2,3],count:2}];
 const review=await reviewEditableCampaign(recipient,zip.bytes);
 expect(review.matches.map(row=>row.source)).toEqual(['entry','tower']);
 const {MissionImportReview}=await import('./components/CreatorStudio');
 const render=()=>renderToStaticMarkup(createElement(MissionImportReview,{incoming:review,setIncoming:()=>{},busy:false,prepare:()=>{},draft:()=>{}}));
 expect(render()).toContain('2 still to match');
 for(const row of review.matches)row.target=row.choices[0];
 const markup=render();
 expect(markup).not.toContain('still to match');
 expect(markup).toContain('Import and prepare');
 expect(markup).toContain('patrol · spawn at objective');
 const matched=applyEditableCampaign(recipient,review);
 expect(matched.studio.missions[0].triggerRef).toBe('landing');
 expect(matched.studio.missions[1]).toMatchObject({conditionVolume:'landing',encounterName:'patrol/source_squad'});
 expect(matched.quickForge.campaignEncounters![0].startActive).toBe(false);
 expect(recipient.quickForge!.campaignEncounters[0].startActive).toBe(true);
 const history=historyReducer({...initialHistory,current:recipient},{type:'edit',project:matched,description:'Import campaign objectives'});
 expect(historyReducer(history,{type:'undo'}).current).toEqual(recipient);
 expect(()=>applyEditableCampaign(matched,review)).toThrow(/map changed/);
 sender.studio!.missions[0].title='Revised arrival';
 const revisionZip=assembleHceekSourcePack(sender,'none',false,undefined,[],await editableCampaignSource(sender,'none',false));
 const revision=await reviewEditableCampaign(matched,revisionZip.bytes,true);
 expect(revision.matches.map(row=>row.target)).toEqual(['landing','patrol']);
 expect(()=>applyEditableCampaign(matched,revision)).toThrow(/Review the current/);
 revision.confirmRevision=true;
 const updated=applyEditableCampaign(matched,revision);
 expect(updated.studio.missions[0]).toMatchObject({title:'Revised arrival',triggerRef:'landing'});
 const split=structuredClone(matched);
 const triggers=split.quickForge.logic!.triggers;
 triggers.push({...triggers[0],id:'gate',name:'Gate',nativeName:'gate'});
 split.studio.missions[1].conditionVolume='gate';
 const separate=await reviewEditableCampaign(split,revisionZip.bytes,true);
 const areas=separate.matches.filter(row=>row.kind==='Area');
 expect(areas.map(row=>row.target)).toEqual(['landing','gate']);
 expect(areas[1].context).toContain('Fight · Start condition');
 separate.confirmRevision=true;
 const retained=applyEditableCampaign(split,separate);
 expect(retained.studio.missions[0].triggerRef).toBe('landing');
 expect(retained.studio.missions[1].conditionVolume).toBe('gate');
 areas[0].target='';
 const reset=applyEditableCampaign(split,separate);
 expect(reset.studio.missions[0].triggerRef).toBe('entry');
 expect(reset.studio.missions[1].conditionVolume).toBe('gate');
 expect(split.studio.missions[0].triggerRef).toBe('landing');
 expect(updated.studio.missions[1]).toMatchObject({conditionVolume:'landing',encounterName:'patrol/source_squad'});
 expect(matched.studio.missions[0].title).toBe('Go');
 await expect(reviewEditableCampaign({...matched,studio:{...matched.studio,missions:[...matched.studio.missions].reverse()}},revisionZip.bytes,true)).rejects.toThrow(/already has/);
 review.matches[0].target='not_here';
 expect(()=>applyEditableCampaign(recipient,review)).toThrow(/existing area/);
});
it('prepares an imported intro, launch settings and reviewed custom scripts in one edit',async()=>{
 const {assembleHceekSourcePack,editableCampaignSource,reviewEditableCampaign,prepareEditableCampaign}=await import('./hceekSourcePack');
 const sender=campaignDraft();sender.quickForge!.name='Bridge';
 sender.studio!.missions=addMissionStep([],'wait','timer');
 sender.studio!.shots=[{id:'shot',name:'Intro',durationMs:3000,cameraPosition:[1,2,3],lookAt:[0,0,0],fov:60,subtitle:''}];
 const source=await editableCampaignSource(sender,'mission',true);
 const zip=assembleHceekSourcePack(sender,'mission',true,undefined,['owned.hsc'],source);
 const recipient=campaignDraft();recipient.history=[];recipient.quickForge!.logic!.handwrittenSources=[];
 const review=await reviewEditableCampaign(recipient,zip.bytes);
 expect(review.scripts?.added).toEqual(['owned.hsc']);
 const excluded=await prepareEditableCampaign(recipient,review);
 expect(excluded.quickForge!.logic!.handwrittenSources!.map(row=>row.filename)).toEqual(['gs_mission.hsc']);
 review.includeScripts=true;
 const next=await prepareEditableCampaign(recipient,review);
 const after=historyReducer({...initialHistory,current:recipient},{type:'edit',project:next,description:'Import and prepare campaign mission'});
 const undo=historyReducer(after,{type:'undo'});
 expect(undo.current).toEqual(recipient);
 const reopened=JSON.parse(JSON.stringify(historyReducer(undo,{type:'redo'}).current));
 expect(reopened.quickForge.logic.handwrittenSources.map((row:{filename:string})=>row.filename)).toEqual(['owned.hsc','gs_mission.hsc']);
 expect(await prepareCampaignBuild(reopened)).toBe(reopened);
 const {binding}=await reviewNativeCampaignMission(reopened);
 expect(binding.activation).toBe('startup');
 expect(binding.cinematic).toEqual(sender.studio!.shots);
 sender.studio!.missions[0].title='New arrival';
 sender.quickForge!.logic!.handwrittenSources![0].content='(script dormant arrival (sleep 60))';
 const updateZip=assembleHceekSourcePack(sender,'mission',true,undefined,['owned.hsc'],await editableCampaignSource(sender,'mission',true));
 const update=await reviewEditableCampaign(reopened,updateZip.bytes,true);
 expect(update.scripts?.replacements.map(row=>row.filename)).toEqual(['owned.hsc']);
 update.confirmRevision=true;
 const keep=await prepareEditableCampaign(reopened,update);
 expect(keep.quickForge!.logic!.handwrittenSources![0].content).toBe('; preserve authored radio source');
 update.includeScripts=true;
 const revised=await prepareEditableCampaign(reopened,update);
 const change=historyReducer({...initialHistory,current:reopened},{type:'edit',project:revised,description:'Apply campaign revision'});
 const prior=historyReducer(change,{type:'undo'});
 expect(prior.current).toEqual(reopened);
 const saved=JSON.parse(JSON.stringify(historyReducer(prior,{type:'redo'}).current));
 expect(saved.quickForge.logic.handwrittenSources[0].content).toBe('(script dormant arrival (sleep 60))');
 expect((await reviewNativeCampaignMission(saved)).binding.missions[0].title).toBe('New arrival');
 expect(await prepareCampaignBuild(saved)).toBe(saved);
 review.activation='manual';
 expect((await reviewNativeCampaignMission(await prepareEditableCampaign(recipient,review))).binding.activation).toBe('manual');
});
it('opens a campaign ZIP as editable objectives and rebuilds a recipient revision',async()=>{
 const {assembleHceekSourcePack,editableCampaignSource,reviewEditableCampaign}=await import('./hceekSourcePack');
 const sender=campaignDraft();sender.quickForge!.name='Bridge';
 sender.studio!.missions=addMissionStep([],'wait','timer');
 const source=await editableCampaignSource(sender,'mission',false);
 const zip=assembleHceekSourcePack(sender,'mission',false,undefined,[],source);
 const recipient=campaignDraft();
 const review=await reviewEditableCampaign(recipient,zip.bytes);
 expect(review.activation).toBe('startup');
 expect(review.studio.missions).toEqual(sender.studio!.missions);
 expect(recipient.studio!.missions).toEqual([]);
 await expect(reviewEditableCampaign(sender,zip.bytes)).rejects.toThrow(/already has a mission/);
 await expect(reviewEditableCampaign(recipient,assembleHceekSourcePack(sender).bytes)).rejects.toThrow(/editable objectives/);
 review.studio.missions[0].timerSeconds=9;
 const built=await attachNativeCampaignMission({...recipient,studio:review.studio},review.activation,review.intro);
 expect((await reviewNativeCampaignMission(built)).module.content).toContain('(sleep 270)');
 expect(sender.studio!.missions[0].timerSeconds).toBe(5);
 sender.studio!.shots=[{id:'shot',name:'Bridge',durationMs:3000,cameraPosition:[1,2,3],lookAt:[0,0,0],fov:60,subtitle:''}];
 const intro=await editableCampaignSource(sender,'none',true);
 const withIntro=assembleHceekSourcePack(sender,'none',true,undefined,[],intro);
 const restored=await reviewEditableCampaign(recipient,withIntro.bytes);
 expect(restored.intro).toBe(true);
 expect(restored.studio.shots).toEqual(sender.studio!.shots);
 await expect(reviewEditableCampaign(recipient,assembleHceekSourcePack(sender,'none',true,undefined,[],source).bytes)).rejects.toThrow(/do not match/);
 recipient.studio!.shots=[{...sender.studio!.shots[0],name:'Original'}];
 await expect(reviewEditableCampaign(recipient,withIntro.bytes)).rejects.toThrow(/different camera/);
 const {prepareEditableCampaign}=await import('./hceekSourcePack');
 const first=sender.studio!.shots[0];
 sender.studio!.shots=[{...first,cameraMarker:'bridge'}, {...first,id:'exit',name:'Exit',cameraMarker:'exit'}];
 const changes=assembleHceekSourcePack(sender,'none',true,undefined,[],await editableCampaignSource(sender,'none',true));
 recipient.studio!.missions=structuredClone(sender.studio!.missions);
 recipient.studio!.shots=[{...first,cameraMarker:'local',durationMs:1500},{...first,id:'exit',cameraMarker:'bridge',durationMs:2000}];
 recipient.studio!.cameraTakes=[{id:'intro',name:'Intro',firstShotId:'shot',lastShotId:'exit'}];
 const local=await attachNativeCampaignMission(recipient,'manual',true);
 const revised=await reviewEditableCampaign(local,changes.bytes,true);
 expect(revised.cameraChanges).toEqual([{index:0,replace:false},{index:1,replace:false}]);
 revised.confirmRevision=true;
 revised.cameraChanges[0].replace=true;
 await expect(prepareEditableCampaign(local,revised)).rejects.toThrow(/same camera marker/);
 revised.cameraChanges[0].replace=false;
 revised.cameraChanges[1].replace=true;
 const mixed=await prepareEditableCampaign(local,revised);
 const loaded=JSON.parse(JSON.stringify(mixed));
 expect((await reviewNativeCampaignMission(loaded)).binding.cinematic).toEqual([recipient.studio!.shots[0],sender.studio!.shots[1]]);
 expect(loaded.studio.cameraTakes).toEqual(recipient.studio!.cameraTakes);
 expect(local.studio!.shots[1].durationMs).toBe(2000);
 await expect(reviewEditableCampaign(local,withIntro.bytes,true)).rejects.toThrow(/different camera/);
});
it('includes only selected custom campaign files and protects generated paths',async()=>{
 const {assembleHceekSourcePack,campaignExtras,reviewCampaignScriptImport}=await import('./hceekSourcePack');
 const project=campaignDraft();
 project.quickForge!.name='Bridge';
 project.studio!.missions=addMissionStep([],'timer','timer');
 const prepared=await attachNativeCampaignMission(project,'startup');
 const files=prepared.quickForge!.logic!.handwrittenSources!;
 const pack=(...names:string[])=>assembleHceekSourcePack(prepared,'mission',false,undefined,names);
 expect(campaignExtras(prepared).map(row=>row.filename)).toEqual(['owned.hsc']);
 expect(pack().files.some(file=>file.name.endsWith('/owned.hsc'))).toBe(false);
 const chosen=pack('owned.hsc');
 files.push({filename:'extra.hsc',content:'; preserve\r\n(script dormant extra (sleep 2))'});
 const both=pack('owned.hsc','extra.hsc');
 const recipient=campaignDraft();recipient.history=[];
 recipient.quickForge!.logic!.handwrittenSources=[];
 const restored=reviewCampaignScriptImport(recipient.quickForge!,both.bytes);
 expect(restored.added).toEqual(['owned.hsc','extra.hsc']);
 expect(restored.next.logic?.handwrittenSources).toEqual(campaignExtras(prepared));
 const history=historyReducer({...initialHistory,current:recipient},{type:'edit',project:{...recipient,quickForge:restored.next},description:'Import custom campaign scripts'});
 const undone=historyReducer(history,{type:'undo'});
 expect(undone.current).toEqual(recipient);
 const reopened=JSON.parse(JSON.stringify(historyReducer(undone,{type:'redo'}).current));
 const again=reviewCampaignScriptImport(reopened.quickForge,both.bytes);
 expect(again.next).toBe(reopened.quickForge);
 expect(again.skipped).toEqual(restored.added);
 const conflict={...recipient.quickForge!,logic:{...recipient.quickForge!.logic!,handwrittenSources:[{filename:'EXTRA.hsc',content:'; local'}]}};
 expect(()=>reviewCampaignScriptImport(conflict,both.bytes)).toThrow(/different code/);
 expect(conflict.logic.handwrittenSources).toHaveLength(1);
 const update=reviewCampaignScriptImport(conflict,both.bytes,true);
 expect(update.added).toEqual(['owned.hsc']);
 expect(update.replacements).toEqual([{filename:'EXTRA.hsc',before:'; local',after:files.at(-1)!.content}]);
 expect(conflict.logic.handwrittenSources[0].content).toBe('; local');
 const local={...recipient,quickForge:conflict};
 const revised=historyReducer({...initialHistory,current:local},{type:'edit',project:{...local,quickForge:update.next},description:'Import custom campaign scripts'});
 const back=historyReducer(revised,{type:'undo'});
 expect(back.current).toEqual(local);
 const restoredScripts=JSON.parse(JSON.stringify(historyReducer(back,{type:'redo'}).current!.quickForge));
 expect(restoredScripts.logic.handwrittenSources.map((row:{filename:string})=>row.filename)).toEqual(['EXTRA.hsc','owned.hsc']);
 expect(reviewCampaignScriptImport(restoredScripts,both.bytes).next).toBe(restoredScripts);
 expect(()=>reviewCampaignScriptImport({...conflict,logic:{...conflict.logic,handwrittenSources:[...conflict.logic.handwrittenSources,...conflict.logic.handwrittenSources]}},both.bytes,true)).toThrow(/duplicate/);
 const damaged=both.bytes.slice();damaged[damaged.length-1]^=1;
 expect(()=>reviewCampaignScriptImport(recipient.quickForge!,damaged)).toThrow();
 expect(()=>reviewCampaignScriptImport(recipient.quickForge!,both.bytes.slice(0,-12))).toThrow();
 expect(()=>reviewCampaignScriptImport(recipient.quickForge!,pack().bytes)).toThrow(/custom scripts/);
 expect(chosen.files.find(file=>file.name.endsWith('/owned.hsc'))?.contents).toBe('; preserve authored radio source');
 expect(chosen.files.filter(file=>file.name.endsWith('/gs_mission.hsc'))).toHaveLength(1);
 expect(()=>pack('owned.hsc','owned.hsc')).toThrow(/selection/);
 expect(()=>pack('gone.hsc')).toThrow(/selection/);
 for(const filename of ['GS_MISSION.hsc','gs_bootstrap.hsc','../external.hsc','con.hsc']){
   files.push({filename,content:'; test'});
   expect(()=>pack(filename)).toThrow();
   files.pop();
 }
});
it('builds the current timer without opting drafts into startup or overwriting custom source',async()=>{
 const draft=campaignDraft();
 draft.studio!.missions=addMissionStep([],'wait','timer');
 expect(await prepareCampaignBuild(draft)).toBe(draft);
 for(const activation of ['manual','startup'] as const){
  const attached=await attachNativeCampaignMission(draft,activation);
  expect(await prepareCampaignBuild(attached)).toBe(attached);
  const changed={...attached,studio:{...attached.studio!,missions:[{...draft.studio!.missions[0],timerSeconds:12}]}};
  const built=await prepareCampaignBuild(changed);
  const {binding,module}=await reviewNativeCampaignMission(built);
  expect(binding.activation).toBe(activation);
  expect(module.content).toContain('(sleep 360)');
  expect((await reviewNativeCampaignMission(attached)).module.content).toContain('(sleep 150)');
  expect(await prepareCampaignBuild(built)).toBe(built);
  module.content+='\n; manual changes';
  await expect(prepareCampaignBuild(built)).rejects.toThrow();
  expect(module.content).toContain('manual changes');
 }
});
it('undoes and redoes a squad transfer together with its prepared source',async()=>{
 const draft=campaignDraft();draft.history=[];
 draft.quickForge!.campaignEncounters=['guards','tower'].map(name=>({name,actorPath:'characters/guard',startActive:true,position:[1,2,3],count:2}));
 const first=addClearObjective(draft.quickForge!,[],'guards','clear');
 const prepared=await attachNativeCampaignMission({...draft,quickForge:first.quickForge,studio:{...draft.studio!,missions:first.missions}},'manual');
 const edit=await assignCampaignGroup(prepared,'clear','tower',true);
 expect(edit.warning).toBe('');
 const history=historyReducer({...initialHistory,current:prepared},{type:'edit',project:edit.project,description:'Change group'});
 const back=historyReducer(history,{type:'undo'});
 expect(back.current).toEqual(prepared);
 const reopened=JSON.parse(JSON.stringify(historyReducer(back,{type:'redo'}).current));
 const {binding,module}=await reviewNativeCampaignMission(reopened);
 expect(binding.activation).toBe('manual');
 expect(binding.missions).toEqual(reopened.studio.missions);
 expect(module.content).toContain('(ai_place tower/source_squad)');
 expect(module.content).not.toContain('(ai_place guards)');
 expect(reopened.quickForge.campaignEncounters[1].startActive).toBe(false);
 const source=reopened.quickForge.logic.handwrittenSources.find((row:{filename:string})=>row.filename==='gs_mission.hsc');
 source.content+='\n; custom change';
 const preserved=await assignCampaignGroup(reopened,'clear','guards');
 expect(preserved.warning).toContain('draft only');
 expect(preserved.project.quickForge?.logic?.handwrittenSources).toEqual(reopened.quickForge.logic.handwrittenSources);
});
it('reopens a revised encounter without moving the mission behind its callers or losing custom scripts',async()=>{
 const project=campaignDraft(),doc=project.quickForge!;
 doc.campaignEncounters=['guards','tower'].map(name=>({name,actorPath:'characters/guard',startActive:true,position:[1,2,3],count:2}));
 const initial=addClearObjective(doc,[],'guards','clear');
 const first=await prepareCampaignPlay({...project,quickForge:initial.quickForge,studio:{...project.studio!,missions:initial.missions}},false);
 const caller={filename:'after.hsc',content:'; user source after mission'};
 first.quickForge!.logic!.handwrittenSources!.push(caller);
 const reopened:Project=JSON.parse(JSON.stringify(first));
 expect(await prepareCampaignPlay(reopened,false)).toBe(reopened);
 const swap=replaceClearGroup(reopened.quickForge!,reopened.studio!.missions,'clear','tower');
 const revised=await prepareCampaignPlay({...reopened,quickForge:swap.quickForge,studio:{...reopened.studio!,missions:swap.missions}},false);
 const saved:Project=JSON.parse(JSON.stringify(revised));
 const files=saved.quickForge!.logic!.handwrittenSources!;
 expect(files.map(row=>row.filename)).toEqual(['owned.hsc','gs_mission.hsc','after.hsc']);
 expect(files[2]).toEqual(caller);
 expect(files[1].content).toContain('(ai_place tower)');
 expect(files[1].content).not.toContain('(ai_place guards)');
 expect((await reviewNativeCampaignMission(saved)).binding.missions).toEqual(swap.missions);
 expect(await prepareCampaignPlay(saved,false)).toBe(saved);
 files.push({...caller,filename:'GS_MISSION.HSC'});
 await expect(prepareCampaignPlay(saved,false)).rejects.toThrow(/duplicate/);
 expect(files[3].content).toBe(caller.content);
});
it('prepares Play with startup once, refreshes revised objectives and protects custom edits',async()=>{
 const project=campaignDraft();
 project.studio!.missions=[{id:'wait',title:'Arrival',objective:'Wait',trigger:'timer',timerSeconds:2,encounterName:''}];
 const first=await prepareCampaignPlay(project,false);
 expect(first.quickForge!.logic!.handwrittenSources![0]).toEqual(project.quickForge!.logic!.handwrittenSources![0]);
 expect((await reviewNativeCampaignMission(first)).binding.activation).toBe('startup');
 const reopened=JSON.parse(JSON.stringify(first));
 expect(await prepareCampaignPlay(reopened,false)).toBe(reopened);
 reopened.studio.missions[0].timerSeconds=8;
 const revised=await prepareCampaignPlay(reopened,false);
 expect((await reviewNativeCampaignMission(revised)).binding.missions[0].timerSeconds).toBe(8);
 expect((await reviewNativeCampaignMission(first)).binding.missions[0].timerSeconds).toBe(2);
 revised.quickForge!.logic!.handwrittenSources!.find(source=>source.filename==='gs_mission.hsc')!.content+='; edited';
 await expect(prepareCampaignPlay(revised,false)).rejects.toThrow(/differs from its checksum/);
 await expect(prepareCampaignPlay(first,true)).rejects.toThrow(/camera shots/);
});

it('keeps campaign loadout revisions across Undo, Redo, serialization and mission preparation',async()=>{
 const project=campaignDraft();project.history=[];
 project.studio!.missions=[{id:'land',title:'Landing',objective:'Move out',trigger:'timer',timerSeconds:1,encounterName:''}];
 const prepared=await attachNativeCampaignMission(project,'startup');
 const before=prepared.quickForge!;
 const profile={...before.startingProfile!,primaryLoaded:7,secondaryWeapon:'weapons/shotgun/shotgun',secondaryLoaded:4,secondaryReserved:12};
 const changed={...prepared,quickForge:{...before,startingProfile:profile}};
 const edited=historyReducer({...initialHistory,current:prepared},{type:'edit',project:changed,description:'Edit campaign starting loadout'});
 const undone=historyReducer(edited,{type:'undo'});
 expect(undone.current?.quickForge?.startingProfile).toEqual(before.startingProfile);
 const reopened=JSON.parse(JSON.stringify(historyReducer(undone,{type:'redo'}).current)) as Project;
 const rebuilt=await attachNativeCampaignMission(reopened,'startup');
 expect(rebuilt.quickForge!.startingProfile).toEqual(profile);
 expect(rebuilt.quickForge!.logic!.handwrittenSources).toEqual(before.logic!.handwrittenSources);
 const panel=renderToStaticMarkup(createElement(CampaignLoadout,{doc:rebuilt.quickForge!,weaponPaths:['weapons/needler/needler'],commit:()=>{}}));
 expect(panel).toContain('pistol + shotgun');
 expect(panel).toContain('weapons/needler/needler');
 expect(panel).toContain('Secondary rounds loaded');
});

it('only suggests moving a scheduled pickup for an earlier required collection in the same route',async()=>{
 const {lateMissionPickups}=await import('./creatorStudio');
 const need={id:'early',title:'Collect',objective:'Carry weapon',trigger:'weaponOwned' as const,weaponPath:'weapons/rifle',encounterName:''};
 const drop={...need,id:'late',createWeaponObject:'gs_pick_rifle'};
 expect(lateMissionPickups([need,drop])).toEqual([{earlier:0,later:1}]);
 expect(lateMissionPickups([drop,need])).toEqual([]);
 expect(lateMissionPickups([{...need,conditionVolume:'optional'},drop])).toEqual([]);
 expect(lateMissionPickups([{...need,squadNumber:1},{...drop,squadNumber:2}])).toEqual([]);
 expect(lateMissionPickups([need,{...drop,createWeaponObject:'existing_source_weapon'}])).toEqual([]);
});

it('creates a placed pickup on its objective and rebinds it to the receiving map',async()=>{
 const {missionPickupSpawn}=await import('./creatorStudio');
 const {assembleHceekSourcePack,editableCampaignSource,reviewEditableCampaign,prepareEditableCampaign}=await import('./hceekSourcePack');
 const sender=campaignDraft(),recipient=campaignDraft();
 const add=(project:Project,id:string)=>project.quickForge!.placements.push({id,tagClass:'weap',tagPath:'weapons/technology'} as NonNullable<Project['quickForge']>['placements'][number]);
 sender.quickForge!.name='Depot';
 add(sender,'Tech-01');add(recipient,'west_02');
 const path='weapons/technology';
 const spawn=missionPickupSpawn(sender.quickForge!,path);
 expect(spawn.name).toBe('gs_pick_tech01');
 sender.studio!.missions=[{id:'get',title:'Collect',objective:'Collect the item',trigger:'weaponOwned',weaponPath:path,createWeaponObject:spawn.name,encounterName:''}];
 const prepared=await attachNativeCampaignMission(sender,'startup');
 const saved=JSON.parse(JSON.stringify(prepared));
 expect((await reviewNativeCampaignMission(saved)).module.content).toContain('(object_create gs_pick_tech01)');
 const source=await editableCampaignSource(sender,'none',false);
 const zip=assembleHceekSourcePack(sender,'none',false,undefined,[],source);
 const review=await reviewEditableCampaign(recipient,zip.bytes);
 const next=await prepareEditableCampaign(recipient,review);
 expect(next.studio!.missions[0].createWeaponObject).toBe('gs_pick_west02');
 expect((await reviewNativeCampaignMission(next)).module.content).toContain('(object_create gs_pick_west02)');
 // A sender update must retain the recipient's local choice even if both weapons exist.
 const alternate='weapons/alternate';
 recipient.quickForge!.placements.push({...recipient.quickForge!.placements[0],id:'east_03',tagPath:alternate});
 const mapped=await reviewEditableCampaign(recipient,zip.bytes);
 mapped.matches.find(row=>row.kind==='Weapon')!.target=alternate;
 const local=await prepareEditableCampaign(recipient,mapped);
 const revision=await reviewEditableCampaign(local,zip.bytes,true);
 expect(revision.matches.find(row=>row.kind==='Weapon')?.target).toBe(alternate);
 revision.confirmRevision=true;
 const updated=await prepareEditableCampaign(local,revision);
 expect(updated.studio!.missions[0].weaponPath).toBe(alternate);
 expect(updated.studio!.missions[0].createWeaponObject).toBe('gs_pick_east03');
 const rules=sender.quickForge!.logic!.rules;
 rules.push({id:'release',name:'Supply drop',enabled:true,once:true,event:{kind:'timer',seconds:5},actions:[{kind:'releaseSupplies',targetId:'Tech-01'}]});
 expect(missionPickupSpawn(sender.quickForge!,path).eventControlled).toBe(true);
 await expect(attachNativeCampaignMission(sender,'startup')).rejects.toThrow(/Release supplies/);
 rules[0].enabled=false;
 expect(missionPickupSpawn(sender.quickForge!,path).name).toBe(spawn.name);
 add(sender,'other');
 await expect(attachNativeCampaignMission(sender,'startup')).rejects.toThrow(/exactly one/);
});

function campaignDraft():Project {
 return {id:'owned_campaign',title:'Owned campaign',studio:emptyCreatorStudio(),quickForge:{schemaVersion:1,gameMode:'campaign',runtimeId:'haloCustomEdition',native:null,
   startingProfile:defaultNativePlayerProfile(),spawns:[{position:[2,3,.1]}],geometry:{preserve:'authored geometry'},placements:[],campaignEncounters:[],
   logic:{schemaVersion:1,triggers:[],devices:[],rules:[],handwrittenSources:[{filename:'owned.hsc',content:'; preserve authored radio source'}]}}} as unknown as Project;
}
it('creates one additive operation draft with real named areas, preserving existing source and area ownership',async()=>{
 const project=campaignDraft();project.quickForge!.logic!.triggers.push({id:'existing',nativeName:'be_insert',name:'My insertion',position:[-5,0,2],rotation:[0,0,0],dimensions:[2,2,3],visible:true,locked:true});
 const before=JSON.stringify(project);let count=0;const next=addBlackEchoDraft(project,()=>`beat_${++count}`);
 expect(JSON.stringify(project)).toBe(before);expect(next.quickForge!.logic!.triggers).toHaveLength(5);
 expect(next.quickForge!.logic!.triggers[0]).toEqual(project.quickForge!.logic!.triggers[0]);
 expect(next.quickForge!.geometry).toEqual(project.quickForge!.geometry);expect(next.quickForge!.logic!.handwrittenSources).toEqual(project.quickForge!.logic!.handwrittenSources);
 expect(next.studio!.missions).toHaveLength(7);expect(validateCreatorStudio(next.studio!)).toEqual([]);
 expect(()=>addBlackEchoDraft(next,()=> 'collision')).toThrow(/current operation/);
 await expect(attachNativeCampaignMission(next,'manual')).rejects.toThrow(/be_marines/);
 next.quickForge!.campaignEncounters=['be_marines','be_covenant','be_flood','be_defense'].map((name,index)=>({id:'group_'+index,name,actorPath:'characters/grunt/grunt minor plasma pistol',position:[0,0,0],count:1,spacing:1,startActive:false}));
 const prepared=await attachNativeCampaignMission(next,'manual');expect(prepared.quickForge!.logic!.handwrittenSources!.some(source=>source.filename==='gs_mission.hsc')).toBe(true);
 expect((await reviewNativeCampaignMission(prepared)).binding.missions[4].conditionVolume).toBe('be_containment');
 expect(sameMissionData(next.studio!.missions,JSON.parse(JSON.stringify(next.studio!.missions)))).toBe(true);
 const broken=structuredClone(next);broken.quickForge!.logic!.triggers=broken.quickForge!.logic!.triggers.filter(trigger=>trigger.nativeName!=='be_containment');
 await expect(attachNativeCampaignMission(broken,'manual')).rejects.toThrow(/be_containment/);
});
it('refuses original native source and exhausted marker capacity without altering the project',()=>{
 const native=campaignDraft();native.quickForge!.native={} as NonNullable<typeof native.quickForge>['native'];expect(()=>addBlackEchoDraft(native,()=> 'beat')).toThrow(/editable/);
 const full=campaignDraft();full.quickForge!.logic!.triggers=Array.from({length:64},(_,i)=>({id:'area_'+i,name:'Area '+i,position:[0,0,0],rotation:[0,0,0],dimensions:[3,3,3],locked:false,visible:true}));const before=JSON.stringify(full);
 expect(()=>addBlackEchoDraft(full,()=> 'beat')).toThrow(/64-volume/);expect(JSON.stringify(full)).toBe(before);
});

it('keeps native marker bounds and handmade mission sources protected before applying a starter',()=>{
 const edge=campaignDraft();edge.quickForge!.spawns[0].position=[1499,0,0];const before=JSON.stringify(edge);
 expect(()=>addBlackEchoDraft(edge,()=> 'beat')).toThrow(/1500/);expect(JSON.stringify(edge)).toBe(before);
 const authored=campaignDraft();authored.quickForge!.logic!.handwrittenSources!.push({filename:'GS_MISSION.HSC',content:'; authored mission, preserve'});
 const preserved=JSON.stringify(authored);expect(()=>addBlackEchoDraft(authored,()=> 'beat')).toThrow(/reconcile/);expect(JSON.stringify(authored)).toBe(preserved);
});


it('prepares a native radio cue with an exact included closure and preserved caption source',async()=>{
 const project=campaignDraft(),binding={id:'sound_import',nativePath:'gs_assets_source/sound/radio distress',tagClass:'snd!',tagPath:'sound/radio distress'};
 project.nativeAssetImports=[binding as NonNullable<Project['nativeAssetImports']>[number]];
 project.studio!.missions=[{id:'radio',title:'Rescue',objective:'Find survivors',trigger:'manual',encounterName:'',
   soundCue:{importId:binding.id,soundPath:binding.nativePath,phase:'start',gain:.75,delayMs:250,caption:'Marine: We need help.'}}];
 expect(missionSoundProblems(project)).toEqual([]);expect(validateCreatorStudio(project.studio!)).toEqual([]);
 const prepared=await attachNativeCampaignMission(project,'manual'),module=prepared.quickForge!.logic!.handwrittenSources!.find(source=>source.filename==='gs_mission.hsc')!;
 expect(module.content).toContain('(sound_impulse_start "gs_assets_source\\sound\\radio distress" none 0.75)');
 expect(module.content).toContain('(hud_set_help_text gs_mission_cue_1)');
 const paired=structuredClone(project),beat=paired.studio!.missions[0];
 beat.soundCue!.phase='scene';
 expect(validateCreatorStudio(paired.studio!).join(' ')).toMatch(/Choose a camera scene/);
 paired.studio!.shots=[{id:'cam',name:'Radio',durationMs:2000,cameraPosition:[-4,-4,2],lookAt:[-3,0,1],fov:60,subtitle:''}];
 for(const phase of ['start','complete'] as const){
   beat.cinematicCue={phase,firstShotId:'cam',lastShotId:'cam'};
   const built=await attachNativeCampaignMission(paired,'startup');
   const reopened=await reviewNativeCampaignMission(JSON.parse(JSON.stringify(built)));
   expect(reopened.module.content.match(/\(gs_scene_1\)/g)).toHaveLength(1);
   expect(reopened.module.content).toMatch(/sound_impulse_start [^\n]+\s+\(gs_scene_1\)\s+\(sleep_until \(<= \(sound_impulse_time/);
   expect(reopened.binding.missions[0].soundCue?.phase).toBe('scene');
   const scored=structuredClone(paired);
   const track={...scored.nativeAssetImports![0],id:'score',nativePath:'gs_assets_source/sound/score'};
   scored.studio!.missions[0].cinematicCue!.music={importId:track.id,soundPath:track.nativePath,phase:'scene',stopWithScene:true,delayMs:0,gain:.4,caption:''};
   await expect(attachNativeCampaignMission(scored,'startup')).rejects.toThrow(/scene music/);
   scored.nativeAssetImports!.push(track);
   const mix=await reviewNativeCampaignMission(JSON.parse(JSON.stringify(await attachNativeCampaignMission(scored,'startup'))));
   expect(mix.module.content).toMatch(/sound_impulse_start "gs_assets_source\\sound\\score" none 0\.4[\s\S]*camera_set[\s\S]*sound_impulse_stop "gs_assets_source\\sound\\score"/);
   expect(mix.module.content).toContain('radio distress" none 0.75');
   scored.studio!.missions[0].cinematicCue!.music!.soundPath=binding.nativePath;
   expect(validateCreatorStudio(scored.studio!).join(' ')).toMatch(/different sounds/);
   const trimmed=structuredClone(paired);
   trimmed.studio!.missions[0].soundCue!.stopWithScene=true;
   const saved=await attachNativeCampaignMission(trimmed,'startup');
   const cut=await reviewNativeCampaignMission(JSON.parse(JSON.stringify(saved)));
   expect(cut.module.content).toMatch(/\(gs_scene_1\)\s+\(sound_impulse_stop "gs_assets_source\\sound\\radio distress"\)/);
   expect(cut.module.content).not.toContain('sound_impulse_time');
   trimmed.studio!.missions[0].soundCue!.phase='start';
   expect(validateCreatorStudio(trimmed.studio!)).not.toHaveLength(0);
 }
 // Old forward-slash v1 modules remain reviewable; preparation emits native
 // typed references without interpreting arbitrary handwritten source as ours.
 const legacy=structuredClone(prepared),owned=legacy.quickForge!.logic!.handwrittenSources!.find(source=>source.filename==='gs_mission.hsc')!,end=owned.content.indexOf('\n');
 const oldBinding=JSON.parse(owned.content.slice(nativeMissionBinding.length,end)),oldBody=owned.content.slice(end+1).replaceAll('gs_assets_source\\sound\\radio distress','gs_assets_source/sound/radio distress');
 oldBinding.sourceSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(oldBody))),byte=>byte.toString(16).padStart(2,'0')).join('');owned.content=nativeMissionBinding+JSON.stringify(oldBinding)+'\r\n'+oldBody;
 expect((await reviewNativeCampaignMission(legacy)).binding.missions[0].soundCue).toEqual(project.studio!.missions[0].soundCue);const upgraded=await attachNativeCampaignMission(legacy,'manual');expect(upgraded.quickForge!.logic!.handwrittenSources!.find(source=>source.filename==='gs_mission.hsc')!.content).toBe(module.content);
 const restored=JSON.parse(JSON.stringify(prepared));expect((await reviewNativeCampaignMission(restored)).binding.missions[0].soundCue).toEqual(project.studio!.missions[0].soundCue);
 expect(sameMissionData([{...project.studio!.missions[0],soundCue:undefined}],[{...project.studio!.missions[0],soundCue:null}])).toBe(true);
 const lost=structuredClone(project);lost.nativeAssetImports=[];await expect(attachNativeCampaignMission(lost,'manual')).rejects.toThrow(/included native sound/);
 const wrong=structuredClone(project);wrong.nativeAssetImports![0].tagClass='lsnd';expect(missionSoundProblems(wrong)).not.toEqual([]);
 const mismatch=structuredClone(project);mismatch.studio!.missions[0].soundCue!.soundPath='sound/another';expect(missionSoundProblems(mismatch)).not.toEqual([]);
 for(const path of ['../secret','/absolute','sound//radio','sound/./radio','sound/../../other','sound/" ) (ai_erase_all)','sound/é']){
   const draft=structuredClone(project.studio!);draft.missions[0].soundCue!.soundPath=path;expect(validateCreatorStudio(draft)).not.toEqual([]);
 }
 const bad=structuredClone(project.studio!);bad.missions[0].soundCue!.caption='%unsafe';expect(validateCreatorStudio(bad)).not.toEqual([]);
});


it('owns native survivor creation once and rejects impossible population or destination before rebuilding',async()=>{
 const project=campaignDraft();let index=0;const draft=addBlackEchoDraft(project,()=> 'escort_'+(++index));
 draft.quickForge!.campaignEncounters=['be_marines','be_covenant','be_flood','be_defense'].map(name=>({name,actorPath:'characters/marine/marine',position:[0,0,0],startActive:false,count:3,spacing:1,difficulty:{normal:2,insane:3}}));
 draft.studio!.missions[1].minimumSurvivors=2;
 const prepared=await attachNativeCampaignMission(draft,'manual');expect((await reviewNativeCampaignMission(prepared)).binding.missions[1].minimumSurvivors).toBe(2);
 const impossible=structuredClone(draft);impossible.studio!.missions[1].minimumSurvivors=3;await expect(attachNativeCampaignMission(impossible,'manual')).rejects.toThrow(/difficulty population/);
 const absent=structuredClone(draft);absent.studio!.missions[1].triggerRef='missing_rally';await expect(attachNativeCampaignMission(absent,'manual')).rejects.toThrow(/missing_rally/);
 const duplicate=structuredClone(draft);duplicate.studio!.missions.push({...duplicate.studio!.missions[1],id:'another_spawn'});await expect(attachNativeCampaignMission(duplicate,'manual')).rejects.toThrow(/one mission spawn owner/);
 const active=structuredClone(draft);active.quickForge!.campaignEncounters![0].startActive=true;await expect(attachNativeCampaignMission(active,'manual')).rejects.toThrow(/initial actor creation/);
 const before=JSON.stringify(draft);await attachNativeCampaignMission(draft,'manual');expect(JSON.stringify(draft)).toBe(before);
});


it('moves a powered machine after combat before saving and follows renames',async()=>{
 const project=campaignDraft(),doc=project.quickForge!;
 doc.placements=[{id:'door',name:'Gate',tagClass:'mach',tagPath:'devices/door',tagId:8,sourceProjectId:'owned',sourceSha256:'a'.repeat(64),position:[0,0,0],rotation:[0,0,0],team:0,respawnSeconds:0,visible:true,locked:false}];
 doc.logic!.devices=[{placementId:'door',nativeName:'entry_gate',initialPosition:0,powered:true}];
 doc.campaignEncounters=[{name:'guards',actorPath:'characters/grunt/grunt',position:[0,0,0],count:1,spacing:1,startActive:false}];
 project.studio!.missions=[{id:'gate',title:'Clear the gate',objective:'Defeat guards',trigger:'encounterCleared',encounterName:'guards',doorAction:{name:'entry_gate',open:true,wait:true},checkpoint:true},
 {id:'close',title:'Seal the gate',objective:'Wait',trigger:'timer',timerSeconds:10,encounterName:'',doorAction:{name:'entry_gate',open:false}}];
 const prepared=await attachNativeCampaignMission(project,'startup');
 const {renameCampaignBinding}=await import('./haloScript');
 const renamed=await renameCampaignBinding(prepared,'door','exit_gate','door');
 const {module}=await reviewNativeCampaignMission(JSON.parse(JSON.stringify(renamed)));
 expect(module.content).toMatch(/ai_living_count guards[\s\S]*device_set_position exit_gate 1[\s\S]*game_save[\s\S]*device_set_position exit_gate 0/);
 expect(module.content).toContain('(sleep_until (>= (device_get_position exit_gate) 0.99) 1)');
 expect(module.content).not.toContain('entry_gate');
 await expect(renameCampaignBinding(prepared,'door','','door')).rejects.toThrow(/unlink/);
 doc.logic!.devices[0].powered=false;
 await expect(attachNativeCampaignMission(project,'startup')).rejects.toThrow(/machine|door|device/i);
});

it('authors terminal activation through native source bindings and refuses missing, active or incompatible controls',async()=>{
 const project=campaignDraft(),doc=project.quickForge!;project.history=[];
 doc.placements=[{id:'terminal',name:'Communications terminal',tagClass:'ctrl',tagPath:'devices/control',tagId:7,sourceProjectId:'owned',sourceSha256:'a'.repeat(64),position:[2,0,0],rotation:[0,0,0],team:0,respawnSeconds:0,visible:true,locked:false}];
 doc.logic!.devices=[{placementId:'terminal',nativeName:'restore_comms',initialPosition:0,powered:true}];
 project.studio!.missions=[{id:'restore',title:'Restore communications',objective:'Use the terminal',trigger:'deviceActivated',encounterName:'',triggerRef:'restore_comms'}];
 const before=JSON.stringify(project),prepared=await attachNativeCampaignMission(project,'startup');
 expect(JSON.stringify(project)).toBe(before);
 const edited=historyReducer({...initialHistory,current:project},{type:'edit',project:prepared,description:'Prepare terminal objective'});
 const undone=historyReducer(edited,{type:'undo'});expect(undone.current).toEqual(project);
 const redone=historyReducer(undone,{type:'redo'});expect(redone.current!.quickForge).toEqual(prepared.quickForge);expect(redone.current!.studio).toEqual(prepared.studio);
 const reviewed=await reviewNativeCampaignMission(prepared);
 expect(reviewed.binding.missions[0].trigger).toBe('deviceActivated');
 const {renameCampaignBinding}=await import('./haloScript');
 const renamed=await renameCampaignBinding(prepared,'terminal','open_gate','terminal');
 const reopened=await reviewNativeCampaignMission(JSON.parse(JSON.stringify(renamed)));
 expect(reopened.binding.missions[0].triggerRef).toBe('open_gate');
 expect(reopened.module.content).toContain('(device_get_position open_gate)');
 expect(reopened.module.content).not.toContain('restore_comms');
 expect(prepared.quickForge!.logic!.devices[0].nativeName).toBe('restore_comms');
 await expect(renameCampaignBinding(prepared,'terminal','','terminal')).rejects.toThrow(/unlink/);
 const conflict=structuredClone(prepared);
 conflict.quickForge!.logic!.handwrittenSources!.push({filename:'gate.hsc',content:'(script dormant gate (device_set_power restore_comms 1))'});
 await expect(renameCampaignBinding(conflict,'terminal','open_gate','terminal')).rejects.toThrow(/gate.hsc/);
 expect(sameMissionData(project.studio!.missions,reviewed.binding.missions)).toBe(true);
 const script=exportHaloCeMission(project.studio!);
 expect(script.dependencies).toEqual(['device_control:restore_comms']);
 expect(script.content).toContain('(sleep_until (< (device_get_position restore_comms) 0.5) 1)');
 expect(script.content).toContain('(sleep_until (>= (device_get_position restore_comms) 0.5) 1)');
 expect(script.content.indexOf('(< (device_get_position')).toBeLessThan(script.content.indexOf('(>= (device_get_position'));
 expect(script.content).not.toContain('device_set_position');expect(script.content).not.toContain('gs_complete_1');
 const saved=JSON.parse(JSON.stringify(prepared));expect((await reviewNativeCampaignMission(saved)).binding.missions).toEqual(project.studio!.missions);
 for(const kind of ['missing','duplicate','machine','unpowered','active','invalid-position'] as const){
  const bad=structuredClone(project),source=bad.quickForge!;
  if(kind==='missing')source.logic!.devices=[];
  if(kind==='duplicate')source.logic!.devices.push({...source.logic!.devices[0]});
  if(kind==='machine')source.placements[0].tagClass='mach';
  if(kind==='unpowered')source.logic!.devices[0].powered=false;
  if(kind==='active')source.logic!.devices[0].initialPosition=0.5;
  if(kind==='invalid-position')source.logic!.devices[0].initialPosition=NaN;
  await expect(attachNativeCampaignMission(bad,'manual')).rejects.toThrow(/native control/);
 }
 const unsafe=structuredClone(project.studio!);unsafe.missions[0].triggerRef='unsafe ) (quit';expect(()=>exportHaloCeMission(unsafe)).toThrow();
});

it('authors stable shared mission paths through history, source review and save without rewriting old modules',async()=>{
 const base=campaignDraft();base.history=[];const a={id:'take',title:'Contain',objective:'Inside route',trigger:'timer' as const,timerSeconds:1,encounterName:'',conditionVolume:'choice',conditionGroup:'choice_decision'},b={...a,id:'avoid',title:'Bypass',conditionOutside:true};
 base.quickForge!.logic!.triggers=[{id:'choice',nativeName:'choice',name:'Choice',position:[0,0,0],rotation:[0,0,0],dimensions:[4,4,4],visible:true,locked:false}];
 const next={...base,studio:{...base.studio!,missions:[a,b]}};let history=historyReducer({...initialHistory,current:base},{type:'edit',project:next,description:'Author alternate mission paths'});
 expect(validateCreatorStudio(next.studio!)).toEqual([]);
 history=historyReducer(history,{type:'undo'});expect(history.current?.studio!.missions).toEqual([]);
 history=historyReducer(history,{type:'redo'});expect(history.current?.studio!.missions).toEqual([a,b]);
 const saved=JSON.parse(JSON.stringify(history.current));const output=exportHaloCeMission(saved.studio).content;
 expect(output).toContain('(sleep_until (> (list_count (players)) 0) 1)');
 expect(output).toContain('(global boolean gs_branch_1_ready false)');expect(output).toContain('(global boolean gs_branch_1_inside false)');
 expect(output.match(/set gs_branch_1_inside /g)).toHaveLength(2); // one guarded sampling site per member; only the first can run.
 expect(output).toContain('(if gs_branch_1_inside (begin');expect(output).toContain('(if (not gs_branch_1_inside) (begin');
 expect(output.split('(if (not gs_branch_1_ready)').length-1).toBe(2);
 const prepared=await attachNativeCampaignMission(saved,'manual');const reviewed=await reviewNativeCampaignMission(prepared);
 expect(sameMissionData(reviewed.binding.missions,[a,b])).toBe(true);expect(reviewed.binding.missions[1].conditionOutside).toBe(true);
 const revised=structuredClone(prepared);revised.studio!.missions=revised.studio!.missions.map(beat=>({...beat,conditionOutside:beat.conditionOutside===true?undefined:true}));
 const rebuilt=await attachNativeCampaignMission(revised,'manual');const revision=await reviewNativeCampaignMission(rebuilt);
 expect(revision.binding.missions[0].conditionOutside).toBe(true);expect(revision.binding.missions[1].conditionOutside).toBeUndefined();
 expect(prepared.quickForge!.logic!.handwrittenSources!.find(source=>source.filename==='gs_mission.hsc')!.content).not.toBe(rebuilt.quickForge!.logic!.handwrittenSources!.find(source=>source.filename==='gs_mission.hsc')!.content);
 const old=campaignDraft();old.quickForge!.logic!.triggers=structuredClone(base.quickForge!.logic!.triggers);old.studio!.missions=[{...a,conditionGroup:undefined}];const original=await attachNativeCampaignMission(old,'manual');
 expect((await reviewNativeCampaignMission(original)).binding.missions[0].conditionGroup).toBeUndefined();
 for(const patch of [{conditionVolume:'other'},{conditionGroup:'unsafe id'},{conditionOutside:'outside'},{conditionVolume:undefined}]) {
  const broken=structuredClone(next);Object.assign(broken.studio!.missions[1],patch);expect(validateCreatorStudio(broken.studio!)).not.toEqual([]);
 }
});

it('routes a continued rescue failure separately from success and refuses dangling outcome references',async()=>{
 const project=campaignDraft();project.history=[];project.quickForge!.logic!.triggers=[{id:'rally',nativeName:'rally',name:'Rescue destination',position:[0,0,0],rotation:[0,0,0],dimensions:[4,4,4],visible:true,locked:false}];
 project.quickForge!.campaignEncounters=[{name:'survivors',actorPath:'characters/marine_armored/marine_armored assault rifle',position:[0,0,0],startActive:false,count:2,spacing:1}];
 project.studio!.missions=[{id:'rescue',title:'Rescue',objective:'Escort',trigger:'escort',encounterName:'survivors',triggerRef:'rally',minimumSurvivors:1,escortFailure:'continue',escortRequiresPlayer:true,checkpoint:true},
 {id:'success',title:'Success',objective:'Normal route',trigger:'manual',encounterName:'',conditionResult:{beatId:'rescue',failed:false}},
 {id:'failure',title:'Failure',objective:'Recovery route',trigger:'manual',encounterName:'',conditionResult:{beatId:'rescue',failed:true}}];
 expect(validateCreatorStudio(project.studio!)).toEqual([]);const body=exportHaloCeMission(project.studio!).content;
 expect(body).toContain('(or (< (ai_living_count survivors) 1) (and (volume_test_objects_all rally (ai_actors survivors)) (volume_test_objects rally (players))))');
 expect(body).toContain('(set gs_result_1_failed true)');expect(body).toContain('(set gs_result_1_done true)');expect(body).not.toContain('(sleep_until false 15)');
 expect(body).toContain('(if (not gs_result_1_failed) (begin');expect(body).toContain('(if (and gs_result_1_done (not gs_result_1_failed)) (begin');expect(body).toContain('(if (and gs_result_1_done gs_result_1_failed) (begin');
 expect(body.indexOf('(if (not gs_result_1_failed) (begin')).toBeLessThan(body.indexOf('(game_save)'));
 const prepared=await attachNativeCampaignMission(project,'manual'),restored=JSON.parse(JSON.stringify(prepared));expect((await reviewNativeCampaignMission(restored)).binding.missions).toEqual(project.studio!.missions);
 for(const patch of [{beatId:'missing',failed:true},{beatId:'failure',failed:false},{beatId:'rescue',failed:'yes'}]) {
  const bad=structuredClone(project);bad.studio!.missions[1].conditionResult=patch as any;expect(validateCreatorStudio(bad.studio!)).not.toEqual([]);
 }
 for(const patch of [{escortFailure:'stop'},{trigger:'timer'},{escortFailure:'invalid'}]) {const bad=structuredClone(project);Object.assign(bad.studio!.missions[0],patch);expect(validateCreatorStudio(bad.studio!)).not.toEqual([]);}
 const mixed=structuredClone(project);mixed.studio!.missions[1].conditionVolume='rally';mixed.studio!.missions[1].conditionGroup='rally_decision';expect(validateCreatorStudio(mixed.studio!)).toEqual([]);const combined=exportHaloCeMission(mixed.studio!).content;expect(combined.indexOf('(if (and gs_result_1_done (not gs_result_1_failed))')).toBeLessThan(combined.indexOf('(set gs_branch_1_inside'));await attachNativeCampaignMission(mixed,'manual');
 const legacy=emptyCreatorStudio();legacy.missions=[{...project.studio!.missions[0],escortFailure:undefined,escortRequiresPlayer:undefined}];const original=exportHaloCeMission(legacy).content;expect(original).toContain('(sleep_until false 15)');expect(original).not.toContain('gs_result_');expect(original).not.toContain('(volume_test_objects rally (players))');
});


it('prepares a source-bound cinematic intro with mission history, review and stale-camera protection',async()=>{
 const project=campaignDraft();project.history=[];project.studio!.missions=[{id:'begin',title:'Begin',objective:'Move out',trigger:'timer',timerSeconds:1,encounterName:''}];
 project.studio!.shots=[{id:'approach',name:'Approach',durationMs:1200,cameraPosition:[2,-4,3],lookAt:[4,0,1],fov:60,subtitle:'Rehearsal only',roll:12},
  {id:'cut',name:'Cut to ridge',durationMs:1800,cameraPosition:[25,0,3],lookAt:[29,0,1],fov:70,subtitle:'',easing:'cut'}];
 const original=JSON.stringify(project),prepared=await attachNativeCampaignMission(project,'startup',true);
 expect(JSON.stringify(project)).toBe(original);const review=await reviewNativeCampaignMission(prepared),content=review.module.content;
 expect(review.binding.cinematic).toEqual(project.studio!.shots);expect(content).toContain('(camera_set gs_cs_001 0)');expect(content).toContain('(camera_set gs_cs_002 0)');
 expect(content).toContain('(player_enable_input false)');expect(content).toContain('(player_enable_input true)');expect(content.indexOf('(gs_cinematic)')).toBeGreaterThan(content.indexOf('(sleep_until (> (list_count (players)) 0) 1)'));
 let history=historyReducer({...initialHistory,current:project},{type:'edit',project:prepared,description:'Prepare story intro'});
 history=historyReducer(history,{type:'undo'});expect(history.current).toEqual(project);history=historyReducer(history,{type:'redo'});
 const restored=JSON.parse(JSON.stringify(history.current));expect((await reviewNativeCampaignMission(restored)).binding).toEqual(review.binding);
 restored.studio.shots[0].cameraPosition[0]=8;const revised=await attachNativeCampaignMission(restored,'startup');expect((await reviewNativeCampaignMission(revised)).binding.cinematic![0].cameraPosition[0]).toBe(8);
 const local=structuredClone(prepared);local.studio!.shots[0].cameraPosition[0]=12;const reconcile=await reviewNativeCampaignMission(local);
 const accepted=applyNativeCampaignMission(local,reconcile);expect(accepted.studio!.shots).toEqual(project.studio!.shots);expect(accepted.quickForge).toBe(local.quickForge);
 const stale={...local,studio:structuredClone(local.studio)};stale.studio!.shots[0].cameraPosition[0]=13;expect(()=>applyNativeCampaignMission(stale,reconcile)).toThrow(/changed after review/);
 const noIntro=await attachNativeCampaignMission(revised,'manual',false);expect((await reviewNativeCampaignMission(noIntro)).binding.cinematic).toBeUndefined();
 const recording=structuredClone(project);recording.studio!.engineMachinima={enabled:true,playback:'sequence',autoStart:false};await expect(attachNativeCampaignMission(recording,'manual',true)).rejects.toThrow(/both would own/);
 const duplicate=structuredClone(project);duplicate.studio!.shots.forEach(shot=>shot.cameraMarker='same_camera');await expect(attachNativeCampaignMission(duplicate,'manual',true)).rejects.toThrow(/unique/);
 const coincident=structuredClone(project);coincident.studio!.shots[0].lookAt=[2,-4,3];await expect(attachNativeCampaignMission(coincident,'manual',true)).rejects.toThrow(/distinct look-at/);
 const changed=structuredClone(prepared);changed.quickForge!.logic!.handwrittenSources!.find(source=>source.filename==='gs_mission.hsc')!.content+='; handwritten';await expect(attachNativeCampaignMission(changed,'manual',true)).rejects.toThrow(/checksum/);
});


it('copies only scene effects, preserves cuts and clears fade before returning control',async()=>{
 const project=campaignDraft(),studio=project.studio!;
 const cue={firstShotId:'b',lastShotId:'c',phase:'start' as const};
 studio.shots=['a','b','c'].map(id=>({id,name:id,durationMs:1000,cameraPosition:[0,-4,3],lookAt:[4,0,1],fov:60,subtitle:''}));
 studio.effectCues=[
  {id:'skip',kind:'flash',atMs:0,durationMs:100},
  {id:'in',kind:'fadeIn',atMs:1000,durationMs:500},
  {id:'light',kind:'flash',atMs:1800,durationMs:300,soundEmitterId:'12345678-1234-1234-1234-123456789abc'},
  {id:'out',kind:'fadeOut',atMs:2500,durationMs:500},
 ];
 const effects=copySceneEffects(studio,cue);
 const actor={encounter:'guide',graph:'characters/grunt/grunt',clip:'stand pistol idle'};
 project.quickForge!.campaignEncounters=[{name:'guide',actorPath:'characters/grunt/grunt minor plasma pistol',position:[3,2,.1],startActive:true,count:1}];
 expect(effects.map(c=>c.atMs)).toEqual([0,800,1500]);
 expect(effects[1]).not.toHaveProperty('soundEmitterId');
 studio.missions=[{id:'arrival',title:'Arrival',objective:'Move',trigger:'timer',timerSeconds:1,encounterName:'',cinematicCue:{...cue,effects,actor}}];
 const prepared=await attachNativeCampaignMission(project,'startup',false);
 const {module}=await reviewNativeCampaignMission(JSON.parse(JSON.stringify(prepared)));
 const scene=module.content.split('(script static void gs_scene_1')[1].split('(camera_control false)')[0];
 expect(module.content).toMatch(/\(sleep 60\)\s+\(gs_scene_1\)/);
 expect(scene).toContain('(custom_animation gs_scene_1_unit "characters\\grunt\\grunt" "stand pistol idle" true)');
 expect(scene).toContain('(unit_stop_custom_animation gs_scene_1_unit)');
 expect(()=>missionCinematicShots(studio,{cinematicCue:{...cue,actor:{...actor,clip:'bad" clip'}}})).toThrow(/compatible native/);
 expect(scene).toContain('(fade_in 0 0 0 15)');
 expect(scene).toContain('(fade_in 1 1 1 9)');
 expect(scene).toContain('(fade_out 0 0 0 15)');
 expect(scene).toMatch(/\(fade_in 0 0 0 0\)\s+\(cinematic_show_letterbox false\)\s*$/);
 expect([...scene.matchAll(/\(sleep (\d+)\)/g)].map(m=>+m[1])).toEqual([12,12,6,15,15]);
 expect(scene).toContain('(> gs_scene_1_left 12)');
 expect(scene).toContain('(not (unit_is_playing_custom_animation gs_scene_1_unit))');
 expect(scene.match(/\(custom_animation gs_scene_1_unit/g)).toHaveLength(2);
 studio.shots[2].durationMs=900;
 expect(()=>missionCinematicShots(studio,studio.missions[0])).toThrow(/inside the selected shots/);
 expect(()=>copySceneEffects(studio,{...cue,lastShotId:'b'})).toThrow(/inside the selected shots/);
});

it('authors per-objective shot ranges without forcing an intro or bypassing conditional success',async()=>{
 const project=campaignDraft();project.history=[];
 project.studio!.shots=[{id:'approach',name:'Approach',durationMs:1000,cameraPosition:[0,-4,3],lookAt:[4,0,1],fov:60,subtitle:''},
  {id:'ending',name:'Ending',durationMs:1500,cameraPosition:[25,0,3],lookAt:[29,0,1],fov:70,subtitle:'',easing:'cut'}];
 project.studio!.missions=[{id:'first',title:'Insertion',objective:'Move out',trigger:'timer',timerSeconds:1,encounterName:'',cinematicCue:{firstShotId:'approach',lastShotId:'approach',phase:'start'}},
  {id:'finish',title:'Return',objective:'Finish',trigger:'timer',timerSeconds:1,encounterName:'',completeMission:true,cinematicCue:{firstShotId:'ending',lastShotId:'ending',phase:'complete'}}];
 expect(validateCreatorStudio(project.studio!)).toEqual([]);expect(missionCinematicShots(project.studio!,project.studio!.missions[0]).map(shot=>shot.id)).toEqual(['approach']);expect(missionCameraUsers(project.studio!,'approach').map(beat=>beat.id)).toEqual(['first']);
 const duplicateIntro=exportHaloCeMission(project.studio!,{cinematicIntro:true,preparedCinematics:true});
 expect(duplicateIntro.warnings.join(' ')).toContain('full intro includes all objective scenes');
 expect(exportHaloCeMission(project.studio!,{preparedCinematics:true}).warnings.join(' ')).not.toContain('full intro includes');
 const original=JSON.stringify(project),prepared=await attachNativeCampaignMission(project,'startup',false),review=await reviewNativeCampaignMission(prepared);expect(JSON.stringify(project)).toBe(original);
 expect(review.binding.cinematicIntro).toBe(false);expect(review.binding.cinematic).toEqual(project.studio!.shots);const content=review.module.content;
 expect(content).not.toContain('(script static void gs_cinematic');expect(content).toContain('(script static void gs_scene_1');expect(content).toContain('(camera_set gs_cs_002 0)');expect(content.slice(content.indexOf('(script dormant gs_mission')).indexOf('(gs_scene_1)')).toBeLessThan(content.slice(content.indexOf('(script dormant gs_mission')).indexOf('(sleep 30)'));expect(content.indexOf('(gs_scene_2)')).toBeLessThan(content.indexOf('(game_won)'));
 let history=historyReducer({...initialHistory,current:project},{type:'edit',project:prepared,description:'Prepare mission scenes'});history=historyReducer(history,{type:'undo'});expect(history.current).toEqual(project);history=historyReducer(history,{type:'redo'});expect((await reviewNativeCampaignMission(JSON.parse(JSON.stringify(history.current)))).binding).toEqual(review.binding);
 const deleted=structuredClone(project);deleted.studio!.shots.shift();expect(validateCreatorStudio(deleted.studio!).join(';')).toMatch(/existing first and last/);
 const inverted=structuredClone(project);inverted.studio!.missions[0].cinematicCue!.firstShotId='ending';expect(validateCreatorStudio(inverted.studio!).join(';')).toMatch(/timeline order/);
 const unsafe=structuredClone(project);(unsafe.studio!.missions[0].cinematicCue as any).phase='(game_won)';expect(validateCreatorStudio(unsafe.studio!).join(';')).toMatch(/Invalid mission camera scene/);
 const named=structuredClone(project);named.studio!.shots[0].name='  (sleep_until gs_logic_ready 1)';const combined=await attachNativeCampaignMission(named,'startup',true);const generated=(await reviewNativeCampaignMission(combined)).module.content;
 const flow=generated.slice(generated.indexOf('(script dormant gs_mission'));expect(flow).toContain('  (sleep_until gs_logic_ready 1)\r\n  (sleep_until (> (list_count (players)) 0) 1)\r\n  (gs_cinematic)');
 expect(generated.split('(script static void gs_scene_1')[1].split('(script static void gs_scene_2')[0]).not.toMatch(/^  \(gs_cinematic\)/m);
 const recording=structuredClone(project);recording.studio!.engineMachinima={enabled:true,playback:'sequence',autoStart:false};await expect(attachNativeCampaignMission(recording,'manual',false)).rejects.toThrow(/both would own/);
 const hud=structuredClone(project.studio!);hud.missions[0].hudObjective=true;hud.missions[0].hudText='Move out';const entry=exportHaloCeMission(hud).content;expect(entry.indexOf('(gs_scene_1)')).toBeLessThan(entry.indexOf('(hud_set_objective_text gs_mission_obj_1)'));
 const source=structuredClone(project.studio!);source.missions[0].conditionVolume='gate';const conditional=exportHaloCeMission(source).content;expect(conditional.indexOf('(if (volume_test_objects gate (players))')).toBeLessThan(conditional.indexOf('(gs_scene_1)'));
 source.missions[0]={...source.missions[0],trigger:'escort',triggerRef:'rally',encounterName:'marines',escortFailure:'continue',cinematicCue:{firstShotId:'approach',lastShotId:'ending',phase:'complete'}};const rescued=exportHaloCeMission(source).content;expect(rescued.indexOf('(if (not gs_result_1_failed) (begin')).toBeLessThan(rescued.indexOf('(gs_scene_1)'));
});

it('connects Forerunner Black Echo to real ownership and settled-return source without replacing the blueprint or user modules',async()=>{
 const project=campaignDraft();project.history=[];project.quickForge!.runtimeId='haloCustomEdition';let id=0;const connected=connectBlackEchoObjectives(project,()=> 'native_echo_'+(++id));
 let history=historyReducer({...initialHistory,current:project},{type:'edit',project:connected,description:'Connect native Black Echo objectives'});history=historyReducer(history,{type:'undo'});expect(history.current?.studio!.missions).toHaveLength(0);history=historyReducer(history,{type:'redo'});expect(history.current?.studio!.missions).toEqual(connected.studio!.missions);
 expect(project.studio!.missions).toHaveLength(0);expect(connected.studio!.missions[0].trigger).toBe('deviceActivated');expect(connected.studio!.missions[0].triggerRef).toBe('extraction_deploy');expect(connected.studio!.missions[3].trigger).toBe('weaponOwned');expect(connected.studio!.missions[6].trigger).toBe('forerunnerExtractionSettled');
 expect(connected.quickForge!.logic!.handwrittenSources).toEqual(project.quickForge!.logic!.handwrittenSources);
 const beats=connected.studio!.missions;expect(()=>exportHaloCeMission(connected.studio!)).toThrow(/Forerunner/);
 expect(beats[4].conditionVisitDuring).toBe(beats[3].id);
 expect(connectBlackEchoObjectives(connected,()=> 'unused')).toBe(connected);
 const areas=connected.quickForge!.logic!.triggers;
 const pickup=areas.find(area=>area.nativeName==='be_artifact')!,detour=areas.find(area=>area.nativeName==='be_containment')!;
 expect(detour.position[0]-detour.dimensions[0]/2).toBeGreaterThan(pickup.position[0]+pickup.dimensions[0]/2);
 for(const patch of [{conditionVisitDuring:beats[5].id},{conditionGroup:'shared'},{conditionVolume:undefined},{squadNumber:1}]){
  const invalid=structuredClone(connected);Object.assign(invalid.studio!.missions[4],patch);
  expect(validateCreatorStudio(invalid.studio!)).toContainEqual(expect.stringContaining('earlier unconditional weapon collection'));
 }
 beats[3].weaponPath='weapons/technology';const output=exportHaloCeMission(connected.studio!,{forerunner:true});
 expect(output.content).toContain('(unit_has_weapon (unit (list_get (players) gs_collector_4)) "weapons\\technology")');
 const visit='(if (volume_test_objects be_containment (players)) (set gs_visit_5 true))';
 const pickupPoll='(unit_has_weapon (unit (list_get (players) gs_collector_4))';
 expect(output.content).toContain('(global boolean gs_visit_5 false)');
 expect(output.content.split('volume_test_objects be_containment').length).toBe(2);
 expect(output.content.indexOf('(set gs_visit_5 false)')).toBeLessThan(output.content.indexOf(visit));
 expect(output.content.indexOf(visit)).toBeLessThan(output.content.indexOf(pickupPoll));
 expect(output.content.indexOf('(if gs_visit_5 (begin')).toBeGreaterThan(output.content.indexOf(pickupPoll));
 expect(output.content).toContain('(script dormant forerunner_extraction_complete');expect(output.content).not.toContain('gs_complete_4');expect(output.content).not.toContain('gs_complete_7');
 expect(output.content.indexOf('(device_set_power extraction_activate 0)')).toBeLessThan(output.content.indexOf('(ai_place be_marines)'));
 expect(output.content.indexOf('(device_set_power extraction_activate 1)')).toBeGreaterThan(output.content.indexOf('(ai_place be_defense)'));
 expect(output.content).not.toContain('(game_won)');expect(output.dependencies).toContain('weapon:weapons/technology');
 const serialized=JSON.parse(JSON.stringify(connected));expect(validateCreatorStudio(serialized.studio)).toEqual([]);
 expect(serialized.studio.missions[3].weaponPath).toBe('weapons/technology');
 connected.quickForge!.campaignEncounters=['be_marines','be_covenant','be_flood','be_defense'].map(name=>({name,actorPath:'characters/grunt/grunt minor plasma pistol',position:[0,0,0],count:1,spacing:1,startActive:false}));
 connected.quickForge!.placements??=[];connected.quickForge!.placements.push({id:'tech',tagClass:'weap',tagPath:'weapons/technology'} as never);
 await expect(attachNativeCampaignMission(connected,'startup')).rejects.toThrow(/forerunner_extraction/);
 for(const [name,powered]of [['extraction_deploy',true],['extraction_activate',false]] as const){connected.quickForge!.placements.push({id:name,tagClass:'ctrl',tagPath:'devices/terminal',position:name==='extraction_deploy'?[2,3,1]:[10,3,1]} as never);connected.quickForge!.logic!.devices.push({placementId:name,nativeName:name,powered,initialPosition:0} as never);}
 for(const name of ['extraction_zone','extraction_return'])connected.quickForge!.logic!.triggers.push({id:name,nativeName:name,name,position:name==='extraction_return'?[2,3,1]:[10,3,1],rotation:[0,0,0],dimensions:name==='extraction_return'?[8,8,4]:[2,2,3]} as never);
 const prepared=await attachNativeCampaignMission(connected,'startup'),review=await reviewNativeCampaignMission(JSON.parse(JSON.stringify(prepared)));
 expect(review.binding.missions[3].weaponPath).toBe('weapons/technology');expect(review.binding.missions[4].conditionVisitDuring).toBe(beats[3].id);expect(sameMissionData(review.binding.missions,beats)).toBe(true);expect(review.binding.missions[6].trigger).toBe('forerunnerExtractionSettled');
 const legacy=structuredClone(connected);legacy.quickForge!.runtimeId='mccSteam';await expect(attachNativeCampaignMission(legacy,'startup')).rejects.toThrow(/legacy/);
 const starting=structuredClone(connected);starting.studio!.missions[3].weaponPath=starting.quickForge!.startingProfile!.primaryWeapon;starting.quickForge!.placements[0].tagPath=starting.studio!.missions[3].weaponPath!;await expect(attachNativeCampaignMission(starting,'startup')).rejects.toThrow(/starting equipment/);
});
it('powers the selected native faction control for normal and early evacuation',()=>{
 const studio=emptyCreatorStudio();
 studio.missions=[
  {id:'arrival',title:'Arrive',objective:'Reach the field',trigger:'triggerVolume',triggerRef:'extraction_spirit_zone',encounterName:''},
  {id:'return',title:'Return',objective:'Bank gear',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_spirit_activate',encounterName:''},
 ];
 for(const earlyExtraction of [false,true]){
  studio.missions[1].earlyExtraction=earlyExtraction;
  const result=recoveredCampaignMission(studio,'startup',true);
  expect(result.dependencies).toContain('forerunner_extraction:extraction_spirit_activate');
  expect(result.content).toContain('(device_set_power extraction_spirit_activate 0)');
  expect(result.content).toContain('(device_set_power extraction_spirit_activate 1)');
  expect(result.content).not.toContain('(device_set_power extraction_activate');
  expect(result.content).toContain('(script dormant forerunner_extraction_complete');
  if(earlyExtraction)expect(result.content).toMatch(/\(script dormant gs_optional_contracts\r?\n  ;[^\r\n]+\r?\n  \(sleep 1\)\r?\n\)/);
 }
 studio.missions[1].triggerRef='extraction_wrong_activate';
 expect(()=>recoveredCampaignMission(studio,'startup',true)).toThrow(/supported Forerunner evacuation control/);
});
it('refuses injected collection paths and early or conditional Forerunner settlement',()=>{
 const studio=emptyCreatorStudio();studio.missions=[{id:'collect',title:'Collect',objective:'Acquire',trigger:'weaponOwned',weaponPath:'bad" ) (ai_erase_all)',encounterName:''}];expect(()=>exportHaloCeMission(studio)).toThrow();
 studio.missions=[{id:'settle',title:'Return',objective:'Settle',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:'',conditionVolume:'branch'}];expect(()=>exportHaloCeMission(studio,{forerunner:true})).toThrow(/unconditional/);
});

it('recovered mission encounters use actual native source instead of stale imported cache names',()=>{
 const source={...emptyCreatorStudio(),missions:[{id:'one',title:'Clear',objective:'Clear',trigger:'encounterCleared' as const,encounterName:'guards/patrol'}]},script=exportHaloCeMission(source);
 const squads=[{encounter:0,encounterName:'guards',name:'patrol'}];expect(inspectScenarioBindings([script],null,null,[],[],[],squads).find(row=>row.dependency.startsWith('ai_encounter:'))?.status).toBe('presentInNativeSource');
 expect(inspectScenarioBindings([script],null,null,[],[],[],[]).find(row=>row.dependency.startsWith('ai_encounter:'))?.status).toBe('absentInNativeSource');
 expect(inspectScenarioBindings([script],null,null,[],[],[],[...squads,{...squads[0],encounter:1}]).find(row=>row.dependency.startsWith('ai_encounter:'))?.status).toBe('absentInNativeSource');
});

it('authors and connects the complete recovered Black Echo blueprint without replacing native content',()=>{
 const project=campaignDraft();project.history=[];project.quickForge=null;project.source={sha256:'c'.repeat(64)} as Project['source'];project.builds=[{id:'source',status:'validated',target:'gbx-custom'}] as Project['builds'];
 const box={forward:[1,0,0],up:[0,0,1],corner:[0,0,0],dimensions:[4,4,4]};
 const names=['be_marines','be_covenant','be_flood','be_defense'];
 const source={projectId:project.id,buildId:'source',class:'scnr',sourceTarget:'gbx-custom',canAppendEncounter:true,tagSha256:'a'.repeat(64),protectedSquadEncounters:[],scenarioVolumes:['be_insert','be_survivors','be_artifact','be_containment','be_extract','extraction_return','extraction_zone'].map(name=>({name,kind:1,geometry:box})),scenarioDevices:['extraction_deploy','extraction_activate'].map(name=>({name,class:'ctrl'})),scenarioSquads:names.map((encounterName,encounter)=>({encounter,encounterName,name:'squad'})),missionSource:{encounters:names.map(name=>({name,initiallyCreated:false})),weapons:[]}} as unknown as NativeTagContext;
 const before=JSON.stringify(project),native=JSON.stringify(source);let id=0;const draft=addBlackEchoDraft(project,()=>`recovered_${++id}`,source);expect(draft.studio!.missions).toHaveLength(7);expect(draft.quickForge).toBeNull();expect(JSON.stringify(project)).toBe(before);expect(JSON.stringify(source)).toBe(native);
 const connected=connectBlackEchoObjectives(draft,()=>`unused_${++id}`,source);expect(connected.studio!.missions.map(beat=>beat.id)).toEqual(draft.studio!.missions.map(beat=>beat.id));expect(connected.studio!.missions[3].trigger).toBe('weaponOwned');expect(connected.studio!.missions[6].trigger).toBe('forerunnerExtractionSettled');expect(connected.source).toBe(project.source);expect(connected.builds).toBe(project.builds);
 const withPelican={...source,scenarioDevices:[...source.scenarioDevices!,{name:'extraction_pelican',class:'vehi'} as NonNullable<NativeTagContext['scenarioDevices']>[number]]};
 const unsc=connectBlackEchoObjectives(draft,()=>'',withPelican);
 expect(unsc.studio!.missions[0]).toMatchObject({id:draft.studio!.missions[0].id,trigger:'triggerVolume',triggerRef:'extraction_zone',transportInsertion:'pelican'});
 expect(connectBlackEchoObjectives(unsc,()=>'',withPelican)).toBe(unsc);
 const nativeMission=structuredClone(unsc.studio!);nativeMission.missions[3].weaponPath='weapons/technology';
 const script=exportHaloCeMission(nativeMission,{forerunner:true});
 expect(script.content).toContain('(sleep_until gs_pelican_player_arrived 1)');
 expect(script.dependencies).toContain('transport_arrival:pelican:extraction_zone');
 expect(connectBlackEchoObjectives(connected,()=>'',withPelican).studio!.missions[0].transportInsertion).toBe('pelican');
 const custom=structuredClone(connected);custom.studio!.missions[0].objective='Custom arrival instruction';
 expect(connectBlackEchoObjectives(custom,()=>'',withPelican).studio!.missions[0]).toEqual(custom.studio!.missions[0]);
 const broken=structuredClone(source);broken.scenarioVolumes!.pop();expect(()=>connectBlackEchoObjectives(draft,()=>'',broken)).toThrow(/extraction pad/);
 const covenantDraft=addBlackEchoDraft(project,()=> 'spirit_'+(++id),source,defaultBlackEchoOptions('covenant'));
 expect(()=>connectBlackEchoObjectives(covenantDraft,()=>'',source)).toThrow(/native arrival pad: spirit_zone/);
 const field={...source.scenarioVolumes![0],name:'spirit_zone'},withSpirit={...source,scenarioVolumes:[...source.scenarioVolumes!,field]};
 const ambiguous={...withSpirit,scenarioVolumes:[...withSpirit.scenarioVolumes,{...field,name:'SPIRIT_ZONE',geometry:null}]};
 expect(()=>connectBlackEchoObjectives(covenantDraft,()=>'',ambiguous)).toThrow(/native arrival pad: spirit_zone/);
 const cov=connectBlackEchoObjectives(covenantDraft,()=>'',withSpirit);
 expect(cov.studio!.missions[0]).toMatchObject({id:covenantDraft.studio!.missions[0].id,trigger:'triggerVolume',triggerRef:'spirit_zone',transportInsertion:'spirit'});
 expect(connectBlackEchoObjectives(cov,()=>'',withSpirit)).toBe(cov);
 const dedicated=structuredClone(withSpirit);
 dedicated.scenarioDevices![1].name='extraction_spirit_activate';
 dedicated.scenarioVolumes=dedicated.scenarioVolumes!.filter(row=>row.name!=='extraction_zone');
 dedicated.scenarioVolumes.push({...field,name:'extraction_spirit_zone'});
 const connectedDedicated=connectBlackEchoObjectives(covenantDraft,()=>'',dedicated);
 expect(connectedDedicated.studio!.missions[0]).toMatchObject({triggerRef:'extraction_spirit_zone',transportInsertion:'spirit'});
 expect(connectedDedicated.studio!.missions[6].triggerRef).toBe('extraction_spirit_activate');
 expect(connectBlackEchoObjectives(connectedDedicated,()=>'',dedicated)).toBe(connectedDedicated);
 const partial={...dedicated,scenarioDevices:[dedicated.scenarioDevices![0]]};
 expect(()=>connectBlackEchoObjectives(covenantDraft,()=>'',partial)).toThrow(/extraction control: extraction_spirit_activate/);
 expect(JSON.stringify(covenantDraft.studio!.missions[0])).not.toContain('spirit_zone');
 for(const kind of ['active','recipe','missing','stale','malformed'] as const){const bad=structuredClone(source);if(kind==='active')bad.missionSource!.encounters[0].initiallyCreated=true;if(kind==='recipe')bad.protectedSquadEncounters=['be_marines'];if(kind==='missing')bad.scenarioVolumes!.shift();if(kind==='stale')bad.buildId='other';if(kind==='malformed')bad.missionSourceIssue='Unreadable profile';expect(()=>addBlackEchoDraft(project,()=>'',bad)).toThrow();}
 expect(()=>connectBlackEchoObjectives(draft,()=>'',{...source,sourceTarget:'mcc-cea'})).toThrow(/CE609/);
 let history=historyReducer({...initialHistory,current:project},{type:'edit',project:connected,description:'Author recovered Black Echo'});history=historyReducer(history,{type:'undo'});expect(history.current).toEqual(project);history=historyReducer(history,{type:'redo'});expect(JSON.parse(JSON.stringify(history.current)).studio.missions).toEqual(connected.studio!.missions);
});

it('authors independent native squad operations without rewriting literals or shared inventory',()=>{
 const studio=emptyCreatorStudio();studio.missions=[
 {id:'start',title:'Deploy',objective:'Deploy',trigger:'deviceActivated',triggerRef:'extraction_deploy',encounterName:'',squadNumber:1},
 {id:'escort',title:'Rescue',objective:'Rescue',trigger:'escort',encounterName:'marines',triggerRef:'rally',escortFailure:'continue',squadNumber:1},
 {id:'branch',title:'Return',objective:'Return',trigger:'triggerVolume',triggerRef:'rally',encounterName:'',conditionResult:{beatId:'escort',failed:false},conditionVolume:'rally',conditionGroup:'branch',squadNumber:1},
 {id:'pickup',title:'Collect gs_mission',objective:'Collect',trigger:'weaponOwned',weaponPath:'weapons/gs_mission',encounterName:'',squadNumber:1},
 {id:'end',title:'Extract',objective:'Extract',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:'',squadNumber:1},
 {id:'other',title:'Wait',objective:'Wait',trigger:'manual',encounterName:'',squadNumber:2},
 {id:'other-end',title:'Extract',objective:'Extract',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:'',squadNumber:2}];
 expect(validateCreatorStudio(studio)).toEqual([]);
 expect(()=>exportHaloCeMission(studio)).toThrow(/Forerunner/);
 const script=exportHaloCeMission(studio,{forerunner:true});
 expect(script.content).toContain('(script static object_list forerunner_squad_01_players (list_get (players) 32767))');
 expect(script.content).toContain('(script continuous gs_sq01_mission');
 expect(script.content).toContain('(script continuous forerunner_squad_02_complete');
 expect(script.content).toContain('(script static void gs_sq02_complete_6');
 expect(script.content).toContain('(set gs_sq01_result_2_done false)');
 expect(script.content).toContain('(set gs_sq01_collected_4 false)');
 expect(script.content).toContain('(and gs_sq01_result_2_done (not gs_sq01_result_2_failed))');
 expect(script.content).toContain('(ai_follow_target_unit marines (unit (list_get (forerunner_squad_01_players) 0)))');
 expect(script.content).toContain('"weapons\\gs_mission"');
 expect(script.content).toContain('; 4: Collect gs_mission');
 expect(script.content).toContain('(device_group_set extraction_squad_01_ready 1)');
 expect(script.content).toContain('(device_group_set extraction_squad_02_ready 0)');
 expect(script.content).toContain('(and gs_sq01_running (not gs_sq01_settled_5)');
 expect(script.content).toContain('(if gs_sq01_settled_5 (sleep_until (or (= (list_count (forerunner_squad_01_players)) 0) (< (device_group_get extraction_squad_01_ready) 0.5)) 1))');
 expect(sameMissionData([{...studio.missions[0],allowSharedPresentation:undefined}],[{...studio.missions[0],allowSharedPresentation:null}])).toBe(true);
 expect(script.content).toContain('(if gs_sq01_aborted (sleep_until (= (list_count (forerunner_squad_01_players)) 0) 1))');
 expect(script.content).not.toMatch(/device_set_power|ai_set_team|ai_allegiance|game_save|game_won/);
 expect(script.dependencies).toEqual(expect.arrayContaining(['forerunner_squad:01','forerunner_squad:02','weapon:weapons/gs_mission']));
 expect(script.warnings.join(' ')).not.toMatch(/not independent squad|No .*independent squad quest/);
 const saved=JSON.parse(JSON.stringify(studio));expect(exportHaloCeMission(saved,{forerunner:true})).toEqual(script);
});
it('binds a single Forerunner opening briefing without opting into shared HUD',()=>{
 const studio=emptyCreatorStudio();studio.missions=[{id:'fight',title:'Fight',objective:'Fight',trigger:'encounterCleared',encounterName:'guards',squadNumber:1},{id:'end',title:'End',objective:'End',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:'',squadNumber:1}];
 const generate=()=>exportHaloCeMission(studio,{forerunner:true});
 const original=structuredClone(studio.missions);
 studio.missions[0].squadBriefing=true;
 expect(sameMissionData(original,studio.missions)).toBe(false);
 expect(generate().content).not.toContain('hud_set_objective_text');
 studio.missions[1].squadBriefing=true;expect(generate).toThrow(/one terminal briefing/);
 delete studio.missions[1].squadBriefing;
 studio.missions[0].objective='a'.repeat(81);expect(generate).toThrow(/80/);
});
it('refuses unsafe squad mission ownership and preserves the authored source fields',()=>{
 const studio=emptyCreatorStudio();studio.missions=[{id:'fight',title:'Fight',objective:'Fight',trigger:'encounterCleared',encounterName:'guards',squadNumber:1},{id:'end',title:'End',objective:'End',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:'',squadNumber:1}];
 const generate=()=>exportHaloCeMission(studio,{forerunner:true});
 studio.missions[0].hudObjective=true;studio.missions[0].hudText='Fight';expect(generate).toThrow(/Explicitly allow/);studio.missions[0].allowSharedPresentation=true;expect(generate().content).toContain('(hud_set_objective_text gs_mission_obj_1)');
 studio.missions[0].checkpoint=true;expect(generate).toThrow(/shared world/);delete studio.missions[0].checkpoint;
 studio.missions.push({...studio.missions[0],id:'collision',encounterName:'GUARDS/patrol',squadNumber:2},{...studio.missions[1],id:'end2',squadNumber:2});expect(generate).toThrow(/encounter spawn/);
 studio.missions.splice(2);studio.missions[0].conditionResult={beatId:'end',failed:false};expect(generate).toThrow();delete studio.missions[0].conditionResult;
 studio.missions[1].trigger='manual';expect(generate).toThrow(/final native settled/);
 expect(studio.missions[0].hudText).toBe('Fight');
});

it('authors personal native flag guidance with body-change and settlement cleanup',()=>{
 const studio=emptyCreatorStudio();studio.missions=[{id:'area',title:'Reach',objective:'Reach',trigger:'triggerVolume',triggerRef:'rally',encounterName:'',squadNumber:1,guidance:{flag:'objective',height:1}},{id:'end',title:'Return',objective:'Return',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:'',squadNumber:1,guidance:{flag:'hub',height:2}}];
 const output=exportHaloCeMission(studio,{forerunner:true});expect(output.dependencies).toEqual(expect.arrayContaining(['cutscene_flag:objective','cutscene_flag:hub']));
 expect(output.content).toContain('(script static void gs_sq01_nav_update');
 expect(output.content).toContain('(activate_nav_point_flag default gs_sq01_nav_viewer objective 1)');
 expect(output.content).toContain('(deactivate_nav_point_flag gs_sq01_nav_viewer hub)');
 expect(output.content).toContain('(set gs_sq01_nav_5 (unit (list_get gs_sq01_nav_members 5)))');
 expect(output.content).not.toContain('(list_get gs_sq01_nav_members 6)');
 expect(output.content).toContain('(!= gs_sq01_nav_0 (unit (list_get gs_sq01_nav_members 0)))');
 const update=output.content.slice(output.content.indexOf('(script static void gs_sq01_nav_update'));expect(update.indexOf('(set gs_sq01_nav_viewer gs_sq01_nav_5)')).toBeLessThan(update.indexOf('(gs_sq01_nav_show)'));
 expect(output.content).toContain('(<= (list_count gs_sq01_nav_members) 6)');
 expect(output.content).toContain('(if gs_sq01_aborted (set gs_sq01_nav_stage 0))');
 expect(output.content).toContain('(set gs_sq01_nav_members (forerunner_squad_01_players))');
 const callback=output.content.slice(output.content.indexOf('(script continuous forerunner_squad_01_complete'));expect(callback.indexOf('(set gs_sq01_nav_stage 0)')).toBeLessThan(callback.indexOf('(set gs_sq01_settled_2 true)'));
 expect(exportHaloCeMission(JSON.parse(JSON.stringify(studio)),{forerunner:true})).toEqual(output);
 studio.missions.forEach(beat=>delete beat.squadNumber);
 const shared=exportHaloCeMission(studio,{forerunner:true});
 expect(shared.content).toContain('(set gs_nav_members (players))');
 expect(shared.content).not.toMatch(/forerunner_squad_|gs_running|gs_aborted/);
 const wake=shared.content.slice(shared.content.indexOf('(script dormant forerunner_extraction_complete'),shared.content.indexOf('(script static void gs_nav_hide'));
 expect(wake).toMatch(/set gs_nav_stage 0[\s\S]*set gs_settled_2 true/);
 expect(()=>exportHaloCeMission(studio)).toThrow(/Forerunner mission export/);
 studio.missions[0].guidance!.flag='bad ) (quit';expect(()=>exportHaloCeMission(studio,{forerunner:true})).toThrow();
});

it('authors object guidance that waits for targets and removes the previous binding before replacement',()=>{
 const studio=emptyCreatorStudio();studio.missions=[{id:'pickup',title:'Collect',objective:'Collect',trigger:'weaponOwned',encounterName:'',weaponPath:'weapons/technology',squadNumber:1,guidance:{object:'technology',height:1}},{id:'end',title:'Return',objective:'Return',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:'',squadNumber:1,guidance:{object:'extraction_pelican',height:3}}];
 const output=exportHaloCeMission(studio,{forerunner:true});expect(output.dependencies).toEqual(expect.arrayContaining(['waypoint_object:technology','waypoint_object:extraction_pelican']));
 expect(output.content).toContain('(global object gs_sq01_nav_previous none)');
 expect(output.content).toContain('(set gs_sq01_nav_target extraction_pelican)');
 expect(output.content).toContain('(!= gs_sq01_nav_target gs_sq01_nav_previous)');
 expect(output.content).toContain('(deactivate_nav_point_object gs_sq01_nav_viewer gs_sq01_nav_previous)');
 expect(output.content).toContain('(and (= gs_sq01_nav_stage 1) (!= gs_sq01_nav_target none))');
 expect(output.content).toContain('(activate_nav_point_object default gs_sq01_nav_viewer gs_sq01_nav_target 3)');
 const update=output.content.slice(output.content.indexOf('(script static void gs_sq01_nav_update'));expect(update.indexOf('(gs_sq01_nav_hide)')).toBeLessThan(update.indexOf('(set gs_sq01_nav_previous gs_sq01_nav_target)'));expect(update.indexOf('(set gs_sq01_nav_previous gs_sq01_nav_target)')).toBeLessThan(update.indexOf('(gs_sq01_nav_show)'));
 expect(output.content).not.toContain('(object_create technology)');
 expect(exportHaloCeMission(JSON.parse(JSON.stringify(studio)),{forerunner:true})).toEqual(output);
 const invalid=structuredClone(studio);invalid.missions[0].guidance={flag:'both',object:'technology',height:1};expect(()=>exportHaloCeMission(invalid,{forerunner:true})).toThrow();
 expect(sameMissionData([{...studio.missions[0],guidance:{flag:null,object:'technology',height:1}}],[studio.missions[0]])).toBe(true);
});


it('authors faction-specific native Black Echo roles and per-encounter teams without changing original source or global alliances',()=>{
 let id=0;const project=campaignDraft();project.history=[];project.quickForge!.runtimeId='haloCustomEdition';const options=defaultBlackEchoOptions('covenant'),draft=addBlackEchoDraft(project,()=> 'cov_'+(++id),null,options),connected=connectBlackEchoObjectives(draft,()=> 'unused');
 const beats=connected.studio!.missions;
 expect(beats[0]).toMatchObject({id:draft.studio!.missions[0].id,trigger:'triggerVolume',triggerRef:'spirit_zone',transportInsertion:'spirit'});
 expect(connectBlackEchoObjectives(connected,()=> 'unused')).toBe(connected);
 const old=structuredClone(connected);Object.assign(old.studio!.missions[0],{trigger:'deviceActivated',triggerRef:'extraction_deploy',transportInsertion:null,objective:'Activate the native deployment terminal to begin the operation. Runtime insertion and physical flight remain separate gameplay checks.'});
 expect(connectBlackEchoObjectives(old,()=> 'unused').studio!.missions[0]).toMatchObject({id:beats[0].id,triggerRef:'spirit_zone',transportInsertion:'spirit'});
 old.studio!.missions[0].objective='Activate the terminal to signal the guard squad.';
 expect(connectBlackEchoObjectives(old,()=> 'unused')).toBe(old);
 const ownPad=structuredClone(connected);ownPad.studio!.missions[0].triggerRef='creator_spirit_pad';
 expect(connectBlackEchoObjectives(ownPad,()=> 'unused')).toBe(ownPad);
 beats[3].weaponPath='weapons/technology';expect(beats[1].encounterName).toBe('be_covenant');expect(beats[2].encounterName).toBe('be_marines');expect(beats[1].encounterTeam).toBe('covenant');expect(beats[2].encounterTeam).toBe('human');expect(beats[4].encounterTeam).toBe('flood');expect(beats[1].hudText).toBe('Rescue stranded Covenant');
 const output=exportHaloCeMission(connected.studio!,{forerunner:true});expect(output.content).toContain('(ai_set_team be_covenant covenant)');expect(output.content).toContain('(ai_set_team be_marines human)');expect(output.content.indexOf('(sleep_until gs_spirit_player_arrived 1)')).toBeGreaterThan(-1);expect(output.content.indexOf('(sleep_until gs_spirit_player_arrived 1)')).toBeLessThan(output.content.indexOf('(ai_place be_covenant)'));expect(output.content).not.toContain('(ai_allegiance');expect(output.content.indexOf('(ai_place be_covenant)')).toBeLessThan(output.content.indexOf('(ai_set_team be_covenant covenant)'));
 let history=historyReducer({...initialHistory,current:project},{type:'edit',project:connected,description:'Author Covenant operation'});history=historyReducer(history,{type:'undo'});expect(history.current).toEqual(project);history=historyReducer(history,{type:'redo'});expect(JSON.parse(JSON.stringify(history.current)).studio.missions).toEqual(beats);expect(connected.quickForge!.logic!.handwrittenSources).toEqual(project.quickForge!.logic!.handwrittenSources);
 const source=structuredClone(connected.studio!);source.missions[1].encounterTeam='source';const preserved=exportHaloCeMission(source,{forerunner:true});expect(preserved.content).not.toContain('(ai_set_team be_covenant');expect(sameMissionData(source.missions,source.missions.map(beat=>({...beat,encounterTeam:beat.encounterTeam??null})))).toBe(true);
 const wrong=structuredClone(source);wrong.missions[0].encounterTeam='human';expect(validateCreatorStudio(wrong)).not.toEqual([]);expect(()=>blackEchoMission(()=> 'bad',{...options,rescue:options.facility})).toThrow(/nonconflicting/);
});


it('reviews reapplies and regenerates explicit encounter teams without losing source or history',async()=>{
 const project=campaignDraft();project.history=[];project.quickForge!.campaignEncounters=[{name:'guards',actorPath:'characters/grunt/grunt minor plasma pistol',position:[0,0,0],startActive:false,count:2,spacing:1,difficulty:{normal:1,insane:2}}];project.quickForge!.logic!.triggers=[{id:'rally',nativeName:'rally',name:'Rally',position:[0,0,0],rotation:[0,0,0],dimensions:[4,4,4],visible:true,locked:false}];
 project.studio!.missions=[{id:'rescue',title:'Rescue',objective:'Escort the survivors',trigger:'escort',encounterName:'guards',encounterTeam:'covenant',triggerRef:'rally',minimumSurvivors:1,escortFailure:'continue',conditionVolume:'rally',conditionOutside:true}];
 const original=JSON.stringify(project),prepared=await attachNativeCampaignMission(project,'startup'),saved=JSON.parse(JSON.stringify(prepared)) as Project,review=await reviewNativeCampaignMission(saved);expect(review.binding.missions).toEqual(project.studio!.missions);expect(review.module.content).toContain('(ai_set_team guards covenant)');expect(JSON.stringify(project)).toBe(original);
 const local=structuredClone(saved);local.studio!.missions[0].encounterTeam='human';local.studio!.missions[0].minimumSurvivors=1;const snapshot=await reviewNativeCampaignMission(local);const stale={...local,studio:{...local.studio!,missions:local.studio!.missions.map(beat=>({...beat,encounterTeam:'flood' as const}))}};expect(()=>applyNativeCampaignMission(stale,snapshot)).toThrow(/changed after review/);const accepted=applyNativeCampaignMission(local,snapshot);expect(accepted.studio!.missions[0].encounterTeam).toBe('covenant');expect(accepted.quickForge).toBe(local.quickForge);
 let history=historyReducer({...initialHistory,current:local},{type:'edit',project:accepted,description:'Use reviewed attached mission data'});history=historyReducer(history,{type:'undo'});expect(history.current!.studio!.missions[0].encounterTeam).toBe('human');history=historyReducer(history,{type:'redo'});expect(history.current!.studio!.missions[0].encounterTeam).toBe('covenant');expect((await reviewNativeCampaignMission(JSON.parse(JSON.stringify(history.current)))).binding.missions).toEqual(project.studio!.missions);
 for(const team of ['source','human','covenant','flood',null,undefined] as const){const revised=structuredClone(saved);revised.studio!.missions[0].encounterTeam=team;const rebuilt=await attachNativeCampaignMission(revised,'manual');expect((await reviewNativeCampaignMission(rebuilt)).binding.missions).toEqual(revised.studio!.missions);expect(rebuilt.quickForge!.logic!.handwrittenSources![0]).toEqual(project.quickForge!.logic!.handwrittenSources![0]);}
 const handoff=structuredClone(project);handoff.studio!.missions[0].transportInsertion='pelican';const handoffBefore=JSON.stringify(handoff);await expect(attachNativeCampaignMission(handoff,'startup')).rejects.toThrow(/CE609 working tags/);expect(JSON.stringify(handoff)).toBe(handoffBefore);
 const unexpected=structuredClone(saved),module=unexpected.quickForge!.logic!.handwrittenSources!.find(source=>source.filename==='gs_mission.hsc')!;module.content=module.content.replace('"encounterTeam":"covenant"','"encounterTeam":"covenant","unknownMissionAction":true');await expect(reviewNativeCampaignMission(unexpected)).rejects.toThrow(/unsupported beat fields/);
 const invalid=structuredClone(saved);invalid.quickForge!.logic!.handwrittenSources!.find(source=>source.filename==='gs_mission.hsc')!.content=review.module.content.replace('"encounterTeam":"covenant"','"encounterTeam":"unknown"');await expect(reviewNativeCampaignMission(invalid)).rejects.toThrow();
});


it('restores recovered mission and shot data through the existing review history without rewriting source',async()=>{
 const hash=async(value:string)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(n=>n.toString(16).padStart(2,'0')).join('');
 const project=campaignDraft();project.history=[];project.quickForge=null;project.source={sha256:'c'.repeat(64)} as Project['source'];project.scenarioScriptDraft={filename:'other.hsc',content:'; keep this draft',fileSha256:'e'.repeat(64),sourceKey:'owned',replaceExisting:false};
 project.studio!.missions=[{id:'local',title:'Local draft',objective:'Keep until reviewed',trigger:'manual',encounterName:''}];project.studio!.shots=[{id:'local-shot',name:'Local camera',durationMs:1000,cameraPosition:[0,0,2],lookAt:[1,0,2],fov:60,subtitle:''}];
 const studio=emptyCreatorStudio();studio.missions=[{id:'rescue',title:'Rescue',objective:'Escort',trigger:'escort',encounterName:'guards',encounterTeam:'covenant',triggerRef:'rally',minimumSurvivors:1,escortFailure:'continue'}];
 const original='; Preserve authored ownership and notices.\n(global short legacy_index 7)\n(script startup original_owner (sleep 1))\n'.replaceAll('\\n','\n');
 for(const composed of [false,true]){
  const output=composed?await composeRecoveredCampaignMission(studio,'startup',false,original,{filename:'original.hsc',sourceSha256:await hash(original),retiredStartups:['original_owner'],replaceExtractionCallback:false}):recoveredCampaignMission(studio,'startup',false);
  const module={filename:output.filename,content:output.content,sha256:await hash(output.content)},before=JSON.stringify(project),review=await reviewRecoveredCampaignMission(project,module,'gbx-custom');
  expect(review.recovered?.composition?.retiredStartups).toEqual(composed?['original_owner']:undefined);expect(review.binding.cinematic).toEqual([]);const restored=applyNativeCampaignMission(project,review);expect(restored.studio!.missions).toEqual(studio.missions);expect(restored.studio!.shots).toEqual([]);expect(restored.scenarioScriptDraft).toBe(project.scenarioScriptDraft);expect(restored.source).toBe(project.source);expect(restored.quickForge).toBeNull();expect(JSON.stringify(project)).toBe(before);expect(review.module.content).toBe(module.content);
  let history=historyReducer({...initialHistory,current:project},{type:'edit',project:restored,description:'Use reviewed recovered mission data'});history=historyReducer(history,{type:'undo'});expect(history.current).toEqual(project);history=historyReducer(history,{type:'redo'});expect(JSON.parse(JSON.stringify(history.current)).studio).toEqual(restored.studio);
  const stale={...project,studio:{...project.studio!,missions:[{...project.studio!.missions[0],title:'Changed during review'}]}};expect(()=>applyNativeCampaignMission(stale,review)).toThrow(/changed after review/);
  expect((await readRecoveredMissionSource(output.content)).missions).toEqual(studio.missions);expect((await reviewRecoveredCampaignMission(project,module,'mcc-cea')).binding.missions).toEqual(studio.missions);
 }
});

it('recovers repeatable numbered ground operations for a reviewed MegaWorld source', async () => {
 const project=campaignDraft();project.quickForge=null;
 const studio=emptyCreatorStudio();
 studio.missions=[1,2].flatMap(squadNumber => [
  {id:'hunt'+squadNumber,title:'Clear the field',objective:'Defeat the encounter',trigger:'encounterCleared' as const,encounterName:'hunt_'+squadNumber,squadNumber},
  {id:'settle'+squadNumber,title:'Evacuate',objective:'Return and bank',trigger:'forerunnerExtractionSettled' as const,triggerRef:'extraction_activate',encounterName:'',squadNumber,resetOnDeployment:true},
 ]);
 validateRegionalMission(studio.missions);
 const output=recoveredCampaignMission(studio,'startup',true);
 expect(output.content).toContain('(script continuous forerunner_squad_01_begin');
 expect(output.content).toContain('(device_group_set extraction_squad_02_ready 1)');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(output.content));
 const sha256=Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('');
 const module={filename:output.filename,content:output.content,sha256};
 await expect(reviewRecoveredCampaignMission(project,module,'mcc-cea',true)).resolves.toMatchObject({binding:{missions:studio.missions}});
 await expect(reviewRecoveredCampaignMission(project,module,'mcc-cea')).rejects.toThrow(/reviewed MegaWorld/);
 const missingReset=structuredClone(studio.missions);
 missingReset[3].resetOnDeployment=false;
 expect(()=>validateRegionalMission(missingReset)).toThrow(/Squad 2/);
 const mixed=structuredClone(studio.missions);
 mixed[0].squadNumber=null;
 expect(()=>validateRegionalMission(mixed)).toThrow(/numbered squad/);
});

it('guides Operation Timberline to the defenders before pointing at the evacuation call', () => {
  const { airliftMission } = regionalRepair;
  const missions = (airliftMission.missions as MissionBeat[]).map(beat =>
    beat.encounterName === airliftMission.encounter.name
      ? { ...beat, guidance: airliftMission.defenseWaypoint }
      : beat);
  const studio = { ...emptyCreatorStudio(), missions };
  validateRegionalMission(studio.missions);
  const output = recoveredCampaignMission(studio, 'startup', true);

  expect(output.dependencies).toContain('cutscene_flag:gs_unsc_resupply');
  expect(output.content).toContain('(if (= gs_sq01_nav_stage 2) (activate_nav_point_flag default gs_sq01_nav_viewer gs_unsc_resupply 0.5))');
  expect(output.content).toContain('(deactivate_nav_point_flag gs_sq01_nav_viewer gs_unsc_resupply)');
  expect(output.content).toContain('(if (= gs_sq01_nav_stage 3) (set gs_sq01_nav_target extraction_pelican_activate))');
  const cleared = output.content.indexOf('(= (ai_living_count gs_timberline_defenders) 0)');
  const ready = output.content.indexOf('(device_group_set extraction_squad_01_ready 1)');
  expect(cleared).toBeGreaterThanOrEqual(0);
  expect(ready).toBeGreaterThan(cleared);
  expect(airliftMission.mapDescription).toBe('Clear the guards at Resupply.');
});

it('keeps Timberline and Ice Fields Extraction readiness isolated by squad', () => {
  const { airliftMission, extractionMission } = regionalRepair;
  const missions = [...airliftMission.missions, ...extractionMission.missions] as MissionBeat[];
  validateRegionalMission(missions);
  const output = recoveredCampaignMission({ ...emptyCreatorStudio(), missions }, 'startup', true);
  expect(output.dependencies).toContain('trigger_volume:extraction_spirit_zone');
  expect(output.dependencies).toContain('cutscene_flag:gs_icefields_objective');
  for (const [squad, encounter] of [['01', airliftMission.encounter.name], ['02', extractionMission.encounter]]) {
    const solo = recoveredCampaignMission({
      ...emptyCreatorStudio(),
      missions: missions.filter(beat => beat.squadNumber === Number(squad)),
    }, 'startup', true).content;
    const ready = solo.indexOf('(device_group_set extraction_squad_'+squad+'_ready 1)');
    const cleared = solo.indexOf('(= (ai_living_count '+encounter+') 0)');
    expect(cleared).toBeGreaterThanOrEqual(0);
    expect(ready).toBeGreaterThan(cleared);
    expect(solo).toContain('(script continuous forerunner_squad_'+squad+'_begin');
    expect(solo).toContain('(script continuous forerunner_squad_'+squad+'_aborted');
    expect(solo).toContain('(script continuous forerunner_squad_'+squad+'_complete');
  }
});

it('refuses corrupted unknown or incompatible recovered mission data without replacing the draft',async()=>{
 const hash=async(value:string)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(n=>n.toString(16).padStart(2,'0')).join('');const project=campaignDraft();project.quickForge=null;
 const studio=emptyCreatorStudio();studio.missions=[{id:'end',title:'Extraction',objective:'Return',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:''}];const output=recoveredCampaignMission(studio,'startup',true),module={filename:output.filename,content:output.content,sha256:await hash(output.content)},before=JSON.stringify(project);
 await expect(reviewRecoveredCampaignMission(project,module,'mcc-cea')).rejects.toThrow(/CE609/);await expect(reviewRecoveredCampaignMission(project,{...module,sha256:'0'.repeat(64)},'gbx-custom')).rejects.toThrow(/identity changed/);await expect(reviewRecoveredCampaignMission(project,{...module,filename:'../original.hsc'},'gbx-custom')).rejects.toThrow(/identity changed/);
 const unknown=module.content.replace('"id":"end"','"id":"end","futureUnreviewedField":true');await expect(reviewRecoveredCampaignMission(project,{...module,content:unknown,sha256:await hash(unknown)},'gbx-custom')).rejects.toThrow(/unsupported beat fields/);
 const changed=module.content+'; manual change\n';await expect(reviewRecoveredCampaignMission(project,{...module,content:changed,sha256:await hash(changed)},'gbx-custom')).rejects.toThrow(/edited/);
 const wrong=module.content.replace('"shots":[]','"shots":[{"id":"shot","unknownCameraField":true}]');await expect(reviewRecoveredCampaignMission(project,{...module,content:wrong,sha256:await hash(wrong)},'gbx-custom')).rejects.toThrow();expect(JSON.stringify(project)).toBe(before);
});

it('detaches an empty campaign only after checking owned source and other scripts',async()=>{
 const project=campaignDraft();project.history=[];
 project.studio!.missions=[{id:'a',title:'Start',trigger:'timer',timerSeconds:2,objective:'Start',encounterName:''}];
 const prepared=await attachNativeCampaignMission(project,'startup');
 await expect(detachEmptyCampaignMission(prepared)).rejects.toThrow('empty editable');
 const empty={...prepared,studio:emptyCreatorStudio()};
 await expect(prepareCampaignBuild(empty)).rejects.toThrow('Remove prepared mission');
 const cleaned=await detachEmptyCampaignMission(empty);
 expect(cleaned.quickForge!.logic).toEqual(project.quickForge!.logic);
 expect(await prepareCampaignBuild(cleaned)).toBe(cleaned);
 const history=historyReducer({...initialHistory,current:empty},{type:'edit',project:cleaned,description:'Remove prepared mission'});
 const undo=historyReducer(history,{type:'undo'});
 expect(undo.current).toEqual(empty);
 const reopened=JSON.parse(JSON.stringify(historyReducer(undo,{type:'redo'}).current));
 expect(await prepareCampaignBuild(reopened)).toBe(reopened);
 const linked=structuredClone(empty);
 linked.quickForge!.logic!.manualSource='(script startup boot (wake GS_MISSION))';
 await expect(detachEmptyCampaignMission(linked)).rejects.toThrow('gs_logic.hsc uses GS_MISSION');
 const edited=structuredClone(empty);
 edited.quickForge!.logic!.handwrittenSources!.at(-1)!.content+='; changed';
 await expect(detachEmptyCampaignMission(edited)).rejects.toThrow('checksum');
});

it('checks dormant event targets against actual script declarations before build',()=>{
 const doc=campaignDraft().quickForge!;
 const source=doc.logic!.handwrittenSources![0];
 const event={filename:'gs_logic.hsc',content:'',generatedOnly:true as const,warnings:[],dependencies:['script:finish_gate']};
 const check=()=>inspectScenarioBindings([event],null,doc)[0];
 source.content='; (script dormant finish_gate (sleep 1))';
 expect(check().status).toBe('absentInAuthoringSource');
 source.content='(script startup finish_gate (sleep 1))';
 expect(check().detail).toContain('startup');
 source.content='(script dormant Finish_Gate (sleep 1))';
 expect(check().status).toBe('presentInAuthoringSource');
 doc.logic!.handwrittenSources!.push({filename:'other.hsc',content:source.content.toLowerCase()});
 expect(check().detail).toContain('owned.hsc, other.hsc');
 source.content='(script';
 expect(check().status).toBe('notInspectable');
});

it('includes objective events once in both native exports while keeping custom scripts opt-in',async()=>{
 const {assembleHceekSourcePack,creatorScriptZip,reviewCreatorScripts,planHceekSourcePack}=await import('./hceekSourcePack');
 const {unzipSync}=await import('three/addons/libs/fflate.module.js');
 const project=campaignDraft();project.quickForge!.name='Relay';
 project.studio!.missions=[{id:'exit',title:'Exit',objective:'Leave',trigger:'manual',encounterName:''}];
 const linked=await connectObjectiveEvent(await attachNativeCampaignMission(project,'startup'),'exit');
 const logic=linked.quickForge!.logic!;
 logic.rules.push({id:'go',name:'Escape',enabled:true,once:true,event:{kind:'timer',seconds:3},
   actions:[{kind:'wakeScript',scriptName:'finish_exit'}]});
 const events={filename:'gs_logic.hsc',activation:'startup',content:'(script startup go (wake finish_exit))',
   generatedOnly:true as const,dependencies:['script:finish_exit'],warnings:[]};
 const review=reviewCreatorScripts(linked);
 review.scripts.push(events);
 const flat=unzipSync(creatorScriptZip(review,linked));
 expect(new TextDecoder().decode(flat['finish_exit.hsc'])).toContain('(gs_complete_1)');
 expect(flat['owned.hsc']).toBeUndefined();
 expect(planHceekSourcePack(linked,'mission',false,'pending').linked).toHaveLength(1);
 const tree=assembleHceekSourcePack(linked,'mission',false,events,['finish_exit.hsc']);
 expect(tree.files.filter(file=>file.name.endsWith('/finish_exit.hsc'))).toHaveLength(1);
 const manifest=JSON.parse(String(tree.files.find(file=>file.name==='READ_ME_FIRST.json')!.contents));
 expect(manifest.objectiveEvents).toEqual(['finish_exit.hsc']);
 expect(manifest.customSources).toEqual([]);
 logic.handwrittenSources!.at(-1)!.content+='; edited';
 expect(()=>creatorScriptZip(review,linked)).toThrow('Custom scripts');
 expect(()=>assembleHceekSourcePack(linked,'mission',false,events)).toThrow('finish_exit.hsc');
 expect(assembleHceekSourcePack(linked,'mission',false,events,['finish_exit.hsc']).files.some(file=>String(file.contents).endsWith('; edited'))).toBe(true);
});

it('shares editable objective sequences with local area matching and opt-in preparation',async()=>{
 const {assembleHceekSourcePack,editableCampaignSource,reviewEditableCampaign,prepareEditableCampaign,campaignCompletionSequences}=await import('./hceekSourcePack');
 const sender=campaignDraft();sender.quickForge!.name='Relay';
 sender.studio!.missions=[{id:'exit',title:'Leave',objective:'Leave',trigger:'manual',encounterName:''}];
 const linked=await connectObjectiveEvent(await attachNativeCampaignMission(sender,'startup'),'exit');
 const logic=linked.quickForge!.logic!;
 logic.triggers.push({id:'source',name:'Gate',position:[0,0,0],rotation:[0,0,0],dimensions:[2,2,2],visible:true,locked:false});
 logic.rules.push({id:'go',name:'Escape',enabled:true,once:true,event:{kind:'enter',triggerId:'source'},actions:[
   {kind:'delay',seconds:5},{kind:'wakeScript',scriptName:'finish_leave'}]});
 logic.rules.push({...logic.rules[0],id:'extra',name:'Local only',actions:[...logic.rules[0].actions,{kind:'checkpoint'}]});
 expect(campaignCompletionSequences(linked).excluded).toEqual(['Local only']);
 const zip=assembleHceekSourcePack(linked,'mission',false,undefined,[],await editableCampaignSource(linked,'mission',false));
 const receiver=campaignDraft();
 receiver.quickForge!.logic!.triggers.push({...logic.triggers[0],name:'Landing',id:'local'});
 receiver.quickForge!.logic!.handwrittenSources![0].content='(script dormant finish_leave (sleep 1))';
 const review=await reviewEditableCampaign(receiver,zip.bytes);
 expect(review.completionSequences).toHaveLength(1);
 const {sourceTreeZip}=await import('./sourceZip');
 const invalid=sourceTreeZip(zip.files.map(file=>{
   if(file.name!=='READ_ME_FIRST.json')return file;
   const manifest=JSON.parse(String(file.contents));
   manifest.completionSequences[0].steps[1]={objective:'exit',scriptName:'unreviewed'};
   return {...file,contents:JSON.stringify(manifest)};
 }));
 await expect(reviewEditableCampaign(receiver,invalid)).rejects.toThrow('Invalid objective sequence');
 const {MissionImportReview}=await import('./components/CreatorStudio');
 const render=()=>renderToStaticMarkup(createElement(MissionImportReview,{incoming:review,setIncoming:()=>{},busy:false,prepare:()=>{},draft:()=>{}}));
 expect(render()).toContain('Wait 5 s → Complete Leave');
 expect((await prepareEditableCampaign(receiver,review)).quickForge!.logic!.rules).toEqual([]);
 review.completionSequences[0].include=true;
 expect(render()).toContain('value="local">Landing');
 await expect(prepareEditableCampaign(receiver,review)).rejects.toThrow('local area');
 review.completionSequences[0].target='local';
 const saved=JSON.parse(JSON.stringify(await prepareEditableCampaign(receiver,review)));
 expect(saved.quickForge.logic.rules).toMatchObject([{name:'Escape',event:{kind:'enter',triggerId:'local'},
   actions:[{kind:'delay',seconds:5},{kind:'wakeScript',scriptName:'finish_leave_2'}]}]);
 expect(receiver.quickForge!.logic!.rules).toEqual([]);
 const revision=await reviewEditableCampaign(saved,zip.bytes,true);
 revision.confirmRevision=true;revision.completionSequences[0].include=true;revision.completionSequences[0].target='local';
 await expect(prepareEditableCampaign(saved,revision)).rejects.toThrow('already completes');
 const previous=saved.quickForge.logic.rules[0];
 saved.quickForge.logic.rules.push({...previous,id:'extra',name:'Local delay',actions:[{kind:'delay',seconds:2}]});
 logic.rules[0].event={kind:'exit',triggerId:'source'};
 logic.rules[0].actions[0]={kind:'delay',seconds:17};
 const update=assembleHceekSourcePack(linked,'mission',false,undefined,[],await editableCampaignSource(linked,'mission',false));
 const proposal=await reviewEditableCampaign(saved,update.bytes,true);
 const row=proposal.completionSequences[0];
 expect(row.target).toBe('local');
 expect(row.existing?.id).toBe(previous.id);
 proposal.confirmRevision=true;
 expect((await prepareEditableCampaign(saved,proposal)).quickForge!.logic!.rules).toEqual(saved.quickForge.logic.rules);
 row.include=true;
 const preview=renderToStaticMarkup(createElement(MissionImportReview,{incoming:proposal,setIncoming:()=>{},busy:false,prepare:()=>{},draft:()=>{}}));
 expect(preview).toContain('Wait 17 s → Complete Leave');
 expect(preview).toContain('Wait 5 s → Complete Leave');
 expect(preview).toContain('Replace this local sequence');
 expect(preview).toContain('disabled="">Import and prepare');
 row.replace=true;
 const revised=await prepareEditableCampaign(saved,proposal);
 expect(revised.quickForge!.logic!.rules).toEqual([{...previous,event:{kind:'exit',triggerId:'local'},
   actions:[{kind:'delay',seconds:17},previous.actions[1]]},saved.quickForge.logic.rules[1]]);
 expect(previous.event.kind).toBe('enter');
 expect(previous.actions[0].seconds).toBe(5);
 saved.quickForge.logic.rules.push({...previous,id:'other'});
 const ambiguous=await reviewEditableCampaign(saved,update.bytes,true);
 expect(ambiguous.completionSequences[0].existing).toBeUndefined();
});

it('disconnects unused completion events after reload and protects visual and custom callers',async()=>{
 const project=campaignDraft();
 project.studio!.missions=[{id:'exit',title:'Exit',objective:'Leave',trigger:'manual',encounterName:''}];
 const prepared=await attachNativeCampaignMission(project,'startup');
 const linked=JSON.parse(JSON.stringify(await connectObjectiveEvent(prepared,'exit')));
 const logic=linked.quickForge.logic;
 logic.rules.push({id:'timer',name:'Evacuate',enabled:false,once:true,event:{kind:'timer',seconds:10},
   actions:[{kind:'wakeScript',scriptName:'FINISH_EXIT'}]});
 expect(()=>disconnectObjectiveEvent(linked,'exit')).toThrow('Evacuate');
 logic.rules.pop();
 logic.handwrittenSources[0].content='(script dormant custom (wake FINISH_EXIT))';
 expect(()=>disconnectObjectiveEvent(linked,'exit')).toThrow('owned.hsc');
 logic.handwrittenSources[0].content='; preserve authored radio source';
 expect(disconnectObjectiveEvent(linked,'exit')).toEqual(JSON.parse(JSON.stringify(prepared)));
 expect(objectiveEvent(linked,'gs_complete_1')).toBe('finish_exit');
 logic.handwrittenSources.at(-1).content+='\n';
 expect(()=>disconnectObjectiveEvent(linked,'exit')).toThrow('custom source');
});

it('keeps visual sequences attached across a two-way swap and rejects extra custom callers',async()=>{
 const project=campaignDraft();
 project.studio!.missions=['Board','Leave'].map(title=>({id:title,title,objective:title,trigger:'manual',encounterName:''}));
 const first=await connectObjectiveEvent(await attachNativeCampaignMission(project,'manual'),'Board');
 const linked=await connectObjectiveEvent(first,'Leave');
 linked.quickForge!.logic!.rules.push({id:'timer',name:'Board now',enabled:true,once:true,event:{kind:'timer',seconds:10},
   actions:[{kind:'wakeScript',scriptName:'finish_board'}]});
 const saved=JSON.parse(JSON.stringify(await reorderCampaignMission(linked,'Board',1)));
 expect((await reviewNativeCampaignMission(saved)).binding.missions.map(row=>row.id)).toEqual(['Leave','Board']);
 expect(objectiveEvent(saved,'gs_complete_2')).toBe('finish_board');
 expect(objectiveEvent(saved,'gs_complete_1')).toBe('finish_leave');
 expect(saved.quickForge.logic.rules).toEqual(linked.quickForge!.logic!.rules);
 expect(objectiveEvent(linked,'gs_complete_1')).toBe('finish_board');
 saved.quickForge.logic.handwrittenSources[0].content='(script dormant custom (gs_complete_1))';
 await expect(reorderCampaignMission(saved,'Board',-1)).rejects.toThrow('Custom scripts');
});

it('links a visual event to a prepared manual objective without replacing custom sources',async()=>{
 const project=campaignDraft();
 project.studio!.missions=[{id:'exit',title:'Exit',objective:'Leave',trigger:'manual',encounterName:''}];
 project.quickForge!.logic!.handwrittenSources![0].content='(script dormant finish_exit (sleep 1))';
 const prepared=await attachNativeCampaignMission(project,'startup');
 const linked=await connectObjectiveEvent(prepared,'exit');
 expect(objectiveEvent(prepared,'gs_complete_1')).toBeUndefined();
 expect(objectiveEvent(JSON.parse(JSON.stringify(linked)),'gs_complete_1')).toBe('finish_exit_2');
 expect(await connectObjectiveEvent(linked,'exit')).toBe(linked);
 const {default:LogicEvents}=await import('./components/LogicEvents');
 const doc=structuredClone(linked.quickForge!);
 doc.objectives=[];
 doc.logic!.rules.push({id:'timer',name:'Evacuate',enabled:true,once:true,event:{kind:'timer',seconds:10},
   actions:[{kind:'wakeScript',scriptName:'finish_exit_2'},{kind:'wakeScript',scriptName:'finish_exit'}]});
 const html=renderToStaticMarkup(createElement(LogicEvents,{document:doc,node:null,missions:linked.studio!.missions,
   initiallyOpen:true,commit:()=>{},onSelect:()=>{}}));
 expect(html).toContain('value="objective:finish_exit_2" selected="">Complete objective 1 · Exit');
 expect(html.match(/aria-label="Sequence dormant script"/g)).toHaveLength(1);
 expect(html).toContain('Used by Evacuate.');
 expect(html).toContain('disabled="" title="Exclude this module');
 expect(html).toContain('value="finish_exit" selected="">finish_exit');
 linked.studio!.missions[0].title='Revised';
 await expect(connectObjectiveEvent(linked,'exit')).rejects.toThrow('Prepare');
});

it('restores objective numbers, calls and the prepared controller together through history and reload',async()=>{
 const project=campaignDraft();project.history=[];
 const first={id:'arrival',title:'Arrival',objective:'Land',trigger:'timer',timerSeconds:2,encounterName:''} as const;
 project.studio!.missions=[first,{id:'exit',title:'Exit',objective:'Leave',trigger:'manual',encounterName:''}];
 project.quickForge!.logic!.handwrittenSources![0].content='(script dormant relay (gs_complete_2))';
 const prepared=await attachNativeCampaignMission(project,'manual');
 const next=structuredClone(prepared);
 next.studio!.missions.shift();
 const logic=next.quickForge!.logic!;
 const review=missionCallbackUsers(logic.handwrittenSources!,['gs_complete_2'],new Map([['gs_complete_2','gs_complete_1']]));
 expect(review.revised).toBeDefined();
 logic.handwrittenSources=review.revised;
 const revision=await refreshPreparedObjectives(prepared,next);
 const history=historyReducer({...initialHistory,current:prepared},{type:'edit',project:revision,description:'Remove and update calls'});
 const back=historyReducer(history,{type:'undo'});
 expect(back.current).toEqual(prepared);
 const reopened=JSON.parse(JSON.stringify(historyReducer(back,{type:'redo'}).current));
 const {binding,module}=await reviewNativeCampaignMission(reopened);
 expect(binding.activation).toBe('manual');
 expect(binding.missions).toEqual(reopened.studio.missions);
 expect(module.content).toContain('gs_complete_1');
 expect(module.content).not.toContain('gs_complete_2');
 expect(reopened.quickForge.logic.handwrittenSources[0].content).toBe('(script dormant relay (gs_complete_1))');
});

it('renumbers calls once and refuses ambiguous or incomplete script changes',()=>{
  const names=['gs_complete_2','gs_complete_3'];
  const moves=new Map([['gs_complete_2','gs_complete_1'],['gs_complete_3','gs_complete_2']]);
  const content='(script dormant route (GS_COMPLETE_2) (gs_complete_3) (print "gs_complete_2")) ; gs_complete_3';
  const source={filename:'route.hsc',content};
  const review=missionCallbackUsers([source],names,moves);
  expect(review.revised?.[0].content).toBe('(script dormant route (gs_complete_1) (gs_complete_2) (print "gs_complete_2")) ; gs_complete_3');
  expect(source.content).toBe(content);
  for(const other of ['(script dormant old (gs_complete_1))','(script static void gs_complete_1 (sleep 1))','(script dormant bad']){
    expect(missionCallbackUsers([source,{filename:'other.hsc',content:other}],names,moves).revised).toBeUndefined();
  }
  expect(missionCallbackUsers([source],names,new Map([['gs_complete_3','gs_complete_2']])).revised).toBeUndefined();
  expect(missionCallbackUsers([{...source,content:nativeMissionBinding+'{}\n'+content}],names,moves).revised).toBeUndefined();
});

it('finds saved objective calls without counting declarations, labels or comments',()=>{
  const sources=[
    {filename:'controller.hsc',content:'(script static void gs_complete_2 (print "gs_complete_2"))'},
    {filename:'route.hsc',content:'(script startup go (begin ( ;* note *; GS_COMPLETE_2) (gs_complete_2) (gs_sq04_complete_5)))'},
    {filename:'notes.hsc',content:'; (gs_complete_2)\n(script dormant note (print "(gs_complete_2)"))'},
    {filename:'broken.hsc',content:'(script startup unfinished'},
  ];
  expect(missionCallbackUsers(sources,['gs_complete_2','gs_sq04_complete_5'])).toEqual({
    users:['route.hsc → gs_complete_2, gs_sq04_complete_5'],unchecked:['broken.hsc']});
  expect(missionCallbackUsers(sources,[])).toEqual({users:[],unchecked:[]});
});
