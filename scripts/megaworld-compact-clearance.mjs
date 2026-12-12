import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {withDevelopmentWorkspace} from './native-qa-storage.mjs';
import {compiledScenario, repairPassengerHoldLoops, repairTimberlinePilotIdle, gradeTimberlineIceFieldsMouth} from './megaworld-boarding-structure.mjs';

// Replay the reviewed repairs on the exact compact cache. These are compiled
// cache offsets, so each repair is tied to its reviewed input.
const args = process.argv.slice(2);
const option = args[0]?.startsWith('--') ? args.shift() : 'compact';
const recipes = {
  compact: { parentSha256: '867b8ec7acdc23a07752a59cec4594e3d824377e76fdd01ac684eef2001b2fa2',
    fileName: 'megaworld_19_compact_clearance.map' },
  '--extraction-skyline': { parentSha256: '3696f24d651f8222d1f92a023bd6221944198e28ed7dda13f1cb40bfd3ef72c2',
    modeSha256: '9bb31c0566f1102bf8d0f593dce000fe9ced8da2c7bdf7104d0cf65c5bc54065',
    fileName: 'megaworld_19_extraction_clearance.map' },
  '--sidewinder-beacons': { parentSha256: '960b88fe1dd9157d72c9db2820edb2cb338fbd062f6e14df5fb6bfa59801d7d3',
    modeSha256: '39296289d3a03d2af7a7374baee9b8c8b2756499eb987493dc777bee1a78b470',
    fileName: 'megaworld_19_extraction_sidewinder.map' },
  '--passenger-hold': { parentSha256: 'a84abc6ed472048c893913fead34ec0a5ca4ac356a66ec83d75a3d380b363c0b',
    modeSha256: '76d150c63bf3f9dffb14bb72245745c3dd807b58f4fe1ff3c7ef7c9bb318a963',
    fileName: 'megaworld_19_extraction_passenger_hold.map', passengerHold: true },
  '--extraction-connected': { parentSha256: '8403b6bbb91d4f1bc5d57304153ad07246c609021fc79f442304cfd64786b3a9',
    modeSha256: 'ba1bdf493971c4b7769c6796f8d368b0c31de366dddcad9b402060e9f46ade3e',
    fileName: 'megaworld_19_extraction_connected.map', passengerHold: true },
  '--extraction-landings': { parentSha256: 'dbb5930c51f3cefba54cc7435e1bef143ada917d41b5f46ea7694d2db28dbc17',
    modeSha256: '13fd2d334ec0026ce5f7a638f39e65f8ad3be8106f94c41a432886b8ed7b771d',
    fileName: 'megaworld_19_extraction_landings.map' },
  '--patrol-passenger-hold': { parentSha256: 'da29fc89a9926bcf1fa9fbbc7ecea3ba4fc2bf0ec463a07c66151348d96f5a4c',
    modeSha256: 'c69e452aff9f8588b4a164696efdb7c899f51eac04478bdc4ba830c9b3df00b7',
    fileName: 'megaworld_19_patrol_passenger_hold.map', passengerHold: true },
  '--timberline-ice-fields-grade': {
    parentSha256: '0b07627da1f58c074f68dc7ed90ff1cfb15175e417362d8ca91a311b19ee288c',
    modeSha256: '0e360646f64d0741db2d11eed55abf223a6a95fb838adf67d69b9ca517d8a420',
    fileName: 'megaworld_ice_fields_corridor_trial.map',
  },
  '--timberline-airlift': { parentSha256: '2c4e91df29b11855bc7212a62410e69a431cf9d3410f92f29a3e27cf48725ec9',
    modeSha256: '104df2e1057b1628b0fc91b0360469ac08a65a68391a1eeb1a1dcf735e870ade',
    fileName: 'megaworld_19_playtest.map' },
  '--spirit-handoff': { parentSha256: 'c9081b585afca192f9d7681548586c156bcd5c6df21446e52275ecfa45bdb822',
    modeSha256: '5a17b1295052a3852cf7abd023fc3b9edced7edacfbdf200e5ed67f9a20c1a9f',
    fileName: 'megaworld_19_spirit_handoff.map', spiritTransit: [1329.8, 560.741, 0.5] },
  '--ice-fields-return': { parentSha256: 'cc0ca28d0c6218052618da8a1251fff30db24857442f4aa59c459277eb8bf416',
    modeSha256: '0e1f95372b8b24796b66b7056337274b5a61551913d31f560f9745f87eb2f8c3',
    fileName: 'megaworld_19_extraction_ice_fields_return.map' },
};
recipes['--timberline-pilot'] = recipes['--timberline-airlift'];
recipes['--spirit-handoff-west'] = {
  ...recipes['--spirit-handoff'],
  fileName: 'megaworld_19_spirit_handoff_west.map',
  spiritTransit: [1327.6, 558.1, 0.5],
};
recipes['--spirit-handoff-south-pad'] = {
  ...recipes['--spirit-handoff-west'],
  fileName: 'megaworld_19_spirit_handoff_south_pad.map',
  spiritPadY: 575.4,
};
recipes['--spirit-departure-boulder'] = {
  parentSha256: 'f5dd39a9ad175fb14e56c6ef44fb0b6a6a137f6502627c92c1050b8feeecf938',
  modeSha256: 'f10f05bd18c258b567197a9c32d8ccb20cd09cab9113fa9f483ee81ce92e8ae3',
  fileName: 'megaworld_19_spirit_departure_boulder.map',
};
const timberlinePilotOnly = option === '--timberline-pilot';
const timberline = option === '--timberline-airlift' || timberlinePilotOnly;
const gradeIceFields = option === '--timberline-ice-fields-grade';
const reviewReturn = option === '--ice-fields-return' || option === '--timberline-airlift';
const groundTerminals = option === '--timberline-extraction-terminals';
const alignExtractionGuidance = option === '--timberline-extraction-guidance';
const isolateTimberlineInsertion = option === '--timberline-extraction-insertion';
recipes['--timberline-extraction-terminals'] = {
  ...recipes['--timberline-ice-fields-grade'],
  fileName: 'megaworld_19_extraction_terminals.map',
};
recipes['--timberline-extraction-guidance'] = {
  parentSha256:'429165fa985c2b1dc485a5f089a9e0062e56a62668358961942f93767ab8eb93',
  modeSha256:'7dbffcc7c048b615889e74b74865f1637da85980b54e42096884779d4cd9fd82',
  fileName:'megaworld_19_extraction_guidance.map',
};
recipes['--timberline-extraction-insertion'] = {
  parentSha256:'5b08b14d35d9bd8214c6bdef8a8691a73e8066f14ff0cccb5b08efc8a7bfc925',
  modeSha256:'492521c5bddc5dd1c908cdfe0fcdca8d9e40f12c3d8662a27e00230e65c7a8bf',
  fileName:'megaworld_19_extraction_insertion.map',
};
assert.ok(Object.hasOwn(recipes,option) && args.length === (reviewReturn || gradeIceFields || groundTerminals ? 3 : 2),
  'Pass a supported repair option, its reviewed input map and an existing private handoff folder.');
const {parentSha256, modeSha256, fileName, passengerHold, spiritTransit, spiritPadY} = recipes[option];
const [parentPath, destination, floorReader] = args.map(value => path.resolve(value));
const readFloors = (...params) => JSON.parse(execFileSync(floorReader, params, {
  windowsHide: true, encoding: 'utf8'
}));
assert.ok((await fs.stat(destination)).isDirectory());
const ladderControlSha256 = 'dd1c47f7dee5cad8ec07c45339135fc85ef508ab498b2767d55dab0b575b5921';
const infinityControlSha256 = '420ecde69a3dac139463fddede682db5ecd9be29ad65bd591127da230d9d71e2';
const modeName = fileName.replace(/\.map$/, '.spark-mode.json');
const evidenceName = fileName.replace(/\.map$/, '-readback.json');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const invader = (tool, args) => execFileSync(path.resolve('tools/invader', tool + '.exe'), args, {
  windowsHide: true, encoding: 'utf8'
}).trim();

// Inspect compiled same-coordinate switches rather than source-name or pad proximity.
function connectedNativeSlots(bytes, pools) {
  const read = compiledScenario(bytes);
  const slotCount = read(0x5a4, 32).length;
  const volumes = read(0x360, 96);
  const routes = Array.from({length: slotCount}, () => new Set());
  for (const row of read(0x39c, 8)) {
    const [volume, from, to, marker] = [0, 2, 4, 6].map(offset => row.readUInt16LE(offset));
    assert.ok(from < slotCount && to < slotCount && from !== to && volume < volumes.length);
    const name = volumes[volume].toString('ascii', 4, 36).split('\0', 1)[0];
    assert.equal(name, 'bsp' + from + ',' + to);
    assert.equal(marker, 65535, 'Physical connections must retain native coordinates');
    routes[from].add(to);
  }
  const visited = new Set([0]);
  for (const from of visited) {
    for (const destination of routes[from]) {
      assert.ok(routes[destination].has(from), 'The native route needs a return switch');
      visited.add(destination);
    }
  }
  assert.equal(slotCount, 14);
  assert.equal(visited.size, slotCount);
  assert.equal(new Set(pools.map(pool => pool.regionId)).size, 19);
  assert.ok(pools.every(pool => visited.has(pool.bspIndex)));
  return {nativeSlots: slotCount, bidirectional: routes.reduce((sum, links) => sum + links.size, 0) / 2};
}

await withDevelopmentWorkspace('megaworld-compact-clearance', async context => {
  const parent = await fs.readFile(parentPath);
  assert.equal(hash(parent), parentSha256);
  const modeBytes = await fs.readFile(parentPath.replace(/\.map$/i, '.spark-mode.json'));
  if (modeSha256) assert.equal(hash(modeBytes),modeSha256);
  const mode = JSON.parse(modeBytes);
  assert.equal(mode.cacheSha256, parentSha256);
  assert.equal(mode.fileName, path.basename(parentPath));

  const repaired = Buffer.from(parent);
  const allowed = new Set([100, 101, 102, 103]);
  const replaceFloats = (row, start, expected, values) => {
    const original = [], position = [];
    for (let index = 0; index < values.length; index++) {
      const offset = start + index * 4;
      const value = row.readFloatLE(offset);
      assert.equal(value, Math.fround(expected[index]));
      original.push(value);
      row.writeFloatLE(values[index], offset);
      position.push(row.readFloatLE(offset));
      for (let byte = 0; byte < 4; byte++) {
        allowed.add(row.byteOffset - repaired.byteOffset + offset + byte);
      }
    }
    return {original, position};
  };
  let repairs;
  if (passengerHold) {
    assert.equal(mode.extractionPools.length, 19);
    const holds = repairPassengerHoldLoops(repaired);
    for (const {offset} of holds) { allowed.add(offset); allowed.add(offset + 1); }
    repairs = {passengerHold: holds};
    if (option === '--extraction-connected') repairs.physicalRoutes = connectedNativeSlots(repaired, mode.extractionPools);
  } else if (gradeIceFields) {
    repairs = {iceFieldsLanding: gradeTimberlineIceFieldsMouth(repaired, allowed),
      physicalRoutes: connectedNativeSlots(repaired, mode.extractionPools)};
  } else if (isolateTimberlineInsertion) {
    const index = 34;
    const volume = compiledScenario(repaired)(0x360, 96)[index];
    const floats = (row, offset, count) => Array.from({length:count}, (_, axis) => row.readFloatLE(offset + axis * 4));
    assert.equal(volume.toString('ascii', 4, 36).split('\0', 1)[0], 'extraction_pelican_zone');
    assert.deepEqual(floats(volume, 48, 6), [1, 0, 0, 0, 0, 1]);
    const bounds = replaceFloats(volume, 72, [-35, 41, -17.8, 14, 12, 7.15], [-35, 42.5, -17.8, 11.5, 10.5, 7.15]);
    const inside = (box, point, margin = 0) => point.every((coordinate, axis) =>
      coordinate > box[axis] + margin && coordinate < box[axis] + box[axis + 3] - margin);
    const onFoot = [[-20.475,47.633,-17.649],[-20.878,43.246,-17.588],[-21.09,40.976,-17.242],[-22.552,35.448,-15.408]];
    const beforeCorner = onFoot[1], afterCorner = onFoot[2];
    const alongApproach = beforeCorner.map((value, axis) => value + 0.95 * (afterCorner[axis] - value));
    const landing = [[-27.225,48.088,-16.1],[-27.061,48.271,-15.545],[-26.453,48.449,-17.17]];
    assert.ok(inside(bounds.original, alongApproach), 'The original on-foot route crosses the volume');
    assert.ok(onFoot.every(position => position[0] > bounds.position[0] + bounds.position[3]));
    assert.ok(landing.every(position => inside(bounds.position, position, 0.5)));
    repairs = {insertion: {name:'extraction_pelican_zone', index, ...bounds, onFoot, alongApproach, landing}};
  } else if (alignExtractionGuidance) {
    const read = compiledScenario(repaired);
    const controls = read(0x2ac, 64), names = read(0x204, 36), flags = read(0x4e4, 92);
    repairs = {waypoints: [
      {name:'gs_cov_deploy', control:'extraction_covenant_deploy', index:3,
        previous:[1315.55,577.25,-14.25087]},
      {name:'gs_cov_bank', control:'extraction_covenant', index:1,
        previous:[1313.17224,575.4259,-14.349381]},
    ].map(({name, control, index, previous}) => {
      const row = controls[index];
      assert.equal(names[row.readInt16LE(2)].toString('ascii', 0, 32).split('\0', 1)[0], control);
      const matches = flags.filter(flag => flag.toString('ascii', 4, 36).split('\0', 1)[0] === name);
      assert.equal(matches.length, 1, name);
      const position = [8,12,16].map(offset => row.readFloatLE(offset));
      return {name, control, index, ...replaceFloats(matches[0], 36, previous, position)};
    })};
  } else if (groundTerminals) {
    const read = compiledScenario(repaired);
    const rows = read(0x2ac, 64), names = read(0x204, 36), volumes = read(0x360, 96);
    const inside = (name, position) => {
      const row = volumes.find(row => row.toString('ascii', 4, 36).split('\0', 1)[0] === name);
      assert.ok(row, name);
      const xyz = offset => [0,4,8].map(axis => row.readFloatLE(offset + axis));
      const forward = xyz(48), up = xyz(60), origin = xyz(72), length = xyz(84);
      const side = forward.map((_, i) => up[(i+1)%3]*forward[(i+2)%3] - up[(i+2)%3]*forward[(i+1)%3]);
      return [forward,side,up].every((axis,i) => {
        const local = axis.reduce((sum,value,j) => sum + value*(position[j]-origin[j]),0);
        return local > 0 && local < length[i];
      });
    };
    const gear = [1318.8, 577.12, -14.245];
    const points = [1318.45, 1318.65, 1318.85, 1319.05, 1319.25, 1319.45]
      .flatMap(x => [576.35, 576.55, 576.75, 576.95, 577.35, 577.55, 577.75, 577.95]
        .map(y => [x,y,-14.245]))
      .filter(([x,y]) => Math.hypot(x-gear[0],y-gear[1]) >= 0.65 &&
        Math.hypot(x-1318.55,y-575.6) >= 0.65);
    const review = readFloors('--extraction-controls', parentPath, 'extraction_covenant=' + gear.join(','),
      ...points.map(position => 'extraction_squad_02=' + position.join(',')));
    assert.equal(review.sha256, parentSha256);
    const find = name => review.controls.find(row => row.name === name);
    const supported = (row, bsp) => row && row.bsps.length === 1 && row.bsps[0] === bsp &&
      row.footSamples > 0 && row.supportedSamples === row.footSamples && row.minClearance !== null;
    const upper = row => supported(row, 11) && row.ground.some(ground => Math.abs(ground.z + 14.35038) <= 0.02) &&
      row.maxClearance - row.minClearance <= 0.025;
    const gearSurvey = review.controls.find(row => row.name === 'extraction_covenant' && upper(row));
    const squadSurvey = review.controls.find(row => row.name === 'extraction_squad_02' &&
      upper(row) && inside('extraction_covenant_hub', row.position));
    assert.ok(gearSurvey && squadSurvey, 'The two Covenant terminals need separate surveyed upper-hub footprints');
    assert.equal(rows.length, 12);
    assert.equal(find('extraction_covenant').ground.length, 0);
    assert.ok(find('extraction_squad_02').maxClearance >= 1.2);
    repairs = {terminals: [
      {name:'extraction_covenant', index:1, bsp:11, mask:2048, volume:'extraction_covenant_hub', survey:gearSurvey},
      {name:'extraction_pelican_activate', index:8, bsp:0, mask:0, volume:'extraction_pelican_zone'},
      {name:'extraction_spirit_activate', index:9, bsp:11, mask:0, volume:'extraction_spirit_zone'},
      {name:'extraction_squad_02', index:11, bsp:11, mask:2048, volume:'extraction_covenant_hub', survey:squadSurvey},
    ].map(({name, index, bsp, mask, volume, survey = find(name)}) => {
      const original = find(name), row = rows[index];
      assert.equal(names[row.readInt16LE(2)].toString('ascii', 0, 32).split('\0', 1)[0], name);
      assert.equal(original.index, index);
      assert.equal(row.readUInt16LE(32), mask);
      assert.ok(supported(survey, bsp) && (index === 1 || index === 11 || original.minClearance >= 0.2));
      const position = [...survey.position];
      position[2] -= survey.minClearance;
      assert.ok(inside(volume, position), name);
      const placement = replaceFloats(row, 8, original.position, position);
      if (index === 1) replaceFloats(row, 20, [original.rotation[0]], [Math.PI]);
      return {name, index, bsp, volume, oldClearance:[original.minClearance, original.maxClearance],
        ...placement};
    })};
  } else if (reviewReturn) {
    const name = 'bsp11,10';
    const review = readFloors('--suggest-native-switch-floor', parentPath, name);
    assert.equal(review.cacheSha256, parentSha256);
    assert.equal(review.floor.switch, name);
    assert.ok(review.floor.withinNativeFloorTolerance);
    const rows = compiledScenario(repaired)(0x360, 96);
    const matching = rows.filter(row => row.toString('ascii', 4, 36).split('\0', 1)[0] === name);
    assert.equal(matching.length, 1, name);
    const [volume] = matching;
    assert.equal(volume.readUInt16LE(0), 1, name);
    const {previous, suggestion} = review;
    const [x,y,z] = suggestion.corner.map(Math.fround);
    const [length, width] = suggestion.dimensions.map(Math.fround);
    for (const [key,offset] of [['forward',48],['up',60],['corner',72],['dimensions',84]]) {
      assert.deepEqual(previous[key].map(Math.fround), [0,4,8].map(at => volume.readFloatLE(offset+at)));
    }
    assert.deepEqual(suggestion.forward, previous.forward);
    assert.deepEqual(suggestion.up, previous.up);
    assert.equal(z, volume.readFloatLE(80));
    assert.ok(length >= 0.65 - 0.001 && length <= volume.readFloatLE(84));
    assert.equal(Math.fround(suggestion.dimensions[2]), volume.readFloatLE(92));
    assert.ok(width >= 1.4 - 0.001 && width <= volume.readFloatLE(88));
    assert.ok(Math.hypot(x - volume.readFloatLE(72), y - volume.readFloatLE(76)) <= 1.501);
    for (const [offset, value] of [[72,x],[76,y],[84,length],[88,width]]) {
      volume.writeFloatLE(value, offset);
      for (let byte = 0; byte < 4; byte++) allowed.add(volume.byteOffset - repaired.byteOffset + offset + byte);
    }
    repairs = {landings:[{name, corner:[x,y], length, width}], physicalRoutes:connectedNativeSlots(repaired, mode.extractionPools)};
  } else if (timberlinePilotOnly) {
    repairs = {physicalRoutes:connectedNativeSlots(repaired, mode.extractionPools)};
  } else if (option === '--extraction-landings') {
    const landings = JSON.parse(await fs.readFile(new URL('../docs/fixtures/megaworld-extraction-switch-landings.json', import.meta.url)));
    const rows = compiledScenario(repaired)(0x360, 96);
    for (const {name, corner, width} of landings) {
      const matching = rows.filter(row => row.toString('ascii', 4, 36).split('\0', 1)[0] === name);
      assert.equal(matching.length, 1, name);
      const [volume] = matching;
      assert.equal(volume.readUInt16LE(0), 1, name);
      assert.ok(Number.isFinite(width) && width >= 1.4 - 0.001 && width <= volume.readFloatLE(88), name);
      assert.equal(corner.length, 2, name);
      assert.ok(corner.every((value, axis) => Math.abs(value - volume.readFloatLE(72 + axis * 4)) <= 0.9), name);
      for (const [offset, value] of [[72,corner[0]],[76,corner[1]],[88,width]]) {
        volume.writeFloatLE(value, offset);
        for (let byte = 0; byte < 4; byte++) allowed.add(volume.byteOffset - repaired.byteOffset + offset + byte);
      }
    }
    repairs = {landings, physicalRoutes: connectedNativeSlots(repaired, mode.extractionPools)};
  } else if (option === '--spirit-departure-boulder') {
    const read = compiledScenario(repaired);
    const sceneryRow = 820;
    const row = read(0x210, 72)[sceneryRow];
    const paletteIndex = row.readUInt16LE(0);
    assert.equal(paletteIndex, 111);
    const palette = read(0x21c, 48)[paletteIndex];
    assert.equal(palette.toString('ascii', 0, 4), 'necs');
    assert.equal(palette.readUInt32LE(12), 0xe5850411);
    assert.equal(row.readUInt16LE(32), 1 << 11);

    const origin = [1330.032470703125, 554.96533203125, -15.253643989562988];
    // Preserve floor-relative height on the surveyed east shoulder of BSP 11.
    const oldGround = -15.264960289001465;
    const newGround = -14.868205070495605;
    const placement = replaceFloats(row, 8, origin, [1337, 551, newGround + origin[2] - oldGround]);
    repairs = {spirit: {departureBoulder: {sceneryRow, bsp: 11, oldGround, newGround,
      tagPath: 'gsbsp_3a6bc6b4_1/levels/test/icefields/scenery/mp_boulder_snow_large_00/mp_boulder_snow_large_00',
      runtimeContactOwner: 'e6800411', contactTicks: [14070, 14280], ...placement}}};
  } else if (spiritTransit) {
    const read = compiledScenario(repaired);
    const controls = read(0x2ac, 64);
    const gear = controls[1];
    const deploy = controls[3];
    const names = read(0x204, 36);
    const name = row => row.toString('ascii', 0, 32).split('\0', 1)[0];
    assert.equal(name(names[gear.readInt16LE(2)]), 'extraction_covenant');
    assert.equal(name(names[deploy.readInt16LE(2)]), 'extraction_covenant_deploy');

    // Use the surveyed upper east walkway for Gear and both northern starts.
    const gearPosition = replaceFloats(gear, 8, [1316.05, 576.25, -15.55087, 6.2831853],
      [1318.8, 577.12, -14.245, Math.PI]);
    const starts = read(0x354, 52);
    const northStarts = [
      {index: 1186, old: [1314.543823, 579.594055], next: [1318.59, 578.55]},
      {index: 1187, old: [1317.374756, 579.580139], next: [1318.59, 577.95]}
    ].map(({index, old, next}) => {
      assert.equal(starts[index].readInt16LE(16), 1);
      return {index, ...replaceFloats(starts[index], 0, [...old, -14.349381, -Math.PI / 2],
        [...next, -14.349381, -Math.PI / 2])};
    });

    const homeList = read(0x438, 96)[8];
    assert.equal(name(homeList), 'pt_spirit_home');
    const homeOffset = homeList.byteOffset - repaired.byteOffset;
    const points = read(60, 20, homeOffset);
    const commands = read(48, 32, homeOffset);
    assert.equal(commands.length, 10);
    assert.deepEqual(commands.slice(0, 3).map(row => [row.readUInt16LE(0), row.readInt16LE(2), row.readInt16LE(12)]),
      [[26, 0, -1], [1, 1, 0], [1, 1, 1]]);
    assert.deepEqual([commands[9].readUInt16LE(0), commands[9].readInt16LE(2)], [19, 2]);

    // Climb over the measured pickup pose before crossing the tree line.
    const departure = replaceFloats(points[0], 0, [1337.29, 546.03, -6.25], [1330.65, 558.5, 0.5]);
    // Keep the first transit point at climb altitude.
    const clearance = replaceFloats(points[1], 0, [1329.8, 560.741, -4.8], spiritTransit);
    const radius = replaceFloats(commands[0], 4, [3.4], [2.0]);
    const home = {departure, clearance, radius};
    if (spiritPadY !== undefined) {
      // Start the descent earlier and aim for the southern half of the existing pad.
      home.approach = replaceFloats(points[5], 4, [577.8], [spiritPadY - 0.4]);
      home.touchdown = replaceFloats(points[3], 4, [578.2], [spiritPadY]);
      home.facing = replaceFloats(points[4], 4, [578], [spiritPadY - 0.2]);
    }
    repairs = {spirit: {gearPosition, northStarts, home}};
  } else if (option === '--sidewinder-beacons') {
    assert.equal(mode.extractionPools.length, 19);
    const beacons = [
      {sceneryRow: 204, offset: 214978768, x: 62.76325225830078, y: 36.95824432373047,
        z: -17.06389808654785, ledgeZ: -16.994626998901367, stockHeight: 0.01124},
      {sceneryRow: 205, offset: 214978840, x: 64.96373748779297, y: 35.96476364135742,
        z: -17.06414222717285, ledgeZ: -17.127853393554688, stockHeight: 0.01100}
    ];
    const placements = beacons.map(({sceneryRow, offset, x, y, z, ledgeZ, stockHeight}) => {
      const row = repaired.subarray(offset, offset + 72);
      assert.equal(row.readUInt16LE(0), 26);
      assert.equal(row.readUInt16LE(32), 1);
      assert.deepEqual([8, 12, 16].map(at => row.readFloatLE(at)), [x, y, z]);
      const position = [x, 44, Math.fround(ledgeZ + stockHeight)];
      row.writeFloatLE(position[1], 12);
      row.writeFloatLE(position[2], 16);
      for (let byte = 12; byte < 20; byte++) allowed.add(offset + byte);
      return {sceneryRow, bsp: 0, original: [x, y, z], position, ledgeZ};
    });
    repairs = {sidewinder: {beacons: placements, previousRoadControlSha256:
      '50360513211fb192bb3bcd8c0c326e0e002a6ea3f45c2eb8b79f6e7d25431711'}};
  } else if (option === '--extraction-skyline') {
    assert.equal(mode.extractionPools.length, 19);
    const boulderControlSha256 = '9c6c1ddf8326a2fdb0dfc8944ccdb4a73d8e77dee04032a7df3c6516e5411b6a';
    const offset = 215018872;
    const row = repaired.subarray(offset, offset + 72);
    const original = [1330.8948974609375, 526.3509521484375, -15.534565925598145];
    const oldGround = -15.545624732971191, newGround = -15.569647789001465;
    // Transfer the reviewed two-unit lateral move and keep the skyline floor-relative height.
    const position = [1329.480712890625, 527.7651977539062, Math.fround(newGround + original[2] - oldGround)];
    assert.equal(row.readUInt16LE(0), 117);
    assert.equal(row.readUInt16LE(32), 1 << 11);
    for (const [axis, value] of position.entries()) {
      const at = 8 + axis * 4;
      assert.equal(row.readFloatLE(at), original[axis]);
      row.writeFloatLE(value, at);
      for (let byte = 0; byte < 4; byte++) allowed.add(offset + at + byte);
    }
    repairs = {boulderControlSha256, iceFields: {bsp: 11, sceneryRow: 761, original, position, oldGround, newGround}};
  } else {
    const ladderSurfaces = [{surface: 5587, offset: 33133108}, {surface: 5588, offset: 33133120}];
    for (const {offset} of ladderSurfaces) {
      assert.equal(repaired[offset], 0);
      repaired[offset] = 4;
    }
    const pineOffset = 186791772;
    const pine = repaired.subarray(pineOffset, pineOffset + 72);
    const expectedPine = '0900ffff00000000933d5fc1d3b28e41b1c3a7c100000000000000000000000001100000000000000000000000000000000000000000000000000000000000000000000000000000';
    assert.equal(pine.toString('hex'), expectedPine);
    pine.writeUInt16LE(65535, 0);
    pine.writeUInt16LE(1, 4);
    for (const {offset} of ladderSurfaces) allowed.add(offset);
    for (const offset of [pineOffset, pineOffset + 1, pineOffset + 4]) allowed.add(offset);
    repairs = {
      ladderControlSha256, infinityControlSha256, iceFields: {bsp: 11, ladderSurfaces, flags: 4},
      infinity: {sceneryRow: 48, position: [-13.952533, 17.837317, -20.970552], mask: 4097, disabled: true}
    };
  }

  if (timberline) {
    const pilot = repairTimberlinePilotIdle(repaired);
    allowed.add(pilot.offset);
    allowed.add(pilot.offset + 1);
    repairs.pelicanPilot = pilot;
  }
  const staged = path.join(context.directory, fileName);
  await fs.writeFile(staged, repaired);
  invader('invader-crc', ['-f', staged]);
  const sealed = await fs.readFile(staged);
  assert.equal(sealed.length, parent.length);
  const differences = [];
  for (let offset = 0; offset < sealed.length; offset++) {
    if (sealed[offset] !== parent[offset]) differences.push(offset);
  }
  assert.ok(differences.every(offset => allowed.has(offset)));
  assert.deepEqual(sealed.subarray(104), repaired.subarray(104));
  const native = Object.fromEntries(['crc32_mismatched','is_protected','stub_count'].map(field =>
    [field, invader('invader-info', ['-T',field,staged])]));
  assert.ok(Object.values(native).every(value => value === '0' || value === 'false'), JSON.stringify(native));

  if (timberline) {
    const tag = 'characters/marine/marine.model_animations';
    const tagDirectory = path.join(context.directory, 'pilot-readback');
    await fs.mkdir(tagDirectory);
    const linux = file => '/mnt/' + file[0].toLowerCase() + file.slice(2).replaceAll('\\', '/');
    const run = (tool, args) => execFileSync('wsl.exe', ['--exec',
      linux(path.resolve('tools/invader-mcc-placement', tool)), ...args],
      {windowsHide:true, encoding:'utf8'}).trim();
    run('invader-extract', ['-t',linux(tagDirectory),'-s',tag,linux(staged)]);
    const read = field => run('invader-edit',['-t',linux(tagDirectory),'-G',field,tag]);
    const seats = read('units[*].label').split(/\r?\n/);
    assert.equal(seats.filter(label => label === 'P-driver').length, 1);
    assert.equal(Number(read('units['+seats.indexOf('P-driver')+'].weapons[0].animations[0].animation')),
      repairs.pelicanPilot.animation);
  }
  const mapSha256 = hash(sealed);
  if (alignExtractionGuidance) {
    const read = compiledScenario(sealed);
    const flags = read(0x4e4, 92), controls = read(0x2ac, 64);
    for (const waypoint of repairs.waypoints) {
      const flag = flags.find(flag => flag.toString('ascii', 4, 36).split('\0', 1)[0] === waypoint.name);
      assert.deepEqual([36,40,44].map(offset => flag.readFloatLE(offset)),
        [8,12,16].map(offset => controls[waypoint.index].readFloatLE(offset)));
    }
  }
  if (groundTerminals) {
    const review = readFloors('--extraction-controls', staged);
    assert.equal(review.sha256, mapSha256);
    for (const row of repairs.terminals) {
      const measured = review.controls.find(control => control.name === row.name);
      assert.deepEqual(measured.position, row.position);
      assert.deepEqual(measured.bsps, [row.bsp]);
      assert.equal(measured.supportedSamples, measured.footSamples);
      assert.ok(Math.abs(measured.minClearance) <= 0.002 && measured.maxClearance <= 0.04, row.name);
      row.verifiedClearance = [measured.minClearance, measured.maxClearance];
    }
  }
  if (reviewReturn || gradeIceFields) {
    const review = readFloors('--review-native-switch-floors', staged);
    assert.equal(review.cacheSha256, mapSha256);
    assert.equal(review.landings.length, 2 * repairs.physicalRoutes.bidirectional);
    assert.ok(review.landings.every(row => row.withinNativeFloorTolerance), JSON.stringify(review.landings.filter(row => !row.withinNativeFloorTolerance)));
    repairs.checkedLandingDirections = review.landings.length;
  }
  const receipt = JSON.stringify({...mode,fileName,cacheSha256:mapSha256},null,2) + '\n';
  const readback = {
    mapSha256, receiptSha256:hash(receipt), parentSha256, ...repairs,
    changedByteOffsets:differences, native
  };
  const briefingName = fileName.replace(/\.map$/, '.txt');
  const briefing = isolateTimberlineInsertion && await fs.readFile(parentPath.replace(/\.map$/i, '.txt'));
  if (briefing) assert.equal(briefing.toString('utf8'), 'Clear the guards at Resupply.\n');
  for (const name of [fileName,modeName,evidenceName,...(briefing ? [briefingName] : [])]) {
    await assert.rejects(fs.lstat(path.join(destination, name)), {code:'ENOENT'});
  }
  await fs.copyFile(staged, path.join(destination,fileName), constants.COPYFILE_EXCL);
  await fs.writeFile(path.join(destination,modeName),receipt,{flag:'wx'});
  await fs.writeFile(path.join(destination,evidenceName),JSON.stringify(readback,null,2)+'\n',{flag:'wx'});
  if (briefing) await fs.writeFile(path.join(destination,briefingName),briefing,{flag:'wx'});
  console.log(JSON.stringify(readback,null,2));
}, {reservationBytes:512 * 1024 ** 2});

