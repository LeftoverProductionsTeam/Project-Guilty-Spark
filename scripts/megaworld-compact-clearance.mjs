import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {withDevelopmentWorkspace} from './native-qa-storage.mjs';

// Replay the reviewed repairs on the exact compact cache. These are compiled
// cache offsets, so neither repair is allowed on a different input.
const [parentPath, destination] = process.argv.slice(2).map(value => path.resolve(value));
assert.ok(parentPath && destination, 'Pass the 867b8ec7 map and an existing private handoff folder.');
assert.ok((await fs.stat(destination)).isDirectory());
const parentSha256 = '867b8ec7acdc23a07752a59cec4594e3d824377e76fdd01ac684eef2001b2fa2';
const ladderControlSha256 = 'dd1c47f7dee5cad8ec07c45339135fc85ef508ab498b2767d55dab0b575b5921';
const infinityControlSha256 = '420ecde69a3dac139463fddede682db5ecd9be29ad65bd591127da230d9d71e2';
const fileName = 'megaworld_19_compact_clearance.map';
const modeName = fileName.replace(/\.map$/, '.spark-mode.json');
const evidenceName = fileName.replace(/\.map$/, '-readback.json');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const invader = (tool, args) => execFileSync(path.resolve('tools/invader', tool + '.exe'), args, {
  windowsHide: true, encoding: 'utf8'
}).trim();

await withDevelopmentWorkspace('megaworld-compact-clearance', async context => {
  const parent = await fs.readFile(parentPath);
  assert.equal(hash(parent), parentSha256);
  const mode = JSON.parse(await fs.readFile(parentPath.replace(/\.map$/i, '.spark-mode.json'), 'utf8'));
  assert.equal(mode.cacheSha256, parentSha256);
  assert.equal(mode.fileName, path.basename(parentPath));

  const repaired = Buffer.from(parent);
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

  const staged = path.join(context.directory, fileName);
  await fs.writeFile(staged, repaired);
  invader('invader-crc', ['-f', staged]);
  const sealed = await fs.readFile(staged);
  const allowed = new Set([100,101,102,103, ...ladderSurfaces.map(row => row.offset), pineOffset,pineOffset+1,pineOffset+4]);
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

  const mapSha256 = hash(sealed);
  const receipt = JSON.stringify({...mode,fileName,cacheSha256:mapSha256},null,2) + '\n';
  const readback = {
    mapSha256, receiptSha256:hash(receipt), parentSha256, ladderControlSha256, infinityControlSha256,
    iceFields: {bsp:11,ladderSurfaces,flags:4},
    infinity: {sceneryRow:48,position:[-13.952533,17.837317,-20.970552],mask:4097,disabled:true},
    changedByteOffsets:differences, native
  };
  for (const name of [fileName,modeName,evidenceName]) {
    await assert.rejects(fs.lstat(path.join(destination, name)), {code:'ENOENT'});
  }
  await fs.copyFile(staged, path.join(destination,fileName), constants.COPYFILE_EXCL);
  await fs.writeFile(path.join(destination,modeName),receipt,{flag:'wx'});
  await fs.writeFile(path.join(destination,evidenceName),JSON.stringify(readback,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(readback,null,2));
}, {reservationBytes:512 * 1024 ** 2});

