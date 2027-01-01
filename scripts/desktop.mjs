import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  editorBudget, windowsResources, intensivePressure,
  withDevelopmentWorkspace,
  runDevelopmentCommand,
  embeddedFrontendConfig,
  exportDevelopmentBuild,
  promoteValidatedPlaytest,
} from './native-qa-storage.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const local = path.join(root, '.toolchain');
const bin = path.join(local, 'cargo/bin');
const env = existsSync(path.join(bin, process.platform === 'win32' ? 'cargo.exe' : 'cargo'))
  ? {
      ...process.env,
      CARGO_HOME: path.join(local, 'cargo'),
      RUSTUP_HOME: path.join(local, 'rustup'),
      PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    }
  : { ...process.env };
env.CARGO_PROFILE_DEV_DEBUG ??= '0';
env.CARGO_PROFILE_TEST_DEBUG ??= '0';
env.CARGO_INCREMENTAL ??= '0';
export function prepareDesktopArguments(input, config, { owned = false } = {}) {
  const split = input.indexOf('--');
  const args = input.slice(0, split < 0 ? input.length : split),
    cargo = split < 0 ? [] : input.slice(split);
  const exportIndex = args.indexOf('--export-to');
  let exportTo;
  if (exportIndex >= 0) {
    exportTo = args[exportIndex + 1];
    if (!exportTo || exportTo.startsWith('--')) throw Error('Choose a build export folder');
    args.splice(exportIndex, 2);
  }
  if (args.includes('--export-to')) throw Error('Choose only one build export folder');
  if (args[0] === 'build' && !args.includes('--no-bundle') && !exportTo && !owned)
    throw Error(
      'Packaging needs --export-to <folder outside the checkout>. Compiler output is otherwise disposable.',
    );
  if (args[0] === 'build') {
    const features = args.indexOf('--features');
    if (features >= 0) {
      if (!args[features + 1] || args[features + 1].startsWith('--')) throw Error('Missing desktop features');
      args[features + 1] = [...new Set([...args[features + 1].split(','), 'tauri/custom-protocol'])].join(
        ',',
      );
    } else args.push('--features', 'tauri/custom-protocol');
  }
  if (['build', 'dev'].includes(args[0])) args.push('--config', config);
  return { args: [...args, ...cargo], exportTo };
}
async function validateAndPromote(context, releaseDir, verification) {
  context.beginPackageChecks?.();
  const destination = path.join(context.directory, 'playtest-candidate');
  const smoke = path.join(context.directory, 'playtest-startup');
  const executable = path.join(destination, 'GuiltySpark.exe');
  const exported = await exportDevelopmentBuild(releaseDir, destination, { executableOnly: true });
  if(context.env.SPARK_QA_MISSION_PICKUP==='1'||context.env.SPARK_CORNER_QA||context.env.SPARK_INSPECTOR_MAP||context.env.SPARK_TERRAIN_MATERIAL_MAP||context.env.SPARK_SPAWNER||context.env.SPARK_EDITION_MAPS||context.env.SPARK_CHECK_GAZE||context.env.SPARK_TITLE_MAP||context.env.SPARK_VERSION_PICKER_MAPS||context.env.SPARK_VIEWPORT_PROFILE_MAPS||context.env.SPARK_ASSET_LIBRARY_MAP||context.env.SPARK_OUTLINER_MAP||context.env.SPARK_BSP_GIZMO_MAP) await context.beginRendering?.('editor',context.env.SPARK_QA_RADEON_LUID);
  if (exported.workingTreeDirty) throw Error('Commit the candidate source before validating it');
  await runDevelopmentCommand(process.execPath, [
    'scripts/release/smoke-windows.mjs', executable, exported.sourceCommit, smoke,
  ], context);
  if(context.env.SPARK_QA_EXTERNAL_SAVE==='1'){
    await context.beginRendering('editor');
    const directory=path.join(context.directory,'external-save');
    const map=path.resolve('Runtimes/Halo Custom Edition/maps/bloodgulch.map');
    await runDevelopmentCommand(process.execPath,[
      'scripts/test-workspace-lifecycle-native.mjs',executable,directory,map,
    ],{...context,env:{...context.env,SPARK_LIFECYCLE_LAUNCH_ONLY:'1',SPARK_CHECK_CE_DROP:'1'}});
    const result=JSON.parse(await fs.readFile(path.join(directory,'acceptance.json'),'utf8'));
    if(!result.complete||result.appSha256!==exported.files[0].sha256||result.mockedIpc!==false||
      !result.externalSave?.reopened||!result.externalSave.rejectedPartial||!result.externalSave.draftUndo||
      result.externalSave.original===result.externalSave.edited)
      throw Error('External save acceptance did not verify this executable');
    console.log('External CE revision verified',result.externalSave);
  }
  if(context.env.SPARK_SHARED_DOORWAY==='1'){
    await context.beginRendering('editor');
    intensivePressure(await windowsResources([context.directory],context.commandGuard),true,0,true,editorBudget(3));
    const directory=path.join(context.directory,'shared-doorway');
    await runDevelopmentCommand(process.execPath,[
      'scripts/test-sparklink-workshop-native.mjs',executable,directory,
      context.directory,context.directory,path.resolve('tools/invader'),
    ],{...context,env:{...context.env,SPARK_DOORWAY_CANDIDATE:exported.files[0].sha256}});
    const report=JSON.parse(await fs.readFile(path.join(directory,'acceptance.json'),'utf8'));
    if(!report.complete||report.appSha256!==exported.files[0].sha256||!report.acceptanceScope.candidateDoorway||
      report.stages.sharedHistoryRecovery?.recoveredHistory?.length!==2 || !report.stages.sharedDoorwayDraftReview?.parkedUntilCleared || !report.stages.sharedDoorwaySelection?.spatial || !report.stages.sharedDoorwaySelection?.camera || !report.stages.sharedDoorwayReturn ||
      !report.stages.sharedDoorwaySelection.pixels?.visible || report.stages.independentRecordings?.clips?.length!==2 ||
      report.stages.sharedDoorwayReopened?.copies!==3 || report.stages.sharedDoorwayIndependentRevision?.unchangedCopies!==2)
      throw Error('Missing shared doorway selection, editing, camera, recording or independent reopen acceptance');
  }
  if(context.env.SPARK_QA_GUARDIAN_MATERIAL==='1'){
    const mcc=path.resolve(context.env.SPARK_MCC_PLACEMENT_ROOT||'D:/Games/SteamLibrary/steamapps/common/Halo The Master Chief Collection');
    const directory=path.join(context.directory,'guardian-material');
    const file=path.join(mcc,'halo3/maps/guardian.map');
    const hash=async()=>{const h=(await import('node:crypto')).createHash('sha256');
      for await(const part of (await import('node:fs')).createReadStream(file))h.update(part);
      return h.digest('hex');};
    const before=await hash();
    if(before!=='edaf64dbe716dd14972b3fd3bf3f3277881a18163b77cda16b830459f5d16504')throw Error('Expected reviewed Guardian MCC revision');
    await context.beginRendering('editor');
    await runDevelopmentCommand(process.execPath,[
      'scripts/test-workspace-lifecycle-native.mjs',executable,directory,path.join(mcc,'halo1/maps/bloodgulch.map'),
    ],{...context,env:{...context.env,SPARK_LIFECYCLE_LAUNCH_ONLY:'1',SPARK_LIFECYCLE_MCC_DIRECTORY:mcc}});
    const report=JSON.parse(await fs.readFile(path.join(directory,'acceptance.json'),'utf8'));
    if(!report.complete||report.appSha256!==exported.files[0].sha256||!report.guardianTextures||await hash()!==before)
      throw Error('Missing Guardian texture evidence or source changed');
    console.log('Guardian materials verified',exported.sourceCommit,before);
  }
  const mccEdits=context.env.SPARK_QA_MCC_EDITS;
  if (mccEdits) {
    if(!['1','paired','package'].includes(mccEdits))throw Error('Choose 1, paired or package for SPARK_QA_MCC_EDITS');
    const mcc=path.resolve(context.env.SPARK_MCC_PLACEMENT_ROOT||'D:/Games/SteamLibrary/steamapps/common/Halo The Master Chief Collection');
    const blood=path.join(mcc,'halo1/maps/bloodgulch.map');
    const hash=async file=>(await import('node:crypto')).createHash('sha256').update(await fs.readFile(file)).digest('hex');
    const sign=mccEdits==='package'?null:await hash(path.join(mcc,'halo2/h2_maps_win64_dx11/zanzibar.map'));
    if(sign!==null&&sign!=='563bef8cc5f8f8cf28112eff44f4e1377e1f012b69f65e3e2e9a04484c497ca7')
      throw Error('The paired sign check needs the reviewed MCC Zanzibar revision.');
    const original=await hash(blood);
    await context.beginRendering('editor');
    for(const pair of mccEdits==='paired'?[true]:mccEdits==='package'?[false]:[false,true]){
      const suite=pair?'mcc-paired-edits':'mcc-spawn-copy';
      const directory=path.join(context.directory,suite);
      const options=pair?{SPARK_LIFECYCLE_PLACEMENT_CASE:suite,SPARK_LIFECYCLE_MCC_PLACEMENTS:mcc}:{SPARK_MCC_SPAWN_COPY:blood,SPARK_QA_LOCAL_PACKAGE:mccEdits==='package'?'1':'0'};
      await runDevelopmentCommand(process.execPath,[
        'scripts/test-workspace-lifecycle-native.mjs',executable,directory,
        pair?path.resolve(root,'Runtimes/Halo Custom Edition/maps/bloodgulch.map'):blood,
      ],{...context,env:{...context.env,SPARK_LIFECYCLE_LAUNCH_ONLY:'1',...options}});
      const result=JSON.parse(await fs.readFile(path.join(directory,'acceptance.json'),'utf8'));
      const copy=result.spawnCopy;
      if(mccEdits==='package'&&(!copy?.replacement||copy.replacement===copy.copy||!copy.removed||!copy.reconnected||!copy.disconnected))
        throw Error('Missing desktop package replacement evidence');
      if(!result.complete||result.appSha256!==exported.files[0].sha256||result.scope!==suite||
        (pair?result.placements?.length!==3||result.placements[0].original!==sign:
          copy?.original!==original||!copy.copy||copy.copy===original||copy.vehicle?.mask!==(copy.originalMask^1)||copy.pickup?.excluded!=='Race'))
        throw Error('Missing candidate evidence for '+suite);
      console.log(JSON.stringify({suite,candidate:exported.sourceCommit,app:result.appSha256,placements:result.placements,copy}));
    }
  }
  if (context.env.SPARK_QA_WORKSHOP_SAVE === '1') {
    const directory = path.join(context.directory, 'playtest-workshop-save');
    const kit = path.resolve(context.env.SPARK_DIRECT_PLAY_HEK || 'D:/Games/SteamLibrary/steamapps/common/HCEEK');
    await context.beginRendering('editor');
    await runDevelopmentCommand(process.execPath, [
      'scripts/test-firefight-native.mjs', executable, directory, kit, path.join(kit, 'HCEEK.7z'), path.join(root, 'tools/invader'),
    ], { ...context, env: { ...context.env, SPARK_NATIVE_WORKSHOP_SAVE_ONLY: '1' } });
    const result = JSON.parse(await fs.readFile(path.join(directory, 'acceptance.json'), 'utf8'));
    const saved = result.immediateWorkshopSave;
    if (!result.complete || result.scope !== 'native-workshop-immediate-save-only' || result.mockedIpc !== false ||
        result.appSha256 !== exported.files[0].sha256 || result.errors.length || result.normalRestarts !== 2 ||
        !saved?.realUi || !saved.immediate || saved.brushes !== 4 || saved.dirty !== false ||
        !saved.fullProcessRestart || !saved.retainedUndoRedo)
      throw Error('Candidate did not verify Workshop Save, restart and Undo/Redo against the saved project');
    console.log(JSON.stringify({ candidate: exported.sourceCommit, app: result.appSha256, workshopSave: saved }));
  }
  if (context.env.SPARK_QA_ROUND_ZIP === '1') {
    const directory = path.join(context.directory, 'playtest-round-zip');
    const kit = path.resolve(context.env.SPARK_DIRECT_PLAY_HEK || 'D:/Games/SteamLibrary/steamapps/common/HCEEK');
    await context.beginRendering('editor');
    const env = { ...context.env, SPARK_NATIVE_MODE_CREATOR:'1', SPARK_NATIVE_FIREFIGHT_FACING:'1',
      SPARK_NATIVE_WAVE_ZONES:'1', SPARK_NATIVE_MOVE_ROUND:'1', SPARK_NATIVE_EXPORT_ROUND:'1' };
    await runDevelopmentCommand(process.execPath, [
      'scripts/test-firefight-native.mjs', executable, directory, kit, path.join(kit, 'HCEEK.7z'), path.join(root, 'tools/invader'),
    ], context, {env});
    const result = JSON.parse(await fs.readFile(path.join(directory, 'acceptance.json'), 'utf8'));
    const zip = result.scriptExports;
    if (!result.complete || result.appSha256 !== exported.files[0].sha256 || !zip?.zipCompiled ||
        zip.copy !== result.independentReadback.cacheSha256 || zip.copy !== result.modeExport.mapSha256 ||
        zip.parent !== result.nativeBuild.build.sha256 || zip.parent === zip.copy || !result.staleConfig.previousGoodMapUnchanged)
      throw Error('Exported Firefight scripts did not produce an independently verified working revision');
    console.log(JSON.stringify({ candidate: exported.sourceCommit, app: result.appSha256, roundZip: zip }));
  }
  if (context.env.SPARK_QA_CAMERA_RANGE === '1') {
    const map = path.resolve(root, 'Runtimes/Halo Custom Edition/maps/bloodgulch.map');
    const directory = path.join(context.directory, 'playtest-camera-range');
    const hash = async () => (await import('node:crypto')).createHash('sha256').update(await fs.readFile(map)).digest('hex');
    const original = await hash();
    await context.beginRendering('editor');
    try {
      await runDevelopmentCommand(process.execPath, [
        'scripts/test-workspace-lifecycle-native.mjs', executable, directory, map,
      ], { ...context, env: { ...context.env, SPARK_LIFECYCLE_LAUNCH_ONLY: '1', SPARK_LIFECYCLE_ACTOR_PERFORMANCE: 'range' } });
    } finally {
      if (await hash() !== original) throw Error('Original CE camera fixture changed');
    }
    const result = JSON.parse(await fs.readFile(path.join(directory, 'acceptance.json'), 'utf8'));
    if (!result.complete || result.appSha256 !== exported.files[0].sha256 ||
        result.cameraRange?.sourceSha !== original || !result.cameraRange?.docked || result.cameraRange.keys !== 2)
      throw Error('Missing candidate camera range evidence');
    console.log(JSON.stringify({ candidate: exported.sourceCommit, app: result.appSha256, cameraRange: result.cameraRange }));
  }
  if (verification && verification !== '--verify-only') await context.beginRendering?.();
  if (verification === '--verify-monitor') await runDevelopmentCommand(process.execPath, [
    'scripts/test-native-monitor-portrait.mjs', executable, path.join(context.directory, 'playtest-monitor'),
  ], context);
  if (['--verify-shape-paint', '--verify-creator'].includes(verification)) {
    const { SPARK_WARTHOG_ACCEPTANCE_MAP: map, SPARK_WARTHOG_ACCEPTANCE_INVADER: invader } = context.env;
    if (context.env.SPARK_WARTHOG_NATIVE_KIT && (!map || !invader))
      throw Error('The optional Warthog acceptance needs its owned MCC map and verified Invader directory');
    await runDevelopmentCommand(process.execPath, [
      'scripts/test-workspace-lifecycle-native.mjs', executable, path.join(context.directory, 'playtest-shape-paint'),
      ...(map && invader ? [map, invader] : []),
    ], { ...context, env: { ...context.env, SPARK_LIFECYCLE_LAUNCH_ONLY: '1', SPARK_LIFECYCLE_SHAPE_PAINT: '1' } });
  }
  if (verification === '--verify-creator') await runDevelopmentCommand(process.execPath, [
    'scripts/test-workspace-lifecycle-native.mjs', executable, path.join(context.directory, 'playtest-blender-geometry'),
  ], { ...context, env: { ...context.env, SPARK_LIFECYCLE_GEOMETRY: '1', SPARK_GEOMETRY_HANDOFF_ONLY: '1' } });
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  if (git('rev-parse', 'HEAD') !== exported.sourceCommit || git('status', '--porcelain'))
    throw Error('Candidate source changed during native validation');
  await fs.writeFile(path.join(destination, 'BUILD.json'), JSON.stringify(exported, null, 2), { flag: 'wx' });
  await fs.copyFile(path.join(smoke, 'startup.json'), path.join(destination, 'startup.json'));
  if (context.env.SPARK_PRIVATE_NSIS_EXPORT) {
    const output = context.env.SPARK_PRIVATE_NSIS_EXPORT === ':verify'
      ? path.join(context.directory, 'verified-installer') : path.resolve(context.env.SPARK_PRIVATE_NSIS_EXPORT);
    const bundle = await exportDevelopmentBuild(releaseDir, output);
    const [app, setup] = bundle.files;
    if (bundle.workingTreeDirty || bundle.sourceCommit !== exported.sourceCommit ||
        bundle.files.length !== 2 || app.sha256 !== exported.files[0].sha256 ||
        !/^bundle\/nsis\/[^/]+-setup\.exe$/i.test(setup.file))
      throw Error('Installer and tested Windows build must share a clean revision and executable');
    console.log(JSON.stringify({ privateInstaller: bundle }));
  }
  return promoteValidatedPlaytest(destination, { verifyOnly: verification === '--verify-only' });
}
async function runDesktop(context, request, playtest) {
  context.env = {
    ...env,
    ...context.env,
    CARGO_HOME: env.CARGO_HOME,
    RUSTUP_HOME: env.RUSTUP_HOME,
    PATH: env.PATH,
    CARGO_PROFILE_DEV_DEBUG: env.CARGO_PROFILE_DEV_DEBUG,
    CARGO_PROFILE_TEST_DEBUG: env.CARGO_PROFILE_TEST_DEBUG,
    CARGO_INCREMENTAL: env.CARGO_INCREMENTAL,
  };
  const config = JSON.stringify(embeddedFrontendConfig(context.env.SPARK_FRONTEND_DIST));
  const verification = request[1];
  if (playtest && (process.platform !== 'win32' || request.length > 2 || ![undefined, '--verify-only', '--verify-monitor', '--verify-shape-paint', '--verify-creator'].includes(verification)))
    throw Error('Use desktop playtest [--verify-only | --verify-monitor | --verify-shape-paint | --verify-creator] on Windows');
  // Keep the post-build check as well, in case files change during compilation.
  if (playtest && execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8',windowsHide:true}).trim())
    throw Error('Commit the candidate source before validating it');
  const { args, exportTo } = prepareDesktopArguments(playtest
    ? context.env.SPARK_PRIVATE_NSIS_EXPORT ? ['build', '--bundles', 'nsis', '--', '--locked'] : ['build', '--no-bundle']
    : request, config, {
    owned: playtest || Boolean(process.env.SPARK_BUILD_WORKSPACE),
  });
  await runDevelopmentCommand(
    process.execPath,
    [path.join(root, 'node_modules/@tauri-apps/cli/tauri.js'), ...args],
    context,
  );
  if (playtest)
    console.log(JSON.stringify({ [verification === '--verify-only' ? 'verified' : 'promoted']: await validateAndPromote(context, path.join(context.env.CARGO_TARGET_DIR, 'release'), verification) }));
  if (exportTo)
    console.log(
      JSON.stringify({
        exported: await exportDevelopmentBuild(
          path.join(context.env.CARGO_TARGET_DIR, args.includes('--debug') ? 'debug' : 'release'),
          path.resolve(exportTo),
        ),
      }),
    );
}

export async function verifiedPrivateDesktop(context) {
  await runDesktop(context, ["playtest", "--verify-only"], true);
  return path.join(context.directory, "playtest-candidate");
}

async function main() {
  const request = process.argv.slice(2);
  const playtest = request[0] === 'playtest';
  try {
    if (playtest && request[1] === '--verify-creator') {
      const blender = process.env.SPARK_GEOMETRY_BLENDER;
      if (!blender || !(await fs.stat(blender).catch(() => null))?.isFile())
        throw Error('Set SPARK_GEOMETRY_BLENDER to the installed Blender executable before creator verification.');
    }
    await withDevelopmentWorkspace(playtest ? 'desktop-playtest' : 'desktop', async (context) => {
      await runDesktop(context,request,playtest);
    // Latest only needs one desktop executable and private smoke output.
    }, playtest ? { latestBuild: !request[1] || request[1] === '--verify-only', reservationBytes: 6 * 1024 ** 3 } : undefined);
  } catch (error) {
    console.error(String(error));
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
