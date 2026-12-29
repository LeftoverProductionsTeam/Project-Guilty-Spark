import assert from 'node:assert/strict';
import { emptyCreatorStudio,matchShotToCamera,requireMissionCameraNames } from '../src/creatorStudio.ts';
import { nativeCinematicSource } from '../src/nativeCinematic.ts';
import { recoveredCampaignMission } from '../src/haloScript.ts';
import { inspectScenarioBindings } from '../src/scenarioBindings.ts';
const exports=[{dependencies:['ai_encounter:test/grunts','ai_encounter:test/elites','trigger_volume:entrance','cutscene_camera_point:wide','ai_encounter:missing'],generatedOnly:true}];
const inspected={encounters:[{name:'test',squads:['grunts']} ]};
let results=inspectScenarioBindings(exports,inspected);
assert.deepEqual(results.map(r=>r.status),['presentInImportedCache','absentInImportedCache','notInspectable','notInspectable','absentInImportedCache']);
assert.ok(results[0].detail.includes('editable scenario'));
results=inspectScenarioBindings(exports,null);
assert.equal(results.length,5);assert.ok(results.every(r=>r.status==='notInspectable'));
results=inspectScenarioBindings([{dependencies:['ai_encounter:test/grunts','ai_encounter:test/grunts']}],inspected);
assert.equal(results.length,1);
const encounter=[{dependencies:['ai_encounter:test/grunts']}];
for(const encounters of [[...inspected.encounters,{name:'test',squads:['other']}],[{name:'test',squads:['grunts','grunts']}]]){
  const [row]=inspectScenarioBindings(encounter,{encounters});
  assert.equal(row.status,'absentInImportedCache');assert.match(row.detail,/ambiguous/);
}
const rows=[{encounter:1,encounterName:'test',name:'grunts'},{encounter:2,encounterName:'test',name:'other'}];
const nativeGroup=entries=>inspectScenarioBindings(encounter,inspected,null,[],undefined,undefined,entries)[0].status;
assert.equal(nativeGroup(rows),'absentInNativeSource');
assert.equal(nativeGroup([rows[0],rows[0]]),'absentInNativeSource');
assert.equal(nativeGroup([rows[0]]),'presentInNativeSource');
console.log('PASS: preview dependency evidence, squad validation, duplicate suppression, no compiled-game claims');

const cameras=[{dependencies:['cutscene_camera_point:gs_cs_001','cutscene_camera_point:missing']}];
results=inspectScenarioBindings(cameras,null,{gameMode:'campaign',native:null},['gs_cs_001']);
assert.deepEqual(results.map(row=>row.status),['presentInAuthoringSource','absentInAuthoringSource']);assert.match(results[0].detail,/Planned native camera/);
assert.equal(inspectScenarioBindings(cameras,null,{gameMode:'campaign',native:null},['gs_cs_001','gs_cs_001'])[0].status,'absentInAuthoringSource');
assert.equal(inspectScenarioBindings(cameras,null,{gameMode:'campaign',native:{source:{}}},['gs_cs_001'])[0].status,'notInspectable');
console.log('PASS: exact planned camera identities; missing, ambiguous and imported source never gain native admission');

// Recovered mission names alone cannot confirm the camera actually edited in the timeline.
const shot={id:'s',name:'Bridge view',cameraMarker:'bridge_view',durationMs:1200,subtitle:'',
  cameraPosition:[1,2,3],lookAt:[2,3,3],roll:12,fov:70};
const mission={...emptyCreatorStudio(),shots:[shot],missions:[{id:'m',title:'Rally',objective:'Reach the bridge',
  trigger:'timer',timerSeconds:1,encounterName:'',cinematicCue:{firstShotId:'s',lastShotId:'s',phase:'complete'}}]};
requireMissionCameraNames(mission);
assert.throws(()=>requireMissionCameraNames({...mission,shots:[{...shot,cameraMarker:null}]}),/Bridge view/);
const generated=recoveredCampaignMission(mission,'startup',false);
const marker={index:7,name:'bridge_view',position:[1,2,3],
  orientationRadians:[Math.fround(Math.PI/4),0,Math.fround(12*Math.PI/180)],fovRadians:Math.fround(70*Math.PI/180)};
const check=(points,source=generated)=>inspectScenarioBindings([source],null,null,[],undefined,undefined,undefined,undefined,points)
  .find(result=>result.dependency==='cutscene_camera_point:bridge_view');
assert.equal(check([marker]).status,'presentInNativeSource');
assert.equal(check([{...marker,orientationRadians:[Math.PI/4,0,12*Math.PI/180+2*Math.PI]}]).status,'presentInNativeSource');
assert.equal(check(undefined).status,'notInspectable');
assert.equal(check([]).status,'absentInNativeSource');
assert.match(check([marker,{...marker,index:8,name:'BRIDGE_VIEW'}]).detail,/ambiguous/);
for(const change of [{position:[1,2,3.5]},{orientationRadians:[0,0,0]},
  {orientationRadians:[Math.PI/4,0,0]},{fovRadians:Math.PI/2}]){
 const result=check([{...marker,...change}]);
 assert.equal(result.status,'absentInNativeSource');
 assert.match(result.detail,/differs from native camera bridge_view/);
}
assert.equal(check([marker],{...generated,cameraPoints:[]}).status,'absentInNativeSource');
const changedMarker={...marker,position:[-2,5,1],orientationRadians:[.7,-.3,-.125],fovRadians:Math.PI/3};
const originalSnapshot=JSON.stringify(mission);
assert.throws(()=>nativeCinematicSource(mission,[changedMarker],'bridge_intro'),/differs from native/);
const repaired=matchShotToCamera(mission,shot.id,[changedMarker]);
assert.equal(JSON.stringify(mission),originalSnapshot);
assert.deepEqual(repaired.missions,mission.missions);
assert.equal(repaired.shots[0].id,shot.id);
assert.equal(repaired.shots[0].durationMs,shot.durationMs);
assert.deepEqual(repaired.shots[0].cameraPosition,changedMarker.position);
assert.notEqual(repaired.shots[0].cameraPosition,changedMarker.position);
const reopened=JSON.parse(JSON.stringify(repaired));
const reexport=recoveredCampaignMission(reopened,'startup',false);
assert.equal(check([changedMarker],reexport).status,'presentInNativeSource');
assert.match(reexport.content,/\(gs_scene_1\)/);
assert.match(nativeCinematicSource(reopened,[changedMarker],'bridge_intro').content,/camera_set bridge_view 0/);
assert.throws(()=>matchShotToCamera(mission,shot.id,[marker,changedMarker]),/unique/);
assert.throws(()=>matchShotToCamera(mission,shot.id,[{...marker,fovRadians:Math.PI}]),/field of view/);
assert.throws(()=>matchShotToCamera({...mission,shots:[shot,{...shot,id:'other'}]},shot.id,[marker]),/already/);
console.log('PASS: recovered mission pose, roll, FOV and ambiguity checks. Matching preserves scene timing and references.');
{
  const names=[{dependencies:['command_list:rescue','cutscene_flag:regroup','waypoint_object:hog','ai_encounter:escort/team']}];
  const group=[{encounter:0,encounterName:'escort',name:'team'}];
  const beats=[{trigger:'escort',encounterName:'escort/team',escortRoute:'Rescue',triggerRef:'rally'}];
  const route={name:'rescue',finalPosition:[1,2,3],arrivalVolumes:['rally'],issue:null};
  const refs={escortRoutes:[route],scenarioFlags:[{name:'REGROUP'}],guidanceObjects:[{name:'Hog'}],
    missionSource:{encounters:[{name:'escort',initiallyCreated:false}]}};
  const check=(patch,missions=beats)=>inspectScenarioBindings(names,null,null,[],[],[],group,[],[],{...refs,...patch},missions);
  assert.equal(check({}).length,4);
  assert(check({}).every(r=>r.status==='presentInNativeSource'));
  assert.match(check({escortRoutes:[{...route,arrivalVolumes:['spawn']} ]})[0].detail,/must finish inside rally/);
  assert.match(check({},[...beats,{...beats[0],triggerRef:'hangar'}])[0].detail,/hangar/);
  assert.equal(check({escortRoutes:null})[0].status,'notInspectable');
  assert.match(check({escortRoutes:[route,{...route,name:'RESCUE'}]})[0].detail,/ambiguous/);
  for(const value of [{issue:'invalid'},{finalPosition:null},{finalPosition:[NaN,0,1]}])
    assert.equal(check({escortRoutes:[{...route,...value}]})[0].status,'absentInNativeSource');
  assert.equal(check({scenarioFlags:[]})[1].status,'absentInNativeSource');
  assert.equal(check({flagEditIssue:'Cannot read flags'})[1].status,'notInspectable');
  assert.equal(check({guidanceObjects:[{name:'hog'},{name:'HOG'}]})[2].status,'absentInNativeSource');
  assert.equal(check({guidanceObjectIssue:'Unreadable objects'})[2].status,'notInspectable');
  assert.match(check({missionSource:{encounters:[{name:'escort',initiallyCreated:true}]}})[3].detail,/automatic/);
  assert.match(check({protectedSquadEncounters:['escort']})[3].detail,/controller/);
  console.log('PASS: escort destinations, repeated routes, waypoint uniqueness and mission ownership.');
}
const nativeVolumes=[{name:'entrance'},{name:'ambiguous'},{name:'ambiguous'}];
const volumeScripts=[{dependencies:['trigger_volume:entrance','trigger_volume:missing','trigger_volume:ambiguous']}];
results=inspectScenarioBindings(volumeScripts,inspected,undefined,[],nativeVolumes);
assert.deepEqual(results.map(row=>row.status),['presentInNativeSource','absentInNativeSource','absentInNativeSource']);assert.match(results[0].detail,/compilation.*separate/);assert.match(results[2].detail,/ambiguous/);
assert.equal(inspectScenarioBindings(volumeScripts,null,undefined,[],nativeVolumes)[0].status,'presentInNativeSource');
assert.equal(inspectScenarioBindings(volumeScripts,inspected)[0].status,'notInspectable');
assert.equal(inspectScenarioBindings(volumeScripts,null,{gameMode:'campaign',native:{source:{}}},[],nativeVolumes)[0].status,'presentInNativeSource');
assert.equal(inspectScenarioBindings(volumeScripts,null,{gameMode:'campaign',logic:{triggers:[{nativeName:'entrance'}]}},[],[])[0].status,'presentInAuthoringSource');
console.log('PASS: native source areas remain distinct from imported cache and authored volume evidence; missing/ambiguous names refused');

const controlScripts=[{dependencies:['device_control:terminal','device_control:missing']}];
assert.deepEqual(inspectScenarioBindings(controlScripts,null,undefined,[],undefined,[{class:'ctrl',name:'terminal'}]).map(row=>row.status),['presentInNativeSource','absentInNativeSource']);
assert.equal(inspectScenarioBindings(controlScripts,null,undefined,[],undefined,[{class:'mach',name:'terminal'}])[0].status,'absentInNativeSource');
assert.equal(inspectScenarioBindings(controlScripts,null,undefined,[],undefined,[{class:'ctrl',name:'terminal'},{class:'ctrl',name:'terminal'}])[0].status,'absentInNativeSource');

// A matching name alone does not establish what a player receives.
{
  const soloProfile={name:'gs_firefight_start',primaryWeapon:'weapons/pistol/pistol',secondaryWeapon:'weapons/rifle/rifle',
    primaryLoaded:12,primaryReserved:60,secondaryLoaded:30,secondaryReserved:90,health:0.7,shields:1,fragmentationGrenades:2,plasmaGrenades:1};
  const {primaryWeapon,secondaryWeapon,...fields}=soloProfile;
  const actual={...fields,health:Math.fround(fields.health),primaryWeaponTagId:5,secondaryWeaponTagId:8,grenadeType2:0,grenadeType3:0};
  const pistol={class:'weap',path:'WEAPONS\\pistol\\pistol',id:5,dataOffset:100,external:false};
  const rifle={...pistol,path:secondaryWeapon,id:8,dataOffset:200};
  const cache={tags:[pistol,rifle],playerStartingProfiles:[actual]};
  const check=(inspection,startingProfile=soloProfile,nativeSquads)=>inspectScenarioBindings([{
    dependencies:['starting_profile:'+startingProfile.name],scenarioPlan:{encounters:[],startingProfile}
  }],inspection,undefined,[],undefined,undefined,nativeSquads)[0];
  assert.equal(check(cache).status,'presentInImportedCache');
  assert.equal(check({...cache,header:{scenarioType:1}}).status,'notInspectable');
  const working=(source,extra=[])=>inspectScenarioBindings([{
    dependencies:['starting_profile:'+soloProfile.name,'weapon:'+primaryWeapon,'weapon:'+secondaryWeapon],
    scenarioPlan:{encounters:[],startingProfile:soloProfile}
  },...extra],cache,undefined,[],undefined,undefined,[],undefined,undefined,source);
  const source={firefightLoadout:{...soloProfile,health:Math.fround(fields.health),primaryWeapon:pistol.path}};
  assert.deepEqual(working(source).map(r=>r.status),['presentInNativeSource']);
  assert.deepEqual(working(source,[{dependencies:['weapon:'+primaryWeapon]}]).map(r=>r.dependency),
    ['starting_profile:gs_firefight_start','weapon:'+primaryWeapon]);
  assert.equal(working({})[0].status,'notInspectable');
  assert.equal(working({...source,firefightLoadoutIssue:'Ambiguous profile'})[0].detail,'Ambiguous profile');
  for(const edit of [{primaryWeapon:'weapons/other'},{secondaryWeapon:null},{secondaryLoaded:2},{primaryReserved:1},
    {fragmentationGrenades:0},{plasmaGrenades:2},{health:1},{shields:0}]){
    assert.equal(working({firefightLoadout:{...source.firefightLoadout,...edit}})[0].status,'absentInNativeSource');
  }
  for(const inspection of [null,{}, {...cache,playerStartingProfiles:null}, {...cache,tags:undefined}])
    assert.equal(check(inspection).status,'notInspectable');
  assert.equal(check(cache,soloProfile,[]).status,'notInspectable');
  for(const profiles of [[],[actual,actual],[{...actual,name:'other'}]])
    assert.equal(check({...cache,playerStartingProfiles:profiles}).status,'absentInImportedCache');
  for(const tags of [[rifle],[pistol],[pistol,rifle,{...pistol,path:primaryWeapon,id:11}],
    [pistol,{...rifle,external:true}],[{...pistol,dataOffset:null},rifle]])
    assert.equal(check({...cache,tags}).status,'absentInImportedCache');
  for(const edit of [{primaryWeaponTagId:8},{secondaryWeaponTagId:null},{primaryLoaded:0},{primaryReserved:0},
    {secondaryLoaded:0},{secondaryReserved:0},{health:1},{shields:0},{fragmentationGrenades:0},{plasmaGrenades:0},{grenadeType2:1},{grenadeType3:1}])
    assert.equal(check({...cache,playerStartingProfiles:[{...actual,...edit}]}).status,'absentInImportedCache',JSON.stringify(edit));
  const single={...soloProfile,secondaryWeapon:null,secondaryLoaded:0,secondaryReserved:0};
  const unarmedSlot={...actual,secondaryWeaponTagId:null,secondaryLoaded:0,secondaryReserved:0};
  const singleMap={tags:[pistol],playerStartingProfiles:[unarmedSlot]};
  assert.equal(check(singleMap,single).status,'presentInImportedCache');
  assert.match(check(cache,single).detail,/extra secondary weapon/);
  assert.match(check({...singleMap,playerStartingProfiles:[{...unarmedSlot,secondaryLoaded:1}]},single).detail,/secondary ammunition/);
  assert.match(check(singleMap,{...single,secondaryReserved:1}).detail,/secondary ammunition/);
}

// A lookup must not accept a single exact hit when another name differs only in case.
{
 const one=(dependency,...args)=>inspectScenarioBindings([{dependencies:[dependency]}],...args)[0];
 const encounter='ai_encounter:rescue',squad=encounter+'/alpha';
 const groups=[{name:'rescue',squads:['alpha']},{name:'Rescue',squads:['other']}];
 assert.equal(one(squad,{encounters:groups}).status,'absentInImportedCache');
 assert.equal(one(squad,{encounters:[{name:'rescue',squads:['alpha','ALPHA']}]}).status,'absentInImportedCache');
 const actors=[{encounterName:'rescue',name:'alpha',encounter:1}];
 const read=rows=>one(squad,null,null,[],[],[],rows);
 assert.equal(read(actors).status,'presentInNativeSource');
 assert.equal(read([...actors,{...actors[0],name:'ALPHA'}]).status,'absentInNativeSource');
 assert.equal(read([...actors,{encounterName:'RESCUE',name:'other',encounter:2}]).status,'absentInNativeSource');
 const areas=[{name:'dock'},{name:'Dock'}];
 assert.match(one('trigger_volume:dock',null,null,[],areas).detail,/ambiguous/);
 assert.equal(one('device_control:dock',null,null,[],[],areas.map(row=>({...row,class:'ctrl'}))).status,'absentInNativeSource');
 const source={gameMode:'campaign',campaignEncounters:groups,logic:{triggers:areas.map(row=>({nativeName:row.name}))}};
 assert.equal(one('trigger_volume:dock',null,source).status,'absentInAuthoringSource');
 assert.equal(one(encounter,null,source).status,'absentInAuthoringSource');
 const mission=[{trigger:'escort',encounterName:'rescue'}];
 const check=startActive=>one(encounter,null,{...source,campaignEncounters:[{name:'rescue',startActive}]},[],[],[],[],[],[],null,mission);
 assert.equal(check(false).status,'presentInAuthoringSource');
 assert.match(check(true).detail,/automatic creation/);
 assert.equal(check(true).status,'absentInAuthoringSource');
 console.log('PASS: inconsistent case, ambiguous groups and competing mission starts are flagged');
}
