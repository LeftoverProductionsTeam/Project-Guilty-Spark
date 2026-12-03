import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [parentMap, outputMap, outputReceipt, variant] = process.argv.slice(2);
assert.ok(parentMap && outputMap && outputReceipt, 'Pass the exact 9cdb6c77 map and two new output paths.');
assert.ok(variant === undefined || variant === '--lower-hub', 'Unknown passenger map variant.');
const revision = variant === '--lower-hub' ? 'lower-hub-owned' : 'walk-up';
const fixture = name => new URL('../docs/fixtures/megaworld-passenger-' + revision + '-' + name, import.meta.url);
const patch = JSON.parse(readFileSync(fixture('cache-delta.json'), 'utf8'));
const receipt = readFileSync(fixture('mode.json'));
const cache = readFileSync(parentMap);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
assert.equal(sha256(cache), patch.parentSha256);
assert.equal(JSON.parse(receipt).cacheSha256, patch.mapSha256);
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

