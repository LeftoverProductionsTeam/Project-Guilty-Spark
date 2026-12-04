import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const expanding = args[0] === '--expand-pools';
const protectingPilots = args[0] === '--protect-passenger-pilots';
if (expanding || protectingPilots) args.shift();
const [workspace, runner, encounterParent, fourth, guard, finalFolder] = args;
const parent = protectingPilots ? args[1] : encounterParent;
const preservePools = expanding || protectingPilots;
const control = preservePools ? parent : fourth;
const destination = protectingPilots ? args[2] : finalFolder;
if (protectingPilots) {
  assert.equal(args.length, 3, 'Pass --protect-passenger-pilots, an owned extracted workspace, the sealed ground-patrol map and the existing handoff folder.');
} else {
  assert.ok(destination && args.length === 6, 'Pass the owned extracted workspace, Spark encounter runner, the three reviewed inputs and the existing handoff folder.');
}
const recipeFile = path.resolve('docs/fixtures/megaworld-infinity-regional-repair.json');
const baselineRecipe = JSON.parse(await fs.readFile(recipeFile, 'utf8'));
const recipe = protectingPilots ? baselineRecipe.passengerPilotProtection : expanding ? baselineRecipe.expandedPools : baselineRecipe;
const native = '/mnt/d/Project Guilty Spark/tools/invader-mcc-placement';
const tags = path.join(workspace, 'tags'), controlTags = path.join(workspace, 'control');
const scenario = 'levels/test/timberland/timberland';
const file = name => name.replace(/\.map$/, '.spark-mode.json');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const linux = file => '/mnt/' + file[0].toLowerCase() + file.slice(2).replaceAll('\\', '/');
const run = (tool, args) => execFileSync('wsl.exe', ['--exec', native + '/' + tool, ...args], {
  cwd: workspace, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024
}).trim();
const win = (tool, args) => execFileSync(path.resolve('tools/invader', tool + '.exe'), args, {
  cwd: workspace, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024
}).trim();
const edit = (root, args) => run('invader-edit', ['-t', linux(root), ...args, scenario + '.scenario']);
const query = (root, key) => edit(root, ['-G', key]).split(/\r?\n/);
const canon = value => value.replaceAll('\\', '/').toLowerCase();
const original = await fs.readFile(parent);
const poolMap = preservePools ? original : await fs.readFile(control);
assert.equal(hash(original), recipe.parentSha256);
if (expanding) {
  assert.equal(hash(await fs.readFile(fourth)), recipe.actorSourceSha256);
  const kit = createHash('sha256');
  for await (const bytes of createReadStream(guard)) kit.update(bytes);
  assert.equal(kit.digest('hex'),recipe.editingKitSha256);
} else if (!protectingPilots) {
  assert.equal(hash(poolMap), recipe.poolControlSha256);
  assert.equal(hash(await fs.readFile(guard)), recipe.guardSourceSha256);
}
const modeBytes = await fs.readFile(file(parent));
if (recipe.receiptSha256) assert.equal(hash(modeBytes), recipe.receiptSha256);
const mode = JSON.parse(modeBytes);
const poolMode = preservePools ? mode : JSON.parse(await fs.readFile(file(control), 'utf8'));
assert.equal(mode.cacheSha256, recipe.parentSha256);
assert.equal(poolMode.cacheSha256, preservePools ? recipe.parentSha256 : recipe.poolControlSha256);
assert.equal(poolMode.extractionPools.length, 19);

const existingEncounters = query(tags,'encounters[*].name');
const encounters = protectingPilots ? [] : expanding ? recipe.alternatives.map(alternative => {
  const reviewed = baselineRecipe.encounters.find(entry => entry.native.name === alternative.replacesInDraw);
  assert.ok(reviewed && existingEncounters.includes(reviewed.native.name));
  const native = {
    ...reviewed.native,
    name: alternative.name,
    actorPath: alternative.actorPath,
  };
  native.behavior = {initialState:'moving_loop_back_and_forth',returnState:'moving_loop_back_and_forth'};
  const route = alternative.groundRoute;
  if (route) {
    assert.equal(route.length, 3, 'Use both patrol endpoints and the reviewed bend');
    // These points lie on the lower foot route from the UNSC hub to its
    // ground evacuation control. The original Marine guards stay upstairs.
    const facingRadians = Math.atan2(route[0][1] - route[2][1], route[0][0] - route[2][0]);
    native.starts = [route[0], route[2]].map((position, index) => ({
      id: 'ground-start-' + (index + 1), position, facingRadians,
    }));
    native.position = native.starts[0].position;
    native.patrol = {points: route.map((position, index) => ({
      id: 'ground-route-' + (index + 1), position, facingRadians, waitSeconds: [0.5, 1.5], weight: 1,
    }))};
    native.combat = {
      points: route.map((position, index) => ({id: 'ground-firing-' + (index + 1), position, group: 'a'})),
      groups: {attacking: ['a'], attackingSearch: ['a'], attackingGuard: ['a'],
        defending: ['a'], defendingSearch: ['a'], defendingGuard: ['a']},
    };
  } else {
    native.patrol = {points:native.starts.map(start => ({...start,waitSeconds:[0.5,1.5],weight:1}))};
  }
  return {regionId:reviewed.regionId, native, team:alternative.team, prior:reviewed.native.name,
    equipmentChoices:alternative.equipmentChoices};
}) : recipe.encounters.map(entry => ({...entry,team:'human'}));
const selectionFile = path.join(workspace,'regional-encounters-to-append.json');
await fs.writeFile(selectionFile,JSON.stringify({parentSha256:recipe.parentSha256,encounters}),{flag:'wx'});
const candidates = (map, slots, expectedHash) => {
  const result = JSON.parse(execFileSync(runner,['--pool-candidates',map,...slots.map(String)],{
    encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024
  }));
  assert.equal(result.cacheSha256,expectedHash);
  return result;
};

// Native structs contain placement data and masks. Name and tag indices are
// checked independently before preserving fields discarded by loose extraction.
function inspect(buffer) {
  assert.equal(buffer.readUInt32LE(4), 13);
  const base = buffer.readUInt32LE(16), end = base + buffer.readUInt32LE(20);
  assert.ok(end <= buffer.length && buffer.readUInt32LE(base + 36) === 0x74616773);
  const address = buffer.readUInt32LE(base) - 40;
  const ptr = (at, size) => {
    const offset = base + buffer.readUInt32LE(at) - address;
    assert.ok(offset >= base && offset + size <= end);
    return offset;
  };
  const table = ptr(base, 32 * buffer.readUInt32LE(base + 12));
  const row = table + 32 * (buffer.readUInt32LE(base + 4) & 65535);
  assert.equal(buffer.readUInt32LE(row + 12), buffer.readUInt32LE(base + 4));
  assert.equal(buffer.toString('ascii', row, row + 4), 'rncs');
  const sc = ptr(row + 20, 0x5b0);
  return (block, stride) => {
    const count = buffer.readUInt32LE(sc + block);
    assert.ok(count <= 8192);
    if (!count) return [];
    const start = ptr(sc + block + 4, count * stride);
    return Array.from({length: count}, (_, index) => buffer.subarray(start + index * stride, start + (index + 1) * stride));
  };
}

const blocks = [[0x210,72],[0x228,120],[0x240,120],[0x258,40],[0x270,92],
  [0x294,64],[0x2ac,64],[0x2c4,88],[0x2dc,40]];
const parentRows = inspect(original), poolRows = inspect(poolMap);
const parentVehicles = parentRows(0x240,120), poolVehicles = poolRows(0x240,120);
const scenery = baselineRecipe.scenery;
assert.equal(parentVehicles.length, preservePools ? 240 : 229);
assert.equal(poolVehicles.length, 240);
const pine = parentRows(0x210,72)[scenery.row];
assert.deepEqual(pine, poolRows(0x210,72)[scenery.row]);
assert.equal(pine.readUInt16LE(0), preservePools ? 65535 : scenery.palette);
assert.equal(pine.readUInt16LE(2), 65535);
assert.equal(pine.readUInt16LE(32), scenery.mask);
assert.deepEqual(query(tags, 'scenery[48].position')[0].split(',').map(Number), scenery.position);
assert.equal(canon(query(tags, 'scenery_palette[9].name')[0]), scenery.path);

const pools = preservePools ? structuredClone(poolMode.extractionPools) : poolMode.extractionPools.map(pool => ({...pool, encounters:[], equipment:[],
  quantities:{weapons:3,equipment:0,vehicles:1,encounters:0}}));
const carried = preservePools ? [] : [...new Set(pools.flatMap(pool => pool.vehicles).filter(row => row >= 227))].sort((a,b) => a-b);
const remap = new Map(carried.map((row, index) => [row, parentVehicles.length + index]));
if (!preservePools) {
  const vehiclePalette = query(tags, 'vehicle_palette[*].name').map(canon);
  const poolPalette = query(controlTags, 'vehicle_palette[*].name').map(canon);
  for (const pool of pools) {
    pool.vehicles = pool.vehicles.map(index => {
      const stock = poolVehicles[index];
      assert.ok(stock && stock.readUInt16LE(2) === 65535);
      const palette = stock.readUInt16LE(0);
      assert.equal(vehiclePalette[palette], poolPalette[palette], 'Pool vehicle palette differs');
      if (index < 227) {
        assert.deepEqual(parentVehicles[index].subarray(0,32), stock.subarray(0,32), 'Original vehicle row differs');
        return index;
      }
      return remap.get(index);
    });
  }
  for (const field of ['structure_bsps[*].structure_bsp','player_starting_locations[*].position',
    'netgame_equipment[*].position','netgame_equipment[*].item_collection']) {
    assert.deepEqual(query(tags, field), query(controlTags, field), 'Pool source differs: ' + field);
  }
}
const affectedSlots = encounters.map(entry => entry.native.regionalBsp);
const eligible = expanding ? candidates(parent, affectedSlots, recipe.parentSha256) : null;
if (expanding) {
  const actorTags = [...new Set(encounters.map(entry => entry.native.actorPath + '.actor_variant'))];
  const diagnostics = spawnSync('wsl.exe',['--exec',native+'/invader-extract',
    '-t',linux(tags),'-r',...actorTags.flatMap(actor => ['-s',actor]),linux(fourth)],{
    cwd:workspace,encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024
  });
  assert.equal(diagnostics.status,0,diagnostics.stderr?.slice(0,1200));
  const errors = diagnostics.stderr?.split(/(?=^ERROR:)/m) ?? [];
  const missing = new Set();
  for (const message of errors.filter(line => line.startsWith('ERROR:'))) {
    const requested = message.match(/^ERROR: Failed to extract\s+(.+?):\s+no\s+resource\s+map\s+was\s+supplied/ms)?.[1]
      ?.replace(/\r?\n/g,'').trim();
    assert.ok(requested && /^[a-z0-9_ ./-]+\.(sound|bitmap)$/i.test(requested)
      && requested.split('/').every(part=>part && part!=='.' && part!=='..'),message.slice(0,1200));
    missing.add(requested);
  }
  if (missing.size) {
    const fromKit = [];
    for (const tag of missing) {
      const present = await fs.stat(path.join(tags,tag)).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (!present) fromKit.push('tags/'+tag);
    }
    if (fromKit.length) {
      const list = path.join(workspace,'kit-audio-inputs.txt');
      await fs.writeFile(list,fromKit.join('\n')+'\n',{flag:'wx'});
      execFileSync('tar.exe',['-xkf',guard,'-C',workspace,'-T',list],{
        cwd:workspace,windowsHide:true,encoding:'utf8',maxBuffer:8*1024*1024
      });
      for (const entry of fromKit) {
        const file = await fs.lstat(path.join(workspace,entry));
        assert.ok(file.isFile() && !file.isSymbolicLink() && file.size > 0,'Missing editing-kit asset '+entry);
      }
      console.log('Recovered '+fromKit.length+' exact stock assets from the installed Halo Editing Kit');
    }
  }
} else if (!protectingPilots) {
  assert.deepEqual(existingEncounters,['pt_pelican_pilot','pt_spirit_pilot']);
  const actor = encounters[0].native.actorPath + '.actor_variant';
  run('invader-extract', ['-t', linux(tags), '-r', '-s', actor, linux(guard)]);
}
if (!protectingPilots) {
  execFileSync(runner, [native + '/invader-edit', tags, parent, selectionFile], {stdio:'inherit', windowsHide:true});
}
const authored = query(tags, 'encounters[*].name');
assert.deepEqual(authored, [...existingEncounters, ...encounters.map(entry => entry.native.name)]);
const placements = carried.length ? ['-I', 'vehicles', String(carried.length), 'end'] : [];
for (const row of carried) {
  const source = poolVehicles[row], placed = 'vehicles[' + remap.get(row) + ']';
  const pos = [8,12,16].map(offset => source.readFloatLE(offset)).join(',');
  const angle = [20,24,28].map(offset => source.readFloatLE(offset)).join(',');
  for (const [field, value] of Object.entries({name:'-1',type:String(source.readUInt16LE(0)),
    position:pos, rotation:angle, body_vitality:'1', multiplayer_team_index:'-1',
    bsp_indices:String(source.readUInt16LE(32))})) placements.push('-S', placed + '.' + field, value);
}
for (const entry of encounters) {
  const index = authored.indexOf(entry.native.name);
  placements.push('-S', 'encounters[' + index + '].team_index', entry.team);
  const pool = pools.find(pool => pool.regionId === entry.regionId);
  assert.equal(pool.bspIndex, entry.native.regionalBsp);
  if (expanding) {
    assert.deepEqual(pool.encounters,[existingEncounters.indexOf(entry.prior)]);
    pool.encounters.push(index);
    const region = eligible.regions.find(row => row.bsp === pool.bspIndex);
    const taken = new Set(pools.flatMap(row => [...row.weapons,...row.equipment]));
    const choices = (region.equipment ?? []).filter(row => !taken.has(row.row));
    // Two different native equipment collections can produce different loot,
    // even when the source map has several copies of either pickup.
    const matched = entry.equipmentChoices.map(group =>
      group.map(id => choices.find(row => row.row === id)).find(Boolean));
    assert.ok(matched.every(Boolean) && new Set(matched.map(row => row.label)).size === matched.length,
      'The reviewed equipment choices must be distinct and grounded in BSP '+pool.bspIndex);
    pool.equipment = matched.map(row => row.row);
    pool.quantities.equipment = 1;
    assert.equal(pool.quantities.encounters,1);
  } else {
    pool.encounters = [index];
    pool.equipment = [];
    pool.quantities = {weapons:3, equipment:0, vehicles:1, encounters:1};
  }
}
if (placements.length) edit(tags, placements);
const output = path.join(workspace, 'timberland.map');
const scriptSource = path.join(workspace, 'script-source');
const recover = async (root, output) => {
  await fs.mkdir(output, {recursive:true});
  return win('invader-recover', ['-O','-t',root,'-d',output,scenario + '.scenario']);
};
await recover(tags, scriptSource);
const sourceFile = path.join(scriptSource, scenario.split('/').slice(0,-1).join('/'), 'scripts', 'extracted.hsc');
const recoveredScript = await fs.readFile(sourceFile, 'utf8');
const normalizeScript = hsc => hsc.replace(/\r\n/g, '\n')
  .replace(/^[ \t]*generated by Invader [0-9][0-9a-z.]*\n/m,'')
  .replaceAll('(ai_set_team pt_pelican_pilot/source_squad none)', '(ai_set_team pt_pelican_pilot/source_squad default)').trim();
assert.equal(recoveredScript.split('(ai_set_team pt_pelican_pilot/source_squad none)').length, 2,
  'Expected one verified Invader disassembly alias for native team value zero');
let expectedScript = normalizeScript(recoveredScript);
if (protectingPilots) {
  for (const aircraft of ['pelican','spirit']) {
    const pilot = 'pt_' + aircraft + '_pilot/source_squad';
    const teams = {pelican:'default',spirit:'player'};
    const assignTeam = '            (ai_set_team ' + pilot + ' ' + teams[aircraft] + ')';
    // Protect only the scripted pilot instance before the initial boarding.
    // The aircraft, passengers and patrols retain normal damage behavior.
    assert.equal(expectedScript.split(assignTeam).length, 2);
    expectedScript = expectedScript.replace(assignTeam,
      assignTeam + '\n            (object_cannot_take_damage (ai_actors ' + pilot + '))');
  }
}
await fs.writeFile(sourceFile, expectedScript + '\n');
const compileLog = run('invader-build', ['-g','mcc-cea','-S','data','-d',linux(scriptSource),
  '-t',linux(tags),'-m',linux(workspace),'--resource-usage','none',scenario]);
await fs.writeFile(path.join(workspace,'native-compile.log'), compileLog);
console.log(compileLog.split(/\r?\n/).slice(-24).join('\n'));
const rebuilt = await fs.readFile(output);
const newRows = inspect(rebuilt);
for (const [block,stride] of blocks) {
  const before = parentRows(block,stride), after = newRows(block,stride);
  assert.equal(after.length, before.length + (block === 0x240 ? carried.length : 0));
  for (const [i, r] of before.entries()) {
    assert.deepEqual(after[i].subarray(0,32), r.subarray(0,32), 'Unrelated placement identity changed: ' + block.toString(16) + '/' + i);
    after[i].writeUInt16LE(r.readUInt16LE(32),32);
  }
}
const rebuiltVehicles = newRows(0x240,120);
for (const row of carried) {
  const source = poolVehicles[row], target = rebuiltVehicles[remap.get(row)];
  assert.deepEqual(target.subarray(0,32), source.subarray(0,32));
  source.copy(target);
}
const removed = newRows(0x210,72)[scenery.row];
if (preservePools) {
  assert.equal(removed.readUInt16LE(0),65535);
  assert.equal(removed.readUInt16LE(4) & 1,1);
} else {
  removed.writeUInt16LE(65535,0);
  removed.writeUInt16LE(removed.readUInt16LE(4) | 1,4);
}
await fs.writeFile(output, rebuilt);
win('invader-crc', ['-f', output]);
const final = await fs.readFile(output), mapSha256 = hash(final);

const readback = path.join(workspace,'readback');
await fs.mkdir(readback);
run('invader-extract',['-t',linux(readback),'-s','*.scenario','-s','*.scenario_structure_bsp',linux(output)]);
const structureTags = query(tags, 'structure_bsps[*].structure_bsp').map(canon);
for (const p of structureTags)
  assert.equal(hash(await fs.readFile(path.join(readback,p))), hash(await fs.readFile(path.join(tags,p))), 'Stock BSP changed: ' + p);
for (const field of ['command_lists[*].name','command_lists[*].manual_bsp_index','command_lists[*].points[*].position',
  'command_lists[*].commands[*].atom_type','scripts[*].name','globals[*].name','trigger_volumes[*].name',
  'device_groups[*].name','controls[*].name','player_starting_locations[*].position','netgame_equipment[*].item_collection']) {
  assert.deepEqual(query(readback, field), query(tags, field), 'Passenger, supply or placement field changed: ' + field);
}
const rebuiltScripts = path.join(workspace,'rebuilt-scripts');
await recover(readback, rebuiltScripts);
const exportedScript = await fs.readFile(path.join(rebuiltScripts,path.relative(scriptSource,sourceFile)), 'utf8');
const rebuiltScript = normalizeScript(exportedScript);
if (rebuiltScript !== expectedScript) {
  const actual = rebuiltScript.split('\n'), expected = expectedScript.split('\n');
  const line = expected.findIndex((value,index) => value !== actual[index]);
  throw Error('Passenger or supply script disassembly changed at line '+(line + 1)+': '+JSON.stringify({
    expected:expected[line],actual:actual[line]
  }));
}
if (protectingPilots) {
  for (const field of [
    'encounters[*].name','encounters[*].team_index','encounters[*].manual_bsp_index',
    'encounters[*].squads[*].actor_type','encounters[*].squads[*].starting_locations[*].position',
    'encounters[*].squads[*].move_positions[*].position','encounters[*].firing_positions[*].position',
    'trigger_volumes[*].starting_corner','trigger_volumes[*].ending_corner_offset',
    'netgame_equipment[*].position',
  ]) {
    assert.deepEqual(query(readback, field),query(tags, field), 'Pilot edit changed ' + field);
  }
}
const rows = [];
for (const entry of encounters) {
  const name = entry.native.name;
  const index = authored.indexOf(name);
  const prefix = 'encounters[' + index + '].';
  assert.equal(query(readback, prefix + 'name')[0], name);
  assert.equal(query(readback, prefix + 'manual_bsp_index')[0], String(entry.native.regionalBsp));
  assert.equal(query(readback, prefix + 'flags.manual_bsp_index_specified')[0], '1');
  assert.equal(query(readback, prefix + 'flags.not_initially_created')[0], '1');
  assert.equal(query(readback, prefix + 'team_index')[0], entry.team);
  const starts = query(readback, prefix + 'squads[0].starting_locations[*].position');
  assert.equal(starts.length, entry.native.count);
  rows.push({name,index,bspIndex:entry.native.regionalBsp,team:entry.team,starts});
}
const audit = Object.fromEntries(['crc32_mismatched','is_protected','stub_count'].map(k => [k,run('invader-info',['-T',k,linux(output)])]));
assert.ok(Object.values(audit).every(v => v === '0' || v === 'false'), JSON.stringify(audit));
if (expanding) {
  execFileSync(runner,['--verify-compiled',output,selectionFile],{stdio:'inherit',windowsHide:true});
  const checked = candidates(output, affectedSlots, mapSha256);
  for (const pool of pools.filter(row => affectedSlots.includes(row.bspIndex) && row.encounters.length > 1)) {
    const region = checked.regions.find(row => row.bsp === pool.bspIndex);
    assert.ok(pool.equipment.every(id => region.equipment?.some(row => row.row === id)));
    assert.ok(pool.encounters.every(id => region.encounters?.some(row => row.row === id)));
  }
}
const outputName = protectingPilots ? 'megaworld_19_patrol_passenger_pilots.map' :
  expanding ? 'megaworld_19_ground_patrols.map' : 'megaworld_19_infinity_encounters.map';
mode.fileName = outputName;
mode.cacheSha256 = mapSha256;
mode.extractionPools = pools;
mode.requiredNativeFeatures = [...new Set([...mode.requiredNativeFeatures,'extraction.regional_pools.v2'])];
const receipt = JSON.stringify(mode,null,2) + '\n';
const evidence = {mapSha256,receiptSha256:hash(receipt),parentSha256:recipe.parentSha256,controlSha256:recipe.poolControlSha256,
  disabledScenery:scenery,structureTags,encounters:rows,regionCount:pools.length,
  restoredVehicleRows:Object.fromEntries(remap),audit};
if (protectingPilots) {
  evidence.encounters = existingEncounters;
  evidence.protectedPilots = ['pt_pelican_pilot/source_squad','pt_spirit_pilot/source_squad'];
}
const receiptPath = path.join(destination,file(outputName));
await fs.writeFile(receiptPath,receipt,{flag:'wx'});
try {
  await fs.writeFile(path.join(destination,outputName),final,{flag:'wx'});
} catch (error) {
  await fs.unlink(receiptPath);
  throw error;
}
await fs.writeFile(path.join(destination,outputName.replace(/\.map$/, '-readback.json')), JSON.stringify(evidence,null,2) + '\n', {flag:'wx'});
console.log(JSON.stringify(evidence,null,2));
