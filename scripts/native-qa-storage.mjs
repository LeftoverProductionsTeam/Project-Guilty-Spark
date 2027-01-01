// Bounded native QA ownership. Source/unknown files stay protected. A harness
// may declare a NEW scratch namespace before any writer starts; that namespace
// is disposable on success, failure or recovery, with explicit retained files.
import fs from 'node:fs/promises';
import { createReadStream, watch as watchFs } from 'node:fs';
import path from 'node:path';
import { execFileSync, execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import os from 'node:os';
const policy = JSON.parse(
  await fs.readFile(new URL('./maintenance/retention-policy.json', import.meta.url), 'utf8'),
);
// Admission, live measurement and sealed cleanup share one bounded tree capacity.
const MAX_QA_TREE_ENTRIES = 200000;
const ordinary = (value) =>
  process.platform === 'win32' && value.startsWith('\\\\?\\')
    ? value.slice(0, 8).toUpperCase() === '\\\\?\\UNC\\'
      ? '\\\\' + value.slice(8)
      : value.slice(4)
    : value;
const key = (value) => (process.platform === 'win32' ? ordinary(value).toLowerCase() : value);
const contains = (parent, child) => {
  const relative = path.relative(key(parent), key(child));
  return (
    relative === '' ||
    (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))
  );
};
const isLive = (pid) => {
  if (!Number.isSafeInteger(pid) || pid < 1) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
};
// Lifetime pins extend the existing nonce-bound owner receipt. They never
// grant permission to stop a process; unknown/legacy live PIDs stay protected.
async function processIdentity(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return null;
  if (process.platform === 'linux') {
    try {
      const [stat,boot]=await Promise.all([fs.readFile('/proc/'+pid+'/stat','utf8'),fs.readFile('/proc/sys/kernel/random/boot_id','utf8')]);
      const start=stat.slice(stat.lastIndexOf(') ')+2).split(' ')[19];
      if(!/^[0-9]+$/.test(start)||!/^[a-f0-9-]{36}$/.test(boot.trim()))return null;
      return 'linux:'+boot.trim()+':'+start;
    } catch { return null; }
  }
  if (process.platform !== 'win32') return null;
  // Only a numeric PID and creation time are queried. No paths, command lines,
  // environment, credentials or Windows security settings are read or changed.
  const script='$ErrorActionPreference="Stop";try{$p=[Diagnostics.Process]::GetProcessById('+pid+');$p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString([Globalization.CultureInfo]::InvariantCulture)}catch{exit 2}';
  return new Promise(resolve=>execFile('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:5000,maxBuffer:4096},(error,stdout)=>{
    const value=(stdout??'').trim();resolve(!error&&/^[0-9]{10,20}$/.test(value)?'windows:'+value:null);
  }));
}
const validProcessIdentity=value=>value===null||typeof value==='string'&&(/^(windows):[0-9]{10,20}$/.test(value)||/^linux:[a-f0-9-]{36}:[0-9]+$/.test(value));
export async function qaProcessOwnershipActive(record, {live=isLive,identity=processIdentity}={}) {
  if(!Number.isSafeInteger(record.ownerPid)||record.ownerPid<1||!Array.isArray(record.writers)||record.writers.length>4096||record.writers.some(pid=>!Number.isSafeInteger(pid)||pid<1))throw Error('Invalid QA process ownership');
  const pins=record.processIdentities;
  if(pins!==undefined&&(!pins||!validProcessIdentity(pins.owner)||!Array.isArray(pins.writers)||pins.writers.length!==record.writers.length||pins.writers.some((row,i)=>row.pid!==record.writers[i]||typeof row.exited!=='boolean'||!validProcessIdentity(row.identity))))throw Error('QA process lifetime inventory differs');
  const observed=[{pid:record.ownerPid,identity:pins?.owner??null,exited:false},...record.writers.map((pid,i)=>pins?.writers[i]??{pid,identity:null,exited:false})];
  for(const row of observed){
    if(row.exited||!live(row.pid))continue;
    if(!row.identity)return true;
    const current=await identity(row.pid);
    // A failed/unsupported query is never evidence of death or PID reuse.
    if(!current||current.split(':')[0]!==row.identity.split(':')[0]||current===row.identity)return true;
  }
  return false;
}
async function qaOwnerActive(record) {
  return qaProcessOwnershipActive({ownerPid:record.ownerPid,writers:[],processIdentities:record.processIdentities?{owner:record.processIdentities.owner,writers:[]}:undefined});
}
async function noLinks(file) {
  for (let current = path.resolve(ordinary(file)); ; current = path.dirname(current)) {
    const info = await fs.lstat(current).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (info?.isSymbolicLink())
      throw Error('QA output cannot follow symbolic links, junctions or reparse aliases');
    if (path.dirname(current) === current) break;
  }
}
// Resolve even an uncreated output through its nearest existing, non-linked
// ancestor. Windows TEMP commonly contains an 8.3 username: that spelling and
// a verbatim prefix are not a junction or permission to escape the source guard.
async function canonicalOutputPath(file) {
  const absolute = path.resolve(ordinary(file));
  await noLinks(absolute);
  const missing = [];
  for (let ancestor = absolute; ; ancestor = path.dirname(ancestor)) {
    const info = await fs.lstat(ancestor).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (info) {
      if (missing.length && !info.isDirectory()) throw Error('QA output ancestor is not a directory');
      const real = path.resolve(ordinary(await fs.realpath(ancestor)));
      await noLinks(real);
      return path.join(real, ...missing.reverse());
    }
    if (path.dirname(ancestor) === ancestor) throw Error('QA output has no trusted existing ancestor');
    missing.push(path.basename(ancestor));
  }
}
const projectRoot = await canonicalOutputPath(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
);
const scratchIdentity = checkout => crypto.createHash('sha256').update(key(checkout)).digest('hex').slice(0, 12);
const canonicalScratchRoot = checkout => path.join(os.tmpdir(), 'GuiltySpark-QA-' + scratchIdentity(checkout));
const legacyDevelopmentRoot = checkout => path.join(os.tmpdir(), 'GuiltySpark-Development-' + scratchIdentity(checkout));
const defaultQaRoot = process.env.SPARK_QA_STORAGE_ROOT ?? canonicalScratchRoot(projectRoot);
/** Runs before a harness creates its output, including legacy copied commands. */
export async function assertQaOutputPath(
  root,
  { reservationBytes = policy.qaRunBytes, operation = 'qa' } = {},
) {
  if (!['qa', 'build'].includes(operation)) throw Error('Unknown temporary operation');
  const maximum = operation === 'build' ? policy.cargoCacheBytes : policy.qaRunBytes;
  if (!Number.isSafeInteger(reservationBytes) || reservationBytes < 0 || reservationBytes > maximum)
    throw Error('QA path admission exceeds the canonical per-run reservation');
  const absolute = await canonicalOutputPath(root);
  if (absolute.split(path.sep).some((part) => part.toLowerCase() === '.local'))
    throw Error('Obsolete .local output is disabled. Use an owned external disposable workspace.');
  if (
    contains(absolute, projectRoot) ||
    [
      'src',
      'src-tauri',
      'crates',
      'scripts',
      'tests',
      'docs',
      'public',
      '.git',
      '.toolchain',
      'node_modules',
      'tools',
      'preserved',
      'releases',
      'Halo Custom Edition',
      'opencehalo-windows-release',
      'Runtimes',
      'chupathingyce-windows64-release',
    ].some((name) => contains(path.join(projectRoot, name), absolute))
  )
    throw Error(
      'QA output cannot contain or overwrite canonical source, dependencies, tools or protected data',
    );
  await noLinks(absolute);
  if (contains(projectRoot, absolute)) {
    if (reservationBytes > 0)
      throw Error('Source-only checkout: generated output must use an owned external disposable workspace');
    const generated = path.join(projectRoot, policy.artifactsDirectory);
    if (!contains(generated, absolute))
      throw Error(
        'Only reviewed legacy artifacts may be read here; all new output belongs in an external disposable workspace',
      );
    // Every historical harness goes through admission before mkdir, even if it
    // does not opt into disposable cleanup. Retained evidence is never evicted
    // to make a new run fit; stop generation and require an ownership review.
    // Honor the caller's tighter run budget. A successful small admission
    // must not exempt a later, larger operation from its own check.
    if (reservationBytes > 0) {
      const existing = await fs.stat(generated).catch((error) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      const used = existing ? await measure(generated, policy.qaTotalBytes) : { bytes: 0 };
      const volume = await fs.statfs(existing ? generated : projectRoot);
      if (used.bytes + reservationBytes > policy.qaTotalBytes)
        throw Error('Canonical QA storage budget is exhausted; no new output admitted');
      if (Number(volume.bavail) * Number(volume.bsize) < reservationBytes + policy.qaMinimumFreeBytes)
        throw Error('QA admission would violate the minimum free-disk budget');
    }
  }
  return absolute;
}
const fileHash = async (file) => {
  const digest = crypto.createHash('sha256');
  for await (const bytes of createReadStream(file)) digest.update(bytes);
  return digest.digest('hex');
};
async function snapshot(root, maxBytes = policy.qaRunBytes) {
  await noLinks(root);
  const rows = [],
    pending = [root];
  let bytes = 0;
  while (pending.length) {
    const file = pending.pop();
    const info = await fs.lstat(file, { bigint: true });
    if (info.isSymbolicLink()) throw Error('QA disposable inventory refuses links or junctions');
    if (rows.length > MAX_QA_TREE_ENTRIES || path.relative(root, file).split(path.sep).length > 32)
      throw Error('QA inventory exceeds its bounded file/depth limit');
    const row = {
      path: path.relative(root, file),
      dev: String(info.dev),
      ino: String(info.ino),
      bytes: Number(info.size),
      modified: String(info.mtimeNs),
      directory: info.isDirectory(),
    };
    if (info.isDirectory()) {
      rows.push(row);
      for (const name of await fs.readdir(file)) pending.push(path.join(file, name));
    } else if (info.isFile()) {
      bytes += row.bytes;
      if (bytes > maxBytes) throw Error('QA output exceeds its reserved storage budget; evidence retained');
      row.sha256 = await fileHash(file);
      const after = await fs.lstat(file, { bigint: true });
      if (
        after.size !== info.size ||
        after.mtimeNs !== info.mtimeNs ||
        after.ino !== info.ino ||
        after.dev !== info.dev
      )
        throw Error('QA file changed during inspection; evidence retained');
      rows.push(row);
    } else throw Error('QA inventory requires regular files and directories');
  }
  rows.sort((a, b) => a.path.localeCompare(b.path));
  return { rows, bytes, files: rows.filter((row) => !row.directory).length };
}
async function measure(root, maxBytes, excludeNames = new Set(), liveMeasurement = false) {
  // WebView can atomically rename its last temp file after the app exits.
  // Restart the entire bounded measurement; never skip an unknown file or
  // weaken the hash/identity checks used for disposable deletion.
  for (let attempt = 0; ; attempt++) {
    try {
      return await measureOnce(root, maxBytes, excludeNames, liveMeasurement);
    } catch (error) {
      if (error.code !== 'ENOENT' || attempt >= 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt));
    }
  }
}
async function measureOnce(root, maxBytes, excludeNames, liveMeasurement) {
  await noLinks(root);
  let bytes = 0,
    files = 0,
    directories = 1,
    sharedFiles = 0,
    allocatedBytes = 0;
  const objects = new Set();
  const pending = [root];
  while (pending.length) {
    const directory = pending.pop();
    const entries = await fs.readdir(directory, { withFileTypes: true }).catch(error=>{
      if(liveMeasurement && error.code==='ENOENT')return [];
      throw error;
    });
    for (const item of entries) {
      if (directory === root && excludeNames.has(key(item.name))) continue;
      const file = path.join(directory, item.name);
      const info = await fs.lstat(file, { bigint: true }).catch(error=>{
        if(liveMeasurement && error.code==='ENOENT')return null;
        throw error;
      });
      if(!info)continue;
      if (info.isSymbolicLink()) throw Error('QA output contains a link; no cleanup or traversal attempted');
      if (info.isDirectory()) {
        if (path.relative(root, file).split(path.sep).length > 32)
          throw Error('QA output exceeds its depth limit');
        pending.push(file);
        directories++;
      } else if (info.isFile()) {
        bytes += Number(info.size);
        files++;
        if (info.nlink > 1n) sharedFiles++;
        // libuv exposes allocation in 512-byte st_blocks units, including on
        // current Windows. Missing data stays null, never inferred from length.
        const id = info.ino ? `${info.dev}:${info.ino}` : key(file);
        if (!objects.has(id)) {
          objects.add(id);
          const blocks = Number(info.blocks);
          allocatedBytes =
            allocatedBytes !== null && Number.isSafeInteger(blocks) && Number.isSafeInteger(blocks * 512)
              ? allocatedBytes + blocks * 512
              : null;
        }
      } else throw Error('QA output contains a non-regular file');
      if (bytes > maxBytes || files + directories > MAX_QA_TREE_ENTRIES)
        throw Error('QA output exceeds its hard byte/file budget; preserved for review');
    }
  }
  return { bytes, files, directories, sharedFiles, allocatedBytes };
}
/** The shared compiler cache is retained, never automatically purged. Refuse
 * another compilation before its reserve can consume the remaining budget. */
export async function admitCargoOutput(
  output,
  {
    budget = policy.cargoCacheBytes,
    reserve = policy.cargoAdmissionBytes,
    minimumFree = policy.cargoMinimumFreeBytes,
  } = {},
) {
  const absolute = path.resolve(output);
  if (absolute.split(path.sep).some((part) => part.toLowerCase() === '.local'))
    throw Error('Obsolete .local Cargo output is disabled');
  if (
    contains(absolute, projectRoot) ||
    (contains(projectRoot, absolute) &&
      !contains(path.join(projectRoot, policy.cargoOutputDirectory), absolute) &&
      !contains(path.join(projectRoot, policy.artifactsDirectory), absolute))
  )
    throw Error('Cargo output cannot overlap canonical source, dependencies or protected data');
  if (
    ![budget, reserve, minimumFree].every((value) => Number.isSafeInteger(value) && value >= 0) ||
    !budget ||
    reserve > budget
  )
    throw Error('Invalid compiler storage reservation');
  await noLinks(absolute);
  const exists = await fs.stat(absolute).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  const used = exists ? await measure(absolute, budget) : { bytes: 0, files: 0 };
  if (used.bytes + reserve > budget)
    throw Error('Shared Cargo cache budget exhausted; cache and accepted applications retained for review');
  let volumeRoot = absolute;
  while (
    !(await fs.stat(volumeRoot).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    }))
  )
    volumeRoot = path.dirname(volumeRoot);
  const volume = await fs.statfs(volumeRoot);
  if (Number(volume.bavail) * Number(volume.bsize) < reserve + minimumFree)
    throw Error('Insufficient compiler reserve and minimum free-disk space');
  return { path: absolute, ...used, budget, reserve };
}
async function atomicJson(file, value) {
  const temporary = file + '.tmp-' + crypto.randomUUID();
  await fs.writeFile(temporary, JSON.stringify(value, null, 2), { flag: 'wx' });
  try {
    // Windows indexers/virus scanners can briefly hold the destination. Keep
    // the last good manifest intact; never unlink it to force replacement.
    for(let attempt=0;;attempt++){
      try {await fs.rename(temporary,file);break;}
      catch(error){
        if(process.platform!=='win32'||!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt>=6)throw error;
        await new Promise(resolve=>setTimeout(resolve,25*2**attempt));
      }
    }
  } catch(error){
    // This exact nonce file belongs to this write, never to another writer.
    await fs.unlink(temporary).catch(cleanup=>{if(cleanup.code!=='ENOENT')error.retainedTemporary=temporary;});
    throw error;
  }
}
let allocationMeterCache;
async function prepareAllocationMeter(run, finish) {
  if (process.platform !== 'win32') return null;
  const compiler = path.join(
    process.env.SystemRoot ?? 'C:/Windows',
    'Microsoft.NET/Framework64/v4.0.30319/csc.exe',
  );
  if (
    !(
      await fs.stat(compiler).catch((error) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      })
    )?.isFile()
  )
    return null;
  const sources = ['physical-audit.cs', 'physical-audit-main.cs'].map((name) =>
    path.join(projectRoot, 'scripts/maintenance', name),
  );
  const sourceSha256 = crypto
    .createHash('sha256')
    .update((await Promise.all(sources.map(fileHash))).join(':'))
    .digest('hex');
  const folder = await finish.createScratch('metadata-meter');
  const executable = path.join(folder, 'allocation-meter.exe');
  if (allocationMeterCache?.sourceSha256 === sourceSha256) {
    await fs.writeFile(executable, allocationMeterCache.bytes, { flag: 'wx' });
  } else {
    let child;
    const completion = new Promise((resolve, reject) => {
      child = execFile(
        compiler,
        ['/nologo', '/optimize+', '/debug-', '/target:exe', '/out:' + executable, ...sources],
        { windowsHide: true, timeout: 30000, maxBuffer: 65536 },
        (error) => (error ? reject(error) : resolve()),
      );
    });
    try {
      await finish.trackProcess(child);
      await completion;
    } catch (error) {
      await stopQaProcess(child);
      await completion.catch(() => {});
      throw error;
    }
    const info = await fs.lstat(executable);
    if (!info.isFile() || info.size > 1024 * 1024) throw Error('Native allocation meter exceeds its bound');
    if (
      crypto
        .createHash('sha256')
        .update((await Promise.all(sources.map(fileHash))).join(':'))
        .digest('hex') !== sourceSha256
    )
      throw Error('Allocation meter source changed during compilation');
    allocationMeterCache = { sourceSha256, bytes: await fs.readFile(executable) };
  }
  const sha256 = await fileHash(executable);
  return {
    executable,
    sha256,
    sourceSha256,
    async read(root, excluded) {
      await noLinks(executable);
      if ((await fileHash(executable)) !== sha256) throw Error('Native allocation meter identity changed');
      let childCpuMs = 0;
      for (let attempt = 0; attempt < 3; attempt++) {
      const text = await new Promise((resolve, reject) =>
        execFile(
          executable,
          ['--summary', root, ...excluded],
          { windowsHide: true, timeout: 30000, maxBuffer: 65536 },
          (error, stdout) => (error ? reject(error) : resolve(stdout)),
        ),
      );
      // A successful child can occasionally close a Windows pipe before
      // delivering its complete summary. Only a fresh, complete inventory
      // can satisfy the budget checks below.
      if (!text.trimEnd().endsWith('}')) {
        if (attempt === 2) throw Error('Native allocation meter returned an incomplete summary in three scans');
        await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 80 : 200));
        continue;
      }
      const value = JSON.parse(text);
      childCpuMs += value.processCpuMs ?? 0;
      const retryable = value.errors > 0 && value.errors === value.transientErrors + (value.busyErrors ?? 0) && !value.reparseEntries;
      // Win32 DeleteFile leaves an entry pending until open handles close;
      // CreateFile then reports access denied. Retry the entire inventory,
      // never its partial totals. A persistent denial still fails closed.
      if (retryable && attempt < 2) {
        await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 80 : 200));
        continue;
      }
      if (value.errors > 0 && value.errors === value.transientErrors && !value.reparseEntries) {
        const error = Error('Native metadata changed during sampling: ' + value.firstIssue);
        error.code = 'ENOENT';
        throw error;
      }
      if (
        key(ordinary(value.path)) !== key(ordinary(root)) ||
        value.errors ||
        value.reparseEntries ||
        ![
          value.logicalBytes,
          value.uniqueAllocatedFileBytes,
          value.files,
          value.directories,
          value.multiLinkEntries,
        ].every((n) => Number.isSafeInteger(n) && n >= 0) ||
        value.files + value.directories > MAX_QA_TREE_ENTRIES
      )
        throw Error(
          'Native allocation inventory refused: ' +
            (value.firstIssue || 'path, entry bound or reparse identity differs'),
        );
      return {
        bytes: value.logicalBytes,
        allocatedBytes: value.uniqueAllocatedFileBytes,
        files: value.files,
        directories: value.directories,
        sharedFiles: value.multiLinkEntries,
        childCpuMs,
        nativeReadRetries: attempt,
        allocationMethod:
          'FileStandardInfo.Allocation; deduplicated volume/file IDs; excludes filesystem overhead/shared-extent reclaimability',
      };
      }
    },
  };
}
/** Sampling is a stop threshold, not an OS disk quota: a native tool can write
 * between samples. Never advertise it as a hard per-write filesystem limit. */
export function watchOutputBudget(
  root,
  {
    budget,
    minimumFree = 0,
    intervalMs = Number(process.env.SPARK_STORAGE_SAMPLE_INTERVAL_MS ?? policy.qaSampleIntervalMs),
    onExceeded = async () => {},
    onSample = async () => {},
    excludeNames = [],
    notifications = true,
    allocationReader = async () => null,
  },
) {
  if (
    ![budget, minimumFree, intervalMs].every(Number.isSafeInteger) ||
    budget < 1 ||
    minimumFree < 0 ||
    intervalMs < 10 ||
    intervalMs > 300000 ||
    excludeNames.some((name) => !name || /[/\\]/.test(name) || name === '..')
  )
    throw Error('Invalid output monitor limits');
  const excluded = new Set(excludeNames.map(key));
  const state = {
    root: path.resolve(root),
    intervalMs,
    excludedTopLevel: [...excluded],
    current: null,
    initial: null,
    peakLogicalBytes: 0,
    peakAllocatedBytes: null,
    peakFiles: 0,
    peakDirectories: 0,
    samples: 0,
    filesystemEvents: 0,
    samplingMs: 0,
    samplingChildCpuMs: 0,
    notificationMode: notifications ? 'starting' : 'disabled',
    allocationMethod: 'not-yet-measured',
    error: null,
    stopped: false,
  };
  const watchers = new Map();
  let pending,
    timer,
    eventTimer,
    lastSample = 0;
  const eventDelay = Math.min(intervalMs / 2, 5000);
  const changed = (_event, filename) => {
    if (state.stopped || state.error) return;
    const first = filename?.toString().split(/[/\\]/)[0];
    if (first && (excluded.has(key(first)) || /^storage-run\.json(?:\.tmp-|$)/.test(first))) return;
    state.filesystemEvents++;
    if (!eventTimer) {
      eventTimer = setTimeout(
        () => {
          eventTimer = null;
          void sample('filesystem');
        },
        Math.max(25, eventDelay - (performance.now() - lastSample)),
      );
      eventTimer.unref();
    }
  };
  const subscribe = async (exists) => {
    if (!notifications || state.stopped || state.error) return;
    const targets = [];
    if (exists) {
      targets.push([root, excluded.size === 0]);
      // Do not register recursive watchers on Git, installed games or SDKs.
      if (excluded.size)
        for (const entry of await fs.readdir(root, { withFileTypes: true })) {
          if (entry.isDirectory() && !entry.isSymbolicLink() && !excluded.has(key(entry.name)))
            targets.push([path.join(root, entry.name), true]);
        }
    } else {
      let parent = path.dirname(path.resolve(root));
      while (
        !(await fs.lstat(parent).catch((error) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        }))
      )
        parent = path.dirname(parent);
      await noLinks(parent);
      targets.push([parent, false]);
    }
    if (targets.length > 128)
      throw Error('Storage notification root limit exceeded; use explicit inspection');
    const keep = new Set(targets.map(([directory, recursive]) => `${directory}:${recursive}`));
    for (const [id, watcher] of watchers)
      if (!keep.has(id)) {
        watcher.close();
        watchers.delete(id);
      }
    for (const [directory, recursive] of targets) {
      const id = `${directory}:${recursive}`;
      if (watchers.has(id)) continue;
      try {
        const watcher = watchFs(directory, { recursive }, changed);
        watcher.on('error', (error) => {
          watcher.close();
          watchers.delete(id);
          state.notificationMode = 'periodic-reconciliation';
          state.notificationIssue = error.code ?? String(error);
        });
        watcher.unref();
        watchers.set(id, watcher);
        state.notificationMode = 'filesystem-and-periodic-reconciliation';
      } catch (error) {
        state.notificationMode = 'periodic-reconciliation';
        state.notificationIssue = error.code ?? String(error);
      }
    }
  };
  const sample = (reason = 'explicit') => {
    if (state.stopped) return Promise.resolve();
    if (pending) return pending;
    lastSample = performance.now();
    pending = (async () => {
      const started = performance.now();
      try {
        const exists = await fs.lstat(root).catch((error) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        const used = exists
          ? ((await allocationReader(root, excluded)) ??
            (await measure(root, Number.MAX_SAFE_INTEGER, excluded)))
          : { bytes: 0, files: 0, directories: 0, allocatedBytes: 0 };
        // Windows' 512-byte stat units truncate resident-file data. Only the
        // native reader may advertise exact NTFS allocation, never that floor.
        if (exists && process.platform === 'win32' && !used.allocationMethod) used.allocatedBytes = null;
        let volumeRoot = path.resolve(root);
        while (
          !(await fs.stat(volumeRoot).catch((error) => {
            if (error.code === 'ENOENT') return null;
            throw error;
          }))
        )
          volumeRoot = path.dirname(volumeRoot);
        const volume = await fs.statfs(volumeRoot);
        const availableBytes = Number(volume.bavail) * Number(volume.bsize);
        state.samples++;
        state.samplingChildCpuMs += used.childCpuMs ?? 0;
        state.nativeReadRetries = (state.nativeReadRetries ?? 0) + (used.nativeReadRetries ?? 0);
        state.current = {
          logicalBytes: used.bytes,
          allocatedBytes: used.allocatedBytes,
          files: used.files,
          sharedFiles: used.sharedFiles ?? 0,
          directories: used.directories,
          availableBytes,
          verifiedAt: new Date().toISOString(),
          reason,
        };
        state.allocationMethod =
          used.allocationMethod ??
          (used.allocatedBytes === null
            ? 'unavailable; native-reader-required-for-NTFS'
            : 'libuv-stat-blocks-512-file-identity-deduplicated');
        state.initial ??= state.current;
        state.peakLogicalBytes = Math.max(state.peakLogicalBytes, used.bytes);
        state.peakFiles = Math.max(state.peakFiles, used.files);
        state.peakDirectories = Math.max(state.peakDirectories, used.directories);
        if (used.allocatedBytes !== null)
          state.peakAllocatedBytes = Math.max(state.peakAllocatedBytes ?? 0, used.allocatedBytes);
        await subscribe(exists);
        const consumed=Math.max(used.bytes,used.allocatedBytes??0);
        if (consumed > budget)
          throw Error('Generated output crossed its storage budget ('+consumed+' bytes used, '+budget+' reserved)');
        if (availableBytes < minimumFree)
          throw Error('Generated output crossed the minimum free-disk floor ('+availableBytes+' bytes available, '+minimumFree+' required)');
        await onSample({ ...state });
      } catch (error) {
        // Rust and WebView atomically rename short-lived files while running.
        // Missing entries invalidate this live sample, not the operation. Final
        // cleanup still inventories exact bytes after every writer has exited.
        if (error.code === 'ENOENT') {
          state.transientReadRetries = (state.transientReadRetries ?? 0) + 1;
          return;
        }
        if (!state.error) {
          state.error = String(error);
          clearInterval(timer);
          clearTimeout(eventTimer);
          for (const watcher of watchers.values()) watcher.close();
          watchers.clear();
          // Publish the exact guard failure before stopping owned writers.
          // A signal/closed native connection must not erase the interruption cause.
          try { await onSample({ ...state }); }
          catch (recordError) { state.recordError=String(recordError); }
          try {
            await onExceeded(error);
          } catch (stopError) {
            state.stopError = String(stopError);
          }
        }
      } finally {
        state.samplingMs += performance.now() - started;
      }
    })().finally(() => {
      pending = null;
    });
    return pending;
  };
  timer = setInterval(() => {
    void sample('periodic');
  }, intervalMs);
  timer.unref();
  void sample('startup');
  return {
    state,
    sample,
    async stop() {
      state.stopped = true;
      clearInterval(timer);
      clearTimeout(eventTimer);
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
      if (pending) await pending;
      return { ...state };
    },
  };
}
/** Stop only a child explicitly launched by this harness, including its native
 * descendants on Windows. Never discover/kill processes by a generic name. */
export async function stopQaProcess(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    await new Promise((resolve, reject) =>
      execFile(
        'taskkill.exe',
        ['/PID', String(child.pid), '/T', '/F'],
        { windowsHide: true, timeout: 30000 },
        (error) => {
          if (error && child.exitCode === null && child.signalCode === null) reject(error);
          else resolve();
        },
      ),
    );
  } else child.kill('SIGTERM');
  await waitForQaExit(child);
}
async function scratchRegistry(root, value) {
  await atomicJson(path.join(root, 'scratch-ownership.json'), value);
}
async function unlinkOwned(file, row) {
  // Windows may keep a just-exited executable mapped during startup checks.
  // Revalidate ownership and contents after each wait, before retrying.
  for (let attempt = 0; ; attempt++) {
    try {
      await unlinkOwnedOnce(file, row);
      return;
    } catch (error) {
      if (process.platform !== 'win32' || error.code !== 'EBUSY' || attempt >= 7) throw error;
      await new Promise(resolve => setTimeout(resolve, 25 * 2 ** attempt));
      await noLinks(file);
      const info = await fs.lstat(file, { bigint: true });
      if (!info.isFile() || info.nlink !== 1n || String(info.dev) !== row.dev ||
          String(info.ino) !== row.ino || Number(info.size) !== row.bytes ||
          String(info.mtimeNs) !== row.modified || (await fileHash(file)) !== row.sha256)
        throw Error('Busy scratch changed during cleanup; retained');
    }
  }
}
async function unlinkOwnedOnce(file, row) {
  try {
    await fs.unlink(file);
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    // copyFile can inherit Windows' read-only attribute from preserved tags.
    // Clear it only on this independently owned exact file, never a hardlink
    // to an original. Locked/active files still fail and remain protected.
    const current = await fs.lstat(file, { bigint: true });
    if (
      current.nlink !== 1n ||
      String(current.dev) !== row.dev ||
      String(current.ino) !== row.ino ||
      Number(current.size) !== row.bytes ||
      (await fileHash(file)) !== row.sha256
    )
      throw Error('Read-only scratch is shared or changed; retained');
    await fs.chmod(file, 0o600);
    await fs.unlink(file);
  }
}
async function retireDeclaredScratch(root, registry) {
  if (
    registry.schemaVersion !== 1 ||
    key(registry.root) !== key(root) ||
    !Array.isArray(registry.directories) ||
    !Array.isArray(registry.retained)
  )
    throw Error('Unknown scratch ownership is protected');
  let bytes = 0,
    files = 0;
  for (const declaration of registry.directories) {
    const target = path.resolve(root, declaration.relative);
    if (target === root || !contains(root, target)) throw Error('Scratch ownership escaped its run');
    await noLinks(target);
    const info = await fs.lstat(target, { bigint: true }).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!info) continue;
    if (!info.isDirectory() || String(info.dev) !== declaration.dev || String(info.ino) !== declaration.ino)
      throw Error('Scratch root identity changed; retained for review');
    const maximum = registry.budgetBytes ?? policy.qaRunBytes;
    if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > policy.cargoCacheBytes)
      throw Error('Invalid owned scratch budget');
    const inventory = await snapshot(target, maximum);
    const kept = registry.retained.filter((row) => contains(target, path.resolve(root, row.relative)));
    for (const row of kept) {
      const actual = inventory.rows.find(
        (item) => key(path.resolve(target, item.path)) === key(path.resolve(root, row.relative)),
      );
      if (!actual || actual.directory || actual.sha256 !== row.sha256 || actual.bytes !== row.bytes)
        throw Error('Retained fixture changed; scratch cleanup refused');
    }
    for (const row of [...inventory.rows].sort((a, b) => b.path.length - a.path.length)) {
      const file = path.join(target, row.path);
      if (kept.some((keep) => contains(file, path.resolve(root, keep.relative)))) continue;
      await noLinks(file);
      const current = await fs.lstat(file, { bigint: true });
      if (
        String(current.dev) !== row.dev ||
        String(current.ino) !== row.ino ||
        current.isDirectory() !== row.directory
      )
        throw Error('Scratch file identity changed; cleanup stopped');
      if (row.directory) await fs.rmdir(file);
      else {
        if (
          Number(current.size) !== row.bytes ||
          String(current.mtimeNs) !== row.modified ||
          (await fileHash(file)) !== row.sha256
        )
          throw Error('Scratch file changed during cleanup; cleanup stopped');
        await unlinkOwned(file, row);
        bytes += row.bytes;
        files++;
      }
    }
  }
  return { bytes, files };
}
/** Explicit restart recovery, never an automatic eviction of old libraries.
 * Only previously declared fresh namespaces and dead recorded writers qualify. */
export async function recoverQaScratch(root, { storageRoot = defaultQaRoot } = {}) {
  const absolute = await assertQaOutputPath(root, { reservationBytes: 0 });
  const record = JSON.parse(await fs.readFile(path.join(absolute, 'storage-run.json'), 'utf8'));
  if (
    record.schemaVersion !== 3 ||
    !Array.isArray(record.writers) ||
    key(record.root) !== key(absolute) ||
    await qaProcessOwnershipActive(record) ||
    !record.active
  )
    throw Error('Unknown or active QA ownership protects recovery data');
  await noLinks(path.join(absolute, 'scratch-ownership.json'));
  const registry = JSON.parse(await fs.readFile(path.join(absolute, 'scratch-ownership.json'), 'utf8'));
  if (registry.nonce !== record.nonce) throw Error('Scratch recovery nonce differs');
  const leases = path.join(await assertQaOutputPath(storageRoot, { reservationBytes: 0 }), '.leases');
  const leaseFile = path.join(
    leases,
    crypto.createHash('sha256').update(key(absolute)).digest('hex') + '.json',
  );
  await noLinks(leaseFile);
  const lease = JSON.parse(await fs.readFile(leaseFile, 'utf8'));
  if (lease.nonce !== record.nonce || key(lease.root) !== key(absolute) || lease.ownerPid !== record.ownerPid || JSON.stringify(lease.writers)!==JSON.stringify(record.writers) || JSON.stringify(lease.processIdentities)!==JSON.stringify(record.processIdentities))
    throw Error('Recovery lease differs; retained');
  let sealedBytes = 0;
  const sealsFile = path.join(absolute, 'disposable-seals.json');
  if (await fs.stat(sealsFile).catch(() => null)) {
    await noLinks(sealsFile);
    if ((await fs.stat(sealsFile)).size > 8 * 1024 ** 2)
      throw Error('Recovery seal inventory exceeds its bound');
    const seals = JSON.parse(await fs.readFile(sealsFile, 'utf8'));
    if (
      !Array.isArray(seals) ||
      seals.length > 128 ||
      seals.some((seal) => seal.ownerPid !== record.ownerPid || (seal.ownerIdentity&&record.processIdentities?.owner&&seal.ownerIdentity!==record.processIdentities.owner))
    )
      throw Error('Recovery disposable owner differs');
    for (const seal of seals) sealedBytes += (await disposeQaScratch(absolute, seal)).bytes;
  }
  const disposed = await retireDeclaredScratch(absolute, registry);
  const measured = await measure(absolute, record.reservedBytes);
  const result = {
    ...record,
    status: 'interrupted',
    active: false,
    recoveredAt: new Date().toISOString(),
    logicalBytes: measured.bytes,
    files: measured.files,
    disposedBytes: disposed.bytes + sealedBytes,
  };
  await atomicJson(path.join(absolute, 'storage-run.json'), result);
  await atomicJson(leaseFile, result);
  return result;
}
/** Refuses active, changed, linked and unrelated files before deleting anything.
 * Recovery never guesses that an abandoned or unsealed job is disposable. */
export async function disposeQaScratch(runRoot, seal, { ownerFinished = false } = {}) {
  const absolute = await assertQaOutputPath(runRoot, { reservationBytes: 0 }),
    target = await canonicalOutputPath(seal.path);
  if (
    seal.schemaVersion !== 1 ||
    key(seal.root) !== key(absolute) ||
    target === absolute ||
    !contains(absolute, target) ||
    !Array.isArray(seal.inventory?.rows)
  )
    throw Error('Disposable ownership does not match this QA run');
  if (seal.ownerPid !== process.pid || !ownerFinished) {
    if (await qaProcessOwnershipActive({ownerPid:seal.ownerPid,writers:[],processIdentities:seal.ownerIdentity===undefined?undefined:{owner:seal.ownerIdentity,writers:[]}})) throw Error('Active QA owner protects its disposable files');
  }
  const current = await snapshot(target, seal.inventory.bytes + 1);
  if (JSON.stringify(current) !== JSON.stringify(seal.inventory))
    throw Error('QA disposable files changed after sealing; no files removed');
  // No recursive delete: recheck file identity/hash immediately before each
  // unlink, then remove only the inventoried empty directories.
  for (const row of [...current.rows].sort((a, b) => b.path.length - a.path.length)) {
    const file = path.join(target, row.path);
    await noLinks(file);
    const info = await fs.lstat(file, { bigint: true });
    if (String(info.dev) !== row.dev || String(info.ino) !== row.ino || info.isDirectory() !== row.directory)
      throw Error('QA disposable filesystem identity changed; cleanup stopped');
    if (row.directory) await fs.rmdir(file);
    else {
      if (
        Number(info.size) !== row.bytes ||
        String(info.mtimeNs) !== row.modified ||
        (await fileHash(file)) !== row.sha256
      )
        throw Error('QA disposable content changed; cleanup stopped');
      await unlinkOwned(file, row);
    }
  }
  return { bytes: current.bytes, files: current.files };
}
export async function sealQaScratch(runRoot, file, maximumBytes = policy.qaRunBytes) {
  const absolute = await assertQaOutputPath(runRoot, { reservationBytes: 0 }),
    target = await canonicalOutputPath(file);
  if (
    target === absolute ||
    !contains(absolute, target) ||
    !Number.isSafeInteger(maximumBytes) ||
    maximumBytes < 1 ||
    maximumBytes > policy.qaRunBytes
  )
    throw Error('Disposable ownership requires a bounded descendant of its run');
  return {
    schemaVersion: 1,
    root: absolute,
    path: target,
    ownerPid: process.pid,
    ownerIdentity: await processIdentity(process.pid),
    inventory: await snapshot(target, maximumBytes),
  };
}
export async function waitForQaExit(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      child.off('exit', finish);
      resolve();
    };
    const timer = setTimeout(() => {
      child.off('exit', finish);
      reject(Error('Owned QA process did not exit; its executable and checkpoint remain protected'));
    }, 30000);
    child.once('exit', finish);
    if (child.exitCode !== null || child.signalCode !== null) finish();
  });
}
export async function beginQaStorage(root, options) {
  // Standalone native harnesses do not necessarily enter the desktop wrapper.
  // Small storage-only checks below the native harness budget do not need a PC session.
  if(process.platform!=='win32'||((options.reservationBytes??policy.qaRunBytes)<64*1024**2 &&
      !/gpu|multiplayer|playtest|runtime|workspace-lifecycle|sparklink/i.test(options.workflow)))
    return beginStorage(root,options);
  if(process.env.SPARK_BUILD_WORKSPACE) {
    await inheritedWorkspace();
    return beginStorage(root,options);
  }
  const release=await acquireIntensiveLease(process.env.LOCALAPPDATA,options.workflow);
  try {
    const initial=await windowsResources([root]);
    const editor=/workspace-lifecycle|sparklink|native-.*(preview|roundtrip|edits|contexts|export)/i.test(options.workflow);
    const rendering=editor||/gpu|multiplayer|playtest|runtime|stress/i.test(options.workflow);
    intensivePressure(initial,true,0,rendering,editor?editorBudget(options.workflow==='sparklink-workshop'?3:1):0);
    const finish=await beginStorage(root,{...options,nativeAllocation:true});
    const guard=monitorIntensive(finish.trackProcess,600,[root],finish.commandGuard,rendering,initial);
    let closing;
    const close=status=>{
      if(!['passed','failed','interrupted'].includes(status))throw Error('One explicit native QA outcome required');
      return closing??=(async()=>{
        try {
          const error=await guard.drain();
          const result=await finish(error?'failed':status);
          if(error)throw error;
          return result;
        } finally { await release(); }
      })();
    };
    return Object.assign(close,finish,{beginRendering:guard.beginRendering,trackProcess:guard.trackProcess,interrupt:(status='interrupted')=>{
      if(!['interrupted','failed'].includes(status))throw Error('Expected a failed or interrupted outcome');
      return close(status);
    }});
  } catch(error){await release();throw error;}
}

async function beginStorage(
  root,
  {
    workflow,
    appSha256,
    reservationBytes = policy.qaRunBytes,
    storageRoot = defaultQaRoot,
    minimumFreeBytes = policy.qaMinimumFreeBytes,
    totalBytes = policy.qaTotalBytes,
    operation = 'qa',
    nativeAllocation = false,
  },
) {
  const absolute = await assertQaOutputPath(root, { reservationBytes, operation }),
    real = ordinary(await fs.realpath(absolute));
  if (key(real) !== key(absolute)) throw Error('QA evidence must use an independent non-aliased directory');
  if (!/^[\w.-]{1,80}$/.test(workflow) || !/^[a-f0-9]{64}$/.test(appSha256))
    throw Error('QA workflow/application identity is invalid');
  if (
    ![reservationBytes, minimumFreeBytes, totalBytes].every(Number.isSafeInteger) ||
    reservationBytes < 1 ||
    reservationBytes > (operation === 'build' ? policy.cargoCacheBytes : policy.qaRunBytes) ||
    totalBytes < reservationBytes ||
    totalBytes > policy.qaTotalBytes ||
    minimumFreeBytes < 0
  )
    throw Error('QA reservation exceeds the canonical storage limits');
  storageRoot = await assertQaOutputPath(storageRoot, { reservationBytes, operation });
  await fs.mkdir(storageRoot, { recursive: true });
  const leases = path.join(storageRoot, '.leases');
  await fs.mkdir(leases, { recursive: true });
  const lock = path.join(leases, 'admission.lock');
  let guard;
  for (let attempt = 0; !guard; attempt++) {
    try {
      guard = await fs.open(lock, 'wx');
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      // Brief contention is expected with independent QA processes. Wait only
      // for a well-formed live owner; never delete/adopt an interrupted lock.
      let owner;
      try {
        await noLinks(lock);
        if ((await fs.stat(lock)).size > 4096) throw Error('Unknown lock');
        owner = JSON.parse(await fs.readFile(lock, 'utf8'));
      } catch {
        throw Error('QA admission is already active or interrupted; inspect the owned lock before retrying');
      }
      if (
        attempt >= 50 ||
        owner.schemaVersion !== 1 ||
        typeof owner.nonce !== 'string' ||
        !Number.isSafeInteger(owner.ownerPid) ||
        !isLive(owner.ownerPid)
      )
        throw Error('QA admission is already active or interrupted; inspect the owned lock before retrying');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const lockText = JSON.stringify({
    schemaVersion: 1,
    ownerPid: process.pid,
    nonce: crypto.randomUUID(),
    root: absolute,
    startedAt: new Date().toISOString(),
  });
  await guard.writeFile(lockText);
  await guard.sync();
  const lockIdentity = await guard.stat({ bigint: true });
  const id = crypto.createHash('sha256').update(key(absolute)).digest('hex');
  const leaseFile = path.join(leases, id + '.json'),
    output = path.join(absolute, 'storage-run.json');
  let record;
  try {
    const entries = await fs.readdir(leases);
    if (entries.length > 2048)
      throw Error('QA reservation ledger is full; preserve/archive reviewed evidence before another run');
    let reserved = 0;
    for (const entry of entries.filter((name) => name.endsWith('.json'))) {
      const file = path.join(leases, entry);
      await noLinks(file);
      if ((await fs.stat(file)).size > 65536) throw Error('QA reservation metadata exceeds its bound');
      const row = JSON.parse(await fs.readFile(file, 'utf8'));
      if (
        ![2, 3].includes(row.schemaVersion) ||
        !Number.isSafeInteger(row.reservedBytes) ||
        !Number.isSafeInteger(row.logicalBytes ?? 0)
      )
        throw Error('Unknown QA reservation is protected');
      reserved +=
        row.active || row.status === 'incomplete'
          ? Math.max(row.reservedBytes, row.logicalBytes ?? 0)
          : row.logicalBytes;
    }
    // Aggregate admission is a measurement while other owners can compile.
    // A vanished temp file contributes no resident bytes. Reservations below
    // still charge active owners; strict deletion inventories/hashes never use
    // this mode, and links, access failures and quota breaches still refuse.
    const existing = await measure(storageRoot, totalBytes, new Set(), true),
      own = await measure(absolute, reservationBytes);
    const free = await fs.statfs(storageRoot),
      freeBytes = Number(free.bavail) * Number(free.bsize);
    if (Math.max(existing.bytes, reserved) + reservationBytes > totalBytes)
      throw Error('QA aggregate storage budget is exhausted; no new run admitted');
    if (freeBytes < reservationBytes + minimumFreeBytes)
      throw Error('QA reservation would violate the minimum free-disk budget');
    const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: projectRoot,
      encoding: 'utf8',
      windowsHide: true,
    }).trim();
    const sourceDirty = !!execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
      cwd: projectRoot,
      encoding: 'utf8',
      windowsHide: true,
    }).trim();
    const harness =
      process.argv[1] && process.argv[1] !== '-'
        ? path.resolve(process.argv[1])
        : fileURLToPath(import.meta.url);
    record = {
      schemaVersion: 3,
      nonce: crypto.randomUUID(),
      workflow,
      harnessOrigin:
        process.argv[1] === '-' ? 'storage-api-stdin' : process.argv[1] ? 'script' : 'storage-api-inline',
      root: absolute,
      sourceCommit,
      sourceDirty,
      harness,
      harnessSha256: await fileHash(harness),
      appSha256,
      ownerPid: process.pid,
      writers: [],
      startedAt: new Date().toISOString(),
      status: 'incomplete',
      active: true,
      reservedBytes: reservationBytes,
      logicalBytes: own.bytes,
      files: own.files,
      automaticDeletion: 'sealed-or-declared-fresh-scratch-only',
    };
    await fs.writeFile(output, JSON.stringify(record, null, 2), { flag: 'wx' });
    await fs.writeFile(leaseFile, JSON.stringify(record), { flag: 'wx' });
  } finally {
    await guard.close();
    await noLinks(lock);
    const current = await fs.lstat(lock, { bigint: true });
    if (
      current.dev !== lockIdentity.dev ||
      current.ino !== lockIdentity.ino ||
      (await fs.readFile(lock, 'utf8')) !== lockText
    )
      throw Error('QA admission lock changed; unrelated replacement retained');
    await fs.unlink(lock);
  }
  const disposables = [];
  // A writer can overshoot its reservation between monitor samples. Permit
  // exact cleanup up to the operation's hard inventory ceiling after it stops.
  const registry = {
    schemaVersion: 1,
    root: absolute,
    nonce: record.nonce,
    budgetBytes: operation === 'build' ? policy.cargoCacheBytes : policy.qaRunBytes,
    directories: [],
    retained: [],
  };
  const writers = new Set();
  const writerIdentities = new Map();
  const ownerIdentity = await processIdentity(process.pid);
  // Serialize progress with process-registration writes. The same nonce-bound
  // receipt/lease remains the only ledger; no append-only monitoring database.
  let metadataWrite = Promise.resolve();
  const persistRecord = () => {
    metadataWrite = metadataWrite.then(async () => {
      for (const file of [output, leaseFile]) {
        await noLinks(file);
        if ((await fs.stat(file)).size > 256 * 1024) throw Error('QA owner metadata exceeds its bound');
        const previous = JSON.parse(await fs.readFile(file, 'utf8'));
        if (
          previous.nonce !== record.nonce ||
          previous.ownerPid !== record.ownerPid ||
          key(previous.root) !== key(record.root) ||
          !previous.active
        )
          throw Error('QA progress owner changed; unrelated files remain protected');
      }
      record.writers=[...writers].map(child=>child.pid);
      record.processIdentities={owner:ownerIdentity,writers:[...writers].map(child=>({pid:child.pid,identity:child.exitCode!==null||child.signalCode!==null?null:writerIdentities.get(child)??null,exited:child.exitCode!==null||child.signalCode!==null}))};
      // Publish the same frozen observation to both existing owner receipts.
      // A concurrent registration must not change only half of this pair.
      const snapshot=structuredClone(record);
      await atomicJson(output, snapshot);
      await atomicJson(leaseFile, snapshot);
    });
    return metadataWrite;
  };
  let finished = false,
    allocationMeter;
  const monitor = watchOutputBudget(absolute, {
    budget: reservationBytes,
    minimumFree: minimumFreeBytes,
    allocationReader: (root, excluded) => allocationMeter?.read(root, excluded) ?? null,
    onExceeded: async () => {
      await Promise.all([...writers].map(stopQaProcess));
    },
    onSample: async (summary) => {
      if (!finished) {
        record.monitoring = summary;
        await persistRecord();
      }
    },
  });
  const sourceMonitor =
    workflow === 'source-development'
      ? watchOutputBudget(projectRoot, {
          budget: Number.MAX_SAFE_INTEGER,
          excludeNames: [
            '.git',
            '.toolchain',
            'node_modules',
            'tools',
            '.research',
            'preserved',
            'releases',
            'Halo Custom Edition',
            'opencehalo-windows-release',
      'Runtimes',
            'chupathingyce-windows64-release',
            'Pyros Zombie Apocolypse Mod Versions',
            'SAMPLE CODE',
            'Halo - Combat Evolved (USA).xiso.iso',
          ],
          allocationReader: (root, excluded) => allocationMeter?.read(root, excluded) ?? null,
          onSample: async (summary) => {
            if (!finished) {
              record.sourceMonitoring = summary;
              await persistRecord();
            }
          },
        })
      : null;
  const finish = async (status) => {
    if (finished || !['passed', 'failed', 'interrupted'].includes(status))
      throw Error('One explicit native QA outcome required');
    if ([...writers].some((child) => child.exitCode === null && child.signalCode === null))
      throw Error('Active QA writer protects scratch');
    await sourceMonitor?.sample('completion');
    const sourceMonitoring = await sourceMonitor?.stop();
    await monitor.sample('completion');
    const monitoring = await monitor.stop();
    await metadataWrite;
    let disposedBytes = 0;
    for (const seal of disposables)
      disposedBytes += (await disposeQaScratch(absolute, seal, { ownerFinished: true })).bytes;
    const scratch = await retireDeclaredScratch(absolute, registry);
    disposedBytes += scratch.bytes;
    const measured = await measure(absolute, reservationBytes);
    const evidenceOverBudget =
      measured.bytes > policy.qaEvidenceBytes + registry.retained.reduce((sum, row) => sum + row.bytes, 0);
    const result = {
      ...record,
      status: monitoring.error || evidenceOverBudget ? 'failed' : status,
      active: false,
      finishedAt: new Date().toISOString(),
      logicalBytes: measured.bytes,
      files: measured.files,
      disposedBytes,
      disposedAllocatedFileBytes:
        monitoring.current?.sharedFiles === 0 &&
        measured.sharedFiles === 0 &&
        monitoring.current.allocatedBytes !== null &&
        measured.allocatedBytes !== null
          ? Math.max(0, monitoring.current.allocatedBytes - measured.allocatedBytes)
          : null,
      postCleanup: {
        logicalBytes: measured.bytes,
        allocatedBytes: measured.allocatedBytes,
        files: measured.files,
        directories: measured.directories,
      },
      retained: registry.retained,
      monitoring,
      ...(sourceMonitoring ? { sourceMonitoring } : {}),
      evidenceOverBudget,
    };
    await atomicJson(output, result);
    await atomicJson(leaseFile, result);
    finished = true;
    if (monitoring.error || evidenceOverBudget)
      throw Error(monitoring.error ?? 'QA diagnostic evidence exceeds its defined retention budget');
    return result;
  };
  finish.createScratch = async (relative) => {
    const target = path.resolve(absolute, relative);
    if (
      finished ||
      target === absolute ||
      !contains(absolute, target) ||
      path.dirname(target) !== absolute ||
      !/^[\w.-]{1,80}$/.test(relative)
    )
      throw Error('Fresh scratch must be a named direct child of its run');
    await noLinks(target);
    await fs.mkdir(target); // EEXIST: never adopt user data.
    const info = await fs.lstat(target, { bigint: true });
    registry.directories.push({ relative, dev: String(info.dev), ino: String(info.ino) });
    await scratchRegistry(absolute, registry);
    return target;
  };
  finish.retain = async (file, reason) => {
    const target = await canonicalOutputPath(file),
      relative = path.relative(absolute, target);
    if (
      finished ||
      typeof reason !== 'string' ||
      reason.length < 8 ||
      reason.length > 256 ||
      registry.retained.length >= 128 ||
      !registry.directories.some((row) => contains(path.resolve(absolute, row.relative), target))
    )
      throw Error('Retained fixture needs an owned scratch file and an explicit bounded reason');
    await noLinks(target);
    const info = await fs.stat(target);
    if (
      !info.isFile() ||
      registry.retained.some((row) => key(row.relative) === key(relative)) ||
      registry.retained.reduce((sum, row) => sum + row.bytes, 0) + info.size > policy.qaRetainedFixtureBytes
    )
      throw Error('Retained fixture exceeds its bound or repeats an entry');
    registry.retained.push({ relative, bytes: info.size, sha256: await fileHash(target), reason });
    await scratchRegistry(absolute, registry);
  };
  finish.trackProcess = async (child) => {
    if (finished || !child?.pid || typeof child.kill !== 'function')
      throw Error('QA writer must be an owned child process');
    writers.add(child);
    record.writers = [...writers].map((child) => child.pid);
    await persistRecord();
    if(child.exitCode===null&&child.signalCode===null){
      const pin=await processIdentity(child.pid);
      if(child.exitCode===null&&child.signalCode===null&&pin)writerIdentities.set(child,pin);
    }
    await persistRecord();
  };
  // Only completed, regenerable CRX installers in a freshly declared QA
  // WebView profile. Installed components, browser state and unknown files
  // stay intact. Never admit an existing user profile or follow an alias.
  finish.retireWebviewInstallers = async (relative) => {
    const owned = registry.directories.find(row => row.relative === relative);
    if (finished || !owned) throw Error('Installer cache requires declared active QA scratch');
    const directory = path.join(absolute, relative);
    await noLinks(directory);
    const identity = await fs.lstat(directory, { bigint: true });
    if (String(identity.dev) !== owned.dev || String(identity.ino) !== owned.ino)
      throw Error('QA profile ownership changed; installer cache retained');
    const cache = path.join(directory, 'webview', 'EBWebView', 'component_crx_cache');
    await noLinks(cache);
    const info = await fs.lstat(cache).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (!info) return { logicalBytes: 0, retired: [], kept: [], qaOnly: true };
    if (!info.isDirectory()) throw Error('QA component installer cache is not a directory');
    const entries = await fs.readdir(cache, { withFileTypes: true });
    if (entries.length > 128) throw Error('QA installer cache exceeds its inventory bound');
    const candidates = [], kept = [];
    let bytes = 0;
    for (const entry of entries) {
      const file = path.join(cache, entry.name);
      await noLinks(file);
      const stat = await fs.lstat(file);
      if (!stat.isFile()) { kept.push({ name: entry.name, reason: 'not an installer file' }); continue; }
      bytes += stat.size;
      if (bytes > 128 * 1024 ** 2) throw Error('QA installer cache exceeds its byte bound');
      const handle = await fs.open(file, 'r'), header = Buffer.alloc(12);
      let read;
      try { read = await handle.read(header, 0, header.length, 0); } finally { await handle.close(); }
      const headerBytes = header.readUInt32LE(8);
      if (read.bytesRead !== 12 || header.toString('ascii', 0, 4) !== 'Cr24' ||
          header.readUInt32LE(4) !== 3 || headerBytes < 1 || headerBytes > 1024 ** 2 ||
          headerBytes + 12 >= stat.size) {
        kept.push({ name: entry.name, bytes: stat.size, reason: 'not a complete CRX3 installer' });
        continue;
      }
      candidates.push({ name: entry.name, seal: await sealQaScratch(absolute, file, 128 * 1024 ** 2) });
    }
    const retired = [];
    for (const candidate of candidates) {
      const sha256 = candidate.seal.inventory.rows.find(row => !row.directory).sha256;
      const result = await disposeQaScratch(absolute, candidate.seal, { ownerFinished: true });
      retired.push({ name: candidate.name, bytes: result.bytes, sha256 });
    }
    return { logicalBytes: retired.reduce((total, row) => total + row.bytes, 0), retired, kept,
      qaOnly: true, installedComponentsAndProfilePreserved: true };
  };
  finish.sample = monitor.sample;
  finish.interrupt = async (status = 'interrupted') => {
    if (!['interrupted', 'failed'].includes(status))
      throw Error('Stopping owned QA writers requires a failed or interrupted outcome');
    await Promise.all([...writers].map(stopQaProcess));
    return finish(status);
  };
  finish.registerDisposable = async (file) => {
    const target = await canonicalOutputPath(file);
    if (
      finished ||
      target === absolute ||
      !contains(absolute, target) ||
      target === output ||
      disposables.some((seal) => contains(seal.path, target) || contains(target, seal.path))
    )
      throw Error('Only distinct owned QA scratch descendants may be registered');
    const seal = await sealQaScratch(absolute, target, reservationBytes);
    disposables.push(seal);
    await atomicJson(path.join(absolute, 'disposable-seals.json'), disposables);
    return seal;
  };
  if (nativeAllocation) {
    try {
      allocationMeter = await prepareAllocationMeter(absolute, finish);
    } catch (error) {
      await finish('failed');
      throw error;
    }
    if (allocationMeter) {
      finish.commandGuard = allocationMeter;
      record.allocationMeter = {
        executable: allocationMeter.executable,
        sha256: allocationMeter.sha256,
        sourceSha256: allocationMeter.sourceSha256,
      };
      await persistRecord();
      await monitor.sample('native-allocation-ready');
    }
  }
  return finish;
}

async function recoverDevelopmentRoot(base, legacy) {
  // Recover ONLY declared scratch from dead owners. Unknown files and running
  // compilers stay protected; do not evict them to satisfy a new reservation.
  for (const name of await fs.readdir(base).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  })) {
    if (!/^run-[\w-]+$/.test(name)) continue;
    const prior = path.join(base, name),
      file = path.join(prior, 'storage-run.json');
    await noLinks(file);
    const text = await fs.readFile(file, 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (text === null) {
      // Another live process can be between mkdtemp and receipt publication.
      // Empty does not prove abandonment. Only the creator may retire its
      // unpublished directory after its own admission fails.
      const names=await fs.readdir(prior).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
      if (names===null || names.length===0) continue;
      if (base === legacy) throw Error('Unrecognized legacy build contents are protected');
      continue;
    }
    const row = JSON.parse(text);
    if (row.workflow !== 'source-development') continue;
    if (base === legacy && row.active && await qaProcessOwnershipActive(row))
      throw Error('Legacy compiler output is still active; no second compiler workspace admitted');
    if (
      row.workflow === 'source-development' &&
      row.active &&
      !await qaProcessOwnershipActive(row)
    )
      await recoverQaScratch(prior, { storageRoot: base });
    const finalText=await fs.readFile(file,'utf8').catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(finalText===null)continue; // Its active owner may have completed normally.
    const final = JSON.parse(finalText);
    if (final.workflow === 'source-development' && !final.active) {
      try { await removeDevelopmentReceipt(base, prior, final); }
      catch (error) {
        // A different owner can finish retiring this completed namespace after
        // the final receipt read. Only absence of the entire old root is benign;
        // a missing child/lease in an existing root still fails closed. This
        // grants no deletion authority and never relaxes the sealed inventory.
        if (error.code !== 'ENOENT') throw error;
        const remains = await fs.lstat(prior).catch(probe => {
          if (probe.code === 'ENOENT') return null;
          throw probe;
        });
        if (remains) throw error;
      }
    }
  }

}

/** Build/test output shares the existing ownership and interruption protocol.
 * No cache survives a completed operation. Nested wrappers reuse ONLY the
 * live nonce-bound workspace supplied by their parent, never an arbitrary path.
 */
// Desktop-wide MiB deltas, not hardware requirements. Prisoner editor peaked
// 769 below admission with a 326 MiB burst. Keep one interval for other apps.
export function editorBudget(clients=1) {
  if(!Number.isSafeInteger(clients)||clients<1)throw Error('Invalid editor count');
  return clients*(769+326);
}

// Measured single-client free-memory changes plus one observed burst.
export function capturePlan(free,large=false){
  const largeCapture=491+353; // Forerunner Vulkan, 22 pages
  const smallCapture=302+302; // Longest GL, 800x600
  return {planned:large?largeCapture:smallCapture,compact:free<largeCapture||large};
}

// Keep the admission reserve and the enforced Windows tree limit paired.
// TypeScript peaked at 1035 MiB (4e5edf6c). Isolated single-tag checks
// run separately from whole-map extraction, compilation and rendering.
const coreTypeArgs=['check','-p','spark-core','--lib','--locked','--offline','-j','1'];
export function isCoreTypeCheck(args) {
  return args.length===coreTypeArgs.length && coreTypeArgs.every((arg,i)=>args[i]===arg);
}

export function isFocusedSourceTest(file) {
  return typeof file==='string' && /^src[\\/](?:[\w.-]+[\\/])*[\w.-]+\.test\.tsx?$/.test(file) &&
    !file.split(/[\\/]/).includes('..');
}
export function isFocusedFrontendCheck(args) {
  if (!Array.isArray(args)) return false;
  if (args[0]==='--single-threaded') {
    const expected=['--single-threaded','node_modules/typescript/bin/tsc','--noEmit','--incremental','false'];
    return args.length===expected.length && expected.every((arg,i)=>args[i]===arg);
  }
  return args.length>=4 && args[0]==='node_modules/vitest/vitest.mjs' && args[1]==='run' &&
    args.at(-1)==='--maxWorkers=1' && args.slice(2,-1).every(isFocusedSourceTest);
}

const focusedJobs=new Map([
  // Single-worker, CPU-only Vitest and tsc run sequentially. Their measured
  // peaks were 325 and 1124 MiB. Keep 2560 MiB free under the 4 GiB target.
  [true,{limit:1536,flag:'--run-focused',floor:2560}],
  // Placement + clipboard tests peaked at 426 MiB. Cap a single file
  // independently of tsc and keep the same focused reserve.
  ['frontend-single',{limit:512,flag:'--run-source-test',floor:2560}],
  // 4483e744 release + NSIS peaked at 3701 MiB job commit, startup at 2253.
  ['latest-single',{limit:4096,flag:'--run-latest-single'}],
  // The isolated offline check peaked at 2088 MiB. Immediately before
  // spawning, the Windows job may use surplus up to 2862 MiB while keeping
  // the same 2048 MiB available RAM and commit floor.
  ['core-types',{limit:2088,flag:'--run-core-types'}],
  // The same tsc invocation used by focused tests reached 1223 MiB.
  // Match that job cap and retain the standalone 5120 MiB reserve.
  ['frontend-types',{limit:1536,flag:'--run-types'}],
  ['native-tag-check',{limit:512,flag:'--run-tag-check'}],
]);

// Reserve the measured single-worker core budget for each extra worker.
// Uncapped builds keep their larger reservation.
export function compileWorkers({ram,commit,cpu},focused=false) {
  if(focused||cpu>=90)return 1;
  return Math.max(1,Math.min(4,1+Math.floor((Math.min(ram,commit)-8192)/2048)));
}

export function intensivePressure(sample, admission, consecutive = 0, rendering = true, planned=0, previous, focused=false) {
  const {cpu, gpu, ram, commit, vram, disk} = sample;
  if (![cpu,gpu,ram,commit,vram,disk].every(v=>Number.isFinite(v)&&v>=0) || cpu>100 || gpu>100)
    throw Error('Missing or invalid Windows resource readings');
  // One utilization sample cannot distinguish a transient spike from contention.
  // CPU builds and startup smoke tests don't compete for rendering time.
  // The Windows job throttles sustained CPU contention without killing a build.
  const busy=!admission && rendering && gpu>=95;
  // Once allocated, avoid reserving the working set twice. Stop if another
  // interval like the last would exhaust the remaining device memory.
  const drop=Math.max(0,(previous?.vram??vram)-vram);
  const exhausted=rendering&&(vram===0 || (admission?vram<planned:vram<=drop));
  const streak=busy?consecutive+1:0;
  // All headroom measurements are MiB, including available commit.
  // Only single, job-capped CPU checks can use less than the full build reservation.
  const job=focusedJobs.get(focused);
  const floor=rendering?5120:job?.floor??(focused==='core-types'||focused==='latest-single'?2048:5120);
  const reserve=job&&!rendering?floor+job.limit:8192;
  if (Math.min(ram,commit)<(admission?reserve:floor) || exhausted ||
      disk<(admission?12288:8192) || streak>=3)
    throw Error('Spark paused to keep Windows responsive. Resource headroom is low or contention persisted. '+JSON.stringify(sample));
  return streak;
}

// Only the explicitly pinned, WebView-verified Radeon editor uses shared RAM.
// Sum process counters per engine, then use the busiest engine, not the sum of
// unrelated copy, video and graphics pipelines or another adapter's load.
export function radeonCounterName(luid){
  if(!/^-?\d{1,10},\d{1,10}$/.test(luid))throw Error('Invalid Radeon adapter identifier');
  const [hi,lo]=luid.split(',').map(Number);
  if(hi< -2147483648||hi>2147483647||lo>4294967295)throw Error('Invalid Radeon adapter identifier');
  return 'luid_'+[hi,lo].map(n=>'0x'+(n>>>0).toString(16).padStart(8,'0')).join('_')+'_phys_0';
}
// Read both counters in one native PDH sample. Avoid starting PowerShell and
// two WMI queries every five seconds during a packaged WebView test.
export function sharedGraphicsSample(raw,ram,commit,adapter){
  const lines=raw.split(/\r?\n/).filter(line=>line.startsWith('"'));
  if(lines.length!==2||!lines[0].startsWith('"(PDH-CSV ')||!lines.every(line=>line.endsWith('"')))
    throw Error('Missing Radeon performance sample');
  const [names,values]=lines.map(line=>line.slice(1,-1).split('","'));
  if(names.length!==values.length)throw Error('Incomplete Radeon sample');
  const engines=new Map();
  let shared;
  for(let i=1;i<names.length;i++){
    const name=names[i].toLowerCase();
    const memory=name.endsWith('\\gpu adapter memory('+adapter+')\\shared usage');
    const engine=/\\gpu engine\(pid_\d+_(.+)\)\\utilization percentage$/.exec(name)?.[1];
    if(!memory&&!engine?.startsWith(adapter+'_eng_'))continue;
    const value=Number(values[i]);
    if(!values[i].trim()||!Number.isFinite(value)||value<0)throw Error('Invalid Radeon counter');
    if(memory){
      if(shared!==undefined)throw Error('Duplicate Radeon memory counter');
      shared=value;
    }else engines.set(engine,(engines.get(engine)??0)+value);
  }
  if(shared===undefined||!engines.size)throw Error('Missing Radeon memory or engine counters');
  return {gpu:Math.min(100,Math.max(...engines.values())),sharedUsedMiB:Math.ceil(shared/1048576),
    vram:Math.min(ram,commit)};
}
export async function windowsResources(roots=[],meter,integrated) {
  const system=path.join(process.env.SystemRoot,'System32');
  const read=(program,args)=>new Promise((resolve,reject)=>
    // Cold WMI startup can exceed one sample period. No workload has
    // started at admission. Keep live monitoring on its shorter deadline.
    execFile(program,args,{windowsHide:true,timeout:meter ? 5000 : 15000,maxBuffer:program.endsWith('typeperf.exe')?1048576:8192},(error,out,stderr)=>
      error?reject(Error('Resource checks unavailable: '+path.basename(program)+' ('+
        (error.killed?'timed out':stderr.trim().split(/\r?\n/)[0]||error.code)+')')):resolve(out.trim())));
  const ticks=()=>os.cpus().reduce((a,{times})=>[a[0]+times.idle,a[1]+Object.values(times).reduce((x,y)=>x+y,0)],[0,0]);
  if(meter){
    await noLinks(meter.executable);
    if(await fileHash(meter.executable)!==meter.sha256)throw Error('Allocation meter identity changed');
  }
  const adapter=integrated?radeonCounterName(integrated):null;
  const start=ticks();
  const [memory,graphics,drives]=await Promise.all([
    meter ? read(meter.executable,['--memory']) : read(path.join(system,'WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',
      '$ErrorActionPreference="Stop"; $m=Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory; [long]$m.AvailableMBytes; [math]::Floor(([long]$m.CommitLimit-[long]$m.CommittedBytes)/1MB)']),
    adapter ? read(path.join(system,'typeperf.exe'),['\\GPU Adapter Memory(*)\\Shared Usage','\\GPU Engine(*)\\Utilization Percentage','-sc','1']) :
    read(path.join(system,'nvidia-smi.exe'),['--query-gpu=utilization.gpu,memory.free','--format=csv,noheader,nounits']),
    Promise.all([...new Set([projectRoot,os.tmpdir(),defaultQaRoot,...roots].map(p=>path.parse(path.resolve(p)).root))].map(p=>fs.statfs(p))),
    new Promise(resolve=>setTimeout(resolve,500)),
  ]);
  const end=ticks(), [ram,commit]=memory.split(/\s+/).map(Number);
  if(!graphics.trim())throw Error('GPU telemetry unavailable');
  const disk=Math.floor(Math.min(...drives.map(d=>d.bavail*d.bsize))/1048576);
  const cpu=100*(1-(end[0]-start[0])/(end[1]-start[1]));
  if(adapter)return {cpu,ram,commit,disk,...sharedGraphicsSample(graphics,ram,commit,adapter)};
  const cards=graphics.split(/\r?\n/).map(row=>{
    if(!/^\d+\s*,\s*\d+$/.test(row))throw Error('Invalid GPU telemetry');
    return row.split(',').map(Number);
  });
  return {cpu,ram,commit,disk,
    gpu:Math.max(...cards.map(row=>row[0])),vram:Math.min(...cards.map(row=>row[1])),
  };
}

// Shared with Forerunner. No expiry, lock stealing or process-name based cleanup.
export async function withIntensiveLease(folder, operation, action) {
  const release=await acquireIntensiveLease(folder,operation);
  try {return await action();} finally {await release();}
}
async function acquireIntensiveLease(folder,operation) {
  if (!folder || !path.isAbsolute(folder)) throw Error('Missing local application data folder');
  await noLinks(folder);
  const file=path.join(folder,'Spark-Forerunner-intensive-v1.lock');
  const content=JSON.stringify({ownerPid:process.pid,project:'Spark',operation,
    nonce:crypto.randomBytes(16).toString('hex'),started:Date.now()/1000});
  const handle=await fs.open(file,'wx',0o600).catch(error=>{
    throw Error('Cannot reserve Spark/Forerunner resources. Check active jobs before retrying. '+error.code+' '+file);
  });
  try {
    await handle.writeFile(content);
    await handle.sync();
  } catch(error){await handle.close();throw error;}
  return async()=>{
    try {
      const original=await handle.stat({bigint:true}),current=await fs.lstat(file,{bigint:true});
      if (!current.isFile() || current.nlink!==1n || current.dev!==original.dev || current.ino!==original.ino ||
          current.size!==BigInt(Buffer.byteLength(content)) || await fs.readFile(file,'utf8')!==content)
        throw Error('Shared resource lock changed. Retained for inspection.');
      await fs.unlink(file);
    } finally { await handle.close(); }
  }
}

export async function withDevelopmentWorkspace(workflow,action,options) {
  // Nested Tauri/Cargo/frontend jobs are validated against their existing
  // workspace owner below. Only the top-level supervisor takes the lease.
  if (process.platform!=='win32' || process.env.SPARK_BUILD_WORKSPACE)
    return runWorkspace(workflow,action,options);
  return withIntensiveLease(process.env.LOCALAPPDATA,workflow,async()=>{
    const rendering=/gpu|multiplayer|stress|runtime|workspace-lifecycle|sparklink/i.test(workflow);
    const initial=await windowsResources();
    const lowBuild=workflow==='desktop-playtest'&&options?.latestBuild===true&&Math.min(initial.ram,initial.commit)<8192;
    const focused=lowBuild?'latest-single':workflow==='frontend-focused'||(focusedJobs.has(workflow)&&workflow);
    intensivePressure(initial,true,0,rendering,/sparklink/i.test(workflow)?editorBudget(3):0,undefined,focused);
    return runWorkspace(workflow,async context=>{
      const workers=compileWorkers(initial,focused);
      for(const name of ['CARGO_BUILD_JOBS','RAYON_NUM_THREADS','RUST_TEST_THREADS','CMAKE_BUILD_PARALLEL_LEVEL'])
        context.env[name]=String(Math.min(workers,Math.max(1,parseInt(context.env[name],10)||4)));
      if(!context.commandGuard)throw Error('Windows QA process containment unavailable. Build paused.');
      context.deadlineSeconds=workflow.startsWith('desktop')||workflow==='cargo'?900:600;
      const guard=monitorIntensive(context.trackProcess,context.deadlineSeconds,[context.directory],context.commandGuard,rendering,initial,focused);
      if(workflow==='desktop-playtest')context.beginPackageChecks=guard.beginPackageChecks;
      if(focused){
        context.focused=focused;
        context.beginRendering=lowBuild?guard.beginRendering:()=>{throw Error('Use a rendering workspace for GPU checks');};
      }else context.beginRendering=guard.beginRendering;
      context.trackProcess=guard.trackProcess;
      context.checkPressure=guard.check;
      try {return await action(context);}
      finally {
        const failure=await guard.drain();
        if(failure)throw failure;
      }
    },options);
  });
}

async function inheritedWorkspace(){
    const run = await assertQaOutputPath(process.env.SPARK_BUILD_WORKSPACE, { reservationBytes: 0 });
    if (contains(projectRoot, run)) throw Error('Build workspace must be outside source');
    const record = JSON.parse(await fs.readFile(path.join(run, 'storage-run.json'), 'utf8'));
    if (
      record.schemaVersion !== 3 ||
      record.workflow !== 'source-development' ||
      !record.active ||
      !await qaOwnerActive(record) ||
      record.nonce !== process.env.SPARK_BUILD_NONCE ||
      key(record.root) !== key(run)
    )
      throw Error('Build workspace owner/nonce is not active');
    const directory = path.join(run, 'output');
    await noLinks(directory);
    if (key(await canonicalOutputPath(process.env.SPARK_GENERATED_ROOT ?? '')) !== key(directory))
      throw Error('Generated output escaped its build owner');
    if (
      key(await canonicalOutputPath(process.env.CARGO_TARGET_DIR ?? '')) !==
      key(path.join(directory, 'target'))
    )
      throw Error(
        'Compiler output escaped its build owner; obsolete .local and retained cache overrides are refused',
      );
    return directory;
}

export function monitorIntensive(track,seconds,roots,meter,rendering,initial,focused=false) {
  const started=performance.now();
  let minRam=initial.ram,minCommit=initial.commit;
  let previous=initial, minimum=initial.vram, burst=0, last=performance.now(),integrated,peakShared=0;
  const children=new Set();
  let failure,pending,streak=0,stopping;
  const stop=error=>{
    if(error&&!failure){failure=error;console.error(error.message);}
    return stopping??=Promise.allSettled([...children].map(stopQaProcess)).then(results=>{
      const errors=results.filter(r=>r.status==='rejected').map(r=>r.reason);
      if(errors.length)throw new AggregateError(errors,'Could not confirm every QA client stopped');
    });
  };
  const expires=performance.now()+seconds*1000;
  const timeout=()=>{void stop(Error('QA time limit reached')).catch(console.error);};
  let deadline=setTimeout(timeout,seconds*1000),packageChecks=false;
  const timer=setInterval(()=>{
    if(pending||stopping)return;
    const adapter=integrated;
    pending=windowsResources(roots,meter,adapter).then(sample=>{
      if(adapter!==integrated)return;
      peakShared=Math.max(peakShared,sample.sharedUsedMiB??0);
      const now=performance.now();
      if(now-last>15000)throw Error('Resource monitor missed two intervals. Pausing QA.');
      last=now;
      minimum=Math.min(minimum,sample.vram);
      burst=Math.max(burst,previous.vram-sample.vram);
      minRam=Math.min(minRam,sample.ram);
      minCommit=Math.min(minCommit,sample.commit);
      streak=intensivePressure(sample,false,streak,rendering,0,previous,focused);
      previous=sample;
    })
      .catch(error=>stop(error)).catch(console.error).finally(()=>{pending=undefined;});
  },5000);
  timer.unref();deadline.unref();
  return {
    // Slow clean builds can finish in the last minute. Preserve the original
    // compile limit and give the packaged checks at least five minutes once.
    // The lease, pressure sampling and kill-on-close job remain in force.
    beginPackageChecks(){
      if(failure)throw failure;
      const remaining=expires-performance.now();
      if(packageChecks||stopping||remaining<=0)throw Error('Invalid package check transition');
      packageChecks=true;
      if(remaining<300000){
        clearTimeout(deadline);
        deadline=setTimeout(timeout,300000);
        deadline.unref();
      }
    },
    async beginRendering(kind="editor",editorLuid){
      if(editorLuid&&kind!=="editor")throw Error("Only the pinned WebView editor can select the Radeon monitor");
      if(failure)throw failure;
      const sample=await windowsResources(roots,meter,editorLuid);
      if(failure)throw failure;
      const plan=capturePlan(sample.vram,kind==='large');
      const planned=kind==='editor'?editorBudget():kind==='playback'?140+140:plan.planned;
      intensivePressure(sample,true,0,true,planned);
      if(integrated!==editorLuid){
        integrated=editorLuid;
        initial=previous=sample;
        minimum=sample.vram;
        burst=0;
        peakShared=sample.sharedUsedMiB??0;
      }
      rendering=true;
      return plan;
    },
    check(){if(failure)throw failure;},
    async trackProcess(child){
      if(stopping){await stopQaProcess(child);throw failure??Error('QA is closing');}
      children.add(child);
      try{
        if(child.exitCode===null && child.signalCode===null){
          try {os.setPriority(child.pid,os.constants.priority.PRIORITY_BELOW_NORMAL);}
          catch(error){if(error.code!=='ESRCH')throw error;}
        }
        await track(child);
      }catch(error){await stopQaProcess(child);throw error;}
    },
    async drain(){
      clearTimeout(deadline);clearInterval(timer);
      await pending;
      await stop();
      console.error('Spark QA',JSON.stringify({wallMs:Math.round(performance.now()-started),minRamMiB:minRam,minCommitMiB:minCommit}));
      if(integrated)console.log('QA Radeon shared memory (MiB)',{peakShared,minimumAvailableSystemMemory:minimum,burst});
      else if(rendering)console.log('QA desktop VRAM (MiB)',{start:initial.vram,minimum,peakDelta:initial.vram-minimum,burst});
      return failure;
    }
  };
}

async function runWorkspace(
  workflow,
  action,
  {
    reservationBytes = workflow.startsWith('frontend') || workflow === 'vite'
      ? policy.qaFrontendReservationBytes : policy.qaDevelopmentReservationBytes,
  } = {},
) {
  if (!/^[\w.-]{1,64}$/.test(workflow)) throw Error('Invalid development workflow');
  if (process.env.CARGO_TARGET_DIR && !process.env.SPARK_BUILD_WORKSPACE)
    throw Error(
      'Explicit Cargo output is disabled: obsolete .local and retained caches are not allowed. Use an owned disposable parent operation.',
    );
  if (process.env.SPARK_BUILD_WORKSPACE) {
    const directory=await inheritedWorkspace();
    return action({ directory, env: { ...process.env }, trackProcess: async () => {} });
  }
  const base = await assertQaOutputPath(defaultQaRoot, {reservationBytes: 0});
  const legacy = await canonicalOutputPath(legacyDevelopmentRoot(projectRoot));
  await fs.mkdir(base, {recursive: true});
  for (const current of new Set([legacy, base])) {
    await recoverDevelopmentRoot(current, legacy);
  }
  const run = await fs.mkdtemp(path.join(base, 'run-'));
  let finish;
  try {finish = await beginStorage(run, {
    workflow: 'source-development',
    operation: 'build',
    nativeAllocation: true,
    appSha256: await fileHash(new URL('./native-qa-storage.mjs', import.meta.url)),
    reservationBytes,
    storageRoot: base,
  });} catch(error) {
    // This process created the directory. rmdir refuses any published receipt
    // or unexpected contents; never recursively remove a failed admission.
    await fs.rmdir(run).catch(cleanup=>{if(!['ENOENT','ENOTEMPTY','EEXIST'].includes(cleanup.code))throw cleanup;});
    throw error;
  }
  const directory = await finish.createScratch('output');
  // Pinned Tauri still emits ACL schemas at a hard-coded source-relative
  // path. Preserve pre-existing bytes in RAM and retire only this build's new
  // output, even though its supported compiler/frontend paths are external.
  const restoreSchemas = reservationBytes > 1024 ** 3 ? await retainGeneratedSchemaState() : async () => {};
  const record = JSON.parse(await fs.readFile(path.join(run, 'storage-run.json'), 'utf8'));
  const env = {
    ...process.env,
    SPARK_BUILD_WORKSPACE: run,
    SPARK_BUILD_NONCE: record.nonce,
    SPARK_GENERATED_ROOT: directory,
    CARGO_TARGET_DIR: path.join(directory, 'target'),
    SPARK_BROWSER_EVIDENCE_DIR: path.join(directory, 'browser'),
    SPARK_QA_STORAGE_ROOT: path.join(directory, 'qa'),
    SPARK_FRONTEND_DIST: path.join(directory, 'web'),
    SPARK_VITE_CACHE: path.join(directory, 'vite-cache'),
  };
  let interrupted = false,
    interruption;
  const stop = () => {
    interrupted = true;
    interruption ??= finish.interrupt();
    void interruption.catch((error) => console.error(String(error)));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  let ok = false;
  try {
    const result = await action({ directory, env, trackProcess: finish.trackProcess, commandGuard: finish.commandGuard });
    ok = true;
    return result;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    // A failed action has relinquished its tracked generated-output writers.
    // Stop and await only those children before retiring their scratch; keep
    // the action's original error when this cleanup succeeds.
    if (!ok && !interruption) interruption = finish.interrupt('failed');
    let result, completionError;
    try {
      if (interruption) await interruption;
      const current = JSON.parse(await fs.readFile(path.join(run, 'storage-run.json'), 'utf8'));
      result = current.active
        ? await finish(interrupted ? 'interrupted' : ok ? 'passed' : 'failed')
        : current;
    } catch (error) {
      // finish can correctly retire scratch, seal a failed outcome and then
      // report a monitor error. Complete receipt/schema retirement for that
      // exact inactive owner without hiding the original verification failure.
      const completed = JSON.parse(await fs.readFile(path.join(run, 'storage-run.json'), 'utf8'));
      if (completed.active || completed.nonce !== record.nonce) throw error;
      result = completed;
      completionError = error;
    }
    try { await removeDevelopmentReceipt(base, run, result); }
    finally { await restoreSchemas(); }
    console.log(
      JSON.stringify({
        workflow,
        temporaryOutputDisposed: true,
        disposedLogicalBytes: result.disposedBytes,
        disposedAllocatedFileBytes: result.disposedAllocatedFileBytes ?? null,
        peakLogicalBytes: result.monitoring?.peakLogicalBytes,
        allocatedBytes: result.monitoring?.current?.allocatedBytes ?? null,
        monitoringSamples: result.monitoring?.samples,
        monitoringMs: result.monitoring?.samplingMs,
        sourceMonitoring: result.sourceMonitoring
          ? {
              scope: 'Source and new top-level output; protected games/Git/dependencies are not traversed',
              currentLogicalBytes: result.sourceMonitoring.current?.logicalBytes,
              peakLogicalBytes: result.sourceMonitoring.peakLogicalBytes,
              excludedTopLevel: result.sourceMonitoring.excludedTopLevel,
              error: result.sourceMonitoring.error,
            }
          : null,
      }),
    );
    if (completionError) throw completionError;
  }
}
/** Read live summaries from the existing nonce-bound leases, not a new index.
 * This view has no cleanup authority and never walks source/game/Git trees. */
export async function readDevelopmentStorage(checkout = projectRoot) {
  const source = await canonicalOutputPath(checkout);
  const root = await canonicalOutputPath(key(source) === key(projectRoot) ? defaultQaRoot : canonicalScratchRoot(source));
  const legacy = await canonicalOutputPath(legacyDevelopmentRoot(source));
  const report = {
    readOnly: true,
    source,
    root,
    runs: [],
    issues: [],
    intervalMs: Number(process.env.SPARK_STORAGE_SAMPLE_INTERVAL_MS ?? policy.qaSampleIntervalMs),
    note: 'Current/peak file allocation excludes filesystem overhead. Volume free space includes unrelated activity. Only sealed operation cleanup can authorize disposal.',
  };
  const entries = [];
  for (const base of new Set([root, legacy])) {
    const children = await fs.readdir(base, {withFileTypes: true}).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    entries.push(...children.map(entry => ({base, entry})));
  }
  if (entries.length > 2048) throw Error('Development storage index exceeds its inspection bound');
  const read = async (file) => {
    await noLinks(file);
    const info = await fs.lstat(file);
    if (!info.isFile() || info.size > 256 * 1024) throw Error('Unknown or oversized operation metadata');
    return JSON.parse(await fs.readFile(file, 'utf8'));
  };
  for (const {base, entry} of entries) {
    if (!/^run-[\w-]+$/.test(entry.name)) continue;
    const run = path.join(base, entry.name);
    try {
      if (!entry.isDirectory() || entry.isSymbolicLink()) throw Error('Linked or unknown operation root');
      const record = await read(path.join(run, 'storage-run.json'));
      if (record.workflow !== 'source-development') continue;
      const lease = await read(
        path.join(base, '.leases', crypto.createHash('sha256').update(key(run)).digest('hex') + '.json'),
      );
      if (
        record.schemaVersion !== 3 ||
        record.workflow !== 'source-development' ||
        key(record.root) !== key(run) ||
        !/^[a-f0-9]{40}$/.test(record.sourceCommit ?? '') ||
        typeof record.nonce !== 'string' ||
        record.nonce !== lease.nonce ||
        record.ownerPid !== lease.ownerPid ||
        key(lease.root) !== key(run) ||
        JSON.stringify(record.writers) !== JSON.stringify(lease.writers) ||
        JSON.stringify(record.processIdentities) !== JSON.stringify(lease.processIdentities)
      )
        throw Error('Operation and lease ownership differ; wait or review this exact item');
      report.runs.push({
        root: run,
        ownerPid: record.ownerPid,
        writerPids: record.writers,
        ownerLive: await qaOwnerActive(record),
        active: record.active,
        sourceCommit: record.sourceCommit,
        sourceDirty: record.sourceDirty,
        producer: path.basename(record.harness),
        origin: record.harnessOrigin,
        startedAt: record.startedAt,
        reservedBytes: record.reservedBytes,
        status: record.status,
        investigation: {
          thresholdBytes: 50 * 1024 ** 2,
          exceeded:
            Math.max(record.monitoring?.peakLogicalBytes ?? 0, record.monitoring?.peakAllocatedBytes ?? 0) >
            50 * 1024 ** 2,
          purpose: 'Fresh generated build/test output; referenced source remains outside this namespace',
          owner: record.ownerPid,
          maximumExpectedBytes: record.reservedBytes,
          lifetime: 'Until owned writers exit and sealed completion/interruption cleanup passes',
          cleanup:
            'Exact nonce, identity and unchanged-content/declaration checks; no age/size-only deletion',
        },
        monitoring: record.monitoring ?? null,
        sourceMonitoring: record.sourceMonitoring ?? null,
      });
    } catch (error) {
      report.issues.push({ root: run, issue: String(error), automaticCleanup: false });
    }
  }
  return report;
}
export async function retainGeneratedSchemaState(checkout = projectRoot) {
  const directory = path.join(checkout, 'src-tauri', 'gen', 'schemas'),
    saved = [],
    createdParents = [];
  for (const parent of [directory, path.dirname(directory)]) {
    await noLinks(parent);
    const info = await fs.lstat(parent).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (info && !info.isDirectory()) throw Error('Unexpected native schema parent protected');
    if (!info) createdParents.push(parent);
  }
  for (const name of [
    'acl-manifests.json',
    'capabilities.json',
    'desktop-schema.json',
    'windows-schema.json',
    'linux-schema.json',
  ]) {
    const file = path.join(directory, name);
    await noLinks(file);
    const info = await fs.stat(file).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (info && (!info.isFile() || info.size > 2 * 1024 ** 2))
      throw Error('Unexpected native schema input protected');
    saved.push({ file, bytes: info ? await fs.readFile(file) : null });
  }
  return async () => {
    for (const row of saved) {
      await noLinks(row.file);
      const info = await fs.stat(row.file).catch((error) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (info && (!info.isFile() || info.size > 2 * 1024 ** 2))
        throw Error('Unexpected native schema output protected');
      if (row.bytes) {
        if (!info || !(await fs.readFile(row.file)).equals(row.bytes)) {
          await fs.mkdir(directory, { recursive: true });
          await fs.writeFile(row.file, row.bytes);
        }
      } else if (info) {
        JSON.parse(await fs.readFile(row.file, 'utf8'));
        await fs.unlink(row.file);
      }
    }
    for (const parent of createdParents) {
      await noLinks(parent);
      await fs.rmdir(parent).catch((error) => {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
      });
    }
  };
}
async function removeDevelopmentReceipt(base, run, record) {
  if (record.active || record.workflow !== 'source-development' || key(record.root) !== key(run))
    throw Error('Active/unknown build receipt protected');
  const lease = path.join(
    base,
    '.leases',
    crypto.createHash('sha256').update(key(run)).digest('hex') + '.json',
  );
  await noLinks(lease);
  const saved = JSON.parse(await fs.readFile(lease, 'utf8'));
  if (saved.nonce !== record.nonce || saved.active || key(saved.root) !== key(run))
    throw Error('Build cleanup lease changed');
  const seal = await sealQaScratch(base, run, policy.qaEvidenceBytes);
  await disposeQaScratch(base, seal, { ownerFinished: true });
  if (JSON.parse(await fs.readFile(lease, 'utf8')).nonce !== record.nonce)
    throw Error('Build cleanup lease replaced');
  await fs.unlink(lease);
}
export async function runDevelopmentCommand(command, args, context, options = {}) {
  if(!context.focused)return runGuardedCommand(command,args,context,options);
  const single=context.focused==='frontend-single';
  const allowed=single?command===process.execPath&&args.length===4&&isFocusedFrontendCheck(args):context.focused==='core-types'
    ? command===path.join(projectRoot,'.toolchain','cargo','bin','cargo.exe') &&
      isCoreTypeCheck(args)
    : command===process.execPath && (context.focused!==true || isFocusedFrontendCheck(args));
  const strict=single||context.focused==='core-types'||context.focused===true;
  if(!context.commandGuard||context.checkRunning||!allowed||(strict&&Object.keys(options).length))
    throw Error('Focused checks require one approved, guarded command');
  context.checkRunning=true;
  try{
    intensivePressure(await windowsResources([context.directory],context.commandGuard),true,0,false,0,undefined,context.focused);
    return await runGuardedCommand(command,args,context,options);
  }finally{context.checkRunning=false;}
}
async function runGuardedCommand(command,args,context,options){
  context.checkPressure?.();
  if (process.platform==='win32' && context.commandGuard) {
    const guard=context.commandGuard;
    await noLinks(guard.executable);
    if (await fileHash(guard.executable)!==guard.sha256) throw Error('QA child guard identity changed');
    args=[focusedJobs.get(context.focused)?.flag??'--run-owned',String(process.pid),String(context.deadlineSeconds??600),command,...args];
    command=guard.executable;
    context.checkPressure?.();
  }
  const child = spawn(command, args, {
    cwd: projectRoot,
    env: context.env,
    stdio: 'inherit',
    windowsHide: true,
    ...options,
  });
  const exited = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve(signal ? 1 : (code ?? 1)));
  });
  if (child.pid) {
    try { await context.trackProcess(child); }
    catch(error){ await stopQaProcess(child); await exited.catch(()=>{}); throw error; }
  }
  const code = await exited;
  if (code !== 0) throw Error(`Development command failed with exit ${code}: ${path.basename(command)}`);
  return code;
}
// A bare Windows drive path is a valid URL to Tauri's untagged config parser.
// Its explicit Files representation also accepts directories and embeds their
// contents with the directory as the asset prefix (pinned Tauri codegen).
export const embeddedFrontendConfig = (directory) => ({ build: { frontendDist: [path.resolve(directory)] } });
/** Explicit artifact export is distinct from retaining a compiler cache. Only
 * the application and package files are admitted; never copy a target tree. */
export async function exportDevelopmentBuild(release, destination, { executableOnly = false } = {}) {
  if (!path.isAbsolute(destination)) throw Error('Choose an absolute build export folder');
  const output = await canonicalOutputPath(destination);
  if (contains(projectRoot, output) || contains(output, projectRoot))
    throw Error('Build exports must be outside the source checkout');
  release = await canonicalOutputPath(release);
  if (contains(release, output) || contains(output, release))
    throw Error('Build export and disposable compiler output must be separate');
  await noLinks(release);
  await noLinks(output);
  const files = [];
  for (const name of ['GuiltySpark.exe', 'GuiltySpark']) {
    const source = path.join(release, name);
    if (await fs.stat(source).catch(() => null)) files.push({ source, relative: name });
  }
  const bundle = path.join(release, 'bundle');
  async function packages(directory) {
    for (const item of await fs.readdir(directory, { withFileTypes: true })) {
      const source = path.join(directory, item.name);
      if (item.isSymbolicLink()) throw Error('Linked build package refused');
      if (item.isDirectory() && !item.name.endsWith('.app')) await packages(source);
      else if (item.isFile() && /\.(exe|msi|deb|AppImage|dmg)$/i.test(item.name))
        files.push({ source, relative: path.relative(release, source) });
    }
  }
  if (!executableOnly && await fs.stat(bundle).catch(() => null)) await packages(bundle);
  if (!files.length || files.length > 32)
    throw Error('Build export needs a bounded application/package inventory');
  const rows = [];
  let total = 0;
  for (const file of files) {
    await noLinks(file.source);
    const info = await fs.lstat(file.source);
    if (!info.isFile() || info.size > 512 * 1024 ** 2)
      throw Error('Build artifact exceeds its export budget');
    total += info.size;
    if (total > 1024 ** 3) throw Error('Build artifacts exceed their total export budget');
    const hash = await fileHash(file.source),
      target = path.resolve(output, file.relative);
    if (!contains(output, target)) throw Error('Build export path escaped');
    await noLinks(target);
    if (await fs.stat(target).catch(() => null)) {
      if ((await fileHash(target)) !== hash)
        throw Error('Existing different build export is protected; choose a new folder');
    }
    rows.push({
      file: file.relative.replaceAll(path.sep, '/'),
      bytes: info.size,
      sha256: hash,
      source: file.source,
      target,
    });
  }
  for (const row of rows) {
    await noLinks(row.target);
    await fs.mkdir(path.dirname(row.target), { recursive: true });
    if (!(await fs.stat(row.target).catch(() => null)))
      await fs.copyFile(row.source, row.target, fs.constants.COPYFILE_EXCL);
    if ((await fileHash(row.target)) !== row.sha256) throw Error('Build export readback differs');
  }
  const git = (...args) =>
    execFileSync('git', args, { cwd: projectRoot, encoding: 'utf8', windowsHide: true }).trim();
  return {
    sourceCommit: git('rev-parse', 'HEAD'),
    workingTreeDirty: Boolean(git('status', '--porcelain')),
    files: rows.map(({ source, target, ...row }) => row),
  };
}

const playtestFiles = ['BUILD.json', 'GuiltySpark.exe', 'startup.json'];
const playtestLauncher = 'Build Latest.bat';
const legacyLauncher = 'Update Latest.bat';
const installedPlaytestFiles = [...playtestFiles, playtestLauncher];

export async function validatedPlaytest(directory, { allowLauncher = false } = {}) {
  await noLinks(directory);
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const launcherName = allowLauncher
    ? entries.find(row => row.name === playtestLauncher || row.name === legacyLauncher)?.name
    : undefined;
  const expected = launcherName ? [...playtestFiles, launcherName] : playtestFiles;
  if (entries.length !== expected.length ||
      entries.some(row => !row.isFile() || !expected.includes(row.name))) {
    throw Error('Playtest folder contains unrelated files. Profiles and user content are protected.');
  }
  for (const name of expected) {
    const info = await fs.lstat(path.join(directory, name));
    const limit = name.endsWith('.exe') ? 512 * 1024 ** 2 : 64 * 1024;
    if (!info.isFile() || info.nlink !== 1 || !info.size || info.size > limit)
      throw Error('Playtest artifact is linked, empty or exceeds its size limit');
  }
  const [build, startup] = await Promise.all(['BUILD.json', 'startup.json'].map(async name =>
    JSON.parse(await fs.readFile(path.join(directory, name), 'utf8'))));
  const file = build.files?.[0];
  const exe = path.join(directory, 'GuiltySpark.exe');
  if (build.workingTreeDirty !== false || build.files?.length !== 1 ||
      file?.file !== 'GuiltySpark.exe' || !/^[a-f0-9]{40}$/.test(build.sourceCommit ?? '') ||
      !/^[a-f0-9]{64}$/.test(file?.sha256 ?? '') || file.bytes !== (await fs.stat(exe)).size ||
      startup.schemaVersion !== 1 || startup.sourceCommit !== build.sourceCommit ||
      startup.platform !== 'windows-x64' || startup.mockedIpc !== false ||
      startup.complete !== true || startup.workspaceReady !== true ||
      startup.executableSha256 !== file.sha256 || !Array.isArray(startup.errors) || startup.errors.length ||
      await fileHash(exe) !== file.sha256) {
    throw Error('Playtest promotion requires a clean build and matching native Windows startup evidence');
  }
  const launcherSha256 = launcherName ? await fileHash(path.join(directory, launcherName)) : null;
  return { sourceCommit: build.sourceCommit, sha256: file.sha256, launcherName, launcherSha256 };
}

async function retirePlaytest(directory) {
  const { launcherName } = await validatedPlaytest(directory, { allowLauncher: true });
  const size = await measure(directory, 513 * 1024 ** 2);
  const files = ['GuiltySpark.exe', 'BUILD.json', 'startup.json'];
  if (launcherName) files.push(launcherName);
  if (size.sharedFiles !== 0 || size.files !== files.length || size.directories !== 1)
    throw Error('Unexpected playtest contents. The older build was preserved.');
  // Delete the executable first so a Windows sharing violation keeps both receipts.
  for (const name of files) await fs.unlink(path.join(directory, name));
  await fs.rmdir(directory);
  return size;
}

// Install the verified executable and receipts with the source-controlled launcher.
export async function promoteValidatedPlaytest(candidate, { verifyOnly = false } = {}) {
  candidate = await canonicalOutputPath(candidate);
  if (contains(projectRoot, candidate) || contains(candidate, projectRoot))
    throw Error('Choose the startup-verified candidate from isolated build output');
  const { sourceCommit, sha256 } = await validatedPlaytest(candidate);
  const identity = { sourceCommit, sha256 };
  const launcher = path.join(projectRoot, 'scripts', 'update-latest.bat');
  await noLinks(launcher);
  const launcherSha256 = await fileHash(launcher);
  const checkInstalled = async directory => {
    const installed = await validatedPlaytest(directory, { allowLauncher: true });
    if (installed.sourceCommit !== sourceCommit || installed.sha256 !== sha256 ||
      installed.launcherName !== playtestLauncher || installed.launcherSha256 !== launcherSha256)
      throw Error('Staged playtest differs from its verified application or launcher');
  };
  const latest = path.join(projectRoot, 'Latest');
  const lock = path.join(projectRoot, '.spark-playtest.lock');
  const held = await fs.open(lock, 'wx');
  let scratch, incoming, retired;
  let displaced = false, installed = false;
  const present = directory => fs.stat(directory).then(() => true, error => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
  try {
    await held.writeFile(JSON.stringify({ pid: process.pid, candidate: identity.sha256 }));
    try {
      // Only the transaction-local retired directory may hold displaced files.
      // Never adopt or erase an unexpected legacy installation during an update.
      const legacy = await fs.lstat(path.join(projectRoot, 'Previous')).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (legacy) throw Error('Previous exists. Check for unique settings, saves, maps and dependencies before retiring it. Latest is unchanged.');
      await noLinks(latest);
      const latestBefore = await present(latest)
        ? await validatedPlaytest(latest, { allowLauncher: true }) : null;
      if (latestBefore?.sourceCommit === sourceCommit && latestBefore.sha256 === sha256 &&
        latestBefore.launcherName === playtestLauncher && latestBefore.launcherSha256 === launcherSha256)
        return { latest, ...identity, reclaimedBytes: 0 };
      if (latestBefore && !isEarlierPlaytestCommit(latestBefore.sourceCommit, identity.sourceCommit))
        throw Error('Candidate does not descend from the current validated Spark build');
      scratch = await fs.mkdtemp(path.join(projectRoot, '.spark-playtest-'));
      if (key(await canonicalOutputPath(scratch)) !== key(scratch) || !contains(projectRoot, scratch))
        throw Error('Playtest update directory redirects');
      incoming = path.join(scratch, 'incoming');
      retired = path.join(scratch, 'retired');
      await fs.mkdir(incoming);
      for (const name of playtestFiles)
        await fs.copyFile(path.join(candidate, name), path.join(incoming, name), fs.constants.COPYFILE_EXCL);
      await fs.copyFile(launcher, path.join(incoming, playtestLauncher), fs.constants.COPYFILE_EXCL);
      await checkInstalled(incoming);
      if (verifyOnly) {
        // Exercise real staging and readback without replacing the owner's build.
        await retirePlaytest(incoming);
        await fs.rmdir(scratch);
        return { latest, ...identity, stagedOnly: true };
      }
      if (latestBefore) {
        await fs.rename(latest, retired);
        displaced = true;
      }
      await fs.rename(incoming, latest);
      installed = true;
      await checkInstalled(latest);
    } catch (error) {
      if (installed) await fs.rename(latest, incoming);
      if (displaced) await fs.rename(retired, latest);
      if (incoming && await present(incoming)) {
        await noLinks(incoming);
        for (const name of installedPlaytestFiles) await fs.unlink(path.join(incoming, name)).catch(error => {
          if (error.code !== 'ENOENT') throw error;
        });
        await fs.rmdir(incoming);
      }
      if (scratch) await fs.rmdir(scratch);
      throw error;
    }
    const disposed = displaced ? await retirePlaytest(retired) : { bytes: 0, allocatedBytes: 0 };
    if (scratch) await fs.rmdir(scratch);
    return { latest, ...identity, reclaimedLogicalBytes: disposed.bytes, reclaimedBytes: disposed.allocatedBytes };
  } finally {
    await held.close();
    await fs.unlink(lock);
  }
}

function isEarlierPlaytestCommit(previous, next) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', previous, next], {
      cwd: projectRoot, stdio: 'ignore', windowsHide: true,
    });
    return true;
  } catch (error) {
    if (error.status === 1) return false;
    throw error;
  }
}

// Scope adapter selection to the isolated QA WebView. LUIDs change on reboot.
const radeonLuid=process.env.SPARK_QA_RADEON_LUID;
if(radeonLuid&&!/^-?\d{1,10},\d{1,10}$/.test(radeonLuid))throw Error('Expected a Windows adapter high,low identifier');
export const adapterFlags=radeonLuid?' --use-angle=d3d11 --use-adapter-luid='+radeonLuid:'';
export async function confirmQaAdapter(page,receipt){
  if(radeonLuid){
    const renderer=await page.evaluate(()=>{
      const gl=document.createElement('canvas').getContext('webgl2');
      const info=gl?.getExtension('WEBGL_debug_renderer_info');
      const name=info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'unknown';
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      return name;
    });
    console.log('QA adapter',renderer);
    if(!/AMD Radeon\(TM\) Graphics/i.test(renderer))throw Error('Integrated Radeon was not selected. Stopping before profiling.');
    receipt.renderer=renderer;
  }
}

export async function seedQaPlayer(root,engine,id,library='library'){
  const generated=process.env.SPARK_QA_GENERATED_PLAYER;
  const saves=generated?await assertQaOutputPath(generated,{reservationBytes:0}):path.resolve(engine,'../playtest-data/saves');
  if(generated&&(!process.env.SPARK_BUILD_WORKSPACE||key(saves)!==key(path.join(await inheritedWorkspace(),'campaign-player','saves'))))
    throw Error('Expected a disposable campaign player fixture.');
  const target=await assertQaOutputPath(path.join(root,library,'runtime-state',id,'saves'),{reservationBytes:0});
  async function read(file,limit){
    const source=path.join(saves,file);
    const stat=await fs.lstat(source);
    if(!stat.isFile()||stat.size>limit||await fs.realpath(source)!==source)throw Error('Invalid QA player fixture');
    return fs.readFile(source);
  }
  const pointer=await read('z/lastprof.txt',256);
  const player=/^u:\\UDATA\\([a-fA-F0-9]{12})\\$/.exec(pointer.toString('utf8').split('\0')[0])?.[1];
  if(!player)throw Error('Select a native QA player before testing Play');
  const dir=path.join('u','UDATA',player);
  for(const file of ['blam.sav','SaveMeta.xbx','z/lastprof.txt']){
    const relative=file.startsWith('z/')?file:path.join(dir,file);
    const contents=file.startsWith('z/')?pointer:await read(relative,file==='blam.sav'?512:128);
    const to=path.join(target,relative);
    await fs.mkdir(path.dirname(to),{recursive:true});
    await fs.writeFile(to,contents,{flag:'wx'});
  }
}
