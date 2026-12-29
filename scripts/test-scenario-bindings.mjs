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
