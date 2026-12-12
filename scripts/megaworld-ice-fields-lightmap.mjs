import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { compiledScenario } from './megaworld-boarding-structure.mjs';
import { runDevelopmentCommand, withDevelopmentWorkspace } from './native-qa-storage.mjs';
import { nativeStandaloneBaseline } from './native-standalone-baseline.mjs';

// Replay the reviewed render-only partition on the exact Ice Fields connection.
// Invader handles tag extraction, editing and the final MCC cache build.
const [parentArgument, destinationArgument, kitArgument] = process.argv.slice(2);
assert.ok(parentArgument && destinationArgument && kitArgument, 'Pass the reviewed map, an existing private handoff directory and the installed H1A kit.');
const [parent, destination, kit] = [parentArgument, destinationArgument, kitArgument].map(value => path.resolve(value));
const parentSha256 = '36d296601915d2b5fb692a380fc6ac7f901c336f5bd39645b80fa54b6debaf84';
const parentModeSha256 = '6325113efc4d63653d30e02c7ace1bcf6f607e27e6732687a64113908bcf197b';
const scenario = 'levels/test/timberland/timberland';
const bsp = 'levels/spark/assembly_92b9ce75/region_10.scenario_structure_bsp';
const bitmap = bsp.replace('.scenario_structure_bsp', '.bitmap');
const materialRoot = 'gsbsp_3a6bc6b4_0/materials/';
const shader = materialRoot + 'gsconnector56e8e7bbx.shader_environment';
const collisionShader = materialRoot + 'pgsconnector56e8e7bbx.shader_environment';
const win = value => value.replaceAll('/', '\\');
const unix = value => value.replaceAll('\\', '/');
const linux = value => '/mnt/' + value[0].toLowerCase() + unix(value.slice(2));
const sha = value => createHash('sha256').update(value).digest('hex');
const fileSha = async file => sha(await fs.readFile(file));
const lines = value => value.split(/\r?\n/).filter(Boolean);
const exec = promisify(execFile);
const invader = path.resolve('tools/invader');
const newer = linux(path.resolve('tools/invader-mcc-placement'));
const tool = name => path.join(invader, 'invader-' + name + '.exe');
const capture = async (exe, args) => (await exec(exe, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 ** 2 })).stdout.trim();
const edit = (tags, args, tag) => capture(tool('edit'), ['-t', tags, ...args, win(tag)]);
const nativeInfo = (field, map) => capture(tool('info'), ['-T', field, map]);
const parentBytes = await fs.readFile(parent);
assert.equal(sha(parentBytes), parentSha256);
const parentModeBytes = await fs.readFile(parent.replace(/\.map$/i, '.spark-mode.json'));
assert.equal(sha(parentModeBytes), parentModeSha256);
const mode = JSON.parse(parentModeBytes);
assert.ok((await fs.stat(destination)).isDirectory());

const collisionFields = [
  'collision_materials[*].shader',
  ...[
    ['bsp3d_nodes', ['plane', 'back_child', 'front_child']],
    ['planes', ['plane']],
    ['leaves', ['flags.contains_double_sided_surfaces', 'bsp2d_reference_count', 'first_bsp2d_reference']],
    ['bsp2d_references', ['plane', 'bsp2d_node']],
    ['bsp2d_nodes', ['plane', 'left_child', 'right_child']],
    ['surfaces', ['plane', 'first_edge', 'material', 'flags.two_sided', 'flags.invisible', 'flags.climbable', 'flags.breakable']],
    ['edges', ['start_vertex', 'end_vertex', 'forward_edge', 'reverse_edge', 'left_surface', 'right_surface']],
    ['vertices', ['point', 'first_edge']],
  ].flatMap(([array, fields]) => fields.map(field => 'collision_bsp[0].' + array + '[*].' + field)),
  'world_bounds_x', 'world_bounds_y', 'world_bounds_z', 'vehicle_floor', 'vehicle_ceiling', 'clusters[*].sky',
];
const collision = tags => edit(tags, collisionFields.flatMap(field => ['-G', field]), bsp);

function renderTriangles(bytes) {
  const row = compiledScenario(bytes)(0x5a4, 32)[10];
  const start = row.readUInt32LE(0);
  const size = row.readUInt32LE(4);
  const address = row.readUInt32LE(8);
  const poolSize = bytes.readUInt32LE(start + 4);
  const pool = bytes.readUInt32LE(start + 8);
  assert.ok(pool >= 2048 && pool + poolSize <= start && start + size <= bytes.length);
  const pointer = (value, length) => {
    const at = start + value - address;
    assert.ok(at >= start && at + length <= start + size);
    return at;
  };
  const rows = (at, stride, limit) => {
    const count = bytes.readUInt32LE(at);
    assert.ok(count <= limit);
    if (!count) return [];
    const first = pointer(bytes.readUInt32LE(at + 4), stride * count);
    return Array.from({ length: count }, (_, i) => first + stride * i);
  };
  const root = pointer(bytes.readUInt32LE(start), 648);
  const surfaces = rows(root + 0xf8, 6, 148);
  assert.equal(surfaces.length, 148);
  const triangles = [];
  for (const page of rows(root + 0x104, 32, 16)) {
    for (const material of rows(page + 20, 256, 32)) {
      const offset = bytes.readUInt32LE(material + 184);
      const vertices = bytes.readUInt32LE(material + 180);
      assert.equal(bytes.readUInt16LE(material + 176), 0);
      assert.ok(offset + vertices * 56 <= poolSize);
      const first = bytes.readUInt32LE(material + 20);
      const count = bytes.readUInt32LE(material + 24);
      assert.ok(first + count <= surfaces.length);
      for (const surface of surfaces.slice(first, first + count)) {
        const points = [0, 2, 4].map(field => {
          const index = bytes.readUInt16LE(surface + field);
          assert.ok(index < vertices);
          const at = pool + offset + index * 56;
          return bytes.subarray(at, at + 12).toString('hex');
        });
        triangles.push([0, 1, 2].map(i => [points[i], points[(i + 1) % 3], points[(i + 2) % 3]].join(':')).sort()[0]);
      }
    }
  }
  assert.equal(triangles.length, surfaces.length);
  return triangles.sort();
}

await withDevelopmentWorkspace('megaworld-ice-fields-lightmap', async context => {
  const root = context.directory;
  const tags = path.join(root, 'tags');
  const readback = path.join(root, 'readback');
  const parentIndex = path.join(root, 'tag-index.txt');
  const haloTool = path.join(kit, 'tool.exe');
  const run = (name, args, options) => runDevelopmentCommand(tool(name), args, context, options);
  const wsl = (name, args, options) => runDevelopmentCommand('wsl.exe', ['--exec', newer + '/invader-' + name, ...args], context, options);
  await fs.mkdir(tags);
  await fs.mkdir(readback);
  await fs.writeFile(parentIndex, lines(await nativeInfo('tags', parent)).join('\n') + '\n');
  await run('extract', ['-t', tags, parent], { stdio: ['ignore', 'ignore', 'inherit'] });

  const nativeBsp = path.join(tags, bsp);
  const nativeBitmap = path.join(tags, bitmap);
  const originalBspSha = await fileSha(nativeBsp);
  const originalBitmapSha = await fileSha(nativeBitmap);
  assert.equal(originalBspSha, 'eec88145a8abccd3f23ed87bc1e8ebab3b8c53aa9f586e9c9d3bcae5c393b2fa');
  assert.equal(originalBitmapSha, 'f3805bf70601fd5a3a037bb53cc0a87630ae28044c8b5c7543d370c95c40679a');
  const originalCollision = await collision(tags);
  const structures = lines(await edit(tags, ['-G', 'structure_bsps[*].structure_bsp'], scenario + '.scenario')).map(unix);
  assert.equal(structures.length, 14);
  assert.equal(structures[10], bsp);
  const retained = structures.filter(tag => tag !== bsp);
  const retainedHashes = await Promise.all(retained.map(tag => fileSha(path.join(tags, tag))));
  const originalShader = await fs.readFile(path.join(tags, shader));
  const stagedFiles = [bsp, bitmap, shader, collisionShader,
    ...lines(await capture(tool('dependency'), ['-t', tags, '-r', win(shader)])).map(unix)];
  const uniqueStage = [...new Set(stagedFiles)];
  const stagedBake = path.join(destination, 'native-bake-receipt.json');
  const prepared = await fs.readFile(stagedBake, 'utf8').then(JSON.parse).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const checkpointBsp = path.join(destination, 'region_10.scenario_structure_bsp');
  const checkpointBitmap = path.join(destination, 'region_10.bitmap');
  const probeReport = {};
  if (prepared) {
    assert.equal(prepared.parentSha256, parentSha256);
    assert.equal(prepared.collisionReadbackSha256, sha(originalCollision));
    assert.equal(await fileSha(checkpointBsp), prepared.bspSha256);
    assert.equal(await fileSha(checkpointBitmap), prepared.bitmapSha256);
    await fs.copyFile(checkpointBsp, nativeBsp);
    await fs.copyFile(checkpointBitmap, nativeBitmap);
    assert.equal(await collision(tags), originalCollision);
  } else await nativeStandaloneBaseline({
    context, archive: path.join(kit, 'HCEEK.7z'), kit, invader, report: probeReport, prepareOnly: true,
    onPrepared: async ({ root: bakeRoot, tags: bakeTags }) => {
      for (const tag of uniqueStage) {
        const to = path.join(bakeTags, tag);
        assert.ok(!tag.includes('..') && !path.isAbsolute(tag));
        await fs.mkdir(path.dirname(to), { recursive: true });
        await fs.copyFile(path.join(tags, tag), to, 1);
      }
      const holder = 'levels/test/bloodgulch/ice_chart_bake';
      await edit(bakeTags, ['-S', 'structure_bsps[0].structure_bsp', win(bsp), '-O', win(holder + '.scenario')],
        'levels/test/bloodgulch/bloodgulch.scenario');
      assert.equal(await edit(bakeTags, ['-C', 'structure_bsps'], holder + '.scenario'), '1');
      assert.equal(await edit(bakeTags, ['-C', 'lightmaps'], bsp), '3');
      // Keep the reviewed native triangle order and vertex identities. Split only
      // the two contiguous render ranges using transient copies of their shader.
      const counts = [[...Array(13).fill(8), 2, 4, 2], [8, 8, 8, 8, 4]];
      let nextSurface = 0;
      const changes = [];
      for (const [page, sizes] of counts.entries()) {
        const materials = 'lightmaps[' + page + '].materials';
        const original = materials + '[0]';
        assert.equal(await edit(bakeTags, ['-C', materials], bsp), '1');
        assert.equal(Number(await edit(bakeTags, ['-G', original + '.surfaces'], bsp)), nextSurface);
        assert.equal(Number(await edit(bakeTags, ['-G', original + '.surface_count'], bsp)), sizes.reduce((a,b) => a+b, 0));
        assert.equal(unix(await edit(bakeTags, ['-G', original + '.shader'], bsp)), shader);
        for (let index = 1; index < sizes.length; index++) changes.push('-c', original, 'end');
        for (const [index, size] of sizes.entries()) {
          const alias = shader.replace('.shader_environment', '_chart' + page + '_' + index + '.shader_environment');
          await fs.writeFile(path.join(bakeTags, alias), originalShader, { flag: 'wx' });
          await edit(bakeTags, ['-S', 'power', '1', '-S', 'color_of_emitted_light', '1,1,1'], alias);
          const group = materials + '[' + index + ']';
          changes.push('-S', group + '.surfaces', String(nextSurface), '-S', group + '.surface_count', String(size),
            '-S', group + '.shader', win(alias));
          nextSurface += size;
        }
      }
      assert.equal(nextSurface, 148);
      await edit(bakeTags, ['-n', ...changes], bsp);
      await runDevelopmentCommand(haloTool, ['lightmaps', win(holder), 'region_10', '0', '0.1'], context, { cwd: bakeRoot });
      assert.notEqual(await fileSha(path.join(bakeTags, bsp)), originalBspSha);
      assert.notEqual(await fileSha(path.join(bakeTags, bitmap)), originalBitmapSha);
      assert.equal(unix(await edit(bakeTags, ['-G', 'lightmaps_bitmap'], bsp)), bitmap);
      assert.equal(await collision(bakeTags), originalCollision);
      const bindings = lines(await edit(bakeTags, ['-G', 'lightmaps[*].materials[*].shader'], bsp)).map(unix);
      assert.ok(bindings.length > 1 && bindings.every(tag => tag.startsWith(materialRoot + 'gsconnector56e8e7bbx_chart')));
      await edit(bakeTags, ['-S', 'lightmaps[*].materials[*].shader', win(shader)], bsp);
      assert.ok(lines(await edit(bakeTags, ['-G', 'lightmaps[*].materials[*].shader'], bsp)).every(tag => unix(tag) === shader));
      assert.equal(await collision(bakeTags), originalCollision);
      await fs.copyFile(path.join(bakeTags, bsp), nativeBsp);
      await fs.copyFile(path.join(bakeTags, bitmap), nativeBitmap);
    },
  });
  const bake = {
    bspSha256: await fileSha(nativeBsp), bitmapSha256: await fileSha(nativeBitmap),
    packedImageDimensions: await edit(tags, ['-G', 'bitmap_data[*].width', '-G', 'bitmap_data[*].height'], bitmap),
    collisionReadbackSha256: sha(originalCollision), sdkManifestSha256: prepared?.sdkManifestSha256 ?? probeReport.source.manifestSha256,
    parentSha256,
  };
  console.log('BAKE', JSON.stringify(bake));
  if (!prepared) {
    await fs.copyFile(nativeBsp, checkpointBsp, 1);
    await fs.copyFile(nativeBitmap, checkpointBitmap, 1);
    await fs.writeFile(stagedBake, JSON.stringify(bake, null, 2) + '\n', { flag: 'wx' });
  }

  const data = path.join(root, 'data');
  await fs.mkdir(data);
  await run('recover', ['-O', '-t', tags, '-d', data, win(scenario + '.scenario')]);
  const script = path.join(data, path.dirname(scenario), 'scripts/extracted.hsc');
  const recoveryAlias = '(ai_set_team pt_pelican_pilot/source_squad none)';
  const serialized = await fs.readFile(script, 'utf8');
  assert.equal(serialized.split(recoveryAlias).length, 2, 'Expected the known round-trip team alias');
  await fs.writeFile(script, serialized.replace(recoveryAlias, '(ai_set_team pt_pelican_pilot/source_squad default)'));
  const compiled = path.join(root, 'timberland.map');
  await wsl('build', ['-g', 'mcc-cea', '-H', '-w', linux(parentIndex), '-S', 'data', '-d', linux(data), '-t', linux(tags),
    '-m', linux(root), '--resource-usage', 'none', scenario]);
  const candidate = await fs.readFile(compiled);
  const before = compiledScenario(parentBytes);
  const after = compiledScenario(candidate);
  for (const [offset, stride, name] of [
    [0x360, 96, 'trigger volumes'], [0x39c, 8, 'BSP switches'], [0x354, 52, 'player starts'],
  ]) assert.deepEqual(after(offset, stride), before(offset, stride), name);
  assert.deepEqual(renderTriangles(candidate), renderTriangles(parentBytes), 'render triangle position and winding');
  const runtimeTagReadback = await nativeInfo('tags', compiled);
  assert.equal(sha(runtimeTagReadback), sha(await nativeInfo('tags', parent)), 'native tag IDs');
  // Invader recalculates the compiled MCC region masks. The unchanged native
  // poses and exact tag index let us retain the original authoritative masks.
  let restoredMasks = 0;
  for (const [offset, stride] of [[0x210, 72], [0x228, 120], [0x240, 120], [0x258, 40],
    [0x270, 92], [0x294, 64], [0x2ac, 64], [0x2c4, 88], [0x2dc, 40]]) {
    const original = before(offset, stride);
    const rebuilt = after(offset, stride);
    assert.equal(rebuilt.length, original.length, 'native placement count');
    for (const [index, row] of original.entries()) {
      const output = rebuilt[index];
      assert.deepEqual(output.subarray(0, 32), row.subarray(0, 32), 'native placement pose and flags');
      if (output.readUInt16LE(32) !== row.readUInt16LE(32)) {
        output.writeUInt16LE(row.readUInt16LE(32), 32);
        restoredMasks++;
      }
    }
  }
  if (restoredMasks) {
    await fs.writeFile(compiled, candidate);
    await run('crc', ['-f', compiled]);
  }
  await run('extract', ['-t', readback, '-s', '*.scenario_structure_bsp', '-s', win(bitmap), compiled],
    { stdio: ['ignore', 'ignore', 'inherit'] });
  assert.deepEqual(await Promise.all(retained.map(tag => fileSha(path.join(readback, tag)))), retainedHashes,
    'other BSPs');
  assert.equal(await collision(readback), originalCollision, 'compiled collision');
  const native = Object.fromEntries(await Promise.all(
    ['crc32_mismatched', 'is_protected', 'stub_count', 'external_tags_count']
      .map(async field => [field, await nativeInfo(field, compiled)]),
  ));
  assert.ok(Object.values(native).every(value => value === '0' || value === 'false'), JSON.stringify(native));
  const mapSha256 = await fileSha(compiled);
  const modeText = JSON.stringify({ ...mode, cacheSha256: mapSha256 }, null, 2) + '\n';
  const report = { parentSha256, mapSha256, modeSha256: sha(modeText), native, bake,
    retainedBsps: retained.length, restoredMasks, switches: before(0x39c, 8).length, renderTriangles: 148, gameplayVerified: false };
  assert.equal(await fileSha(parent), parentSha256);
  for (const file of [mode.fileName, mode.fileName.replace(/\.map$/, '.spark-mode.json'), 'lightmap-readback.json'])
    await assert.rejects(fs.lstat(path.join(destination, file)), { code: 'ENOENT' });
  await fs.copyFile(compiled, path.join(destination, mode.fileName), 1);
  await fs.writeFile(path.join(destination, mode.fileName.replace(/\.map$/, '.spark-mode.json')), modeText, { flag: 'wx' });
  await fs.writeFile(path.join(destination, 'lightmap-readback.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(report));
}, { reservationBytes: 3 * 1024 ** 3 });
