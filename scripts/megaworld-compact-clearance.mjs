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
const saferHubFacing = option === '--megaworld-19-integrated-facing';
const shelteredCourt = option === '--megaworld-19-integrated-court';
const integrated = option === '--megaworld-19-integrated' || saferHubFacing || shelteredCourt;
const recipes = {
  '--megaworld-19-integrated': {
    parentSha256: '0f9b339ab8acc64e5754bde93e7d0d7de9e5c9d0e4bf37089e478078b13751f6',
    modeSha256: '83d8a58cf3aaa7c2af29a95dce276938e525e8731ffeaa7fef11dd976ad1e7fa',
    fileName: 'megaworld_19_integrated.map',
  },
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
// Two-player lane test only. No mode, pilot, BSP or release changes.
const islandDriver = option === '--island-driver';
recipes['--island-driver'] = {
  parentSha256:'2b03f012c630bd6ab2070fdd56122ac7acdb1d4a0e0cd8428cf23fba62ba8ee1',
  fileName:'megaworld_death_island_driver.map',
};
const spiritRepeat = option === '--spirit-repeat';
recipes['--spirit-repeat'] = {
  parentSha256:'bc16a94da6867f17adb3acd9ffe95d288479ab8941dade533035ed95bd3294f8',
  modeSha256:'eaafcc2a807edf623e89500b76c965cb4f737adef9ed07ae828c2aa94da2a4c6',
  fileName:'megaworld_19_extraction_repeat.map',
};
const spiritRecall = option === '--spirit-recall';
recipes['--spirit-recall'] = {
  parentSha256:'9ac3ef899ee07b157938fee8974651534e37de0ca3d08bf8760f6438ce04b05a',
  modeSha256:'68c2922fe676ed6d26275e9c8565df3cf0db86b1461725e54953a0694139e5aa',
  fileName:'megaworld_19_extraction_recall.map',
};
// Private traversal control only. Keep both authored faction hubs, squad
// scripts and all starts intact. The Elite graph has no W-driver entry.
const iceExit = option === '--ice-fields-exit';
recipes['--ice-fields-exit'] = {
  parentSha256:'02bf85684b7bcc0271815e5c97c168a5883d9e0f0442d8bdbb3954c745643cb7',
  modeSha256:'722273a7fcaaf582fe673f307695e6f6a40319bb1f3c223a79826bb27d06136a',
  fileName:'megaworld_ice_fields_exit.map',
};
const iceDriver = option === '--ice-fields-driver';
recipes['--ice-fields-driver'] = {
  parentSha256:'8d05c864a9222729316c155e1649341ee1bb68f486a40074d56bd1d372cbe0c2',
  modeSha256:'a8468cd020120ac8f72626b356f458ebf82d62e74c060d44e8178dc415a6404a',
  fileName:'megaworld_ice_fields_driver.map',
};
const timberlinePilotOnly = option === '--timberline-pilot';
const timberline = option === '--timberline-airlift' || timberlinePilotOnly;
const extractionSharedFloor = option === '--extraction-shared-floor';
const gradeIceFields = extractionSharedFloor || option === '--timberline-ice-fields-grade';
recipes['--extraction-shared-floor'] = {
  parentSha256: 'bc16a94da6867f17adb3acd9ffe95d288479ab8941dade533035ed95bd3294f8',
  modeSha256: 'eaafcc2a807edf623e89500b76c965cb4f737adef9ed07ae828c2aa94da2a4c6',
  fileName: 'megaworld_19_extraction_shared_floor.map',
};
const reviewReturn = option === '--ice-fields-return' || option === '--timberline-airlift';
const compactLandings = option === '--compact-shared-landings';
recipes['--compact-shared-landings'] = {
  parentSha256: '5e1d99a9c5b967f6f3e4053c2afada3892150d4374036f3cbac7d9b314343735',
  modeSha256: 'a6f04d0f6d0430a3b168b02ab2ccc4bce58382bcf94eccd54d3dd62a36e87ac2',
  fileName: 'megaworld_19_compact_shared_landings.map',
};
const refreshTerminals = option === '--megaworld-ground-controls';
const groundTerminals = refreshTerminals || option === '--timberline-extraction-terminals';
const covenantHubApproach = option === '--megaworld-covenant-hub-approach';
recipes['--megaworld-covenant-hub-approach'] = {
  parentSha256:'29de5d4157d5fa7be2d2c4d1a0c360f517bd362b1a32670039993a46b56915ca',
  modeSha256:'492597e3247ef32ca04e4076279b44dd7d5d4ff39e0a58bff0dde0625a6f4fbd',
  fileName:'megaworld_19_covenant_hub_approach.map',
};
recipes['--megaworld-ground-controls'] = {
  ...recipes['--timberline-ice-fields-grade'],
  fileName: 'megaworld_19_grounded_controls.map',
};
const covenantSouthStart = option === '--megaworld-covenant-south-start';
recipes['--megaworld-covenant-south-start'] = {
  parentSha256:'7724b65b4f16657572599a83e11000fb408d70092113eb6626bf97fd91cadd0c',
  modeSha256:'a3f28de2989c20683347e2b89af8d6cb87ea076802e93c5448be2bf13ae0e1c8',
  fileName:'megaworld_19_covenant_hub_walkup.map',
};
const alignExtractionGuidance = option === '--timberline-extraction-guidance';
const isolateTimberlineInsertion = option === '--timberline-extraction-insertion';
const connectExtractionCourt = option === '--timberline-extraction-court';
const integratedSortie = option === '--megaworld-19-integrated-spirit-return';
const integrateSpiritReturn = integratedSortie || option === '--timberline-extraction-spirit-return';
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
recipes['--timberline-extraction-court'] = {
  parentSha256:'878c4fab5a49999c1d3bdc5286db308dada676c0898e176240ec7541773cea4d',
  modeSha256:'eef6a771e2f5ec19c253e84ded086995a9a6be68d368653d612ad1087d70a56f',
  fileName:'megaworld_19_extraction_court.map',
};
recipes['--timberline-extraction-spirit-return'] = {
  parentSha256: '0e403e01785456d0ad4f69940afa373fd448b745a328c0924e1086fcf929bc80',
  modeSha256: '88e4321ad90174d06b1ba436e646d536c6c517b9cba77a499cbbb74646b685f3',
  fileName: 'megaworld_19_extraction_spirit_return.map',
};
recipes['--megaworld-19-integrated-spirit-return'] = {
  parentSha256: '106016bc477c4c7fd47ba57e10b3cc062588bbb9e79530796b02f2c7294de0c1',
  modeSha256: '1312bd19e6c6afd90ef108174b8f32d4c2026931e90db6096db3afb2f177c8bd',
  fileName: 'megaworld_19_extraction.map',
};
recipes['--megaworld-19-integrated-facing'] = {
  ...recipes['--megaworld-19-integrated'],
  fileName: 'megaworld_19_integrated_walkup.map',
};
recipes['--megaworld-19-integrated-court'] = {
  ...recipes['--megaworld-19-integrated'],
  fileName: 'megaworld_19_integrated_court.map',
};
assert.ok(Object.hasOwn(recipes,option) && args.length === (integrated ? 4 : iceExit || reviewReturn || compactLandings || gradeIceFields || groundTerminals || covenantHubApproach || covenantSouthStart || connectExtractionCourt || integrateSpiritReturn ? 3 : 2),
  'Pass a supported repair option, its reviewed input map and an existing private handoff folder.');
const {parentSha256, modeSha256, fileName, passengerHold, spiritTransit, spiritPadY} = recipes[option];
const [parentPath, destination, inspectionInput, switchInspector] = args.map(value => path.resolve(value));
const readFloors = (...params) => JSON.parse(execFileSync(inspectionInput, params, {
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
  if (compactLandings) {
    assert.equal(pools, undefined, 'The pinned compact control has no Extraction roster');
  } else {
    assert.equal(new Set(pools.map(pool => pool.regionId)).size, 19);
    assert.ok(pools.every(pool => visited.has(pool.bspIndex)));
  }
  return {nativeSlots: slotCount, bidirectional: routes.reduce((sum, links) => sum + links.size, 0) / 2};
}

await withDevelopmentWorkspace('megaworld-compact-clearance', async context => {
  const parent = await fs.readFile(parentPath);
  assert.equal(hash(parent), parentSha256);
  const modeBytes = islandDriver ? null : await fs.readFile(parentPath.replace(/\.map$/i, '.spark-mode.json'));
  if (modeSha256) assert.equal(hash(modeBytes),modeSha256);
  const mode = islandDriver ? null : JSON.parse(modeBytes);
  if (!islandDriver) {
    assert.equal(mode.cacheSha256, parentSha256);
    assert.equal(mode.fileName, path.basename(parentPath));
  }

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
  if (integrated) {
    const sibling = name => path.join(path.dirname(parentPath), name);
    const productionPath = sibling('megaworld_ice_fields_corridor_relit.map');
    const terminalPath = sibling('megaworld_19_covenant_hub_walkup.map');
    const production = await fs.readFile(productionPath);
    const grounded = await fs.readFile(terminalPath);
    assert.equal(hash(production), 'b2b5adf2ce6b07e090c63332e2ece83dd5682db0ab55108d3f2abf7db05db948');
    assert.equal(hash(grounded), '820b3195c1ccceb2dd284bbbe7204fe948406465fd53a1cf4e0f2765a9e654ba');
    const readMode = async (file, expected) => {
      const bytes = await fs.readFile(file.replace(/\.map$/i, '.spark-mode.json'));
      assert.equal(hash(bytes), expected);
      return JSON.parse(bytes);
    };
    const productionMode = await readMode(productionPath, '375464e62c60498606336b6b61bd3db486fba7877b043d292e7ff8d706c1900d');
    const terminalMode = await readMode(terminalPath, '179537a43c032a23cd2bd6f80cb2140d1f4f872401323ec4e7ffdd6de0fb14a3');
    const rules = ({cacheSha256, fileName, ...rest}) => rest;
    assert.deepEqual(rules(productionMode), rules(terminalMode));
    assert.deepEqual(mode.extractionPools[17].vehicles, [164]);
    mode.extractionPools[17].vehicles = productionMode.extractionPools[17].vehicles;
    assert.deepEqual(rules(mode), rules(productionMode));
    const stock = JSON.parse(await fs.readFile('src/stockCompactAtlas.json', 'utf8'));
    const names = mode.extractionPools.map(pool =>
      stock.find(region => pool.regionId === region.cacheSha256 + ':0')?.mapName);
    assert.equal(stock.length, 19);
    assert.ok(names.every(Boolean));
    assert.equal(new Set(names).size, 19);

    const transfer = (row, source, fields) => {
      assert.equal(row.length, source.length);
      for (let offset = 0; offset < row.length; offset++) {
        if (row[offset] === source[offset]) continue;
        assert.ok(fields.includes(offset), 'Unreviewed placement field ' + offset);
        allowed.add(row.byteOffset - repaired.byteOffset + offset);
        row[offset] = source[offset];
      }
    };
    const src = compiledScenario(production), fix = compiledScenario(grounded), out = compiledScenario(repaired);
    const applyRows = (offset, stride, fields) => {
      const before = src(offset, stride), after = fix(offset, stride), target = out(offset, stride);
      assert.equal(target.length, before.length);
      assert.deepEqual(target, before, 'Reviewed placement records must match the relit parent');
      assert.equal(after.length, before.length);
      const changed = [];
      for (const [index, row] of target.entries()) {
        if (row.equals(after[index])) continue;
        transfer(row, after[index], fields);
        changed.push(index);
      }
      assert.deepEqual(target, after);
      return changed;
    };
    const bytes = (offset, length) => Array.from({length}, (_, i) => offset + i);
    const terminals = applyRows(0x2ac, 64, bytes(8, 16));
    const guidance = applyRows(0x4e4, 92, bytes(36, 12));
    const starts = applyRows(0x354, 52, bytes(0, 16));
    assert.deepEqual(terminals, [0,1,3,4,5,6,7,8,9,11]);
    assert.deepEqual(guidance, [2,4,6,7]);
    assert.deepEqual(starts, [1166]);
    assert.deepEqual(out(0x204, 36), fix(0x204, 36), 'Native object names');
    let eastHubStart = null;
    if (saferHubFacing) {
      // Ordinary W on this exact east-shelf start dropped the host into the trench.
      const index = 1188, row = out(0x354, 52)[index];
      const xyz = (record, offset) => [0,4,8].map(axis => record.readFloatLE(offset + axis));
      const position = xyz(row, 0);
      assert.deepEqual(position, [1318.7684326171875,578.2052612304688,-14.349381446838379]);
      assert.equal(row.readInt16LE(16), 1);
      assert.equal(row.readInt16LE(18), 11);
      const gear = xyz(out(0x2ac,64)[1], 8);
      const yaw = Math.atan2(gear[1] - position[1], gear[0] - position[0]);
      const forward = [Math.cos(yaw), Math.sin(yaw)], side = [-forward[1], forward[0]];
      const distance = Math.hypot(gear[0] - position[0], gear[1] - position[1]);
      const points = [-0.16,0,0.16].flatMap(offset => Array.from({length:11}, (_,i) =>
        [0,1].map(axis => position[axis] + forward[axis]*distance*i/10 + side[axis]*offset).concat(position[2]+0.5)));
      const surveyFile = path.join(context.directory, 'east-hub-start.json');
      await fs.writeFile(surveyFile, JSON.stringify(points));
      const survey = readFloors('--bsp-points', parentPath, surveyFile);
      assert.equal(survey.sha256, parentSha256);
      assert.equal(survey.points.length, points.length);
      assert.ok(survey.points.every(point => point.bsps.includes(11) &&
        point.ground.some(surface => surface.bsp === 11 && Math.abs(surface.z - position[2]) < 0.04)),
      'The east-shelf start needs continuous upper floor toward Gear');
      const aim = replaceFloats(row, 12, [-3.141592502593994], [yaw]);
      eastHubStart = {index,position,oldYaw:aim.original[0],yaw:aim.position[0],laneSamples:points.length};
    }
    const bipeds = out(0x228, 120);
    const originalBipeds = src(0x228, 120);
    assert.equal(bipeds[1][0], bipeds[0][0], 'Private control must use the borrowed Spartan');
    assert.notEqual(bipeds[1][0], originalBipeds[1][0]);
    allowed.add(bipeds[1].byteOffset - repaired.byteOffset);
    bipeds[1][0] = originalBipeds[1][0];
    assert.deepEqual(bipeds, originalBipeds, 'Restore the authored faction bodies');

    const triggers = out(0x360, 96);
    const origin = row => [72,76,80].map(offset => row.readFloatLE(offset));
    const switches = out(0x39c, 8);
    const links = switches.flatMap(row => {
      const from = row.readUInt16LE(2), to = row.readUInt16LE(4);
      if (from > to) return [];
      const reverse = switches.find(other => other.readUInt16LE(2) === to && other.readUInt16LE(4) === from);
      assert.ok(reverse);
      const a = origin(triggers[row.readUInt16LE(0)]), b = origin(triggers[reverse.readUInt16LE(0)]);
      return [{from,to,switchOriginSeparation:Math.hypot(...a.map((value,axis)=>value-b[axis]))}];
    });
    let courtTransfer = null;
    if (shelteredCourt) {
      const courtPath = sibling('megaworld_19_extraction_sheltered_court.map');
      const court = await fs.readFile(courtPath);
      const courtSha256 = '9ac3ef899ee07b157938fee8974651534e37de0ca3d08bf8760f6438ce04b05a';
      assert.equal(hash(court), courtSha256);
      const courtMode = await readMode(courtPath, '68c2922fe676ed6d26275e9c8565df3cf0db86b1461725e54953a0694139e5aa');
      const {requiredNativeFeatures, ...courtRules} = rules(courtMode);
      const {requiredNativeFeatures: retainedFeatures, ...retainedRules} = rules(mode);
      assert.deepEqual(courtRules, retainedRules);
      const donorOnlyFeatures = ['extraction.squad_objectives.v1', 'extraction.squad_begin.v1'];
      assert.deepEqual(requiredNativeFeatures, [...retainedFeatures, ...donorOnlyFeatures]);
      const donor = compiledScenario(court);
      assert.deepEqual(donor(0x204, 36), out(0x204, 36), 'Native object identities');
      assert.deepEqual(donor(0x39c, 8), out(0x39c, 8), 'BSP switches');
      const transferRows = (offset, stride, indices, fields) => {
        const before = out(offset, stride), after = donor(offset, stride);
        for (const index of indices) transfer(before[index], after[index], fields);
      };
      const courtStarts = [1165, 1166, 1183, 1184, 1185, 1186, 1187, 1188, 1189];
      const eligible = [...courtStarts, 1173].sort((a,b)=>a-b);
      transferRows(0x354, 52, courtStarts, bytes(0, 16));
      transferRows(0x2ac, 64, [1, 3, 7, 11], bytes(8, 16));
      transferRows(0x360, 96, [27, 34], bytes(72, 24));
      for (const index of [4, 7]) {
        const row = out(0x4e4, 92)[index], source = donor(0x4e4, 92)[index];
        assert.ok(row.subarray(0, 36).equals(source.subarray(0, 36)), 'Native waypoint identity');
        transfer(row, source, bytes(36, 12));
      }

      const patrols = (read, buffer, index) => {
        const encounter = read(0x42c, 176)[index];
        const child = (row, offset, stride) => read(offset, stride, row.byteOffset - buffer.byteOffset);
        const [squad] = child(encounter, 128, 232);
        return {
          name: encounter.toString('ascii', 0, 32).split('\0', 1)[0],
          rows: [child(squad,208,28), child(squad,196,80), child(encounter,152,24)],
        };
      };
      const coordinates = (row, offset) => [0, 4, 8].map(axis => row.readFloatLE(offset + axis));
      const patrolProbes = [];
      for (const [index, name, bsp] of [[4, 'gs_timberland_patrol', 0], [8, 'extraction_squad_02_bots', 11]]) {
        const target = patrols(out, repaired, index), source = patrols(donor, court, index);
        assert.equal(target.name, name);
        assert.equal(source.name, name);
        // The native compiler also updated the reviewed facing and cluster fields.
        const fields = [[...bytes(0, 12), ...bytes(16, 2)],
          [...bytes(0, 12), ...bytes(40, 4), ...bytes(76, 2)],
          [...bytes(0, 12), ...bytes(14, 2), ...bytes(20, 2)]];
        for (const [group, rows] of target.rows.entries()) {
          assert.equal(rows.length, source.rows[group].length);
          for (const [i, row] of rows.entries()) {
            transfer(row, source.rows[group][i], fields[group]);
            patrolProbes.push({position: coordinates(row, 0), bsp});
          }
        }
      }
      assert.deepEqual(patrols(out, repaired, 6).rows, patrols(donor, court, 6).rows,
        'Keep Timberline objective defenders');

      const hub = out(0x360, 96)[27];
      assert.equal(hub.toString('ascii', 4, 36).split('\0', 1)[0], 'extraction_covenant_hub');
      const origin = coordinates(hub, 72), dimensions = coordinates(hub, 84);
      const inCourt = position => position.every((value, axis) =>
        value >= origin[axis] && value <= origin[axis] + dimensions[axis]);
      const selected = out(0x354, 52).flatMap((row, index) =>
        row.readInt16LE(18) === 11 && inCourt(coordinates(row, 0)) ? [index] : []);
      assert.deepEqual(selected, eligible, 'Lower court must keep the reviewed native starts');
      const courtFloor = [];
      for (let y = 581; y <= 584.25; y += 0.25)
        for (let x = 1321.5; x <= 1324.5; x += 0.25) courtFloor.push([x, y, -14.25]);
      const apron = [[1322.36, 580.053], [1322.5, 580.25], [1322.5, 580.5], [1322.5, 580.75], [1322.5, 581]];
      const startsAndPatrols = [...eligible.map(index => ({position: coordinates(out(0x354, 52)[index], 0), bsp: 11})),
        ...patrolProbes];
      const probes = [...courtFloor, ...apron.map(point => [...point, -14.25]),
        ...startsAndPatrols.map(({position: [x,y,z]}) => [x,y,z+0.5])];
      const probeFile = path.join(context.directory, 'integrated-court-floors.json');
      await fs.writeFile(probeFile, JSON.stringify(probes));
      const survey = readFloors('--bsp-points', parentPath, probeFile);
      assert.equal(survey.sha256, parentSha256);
      assert.equal(survey.points.length, probes.length);
      const ground = (index, bsp) => {
        const point = survey.points[index];
        const surface = point.ground.find(surface => surface.bsp === bsp);
        assert.ok(point.bsps.includes(bsp) && surface, JSON.stringify(point));
        return surface.z;
      };
      for (const [i, [x,y]] of courtFloor.entries()) {
        for (const [dx,dy] of [[0.25,0],[0,0.25]]) {
          const adjacent = courtFloor.findIndex(([u,v]) => u === x+dx && v === y+dy);
          if (adjacent >= 0) assert.ok(Math.abs(ground(i, 11) - ground(adjacent, 11)) <= 0.09);
        }
      }
      const apronHeights = apron.map((_, i) => ground(courtFloor.length+i, 11));
      assert.ok(apronHeights.every((z,i) => i === 0 || Math.abs(z - apronHeights[i-1]) <= 0.09));
      for (const [i, {position, bsp}] of startsAndPatrols.entries()) {
        const z = ground(courtFloor.length + apron.length + i, bsp);
        assert.ok(Math.abs(z - position[2]) < 0.2, JSON.stringify({position, bsp, z}));
      }
      courtTransfer = {courtSha256, selected, courtFloorSamples: courtFloor.length,
        apron: apron.map((point, i) => [...point, apronHeights[i]]), patrolSamples: patrolProbes.length,
        separateTimberlinePatrol: true, narrowedPelicanVolume: true, donorOnlyFeatures};
    }
    repairs = {multiplayerMaps:names, transferredTerminalRows:terminals, guidance, starts, removedPrivateDriverOverrides:true,
      physicalRoutes:connectedNativeSlots(repaired,mode.extractionPools), links,
      ...(eastHubStart ? {eastHubStart} : {}), ...(courtTransfer ? {courtTransfer} : {})};
  } else if (islandDriver) {
    // Reproduce the two team poses logged at tick 30 of the prior LAN
    // control. Leave team, mode eligibility and all other regions intact.
    const read = compiledScenario(repaired);
    const starts = read(0x354,52), vehicles = read(0x240,120);
    assert.equal(starts.length,229);
    assert.equal(vehicles.length,24);
    const poses = [[-207.783,496.712,-23.78,-32],[-203.123,493.759,-23.78,122]];
    const move = (row,offset,[x,y,z,degrees]) => replaceFloats(row,offset,
      [0,4,8,12].map(i=>row.readFloatLE(offset+i)),[x,y,z,degrees*Math.PI/180]);
    const teams = [0,0];
    for (const [i,row] of starts.entries()) {
      assert.equal(row.readInt16LE(18)===0,i<68);
      if (i>=68) continue;
      const team = row.readInt16LE(16);
      assert.ok(poses[team]);
      teams[team]++;
      move(row,0,poses[team]);
    }
    assert.deepEqual(teams,[35,33]);
    const vehicle = vehicles[9];
    assert.equal(vehicle.readUInt16LE(),3);
    assert.equal(read(0x24c,48)[3].readUInt32LE(12),0xe6ad0539);
    const driver = move(vehicle,8,[-205.453283,495.235868,-23.78,-75.89407728230184]);
    repairs = {privateDriverTest:true,teams,poses,vehicleRow:9,driver};
  } else if (spiritRepeat) {
    // The second deploy struck the ridge before the final three-way pinch
    // (Forerunner fe2cfd6fd8). Use the swept, landed recall approach to
    // this same pad. Preserve both script identities and all BSP geometry.
    const read = compiledScenario(repaired);
    const route = (index, name) => {
      const row = read(0x438,96)[index], base = row.byteOffset-repaired.byteOffset;
      assert.equal(row.toString('ascii',0,32).split('\0')[0],name);
      return {points:read(60,20,base),commands:read(48,32,base)};
    };
    const commandList = 'pt_spirit_deploy';
    const deploy = route(6,commandList), recall = route(7,'pt_spirit_recall');
    const original = [[1318,578,-7.1],[1325,565,-4.8],[1329.8,560.741,-9.7],[1330.8,558.2,-13.52]];
    const changes = original.map((point,i)=>replaceFloats(deploy.points[i],0,point,
      [0,4,8].map(offset=>recall.points[i].readFloatLE(offset))));
    const radius = replaceFloats(deploy.commands[5],4,[3.2],[recall.commands[5].readFloatLE(4)]);
    // ScenarioCommandPoint also carries a cache-only surface index.
    const landing = deploy.points[3], surface = recall.points[3].readUInt32LE(12);
    assert.equal(surface,451);
    assert.equal(landing.readUInt32LE(12),0);
    landing.writeUInt32LE(surface,12);
    for (let i=12;i<16;i++) allowed.add(landing.byteOffset-repaired.byteOffset+i);
    assert.deepEqual(deploy.commands,recall.commands);
    assert.deepEqual(deploy.points,recall.points);
    repairs = {commandList, bsp:11, changes, radius, surface, physicalRoutes:connectedNativeSlots(repaired,mode.extractionPools)};
  } else if (spiritRecall) {
    // Command 3 overshot p1 and turned north into the ridge. Lift above
    // the court first, then cross south of the wall before descending.
    const read = compiledScenario(repaired);
    const list = read(0x438,96)[7], base = list.byteOffset-repaired.byteOffset;
    const points = read(60,20,base), commands = read(48,32,base);
    assert.equal(list.toString('ascii',0,32).split('\0')[0],'pt_spirit_recall');
    assert.equal(points.length,5);
    assert.deepEqual(commands.map(row=>row.readInt16LE(0)),[26,1,1,26,1,26,2,0,19]);
    assert.deepEqual([1,2,4,6].map(index=>commands[index].readInt16LE(12)),[0,1,2,3]);
    assert.equal(commands[6].readInt16LE(14),4);
    const changes = [
      replaceFloats(points[0],0,[1318,578,-7.1],[1322.35,576.75,-1]),
      replaceFloats(points[1],0,[1325,565,-4.8],[1323.1,560.3,-0.5]),
      replaceFloats(points[2],0,[1329.8,560.741,-9.7],[1331.8,556.25,-5.4]),
    ];
    repairs = {commandList:'pt_spirit_recall', bsp:11, changes, physicalRoutes:connectedNativeSlots(repaired,mode.extractionPools)};
  } else if (iceDriver) {
    const read = compiledScenario(repaired);
    const names = read(0x204,36), bodies = read(0x228,120), palette = read(0x234,48);
    const tags = invader('invader-info',['-T','tags',parentPath]).split(/\r?\n/);
    const body = (name, slot) => {
      const index = names.findIndex(row => row.toString('ascii',0,32).split('\0')[0] === name);
      assert.ok(index >= 0);
      const placement = bodies[names[index].readInt16LE(34)];
      assert.equal(placement.readInt16LE(2), index);
      assert.equal(placement.readUInt16LE(4) & 1, 1);
      assert.equal(placement.readInt16LE(0), slot);
      return placement;
    };
    const spartan = body('extraction_unsc_body',0);
    const driver = body('extraction_covenant_body',1);
    const biped = tags[palette[0].readUInt16LE(12)];
    assert.equal(biped.replaceAll('\\','/'),'characters/cyborg_mp/cyborg_mp.biped');
    assert.ok(tags[palette[1].readUInt16LE(12)].endsWith('elite_gs_player_covenant.biped'));
    assert.deepEqual(driver.subarray(32),spartan.subarray(32));
    driver.writeInt16LE(spartan.readInt16LE(0),0);
    allowed.add(driver.byteOffset - repaired.byteOffset);
    const pool = mode.extractionPools[17], vehicle = read(0x240,120)[164];
    assert.equal(pool.bspIndex,11);
    assert.equal(pool.quantities.vehicles,1);
    assert.ok(pool.vehicles.includes(164));
    const tag = tags[read(0x24c,48)[vehicle.readUInt16LE(0)].readUInt16LE(12)];
    assert.ok(tag.endsWith('mp_warthog.vehicle'));
    pool.vehicles = [164];
    repairs = {privateTraversalOnly:true, biped, pool:17, vehicleRow:164, tag,
      pad:[8,12,16].map(i=>vehicle.readFloatLE(i)), physicalRoutes:connectedNativeSlots(repaired,mode.extractionPools)};
  } else if (passengerHold) {
    assert.equal(mode.extractionPools.length, 19);
    const holds = repairPassengerHoldLoops(repaired);
    for (const {offset} of holds) { allowed.add(offset); allowed.add(offset + 1); }
    repairs = {passengerHold: holds};
    if (option === '--extraction-connected') repairs.physicalRoutes = connectedNativeSlots(repaired, mode.extractionPools);
  } else if (iceExit) {
    // The occupied wall-side line reached 1.531 lateral units in a 1.4-wide trigger.
    // Advance the widened volume slightly onto the shared downhill floor.
    const row = compiledScenario(repaired)(0x360,96)[20];
    assert.equal(row.toString('ascii',4,12),'bsp10,11');
    const offset = 0.06 * Math.SQRT1_2;
    const corner = [1336.9188232421875,526.7831420898438];
    const move = replaceFloats(row,72,corner,corner.map(n=>n+offset));
    const width = replaceFloats(row,88,[1.4],[1.9]);
    repairs = {privateTraversalOnly:true, exit:{move,width},physicalRoutes:connectedNativeSlots(repaired,mode.extractionPools)};
  } else if (gradeIceFields) {
    repairs = {iceFieldsLanding: gradeTimberlineIceFieldsMouth(repaired, allowed),
      physicalRoutes: connectedNativeSlots(repaired, mode.extractionPools)};
  } else if (integrateSpiritReturn) {
    const donorPath = inspectionInput;
    const donor = await fs.readFile(donorPath);
    const donorSha256 = integratedSortie
      ? '9772d4b57f91de32e6cf0245d900ab8e86c273022ae8ed32801d3bfea8bd473b'
      : '438774142158a29bfc3831878c4749ffae6c39b47986f73dc4368b77cf779084';
    assert.equal(hash(donor), donorSha256);
    const read = compiledScenario(repaired), from = compiledScenario(donor);
    const xyz = (row,offset) => [0,4,8].map(axis=>row.readFloatLE(offset+axis));
    const tag = (row,offset,size) => row.toString('ascii',offset,offset+size).split('\0',1)[0];
    const materials = [
      ['gsbsp_3a6bc6b4_1/levels/test/icefields/icefields.scenario_structure_bsp','8cd8754b90d95dd3d919aa11122a8636f591dd9d87d646736936afa899a88973'],
      ['gsbsp_3a6bc6b4_1/levels/test/icefields/scenery/mp_boulder_snow_large_00/mp_boulder_snow_large_00.scenery','49b90a688e1cd7362efefc2755070ddc8a7c1042ffb683646d9f03f4d1e54ec9']
    ];
    const tags = path.join(context.directory,'spirit-tags');
    await fs.mkdir(tags);
    invader('invader-extract',['-t',tags,...materials.flatMap(([item])=>['-s',item.replaceAll('/','\\')]),parentPath]);
    for(const [item,expected] of materials) assert.equal(hash(await fs.readFile(path.join(tags,item))),expected,item);
    const commandParts = (getter,buffer,index) => {
      const row = getter(0x438,96)[index], offset = row.byteOffset-buffer.byteOffset;
      return {name:tag(row,0,32),commands:getter(48,32,offset),points:getter(60,20,offset)};
    };
    const unmodifiedLists = integratedSortie ? [0,1,2,3,4,5,6,7,9] : [6,7,9];
    for (const index of unmodifiedLists)
      assert.deepEqual(commandParts(read,repaired,index),commandParts(from,donor,index));
    const home = commandParts(read,repaired,8), accepted = commandParts(from,donor,8);
    assert.equal(home.name,'pt_spirit_home');
    assert.equal(home.name,accepted.name);
    const radius = replaceFloats(home.commands[0],4,[3.4],[accepted.commands[0].readFloatLE(4)]);
    assert.deepEqual(home.commands,accepted.commands);
    const points = [0,1,3,4,5].map(index=>({index,...replaceFloats(home.points[index],0,
      xyz(home.points[index],0),xyz(accepted.points[index],0))}));
    assert.deepEqual(home.points,accepted.points);
    const row = read(0x210,72)[820], acceptedBoulder = from(0x210,72)[820];
    assert.equal(row.readUInt16LE(0),111);
    assert.equal(row.readUInt16LE(32),1<<11);
    assert.deepEqual(row.subarray(0,8),acceptedBoulder.subarray(0,8));
    const boulder = replaceFloats(row,8,[1330.032470703125,554.96533203125,-15.253643989562988],xyz(acceptedBoulder,8));
    for(const name of ['spirit_return','extraction_spirit_zone']){
      const field = getter => getter(0x360,96).find(row=>tag(row,4,36)===name);
      assert.deepEqual(field(read),field(from));
    }
    if (integratedSortie)
      assert.deepEqual(row, acceptedBoulder, 'Retain the reviewed boulder placement and flags');
    repairs = {spiritReturn:{donorSha256,radius,points,boulder,bsp11TagSha256:materials[0][1]},
      ...(integratedSortie ? {physicalRoutes:connectedNativeSlots(repaired,mode.extractionPools)} : {})};
  } else if (connectExtractionCourt) {
    const recipe = JSON.parse(await fs.readFile('docs/fixtures/megaworld-infinity-regional-repair.json','utf8')).extractionCourt;
    const read = compiledScenario(repaired);
    const name = (row, offset = 0, size = 32) => row.toString('ascii', offset, offset + size).split('\0', 1)[0];
    const xyz = (row, offset) => [0, 4, 8].map(axis => row.readFloatLE(offset + axis));
    const names = read(0x204, 36).map(row => name(row));
    const flags = read(0x4e4, 92);
    const starts = read(0x354, 52);
    const hub = read(0x360, 96)[27];
    assert.equal(name(hub, 4, 36), 'extraction_covenant_hub');
    assert.deepEqual([...xyz(hub, 48), ...xyz(hub, 60)], [1, 0, 0, 0, 0, 1]);
    const hubBounds = replaceFloats(hub, 72, [1312.8,572.5,-15.9,6.4,7.5,3.8], recipe.hubBounds);
    const inHub = (position, bounds) => position.every((value, axis) =>
      value >= bounds[axis] && value <= bounds[axis] + bounds[axis + 3]);
    const selected = starts.map((row, index) => ({row, index})).filter(({row}) =>
      row.readInt16LE(18) === 11 && inHub(xyz(row, 0), hubBounds.original));
    assert.deepEqual(selected.map(row => row.index), recipe.startRows);
    const destinations = recipe.startLines.flatMap(y => recipe.startColumns.map(x => [x, y, -14.25]));
    destinations.push([...recipe.extraStart,-14.25]);
    assert.equal(destinations.length, selected.length);
    const court = [];
    for (let y = 581; y <= 584.25; y += 0.25)
      for (let x = 1321.5; x <= 1324.5; x += 0.25) court.push([x, y, -14.25]);
    const exit = [[1322.36,580.053,-14.25],[1322.5,580.25,-14.25],[1322.5,580.5,-14.25],[1322.5,580.75,-14.25],[1322.5,581,-14.25]];
    const patrolProbe = recipe.patrol.map(([x,y]) => [x,y,-16.5]);
    const newEligible = starts.map((row,index) => ({row,index})).filter(({row,index}) =>
      row.readInt16LE(18) === 11 && !recipe.startRows.includes(index) &&
      !inHub(xyz(row, 0), hubBounds.original) && inHub(xyz(row, 0), hubBounds.position));
    const nativeProbes = path.join(context.directory, 'court-points.json');
    await fs.writeFile(nativeProbes, JSON.stringify([...court,...destinations,...exit,...patrolProbe,
      ...newEligible.map(({row}) => xyz(row, 0).map((value,i) => i === 2 ? value + 0.5 : value))]));
    const measured = readFloors('--bsp-points',parentPath,nativeProbes);
    assert.equal(measured.sha256,parentSha256);
    const floor = (bsp) => {
      const sample = measured.points.shift();
      assert.ok(sample?.bsps.includes(bsp), JSON.stringify(sample));
      const z = sample.ground.find(surface => surface.bsp === bsp)?.z;
      assert.ok(Number.isFinite(z), JSON.stringify(sample));
      return z;
    };
    const courtFloors = court.map(() => floor(11));
    for (const [i, point] of court.entries()) {
      for (const [dx, dy] of [[0.25,0],[0,0.25]]) {
        const adjacent = court.findIndex(([x,y]) => x === point[0] + dx && y === point[1] + dy);
        if (adjacent >= 0) assert.ok(Math.abs(courtFloors[i] - courtFloors[adjacent]) <= 0.09, JSON.stringify(point));
      }
    }
    const spawnMoves = selected.map(({row,index}, i) => {
      const position = [...destinations[i].slice(0,2),floor(11) + 0.002];
      assert.ok(inHub(position, hubBounds.position));
      return {index, ...replaceFloats(row,0,xyz(row,0),position)};
    });
    const exitFloors = exit.map(() => floor(11));
    assert.ok(exitFloors.every((z,i) => i === 0 || Math.abs(z - exitFloors[i - 1]) <= 0.09));
    const patrol = patrolProbe.map(([x,y]) => [x,y,floor(0) + 0.04]);
    const additionalStarts = newEligible.map(({row,index}) => {
      const position = xyz(row,0);
      assert.ok(Math.abs(position[2] - floor(11)) < 0.2);
      assert.ok(court.some(point => Math.hypot(point[0]-position[0],point[1]-position[1]) < 1));
      return {index, position};
    });
    assert.equal(measured.points.length, 0);
    const proposed = recipe.controls.map(({name,xy}) => name + '=' + [...xy,-15.45].join(','));
    const footprint = readFloors('--extraction-controls',parentPath,...proposed);
    const controls = read(0x2ac, 64);
    const controlMoves = recipe.controls.map(({name: control,xy,flag}) => {
      const match = footprint.controls.find(sample => sample.name === control && sample.position[0] === Math.fround(xy[0]) && sample.position[1] === Math.fround(xy[1]));
      assert.ok(match && match.supportedSamples === match.footSamples && match.bsps.length === 1 && match.bsps[0] === 11);
      const row = controls[match.index];
      assert.equal(names[row.readInt16LE(2)], control);
      const position = [...xy, match.position[2] - match.minClearance];
      assert.ok(inHub(position, hubBounds.position));
      const edited = replaceFloats(row,8,xyz(row,8),position);
      if (flag) {
        const waypoint = flags.find(row => name(row,4,36) === flag);
        assert.ok(waypoint, flag);
        replaceFloats(waypoint,36,xyz(waypoint,36),edited.position);
      }
      return {name:control,index:match.index,flag,...edited};
    });
    const encounters = read(0x42c,176);
    const ambient = encounters[4], objective = encounters[6];
    assert.equal(name(ambient),'gs_timberland_patrol');
    assert.equal(name(objective),'gs_timberline_defenders');
    const child = (row,offset,stride) => read(offset,stride,row.byteOffset - repaired.byteOffset);
    const [squad] = child(ambient,128,232);
    assert.deepEqual(child(squad,208,28).map(row => xyz(row,0)),
      child(child(objective,128,232)[0],208,28).map(row => xyz(row,0)));
    const [first, , last] = patrol;
    const groups = [
      [child(squad,208,28),[first,last]],
      [child(squad,196,80),patrol],
      [child(ambient,152,24),patrol],
    ];
    for (const [rows, positions] of groups) {
      assert.equal(rows.length, positions.length);
      for (const [i,row] of rows.entries()) replaceFloats(row,0,xyz(row,0),positions[i]);
    }
    repairs = {hubBounds, spawnMoves, additionalStarts, controlMoves, floorSamples:court.length, apronExit:exit.map((point,i) =>
      [...point.slice(0,2),exitFloors[i]]), nativePatrol:patrol, physicalRoutes:connectedNativeSlots(repaired, mode.extractionPools)};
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
  } else if (covenantSouthStart) {
    const read = compiledScenario(repaired);
    const starts = read(0x354, 52), index = 1166;
    const row = starts[index];
    assert.equal(row.readInt16LE(16), 1);
    assert.equal(row.readInt16LE(18), 11);
    const xyz = (record, offset = 0) => [0,4,8].map(axis => record.readFloatLE(offset + axis));
    assert.deepEqual(xyz(row), [1317.38037109375,573.9971923828125,-14.349381446838379]);
    assert.equal(row.readFloatLE(12), Math.fround(Math.PI / 2));
    const hub = read(0x360, 96).find(item => item.toString('ascii', 4, 36).split('\0', 1)[0] === 'extraction_covenant_hub');
    assert.ok(hub);
    assert.deepEqual([...xyz(hub,48),...xyz(hub,60)], [1,0,0,0,0,1]);
    const origin = xyz(hub,72), dims = xyz(hub,84);
    const inHub = point => point.every((value, axis) => value > origin[axis] && value < origin[axis] + dims[axis]);
    const neighbors = starts.flatMap((start,i) => i !== index && start.readInt16LE(18) === 11 ? [xyz(start)] : []);
    // The live west-spawn walk reached the upper shelf along the north edge.
    // Put the failed start on that approach and face along it toward the hub.
    const sites = [579.15,579.25,579.35,579.45,579.55]
      .flatMap(y => [1316.35,1316.45,1316.2,1316.1,1316.5]
        .filter(x => inHub([x,y,-14.35]) && neighbors.every(([a,b,z]) =>
          Math.abs(z + 14.35) > 0.5 || Math.hypot(a-x,b-y) >= 0.85))
        .map(x => ({
          x, y, probes:[y,y-0.16,y+0.16].flatMap(b =>
            Array.from({length:13}, (_,i) => [x+i*0.125,b,-13.8])),
        })));
    assert.ok(sites.length && sites.length * 39 <= 1024);
    const surveyPath = path.join(context.directory, 'covenant-start-approach.json');
    await fs.writeFile(surveyPath, JSON.stringify(sites.flatMap(site => site.probes)));
    const survey = readFloors('--bsp-points', parentPath, surveyPath);
    assert.equal(survey.sha256, parentSha256);
    assert.equal(survey.points.length, sites.length * 39);
    const visibleUpperFloor = point => point.bsps.includes(11) &&
      point.ground.some(surface => surface.bsp === 11 && Math.abs(surface.z + 14.35038) < 0.04);
    const chosen = sites.findIndex((_,i) => survey.points.slice(i*39,(i+1)*39).every(visibleUpperFloor));
    assert.ok(chosen >= 0, 'No supported Covenant start with an east-facing northern approach');
    const {x,y} = sites[chosen];
    const floor = survey.points[chosen*39].ground.find(surface => surface.bsp === 11).z;
    const position = replaceFloats(row, 0, xyz(row), [x,y,floor+0.001]);
    const aim = replaceFloats(row, 12, [row.readFloatLE(12)], [0]);
    repairs = {spawnWalkup:{index,...position,bsp:11,oldYaw:aim.original[0],yaw:aim.position[0],laneSamples:39,
      originalWalkDrop:{position:[1317.577,576.622,-15.650],worldUnits:1.3}}};
  } else if (covenantHubApproach) {
    const read = compiledScenario(repaired);
    const controls = read(0x2ac, 64), names = read(0x204, 36);
    assert.equal(controls.length, 12);
    const control = controls[1];
    const name = names[control.readInt16LE(2)].toString('ascii', 0, 32).split('\0', 1)[0];
    assert.equal(name, 'extraction_covenant');
    assert.equal(control.readUInt16LE(32), 2048);
    const position = [8, 12, 16].map(offset => control.readFloatLE(offset));
    assert.deepEqual(position, [1318.8, 577.12, -14.25087].map(Math.fround));
    const store = controls[7];
    const storeName = names[store.readInt16LE(2)].toString('ascii', 0, 32).split('\0', 1)[0];
    assert.equal(storeName, 'extraction_covenant_store');
    const yaw = -Math.PI / 2;
    const sites = [574.5, 574.6, 574.7, 574.75]
      .flatMap(y => [1318.6, 1318.75, 1318.9, 1319.05].map(x => [x,y,-14.245]))
      .filter(([x,y]) => Math.hypot(x - 1318.55, y - 575.6) >= 0.85);
    const source = readFloors('--extraction-controls', parentPath,
      ...sites.map(site => storeName + '=' + [...site,yaw].join(',')));
    assert.equal(source.sha256, parentSha256);
    assert.equal(source.controls.length, controls.length + sites.length);
    const original = source.controls.find(row => row.index === 1);
    assert.ok(original && original.name === name);
    assert.deepEqual(original.rotation, [Math.fround(Math.PI), 0, 0]);
    // The exact parent offered Use from here after a normal walk from the upper spawn.
    const approach = [1318.819, 577.503, -14.350];
    const dx = approach[0] - position[0], dy = approach[1] - position[1];
    const facing = yaw => (-Math.cos(yaw) * dx - Math.sin(yaw) * dy) / Math.hypot(dx, dy);
    assert.ok(facing(original.rotation[0]) < 0.1 && facing(yaw) > 0.99);
    replaceFloats(control, 20, [original.rotation[0]], [yaw]);

    const unsc = controls[0], originalUnsc = source.controls.find(row => row.index === 0);
    assert.equal(names[unsc.readInt16LE(2)].toString('ascii', 0, 32).split('\0', 1)[0], 'extraction_unsc');
    assert.ok(originalUnsc && originalUnsc.name === 'extraction_unsc');
    assert.deepEqual(originalUnsc.rotation, [Math.fround(Math.PI), 0, 0]);
    const unscApproach = [-16.691, 63.176, -17.752];
    const unscDx = unscApproach[0] - originalUnsc.position[0];
    const unscDy = unscApproach[1] - originalUnsc.position[1];
    const unscYaw = Math.atan2(-unscDy, -unscDx);
    assert.ok(unscDx / Math.hypot(unscDx,unscDy) < -0.8);
    const unscAim = replaceFloats(unsc, 20, [originalUnsc.rotation[0]], [unscYaw]);

    // The existing Supply Store is on the other side of the lower trench.
    // Keep its binding and hub, but use an open position past Deploy on the same shelf.
    const [oldStore, ...surveyed] = source.controls.filter(row => row.name === storeName);
    assert.deepEqual(oldStore.position, [1316.05, 575.2, -14.25087].map(Math.fround));
    const surveyedStore = surveyed.find(row => row.bsps.length === 1 && row.bsps[0] === 11 &&
      row.footSamples > 0 && row.footSamples === row.supportedSamples &&
      row.maxClearance - row.minClearance <= 0.01 &&
      row.ground.some(surface => surface.bsp === 11 && Math.abs(surface.z + 14.35038) < 0.04));
    assert.ok(surveyedStore, 'No flat, supported store site on the upper Covenant shelf');
    const storePosition = [...surveyedStore.position];
    storePosition[2] -= surveyedStore.minClearance;
    const hub = read(0x360, 96).find(row => row.toString('ascii', 4, 36).split('\0', 1)[0] === 'extraction_covenant_hub');
    assert.ok(hub);
    const vector = at => [0,4,8].map(axis => hub.readFloatLE(at + axis));
    assert.deepEqual([...vector(48),...vector(60)], [1,0,0,0,0,1]);
    const corner = vector(72), size = vector(84);
    assert.ok(storePosition.every((value, axis) => value > corner[axis] && value < corner[axis] + size[axis]));
    const moves = replaceFloats(store, 8, oldStore.position, storePosition);
    const storeAim = replaceFloats(store, 20, [oldStore.rotation[0]], [yaw]);
    const flag = read(0x4e4, 92).find(row => row.toString('ascii', 4, 36).split('\0', 1)[0] === 'gs_cov_store');
    const storeGuide = flag && replaceFloats(flag, 36, [36,40,44].map(offset => flag.readFloatLE(offset)), moves.position);

    const lanes = [1318.66,1318.84,1319.02].flatMap(x =>
      Array.from({length:21}, (_,i) => [x, 574.95 + i / 8, -13.8]));
    const lanePath = path.join(context.directory, 'covenant-store-approach.json');
    await fs.writeFile(lanePath, JSON.stringify(lanes));
    const floors = readFloors('--bsp-points', parentPath, lanePath);
    assert.equal(floors.sha256, parentSha256);
    assert.equal(floors.points.length, lanes.length);
    const disconnected = floors.points.filter(row => !row.bsps.includes(11) ||
      !row.ground.some(surface => surface.bsp === 11 && Math.abs(surface.z + 14.35038) < 0.04));
    assert.equal(disconnected.length, 0,
      'The three surveyed lanes must remain on the upper hub floor: ' + JSON.stringify(disconnected.slice(0,8)));
    repairs = {bankFacing:{name, index:1, position, approach,
      oldYaw:original.rotation[0], yaw:control.readFloatLE(20),
      oldFrontDot:facing(original.rotation[0]), frontDot:facing(yaw)}, unscBankFacing:{
        name:originalUnsc.name,index:0,position:originalUnsc.position,approach:unscApproach,
        oldYaw:unscAim.original[0],yaw:unscAim.position[0],
      }, storeApproach:{
        name:storeName,index:7,...moves,oldYaw:storeAim.original[0],yaw:storeAim.position[0],
        bsp:11,laneSamples:lanes.length,storeGuide:storeGuide ?? null,
      }};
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
    const storePositions = refreshTerminals
      ? [-15.4, -15.2, -15.6, -15, -15.8].flatMap(x => [63.35, 63.15, 63.55, 62.95, 63.75].map(y => [x, y, -17.65288]))
        .filter(([x,y]) => Math.hypot(x + 16.35, y - 63.35) >= 0.7 &&
          Math.hypot(x + 16.4, y - 64.4) >= 0.7)
      : [];
    const review = readFloors('--extraction-controls', parentPath, 'extraction_covenant=' + gear.join(','),
      ...points.map(position => 'extraction_squad_02=' + position.join(',')),
      ...storePositions.map(position => 'extraction_unsc_store=' + position.join(',')));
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
    const extraControls = [];
    if (refreshTerminals) {
      const storeSurvey = review.controls.find(row => row.name === 'extraction_unsc_store' &&
        supported(row, 0) && row.maxClearance - row.minClearance <= 0.04 &&
        inside('extraction_unsc_hub', row.position));
      assert.ok(storeSurvey, 'Find a level UNSC store footprint away from other controls');
      extraControls.push(
        {name:'extraction_covenant_deploy', index:3, bsp:11, mask:2048, volume:'extraction_covenant_hub'},
        {name:'extraction_unsc_ground_call', index:4, bsp:0, volume:'extraction_unsc_ground_zone'},
        {name:'extraction_cov_ground_call', index:5, bsp:11, volume:'extraction_cov_ground_zone'},
        {name:'extraction_unsc_store', index:6, bsp:0, volume:'extraction_unsc_hub', survey:storeSurvey},
      );
    }
    const repairedControls = [
      {name:'extraction_covenant', index:1, bsp:11, mask:2048, volume:'extraction_covenant_hub', survey:gearSurvey},
      {name:'extraction_pelican_activate', index:8, bsp:0, mask:0, volume:'extraction_pelican_zone'},
      {name:'extraction_spirit_activate', index:9, bsp:11, mask:0, volume:'extraction_spirit_zone'},
      {name:'extraction_squad_02', index:11, bsp:11, mask:2048, volume:'extraction_covenant_hub', survey:squadSurvey},
      ...extraControls,
    ].map(({name, index, bsp, mask, volume, survey = find(name)}) => {
      const original = find(name), row = rows[index];
      assert.equal(names[row.readInt16LE(2)].toString('ascii', 0, 32).split('\0', 1)[0], name);
      assert.equal(original.index, index);
      if (mask !== undefined) assert.equal(row.readUInt16LE(32), mask);
      assert.ok(supported(survey, bsp) && (refreshTerminals || index === 1 || index === 11 || original.minClearance >= 0.2));
      const position = [...survey.position];
      position[2] -= survey.minClearance;
      assert.ok(inside(volume, position), name);
      const placement = replaceFloats(row, 8, original.position, position);
      if (index === 1) replaceFloats(row, 20, [original.rotation[0]], [Math.PI]);
      return {name, index, bsp, volume, oldClearance:[original.minClearance, original.maxClearance],
        ...placement};
    });
    repairs = {terminals: repairedControls};
    if (refreshTerminals) {
      const flags = read(0x4e4, 92);
      const sync = new Map([
        [1, 'gs_cov_bank'], [3, 'gs_cov_deploy'],
        [4, 'gs_unsc_ground_call'], [5, 'gs_cov_ground_call'],
      ]);
      repairs.waypoints = repairedControls.filter(row => sync.has(row.index)).map(row => {
        const name = sync.get(row.index);
        const flag = flags.find(value => value.toString('ascii', 4, 36).split('\0', 1)[0] === name);
        assert.ok(flag, name);
        const source = [36,40,44].map(offset => flag.readFloatLE(offset));
        return {name, control: row.name, ...replaceFloats(flag, 36, source, row.position)};
      });
    }
  } else if (reviewReturn || compactLandings) {
    const names = compactLandings ? ['bsp4,0', 'bsp12,0'] : ['bsp11,10'];
    const rows = compiledScenario(repaired)(0x360, 96);
    const landings = names.map(name => {
      const review = readFloors('--suggest-native-switch-floor', parentPath, name);
      assert.equal(review.cacheSha256, parentSha256);
      assert.equal(review.floor.switch, name);
      assert.ok(review.floor.withinNativeFloorTolerance);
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
      if (compactLandings) {
        assert.equal(length, volume.readFloatLE(84), name);
        assert.equal(width, volume.readFloatLE(88), name);
      }
      replaceFloats(volume, 72, previous.corner.slice(0, 2), [x,y]);
      if (!compactLandings) replaceFloats(volume, 84, previous.dimensions.slice(0, 2), [length,width]);
      return {name, corner:[x,y], length, width};
    });
    repairs = {landings, physicalRoutes:connectedNativeSlots(repaired, mode.extractionPools)};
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
  const nativeFields = ['crc32_mismatched','is_protected','stub_count'];
  if (integrated || integratedSortie) nativeFields.push('external_tags_count');
  const native = Object.fromEntries(nativeFields.map(field =>
    [field, invader('invader-info', ['-T',field,staged])]));
  assert.ok(Object.values(native).every(value => value === '0' || value === 'false'), JSON.stringify(native));

  if (islandDriver) {
    const tags = path.join(context.directory,'island-tags');
    await fs.mkdir(tags);
    const scenario = 'levels/test/timberland/gsmegaroad.scenario';
    invader('invader-extract',['-t',tags,'-s',scenario,staged]);
    const field = key => invader('invader-edit',['-t',tags,'-G',key,scenario]);
    for (const [key,expected] of [['vehicles[9].position',repairs.driver.position],
      ['player_starting_locations[0].position',repairs.poses[0]],['player_starting_locations[1].position',repairs.poses[1]]]) {
      const point = field(key).split(',').map(Number);
      assert.equal(point.length,3);
      assert.ok(point.every((v,i)=>Math.abs(v-Math.fround(expected[i]))<0.000002));
    }
  }
  if (integratedSortie) {
    const root = path.join(context.directory, 'sortie-readback');
    await fs.mkdir(root);
    const scenario = 'levels/test/timberland/timberland.scenario';
    invader('invader-extract', ['-t',root,'-s',scenario,staged]);
    const get = field => invader('invader-edit', ['-t',root,'-G',field,scenario]);
    assert.equal(get('command_lists[8].name'), 'pt_spirit_home');
    assert.equal(Number(get('command_lists[8].commands[0].parameter1')), repairs.spiritReturn.radius.position[0]);
    for (const {index,position} of repairs.spiritReturn.points) {
      const point = get('command_lists[8].points['+index+'].position').split(',').map(Number);
      assert.equal(point.length, 3);
      assert.ok(point.every((value, axis) => Math.abs(value-position[axis]) < 0.001));
    }
  }
  if (spiritRecall || spiritRepeat) {
    const root = path.join(context.directory,'recall-tags');
    await fs.mkdir(root);
    const scenario = 'levels/test/timberland/timberland.scenario';
    invader('invader-extract',['-t',root,'-s',scenario,staged]);
    const field = key => invader('invader-edit',['-t',root,'-G','command_lists['+(spiritRepeat ? 6 : 7)+'].'+key,scenario]);
    assert.equal(field('name'),repairs.commandList);
    repairs.points = field('points[*].position').split(/\r?\n/).map(line=>line.split(',').map(Number));
    const expected = [[1322.35,576.75,-1],[1323.1,560.3,-0.5],[1331.8,556.25,-5.4],
      [1331.62,557.18,-13.53],[1334.79,550.94,-13.53]];
    assert.equal(repairs.points.length,expected.length);
    for (const [i,point] of expected.entries()) for (const [j,value] of point.entries())
      assert.ok(Math.abs(repairs.points[i][j]-Math.fround(value))<=0.000001);
    native.external_tags_count = invader('invader-info',['-T','external_tags_count',staged]);
    assert.equal(native.external_tags_count,'0');
  }
  if (iceDriver) {
    const tags = path.join(context.directory,'driver-tags');
    await fs.mkdir(tags);
    const scenario = 'levels/test/timberland/timberland.scenario';
    invader('invader-extract',['-t',tags,'-s',scenario,staged]);
    const field = name => invader('invader-edit',['-t',tags,'-G',name,scenario]);
    assert.equal(field('bipeds[1].type'),field('bipeds[0].type'));
    assert.equal(Number(field('bipeds[1].type')),0);
    assert.equal(Number(field('vehicles[164].type')),27);
    assert.equal(differences.filter(i=>i>=104).length,1);
    native.external_tags_count = invader('invader-info',['-T','external_tags_count',staged]);
    assert.equal(native.external_tags_count,'0');
  }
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
  if (connectExtractionCourt) {
    const review = readFloors('--extraction-controls', staged);
    assert.equal(review.sha256, mapSha256);
    for (const row of repairs.controlMoves) {
      const measured = review.controls.find(control => control.name === row.name);
      assert.deepEqual(measured.position, row.position);
      assert.equal(measured.supportedSamples, measured.footSamples);
      assert.ok(Math.abs(measured.minClearance) <= 0.002 && measured.maxClearance <= 0.065, row.name);
      row.verifiedClearance = [measured.minClearance, measured.maxClearance];
    }
  }
  if (repairs.eastHubStart) {
    const {index, position, yaw} = repairs.eastHubStart;
    const record = compiledScenario(sealed)(0x354, 52)[index];
    assert.deepEqual([0, 4, 8].map(offset => record.readFloatLE(offset)), position);
    assert.equal(record.readFloatLE(12), yaw);
    assert.equal(record.readInt16LE(16), 1);
    assert.equal(record.readInt16LE(18), 11);
  }
  if (covenantSouthStart) {
    const {index,position,yaw,bsp} = repairs.spawnWalkup;
    const read = compiledScenario(sealed);
    const record = read(0x354,52)[index];
    assert.deepEqual([0,4,8].map(offset => record.readFloatLE(offset)),position);
    assert.equal(record.readFloatLE(12),yaw);
    assert.equal(record.readInt16LE(18),bsp);
    assert.deepEqual(read(0x2ac,64), compiledScenario(parent)(0x2ac,64));
  }
  if (groundTerminals || covenantHubApproach || covenantSouthStart || integrated) {
    const review = readFloors('--extraction-controls', staged);
    assert.equal(review.sha256, mapSha256);
    for (const row of repairs.terminals ?? []) {
      const measured = review.controls.find(control => control.name === row.name);
      assert.deepEqual(measured.position, row.position);
      assert.deepEqual(measured.bsps, [row.bsp]);
      assert.equal(measured.supportedSamples, measured.footSamples);
      assert.ok(Math.abs(measured.minClearance) <= 0.002 && measured.maxClearance <= 0.04, row.name);
      row.verifiedClearance = [measured.minClearance, measured.maxClearance];
    }
    if (covenantHubApproach) {
      for (const {name,index,position,yaw} of [repairs.bankFacing,repairs.unscBankFacing,repairs.storeApproach]) {
        const measured = review.controls.find(row => row.index === index);
        assert.ok(measured && measured.name === name);
        assert.deepEqual(measured.position, position);
        assert.deepEqual(measured.rotation, [yaw,0,0]);
      }
    }
    if (refreshTerminals || covenantHubApproach || covenantSouthStart || integrated) {
      const expectedBsps = [0,11,0,11,0,11,0,11,0,11,0,11];
      assert.equal(review.controls.length, expectedBsps.length);
      repairs.allControls = review.controls.map(control => {
        const {name,index,position,bsps,minClearance,maxClearance,footSamples,supportedSamples} = control;
        assert.deepEqual(bsps, [expectedBsps[index]], name);
        assert.ok(footSamples > 0 && supportedSamples === footSamples, name);
        const courtControl = shelteredCourt && [1, 3, 7, 11].includes(index);
        assert.ok(minClearance >= -0.002 && maxClearance <= (courtControl ? 0.065 : 0.04), name);
        return {name,index,position,bsp:bsps[0],footSamples,minClearance,maxClearance};
      });
    }
  }
  if (iceExit || reviewReturn || compactLandings || gradeIceFields || integrated) {
    const review = integrated ? JSON.parse(execFileSync(switchInspector, ['--review-native-switch-floors', staged],
      {windowsHide:true,encoding:'utf8'})) : readFloors('--review-native-switch-floors', staged);
    assert.equal(review.cacheSha256, mapSha256);
    assert.equal(review.landings.length, 2 * repairs.physicalRoutes.bidirectional);
    assert.ok(review.landings.every(row => row.withinNativeFloorTolerance), JSON.stringify(review.landings.filter(row => !row.withinNativeFloorTolerance)));
    if (iceExit) repairs.exit.floor = review.landings.find(row=>row.switch==='bsp10,11');
    repairs.checkedLandingDirections = review.landings.length;
  }
  const receipt = islandDriver ? null : JSON.stringify({...mode,fileName,cacheSha256:mapSha256},null,2) + '\n';
  const readback = {
    mapSha256, receiptSha256:islandDriver ? null : hash(receipt), parentSha256, ...repairs,
    changedByteOffsets:differences, native
  };
  const briefingName = fileName.replace(/\.map$/, '.txt');
  const briefing = integrated ? await fs.readFile(path.join(path.dirname(parentPath),'megaworld_19_covenant_hub_walkup.txt')) :
    (refreshTerminals || covenantHubApproach || covenantSouthStart || extractionSharedFloor || spiritRepeat || spiritRecall || isolateTimberlineInsertion || connectExtractionCourt || integrateSpiritReturn) && await fs.readFile(parentPath.replace(/\.map$/i, '.txt'));
  if (briefing && !integrated && !refreshTerminals && !covenantHubApproach && !covenantSouthStart && !extractionSharedFloor) assert.equal(briefing.toString('utf8'), (spiritRepeat || spiritRecall || integrateSpiritReturn) ? 'Clear the landing zone.\n' : 'Clear the guards at Resupply.\n');
  for (const name of [fileName,...(islandDriver ? [] : [modeName]),evidenceName,...(briefing ? [briefingName] : [])]) {
    await assert.rejects(fs.lstat(path.join(destination, name)), {code:'ENOENT'});
  }
  await fs.copyFile(staged, path.join(destination,fileName), constants.COPYFILE_EXCL);
  if (!islandDriver) await fs.writeFile(path.join(destination,modeName),receipt,{flag:'wx'});
  await fs.writeFile(path.join(destination,evidenceName),JSON.stringify(readback,null,2)+'\n',{flag:'wx'});
  if (briefing) await fs.writeFile(path.join(destination,briefingName),briefing,{flag:'wx'});
  console.log(JSON.stringify(readback,null,2));
}, {reservationBytes:512 * 1024 ** 2});

