import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const [workspace, runner, parent, control, guard, destination] = process.argv.slice(2);
assert.ok(destination, 'Pass an owned extraction workspace, the Spark encounter runner, three pinned input maps and an existing handoff folder.');
const recipeFile = path.resolve('docs/fixtures/megaworld-infinity-regional-repair.json');
const recipe = JSON.parse(await fs.readFile(recipeFile, 'utf8'));
const native = '/mnt/d/Project Guilty Spark/tools/invader-mcc-placement';
const tags = path.join(workspace, 'tags'), controlTags = path.join(workspace, 'control');
const scenario = 'levels/test/timberland/timberland';
const file = name => name.replace(/\.map$/, '.spark-mode.json');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const linux = file => '/mnt/' + file[0].toLowerCase() + file.slice(2).replaceAll('\\', '/');
const run = (tool, args) => execFileSync('wsl.exe', ['--exec', native + '/' + tool, ...args], {
  cwd: workspace, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024
}).trim();
const win = (tool, args) => execFileSync(path.resolve('tools/invader', tool + '.exe'), args, {
  cwd: workspace, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024
}).trim();
const edit = (root, args) => run('invader-edit', ['-t', linux(root), ...args, scenario + '.scenario']);
const query = (root, key) => edit(root, ['-G', key]).split(/\r?\n/);
const canon = value => value.replaceAll('\\', '/').toLowerCase();
const original = await fs.readFile(parent), poolMap = await fs.readFile(control);
assert.equal(hash(original), recipe.parentSha256);
assert.equal(hash(poolMap), recipe.poolControlSha256);
assert.equal(hash(await fs.readFile(guard)), recipe.guardSourceSha256);
const [mode, poolMode] = await Promise.all([parent, control].map(async f => JSON.parse(await fs.readFile(file(f), 'utf8'))));
assert.equal(mode.cacheSha256, recipe.parentSha256);
assert.equal(poolMode.cacheSha256, recipe.poolControlSha256);
assert.equal(poolMode.extractionPools.length, 19);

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
assert.equal(parentVehicles.length, 229);
assert.equal(poolVehicles.length, 240);
const pine = parentRows(0x210,72)[recipe.scenery.row];
assert.deepEqual(pine, poolRows(0x210,72)[recipe.scenery.row]);
assert.equal(pine.readUInt16LE(0), recipe.scenery.palette);
assert.equal(pine.readUInt16LE(2), 65535);
assert.equal(pine.readUInt16LE(32), recipe.scenery.mask);
assert.deepEqual(query(tags, 'scenery[48].position')[0].split(',').map(Number), recipe.scenery.position);
assert.equal(canon(query(tags, 'scenery_palette[9].name')[0]), recipe.scenery.path);

const pools = poolMode.extractionPools.map(pool => ({...pool, encounters:[], equipment:[],
  quantities:{weapons:3,equipment:0,vehicles:1,encounters:0}}));
const carried = [...new Set(pools.flatMap(pool => pool.vehicles).filter(row => row >= 227))].sort((a,b) => a-b);
const remap = new Map(carried.map((row, index) => [row, parentVehicles.length + index]));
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

const actor = recipe.encounters[0].native.actorPath + '.actor_variant';
run('invader-extract', ['-t', linux(tags), '-r', '-s', actor, linux(guard)]);
execFileSync(runner, [native + '/invader-edit', tags, parent, recipeFile], {stdio:'inherit', windowsHide:true});
const authored = query(tags, 'encounters[*].name');
assert.deepEqual(authored, ['pt_pelican_pilot','pt_spirit_pilot', ...recipe.encounters.map(entry => entry.native.name)]);
const placements = ['-I', 'vehicles', String(carried.length), 'end'];
for (const row of carried) {
  const source = poolVehicles[row], placed = 'vehicles[' + remap.get(row) + ']';
  const pos = [8,12,16].map(offset => source.readFloatLE(offset)).join(',');
  const angle = [20,24,28].map(offset => source.readFloatLE(offset)).join(',');
  for (const [field, value] of Object.entries({name:'-1',type:String(source.readUInt16LE(0)),
    position:pos, rotation:angle, body_vitality:'1', multiplayer_team_index:'-1',
    bsp_indices:String(source.readUInt16LE(32))})) placements.push('-S', placed + '.' + field, value);
}
for (const entry of recipe.encounters) {
  const index = authored.indexOf(entry.native.name);
  placements.push('-S', 'encounters[' + index + '].team_index', 'human');
  const pool = pools.find(pool => pool.regionId === entry.regionId);
  assert.equal(pool.bspIndex, entry.native.regionalBsp);
  pool.encounters = [index];
  pool.equipment = [];
  pool.quantities = {weapons:3, equipment:0, vehicles:1, encounters:1};
}
edit(tags, placements);
const output = path.join(workspace, 'timberland.map');
const scriptSource = path.join(workspace, 'script-source');
const recover = async (root, output) => {
  await fs.mkdir(output, {recursive:true});
  return win('invader-recover', ['-O','-t',root,'-d',output,scenario + '.scenario']);
};
await recover(tags, scriptSource);
const sourceFile = path.join(scriptSource, scenario.split('/').slice(0,-1).join('/'), 'scripts', 'extracted.hsc');
const recoveredScript = await fs.readFile(sourceFile, 'utf8');
const normalizeScript = hsc => hsc.replace(/\r\n/g, '\n').replaceAll('(ai_set_team pt_pelican_pilot/source_squad none)', '(ai_set_team pt_pelican_pilot/source_squad default)').trim();
assert.equal(recoveredScript.split('(ai_set_team pt_pelican_pilot/source_squad none)').length, 2,
  'Expected one verified Invader disassembly alias for native team value zero');
await fs.writeFile(sourceFile, normalizeScript(recoveredScript) + '\n');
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
const removed = newRows(0x210,72)[recipe.scenery.row];
removed.writeUInt16LE(65535,0);
removed.writeUInt16LE(removed.readUInt16LE(4) | 1,4);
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
assert.equal(normalizeScript(exportedScript), normalizeScript(recoveredScript), 'Passenger or supply script disassembly changed');
const rows = [];
for (const entry of recipe.encounters) {
  const name = entry.native.name;
  const index = authored.indexOf(name);
  const prefix = 'encounters[' + index + '].';
  assert.equal(query(readback, prefix + 'name')[0], name);
  assert.equal(query(readback, prefix + 'manual_bsp_index')[0], String(entry.native.regionalBsp));
  assert.equal(query(readback, prefix + 'flags.manual_bsp_index_specified')[0], '1');
  assert.equal(query(readback, prefix + 'flags.not_initially_created')[0], '1');
  assert.equal(query(readback, prefix + 'team_index')[0], 'human');
  const starts = query(readback, prefix + 'squads[0].starting_locations[*].position');
  assert.equal(starts.length, entry.native.count);
  rows.push({name,index,bspIndex:entry.native.regionalBsp,team:'human',starts});
}
const audit = Object.fromEntries(['crc32_mismatched','is_protected','stub_count'].map(k => [k,run('invader-info',['-T',k,linux(output)])]));
assert.ok(Object.values(audit).every(v => v === '0' || v === 'false'), JSON.stringify(audit));
const outputName = 'megaworld_19_infinity_encounters.map';
mode.fileName = outputName;
mode.cacheSha256 = mapSha256;
mode.extractionPools = pools;
mode.requiredNativeFeatures = [...new Set([...mode.requiredNativeFeatures,'extraction.regional_pools.v2'])];
const receipt = JSON.stringify(mode,null,2) + '\n';
const evidence = {mapSha256,receiptSha256:hash(receipt),parentSha256:recipe.parentSha256,controlSha256:recipe.poolControlSha256,
  disabledScenery:recipe.scenery,structureTags,encounters:rows,regionCount:pools.length,
  restoredVehicleRows:Object.fromEntries(remap),audit};
await fs.writeFile(path.join(destination,outputName), final, {flag:'wx'});
await fs.writeFile(path.join(destination,file(outputName)), receipt, {flag:'wx'});
await fs.writeFile(path.join(destination,'megaworld_19_infinity_encounters-readback.json'), JSON.stringify(evidence,null,2) + '\n', {flag:'wx'});
console.log(JSON.stringify(evidence,null,2));
