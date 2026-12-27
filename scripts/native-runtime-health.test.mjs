import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRuntimeHealth, nativeSoundStreamingFailures } from './native-runtime-health.mjs';
import { analyzeRun, selectNativeExecutions } from './analyze-community-runtime-native.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

test('reconnect analysis selects a real lifetime without rewriting evidence or accepting overlaps', () => {
  const r = (instance, pid, start, end) => ({
    instance,
    role: instance === 'host' ? 'host' : 'client',
    pid,
    startedAt: `2026-11-03T04:00:${start}.000Z`,
    exitedAt: `2026-11-03T04:00:${end}.000Z`,
    exitCode: 0,
    forced: false,
    inputsUnchanged: true,
  });
  const receipt = {
    reconnectRequested: true,
    executed: [r('host', 1, '00', '59'), r('client', 2, '02', '22'), r('client-rejoin', 3, '27', '50')],
  };
  assert.deepEqual(
    selectNativeExecutions(receipt, 'client-rejoin').map((r) => r.pid),
    [1, 3],
  );
  assert.deepEqual(
    selectNativeExecutions(receipt, 'client').map((r) => r.pid),
    [1, 2],
  );
  assert.throws(() => selectNativeExecutions(receipt), /two native/);
  for (const change of [
    { pid: 2 },
    { startedAt: '2026-11-03T04:00:20.000Z' },
    { forced: true },
    { inputsUnchanged: false },
    { exitCode: 1 },
  ]) {
    const bad = structuredClone(receipt);
    Object.assign(bad.executed[2], change);
    assert.throws(() => selectNativeExecutions(bad, 'client-rejoin'), /reconnect|Reconnect/);
  }
  const traversal = { executed: [{ role: 'host', instance: '../elsewhere' }, { role: 'client' }] };
  assert.throws(() => selectNativeExecutions(traversal), /instance/);
});

test('engine repairs to animation hierarchy remain semantic faults with the exact native tag', () => {
  const text =
    "the map 'zombie_apocalypse' is corrected: tag 'gs_compat\\carrier_idle\\carrier_idle' (antr): animation_graph_check has the root node's sibling 1: none\n" +
    "the map 'zombie_apocalypse' is corrected: tag 'gs_compat\\carrier_idle\\carrier_idle' (antr): animation_graph_check has node 1 unreached from the root: made the root's child";
  const result = parseRuntimeHealth(text);
  assert.equal(result.status, 'native-faults-observed');
  assert.equal(result.faults[0].kind, 'nativeAnimationHierarchyCorrected');
  assert.equal(result.faults[0].source, 'gs_compat/carrier_idle/carrier_idle (antr)');
  assert.equal(result.faults[0].minimumOccurrences, 2);
});

test('native compiler sound omissions override success without confusing optional pack notices', () => {
  const optional =
    'Failed to read data file header sounds\n### FAILED TO OPEN DATA-CACHE FILE.\nsuccessfully built cache file.';
  assert.equal(nativeSoundStreamingFailures(optional).length, 0);
  assert.equal(
    nativeSoundStreamingFailures(
      'streaming tags...failed to load sound for adding to cache file.\nsuccessfully built cache file.',
    ).length,
    1,
  );
  assert.throws(() => nativeSoundStreamingFailures('x'.repeat(16 * 1024 * 1024 + 1)), /bound/);
});

test('a normal join cannot hide repeated native empty-tag assertions', () => {
  const h = parseRuntimeHealth(
    [
      '11.01.26 04:57:20  successfully joined a net game',
      '11.01.26 04:57:20  EXCEPTION assert in c:\\halo\\SOURCE\\cache\\cache_files.c,#522: release build',
      '11.01.26 04:57:20  ffffffff is not a tag index: an empty tag is used',
      '11.01.26 04:57:24  EXCEPTION assert in c:\\halo\\SOURCE\\cache\\cache_files.c,#522: (release build, failed 10000 times)',
    ].join('\n'),
  );
  assert.equal(h.status, 'native-faults-observed');
  assert.deepEqual(h.faults[0], {
    kind: 'nativeAssertion',
    source: 'cache/cache_files.c:522',
    firstLine: 2,
    loggedRecords: 2,
    minimumOccurrences: 10000,
  });
  assert.equal(h.faults[1].kind, 'invalidTagReference');
  assert.equal(h.contentAcceptance, false);
});

test('Faber stale light assertion remains a distinct fault before its null-address crash', () => {
  // Exact fault signature from the owner-run Faber crash; unrelated/private log lines excluded.
  const h = parseRuntimeHealth(
    [
      '11.07.26 06:09:41  all machines have successfully loaded',
      '11.07.26 06:09:41  EXCEPTION assert in c:\\halo\\SOURCE\\memory\\data.c,#412: lights index #6 (0xe9790006) is unused or changed (release build)',
      '11.07.26 06:09:42  crash: exception c0000005 at 00F2AFA0 (accessing 00000004)',
    ].join('\n'),
  );
  assert.equal(h.status, 'native-faults-observed');
  assert.deepEqual(
    h.faults.map((f) => [f.kind, f.source]),
    [
      ['staleLightHandle', 'memory/data.c:412'],
      ['nativeCrash', null],
    ],
  );
  assert.equal(h.contentAcceptance, false);
});

test('stale light classification counts repeats without masking other invalid datums', () => {
  const fault =
    'EXCEPTION assert in c:\\halo\\SOURCE\\memory\\data.c,#412: lights index #6 (0xe9790006) is unused or changed (release build)';
  const h = parseRuntimeHealth(
    [
      fault,
      'last line repeated 7 times',
      fault.replace('lights', 'objects'),
      'lights index #6 ready',
      'lights initialized for new map',
    ].join('\n'),
  );
  assert.deepEqual(
    h.faults.map((f) => [f.kind, f.minimumOccurrences]),
    [
      ['staleLightHandle', 8],
      ['nativeAssertion', 1],
    ],
  );
  assert.equal(parseRuntimeHealth('lights initialized for new map').faults.length, 0);
});

test('crashes, failed object creation and tag-class mismatches are separate faults', () => {
  const h = parseRuntimeHealth(
    "OUT OF OBJECTS: cannot create zombie container\nlast line repeated 8 times\ncrash: exception c0000005 at 00c00000\nexpected tag group 'proj' but got 'vehi' for ffffffff",
  );
  assert.equal(h.faults[0].minimumOccurrences, 9);
  assert.deepEqual(
    h.faults.map((f) => f.kind),
    ['objectCreationFailed', 'nativeCrash', 'tagClassMismatch'],
  );
});

test('invalid blocks, failed biped exits and deferred actor capacity cannot hide behind a join', () => {
  // Synthetic parser fixture reproducing separately retained native messages.
  const h = parseRuntimeHealth(
    "successfully joined a net game\n#-1 is not a block element index in [#0,#0): an empty one is used\ncouldn't teleport the biped out far enough from the vehicle...\nlast line repeated 7 times\nWARNING: cannot create mounted weapons for zombie container, exceeded MAXIMUM_NUMBER_OF_MOUNTED_WEAPON_UNITS",
  );
  assert.deepEqual(
    h.faults.map((f) => f.kind),
    ['invalidBlockReference', 'bipedExitPlacementFailed', 'mountedActorCapacityExceeded'],
  );
  assert.equal(h.faults[1].minimumOccurrences, 8);
  assert.equal(h.status, 'native-faults-observed');
  assert.equal(h.contentAcceptance, false);
});

test('a joined fallback map does not hide a refused native campaign selection', () => {
  const h = parseRuntimeHealth(
    'chupathingyce: network test: c50_carrier@ce is not a campaign level, for co-op\nsuccessfully joined a net game',
  );
  assert.equal(h.status, 'native-faults-observed');
  assert.equal(h.faults[0].kind, 'nativeScenarioRefused');
  assert.equal(h.contentAcceptance, false);
  const spawns = parseRuntimeHealth(
    'NETGAME MAP FAILURE: failed to find enough spawn points for slayer 0/4\nNETGAME MAP FAILURE: failed to find any equipment for slayer',
  );
  assert.equal(spawns.faults[0].kind, 'nativeMultiplayerSetupFailed');
  assert.equal(spawns.faults[0].minimumOccurrences, 2);
});

test('runtime sample truncation and cleared wrong-class references remain content faults', () => {
  // Synthetic messages; genuine source/cache/runtime records remain separate.
  const h = parseRuntimeHealth(
    "the map 'example' is corrected: tag 'sound\\custom\\music' (snd!): pitch_ranges[0].permutations[0].samples has 8691840 bytes, more than the game's 4194304: cut to 4194304\n" +
      "the map 'example' is corrected: tag 'weapons\\pistol\\melee' (jpt!): sound names e1ca0056, not a tag of snd! (wrong group: instance handle e1ca0056, group 'jpt!'): none\n" +
      "the map 'example' is corrected: tag 'ui\\strings' (ustr): strings[0] is not terminated: terminated",
  );
  assert.deepEqual(
    h.faults.map((f) => [f.kind, f.source]),
    [
      ['nativeSoundSampleTruncated', 'sound/custom/music (snd!)'],
      ['nativeDependencyCleared', 'weapons/pistol/melee (jpt!)'],
    ],
  );
  assert.equal(h.status, 'native-faults-observed');
  assert.equal(h.contentAcceptance, false);
});
test('optional startup noise is counted without granting content acceptance', () => {
  const h = parseRuntimeHealth(
    "### ERROR no DirectSound for bink\n### ERROR failed to open bink file ''\nfile_open('z:\\lastprof.txt') error 0x00000002\nsuccessfully joined a net game",
  );
  assert.equal(h.startupNoiseRecords, 3);
  assert.equal(h.status, 'no-classified-native-faults');
  assert.equal(h.contentAcceptance, false);
  assert.equal(parseRuntimeHealth('### ERROR invalid native object').unclassifiedErrorRecords, 1);
});
test('oversized logs, lines and record counts refuse analysis', () => {
  assert.throws(() => parseRuntimeHealth('x'.repeat(8 * 1024 * 1024 + 1)), /bound/);
  assert.throws(() => parseRuntimeHealth('x'.repeat(16385)), /bound/);
  assert.throws(() => parseRuntimeHealth('\n'.repeat(120000)), /bound/);
});

test('execution analysis binds ANSI native logs and refuses changed bytes or redirected log directories', () => {
  // Synthetic parser inputs only; this is not evidence that a game joined.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spark-native-health-'));
  try {
    const executed = [];
    for (const role of ['host', 'client']) {
      fs.mkdirSync(path.join(root, role, 'logs'), { recursive: true });
      fs.writeFileSync(path.join(root, role, 'stdio.log'), '');
      const bytes = Buffer.concat([
        Buffer.from('historical tag '),
        Buffer.from([0xe9]),
        Buffer.from('\nffffffff is not a tag index: an empty tag is used\n'),
      ]);
      fs.writeFileSync(path.join(root, role, 'logs/debug.txt'), bytes);
      executed.push({
        role,
        runtime: 'synthetic-parser-fixture',
        exeSha256: '1'.repeat(64),
        exitCode: 0,
        forced: false,
        inputsUnchanged: true,
        nativeDebugLog: {
          path: 'logs/debug.txt',
          bytes: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        },
      });
    }
    fs.writeFileSync(
      path.join(root, 'execution.json'),
      JSON.stringify({
        schemaVersion: 1,
        private: true,
        publicListing: false,
        routerFirewallChanges: false,
        executed,
        errors: [],
      }),
    );
    const result = analyzeRun(root);
    assert.equal(result.verdict.status, 'invalid-or-failed-evidence');
    assert.equal(result.verdict.nativeContentAcceptance, false);
    assert.equal(result.nativeHealth[0].boundAtExecution, true);
    assert.equal(result.nativeHealth[0].textEncoding, 'windows-1252');
    fs.appendFileSync(path.join(root, 'host/logs/debug.txt'), 'changed');
    assert.throws(() => analyzeRun(root), /differs/);
    fs.renameSync(path.join(root, 'host/logs'), path.join(root, 'original-host-logs'));
    fs.symlinkSync(path.join(root, 'original-host-logs'), path.join(root, 'host/logs'), 'junction');
    assert.throws(() => analyzeRun(root), /owned directory/);
  } finally {
    const target = path.resolve(root),
      temporary = path.resolve(os.tmpdir());
    assert.equal(path.dirname(target), temporary);
    assert(path.basename(target).startsWith('spark-native-health-'));
    fs.rmSync(target, { recursive: true, force: true });
  }
});

// Exercise the proof reader only. These transcripts are never gameplay evidence.
test('CE walking requires an uninterrupted solo round on both legs of the seam', async () => {
  const {driveWorkshopRoute}=await import('./workshop-drive.mjs');
  const frame=(t,x)=>'network test: body '+t+' 0 e123000b e4560022 characters/cyborg\n'+
    'network test: tick '+t+' player 0: ('+x+' 0 0.1) h1.00/0.75 g2/0 w a0/0 f0 l0/0 k0 d0 f0'+
    ' | items 1 | playing to 25 | local 0 camera (0 0 1) respawn 0 | host_tick 0\n';
  const out=[0,2,4,6,8].map((x,i)=>frame(30*(i+1),x)).join('');
  const back=[6,4,2,0].map((x,i)=>frame(30*(i+6),x)).join('');
  const run=async log=>{
    let reads=0;
    const input=[];
    try {
      return await driveWorkshopRoute({crossingPath:[[0,0,0],[8,0,0]],
        append:line=>input.push(line),log:()=>{reads++;return log;},alive:()=>reads<2});
    } finally { assert.equal(input.at(-1),'wait\n'); }
  };
  const valid=await run(out+back);
  assert.equal(valid.middleOut.tick,90);
  assert.equal(valid.middleBack.tick,210);
  assert.equal(valid.returned,true);
  for (const bad of [
    back.replace('d0 f0','d1 f0'),back.replace('respawn 0','respawn 7'),
    back.replace('playing to','game over'),back.replace('e123000b','ffffffff'),
    back.replaceAll('180','179'),back.replace(' | items',' player 1: dead | items'),
    'network test: game 2, slayer\n'+back,'network test: cheat: teleport\n'+back,
  ])await assert.rejects(run(out+bad),/Workshop drive|Crossing discontinuous/);
});

test('CE crossing driver needs two complete passes by one living Warthog driver', async () => {
  const {driveWorkshopRoute}=await import('./workshop-drive.mjs');
  const frame=(t,x,drive=true)=>{
    const y=drive?'0.00':'2.26', lines=['body '+t+' 0 e123000b e4560022 characters/cyborg'];
    if(drive)lines.push('seated '+t+' 0 9a12002a seat 0');
    lines.push('tick '+t+' player 0: ('+x+' '+y+' 0.1) h1.00/0.75'+(drive?' riding':'')+
      ' g2/0 w a0/0 f0 l0/0 k0 d0 f0 | items 1 | playing to 25 | local 0 camera (0 0 1) respawn 0 | host_tick 0');
    lines.push('item '+t+' 42 '+x+' 0 0.10 -1 0 vehicles/warthog/mp_warthog','items '+t+' 1');
    return lines.map(l=>'network test: '+l+'\n').join('');
  };
  const run=async (log,input=[])=>{
    let reads=0;
    try {
      return await driveWorkshopRoute({crossingPath:[[0,0,.5],[24,0,0]],crossingVehicle:true,
        append:line=>input.push(line),log:()=>{reads++;return log;},alive:()=>reads<2});
    }finally{
      assert.equal(input.at(-1),'wait\n');
    }
  };
  const out=frame(30,.07,false)+frame(60,0)+frame(90,6)+frame(120,12)+frame(150,18)+frame(180,24);
  const back=frame(210,24)+frame(240,18)+frame(270,12)+frame(300,6)+frame(330,0);
  const commands=[];
  const checked=await run(out+back,commands);
  assert.ok(commands.includes('wait\n'),'coast before reaching the landing');
  assert.ok(commands.some((line,i)=>line==='wait\n'&&commands[i+1]==='wait\n'&&commands[i+2]==='hold:S hold:S\n'));
  assert.equal(checked.returned,true);
  assert.equal(checked.seat,0);
  assert.equal(checked.vehicle,'9a12002a');
  assert.equal(checked.middleOut.tick,120);
  assert.equal(checked.middleBack.tick,270);
  for(const bad of [
    back.replace('items 240 1','items 240 2'),back.replace('item 240 42','item 240 41'),
    back.replace('seat 0','seat 1'), back.replace('9a12002a','9b13002a'), back.replace('e123000b','e456000b'),
    back.replace('item 270 42 12','item 270 42 17'), back.replace('mp_warthog','ghost'), back.replace('d0 f0','d1 f0'),
    back.replace(frame(240,18),''),back.replace('9a12002a','ffffffff'),
    back.replace('seat 0','seat 0\nnetwork test: seated 210 0 9a12002a seat 0'),
    back.replace('respawn 0','respawn 1'),back.replace('playing to','game over'),
    'network test: cheat: fly\n'+back,
  ])await assert.rejects(run(out+bad),/Workshop drive|Warthog crossing/);
  await assert.rejects(run((out+back).replaceAll('e123000b','e123002a')),/invalid player or vehicle identity/);
});
