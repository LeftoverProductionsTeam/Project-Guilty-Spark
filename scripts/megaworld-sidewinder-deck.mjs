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
const clearance = process.argv[5] === '--carousel-clearance';
const carousel = clearance || process.argv[5] === '--carousel';
const recipe = path.resolve(carousel ? 'docs/fixtures/megaworld-carousel-deck.json' : 'docs/fixtures/megaworld-sidewinder-deck.json');
const deck = JSON.parse(await fs.readFile(recipe, 'utf8'));
const sha = data => createHash('sha256').update(data).digest('hex');
const original = await fs.readFile(input);
assert.equal(sha(original), deck.parentSha256);
const modeSource = await fs.readFile(input.replace(/\.map$/i, '.spark-mode.json'));
assert.equal(sha(modeSource), carousel ? '375464e62c60498606336b6b61bd3db486fba7877b043d292e7ff8d706c1900d' : '76d150c63bf3f9dffb14bb72245745c3dd807b58f4fe1ff3c7ef7c9bb318a963');
const mode = JSON.parse(modeSource);
assert.equal(mode.cacheSha256, deck.parentSha256);
assert.equal(mode.fileName, path.basename(input));
assert.equal(mode.extractionPools.length, 19);
const scenario = 'levels/test/timberland/timberland';
const road = carousel ? 'carousel' : 'sidewinder';
const region = 'levels/spark/' + road + '_road/' + road + '_deck';
const object = region + '/' + road + '_deck';
const material = carousel ? 'levels/spark/sidewinder_road/sidewinder_deck/shaders/spark_sidewinder_deck_steel.shader_environment' : 'gsbsp_eebefae5_1/levels/b40/shaders/b40_bridgeramp_mid.shader_environment';
const outputName = process.argv[6] ?? (clearance
  ? 'megaworld_carousel_clearance.map'
  : carousel ? 'megaworld_carousel_return.map' : 'megaworld_19_extraction_road_resident.map');
assert.match(outputName, /^[\w-]+\.map$/);
const modeName = outputName.replace(/\.map$/, '.spark-mode.json');
const evidence = outputName.replace('.map', '-readback.json');
for (const file of [outputName, modeName, ...(carousel ? [evidence] : [])])
  await assert.rejects(fs.lstat(path.join(output, file)), {code:'ENOENT'});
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

function validateDeckPlanes(deck, planeText, surfaceText) {
  const difference = (a, b) => a.map((value, axis) => value - b[axis]);
  const dot = (a, b) => a.reduce((sum, value, axis) => sum + value * b[axis], 0);
  const unit = vector => vector.map(value => value / Math.hypot(...vector));
  const opposite = vector => vector.map(value => -value);
  const points = deck.points.map(point => difference(point, deck.origin));
  const start = points[0], end = points.at(-1);
  const [dx, dy] = difference(end, start);
  const forward = unit([dx, dy, 0]);
  const side = [-forward[1], forward[0], 0];
  const expected = [];
  const addPlane = (normal, point) => expected.push({normal, distance:dot(normal, point)});
  addPlane(opposite(forward), start);
  addPlane(forward, end);
  for (const normal of [side, opposite(side)])
    addPlane(normal, start.map((value, axis) => value + normal[axis] * deck.width / 2));
  for (let i = 1; i < points.length; i++) {
    const [x, y, rise] = difference(points[i], points[i - 1]);
    const grade = rise / Math.hypot(x, y);
    const up = unit([-forward[0] * grade, -forward[1] * grade, 1]);
    addPlane(up, points[i]);
    addPlane(opposite(up), difference(points[i], [0, 0, deck.thickness]));
  }

  const planes = planeText.split(/\r?\n/).map(line => line.split(',').map(Number));
  const surfaces = surfaceText.split(/\r?\n/).map(line => {
    assert.match(line, /^-?\d+$/);
    const identifier = Number(line) >>> 0;
    const plane = planes[identifier & 0x7fff_ffff];
    assert.ok(plane?.length === 4 && plane.every(Number.isFinite),
      'Native deck surface must reference a valid collision plane');
    const [x, y, z, distance] = identifier & 0x8000_0000 ? opposite(plane) : plane;
    return {normal:[x, y, z], distance};
  });
  const matches = (a, b) => dot(a.normal, b.normal) > 0.9999
    && Math.abs(a.distance - b.distance) < 0.002;
  for (const surface of surfaces)
    assert.ok(expected.some(plane => matches(surface, plane)),
      'Wrong native collision orientation or position at deck ' + deck.origin + ': ' + JSON.stringify(surface));
  for (const plane of expected)
    assert.ok(surfaces.some(surface => matches(surface, plane)),
      'Missing outward collision plane at deck ' + deck.origin + ': ' + JSON.stringify(plane));
  return surfaces;
}

await withDevelopmentWorkspace('megaworld-' + road + '-native-deck', async ctx => {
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
  let source = recipe;
  if (clearance) {
    // Warthog e9520041 touched opposing faces of the 0.15 slab near
    // the toe. Back the same driving surface with a deeper closed solid.
    assert.equal(deck.thickness,0.15);
    deck.thickness=0.6;
    source=path.join(stage,'deck.json');
    await fs.writeFile(source,JSON.stringify(deck),{flag:'wx'});
  }
  await runDevelopmentCommand(assembler, ['--export-graded-deck',input,source,mesh], ctx);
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
    Math.hypot(point[0] - deck.origin[0], point[1] - deck.origin[1]), deck.width / 2, Math.abs(point[2] - deck.origin[2] - deck.boundsLift) + deck.thickness))));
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
  const tagIndex = path.join(stage,'original-tags.txt');
  const parentTags = capture('info',['-T','tags',input]).split(/\r?\n/).filter(Boolean);
  if (carousel) await fs.writeFile(tagIndex,parentTags.join('\n')+'\n');
  await native('build',['-q','-g','mcc-cea',...(carousel ? ['-H','-w',linux(tagIndex)] : []),'-S','data','-d',linux(data),'-t',linux(tags),
    '-m',linux(stage),'--resource-usage','none',scenario],{stdio:['ignore','ignore','inherit']});
  const map = path.join(stage,'timberland.map'), bytes = await fs.readFile(map), built = compiledScenario(bytes);
  if (carousel) {
    const tagsAfter = capture('info',['-T','tags',map]).split(/\r?\n/).filter(Boolean);
    assert.deepEqual(tagsAfter.slice(0,parentTags.length),parentTags,'Parent native tag IDs');
    assert.deepEqual(built(0x360,96), originalRows(0x360,96),'Native trigger volumes');
  }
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
  const moved=[];
  if(clearance){
    // Copy only the already tested Ice Fields mouth and private driver
    // controls. Compare whole original records before carrying them over.
    const donor=await fs.readFile(path.join(path.dirname(input),'megaworld_ice_fields_exit.map'));
    assert.equal(sha(donor),'1031ad4eb383cd3805a0542a99cd6fd79c3890ad6b93449439361294f6ed393d');
    const control=compiledScenario(donor);
    for(const [offset,stride,index,fields] of [[0x228,120,1,[0]],[0x360,96,20,[72,73,76,77,90]]]){
      const dest=built(offset,stride)[index], prior=control(offset,stride)[index];
      for(const i of fields)dest[i]=prior[i];
      assert.deepEqual(dest,prior);
    }
    mode.extractionPools[17].vehicles=[164];
    // Shift the two adjacent debris pieces together off the lower
    // approach. The stock floor is constant along X here (BSP 3).
    for(const [index,paletteIndex,x,y] of [[535,84,786.277771,-17.212507],[536,85,786.822998,-17.386297]]){
      const part=built(0x210,72)[index];
      assert.equal(part.readUInt16LE(0),paletteIndex);
      assert.equal(part.readUInt16LE(32),8);
      assert.equal(part.readFloatLE(8),Math.fround(x));
      assert.equal(part.readFloatLE(12),Math.fround(y));
      part.writeFloatLE(part.readFloatLE(8)-2.5,8);
      moved.push({index,position:[8,12,16].map(at=>part.readFloatLE(at))});
    }
  }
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
  const collisionRoot = 'nodes[0].bsps[0].';
  const vertices = get(check,collision,collisionRoot+'vertices[*].point');
  assert.equal(vertices,get(tags,collision,collisionRoot+'vertices[*].point'));
  assert.ok(vertices.split(/\r?\n/).length >= 8);
  for (const field of ['planes[*].plane','surfaces[*].plane','edges[*].start_vertex','edges[*].end_vertex'])
    assert.equal(get(check,collision,collisionRoot+field),get(tags,collision,collisionRoot+field),field);
  const outwardCollision = validateDeckPlanes(deck,
    get(check, collision, collisionRoot + 'planes[*].plane'),
    get(check, collision, collisionRoot + 'surfaces[*].plane'));
  if(clearance){
    for(const prop of moved){
      const pos=query(check,'scenery['+prop.index+'].position').split(',').map(Number);
      assert.ok(pos.length===3&&pos.every((v,i)=>Math.abs(v-prop.position[i])<0.000002));
    }
    const points=vertices.split(/\r?\n/).map(line=>line.split(',').map(Number));
    for(const [x,y,z] of points){
      assert.ok(points.some(([a,b,c])=>x===a&&y===b&&Math.abs(Math.abs(z-c)-deck.thickness)<0.00001));
    }
  }
  const recovered = path.join(stage,'recovered-source');
  await fs.mkdir(recovered);
  await runDevelopmentCommand(win('recover'),['-O','-t',check,'-d',recovered,scenario+'.scenario'],ctx);
  assert.equal(normalize(await fs.readFile(path.join(recovered,path.relative(data,hsc)),'utf8'))
    .replaceAll('(ai_set_team pt_pelican_pilot/source_squad none)','(ai_set_team pt_pelican_pilot/source_squad default)'),expectedScript);
  for (const field of ['crc32_mismatched','is_protected','stub_count','external_tags_count'])
    assert.match(capture('info',['-T',field,map]),/^(0|false)$/);
  const mapSha256 = sha(await fs.readFile(map));
  const receipt = JSON.stringify({...mode,cacheSha256:mapSha256,fileName:outputName},null,2)+'\n';
  await fs.copyFile(map,path.join(output,outputName),constants.COPYFILE_EXCL);
  await fs.writeFile(path.join(output,modeName),receipt,{flag:'wx'});
  const report = {mapSha256,receiptSha256:sha(receipt),parent:deck.parentSha256,scenery,row,
    ...(clearance?{privateTraversalOnly:true,moved}:{}),deck,vertices,outwardCollision,originalNativeBsps:paths.length,originalLightmaps:lightmaps.length,
    switches:built(0x39c,8).length,gameplayVerified:false};
  if (carousel) await fs.writeFile(path.join(output,evidence),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(report));
},{reservationBytes:3500*1024**2});
