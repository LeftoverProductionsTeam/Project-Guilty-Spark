
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {runDevelopmentCommand, withDevelopmentWorkspace} from './native-qa-storage.mjs';
import {boardingShipOrigin, readBoardingRecipe, stageBoardingMaterials} from './megaworld-boarding-structure.mjs';

const exec = promisify(execFile);
const args = process.argv.slice(2);
const collisionReview = args[0] === '--boarding-collision-review';
const mergeBoarding = args[0] === '--boarding-extraction';
const connected = collisionReview || args[0] === '--boarding-tunnel';
const carousel = args[0] === '--carousel-junction';
if (connected || carousel || mergeBoarding) args.shift();
const [parent, second, third, fourth, haloTool, replayProject] = args.map(file => path.resolve(file));
const destination = carousel ? third : fourth;
assert.ok(destination && (!connected || collisionReview || haloTool) && (!mergeBoarding || haloTool && replayProject), mergeBoarding
  ? 'Pass --boarding-extraction, the sealed Extraction map, baked Boarding Action map, reviewed connector manifest, existing handoff folder, H1A Tool and the stage-17 replay project.'
  : carousel
  ? 'Pass --carousel-junction, the preserved map, the reviewed bundle directory and a private destination.'
  : 'Pass the compact map, the raised tags (or --boarding-tunnel and both reviewed manifests), private destination, and H1A Tool for the tunnel.');
const digest = data => createHash('sha256').update(data).digest('hex');
const scenario = 'levels/test/timberland/timberland';
const original = await fs.readFile(parent);
const parentSha = digest(original);
const boardingSourceSha = '5e1d99a9c5b967f6f3e4053c2afada3892150d4374036f3cbac7d9b314343735';
const boardingWorldSha = 'd2fee480bb283fb9d7afa0f87b1e344954e723f0cffee663548270e05f6732a0';
if (mergeBoarding) assert.equal(digest(await fs.readFile(second)),boardingWorldSha);
let boarding = mergeBoarding ? await readBoardingRecipe(third,boardingSourceSha)
  : connected ? await readBoardingRecipe(second,parentSha) : null;
const retained = connected ? await readBoardingRecipe(third,boarding.sourceCacheSha256) : null;
const carouselSpokes = [];
const carouselStructures = [];
if (carousel) {
  const loadShape = async (filePrefix, shape, expectedSlot) => {
    const receipt = JSON.parse(await fs.readFile(filePrefix + shape + '-native.json','utf8'));
    assert.equal(receipt.sourceCacheSha256,parentSha);
    assert.equal(receipt.slot,expectedSlot);
    const scopedTag = (tag, suffix) => {
      assert.match(tag,/^levels\/spark\/carousel_skyline\/[a-z0-9_/]+\.(bitmap|scenario_structure_bsp|shader_environment|shader_model|shader_transparent_[a-z_]+)$/);
      assert.ok(tag.endsWith(suffix));
    };
    scopedTag(receipt.bsp,'.scenario_structure_bsp');
    scopedTag(receipt.bitmap,'.bitmap');
    const bitmapBytes = await fs.readFile(filePrefix + shape + '.bitmap');
    assert.equal(digest(bitmapBytes), receipt.bitmapSha256);
    for (const {tag,original: sourceTag} of receipt.shaders) {
      scopedTag(tag,'.' + tag.split('.').at(-1));
      assert.ok(/^[a-z0-9/ _.\-]+$/i.test(sourceTag) && sourceTag.split('/').every(part => part && part !== '..' && part !== '.'));
    }
    return [expectedSlot,{...receipt, input:filePrefix + shape + '.scenario_structure_bsp', shape,
      path: receipt.bsp, sha:receipt.nativeSha256, bitmapBytes}];
  };
  for (const [slot, ground] of [[2,0],[8,9],[10,11]]) {
    const filePrefix = path.join(second, 'MegaWorld - Raised Carousel link ' + slot + (slot === 10 ? ' ' : ' unmodified-ground '));
    const manifest = filePrefix + 'connector-scenario.json';
    const recipe = JSON.parse(await fs.readFile(manifest,'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      throw Error(`Missing a reviewed Carousel approach for ground BSP ${ground} and connector ${slot}`, {cause:error});
    }));
    assert.equal(recipe.sourceCacheSha256,parentSha);
    assert.deepEqual(recipe.translation,[0,0,55]);
    assert.equal(recipe.connector,slot);
    assert.equal(recipe.junction,3);
    assert.equal(recipe.entrance,null,'Carousel skyline preserves the original ground BSP');
    assert.deepEqual(recipe.switches.map(row => row.name),[`bsp${ground},${slot}`,`bsp${slot},${ground}`,`bsp${slot},3`,`bsp3,${slot}`]);
    carouselSpokes.push({slot, manifest, recipe});
    carouselStructures.push(await loadShape(filePrefix,'connector',slot));
  }
  const pairedRoom = path.join(second,'MegaWorld - Raised Carousel paired-room ');
  const room = JSON.parse(await fs.readFile(pairedRoom + 'connector-scenario.json','utf8'));
  assert.equal(room.sourceCacheSha256,parentSha);
  assert.equal(room.secondaryConnector,8);
  assert.deepEqual(room.assembly.tunnelPoints.slice(-2),carouselSpokes[0].recipe.assembly.tunnelPoints.slice(-2));
  const southMouth = JSON.parse(await fs.readFile(path.join(second,'MegaWorld - Raised Carousel link 8 connector-scenario.json'),'utf8'));
  assert.equal(southMouth.sourceCacheSha256,parentSha);
  assert.deepEqual(southMouth.assembly.tunnelPoints.slice(-2),carouselSpokes[1].recipe.assembly.tunnelPoints.slice(-2));
  carouselStructures.push(await loadShape(pairedRoom,'donor-entrance',3));
}
const boardingSlots = [[1,'entrance'],[6,'connector'],[7,'donor-entrance']];
const structures = new Map(carousel ? carouselStructures : mergeBoarding ?
  boardingSlots.map(([slot,shape]) => [slot,{shape}]) : boarding ? [
  [1, {input: boarding.filePrefix + 'entrance.scenario_structure_bsp', shape:'entrance', sha:'65c25d262bea130a1690d79972934a1b0b0d2dbf128db1c6d9a8cad88c41c1bb'}],
  [6, {input: retained.filePrefix + 'connector.scenario_structure_bsp', shape:'connector', sha:'8fe11a099fbc2cb89a8c979af6e8896c1f4dcb83eb33e1d638ebfda02792de1d'}],
  [7, {input: retained.filePrefix + 'donor-entrance.scenario_structure_bsp', shape:'donor-entrance', sha:'9594670e9eba32f71171cec1d8aa0af1945e54e1ab08a6be1e1ad0a829233ff1'}],
] : [
  [3, {input: second, path: 'levels/spark/retained/entrance.scenario_structure_bsp', sha: '22c9f40dbde27d94378a8d198a941cf327f2a69e0d3e2163415264f68bfc2653'}],
  [7, {input: third, path: 'gsbsp_74e945e1_1/levels/test/boardingaction/boardingaction.scenario_structure_bsp', sha: '47960bc35d35927fe3fba31482bab733d0fd7a3dcb3437f7d80cd2364044ca83'}],
]);
const southShift = mergeBoarding ? -144 : 0;
const delta = carousel ? [0,0,55] : boarding ? [0,208 + southShift,90] : [0,0,512];
const elevated = carousel ? 1 << 3 : boarding ? 1 << 7 : (1 << 3) | (1 << 7);
if (boarding) assert.deepEqual(boarding.translation,[0,208,90]);
if (retained) {
  assert.deepEqual(boarding.switches, retained.switches);
  for (const shape of ['connector','donor-entrance']) {
    for (const suffix of ['.jms','-materials.json'])
      assert.equal(boarding.sources[shape+suffix],retained.sources[shape+suffix]);
  }
}

const objectBlocks = [
  ['scenery',0x210,72], ['bipeds',0x228,120], ['vehicles',0x240,120], ['equipment',0x258,40],
  ['weapons',0x270,92], ['machines',0x294,64], ['controls',0x2ac,64],
  ['light_fixtures',0x2c4,88], ['sound_scenery',0x2dc,40],
];

// The loose-tag extractor does not retain the compiled MCC scenario object mask.
function compiledScenario(buffer) {
  assert.equal(buffer.readUInt32LE(4), 13);
  const base = buffer.readUInt32LE(16), end = base + buffer.readUInt32LE(20);
  assert.ok(end <= buffer.length && buffer.readUInt32LE(base + 36) === 0x74616773);
  const address = buffer.readUInt32LE(base) - 40;
  const pointer = (at, size) => {
    const offset = base + buffer.readUInt32LE(at) - address;
    assert.ok(offset >= base && offset + size <= end, 'Invalid compiled tag pointer');
    return offset;
  };
  const count = buffer.readUInt32LE(base + 12);
  const datum = buffer.readUInt32LE(base + 4);
  assert.ok((datum & 0xffff) < count);
  const row = pointer(base, 32 * count) + 32 * (datum & 0xffff);
  assert.equal(buffer.readUInt32LE(row + 12), datum);
  assert.equal(buffer.toString('ascii', row, row + 4), 'rncs');
  const tag = pointer(row + 20, 0x5b0);
  return (offset, stride) => {
    const count = buffer.readUInt32LE(tag + offset);
    assert.ok(count <= 8192);
    const start = count ? pointer(tag + offset + 4, count * stride) : 0;
    return Array.from({length: count}, (_, index) => buffer.subarray(start + index * stride, start + (index + 1) * stride));
  };
}

assert.equal(parentSha,mergeBoarding ? 'da29fc89a9926bcf1fa9fbbc7ecea3ba4fc2bf0ec463a07c66151348d96f5a4c'
  : carousel ? boardingWorldSha : boardingSourceSha);
const retainsRoutes = Boolean(boarding || carousel);
const modeBytes = await fs.readFile(parent.replace(/\.map$/,'.spark-mode.json'));
const mode = JSON.parse(modeBytes);
assert.equal(mode.cacheSha256,parentSha);
if (mergeBoarding) {
  assert.equal(digest(modeBytes),'c69e452aff9f8588b4a164696efdb7c899f51eac04478bdc4ba830c9b3df00b7');
  assert.equal(mode.extractionPools.length,19);
} else {
  for (const structure of structures.values()) {
    structure.bytes = await fs.readFile(structure.input);
    assert.equal(digest(structure.bytes),structure.sha);
  }
}
assert.ok((await fs.lstat(destination)).isDirectory());
const rows = compiledScenario(original);
const point = (row, at) => [0,4,8].map(offset => row.readFloatLE(at + offset));
const positions = [];
const add = (block, row, rowIndex, offset, mask = 0) => {
  positions.push({field: block + '[' + rowIndex + '].position', xyz: point(row, offset), mask});
};
for (const [block, offset, stride] of objectBlocks) {
  rows(offset, stride).forEach((row, i) => {
    if (row.readUInt16LE(0) !== 0xffff)
      add(block, row, i, 8, row.readUInt16LE(32));
  });
}
const positionsByBlock = [
  ['player_starting_locations', 0x354, 52, 0],
  ['netgame_flags', 0x378, 148, 0],
  ['netgame_equipment', 0x384, 144, 64],
];
rows(0x354,52).forEach((row,i) => {
  const slot = row.readUInt16LE(18);
  assert.ok(slot < 14 || slot === 0xffff, 'Unexpected start BSP');
  add('player_starting_locations',row,i,0,slot === 0xffff ? 0 : 1 << slot);
});
rows(0x378,148).forEach((row,i) => add('netgame_flags',row,i,0));
rows(0x384,144).forEach((row,i) => add('netgame_equipment',row,i,64));

await withDevelopmentWorkspace('megaworld-raised-native-preview', async context => {
  const {directory} = context;
  const tags = path.join(directory,'tags');
  const source = path.join(directory,'source');
  await fs.mkdir(tags);
  await fs.mkdir(source);
  const linux = file => {
    assert.match(file,/^[A-Za-z]:[\\/]/);
    return '/mnt/' + file[0].toLowerCase() + file.slice(2).replaceAll('\\','/');
  };
  const nativeRoot = linux(path.resolve('tools/invader-mcc-placement'));
  const win = tool => path.resolve('tools/invader', 'invader-' + tool + '.exe');
  const run = (tool, args, options) => runDevelopmentCommand('wsl.exe',['--exec',nativeRoot + '/' + tool,...args],context,options);
  const capture = async (program, args) => (await exec(program,args,{cwd:directory,windowsHide:true,maxBuffer:16*1024**2})).stdout.trim();
  const edit = (root,args) => capture('wsl.exe',['--exec',nativeRoot + '/invader-edit','-t',linux(root),...args,scenario + '.scenario']);
  const query = async (root,field) => (await edit(root,['-G',field])).split(/\r?\n/);
  const ownersInput = path.join(directory,'placement-points.json');
  await fs.writeFile(ownersInput, JSON.stringify(positions.map(r => r.xyz)));
  const cargoHome = path.resolve('.toolchain/cargo');
  const bin = path.join(cargoHome, 'bin');
  const rust = {...context,env:{...context.env,CARGO_HOME:cargoHome,RUSTUP_HOME:path.resolve('.toolchain/rustup'),
    PATH:bin+path.delimiter+process.env.PATH,CARGO_PROFILE_DEV_DEBUG:'0',CARGO_INCREMENTAL:'0'}};
  const [compile, extraction] = await Promise.allSettled([
    runDevelopmentCommand(path.join(bin,'cargo.exe'),['build','--offline','--locked','-p','spark-core','--example','qa_bsp_assembly',...(carousel || mergeBoarding || (connected && !collisionReview) ? ['--example','qa_bsp_mesh'] : [])],rust),
    runDevelopmentCommand(win('extract'),['-t',tags,parent],context,{stdio:['ignore','ignore','inherit']}),
  ]);
  if (compile.status === 'rejected') throw compile.reason;
  if (extraction.status === 'rejected') throw extraction.reason;
  const readOwners = async (map, input) => JSON.parse(await capture(
    path.join(context.env.CARGO_TARGET_DIR,'debug/examples/qa_bsp_assembly.exe'),
    ['--review-bsp-point-owners',map,input],
  ));
  const ownership = await readOwners(parent, ownersInput);
  assert.equal(ownership.cacheSha256,parentSha);
  assert.equal(ownership.owners.length,positions.length);
  const sharedLandings = [];
  const boardingLandingFields = new Set(boarding ? ['scenery[678].position','netgame_flags[557].position','netgame_flags[558].position'] : []);
  const moves = positions.flatMap((placement, index) => {
    const geometric = ownership.owners[index];
    const mask = placement.mask || geometric;
    if (boardingLandingFields.has(placement.field)) {
      assert.ok(mask & (1 << 6 | 1 << 7), 'Unexpected old ship landing owner: '+placement.field);
      return [{...placement,elevatedOwner:elevated,xyz:placement.xyz.map((value,i) => value+delta[i])}];
    }
    if (!(mask & elevated)) return [];
    const owner = mask & geometric;
    if ((mask & ~elevated) && !owner) {
      throw Error('Unresolved cross-layer placement owner: ' + placement.field);
    }
    if ((mask & ~elevated) && (owner & elevated) && (owner & ~elevated)) {
      // Keep shared switch-landing placements on the verified lower floor.
      // Their elevated copies can be planned when both mouths are connected.
      sharedLandings.push(placement.field);
      return [];
    }
    if ((mask & ~elevated) && !(owner & elevated)) return [];
    return [{...placement, elevatedOwner:mask & elevated, xyz:placement.xyz.map((value,i) => value+delta[i])}];
  });
  if (carousel) assert.ok(moves.some(row => row.elevatedOwner === 8));
  else assert.ok(moves.some(r => r.elevatedOwner === 128) && (boarding || moves.some(r => r.elevatedOwner === 8)));
  if (boarding) assert.ok([...boardingLandingFields].every(field => moves.some(move => move.field === field)));
  let staged = connected ? await stageBoardingMaterials(boarding,
    [...structures.values()].map(row => row.shape),tags,directory,!collisionReview) : null;
  const paths = (await query(tags,'structure_bsps[*].structure_bsp')).map(p => p.replaceAll('\\','/').toLowerCase());
  assert.equal(paths.length,14);
  let nativeBoardingManifest = mergeBoarding ? third : second;
  if (mergeBoarding) {
    await stageBakedBoardingTags();
    nativeBoardingManifest = await authorSouthBoardingConnector();
    staged = await stageBoardingMaterials(boarding,['connector'],tags,directory);
  }
  const edits = moves.map(({field,xyz}) => ['-S',field,xyz.join(',')]);
  for (const [slot, structure] of structures) {
    if (carousel) {
      for (const shader of structure.shaders) {
        const staged = path.join(tags,shader.tag);
        await fs.mkdir(path.dirname(staged),{recursive:true});
        await fs.copyFile(path.join(tags,shader.original),staged,1);
      }
      await fs.mkdir(path.dirname(path.join(tags,structure.bitmap)),{recursive:true});
      await fs.writeFile(path.join(tags,structure.bitmap),structure.bitmapBytes,{flag:'wx'});
      paths[slot] = structure.path;
      edits.push(['-S','structure_bsps['+slot+'].structure_bsp',structure.path]);
    } else if (boarding) {
      structure.name = mergeBoarding && structure.shape === 'connector' ? 'boarding_skyline_south'
        : 'boarding_skyline_' + structure.shape.replaceAll('-','_');
      structure.path = 'levels/spark/skyline/' + structure.name + '.scenario_structure_bsp';
      paths[slot] = structure.path;
      edits.push(['-S','structure_bsps['+slot+'].structure_bsp',structure.path.replaceAll('/','\\')]);
      await fs.mkdir(path.dirname(path.join(tags,structure.path)),{recursive:true});
    } else {
      assert.equal(paths[slot],structure.path);
    }
    if (!mergeBoarding) await fs.writeFile(path.join(tags,structure.path),structure.bytes);
  }
  const triggers = await query(tags,'trigger_volumes[*].name');
  const corners = await query(tags,'trigger_volumes[*].starting_corner');
  const editedRoutes = carousel ? carouselSpokes.flatMap(({recipe}) => recipe.switches) : boarding?.switches;
  const switches = editedRoutes ? editedRoutes.map(row => {
    const index = triggers.indexOf(row.name);
    assert.ok(index >= 0 && index === triggers.lastIndexOf(row.name),row.name);
    return {...row,index};
  }) : triggers.flatMap((name,index) => {
    const route = /^bsp(\d+),(\d+)$/.exec(name);
    if (!route) return [];
    const raisedSource = structures.has(Number(route[1]));
    const raisedDestination = structures.has(Number(route[2]));
    if (raisedSource === raisedDestination) return [];
    const xyz = corners[index].split(',').map(Number);
    if (raisedSource) xyz[2] += delta[2];
    return [{name,index,xyz,raisedSource}];
  });
  assert.equal(switches.length,carousel ? 12 : boarding ? 4 : 8);
  const switchFields = {corner:'starting_corner',forward:'rotation_vector_forward',up:'rotation_vector_up',dimensions:'ending_corner_offset'};
  for (const {name,index,xyz,raisedSource,geometry} of switches) {
    if (geometry) {
      const prefix = 'trigger_volumes['+index+'].';
      for (const [key, field] of Object.entries(switchFields))
        edits.push(['-S',prefix+field,geometry[key].join(',')]);
      continue;
    }
    // Until the approaches are rebuilt, a ground switch must not send a
    // player to an empty coordinate at the old altitude.
    edits.push(['-S','trigger_volumes['+index+'].name','draft_' + name]);
    if (raisedSource)
      edits.push(['-S','trigger_volumes['+index+'].starting_corner',xyz.join(',')]);
  }
  for (let i=0;i<edits.length;i+=75)
    await edit(tags,edits.slice(i,i+75).flat());
  if (carousel) {
    const structure = structures.get(3);
    const skyValues = await capture(win('edit'),['-t',tags,'-G','clusters[*].sky',structure.path]);
    await relocateBakedBsp(structure.path,structure.bitmap,structure.origin,skyValues);
  }
  if (mergeBoarding || connected && !collisionReview) {
    await fs.mkdir(path.join(directory,'data'));
    const bakeName = 'levels/test/timberland/skyline_bake';
    const limits = [['skies',8],['netgame_flags',200],['player_starting_locations',256],['netgame_equipment',200]];
    const scenarioPath = path.join(tags,scenario+'.scenario');
    const originalScenario = digest(await fs.readFile(scenarioPath));
    const trim = [];
    for (const [block,limit] of limits) {
      const count = Number(await edit(tags,['-C',block]));
      assert.ok(Number.isInteger(count));
      if (count > limit) trim.push('-E',block+'['+limit+'-'+(count-1)+']');
    }
    await edit(tags,[...trim,'-O',bakeName+'.scenario']);
    for (const structure of structures.values()) {
      if (mergeBoarding && structure.shape !== 'connector') continue;
      const nativePath = path.join(tags,structure.path);
      if (mergeBoarding || structure.shape !== 'connector') {
        const source = path.join(directory,'data/levels/spark/skyline/models',structure.name+'.jms');
        await fs.mkdir(path.dirname(source),{recursive:true});
        await fs.writeFile(source,staged.get(structure.shape),{flag:'wx'});
        if (!mergeBoarding) {
          assert.equal(digest(await fs.readFile(nativePath)),structure.sha);
          await fs.unlink(nativePath);
        }
        await runDevelopmentCommand(haloTool,['structure','levels\\spark\\skyline',structure.name,'true'],
          context,{cwd:directory,stdio:['ignore','ignore','inherit']});
        const surfaces = await capture(win('edit'),['-t',tags,'-C','surfaces',structure.path]);
        const expected = structure.shape === 'entrance' ? 9270 : 7165;
        if (mergeBoarding) assert.ok(Number(surfaces) >= 12,'New native connector has no usable surfaces');
        else assert.equal(Number(surfaces),expected,'Unexpected native face inventory for '+structure.path);
      }
      if (structure.shape === 'donor-entrance') {
        const spaceSky = (await query(tags,'skies[4].sky'))[0].replaceAll('\\','/');
        assert.equal(spaceSky,'gsbsp_74e945e1_1/levels/test/boardingaction/boardingaction space.sky');
        // The JMS compiler chooses sky zero for the new cluster. Keep the
        // retained ship's native space sky in the reviewed scenario.
        const clusters = await capture(win('edit'),['-t',tags,'-C','clusters',structure.path]);
        assert.equal(Number(clusters),1);
        await capture(win('edit'),['-t',tags,'-S','clusters[0].sky','4',structure.path]);
      }
      const beforeBake = digest(await fs.readFile(nativePath));
      const slots = await capture(win('edit'),['-t',tags,'-G','clusters[*].sky',structure.path]);
      assert.ok(slots && slots.split(/\r?\n/).map(Number).every(slot => slot === -1 || slot === 65535 || slot >= 0 && slot < 8));
      let alias = 'levels/spark/skyline/shaders/gsconnectorf289487fx.shader_environment';
      if (mergeBoarding) {
        const shader = await capture(win('edit'),['-t',tags,'-G','lightmaps[*].materials[*].shader',structure.path]);
        const candidates = [...new Set(shader.split(/\r?\n/).map(value => value.replaceAll('\\','/')))];
        assert.equal(candidates.length,1,'Expected one render material on the enclosed south approach');
        alias = candidates[0];
        assert.match(alias,/^levels\/spark\/skyline\/shaders\/[a-z0-9_]+\.shader_environment$/);
      }
      const aliasFile = path.join(tags,alias);
      const originalShader = structure.shape === 'connector' ? await fs.readFile(aliasFile) : null;
      try {
        if (originalShader) {
          const power = Number(await capture(win('edit'),['-t',tags,'-G','power',alias]));
          assert.ok(Number.isFinite(power) && power >= 0);
          if (!power) await capture(win('edit'),['-t',tags,'-S','power','1','-S','color_of_emitted_light','1,1,1',alias]);
        }
        await runDevelopmentCommand(haloTool,['lightmaps',bakeName.replaceAll('/','\\'),structure.name,'0','0.1'],
          context,{cwd:directory});
      } finally {
        if (originalShader) await fs.writeFile(aliasFile,originalShader);
      }
      const baked = await fs.readFile(nativePath);
      if (digest(baked) === beforeBake) {
        const witness = path.join(directory,'skyline_bake_'+structure.name+'_lightmaps_errors.wrl');
        const info = await fs.stat(witness).catch(() => null);
        if (info?.isFile() && info.size < 256*1024)
          console.error((await fs.readFile(witness,'utf8')).slice(0,3000));
        throw Error('Lighting did not update '+structure.path);
      }
      const bitmap = (await capture(win('edit'),['-t',tags,'-G','lightmaps_bitmap',structure.path])).replaceAll('\\','/');
      assert.match(bitmap,/^levels\/spark\/skyline\/boarding_skyline_[a-z_]+\.bitmap$/);
      assert.ok((await fs.stat(path.join(tags,bitmap))).size > 64,'Native lightmap bitmap is missing');
      if (structure.shape !== 'donor-entrance') continue;

      await relocateBakedBsp(structure.path,bitmap,boardingShipOrigin,slots);
    }
    assert.equal(digest(await fs.readFile(scenarioPath)),originalScenario);
  }
  async function stageBakedBoardingTags() {
    const bundle = path.join(directory,'baked-boarding');
    await fs.mkdir(bundle);
    const relocated = path.join(directory,'raised-boarding-south.map');
    await runDevelopmentCommand(path.join(context.env.CARGO_TARGET_DIR,'debug/examples/qa_bsp_mesh.exe'),
      ['--translate-retained-bsp-extraction-input',second,relocated,'7','0',String(southShift),'0'],context);
    await run('invader-extract',['-t',linux(bundle),'-s','levels/spark/skyline/*',linux(relocated)],
      {stdio:['ignore','ignore','inherit']});
    const prefix = 'levels/spark/skyline';
    const sky = (await query(tags,'skies[4].sky'))[0].replaceAll('\\','/').toLowerCase();
    assert.equal(sky,'gsbsp_74e945e1_1/levels/test/boardingaction/boardingaction space.sky');
    const baseHashes = new Map([[1,'4bb2ce7e5528'],[6,'7747e8c3e352'],[7,'4500ddfdbcb9']]);
    for (const [slot,shape] of boardingSlots) {
      const tag = prefix+'/boarding_skyline_'+shape.replaceAll('-','_')+'.scenario_structure_bsp';
      assert.ok(digest(await fs.readFile(path.join(tags,paths[slot]))).startsWith(baseHashes.get(slot)),
        'The Extraction ground layer no longer matches the original Boarding Action assembly');
      assert.ok((await fs.stat(path.join(bundle,tag))).isFile(),'Missing baked structure '+tag);
    }
    await fs.mkdir(path.join(tags,'levels/spark'),{recursive:true});
    await fs.cp(path.join(bundle,prefix),path.join(tags,prefix),{recursive:true,force:false,errorOnExist:true});
  }
  async function authorSouthBoardingConnector() {
    const qa = name => path.join(context.env.CARGO_TARGET_DIR,'debug/examples',name+'.exe');
    const shifted = path.join(directory,'original-boarding-south.map');
    await runDevelopmentCommand(qa('qa_bsp_mesh'),
      ['--translate-retained-bsp-extraction-input',parent,shifted,'7',...delta.map(String)],context);
    const originalProject = JSON.parse(await fs.readFile(replayProject,'utf8'));
    const sourcePath = path.join(directory,'boarding-south.gsproject');
    const output = path.join(directory,'south-source');
    // Keep the ground landing and level deck approach. Extend the last
    // flat approach with the ship so the deck orientation also stays intact.
    const plan = structuredClone(boarding.assembly);
    plan.translation[1] += southShift;
    for (const point of plan.tunnelPoints.slice(3)) point[1] += southShift;
    assert.ok(originalProject.inheritedBspConnections.length >= 16 && originalProject.bspAssembly);
    const shiftedSource = {...originalProject.source,originalPath:parent,preservedPath:shifted,
      sha256:digest(await fs.readFile(shifted)),archive:null,resourceDirectory:null,resourceSha256:{}};
    const project = {...originalProject,source:shiftedSource,
      inheritedBspConnections:[...originalProject.inheritedBspConnections,originalProject.bspAssembly],bspAssembly:plan};
    await fs.writeFile(sourcePath,JSON.stringify(project),{flag:'wx'});
    const repairPath = path.join(directory,'south-entrance-repair.json');
    await fs.writeFile(repairPath,JSON.stringify(boarding.repair),{flag:'wx'});
    await runDevelopmentCommand(qa('qa_bsp_assembly'),
      ['--export-intact-connector',sourcePath,output,'6','7','--open-entrances',repairPath],context);
    const manifest = path.join(output,'connector-scenario.json');
    const reviewed = JSON.parse(await fs.readFile(manifest,'utf8'));
    assert.deepEqual(reviewed.switches.slice(0,2),boarding.switches.slice(0,2),'South relocation must retain both ground switches');
    const sources = {};
    for (const name of ['connector.jms','connector-materials.json'])
      sources[name] = digest(await fs.readFile(path.join(output,name)));
    const proof = {...boarding,...reviewed,assembly:plan,translation:delta,sources,filePrefix:output+path.sep};
    await fs.writeFile(manifest,JSON.stringify(proof));
    boarding = proof;
    return manifest;
  }
  // Pack the local bake by itself so the native relocator can move its planes,
  // vertices and bounds together without changing its bitmap chart indices.
  async function relocateBakedBsp(tag,bitmap,origin,slots) {
      assert.ok(Array.isArray(origin) && origin.length === 3 && origin.every(Number.isFinite));
      const isolated = 'levels/spark/skyline/skyline_lightframe';
      const isolatedArgs = ['-N','-S','type','multiplayer','-I','structure_bsps','1','end',
        '-S','structure_bsps[0].structure_bsp',tag];
      const usedSkies = slots.split(/\r?\n/).map(Number).filter(slot => slot >= 0 && slot < 8);
      if (usedSkies.length) {
        const skies = await query(tags,'skies[*].sky');
        const count = Math.max(...usedSkies) + 1;
        isolatedArgs.push('-I','skies',String(count),'end');
        for (let i=0;i<count;i++) isolatedArgs.push('-S','skies['+i+'].sky',skies[i].replaceAll('\\','/'));
      }
      await capture('wsl.exe',['--exec',nativeRoot+'/invader-edit','-t',linux(tags),...isolatedArgs,isolated+'.scenario']);
      await run('invader-build',['-g','mcc-cea','-S','data','-d',linux(source),'-t',linux(tags),
        '-m',linux(directory),'--resource-usage','none',isolated],{stdio:['ignore','ignore','inherit']});
      const packed = path.join(directory,'skyline_lightframe.map');
      const relocated = path.join(directory,'skyline_relocated.map');
      await runDevelopmentCommand(path.join(context.env.CARGO_TARGET_DIR,'debug/examples/qa_bsp_mesh.exe'),
        ['--translate-retained-bsp-extraction-input',packed,relocated,'0',...origin.map(String)],context);
      const shipReadback = path.join(directory,'ship-readback');
      await fs.mkdir(shipReadback);
      await run('invader-extract',['-t',linux(shipReadback),'-s',tag,linux(relocated)]);
      const worldTag = path.join(shipReadback,tag);
      const ref = (await capture(win('edit'),['-t',shipReadback,'-G','lightmaps_bitmap',tag])).replaceAll('\\','/');
      assert.equal(ref,bitmap,'Relocation changed the native lightmap binding');
      await fs.copyFile(worldTag,path.join(tags,tag));
  }
  await runDevelopmentCommand(win('recover'),['-O','-t',tags,'-d',source,scenario+'.scenario'],context);
  const hscPath = path.join(source,path.dirname(scenario),'scripts','extracted.hsc');
  const normalizeHsc = text => text.replaceAll('\r\n','\n')
    .replace(/^[ \t]*generated by Invader [0-9][0-9a-z.]*\n/m,'')
    .replaceAll('(ai_set_team pt_pelican_pilot/source_squad none)','(ai_set_team pt_pelican_pilot/source_squad default)').trim();
  let expectedScript;
  if (mergeBoarding) {
    expectedScript = normalizeHsc(await fs.readFile(hscPath,'utf8'));
    assert.equal((expectedScript.match(/\(object_cannot_take_damage \(ai_actors pt_/g) ?? []).length,2);
    await fs.writeFile(hscPath,expectedScript+'\n');
  }
  await run('invader-build',['-g','mcc-cea','-S','data','-d',linux(source),'-t',linux(tags),'-m',linux(directory),'--resource-usage','none',scenario]);
  const compiled = path.join(directory,'timberland.map');
  const bytes = await fs.readFile(compiled);
  const compiledRows = compiledScenario(bytes);
  const movedByField = new Map(moves.map(placement => [placement.field, placement]));
  for (const [block, offset, stride] of objectBlocks) {
    const before = rows(offset,stride), after = compiledRows(offset,stride);
    assert.equal(after.length,before.length);
    for (const [index, prior] of before.entries()) {
      const entry = after[index];
      const expected = Buffer.from(prior.subarray(0,32));
      const move = movedByField.get(block+'['+index+'].position');
      if (move) move.xyz.forEach((value,axis) => expected.writeFloatLE(value,8+axis*4));
      assert.deepEqual(entry.subarray(0,32),expected,block+' placement '+index);
      entry.writeUInt16LE(move ? move.elevatedOwner : retainsRoutes ? prior.readUInt16LE(32) : prior.readUInt16LE(32) & ~elevated,32);
    }
  }
  for (const [block, offset, stride, positionOffset] of positionsByBlock) {
    const before = rows(offset, stride), after = compiledRows(offset, stride);
    assert.equal(after.length, before.length, block);
    for (const [index, prior] of before.entries()) {
      const entry = after[index];
      const field = block + '[' + index + '].position';
      const expected = (movedByField.get(field)?.xyz ?? point(prior, positionOffset)).map(Math.fround);
      assert.deepEqual(point(entry, positionOffset), expected, field);
      if (block === 'player_starting_locations')
        assert.equal(entry.readUInt16LE(18), prior.readUInt16LE(18), field + ' BSP');
    }
  }
  const switchRows = read => read(0x39c, 8).map(row => [0,2,4,6].map(at => row.readUInt16LE(at)));
  assert.deepEqual(switchRows(compiledRows), retainsRoutes ? switchRows(rows) : switchRows(rows).filter(([,from,to]) => !structures.has(from) && !structures.has(to)),
    'Rebuild changed a retained physical BSP transition');
  // Retained structures must round-trip byte for byte. H1A and Invader
  // serialize compiled structures differently, so also compare their native fields.
  await fs.writeFile(compiled,bytes);
  await runDevelopmentCommand(win('crc'),['-f',compiled],context);
  const readback = path.join(directory,'readback');
  await fs.mkdir(readback);
  await run('invader-extract',['-t',linux(readback),'-s','*.scenario','-s','*.scenario_structure_bsp',linux(compiled)]);
  const rebuilt = new Set(retainsRoutes ? [...structures.values()].map(row => row.path) : []);
  const structureFields = [
    'world_bounds_x','world_bounds_y','world_bounds_z','vehicle_floor','vehicle_ceiling',
    'collision_materials[*].shader',
    'collision_bsp[0].bsp3d_nodes[*].plane','collision_bsp[0].bsp3d_nodes[*].back_child','collision_bsp[0].bsp3d_nodes[*].front_child',
    'collision_bsp[0].planes[*].plane','collision_bsp[0].leaves[*].flags.contains_double_sided_surfaces',
    'collision_bsp[0].leaves[*].bsp2d_reference_count','collision_bsp[0].leaves[*].first_bsp2d_reference',
    'collision_bsp[0].bsp2d_references[*].plane','collision_bsp[0].bsp2d_references[*].bsp2d_node',
    'collision_bsp[0].bsp2d_nodes[*].plane','collision_bsp[0].bsp2d_nodes[*].left_child','collision_bsp[0].bsp2d_nodes[*].right_child',
    'collision_bsp[0].surfaces[*].plane','collision_bsp[0].surfaces[*].first_edge',
    ...['two_sided','invisible','climbable','breakable'].map(flag => 'collision_bsp[0].surfaces[*].flags.'+flag),
    'collision_bsp[0].surfaces[*].material',
    ...['start_vertex','end_vertex','forward_edge','reverse_edge','left_surface','right_surface'].map(field => 'collision_bsp[0].edges[*].'+field),
    'collision_bsp[0].vertices[*].point','collision_bsp[0].vertices[*].first_edge',
    'surfaces[*].vertex0_index','surfaces[*].vertex1_index','surfaces[*].vertex2_index',
    'lightmaps[*].materials[*].shader','lightmaps[*].materials[*].surfaces','lightmaps[*].materials[*].surface_count',
    'lightmaps[*].materials[*].rendered_vertices_count','clusters[*].sky',
  ];
  for (const tag of paths) {
    const before = digest(await fs.readFile(path.join(tags,tag)));
    const after = digest(await fs.readFile(path.join(readback,tag)));
    if (before === after) continue;
    assert.ok(rebuilt.has(tag),'Unrelated BSP changed: '+tag);
    const fieldValues = (root,field) => capture(win('edit'),['-t',root,'-G',field,tag]);
    for (const field of structureFields) {
      const expected = digest(await fieldValues(tags,field));
      const compiled = digest(await fieldValues(readback,field));
      assert.equal(compiled,expected,tag+' '+field);
    }
  }
  const actualNames = await query(readback,'trigger_volumes[*].name');
  assert.deepEqual(actualNames,retainsRoutes ? triggers : triggers.map((name,index) => switches.some(row => row.index === index) ? 'draft_'+name : name));
  if (retainsRoutes) {
    const actualPaths = (await query(readback,'structure_bsps[*].structure_bsp')).map(p => p.replaceAll('\\','/').toLowerCase());
    assert.deepEqual(actualPaths,paths);
    for (const {index,geometry} of switches) {
      for (const [key,field] of Object.entries(switchFields)) {
        const [raw] = await query(readback,'trigger_volumes['+index+'].'+field);
        const read = raw.split(',').map(Number);
        assert.ok(read.length === 3 && read.every((value,i) => Math.abs(value-geometry[key][i]) <= 0.0002),field+' '+index);
      }
    }
  }
  for (const field of ['crc32_mismatched','is_protected','stub_count'])
    assert.match(await capture('wsl.exe',['--exec',nativeRoot+'/invader-info','-T',field,linux(compiled)]),/^(0|false)$/);
  if (mergeBoarding) {
    for (const field of [
      'encounters[*].name','encounters[*].manual_bsp_index','encounters[*].team_index',
      'encounters[*].squads[*].starting_locations[*].position','encounters[*].squads[*].move_positions[*].position',
      'encounters[*].firing_positions[*].position','command_lists[*].name','command_lists[*].manual_bsp_index',
      'command_lists[*].points[*].position','command_lists[*].commands[*].atom_type',
      'device_groups[*].name','netgame_equipment[*].item_collection',
    ]) assert.deepEqual(await query(readback,field),await query(tags,field),field);
    const rebuiltSource = path.join(directory,'rebuilt-source');
    await fs.mkdir(rebuiltSource);
    await runDevelopmentCommand(win('recover'),['-O','-t',readback,'-d',rebuiltSource,scenario+'.scenario'],context);
    const outputScript = path.join(rebuiltSource,path.relative(source,hscPath));
    assert.equal(normalizeHsc(await fs.readFile(outputScript,'utf8')),expectedScript,'Extraction HaloScript changed');
    const movedInput = path.join(directory,'boarding-placement-readback.json');
    await fs.writeFile(movedInput,JSON.stringify(moves.map(row => row.xyz)),{flag:'wx'});
    const accepted = await readOwners(compiled,movedInput);
    assert.equal(accepted.owners.length,moves.length);
    for (const [index,mask] of accepted.owners.entries())
      assert.ok((mask & elevated) || boardingLandingFields.has(moves[index].field),'Moved placement missed raised Boarding Action: '+moves[index].field);
  }
  if (boarding) {
    await runDevelopmentCommand(path.join(context.env.CARGO_TARGET_DIR,'debug/examples/qa_bsp_assembly.exe'),
      ['--verify-rebuilt-connector',compiled,'--review-manifest',nativeBoardingManifest,'6','7'],context);
  }
  if (carousel) {
    const movedInput = path.join(directory,'carousel-placement-readback.json');
    await fs.writeFile(movedInput,JSON.stringify(moves.map(row => row.xyz)),{flag:'wx'});
    const accepted = await readOwners(compiled,movedInput);
    assert.equal(accepted.owners.length,moves.length);
    for (const [index,mask] of accepted.owners.entries())
      assert.ok(mask & elevated, 'Moved placement is outside raised Carousel: ' + moves[index].field);
  }
  for (const {slot,manifest} of carouselSpokes)
    await runDevelopmentCommand(path.join(context.env.CARGO_TARGET_DIR,'debug/examples/qa_bsp_assembly.exe'),
      ['--verify-junction-spoke',compiled,'--review-manifest',manifest,String(slot),'3'],context);
  const saved = await fs.readFile(compiled);
  const name = mergeBoarding ? 'megaworld_19_extraction_skyline' : carousel ? 'megaworld_19_carousel_skyline' : collisionReview ? 'megaworld_19_boarding_collision_review'
    : boarding ? 'megaworld_19_boarding_skyline' : 'megaworld_19_raised_regions_preview';
  const receipt = JSON.stringify({...mode, cacheSha256:digest(saved), fileName:name+'.map'},null,2) + '\n';
  const mapPath = path.join(destination,name+'.map');
  const receiptPath = path.join(destination,name+'.spark-mode.json');
  await fs.writeFile(receiptPath,receipt,{flag:'wx'});
  try {
    await fs.copyFile(compiled,mapPath,1);
  } catch (error) {
    await fs.unlink(receiptPath);
    throw error;
  }
  console.log(JSON.stringify({
    sha256:digest(saved),movedPlacements:moves.length,sharedLandings,collisionReview,
    physicalConnections:retainsRoutes ? switches.map(row => row.name) : [],
    pendingConnections:retainsRoutes ? [] : switches.map(row => row.name),
  }));
},{reservationBytes:6*1024**3});
