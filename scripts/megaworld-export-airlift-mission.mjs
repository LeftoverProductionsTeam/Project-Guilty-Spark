import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { emptyCreatorStudio } from '../src/creatorStudio.ts';
import { haloSourceDeclarations, recoveredCampaignMission, validateRegionalMission } from '../src/haloScript.ts';
import { compiledScenario } from './megaworld-boarding-structure.mjs';
import { runDevelopmentCommand, withDevelopmentWorkspace } from './native-qa-storage.mjs';

const [work, parent, timberline] = process.argv.slice(2);
const recipes = JSON.parse(await fs.readFile('docs/fixtures/megaworld-infinity-regional-repair.json','utf8'));
const recipe = recipes.airliftMission;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const integratedExtraction = work === '--complete-integrated-extraction';
if (integratedExtraction || work === '--complete-extraction' || work === '--shelter-covenant-court') {
  assert.ok(parent && timberline, 'Pass the validated Covenant court cache and existing private handoff directory.');
  const selected=work==='--shelter-covenant-court' ? {...recipes.extractionMission,...recipes.extractionPatrol} : recipes.extractionMission;
  if (integratedExtraction) {
    selected.parentSha256 = 'f810de23d9ab0d4d7ab75c4e6c21161147a8c09f6b5d2a0b3de475e1c91b2b52';
    selected.parentModeSha256 = 'f4cda9e402078a094874315eaec9bed48b15b3b66d646681e5da484b10eb5403';
  }
  await completeExtraction(parent,timberline,selected);
  process.exit(0);
}
assert.ok(work && parent, 'Pass the owned extracted passenger workspace and its exact input map.');
const installed = timberline && await fs.readFile(timberline);
if (installed) {
  assert.equal(hash(installed), 'c9081b585afca192f9d7681548586c156bcd5c6df21446e52275ecfa45bdb822');
  recipe.parentSha256 = 'cc0ca28d0c6218052618da8a1251fff30db24857442f4aa59c459277eb8bf416';
  recipe.parentModeSha256 = '0e1f95372b8b24796b66b7056337274b5a61551913d31f560f9745f87eb2f8c3';
}

const parentBytes = await fs.readFile(parent);
const receiptBytes = await fs.readFile(parent.replace(/\.map$/, '.spark-mode.json'));
assert.equal(hash(receiptBytes), recipe.parentModeSha256);
const receipt = JSON.parse(receiptBytes.toString('utf8'));
assert.equal(hash(parentBytes), recipe.parentSha256);
assert.equal(receipt.cacheSha256, recipe.parentSha256);
assert.equal(receipt.extractionPools.length, 19);
if (installed) {
  const prior = JSON.parse(await fs.readFile(timberline.replace(/\.map$/, '.spark-mode.json'), 'utf8'));
  assert.equal(prior.cacheSha256, hash(installed));
  for (const [key, value] of Object.entries(receipt)) {
    if (key !== 'fileName' && key !== 'cacheSha256') assert.deepEqual(value, prior[key], key);
  }
}

assert.equal(await fs.readFile(path.join(work,'prepared'),'utf8'), 'exact pair recovered');

const scenario = 'levels/test/timberland/timberland';
const tag = scenario + '.scenario';
const tags = path.join(work, 'tags');
const data = path.join(work, 'data');
const scriptDir = path.join(data, 'levels/test/timberland/scripts');
const invader = '/mnt/d/Project Guilty Spark/tools/invader-mcc-placement/';
const linux = file => '/mnt/' + file[0].toLowerCase() + file.slice(2).replaceAll('\\','/');
const run = (tool, args, maxBuffer = 32 * 1024 ** 2) => execFileSync('wsl.exe',['--exec',invader+tool,...args],
  { encoding:'utf8', maxBuffer, windowsHide:true });
const edit = (args, root = tags) => run('invader-edit', ['-t', linux(root), ...args, tag]).trim();
const get = (key, root) => edit(['-G',key], root).split(/\r?\n/);
const count = key => Number(edit(['-C',key]));
const originalTag = path.join(tags,tag);
const originalScenario = await fs.readFile(originalTag);
const originalScript = path.join(scriptDir,'extracted.hsc');
const hsc = await fs.readFile(originalScript,'utf8');
const pilotGraph = 'characters/marine/marine.model_animations';
const pilotGraphFile = path.join(tags, pilotGraph);
const originalPilotGraph = await fs.readFile(pilotGraphFile);
const editPilot = (args, root = tags) =>
  run('invader-edit', ['-t', linux(root), ...args, pilotGraph]).trim();
const pilotLabels = editPilot(['-G', 'units[*].label']).split(/\r?\n/);
const seatIdleKey = label => {
  const index = pilotLabels.indexOf(label);
  assert.ok(index >= 0 && pilotLabels.lastIndexOf(label) === index, label);
  const seat = 'units[' + index + '].weapons[0]';
  assert.equal(editPilot(['-G', seat + '.name']), 'unarmed');
  return seat + '.animations[0].animation';
};
const pelicanIdleKey = seatIdleKey('P-driver');
const chairIdle = editPilot(['-G', seatIdleKey('pchair-driver')]);
assert.match(chairIdle, /^\d+$/);
assert.notEqual(chairIdle, '65535');
assert.match(editPilot(['-G', 'animations[' + chairIdle + '].name']), /^pchair-driver unarmed idle/);
assert.ok(Number(editPilot(['-G', 'animations[' + chairIdle + '].frame_count'])) > 0);
const originalIdle = editPilot(['-G', pelicanIdleKey]);
assert.ok(['65535', chairIdle].includes(originalIdle), 'Unexpected Pelican driver idle');
let generatedScript;

try {
  const args=[];
  const set = (key,value) => args.push('-S',key,String(value));
  const add = (key,rows) => args.push('-I',key,String(rows),'end');
  const names = get('object_names[*].name');
  const controlNames = get('controls[*].name').map(Number);
  const name = count('object_names'), group = count('device_groups'), control = count('controls');
  const newControlSources = [];
  const fields = ['power','position'];
  add('object_names',recipe.terminals.length);
  add('device_groups',recipe.terminals.reduce((total, terminal) => total + fields.length + Number(terminal.ready), 0));
  let groupOffset = group;
  for (const [offset,terminal] of recipe.terminals.entries()) {
    const sample = controlNames.indexOf(names.indexOf(terminal.deploy));
    assert.ok(sample >= 0 && !names.includes(terminal.name));
    newControlSources.push(sample);
    args.push('-c','controls['+sample+']','end');
    set('object_names['+(name+offset)+'].name',terminal.name);
    const groups = terminal.ready ? [...fields,'ready'] : fields;
    for (const [i,suffix] of groups.entries()) {
      set('device_groups['+(groupOffset+i)+'].name',terminal.name+'_'+suffix);
      set('device_groups['+(groupOffset+i)+'].initial_value',i===0 ? 1 : 0);
    }
    const values = {name:name+offset, power_group:groupOffset, position_group:groupOffset+1, position:terminal.position,
      'control_flags.usable_from_both_sides':1};
    for (const [field,value] of Object.entries(values))
      set('controls['+(control+offset)+'].'+field,value);
    groupOffset += groups.length;
  }
  for (const store of ['extraction_unsc_store','extraction_covenant_store']) {
    const index = controlNames.indexOf(names.indexOf(store));
    assert.ok(index >= 0, store);
    set('controls['+index+'].control_flags.usable_from_both_sides',1);
  }

  const encounters = get('encounters[*].name');
  const model = encounters.indexOf(recipe.encounter.seed);
  const encounter = count('encounters');
  assert.ok(model >= 0 && !encounters.includes(recipe.encounter.name));
  assert.ok(!receipt.extractionPools.some(pool => pool.encounters.includes(encounter)));
  assert.equal(get('encounters['+model+'].manual_bsp_index')[0],'0');
  args.push('-c','encounters['+model+']','end');
  set('encounters['+encounter+'].name',recipe.encounter.name);
  set('encounters['+encounter+'].flags.not_initially_created',1);

  const lists=get('command_lists[*].name');
  for (const [list, changes] of Object.entries(recipe.returnApproaches)) {
    const index = lists.indexOf(list);
    assert.ok(index>=0 && lists.lastIndexOf(list)===index);
    for(const [field,{before,after}] of Object.entries(changes)){
      const key='command_lists['+index+'].'+field;
      assert.equal(get(key)[0],before);
      set(key,after);
    }
  }
  // The native AI returns to combat when a command list finishes. Let
  // HaloScript switch lists only after the actual touchdown signal.
  for (const ship of ['pelican','spirit']) {
    for (const leg of ['deploy','recall','home']) {
      const name = 'pt_'+ship+'_'+leg;
      const index = lists.indexOf(name);
      assert.ok(index >= 0 && lists.lastIndexOf(name) === index, name);
      const commands = 'command_lists['+index+'].commands';
      const next = commands+'['+count(commands)+']';
      add(commands,1);
      set(next+'.atom_type','wait');
      set(next+'.atom_modifier',2); // Wait until told to advance.
    }
  }
  edit(['-n',...args]);
  // Reuse the stock seated pilot pose in the Marine's existing Pelican driver slot.
  if (originalIdle !== chairIdle) editPilot(['-n', '-S', pelicanIdleKey, chairIdle]);

  const alias = '(ai_set_team pt_pelican_pilot/source_squad none)';
  const nativeDefault = '(ai_set_team pt_pelican_pilot/source_squad default)';
  assert.equal(hsc.split(alias).length + hsc.split(nativeDefault).length, 3);
  await fs.writeFile(originalScript,hsc.replace(alias,nativeDefault));
  const flags = get('cutscene_flags[*].name');
  const defenseWaypoint = recipe.defenseWaypoint;
  const missions = recipe.missions.map(beat => beat.encounterName === recipe.encounter.name &&
    flags.filter(name => name === defenseWaypoint.flag).length === 1
    ? {...beat, guidance:defenseWaypoint} : beat);
  validateRegionalMission(missions);
  const mission = recoveredCampaignMission({...emptyCreatorStudio(),missions},'startup',true);
  await fs.writeFile(path.join(scriptDir,mission.filename),mission.content,{flag:'wx'});
  generatedScript = path.join(scriptDir,mission.filename);
  const filename='megaworld_19_airlift_operation.map';
  const built=path.join(work,'timberland.map');
  const compileLog=run('invader-build',['-g','mcc-cea','-S','data','-d',linux(data),'-t',linux(tags),
    '-m',linux(work),'--resource-usage','none',scenario]);
  console.log(compileLog.split(/\r?\n/).slice(-12).join('\n'));

  // The loose-tag round trip discards compiled region masks. Match exact
  // placement records before carrying the original masks into the new cache.
  const compiled = await fs.readFile(built);
  const before = compiledScenario(parentBytes), after = compiledScenario(compiled);
  for(const [block,stride] of [[0x210,72],[0x228,120],[0x240,120],[0x258,40],[0x270,92],[0x294,64],[0x2ac,64],[0x2c4,88],[0x2dc,40]]){
    const original=before(block,stride),result=after(block,stride);
    assert.equal(result.length,original.length+(block===0x2ac?newControlSources.length:0));
    for (const [i,row] of original.entries()) {
      if (block===0x210 && i===48) {
        assert.equal(row.readUInt16LE(0),65535);
        row.copy(result[i]);
      } else {
        assert.deepEqual(result[i].subarray(0,32),row.subarray(0,32));
        result[i].writeUInt16LE(row.readUInt16LE(32),32);
      }
    }
    if(block===0x2ac)
      for (const [offset,source] of newControlSources.entries())
        result[original.length+offset].writeUInt16LE(original[source].readUInt16LE(32),32);
  }
  if (installed) {
    const original = compiledScenario(installed);
    const names = read => read(0x204,36).map(row => row.toString('ascii',0,32).split('\0',1)[0]);
    for (const name of names(original).filter(name => /^(extraction_|gs_)/.test(name))) {
      assert.ok(names(after).includes(name), 'Missing installed object: ' + name);
    }
    // Match the newer native switch graph and its exact volumes after compiling.
    const volumes = read => read(0x360,96).map(row => ({
      type:row.readUInt16LE(0),name:row.toString('ascii',4,36).split('\0',1)[0],
      basis:[48,52,56,60,64,68,72,76,80,84,88,92].map(offset=>row.readFloatLE(offset)),
    }));
    assert.deepEqual(volumes(after),volumes(before));
    assert.deepEqual(after(0x39c,8),before(0x39c,8));
    assert.equal(after(0x5a4,32).length,14);
  }
  await fs.writeFile(built,compiled);
  execFileSync(path.resolve('tools/invader/invader-crc.exe'),['-f',built],{windowsHide:true});
  const readback=path.join(work,'mission-readback-'+hash(compiled).slice(0,8));
  await fs.mkdir(readback);
  run('invader-extract',['-t',linux(readback),'-s','*.scenario','-s','*.scenario_structure_bsp','-s',pilotGraph,linux(built)]);
  assert.equal(editPilot(['-G', pelicanIdleKey], readback), chairIdle, 'Compiled Pelican driver idle');
  for(const bsp of get('structure_bsps[*].structure_bsp')){
    const relative=bsp.replaceAll('\\','/');
    assert.equal(hash(await fs.readFile(path.join(readback,relative))),hash(await fs.readFile(path.join(tags,relative))),bsp);
  }
  for(const key of ['command_lists[*].points[*].position','command_lists[*].commands[*].atom_type',
      'command_lists[*].commands[*].command','command_lists[*].commands[*].atom_modifier','encounters[*].name','device_groups[*].name','controls[*].position','controls[*].control_flags.usable_from_both_sides','netgame_equipment[*].item_collection'])
    assert.deepEqual(get(key,readback),get(key),key);
  assert.ok(get('scripts[*].name',readback).includes('forerunner_squad_01_complete'));
  assert.ok(get('scripts[*].name',readback).includes('forerunner_squad_01_begin'));
  assert.deepEqual(get('controls['+control+'].position',readback),get('controls['+control+'].position'));
  const audit=Object.fromEntries(['crc32_mismatched','is_protected','stub_count'].map(key=>
    [key,run('invader-info',['-T',key,linux(built)]).trim()]));
  assert.ok(Object.values(audit).every(value=>value==='0'),JSON.stringify(audit));
  const map=path.join(work,filename),mapSha256=hash(await fs.readFile(built));
  assert.match(recipe.mapDescription,/^[ -~]{1,127}$/,'The map description must fit the native description field');
  await fs.rename(built,map);
  await fs.writeFile(map.replace(/\.map$/,'.spark-mode.json'),JSON.stringify({...receipt,fileName:filename,cacheSha256:mapSha256},null,2)+'\n',{flag:'wx'});
  await fs.writeFile(map.replace(/\.map$/,'.txt'),recipe.mapDescription+'\n',{flag:'wx'});
  console.log(JSON.stringify({map, mapSha256, missionSource:path.join(scriptDir,mission.filename), audit}));
} catch(error) {
  if (generatedScript) await fs.rm(generatedScript);
  throw error;
} finally {
  await fs.writeFile(originalTag,originalScenario);
  await fs.writeFile(originalScript,hsc);
  if (originalIdle !== chairIdle) await fs.writeFile(pilotGraphFile,originalPilotGraph);
}

async function completeExtraction(input, destination, missionRecipe) {
  const original = await fs.readFile(input);
  const receiptPath = input.replace(/\.map$/i, '.spark-mode.json');
  const modeBytes = await fs.readFile(receiptPath);
  const mode = JSON.parse(modeBytes);
  assert.equal(hash(original), missionRecipe.parentSha256);
  assert.equal(hash(modeBytes), missionRecipe.parentModeSha256);
  assert.equal(mode.cacheSha256, missionRecipe.parentSha256);
  assert.equal(mode.fileName, path.basename(input));
  const outputName = integratedExtraction ? 'megaworld_19_integrated_extraction' : missionRecipe.rivalPatrol
    ? 'megaworld_19_extraction_sheltered_court' : 'megaworld_19_extraction_operations';
  const output = path.join(destination, outputName);
  for (const suffix of ['.map','.spark-mode.json','-readback.json','.txt'])
    await assert.rejects(fs.lstat(output+suffix), {code:'ENOENT'});

  const scenarioName = 'levels/test/timberland/timberland';
  const tag = scenarioName + '.scenario';
  const scriptPath = 'levels/test/timberland/scripts/extracted.hsc';
  const linuxPath = file => '/mnt/' + file[0].toLowerCase() + file.slice(2).replaceAll('\\','/');
  const win = (tool,args) => execFileSync(path.resolve('tools/invader','invader-'+tool+'.exe'),args,{
    windowsHide:true, encoding:'utf8',maxBuffer:16*1024**2
  }).trim();
  const normalize = source => source.replaceAll('\r\n','\n')
    .replaceAll('(ai_set_team pt_pelican_pilot/source_squad none)','(ai_set_team pt_pelican_pilot/source_squad default)');
  await withDevelopmentWorkspace('megaworld-extraction-operations',async context=>{
    const tags=path.join(context.directory,'tags'), data=path.join(context.directory,'data');
    const check=path.join(context.directory,'readback'), scripts=path.join(context.directory,'recovered');
    await Promise.all([tags,data,check,scripts].map(directory=>fs.mkdir(directory)));
    const native = (tool,args) => runDevelopmentCommand('wsl.exe',
      ['--exec',linuxPath(path.resolve('tools/invader-mcc-placement','invader-'+tool)),...args],
      context);
    const extract=path.resolve('tools/invader/invader-extract.exe');
    await runDevelopmentCommand(extract,['-t',tags,input],context,{stdio:['ignore','ignore','inherit']});
    const edit = (root,args) => win('edit',['-t',root,...args,tag]);
    const get = (root,key) => edit(root,['-G',key]).split(/\r?\n/);
    const count = key => Number(edit(tags,['-C',key]));
    win('recover',['-O','-t',tags,'-d',data,tag]);
    const file=path.join(data,scriptPath);
    const old=normalize(await fs.readFile(file,'utf8'));
    const forms = source => new Map(haloSourceDeclarations(source).map(form=>[form.name,form]));
    const formText = (source,form) => source.slice(form.start,form.end);
    const prior=forms(old);
    const changes=[];
    const set = (key,value)=>changes.push('-S',key,String(value));
    const append = key=>changes.push('-I',key,'1','end');
    const groups=get(tags,'device_groups[*].name');
    const names=get(tags,'encounters[*].name');
    let edited=new Map(), additions=[];
    if(missionRecipe.rivalPatrol){
      const index=names.indexOf('extraction_squad_02_bots');
      assert.equal(index,8);
      assert.ok(groups.includes('extraction_squad_02_ready'));
      const encounter='encounters['+index+']';
      const route=missionRecipe.rivalPatrol;
      assert.equal(route.length,3);
      assert.deepEqual(get(tags,encounter+'.manual_bsp_index'),['11']);
      assert.ok(mode.extractionPools.every(pool=>!pool.encounters.includes(index)));
      for(const [field,points] of [
        [encounter+'.squads[0].starting_locations',[route[0],route[2]]],
        [encounter+'.squads[0].move_positions',route],
        [encounter+'.firing_positions',route],
      ]){
        assert.equal(count(field),points.length);
        for(const [i,point] of points.entries())set(field+'['+i+'].position',point.join(','));
      }
      edit(tags,changes);
      await fs.writeFile(file,old);
    }else{
      assert.ok(!groups.includes('extraction_squad_02_ready'));
      append('device_groups');
      set('device_groups['+groups.length+'].name','extraction_squad_02_ready');
      set('device_groups['+groups.length+'].initial_value',0);
      const seed=names.indexOf(missionRecipe.seedEncounter), encounter='encounters['+names.length+']';
      assert.ok(seed>=0 && !names.includes(missionRecipe.encounter));
      assert.deepEqual(get(tags,'encounters['+seed+'].team_index'),['human']);
      assert.equal(count('encounters['+seed+'].squads[0].starting_locations'),missionRecipe.starts.length);
      assert.ok(mode.extractionPools.every(pool=>!pool.encounters.includes(names.length)));
      changes.push('-c','encounters['+seed+']','end');
      set(encounter+'.name',missionRecipe.encounter);
      set(encounter+'.manual_bsp_index',11);
      for(const [i,start] of missionRecipe.starts.entries()){
        const loc=encounter+'.squads[0].starting_locations['+i+']';
        set(loc+'.position',start.position.join(','));
        set(loc+'.facing',start.facing);
      }
      const flags=get(tags,'cutscene_flags[*].name');
      assert.ok(!flags.includes(missionRecipe.waypoint));
      append('cutscene_flags');
      set('cutscene_flags['+flags.length+'].name',missionRecipe.waypoint);
      set('cutscene_flags['+flags.length+'].position',missionRecipe.waypointPosition.join(','));
      edit(tags,changes);

      const unsc=recipe.missions.map(beat=>beat.encounterName===recipe.encounter.name
        ? {...beat,guidance:recipe.defenseWaypoint} : beat);
      const missions=[...unsc,...missionRecipe.missions];
      validateRegionalMission(missions);
      const generated=recoveredCampaignMission({...emptyCreatorStudio(),missions},'startup',true).content;
      const next=forms(generated);
      const gate=(source,craft,id)=>{
        const volume='extraction_'+craft+'_zone', group='extraction_'+craft+'_landed';
        const target='(volume_test_objects '+volume+' (forerunner_squad_'+id+'_players))';
        assert.equal(source.split(target).length,2,craft);
        assert.ok(groups.includes(group));
        return source.replace(target,'(and (>= (device_group_get '+group+') 0.500000) '+
          '(volume_test_object '+volume+' extraction_'+craft+') '+target+')');
      };
      edited=new Map([
        ['gs_sq01_mission',gate(formText(old,prior.get('gs_sq01_mission')),'pelican','01')],
        ['gs_mission',formText(generated,next.get('gs_mission'))]
      ]);
      additions=[...next.keys()].filter(name=>/^(gs_sq02_|forerunner_squad_02_)/.test(name));
      assert.ok(additions.includes('forerunner_squad_02_complete') && additions.every(name=>!prior.has(name)));
      let source=old;
      for(const name of [...edited.keys()].sort((a,b)=>prior.get(b).start-prior.get(a).start)){
        const {start,end}=prior.get(name);
        source=source.slice(0,start)+edited.get(name)+source.slice(end);
      }
      // Put the new declarations ahead of the updated controller that references them.
      const main=forms(source).get('gs_mission').start;
      const covenant=additions.map(name=>{
        const form=formText(generated,next.get(name));
        return name==='gs_sq02_mission'?gate(form,'spirit','02'):form;
      }).join('\n\n');
      await fs.writeFile(file,source.slice(0,main)+covenant+'\n\n'+source.slice(main));
    }
    const ordering = [];
    if (integratedExtraction) {
      const index = path.join(context.directory, 'native-tag-order.txt');
      await fs.writeFile(index, win('info', ['-T', 'tags', input]).replaceAll('\r\n', '\n') + '\n');
      ordering.push('-w', linuxPath(index));
    }
    await native('build',['-q','-g','mcc-cea',...ordering,'-S','data','-d',linuxPath(data),'-t',linuxPath(tags),
      '-m',linuxPath(context.directory),'--resource-usage','none',scenarioName]);
    const cache=path.join(context.directory,'timberland.map');
    const rebuilt=await fs.readFile(cache);
    const before=compiledScenario(original), after=compiledScenario(rebuilt);
    for(const [offset,size] of [[0x210,72],[0x228,120],[0x240,120],[0x258,40],[0x270,92],[0x294,64],[0x2ac,64],[0x2c4,88],[0x2dc,40]]){
      const oldRows=before(offset,size), newRows=after(offset,size);
      assert.equal(newRows.length,oldRows.length);
      for(const [i,row] of oldRows.entries()){
        assert.deepEqual(newRows[i].subarray(0,32),row.subarray(0,32));
        newRows[i].writeUInt16LE(row.readUInt16LE(32),32);
      }
    }
    for(const [offset,size] of [[0x354,52],[0x360,96],[0x39c,8]])
      assert.deepEqual(after(offset,size),before(offset,size));
    const compiledEncounter=missionRecipe.rivalPatrol ? names.indexOf('extraction_squad_02_bots') : names.length;
    assert.equal(after(0x42c,176)[compiledEncounter].readInt16LE(126),11);
    await fs.writeFile(cache,rebuilt);
    win('crc',['-f',cache]);
    const integrity=Object.fromEntries(['crc32_mismatched','is_protected','stub_count','external_tags_count']
      .map(key=>[key,win('info',['-T',key,cache])]));
    assert.ok(Object.values(integrity).every(value=>value==='0'));
    assert.equal(win('info',['-T','tags',cache]),win('info',['-T','tags',input]));
    await runDevelopmentCommand(extract,['-t',check,'-s','*.scenario','-s','*.scenario_structure_bsp',cache],context,{stdio:['ignore','ignore','inherit']});
    const structures=get(tags,'structure_bsps[*].structure_bsp').map(name=>name.replaceAll('\\','/'));
    assert.equal(structures.length,14);
    for(const item of structures) assert.equal(hash(await fs.readFile(path.join(tags,item))),hash(await fs.readFile(path.join(check,item))),item);
    for(const field of ['encounters[*].name','encounters[*].manual_bsp_index','device_groups[*].name',
      'encounters[*].squads[*].starting_locations[*].position','encounters[*].squads[*].move_positions[*].position',
      'encounters[*].firing_positions[*].position','controls[*].position','cutscene_flags[*].position',
      'command_lists[*].points[*].position','command_lists[*].commands[*].atom_type','command_lists[*].commands[*].command'])
      assert.deepEqual(get(check,field),get(tags,field),field);
    win('recover',['-O','-t',check,'-d',scripts,tag]);
    const recovered=normalize(await fs.readFile(path.join(scripts,scriptPath),'utf8'));
    const compiled=forms(recovered);
    for(const [name,form] of prior) if(!edited.has(name)) assert.equal(formText(recovered,compiled.get(name)).replace(/\s+/g,' '),
      formText(old,form).replace(/\s+/g,' '),name);
    assert.equal(compiled.size,prior.size+additions.length);
    for(const [craft,id] of [['pelican','01'],['spirit','02']]){
      const insertion=formText(recovered,compiled.get('gs_sq'+id+'_mission')).replace(/\s+/g,' ');
      assert.ok(insertion.includes('(>= (device_group_get extraction_'+craft+'_landed) 0.500000)'));
      assert.ok(insertion.includes('(volume_test_object extraction_'+craft+'_zone extraction_'+craft+')'));
    }
    assert.match(formText(recovered,compiled.get('gs_sq02_mission')),/device_group_set extraction_squad_02_ready 1/);
    assert.match(formText(recovered,compiled.get('forerunner_squad_02_complete')),/set gs_sq02_settled_6 (?:true|1)\)/);
    const mapSha256=hash(await fs.readFile(cache));
    const requiredNativeFeatures=[...new Set([...mode.requiredNativeFeatures,'extraction.squad_objectives.v1','extraction.squad_begin.v1'])];
    const receipt=JSON.stringify({...mode,fileName:path.basename(output)+'.map',cacheSha256:mapSha256,requiredNativeFeatures},null,2)+'\n';
    const report={mapSha256,modeSha256:hash(receipt),parentSha256:hash(original),nativeBspMatches:structures.length,
      originalForms:prior.size,newSquad02Forms:additions.length,encounter:missionRecipe.encounter,starts:missionRecipe.starts,
      waypoint:missionRecipe.waypoint,rivalPatrol:missionRecipe.rivalPatrol,integrity};
    await fs.copyFile(cache,output+'.map',1);
    await fs.writeFile(output+'.spark-mode.json',receipt,{flag:'wx'});
    await fs.writeFile(output+'-readback.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});
    await fs.writeFile(output+'.txt',missionRecipe.mapDescription+'\n',{flag:'wx'});
    console.log(JSON.stringify(report,null,2));
  },{reservationBytes:2*1024**3});
}
