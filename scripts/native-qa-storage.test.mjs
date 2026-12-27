import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync, spawn, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  isCoreTypeCheck,
  isFocusedFrontendCheck,
  assertQaOutputPath,
  beginQaStorage,
  disposeQaScratch,
  sealQaScratch,
  admitCargoOutput,
  recoverQaScratch,
  qaProcessOwnershipActive,
  stopQaProcess,
  waitForQaExit,
  watchOutputBudget,
  embeddedFrontendConfig,
  exportDevelopmentBuild,
  retainGeneratedSchemaState,
  readDevelopmentStorage,
  withDevelopmentWorkspace,
  withIntensiveLease, monitorIntensive, capturePlan, editorBudget, radeonCounterName, sharedGraphicsSample, compileWorkers, intensivePressure, runDevelopmentCommand,
} from './native-qa-storage.mjs';
import { prepareDesktopArguments } from './desktop.mjs';
import { isOfflineCoreTest } from './cargo.mjs';
import { safeQaCopy } from './qa-safe-copy.mjs';

test('inline owned operations record their actual origin and clean their disposable output', () => {
  const env={...process.env};
  for(const name of ['CARGO_TARGET_DIR','SPARK_BUILD_WORKSPACE','SPARK_BUILD_NONCE','SPARK_GENERATED_ROOT','SPARK_QA_STORAGE_ROOT'])delete env[name];
  const source=new URL('./native-qa-storage.mjs',import.meta.url).href;
  const run=spawnSync(process.execPath,['--input-type=module','-e',`import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {withDevelopmentWorkspace,readDevelopmentStorage} from ${JSON.stringify(source)};await withDevelopmentWorkspace('inline-regression',async c=>{await fs.writeFile(c.directory+'/probe.txt','bounded inline operation');const report=await readDevelopmentStorage();assert.ok(report.runs.some(row=>row.ownerPid===process.pid&&row.active));},{reservationBytes:8*1024**2});`],{env,encoding:'utf8',windowsHide:true});
  assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/"temporaryOutputDisposed":true/);
});

test('desktop build and native QA share one aggregate scratch budget', () => fixture(async parent => {
  const source = new URL('./native-qa-storage.mjs', import.meta.url).href;
  const env = {...process.env, SPARK_QA_STORAGE_ROOT: parent};
  for (const name of ['CARGO_TARGET_DIR', 'SPARK_BUILD_WORKSPACE', 'SPARK_BUILD_NONCE', 'SPARK_GENERATED_ROOT']) delete env[name];
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs/promises';
    import path from 'node:path';
    import assert from 'node:assert/strict';
    import { beginQaStorage, withDevelopmentWorkspace } from ${JSON.stringify(source)};
    const root = ${JSON.stringify(parent)};
    const qa = path.join(root, 'native-qa');
    await fs.mkdir(qa);
    const finish = await beginQaStorage(qa, {workflow: 'aggregate-regression', appSha256: 'c'.repeat(64),
      reservationBytes: 4 * 1024 ** 3, minimumFreeBytes: 0});
    try {
      await assert.rejects(withDevelopmentWorkspace('desktop', async () => assert.fail('Admission should refuse'),
        {reservationBytes: 13 * 1024 ** 3}), /aggregate storage budget/);
      assert.ok(!(await fs.readdir(root)).some(name => name.startsWith('run-')),
        'Rejected admission should leave no build workspace');
    } finally { await finish('passed'); }
  `], {env, encoding: 'utf8', windowsHide: true});
  assert.equal(run.status, 0, run.stderr);
}));

test('a second process preserves another startup namespace before its receipt is published', async () => {
  const env={...process.env};
  for(const name of ['CARGO_TARGET_DIR','SPARK_BUILD_WORKSPACE','SPARK_BUILD_NONCE','SPARK_GENERATED_ROOT','SPARK_QA_STORAGE_ROOT'])delete env[name];
  const {root}=await readDevelopmentStorage();await fs.mkdir(root,{recursive:true});
  const pending=await fs.mkdtemp(path.join(root,'run-'));
  try {
    const source=new URL('./native-qa-storage.mjs',import.meta.url).href;
    const run=spawnSync(process.execPath,['--input-type=module','-e',`import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {withDevelopmentWorkspace} from ${JSON.stringify(source)};await withDevelopmentWorkspace('pending-admission-regression',async()=>{assert.ok((await fs.stat(${JSON.stringify(pending)})).isDirectory(),'Another process owns the unpublished namespace');},{reservationBytes:8*1024**2});`],{env,encoding:'utf8',windowsHide:true});
    assert.equal(run.status,0,run.stderr);assert.ok((await fs.stat(pending)).isDirectory());
    assert.deepEqual(await fs.readdir(pending),[]);
  } finally {await fs.rmdir(pending).catch(error=>{if(error.code!=='ENOENT')throw error;});}
});

test('stdin operations use the real storage API identity and leave no generated tree', () => {
  const env={...process.env};
  for(const name of ['CARGO_TARGET_DIR','SPARK_BUILD_WORKSPACE','SPARK_BUILD_NONCE','SPARK_GENERATED_ROOT','SPARK_QA_STORAGE_ROOT'])delete env[name];
  const source=new URL('./native-qa-storage.mjs',import.meta.url).href;
  const run=spawnSync(process.execPath,['--input-type=module','-'],{env,encoding:'utf8',windowsHide:true,
    input:`import fs from 'node:fs/promises';import {withDevelopmentWorkspace} from ${JSON.stringify(source)};await withDevelopmentWorkspace('stdin-regression',async c=>{await fs.writeFile(c.directory+'/tiny.txt','stdin output');},{reservationBytes:8*1024**2});`});
  assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/"temporaryOutputDisposed":true/);
});

test('live allocation sampling shares child deletion while pinning the root and validating its identity', {
  skip:process.platform!=='win32',
},()=>withDevelopmentWorkspace('live-directory-sharing',async context=>{
  await fixture(async parent=>{
    const root=await mkdir(path.join(parent,'live-root'));
    const child=await mkdir(path.join(root,'compiler-temp'));
    const script=String.raw`
      $ErrorActionPreference='Stop'
      Add-Type -Path $env:SPARK_METER_SOURCE
      $flags=[System.Reflection.BindingFlags]::NonPublic -bor [System.Reflection.BindingFlags]::Static
      [SparkPhysicalAudit].GetField('summaryMode',$flags).SetValue($null,$true)
      $visit=[SparkPhysicalAudit].GetMethod('OpenVisitDirectory',$flags)
      $open=[SparkPhysicalAudit].GetMethod('Open',$flags)
      if($visit){$handle=$visit.Invoke($null,@($env:SPARK_LIVE_CHILD,1))}else{$handle=$open.Invoke($null,@($env:SPARK_LIVE_CHILD,$true))}
      try {[System.IO.Directory]::Delete($env:SPARK_LIVE_CHILD);[Console]::WriteLine('child-delete-shared')} finally {$handle.Dispose()}
      [System.IO.Directory]::CreateDirectory($env:SPARK_LIVE_CHILD)|Out-Null
      $moving=$visit.Invoke($null,@($env:SPARK_LIVE_CHILD,1))
      try {
        $infoArgs=[object[]]@($moving,$null)
        $readOk=[SparkPhysicalAudit].GetMethod('GetFileInformationByHandle',$flags).Invoke($null,$infoArgs)
        if(-not $readOk){throw 'Cannot read owned directory identity'}
        [System.IO.Directory]::Move($env:SPARK_LIVE_CHILD,$env:SPARK_LIVE_CHILD+'-original')
        [System.IO.Directory]::CreateDirectory($env:SPARK_LIVE_CHILD)|Out-Null
        try {[SparkPhysicalAudit].GetMethod('RecheckLiveDirectory',$flags).Invoke($null,@($env:SPARK_LIVE_CHILD,$infoArgs[1]));throw 'Replacement identity unexpectedly accepted'}
        catch {if($_.Exception.GetBaseException().GetType().Name -ne 'MovingDirectoryException'){throw};[Console]::WriteLine('replacement-identity-refused')}
      } finally {$moving.Dispose()}
      $rootHandle=$visit.Invoke($null,@($env:SPARK_LIVE_ROOT,0))
      try {
        try {[System.IO.Directory]::Move($env:SPARK_LIVE_ROOT,$env:SPARK_LIVE_ROOT+'-moved');throw 'Root unexpectedly moved'}
        catch {if(($_.Exception.GetBaseException().HResult -band 65535) -ne 32){throw};[Console]::WriteLine('root-still-pinned')}
      } finally {$rootHandle.Dispose()}
      $regular=$open.Invoke($null,@($env:SPARK_LIVE_ROOT,$true))
      try { [Console]::WriteLine('original-open-contract-preserved') } finally {$regular.Dispose()}
    `;
    const run=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,encoding:'utf8',env:{...process.env,SPARK_METER_SOURCE:path.resolve('scripts/maintenance/physical-audit.cs'),SPARK_LIVE_ROOT:root,SPARK_LIVE_CHILD:child}});
    assert.equal(run.status,0,run.stdout+'\n'+run.stderr);
    assert.match(run.stdout,/child-delete-shared/);assert.match(run.stdout,/root-still-pinned/);assert.match(run.stdout,/original-open-contract-preserved/);assert.match(run.stdout,/replacement-identity-refused/);
    assert.ok((await fs.stat(child)).isDirectory());assert.ok((await fs.stat(root)).isDirectory());
  });
},{reservationBytes:8*1024**2}));

test('real Windows allocation summaries retain resident bytes, deduplicate file IDs and refuse junctions', {
  skip: process.platform !== 'win32',
}, () => withDevelopmentWorkspace('native-allocation-contract', async context => {
  const record = JSON.parse(await fs.readFile(path.join(context.env.SPARK_BUILD_WORKSPACE, 'storage-run.json'), 'utf8'));
  assert.ok(record.allocationMeter?.executable, 'Windows native allocation helper must be compiled from current source');
  await fixture(async parent => {
    const root = await mkdir(path.join(parent, 'measured'));
    await fs.writeFile(path.join(root, 'resident.bin'), Buffer.alloc(256, 7));
    await fs.writeFile(path.join(root, 'regular.bin'), Buffer.alloc(4096, 11));
    await fs.link(path.join(root, 'regular.bin'), path.join(root, 'hardlink.bin'));
    const read = (...exclude) => JSON.parse(execFileSync(record.allocationMeter.executable, ['--summary', root, ...exclude], { windowsHide: true, encoding: 'utf8' }));
    const before = read();
    assert.equal(before.errors, 0); assert.equal(before.files, 3);
    assert.equal(before.logicalBytes, 256 + 8192); assert.equal(before.uniqueFileObjects, 2);
    assert.equal(before.multiLinkEntries, 2);
    // Reproduce the Win32 state used by short-lived compiler object files.
    // A classic DeleteFile keeps the name pending while this owned handle is
    // open; metadata CreateFile reports access denied, not file-not-found.
    const heldScript=String.raw`
      Add-Type -Path $env:SPARK_METER_SOURCE
      Add-Type @'
using System; using System.Runtime.InteropServices; using System.ComponentModel; using Microsoft.Win32.SafeHandles;
public static class NativeHeldDelete {
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetFileInformationByHandle(SafeFileHandle file,int kind,ref int value,uint bytes);
  public static void Mark(SafeFileHandle file){int value=1;if(!SetFileInformationByHandle(file,4,ref value,4))throw new Win32Exception();}
}
'@
      $f=[System.IO.FileStream]::new($env:SPARK_PENDING_FILE,[System.IO.FileMode]::CreateNew,[System.IO.FileAccess]::ReadWrite,([System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete),4096,[System.IO.FileOptions]::DeleteOnClose)
      try {
        [NativeHeldDelete]::Mark($f.SafeFileHandle)
        try {$method=[SparkPhysicalAudit].GetMethod("Open",([System.Reflection.BindingFlags]::NonPublic -bor [System.Reflection.BindingFlags]::Static));$probe=$method.Invoke($null,@($env:SPARK_PENDING_FILE,$false));$probe.Dispose();[Console]::WriteLine("unexpected-open")}
        catch {$errorValue=$_.Exception;while($errorValue.InnerException){$errorValue=$errorValue.InnerException};[Console]::WriteLine("pending:"+$errorValue.NativeErrorCode)}
        [Console]::ReadLine()|Out-Null
      } finally {$f.Dispose()}
    `;
    const holder=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',heldScript],
      {env:{...process.env,SPARK_PENDING_FILE:path.join(root,'pending.bin'),SPARK_METER_SOURCE:path.resolve('scripts/maintenance/physical-audit.cs')},windowsHide:true,stdio:['pipe','pipe','pipe']});
    await context.trackProcess(holder);
    try{
      const message=await new Promise((resolve,reject)=>{holder.stdout.once('data',value=>resolve(value.toString()));holder.once('exit',code=>reject(Error('Pending-file fixture exited '+code)));});
      assert.match(message,/pending:5/);
      const pending=read();assert.equal(pending.errors,1);assert.equal(pending.busyErrors,1);
      assert.match(pending.firstIssue,/Win32=5 /);assert.equal(pending.files,before.files);
    }finally{await stopQaProcess(holder);}
    assert.equal(read().errors,0);
    const outside = await mkdir(path.join(parent, 'originals'));
    await fs.writeFile(path.join(outside, 'source.tag'), 'protected original');
    const alias = path.join(root, 'alias'); await fs.symlink(outside, alias, 'junction');
    try {
      const linked = read(); assert.equal(linked.reparseEntries, 1); assert.equal(linked.files, before.files);
      const excluded = read('alias'); assert.equal(excluded.reparseEntries, 0); assert.equal(excluded.uniqueAllocatedFileBytes, before.uniqueAllocatedFileBytes);
      assert.equal(await fs.readFile(path.join(outside, 'source.tag'), 'utf8'), 'protected original');
    } finally { await fs.unlink(alias); }
    assert.equal(read().uniqueAllocatedFileBytes, before.uniqueAllocatedFileBytes);
  });
}, { reservationBytes: 8 * 1024 ** 2 }));


test('a failed development action stops only its tracked writer and preserves the original error', () => {
  const env={...process.env};
  for(const name of ['CARGO_TARGET_DIR','SPARK_BUILD_WORKSPACE','SPARK_BUILD_NONCE','SPARK_GENERATED_ROOT','SPARK_QA_STORAGE_ROOT'])delete env[name];
  const source=new URL('./native-qa-storage.mjs',import.meta.url).href;
  const input=`import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {withDevelopmentWorkspace,stopQaProcess} from ${JSON.stringify(source)};
let tracked,untracked,root;const failedStep=Error('deliberate native validation failure');
const start=async()=>{const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});return child;};
try{untracked=await start();await assert.rejects(withDevelopmentWorkspace('failed-action-regression',async context=>{root=context.env.SPARK_BUILD_WORKSPACE;await fs.writeFile(context.directory+'/generated.tag','owned disposable output');tracked=await start();await context.trackProcess(tracked);throw failedStep;},{reservationBytes:8*1024**2}),error=>error===failedStep);assert.ok(tracked.exitCode!==null||tracked.signalCode!==null,'The failed action must finish its own writer');assert.equal(untracked.exitCode,null);assert.equal(untracked.signalCode,null);process.kill(untracked.pid,0);await assert.rejects(fs.stat(root),{code:'ENOENT'});console.log('failed-action: original error and untracked process preserved');}
finally{if(tracked)await stopQaProcess(tracked);if(untracked)await stopQaProcess(untracked);}
`;
  // A failed implementation may leave its monitor alive. Exit only this test
  // owner after its explicitly spawned writers are stopped; the next normal
  // admission recovers that owner's declared disposable scratch.
  const run=spawnSync(process.execPath,['--input-type=module','-e',input+'\nprocess.exit(0);'],{env,encoding:'utf8',windowsHide:true,timeout:15000});
  const cleanup=spawnSync(process.execPath,['--input-type=module','-e',`import {withDevelopmentWorkspace} from ${JSON.stringify(source)};await withDevelopmentWorkspace('failed-action-recovery',async()=>{}, {reservationBytes:8*1024**2});`],{env,encoding:'utf8',windowsHide:true,timeout:15000});
  assert.equal(cleanup.status,0,cleanup.stderr);
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,/failed-action: original error and untracked process preserved/);
});


test('an owned Windows preview tree stops before disposable native source is retired', {
  skip: process.platform !== 'win32',
}, () => withDevelopmentWorkspace('preview-tree-shutdown-regression', async context => {
  const ready = path.join(context.directory, 'preview-process.json');
  // The parent represents the launched QA app; its descendant represents the
  // exact private native preview. Do not discover or terminate by image name.
  const parent = spawn(process.execPath, ['-e', `
    const fs=require('node:fs'),{spawn}=require('node:child_process');
    const preview=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});
    preview.once('spawn',()=>fs.writeFileSync(process.argv[1],JSON.stringify({pid:preview.pid})));
    setInterval(()=>{},1000);
  `, ready], {stdio:'ignore',windowsHide:true});
  await context.trackProcess(parent);
  try {
    let preview;
    const deadline=Date.now()+10000;
    while(!preview&&Date.now()<deadline){
      preview=await fs.readFile(ready,'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
      if(!preview)await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.ok(Number.isSafeInteger(preview?.pid)&&preview.pid>0,'The exact descendant identity is observed before shutdown');
    process.kill(preview.pid,0);
    await stopQaProcess(parent);
    assert.ok(parent.exitCode!==null||parent.signalCode!==null);
    assert.throws(()=>process.kill(preview.pid,0),{code:'ESRCH'},'The preview must not survive its owner and write during scratch cleanup');
    assert.equal(JSON.parse(await fs.readFile(ready,'utf8')).pid,preview.pid,'Native source remains available until writers have exited');
  } finally {await stopQaProcess(parent);}
}, {reservationBytes:8*1024**2}));

test('a failed action still retires its owned receipt when final measurement reports a budget failure', () => {
  const env={...process.env};
  for(const name of ['CARGO_TARGET_DIR','SPARK_BUILD_WORKSPACE','SPARK_BUILD_NONCE','SPARK_GENERATED_ROOT','SPARK_QA_STORAGE_ROOT'])delete env[name];
  const source=new URL('./native-qa-storage.mjs',import.meta.url).href;
  const input=`import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {withDevelopmentWorkspace} from ${JSON.stringify(source)};let root;await assert.rejects(withDevelopmentWorkspace('failed-action-monitor-retirement',async context=>{root=context.env.SPARK_BUILD_WORKSPACE;await fs.writeFile(context.directory+'/generated.bin',Buffer.alloc(131072,7));throw Error('validation failed during growth');},{reservationBytes:65536}),/storage budget/);await assert.rejects(fs.stat(root),{code:'ENOENT'});`;
  const run=spawnSync(process.execPath,['--input-type=module','-e',input],{env,encoding:'utf8',windowsHide:true,timeout:15000});
  assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/"temporaryOutputDisposed":true/);
});

test('a monitor failure retires its completed receipt without turning failure into success', () => {
  const env={...process.env};
  for(const name of ['CARGO_TARGET_DIR','SPARK_BUILD_WORKSPACE','SPARK_BUILD_NONCE','SPARK_GENERATED_ROOT','SPARK_QA_STORAGE_ROOT'])delete env[name];
  const source=new URL('./native-qa-storage.mjs',import.meta.url).href;
  const run=spawnSync(process.execPath,['--input-type=module','-e',`import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {withDevelopmentWorkspace} from ${JSON.stringify(source)};let root;await assert.rejects(withDevelopmentWorkspace('monitor-failure-retirement',async c=>{root=c.env.SPARK_BUILD_WORKSPACE;await fs.writeFile(c.directory+'/generated.bin',Buffer.alloc(131072,7));},{reservationBytes:65536}),/storage budget/);await assert.rejects(fs.stat(root),{code:'ENOENT'});`],{env,encoding:'utf8',windowsHide:true});
  assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/"temporaryOutputDisposed":true/);
});

test('native allocation monitoring repeats an incomplete summary and fails closed on repeated truncation', {skip: process.platform !== 'win32'}, async (t) => {
  const compiler = path.join(process.env.SystemRoot ?? 'C:/Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  if (!(await fs.stat(compiler).catch(() => null))?.isFile()) {
    t.skip('Native Windows metadata compiler unavailable');
    return;
  }
  const env = {...process.env};
  for (const key of ['CARGO_TARGET_DIR', 'SPARK_BUILD_WORKSPACE', 'SPARK_BUILD_NONCE', 'SPARK_GENERATED_ROOT', 'SPARK_QA_STORAGE_ROOT']) delete env[key];
  const source = new URL('./native-qa-storage.mjs', import.meta.url).href;
  const input = `
    import processHelpers from 'node:child_process';
    import {syncBuiltinESMExports} from 'node:module';
    import assert from 'node:assert/strict';
    const original = processHelpers.execFile;
    let truncated = 0, complete = 0, persistent = false;
    processHelpers.execFile = (file, args, options, callback) => original(file, args, options, (error, stdout, stderr) => {
      if (!error && String(file).endsWith('allocation-meter.exe') && args[0] === '--summary') {
        if (persistent || truncated === 0) {
          truncated++;
          callback(null, '{', stderr);
          return;
        }
        complete++;
      }
      callback(error, stdout, stderr);
    });
    syncBuiltinESMExports();
    const {withDevelopmentWorkspace} = await import(${JSON.stringify(source)});
    const opts = {reservationBytes: 512 * 1024 ** 2};
    await withDevelopmentWorkspace('allocation-truncated-once', async () => {}, opts);
    assert.equal(truncated, 1);
    assert.ok(complete > 0);
    persistent = true;
    await assert.rejects(withDevelopmentWorkspace('allocation-persistent-truncation', async () => {}, opts), /incomplete summary in three scans/);
    assert.ok(truncated >= 4);
  `;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', input], {env, encoding: 'utf8', windowsHide: true, timeout: 25000});
  assert.equal(run.status, 0, run.stderr);
  assert.equal([...run.stdout.matchAll(/"temporaryOutputDisposed":true/g)].length, 2);
});

async function fixture(run) {
  const temporaryParent = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(temporaryParent, 'spark-qa-storage-'));
  try {
    await run(root);
  } finally {
    assert.equal(await fs.realpath(root), root);
    assert.ok(root.startsWith(path.join(temporaryParent, 'spark-qa-storage-')));
    // Only this test's independent, explicitly resolved small temporary root.
    await fs.rm(root, { recursive: true });
  }
}

test('uncreated output resolves through its trusted ancestor without allocating a directory', () =>
  fixture(async (parent) => {
    const output = path.join(parent, 'not-created', 'nested');
    assert.equal(await assertQaOutputPath(output), output);
    await assert.rejects(fs.stat(path.dirname(output)), { code: 'ENOENT' });
    const alias = path.join(parent, 'alias');
    await fs.symlink(parent, alias, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(assertQaOutputPath(path.join(alias, 'not-created', 'nested')), /links|junctions/);
    await fs.writeFile(path.join(parent, 'file'), 'original');
    await assert.rejects(assertQaOutputPath(path.join(parent, 'file', 'child')), /directory|ENOTDIR/);
    assert.equal(await fs.readFile(path.join(parent, 'file'), 'utf8'), 'original');
  }));

test('Windows short, verbatim and case spellings share the same real disposable owner', {
  skip: process.platform !== 'win32',
}, () => fixture(async (parent) => {
  const short = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:SPARK_TEST_ALIAS).ShortPath'], {
    env: { ...process.env, SPARK_TEST_ALIAS: parent }, encoding: 'utf8', windowsHide: true,
  }).trim();
  const spellings = [path.toNamespacedPath(parent), parent[0].toLowerCase() + parent.slice(1), short];
  for (const [i, spelling] of spellings.entries()) {
    const supplied = path.join(spelling, `run-${i}`), canonical = path.join(parent, `run-${i}`);
    assert.equal(await assertQaOutputPath(supplied), canonical);
    await assert.rejects(fs.stat(canonical), { code: 'ENOENT' });
    await fs.mkdir(supplied);
    const finish = await beginQaStorage(supplied, options(parent));
    const scratch = await finish.createScratch('library');
    await fs.writeFile(path.join(scratch, 'tiny.tag'), 'test-only bytes');
    const result = await finish('passed');
    assert.equal(result.root, canonical);
    assert.equal(result.disposedBytes, 15);
    await assert.rejects(fs.stat(scratch), { code: 'ENOENT' });
  }
  for (const spelling of [path.toNamespacedPath(path.resolve('src')), path.resolve('src').toLowerCase(), path.resolve('Runtimes')])
    await assert.rejects(assertQaOutputPath(path.join(spelling, 'must-not-create')), /canonical source/);
  await assert.rejects(exportDevelopmentBuild(parent, path.toNamespacedPath(path.resolve('src', 'must-not-export'))), /outside the source/);

  // Reproduce the hosted runner's short TEMP username in the actual inline
  // wrapper, not just by comparing normalized strings.
  const env = { ...process.env, TEMP: short, TMP: short };
  for (const name of ['CARGO_TARGET_DIR', 'SPARK_BUILD_WORKSPACE', 'SPARK_BUILD_NONCE',
    'SPARK_GENERATED_ROOT', 'SPARK_QA_STORAGE_ROOT']) delete env[name];
  const source = new URL('./native-qa-storage.mjs', import.meta.url).href;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import {withDevelopmentWorkspace} from ${JSON.stringify(source)};await withDevelopmentWorkspace('short-temp-regression',async()=>{}, {reservationBytes:8*1024**2});`],
    { env, encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /"temporaryOutputDisposed":true/);
}));
test('external frontend configuration uses the unambiguous embedded file-list type', () => {
  const directory = path.resolve(os.tmpdir(), 'Spark build with spaces', 'web');
  const config = JSON.parse(JSON.stringify(embeddedFrontendConfig(directory)));
  assert.deepEqual(config.build.frontendDist, [directory]);
});

test('desktop embeds the frontend and keeps Tauri flags before Cargo arguments', () => {
  const config = JSON.stringify(embeddedFrontendConfig(os.tmpdir()));
  const result = prepareDesktopArguments(
    ['build', '--bundles', 'nsis', '--export-to', os.tmpdir(), '--', '--locked'],
    config,
  );
  assert.deepEqual(result.args, [
    'build',
    '--bundles',
    'nsis',
    '--features',
    'tauri/custom-protocol',
    '--config',
    config,
    '--',
    '--locked',
  ]);
  assert.equal(result.exportTo, os.tmpdir());
  assert.throws(() => prepareDesktopArguments(['build'], config), /export-to/);
  assert.throws(() => prepareDesktopArguments(['build', '--export-to', '--locked'], config), /folder/);
  assert.equal(
    prepareDesktopArguments(['build', '--no-bundle', '--features', 'a,tauri/custom-protocol'], config)
      .args[3],
    'a,tauri/custom-protocol',
  );
});

test('Tauri incidental schemas are disposed while pre-existing input and unrelated files survive', () =>
  fixture(async (parent) => {
    const schemas = path.join(parent, 'src-tauri', 'gen', 'schemas');
    await fs.mkdir(schemas, { recursive: true });
    const original = Buffer.from('{"owner":"existing configuration"}\n');
    await fs.writeFile(path.join(schemas, 'capabilities.json'), original);
    const restore = await retainGeneratedSchemaState(parent);
    await fs.writeFile(path.join(schemas, 'capabilities.json'), '{"generated":true}');
    await fs.writeFile(path.join(schemas, 'desktop-schema.json'), '{"generated":true}');
    await fs.writeFile(path.join(schemas, 'linux-schema.json'), '{"generated":true}');
    await fs.writeFile(path.join(schemas, 'unrelated.txt'), 'user input');
    await restore();
    assert.deepEqual(await fs.readFile(path.join(schemas, 'capabilities.json')), original);
    await assert.rejects(fs.stat(path.join(schemas, 'desktop-schema.json')), { code: 'ENOENT' });
    await assert.rejects(fs.stat(path.join(schemas, 'linux-schema.json')), { code: 'ENOENT' });
    assert.equal(await fs.readFile(path.join(schemas, 'unrelated.txt'), 'utf8'), 'user input');
  }));

test('Tauri schema cleanup preserves empty existing directories and removes generated ones', () =>
  fixture(async (parent) => {
    const existing = path.join(parent, 'existing');
    const existingSchemas = path.join(existing, 'src-tauri', 'gen', 'schemas');
    await fs.mkdir(existingSchemas, { recursive: true });
    await (await retainGeneratedSchemaState(existing))();
    assert.equal((await fs.stat(existingSchemas)).isDirectory(), true);

    await fs.mkdir(path.join(parent, 'src-tauri'));
    const restore = await retainGeneratedSchemaState(parent);
    const generated = path.join(parent, 'src-tauri', 'gen', 'schemas');
    await fs.mkdir(generated, { recursive: true });
    await fs.writeFile(path.join(generated, 'desktop-schema.json'), '{"generated":true}');
    await restore();
    await assert.rejects(fs.stat(path.dirname(generated)), { code: 'ENOENT' });
  }));

test('explicit build export copies only admitted artifacts and protects different existing output', () =>
  fixture(async (parent) => {
    const release = path.join(parent, 'release'),
      destination = path.join(parent, 'export');
    await fs.mkdir(path.join(release, 'bundle', 'nsis'), { recursive: true });
    await fs.writeFile(path.join(release, 'GuiltySpark.exe'), 'owned application');
    await fs.writeFile(path.join(release, 'bundle', 'nsis', 'Spark.exe'), 'owned installer');
    await fs.writeFile(path.join(release, 'debug.pdb'), 'disposable symbols');
    const result = await exportDevelopmentBuild(release, destination);
    const isolated = path.join(parent, 'single');
    const portable = await exportDevelopmentBuild(release, isolated, { executableOnly: true });
    assert.deepEqual(portable.files, result.files.filter(row => row.file === 'GuiltySpark.exe'));
    assert.deepEqual(await fs.readdir(isolated), ['GuiltySpark.exe']);
    assert.equal(result.files.length, 2);
    assert.match(result.sourceCommit, /^[a-f0-9]{40}$/);
    assert.equal(typeof result.workingTreeDirty, 'boolean');
    assert.equal(await fs.readFile(path.join(destination, 'GuiltySpark.exe'), 'utf8'), 'owned application');
    await assert.rejects(fs.stat(path.join(destination, 'debug.pdb')), { code: 'ENOENT' });
    assert.deepEqual(await exportDevelopmentBuild(release, destination), result);
    await fs.writeFile(path.join(destination, 'GuiltySpark.exe'), 'user-owned changed file');
    await assert.rejects(exportDevelopmentBuild(release, destination), /protected/);
    assert.equal(
      await fs.readFile(path.join(destination, 'GuiltySpark.exe'), 'utf8'),
      'user-owned changed file',
    );
    await assert.rejects(exportDevelopmentBuild(release, path.join(release, 'export')), /separate/);
    await assert.rejects(exportDevelopmentBuild(release, path.resolve('target', 'export')), /outside/);
  }));
const options = (root) => ({
  workflow: 'contract',
  appSha256: 'a'.repeat(64),
  reservationBytes: 512 * 1024,
  totalBytes: 4 * 1024 * 1024,
  minimumFreeBytes: 0,
  storageRoot: path.join(root, 'catalog'),
});
const mkdir = async (directory) => {
  await fs.mkdir(directory);
  return directory;
};

test('source checkout refuses new generated output while allowing read-only legacy recovery', () =>
  fixture(async (parent) => {
    const root = await mkdir(path.join(parent, 'isolated-policy'));
    await fs.mkdir(path.join(root, 'scripts/maintenance'), { recursive: true });
    await fs.mkdir(path.join(root, 'artifacts'));
    // Only this module and a tiny policy fixture; never a repository/SDK copy.
    const moduleFile = path.join(root, 'scripts/native-qa-storage.mjs');
    await fs.copyFile(new URL('./native-qa-storage.mjs', import.meta.url), moduleFile);
    const policy = JSON.parse(
      await fs.readFile(new URL('./maintenance/retention-policy.json', import.meta.url), 'utf8'),
    );
    await fs.writeFile(
      path.join(root, 'scripts/maintenance/retention-policy.json'),
      JSON.stringify({ ...policy, qaRunBytes: 100, qaTotalBytes: 200, qaMinimumFreeBytes: 0 }),
    );
    await fs.writeFile(path.join(root, 'artifacts/evidence.bin'), Buffer.alloc(120));
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
    import assert from 'node:assert/strict';import path from 'node:path';
    const {assertQaOutputPath}=await import(process.argv[1]);const root=process.argv[2];
    await assert.rejects(assertQaOutputPath(path.join(root,'artifacts/small'),{reservationBytes:40}),/Source-only checkout/);
    await assert.rejects(assertQaOutputPath(path.join(root,'artifacts/large')),/Source-only checkout/);
    await assertQaOutputPath(path.join(root,'artifacts/metadata'),{reservationBytes:0});
    for(const reservationBytes of [-1,101,NaN])await assert.rejects(assertQaOutputPath(path.join(root,'artifacts/invalid'),{reservationBytes}),/per-run reservation/);
    console.log('source-only admission enforced; historical content unchanged');
  `,
        pathToFileURL(moduleFile).href,
        root,
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 30000 },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /historical content unchanged/);
    assert.equal((await fs.stat(path.join(root, 'artifacts/evidence.bin'))).size, 120);
    assert.deepEqual(await fs.readdir(path.join(root, 'artifacts')), ['evidence.bin']);
  }));

test('shared Cargo admission reuses one cache and refuses growth without deleting accepted output', () =>
  fixture(async (parent) => {
    const cache = await mkdir(path.join(parent, 'target'));
    await fs.writeFile(path.join(cache, 'accepted.exe'), 'valid');
    for (let i = 0; i < 3; i++)
      assert.equal((await admitCargoOutput(cache, { budget: 20, reserve: 10, minimumFree: 0 })).bytes, 5);
    await assert.rejects(
      admitCargoOutput(cache, { budget: 10, reserve: 10, minimumFree: 0 }),
      /budget exhausted/,
    );
    assert.equal(await fs.readFile(path.join(cache, 'accepted.exe'), 'utf8'), 'valid');
    assert.deepEqual(await fs.readdir(cache), ['accepted.exe']);
    const alias = path.join(parent, 'target-alias');
    await fs.symlink(cache, alias, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(
      admitCargoOutput(alias, { budget: 20, reserve: 10, minimumFree: 0 }),
      /links|junctions/,
    );
    await assert.rejects(
      admitCargoOutput(path.resolve('src'), { budget: 20, reserve: 10, minimumFree: 0 }),
      /overlap/,
    );
  }));

test('first-build monitor admits an initially absent output directory without a false budget failure', () =>
  fixture(async (parent) => {
    const output = path.join(parent, 'fresh-target'),
      monitor = watchOutputBudget(output, { budget: 65536, intervalMs: 20 });
    await monitor.sample();
    assert.equal(monitor.state.error, null);
    await fs.mkdir(output);
    await fs.writeFile(path.join(output, 'new.rlib'), 'new compiler output');
    await monitor.sample();
    const result = await monitor.stop();
    assert.equal(result.error, null);
    assert.equal(result.peakLogicalBytes, 19);
  }));

test('filesystem notifications update real counts before periodic reconciliation and stop cleanly', () =>
  fixture(async parent => {
    const output = await mkdir(path.join(parent, 'watched'));
    const monitor = watchOutputBudget(output, { budget: 65536, intervalMs: 2000 });
    try {
      await monitor.sample();
      assert.equal(monitor.state.current.files, 0);
      await fs.mkdir(path.join(output, 'nested'));
      await fs.writeFile(path.join(output, 'nested', 'actual.bin'), Buffer.alloc(4096, 7));
      const until = performance.now() + 1800;
      while (performance.now() < until && monitor.state.current.files !== 1)
        await new Promise(resolve => setTimeout(resolve, 25));
      assert.equal(monitor.state.current.logicalBytes, 4096);
      assert.equal(monitor.state.current.files, 1);
      assert.equal(monitor.state.current.directories, 2);
      assert.equal(monitor.state.current.reason, 'filesystem');
      assert.ok(monitor.state.filesystemEvents > 0);
      assert.ok(monitor.state.current.availableBytes > 0);
      assert.ok(monitor.state.current.allocatedBytes === null || monitor.state.current.allocatedBytes >= 4096);
    } finally { await monitor.stop(); }
    const count = monitor.state.samples;
    await fs.writeFile(path.join(output, 'after.bin'), 'watcher closed');
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(monitor.state.samples, count);
  }));

test('source monitoring skips protected containers without following their junctions', () =>
  fixture(async parent => {
    const root = await mkdir(path.join(parent, 'source'));
    const original = await mkdir(path.join(parent, 'originals'));
    await fs.writeFile(path.join(original, 'original.map'), 'unchanged game input');
    await fs.symlink(original, path.join(root, 'protected-runtime'), process.platform === 'win32' ? 'junction' : 'dir');
    await fs.writeFile(path.join(root, 'source.ts'), 'source code');
    const monitor = watchOutputBudget(root, { budget: 65536, excludeNames: ['protected-runtime'], intervalMs: 10000 });
    await monitor.sample();
    assert.equal(monitor.state.error, null);
    assert.equal(monitor.state.current.files, 1);
    assert.equal(monitor.state.current.logicalBytes, 11);
    await monitor.stop();
    assert.equal(await fs.readFile(path.join(original, 'original.map'), 'utf8'), 'unchanged game input');
  }));

test('live progress stays bound to its lease and a changed owner prevents cleanup', () =>
  fixture(async parent => {
    const root = await mkdir(path.join(parent, 'run')), finish = await beginQaStorage(root, options(parent));
    const scratch = await finish.createScratch('scratch');
    await fs.writeFile(path.join(scratch, 'keep.bin'), 'unknown changed ownership');
    await finish.sample();
    const file = path.join(root, 'storage-run.json');
    const record = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(record.monitoring.current.files >= 1, true);
    assert.ok(['startup', 'explicit'].includes(record.monitoring.current.reason));
    await fs.writeFile(file, JSON.stringify({ ...record, nonce: 'unrecognized-owner' }));
    await finish.sample();
    await assert.rejects(finish('failed'), /owner changed/);
    assert.equal(await fs.readFile(path.join(scratch, 'keep.bin'), 'utf8'), 'unknown changed ownership');
  }));

test('the review-blocked preservation index cannot become a disposable output', () =>
  fixture(async parent => {
    const protectedFile = path.resolve('preserved/recovery-metadata/preservation-index.json');
    const before = await fs.stat(protectedFile).catch(error => { if(error.code==='ENOENT')return null;throw error; });
    const root = await mkdir(path.join(parent, 'run')), finish = await beginQaStorage(root, options(parent));
    await assert.rejects(assertQaOutputPath(protectedFile), /canonical source/);
    await assert.rejects(finish.registerDisposable(protectedFile), /owned QA scratch/);
    await finish('passed');
    const after = await fs.stat(protectedFile).catch(error => { if(error.code==='ENOENT')return null;throw error; });
    assert.equal(after?.size, before?.size);
    assert.equal(after?.mtimeMs, before?.mtimeMs);
  }));

test('QA run records native source identity and outcome; removes only sealed scratch', () =>
  fixture(async (parent) => {
    const root = await mkdir(path.join(parent, 'run')),
      finish = await beginQaStorage(root, options(parent));
    let record = JSON.parse(await fs.readFile(path.join(root, 'storage-run.json'), 'utf8'));
    assert.equal(record.active, true);
    assert.match(record.sourceCommit, /^[a-f0-9]{40}$/);
    const scratch = path.join(root, 'temporary.exe'),
      source = path.join(root, 'unique.map');
    await fs.writeFile(scratch, 'regenerable application copy');
    await fs.writeFile(source, 'irreplaceable source evidence');
    const seal = await finish.registerDisposable(scratch);
    await assert.rejects(disposeQaScratch(root, seal), /Active QA/);
    await assert.rejects(finish('unknown'), /explicit/);
    await finish('failed');
    record = JSON.parse(await fs.readFile(path.join(root, 'storage-run.json'), 'utf8'));
    assert.equal(record.status, 'failed');
    assert.equal(record.active, false);
    assert.equal(record.disposedBytes, 28);
    assert.equal(await fs.readFile(source, 'utf8'), 'irreplaceable source evidence');
    await assert.rejects(fs.stat(scratch), { code: 'ENOENT' });
  }));

test('QA cache retirement removes only complete CRX installers from a declared disposable profile', () =>
  fixture(async parent => {
    const root = await mkdir(path.join(parent, 'run')), finish = await beginQaStorage(root, options(parent));
    const owned = await finish.createScratch('owner');
    const profile = await mkdir(path.join(await mkdir(path.join(owned, 'webview')), 'EBWebView'));
    const cache = await mkdir(path.join(profile, 'component_crx_cache'));
    const installed = path.join(await mkdir(path.join(profile, 'WidevineCdm')), 'installed.dll');
    await fs.writeFile(installed, 'installed component must remain');
    const crx = Buffer.alloc(32); crx.write('Cr24'); crx.writeUInt32LE(3, 4); crx.writeUInt32LE(8, 8);
    await fs.writeFile(path.join(cache, 'hash-named-installer'), crx);
    await fs.writeFile(path.join(cache, 'metadata.json'), '{"installed":true}');
    await fs.writeFile(path.join(cache, 'partial.crx'), crx.subarray(0, 15));
    await assert.rejects(finish.retireWebviewInstallers('../outside'), /declared active QA/);
    const result = await finish.retireWebviewInstallers('owner');
    assert.equal(result.logicalBytes, 32); assert.equal(result.retired.length, 1);
    assert.match(result.retired[0].sha256, /^[a-f0-9]{64}$/);
    assert.equal(result.kept.length, 2);
    await assert.rejects(fs.stat(path.join(cache, 'hash-named-installer')), { code: 'ENOENT' });
    assert.equal(await fs.readFile(installed, 'utf8'), 'installed component must remain');
    assert.equal(await fs.readFile(path.join(cache, 'metadata.json'), 'utf8'), '{"installed":true}');
    assert.deepEqual(await fs.readFile(path.join(cache, 'partial.crx')), crx.subarray(0, 15));
    await finish('passed');
  }));

test('changed, unrelated, replaced and linked scratch cannot be disposed', () =>
  fixture(async (parent) => {
    const root = await mkdir(path.join(parent, 'run')),
      finish = await beginQaStorage(root, options(parent));
    const file = path.join(root, 'changed.bin');
    await fs.writeFile(file, 'before');
    const seal = await finish.registerDisposable(file);
    await fs.writeFile(file, 'after!');
    await assert.rejects(finish('passed'), /changed/);
    assert.equal(await fs.readFile(file, 'utf8'), 'after!');
    await assert.rejects(
      disposeQaScratch(path.join(parent, 'other'), seal, { ownerFinished: true }),
      /ownership/,
    );
    await fs.unlink(file);
    await fs.writeFile(file, 'before');
    await assert.rejects(disposeQaScratch(root, seal, { ownerFinished: true }), /changed|identity/);
    const folder = await mkdir(path.join(root, 'folder')),
      link = path.join(root, 'alias');
    await fs.symlink(folder, link, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(finish.registerDisposable(link), /link|junction/);
    assert.equal(await fs.readFile(file, 'utf8'), 'before');
  }));

test('interrupted runs keep reservations and block growth instead of silently evicting evidence', () =>
  fixture(async (parent) => {
    const root = await mkdir(path.join(parent, 'interrupted'));
    await beginQaStorage(root, { ...options(parent), totalBytes: 640 * 1024 });
    const next = await mkdir(path.join(parent, 'next'));
    await assert.rejects(beginQaStorage(next, { ...options(parent), totalBytes: 640 * 1024 }), /budget/);
    assert.equal(JSON.parse(await fs.readFile(path.join(root, 'storage-run.json'), 'utf8')).active, true);
    await assert.rejects(fs.stat(path.join(next, 'storage-run.json')), { code: 'ENOENT' });
  }));

test('an unknown or interrupted admission lock is preserved rather than deleted by another run', () =>
  fixture(async (parent) => {
    const root = await mkdir(path.join(parent, 'run')),
      storageRoot = await mkdir(path.join(parent, 'catalog'));
    const leases = await mkdir(path.join(storageRoot, '.leases')),
      lock = path.join(leases, 'admission.lock');
    await fs.writeFile(lock, 'unresolved owner checkpoint');
    await assert.rejects(beginQaStorage(root, options(parent)), /active or interrupted/);
    assert.equal(await fs.readFile(lock, 'utf8'), 'unresolved owner checkpoint');
    await assert.rejects(fs.stat(path.join(root, 'storage-run.json')), { code: 'ENOENT' });
  }));

test('repeated equivalent QA fixtures dispose copied inputs; only bounded receipts accumulate', () =>
  fixture(async (parent) => {
    const counts = [];
    for (let n = 0; n < 4; n++) {
      const root = await mkdir(path.join(parent, 'repeat-' + n)),
        finish = await beginQaStorage(root, options(parent));
      const scratch = await mkdir(path.join(root, 'scratch'));
      await fs.writeFile(path.join(scratch, 'small.weapon'), Buffer.alloc(64 * 1024, 7));
      await finish.registerDisposable(scratch);
      await fs.writeFile(path.join(root, 'readback.json'), JSON.stringify({ sameNativeInput: true }));
      await finish('passed');
      const report = JSON.parse(await fs.readFile(path.join(root, 'storage-run.json'), 'utf8'));
      assert.equal(report.disposedBytes, 64 * 1024);
      assert.ok(report.logicalBytes < 8192);
      counts.push(report.files);
      await assert.rejects(fs.stat(scratch), { code: 'ENOENT' });
    }
    assert.equal(new Set(counts).size, 1);
  }));

test('fresh declared namespaces are reclaimed on pass and failure while exact native fixtures survive', () =>
  fixture(async (parent) => {
    for (const status of ['passed', 'failed']) {
      const root = await mkdir(path.join(parent, status)),
        finish = await beginQaStorage(root, options(parent));
      const scratch = await finish.createScratch('library');
      await fs.writeFile(path.join(scratch, 'source.map'), 'native accepted output');
      await fs.writeFile(path.join(scratch, 'temporary.map'), Buffer.alloc(64 * 1024, 9));
      await finish.retain(path.join(scratch, 'source.map'), 'Accepted independent native compile fixture');
      const result = await finish(status);
      assert.equal(result.status, status);
      assert.equal(result.disposedBytes, 64 * 1024);
      assert.equal(await fs.readFile(path.join(scratch, 'source.map'), 'utf8'), 'native accepted output');
      assert.deepEqual(await fs.readdir(scratch), ['source.map']);
    }
  }));

test('scratch cannot adopt an existing source tree or remove a replaced directory', () =>
  fixture(async (parent) => {
    const root = await mkdir(path.join(parent, 'run')),
      finish = await beginQaStorage(root, options(parent));
    const existing = await mkdir(path.join(root, 'existing'));
    await fs.writeFile(path.join(existing, 'source'), 'original');
    await assert.rejects(finish.createScratch('existing'), { code: 'EEXIST' });
    const scratch = await finish.createScratch('scratch');
    await fs.rename(scratch, path.join(root, 'moved'));
    await fs.mkdir(scratch);
    await fs.writeFile(path.join(scratch, 'new'), 'replacement must survive');
    await assert.rejects(finish('failed'), /identity changed/);
    assert.equal(await fs.readFile(path.join(scratch, 'new'), 'utf8'), 'replacement must survive');
    assert.equal(await fs.readFile(path.join(existing, 'source'), 'utf8'), 'original');
  }));

test('cleanup handles read-only independent copies without changing a shared original', () =>
  fixture(async (parent) => {
    const original = path.join(parent, 'original.weapon');
    await fs.writeFile(original, 'sealed original');
    await fs.chmod(original, 0o444);
    try {
      const root = await mkdir(path.join(parent, 'run')),
        finish = await beginQaStorage(root, options(parent));
      const scratch = await finish.createScratch('tags'),
        copy = path.join(scratch, 'copy.weapon');
      await fs.copyFile(original, copy);
      await fs.chmod(copy, 0o444);
      await finish('failed');
      await assert.rejects(fs.stat(scratch), { code: 'ENOENT' });
      const next = await mkdir(path.join(parent, 'shared')),
        other = await beginQaStorage(next, options(parent));
      const shared = await other.createScratch('tags');
      await fs.link(original, path.join(shared, 'shared.weapon'));
      try {
        await other('failed');
      } catch (error) {
        assert.match(String(error), /shared|changed|EPERM/);
      }
      assert.equal(await fs.readFile(original, 'utf8'), 'sealed original');
      assert.equal((await fs.stat(original)).mode & 0o200, 0);
    } finally {
      await fs.chmod(original, 0o600);
    }
  }));

test('a killed real harness recovers only its declared scratch and refuses a changed lease first', () =>
  fixture(async (parent) => {
    const root = await mkdir(path.join(parent, 'run'));
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
    import fs from 'node:fs/promises';import path from 'node:path';import {pathToFileURL} from 'node:url';
    const {beginQaStorage}=await import(pathToFileURL(process.argv[1]).href);const root=process.argv[2],options=JSON.parse(process.argv[3]);
    const finish=await beginQaStorage(root,options);const scratch=await finish.createScratch('library');
    await fs.writeFile(path.join(scratch,'generated.map'),Buffer.alloc(65536,5));
    const app=path.join(root,'temporary.exe');await fs.writeFile(app,'copy-app');await finish.registerDisposable(app);
    await fs.writeFile(path.join(root,'readback.json'),'unique readback');console.log('ready');setInterval(()=>{},1000);
  `,
        path.resolve('scripts/native-qa-storage.mjs'),
        root,
        JSON.stringify(options(parent)),
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    );
    let stderr = '';
    child.stderr.on('data', (b) => (stderr += b));
    await new Promise((resolve, reject) => {
      child.stdout.once('data', resolve);
      child.once('exit', (code) => reject(Error('Harness exited ' + code + ' ' + stderr)));
    });
    await assert.rejects(recoverQaScratch(root, { storageRoot: options(parent).storageRoot }), /active/);
    await stopQaProcess(child);
    const leaseDir = path.join(options(parent).storageRoot, '.leases');
    const leaseFile = path.join(
      leaseDir,
      (await fs.readdir(leaseDir)).find((name) => name.endsWith('.json')),
    );
    const original = await fs.readFile(leaseFile, 'utf8');
    await fs.writeFile(leaseFile, JSON.stringify({ ...JSON.parse(original), nonce: 'changed' }));
    await assert.rejects(
      recoverQaScratch(root, { storageRoot: options(parent).storageRoot }),
      /lease differs/,
    );
    assert.equal((await fs.stat(path.join(root, 'library/generated.map'))).size, 65536);
    const changedLifetime=JSON.parse(original);
    if(changedLifetime.processIdentities?.owner){
      const pin=changedLifetime.processIdentities.owner;
      changedLifetime.processIdentities.owner=pin.slice(0,-1)+(pin.endsWith('0')?'1':'0');
      await fs.writeFile(leaseFile,JSON.stringify(changedLifetime));
      await assert.rejects(recoverQaScratch(root,{storageRoot:options(parent).storageRoot}),/lease differs/);
      assert.equal(await fs.readFile(path.join(root,'library/generated.map')).then(bytes=>bytes.length),65536);
    }
    await fs.writeFile(leaseFile, original);
    const recovered = await recoverQaScratch(root, { storageRoot: options(parent).storageRoot });
    assert.equal(recovered.status, 'interrupted');
    assert.equal(recovered.disposedBytes, 65544);
    await assert.rejects(fs.stat(path.join(root, 'temporary.exe')), { code: 'ENOENT' });
    await assert.rejects(fs.stat(path.join(root, 'library')), { code: 'ENOENT' });
    assert.equal(await fs.readFile(path.join(root, 'readback.json'), 'utf8'), 'unique readback');
  }));

test('runtime budget stops a real owned writer and failed cleanup reclaims its generated bytes', () =>
  fixture(async (parent) => {
    const root = await mkdir(path.join(parent, 'run')),
      finish = await beginQaStorage(root, { ...options(parent), reservationBytes: 128 * 1024 });
    const scratch = await finish.createScratch('library');
    const child = spawn(
      process.execPath,
      [
        '-e',
        `const fs=require('fs');const file=process.argv[1];setInterval(()=>fs.appendFileSync(file,Buffer.alloc(4096,4)),15);`,
        path.join(scratch, 'growth.bin'),
      ],
      { stdio: 'ignore', windowsHide: true },
    );
    await finish.trackProcess(child);
    try {
      for (let i = 0; i < 50 && child.exitCode === null && child.signalCode === null; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        await finish.sample();
      }
      assert.ok(child.exitCode !== null || child.signalCode !== null, 'Over-budget child must be stopped');
      const liveFailure=JSON.parse(await fs.readFile(path.join(root,'storage-run.json'),'utf8'));
      assert.equal(liveFailure.active,true);
      assert.match(liveFailure.monitoring.error,/storage budget/);
      await assert.rejects(finish('failed'), /storage budget/);
      const result = JSON.parse(await fs.readFile(path.join(root, 'storage-run.json'), 'utf8'));
      assert.equal(result.status, 'failed');
      assert.ok(result.monitoring.peakLogicalBytes > 128 * 1024);
      assert.ok(result.disposedBytes > 0);
      await assert.rejects(fs.stat(scratch), { code: 'ENOENT' });
    } finally {
      await stopQaProcess(child);
    }
  }));

test('obsolete .local outputs and linked output ancestors are rejected before creation', () =>
  fixture(async (parent) => {
    const obsolete = path.join(parent, '.local', 'next');
    await assert.rejects(assertQaOutputPath(obsolete), /Obsolete/);
    await assert.rejects(fs.stat(path.join(parent, '.local')), { code: 'ENOENT' });
    const real = await mkdir(path.join(parent, 'real')),
      alias = path.join(parent, 'alias');
    await fs.symlink(real, alias, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(assertQaOutputPath(path.join(alias, 'run')), /links|junctions/);
    const result = spawnSync(process.execPath, ['scripts/cargo.mjs', '--version'], {
      cwd: path.resolve('.'),
      env: { ...process.env, CARGO_TARGET_DIR: obsolete },
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /obsolete .local/i);
    const desktop = spawnSync(process.execPath, ['scripts/desktop.mjs', 'info'], {
      cwd: path.resolve('.'),
      env: { ...process.env, CARGO_TARGET_DIR: obsolete },
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.notEqual(desktop.status, 0);
    assert.match(desktop.stderr, /obsolete .local/i);
    await assert.rejects(fs.stat(path.join(parent, '.local')), { code: 'ENOENT' });
  }));

test('copy admission rejects self copy, generated descendants, links and quota before invoking native helper', () =>
  fixture(async (parent) => {
    const source = await mkdir(path.join(parent, 'source'));
    await fs.writeFile(path.join(source, 'small.weapon'), 'tiny fixture');
    await assert.rejects(safeQaCopy(source, path.join(source, 'nested')), /contain/);
    const alias = path.join(parent, 'alias');
    await fs.symlink(source, alias, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(safeQaCopy(alias, path.join(parent, 'copied')), /linked/);
    await fs.mkdir(path.join(source, 'artifacts'));
    await fs.writeFile(path.join(source, 'artifacts', 'copy'), 'no');
    await assert.rejects(safeQaCopy(source, path.join(parent, 'copied')), /generated/);
    await fs.rm(path.join(source, 'artifacts'), { recursive: true });
    const prior = process.env.SPARK_QA_COPY_BUDGET_BYTES;
    process.env.SPARK_QA_COPY_BUDGET_BYTES = '4';
    try {
      await assert.rejects(safeQaCopy(source, path.join(parent, 'copied')), /above its/);
    } finally {
      if (prior === undefined) delete process.env.SPARK_QA_COPY_BUDGET_BYTES;
      else process.env.SPARK_QA_COPY_BUDGET_BYTES = prior;
    }
    await assert.rejects(fs.stat(path.join(parent, 'copied')), { code: 'ENOENT' });
  }));

test('concurrent compiler temp renames do not abort measurement-only QA admission',()=>fixture(async parent=>{
 const storage=await mkdir(path.join(parent,'admission')),writer=await mkdir(path.join(storage,'other-active-compiler'));
 const script=`const fs=require('fs'),p=require('path'),root=process.argv[1];console.log('ready');const end=Date.now()+20000;let n=0;while(Date.now()<end){const a=p.join(root,'rmeta'+n++),b=a+'.gone';fs.writeFileSync(a,Buffer.alloc(256,7));fs.renameSync(a,b);fs.unlinkSync(b);}`;
 const child=spawn(process.execPath,['-e',script,writer],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 try {
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('error',reject);});
  for(let i=0;i<8;i++){
   const output=await mkdir(path.join(storage,'owned-'+i));
   const finish=await beginQaStorage(output,{workflow:'measurement-race-test',appSha256:'a'.repeat(64),storageRoot:storage,reservationBytes:1024**2,totalBytes:64*1024**2,minimumFreeBytes:0});
   await finish('passed');
   assert.equal(child.exitCode,null,'admission must not stop another active compiler');
  }
 }finally{child.kill();await new Promise(resolve=>child.exitCode!==null?resolve():child.once('close',resolve));}
 assert.ok((await fs.stat(writer)).isDirectory(),'unowned writer directory is retained');
}));


test('Windows transient manifest locks preserve the previous receipt and retry bounded atomic replacement', {skip:process.platform!=='win32'},()=>fixture(async parent=>{
 const storage=await mkdir(path.join(parent,'storage')),output=await mkdir(path.join(storage,'owned'));
 const finish=await beginQaStorage(output,{workflow:'manifest-retry-test',appSha256:'a'.repeat(64),storageRoot:storage,reservationBytes:1024**2,totalBytes:64*1024**2,minimumFreeBytes:0});
 await finish.createScratch('baseline');
 const file=path.join(output,'scratch-ownership.json'),before=await fs.readFile(file),rename=fs.rename;let denied=0;
 try {
  fs.rename=async(from,to)=>{if(to===file&&denied++<2){assert.deepEqual(await fs.readFile(file),before);throw Object.assign(Error('simulated temporary Windows sharing lock'),{code:'EPERM'});}return rename(from,to);};
  await finish.createScratch('content');assert.equal(denied,3);
 }finally{fs.rename=rename;}
 assert.notDeepEqual(await fs.readFile(file),before);
 await finish('passed');
 assert.equal((await fs.readdir(output)).some(name=>name.includes('.tmp-')),false);
}));

test('manifest replacement errors do not delete the previous receipt or leave this writes temporary copy',()=>fixture(async parent=>{
 const storage=await mkdir(path.join(parent,'storage')),output=await mkdir(path.join(storage,'owned'));
 const finish=await beginQaStorage(output,{workflow:'manifest-error-test',appSha256:'a'.repeat(64),storageRoot:storage,reservationBytes:1024**2,totalBytes:64*1024**2,minimumFreeBytes:0});
 await finish.createScratch('baseline');
 const file=path.join(output,'scratch-ownership.json'),progressFile=path.join(output,'storage-run.json'),before=await fs.readFile(file),rename=fs.rename;
 let attempts=0,failedTemporary,activeProgress,progress,passed=false,releaseProgress,observeProgress;
 const held=new Promise(resolve=>observeProgress=resolve),released=new Promise(resolve=>releaseProgress=resolve);
 try {
  fs.rename=async(from,to)=>{
   if(to===file){attempts++;failedTemporary=from;throw Object.assign(Error('nontransient failure'),{code:'EIO'});}
   if(to===progressFile&&!activeProgress){activeProgress=from;observeProgress();await released;}
   return rename(from,to);
  };
  progress=finish.sample('deterministic-active-progress-writer');await held;
  await assert.rejects(finish.createScratch('content'),{code:'EIO'});
  assert.equal(attempts,1);assert.deepEqual(await fs.readFile(file),before);
  const remaining=(await fs.readdir(output)).filter(name=>name.includes('.tmp-'));
  const activeRecord=JSON.parse(await fs.readFile(activeProgress,'utf8'));
  console.log('MANIFEST_TEMP_REPRO',JSON.stringify({failedTemporary,activeProgress,remaining,activeOwnerPid:activeRecord.ownerPid,activeOperation:activeRecord.workflow,activeNonce:activeRecord.nonce,failedTemporaryExists:await fs.stat(failedTemporary).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;})}));
  // The failed ownership-manifest write must remove its own nonce. A live
  // progress writer is independent and must survive until its rename commits.
  await assert.rejects(fs.stat(failedTemporary),{code:'ENOENT'});
  assert.deepEqual(remaining,[path.basename(activeProgress)]);
  assert.equal(activeRecord.ownerPid,process.pid);assert.equal(activeRecord.workflow,'manifest-error-test');
  assert.equal(activeRecord.nonce,JSON.parse(await fs.readFile(progressFile,'utf8')).nonce);
  assert.equal(activeRecord.active,true);assert.deepEqual(JSON.parse(await fs.readFile(activeProgress,'utf8')),activeRecord);
  releaseProgress();await progress;fs.rename=rename;
  // Retain ownership of the in-memory content namespace after EIO; a later
  // successful registration persists it without adopting unrelated files.
  await finish.createScratch('recovered');
  const recovered=JSON.parse(await fs.readFile(file,'utf8'));assert.deepEqual(recovered.directories.map(row=>row.relative).sort(),['baseline','content','recovered']);
  passed=true;
 }finally{
  releaseProgress();await progress;fs.rename=rename;await finish(passed?'passed':'failed');
 }
 assert.equal((await fs.readdir(output)).some(name=>name.includes('.tmp-')),false,'No orphan remains after all owned writers finish');
}));


test('an owned signal-exited child can be awaited again without a lost exit-event hang',{timeout:10000},async()=>{
 const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});
 try{
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
  child.kill('SIGTERM');await waitForQaExit(child);
  assert.ok(child.exitCode!==null||child.signalCode!==null);
  await waitForQaExit(child);
 }finally{await stopQaProcess(child);await waitForQaExit(child);}
});


test('QA lifetime pins distinguish reused PIDs while preserving live and unknown owners', async()=>{
 const old='windows:133000000000000000',current='windows:134000000000000000';
 const record={ownerPid:111,writers:[222],processIdentities:{owner:old,writers:[{pid:222,identity:old,exited:false}]}};
 assert.equal(await qaProcessOwnershipActive(record,{live:()=>true,identity:async()=>current}),false);
 assert.equal(await qaProcessOwnershipActive(record,{live:()=>true,identity:async pid=>pid===222?old:current}),true);
 assert.equal(await qaProcessOwnershipActive(record,{live:()=>true,identity:async()=>null}),true);
 assert.equal(await qaProcessOwnershipActive({ownerPid:111,writers:[222]},{live:()=>true,identity:async()=>current}),true);
 assert.equal(await qaProcessOwnershipActive({...record,processIdentities:{owner:old,writers:[{pid:222,identity:old,exited:true}]}},{live:pid=>pid===222,identity:async()=>old}),false);
 await assert.rejects(qaProcessOwnershipActive({...record,processIdentities:{owner:old,writers:[]}}),/inventory differs/);
});


test('real QA child lifetime and observed exit are pinned in both owner receipts', {
 skip: !['win32','linux'].includes(process.platform),
},()=>fixture(async parent=>{
 const root=await mkdir(path.join(parent,'lifetime-owner'));
 const finish=await beginQaStorage(root,options(parent));
 const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});
 await finish.trackProcess(child);
 try {
  const record=JSON.parse(await fs.readFile(path.join(root,'storage-run.json'),'utf8'));
  assert.ok(record.processIdentities.owner,'Owner creation time must come from the native process');
  const pin=record.processIdentities.writers.find(row=>row.pid===child.pid);
  assert.ok(pin?.identity);assert.equal(pin.exited,false);
  const leaseFolder=path.join(options(parent).storageRoot,'.leases');
  const leases=await fs.readdir(leaseFolder);const file=leases.find(name=>name.endsWith('.json'));
  const lease=JSON.parse(await fs.readFile(path.join(leaseFolder,file),'utf8'));
  assert.deepEqual(lease.processIdentities,record.processIdentities);
  const justWriter={...record,ownerPid:record.ownerPid,processIdentities:{owner:record.processIdentities.owner,writers:[pin]},writers:[child.pid]};
  assert.equal(await qaProcessOwnershipActive(justWriter,{live:pid=>pid===child.pid}),true);
  const different=structuredClone(justWriter);different.processIdentities.writers[0].identity=pin.identity.slice(0,-1)+(pin.identity.endsWith('0')?'1':'0');
  assert.equal(await qaProcessOwnershipActive(different,{live:pid=>pid===child.pid}),false,'A native queried different creation identity cannot be the recorded writer');
  await stopQaProcess(child);await finish.sample('child-exit');
  const ended=JSON.parse(await fs.readFile(path.join(root,'storage-run.json'),'utf8'));
  assert.equal(ended.processIdentities.writers.find(row=>row.pid===child.pid).exited,true);
 }finally{await stopQaProcess(child);await finish('passed');}
}));


test('a completed development namespace disappearing during recovery does not abort another run',async()=>{
 const {root}=await readDevelopmentStorage();await fs.mkdir(root,{recursive:true});
 const prior=await fs.mkdtemp(path.join(root,'run-')),parked=prior+'-owned-recovery-race';
 const finish=await beginQaStorage(prior,{workflow:'source-development',appSha256:'a'.repeat(64),storageRoot:root,reservationBytes:8*1024**2});
 await finish('passed');const receipt=path.join(prior,'storage-run.json'),read=fs.readFile;let retired=false,reads=0;
 try{
  fs.readFile=async(file,...args)=>{const value=await read(file,...args);if(!retired&&path.resolve(String(file))===receipt&&++reads===2){retired=true;assert.equal(path.dirname(parked),root);assert.equal(path.dirname(prior),root);await fs.rename(prior,parked);}return value;};
  await withDevelopmentWorkspace('completed-recovery-race',async()=>{assert.ok(retired,'The old receipt was actually observed before retirement');},{reservationBytes:8*1024**2});
  fs.readFile=read;await fs.rename(parked,prior);retired=false;
  const before=await read(receipt),inspect=fs.lstat,missing=Object.assign(Error('Child inventory disappeared in an existing root'),{code:'ENOENT'});
  try{
   fs.lstat=async(file,...args)=>{if(path.resolve(String(file))===prior&&args[0]?.bigint)throw missing;return inspect(file,...args);};
   await assert.rejects(withDevelopmentWorkspace('existing-root-still-protected',async()=>{throw Error('Must not admit after failed inventory');},{reservationBytes:8*1024**2}),error=>error===missing);
   assert.ok((await inspect(prior)).isDirectory());assert.deepEqual(await read(receipt),before,'An existing completed receipt must remain unchanged');
  }finally{fs.lstat=inspect;}

 }finally{
  fs.readFile=read;if(retired)await fs.rename(parked,prior);
  // Only this test's completed namespace is restored, then retired normally by
  // the existing nonce/hash/ownership protocol; no recursive test cleanup.
  await withDevelopmentWorkspace('completed-recovery-race-cleanup',async()=>{},{reservationBytes:8*1024**2});
 }
 await assert.rejects(fs.stat(prior),{code:'ENOENT'});await assert.rejects(fs.stat(parked),{code:'ENOENT'});
});


test('sealed inventory admits monitored large trees and retains the same hard entry ceiling', () =>
  fixture(async parent => {
    const root = await mkdir(path.join(parent, 'run'));
    const finish = await beginQaStorage(root, options(parent));
    const scratch = await finish.createScratch('large-tree');
    const template = await fs.lstat(scratch, {bigint:true});
    const original = {lstat:fs.lstat, readdir:fs.readdir};
    let count = 100001;
    // A metadata-only tree exercises the real inventory limit without creating
    // hundreds of thousands of disposable NTFS entries just to test a bound.
    const virtualIndex = file => {
      if (path.dirname(String(file)) !== scratch) return null;
      const match = /^entry-(\d+)$/.exec(path.basename(String(file)));
      return match && Number(match[1]) < count ? Number(match[1]) : null;
    };
    fs.lstat = async (file, ...args) => {
      const index = virtualIndex(file);
      return index === null ? original.lstat(file, ...args)
        : {...template, ino:BigInt(index+1), isDirectory:()=>true,
            isFile:()=>false, isSymbolicLink:()=>false};
    };
    fs.readdir = async (file, ...args) => {
      if (String(file) === scratch) return Array.from({length:count}, (_, i)=>'entry-'+i);
      return virtualIndex(file) === null ? original.readdir(file, ...args) : [];
    };
    try {
      const seal = await sealQaScratch(root, scratch);
      assert.equal(seal.inventory.rows.length, count+1, 'Include the pinned root and every descendant');
      assert.equal(seal.inventory.bytes, 0);
      count = 200001;
      await assert.rejects(sealQaScratch(root, scratch), error => error.message === 'QA inventory exceeds its bounded file/depth limit');
    } finally {
      Object.assign(fs, original);
      await finish('passed');
    }
  }));

for (const changed of [false,true]) test('busy candidate cleanup '+(changed?'protects changed files':'retries a released executable'),
  {skip:process.platform!=='win32'}, async t => fixture(async parent => {
    const root=path.join(parent,'run-busy');
    await fs.mkdir(root);
    const finish=await beginQaStorage(root,options(parent));
    const file=path.join(await finish.createScratch('application'),'GuiltySpark.exe');
    await fs.writeFile(file,'verified');
    const unlink=fs.unlink;
    let attempts=0;
    t.mock.method(fs,'unlink',async target=>{
      if (path.resolve(target)===file && ++attempts===1) {
        if(changed) await fs.writeFile(file,'modified');
        throw Object.assign(Error('Windows sharing violation'),{code:'EBUSY'});
      }
      return unlink(target);
    });
    if(changed){
      await assert.rejects(finish('passed'),/Busy scratch changed/);
      assert.equal(await fs.readFile(file,'utf8'),'modified');
      assert.equal(attempts,1);
    }else{
      await finish('passed');
      assert.equal(attempts,2);
      await assert.rejects(fs.stat(file),{code:'ENOENT'});
    }
  }));

test('shared intensive lease refuses competing owners and retains replacements',()=>fixture(async parent=>{
  const file=path.join(parent,'Spark-Forerunner-intensive-v1.lock');
  await withIntensiveLease(parent,'test',async()=>{
    const text=await fs.readFile(file,'utf8');
    assert.equal(JSON.parse(text).ownerPid,process.pid);
    await assert.rejects(withIntensiveLease(parent,'second',()=>assert.fail()),/Cannot reserve/);
    assert.equal(await fs.readFile(file,'utf8'),text);
  });
  await assert.rejects(fs.stat(file),{code:'ENOENT'});
  await assert.rejects(withIntensiveLease(parent,'failed',async()=>{throw Error('child failed');}),/child failed/);
  await assert.rejects(fs.stat(file),{code:'ENOENT'});
  await assert.rejects(withIntensiveLease(parent,'changed',async()=>{
    await fs.rename(file,file+'.prior');
    await fs.writeFile(file,'other owner');
  }),/Retained/);
  assert.equal(await fs.readFile(file,'utf8'),'other owner');
}));

test('Radeon editor reads the selected adapter and shared headroom without borrowing another card budget',()=>{
  assert.equal(radeonCounterName('0,92807'),'luid_0x00000000_0x00016a87_phys_0');
  assert.throws(()=>radeonCounterName('0,4294967296'));
  assert.throws(()=>radeonCounterName('0,10;'));
  const adapter=radeonCounterName('0,92807');
  const prefix='\\\\PC\\GPU Engine(pid_';
  const load=')\\Utilization Percentage';
  const same='_'+adapter.toUpperCase()+'_eng_0_engtype_3D';
  const names=['(PDH-CSV 4.0)','\\\\PC\\GPU Adapter Memory('+adapter+')\\Shared Usage',
    prefix+'5'+same+load,prefix+'6'+same+load,prefix+'5'+same.replace('_0_engtype','_1_engtype')+load,
    prefix+'9'+same.replace('16A87','13A36')+load];
  const sample=(values,card=adapter)=>sharedGraphicsSample('"'+names.join('","')+'"\r\n"now","'+values.join('","')+'"\r\nExiting',12000,9000,card);
  assert.throws(()=>sample([0]));
  assert.throws(()=>sample(['',1,2,3,4]));
  assert.throws(()=>sample([0,1,'',3,4]));
  assert.throws(()=>sample([0,1,2,3,4],radeonCounterName('0,10')));
  assert.deepEqual(sample([2097152,20.5,21,40,100]),{gpu:41.5,sharedUsedMiB:2,vram:9000});
});

test('only locked offline core library or named integration tests skip the web build', () => {
  const prefix = ['test', '-p', 'spark-core'];
  const suffix = ['--locked', '--offline', '--'];
  const matches = (...targets) => isOfflineCoreTest([...prefix, ...targets, ...suffix, '--nocapture']);
  assert.ok(matches('--lib'));
  assert.ok(matches('--test', 'one'));
  assert.ok(matches('--test', 'one', '--test', 'two_2', '--test', 'three'));
  for (const targets of [[], ['--lib', '--test', 'one'], ['--test', 'one', '--lib'],
    ['--test', 'one', '--workspace'], ['--test', 'one', '--test'], ['--tests']])
    assert.equal(matches(...targets), false);
  for (const name of ['', '--lib', '../test', 'two words', '*', 'bad-name'])
    assert.equal(matches('--test', 'one', '--test', name), false);
  const args = [...prefix, '--test', 'one', '--test', 'two', ...suffix];
  for (const [i, value] of [[0, 'build'], [1, '--package'], [2, 'other'], [7, '--workspace'],
    [8, '--features'], [9, '--release']])
    assert.equal(isOfflineCoreTest(args.with(i, value)), false);
  assert.equal(isOfflineCoreTest(args.slice(0, -1)), false);
});

test('only the offline single-worker core library check can use the focused Rust limit',()=>{
  const args=['check','-p','spark-core','--lib','--locked','--offline','-j','1'];
  assert.ok(isCoreTypeCheck(args));
  for(const [i,value] of [[0,'build'],[2,'guilty-spark'],[3,'--tests'],[7,'2']])
    assert.equal(isCoreTypeCheck(args.with(i,value)),false);
  assert.equal(isCoreTypeCheck([...args,'--workspace']),false);
  assert.equal(isCoreTypeCheck(args.slice(0,-2)),false);
});

test('focused frontend headroom is restricted to explicit single-worker source checks',()=>{
  const testArgs=['node_modules/vitest/vitest.mjs','run','src/bspAssembly.test.ts','src\\components\\TagFields.test.tsx','--maxWorkers=1'];
  const typeArgs=['--single-threaded','node_modules/typescript/bin/tsc','--noEmit','--incremental','false'];
  assert.ok(isFocusedFrontendCheck(testArgs));
  assert.ok(isFocusedFrontendCheck(typeArgs));
  for (const args of [
    testArgs.toSpliced(2,2),testArgs.with(2,'src/../other.test.ts'),testArgs.with(3,'--browser'),
    testArgs.with(4,'--maxWorkers=4'),testArgs.with(0,'scripts/desktop.mjs'),testArgs.slice(0,-1),
    typeArgs.slice(1),typeArgs.with(2,'--build'),[...typeArgs,'--watch'],
  ]) assert.equal(isFocusedFrontendCheck(args),false);
});

test('shared intensive limits gate admission, hard pressure and sustained load',()=>{
  const base={cpu:64,gpu:34,ram:8192,commit:8192,vram:4096,disk:12288};
  assert.equal(intensivePressure(base,true),0);
  for(const key of ['ram','commit']){
    const single=(amount,admission)=>intensivePressure({...base,[key]:amount},admission,0,false,0,undefined,'frontend-single');
    assert.equal(single(3072,true),0);
    assert.throws(()=>single(3071,true));
    assert.equal(single(2560,false),0);
    assert.throws(()=>single(2559,false));
  }
  const small={...base,commit:4096,ram:4096};
  assert.equal(intensivePressure(small,true,0,false,0,undefined,true),0);
  for(const key of ['ram','commit']){
    assert.throws(()=>intensivePressure({...small,[key]:4095},true,0,false,0,undefined,true));
    assert.equal(intensivePressure({...small,[key]:2560},false,0,false,0,undefined,true),0);
    assert.throws(()=>intensivePressure({...small,[key]:2559},false,0,false,0,undefined,true));
  }
  assert.throws(()=>intensivePressure(small,true,0,false));
  assert.throws(()=>intensivePressure(small,true,0,true,0,undefined,true));
  assert.throws(()=>intensivePressure({...base,ram:5119},false,0,true,0,undefined,true));
  for(const [kind,limit] of [['native-tag-check',512],['frontend-types',1536]]){
    const constrained={...base,ram:5120+limit,commit:5120+limit};
    assert.equal(intensivePressure(constrained,true,0,false,0,undefined,kind),0);
    for(const key of ['ram','commit'])assert.throws(()=>intensivePressure({...constrained,[key]:5119+limit},true,0,false,0,undefined,kind));
    assert.throws(()=>intensivePressure(constrained,true,0,true,0,undefined,kind));
    assert.throws(()=>intensivePressure(constrained,true,0,false,0,undefined,'other'));
  }
  const core={...base,ram:4136,commit:4136,cpu:100};
  for(const key of ['ram','commit']){
    const full=(v,entry,rendering=false)=>intensivePressure({...base,[key]:v},entry,0,rendering,0,undefined,'latest-single');
    assert.equal(full(6144,true),0);
    assert.throws(()=>full(6143,true));
    assert.throws(()=>full(6144,true,true));
    assert.equal(full(2048,false),0);
    assert.throws(()=>full(2047,false));
    assert.equal(compileWorkers(base,'latest-single'),1);
    const check=(v,entry)=>intensivePressure({...core,[key]:v},entry,2,false,0,undefined,'core-types');
    assert.equal(check(4136,true),0);
    assert.throws(()=>check(4135,true));
    assert.equal(check(2048,false),0);
    assert.throws(()=>check(2047,false));
    assert.equal(compileWorkers({...base,ram:16000,commit:16000,[key]:10240}),2);
  }
  assert.equal(compileWorkers({...base,ram:16000,commit:16000}),4);
  assert.equal(compileWorkers({...base,ram:16000,commit:16000,cpu:100}),1);
  assert.equal(compileWorkers({...base,ram:16000,commit:16000},'core-types'),1);
  assert.throws(()=>intensivePressure(core,true,0,true,0,undefined,'core-types'));
  assert.equal(capturePlan(710).compact,true);
  assert.equal(capturePlan(2200).compact,false);
  assert.equal(intensivePressure({...base,vram:710},true,0,true,capturePlan(710).planned),0);
  assert.throws(()=>intensivePressure({...base,vram:710},true,0,true,capturePlan(710,true).planned));
  assert.equal(intensivePressure({...base,cpu:96,gpu:99},true),0);
  assert.equal(intensivePressure({...base,gpu:100,vram:1024},true,0,false),0);
  assert.equal(intensivePressure({...base,gpu:100,vram:512},false,2,false),0);
  assert.equal(intensivePressure({...base,vram:0},false,0,false),0);
  assert.equal(intensivePressure({...base,vram:1200},true,0,true,editorBudget()),0);
  assert.throws(()=>intensivePressure({...base,vram:1200},true,0,true,editorBudget(3)));
  assert.equal(intensivePressure({...base,vram:240},false,0,true,0,{vram:260}),0);
  assert.throws(()=>intensivePressure({...base,vram:240},false,0,true,0,{vram:490}));
  assert.equal(intensivePressure({...base,cpu:100},false,2,false),0);
  for(const [key,v] of Object.entries({ram:8191,commit:8191,vram:0,disk:12287}))
    assert.throws(()=>intensivePressure({...base,[key]:v},true));
  for(const [key,v] of Object.entries({ram:5119,commit:5119,vram:0,disk:8191,gpu:NaN}))
    assert.throws(()=>intensivePressure({...base,[key]:v},false));
  assert.equal(intensivePressure({...base,cpu:90},false,1),0);
  assert.equal(intensivePressure(base,false,2),0);
  assert.throws(()=>intensivePressure({...base,gpu:95},false,2));
});

test('a slow Windows build gets one bounded package check window',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const advance=ms=>{now+=ms;t.mock.timers.tick(ms);};
  for(const [compile,remaining] of [[100000,800000],[880000,300000],[900000,0]]){
    const guard=monitorIntensive(null,900,[],null,false,{vram:4096});
    try{
      advance(compile);
      if(remaining){
        guard.beginPackageChecks();
        assert.throws(()=>guard.beginPackageChecks(),/Invalid package/);
        advance(remaining-1);
        guard.check();
        advance(1);
      }
      assert.throws(()=>guard.check(),/time limit/);
      assert.throws(()=>guard.beginPackageChecks(),/time limit/);
    }finally{await guard.drain();}
  }
});

test('Windows QA job drains descendants on success, failure and timeout',
 {skip:process.platform!=='win32',timeout:30000},()=>fixture(async parent=>{
  const root=await mkdir(path.join(parent,'run-job'));
  const finish=await beginQaStorage(root,{...options(parent),nativeAllocation:true,reservationBytes:3*1024**2});
  let ok=false;
  try {
    assert.ok(finish.commandGuard);
    const memory=execFileSync(finish.commandGuard.executable,['--memory'],{encoding:'utf8',windowsHide:true}).trim().split(/\s+/).map(Number);
    assert.ok(memory.length===2&&memory.every(n=>Number.isSafeInteger(n)&&n>=0));
    const message=execFileSync(finish.commandGuard.executable,
      ['--run-owned',String(process.pid),'8',process.execPath,'-e',"process.stdout.write('build output')"],
      {encoding:'utf8',windowsHide:true,timeout:10000});
    assert.equal(message,'build output');
    const capped=spawnSync(finish.commandGuard.executable,
      ['--run-focused',String(process.pid),'8',process.execPath,'-e',"process.stdout.write('focused output')"],
      {encoding:'utf8',windowsHide:true,timeout:10000});
    assert.equal(capped.status,0);
    assert.match(capped.stderr,/Spark job wallMs=\d+ peakCommitMiB=[1-9]/);
    assert.equal(capped.stdout,'focused output');
    assert.match(capped.stderr,/peak job commit [1-9][0-9]* MiB of 1536 MiB/);
    for(const [flag,limit] of [['--run-tag-check',512],['--run-types',1536],['--run-core-types',2088],['--run-latest-single',4096]]){
      const run=spawnSync(finish.commandGuard.executable,[flag,String(process.pid),'8',process.execPath,'-e','process.exit(0)'],
        {encoding:'utf8',windowsHide:true,timeout:10000});
      assert.equal(run.status,0);
      if (flag==='--run-core-types') {
        const measured=run.stderr.match(/Core check RAM (\d+) MiB commit (\d+) MiB job limit (\d+) MiB/);
        assert.ok(measured,run.stderr);
        const [,ram,commit,budget]=measured.map(Number);
        assert.equal(budget, Math.min(2862,Math.min(ram,commit)-2048));
        assert.ok(budget>=limit);
        assert.ok(run.stderr.includes('of '+budget+' MiB'));
      } else assert.ok(run.stderr.includes('of '+limit+' MiB'));
    }
    const scratch=await finish.createScratch('clients');
    for(const [mode,code] of [['success',0],['failure',7],['timeout',124]]){
      const pidFile=path.join(scratch,mode+'.txt');
      const program=[
        "const cp=require('node:child_process'),fs=require('node:fs');",
        "const child=cp.spawn(process.execPath,['-e','setTimeout(()=>{},10000)'],{windowsHide:true,stdio:'ignore'});",
        "fs.writeFileSync(process.argv[1],String(child.pid));child.unref();",
        mode==='timeout'?'setTimeout(()=>{},10000);':'process.exitCode='+code+';'
      ].join('');
      const run=runDevelopmentCommand(process.execPath,['-e',program,pidFile],{
        commandGuard:finish.commandGuard,trackProcess:finish.trackProcess,env:process.env,deadlineSeconds:mode==='timeout'?2:8});
      if(code)await assert.rejects(run,new RegExp('exit '+code+'\\b'));
      else await run;
      const pid=Number(await fs.readFile(pidFile,'utf8'));
      assert.ok(pid>0);
      for(let i=0;i<20;i++){
        try{process.kill(pid,0);}catch{break;}
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
    }
    // A disposable owner exits without waiting. Its worker must not survive.
    const signal=path.join(scratch,'owner-exit.txt');
    const owner=spawn(process.execPath,['-e',[
      "const fs=require('node:fs');",
      "const cmd=\"require('node:fs').writeFileSync(process.argv[1],String(process.pid));setTimeout(()=>{},10000)\";",
      "const watcher=require('node:child_process').spawn(process.argv[1],['--run-owned',String(process.pid),'8',process.execPath,'-e',cmd,process.argv[2]],{windowsHide:true,stdio:'ignore'});",
      "watcher.unref();setInterval(()=>{if(fs.existsSync(process.argv[2]))process.exit(0)},50);setTimeout(()=>process.exit(1),4000);"
    ].join(''),finish.commandGuard.executable,signal],{windowsHide:true,stdio:'ignore'});
    await finish.trackProcess(owner);
    await waitForQaExit(owner);
    assert.equal(owner.exitCode,0);
    const orphan=Number(await fs.readFile(signal,'utf8'));
    assert.ok(orphan>0);
    for(let i=0;i<30;i++){
      try{process.kill(orphan,0);}catch{break;}
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.throws(()=>process.kill(orphan,0),{code:'ESRCH'});
    ok=true;
  } finally {await finish(ok?'passed':'failed');}
}));
