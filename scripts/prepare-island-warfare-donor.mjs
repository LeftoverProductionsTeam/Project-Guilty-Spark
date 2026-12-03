
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { withDevelopmentWorkspace } from './native-qa-storage.mjs';

// Builds a geometry donor for Island Warfare from owned files. The campaign
// scenario is used for readback only. This fixture carries no campaign scripts,
// encounters, second BSP, territory rules or aircraft.
const [xboxPath, mccPath, shellPath, sdkPath, requestedOutput] = process.argv.slice(2);
if (!requestedOutput) {
  throw Error('Use: prepare-island-warfare-donor <Xbox b30.map> <MCC b30.map> <CE deathisland.map> <HCEEK.7z> <cartographer_shore.map>');
}
const [xbox, mcc, shell, sdk] = await Promise.all(
  [xboxPath, mccPath, shellPath, sdkPath].map(file => fs.realpath(file)),
);
const handoff = path.resolve(requestedOutput);
if (path.basename(handoff) !== 'cartographer_shore.map') throw Error('Use cartographer_shore.map for the donor.');
const archiveSpec = JSON.parse(await fs.readFile(
  new URL('../docs/fixtures/h1a-standalone-shell-inputs.json', import.meta.url), 'utf8',
)).sourceArchive;
const sources = [xbox, mcc, shell, sdk];
async function hash(file) {
  const hash = createHash('sha256');
  const readable = (await fs.open(file, 'r')).createReadStream();
  for await (const bytes of readable) hash.update(bytes);
  return hash.digest('hex');
}
const expected = [
  'a6e2ae628f96b666922d6429541068c3e117e8aa5031d00d187b3c853630be0f',
  '6195dcd1b8438c66e1a550ea5926462939f5f967eda178b0a627dfb64a89b295',
  'f9684cb7e5436fd2901b7ea226726a6089957b91459923421264a5436f743244',
  archiveSpec.sha256,
];
async function checkInputs() {
  const actual = await Promise.all(sources.map(hash));
  if (actual.some((value, index) => value !== expected[index])) throw Error('A source differs from the reviewed input.');
}
await checkInputs();
const tool = (name, args) => {
  const command = path.resolve('tools/invader', 'invader-' + name + '.exe');
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 16 * 1024 ** 2 });
  const output = (result.stdout ?? '') + (result.stderr ?? '');
  if (result.status !== 0 || /Failed to extract|FATAL ERROR/i.test(output)) {
    throw Error(name + ' failed\n' + output.split(/\r?\n/).slice(-24).join('\n'));
  }
  return (result.stdout ?? '').trim();
};

await withDevelopmentWorkspace('island-warfare-donor', async work => {
  const tags = path.join(work.directory, 'tags');
  const data = path.join(work.directory, 'data');
  await fs.mkdir(tags);
  await fs.mkdir(data);

  const bsp = 'levels/b30/b30a.scenario_structure_bsp';
  const campaign = 'levels/b30/b30.scenario';
  tool('extract', ['-m', path.dirname(shell), '-t', tags, shell]);
  tool('extract', ['-O', '-r', '-s', bsp, '-t', tags, xbox]);
  tool('extract', ['-s', campaign, '-t', tags, mcc]);
  const report = tool('edit', ['-t', tags, '-C', 'skies', '-G', 'skies[0].sky',
    '-G', 'player_starting_locations[0].position', '-G', 'player_starting_locations[1].position', campaign]);
  const [skies, sky, ...starts] = report.split(/\r?\n/);
  if (skies !== '1' || !sky.endsWith('.sky') || starts.length !== 2) throw Error('Unexpected outdoor BSP scenario bindings.');
  tool('extract', ['-O', '-r', '-s', sky, '-t', tags, xbox]);
  const model = tool('edit', ['-t', tags, '-G', 'model', sky]);
  if (!model.endsWith('.model')) throw Error('Expected the original Xbox sky model.');
  tool('convert', ['-O', '-t', tags, '-o', tags, '-g', 'model', 'gbxmodel', model.slice(0, -6)]);
  tool('edit', ['-t', tags, '-S', 'model', model.replace(/\.model$/, '.gbxmodel'), sky]);

  const gunner = 'vehicles/warthog/warthog gunner.actor_variant';
  const member = 'tags/' + gunner;
  const patch = path.join(work.directory, 'provider');
  await fs.mkdir(patch);
  const unpack = spawnSync('tar.exe', ['-xf', sdk, '-C', patch, member], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
  if (unpack.status !== 0) throw Error('Could not unpack the reviewed SDK gunner dependency: ' + unpack.stderr);
  await fs.copyFile(path.join(patch, member), path.join(tags, gunner));

  // The unsupported indexed Scorpion effect chain from the CE cache is
  // irrelevant to this empty donor. Preserve the native slot and reference
  // the known multiplayer Warthog in the temporary shell only.
  const globals = 'globals/globals.globals';
  const slot = 'multiplayer_information[0].vehicles[2].vehicle';
  const stockVehicle = tool('edit', ['-t', tags, '-G', slot, globals]);
  if (!/scorpion_mp\.vehicle$/i.test(stockVehicle)) throw Error('Unexpected source multiplayer vehicle table.');
  const replacement = tool('edit', ['-t', tags, '-G', 'multiplayer_information[0].vehicles[0].vehicle', globals]);
  tool('edit', ['-t', tags, '-S', slot, replacement, globals]);

  const scenario = 'levels/b30/cartographer_shore';
  const args = ['-N', '-S', 'type', 'multiplayer', '-I', 'structure_bsps', '1', 'end',
    '-S', 'structure_bsps[0].structure_bsp', bsp, '-I', 'skies', '1', 'end', '-S', 'skies[0].sky', sky,
    '-I', 'player_starting_locations', '2', 'end'];
  for (const [index, position] of starts.entries()) {
    const start = 'player_starting_locations[' + index + ']';
    args.push('-S', start + '.position', position, '-S', start + '.team_index', String(index), '-S', start + '.type_0', 'all_games');
  }
  tool('edit', ['-t', tags, ...args, scenario + '.scenario']);
  const out = path.join(work.directory, 'cartographer_shore.map');
  tool('build', ['-g', 'gbx-custom', '-H', '-t', tags, '-d', data, '-o', out, scenario]);
  if (tool('info', ['-T', 'crc32_mismatched', out]) !== '0') throw Error('Native cache CRC did not match.');
  const check = path.join(work.directory, 'readback');
  await fs.mkdir(check);
  tool('extract', ['-t', check, '-s', '*.scenario', '-s', bsp, out]);
  const compiled = tool('edit', ['-t', check, '-G', 'type', '-C', 'structure_bsps',
    '-G', 'structure_bsps[0].structure_bsp', '-C', 'player_starting_locations', scenario + '.scenario']);
  const fields = compiled.replaceAll('\\', '/').split(/\r?\n/);
  if (fields.join('\n') !== ['multiplayer', '1', bsp, '2'].join('\n')) throw Error('Independent scenario readback disagrees.');
  const vertexQuery = ['-G', 'collision_bsp[0].vertices[*].point', bsp];
  const positions = tool('edit', ['-t', tags, ...vertexQuery]);
  if (!positions || positions !== tool('edit', ['-t', check, ...vertexQuery])) throw Error('Outdoor collision vertices changed.');
  await checkInputs();
  const sha256 = await hash(out);
  const existing = await fs.lstat(handoff).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (existing) {
    if (!existing.isFile() || existing.isSymbolicLink() || await hash(handoff) !== sha256) {
      throw Error('The output exists with different bytes. Use a new private output location.');
    }
  } else {
    await fs.copyFile(out, handoff, 1);
  }
  console.log(JSON.stringify({ donor: handoff, sha256, collisionVertices: positions.split(/\r?\n/).length }));
}, { reservationBytes: 2 * 1024 ** 3 });

