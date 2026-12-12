import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { emptyCreatorStudio } from '../src/creatorStudio.ts';
import { recoveredCampaignMission, validateRegionalMission } from '../src/haloScript.ts';
import { compiledScenario } from './megaworld-boarding-structure.mjs';

const [work, parent, timberline] = process.argv.slice(2);
assert.ok(work && parent, 'Pass the owned extracted passenger workspace and its exact input map.');
const recipe = JSON.parse(await fs.readFile('docs/fixtures/megaworld-infinity-regional-repair.json','utf8')).airliftMission;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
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
