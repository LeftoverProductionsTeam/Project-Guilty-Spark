import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  withDevelopmentWorkspace,
  runDevelopmentCommand,
  embeddedFrontendConfig,
  isCoreTypeCheck,
} from './native-qa-storage.mjs';

export function isOfflineCoreTest(args) {
  if (args[0] !== 'test' || args[1] !== '-p' || args[2] !== 'spark-core') return false;
  let i = 3;
  if (args[i] === '--lib') {
    i++;
  } else {
    do {
      if (args[i] !== '--test' || !/^\w+$/.test(args[i + 1] ?? '')) return false;
      i += 2;
    } while (args[i] === '--test');
  }
  return args[i] === '--locked' && args[i + 1] === '--offline' && args[i + 2] === '--';
}

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const local = path.join(projectRoot, '.toolchain');
const bin = path.join(local, 'cargo/bin');
// Run the owned CE fixtures in one offline test binary and one disposable target.
const ceAuthoring=process.argv.length===3 && process.argv[2]==='--ce-authoring';
const args=ceAuthoring?[
  'test','-p','spark-core','--lib','--locked','--offline','--',
  '--include-ignored','--nocapture','--test-threads=1',
  'powerups::tests::owned_ce_equipment_readback','powerups::tests::owned_ce_powerup_cache',
  'powerups::tests::legacy_and_filtered','powerups::tests::recipes_reject',
  'powerups::tests::powerup_inputs','effect_rows_tests',
]:process.argv.slice(2);
const rustup = process.argv[2] === 'rustup';
const tool = rustup ? 'rustup' : 'cargo';
const executable = path.join(bin, process.platform === 'win32' ? `${tool}.exe` : tool);
const env = existsSync(executable)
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
export async function verifyCampaignPlay(play) {
  if(typeof play!=='function')throw Error('Missing campaign verifier');
  return main(play,['test','-p','spark-core','--lib','--locked','--offline','--','--ignored','--nocapture','--test-threads=1','owned_campaign_tag_duplicate_and_ui_cache_compile']);
}
export async function verifyPatrolPlay(play) {
  if(typeof play!=='function')throw Error('Missing patrol verifier');
  return main(play,['test','-p','spark-core','--lib','--locked','--offline','--','--ignored','--nocapture','--test-threads=1','installed_appended_route_roundtrips_native_fields_and_compiler_symbols']);
}
async function main(play,argsForJob=args) {
  // This package does not embed the desktop UI. Keep full builds and test
  // execution on the full reservation. Only this exact offline type check
  // can use the existing single-process-tree memory cap.
  const coreCheck = process.platform==='win32' && existsSync(executable) &&
    isCoreTypeCheck(argsForJob);
  // Offline core unit and integration tests do not embed Tauri assets.
  // Only skip the web build for a core-only invocation. Retain the full
  // Cargo lease and job monitoring for compilation, linking and tests.
  const coreTests = isOfflineCoreTest(argsForJob);
  await withDevelopmentWorkspace(play?'workspace-lifecycle':coreCheck?'core-types':'cargo', async (context) => {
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
    if(ceAuthoring){
      context.env.SPARK_CE_PICKUP_MAP ??= path.join(projectRoot,'Runtimes','Halo Custom Edition','maps','bloodgulch.map');
      context.env.SPARK_POWERUP_INVADER ??= path.join(projectRoot,'tools','invader');
      if(!existsSync(context.env.SPARK_CE_PICKUP_MAP)||!existsSync(path.join(context.env.SPARK_POWERUP_INVADER,'invader-build.exe')))
        throw Error('CE authoring checks need stock CE Blood Gulch and Invader. Set SPARK_CE_PICKUP_MAP and SPARK_POWERUP_INVADER.');
    }
    context.env.TAURI_CONFIG = JSON.stringify(embeddedFrontendConfig(context.env.SPARK_FRONTEND_DIST));
    if (!coreCheck && !coreTests && !rustup && ['build', 'test', 'check', 'clippy', 'run', 'rustc'].includes(args[0]))
      await runDevelopmentCommand(
        process.execPath,
        [path.join(projectRoot, 'scripts/build-web.mjs')],
        context,
      );
    const execute = () => runDevelopmentCommand(
      existsSync(executable) ? executable : tool,
      rustup ? argsForJob.slice(1) : argsForJob,
      context,
    );
    const kitExchange=coreTests && argsForJob.includes('installed_h1a_working_exchange');
    const route=coreTests && (play||process.env.SPARK_ROUTE_RECOVER_CE==='1') &&
       argsForJob.includes('installed_appended_route_roundtrips_native_fields_and_compiler_symbols');
    if(kitExchange||route){
      const {nativeStandaloneBaseline}=await import('./native-standalone-baseline.mjs');
      const kit=path.resolve(process.env.SPARK_DIRECT_PLAY_HEK||'D:/Games/SteamLibrary/steamapps/common/HCEEK');
      await nativeStandaloneBaseline({context,kit,archive:path.join(kit,'HCEEK.7z'),invader:path.join(projectRoot,'tools','invader'),
        report:{},prepareOnly:true,additionalRoots:!route?[]:['ui/ui_tags_loaded_solo_scenario_type.tag_collection',...(play||process.env.SPARK_ROUTE_ACTOR==='1'?['characters/grunt/grunt minor plasma pistol.actor_variant']:[])],
        onPrepared:async({tags})=>{
          if(route)context.env.SPARK_ROUTE_SOLO_TAGS=tags;
          if(kitExchange){
            context.env.SPARK_EXCHANGE_KIT_TAGS=tags;
            context.env.SPARK_EXCHANGE_MCC_MAP=path.resolve(process.env.SPARK_MCC_PLACEMENT_ROOT||
              'D:/Games/SteamLibrary/steamapps/common/Halo The Master Chief Collection','halo1/maps/bloodgulch.map');
          }
          if(play)Object.assign(context.env,{SPARK_ROUTE_RECOVER_CE:'1',SPARK_ROUTE_ACTOR:'1',
            SPARK_NATIVE_INVADER_EDIT:path.resolve('tools/invader/invader-edit.exe'),
            SPARK_CE_PICKUP_MAP:path.resolve('Runtimes/Halo Custom Edition/maps/bloodgulch.map')});
          await execute();
        }});
      if(play)await play(context,runDevelopmentCommand);
    }else if(play && coreTests && argsForJob.includes('owned_campaign_tag_duplicate_and_ui_cache_compile')){
      context.env.SPARK_A10_PLAY='1';
      await execute();
      await play(context,runDevelopmentCommand);
    }else await execute();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    await main();
  } catch (error) {
    console.error(String(error));
    process.exitCode = 1;
  }
}
