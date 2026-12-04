
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {runDevelopmentCommand, withDevelopmentWorkspace} from './native-qa-storage.mjs';

const exec = promisify(execFile);
const [parent, carousel, boardingAction, destination] = process.argv.slice(2).map(p => path.resolve(p));
assert.ok(destination, 'Pass the compact MCC13 map, raised Carousel and Boarding Action tags, and an existing private playtest folder.');
const digest = data => createHash('sha256').update(data).digest('hex');
const scenario = 'levels/test/timberland/timberland';
const structures = new Map([
  [3, {input: carousel, path: 'levels/spark/retained/entrance.scenario_structure_bsp', sha: '22c9f40dbde27d94378a8d198a941cf327f2a69e0d3e2163415264f68bfc2653'}],
  [7, {input: boardingAction, path: 'gsbsp_74e945e1_1/levels/test/boardingaction/boardingaction.scenario_structure_bsp', sha: '47960bc35d35927fe3fba31482bab733d0fd7a3dcb3437f7d80cd2364044ca83'}],
]);
const lift = 512;
const elevated = (1 << 3) | (1 << 7);
const parentSha = '5e1d99a9c5b967f6f3e4053c2afada3892150d4374036f3cbac7d9b314343735';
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

const original = await fs.readFile(parent);
assert.equal(digest(original), parentSha);
const mode = JSON.parse(await fs.readFile(parent.replace(/\.map$/, '.spark-mode.json'), 'utf8'));
assert.equal(mode.cacheSha256, parentSha);
for (const structure of structures.values()) {
  structure.bytes = await fs.readFile(structure.input);
  assert.equal(digest(structure.bytes), structure.sha);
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
    runDevelopmentCommand(path.join(bin,'cargo.exe'),['build','--offline','--locked','-p','spark-core','--example','qa_bsp_assembly'],rust),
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
  const moves = positions.flatMap((placement, index) => {
    const geometric = ownership.owners[index];
    const mask = placement.mask || geometric;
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
    return [{...placement, elevatedOwner:mask & elevated, xyz:[...placement.xyz.slice(0,2),placement.xyz[2]+lift]}];
  });
  assert.ok(moves.some(r => r.elevatedOwner === 8) && moves.some(r => r.elevatedOwner === 128));
  const paths = (await query(tags,'structure_bsps[*].structure_bsp')).map(p => p.replaceAll('\\','/').toLowerCase());
  assert.equal(paths.length,14);
  for (const [slot, structure] of structures) {
    assert.equal(paths[slot], structure.path);
    await fs.writeFile(path.join(tags,structure.path),structure.bytes);
  }
  const triggers = await query(tags,'trigger_volumes[*].name');
  const corners = await query(tags,'trigger_volumes[*].starting_corner');
  const switches = triggers.flatMap((name,index) => {
    const route = /^bsp(\d+),(\d+)$/.exec(name);
    if (!route) return [];
    const raisedSource = structures.has(Number(route[1]));
    const raisedDestination = structures.has(Number(route[2]));
    if (raisedSource === raisedDestination) return [];
    const xyz = corners[index].split(',').map(Number);
    if (raisedSource) xyz[2] += lift;
    return [{name,index,xyz,raisedSource}];
  });
  assert.equal(switches.length,8);
  const edits = moves.map(({field,xyz}) => ['-S',field,xyz.join(',')]);
  for (const {name,index,xyz,raisedSource} of switches) {
    // Until the approaches are rebuilt, a ground switch must not send a
    // player to an empty coordinate at the old altitude.
    edits.push(['-S','trigger_volumes['+index+'].name','draft_' + name]);
    if (raisedSource)
      edits.push(['-S','trigger_volumes['+index+'].starting_corner',xyz.join(',')]);
  }
  for (let i=0;i<edits.length;i+=75)
    await edit(tags,edits.slice(i,i+75).flat());
  await runDevelopmentCommand(win('recover'),['-O','-t',tags,'-d',source,scenario+'.scenario'],context);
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
      if (move) expected.writeFloatLE(move.xyz[2],16);
      assert.deepEqual(entry.subarray(0,32),expected,block+' placement '+index);
      entry.writeUInt16LE(move ? move.elevatedOwner : prior.readUInt16LE(32) & ~elevated,32);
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
  assert.deepEqual(switchRows(compiledRows), switchRows(rows).filter(([,from,to]) => !structures.has(from) && !structures.has(to)),
    'Rebuild changed a retained physical BSP transition');
  // Independently check the two rebuilt structures and every retained structure.
  await fs.writeFile(compiled,bytes);
  await runDevelopmentCommand(win('crc'),['-f',compiled],context);
  const readback = path.join(directory,'readback');
  await fs.mkdir(readback);
  await run('invader-extract',['-t',linux(readback),'-s','*.scenario','-s','*.scenario_structure_bsp',linux(compiled)]);
  for (const tag of paths)
    assert.equal(digest(await fs.readFile(path.join(readback,tag))),digest(await fs.readFile(path.join(tags,tag))),tag);
  const actualNames = await query(readback,'trigger_volumes[*].name');
  assert.deepEqual(actualNames,triggers.map((name,index) => switches.some(row => row.index === index) ? 'draft_'+name : name));
  for (const field of ['crc32_mismatched','is_protected','stub_count'])
    assert.match(await capture('wsl.exe',['--exec',nativeRoot+'/invader-info','-T',field,linux(compiled)]),/^(0|false)$/);
  const saved = await fs.readFile(compiled);
  const name = 'megaworld_19_raised_regions_preview';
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
  console.log(JSON.stringify({sha256:digest(saved),movedPlacements:moves.length,sharedLandings,pendingConnections:switches.map(row => row.name)}));
},{reservationBytes:6*1024**3});
