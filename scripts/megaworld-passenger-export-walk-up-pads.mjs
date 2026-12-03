import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const [parentMap, outputMap, outputReceipt, variant] = process.argv.slice(2);
assert.ok(parentMap && outputMap && outputReceipt, 'Pass the pinned parent map and two new output paths.');
const variants = new Map([[undefined, 'walk-up'], ['--lower-hub', 'lower-hub-owned'], ['--passenger-apron', 'apron-return']]);
const revision = variants.get(variant);
assert.ok(revision, 'Unknown passenger map variant.');
const fixture = name => new URL('../docs/fixtures/megaworld-passenger-' + revision + '-' + name, import.meta.url);
const patch = JSON.parse(readFileSync(fixture('cache-delta.json'), 'utf8'));
const receipt = readFileSync(fixture('mode.json'));
const cache = readFileSync(parentMap);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
assert.equal(sha256(cache), patch.parentSha256);
const mode = JSON.parse(receipt);
assert.equal(mode.cacheSha256, patch.mapSha256);
if (variant === '--passenger-apron') assert.equal(basename(outputMap), mode.fileName);
assert.equal(sha256(receipt), patch.modeReceiptSha256);
assert.equal(cache.readUInt32LE(4), 13);

for (const [offset, original, replacement] of patch.words) {
  assert.ok(offset >= patch.scenario[0] && offset + 4 <= patch.scenario[1] && offset % 4 === 0);
  assert.equal(cache.readUInt32LE(offset), original, 'Parent field differs at ' + offset);
  cache.writeUInt32LE(replacement, offset);
}

writeFileSync(outputMap, cache, { flag: 'wx' });
const windowsInvader = resolve('tools/invader/invader-crc.exe');
execFileSync(windowsInvader, ['-f', outputMap], { stdio: 'inherit', windowsHide: true });
assert.equal(sha256(readFileSync(outputMap)), patch.mapSha256);
writeFileSync(outputReceipt, receipt, { flag: 'wx' });

