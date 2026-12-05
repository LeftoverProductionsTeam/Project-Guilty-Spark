import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { compiledScenario } from './megaworld-boarding-structure.mjs';

const [workspace, parent] = process.argv.slice(2);
assert.ok(workspace && parent, 'Pass the owned native workspace and installed Timberline map.');
const basename = 'megaworld_19_playtest.map';
assert.equal(path.basename(parent), basename);
const source = await fs.readFile(parent);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const parentHash = 'abd1bd3e37f0b15d4ebe025c85e33f0364ab959ee1057eb98dad794ca49ebfb6';
assert.equal(hash(source), parentHash);
const receiptFor = cache => cache.replace(/\.map$/, '.spark-mode.json');
const receipt = JSON.parse(await fs.readFile(receiptFor(parent), 'utf8'));
assert.equal(receipt.cacheSha256, parentHash);
assert.equal(receipt.extractionPools.length, 19);

const scenario = 'levels/test/timberland/timberland';
const scenarioTag = scenario + '.scenario';
const tags = path.join(workspace, 'tags');
const data = path.join(workspace, 'data');
const readback = path.join(workspace, 'squad-readback');
const linux = file => '/mnt/' + file[0].toLowerCase() + file.slice(2).replaceAll('\\', '/');
const run = (tool, args) => {
  try {
    return execFileSync('wsl.exe', ['--exec', '/mnt/d/Project Guilty Spark/tools/invader-mcc-placement/' + tool, ...args],
      { encoding: 'utf8', maxBuffer: 32 * 1024 ** 2, windowsHide: true }).trim();
  } catch (error) {
    console.error(error.stdout?.trim().split(/\r?\n/).slice(-24).join('\n'), error.stderr);
    throw error;
  }
};
const win = (tool, args) => execFileSync(path.resolve('tools/invader', tool + '.exe'), args,
  { encoding: 'utf8', maxBuffer: 32 * 1024 ** 2, windowsHide: true });
const edit = (args, root = tags, tag = scenarioTag) => run('invader-edit', ['-t', linux(root), ...args, tag]);
const get = (field, root) => edit(['-G', field], root).split(/\r?\n/);
const recover = (root, output) => win('invader-recover', ['-O', '-t', root, '-d', output, scenarioTag]);
const noStub = cache => {
  for (const field of ['crc32_mismatched', 'stub_count', 'is_protected'])
    assert.equal(run('invader-info', ['-T', field, linux(cache)]), '0', field);
};

const marine = 'characters/marine_armored/marine_armored assault rifle.actor_variant';
const spartan = 'forerunner/extraction/timberline spartan.actor_variant';
const elite = 'characters/elite/elite minor/elite minor plasma rifle.actor_variant';
const encounters = [
  { slot: '01', team: 'human', bsp: 0, actor: spartan, starts: [20, 21], patrol: [20, 21] },
  { slot: '02', team: 'covenant', bsp: 11, actor: elite,
    starts: [[1325.882202, 580.806458, -15.701535], [1325.284668, 584.882385, -15.605589]],
    patrol: [[1325.882202, 580.806458, -15.701535], [1325.284668, 584.882385, -15.605589], [1323.803711, 586.390076, -15.707649]] }
];
const sourceStarts = get('player_starting_locations[*].position');
const names = get('object_names[*].name');
const controls = get('controls[*].name').map(Number);
const encountersBefore = get('encounters[*].name');
const palette = get('actor_palette[*].reference');
const encounterName = slot => 'extraction_squad_' + slot + '_bots';
const point = value => Number.isInteger(value) ? sourceStarts[value] : sourceStarts.find(start =>
  start.split(',').every((coordinate, axis) => Math.abs(Number(coordinate) - value[axis]) < 0.00001));
const owned = { not_initially_created: 1, respawn_enabled: 0, manual_bsp_index_specified: 1 };
for (const { slot, starts, patrol } of encounters) {
  const selector = 'extraction_squad_' + slot;
  assert.equal(controls.filter(name => names[name] === selector).length, 1, selector);
  assert.ok(!encountersBefore.includes(encounterName(slot)));
  for (const value of [...starts, ...patrol]) assert.ok(sourceStarts.includes(point(value)), point(value));
}
assert.ok(!palette.includes(spartan) && palette.includes(marine) && palette.includes(elite));
assert.equal(edit(['-G', 'unit'], tags, marine), 'characters/marine_armored/marine_armored.biped');
edit(['-S', 'unit', 'characters/cyborg_mp/cyborg_mp.biped', '-O', spartan], tags, marine);

await fs.mkdir(data, { recursive: true });
recover(tags, data);
const script = path.join(data, 'levels/test/timberland/scripts/extracted.hsc');
const alias = '(ai_set_team pt_pelican_pilot/source_squad none)';
const nativeTeam = '(ai_set_team pt_pelican_pilot/source_squad default)';
const expectedScript = (await fs.readFile(script, 'utf8')).replaceAll(alias, nativeTeam);
await fs.writeFile(script, expectedScript);
const args = [];
const set = (key, val) => args.push('-S', key, String(val));
const insert = (key, count) => args.push('-I', key, String(count), 'end');
const fields = (key, values) => {
  for (const [field, value] of Object.entries(values)) set(key + '.' + field, value);
};
const state = { initial_state: 'moving_loop_back_and_forth', return_state: 'moving_loop_back_and_forth' };
insert('actor_palette', 1);
set('actor_palette[' + palette.length + '].reference', spartan);
insert('encounters', encounters.length);
for (const [offset, { slot, team, bsp, actor, starts, patrol }] of encounters.entries()) {
  const index = encountersBefore.length + offset;
  assert.ok(!receipt.extractionPools.some(pool => pool.encounters.includes(index)));
  const e = 'encounters[' + index + ']';
  fields(e, { name: encounterName(slot), team_index: team, manual_bsp_index: bsp });
  fields(e + '.flags', owned);
  const s = e + '.squads[0]';
  insert(e + '.squads', 1);
  fields(s, { name: 'base_patrol', actor_type: actor === spartan ? palette.length : palette.indexOf(actor),
    normal_diff_count: starts.length, insane_diff_count: starts.length, major_upgrade: 'none', ...state });
  insert(s + '.starting_locations', starts.length);
  for (const [i, value] of starts.entries()) {
    fields(s + '.starting_locations[' + i + ']', { position: point(value), 'flags.required': 1,
      actor_type: -1, sequence_id: -1, command_list: -1, ...state });
  }
  insert(s + '.move_positions', patrol.length);
  insert(e + '.firing_positions', patrol.length);
  for (const [i, value] of patrol.entries()) {
    fields(s + '.move_positions[' + i + ']', { position: point(value), facing: 0,
      time: '0.5,1.5', weight: 1, animation: -1, sequence_id: 0 });
    fields(e + '.firing_positions[' + i + ']', { position: point(value), group_index: 'a' });
  }
  for (const field of ['attacking', 'attacking_search', 'attacking_guard', 'defending', 'defending_search', 'defending_guard'])
    set(s + '.' + field + '.a', 1);
}
const scenarioFile = path.join(tags, scenarioTag);
const originalScenario = await fs.readFile(scenarioFile);
try {
  edit(args);
  const compileLog = run('invader-build', ['-g', 'mcc-cea', '-S', 'data', '-d', linux(data), '-t', linux(tags),
    '-m', linux(workspace), '--resource-usage', 'none', scenario]);
  console.log(compileLog.split(/\r?\n/).slice(-9).join('\n'));
} finally {
  await fs.writeFile(scenarioFile, originalScenario);
}
const built = path.join(workspace, 'timberland.map');
const bytes = await fs.readFile(built);
const before = compiledScenario(source);
const after = compiledScenario(bytes);
const originalEncounters = before(0x42c, 176);
const compiledEncounters = after(0x42c, 176);
assert.equal(originalEncounters.length, encountersBefore.length);
assert.equal(compiledEncounters.length, encountersBefore.length + encounters.length);
for (const [i, row] of originalEncounters.entries()) {
  assert.deepEqual(compiledEncounters[i].subarray(0, 44), row.subarray(0, 44));
  assert.equal(compiledEncounters[i].readInt16LE(126), row.readInt16LE(126));
}
for (const [i, { bsp }] of encounters.entries()) {
  assert.equal(compiledEncounters[originalEncounters.length + i].readInt16LE(126), bsp,
    'Compiled home BSP must match the host takeover binding');
}
// Invader extraction drops compiled on-BSP masks. Carry them over only after
// checking placement identity to preserve native regional ownership.
for (const [block, stride] of [[0x210,72],[0x228,120],[0x240,120],[0x258,40],[0x270,92],[0x294,64],[0x2ac,64],[0x2c4,88],[0x2dc,40]]) {
  const old = before(block, stride);
  const next = after(block, stride);
  assert.equal(next.length, old.length);
  for (const [i, row] of old.entries()) {
    assert.deepEqual(next[i].subarray(0, 32), row.subarray(0, 32), 'Placement identity changed at ' + block + '/' + i);
    next[i].writeUInt16LE(row.readUInt16LE(32), 32);
  }
}
await fs.writeFile(built, bytes);
win('invader-crc', ['-f', built]);
noStub(built);

await fs.mkdir(readback);
run('invader-extract', ['-t', linux(readback), '-s', '*.scenario', '-s', '*.scenario_structure_bsp', '-s', spartan, linux(built)]);
assert.equal(edit(['-G', 'unit'], readback, spartan), 'characters/cyborg_mp/cyborg_mp.biped');
for (const bsp of get('structure_bsps[*].structure_bsp')) {
  const original = await fs.readFile(path.join(tags, bsp));
  assert.equal(hash(await fs.readFile(path.join(readback, bsp))), hash(original), bsp);
}
for (const key of ['object_names[*].name', 'controls[*].position', 'trigger_volumes[*].name',
  'command_lists[*].name', 'command_lists[*].points[*].position', 'command_lists[*].commands[*].command',
  'device_groups[*].name', 'player_starting_locations[*].position', 'netgame_equipment[*].item_collection']) {
  assert.deepEqual(get(key, readback), get(key), key);
}
const normalize = value => value.replace(/\r\n/g, '\n').replace(/^[ \t]*generated by Invader [0-9][0-9a-z.]*\n/m, '')
  .replaceAll(alias, nativeTeam).trim();
recover(readback, readback);
assert.equal(normalize(await fs.readFile(path.join(readback, path.relative(data, script)), 'utf8')), normalize(expectedScript));
assert.deepEqual(get('encounters[*].name', readback), [...encountersBefore, ...encounters.map(({ slot }) => encounterName(slot))]);
for (const [offset, { team, bsp, starts, patrol }] of encounters.entries()) {
  const e = 'encounters[' + (encountersBefore.length + offset) + ']';
  for (const [field, value] of Object.entries(owned))
    assert.equal(get(e + '.flags.' + field, readback)[0], String(value));
  assert.equal(get(e + '.manual_bsp_index', readback)[0], String(bsp));
  assert.equal(get(e + '.team_index', readback)[0], team);
  assert.deepEqual(get(e + '.squads[0].starting_locations[*].position', readback), starts.map(point));
  assert.deepEqual(get(e + '.squads[0].move_positions[*].position', readback), patrol.map(point));
}
const map = path.join(workspace, basename);
await fs.rename(built, map);
const mapHash = hash(await fs.readFile(map));
await fs.writeFile(receiptFor(map), JSON.stringify({ ...receipt, fileName: basename, cacheSha256: mapHash }, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ map, mapHash, encounters }));
