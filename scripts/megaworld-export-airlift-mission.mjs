import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { emptyCreatorStudio } from '../src/creatorStudio.ts';
import { recoveredCampaignMission, validateRegionalMission } from '../src/haloScript.ts';

const [work, parent] = process.argv.slice(2);
assert.ok(work && parent, 'Pass the owned extracted passenger workspace and its exact input map.');
const recipe = JSON.parse(await fs.readFile('docs/fixtures/megaworld-infinity-regional-repair.json','utf8')).airliftMission;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const parentBytes = await fs.readFile(parent);
const receiptBytes = await fs.readFile(parent.replace(/\.map$/, '.spark-mode.json'));
assert.equal(hash(receiptBytes), recipe.parentModeSha256);
const receipt = JSON.parse(receiptBytes.toString('utf8'));
assert.equal(hash(parentBytes), recipe.parentSha256);
assert.equal(receipt.cacheSha256, recipe.parentSha256);
assert.equal(receipt.extractionPools.length, 19);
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

  const alias = '(ai_set_team pt_pelican_pilot/source_squad none)';
  assert.equal(hsc.split(alias).length,2);
  await fs.writeFile(originalScript,hsc.replace(alias,'(ai_set_team pt_pelican_pilot/source_squad default)'));
  validateRegionalMission(recipe.missions);
  const mission = recoveredCampaignMission({...emptyCreatorStudio(),missions:recipe.missions},'startup',true);
  await fs.writeFile(path.join(scriptDir,mission.filename),mission.content,{flag:'wx'});
  generatedScript = path.join(scriptDir,mission.filename);
  const filename='megaworld_19_airlift_operation.map';
  const built=path.join(work,'timberland.map');
  const compileLog=run('invader-build',['-g','mcc-cea','-S','data','-d',linux(data),'-t',linux(tags),
    '-m',linux(work),'--resource-usage','none',scenario]);
  console.log(compileLog.split(/\r?\n/).slice(-12).join('\n'));

  // The loose-tag round trip discards compiled region masks. Match exact
  // placement records before carrying the original masks into the new cache.
  function placements(bytes) {
    const start=bytes.readUInt32LE(16),end=start+bytes.readUInt32LE(20),base=bytes.readUInt32LE(start)-40;
    const point=(offset,size)=>{
      const ptr=start+bytes.readUInt32LE(offset)-base;
      assert.ok(ptr>=start&&ptr+size<=end);
      return ptr;
    };
    const table=point(start,32*bytes.readUInt32LE(start+12)),id=bytes.readUInt32LE(start+4);
    const scenarioRow=table+32*(id&65535);
    assert.equal(bytes.readUInt32LE(scenarioRow+12),id);
    assert.equal(bytes.toString('ascii',scenarioRow,scenarioRow+4),'rncs');
    const sc=point(scenarioRow+20,0x5b0);
    return (block,stride)=>{
      const size=bytes.readUInt32LE(sc+block);
      assert.ok(size<=8192);
      if(!size)return [];
      const ptr=point(sc+block+4,size*stride);
      return Array.from({length:size},(_,i)=>bytes.subarray(ptr+i*stride,ptr+(i+1)*stride));
    };
  }
  const compiled=await fs.readFile(built),before=placements(parentBytes),after=placements(compiled);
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
  await fs.writeFile(built,compiled);
  execFileSync(path.resolve('tools/invader/invader-crc.exe'),['-f',built],{windowsHide:true});
  const readback=path.join(work,'mission-readback-'+hash(compiled).slice(0,8));
  await fs.mkdir(readback);
  run('invader-extract',['-t',linux(readback),'-s','*.scenario','-s','*.scenario_structure_bsp',linux(built)]);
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
  await fs.rename(built,map);
  await fs.writeFile(map.replace(/\.map$/,'.spark-mode.json'),JSON.stringify({...receipt,fileName:filename,cacheSha256:mapSha256},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({map, mapSha256, missionSource:path.join(scriptDir,mission.filename), audit}));
} catch(error) {
  if (generatedScript) await fs.rm(generatedScript);
  throw error;
} finally {
  await fs.writeFile(originalTag,originalScenario);
  await fs.writeFile(originalScript,hsc);
}
