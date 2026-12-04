import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { withDevelopmentWorkspace, runDevelopmentCommand } from './native-qa-storage.mjs';
const [privateDir, replay, ...options] = process.argv.slice(2);
if (!privateDir || !replay)
  throw Error(
    'Pass the existing private playtest and native replay directories, optionally followed by connector slots 2, 8 or 10',
  );
const bake = options[0] === '--bake-connectors';
if (bake) options.shift();
const haloTool = bake ? options.shift() : null;
if (bake && !haloTool) throw Error('Pass the installed H1A Tool after --bake-connectors');
const slots = options.length ? new Set(options.map(Number)) : new Set([2, 8, 10]);
if ([...slots].some((slot) => ![2, 8, 10].includes(slot)))
  throw Error('Select existing Carousel connector slots 2, 8 or 10');
const world = path.join(privateDir, 'megaworld_19_boarding_skyline.map');
const read = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const sha = (data) => createHash('sha256').update(data).digest('hex');
const worldSha = sha(await fs.readFile(world));
if (worldSha !== 'd2fee480bb283fb9d7afa0f87b1e344954e723f0cffee663548270e05f6732a0')
  throw Error('The lit Boarding Action parent changed');

const prefixFor = (slot) => path.join(privateDir, 'MegaWorld - Raised Carousel link ' + slot + ' ');
for (const slot of [...slots]) {
  const prefix = prefixFor(slot);
  const receiptName = bake ? 'connector-native.json' : 'connector-scenario.json';
  const receipt = await read(prefix + receiptName).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!receipt) continue;
  assert.equal(receipt.sourceCacheSha256, worldSha);
  if (bake) {
    assert.equal(receipt.slot, slot);
    assert.equal(sha(await fs.readFile(prefix + 'connector.scenario_structure_bsp')), receipt.nativeSha256);
    assert.equal(sha(await fs.readFile(prefix + 'connector.bitmap')), receipt.bitmapSha256);
  } else {
    assert.equal(receipt.connector, slot);
    assert.equal(receipt.junction, 3);
    assert.deepEqual(receipt.translation, [0, 0, 55]);
    const names = ['connector.jms', 'connector-materials.json'];
    if (receipt.entrance) names.push('entrance.jms', 'entrance-materials.json');
    for (const name of names) assert.equal(sha(await fs.readFile(prefix + name)), receipt.sources[name]);
  }
  console.log(
    JSON.stringify({ slot, status: bake ? 'existing native bake verified' : 'existing source verified' }),
  );
  slots.delete(slot);
}
if (slots.size) {
  if (bake) await bakeConnectors();
  else await authorConnectors();
}

async function authorConnectors() {
  const base = await read(path.join(replay, 'stage-17/compiled.gsproject'));
  const carousel = (await read(path.join(replay, 'stage-12/compiled.gsproject'))).bspAssembly;
  const south = (await read(path.join(replay, 'stage-15/compiled.gsproject'))).bspAssembly;
  const ice = (
    await read(path.join(replay, 'carousel-icefields-occupancy-reviewed-b43883d8/replay.gsproject'))
  ).bspAssembly;
  const stock = path.resolve('Runtimes/Halo Custom Edition/maps/carousel.map');
  const rise = 55;
  const point = (origin, toward, distance) => {
    const dx = toward[0] - origin[0],
      dy = toward[1] - origin[1],
      along = distance / Math.hypot(dx, dy);
    return [origin[0] + dx * along, origin[1] + dy * along, origin[2]];
  };
  const raised = (p, z) => [p[0], p[1], p[2] + z];
  const elevated = (p) => [p[0], p[1], p[2] + rise];
  const graded = (a, b, between) => {
    const xy = [a, ...between, b];
    const lengths = xy.map((p, i) => (i === 0 ? 0 : Math.hypot(p[0] - xy[i - 1][0], p[1] - xy[i - 1][1])));
    const total = lengths.reduce((s, x) => s + x, 0);
    let station = 0;
    return between.map((p, i) => {
      station += lengths[i + 1];
      return [p[0], p[1], a[2] + ((b[2] - a[2]) * station) / total];
    });
  };
  await withDevelopmentWorkspace(
    'megaworld-carousel-junction-authoring',
    async (context) => {
      const cargo = path.resolve('.toolchain/cargo'),
        bin = path.join(cargo, 'bin');
      const rust = {
        ...context,
        env: {
          ...context.env,
          CARGO_HOME: cargo,
          RUSTUP_HOME: path.resolve('.toolchain/rustup'),
          PATH: bin + path.delimiter + process.env.PATH,
          CARGO_PROFILE_DEV_DEBUG: '0',
          CARGO_INCREMENTAL: '0',
        },
      };
      await runDevelopmentCommand(
        path.join(bin, 'cargo.exe'),
        [
          'build',
          '--offline',
          '--locked',
          '-p',
          'spark-core',
          '--example',
          'qa_bsp_assembly',
          '--example',
          'qa_bsp_mesh',
          '--quiet',
        ],
        rust,
      );
      const tool = (n) => path.join(context.env.CARGO_TARGET_DIR, 'debug/examples', n + '.exe');
      const shifted = path.join(context.directory, 'carousel-shifted.map');
      await runDevelopmentCommand(
        tool('qa_bsp_mesh'),
        ['--translate-retained-bsp-extraction-input', world, shifted, '3', '0', '0', String(rise)],
        context,
      );
      const shiftedSha = sha(await fs.readFile(shifted));
      const parent = {
        ...base,
        inheritedBspConnections: [...base.inheritedBspConnections, base.bspAssembly],
        source: {
          ...base.source,
          originalPath: world,
          preservedPath: shifted,
          sha256: shiftedSha,
          resourceDirectory: null,
          resourceSha256: {},
        },
      };
      const portableCarousel = {
        ...carousel,
        donorSource: {
          ...carousel.donorSource,
          originalPath: stock,
          preservedPath: stock,
          resourceDirectory: path.dirname(stock),
        },
        donorTagsDirectory: path.dirname(stock),
      };
      const [westStart, westEnd] = carousel.tunnelPoints;
      const westFar = point(westStart, westEnd, 11.8);
      const westNear = elevated(point(westEnd, westStart, 7));
      const [southEnd, southStart] = south.tunnelPoints;
      const gephA = southStart;
      // Keep the outer wall on the west side of the approach after the doorway.
      const gephNorth = [gephA[0] - 0.5, gephA[1] + Math.sqrt(0.75), gephA[2]];
      const carouselA = raised(elevated(southEnd), 0.009),
        carouselB = elevated(point(southEnd, southStart, 7));
      const [iceEnd, iceNear, iceFar, iceStart] = ice.tunnelPoints;
      const spokes = [
        {
          parent: 9,
          slot: 8,
          recipe: { ...south, tunnelHeight: 1.55 },
          openEntrance: true,
          candidates: [
            [
              11.8,
              [
                [1394, -621],
                [1401, -604],
                [1354, -558],
              ],
            ],
            [
              10.7,
              [
                [1395, -623],
                [1402, -606],
                [1354, -558],
              ],
            ],
            [
              11.8,
              [
                [1385, -618],
                [1387, -604],
                [1354, -558],
              ],
            ],
          ].map(([apron, bends]) => [
            gephA,
            point(gephA, gephNorth, apron),
            ...bends.map(([x, y], i) => [x, y, gephA[2] + i * 0.15]),
            carouselB,
            carouselA,
          ]),
        },
        {
          parent: 11,
          slot: 10,
          recipe: ice,
          candidates: [
            [iceStart, iceFar, elevated(iceNear), elevated(iceEnd)],
            [raised(iceStart, 0.008), raised(iceFar, 0.008), elevated(iceNear), elevated(iceEnd)],
            [iceStart, elevated(iceEnd)],
          ],
        },
        {
          parent: 0,
          slot: 2,
          recipe: { ...carousel, tunnelHeight: 1.55 },
          openEntrance: true,
          candidates: [
            [
              westStart,
              westFar,
              ...graded(westFar, westNear, [
                [678, -28],
                [694, -131],
                [742, -130],
                [764, -89],
                [743, -55],
                [742, -13],
              ]),
              westNear,
              elevated(westEnd),
            ],
          ],
        },
      ];
      const results = [];
      for (const spoke of spokes.filter((spoke) => slots.has(spoke.slot))) {
        for (const [i, points] of spoke.candidates.entries()) {
          const plan = {
            ...portableCarousel,
            baseBspIndex: spoke.parent,
            translation: elevated(carousel.translation),
            tunnelPoints: points,
            tunnelWidth: spoke.recipe.tunnelWidth,
            tunnelHeight: spoke.recipe.tunnelHeight,
            tunnelShaderPath: spoke.recipe.tunnelShaderPath,
            rebuildNativeConnector: true,
          };
          const project = path.join(context.directory, 'spoke-' + spoke.slot + '.gsproject');
          await fs.writeFile(project, JSON.stringify({ ...parent, bspAssembly: plan }));
          const output = path.join(context.directory, 'spoke-' + spoke.slot + '-' + i);
          try {
            const args = ['--export-intact-connector', project, output, String(spoke.slot), '3'];
            if (spoke.openEntrance) {
              const repair = path.join(context.directory, 'spoke-entrance-repair.json');
              await fs.writeFile(repair, JSON.stringify([{}, {}]));
              args.push('--junction-open-entrance', repair);
            } else {
              args.push('--junction-spoke');
            }
            execFileSync(tool('qa_bsp_assembly'), args, {
              windowsHide: true,
              encoding: 'utf8',
              stdio: ['ignore', 'pipe', 'pipe'],
              maxBuffer: 16 * 1024 ** 2,
            });
            const reviewed = await read(path.join(output, 'connector-scenario.json'));
            results.push({ slot: spoke.slot, output, plan, reviewed });
            console.log(
              JSON.stringify({
                slot: spoke.slot,
                trial: i,
                status: 'clear',
                samples: reviewed.report.walkSamples,
              }),
            );
            break;
          } catch (error) {
            console.log(
              JSON.stringify({
                slot: spoke.slot,
                trial: i,
                error: error.stderr?.trim().slice(0, 700) || error.message,
              }),
            );
          }
        }
      }
      for (const result of results) {
        const prefix = prefixFor(result.slot);
        const { output, reviewed, plan } = result;
        const names = [
          'connector.jms',
          'connector-materials.json',
          ...(reviewed.entrance ? ['entrance.jms', 'entrance-materials.json'] : []),
        ];
        const sources = Object.fromEntries(
          await Promise.all(
            names.map(async (name) => [name, sha(await fs.readFile(path.join(output, name)))]),
          ),
        );
        for (const name of names) await fs.copyFile(path.join(output, name), prefix + name, 1);
        await fs.writeFile(
          prefix + 'connector-scenario.json',
          JSON.stringify(
            {
              ...reviewed,
              sourceCacheSha256: worldSha,
              translation: [0, 0, rise],
              connector: result.slot,
              junction: 3,
              assembly: plan,
              sources,
            },
            null,
            2,
          ) + '\n',
          { flag: 'wx' },
        );
      }
      if (results.length !== slots.size)
        throw Error('Remaining Carousel approaches need source clearance changes');
    },
    { reservationBytes: 4 * 1024 ** 3 },
  );
}

async function bakeConnectors() {
  await withDevelopmentWorkspace(
    'megaworld-carousel-native-approaches',
    async (context) => {
      const { directory } = context,
        tags = path.join(directory, 'tags');
      await fs.mkdir(tags);
      const win = (name) => path.resolve('tools/invader/invader-' + name + '.exe');
      const tool = (args, tag) =>
        execFileSync(win('edit'), ['-t', tags, ...args, tag], {
          windowsHide: true,
          encoding: 'utf8',
          maxBuffer: 4 * 1024 ** 2,
        }).trim();
      const main = 'levels/test/timberland/timberland.scenario',
        sub = 'levels/spark/carousel_skyline';
      const cache = await fs.readFile(world);
      await runDevelopmentCommand(win('extract'), ['-t', tags, world], context, {
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      const paths = tool(['-G', 'structure_bsps[*].structure_bsp'], main).split(/\r?\n/);
      for (const slot of slots) {
        const prefix = prefixFor(slot);
        const recipe = JSON.parse(await fs.readFile(prefix + 'connector-scenario.json', 'utf8'));
        assert.equal(sha(cache), recipe.sourceCacheSha256);
        const checked = async (name) => {
          const bytes = await fs.readFile(prefix + name);
          assert.equal(sha(bytes), recipe.sources[name]);
          return bytes.toString('utf8');
        };
        const materials = JSON.parse(await checked('connector-materials.json'));
        const jms = (await checked('connector.jms')).split(/\r?\n/);
        const old = paths[slot];
        const render = tool(['-G', 'lightmaps[*].materials[*].shader'], old).split(/\r?\n/);
        const collision = tool(['-G', 'collision_materials[*].shader'], old).split(/\r?\n/);
        const copies = [];
        for (const [i, material] of materials.entries()) {
          const original = [...new Set(material.collisionOnly ? collision : render)];
          assert.equal(original.length, 1);
          assert.match(original[0], /\.shader_environment$/);
          assert.equal(material.shaderClass, 'senv');
          const name = 'gsc' + slot + '_' + material.name;
          jms[9 + i * 2] = name + jms[9 + i * 2].slice(material.name.length);
          const tag = sub + '/shaders/' + name + '.shader_environment';
          const staged = path.join(tags, tag);
          await fs.mkdir(path.dirname(staged), { recursive: true });
          await fs.copyFile(path.join(tags, original[0].replaceAll('\\', '/')), staged, 1);
          copies.push({
            tag,
            original: original[0].replaceAll('\\', '/'),
            collision: material.collisionOnly,
          });
        }
        const stem = 'carousel_approach_' + slot,
          model = path.join(directory, 'data', sub, 'models', stem + '.jms');
        const bsp = sub + '/' + stem + '.scenario_structure_bsp';
        await fs.mkdir(path.dirname(model), { recursive: true });
        await fs.writeFile(model, jms.join('\n'), { flag: 'wx' });
        await runDevelopmentCommand(
          haloTool,
          ['structure', sub.replaceAll('/', '\\'), stem, 'true'],
          context,
          { cwd: directory },
        );
        const bspFile = path.join(tags, bsp),
          before = sha(await fs.readFile(bspFile));
        const bake = sub + '/carousel_bake_' + slot;
        const view = path.join(tags, bake + '.scenario');
        const limits = [
          ['skies', 8],
          ['netgame_flags', 200],
          ['player_starting_locations', 256],
          ['netgame_equipment', 200],
        ];
        const args = [];
        for (const [block, max] of limits) {
          const count = Number(tool(['-C', block], main));
          if (count > max) args.push('-E', block + '[' + max + '-' + (count - 1) + ']');
        }
        tool(
          [
            ...args,
            '-S',
            'structure_bsps[' + slot + '].structure_bsp',
            bsp,
            '-O',
            bake.replaceAll('/', '\\') + '.scenario',
          ],
          main,
        );
        assert.ok((await fs.stat(view)).size > 64);
        const alias = copies.find((row) => !row.collision).tag;
        const aliasFile = path.join(tags, alias),
          originalShader = await fs.readFile(aliasFile);
        try {
          if (Number(tool(['-G', 'power'], alias)) === 0)
            tool(['-S', 'power', '1', '-S', 'color_of_emitted_light', '1,1,1'], alias);
          await runDevelopmentCommand(
            haloTool,
            ['lightmaps', bake.replaceAll('/', '\\'), stem, '0', '0.1'],
            context,
            { cwd: directory },
          );
        } finally {
          await fs.writeFile(aliasFile, originalShader);
        }
        const bytes = await fs.readFile(bspFile);
        assert.notEqual(sha(bytes), before);
        const bitmap = tool(['-G', 'lightmaps_bitmap'], bsp).replaceAll('\\', '/');
        assert.equal(bitmap, sub + '/' + stem + '.bitmap');
        const receipt = {
          slot,
          bsp,
          bitmap,
          shaders: copies,
          sourceCacheSha256: recipe.sourceCacheSha256,
          nativeSha256: sha(bytes),
          bitmapSha256: sha(await fs.readFile(path.join(tags, bitmap))),
        };
        await fs.copyFile(bspFile, prefix + 'connector.scenario_structure_bsp', 1);
        await fs.copyFile(path.join(tags, bitmap), prefix + 'connector.bitmap', 1);
        await fs.writeFile(prefix + 'connector-native.json', JSON.stringify(receipt, null, 2) + '\n', {
          flag: 'wx',
        });
        console.log(JSON.stringify(receipt));
      }
    },
    { reservationBytes: 2 * 1024 ** 3 },
  );
}
