import assert from 'node:assert/strict';
import {unzipSync} from 'three/addons/libs/fflate.module.js';
import {attachNativeFirefightRound,haloSourceDeclarations} from '../src/haloScript.ts';
import {inspectScenarioBindings} from '../src/scenarioBindings.ts';
import {defaultNativePlayerProfile} from '../src/firefight.ts';
import { planHceekSourcePack,assembleHceekSourcePack,scenarioSlug,creatorScriptZip,reviewCreatorScripts } from '../src/hceekSourcePack.ts';
import { sourceZip,sourceTreeZip } from '../src/sourceZip.ts';
import { emptyCreatorStudio } from '../src/creatorStudio.ts';
// The optional native check runs this file once inside Spark's existing
// capped, low-priority Windows job. No SDK, original tags or game process.
const nativeTags=process.argv.includes('--native-tags');
if(nativeTags&&!process.env.SPARK_BUILD_WORKSPACE){
  const {withDevelopmentWorkspace,runDevelopmentCommand}=await import('./native-qa-storage.mjs');
  await withDevelopmentWorkspace('native-tag-check',context=>
    runDevelopmentCommand(process.execPath,['--single-threaded',process.argv[1],'--native-tags'],context),
    {reservationBytes:16*1024*1024});
  process.exit(0);
}
assert.equal(scenarioSlug('First Contact'), 'first_contact');
assert.equal(scenarioSlug('X😀Y'), 'x_y', 'Unicode codepoints follow Rust source slug logic');
assert.equal(scenarioSlug('ABC...' + 'X'.repeat(80)).length,31);
assert.throws(()=>scenarioSlug('../../'),/slug/);
const studio=emptyCreatorStudio();
studio.missions=[{id:'1',title:'Bridge',objective:'Enter',trigger:'manual',encounterName:''}];
const project={id:'prj',title:'First Contact',quickForge:{name:'First Contact',runtimeId:'haloCustomEdition',gameMode:'firefight'},studio,firefight:null};
const stage=assembleHceekSourcePack(project,'mission');
const zipPlan=planHceekSourcePack(project,'mission');
assert.equal(zipPlan.startCommand,'(wake gs_mission)');
assert.equal(zipPlan.scenarioPath,stage.scenarioPath);
assert.equal(zipPlan.scriptDirectory,stage.scriptDirectory);
assert.throws(()=>planHceekSourcePack(project,'firefight'),/configured rules/);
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
      assert.ok(start.includes('(script startup '+(continuous&&startup==='firefight'?'gs_ff_bootstrap':'gs_bootstrap')+'\r\n'));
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
// A scenario has a single HUD reference even when a campaign and a wave
// controller run together. Compare both exports to the native writer contract.
{
  const objective='Rally at the east door = Δ';
  const caption='Pilot ready. Proceed to extraction.';
  const escort={id:'rescue',title:'Rescue',objective:'Private notes',trigger:'escort',triggerRef:'rally',
    encounterName:'survivors',escortFailure:'continue',hudObjective:true,hudText:objective,
    soundCue:{importId:'radio',soundPath:'sound/radio',gain:1,delayMs:0,phase:'start',caption}};
  const story={...studio,missions:[studio.missions[0],escort]};
  const expected=[
    {name:'gs_mission_fail_2',text:'Rescue failed: not enough survivors. Continuing the operation.'},
    {name:'gs_mission_cue_2',text:caption},
    {name:'gs_mission_obj_2',text:objective},
  ];
  const hudBytes=rows=>Buffer.from('\ufeff'+rows.map(row=>row.name+'='+row.text+'\r\n').join(''),'utf16le');
  for(const mixed of [false,true]){
    const authored={...(mixed?withReset:project),studio:story};
    const snapshot=JSON.stringify(authored);
    const review=reviewCreatorScripts(authored);
    assert.deepEqual(review.errors,[]);
    const mission=review.scripts.find(row=>row.filename==='gs_mission.hsc');
    assert.deepEqual(mission.hudMessages,expected);
    const refs=inspectScenarioBindings(review.scripts,null).filter(row=>row.dependency.startsWith('hud_message:'));
    assert.equal(refs.length,3);
    assert(refs.every(row=>row.status==='presentInAuthoringSource'));
    const name=mixed?'gs_scenario_messages.hmt':'gs_mission_messages.hmt';
    const waves=review.scripts.find(script=>script.filename==='gs_firefight.hsc')?.hudMessages??[];
    const entries=[...expected,...waves];
    assert.equal(mixed,waves.length>0);
    for(const [pack,tool] of [[creatorScriptZip(review),false],[assembleHceekSourcePack(authored,'mission').bytes,true]]){
      const zip=unzipSync(pack),info=JSON.parse(read(zip,'READ_ME_FIRST.json'));
      assert.deepEqual(info.messageSources,[name]);
      assert.deepEqual(Object.keys(zip).filter(file=>file.endsWith('.hmt')),[name]);
      assert.deepEqual(Buffer.from(zip[name]),hudBytes(entries));
      for(const script of review.scripts){
        const manifest=JSON.parse(read(zip,tool?'manifests/'+script.filename+'.json':script.filename+'.manifest.json'));
        assert.equal(manifest.hudMessages.sourceFile,name);
        assert.deepEqual(manifest.hudMessages.messages,script.hudMessages);
        const hsc=read(zip,(tool?info.scriptDirectory+'/':'')+script.filename);
        for(const [,key] of hsc.matchAll(/\(hud_set_(?:objective|help)_text\s+([a-z0-9_]+)\)/gi)){
          if(key!=='none')assert.equal(entries.filter(row=>row.name===key).length,1,key);
        }
      }
    }
    assert.equal(JSON.stringify(authored),snapshot);
    const bad=messages=>creatorScriptZip({...review,scripts:[{...mission,hudMessages:messages}]});
    assert.throws(()=>bad(expected.slice(1)),/missing/);
    assert.throws(()=>bad([...expected,{...expected[0],name:expected[0].name.toUpperCase()}]),/unique/);
    for(const text of ['injected\r\nname=bad','%a','\ud800','\u0085','a'.repeat(255)])
      assert.throws(()=>bad([{...expected[0],text},...expected.slice(1)]),/Check gs_mission_fail_2/);
    assert.throws(()=>bad([...expected,...Array.from({length:129},(_,i)=>({name:'line_'+i,text:'a'.repeat(254)}))]),/combined HUD/);
  }
  const retry={...story,missions:[{...story.missions[0],trigger:'timer',timerSeconds:1,checkpoint:true},
    {...escort,escortFailure:'retryCheckpoint'}]};
  const rescued=reviewCreatorScripts({...project,studio:retry});
  assert.deepEqual(rescued.errors,[]);
  assert.equal(rescued.scripts[0].hudMessages[0].text,'Rescue failed. Returning to the last safe checkpoint.');
  const numbered={...studio,missions:[
    {id:'deploy',title:'Launch',objective:'Reach the gate',trigger:'deviceActivated',triggerRef:'extraction_deploy',encounterName:'',squadBriefing:true,squadNumber:1},
    {...studio.missions[0],hudObjective:true,hudText:'Shared orders'},
    {...escort,squadNumber:1,allowSharedPresentation:true},
    {id:'return',title:'Extract',objective:'Return',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:'',squadNumber:1}]};
  const squads=reviewCreatorScripts({...project,studio:numbered},true);
  assert.deepEqual(squads.errors,[]);
  assert.deepEqual(squads.scripts[0].hudMessages,[
    {name:'sq01_title',text:'Launch'},{name:'sq01_brief',text:'Reach the gate'},
    {name:'gs_mission_obj_2',text:'Shared orders'},...expected.map(row=>({...row,name:row.name.replace('_2','_3')}))]);
  assert(creatorScriptZip(squads).length>0);
  // The Forerunner pack can run squad logic. Stock editing kits cannot.
  const scoped={...project,studio:numbered};
  assert.throws(()=>planHceekSourcePack(scoped,'mission'),/Forerunner/i);
  assert.throws(()=>assembleHceekSourcePack(scoped,'mission'),/Forerunner/i);
  const silent=unzipSync(creatorScriptZip(reviewCreatorScripts(project)));
  assert.deepEqual(JSON.parse(read(silent,'READ_ME_FIRST.json')).messageSources,[]);
  assert(!Object.keys(silent).some(name=>name.endsWith('.hmt')));
  console.log('PASS: shared campaign and Firefight HUD source, radio captions, squad numbering and rescue outcomes in both ZIP formats');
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
// Use the actual emitted wave names and assignments. The groups share a
// zone and must occupy disjoint slots even when Halo reorders its starts.
{
  const shared=structuredClone(routed);
  shared.firefight.waves[0].groups[1].spawnZoneId='second';
  const {scripts,errors}=reviewCreatorScripts(shared);
  assert.deepEqual(errors,[]);
  const groups=scripts.find(s=>s.scenarioPlan).scenarioPlan.encounters;
  assert.equal(groups.length,2);
  const positions=[[[1.625,3.625,0]],[[1.625,4.375,0],[2.375,3.625,0]]];
  const actors=[{class:'actv',id:22,external:false,dataOffset:700,path:'Characters\\Elite\\Elite'}];
  const compiled={header:{scenarioType:0},tags:actors,encounters:groups.map(({name,count},i)=>({
    name,squads:['round_squad'],details:{flags:1,squads:[{normalCount:count,insaneCount:count,startingLocations:
      positions[i].map(position=>({position,actorVariantTagId:22,facing:Math.fround(Math.PI/2)}))}]}
  }))};
  const recovered={missionSource:{encounters:groups.map(({name})=>({name,initiallyCreated:false}))},
    scenarioStartSquads:groups.map(({name,count},i)=>({encounter:i,encounterName:name,name:'source_squad',
      normalCount:count,insaneCount:count,starts:positions[i].map(position=>({
        position,actorVariantPath:groups[i].actorVariantPath,facingRadians:-3*Math.PI/2
      }))}))};
  const waves=(cache,source)=>inspectScenarioBindings(scripts,cache,null,[],undefined,undefined,source?.scenarioStartSquads,
    undefined,undefined,source).filter(c=>c.dependency.startsWith('ai_encounter:'));
  assert.deepEqual(waves(compiled).map(r=>r.status),['presentInImportedCache','presentInImportedCache']);
  assert.deepEqual(waves(compiled,recovered).map(r=>r.status),['presentInNativeSource','presentInNativeSource']);
  const edit=(change,source=false)=>{
    const example=structuredClone(source?recovered:compiled);
    change(example);
    const result=source?waves(compiled,example):waves(example);
    assert.equal(result[1].status.startsWith('present'),false,result[1].detail);
    return result[1];
  };
  assert.match(edit(c=>delete c.encounters[1].details).detail,/Only the name/);
  assert.match(edit(c=>c.encounters[1].details.flags=0).detail,/automatic/);
  assert.match(edit(c=>c.encounters[1].details.squads[0].insaneCount=1).detail,/Normal and Insane/);
  assert.match(edit(c=>c.encounters[1].details.squads[0].startingLocations.pop()).detail,/at least 2/);
  assert.match(edit(c=>c.tags.push({...c.tags[0]})).detail,/resolved/);
  assert.match(edit(c=>c.tags[0].external=true).detail,/resolved/);
  assert.match(edit(c=>c.tags[0].path='actors/grunt').detail,/grunt/);
  assert.match(edit(c=>c.encounters[1].details.squads[0].startingLocations[1].position=positions[1][0]).detail,/Expected an enemy start/);
  assert.match(edit(c=>c.scenarioStartSquads[1].starts[0].facingRadians=0,true).detail,/90°/);
  assert.match(edit(c=>c.missionSource.encounters[1].initiallyCreated=true,true).detail,/automatic/);
  assert.match(edit(c=>c.scenarioStartSquads[1].starts[0].actorVariantPath='actors/grunt',true).detail,/grunt/);
  assert.equal(edit(c=>delete c.scenarioStartSquads[1].starts[0].actorVariantPath,true).status,'notInspectable');
  assert.equal(edit(c=>delete c.scenarioStartSquads,true).status,'notInspectable');
  assert.equal(edit(c=>c.missionSource.encounters.push({...c.missionSource.encounters[1]}),true).status,'absentInNativeSource');
  const split=structuredClone(recovered);
  const original=split.scenarioStartSquads[1];
  original.normalCount=original.insaneCount=1;
  split.scenarioStartSquads.push({...original,name:'second',starts:[original.starts.pop()]});
  assert.equal(waves(compiled,split)[1].status,'presentInNativeSource');
  original.starts.push(split.scenarioStartSquads[2].starts.pop());
  assert.match(waves(compiled,split)[1].detail,/each squad enough starts/);
  const spawn={kind:'Player spawn',position:[1.625,4.375,1.99]};
  assert.match(edit(c=>c.objects=[spawn]).detail,/2 world units/);
  assert.match(edit(c=>c.scenarioPlayerStarts=[spawn],true).detail,/2 world units/);
  spawn.position[2]=2;
  assert.equal(waves({...compiled,objects:[spawn]})[1].status,'presentInImportedCache');
  assert.equal(waves({...compiled,objects:[{...spawn,position:positions[1][0]}]},recovered)[1].status,'presentInNativeSource');
  console.log('PASS: generated Firefight handoff checks actor paths, difficulty, ownership, disjoint starts and facing.');
}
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

if(nativeTags){
  const {withDevelopmentWorkspace}=await import('./native-qa-storage.mjs');
  const fs=await import('node:fs/promises'),path=await import('node:path');
  const {createHash}=await import('node:crypto'),{promisify}=await import('node:util');
  const exec=promisify((await import('node:child_process')).execFile);
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const tools=path.resolve(process.env.SPARK_QA_INVADER??'tools/invader');
  await withDevelopmentWorkspace('native-tag-check',async context=>{
    const work=await fs.mkdtemp(path.join(context.directory,'script-tags-'));
    const run=async(tool,args,root)=>{
      const {stdout,stderr}=await exec(path.join(tools,'invader-'+tool+'.exe'),['-t',path.join(root,'tags'),...args],
        {cwd:root,windowsHide:true,timeout:20000,maxBuffer:1024*1024});
      assert.doesNotMatch(stdout+'\n'+stderr,/ERROR:|Failed to/i);
      return stdout.trim();
    };
    const message='Reach the gate = Δ';
    const mixed={...withReset,studio:{...studio,missions:[{...studio.missions[0],trigger:'timer',timerSeconds:1,
      hudObjective:true,hudText:message}]}};
    const receipts=[];
    for(const [authoring,start,engine] of [[mixed,'none','mcc-cea'],[finite,'none','gbx-custom'],[finite,'firefight','gbx-custom'],[mixed,'firefight','mcc-cea'],[mixed,'mission','gbx-custom']]){
      const root=path.join(work,String(receipts.length)),data=path.join(root,'data');
      const pack=assembleHceekSourcePack(authoring,start);
      const files=unzipSync(pack.bytes),meta=JSON.parse(read(files,'READ_ME_FIRST.json'));
      const scenario='levels/quickforge/first_contact/first_contact',tag=scenario+'.scenario';
      assert.equal(meta.scenarioPath.replaceAll('\\','/'),scenario);
      const scriptDir=path.join(data,path.dirname(scenario),'scripts');
      await fs.mkdir(scriptDir,{recursive:true});
      await fs.mkdir(path.join(root,'tags',path.dirname(scenario)),{recursive:true});
      assert.deepEqual(meta.sourceFiles.sort(),[...(start==='none'?[]:['gs_bootstrap.hsc']),'gs_firefight.hsc','gs_mission.hsc']);
      for(const file of meta.sourceFiles)await fs.writeFile(path.join(scriptDir,file),
        files['data/levels/quickforge/first_contact/scripts/'+file],{flag:'wx'});
      const create=['-N','-S','type','singleplayer','-I','encounters','1','end','-S','encounters[0].name','gs_w01_g01'];
      const edit=(...args)=>run('edit',[...args,tag],root);
      let hud;
      if(authoring===mixed){
        const name='gs_scenario_messages';
        assert.deepEqual(meta.messageSources,[name+'.hmt']);
        const hmt=files[name+'.hmt'];
        await fs.writeFile(path.join(data,name+'.hmt'),hmt,{flag:'wx'});
        await run('string',['-d',data,'-T','hud_message_text',name],root);
        const ref=name+'.hud_message_text';
        const messages=['gs_mission','gs_firefight'].flatMap(id=>JSON.parse(read(files,'manifests/'+id+'.hsc.json')).hudMessages.messages);
        assert.equal(messages[0].text,message);
        const names=await run('edit',['-G','messages[*].name',ref],root);
        assert.deepEqual(names.split(/\r?\n/),messages.map(m=>m.name));
        const bytes=await fs.readFile(path.join(root,'tags',ref));
        const text=Buffer.from(messages.map(m=>m.text+'\0').join(''),'utf16le');
        assert.equal(bytes.readUInt32BE(64),text.length);
        assert.deepEqual(bytes.subarray(192,192+text.length),text);
        hud={messages:messages.length,source:sha(hmt),tag:sha(bytes)};
        create.push('-S','hud_messages',ref,'-I','player_starting_profile','1','end','-S','player_starting_profile[0].name','gs_firefight_start');
      }
      await edit(...create);
      const compile=()=>run('script',['-d',data,'-E','-g',engine,scenario],root);
      await compile();
      const names=(await edit('-G','scripts[*].name')).split(/\r?\n/);
      const boot=start==='firefight'&&authoring===mixed?'gs_ff_bootstrap':'gs_bootstrap';
      const types=(await edit('-G','scripts[*].script_type')).split(/\r?\n/);
      assert.equal(types.length,names.length);
      assert.deepEqual(names.filter((_,i)=>types[i]==='startup'),start==='none'?[]:[boot]);
      for(const id of ['gs_mission','gs_firefight'])assert.equal(names.filter(n=>n===id).length,1,id);
      assert.equal(types[names.indexOf('gs_mission')],'dormant');
      assert.equal(await edit('-G','scripts['+names.indexOf('gs_firefight')+'].script_type'),authoring===mixed?'continuous':'dormant');
      const source=path.join(root,'tags',tag);
      receipts.push({engine,start,zip:sha(pack.bytes),scenario:sha(await fs.readFile(source)),hud});
      if(authoring===finite){
        await edit('-S','encounters[0].name','different_group');
        const before=sha(await fs.readFile(source));
        await assert.rejects(compile,error=>Number.isInteger(error.code)&&error.code!==0&&/gs_w01_g01/i.test(error.stderr+error.stdout));
        assert.equal(sha(await fs.readFile(source)),before);
      }
    }
    console.log(JSON.stringify({exportedScriptTags:receipts,missingGroupRejected:true,cacheBuilt:false,gameplayVerified:false}));
  });
}
