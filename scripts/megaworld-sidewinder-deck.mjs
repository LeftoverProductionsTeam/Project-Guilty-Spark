import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {compiledScenario} from './megaworld-boarding-structure.mjs';
import {withDevelopmentWorkspace,runDevelopmentCommand} from './native-qa-storage.mjs';

const [input, output, kitTool] = process.argv.slice(2).map(file => path.resolve(file));
assert.ok(input && output && kitTool, 'Pass the reviewed Extraction map, private output folder, and Halo Tool.');
assert.ok((await fs.lstat(output)).isDirectory());
const recipe = path.resolve('docs/fixtures/megaworld-sidewinder-deck.json');
const deck = JSON.parse(await fs.readFile(recipe, 'utf8'));
const sha = data => createHash('sha256').update(data).digest('hex');
const original = await fs.readFile(input);
assert.equal(sha(original), deck.parentSha256);
const modeSource = await fs.readFile(input.replace(/\.map$/i, '.spark-mode.json'));
assert.equal(sha(modeSource), '76d150c63bf3f9dffb14bb72245745c3dd807b58f4fe1ff3c7ef7c9bb318a963');
const mode = JSON.parse(modeSource);
assert.equal(mode.cacheSha256, deck.parentSha256);
assert.equal(mode.fileName, path.basename(input));
assert.equal(mode.extractionPools.length, 19);
const scenario = 'levels/test/timberland/timberland';
const region = 'levels/spark/sidewinder_road/sidewinder_deck';
const object = region + '/sidewinder_deck';
const material = 'gsbsp_eebefae5_1/levels/b40/shaders/b40_bridgeramp_mid.shader_environment';
const outputName = 'megaworld_19_extraction_road_resident.map';
const modeName = outputName.replace(/\.map$/, '.spark-mode.json');
const win = name => path.resolve('tools/invader/invader-' + name + '.exe');
const nativePath = tag => tag.trim().replaceAll('\\', '/').toLowerCase();
const linux = file => {
  assert.match(file, /^[A-Za-z]:[\\/]/);
  return '/mnt/' + file[0].toLowerCase() + file.slice(2).replaceAll('\\', '/');
};
const originalRows = compiledScenario(original);
const placements = [
  [0x210, 72], [0x228, 120], [0x240, 120], [0x258, 40], [0x270, 92],
  [0x294, 64], [0x2ac, 64], [0x2c4, 88], [0x2dc, 40],
];
const otherRows = [[0x354, 52], [0x378, 148], [0x384, 144], [0x39c, 8]];

await withDevelopmentWorkspace('megaworld-sidewinder-native-deck', async ctx => {
  const stage = ctx.directory, tags = path.join(stage, 'tags'), data = path.join(stage, 'source');
  await Promise.all([fs.mkdir(tags), fs.mkdir(data)]);
  const toolPath = linux(path.resolve('tools/invader-mcc-placement'));
  const native = (verb, args, options) => runDevelopmentCommand('wsl.exe', ['--exec', toolPath + '/invader-' + verb, ...args], ctx, options);
  const capture = (verb, args) => execFileSync(win(verb), args, {
    encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 ** 2,
  }).trim();
  const get = (root, tag, field) => capture('edit', ['-t', root, '-G', field, tag]);
  const query = (root, field) => get(root, scenario + '.scenario', field);
  const count = (root, tag, field) => Number(capture('edit', ['-t', root, '-C', field, tag]));
  const cargo = path.resolve('.toolchain/cargo'), bin = path.join(cargo, 'bin');
  const rust = {...ctx,env:{...ctx.env,CARGO_HOME:cargo,RUSTUP_HOME:path.resolve('.toolchain/rustup'),
    PATH:bin+path.delimiter+process.env.PATH,CARGO_PROFILE_DEV_DEBUG:'0',CARGO_INCREMENTAL:'0'}};
  const results = await Promise.allSettled([
    runDevelopmentCommand(path.join(bin,'cargo.exe'), ['build','--offline','--locked','-p','spark-core','--example','qa_bsp_assembly','--quiet'], rust),
    runDevelopmentCommand(win('extract'), ['-t',tags,input], ctx, {stdio:['ignore','ignore','inherit']}),
  ]);
  for (const result of results) if (result.status === 'rejected') throw result.reason;

  const paths = query(tags, 'structure_bsps[*].structure_bsp').split(/\r?\n/).map(nativePath);
  assert.equal(paths.length, 14);
  const lightmaps = [...new Set(paths.map(tag => nativePath(get(tags, tag, 'lightmaps_bitmap'))))].filter(Boolean);
  const modelDir = path.join(stage, 'data', region);
  const mesh = path.join(modelDir, 'models', 'base superhigh.jms');
  await fs.mkdir(path.dirname(mesh), {recursive:true});
  const assembler = path.join(ctx.env.CARGO_TARGET_DIR,'debug/examples/qa_bsp_assembly.exe');
  await runDevelopmentCommand(assembler, ['--export-graded-deck',input,recipe,mesh], ctx);
  const physics = path.join(modelDir, 'physics');
  await fs.mkdir(physics);
  await fs.copyFile(mesh, path.join(physics,'base superhigh.jms'), constants.COPYFILE_EXCL);
  const shader = path.join(tags,region,'shaders',deck.material + '.shader_environment');
  await fs.mkdir(path.dirname(shader), {recursive:true});
  await fs.copyFile(path.join(tags,material),shader,constants.COPYFILE_EXCL);
  for (const verb of ['model','collision-geometry']) {
    const logFile = path.join(stage, verb + '.log');
    const log = await fs.open(logFile,'wx');
    try {
      await runDevelopmentCommand(kitTool, [verb,region.replaceAll('/','\\')], ctx, {cwd:stage,stdio:['ignore',log.fd,log.fd]});
    } finally { await log.close(); }
    const output = await fs.readFile(logFile,'utf8');
    assert.doesNotMatch(output, /###\s*error|exception halt|exception_breakpoint/i, output);
  }
  const nativeModel = object + '.gbxmodel', collision = object + '.model_collision_geometry', scenery = object + '.scenery';
  for (const tag of [nativeModel, collision]) assert.ok((await fs.stat(path.join(tags,tag))).size > 64);
  const radius = Math.ceil(Math.max(...deck.points.map(point => Math.hypot(
    point[0] - deck.origin[0], deck.width / 2, Math.abs(point[2] - deck.origin[2] - deck.boundsLift) + deck.thickness))));
  capture('edit',['-t',tags,'-N','-S','model',nativeModel,'-S','collision_model',collision,
    '-S','bounding_radius',String(radius),'-S','bounding_offset',[0,0,deck.boundsLift].join(','),scenery]);
  const palette = count(tags, scenario + '.scenario', 'scenery_palette');
  const row = originalRows(0x210,72).length;
  assert.equal(count(tags, scenario + '.scenario', 'scenery'), row);
  capture('edit',['-t',tags,
    '-I','scenery_palette','1','end','-S','scenery_palette['+palette+'].name',scenery,
    '-I','scenery','1','end','-S','scenery['+row+'].type',String(palette),
    '-S','scenery['+row+'].position',deck.origin.join(','),scenario+'.scenario']);

  await runDevelopmentCommand(win('recover'),['-O','-t',tags,'-d',data,scenario+'.scenario'],ctx);
  const hsc = path.join(data,path.dirname(scenario),'scripts','extracted.hsc');
  const normalize = text => text.replace(/\r\n/g,'\n').replace(/^[ \t]*generated by Invader [^\n]+\n/m,'').trim();
  const expectedScript = normalize(await fs.readFile(hsc,'utf8'))
    .replaceAll('(ai_set_team pt_pelican_pilot/source_squad none)','(ai_set_team pt_pelican_pilot/source_squad default)');
  await fs.writeFile(hsc,expectedScript+'\n');
  await native('build',['-q','-g','mcc-cea','-S','data','-d',linux(data),'-t',linux(tags),
    '-m',linux(stage),'--resource-usage','none',scenario],{stdio:['ignore','ignore','inherit']});
  const map = path.join(stage,'timberland.map'), bytes = await fs.readFile(map), built = compiledScenario(bytes);
  for (const [offset, stride] of placements) {
    const before = originalRows(offset,stride), after = built(offset,stride);
    assert.equal(after.length, before.length + Number(offset === 0x210));
    for (const [i, placement] of before.entries()) {
      assert.deepEqual(after[i].subarray(0,32), placement.subarray(0,32), 'Original placement ' + offset + '/' + i);
      after[i].writeUInt16LE(placement.readUInt16LE(32),32);
    }
  }
  for (const [offset,stride] of otherRows) {
    const before = originalRows(offset,stride), after = built(offset,stride);
    assert.equal(after.length,before.length,'Original scenario row count ' + offset);
    for (const [i, prior] of before.entries()) {
      const normalized = Buffer.from(after[i]);
      // Rebuilds reindex cache references. Check the item collection paths separately.
      if (offset === 0x384) prior.copy(normalized,84,84,96);
      assert.equal(sha(normalized),sha(prior),'Original scenario row ' + offset + '/' + i);
    }
  }
  const added = built(0x210,72)[row];
  assert.equal(added.readUInt16LE(0),palette);
  assert.equal(added.readUInt16LE(2),65535);
  assert.deepEqual([8,12,16].map(offset => added.readFloatLE(offset)),deck.origin.map(Math.fround));
  added.writeUInt16LE(1 << deck.bsp,32);
  await fs.writeFile(map,bytes);
  capture('crc',['-f',map]);

  const check = path.join(stage,'readback');
  await fs.mkdir(check);
  const exact = [...paths,...lightmaps];
  assert.ok(lightmaps.length > 3);
  await runDevelopmentCommand(win('extract'),['-t',check,...exact.flatMap(tag => ['-s',tag]),
    '-s',scenario+'.scenario','-s',scenery,'-s',collision,map],ctx,{stdio:['ignore','ignore','inherit']});
  for (const tag of exact) assert.equal(sha(await fs.readFile(path.join(check,tag))),sha(await fs.readFile(path.join(tags,tag))),tag);
  assert.equal(nativePath(query(check,'scenery_palette['+palette+'].name')),scenery);
  assert.equal(nativePath(get(check,scenery,'collision_model')),collision);
  assert.deepEqual(get(check,scenery,'bounding_offset').split(',').map(Number),[0,0,deck.boundsLift]);
  assert.ok((await fs.stat(path.join(check,collision))).size > 64);
  for (const field of ['trigger_volumes[*].name','encounters[*].name','encounters[*].squads[*].starting_locations[*].position',
    'encounters[*].firing_positions[*].position','netgame_equipment[*].item_collection','command_lists[*].name','command_lists[*].points[*].position'])
    assert.equal(query(check,field),query(tags,field),field);
  const recovered = path.join(stage,'recovered-source');
  await fs.mkdir(recovered);
  await runDevelopmentCommand(win('recover'),['-O','-t',check,'-d',recovered,scenario+'.scenario'],ctx);
  assert.equal(normalize(await fs.readFile(path.join(recovered,path.relative(data,hsc)),'utf8'))
    .replaceAll('(ai_set_team pt_pelican_pilot/source_squad none)','(ai_set_team pt_pelican_pilot/source_squad default)'),expectedScript);
  for (const field of ['crc32_mismatched','is_protected','stub_count'])
    assert.match(capture('info',['-T',field,map]),/^(0|false)$/);
  const mapSha256 = sha(await fs.readFile(map));
  const receipt = JSON.stringify({...mode,cacheSha256:mapSha256,fileName:outputName},null,2)+'\n';
  for (const file of [outputName,modeName]) await assert.rejects(fs.lstat(path.join(output,file)),{code:'ENOENT'});
  await fs.copyFile(map,path.join(output,outputName),constants.COPYFILE_EXCL);
  await fs.writeFile(path.join(output,modeName),receipt,{flag:'wx'});
  console.log(JSON.stringify({mapSha256,receiptSha256:sha(receipt),parent:deck.parentSha256,scenery,row,
    position:deck.origin,originalNativeBsps:paths.length,originalLightmaps:lightmaps.length}));
},{reservationBytes:3500*1024**2});
