import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const ledger = new URL('../docs/MASTER_FEATURE_LEDGER.csv', import.meta.url);
function summary(...extra) {
  return JSON.parse(execFileSync(process.execPath, [
    '--single-threaded', 'scripts/update-feature-ledger.mjs', '--summary', ...extra,
  ], { cwd: root, encoding: 'utf8', timeout: 15000, stdio: ['ignore','pipe','pipe'] }));
}

test('counter uses final acceptance only, including blocked and deferred rows in the denominator', () => {
  const csv = readFileSync(ledger, 'utf8').replaceAll('\r\n','\n');
  // The canonical export quotes every field, including multiline source traces.
  const [header, ...rows] = csv.match(/^"(?:[^"]|"")*"(?:,"(?:[^"]|"")*")*$/gm);
  assert.equal([header,...rows].join('\n'), csv.trimEnd());
  assert.ok(header.endsWith(',"Final acceptance"'));
  const count = status => rows.filter(row => row.endsWith(',"' + status + '"')).length;
  const verified = count('Verified');
  assert.equal(rows.length, 475);
  const actual = summary();
  const displayed = readFileSync(new URL('../docs/MASTER_FEATURE_LEDGER.md', import.meta.url), 'utf8')
    .split(/\r?\n/).find(line => line.startsWith('**Current acceptance'));
  assert.ok(displayed?.startsWith(
    `**Current acceptance · ${actual.verified} of ${actual.requirements} verified (${actual.percentVerified}%), ` +
    `${actual.incomplete} incomplete, ${actual.blocked} blocked, ${actual.explicitlyDeferred} explicitly deferred.**`
  ), 'Update the current ledger heading to match final acceptance');
  assert.deepEqual(actual, {
    requirements: rows.length,
    verified,
    incomplete: count('Incomplete'),
    blocked: count('Blocked'),
    explicitlyDeferred: count('Explicitly deferred by owner'),
    percentVerified: Number((verified * 100 / rows.length).toFixed(2)),
  });
  assert.equal(readFileSync(ledger, 'utf8').replaceAll('\r\n','\n'), csv);
});

test('summary cannot silently bypass integration checks', () => {
  assert.throws(() => summary('--check'), /Use --summary alone/);
});
