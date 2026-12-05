import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { withDevelopmentWorkspace, runDevelopmentCommand } from './native-qa-storage.mjs';
import { stageBoardingMaterials } from './megaworld-boarding-structure.mjs';
import { parseHaloWrl } from '../src/haloWrl.ts';
const [privateDir, replay, ...options] = process.argv.slice(2);
if (!privateDir || !replay)
  throw Error(
    'Pass the existing private playtest and native replay directories, optionally followed by connector slots 2, 8 or 10',
  );
const extractionWorld = options[0] === '--extraction-world';
if (extractionWorld) options.shift();
const exactShell = options[0] === '--exact-shell';
if (exactShell) options.shift();
const localFrame = options[0] === '--local-frame';
if (localFrame) options.shift();
const retainMouths = options[0] === '--retain-mouths';
if (retainMouths) options.shift();
if (retainMouths && !extractionWorld) throw Error('Retained mouths require the sealed Extraction map');
const reuseGround = options[0] === '--reuse-ground';
if (reuseGround) options.shift();
const retainPortals = options[0] === '--retain-portals';
if (retainPortals) options.shift();
const sealIceFields = options[0] === '--icefields-seal';
if (sealIceFields) options.shift();
const restoreIceCollision = options[0] === '--restore-ice-stock-face';
if (restoreIceCollision) options.shift();
const widenIceMouth = options[0] === '--widen-ice-mouth';
if (widenIceMouth) options.shift();
const supportIceMouth = options[0] === '--support-ice-mouth';
if (supportIceMouth) options.shift();
const weldIceMouth = options[0] === '--weld-ice-mouth';
if (weldIceMouth) options.shift();
if (weldIceMouth && !(restoreIceCollision && !supportIceMouth && !widenIceMouth))
  throw Error('The reviewed weld requires the original Ice Fields mouth and stock collision face');
if (supportIceMouth && !restoreIceCollision) throw Error('Ice Fields floor support needs the stock collision face');
if (widenIceMouth && !restoreIceCollision) throw Error('Widening keeps the restored stock collision face');
const clearRoomSill = options[0] === '--room-sill-relief';
if (clearRoomSill) options.shift();
const repairRoomGlass = options[0] === '--repair-room-glass';
if (repairRoomGlass) options.shift();
const reclipRoomPortal = options[0] === '--reclip-room-portal';
if (reclipRoomPortal) options.shift();
const offsetRoomPortal = options[0] === '--offset-room-portal';
if (offsetRoomPortal) options.shift();
const mergeStockPortals = options[0] === '--merge-matching-portals';
if (mergeStockPortals) options.shift();
const keepEnvironmentPortals = options[0] === '--keep-environment-portals';
if (keepEnvironmentPortals) options.shift();
const padStockPortals = options[0] === '--pad-stock-portals';
if (padStockPortals) options.shift();
const protectPortalBoundaries = options[0] === '--protect-portal-boundaries';
if (protectPortalBoundaries) options.shift();
if (protectPortalBoundaries && !padStockPortals) throw Error('Choose reviewed portal padding to protect its shared boundaries');
if (padStockPortals && !(extractionWorld && localFrame && retainPortals && !mergeStockPortals))
  throw Error('Pad the original cuts in the reviewed Extraction local frame');
if (keepEnvironmentPortals && !mergeStockPortals) throw Error('Use the reviewed stock environment merge');
if (offsetRoomPortal && !reclipRoomPortal) throw Error('Offset requires the reviewed Carousel portal pair');
const reclipGephPortals = options[0] === '--reclip-gephyrophobia';
if (reclipGephPortals) options.shift();
if (mergeStockPortals && !(extractionWorld && localFrame && retainPortals && !exactShell
    && !reclipRoomPortal && !reclipGephPortals && !widenIceMouth
    && (!supportIceMouth || keepEnvironmentPortals)))
  throw Error('Portal merges require reviewed stock environments and the original entrance geometry');
if (reclipGephPortals && !(extractionWorld && localFrame && retainPortals))
  throw Error('Gephyrophobia needs the reviewed Extraction ground in its local frame');
if (reclipRoomPortal && !repairRoomGlass) throw Error('Reclip the reviewed portal after repairing the room shell');
if (restoreIceCollision && sealIceFields) throw Error('Choose stock restoration or a seal for Ice Fields');
if ((restoreIceCollision || sealIceFields) && !(extractionWorld && localFrame && retainPortals))
  throw Error('The Ice Fields seal requires the reviewed Extraction world, local frame and stock portals');
if (exactShell && !retainPortals) throw Error('Exact ground shell review requires --retain-portals');
const combine = options[0] === '--combine-junction';
if (combine) options.shift();
if (retainMouths && (combine || reuseGround || exactShell || retainPortals))
  throw Error('A retained-mouth approach builds only the connector');
if (clearRoomSill && !(combine && extractionWorld && retainPortals && localFrame))
  throw Error('Room sill relief requires the reviewed Extraction junction in its local frame');
if (repairRoomGlass && !(combine && extractionWorld && retainPortals && localFrame && !exactShell && !clearRoomSill))
  throw Error('Glass collision repair requires the stock-portals Extraction room');
const roomBake = options[0] === '--bake-room';
if (roomBake && !combine) throw Error('The room bake requires --combine-junction');
const iceEntranceBake = options[0] === '--bake-ice-entrance';
const bake = roomBake || iceEntranceBake || options[0] === '--bake-connectors';
const nativeReview = options[0] === '--review-entrances' || options[0] === '--review-gephyrophobia-portals';
const nativeMode = bake || nativeReview ? options.shift() : null;
const haloTool = nativeMode ? options.shift() : null;
const gephyrophobiaPortals = nativeMode === '--review-gephyrophobia-portals';
if (gephyrophobiaPortals && !(extractionWorld && localFrame && retainPortals && !combine && options.join() === '8'))
  throw Error('Pass the reviewed Extraction Gephyrophobia approach in its local frame');
if (nativeMode && !haloTool) throw Error('Pass the installed H1A Tool after ' + nativeMode);
if (combine && options.length) throw Error('A combined junction uses both reviewed room approaches');
const slots = combine
  ? new Set([2])
  : options.length
    ? new Set(options.map(Number))
    : new Set(nativeReview && !extractionWorld ? [2, 8] : [2, 8, 10]);
if ([...slots].some((slot) => !(nativeReview && !extractionWorld ? [2, 8] : [2, 8, 10]).includes(slot)))
  throw Error(
    nativeReview
      ? 'Choose a slot with a rebuilt ground entrance'
      : 'Select existing Carousel connector slots 2, 8 or 10',
  );
const environmentFloorSupport = mergeStockPortals && keepEnvironmentPortals && supportIceMouth;
if (iceEntranceBake && !(extractionWorld && localFrame && environmentFloorSupport && !combine && options.join() === '10'))
  throw Error('The Ice Fields entrance bake requires the reviewed floor support with retained environments in slot 10');
if ((mergeStockPortals || padStockPortals) && (slots.has(10) && !weldIceMouth && !environmentFloorSupport || combine && !repairRoomGlass))
  throw Error('Use the reviewed Ice Fields floor repair or Carousel glass repair with matching-portal merges');
const world = path.join(privateDir, extractionWorld ? 'megaworld_19_extraction_skyline.map' : 'megaworld_19_boarding_skyline.map');
const read = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const sha = (data) => createHash('sha256').update(data).digest('hex');
const worldSha = sha(await fs.readFile(world));
const expectedWorld = extractionWorld ? '3696f24d651f8222d1f92a023bd6221944198e28ed7dda13f1cb40bfd3ef72c2'
  : 'd2fee480bb283fb9d7afa0f87b1e344954e723f0cffee663548270e05f6732a0';
if (worldSha !== expectedWorld) throw Error('The reviewed MegaWorld parent changed');

const junctionName = extractionWorld ? 'MegaWorld Extraction - Raised Carousel' : 'MegaWorld - Raised Carousel';
const spokePrefix = (slot) => path.join(privateDir, junctionName + ' link ' + slot + ' ');
const iceFieldsSeal = [
  [1376.43103027, 509.09460449, -1.52395701],
  [1375.08459473, 511.71240234, -1.08694053],
  [1375.46093750, 511.11404419, -1.79980826],
];
const prefixFor = (slot) => {
  const prefix = combine
    ? path.join(privateDir, junctionName + ' paired-room ')
    : spokePrefix(slot);
  if (protectPortalBoundaries) return prefix + 'boundary-aware-portals ';
  if (padStockPortals) return prefix + (combine ? 'padded-source-portals ' : 'parallel-offset-portals ');
  if (environmentFloorSupport && slot === 10) return prefix + 'stock-mouth floor-support environment-portals ';
  if (mergeStockPortals) return prefix + (keepEnvironmentPortals ? 'environment-portals ' : 'merged-matching-portals ');
  if (reclipGephPortals && slot === 8 && !combine) return prefix + 'reclipped-portals ';
  if (retainMouths) return prefix + 'retained-mouths ';
  if (repairRoomGlass) return prefix + (reclipRoomPortal ? (offsetRoomPortal ? 'glass-seam offset-portal ' : 'glass-seam paired-portal ') : 'glass-seam conditioned-portals ');
  if (clearRoomSill) return prefix + (exactShell ? 'exact-shell sill-relief ' : 'sill-relief ');
  if (restoreIceCollision && slot === 10 && !combine) return prefix + (weldIceMouth ? 'stock-mouth welded-floor ' : supportIceMouth ? 'stock-mouth floor-support ' : widenIceMouth ? 'wider-stock-mouth ' : 'stock-collision-face ');
  if (sealIceFields && slot === 10 && !combine) return prefix + (exactShell ? 'exact-shell raised-seal ' : 'raised-seal ');
  return reuseGround
    ? prefix + 'unmodified-ground '
    : exactShell
      ? prefix + 'exact-shell '
      : retainPortals
        ? prefix + 'stock-portals '
        : prefix;
};
for (const slot of [...slots]) {
  const prefix = prefixFor(slot);
  const product = roomBake ? 'donor-entrance' : iceEntranceBake ? 'entrance' : 'connector';
  const receiptName = bake ? product + '-native.json' : 'connector-scenario.json';
  const receipt = await read(prefix + receiptName).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!receipt) {
    if (nativeReview) throw Error('Missing reviewed source for Carousel approach ' + slot);
    continue;
  }
  assert.equal(receipt.sourceCacheSha256, worldSha);
  if (bake) {
    assert.equal(receipt.slot, roomBake ? 3 : iceEntranceBake ? 11 : slot);
    assert.equal(sha(await fs.readFile(prefix + product + '.scenario_structure_bsp')), receipt.nativeSha256);
    assert.equal(sha(await fs.readFile(prefix + product + '.bitmap')), receipt.bitmapSha256);
  } else {
    assert.equal(receipt.connector, slot);
    assert.equal(receipt.junction, 3);
    assert.deepEqual(receipt.translation, [0, 0, 55]);
    const names = ['connector.jms', 'connector-materials.json'];
    if (receipt.entrance) names.push('entrance.jms', 'entrance-materials.json');
    if (receipt.donorEntrance) names.push('donor-entrance.jms', 'donor-entrance-materials.json');
    for (const name of names) assert.equal(sha(await fs.readFile(prefix + name)), receipt.sources[name]);
  }
  console.log(
    JSON.stringify({ slot, status: bake ? 'existing native bake verified' : 'existing source verified' }),
  );
  if (!nativeReview) slots.delete(slot);
}
if (slots.size) {
  if (nativeReview) await reviewEntrances();
  else if (bake) await bakeConnectors();
  else await authorConnectors();
}

async function authorConnectors() {
  const base = await read(path.join(replay, 'stage-17/compiled.gsproject'));
  const carousel = (await read(path.join(replay, 'stage-12/compiled.gsproject'))).bspAssembly;
  const south = (await read(path.join(replay, 'stage-15/compiled.gsproject'))).bspAssembly;
  const ice = (
    await read(path.join(replay, 'carousel-icefields-occupancy-reviewed-b43883d8/replay.gsproject'))
  ).bspAssembly;
  const extractionIce = extractionWorld ? (await read(path.join(replay, 'stage-16/compiled.gsproject'))).bspAssembly : null;
  const stock = path.resolve('Runtimes/Halo Custom Edition/maps/carousel.map');
  const rise = 55;
  const approachRecipe = slot => read(spokePrefix(slot) + (retainPortals ? 'stock-portals ' : '') + 'connector-scenario.json');
  const secondary = !combine ? null : extractionWorld ? await approachRecipe(8)
    : await read(spokePrefix(8) + 'connector-scenario.json');
  const wideApproach = combine && extractionWorld ? await approachRecipe(10) : null;
  if (wideApproach) {
    assert.equal(wideApproach.sourceCacheSha256, worldSha);
    assert.equal(wideApproach.connector, 10);
    assert.equal(wideApproach.junction, 3);
    assert.ok(wideApproach.assembly.tunnelPoints.length >= 2);
  }
  if (secondary) {
    assert.equal(secondary.sourceCacheSha256, worldSha);
    assert.equal(secondary.connector, 8);
    assert.equal(secondary.junction, 3);
    assert.equal(secondary.assembly.tunnelWidth, carousel.tunnelWidth);
    assert.equal(secondary.assembly.tunnelHeight, 1.55);
  }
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
      const westEndRaised = elevated(westEnd);
      const westNear = elevated(point(westEnd, westStart, 7));
      const [southEnd, southStart] = south.tunnelPoints;
      const gephA = southStart;
      // Keep the outer wall on the west side of the approach after the doorway.
      const gephNorth = [gephA[0] - 0.5, gephA[1] + Math.sqrt(0.75), gephA[2]];
      const carouselApproach = (offset) => {
        const outer = point(southEnd, southStart, 7);
        const dx = (outer[0] - southEnd[0]) / 7;
        const dy = (outer[1] - southEnd[1]) / 7;
        return [outer, southEnd].map(([x, y, z]) => elevated([x - dy * offset, y + dx * offset, z]));
      };
      const [iceEnd, iceNear, retainedIceFar, retainedIceStart] = ice.tunnelPoints;
      const iceStart = extractionIce ? extractionIce.tunnelPoints.at(-1) : retainedIceStart;
      // The live Ice Fields hub remains in its own coordinate frame. Carry
      // the reviewed straight landing with it and keep the Carousel end fixed.
      const iceFar = retainedIceFar.map((value, axis) => value + iceStart[axis] - retainedIceStart[axis]);
      assert.ok(!extractionIce || extractionIce.baseBspIndex === 3 &&
        iceStart[2] === retainedIceStart[2] &&
        Math.abs((iceStart[0] - retainedIceStart[0]) - (iceStart[1] - retainedIceStart[1])) < 0.001);
      const spokes = [
        {
          parent: 9,
          slot: 8,
          recipe: { ...south, tunnelHeight: 1.55 },
          openEntrance: true,
          openJunction: true,
          candidates: [
            [
              18.5,
              [
                [1376, -596],
                [1365, -570],
                [1318, -525],
              ],
            ],
            [
              19.5,
              [
                [1372, -593],
                [1348, -568],
                [1318, -525],
              ],
            ],
            [
              18.5,
              [
                [1382, -593],
                [1388, -571],
                [1325, -517],
              ],
            ],
          ].flatMap(([apron, bends]) =>
            [2.2, -2.2, 3.3, -3.3].map((offset) => [
              gephA,
              point(gephA, gephNorth, apron),
              point(gephA, gephNorth, apron + 4.5),
              ...bends.map(([x, y], i) => [x, y, gephA[2] + i * 0.15]),
              ...carouselApproach(offset),
            ]),
          ),
        },
        {
          parent: 11,
          slot: 10,
          recipe: ice,
          openEntrance: Boolean(extractionIce),
          openJunction: Boolean(extractionIce),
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
          openJunction: true,
          candidates: [
            [
              westStart,
              westFar,
              point(westStart, westEnd, 16.3),
              ...graded(point(westStart, westEnd, 16.3), westNear, [
                [678, -28],
                [694, -131],
                [742, -130],
                [764, -89],
                [743, -55],
                [742, -13],
              ]),
              westNear,
              westEndRaised,
            ],
          ],
        },
      ];
      const originalMouths = new Map([[2, carousel.tunnelPoints], [8, [...south.tunnelPoints].reverse()],
        [10, [...extractionIce?.tunnelPoints ?? []].reverse()]]);
      const results = [];
      for (const spoke of spokes.filter((spoke) => slots.has(spoke.slot))) {
        if (retainMouths) {
          const [start, oldEnd] = originalMouths.get(spoke.slot);
          const end = elevated(oldEnd);
          const front = point(start, oldEnd, 12);
          const rear = point(end, start, 12);
          spoke.candidates = [[start, front, rear, end]];
          spoke.recipe = {...spoke.recipe, tunnelWidth: 2, tunnelHeight: 1.6};
          spoke.openEntrance = false;
          spoke.openJunction = false;
        }
        const candidates =
          reuseGround && spoke.openJunction && spoke.slot !== 10
            ? (spoke.slot === 2
                ? [
                    [-0.2, 0],
                    [-0.38, 0],
                  ]
                : [
                    [-0.2, -0.42],
                    [-0.2, 0.42],
                    [-0.35, -0.7],
                    [-0.35, 0.7],
                  ]
              ).map(([slide, offset]) => {
                const route = spoke.candidates[0];
                const [inner, outer] = spoke.slot === 2 ? [westStart, westEnd] : [southStart, southEnd];
                const ahead = point(inner, outer, 1);
                const side = [inner[1] - ahead[1], ahead[0] - inner[0], 0];
                const profile = (station) =>
                  point(inner, outer, station).map((component, axis) => component + side[axis] * offset);
                // The retained west ramp measured level through station 1.6,
                // then gained 0.318 units/m. Keep its old floor and direction
                // until the new route can turn clear of the stock world.
                const stations =
                  spoke.slot === 2
                    ? [
                        [11, (11 - 1.6) * 0.318 + 0.055],
                        [22, (22 - 1.6) * 0.318 + 0.055],
                      ]
                    : // Clear the slight floor rise first, then dip under the stock
                      // Gephyrophobia roof before departing from the same alignment.
                      [
                        [5.8, 0.035],
                        [10.5, -0.15],
                        [22, -0.34],
                      ];
                const approach = stations.map(([station, height]) => raised(profile(station), height));
                const far = approach.at(-1);
                const [landing, end] = route.slice(-2);
                return [
                  raised(profile(slide), spoke.slot === 2 ? 0.014 : 0),
                  ...approach,
                  ...graded(far, landing, route.slice(3, -2)),
                  landing,
                  end,
                ];
              })
            : spoke.candidates;
        for (const [i, points] of candidates.entries()) {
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
              await fs.writeFile(
                repair,
                JSON.stringify([
                  {
                    retainStockPortals: retainPortals,
                    preserveStockShellPrecision: exactShell,
                    // Each Tool edge borders a retained two-sided player clip. Seal only this loop.
                    seals: sealIceFields && spoke.slot === 10 ? [{ vertices: iceFieldsSeal, lift: 0.06 }] : undefined,
                    padStockPortals: padStockPortals ? (spoke.slot === 8 ? [7,18,19,20,27,28,30,47,49] : spoke.slot === 10 ? [13] : undefined) : undefined,
                    preserveStockPortalBoundaries: protectPortalBoundaries && (spoke.slot === 8 || spoke.slot === 10) || undefined,
                    keepEnvironmentPortals: keepEnvironmentPortals || undefined,
                    mergeStockPortals: mergeStockPortals && !keepEnvironmentPortals ? (spoke.slot === 8 ? [7,18,19,20,27,28,30,47,49]
                      : spoke.slot === 10 ? [13] : undefined) : undefined,
                    reclipStockPortals: reclipGephPortals && spoke.slot === 8 ? [[7],[19],[20],[27],[49]] : undefined,
                    weldEdges: weldIceMouth && spoke.slot === 10 ? [[
                      [1338.01879883, 525.28100586, -15.70310116],
                      [1338.03015137, 525.29241943, -15.70437336],
                    ]] : undefined,
                    levelFloorFill: supportIceMouth && spoke.slot === 10 ? 0.035 : undefined,
                    mouthSideAllowance: widenIceMouth && spoke.slot === 10 ? 0.12 : undefined,
                    stockSeamFaces: restoreIceCollision && spoke.slot === 10 ? [iceFieldsSeal] : undefined,
                  },
                  spoke.openJunction
                    ? {
                        useRetainedGeometry: true,
                        retainStockPortals: retainPortals,
                        preserveStockShellPrecision: extractionWorld && exactShell,
                        rearFloorRelief: clearRoomSill ? 0.025 : undefined,
                        padStockPortals: padStockPortals ? [0,9,15,37] : undefined,
                        preserveStockPortalBoundaries: protectPortalBoundaries || undefined,
                        keepEnvironmentPortals: keepEnvironmentPortals || undefined,
                        mergeStockPortals: mergeStockPortals && !keepEnvironmentPortals ? [0,9,15,37] : undefined,
                        reclipStockPortals: reclipRoomPortal ? [[0,37]] : undefined,
                        reclipPlaneOffset: offsetRoomPortal ? 0.025 : undefined,
                        skyEdgeSplits: repairRoomGlass ? [[
                          [785.95941162, -27.54296684, 27.79568291],
                          [785.95971680, -23.59332848, 27.79568291],
                          [785.96105957, -25.05231094, 27.79568291],
                        ]] : undefined,
                        secondaryApron: secondary?.assembly.tunnelPoints.slice(-2).reverse(),
                        additionalAprons: wideApproach ? [{
                          points: wideApproach.assembly.tunnelPoints.slice(-2).reverse(),
                          width: wideApproach.assembly.tunnelWidth,
                          height: wideApproach.assembly.tunnelHeight,
                        }] : undefined,
                      }
                    : {},
                ]),
              );
              const mode = !spoke.openJunction
                ? '--junction-open-entrance'
                : reuseGround && spoke.slot !== 10
                  ? '--junction-open-donor'
                  : '--junction-open-mouths';
              args.push(mode, repair);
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
            const message = error.stderr?.trim().slice(0, 700) || error.message;
            console.log(JSON.stringify({ slot: spoke.slot, trial: i, error: message }));
            if (message.includes('Stock portal ') || message.includes('Stock visibility boundaries') || message.includes('Pad stock portal ')) break;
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
          ...(reviewed.donorEntrance ? ['donor-entrance.jms', 'donor-entrance-materials.json'] : []),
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
              ...(secondary ? { secondaryConnector: 8 } : {}),
              ...(wideApproach ? { additionalConnector: 10 } : {}),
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

async function compileStructure(context, tagDirectory, stem, logName) {
  const logPath = path.join(context.directory, logName + '.log');
  const log = await fs.open(logPath, 'wx');
  let failure;
  try {
    await runDevelopmentCommand(
      haloTool,
      ['structure', tagDirectory.replaceAll('/', '\\'), stem, 'true'],
      context,
      { cwd: context.directory, stdio: ['ignore', log.fd, log.fd] },
    );
  } catch (error) {
    failure = error;
  } finally {
    await log.close();
  }
  const output = await fs.readFile(logPath, 'utf8');
  const lines = output.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const errors = lines.filter(line => line.startsWith('### ERROR:'));
  if (failure || errors.length) {
    const witnessPath = path.join(context.directory, 'data', tagDirectory, 'models', stem + '_errors.wrl');
    const witness = await fs.stat(witnessPath).catch(() => null);
    if (witness?.isFile() && witness.size <= 2 * 1024 ** 2) {
      try {
        const diagnostics = parseHaloWrl(await fs.readFile(witnessPath, 'utf8'));
        const yellow = ([r, g, b]) => r > 0.85 && g > 0.85 && b < 0.15;
        const edges = diagnostics.segments.filter(({ color: [r, g, b] }) => r > 0.85 && g < 0.15 && b < 0.15);
        const portal = diagnostics.faces.filter(({ color }) => yellow(color));
        const orange = diagnostics.faces.filter(({ color: [r, g, b] }) => r > .85 && g >= .15 && g < .85 && b < .15);
        if (orange.length)
          errors.push('Local overlapping faces: ' + JSON.stringify(orange.slice(0, 12).map(({ a,b,c }) => [a,b,c])));
        if (edges.length)
          errors.push('Local open edges: ' + JSON.stringify(edges.slice(0, 16).map(({ start, end }) => [start, end])));
        if (portal.length)
          errors.push('Local portal faces: ' + JSON.stringify(portal.slice(0, 8).map(({ a, b, c }) => [a, b, c])));
      } catch (error) {
        errors.push('Could not read the native error geometry: ' + error.message);
      }
    }
    if (failure) throw Error([failure.message, ...lines.slice(-16), ...errors].join('\n'), { cause: failure });
  }
  return errors;
}

async function reviewEntrances() {
  await withDevelopmentWorkspace(
    'megaworld-carousel-entrance-native-review',
    async (context) => {
      const { directory } = context;
      const tags = path.join(directory, 'tags');
      const invader = (name) => path.resolve('tools/invader/invader-' + name + '.exe');
      await fs.mkdir(tags);
      await runDevelopmentCommand(invader('extract'), ['-t', tags, world], context, {
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      const query = (mode, field, tag) =>
        execFileSync(invader('edit'), ['-t', tags, mode, field, tag], {
          encoding: 'utf8',
          windowsHide: true,
        }).trim();
      const paths = query(
        '-G',
        'structure_bsps[*].structure_bsp',
        'levels/test/timberland/timberland.scenario',
      ).split(/\r?\n/);
      const visibility = (tag) => ({
        clusters: Number(query('-C', 'clusters', tag)),
        portals: Number(query('-C', 'cluster_portals', tag)),
      });
      const failed = [];
      for (const slot of slots) {
        const filePrefix = prefixFor(slot);
        const recipe = { ...(await read(filePrefix + 'connector-scenario.json')), filePrefix };
        const shape = combine ? 'donor-entrance' : 'entrance';
        const stock = paths[combine ? 3 : slot === 2 ? 0 : slot === 8 ? 9 : 11];
        const destination = 'levels/spark/carousel_native_review_' + slot;
        const liningFallback =
          recipe.assembly.tunnelShaderPath.replaceAll('\\', '/').toLowerCase() + '.shader_environment';
        const stage = combine ? 'stage-12' : slot === 8 ? 'stage-15' : slot === 10 ? 'stage-16' : null;
        let origin;
        if (localFrame && stage) {
          const { bspAssembly } = await read(path.join(replay, stage, 'compiled.gsproject'));
          assert.equal(bspAssembly.yawDegrees, 0);
          origin = bspAssembly.translation.map(Math.round);
          if (combine) origin[2] += 55;
        }
        try {
          const shapes = await stageBoardingMaterials(recipe, [shape], tags, directory, false, {
            connector: paths[slot],
            destination,
            liningFallback,
            origin,
          });
          const source = path.join(directory, 'data', destination, 'models', shape + '.jms');
          await fs.mkdir(path.dirname(source), { recursive: true });
          const jms = shapes.get(shape);
          const input = gephyrophobiaPortals ? jms.replace(/^\+exactportal$/m, '+portal') : jms;
          if (gephyrophobiaPortals) assert.notEqual(input, jms, 'Missing preserved native portal cut');
          await fs.writeFile(source, input, { flag: 'wx' });
          const nativeErrors = await compileStructure(context, destination, shape, 'entrance_' + slot);
          const before = visibility(stock);
          const after = visibility(destination + '/' + shape + '.scenario_structure_bsp');
          console.log(
            JSON.stringify({
              slot,
              shape,
              origin,
              stockVisibility: before,
              nativeVisibility: after,
              errors: nativeErrors,
            }),
          );
          assert.deepEqual(nativeErrors, [], 'Native compiler reported structure errors');
          assert.ok(
            after.clusters > 0 && (!before.portals || after.portals > 0),
            'Native compiler discarded the region visibility partitions',
          );
        } catch (error) {
          console.error(JSON.stringify({ slot, shape, error: error.message }));
          failed.push(slot);
        }
      }
      assert.deepEqual(failed, [], 'Carousel entrances failed native visibility review');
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
        const product = roomBake ? 'donor-entrance' : iceEntranceBake ? 'entrance' : 'connector';
        const nativeSlot = roomBake ? 3 : iceEntranceBake ? 11 : slot;
        const stem = roomBake ? 'carousel_raised_room' : iceEntranceBake ? 'ice_fields_entrance' : 'carousel_approach_' + slot;
        const diagram = path.join(directory, 'data', sub, 'models', stem + '.jms');
        const bsp = sub + '/' + stem + '.scenario_structure_bsp';
        const copies = [];
        let origin;
        let input;
        if (roomBake || iceEntranceBake) {
          if (iceEntranceBake) {
            origin = [1334, 527, -16];
          } else {
            const { bspAssembly } = await read(path.join(replay, 'stage-12', 'compiled.gsproject'));
            assert.equal(bspAssembly.yawDegrees, 0);
            origin = bspAssembly.translation.map(Math.round);
            origin[2] += 55;
          }
          const staged = await stageBoardingMaterials(
            { ...recipe, filePrefix: prefix },
            [product],
            tags,
            directory,
            false,
            {
              connector: paths[roomBake ? 2 : slot],
              destination: sub,
              origin,
              shaderInputs: copies,
              repairIceGround: iceEntranceBake,
              liningFallback:
                recipe.assembly.tunnelShaderPath.replaceAll('\\', '/').toLowerCase() + '.shader_environment',
            },
          );
          input = staged.get(product);
        } else {
          const materials = JSON.parse(await checked('connector-materials.json'));
          const jms = (await checked('connector.jms')).split(/\r?\n/);
          const old = paths[slot];
          const render = tool(['-G', 'lightmaps[*].materials[*].shader'], old).split(/\r?\n/);
          const collision = tool(['-G', 'collision_materials[*].shader'], old).split(/\r?\n/);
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
          input = jms.join('\n');
        }
        await fs.mkdir(path.dirname(diagram), { recursive: true });
        await fs.writeFile(diagram, input, { flag: 'wx' });
        const structureErrors = await compileStructure(context, sub, stem, stem);
        assert.deepEqual(structureErrors, [], 'Native compiler reported structure errors before the bake');
        const bspFile = path.join(tags, bsp);
        if (roomBake) {
          assert.equal(tool(['-C', 'clusters'], bsp), tool(['-C', 'clusters'], paths[3]));
          assert.equal(tool(['-C', 'cluster_portals'], bsp), tool(['-C', 'cluster_portals'], paths[3]));
          const sky = tool(['-G', 'clusters[0].sky'], paths[3]);
          tool(['-S', 'clusters[0].sky', sky], bsp);
        }
        const before = sha(await fs.readFile(bspFile));
        const bake = sub + '/carousel_bake_' + (roomBake || iceEntranceBake ? stem : slot);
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
            'structure_bsps[' + nativeSlot + '].structure_bsp',
            bsp,
            '-O',
            bake.replaceAll('/', '\\') + '.scenario',
          ],
          main,
        );
        assert.ok((await fs.stat(view)).size > 64);
        const alias = roomBake || iceEntranceBake ? null : copies.find((row) => !row.collision).tag;
        const aliasFile = alias ? path.join(tags, alias) : null;
        const originalShader = aliasFile ? await fs.readFile(aliasFile) : null;
        try {
          if (alias && Number(tool(['-G', 'power'], alias)) === 0)
            tool(['-S', 'power', '1', '-S', 'color_of_emitted_light', '1,1,1'], alias);
          await runDevelopmentCommand(
            haloTool,
            ['lightmaps', bake.replaceAll('/', '\\'), stem, '0', '0.1'],
            context,
            { cwd: directory },
          );
        } finally {
          if (aliasFile) await fs.writeFile(aliasFile, originalShader);
        }
        const bytes = await fs.readFile(bspFile);
        if (sha(bytes) === before) {
          const name = path.basename(bake) + '_' + stem + '_lightmaps_errors.wrl';
          const geometry = path.join(directory, name);
          const witness = await fs.stat(geometry).catch(() => null);
          const faces = witness?.isFile() && witness.size <= 2 * 1024 ** 2
            ? parseHaloWrl(await fs.readFile(geometry, 'utf8')).faces
              .filter(({ color: [r, g, b] }) => r < 0.15 && g < 0.15 && b > 0.85)
              .slice(0, 12).map(({ a,b,c }) => [a,b,c])
            : [];
          throw Error('Halo Tool did not bake ' + stem +
            (faces.length ? '. Local radiosity triangles: ' + JSON.stringify(faces) : '. See the native lightmaps output.'));
        }
        const bitmap = tool(['-G', 'lightmaps_bitmap'], bsp).replaceAll('\\', '/');
        assert.equal(bitmap, sub + '/' + stem + '.bitmap');
        const receipt = {
          slot: nativeSlot,
          bsp,
          bitmap,
          shaders: copies,
          ...(origin ? { origin } : {}),
          sourceCacheSha256: recipe.sourceCacheSha256,
          nativeSha256: sha(bytes),
          bitmapSha256: sha(await fs.readFile(path.join(tags, bitmap))),
        };
        await fs.copyFile(bspFile, prefix + product + '.scenario_structure_bsp', 1);
        await fs.copyFile(path.join(tags, bitmap), prefix + product + '.bitmap', 1);
        await fs.writeFile(prefix + product + '-native.json', JSON.stringify(receipt, null, 2) + '\n', {
          flag: 'wx',
        });
        console.log(JSON.stringify(receipt));
      }
    },
    { reservationBytes: 2 * 1024 ** 3 },
  );
}
