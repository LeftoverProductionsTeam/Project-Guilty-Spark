import assert from 'node:assert/strict';
import {unzipSync} from 'three/addons/libs/fflate.module.js';
import {attachNativeFirefightRound,haloSourceDeclarations} from '../src/haloScript.ts';
import {inspectScenarioBindings} from '../src/scenarioBindings.ts';
import {defaultNativePlayerProfile} from '../src/firefight.ts';
import { assembleHceekSourcePack,scenarioSlug,creatorScriptZip,reviewCreatorScripts } from '../src/hceekSourcePack.ts';
import { sourceZip,sourceTreeZip } from '../src/sourceZip.ts';
import { emptyCreatorStudio } from '../src/creatorStudio.ts';
assert.equal(scenarioSlug('First Contact'), 'first_contact');
assert.equal(scenarioSlug('X😀Y'), 'x_y', 'Unicode codepoints follow Rust source slug logic');
assert.equal(scenarioSlug('ABC...' + 'X'.repeat(80)).length,31);
assert.throws(()=>scenarioSlug('../../'),/slug/);
const studio=emptyCreatorStudio();
studio.missions=[{id:'1',title:'Bridge',objective:'Enter',trigger:'manual',encounterName:''}];
const project={id:'prj',title:'First Contact',quickForge:{name:'First Contact',runtimeId:'haloCustomEdition',gameMode:'firefight'},studio,firefight:null};
const stage=assembleHceekSourcePack(project,'mission');
assert.equal(stage.scenarioPath,'levels\\quickforge\\first_contact\\first_contact');
assert.ok(stage.files.some(f=>f.name==='data/levels/quickforge/first_contact/scripts/gs_mission.hsc'));
assert.ok(stage.files.some(f=>f.name.endsWith('/gs_bootstrap.hsc')&&f.contents.includes('(wake gs_mission)')));
assert.equal(JSON.parse(stage.files.find(f=>f.name==='READ_ME_FIRST.json').contents).gameplayVerified,false);
assert.deepEqual([...assembleHceekSourcePack(project,'mission').bytes], [...stage.bytes], 'source ZIP is deterministic');
assert.throws(()=>assembleHceekSourcePack(project,'firefight'),/configured rules/);
assert.throws(()=>assembleHceekSourcePack({...project,quickForge:{...project.quickForge,gameMode:'slayer'}},'mission'),/before staging mission\/AI scripts/);
assert.throws(()=>assembleHceekSourcePack({...project,quickForge:{...project.quickForge,name:'../../'}},'mission'),/slug/);
assert.throws(()=>sourceTreeZip([{name:'../malicious.hsc',contents:'bad'}]),/Unsafe/);
assert.throws(()=>sourceTreeZip([{name:'data/../../malicious.hsc',contents:'bad'}]),/Unsafe/);
assert.throws(()=>sourceTreeZip([{name:'a\\b.hsc',contents:'bad'}]),/Unsafe/);
assert.throws(()=>sourceZip([{name:'data/something.hsc',contents:'bad'}]),/Unsafe/);
const rules={schemaVersion:1,title:'Solo',sourceSha256:null,seed:1,playerCount:1,teamLives:1,allowRevives:false,
  rounds:1,endless:false,preparationMs:1000,countdownMs:1000,intermissionMs:1000,spawnIntervalMs:500,
  spawnTimeoutMs:5000,stuckTimeoutMs:60000,maxSpawnAttempts:1,maxAlive:4,maxTotalPerWave:4,
  difficultyStepPercent:0,extraPlayerCountPercent:0,startingEquipment:[],replenishAmmoEachWave:false,supplyDropTags:[],
  nativePlayerProfile:defaultNativePlayerProfile(),enemies:[{id:'elite',name:'Elite',actorVariantPath:'characters/elite/elite',points:125}],
  spawnZones:[{id:'first',position:[94,-155,.2],radius:1,enabled:true}],
  waves:[{id:'first',name:'First',boss:false,scoreMultiplierMilli:1000,groups:[{enemyId:'elite',count:2}]}]};
const finite={...project,firefight:rules};
const withReset={...finite,firefight:{...rules,nativeHudMessages:true,hudReady:'Get ready',waves:[{...rules.waves[0],resetLoadout:true}]}};
const prepared=attachNativeFirefightRound(finite);
const initial=JSON.stringify(prepared);
const read=(zip,file)=>new TextDecoder().decode(zip[file]);
for(const [input,continuous] of [[finite,false],[prepared,true],[withReset,true]]){
  for(const startup of ['none','mission','firefight']){
    const pack=assembleHceekSourcePack(input,startup);
    const files=unzipSync(pack.bytes),data=file=>read(files,pack.scriptDirectory+'/'+file);
    const metadata=JSON.parse(read(files,'READ_ME_FIRST.json'));
    assert.deepEqual(metadata.sourceFiles.sort(),Object.keys(files).filter(k=>k.endsWith('.hsc')).map(k=>k.split('/').pop()).sort());
    const expected=continuous?'(set gs_ff_start true)':'(wake gs_firefight)';
    const body=data('gs_firefight.hsc');
    const declarations=haloSourceDeclarations(body);
    assert(declarations.some(d=>d.name==='gs_firefight'&&d.type===(continuous?'continuous':'dormant')));
    assert.equal(declarations.some(d=>d.kind==='global'&&d.name==='gs_ff_start'),continuous);
    assert(!declarations.some(d=>d.type==='startup'));
    const manifest=JSON.parse(read(files,'manifests/gs_firefight.hsc.json'));
    assert.equal(manifest.activation,expected);
    assert.deepEqual(manifest.scenarioPlan.encounters,[{name:'gs_w01_g01',wave:1,actorVariantPath:'characters/elite/elite',
      count:2,zone:{number:1,position:[94,-155,.2],radius:1}}]);
    assert.deepEqual(manifest.scenarioPlan.startingProfile,continuous?
      {name:'gs_firefight_start',...defaultNativePlayerProfile()}:undefined);
    assert.equal(manifest.sourceBinding,undefined,'a planned encounter is not a native readback');
    if(startup==='none'){
      assert(!metadata.sourceFiles.includes('gs_bootstrap.hsc'));assert.equal(metadata.startCommand,null);
    }else{
      const start=data('gs_bootstrap.hsc');
      assert.equal(metadata.startCommand,startup==='mission'?'(wake gs_mission)':expected);
      assert.deepEqual(start.split(/\r?\n/).map(s=>s.trim()).filter(s=>/^\((wake |set )/.test(s)),[metadata.startCommand]);
    }
    if(continuous)assert(metadata.dependencies.includes('starting_profile:gs_firefight_start'));
    if(input===withReset){
      const file=manifest.hudMessages.sourceFile;
      assert.deepEqual(metadata.messageSources,[file]);assert.deepEqual([...files[file].slice(0,2)],[255,254]);
      assert.match(new TextDecoder('utf-16le').decode(files[file]),/gs_ff_ready=Get ready/);
      const flat=unzipSync(creatorScriptZip(reviewCreatorScripts(input)));
      assert.deepEqual(flat[file],files[file]);
      assert.equal(read(flat,'gs_firefight.hsc'),body);
      assert.deepEqual(JSON.parse(read(flat,'gs_firefight.hsc.manifest.json')),manifest);
    }
  }
}
assert.equal(JSON.stringify(prepared),initial);
const routed={...finite,firefight:{...rules,nativeHudMessages:true,
  nativePlayerProfile:{...rules.nativePlayerProfile,localPath:'private'},
  spawnZones:[...rules.spawnZones,{id:'second',position:[2,4,0],radius:3,enabled:true,facingDegrees:90}],
  waves:[{...rules.waves[0],groups:[{enemyId:'elite',count:1,spawnZoneId:'second',faction:'human'},
    {enemyId:'elite',count:2,spawnZoneId:'first'}]}]}};
const routeReview=reviewCreatorScripts(routed);
assert.deepEqual(routeReview.errors,[]);
const plan=routeReview.scripts.find(s=>s.scenarioPlan).scenarioPlan;
assert.equal(plan.encounters[0].zone.facingDegrees,90);
assert.equal(plan.encounters[1].zone.number,1);
assert(!JSON.stringify(plan).includes('private'));
const checks=inspectScenarioBindings(routeReview.scripts,null);
assert.match(checks.find(c=>c.dependency.startsWith('ai_encounter:gs_w01_g01')).label,/1 × characters\/elite\/elite · human · Zone 2/);
assert.equal(checks.find(c=>c.dependency.startsWith('starting_profile:')).status,'notInspectable');
for(const patch of [{enemies:[...rules.enemies,...rules.enemies]},
  {enemies:[{...rules.enemies[0],actorVariantPath:'C:/private/actor'}]},
  {enemies:[{...rules.enemies[0],actorVariantPath:'../outside'}]},
  {spawnZones:[...rules.spawnZones,...rules.spawnZones]},
  {waves:[{...rules.waves[0],groups:[{enemyId:'elite',count:1,spawnZoneId:'missing'}]}]}]){
  const invalid={...finite,firefight:{...rules,...patch}};
  const badReview=reviewCreatorScripts(invalid);
  assert.equal(badReview.errors.length,1);
  assert.throws(()=>creatorScriptZip(badReview),/Firefight/);
  assert.throws(()=>assembleHceekSourcePack(invalid),/Firefight/);
}
const edited=structuredClone(prepared);
edited.quickForge.logic.handwrittenSources[0].content+='; edited';
assert.throws(()=>assembleHceekSourcePack(edited,'firefight'),/manual edits/);
const stale={...prepared,firefight:{...rules,rounds:2}};
assert.throws(()=>creatorScriptZip(reviewCreatorScripts(stale)),/Rules changed/);
const campaign={...finite,quickForge:{...project.quickForge,gameMode:'campaign'},studio:{...studio,shots:[
  {id:'intro',name:'Intro',durationMs:500,cameraPosition:[0,0,1],lookAt:[0,1,1],fov:65,subtitle:''}]}};
const review=reviewCreatorScripts(campaign);
assert.deepEqual(review.errors,[]);
assert(!review.scripts.some(s=>s.filename==='gs_firefight.hsc'));
assert.match(read(unzipSync(creatorScriptZip(review)),'gs_cinematic.hsc'),/camera_set gs_cs_001/);
assert.throws(()=>assembleHceekSourcePack(campaign,'firefight'),/independent campaign/);
const missing=reviewCreatorScripts({...campaign,quickForge:{...campaign.quickForge,native:{}}});
assert.match(missing.errors.join(' '),/cutscene camera point/);
assert.throws(()=>creatorScriptZip(missing),/cutscene camera point/);
console.log('PASS: manual, mission and wave startup for finite, prepared and reset rounds, HMT bytes, campaign isolation and stale source protection');
console.log('PASS: HCEEK scenario data-tree handoff, review-only startup, deterministic ZIP and path-traversal defense');
